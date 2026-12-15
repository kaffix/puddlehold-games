// Public audio API for the game: one SoundEngine (procedural chiptune SFX, telegraph alarm,
// master volume and mute) plus the calm background music. No audio files are loaded.
import { SoundEngine, SOUNDS } from './audio/sound-engine.js';
import { Music } from './audio/music.js';
import { voiceOut } from './audio/engine.js';
import { playEvents as playGameEvents, fxSound as fxSoundOf, deathSound as deathSoundOf } from './audio/events.js';
import { CREEPS } from '../shared/data.js';

const LOOKAHEAD = 0.25;

export const soundEngine = new SoundEngine();
let music = null;
let musicWanted = false;

soundEngine.onReady((G) => {
  music = new Music(G);
  if (soundEngine.offline) return;
  setInterval(() => { if (music.on) music.schedule(G.ctx.currentTime + LOOKAHEAD); }, 50);
  if (musicWanted) startMusic();
});

// Browsers only allow audio after a user gesture.
export function unlockAudio() {
  soundEngine.unlock();
}

export const playSound = (name, opts) => soundEngine.playSound(name, opts);
export const toggleMute = () => soundEngine.toggleMute();
export const toggleMusic = () => soundEngine.setMusicOn(!soundEngine.prefs.musicOn);
export const isMuted = () => soundEngine.muted;
export const getVolumes = () => ({ ...soundEngine.prefs });
export const setVolume = (kind, v) => soundEngine.setVolume(kind, v);

export function startMusic() {
  musicWanted = true;
  if (music && !music.on) music.start(soundEngine.G.ctx.currentTime + 0.1);
}

export function stopMusic() {
  musicWanted = false;
  soundEngine.stopAlarm();
  if (music?.on) music.stop(soundEngine.G.ctx.currentTime);
}

// Hidden tab during a solo game: the whole audio graph sleeps until the tab is back.
export function setBackgroundAudio(hidden) {
  const ctx = soundEngine.G?.ctx;
  if (!ctx || soundEngine.offline) return;
  if (hidden) ctx.suspend?.().catch(() => {});
  else ctx.resume?.().catch(() => {});
}

// 0 calm, 1 battle, 2 boss fight.
export function setMusicIntensity(level) {
  if (music) music.setIntensity(level);
}

// The local hero, so telegraph alarms and heal chimes know where "we" stand.
// resolve(id) returns a unit by id (for zones that follow a unit).
export function updateListener(hero, resolve) {
  soundEngine.setListener(hero, resolve);
}

// ---------- game events -> sounds ----------

const isBoss = (type) => !!CREEPS[type]?.boss;
export const fxSound = fxSoundOf;
export const deathSound = (type) => deathSoundOf(type, isBoss);

// Turns simulation events into sounds; `me` is the local player id.
export function playEvents(events, cam, me) {
  playGameEvents(soundEngine, events, cam, me, { isBoss, onEnd: stopMusic, ownRelicPick: () => performance.now() - lastRelicClick < 3000 });
}

// ---------- UI feedback ----------

// Hover and click blips for every button, card and slot, attached once at document level
// so no UI code needs to know about audio.
const UI_SEL = 'button, .btn, .home-link, .hero-card, .shop-item, .slot, .relic-card, [data-room]';
let uiHooked = false;
let lastRelicClick = -1e9;
export function hookUiSounds(root = document) {
  if (uiHooked || !root) return;
  uiHooked = true;
  let hovered = null;
  root.addEventListener('pointerover', (ev) => {
    const el = ev.target.closest?.(UI_SEL);
    if (el === hovered) return;
    hovered = el;
    if (el && !el.disabled) soundEngine.playSound('uiHover', { global: true, prio: 3 });
  }, { passive: true });
  root.addEventListener('click', (ev) => {
    const el = ev.target.closest?.(UI_SEL);
    if (!el || el.disabled) return;
    let name = 'uiClick';
    if (el.classList.contains('relic-card')) { name = 'relicPick'; lastRelicClick = performance.now(); }
    else if (el.classList.contains('sin')) name = el.dataset.mut ? 'mutatorPick' : 'mutatorNone';
    else if (el.classList.contains('shop-item')) return; // the purchase or error sound answers
    soundEngine.playSound(name, { global: true, prio: 3 });
  }, { capture: true, passive: true });
}

// For automated tests and debugging.
export const audioStats = () => ({ ...soundEngine.stats(), music: !!music?.on, level: music?.level ?? -1 });

// Renders a listening demo offline. script({ se, music, G }) schedules sounds with `at` times.
export async function renderDemo(script, seconds, sampleRate = 44100) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const se = new SoundEngine({ ctx });
  se.G.music.gain.value = 0.3;
  const m = new Music(se.G);
  await script({ se, music: m, G: se.G, SOUNDS, out: (pan = 0, gain = 1) => voiceOut(se.G, se.G.sfxIn, gain, pan) });
  return ctx.startRendering();
}
