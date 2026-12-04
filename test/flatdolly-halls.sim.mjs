// Push a loaded furniture dolly from every downstairs room to the truck in generated houses; count the runs that get stuck.
// Used by test/flatdolly-halls.test.js; run directly for a tally:  node test/flatdolly-halls.sim.mjs bed,couch 12 -v
import { MoveRoom } from '../server/MoveRoom.js';
const DT = 0.05;
export function makeRoom(seed) {
  const room = new MoveRoom(); room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.broadcast = () => {}; room.clients = [];
  room.onCreate({ dolly: true, seed });
  room.clients.push({ sessionId: 'A', send: () => {} }); room.onJoin({ sessionId: 'A' }, {}, { name: 'Ada', email: 'a@x.io' });
  room.startRound(); room.phase = 'playing'; room.timeLeft = 1e9;
  room.twist = 'none'; room.pup = null; room.sab = null;
  return room;
}
/** a mover pushing the dolly along a mover-sized path, steering its deck at the next waypoint as a person with a stick would */
export function run(room, type, start, opts = {}) {
  const p = room.players.get('A'), fd = room.items.get('flatdolly');
  const piece = [...room.items.values()].find(i => i.type === type);
  if (!piece) return 'nopiece';
  Object.assign(piece, { state: 'flat', flatId: fd.id, carriers: [], assembled: false });
  Object.assign(fd, { piece: piece.id, stack: [], state: 'pushed', pusher: p.id, wobble: 0, rot: opts.rot || 0 });
  p.flatDolly = fd.id; p.carry = null; p.loadMode = false; p.energy = 1; p.injuries = 0;
  p.x = start.x; p.z = start.z;
  const goal = { x: 10.6, z: 0 };
  const path = room.nav.findPath({ x: p.x, z: p.z }, goal);
  if (!path) return 'nopath';
  p.face = Math.atan2(path[1].x - p.x, path[1].z - p.z); fd.face = p.face;
  // the path as segments with running length; the deck follows it (pure pursuit: aim the deck at a point a little ahead)
  const seg = []; let acc = 0;
  for (let i = 0; i + 1 < path.length; i++) { const a = path[i], b = path[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); seg.push({ a, b, l, s0: acc }); acc += l; }
  const at = (s) => { for (const g of seg) if (s <= g.s0 + g.l || g === seg[seg.length - 1]) { const k = Math.min(1, Math.max(0, (s - g.s0) / (g.l || 1))); return { x: g.a.x + (g.b.x - g.a.x) * k, z: g.a.z + (g.b.z - g.a.z) * k }; } };
  let sNow = 0, t = 0, best = -1, bestT = 0, backUntil = -1, tries = 0;
  const others = [...room.players.values()].filter(q => q !== p);
  while (t < (opts.limit || 120)) {
    p.energy = 1; p.injuredT = 0;
    for (const q of others) { q.x = -100; q.z = -100; }
    // where along the path the deck is (never going backwards more than a little)
    let bs = sNow, bd = 1e9;
    for (const g of seg) {
      if (g.s0 + g.l < sNow - 1) continue;
      const dx = g.b.x - g.a.x, dz = g.b.z - g.a.z, k = Math.max(0, Math.min(1, ((fd.x - g.a.x) * dx + (fd.z - g.a.z) * dz) / ((g.l * g.l) || 1)));
      const d = Math.hypot(g.a.x + dx * k - fd.x, g.a.z + dz * k - fd.z);
      if (d < bd - 1e-6 && g.s0 + k * g.l <= sNow + 3) { bd = d; bs = g.s0 + k * g.l; }
    }
    sNow = Math.max(sNow, bs);
    // a person who gets wedged backs off a step and tries a different line (the path cuts corners a mover fits round)
    if (opts.retry !== false && t - bestT > 2.5 && t >= backUntil + 2.5 && t - bestT < 7.5) { backUntil = t + 0.6; tries++; }
    const look = [opts.look || 1.2, 0.6, 2.0][tries % 3];
    const w = at(sNow + look), dx = w.x - fd.x, dz = w.z - fd.z, d = Math.hypot(dx, dz) || 1;
    p.in.mx = dx / d; p.in.mz = dz / d;
    if (t < backUntil) { p.in.mx = -Math.sin(p.face); p.in.mz = -Math.cos(p.face); }
    room.tick(DT); t += DT;
    if (p.loadMode) return 'ok';
    if (!p.flatDolly) return 'lost';
    if (sNow > best + 0.05) { best = sNow; bestT = t; }
    if (t - bestT > 8) return `stuck@${p.x.toFixed(1)},${p.z.toFixed(1)} s ${sNow.toFixed(1)}/${acc.toFixed(1)}`;
  }
  return 'timeout';
}
/** every downstairs room (not halls/stairs) of each seed: { ok, stuck, ..., fails: [...] } */
export function tally(types, seeds, opts = {}) {
  const out = { runs: 0, ok: 0, fails: [] };
  for (const type of types) for (const seed of seeds) {
    const lv = makeRoom(seed).level;
    const rooms = lv.rooms.filter(r => r.role !== 'hall' && r.role !== 'stairs' && (r.storey || 0) === 0 && r.x1 < 9);
    for (const r of rooms) {
      const c = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
      if (lv.hitsWall(c.x, c.z, 0.6)) continue;
      const room = makeRoom(seed);
      const res = run(room, type, c, opts);
      if (res === 'nopath' || res === 'nopiece') continue;
      out.runs++;
      if (res === 'ok') out.ok++; else out.fails.push(`${type} seed ${seed} ${r.name}: ${res}`);
    }
  }
  return out;
}
if (process.argv[1]?.endsWith('flatdolly-halls.sim.mjs')) {
  const types = (process.argv[2] || 'bed,couch,dresser').split(',');
  const seeds = Array.from({ length: +(process.argv[3] || 12) }, (_, i) => 1000 + i * 37);
  const r = tally(types, seeds, { rot: process.argv.includes('--side') ? 1 : 0 });
  if (process.argv.includes('-v')) for (const f of r.fails) console.log(f);
  console.log(`${r.ok}/${r.runs} reached the truck`);
}
