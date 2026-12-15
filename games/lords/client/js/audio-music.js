// Background music: the shared cheerful Puddlehold tunes (vendor/puddlehold-music, source
// /music/ in the puddlehold repo). The menu plays the jugglers' fair tune; in a match each
// faction keeps its own colour (kingdom folk, sultanate oud and darbuka, shogunate koto and
// taiko). Intensity 0 calm (stroll) / 1 battle (galop) changes at the next bar.
import { Tunes, moodOf } from '../vendor/puddlehold-music/tunes.js';

// Loudness match with the effects mix the old orchestral themes were balanced against.
const LEVEL = 1.1;
const FLAVOR = { kingdom: 'kingdom', sultanate: 'sultan', shogunate: 'shogun', menu: 'kingdom' };
export const THEMES = Object.keys(FLAVOR);

export class Music {
  constructor(G) {
    this.G = G;
    this.run = null;
    this.target = 0;
  }

  get on() { return !!this.run; }
  get theme() { return this.run?.name ?? null; }
  get level() { return this.run ? this.target : -1; }

  setIntensity(level) {
    this.target = Math.max(0, Math.min(1, level | 0));
    if (this.run && this.run.name !== 'menu') this.run.tunes.setMood(moodOf(this.target));
  }

  // Starts a theme; a running one fades out underneath.
  play(name, t) {
    if (!FLAVOR[name] || this.run?.name === name) return;
    this.stop(t, 1.5);
    const mood = name === 'menu' ? 'menu' : moodOf(this.target);
    const tunes = new Tunes(this.G.ctx, this.G.music, { flavor: FLAVOR[name], mood, level: LEVEL });
    tunes.start(t);
    this.run = { name, tunes };
  }

  stop(t, fade = 2) {
    const r = this.run;
    if (!r) return;
    this.run = null;
    r.tunes.stop(t, fade);
  }

  // Queue every step that starts before `until` (seconds on the audio clock).
  schedule(until) { this.run?.tunes.schedule(until); }

  jingle(name) { return this.run?.tunes.jingle(name) ?? 0; }
}
