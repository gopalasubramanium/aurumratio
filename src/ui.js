/* ==========================================================================
   UI — state, rendering and events. All numbers come from Engine.compute().
   ========================================================================== */
(() => {
  const E = Engine;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const fin = Number.isFinite;

  const state = { market: MARKET_ORDER[0], source: 'baseline', series: [], inputs: {}, ref: {}, live: null, csv: null, range: 'all', rb: { portfolio: '', held: '', target: '10', drift: '1.0' }, cu: { sym: '¤', eq: 'Your equity total-return index' } };
  let res = null, chart = null, hoverIdx = -1;

  const cleanSym = v => String(v == null ? '' : v).replace(/[<>&"'`]/g, '').slice(0, 6) || '¤'; // the symbol is printed into markup, so it never carries markup characters
  const M = () => { const m = MARKETS[state.market]; return m.custom ? Object.assign({}, m, { sym: cleanSym(state.cu.sym), eqName: state.cu.eq || 'Your equity total-return index' }) : Object.assign({}, m, { sym: cleanSym(m.sym) }); };
  const extent = a => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; }; // no spread: arrays can be long
  const unit = () => (res && /^monthly/.test(res.freq) ? 'months' : 'readings'), unit1 = () => (res && /^monthly/.test(res.freq) ? 'month' : 'reading');
  let timer = 0;
  const schedule = () => { if (state.series.length > 3000) { clearTimeout(timer); timer = setTimeout(render, 160); } else render(); };
  const usesFx = () => !!M().fx;

  /* ---------- formatting ---------- */
  const nf = (x, dp, loc) => { if (!fin(x)) return '—'; try { return x.toLocaleString(loc || 'en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }); } catch (e) { return x.toFixed(dp); } };
  const neg = (x, dp, loc) => fin(x) ? (x < 0 ? '−' : '') + nf(Math.abs(x), dp, loc) : '—';
  const sgn = (x, dp) => fin(x) ? (x < 0 ? '−' : '+') + nf(Math.abs(x), dp) : '—';
  const money = (x, dp) => fin(x) ? (x < 0 ? '−' : '') + M().sym + nf(Math.abs(x), dp === undefined ? 2 : dp, M().locale) : '—';
  const sig = (x, n) => fin(x) && x !== 0 ? nf(x, clamp((n || 6) - 1 - Math.floor(Math.log10(Math.abs(x))), 0, 12)) : fin(x) ? '0' : '—';
  const rdp = () => { const b = fin(res.mu) && res.mu > 0 ? res.mu : fin(res.R) && res.R > 0 ? res.R : 1; return clamp(4 - Math.floor(Math.log10(b)), 2, 9); };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fmtDate = d => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); return (dd ? dd + ' ' : '') + MON[m - 1] + ' ' + y; };
  const fmtMonth = d => { if (!d) return ''; const [y, m] = d.split('-').map(Number); return MON[m - 1] + ' ' + y; };
  const longMonth = d => { if (!d) return 'the latest observation'; const [y, m] = d.split('-').map(Number); return MONTH[m - 1] + ' ' + y; };
  const rowLabel = (h, i) => h.d ? fmtDate(h.d) : 'Row ' + (i + 1);
  const trimNum = (v, dp) => fin(v) ? String(+v.toFixed(dp)) : '';
  const pct = (x, dp) => fin(x) ? nf(x * 100, dp === undefined ? 0 : dp) + '%' : '—';
  const bpText = bps => fin(bps) ? nf(Math.abs(bps) / 100, 2) + '% a year' : '—';

  const ZONES = [['Far below', 12.5], ['Below', 33.333], ['Typical', 50], ['Above', 66.667], ['Far above', 87.5]];
  const ZONE_TEXT = ['far below its five-year range', 'below its five-year average', 'close to its five-year average', 'above its five-year average', 'far above its five-year range'];

  /* ---------- inputs ---------- */
  const FIELDS = [
    { g: 'Prices at the latest observation' },
    { k: 'gold', label: 'Global gold', unit: 'USD per troy oz', dp: 2, rel: true },
    { k: 'fx', label: () => M().fxLabel, unit: () => usesFx() ? 'local currency per USD' : 'not used', dp: 4, rel: true },
    { k: 'tri', label: () => M().eqName, unit: 'index level', dp: 4, rel: true },
    { g: 'Settings of the rule under test' },
    { k: 'base', label: 'Base gold weight', unit: '%', dp: 2, min: 0, max: 30, step: 0.5 },
    { k: 'tilt', label: 'Tilt per 1σ of Z', unit: '% points', dp: 2, min: 0, max: 10, step: 0.1 },
    { k: 'floor', label: 'Floor', unit: '%', dp: 2, min: 0, max: 30, step: 0.5 },
    { k: 'ceiling', label: 'Ceiling', unit: '%', dp: 2, min: 0, max: 40, step: 0.5 },
    { g: 'Macro gates of the rule' },
    { k: 'yReal', label: 'US 10Y real yield (TIPS)', unit: '%', dp: 2, min: -2, max: 6, step: 0.01, src: () => M().yRealNote },
    { k: 'pe', label: 'Equity index P/E', unit: '×', dp: 2, min: 5, max: 50, step: 0.05, src: () => M().peNote },
    { k: 'y10', label: () => M().bondName, unit: '%', dp: 2, min: 0, max: 12, step: 0.01, src: () => M().y10Note }
  ];
  const RB_FIELDS = [
    { k: 'portfolio', label: 'Total portfolio value', unit: () => M().sym, ph: 'optional' },
    { k: 'held', label: 'Current gold holding', unit: () => M().sym, ph: 'optional' },
    { k: 'target', label: 'Your target gold weight', unit: '%', ph: '10' },
    { k: 'drift', label: 'Drift buffer', unit: '% points', ph: '1.0' }
  ];
  const val = f => (typeof f === 'function' ? f() : f);
  const niceStep = v => Math.pow(10, Math.floor(Math.log10(v)));

  function buildFields() {
    const box = $('fields'); box.textContent = '';
    for (const f of FIELDS) {
      if (f.g) { const h = document.createElement('div'); h.className = 'fgroup'; h.textContent = f.g; box.appendChild(h); continue; }
      const ref = E.num(state.ref[f.k]);
      let min = f.min, max = f.max, step = f.step;
      if (f.rel) { const b = fin(ref) && ref > 0 ? ref : 1; step = niceStep(b / 500); min = Math.round((b * 0.5) / step) * step; max = Math.round((b * 1.5) / step) * step; }
      const fixed = f.k === 'fx' && !usesFx();
      const d = document.createElement('div'); d.className = 'f';
      d.innerHTML = '<label for="in-' + f.k + '"><span>' + esc(val(f.label)) + '</span><span>' + esc(val(f.unit)) + '</span></label>' +
        '<div class="ctl"><input type="range" id="rg-' + f.k + '" min="' + min + '" max="' + max + '" step="' + step + '" aria-label="' + esc(val(f.label)) + ' slider"' + (fixed ? ' disabled' : '') + '>' +
        '<input type="number" id="in-' + f.k + '" inputmode="decimal" step="any" autocomplete="off" aria-describedby="msg-' + f.k + '"' + (fixed ? ' disabled' : '') + '></div>' +
        '<div class="msg" id="msg-' + f.k + '"></div>' + (f.src ? '<div class="src">' + esc(val(f.src)) + '</div>' : '');
      box.appendChild(d);
      const inp = d.querySelector('input[type=number]'), rg = d.querySelector('input[type=range]');
      inp.value = trimNum(E.num(state.inputs[f.k]), f.dp); rg.value = fin(E.num(state.inputs[f.k])) ? E.num(state.inputs[f.k]) : min;
      inp.addEventListener('input', () => { state.inputs[f.k] = inp.value; const v = E.num(inp.value); if (fin(v)) rg.value = v; schedule(); });
      rg.addEventListener('input', () => { inp.value = trimNum(+rg.value, f.dp); state.inputs[f.k] = inp.value; schedule(); });
    }
    const rb = $('rbFields'); rb.textContent = '';
    for (const f of RB_FIELDS) {
      const d = document.createElement('div'); d.className = 'f';
      d.innerHTML = '<label for="rb-' + f.k + '"><span>' + esc(f.label) + '</span><span>' + esc(val(f.unit)) + '</span></label><div class="ctl" style="grid-template-columns:1fr"><input type="number" id="rb-' + f.k + '" inputmode="decimal" step="any" min="0" autocomplete="off" placeholder="' + f.ph + '"></div>';
      rb.appendChild(d);
      const inp = d.querySelector('input'); inp.value = state.rb[f.k];
      inp.addEventListener('input', () => { state.rb[f.k] = inp.value; renderRebalance(); });
    }
  }

  function setReference(series, keep) {
    const m = MARKETS[state.market], last = series[series.length - 1] || {}, W = E.DEFAULT_WEIGHTS, had = state.inputs.base !== undefined;
    const w = keep && had ? { base: state.inputs.base, floor: state.inputs.floor, ceiling: state.inputs.ceiling, tilt: state.inputs.tilt } : { base: W.base, floor: W.floor, ceiling: W.ceiling, tilt: W.tilt };
    const macro = keep === 'macro' && had ? { yReal: state.inputs.yReal, pe: state.inputs.pe, y10: state.inputs.y10 } : { yReal: m.yReal, pe: m.pe, y10: m.y10 };
    state.series = series;
    state.ref = { gold: last.gold, fx: last.fx, tri: last.tri, yReal: m.yReal, pe: m.pe, y10: m.y10, base: W.base, floor: W.floor, ceiling: W.ceiling, tilt: W.tilt };
    state.inputs = Object.assign({ gold: last.gold, fx: last.fx, tri: last.tri }, macro, w);
  }
  function loadMarket(key) {
    state.market = key; state.source = 'baseline'; state.live = null; state.csv = null;
    setReference(seriesFor(key), true);
    $('customBox').hidden = !MARKETS[key].custom;
    $('csvStatus').textContent = ''; $('csvStatus').className = 'status'; $('liveStatus').textContent = ''; $('liveStatus').className = 'status';
    buildFields(); buildRange(); renderProvenanceList(); render();
  }
  const edited = () => ['gold', 'fx', 'tri'].some(k => { const a = E.num(state.inputs[k]), b = E.num(state.ref[k]); return !(fin(a) && fin(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))); });
  const lastDate = () => { const h = res.hist[res.n - 1]; return h && h.d; };

  /* ---------- provenance ---------- */
  function sourceText() {
    if (state.source === 'custom' && state.csv) return ['Your data (CSV)', state.csv.n + ' rows' + (state.csv.first ? ', ' + fmtDate(state.csv.first) + ' to ' + fmtDate(state.csv.last) : '') + ', ' + res.freq + '. Loaded ' + state.csv.at + '.'];
    if (state.source === 'live' && state.live) return ['Live feed', state.live.what + ' fetched ' + state.live.at + '. History' + (state.live.tri ? '' : ' and the equity index') + ' from the built-in data.'];
    const first = res.hist[0];
    return ['Built-in data', (M().freq ? M().freq[0].toUpperCase() + M().freq.slice(1) + ', ' : '') + fmtDate(first && first.d) + ' to ' + fmtDate(lastDate()) + '. Built ' + fmtDate(DATA.updated) + '.'];
  }
  function renderProv() {
    const [label, text] = sourceText(), m = M();
    $('prov').innerHTML = '<span class="badge" data-src="' + state.source + '"><i></i>' + esc(label) + '</span><span>' + esc(text) + ' ' + esc(m.name) + ': gold against ' + esc(m.eqName) + '.</span>' + (edited() ? '<span class="chip">Scenario edited: the latest point reflects your inputs</span>' : '');
    $('printMeta').textContent = m.name + ': gold against ' + m.eqName + '. ' + label + ': ' + text + (edited() ? ' Scenario edited.' : '') + ' Printed ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + '.';
  }
  function renderProvenanceList() {
    const m = M(), li = (a, b) => '<li><b>' + esc(a) + '.</b> ' + esc(b) + '</li>';
    $('provList').innerHTML =
      li('Gold', m.goldNote) + li('Equities', m.eqNote) +
      li('Latest observation', 'The built-in series are monthly averages, so the latest point is a month’s average and can be weeks old. Type today’s gold price and index level into the inputs, or use live prices, to bring the reading up to date. Averages are also smoother than month-end prices.') +
      li('Macro inputs', 'The P/E (' + m.peNote + '), the bond yield (' + m.y10Note + ') and the real yield (' + m.yRealNote + ') are dated defaults for the rule’s gates. They are editable and do not affect the Z-score or the backtest.') +
      li('Window', 'The Z-score uses the 60 most recent monthly observations, including the current one. History uses the 60 months ending at each date.') +
      li('Backtest', 'The track record is recomputed in your browser from the series on this page. It ignores trading costs and taxes, which would make the rule look slightly worse. The working paper reports the same test from separate code, with costs.') +
      li('Limits', 'One market, two long gold cycles. Results for other markets may differ and are not shown until official index data has been added and checked.');
  }

  /* ---------- hero ---------- */
  function renderHero() {
    const m = M(), z = res.z, ev = res.evidence, d = res.decision, w = res.weight, b = res.bucket, dp = rdp();
    const zp = fin(z) ? ((clamp(z, -3, 3) + 3) / 6) * 100 : 50;
    let h = '<article class="card tone" data-tone="neutral"><h3>Where the ratio stands</h3>';
    if (fin(z)) {
      h += '<div class="zrow"><span class="zpill" id="zOut">' + sgn(z, 2) + 'σ</span><span class="sub" style="margin:0" id="zText">' + (Math.abs(z) < 0.005 ? 'exactly at' : nf(Math.abs(z), 2) + ' standard deviations ' + (z > 0 ? 'above' : 'below')) + ' its five-year average</span></div>' +
        '<p class="fact">In ' + esc(edited() ? 'your scenario' : longMonth(lastDate())) + ' one gram of gold bought <span class="num">' + nf(res.R, dp) + '</span> units of the ' + esc(m.eqName) + ' index. Its five-year average is <span class="num">' + nf(res.mu, dp) + '</span>.</p>';
    } else {
      const errs = Object.values(res.errors);
      h += '<p class="verdict" id="zOut">Check the inputs</p><p class="fact">' + esc(errs[0] || 'The page needs a gold price, an exchange rate and an index level above zero, plus enough history.') + '</p>';
    }
    h += '<div class="ruler" role="img" aria-label="Z-score scale from minus three to plus three"><div class="ruler-track"><i></i><i></i><i></i><i></i><i></i></div>' + (fin(z) ? '<div class="ruler-mark" style="left:' + zp.toFixed(2) + '%"></div>' : '') +
      [[-1.5, 25], [-0.5, 41.667], [0.5, 58.333], [1.5, 75]].map(([v, p]) => '<span class="ruler-tick" style="left:' + p + '%">' + sgn(v, 1) + '</span>').join('') +
      ZONES.map(([t, p]) => '<span class="ruler-zone" style="left:' + p + '%">' + t + '</span>').join('') + '</div>' +
      '<p class="caveat">This describes the last five years. It is not a forecast, as the next panel shows.</p></article>';

    h += '<article class="card"><h3>What followed readings like this</h3>';
    const cur = ev.ok && b >= 0 ? ev.after[b] : null;
    if (cur && cur.n >= 12) {
      const ahead = cur.ahead >= 0.5, mx = Math.max(...ev.after.filter(a => a.n).map(a => Math.abs(a.median))) || 1;
      h += '<p class="lede" id="afterLede">In the <b>' + cur.n + '</b> earlier ' + unit() + ' with a Z-score ' + esc(ZONE_TEXT[b].startsWith('close') ? 'this close to average' : 'this ' + (b < 2 ? 'low' : 'high')) + ', gold ' + (ahead ? 'beat' : 'lagged') + ' equities over the next year <b>' + pct(ahead ? cur.ahead : 1 - cur.ahead) + '</b> of the time.</p>' +
        '<div class="bk">' + ev.after.map((a, i) => {
          const wdt = a.n ? (Math.abs(a.median) / mx) * 50 : 0;
          return '<div class="bk-row' + (i === b ? ' now' : '') + '"><span>Z ' + esc(a.label) + (i === b ? '<span class="sr"> (today’s range)</span>' : '') + '</span><div class="bk-bar"><i style="' + (a.median < 0 ? 'right:50%' : 'left:50%') + ';width:' + wdt.toFixed(1) + '%"></i></div><span class="num">' + (a.n ? sgn(a.median * 100, 1) : '—') + '</span></div>';
        }).join('') + '</div>' +
        '<p class="caveat">Bars show the median gold return minus equity return over the year that starts one ' + unit1() + ' after the reading, in percentage points. The highlighted row is today’s range. Past frequencies from overlapping periods, not a forecast.' + (cur.n < 60 ? ' Only ' + cur.n + ' ' + unit() + ' fall in today’s range, and they come from very few separate episodes, so this says little.' : '') + '</p>';
    } else h += '<p class="fact" id="afterLede">Not enough history is loaded to say. The page needs at least seven years of data, and at least a year of readings in this range, to show what followed.</p>';
    h += '</article>';

    h += '<article class="card"><h3>The rule, and its record</h3><p class="sub">The rule under test sorts this reading into <span id="branchOut">branch ' + d.branch + ' of 7</span>. The label it attaches, quoted as written:</p><p class="rule-out" id="engineLabel">' + esc(d.label) + '</p><p class="sub">That is the rule’s wording, not an instruction from this page. Its record follows.</p>';
    if (fin(w.w)) h += '<p class="sub">and would set gold at <span class="num" id="weightOut">' + nf(w.w, 2) + '%</span> of the portfolio' + (w.clamped ? ' (held at the ' + w.clamped + ')' : '') + '.</p>';
    else h += '<p class="sub" id="weightOut">—</p>';
    if (ev.ok) {
      const t = ev.tilt, h2 = ev.secondHalf, base = nf(E.num(state.inputs.base), 0) + '%', cls = Math.abs(t.t) >= 1.96 ? (t.bps > 0 ? ' pos' : ' neg') : '';
      h += '<p class="record' + cls + '" id="recordOut">' + (Math.abs(t.bps) < 0.5 ? 'On this data, following the rule <b>made no measurable difference</b> against a constant ' + base + ' in gold.' : Math.abs(t.t) < 1.96 ? 'On this data, following the rule <b>made no reliable difference</b> against a constant ' + base + ' in gold: ' + sgn(t.bps / 100, 2) + '% a year (t = ' + neg(t.t, 2) + ').' : 'On this data, following the rule <b>' + (t.bps > 0 ? 'added ' : 'cost ') + bpText(t.bps) + '</b> against a constant ' + base + ' in gold (t = ' + neg(t.t, 2) + ').') +
        (fin(h2.bps) && h2.n >= 2 * ev.k ? ' In the second half of the period the figure is ' + sgn(h2.bps / 100, 2) + '% a year' + (Math.abs(h2.t) < 1.96 ? ', which cannot be told apart from zero.' : ' (t = ' + neg(h2.t, 2) + ').') : '') + '</p>';
    }
    else h += '<p class="record" id="recordOut">No track record can be computed from the data loaded.</p>';
    const g1 = res.gate1, g2 = res.gate2, c1 = { headwind: 'red', neutral: 'amber', tailwind: 'green', na: '' }[g1.code], c2 = { expensive: 'red', normal: 'green', na: '' }[g2.code];
    h += '<div class="gates"><div class="gate"><span class="dot" data-c="' + c1 + '"></span><span><b>Gate 1, real yield:</b> <span id="g1Out">' + esc(g1.label) + '</span> <span class="v num">' + (fin(res.yReal) ? '(' + neg(res.yReal, 2) + '%)' : '') + '</span></span></div>' +
      '<div class="gate"><span class="dot" data-c="' + c2 + '"></span><span><b>Gate 2, equity spread:</b> <span id="g2Out">' + esc(g2.label) + '</span> <span class="v num">' + (fin(res.spread) ? '(' + neg(res.spread, 2) + '%)' : '') + '</span></span></div></div>' +
      '<p class="caveat">The rule is shown because it is what was tested. The page does not recommend following it.</p></article>';
    $('hero').innerHTML = h;
  }

  /* ---------- chart ---------- */
  function ticks(lo, hi, n) {
    const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p, out = [];
    if (!(step > 0) || !fin(step)) return { out, dp: 0 };
    for (let v = Math.ceil(lo / step) * step, c = 0; v <= hi + step * 1e-9 && c < 40 && v + step !== v; v += step, c++) out.push(+v.toPrecision(12)); // bounded: huge values cannot spin here
    return { out, dp: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
  }
  function logTicks(lo, hi) { const out = []; for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const k of [1, 2, 5]) { const v = k * Math.pow(10, e); if (v >= lo && v <= hi) out.push(v); } return out; }
  const RANGES = [['5y', '5 years', 5], ['10y', '10 years', 10], ['20y', '20 years', 20], ['all', 'All', Infinity]];
  function buildRange() {
    const box = $('rangeSeg'); box.textContent = '';
    RANGES.forEach(([k, label]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.range = k; b.setAttribute('aria-pressed', String(state.range === k)); b.addEventListener('click', () => { state.range = k; buildRange(); drawChart(); }); box.appendChild(b); });
  }
  function drawChart() {
    const box = $('chart'), W = Math.max(280, Math.round(box.clientWidth || 800)), small = W < 560, H = small ? 280 : 380;
    const m = { l: small ? 46 : 60, r: small ? 54 : 76, t: 12, b: 28 }, pts = [];
    const span = RANGES.find(r => r[0] === state.range)[2], from = Math.max(0, fin(span) ? res.n - Math.round(span * res.perYear) : 0);
    for (let i = from; i < res.n; i++) { const h = res.hist[i], full = res.roll.cnt[i] >= res.N; pts.push({ i, d: h.d, t: h.t, R: h.R, clean: h.clean, tri: h.tri, mu: full ? res.roll.mu[i] : NaN, sd: full ? res.roll.sd[i] : NaN, z: full ? res.roll.z[i] : NaN }); }
    const ys = []; pts.forEach(p => { if (fin(p.R)) ys.push(p.R); if (fin(p.mu) && fin(p.sd)) ys.push(p.mu + 2 * p.sd, Math.max(p.mu - 2 * p.sd, 0)); });
    hoverIdx = -1; $('tip').style.display = 'none';
    if (pts.length < 2 || ys.length < 2) { chart = null; box.innerHTML = '<p class="chart-note">Not enough valid data to draw the chart. Check the inputs or load at least 3 rows.</p>'; $('chartTable').textContent = ''; $('chartNote').textContent = ''; return; }
    const rs = pts.map(p => p.R).filter(v => fin(v) && v > 0); let [lo, hi] = extent(ys); const [rlo, rhi] = extent(rs);
    const useLog = rs.length > 1 && rhi / rlo > 5; // long histories span orders of magnitude
    if (useLog) { lo = rlo / 1.35; hi *= 1.12; } else { if (hi === lo) { hi += Math.abs(hi) * 0.05 || 1; lo -= Math.abs(lo) * 0.05 || 1; } const pad = (hi - lo) * 0.06; lo -= pad; hi += pad; }
    const useT = pts.every(p => fin(p.t)), x0 = useT ? pts[0].t : 0, x1 = useT ? pts[pts.length - 1].t : pts.length - 1, pw = W - m.l - m.r, ph = H - m.t - m.b;
    const X = (p, k) => m.l + (x1 === x0 ? 0.5 : ((useT ? p.t : k) - x0) / (x1 - x0)) * pw;
    const Y = v => m.t + (1 - (useLog ? (Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) : (v - lo) / (hi - lo))) * ph;
    pts.forEach((p, k) => { p.x = X(p, k); });
    const line = get => { let s = '', pen = false; pts.forEach(p => { const v = get(p); if (!fin(v)) { pen = false; return; } s += (pen ? 'L' : 'M') + p.x.toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); return s; };
    const band = k => { let s = '', seg = []; const flush = () => { if (seg.length > 1) s += 'M' + seg.map(p => p.x.toFixed(1) + ' ' + Y(p.mu + k * p.sd).toFixed(1)).join('L') + 'L' + seg.slice().reverse().map(p => p.x.toFixed(1) + ' ' + Y(p.mu - k * p.sd).toFixed(1)).join('L') + 'Z'; seg = []; }; pts.forEach(p => { if (fin(p.mu) && fin(p.sd)) seg.push(p); else flush(); }); flush(); return s; };
    const yt = useLog ? { out: logTicks(lo, hi), dp: 0 } : ticks(lo, hi, small ? 4 : 5), dpAll = rdp();
    let g = '';
    yt.out.forEach(v => { const y = Y(v).toFixed(1); g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--rule-2)" stroke-width="1"/><text x="' + (m.l - 8) + '" y="' + y + '" dy="4" text-anchor="end">' + (useLog ? sig(v, 1) : nf(v, yt.dp)) + '</text>'; });
    const yrs = useT ? (x1 - x0) / (365.25 * 864e5) : 0;
    if (useT && yrs > 1.5) {
      const y0 = new Date(x0).getUTCFullYear() + 1, y1 = new Date(x1).getUTCFullYear(), every = yrs > 40 ? 10 : yrs > 16 ? 5 : yrs > 8 ? 2 : 1;
      for (let y = Math.ceil(y0 / every) * every; y <= y1; y += every) { const tx = m.l + ((Date.UTC(y, 0, 1) - x0) / (x1 - x0)) * pw; g += '<line x1="' + tx.toFixed(1) + '" x2="' + tx.toFixed(1) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b + 5) + '" style="stroke:var(--rule)"/><text x="' + tx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + y + '</text>'; }
    } else {
      const n = Math.min(5, pts.length);
      for (let j = 0; j < n; j++) { const k = Math.round((j * (pts.length - 1)) / Math.max(1, n - 1)), p = pts[k]; g += '<text x="' + p.x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (j === 0 ? 'start' : j === n - 1 ? 'end' : 'middle') + '">' + esc(p.d ? fmtMonth(p.d) : '#' + (p.i + 1)) + '</text>'; }
    }
    g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b) + '" style="stroke:var(--rule)"/>';
    g += '<path d="' + band(2) + '" style="fill:var(--band);fill-opacity:var(--band-a1)"/><path d="' + band(1.5) + '" style="fill:var(--band);fill-opacity:var(--band-a2)"/>';
    g += '<path d="' + line(p => p.mu) + '" fill="none" style="stroke:var(--series-mu)" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/>';
    g += '<path d="' + line(p => p.R) + '" fill="none" style="stroke:var(--series-r)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    const lastB = pts.slice().reverse().find(p => fin(p.mu) && fin(p.sd)), lastR = pts.slice().reverse().find(p => fin(p.R)), labs = [];
    if (lastB) [['+2σ', 2], ['+1.5σ', 1.5], ['μ', 0], ['−1.5σ', -1.5], ['−2σ', -2]].forEach(([t, k]) => { const v = lastB.mu + k * lastB.sd; if (!useLog || v > lo) labs.push({ t, y: Y(v) }); });
    if (lastR) labs.push({ t: 'R ' + sig(lastR.R, 3), y: Y(lastR.R), strong: true });
    labs.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 13) labs[i].y = labs[i - 1].y + 13;
    for (let i = labs.length - 1; i >= 0; i--) { const cap = H - m.b - (labs.length - 1 - i) * 13; if (labs[i].y > cap) labs[i].y = cap; }
    labs.forEach(l => { g += '<text class="dl' + (l.strong ? ' strong' : '') + '" x="' + (W - m.r + 8) + '" y="' + l.y.toFixed(1) + '" dy="4">' + esc(l.t) + '</text>'; });
    if (lastR) g += '<circle cx="' + lastR.x.toFixed(1) + '" cy="' + Y(lastR.R).toFixed(1) + '" r="4.5" style="fill:var(--series-r);stroke:var(--surface)" stroke-width="2"/>';
    g += '<line id="cxLine" y1="' + m.t + '" y2="' + (H - m.b) + '" style="stroke:var(--ink-3);display:none" stroke-width="1"/><circle id="cxDot" r="5" style="fill:var(--series-r);stroke:var(--surface);display:none" stroke-width="2"/>';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' + g + '</svg>';
    chart = { pts, Y, W, H, m };
    const first = pts[0], last = pts[pts.length - 1], mk = M();
    box.setAttribute('aria-label', 'Line chart of the gold to ' + mk.eqName + ' ratio over ' + pts.length + ' observations' + (first.d ? ', ' + fmtMonth(first.d) + ' to ' + fmtMonth(last.d) : '') + '. Latest ratio ' + nf(res.R, dpAll) + ', Z-score ' + (fin(res.z) ? sgn(res.z, 2) : 'not available') + '. Use the left and right arrow keys to read values.');
    $('chartLead').textContent = 'How many units of the ' + mk.eqName + ' index one gram of gold buys, with the band it has usually sat in over the previous five years.' + (useLog ? ' The vertical scale is logarithmic, so equal distances are equal percentage moves.' : '');
    $('chartNote').textContent = (res.shortWindow ? 'Only ' + res.n + ' observations are loaded, fewer than the ' + res.fullN + ' that make five years of ' + res.freq + ' data, so the statistics use all of them. ' : '') + (useLog && pts.some(p => fin(p.mu) && p.mu - 2 * p.sd <= lo) ? 'Where the lower band would fall below the bottom of the scale it runs off the chart. ' : '') + (edited() ? 'The final point is your scenario.' : '');
    const show = pts.slice(-600).reverse();
    $('chartTable').innerHTML = '<table><thead><tr><th>Date</th><th class="n">Gold (' + esc(mk.sym) + '/g)</th><th class="n">Equity index</th><th class="n">Ratio R</th><th class="n">Mean μ</th><th class="n">σ</th><th class="n">Z</th></tr></thead><tbody>' +
      show.map(p => '<tr><td>' + esc(rowLabel(p, p.i)) + '</td><td class="n">' + nf(p.clean, 2, mk.locale) + '</td><td class="n">' + nf(p.tri, 2) + '</td><td class="n">' + nf(p.R, dpAll) + '</td><td class="n">' + nf(p.mu, dpAll) + '</td><td class="n">' + nf(p.sd, dpAll) + '</td><td class="n">' + (fin(p.z) ? sgn(p.z, 2) : '—') + '</td></tr>').join('') + '</tbody></table>';
  }
  function showPoint(k) {
    if (!chart) return; const tip = $('tip'), box = $('chart');
    k = clamp(k, 0, chart.pts.length - 1); hoverIdx = k; const p = chart.pts[k], dp = rdp();
    const ln = box.querySelector('#cxLine'), dot = box.querySelector('#cxDot'); if (!ln) return;
    ln.setAttribute('x1', p.x); ln.setAttribute('x2', p.x); ln.style.display = '';
    if (fin(p.R)) { dot.setAttribute('cx', p.x); dot.setAttribute('cy', chart.Y(p.R)); dot.style.display = ''; } else dot.style.display = 'none';
    tip.textContent = '';
    const h = document.createElement('h5'); h.textContent = rowLabel(p, p.i) + (p.i === res.n - 1 && edited() ? ' (scenario)' : ''); tip.appendChild(h);
    const dl = document.createElement('dl');
    [['Gold', money(p.clean) + '/g'], ['Equity index', nf(p.tri, 2)], ['Ratio R', nf(p.R, dp), true], ['5Y mean μ', nf(p.mu, dp)], ['Z-score', fin(p.z) ? sgn(p.z, 2) + 'σ' : '—']].forEach(([a, b, key]) => {
      const dt = document.createElement('dt'); if (key) dt.appendChild(document.createElement('i')); dt.appendChild(document.createTextNode(a)); const dd = document.createElement('dd'); dd.textContent = b; dl.appendChild(dt); dl.appendChild(dd);
    });
    tip.appendChild(dl); tip.style.display = 'block';
    const tw = tip.offsetWidth, left = box.offsetLeft + (p.x + 14 + tw > chart.W ? p.x - 14 - tw : p.x + 14);
    tip.style.left = Math.max(4, left) + 'px'; tip.style.top = box.offsetTop + chart.m.t + 6 + 'px';
  }
  function hidePoint() { hoverIdx = -1; $('tip').style.display = 'none'; const b = $('chart'); ['#cxLine', '#cxDot'].forEach(s => { const e = b.querySelector(s); if (e) e.style.display = 'none'; }); }
  function nearest(clientX) { const r = $('chart').getBoundingClientRect(), x = ((clientX - r.left) / r.width) * chart.W; let best = 0, bd = Infinity; chart.pts.forEach((p, k) => { const d = Math.abs(p.x - x); if (d < bd) { bd = d; best = k; } }); return best; }

  /* ---------- evidence ---------- */
  function scatterSVG(ev) {
    const W = 520, H = 320, m = { l: 48, r: 14, t: 12, b: 36 }, P = ev.points, xs = P.map(p => p[0]), ys = P.map(p => p[1] * 100);
    if (!P.length) return '';
    const [x0, x1] = extent(xs), [y0, y1] = extent(ys), xlo = Math.min(-3, Math.floor(x0)), xhi = Math.max(3, Math.ceil(x1)), ya = Math.max(Math.abs(y0), Math.abs(y1)) * 1.05 || 1;
    const X = v => m.l + ((v - xlo) / (xhi - xlo)) * (W - m.l - m.r), Y = v => m.t + (1 - (v + ya) / (2 * ya)) * (H - m.t - m.b), yt = ticks(-ya, ya, 4);
    let g = '';
    yt.out.forEach(v => { g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" style="stroke:' + (v === 0 ? 'var(--ink-3)' : 'var(--rule-2)') + '"/><text x="' + (m.l - 6) + '" y="' + Y(v).toFixed(1) + '" dy="4" text-anchor="end">' + sgn(v, 0).replace('+0', '0') + '</text>'; });
    for (let v = xlo; v <= xhi; v++) g += '<text x="' + X(v).toFixed(1) + '" y="' + (H - m.b + 16) + '" text-anchor="middle">' + (v === 0 ? '0' : sgn(v, 0)) + '</text>';
    g += '<text x="' + ((m.l + W - m.r) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Z-score at the start</text>';
    const step = Math.max(1, Math.floor(P.length / 900));
    for (let i = 0; i < P.length; i += step) g += '<circle cx="' + X(xs[i]).toFixed(1) + '" cy="' + Y(ys[i]).toFixed(1) + '" r="2.2" style="fill:var(--series-r);fill-opacity:.32"/>';
    const s = ev.slope; if (fin(s.beta)) g += '<line x1="' + X(xlo).toFixed(1) + '" y1="' + Y((s.alpha + s.beta * xlo) * 100).toFixed(1) + '" x2="' + X(xhi).toFixed(1) + '" y2="' + Y((s.alpha + s.beta * xhi) * 100).toFixed(1) + '" style="stroke:var(--series-mu)" stroke-width="2.25"/>';
    if (fin(res.z)) { const zx = X(clamp(res.z, xlo, xhi)).toFixed(1); g += '<line x1="' + zx + '" x2="' + zx + '" y1="' + m.t + '" y2="' + (H - m.b) + '" style="stroke:var(--ink);stroke-dasharray:3 3"/><text class="dl strong" x="' + zx + '" y="' + (m.t + 10) + '" dx="' + (res.z > 1.5 ? -5 : 5) + '" text-anchor="' + (res.z > 1.5 ? 'end' : 'start') + '">now</text>'; }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter of the Z-score against the relative return of gold over the following year, with a fitted line sloping ' + (s.beta > 0 ? 'up' : 'down') + '">' + g + '</svg>';
  }
  function renderEvidence() {
    const ev = res.evidence, box = $('evidence'), m = M(), py = state.source === 'baseline' ? resultsFor(state.market) : null, base = E.num(state.inputs.base);
    $('evLead').textContent = 'The popular rule is to trim gold when the ratio is high and add when it is low. Here is that rule, acted on one ' + unit1() + ' after each reading, tested on ' + (state.source === 'custom' ? 'the data you loaded' : m.name + ' data') + (ev.ok && res.hist[0].d ? ', ' + res.hist[0].d.slice(0, 4) + ' to ' + (lastDate() || '').slice(0, 4) : '') + '.';
    if (!ev.ok) { box.innerHTML = '<div class="card" style="grid-column:1/-1"><h3>Not enough history for a test</h3><p class="sub">The backtest needs at least seven years of observations. Load a longer series, or go back to the built-in data.</p></div>'; return; }
    const s = ev.slope, t = ev.tilt, mx = Math.max(...ev.decades.map(d => Math.abs(d.bps)), 1), hasNeg = ev.decades.some(d => d.bps < 0), hasPos = ev.decades.some(d => d.bps > 0), zero = hasNeg && hasPos ? 62 : hasNeg ? 100 : 0;
    const tag = x => (x.t <= -1.96 ? '<span class="verdict-tag">Lost</span>' : x.t >= 1.96 ? '<span class="verdict-tag ok">Gained</span>' : '<span class="verdict-tag mid">No reliable effect</span>');
    const slopeTag = s.beta > 0 ? '<span class="verdict-tag mid">No</span>' : s.t <= -1.96 ? '<span class="verdict-tag ok">Yes</span>' : '<span class="verdict-tag mid">Not reliably</span>';
    const row = (label, cell, t3, id) => '<tr><th scope="row">' + label + '</th><td class="n"' + (id ? ' id="' + id + '"' : '') + '>' + cell + '</td><td>' + (t3 || '') + '</td></tr>';
    const bpt = x => sgn(x.bps, 0) + ' bp a year<br>t = ' + neg(x.t, 2), u1 = unit1(), halves = fin(ev.firstHalf.bps) && fin(ev.secondHalf.bps) && ev.firstHalf.n >= 2 * ev.k && ev.secondHalf.n >= 2 * ev.k;
    let h = '<div class="card"><h3>Z-score, and what gold did against equities over the following year</h3><p class="sub">Each dot is one ' + u1 + '. The rule needs the line to slope <b>down</b>: high Z, gold lags. ' + (s.beta > 0 ? 'It slopes up.' : 'It slopes down.') + '</p><div class="chart" style="margin-top:8px">' + scatterSVG(ev) + '</div>' +
      '<p class="chart-note">Vertical axis: gold’s log return minus the equity index’s over the year that starts one ' + u1 + ' after the reading, in percent. Slope <span class="num">' + sgn(s.beta, 3) + '</span> per unit of Z, Newey–West t = <span class="num">' + neg(s.t, 2) + '</span>, R² <span class="num">' + nf(s.r2, 2) + '</span>, <span class="num">' + s.n + '</span> overlapping observations. Overlap makes this t-statistic too generous' + (py && py.simulation ? ': in simulations with no real relationship, a value this large turns up about ' + pct(py.simulation.slope_p_two_sided) + ' of the time.' : '.') + '</p></div>';
    h += '<div class="card"><h3>The rule’s tilt, decade by decade</h3><p class="sub">Return from holding the rule’s gold weight in place of a constant ' + nf(base, 0) + '%, acting one ' + u1 + ' after each reading, in basis points a year. One basis point is 0.01%.</p><div class="dec">' +
      ev.decades.map(d => { const wdt = (Math.abs(d.bps) / mx) * (d.bps < 0 ? zero : 100 - zero) * 0.96; return '<div class="dec-row"><span>' + d.from + '–' + String(d.to).slice(2) + '</span><div class="dec-bar" style="--zero:' + zero + '%"><i class="' + (d.bps >= 0 ? 'pos' : '') + '" style="' + (d.bps < 0 ? 'right:' + (100 - zero) + '%' : 'left:' + zero + '%') + ';width:' + wdt.toFixed(1) + '%"></i></div><span class="num">' + sgn(d.bps, 0) + '</span></div>'; }).join('') + '</div>' +
      '<div class="tbl-wrap"><table class="ev-table"><tbody>' +
      row('The rule against a constant ' + nf(base, 0) + '%, whole period', bpt(t), tag(t), 'evTilt') +
      (halves ? row('First half' + (ev.splitAt ? ', before ' + fmtMonth(ev.splitAt) : ''), bpt(ev.firstHalf), tag(ev.firstHalf), 'evH1') + row('Second half' + (ev.splitAt ? ', from ' + fmtMonth(ev.splitAt) : ''), bpt(ev.secondHalf), tag(ev.secondHalf), 'evH2') : '') +
      row('Does a high Z predict gold lagging?', 'slope ' + sgn(s.beta, 3) + '<br>t = ' + neg(s.t, 2), slopeTag, 'evSlope') +
      row('For comparison, following the past year’s trend', bpt(ev.trend), '<span class="verdict-tag mid">Context only</span>', 'evTrend') +
      (py && py.simulation ? row('Chance of a whole-period result this far from zero if the rule had no effect', 'p = ' + nf(py.simulation.tilt_p_two_sided, 3)) + row('Bootstrap 95% range for the whole-period result', neg(py.tilt.bootstrap_bps.lo, 0) + ' to ' + neg(py.tilt.bootstrap_bps.hi, 0) + ' bp') +
        Object.entries(py.later_starts || {}).map(([k, v]) => row('With the data starting in ' + fmtMonth(k), sgn(v.bps, 0) + ' bp a year<br>t = ' + neg(v.t, 2))).join('') : '') +
      '</tbody></table></div><p class="chart-note">' + (py && py.simulation ? 'The first five rows are computed in your browser from the series on this page and move with the settings below. The remaining rows come from the study script and use the default settings. ' : 'Computed in your browser from the loaded series. ') + 'Trading costs and taxes are ignored. The trend row is there to explain the result, not to suggest a strategy.</p></div>';
    box.innerHTML = h;
  }

  /* ---------- rebalance ---------- */
  function renderRebalance() {
    const target = state.rb.target === '' ? 10 : E.num(state.rb.target), out = $('rbOut');
    const r = E.rebalance({ portfolio: state.rb.portfolio, held: state.rb.held, target, drift: state.rb.drift === '' ? E.DEFAULT_WEIGHTS.drift : state.rb.drift });
    $('rbCard').classList.toggle('no-print', !r.active);
    if (!fin(target) || target < 0 || target > 100) { out.innerHTML = '<p>Enter a target weight between 0 and 100.</p>'; return; }
    if (!r.active) { out.innerHTML = '<p>Enter a total portfolio value to see the amount.</p>'; return; }
    const grams = res && fin(res.clean) && res.clean > 0 ? r.amount / res.clean : NaN;
    out.innerHTML = '<p class="rb-action" id="rbAction">' + (r.action === 'HOLD' ? 'Inside your buffer' : 'Gold is ' + (r.action === 'BUY' ? 'below' : 'above') + ' your target by <span class="num">' + money(r.amount, 2) + '</span>') + '</p>' +
      '<dl><dt>Current gold weight</dt><dd>' + nf(r.currentPct, 2) + '%</dd><dt>Your target</dt><dd>' + nf(target, 2) + '%</dd><dt>Gap</dt><dd>' + sgn(r.gap, 2) + ' pts</dd><dt>Drift buffer</dt><dd>±' + nf(r.drift, 2) + ' pts</dd><dt>Target gold value</dt><dd>' + money(r.targetValue, 2) + '</dd>' +
      (r.action !== 'HOLD' && fin(grams) ? '<dt>At the duty-free price</dt><dd>≈ ' + nf(grams, 2) + ' g</dd>' : '') + '</dl>' +
      '<p>' + (r.action === 'HOLD' ? 'The gap is smaller than the buffer you set.' : 'This is the distance between the holding and the target you entered, as arithmetic. Retail prices differ from the duty-free price by duties, taxes and premiums.') + (r.overHeld ? ' The gold holding entered is larger than the total portfolio value.' : '') + '</p>';
  }

  /* ---------- show the math (one structure feeds the page and the Markdown copy) ---------- */
  function audit() {
    const m = M(), dp = rdp(), w = res.weight, i = state.inputs, n = v => E.num(v), ev = res.evidence;
    const first = res.hist[res.start], last = res.hist[res.n - 1];
    const span = first && first.d ? fmtMonth(first.d) + ' to ' + fmtMonth(last.d) + ', ' : '';
    const g1c = { headwind: 'above 2.25%', neutral: 'between 1.00% and 2.25%', tailwind: 'below 1.00%', na: 'not available' }[res.gate1.code];
    const g2c = { expensive: 'below −3.0%', normal: 'at or above −3.0%', na: 'not available' }[res.gate2.code];
    const groups = [{ title: 'The measurement', steps: [
      { t: 'Duty-free local gold price', why: 'Global gold in dollars, converted at the exchange rate and from troy ounces to grams. No import duty, tax or retail premium.' + (usesFx() ? '' : ' This is a dollar market, so FX = 1.'),
        lines: [{ f: 'Clean Gold = (Gold USD/oz × FX) ÷ 31.1034768' }, { f: '= (' + nf(res.gold, 2) + ' × ' + nf(res.fx, 4) + ') ÷ 31.1034768', r: money(res.clean, 2) + ' per gram' }] },
      { t: 'Gold-to-equity ratio', why: 'Gold per gram divided by a total-return index, which includes reinvested dividends. Series: ' + m.eqName + '.',
        lines: [{ f: 'R_t = Clean Gold ÷ Equity TRI = ' + nf(res.clean, 2, m.locale) + ' ÷ ' + nf(res.tri, 2), r: nf(res.R, dp) }] },
      { t: 'Five-year rolling statistics', why: 'N = ' + res.N + ' observations (' + span + res.freq + '), including the current one. The standard deviation is the sample form, dividing by N − 1.',
        lines: [{ f: 'μ = ΣR ÷ N = ' + sig(res.sumR, 7) + ' ÷ ' + res.N, r: nf(res.mu, dp) }, { f: 'σ = √( Σ(R − μ)² ÷ (N − 1) ) = √( ' + sig(res.ss, 7) + ' ÷ ' + (res.N - 1) + ' )', r: nf(res.sd, dp) }] },
      { t: 'Z-score', why: 'How far today’s ratio sits from its five-year average, in standard deviations.',
        lines: [{ f: 'Z_t = (R_t − μ) ÷ σ = (' + nf(res.R, dp) + ' − ' + nf(res.mu, dp) + ') ÷ ' + nf(res.sd, dp), r: (fin(res.z) ? sgn(res.z, 2) + 'σ' : '—'), x: fin(res.z) ? 'unrounded ' + sgn(res.z, 6) : '' }] }
    ] }, { title: 'The rule under test', steps: [
      { t: 'The rule’s gold weight', why: 'Base ' + nf(n(i.base), 2) + '%, floor ' + nf(n(i.floor), 2) + '%, ceiling ' + nf(n(i.ceiling), 2) + '%, tilt ' + nf(n(i.tilt), 2) + ' points per 1σ. Shown because it is what the backtest evaluates.',
        lines: [{ f: 'W = max( Floor, min( Ceiling, Base − Tilt × Z ) )' }, { f: '= max( ' + nf(w.lo, 2) + ', min( ' + nf(w.hi, 2) + ', ' + nf(n(i.base), 2) + ' − ' + nf(n(i.tilt), 2) + ' × ' + neg(res.z, 4) + ' ) ) = max( ' + nf(w.lo, 2) + ', min( ' + nf(w.hi, 2) + ', ' + neg(w.raw, 4) + ' ) )', r: nf(w.w, 2) + '%', x: w.clamped ? 'held at the ' + w.clamped : '' }] },
      { t: 'The rule’s two macro gates', why: 'Gate 1 reads the real yield as gold’s opportunity cost. Gate 2 compares the equity earnings yield with the bond yield.',
        lines: [{ f: 'Gate 1: Y_real = ' + neg(res.yReal, 2) + '% is ' + g1c, r: res.gate1.label, arrow: true }, { f: 'Gate 2: Equity Spread = (100 ÷ P/E) − 10Y yield = (100 ÷ ' + nf(res.pe, 2) + ') − ' + neg(res.y10, 2) + ' = ' + nf(100 / res.pe, 2) + ' − ' + neg(res.y10, 2), r: neg(res.spread, 2) + '%' }, { f: 'Gate 2: ' + neg(res.spread, 2) + '% is ' + g2c, r: res.gate2.label, arrow: true }] }
    ] }];
    const evSteps = [];
    if (ev.ok) {
      const cur = res.bucket >= 0 ? ev.after[res.bucket] : null;
      if (cur && cur.n) evSteps.push({ t: 'What followed readings in today’s range', why: 'For every earlier ' + unit1() + ' whose Z fell in the range ' + cur.label + ', take gold’s return minus the equity index’s return over the ' + ev.k + ' observations (one year) that start one ' + unit1() + ' later.',
        lines: [{ f: 'Months in range with a full year after them', r: String(cur.n) }, { f: 'Months in which gold finished ahead = ' + Math.round(cur.ahead * cur.n) + ' ÷ ' + cur.n, r: pct(cur.ahead, 1) }, { f: 'Median of (gold return − equity return)', r: sgn(cur.median * 100, 1) + ' points' }] });
      evSteps.push({ t: 'The rule’s track record', why: 'The rule’s weight is acted on one period late: the weight from two periods back, minus the base weight, times this period’s gold return minus equity return. Costs and taxes are ignored.',
        lines: [{ f: 'a_t = (W_{t−2} − Base) × (r_gold,t − r_equity,t)' }, { f: 'Annual result = mean(a) × ' + ev.k + ' × 10,000 over ' + ev.tilt.n + ' periods', r: sgn(ev.tilt.bps, 1) + ' basis points' }, { f: 'Newey–West t-statistic, ' + ev.k + ' lags', r: neg(ev.tilt.t, 2) },
          { f: 'Regression of next-year log relative return on Z: slope', r: sgn(ev.slope.beta, 4), x: 't = ' + neg(ev.slope.t, 2) + ', n = ' + ev.slope.n }] });
    }
    if (evSteps.length) groups.push({ title: 'The evidence', steps: evSteps });
    return { groups, trace: res.decision.trace, label: res.decision.label };
  }
  function renderMath() {
    const a = audit(); let k = 0, h = '';
    a.groups.forEach((g, gi) => {
      h += '<h3 class="fgroup" style="margin-top:' + (gi ? 22 : 14) + 'px;font-size:13px">' + esc(g.title) + '</h3>';
      g.steps.forEach(s => { k++; h += '<div class="step"><div class="step-n" aria-hidden="true">' + k + '</div><div><h4 style="font-size:15.5px;font-weight:600"><span class="sr">Step ' + k + ': </span>' + esc(s.t) + '</h4><p class="why">' + esc(s.why) + '</p><div class="math">' +
        s.lines.map(l => '<span class="ln">' + esc(l.f) + (l.r !== undefined ? (l.arrow ? ' → ' : ' = ') + '<span class="res">' + esc(l.r) + '</span>' : '') + (l.x ? ' <span class="dim">(' + esc(l.x) + ')</span>' : '') + '</span>').join('') + '</div></div></div>'; });
      if (gi === 1) h += '<div class="step"><div class="step-n" aria-hidden="true">→</div><div><h4 style="font-size:15.5px;font-weight:600">The rule’s decision table, in priority order</h4><p class="why">The first rule that is true decides the output.</p>' +
        (a.trace.length ? '<ol class="trace">' + a.trace.map(r => '<li class="' + (r.fired ? 'fired' : r.hit ? 'hit' : '') + '"><span class="num">' + r.n + '.</span><div>' + esc(r.text) + ' — ' + (r.fired ? 'true, this rule decides: ' : r.hit ? 'true, but an earlier rule already decided' : 'false') + (r.fired ? '<span class="num">' + esc(r.label) + '</span>' : '') + '</div></li>').join('') + '</ol>' : '<p class="why">No rule can be evaluated until the Z-score is available.</p>') + '</div></div>';
    });
    $('math').innerHTML = h;
  }
  function auditMarkdown() {
    const a = audit(), m = M(), [label, text] = sourceText(), i = state.inputs, L = [], ev = res.evidence; let k = 0;
    L.push('# AurumRatio — calculation', '', '- Market: ' + m.name + ', gold against ' + m.eqName, '- Data: ' + label + '. ' + text + (edited() ? ' Scenario edited: the latest point reflects what-if inputs.' : ''), '- Generated: ' + new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC', '');
    L.push('## Reading', '', '- Z-score: ' + (fin(res.z) ? sgn(res.z, 2) + 'σ' : 'not available'), '- Rule under test would say: ' + a.label + (fin(res.weight.w) ? ' (gold weight ' + nf(res.weight.w, 2) + '%)' : ''));
    if (ev.ok) L.push('- Track record of that rule on this data: ' + sgn(ev.tilt.bps, 1) + ' bp a year against a constant ' + nf(E.num(i.base), 0) + '% (Newey–West t = ' + neg(ev.tilt.t, 2) + ', ' + ev.tilt.n + ' periods)');
    L.push('');
    a.groups.forEach((g, gi) => { L.push('## ' + g.title, ''); g.steps.forEach(s => { k++; L.push('### Step ' + k + ' — ' + s.t, '', s.why, ''); s.lines.forEach(l => L.push('    ' + l.f + (l.r !== undefined ? (l.arrow ? ' → ' : ' = ') + l.r : '') + (l.x ? '  (' + l.x + ')' : ''))); L.push(''); });
      if (gi === 1) { L.push('### Decision table (rules in priority order)', ''); a.trace.forEach(r => L.push(r.n + '. ' + r.text + ' — ' + (r.fired ? '**TRUE, decides: ' + r.label + '**' : r.hit ? 'true, superseded by an earlier rule' : 'false'))); L.push(''); } });
    L.push('## Inputs', '', '| Input | Value |', '|---|---|', '| Global gold (USD/oz) | ' + nf(res.gold, 2) + ' |', '| ' + m.fxLabel + ' | ' + nf(res.fx, 4) + ' |', '| ' + m.eqName + ' level | ' + nf(res.tri, 4) + ' |', '| Real yield (%) | ' + neg(res.yReal, 2) + ' |', '| Equity index P/E | ' + nf(res.pe, 2) + ' |', '| ' + m.bondName + ' (%) | ' + neg(res.y10, 2) + ' |', '| Base / Floor / Ceiling (%) | ' + [i.base, i.floor, i.ceiling].map(v => nf(E.num(v), 2)).join(' / ') + ' |', '| Tilt per 1σ (% points) | ' + nf(E.num(i.tilt), 2) + ' |', '| Window | ' + res.N + ' observations, ' + res.freq + ' |', '');
    if (state.source !== 'custom') L.push('## Data notes', '', '- Gold: ' + m.goldNote, '- Equities: ' + m.eqNote, '');
    L.push('---', 'Conceptualized & Published for Public Good by Gopala Subramanium. https://gold.eksaar.com', '', 'Disclaimer — Academic & Educational Purposes Only: This tool, methodology, and all accompanying calculations are provided strictly for academic research, financial literacy, and educational purposes. Nothing on this page constitutes investment, financial, tax, legal, or portfolio management advice, nor an offer, solicitation, or recommendation to buy, sell, or hold any security, ETF, commodity, or asset class in India or any other jurisdiction. Historical relationships, statistical Z-scores, and macro filters do not guarantee future performance. Users are solely responsible for verifying all data inputs and must consult a qualified, regulated financial adviser in their respective jurisdiction before making any investment decision.');
    return L.join('\n');
  }

  /* ---------- render ---------- */
  function renderErrors() {
    FIELDS.forEach(f => { if (!f.k) return; const inp = $('in-' + f.k), msg = $('msg-' + f.k); if (!inp) return; const e = res.errors[f.k]; inp.setAttribute('aria-invalid', e ? 'true' : 'false'); msg.textContent = e || ''; });
    const m = M();
    $('printInputs').innerHTML = '<tbody>' + [['Global gold (USD/oz)', nf(res.gold, 2)], [m.fxLabel, nf(res.fx, 4)], [m.eqName, nf(res.tri, 4)], ['Base / floor / ceiling', ['base', 'floor', 'ceiling'].map(k => nf(E.num(state.inputs[k]), 1) + '%').join(' / ')], ['Tilt per 1σ', nf(E.num(state.inputs.tilt), 2) + ' points'], ['Real yield', neg(res.yReal, 2) + '%'], ['Equity index P/E', nf(res.pe, 2)], [m.bondName, neg(res.y10, 2) + '%']].map(r => '<tr><th>' + esc(r[0]) + '</th><td class="n">' + esc(r[1]) + '</td></tr>').join('') + '</tbody>';
  }
  function render() {
    res = E.compute(state.series, state.inputs);
    renderProv(); renderHero(); drawChart(); renderEvidence(); renderRebalance(); renderMath(); renderErrors();
  }

  /* ---------- CSV ---------- */
  function applyCSV(text) {
    const st = $('csvStatus'), p = E.parseCSV(text);
    const skipped = p.skipped.length ? '<ul>' + p.skipped.slice(0, 5).map(s => '<li>line ' + s.line + ': ' + esc(s.reason) + '</li>').join('') + (p.skipped.length > 5 ? '<li>and ' + (p.skipped.length - 5) + ' more</li>' : '') + '</ul>' : '';
    if (p.error) { st.className = 'status err'; st.innerHTML = esc(p.error) + ' Your current data is unchanged.' + skipped; return false; }
    const keep = { source: state.source, live: state.live, csv: state.csv, series: state.series, inputs: state.inputs, ref: state.ref };
    try {
      state.source = 'custom'; state.live = null;
      state.csv = { n: p.rows.length, first: p.rows[0].d, last: p.rows[p.rows.length - 1].d, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
      setReference(p.rows, 'macro'); buildFields(); render();
    } catch (e) { Object.assign(state, keep); buildFields(); render(); st.className = 'status err'; st.textContent = 'That data could not be displayed. Your previous data is back in place.'; return false; }
    const c = p.columns, r0 = p.rows[0], readAs = ' Read as: ' + (c.date ? 'date = column ' + c.date + ', ' : '') + 'gold = column ' + c.gold + (c.fx ? ', FX = column ' + c.fx : '') + ', index = column ' + c.tri + '. First row: ' + (r0.d ? fmtDate(r0.d) + ', ' : '') + 'gold ' + nf(r0.gold, 2) + (c.fx ? ', FX ' + nf(r0.fx, 4) : '') + ', index ' + nf(r0.tri, 2) + '. ' + p.notes.join(' ');
    st.className = 'status ok'; st.innerHTML = 'Loaded ' + p.rows.length + ' rows' + (p.hasFx ? '' : ' (no FX column, so FX = 1)') + (p.hasDate ? '' : ' (no dates, treated as monthly)') + '.' + esc(readAs) + (p.skipped.length ? ' Skipped ' + p.skipped.length + ' unreadable row' + (p.skipped.length === 1 ? '' : 's') + ':' : '') + skipped;
    return true;
  }
  function exportCSV() {
    const rows = ['Date,Global_Gold_USD,FX_Rate,Equity_TRI'].concat(state.series.map((r, i) => [r.d || i + 1, r.gold, r.fx, r.tri].join(','))).join('\n');
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows], { type: 'text/csv' })); a.download = 'aurumratio-' + state.market.toLowerCase() + '-series.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
    catch (e) { $('csvText').value = rows; }
  }

  /* ---------- live data: only ever runs when the button is pressed ---------- */
  async function getText(url) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
    try { const r = await fetch(url, { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
    finally { clearTimeout(timer); }
  }
  function pick(o, names) { for (const k of Object.keys(o || {})) if (names.includes(k.toLowerCase())) return E.num(typeof o[k] === 'number' ? o[k] : String(o[k])); return NaN; }
  function parseLive(text) {
    let j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
    if (j && !Array.isArray(j) && typeof j === 'object' && Array.isArray(j.rows || j.data || j.series)) j = j.rows || j.data || j.series;
    if (Array.isArray(j)) {
      const csv = j.map(r => Array.isArray(r) ? r.join(',') : r && typeof r === 'object' ? [r.date ?? r.Date ?? r.d ?? '', pick(r, ['gold', 'global_gold_usd', 'xau', 'price']), pick(r, ['fx', 'fx_rate', 'rate']), pick(r, ['tri', 'equity_tri', 'equity', 'index'])].join(',') : '').join('\n');
      return { csv };
    }
    if (j && typeof j === 'object') return { patch: { gold: pick(j, ['gold', 'global_gold_usd', 'xau', 'price']), fx: pick(j, ['fx', 'fx_rate', 'rate']), tri: pick(j, ['tri', 'equity_tri', 'equity', 'index']), yReal: pick(j, ['yreal', 'real_yield', 'tips']), pe: pick(j, ['pe', 'p/e']), y10: pick(j, ['y10', 'yield10', 'bond_yield']) } };
    return { csv: text };
  }
  async function fetchLive() {
    const st = $('liveStatus'), btn = $('liveBtn'), url = $('proxyUrl').value.trim(), m = M();
    const fail = why => { st.className = 'status err'; st.textContent = why + ' Still showing the ' + (state.source === 'custom' ? 'custom data' : state.source === 'live' ? 'last live values' : 'built-in data') + '.'; };
    if (url && !/^https?:\/\//i.test(url)) return fail('The endpoint must start with http:// or https://.');
    btn.disabled = true; st.className = 'status'; st.textContent = 'Fetching…';
    try {
      let patch;
      if (url) {
        const got = parseLive(await getText(url));
        if (got.csv !== undefined) { btn.disabled = false; if (applyCSV(got.csv)) { state.source = 'live'; state.live = { what: 'Series from your endpoint', at: stamp(), tri: true }; render(); st.className = 'status ok'; st.textContent = 'Loaded a full series from your endpoint.'; } else fail('The endpoint did not return usable rows.'); return; }
        patch = got.patch;
      } else {
        const [g, f] = await Promise.all([getText('https://api.gold-api.com/price/XAU'), usesFx() && !m.custom ? getText('https://open.er-api.com/v6/latest/USD') : Promise.resolve('{}')]);
        const gj = JSON.parse(g), fj = JSON.parse(f);
        patch = { gold: E.num(String(gj.price)), fx: usesFx() && !m.custom ? E.num(String((fj.rates || {})[m.ccy])) : NaN };
        if (!(patch.gold > 100 && patch.gold < 1e5)) throw new Error('gold price out of range');
        if (usesFx() && !m.custom && !E.isPos(patch.fx)) throw new Error('FX rate missing');
      }
      const sane = { gold: [1, 1e6], fx: [1e-6, 1e6], tri: [1e-9, 1e12], pe: [0.1, 1000], yReal: [-20, 50], y10: [-20, 100] };
      const got = []; ['gold', 'fx', 'tri', 'yReal', 'pe', 'y10'].forEach(k => { const v = patch[k]; const ok = fin(v) && v >= sane[k][0] && v <= sane[k][1]; if (ok && !(k === 'fx' && !usesFx())) { state.inputs[k] = v; state.ref[k] = v; got.push(k); } });
      if (!got.length) throw new Error('no usable values');
      const names = { gold: 'gold', fx: 'FX', tri: 'equity TRI', yReal: 'real yield', pe: 'P/E', y10: '10Y yield' };
      state.source = 'live'; state.live = { what: got.map(k => names[k]).join(', ').replace(/^./, c => c.toUpperCase()), at: stamp(), tri: got.includes('tri') };
      buildFields(); render(); st.className = 'status ok'; st.textContent = 'Live values applied: ' + got.map(k => names[k]).join(', ') + '.';
    } catch (e) { fail('Live data could not be fetched (blocked, offline or timed out).'); }
    finally { btn.disabled = false; }
  }
  const stamp = () => { const d = new Date(); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' on ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

  /* ---------- self-test (?test=1) ---------- */
  function selfTest() {
    const results = runSelfTests(E, DATA, MARKET_ORDER, seriesFor, resultsFor), failed = results.filter(r => !r.pass), box = $('selftest');
    let h = '<h2>Self-test: ' + (results.length - failed.length) + ' of ' + results.length + ' passed' + (failed.length ? ', ' + failed.length + ' FAILED' : '') + '</h2>', grp = '';
    results.forEach(r => { if (r.group !== grp) { if (grp) h += '</ul>'; grp = r.group; h += '<p class="grp">' + esc(grp) + '</p><ul>'; } h += '<li class="' + (r.pass ? 'p' : 'f') + '">' + esc(r.name) + (r.detail && !r.pass ? ' — ' + esc(r.detail) : '') + '</li>'; });
    box.innerHTML = h + '</ul>'; box.hidden = false;
    window.__AURUM_TEST__ = { total: results.length, passed: results.length - failed.length, failed: failed.length, results };
    document.title = '[' + (failed.length ? 'FAIL' : 'PASS') + ' ' + (results.length - failed.length) + '/' + results.length + '] ' + document.title;
  }

  /* ---------- events ---------- */
  function init() {
    const sel = $('market');
    MARKET_ORDER.forEach(k => { const o = document.createElement('option'), m = MARKETS[k]; o.value = k; o.textContent = m.custom ? m.name : m.name + ' — ' + m.eqName; sel.appendChild(o); });
    sel.addEventListener('change', () => loadMarket(sel.value));
    const themeBtn = $('themeBtn'), setTheme = t => { document.documentElement.setAttribute('data-theme', t); themeBtn.textContent = t === 'dark' ? 'Light mode' : 'Dark mode'; themeBtn.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false'); };
    setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
    themeBtn.addEventListener('click', () => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    $('ribbonClose').addEventListener('click', () => { $('ribbon').hidden = true; });
    $('resetBtn').addEventListener('click', () => { state.inputs = Object.assign({}, state.ref); buildFields(); render(); });
    let opened = [];
    const openAll = () => { opened = Array.from(document.querySelectorAll('.claims details:not([open]), .faq details:not([open])')); opened.forEach(d => { d.open = true; }); };
    window.addEventListener('beforeprint', openAll);
    window.addEventListener('afterprint', () => { opened.forEach(d => { d.open = false; }); opened = []; document.body.classList.remove('printing-paper'); });
    $('printBtn').addEventListener('click', () => window.print());
    const dlg = $('paperDlg');
    const openPaper = () => { if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; if (location.hash !== '#paper') history.replaceState(null, '', '#paper'); } else location.href = '/paper/'; };
    document.querySelectorAll('[data-open-paper]').forEach(b => b.addEventListener('click', openPaper));
    $('paperClose').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { if (location.hash === '#paper') history.replaceState(null, '', location.pathname + location.search); });
    dlg.addEventListener('click', ev => { if (ev.target === dlg) dlg.close(); });
    $('paperPrint').addEventListener('click', () => { document.body.classList.add('printing-paper'); window.print(); setTimeout(() => document.body.classList.remove('printing-paper'), 500); });
    $('csvApply').addEventListener('click', () => applyCSV($('csvText').value));
    $('csvExport').addEventListener('click', exportCSV);
    $('backBtn').addEventListener('click', () => loadMarket(state.market));
    $('csvFile').addEventListener('change', ev => { const f = ev.target.files && ev.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { $('csvText').value = String(rd.result || '').slice(0, 2e6); applyCSV(String(rd.result || '')); }; rd.onerror = () => { $('csvStatus').className = 'status err'; $('csvStatus').textContent = 'That file could not be read. Your current data is unchanged.'; }; rd.readAsText(f); });
    $('liveBtn').addEventListener('click', fetchLive);
    $('cuSym').addEventListener('input', ev => { state.cu.sym = ev.target.value.trim().slice(0, 6); buildFields(); renderProvenanceList(); render(); });
    $('cuEq').addEventListener('input', ev => { state.cu.eq = ev.target.value.trim().slice(0, 60); const lab = document.querySelector('label[for="in-tri"] span'); if (lab) lab.textContent = M().eqName; renderProvenanceList(); render(); });
    $('copyBtn').addEventListener('click', async () => {
      const text = auditMarkdown(), toast = $('copyToast'); let ok = false;
      try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { ok = false; }
      if (!ok) { try { const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e) { ok = false; } }
      toast.textContent = ok ? 'Copied to the clipboard.' : 'Copying is blocked in this browser. Use Print or save PDF instead.';
      setTimeout(() => { toast.textContent = ''; }, 4000);
    });
    const box = $('chart');
    box.addEventListener('pointermove', ev => { if (chart) showPoint(nearest(ev.clientX)); });
    box.addEventListener('pointerdown', ev => { if (chart) showPoint(nearest(ev.clientX)); });
    box.addEventListener('pointerleave', hidePoint);
    box.addEventListener('focus', () => { if (chart && hoverIdx < 0) showPoint(chart.pts.length - 1); });
    box.addEventListener('blur', hidePoint);
    box.addEventListener('keydown', ev => { if (!chart) return; const n = chart.pts.length, cur = hoverIdx < 0 ? n - 1 : hoverIdx; if (ev.key === 'ArrowLeft') { showPoint(cur - 1); ev.preventDefault(); } else if (ev.key === 'ArrowRight') { showPoint(cur + 1); ev.preventDefault(); } else if (ev.key === 'Home') { showPoint(0); ev.preventDefault(); } else if (ev.key === 'End') { showPoint(n - 1); ev.preventDefault(); } else if (ev.key === 'Escape') hidePoint(); });
    let raf = 0, lastW = 0;
    const onSize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const w = box.clientWidth; if (res && Math.abs(w - lastW) > 1) { lastW = w; drawChart(); } }); };
    if (window.ResizeObserver) new ResizeObserver(onSize).observe(box); else window.addEventListener('resize', onSize);
    loadMarket(MARKET_ORDER[0]); lastW = box.clientWidth;
    window.AurumRatio = { Engine: E, DATA, MARKETS, seriesFor, resultsFor, runSelfTests, getState: () => JSON.parse(JSON.stringify({ market: state.market, source: state.source, inputs: state.inputs, range: state.range })), getResult: () => res, auditMarkdown };
    window.addEventListener('hashchange', () => { if (location.hash === '#paper') openPaper(); });
    if (location.hash === '#paper') openPaper();
    if (/[?&]test=1\b/.test(location.search)) selfTest();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
</script>
</body>
</html>
