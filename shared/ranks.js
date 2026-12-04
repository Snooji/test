// Employee career advancement: experience earned from what you actually did in a round, and the eight ranks.
// Looks and titles only: ranks never change how a mover plays.

export const RANKS = [
  { name: 'Probationary Mover', xp: 0 },
  { name: 'Box Handler', xp: 300 },
  { name: 'Certified Mover', xp: 800 },
  { name: 'Furniture Specialist', xp: 1600 },
  { name: 'Professional Stacker', xp: 2800 },
  { name: 'Crew Leader', xp: 4500 },
  { name: 'Master Mover', xp: 7000 },
  { name: 'Galactic Relocation Specialist', xp: 10000 },
];

/** the rank for this much experience, the next one, and how far along (0–1) */
export function rankFor(xp = 0) {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  const cur = RANKS[i], next = RANKS[i + 1] || null;
  return { index: i, name: cur.name, xp, next, progress: next ? (xp - cur.xp) / (next.xp - cur.xp) : 1 };
}

/** experience for one finished round: finishing, pieces loaded, furniture protected, teamwork, a win, the daily contract;
 *  breakage costs a little. Never negative. */
export function xpForRound({ loaded = 0, wraps = 0, helps = 0, packed = 0, breaks = 0, won = false, daily = false, weekly = false } = {}) {
  const xp = 50 + 6 * loaded + 12 * wraps + 12 * helps + 8 * packed + (won ? 40 : 0) + (weekly ? 60 : daily ? 30 : 0) - 15 * breaks;
  return Math.max(0, Math.round(xp));
}
