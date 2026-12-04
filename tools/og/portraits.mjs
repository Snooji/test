// Renders the roster portraits into client/public/chars/<id>.png from client/portraits.html
// (dev server running: npx vite client --port 5199 --strictPort): node tools/og/portraits.mjs
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://localhost:5199/portraits.html');
await p.waitForFunction(() => window.__portraits, null, { timeout: 60000 });
for (const [id, url] of Object.entries(await p.evaluate(() => window.__portraits))) {
  writeFileSync(`client/public/chars/${id}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log('wrote', id);
}
await browser.close();
