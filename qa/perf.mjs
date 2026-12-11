// Virtual CPU + RAM test: how many live rooms one small server box holds.
// node qa/perf.mjs            defaults: 512 MB heap cap, slow (efficiency-core) CPU, steps 5,15,30 rooms, 20 s each
// env: RAM_MB=512  CPU=slow|normal  STEPS=5,15,30  SECS=20
// Each room = 1 real WebSocket player sending input at 20 Hz + 3 AI movers (the solo mode), so a step of 30 rooms
// is 120 movers. Joins stay under the server's 40-per-minute limit. Passes when the server stays up, fits in RAM,
// and still delivers snapshots on time at the top step.
import { Client } from '@colyseus/sdk';
import { startServer, signup, track, procStats, wait, pct, avg, check, warn, finish, until } from './lib.mjs';

const RAM_MB = Number(process.env.RAM_MB) || 512;
const SLOW = (process.env.CPU || 'slow') === 'slow';
const STEPS = (process.env.STEPS || '5,15,30').split(',').map(Number);
const SECS = Number(process.env.SECS) || 20;
if (STEPS.at(-1) > 38) { console.error('STEPS above 38 rooms would trip the 40 joins/minute limit'); process.exit(2); }

console.log(`perf: heap cap ${RAM_MB} MB, CPU ${SLOW ? 'slow (efficiency cores)' : 'normal'}, steps ${STEPS.join(' → ')} rooms × ${SECS}s`);
const srv = await startServer({ ramMB: RAM_MB, slowCpu: SLOW });
const gate = await signup(srv.base, 'Perf');
const players = [];
let inputs = null;
const rows = [];

async function openRoom(i) {
  const room = await new Client(srv.ws).create('move', { ...gate, name: 'P' + i });
  const t = track(room);
  room.send('difficulty', { level: 'hard' });
  for (let k = 0; k < 3; k++) room.send('addBot');
  room.send('mode', { mode: '5min' });
  await wait(100);
  room.send('start');
  players.push(t);
}

try {
  for (const target of STEPS) {
    while (players.length < target) await openRoom(players.length);
    await until(() => players.every(p => p.snap?.phase === 'playing'), 8000);
    if (!inputs) inputs = setInterval(() => {
      const now = performance.now();
      for (const p of players) p.room.send('input', { mx: Math.sin(now / 700 + p.snaps), mz: Math.cos(now / 900), hold: false, tapN: 0, dashN: 0, rotN: 0 });
    }, 50);
    for (const p of players) { p.snaps = 0; p.gaps = []; p.last = 0; }
    const samples = [];
    const t0 = performance.now();
    for (let s = 0; s < SECS && srv.alive(); s++) { await wait(1000); samples.push(procStats(srv.pid)); }
    const secs = (performance.now() - t0) / 1000;
    const rates = players.map(p => p.snaps / secs);
    const gaps = players.flatMap(p => p.gaps);
    const playing = players.filter(p => p.snap?.phase === 'playing').length;
    rows.push({ rooms: target, movers: target * 4, playing, cpuAvg: avg(samples.map(s => s.cpu)).toFixed(0) + '%', cpuMax: Math.max(...samples.map(s => s.cpu)).toFixed(0) + '%',
      rssMaxMB: Math.max(...samples.map(s => s.rssMB)).toFixed(0), snapsPerSec: avg(rates).toFixed(1), minSnapsPerSec: Math.min(...rates).toFixed(1),
      gapP95ms: pct(gaps, 0.95)?.toFixed(0), gapP99ms: pct(gaps, 0.99)?.toFixed(0) });
    if (!srv.alive()) break;
  }
} catch (e) { console.log('  error: ' + e.message); }
clearInterval(inputs);
console.table(rows);

const top = rows.at(-1), first = rows[0];
check(srv.alive(), 'server stayed up the whole test' + (srv.alive() ? '' : ` (exit ${JSON.stringify(srv.exited())}; ${srv.log().slice(-300)})`));
if (top) {
  check(top.rooms === STEPS.at(-1), `reached the top step (${STEPS.at(-1)} rooms)`);
  check(Number(top.rssMaxMB) < RAM_MB * 0.9, `memory ${top.rssMaxMB} MB fits a ${RAM_MB} MB box (under 90%)`);
  check(Number(top.snapsPerSec) >= Number(first.snapsPerSec) * 0.85, `snapshot rate held at the top step (${top.snapsPerSec}/s vs ${first.snapsPerSec}/s at ${first.rooms} rooms)`);
  check(Number(top.gapP99ms) < 250, `99% of snapshot gaps under 250 ms (got ${top.gapP99ms} ms)`);
  if (Number(top.cpuAvg.replace('%', '')) > 80) warn(`average CPU ${top.cpuAvg} of one core at ${top.rooms} rooms: little headroom left`);
  const perRoom = Number(top.cpuAvg.replace('%', '')) / top.rooms; // includes the idle server, so slightly pessimistic
  if (perRoom > 0) console.log(`  info  about ${perRoom.toFixed(1)}% of a core per room → roughly ${Math.floor(70 / perRoom)} rooms per vCPU at 70% load`);
}

// Leak check: everyone leaves; the room count must drop to 0 and memory should settle.
for (const p of players) p.room.leave().catch(() => {});
await wait(4000);
const h = await fetch(srv.base + '/health').then(r => r.json()).catch(() => null);
check(h && h.rooms === 0, `all rooms closed after everyone left (rooms=${h?.rooms})`);
if (h && top && h.rssMB > Number(top.rssMaxMB)) warn(`memory still growing after rooms closed (${h.rssMB} MB)`);
await srv.stop();
finish('perf');
