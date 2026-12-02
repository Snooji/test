// Game feel: sounds and effects come from what changed between two snapshots (no server changes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Feel, mixFor } from '../client/src/feel.js';

const P = (o = {}) => ({ id: 'me', x: 5, z: 5, carry: null, dolly: null, dashing: false, injured: 0, energy: 1, ...o });
const snap = (o = {}) => ({ phase: 'playing', timeLeft: 120, countdown: 0, players: [P()], items: [], duels: [], ...o });
const kinds = (ev) => ev.map(e => e.k);

test('the first snapshot makes no noise, and nothing plays outside a round', () => {
  const f = new Feel();
  assert.deepEqual(f.update(snap(), 'me'), []);
  assert.deepEqual(f.update(snap({ phase: 'lobby' }), 'me'), []);
});
test('picking up, dropping and loading are different sounds', () => {
  const f = new Feel(); f.update(snap({ items: [{ id: 'i1', type: 'box', state: 'floor', x: 5, z: 5 }] }), 'me');
  let ev = f.update(snap({ players: [P({ carry: 'i1' })], items: [{ id: 'i1', type: 'box', state: 'carried', x: 5, z: 5 }] }), 'me');
  assert.deepEqual(kinds(ev), ['pickup']); assert.equal(ev[0].mine, true); assert.equal(ev[0].type, 'box');
  ev = f.update(snap({ items: [{ id: 'i1', type: 'box', state: 'floor', x: 6, z: 5 }] }), 'me');
  assert.deepEqual(kinds(ev), ['drop']);
  f.update(snap({ players: [P({ carry: 'i1' })], items: [{ id: 'i1', type: 'box', state: 'carried', x: 12, z: 0 }] }), 'me');
  ev = f.update(snap({ items: [{ id: 'i1', type: 'box', state: 'loaded', x: 12, z: 0 }] }), 'me');
  assert.deepEqual(kinds(ev), ['load']);
});
test('wrapping, dashing, a hurt mover, a dolly grab and a tap battle', () => {
  const f = new Feel(); f.update(snap({ players: [P(), P({ id: 'b', x: 9 })], items: [{ id: 'c', type: 'couch', state: 'floor', wrapped: false, x: 7, z: 7 }] }), 'me');
  const ev = f.update(snap({ players: [P({ dashing: true, dolly: 'd1' }), P({ id: 'b', x: 9, injured: 3 })], items: [{ id: 'c', type: 'couch', state: 'floor', wrapped: true, x: 7, z: 7 }], duels: [{ a: 'me', b: 'b', item: 'c' }] }), 'me');
  assert.deepEqual(kinds(ev).sort(), ['dash', 'dolly', 'duel', 'hurt', 'wrap']);
  assert.equal(ev.find(e => e.k === 'hurt').mine, false, 'someone else got hurt');
});
test('you hear when you run low on stamina, once', () => {
  const f = new Feel(); f.update(snap(), 'me');
  assert.deepEqual(kinds(f.update(snap({ players: [P({ energy: 0.19 })] }), 'me')), ['tired']);
  assert.deepEqual(f.update(snap({ players: [P({ energy: 0.1 })] }), 'me'), []);
});
test('the last ten seconds tick, and thirty seconds out warns once', () => {
  const f = new Feel(); f.update(snap({ timeLeft: 31 }), 'me');
  assert.deepEqual(kinds(f.update(snap({ timeLeft: 29.6 }), 'me')), ['warn']);
  assert.deepEqual(f.update(snap({ timeLeft: 29 }), 'me'), []);
  f.update(snap({ timeLeft: 11 }), 'me');
  const t = f.update(snap({ timeLeft: 9.8 }), 'me'); assert.deepEqual(kinds(t), ['tick']); assert.equal(t[0].n, 9);
  assert.deepEqual(f.update(snap({ timeLeft: 9.5 }), 'me'), []);
});
test('the pre-round countdown beeps each number', () => {
  const f = new Feel(); f.update(snap({ phase: 'countdown', countdown: 3 }), 'me');
  assert.deepEqual(kinds(f.update(snap({ phase: 'countdown', countdown: 2 }), 'me')), ['count']);
  assert.deepEqual(f.update(snap({ phase: 'countdown', countdown: 2 }), 'me'), []);
});
test('footsteps: one per stride walked, none standing still', () => {
  const f = new Feel(); f.update(snap(), 'me');
  assert.deepEqual(f.update(snap({ players: [P({ x: 5.3 })] }), 'me'), []);
  assert.deepEqual(kinds(f.update(snap({ players: [P({ x: 5.9 })] }), 'me')), ['step']);
  assert.deepEqual(f.update(snap({ players: [P({ x: 5.9 })] }), 'me'), []);
  assert.deepEqual(f.update(snap({ players: [P({ x: 40 })] }), 'me'), [], 'a teleport (new floor, respawn) isn\'t a run of steps');
});
test('far-away things are quieter and panned; your own are full volume', () => {
  const me = { x: 10, z: 0 };
  assert.deepEqual(mixFor({ x: 10, z: 0, mine: true }, me), { vol: 1, pan: 0 });
  const near = mixFor({ x: 12, z: 0 }, me), far = mixFor({ x: 40, z: 0 }, me);
  assert.ok(near.vol < 1 && near.vol > far.vol && far.vol >= 0.05); assert.ok(near.pan > 0 && mixFor({ x: 0, z: 0 }, me).pan < 0);
});
