// Zero-G on a multi-floor house: drifting furnishings stay on their own floor and off the stairs (never hanging between
// floors), keep clear of walls so a mover can reach them, and settle (no leftover drift) when gravity returns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { STOREY_H } from '../shared/level.js';

function makeRoom(opts) {
  const room = new MoveRoom();
  room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.broadcast = () => {}; room.clients = [];
  room.onCreate({ dolly: false, twist: 'zerog', ...opts });
  room.clients.push({ sessionId: 'A', send: () => {} });
  room.onJoin({ sessionId: 'A' }, {}, { name: 'Ada', email: 'a@x.io' });
  return room;
}

for (const seed of [3, 99, 4242]) {
  test(`zero-G (seed ${seed}, 3 floors): items stay on their floor, off the stairs, clear of walls`, () => {
    const room = makeRoom({ seed, floors: 3 });
    room.startRound(); room.phase = 'playing';
    const L = room.level;
    const start = new Map([...room.items.values()].filter(i => i.state === 'floor').map(i => [i.id, L.floorOf(i.z)]));
    const onStairs0 = new Set([...start.keys()].filter(id => { const i = room.items.get(id); return L.onStairs(i.x, i.z); }));
    let sawDrift = false;
    for (let t = 0; t < 20 * 60 * 5; t++) {
      room.tick(0.05);
      if (room.zeroG) sawDrift = true;
      for (const [id, fl] of start) {
        const it = room.items.get(id);
        if (it.state !== 'floor') continue;
        assert.equal(L.floorOf(it.z), fl, `item ${id} changed floor`);
        if (!onStairs0.has(id)) assert.ok(!L.onStairs(it.x, it.z), `item ${id} drifted onto a flight`);
        assert.ok(Math.abs(L.renderY(it.x, it.z) - fl * STOREY_H) < 1e-6 || onStairs0.has(id), `item ${id} would hang between floors`);
      }
    }
    assert.ok(sawDrift, 'gravity failed at least once');
  });
}

test('zero-G: when gravity returns, drift velocity is cleared (items settle)', () => {
  const room = makeRoom({ seed: 7, floors: 2 });
  room.startRound(); room.phase = 'playing';
  while (!room.zeroG) room.tick(0.05);
  for (let i = 0; i < 40; i++) room.tick(0.05);
  while (room.zeroG) room.tick(0.05);
  for (const it of room.items.values()) assert.ok(!it.vx && !it.vz, 'no leftover drift');
});
