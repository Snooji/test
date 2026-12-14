import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MoveRoom } from '../server/MoveRoom.js';
import { levelCfg, runRound } from '../server/sim.js';
import { DIFFICULTY } from '../server/bot.js';

test('experience levels blend from easy to hard', () => {
  assert.equal(levelCfg(0).speed, DIFFICULTY.easy.speed);
  assert.equal(levelCfg(50).speed, DIFFICULTY.normal.speed);
  assert.equal(levelCfg(100).speed, DIFFICULTY.hard.speed);
  assert.equal(levelCfg(0).dashEvery, 0);
  assert.ok(levelCfg(75).react[0] < levelCfg(25).react[0]);
});

test('a simulated round finishes and repeats exactly for the same seed', () => {
  const rec = { seed: 7, mode: '3min', game: 'classic', crew: 4, humans: ['Player 1'], events: [{ t: 1, p: 0, type: 'input', m: { mx: 1, mz: 0 } }] };
  const a = runRound(MoveRoom, { level: 100, seed: 3, recording: rec });
  assert.ok(a.loaded > 0, 'AI loads something');
  assert.equal(typeof a.human, 'number');
  assert.deepEqual(runRound(MoveRoom, { level: 100, seed: 3, recording: rec }), a);
});
