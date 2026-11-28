// The redesigned menus (Just Move It! overhaul): menu open before clocking in, the new-hire form (newsletter unticked),
// Quick Play dispatch with cancel, the contract board starting the right jobs, Locker, Settings, Rewards.
// node test/e2e-overhaul.mjs [base] [outDir]
import { chromium, devices } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
p.on('pageerror', e => errors.push(e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm);
await wait(800);
// 1. the menu is open to everyone
if (!(await p.isVisible('#home'))) errors.push('the main menu shows before clocking in');
if (await p.isVisible('#gate-form')) errors.push('no sign-in wall in front of the menu');
if (!/Just\s*Move\s*It/i.test(await p.textContent('.sl-logo'))) errors.push('the new name is on the label');
log('title:', await p.title());
// 2. Locker and Settings work before clocking in
await p.click('#btn-locker'); await wait(300);
const chars = await p.locator('.lk-char').count(); log('locker movers:', chars);
if (chars < 4) errors.push('the locker lists movers');
await p.locator('.lk-char:not(.locked)').nth(1).click(); await wait(200);
const picked = await p.evaluate(() => localStorage.getItem('sm_char'));
if (!picked) errors.push('picking a mover in the locker is saved');
await p.click('#btn-settings'); await wait(300);
await p.click('#sheet .gm-seg[data-set="motion"] button[data-v="on"]');
if (!(await p.evaluate(() => document.documentElement.classList.contains('calm')))) errors.push('reduced motion takes effect');
await p.click('#sheet .gm-seg[data-set="motion"] button[data-v="off"]');
if (!(await p.locator('#settings-keys .gm-list li').count())) errors.push('the key bindings are in Settings');
// 3. Quick Play → the new-hire form; the newsletter box starts unticked
await p.click('#sheet-close'); await p.click('#btn-quick'); await wait(300);
if (!(await p.isVisible('#gate-form'))) errors.push('Quick Play asks for the hire form first');
if (await p.isChecked('#gate-news')) errors.push('the newsletter box starts unticked');
await p.fill('#gate-name', 'Hiro'); await p.fill('#gate-email', `qa-ov-${Date.now()}@example.com`);
await p.click('#gate-submit');
// 4. then straight into dispatch (no second tap), and Cancel goes back to the menu
await p.waitForSelector('#dispatch:not(.hidden)', { timeout: 8000 }).catch(() => errors.push('clocking in went straight to dispatch'));
const disp = (await p.textContent('#dispatch')).replace(/\s+/g, ' ');
log('dispatch:', disp.slice(0, 140));
if (!/AI/.test(disp)) errors.push('dispatch says who is AI');
await p.click('#dispatch-cancel');
await p.waitForSelector('#home:not(.hidden)', { timeout: 6000 }).catch(() => errors.push('cancel goes back to the menu'));
if (!/Hiro/i.test(await p.textContent('#home-hi'))) errors.push('the badge shows the employee');
// 5. the contract board starts the right job
const job = async (id, how, check) => {
  await p.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); });
  await p.click(`[data-job="${id}"][data-how="${how}"]`);
  await p.waitForFunction(() => window.__sm.snap?.phase === 'lobby', null, { timeout: 8000 });
  await wait(600);
  const s = await p.evaluate(() => { const s = window.__sm.snap; return { game: s.game, mode: s.mode, movers: s.players.filter(x => !x.spectator).length, daily: s.daily }; });
  log(id, how, JSON.stringify(s));
  if (!check(s)) errors.push(`${id}/${how} started the wrong job: ${JSON.stringify(s)}`);
  await p.evaluate(() => document.querySelector('#gm-quit-yes').click());
  await p.waitForSelector('#home:not(.hidden)', { timeout: 6000 });
};
await job('full', 'solo', (s) => s.mode === 'load');
await job('sabotage', 'solo', (s) => s.game === 'sabotage' && s.movers === 6);
await job('daily', 'solo', (s) => !!s.daily);
await p.screenshot({ path: `${out}/ov10-signed-in.png` });
// 6. Rewards and Record pages
await p.click('#btn-rewards'); await wait(800);
const rw = (await p.textContent('[data-pane="rewards"]')).replace(/\s+/g, ' ');
log('rewards:', rw.slice(0, 120));
if (!/estimate/i.test(rw)) errors.push('rewards offers an estimate');
await p.click('#btn-record'); await wait(800);
if (!/Probationary Mover/i.test(await p.textContent('#home-stats'))) errors.push('the record shows the employee rank');
await p.screenshot({ path: `${out}/ov11-record.png` });
// 7. a finished solo job shows the invoice with XP
await p.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); });
await p.click('[data-job="standard"][data-how="solo"]');
await p.waitForFunction(() => window.__sm.snap?.players?.filter(x => x.bot).length === 3, null, { timeout: 8000 });
await p.click('#btn-start');
await p.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 12000 });
await p.evaluate(() => window.__sm.send('debug_end'));
await p.waitForFunction(() => window.__sm.snap?.phase === 'results', null, { timeout: 15000 }).catch(() => errors.push('no results (debug_end)'));
await wait(1500);
const inv = (await p.textContent('#res-invoice').catch(() => '')) || '';
log('invoice:', inv);
if (!/Moving invoice/i.test(inv)) errors.push('results read as a moving invoice');
await p.screenshot({ path: `${out}/ov12-invoice.png` });
// phone: the label sits at the bottom, no page scroll
const ph = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
ph.on('pageerror', e => errors.push('phone: ' + e.message));
await ph.goto(base); await ph.waitForFunction(() => window.__sm); await wait(800);
const lb = await ph.locator('.ship-label').boundingBox(), vh = ph.viewportSize().height;
if (!lb || lb.y + lb.height > vh + 1 || lb.y < 60) errors.push('phone: label fits at the bottom ' + JSON.stringify(lb));
if (await ph.evaluate(() => document.scrollingElement.scrollHeight > innerHeight + 1)) errors.push('phone: the page scrolls');
await ph.screenshot({ path: `${out}/ov13-phone.png` });
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'OVERHAUL E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
