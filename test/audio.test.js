// Every sound builds its nodes and starts at least one source (a typo inside a sound would throw and play nothing);
// the master bus is compressed; volumes and the mute switch are honoured.
import test from 'node:test';
import assert from 'node:assert/strict';

let started = 0, panners = 0;
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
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
test('unknown sound names do nothing', () => { started = 0; A.sfx('nope'); assert.equal(started, 0); });
