// Background music: the shared cheerful Puddlehold tunes (vendor/puddlehold-music, source
// /music/ in the puddlehold repo), no audio files. Each place keeps a mood and a colour:
//   camp:     the jugglers' fair by the campfire.
//   explore:  a shuffling stroll; when enemies close in (level 1) a galop.
//   boss:     a strutting villain tango.
//   cellar / crypt / mine: tiptoe music for the underground, galop when enemies close in.
//   abbey / cave: Lande unter's monastery valley (act II) and troll cave have tunes of their own.
//   sultan*:  the same tunes with oud, Hijaz scale and darbuka; shogun*: koto, pentatonic, taiko.
// Switching theme crossfades; level changes wait for the next bar.

import { Tunes, type Flavor, type Mood } from "../vendor/puddlehold-music/tunes.js";
import type { Theme as MapTheme } from "./map";

export type Theme = "camp" | "explore" | "boss" | "cellar" | "sultan" | "sultanBoss" | "crypt" | "shogun" | "shogunBoss" | "mine" | "abbey" | "cave";

/** Music of a mission by its map look: [roaming theme, boss theme]. */
export const MUSIC_BY_MAP: Record<MapTheme, [Theme, Theme]> = {
  meadow: ["explore", "boss"], forest: ["explore", "boss"], castle: ["explore", "boss"], dungeon: ["cellar", "boss"],
  desert: ["sultan", "sultanBoss"], palace: ["sultan", "sultanBoss"], tomb: ["crypt", "sultanBoss"],
  japan: ["shogun", "shogunBoss"], jcastle: ["shogun", "shogunBoss"], volcano: ["mine", "shogunBoss"],
};

/** Story areas with a tune of their own, by mission id; the rest go by their map look. */
export const MUSIC_BY_AREA: Record<string, [Theme, Theme]> = {
  "story.akt2": ["abbey", "boss"],
  "story.trollhoehle": ["cave", "boss"],
};

/** Theme -> [flavor, mood when calm]. Level 1 turns calm and tiptoe moods into the galop. */
const MAP: Record<Theme, [Flavor, Mood]> = {
  camp: ["kingdom", "menu"], explore: ["kingdom", "calm"], boss: ["kingdom", "boss"], cellar: ["kingdom", "sneak"],
  sultan: ["sultan", "calm"], sultanBoss: ["sultan", "boss"], crypt: ["sultan", "sneak"],
  shogun: ["shogun", "calm"], shogunBoss: ["shogun", "boss"], mine: ["shogun", "sneak"],
  abbey: ["kingdom", "abbey"], cave: ["kingdom", "cave"],
};
/** Loudness match with the effects mix the old orchestral themes were balanced against. */
const LEVEL = 1.3;
const LOOKAHEAD = 0.3;

const moodFor = (theme: Theme, level: number): Mood => {
  const m = MAP[theme][1];
  return level >= 1 && (m === "calm" || m === "sneak" || m === "abbey" || m === "cave") ? "action" : m;
};

class Track {
  readonly tunes: Tunes;
  constructor(readonly theme: Theme, ctx: BaseAudioContext, out: AudioNode, level: number, t: number) {
    this.tunes = new Tunes(ctx, out, { flavor: MAP[theme][0], mood: moodFor(theme, level), level: LEVEL });
    this.tunes.start(t);
  }
  get on() { return this.tunes.on; }
}

export class Music {
  private tracks: Track[] = [];
  private level = 0;

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
    _noiseBuf?: AudioBuffer,
  ) {
    setInterval(() => {
      const until = this.ctx.currentTime + LOOKAHEAD;
      for (const tr of this.tracks) tr.tunes.schedule(until);
    }, 50);
  }

  get theme(): Theme | null {
    const cur = this.tracks[this.tracks.length - 1];
    return cur?.on ? cur.theme : null;
  }

  play(theme: Theme | null) {
    if (theme === this.theme) return;
    const t = this.ctx.currentTime;
    // Into a boss fight fast; everything else drifts over.
    const fast = theme === "boss" || theme === "sultanBoss" || theme === "shogunBoss";
    for (const tr of this.tracks) if (tr.on) tr.tunes.stop(t, fast ? 0.8 : 2);
    this.tracks = this.tracks.filter((tr) => tr.on);
    if (theme) this.tracks.push(new Track(theme, this.ctx, this.out, this.level, t + 0.1));
  }

  setLevel(level: number) {
    this.level = Math.max(0, Math.min(1, level | 0));
    const cur = this.tracks[this.tracks.length - 1];
    if (cur?.on) cur.tunes.setMood(moodFor(cur.theme, this.level));
  }

  /** victory | defeat | levelup over the running theme. */
  jingle(name: "victory" | "defeat" | "levelup") {
    const cur = this.tracks[this.tracks.length - 1];
    return cur?.on ? cur.tunes.jingle(name) : 0;
  }
}

/** Renders a theme into an (offline) context without timers: for listening samples and tests. */
export function renderTheme(ctx: BaseAudioContext, out: AudioNode, _noiseBuf: AudioBuffer | null, theme: Theme, seconds: number, level: number | (() => number) = 0) {
  const tr = new Track(theme, ctx, out, typeof level === "number" ? level : level(), 0);
  tr.tunes.schedule(seconds);
}
