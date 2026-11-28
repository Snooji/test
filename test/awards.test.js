// Performance awards on the results invoice: funny titles, earned from what each mover actually did that round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';

function room() {
  const r = new MoveRoom(); r.onMessage = () => {}; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {};
  r.onCreate({});
  for (const [id, name] of [['A', 'Ada'], ['B', 'Bo'], ['C', 'Cy']]) r.onJoin({ sessionId: id }, {}, { email: `${id}@x.io`, name });
  return r;
}

test('awards go to whoever did the thing: stacker, couch wrestler, furniture whisperer, box goblin, fragile\'s worst enemy', () => {
  const r = room(), [a, b, c] = [...r.players.values()];
  Object.assign(a, { loaded: 9, breaks: 3 }); Object.assign(b, { helps: 4, wraps: 2 }); Object.assign(c, { unloads: 5, wraps: 6 });
  r.finishRound('Time\'s up!');
  const by = Object.fromEntries(r.results.awards.map(x => [x.title, x.name]));
  assert.equal(by['📦 Professional Stacker'], 'Ada');
  assert.equal(by['💪 Certified Couch Wrestler'], 'Bo');
  assert.equal(by['🧣 Furniture Whisperer'], 'Cy');
  assert.equal(by['🧩 Certified Box Goblin'], 'Cy');
  assert.equal(by['💥 Fragile’s Worst Enemy'], 'Ada');
});

test('nobody gets an award for doing nothing (no zero-value awards, no breakage award for a clean round)', () => {
  const r = room();
  r.finishRound('Time\'s up!');
  assert.ok(r.results.awards.every(x => x.value > 0), JSON.stringify(r.results.awards));
});
