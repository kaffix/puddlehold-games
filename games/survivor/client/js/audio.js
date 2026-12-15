// Small Web Audio synth: every sound is made in the browser, no audio files (as in Siege).
// Frequent sounds (hits, gems) are rate-limited so a big crowd does not turn into noise.
import { Music } from './music.js';
import { Lounge } from './lounge.js';

// Sounds and music sit on their own buses so each can be switched off by itself.
let ctx = null, out = null, sfx = null, sfxIn = null, reverb = null, musicBus = null, music = null, lounge = null;
// +8 dB over the first mix: the common Puddlehold loudness, measured against Siege, Schlammschlacht
// and Lords. The limiter in ensure() keeps a full fight below clipping.
const VOL = { sfx: 0.88, music: 0.55 };
// Mute and music switch are shared with every Puddlehold game in ph.audio (HerpDerp v6);
// the old survivor.* keys are read once when ph.audio does not have them yet.
const read = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const save = (patch) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...patch })); } catch { /* storage blocked */ } };
const shared = prefs();
let muted = typeof shared.muted === 'boolean' ? shared.muted : read('survivor.muted');
let musicOff = typeof shared.musicOn === 'boolean' ? !shared.musicOn : read('survivor.musicOff');
// Volume sliders, same keys and defaults as Siege's ph.audio. The base gains in VOL are what the
// default sliders sound like.
const VOL_DEF = { master: 0.8, music: 0.5, sfx: 0.8 };
const vols = Object.fromEntries(Object.entries(VOL_DEF).map(([k, d]) => [k, typeof shared[k] === 'number' ? Math.max(0, Math.min(1, shared[k])) : d]));
const level = (kind) => (VOL[kind] * vols[kind] * vols.master) / (VOL_DEF[kind] * VOL_DEF.master);
let musicWanted = false;
const last = new Map();
// Where the sound being synthesised right now goes: the effects bus, or a gain + pan pair for a
// sound with a position (HerpDerp v6 positional sound). Synthesis is synchronous, so a module
// variable that play() sets and clears is enough.
let routed = null;
const dst = () => routed || sfxIn;
const HEAR_RANGE = 24; // tiles from the camera; farther sounds are dropped

// Decaying stereo noise as a small hall.
function impulse(c, sec, decay) {
  const n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay;
  }
  return b;
}
function send(from, amount) {
  const g = ctx.createGain();
  g.gain.value = amount;
  from.connect(g).connect(reverb);
}
// "Punch" chain on the effects bus (fixed node count): trim sub rumble, body shelf, mid crunch,
// softer top, gentle tanh saturation. Returns the input node.
function punchChain(c, out) {
  const f = (type, freq, gain, q = 1) => {
    const b = c.createBiquadFilter();
    b.type = type; b.frequency.value = freq; b.gain.value = gain; b.Q.value = q;
    return b;
  };
  const pre = c.createGain(), sat = c.createWaveShaper(), curve = new Float32Array(2048);
  pre.gain.value = 0.5;
  // The shaper takes -1..1, so halve before and map that range back to +-2.
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(1.6 * ((i / (curve.length - 1)) * 4 - 2)) / 1.6;
  sat.curve = curve; sat.oversample = 'none';
  const input = f('highpass', 32, 0);
  input.connect(f('lowshelf', 120, 5)).connect(f('peaking', 1800, 2, 0.9))
    .connect(f('highshelf', 7000, -1.5)).connect(pre).connect(sat).connect(out);
  return input;
}

function ensure() {
  if (ctx) return ctx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // Safety limiter in front of the speakers, as in Siege.
  out = ctx.createDynamicsCompressor();
  out.threshold.value = -3; out.knee.value = 0; out.ratio.value = 20; out.attack.value = 0.001; out.release.value = 0.1;
  out.connect(ctx.destination);
  sfx = ctx.createGain();
  sfx.connect(out);
  sfxIn = punchChain(ctx, sfx);
  // One shared reverb for effects and music; both sends sit behind their mute-able buses.
  reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 1.1, 3);
  reverb.connect(out);
  send(sfx, 0.2);
  musicBus = ctx.createGain();
  musicBus.connect(out);
  send(musicBus, 0.28);
  music = new Music(ctx, musicBus);
  lounge = new Lounge(ctx, musicBus);
  applyGains();
  if (document.hidden) ctx.suspend();
  return ctx;
}

// Mute silences effects and music alike (as in the phone games); the music switch is a second,
// separate reason for a silent music bus, so un-muting restores whatever it was before.
function applyGains() {
  if (sfx) sfx.gain.value = muted ? 0 : level('sfx');
  if (musicBus) musicBus.gain.value = muted || musicOff ? 0 : level('music');
}

// A hidden tab is silent: the whole audio clock stops, so the music carries on from the same bar
// when the player comes back.
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend?.();
  else if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume();
});

// Browsers start audio only after a user gesture.
export function unlock() {
  const c = ensure();
  if (c && (c.state === 'suspended' || c.state === 'interrupted')) c.resume(); // iOS: 'interrupted' after a call or Siri
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  save({ muted: m });
  applyGains();
}

export const getVolume = (kind) => vols[kind];
export function setVolume(kind, v) {
  if (!(kind in vols)) return;
  vols[kind] = Math.max(0, Math.min(1, Number(v) || 0));
  save({ [kind]: vols[kind] });
  applyGains();
}

export function isMusicOff() { return musicOff; }
export function setMusicOff(m) {
  musicOff = m;
  save({ musicOn: !m });
  applyGains();
  if (m) { music?.stop(); lounge?.stop(); } else if (musicWanted) unlock();
}

// What the sound engine is doing now (read by the browser checks).
export const audioState = () => ({
  state: ctx?.state ?? 'none', t: ctx?.currentTime ?? 0, muted, musicOff, sfx: sfx ? sfx.gain.value : null, music: musicBus ? musicBus.gain.value : null,
  musicPlaying: !!(music?.on || lounge?.on),
});

// Called every frame: whether a night is running and how hot it is (0 calm, 1 busy, 2 boss).
// Outside a night (menu, lobby) the menu tune plays instead.
export function musicTick(on, level = 0, menu = false) {
  musicWanted = on || menu;
  if (!ctx || ctx.state !== 'running') return;
  if (!on || musicOff) music.stop();
  if (!menu || musicOff) lounge.stop();
  if (musicOff) return;
  if (on) { music.setIntensity(level); music.start(); music.update(); }
  if (menu) { lounge.start(); lounge.update(); }
}

// End of a night: the music's fanfare or sad trombone; with music off, the short effect.
export function endTune(win) {
  if (music && !musicOff && ctx?.state === 'running') music.jingle(win ? 'victory' : 'defeat');
  else play(win ? 'win' : 'lose');
}

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);
let bufs = null;
function noiseBufs(c) {
  if (bufs?.c === c) return bufs;
  const w = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = w.getChannelData(0), e = b.getChannelData(0);
  let l = 0;
  for (let i = 0; i < d.length; i++) { d[i] = Math.random() * 2 - 1; l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; e[i] = l * 3.5; }
  bufs = { c, white: w, brown: b };
  // Hit, gem and kill are baked once per context into a few short variants, so each play is a
  // single buffer source: these fire dozens of times a second and live oscillator/filter voices
  // cost far more CPU. Index 0-2 plain, 3-5 with the metal tink / bell partial for quiet moments.
  bufs.hit = {};
  for (const [w, h] of Object.entries(HITS)) bufs.hit[w] = [0, 1, 2, 3, 4, 5].map((i) => bake(c, h.len, (d, sr) => hitWave(d, sr, h, i > 2)));
  bufs.gem = [0, 1, 2, 3, 4, 5].map((i) => bake(c, 0.2, (d, sr) => gemWave(d, sr, rnd(1800, 2200), i > 2)));
  bufs.kill = [0, 1, 2].map(() => bake(c, 0.16, (d, sr) => killWave(d, sr)));
  bufs.boom = [0, 1, 2].map(() => bake(c, 0.7, (d, sr) => boomWave(d, sr, e)));
  return bufs;
}
function bake(c, sec, fill) {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * sec), c.sampleRate);
  fill(b.getChannelData(0), c.sampleRate);
  return b;
}
// Scale a layer so its peak is `peak`, then add it into d.
function mix(d, layer, peak) {
  let m = 0;
  for (const v of layer) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < d.length; i++) d[i] += (layer[i] / (m || 1)) * peak;
}
// Hit per weapon group (HIT_SOUND in shared/game.js): body band in Hz, peaks of transient, body
// and sub, body decay in s, optional falling zap. The peaks are twice the first mix: the most
// frequent sound sat 20 dB under the cues and got lost in a fight.
const HITS = {
  cut: { fc: [1300, 1900], mix: [0.036, 0.044, 0.038], dec: 0.014, len: 0.12 },
  shot: { fc: [2400, 3200], mix: [0.044, 0.036, 0.018], dec: 0.008, len: 0.1 },
  thud: { fc: [450, 750], mix: [0.026, 0.044, 0.06], dec: 0.022, len: 0.14 },
  fizz: { fc: [3000, 4200], mix: [0.018, 0.03, 0.012], dec: 0.03, zap: 0.032, len: 0.14 },
};
// Transient (differenced noise, ~4 ms) + body (band-passed noise, state-variable filter) + sub
// (sine 150 -> 60 Hz) + optional zap and metal tink, with a 1 ms fade-in against clicks.
function hitWave(d, sr, h, tink) {
  const n = d.length, tr = new Float32Array(n), body = new Float32Array(n), sub = new Float32Array(n);
  const k = 2 * Math.sin((Math.PI * rnd(h.fc[0], h.fc[1])) / sr), q = 1.6;
  let low = 0, band = 0, prev = 0, ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, x = Math.random() * 2 - 1, fade = Math.min(1, t / 0.001);
    tr[i] = (x - prev) * Math.exp(-t / 0.004) * fade;
    prev = x;
    low += k * band;
    band += k * (x - low - q * band);
    body[i] = band * Math.exp(-t / h.dec) * fade;
    ph += (2 * Math.PI * (60 + 90 * Math.exp(-t / 0.02))) / sr;
    sub[i] = Math.sin(ph) * Math.exp(-t / 0.016) * fade;
  }
  mix(d, tr, h.mix[0]); mix(d, body, h.mix[1]); mix(d, sub, h.mix[2]);
  if (h.zap) {
    const z = new Float32Array(n);
    let zp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      zp += (2 * Math.PI * (300 + 1400 * Math.exp(-t / 0.04))) / sr;
      z[i] = Math.sin(zp) * Math.exp(-t / 0.035) * Math.min(1, t / 0.002);
    }
    mix(d, z, h.zap);
  }
  if (tink) {
    const f = rnd(1400, 2000), r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = Math.sin((2 * Math.PI * f * i) / sr) * Math.exp(-i / sr / 0.02);
    mix(d, r, 0.022);
  }
}
// Defeated enemy: a low pop that drops in pitch plus a puff of band-passed air.
function killWave(d, sr) {
  const n = d.length, pop = new Float32Array(n), puff = new Float32Array(n);
  const f0 = rnd(200, 280), k = 2 * Math.sin((Math.PI * rnd(700, 1000)) / sr);
  let ph = 0, low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, fade = Math.min(1, t / 0.002);
    ph += (2 * Math.PI * f0 * (0.45 + 0.55 * Math.exp(-t / 0.03))) / sr;
    pop[i] = Math.sin(ph) * Math.exp(-t / 0.04) * fade;
    low += k * band;
    band += k * (Math.random() * 2 - 1 - low - 1.2 * band);
    puff[i] = band * Math.exp(-t / 0.05) * fade;
  }
  mix(d, pop, 0.05); mix(d, puff, 0.026);
}
// Coin bell pair: a sine that jumps a fourth after 45 ms, plus the 2.76 partial when quiet.
function gemWave(d, sr, f, partial) {
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * (t < 0.045 ? f : f * 1.335)) / sr;
    const e = Math.min(1, t / 0.002) * Math.exp(-t / 0.03);
    d[i] = Math.sin(ph) * e * 0.09 + (partial ? Math.sin(2.76 * 2 * Math.PI * f * t) * Math.exp(-t / 0.01) * 0.034 * Math.min(1, t / 0.001) : 0);
  }
}
// Explosion: low-pass sweep 7 kHz -> 250 Hz over white noise, brown rumble (lp 220), sine sub
// 80 -> 26 Hz and three short crackles.
function boomWave(d, sr, brown) {
  const n = d.length, sweep = new Float32Array(n), rum = new Float32Array(n), sub = new Float32Array(n), cr = new Float32Array(n);
  const off = Math.floor(rnd(0, brown.length - n)), k2 = 2 * Math.sin((Math.PI * 220) / sr);
  const cracks = [0, 1, 2].map(() => Math.floor(rnd(0.05, 0.3) * sr));
  let l1 = 0, b1 = 0, l2 = 0, b2 = 0, ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, fade = Math.min(1, t / 0.002), x = Math.random() * 2 - 1;
    const k1 = 2 * Math.sin((Math.PI * 7000 * (250 / 7000) ** Math.min(1, t / 0.45)) / sr);
    l1 += k1 * b1; b1 += k1 * (x - l1 - 1.2 * b1);
    sweep[i] = l1 * Math.exp(-t / 0.08) * fade;
    l2 += k2 * b2; b2 += k2 * (brown[off + i] - l2 - 1.2 * b2);
    rum[i] = l2 * Math.exp(-t / 0.1) * fade;
    ph += (2 * Math.PI * (26 + 54 * Math.exp(-t / 0.12))) / sr;
    sub[i] = Math.sin(ph) * Math.exp(-t / 0.09) * fade;
    for (const c0 of cracks) if (i >= c0 && i < c0 + sr * 0.012) cr[i] += x * Math.exp(-(i - c0) / sr / 0.003);
  }
  mix(d, sweep, 0.035); mix(d, rum, 0.05); mix(d, sub, 0.065); mix(d, cr, 0.022);
}
// Never the same variant twice in a row, so rapid hits don't sound like a loop.
const lastPick = new Map();
function sample(c, t, list, quiet, vary = 3) {
  const s = c.createBufferSource();
  let i = Math.floor(Math.random() * vary) + (quiet ? vary : 0);
  if (i === lastPick.get(list)) i = (quiet ? vary : 0) + ((i + 1) % vary);
  lastPick.set(list, i);
  s.buffer = list[i];
  s.playbackRate.value = rnd(0.94, 1.06);
  s.connect(dst());
  s.start(t);
}
// Single envelope peaks stay at or below 0.5.
function env(param, t, a, peak, dec) {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(Math.min(0.5, Math.max(peak, 0.0002)), t + a);
  param.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function toSfx(c, src, t, { filter, f, f2, q = 1, end }) {
  if (!filter) { src.connect(dst()); return; }
  const bq = c.createBiquadFilter();
  bq.type = filter; bq.Q.value = q;
  bq.frequency.setValueAtTime(f, t);
  if (f2) bq.frequency.exponentialRampToValueAtTime(f2, end);
  src.connect(bq).connect(dst());
}
function osc(c, t, { type = 'sine', f, f2, a = 0.004, dec = 0.2, vol = 0.3, filter, ff, detune = 0 }) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + dec);
  env(g.gain, t, a, vol, dec);
  o.connect(g);
  toSfx(c, g, t, { filter, f: ff, end: t + a + dec });
  o.start(t); o.stop(t + a + dec + 0.05);
}
function hiss(c, t, { a = 0.002, dec = 0.15, vol = 0.3, filter = 'bandpass', f = 1000, f2, q = 1, brown = false }) {
  const s = c.createBufferSource(), g = c.createGain(), B = noiseBufs(c);
  s.buffer = brown ? B.brown : B.white;
  env(g.gain, t, a, vol, dec);
  s.connect(g);
  toSfx(c, g, t, { filter, f, f2, q, end: t + a + dec });
  s.start(t, rnd(0, 1.5)); s.stop(t + a + dec + 0.05);
}
// Sub drop plus brown rumble: the weight under an impact.
function thump(c, t, { f, f2, dec, vol, rumble = 0.3, lp = 500 }) {
  osc(c, t, { f, f2, dec, vol });
  hiss(c, t, { brown: true, dec: dec * 0.9, vol: vol * rumble * 3, filter: 'lowpass', f: lp, f2: lp * 0.3 });
}
// Metal ring: inharmonic sine partials with slight random detune.
const RING = [[1, 0.45, 1], [2.76, 0.3, 0.6], [5.4, 0.18, 0.4], [8.93, 0.1, 0.25]];
function ring(c, t, { f, vol, k = 1 }) {
  for (const [m, d, v] of RING) osc(c, t, { f: f * m, dec: d * k, vol: vol * v, a: 0.001, detune: rnd(-12, 12) });
}
// Bell: sine plus a bright 2.76 partial.
function bell(c, t, { f, dec = 0.4, vol = 0.1 }) {
  osc(c, t, { f, dec, vol, a: 0.002 });
  osc(c, t, { f: f * 2.76, dec: dec * 0.3, vol: vol * 0.3, a: 0.001 });
}
function shimmer(c, t, vol = 0.04, dec = 0.7) {
  hiss(c, t, { a: dec * 0.35, dec: dec * 0.65, vol, filter: 'highpass', f: 7000 });
}
// Sharp 5-20 ms click that gives hits their attack.
const tick = (c, t, vol = 0.2, f = 3500) => hiss(c, t, { dec: 0.012, vol, filter: 'highpass', f });
const horn = (c, t, f, { dec = 0.3, vol = 0.12, a = 0.03 } = {}) =>
  osc(c, t, { type: 'sawtooth', f, dec, vol, a, filter: 'lowpass', ff: f * 3.5, detune: rnd(-6, 6) });

const SOUNDS = {
  // Frequent sounds: one prebaked buffer source each (see noiseBufs).
  hit: (p) => { const c = ensure(), B = noiseBufs(c).hit; sample(c, c.currentTime, B[p.w] || B.cut, !busy()); },
  gem: () => { const c = ensure(); sample(c, c.currentTime, noiseBufs(c).gem, !busy()); },
  kill: () => { const c = ensure(); sample(c, c.currentTime, noiseBufs(c).kill, false); },
  hurt: () => {
    const c = ensure(), t = c.currentTime;
    tick(c, t, 0.15, 2500);
    osc(c, t, { type: 'sawtooth', f: 190, f2: 85, dec: 0.2, vol: 0.22, a: 0.01, filter: 'lowpass', ff: 700 });
    osc(c, t, { type: 'sawtooth', f: 192, f2: 84, dec: 0.18, vol: 0.12, a: 0.01, filter: 'bandpass', ff: 900, detune: 15 });
    thump(c, t, { f: 120, f2: 50, dec: 0.16, vol: 0.3, lp: 400 });
  },
  level: () => {
    const c = ensure(), t = c.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => bell(c, t + i * 0.07, { f, dec: 0.5, vol: 0.14 }));
    shimmer(c, t + 0.1, 0.055, 0.8);
  },
  boss: () => {
    const c = ensure(), t = c.currentTime;
    osc(c, t, { type: 'sawtooth', f: 110, f2: 98, dec: 0.9, vol: 0.31, a: 0.08, filter: 'lowpass', ff: 450 });
    osc(c, t, { type: 'sawtooth', f: 165, f2: 147, dec: 0.9, vol: 0.14, a: 0.08, filter: 'lowpass', ff: 700, detune: 8 });
    thump(c, t, { f: 90, f2: 40, dec: 0.5, vol: 0.5, rumble: 0.4, lp: 300 });
    hiss(c, t, { brown: true, a: 0.1, dec: 0.8, vol: 0.35, filter: 'lowpass', f: 250 });
  },
  slam: () => {
    const c = ensure(), t = c.currentTime;
    tick(c, t, 0.25, 2500);
    hiss(c, t, { dec: 0.3, vol: 0.3, filter: 'lowpass', f: 3000, f2: 200 });
    thump(c, t, { f: 140, f2: 35, dec: 0.25, vol: 0.45, rumble: 0.35, lp: 300 });
  },
  boom: () => { const c = ensure(); sample(c, c.currentTime, noiseBufs(c).boom, false); },
  chest: () => {
    const c = ensure(), t = c.currentTime;
    hiss(c, t, { a: 0.05, dec: 0.15, vol: 0.1, filter: 'bandpass', f: 400, f2: 900, q: 3 });
    thump(c, t + 0.12, { f: 130, f2: 60, dec: 0.12, vol: 0.44, lp: 400 });
    [784, 988, 1175, 1568].forEach((f, i) => bell(c, t + 0.18 + i * 0.09, { f, dec: 0.4, vol: 0.18 }));
  },
  heal: () => {
    const c = ensure(), t = c.currentTime;
    osc(c, t, { f: 600, f2: 1000, dec: 0.3, vol: 0.1, a: 0.02 });
    [880, 1109, 1319].forEach((f, i) => bell(c, t + 0.05 + i * 0.07, { f, dec: 0.4, vol: 0.07 }));
    shimmer(c, t, 0.04, 0.6);
  },
  win: () => {
    const c = ensure(), t = c.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      horn(c, t + i * 0.15, f, { dec: 0.3, vol: 0.12 });
      bell(c, t + i * 0.15, { f, dec: 0.6, vol: 0.08 });
    });
    thump(c, t + 0.6, { f: 100, f2: 45, dec: 0.4, vol: 0.35 });
    shimmer(c, t + 0.6, 0.05, 1.0);
  },
  lose: () => {
    const c = ensure(), t = c.currentTime;
    [392, 330, 262, 196].forEach((f, i) => horn(c, t + i * 0.2, f, { dec: 0.38, vol: 0.14 }));
    thump(c, t + 0.6, { f: 100, f2: 35, dec: 0.5, vol: 0.35, lp: 300 });
  },
  // Event warning (stampede, rats, mob, sheep, catapults): two short falling horn calls.
  warn: () => {
    const c = ensure(), t = c.currentTime;
    for (const d of [0, 0.22]) {
      horn(c, t + d, 440, { dec: 0.16, vol: 0.2, a: 0.01 });
      horn(c, t + d + 0.1, 330, { dec: 0.2, vol: 0.2, a: 0.01 });
    }
    tick(c, t, 0.12, 2500);
  },
  click: () => {
    const c = ensure(), t = c.currentTime;
    osc(c, t, { f: 700, f2: 500, dec: 0.05, vol: 0.1 });
    tick(c, t, 0.08, 2500);
  },
};
const GAP = { hit: 0.07, gem: 0.04, kill: 0.06, hurt: 0.15, boom: 0.08 };

// Global voice cap so a big crowd costs bounded CPU. Hit and gem go first (they keep 6 slots
// free for the rest), other effects stop at the cap, and the must-hear cues always play.
const LIMIT = 24;
const MUST = new Set(['level', 'chest', 'boss', 'warn', 'countTick', 'countGo', 'win', 'lose']);
const CHEAP = new Set(['hit', 'gem', 'kill']);
const LEN = { hit: 0.14, gem: 0.2, kill: 0.16, boom: 0.7, slam: 0.35, hurt: 0.25, click: 0.07, heal: 0.6, warn: 0.7 };
let voices = [], events = [];
// Busy fight: more than 15 sound events in the last second.
const busy = () => events.length > 15;

export function play(name, p = {}) {
  if (muted || !SOUNDS[name]) return;
  const c = ensure();
  if (!c) return;
  const now = performance.now() / 1000;
  if (GAP[name] && now - (last.get(name) || 0) < GAP[name]) return;
  events = events.filter((e) => e > now - 1);
  const t = c.currentTime;
  voices = voices.filter((v) => v > t);
  if (!MUST.has(name) && voices.length >= (CHEAP.has(name) ? LIMIT - 6 : LIMIT)) return;
  last.set(name, now);
  events.push(now);
  voices.push(t + (LEN[name] ?? 1));
  // p.x / p.y / p.cam {x, y} in world tiles: quieter with distance, panned by the screen side
  // (isometric x axis). Without a position the sound is a UI or own-hero cue and stays global.
  if (p.cam && p.x !== undefined && p.y !== undefined) {
    const dx = p.x - p.cam.x, dy = p.y - p.cam.y, d = Math.hypot(dx, dy);
    if (d > HEAR_RANGE && !MUST.has(name)) return;
    const g = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null;
    g.gain.value = Math.max(0.05, 1 - Math.min(1, d / HEAR_RANGE) ** 1.5);
    if (pan) { pan.pan.value = Math.max(-0.8, Math.min(0.8, (dx - dy) / 30)); g.connect(pan).connect(sfxIn); } else g.connect(sfxIn);
    routed = g;
  }
  try { SOUNDS[name](p); } finally { routed = null; }
}

// Countdown: war drum with a rising bell, then the horn call (as in Lords).
// Bell pitch per number, 1 highest as in Lords (3 2 1), extended down for 5 and 4.
const COUNT_NOTES = [79, 74, 72, 69, 67];
SOUNDS.countTick = ({ n = 3 }) => {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime;
  thump(c, t, { f: 110, f2: 48, dec: 0.35, vol: 0.5, rumble: 0.35, lp: 600 });
  tick(c, t, 0.25, 3000);
  bell(c, t + 0.01, { f: midi(COUNT_NOTES[Math.max(1, Math.min(5, n)) - 1]), dec: 0.5, vol: 0.26 });
};
SOUNDS.countGo = () => {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime;
  thump(c, t, { f: 95, f2: 38, dec: 0.5, vol: 0.5, rumble: 0.45, lp: 700 });
  thump(c, t + 0.14, { f: 120, f2: 50, dec: 0.4, vol: 0.5, rumble: 0.35 });
  [62, 66, 69, 74].forEach((n, i, a) => horn(c, t + 0.05 + i * 0.08, midi(n), { dec: i === a.length - 1 ? 1.0 : 0.14, vol: 0.3, a: 0.02 }));
  shimmer(c, t + 0.1, 0.07, 0.6);
};
