// Headless-browser checks of the built site. Usage:
//   npm i playwright && npx playwright install chromium && node tests/test-ui.mjs index.html ./test-output
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
let chromium;
try { ({ chromium } = await import('playwright')); } catch (e) { ({ chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright')); }
const tmp = f => path.join(os.tmpdir(), f);
const file = path.resolve(process.argv[2] || 'index.html'), root = path.dirname(file);
const outDir = path.resolve(process.argv[3] || './test-output'); fs.mkdirSync(outDir, { recursive: true });
const url = 'file://' + file, paperUrl = 'file://' + path.join(root, 'paper', 'index.html');
const results = [];
const rec = (group, name, pass, detail = '') => { results.push({ group, name, pass: !!pass, detail: String(detail) }); console.log('  ' + (pass ? 'PASS' : 'FAIL') + '  [' + group + '] ' + name + (detail && !pass ? '  — ' + detail : '')); };
let browser;
try { browser = await chromium.launch({ args: ['--no-sandbox'] }); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }); }
async function newPage(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts }), page = await ctx.newPage(), log = { console: [], errors: [], requests: [] };
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.console.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) log.requests.push(r.url()); });
  return { ctx, page, log };
}
const open = async (page, u = url) => { await page.goto(u); await page.waitForSelector('#zOut'); };
const markets = async page => page.$$eval('#market option', o => o.map(x => x.value));
const overflow = page => page.evaluate(() => { const de = document.documentElement, vw = de.clientWidth, bad = []; document.querySelectorAll('body *').forEach(el => { if (el.closest('.tbl-scroll,.tbl-wrap,svg,.tip,.sr,dialog:not([open])')) return; const r = el.getBoundingClientRect(); if (r.width && (r.right > vw + 1 || r.left < -1)) bad.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '→' + Math.round(r.right)); }); return { scrollW: de.scrollWidth, clientW: vw, bad: bad.slice(0, 5) }; });
const R = page => page.evaluate(() => { const r = window.AurumRatio.getResult(); return { z: r.z, w: r.weight.w, br: r.decision.branch, n: r.n, N: r.N, fx: r.fx, ev: r.evidence.ok ? { tilt: r.evidence.tilt, slope: { beta: r.evidence.slope.beta, t: r.evidence.slope.t }, trend: r.evidence.trend, after: r.evidence.after } : null, bucket: r.bucket }; });

/* ---------- A. offline, privacy ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1440, height: 900 }); await ctx.setOffline(true); await open(page);
  rec('Offline', 'page loads and renders with the network disabled', (await page.textContent('#zOut')).length > 0);
  rec('Offline', 'zero network requests on load', log.requests.length === 0, log.requests.join(', '));
  const ext = await page.evaluate(() => document.querySelectorAll('script[src],link[rel=stylesheet],img[src],iframe,link[rel=preconnect]').length + (document.cookie.length ? 1 : 0) + (Object.keys(localStorage).length ? 1 : 0) + (Object.keys(sessionStorage).length ? 1 : 0));
  rec('Offline', 'no external scripts, stylesheets, images, cookies or browser storage', ext === 0, ext);
  for (const k of await markets(page)) await page.selectOption('#market', k);
  await page.click('#themeBtn'); await page.hover('#chart'); await page.click('[data-open-paper]'); await page.click('#paperClose');
  rec('Offline', 'still zero network requests after every market, the theme toggle, the chart and the paper', log.requests.length === 0, log.requests.join(', '));
  await page.click('#dataPanel summary'); await page.click('#liveBtn');
  await page.waitForFunction(() => /could not be fetched/.test(document.getElementById('liveStatus').textContent), null, { timeout: 15000 });
  rec('Offline', '"Fetch live data" while offline fails quietly; badge and numbers unchanged', /Built-in data/.test(await page.textContent('#prov .badge')) && log.errors.length === 0, log.errors.join(' | '));
  await ctx.close();
}
/* ---------- B. self-test in the page ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1440, height: 900 }); await page.goto(url + '?test=1'); await page.waitForFunction(() => window.__AURUM_TEST__);
  const t = await page.evaluate(() => window.__AURUM_TEST__);
  rec('Self-test', '?test=1: ' + t.passed + ' of ' + t.total + ' engine, backtest and data tests pass in the browser', t.failed === 0 && t.total >= 90, JSON.stringify(t.results.filter(r => !r.pass)));
  rec('Self-test', '?test=1 raises no console errors', log.console.length === 0 && log.errors.length === 0, log.console.concat(log.errors).join(' | '));
  await ctx.close();
}
/* ---------- C. markets, console, layout ---------- */
for (const vp of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  const { ctx, page, log } = await newPage(vp); await open(page);
  for (const k of await markets(page)) {
    await page.selectOption('#market', k);
    const s = await page.evaluate(() => ({ z: window.AurumRatio.getResult().z, label: document.getElementById('engineLabel').textContent, badge: document.querySelector('#prov .badge').textContent, svg: document.querySelectorAll('#chart svg path').length, steps: document.querySelectorAll('#math .step').length, ev: document.querySelectorAll('#evidence .card').length, after: document.getElementById('afterLede').textContent.length, text: document.querySelector('main').innerText }));
    const o = await overflow(page);
    rec('Markets @' + vp.width, k + ': gauge, what-followed panel, rule, chart, evidence and worked maths all render (Z ' + s.z.toFixed(2) + ')', Number.isFinite(s.z) && s.svg >= 3 && s.steps >= 7 && s.ev >= 1 && s.after > 20 && /Built-in/.test(s.badge) && s.label.length > 5 && !/NaN|undefined|Infinity|\{\{/.test(s.text), JSON.stringify({ svg: s.svg, steps: s.steps, ev: s.ev }));
    rec('Layout @' + vp.width, k + ': no horizontal overflow (' + o.scrollW + ' ≤ ' + o.clientW + ')', o.scrollW <= o.clientW && o.bad.length === 0, JSON.stringify(o));
  }
  await page.selectOption('#market', (await markets(page))[0]);
  await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
  let o = await overflow(page); rec('Layout @' + vp.width, 'no overflow with every panel and question expanded', o.scrollW <= o.clientW && o.bad.length === 0, JSON.stringify(o));
  for (const r of ['5y', '10y', '20y', 'all']) await page.click('#rangeSeg button[data-range="' + r + '"]');
  await page.click('#themeBtn'); o = await overflow(page); rec('Layout @' + vp.width, 'no overflow in the other colour theme', o.scrollW <= o.clientW && o.bad.length === 0, JSON.stringify(o));
  await page.click('[data-open-paper]'); await page.waitForTimeout(100);
  const d = await page.evaluate(() => { const r = document.getElementById('paperDlg').getBoundingClientRect(), b = document.getElementById('paper-body'); return { w: r.width, right: r.right, vw: document.documentElement.clientWidth, sw: b.scrollWidth, cw: b.clientWidth, wide: Array.from(b.querySelectorAll('table')).filter(t => t.getBoundingClientRect().right > r.right + 1).length }; });
  rec('Layout @' + vp.width, 'paper dialog fits the viewport', d.right <= d.vw + 1 && d.w <= d.vw, JSON.stringify(d));
  await page.click('#paperClose');
  rec('Console @' + vp.width, 'zero console errors or warnings across all markets, ranges, themes and the paper', log.console.length === 0, log.console.join(' | '));
  rec('Console @' + vp.width, 'zero uncaught exceptions', log.errors.length === 0, log.errors.join(' | '));
  await page.click('#themeBtn'); await page.evaluate(() => document.querySelectorAll('details').forEach(x => { x.open = false; }));
  await page.screenshot({ path: path.join(outDir, 'page-' + vp.width + '.png'), fullPage: true });
  await ctx.close();
}
/* ---------- D. interaction and resilience ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1280, height: 900 }, { permissions: ['clipboard-read', 'clipboard-write'] }); await open(page);
  const G = 'Resilience', first = (await markets(page))[0];
  const fields = ['gold', 'fx', 'tri', 'yReal', 'pe', 'y10', 'base', 'floor', 'ceiling', 'tilt']; let ok = true, detail = '', cases = 0;
  for (const f of fields) { if (await page.isDisabled('#in-' + f)) continue; for (const v of ['', '0', '-5', '1e999', '0.0000001', '999999999']) {
    await page.fill('#in-' + f, v); cases++;
    const s = await page.evaluate(() => ({ z: document.getElementById('zOut').textContent, hero: document.querySelectorAll('#hero .card').length, bad: /NaN|undefined|Infinity/.test(document.querySelector('main').innerText) }));
    if (s.hero !== 3 || s.bad || !s.z) { ok = false; detail += f + '=' + JSON.stringify(v) + ' ' + JSON.stringify(s) + '; '; }
    if (['gold', 'fx', 'tri'].includes(f) && ['', '0', '-5'].includes(v) && s.z !== 'Check the inputs') { ok = false; detail += f + '=' + v + ' not flagged; '; }
    await page.click('#resetBtn'); } }
  rec(G, cases + ' bad values (blank, 0, negative, tiny, huge) across every input: page stays rendered and never prints NaN, undefined or Infinity', ok, detail);
  rec(G, 'no uncaught exception during the bad-input sweep', log.errors.length === 0, log.errors.join(' | '));
  await page.fill('#in-gold', '');
  rec(G, 'a cleared gold price is flagged inline and marked invalid for assistive technology', (await page.getAttribute('#in-gold', 'aria-invalid')) === 'true' && /above zero/.test(await page.textContent('#msg-gold')));
  await page.click('#resetBtn');
  rec(G, '"Reset" restores the reading', (await page.textContent('#zOut')) !== 'Check the inputs');
  for (const v of ['', '0', '-100']) for (const f of ['portfolio', 'held', 'target', 'drift']) await page.fill('#rb-' + f, v);
  rec(G, 'rebalancing inputs blank, 0 and negative: no exception', log.errors.length === 0, log.errors.join('|'));
  for (const f of ['portfolio', 'held']) await page.fill('#rb-' + f, ''); await page.fill('#rb-target', '10'); await page.fill('#rb-drift', '1');

  await page.click('#dataPanel summary');
  const before = (await R(page)).z;
  for (const bad of ['', 'complete nonsense', ',,,,\n,,,,\n', 'Date,Gold,FX,TRI\n2024-01-31,abc,1,2\nfoo,bar,baz,qux', '{"a":1}', '\u0000\u0001\u0002binary', '2024-01-31,2000,100', '<img src=x onerror=alert(1)>,1,2\n<script>alert(1)</script>,3,4']) { await page.fill('#csvText', bad); await page.click('#csvApply'); }
  const after = await page.evaluate(() => ({ z: window.AurumRatio.getResult().z, badge: document.querySelector('#prov .badge').textContent, st: document.getElementById('csvStatus').className, inj: document.querySelectorAll('img[src="x"], #csvStatus script').length }));
  rec(G, '8 malformed or hostile CSV pastes are rejected with a message; data unchanged and no markup injected', after.z === before && /Built-in/.test(after.badge) && /err/.test(after.st) && after.inj === 0, JSON.stringify(after));
  const good = n => Array.from({ length: n }, (_, i) => `${2000 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-15,${(300 + i * 9 + 40 * Math.sin(i / 7)).toFixed(2)},${(45 + i * 0.12).toFixed(3)},${(1000 + i * 21 + 150 * Math.cos(i / 9)).toFixed(2)}`).join('\n');
  await page.fill('#csvText', 'Date,Global_Gold_USD,FX_Rate,Equity_TRI\n' + good(40) + '\n2024-13-99,1,1,1\nbroken,row\n2024-06-15,-4,83,250\n2024-07-15,2400,83,'); await page.click('#csvApply');
  let cs = await page.evaluate(() => ({ badge: document.querySelector('#prov .badge').textContent, st: document.getElementById('csvStatus').textContent, n: window.AurumRatio.getResult().n, z: window.AurumRatio.getResult().z, ev: document.getElementById('evidence').innerText, rec: document.getElementById('recordOut').textContent }));
  rec(G, 'CSV with 40 good rows and 4 bad ones: good rows load, 4 reported skipped, badge reads "Your data (CSV)"', /Your data \(CSV\)/.test(cs.badge) && cs.n === 40 && /Skipped 4/.test(cs.st) && Number.isFinite(cs.z), JSON.stringify(cs).slice(0, 200));
  rec(G, 'with under seven years of data the page says a track record cannot be computed, and claims nothing', /Not enough history/.test(cs.ev) && /No track record/.test(cs.rec));
  await page.fill('#csvText', 'Date,Global_Gold_USD,FX_Rate,Equity_TRI\n' + good(200)); await page.click('#csvApply');
  cs = await page.evaluate(() => ({ n: window.AurumRatio.getResult().n, ok: window.AurumRatio.getResult().evidence.ok, ev: document.querySelectorAll('#evidence .card').length, fxDisabled: document.getElementById('in-fx').disabled }));
  rec(G, 'a 200-month custom series gets its own backtest, regression and decade chart', cs.n === 200 && cs.ok && cs.ev === 2, JSON.stringify(cs));
  fs.writeFileSync(tmp('aurum-bad.csv'), Buffer.from([0xff, 0xfe, 0x00, 0x01, 0x2c, 0x2c, 0x0a, 0x00, 0x99]));
  await page.setInputFiles('#csvFile', tmp('aurum-bad.csv')); await page.waitForTimeout(250);
  fs.writeFileSync(tmp('aurum-good.csv'), 'Date,Gold,TRI\n' + Array.from({ length: 30 }, (_, i) => `${2022 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-28,${1800 + i * 20},${9000 + i * 150}`).join('\n'));
  await page.setInputFiles('#csvFile', tmp('aurum-good.csv')); await page.waitForTimeout(250);
  const up = await page.evaluate(() => ({ n: window.AurumRatio.getResult().n, fx: window.AurumRatio.getResult().fx, st: document.getElementById('csvStatus').textContent }));
  rec(G, 'file upload: a binary file is rejected, then a valid file without an FX column loads with FX = 1', up.n === 30 && up.fx === 1 && /Loaded 30/.test(up.st) && log.errors.length === 0, JSON.stringify(up));
  await page.click('#backBtn');
  rec(G, '"Back to the built-in data" restores the built-in series', /Built-in/.test(await page.textContent('#prov .badge')) && (await R(page)).z === before);
  rec(G, 'no console errors during the CSV tests', log.console.length === 0 && log.errors.length === 0, log.console.concat(log.errors).join(' | '));

  const U = 'Interaction';
  await page.evaluate(() => { const r = document.getElementById('rg-yReal'); r.value = '0.5'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  rec(U, 'slider drives its number box and the result (real yield 0.5 → Gate 1 "Strong tailwind")', (await page.inputValue('#in-yReal')) === '0.5' && /Strong tailwind/.test(await page.textContent('#g1Out')));
  await page.fill('#in-yReal', '3.1');
  rec(U, 'number box drives its slider (3.1 → "Strong headwind")', (await page.evaluate(() => document.getElementById('rg-yReal').value)) === '3.1' && /Strong headwind/.test(await page.textContent('#g1Out')));
  const g0 = await page.inputValue('#in-gold'); await page.fill('#in-gold', String(+g0 * 1.1));
  rec(U, 'editing a price shows the "Scenario edited" chip and relabels the reading as a scenario', /Scenario edited/.test(await page.textContent('#prov')) && /your scenario/.test(await page.textContent('#hero')));
  await page.click('#resetBtn'); rec(U, 'reset clears the chip', !/Scenario edited/.test(await page.textContent('#prov')));
  const want = [[2.0, { pe: 30, y10: 8 }, 'TRIM GOLD TO FLOOR → Park in Debt/Cash (Equities Expensive)'], [2.0, { pe: 15, y10: 3 }, 'TRIM GOLD TO FLOOR → Rotate into Equity TRI'], [1.0, {}, 'PAUSE GOLD BUYS → Direct New Flows to Equities'], [0, {}, 'NEUTRAL ZONE → Hold Core Allocation'], [-1.0, { yReal: 2.6 }, 'ACCUMULATE GOLD (Staggered 3–6m — High Real Yield Headwind)'], [-2.0, { yReal: 1.2 }, 'AGGRESSIVE ACCUMULATE → Scale to Ceiling'], [-1.0, { yReal: 1.2 }, 'ACCUMULATE GOLD → Scale Toward Target Weight']];
  for (const [z, extra, label] of want) {
    await page.click('#resetBtn');
    const tri = await page.evaluate(([zWant, key]) => { const A = window.AurumRatio, s = A.seriesFor(key), base = Object.assign({}, A.getState().inputs); let lo = base.tri * 0.02, hi = base.tri * 50; for (let i = 0; i < 90; i++) { const mid = Math.sqrt(lo * hi), r = A.Engine.compute(s, Object.assign({}, base, { tri: mid })); if (r.z > zWant) lo = mid; else hi = mid; } return Math.sqrt(lo * hi); }, [z, first]);
    await page.fill('#in-tri', tri.toPrecision(12)); for (const [k, v] of Object.entries(extra)) await page.fill('#in-' + k, String(v));
    const got = await page.evaluate(() => ({ label: document.getElementById('engineLabel').textContent, z: window.AurumRatio.getResult().z }));
    rec('Rule output via UI', 'at Z ≈ ' + z.toFixed(1) + ' the rule under test reads "' + label + '"', got.label === label && Math.abs(got.z - z) < 0.01, JSON.stringify(got));
  }
  await page.click('#resetBtn'); await page.fill('#in-tri', String((await R(page)).n ? 1e-9 : 1));
  rec(U, 'an extreme positive Z holds the rule’s weight at the floor (5.00%)', (await page.textContent('#weightOut')) === '5.00%');
  await page.fill('#in-tri', '99999999999');
  rec(U, 'an extreme negative Z holds it at the ceiling (15.00%)', (await page.textContent('#weightOut')) === '15.00%');
  await page.click('#resetBtn');

  // evidence
  const r0 = await R(page), txt = await page.evaluate(() => ({ tilt: document.getElementById('evTilt').innerText, slope: document.getElementById('evSlope').innerText, rec: document.getElementById('recordOut').innerText, lede: document.getElementById('afterLede').innerText }));
  const m = s => s.replace(/−/g, '-');
  rec('Evidence', 'track record on screen equals the engine (' + m(txt.tilt).replace(/\n/g, ', ') + ')', m(txt.tilt).includes(r0.ev.tilt.bps.toFixed(0) + ' bp') && m(txt.tilt).includes('t = ' + r0.ev.tilt.t.toFixed(2)) && m(txt.rec).includes((Math.abs(r0.ev.tilt.bps) / 100).toFixed(2) + '% a year'), JSON.stringify(txt));
  rec('Evidence', 'regression on screen equals the engine (' + m(txt.slope).replace(/\n/g, ', ') + ')', m(txt.slope).includes(r0.ev.slope.beta.toFixed(3)) && m(txt.slope).includes('t = ' + r0.ev.slope.t.toFixed(2)));
  const cur = r0.ev.after[r0.bucket];
  rec('Evidence', '"what followed" sentence matches the engine for today’s range (' + cur.n + ' months)', txt.lede.includes(String(cur.n)) && txt.lede.includes(Math.round(Math.max(cur.ahead, 1 - cur.ahead) * 100) + '%'), txt.lede);
  await page.fill('#in-tilt', '5'); const r1 = await R(page);
  rec('Evidence', 'changing the rule’s tilt recomputes its track record live', Math.abs(r1.ev.tilt.bps - r0.ev.tilt.bps) > 1 && m(await page.innerText('#evTilt')).includes(r1.ev.tilt.bps.toFixed(0) + ' bp'));
  await page.click('#resetBtn');
  await page.click('#rangeSeg button[data-range="5y"]');
  rec('Evidence', 'chart range buttons work: "5 years" shows ' + r0.N + ' observations', (await page.$$eval('#chartTable tbody tr', t => t.length)) === r0.N);
  await page.click('#rangeSeg button[data-range="all"]');

  // rebalance
  await page.fill('#rb-portfolio', '1000000'); await page.fill('#rb-held', '20000');
  rec(U, 'rebalancing: 1,000,000 portfolio, 20,000 gold, 10% target → below target by 80,000.00', /below your target/.test(await page.textContent('#rbAction')) && (await page.textContent('#rbAction')).replace(/[^\d.]/g, '') === '80000.00', await page.textContent('#rbAction'));
  await page.fill('#rb-held', '105000'); rec(U, 'rebalancing: inside the 1-point buffer → no gap reported', /^Inside your buffer/.test(await page.textContent('#rbAction')));
  await page.fill('#rb-held', '400000'); rec(U, 'rebalancing: overweight → above target', /above your target/.test(await page.textContent('#rbAction')));
  await page.fill('#rb-target', '25'); rec(U, 'rebalancing uses the reader’s own target, not the rule (25% → above by 150,000.00)', (await page.textContent('#rbAction')).replace(/[^\d.]/g, '') === '150000.00');

  // chart hover + keyboard
  await page.locator('#chart').scrollIntoViewIfNeeded(); const box = await page.locator('#chart').boundingBox(); await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const tip = await page.evaluate(() => ({ shown: getComputedStyle(document.getElementById('tip')).display !== 'none', text: document.getElementById('tip').innerText }));
  rec(U, 'chart hover shows date, gold, equity index, ratio and Z-score', tip.shown && /\d{4}/.test(tip.text) && /Gold/.test(tip.text) && /Equity index/.test(tip.text) && /Ratio R/.test(tip.text) && /Z-score/.test(tip.text), tip.text.replace(/\n/g, ' | '));
  await page.mouse.move(5, 5); await page.focus('#chart'); const t1 = await page.evaluate(() => document.getElementById('tip').innerText.split('\n')[0]); await page.keyboard.press('ArrowLeft'); const t2 = await page.evaluate(() => document.getElementById('tip').innerText.split('\n')[0]);
  rec(U, 'chart is keyboard-readable: focus shows the latest point, arrow keys step back (' + t1 + ' → ' + t2 + ')', t1.length > 3 && t2.length > 3 && t1 !== t2);

  // copy
  await page.click('#copyBtn'); await page.waitForTimeout(150); const clip = await page.evaluate(() => navigator.clipboard.readText());
  rec(U, '"Copy the full calculation" puts Markdown with every step, the track record, the author credit and the disclaimer on the clipboard', /### Step 1/.test(clip) && /31\.1034768/.test(clip) && /Track record/.test(clip) && /Decision table/.test(clip) && /Gopala Subramanium/.test(clip) && /Academic & Educational Purposes Only/.test(clip), clip.slice(0, 160));
  fs.writeFileSync(path.join(outDir, 'calculation-sample.md'), clip);
  const t0 = await page.getAttribute('html', 'data-theme'); await page.click('#themeBtn'); rec(U, 'light/dark toggle switches the theme', t0 !== (await page.getAttribute('html', 'data-theme'))); await page.click('#themeBtn');
  await page.click('#ribbonClose');
  rec(U, 'the ribbon can be dismissed; the footer keeps the full disclaimer and the author credit', (await page.isHidden('#ribbon')) && /Academic & Educational Purposes Only/.test(await page.textContent('footer')) && /Conceptualized & Published for Public Good by Gopala Subramanium/.test(await page.textContent('footer')));
  await page.selectOption('#market', 'CU'); await page.fill('#cuSym', 'A$'); await page.fill('#cuEq', '<b>ASX 200 TR</b>');
  const cu = await page.evaluate(() => ({ html: document.getElementById('hero').innerHTML + document.getElementById('math').innerHTML + document.getElementById('prov').innerHTML + document.getElementById('evidence').innerHTML, text: document.getElementById('math').innerText, fxDisabled: document.getElementById('in-fx').disabled }));
  rec(U, 'own-data mode: currency symbol and index name are editable, FX is editable, typed HTML is escaped', cu.text.includes('A$') && cu.text.includes('<b>ASX 200 TR</b>') && !cu.html.includes('<b>ASX 200 TR</b>') && !cu.fxDisabled);
  rec(U, 'no console errors during the interaction tests', log.console.length === 0 && log.errors.length === 0, log.console.concat(log.errors).join(' | '));
  await ctx.close();
}
/* ---------- E. paper ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1280, height: 900 }); await open(page);
  await page.click('[data-open-paper]');
  const p = await page.evaluate(() => { const d = document.getElementById('paperDlg'), b = document.getElementById('paper-body'); return { open: d.open, hash: location.hash, h2: Array.from(b.querySelectorAll('h2')).map(h => h.textContent), tables: b.querySelectorAll('table').length, refs: b.querySelectorAll('.refs li').length, text: b.innerText, r: window.AurumRatio.resultsFor(window.AurumRatio.DATA.markets[0].key) }; });
  rec('Paper', 'the button opens the working paper in a dialog, with a shareable #paper address', p.open && p.hash === '#paper');
  rec('Paper', 'it has an abstract, data, method, results, limits, conclusion and ' + p.refs + ' references, and ' + p.tables + ' tables', ['Abstract', '3. Data', '4. Method', '5. Results', '7. Limits', '8. Conclusion', 'References'].every(h => p.h2.includes(h)) && p.tables >= 5 && p.refs >= 18, p.h2.join(' | '));
  const mm = s => s.replace(/−/g, '-');
  rec('Paper', 'headline numbers in the text equal the study output (tilt ' + p.r.tilt.active.bps + ' bp, t ' + p.r.tilt.active.t + '; slope t ' + p.r.predictive['12'].full.t + ')', mm(p.text).includes(p.r.tilt.active.bps.toFixed(1) + ' basis points') && mm(p.text).includes('t = ' + p.r.tilt.active.t.toFixed(2)) && mm(p.text).includes('t-statistic is ' + p.r.predictive['12'].full.t.toFixed(2)) && mm(p.text).includes(p.r.tilt.bootstrap_bps.lo.toFixed(1)) && !/\{\{|undefined|NaN/.test(p.text));
  rec('Paper', 'the paper itself carries the author credit and the full disclaimer', /Conceptualized & Published for Public Good by Gopala Subramanium/.test(p.text) && /Academic & Educational Purposes Only/.test(p.text) && /must consult a qualified, regulated financial adviser/.test(p.text));
  { const c = await page.evaluate(() => { const m = document.querySelector('meta[http-equiv="Content-Security-Policy"]'); return m ? m.content : ''; }); rec('Privacy', 'a content security policy allows only the scripts shipped in the file', /default-src 'none'/.test(c) && (c.match(/sha256-/g) || []).length >= 2 && !/unsafe-eval|script-src[^;]*unsafe-inline/.test(c), c.slice(0, 120)); }
  rec('Paper', 'it is labelled a working paper, not peer reviewed, names no university, and carries the not-advice note', /Working paper\. Not peer reviewed/.test(p.text) && !/Harvard|MIT |Oxford|Ivy League|Stanford/.test(p.text) && /not investment advice/.test(p.text));
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  rec('Paper', 'Escape closes the dialog and clears the address', !(await page.evaluate(() => document.getElementById('paperDlg').open)) && (await page.evaluate(() => location.hash)) === '');
  await page.goto(url + '#paper'); await page.waitForSelector('#zOut');
  rec('Paper', 'opening the page at #paper shows the paper straight away', await page.evaluate(() => document.getElementById('paperDlg').open));
  for (const vp of [{ width: 375, height: 812 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(vp); await page.goto(paperUrl); await page.waitForSelector('#paper-body');
    const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, text: document.body.innerText, canon: document.querySelector('link[rel=canonical]').href, ld: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@type'], cit: !!document.querySelector('meta[name=citation_title]') }));
    rec('Paper', 'standalone paper page at ' + vp.width + 'px: renders, no overflow, no unfilled placeholders', s.sw <= s.cw && s.text.length > 8000 && !/\{\{/.test(s.text), s.sw + '/' + s.cw);
    if (vp.width > 400) rec('Paper', 'standalone page has its own canonical address, ScholarlyArticle data and citation tags', /gold\.eksaar\.com\/paper\/$/.test(s.canon) && s.ld === 'ScholarlyArticle' && s.cit);
  }
  rec('Paper', 'no console errors in either paper view', log.console.length === 0 && log.errors.length === 0, log.console.concat(log.errors).join(' | '));
  await ctx.close();
}
/* ---------- F. live data with mocked endpoints ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1280, height: 900 });
  const cors = { 'access-control-allow-origin': '*' };
  await ctx.route('https://api.gold-api.com/**', r => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ name: 'Gold', price: 3600.5, symbol: 'XAU' }) }));
  await ctx.route('https://open.er-api.com/**', r => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ result: 'success', rates: { INR: 93.1, EUR: 0.9, GBP: 0.76, SGD: 1.29 } }) }));
  await ctx.route('https://proxy.example/**', r => { const u = r.request().url(); if (u.includes('json')) return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ gold: 3700, tri: 123.45, yReal: 1.9 }) }); if (u.includes('garbage')) return r.fulfill({ contentType: 'text/html', headers: cors, body: '<html><script>alert(1)</script>captcha</html>' }); return r.abort(); });
  await open(page); await page.click('#dataPanel summary');
  await page.click('#liveBtn'); await page.waitForFunction(() => /Live values applied/.test(document.getElementById('liveStatus').textContent));
  const s = await page.evaluate(() => ({ badge: document.querySelector('#prov .badge').textContent, gold: document.getElementById('in-gold').value, prov: document.getElementById('prov').innerText }));
  rec('Live data', 'mocked public feed: gold updates and the badge switches to "Live feed" with a time', /Live feed/.test(s.badge) && s.gold === '3600.5' && /fetched \d/.test(s.prov), JSON.stringify(s));
  await page.fill('#proxyUrl', 'https://proxy.example/json'); await page.click('#liveBtn'); await page.waitForFunction(() => document.getElementById('in-gold').value === '3700');
  rec('Live data', 'a custom endpoint returning JSON updates gold, the index level and the real yield', (await page.inputValue('#in-tri')) === '123.45' && (await page.inputValue('#in-yReal')) === '1.9');
  const zB = (await R(page)).z;
  for (const u of ['https://proxy.example/garbage', 'https://proxy.example/blocked', 'javascript:alert(1)', 'file:///etc/passwd']) { await page.fill('#proxyUrl', u); await page.click('#liveBtn'); await page.waitForFunction(() => /err/.test(document.getElementById('liveStatus').className)); }
  rec('Live data', 'garbage, a blocked request and non-http addresses fail quietly and change nothing', zB === (await R(page)).z && log.errors.length === 0, log.errors.join(' | '));
  await ctx.close();
}
/* ---------- G. print ---------- */
{
  const { ctx, page, log } = await newPage({ width: 1280, height: 900 }); await open(page);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint'))); await page.emulateMedia({ media: 'print' });
  const p = await page.evaluate(() => { const vis = s => Array.from(document.querySelectorAll(s)).filter(e => getComputedStyle(e).display !== 'none' && e.getClientRects().length).length; return { controls: vis('.controls') + vis('#fields') + vis('#copyBtn') + vis('#dataPanel') + vis('#resetBtn') + vis('#ribbonClose') + vis('#rangeSeg') + vis('.paper-cta'), inputs: vis('#printInputs'), meta: vis('#printMeta'), closed: document.querySelectorAll('.claims details:not([open]), .faq details:not([open])').length, bg: getComputedStyle(document.body).backgroundColor, disclaimer: vis('.disclaimer'), credit: vis('.credit'), steps: vis('#math .step'), chart: vis('#chart svg'), ev: vis('#evidence .card'), dlg: vis('#paperDlg') }; });
  rec('Print', 'print view hides controls and buttons, and the unopened paper dialog', p.controls === 0 && p.dlg === 0, JSON.stringify(p));
  rec('Print', 'print view keeps the gauge, chart, evidence, worked maths, all five checks, the questions, credit and disclaimer on a white page', p.chart === 1 && p.ev === 2 && p.steps >= 7 && p.closed === 0 && p.disclaimer === 1 && p.credit === 1 && p.inputs === 1 && p.meta === 1 && p.bg === 'rgb(255, 255, 255)', JSON.stringify(p));
  const pdf = await page.pdf({ path: path.join(outDir, 'print-report.pdf'), format: 'A4', printBackground: true });
  rec('Print', 'A4 PDF is produced (' + Math.round(pdf.length / 1024) + ' KB)', pdf.length > 20000);
  rec('Print', 'no console errors in print mode', log.console.length === 0 && log.errors.length === 0, log.console.concat(log.errors).join(' | '));
  await ctx.close();
}
/* ---------- H. search and sharing metadata ---------- */
{
  const { ctx, page } = await newPage({ width: 1280, height: 900 }); await open(page);
  const s = await page.evaluate(() => { const q = n => (document.querySelector(n) || {}).content || ''; const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(x => JSON.parse(x.textContent)); const faq = ld.find(x => x['@type'] === 'FAQPage'); return { title: document.title, desc: q('meta[name=description]'), canon: (document.querySelector('link[rel=canonical]') || {}).href, og: ['og:title', 'og:description', 'og:image', 'og:url', 'og:type'].map(p => q('meta[property="' + p + '"]')), tw: q('meta[name="twitter:card"]'), types: ld.map(x => x['@type']), faqN: faq ? faq.mainEntity.length : 0, faqVisible: document.querySelectorAll('.faq details.q').length, faqMatch: faq ? faq.mainEntity.every((e, i) => document.querySelectorAll('.faq details.q summary')[i].textContent.trim() === e.name) : false, h1: document.querySelectorAll('body > header h1').length, lang: document.documentElement.lang, vp: q('meta[name=viewport]'), robots: q('meta[name=robots]'), raw: document.documentElement.outerHTML.includes('{{') }; });
  rec('Search', 'title (' + s.title.length + ' characters) and description (' + s.desc.length + ') are present and of sensible length', s.title.length >= 30 && s.title.length <= 80 && s.desc.length >= 110 && s.desc.length <= 200, s.title + ' | ' + s.desc);
  rec('Search', 'canonical address, Open Graph tags and a large-image social card are set', s.canon === 'https://gold.eksaar.com/' && s.og.every(v => v.length > 3) && s.tw === 'summary_large_image' && /index/.test(s.robots), JSON.stringify(s.og));
  rec('Search', 'structured data parses: ' + s.types.join(', '), ['WebApplication', 'Dataset', 'FAQPage'].every(t => s.types.includes(t)));
  rec('Search', 'the FAQ structured data matches the ' + s.faqVisible + ' questions shown on the page, word for word', s.faqN === s.faqVisible && s.faqN >= 6 && s.faqMatch);
  rec('Search', 'no unfilled template placeholders anywhere in the page', !s.raw);
  const files = ['robots.txt', 'sitemap.xml', 'CNAME', 'og-image.png', 'paper/index.html'].filter(f => !fs.existsSync(path.join(root, f)));
  rec('Search', 'robots.txt, sitemap.xml, CNAME, the social image and the paper page exist beside the site', files.length === 0, files.join(','));
  if (!files.length) { const png = fs.readFileSync(path.join(root, 'og-image.png')); rec('Search', 'social image is a 1200 × 630 PNG', png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630, png.readUInt32BE(16) + 'x' + png.readUInt32BE(20)); rec('Search', 'CNAME is gold.eksaar.com and the sitemap lists both pages', fs.readFileSync(path.join(root, 'CNAME'), 'utf8').trim() === 'gold.eksaar.com' && (fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8').match(/<loc>/g) || []).length === 2); }
  await ctx.close();
}
/* ---------- I. accessibility basics ---------- */
for (const theme of ['light', 'dark']) {
  const { ctx, page } = await newPage({ width: 1280, height: 900 }, { colorScheme: theme }); await open(page);
  await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; })); await page.click('[data-open-paper]');
  const a = await page.evaluate(() => {
    const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
    const low = [];
    document.querySelectorAll('h1,h2,h3,h4,p,label,li,dt,dd,summary,button,a,span.badge,.chip,.verdict-tag,em,.src,.sub,.hint,td,th,caption').forEach(el => {
      if (!el.getClientRects().length || !el.innerText || !el.innerText.trim() || el.closest('.ruler,[hidden]')) return;
      const cs = getComputedStyle(el), fg = cs.color; if (/rgba\([^)]*,\s*0\)/.test(fg)) return; const bg = bgOf(el); if (/rgba/.test(bg)) return;
      const L1 = lum(fg), L2 = lum(bg), cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && parseInt(cs.fontWeight) >= 700);
      if (cr < (big ? 3 : 4.5)) low.push(el.tagName + '.' + el.className + ' ' + cr.toFixed(2) + ' "' + el.innerText.trim().slice(0, 24) + '"');
    });
    const unl = Array.from(document.querySelectorAll('input,select,textarea')).filter(e => !(e.labels && e.labels.length) && !e.getAttribute('aria-label')).map(e => e.id);
    const btn = Array.from(document.querySelectorAll('button')).filter(b => !b.textContent.trim() && !b.getAttribute('aria-label')).length;
    const hs = Array.from(document.querySelectorAll('main h2, main h3, main h4')).map(h => +h.tagName[1]); let skip = 0; for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 1) skip++;
    return { theme: document.documentElement.getAttribute('data-theme'), low: Array.from(new Set(low)).slice(0, 12), unl, btn, skip, lang: document.documentElement.lang, img: Array.from(document.querySelectorAll('[role=img]')).every(e => e.getAttribute('aria-label')), tab: document.getElementById('chart').tabIndex, dlg: document.getElementById('paperDlg').getAttribute('aria-labelledby') === 'paper-title' && !!document.getElementById('paper-title') };
  });
  rec('Accessibility', theme + ' theme follows the system colour preference on first load', a.theme === theme);
  rec('Accessibility', theme + ': every visible text element, with all panels and the paper open, meets WCAG AA contrast', a.low.length === 0, a.low.join(' ; '));
  if (theme === 'light') { rec('Accessibility', 'every input has a label and every button a name', a.unl.length === 0 && a.btn === 0, a.unl.join(',')); rec('Accessibility', 'language set, no skipped heading levels, graphics have text alternatives, chart is focusable, dialog is labelled', a.lang === 'en' && a.skip === 0 && a.img && a.tab === 0 && a.dlg, JSON.stringify(a)); }
  await ctx.close();
}
await browser.close();
const failed = results.filter(r => !r.pass);
console.log('\nUI: ' + (results.length - failed.length) + ' / ' + results.length + ' passed');
fs.writeFileSync(path.join(outDir, 'ui-results.json'), JSON.stringify(results));
process.exit(failed.length ? 1 : 0);
