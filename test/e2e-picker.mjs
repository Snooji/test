// The mover picker (lobby + Locker): the custom mover is pinned first, visible with a thumbnail, selectable, editable from the lobby,
// tiles are 44px+ targets, locked movers fold away, no horizontal scroll. node test/e2e-picker.mjs [base] [outDir]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) errors.push(what); console.log(ok ? 'ok  ' : 'FAIL', what); };
for (const [tag, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const p = await (await browser.newContext({ viewport, reducedMotion: 'reduce' })).newPage();
  p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(500);
  await p.click('#btn-clockin'); await p.fill('#gate-name', 'Pick' + tag); await p.fill('#gate-email', `qa-pick-${tag}-${Date.now()}@example.com`); await p.click('#gate-submit');
  await p.waitForSelector('#home:not(.hidden)');
  // Locker
  await p.evaluate(() => document.querySelector('#btn-locker').click()); await p.waitForSelector('#locker-chars .mv-custom');
  check(await p.evaluate(() => document.querySelector('#locker-chars .mv-pick').firstElementChild.classList.contains('mv-custom')), `${tag}: Locker pins the custom mover first`);
  check(await p.evaluate(() => !!document.querySelector('#locker-chars [data-char="custom"] img, #locker-chars [data-char="custom"] svg')), `${tag}: Locker custom card has a thumbnail`);
  check(await p.evaluate(() => /Custom mover/.test(document.querySelector('#locker-chars .mv-custom').textContent) && !!document.querySelector('#locker-chars [data-edit]')), `${tag}: Locker custom card is labelled and has Edit`);
  check(await p.evaluate(() => [...document.querySelectorAll('#locker-chars button')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44)), `${tag}: Locker targets are 44px+`);
  check(await p.evaluate(() => document.querySelectorAll('#locker-chars .lk-char b').length > 4), `${tag}: tiles are portrait + name`);
  await p.screenshot({ path: `${out}/picker-locker-${tag}.png` });
  await p.click('#locker-chars [data-edit]'); await p.waitForSelector('#cb #cb-canvas');
  check(await p.evaluate(() => localStorage.getItem('sm_char')) === 'custom', `${tag}: Edit selects the custom mover and opens the editor`);
  await p.click('[data-act="close"]'); await wait(200);
  check(await p.evaluate(() => document.querySelector('#locker-chars [data-char="custom"]').getAttribute('aria-pressed')) === 'true', `${tag}: custom shows as selected`);
  // a locked mover: detail strip shows the unlock hint
  await p.click('#locker-chars [data-more]');
  await p.click('#locker-chars .lk-char.locked >> nth=0');
  check(await p.evaluate(() => /🔒/.test(document.querySelector('#locker-chars .mv-detail').textContent)), `${tag}: a locked mover shows its unlock hint in the detail strip`);
  await p.screenshot({ path: `${out}/picker-locker-locked-${tag}.png` });
  await p.evaluate(() => document.querySelector('#sheet-close').click());
  // lobby (solo)
  await p.evaluate(() => document.querySelector('#btn-jobs').click()); await p.click('[data-job="standard"][data-how="solo"]');
  await p.waitForFunction(() => window.__sm.snap?.phase === 'lobby'); await wait(500);
  await p.click('#lb-tab-mover');
  check(await p.evaluate(() => document.querySelector('#chars .mv-pick').firstElementChild.classList.contains('mv-custom')), `${tag}: lobby pins the custom mover first`);
  check(await p.evaluate(() => !!document.querySelector('#chars [data-char="custom"] img, #chars [data-char="custom"] svg') && !!document.querySelector('#chars [data-edit]')), `${tag}: lobby custom card has thumbnail + Edit`);
  check(await p.evaluate(() => window.__sm.snap.players.find(x => x.id === window.__sm.myId).char) === 'custom', `${tag}: the room has me as the custom mover (picked in the Locker)`);
  await p.click('#chars .char:not(.locked):not(.on):not([data-char="custom"]):not(:disabled) >> nth=0'); await wait(400);
  const other = await p.evaluate(() => window.__sm.snap.players.find(x => x.id === window.__sm.myId).char);
  check(other !== 'custom', `${tag}: picking another mover in the lobby works (${other})`);
  await p.click('#chars [data-char="custom"]'); await wait(400);
  check(await p.evaluate(() => window.__sm.snap.players.find(x => x.id === window.__sm.myId).char) === 'custom', `${tag}: tapping the custom card selects it`);
  await p.screenshot({ path: `${out}/picker-lobby-${tag}.png` });
  await p.click('#chars [data-edit]'); await p.waitForSelector('#cb #cb-canvas');
  await p.click('[data-tab="hat"]'); await p.click('[data-k="hat.antenna"]'); await p.click('[data-act="close"]'); await wait(500);
  check(await p.evaluate(() => { const me = window.__sm.snap.players.find(x => x.id === window.__sm.myId); return me.char === 'custom' && JSON.stringify(me.custom || null).includes('antenna'); }), `${tag}: closing the editor re-sends the loadout to the room`);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no horizontal scroll`);
  await p.close();
}
await browser.close();
if (errors.length) { console.error('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
console.log('\npicker e2e passed');
