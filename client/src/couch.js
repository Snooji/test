// Couch co-op: up to four controllers on one screen. Each controller is one mover (its own connection to the same room);
// the screen splits into 1, 2 or 4 panes. Player 1 is the account holder (keyboard works for them too), the rest are "local"
// movers the server records nothing for.
import { PAD } from './input.js';
import { sample, dead as deadZone, currentPadMap, mapPad, isSony, padName } from './gamepad.js';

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
/** the name of a standard-layout button on this controller: A B X Y LB RB … or ✕ ○ □ △ L1 R1 … on a PlayStation pad */
const SONY = { 0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Share', 9: 'Options', 10: 'L3', 11: 'R3' };
export const padButtonName = (i, id) => (isSony(id) && SONY[i]) || padName(i);
/** 1 → full screen, 2 → side by side, 3 and 4 → a 2×2 grid */
export function paneLayout(n) { return n <= 1 ? 'full' : n === 2 ? 'halves' : 'quarters'; }

/** One extra player's controller: the same buttons as the main player's (A grab/drop, B dash, X rotate, RB flip, Y help, LB call, RT sabotage). */
export class PadSlot {
  constructor(index, hooks = {}) {
    this.index = index; this.hooks = hooks; this.mash = null;
    this.s = { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0, flipN: 0 };
    this.x = this.z = this.cam = 0; this.prev = []; this.actDown = 0; this.timer = null; this.enabled = true;
    this.paused = false; this.lastAxes = [0, 0, 0, 0]; this.lastAxisAt = 0;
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
    if (!gp || this.paused) { this.x = this.z = this.cam = 0; if (this.actDown) this.actionUp(true); return; }
    const sm = sample(gp);
    const b = (i) => sm.btn(i), was = (i) => !!this.prev[i];
    if (this.hooks.onLog) {
      for (let i = 0; i < 16; i++) {
        const down = b(i);
        if (down !== was(i)) this.hooks.onLog('btn', String(i), down ? 1 : 0);
      }
      const now = performance.now();
      if (now - this.lastAxisAt >= 50) {
        let logged = false;
        for (let a = 0; a < 4; a++) {
          const val = +deadZone(sm.axes[a] || 0).toFixed(2);
          if (Math.abs(val - this.lastAxes[a]) > 0.1) {
            this.lastAxes[a] = val;
            this.hooks.onLog('axis', 'a' + a, val);
            logged = true;
          }
        }
        if (logged) this.lastAxisAt = now;
      }
    }
    let x = deadZone(sm.axes[0]), z = deadZone(sm.axes[1]);
    if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) z = -1; if (b(13)) z = 1;
    this.x = x; this.z = z; this.cam = deadZone(sm.axes[2]);
    const m = mapPad(currentPadMap(), b, was);
    if (m.menu.edge) this.hooks.onMenu?.();
    if (this.mash) { if (m.action.edge) this.mash(); }
    else if (this.enabled) {
      if (m.action.edge) this.actionDown();
      if (m.action.up) this.actionUp();
      if (m.dash.edge) this.s.dashN++;
      if (m.rotate.edge) this.s.rotN++;
      if (m.flip.edge) this.s.flipN++;
      if (m.help.edge) this.hooks.onHelp?.();
      if (m.callout.edge) this.hooks.onCallout?.();
      if (m.sabotage.edge) this.hooks.onSab?.();
    } else if (m.action.up) this.actionUp(true);
    this.prev = Array.from({ length: 16 }, (_, i) => b(i));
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
  constructor({ onChange, onJoin, onDisconnect, onRebind, anyButton = false } = {}) {
    this.pads = []; // controller indexes, player 1 first
    this.onChange = onChange; this.onJoin = onJoin;
    this.onDisconnect = onDisconnect; this.onRebind = onRebind;
    this.anyButton = !!anyButton;
    this.paused = {}; // oldIndex -> gamepad id while disconnected
    this.padIds = new Map(); // index -> gamepad id
    this.prevStart = new Map(); this.prevBtns = new Map(); this.raf = null;
    addEventListener('gamepadconnected', (e) => this.onGamepadConnected(e.gamepad));
    addEventListener('gamepaddisconnected', (e) => this.onGamepadDisconnected(e.gamepad));
  }
  onGamepadDisconnected(gp) {
    const idx = gp?.index;
    this.prevStart.delete(idx); this.prevBtns.delete(idx);
    if (this.anyButton && idx != null && this.pads.includes(idx)) {
      const id = gp?.id || this.padIds.get(idx) || '';
      this.paused[idx] = id;
      this.onDisconnect?.(idx, this.pads.indexOf(idx), id);
    }
    this.onChange?.();
  }
  onGamepadConnected(gp) {
    if (this.anyButton && gp) {
      const match = Object.entries(this.paused).find(([, id]) => id && id === gp.id)
        || (Object.keys(this.paused).length === 1 ? Object.entries(this.paused)[0] : null);
      if (match) {
        const oldIdx = Number(match[0]);
        const slotPos = this.pads.indexOf(oldIdx);
        if (slotPos >= 0 && !this.pads.includes(gp.index)) {
          delete this.paused[oldIdx];
          this.pads[slotPos] = gp.index;
          this.padIds.delete(oldIdx);
          this.padIds.set(gp.index, gp.id || '');
          this.onRebind?.(oldIdx, gp.index, slotPos, gp.id || '');
        }
      }
    }
    this.onChange?.();
  }
  get count() { return this.pads.length; }
  scan() { return listPads(); }
  /** is there room for another player? */
  get full() { return this.pads.length >= MAX_LOCAL; }
  join(index) {
    if (this.pads.includes(index) || this.full) return false;
    const gp = navigator.getGamepads?.()[index];
    this.padIds.set(index, gp?.id || '');
    delete this.paused[index];
    this.pads.push(index); this.onJoin?.(index, this.pads.length - 1); this.onChange?.(); return true;
  }
  leave(index) { const i = this.pads.indexOf(index); if (i < 0) return false; this.pads.splice(i, 1); delete this.paused[index]; this.padIds.delete(index); this.onChange?.(); return true; }
  clear() { this.pads = []; this.paused = {}; this.padIds.clear(); this.onChange?.(); }
  /** press Start (or any button when anyButton is set) on a controller that hasn't joined to join */
  watchStep() {
    for (const gp of navigator.getGamepads?.() || []) {
      if (!gp || !gp.connected) continue;
      const sm = sample(gp);
      if (this.anyButton) {
        const prev = this.prevBtns.get(gp.index) || [];
        let pressedEdge = false;
        const next = Array.from({ length: 16 }, (_, i) => {
          const d = sm.btn(i);
          if (d && !prev[i]) pressedEdge = true;
          return d;
        });
        this.prevBtns.set(gp.index, next);
        if (pressedEdge) {
          if (this.paused[gp.index] !== undefined) { delete this.paused[gp.index]; this.onRebind?.(gp.index, gp.index, this.pads.indexOf(gp.index), gp.id || ''); this.onChange?.(); }
          else if (!this.pads.includes(gp.index)) {
            if (Object.keys(this.paused).length) this.onGamepadConnected(gp);
            if (!this.pads.includes(gp.index)) this.join(gp.index);
          }
        }
      } else {
        const down = sm.btn(START), was = this.prevStart.get(gp.index) || false;
        this.prevStart.set(gp.index, down);
        if (down && !was && !this.pads.includes(gp.index)) this.join(gp.index);
      }
    }
  }
  watch(on) {
    if (!on) { cancelAnimationFrame(this.raf); this.raf = null; return; }
    if (this.raf) return;
    const step = () => {
      this.watchStep();
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
}
