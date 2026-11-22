/*<TESTS>*/
/* ==========================================================================
   SELF-TESTS — run in the browser with ?test=1, or from Node (see the
   verification report). Returns [{ group, name, pass, detail }].
   ========================================================================== */
function runSelfTests(E, DATA, MK, seriesOf, resultsOf) {
  const out = [];
  const t = (group, name, fn) => {
    try { const r = fn(); out.push({ group, name, pass: r === true || (r && r.pass === true), detail: r && r.detail ? String(r.detail) : '' }); }
    catch (err) { out.push({ group, name, pass: false, detail: 'threw: ' + (err && err.message) }); }
  };
  const close = (a, b, eps) => Math.abs(a - b) <= eps;
  const eq10 = (a, b) => a.toFixed(10) === b.toFixed(10);
  const noThrow = fn => { try { fn(); return true; } catch (e) { return false; } };
  const lcg = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const synth = (n, seed) => { const r = lcg(seed), rows = []; let g = 1800, f = 80, e = 100; for (let i = 0; i < n; i++) { g *= 1 + (r() - 0.48) * 0.08; f *= 1 + (r() - 0.5) * 0.03; e *= 1 + (r() - 0.47) * 0.09; rows.push({ d: null, t: null, gold: g, fx: f, tri: e }); } return rows; };
  const lastInputs = (rows, extra) => Object.assign({ gold: rows[rows.length - 1].gold, fx: rows[rows.length - 1].fx, tri: rows[rows.length - 1].tri, yReal: 1.5, pe: 20, y10: 4, base: 10, floor: 5, ceiling: 15, tilt: 2.5 }, extra || {});
  const zOf = rows => E.compute(rows, lastInputs(rows)).z;

  /* ---- Step 1 ---- */
  let G = 'Step 1 — troy ounce to gram';
  t(G, 'constant is exactly 31.1034768', () => E.OZ_G === 31.1034768);
  t(G, '3110.34768 USD/oz at FX 1 → 100.000000 per gram (6 dp)', () => E.cleanGold(3110.34768, 1).toFixed(6) === '100.000000');
  t(G, '2000 USD/oz × 83.00 → 5337.023930 per gram (6 dp)', () => ({ pass: E.cleanGold(2000, 83).toFixed(6) === '5337.023930', detail: E.cleanGold(2000, 83).toFixed(6) }));
  t(G, '1 USD/oz × 31.1034768 → 1.000000 per gram (6 dp)', () => E.cleanGold(1, 31.1034768).toFixed(6) === '1.000000');
  t(G, 'USD market (FX = 1): 3515.40 → 113.022734 per gram (6 dp)', () => ({ pass: E.cleanGold(3515.4, 1).toFixed(6) === '113.022734', detail: E.cleanGold(3515.4, 1).toFixed(6) }));

  /* ---- Step 2 ---- */
  G = 'Step 2 — ratio';
  t(G, 'R = clean gold ÷ TRI (5000 ÷ 250 = 20)', () => E.ratio(5000, 250) === 20);

  /* ---- Step 3 ---- */
  G = 'Step 3 — sample standard deviation (N − 1)';
  const D = [2, 4, 4, 4, 5, 5, 7, 9];
  t(G, 'mean of [2,4,4,4,5,5,7,9] = 5', () => E.mean(D) === 5);
  t(G, 'sample SD = √(32/7) = 2.1380899353', () => ({ pass: close(E.sampleSD(D), Math.sqrt(32 / 7), 1e-12) && E.sampleSD(D).toFixed(10) === '2.1380899353', detail: E.sampleSD(D).toFixed(10) }));
  t(G, 'sample SD is NOT the population SD (2.0)', () => E.populationSD(D) === 2 && Math.abs(E.sampleSD(D) - 2) > 0.1);
  t(G, '[1,2,3,4] → sample SD 1.2909944487 (population would be 1.1180339887)', () => E.sampleSD([1, 2, 3, 4]).toFixed(10) === '1.2909944487');
  t(G, 'compute() pipeline uses N − 1: σ² × (N − 1) equals Σ(R − μ)²', () => { const r = E.compute(seriesOf(MK[0]), lastInputs(seriesOf(MK[0]))); return close(r.sd * r.sd * (r.N - 1), r.ss, 1e-9 * r.ss) && !close(r.sd * r.sd * r.N, r.ss, 1e-6 * r.ss); });
  t(G, 'window is 60 monthly observations for every built-in market', () => MK.every(k => E.compute(seriesOf(k), lastInputs(seriesOf(k))).N === 60));
  t(G, 'rolling μ and σ match a brute-force recomputation at every point', () => {
    const rows = synth(150, 7), R = rows.map(r => E.ratio(E.cleanGold(r.gold, r.fx), r.tri)), ro = E.rolling(R, 60, 12);
    for (let i = 0; i < R.length; i++) {
      const w = R.slice(Math.max(0, i - 59), i + 1);
      if (w.length < 12) { if (Number.isFinite(ro.mu[i])) return false; continue; }
      const m = w.reduce((a, b) => a + b, 0) / w.length, s = Math.sqrt(w.reduce((a, b) => a + (b - m) * (b - m), 0) / (w.length - 1));
      if (!close(ro.mu[i], m, 1e-12) || !close(ro.sd[i], s, 1e-12) || !close(ro.z[i], (R[i] - m) / s, 1e-9)) return false;
    }
    return true;
  });

  /* ---- Step 4 ---- */
  G = 'Step 4 — Z-score';
  t(G, 'worked example (0.4820 − 0.3910) ÷ 0.0640 = +1.421875', () => close(E.zScore(0.4820, 0.3910, 0.0640), 1.421875, 1e-12));
  t(G, 'headline Z equals an independent recomputation for every built-in market', () => MK.every(k => {
    const rows = seriesOf(k), R = rows.slice(-60).map(r => (r.gold * r.fx / 31.1034768) / r.tri);
    const m = R.reduce((a, b) => a + b, 0) / 60, s = Math.sqrt(R.reduce((a, b) => a + (b - m) ** 2, 0) / 59);
    return close(zOf(rows), (R[59] - m) / s, 1e-10);
  }));

  /* ---- unit invariance ---- */
  G = 'Unit-invariance of Z (10 decimal places)';
  const KS = [0.001, 0.37, 1, 7, 88.5, 1000, 31.1034768];
  const scaled = (rows, kg, kf, ke) => rows.map(r => ({ d: r.d, t: r.t, gold: r.gold * kg, fx: r.fx * kf, tri: r.tri * ke }));
  const invariant = (rows, mk) => { const z0 = zOf(rows); return Number.isFinite(z0) && KS.every(k => eq10(zOf(mk(rows, k)), z0)); };
  t(G, 'scaling gold by k leaves Z unchanged — every built-in market × 7 values of k', () => MK.every(k => invariant(seriesOf(k), (r, c) => scaled(r, c, 1, 1))));
  t(G, 'scaling equity TRI by k leaves Z unchanged — every built-in market × 7 values of k', () => MK.every(k => invariant(seriesOf(k), (r, c) => scaled(r, 1, 1, c))));
  t(G, 'scaling the FX series by k leaves Z unchanged', () => MK.every(k => invariant(seriesOf(k), (r, c) => scaled(r, 1, c, 1))));
  t(G, 'scaling gold and TRI by different constants together leaves Z unchanged', () => invariant(seriesOf(MK[0]), (r, c) => scaled(r, c, 1, c * 3.7)));
  t(G, 'holds on 25 random synthetic series (seeded)', () => { for (let s = 1; s <= 25; s++) { const rows = synth(90, s * 101); if (!invariant(rows, (r, c) => scaled(r, c, 1, 1)) || !invariant(rows, (r, c) => scaled(r, 1, 1, c))) return false; } return true; });

  /* ---- Step 5 ---- */
  G = 'Step 5 — target weight and clamping';
  const W = { base: 10, floor: 5, ceiling: 15, tilt: 2.5 };
  t(G, 'Z = +5.0 clamps to the floor (5%)', () => { const r = E.targetWeight(5, W); return r.w === 5 && r.raw === -2.5 && r.clamped === 'floor'; });
  t(G, 'Z = −5.0 clamps to the ceiling (15%)', () => { const r = E.targetWeight(-5, W); return r.w === 15 && r.raw === 22.5 && r.clamped === 'ceiling'; });
  t(G, 'Z = 0 → base (10%)', () => E.targetWeight(0, W).w === 10 && E.targetWeight(0, W).clamped === null);
  t(G, 'Z = +1 → 7.5%, Z = −1 → 12.5%', () => E.targetWeight(1, W).w === 7.5 && E.targetWeight(-1, W).w === 12.5);
  t(G, 'Z = ±2 lands exactly on floor / ceiling without clamping', () => E.targetWeight(2, W).w === 5 && E.targetWeight(2, W).clamped === null && E.targetWeight(-2, W).w === 15);
  t(G, 'custom parameters: base 20, floor 0, ceiling 40, tilt 5, Z = −3 → 35%', () => E.targetWeight(-3, { base: 20, floor: 0, ceiling: 40, tilt: 5 }).w === 35);
  t(G, 'floor above ceiling is handled (bounds swapped, no exception)', () => { const r = E.targetWeight(5, { base: 10, floor: 15, ceiling: 5, tilt: 2.5 }); return r.w === 5 && r.lo === 5 && r.hi === 15; });

  /* ---- Step 6 ---- */
  G = 'Step 6 — macro gates';
  t(G, 'Gate 1: 2.26% → strong headwind', () => E.gate1(2.26).code === 'headwind');
  t(G, 'Gate 1: exactly 2.25% → neutral (not above)', () => E.gate1(2.25).code === 'neutral');
  t(G, 'Gate 1: exactly 1.00% → neutral', () => E.gate1(1.0).code === 'neutral');
  t(G, 'Gate 1: 0.99% → strong tailwind', () => E.gate1(0.99).code === 'tailwind');
  t(G, 'Gate 1: negative real yield → strong tailwind', () => E.gate1(-0.5).code === 'tailwind');
  t(G, 'Gate 2: spread = 100 ÷ 20 − 7 = −2.00', () => E.equitySpread(20, 7) === -2);
  t(G, 'Gate 2: −3.01% → equities expensive', () => E.gate2(-3.01).code === 'expensive');
  t(G, 'Gate 2: exactly −3.00% → normal (not below)', () => E.gate2(-3).code === 'normal');
  t(G, 'Gate 2: P/E 25, yield 7.5 → −3.5% → expensive', () => E.gate2(E.equitySpread(25, 7.5)).code === 'expensive');

  /* ---- decision engine ---- */
  G = 'Decision engine — all 7 branches';
  const br = (z, s, y) => E.decide(z, s, y).branch;
  t(G, 'Branch 1: Z = +1.6, spread = −3.5% → trim to floor, park in debt/cash', () => br(1.6, -3.5, 1.5) === 1 && E.decide(1.6, -3.5, 1.5).label === 'TRIM GOLD TO FLOOR → Park in Debt/Cash (Equities Expensive)');
  t(G, 'Branch 2: Z = +1.6, spread = −2.9% → trim to floor, rotate into equity', () => br(1.6, -2.9, 1.5) === 2 && E.decide(1.6, -2.9, 1.5).label === 'TRIM GOLD TO FLOOR → Rotate into Equity TRI');
  t(G, 'Gate 2 override boundary: spread exactly −3.0% stays on branch 2', () => br(1.6, -3.0, 1.5) === 2);
  t(G, 'Gate 2 override fires just below the boundary (−3.0001%)', () => br(1.6, -3.0001, 1.5) === 1);
  t(G, 'Gate 2 does not act when Z ≤ +1.5 (Z = +1.0, spread = −6%)', () => br(1.0, -6, 1.5) === 3);
  t(G, 'Branch 3: Z = +1.0 → pause gold buys', () => br(1.0, 0, 1.5) === 3 && E.decide(1, 0, 1.5).label === 'PAUSE GOLD BUYS → Direct New Flows to Equities');
  t(G, 'Branch 3 boundary: Z exactly +1.5 is not > 1.5', () => br(1.5, -9, 1.5) === 3);
  t(G, 'Branch 4: Z = 0 → neutral zone', () => br(0, 0, 1.5) === 4 && E.decide(0, 0, 1.5).label === 'NEUTRAL ZONE → Hold Core Allocation');
  t(G, 'Branch 4 boundaries: Z = +0.5 and Z = −0.5 are both neutral', () => br(0.5, 0, 3) === 4 && br(-0.5, 0, 3) === 4);
  t(G, 'Branch 5: Z = −0.6, real yield 2.50% → staggered accumulation', () => br(-0.6, 0, 2.5) === 5 && E.decide(-0.6, 0, 2.5).label === 'ACCUMULATE GOLD (Staggered 3–6m — High Real Yield Headwind)');
  t(G, 'Gate 1 override outranks branch 6: Z = −2.0, real yield 2.26% → branch 5', () => br(-2, 0, 2.26) === 5);
  t(G, 'Gate 1 boundary: real yield exactly 2.25% does not trigger the override', () => br(-2, 0, 2.25) === 6 && br(-1, 0, 2.25) === 7);
  t(G, 'Branch 6: Z = −1.6, real yield 2.0% → aggressive accumulate', () => br(-1.6, 0, 2.0) === 6 && E.decide(-1.6, 0, 2).label === 'AGGRESSIVE ACCUMULATE → Scale to Ceiling');
  t(G, 'Branch 7: Z = −1.0, real yield 2.0% → accumulate toward target', () => br(-1.0, 0, 2.0) === 7 && E.decide(-1, 0, 2).label === 'ACCUMULATE GOLD → Scale Toward Target Weight');
  t(G, 'Branch 7 boundary: Z exactly −1.5 is not < −1.5', () => br(-1.5, 0, 1) === 7);
  t(G, 'every Z from −4 to +4 (step 0.01) maps to exactly one branch in priority order', () => {
    for (let i = -400; i <= 400; i++) for (const s of [-5, 0]) for (const y of [0.5, 3]) {
      const z = i / 100, d = E.decide(z, s, y), fired = d.trace.filter(r => r.fired);
      const want = z > 1.5 ? (s < -3 ? 1 : 2) : z > 0.5 ? 3 : z >= -0.5 ? 4 : y > 2.25 ? 5 : z < -1.5 ? 6 : 7;
      if (fired.length !== 1 || d.branch !== want || d.trace.findIndex(r => r.hit) + 1 !== d.branch) return { pass: false, detail: 'z=' + z };
    }
    return true;
  });
  t(G, 'end-to-end through compute(): a constructed series reaches each of the 7 branches', () => {
    const rows = synth(60, 5), base = E.compute(rows, lastInputs(rows));
    const cases = [[2.0, { pe: 30, y10: 8 }, 1], [2.0, { pe: 15, y10: 3 }, 2], [1.0, {}, 3], [0, {}, 4], [-1.0, { yReal: 2.6 }, 5], [-2.0, { yReal: 1.2 }, 6], [-1.0, { yReal: 1.2 }, 7]];
    // choose the latest TRI so that the scenario lands near the wanted Z, then read the branch the engine reports
    return cases.every(([zWant, extra, want]) => {
      let lo = rows[59].tri * 0.05, hi = rows[59].tri * 20, r = null;
      for (let i = 0; i < 80; i++) { const mid = Math.sqrt(lo * hi); r = E.compute(rows, lastInputs(rows, Object.assign({ tri: mid }, extra))); if (r.z > zWant) lo = mid; else hi = mid; }
      return close(r.z, zWant, 1e-3) && r.decision.branch === want && Number.isFinite(base.z);
    });
  });

  /* ---- rebalance ---- */
  G = 'Rebalance calculator';
  t(G, 'buy: 1,000,000 portfolio, 50,000 gold, target 10% → BUY 50,000', () => { const r = E.rebalance({ portfolio: 1e6, held: 5e4, target: 10, drift: 1 }); return r.action === 'BUY' && r.amount === 5e4; });
  t(G, 'sell: 150,000 gold, target 10% → SELL 50,000', () => { const r = E.rebalance({ portfolio: 1e6, held: 1.5e5, target: 10, drift: 1 }); return r.action === 'SELL' && r.amount === 5e4; });
  t(G, 'hold inside the drift buffer: 9.2% held vs 10% target, buffer 1%', () => { const r = E.rebalance({ portfolio: 1e6, held: 9.2e4, target: 10, drift: 1 }); return r.action === 'HOLD' && r.amount === 0; });
  t(G, 'buffer boundary: exactly 1.0% away still holds', () => E.rebalance({ portfolio: 1e6, held: 9e4, target: 10, drift: 1 }).action === 'HOLD');
  t(G, 'blank, zero or negative portfolio value → calculator stays inactive', () => [NaN, 0, -5, '', 'abc'].every(v => E.rebalance({ portfolio: v, held: 10, target: 10, drift: 1 }).active === false));

  /* ---- edge cases ---- */
  G = 'Edge cases — no exceptions, no NaN leaks';
  const BAD = ['', ' ', '0', 0, -1, '-250', NaN, null, undefined, 'abc', Infinity, {}, []];
  t(G, 'cleanGold / ratio return NaN (never throw) for empty, zero, negative, text, null', () => BAD.every(v => noThrow(() => E.cleanGold(v, 1)) && Number.isNaN(E.cleanGold(v, 1)) && Number.isNaN(E.cleanGold(1, v)) && Number.isNaN(E.ratio(1, v)) && Number.isNaN(E.ratio(v, 1))));
  t(G, 'division by zero guarded: TRI = 0 → NaN, σ = 0 → NaN, P/E = 0 → NaN', () => Number.isNaN(E.ratio(100, 0)) && Number.isNaN(E.zScore(1, 1, 0)) && Number.isNaN(E.equitySpread(0, 5)));
  t(G, 'sample SD of fewer than 2 points is NaN, not 0 or Infinity', () => Number.isNaN(E.sampleSD([5])) && Number.isNaN(E.sampleSD([])));
  t(G, 'compute() survives every bad value in every input field', () => {
    const rows = seriesOf(MK[0]);
    for (const f of ['gold', 'fx', 'tri', 'yReal', 'pe', 'y10', 'base', 'floor', 'ceiling', 'tilt']) for (const v of BAD) {
      let r; if (!noThrow(() => { r = E.compute(rows, lastInputs(rows, { [f]: v })); })) return { pass: false, detail: f + '=' + String(v) };
      if (['gold', 'fx', 'tri'].includes(f) && (r.ok || r.decision.branch !== 0 || !r.errors[f])) return { pass: false, detail: f + ' should invalidate: ' + String(v) };
    }
    return true;
  });
  t(G, 'compute() with an empty, 1-row or 2-row series reports an error instead of throwing', () => [0, 1, 2].every(n => { let r; return noThrow(() => { r = E.compute(synth(n, 3), { gold: 1, fx: 1, tri: 1, yReal: 1, pe: 20, y10: 4, base: 10, floor: 5, ceiling: 15, tilt: 2.5 }); }) && !r.ok && !!r.errors.series && r.decision.branch === 0; }));
  t(G, 'a flat series (σ = 0) yields "insufficient data", not ±Infinity', () => { const rows = Array.from({ length: 60 }, () => ({ d: null, t: null, gold: 2000, fx: 80, tri: 100 })); const r = E.compute(rows, lastInputs(rows)); return !r.ok && r.decision.branch === 0 && !!r.errors.series; });
  t(G, 'decide(NaN) → branch 0; gates report "not available" for blank inputs', () => E.decide(NaN, 0, 1).branch === 0 && E.gate1('').code === 'na' && E.gate2(NaN).code === 'na');
  t(G, 'blank P/E leaves branch 2 reachable but never branch 1', () => E.decide(2, E.equitySpread('', 5), 1).branch === 2);

  /* ---- CSV ---- */
  G = 'CSV import';
  const csv4 = 'Date,Global_Gold_USD,FX_Rate,Equity_TRI\n2024-01-31,2048.4,83.11,240.26\n2024-02-29,2054.7,82.91,243.25\n2024-03-31,2217.4,83.39,247.02\n2024-04-30,2302.9,83.45,250.06';
  t(G, '3 data columns with header (Date, Gold, FX, TRI) → 4 rows', () => { const r = E.parseCSV(csv4); return !r.error && r.rows.length === 4 && r.header && r.hasFx && r.rows[3].tri === 250.06 && r.rows[0].d === '2024-01-31'; });
  t(G, '2 data columns (Date, Gold, TRI) → FX defaults to 1', () => { const r = E.parseCSV('2024-01-31,2048.4,10501.38\n2024-02-29,2054.7,11062.11\n2024-03-31,2217.4,11418.03'); return !r.error && r.rows.length === 3 && !r.hasFx && r.rows.every(x => x.fx === 1); });
  t(G, 'no date column: Gold, TRI and Gold, FX, TRI both accepted', () => { const a = E.parseCSV('2000,100\n2010,101\n2020,99'), b = E.parseCSV('2000,83,100\n2010,83.1,101\n2020,83.2,99'); return !a.error && a.rows.length === 3 && !a.hasDate && !b.error && b.rows[1].fx === 83.1; });
  t(G, 'malformed rows are skipped and counted, valid rows kept', () => {
    const r = E.parseCSV(csv4 + '\n2024-05-31,abc,83.3,251\n2024-06-30,2339.6,83.4\nnot-a-date,2400,83,260\n2024-07-31,-5,83,260\n2024-08-31,2527.6,0,281\n,,,\n2024-09-30,2636.1,83.7,288.38');
    return !r.error && r.rows.length === 5 && r.skipped.length === 6 && r.rows[4].d === '2024-09-30';
  });
  t(G, 'garbage, empty and binary-looking input never throws', () => ['', '   \n\n', 'hello world', ',,,,\n,,,,', '\u0000\u0001\u0002', '"unterminated,1,2\n3', 'a;b;c\n1;2', '{"json":true}', null, undefined, 42].every(v => { let r; return noThrow(() => { r = E.parseCSV(v); }) && !!r.error && r.rows.length < 3; }));
  t(G, 'semicolon and tab delimiters, CRLF line ends and a BOM are handled', () => { const a = E.parseCSV('﻿Date;Gold;FX;TRI\r\n2024-01-31;2048.4;83.11;240.26\r\n2024-02-29;2054.7;82.91;243.25\r\n2024-03-31;2217.4;83.39;247.02\r\n'), b = E.parseCSV('2024-01-31\t2048.4\t240\n2024-02-29\t2054.7\t243\n2024-03-31\t2217.4\t247'); return !a.error && a.rows.length === 3 && a.delimiter === ';' && !b.error && b.delimiter === '\t'; });
  t(G, 'European decimal commas in a semicolon file ("2.048,40") are read correctly', () => { const r = E.parseCSV('Datum;Gold;FX;TRI\n31.01.2024;2.048,40;0,9222;167,44\n29.02.2024;2.054,70;0,9226;176,02\n31.03.2024;2.217,40;0,9258;183,72'); return !r.error && r.rows.length === 3 && r.rows[0].gold === 2048.4 && r.rows[0].fx === 0.9222 && r.rows[2].tri === 183.72 && r.rows[0].d === '2024-01-31'; });
  t(G, 'quoted fields with thousands separators parse ("2,048.40")', () => { const r = E.parseCSV('Date,Gold,TRI\n2024-01-31,"2,048.40","10,501.38"\n2024-02-29,"2,054.70","11,062.11"\n2024-03-31,"2,217.40","11,418.03"'); return !r.error && r.rows[0].gold === 2048.4 && r.rows[2].tri === 11418.03; });
  t(G, 'rows are sorted by date and duplicate dates keep the last value', () => { const r = E.parseCSV('2024-03-31,2217,247\n2024-01-31,2048,240\n2024-02-29,2054,243\n2024-02-29,2060,244'); return !r.error && r.rows.length === 3 && r.rows[0].d === '2024-01-31' && r.rows[1].gold === 2060; });
  t(G, 'date formats: ISO, DD/MM/YYYY, "31 Jan 2024", "Jan 2024", YYYY-MM', () => E.isoDate(E.parseDate('2024-01-31')) === '2024-01-31' && E.isoDate(E.parseDate('31/01/2024')) === '2024-01-31' && E.isoDate(E.parseDate('31 Jan 2024')) === '2024-01-31' && E.isoDate(E.parseDate('Jan 2024')) === '2024-01-31' && E.isoDate(E.parseDate('2024-02')) === '2024-02-29' && Number.isNaN(E.parseDate('2024-13-45')));
  t(G, 'five-year window by frequency: monthly 60, weekly 260, fortnightly 130, trading days about 1,300, calendar days 1,825', () => { const mk = step => Array.from({ length: 800 }, (_, i) => Date.UTC(2020, 0, 1) + i * step * 864e5), biz = []; for (let d = Date.UTC(2020, 0, 1); biz.length < 800; d += 864e5) if (![0, 6].includes(new Date(d).getUTCDay())) biz.push(d); const b = E.detectWindow(biz); return { pass: E.detectWindow(mk(7)).N === 260 && E.detectWindow(mk(14)).N === 130 && E.detectWindow(mk(14)).freq === 'fortnightly' && E.detectWindow(mk(1)).N === 1825 && E.detectWindow(mk(30.4)).N === 60 && b.perYear >= 255 && b.perYear <= 262, detail: JSON.stringify(b) }; });
  t(G, 'US-style dates are read in one order for the whole file (01/31/2022 fixes month/day); mixed orders are refused', () => { const us = E.parseCSV('01/01/2022,1800,100\n02/01/2022,1810,101\n03/31/2022,1820,102\n04/30/2022,1830,103'), mix = E.parseCSV('13/01/2022,1800,100\n02/14/2022,1810,101\n03/03/2022,1820,102'), amb = E.parseCSV('01/02/2022,1800,100\n01/03/2022,1810,101\n01/04/2022,1820,102'); return { pass: !us.error && us.rows.map(r => r.d).join() === '2022-01-01,2022-02-01,2022-03-31,2022-04-30' && !!mix.error && !amb.error && amb.rows[1].d === '2022-03-01' && amb.notes.length === 1, detail: JSON.stringify([us.rows.map(r => r.d), mix.error, amb.notes]) }; });
  t(G, 'compact dates (20211231) are dates, not gold prices; four unlabelled number columns are refused', () => { const a = E.parseCSV('20211231,1828.6,74.43,38541.2\n20220131,1795,75.04,38512.7\n20220228,1900.7,75.07,37900.1'), b = E.parseCSV('44561,1828.6,74.43,38541.2\n44592,1795,75.04,38512.7\n44620,1900.7,75.07,37900.1'); return { pass: !a.error && a.rows[0].d === '2021-12-31' && a.rows[0].gold === 1828.6 && a.rows[0].fx === 74.43 && a.rows[0].tri === 38541.2 && !!b.error, detail: JSON.stringify([a.rows[0], b.error]) }; });
  t(G, 'a header with one unnamed column (Date, Gold, Sensex, INR per dollar) maps it to the remaining role', () => { const r = E.parseCSV('Date,Gold,Sensex,INR per dollar\n2024-01-31,2048.4,71752,83.11\n2024-02-29,2054.7,72500,82.91\n2024-03-31,2217.4,73651,83.39'); return { pass: !r.error && r.rows[0].tri === 71752 && r.rows[0].fx === 83.11 && r.columns.tri === 3 && r.columns.fx === 4, detail: JSON.stringify(r.rows[0]) }; });
  t(G, 'a quoted decimal comma ("1828,6") is 1828.6, while "1,828" stays 1828', () => { const r = E.parseCSV('2024-01-31,"1828,6","1,828"\n2024-02-29,"1830,25","1,900"\n2024-03-31,"1840,5","2,000"'); return { pass: !r.error && r.rows[0].gold === 1828.6 && r.rows[0].tri === 1828 && r.rows[1].gold === 1830.25, detail: JSON.stringify(r.rows[0]) }; });
  t(G, 'files over 40,000 rows are refused with a clear message instead of freezing the page', () => { const big = Array.from({ length: 40050 }, (_, i) => i + ',1,1').join('\n'), r = E.parseCSV(big); return !!r.error && /40000/.test(r.error); });
  t(G, 'a parsed CSV runs through compute() and gives a finite Z', () => { const rows = synth(70, 11), txt = 'Gold,FX,TRI\n' + rows.map(r => [r.gold, r.fx, r.tri].join(',')).join('\n'), p = E.parseCSV(txt); return !p.error && p.rows.length === 70 && close(zOf(p.rows), zOf(rows), 1e-9); });

  /* ---- evidence engine ---- */
  G = 'Evidence — backtest and regression code';
  t(G, 'Newey–West t for a mean: [1..6] with 0 lags → 5.0200, with 1 lag → 4.0988', () => ({ pass: close(E.hacMean([1, 2, 3, 4, 5, 6], 0).t, 3.5 / (Math.sqrt(17.5) / 6), 1e-12) && E.hacMean([1, 2, 3, 4, 5, 6], 0).t.toFixed(4) === '5.0200' && E.hacMean([1, 2, 3, 4, 5, 6], 1).t.toFixed(4) === '4.0988', detail: E.hacMean([1, 2, 3, 4, 5, 6], 1).t }));
  t(G, 'regression recovers an exact line (y = 2 + 3x): slope 3, intercept 2, R² 1', () => { const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], r = E.hacSlope(x, x.map(v => 2 + 3 * v), 3); return close(r.beta, 3, 1e-12) && close(r.alpha, 2, 1e-10) && close(r.r2, 1, 1e-12); });
  t(G, 'regression slope equals cov/var on noisy data', () => { const rnd = lcg(99), x = [], y = []; for (let i = 0; i < 200; i++) { x.push(rnd() * 4 - 2); y.push(0.5 - 0.3 * x[i] + (rnd() - 0.5)); } const mx = E.mean(x), my = E.mean(y); let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) * (v - mx); }); const r = E.hacSlope(x, y, 12); return close(r.beta, sxy / sxx, 1e-12) && r.beta < -0.2 && r.t < -5; });
  const gen = (n, seed, kind) => { const rnd = lcg(seed), rows = []; let x = 0, d = 0; for (let i = 0; i < n; i++) { const e = (rnd() + rnd() + rnd() - 1.5) * 0.06; if (kind === 'revert') x = 0.85 * x + e; else { d = 0.97 * d + e * 0.25; x += d; } rows.push({ d: null, t: Date.UTC(1970, i, 15), gold: 2000 * Math.exp(x), fx: 1, tri: 100 }); } return rows; };
  t(G, 'a strongly mean-reverting synthetic ratio: slope negative, the rule gains', () => { const rows = gen(600, 4, 'revert'), e = E.compute(rows, lastInputs(rows)).evidence; return { pass: e.ok && e.slope.beta < 0 && e.slope.t < -2 && e.tilt.bps > 0, detail: JSON.stringify([e.slope.beta, e.slope.t, e.tilt.bps]) }; });
  t(G, 'the rule acts one period after each reading: shifting the series by one period shifts every result with it', () => { const rows = seriesOf(MK[0]), e = E.compute(rows, lastInputs(rows)).evidence; return e.lag === 1 && e.tilt.n === rows.length - 60 - 1 && e.firstHalf.n + e.secondHalf.n === e.tilt.n; });
  t(G, 'a trending synthetic ratio: slope positive, the rule loses', () => { const rows = gen(600, 8, 'trend'), e = E.compute(rows, lastInputs(rows)).evidence; return { pass: e.ok && e.slope.beta > 0 && e.tilt.bps < 0 && e.trend.bps > 0, detail: JSON.stringify([e.slope.beta, e.tilt.bps, e.trend.bps]) }; });
  t(G, 'outcome buckets partition every month that has a Z-score and a full year after it, starting one month later', () => MK.every(k => { const r = E.compute(seriesOf(k), lastInputs(seriesOf(k))), e = r.evidence; let want = 0; for (let i = 0; i + 13 < r.n; i++) if (r.roll.cnt[i] >= r.N && Number.isFinite(r.roll.z[i])) want++; return e.ok && e.after.reduce((a, b) => a + b.n, 0) === want && e.slope.n === want; }));
  t(G, 'bucket boundaries match the rule: ±0.5 inclusive in the middle, ±1.5 exclusive at the ends', () => E.bucketOf(-1.5) === 1 && E.bucketOf(-1.5001) === 0 && E.bucketOf(-0.5) === 2 && E.bucketOf(0.5) === 2 && E.bucketOf(0.5001) === 3 && E.bucketOf(1.5) === 3 && E.bucketOf(1.5001) === 4 && E.bucketOf(NaN) === -1);
  t(G, 'fewer than seven years of data: no track record is claimed, and nothing throws', () => { const rows = gen(70, 3, 'trend'); let r; return noThrow(() => { r = E.compute(rows, lastInputs(rows)); }) && r.ok && r.evidence.ok === false; });
  t(G, 'changing the tilt changes the track record in proportion while unclamped', () => { const rows = seriesOf(MK[0]), a = E.compute(rows, lastInputs(rows, { tilt: 0.5, floor: 0, ceiling: 100 })).evidence.tilt.bps, b = E.compute(rows, lastInputs(rows, { tilt: 1, floor: 0, ceiling: 100 })).evidence.tilt.bps; return close(b / a, 2, 1e-6); });
  for (const k of MK) {
    const py = resultsOf(k); if (!py) continue;
    const r = E.compute(seriesOf(k), lastInputs(seriesOf(k))), e = r.evidence, name = DATA.markets.find(m => m.key === k).name;
    t(G, name + ': browser backtest equals the Python study — rule ' + py.tilt.active.bps + ' bp a year, t ' + py.tilt.active.t, () => ({ pass: close(e.tilt.bps, py.tilt.active.bps, 0.051) && close(e.tilt.t, py.tilt.active.t, 0.0051) && e.tilt.n === py.tilt.active.n, detail: [e.tilt.bps, e.tilt.t, e.tilt.n].join(' ') }));
    t(G, name + ': browser regression equals the Python study — slope ' + py.predictive['12'].full.beta + ', t ' + py.predictive['12'].full.t, () => ({ pass: close(e.slope.beta, py.predictive['12'].full.beta, 0.000051) && close(e.slope.t, py.predictive['12'].full.t, 0.0051) && e.slope.n === py.predictive['12'].full.n && close(e.slope.r2, py.predictive['12'].full.r2, 0.00051), detail: [e.slope.beta, e.slope.t, e.slope.n, e.slope.r2].join(' ') }));
    t(G, name + ': trend comparison equals the Python study — ' + py.trend_12m.active.bps + ' bp a year, t ' + py.trend_12m.active.t, () => ({ pass: close(e.trend.bps, py.trend_12m.active.bps, 0.051) && close(e.trend.t, py.trend_12m.active.t, 0.0051), detail: [e.trend.bps, e.trend.t].join(' ') }));
    t(G, name + ': "what followed" table equals the Python study in all five ranges', () => ({ pass: e.after.every((b, i) => b.n === py.after[i].n && close(b.median * 100, py.after[i].median_pct, 0.051) && close(b.ahead, py.after[i].share_gold_ahead, 0.00051)), detail: JSON.stringify(e.after.map(b => [b.n, +(b.median * 100).toFixed(1)])) }));
    t(G, name + ': first-half and second-half results equal the Python study — ' + py.tilt.first_half.bps + ' and ' + py.tilt.second_half.bps + ' bp a year', () => ({ pass: close(e.firstHalf.bps, py.tilt.first_half.bps, 0.051) && close(e.firstHalf.t, py.tilt.first_half.t, 0.0051) && close(e.secondHalf.bps, py.tilt.second_half.bps, 0.051) && close(e.secondHalf.t, py.tilt.second_half.t, 0.0051) && e.firstHalf.n === py.tilt.first_half.n && e.secondHalf.n === py.tilt.second_half.n, detail: JSON.stringify([e.firstHalf, e.secondHalf]) }));
    t(G, name + ': decade-by-decade figures equal the Python study', () => ({ pass: e.decades.length === py.by_decade.length && e.decades.every((d, i) => close(d.bps, py.by_decade[i].active_bps, 0.051) && d.from + '–' + d.to === py.by_decade[i].span), detail: JSON.stringify(e.decades.map(d => +d.bps.toFixed(1))) }));
  }

  /* ---- built-in data ---- */
  G = 'Built-in data';
  const built = MK.filter(k => k !== 'CU');
  t(G, 'every built-in market has at least 20 years of monthly observations', () => built.length >= 1 && built.every(k => seriesOf(k).length >= 240));
  t(G, 'dates strictly ascending; every gold, FX and index value finite and positive', () => MK.every(k => seriesOf(k).every((r, i, a) => E.isPos(r.gold) && E.isPos(r.fx) && E.isPos(r.tri) && (i === 0 || r.t > a[i - 1].t))));
  t(G, 'no month is missing from any built-in series', () => built.every(k => seriesOf(k).every((r, i, a) => i === 0 || Math.round((r.t - a[i - 1].t) / 864e5) >= 28 && Math.round((r.t - a[i - 1].t) / 864e5) <= 31)));
  t(G, 'dollar markets use FX = 1 throughout', () => DATA.markets.filter(m => !m.fx).every(m => seriesOf(m.key).every(r => r.fx === 1)));
  t(G, 'every market computes a finite Z, a weight inside [floor, ceiling] and a branch 1–7', () => MK.every(k => { const r = E.compute(seriesOf(k), lastInputs(seriesOf(k))); return r.ok && r.weight.w >= 5 && r.weight.w <= 15 && r.decision.branch >= 1 && r.decision.branch <= 7; }));
  return out;
}
/*</TESTS>*/
