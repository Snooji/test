// Couch co-op: up to four controllers on one screen. Each controller is one mover (its own connection to the same room);
// the screen splits into 1, 2 or 4 panes. Player 1 is the account holder (keyboard works for them too), the rest are "local"
// movers the server records nothing for.
import { PAD } from './input.js';

export const MAX_LOCAL = 4;
const START = PAD.menu; // button 9: Start / Menu
const HOLD_MS = 250;

/** the controllers the browser can see right now (it only lists one after a button is pressed on it) */
export function listPads() {
  return [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected).map(p => ({ index: p.index, id: p.id, label: padLabel(p.id), mapping: p.mapping }));
}
/** "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e …)" → "Xbox Wireless Controller" */
export function padLabel(id) {
  const s = String(id || '').replace(/\(.*?\)/g, '').replace(/vendor:\s*\w+|product:\s*\w+/gi, '').replace(/\s+/g, ' ').trim();
  return s || 'Controller';
}
/** 1 → full screen, 2 → side by side, 3 and 4 → a 2×2 grid */
export function paneLayout(n) { return n <= 1 ? 'full' : n === 2 ? 'halves' : 'quarters'; }

/** One extra player's controller: the same buttons as the main player's (A grab/drop, B dash, X rotate, RB flip, Y help, LB call, RT sabotage). */
export class PadSlot {
  constructor(index, hooks = {}) {
    this.index = index; this.hooks = hooks; this.mash = null;
    this.s = { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0, flipN: 0 };
    this.x = this.z = this.cam = 0; this.prev = []; this.actDown = 0; this.timer = null; this.enabled = true;
  }
  gp() { const g = navigator.getGamepads?.()[this.index]; return g && g.connected ? g : null; }
  actionDown() { if (this.actDown) return; this.actDown = performance.now(); this.timer = setTimeout(() => { this.s.hold = true; }, HOLD_MS); }
  actionUp(cancel = false) {
    if (!this.actDown) return;
    clearTimeout(this.timer);
    if (!this.s.hold && !cancel) this.s.tapN++;
    this.s.hold = false; this.actDown = 0;
  }
  /** read the controller (once a frame) */
  poll() {
    const gp = this.gp();
    if (!gp) { this.x = this.z = this.cam = 0; if (this.actDown) this.actionUp(true); return; }
    const dead = (v) => (Math.abs(v) < 0.25 ? 0 : (v - Math.sign(v) * 0.25) / 0.75);
    const b = (i) => !!gp.buttons[i]?.pressed, was = (i) => !!this.prev[i], edge = (i) => b(i) && !was(i);
    let x = dead(gp.axes[0] || 0), z = dead(gp.axes[1] || 0);
    if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) z = -1; if (b(13)) z = 1;
    this.x = x; this.z = z; this.cam = dead(gp.axes[2] || 0);
    if (edge(START)) this.hooks.onMenu?.();
    if (this.mash) { if (edge(PAD.action)) this.mash(); }
    else if (this.enabled) {
      if (edge(PAD.action)) this.actionDown();
      if (!b(PAD.action) && was(PAD.action)) this.actionUp();
      if (edge(PAD.dash)) this.s.dashN++;
      if (edge(PAD.rotate)) this.s.rotN++;
      if (edge(PAD.flip)) this.s.flipN++;
      if (edge(PAD.help)) this.hooks.onHelp?.();
      if (edge(PAD.callout)) this.hooks.onCallout?.();
      if (edge(PAD.sabotage)) this.hooks.onSab?.();
    } else if (was(PAD.action)) this.actionUp(true);
    this.prev = gp.buttons.map(x => x.pressed);
  }
  /** what to send the server this tick */
  read() {
    const l = Math.hypot(this.x, this.z), k = l > 1 ? 1 / l : 1;
    this.s.mx = this.enabled ? +(this.x * k).toFixed(2) : 0; this.s.mz = this.enabled ? +(this.z * k).toFixed(2) : 0;
    return this.s;
  }
}

/** Who has joined the couch, in order (player 1 first): controllers pressed Start, or were added from the list. */
export class Couch {
  constructor({ onChange, onJoin } = {}) {
    this.pads = []; // controller indexes, player 1 first
    this.onChange = onChange; this.onJoin = onJoin;
    this.prevStart = new Map(); this.raf = null;
    addEventListener('gamepadconnected', () => this.onChange?.());
    addEventListener('gamepaddisconnected', (e) => { this.prevStart.delete(e.gamepad?.index); this.onChange?.(); });
  }
  get count() { return this.pads.length; }
  scan() { return listPads(); }
  /** is there room for another player? */
  get full() { return this.pads.length >= MAX_LOCAL; }
  join(index) {
    if (this.pads.includes(index) || this.full) return false;
    this.pads.push(index); this.onJoin?.(index, this.pads.length - 1); this.onChange?.(); return true;
  }
  leave(index) { const i = this.pads.indexOf(index); if (i < 0) return false; this.pads.splice(i, 1); this.onChange?.(); return true; }
  clear() { this.pads = []; this.onChange?.(); }
  /** press Start on a controller that hasn't joined to join (watch while the Couch Co-op page is open, or the lobby of a couch crew) */
  watch(on) {
    if (!on) { cancelAnimationFrame(this.raf); this.raf = null; return; }
    if (this.raf) return;
    const step = () => {
      for (const gp of navigator.getGamepads?.() || []) {
        if (!gp || !gp.connected) continue;
        const down = !!gp.buttons[START]?.pressed, was = this.prevStart.get(gp.index) || false;
        this.prevStart.set(gp.index, down);
        if (down && !was && !this.pads.includes(gp.index)) this.join(gp.index);
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
}
