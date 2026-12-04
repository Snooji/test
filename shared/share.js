// Pure helpers for the social loop: invite links, rematch wording, and the share-card model. No DOM, no network.

/** https://site/?room=ID (the optional ref is an anonymous invite tag) */
export function inviteLink(origin, pathname, roomId, ref = '') {
  const base = String(origin || '').replace(/\/+$/, '') + (pathname && pathname !== '/' ? pathname : '/');
  const id = encodeURIComponent(String(roomId || ''));
  const r = String(ref || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return `${base}?room=${id}${r ? `&ref=${r}` : ''}`;
}

/** a room id from a pasted link or a bare code ('' when there is none) */
export function roomFromInput(v) {
  v = String(v || '').trim();
  try { return new URL(v).searchParams.get('room') || ''; } catch { return v; }
}

/** first name only: "Sam Smith" -> "Sam", an email-looking name -> "Mover" (nothing personal goes on a card) */
export function firstName(name) {
  const n = String(name || '').trim().split(/\s+/)[0] || '';
  if (!n || /[@<>]/.test(n)) return 'Mover';
  return n.replace(/[^\p{L}\p{N}'’_-]/gu, '').slice(0, 12) || 'Mover';
}

/** the results screen's rematch button + vote line. humans = the movers who vote (not AI) */
export function rematchText({ daily, training, ready, humans, readyN }) {
  const solo = humans <= 1;
  const base = training ? 'Play a real move against AI movers'
    : daily ? (/^\d{4}-W\d\d$/.test(String(daily)) ? 'Play this week’s house again' : 'Play today’s house again')
    : 'Rematch';
  const button = ready ? `Ready (${readyN}/${humans})` : solo ? base : `${base} (${readyN}/${humans})`;
  const votes = solo ? '' : `${readyN}/${humans} want a rematch`;
  return { button, votes };
}

/** everything the share card shows, with the personal bits stripped */
export function cardModel({ results, myId, level, daily, xp, tally, crew }) {
  const players = results?.players || [];
  const place = players.findIndex(p => p.id === myId) + 1;
  const me = players[place - 1] || null;
  const t = tally?.[myId];
  return {
    title: 'Just Move It!',
    house: level?.name || (daily ? `Daily ${daily}` : 'Training'),
    code: daily ? `Daily ${daily}` : level?.code ? `House ${level.code}` : '',
    score: me ? me.score : results?.teamTotal ?? 0,
    place, of: players.length,
    xp: xp?.[myId] ?? null,
    pieces: t ? t.pieces : me?.loaded ?? 0,
    crew: (crew || players.filter(p => !p.bot).map(p => p.name)).map(firstName).filter((n, i, a) => a.indexOf(n) === i).slice(0, 6),
  };
}
