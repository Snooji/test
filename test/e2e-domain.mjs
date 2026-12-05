// The move to play.starsidemovers.com, with both names mapped to the local server:
// the old address offers the move, progress and sign-in carry over, links use the new domain, the website button leaves in the same tab.
// node test/e2e-domain.mjs [port]   (server with DEBUG_HOOKS=1 on that port, client built)
import { chromium } from 'playwright';
const port = process.argv[2] || '2567';
const OLD = `http://starside-movers-game.onrender.com:${port}`, NEW = `http://play.starsidemovers.com:${port}`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server', '--host-resolver-rules=MAP starside-movers-game.onrender.com 127.0.0.1, MAP play.starsidemovers.com 127.0.0.1'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms));
const check = (ok, m) => { console.log(ok ? 'ok  ' : 'FAIL', m); if (!ok) errors.push(m); };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, bypassCSP: true });
await ctx.addInitScript((n) => { window.__SM_NEW_ORIGIN = n; }, NEW);
const p = await ctx.newPage(); p.on('console', m => { if (/error|warn/i.test(m.type())) console.log('CONSOLE', m.text().slice(0,200)); }); p.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0,120), r.failure()?.errorText));
p.on('pageerror', e => errors.push('pageerror: ' + e.message));
await p.goto(OLD); await p.waitForFunction(() => window.__sm); await wait(600);
// the website button
const web = await p.$('#btn-website');
check(!!web && (await web.getAttribute('href')) === 'https://www.starsidemovers.com' && !(await web.getAttribute('target')), 'Return to Starside Website: opens https://www.starsidemovers.com in the same tab');
check(/Return to Starside Website/.test(await web.textContent()), 'the button says Return to Starside Website');
await p.click('#btn-clockin'); await p.fill('#gate-name', 'Mover1'); await p.fill('#gate-email', `qa-move-${Date.now()}@example.com`); await p.click('#gate-submit');
await p.waitForSelector('#home:not(.hidden)');
await p.evaluate(() => { localStorage.setItem('sm_char', 'atlas'); localStorage.setItem('sm_custom_slots', '[{"name":"Rusty"},null,null]'); });
await p.reload(); await p.waitForFunction(() => window.__sm); await wait(800);
check(await p.isVisible('#move-banner'), 'the old address offers the move');
await p.click('#move-no'); check(!(await p.isVisible('#move-banner')), 'Not now hides it (the old address keeps working)');
await p.evaluate(() => sessionStorage.removeItem('sm_move_no')); await p.reload(); await p.waitForFunction(() => window.__sm); await wait(800);
await p.click('#move-go'); await p.waitForURL(u => u.toString().startsWith(NEW), { timeout: 15000 }); await p.waitForFunction(() => window.__sm); await wait(1200);
const st = await p.evaluate(() => ({ url: location.href, gate: JSON.parse(localStorage.getItem('sm_gate') || 'null'), char: localStorage.getItem('sm_char'), slots: localStorage.getItem('sm_custom_slots'), hash: location.hash }));
check(st.hash === '' && !/mv=/.test(st.url), 'the move fragment is gone from the address bar');
check(st.gate?.name === 'Mover1' && !!st.gate.account, 'signed in as the same player on the new address');
check(st.char === 'atlas' && /Rusty/.test(st.slots), 'preferences and the saved custom mover came along');
check(!(await p.isVisible('#move-banner')), 'no move offer on the new address');
// (invite/share links are built by publicOrigin(), unit-tested in domain.test.js; mapped hostnames can't open a WebSocket in the sandbox)
// a mobile page does not scroll or zoom
check(await p.evaluate(() => getComputedStyle(document.body).position === 'fixed' && document.documentElement.scrollHeight <= innerHeight + 1), 'the page itself does not scroll on a phone');
check(/maximum-scale=1/.test(await p.getAttribute('meta[name=viewport]', 'content')) && /user-scalable=no/.test(await p.getAttribute('meta[name=viewport]', 'content')), 'viewport blocks zoom');
await browser.close();
if (errors.length) { console.log('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
console.log('\ndomain e2e passed');
