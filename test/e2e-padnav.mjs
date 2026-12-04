// A DualSense (raw, non-standard layout) drives the menus: d-pad moves the highlight, Cross selects, Circle goes back.
// node test/e2e-padnav.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const wait = (ms) => new Promise(r => setTimeout(r, ms)), errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => {
  const pad = { index: 0, id: 'DualSense Wireless Controller (Vendor: 054c Product: 0ce6)', connected: true, mapping: '', axes: Array(10).fill(0).map((_, i) => (i === 9 ? 1.2857 : 0)), buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
  window.__ds = pad;
  window.__tap = async (b, ms = 90) => { pad.buttons[b].pressed = true; await new Promise(r => setTimeout(r, ms)); pad.buttons[b].pressed = false; await new Promise(r => setTimeout(r, 60)); };
  window.__hat = async (v, ms = 90) => { pad.axes[9] = v; await new Promise(r => setTimeout(r, ms)); pad.axes[9] = 1.2857; await new Promise(r => setTimeout(r, 60)); };
  navigator.getGamepads = () => [pad, null, null, null];
});
const p = await ctx.newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(800);
const focus = () => p.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.id || a.textContent.trim().slice(0, 24)) : null; });
await p.evaluate(() => window.__tap(1)); await wait(300);        // first press wakes the controller (and focuses something)
const f0 = await focus(); console.log('after first press:', f0);
await p.evaluate(() => window.__hat(0.1429)); await wait(150);    // d-pad down
const f1 = await focus(); console.log('after d-pad down:', f1);
if (!f1 || f1 === f0) errors.push('d-pad down did not move the highlight');
await p.evaluate(() => window.__hat(-1)); await wait(150);        // up again
const f2 = await focus(); console.log('after d-pad up:', f2);
if (f2 !== f0) errors.push('d-pad up did not come back');
const padnav = await p.evaluate(() => document.documentElement.classList.contains('padnav'));
if (!padnav) errors.push('highlight class missing');
await p.screenshot({ path: `${out}/padnav-home.png` });
// Cross presses the highlighted button
await p.evaluate(() => { window.__clicked = null; addEventListener('click', (e) => { window.__clicked = e.target.closest('button,a')?.id || e.target.textContent.trim().slice(0, 20); }, true); });
await p.evaluate(() => window.__tap(1)); await wait(300);        // raw index 1 = Cross → A
const clicked = await p.evaluate(() => window.__clicked); console.log('Cross clicked:', clicked);
if (!clicked) errors.push('Cross did not click the highlighted button');
// the raw hat also moves the stick-free character input: in standard terms left stick axes 0/1 are read as move
const moved = await p.evaluate(() => { window.__ds.axes[0] = 0.9; return new Promise(r => setTimeout(() => { const s = window.__sm.scene; r(!!window.__sm); window.__ds.axes[0] = 0; }, 120)); });
await browser.close();
if (errors.length) { console.log('ERRORS', errors); process.exit(1); }
console.log('PADNAV E2E PASS');
