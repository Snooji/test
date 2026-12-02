// Couch co-op in a browser: fake controllers (the Gamepad API is stubbed), Start joins, scan finds them, the screen splits
// for 2, 3 and 4 players, each controller moves its own mover. node test/e2e-couch.mjs [base] [outDir]  (server with DEBUG_HOOKS=1)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => { // a controller rack the test drives
  window.__pads = [];
  const mk = (i) => ({ index: i, id: `Test Pad ${i} (STANDARD GAMEPAD Vendor: 045e Product: 0b13)`, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) });
  window.__plug = (n) => { for (let i = 0; i < n; i++) if (!window.__pads[i]) window.__pads[i] = mk(i); };
  window.__press = async (i, b, ms = 120) => { window.__pads[i].buttons[b].pressed = true; await new Promise(r => setTimeout(r, ms)); window.__pads[i].buttons[b].pressed = false; await new Promise(r => setTimeout(r, 60)); };
  navigator.getGamepads = () => { const l = [null, null, null, null]; window.__pads.forEach((p, i) => { l[i] = p; }); return l; };
});
const p = await ctx.newPage();
p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept());
p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(600);
await p.click('#btn-clockin'); await p.fill('#gate-name', 'Couchy'); await p.fill('#gate-email', `qa-couch-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');

// 1. the page, with nothing plugged in
await p.click('#btn-couch'); await wait(300);
if (!(await p.isDisabled('#couch-play'))) errors.push('can\'t start a couch crew with no controllers');
await p.click('#couch-scan'); await wait(500);
if (!/No controllers found/i.test(await p.textContent('#couch-found'))) errors.push('scan says when nothing is found: ' + await p.textContent('#couch-found'));
// 2. plug in four; scan lists them; Start joins; a listed one joins by button
await p.evaluate(() => window.__plug(4));
await p.click('#couch-scan'); await wait(500);
if (!/Found 4 controllers/.test(await p.textContent('#couch-found'))) errors.push('scan finds four: ' + await p.textContent('#couch-found'));
if ((await p.locator('#couch-list [data-join]').count()) !== 4) errors.push('every found controller can be joined from the list');
await p.evaluate(() => window.__press(2, 9)); await wait(150);
await p.evaluate(() => window.__press(0, 9)); await wait(150);
let slots = await p.evaluate(() => window.__sm.couch.pads); log('after Start on pad 2 then pad 0:', slots);
if (JSON.stringify(slots) !== '[2,0]') errors.push('Start joins in press order: ' + JSON.stringify(slots));
await p.click('#couch-list [data-join="1"]'); await p.evaluate(() => window.__press(3, 9)); await wait(200);
slots = await p.evaluate(() => window.__sm.couch.pads);
if (slots.length !== 4) errors.push('four players on the couch: ' + JSON.stringify(slots));
if (await p.isDisabled('#couch-play')) errors.push('start is enabled with four');
await p.screenshot({ path: `${out}/couch-sheet.png` });
await p.fill('.couch-name[data-slot="1"]', 'Zed'); // couch players pick their own names
// pad 3 leaves, then comes back (so the order is 2,0,1,3), then three play
await p.click('[data-leave="3"]'); await wait(100);
// 3. three players
await p.click('#couch-play');
await p.waitForFunction(() => window.__sm.snap?.phase === 'lobby' && window.__sm.couchRun?.slots.filter(s => s.id).length === 2, null, { timeout: 15000 }).catch(() => errors.push('lobby with three couch players'));
await p.waitForFunction(() => window.__sm.snap.players.filter(x => !x.bot).length === 3, null, { timeout: 8000 }).catch(() => {});
const humans = await p.evaluate(() => window.__sm.snap.players.filter(x => !x.bot).map(x => x.name));
log('lobby humans:', humans);
if (!humans.includes('Zed')) errors.push('a couch player\'s chosen name shows up: ' + humans);
await p.waitForSelector('[data-rename]', { timeout: 5000 }).catch(() => errors.push('lobby has a Name button for couch players'));
if (humans.length !== 3) errors.push('three movers in the crew: ' + humans);
await p.screenshot({ path: `${out}/couch-lobby.png` });
await p.evaluate(() => window.__sm.send('addBot'));
await p.waitForFunction(() => window.__sm.snap.players.some(x => x.bot));
// controller 2 (player 1) presses Start in the lobby → the move starts
await p.evaluate(() => window.__press(2, 9));
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 15000 }).catch(() => errors.push('Start on player 1\'s controller starts the move'));
await wait(1500);
const panes = await p.evaluate(() => window.__sm.scene.panes?.length); if (panes !== 3) errors.push('three panes: ' + panes);
const cells = await p.locator('#couch-hud .cp').count(); if (cells !== 4) errors.push('the 2x2 grid has a join hint in the spare quarter: ' + cells);
// each controller moves its own mover
const pos = () => p.evaluate(() => Object.fromEntries(window.__sm.snap.players.filter(x => !x.bot).map(x => [x.name, [x.x, x.z]])));
const before = await pos();
await p.evaluate(() => { window.__pads[0].axes[0] = 1; window.__pads[1].axes[1] = -1; }); await wait(1200);
await p.evaluate(() => { window.__pads[0].axes[0] = 0; window.__pads[1].axes[1] = 0; });
const after = await pos(); log('moved:', JSON.stringify(before), '→', JSON.stringify(after));
const d = (n) => Math.hypot(after[n][0] - before[n][0], after[n][1] - before[n][1]);
if (d('Zed') < 0.8 && d('Couchy 3') < 0.8) errors.push('the extra controllers move their movers');
if (d('Couchy') > 0.3) errors.push('player 1 stays put when only pads 0 and 1 move');
await p.screenshot({ path: `${out}/couch-three.png` });
// 4. Start pauses; a later press resumes; then leave
await p.evaluate(() => window.__press(0, 9)); await wait(300);
if (await p.evaluate(() => document.querySelector('#game-menu').classList.contains('hidden'))) errors.push('Start on a controller pauses');
await p.click('#gm-resume').catch(() => {}); await wait(200);
await p.evaluate(() => { document.querySelector('#hud-menu').click(); }); await wait(200);
await p.click('#gm-quit').catch(() => {}); await p.click('#gm-quit-yes').catch(() => {});
await p.waitForSelector('#home:not(.hidden)', { timeout: 8000 }).catch(() => errors.push('back at the menu'));
if (await p.evaluate(() => window.__sm.scene.panes)) errors.push('the screen is whole again after leaving');
// 5. four players
await p.click('#btn-couch'); await wait(200);
if ((await p.evaluate(() => window.__sm.couch.pads.length)) < 2) await p.evaluate(() => window.__press(3, 9));
await p.evaluate(() => window.__press(3, 9)); await wait(150);
const n4 = await p.evaluate(() => window.__sm.couch.pads.length); log('couch size', n4);
await p.click('#couch-play');
await p.waitForFunction((n) => window.__sm.snap?.phase === 'lobby' && window.__sm.couchRun?.slots.filter(s => s.id).length === n - 1, n4, { timeout: 15000 }).catch(() => errors.push('lobby with the whole couch'));
await p.evaluate(() => { window.__sm.send('addBot'); });
await p.evaluate(() => window.__press(window.__sm.couch.pads[0], 9));
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 15000 }).catch(() => errors.push('four-player round starts'));
await wait(1500);
log('panes:', await p.evaluate(() => window.__sm.scene.panes?.length));
await p.screenshot({ path: `${out}/couch-four.png` });
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'COUCH E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
