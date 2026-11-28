// AI movers in Sabotage (pack the house). Fair play: they act on what they can see (canSee: 9 m, walls, darkness), the
// job list everyone gets, item labels and tells. Never on roles, tampered flags or what a room's boxes will be.
import { SAB } from '../../shared/sabotage.js';
import { FLOOR_DZ } from '../../shared/level.js';
import { pickSabotage } from './actions.js';
import { canSee } from './evidence.js';

const STRIKE_EVERY = { easy: 45, normal: 30, hard: 20 }; // seconds between an AI saboteur's sabotages, on average

const roomCentre = (L, ri) => { const r = L.rooms[ri]; return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 + FLOOR_DZ * (r.storey || 0) }; };

/** One decision for an AI mover in Sabotage. Returns true when it handled the tick (false = do the normal carrying work). */
export function sabThink(bot, dt) {
  const room = bot.room, sab = room.sab, p = bot.p, rng = bot.rng;
  if (p.ghost && !p.carry && rng() < 0.002) { /* ghosts keep working; nothing special */ }
  bot.sabT = (bot.sabT || 0) + dt;
  if (bot.nextStrike === undefined) bot.nextStrike = bot.sabT + (STRIKE_EVERY[bot.difficulty] || 30) * (0.6 + rng() * 0.8);

  // proof in hand: call the meeting (crew only ever get proof)
  if (sab.proof.has(p.id) && !room.meeting) { room.callMeeting(p.id); return true; }
  // a breakage I can see that nobody has reported: report it (sometimes; people don't always bother)
  if (!p.saboteur && !p.ghost) {
    const seen = sab.breakSpots.find(b => !b.reported && !b.aiTried?.has(p.id) && canSee(room.level, p, b, sab));
    if (seen) { (seen.aiTried ||= new Set()).add(p.id); if (rng() < 0.5) { room.callMeeting(p.id); return true; } }
  }

  // an AI saboteur in the middle of a sabotage stands still
  if (sab.sabHolds.has(p.id)) { bot.idle(); return true; }
  // an AI saboteur strikes now and then, only when no crew mover could see it
  if (p.saboteur && !p.ghost && bot.sabT >= bot.nextStrike && !(sab.cooldown.get(p.id) > 0)) {
    const watched = room.movers().some(o => o !== p && !p.partners?.includes(o.id) && room.isActive(o) && !o.ghost && canSee(room.level, o, p, sab));
    const job = !watched && !p.carry ? pickSabotage(sab, p) : null;
    if (job) {
      bot.idle(); room.sab.onSabotage(p);
      if (sab.sabHolds.has(p.id)) { bot.nextStrike = bot.sabT + (STRIKE_EVERY[bot.difficulty] || 30) * (0.6 + rng() * 0.8); return true; }
    }
  }

  const fb = sab.carrying(p, 'flatbox');
  if (fb) { bot.branch = 'pack'; return packWith(bot, dt); }
  if (p.carry) return false; // packed cargo: the normal carry-to-the-truck code

  // a burst box's pile I can see: fetch a flat box to repack it (crew; a saboteur's cover too)
  // (only the mover closest to it goes; one that couldn't get there leaves it alone for a while)
  const pile = [...room.items.values()].find(i => i.type === 'pile' && canSee(room.level, p, i, sab) && !(bot.skipUntil.get(i.id) > bot.t) && bot.fixerOf(i));
  // a box with a dangling tape strip I can see: re-tape it
  const taped = [...room.items.values()].find(i => i.tell === 'tape' && i.state === 'floor' && canSee(room.level, p, i, sab));
  if (taped && !p.saboteur) { bot.branch = 'retape'; return holdAt(bot, taped, dt); }
  // a wobbly wheel next to another mover: help fix it (two-mover job)
  const wheel = [...room.items.values()].find(i => i.tell === 'wheel' && canSee(room.level, p, i, sab));
  if (wheel && !p.saboteur && room.movers().some(o => o !== p && Math.hypot(o.x - wheel.x, o.z - wheel.z) < 1.6)) { bot.branch = 'wheel'; return holdAt(bot, wheel, dt); }
  // the lights are out somewhere / the pads are gone: someone has to go to the breaker
  const br = room.items.get('breaker');
  if (br && !p.saboteur && (sab.dark.size || sab.padsOutT > 0) && bot.fixerOf(br)) { bot.branch = 'breaker'; return holdAt(bot, br, dt); }
  // someone packing close by: be their partner
  for (const [id] of sab.packing) {
    const q = room.players.get(id);
    if (!q || q === p || !canSee(room.level, p, q, sab) || Math.hypot(q.x - p.x, q.z - p.z) > 6) continue;
    if ([...room.players.values()].some(o => o !== p && o !== q && o.in.hold && Math.hypot(o.x - q.x, o.z - q.z) <= SAB.PAIR_RADIUS)) continue;
    bot.branch = 'partner'; return holdAt(bot, q, dt, 0.9);
  }
  // rooms still to pack and not enough people packing: take a flat box
  const jobs = sab.jobsFor(p);
  const packers = room.movers().filter(o => sab.carrying(o, 'flatbox')).length;
  const leftToPack = [...sab.quota.values()].reduce((a, b) => a + b, 0);
  const wantPack = pile || (leftToPack > 0 && jobs.some(j => j.text.startsWith('Pack')) && packers < Math.max(1, Math.ceil(room.movers().length / 2)));
  if (wantPack && (pile || bot.packTurn !== false)) {
    bot.branch = 'getflat'; const st = room.items.get('flatstack');
    if (Math.hypot(st.x - p.x, st.z - p.z) > 1.2) {
      bot.goTo(st, dt, false);
      if (bot.noHeadway) { bot.noHeadway = false; bot.packTurn = false; } // crowded at the stack: go carry something instead
      return true;
    }
    bot.idle(); p.pending.tapN = 1; bot.packRoom = null; bot.forPile = pile?.id || null;
    bot.waitT = bot.react() * 0.5;
    return true;
  }
  bot.packTurn = rng() < 0.6; // otherwise carry packed pieces out for a while
  bot.branch = 'normal'; return false;
}

/** carrying a flat box: go to a room with boxes left (or the pile I'm after) and hold to pack it */
function packWith(bot, dt) {
  const room = bot.room, sab = room.sab, p = bot.p;
  const pile = bot.forPile && room.items.get(bot.forPile);
  if (pile) {
    if (Math.hypot(pile.x - p.x, pile.z - p.z) > 1.0) {
      p.in.hold = false; bot.goTo(pile, dt, false);
      if (bot.noHeadway) { bot.noHeadway = false; bot.skipUntil.set(pile.id, bot.t + 30); bot.forPile = null; } // can't get there: pack a room instead
      return true;
    }
    bot.idle(); p.in.hold = true; return true;
  }
  bot.forPile = null;
  if (bot.packRoom == null || !(sab.quota.get(bot.packRoom) > 0)) {
    const jobs = sab.jobsFor(p).filter(j => j.text.startsWith('Pack') && j.roomIndex != null);
    bot.packRoom = jobs.length ? jobs[Math.floor(bot.rng() * Math.min(2, jobs.length))].roomIndex : null;
    if (bot.packRoom == null) { bot.idle(); p.pending.tapN = 1; return true; } // nothing left to pack: put it down
  }
  const c = roomCentre(room.level, bot.packRoom);
  if (sab.roomAt(p.x, p.z) !== bot.packRoom || Math.hypot(c.x - p.x, c.z - p.z) > 2.5) { p.in.hold = false; bot.goTo(c, dt, false); return true; }
  bot.idle(); p.in.hold = true; return true;
}

/** walk to something and hold the action there */
function holdAt(bot, target, dt, reach = 1.0) {
  const p = bot.p;
  if (Math.hypot(target.x - p.x, target.z - p.z) > reach) { p.in.hold = false; bot.goTo(target, dt, false); return true; }
  bot.idle(); p.in.hold = true; return true;
}

/** meeting vote in Sabotage: proof first, then shared inspection results and what this mover saw; never a hunch */
export function sabVote(bot) {
  const room = bot.room, p = bot.p, m = room.meeting, others = room.activePlayers().filter(o => o !== p && !o.ghost);
  if (!others.length) return 'skip';
  const byName = (n) => others.find(o => o.name === n);
  if (p.saboteur) { // protect a partner (it knows who that is, nobody else); otherwise skip, or pile on someone innocent
    const partner = (o) => p.partners?.includes(o.id);
    const accused = m?.info?.proof && byName(m.info.proof.saboteur);
    const pick = others.filter(o => !partner(o) && o !== accused);
    return accused && !partner(accused) ? accused.id : bot.rng() < 0.3 && pick.length ? pick[Math.floor(bot.rng() * pick.length)].id : 'skip';
  }
  const proof = m?.info?.proof && byName(m.info.proof.saboteur);
  if (proof) return proof.id;
  for (const r of m?.info?.inspected || []) {
    if (!r.tampered) continue;
    const suspects = r.lastHandlers.map(byName).filter(Boolean).filter(o => o !== p);
    if (suspects.length === 1 && bot.rng() < bot.cfg.accuracy) return suspects[0].id;
  }
  const ranked = Object.entries(bot.sus).filter(([id]) => others.some(o => o.id === id)).sort((a, b) => b[1] - a[1]);
  if (ranked.length && ranked[0][1] >= 1 && bot.rng() < bot.cfg.accuracy) return ranked[0][0];
  return 'skip';
}
