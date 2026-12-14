// Role balance sim: node tools/rolesim.mjs [rounds] [difficulty] [floors]
// Four bots play Full Load rounds: a Wrapper, a Hauler, a Loader and one with no role (the control). Sweeps the Wrapper pay share.
import { ITEM_TYPES } from '../shared/logic.js'; globalThis.__IT = ITEM_TYPES;
import { MoveRoom } from '../server/MoveRoom.js';
import { ROLE_TUNE } from '../shared/roles.js';
const N = Number(process.argv[2]) || 40, DIFF = process.argv[3] || 'normal', FL = Number(process.argv[4]) || 1;
const SEATS = ['wrapper', 'hauler', 'loader', null];
const SHARES = (process.argv[5] || '0,0.25,0.5,1').split(',').map(Number);
function play(seed, order) {
  const room = new MoveRoom(); room.onMessage = () => {}; room.setSimulationInterval = () => {}; room.clients = []; room.broadcast = () => {};
  room.onCreate({ seed, difficulty: DIFF, game: 'classic', mode: 'load', floors: FL });
  room.newLevel(); room.resetWorld();
  for (let i = 0; i < 4; i++) room.addBot();
  [...room.bots.values()].forEach((b, i) => { b.p.role = order[i]; });
  room.startRound();
  let t = 0;
  for (; t < 1000 && room.phase !== 'results'; t += 0.05) room.tick(0.05);
  const out = {};
  [...room.bots.values()].forEach((b, i) => { out[order[i] || 'none'] = { score: b.p.score, loaded: b.p.loaded, wrapPay: b.p.wrapPay || 0, wraps: b.p.wraps || 0 }; });
  return { t, out, done: room.phase === 'results' };
}
console.log(`Full Load, ${N} rounds per setting, ${DIFF} bots, ${FL} floor(s). Seats rotate each round.`);
console.log('wrapShare  | Wrapper  Hauler  Loader   None  | crew total | round s');
for (const share of SHARES) {
  ROLE_TUNE.wrapShare = share;
  const sum = { wrapper: 0, hauler: 0, loader: 0, none: 0 }; let tt = 0, fin = 0;
  for (let r = 0; r < N; r++) {
    const order = SEATS.map((_, i) => SEATS[(i + r) % 4]); // rotate which seat holds which role
    const { t, out, done } = play(9000 + r * 97, order);
    for (const k of Object.keys(sum)) sum[k] += out[k]?.score || 0;
    tt += t; fin += done ? 1 : 0;
  }
  const avg = (k) => (sum[k] / N).toFixed(0).padStart(6);
  const total = Object.values(sum).reduce((a, b) => a + b, 0) / N;
  console.log(`${String(share).padEnd(10)} | ${avg('wrapper')}  ${avg('hauler')}  ${avg('loader')}  ${avg('none')} | ${total.toFixed(0).padStart(9)}  | ${(tt / N).toFixed(0)}`);
}
