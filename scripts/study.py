#!/usr/bin/env python3
"""Test the gold-to-equity Z-score rule on one market.

Input CSV columns: date, gold_usd, fx, tri  (optional: price_index, pe, y10, real_yield)
Usage:  python scripts/study.py data/markets/us_longrun.csv data/results/us_longrun.json

Every number on the site's evidence panels and in the working paper comes from this file's output.
"""
import json, sys, warnings, numpy as np, pandas as pd, statsmodels.api as sm
from statsmodels.tsa.stattools import adfuller, kpss
warnings.filterwarnings('ignore')
OZ, WIN, BASE, FLOOR, CEIL, TILT, COST, SEED = 31.1034768, 60, 10.0, 5.0, 15.0, 2.5, 0.0025, 20261122
# The series are monthly averages. A signal for month t is only known when the month ends, but the return from
# avg(t) to avg(t+1) starts accruing mid-month. LAG = 1 acts one full month after the reading, which removes that overlap.
LAG, SIMS = 1, 1000
r1 = lambda x, n=2: None if x is None or not np.isfinite(x) else round(float(x), n)

def zscore(x, w):
    if w is None: return (x - x.expanding(WIN).mean()) / x.expanding(WIN).std(ddof=1)
    return (x - x.rolling(w).mean()) / x.rolling(w).std(ddof=1)
def hac(y, x, lags):
    d = pd.concat([y, x], axis=1).dropna()
    if len(d) < 60: return None
    m = sm.OLS(d.iloc[:, 0], sm.add_constant(d.iloc[:, 1])).fit(cov_type='HAC', cov_kwds={'maxlags': lags})
    return dict(beta=r1(m.params.iloc[1], 4), t=r1(m.tvalues.iloc[1]), r2=r1(m.rsquared, 3), n=int(m.nobs))
def mean_t(a, lags=12):
    a = a.dropna()
    if len(a) < 36: return None
    m = sm.OLS(a, np.ones(len(a))).fit(cov_type='HAC', cov_kwds={'maxlags': lags})
    return dict(bps=r1(a.mean() * 12 * 1e4, 1), t=r1(m.tvalues.iloc[0]), n=int(len(a)))
def stats(r):
    r = r.dropna(); n = len(r) / 12; cum = (1 + r).cumprod(); cagr = cum.iloc[-1] ** (1 / n) - 1; vol = r.std(ddof=1) * np.sqrt(12)
    return dict(cagr=r1(cagr * 100), vol=r1(vol * 100), ret_per_vol=r1(cagr / vol, 3), maxdd=r1((cum / cum.cummax() - 1).min() * 100, 1))

def run(path):
    df = pd.read_csv(path, dtype={'date': str}); df['date'] = pd.to_datetime(df['date'].str.slice(0, 7) + '-01'); df = df.set_index('date').sort_index()
    df['R'] = df['gold_usd'] * df['fx'] / OZ / df['tri']; df['gl'] = df['gold_usd'] * df['fx']
    df['rg'] = df['gl'].pct_change(); df['re'] = df['tri'].pct_change(); df['Z'] = zscore(df['R'], WIN)
    lg, le = np.log(df['gl']), np.log(df['tri']); rel = lambda k, skip=LAG: (lg.shift(-(k + skip)) - lg.shift(-skip)) - (le.shift(-(k + skip)) - le.shift(-skip))
    start = df['Z'].first_valid_index(); mid = df.index[df.index.get_loc(start) + (len(df) - df.index.get_loc(start)) // 2]
    out = dict(sample=[df.index[0].strftime('%Y-%m'), df.index[-1].strftime('%Y-%m')], months=len(df), first_signal=start.strftime('%Y-%m'), split=mid.strftime('%Y-%m'),
               params=dict(window=WIN, base=BASE, floor=FLOOR, ceiling=CEIL, tilt=TILT, cost=COST))

    # 1. Does Z predict the relative return that follows? The rule needs a negative slope.
    before = df.index < mid; after_ = ~before
    out['predictive'] = {str(k): dict(full=hac(rel(k), df['Z'], k), first_half=hac(rel(k)[before], df['Z'][before], k), second_half=hac(rel(k)[after_], df['Z'][after_], k), no_skip=hac(rel(k, 0), df['Z'], k)) for k in (1, 12, 36, 60)}
    # the same question without overlapping observations: one reading a year, for each of the twelve possible starting months
    ann = []
    for m0 in range(12):
        d = pd.concat([rel(12), df['Z']], axis=1).dropna().iloc[m0::12]
        if len(d) >= 15: f = sm.OLS(d.iloc[:, 0], sm.add_constant(d.iloc[:, 1])).fit(); ann.append((float(f.params.iloc[1]), float(f.tvalues.iloc[1]), int(f.nobs)))
    out['annual_regressions'] = dict(starts=len(ann), n=ann[0][2], slope_min=r1(min(a[0] for a in ann), 3), slope_max=r1(max(a[0] for a in ann), 3), t_min=r1(min(a[1] for a in ann)), t_max=r1(max(a[1] for a in ann)), t_mean=r1(np.mean([a[1] for a in ann])), positive=sum(a[0] > 0 for a in ann)) if ann else None
    # out-of-sample R2 at 12 months against the running mean (Campbell and Thompson 2008); information available at t only
    y12 = rel(12); d = pd.concat([y12, df['Z']], axis=1).dropna(); d.columns = ['y', 'x']; e_m, e_b, when = [], [], []; first = max(120, len(d) // 3)
    for i in range(first, len(d)):
        tr = d.iloc[: i - 12 - LAG]                # only outcomes already realised when the forecast is made
        if len(tr) < 60: continue
        b = np.polyfit(tr['x'], tr['y'], 1); e_m.append(d['y'].iloc[i] - (b[1] + b[0] * d['x'].iloc[i])); e_b.append(d['y'].iloc[i] - tr['y'].mean()); when.append(d.index[i])
    e_m, e_b, when = np.array(e_m), np.array(e_b), pd.DatetimeIndex(when); r2 = lambda m: r1(1 - np.sum(e_m[m] ** 2) / np.sum(e_b[m] ** 2), 3) if m.sum() > 24 else None
    third = when[len(when) * 2 // 3] if len(when) else None
    out['oos_12m'] = dict(first_forecast=when[0].strftime('%Y-%m'), r2=r2(np.ones(len(when), bool)), r2_from_split=r2(when >= mid), last_third_from=third.strftime('%Y-%m'), r2_last_third=r2(when >= third)) if len(when) else None

    # 2. The tilt itself
    w_of = lambda z, base=BASE, lo=FLOOR, hi=CEIL, t=TILT, sign=-1: (base + sign * t * z).clip(lo, hi) / 100
    diff = df['rg'] - df['re']
    active = lambda w, lag=LAG: ((w.shift(1 + lag) - BASE / 100) * diff).where(w.shift(1 + lag).notna())
    def port(w, lag=LAG): wl = w.shift(1 + lag); return (wl * df['rg'] + (1 - wl) * df['re'] - ((wl - wl.shift(1)).abs() * COST).fillna(0)).where(wl.notna())
    W = w_of(df['Z']); a = active(W); static = pd.Series(BASE / 100, index=df.index).where(df['Z'].notna())
    def boot(av, seed=SEED):
        rng = np.random.default_rng(seed); n = len(av); res = []
        for _ in range(5000):
            idx = []
            while len(idx) < n:
                st = rng.integers(n); L = rng.geometric(1 / 24); idx.extend([(st + j) % n for j in range(L)])
            res.append(av[idx[:n]].mean() * 12e4)
        res = np.array(res); return dict(lo=r1(np.percentile(res, 2.5), 1), mid=r1(np.percentile(res, 50), 1), hi=r1(np.percentile(res, 97.5), 1), positive=int((res > 0).sum()), reps=5000, block=24)
    last_third = df.index[df.index.get_loc(start) + (len(df) - df.index.get_loc(start)) * 2 // 3]
    out['tilt'] = dict(active=mean_t(a), no_lag=mean_t(active(W, 0)), lag2=mean_t(active(W, 2)), bootstrap_bps=boot(a.dropna().values),
                       first_half=mean_t(a[before]), second_half=mean_t(a[after_]), second_half_bootstrap=boot(a[after_].dropna().values, SEED + 1), last_third_from=last_third.strftime('%Y-%m'), last_third=mean_t(a[df.index >= last_third]),
                       turnover_pct_per_year=r1((W - W.shift(1)).abs().dropna().mean() * 1200))
    # the same test with the data starting later (gold was quasi-pegged until August 1971)
    def restart(frm):
        z2 = zscore(df['R'][frm:], WIN).reindex(df.index); return mean_t(active(w_of(z2)))
    out['later_starts'] = {k: restart(k) for k in ('1971-09', '1975-01') if pd.Timestamp(k + '-01') > df.index[0] and len(df[k:]) > 300}
    dec = []
    ad = a.dropna()
    for lo in range(ad.index[0].year // 10 * 10, ad.index[-1].year + 1, 10):
        seg = ad[(ad.index.year >= lo) & (ad.index.year <= lo + 9)]
        if len(seg) >= 24: dec.append(dict(span=f'{seg.index[0].year}–{seg.index[-1].year}', active_bps=r1(seg.mean() * 12e4, 1), gold_minus_equity_pct=r1(diff[seg.index].mean() * 1200, 1), avg_z=r1(df['Z'].shift(1 + LAG)[seg.index].mean())))
    out['by_decade'] = dec
    out['portfolios'] = {'equity only': stats(df['re'][ad.index]), 'gold only': stats(df['rg'][ad.index]), 'static 10% gold': stats(port(static)[ad.index]), 'rule (5–15%)': stats(port(W)[ad.index]), 'rule reversed (5–15%)': stats(port(w_of(df['Z'], sign=+1))[ad.index])}
    out['windows'] = {str(w or 'expanding'): dict(active=mean_t(active(w_of(zscore(df['R'], w)))), reg12=hac(rel(12), zscore(df['R'], w), 12)) for w in (36, 60, 84, 120, 180, 240, None)}
    out['tilts'] = {f'{t}|{lo}-{hi}': mean_t(active(w_of(df['Z'], BASE, lo, hi, t))) for t in (1, 2.5, 5) for lo, hi in ((5, 15), (0, 20))}
    # A trend rule fixed in advance from the literature (12-month time-series momentum), reported as a comparison, not a recommendation
    past = (lg - lg.shift(12)) - (le - le.shift(12)); wt = ((BASE + 5 * np.sign(past)) / 100).where(past.notna() & df['Z'].notna())
    out['trend_12m'] = dict(active=mean_t(active(wt)), no_lag=mean_t(active(wt, 0)), first_half=mean_t(active(wt)[before]), second_half=mean_t(active(wt)[after_]))

    # 2b. How often would numbers like these arise by chance? Simulate two unrelated random walks at daily frequency,
    # average them by month exactly as the data are averaged, and run the same tests. This prices in both the averaging
    # and the overlap between forecast windows, which make the usual t-statistics too generous.
    rng = np.random.default_rng(SEED + 7); n = len(df); D = 21; lgr, ler = np.log(df['gl']).diff().dropna(), np.log(df['tri']).diff().dropna()
    sg, se, mg, me, rho = lgr.std() / np.sqrt(D * 2 / 3), ler.std() / np.sqrt(D * 2 / 3), lgr.mean() / D, ler.mean() / D, float(np.corrcoef(lgr, ler)[0, 1]); st_, sl_ = [], []
    for _ in range(SIMS):
        e1 = rng.standard_normal(n * D); e2 = rho * e1 + np.sqrt(1 - rho ** 2) * rng.standard_normal(n * D)
        G = pd.Series(np.exp(np.cumsum(mg + sg * e1)).reshape(n, D).mean(1), index=df.index); Eq = pd.Series(np.exp(np.cumsum(me + se * e2)).reshape(n, D).mean(1), index=df.index)
        z = zscore(G / Eq, WIN); dsim = G.pct_change() - Eq.pct_change(); av = (((w_of(z).shift(1 + LAG)) - BASE / 100) * dsim).dropna()
        st_.append(float(sm.OLS(av, np.ones(len(av))).fit(cov_type='HAC', cov_kwds={'maxlags': 12}).tvalues.iloc[0]))
        lgs, les = np.log(G), np.log(Eq); y = (lgs.shift(-(12 + LAG)) - lgs.shift(-LAG)) - (les.shift(-(12 + LAG)) - les.shift(-LAG)); dd = pd.concat([y, z], axis=1).dropna()
        sl_.append(float(sm.OLS(dd.iloc[:, 0], sm.add_constant(dd.iloc[:, 1])).fit(cov_type='HAC', cov_kwds={'maxlags': 12}).tvalues.iloc[1]))
    st_, sl_ = np.array(st_), np.array(sl_); t_obs, s_obs = out['tilt']['active']['t'], out['predictive']['12']['full']['t']
    out['simulation'] = dict(runs=SIMS, tilt_p_two_sided=r1((np.abs(st_) >= abs(t_obs)).mean(), 3), slope_p_two_sided=r1((np.abs(sl_) >= abs(s_obs)).mean(), 3), tilt_reject_at_nominal_5pct=r1((np.abs(st_) > 1.96).mean(), 3), slope_reject_at_nominal_5pct=r1((np.abs(sl_) > 1.96).mean(), 3), slope_crit_5pct=r1(np.percentile(np.abs(sl_), 95)), tilt_crit_5pct=r1(np.percentile(np.abs(st_), 95)))

    # 3. Is there a level to revert to?
    lr = np.log(df['R']).dropna(); ad = adfuller(lr, regression='c', autolag='AIC'); adt = adfuller(lr, regression='ct', autolag='AIC'); kp = kpss(lr, regression='c', nlags='auto')
    rho = float(sm.OLS(lr.iloc[1:].values, sm.add_constant(lr.iloc[:-1].values)).fit().params[1]); zz = df['Z'].dropna()
    ar = sm.OLS(lr.iloc[1:].values, sm.add_constant(lr.iloc[:-1].values)).fit(); late = lr['1980-01-01':] if lr.index[0].year < 1980 and len(lr['1980-01-01':]) > 240 else None
    out['stationarity'] = dict(adf_const=dict(stat=r1(ad[0]), p=r1(ad[1], 3)), adf_trend=dict(stat=r1(adt[0]), p=r1(adt[1], 3)), kpss=dict(stat=r1(kp[0]), p=r1(kp[1], 3)), ar1=r1(rho, 4), ar1_se=r1(float(ar.bse[1]), 4),
                               adf_from_1980=(lambda q: dict(stat=r1(q[0]), p=r1(q[1], 3)))(adfuller(late, regression='c', autolag='AIC')) if late is not None else None)
    out['z'] = dict(sd=r1(zz.std()), min=r1(zz.min()), max=r1(zz.max()), share_above_1_5=r1((zz > 1.5).mean(), 3), share_below_minus_1_5=r1((zz < -1.5).mean(), 3), share_within_0_5=r1((zz.abs() <= .5).mean(), 3), autocorr_12m=r1(zz.autocorr(12), 3))
    # 4. What followed each kind of reading (12 months on, gold minus equities, simple returns)
    f12 = df['gl'].shift(-(12 + LAG)) / df['gl'].shift(-LAG) - df['tri'].shift(-(12 + LAG)) / df['tri'].shift(-LAG); buckets = []; z = df['Z']
    for name, mask in (('below −1.5', z < -1.5), ('−1.5 to −0.5', (z >= -1.5) & (z < -.5)), ('−0.5 to +0.5', (z >= -.5) & (z <= .5)), ('+0.5 to +1.5', (z > .5) & (z <= 1.5)), ('above +1.5', z > 1.5)):
        x = f12[mask].dropna()
        buckets.append(dict(z=name, n=int(len(x)), median_pct=r1(x.median() * 100, 1), mean_pct=r1(x.mean() * 100, 1), share_gold_ahead=r1((x > 0).mean(), 3)) if len(x) else dict(z=name, n=0))
    out['after'] = buckets

    # 5. Optional pieces
    if 'price_index' in df and df['price_index'].notna().sum() > 120:
        s = df.dropna(subset=['price_index']); yrs = len(s) / 12; g = (s['tri'].iloc[-1] / s['tri'].iloc[0]) / (s['price_index'].iloc[-1] / s['price_index'].iloc[0]); Rp = s['gl'] / OZ / s['price_index']; Zp = zscore(Rp, WIN)
        out['dividends'] = dict(span=[s.index[0].strftime('%Y-%m'), s.index[-1].strftime('%Y-%m')], tr_over_price=r1(g), drag_pct_per_year=r1((g ** (1 / yrs) - 1) * 100), ratio_change_price_index=r1(Rp.iloc[-1] / Rp.iloc[0]), ratio_change_total_return=r1(s['R'].iloc[-1] / s['R'].iloc[0]), z_correlation=r1(pd.concat([s['Z'], Zp], axis=1).dropna().corr().iloc[0, 1], 4), z_mean_abs_gap=r1((s['Z'] - Zp).abs().mean(), 3))
    have = lambda c: c in df and df[c].notna().sum() > 120
    f12g = df['gl'].shift(-(12 + LAG)) / df['gl'].shift(-LAG) - 1; f12e = df['tri'].shift(-(12 + LAG)) / df['tri'].shift(-LAG) - 1
    cond = lambda x: dict(n=int(len(x.dropna())), mean_pct=r1(x.mean() * 100, 1), median_pct=r1(x.median() * 100, 1))
    if have('real_yield'):
        ry = df['real_yield']; cheap = df['Z'] < -.5
        out['gate1'] = dict(note='real_yield column as supplied', share_above_2_25=r1((ry > 2.25)[ry.notna()].mean(), 3), gold_12m_when_cheap_and_high=cond(f12g[cheap & (ry > 2.25)]), gold_12m_when_cheap_and_not_high=cond(f12g[cheap & (ry <= 2.25)]), gold_12m_all=cond(f12g[df['Z'].notna() & ry.notna()]), regression=hac(f12g, ry, 12))
    if have('pe') and have('y10'):
        # ten-year par bond: modified duration in years is (1 − (1 + y/2)^−20) / y
        y = df['y10'] / 100; dur = (1 - (1 + y / 2) ** -20) / y; rb = y.shift(1) / 12 - dur.shift(1) * (y - y.shift(1)); f12b = (1 + rb).rolling(12).apply(np.prod).shift(-(12 + LAG)) - 1
        sp = 100 / df['pe'] - df['y10']; exp = sp < -3; ok = sp.notna(); eb = f12e - f12b
        runs = int(((exp & ok) & ~(exp & ok).shift(1, fill_value=False)).sum())
        out['gate2'] = dict(share_below_minus_3=r1(exp[ok].mean(), 3), months_below=int(exp[ok].sum()), episodes=runs, equity_leg=hac(f12e, sp, 12), bond_leg=hac(f12b, sp, 12), spread_range=[r1(sp.min()), r1(sp.max())], equity_minus_bond_12m_when_expensive=cond(eb[exp]), equity_minus_bond_12m_otherwise=cond(eb[ok & ~exp]), regression=hac(eb, sp, 12),
                            months_z_above_1_5_and_expensive=int((exp & (df['Z'] > 1.5)).sum()), months_z_above_1_5=int((ok & (df['Z'] > 1.5)).sum()))
        if have('real_yield'):
            m = df.assign(sp=sp).dropna(subset=['Z', 'sp', 'real_yield'])
            def branch(z, s_, r_): return 1 if z > 1.5 and s_ < -3 else 2 if z > 1.5 else 3 if z > .5 else 4 if z >= -.5 else 5 if r_ > 2.25 else 6 if z < -1.5 else 7
            br = pd.Series([branch(*v) for v in zip(m['Z'], m['sp'], m['real_yield'])], index=m.index)
            out['branches'] = dict(span=[m.index[0].strftime('%Y-%m'), m.index[-1].strftime('%Y-%m')], share={str(b): r1((br == b).mean(), 3) for b in range(1, 8)})
            # one reading of the seven-branch engine: 1-2 floor, 3-4 hold, 5 move a quarter of the way to the target each month, 6 ceiling, 7 target
            w, cur = [], BASE / 100; tgt = w_of(m['Z'])
            for b, t in zip(br, tgt):
                cur = FLOOR / 100 if b in (1, 2) else cur if b in (3, 4) else cur + (t - cur) / 4 if b == 5 else CEIL / 100 if b == 6 else t; w.append(cur)
            out['engine'] = dict(active=mean_t(active(pd.Series(w, index=m.index).reindex(df.index))))
    return out

if __name__ == '__main__':
    res = run(sys.argv[1]); json.dump(res, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
    t = res['tilt']['active']; p = res['predictive']['12']['full']
    print(f"{sys.argv[1]}: {res['sample'][0]}..{res['sample'][1]}  tilt {t['bps']} bp/yr (t {t['t']})  12m slope {p['beta']} (t {p['t']})")
