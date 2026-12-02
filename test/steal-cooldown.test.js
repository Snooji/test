// A mover can only start a steal battle against the same person once every 5 seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';

function setup() {
  const r = new MoveRoom(); r.onMessage = () => {}; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {}; r.onCreate({});
  for (const [id, n] of [['A', 'Ada'], ['B', 'Bo'], ['C', 'Cy']]) r.onJoin({ sessionId: id }, {}, { email: `${id}@x.io`, name: n });
  r.startRound(); for (let i = 0; i < 90 && r.phase !== 'playing'; i++) r.tick(0.05);
  const [A, B, C] = ['A', 'B', 'C'].map(id => r.players.get(id));
  for (const p of [A, B, C]) { p.x = -40 - 3 * [A, B, C].indexOf(p); p.z = -30; }
  const boxes = [...r.items.values()].filter(i => i.type === 'standard').slice(0, 3);
  const give = (p, box) => { box.state = 'carried'; box.carriers = [p.id]; p.carry = box.id; box.x = p.x; box.z = p.z; };
  return { r, A, B, C, boxes, give };
}
const settle = (r, secs) => { for (let t = 0; t < secs; t += 0.05) r.tick(0.05); };

test('after a battle with B (won or lost), A can\'t start another against B for 5 s; a different victim is fine', () => {
  const { r, A, B, C, boxes, give } = setup();
  give(B, boxes[0]); give(C, boxes[1]);
  A.x = B.x + 0.6; A.z = B.z; r.startDuel(A, boxes[0]);
  assert.ok(A.duel, 'first battle starts');
  settle(r, 5.2); assert.equal(A.duel, null, 'first battle over');
  // A lost (no taps) so B still holds it; A is free again
  give(B, boxes[0]);
  r.startDuel(A, boxes[0]); assert.equal(A.duel, null, 'too soon: same person');
  A.x = C.x + 0.6; A.z = C.z; r.startDuel(A, boxes[1]); assert.ok(A.duel, 'someone else is fair game');
  r.duels.clear(); A.duel = null; C.duel = null;
  give(B, boxes[0]); A.x = B.x + 0.6; A.z = B.z;
  settle(r, 3); r.startDuel(A, boxes[0]); assert.equal(A.duel, null, '3 s later: still on cooldown');
  settle(r, 2.2); r.startDuel(A, boxes[0]); assert.ok(A.duel, 'after 5 s it\'s allowed again');
});
