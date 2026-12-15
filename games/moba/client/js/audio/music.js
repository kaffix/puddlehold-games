// Background music: the shared cheerful Puddlehold tunes (vendor/puddlehold-music, source
// /music/ in the puddlehold repo). Intensity 0 calm / 1 battle / 2 boss picks the mood
// (stroll, galop, villain tango); changes wait for the next bar, so the music never jumps.
import { Tunes, moodOf } from '../../vendor/puddlehold-music/tunes.js';

// Loudness match with the effects mix the old orchestral bed was balanced against.
const LEVEL = 1.4;

export class Music {
  constructor(G) {
    this.G = G;
    this.tunes = new Tunes(G.ctx, G.music, { level: LEVEL });
    this.level = 0;
  }

  get on() { return this.tunes.on; }

  setIntensity(level) {
    this.level = Math.max(0, Math.min(2, level | 0));
    this.tunes.setMood(moodOf(this.level));
  }

  start(t) { this.tunes.start(t); }
  stop(t) { this.tunes.stop(t, 2); }

  // Queue every step that starts before `until` (seconds on the audio clock).
  schedule(until) { this.tunes.schedule(until); }

  jingle(name) { return this.tunes.jingle(name); }
}
