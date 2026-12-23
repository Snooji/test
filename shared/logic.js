// Pure game rules shared by server (and optionally client). No I/O here.

export const GRID = { W: 4, D: 4, H: 4 };

export const ITEM_TYPES = {
  standard: { label: 'Standard Box', w: 1, d: 1, pts: 10, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0xc89b5f },
  heavy:    { label: 'Heavy Box',    w: 1, d: 1, pts: 20, heavy: true,  fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0x5d6677 },
  fragile:  { label: 'Fragile Box',  w: 1, d: 1, pts: 15, heavy: false, fragile: true,  furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0xffd84a },
  // floor lamp shaped like a lower-case "r": a 2-high pole with an arm off the top (cells are [x, y, z])
  lamp:     { label: 'Floor Lamp',   w: 2, d: 1, h: 2, cells: [[0, 0, 0], [0, 1, 0], [1, 1, 0]], pts: 30, heavy: false, fragile: false, furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: false, color: 0xff9ad5 },
  couch:    { label: 'Couch',        w: 3, d: 1, h: 1, pts: 70, heavy: true,  fragile: false, furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: true,  color: 0x5b7cfa },
  desk:     { label: 'Desk',         w: 2, d: 1, pts: 50, heavy: true,  fragile: false, furniture: true,  needsWrap: false, needsDisassemble: true,  teamCarry: true,  color: 0x9c6b3c },
  bed:      { label: 'Bed',          w: 2, d: 3, h: 1, pts: 90, heavy: true,  fragile: false, furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: true,  color: 0xa78bfa },
  // a hand truck: not cargo. Push it around, stack up to 3 boxes, feed them into the truck one by one
  flatdolly: { label: 'Furniture Dolly', w: 2, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0x8f88aa },
  dolly:    { label: 'Dolly',        w: 1, d: 1, pts: 0,  heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0x8f88aa },
  // round 11: a dresser stands 2 cells tall (heavy, scuffs unless wrapped); a coffee table is a light 2x1 piece
  dresser:  { label: 'Dresser',      w: 1, d: 1, h: 2, pts: 35, heavy: true,  fragile: false, furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: false, color: 0x8b5e3c },
  coffeetable: { label: 'Coffee Table', w: 2, d: 1, h: 1, pts: 25, heavy: false, fragile: false, furniture: true, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0xa9744a },
  // more things to move: a comfy armchair (wrap it), a TV (fragile: wrap it, don't stack on it), a tall bookshelf (heavy)
  armchair: { label: 'Armchair',     w: 1, d: 1, h: 1, pts: 25, heavy: false, fragile: false, furniture: true, needsWrap: true,  needsDisassemble: false, teamCarry: false, color: 0xc0703f },
  tv:       { label: 'TV',           w: 2, d: 1, h: 1, pts: 35, heavy: false, fragile: true,  furniture: true, needsWrap: true,  needsDisassemble: false, teamCarry: false, color: 0x2b2b33 },
  bookshelf: { label: 'Bookshelf',   w: 1, d: 1, h: 2, pts: 35, heavy: true,  fragile: false, furniture: true, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0x7a5233 },
  // round 12: more to move. An upright piano (heavy, two movers), an aquarium (fragile, two movers), a bike, a houseplant, a guitar
  piano:    { label: 'Piano',        w: 2, d: 1, h: 2, pts: 110, heavy: true,  fragile: false, furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: true,  color: 0x2a2a31 },
  aquarium: { label: 'Aquarium',     w: 2, d: 1, h: 1, pts: 80,  heavy: false, fragile: true,  furniture: true,  needsWrap: true,  needsDisassemble: false, teamCarry: true,  color: 0x4fb3c8 },
  // a bike: two wheels along the floor and the handlebars up at one end (cells are [x, y, z])
  bike:     { label: 'Bike',         w: 2, d: 1, h: 2, cells: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], pts: 30, heavy: false, fragile: false, furniture: true, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0xe63946 },
  houseplant: { label: 'Houseplant', w: 1, d: 1, h: 2, pts: 20, heavy: false, fragile: true,  furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, color: 0x4caf50 },
  guitar:   { label: 'Guitar',       w: 2, d: 1, h: 1, pts: 35, heavy: false, fragile: true,  furniture: false, needsWrap: true,  needsDisassemble: false, teamCarry: false, color: 0xd9822b },
  // Sabotage (pack the house) props: not cargo
  flatstack: { label: 'Flat Boxes',  w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0xc8955a },
  flatbox:   { label: 'Flat Box',    w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0xc8955a },
  stuff:     { label: 'Belongings',  w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0x8a6a9a },
  roomflats: { label: 'Flat Boxes',  w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0xc8955a },
  pile:      { label: 'Spilled Box', w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0xa87842 },
  padcrate:  { label: 'Moving Pads', w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0x2f5fd0 },
  breaker:   { label: 'Breaker Box', w: 1, d: 1, pts: 0, heavy: false, fragile: false, furniture: false, needsWrap: false, needsDisassemble: false, teamCarry: false, tool: true, color: 0x8a8f96 },
  table:    { label: 'Table',        w: 2, d: 1, pts: 40, heavy: true,  fragile: false, furniture: true,  needsWrap: false, needsDisassemble: true,  teamCarry: true,  color: 0xb07d4f },
};

/** House twists a crew can pick in the lobby (besides 'none'). */
export const TWISTS = ['zerog', 'mansion', 'rain', 'pup'];
export const TWIST_LABEL = { none: 'no twist', zerog: 'Zero-G', mansion: 'Moon Mansion', rain: 'Rainy Day', pup: 'Runaway Pup' };
/** Rainy Day: carrying is 8% slower and drains stamina 25% faster. */
export const RAIN = { carryMult: 0.92, drainMult: 1.25 };

export const RULES = {
  HELPER_BONUS: 5,
  PENALTY: 15,
  MAX_STRIKES: 2,
  MEETING_SECONDS: 25,
  WRAP_SECONDS: 2.5,
  DISASSEMBLE_SECONDS: 3,
  REVIVE_SECONDS: 60,
  REVIVE_RADIUS: 2.2,
  MODES: { '3min': 180, '5min': 300, 'load': 900 },
};

/** Can `rescuer` revive downed teammate `target`? Pure rule check shared by server & client. */
export function canRevive(rescuer, target, radius = RULES.REVIVE_RADIUS) {
  if (!rescuer || !target || rescuer.id === target.id) return false;
  if (!target.downed || rescuer.downed || rescuer.out || rescuer.spectator) return false;
  if (!rescuer.team || rescuer.team !== target.team) return false;
  return Math.hypot(rescuer.x - target.x, rescuer.z - target.z) <= radius;
}

/** Quick-chat allowlist: players may only send preset phrases (no free-typed text). */
export const PROXIMITY_CHAT_RADIUS = 12;
export const REPORT_REASONS = ['griefing', 'harassment', 'cheating', 'inappropriate_name', 'other'];
export const QUICK_CHAT_PRESETS = [
  // Gameplay / Teamwork
  { id: 'help',       text: 'Need a hand!',           category: 'play' },
  { id: 'omw',        text: 'On my way!',             category: 'play' },
  { id: 'heavy',      text: 'Heavy piece here!',      category: 'play' },
  { id: 'fragile',    text: 'Watch out — fragile!',   category: 'play' },
  { id: 'wrap',       text: 'Wrap this first!',       category: 'play' },
  { id: 'revive',     text: 'Revive me!',             category: 'play' },
  { id: 'coming_rev', text: 'Hold on, reviving you!', category: 'play' },
  { id: 'thanks',     text: 'Thanks!',                category: 'play' },
  { id: 'nice',       text: 'Nice load!',             category: 'play' },
  { id: 'oops',       text: 'Oops!',                  category: 'play' },
  // Lobby / Results
  { id: 'ready',      text: 'Ready!',                 category: 'lobby' },
  { id: 'lets_go',    text: "Let's go! 🚚",           category: 'lobby' },
  { id: 'wait',       text: 'Wait for me',            category: 'lobby' },
  { id: 'gg',         text: 'GG 🎉',                  category: 'lobby' },
  // Meeting
  { id: 'not_me',     text: 'Not me!',                category: 'meeting' },
  { id: 'saw_truck',  text: 'I saw it at the truck',  category: 'meeting' },
  { id: 'skip',       text: 'Skip, no proof',         category: 'meeting' },
];
const QUICK_BY_ID = new Map(QUICK_CHAT_PRESETS.map(p => [p.id, p]));
const QUICK_BY_TEXT = new Map(QUICK_CHAT_PRESETS.map(p => [p.text, p]));

/**
 * Validate & resolve a quick-chat input against the preset allowlist.
 * Accepts `{ presetId, text, targetId }` or a preset ID / exact preset phrase string.
 * Returns `{ id, text }` or `null` when rejected.
 */
export function resolveQuickChat(input, players = []) {
  const obj = input && typeof input === 'object' ? input : null;
  const presetId = typeof obj?.presetId === 'string' ? obj.presetId.trim() : null;
  const rawText = typeof input === 'string' ? input.trim() : typeof obj?.text === 'string' ? obj.text.trim() : '';
  if (presetId === 'accuse') {
    const target = players.find(p => p && p.id === String(obj?.targetId || ''));
    return target ? { id: 'accuse', text: `It was ${target.name}!` } : null;
  }
  if (presetId && QUICK_BY_ID.has(presetId)) {
    const p = QUICK_BY_ID.get(presetId);
    return { id: p.id, text: p.text };
  }
  if (rawText) {
    if (QUICK_BY_ID.has(rawText)) {
      const p = QUICK_BY_ID.get(rawText);
      return { id: p.id, text: p.text };
    }
    if (QUICK_BY_TEXT.has(rawText)) {
      const p = QUICK_BY_TEXT.get(rawText);
      return { id: p.id, text: p.text };
    }
    // Meeting accusation button sends "It was <PlayerName>!" for a player currently in the room
    const m = /^It was (.+)!$/.exec(rawText);
    if (m && players.some(p => p && p.name === m[1])) return { id: 'accuse', text: rawText };
  }
  return null;
}

const orientCache = new Map();

/** All 24 proper rotations of 3D space as [[axis, sign] x3] (signed permutation, det +1). */
const ROTATIONS = (() => {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const parity = (p) => (p[0] > p[1]) + (p[0] > p[2]) + (p[1] > p[2]);
  for (const p of perms) for (let m = 0; m < 8; m++) {
    const sg = [m & 1 ? -1 : 1, m & 2 ? -1 : 1, m & 4 ? -1 : 1];
    const det = (parity(p) % 2 ? -1 : 1) * sg[0] * sg[1] * sg[2];
    if (det === 1) out.push(p.map((a, i) => [a, sg[i]]));
  }
  // identity first so orientation 0 is the item as it was designed
  out.sort((a, b) => (a.every(([ax, sg], i) => ax === i && sg === 1) ? -1 : 0) - (b.every(([ax, sg], i) => ax === i && sg === 1) ? -1 : 0));
  return out;
})();

function baseCells(t) {
  if (t.cells) return t.cells;
  const out = [];
  for (let x = 0; x < t.w; x++) for (let y = 0; y < (t.h || 1); y++) for (let z = 0; z < t.d; z++) out.push([x, y, z]);
  return out;
}

/** Every distinct way to set an item in the truck: all rotations and flips of its shape. */
export function orientations(type) {
  if (orientCache.has(type)) return orientCache.get(type);
  const t = ITEM_TYPES[type];
  const base = baseCells(t);
  const seen = new Set(), out = [];
  for (const rot of ROTATIONS) {
    let cells = base.map(c => rot.map(([ax, sg]) => sg * c[ax]));
    const mn = [0, 1, 2].map(i => Math.min(...cells.map(c => c[i])));
    cells = cells.map(c => c.map((v, i) => v - mn[i])).sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
    const key = cells.map(c => c.join(',')).join(';');
    if (seen.has(key)) continue;
    seen.add(key);
    const w = Math.max(...cells.map(c => c[0])) + 1, h = Math.max(...cells.map(c => c[1])) + 1, d = Math.max(...cells.map(c => c[2])) + 1;
    out.push({ w, d, h, cells });
  }
  orientCache.set(type, out);
  return out;
}

const pickOrient = (type, rot) => { const o = orientations(type); return o[((rot % o.length) + o.length) % o.length]; };

/** Bounding size of an item at orientation index `rot` (wraps around). */
export function footprint(type, rot = 0) {
  const { w, d, h } = pickOrient(type, rot);
  return { w, d, h };
}

/** Cells [x, y, z] an item occupies at orientation `rot`, relative to its anchor. */
export function shapeCells(type, rot = 0) { return pickOrient(type, rot).cells; }

export const ORIENT_LABEL = (f) => f.h >= 3 ? 'standing up' : f.h === 2 ? 'on its side' : 'lying flat';

/** Empty truck cells: how many, and how many are open from above (nothing stacked over them, so still fillable from the top). */
export function gridGaps(grid) {
  let empty = 0, open = 0;
  for (let x = 0; x < GRID.W; x++) for (let z = 0; z < GRID.D; z++) {
    const col = grid.cells[x][z];
    let top = -1; for (let y = GRID.H - 1; y >= 0; y--) if (col[y]) { top = y; break; }
    for (let y = 0; y < GRID.H; y++) if (!col[y]) { empty++; if (y > top) open++; }
  }
  return { empty, open };
}

export function createGrid() {
  const cells = [];
  for (let x = 0; x < GRID.W; x++) {
    cells.push([]);
    for (let z = 0; z < GRID.D; z++) cells[x].push(new Array(GRID.H).fill(null));
  }
  return { cells, items: new Map() };
}

/** Deep copy, so AI can try placements without touching the real truck. */
export function cloneGrid(grid) {
  return {
    cells: grid.cells.map(col => col.map(stack => stack.slice())),
    items: new Map([...grid.items].map(([k, v]) => [k, { ...v }])),
  };
}

function colTop(grid, x, z) {
  const col = grid.cells[x][z];
  for (let y = GRID.H - 1; y >= 0; y--) if (col[y] !== null) return y + 1;
  return 0;
}

/** Resting y for a w×d×h block anchored at (x,z); -1 if out of bounds or it would poke out the top. */
export function dropHeight(grid, x, z, w, d, h = 1) {
  if (x < 0 || z < 0 || x + w > GRID.W || z + d > GRID.D) return -1;
  let y = 0;
  for (let i = x; i < x + w; i++) for (let k = z; k < z + d; k++) y = Math.max(y, colTop(grid, i, k));
  return y + h > GRID.H ? -1 : y;
}

function fill(grid, rec, val) {
  for (const [cx, cy, cz] of rec.cells) grid.cells[rec.x + cx][rec.z + cz][rec.y + cy] = val;
}

/** Lowest cell of the shape in each (x, z) column it covers. */
function columnsOf(cells) {
  const m = new Map();
  for (const [x, y, z] of cells) { const k = x + ',' + z; if (!m.has(k) || m.get(k)[2] > y) m.set(k, [x, z, y]); }
  return [...m.values()];
}

/** Resting anchor y for a shape dropped at (x, z); -1 if out of bounds or it would poke out the top. */
export function shapeDrop(grid, cells, x, z) {
  let y = 0, top = 0;
  for (const [cx, cy, cz] of cells) {
    if (x + cx < 0 || z + cz < 0 || x + cx >= GRID.W || z + cz >= GRID.D) return -1;
    top = Math.max(top, cy);
  }
  for (const [cx, cz, low] of columnsOf(cells)) y = Math.max(y, colTop(grid, x + cx, z + cz) - low);
  return y + top >= GRID.H ? -1 : y;
}

export function removeFromGrid(grid, id) { removeItem(grid, id); }

function removeItem(grid, id) {
  const rec = grid.items.get(id);
  if (!rec) return;
  fill(grid, rec, null);
  grid.items.delete(id);
}

/**
 * Drop an item into the grid.
 * item: {id, type, wrapped, loaderIds?}
 * returns {ok, y, broken: string[], reason?}
 */
export function placeItem(grid, item, x, z, rot = 0) {
  const { w, d, h, cells } = pickOrient(item.type, rot);
  let y = shapeDrop(grid, cells, x, z);
  if (y < 0) return { ok: false, y: -1, broken: [], reason: x < 0 || z < 0 || x + w > GRID.W || z + d > GRID.D ? 'out' : 'full' };
  const t = ITEM_TYPES[item.type];

  // An unwrapped item that needs wrapping breaks itself (only lamps are breakable this way).
  if (item.type === 'lamp' && !item.wrapped) return { ok: true, y, broken: [item.id], selfBroken: true };

  const broken = [];
  // Heavy items & furniture crush fragile boxes directly beneath them; repeat as it settles.
  if (t.heavy || t.furniture) {
    for (let guard = 0; guard < GRID.H; guard++) {
      const crushed = new Set();
      for (const [cx, cz, low] of columnsOf(cells)) {
        if (y + low === 0) continue;
        const below = grid.cells[x + cx][z + cz][y + low - 1];
        if (below && ITEM_TYPES[grid.items.get(below).type].fragile) crushed.add(below);
      }
      if (!crushed.size) break;
      for (const id of crushed) { removeItem(grid, id); broken.push(id); }
      y = shapeDrop(grid, cells, x, z);
    }
  }
  const rec = { id: item.id, type: item.type, x, y, z, w, d, h, rot, cells, wrapped: !!item.wrapped, loaderIds: item.loaderIds || [] };
  grid.items.set(item.id, rec);
  fill(grid, rec, item.id);
  return { ok: true, y, broken };
}

/** Can any of these item types still fit anywhere in the truck, in any orientation? */
export function canFitAny(grid, types) {
  for (const type of new Set(types)) for (const o of orientations(type))
    for (let x = 0; x <= GRID.W - o.w; x++) for (let z = 0; z <= GRID.D - o.d; z++) if (shapeDrop(grid, o.cells, x, z) >= 0) return true;
  return false;
}

/** An item can be pulled back out only if nothing rests on top of it. */
export function isRemovable(grid, id) {
  const rec = grid.items.get(id);
  if (!rec) return false;
  for (const [cx, cy, cz] of rec.cells) {
    const above = rec.y + cy + 1 < GRID.H ? grid.cells[rec.x + cx][rec.z + cz][rec.y + cy + 1] : null;
    if (above && above !== id) return false;
  }
  return true;
}

/** Top item in a truck column, or null. */
export function topItemAt(grid, gx, gz) {
  if (gx < 0 || gz < 0 || gx >= GRID.W || gz >= GRID.D) return null;
  for (let y = GRID.H - 1; y >= 0; y--) if (grid.cells[gx][gz][y]) return grid.cells[gx][gz][y];
  return null;
}

export function mulberryFor(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a "Full load" inventory that fills the 64-cell truck exactly, by packing it first.
 * Returns { pieces: type[], solution: [{id, type, gx, gz, rot}] } — the solution is a drop order
 * that leaves no gaps and crushes nothing, so the puzzle is always solvable.
 */
export function buildExactLoad(rng, opts = {}) {
  const soloOnly = !!opts.soloOnly;
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (let attempt = 0; attempt < 80; attempt++) {
    const grid = createGrid();
    const solution = [];
    let n = 0;
    const big = soloOnly
      ? shuffle(['lamp', 'dresser', 'coffeetable', ...(rng() < 0.7 ? ['tv'] : []), ...(rng() < 0.6 ? ['bookshelf'] : []), ...(rng() < 0.5 ? ['armchair'] : []), ...(rng() < 0.5 ? ['lamp'] : [])])
      : shuffle(['bed', 'couch', 'lamp', ...(rng() < 0.7 ? ['desk'] : []), ...(rng() < 0.6 ? ['table'] : []), ...(rng() < 0.5 ? ['lamp'] : [])]);
    const required = soloOnly ? new Set(['lamp', 'dresser', 'coffeetable']) : new Set(['bed', 'couch', 'lamp']);
    const flatFit = (cells, x, z) => {
      const y = shapeDrop(grid, cells, x, z);
      if (y < 0) return -1;
      for (const [cx, cz, low] of columnsOf(cells)) if (colTop(grid, x + cx, z + cz) !== y + low) return -1; // no gaps underneath
      return y;
    };
    let failed = false;
    for (const type of big) {
      // sprinkle a few boxes first so furniture doesn't always sit on the floor
      for (let k = Math.floor(rng() * 4); k--;) {
        const x = Math.floor(rng() * GRID.W), z = Math.floor(rng() * GRID.D);
        if (colTop(grid, x, z) < GRID.H - 1) { const id = 'p' + n++; placeItem(grid, { id, type: 'standard' }, x, z, 0); solution.push({ id, type: 'standard', gx: x, gz: z, rot: 0 }); }
      }
      const tries = [];
      orientations(type).forEach((o, rot) => { for (let x = 0; x <= GRID.W - o.w; x++) for (let z = 0; z <= GRID.D - o.d; z++) tries.push([rot, x, z]); });
      shuffle(tries);
      let placed = false;
      for (const [rot, x, z] of tries) {
        if (flatFit(orientations(type)[rot].cells, x, z) < 0) continue;
        const id = 'p' + n++;
        placeItem(grid, { id, type, wrapped: true }, x, z, rot);
        solution.push({ id, type, gx: x, gz: z, rot });
        placed = true; break;
      }
      if (!placed && required.has(type)) { failed = true; break; }
    }
    if (failed) continue;
    // fill every remaining cell with a box
    for (let x = 0; x < GRID.W; x++) for (let z = 0; z < GRID.D; z++) while (colTop(grid, x, z) < GRID.H) {
      const id = 'p' + n++;
      placeItem(grid, { id, type: 'standard' }, x, z, 0);
      solution.push({ id, type: 'standard', gx: x, gz: z, rot: 0 });
    }
    // give boxes their labels; a fragile box never ends up under something heavy
    const typeOf = new Map(solution.map(s => [s.id, s.type]));
    for (const s of solution) if (s.type === 'standard') { const r = rng(); typeOf.set(s.id, r < 0.3 ? 'heavy' : r < 0.6 ? 'fragile' : 'standard'); }
    for (const s of solution) {
      if (typeOf.get(s.id) !== 'fragile') continue;
      const rec = grid.items.get(s.id);
      const above = rec.y + 1 < GRID.H ? grid.cells[rec.x][rec.z][rec.y + 1] : null;
      if (above) { const t = ITEM_TYPES[typeOf.get(above)]; if (t.heavy || t.furniture) typeOf.set(s.id, 'standard'); }
    }
    for (const s of solution) s.type = typeOf.get(s.id);
    if (!solution.some(s => s.type === 'fragile') || !solution.some(s => s.type === 'heavy')) continue;
    return { pieces: solution.map(s => s.type), solution };
  }
  throw new Error('could not build an exact load');
}

/**
 * The truck drives off: how well does the load ride? Returns { damaged: [{id, type, reason, culpritIds}], safety: 0–100 }.
 * - A piece resting on less than half of its underside slides off and smashes, and smashes any fragile box it lands on.
 * - A fragile box or lamp that's only partly supported rattles loose and breaks.
 * - A lone tower (4 high, no neighbour taller than 1, not against a truck wall) tips its fragile top.
 * culpritIds = whoever loaded the piece that slid or toppled.
 */
export function driveOffCheck(grid) {
  const damaged = new Map();
  const add = (id, reason, culpritIds) => { if (!damaged.has(id)) damaged.set(id, { id, type: grid.items.get(id).type, reason, culpritIds: [...(culpritIds || [])] }); };
  const breaksEasily = (type) => ITEM_TYPES[type].fragile || type === 'lamp';
  for (const rec of grid.items.values()) {
    const cols = columnsOf(rec.cells);
    let supported = 0;
    for (const [cx, cz, low] of cols) { const y = rec.y + low; if (y === 0 || grid.cells[rec.x + cx][rec.z + cz][y - 1]) supported++; }
    const ratio = supported / cols.length;
    const label = ITEM_TYPES[rec.type].label.toLowerCase();
    if (ratio < 0.5) {
      add(rec.id, 'slid off its stack and smashed', rec.loaderIds);
      for (const [cx, cz, low] of cols) { // it falls into the gaps below
        const x = rec.x + cx, z = rec.z + cz;
        let y = rec.y + low - 1;
        if (y < 0 || grid.cells[x][z][y]) continue;
        while (y >= 0 && !grid.cells[x][z][y]) y--;
        if (y >= 0) { const vid = grid.cells[x][z][y]; if (ITEM_TYPES[grid.items.get(vid).type].fragile) add(vid, `got smashed by a sliding ${label}`, rec.loaderIds); }
      }
    } else if (ratio < 1 && breaksEasily(rec.type)) add(rec.id, 'rattled loose over a gap and broke', rec.loaderIds);
  }
  for (let x = 0; x < GRID.W; x++) for (let z = 0; z < GRID.D; z++) {
    if (colTop(grid, x, z) !== GRID.H) continue;
    const nbrs = [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]];
    const braced = nbrs.some(([nx, nz]) => nx < 0 || nz < 0 || nx >= GRID.W || nz >= GRID.D || colTop(grid, nx, nz) >= 2);
    if (braced) continue;
    const id = grid.cells[x][z][GRID.H - 1];
    const rec = grid.items.get(id);
    if (rec && breaksEasily(rec.type)) add(id, 'toppled off a wobbly tower', rec.loaderIds);
  }
  const total = grid.items.size;
  return { damaged: [...damaged.values()], safety: total ? Math.round((100 * (total - damaged.size)) / total) : 100 };
}

/**
 * Will this spot break a packing rule? For the aiming preview and the starting aim. grid.items only needs { type }.
 * Returns { y, issue } where issue is null or { kind, text, bad } (bad = something breaks, not just a packing penalty).
 */
export function spotCheck(grid, type, x, z, rot = 0) {
  const { cells } = pickOrient(type, rot), t = ITEM_TYPES[type];
  const y = shapeDrop(grid, cells, x, z);
  if (y < 0) return { y, issue: null };
  const typeOf = (id) => ITEM_TYPES[grid.items.get(id)?.type] || {};
  const cols = columnsOf(cells);
  const below = [];
  let sup = 0;
  for (const [cx, cz, low] of cols) {
    const yy = y + low;
    if (yy === 0) { sup++; continue; }
    const b = grid.cells[x + cx][z + cz][yy - 1];
    if (b) { sup++; below.push(typeOf(b)); }
  }
  const crushes = (t.heavy || t.furniture) && below.some(b => b.fragile);
  if (crushes) return { y, issue: { kind: 'crush', text: 'That would crush the fragile box under it', bad: true } };
  if (below.some(b => b.fragile)) return { y, issue: { kind: 'onFragile', text: 'Nothing goes on top of a fragile box', bad: false } };
  if (t.heavy && below.some(b => !b.heavy)) return { y, issue: { kind: 'heavyOnLight', text: 'Heavy goes on the bottom, not on a lighter box', bad: false } };
  if (sup < cols.length) return { y, issue: { kind: 'air', text: 'Part of it would rest on air', bad: false } };
  return { y, issue: null };
}

/** A good place to start aiming: no rule broken if possible, as low as it goes, then nearest the cab. */
export function bestSpot(grid, type) {
  let best = null;
  const rots = orientations(type).length;
  for (let rot = 0; rot < rots; rot++) for (let gz = 0; gz < GRID.D; gz++) for (let gx = 0; gx < GRID.W; gx++) {
    const { y, issue } = spotCheck(grid, type, gx, gz, rot);
    if (y < 0) continue;
    const score = (issue ? (issue.bad ? 1000 : 100) : 0) + y * 10 + gz + rot * 0.1;
    if (!best || score < best.score) best = { gx, gz, rot, score };
  }
  return best ? { gx: best.gx, gz: best.gz, rot: best.rot } : { gx: 1, gz: 0, rot: 0 };
}

/**
 * How well a piece is packed, for the end-of-round tally: 1 = perfect.
 * Partly resting on air ×0.75 · heavy sitting on a lighter box ×0.85 · fragile box with something on top ×0.8
 */
export function placementQuality(grid, id) {
  const rec = grid.items.get(id);
  if (!rec) return { q: 1, notes: [] };
  const t = ITEM_TYPES[rec.type];
  const notes = [];
  let q = 1, sup = 0;
  const below = new Set(), cols = columnsOf(rec.cells);
  for (const [cx, cz, low] of cols) {
    const y = rec.y + low;
    if (y === 0) { sup++; continue; }
    const b = grid.cells[rec.x + cx][rec.z + cz][y - 1];
    if (b) { sup++; below.add(b); }
  }
  if (sup < cols.length) { q *= 0.75; notes.push('partly resting on air'); }
  if (t.heavy && [...below].some(b => !ITEM_TYPES[grid.items.get(b).type].heavy)) { q *= 0.85; notes.push('heavy on a lighter box'); }
  if (t.fragile && rec.cells.some(([cx, cy, cz]) => { const y = rec.y + cy + 1; const a = y < GRID.H ? grid.cells[rec.x + cx][rec.z + cz][y] : null; return a && a !== id; })) { q *= 0.8; notes.push('fragile box buried under something'); }
  return { q: +q.toFixed(2), notes };
}

/** Plurality vote; ties broken by caller's own vote; no votes → 'skip'. */
export function tallyVotes(votes, callerId) {
  const counts = {};
  for (const v of Object.values(votes)) counts[v] = (counts[v] || 0) + 1;
  const entries = Object.entries(counts);
  if (!entries.length) return 'skip';
  const max = Math.max(...entries.map(e => e[1]));
  const top = entries.filter(e => e[1] === max).map(e => e[0]);
  if (top.length === 1) return top[0];
  const cv = votes[callerId];
  return cv && top.includes(cv) ? cv : 'skip';
}

// Suit colours you unlock by playing (profile = { games, wins }).
/** does this piece need two movers? Couches and beds do, except in Zero-G where they're weightless */
export function needsTwo(type, zeroG = false) { return !!ITEM_TYPES[type]?.teamCarry && !zeroG; }

// ---- dollies ----
export const DOLLY_BOXES = ['standard', 'heavy', 'fragile'];
/** furniture the two-wheel hand truck takes, upright and on its own: one-cell, one-mover pieces (a dresser, a bookshelf,
 *  an armchair). The furniture dolly takes any piece (desks and tables taken apart). Either way: a piece rides alone. */
export const handTruckPiece = (type) => { const t = ITEM_TYPES[type]; return !!t && t.furniture && !t.tool && !t.teamCarry && t.w === 1 && t.d === 1; };
/** a piece on the furniture dolly: [length along the push, width across] in metres. rot 0 = long-ways (its long side along
 *  the push: the way through hallways and doors), 1 = sideways (long side across, overhanging both sides of the deck).
 *  A bed rides on its long edge, as it's carried by hand (2 m tall, 1 m thick). */
export function flatLoadDims(type, rot = 0) {
  const t = ITEM_TYPES[type];
  if (!t) return [1.3, 1.1];
  const long = Math.max(t.w, t.d), short = type === 'bed' ? 1 : Math.min(t.w, t.d);
  return rot ? [short, long] : [long, short];
}
/** can this piece be turned between long-ways and sideways on the furniture dolly? */
export const flatTurns = (type) => { const [a, b] = flatLoadDims(type, 0); return a !== b; };


export const SHOP_SUITS = [
  { id: 'apricot', label: 'Apricot', color: 0xf39a73, cost: 60 },
  { id: 'sage', label: 'Sage', color: 0xa7bc8a, cost: 60 },
  { id: 'glacier', label: 'Glacier', color: 0x99c5df, cost: 60 },
  { id: 'mulberry', label: 'Mulberry', color: 0x885b85, cost: 60 },
  { id: 'ochre', label: 'Ochre', color: 0xbd8d48, cost: 60 },
  { id: 'coral', label: 'Coral', color: 0xe57575, cost: 60 },
  { id: 'dusty-rose', label: 'Dusty Rose', color: 0xc891a1, cost: 60 },
  { id: 'sea-glass', label: 'Sea Glass', color: 0x79b6af, cost: 60 },
  { id: 'clay', label: 'Clay', color: 0xb06d50, cost: 60 },
  { id: 'dune', label: 'Dune', color: 0xd8bd89, cost: 60 },
  { id: 'aurora', label: 'Aurora', color: 0x6ab89c, cost: 120 },
  { id: 'ember', label: 'Ember', color: 0xf05443, cost: 120 },
  { id: 'blue-nova', label: 'Blue Nova', color: 0x536fde, cost: 120 },
  { id: 'violet-orbit', label: 'Violet Orbit', color: 0x8c6de0, cost: 120 },
  { id: 'lunar-silver', label: 'Lunar Silver', color: 0xbfc4cb, cost: 120 },
  { id: 'pulsar', label: 'Pulsar', color: 0xf0d669, cost: 120 },
  { id: 'cobalt', label: 'Cobalt', color: 0x406598, cost: 120 },
  { id: 'rosette', label: 'Rosette', color: 0xc05782, cost: 120 },
  { id: 'mint-comet', label: 'Mint Comet', color: 0x99d8bc, cost: 120 },
  { id: 'graphite', label: 'Graphite', color: 0x626578, cost: 120 },
  { id: 'solar-flare', label: 'Solar Flare', color: 0xff7938, cost: 210 },
  { id: 'nebula', label: 'Nebula', color: 0xd76bcb, cost: 210 },
  { id: 'event-horizon', label: 'Event Horizon', color: 0x303557, cost: 210 },
  { id: 'moonstone', label: 'Moonstone', color: 0xe4d8fa, cost: 210 },
  { id: 'ice-giant', label: 'Ice Giant', color: 0x51ccf0, cost: 210 },
  { id: 'red-dwarf', label: 'Red Dwarf', color: 0xaa353f, cost: 210 },
  { id: 'starlight', label: 'Starlight', color: 0xfff3b6, cost: 210 },
  { id: 'titan', label: 'Titan', color: 0xc19bcb, cost: 210 },
  { id: 'europa', label: 'Europa', color: 0xbadae8, cost: 210 },
  { id: 'supernova', label: 'Supernova', color: 0xe895e6, cost: 210 },
];
export const suitCredits = (profile) => Math.max(0, 30 * (profile?.games || 0) + 10 * (profile?.wins || 0) - (profile?.suitSpent || 0));
export const SUITS = [
  { id: 'classic', label: 'Classic', color: null, games: 0, wins: 0 },
  { id: 'gold', label: 'Gold', color: 0xffc43d, games: 3, wins: 0 },
  { id: 'chrome', label: 'Chrome', color: 0xc9d2e3, games: 10, wins: 0 },
  { id: 'galaxy', label: 'Galaxy', color: 0x4b2fd1, games: 0, wins: 3 },
  { id: 'neon', label: 'Neon', color: 0x39ff88, games: 0, wins: 10 },
  ...SHOP_SUITS,
];
export const suitUnlocked = (id, profile) => { const s = SUITS.find(x => x.id === id); return !!s && (s.cost ? !!profile?.ownedSuits?.includes(id) : (profile?.games || 0) >= s.games && (profile?.wins || 0) >= s.wins); };

/** Everyone gets the same house on the same UTC day. */
export function dailySeed(day) {
  let h = 2166136261;
  for (const ch of 'starside-daily-' + day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const TIPS = [
  'Pro mover tip: heavy boxes go on the bottom. Always.',
  'Fragile on top! Nothing heavy should ride on glassware.',
  'Pad-wrap furniture before it hits the truck. Scuffs cost money.',
  'Big pieces? Disassemble desks and tables first, then they fit flat.',
  'Lift with a buddy. Couches are a two-mover job.',
  'Build a solid floor tier first, like stacking bricks.',
  'Label your boxes by room so unloading is a breeze.',
  'Load the heaviest items toward the cab for a balanced truck.',
];

// ---- contracts: the daily house (YYYY-MM-DD) and the weekly house (YYYY-Www, ISO week, UTC) ----
const pad2 = (n) => String(n).padStart(2, '0');
/** ISO-8601 week key for a UTC date: 2026-12-04 → '2026-W49' */
export function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dow); // the Thursday of this week decides the year
  const week = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  return `${t.getUTCFullYear()}-W${pad2(week)}`;
}
export const isDayKey = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const isWeekKey = (s) => /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(String(s || ''));
export const rankedKey = (kind, date = new Date()) => kind === 'season'
  ? `season-${date.toISOString().slice(0, 7)}`
  : `tournament-${weekKey(date)}`;
export function rankedKind(key) {
  if (typeof key !== 'string') return null;
  if (/^season-\d{4}-(0[1-9]|1[0-2])$/.test(key)) return 'season';
  if (key.startsWith('tournament-') && isWeekKey(key.slice(11))) return 'tournament';
  return null;
}
export const isContractKey = (s) => isDayKey(s) || isWeekKey(s) || !!rankedKind(s);
/** is this contract's board still open? (today, this week, this month's season, this week's tournament) */
export const isOpenContract = (key, date = new Date()) => [date.toISOString().slice(0, 10), weekKey(date), rankedKey('season', date), rankedKey('tournament', date)].includes(key);
/** consecutive days played ending today (or yesterday: today's contract may still be waiting) from a list of YYYY-MM-DD days */
export function streakFrom(days, today = new Date().toISOString().slice(0, 10)) {
  const set = new Set((days || []).filter(isDayKey));
  const prev = (k) => new Date(Date.parse(k + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  let k = set.has(today) ? today : prev(today), n = 0;
  while (set.has(k)) { n++; k = prev(k); }
  let best = 0, run = 0; // longest run ever
  for (const d of [...set].sort()) { run = set.has(prev(d)) ? run + 1 : 1; best = Math.max(best, run); }
  return { streak: n, best, today: set.has(today) };
}
