// Online-multiplayer test under a bad network: lag, jitter and a dropped phone connection.
// node qa/netchaos.mjs      env: LAG_MS=120 JITTER_MS=60 SECS=20
// A small TCP proxy sits between 3 real players and the server and delays every packet (order kept, like TCP).
// Midway it cuts one player's connection with no goodbye (a phone losing signal). Checks: the round keeps going for
// everyone else, the dropped player gets back into the same seat, and all players end up seeing the same game.
import net from 'node:net';
import { Client } from '@colyseus/sdk';
import { startServer, signup, track, me, wait, pct, avg, check, warn, finish, until, freePort } from './lib.mjs';

const LAG = Number(process.env.LAG_MS ?? 120), JITTER = Number(process.env.JITTER_MS ?? 60), SECS = Number(process.env.SECS) || 20;
console.log(`netchaos: ${LAG} ms ± ${JITTER} ms each way, ${SECS}s round slice, one connection cut midway`);

const srv = await startServer();
const sockets = new Set();
const proxyPort = await freePort();
// one-way delayed pipe; release times never go backwards so bytes stay in order
const pipe = (from, to) => {
  // One queue and one timer per direction: separate timers due in the same millisecond can fire out of order,
  // which scrambles the byte stream and kills the WebSocket (looks like a random 1006 drop).
  let nextAt = 0, timer = null;
  const queue = [];
  const drain = () => {
    timer = null;
    while (queue.length && queue[0].at <= Date.now()) { const { buf } = queue.shift(); if (!to.destroyed) to.write(buf); }
    if (queue.length) timer = setTimeout(drain, Math.max(0, queue[0].at - Date.now()));
  };
  from.on('data', (buf) => {
    const at = Math.max(nextAt, Date.now() + LAG + (Math.random() * 2 - 1) * JITTER);
    nextAt = at;
    queue.push({ at, buf });
    if (!timer) timer = setTimeout(drain, Math.max(0, at - Date.now()));
  });
};
const proxy = net.createServer((client) => {
  const upstream = net.connect(srv.port, '127.0.0.1');
  const pair = { client, upstream, head: '' };
  sockets.add(pair);
  client.once('data', (buf) => { pair.head = buf.toString('latin1', 0, 600); }); // the WebSocket upgrade line names the session
  pipe(client, upstream); pipe(upstream, client);
  const end = () => { client.destroy(); upstream.destroy(); sockets.delete(pair); };
  client.on('error', end); upstream.on('error', end); client.on('close', end); upstream.on('close', end);
});
await new Promise(r => proxy.listen(proxyPort, '127.0.0.1', r));
const url = `ws://127.0.0.1:${proxyPort}`;

const a = await signup(srv.base, 'Ana'), b = await signup(srv.base, 'Ben'), c = await signup(srv.base, 'Cy');
const host = track(await new Client(url).create('move', { ...a }));
const p2 = track(await new Client(url).joinById(host.room.roomId, { ...b }));
const p3 = track(await new Client(url).joinById(host.room.roomId, { ...c }));
const all = [host, p2, p3];
host.room.send('addBot');
host.room.send('mode', { mode: '5min' });
await until(() => host.snap?.players?.length === 4, 5000);
p2.room.send('ready'); p3.room.send('ready');
await wait(LAG * 3 + 200);
host.room.send('start');
check(await until(() => all.every(t => t.snap?.phase === 'playing'), 12000), 'round started for all 3 players through the laggy link');

// input → movement delay under lag: walk left and time how long until the server shows it
const x0 = me(host)?.x; const sent = performance.now();
host.room.send('input', { mx: -1, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0 });
await until(() => me(host) && Math.abs(me(host).x - x0) > 0.05, 3000, 5);
const reaction = performance.now() - sent;
host.room.send('input', { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0 });
check(reaction < 2 * (LAG + JITTER) + 200, `input shows up in ${reaction.toFixed(0)} ms (round trip budget ${2 * (LAG + JITTER) + 200} ms)`);

// keep everyone moving
const iv = setInterval(() => { const n = performance.now(); for (const t of all) t.room.send('input', { mx: Math.sin(n / 600), mz: Math.cos(n / 800), hold: false, tapN: 0, dashN: 0, rotN: 0 }); }, 50);
for (const t of all) { t.gaps = []; t.last = 0; }
let dropped = false, reconnected = false;
p3.room.onDrop?.(() => { dropped = true; });
p3.room.onReconnect?.(() => { reconnected = true; });
const sid3 = p3.room.sessionId;

await wait((SECS / 3) * 1000);
// cut player 3's WebSocket with no close frame: find it by the session id in its upgrade request
const victims = [...sockets].filter(s => s.head.includes(sid3));
check(victims.length === 1, `found player 3's connection in the proxy (${victims.length})`);
for (const v of victims) { v.client.destroy(); v.upstream.destroy(); }
const cutAt = performance.now();
let sawAway = false;
const watchAway = setInterval(() => { if (host.snap?.players?.find(p => p.id === sid3)?.away) sawAway = true; }, 5);
const othersBefore = [host.snaps, p2.snaps];
await wait(1500);
check(host.snaps > othersBefore[0] + 10 && p2.snaps > othersBefore[1] + 10, 'other players kept getting updates while one was cut off');
const back = await until(() => reconnected || (p3.room.connection?.isOpen && host.snap?.players?.find(p => p.id === sid3 && !p.away)), 20000, 100);
check(back, `cut player came back into the same seat (${((performance.now() - cutAt) / 1000).toFixed(1)} s)`);
if (!back) console.log('--- server log (tail) ---\n' + srv.log().slice(-3000));
clearInterval(watchAway);
if (sawAway) check(true, 'server marked the cut player as away while they were gone (spot held)');
else warn('never saw the cut player marked away: the SDK reconnected before a snapshot showed it, or onDrop did not fire');
check(p3.room.sessionId === sid3, 'same session id after reconnecting (no duplicate mover)');
if (!dropped) warn('SDK did not report onDrop (older/newer SDK event names?)');

await wait((SECS / 3) * 1000);
clearInterval(iv);
await wait(LAG * 4 + 400);

// everyone should agree on the game
const view = (t) => JSON.stringify({ phase: t.snap?.phase, ids: t.snap?.players?.map(p => p.id).sort(), scores: t.snap?.players?.map(p => [p.id, p.score]).sort() });
const views = all.map(view);
check(views.every(v => v === views[0]), 'all three players see the same phase, crew and scores');
const ids = host.snap?.players?.map(p => p.id) || [];
check(new Set(ids).size === ids.length && ids.length === 4, `crew is exactly 4 movers, no ghosts or duplicates (${ids.length})`);
const gaps = [...host.gaps, ...p2.gaps];
console.log(`  info  snapshot gaps for steady players under lag: p50 ${pct(gaps, 0.5)?.toFixed(0)} ms, p99 ${pct(gaps, 0.99)?.toFixed(0)} ms, avg rate ${avg([host, p2].map(t => t.gaps.length)).toFixed(0)} snaps`);
check(pct(gaps, 0.99) < 400, 'steady players: 99% of snapshot gaps under 400 ms despite jitter');
check(srv.alive(), 'server stayed up');

for (const t of all) t.room.leave().catch(() => {});
await wait(300);
proxy.close(); for (const s of sockets) { s.client.destroy(); s.upstream.destroy(); }
await srv.stop();
finish('netchaos');
