/*<DATA>*/
/* ==========================================================================
   DATA — written into this file by build/build.mjs from data/manifest.json,
   data/markets/*.csv and data/results/*.json. Nothing here is typed by hand:
   scripts/ pulls the sources and scripts/study.py produces the results.
   ========================================================================== */
const DATA = /*__DATA__*/;

const MARKETS = {};
for (const m of DATA.markets) MARKETS[m.key] = Object.assign({ fxKey: m.fx ? m.key : null }, m, m.defaults);
MARKETS.CU = { key: 'CU', name: 'Your own data', ccy: 'CUR', sym: '¤', locale: 'en-US', fx: true, fxKey: 'CU', custom: true, fxLabel: 'FX (USD → your currency)', eqName: 'Your equity total-return index', bondName: 'Local 10Y sovereign yield', freq: 'as loaded',
  goldNote: 'Starts as a copy of the first built-in market so the page is never empty. Load your own CSV to replace it.', eqNote: 'Starts as a copy of the first built-in market. Load your own CSV to replace it.',
  pe: DATA.markets[0].defaults.pe, peNote: 'copied from the first built-in market; edit to suit', y10: DATA.markets[0].defaults.y10, y10Note: 'copied from the first built-in market; edit to suit', yReal: DATA.markets[0].defaults.yReal, yRealNote: DATA.markets[0].defaults.yRealNote };
const MARKET_ORDER = DATA.markets.map(m => m.key).concat('CU');

function seriesFor(key) {
  const m = DATA.markets.find(x => x.key === key) || DATA.markets[0];
  return m.dates.map((d, i) => { const [y, mo, dd] = d.split('-').map(Number); return { d, t: Date.UTC(y, mo - 1, dd || 15), gold: m.gold[i], fx: m.fxs ? m.fxs[i] : 1, tri: m.tri[i] }; });
}
const resultsFor = key => { const m = DATA.markets.find(x => x.key === key); return m ? m.results : null; };
/*</DATA>*/
