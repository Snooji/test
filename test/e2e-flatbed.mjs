// A bed on the furniture dolly, long-ways then sideways (server with DEBUG_HOOKS=1): node test/e2e-flatbed.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; const wait = (ms) => new Promise(r => setTimeout(r, ms)); const log = (...a) => console.log(...a);
const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.click('#btn-clockin').catch(() => {}); await p.fill('#gate-name', 'Flatbed'); await p.fill('#gate-email', `qa-flatbed-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');
const snap = () => p.evaluate(() => window.__sm.snap);
const tap = async () => { await p.keyboard.press('e'); await wait(350); };
const tp = (x, z) => p.evaluate(([x, z]) => window.__sm.send('debug_tp', { x, z }), [x, z]);
await p.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); }); await p.click('[data-job="standard"][data-how="solo"]');
await p.waitForFunction(() => window.__sm.snap?.players?.length >= 1);
await p.click('#btn-start');
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 8000 });
const id = await p.evaluate(() => window.__sm.myId);
let s = await snap();
const fd = s.items.find(i => i.type === 'flatdolly'), bed = s.items.find(i => i.type === 'bed' && i.state === 'floor');
if (!fd || !bed) { errors.push(`no ${fd ? 'bed' : 'furniture dolly'} in this house`); }
else {
  await tp(fd.x + 0.05, fd.z + 0.05); await wait(300); await tap();
  await p.waitForFunction((id) => window.__sm.snap.players.find(x => x.id === id)?.flatDolly, id, { timeout: 4000 }).catch(() => errors.push('could not take the furniture dolly'));
  await tp(bed.x + 0.6, bed.z); await wait(300); await tap();
  await p.waitForFunction((bid) => window.__sm.snap.items.find(i => i.type === 'flatdolly')?.piece === bid, bed.id, { timeout: 4000 }).catch(() => errors.push('the bed did not go on the dolly'));
  await tp(4, 7); await wait(300);
  await p.keyboard.down('d'); await wait(300); await p.keyboard.up('d'); await wait(900); // push it a step: it lines up with the push
  await p.screenshot({ path: `${out}/d05-bed-longways.png` });
  await p.keyboard.press('r'); await wait(800);
  s = await snap();
  log('rot after R:', s.items.find(i => i.type === 'flatdolly').rot, '| hint:', (await p.textContent('#prompt').catch(() => '')).trim().slice(0, 90));
  if (s.items.find(i => i.type === 'flatdolly').rot !== 1) errors.push('R did not turn the bed sideways');
  await p.screenshot({ path: `${out}/d06-bed-sideways.png` });
  await p.keyboard.press('r'); await wait(500);
  s = await snap();
  if (s.items.find(i => i.type === 'flatdolly').rot !== 0) errors.push('R did not turn the bed back long-ways');
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'FLATBED E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
