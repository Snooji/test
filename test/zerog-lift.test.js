// Zero-G twist: furniture that normally needs two movers is weightless, so one mover carries it at a normal pace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { needsTwo } from '../shared/logic.js';

function room(opts) { const r = new MoveRoom(); r.onMessage = () => {}; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {}; r.onCreate(opts); for (const [id, n] of [['A', 'Ada'], ['B', 'Bo'], ['C', 'Cy']]) r.onJoin({ sessionId: id }, {}, { email: `${id}@x.io`, name: n }); return r; }

test('needsTwo: couches and beds need two movers, except in Zero-G', () => {
  assert.equal(needsTwo('couch', false), true); assert.equal(needsTwo('bed', false), true);
  assert.equal(needsTwo('couch', true), false); assert.equal(needsTwo('bed', true), false);
  assert.equal(needsTwo('standard', false), false);
});

test('Zero-G: one mover grabs a couch and walks off at a normal pace, with no "wait for a buddy"', () => {
  for (const [twist, moves] of [['none', false], ['zerog', true]]) {
    const r = room({ twist });
    r.startRound(); for (let i = 0; i < 90 && r.phase !== 'playing'; i++) r.tick(0.05);
    const a = r.players.get('A'), couch = [...r.items.values()].find(i => i.type === 'couch');
    couch.state = 'carried'; couch.carriers = ['A']; a.carry = couch.id;
    const x0 = 4; // the open yard, clear of the procedural front wall and of the loading ramp
    a.x = x0; a.z = 0; a.in.mx = 1;
    for (let i = 0; i < 20; i++) r.tick(0.05);
    a.in.mx = 0;
    assert.equal(a.x - x0 > 0.5, moves, `${twist}: moved ${(a.x - x0).toFixed(2)}`);
  }
});
