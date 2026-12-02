// Couch co-op: extra controllers on one screen join the same room under the account holder's verified token,
// as separate movers whose rounds aren't recorded against the account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { tokenFor } from '../server/signups.js';

const auth = (opts) => new MoveRoom().onAuth({}, opts, { ip: '10.2.' + Math.floor(Math.random() * 250) + '.1' });
const E = 'couch@example.com';

test('a local player joins with the account holder\'s token and gets its own key, with no email recorded', () => {
  const a = auth({ email: E, token: tokenFor(E), name: 'Sam', local: 2 });
  assert.equal(a.email, ''); assert.equal(a.local, true); assert.equal(a.key, E + '#2'); assert.equal(a.name, 'Sam');
});
test('local slots are 1 to 3 and need a valid token', () => {
  for (const l of [0, 4, -1, 1.5, 'x']) assert.throws(() => auth({ email: E, token: tokenFor(E), name: 'Sam', local: l }), /local|Sign in/i);
  assert.throws(() => auth({ email: E, token: 'forged', name: 'Sam', local: 1 }), /Sign in/);
});
test('a kicked local player stays kicked, by its own key', () => {
  const r = new MoveRoom(); r.kicked = new Map([[E + '#1', { id: 'k1', name: 'Sam' }]]); r.players = new Map();
  assert.throws(() => r.onAuth({}, { email: E, token: tokenFor(E), local: 1 }, { ip: '10.3.0.1' }), /removed/);
  assert.doesNotThrow(() => r.onAuth({}, { email: E, token: tokenFor(E), local: 2 }, { ip: '10.3.0.2' }));
});

function roomWith() {
  const r = new MoveRoom(), handlers = {};
  r.onMessage = (t, fn) => { handlers[t] = fn; }; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {};
  r.onCreate({});
  const join = (id, name, auth) => { r.clients.push({ sessionId: id, send() {}, leave() {} }); r.onJoin({ sessionId: id }, {}, auth || { email: `${id.toLowerCase()}@x.io`, key: `${id.toLowerCase()}@x.io`, name }); };
  return { r, join, send: (id, t, m) => handlers[t]({ sessionId: id }, m) };
}
test('couch players never hold up the start, and follow their account holder\'s ready on the results screen', () => {
  const { r, join, send } = roomWith();
  join('A', 'Ada'); join('C', 'Cy'); join('B', 'Bo', { email: '', local: true, key: 'a@x.io#1', name: 'Bo' });
  assert.equal(r.players.get('B').local, true);
  send('C', 'ready'); send('A', 'start'); // started without waiting for B to ready up
  assert.notEqual(r.phase, 'lobby');
  r.phase = 'results';
  send('A', 'ready');
  assert.equal(r.players.get('B').ready, true, 'B mirrors A');
  send('A', 'ready');
  assert.equal(r.players.get('B').ready, false);
});

test('Sabotage (meetings and votes on one screen) isn\'t offered while couch players are in the crew', () => {
  const { r, join, send } = roomWith();
  join('A', 'Ada'); join('B', 'Bo', { email: '', local: true, key: 'a@x.io#1', name: 'Bo' });
  send('A', 'game', { game: 'sabotage' });
  assert.equal(r.game, 'classic');
});

test('a couch player can rename themselves (cleaned, short); account players can\'t from here', () => {
  const { r, join, send } = roomWith();
  join('A', 'Ada'); join('B', 'Bo', { email: '', local: true, key: 'a@x.io#1', name: 'Bo' });
  send('B', 'name', { name: '  <b>Sammy Sosa The Great</b> ' });
  assert.equal(r.players.get('B').name, 'bSammy Sosa The G'.slice(0, 16)); // tags stripped of < >, trimmed, 16 characters
  send('B', 'name', { name: '   ' }); assert.notEqual(r.players.get('B').name, '', 'blank is ignored');
  send('A', 'name', { name: 'Hacker' }); assert.equal(r.players.get('A').name, 'Ada');
  r.phase = 'playing'; send('B', 'name', { name: 'Late' }); assert.notEqual(r.players.get('B').name, 'Late', 'not mid-round');
});
