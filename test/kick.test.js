// Crew chief controls: kick a mover, they can't get back in with that code until the chief clears the kicked list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { tokenFor } from '../server/signups.js';

function room() {
  const r = new MoveRoom(), handlers = {}, sent = [];
  r.onMessage = (t, fn) => { handlers[t] = fn; }; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {};
  r.onCreate({});
  const join = (id, name) => { r.clients.push({ sessionId: id, send: (t, m) => sent.push({ to: id, t, ...m }), leave: (code) => { r.clients = r.clients.filter(c => c.sessionId !== id); r.onLeave({ sessionId: id }, code === 4001 || code === undefined); sent.push({ to: id, left: code }); } }); r.onJoin({ sessionId: id }, {}, { email: `${id.toLowerCase()}@x.io`, name }); };
  const send = (id, t, m) => handlers[t]({ sessionId: id }, m);
  return { r, join, send, sent };
}
const authFor = (r, email) => r.onAuth({}, { email, token: tokenFor(email), name: 'X' }, { ip: '10.4.' + Math.floor(Math.random() * 250) + '.1' });

test('only the crew chief can kick; the kicked mover is removed and told why', () => {
  const { r, join, send, sent } = room();
  join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy');
  send('B', 'kick', { id: 'C' });
  assert.ok(r.players.has('C'), 'a non-chief can\'t kick');
  send('A', 'kick', { id: 'A' }); assert.ok(r.players.has('A'), 'you can\'t kick yourself');
  send('A', 'kick', { id: 'C' });
  assert.equal(r.players.has('C'), false);
  assert.ok(sent.some(m => m.to === 'C' && m.kind === 'kicked'), 'told');
  assert.ok(sent.some(m => m.to === 'C' && m.left !== undefined), 'disconnected');
});

test('a kicked mover is turned away at the door (same email) until the chief clears the list', () => {
  const { r, join, send } = room();
  join('A', 'Ada'); join('C', 'Cy');
  send('A', 'kick', { id: 'C' });
  assert.throws(() => authFor(r, 'c@x.io'), /removed you/);
  assert.doesNotThrow(() => authFor(r, 'd@x.io'), 'other people are fine');
  assert.deepEqual(r.snapshot().kicked.map(k => k.name), ['Cy']);
  send('C', 'kickClear', {}); assert.throws(() => authFor(r, 'c@x.io'), /removed you/, 'only the chief clears it');
  send('A', 'kickClear', {});
  assert.doesNotThrow(() => authFor(r, 'c@x.io'));
  assert.equal(r.snapshot().kicked.length, 0);
});

test('the chief can let one kicked mover back in without clearing everyone', () => {
  const { r, join, send } = room();
  join('A', 'Ada'); join('C', 'Cy'); join('D', 'Di');
  send('A', 'kick', { id: 'C' }); send('A', 'kick', { id: 'D' });
  const k = r.snapshot().kicked.find(x => x.name === 'Cy');
  send('A', 'unkick', { id: k.id });
  assert.doesNotThrow(() => authFor(r, 'c@x.io')); assert.throws(() => authFor(r, 'd@x.io'), /removed you/);
});

test('kicking an AI mover just removes it; the kicked list is per crew (a new room starts clean)', () => {
  const { r, join, send } = room();
  join('A', 'Ada'); r.addBot(); const bot = [...r.bots.keys()][0];
  send('A', 'kick', { id: bot });
  assert.equal(r.bots.size, 0); assert.equal(r.snapshot().kicked.length, 0, 'bots aren\'t put on the list');
  const other = room(); assert.doesNotThrow(() => authFor(other.r, 'c@x.io'));
});

test('the kicked list survives playing on: same crew, next job (the room is kept)', () => {
  const { r, join, send } = room();
  join('A', 'Ada'); join('B', 'Bo'); join('C', 'Cy'); send('A', 'kick', { id: 'C' });
  r.startRound(); r.phase = 'results'; send('A', 'lobby', {});
  assert.equal(r.players.size, 2, 'the crew stays as it was'); assert.throws(() => authFor(r, 'c@x.io'), /removed you/);
});
