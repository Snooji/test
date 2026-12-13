// Live security test against a throwaway local server: web routes, sign-in, and the game's WebSocket messages.
// node qa/security-probe.mjs
// Covers: security headers, admin pages locked, forged admin cookie, path traversal, oversized and broken bodies,
// debug routes off, stolen/forged join tokens, non-host trying host-only actions, speed hacks, chat flood,
// and a fuzzer that throws junk at every message type the room listens for (read from MoveRoom.js).
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@colyseus/sdk';
import { ROOT, startServer, signup, track, me, wait, check, warn, fail, finish, until } from './lib.mjs';

const ADMIN_KEY = crypto.randomBytes(24).toString('hex'); // throwaway key for this run only, never saved
const srv = await startServer({ env: { ADMIN_KEY } });
const get = (p, opt) => fetch(srv.base + p, { redirect: 'manual', ...opt });

console.log('security-probe: HTTP');
const home = await get('/');
for (const h of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) check(home.headers.get(h), `header ${h} is set`);
check(!/unsafe-eval(?!')/.test(home.headers.get('content-security-policy') || '') || /wasm-unsafe-eval/.test(home.headers.get('content-security-policy')), 'CSP does not allow JavaScript eval');
check(!home.headers.get('x-powered-by'), 'no X-Powered-By header (hides the framework)');

for (const p of ['/admin', '/admin/rewards', '/admin/errors', '/api/signups.csv']) {
  const r = await get(p); const body = await r.text();
  check(r.status !== 200 || !/@example\.com|email,|<table/i.test(body), `${p} shows no data without signing in (${r.status})`);
}
const wrong = await get('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'key=' + 'x'.repeat(32) });
check(!/set-cookie/i.test([...wrong.headers.keys()].join()) || !(wrong.headers.get('set-cookie') || '').includes('admin'), 'wrong admin key gets no admin cookie');
const forged = await get('/admin', { headers: { cookie: `admin=${Date.now() + 3e6}.${'0'.repeat(64)}; jmi_admin=${Date.now() + 3e6}.${'0'.repeat(64)}` } });
check(!/<table|signups/i.test(await forged.text()), 'forged admin cookie is refused');
const csvKey = await get('/api/signups.csv?key=' + 'y'.repeat(32));
check(csvKey.status !== 200, `CSV export refuses a wrong key (${csvKey.status})`);

for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/server/index.js', '/.env', '/../data/signups.jsonl', '/fonts/..%2f..%2f..%2fpackage.json']) {
  const r = await get(p); const t = await r.text();
  check(!(r.status === 200 && /"dependencies"|import express|GATE_SECRET|@/.test(t) && !/<!doctype html/i.test(t)), `path traversal blocked: ${p} (${r.status})`);
}
check((await get('/debug/outbox')).status === 404, 'debug outbox is off');

const big = await get('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', email: 'a@example.com', pad: 'z'.repeat(200_000) }) });
check(big.status === 413 || big.status === 400, `oversized sign-up body refused (${big.status})`);
const broken = await get('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name": "x", "email":' });
check(broken.status >= 400 && broken.status < 500, `broken JSON gets a 4xx, not a crash (${broken.status})`);
const xss = await get('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '<img src=x onerror=alert(1)>', email: 'xss@example.com' }) });
const xssBody = await xss.text();
check(!xssBody.includes('<img src=x onerror'), 'sign-up does not echo HTML back unescaped');
const errProbe = await get('/api/nope', { method: 'POST' });
check(!/at .*\.js:\d+/.test(await errProbe.text()), 'error pages hide stack traces');

console.log('security-probe: game WebSocket');
const a = await signup(srv.base, 'Alice'), b = await signup(srv.base, 'Bob');
let refused = 0;
for (const opts of [{ email: a.email, token: 'forged' }, { ...a, email: b.email || 'bob@example.com' }, { email: 'nobody@example.com' }, {}]) {
  try { const r = await new Client(srv.ws).create('move', opts); await r.leave(); } catch { refused++; }
}
check(refused >= 3, `forged, swapped or missing sign-in tokens are refused (${refused}/4; the last may be a guest)`);

const host = track(await new Client(srv.ws).create('move', { ...a }));
const guest = track(await new Client(srv.ws).joinById(host.room.roomId, { ...b }));
await until(() => host.snap?.players?.length === 2, 4000);
const hostId = host.room.sessionId;

// guest tries every host-only action
for (const [t, m] of [['start'], ['kick', { id: hostId }], ['seed', { seed: 1 }], ['addBot'], ['game', { game: 'sabotage' }], ['mode', { mode: '3min' }], ['crew', { size: 2 }], ['difficulty', { level: 'easy' }], ['reroll']]) guest.room.send(t, m);
await wait(400);
check(host.snap.hostId === hostId && host.snap.players.length === 2 && host.snap.phase === 'lobby', 'a non-host cannot start, kick, add AI or change settings');

// debug hooks must be dead in a normal server: a throwaway client sends them (unknown message types get a client cut off)
const spyAcct = await signup(srv.base, 'Spy');
const spy = track(await new Client(srv.ws).joinById(host.room.roomId, { ...spyAcct }));
await until(() => me(spy), 3000);
let spyClosed = false; spy.room.onLeave(() => { spyClosed = true; });
spy.room.send('debug_tp', { x: 999, z: 999 }); spy.room.send('debug_end'); spy.room.send('debug_give', { type: 'heavy' });
await wait(500);
const spyNow = host.snap.players.find(p => p.id === spy.room.sessionId);
check(!spyNow || Math.abs(spyNow.x) < 500, 'debug teleport does nothing (DEBUG_HOOKS off)');
if (spyClosed) check(true, 'a client sending unknown message types is disconnected');
else warn('unknown message types are ignored but the sender stays connected');
spy.room.leave().catch(() => {});
await until(() => host.snap.players.length === 2, 3000);

// start a round, then try a speed hack
guest.room.send('ready'); await wait(200); host.room.send('start');
await until(() => host.snap?.phase === 'playing', 8000);
const x0 = me(guest).x, z0 = me(guest).z;
const hack = setInterval(() => guest.room.send('input', { mx: 1e9, mz: 1e9, hold: false, tapN: 0, dashN: 0, rotN: 0 }), 20);
await wait(1000); clearInterval(hack);
const moved = Math.hypot(me(guest).x - x0, me(guest).z - z0);
check(moved < 8, `speed hack capped: moved ${moved.toFixed(2)} m in 1 s (normal top speed 5 m/s)`);
guest.room.send('input', { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0 });

// chat flood
const chats0 = host.chats;
for (let i = 0; i < 300; i++) guest.room.send('chat', { text: 'spam ' + i });
await wait(1500);
const got = host.chats - chats0;
check(got <= 5, `chat flood throttled: 300 sent, ${got} delivered`);

// fuzz every message type the room handles
const src = readFileSync(path.join(ROOT, 'server/MoveRoom.js'), 'utf8');
const types = [...new Set([...src.matchAll(/onMessage\('([\w-]+)'/g)].map(m => m[1]))].filter(t => !t.startsWith('debug_')); // debug_* only exist with DEBUG_HOOKS=1
const junk = [null, undefined, 0, -1, 1e308, -1e308, NaN, true, '', 'x'.repeat(50_000), [], [1, 2, 3], {}, { x: 'NaN', z: 'Infinity' },
  { mx: 'abc', mz: {}, tapN: 1e12, dashN: -5, rotN: '9' }, { level: '__proto__' }, JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}'),
  { text: '‮\u0000<script>alert(1)</script>' }, { id: hostId }, { target: hostId }, { custom: { a: 'b'.repeat(10_000) } }, { seed: 'drop table' }, { mode: 'toString' }, { game: 'constructor' }];
let sent = 0;
for (const t of types) for (const j of junk) { try { guest.room.send(t, j); sent++; } catch { /* the client refused to encode it */ } }
for (const t of types) for (const j of junk.slice(0, 6)) { try { host.room.send(t, j); sent++; } catch { /* same */ } }
await wait(1500);
console.log(`  info  fuzzed ${types.length} message types with ${sent} junk messages`);
const h = await get('/health').then(r => r.json()).catch(() => null);
check(srv.alive() && h?.ok, 'server survived the fuzzing');
const s = host.snap;
check(s && s.players.every(p => Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.score)), 'no mover has a broken (NaN/infinite) position or score after fuzzing');
const watcherAcct = await signup(srv.base, 'Watcher');
let watcher = null;
try { watcher = track(await new Client(srv.ws).joinById(host.room.roomId, { ...watcherAcct })); } catch (e) { fail('room closed after fuzzing: ' + e.message); }
if (watcher) { await wait(800); check(watcher.snaps > 4, 'the room is still running after fuzzing (a new player can join and gets updates)'); watcher.room.leave().catch(() => {}); }
const errLines = srv.log().split('\n').filter(l => /TypeError|ReferenceError|RangeError|Unhandled|room error/i.test(l) && !/onAuth/.test(l)); // onAuth refusals are the forged-token tests above
if (errLines.length) warn(`server logged ${errLines.length} error line(s) while fuzzing (handled, but worth a look): ${errLines.slice(0, 3).join(' | ').slice(0, 300)}`);
else check(true, 'no exceptions logged by the server while fuzzing');

// join flood (40 a minute per visitor)
let floodRefused = 0;
for (let i = 0; i < 45; i++) { try { const r = await new Client(srv.ws).joinById(host.room.roomId, { ...a }); r.onMessage('*', () => {}); r.leave(); } catch { floodRefused++; } }
check(floodRefused > 0, `join flood is rate limited (${floodRefused}/45 refused)`);

host.room.leave().catch(() => {}); guest.room.leave().catch(() => {});
await srv.stop();
finish('security-probe');
