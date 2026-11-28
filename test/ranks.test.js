// Employee career: experience from what you did in a round, eight ranks, and progress to the next one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { RANKS, rankFor, xpForRound } from '../shared/ranks.js';
import { FileStore } from '../server/store.js';

test('eight ranks from Probationary Mover to Galactic Relocation Specialist; progress to the next', () => {
  assert.equal(RANKS.length, 8);
  assert.equal(RANKS[0].name, 'Probationary Mover'); assert.equal(RANKS[7].name, 'Galactic Relocation Specialist');
  assert.equal(rankFor(0).name, 'Probationary Mover');
  const r = rankFor(RANKS[1].xp + (RANKS[2].xp - RANKS[1].xp) / 2);
  assert.equal(r.name, RANKS[1].name); assert.ok(Math.abs(r.progress - 0.5) < 1e-9); assert.equal(r.next.name, RANKS[2].name);
  assert.equal(rankFor(1e9).next, null); assert.equal(rankFor(1e9).progress, 1);
});

test('experience rewards finishing, loading, protecting furniture, teamwork and winning; breakage costs; never below zero', () => {
  const base = xpForRound({});
  assert.ok(base > 0, 'turning up and finishing a job counts');
  assert.ok(xpForRound({ loaded: 5 }) > base);
  assert.ok(xpForRound({ wraps: 2 }) > base);
  assert.ok(xpForRound({ helps: 2 }) > base);
  assert.ok(xpForRound({ won: true }) > base);
  assert.ok(xpForRound({ daily: true }) > base);
  assert.ok(xpForRound({ breaks: 3 }) < base);
  assert.ok(xpForRound({ breaks: 99 }) >= 0);
});

test('the employee record keeps experience', async () => {
  const st = new FileStore(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-x-')));
  await st.recordGame('a@x.io', { won: true, loaded: 3, xp: 120 });
  await st.recordGame('a@x.io', { won: false, loaded: 1, xp: 40 });
  const p = await st.getProfile('a@x.io');
  assert.equal(p.xp, 160); assert.equal(p.games, 2);
});
