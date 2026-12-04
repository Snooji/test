// Tiny synth sound effects and music: no audio files to download.
// Mix: sfx, music and ambient each have a gain bus into a master compressor (a soft limiter), so stacked sounds don't clip.
let ctx = null, comp = null, sfxBus = null, ambientBus = null, musicGain = null, musicFilter = null, pauseGain = null, duckGain = null;
let audioDead = false; // no usable AudioContext (missing, or it threw while being built): every call quietly does nothing
let muted = false, sfxVol = 1, musicVol = 1;
const SFX_LEVEL = 0.8, MUSIC_LEVEL = 0.35, AMBIENT_LEVEL = 0.5;
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
try { muted = localStorage.getItem('sm_mute') === '1'; } catch {}
try { const v = parseFloat(localStorage.getItem('sm_sfxvol')); if (v >= 0 && v <= 1) sfxVol = v; const m = parseFloat(localStorage.getItem('sm_musvol')); if (m >= 0 && m <= 1) musicVol = m; } catch {}
export const isMuted = () => muted;
export function setMuted(m) { muted = !!m; try { localStorage.setItem('sm_mute', muted ? '1' : '0'); } catch {} }
export const getVolumes = () => ({ sfx: sfxVol, music: musicVol });
/** 0–1 each (clamped); saved on the device */
export function setSfxVolume(v) { sfxVol = clamp01(v); if (sfxBus) sfxBus.gain.value = SFX_LEVEL * sfxVol; try { localStorage.setItem('sm_sfxvol', String(sfxVol)); } catch {} }
export function setMusicVolume(v) { musicVol = clamp01(v); if (musicGain) musicGain.gain.value = MUSIC_LEVEL * musicVol; try { localStorage.setItem('sm_musvol', String(musicVol)); } catch {} }
export function setVolume(which, v) { if (which === 'sfx') setSfxVolume(v); else setMusicVolume(v); }
const ac = () => {
  if (!ctx && !audioDead) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      // master: a compressor used as a soft limiter, so a pile-up of sounds never clips
      comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.15;
      comp.connect(ctx.destination);
      // one gain bus per kind of sound
      sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_LEVEL * sfxVol; sfxBus.connect(comp);
      ambientBus = ctx.createGain(); ambientBus.gain.value = AMBIENT_LEVEL; ambientBus.connect(comp);
      // music: bus -> lowpass (pause menu muffles it) -> pause level -> duck (big sounds) -> master
      musicGain = ctx.createGain(); musicGain.gain.value = MUSIC_LEVEL * musicVol;
      musicFilter = ctx.createBiquadFilter(); musicFilter.type = 'lowpass'; musicFilter.frequency.value = 20000;
      pauseGain = ctx.createGain(); duckGain = ctx.createGain();
      musicGain.connect(musicFilter); musicFilter.connect(pauseGain); pauseGain.connect(duckGain); duckGain.connect(comp);
    } catch {
      ctx = comp = sfxBus = ambientBus = musicGain = musicFilter = pauseGain = duckGain = null; audioDead = true; return null;
    }
  }
  if (ctx && ctx.state === 'suspended') { try { const p = ctx.resume?.(); p?.catch?.(() => {}); } catch {} }
  return ctx;
};
addEventListener('pointerdown', () => ac(), { once: true });
addEventListener('keydown', () => ac(), { once: true });

// how the sound being played right now is mixed: volume, left/right, pitch (a little random each time so repeats don't machine-gun)
let mix = { v: 1, p: 0, r: 1 };
function out(c, node) {
  if (c.createStereoPanner && mix.p) { const pn = c.createStereoPanner(); pn.pan.value = mix.p; node.connect(pn); pn.connect(sfxBus); } else node.connect(sfxBus);
}
function tone(freq, dur, type = 'sine', vol = 0.15, slide = 0, delay = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay, f = freq * mix.r;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide * mix.r), t + dur);
  g.gain.setValueAtTime(vol * mix.v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); out(c, g); o.start(t); o.stop(t + dur + 0.02);
}
/** filtered noise: f0 → f1 sweeps the filter (a whoosh, a rip, a thud) */
function noise(dur, vol = 0.3, { f0 = 1800, f1 = 0, type = 'lowpass', q = 0.7, delay = 0 } = {}) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0 * mix.r, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1 * mix.r, t + dur);
  s.buffer = b; g.gain.value = vol * mix.v; s.connect(f); f.connect(g); out(c, g); s.start(t);
}

const SOUNDS = {
  tick: () => tone(880, 0.04, 'triangle', 0.05),
  blip: () => tone(660, 0.08, 'triangle', 0.08, 220),
  coin: () => { tone(880, 0.08, 'square', 0.05); tone(1320, 0.12, 'square', 0.05, 0, 0.07); },
  crunch: () => { noise(0.35, 0.5); tone(120, 0.3, 'sawtooth', 0.12, -60); },
  alarm: () => { for (let i = 0; i < 3; i++) { tone(740, 0.18, 'square', 0.07, 0, i * 0.4); tone(520, 0.18, 'square', 0.07, 0, i * 0.4 + 0.2); } },
  buzz: () => tone(140, 0.4, 'sawtooth', 0.1, -40),
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, 0, i * 0.12)),
  // moving-company sounds for the menus: a rubber stamp, a strip of packing tape, a barcode scanner
  stamp: () => { noise(0.06, 0.35); tone(95, 0.12, 'square', 0.09, -30); },
  tape: () => noise(0.22, 0.12),
  scan: () => { tone(1900, 0.05, 'square', 0.04); tone(2400, 0.06, 'square', 0.04, 0, 0.06); },
  // in the game
  pickup: () => { tone(520, 0.07, 'triangle', 0.08, 260); noise(0.05, 0.06, { f0: 2500, type: 'highpass' }); },
  drop: () => { noise(0.1, 0.22, { f0: 700, f1: 200 }); tone(110, 0.12, 'sine', 0.18, -50); },
  thud: () => { noise(0.2, 0.4, { f0: 500, f1: 120 }); tone(70, 0.28, 'sine', 0.3, -30); }, // heavy things
  load: () => { tone(100, 0.18, 'sine', 0.28, -45); noise(0.08, 0.2, { f0: 900 }); tone(1175, 0.1, 'triangle', 0.08, 0, 0.1); tone(1568, 0.14, 'triangle', 0.07, 0, 0.17); },
  wrap: () => { noise(0.28, 0.16, { f0: 1500, f1: 5200, type: 'bandpass', q: 1.2 }); tone(1568, 0.1, 'sine', 0.06, 0, 0.26); },
  dash: () => noise(0.28, 0.2, { f0: 400, f1: 2400, type: 'bandpass', q: 0.9 }),
  hurt: () => { tone(220, 0.25, 'sawtooth', 0.14, -120); tone(160, 0.2, 'square', 0.08, -60, 0.05); noise(0.1, 0.2, { f0: 600 }); },
  tired: () => { noise(0.3, 0.1, { f0: 900, f1: 500, type: 'bandpass' }); noise(0.3, 0.1, { f0: 900, f1: 500, type: 'bandpass', delay: 0.42 }); },
  step: () => noise(0.045, 0.07, { f0: 650 + Math.random() * 350 }),
  duel: () => { noise(0.12, 0.18, { f0: 3000, type: 'highpass' }); tone(1200, 0.05, 'square', 0.07); tone(900, 0.09, 'square', 0.07, 0, 0.05); },
  dolly: () => { for (let i = 0; i < 3; i++) noise(0.04, 0.1, { f0: 1400, type: 'bandpass', delay: i * 0.05 }); },
  glass: () => { for (let i = 0; i < 6; i++) tone(2200 + Math.random() * 2600, 0.14 + Math.random() * 0.1, 'sine', 0.05, -300, i * 0.035); },
  warn: () => { tone(660, 0.1, 'square', 0.06); tone(660, 0.1, 'square', 0.06, 0, 0.22); },
  clock: (n = 5) => tone(1000 + (10 - n) * 45, 0.05, 'square', 0.06),
  count: () => tone(440, 0.16, 'triangle', 0.12),
  go: () => { tone(880, 0.3, 'triangle', 0.14); tone(1320, 0.3, 'triangle', 0.1, 0, 0.02); },
  lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.09, 0, i * 0.18)),
  shutter: () => { for (let i = 0; i < 9; i++) noise(0.07, 0.12, { f0: 1100 - i * 60, type: 'bandpass', q: 2, delay: i * 0.09 }); },
  engine: () => { tone(55, 1.8, 'sawtooth', 0.1, 60); noise(1.6, 0.06, { f0: 200, f1: 700 }); },
  open: () => tone(420, 0.06, 'triangle', 0.05, 140),
  close: () => tone(520, 0.06, 'triangle', 0.05, -140),
};
export const SOUND_NAMES = Object.keys(SOUNDS);
// the big moments (stamp, crash/break, win/lose, countdown) dip the music to 65% for 300 ms, then it swells back
const IMPORTANT = new Set(['stamp', 'crunch', 'glass', 'fanfare', 'lose', 'count', 'go']);
function duck() {
  if (!ctx || !duckGain) return;
  try {
    const t = ctx.currentTime, g = duckGain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(0.65, t); g.setValueAtTime(0.65, t + 0.27); g.linearRampToValueAtTime(1, t + 0.3);
  } catch {}
}
/** play a sound; opts: { vol, pan } (positional), n (for the ticking clock) */
export function sfx(name, opts = {}) {
  if (muted || sfxVol <= 0) return;
  const f = SOUNDS[name]; if (!f) return;
  if (IMPORTANT.has(name)) duck();
  mix = { v: opts.vol ?? 1, p: opts.pan ?? 0, r: name === 'step' || name === 'drop' || name === 'pickup' ? 1 + (Math.random() - 0.5) * 0.14 : 1 };
  try { f(opts.n); } catch {}
  mix = { v: 1, p: 0, r: 1 };
}

// ---------- background music: a tiny procedural loop (no files) ----------
let musicOn = true, mood = 'calm', musicTimer = null, nextNote = 0, step = 0;
try { musicOn = localStorage.getItem('sm_music') !== '0'; } catch {}
export const isMusicOn = () => musicOn;
export function setMusic(on) { musicOn = !!on; try { localStorage.setItem('sm_music', musicOn ? '1' : '0'); } catch {} if (!musicOn) stopMusic(); else startMusic(); }
export function musicMood(m) { mood = m; }
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const SONGS = {
  calm:  { bpm: 112, chords: [[48, 55, 64, 67], [45, 52, 60, 64], [41, 48, 57, 60], [43, 50, 59, 62]] }, // C  Am  F  G
  tense: { bpm: 84,  chords: [[45, 52, 60, 63], [41, 48, 56, 60], [44, 51, 59, 62], [40, 47, 56, 59]] }, // spooky minor
  rush:  { bpm: 140, chords: [[48, 55, 64, 67], [43, 50, 59, 62], [45, 52, 60, 64], [41, 48, 57, 60]] },
};
function voice(freq, t, dur, type, vol) {
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(musicGain); o.start(t); o.stop(t + dur + 0.02);
}
/** drums for the last stretch: a kick and a snare, from a sine drop and a noise burst */
function drum(kind, t) {
  const c = ac(); if (!c) return;
  const g = c.createGain();
  if (kind === 'kick') {
    const o = c.createOscillator(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); o.connect(g).connect(musicGain); o.start(t); o.stop(t + 0.18);
  } else {
    const b = c.createBuffer(1, Math.floor(c.sampleRate * 0.09), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const s = c.createBufferSource(); s.buffer = b; g.gain.value = 0.06; s.connect(g).connect(musicGain); s.start(t);
  }
}
/** the pause menu muffles the music (and sits it back); resuming opens it up again */
export function musicDuck(on) {
  if (!ctx || !musicFilter) return;
  try {
    musicFilter.frequency.setTargetAtTime(on ? 500 : 20000, ctx.currentTime, 0.08);
    pauseGain.gain.setTargetAtTime(on ? 0.56 : 1, ctx.currentTime, 0.1);
  } catch {}
}
function schedule() {
  const c = ac(); if (!c || !musicOn || muted) return;
  const song = SONGS[mood] || SONGS.calm, sixteenth = 60 / song.bpm / 4;
  if (nextNote < c.currentTime) nextNote = c.currentTime + 0.05;
  while (nextNote < c.currentTime + 0.25) {
    const bar = Math.floor(step / 16) % song.chords.length, s = step % 16, ch = song.chords[bar];
    if (s === 0) for (const n of ch.slice(1)) voice(midi(n), nextNote, sixteenth * 15, 'sawtooth', 0.007); // a soft pad under the bar
    if (s % 8 === 0) voice(midi(ch[0] - 12), nextNote, sixteenth * 7, 'triangle', 0.09);           // bass
    if (mood === 'rush') { if (s % 4 === 0) drum('kick', nextNote); if (s % 8 === 4) drum('snare', nextNote); }
    else if (mood === 'calm' && s % 16 === 8 && bar % 2 === 1) voice(midi(ch[2] + 24), nextNote, sixteenth * 5, 'triangle', 0.025); // a little melody note
    if (s % 2 === 0) voice(midi(ch[(s / 2) % 4] + 12), nextNote, sixteenth * 1.6, 'square', 0.018); // arpeggio
    if (mood !== 'tense' && s % 4 === 2) voice(9000, nextNote, 0.02, 'square', 0.004);                // hat tick
    nextNote += sixteenth; step++;
  }
}
export function startMusic() {
  if (musicTimer || !musicOn) return;
  if (!ac()) return;
  musicTimer = setInterval(schedule, 100);
}
export function stopMusic() { clearInterval(musicTimer); musicTimer = null; }
addEventListener('pointerdown', () => startMusic(), { once: true });
addEventListener('keydown', () => startMusic(), { once: true });
