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
await p.click('#fr-signin-btn');
await p.waitForFunction(() => document.querySelector('#fr-code')?.value?.length >= 4 || document.querySelector('#gate-code-row:not(.hidden)'), null, { timeout: 10000 }).catch(() => {});
check(!!(await p.inputValue('#fr-code').catch(() => '')) || await p.isVisible('#gate-code-row'), 'the button sends the code (or signs straight in) without retyping name and email');
await browser.close();
if (errors.length) { console.log('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
console.log('\nfriend code e2e passed');
