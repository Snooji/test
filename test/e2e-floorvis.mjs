// Multi-floor visibility + Zero-G e2e (server with DEBUG_HOOKS=1): node test/e2e-floorvis.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; const wait = (ms) => new Promise(r => setTimeout(r, ms));
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on('pageerror', e => errors.push(e.message));
await page.goto(base); await page.click('#btn-clockin').catch(() => {}); await page.fill('#gate-name', 'Ada'); await page.fill('#gate-email', 'qa-ada@example.com'); await page.click('#gate-submit');
await page.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); });
await page.click('[data-job="standard"][data-how="solo"]');
await page.waitForFunction(() => window.__sm.snap?.players?.filter(p => p.bot).length === 3);
await page.evaluate(() => window.__sm.send('floors', { floors: 2 }));
await page.waitForFunction(() => window.__sm.snap?.level?.floors === 2);
await page.evaluate(() => window.__sm.send('twist', { twist: 'zerog' }));
await wait(300);
await page.click('#btn-start');
await page.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 10000 });
await wait(1500);
// count visible/hidden floor items per floor
const stats = () => page.evaluate(() => {
  const sc = window.__sm.scene, s = window.__sm.snap, o = { vis: {}, hid: {} };
  for (const it of s.items) { const v = sc.items.get(it.id); if (!v || it.state === 'loaded') continue; const b = v.obj.visible ? o.vis : o.hid, k = `fl${it.fl ?? 0}:${it.state}`; b[k] = (b[k] || 0) + 1; }
  return o;
});
const tp = (x, z) => page.evaluate(([x, z]) => window.__sm.send('debug_tp', { x, z }), [x, z]);
const L = await page.evaluate(() => { const l = window.__sm.scene.level; return { h: l.house }; });
const cx = (L.h.x0 + L.h.x1) / 2, cz = (L.h.z0 + L.h.z1) / 2;
await page.waitForFunction(() => window.__sm.snap?.zeroG, null, { timeout: 40000 });
await tp(cx, cz); await wait(1200);
console.log('ground floor', JSON.stringify(await stats()));
await page.screenshot({ path: `${out}/fv1-ground.png` });
await tp(cx, cz + 40); await wait(1500);
console.log('upper floor', JSON.stringify(await stats()));
await page.screenshot({ path: `${out}/fv2-upper.png` });
console.log('errors', errors);
await browser.close();
