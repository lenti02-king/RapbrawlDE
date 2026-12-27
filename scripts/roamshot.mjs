// Free-roam arena shots: the fight axis turned to several angles.  node scripts/roamshot.mjs out-prefix arena[,arena] ["0,90,180,270"] [quality] [WxH]
import { chromium } from 'playwright';
const [, , prefix = 'artifacts/roam/x', arenas = 'halle', angles = '0,90,180,270', q = 'high', size = '1280x720'] = process.argv;
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const [width, height] = size.split('x').map(Number);
const F = process.env.F ?? 'jazeek,karat';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const arena of arenas.split(',')) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  page.on('console', (m) => /error|warn/i.test(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && console.log(m.text().slice(0, 300)));
  await page.goto(`${base}/?quick=${F}&mode=training&roam=1&q=${q}&arena=${arena}${process.env.EXTRA ?? ''}`);
  await page.waitForFunction(() => window.__rb?.runner?.state.phase === 'fight', null, { timeout: 600000 });
  await page.waitForTimeout(3000);
  await page.evaluate((hud) => {
    window.__rb.debugHold = true;
    if (!hud) document.querySelectorAll('#ui > *, .hud').forEach((e) => e.style?.setProperty('visibility', 'hidden'));
  }, !!process.env.HUD);
  for (const a of angles.split(',').map(Number)) {
    await page.evaluate(([a, js]) => {
      const s = window.__rb.runner.state;
      s.ang = Math.round((((a + 180) % 360) - 180) * 65536 / 360);
      if (js) (0, eval)(js);
      // two long steps: camera and poses settle without rendering 90 software frames
      for (let i = 0; i < 2; i++) window.__rb.view.render(s, 0.4, 0, 0.5);
    }, [a, process.env.PRE ?? '']);
    await page.screenshot({ path: `${prefix}_${arena}_${a}.png`, timeout: 600000 });
    console.log('shot', arena, a);
  }
  await page.close();
}
await browser.close();
