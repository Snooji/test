// Sabotage bug fixes: pad-wrapping / the pad crate work as in the classic game, and meetings can be called again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sabRoom } from './sabotage-setup.test.js';
import { SAB, HOLD } from '../shared/sabotage.js';
import { ITEM_TYPES, RULES } from '../shared/logic.js';
import { PADS_GONE } from '../server/sabotage/game.js';

const DT = 0.05;
// (the idle crew would trip the no-stall rule over a few minutes of meetings: keep the round going)
const tick = (room, secs) => { for (let t = 0; t < secs - 1e-6; t += DT) { if (room.sab) room.sab.progressAt = room.elapsed || 0; room.tick(DT); } };
function setup(opts) {
  const r = sabRoom(opts);
  const all = [...r.room.players.values()];
  all.forEach((p, i) => { p.x = -40 - i * 3; p.z = -30; });
  return { ...r, sab: all.find(p => p.saboteur), crew: all.filter(p => !p.saboteur) };
}
const wrappable = (room) => [...room.items.values()].filter(i => ITEM_TYPES[i.type].needsWrap && !i.assembled && i.state === 'floor');
const tap = (r, p) => { p.pending.tapN = 1; r.room.tick(DT); };
const toastsTo = (r, id) => r.events.filter(e => e.to === id && e.kind === 'toast');

test('pads: holding by every wrappable piece wraps it, as in the classic game (several houses)', () => {
  for (const seed of [4242, 7, 99]) {
    const r = setup({ seed }), m = r.crew[0];
    for (const it of wrappable(r.room)) {
      m.x = it.x + 0.5; m.z = it.z; m.in.hold = true; tick(r.room, RULES.WRAP_SECONDS + 1); m.in.hold = false; r.room.tick(DT);
      assert.equal(it.wrapped, true, `seed ${seed}: ${it.type} wrapped`);
    }
  }
});

test('pads: a room\'s flat boxes beside a piece of furniture don\'t stop you picking the piece up', () => {
  const r = setup(), m = r.crew[0];
  const it = wrappable(r.room).find(i => !ITEM_TYPES[i.type].teamCarry) || wrappable(r.room)[0];
  r.room.sab.newItem('roomflats', it.x + 0.9, it.z, { room: r.room.sab.roomAt(it.x, it.z), count: 2, weakN: 0 });
  m.x = it.x + 0.4; m.z = it.z;
  assert.equal(r.room.nearestItem(m).id, it.id);
  tap(r, m);
  assert.equal(m.carry, it.id, 'picked up the furniture, not the flat boxes');
});

test('pads: tapping the pad crate says what it is for (it is never a silent no-op); stashed pads say where to refill', () => {
  const r = setup(), m = r.crew[0], crate = r.room.items.get('padcrate');
  m.x = crate.x + 0.4; m.z = crate.z;
  tap(r, m);
  assert.equal(m.carry, null);
  const t1 = toastsTo(r, m.id).at(-1);
  assert.match(t1.text, /pad-wrap/); assert.equal(t1.again, true, 'shown every time, not as a once-a-round tip');
  r.room.sab.padsOutT = SAB.PADS_OUT_S;
  r.room.tick(DT); m.sabHint = null; tap(r, m);
  assert.equal(toastsTo(r, m.id).at(-1).text, PADS_GONE);
});

test('pads: stashed pads stop wrapping with a clear hint; refilled at the garage shelf (breaker), wrapping works again', () => {
  const r = setup(), m = r.crew[0], it = wrappable(r.room)[0], br = r.room.items.get('breaker');
  r.room.sab.padsOutT = SAB.PADS_OUT_S;
  m.x = it.x + 0.5; m.z = it.z; m.in.hold = true; tick(r.room, 2); m.in.hold = false;
  assert.equal(it.wrapped, false);
  const h = toastsTo(r, m.id).find(e => e.text === PADS_GONE);
  assert.ok(h && h.again, 'the pads-gone hint is sent (and not swallowed as a tip)');
  m.x = br.x + 0.4; m.z = br.z; m.in.hold = true; tick(r.room, HOLD.refillPads + 0.1); m.in.hold = false;
  assert.equal(r.room.sab.padsOutT, 0, 'refilled');
  m.x = it.x + 0.5; m.z = it.z; m.in.hold = true; tick(r.room, RULES.WRAP_SECONDS + 1); m.in.hold = false;
  assert.equal(it.wrapped, true);
});

function endMeeting(r) { for (const p of r.room.players.values()) if (r.room.isActive(p) && !p.ghost) r.send(p.id, 'vote', { target: 'skip' }); r.room.tick(DT); }

test('meetings: callable again after one ends: cooldown, then an emergency meeting comes back', () => {
  const r = setup(), m = r.crew.find(p => p.role !== 'foreman');
  assert.equal(m.meetingsLeft, SAB.EMERGENCY_EACH);
  r.send(m.id, 'callout');
  assert.equal(r.room.phase, 'meeting', 'first meeting');
  endMeeting(r);
  assert.equal(r.room.phase, 'playing'); assert.equal(r.room.meeting, null);
  assert.equal(r.room.snapshot().meetingCd, SAB.MEETING_COOLDOWN);
  // during the cooldown: refused, and told why every time
  r.events.length = 0;
  r.send(m.id, 'callout'); assert.equal(r.room.phase, 'playing');
  assert.match(toastsTo(r, m.id).at(-1).text, /next meeting can be called in/); assert.equal(toastsTo(r, m.id).at(-1).again, true);
  // after the cooldown with the emergency meeting still recharging: refused with when it comes back
  tick(r.room, SAB.MEETING_COOLDOWN + 0.1);
  assert.equal(r.room.snapshot().meetingCd, 0);
  r.events.length = 0;
  r.send(m.id, 'callout'); assert.equal(r.room.phase, 'playing');
  assert.match(toastsTo(r, m.id).at(-1).text, /back in \d+ s/);
  // it comes back EMERGENCY_RECHARGE_S after it was used
  tick(r.room, SAB.EMERGENCY_RECHARGE_S - SAB.MEETING_COOLDOWN);
  assert.equal(r.room.phase, 'playing');
  r.send(m.id, 'callout');
  assert.equal(r.room.phase, 'meeting', 'second meeting');
  endMeeting(r);
  tick(r.room, SAB.EMERGENCY_RECHARGE_S + 0.1);
  r.send(m.id, 'callout');
  assert.equal(r.room.phase, 'meeting', 'and a third');
});

test('meetings: a breakage you can see calls a second meeting right after the cooldown, with no emergency left', () => {
  const r = setup(), m = r.crew[0];
  r.send(m.id, 'callout'); assert.equal(r.room.phase, 'meeting'); endMeeting(r);
  tick(r.room, SAB.MEETING_COOLDOWN + 0.1);
  const box = r.room.sab.newItem('fragile', 4, 8.5, { shownType: 'fragile' });
  m.x = 2; m.z = 8.5; r.room.sab.burst(box, 'burst open');
  r.send(m.id, 'callout');
  assert.equal(r.room.phase, 'meeting');
});

test('meetings: each mover privately learns their emergency meetings and proof (for the call button)', () => {
  const r = setup(), m = r.crew[0];
  r.events.length = 0; tick(r.room, 2.1);
  const ev = r.events.filter(e => e.to === m.id && e.kind === 'jobs').at(-1);
  assert.deepEqual(ev.meet, { left: m.meetingsLeft, backIn: 0, proof: false });
});
