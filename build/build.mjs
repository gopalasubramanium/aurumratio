// Assembles index.html and paper/index.html from src/ and data/. Run: node build/build.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
const root = new URL('../', import.meta.url), r = f => fs.readFileSync(new URL(f, root), 'utf8');
const manifest = JSON.parse(r('data/manifest.json'));
const markets = manifest.markets.map(m => {
  const lines = r('data/markets/' + m.file).trim().split('\n'), head = lines[0].split(','), col = n => head.indexOf(n);
  const rows = lines.slice(1).map(l => l.split(','));
  const out = Object.assign({}, m, { dates: rows.map(x => x[col('date')]), gold: rows.map(x => +x[col('gold_usd')]), tri: rows.map(x => +x[col('tri')]), results: JSON.parse(r('data/results/' + m.results)) });
  if (m.fx) out.fxs = rows.map(x => +x[col('fx')]);
  for (const k of ['gold', 'tri']) if (out[k].some(v => !(v > 0))) throw new Error(m.key + ': non-positive ' + k);
  return out;
});
const DATA = { updated: manifest.updated, markets };

// {{path|format}} placeholders: every number in the prose comes from the study output
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const ctx = Object.fromEntries(markets.map(m => [m.key.toLowerCase(), Object.assign({ meta: m }, m.results)])); ctx.updated = manifest.updated; ctx.paper_date = manifest.paper_date || manifest.updated;
const minus = s => String(s).replace(/-/g, '−');
const fmt = { d0: v => minus(v.toFixed(0)), d1: v => minus(v.toFixed(1)), d2: v => minus(v.toFixed(2)), d3: v => minus(v.toFixed(3)), d4: v => minus(v.toFixed(4)), s1: v => (v > 0 ? '+' : '') + minus(v.toFixed(1)), s2: v => (v > 0 ? '+' : '') + minus(v.toFixed(2)), s3: v => (v > 0 ? '+' : '') + minus(v.toFixed(3)), s4: v => (v > 0 ? '+' : '') + minus(v.toFixed(4)),
  pct0: v => minus((v * 100).toFixed(0)), pct1: v => minus((v * 100).toFixed(1)), abs0: v => Math.abs(v).toFixed(0), abs1: v => Math.abs(v).toFixed(1), abs2: v => Math.abs(v).toFixed(2), bp2pct: v => minus((v / 100).toFixed(2)), absbp2pct: v => Math.abs(v / 100).toFixed(2), raw: v => String(v),
  ym: v => { const [y, m] = String(v).split('-'); return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1] + ' ' + y; }, year: v => String(v).slice(0, 4),
  date: v => { const [y, m, d] = String(v).split('-'); return +d + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1] + ' ' + y; } };
const fill = (s, where) => s.replace(/\{\{([^}|]+)\|?([a-z0-9]*)\}\}/g, (_, p, f) => {
  let v; if (p.startsWith('calc.')) v = calc[p.slice(5)]; else v = get(ctx, p.trim());
  if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) throw new Error(where + ': no value for {{' + p + '}}');
  return f ? fmt[f](v) : String(v);
});
const us = ctx.us;
const calc = {
  years: Math.floor(us.tilt.active.n / 12), decades_negative: us.by_decade.filter(d => d.active_bps < 0).length, decades: us.by_decade.length,
  windows_negative: Object.values(us.windows).filter(w => w.active.bps < 0).length, windows: Object.keys(us.windows).length,
  first_year: +us.by_decade[0].span.slice(0, 4), last_year: +us.sample[1].slice(0, 4),
  windows_sig: Object.values(us.windows).filter(w => Math.abs(w.active.t) >= 1.96).length,
  port_gap: us.portfolios['static 10% gold'].cagr - us.portfolios['rule (5–15%)'].cagr,
  split_round: +us.split.slice(0, 4) + (+us.split.slice(5, 7) >= 7 ? 1 : 0) // 'before 2000' reads truer than 'before 1999' for a split in November 1999
};
const decadeRows = us.by_decade.map(d => `<tr><td>${d.span}</td><td class="n">${fmt.s1(d.gold_minus_equity_pct)}</td><td class="n">${fmt.s2(d.avg_z)}</td><td class="n">${fmt.s1(d.active_bps)}</td></tr>`).join('');
const windowRows = Object.entries(us.windows).map(([w, v]) => `<tr><td>${w === 'expanding' ? 'Expanding' : (+w / 12) + ' years'}</td><td class="n">${fmt.s1(v.active.bps)}</td><td class="n">${fmt.s2(v.active.t)}</td><td class="n">${fmt.s3(v.reg12.beta)}</td><td class="n">${fmt.s2(v.reg12.t)}</td></tr>`).join('');
const predRows = Object.entries(us.predictive).map(([k, v]) => `<tr><td>${k}</td>` + ['full', 'first_half', 'second_half'].map(p => `<td class="n">${fmt.s4(v[p].beta)}</td><td class="n">${fmt.s2(v[p].t)}</td>`).join('') + `<td class="n">${fmt.d3(v.full.r2)}</td></tr>`).join('');
const afterRows = us.after.map(b => `<tr><td>${b.z}</td><td class="n">${b.n}</td><td class="n">${fmt.s1(b.median_pct)}</td><td class="n">${fmt.s1(b.mean_pct)}</td><td class="n">${fmt.pct0(b.share_gold_ahead)}%</td></tr>`).join('');
const portRows = Object.entries(us.portfolios).map(([k, v]) => `<tr><td>${k[0].toUpperCase() + k.slice(1)}</td><td class="n">${fmt.d2(v.cagr)}</td><td class="n">${fmt.d2(v.vol)}</td><td class="n">${fmt.d2(v.ret_per_vol)}</td><td class="n">${fmt.d1(v.maxdd)}</td></tr>`).join('');
Object.assign(calc, { decadeRows, windowRows, predRows, afterRows, portRows });

// Text that depends on which markets are built in. It is generated, so the wording cannot fall behind the data.
{
  const others = markets.filter(m => m.key !== 'US'), ymText = v => fmt.ym(v), list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const wanted = JSON.parse(r('scripts/markets.json')).markets, missing = wanted.filter(w => !others.some(o => o.key === w.key)).map(w => w.name), hasIN = others.some(o => o.key === 'IN');
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  calc.india_note = hasIN ? 'It matters most for India, where import duty on gold has been changed many times.' : 'It matters most for India, which this page does not yet cover with built-in index data.';
  calc.markets_faq = !others.length
    ? 'Not yet with built-in data. The United States has the longest clean record, so the test was run there first. A pipeline to add published total-return indices for India (Nifty 50 TRI), the world index, the euro area, the United Kingdom and Singapore is in the repository, and results will appear here as each is verified. In the meantime you can paste your own series for any market and the page will run the same tests on it.'
    : 'The market menu at the top of the page has ' + list(others.map(o => esc(o.name) + ' (' + esc(o.eqName) + ', from ' + ymText(o.dates[0]) + ')')) + ', alongside the long United States series. Each uses a published total-return index and runs through the same tests. These histories are much shorter than the United States one, so their results are less certain.' + (missing.length ? ' Not included yet: ' + list(missing.map(esc)) + ', because the source did not return data to the automated request.' : '') + ' You can also paste your own series for any market.';
  const sig = o => o.results.simulation && o.results.simulation.tilt_p_two_sided < 0.05, neg = others.filter(o => o.results.tilt.active.bps < 0).length, nsig = others.filter(sig).length;
  const word = n => ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][n] || String(n);
  calc.one_country = !others.length
    ? 'The United States has the longest clean record. Other markets add exchange-rate movements to the gold leg, and the result may differ. The same code is set up to run on published total-return indices for India, the United Kingdom, the euro area, Singapore and the world index as that data is added.'
    : 'The main test is on United States data. Section 5.9 reports the same test on ' + word(others.length) + ' shorter series from other index providers. Those samples begin between ' + others.map(o => +o.dates[0].slice(0, 4)).sort()[0] + ' and ' + others.map(o => +o.dates[0].slice(0, 4)).sort().pop() + ', which is too short to settle much on their own.';
  calc.other_markets = !others.length
    ? '<p>No other market is included in this version. The same script is set up to run on published total-return indices for other markets as that data is added.</p>'
    : '<p>The same script was run, unchanged, on ' + word(others.length) + ' further series built from published total-return indices, with gold converted at Federal Reserve monthly average exchange rates. These samples are much shorter than the main one, and the rule’s parameters were not adjusted for any of them. Of the ' + word(others.length) + ', ' + word(neg) + ' show a negative tilt, and ' + word(nsig) + (nsig < 2 ? ' is' : ' are') + ' significant at the 5% level on the simulated p-value.</p>' +
      '<table><caption>Table 6. The rule on other series. Tilt is in basis points a year against a constant 10% in gold, acting one month after each reading.</caption><thead><tr><th>Series</th><th>Tilt tested from</th><th class="n">Months</th><th class="n">Tilt</th><th class="n">t</th><th class="n">Simulated p</th><th class="n">12-month slope</th><th class="n">Slope p</th></tr></thead><tbody>' +
      others.map(o => { const R = o.results, t = R.tilt.active, b = R.predictive['12'].full, sm = R.simulation || {}; return '<tr><td>' + esc(o.name) + ': ' + esc(o.eqName) + '</td><td>' + ymText(R.first_signal) + '</td><td class="n">' + t.n + '</td><td class="n">' + fmt.s1(t.bps) + '</td><td class="n">' + fmt.s2(t.t) + '</td><td class="n">' + (sm.tilt_p_two_sided != null ? fmt.d3(sm.tilt_p_two_sided) : '—') + '</td><td class="n">' + fmt.s3(b.beta) + '</td><td class="n">' + (sm.slope_p_two_sided != null ? fmt.d3(sm.slope_p_two_sided) : '—') + '</td></tr>'; }).join('') +
      '</tbody></table><p>These series overlap heavily with one another and with the last part of the United States sample, so they are not independent confirmations. They are reported so that a reader can see the rule was not tested on one market alone.</p>';
}

// The prose states directions and significance in words. If fresh data ever contradicts those words, stop: the copy has to be rewritten by a person first.
{
  const P = us.portfolios, eq = P['equity only'], st = P['static 10% gold'], rl = P['rule (5–15%)'], g2 = us.gate2, sim = us.simulation, t = us.tilt, sig = x => Math.abs(x) >= 1.96;
  const guards = [
    ['the rule trailed a constant holding over the whole period', t.active.bps < 0 && sim.tilt_p_two_sided < 0.05],
    ['most of the shortfall came in the first half', t.first_half.bps < t.second_half.bps && t.first_half.bps < 0],
    ['the second half cannot be told apart from zero', !sig(t.second_half.t) && t.second_half_bootstrap.lo < 0 && t.second_half_bootstrap.hi > 0],
    ['the 12-month slope is positive but not reliable', us.predictive['12'].full.beta > 0 && sim.slope_p_two_sided > 0.05],
    ['every window length shows a shortfall', calc.windows_negative === calc.windows],
    ['the expensive-equity gate points the right way through the bond leg', g2.equity_minus_bond_12m_when_expensive.mean_pct < 0 && sig(g2.bond_leg.t) && !sig(g2.equity_leg.t)],
    ['the real-yield gate is not statistically reliable', !sig(us.gate1.regression.t)],
    ['a constant 10% in gold cost little and lowered risk', eq.cagr - st.cagr < 0.25 && st.vol < eq.vol && st.maxdd > eq.maxdd && rl.cagr <= st.cagr],
    ['no fixed level over the whole sample', us.stationarity.adf_const.p > 0.05 && us.stationarity.kpss.p <= 0.05]
  ].filter(g => !g[1]).map(g => g[0]);
  if (guards.length) throw new Error('The data no longer support these statements in the copy: ' + guards.join('; ') + '. Rewrite src/head.html and src/paper.html before publishing.');
}

const css = r('src/style.css');
const paper = fill(r('src/paper.html'), 'paper').replace(/<table>/g, '<div class="tbl-wrap"><table>').replace(/<\/table>/g, '</table></div>');
const headRaw = fill(r('src/head.html'), 'head');
// structured data: the FAQ block is generated from the visible FAQ so the two can never disagree
const strip = h => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const faq = [...headRaw.matchAll(/<details class="q"><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(m => ({ '@type': 'Question', name: strip(m[1]), acceptedAnswer: { '@type': 'Answer', text: strip(m[2]) } }));
if (faq.length < 5) throw new Error('FAQ not found');
const person = { '@type': 'Person', name: 'Gopala Subramanium', url: 'https://github.com/gopalasubramanium' };
const ld = [
  { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'AurumRatio', url: 'https://gold.eksaar.com/', applicationCategory: 'FinanceApplication', operatingSystem: 'Any (web browser)', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, description: 'Gold-to-equity ratio calculator with a long-run backtest of the mean-reversion rule, open data and a working paper.', author: person, creator: person, dateModified: manifest.updated, inLanguage: 'en', license: 'https://opensource.org/licenses/MIT' },
  { '@context': 'https://schema.org', '@type': 'Dataset', name: 'Gold and S&P Composite total return, monthly, ' + us.sample[0].slice(0, 4) + '–' + us.sample[1].slice(0, 4), description: 'Monthly average gold price (World Bank) and S&P Composite total return built from Robert Shiller\'s data, with the ratio test results.', url: 'https://github.com/gopalasubramanium/aurumratio/tree/main/data', creator: person, isAccessibleForFree: true, temporalCoverage: us.sample[0] + '/' + us.sample[1], distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: 'https://raw.githubusercontent.com/gopalasubramanium/aurumratio/main/data/markets/us_longrun.csv' }] },
  { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq }
];
const head = headRaw.replace('<!--__JSONLD__-->', ld.map(o => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, '\\u003c') + '</script>').join('\n')).replace('/*__CSS__*/', css);
// a strict content policy: only the scripts shipped in this file may run, and nothing loads from elsewhere
const withCSP = html => {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
  const csp = "default-src 'none'; script-src " + hashes.join(' ') + "; style-src 'unsafe-inline'; img-src data:; connect-src https:; base-uri 'none'; form-action 'none'";
  if (!html.includes('<!--__CSP__-->')) throw new Error('CSP slot missing');
  return html.replace('<!--__CSP__-->', '<meta http-equiv="Content-Security-Policy" content="' + csp + '">');
};
const dataJSON = JSON.stringify(DATA).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ''); // data can never close the script element
const page = withCSP(head.replace('<!--__PAPER__-->', paper) + r('src/engine.js') + '\n' + r('src/data.js').replace('/*__DATA__*/', () => dataJSON) + '\n' + r('src/tests.js') + '\n' + r('src/ui.js'));
fs.writeFileSync(new URL('index.html', root), page);
fs.mkdirSync(new URL('paper/', root), { recursive: true });
fs.writeFileSync(new URL('paper/index.html', root), withCSP(fill(r('src/paper-page.html'), 'paper-page').replace('/*__CSS__*/', css).replace('<!--__PAPER__-->', paper)));
fs.writeFileSync(new URL('sitemap.xml', root), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://gold.eksaar.com/</loc><lastmod>${manifest.updated}</lastmod></url>\n  <url><loc>https://gold.eksaar.com/paper/</loc><lastmod>${manifest.updated}</lastmod></url>\n</urlset>\n`);
console.log('index.html', (page.length / 1024).toFixed(1) + ' KB;', 'paper', (paper.length / 1024).toFixed(1) + ' KB;', markets.map(m => m.key + ' ' + m.dates.length + ' obs').join(', '));
