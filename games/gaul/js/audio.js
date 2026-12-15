// Sound for Gaul-Klau: the shared Puddlehold folk tunes (vendor/puddlehold-music), small synth
// effects (no audio files) and weather ambience (rain, thunder, crickets at night).
// Settings are the shared `ph.audio` {muted, musicOn, master, music, sfx}; a limiter before the
// output catches peaks (HERPDERP-V6.md, Ton und Einstellungen).
import { Tunes } from '../vendor/puddlehold-music/tunes.js';

const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...p })); } catch { /* blocked */ } };
const P0 = prefs();
export const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
// the common Puddlehold loudness, as in Survivor's phone games
const LOUD = 3.5;
let ac = null, out = null, sfxBus = null, musicBus = null, ambBus = null, tunes = null, rainGain = null, noiseBuf = null;
let wantMusic = false;

function applyAudio() {
  if (!ac) return;
  const on = snd.muted ? 0 : snd.master;
  sfxBus.gain.value = on * snd.sfx * LOUD;
  ambBus.gain.value = on * snd.sfx * LOUD;
  musicBus.gain.value = on * snd.music * 0.5 * LOUD;
  if (wantMusic && snd.musicOn && !snd.muted && !document.hidden) tunes.start(); else tunes.stop();
}

// call from a user gesture: creates or wakes the audio context (iOS: 'interrupted' after a call)
export function unlock() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createDynamicsCompressor();
      out.threshold.value = -6; out.knee.value = 0; out.ratio.value = 12; out.attack.value = 0.003; out.release.value = 0.25;
      out.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.connect(out);
      ambBus = ac.createGain(); ambBus.connect(out);
      musicBus = ac.createGain(); musicBus.connect(out);
      tunes = new Tunes(ac, musicBus, { flavor: 'kingdom', mood: 'menu', timer: true });
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { ac = null; return; }
  }
  if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume();
  applyAudio();
}
export function setSnd(patch) { Object.assign(snd, patch); savePrefs(patch); applyAudio(); }
export function music(on) { wantMusic = on; applyAudio(); }
export function mood(m) { if (tunes && tunes.want !== m) tunes.setMood(m); }
export function jingle(name) { if (ac && !snd.muted) tunes.jingle(name); }
document.addEventListener('visibilitychange', applyAudio);

// ---------- synth pieces ----------
function tone(f0, f1, dur, type = 'square', vol = 0.06, delay = 0, bus = sfxBus) {
  if (!ac) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, type = 'bandpass', f = 1200, q = 1, delay = 0, f1 = f, bus = sfxBus) {
  if (!ac) return;
  const t = ac.currentTime + delay, s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; s.loop = true;
  fl.type = type; fl.frequency.setValueAtTime(f, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur); fl.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl).connect(g).connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
// a horse whinny: a bright wobbling glide up and down
function whinny(vol = 0.05) {
  if (!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain(), fl = ac.createBiquadFilter();
  o.type = 'sawtooth'; fl.type = 'bandpass'; fl.frequency.value = 1400; fl.Q.value = 1.2;
  o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(1150, t + 0.18); o.frequency.linearRampToValueAtTime(820, t + 0.55); o.frequency.linearRampToValueAtTime(520, t + 0.8);
  lfo.frequency.value = 24; lg.gain.value = 45; lfo.connect(lg).connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.04); g.gain.setValueAtTime(vol, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
  o.connect(fl).connect(g).connect(sfxBus); o.start(t); lfo.start(t); o.stop(t + 0.9); lfo.stop(t + 0.9);
}

const SFX = {
  clop: (v = 1) => { noise(0.05, 0.05 * v, 'bandpass', 900 + Math.random() * 500, 3); tone(190, 120, 0.06, 'sine', 0.06 * v); },
  steal: () => { whinny(0.05); tone(523, 784, 0.08, 'square', 0.035, 0.05); },
  mount: () => noise(0.12, 0.05, 'lowpass', 900, 0.7),
  dismount: () => { tone(160, 90, 0.1, 'triangle', 0.08); noise(0.08, 0.04, 'lowpass', 700); },
  fire_bow: () => { noise(0.16, 0.07, 'bandpass', 2500, 2, 0, 5000); tone(220, 140, 0.05, 'triangle', 0.05); },
  fire_crossbow: () => { tone(320, 140, 0.05, 'square', 0.05); noise(0.12, 0.07, 'bandpass', 3000, 2, 0, 6000); },
  fire_sling: () => noise(0.18, 0.06, 'bandpass', 900, 2, 0, 2600),
  fire_eggs: () => noise(0.14, 0.05, 'bandpass', 700, 1.5, 0, 1800),
  shove: () => { noise(0.1, 0.06, 'bandpass', 600, 1.2, 0, 300); tone(140, 80, 0.1, 'sine', 0.08); },
  knock: () => { tone(180, 60, 0.18, 'sine', 0.11); noise(0.12, 0.06, 'lowpass', 500); tone(520, 380, 0.09, 'triangle', 0.03, 0.04); },
  hurt: () => { tone(220, 110, 0.18, 'sawtooth', 0.05); noise(0.1, 0.05, 'lowpass', 600); },
  bump: () => tone(130, 80, 0.08, 'triangle', 0.06),
  jump: () => tone(300, 620, 0.12, 'triangle', 0.05),
  fall: () => { tone(500, 160, 0.25, 'triangle', 0.05); tone(120, 60, 0.12, 'sine', 0.09, 0.22); },
  pickup: () => { tone(660, 660, 0.06, 'square', 0.04); tone(990, 990, 0.1, 'square', 0.04, 0.06); },
  gold: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.14, 'square', 0.04, i * 0.07)),
  sold: () => { for (let i = 0; i < 7; i++) tone(2000 + Math.random() * 1400, 2600, 0.08, 'square', 0.025, i * 0.04); tone(988, 988, 0.05, 'square', 0.04, 0.3); tone(1319, 1319, 0.2, 'square', 0.04, 0.35); },
  painted: () => { noise(0.35, 0.04, 'bandpass', 1800, 1, 0, 3500); tone(660, 880, 0.15, 'triangle', 0.04, 0.3); },
  poor: () => { tone(196, 196, 0.12, 'square', 0.04); tone(147, 147, 0.2, 'square', 0.04, 0.13); },
  refuse: () => { tone(196, 196, 0.12, 'square', 0.04); tone(147, 147, 0.2, 'square', 0.04, 0.13); },
  // the watch's horn: two blasts, higher the more forks are up
  wanted: (level) => { const f = 220 * 2 ** ((level - 1) * 2 / 12); tone(f, f, 0.22, 'sawtooth', 0.045); tone(f * 1.5, f * 1.5, 0.32, 'sawtooth', 0.045, 0.25); },
  lost: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.12, 'triangle', 0.05, i * 0.08)),
  whistle: () => { tone(1800, 2400, 0.12, 'sine', 0.05); tone(2400, 1700, 0.25, 'sine', 0.05, 0.14); },
  pulled: () => { whinny(0.04); tone(300, 90, 0.3, 'sawtooth', 0.05); },
  // the donkey's hee-haw: a reedy high glide, then a low one, twice
  balk: () => [0, 0.55].forEach((d) => { tone(620, 880, 0.22, 'sawtooth', 0.035, d); tone(300, 210, 0.3, 'sawtooth', 0.04, d + 0.24); }),
  mail: () => { noise(0.2, 0.04, 'bandpass', 2200, 1, 0, 1200); for (let i = 0; i < 5; i++) tone(2200 + Math.random() * 1200, 2600, 0.07, 'square', 0.02, 0.15 + i * 0.05); },
  // the crier's hand bell, a ballad singer's lute strum, the coach horn of a side job, a master's jingle
  bell: () => [0, 0.32].forEach((d) => { tone(1568, 1568, 0.5, 'sine', 0.03, d); tone(2349, 2349, 0.35, 'sine', 0.015, d); }),
  strum: () => [392, 494, 587, 784].forEach((f, i) => tone(f, f * 0.995, 0.6, 'triangle', 0.02, i * 0.035)),
  side: () => { tone(523, 523, 0.14, 'square', 0.035); tone(784, 784, 0.3, 'square', 0.035, 0.16); },
  riot: () => { for (let i = 0; i < 6; i++) tone(180 + Math.random() * 160, 120 + Math.random() * 80, 0.25, 'sawtooth', 0.025, i * 0.12); noise(0.9, 0.05, 'bandpass', 800, 0.8); },
  perk: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 'square', 0.04, i * 0.09)),
  paddle: (v = 1) => noise(0.22, 0.04 * v, 'bandpass', 700, 1.5, 0, 350),
  climb: () => tone(330, 495, 0.08, 'triangle', 0.04),
  thunder: (v = 1) => { noise(2.6, 0.22 * v, 'lowpass', 260, 0.7, 0.15 + Math.random() * 0.6, 90, ambBus); noise(0.3, 0.12 * v, 'lowpass', 1500, 0.7, 0.05, 300, ambBus); },
  chirp: () => { const f = 4000 + Math.random() * 600; for (let i = 0; i < 3; i++) tone(f, f, 0.03, 'sine', 0.012, i * 0.06, ambBus); },
};
export function sfx(name, ...a) { if (ac && !snd.muted && SFX[name]) SFX[name](...a); }

// game events from sim.js -> sounds; each event sounds once
export function onEvents(events) {
  for (const e of events) {
    if (e.heard) continue;
    e.heard = true;
    switch (e.type) {
      case 'fire': sfx(SFX['fire_' + e.kind] ? 'fire_' + e.kind : 'fire_sling'); break;
      case 'wanted': if (e.why === 'cool' && e.level === 0) sfx('lost'); else if (e.why !== 'cool') sfx('wanted', e.level); break;
      case 'mission': if (e.state === 'done') jingle('victory'); else if (e.state === 'failed') sfx('poor'); else sfx('pickup'); break;
      case 'caught': sfx('hurt'); jingle('defeat'); break;
      case 'gameover': jingle('defeat'); break;
      case 'gold': sfx('gold'); jingle('levelup'); break;
      case 'riot': if (e.state === 'start') sfx('riot'); else if (e.state === 'won') jingle('victory'); else if (e.state === 'lost') sfx('poor'); break;
      case 'stud': if (e.what === 'bookDone' || e.what === 'foal') jingle('levelup'); else sfx(e.what === 'studHot' || e.what === 'studFull' ? 'refuse' : e.what === 'released' ? 'sold' : 'perk'); break;
      default: sfx(e.type);
    }
  }
}

// rain hiss follows the weather; thunder answers the lightning; crickets on clear nights
let chirpT = 2;
export function ambience(sky, night, dt) {
  if (!ac) return;
  const want = snd.muted ? 0 : Math.min(1, sky.rain) * 0.09 + sky.storm * 0.03;
  if (want > 0.001 && !rainGain) {
    const s = ac.createBufferSource(), lp = ac.createBiquadFilter(), hp = ac.createBiquadFilter();
    s.buffer = noiseBuf; s.loop = true; lp.type = 'lowpass'; lp.frequency.value = 2400; hp.type = 'highpass'; hp.frequency.value = 300;
    rainGain = ac.createGain(); rainGain.gain.value = 0;
    s.connect(hp).connect(lp).connect(rainGain).connect(ambBus); s.start();
  }
  if (rainGain) rainGain.gain.setTargetAtTime(want, ac.currentTime, 0.8);
  if (night > 0.6 && !sky.rain && !sky.snow && !sky.fog) {
    chirpT -= dt;
    if (chirpT <= 0) { sfx('chirp'); chirpT = 0.4 + Math.random() * 2.2; }
  }
}
