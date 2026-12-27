// Library clip through the game's pipeline (left) vs. played natively (right): contact sheet frames.
// node scripts/natshot.mjs <fighter> <outPrefix> "clip:mirror:game:gf:t:view:yaw" ...
import { chromium } from 'playwright';
const [, , id, out, ...specs] = process.argv;
const base = process.env.BASE_URL ?? 'http://localhost:5175';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => m.type() === 'error' && console.log(m.text()));
await page.goto(`${base}/?lab=native&id=${id}`);
await page.waitForFunction(() => window.__nat, null, { timeout: 240000 });
let n = 0;
for (const s of specs) {
  const [clip, m, game, gf, t, view, yaw] = s.split(':');
  await page.evaluate(async (a) => { await window.__nat.load(a.clip); window.__nat.shot(+a.t, a.m === '1', a.game || undefined, +a.gf, a.view || 'body', +(a.yaw || 0)); }, { clip, m, game, gf, t, view, yaw });
  await page.screenshot({ path: `${out}_${n++}.png`, timeout: 120000 });
}
await browser.close();
