// The furniture dolly in real houses: a loaded dolly gets from every downstairs room to the truck through standard hallways
// and doors (corners included), walls still count, and a piece can ride long-ways or sideways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tally, makeRoom } from './flatdolly-halls.sim.mjs';
import { flatLoadDims, flatTurns } from '../shared/logic.js';

const SEEDS = Array.from({ length: 8 }, (_, i) => 1000 + i * 37);
const DT = 0.05;

test('a loaded furniture dolly gets from every downstairs room to the truck (bed, couch, dresser, long-ways)', () => {
  const r = tally(['bed', 'couch', 'dresser'], SEEDS);
  assert.ok(r.runs > 100, `runs ${r.runs}`);
  assert.ok(r.ok / r.runs >= 0.97, `${r.ok}/${r.runs} reached the truck:\n${r.fails.join('\n')}`);
});

test('walls still count: a bed turned sideways (3 m across) does not get down 2 m hallways', () => {
  const long = tally(['bed'], SEEDS), side = tally(['bed'], SEEDS, { rot: 1 });
  assert.ok(side.ok / side.runs < 0.6, `sideways ${side.ok}/${side.runs}`);
  assert.ok(long.ok > side.ok + 10, `long-ways ${long.ok} vs sideways ${side.ok}`);
});

/** a mover pushing the furniture dolly (loaded with `type`, if given) at (x, z), facing `face` */
function rig(type, x = 3, z = 7, face = Math.PI / 2) {
  const room = makeRoom(4242), p = room.players.get('A'), fd = room.items.get('flatdolly');
  const events = []; room.clients = [{ sessionId: 'A', send: (t, m) => events.push(m) }];
  for (const q of room.players.values()) if (q !== p) { q.x = -100; q.z = -100; }
  const pc = type && [...room.items.values()].find(i => i.type === type);
  if (pc) Object.assign(pc, { state: 'flat', flatId: fd.id, carriers: [], assembled: false });
  Object.assign(fd, { piece: pc?.id || null, stack: [], state: 'pushed', pusher: p.id, wobble: 0, rot: 0 });
  Object.assign(p, { flatDolly: fd.id, x, z, face, carry: null, loadMode: false });
  room.tick(DT);
  return { room, p, fd, pc, events };
}
const push = (room, p, mx, mz, secs) => { for (let t = 0; t < secs; t += DT) { p.in.mx = mx; p.in.mz = mz; p.energy = 1; room.tick(DT); } p.in.mx = 0; p.in.mz = 0; };

test('pushed into a wall, the dolly and its load stop (and slide along it); nothing ends up inside the wall', () => {
  const { room, p, fd } = rig('couch', -2, 3, -Math.PI / 2); // in the house, heading for a wall
  const L = room.level;
  for (const [mx, mz] of [[-1, 0], [-0.7, 0.7], [0, -1], [1, 0], [-0.7, -0.7]]) {
    push(room, p, mx, mz, 4);
    assert.ok(!L.hitsWall(p.x, p.z, 0.44), `the mover is clear of walls (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
    assert.ok(!L.hitsWall(fd.x, fd.z, 0.39), `the deck is clear of walls (${fd.x.toFixed(2)}, ${fd.z.toFixed(2)})`);
  }
});

test('the dolly swings round toward the stick over a few ticks, not in one snap', () => {
  const { room, p } = rig('bed', 3, 7, 0);
  p.in.mx = 1; p.in.mz = 0; room.tick(DT);
  assert.ok(p.face > 0.1 && p.face < Math.PI / 2 - 0.1, `one tick: ${p.face.toFixed(2)}`);
  push(room, p, 1, 0, 0.5);
  assert.ok(Math.abs(p.face - Math.PI / 2) < 0.05, `half a second: ${p.face.toFixed(2)}`);
});

test('a full load still spills when swung round sharply at speed', () => {
  const { room, p, fd } = rig(null, 3, 7);
  const boxes = [...room.items.values()].filter(i => ['standard', 'heavy'].includes(i.type) && i.state === 'floor').slice(0, 4);
  for (const b of boxes) { b.state = 'flat'; b.flatId = fd.id; fd.stack.push(b.id); }
  for (let k = 0; k < 40 && fd.stack.length === 4; k++) push(room, p, k % 2 ? 1 : 0, k % 2 ? 0 : 1, 0.25); // zig-zag flat out
  assert.ok(fd.stack.length < 4, 'a box slid off');
});

test('rotate: a bed goes sideways on open floor and back; in a hallway there is no room to turn it', () => {
  assert.deepEqual(flatLoadDims('bed', 0), [3, 1]); assert.deepEqual(flatLoadDims('bed', 1), [1, 3]);
  assert.ok(flatTurns('bed') && flatTurns('couch') && !flatTurns('dresser'));
  const { room, p, fd, events } = rig('bed', 5, 7, Math.PI / 2); // the open yard
  const reach0 = room.flatReach(fd);
  p.pending.rotN = 1; room.tick(DT);
  assert.equal(fd.rot, 1, 'sideways');
  assert.ok(room.flatReach(fd) < reach0, 'the deck sits closer: the bed is short along the push now');
  assert.equal(room.snapshot().items.find(i => i.id === 'flatdolly').rot, 1, 'clients see it');
  p.pending.rotN = 1; room.tick(DT);
  assert.equal(fd.rot, 0, 'long-ways again');
  // in a 2 m hallway, heading along it: no room
  const hall = room.level.rooms.find(r => r.role === 'hall' && (r.storey || 0) === 0 && Math.max(r.x1 - r.x0, r.z1 - r.z0) > 8);
  const alongX = hall.x1 - hall.x0 > hall.z1 - hall.z0;
  const cx = (hall.x0 + hall.x1) / 2, cz = (hall.z0 + hall.z1) / 2;
  Object.assign(p, { x: cx, z: cz, face: alongX ? Math.PI / 2 : 0 });
  if (room.flatBlocked(p, fd)) return; // (a door right here: skip the hallway half)
  events.length = 0;
  p.pending.rotN = 1; room.tick(DT);
  assert.equal(fd.rot, 0, 'still long-ways');
  assert.ok(events.some(e => e.kind === 'toast' && e.refuse && /no room to turn/i.test(e.text)), 'told why');
});

test('a long piece goes into the truck when its deck reaches the ramp (the truck lip doesn\'t hold it back)', () => {
  const { room, p, fd, pc } = rig('couch', 7.6, 0, Math.PI / 2);
  push(room, p, 1, 0, 1.5);
  assert.ok(p.loadMode && p.carry === pc.id, `placing the couch (mover at ${p.x.toFixed(2)})`);
  assert.equal(fd.state, 'parked');
});
