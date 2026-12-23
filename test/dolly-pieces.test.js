// A piece of furniture rides a dolly on its own: a dresser goes on either kind, and once a piece is on, no boxes go with it,
// whichever way they're loaded (tapping by them while pushing, putting a carried box on a parked dolly, an AI mover).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { handTruckPiece } from '../shared/logic.js';

const DT = 0.05;
function setup() {
  const room = new MoveRoom();
  room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ seed: 4242, dolly: true });
  const events = [];
  for (const id of ['A', 'B']) { room.clients.push({ sessionId: id, send: (t, m) => events.push({ to: id, ...m }) }); room.onJoin({ sessionId: id }, {}, { name: id, email: id + '@x.io' }); }
  room.startRound();
  while (room.phase !== 'playing') room.tick(DT);
  const a = room.players.get('A'), b = room.players.get('B');
  b.x = -100; b.z = -100;
  return { room, a, d: room.items.get('dolly'), fd: room.items.get('flatdolly'), events };
}
const tap = (room, p) => { p.pending.tapN = 1; room.tick(DT); };
const floorBoxes = (room) => [...room.items.values()].filter(i => ['standard', 'heavy', 'fragile'].includes(i.type) && i.state === 'floor');
const piece = (room, type) => { // (any house will do: if it has none, a lamp becomes one)
  const it = [...room.items.values()].find(i => i.type === type && i.state === 'floor') || [...room.items.values()].find(i => i.type === 'lamp' && i.state === 'floor');
  Object.assign(it, { type, state: 'floor', assembled: false }); return it;
};
const refused = (events) => events.some(e => e.kind === 'toast' && e.refuse);
/** a dolly out in the open yard, pushed by p */
function pushIt(room, dl, p, x = 3, z = 7) {
  Object.assign(p, { x, z, face: Math.PI / 2 }); dl.x = x + 1; dl.z = z;
  dl.state = 'pushed'; dl.pusher = p.id; if (dl.type === 'dolly') p.dolly = dl.id; else p.flatDolly = dl.id;
  room.tick(DT);
}
function park(room, dl, p, x = 3, z = 7) { dl.x = x; dl.z = z; dl.state = 'floor'; dl.pusher = null; p.x = x - 1.2; p.z = z; } // (a box at your feet is nearer than the dolly)

test('which pieces the two-wheel hand truck takes: one-mover, one-cell furniture (dresser, bookshelf, armchair)', () => {
  assert.ok(handTruckPiece('dresser') && handTruckPiece('bookshelf') && handTruckPiece('armchair'));
  for (const t of ['bed', 'couch', 'desk', 'lamp', 'tv', 'standard', 'dolly', 'houseplant']) assert.ok(!handTruckPiece(t), t);
});

test('a dresser goes on the two-wheel dolly (alone), rides to the truck and you place it yourself', () => {
  const { room, a, d } = setup();
  const dr = piece(room, 'dresser');
  pushIt(room, d, a);
  dr.x = d.x + 0.4; dr.z = d.z; tap(room, a);
  assert.deepEqual(d.stack, [dr.id]); assert.equal(dr.state, 'dolly');
  a.x = 11.2; a.z = 0; room.tick(DT);
  assert.ok(a.loadMode && a.carry === dr.id, 'placing the dresser in the truck');
  a.cursor = { gx: 0, gz: 0, rot: 0 }; a.pending.tapN = 1; room.tick(DT);
  assert.equal(dr.state, 'loaded');
});

test('a dresser goes on the furniture dolly too', () => {
  const { room, a, fd } = setup();
  const dr = piece(room, 'dresser');
  pushIt(room, fd, a);
  dr.x = a.x + 0.3; dr.z = a.z + 0.3; tap(room, a);
  assert.equal(fd.piece, dr.id); assert.equal(dr.state, 'flat');
});

test('two-wheel dolly with a dresser: a box by it is refused (toast + shake), a second tap sets the dolly down', () => {
  const { room, a, d, events } = setup();
  const dr = piece(room, 'dresser');
  pushIt(room, d, a);
  dr.x = d.x; dr.z = d.z; tap(room, a);
  assert.deepEqual(d.stack, [dr.id]);
  const box = floorBoxes(room)[0]; box.x = a.x + 0.3; box.z = a.z;
  events.length = 0; tap(room, a);
  assert.deepEqual(d.stack, [dr.id], 'no box on it');
  assert.equal(box.state, 'floor');
  assert.ok(refused(events), 'told no');
  assert.equal(a.dolly, d.id, 'still pushing it');
  tap(room, a);
  assert.equal(a.dolly, null, 'the second tap sets it down');
  assert.deepEqual(d.stack, [dr.id]);
});

test('two-wheel dolly with boxes: a dresser is refused (the boxes come off first)', () => {
  const { room, a, d, events } = setup();
  pushIt(room, d, a);
  const box = floorBoxes(room)[0]; box.x = a.x + 0.3; box.z = a.z; tap(room, a);
  assert.deepEqual(d.stack, [box.id]);
  const dr = piece(room, 'dresser'); dr.x = d.x + 0.2; dr.z = d.z;
  events.length = 0; tap(room, a);
  assert.deepEqual(d.stack, [box.id]); assert.equal(dr.state, 'floor'); assert.ok(refused(events));
});

test('furniture dolly with a piece: tapping by a box is refused, nothing is added', () => {
  const { room, a, fd, events } = setup();
  const dr = piece(room, 'dresser');
  pushIt(room, fd, a);
  dr.x = a.x + 0.3; dr.z = a.z; tap(room, a);
  assert.equal(fd.piece, dr.id);
  const box = floorBoxes(room)[0]; box.x = a.x + 0.3; box.z = a.z + 0.3;
  events.length = 0; tap(room, a);
  assert.deepEqual(fd.stack, []); assert.equal(box.state, 'floor'); assert.ok(refused(events));
  assert.equal(a.flatDolly, fd.id, 'still pushing');
});

test('carrying a box to a parked dolly with a piece on it: refused, you keep the box; a second tap sets it on the floor', () => {
  for (const kind of ['dolly', 'flatdolly']) {
    const { room, a, d, fd, events } = setup();
    const dl = kind === 'dolly' ? d : fd, dr = piece(room, 'dresser');
    park(room, dl, a);
    if (kind === 'dolly') { dr.state = 'dolly'; dr.dollyId = dl.id; dl.stack = [dr.id]; } else { dr.state = 'flat'; dr.flatId = dl.id; dl.piece = dr.id; }
    const box = floorBoxes(room)[0]; box.x = a.x; box.z = a.z; tap(room, a);
    assert.equal(a.carry, box.id, kind);
    events.length = 0; tap(room, a);
    assert.equal(a.carry, box.id, `${kind}: still holding it`);
    assert.ok(refused(events), `${kind}: told no`);
    assert.ok(!(dl.stack || []).includes(box.id), kind);
    tap(room, a);
    assert.equal(a.carry, null); assert.equal(box.state, 'floor', `${kind}: set down on the floor`);
  }
});

test('carrying a dresser to a parked, empty two-wheel dolly: it goes on; a carried piece onto boxes is refused', () => {
  const { room, a, d, events } = setup();
  park(room, d, a);
  const dr = piece(room, 'dresser'); dr.wrapped = true; dr.x = a.x; dr.z = a.z; tap(room, a);
  assert.equal(a.carry, dr.id);
  tap(room, a);
  assert.deepEqual(d.stack, [dr.id]); assert.equal(a.carry, null);
  // boxes on it: the dresser can't join them
  const r2 = setup(); park(r2.room, r2.d, r2.a);
  const box = floorBoxes(r2.room)[0]; box.state = 'dolly'; box.dollyId = 'dolly'; r2.d.stack = [box.id];
  const dr2 = piece(r2.room, 'dresser'); dr2.x = r2.a.x; dr2.z = r2.a.z; tap(r2.room, r2.a);
  assert.equal(r2.a.carry, dr2.id);
  r2.events.length = 0; tap(r2.room, r2.a);
  assert.deepEqual(r2.d.stack, [box.id]); assert.ok(refused(r2.events));
  void events;
});

test('an AI mover gets no box onto a dolly carrying a piece either (it just sets things down)', () => {
  const { room, a, d, fd } = setup();
  a.bot = true;
  for (const dl of [d, fd]) {
    const dr = piece(room, 'dresser');
    pushIt(room, dl, a);
    dr.x = dl.x; dr.z = dl.z; tap(room, a);
    assert.equal(room.dollyPiece(dl)?.id, dr.id);
    const box = floorBoxes(room)[0]; box.x = a.x + 0.3; box.z = a.z;
    tap(room, a);
    assert.equal(box.state, 'floor'); assert.ok(!(dl.stack || []).includes(box.id));
    assert.ok(!a.dolly && !a.flatDolly, 'set the dolly down');
    // and putting a carried box on the parked dolly: it lands on the floor
    park(room, dl, a);
    box.x = a.x; box.z = a.z; tap(room, a); assert.equal(a.carry, box.id);
    tap(room, a); assert.equal(a.carry, null); assert.equal(box.state, 'floor');
    dr.state = 'floor'; dl.stack = []; dl.piece = null; dr.x = -50; dr.z = -50; dl.x = -60; dl.z = -60; // out of the way of the next one
  }
});

for (const kind of ['dolly', 'flatdolly']) for (const load of kind === 'dolly' ? ['boxes'] : ['boxes', 'piece']) {
  test(`leaving while emptying the ${kind} (${load}) at the truck sets it down, within reach of the others`, async () => {
    const { room, a, d, fd } = setup(), dl = kind === 'dolly' ? d : fd, b = room.players.get('B');
    dl.state = 'pushed'; dl.pusher = 'A'; a[kind === 'dolly' ? 'dolly' : 'flatDolly'] = dl.id;
    const cargo = load === 'piece' ? [piece(room, 'dresser')] : floorBoxes(room).slice(0, 3);
    for (const it of cargo) Object.assign(it, kind === 'dolly' ? { state: 'dolly', dollyId: dl.id } : { state: 'flat', flatId: dl.id });
    if (load === 'piece') dl.piece = cargo[0].id; else dl.stack = cargo.map(i => i.id);
    Object.assign(a, { x: 11.4, z: 0, face: Math.PI / 2 });
    room.tick(DT);
    assert.ok(a.carry && a.loadMode, 'placing the first one');
    await room.onLeave({ sessionId: 'A' });
    assert.equal(dl.state, 'floor'); assert.equal(dl.pusher, null);
    for (const it of cargo) assert.ok(it.state === 'floor' || (dl.stack || []).includes(it.id) || dl.piece === it.id, 'nothing left in the leaver\'s hands');
    Object.assign(b, { x: dl.x, z: dl.z });
    assert.ok([dl.id, ...cargo.map(i => i.id)].includes(room.nearestItem(b)?.id), 'someone else can take over');
  });
}
