// Background music: the shared cheerful Puddlehold tunes (vendor/puddlehold-music, source
// /music/ in the puddlehold repo). Intensity 0 calm / 1 busy / 2 boss picks the mood; the
// change waits for the next bar. A timer keeps it playing even where nobody calls update().
import { Tunes, moodOf } from '../vendor/puddlehold-music/tunes.js';

export class Music {
  constructor(ctx, out, { mood = 'calm', flavor = 'kingdom' } = {}) {
    this.tunes = new Tunes(ctx, out, { mood, flavor, timer: true });
    this.ctx = ctx;
  }

  get on() { return this.tunes.on; }
  setIntensity(level) { this.tunes.setMood(moodOf(level)); }
  setMood(mood) { this.tunes.setMood(mood); }
  start() { this.tunes.start(); }
  stop() { this.tunes.stop(); }
  update(ahead = 0.3) { this.tunes.update(ahead); }
  // victory | defeat | levelup; returns its length in seconds
  jingle(name) { return this.tunes.jingle(name); }
}
