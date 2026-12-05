// Crew controls, two browsers: the chief kicks a mover, the kicked mover can't rejoin until the list is cleared;
// then they become friends from the lobby, and the chief invites them (the invite banner joins them).
// node test/e2e-crew.mjs [base] [outDir]   (server with DEBUG_HOOKS=1)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567', out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], wait = (ms) => new Promise(r => setTimeout(r, ms)), log = (...a) => console.log(...a);
const stamp = Date.now();
async function player(name) {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  p.on('pageerror', e => errors.push(name + ': ' + e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForFunction(() => window.__sm);
  await p.click('#btn-clockin'); await p.fill('#gate-name', name); await p.fill('#gate-email', `qa-crew-${name}-${stamp}@example.com`); await p.click('#gate-submit');
  await p.waitForSelector('#home:not(.hidden)');
  return p;
}
const host = await player('Hosty'), guest = await player('Guesty');
await host.click('#btn-friends'); await host.click('#btn-create');
await host.waitForFunction(() => window.__sm.snap?.phase === 'lobby');
const code = await host.evaluate(() => window.__sm.room.roomId);
const join = async () => { await guest.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="friends"]').classList.contains('hidden')) document.querySelector('#btn-friends').click(); }); await guest.fill('#join-code', code); await guest.click('#btn-join'); };
await join();
await guest.waitForFunction(() => window.__sm.snap?.phase === 'lobby', null, { timeout: 10000 });
await host.waitForFunction(() => window.__sm.snap?.players?.filter(p => !p.bot).length === 2);
// 1. friends from the lobby: Hosty asks, Guesty accepts by asking back
await host.click('#lb-tab-crew'); await guest.click('#lb-tab-crew');
await host.waitForSelector('[data-friend]'); await host.click('[data-friend]');
await guest.waitForFunction(() => [...document.querySelectorAll('#toasts *')].some(e => /wants to be friends/.test(e.textContent)), null, { timeout: 6000 }).catch(() => errors.push('Guesty is told about the friend request'));
await guest.waitForSelector('[data-friend]'); await guest.click('[data-friend]');
await wait(1500);
await host.waitForFunction(() => !!document.querySelector('#lobby-players .rowtag'), null, { timeout: 15000 }).catch(async () => errors.push('the lobby shows Friend once you are friends; host sees ' + JSON.stringify(await host.evaluate(() => ({ s: window.__sm.social, h: document.hidden, rows: document.querySelector('#lobby-players').innerText.slice(0, 160) })))));
await host.screenshot({ path: `${out}/crew01-lobby.png` });
// 2. invite flows to the friend (Guesty leaves first)
await guest.evaluate(() => document.querySelector('#hud-menu')?.click());
await guest.evaluate(async () => { const r = window.__sm.room; await r.leave(true); });
await wait(1200);
await host.waitForSelector('[data-invite]', { timeout: 10000 }).catch(() => errors.push('the lobby offers to invite a friend'));
await host.click('[data-invite]');
await guest.evaluate(() => { location.reload(); }); await guest.waitForFunction(() => window.__sm); await wait(1200);
await guest.waitForSelector('#invite-banner:not(.hidden)', { timeout: 20000 }).catch(() => errors.push('Guesty sees the invite banner'));
await guest.screenshot({ path: `${out}/crew02-invite.png` });
await guest.click('#invite-join');
await guest.waitForFunction(() => window.__sm.snap?.phase === 'lobby', null, { timeout: 10000 }).catch(() => errors.push('the invite banner joins the crew'));
// 3. kick
await host.waitForFunction(() => window.__sm.snap?.players?.filter(p => !p.bot).length === 2);
await host.click('.kick[data-kick]:not([aria-label*="Remove"])').catch(async () => { await host.click('[data-kick]'); });
await guest.waitForSelector('#home:not(.hidden)', { timeout: 8000 }).catch(() => errors.push('the kicked mover lands on the menu'));
const msg = (await guest.textContent('#home-err').catch(() => '')) || '';
log('kicked mover sees:', msg.trim());
if (!/removed you/i.test(msg)) errors.push('the kicked mover is told why');
await host.waitForSelector('#kicked-sec:not(.hidden)', { timeout: 6000 }).catch(() => errors.push('the chief sees the kicked list'));
await host.screenshot({ path: `${out}/crew03-kicked.png` });
// 4. can't rejoin with the code
await join();
await guest.waitForFunction(() => document.querySelector('#home-err')?.textContent.trim() || window.__sm.snap?.phase === 'lobby', null, { timeout: 10000 }).catch(() => {});
const err2 = (await guest.textContent('#home-err').catch(() => '')) || '';
log('rejoin attempt:', err2.trim());
if (!/removed you|can.t rejoin/i.test(err2)) errors.push('the kicked mover cannot rejoin with the same code');
// 5. the chief clears the list: back in
await host.click('#btn-kick-clear'); await wait(600);
await join();
await guest.waitForFunction(() => window.__sm.snap?.phase === 'lobby', null, { timeout: 10000 }).catch(() => errors.push('after the list is cleared the mover can rejoin'));
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'CREW E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
