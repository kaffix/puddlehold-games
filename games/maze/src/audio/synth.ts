/* Synth: selbst erzeugte Klänge (WebAudio), MOBA-Stil (geschichtete Transienten, Sub, Glocken, Punch-Kette).
   Kein globaler Zustand: alles lebt in der Closure von createSynth(). */

export type SndName = string;
type Wave = OscillatorType;
type Fn = (...a: any[]) => void;

export interface Synth {
  /** AudioContext anlegen bzw. fortsetzen; an Phaser-Input (pointerdown/keydown) hängen. */
  unlock(): void;
  play(name: SndName): void;
  tone(f0: number, dur: number, type?: Wave | null, vol?: number, f1?: number | null, delay?: number, lp?: number | null): void;
  noise(dur: number, vol: number, ftype?: BiquadFilterType | null, f0?: number, f1?: number | null, delay?: number, q?: number | null): void;
  coins(n: number, vol: number): void;
  envGain(t: number, vol: number, dur: number, att?: number): GainNode;
  ctx(): AudioContext | null;
  master(): GainNode | null;
  noiseBuffer(): AudioBuffer | null;
  isMuted(): boolean;
  setMuted(m: boolean): void;
  /** Effect volume 0..1 (separate from music, which feeds master directly). */
  volume(): number;
  setVolume(v: number): void;
  /** Overall level 0..1 (shared ph.audio.master), scales effects and music */
  masterVolume(): number;
  setMasterVolume(v: number): void;
  /** Wird einmalig nach erfolgreicher Initialisierung gerufen (Musikstart). */
  onInit(cb: () => void): void;
  names(): string[];
  /** Shared reverb send input (created once), or null before unlock. */
  reverbIn(): AudioNode | null;
}

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

const GAP: Record<string, number> = { shoot_bogen: 60, hit_bolt: 70, shoot_katapult: 90, shoot_netz: 90, shoot_gift: 90, hit_bogen: 70, hit_katapult: 80, hit_netz: 80, hit_gift: 80, hit_moench: 80, hit_lands: 90, hero_atk: 90, zap: 90, speer: 70, hit_spear: 70, pan: 90, leak: 200, click: 60, hover: 40 };

/** tanh waveshaper curve: unity gain for quiet signals, rounds loud peaks (x in -2..2). */
function punchCurve(d: number): Float32Array<ArrayBuffer> {
  const n = 2048, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(d * (((i / (n - 1)) * 2 - 1) * 2)) / d;
  return c;
}
/** Decaying noise impulse; one shared convolver serves effects and music. */
function makeImpulse(ac: AudioContext, sec: number, decay: number): AudioBuffer {
  const len = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** Master gain: with the shared default levels (master 0.8, effects 0.8) the mix is the old one (0.55 x 0.2) plus 20 dB,
 *  about the Puddlehold level; the limiter in unlock() catches the peaks */
export const MASTER_GAIN = 1.72;

export function createSynth(opts: { muted?: boolean; volume?: number; master?: number } = {}): Synth {
  let AC: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfx: GainNode | null = null;
  let sfxIn: GainNode | null = null;
  let verb: ConvolverNode | null = null;
  let vol = clamp01(opts.volume ?? 1);
  let mvol = clamp01(opts.master ?? 1);
  let nbuf: AudioBuffer | null = null;
  let brown: AudioBuffer | null = null;
  let muted = !!opts.muted;
  let voices = 0;
  const lastT: Record<string, number> = {};
  const initHooks: Array<() => void> = [];

  function unlock(): void {
    // iOS reports 'interrupted' after a call or Siri; it needs the same resume as 'suspended'
    if (AC) { if ((AC.state as string) !== 'running' && AC.state !== 'closed' && AC.resume) void AC.resume(); return; }
    try {
      const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctor = w.AudioContext || w.webkitAudioContext;
      if (!Ctor) return;
      const ac = new Ctor();
      AC = ac;
      // About +20 dB over the old 0.55, so the mix reaches the Puddlehold level (mean about -27 dBFS);
      // the limiter (as in Siege) catches the peaks that would clip now
      master = ac.createGain(); master.gain.value = MASTER_GAIN * mvol;
      const lim = ac.createDynamicsCompressor();
      lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
      master.connect(lim).connect(ac.destination);
      sfx = ac.createGain(); sfx.gain.value = vol; sfx.connect(master);
      // Fixed-size punch chain: sub-cut, low body, mid crunch, softer top, tanh saturation.
      sfxIn = ac.createGain();
      const bq = (type: BiquadFilterType, f: number, gain = 0, q = 1): BiquadFilterNode => {
        const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = gain; b.Q.value = q; return b;
      };
      const pre = ac.createGain(); pre.gain.value = 0.4; // a bit under the spec's 0.5: keeps the louder layers near the old level
      const sat = ac.createWaveShaper(); sat.curve = punchCurve(1.6); sat.oversample = '2x';
      sfxIn.connect(bq('highpass', 32)).connect(bq('lowshelf', 120, 5)).connect(bq('peaking', 1800, 2, 0.9)).connect(bq('highshelf', 7000, -1.5)).connect(pre).connect(sat).connect(sfx);
      // One shared reverb; effects send ~0.22 of the post-volume signal.
      verb = ac.createConvolver(); verb.buffer = makeImpulse(ac, 1.8, 3.2);
      const vOut = ac.createGain(); vOut.gain.value = 0.9; verb.connect(vOut).connect(master);
      const send = ac.createGain(); send.gain.value = 0.22; sfx.connect(send).connect(verb);
      const len = ac.sampleRate * 2; nbuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = nbuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      brown = ac.createBuffer(1, len, ac.sampleRate);
      const b = brown.getChannelData(0); let acc = 0;
      for (let i = 0; i < len; i++) { acc = (acc + 0.02 * d[i]) / 1.02; b[i] = acc * 3.5; }
      initHooks.forEach((f) => f());
    } catch { AC = null; }
  }
  // hidden tab: stop the whole graph, the music timer would otherwise stutter on in the background (ZAU-35)
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!AC || AC.state === 'closed') return;
      if (document.hidden) void AC.suspend?.().catch(() => undefined);
      else void AC.resume?.().catch(() => undefined);
    });
  }
  function envGain(t: number, vol: number, dur: number, att?: number): GainNode {
    const g = AC!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, Math.min(0.5, vol)), t + (att || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, (att || 0.008) + 0.005));
    return g;
  }
  /** Core oscillator voice. Square/pulse are mapped to a filtered saw; saws always get a lowpass. */
  function osc(f0: number, dur: number, type: Wave | null | undefined, vol: number, f1?: number | null, delay?: number, lp?: number | null, att = 0.008, det = 0, vib = 0): void {
    if (!AC || !sfxIn || voices > 48) return;
    const t = AC.currentTime + (delay || 0);
    let w: Wave = type || 'sine';
    if (w === 'square') w = 'sawtooth';
    const o = AC.createOscillator(); o.type = w;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (det) o.detune.value = det;
    const g = envGain(t, vol, dur, att);
    let last: AudioNode = o;
    const cut = lp || (w === 'sawtooth' ? Math.min(7000, Math.max(f0, f1 || 0) * 4) : 0);
    if (cut) { const fl = AC.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = Math.min(7000, cut); o.connect(fl); last = fl; }
    if (vib) {
      const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = 5.5; lg.gain.value = vib;
      l.connect(lg).connect(o.detune); l.start(t); l.stop(t + dur + 0.03);
    }
    last.connect(g); g.connect(sfxIn);
    voices++; o.onended = () => { voices--; };
    o.start(t); o.stop(t + dur + 0.03);
  }
  function tone(f0: number, dur: number, type?: Wave | null, vol = 0.1, f1?: number | null, delay?: number, lp?: number | null): void {
    osc(f0, dur, type, vol, f1, delay, lp);
  }
  function noise(dur: number, vol: number, ftype?: BiquadFilterType | null, f0 = 1000, f1?: number | null, delay?: number, q?: number | null, att = 0.005, rumble = false): void {
    const buf = rumble ? brown : nbuf;
    if (!AC || !sfxIn || !buf || voices > 48) return;
    const t = AC.currentTime + (delay || 0);
    const s = AC.createBufferSource(); s.buffer = buf; s.loop = true;
    const fl = AC.createBiquadFilter(); fl.type = ftype || 'bandpass';
    fl.frequency.setValueAtTime(Math.min(f0, 12000), t);
    if (f1) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (q) fl.Q.value = q;
    const g = envGain(t, vol, dur, att);
    s.connect(fl); fl.connect(g); g.connect(sfxIn);
    voices++; s.onended = () => { voices--; };
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
  }
  const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
  /** One decaying sine partial: the brick of bells and blades. */
  const ring = (f: number, vol: number, dec: number, delay = 0, det = 0): void => osc(f, dec, 'sine', vol, null, delay, null, 0.002, det);
  const bell = (f: number, vol: number, dec: number, delay = 0): void => {
    ring(f, vol, dec, delay); ring(f * 2.76, vol * 0.3, dec * 0.5, delay); ring(f * 5.4, vol * 0.12, dec * 0.25, delay);
  };
  function coins(n: number, vol: number): void {
    for (let i = 0; i < n; i++) {
      const f = 1800 + Math.random() * 1400, d = i * 0.045;
      ring(f, vol, 0.2, d); ring(f * 1.335, vol * 0.7, 0.26, d + 0.05); ring(f * 2.76, vol * 0.2, 0.1, d);
    }
  }
  const T = tone, N = noise, C = coins;
  /** Body hitting the ground: sub drop, dirt, click. */
  const thud = (v: number, f = 140, delay = 0): void => {
    osc(f * 0.8, 0.2, 'sine', v * 1.3, 35, delay, null, 0.002);
    N(0.12, v * 0.8, 'lowpass', 700, 150, delay, 0.7, 0.002);
    N(0.012, v * 0.3, 'highpass', 2500, null, delay, 0.7, 0.001);
  };
  /** Heavy hit: crack, meaty mid, sub punch. */
  const punch = (v: number, p = 1, delay = 0): void => {
    N(0.02, v * 0.6, 'highpass', 3000, null, delay, 0.7, 0.001);
    N(0.1, v, 'bandpass', 900, 250, delay, 0.9, 0.002);
    osc(140 * p, 0.2, 'sine', v * 1.3, 38, delay, null, 0.002);
    osc(320 * p, 0.06, 'triangle', v * 0.4, 90, delay, null, 0.002);
  };
  /** Explosion: bright blast, rumble, sub drop, crackle. */
  const boom = (v: number, len = 0.9, delay = 0): void => {
    N(len * 0.8, v, 'lowpass', 7000, 250, delay, 0.7, 0.003);
    N(len, v * 0.9, 'lowpass', 220, null, delay, 0.7, 0.006, true);
    osc(80, len, 'sine', v, 26, delay, null, 0.003);
    for (let i = 0; i < 4; i++) N(0.03, v * rnd(0.15, 0.3), 'bandpass', rnd(1500, 4000), null, delay + 0.08 + rnd(0, len * 0.6), 2, 0.001);
  };
  /** Swing: airy band sweep plus lower body. */
  const whoosh = (v: number, len = 0.18, lo = 600, hi = 4000, delay = 0): void => {
    N(len, v * 1.2, 'bandpass', lo * 0.6, hi * 0.8, delay, 0.8, len * 0.5);
    N(len * 0.9, v * 0.7, 'bandpass', lo * 0.3, hi * 0.2, delay, 1.2, len * 0.45);
  };
  /** Blade/metal: noise transient + inharmonic partials. */
  const clank = (v: number, f = 600, delay = 0): void => {
    N(0.05, v * 1.1, 'highpass', 2500, null, delay, 0.7, 0.001);
    [[1, 0.6, 0.45], [2.76, 0.45, 0.3], [5.4, 0.3, 0.18], [8.93, 0.18, 0.1]].forEach(([r, a, d]) => ring(Math.min(9000, f * 1.8 * r), v * a, d, delay, rnd(-8, 8)));
    osc(150, 0.07, 'sine', v * 0.9, 60, delay, null, 0.002);
  };
  /** Magic: rising bell arpeggio over a shimmer swell. */
  const sparkle = (root: number, n: number, v: number, step = 0.035, delay = 0): void => {
    const iv = [0, 4, 7, 12, 16, 19, 24];
    for (let i = 0; i < n; i++) {
      const f = 440 * Math.pow(2, (root + iv[i % iv.length] - 69) / 12);
      ring(f, v, 0.35, delay + i * step, 6); ring(f * 2.01, v * 0.3, 0.2, delay + i * step);
    }
    N(0.3 + n * step * 0.6, v * 0.5, 'highpass', 7000, null, delay, 0.7, n * step * 0.6);
  };
  const chime = (notes: number[], step = 0.1, v = 0.12, delay = 0): void => notes.forEach((f, i) => { ring(f, v, 0.5, delay + i * step); ring(f * 3.01, v * 0.2, 0.2, delay + i * step); ring(f * 2, v * 0.3, 0.3, delay + i * step); });
  /** Soft horn-ish note: filtered saws with slow-ish attack. */
  const horn = (f: number, dur: number, v: number, delay = 0, f1: number | null = null): void => {
    osc(f, dur, 'sawtooth', v, f1, delay, Math.min(1400, f * 3), 0.06, -6, 8); osc(f, dur, 'sawtooth', v, f1, delay, Math.min(1400, f * 3), 0.06, 6);
  };
  /** Soft timpani: pitched drop plus lowpassed noise. */
  const timp = (v: number, delay = 0): void => { osc(90, 0.35, 'sine', v, 55, delay, null, 0.003); N(0.08, v * 0.5, 'lowpass', 600, 200, delay, 0.7, 0.002); };
  /** Voiced squeak/grunt for the comedy: filtered saw with pitch fall and vibrato. */
  const voice = (f: number, f1: number, dur: number, v: number, delay = 0, lp = 1800): void => osc(f, dur, 'sawtooth', v, f1, delay, lp, 0.01, 0, 25);

  const SND: Record<string, Fn> = {

  /* Türme */
  shoot_bogen: (p: number) => {osc(196*p,0.12,'triangle',0.1,180,0,null,0.002,0,40);N(0.012,0.1,'bandpass',1200,null,0,2,0.001);osc(180*p,0.05,'sine',0.14,70,0,null,0.002);whoosh(0.08,0.14,2500,7000,0.02);},
  hit_bogen: (p: number) => {N(0.01,0.08,'highpass',3500,null,0,0.7,0.001);N(0.06,0.07,'bandpass',1800,700,0,1,0.002);osc(170*p,0.1,'sine',0.14,60,0,null,0.002);ring(420*p,0.04,0.05);},
  shoot_katapult: (p: number) => {osc(110*p,0.25,'sine',0.28,40,0,null,0.003);N(0.2,0.1,'lowpass',500,200,0,0.7,0.02);osc(150*p,0.14,'triangle',0.06,300,0,null,0.02,0,30);whoosh(0.06,0.2,300,2000,0.05);},
  hit_katapult: () => {boom(0.3,0.5);},
  shoot_netz: (p: number) => {whoosh(0.1,0.25,500,2500);osc(700*p,0.15,'sine',0.05,350,0,null,0.01);},
  hit_netz: (p: number) => {N(0.18,0.1,'bandpass',1200,600,0,1,0.01);osc(160*p,0.14,'sine',0.14,60,0,null,0.003);N(0.01,0.06,'highpass',3000,null,0,0.7,0.001);},
  shoot_gift: (p: number) => {osc(300*p,0.18,'sine',0.12,720,0,null,0.02);osc(450*p,0.12,'sine',0.06,900,0.05,null,0.02);N(0.2,0.04,'highpass',5000,null,0.02,0.7,0.1);},
  hit_gift: (p: number) => {N(0.25,0.08,'highpass',4000,2500,0,0.7,0.01);osc(200*p,0.2,'sine',0.1,120,0,null,0.004);osc(500*p,0.1,'sine',0.05,900,0.04,null,0.01);},
  /* Held */
  hero_atk: (p: number) => {whoosh(0.1,0.12,1500,6000);clank(0.07,700*p,0.06);},
  zap: (p: number) => {osc(1200*p,0.12,'sawtooth',0.05,300,0,2500);ring(1800*p,0.05,0.12,0,5);ring(3600*p,0.02,0.08);N(0.15,0.04,'highpass',7000,null,0,0.7,0.06);},
  speer: (p: number) => {whoosh(0.12,0.14,900,2600);osc(380*p,0.1,'triangle',0.05,200,0,null,0.01);},
  hit_spear: (p: number) => {N(0.01,0.08,'highpass',3000,null,0,0.7,0.001);N(0.07,0.08,'bandpass',1400,700,0,1,0.002);osc(160*p,0.1,'sine',0.14,60,0,null,0.002);ring(520*p,0.03,0.06);},
  // herbalist's staff (key stays 'pan' for the hero table): a dry wooden knock instead of the old frying-pan ring
  pan: (p: number) => {N(0.015,0.1,'bandpass',1400,null,0,2,0.001);osc(260*p,0.07,'triangle',0.12,140,0,1200,0.002);thud(0.12,150);},
  wirbel: () => {whoosh(0.2,0.4,800,4000);osc(300,0.35,'sawtooth',0.05,900,0,1800,0.1,0,30);},
  ansturm: () => {N(0.25,0.18,'lowpass',1500,300,0,0.7,0.1);thud(0.3,130,0.12);N(0.3,0.15,'lowpass',2000,150,0.12,0.7,0.01,true);},
  hagel: () => {for(let i=0;i<5;i++){N(0.1,0.1,'bandpass',900+i*200,2600,i*0.06,2,0.02);N(0.01,0.05,'highpass',4000,null,i*0.06+0.05,0.7,0.001);}},
  rausch: () => {horn(196,0.25,0.08);horn(294,0.3,0.07,0.12);sparkle(88,4,0.03,0.04,0.1);},
  pfeffer: () => {N(0.8,0.16,'highpass',2500,5000,0,0.7,0.15);voice(900,1400,0.2,0.04,0.1,2500);voice(140,90,0.3,0.07,0.25,700);},
  festmahl: () => {chime([523,659,784],0.1,0.14);C(6,0.06);},
  hero_fire: () => {whoosh(0.18,0.35,600,3000);osc(220,0.3,'sawtooth',0.07,880,0,1500,0.1);N(0.3,0.1,'lowpass',900,300,0,0.7,0.1,true);},
  hit_feuer: () => {boom(0.3,0.6);},
  hit_bolt: (p: number) => {osc(1400*p,0.08,'sine',0.06,500,0,null,0.002);N(0.01,0.07,'highpass',4000,null,0,0.7,0.001);ring(2300*p,0.03,0.08);osc(130,0.08,'sine',0.1,50,0,null,0.002);},
  hero_shock: () => {osc(90,0.7,'sine',0.45,28,0,null,0.003);boom(0.2,0.6);bell(880,0.07,0.5,0.05);},
  levelup: () => {sparkle(84,4,0.05,0.1);chime([523,659,784,1047],0.1,0.12);timp(0.2,0);},
  /* Bauen und Menü */
  build: () => {thud(0.3,130);clank(0.05,350,0.04);},
  upgrade: () => {chime([440,660,880],0.09,0.1);N(0.06,0.08,'highpass',3000,5000,0,0.7,0.002);sparkle(96,3,0.03,0.04,0.15);},
  sell: () => {bell(1568,0.1,0.25);bell(2093,0.1,0.35,0.07);ring(1760,0.05,0.2,0.14);},
  error: () => {osc(140,0.2,'sine',0.2,80,0,null,0.004);osc(200,0.15,'triangle',0.06,110,0,700,0.004);},
  click: () => {osc(700,0.05,'sine',0.05,450,0,null,0.001);N(0.008,0.03,'highpass',3500,null,0,0.7,0.001);},
  hover: () => {osc(1400,0.04,'sine',0.012,1800,0,null,0.005);},
  /* Wellen */
  wave_start: () => {horn(196,0.5,0.1);horn(294,0.7,0.1,0.32);timp(0.3);timp(0.3,0.32);},
  wave_end: () => {chime([392,523,659],0.12,0.12);timp(0.15);},
  win: () => {const n=[523,659,784,1047,784,1047];for(let i=0;i<n.length;i++){horn(n[i],i===5?0.7:0.2,0.08,i*0.18);ring(n[i]*2,0.04,0.4,i*0.18);}horn(262,1.2,0.06);timp(0.3);timp(0.3,0.9);sparkle(96,6,0.04,0.05,0.9);},
  lose: () => {horn(220,0.5,0.08,0,110);horn(165,0.8,0.08,0.3,80);horn(110,1.0,0.09,0.6,50);timp(0.35,0.6);osc(80,1.2,'sine',0.25,28,0.6,null,0.01);},
  leak: () => {bell(262,0.18,0.9);bell(524,0.07,0.7);osc(90,0.5,'sine',0.2,40,0,null,0.005);},
  boss_spawn: () => {horn(110,0.9,0.12);horn(147,0.9,0.07,0.1);timp(0.4);N(0.9,0.18,'lowpass',200,null,0,0.7,0.2,true);},
  /* Gegner, jeder mit eigenem Klang */
  die_bettler: (p: number) => {voice(620*p,300,0.22,0.07);ring(900*p,0.04,0.12);thud(0.08,120);},
  die_raeuber: (p: number) => {voice(400*p,150,0.15,0.08,0,1500);N(0.08,0.05,'highpass',3000,5000,0,0.7,0.002);thud(0.1,130);},
  die_haendler: (p: number) => {C(5,0.05);voice(200*p,110,0.2,0.06,0,600);},
  die_soldat: (p: number) => {clank(0.1,500*p);thud(0.14,140);},
  die_krieger: (p: number) => {voice(240*p,120,0.35,0.1,0,700);voice(246*p,124,0.35,0.08,0,700);thud(0.15,120,0.05);},
  die_ritter: (p: number) => {N(0.45,0.25,'lowpass',2500,200,0,0.7,0.01);clank(0.14,350*p);thud(0.3,100,0.03);},
  die_hauptmann: (p: number) => {voice(330*p,260,0.25,0.1,0,900);clank(0.06,500*p,0.03);thud(0.12,130);},
  die_rabe: (p: number) => {N(0.25,0.1,'bandpass',1200,700,0,4,0.01);voice(700*p,350,0.2,0.07,0,1500);},
  die_boss1: () => {voice(120,60,0.6,0.18,0,500);C(8,0.06);thud(0.3,110);},
  die_boss2: () => {osc(300,0.3,'triangle',0.1,500);voice(180,70,0.7,0.16,0.25,600);boom(0.15,0.5,0.25);},
  die_boss3: () => {voice(90,40,1.0,0.22,0,400);boom(0.3,0.9);bell(1200,0.07,0.5,0.1);},
  die_jaeger: (p: number) => {voice(900*p,320,0.3,0.08,0,2000);thud(0.1,140);},
  /* Zaunwacht foes (ZAU-34) */
  die_ratte: (p: number) => {voice(1500*p,900,0.12,0.05,0,3000);voice(1700*p,1100,0.08,0.04,0.09,3000);thud(0.05,160);},
  die_huhn: (p: number) => {voice(900*p,1300,0.06,0.06,0,2600);voice(1000*p,600,0.14,0.06,0.07,2400);N(0.12,0.05,'highpass',3000,null,0.04,0.7,0.01);},
  die_wilderer: (p: number) => {voice(360*p,140,0.22,0.08,0,1300);thud(0.1,130);},
  die_wolf: (p: number) => {voice(780*p,420,0.35,0.07,0,1600);voice(560*p,300,0.2,0.05,0.3,1400);thud(0.08,120);},
  die_schwein: (p: number) => {voice(160*p,90,0.18,0.1,0,700);voice(140*p,80,0.22,0.09,0.15,650);thud(0.12,110);},
  die_raubritter: (p: number) => {voice(260*p,110,0.3,0.08,0,900);clank(0.12,420*p);thud(0.25,100,0.03);},
  die_zehntgraf: (p: number) => {voice(300*p,150,0.25,0.08,0,1000);C(6,0.05);thud(0.1,130);},
  die_troll: (p: number) => {voice(90*p,45,0.6,0.16,0,450);thud(0.35,80,0.05);boom(0.12,0.4,0.1);},
  die_schwarzritter: () => {voice(110,45,0.9,0.18,0,500);clank(0.16,300);clank(0.1,220,0.12);boom(0.3,0.9,0.1);},
  /* monk's bottle bursts on the ground, the pikeman hacks with steel */
  hit_moench: (p: number) => {ring(2400*p,0.05,0.08);ring(3300*p,0.035,0.06,0.01);N(0.12,0.1,'highpass',3500,1800,0,0.7,0.002);osc(220*p,0.12,'sine',0.08,120,0,null,0.003);},
  hit_lands: (p: number) => {whoosh(0.08,0.12,800,3500);clank(0.09,520*p,0.05);thud(0.1,150,0.05);}
  };
  function play(name: SndName): void {
    if (muted || !AC) return;
    const now = Date.now(), gap = GAP[name] || 45;
    if (now - (lastT[name] || 0) < gap) return;
    lastT[name] = now;
    const f = SND[name];
    if (f) f(0.92 + Math.random() * 0.16);
  }
  return {
    unlock, play, tone, noise, coins, envGain,
    ctx: () => AC, master: () => master, noiseBuffer: () => nbuf,
    isMuted: () => muted, setMuted: (m) => { muted = m; },
    volume: () => vol,
    setVolume: (v) => { vol = clamp01(v); if (sfx) sfx.gain.value = vol; },
    masterVolume: () => mvol,
    setMasterVolume: (v) => { mvol = clamp01(v); if (master) master.gain.value = MASTER_GAIN * mvol; },
    onInit: (cb) => { initHooks.push(cb); if (AC) cb(); },
    names: () => Object.keys(SND),
    reverbIn: () => verb,
  };
}
