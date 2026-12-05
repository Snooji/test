import { drawMinimap } from './minimap.js';

const INTERVAL = 1000;
const MAX_FRAMES = 900;

export class RoundReplay {
  constructor() { this.reset(); }

  reset() {
    this.frames = [];
    this.started = null;
    this.level = null;
  }

  capture(snapshot, level, playerId, now) {
    if (snapshot.phase !== 'playing' || snapshot.level?.tutorial || !level) return;
    this.started ??= now;
    this.level = level;
    const at = Math.floor((now - this.started) / INTERVAL);
    if (this.frames.at(-1)?.at === at) return;
    const players = snapshot.players.filter(p => !p.spectator);
    if (!players.some(p => p.id === playerId)) return;
    this.frames.push({
      at, players: players.map(({ id, x, z, fl, char, out, loaded, score }) => ({ id, x, z, fl, char, out, loaded, score })),
      items: [],
    });
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
  }

  draw(canvas, index, playerId) {
    const frame = this.frames[index];
    if (!frame) return null;
    drawMinimap(canvas, this.level, frame, playerId, []);
    return { at: frame.at, mover: frame.players.find(p => p.id === playerId) };
  }
}
