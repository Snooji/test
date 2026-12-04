import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { FileStore } from '../server/store.js';
import { MoveRoom } from '../server/MoveRoom.js';
import { xpForRound } from '../shared/ranks.js';

test('store: playedDays lists the days a player posted a daily score (not weekly keys)', async () => {
  const s = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-bd-')));
  await s.addScore({ day: '2026-12-03', email: 'a@x.io', name: 'A', score: 10, detail: '' });
  await s.addScore({ day: '2026-12-04', email: 'a@x.io', name: 'A', score: 10, detail: '' });
  await s.addScore({ day: '2026-W49', email: 'a@x.io', name: 'A', score: 10, detail: '' });
  await s.addScore({ day: '2026-12-04', email: 'b@x.io', name: 'B', score: 10, detail: '' });
  assert.deepEqual((await s.playedDays('a@x.io')).sort(), ['2026-12-03', '2026-12-04']);
});
test('weekly contract: a 2-floor house, solo, worth more XP than a daily', () => {
  const r = new MoveRoom(); r.setSimulationInterval = () => {}; r.onMessage = () => {}; r.clients = []; r.broadcast = () => {};
  r.onCreate({ daily: '2026-W49' });
  assert.equal(r.daily, '2026-W49'); assert.equal(r.floors, 2); assert.equal(r.level.daily, '2026-W49');
  assert.ok(xpForRound({ loaded: 5, weekly: true, daily: true }) > xpForRound({ loaded: 5, daily: true }));
  const bad = new MoveRoom(); bad.setSimulationInterval = () => {}; bad.onMessage = () => {}; bad.clients = []; bad.broadcast = () => {};
  bad.onCreate({ daily: 'not-a-key' }); assert.equal(bad.daily, null);
});
