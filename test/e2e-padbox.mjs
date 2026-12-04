// Settings → Controller: "No controller" + Connect now → scanning → connected (with a live readout) once a button is pressed.
// node test/e2e-padbox.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const wait = (ms) => new Promise(r => setTimeout(r, ms)), errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => {
  window.__pad = null;
  navigator.getGamepads = () => [window.__pad, window.__pad2 || null, null, null];
  window.__plug = () => { window.__pad = { index: 0, id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; };
});
const p = await ctx.newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(600);
await p.click('#btn-settings'); await wait(500);
const box = () => p.evaluate(() => document.querySelector('[data-padbox]')?.innerText.replace(/\s+/g, ' ').trim());
let t = await box(); console.log('1:', t);
if (!/No controller connected/i.test(t) || !/Connect now/i.test(t)) errors.push('expected the no-controller state with a Connect now button');
await p.click('[data-padbox] [data-padconnect]'); await wait(300);
t = await box(); console.log('2:', t);
if (!/Looking for a controller/.test(t)) errors.push('expected the scanning state');
await p.evaluate(() => window.__plug()); await wait(500);
t = await box(); console.log('3:', t);
if (!/Controller connected/.test(t) || !/DualSense/.test(t)) errors.push('expected the connected state');
await p.evaluate(() => { window.__pad.buttons[3].pressed = true; window.__pad.axes[0] = 0.8; }); await wait(400);
t = await box(); console.log('4:', t);
if (!/Pressed: Triangle/.test(t)) errors.push("expected the live readout to show Triangle pressed");
// a second controller: both listed, each can be added to couch co-op
await p.evaluate(() => { window.__pad.buttons[3].pressed = false; window.__pad.axes[0] = 0; window.__pad2 = { index: 1, id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; }); await wait(500);
t = await box(); console.log('5:', t);
if (!/2 controllers connected/.test(t) || !/Xbox/.test(t) || !/DualSense/.test(t)) errors.push('expected both controllers listed');
if ((await p.$$('[data-padbox] [data-padjoin]')).length !== 2) errors.push('expected an Add to couch co-op button per controller');
await p.click('[data-padbox] [data-padjoin="1"]'); await wait(400);
await p.click('[data-padbox] [data-padjoin="0"]'); await wait(400);
t = await box(); console.log('6:', t);
if (!/Player 1/.test(t) || !/Player 2/.test(t) || !/Start couch co-op/i.test(t)) errors.push('expected Player 1 + Player 2 and a Start couch co-op button');
await p.click('[data-padbox] [data-padleave="1"]'); await wait(400);
t = await box(); console.log('7:', t);
if (/Player 2/.test(t)) errors.push('expected pad 1 to be removed');
await p.screenshot({ path: `${out}/padbox.png` });
await browser.close();
if (errors.length) { console.log('ERRORS', errors); process.exit(1); }
console.log('PADBOX E2E PASS');
