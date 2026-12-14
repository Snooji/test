// Track 1 mechanics: 1v1 solo-only items, direct-return truck unload, team mode 60s revive,
// quick-chat preset allowlist, proximity chat, and report/block moderation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom, ENERGY } from '../server/MoveRoom.js';
import { ITEM_TYPES, RULES, QUICK_CHAT_PRESETS, PROXIMITY_CHAT_RADIUS, canRevive, resolveQuickChat } from '../shared/logic.js';
import { generateLevel, classicLevel, levelFromSnapshot, FLOOR_DZ } from '../shared/level.js';
import { getModerationLog, clearModerationLog } from '../server/social.js';

const DT = 0.05;

function makeRoom(opts = {}) {
  const room = new MoveRoom();
  const handlers = {};
  const events = [];
  const inbox = {}; // sessionId -> { chat: [], evt: [] }
  room.onMessage = (type, fn) => { handlers[type] = fn; };
  room.setSimulationInterval = () => {};
  room.broadcast = (type, msg) => {
    if (type === 'evt') events.push(msg);
    if (type === 'chat') events.push({ kind: 'chat', ...msg });
  };
  room.clients = [];
  room.roomId = 'test-room-1';
  room.onCreate({ dolly: false, ...opts });
  const join = (id, name = id) => {
    inbox[id] = { chat: [], evt: [] };
    const client = {
      sessionId: id,
      send: (type, msg) => {
        if (type === 'chat') inbox[id].chat.push(msg);
        if (type === 'evt') { inbox[id].evt.push(msg); events.push({ ...msg, to: id }); }
      },
    };
    room.clients.push(client);
    room.onJoin(client, {}, { name, email: `${id.toLowerCase()}@example.com` });
    return room.players.get(id);
  };
  const send = (id, type, msg) => {
    if (type === 'start' && room.phase === 'lobby') {
      for (const p of room.players.values()) if (!p.bot && p.id !== room.hostId) p.ready = true;
    }
    const client = room.clients.find(c => c.sessionId === id) || { sessionId: id, send: () => {} };
    handlers[type](client, msg);
    if (type === 'start') for (let i = 0; i < 80 && room.phase === 'countdown'; i++) room.tick(DT);
  };
  return { room, join, send, events, inbox };
}

function loadItem(room, p, itemId, gx, gz) {
  const it = room.items.get(itemId);
  it.state = 'carried'; it.carriers = [p.id]; p.carry = it.id;
  p.loadMode = true; p.cursor = { gx, gz, rot: 0 };
  room.dropIntoTruck(p, it);
  return it;
}

// =========================================================================
// 1. Remove two-person items in 1v1 matches
// =========================================================================
test('1v1: generateLevel(soloOnly) removes all teamCarry items while keeping cargo count balanced', () => {
  for (const seed of [101, 202, 303, 404, 505]) {
    const normal = generateLevel(seed, {});
    const solo = generateLevel(seed, { soloOnly: true });
    assert.equal(solo.soloOnly, true);
    assert.ok(solo.items.length >= 16, `seed ${seed}: balanced cargo count (${solo.items.length})`);
    assert.ok(Math.abs(solo.items.length - normal.items.length) <= 8, `seed ${seed}: count close to normal (${solo.items.length} vs ${normal.items.length})`);
    for (const [type] of solo.items) {
      assert.ok(!ITEM_TYPES[type].teamCarry, `seed ${seed}: unexpected teamCarry item ${type}`);
    }
    const rebuilt = levelFromSnapshot({ seed, soloOnly: true, floors: 1 });
    assert.deepEqual(rebuilt.items, solo.items, 'client snapshot rebuild matches server 1v1 house');
  }
});

test('1v1: Full load (exact) with soloOnly fills all 64 truck cells with zero teamCarry items', () => {
  const soloExact = generateLevel(777, { exact: true, soloOnly: true });
  for (const [type] of soloExact.items) {
    assert.ok(!ITEM_TYPES[type].teamCarry, `exact 1v1 spawned teamCarry item ${type}`);
  }
  const cells = soloExact.items.reduce((sum, [t]) => {
    const it = ITEM_TYPES[t];
    return sum + (it.cells ? it.cells.length : it.w * it.d * (it.h || 1));
  }, 0);
  assert.equal(cells, 64, 'exact load still fills 64 cells');
});

test('1v1: MoveRoom with crewSize=2 or 2 solo movers spawns zero teamCarry items', () => {
  // Case A: explicit crewSize === 2
  const a = makeRoom({ crew: 2, seed: 4242 });
  a.join('A', 'Ada'); a.join('B', 'Bo');
  a.send('A', 'start');
  assert.equal(a.room.snapshot().level.soloOnly, true);
  assert.ok(a.room.items.size >= 16);
  for (const it of a.room.items.values()) {
    assert.ok(!ITEM_TYPES[it.type].teamCarry, `crew=2 spawned teamCarry: ${it.type}`);
  }

  // Case B: default crewSize=4, 2 non-team movers start a procedural round
  const b = makeRoom({ seed: 4242 });
  b.join('A', 'Ada'); b.join('B', 'Bo');
  b.send('A', 'start');
  assert.equal(b.room.snapshot().level.soloOnly, true);
  for (const it of b.room.items.values()) {
    assert.ok(!ITEM_TYPES[it.type].teamCarry, `2-mover 1v1 spawned teamCarry: ${it.type}`);
  }

  // Case C: classic level with crew=2
  const c = makeRoom({ level: 'classic', crew: 2 });
  c.join('A', 'Ada'); c.join('B', 'Bo');
  c.send('A', 'start');
  const fullClassic = classicLevel();
  assert.equal(c.room.items.size, fullClassic.items.length, 'classic 1v1 keeps same item count');
  for (const it of c.room.items.values()) {
    assert.ok(!ITEM_TYPES[it.type].teamCarry, `classic 1v1 spawned teamCarry: ${it.type}`);
  }
});

// =========================================================================
// 2. Unloading from truck returns item directly to house & deducts points
// =========================================================================
test('unload: pullFromTruck returns item directly to house home spot, deducts points/loaded, emits unload event', () => {
  const { room, join, send, events } = makeRoom({ seed: 1234 });
  const a = join('A', 'Ada'), b = join('B', 'Bo'); join('C', 'Cy');
  send('A', 'start');
  const box = [...room.items.values()].find(i => i.type === 'heavy');
  const homeX = box.homeX, homeZ = box.homeZ;
  loadItem(room, a, box.id, 1, 1);
  assert.equal(a.score, ITEM_TYPES.heavy.pts);
  assert.equal(a.loaded, 1);
  assert.equal(box.loaded, true);
  assert.equal(box.inTruck, true);

  // B enters unload mode and pulls Ada's heavy box
  b.loadMode = true; b.unloading = true; b.cursor = { gx: 1, gz: 1, rot: 0 };
  b.pending.tapN = 1; room.tick(DT); // lift it
  b.pending.dashN = 1; room.tick(DT); // BACK: off the truck

  assert.equal(b.carry, null, 'unloader does not hold item on ramp');
  assert.equal(box.state, 'floor', 'item is back on the house floor');
  assert.equal(box.loaded, false);
  assert.equal(box.inTruck, false);
  assert.deepEqual(box.earned, {});
  assert.equal(box.g, null);
  assert.equal(box.x, homeX, 'returned to original house homeX');
  assert.equal(box.z, homeZ, 'returned to original house homeZ');
  assert.equal(a.score, 0, 'loader points deducted');
  assert.equal(a.loaded, 0, 'loader loaded count decremented');
  assert.equal(room.grid.items.has(box.id), false, 'removed from truck grid');
  assert.equal(b.loadMode, false, 'auto-exits unload mode when truck is empty');

  const evt = events.find(e => e.kind === 'unload' && e.itemId === box.id);
  assert.ok(evt, 'emitted unload event');
  assert.equal(evt.itemType, 'heavy');
  assert.equal(evt.by, 'B');
  assert.deepEqual(evt.deducted, [{ id: 'A', amt: ITEM_TYPES.heavy.pts }]);
});

// =========================================================================
// 3. Team mode revive (~60s hold still; moving resets timer)
// =========================================================================
test('team revive: maxInjuries downs player instead of out; 60s hold still revives; moving resets progress', () => {
  const { room, join, send, events } = makeRoom({ level: 'classic' });
  const a = join('A', 'Ada'), b = join('B', 'Bo'), c = join('C', 'Cy'), d = join('D', 'Dee');
  send('A', 'teams', { n: 2 });
  send('A', 'start');

  const mate = [b, c, d].find(p => p.team === a.team);
  const rival = [b, c, d].find(p => p.team !== a.team);
  assert.ok(mate && rival, 'found teammate and rival');

  // Trigger 5th injury on Ada while carrying a box
  const box = [...room.items.values()].find(i => i.type === 'standard');
  box.state = 'carried'; box.carriers = [a.id]; a.carry = box.id;
  a.x = 2; a.z = 0; box.x = 2; box.z = 0;
  a.injuries = ENERGY.maxInjuries - 1;
  a.energy = 0.001;
  a.in.mx = 1;
  for (let i = 0; i < 6 && !a.downed; i++) room.tick(DT);
  a.in.mx = 0;

  assert.equal(a.downed, true, 'downed instead of out in team mode');
  assert.equal(a.out, false, 'not permanently out');
  assert.equal(a.carry, null, 'dropped carried item on down');
  assert.equal(a.reviveProg, 0);
  assert.ok(events.some(e => e.kind === 'downed' && e.id === a.id));

  // Downed player cannot move
  const dx0 = a.x, dz0 = a.z;
  a.in.mx = 1; a.in.mz = 1;
  for (let i = 0; i < 10; i++) room.tick(DT);
  a.in.mx = 0; a.in.mz = 0;
  assert.equal(a.x, dx0, 'downed player stays at x');
  assert.equal(a.z, dz0, 'downed player stays at z');

  // Rival standing right next to Ada does NOT revive her
  rival.x = a.x + 1.0; rival.z = a.z;
  mate.x = a.x + 6.0; mate.z = a.z;
  for (let i = 0; i < 20; i++) room.tick(DT);
  assert.equal(a.reviveProg, 0, 'rival cannot revive');
  assert.equal(canRevive(rival, a), false);

  // Teammate stands within 2.2 units and holds still for 30s -> reviveProg ~ 0.5
  mate.x = a.x + 1.5; mate.z = a.z;
  assert.equal(canRevive(mate, a), true);
  for (let i = 0; i < 30 / DT; i++) room.tick(DT);
  assert.ok(a.reviveProg > 0.48 && a.reviveProg < 0.52, `expected ~0.5 progress, got ${a.reviveProg}`);
  const snapMid = room.snapshot().players.find(p => p.id === a.id);
  assert.equal(snapMid.downed, true);
  assert.ok(snapMid.reviveProg > 0.48 && snapMid.reviveProg < 0.52);

  // Teammate moves significantly -> progress resets to 0
  mate.in.mx = 1;
  room.tick(DT);
  mate.in.mx = 0;
  assert.equal(a.reviveProg, 0, 'moving resets revive progress');

  // Teammate moves back within radius and holds still for full 60s -> revived!
  mate.x = a.x + 1.2; mate.z = a.z;
  room.tick(DT); // settle px/pz
  for (let i = 0; i < (RULES.REVIVE_SECONDS / DT) + 2 && a.downed; i++) room.tick(DT);
  assert.equal(a.downed, false, 'revived after 60s hold');
  assert.equal(a.out, false);
  assert.equal(a.reviveProg, 0);
  assert.equal(a.injuries, 0, 'injuries cleared on revive');
  assert.equal(a.energy, 1, 'energy restored on revive');
  assert.ok(events.some(e => e.kind === 'revived' && e.id === a.id && e.by === mate.id));
});

// =========================================================================
// 4. Quick-chat presets only + proximity chat + report/block
// =========================================================================
test('chat: enforces quick-chat preset allowlist and rejects free-typed text', () => {
  assert.equal(resolveQuickChat('hello free typed string'), null);
  assert.deepEqual(resolveQuickChat({ presetId: 'help' }), { id: 'help', text: 'Need a hand!' });
  assert.deepEqual(resolveQuickChat('Ready!'), { id: 'ready', text: 'Ready!' });
  assert.deepEqual(resolveQuickChat({ presetId: 'accuse', targetId: 'B' }, [{ id: 'B', name: 'Bo' }]), { id: 'accuse', text: 'It was Bo!' });
  assert.ok(QUICK_CHAT_PRESETS.length >= 10);

  const { room, join, send, inbox } = makeRoom({ level: 'classic' });
  const a = join('A', 'Ada'), b = join('B', 'Bo');
  a.x = 0; a.z = 0; b.x = 2; b.z = 0;

  // Free-typed string is rejected
  send('A', 'chat', { text: 'arbitrary custom message' });
  assert.equal(inbox.A.chat.length, 0, 'free-typed text rejected for sender');
  assert.equal(inbox.B.chat.length, 0, 'free-typed text rejected for nearby');

  // Allowed preset ID succeeds
  send('A', 'chat', { presetId: 'help' });
  assert.equal(inbox.A.chat.length, 1);
  assert.equal(inbox.B.chat.length, 1);
  assert.equal(inbox.B.chat[0].text, 'Need a hand!');
  assert.equal(inbox.B.chat[0].fromId, 'A');
  assert.equal(inbox.B.chat[0].from, 'Ada');
  assert.equal(inbox.B.chat[0].proximity, true);
  assert.equal(inbox.B.chat[0].floor, 0);
  assert.equal(typeof inbox.B.chat[0].x, 'number');
  assert.equal(typeof inbox.B.chat[0].z, 'number');
});

test('chat: proximity radius (<=12 units, same floor) + block_player hides future chat', () => {
  const { room, join, send, inbox } = makeRoom({ floors: 2, seed: 999 });
  const a = join('A', 'Ada'), near = join('B', 'Bo'), far = join('C', 'Cy'), upstairs = join('D', 'Dee');
  a.x = 0; a.z = 0;
  near.x = PROXIMITY_CHAT_RADIUS - 1; near.z = 0;
  far.x = PROXIMITY_CHAT_RADIUS + 2; far.z = 0;
  upstairs.x = 0; upstairs.z = FLOOR_DZ; // same (x, local z), different floor

  send('A', 'chat', { presetId: 'omw' });
  assert.equal(inbox.A.chat.length, 1, 'sender receives own chat');
  assert.equal(inbox.B.chat.length, 1, 'nearby same-floor player receives chat');
  assert.equal(inbox.C.chat.length, 0, 'player > 12 units away does NOT receive chat');
  assert.equal(inbox.D.chat.length, 0, 'player on another floor does NOT receive chat');

  // B blocks A
  send('B', 'block_player', { targetId: 'A' });
  assert.ok(near.blockedIds.has('A'));
  assert.ok(inbox.B.evt.some(e => e.kind === 'block_ack' && e.targetId === 'A' && e.blocked === true));

  // Wait past 600ms chat cooldown
  a.lastChat = 0;
  send('A', 'chat', { presetId: 'thanks' });
  assert.equal(inbox.A.chat.length, 2, 'sender still receives own chat');
  assert.equal(inbox.B.chat.length, 1, 'blocker receives NO future chat from blocked player');
});

test('moderation: report_player logs structured non-PII event and acknowledges reporter', () => {
  clearModerationLog();
  const { join, send, inbox } = makeRoom({ level: 'classic' });
  join('A', 'Ada'); join('B', 'Bo');

  send('A', 'report_player', { targetId: 'B', reason: 'griefing' });
  const ack = inbox.A.evt.find(e => e.kind === 'report_ack');
  assert.ok(ack && ack.ok === true && ack.targetId === 'B' && ack.reason === 'griefing');

  const logs = getModerationLog();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].reporterId, 'A');
  assert.equal(logs[0].targetId, 'B');
  assert.equal(logs[0].reason, 'griefing');
  assert.ok(typeof logs[0].timestamp === 'string' && logs[0].timestamp.includes('T'));
  assert.ok(!JSON.stringify(logs[0]).includes('@example.com'), 'no email/PII stored in moderation log');
});
