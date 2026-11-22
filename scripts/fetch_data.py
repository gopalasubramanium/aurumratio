#!/usr/bin/env python3
"""Pull official total-return indices, exchange rates and gold, and write one CSV per market.

Runs in GitHub Actions (see .github/workflows/update-data.yml) or on your own machine:

    pip install pandas requests yfinance
    python scripts/fetch_data.py            # every market in scripts/markets.json
    python scripts/fetch_data.py IN GL      # only these

Sources
    gold      World Bank monthly average, via github.com/datasets/gold-prices
    FX        Federal Reserve H.10 monthly averages, via FRED's CSV endpoint (no key needed)
    equities  Yahoo Finance (yfinance), MSCI's public index-level service, NSE Indices

Each market is independent: if a source refuses or returns something odd, that market is skipped
and reported, and the others carry on. Nothing is written for a market that fails the checks, so
the site never shows a half-fetched series. Index levels are published by their owners under their
own terms; check those terms before redistributing the raw files.
"""
import io, json, sys, time, datetime as dt
from pathlib import Path
import pandas as pd, requests

ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / 'scripts' / 'markets.json').read_text(encoding='utf-8'))
UA = {'User-Agent': 'Mozilla/5.0 (aurumratio data pipeline; +https://github.com/gopalasubramanium/aurumratio)'}
TODAY = dt.date.today()

def get(url, **kw):
    for attempt in range(3):
        try:
            r = requests.get(url, headers=UA, timeout=60, **kw); r.raise_for_status(); return r
        except Exception as e:  # noqa: BLE001 - report and retry
            last = e; time.sleep(3 * (attempt + 1))
    raise RuntimeError(f'GET failed after 3 tries: {url}: {last}')

def monthly_mean(daily):
    """Daily closes -> monthly average, dropping the current (incomplete) month."""
    m = daily.dropna().resample('MS').mean()
    return m[m.index < pd.Timestamp(TODAY.replace(day=1))]

def gold_usd():
    g = pd.read_csv(io.StringIO(get(CFG['gold_csv']).text)); g['Date'] = pd.to_datetime(g['Date'] + '-01'); return g.set_index('Date')['Price'].astype(float)

def fred_monthly(series):
    df = pd.read_csv(io.StringIO(get(f'https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}').text)); df.columns = ['date', 'v']
    df['date'] = pd.to_datetime(df['date']); s = pd.to_numeric(df.set_index('date')['v'], errors='coerce').dropna(); s.index = s.index.to_period('M').to_timestamp(); return s

def index_yahoo(spec):
    import yfinance as yf
    h = yf.Ticker(spec['ticker']).history(start=spec.get('start', '1988-01-01'), auto_adjust=False)
    if h.empty: raise RuntimeError('yfinance returned no rows for ' + spec['ticker'])
    s = h['Close']; s.index = s.index.tz_localize(None); return monthly_mean(s)

def index_msci(spec, currency=None):
    out = []; cur = currency or spec['currency']
    for y0 in range(1997, TODAY.year + 1, 5):                         # the service rejects dates before 1997
        a, b = f'{y0}0101', min(dt.date(y0 + 4, 12, 31), TODAY).strftime('%Y%m%d')
        url = ('https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph'
               f"?currency_symbol={cur}&index_variant={spec['variant']}&start_date={a}&end_date={b}&data_frequency=DAILY&index_codes={spec['code']}")
        j = get(url).json()
        if 'error_message' in j: raise RuntimeError('MSCI: ' + str(j['error_message']))
        out += (j.get('indexes') or {}).get('INDEX_LEVELS') or []; time.sleep(1)
    if not out: raise RuntimeError(f"MSCI returned no levels for index {spec['code']} in {cur}")
    s = pd.Series({pd.to_datetime(str(r['calc_date']), format='%Y%m%d'): float(r['level_eod']) for r in out}).sort_index()
    return monthly_mean(s)

def index_niftyindices(spec):
    sess = requests.Session(); hdr = dict(UA, **{'Content-Type': 'application/json; charset=UTF-8', 'Origin': 'https://www.niftyindices.com', 'Referer': 'https://www.niftyindices.com/reports/historical-data', 'X-Requested-With': 'XMLHttpRequest'})
    sess.get('https://www.niftyindices.com/reports/historical-data', headers=UA, timeout=60)
    rows, start = [], pd.Timestamp(spec['start'])
    while start.date() <= TODAY:
        end = min(start + pd.DateOffset(years=1), pd.Timestamp(TODAY))
        cinfo = json.dumps({'name': spec['name'], 'startDate': start.strftime('%d-%b-%Y'), 'endDate': end.strftime('%d-%b-%Y'), 'indexName': spec['name']})
        r = sess.post('https://www.niftyindices.com/Backpage.aspx/getTotalReturnIndexString', headers=hdr, data=json.dumps({'cinfo': cinfo}), timeout=60); r.raise_for_status()
        rows += json.loads(r.json()['d']); start = end + pd.Timedelta(days=1); time.sleep(1)
    if not rows: raise RuntimeError('niftyindices returned no rows')
    df = pd.DataFrame(rows); col = next(c for c in df.columns if 'TotalReturnsIndex' in c.replace(' ', ''))
    s = pd.Series(pd.to_numeric(df[col].astype(str).str.replace(',', ''), errors='coerce').values, index=pd.to_datetime(df['Date'], format='%d %b %Y')).sort_index()
    return monthly_mean(s[~s.index.duplicated()])

SOURCES = {'yahoo': index_yahoo, 'msci': index_msci, 'niftyindices': index_niftyindices}

def check(df, key):
    """Refuse anything that does not look like a clean monthly series."""
    if len(df) < 240: raise RuntimeError(f'{key}: only {len(df)} months; need 240')
    if df.isna().any().any() or (df[['gold_usd', 'fx', 'tri']] <= 0).any().any(): raise RuntimeError(f'{key}: missing or non-positive values')
    gaps = df.index.to_series().diff().dropna().dt.days
    if gaps.max() > 31 or gaps.min() < 28: raise RuntimeError(f'{key}: months are not consecutive')
    jump = df['tri'].pct_change().abs().max()
    if jump > 0.45: raise RuntimeError(f'{key}: index moved {jump:.0%} in one month; refusing')

def index_series(spec, fx):
    """Monthly index in local currency, plus a note when it had to be converted."""
    if spec['source'] == 'msci' and spec['currency'] != 'USD':
        try: return index_msci(spec), ''
        except RuntimeError:  # some currencies are not served; take the US-dollar level and convert at the same monthly rate used for gold
            usd = index_msci(spec, 'USD'); return (usd * fx).dropna(), ' The service does not give this level in local currency, so the US-dollar level is converted at the Federal Reserve monthly average exchange rate.'
    return SOURCES[spec['source']](spec), ''

def plausible(tri, spec, key):
    """A wrong index code would still return a clean series. Check the growth rate against a broad expected range."""
    lo, hi = spec.get('expect_growth_pct', [-5, 30]); years = (len(tri) - 1) / 12
    g = ((tri.iloc[-1] / tri.iloc[0]) ** (1 / years) - 1) * 100
    if not lo <= g <= hi: raise RuntimeError(f'{key}: index grew {g:.1f}% a year; expected {lo} to {hi}. Wrong index?')

def build_market(m, gold):
    if m['fx']:
        fx = fred_monthly(m['fx']['fred']); fx = 1 / fx if m['fx']['invert'] else fx
    else: fx = None
    used, last = None, None
    for spec in [m['index']] + m.get('fallbacks', []):
        try:
            tri, note = index_series(spec, fx); df = pd.concat({'gold_usd': gold, 'fx': fx if fx is not None else pd.Series(1.0, index=tri.index), 'tri': tri}, axis=1).dropna()
            check(df, m['key']); plausible(df['tri'], spec, m['key']); used = (spec, note); break
        except Exception as e:  # noqa: BLE001 - try the next source
            last = e
    if used is None: raise last
    df.index = df.index.strftime('%Y-%m'); df.index.name = 'date'
    df['tri'] = df['tri'] / df['tri'].iloc[0]  # store a rebased series (first month = 1), not the publisher's index levels
    names = {k: used[0].get(k, m[k]) for k in ('eqName', 'eqNote')}; names['eqNote'] += used[1]
    return df.round({'gold_usd': 3, 'fx': 6, 'tri': 6}), names

def main(only):
    gold = gold_usd(); manifest_path = ROOT / 'data' / 'manifest.json'; manifest = json.loads(manifest_path.read_text(encoding='utf-8')); done, failed = [], []
    for m in CFG['markets']:
        if only and m['key'] not in only: continue
        try:
            df, names = build_market(m, gold); f = f"{m['key'].lower()}.csv"; df.to_csv(ROOT / 'data' / 'markets' / f)
            entry = {k: m[k] for k in ('key', 'name', 'ccy', 'sym', 'locale', 'fxLabel', 'eqName', 'bondName', 'eqNote', 'defaults')}
            entry.update(names); entry.update(file=f, results=f"{m['key'].lower()}.json", fx=bool(m['fx']), freq='monthly averages',
                         goldNote='World Bank Commodity Price Data, monthly average gold price in US dollars per troy ounce, converted at the Federal Reserve monthly average exchange rate.' if m['fx'] else 'World Bank Commodity Price Data, monthly average gold price in US dollars per troy ounce.')
            manifest['markets'] = [x for x in manifest['markets'] if x['key'] != m['key']] + [entry]; done.append(f"{m['key']} {df.index[0]}..{df.index[-1]} ({len(df)} months)")
        except Exception as e:  # noqa: BLE001 - one market failing must not stop the others
            failed.append(f"{m['key']}: {e}")
    order = ['US'] + [m['key'] for m in CFG['markets']]; manifest['markets'].sort(key=lambda x: order.index(x['key']) if x['key'] in order else 99)
    manifest['updated'] = TODAY.isoformat(); manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print('built:  ', '; '.join(done) or 'none'); print('skipped:', '; '.join(failed) or 'none')

if __name__ == '__main__':
    main(set(sys.argv[1:]))
