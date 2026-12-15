// Story mode ("Lande unter"): areas joined by gates, people to talk to, quests and decisions.
// Pure data types; the rules live in story/state.ts and story/dialogue.ts.

import type { AttrKey } from "../game/profile";
import type { Category } from "../game/content/spells";
import type { Rarity } from "../save/schema";

export type T = { de: string; en: string };

export const FACTIONS = ["bauern", "kirche", "krone", "basar"] as const;
export type Faction = (typeof FACTIONS)[number];

export const TACTICS = ["careful", "balanced", "wild"] as const;
export type Tactic = (typeof TACTICS)[number];

/** Condition on the speaker's own story state and hero. */
export type Cond =
  | { flag: string; min?: number; max?: number }
  | { attr: AttrKey; min: number }
  | { rep: Faction; min?: number; max?: number }
  | { berufung: string | null }
  | { companion: string | null }
  | { taler: number }
  | { not: Cond }
  | { all: Cond[] }
  | { any: Cond[] };

/** What a line or an answer does. Flags are numbers; quests are flags named "q.<id>". */
export type Effect =
  | { set: string; v?: number }
  | { add: string; v: number }
  | { rep: Faction; v: number }
  | { taler: number }
  | { xp: number }
  | { item: string; rarity: Rarity }
  | { berufung: string }
  | { recruit: string }
  | { loyalty: number }
  | { stamp: string }
  /** Water level of an area (story/areas.ts says which wires that fires). */
  | { pegel: string; v: number }
  | { heal: true }
  /** Opens a village service after the talk: merchant, smith or the hero's chest. */
  | { open: "shop" | "smith" | "stash" };

export interface Choice {
  text: T;
  /** Shown only when this holds. With `check` the answer is shown greyed out instead. */
  if?: Cond;
  /** Shown always; usable only when this holds (an attribute or coin check the player sees). */
  check?: Cond;
  effects?: Effect[];
  /** Next node, or null to end the talk. */
  next: string | null;
}

export interface Node {
  /** Who speaks: an npc id, "me" for the hero, or the companion id. */
  who: string;
  text: T;
  effects?: Effect[];
  /** Without choices a single "next" (or the end). */
  next?: string | null;
  choices?: Choice[];
}

export interface Dialogue {
  /** First matching start wins. */
  starts: { if?: Cond; node: string }[];
  nodes: Record<string, Node>;
}

export interface NpcDef {
  id: string;
  name: T;
  /** HerpDerp figure group. */
  sprite: string;
  /** Short role under the name. */
  role: T;
  dialogue: Dialogue;
}

export interface QuestStage {
  /** Stage number reached when the flag q.<id> has this value. */
  v: number;
  text: T;
  /** What to do next and where (HUD tracker, map marker, book). */
  goals?: QuestGoal[];
}

/** Where a quest goal is: a person, a gate to another area, an occupied post, or a whole area. */
/** A post is in act I unless `area` says otherwise. */
export type QuestTarget = { npc: string } | { gate: string } | { post: number; area?: string } | { area: string };

export interface QuestGoal {
  text: T;
  /** The way there in words: region and landmarks. */
  where: T;
  at: QuestTarget;
  /** Shown only while this holds (a step that follows another). */
  if?: Cond;
  /** Ticked off once this holds. */
  done?: Cond;
}

export interface QuestDef {
  id: string;
  name: T;
  main: boolean;
  stages: QuestStage[];
  /** Flag value at which the quest is done. */
  done: number;
  /** Moves the quest on by itself once a condition holds (e.g. both halves of a task done). */
  auto?: { from: number; if: Cond; to: number }[];
}

export interface BerufungDef {
  id: string;
  name: T;
  about: T;
  /** Raid class tree this calling starts in. */
  tree: Category;
  /** Start items given once when the calling is chosen. */
  items: string[];
}

export interface CompanionDef {
  /** Retainer id (game/follower.ts) and npc id at the same time. */
  id: string;
  name: T;
  /** Loyalty change per decision flag value: flag -> value -> change. */
  likes: Record<string, Record<number, number>>;
}

/** Gate between two areas: standing on (x, y) leads to `to`, arriving at its gate back to here. */
export interface GateDef {
  x: number;
  y: number;
  to: string;
  name: T;
  /** Closed until this holds (for the one who leads the party). */
  if?: Cond;
  closed?: T;
}

export interface NpcSpot {
  id: string;
  x: number;
  y: number;
  /** Present only while this holds (for the solo player or the host). */
  if?: Cond;
}

/** Per-area state that outlives a visit: opened chests, beaten bosses, freed posts, fired wires. */
export interface AreaMemory {
  solved: string[];
  looted: string[];
  defeated: string[];
}

export interface StoryState {
  v: 1;
  area: string;
  flags: Record<string, number>;
  rep: Record<Faction, number>;
  berufung?: string;
  companion?: { id: string; loyalty: number; tactic: Tactic };
  stamps: string[];
  areas: Record<string, AreaMemory>;
}
