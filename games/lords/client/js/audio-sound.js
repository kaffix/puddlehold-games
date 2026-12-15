// SoundEngine: plays the procedural catalogue with voice management, volumes, mute and
// position-based gain/pan. No audio files: every sound is synthesized on demand.
import { createGraph, voiceOut } from './audio-engine.js';
import { SOUNDS, META } from './audio-catalog.js';

const MAX_VOICES = 32;
const BURST_WINDOW = 0.1; // seconds
const BURST_MAX = 8; // new crowd voices (prio < 2) per window
const DEFAULT_GAP = 0.03;
const DEFAULT_SAME = 4;

export class SoundEngine {
  // ctx: pass an OfflineAudioContext to render; otherwise a live context is created on unlock().
  constructor({ ctx = null, storageKey = 'ph.audio', legacyKey = 'fs.rts.audio' } = {}) {
    // ph.audio is shared with every Puddlehold game (HerpDerp v6); the old key is read once.
    this.storageKey = storageKey;
    this.legacyKey = legacyKey;
    this.prefs = { muted: false, master: 0.8, sfx: 0.8, music: 0.5, sfxOn: true, musicOn: true };
    this.offline = !!ctx;
    if (!ctx) this.loadPrefs();
    this.G = null;
    this.voices = [];
    this.last = new Map();
    this.burst = { t: -1, n: 0 };
    this.counts = {};
    this.total = 0;
    this.dropped = 0;
    this.culled = 0;
    this.listeners = [];
    // (x, y) -> { gain, pan } or null when inaudible; set by the game (screen mapping, fog).
    this.spatial = null;
    if (ctx) this.attach(ctx);
  }

  attach(ctx) {
    this.G = createGraph(ctx);
    this.applyGains(true);
    for (const fn of this.listeners) fn(this.G);
  }

  // Create or resume the AudioContext; must run inside a user gesture.
  unlock() {
    if (this.G) {
      // iOS reports 'interrupted' after a call or Siri; it needs a resume just the same.
      if (this.G.ctx.state === 'suspended' || this.G.ctx.state === 'interrupted') this.G.ctx.resume().catch(() => {});
      return;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      return; // blocked by policy or too many contexts: the game stays silent
    }
    this.attach(ctx);
  }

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

  // ----- prefs -----

  loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || localStorage.getItem(this.legacyKey) || '{}');
      for (const k of Object.keys(this.prefs)) if (typeof saved[k] === typeof this.prefs[k]) this.prefs[k] = saved[k];
    } catch { /* storage blocked: keep defaults */ }
  }

  // Merged into what is stored: other games keep their own fields in ph.audio (QUE-14).
  savePrefs() {
    if (this.offline) return;
    try {
      let old = {};
      try { old = JSON.parse(localStorage.getItem(this.storageKey) || '{}') || {}; } catch { /* unreadable: start over */ }
      localStorage.setItem(this.storageKey, JSON.stringify({ ...old, ...this.prefs }));
    } catch { /* ignore */ }
  }

  applyGains(instant = false) {
    if (!this.G) return;
    const p = this.prefs;
    const now = this.G.ctx.currentTime;
    const set = (param, v, tc) => (instant ? param.setValueAtTime(v, now) : param.setTargetAtTime(v, now, tc));
    set(this.G.out.gain, p.muted ? 0 : p.master, 0.03);
    set(this.G.sfx.gain, p.sfxOn ? p.sfx * 0.75 : 0, 0.05);
    set(this.G.music.gain, p.musicOn ? p.music * 0.8 : 0, 0.1);
  }

  setVolume(kind, v) {
    if (typeof this.prefs[kind] !== 'number') return;
    this.prefs[kind] = Math.max(0, Math.min(1, Number(v) || 0));
    this.savePrefs();
    this.applyGains();
  }

  setFlag(kind, on) {
    if (typeof this.prefs[kind] !== 'boolean') return;
    this.prefs[kind] = !!on;
    this.savePrefs();
    this.applyGains();
  }

  setMuted(on) { this.setFlag('muted', on); return this.prefs.muted; }
  toggleMute() { return this.setMuted(!this.prefs.muted); }
  get muted() { return this.prefs.muted; }

  // ----- playback -----

  // Plays one catalogue sound; returns true if it was scheduled.
  // opts: x/y for position (needs this.spatial), global (no position), vol, pan, delay (s),
  // at (absolute context time, offline), prio 0 crowd .. 3 must-hear, p (sound parameters).
  playSound(name, { x, y, global = false, vol = 1, pan = 0, delay = 0, at, prio, p = {} } = {}) {
    const fn = SOUNDS[name];
    if (!fn || !this.running || this.prefs.muted) return false;
    const meta = META[name] || {};
    const pr = prio ?? meta.prio ?? 1;
    const group = meta.group || name;
    const ctx = this.G.ctx;
    const now = at ?? ctx.currentTime;
    this.purge(now);

    let gain = vol;
    if (!global && x !== undefined) {
      const sp = this.spatial ? this.spatial(x, y) : { gain: 1, pan: 0 };
      if (!sp || sp.gain < 0.03) { this.culled++; return false; }
      gain *= sp.gain;
      pan = sp.pan;
    }
    if (gain < 0.02) { this.culled++; return false; }

    const gap = meta.gap ?? DEFAULT_GAP;
    const key = delay ? `${group}@` : group;
    const recent = (this.last.get(key) || []).filter((q) => now - q < gap);
    if (recent.length >= (meta.stack ?? 1)) return this.drop();
    const nudge = recent.length * 0.03;
    let same = 0;
    for (const v of this.voices) if (v.group === group && v.end > now) same++;
    if (same >= (meta.same ?? DEFAULT_SAME)) return this.drop();

    // A burst of hundreds of events only lets a handful of crowd sounds through.
    if (pr < 2) {
      if (now - this.burst.t > BURST_WINDOW) this.burst = { t: now, n: 0 };
      if (this.burst.n >= BURST_MAX) return this.drop();
      this.burst.n++;
    }
    // An order bark cuts the selection bark that is still sounding.
    if (meta.cut) for (const v of this.voices) if (v.group === meta.cut && v.end > now) this.fade(v, now);
    if (this.voices.length >= MAX_VOICES && !this.steal(pr, now)) return this.drop();

    recent.push(now);
    this.last.set(key, recent);
    const out = voiceOut(this.G, this.G.sfxIn, gain, pan);
    const t = now + 0.01 + delay + nudge;
    const len = fn(this.G, out, t, p) ?? 1.2;
    this.voices.push({ name, group, prio: pr, out, start: t, end: t + len + 0.1 });
    this.total++;
    this.counts[name] = (this.counts[name] || 0) + 1;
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
    if (this.last.size > 80) {
      for (const [k, arr] of this.last) if (!arr.length || now - arr[arr.length - 1] > 5) this.last.delete(k);
    }
  }

  // Fades out the least important, oldest voice if it ranks below the new one.
  steal(prio, now) {
    let victim = null;
    for (const v of this.voices) {
      if (v.prio >= prio) continue;
      if (!victim || v.prio < victim.prio || (v.prio === victim.prio && v.start < victim.start)) victim = v;
    }
    if (!victim) return false;
    this.fade(victim, now);
    return true;
  }

  fade(v, now) {
    const g = v.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.03);
    this.voices = this.voices.filter((x) => x !== v);
    if (!this.offline) setTimeout(() => { try { v.out.disconnect(); } catch { /* ignore */ } }, 80);
  }

  stats() {
    return {
      state: this.G?.ctx.state ?? 'none', voices: this.voices.length, total: this.total,
      dropped: this.dropped, culled: this.culled, counts: { ...this.counts },
    };
  }
}

export { SOUNDS };
