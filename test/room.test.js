import test from 'node:test';
import assert from 'node:assert/strict';
import { rankedKey } from '../shared/logic.js';
import { MoveRoom } from '../server/MoveRoom.js';
import { ITEM_TYPES } from '../shared/logic.js';

function makeRoom(opts = { level: 'classic' }) {
  const room = new MoveRoom();
  const handlers = {};
  const events = [];
  room.onMessage = (type, fn) => { handlers[type] = fn; };
  room.setSimulationInterval = () => {};
  room.broadcast = (type, msg) => { if (type === 'evt') events.push(msg); if (type === 'chat') events.push({ kind: 'chat', ...msg }); };
  room.clients = [];
  room.onCreate({ dolly: false, ...opts }); // most tests run without the dolly
  const join = (id, name) => {
    room.clients.push({ sessionId: id, send: (t, m) => events.push({ ...m, to: id }) });
    room.onJoin({ sessionId: id }, {}, { name, email: name + '@x.io' });
    return room.players.get(id);
  };
  const send = (id, type, msg) => {
    if (type === 'start' && !room.noAutoReady && room.phase === 'lobby') for (const p of room.players.values()) if (!p.bot && p.id !== room.hostId) p.ready = true;
    handlers[type]({ sessionId: id }, msg);
    if (type === 'start') for (let i = 0; i < 80 && room.phase === 'countdown'; i++) room.tick(0.05); // skip 3-2-1
  };
  return { room, join, send, events };
}

// carry an item straight into load mode at a chosen cell and drop it
function load(room, p, itemId, gx, gz) {
  const it = room.items.get(itemId);
  it.state = 'carried'; it.carriers = [p.id]; p.carry = it.id;
  p.loadMode = true; p.cursor = { gx, gz, rot: 0 };
  room.dropIntoTruck(p, it);
  return it;
}
const firstOf = (room, type) => [...room.items.values()].find(i => i.type === type && i.state === 'floor').id;

test('loading scores, heavy-on-fragile breaks, correct callout strikes culprit', () => {
  const { room, join, send, events } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy'); // 3 movers: meetings need someone else to accuse
  send('A', 'start');
  assert.equal(room.phase, 'playing');

  const f = load(room, a, firstOf(room, 'fragile'), 0, 0);
  assert.equal(f.state, 'loaded');
  assert.equal(a.score, 15);

  load(room, b, firstOf(room, 'heavy'), 0, 0);
  assert.equal(room.breaks.length, 1);
  assert.equal(f.state, 'floor', 'broken box respawned in the house');
  assert.equal(a.score, 0, 'fragile loader loses its points');
  assert.equal(b.score, 20);
  assert.ok(events.some(e => e.kind === 'crunch'));

  send('A', 'callout');
  assert.equal(room.phase, 'meeting');
  send('A', 'vote', { target: 'B' });
  send('B', 'vote', { target: 'A' });
  send('C', 'vote', { target: 'skip' }); // B 1, A 1, skip 1: a tie, so the caller's vote (B) wins
  room.tick(0.05);
  assert.equal(room.phase, 'playing');
  assert.equal(b.strikes, 1);
  assert.equal(b.score, 5);
  assert.equal(room.breaks[0].resolved, true);
});

test('wrong accusation penalizes caller; two strikes = off the truck', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'), c = join('C', 'Cy');
  send('A', 'start');
  load(room, a, firstOf(room, 'fragile'), 1, 1);
  load(room, b, firstOf(room, 'heavy'), 1, 1); // B is culprit
  for (let i = 0; i < 2; i++) {
    if (i) { // a meeting per crunch, and 30 s of work in between
      send('C', 'callout');
      assert.equal(room.phase, 'playing', 'no second meeting about the same crunch, right away');
      room.elapsed += 31;
      load(room, a, firstOf(room, 'fragile'), 2, 2);
      load(room, b, firstOf(room, 'heavy'), 2, 2); // a new crunch
    }
    send('C', 'callout');
    assert.equal(room.phase, 'meeting');
    for (const id of ['A', 'B', 'C']) send(id, 'vote', { target: 'A' }); // A is innocent
    room.tick(0.05);
  }
  assert.equal(c.strikes, 2);
  assert.equal(c.out, true);
  assert.equal(c.score, -30);
  // eliminated movers cannot call meetings
  send('C', 'callout');
  assert.equal(room.phase, 'playing');
});

test('unwrapped lamp shatters; unwrapped couch is scuffed for half', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  const lamp = load(room, a, firstOf(room, 'lamp'), 2, 3);
  assert.equal(room.breaks.length, 1);
  assert.equal(lamp.state, 'floor', 'respawned');
  assert.equal(a.score, 0);
  load(room, a, firstOf(room, 'couch'), 0, 0);
  assert.equal(a.score, 35);
});

test('full column refuses drop and keeps item carried', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  const stds = [...room.items.values()].filter(i => i.type === 'standard');
  for (let i = 0; i < 4; i++) load(room, a, stds[i].id, 2, 2);
  const it = load(room, a, stds[4].id, 2, 2);
  assert.equal(it.state, 'carried');
  assert.equal(a.carry, it.id);
});

test('disconnect mid-carry drops item to floor', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  const it = room.items.get(firstOf(room, 'standard'));
  it.state = 'carried'; it.carriers = ['A']; a.carry = it.id;
  room.onLeave({ sessionId: 'A' });
  assert.equal(it.state, 'floor');
  assert.equal(it.carriers.length, 0);
});

test('late joiner during a round spectates', () => {
  const { room, join, send } = makeRoom();
  join('A', 'Ada');
  send('A', 'start');
  const late = join('L', 'Late');
  assert.equal(late.spectator, true);
});

test('round ends on timeout with winner among non-eliminated', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  load(room, a, firstOf(room, 'standard'), 0, 0);
  room.timeLeft = 0.01;
  room.tick(0.05);
  driveAway(room);
  assert.equal(room.phase, 'results');
  assert.equal(room.results.winnerId, 'A');
});

test('releasing a team carry next to a wall never leaves a carrier stuck inside it', async () => {
  const { hitsWall } = await import('../shared/world.js');
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.state = 'carried'; couch.carriers = ['A', 'B']; a.carry = b.carry = couch.id;
  couch.x = -1.3; couch.z = -9; // right next to the house's outer wall at x=0
  a.x = couch.x - 0.95; a.z = couch.z; b.x = couch.x + 0.95; b.z = couch.z; // B is inside the wall
  assert.ok(hitsWall(b.x, b.z, 0.45), 'precondition: B overlaps the wall');
  room.releaseCarry(a);
  for (const p of [a, b]) assert.equal(hitsWall(p.x, p.z, 0.45), false, `${p.name} stuck in wall at ${p.x},${p.z}`);
});

test('round starts with a 3-2-1 countdown where nobody can move', () => {
  const { room, join } = makeRoom();
  const a = join('A', 'Ada');
  room.startRound();
  assert.equal(room.phase, 'countdown');
  a.in.mx = 1; const x0 = a.x;
  room.tick(0.5);
  assert.equal(a.x, x0);
  for (let i = 0; i < 60; i++) room.tick(0.05);
  assert.equal(room.phase, 'playing');
});

test('movers spawn spread out, not stacked', () => {
  const { room, join } = makeRoom();
  const ps = ['A', 'B', 'C', 'D'].map(id => join(id, id));
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
    assert.ok(Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z) > 1.5);
});

test('solo mode fills the crew with 3 AI movers at the chosen difficulty', () => {
  const { room, join } = makeRoom({ level: 'classic', solo: true, difficulty: 'hard' });
  join('A', 'Ada');
  assert.equal(room.bots.size, 3);
  assert.equal(room.movers().length, 4);
  assert.ok([...room.bots.values()].every(b => b.difficulty === 'hard'));
  assert.equal(room.hostId, 'A');
});

test('host can change bot difficulty and add/remove bots in the lobby', () => {
  const { room, join, send } = makeRoom({ level: 'classic', solo: true });
  join('A', 'Ada');
  send('A', 'difficulty', { level: 'easy' });
  assert.ok([...room.bots.values()].every(b => b.difficulty === 'easy'));
  send('A', 'removeBot');
  assert.equal(room.bots.size, 2);
  send('A', 'addBot');
  assert.equal(room.bots.size, 3);
});

test('a friend joining a full solo lobby takes a bot seat', () => {
  const { room, join } = makeRoom({ level: 'classic', solo: true });
  join('A', 'Ada');
  const b = join('B', 'Bo');
  assert.equal(b.spectator, false);
  assert.equal(room.bots.size, 2);
});

test('host can re-roll the house in the lobby; play-again builds a fresh house', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada');
  const s0 = room.level.seed;
  send('A', 'reroll');
  assert.notEqual(room.level.seed, s0);
  const s1 = room.level.seed;
  send('A', 'start');
  assert.equal(room.level.seed, s1, 'the lobby house is the one you play');
  room.endRound('test');
  send('A', 'start');
  assert.notEqual(room.level.seed, s1);
});

function driveAway(room) { for (let i = 0; i < 400 && room.phase === 'driveoff'; i++) room.tick(0.05); }

function simulate(room, seconds) {
  for (let t = 0; t < seconds && room.phase !== 'results'; t += 0.05) room.tick(0.05);
}

test('4 hard AI movers load the classic house without breaking anything', () => {
  const { room } = makeRoom({ level: 'classic' });
  for (let i = 0; i < 4; i++) room.addBot();
  room.difficulty = 'hard'; for (const b of room.bots.values()) b.setDifficulty('hard');
  room.startRound();
  simulate(room, 180);
  const loaded = [...room.items.values()].filter(i => i.state === 'loaded').length;
  assert.ok(loaded >= 12, `hard bots loaded only ${loaded}`);
  assert.equal(room.breaks.length, 0, 'hard bots never crush');
});

test('AI movers can find and load items in randomly generated houses', () => {
  for (const seed of [11, 222, 3333, 44444]) {
    const { room } = makeRoom({ seed });
    for (let i = 0; i < 4; i++) room.addBot();
    room.startRound();
    simulate(room, 120);
    const loaded = [...room.items.values()].filter(i => i.state === 'loaded').length;
    assert.ok(loaded >= 6, `seed ${seed}: only ${loaded} loaded`);
  }
});

test('tapping to join a two-mover lift does not immediately drop it', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.wrapped = true;
  a.x = couch.x - 1; a.z = couch.z; b.x = couch.x + 1; b.z = couch.z;
  a.pending.tapN = 1; room.tick(0.05);
  assert.deepEqual(couch.carriers, ['A']);
  b.pending.tapN = 1; room.tick(0.05);
  assert.deepEqual(couch.carriers, ['A', 'B'], 'B joined and the lift held');
  room.tick(0.05);
  assert.equal(couch.state, 'carried');
});

test('a player leaving posts a notice in chat', async () => {
  const { room, join, events } = makeRoom();
  join('A', 'Ada'); join('B', 'Bo');
  await room.onLeave({ sessionId: 'B' }, true);
  assert.ok(events.some(e => e.kind === 'chat' && e.system && /Bo left/.test(e.text)));
});

test('last human left in a multiplayer round wins by default', async () => {
  const { room, join, send } = makeRoom();
  join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  room.players.get('B').score = 50; // even with a higher score, leaving forfeits
  await room.onLeave({ sessionId: 'B' }, true);
  assert.equal(room.phase, 'playing', 'two humans still playing');
  await room.onLeave({ sessionId: 'C' }, true);
  assert.equal(room.phase, 'results');
  assert.equal(room.results.winnerId, 'A');
  assert.match(room.results.reason, /wins by default/);
});

test('solo rounds do not auto-end when bots are the only others', async () => {
  const { room, join, send } = makeRoom({ level: 'classic', solo: true });
  join('A', 'Ada');
  send('A', 'start');
  room.tick(0.05);
  assert.equal(room.phase, 'playing');
});

test('help ping: only when holding one end of a two-mover lift alone, with a cooldown', () => {
  const { room, join, send, events } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  send('A', 'help');
  assert.equal(events.filter(e => e.kind === 'help').length, 0, 'not holding anything');
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.state = 'carried'; couch.carriers = ['A']; a.carry = couch.id;
  send('A', 'help');
  const ping = events.find(e => e.kind === 'help');
  assert.ok(ping && ping.id === 'A' && typeof ping.x === 'number');
  send('A', 'help');
  assert.equal(events.filter(e => e.kind === 'help').length, 1, 'cooldown');
});

test('aim sets the drop column directly in load mode and is clamped to fit', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.state = 'carried'; couch.carriers = ['A']; a.carry = couch.id; a.loadMode = true; a.cursor = { gx: 0, gz: 0, rot: 0 };
  send('A', 'aim', { gx: 3, gz: 2 });
  assert.deepEqual([a.cursor.gx, a.cursor.gz], [1, 2], 'a 3-long couch clamps to gx=1');
  a.loadMode = false;
  send('A', 'aim', { gx: 0, gz: 0 });
  assert.deepEqual([a.cursor.gx, a.cursor.gz], [1, 2], 'ignored outside load mode');
});

test('nobody can join a two-mover lift that is already being placed in the truck', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.state = 'carried'; couch.carriers = ['A']; a.carry = couch.id; a.loadMode = true;
  b.x = couch.x + 0.5; b.z = couch.z;
  room.onTap(b, null);
  assert.deepEqual(couch.carriers, ['A']);
});

// ---- wave 2 ----
import { placeItem as gridPlace } from '../shared/logic.js';

test('an item crushed in the truck respawns somewhere in the house as a fresh floor item', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo');
  send('A', 'start');
  const f = load(room, a, firstOf(room, 'fragile'), 0, 0);
  load(room, b, firstOf(room, 'heavy'), 0, 0);
  assert.equal(f.state, 'floor', 'respawned');
  const h = room.level.house;
  assert.ok(f.x > h.x0 && f.x < h.x1 && f.z > h.z0 && f.z < h.z1, `respawned inside the house (${f.x},${f.z})`);
  assert.equal(room.level.hitsWall(f.x, f.z, 0.45), false);
  assert.equal(room.breaks.length, 1, 'the break still counts for call-outs');
});

test('a shattered unwrapped lamp respawns unwrapped', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  const l = load(room, a, firstOf(room, 'lamp'), 0, 0);
  assert.equal(l.state, 'floor');
  assert.equal(l.wrapped, false);
});

test('timed round ends as soon as nothing left in the house fits in the truck', () => {
  const { room, join, send } = makeRoom();
  join('A', 'Ada');
  send('A', 'start');
  for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) gridPlace(room.grid, { id: `d${x}${z}${y}`, type: 'standard' }, x, z, 0);
  room.tick(0.05);
  driveAway(room);
  assert.equal(room.phase, 'results');
  assert.match(room.results.reason, /Truck full/);
});

test('Full load mode: round ends only when all 64 cells are packed', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada');
  send('A', 'mode', { mode: 'load' });
  assert.equal(room.level.exact, true, 'switching to Full load builds an exact-fill house');
  send('A', 'start');
  for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 3; y++) gridPlace(room.grid, { id: `d${x}${z}${y}`, type: 'standard' }, x, z, 0);
  room.tick(0.05);
  assert.equal(room.phase, 'playing', 'not finished with gaps left');
  for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) gridPlace(room.grid, { id: `e${x}${z}`, type: 'standard' }, x, z, 0);
  room.tick(0.05);
  driveAway(room);
  assert.equal(room.phase, 'results');
  assert.match(room.results.reason, /Perfect load/);
});

test('Full load mode: done with one or two gaps buried under the load, but not while a gap is open at the top', () => {
  const fill = (room, skip) => // boxes drop to the lowest free spot, so skipping a cell leaves the top of that column open
    { for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) if (!skip(x, z, y)) gridPlace(room.grid, { id: `f${x}${z}${y}`, type: 'standard' }, x, z, 0); };
  // two holes in the middle and at the bottom, with boxes over them: finished
  let r = makeRoom({}); r.join('A', 'Ada'); r.send('A', 'mode', { mode: 'load' }); r.send('A', 'start');
  fill(r.room, () => false);
  r.room.grid.cells[1][1][1] = null; r.room.grid.cells[2][3][0] = null; // holes under the stacks
  r.room.tick(0.05); driveAway(r.room);
  assert.equal(r.room.phase, 'results');
  assert.match(r.room.results.reason, /Full load! Only two gaps left/);
  // one hole in the top layer: still open from above, so keep loading
  r = makeRoom({}); r.join('A', 'Ada'); r.send('A', 'mode', { mode: 'load' }); r.send('A', 'start');
  fill(r.room, (x, z, y) => x === 0 && z === 0 && y === 3);
  r.room.tick(0.05);
  assert.equal(r.room.phase, 'playing', 'a gap at the top can still be filled');
  // three buried holes: not close enough
  r = makeRoom({}); r.join('A', 'Ada'); r.send('A', 'mode', { mode: 'load' }); r.send('A', 'start');
  fill(r.room, () => false);
  for (const [x, z] of [[0, 0], [1, 2], [3, 3]]) r.room.grid.cells[x][z][0] = null;
  r.room.tick(0.05);
  assert.equal(r.room.phase, 'playing', 'three gaps is not a full load');
});

test('Full load mode: hold ACTION on the ramp to unload; pulling an item returns it to the house and takes back its points', () => {
  const { room, join, send, events } = makeRoom({});
  const a = join('A', 'Ada');
  send('A', 'mode', { mode: 'load' });
  send('A', 'start');
  const box = [...room.items.values()].find(i => i.type === 'standard');
  const homeX = box.homeX, homeZ = box.homeZ;
  load(room, a, box.id, 2, 2);
  assert.equal(a.score, 10);
  assert.equal(a.loaded, 1);
  a.x = 11.2; a.z = 0; a.in.hold = true;
  for (let i = 0; i < 20; i++) room.tick(0.05);
  assert.ok(a.loadMode && a.unloading, 'holding on the ramp enters unload mode');
  a.in.hold = false;
  send('A', 'aim', { gx: 2, gz: 2 });
  a.pending.tapN = 1; room.tick(0.05); // lift it
  a.pending.dashN = 1; room.tick(0.05); // BACK: off the truck
  assert.equal(a.carry, null, 'unloaded box returns straight to house instead of hands');
  assert.equal(box.state, 'floor');
  assert.equal(box.loaded, false);
  assert.equal(box.inTruck, false);
  assert.equal(box.x, homeX);
  assert.equal(box.z, homeZ);
  assert.equal(a.score, 0, 'points come back off');
  assert.equal(a.loaded, 0, 'loaded count comes back off');
  assert.equal(room.grid.cells[2][2][0], null);
  assert.ok(events.some(e => e.kind === 'unload' && e.itemId === box.id), 'emits unload event with itemId');
});

test('unloading is only allowed in Full load (no point-stealing in competitive rounds)', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  a.x = 11.2; a.z = 0; a.in.hold = true;
  for (let i = 0; i < 20; i++) room.tick(0.05);
  assert.ok(!a.unloading);
});

test('BACK really leaves the truck (you end up off the ramp, still holding the item)', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'standard'));
  box.state = 'carried'; box.carriers = ['A']; a.carry = box.id; a.x = 11.2; a.z = 0;
  room.tick(0.05);
  assert.equal(a.loadMode, true);
  a.pending.dashN = 1; room.tick(0.05);
  for (let i = 0; i < 5; i++) room.tick(0.05);
  assert.equal(a.loadMode, false);
  assert.equal(a.carry, box.id);
});

// ---- sabotage mode ----
function sabotageRoom(n = 3) {
  const r = makeRoom({});
  const ids = ['A', 'B', 'C', 'D'].slice(0, n);
  ids.forEach(id => r.join(id, id));
  r.send('A', 'game', { game: 'sabotage' });
  r.send('A', 'start');
  return { ...r, ids };
}
const sab = (room) => [...room.players.values()].find(p => p.saboteur);

test('sabotage: exactly one secret saboteur, told privately, never in the shared snapshot', () => {
  const { room, events } = sabotageRoom(4);
  assert.equal(room.game, 'sabotage');
  assert.equal(room.level.exact, true);
  assert.equal([...room.players.values()].filter(p => p.saboteur).length, 1);
  const roles = events.filter(e => e.kind === 'role');
  assert.equal(roles.length, 4, 'everyone gets a private role card');
  assert.equal(roles.filter(r => r.saboteur).length, 1);
  assert.ok(!JSON.stringify(room.snapshot()).includes('saboteur'), 'role not leaked in snapshot');
});

test('sabotage needs at least 4 movers', () => {
  const r = makeRoom({});
  r.join('A', 'A'); r.join('B', 'B'); r.join('C', 'C');
  r.send('A', 'game', { game: 'sabotage' });
  r.send('A', 'start');
  assert.equal(r.room.phase, 'lobby');
});

// ---- deploy B ----
import { SUITS, dailySeed } from '../shared/logic.js';

test('training: tiny house, a Coach AI, and steps that advance as you play', () => {
  const { room, join, send, events } = makeRoom({ tutorial: true });
  const a = join('A', 'Ada');
  assert.equal(room.level.tutorial, true);
  assert.equal(room.bots.size, 1);
  assert.equal([...room.bots.values()][0].coach, true);
  send('A', 'start');
  const stepOf = () => room.tutorial.step;
  assert.equal(stepOf(), 0);
  const std = [...room.items.values()].find(i => i.type === 'standard');
  std.state = 'carried'; std.carriers = ['A']; a.carry = std.id;
  room.tick(0.05);
  assert.equal(stepOf(), 1, 'picked up → carry it to the truck and drop it in');
  a.x = 11.2; a.z = 0; room.tick(0.05);
  assert.equal(stepOf(), 1, 'still aiming in the load zone');
  a.pending.tapN = 1; room.tick(0.05);
  assert.equal(stepOf(), 2);
  assert.ok(events.some(e => e.kind === 'tutorial'), 'client is told about each step');
});

test('training: six short steps, and the player can skip them', () => {
  const { room, join, send } = makeRoom({ tutorial: true });
  join('A', 'Ada'); send('A', 'start');
  room.tick(0.05);
  assert.equal(room.tutorial.total, 6, 'wrap + rotate are taught in real rounds, not training');
  send('A', 'skipTutorial');
  assert.equal(room.phase, 'results', 'skipping ends training');
});

test('skipTutorial does nothing in a real round', () => {
  const { room, join, send } = makeRoom();
  join('A', 'Ada'); send('A', 'start');
  room.tick(0.05); send('A', 'skipTutorial');
  assert.notEqual(room.phase, 'results');
});

test('quick play: public lobby with AI fillers that auto-starts', () => {
  const { room, join } = makeRoom({ level: 'classic', quick: true });
  join('A', 'Ada');
  assert.equal(room.bots.size, 3);
  assert.ok(room.autoStartAt > 0);
  for (let i = 0; i < 31 * 20 && room.phase === 'lobby'; i++) room.tick(0.05);
  assert.equal(room.phase, 'countdown');
});

test('quick play for another mode: a Sabotage quick room fills with AI up to the crew size', () => {
  const { room, join } = makeRoom({ quick: 'sabotage', game: 'sabotage', crew: 6 });
  join('A', 'Ada');
  assert.equal(room.game, 'sabotage'); assert.equal(room.bots.size, 5); assert.ok(room.quick && room.autoStartAt > 0);
});

test('movers aiming in the truck get their own spots on the ramp', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo');
  send('A', 'start');
  const [i1, i2] = [...room.items.values()].filter(i => i.type === 'standard');
  for (const [p, it] of [[a, i1], [b, i2]]) { it.state = 'carried'; it.carriers = [p.id]; p.carry = it.id; p.x = 11.2; p.z = 0; }
  room.tick(0.05);
  assert.ok(a.loadMode && b.loadMode);
  for (let i = 0; i < 12; i++) room.tick(0.05); // they walk to their spots (no teleport)
  assert.ok(a.loadMode && b.loadMode);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.9, 'not stacked on the ramp');
});

test('results carry MVP awards', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  load(room, a, firstOf(room, 'standard'), 0, 0);
  room.endRound('test');
  driveAway(room);
  assert.ok(Array.isArray(room.results.awards));
  assert.ok(room.results.awards.some(w => w.id === 'A' && /Professional Stacker/.test(w.title)));
});

test('daily house: same seed for everyone that day', () => {
  assert.equal(dailySeed('2026-11-22'), dailySeed('2026-11-22'));
  assert.notEqual(dailySeed('2026-11-22'), dailySeed('2026-11-23'));
  const { room, join } = makeRoom({ daily: '2026-11-22' });
  join('A', 'Ada');
  assert.equal(room.level.seed, dailySeed('2026-11-22'));
  assert.equal(room.level.daily, '2026-11-22');
  assert.equal(room.bots.size, 3, 'daily is a solo run vs AI');
});

test('Moon Mansion twist builds a big house: more rooms than any family home (10+), 450 m² or more', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada');
  send('A', 'twist', { twist: 'mansion' });
  const h = room.level.house, area = (h.x1 - h.x0) * (h.z1 - h.z0); // wide, or deep (a side-wing mansion)
  assert.ok(area >= 450 && room.level.rooms.length >= 10, `${(h.x1 - h.x0).toFixed(1)} × ${(h.z1 - h.z0).toFixed(1)}, ${room.level.rooms.length} rooms`);
});

test('Zero-G twist: gravity cuts out on a cycle and floor items drift', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada');
  send('A', 'twist', { twist: 'zerog' });
  send('A', 'start');
  // any loose floor item may drift (one wedged against a wall in a random house stays put), so check the whole set
  const loose = [...room.items.values()].filter(i => i.state === 'floor');
  const start = new Map(loose.map(i => [i.id, [i.x, i.z]]));
  let sawZeroG = false;
  for (let i = 0; i < 40 * 20; i++) { room.tick(0.05); if (room.zeroG) sawZeroG = true; }
  assert.ok(sawZeroG);
  const moved = loose.filter(i => Math.hypot(i.x - start.get(i.id)[0], i.z - start.get(i.id)[1]) > 0.05);
  assert.ok(moved.length > 0, 'floor items drift in zero-G');
  for (const it of moved) assert.equal(room.level.hitsWall(it.x, it.z, 0.4), false, 'never drift into walls');
});

test('suit colors: locked until earned', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  a.profile = { games: 0, wins: 0 };
  send('A', 'suit', { id: 'gold' });
  assert.equal(a.suit, 'classic');
  a.profile = { games: 5, wins: 0 };
  send('A', 'suit', { id: 'gold' });
  assert.equal(a.suit, 'gold');
  assert.ok(SUITS.find(s => s.id === 'neon').wins > 0);
});

test('drive-off: a badly loaded truck loses points for what slid and what it smashed', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  load(room, b, firstOf(room, 'fragile'), 1, 0);                 // Bo's fragile box in the gap
  load(room, b, firstOf(room, 'standard'), 0, 0);
  load(room, b, firstOf(room, 'standard'), 0, 0);
  const couch = room.items.get(firstOf(room, 'couch')); couch.wrapped = true;
  load(room, a, couch.id, 0, 0);                                  // Ada's couch balanced on one stack
  const aBefore = a.score, bBefore = b.score;
  room.timeLeft = 0.01; room.tick(0.05);
  assert.equal(room.phase, 'driveoff', 'the truck drives off first');
  assert.ok(room.driveoff.damaged.length >= 2);
  for (let i = 0; i < 200 && room.phase === 'driveoff'; i++) room.tick(0.05);
  assert.equal(room.phase, 'results');
  assert.ok(room.results.driveoff.safety < 100);
  assert.ok(a.score < aBefore - 60, 'Ada pays for her couch and the box it smashed');
  assert.equal(b.score, bBefore, 'Bo loaded well and keeps his points');
});

test('drive-off: a neat load drives away clean', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada');
  send('A', 'start');
  load(room, a, firstOf(room, 'heavy'), 0, 0);
  const before = a.score;
  room.timeLeft = 0.01; room.tick(0.05);
  for (let i = 0; i < 200 && room.phase === 'driveoff'; i++) room.tick(0.05);
  assert.equal(room.results.driveoff.safety, 100);
  assert.equal(a.score, before);
});

test('quick play returns to the lobby on its own after results', () => {
  const { room, join } = makeRoom({ level: 'classic', quick: true });
  join('A', 'Ada');
  room.startRound();
  room.endRound('test');
  for (let i = 0; i < 40 * 20 && room.phase !== 'lobby'; i++) room.tick(0.05);
  assert.equal(room.phase, 'lobby');
});

test('restart vote: the next round starts only when every human has confirmed', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada'); join('B', 'Bo'); room.addBot?.();
  send('A', 'start');
  room.endRound('test'); driveAway(room);
  assert.equal(room.phase, 'results');
  const seed = room.level.seed;
  send('A', 'ready');
  assert.equal(room.players.get('A').ready, true);
  assert.equal(room.phase, 'results', 'still waiting for Bo');
  assert.ok(room.snapshot().players.find(p => p.id === 'A').ready, 'ready shows on the character');
  send('B', 'ready');
  assert.equal(room.phase, 'countdown');
  assert.notEqual(room.level.seed, seed, 'fresh house');
  assert.equal(room.players.get('A').ready, false, 'ready resets for the new round');
});

import { levelFromSnapshot } from '../shared/level.js';
test('browsers rebuild exactly the server house from the snapshot (every kind of house)', () => {
  for (const opts of [{}, { tutorial: true }, { level: 'classic' }, { daily: '2026-11-22' }]) {
    const { room, join, send } = makeRoom(opts);
    join('A', 'Ada');
    const variants = [() => {}];
    if (!opts.tutorial && !opts.level && !opts.daily) variants.push(() => send('A', 'mode', { mode: 'load' }), () => send('A', 'twist', { twist: 'mansion' }), () => send('A', 'game', { game: 'sabotage' }));
    for (const v of variants) {
      v();
      const rebuilt = levelFromSnapshot(room.snapshot().level);
      assert.deepEqual(rebuilt.houseWalls, room.level.houseWalls, `walls differ for ${JSON.stringify(opts)} ${room.mode}/${room.twist}/${room.game}`);
      assert.deepEqual(rebuilt.items, room.level.items);
    }
  }
});

test('training: every step names a target to point at (item or the truck) and uses short text', () => {
  const { room, join, send } = makeRoom({ tutorial: true });
  const a = join('A', 'Ada');
  send('A', 'start');
  let snap = room.snapshot();
  assert.ok(snap.tutorial.target && snap.tutorial.target !== 'ramp', 'step 1 points at the box');
  assert.ok(snap.tutorial.text.length <= 60, `short: "${snap.tutorial.text}"`);
  const std = [...room.items.values()].find(i => i.type === 'standard');
  std.state = 'carried'; std.carriers = ['A']; a.carry = std.id;
  room.tick(0.05);
  snap = room.snapshot();
  assert.equal(snap.tutorial.target, 'ramp', 'carrying → point at the truck');
});

// ---- the dolly ----
function dollyRoom() {
  const r = makeRoom({ dolly: true, level: 'classic' });
  const a = r.join('A', 'Ada'); r.join('B', 'Bo');
  r.send('A', 'start');
  const dolly = [...r.room.items.values()].find(i => i.type === 'dolly');
  return { ...r, a, dolly };
}
const grabAt = (room, p, it) => { p.x = it.x + 0.05; p.z = it.z + 0.05; p.pending.tapN = 1; room.tick(0.05); };

test('dolly: spawns in the house, grab it, then stack up to 3 boxes (no furniture)', () => {
  const { room, a, dolly } = dollyRoom();
  assert.ok(dolly, 'a dolly is somewhere in the house');
  assert.equal(room.level.roomAt(dolly.x, dolly.z) !== 'Yard', true);
  grabAt(room, a, dolly);
  assert.equal(a.dolly, dolly.id);
  const boxes = [...room.items.values()].filter(i => i.type === 'standard').slice(0, 4);
  for (const b of boxes) grabAt(room, a, b);
  assert.equal(dolly.stack.length, 3, 'max three');
  assert.equal(boxes[3].state, 'floor');
  grabAt(room, a, [...room.items.values()].find(i => i.type === 'lamp'));
  assert.equal(dolly.stack.length, 3, 'lamps do not go on dollies');
});

test('dolly: at the truck the boxes come off top first, one at a time', () => {
  const { room, a, dolly } = dollyRoom();
  grabAt(room, a, dolly);
  const [b1, b2] = [...room.items.values()].filter(i => i.type === 'standard');
  grabAt(room, a, b1); grabAt(room, a, b2);           // b2 is on top
  a.x = 11.2; a.z = 0; room.tick(0.05);
  assert.ok(a.loadMode);
  assert.equal(a.carry, b2.id, 'top box first');
  a.cursor = { gx: 0, gz: 0, rot: 0 }; a.pending.tapN = 1; room.tick(0.05);
  assert.equal(b2.state, 'loaded');
  assert.ok(a.loadMode, 'stays in the truck for the next box');
  assert.equal(a.carry, b1.id);
  a.cursor = { gx: 1, gz: 0, rot: 0 }; a.pending.tapN = 1; room.tick(0.05);
  assert.equal(b1.state, 'loaded');
  assert.equal(a.loadMode, false);
  assert.equal(dolly.uses, 1);
});

test('dolly: breaks after two trips and turns up somewhere else', () => {
  const { room, a, dolly } = dollyRoom();
  const boxes = [...room.items.values()].filter(i => i.type === 'standard');
  let spot = null;
  for (let trip = 0; trip < 2; trip++) {
    grabAt(room, a, dolly);
    grabAt(room, a, boxes[trip]);
    a.x = 11.2; a.z = 0; room.tick(0.05);
    a.cursor = { gx: trip, gz: 0, rot: 0 }; a.pending.tapN = 1; room.tick(0.05);
    spot = [dolly.x, dolly.z];
    if (trip === 0) { a.x = 8; a.pending.tapN = 1; room.tick(0.05); } // set it down after the first trip
  }
  assert.equal(a.dolly, null, 'broken dolly leaves your hands');
  assert.equal(dolly.uses, 0, 'a fresh dolly');
  assert.equal(dolly.state, 'floor');
  assert.ok(room.level.roomAt(dolly.x, dolly.z) !== 'Yard', 'back in the house');
});

test('dolly: a heavy box riding on a fragile one too long breaks it, costs points, and it respawns', () => {
  const { room, a, dolly } = dollyRoom();
  grabAt(room, a, dolly);
  const f = [...room.items.values()].find(i => i.type === 'fragile');
  const h = [...room.items.values()].find(i => i.type === 'heavy');
  grabAt(room, a, f); grabAt(room, a, h);
  a.score = 50;
  for (let i = 0; i < 20 * 3; i++) room.tick(0.05);
  assert.ok(dolly.strain > 0, 'warning is showing');
  assert.equal(f.state, 'dolly', 'not broken yet');
  for (let i = 0; i < 20 * 4; i++) room.tick(0.05);
  assert.equal(f.state, 'floor', 'broke and respawned');
  assert.equal(a.score, 50 - 15);
  assert.deepEqual(dolly.stack, [h.id]);
  assert.ok(room.breaks.some(b => b.culpritIds.includes('A')));
});

test('dolly: hard AI movers use the dollies when they save trips, and nothing gets crushed', async () => {
  const { mulberryFor } = await import('../shared/logic.js');
  const rnd = Math.random; Math.random = mulberryFor(2);
  try {
    const r = makeRoom({ dolly: true, level: 'classic' });
    for (let i = 0; i < 4; i++) r.room.addBot();
    for (const b of r.room.bots.values()) b.setDifficulty('hard');
    r.room.startRound();
    let used = false;
    for (let i = 0; i < 20 * 120; i++) { r.room.tick(0.05); if ([...r.room.players.values()].some(p => p.dolly || p.flatDolly)) used = true; }
    assert.ok(used, 'an AI mover took a dolly');
    assert.equal(r.room.breaks.length, 0);
  } finally { Math.random = rnd; }
});

// ---- round 5 ----
test('any mode: you can pull a placed piece back out; it returns to the house and points come back off', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'standard'));
  const homeX = box.homeX, homeZ = box.homeZ;
  load(room, a, box.id, 2, 2);
  assert.equal(a.score, 10);
  a.x = 11.2; a.z = 0; a.in.hold = true;
  for (let i = 0; i < 20; i++) room.tick(0.05);
  assert.ok(a.unloading, 'unloading works in a 3-minute round too');
  a.in.hold = false;
  send('A', 'aim', { gx: 2, gz: 2 });
  a.pending.tapN = 1; room.tick(0.05); // lift it
  a.pending.dashN = 1; room.tick(0.05); // BACK: off the truck
  assert.equal(a.carry, null);
  assert.equal(box.state, 'floor');
  assert.equal(box.x, homeX);
  assert.equal(box.z, homeZ);
  assert.equal(a.score, 0, 'points come back off');
  load(room, a, box.id, 0, 0);
  assert.equal(box.state, 'loaded');
  assert.equal(a.score, 10, 'reloading gives them back once: shuffling can never farm points');
});

test('a piece marked pulled outside the truck loses value, then rots and respawns', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'heavy'));
  box.pulled = true; box.outsideT = 0; box.value = 1;
  assert.equal(box.state, 'floor');
  assert.ok(box.pulled, 'marked as pulled out');
  for (let i = 0; i < 20 * 10; i++) room.tick(0.05);
  assert.ok(box.value < 1 && box.value > 0, `losing value: ${box.value}`);
  load(room, a, box.id, 0, 0);
  assert.ok(a.score > 0 && a.score < 20, `reloaded at reduced value: ${a.score}`);
  // let it rot completely on the floor
  box.state = 'floor'; box.pulled = true; box.outsideT = 0; box.value = 1;
  for (let i = 0; i < 20 * 60 && !box.rottedOnce; i++) room.tick(0.05);
  assert.ok(box.rottedOnce, 'it rotted');
  assert.equal(box.state, 'floor');
  assert.equal(box.value, 1, 'a fresh one respawned at full value');
  assert.ok(!box.pulled);
});

test('1v1: no call-out meetings', () => {
  const { room, join, send } = makeRoom();
  join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  room.breaks.push({ id: 'x', type: 'fragile', culpritIds: ['B'], resolved: false });
  send('A', 'callout');
  assert.equal(room.phase, 'playing');
  assert.equal(room.snapshot().canCallOut, false);
});

test('lobby ready-up: the crew chief cannot start until everyone else is ready', () => {
  const { room, join, send } = makeRoom({});
  room.noAutoReady = true;
  join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  assert.equal(room.phase, 'lobby', 'blocked: nobody else is ready');
  send('B', 'ready');
  send('A', 'start');
  assert.equal(room.phase, 'lobby', 'still waiting for Cy');
  assert.ok(room.snapshot().players.find(p => p.id === 'B').ready);
  send('C', 'ready');
  send('A', 'start');
  assert.notEqual(room.phase, 'lobby');
});

test('unloading a rival piece deducts their points and returns it to the house so anyone can haul it back', () => {
  const { room, join, send, events } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'standard'));
  load(room, a, box.id, 2, 2);
  assert.equal(a.score, 10);
  assert.equal(a.loaded, 1);
  b.loadMode = true; b.unloading = true; b.cursor = { gx: 2, gz: 2, rot: 0 };
  b.pending.tapN = 1; room.tick(0.05); // lift it
  b.pending.dashN = 1; room.tick(0.05); // BACK: off the truck
  assert.equal(b.carry, null);
  assert.equal(box.state, 'floor');
  assert.equal(box.loaded, false);
  assert.equal(box.inTruck, false);
  assert.deepEqual(box.earned, {});
  assert.equal(a.score, 0, 'Ada loses the points when unloaded');
  assert.equal(a.loaded, 0, 'Ada loaded count is decremented');
  assert.ok(events.some(e => e.kind === 'unload' && e.itemId === box.id && e.by === 'B'));
  load(room, b, box.id, 0, 0);                        // Bo hauls it back from the house
  assert.equal(b.score, 10, 'Bo earns points for hauling it back');
  assert.equal(a.score, 0);
});

test('drive-off tally: each player is scored on what they placed, how well, and its condition', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo');
  send('A', 'start');
  load(room, a, firstOf(room, 'standard'), 0, 0);   // solid
  load(room, b, firstOf(room, 'heavy'), 0, 0);      // heavy on a lighter box: 85%
  room.timeLeft = 0.01; room.tick(0.05); driveAway(room);
  const t = room.results.tally;
  assert.equal(t.A.final, 10);
  assert.equal(t.B.base, 20);
  assert.equal(t.B.placement, -3);
  assert.equal(t.B.final, 17);
  assert.equal(b.score, 17, 'score matches the tally');
  assert.equal(t.A.pieces, 1);
});

test('load report adds up: placed pieces (even ones that broke) + adjustments + damage = final', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  load(room, b, firstOf(room, 'fragile'), 1, 0);
  load(room, b, firstOf(room, 'standard'), 0, 0);
  load(room, b, firstOf(room, 'standard'), 0, 0);
  const couch = room.items.get(firstOf(room, 'couch')); couch.wrapped = true;
  load(room, a, couch.id, 0, 0);
  room.timeLeft = 0.01; room.tick(0.05); driveAway(room);
  for (const [pid, t] of Object.entries(room.results.tally)) {
    assert.equal(t.base + t.condition + t.placement + t.damage, t.final, `${pid}: ${JSON.stringify(t)}`);
  }
});

test('in the truck, Rotate turns a piece on the same side and Flip tips it onto another side', async () => {
  const { orientations, footprint } = await import('../shared/logic.js');
  const { room, join } = makeRoom({ level: 'classic' });
  const a = join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy');
  room.startRound(); room.phase = 'playing';
  const couch = [...room.items.values()].find(i => i.type === 'couch');
  couch.state = 'carried'; couch.carriers = [a.id]; a.carry = couch.id; a.loadMode = true; a.cursor = { gx: 0, gz: 0, rot: 0 }; a.cursorCd = 0;
  const h = () => footprint('couch', a.cursor.rot).h, fp = () => JSON.stringify(footprint('couch', a.cursor.rot));
  const h0 = h(), f0 = fp();
  a.pending.rotN = 1; room.updateLoadMode(a, couch, 0.05); a.pending.rotN = 0;
  assert.equal(h(), h0, 'rotate keeps it on the same side');
  assert.notEqual(fp(), f0, 'rotate turns it');
  a.pending.flipN = 1; room.updateLoadMode(a, couch, 0.05); a.pending.flipN = 0;
  assert.notEqual(h(), h0, 'flip tips it onto another side');
  assert.ok(orientations('couch').length > 2);
});

test('dropped mid-round (Colyseus onDrop): the mover is held for 2 min, released from any lift, and back on reconnect', async () => {
  const room = new MoveRoom(), handlers = {}, said = [];
  room.onMessage = (t, fn) => { handlers[t] = fn; }; room.setSimulationInterval = () => {}; room.clients = [];
  room.broadcast = (type, m) => { if (type === 'chat') said.push(m.text); };
  room.onCreate({ dolly: false });
  for (const id of ['A', 'B']) { const c = { sessionId: id, send: () => {} }; room.clients.push(c); room.onJoin(c, {}, { name: id === 'A' ? 'Ada' : 'Bo', email: id + '@x.io' }); }
  room.startRound(); room.phase = 'playing';
  let held = 0; room.allowReconnection = (client, secs) => { held = secs; return Promise.resolve(client); };
  const a = room.players.get('A');
  room.onDrop({ sessionId: 'A' });
  assert.equal(held, 120, 'reconnection allowed for 2 min (a page refresh or a killed phone tab can rejoin)');
  assert.ok(room.standIns.has('A'), 'an AI mover keeps their spot going');
  assert.ok(a.away && room.players.has('A'), 'the mover stays, marked away');
  assert.ok(said.some(t => /Ada lost connection/.test(t)));
  room.onReconnect({ sessionId: 'A', send: () => {} });
  assert.ok(!a.away && a.resync, 'back, with a full snapshot next');
  assert.ok(!room.standIns.has('A'), 'the AI hands the mover back');
  assert.ok(said.some(t => /Ada is back/.test(t)));
  // outside a round a drop holds nothing: onLeave (which Colyseus calls next) removes them
  room.phase = 'lobby'; held = 0;
  room.onDrop({ sessionId: 'B' });
  assert.equal(held, 0);
  await room.onLeave({ sessionId: 'B' }, 1006);
  assert.ok(!room.players.has('B'));
});

test('dropped during the drive-off: the spot is held, so the round still counts for them, and a rematch does not wait on them', async () => {
  const { room, join, send } = makeRoom();
  const ada = join('A', 'Ada'); join('B', 'Bo');
  send('A', 'start');
  Object.assign(ada, { loaded: 3, score: 90 });
  room.phase = 'driveoff'; room.pendingEnd = ['Truck loaded!', null, null]; room.driveT = 0.1;
  let held = 0; room.allowReconnection = (c, secs) => { held = secs; return new Promise(() => {}); };
  const saved = [];
  MoveRoom.store = { event: async () => {}, recordGame: async (email) => { saved.push(email); } };
  try {
    room.onDrop({ sessionId: 'A' });
    assert.equal(held, 120);
    for (let i = 0; i < 5; i++) room.tick(0.05);
  } finally { MoveRoom.store = null; }
  assert.equal(room.phase, 'results');
  assert.ok(room.results.players.some(p => p.id === 'A'), 'listed in the results');
  assert.ok(saved.includes('Ada@x.io'), 'stats saved');
  send('B', 'ready');
  assert.equal(room.phase, 'countdown', 'Bo alone can start the rematch');
});

test('crew size: the crew chief picks 2-6 movers; solo fills with AI, extra humans watch, a full room turns joins away', () => {
  const { room, join, send } = makeRoom({});
  join('A', 'Ada');
  room.hostId = 'A'; room.solo = true;
  send('A', 'crew', { size: 6 });
  assert.equal(room.crewSize, 6);
  assert.equal(room.movers().length, 6, 'solo: five AI movers join Ada');
  assert.equal(new Set([...room.players.values()].map(p => p.char)).size, 6, 'six different characters');
  send('A', 'crew', { size: 3 });
  assert.equal(room.movers().length, 3, 'AI step out when the crew shrinks');
  send('A', 'crew', { size: 9 }); assert.equal(room.crewSize, 3, 'ignores nonsense');
  room.startRound(); while (room.phase !== 'playing') room.tick(0.05);
  const slots = new Set();
  for (const p of room.movers()) { p.x = 11; p.z = 0; room.takeRampSlot(p); p.loadMode = true; slots.add(p.rampSlot); }
  assert.equal(slots.size, 3, 'each mover gets their own spot on the ramp');
});

test('crew size 6: six humans all move, a 7th and 8th watch, a 9th is turned away', () => {
  const { room, join, send } = makeRoom({});
  for (const id of 'ABCDEF') join(id, 'P' + id);
  room.hostId = 'A';
  send('A', 'crew', { size: 6 });
  for (const id of 'GH') join(id, 'P' + id);
  assert.equal(room.movers().length, 6);
  assert.equal([...room.players.values()].filter(p => p.spectator).length, 2);
  assert.throws(() => room.onAuth({}, { email: 'x', token: 'y' }, { ip: '203.0.113.50', headers: {} }), /full/);
  room.startRound();
  const slots = [];
  for (const p of room.movers()) { p.x = 11; p.z = 0; room.takeRampSlot(p); p.loadMode = true; slots.push(p.rampSlot); }
  assert.deepEqual(slots.sort(), [0, 1, 2, 3, 4, 5], 'six spots on the ramp');
});

test('AFK rounds do not count toward unlocks: only movers who actually did something get the round recorded', () => {
  const recorded = [];
  const old = MoveRoom.store;
  MoveRoom.store = { event: async () => {}, recordGame: async (email) => { recorded.push(email); }, addScore: async () => {}, logError: async () => {}, getProfile: async (email) => ({ email, games: 0, wins: 0 }) };
  try {
    const { room, join, send } = makeRoom();
    const a = join('A', 'Ada'), b = join('B', 'Bo');
    send('A', 'start');
    load(room, a, firstOf(room, 'standard'), 0, 0); // Ada loads a box; Bo stands still all round
    room.endRound('test'); driveAway(room);
    assert.deepEqual(recorded, ['Ada@x.io']);
    assert.equal(b.loaded || 0, 0);
  } finally { MoveRoom.store = old; }
});

test('a dropped mover is worked by an AI stand-in, never removed as idle, and left alone in sabotage', async () => {
  const room = new MoveRoom(), handlers = {};
  room.onMessage = (t, fn) => { handlers[t] = fn; }; room.setSimulationInterval = () => {}; room.clients = [];
  room.broadcast = () => {};
  room.onCreate({ dolly: false, level: 'classic' });
  for (const id of ['A', 'B']) { const c = { sessionId: id, send: () => {} }; room.clients.push(c); room.onJoin(c, {}, { name: id, email: id + '@x.io' }); }
  room.startRound(); room.phase = 'playing';
  room.allowReconnection = () => new Promise(() => {}); // still waiting for them
  const a = room.players.get('A'), x0 = a.x, z0 = a.z;
  room.onDrop({ sessionId: 'A' });
  for (let i = 0; i < 20 * 60 && room.phase === 'playing'; i++) room.tick(0.05); // a minute away
  assert.ok(room.players.has('A') && a.away, 'still in the crew after a minute away');
  assert.ok(Math.hypot(a.x - x0, a.z - z0) > 0.5 || a.loaded > 0, 'the stand-in moved their mover');
  // the person is back: their own (zero) input drives the mover again
  room.onReconnect({ sessionId: 'A', send: () => {} });
  assert.equal(a.in.mx, 0); assert.ok(!room.standIns.size);
  // pack-the-house sabotage keeps secret roles with the person: no stand-in
  room.game = 'sabotage';
  assert.equal(room.addStandIn(room.players.get('B')), null);
});

test('orientation distinguishes skipping from completing the exercises', () => {
  const skipped = makeRoom({ tutorial: true });
  skipped.join('A', 'Ada');
  skipped.send('A', 'start');
  skipped.send('A', 'skipTutorial');
  assert.equal(skipped.room.phase, 'results');
  assert.equal(skipped.room.tutorial.completed, undefined);
  assert.ok(!skipped.events.some(e => e.kind === 'tutorial' && e.done));

  const completed = makeRoom({ tutorial: true });
  completed.join('A', 'Ada');
  completed.send('A', 'start');
  for (const item of completed.room.items.values()) {
    if (['standard', 'heavy', 'fragile', 'couch'].includes(item.type)) item.state = 'loaded';
  }
  completed.room.updateTutorial();
  assert.equal(completed.room.phase, 'results');
  assert.equal(completed.room.tutorial.completed, true);
  assert.ok(completed.events.some(e => e.kind === 'tutorial' && e.done));
});


test('ranked contracts fix the house, rules and AI despite room options or host requests', () => {
  const daily = rankedKey('tournament');
  const { room, join, send } = makeRoom({ daily, floors: 1, mode: 'load', game: 'sabotage', crew: 6, level: 'classic', quick: true });
  join('A', 'Ada');
  const seed = room.level.seed;
  send('A', 'mode', { mode: 'load' });
  send('A', 'difficulty', { level: 'easy' });
  send('A', 'crew', { n: 2 });
  send('A', 'game', { game: 'sabotage' });
  send('A', 'reroll');
  assert.equal(room.level.seed, seed);
  assert.equal(room.game, 'classic');
  assert.equal(room.mode, '5min');
  assert.equal(room.difficulty, 'hard');
  assert.equal(room.floors, 3);
  assert.equal(room.crewSize, 4);
  assert.equal(room.quick, false);
  assert.equal(room.maxClients, 1);
  assert.equal(room.ranked, 'tournament');
});

test('repacking: moving a piece halves each share once, and never for the same mover twice', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'), c = join('C', 'Cy');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'standard'));
  load(room, a, box.id, 0, 0);
  const move = (p, gx) => {
    p.loadMode = true; p.unloading = true; p.cursor = { gx: box.g.x, gz: box.g.z, rot: 0 };
    p.pending.tapN = 1; room.tick(0.05);
    assert.equal(p.carry, box.id, 'lifted, not ejected');
    p.cursor = { gx, gz: 0, rot: 0 }; p.pending.tapN = 1; room.tick(0.05);
    assert.equal(box.state, 'loaded');
    assert.ok(p.loadMode && p.unloading, 'stays in repack mode');
  };
  move(b, 1); assert.deepEqual([a.score, b.score], [5, 5]);
  move(b, 2); move(a, 1); assert.deepEqual([a.score, b.score], [5, 5]);
  move(c, 2); assert.deepEqual([a.score, b.score, c.score], [3, 3, 4]);
  c.cursor = { gx: 2, gz: 0, rot: 0 }; c.pending.tapN = 1; room.tick(0.05);
  c.pending.dashN = 1; room.tick(0.05);
  assert.deepEqual([a.score, b.score, c.score], [0, 0, 0], 'off the truck: all points go');
});

test('repacking: a mover who lets go mid-move leaves the piece where it was', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const box = room.items.get(firstOf(room, 'standard'));
  load(room, a, box.id, 0, 0);
  b.loadMode = true; b.unloading = true; b.cursor = { gx: 0, gz: 0, rot: 0 };
  b.pending.tapN = 1; room.tick(0.05);
  room.releaseCarry(b);
  assert.equal(box.state, 'loaded');
  assert.deepEqual([a.score, b.score], [10, 0]);
});

test('nobody can take a piece another mover is wrapping', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const it = [...room.items.values()].find(i => i.state === 'floor' && ITEM_TYPES[i.type].needsWrap && !i.assembled);
  a.x = b.x = it.x; a.z = b.z = it.z; a.in.hold = true; room.tick(0.05); room.tick(0.05);
  assert.ok(it.task, 'wrapping');
  room.onTap(b, null);
  assert.notEqual(b.carry, it.id);
  assert.equal(it.state, 'floor');
});

test('rude player names are refused; ordinary names that contain the letters pass', async () => {
  const { cleanName } = await import('../server/signups.js');
  for (const n of ['fuck', 'F u u c k', 'sh1t', 'b!tch', 'big ass']) assert.equal(cleanName(n), '', n);
  for (const n of ['Cassie', 'Dickens', 'Yoshitaka', 'Niger', 'Sussex Sam', 'Player 1']) assert.equal(cleanName(n), n, n);
});

test('the name filter covers other languages and scripts, and leaves ordinary names alone', async () => {
  const { cleanName } = await import('../server/signups.js');
  for (const n of ['Mierda', 'm i e r d a', 'putain', 'Scheisse', 'cazzo', 'kurwa', 'orospu', 'anjing', 'сука', 'хуйло', 'كس امك', 'चूत', '傻逼', 'くそ', '씨발', 'ควย']) assert.equal(cleanName(n), '', n);
  for (const n of ['María', 'José', 'Zoë', 'Luka', 'Dimitri', 'さくら', 'はか', '민준', 'Анна', 'محمد', 'प्रिया', '小明', 'Chloé', 'Sam Hill', 'Kumar']) assert.equal(cleanName(n), n, n);
});

// Bugs the chaos crew (qa/chaos.mjs) found, each pinned by name.
function dropRoom() {
  const g = makeRoom();
  g.room.allowReconnection = () => new Promise(() => {});
  return g;
}

test('junk stick values (Infinity, NaN, words, objects) never break a mover\'s position', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); send('A', 'start');
  for (const bad of [Infinity, -Infinity, NaN, 'left', 1e308, {}, null]) {
    send('A', 'input', { mx: bad, mz: bad, tapN: 0 });
    for (let i = 0; i < 5; i++) room.tick(0.05);
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z), `mx ${String(bad)} gave ${a.x}, ${a.z}`);
  }
});

test('built-in object names are not a mode or a difficulty', () => {
  const { room, join, send } = makeRoom({ level: 'classic', difficulty: 'constructor' });
  assert.equal(room.difficulty, 'normal');
  join('A', 'Ada');
  const mode = room.mode;
  for (const k of ['__proto__', 'constructor', 'toString']) {
    send('A', 'mode', { mode: k }); assert.equal(room.mode, mode);
    send('A', 'difficulty', { level: k }); assert.equal(room.difficulty, 'normal');
  }
});

test('the crew chief drops out: someone present takes over, and the chief gets it back on return', () => {
  const { room, join, send } = dropRoom();
  join('A', 'Ada'); join('B', 'Bo'); send('A', 'start');
  room.onDrop({ sessionId: 'A' });
  assert.equal(room.hostId, 'B');
  room.onReconnect({ sessionId: 'A' });
  assert.equal(room.hostId, 'A');
  room.onDrop({ sessionId: 'A' }); room.onDrop({ sessionId: 'B' });
  room.onReconnect({ sessionId: 'B' });
  assert.equal(room.hostId, 'B', 'both gone, only Bo is back');
  room.players.get('A').away = true;
  room.onReconnect({ sessionId: 'A' });
  assert.equal(room.hostId, 'A');
});

test('a dropped mover does not hold up the next job, and one removed while away is let go', () => {
  const { room, join, send, events } = dropRoom();
  join('A', 'Ada'); const b = join('B', 'Bo'); room.noAutoReady = true;
  b.away = true;
  send('A', 'start');
  assert.equal(room.phase, 'playing', JSON.stringify(events.at(-1)));
  room.players.delete('B');
  let code = 0; room.onReconnect({ sessionId: 'B', leave: (c) => { code = c; } });
  assert.equal(code, 4003);
});

test('a grab pressed just before the connection drops does nothing', () => {
  const { room, join, send } = dropRoom();
  const a = join('A', 'Ada'); join('B', 'Bo'); send('A', 'start');
  room.addStandIn = () => null; // Sabotage: nobody drives for them
  const it = room.items.get(firstOf(room, 'standard'));
  const press = (id, p) => { p.x = it.x; p.z = it.z; send(id, 'input', { mx: 0, mz: 0, tapN: 1 }); };
  press('A', a); room.onDrop({ sessionId: 'A' }); room.tick(0.05);
  assert.equal(a.carry, null);
  const b = room.players.get('B'); a.x += 20; press('B', b); room.tick(0.05);
  assert.equal(b.carry, it.id, 'the same press does grab when they are still here');
});

test('the round ends while pieces are in hand: nobody is left listed as holding one', () => {
  const { room, join, send } = makeRoom();
  const a = join('A', 'Ada'); join('B', 'Bo'); send('A', 'start');
  const it = room.items.get(firstOf(room, 'standard'));
  it.state = 'carried'; it.carriers = ['A']; a.carry = it.id;
  room.finishRound('time');
  assert.equal(a.carry, null); assert.deepEqual(it.carriers, []); assert.notEqual(it.state, 'carried');
});
