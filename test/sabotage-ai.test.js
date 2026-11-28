// Sabotage AI: fair on both sides. Crew AI vote only with evidence; AI saboteurs never strike where a crew mover could
// see them; no AI ever reads hidden state (tampered flags, other movers' roles, the order of a room's boxes); and a game
// played by six AI movers actually finishes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { canSee } from '../server/sabotage/evidence.js';

const DT = 0.05;
function aiRoom(seed = 4242, n = 6, difficulty = 'normal') {
  const room = new MoveRoom();
  room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ game: 'sabotage', crew: n });
  room.difficulty = difficulty;
  room.seedOverride = seed; room.newLevel(); room.resetWorld();
  for (let i = 0; i < n; i++) room.addBot();
  for (const b of room.bots.values()) b.setDifficulty(difficulty);
  room.seedOverride = seed; room.startRound();
  for (let i = 0; i < 80 && room.phase !== 'playing'; i++) room.tick(DT);
  return room;
}
const BOT_FILE = /server\/(sabotage\/)?bot\.js/;
const callerIsBot = () => { const st = new Error().stack.split('\n'); return BOT_FILE.test(st[3] || ''); };

test('a crew AI with no evidence never votes anyone out (300 votes); with proof on the table it votes the saboteur', () => {
  const room = aiRoom();
  const bot = [...room.bots.values()].find(b => !b.p.saboteur), sab = [...room.players.values()].find(p => p.saboteur);
  room.meeting = { callerId: bot.p.id, votes: {}, botAt: {}, timeLeft: 25, info: null };
  for (let i = 0; i < 300; i++) assert.equal(bot.meetingVote(), 'skip');
  room.meeting.info = { proof: { witness: 'Someone', saboteur: sab.name, action: 'cut the tape on a box' }, inspected: [], log: [] };
  assert.equal(bot.meetingVote(), sab.id);
});

test('a tampered box with two names on it: a crew AI sometimes guesses one of the two, never anyone else', () => {
  const room = aiRoom();
  const bot = [...room.bots.values()].find(b => !b.p.saboteur), others = [...room.players.values()].filter(p => p !== bot.p);
  const [a, b] = others;
  room.meeting = { callerId: bot.p.id, votes: {}, botAt: {}, timeLeft: 25, info: { proof: null, inspected: [{ tampered: true, what: 'cut', lastHandlers: [a.name, b.name] }], log: [] } };
  const picks = {}; for (let i = 0; i < 400; i++) { const v = bot.meetingVote(); picks[v] = (picks[v] || 0) + 1; }
  assert.deepEqual(Object.keys(picks).filter(k => ![a.id, b.id, 'skip'].includes(k)), []);
  assert.ok((picks[a.id] || 0) > 20 && (picks[b.id] || 0) > 20, JSON.stringify(picks));
  assert.ok((picks.skip || 0) > 20, 'not always');
});

test('AI saboteurs only ever start a sabotage when no crew mover could see them', () => {
  const room = aiRoom(777);
  const started = [], orig = room.sab.onSabotage.bind(room.sab);
  room.sab.onSabotage = (p) => { // a press that starts a hold (pressing again mid-hold calls it off: not a start)
    const holding = room.sab.sabHolds.has(p.id);
    const seenBy = room.movers().filter(o => !o.saboteur && room.isActive(o) && !o.ghost && canSee(room.level, o, p, room.sab));
    const r = orig(p);
    if (p.saboteur && !holding && room.sab.sabHolds.has(p.id)) started.push(seenBy.map(o => o.name));
    return r;
  };
  for (let i = 0; i < 20 * 60 * 4 && room.phase !== 'results'; i++) room.tick(DT); // 4 minutes, meetings included
  assert.ok(started.length > 0, 'the AI saboteurs did sabotage something');
  assert.ok(started.every(w => w.length === 0), `seen while starting: ${JSON.stringify(started.filter(w => w.length))}`);
});

test('AI never reads hidden state: tampered flags, other movers\' roles, the order of a room\'s boxes', () => {
  const room = aiRoom(1234);
  const leaks = [];
  const spy = (obj, key, what) => {
    let v = obj[key];
    Object.defineProperty(obj, key, { configurable: true, get() { if (callerIsBot() && !spy.self(obj)) leaks.push(what); return v; }, set(x) { v = x; } });
  };
  let current = null; spy.self = (obj) => obj === current; // a mover may know its own role
  // every way into a bot's own code (its tick, the crunch it hears, its vote) knows which mover it is
  for (const b of room.bots.values()) for (const m of ['think', 'onCrunch', 'meetingVote']) {
    const f = b[m].bind(b); b[m] = (...a) => { const was = current; current = b.p; try { return f(...a); } finally { current = was; } };
  }
  for (const p of room.players.values()) { spy(p, 'saboteur', 'another mover\'s saboteur flag'); spy(p, 'role', 'another mover\'s role'); }
  spy(room.sab, 'bags', 'the boxes waiting in a room');
  const watchItems = () => { for (const it of room.items.values()) if (!Object.getOwnPropertyDescriptor(it, 'tampered')?.get) spy(it, 'tampered', 'a tampered flag'); };
  for (let i = 0; i < 20 * 90 && room.phase === 'playing'; i++) { if (i % 20 === 0) watchItems(); room.tick(DT); }
  assert.deepEqual([...new Set(leaks)], []);
});

for (const seed of [11, 4242, 90001]) {
  test(`six AI movers finish a game (seed ${seed}) within 20 simulated minutes`, () => {
    const room = aiRoom(seed);
    let t = 0;
    while (t < 20 * 60 && room.phase !== 'results') { room.tick(DT); t += DT; }
    assert.equal(room.phase, 'results', `still ${room.phase} after ${Math.round(t / 60)} min: ${[...room.sab.quota.values()].reduce((a, b) => a + b, 0)} boxes to pack, ${[...room.items.values()].filter(i => i.state !== 'loaded' && !['flatstack', 'padcrate', 'breaker', 'dolly', 'flatdolly', 'flatbox'].includes(i.type)).length} pieces out, lost ${room.sab.lostValue}/${room.sab.houseValue}`);
    assert.ok(['crew', 'saboteur'].includes(room.results.winners));
  });
}
