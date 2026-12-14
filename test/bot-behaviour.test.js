// AI movers that act like people: a look round before the first lift, dollies when they save trips,
// and the odd tap battle with a person carrying something nearby.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { DIFFICULTY } from '../server/bot.js';
import { mulberryFor } from '../shared/logic.js';

const DT = 0.05;
function makeRoom(opts = {}) {
  const room = new MoveRoom(), handlers = {};
  room.onMessage = (t, fn) => { handlers[t] = fn; }; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ level: 'classic', dolly: false, ...opts });
  const join = (id) => { room.clients.push({ sessionId: id, send: () => {} }); room.onJoin({ sessionId: id }, {}, { name: id, email: id + '@x.io' }); return room.players.get(id); };
  return { room, handlers, join };
}
const play = (room) => { room.startRound(); while (room.phase !== 'playing') room.tick(DT); };
const run = (room, secs, each) => { for (let t = 0; t < secs; t += DT) { room.tick(DT); if (each?.(t)) return t; } return null; };

test('AI movers look round before their first lift: nobody picks anything up before their own start delay', () => {
  const rnd = Math.random; Math.random = mulberryFor(7);
  try {
    for (const diff of ['easy', 'normal', 'hard']) {
      const { room } = makeRoom({ dolly: true });
      for (let i = 0; i < 4; i++) room.addBot();
      for (const b of room.bots.values()) b.setDifficulty(diff);
      play(room);
      const bots = [...room.bots.values()], first = new Map(), moved = new Map();
      const [lo, hi] = DIFFICULTY[diff].start;
      for (const b of bots) assert.ok(b.startT >= lo && b.startT <= hi && lo >= 2 && hi <= 6, `${diff}: start delay ${b.startT.toFixed(2)} s`);
      assert.ok(new Set(bots.map(b => b.startT.toFixed(2))).size > 1, `${diff}: each bot has its own delay`);
      const start = new Map(bots.map(b => [b, { x: b.p.x, z: b.p.z }]));
      run(room, 30, (t) => {
        for (const b of bots) {
          const p = b.p;
          if (!first.has(b) && (p.carry || p.dolly || p.flatDolly)) first.set(b, t);
          if (!moved.has(b) && Math.hypot(p.x - start.get(b).x, p.z - start.get(b).z) > 1) moved.set(b, t);
        }
      });
      for (const b of bots) {
        assert.ok(first.has(b), `${diff}: ${b.p.name} picked something up within 30 s`);
        assert.ok(first.get(b) >= b.startT, `${diff}: ${b.p.name} lifted at ${first.get(b).toFixed(2)} s, before its delay of ${b.startT.toFixed(2)} s`);
        assert.ok(moved.get(b) > 0.3 * b.startT, `${diff}: ${b.p.name} stood and looked round first (moved at ${moved.get(b)?.toFixed(2)} s)`);
        assert.ok(moved.get(b) < first.get(b), `${diff}: ${b.p.name} walked over to its first item`);
      }
    }
  } finally { Math.random = rnd; }
});

test('AI mover fetches the two-wheel dolly for a bunch of boxes, stacks them and unloads them at the truck', () => {
  const { room } = makeRoom({ dolly: true });
  room.addBot();
  play(room);
  const [bot] = room.bots.values(), p = bot.p;
  bot.rng = mulberryFor(3); bot.startT = 0; bot.waitT = 0;
  bot.cfg = { ...bot.cfg, dolly: 1, breather: 0 };
  const flat = room.items.get('flatdolly'); Object.assign(flat, { state: 'gone', respawnAt: 1e9 }); // just the two-wheel one
  const dolly = room.items.get('dolly'); Object.assign(dolly, { x: -5, z: -7 });
  const boxes = ['i2', 'i3', 'i6'].map(id => room.items.get(id));
  Object.assign(boxes[2], { x: -8.5, z: -4 });
  p.x = -5; p.z = -5.8;
  bot.perceive(true);
  assert.ok(bot.tools.has('dolly'), 'it has seen the dolly');
  const fed = [];
  const feed = room.feedFromDolly.bind(room);
  room.feedFromDolly = (q) => { const ok = feed(q); if (ok && q === p) fed.push(q.carry); return ok; };
  let pushed = false;
  run(room, 60, () => { if (p.dolly) pushed = true; return boxes.every(b => b.state === 'loaded'); });
  assert.ok(pushed, 'took hold of the dolly');
  const loaded = boxes.filter(b => b.state === 'loaded');
  assert.ok(loaded.length >= 2, `boxes in the truck: ${loaded.length}`);
  assert.ok(fed.length >= 2 && fed.every(id => boxes.some(b => b.id === id)), `the room handed it the dolly's boxes at the ramp: ${fed}`);
  assert.equal(room.breaks.length, 0);
});

test('AI mover uses the furniture dolly to move a heavy piece on its own (no waiting for a buddy)', () => {
  const { room, join } = makeRoom({ dolly: true });
  join('A'); join('B'); // 3-mover crew so two-mover furniture (table) spawns
  room.addBot();
  play(room);
  const [bot] = room.bots.values(), p = bot.p, A = room.players.get('A'), B = room.players.get('B');
  A.x = 9; A.z = 8; B.x = 9; B.z = 9; // standing out of the way, outside
  bot.rng = mulberryFor(5); bot.startT = 0; bot.waitT = 0;
  bot.cfg = { ...bot.cfg, dolly: 1, breather: 0, help: 0, steal: 0 };
  Object.assign(room.items.get('dolly'), { state: 'gone', x: 40, z: 40 });
  for (const it of room.items.values()) if (it.type !== 'flatdolly' && it.type !== 'table') { it.state = 'loaded'; it.x = 60; it.z = 60; } // nothing else to do
  const table = room.items.get('i7'), flat = room.items.get('flatdolly');
  Object.assign(flat, { x: -4, z: 5 });
  p.x = -3; p.z = 7;
  bot.perceive(true);
  let rolled = false;
  const t = run(room, 90, () => { if (p.flatDolly && flat.piece === table.id) rolled = true; return table.state === 'loaded'; });
  assert.ok(rolled, 'loaded the table onto the furniture dolly');
  assert.ok(t !== null, 'and got it into the truck');
  assert.equal(table.carriers.length, 0);
});

test('AI mover now and then starts a tap battle with a person carrying a box nearby, and respects the steal cooldown', () => {
  const { room, join } = makeRoom();
  const A = join('A');
  room.addBot();
  play(room);
  const [bot] = room.bots.values(), p = bot.p;
  bot.rng = mulberryFor(9); bot.startT = 0; bot.waitT = 0; bot.stealAt = 0;
  bot.cfg = { ...bot.cfg, steal: 1 };
  for (const it of room.items.values()) if (it.id !== 'i2' && it.id !== 'i3') { it.state = 'loaded'; it.x = 60; it.z = 60; } // nothing else worth fetching
  const box = room.items.get('i2');
  Object.assign(box, { state: 'carried', carriers: ['A'] }); A.carry = box.id;
  A.x = -6; A.z = -6; box.x = A.x; box.z = A.z;
  p.x = -6; p.z = -3.5;
  const t = run(room, 4, () => room.duels.size > 0);
  assert.ok(t !== null, 'it walked over and started a tap battle');
  const d = room.duels.get(box.id);
  assert.equal(d.a, p.id); assert.equal(d.b, 'A');
  run(room, 5.5, () => !room.duels.size); // the person doesn't tap back
  assert.equal(p.carry, box.id, 'the AI won and has the box');
  assert.equal(A.carry, null);
  // A picks up another box right next to it: no new battle against A within the cooldown, however keen
  room.releaseCarry(p); Object.assign(box, { state: 'loaded', x: 60, z: 60 });
  const other = room.items.get('i3');
  Object.assign(other, { state: 'carried', carriers: ['A'], x: A.x, z: A.z }); A.carry = other.id;
  bot.stealAt = 0; bot.chase = null; bot.waitT = 0; p.x = A.x; p.z = A.z + 1.2;
  const again = run(room, 4.5, () => { bot.stealAt = 0; A.x = -6; A.z = -6; return room.duels.size > 0; });
  assert.equal(again, null, 'no second battle against the same person inside the cooldown');
});

test('AI mover leaves people near the truck, and its own teammates, alone', () => {
  const { room, join } = makeRoom();
  const A = join('A');
  room.addBot();
  play(room);
  const [bot] = room.bots.values(), p = bot.p;
  bot.startT = 0; bot.waitT = 0; bot.cfg = { ...bot.cfg, steal: 1 };
  const box = room.items.get('i28'); // the box out in the yard
  Object.assign(box, { state: 'carried', carriers: ['A'] }); A.carry = box.id;
  A.x = 9.5; A.z = -1; box.x = A.x; box.z = A.z; // nearly on the ramp
  p.x = 8; p.z = -1;
  for (let i = 0; i < 20; i++) { bot.stealAt = 0; assert.equal(bot.considerSteal(), null, 'not worth a fight at the truck'); }
  A.x = 4; A.z = -9; box.x = A.x; box.z = A.z; p.x = 4; p.z = -7.5;
  room.teamN = 2; A.team = 1; p.team = 1;
  for (let i = 0; i < 20; i++) { bot.stealAt = 0; assert.equal(bot.considerSteal(), null, 'never a teammate'); }
  p.team = 2;
  let tried = false;
  for (let i = 0; i < 20 && !tried; i++) { bot.stealAt = 0; tried = !!bot.considerSteal(); }
  assert.ok(tried, 'the other team is fair game');
});

test('tap battles: an AI mover digs in when behind at the end instead of fading', () => {
  const { room } = makeRoom();
  room.addBot();
  const [bot] = room.bots.values();
  bot.setDifficulty('hard'); bot.rng = () => 0.5;
  const taps = (behind) => {
    const d = { a: 'X', b: bot.p.id, t: 1.5, ca: behind ? 20 : 10, cb: 15 };
    let n = 0;
    for (let i = 0; i < 20; i++) n += bot.duelTaps(d, DT, 3.5, 5);
    return n;
  };
  assert.ok(taps(true) > taps(false), `behind: ${taps(true)} taps a second; ahead: ${taps(false)}`);
  const fresh = { a: bot.p.id, b: 'X', t: 5, ca: 0, cb: 0 };
  assert.ok(bot.duelTaps(fresh, 0.2, 0.2, 5) + bot.duelTaps(fresh, 0.2, 0.4, 5) > 0, 'it started this fight: no slow start');
});
