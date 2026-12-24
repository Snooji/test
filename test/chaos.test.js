// A short run of the chaos crew (qa/chaos.mjs; the full gate plays 24 longer games), and proof its referee can see a broken rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chaos } from '../qa/chaos.mjs';
import { brokenRules, screenCheck } from '../qa/rules.mjs';
import { MoveRoom } from '../server/MoveRoom.js';

test('three games of random people keep every rule', async () => {
  for (const seed of [1, 7, 111]) {
    const r = await chaos(seed, 60);
    assert.deepEqual([...r.problems], [], `replay: SEED=${seed} SECS=60 node qa/chaos.mjs`);
    assert.ok(r.did.input > 500 && r.did['= playing'], 'the crew really played');
  }
});

test('the same seed plays the same game', async () => {
  assert.deepEqual(await chaos(3, 20), await chaos(3, 20));
});

test('the referee sees each kind of damage', () => {
  const room = new MoveRoom();
  room.onMessage = room.setSimulationInterval = room.broadcast = () => {}; room.clients = [];
  room.onCreate({ seed: 5 }); for (let i = 0; i < 2; i++) room.addBot();
  room.startRound(); for (let i = 0; i < 80; i++) room.tick(0.05);
  assert.deepEqual(brokenRules(room), []);
  const p = [...room.players.values()][0], it = [...room.items.values()].find(i => i.state === 'floor');
  const sees = (obj, change, words) => {
    const was = Object.fromEntries(Object.keys(change).map(k => [k, obj[k]]));
    Object.assign(obj, change);
    assert.ok(brokenRules(room).some(x => words.test(x)), `missed: ${words}`);
    Object.assign(obj, was);
  };
  sees(p, { x: NaN }, /not a number/);
  sees(p, { x: 999 }, /left the world/);
  sees(p, { energy: 2 }, /energy/);
  sees(p, { carry: it.id }, /does not know it/);
  sees(it, { state: 'loaded' }, /does not have it/);
  sees(it, { state: 'carried', carriers: [] }, /floats/);
  sees(it, { carriers: ['ghost'] }, /mover who left/);
  assert.deepEqual(brokenRules(room), []);
  const snap = room.snapshot(); snap.items = snap.items.slice(1);
  assert.ok(screenCheck(room)(snap).length, 'missed: a piece missing from the screen');
});
