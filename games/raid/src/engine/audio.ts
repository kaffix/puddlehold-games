// Effects come from small rendered files (public/assets/sfx, made by tools/gensfx.py) where one
// exists, with a few variants and a little pitch jitter so repeats never sound alike. Everything
// else, and every sound until the files have loaded, is synthesised with Web Audio (like Siege).
// Graph: effects -> sfx bus, music -> music bus (+ a little reverb), both -> out -> speakers.
// `out` carries master volume and mute; the player's choices live in localStorage.

import { Music, type Theme } from "./music";

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let master: GainNode | null = null; // effects bus (every tone() and noise() ends here)
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let music: Music | null = null;
let wantedTheme: Theme | null = null;
let wantedLevel = 0;
const last = new Map<string, number>();

export interface AudioPrefs {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  /** Music switch from the other Puddlehold games; Raid only has the slider, so false mutes it. */
  musicOn?: boolean;
}
// Shared with every Puddlehold game (HerpDerp v6); the old raid.audio key is read once.
const PREFS_KEY = "ph.audio";
const LEGACY_KEY = "raid.audio";
const prefs: AudioPrefs = { master: 0.7, music: 0.6, sfx: 0.8, muted: false };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) ?? localStorage.getItem(LEGACY_KEY) ?? "{}"));
} catch {
  /* no storage: defaults */
}
const listeners = new Set<() => void>();

export function initAudio() {
  if (ctx) {
    // iOS reports "interrupted" (not in the TS type) after a call or Siri until resumed.
    const st = ctx.state as string;
    if (st === "suspended" || st === "interrupted") void ctx.resume();
    return;
  }
  try {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.connect(ctx.destination);
    master = ctx.createGain();
    // Many hits at once must never clip: a soft limiter sits on the effects bus.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    master.connect(limiter).connect(out);
    musicBus = ctx.createGain();
    musicBus.connect(out);
    const verb = ctx.createConvolver();
    verb.buffer = hall(ctx);
    const send = ctx.createGain();
    send.gain.value = 0.35;
    musicBus.connect(send).connect(verb).connect(out);
    applyPrefs();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    void loadSamples(ctx);
    music = new Music(ctx, musicBus, noiseBuf);
    music.setLevel(wantedLevel);
    if (wantedTheme) music.play(wantedTheme);
    syncAmbience();
    // The tab in the background: let the music rest instead of stuttering.
    document.addEventListener("visibilitychange", () => applyPrefs());
  } catch {
    ctx = null;
  }
}

/** Rendered effects: name -> variants. Loaded once in the background after the first click. */
const samples = new Map<string, AudioBuffer[]>();
const SFX_BASE = `${import.meta.env.BASE_URL}assets/sfx/`;

async function loadSamples(c: AudioContext) {
  try {
    const list = (await (await fetch(`${SFX_BASE}sfx.json`)).json()) as Record<string, number>;
    await Promise.all(
      Object.entries(list).map(async ([name, n]) => {
        const bufs: AudioBuffer[] = [];
        for (let i = 1; i <= n; i++) {
          const data = await (await fetch(`${SFX_BASE}${name}_${i}.mp3`)).arrayBuffer();
          bufs.push(await c.decodeAudioData(data));
        }
        samples.set(name, bufs);
      }),
    );
  } catch {
    /* offline or blocked: the synthesised sounds stay */
  }
}

/** Synth sounds that now map onto a rendered file. */
const SAMPLE_ALIAS: Record<string, string> = {
  hit: "hit_blade",
  enemy_hit: "hit_blade",
  catapult: "boom",
  push: "crate",
  plate: "lever",
};
/** Loudness of each file relative to the synth it replaces. */
const SAMPLE_GAIN: Record<string, number> = { poison_tick: 0.5, burn_tick: 0.5, swing: 0.7, thrust: 0.7, dodge: 0.6, coin: 0.6, bow_full: 0.5, crit: 0.8, levelup: 0.7 };

/**
 * Lift for synth voices that sat far under the rendered files (revision 11.11.2026, "Klang"):
 * measured with tools/sfx-loudness.cjs (loudest 400 ms, K-weighted), every voice below
 * -30 LUFS-ish is raised to about -30 (clicks to -40), never past -6 dBFS peak. The rendered
 * files sit at -15 to -25; before this, enemy calls and pick-ups were 20 to 30 dB under them.
 */
const SYNTH_GAIN: Record<string, number> = { bite: 19.7, blink: 3.5, boss_hurt: 3.6, boss_windup: 2.7, buff: 3.5, cast: 3.5, charge: 3.8, checkpoint: 1.3, click: 7.1, coins_throw: 3.5, eat: 8.9, fire: 12.3, gem: 2.0, glass: 2.6, heal: 1.6, hex: 3.5, melt: 13.0, pickup: 8.9, save: 7.2, spikes: 6.5, stealth: 3.5, summon: 3.5, throw: 10.7, thunder: 3.3, trap: 6.5, trap_set: 6.5, v_goose: 3.1, v_goose_die: 3.2, v_knight: 4.6, v_knight_die: 4.6, v_man: 6.3, v_man_die: 3.5, v_monk: 7.2, v_monk_die: 1.9, v_rat: 4.7, v_rat_die: 4.8, v_serf: 6.9, v_serf_die: 6.9, v_troll: 1.2, v_troll_die: 1.1, v_wolf: 3.0, v_wolf_die: 3.5, zap: 5.5 };

function playSample(name: string, vol: number): boolean {
  const key = samples.has(name) ? name : SAMPLE_ALIAS[name];
  const bufs = key ? samples.get(key) : undefined;
  if (!ctx || !master || !bufs?.length) return false;
  const src = ctx.createBufferSource();
  src.buffer = bufs[Math.floor(Math.random() * bufs.length)];
  src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.08;
  const g = ctx.createGain();
  g.gain.value = vol * (SAMPLE_GAIN[key!] ?? 1);
  src.connect(g).connect(bus ?? master);
  src.start();
  return true;
}

/** A short stone-hall reverb tail, made from decaying noise. */
function hall(c: AudioContext): AudioBuffer {
  const len = Math.floor(c.sampleRate * 1.6);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5 * (1 - i / len) ** 3;
  }
  return buf;
}

function applyPrefs() {
  if (!ctx || !out || !master || !musicBus) return;
  const t = ctx.currentTime;
  const hidden = document.visibilityState === "hidden";
  out.gain.setTargetAtTime(prefs.muted ? 0 : prefs.master, t, 0.03);
  master.gain.setTargetAtTime(prefs.sfx, t, 0.03);
  // Music carries the mix between fights: 1.3 brings the whole game to the common Puddlehold
  // level (mean about -28 dBFS like Siege, revision 11.11.2026; it was -32.5 with 0.55). Its peaks
  // stay below the effects' (-8 against -6 dBFS), so the fight still cuts through.
  musicBus.gain.setTargetAtTime(hidden || prefs.musicOn === false ? 0 : prefs.music * 1.3, t, hidden ? 0.1 : 0.4);
}

export function getAudioPrefs(): AudioPrefs {
  return { ...prefs };
}
export function setAudioPref<K extends keyof AudioPrefs>(k: K, v: AudioPrefs[K]) {
  prefs[k] = v;
  if (k === "music") prefs.musicOn = true; // moving the slider switches music back on
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
  applyPrefs();
  for (const f of listeners) f();
}
/** Called whenever a setting changes (e.g. M toggles mute while the sliders are open). */
export function onAudioPrefs(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
export function setVolume(v: number) {
  setAudioPref("master", v);
}
export function toggleMute() {
  setAudioPref("muted", !prefs.muted);
  return prefs.muted;
}
export function isMuted() {
  return prefs.muted;
}

/** Background music by theme (see music.ts); null fades it out. Changes crossfade. */
export function setMusic(theme: Theme | null) {
  wantedTheme = theme;
  music?.play(theme);
}
/** 0 calm, 1 a fight is on nearby. Only the exploration theme listens. */
export function setMusicLevel(level: number) {
  wantedLevel = level;
  music?.setLevel(level);
}

function tone(type: OscillatorType, f0: number, f1: number, dur: number, gain = 0.3, delay = 0) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(bus ?? master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, freq: number, gain = 0.3, q = 1, delay = 0, type: BiquadFilterType = "bandpass") {
  if (!ctx || !master || !noiseBuf) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(bus ?? master);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}

/** Stereo input for the sound being built (play with a pan); null means straight to the effects bus. */
let bus: AudioNode | null = null;

/**
 * Plays an effect. `pan` (-1 left .. 1 right) places it in the stereo field, so a creep to the
 * right of the hero is heard from the right (HerpDerp v6, as in Siege).
 */
export function play(name: string, vol = 1, pan = 0) {
  if (!ctx) return;
  const now = performance.now();
  // Avoid stacking the same sound; voices of a whole group waking up merge into one.
  if ((last.get(name) ?? 0) > now - (name.startsWith("v_") ? 250 : 45)) return;
  last.set(name, now);
  if (pan && master && typeof ctx.createStereoPanner === "function") {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(master);
    bus = p;
  }
  try {
    if (!playSample(name, vol)) voice(name, vol * (SYNTH_GAIN[name] ?? 1));
  } finally {
    bus = null;
  }
}

function voice(name: string, vol: number) {
  const v = vol;
  switch (name) {
    case "swing":
      noise(0.12, 1800, 0.18 * v, 0.8);
      break;
    case "swing_heavy":
      noise(0.2, 900, 0.25 * v, 0.7);
      tone("sine", 160, 60, 0.15, 0.15 * v);
      break;
    case "hit":
    case "hit_blade":
    case "hit_blunt":
    case "hit_pierce":
    case "enemy_hit":
      noise(0.08, 600, 0.3 * v, 1.2);
      tone("square", 180, 90, 0.06, 0.08 * v);
      break;
    case "hurt":
      tone("sawtooth", 220, 110, 0.18, 0.18 * v);
      noise(0.1, 500, 0.2 * v);
      break;
    case "bow":
      tone("triangle", 900, 300, 0.12, 0.12 * v);
      noise(0.06, 3000, 0.08 * v);
      break;
    case "dodge":
      noise(0.18, 1200, 0.15 * v, 0.5, 0, "highpass");
      break;
    // Weapon movesets: thrust, fully drawn bow, crossbow bolt.
    case "thrust":
      noise(0.09, 2600, 0.2 * v, 1.4);
      tone("triangle", 420, 180, 0.08, 0.08 * v);
      break;
    case "bow_full":
      tone("sine", 1200, 1600, 0.08, 0.08 * v);
      break;
    case "bow_full_shot":
      tone("triangle", 1100, 260, 0.16, 0.16 * v);
      noise(0.1, 3400, 0.12 * v);
      break;
    case "crossbow":
      tone("square", 240, 70, 0.12, 0.12 * v);
      noise(0.12, 1400, 0.22 * v, 0.9);
      break;
    case "potion":
    case "heal":
      tone("sine", 500, 900, 0.25, 0.15 * v);
      tone("sine", 750, 1300, 0.25, 0.1 * v, 0.08);
      break;
    case "coin":
      tone("square", 1400, 1400, 0.05, 0.06 * v);
      tone("square", 2100, 2100, 0.08, 0.05 * v, 0.05);
      break;
    case "gem":
    case "loot":
      tone("triangle", 880, 880, 0.08, 0.12 * v);
      tone("triangle", 1320, 1320, 0.12, 0.1 * v, 0.08);
      tone("triangle", 1760, 1760, 0.18, 0.08 * v, 0.16);
      break;
    case "pickup":
    case "eat":
      tone("triangle", 600, 900, 0.1, 0.1 * v);
      break;
    case "anvil":
      // Smith: two hammer strikes on the anvil, a ringing tone, then sparks.
      for (const d of [0, 0.16]) {
        noise(0.05, 3200, 0.3 * v, 3, d);
        tone("square", 1250, 1180, 0.09, 0.07 * v, d);
      }
      tone("sine", 2350, 2330, 0.6, 0.06 * v, 0.17);
      [1568, 1976, 2637].forEach((f, i) => tone("triangle", f, f, 0.12, 0.06 * v, 0.34 + i * 0.05));
      break;
    case "chest":
      // Lock click, creaking hinge, lid thud, then a sparkle of coins.
      noise(0.05, 2400, 0.25 * v, 4);
      tone("sawtooth", 180, 420, 0.32, 0.07 * v, 0.04);
      tone("sawtooth", 230, 520, 0.28, 0.04 * v, 0.06);
      noise(0.18, 160, 0.45 * v, 0.7, 0.36);
      tone("triangle", 90, 60, 0.16, 0.2 * v, 0.36);
      [988, 1319, 1568, 1976].forEach((f, i) => tone("triangle", f, f * 1.01, 0.22, 0.11 * v, 0.46 + i * 0.06));
      break;
    case "crate":
    case "thud":
    case "rubble":
      noise(0.2, 300, 0.35 * v, 0.6);
      break;
    case "lever":
    case "gate":
    case "push":
    case "plate":
      tone("square", 120, 80, 0.15, 0.1 * v);
      noise(0.15, 800, 0.12 * v, 2);
      break;
    case "bell":
      // Temple bell: a low strike with long ringing partials.
      [392, 784, 1176].forEach((f, i) => tone("sine", f, f * 0.995, 1.4 - i * 0.3, (0.16 - i * 0.04) * v));
      break;
    case "thunder":
      noise(0.9, 140, 0.4 * v, 0.6, 0, "lowpass");
      noise(0.15, 2400, 0.25 * v, 0.8);
      break;
    case "checkpoint":
      [523, 659, 784, 1046].forEach((f, i) => tone("triangle", f, f, 0.18, 0.12 * v, i * 0.09));
      break;
    case "boom":
    case "slam":
      noise(0.35, 200, 0.4 * v, 0.5, 0, "lowpass");
      tone("sine", 90, 40, 0.3, 0.25 * v);
      break;
    case "cast":
    case "hex":
    case "buff":
    case "summon":
    case "stealth":
    case "blink":
      tone("sine", 300, 1200, 0.25, 0.1 * v);
      noise(0.2, 2500, 0.06 * v, 3);
      break;
    case "zap":
      tone("sawtooth", 1600, 200, 0.15, 0.1 * v);
      noise(0.12, 4000, 0.1 * v);
      break;
    case "spin":
    case "charge":
      noise(0.4, 700, 0.2 * v, 0.4);
      break;
    case "trap":
    case "trap_set":
    case "spikes":
      tone("square", 1000, 200, 0.08, 0.1 * v);
      break;
    case "fire":
    case "melt":
      noise(0.4, 400, 0.15 * v, 0.3, 0, "lowpass");
      break;
    case "enemy_dead":
      tone("triangle", 300, 80, 0.25, 0.12 * v);
      break;
    case "boss_dead":
      // Dying groan, then the victory sting.
      tone("sawtooth", 160, 50, 1.0, 0.14 * v);
      tone("sawtooth", 166, 48, 1.0, 0.1 * v);
      [392, 523, 659, 784].forEach((f, i) => tone("square", f, f, 0.25, 0.1 * v, 0.7 + i * 0.12));
      noise(0.8, 150, 0.3 * v, 0.5, 0, "lowpass");
      break;
    case "hero_dead":
      [440, 330, 220].forEach((f, i) => tone("triangle", f, f * 0.9, 0.3, 0.15 * v, i * 0.2));
      break;
    case "levelup":
      [523, 659, 784, 1046, 1318].forEach((f, i) => tone("square", f, f, 0.15, 0.08 * v, i * 0.07));
      break;
    // ---- bosses ----
    case "boss_roar":
      // Deep, rough shout: two detuned saws through a growl of low noise.
      tone("sawtooth", 150, 95, 0.7, 0.16 * v);
      tone("sawtooth", 157, 92, 0.7, 0.12 * v);
      tone("square", 75, 50, 0.6, 0.08 * v);
      noise(0.6, 380, 0.22 * v, 0.8, 0, "lowpass");
      break;
    case "boss_hurt":
      tone("sawtooth", 210, 120, 0.2, 0.15 * v);
      tone("sawtooth", 105, 70, 0.2, 0.1 * v);
      noise(0.12, 500, 0.18 * v, 1);
      break;
    case "boss_step":
      noise(0.1, 140, 0.3 * v, 0.8, 0, "lowpass");
      tone("sine", 75, 45, 0.1, 0.16 * v);
      break;
    case "boss_windup":
      // Rising rumble so a big blow can be heard coming.
      tone("sawtooth", 70, 170, 0.6, 0.08 * v);
      noise(0.6, 250, 0.12 * v, 0.6, 0, "lowpass");
      break;
    case "coins_throw":
      noise(0.1, 1600, 0.12 * v, 0.8);
      [2300, 3100, 2700, 3500, 2500].forEach((f, i) => tone("square", f, f * 0.98, 0.04, 0.035 * v, 0.02 + i * 0.035 + Math.random() * 0.01));
      break;
    case "nova":
      tone("sine", 900, 120, 0.5, 0.14 * v);
      noise(0.5, 1800, 0.18 * v, 0.5);
      tone("sine", 60, 35, 0.5, 0.25 * v);
      break;
    // ---- creeps ----
    case "throw":
      noise(0.16, 900, 0.15 * v, 0.6);
      break;
    case "catapult":
      tone("sawtooth", 140, 90, 0.25, 0.06 * v);
      noise(0.08, 2000, 0.15 * v, 3, 0.2);
      noise(0.2, 180, 0.35 * v, 0.6, 0.22, "lowpass");
      break;
    case "glass":
      [2600, 3400, 4100].forEach((f, i) => tone("triangle", f, f * 0.9, 0.1, 0.06 * v, i * 0.03));
      noise(0.15, 5000, 0.18 * v, 1);
      noise(0.25, 600, 0.12 * v, 0.6, 0.05);
      break;
    case "block":
      tone("square", 1250, 1180, 0.09, 0.07 * v);
      tone("triangle", 1880, 1800, 0.14, 0.06 * v);
      noise(0.05, 3000, 0.15 * v, 2);
      break;
    case "bite":
      noise(0.06, 1400, 0.2 * v, 1.5);
      break;
    case "v_serf":
    case "v_serf_die":
      tone("sawtooth", 240, name.endsWith("_die") ? 120 : 300, 0.16, 0.1 * v);
      noise(0.1, 900, 0.07 * v, 1);
      break;
    case "v_man":
    case "v_man_die":
      tone("sawtooth", 170, name.endsWith("_die") ? 85 : 130, name.endsWith("_die") ? 0.3 : 0.15, 0.12 * v);
      noise(0.1, 600, 0.08 * v, 1);
      break;
    case "v_knight":
    case "v_knight_die":
      tone("sawtooth", 140, name.endsWith("_die") ? 70 : 110, 0.2, 0.1 * v);
      tone("square", 1100, 1050, 0.06, 0.04 * v, 0.03);
      noise(0.12, 2600, 0.1 * v, 2, 0.02);
      break;
    case "v_rat":
    case "v_rat_die":
      tone("sine", 2400, name.endsWith("_die") ? 1600 : 3200, 0.06, 0.06 * v);
      tone("sine", 2600, name.endsWith("_die") ? 1400 : 3400, 0.07, 0.05 * v, 0.08);
      break;
    case "v_wolf":
      // Snarl.
      tone("sawtooth", 115, 95, 0.4, 0.1 * v);
      noise(0.4, 320, 0.2 * v, 0.7, 0, "lowpass");
      break;
    case "v_croc":
    case "v_croc_hurt":
      // Hiss over a low throaty growl.
      noise(name === "v_croc" ? 0.6 : 0.25, 4000, 0.16 * v, 0.6, 0, "bandpass");
      tone("sawtooth", 60, 52, name === "v_croc" ? 0.6 : 0.25, 0.06 * v);
      break;
    case "v_croc_die":
      noise(0.3, 4000, 0.12 * v, 0.6, 0, "bandpass");
      [0.3, 0.4, 0.5, 0.6].forEach((d, i) => tone("sine", 220 + i * 40, 500, 0.06, 0.06 * v, d));
      break;
    case "poison_tick":
      [0, 0.08, 0.16].forEach((d, i) => tone("sine", 300 + i * 60, 520, 0.06, 0.04 * v, d));
      break;
    case "burn_tick":
      noise(0.15, 3000, 0.08 * v, 0.7, 0, "bandpass");
      break;
    case "croc_step":
      noise(0.08, 900, 0.18 * v, 1, 0, "bandpass");
      break;
    case "v_wolf_die":
      tone("triangle", 900, 500, 0.3, 0.1 * v);
      break;
    case "v_goose":
    case "v_goose_die":
      // Honk honk.
      [0, 0.15].forEach((d) => {
        tone("square", 520, name.endsWith("_die") ? 300 : 440, 0.11, 0.06 * v, d);
        tone("sawtooth", 780, 650, 0.11, 0.03 * v, d);
      });
      break;
    case "v_troll":
    case "v_troll_die":
      tone("sawtooth", 80, name.endsWith("_die") ? 35 : 55, 0.7, 0.16 * v);
      tone("sawtooth", 84, 52, 0.7, 0.1 * v);
      noise(0.6, 220, 0.25 * v, 0.7, 0, "lowpass");
      break;
    case "v_monk":
    case "v_monk_die":
      // Hic!
      tone("sine", 280, 720, 0.07, 0.14 * v);
      noise(0.04, 1500, 0.06 * v, 2);
      if (name.endsWith("_die")) tone("triangle", 400, 150, 0.4, 0.1 * v, 0.1);
      break;
    case "click":
      tone("square", 800, 800, 0.03, 0.05 * v);
      break;
    case "save":
      tone("sine", 660, 660, 0.06, 0.04 * v);
      break;
  }
}

// ---------- ambience: sounds of the place (wind, birds, bells, smiths, cicadas, drips) ----------
// A quiet bed of filtered noise per map look plus small events now and then, synthesised like
// the other effects and played on the effects bus under the fight.

type AmbKey = "camp" | "meadow" | "forest" | "castle" | "dungeon" | "desert" | "palace" | "tomb" | "japan" | "jcastle" | "volcano";
interface AmbDef {
  /** Noise bed: filter type, frequency, loudness, gust depth. */
  bed: [BiquadFilterType, number, number, number];
  /** Event name -> chance per tick (0.4 s). */
  ev: Partial<Record<AmbEvent, number>>;
}
type AmbEvent = "bird" | "cuckoo" | "bell" | "smith" | "drip" | "camelbell" | "cicada" | "templebell" | "bamboo" | "crackle" | "crow";

const AMB: Record<AmbKey, AmbDef> = {
  camp: { bed: ["lowpass", 380, 0.025, 0.4], ev: { crackle: 0.35, bird: 0.03, smith: 0.02 } },
  meadow: { bed: ["lowpass", 520, 0.03, 0.6], ev: { bird: 0.07, cuckoo: 0.008, bell: 0.003 } },
  forest: { bed: ["bandpass", 1500, 0.02, 0.3], ev: { bird: 0.09, cuckoo: 0.012, crow: 0.01 } },
  castle: { bed: ["lowpass", 450, 0.03, 0.5], ev: { smith: 0.035, bell: 0.008, crow: 0.015 } },
  dungeon: { bed: ["lowpass", 200, 0.035, 0.2], ev: { drip: 0.07 } },
  desert: { bed: ["lowpass", 700, 0.045, 0.8], ev: { camelbell: 0.025 } },
  palace: { bed: ["bandpass", 2200, 0.018, 0.15], ev: { bird: 0.04, camelbell: 0.008 } },
  tomb: { bed: ["lowpass", 260, 0.04, 0.5], ev: { drip: 0.05 } },
  japan: { bed: ["lowpass", 500, 0.025, 0.5], ev: { cicada: 0.02, bird: 0.04, templebell: 0.004, bamboo: 0.012 } },
  jcastle: { bed: ["lowpass", 480, 0.03, 0.6], ev: { templebell: 0.006, crow: 0.015, cicada: 0.01 } },
  volcano: { bed: ["lowpass", 160, 0.05, 0.4], ev: { drip: 0.03, crackle: 0.1 } },
};

let ambWanted: AmbKey | null = null;
let ambOn: AmbKey | null = null;
let ambBed: { src: AudioBufferSourceNode; lfo: OscillatorNode; gain: GainNode } | null = null;
let ambTimer: ReturnType<typeof setInterval> | null = null;

/** Sound of the place for a map look ("camp" by the fire); null fades it out. */
export function setAmbience(theme: string | null) {
  ambWanted = theme && theme in AMB ? (theme as AmbKey) : null;
  syncAmbience();
}

function syncAmbience() {
  if (!ctx || !master || !noiseBuf || ambWanted === ambOn) return;
  if (ambBed) {
    const old = ambBed;
    old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    setTimeout(() => { old.src.stop(); old.lfo.stop(); }, 3000);
    ambBed = null;
  }
  ambOn = ambWanted;
  if (!ambOn) return;
  const [type, freq, vol, gust] = AMB[ambOn].bed;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = type === "bandpass" ? 0.7 : 0.5;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(vol, ctx.currentTime, 1.2);
  // Slow gusts: an LFO swells the bed by `gust` of its level.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07 + Math.random() * 0.05;
  const depth = ctx.createGain();
  depth.gain.value = vol * gust;
  lfo.connect(depth).connect(gain.gain);
  src.connect(f).connect(gain).connect(master);
  src.start();
  lfo.start();
  ambBed = { src, lfo, gain };
  ambTimer ??= setInterval(ambTick, 400);
}

function ambTick() {
  if (!ctx || !ambOn || document.hidden) return;
  for (const [name, chance] of Object.entries(AMB[ambOn].ev) as [AmbEvent, number][]) {
    if (Math.random() < chance) ambEvent(name, (Math.random() * 2 - 1) * 0.8);
  }
}

function ambEvent(name: AmbEvent, pan: number) {
  if (!ctx || !master) return;
  if (typeof ctx.createStereoPanner === "function") {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(master);
    bus = p;
  }
  try {
    const r = Math.random;
    switch (name) {
      case "bird": {
        const base = 2400 + r() * 1600;
        const n = 2 + Math.floor(r() * 4);
        for (let i = 0; i < n; i++) tone("sine", base * (1 + r() * 0.2), base * (1.3 + r() * 0.3), 0.06 + r() * 0.05, 0.035, i * (0.09 + r() * 0.05));
        break;
      }
      case "cuckoo":
        tone("sine", 660, 650, 0.22, 0.04);
        tone("sine", 525, 520, 0.32, 0.04, 0.3);
        break;
      case "crow":
        for (let i = 0; i < 2 + Math.floor(r() * 2); i++) noise(0.18, 900 + r() * 300, 0.05, 3, i * 0.32);
        break;
      case "bell":
        // A distant church bell: a few inharmonic partials with a long fade.
        for (const [m, g] of [[1, 0.05], [2.0, 0.025], [2.4, 0.02], [3.0, 0.012]] as const) tone("sine", 196 * m, 196 * m * 0.995, 3.2, g);
        break;
      case "smith":
        for (let i = 0; i < 2 + Math.floor(r() * 3); i++) {
          tone("triangle", 1900 + r() * 200, 1700, 0.12, 0.04, i * 0.45);
          noise(0.05, 4200, 0.03, 2, i * 0.45);
        }
        break;
      case "drip":
        tone("sine", 1400 + r() * 600, 500, 0.09, 0.05);
        break;
      case "camelbell":
        for (let i = 0; i < 2 + Math.floor(r() * 3); i++) {
          tone("sine", 1250, 1240, 0.7, 0.025, i * 0.5);
          tone("sine", 1875, 1860, 0.5, 0.012, i * 0.5);
        }
        break;
      case "cicada":
        cicada(2.5 + r() * 2.5);
        break;
      case "templebell":
        for (const [m, g] of [[1, 0.06], [2.76, 0.02], [5.4, 0.008]] as const) tone("sine", 110 * m, 110 * m * 0.997, 5.5, g);
        break;
      case "bamboo":
        // Shishi-odoshi: the bamboo pipe knocks on the stone.
        tone("triangle", 720, 380, 0.08, 0.06);
        noise(0.04, 1500, 0.03, 4);
        break;
      case "crackle":
        noise(0.03, 2500 + r() * 2500, 0.03 + r() * 0.03, 1.5);
        break;
    }
  } finally {
    bus = null;
  }
}

/** A cicada chorus: high noise pulsed fast, swelling and fading. */
function cicada(dur: number) {
  if (!ctx || !noiseBuf) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 5200;
  f.Q.value = 4;
  const am = ctx.createGain();
  am.gain.value = 0.5;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 38 + Math.random() * 12;
  const depth = ctx.createGain();
  depth.gain.value = 0.5;
  lfo.connect(depth).connect(am.gain);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(0.03, t + dur * 0.3);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(am).connect(env).connect(bus ?? master!);
  s.start(t);
  lfo.start(t);
  s.stop(t + dur + 0.05);
  lfo.stop(t + dur + 0.05);
}
