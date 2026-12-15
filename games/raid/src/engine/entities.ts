// Runtime entities of a mission. Plain data; behaviour lives in world.ts and ai.ts.

import type { Element } from "../game/content/spells";
import type { EnemyDef } from "../game/content/enemies";
import type { ItemInstance } from "../save/schema";

export type Dir = "s" | "se" | "e" | "ne" | "n" | "nw" | "w" | "sw";
export type Anim = "idle" | "walk" | "attack" | "cast" | "hit" | "dead";

export interface Status {
  slowV: number;
  slowT: number;
  stunT: number;
  burnDps: number;
  burnT: number;
  poisonDps: number;
  poisonT: number;
  frogT: number;
  confuseT: number;
  fearT: number;
  rootT: number;
  markV: number;
  markT: number;
  weakV: number;
  weakT: number;
}

export const newStatus = (): Status => ({
  slowV: 0, slowT: 0, stunT: 0, burnDps: 0, burnT: 0, poisonDps: 0, poisonT: 0,
  frogT: 0, confuseT: 0, fearT: 0, rootT: 0, markV: 0, markT: 0, weakV: 0, weakT: 0,
});

export interface ActiveBuff {
  id: string;
  t: number;
  dmg?: number;
  speed?: number;
  armor?: number;
  atkspd?: number;
  leech?: number;
  crit?: number;
  thorns?: number;
  loot?: number;
  regen?: number;
  invuln?: boolean;
  dodge?: number;
  stealth?: boolean;
}

export interface Actor {
  id: number;
  team: 0 | 1;
  kind: "player" | "enemy" | "summon";
  x: number;
  y: number;
  vx: number; // knockback velocity
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  dir: Dir;
  anim: Anim;
  animT: number;
  animRate?: number; // stretches or speeds up the current animation (1 = normal)
  sprite: string;
  scale: number;
  tint?: string;
  alpha?: number;
  st: Status;
  shield: number;
  shieldT: number;
  invulnT: number;
  hitFlash: number;
  dead: boolean;
  deadT: number;
  // enemies and summons
  def?: EnemyDef;
  key?: string; // fixed map key for bosses and elites
  section: number;
  aggro: boolean;
  cd: number;
  windup: number;
  windupKind?: string;
  target?: { x: number; y: number };
  moveIdx: number;
  phase: number;
  life?: number; // summons expire
  owner?: number; // summons: id of the hero that called them (co-op)
  ranged?: boolean;
  homeX: number;
  homeY: number;
  lastHitBy?: number;
  /** The last hit was a melee blow (plunder legendary). */
  lastMelee?: boolean;
  sndT?: number; // world time of the last pain sound (bosses)
  dotSndT?: number; // world time of the last burn/poison tick sound (heroes)
  /** Enchanted elite: its trait and aura colour (sent to co-op guests). */
  champion?: string;
  /** Name of a named ringleader (side quest). */
  title?: string;
  /** Frenzied elite below half health. */
  frenzy?: boolean;
  /** Arsonist elite: time until its next fire patch. */
  fireT?: number;
  aura?: string;
  /** World time until which a shield guard's guard stays broken. */
  guardT?: number;
  /** New-world mechanics: counter stance until this world time (melee hits are parried). */
  stanceT?: number;
  /** Flying or burrowed boss: cannot be hit. */
  hidden?: boolean;
  /** Mummies get up once; downT is the time left lying down (also a felled escort). */
  revived?: boolean;
  downT?: number;
  /** The caravan or pilgrim of an escort mission. */
  escort?: boolean;
  /** Escort: rolling speed (eases in and out) and heading in world radians. */
  escortV?: number;
  escortH?: number;
  /** Rest of a caravan: walks this many tiles back in the lead cart's tracks, cannot be hit. */
  follow?: number;
  /** A hero's hired retainer (follower.ts): stays, fights, gets back up. */
  retainer?: boolean;
  /** Pikes in formation: the spot in the line this soldier walks to, until the line breaks. */
  formed?: boolean;
  formX?: number;
  formY?: number;
  /** World time until which a broken formation does not form again. */
  formBreakT?: number;
  /** Put to flight when its captain fell (morale); pays half its coins. */
  routed?: boolean;
  /** Attack tempo factor (weekly trial "forced march"). */
  haste?: number;
}

export interface Projectile {
  /** Ricochet legendary: bounces left to the next enemy. */
  bounce?: number;
  /** Damage kept per bounce (ricochet legendary 0.8, chain arrows 1). */
  bounceMul?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  team: 0 | 1;
  dmg: number;
  pierce: number;
  hit: Set<number>;
  life: number;
  r: number;
  sprite: string; // proj_<x> base or fx base
  el: Element;
  explode?: number;
  slow?: number;
  slowDur?: number;
  stun?: number;
  knock?: number;
  dot?: { dps: number; dur: number };
  lob?: { t: number; dur: number; tx: number; ty: number; sx: number; sy: number };
  split?: number;
  heal?: number;
  fromSpell?: boolean;
  tick?: { every: number; t: number; radius: number }; // ball lightning
  source?: number;
  isArrow?: boolean;
  /** Trail colour of an upgraded hero arrow. */
  tint?: string;
  crit?: boolean;
}

export interface Pickup {
  x: number;
  y: number;
  kind: "taler" | "item" | "arrows" | "food" | "splitter";
  amount: number;
  item?: ItemInstance;
  t: number;
  z: number;
  vz: number;
}

export interface Zone {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  team: 0 | 1;
  dmg: number;
  every: number;
  tick: number;
  el: Element;
  slow?: number;
  heal?: number;
  armor?: number;
  stun?: number;
  confuse?: boolean;
  delay: number; // telegraphed rains wait first
  hits: number; // ticks done
  maxHits: number;
  fx: string;
  knock?: number;
  frog?: boolean;
  root?: boolean;
  mark?: number;
  weaken?: number;
  fear?: boolean;
  statusDur?: number;
  owner?: number; // hero id of the caster (co-op: leech and kill credit)
}

export interface Totem {
  x: number;
  y: number;
  t: number;
  dur: number;
  team: 0 | 1;
  kind: "turret" | "heal" | "pulse" | "taunt";
  dmg: number;
  radius: number;
  every: number;
  tick: number;
  el: Element;
  heal: number;
}

export interface Trap {
  x: number;
  y: number;
  r: number;
  dmg: number;
  team: 0 | 1;
  root?: boolean;
  stun?: number;
  dur: number;
  t: number;
  el: Element;
}

export interface Telegraph {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  kind: "circle" | "line";
  dx?: number;
  dy?: number;
  len?: number;
  color?: string;
}

export interface Fx {
  x: number;
  y: number;
  z: number;
  key: string; // fx_<name> base: frames _0.._4
  t: number;
  dur: number;
  scale: number;
  ground?: boolean;
}

export interface FloatText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  t: number;
  big?: boolean;
}

export interface MapObj {
  key: string;
  ch: string;
  x: number;
  y: number;
  state: number; // gate 0 closed / 1 open, lever 0/1, chest 0/1, crate hp, plate pressed, checkpoint active
  t: number;
  hp: number;
  dir?: [number, number];
  variant: number;
}
