// Audio graph and synthesis building blocks. Everything works on any BaseAudioContext,
// so the same code renders live and offline (for listening demos and tests).

export const rnd = (a, b) => a + Math.random() * (b - a);

function makeImpulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // A few early reflections, then a diffuse tail: reads as a stone courtyard.
      const early = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? 0.6 : 0;
      d[i] = ((Math.random() * 2 - 1) * 0.5 + early * (Math.random() < 0.5 ? -1 : 1)) * (1 - t) ** decay;
    }
  }
  return buf;
}

function saturationCurve(k) {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return c;
}

// Unity gain for quiet signals, rounds off loud peaks: y = tanh(d*x)/d on x in -2..2.
function punchCurve(d) {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    c[i] = Math.tanh(d * x) / d;
  }
  return c;
}

// out <- limiter <- compressor <- master <- (sfx bus, music bus); both send to a shared reverb.
export function createGraph(ctx) {
  const G = { ctx };
  // Bus compressor glues the mix; the limiter after it catches peaks when hundreds of
  // effects fire at once. `out` carries master volume and mute after all dynamics.
  G.master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 5;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  G.out = ctx.createGain();
  G.master.connect(comp).connect(limiter).connect(G.out).connect(ctx.destination);
  G.limiter = limiter;

  G.reverb = ctx.createConvolver();
  G.reverb.buffer = makeImpulse(ctx, 1.8, 3.2);
  G.reverbOut = ctx.createGain();
  G.reverbOut.gain.value = 0.9;
  G.reverb.connect(G.reverbOut).connect(G.master);

  // Effects enter at sfxIn and pass a fixed "punch" chain before the volume bus: low shelf
  // for body, a mid lift for crunch, a softer top and gentle saturation. Fixed node count,
  // so it costs the same with 1 or 28 voices.
  G.sfx = ctx.createGain();
  G.sfx.connect(G.master);
  G.sfxIn = ctx.createGain();
  // Sub sines glide down to ~25 Hz; cut what no speaker plays so it can't pump the compressor.
  const rumble = ctx.createBiquadFilter();
  rumble.type = 'highpass';
  rumble.frequency.value = 32;
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'lowshelf';
  shelf.frequency.value = 120;
  shelf.gain.value = 5;
  const crunch = ctx.createBiquadFilter();
  crunch.type = 'peaking';
  crunch.frequency.value = 1800;
  crunch.Q.value = 0.9;
  crunch.gain.value = 2;
  const top = ctx.createBiquadFilter();
  top.type = 'highshelf';
  top.frequency.value = 7000;
  top.gain.value = -1.5;
  // The shaper only takes -1..1, so halve before and map that range back to +-2.
  const pre = ctx.createGain();
  pre.gain.value = 0.5;
  const sat = ctx.createWaveShaper();
  sat.curve = punchCurve(1.6);
  sat.oversample = 'none'; // gentle curve, aliasing inaudible; saves audio-thread CPU
  G.sfxIn.connect(rumble).connect(shelf).connect(crunch).connect(top).connect(pre).connect(sat).connect(G.sfx);
  G.sfxVerb = ctx.createGain();
  G.sfxVerb.gain.value = 0.28;
  G.sfx.connect(G.sfxVerb).connect(G.reverb);

  G.music = ctx.createGain();
  G.music.connect(G.master);
  G.musicVerb = ctx.createGain();
  G.musicVerb.gain.value = 0.3;
  G.music.connect(G.musicVerb).connect(G.reverb);

  G.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = G.noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // Brown noise: rumble for explosions and drums.
  G.brown = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const b = G.brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < b.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    b[i] = last * 3.5;
  }
  G.drive = saturationCurve(3);
  G.softDrive = saturationCurve(1.6);
  return G;
}

function envelope(param, t, a, peak, dec, hold = 0) {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  if (hold) param.setValueAtTime(Math.max(peak, 0.0002), t + a + hold);
  param.exponentialRampToValueAtTime(0.0001, t + a + hold + dec);
}

function chain(G, src, out, { filter, f, q = 1, f2, a, dec, hold, drive, t }) {
  let node = src;
  if (filter) {
    const bq = G.ctx.createBiquadFilter();
    bq.type = filter;
    bq.frequency.setValueAtTime(f, t);
    if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t + a + (hold || 0) + dec);
    bq.Q.value = q;
    node.connect(bq);
    node = bq;
  }
  if (drive) {
    const ws = G.ctx.createWaveShaper();
    ws.curve = drive === 'soft' ? G.softDrive : G.drive;
    node.connect(ws);
    node = ws;
  }
  node.connect(out);
}

// Oscillator voice with pitch glide, optional filter and saturation.
export function osc(G, out, t, { type = 'sine', f = 440, f2, a = 0.004, dec = 0.2, hold = 0, vol = 0.3, detune = 0, filter, ff, q, ff2, drive, vib = 0, vibRate = 5.5 }) {
  const ctx = G.ctx;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + hold + dec);
  o.detune.value = detune;
  const end = t + a + hold + dec + 0.05;
  if (vib) {
    const l = ctx.createOscillator();
    l.frequency.value = vibRate;
    const lg = ctx.createGain();
    lg.gain.value = vib;
    l.connect(lg).connect(o.detune);
    l.start(t);
    l.stop(end);
  }
  const g = ctx.createGain();
  envelope(g.gain, t, a, vol, dec, hold);
  o.connect(g);
  chain(G, g, out, { filter, f: ff, q, f2: ff2, a, dec, hold, drive, t });
  o.start(t);
  o.stop(end);
}

// Filtered noise burst.
export function noise(G, out, t, { a = 0.002, dec = 0.15, hold = 0, vol = 0.3, filter = 'bandpass', f = 1000, f2, q = 1, brown = false, drive, rate = 1 }) {
  const ctx = G.ctx;
  const s = ctx.createBufferSource();
  s.buffer = brown ? G.brown : G.noise;
  s.playbackRate.value = rate * rnd(0.9, 1.1);
  const g = ctx.createGain();
  envelope(g.gain, t, a, vol, dec, hold);
  s.connect(g);
  chain(G, g, out, { filter, f, q, f2, a, dec, hold, drive, t });
  s.start(t, rnd(0, 1.5));
  s.stop(t + a + hold + dec + 0.05);
}

// Karplus-Strong plucked string: bowstrings, lute.
export function pluck(G, out, t, { f = 196, dec = 0.8, vol = 0.3, bright = 3000, damp = 0.995 }) {
  const ctx = G.ctx;
  const period = Math.max(1 / f, 128 / ctx.sampleRate + 1e-4);
  const exc = ctx.createBufferSource();
  exc.buffer = G.noise;
  const eg = ctx.createGain();
  eg.gain.setValueAtTime(vol, t);
  eg.gain.setValueAtTime(0, t + period);
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = period;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = bright;
  // Q is in dB for lowpass; a negative value avoids a resonant peak that would make the loop gain exceed 1.
  lp.Q.value = -6;
  const fb = ctx.createGain();
  fb.gain.setValueAtTime(damp, t);
  fb.gain.setTargetAtTime(0, t + dec, dec * 0.15);
  const outG = ctx.createGain();
  outG.gain.setValueAtTime(1, t);
  outG.gain.setTargetAtTime(0, t + dec, dec * 0.2);
  // Softening the pick noise keeps the attack from clicking.
  const pick = ctx.createBiquadFilter();
  pick.type = 'lowpass';
  pick.frequency.value = bright * 1.5;
  pick.Q.value = -6;
  exc.connect(eg).connect(pick).connect(delay);
  delay.connect(lp).connect(fb).connect(delay);
  delay.connect(outG).connect(out);
  exc.start(t, rnd(0, 1.5));
  exc.stop(t + period + 0.01);
  // Break the feedback loop once silent so nodes can be collected.
  const end = t + dec * 2 + 0.1;
  const killer = ctx.createConstantSource ? ctx.createConstantSource() : null;
  if (killer) {
    killer.offset.value = 0;
    killer.connect(fb.gain);
    killer.start(t);
    killer.stop(end);
    killer.onended = () => { try { delay.disconnect(); fb.disconnect(); } catch { /* ignore */ } };
  }
}

// Inharmonic metal: swords, armour, bells. Partials of a struck bar.
export function metal(G, out, t, { f = 1200, dec = 0.35, vol = 0.15, partials = [1, 2.32, 3.67, 5.1, 6.9], click = true }) {
  for (const m of partials) {
    osc(G, out, t, { type: 'sine', f: f * m * rnd(0.985, 1.015), dec: dec / Math.sqrt(m), vol: vol / m ** 0.7, a: 0.001 });
  }
  if (click) noise(G, out, t, { dec: 0.012, vol: vol * 1.2, filter: 'highpass', f: 4000 });
}

// Vowel formants (F1, F2, F3) for barks and grunts.
const VOWELS = {
  a: [800, 1200, 2600], o: [500, 900, 2400], u: [350, 700, 2300], e: [500, 1800, 2500], ae: [700, 1600, 2600], i: [320, 2200, 2900],
};

// Formant voice: a buzzing source shaped by vowel filters, with pitch drop and jitter.
export function voice(G, out, t, { f = 180, f2 = 110, vowel = 'a', vowel2, dur = 0.4, vol = 0.3, breath = 0.3, rough = 0, a = 0.03 }) {
  const ctx = G.ctx;
  const src = ctx.createOscillator();
  src.type = 'sawtooth';
  src.frequency.setValueAtTime(f * 0.9, t);
  src.frequency.linearRampToValueAtTime(f, t + dur * 0.15);
  src.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const jit = ctx.createOscillator();
  jit.type = 'triangle';
  jit.frequency.value = rnd(17, 29);
  const jg = ctx.createGain();
  jg.gain.value = 18 + rough * 120;
  jit.connect(jg).connect(src.detune);
  const g = ctx.createGain();
  envelope(g.gain, t, a, vol, dur * 0.7, dur * 0.25);
  const sum = ctx.createGain();
  src.connect(sum);
  if (breath) {
    const n = ctx.createBufferSource();
    n.buffer = G.noise;
    const ng = ctx.createGain();
    ng.gain.value = breath;
    n.connect(ng).connect(sum);
    n.start(t, rnd(0, 1.5));
    n.stop(t + dur + 0.1);
  }
  let pre = sum;
  if (rough) {
    const ws = ctx.createWaveShaper();
    ws.curve = G.drive;
    sum.connect(ws);
    pre = ws;
  }
  pre.connect(g);
  const v1 = VOWELS[vowel];
  const v2 = VOWELS[vowel2 || vowel];
  const gains = [1, 0.5, 0.25];
  v1.forEach((fr, i) => {
    const bq = ctx.createBiquadFilter();
    bq.type = 'bandpass';
    bq.Q.value = 6 + i * 3;
    bq.frequency.setValueAtTime(fr, t);
    bq.frequency.linearRampToValueAtTime(v2[i], t + dur);
    const fg = ctx.createGain();
    fg.gain.value = gains[i] * 2.2;
    g.connect(bq).connect(fg).connect(out);
  });
  src.start(t);
  jit.start(t);
  src.stop(t + dur + 0.1);
  jit.stop(t + dur + 0.1);
}

// Pan + gain wrapper; returns the node SFX draw into.
export function voiceOut(G, bus, gain, pan) {
  const ctx = G.ctx;
  const g = ctx.createGain();
  g.gain.value = gain;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(bus);
  } else {
    g.connect(bus);
  }
  return g;
}
