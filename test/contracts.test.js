import test from 'node:test';
import assert from 'node:assert/strict';
import { weekKey, isWeekKey, isContractKey, streakFrom, dailySeed } from '../shared/logic.js';

test('weekKey follows ISO weeks, including the year boundary', () => {
  assert.equal(weekKey(new Date('2026-12-04T10:00:00Z')), '2026-W49');
  assert.equal(weekKey(new Date('2026-01-01T00:00:00Z')), '2026-W01');
  assert.equal(weekKey(new Date('2027-01-01T00:00:00Z')), '2026-W53'); // a Friday: still 2026's last week
  assert.equal(weekKey(new Date('2024-12-30T00:00:00Z')), '2025-W01');
});
test('contract keys are validated', () => {
  assert.ok(isContractKey('2026-12-04') && isContractKey('2026-W49'));
  assert.ok(!isWeekKey('2026-W54') && !isWeekKey('2026-W00') && !isContractKey('hello') && !isContractKey('2026-W9'));
});
test('weekly seed differs from every daily seed of that week', () => {
  assert.notEqual(dailySeed('2026-W49'), dailySeed('2026-12-04'));
});
test('streakFrom counts consecutive days ending today or yesterday', () => {
  const t = '2026-12-04';
  assert.deepEqual(streakFrom(['2026-12-04', '2026-12-03', '2026-12-02'], t), { streak: 3, best: 3, today: true });
  assert.deepEqual(streakFrom(['2026-12-03', '2026-12-02'], t), { streak: 2, best: 2, today: false }); // today still to play
  assert.deepEqual(streakFrom(['2026-12-01', '2026-11-30'], t), { streak: 0, best: 2, today: false }); // broken
  assert.deepEqual(streakFrom([], t), { streak: 0, best: 0, today: false });
  assert.equal(streakFrom(['2026-12-04', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29'], t).best, 4);
});
