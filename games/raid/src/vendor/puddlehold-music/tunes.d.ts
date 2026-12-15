// Types for the shared Puddlehold music (tunes.js is copied from the puddlehold repo, /music/).

export type Mood = "menu" | "calm" | "sneak" | "action" | "boss" | "abbey" | "cave";
export type Flavor = "kingdom" | "sultan" | "shogun";
export type Jingle = "victory" | "defeat" | "levelup";

export const MUSIC_VERSION: number;
export const MOODS: Mood[];
export const FLAVORS: Flavor[];
export const JINGLES: Jingle[];
export function moodOf(level: number): Mood;

export interface TunesOpts {
  flavor?: Flavor;
  /** Output gain of the loop and the jingles. */
  level?: number;
  mood?: Mood;
  /** true: a 50 ms interval drives the scheduler; otherwise call update() or schedule(). */
  timer?: boolean;
}

export class Tunes {
  constructor(ctx: BaseAudioContext, out: AudioNode, opts?: TunesOpts);
  readonly on: boolean;
  mood: Mood | null;
  flavor: Flavor;
  setMood(mood: Mood): void;
  setFlavor(flavor: Flavor): void;
  start(t?: number): void;
  stop(t?: number, fade?: number): void;
  update(ahead?: number): void;
  schedule(until: number): void;
  /** Plays a one-shot; returns its length in seconds. */
  jingle(name: Jingle, t?: number): number;
}
