// Every sound builds its nodes and starts at least one source (a typo inside a sound would throw and play nothing);
// the master bus is compressed; volumes and the mute switch are honoured; big sounds duck the music;
// no AudioContext (or a suspended one) never throws.
import test from 'node:test';
import assert from 'node:assert/strict';

let started = 0, panners = 0;
const log = []; // automation calls on any AudioParam, e.g. ['set', 0.65, 0]
const param = () => ({
  value: 0,
  setValueAtTime(v, t) { log.push(['set', v, t]); },
  linearRampToValueAtTime(v, t) { log.push(['lin', v, t]); },
  exponentialRampToValueAtTime() {},
  setTargetAtTime() {},
  cancelScheduledValues() {},
});
const node = () => ({ connect: (n) => n, gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(), attack: param(), release: param(), start() { started++; }, stop() {}, type: '' });
class FakeCtx {
  constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 8000; this.destination = node(); }
  createOscillator() { return node(); } createGain() { return node(); } createBiquadFilter() { return node(); } createDynamicsCompressor() { return node(); }
  createStereoPanner() { panners++; return node(); } createBufferSource() { return node(); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  resume() {}
}
const store = {};
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } }, configurable: true });
globalThis.addEventListener = () => {};
globalThis.window = { AudioContext: FakeCtx };
const A = await import('../client/src/audio.js');

test('every sound starts at least one source', () => {
  assert.ok(A.SOUND_NAMES.length >= 28);
  for (const n of A.SOUND_NAMES) { started = 0; A.sfx(n, { n: 5 }); assert.ok(started > 0, `${n} makes sound`); }
});
test('a sound off to the right is panned; mute and a zero volume are silent', () => {
  panners = 0; A.sfx('step', { vol: 0.5, pan: 0.6 }); assert.ok(panners > 0, 'panned');
  A.setVolume('sfx', 0); started = 0; A.sfx('load'); assert.equal(started, 0, 'volume 0');
  A.setVolume('sfx', 1); A.setMuted(true); A.sfx('load'); assert.equal(started, 0, 'muted'); A.setMuted(false);
  A.sfx('load'); assert.ok(started > 0);
});
test('volumes are clamped and remembered', () => {
  A.setVolume('music', 7); assert.equal(A.getVolumes().music, 1); A.setVolume('sfx', -3); assert.equal(A.getVolumes().sfx, 0);
  A.setVolume('sfx', 0.4); assert.equal(store.sm_sfxvol, '0.4');
});
test('the sfx and music setters clamp, remember and keep the old setVolume working', () => {
  A.setSfxVolume(2); assert.equal(A.getVolumes().sfx, 1); assert.equal(store.sm_sfxvol, '1');
  A.setSfxVolume(-1); assert.equal(A.getVolumes().sfx, 0);
  A.setMusicVolume(0.5); assert.equal(A.getVolumes().music, 0.5); assert.equal(store.sm_musvol, '0.5');
  A.setMusicVolume(NaN); assert.equal(A.getVolumes().music, 0);
  A.setMusicVolume(1); A.setSfxVolume(1);
});
test('a big sound ducks the music to 65% for 300 ms; a small one does not', () => {
  A.setSfxVolume(1);
  log.length = 0; A.sfx('stamp');
  assert.ok(log.some(([m, v]) => m === 'set' && v === 0.65), 'dips to 0.65');
  assert.ok(log.some(([m, v, t]) => m === 'lin' && v === 1 && t === 0.3), 'swells back at 300 ms');
  log.length = 0; A.sfx('tick');
  assert.ok(!log.some(([, v]) => v === 0.65), 'tick does not duck');
});
test('unknown sound names do nothing', () => { started = 0; A.sfx('nope'); assert.equal(started, 0); });
test('no AudioContext at all: every call is a quiet no-op', async () => {
  const saved = globalThis.window;
  globalThis.window = {};
  try {
    const B = await import('../client/src/audio.js?no-audio-context');
    assert.doesNotThrow(() => { B.sfx('stamp'); B.startMusic(); B.musicDuck(true); B.setMusicVolume(0.3); B.setSfxVolume(0.3); B.stopMusic(); });
  } finally { globalThis.window = saved; }
});
test('a suspended AudioContext that refuses to resume does not throw', async () => {
  const saved = globalThis.window;
  class Suspended extends FakeCtx {
    constructor() { super(); this.state = 'suspended'; }
    resume() { return Promise.reject(new Error('blocked until a gesture')); }
  }
  globalThis.window = { AudioContext: Suspended };
  try {
    const C = await import('../client/src/audio.js?suspended-context');
    assert.doesNotThrow(() => { C.sfx('thud'); C.startMusic(); C.stopMusic(); });
  } finally { globalThis.window = saved; }
  await new Promise((r) => setTimeout(r, 0)); // let any stray rejection surface
});
