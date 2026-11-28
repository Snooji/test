// Contracts from the job board start rooms already set up: round length and game on create, the Locker's suit on join.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';

function room(opts) { const r = new MoveRoom(); r.onMessage = () => {}; r.setSimulationInterval = () => {}; r.clients = []; r.broadcast = () => {}; r.onCreate(opts); return r; }

test('a new room takes the contract\'s round length and game', () => {
  assert.equal(room({ mode: 'load' }).mode, 'load');
  assert.equal(room({ mode: '5min' }).mode, '5min');
  assert.equal(room({ mode: 'nonsense' }).mode, '3min');
  const s = room({ game: 'sabotage', crew: 6 });
  assert.equal(s.game, 'sabotage'); assert.equal(s.crewSize, 6);
});

test('the Locker\'s suit comes along on join, once the player\'s record shows it is unlocked', async () => {
  const r = room({});
  MoveRoom.store = { getProfile: async () => ({ games: 50, wins: 20, loaded: 0 }) };
  try {
    r.onJoin({ sessionId: 'A' }, { suit: 'gold' }, { email: 'a@x.io', name: 'A' });
    await new Promise(res => setTimeout(res, 10));
    assert.equal(r.players.get('A').suit, 'gold');
    MoveRoom.store = { getProfile: async () => ({ games: 0, wins: 0, loaded: 0 }) };
    r.onJoin({ sessionId: 'B' }, { suit: 'gold' }, { email: 'b@x.io', name: 'B' });
    await new Promise(res => setTimeout(res, 10));
    assert.equal(r.players.get('B').suit, 'classic', 'not earned yet');
  } finally { MoveRoom.store = null; }
});
