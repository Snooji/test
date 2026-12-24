// The game's own rules, checked on a live room. Used by qa/invariants.mjs (whole AI rounds) and qa/chaos.mjs (people misbehaving).
// Each rule returns plain words when it is broken.
import { mergeItems } from '../shared/snap.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function brokenRules(room) {
  const bad = [], { players, items, grid } = room;
  const round = ['countdown', 'playing', 'meeting'].includes(room.phase);
  for (const p of players.values()) {
    if (![p.x, p.z, p.score, p.face].every(Number.isFinite)) bad.push('a mover has a position or score that is not a number');
    if (Math.abs(p.x) > 300 || Math.abs(p.z) > 300) bad.push('a mover left the world');
    if (p.energy != null && !(p.energy >= -0.001 && p.energy <= 1.001)) bad.push('energy outside 0..1');
    if (p.duel && !room.duels.has(p.duel)) bad.push('a mover is stuck in a tug-of-war that is over');
    if (!round) continue;
    if (p.carry && !items.get(p.carry)?.carriers?.includes(p.id)) bad.push('a mover holds a piece that does not know it');
    if (p.dolly && items.get(p.dolly)?.pusher !== p.id) bad.push('a mover pushes a hand truck that does not know it');
    if (p.flatDolly && items.get(p.flatDolly)?.pusher !== p.id) bad.push('a mover pushes a furniture dolly that does not know it');
    if (p.away && (p.carry || p.dolly || p.flatDolly) && !room.standIns.has(p.id)) bad.push('a mover who dropped out still holds something');
  }
  const riders = [];
  for (const it of items.values()) {
    if (![it.x, it.z].every(Number.isFinite)) bad.push(`a ${it.type} has a position that is not a number`);
    if (it.pusher && !players.has(it.pusher)) bad.push(`the ${it.type} is pushed by a mover who left`);
    if (it.carriers?.some(id => !players.has(id))) bad.push('a piece is carried by a mover who left');
    if (it.carriers?.length > 2) bad.push('more than 2 movers carry one piece');
    if (it.type === 'dolly') riders.push(...it.stack);
    if (it.type === 'flatdolly') riders.push(...it.stack, ...(it.piece ? [it.piece] : []));
    if ((it.state === 'loaded') !== grid.items.has(it.id)) bad.push(`a piece is ${it.state} but the truck ${grid.items.has(it.id) ? 'still has it' : 'does not have it'}`);
    if (it.state === 'loaded' && !it.g) bad.push('a loaded piece has no spot');
    if (!round) continue;
    if (it.state === 'carried' && !it.carriers.length) bad.push('a piece floats with nobody holding it');
    for (const id of it.carriers || []) if (players.get(id)?.carry && players.get(id).carry !== it.id) bad.push('a piece thinks a mover holds it, but they hold another');
    if (it.pusher && !['dolly', 'flatDolly'].some(k => players.get(it.pusher)?.[k] === it.id)) bad.push(`the ${it.type} thinks someone pushes it, but nobody does`);
  }
  if (new Set(riders).size !== riders.length) bad.push('one box rides in two places');
  for (const id of riders) if (!items.has(id)) bad.push('a dolly carries a piece that does not exist');
  if (round) {
    for (const it of items.values()) if (['dolly', 'flat'].includes(it.state) && !riders.includes(it.id)) bad.push('a piece is on a dolly that does not have it');
    for (const id of riders) if (!['dolly', 'flat'].includes(items.get(id)?.state)) bad.push(`a dolly lists a piece that is ${items.get(id)?.state}`);
  }
  const people = [...players.values()].filter(p => !p.bot);
  if (people.length && !people.some(p => p.id === room.hostId)) bad.push('nobody in the room is crew chief');
  if (people.some(p => !p.away) && players.get(room.hostId)?.away) bad.push('the crew chief is gone while others wait');
  return [...new Set(bad)];
}

/** What a player's screen gets: listens to broadcasts, rebuilds the item list, and says so if it ever differs from the server's. */
export function screenCheck(room) {
  const cache = {};
  return (snap) => {
    const wire = JSON.parse(JSON.stringify(snap)), bad = [];
    const holes = (v, path) => {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`screens were sent a broken number at ${path}`);
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) holes(v[k], Array.isArray(v) ? path + '[]' : `${path}.${k}`);
    };
    holes(snap, 'snap');
    const seen = new Map(mergeItems(wire, cache).items.map(i => [i.id, i]));
    for (const it of JSON.parse(JSON.stringify(room.snapshot().items))) if (!same(seen.get(it.id), it)) bad.push('screens show a piece differently from the server');
    return [...new Set(bad)];
  };
}
