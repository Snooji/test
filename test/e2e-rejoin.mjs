// Refresh / killed tab mid-round, then rejoin the same mover (server with DEBUG_HOOKS=1): node test/e2e-rejoin.mjs [base]
// 1. reload the page mid-round → straight back into the same mover (the token is kept in localStorage)
// 2. close the tab, open the site again → "Rejoin your crew" on the home screen → same mover, an AI kept it working meanwhile
// 3. a token the server no longer knows → a plain message, and the offer goes away
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = []; const wait = (ms) => new Promise(r => setTimeout(r, ms));
const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
let page = await ctx.newPage();
const watch = (p) => p.on('pageerror', e => errors.push(e.message));
watch(page);
await page.goto(base); await page.click('#btn-clockin').catch(() => {}); await page.fill('#gate-name', 'Rio'); await page.fill('#gate-email', 'qa-rio@example.com'); await page.click('#gate-submit');
await page.evaluate(() => { if (document.querySelector('#sheet').classList.contains('hidden') || document.querySelector('[data-pane="jobs"]').classList.contains('hidden')) document.querySelector('#btn-jobs').click(); }); await page.click('[data-job="standard"][data-how="solo"]');
await page.waitForFunction(() => window.__sm.snap?.players?.filter(p => p.bot).length === 3);
await page.click('#btn-start');
await page.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 10000 });
const before = await page.evaluate(() => ({ id: window.__sm.myId, room: window.__sm.room.roomId }));
await page.waitForFunction(() => JSON.parse(localStorage.getItem('sm_rejoin') || '{}').live === true, null, { timeout: 8000 })
  .catch(() => errors.push('rejoin token not stored for a live round'));
const me = () => page.evaluate(() => ({ id: window.__sm.myId, room: window.__sm.room?.roomId, phase: window.__sm.snap?.phase, me: window.__sm.snap?.players.find(p => p.id === window.__sm.myId) }));

// 1. refresh
await page.reload();
await page.waitForFunction(() => window.__sm?.snap?.phase === 'playing' && window.__sm.snap.players.some(p => p.id === window.__sm.myId), null, { timeout: 20000 })
  .catch(() => errors.push('reload did not land back in the round'));
let now = await me();
console.log('refresh:', JSON.stringify(before), '→', JSON.stringify({ id: now.id, room: now.room, phase: now.phase, away: now.me?.away }));
if (now.id !== before.id || now.room !== before.room) errors.push('refresh: came back as someone else / in another room');
if (!now.me || now.me.away) errors.push('refresh: mover missing or still away');

// 2. tab killed, site opened again later
await wait(1500);
const x0 = now.me?.x, z0 = now.me?.z;
await page.close();
await wait(9000); // away for a while: the AI stand-in works the mover; another tab only offers once this one went quiet
page = await ctx.newPage(); watch(page);
await page.goto(base);
await page.waitForSelector('#rejoin:not(.hidden)', { timeout: 15000 }).catch(() => errors.push('no "Rejoin your crew" offer on the home screen'));
const offer = await page.evaluate(() => ({ text: document.querySelector('#rejoin')?.textContent || '', left: document.querySelector('#rejoin-left')?.textContent || '' }));
console.log('offer:', offer.text.trim());
if (!/Rejoin your crew/.test(offer.text) || !/\d:\d\d/.test(offer.left)) errors.push('offer text: ' + offer.text);
await page.click('#btn-rejoin');
await page.waitForFunction(() => ['playing', 'meeting'].includes(window.__sm?.snap?.phase) && window.__sm.snap.players.some(p => p.id === window.__sm.myId), null, { timeout: 20000 })
  .catch(() => errors.push('rejoin button did not land back in the round'));
await wait(500);
now = await me();
console.log('rejoin:', JSON.stringify({ id: now.id, room: now.room, phase: now.phase, away: now.me?.away }));
if (now.id !== before.id || now.room !== before.room) errors.push('rejoin: came back as someone else / in another room');
if (!now.me || now.me.away) errors.push('rejoin: mover missing or still away');
const moved = Math.hypot((now.me?.x ?? x0) - x0, (now.me?.z ?? z0) - z0);
console.log('stand-in moved the mover', moved.toFixed(1), 'm; loaded', now.me?.loaded);
if (!(moved > 0.5 || now.me?.loaded > 0)) errors.push('nobody worked the mover while it was away');
// still playable (an AI mover may have called a crew meeting meanwhile: wait it out)
await page.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 60000 }).catch(() => errors.push('round never resumed'));
const xa = await page.evaluate(() => window.__sm.snap.players.find(p => p.id === window.__sm.myId)?.x);
await page.keyboard.down('KeyA'); await wait(700); await page.keyboard.up('KeyA'); await wait(400);
const xb = await page.evaluate(() => window.__sm.snap.players.find(p => p.id === window.__sm.myId)?.x);
if (!(Math.abs(xb - xa) > 0.3)) errors.push(`can't move after rejoining: ${xa} → ${xb}`);

// 3. a token the server no longer knows (round over / spot given up)
await page.goto('about:blank'); await page.goto(base); // off the round (leaving the page keeps the real token; overwrite it next)
await page.evaluate(() => { localStorage.setItem('sm_rejoin', JSON.stringify({ roomId: 'gone123', token: 'gone123:nope', live: true, tab: sessionStorage.getItem('sm_tab'), at: Date.now() })); });
await page.reload(); // (no ?room=: the old crew's link isn't open)
await page.waitForSelector('#rejoin:not(.hidden)', { timeout: 10000 }).catch(() => errors.push('expired: no offer shown'));
await page.click('#btn-rejoin');
await page.waitForFunction(() => /finished|given up/.test(document.querySelector('#home-err')?.textContent || ''), null, { timeout: 15000 })
  .catch(() => errors.push('expired: no plain message'));
const after = await page.evaluate(() => ({ err: document.querySelector('#home-err').textContent, offer: !document.querySelector('#rejoin').classList.contains('hidden'), stored: localStorage.getItem('sm_rejoin'), home: !document.querySelector('#home').classList.contains('hidden') }));
console.log('expired:', JSON.stringify(after));
if (after.offer || after.stored) errors.push('expired: offer/token still there');
if (!after.home) errors.push('expired: not back on the home screen');
if (/token|consumed|MatchMake|nope/i.test(after.err)) errors.push('expired: raw error shown: ' + after.err);

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'REJOIN E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
