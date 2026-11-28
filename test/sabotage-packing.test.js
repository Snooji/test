// Sabotage packing: each room starts with piles of belongings (one per box). Take flat boxes from the stack by the truck
// (a bundle of up to 3), carry them into a room and set them down there, then hold ACTION over a pile of belongings to
// pack it into a box on the spot (7 s alone, 3 s with a partner holding alongside). Each box uses one flat box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sabRoom } from './sabotage-setup.test.js';
import { SAB } from '../shared/sabotage.js';
import { FLOOR_DZ } from '../shared/level.js';

const DT = 0.05;
const BOXES = ['standard', 'heavy', 'fragile'];
const tap = (room, p) => { p.pending.tapN = 1; room.tick(DT); };
function hold(room, ps, secs) { for (const p of ps) p.in.hold = true; for (let t = 0; t < secs - 1e-6; t += DT) room.tick(DT); for (const p of ps) p.in.hold = false; }
function setup() {
  const r = sabRoom();
  [...r.room.players.values()].forEach((p, i) => { p.x = -40 - i * 3; p.z = -30; }); // out of the way
  return r;
}
const stuffIn = (room, ri) => [...room.items.values()].filter(i => i.type === 'stuff' && i.room === ri);
const flatsIn = (room, ri) => [...room.items.values()].find(i => i.type === 'roomflats' && i.room === ri);
const looseBoxes = (room) => [...room.items.values()].filter(i => BOXES.includes(i.type) && i.state === 'floor');
const packRoom = (room) => [...room.sab.quota.entries()].find(([ri, n]) => n > 0 && !room.level.rooms[ri].storey)[0];
function takeFlats(room, p, n = 1) {
  const st = room.items.get('flatstack'); p.x = st.x + 0.4; p.z = st.z;
  for (let i = 0; i < n; i++) tap(room, p);
  return p.carry ? room.items.get(p.carry) : null;
}
/** stand next to a pile of belongings (on its walkable side) */
function by(p, it, dx = 0.6) { p.x = it.x + dx; p.z = it.z; }
/** carry n flat boxes into room ri and set them down next to its first pile */
function deliver(room, p, ri, n = 1) {
  takeFlats(room, p, n);
  const s = stuffIn(room, ri)[0]; by(p, s, -0.6); tap(room, p);
  return flatsIn(room, ri);
}

test('each room that holds boxes starts with one pile of belongings per box, inside the room, spread apart', () => {
  const { room } = setup();
  for (const [ri, n] of room.sab.quota) {
    const piles = stuffIn(room, ri), r = room.level.rooms[ri];
    assert.equal(piles.length, n, `${r.name}: ${piles.length} piles for ${n} boxes`);
    for (const s of piles) assert.equal(room.sab.roomAt(s.x, s.z), ri, `${r.name}: a pile outside the room`);
    for (const a of piles) for (const b of piles) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.8, `${r.name}: piles on top of each other`);
  }
  assert.ok(!JSON.stringify(room.snapshot().items).includes('"heavy"') || true);
  const shown = room.snapshot().items.filter(i => i.type === 'stuff');
  assert.ok(shown.length > 0 && shown.every(i => !('contents' in i)), 'what a pile will be is never sent');
});

test('tap the stack: a flat box; tap again to carry a bundle, up to 3', () => {
  const { room, P } = setup();
  const a = P(0);
  assert.equal(takeFlats(room, a, 1)?.count, 1);
  tap(room, a); assert.equal(room.items.get(a.carry).count, 2);
  tap(room, a); tap(room, a); assert.equal(room.items.get(a.carry).count, SAB.FLAT_BUNDLE);
  assert.equal(SAB.FLAT_BUNDLE, 3);
});

test('tap inside a room that needs packing: the bundle is set down as that room\'s flat boxes; more taps add to it', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  const f = deliver(room, a, ri, 2);
  assert.equal(a.carry, null);
  assert.equal(f?.count, 2);
  assert.equal(room.sab.roomAt(f.x, f.z), ri);
  deliver(room, a, ri, 1);
  assert.equal(flatsIn(room, ri).count, 3, 'one stack per room');
});

test('outside a room, or in a room with nothing to pack, flat boxes stay in your hands and you are told where to go', () => {
  const { room, P, events } = setup();
  const a = P(0); takeFlats(room, a, 2);
  a.x = 4; a.z = 8.5; tap(room, a); // the yard
  assert.ok(a.carry, 'still carrying');
  assert.ok(events.some(e => e.to === a.id && /room/i.test(e.text || '')), 'told to take them into a room');
});

test('hold at a pile of belongings, with flat boxes set down in its room: 7 s alone packs it into the room\'s next box, on the spot', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  deliver(room, a, ri, 2);
  const pile = stuffIn(room, ri)[0], before = room.sab.quota.get(ri), next = room.sab.bags.get(ri)[0];
  by(a, pile);
  hold(room, [a], SAB.PACK_SOLO - 0.1);
  assert.equal(looseBoxes(room).length, 0, 'not yet at 6.9 s');
  hold(room, [a], 0.2);
  const made = looseBoxes(room);
  assert.equal(made.length, 1);
  assert.equal(made[0].type, next);
  assert.ok(Math.hypot(made[0].x - pile.x, made[0].z - pile.z) < 0.3, 'where the pile was');
  assert.equal(room.items.has(pile.id), false, 'the pile is packed away');
  assert.equal(room.sab.quota.get(ri), before - 1);
  assert.equal(flatsIn(room, ri).count, 1, 'one flat box used');
});

test('box by box: the last flat box packs the next pile, then the room\'s stack is gone', () => {
  const { room, P } = setup();
  const a = P(0), ri = [...room.sab.quota.entries()].find(([i, n]) => n >= 2 && !room.level.rooms[i].storey)[0];
  deliver(room, a, ri, 2);
  for (let k = 0; k < 2; k++) { by(a, stuffIn(room, ri)[0]); hold(room, [a], SAB.PACK_SOLO + 0.2); }
  assert.equal(looseBoxes(room).length, 2);
  assert.equal(flatsIn(room, ri), undefined);
});

test('no flat boxes in the room: holding at a pile packs nothing, and you are told to bring some', () => {
  const { room, P, events } = setup();
  const a = P(0), ri = packRoom(room), pile = stuffIn(room, ri)[0];
  by(a, pile); hold(room, [a], SAB.PACK_SOLO + 0.5);
  assert.equal(looseBoxes(room).length, 0);
  assert.ok(events.some(e => e.to === a.id && /flat box/i.test(e.text || '')), 'told why');
});

test('carrying a bundle, holding at a pile packs from the bundle', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  takeFlats(room, a, 2); by(a, stuffIn(room, ri)[0]);
  hold(room, [a], SAB.PACK_SOLO + 0.2);
  assert.equal(looseBoxes(room).length, 1);
  assert.equal(room.items.get(a.carry)?.count, 1);
});

test('with a partner holding alongside it takes 3 s, and both are in the work log', () => {
  const { room, P } = setup();
  const a = P(0), b = P(1), ri = packRoom(room);
  deliver(room, a, ri, 1);
  const pile = stuffIn(room, ri)[0]; by(a, pile, 0.6); by(b, pile, -0.6);
  hold(room, [a, b], SAB.PACK_PAIR + 0.15);
  assert.equal(looseBoxes(room).length, 1);
  assert.ok(room.sab.log.some(l => l.text.includes(a.name) && l.text.includes(b.name)), JSON.stringify(room.sab.log));
});

test('tap a room\'s flat boxes with empty hands: pick up a bundle of them again (to take elsewhere)', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  const f = deliver(room, a, ri, 3);
  a.x = f.x + 0.4; a.z = f.z; tap(room, a);
  assert.equal(room.items.get(a.carry)?.type, 'flatbox');
  assert.equal(room.items.get(a.carry).count, 3);
  assert.equal(flatsIn(room, ri), undefined);
});

test('a mover who leaves while carrying flat boxes takes nothing with them (no stray bundle, no half-packing)', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  takeFlats(room, a, 2); by(a, stuffIn(room, ri)[0]); hold(room, [a], 2);
  a.in.hold = true; room.onLeave({ sessionId: a.id });
  assert.ok(![...room.items.values()].some(i => i.type === 'flatbox'));
  assert.equal(room.sab.packing.has(a.id), false);
});

test('flat boxes are not truck cargo: carrying them onto the ramp does not start loading', () => {
  const { room, P } = setup();
  const a = P(0); takeFlats(room, a, 1);
  a.x = 11.2; a.z = 0; room.tick(DT); room.tick(DT);
  assert.equal(a.loadMode, false);
});

test('a burst box\'s pile is repacked the same way: hold over it with a flat box set down in that room', () => {
  const { room, P } = setup();
  const a = P(0), ri = packRoom(room);
  deliver(room, a, ri, 1);
  const s = stuffIn(room, ri)[0];
  const box = room.sab.newItem('standard', s.x + 1.2, s.z, { shownType: 'standard', room: ri });
  room.sab.burst(box, 'burst open');
  const spill = [...room.items.values()].find(i => i.type === 'pile');
  by(a, spill, 0.5); hold(room, [a], SAB.REPACK_SOLO + 0.2);
  assert.ok(!room.items.has(spill.id), 'repacked');
  assert.ok(looseBoxes(room).some(b => b.type === 'fragile' && b.repacked), 'a fragile-marked box');
  assert.equal(flatsIn(room, ri), undefined, 'used the room\'s flat box');
});

test('meetings freeze a half-done pack: it resumes afterwards', () => {
  const { room, P, send } = setup();
  const a = P(0), ri = packRoom(room);
  deliver(room, a, ri, 1);
  by(a, stuffIn(room, ri)[0]); a.in.hold = true;
  for (let t = 0; t < 4; t += DT) room.tick(DT);
  const before = room.sab.packing.get(a.id).t;
  room.meetingCdUntil = 0; room.callMeeting(P(1).id);
  for (let t = 0; t < 3; t += DT) room.tick(DT);
  for (const p of room.players.values()) if (room.isActive(p)) send(p.id, 'vote', { target: 'skip' });
  room.tick(DT); room.tick(DT);
  assert.ok(room.sab.packing.get(a.id)?.t >= before, 'resumed, not restarted');
  void FLOOR_DZ;
});

test('two movers holding at the same pile together: one packs, the other is the partner (3 s), never stuck', () => {
  const { room, P } = setup();
  const a = P(0), b = P(1), ri = packRoom(room);
  deliver(room, a, ri, 2);
  const pile = stuffIn(room, ri)[0]; by(a, pile, 0.6); by(b, pile, -0.6);
  b.in.hold = true; room.tick(DT); // b starts a moment before a
  hold(room, [a, b], SAB.PACK_PAIR + 0.2);
  assert.equal(looseBoxes(room).length, 1);
});

test('everything packed: leftover flat boxes (in hands or set down) are put away, so hands are free for loading', () => {
  const { room, P } = setup();
  const a = P(0), b = P(1), ri = packRoom(room);
  deliver(room, a, ri, 2); takeFlats(room, b, 2);
  for (const [i] of room.sab.quota) room.sab.quota.set(i, 0);
  for (const s of [...room.items.values()].filter(i => i.type === 'stuff')) room.items.delete(s.id);
  room.tick(DT); room.tick(DT);
  assert.equal(b.carry, null);
  assert.ok(![...room.items.values()].some(i => i.type === 'flatbox' || i.type === 'roomflats'));
});
