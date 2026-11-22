// Node harness: extracts the ENGINE, DATA and TESTS blocks from the shipped index.html and runs the embedded self-tests.
import fs from 'node:fs';
// Usage: node tests/test-engine.mjs index.html
const file = process.argv[2] || 'index.html';
const html = fs.readFileSync(file, 'utf8');
const block = n => { const m = new RegExp('/\\*<' + n + '>\\*/([\\s\\S]*?)/\\*</' + n + '>\\*/').exec(html); if (!m) throw new Error('block ' + n + ' not found'); return m[1]; };
const mod = new Function('"use strict";' + block('ENGINE') + block('DATA') + block('TESTS') + '; return { Engine, DATA, MARKETS, MARKET_ORDER, seriesFor, resultsFor, runSelfTests };')();
const results = mod.runSelfTests(mod.Engine, mod.DATA, mod.MARKET_ORDER, mod.seriesFor, mod.resultsFor);
let grp = '';
for (const r of results) { if (r.group !== grp) { grp = r.group; console.log('\n' + grp); } console.log('  ' + (r.pass ? 'PASS' : 'FAIL') + '  ' + r.name + (r.detail && !r.pass ? '  — ' + r.detail : '')); }
const failed = results.filter(r => !r.pass).length;
console.log('\n' + (results.length - failed) + ' / ' + results.length + ' passed');
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(results));
process.exit(failed ? 1 : 0);
