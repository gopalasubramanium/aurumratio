# AurumRatio

**Live site:** https://gold.eksaar.com  ·  **Working paper:** https://gold.eksaar.com/paper/

People often read a high gold-to-share-index ratio as "gold is expensive" and a low one as "gold is cheap". This project wrote that idea down as a precise rule, then tested it.

The test found no evidence that the rule works. On United States data from 1973 to 2026, tilting a portfolio the way the rule says trailed a constant 10% in gold by about 0.37% a year. Most of that shortfall came before 2000; since then the difference cannot be told apart from zero. High readings were more often followed by gold doing better than equities, not worse, though that pattern is not statistically reliable on its own. Shorter series for India, the world index, the euro area and the United Kingdom, built from published total-return indices, show no reliable effect in either direction. The site shows the measurement, what followed similar readings in the past, and the rule's track record, all computed in the browser. The paper has the full method and tables.

## What is here

| Path | What it is |
|---|---|
| `index.html` | The whole site in one file: no external scripts, fonts, trackers or cookies. Built from `src/` and `data/`. |
| `paper/index.html` | The working paper as a standalone page. |
| `src/` | Page markup, styles, the calculation engine, the in-page tests and the paper text. |
| `scripts/prepare_us_longrun.py` | Builds the US series from World Bank gold prices and Robert Shiller's S&P data. |
| `scripts/study.py` | Runs every statistical test and writes `data/results/*.json`. |
| `scripts/fetch_data.py` | Pulls published total-return indices for other markets (see below). |
| `scripts/check_history.py` | Stops an update if months already published have changed by more than a small tolerance. |
| `data/` | The series, the study output and a manifest of what the site shows. |
| `tests/` | Engine tests (Node) and browser tests (Playwright). |
| `build/build.mjs` | Assembles the page and copies the study's numbers into the text. |

## Reproduce everything

```bash
git clone --depth 1 https://github.com/datasets/gold-prices.git /tmp/ext/gp
git clone --depth 1 https://github.com/datasets/s-and-p-500.git /tmp/ext/sp
pip install pandas numpy statsmodels requests yfinance

python scripts/prepare_us_longrun.py /tmp/ext data/markets/us_longrun.csv
python scripts/study.py data/markets/us_longrun.csv data/results/us_longrun.json
node build/build.mjs
node tests/test-engine.mjs index.html
```

The backtest is implemented twice, once in Python (`scripts/study.py`, using statsmodels) and once in JavaScript (`src/engine.js`, which is what the page runs). The tests check that the two agree to the printed precision.

Open `index.html?test=1` in a browser to run the engine tests in the page.

## Data and licences

- **Gold:** World Bank Commodity Price Data, monthly averages, from the copy at [datasets/gold-prices](https://github.com/datasets/gold-prices), which its maintainers publish under the ODC-PDDL.
- **US equities:** Robert Shiller's S&P Composite series, from the copy at [datasets/s-and-p-500](https://github.com/datasets/s-and-p-500). The maintainers apply the ODC-PDDL to their copy and note that the original data carry no explicit licence statement. That copy stops in June 2023; later prices are FRED monthly averages of the S&P 500, an index owned by S&P Dow Jones Indices. The repository stores a total-return series built from these and rebased to 1, not the index levels.
- **Other markets:** `scripts/fetch_data.py` reads total-return index histories from Yahoo Finance (S&P 500 TR), MSCI's public index pages and NSE Indices, and exchange rates from FRED. Those indices belong to their publishers and come with terms of use. Check the terms for your use before running the script or publishing its output. A market appears on the site only after its series passes the checks in the script.

The PDDL statements above are the republishers' own. Nothing here is legal advice.

Code is under the MIT licence. The paper's text may be quoted with attribution.

## Adding or updating markets

The `Update data` workflow runs weekly and on demand. It refreshes the US series, tries each market in `scripts/markets.json`, reruns the study, rebuilds the page, runs the tests and opens a pull request. Nothing reaches the live site until a person merges it. The build refuses to run if new data contradict what the text says, so the wording has to be revised by hand first. For the workflow to open pull requests, turn on “Allow GitHub Actions to create and approve pull requests” under Settings → Actions → General. If a source blocks GitHub's servers, run `python scripts/fetch_data.py IN` (or another key) on your own machine and commit the files it writes.

## Not advice

This is an academic and educational project. Nothing in it is investment, financial, tax or legal advice. Past relationships do not guarantee future results.

Conceptualized and published for public good by Gopala Subramanium.
