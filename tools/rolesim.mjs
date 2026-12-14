// Role balance sim: node tools/rolesim.mjs [rounds] [difficulty] [floors] [share:bonus:auto,...]
// Four bots play Full Load rounds: a Wrapper, a Hauler, a Loader and one with no role (the control). Each scenario is
// "wrapShare:wrapBonus": the share of saved points paid to the Wrapper, and the flat points paid to each pad-wrap helper (5 in the game).
import { ITEM_TYPES, RULES } from '../shared/logic.js'; globalThis.__IT = ITEM_TYPES;
import { MoveRoom } from '../server/MoveRoom.js';
import { ROLE_TUNE } from '../shared/roles.js';
const N = Number(process.argv[2]) || 40, DIFF = process.argv[3] || 'normal', FL = Number(process.argv[4]) || 1;
const SCEN = (process.argv[5] || '0:5:0').split(',').map(x => x.split(':').map(Number));
const SEATS = ['wrapper', 'hauler', 'loader', null];
const KEYS = ['wrapper', 'hauler', 'loader', 'none'];
const zero = () => ({ score: [], wraps: [], heavy: [], light: [], scuffed: [], wrappable: [], penalty: [] });
function play(seed, order) {
  const room = new MoveRoom(); room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ seed, difficulty: DIFF, game: 'classic', mode: 'load', floors: FL });
  room.newLevel(); room.resetWorld();
  for (let i = 0; i < 4; i++) room.addBot();
  const bots = [...room.bots.values()];
  bots.forEach((b, i) => { b.p.role = order[i]; });
  room.startRound();
  let t = 0;
  for (; t < 1000 && room.phase !== 'results'; t += 0.05) room.tick(0.05);
  const out = {};
  for (const [i, b] of bots.entries()) out[order[i] || 'none'] = { id: b.p.id, score: b.p.score, wraps: b.p.wraps || 0, heavy: 0, light: 0, scuffed: 0, wrappable: 0 };
  const byId = Object.fromEntries(Object.values(out).map(o => [o.id, o]));
  for (const it of room.items.values()) {
    if (it.state !== 'loaded') continue;
    const T = ITEM_TYPES[it.type];
    for (const pid of Object.keys(it.earned || {})) {
      const o = byId[pid]; if (!o) continue;
      if (T.heavy || T.teamCarry) o.heavy++; else o.light++;
      if (T.needsWrap) { o.wrappable++; if (!it.wrapped) o.scuffed++; }
    }
  }
  return { t, out, done: room.phase === 'results' && /full load|perfect|packed|loaded/i.test(room.results?.reason || '') };
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const se = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)) / Math.sqrt(a.length || 1); };
console.log(`Full Load, ${N} rounds per scenario, ${DIFF} bots, ${FL} floor(s). Seats rotate each round.`);
for (const [share, bonus, auto] of SCEN) {
  ROLE_TUNE.wrapShare = share; RULES.HELPER_BONUS = bonus; ROLE_TUNE.autoWrap = !!auto;
  const acc = Object.fromEntries(KEYS.map(k => [k, zero()])); let tt = 0, fin = 0; const totals = [];
  for (let r = 0; r < N; r++) {
    const order = SEATS.map((_, i) => SEATS[(i + r) % 4]);
    const { t, out, done } = play(9000 + r * 97, order);
    let tot = 0;
    for (const k of KEYS) { const o = out[k]; acc[k].score.push(o.score); acc[k].wraps.push(o.wraps); acc[k].heavy.push(o.heavy); acc[k].light.push(o.light); acc[k].scuffed.push(o.scuffed); acc[k].wrappable.push(o.wrappable); tot += o.score; }
    totals.push(tot); tt += t; fin += done ? 1 : 0;
  }
  console.log(`\n== wrapShare ${share}, wrap bonus +${bonus}, auto wrap ${auto ? 'ON' : 'off'} ==  crew total ${mean(totals).toFixed(0)} ±${se(totals).toFixed(0)}, round ${(tt / N).toFixed(0)} s, finished early ${fin}/${N}`);
  console.log('role     | score ±se    | wraps | heavy/team pieces | light pieces | scuffed furniture');
  for (const k of KEYS) {
    const a = acc[k], w = a.wrappable.reduce((x, y) => x + y, 0), sc = a.scuffed.reduce((x, y) => x + y, 0);
    console.log(`${k.padEnd(8)} | ${mean(a.score).toFixed(0).padStart(4)} ±${se(a.score).toFixed(1).padStart(4)} | ${mean(a.wraps).toFixed(1).padStart(5)} | ${mean(a.heavy).toFixed(1).padStart(17)} | ${mean(a.light).toFixed(1).padStart(12)} | ${sc}/${w} (${w ? Math.round(100 * sc / w) : 0}%)`);
  }
}
