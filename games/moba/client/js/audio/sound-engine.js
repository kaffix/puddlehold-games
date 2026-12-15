// SoundEngine: plays the procedural catalogue with voice management, master volume,
// mute and the telegraph alarm. No audio files: every sound is synthesized on demand.
//
//   const se = new SoundEngine();
//   se.installAutoResume();          // AudioContext starts on the first click or key
//   se.playSound('taxEvasionShot');
//   se.playSound('die_peasant', { x, y, cam });
import { createGraph, voiceOut } from './engine.js';
import { createSynth } from './synth.js';
import { SOUNDS, ALIASES } from './catalog.js';

const MAX_VOICES = 28;
const BURST_WINDOW = 0.1; // seconds
const BURST_MAX = 8; // new low-priority voices per window
const HEAR_RANGE = 34; // world units from the camera centre
const DEFAULT_GAP = 0.035;
const DEFAULT_SAME = 4;

// Minimum seconds between two plays of the same sound, so crowds don't machine-gun.
const GAP = {
  shoot_castle: 0.25, castleHit: 0.7, castleBell: 9, goldTick: 0.07, uiHover: 0.04, faithPulse: 0.5,
  heal: 0.15, healZone: 1.2, chickenSquawk: 0.8, gooseHiss: 0.8, error: 0.25, smash: 0.05,
  hit_arrow: 0.05, hit_coin: 0.05, waveStart: 1, playerJoined: 0.5, playerLeft: 0.5, chatPing: 0.3,
};
// At most this many copies of one sound at the same time.
const SAME = { goldTick: 2, uiHover: 1, uiClick: 2, error: 1 };
// Crowd sounds may stack this often inside one throttle window (five peasants falling at
// once read as several), each copy nudged a little later.
const stackOf = (name) => (/^(die|hit|shoot|swing)_/.test(name) ? 3 : 1);
const sameCap = (name) => SAME[name] ?? (/^(die|hit|shoot|swing)_/.test(name) ? 3 : DEFAULT_SAME);
const gapOf = (name) => GAP[name] ?? (name.startsWith('die_') ? 0.06 : DEFAULT_GAP);

// Telegraph alarm: 4 pulses per second, only while the listener stands in or near a hostile
// zone, never more than one alarm, and it gives up after a few seconds in the same danger.
const ALARM_RATE = 0.25;
const ALARM_MARGIN = 1.2;
const ALARM_MAX = 3;
const ALARM_LOOKAHEAD = 0.12;

// On a local test server an unknown sound name is reported once, so a silent trigger shows up.
const warned = new Set();
const DEV = /^(localhost|127\.0\.0\.1)$/.test(globalThis.location?.hostname || '');
function warnUnknown(name) {
  if (!DEV || warned.has(name)) return;
  warned.add(name);
  console.warn('[audio] no sound for', name);
}

export const resolveName = (name) => (SOUNDS[name] ? name : ALIASES[name] && SOUNDS[ALIASES[name]] ? ALIASES[name] : null);

export function inZone(z, p, margin = 0) {
  const dx = p.x - z.x, dy = p.y - z.y;
  const d = Math.hypot(dx, dy);
  if (z.shape === 'line') {
    // From (x, y) along angle a for length r, w wide.
    const a = (z.a * Math.PI) / 180;
    const along = dx * Math.cos(a) + dy * Math.sin(a);
    const side = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
    return along >= -margin && along <= z.r + margin && side <= z.w / 2 + margin;
  }
  if (d > z.r + margin) return false;
  // Rings are safe in the middle: no margin inwards.
  if (z.shape === 'ring') return d >= (z.r2 || 0);
  if (z.shape !== 'cone' || d < margin) return true;
  let diff = Math.abs(((Math.atan2(dy, dx) * 180) / Math.PI - z.a) % 360);
  if (diff > 180) diff = 360 - diff;
  // Allow the margin sideways too, converted to degrees at this distance.
  return diff <= z.w / 2 + ((margin / Math.max(d, 0.1)) * 180) / Math.PI;
}

export class SoundEngine {
  // ctx: pass an OfflineAudioContext to render; otherwise a live context is created on unlock().
  constructor({ ctx = null, storageKey = 'ph.audio', legacyKey = 'fs.audio' } = {}) {
    // ph.audio is shared with every Puddlehold game (HerpDerp v6); the old key is read once.
    this.storageKey = storageKey;
    this.legacyKey = legacyKey;
    this.prefs = { muted: false, master: 0.8, music: 0.5, sfx: 0.8, musicOn: true };
    if (!ctx) this.loadPrefs();
    this.offline = !!ctx;
    this.G = null;
    this.S = null;
    this.voices = [];
    this.last = new Map();
    this.burst = { t: -1, n: 0 };
    this.total = 0;
    this.dropped = 0;
    this.listeners = [];
    this.zones = [];
    this.hero = null;
    this.resolve = null;
    this.alarm = { next: 0, since: -1, pulses: 0, active: false };
    if (ctx) this.attach(ctx);
  }

  // ----- context -----

  attach(ctx) {
    this.G = createGraph(ctx);
    this.S = createSynth(ctx);
    this.G.sfxVerb.gain.value = 0.22; // a bit of hall gives hits weight and space
    this.alarmBus = ctx.createGain();
    this.alarmBus.connect(this.G.sfxIn);
    this.applyGains(true);
    for (const fn of this.listeners) fn(this.G);
  }

  // Create or resume the AudioContext; must run inside a user gesture.
  unlock() {
    if (this.G) {
      // iOS leaves a context "interrupted" after a call or another app's audio.
      if (!this.hiddenPause && (this.G.ctx.state === 'suspended' || this.G.ctx.state === 'interrupted')) this.G.ctx.resume();
      return;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      // Too many contexts, blocked by policy or an old browser: the game runs silent.
      return;
    }
    this.attach(ctx);
    this.timer = setInterval(() => this.tick(), 50);
    // A hidden tab throttles the scheduling timers, which made the music stutter: pause it all
    // while hidden and carry on where it was when the tab comes back.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.G) return;
        this.hiddenPause = document.hidden;
        if (document.hidden) this.G.ctx.suspend?.();
        else this.G.ctx.resume?.();
      });
    }
  }

  // Browsers only allow audio after a user gesture: resume on the first click or key.
  installAutoResume(target = window) {
    const go = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) target.addEventListener(ev, go, { passive: true });
  }

  // Called with the graph as soon as the context exists (music hooks in here).
  onReady(fn) {
    this.listeners.push(fn);
    if (this.G) fn(this.G);
  }

  get running() {
    return !!this.G && (this.offline || this.G.ctx.state === 'running');
  }

  // ----- volume -----

  loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || localStorage.getItem(this.legacyKey) || '{}');
      for (const k of Object.keys(this.prefs)) if (typeof saved[k] === typeof this.prefs[k]) this.prefs[k] = saved[k];
    } catch { /* storage blocked: keep defaults */ }
  }

  savePrefs() {
    if (this.offline) return;
    // ph.audio is shared: keep the fields other games stored there.
    try {
      let old = {};
      try { old = JSON.parse(localStorage.getItem(this.storageKey) || '{}') || {}; } catch { /* broken entry: start over */ }
      localStorage.setItem(this.storageKey, JSON.stringify({ ...old, ...this.prefs }));
    } catch { /* ignore */ }
  }

  applyGains(instant = false) {
    if (!this.G) return;
    const p = this.prefs;
    const now = this.G.ctx.currentTime;
    const set = (param, v, tc) => (instant ? param.setValueAtTime(v, now) : param.setTargetAtTime(v, now, tc));
    set(this.G.out.gain, p.muted ? 0 : p.master, 0.03);
    set(this.G.sfx.gain, p.sfx * 0.75, 0.05); // trim for the denser punch chain
    set(this.G.music.gain, p.musicOn ? p.music * 0.55 : 0, 0.1);
  }

  setMasterVolume(v) { this.setVolume('master', v); }
  getMasterVolume() { return this.prefs.master; }

  setVolume(kind, v) {
    if (!(kind in this.prefs) || typeof this.prefs[kind] !== 'number') return;
    this.prefs[kind] = Math.max(0, Math.min(1, Number(v) || 0));
    this.savePrefs();
    this.applyGains();
  }

  setMuted(on) {
    this.prefs.muted = !!on;
    this.savePrefs();
    this.applyGains();
    if (on) this.stopAlarm();
    return this.prefs.muted;
  }

  toggleMute() { return this.setMuted(!this.prefs.muted); }
  get muted() { return this.prefs.muted; }

  setMusicOn(on) {
    this.prefs.musicOn = !!on;
    this.savePrefs();
    this.applyGains();
    return this.prefs.musicOn;
  }

  // ----- playback -----

  // Plays one catalogue sound. Returns true if it was scheduled.
  // opts: x/y/cam for distance and stereo, global (no distance), vol, pan, delay (s),
  // at (absolute context time, for offline renders), prio 0 crowd .. 3 must-hear.
  playSound(name, { x, y, cam, global = false, vol = 1, pan = 0, delay = 0, at, prio = 1 } = {}) {
    const key = resolveName(name);
    if (!key) warnUnknown(name);
    if (!key || !this.running || this.prefs.muted) return false;
    const ctx = this.G.ctx;
    const now = at ?? ctx.currentTime;
    this.purge(now);

    const tk = delay ? `${key}@` : key;
    const recent = (this.last.get(tk) || []).filter((p) => now - p < gapOf(key));
    if (recent.length >= stackOf(key)) return false;
    const nudge = recent.length * 0.03;
    let same = 0;
    for (const v of this.voices) if (v.name === key && v.end > now) same++;
    if (same >= sameCap(key)) return this.drop();

    let gain = vol;
    if (!global && cam && x !== undefined) {
      const dx = x - cam.x, dy = y - cam.y;
      const d = Math.hypot(dx, dy);
      if (d > HEAR_RANGE) return false;
      gain *= 1 - (d / HEAR_RANGE) ** 1.5;
      // Screen-space x of the isometric projection decides left/right.
      pan = Math.max(-0.8, Math.min(0.8, (dx - dy) / 30));
    }
    if (gain < 0.02) return false;

    // A burst of hundreds of events only lets a handful of crowd sounds through.
    if (prio < 2) {
      if (now - this.burst.t > BURST_WINDOW) this.burst = { t: now, n: 0 };
      if (this.burst.n >= BURST_MAX) return this.drop();
      this.burst.n++;
    }
    if (this.voices.length >= MAX_VOICES && !this.steal(prio, now)) return this.drop();

    recent.push(now);
    this.last.set(tk, recent);
    const out = voiceOut(this.G, this.G.sfxIn, gain, pan);
    const t = now + 0.01 + delay + nudge;
    this.S.end = t;
    SOUNDS[key](this.S, out, t);
    this.voices.push({ name: key, prio, out, start: t, end: this.S.end + 0.05 });
    this.total++;
    return true;
  }

  drop() {
    this.dropped++;
    return false;
  }

  // Frees finished voices.
  purge(now) {
    if (this.offline) {
      this.voices = this.voices.filter((v) => v.end > now);
      return;
    }
    const keep = [];
    for (const v of this.voices) {
      if (v.end > now) keep.push(v);
      else try { v.out.disconnect(); } catch { /* already gone */ }
    }
    this.voices = keep;
  }

  // Fades out the least important, oldest voice if it ranks below the new one.
  steal(prio, now) {
    let victim = null;
    for (const v of this.voices) {
      if (v.prio >= prio || v.fading) continue;
      if (!victim || v.prio < victim.prio || (v.prio === victim.prio && v.start < victim.start)) victim = v;
    }
    if (!victim) return false;
    const g = victim.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.03);
    victim.fading = true;
    victim.end = now + 0.04;
    // It still occupies the slot for 40 ms; let the new voice in anyway.
    this.voices = this.voices.filter((v) => v !== victim);
    if (!this.offline) setTimeout(() => { try { victim.out.disconnect(); } catch { /* ignore */ } }, 80);
    return true;
  }

  // ----- telegraph alarm and heal zones -----

  // The local hero (or anything with x/y) the alarm checks against; resolve(id) finds
  // units that zones follow.
  setListener(hero, resolve = null) {
    this.hero = hero || null;
    this.resolve = resolve;
  }

  // A tele event: hostile zones arm the alarm, friendly heal zones chime if we stand inside.
  addTelegraph(e, now = this.G?.ctx.currentTime ?? 0) {
    const z = { x: e.x, y: e.y, r: e.r || 1, r2: e.r2 || 0, shape: e.shape, a: e.a || 0, w: e.w || 360, follow: e.follow, until: now + (e.d || 1) };
    if (e.side === 'enemy' && (e.kind === 'danger' || e.kind === 'fire' || e.kind === 'poison')) {
      this.zones.push(z);
      if (this.zones.length > 24) this.zones.shift();
      this.tick(now);
      return 'alarm';
    }
    if (e.side === 'ally' && e.kind === 'heal' && this.hero && inZone(this.zonePos(z), this.hero, 0.5)) {
      this.playSound('healZone', { global: true, prio: 2, at: this.offline ? now : undefined });
      return 'heal';
    }
    return null;
  }

  zonePos(z) {
    if (z.follow && this.resolve) {
      const u = this.resolve(z.follow);
      if (u) { z.x = u.x; z.y = u.y; }
    }
    return z;
  }

  inDanger(now) {
    if (!this.hero) return false;
    this.zones = this.zones.filter((z) => z.until > now);
    return this.zones.some((z) => inZone(this.zonePos(z), this.hero, ALARM_MARGIN));
  }

  // Schedules alarm pulses slightly ahead of the clock; runs every 50 ms live.
  tick(now = this.G?.ctx.currentTime) {
    if (!this.running) return;
    const a = this.alarm;
    if (this.prefs.muted || !this.inDanger(now)) {
      a.active = false;
      a.since = -1;
      return;
    }
    if (a.since < 0) { a.since = now; a.next = Math.max(a.next, now + 0.01); }
    if (now - a.since > ALARM_MAX) { a.active = false; return; }
    a.active = true;
    while (a.next < now + ALARM_LOOKAHEAD && a.next - a.since < ALARM_MAX) {
      SOUNDS.redTelegraphAlarm(this.S, this.alarmBus, a.next);
      a.pulses++;
      a.next += ALARM_RATE;
    }
  }

  // Boss telegraphs wait for their impact fx (which carries no ability key) at the zone.
  addPending(e, now = this.G?.ctx.currentTime ?? 0) {
    this.pending = (this.pending || []).filter((p) => p.until > now);
    this.pending.push({ ab: e.ab, z: { x: e.x, y: e.y, r: e.r || 1, r2: 0, shape: e.shape === 'ring' ? 'circle' : e.shape, a: e.a || 0, w: e.w || 360 }, from: now + (e.d || 1) - 0.4, until: now + (e.d || 1) + 0.8 });
    if (this.pending.length > 16) this.pending.shift();
  }

  // Returns the ability key of the boss telegraph an impact at (x, y) belongs to.
  takePending(x, y, now = this.G?.ctx.currentTime ?? 0) {
    if (!this.pending || x === undefined) return null;
    const i = this.pending.findIndex((p) => now >= p.from && now <= p.until && inZone(p.z, { x, y }, 1.5));
    if (i < 0) return null;
    return this.pending.splice(i, 1)[0].ab;
  }

  stopAlarm() {
    this.pending = [];
    this.zones = [];
    this.alarm.active = false;
    this.alarm.since = -1;
  }

  stats() {
    return {
      state: this.G?.ctx.state ?? 'none', voices: this.voices.length, total: this.total, dropped: this.dropped,
      alarm: this.alarm.active, alarmPulses: this.alarm.pulses, zones: this.zones.length,
    };
  }
}

export { SOUNDS };
