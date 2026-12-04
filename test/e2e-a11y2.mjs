// Accessibility 2: remappable controller buttons, colour assist, text size, reduced motion, persistence, at desktop + phone.
// DEBUG_HOOKS=1 PORT=<port> node server/index.js, then: node test/e2e-a11y2.mjs [base] [outDir]
import { chromium, devices } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const wait = (ms) => new Promise(r => setTimeout(r, ms)), errors = [];
const check = (c, m) => { if (!c) { errors.push(m); console.log('FAIL', m); } else console.log('ok  ', m); };

for (const [dev, ctxOpts] of [['desk', { viewport: { width: 1280, height: 800 } }], ['phone', { ...devices['iPhone 13'] }]]) {
  const ctx = await browser.newContext(ctxOpts);
  await ctx.addInitScript(() => {
    const pad = { index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.__pad = pad;
    window.__tap = async (b, ms = 90) => { pad.buttons[b].pressed = true; await new Promise(r => setTimeout(r, ms)); pad.buttons[b].pressed = false; await new Promise(r => setTimeout(r, 120)); };
    navigator.getGamepads = () => [pad, null, null, null];
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(dev + ' pageerror ' + e.message));
  await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(1000);
  await p.evaluate(() => window.__tap(1)); await wait(300); // wake the controller
  await p.click('#btn-clockin'); await p.fill('#gate-name', 'Ally'); await p.fill('#gate-email', `qa-a11y2-${dev}-${Date.now()}@example.com`); await p.click('#gate-submit'); await wait(1500);
  const labelFit = () => p.evaluate(() => { const l = document.querySelector('.ship-label'); return { sh: l.scrollHeight, ch: l.clientHeight, pageScroll: document.documentElement.scrollHeight > innerHeight + 1 }; });
  const base0 = await labelFit(); console.log(dev, 'home fit at Normal', JSON.stringify(base0));
  await p.evaluate(() => document.querySelector('#btn-settings').click()); await wait(500);

  // ---- controller buttons ----
  const note = () => p.evaluate(() => document.querySelector('#gm-padnote').textContent);
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('sm_padmap') || 'null'));
  const rowBtn = (id) => p.locator(`#settings-keys [data-pact="${id}"]`);
  await rowBtn('rotate').scrollIntoViewIfNeeded();
  await rowBtn('rotate').click(); await wait(200);
  check((await rowBtn('rotate').textContent()).includes('Press a button'), dev + ': capture prompt shown');
  await p.evaluate(() => window.__tap(6)); await wait(200);
  check((await note()).includes('LT') && (await stored()) === null, dev + ': first press only proposes LT: ' + await note());
  await p.evaluate(() => window.__tap(6)); await wait(400);
  check((await stored())?.rotate === 6, dev + ': second press confirms, rotate = LT');
  // A / B still drive the menus after capture: focus a button and press A
  await p.evaluate(() => { window.__clicked = null; addEventListener('click', (e) => { window.__clicked = e.target.id || e.target.textContent.trim().slice(0, 20); }, true); document.querySelector('#gm-pad-reset').focus(); });
  await p.evaluate(() => window.__tap(0)); await wait(300);
  check(await p.evaluate(() => window.__clicked) === 'gm-pad-reset' && (await stored()) === null, dev + ': A still selects in menus (pressed Reset) and reset clears storage');
  // swap: give "help" the A button
  await rowBtn('help').click(); await wait(150);
  await p.evaluate(() => window.__tap(0)); await wait(150); await p.evaluate(() => window.__tap(0)); await wait(400);
  const m = await stored(); check(m?.help === 0 && m?.action === 3, dev + ': swap help <-> action ' + JSON.stringify(m));
  await p.evaluate(() => document.querySelector('#gm-pad-reset').click()); await wait(200);

  // ---- colour assist, text size, reduced motion ----
  await p.selectOption('#sheet select[data-pref="cb"]', 'rg');
  check(await p.evaluate(() => document.documentElement.dataset.cb) === 'rg', dev + ': colour assist sets data-cb');
  const accent = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent2').trim());
  check(accent === '#56b4e9', dev + ': safe palette applied (' + accent + ')');
  await p.click('#sheet [data-set="text"] [data-v="xl"]'); await wait(300);
  check(await p.evaluate(() => document.documentElement.dataset.text) === 'xl', dev + ': text size xl');
  await p.click('#sheet [data-set="motion"] [data-v="on"]'); await wait(200);
  check(await p.evaluate(() => document.documentElement.classList.contains('calm')), dev + ': reduced motion adds .calm');
  await p.evaluate(() => document.querySelector('#sheet .sheet-paper').scrollTo?.(0, 0));
  await p.screenshot({ path: `${out}/a11y2-${dev}-settings-xl.png` });
  await p.evaluate(() => document.querySelector('#sheet-close').click()); await wait(300);
  await p.screenshot({ path: `${out}/a11y2-${dev}-home-xl.png` });
  const fit = await p.evaluate(() => { const l = document.querySelector('.ship-label'); const r = l.getBoundingClientRect(); return { sh: l.scrollHeight, ch: l.clientHeight, bottom: r.bottom, vh: innerHeight, pageScroll: document.documentElement.scrollHeight > innerHeight + 1 }; });
  console.log(dev, 'home fit', JSON.stringify(fit));
  check(fit.sh <= Math.max(fit.ch, base0.sh) + 2 && !fit.pageScroll, dev + ': home menu is no taller than at Normal text size and the page does not scroll');

  // ---- persistence before first paint ----
  await p.reload();
  const early = await p.evaluate(() => [document.documentElement.dataset.cb, document.documentElement.dataset.text, document.documentElement.classList.contains('calm')]);
  check(early.join() === 'rg,xl,true', dev + ': settings applied on reload ' + early.join());

  // ---- in a round ----
  await p.waitForFunction(() => window.__sm); await wait(800);
  await p.evaluate(() => document.querySelector('#btn-jobs').click()); await wait(300);
  await p.click('[data-job="standard"][data-how="solo"]'); await p.waitForFunction(() => window.__sm.snap?.players?.filter(x => x.bot).length === 3); await wait(600);
  await p.screenshot({ path: `${out}/a11y2-${dev}-lobby-xl.png` });
  await p.click('#btn-start'); await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 9000 }); await wait(1500);
  await p.screenshot({ path: `${out}/a11y2-${dev}-hud-xl.png` });
  await p.click('#hud-menu'); await wait(400);
  check(await p.evaluate(() => document.querySelector('#game-menu [data-set="motion"] [aria-pressed="true"]')?.dataset.v) === 'on', dev + ': game menu shows reduced motion on');
  check(await p.evaluate(() => document.querySelector('#game-menu select[data-pref="cb"]').value) === 'rg', dev + ': game menu shows colour assist');
  await p.screenshot({ path: `${out}/a11y2-${dev}-gamemenu-xl.png` });
  const gm = await p.evaluate(() => { const g = document.querySelector('.gm-sheet'); const r = g.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight, left: r.left, right: r.right, vw: innerWidth }; });
  check(gm.top >= -1 && gm.bottom <= gm.vh + 1 && gm.right <= gm.vw + 1, dev + ': game menu inside the screen ' + JSON.stringify(gm));
  const calmScene = await p.evaluate(() => window.__sm.scene?.calm);
  check(calmScene === true, dev + ': scene is in calm mode (no shake / bursts)');
  await p.click('.gm-tabs [data-pane="keys"]'); await wait(300);
  check(await p.evaluate(() => document.querySelectorAll('#gm-pad li').length) === 8, dev + ': game menu lists 8 controller actions');
  await p.screenshot({ path: `${out}/a11y2-${dev}-gamemenu-keys-xl.png` });
  await ctx.close();
}
await browser.close();
if (errors.length) { console.log('ERRORS', errors); process.exit(1); }
console.log('A11Y2 E2E PASS');
