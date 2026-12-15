// Public audio API for the game: procedural SFX and music, no audio files. Importing this
// module installs the unlock-on-first-gesture hook, UI click sounds and the F9 mute hotkey.
// The volume controls live in the shared game menu (main.js).
import { SoundEngine } from './audio-sound.js';
import { Music } from './audio-music.js';
import { Director } from './audio-events.js';

const LOOKAHEAD = 0.5;

export const soundEngine = new SoundEngine();
let music = null;
let wantTheme = 'menu';
let wantLevel = 0;

// A hidden tab throttles the 80 ms scheduler to a second or less, so the music would stutter:
// it fades out while the tab is hidden and starts again when the tab is back (LOR-34).
const hidden = () => typeof document !== 'undefined' && document.hidden;

function applyTheme() {
  if (!music || !soundEngine.running) return;
  const now = soundEngine.G.ctx.currentTime;
  if (wantTheme && !hidden()) music.play(wantTheme, now + 0.1);
  else music.stop(now, 2.5);
}

soundEngine.onReady((G) => {
  music = new Music(G);
  music.setIntensity(wantLevel);
  setInterval(() => {
    if (!soundEngine.running) return;
    if (wantTheme && !music.on && !hidden()) applyTheme();
    if (music.on) music.schedule(G.ctx.currentTime + LOOKAHEAD);
  }, 80);
  applyTheme();
});
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', applyTheme);

export const director = new Director(soundEngine, {
  theme: (name) => { wantTheme = name; applyTheme(); },
  intensity: (l) => { wantLevel = l; music?.setIntensity(l); },
});

export const unlockAudio = () => soundEngine.unlock();
export const playSound = (name, opts) => soundEngine.playSound(name, opts);
export const isMuted = () => soundEngine.muted;
export const getPrefs = () => ({ ...soundEngine.prefs });

// Game wiring (world.js and input.js call these).
export const bindGame = (world, renderer) => director.bind(world, renderer);
// Audio must never break the game: errors are logged once and swallowed.
let warned = false;
const safe = (fn) => (...args) => {
  try { return fn(...args); } catch (e) { if (!warned) { warned = true; console.warn('audio:', e); } }
};
export const gameBegin = safe(() => director.begin());
export const gameEvent = safe((ev, now) => director.onEvent(ev, now));
export const gameSnapshot = safe((now) => director.onSnapshot(now));
export const bark = safe((kind, units) => director.bark(kind, units));
export const selectSound = safe((ents) => director.selectSound(ents));
export const uiSound = safe((name, p) => soundEngine.playSound(name, { global: true, p }));

// ---------- UI feedback ----------

const UI_SEL = 'button, .btn, .fac, .home-link, [data-lang], select';
function hookUiSounds() {
  let hovered = null;
  let moved = 0;
  document.addEventListener('pointermove', () => { moved = performance.now(); }, { passive: true });
  document.addEventListener('pointerover', (ev) => {
    const el = ev.target.closest?.(UI_SEL);
    if (el === hovered) return;
    hovered = el;
    // The command card is rebuilt while the pointer rests on it: only real movement ticks.
    if (el && !el.disabled && performance.now() - moved < 250) soundEngine.playSound('uiHover', { global: true });
  }, { passive: true });
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest?.(UI_SEL);
    if (el && !el.disabled) soundEngine.playSound('uiClick', { global: true });
  }, { capture: true, passive: true });
}

// ---------- controls ----------

export function toggleMute() {
  soundEngine.unlock();
  soundEngine.toggleMute();
  // Audible confirmation when un-muting (muted state suppresses everything else).
  if (!soundEngine.muted) soundEngine.playSound('uiToggle', { global: true });
}

// ---------- boot ----------

function init() {
  soundEngine.installAutoResume();
  hookUiSounds();
  window.addEventListener('keydown', (e) => {
    // F9 everywhere; M stays the Move hotkey in a match.
    if (e.key !== 'F9' || e.repeat) return;
    e.preventDefault();
    toggleMute();
  });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

// ---------- testing and listening demos ----------

export const audioStats = () => ({ ...soundEngine.stats(), music: music?.theme ?? null, level: music?.level ?? -1, battle: director.battle, heat: Math.round(director.heat * 10) / 10, muted: soundEngine.muted });
if (typeof window !== 'undefined') window.__rtsAudio = { stats: audioStats, play: playSound, toggleMute, engine: soundEngine };

// Renders a theme offline (browser only). Returns the left/right channel data.
export async function renderTheme(name, seconds, level = 0, sampleRate = 22050) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const se = new SoundEngine({ ctx });
  se.G.music.gain.value = 0.6 * 0.5;
  const m = new Music(se.G);
  m.setIntensity(level);
  m.play(name, 0);
  m.schedule(seconds);
  const buf = await ctx.startRendering();
  return { l: buf.getChannelData(0), r: buf.getChannelData(1), rate: sampleRate };
}

// Renders a list of [seconds, soundName, params] offline for sanity checks.
export async function renderSounds(list, seconds, sampleRate = 22050) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const se = new SoundEngine({ ctx });
  for (const [at, name, p] of list) se.playSound(name, { global: true, at, p: p || {}, prio: 3 });
  const buf = await ctx.startRendering();
  return { l: buf.getChannelData(0), r: buf.getChannelData(1), rate: sampleRate };
}
