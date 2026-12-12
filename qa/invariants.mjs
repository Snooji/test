// Game-rule checks with no network and no browser: plays whole rounds with 4 AI movers inside the real room code and
// checks the game's rules hold on every tick. Also checks house generation is repeatable from its seed.
// node qa/invariants.mjs          env: SEEDS=3 (houses per mode)
import { MoveRoom } from '../server/MoveRoom.js';
import { generateLevel } from '../shared/level.js';
import { check, warn, finish } from './lib.mjs';

const SEEDS = Number(process.env.SEEDS) || 3;
const setups = [
  { name: '3 min classic', mode: '3min', game: 'classic', secs: 200 },
  { name: 'Full load', mode: 'load', game: 'classic', secs: 960 },
  { name: 'Sabotage', mode: '3min', game: 'sabotage', secs: 700 },
  { name: '2-floor house', mode: '3min', game: 'classic', secs: 320, floors: 2 },
];

// 1. same seed → same house; different seed → different house
for (const opts of [{}, { exact: true }, { floors: 2 }]) {
  const a = JSON.stringify(generateLevel(4242, opts)), b = JSON.stringify(generateLevel(4242, opts)), c = JSON.stringify(generateLevel(4243, opts));
  check(a === b, `house ${JSON.stringify(opts)} is identical from the same seed (share codes and daily houses depend on it)`);
  check(a !== c, `house ${JSON.stringify(opts)} differs for a different seed`);
}

// 2. whole rounds, rules checked every tick
const rows = [];
for (const s of setups) for (let k = 0; k < SEEDS; k++) {
  const seed = 9100 + k * 977;
  const room = new MoveRoom(); room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = [];
  room.broadcast = () => {};
  const problems = new Set();
  let t = 0, maxScore = -Infinity, crash = null, maxLoaded = 0, loadedDrops = 0, lastLoaded = 0;
  try {
    room.onCreate({ seed, difficulty: 'hard', game: s.game, floors: s.floors || 1 });
    room.mode = s.mode; room.newLevel(); room.resetWorld();
    for (let i = 0; i < 4; i++) room.addBot();
    room.startRound();
    const total = room.items.size;
    for (; t < s.secs && room.phase !== 'results'; t += 0.05) {
      room.tick(0.05);
      for (const p of room.players.values()) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) problems.add('mover position became NaN/infinite');
        if (Math.abs(p.x) > 300 || Math.abs(p.z) > 300) problems.add('mover left the world');
        if (!Number.isFinite(p.score)) problems.add('score became NaN');
        if (p.energy != null && (p.energy < -0.001 || p.energy > 1.001)) problems.add(`energy out of 0..1 (${p.energy})`);
        if (p.carry && !room.items.has(p.carry) && !(Array.isArray(p.carry))) problems.add('mover carrying an item that does not exist');
        maxScore = Math.max(maxScore, p.score);
      }
      for (const it of room.items.values()) {
        if (!Number.isFinite(it.x) || !Number.isFinite(it.z)) problems.add('item position became NaN');
        if (it.carriers && it.carriers.length > 2) problems.add('more than 2 movers carrying one item');
        if (it.carriers?.length) for (const id of it.carriers) if (!room.players.has(id)) problems.add('item carried by a mover who left');
      }
      const loaded = [...room.items.values()].filter(i => i.state === 'loaded').length;
      if (loaded < lastLoaded) loadedDrops++;
      lastLoaded = loaded; maxLoaded = Math.max(maxLoaded, loaded);
      if (loaded > total + 5) problems.add('more pieces in the truck than exist');
    }
  } catch (e) { crash = e; }
  const ended = room.phase === 'results';
  rows.push({ setup: s.name, seed, simSecs: t.toFixed(0), ended, loaded: `${maxLoaded}/${room.items?.size}`, unloads: loadedDrops, problems: [...problems].join('; ') || '-', crash: crash ? crash.message.slice(0, 60) : '-' });
  check(!crash, `${s.name} seed ${seed}: no exception${crash ? ': ' + crash.stack.split('\n').slice(0, 2).join(' ') : ''}`);
  check(problems.size === 0, `${s.name} seed ${seed}: rules held every tick${problems.size ? ': ' + [...problems].join('; ') : ''}`);
  if (!ended) warn(`${s.name} seed ${seed}: round had not ended after ${s.secs}s of game time`);
  if (maxLoaded === 0) warn(`${s.name} seed ${seed}: AI loaded nothing`);
}
console.table(rows);
finish('invariants');
