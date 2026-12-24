// Chaos crew: made-up people press random buttons, send junk, drop out, come back, leave, join, vote and fight over boxes
// in the real room code, with the game's rules (qa/rules.mjs) checked every tick. Same seed, same game, so a failure can be replayed.
// node qa/chaos.mjs               env: SEEDS=24  FROM=1 (first seed)  SEED=7 (replay one)  SECS=150 (game seconds each)
import { MoveRoom } from '../server/MoveRoom.js';
import { mulberry32 } from '../shared/level.js';
import { TRUCK } from '../shared/world.js';
import { brokenRules, screenCheck } from './rules.mjs';

const TWISTS = ['none', 'zerog', 'mansion', 'rain', 'pup'];
const JUNK = [Infinity, -Infinity, NaN, null, undefined, -1, 1e308, '', 'x'.repeat(5000), {}, [], true, '__proto__', 'constructor', { toString: 1 }];
const DT = 0.05;

export async function chaos(seed, secs = 150) {
  const rng = mulberry32(seed), realRandom = Math.random, realNow = Date.now;
  const pick = (a) => a[Math.floor(rng() * a.length)], chance = (perSec) => rng() < perSec * DT;
  const problems = new Map(), did = {}, handlers = {}, held = new Map(); // held: a dropped player's seat
  let t = 0, n = 0, doing = 'setup', screen = null, room = null;
  const note = (list) => { for (const x of list) if (!problems.has(x)) problems.set(x, `${t.toFixed(1)} s, after ${doing}`); };
  Math.random = mulberry32(seed ^ 0x5eed);
  Date.now = () => 1.8e12 + t * 1000; // game time, so cooldowns replay too
  try {
    room = new MoveRoom();
    room.onMessage = (type, fn) => { handlers[type] = fn; };
    room.setSimulationInterval = () => {};
    room.lock = room.unlock = async () => {};
    room.allowReconnection = (c) => { const wait = new Promise(() => {}); held.set(c.sessionId, c); return wait; };
    room.broadcast = (type, msg) => { if (type === 'snap') note(screen(msg)); };
    room.clients = [];
    const game = pick(['classic', 'classic', 'sabotage']);
    screen = screenCheck(room);
    room.onCreate({ seed, game, mode: pick(['3min', 'load']), difficulty: 'hard', floors: 1 + Math.floor(rng() * 4), twist: pick(TWISTS) });
    room.flooding = () => false;
    const N = {}; // each person's button counters
    const act = async (label, fn) => { doing = label; did[label] = (did[label] || 0) + 1; await fn(); };
    const send = (id, type, msg) => act(type, () => handlers[type]?.({ sessionId: id }, msg));
    const join = () => act('join', () => {
      const id = 'H' + ++n, c = { sessionId: id, send() {}, leave() { return gone(id); } };
      room.clients.push(c); N[id] = { tapN: 0, dashN: 0, rotN: 0, flipN: 0 };
      return room.onJoin(c, {}, { name: 'P' + n, email: `p${n}@x.io` });
    });
    const gone = async (id) => { room.clients = room.clients.filter(c => c.sessionId !== id); held.delete(id); await room.onLeave({ sessionId: id }); };
    const here = () => room.clients.map(c => c.sessionId).filter(id => room.players.has(id));
    for (let i = 0; i < 3; i++) await join();
    for (let i = 0; i < 3; i++) await send(room.hostId, 'addBot');
    const starting = async () => {
      if (rng() < 0.3) await send(room.hostId, 'teams', { n: pick([0, 2, 3]) });
      for (const id of here()) if (id !== room.hostId && !room.players.get(id).ready) await send(id, 'ready');
      if (room.phase === 'lobby' || room.phase === 'results') await send(room.hostId, 'start');
    };
    for (; t < secs; t += DT) {
      if (['lobby', 'results'].includes(room.phase) && chance(0.5)) await starting();
      for (const id of here()) {
        const p = room.players.get(id), b = N[id];
        if (!p) continue;
        if (chance(0.5) && !p.carry && !p.dolly && !p.flatDolly && room.phase === 'playing') { // walk up to something, or to someone holding something
          const it = pick([...room.items.values()].filter(i => !['broken', 'gone', 'loaded'].includes(i.state)));
          if (it) { p.x = it.x; p.z = it.z; }
        }
        if (chance(0.25) && (p.carry || p.dolly || p.flatDolly) && !p.loadMode && room.phase === 'playing') { p.x = (TRUCK.ramp.x0 + TRUCK.ramp.x1) / 2; p.z = 0; }
        if (chance(3)) { const a = rng() * 7; p.go = { mx: Math.sin(a), mz: rng() < 0.4 ? 1 : Math.cos(a), hold: rng() < 0.6 }; }
        if (chance(4)) b[pick(['tapN', 'tapN', 'tapN', 'dashN', 'rotN', 'flipN'])]++;
        await send(id, 'input', { ...p.go, ...b });
        if (p.duel && chance(5)) await send(id, 'duelTap');
        if (p.loadMode && chance(1)) await send(id, 'aim', { gx: Math.floor(rng() * 12), gz: Math.floor(rng() * 20) });
        if (chance(0.1)) await send(id, pick(['callout', 'help', 'sab']));
        if (room.phase === 'meeting' && chance(0.6)) await send(id, 'vote', { target: pick([...room.players.keys(), 'skip', 'nobody']) });
        if (chance(0.1)) { // junk in any message a stranger can send
          const j = () => pick(JUNK), type = pick(Object.keys(handlers).filter(k => !k.startsWith('debug')));
          // (the server logs and drops a message that can't be read: MoveRoom.onUncaughtException)
          await send(id, type, pick([j(), { mx: j(), mz: j(), tapN: 0, gx: j(), gz: j(), id: j(), target: j(), n: j(), t: j(), size: j(), floors: j(), code: j(), custom: j(), mode: j(), game: j(), level: j(), text: j(), twist: j() }])).catch(e => { if (e.message !== 'Cannot convert object to primitive value') throw e; });
        }
        if (chance(0.02)) await act('drop', () => {
          const c = room.clients.find(o => o.sessionId === id);
          room.clients = room.clients.filter(o => o !== c); room.onDrop(c);
        });
        else if (chance(0.008)) await act('leave', () => gone(id));
      }
      for (const [id, c] of [...held]) if (chance(0.2)) {
        if (rng() < 0.75 && room.players.has(id)) { held.delete(id); room.clients.push(c); await act('reconnect', () => room.onReconnect(c)); }
        else await act('gave up', () => gone(id));
      }
      if (here().length < 2 || (here().length + held.size < 4 && chance(0.05))) await join();
      if (chance(0.01) && here().length > 2) await send(room.hostId, 'kick', { id: pick(here()) });
      note(brokenRules(room));
      doing += ' + tick';
      const before = [room.grid.items.size, room.duels.size, room.phase];
      room.tick(DT);
      if (room.grid.items.size > before[0]) did['= loaded'] = (did['= loaded'] || 0) + 1;
      if (room.duels.size > before[1]) did['= tug-of-war'] = (did['= tug-of-war'] || 0) + 1;
      if (room.phase !== before[2]) did[`= ${room.phase}`] = (did[`= ${room.phase}`] || 0) + 1;
      note(brokenRules(room));
    }
    return { seed, game: room.game, twist: room.twist, floors: room.floors, did, problems };
  } catch (e) {
    problems.set('crash: ' + (e.stack || e).split('\n').slice(0, 3).join(' '), `${t.toFixed(1)} s, after ${doing}`);
    return { seed, game: room?.game, twist: room?.twist, floors: room?.floors, did, problems };
  } finally { Math.random = realRandom; Date.now = realNow; }
}

if (import.meta.main) {
  const { check, finish } = await import('./lib.mjs');
  const secs = Number(process.env.SECS) || 150;
  const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS) || 24 }, (_, i) => i + (Number(process.env.FROM) || 1));
  const total = {};
  for (const s of seeds) {
    const r = await chaos(s, secs);
    check(!r.problems.size, `chaos seed ${s} (${r.game}, ${r.twist}, ${r.floors} floors)${[...r.problems].map(([k, v]) => `\n      ${k} [${v}]`).join('')}`);
    for (const k in r.did) total[k] = (total[k] || 0) + r.did[k];
  }
  console.log('did:', JSON.stringify(total));
  finish('chaos');
}
