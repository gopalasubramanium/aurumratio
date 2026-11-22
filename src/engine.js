/*<ENGINE>*/
/* ==========================================================================
   ENGINE — pure, DOM-free maths. Everything the page displays comes from here.
   ========================================================================== */
const Engine = (() => {
  const OZ_G = 31.1034768; // grams per troy ounce
  const TH = Object.freeze({ zTrim: 1.5, zPause: 0.5, realHigh: 2.25, realLow: 1.0, spread: -3.0 });
  const DEFAULT_WEIGHTS = Object.freeze({ base: 10, floor: 5, ceiling: 15, tilt: 2.5, drift: 1.0 });
  const LABELS = Object.freeze({
    0: 'INSUFFICIENT DATA → Check Inputs',
    1: 'TRIM GOLD TO FLOOR → Park in Debt/Cash (Equities Expensive)',
    2: 'TRIM GOLD TO FLOOR → Rotate into Equity TRI',
    3: 'PAUSE GOLD BUYS → Direct New Flows to Equities',
    4: 'NEUTRAL ZONE → Hold Core Allocation',
    5: 'ACCUMULATE GOLD (Staggered 3–6m — High Real Yield Headwind)',
    6: 'AGGRESSIVE ACCUMULATE → Scale to Ceiling',
    7: 'ACCUMULATE GOLD → Scale Toward Target Weight'
  });

  /* ---- input hygiene ---- */
  function num(v) {
    if (typeof v === 'number') return v;
    if (typeof v !== 'string') return NaN;
    const s = v.replace(/[\s,_' ₹$€£]|S\$/g, '').replace(/−/g, '-');
    if (s === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(s)) return NaN;
    return Number(s.replace('%', ''));
  }
  const isPos = x => Number.isFinite(x) && x > 0;

  /* ---- Step 1: duty-adjusted clean local gold price per gram ---- */
  function cleanGold(goldUsdOz, fx) {
    const g = num(goldUsdOz), f = num(fx);
    return isPos(g) && isPos(f) ? (g * f) / OZ_G : NaN;
  }
  /* ---- Step 2: clean gold-to-equity TRI ratio ---- */
  function ratio(clean, tri) {
    const c = num(clean), t = num(tri);
    return isPos(c) && isPos(t) ? c / t : NaN;
  }
  /* ---- Step 3: mean and SAMPLE standard deviation (N − 1) ---- */
  function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }
  function mean(a) { return a.length ? sum(a) / a.length : NaN; }
  function sumSq(a, m) { let ss = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - m; ss += d * d; } return ss; }
  function sampleSD(a) { const n = a.length; return n < 2 ? NaN : Math.sqrt(sumSq(a, mean(a)) / (n - 1)); }
  function populationSD(a) { const n = a.length; return n < 1 ? NaN : Math.sqrt(sumSq(a, mean(a)) / n); } // tests only
  /* ---- Step 4: Z-score ---- */
  function zScore(r, mu, sd) {
    return Number.isFinite(r) && Number.isFinite(mu) && isPos(sd) && sd > Math.abs(mu) * 1e-12 ? (r - mu) / sd : NaN; // a numerically flat window has no Z
  }
  /* ---- Step 5: continuous target gold weight ---- */
  function targetWeight(z, w) {
    const base = num(w.base), floor = num(w.floor), ceiling = num(w.ceiling), tilt = num(w.tilt);
    if (![z, base, floor, ceiling, tilt].every(Number.isFinite)) return { w: NaN, raw: NaN, lo: NaN, hi: NaN, clamped: null };
    const lo = Math.min(floor, ceiling), hi = Math.max(floor, ceiling);
    const raw = base - tilt * z;
    const out = Math.max(lo, Math.min(hi, raw));
    return { w: out, raw, lo, hi, clamped: raw < lo ? 'floor' : raw > hi ? 'ceiling' : null };
  }
  /* ---- Step 6: two-gate macro filter ---- */
  function gate1(yReal) {
    const y = num(yReal);
    if (!Number.isFinite(y)) return { code: 'na', label: 'Not available', detail: 'Enter the US 10Y TIPS real yield.' };
    if (y > TH.realHigh) return { code: 'headwind', label: 'Strong headwind', detail: 'Real yield above the upper threshold.' };
    if (y < TH.realLow) return { code: 'tailwind', label: 'Strong tailwind', detail: 'Real yield below the lower threshold.' };
    return { code: 'neutral', label: 'Neutral macro backdrop', detail: 'Real yield between the two thresholds.' };
  }
  function equitySpread(pe, y10) {
    const p = num(pe), y = num(y10);
    return isPos(p) && Number.isFinite(y) ? 100 / p - y : NaN;
  }
  function gate2(spread) {
    if (!Number.isFinite(spread)) return { code: 'na', label: 'Not available', detail: 'Enter a positive P/E and the local 10Y yield.' };
    if (spread < TH.spread) return { code: 'expensive', label: 'Equities expensive', detail: 'Equity spread below the threshold.' };
    return { code: 'normal', label: 'Normal / attractive equity valuation', detail: 'Equity spread at or above the threshold.' };
  }
  /* ---- deterministic decision engine: rules evaluated in exact priority order ---- */
  function decide(z, spread, yReal) {
    const y = num(yReal);
    if (!Number.isFinite(z)) return { branch: 0, label: LABELS[0], trace: [] };
    const rules = [
      { n: 1, text: 'Z > +1.5 and Equity Spread < −3.0%', hit: z > TH.zTrim && spread < TH.spread },
      { n: 2, text: 'Z > +1.5', hit: z > TH.zTrim },
      { n: 3, text: 'Z > +0.5', hit: z > TH.zPause },
      { n: 4, text: '−0.5 ≤ Z ≤ +0.5', hit: z >= -TH.zPause && z <= TH.zPause },
      { n: 5, text: 'Z < −0.5 and Y_real > 2.25%', hit: z < -TH.zPause && y > TH.realHigh },
      { n: 6, text: 'Z < −1.5', hit: z < -TH.zTrim },
      { n: 7, text: 'Otherwise', hit: true }
    ];
    const fired = rules.find(r => r.hit);
    return { branch: fired.n, label: LABELS[fired.n], trace: rules.map(r => ({ n: r.n, text: r.text, hit: r.hit, fired: r.n === fired.n, label: LABELS[r.n] })) };
  }

  /* ---- rolling statistics: trailing window of up to N observations ending at i ---- */
  function rolling(R, N, minObs) {
    const n = R.length, mu = new Array(n).fill(NaN), sd = new Array(n).fill(NaN), z = new Array(n).fill(NaN), cnt = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const w = R.slice(Math.max(0, i - N + 1), i + 1);
      cnt[i] = w.length;
      if (w.length < minObs || !w.every(Number.isFinite)) continue;
      mu[i] = mean(w); sd[i] = sampleSD(w); z[i] = zScore(R[i], mu[i], sd[i]);
    }
    return { mu, sd, z, cnt };
  }

  /* ---- sampling frequency → how many observations make one year, and five ---- */
  function detectWindow(times) {
    const t = times.filter(Number.isFinite);
    if (t.length < 3 || t.length !== times.length) return { perYear: 12, N: 60, freq: 'monthly (assumed)' };
    const gaps = []; for (let i = 1; i < t.length; i++) gaps.push((t[i] - t[i - 1]) / 864e5);
    gaps.sort((a, b) => a - b);
    const med = gaps[Math.floor(gaps.length / 2)], years = (t[t.length - 1] - t[0]) / (365.25 * 864e5);
    const pick = (perYear, freq) => ({ perYear, N: 5 * perYear, freq });
    if (med <= 4) return pick(Math.min(366, Math.max(200, Math.round((t.length - 1) / Math.max(years, 1e-9)))), 'daily'); // trading-day and calendar-day files differ, so count
    if (med <= 10) return pick(52, 'weekly');
    if (med <= 20) return pick(26, 'fortnightly');
    if (med <= 45) return pick(12, 'monthly');
    if (med <= 135) return pick(4, 'quarterly');
    return pick(1, 'annual');
  }

  /* ---- dates ---- */
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function mkDate(y, m, d) {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return NaN;
    const t = Date.UTC(y, m - 1, d);
    return new Date(t).getUTCDate() === d ? t : NaN;
  }
  function parseDate(s, order) {
    if (typeof s !== 'string') return NaN;
    s = s.trim().replace(/^"|"$/g, '');
    let m;
    if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return mkDate(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s))) return mkDate(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s))) return mkDate(+m[1], +m[2], new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate());
    if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) return order === 'mdy' ? mkDate(+m[3], +m[1], +m[2]) : mkDate(+m[3], +m[2], +m[1]); // one order per file, never per row
    if ((m = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})$/.exec(s)) && MONTHS[m[2].toLowerCase()]) return mkDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    if ((m = /^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})$/.exec(s)) && MONTHS[m[1].toLowerCase()]) return mkDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    if ((m = /^([A-Za-z]{3})[A-Za-z]*[-\s]+(\d{4})$/.exec(s)) && MONTHS[m[1].toLowerCase()]) { const mo = MONTHS[m[1].toLowerCase()]; return mkDate(+m[2], mo, new Date(Date.UTC(+m[2], mo, 0)).getUTCDate()); }
    return NaN;
  }
  const isoDate = t => Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;

  /* ---- CSV: Date, Global_Gold_USD, FX_Rate, Equity_TRI (FX and Date optional) ---- */
  function splitLine(line, delim) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
  }
  function parseCSV(text) {
    const res = { rows: [], skipped: [], notes: [], header: false, hasDate: false, hasFx: false, delimiter: ',', error: null, columns: null };
    const MAX_ROWS = 40000;
    if (typeof text !== 'string' || !text.trim()) { res.error = 'No data found. Paste or upload rows of Date, Gold (USD/oz), FX rate, Equity TRI.'; return res; }
    const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/).map((l, i) => ({ l, i: i + 1 })).filter(o => o.l.trim() !== '' && !/^\s*#/.test(o.l));
    if (!lines.length) { res.error = 'No data rows found.'; return res; }
    if (lines.length > MAX_ROWS + 1) { res.error = 'That is ' + lines.length + ' rows. The page handles up to ' + MAX_ROWS + '; thin the file to weekly or monthly values.'; return res; }
    const count = d => { let c = 0, q = false; for (const ch of lines[Math.min(1, lines.length - 1)].l) { if (ch === '"') q = !q; else if (!q && ch === d) c++; } return c; };
    res.delimiter = [';', '\t', '|', ','].reduce((best, d) => (count(d) > count(best) ? d : best)); // ties go to the non-comma delimiter (decimal-comma files)
    const first = splitLine(lines[0].l, res.delimiter);
    // decimal commas: only in non-comma-delimited files where numbers never use a decimal point
    const euro = res.delimiter !== ',' && lines.some(o => /\d,\d/.test(o.l)) && !lines.some(o => splitLine(o.l, res.delimiter).some(f => /^[-+]?\d+\.\d+$/.test(f) && !/^\d+\.\d{3}$/.test(f)));
    const cell = v => (typeof v !== 'string' ? num(v) : euro ? num(v.replace(/\./g, '').replace(',', '.')) : /^[-+]?\d+,(\d{1,2}|\d{4,})$/.test(v) ? num(v.replace(',', '.')) : num(v)); // "1828,6" in a quoted cell is a decimal comma, "1,828" is not
    res.header = first.length > 1 && first.every(f => !Number.isFinite(num(f)) && !Number.isFinite(parseDate(f)));
    const body = res.header ? lines.slice(1) : lines;
    if (!body.length) { res.error = 'The file has a header but no data rows.'; return res; }
    let map = null;
    if (res.header) {
      const m = {};
      first.forEach((h, idx) => {
        const s = h.toLowerCase();
        const role = /dat|time|period|month|day|fecha/.test(s) ? 'date' : /gold|xau/.test(s) ? 'gold' : /tri|equit|index|total|stock|share|nifty|s&p|spx|msci|ftse|stoxx|sti\b/.test(s) ? 'tri' : /fx|forex|rate|curr|usd|inr|eur|gbp|sgd/.test(s) ? 'fx' : null;
        if (role && m[role] === undefined) m[role] = idx;
      });
      // one unnamed column and one role still empty: they belong together (e.g. "Sensex" beside Date, Gold and an FX column)
      const used = Object.values(m), free = first.map((_, idx) => idx).filter(idx => !used.includes(idx)), missing = ['gold', 'tri', 'fx'].filter(r => m[r] === undefined);
      if (free.length === 1 && missing.length === 1) m[missing[0]] = free[0];
      if (m.gold !== undefined && m.tri !== undefined) map = m;
      else res.notes.push('The column names were not recognised, so columns were read by position: date, gold, FX, index.');
    }
    if (!map) {
      const probe = splitLine(body[0].l, res.delimiter);
      const dated = Number.isFinite(parseDate(probe[0])) && (!Number.isFinite(num(probe[0])) || /^\d{8}$/.test(probe[0]));
      const k = probe.length - (dated ? 1 : 0), o = dated ? 1 : 0;
      if (k === 2) map = { gold: o, tri: o + 1 };
      else if (k === 3) map = { gold: o, fx: o + 1, tri: o + 2 };
      else if (k > 3) { res.error = 'There are ' + probe.length + ' columns and the first is not a date the page recognises. Use a date such as 2024-01-31 in the first column, followed by gold, FX and the index.'; return res; }
      else { res.error = 'Could not recognise the columns. Expected Date, Gold, FX, TRI (3 columns), or Date, Gold, TRI (2 columns, FX = 1).'; return res; }
      if (dated) map.date = 0;
    }
    res.hasDate = map.date !== undefined; res.hasFx = map.fx !== undefined;
    res.columns = { date: res.hasDate ? map.date + 1 : null, gold: map.gold + 1, fx: res.hasFx ? map.fx + 1 : null, tri: map.tri + 1 };
    // day/month or month/day: decide once for the whole file
    let order = 'dmy';
    if (res.hasDate) {
      let a12 = false, b12 = false, seen = false;
      for (const o of body) { const mm = /^\"?(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}\"?$/.exec(splitLine(o.l, res.delimiter)[map.date] || ''); if (mm) { seen = true; if (+mm[1] > 12) a12 = true; if (+mm[2] > 12) b12 = true; } }
      if (a12 && b12) { res.error = 'The dates mix day/month and month/day order. Use one order, or ISO dates such as 2024-01-31.'; return res; }
      if (b12) order = 'mdy';
      else if (seen && !a12) res.notes.push('Dates such as 03/04/2022 were read as day/month/year. Use ISO dates (2022-04-03) if that is wrong.');
    }
    const skip = (o, reason) => res.skipped.push({ line: o.i, reason, text: o.l.slice(0, 80) });
    for (const o of body) {
      const f = splitLine(o.l, res.delimiter);
      const gold = cell(f[map.gold] ?? ''), tri = cell(f[map.tri] ?? ''), fx = res.hasFx ? cell(f[map.fx] ?? '') : 1;
      const t = res.hasDate ? parseDate(f[map.date] ?? '', order) : null;
      if (res.hasDate && !Number.isFinite(t)) { skip(o, 'unreadable date'); continue; }
      if (!isPos(gold)) { skip(o, 'gold price missing, zero or negative'); continue; }
      if (!isPos(fx)) { skip(o, 'FX rate missing, zero or negative'); continue; }
      if (!isPos(tri)) { skip(o, 'equity TRI missing, zero or negative'); continue; }
      res.rows.push({ d: isoDate(t), t, gold, fx, tri });
    }
    if (res.hasDate) {
      res.rows.sort((a, b) => a.t - b.t);
      res.rows = res.rows.filter((r, i, a) => i === a.length - 1 || a[i + 1].t !== r.t); // duplicate dates: last one wins
    }
    if (res.rows.length < 3) res.error = `Only ${res.rows.length} valid row${res.rows.length === 1 ? '' : 's'} found; at least 3 are needed (${res.skipped.length} skipped).`;
    return res;
  }

  /* ---- portfolio rebalance with drift buffer ---- */
  function rebalance(p) {
    const portfolio = num(p.portfolio), target = num(p.target);
    let held = num(p.held), drift = num(p.drift);
    if (!isPos(portfolio) || !Number.isFinite(target)) return { active: false };
    if (!Number.isFinite(held) || held < 0) held = 0;
    if (!Number.isFinite(drift) || drift < 0) drift = 0;
    const currentPct = (held / portfolio) * 100, gap = target - currentPct;
    const targetValue = (target / 100) * portfolio, amount = targetValue - held;
    const action = Math.abs(gap) <= drift + 1e-12 ? 'HOLD' : amount > 0 ? 'BUY' : 'SELL';
    return { active: true, action, amount: action === 'HOLD' ? 0 : Math.abs(amount), rawAmount: amount, currentPct, gap, targetValue, held, drift, portfolio, overHeld: held > portfolio };
  }

  /* ---- evidence: what history says about the rule (all computed from the loaded series) ---- */
  // Newey–West (Bartlett kernel) t-statistic for the mean of a series
  function hacMean(a, L) {
    const n = a.length; if (n < 3) return { mean: NaN, t: NaN, n };
    const m = mean(a); let v = 0;
    for (let j = 0; j <= Math.min(L, n - 1); j++) { let g = 0; for (let t = j; t < n; t++) g += (a[t] - m) * (a[t - j] - m); v += (j === 0 ? 1 : 2 * (1 - j / (L + 1))) * g; }
    const se = Math.sqrt(v) / n;
    return { mean: m, t: se > 0 ? m / se : NaN, n };
  }
  // OLS of y on a constant and x, with a Newey–West t-statistic for the slope
  function hacSlope(x, y, L) {
    const n = x.length; if (n < 10) return { beta: NaN, alpha: NaN, t: NaN, r2: NaN, n };
    const mx = mean(x), my = mean(y); let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxx += (x[i] - mx) * (x[i] - mx); sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) * (y[i] - my); }
    if (!(sxx > 0)) return { beta: NaN, alpha: NaN, t: NaN, r2: NaN, n };
    const beta = sxy / sxx, alpha = my - beta * mx, u = x.map((xi, i) => y[i] - alpha - beta * xi), sx = sum(x), sx2 = sum(x.map(v => v * v));
    // S = sum over lags of Bartlett-weighted outer products of (u, u·x); slope variance is the [1][1] element of (X'X)^-1 S (X'X)^-1
    let s00 = 0, s01 = 0, s11 = 0;
    for (let j = 0; j <= Math.min(L, n - 1); j++) {
      const w = j === 0 ? 1 : 1 - j / (L + 1); let a00 = 0, a01 = 0, a10 = 0, a11 = 0;
      for (let t = j; t < n; t++) { const p = u[t] * u[t - j]; a00 += p; a01 += p * x[t - j]; a10 += p * x[t]; a11 += p * x[t] * x[t - j]; }
      if (j === 0) { s00 += a00; s01 += a01; s11 += a11; } else { s00 += w * 2 * a00; s01 += w * (a01 + a10); s11 += w * 2 * a11; }
    }
    const det = n * sx2 - sx * sx, i10 = -sx / det, i11 = n / det, vb = i10 * (i10 * s00 + i11 * s01) + i11 * (i10 * s01 + i11 * s11);
    return { beta, alpha, t: vb > 0 ? beta / Math.sqrt(vb) : NaN, r2: syy > 0 ? 1 - sum(u.map(v => v * v)) / syy : NaN, n };
  }
  const median = a => { if (!a.length) return NaN; const s = a.slice().sort((p, q) => p - q), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const BUCKETS = [
    { key: 'far-below', label: 'below −1.5', test: z => z < -1.5 }, { key: 'below', label: '−1.5 to −0.5', test: z => z >= -1.5 && z < -0.5 },
    { key: 'typical', label: '−0.5 to +0.5', test: z => z >= -0.5 && z <= 0.5 }, { key: 'above', label: '+0.5 to +1.5', test: z => z > 0.5 && z <= 1.5 }, { key: 'far-above', label: 'above +1.5', test: z => z > 1.5 }
  ];
  const bucketOf = z => (Number.isFinite(z) ? BUCKETS.findIndex(b => b.test(z)) : -1);
  /* hist: [{gold, fx, tri, t}], z: rolling Z at each point, k: observations in one year, w: weight settings.
     LAG = 1 throughout: a reading for period t is acted on one full period later, and outcomes are measured from t+1.
     With monthly-average data this removes the overlap between the month a reading comes from and the return that follows. */
  const LAG = 1;
  function evidence(hist, z, k, w) {
    const n = hist.length, gl = hist.map(h => h.gold * h.fx), tri = hist.map(h => h.tri), out = { ok: false, k, n, lag: LAG }, F = Number.isFinite;
    if (!(k >= 1) || z.filter(F).length < 2 * k) return out; // needs two years of signals on top of the five-year window
    // 1. what followed: gold minus equities over the year that starts one period after the reading, by Z bucket
    const fwd = new Array(n).fill(NaN); for (let i = 0; i + k + LAG < n; i++) fwd[i] = gl[i + k + LAG] / gl[i + LAG] - tri[i + k + LAG] / tri[i + LAG];
    out.after = BUCKETS.map(b => { const v = []; for (let i = 0; i < n; i++) if (F(z[i]) && F(fwd[i]) && b.test(z[i])) v.push(fwd[i]); return { key: b.key, label: b.label, n: v.length, median: median(v), mean: mean(v), ahead: v.length ? v.filter(q => q > 0).length / v.length : NaN }; });
    // 2. does Z predict that year's log relative return? (the rule needs a negative slope)
    const xs = [], ys = []; for (let i = 0; i + k + LAG < n; i++) { const y = Math.log(gl[i + k + LAG] / gl[i + LAG]) - Math.log(tri[i + k + LAG] / tri[i + LAG]); if (F(z[i]) && F(y)) { xs.push(z[i]); ys.push(y); } }
    out.slope = hacSlope(xs, ys, k); out.points = xs.map((x, i) => [x, ys[i]]);
    // 3. the tilt against a static base weight: (w[t−1−LAG] − base) × (gold return − equity return) over period t
    const tw = z.map(zi => targetWeight(zi, w).w / 100), base = num(w.base) / 100, act = [], when = [], idx = [], trend = [], firstZ = z.findIndex(F), midIdx = firstZ + Math.floor((n - firstZ) / 2);
    for (let i = 1 + LAG; i < n; i++) {
      const d = gl[i] / gl[i - 1] - tri[i] / tri[i - 1], s = i - 1 - LAG;
      if (!F(d)) continue; // an invalid scenario input must not poison the history
      if (F(tw[s])) { act.push((tw[s] - base) * d); when.push(hist[i].t); idx.push(i); }
      if (s - k >= 0 && F(z[s])) { const past = Math.log(gl[s] / gl[s - k]) - Math.log(tri[s] / tri[s - k]); if (F(past)) trend.push(0.05 * Math.sign(past) * d); }
    }
    const pack = a => { const h = hacMean(a, k); return { bps: h.mean * k * 1e4, t: h.t, n: h.n }; };
    out.tilt = pack(act); out.trend = pack(trend);
    out.firstHalf = pack(act.filter((_, q) => idx[q] < midIdx)); out.secondHalf = pack(act.filter((_, q) => idx[q] >= midIdx)); out.splitAt = hist[midIdx] ? hist[midIdx].d : null;
    out.decades = [];
    if (when.every(F)) {
      const by = new Map(); when.forEach((t, q) => { const y = new Date(t).getUTCFullYear(), d = Math.floor(y / 10) * 10; if (!by.has(d)) by.set(d, []); by.get(d).push({ a: act[q], y }); });
      by.forEach(v => { if (v.length >= 2 * k) out.decades.push({ from: Math.min(...v.map(q => q.y)), to: Math.max(...v.map(q => q.y)), bps: mean(v.map(q => q.a)) * k * 1e4, n: v.length }); });
    }
    out.ok = F(out.tilt.bps); return out;
  }

  /* ---- full pipeline: series (oldest → newest) + scenario inputs → every displayed number ---- */
  function compute(series, inp) {
    const errors = {}, n = series.length;
    const gold = num(inp.gold), fx = num(inp.fx), tri = num(inp.tri);
    if (!isPos(gold)) errors.gold = 'Enter a gold price above zero.';
    if (!isPos(fx)) errors.fx = 'Enter an FX rate above zero.';
    if (!isPos(tri)) errors.tri = 'Enter an equity TRI level above zero.';
    if (!isPos(num(inp.pe))) errors.pe = 'Enter a P/E above zero.';
    if (!Number.isFinite(num(inp.y10))) errors.y10 = 'Enter the local 10Y yield.';
    if (!Number.isFinite(num(inp.yReal))) errors.yReal = 'Enter the real yield.';
    for (const k of ['base', 'floor', 'ceiling', 'tilt']) { const v = num(inp[k]); if (!Number.isFinite(v) || v < 0 || v > 100) errors[k] = 'Enter a value from 0 to 100.'; }
    if (!errors.floor && !errors.ceiling && num(inp.floor) > num(inp.ceiling)) errors.floor = 'Floor is above the ceiling; the two are swapped for the calculation.';
    if (n < 3) errors.series = 'At least 3 observations are needed to compute a Z-score.';

    const clean = cleanGold(gold, fx), R = ratio(clean, tri);
    const hist = series.map(r => { const c = cleanGold(r.gold, r.fx); return { d: r.d, t: r.t, gold: r.gold, fx: r.fx, tri: r.tri, clean: c, R: ratio(c, r.tri) }; });
    if (n) hist[n - 1] = { d: series[n - 1].d, t: series[n - 1].t, gold, fx, tri, clean, R }; // scenario replaces the latest observation
    const allR = hist.map(h => h.R);
    const win = detectWindow(series.map(r => r.t));
    const N = Math.min(win.N, n);
    const minObs = Math.min(N, Math.max(3, Math.round(N / 5)));
    const roll = rolling(allR, N, minObs);
    const w = allR.slice(n - N);
    const okWin = N >= 3 && w.every(Number.isFinite);
    const mu = okWin ? mean(w) : NaN, sd = okWin ? sampleSD(w) : NaN, z = zScore(R, mu, sd);
    if (okWin && Number.isFinite(R) && !Number.isFinite(z)) errors.series = 'The ratio does not vary inside the window, so a Z-score cannot be computed.';
    const tw = targetWeight(z, inp);
    const spread = equitySpread(inp.pe, inp.y10);
    return {
      ok: Number.isFinite(z), errors, n, N, minObs, freq: win.freq, shortWindow: n < win.N, fullN: win.N,
      gold, fx, tri, clean, R, mu, sd, z, sumR: okWin ? sum(w) : NaN, ss: okWin ? sumSq(w, mu) : NaN,
      weight: tw, yReal: num(inp.yReal), pe: num(inp.pe), y10: num(inp.y10), spread,
      gate1: gate1(inp.yReal), gate2: gate2(spread), decision: decide(z, spread, inp.yReal),
      hist, roll, start: n - N, perYear: win.perYear,
      evidence: evidence(hist, roll.z.map((v, i) => (roll.cnt[i] >= N ? v : NaN)), win.perYear, inp), bucket: bucketOf(z) // history uses full windows only
    };
  }

  return { OZ_G, TH, DEFAULT_WEIGHTS, LABELS, BUCKETS, bucketOf, hacMean, hacSlope, median, evidence, num, isPos, cleanGold, ratio, sum, mean, sampleSD, populationSD, zScore, targetWeight, gate1, equitySpread, gate2, decide, rolling, detectWindow, parseDate, isoDate, parseCSV, rebalance, compute };
})();
/*</ENGINE>*/
