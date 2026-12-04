// The friend code on a fresh install (the iOS Home Screen app starts with empty storage, separate from Safari):
// signed out, the Friends sheet says why and offers Clock in; after clocking in it comes back to the Friends sheet with the code.
// node test/e2e-friendcode.mjs [base]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms));
const check = (ok, m) => { console.log(ok ? 'ok  ' : 'FAIL', m); if (!ok) errors.push(m); };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => { const mm = matchMedia.bind(window); window.matchMedia = (q) => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); });
const p = await ctx.newPage();
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
await p.goto(base); await p.waitForFunction(() => window.__sm); await wait(500);
await p.evaluate(() => document.querySelector('#btn-friends').click()); await wait(300);
check(await p.isVisible('#fr-signin'), 'signed out: the Friends sheet shows a sign-in prompt');
check(!(await p.isVisible('#fr-me')), 'signed out: no empty friend-code box');
check(/Home Screen app/.test(await p.textContent('#fr-signin-note')), 'the Home Screen app gets its own explanation');
await p.click('#fr-signin-btn'); await p.waitForSelector('#gate-name', { state: 'visible' });
await p.fill('#gate-name', 'Homey'); await p.fill('#gate-email', `qa-fc-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForFunction(() => document.querySelector('#fr-code')?.value?.length >= 4, null, { timeout: 10000 }).catch(() => {});
const code = await p.inputValue('#fr-code');
check(/^[A-Z0-9-]{4,9}$/i.test(code), 'after clocking in the Friends sheet reopens with a friend code: ' + code);
check(await p.isVisible('#fr-me') && !(await p.isVisible('#fr-signin')), 'the code box replaces the prompt');
// clocked in on an older sign-in (a valid token, but no account proof on this device): never tell them to clock in again; offer to email a code
await p.evaluate(() => { const g = JSON.parse(localStorage.getItem('sm_gate')); delete g.account; localStorage.setItem('sm_gate', JSON.stringify(g)); localStorage.removeItem('sm_accts'); });
await p.reload(); await p.waitForFunction(() => window.__sm); await wait(800);
await p.evaluate(() => document.querySelector('#btn-friends').click()); await wait(400);
const oldTxt = (await p.textContent('#fr-signin')) || '';
check(/Confirm your email/.test(oldTxt) && /Homey/.test(oldTxt) && !/Clock in/.test(oldTxt), 'already clocked in: asks to confirm the email, not to clock in again');
// device link: Safari shows a code, the Home Screen app (fresh storage) types it and becomes the same player with a friend code
const mk = async (name) => { const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); const q = await c.newPage(); q.on('pageerror', e => errors.push('pageerror: ' + e.message)); await q.goto(base); await q.waitForFunction(() => window.__sm); await wait(400); return q; };
const safari = await mk('s'); await safari.click('#btn-clockin'); await safari.fill('#gate-name', 'Linky'); await safari.fill('#gate-email', `qa-link-${Date.now()}@example.com`); await safari.click('#gate-submit'); await safari.waitForSelector('#home:not(.hidden)');
await safari.evaluate(() => document.querySelector('#btn-friends').click()); await wait(500);
await safari.click('#fr-link-show'); await safari.waitForFunction(() => /[A-Z2-9]{4}-[A-Z2-9]{4}/.test(document.getElementById('fr-link-out').textContent));
const linkCode = (await safari.textContent('#fr-link-out')).match(/[A-Z2-9]{4}-[A-Z2-9]{4}/)[0];
const app = await mk('a'); await app.evaluate(() => document.querySelector('#btn-friends').click()); await wait(300);
await app.fill('#fr-link-code', 'WRONG-CODE'); await app.click('#fr-link-btn'); await wait(500);
check(/wrong or has expired/.test(await app.textContent('#fr-link-err')), 'a wrong link code is refused with a clear message');
await app.fill('#fr-link-code', linkCode); await app.click('#fr-link-btn');
await app.waitForFunction(() => document.querySelector('#fr-code')?.value?.length >= 4, null, { timeout: 8000 }).catch(() => {});
const sameCode = await safari.inputValue('#fr-code');
check(await app.inputValue('#fr-code') === sameCode && sameCode.length >= 4, 'the linked app shows the same friend code as Safari: ' + sameCode);
// friend request: B adds A's code; A sees a request area with Accept and a badge on the menu
const bob = await mk('b'); await bob.click('#btn-clockin'); await bob.fill('#gate-name', 'Bob'); await bob.fill('#gate-email', `qa-bob-${Date.now()}@example.com`); await bob.click('#gate-submit'); await bob.waitForSelector('#home:not(.hidden)');
await bob.evaluate(() => document.querySelector('#btn-friends').click()); await wait(300);
await bob.fill('#fr-add-code', sameCode); await bob.click('#fr-add'); await wait(800);
await safari.evaluate(() => { document.querySelector('#sheet-close').click(); });
await safari.evaluate(() => document.querySelector('#btn-friends').click()); await wait(1200);
check(await safari.isVisible('#fr-requests') && /Bob/.test(await safari.textContent('#fr-req-list')), 'the incoming request shows up in a request area with the requester name');
await safari.click('[data-fr-accept]', { timeout: 6000 }).catch(e => { errors.push('accept click: ' + e.message.split('\n').slice(0, 6).join(' / ')); }); await wait(800);
check(/Bob/.test(await safari.textContent('#fr-list')) && !(await safari.isVisible('#fr-requests')), 'accepting moves them into Friends');
await browser.close();
if (errors.length) { console.log('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
console.log('\nfriend code e2e passed');
