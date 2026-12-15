// Chiptune synthesis primitives: pulse/square/saw/triangle oscillators and NES-style LFSR
// noise, each shaped by an ADSR envelope. Works on any BaseAudioContext, so the same sounds
// play live and render offline. Every primitive reports its end time to S.end, which the
// SoundEngine uses to free the voice again.

export const rnd = (a, b) => a + Math.random() * (b - a);
export const semi = (f, n) => f * 2 ** (n / 12);
export const midi = (n) => 440 * 2 ** ((n - 69) / 12);

// Pulse waves with a fixed duty cycle, the classic 8-bit timbres (12.5 %, 25 %, 50 %).
function pulseWave(ctx, duty) {
  const n = 48;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let k = 1; k < n; k++) re[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  return ctx.createPeriodicWave(re, im);
}

// 15-bit LFSR noise as on the NES APU. Short mode (tap 6) loops after 93 steps and sounds
// metallic; long mode is plain hiss. `hold` samples per step lowers the noise "pitch".
function lfsrBuffer(ctx, short, hold, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let reg = 1;
  let v = 1;
  for (let i = 0; i < len; i++) {
    if (i % hold === 0) {
      const bit = (reg ^ (reg >> (short ? 6 : 1))) & 1;
      reg = (reg >> 1) | (bit << 14);
      v = reg & 1 ? 0.8 : -0.8;
    }
    d[i] = v;
  }
  return buf;
}

export const NOISE_HOLDS = [1, 2, 4, 8, 16, 32];

function whiteBuffer(ctx, seconds) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// Shared waveforms and noise tables for one context.
// chip: true keeps the 8-bit timbres; false (default) plays the same catalogue with filtered
// analog waves and white noise, closer to modern action games.
export function createSynth(ctx, { chip = false } = {}) {
  const S = { ctx, end: 0, waves: {}, noise: {}, metal: {}, chip };
  S.white = whiteBuffer(ctx, 2);
  S.waves.pulse12 = pulseWave(ctx, 0.125);
  S.waves.pulse25 = pulseWave(ctx, 0.25);
  for (const h of NOISE_HOLDS) S.noise[h] = lfsrBuffer(ctx, false, h, 1);
  for (const h of [2, 8, 24]) S.metal[h] = lfsrBuffer(ctx, true, h, 0.25);
  return S;
}

const mark = (S, t) => { if (t > S.end) S.end = t; };

// ADSR on a gain param. a/d/r in seconds, s = sustain level (0..1 of peak), h = sustain hold.
// Linear ramps from and to zero keep every sound click-free, however short.
export function adsr(param, t, { a = 0.002, d = 0.04, s = 0.7, h = 0.04, r = 0.06 } = {}, peak = 0.3) {
  const A = Math.max(a, 0.001);
  const R = Math.max(r, 0.004);
  // Silent before t too: a source starting between two frames can leak one sample early.
  param.value = 0;
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + A);
  param.linearRampToValueAtTime(peak * s, t + A + d);
  param.setValueAtTime(peak * s, t + A + d + h);
  param.linearRampToValueAtTime(0, t + A + d + h + R);
  return t + A + d + h + R;
}

export const envLen = ({ a = 0.002, d = 0.04, h = 0.04, r = 0.06 } = {}) => Math.max(a, 0.001) + d + h + Math.max(r, 0.004);

function setWave(S, o, w) {
  if (S.waves[w]) o.setPeriodicWave(S.waves[w]);
  else o.type = w === 'saw' ? 'sawtooth' : w === 'tri' ? 'triangle' : w;
}

function filterNode(S, t, type, f, f2, q, len) {
  const bq = S.ctx.createBiquadFilter();
  bq.type = type;
  bq.frequency.setValueAtTime(f, t);
  if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t + len);
  bq.Q.value = q;
  return bq;
}

// One oscillator voice.
// w: square | pulse25 | pulse12 | saw | tri | sine. f -> f2 pitch slide over `slide` seconds
// (default: whole note). arp: semitone offsets cycled every `arpStep` s (chip chords).
// vib: vibrato depth in cents. fm: [ratio, depth in Hz] for bubbly frequency modulation.
// lp/hp: filter cutoff, lp2: lowpass sweep target.
export function tone(S, out, t, {
  w = 'square', f = 440, f2, slide, env, vol = 0.2, vib = 0, vibRate = 6, arp, arpStep = 0.05,
  fm, lp, lp2, hp, q = 0.7, detune = 0,
} = {}) {
  const ctx = S.ctx;
  const len = envLen(env);
  if (!S.chip) {
    // Square/pulse become warm, filtered saws; the thin 12.5 % pulse becomes a glassy triangle.
    const auto = w === 'square' ? f * 5 : w === 'pulse25' ? f * 3 : 0;
    if (auto) lp = Math.min(lp ?? 1e9, Math.max(700, Math.min(auto, 7000)));
    if (w === 'square' || w === 'pulse25') w = 'saw';
    else if (w === 'pulse12') w = 'tri';
  }
  const o = ctx.createOscillator();
  setWave(S, o, w);
  o.detune.value = detune;
  o.frequency.setValueAtTime(f, t);
  if (arp) {
    let i = 0;
    for (let s = t; s < t + len; s += arpStep, i++) o.frequency.setValueAtTime(semi(f, arp[i % arp.length]), s);
  } else if (f2) {
    o.frequency.exponentialRampToValueAtTime(Math.max(f2, 10), t + (slide ?? len));
  }
  const end = t + len + 0.02;
  if (vib) {
    const l = ctx.createOscillator();
    l.type = 'triangle';
    l.frequency.value = vibRate;
    const lg = ctx.createGain();
    lg.gain.value = vib;
    l.connect(lg).connect(o.detune);
    l.start(t);
    l.stop(end);
  }
  if (fm) {
    const m = ctx.createOscillator();
    m.type = 'sine';
    m.frequency.setValueAtTime(f * fm[0], t);
    if (f2 && !arp) m.frequency.exponentialRampToValueAtTime(Math.max(f2 * fm[0], 1), t + (slide ?? len));
    const mg = ctx.createGain();
    mg.gain.value = fm[1];
    m.connect(mg).connect(o.frequency);
    m.start(t);
    m.stop(end);
  }
  const g = ctx.createGain();
  adsr(g.gain, t, env, vol);
  let node = o;
  if (lp) { const b = filterNode(S, t, 'lowpass', lp, lp2, q, len); node.connect(b); node = b; }
  if (hp) { const b = filterNode(S, t, 'highpass', hp, null, q, len); node.connect(b); node = b; }
  node.connect(g).connect(out);
  o.start(t);
  o.stop(end);
  mark(S, end);
  return end;
}

// LFSR noise burst. hold: 1 (bright hiss) .. 32 (low rumble); metal: short-mode buzz.
// rate/rate2 sweep the noise pitch; lp/hp/bp shape it.
export function noise(S, out, t, {
  hold = 1, metal = false, env, vol = 0.2, rate = 1, rate2, lp, lp2, hp, bp, bp2, q = 1,
} = {}) {
  const ctx = S.ctx;
  const len = envLen(env);
  const src = ctx.createBufferSource();
  if (S.chip) src.buffer = metal ? S.metal[metal === true ? 8 : metal] : S.noise[hold] || S.noise[1];
  else {
    // White noise; a slower LFSR step reads as a darker lowpass, short mode as a narrow ring.
    src.buffer = S.white;
    if (metal) { bp = bp ?? 3200; q = Math.max(q, 3); } else if (hold > 1) lp = Math.min(lp ?? 1e9, 18000 / hold);
  }
  src.loop = true;
  src.playbackRate.setValueAtTime(rate, t);
  if (rate2) src.playbackRate.exponentialRampToValueAtTime(rate2, t + len);
  const g = ctx.createGain();
  adsr(g.gain, t, env, vol);
  let node = src;
  if (lp) { const b = filterNode(S, t, 'lowpass', lp, lp2, q, len); node.connect(b); node = b; }
  if (hp) { const b = filterNode(S, t, 'highpass', hp, null, q, len); node.connect(b); node = b; }
  if (bp) { const b = filterNode(S, t, 'bandpass', bp, bp2, q, len); node.connect(b); node = b; }
  node.connect(g).connect(out);
  const end = t + len + 0.02;
  src.start(t, rnd(0, 0.2));
  src.stop(end);
  mark(S, end);
  return end;
}

// A run of short notes: [[offset s, frequency or null, length s], ...].
export function seq(S, out, t, notes, opts = {}) {
  let end = t;
  for (const [dt, f, len = 0.08] of notes) {
    if (!f) continue;
    end = Math.max(end, tone(S, out, t + dt, { ...opts, f, env: { a: 0.002, d: 0.02, s: 0.75, h: Math.max(0, len - 0.05), r: 0.03, ...opts.env } }));
  }
  return end;
}
