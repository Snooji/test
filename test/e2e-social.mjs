// Social loop: copy invite link, join through ?room= (offer after clock-in; gone crew says so), rematch votes, share card.
// node test/e2e-social.mjs [base]   (server with DEBUG_HOOKS=1)
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:2567';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], stamp = Date.now();
const check = (ok, msg) => { if (!ok) errors.push(msg); };
async function player(name, url = base) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(name + ': ' + e.message));
  await p.goto(url); await p.waitForFunction(() => window.__sm);
  await p.click('#btn-clockin'); await p.fill('#gate-name', name); await p.fill('#gate-email', `qa-soc-${name}-${stamp}@example.com`); await p.click('#gate-submit');
  await p.waitForSelector('#home:not(.hidden)');
  return p;
}
const host = await player('Hosty');
await host.click('#btn-friends'); await host.click('#btn-create');
await host.waitForFunction(() => window.__sm.snap?.phase === 'lobby');
const code = await host.evaluate(() => window.__sm.room.roomId);
// copy invite link
await host.click('#btn-copy');
const clip = await host.evaluate(() => navigator.clipboard.readText());
check(new RegExp(`^https?://[^/]+/\\?room=${code}`).test(clip), 'copied link is origin/?room=<id>: ' + clip);
// a bad link: a clear error
const lost = await player('Lost', `${base}/?room=nosuchroom`);
check(await lost.isVisible('#invite-offer'), 'invite offer shows after clock-in');
await lost.click('#btn-invite-join');
await lost.waitForFunction(() => /full or no longer exists/.test(document.querySelector('#home-err')?.textContent || ''), null, { timeout: 8000 }).catch(() => errors.push('gone crew: no clear error'));
// a good link
const guest = await player('Guesty', `${base}/?room=${code}`);
check(await guest.isVisible('#invite-offer'), 'offer visible for good link');
await guest.click('#btn-invite-join');
await guest.waitForFunction(() => window.__sm.snap?.phase === 'lobby', null, { timeout: 10000 });
await guest.click('#btn-ready-lobby');
await host.waitForFunction(() => window.__sm.snap?.players?.filter(p => !p.bot && p.ready).length >= 1);
await host.click('#btn-start');
await host.waitForFunction(() => window.__sm.snap?.phase === 'playing', null, { timeout: 15000 });
host.evaluate(() => window.__sm.send('debug_end'));
await host.waitForFunction(() => window.__sm.snap?.phase === 'results', null, { timeout: 15000 });
await guest.waitForSelector('#results:not(.hidden)');
// rematch votes
await host.click('#btn-ready');
await guest.waitForFunction(() => /1\/2 want a rematch/.test(document.querySelector('#res-wait')?.textContent || ''), null, { timeout: 5000 }).catch(() => errors.push('vote count not shown'));
// share card downloads a PNG (no navigator.share in headless)
const dl = host.waitForEvent('download', { timeout: 8000 });
await host.click('#btn-share-res');
const d = await dl.catch(() => null); if (process.env.CARD_OUT && d) await d.saveAs(process.env.CARD_OUT); check(d && /\.png$/.test(d.suggestedFilename()), 'share card PNG download');
await guest.click('#btn-ready');
await host.waitForFunction(() => ['countdown', 'playing'].includes(window.__sm.snap?.phase), null, { timeout: 10000 }).catch(() => errors.push('rematch did not start'));
const same = await host.evaluate(() => window.__sm.snap.players.filter(p => !p.bot).length);
check(same === 2, 'same crew after rematch');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'SOCIAL E2E PASS');
await browser.close(); process.exit(errors.length ? 1 : 0);
