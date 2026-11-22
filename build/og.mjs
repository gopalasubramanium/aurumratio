// Renders the social-preview image (og-image.png, 1200x630) from the study output. Run: node build/og.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
let chromium; try { ({ chromium } = await import('playwright')); } catch (e) { ({ chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright')); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const us = JSON.parse(fs.readFileSync(path.join(root, 'data/results/us_longrun.json'), 'utf8'));
const mx = Math.max(...us.by_decade.map(d => Math.abs(d.active_bps)));
const bars = us.by_decade.map(d => `<div class="r"><span>${d.span}</span><div class="b"><i class="${d.active_bps < 0 ? 'n' : 'p'}" style="width:${(Math.abs(d.active_bps) / mx * 100).toFixed(1)}%"></i></div><em>${d.active_bps > 0 ? '+' : '−'}${Math.abs(d.active_bps).toFixed(0)} bp</em></div>`).join('');
const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:#0e1f36;color:#eef2f7;font-family:Georgia,"Times New Roman",serif;padding:56px 64px;display:grid;grid-template-columns:1.05fr 1fr;gap:56px}
h1{font-size:30px;font-weight:600;letter-spacing:-.01em}h1 b{color:#c9a03f;font-weight:600}
h2{font-size:56px;line-height:1.08;font-weight:600;margin-top:38px;letter-spacing:-.015em}
p{font:400 24px/1.4 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#b9c5d6;margin-top:26px}
.u{font:400 21px system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#8d9cb2;position:absolute;left:64px;bottom:52px}
.c{background:#15294a;border:1px solid #2a3f63;border-radius:18px;padding:30px 30px 26px;align-self:center;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
.c h3{font-size:21px;font-weight:600;color:#dbe3ee;line-height:1.3}.c small{display:block;font-size:17px;color:#8d9cb2;margin:6px 0 20px}
.r{display:grid;grid-template-columns:108px 1fr 86px;gap:12px;align-items:center;font-size:19px;color:#b9c5d6;margin-top:13px}.r em{font-style:normal;text-align:right;font-family:ui-monospace,Menlo,Consolas,monospace;color:#eef2f7}
.b{height:22px;display:flex;justify-content:flex-end}.b i{display:block;height:100%;border-radius:3px}.b i.n{background:#e0707c}.b i.p{background:#4cc79a}
</style><div><h1>Aurum<b>Ratio</b></h1><h2>The gold-to-equity ratio, tested.</h2><p>Buying gold when the ratio is low and trimming when it is high trailed a constant holding by ${(Math.abs(us.tilt.active.bps) / 100).toFixed(2)}% a year, most of it before ${+us.split.slice(0, 4) + (+us.split.slice(5, 7) >= 7 ? 1 : 0)}. US data, ${us.by_decade[0].span.slice(0, 4)}–${us.sample[1].slice(0, 4)}.</p><div class="u">gold.eksaar.com</div></div>
<div class="c"><h3>The rule against holding a constant 10% in gold</h3><small>basis points a year, by decade</small>${bars}</div>`;
const b = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined, args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 } }); await p.setContent(html); await p.screenshot({ path: path.join(root, 'og-image.png') }); await b.close();
console.log('og-image.png written');
