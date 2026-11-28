// Sabotage balance: N headless games of six AI movers. node tools/sabsim.mjs [N=200] [difficulty=normal] [firstSeed=1]
// Prints the crew's win rate, how the saboteurs win, and how long games run (simulated minutes).
import { MoveRoom } from '../server/MoveRoom.js';

const N = +(process.argv[2] || 200), difficulty = process.argv[3] || 'normal', first = +(process.argv[4] || 1);
const DT = 0.05, CAP = 30 * 60;

function play(seed) {
  const room = new MoveRoom();
  room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ game: 'sabotage', crew: 6 });
  room.difficulty = difficulty;
  room.seedOverride = seed; room.newLevel(); room.resetWorld();
  for (let i = 0; i < 6; i++) room.addBot();
  for (const b of room.bots.values()) b.setDifficulty?.(difficulty);
  room.seedOverride = seed; room.startRound();
  for (let i = 0; i < 80 && room.phase !== 'playing'; i++) room.tick(DT);
  let t = 0, meetings = 0, wasMeeting = false;
  while (t < CAP && room.phase !== 'results') {
    room.tick(DT); t += DT;
    const m = room.phase === 'meeting'; if (m && !wasMeeting) meetings++; wasMeeting = m;
  }
  const r = room.results;
  const why = !r ? 'unfinished' : /caught/.test(r.reason) ? 'caught' : /broken/.test(r.reason) ? 'broken'
    : /outnumber/.test(r.reason) ? 'outnumber' : /inspection/i.test(r.reason) ? 'inspection' : 'drove off';
  const ps = [...room.players.values()];
  if (!r) { // what's holding it up
    const out = [...room.items.values()].filter(i => i.state !== 'loaded' && !['flatstack', 'padcrate', 'breaker', 'dolly', 'flatdolly', 'flatbox'].includes(i.type));
    console.log(`  unfinished seed ${seed}: out ${out.map(i => `${i.type}@${i.x.toFixed(0)},${i.z.toFixed(0)}${i.tell ? '/' + i.tell : ''}`).join(' ')} | bots ${[...room.bots.values()].map(b => `${b.p.name}${b.p.saboteur ? '*' : ''}:${b.branch}${b.p.carry ? '+' + room.items.get(b.p.carry)?.type : ''}`).join(' ')} | quota ${[...room.sab.quota.values()].reduce((a, b) => a + b, 0)}`);
  }
  return { winner: r?.winners || 'none', why, min: t / 60, meetings, sabotages: room.sab.history.length,
    ghosts: ps.filter(p => p.ghost).length, out: ps.filter(p => p.out).length, lost: room.sab.lostValue / room.sab.houseValue };
}

const games = [];
const t0 = Date.now();
for (let i = 0; i < N; i++) games.push(play(first + i * 7919));
const pct = (n, d = N) => `${Math.round((100 * n) / (d || 1))}%`;
const crew = games.filter(g => g.winner === 'crew'), sabs = games.filter(g => g.winner === 'saboteur');
const by = (list) => Object.entries(list.reduce((a, g) => ((a[g.why] = (a[g.why] || 0) + 1), a), {})).map(([k, v]) => `${k} ${v} (${pct(v, list.length)})`).join(', ');
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
console.log(`${N} games, ${difficulty}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`crew wins ${pct(crew.length)} — ${by(crew)}`);
console.log(`saboteurs win ${pct(sabs.length)} — ${by(sabs)}`);
const other = games.filter(g => !['crew', 'saboteur'].includes(g.winner));
if (other.length) console.log(`unfinished ${other.length}`);
console.log(`length: median ${med(games.map(g => g.min)).toFixed(1)} min (p10 ${med(games.map(g => g.min).sort((a, b) => a - b).slice(0, Math.ceil(N / 5))).toFixed(1)}, max ${Math.max(...games.map(g => g.min)).toFixed(1)})`);
console.log(`per game: ${avg(games.map(g => g.sabotages)).toFixed(1)} sabotages, ${avg(games.map(g => g.meetings)).toFixed(1)} meetings, ${avg(games.map(g => g.ghosts)).toFixed(2)} crew ghosted, ${avg(games.map(g => g.out)).toFixed(2)} saboteurs out, lost ${pct(avg(games.map(g => g.lost)) * 100, 100)}`);
