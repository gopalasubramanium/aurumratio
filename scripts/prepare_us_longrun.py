#!/usr/bin/env python3
"""Build the US long-run dataset from two openly licensed sources.

  gold     World Bank monthly average price (USD/oz), via github.com/datasets/gold-prices   (ODC-PDDL)
  equity   Robert Shiller's S&P Composite: price, dividends, earnings, CPI, 10-year yield,
           via github.com/datasets/s-and-p-500                                             (ODC-PDDL)

Usage:  python scripts/prepare_us_longrun.py <dir containing gp/ and sp/ clones> data/markets/us_longrun.csv
Both sides are monthly averages. Total return is P(t) + D(t)/12 over P(t-1), as in Shiller's own total-return series.
"""
import sys, numpy as np, pandas as pd

def build(ext):
    g = pd.read_csv(f'{ext}/gp/data/monthly.csv'); g['Date'] = pd.to_datetime(g['Date'] + '-01'); g = g.set_index('Date')['Price']
    s = pd.read_csv(f'{ext}/sp/data/data.csv', parse_dates=['Date']).set_index('Date')
    nz = lambda c: s[c].replace(0, np.nan)
    df = pd.DataFrame({'gold_usd': g, 'price_index': s['SP500'], 'div': nz('Dividend'), 'eps': nz('Earnings'), 'cpi': nz('Consumer Price Index'), 'y10': nz('Long Interest Rate')}).loc['1968-01-01':]
    df = df.dropna(subset=['gold_usd', 'price_index'])
    last_div = df['div'].last_valid_index()
    # Shiller's dividend series stops before the price series does. Carry the last figure forward at 5% a year.
    k = np.arange(len(df)) - df.index.get_loc(last_div); d = df['div'].copy(); late = df.index > last_div
    d[late] = df.loc[last_div, 'div'] * 1.05 ** (k[late] / 12)
    tr = [1.0]  # total-return index, first month = 1
    for i in range(1, len(df)): tr.append(tr[-1] * (df['price_index'].iloc[i] + d.iloc[i] / 12) / df['price_index'].iloc[i - 1])
    out = pd.DataFrame({'gold_usd': df['gold_usd'], 'fx': 1.0, 'tri': np.round(tr, 6), 'price_index': (df['price_index'] / df['price_index'].iloc[0]).round(6),  # rebased: the study only uses ratios
                       
                        'pe': (df['price_index'] / df['eps']).round(3), 'y10': df['y10'],
                        'real_yield': (df['y10'] - df['cpi'].pct_change(12) * 100).round(3)})
    out.index = out.index.strftime('%Y-%m'); out.index.name = 'date'
    return out, str(last_div.date())

if __name__ == '__main__':
    out, last_div = build(sys.argv[1]); out.to_csv(sys.argv[2])
    print(f'{len(out)} months, {out.index[0]} to {out.index[-1]}; dividends reported to {last_div}')
