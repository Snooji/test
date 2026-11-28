// AI movers in Sabotage (pack the house). Fair play: they act on what they can see (canSee: 9 m, walls, darkness), the
// job list everyone gets, item labels and tells. Never on roles, tampered flags or what a room's boxes will be.
import { SAB } from '../../shared/sabotage.js';
import { FLOOR_DZ } from '../../shared/level.js';
import { pickSabotage } from './actions.js';
import { canSee } from './evidence.js';

const TRUCK_SPOT = { x: 9.6, z: 0 }; // the foot of the ramp: in reach of the truck's stacks
/** a target an AI saboteur can see, from public information only (shown labels, visible tells): boxes on the floor
 *  (fragile-looking first), dollies, or the truck when there's a load in it */
function pickHunt(bot) {
  const room = bot.room, sab = room.sab, p = bot.p, out = [];
  for (const it of room.items.values()) {
    if (it.state !== 'floor' || it.tell || !canSee(room.level, p, it, sab)) continue;
    const shown = it.shownType || it.type, d = Math.hypot(it.x - p.x, it.z - p.z);
    if (['standard', 'heavy', 'fragile'].includes(it.type)) out.push({ id: it.id, score: d - (shown === 'fragile' ? 4 : 0) });
    else if (it.type === 'dolly' || it.type === 'flatdolly') out.push({ id: it.id, score: d + 2 });
    else if (it.type === 'flatstack' && !(bot.weakAt > bot.sabT - 60)) out.push({ id: it.id, score: d - 2 }); // not again so soon (its own memory)
  }
  if (!(bot.truckNext > bot.sabT) && [...room.items.values()].filter(i => i.state === 'loaded').length >= 3) out.push({ ...TRUCK_SPOT, score: Math.hypot(TRUCK_SPOT.x - p.x, TRUCK_SPOT.z - p.z) - 3 });
  out.sort((a, b) => a.score - b.score);
  const pick = out[Math.min(out.length - 1, Math.floor(bot.rng() * 2))];
  return pick ? { ...pick, until: bot.sabT + 25 } : null;
}

const near = (p, it) => Math.hypot(it.x - p.x, it.z - p.z) <= SAB.TELL_SIGHT_M; // close enough to notice a tell
const NOTICE = { easy: 0.35, normal: 0.5, hard: 0.65 }; // how often an AI spots a tell it walks past (people miss things)
/** close enough and paying attention: decided once per tell, the first time this mover is close to it */
function notices(bot, it) {
  if (!it.tell || !near(bot.p, it)) return false;
  const key = it.id + ':' + it.tell, seen = (bot.noticed ||= new Map());
  if (!seen.has(key)) seen.set(key, bot.rng() < (NOTICE[bot.difficulty] ?? NOTICE.normal));
  return seen.get(key);
}
const STRIKE_EVERY = { easy: 14, normal: 7, hard: 5 }; // seconds between an AI saboteur's sabotages, on average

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

  // anyone (but a partner) who could see me right now; the same check a player makes by looking round
  const watched = () => room.movers().some(o => o !== p && !p.partners?.includes(o.id) && room.isActive(o) && !o.ghost && canSee(room.level, o, p, sab));
  // mid-sabotage it stands still, and calls it off (presses again) the moment someone comes into view
  if (sab.sabHolds.has(p.id)) {
    if (p.saboteur && sab.sabHolds.get(p.id).action !== 'inspect' && watched()) { room.sab.onSabotage(p); bot.nextStrike = bot.sabT + 6 + rng() * 6; return false; }
    bot.idle(); return true;
  }
  // an AI saboteur strikes now and then, only when no crew mover could see it
  if (p.saboteur && !p.ghost && bot.sabT >= bot.nextStrike && !(sab.cooldown.get(p.id) > 0)) {
    const seen = watched();
    const job = !seen && !p.carry ? pickSabotage(sab, p) : null;
    if (job) {
      bot.idle(); room.sab.onSabotage(p);
      if (sab.sabHolds.has(p.id)) { bot.hunt = null; const act = sab.sabHolds.get(p.id).action; if (act === 'pullTruck') bot.truckNext = bot.sabT + 90; if (act === 'weaken') bot.weakAt = bot.sabT; bot.nextStrike = bot.sabT + (STRIKE_EVERY[bot.difficulty] || 30) * (0.6 + rng() * 0.8); return true; }
    }
    // nothing in reach: go after something it can see (a box, a dolly, the truck), the way a player would
    if (!p.carry) {
      if (!bot.hunt || bot.sabT > bot.hunt.until || (bot.hunt.id && !room.items.has(bot.hunt.id))) bot.hunt = pickHunt(bot);
      const tg = bot.hunt && (bot.hunt.id ? room.items.get(bot.hunt.id) : bot.hunt);
      if (tg && Math.hypot(tg.x - p.x, tg.z - p.z) > 0.9) {
        bot.branch = 'hunt'; bot.goTo(tg, dt, false);
        if (bot.noHeadway) { bot.noHeadway = false; bot.hunt = null; bot.nextStrike = bot.sabT + 8; }
        return true;
      }
      if (tg && seen) { bot.idle(); return true; } // there, but watched: loiter a moment (until the hunt times out)
      if (!tg) bot.nextStrike = bot.sabT + 5;
    }
  }

  const fb = sab.carrying(p, 'flatbox');
  if (fb) { bot.branch = 'pack'; return packWith(bot, dt); }
  if (p.carry) return false; // packed cargo: the normal carry-to-the-truck code

  // a burst box's pile I can see: fetch a flat box to repack it (crew; a saboteur's cover too)
  // (only the mover closest to it goes; one that couldn't get there leaves it alone for a while)
  const pile = [...room.items.values()].find(i => i.type === 'pile' && canSee(room.level, p, i, sab) && !(bot.skipUntil.get(i.id) > bot.t) && bot.fixerOf(i));
  // the Inspector: a tell or a burst box it notices gets inspected; a tampered one with names on it is worth a meeting
  if (p.role === 'inspector' && !p.ghost) {
    const mine = sab.inspected.filter(r => r.by === p.name && r.at >= (bot.inspectSeen || 0));
    if (mine.length) { bot.inspectSeen = Math.round(room.elapsed || 0) + 1; if (mine.some(r => r.tampered && r.lastHandlers.length) && !room.meeting) { room.callMeeting(p.id); return true; } }
    const sus = !p.carry && !(sab.cooldown.get(p.id) > 0) && [...room.items.values()].find(i => (i.tell || i.type === 'pile') && i.state === 'floor'
      && (i.type === 'pile' ? near(p, i) : notices(bot, i)) && !(bot.inspectedIds?.has(i.id)) && canSee(room.level, p, i, sab));
    if (sus) {
      bot.branch = 'inspect';
      if (Math.hypot(sus.x - p.x, sus.z - p.z) > 1.1) { p.in.hold = false; bot.goTo(sus, dt, false); if (bot.noHeadway) { bot.noHeadway = false; (bot.inspectedIds ||= new Set()).add(sus.id); } return true; }
      (bot.inspectedIds ||= new Set()).add(sus.id); bot.idle(); room.sab.onSabotage(p); return true;
    }
  }
  // a box with a dangling tape strip I can see: re-tape it
  const taped = [...room.items.values()].find(i => i.tell === 'tape' && i.state === 'floor' && notices(bot, i) && canSee(room.level, p, i, sab) && !(bot.skipUntil.get(i.id) > bot.t) && bot.fixerOf(i));
  if (taped && !p.saboteur) { bot.branch = 'retape'; return holdAt(bot, taped, dt, 1.2); }
  // a wobbly wheel next to another mover: help fix it (two-mover job)
  const wheel = [...room.items.values()].find(i => i.tell === 'wheel' && notices(bot, i) && canSee(room.level, p, i, sab) && !(bot.skipUntil.get(i.id) > bot.t));
  if (wheel && !p.saboteur && room.movers().some(o => o !== p && Math.hypot(o.x - wheel.x, o.z - wheel.z) < 1.6)) { bot.branch = 'wheel'; return holdAt(bot, wheel, dt); }
  // the lights are out somewhere / the pads are gone: someone has to go to the breaker
  const br = room.items.get('breaker');
  if (br && !p.saboteur && (sab.dark.size || sab.padsOutT > 0) && bot.fixerOf(br)) { bot.branch = 'breaker'; return holdAt(bot, br, dt); }
  // packing, from what anyone can see: piles of belongings, each room's flat boxes, who is packing what
  const items = [...room.items.values()];
  const flatsIn = (ri) => items.find(i => i.type === 'roomflats' && i.room === ri)?.count || 0;
  const packingNow = new Set(room.movers().filter(o => o !== p && o.task?.kind === 'pack').map(o => o.task.id));
  // already packing (or partnering) at a pile: stay with it until it's done (letting go starts it over)
  const doing = p.in.hold && p.task?.kind === 'pack' && room.items.get(p.task.id);
  if (doing) { bot.branch = 'pack'; return holdAt(bot, doing, dt, 0.9); }
  // someone packing close by: be their partner (stand at the same pile)
  for (const q of room.movers()) {
    if (q === p || q.task?.kind !== 'pack' || !canSee(room.level, p, q, sab) || Math.hypot(q.x - p.x, q.z - p.z) > 6) continue;
    const at = room.items.get(q.task.id);
    if (!at || room.movers().some(o => o !== p && o !== q && o.in.hold && Math.hypot(o.x - at.x, o.z - at.z) <= 1.3)) continue;
    bot.branch = 'partner'; return holdAt(bot, at, dt, 0.9);
  }
  // a burst box's spill I can see, in a room with flat boxes set down: repack it
  if (pile && flatsIn(pile.room) > 0 && !packingNow.has(pile.id)) { bot.branch = 'repack'; return holdAt(bot, pile, dt, 0.9); }
  // a pile of belongings I can see, in a room with flat boxes set down and nobody on it: pack it
  const mine = items.filter(i => i.type === 'stuff' && flatsIn(i.room) > 0 && !packingNow.has(i.id) && !(bot.skipUntil.get(i.id) > bot.t) && canSee(room.level, p, i, sab))
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (mine && bot.packTurn !== false) { bot.branch = 'pack'; return holdAt(bot, mine, dt, 0.9); }
  // rooms short of flat boxes (their piles minus the flat boxes there or on their way): fetch a bundle
  let short = 0;
  for (const [ri, n] of sab.quota) short += Math.max(0, n - flatsIn(ri));
  for (const o of room.movers()) if (o !== p) short -= sab.carrying(o, 'flatbox')?.count || 0;
  if ((short > 0 || pile) && (pile || bot.packTurn !== false)) {
    bot.branch = 'getflat'; const st = room.items.get('flatstack');
    if (Math.hypot(st.x - p.x, st.z - p.z) > 1.2) {
      bot.goTo(st, dt, false);
      if (bot.noHeadway) { bot.noHeadway = false; bot.packTurn = false; } // crowded at the stack: go carry something instead
      return true;
    }
    bot.idle(); p.pending.tapN = 1; bot.packRoom = null; bot.forPile = pile?.id || null;
    bot.wantFlats = pile ? 1 : Math.max(1, Math.min(SAB.FLAT_BUNDLE, short));
    bot.waitT = bot.react() * 0.5;
    return true;
  }
  bot.packTurn = rng() < 0.6; // otherwise carry packed pieces out for a while
  bot.branch = 'normal'; return false;
}

/** carrying flat boxes: take as many as wanted, then to the spill I'm after (repack it), or into a room short of them (set them down) */
function packWith(bot, dt) {
  const room = bot.room, sab = room.sab, p = bot.p, fb = sab.carrying(p, 'flatbox');
  const st = room.items.get('flatstack');
  if (fb.count < (bot.wantFlats || 1) && st && Math.hypot(st.x - p.x, st.z - p.z) < 1.3) { bot.idle(); p.pending.tapN = 1; return true; }
  const pile = bot.forPile && room.items.get(bot.forPile);
  if (pile) {
    if (Math.hypot(pile.x - p.x, pile.z - p.z) > 0.9) {
      p.in.hold = false; bot.goTo(pile, dt, false);
      if (bot.noHeadway) { bot.noHeadway = false; bot.skipUntil.set(pile.id, bot.t + 30); bot.forPile = null; } // can't get there: a room instead
      return true;
    }
    bot.idle(); p.in.hold = true; return true;
  }
  bot.forPile = null;
  const items = [...room.items.values()];
  const flatsIn = (ri) => items.find(i => i.type === 'roomflats' && i.room === ri)?.count || 0;
  if (bot.packRoom == null || !(sab.quota.get(bot.packRoom) > 0) || bot.skipUntil.get('room' + bot.packRoom) > bot.t) {
    const rooms = [...sab.quota.entries()].filter(([ri, n]) => n > 0 && !(bot.skipUntil.get('room' + ri) > bot.t))
      .map(([ri, n]) => ({ ri, need: n - flatsIn(ri), d: Math.hypot(roomCentre(room.level, ri).x - p.x, roomCentre(room.level, ri).z - p.z) }))
      .sort((a, b) => (b.need > 0) - (a.need > 0) || a.d - b.d);
    bot.packRoom = rooms.length ? rooms[Math.min(rooms.length - 1, Math.floor(bot.rng() * 2))].ri : null;
    if (bot.packRoom == null) { bot.idle(); return false; } // nothing left to pack
  }
  // into the room, by one of its piles; then set the flat boxes down
  const target = items.find(i => i.type === 'stuff' && i.room === bot.packRoom) || roomCentre(room.level, bot.packRoom);
  if (sab.roomAt(p.x, p.z) !== bot.packRoom || Math.hypot(target.x - p.x, target.z - p.z) > 1.6) {
    p.in.hold = false; bot.goTo(target, dt, false);
    if (bot.noHeadway) { bot.noHeadway = false; bot.skipUntil.set('room' + bot.packRoom, bot.t + 30); bot.packRoom = null; }
    return true;
  }
  bot.idle(); p.pending.tapN = 1; bot.packRoom = null; return true;
}

/** walk to something and hold the action there */
function holdAt(bot, target, dt, reach = 1.0) {
  const p = bot.p;
  if (p.in.hold && bot.holdingAt === target.id) reach += 0.35; // already at it: a nudge from the crowd doesn't make it let go
  bot.holdingAt = target.id;
  if (Math.hypot(target.x - p.x, target.z - p.z) > reach) {
    p.in.hold = false; bot.goTo(target, dt, false);
    if (bot.noHeadway && target.id) { bot.noHeadway = false; bot.skipUntil.set(target.id, bot.t + 20); } // can't get to it: leave it a while
    return true;
  }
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
    // two names on a tampered box: one of them did it (or neither, if a partner moved it). A coin-flip guess, sometimes
    if (suspects.length === 2 && bot.rng() < bot.cfg.accuracy * 0.5) return suspects[bot.rng() < 0.5 ? 0 : 1].id;
  }
  const ranked = Object.entries(bot.sus).filter(([id]) => others.some(o => o.id === id)).sort((a, b) => b[1] - a[1]);
  if (ranked.length && ranked[0][1] >= 1 && bot.rng() < bot.cfg.accuracy) return ranked[0][0];
  return 'skip';
}
