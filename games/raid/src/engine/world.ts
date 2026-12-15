// Mission simulation: map state, actors, combat, pickups, traps, puzzles and checkpoints.
// Rendering reads this state; the game layer listens to `events` to update the profile
// and trigger saves.

import { RIVAL_KEY, rivalOf } from "../game/content/rivals";
import { withMod } from "../game/content/spellmods";
import { AFFIXES, AFFIX_LIST, ENEMIES, HP_TUNING, type Affix, type EnemyDef } from "../game/content/enemies";
import type { MissionDef } from "../game/content/missions";
import { SPELLS, bowSkill, scaled, talentRank, type Element, type TalentKey } from "../game/content/spells";
import type { ItemInstance, MissionState, ProfileData } from "../save/schema";
import { CAST_LOCK, missionPower, slotUnlocked, SPELL_SLOTS, statMultiplier } from "../game/progression";
import { effectiveRes, heroStats, type HeroStats, type WeaponLook } from "../game/stats";
import { RARITY_COLORS } from "../game/content/items";
import { missionDone, rollItem, rollRarity } from "../game/profile";
import { mulberry32, type Rng } from "../game/rng";
import {
  BLOCKING,
  ENEMY_CHARS,
  WALKABLE_GROUND,
  bfs,
  baseWalkable,
  parseMap,
  type MapDef,
  type ParsedMap,
} from "./map";
import {
  newStatus,
  type ActiveBuff,
  type Actor,
  type Dir,
  type FloatText,
  type Fx,
  type MapObj,
  type Pickup,
  type Projectile,
  type Telegraph,
  type Totem,
  type Trap,
  type Zone,
} from "./entities";
import { updateEnemy, updateSummon } from "./ai";
import { Mechanics } from "./mechanics";
import { Extras, type WorldOpts } from "./extras";
import { StoryWorld, TALK_R } from "./story";
import { updateRetainer } from "./ai";
import { castSpell } from "./spellcast";
import { movesetOf, rangedKind, weaponKind, type Strike, type StrikeShape, type WeaponKind } from "../game/content/movesets";

/** The visible trail of a melee strike (drawn by the renderer, sent to co-op guests). */
export interface AttackFx {
  t: number;
  dur: number;
  dir: number;
  arc: number;
  /** Reach; for a slam the distance of the impact centre. */
  range: number;
  color: string;
  shape: StrikeShape;
  side: 1 | -1;
  radius: number;
  /** Upgrade look: rarity rim, element glow and level, reforge stage (see WeaponLook). */
  rarity?: string;
  el?: string;
  elLv?: number;
  forge?: number;
}

/** The weapon motion of the current strike, for drawing the held weapon and the hero's pose. */
export interface Swing {
  kind: WeaponKind;
  shape: StrikeShape;
  side: 1 | -1;
  dir: number;
  /** Seconds of wind-up before the blow lands, then seconds the blow plays. */
  windup: number;
  dur: number;
  /** Seconds since the strike started. */
  t: number;
  color: string;
  /** Alternating hand for daggers and fists. */
  hand: 1 | -1;
  /** Item rarity: picks the metal the weapon is drawn in (rust, steel, silver, gold). */
  rarity?: string;
  /** Item id, for legendary weapons with their own painting. */
  def?: string;
}

/** A strike that is winding up and lands when t runs out. */
interface PendingStrike {
  t: number;
  strike: Strike;
  ang: number;
  finisher: boolean;
}

/** Longest simulation step; a longer frame is split (see World.advance). */
// HerpDerp v6 deviation: variable frames split into steps of at most 1/60 s instead of a fixed
// 30 Hz tick with interpolation; co-op snapshots and game logic are built on these steps.
export const MAX_STEP = 1 / 60;

/** Enemies further than this (tiles, per axis) from every hero sleep until one comes close. */
export const SLEEP_R = 40;
/** Open land co-op: heroes further than LEASH_R tiles from the host return after LEASH_WAIT s. */
export const LEASH_R = 60;
export const LEASH_WAIT = 5;
/** Open land co-op: everyone has to be this close to the castle gate. */
export const GATE_R = 6;
/** Map fog: one bit per FOG_CELL x FOG_CELL tiles, uncovered within FOG_R tiles of a hero. */
export const FOG_CELL = 2;
export const FOG_R = 13;
/** Walking speed while carrying a crate. */
export const CARRY_SPEED = 0.8;

export interface InputFrame {
  mx: number; // movement -1..1 in world axes
  my: number;
  aimX: number; // world point
  aimY: number;
  attack: boolean;
  shoot: boolean;
  dodge: boolean;
  potion: boolean;
  interact: boolean;
  /** Interact held down: keeps pulling the crate next to the hero, one tile at a time. */
  grab: boolean;
  /** LMB pressed this frame / held (without Shift): click-to-move, attack or use. */
  click: boolean;
  hold: boolean;
  spell: boolean[]; // one per spell slot
}

type Order =
  | { kind: "move"; x: number; y: number }
  | { kind: "attack"; target: Actor }
  | { kind: "use"; obj: MapObj }
  | { kind: "talk"; id: string; x: number; y: number };

export interface WorldEvents {
  /** pid: the player who picked it up ("local" for this browser's hero). */
  loot(item: ItemInstance, pid: string): void;
  currency(taler: number, splitter: number, pid: string): void;
  xp(amount: number): void;
  kill(enemy: Actor): void;
  checkpoint(state: MissionState): void;
  complete(summary: CompleteSummary): void;
  failed(): void;
  heroDied(livesLeft: number, pid: string): void;
  bossKilled(enemy: Actor): void;
  /** personal: meant only for the current hero's player (co-op). */
  message(text: string, kind?: "info" | "warn" | "good" | "boss", personal?: boolean): void;
  sound(name: string, x?: number, y?: number): void;
  secret(): void;
  /** Story areas: a hero asks to talk to someone (pid as in loot). */
  talk?(npc: string, pid: string): void;
  /** Story areas: the party stands on a gate to another area. */
  gate?(to: string): void;
  /** Open land: an occupied post was freed (index into MapDef.posts). */
  postFreed?(index: number): void;
  /** A chest was opened (counted for the whole party at once). */
  chest?(): void;
  /** A troop broke and fled (counted for the whole party at once). */
  rout?(): void;
}

export interface CompleteSummary {
  sideGoals: string[];
  kills: number;
  chests: number;
  time: number;
  deaths: number;
}

export const DIR8: Dir[] = ["e", "se", "s", "sw", "w", "nw", "n", "ne"];

/** Screen direction for a world-space step (iso projection, eight sectors). */
export function dirOf(dx: number, dy: number, fallback: Dir): Dir {
  const sx = dx - dy;
  const sy = (dx + dy) / 2;
  if (Math.hypot(sx, sy) < 1e-4) return fallback;
  const a = Math.atan2(sy, sx);
  return DIR8[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

const SUMMON_SPRITES: Record<string, { sprite: string; scale: number; tint?: string; alpha?: number }> = {
  spirit: { sprite: "goose", scale: 0.8, tint: "#7fd0ff", alpha: 0.75 },
  villager: { sprite: "peasant", scale: 1, tint: "=#9ad870" },
  golem: { sprite: "cavetroll", scale: 0.8, tint: "#9aa0aa" },
  decoy: { sprite: "", scale: 1, alpha: 0.55 },
  wolf: { sprite: "wolf", scale: 1, tint: "#a8d8ff", alpha: 0.8 },
  skeleton: { sprite: "totentaenzer", scale: 1 },
  wisp: { sprite: "chicken", scale: 0.7, tint: "#fff1a0", alpha: 0.8 },
  goblin: { sprite: "angryGoose", scale: 0.85 },
  sword: { sprite: "goose", scale: 0.7, tint: "#d0d6e0", alpha: 0.8 },
  angel: { sprite: "hildegard", scale: 0.9, tint: "#fff6c8", alpha: 0.75 },
  wyrm: { sprite: "wyrm", scale: 1.3 },
};

/** Neutral input: a hero that stands still (paused player, guest between messages). */
export function noSpells(): boolean[] {
  return Array(SPELL_SLOTS).fill(false);
}

export function idleInput(x = 0, y = 0): InputFrame {
  return { mx: 0, my: 0, aimX: x + 1, aimY: y + 1, attack: false, shoot: false, dodge: false, potion: false, interact: false, grab: false, click: false, hold: false, spell: noSpells() };
}

/**
 * Everything one hero owns in a mission. Single player has one slot; in co-op the host's world
 * holds one per player. The World's hero fields (hero, stats, buffs, cooldowns …) read and write
 * the current slot, so the combat code stays the same for every hero.
 */
export class HeroSlot {
  input: InputFrame = idleInput();
  buffs: ActiveBuff[] = [];
  cooldowns: number[] = Array(SPELL_SLOTS).fill(0);
  /** Time left of the short lock after a cast (CAST_LOCK). */
  castLock = 0;
  attackCd = 0;
  shootCd = 0;
  dodgeCd = 0;
  dodgeT = 0;
  dodgeDir = { x: 0, y: 0 };
  potionCd = 0;
  combo = 0;
  comboT = 0;
  /** Melee hits counted for the "every third hit is critical" legendary. */
  relicHits = 0;
  arrows = 40;
  respawnT = 0;
  regenAcc = 0;
  lastAim = { x: 1, y: 0 };
  /** Crate the hero carries above the head, or null. */
  carry: MapObj | null = null;
  /** Last walking direction, so a crate is set down in front of the hero. */
  face = { x: 1, y: 0 };
  order: Order | null = null;
  path: Int32Array | null = null;
  pathKey = -1;
  pathT = 0;
  orderBest = Infinity;
  orderStuck = 0;
  attackFx: AttackFx | null = null;
  pending: PendingStrike | null = null;
  swing: Swing | null = null;
  /** Movement is slowed while a strike plays out. */
  strikeT = 0;
  strikeMove = 1;
  /** Bow draw 0..1 while the shoot button is held. */
  charge = 0;
  /** Kill streak: kills in quick succession build up a rush. */
  streak = 0;
  streakT = 0;
  /** Element of the last damaging skill (for the Element Swap talent). */
  lastEl: Element | null = null;

  constructor(
    readonly pid: string,
    public profile: ProfileData,
    public actor: Actor,
    public stats: HeroStats,
  ) {}
}

// Bows fire while the button is held, no drawing. Shots per second = bow speed x BOW_RATE
// (x attack speed from the hero), tuned so damage per second matches the old full draw.
const BOW_RATE = 1.27;

export class World {
  readonly map: ParsedMap;
  readonly rng: Rng;
  readonly power: number;
  readonly mult: number;
  /** All heroes; slots[0] is this browser's own hero. */
  slots: HeroSlot[] = [];
  /** The slot the hero fields below refer to right now. Outside update() it is the local one. */
  cur!: HeroSlot;
  actors: Actor[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  zones: Zone[] = [];
  totems: Totem[] = [];
  traps: Trap[] = [];
  telegraphs: Telegraph[] = [];
  /** The named ringleader of this mission (side quest), null once gone or when none fits. */
  rivalId: number | null = null;
  fx: Fx[] = [];
  texts: FloatText[] = [];
  objects: MapObj[] = [];
  objByKey = new Map<string, MapObj>();
  solid: Uint8Array; // dynamic blocking objects
  drained = false;
  wallVer = 0; // bumped when a wall opens, so the renderer rebakes the ground only then
  lives = 3;
  checkpoint = 0;
  checkpointPos: { x: number; y: number };
  solved = new Set<string>();
  /** Explored cells of the map (see FOG_CELL); 1 = seen. */
  fog!: Uint8Array;
  fogW = 0;
  fogH = 0;
  looted = new Set<string>();
  defeated = new Set<string>();
  broken = new Set<string>();
  time = 0;
  kills = 0;
  chestsOpened = 0;
  deaths = 0;
  finished = false;
  flow: Int32Array;
  flowT = 0;
  nextId = 1;
  /** Weather, puzzles of the new worlds and random events. */
  mech!: Mechanics;
  /** Morale, formations, siege engine, festival props, retainers, weekly trial (extras.ts). */
  extra!: Extras;
  /** People, gates and water of story areas (story.ts). */
  story!: StoryWorld;
  bossId: number | null = null;
  readonly sectionOf: Int32Array;
  readonly checkpointDist: number[] = [];
  private timers: { t: number; fn: () => void }[] = [];
  /** Co-op host: new fx and texts since the last snapshot, so guests see them too. */
  netLog: { fx: Fx[]; texts: FloatText[] } | null = null;

  // Hero fields of the current slot.
  get local(): HeroSlot { return this.slots[0]; }
  get hero(): Actor { return this.cur.actor; }
  get profile(): ProfileData { return this.cur.profile; }
  get stats(): HeroStats { return this.cur.stats; }
  set stats(v: HeroStats) { this.cur.stats = v; }
  get buffs(): ActiveBuff[] { return this.cur.buffs; }
  set buffs(v: ActiveBuff[]) { this.cur.buffs = v; }
  get cooldowns(): number[] { return this.cur.cooldowns; }
  get attackCd() { return this.cur.attackCd; }
  set attackCd(v) { this.cur.attackCd = v; }
  get shootCd() { return this.cur.shootCd; }
  set shootCd(v) { this.cur.shootCd = v; }
  get dodgeCd() { return this.cur.dodgeCd; }
  set dodgeCd(v) { this.cur.dodgeCd = v; }
  get dodgeT() { return this.cur.dodgeT; }
  set dodgeT(v) { this.cur.dodgeT = v; }
  get dodgeDir() { return this.cur.dodgeDir; }
  set dodgeDir(v) { this.cur.dodgeDir = v; }
  get potionCd() { return this.cur.potionCd; }
  set potionCd(v) { this.cur.potionCd = v; }
  get combo() { return this.cur.combo; }
  set combo(v) { this.cur.combo = v; }
  get comboT() { return this.cur.comboT; }
  set comboT(v) { this.cur.comboT = v; }
  get arrows() { return this.cur.arrows; }
  set arrows(v) { this.cur.arrows = v; }
  get respawnT() { return this.cur.respawnT; }
  set respawnT(v) { this.cur.respawnT = v; }
  get regenAcc() { return this.cur.regenAcc; }
  set regenAcc(v) { this.cur.regenAcc = v; }
  get lastAim() { return this.cur.lastAim; }
  set lastAim(v) { this.cur.lastAim = v; }
  get carry() { return this.cur.carry; }
  set carry(v) { this.cur.carry = v; }
  get order() { return this.cur.order; }
  set order(v) { this.cur.order = v; }
  private get path() { return this.cur.path; }
  private set path(v) { this.cur.path = v; }
  private get pathKey() { return this.cur.pathKey; }
  private set pathKey(v) { this.cur.pathKey = v; }
  private get pathT() { return this.cur.pathT; }
  private set pathT(v) { this.cur.pathT = v; }
  private get orderBest() { return this.cur.orderBest; }
  private set orderBest(v) { this.cur.orderBest = v; }
  private get orderStuck() { return this.cur.orderStuck; }
  private set orderStuck(v) { this.cur.orderStuck = v; }
  get attackFx() { return this.cur.attackFx; }
  set attackFx(v) { this.cur.attackFx = v; }

  /** Runs fn with `s` as the current hero. */
  withSlot<T>(s: HeroSlot, fn: () => T): T {
    const prev = this.cur;
    this.cur = s;
    try {
      return fn();
    } finally {
      // Zones cast just now belong to this hero.
      for (const z of this.zones) if (z.team === 0 && z.owner === undefined) z.owner = s.actor.id;
      this.cur = prev;
    }
  }

  slotOf(a: Actor | undefined | null): HeroSlot | undefined {
    if (!a || a.kind !== "player") return undefined;
    return this.slots.find((s) => s.actor === a);
  }

  slotByPid(pid: string): HeroSlot | undefined {
    return this.slots.find((s) => s.pid === pid);
  }

  /** Living hero closest to a point that enemies can see (not hidden by stealth). */
  nearestHero(x: number, y: number, visibleOnly = true): Actor | null {
    let best: Actor | null = null;
    let bd = Infinity;
    for (const s of this.slots) {
      const a = s.actor;
      if (a.dead || (visibleOnly && this.hasBuff("stealth", s))) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  /** Distance from a point to the closest hero, alive or not (sounds, arrow slits). */
  heroDist(x: number, y: number): number {
    let bd = Infinity;
    for (const s of this.slots) bd = Math.min(bd, Math.hypot(s.actor.x - x, s.actor.y - y));
    return bd;
  }

  /** Heroes standing within r of a point. */
  heroesNear(x: number, y: number, r: number): HeroSlot[] {
    return this.slots.filter((s) => !s.actor.dead && Math.hypot(s.actor.x - x, s.actor.y - y) < r);
  }

  /** Runs fn after `delay` seconds of game time (pauses with the game). */
  later(delay: number, fn: () => void) {
    const slot = this.cur;
    this.timers.push({ t: delay, fn: () => this.withSlot(slot, fn) });
  }

  constructor(
    def: MapDef,
    readonly mission: MissionDef,
    readonly difficulty: number,
    profile: ProfileData,
    readonly events: WorldEvents,
    resume: MissionState | null,
    readonly seed = (Math.random() * 2 ** 32) >>> 0,
    /** Co-op: heroes expected at the start. Enemies get tougher and the team more lives. */
    readonly party = 1,
    /** Weekly trial hardships, the running festival, guest mode (extras.ts). */
    opts: WorldOpts = {},
  ) {
    this.extra = new Extras(this, opts);
    this.map = parseMap(def);
    this.rng = mulberry32(seed);
    this.power = missionPower(mission.tier, difficulty);
    this.mult = statMultiplier(this.power);
    this.solid = new Uint8Array(this.map.w * this.map.h);
    this.flow = new Int32Array(this.map.w * this.map.h).fill(-1);
    this.checkpointPos = { ...this.map.start };

    // Sections: how many checkpoints lie closer to the start than a tile. Used to skip
    // enemies of cleared sections when a mission resumes at a checkpoint.
    const dist = bfs(this.map, this.map.start, (x, y) => this.staticPassable(x, y));
    const cps = this.map.objects.filter((o) => /[1-9]/.test(o.ch)).sort((a, b) => +a.ch - +b.ch);
    for (const c of cps) this.checkpointDist.push(dist[c.y * this.map.w + c.x]);
    this.sectionOf = dist;

    this.lives = 3 + Math.max(0, party - 1);
    for (const o of this.map.objects) this.spawnObject(o.ch, o.key, o.x, o.y);
    const stats = heroStats(profile);
    this.cur = new HeroSlot("local", profile, this.makeHero(stats, profile), stats);
    this.cur.arrows += stats.startArrows;
    this.slots.push(this.cur);
    this.actors.push(this.hero);
    this.mech = new Mechanics(this);

    this.fogW = Math.ceil(this.map.w / FOG_CELL);
    this.fogH = Math.ceil(this.map.h / FOG_CELL);
    this.fog = new Uint8Array(this.fogW * this.fogH);
    if (resume) this.applyResume(resume);
    if (resume?.fog) this.loadFog(resume.fog);
    // A freed camp stays freed: its foes do not come back on the next visit.
    this.map.def.posts?.forEach((p, i) => {
      if (!this.solved.has(`post${i}`)) return;
      this.actors = this.actors.filter((a) => a.kind !== "enemy" || a.def?.behavior === "boss" || Math.hypot(a.x - p.x - 0.5, a.y - p.y - 0.5) > p.r);
    });
    this.mech.resume(this.solved);
    this.mech.spawnEscort();
    this.story = new StoryWorld(this, opts.npcs ?? []);
    if (!this.solved.has(RIVAL_KEY) && !def.story) this.spawnRival();
    this.map.def.posts?.forEach((p, i) => this.solved.has(`post${i}`) && this.raiseFlags(p));
    this.extra.setup();
    this.computeFlow();
  }

  // ---------- setup ----------

  /** Side quest of every mission: a named ringleader somewhere in the middle of the map. */
  private spawnRival() {
    const cands = this.actors.filter((a) => a.kind === "enemy" && !a.key && !a.champion && !a.escort
      && a.def && !["boss", "critter", "siege", "summoner"].includes(a.def.behavior));
    if (cands.length < 4) return;
    const d = (a: Actor) => this.sectionOf[Math.floor(a.y) * this.map.w + Math.floor(a.x)];
    cands.sort((a, b) => d(a) - d(b));
    const a = cands[Math.floor(cands.length * 0.6)];
    const r = rivalOf(this.mission);
    this.makeChampion(a, r.affix);
    a.maxHp *= 1.6;
    a.hp = a.maxHp;
    a.scale *= 1.08;
    a.title = r.name;
    this.rivalId = a.id;
  }

  /** Side quests of this map and how far along they are (shown in the HUD). */
  sideQuests(): { id: string; text: { de: string; en: string }; done: boolean }[] {
    const out: { id: string; text: { de: string; en: string }; done: boolean }[] = [];
    if (this.rivalId !== null || this.solved.has(RIVAL_KEY)) {
      const r = rivalOf(this.mission);
      const done = this.solved.has(RIVAL_KEY);
      out.push({ id: "rival", text: { de: `${r.name} besiegen`, en: `Defeat ${r.name}` }, done });
    }
    const chests = this.objects.filter((x) => x.ch === "C");
    if (chests.length) {
      const n = chests.filter((x) => x.state === 1).length;
      out.push({ id: "all_chests", text: { de: `Alle Truhen öffnen (${n}/${chests.length})`, en: `Open every chest (${n}/${chests.length})` }, done: n === chests.length });
    }
    if (this.objects.some((x) => x.ch === "M")) {
      out.push({ id: "scrap", text: { de: "Kartenfetzen finden", en: "Find the map scrap" }, done: this.objects.some((x) => x.ch === "M" && x.state === 9) });
    }
    const cages = this.objects.filter((o) => o.ch === "X");
    if (cages.length) {
      const n = cages.filter((o) => o.state === 9).length;
      out.push({ id: "freed", text: { de: `Gefangene befreien (${n}/${cages.length})`, en: `Free the prisoners (${n}/${cages.length})` }, done: n === cages.length });
    }
    out.push({ id: "no_death", text: { de: "Ohne Niederlage", en: "No defeat" }, done: this.deaths === 0 });
    return out;
  }

  private staticPassable(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
    const i = y * this.map.w + x;
    if (this.map.wall[i] && this.map.wall[i] !== "cracked") return false;
    return WALKABLE_GROUND.has(this.map.ground[i]) || this.map.ground[i] === "water";
  }

  private sectionAt(x: number, y: number): number {
    const d = this.sectionOf[Math.floor(y) * this.map.w + Math.floor(x)];
    if (d < 0) return 0;
    return this.checkpointDist.filter((c) => c >= 0 && c < d).length;
  }

  private spawnObject(ch: string, key: string, x: number, y: number) {
    const enemy = (this.map.def.enemies?.[ch]) ?? ENEMY_CHARS[ch];
    if (enemy) {
      this.spawnEnemy(enemy, x + 0.5, y + 0.5, ch === "k" || ch === "R" ? key : undefined);
      return;
    }
    if (ch === "B") {
      const id = this.map.def.boss ?? "boss_reeve";
      this.spawnEnemy(id, x + 0.5, y + 0.5, key);
      return;
    }
    const o: MapObj = { key, ch, x, y, state: 0, t: 0, hp: 1, variant: Math.floor(this.rng() * 4) };
    if (ch === "c" || ch === "b") o.hp = ch === "b" ? 2 : 1;
    if (ch === "I") o.hp = 1;
    if (ch === "A") {
      // Arrow slits shoot towards the first open neighbour.
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][]) {
        if (baseWalkable(this.map, x + dx, y + dy)) {
          o.dir = [dx, dy];
          break;
        }
      }
      o.t = this.rng() * 2;
    }
    if (ch === "^" || ch === "*") o.t = ((x + y) % 3) * 0.8;
    this.objects.push(o);
    this.objByKey.set(key, o);
    if (BLOCKING.has(ch) || ch === "c") this.solid[y * this.map.w + x] = 1;
  }

  spawnEnemy(id: string, x: number, y: number, key?: string): Actor | null {
    const def = ENEMIES[id];
    if (!def) return null;
    const hpMul = this.mult * (1 + 0.3 * this.difficulty) * (1 + 0.6 * Math.max(0, this.party - 1)) * HP_TUNING[def.behavior]
      * (this.extra?.has("tough") ? 1.4 : 1);
    const a: Actor = {
      id: this.nextId++,
      team: 1,
      kind: "enemy",
      x,
      y,
      vx: 0,
      vy: 0,
      r: def.radius,
      hp: def.hp * hpMul,
      maxHp: def.hp * hpMul,
      speed: def.speed,
      dmg: def.dmg * this.mult * (1 + 0.2 * this.difficulty),
      dir: "s",
      anim: "idle",
      animT: this.rng() * 2,
      sprite: def.sprite,
      scale: def.scale ?? 1,
      tint: def.tint,
      st: newStatus(),
      shield: 0,
      shieldT: 0,
      invulnT: 0,
      hitFlash: 0,
      dead: false,
      deadT: 0,
      def,
      key,
      section: this.sectionAt(x, y),
      aggro: false,
      cd: 0.5 + this.rng(),
      windup: 0,
      moveIdx: 0,
      phase: 0,
      homeX: x,
      homeY: y,
    };
    if (this.extra?.has("swift")) {
      a.speed *= 1.3;
      a.haste = 1.3;
    }
    if (def.behavior === "boss") this.bossId = a.id;
    else if (!key && def.behavior !== "siege" && def.behavior !== "critter" && this.rng() < (0.05 + 0.02 * this.difficulty) * (this.extra?.has("elites") ? 4 : 1)) {
      this.makeChampion(a, AFFIX_LIST[Math.floor(this.rng() * AFFIX_LIST.length)]);
    }
    this.actors.push(a);
    return a;
  }

  /** Turns an enemy into an enchanted elite with a glowing aura and one trait. */
  makeChampion(a: Actor, affix: Affix) {
    a.champion = affix;
    a.aura = AFFIXES[affix].color;
    a.maxHp *= 2.2;
    a.hp = a.maxHp;
    a.scale *= 1.15;
    if (affix === "swift") a.speed *= 1.4;
    if (affix === "brutal") a.dmg *= 1.5;
    if (affix === "shielded") a.shield = a.maxHp * 0.3;
  }

  /** Per-frame part of the elite traits that act on their own (arsonist, frenzied). */
  eliteUpdate(a: Actor, dt: number) {
    if (a.champion === "frenzied" && a.hp < a.maxHp * 0.5 && !a.frenzy) {
      a.frenzy = true;
      a.speed *= 1.6;
      this.text(a.x, a.y, "Rasend!", AFFIXES.frenzied.color, true);
    }
    if (a.frenzy) a.cd -= dt;
    if (a.champion === "arsonist" && a.aggro) {
      a.fireT = (a.fireT ?? 2) - dt;
      if (a.fireT <= 0) {
        a.fireT = 3;
        const x = a.x;
        const y = a.y;
        const dmg = a.dmg * 0.5;
        this.telegraphs.push({ x, y, r: 1.4, t: 0, dur: 0.8, kind: "circle", color: AFFIXES.arsonist.color });
        this.timers.push({ t: 0.8, fn: () => {
          this.addFx(x, y, "fx_holyFlame", 1.6, 1, true);
          for (let i = 0; i < 3; i++) this.timers.push({ t: i * 0.5, fn: () => this.areaDamage(x, y, 1.4, dmg, 1, "fire") });
        } });
      }
    }
  }

  /** Damage factor from elite traits: ringleader nearby, armoured front. */
  private eliteDamageMul(t: Actor, from: Actor | undefined, heavy: boolean): number {
    let f = 1;
    if (from?.team === 1 && this.actors.some((l) => l.champion === "leader" && !l.dead && l !== from && Math.hypot(l.x - from.x, l.y - from.y) < 4.5)) f *= 1.25;
    if (t.champion === "armored" && from && !heavy) {
      const facing = dirVec(t.dir);
      const dx = from.x - t.x;
      const dy = from.y - t.y;
      const l = Math.hypot(dx, dy) || 1;
      if ((dx / l) * facing.x + (dy / l) * facing.y > 0.3) f *= 0.4;
    }
    return f;
  }

  private makeHero(stats: HeroStats, profile: ProfileData): Actor {
    return {
      id: this.nextId++,
      team: 0,
      kind: "player",
      x: this.map.start.x,
      y: this.map.start.y,
      vx: 0,
      vy: 0,
      r: 0.4,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      speed: stats.moveSpeed,
      dmg: 0,
      dir: "se",
      anim: "idle",
      animT: 0,
      sprite: heroSprite(profile),
      scale: 1,
      st: newStatus(),
      shield: 0,
      shieldT: 0,
      invulnT: 0,
      hitFlash: 0,
      dead: false,
      deadT: 0,
      section: 0,
      aggro: true,
      cd: 0,
      windup: 0,
      moveIdx: 0,
      phase: 0,
      homeX: 0,
      homeY: 0,
    };
  }

  refreshHeroStats() {
    const quiver = this.stats.startArrows;
    this.stats = heroStats(this.profile);
    // A full quiver bought on the way fills up at once (a fresh start counts it in already).
    if (this.stats.startArrows > quiver) this.arrows = Math.min(99, this.arrows + this.stats.startArrows - quiver);
    const h = this.hero;
    const frac = h.hp / h.maxHp;
    h.maxHp = this.stats.maxHp;
    if (!h.dead) h.hp = Math.max(1, Math.round(frac * this.stats.maxHp));
    h.speed = this.stats.moveSpeed;
    h.sprite = heroSprite(this.profile);
  }

  // ---------- co-op ----------

  /** Adds a hero for another player next to the current spawn point. */
  addPlayer(pid: string, profile: ProfileData): HeroSlot {
    const old = this.slotByPid(pid);
    if (old) this.removePlayer(pid);
    const stats = heroStats(profile);
    const a = this.makeHero(stats, profile);
    const spot = this.spawnSpot(this.checkpointPos.x, this.checkpointPos.y, this.slots.length);
    a.x = spot.x;
    a.y = spot.y;
    a.invulnT = 2;
    const s = new HeroSlot(pid, profile, a, stats);
    s.arrows += stats.startArrows;
    this.slots.push(s);
    this.actors.push(a);
    this.addFx(a.x, a.y, "fx_baldGleam", 0.8, 1.2);
    this.extra?.ensureRetainer(s);
    return s;
  }

  removePlayer(pid: string) {
    const s = this.slotByPid(pid);
    if (!s || s === this.local) return;
    // A player who leaves drops the crate they carried.
    if (s.carry) this.withSlot(s, () => this.dropCarry());
    this.extra.removeSlot(s);
    this.slots = this.slots.filter((x) => x !== s);
    this.actors = this.actors.filter((a) => a !== s.actor && !(a.kind === "summon" && a.owner === s.actor.id));
  }

  /** New gear or level of another player: recompute that hero's stats. */
  setProfile(pid: string, profile: ProfileData) {
    const s = this.slotByPid(pid);
    if (!s) return;
    s.profile = profile;
    this.withSlot(s, () => this.refreshHeroStats());
    this.extra.ensureRetainer(s);
  }

  /** `n` free spots around (x, y), the first on (x, y) itself when that is free. */
  freeSpots(x: number, y: number, n: number): { x: number; y: number }[] {
    const first = this.walkable(x, y, 0.4) ? { x, y } : this.spawnSpot(x, y, 1);
    return Array.from({ length: Math.max(1, n) }, (_, i) => (i === 0 ? first : this.spawnSpot(first.x, first.y, i)));
  }

  /** Sets a hero down at `at` (fast travel): standing still, briefly safe, with a gleam. */
  placeHero(s: HeroSlot, at: { x: number; y: number }) {
    const a = s.actor;
    a.x = at.x;
    a.y = at.y;
    a.vx = a.vy = 0;
    a.invulnT = Math.max(a.invulnT, 1.5);
    this.addFx(a.x, a.y, "fx_baldGleam", 0.8, 1.2);
  }

  /** A free spot around (x, y) so heroes do not spawn inside each other. */
  private spawnSpot(x: number, y: number, n: number): { x: number; y: number } {
    if (n <= 0) return { x, y };
    for (let ring = 1; ring <= 3; ring++) {
      for (let k = 0; k < 8; k++) {
        const ang = ((n + k) / 8) * Math.PI * 2;
        const px = x + Math.cos(ang) * 0.9 * ring;
        const py = y + Math.sin(ang) * 0.9 * ring;
        if (this.walkable(px, py, 0.4)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  private applyResume(s: MissionState) {
    this.checkpoint = s.checkpoint;
    this.lives = Math.max(1, s.lives);
    this.arrows = s.arrows;
    for (const k of s.looted) this.looted.add(k);
    for (const k of s.defeated) this.defeated.add(k);
    for (const k of s.solved) this.solved.add(k);
    // Re-apply solved puzzles and broken walls.
    for (const k of s.solved) {
      if (k.startsWith("wire:")) this.fireWire(+k.slice(5), true, true);
      if (k.startsWith("break:")) this.breakObject(k.slice(6), true);
      if (k.startsWith("lever:")) {
        const key = k.slice(6);
        const o = this.objByKey.get(key);
        if (o) o.state = 1;
        // Levers latch, so their gates are open as well (older story saves kept only the lever).
        (this.map.def.wires ?? []).forEach((w, i) => {
          if (w.mode !== "all" && w.triggers.includes(key) && !this.solved.has(`wire:${i}`)) this.fireWire(i, true, true);
        });
      }
    }
    for (const o of this.objects) {
      if (o.ch === "C" && this.looted.has(o.key)) {
        o.state = 1;
        this.solid[o.y * this.map.w + o.x] = 0;
      }
    }
    // Enemies of cleared sections stay gone, bosses and elites by key.
    this.actors = this.actors.filter(
      (a) => a.kind === "player" || (a.section >= this.checkpoint && !(a.key && this.defeated.has(a.key))),
    );
    if (this.bossId !== null && !this.actors.some((a) => a.id === this.bossId)) this.bossId = null;
    const cp = this.objects.find((o) => o.ch === String(this.checkpoint));
    if (cp) {
      for (const o of this.objects) if (/[1-9]/.test(o.ch) && +o.ch <= this.checkpoint) o.state = 1;
      this.checkpointPos = { x: cp.x + 0.5, y: cp.y + 1.3 };
      this.hero.x = this.checkpointPos.x;
      this.hero.y = this.checkpointPos.y;
      if (!this.walkable(this.hero.x, this.hero.y, this.hero.r)) {
        this.hero.y = cp.y + 0.5;
        this.hero.x = cp.x + 1.5;
      }
    }
    this.hero.hp = Math.min(this.hero.maxHp, Math.max(1, s.hp || this.hero.maxHp));
  }

  missionState(): MissionState {
    return {
      missionId: this.mission.id,
      difficulty: this.difficulty,
      checkpoint: this.checkpoint,
      solved: [...this.solved],
      looted: [...this.looted],
      defeated: [...this.defeated],
      hp: Math.round(this.local.actor.hp),
      lives: this.lives,
      arrows: this.local.arrows,
      fog: this.fogString(),
    };
  }

  // ---------- map fog ----------

  /** Uncovers the map around (x, y); true when something new was seen. */
  reveal(x: number, y: number, r = FOG_R): boolean {
    let changed = false;
    const c0 = Math.max(0, Math.floor((x - r) / FOG_CELL));
    const c1 = Math.min(this.fogW - 1, Math.floor((x + r) / FOG_CELL));
    const r0 = Math.max(0, Math.floor((y - r) / FOG_CELL));
    const r1 = Math.min(this.fogH - 1, Math.floor((y + r) / FOG_CELL));
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        const i = cy * this.fogW + cx;
        if (this.fog[i]) continue;
        const dx = (cx + 0.5) * FOG_CELL - x;
        const dy = (cy + 0.5) * FOG_CELL - y;
        if (dx * dx + dy * dy > r * r) continue;
        this.fog[i] = 1;
        changed = true;
      }
    }
    return changed;
  }

  /** True when the tile has been seen. */
  seen(tx: number, ty: number): boolean {
    return this.fog[Math.floor(ty / FOG_CELL) * this.fogW + Math.floor(tx / FOG_CELL)] === 1;
  }

  /** Fog as base64 bits for the save game. */
  fogString(): string {
    const bytes = new Uint8Array(Math.ceil(this.fog.length / 8));
    for (let i = 0; i < this.fog.length; i++) if (this.fog[i]) bytes[i >> 3] |= 1 << (i & 7);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  loadFog(s: string) {
    try {
      const bin = atob(s);
      for (let i = 0; i < this.fog.length; i++) this.fog[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
    } catch {
      // A broken fog only means the map starts dark again.
    }
  }

  // ---------- geometry ----------

  tileBlocked(tx: number, ty: number, forProjectile = false): boolean {
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return true;
    const i = ty * this.map.w + tx;
    if (this.map.wall[i]) return true;
    if (this.solid[i]) return true;
    if (forProjectile) return false;
    const g = this.map.ground[i];
    if (g === "water") return true;
    return !WALKABLE_GROUND.has(g);
  }

  walkable(x: number, y: number, r: number): boolean {
    const pts = [
      [x - r, y - r],
      [x + r, y - r],
      [x - r, y + r],
      [x + r, y + r],
      [x, y],
    ];
    for (const [px, py] of pts) if (this.tileBlocked(Math.floor(px), Math.floor(py))) return false;
    return true;
  }

  moveActor(a: Actor, dx: number, dy: number) {
    const r = this.bodyR(a);
    if (dx && this.walkable(a.x + dx, a.y, r)) a.x += dx;
    if (dy && this.walkable(a.x, a.y + dy, r)) a.y += dy;
  }

  /**
   * Collision half-width of a body. Every enemy but a boss fits through a gap one tile wide,
   * because the paths enemies follow lead through such gaps (big ones used to stand stuck there).
   */
  bodyR(a: Actor): number {
    const r = a.r * 0.85;
    return a.kind === "enemy" && a.def?.behavior !== "boss" ? Math.min(r, 0.46) : r;
  }

  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d * 3);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tx = Math.floor(x0 + (x1 - x0) * t);
      const ty = Math.floor(y0 + (y1 - y0) * t);
      const k = ty * this.map.w + tx;
      if (this.map.wall[k] || (this.solid[k] && this.objAt(tx, ty)?.ch === "D")) return false;
    }
    return true;
  }

  objAt(x: number, y: number): MapObj | undefined {
    return this.objects.find((o) => o.x === x && o.y === y);
  }

  /** True when an actor is further than SLEEP_R tiles from every hero. */
  asleep(a: Actor, heroes: Actor[]): boolean {
    for (const h of heroes) if (Math.abs(h.x - a.x) < SLEEP_R && Math.abs(h.y - a.y) < SLEEP_R) return false;
    return true;
  }

  /** Distance field towards the nearest living hero (all heroes are sources). */
  computeFlow() {
    const alive = this.slots.filter((s) => !s.actor.dead);
    if (alive.length <= 1) {
      this.flow = bfs(this.map, (alive[0] ?? this.local).actor, (x, y) => !this.tileBlocked(x, y));
      return;
    }
    const m = this.map;
    const dist = new Int32Array(m.w * m.h).fill(-1);
    const q: number[] = [];
    for (const s of alive) {
      const x = Math.floor(s.actor.x);
      const y = Math.floor(s.actor.y);
      if (x < 0 || y < 0 || x >= m.w || y >= m.h || this.tileBlocked(x, y)) continue;
      const i = y * m.w + x;
      if (dist[i] === 0) continue;
      dist[i] = 0;
      q.push(i);
    }
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi];
      const x = i % m.w;
      const y = (i - x) / m.w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
        const j = ny * m.w + nx;
        if (dist[j] >= 0 || this.tileBlocked(nx, ny)) continue;
        dist[j] = dist[i] + 1;
        q.push(j);
      }
    }
    this.flow = dist;
  }

  /**
   * True when a body of radius r can walk the straight line between two points. Sight lines
   * only stop at walls and doors, so water, crates, trees and corners need this check too.
   */
  walkClear(x0: number, y0: number, x1: number, y1: number, r: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d * 3);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.walkable(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r)) return false;
    }
    return true;
  }

  /** Distance field towards a fixed point (an enemy walking back home). */
  flowTo(x: number, y: number): Int32Array {
    return bfs(this.map, { x, y }, (tx, ty) => !this.tileBlocked(tx, ty));
  }

  /** Next step along a flow field, by default the one towards the heroes (around walls). */
  flowStep(a: Actor, field: Int32Array = this.flow): { x: number; y: number } | null {
    const tx = Math.floor(a.x);
    const ty = Math.floor(a.y);
    const here = field[ty * this.map.w + tx];
    if (here < 0) return null;
    let best: { x: number; y: number } | null = null;
    let bestD = here;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= this.map.w || ny >= this.map.h) continue;
      const d = field[ny * this.map.w + nx];
      if (d < 0 || d >= bestD) continue;
      if (dx && dy && (this.tileBlocked(tx + dx, ty) || this.tileBlocked(tx, ty + dy))) continue;
      bestD = d;
      best = { x: nx + 0.5, y: ny + 0.5 };
    }
    return best;
  }

  // ---------- buffs ----------

  /** Strength of a talent of the hero in `slot`: rank × value per rank (0 if not learned). */
  talent(key: TalentKey, slot: HeroSlot = this.cur): number {
    const t = talentRank(slot.profile.skills, key);
    return t.rank * t.per;
  }

  /** Living helpers (summons, not decoys) of a hero. */
  helperCount(slot: HeroSlot = this.cur): number {
    let n = 0;
    for (const a of this.actors) if (a.kind === "summon" && !a.dead && a.owner === slot.actor.id && a.phase !== 1) n++;
    return n;
  }

  /** Blessing from any hero nearby with the talent (the strongest counts, also the hero's own). */
  blessing(slot: HeroSlot = this.cur): number {
    let best = 0;
    for (const o of this.slots) {
      if (o.actor.dead) continue;
      const v = this.talent("blessing", o);
      if (v > best && (o === slot || Math.hypot(o.actor.x - slot.actor.x, o.actor.y - slot.actor.y) < 6)) best = v;
    }
    return best;
  }

  /** Lasting talent bonuses that read like a buff (armor, crit, speed …). */
  private passive(k: keyof ActiveBuff, slot: HeroSlot): number {
    switch (k) {
      case "armor": {
        let v = this.talent("armor", slot) + this.talent("spellSkin", slot) + this.blessing(slot);
        const bone = this.talent("boneArmor", slot);
        if (bone) v += bone * Math.min(4, this.helperCount(slot));
        return v;
      }
      case "dmg": {
        let v = this.blessing(slot);
        const pack = this.talent("pack", slot);
        if (pack) v += pack * Math.min(4, this.helperCount(slot));
        return v;
      }
      case "crit":
        return this.talent("crit", slot);
      case "speed":
        return this.talent("swift", slot);
      case "dodge":
        return this.talent("swift", slot) * 1.2;
      case "regen":
        return talentRank(slot.profile.skills, "spellSkin").rank * 0.005;
      default:
        return 0;
    }
  }

  buffSum<K extends keyof ActiveBuff>(k: K, slot: HeroSlot = this.cur): number {
    let s = this.passive(k, slot);
    for (const b of slot.buffs) {
      const v = b[k];
      if (typeof v === "number") s += v;
    }
    return s;
  }

  hasBuff(k: "invuln" | "stealth", slot: HeroSlot = this.cur): boolean {
    return slot.buffs.some((b) => b[k]);
  }

  addBuff(b: ActiveBuff) {
    this.buffs = this.buffs.filter((x) => x.id !== b.id);
    this.buffs.push(b);
  }

  // ---------- main update ----------

  /** input drives the local hero; other heroes use their slot's input (co-op host). */
  /**
   * Advances by one rendered frame in sub-steps of at most 1/60 s, so movement, collisions and
   * timers behave the same at 30, 60 or 144 fps (HerpDerp v6). One-shot presses (click, dodge,
   * potion, use, spells) count only in the first sub-step.
   */
  advance(dt: number, input: InputFrame) {
    const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6));
    const h = dt / n;
    this.update(h, input);
    if (n === 1) return;
    const rest: InputFrame = { ...input, click: false, dodge: false, potion: false, interact: false, spell: noSpells() };
    for (let i = 1; i < n; i++) this.update(h, rest);
  }

  update(dt: number, input: InputFrame) {
    if (this.finished) return;
    this.time += dt;
    this.local.input = input;
    if (this.timers.length) {
      for (const t of this.timers) t.t -= dt;
      const due = this.timers.filter((t) => t.t <= 0);
      this.timers = this.timers.filter((t) => t.t > 0);
      for (const t of due) t.fn();
    }

    this.flowT -= dt;
    if (this.flowT <= 0) {
      this.computeFlow();
      this.flowT = 0.35;
    }

    for (const slot of [...this.slots]) {
      if (this.finished) break;
      this.withSlot(slot, () => this.updateSlot(dt, slot));
    }

    const heroes = this.slots.map((s) => s.actor);
    for (const a of this.actors) {
      if (a.kind === "player") continue;
      // Far from every hero an enemy that has not noticed anyone sleeps: the open land holds
      // hundreds of them, and only those near a hero cost time.
      if (a.kind === "enemy" && !a.dead && !a.aggro && this.asleep(a, heroes)) continue;
      this.tickStatus(a, dt);
      if (a.dead) {
        a.deadT += dt;
        // Fallen enemies slide away with the blow that felled them.
        if ((a.vx || a.vy) && a.deadT < 0.7) {
          this.moveActor(a, a.vx * dt, a.vy * dt);
          a.vx *= Math.pow(0.01, dt);
          a.vy *= Math.pow(0.01, dt);
        }
        continue;
      }
      this.mech.tickActor(a, dt);
      this.mech.sink(a, dt);
      if (a.kind === "enemy") updateEnemy(this, a, dt);
      else if (a.retainer) updateRetainer(this, a, dt);
      else updateSummon(this, a, dt);
    }
    for (const slot of this.slots) this.withSlot(slot, () => this.tickStatus(slot.actor, dt));
    this.actors = this.actors.filter((a) => !a.dead || a.deadT < 2.2 || a.kind === "player");
    this.separate();

    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateTotems(dt);
    this.updateTraps(dt);
    this.updateObjects(dt);
    if (this.map.def.land) this.updateLand(dt);
    this.story.update(dt);
    this.mech.update(dt);
    this.extra.update(dt);
    this.updatePickups(dt);

    for (const t of this.telegraphs) t.t += dt;
    this.telegraphs = this.telegraphs.filter((t) => t.t < t.dur);
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < f.dur);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < 1.1);
  }

  private updateSlot(dt: number, slot: HeroSlot) {
    const h = this.hero;
    for (const b of this.buffs) b.t -= dt;
    this.buffs = this.buffs.filter((b) => b.t > 0);
    for (let i = 0; i < SPELL_SLOTS; i++) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    slot.castLock = Math.max(0, slot.castLock - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.shootCd = Math.max(0, this.shootCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.potionCd = Math.max(0, this.potionCd - dt);
    this.comboT = Math.max(0, this.comboT - dt);
    if (this.comboT <= 0) this.combo = 0;
    if (this.attackFx) {
      this.attackFx.t -= dt;
      if (this.attackFx.t <= 0) this.attackFx = null;
    }
    slot.strikeT = Math.max(0, slot.strikeT - dt);
    if (slot.swing && (slot.swing.t += dt) > slot.swing.windup + slot.swing.dur + 0.12) slot.swing = null;
    slot.streakT = Math.max(0, slot.streakT - dt);
    if (slot.streakT <= 0) slot.streak = 0;
    if (slot.pending && (h.dead || h.st.stunT > 0)) slot.pending = slot.swing = null;
    if (slot.pending) {
      slot.pending.t -= dt;
      if (slot.pending.t <= 0) {
        const p = slot.pending;
        slot.pending = null;
        this.resolveStrike(p);
      }
    }
    if (h.dead) {
      this.respawnT -= dt;
      h.deadT += dt;
      if (this.respawnT <= 0) this.respawnHero();
    } else {
      this.updateHero(dt, slot.input);
    }
    // Remote input arrives a few times a second: one-shot presses act once.
    if (slot !== this.local) {
      const i = slot.input;
      i.click = i.dodge = i.potion = i.interact = false;
      i.spell = [false, false, false];
    }
  }

  private updateHero(dt: number, input: InputFrame) {
    const h = this.hero;
    const s = this.stats;
    h.invulnT = Math.max(0, h.invulnT - dt);
    h.hitFlash = Math.max(0, h.hitFlash - dt);
    if (h.shieldT > 0) {
      h.shieldT -= dt;
      if (h.shieldT <= 0) h.shield = 0;
    }

    // Regeneration (enchantment and buffs).
    const regen = s.regen + this.buffSum("regen") * h.maxHp;
    if (regen > 0 && h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + regen * dt);

    // Aim.
    const ax = input.aimX - h.x;
    const ay = input.aimY - h.y;
    const al = Math.hypot(ax, ay);
    if (al > 0.1) this.lastAim = { x: ax / al, y: ay / al };

    // Knockback.
    if (h.vx || h.vy) {
      this.moveActor(h, h.vx * dt, h.vy * dt);
      h.vx *= Math.pow(0.02, dt);
      h.vy *= Math.pow(0.02, dt);
      if (Math.hypot(h.vx, h.vy) < 0.2) h.vx = h.vy = 0;
    }

    const stunned = h.st.stunT > 0;
    // Fighting, rolling or casting sets a carried crate down first.
    if (this.carry && (input.attack || input.shoot || input.dodge || input.spell.some(Boolean))) this.putDown();
    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      // Fast burst that eases out, so the roll reads as a push-off and a landing.
      const sp = 7 + 12 * Math.max(0, this.dodgeT / 0.28);
      this.moveActor(h, this.dodgeDir.x * sp * dt, this.dodgeDir.y * sp * dt);
      h.anim = "walk";
      h.animT += dt * 2;
      return;
    }

    let mx = input.mx;
    let my = input.my;
    if (Math.hypot(mx, my) > 0.05) this.order = null; // keys or stick take over
    else {
      const o = this.followOrder(input, dt);
      mx = o.x;
      my = o.y;
    }
    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    const slow = h.st.slowT > 0 ? 1 - h.st.slowV : 1;
    const atk = this.cur.strikeT > 0 ? this.cur.strikeMove : 1;
    const load = this.carry ? CARRY_SPEED : 1;
    const speed = h.speed * (1 + this.buffSum("speed")) * slow * atk * load * this.mech.speedMul(h);
    const rooted = h.st.rootT > 0 || stunned;
    if (!rooted && ml > 0.05) {
      this.moveActor(h, mx * speed * dt, my * speed * dt);
      if (h.anim !== "attack" && h.anim !== "cast") {
        h.anim = "walk";
        h.animRate = undefined;
        h.dir = dirOf(mx, my, h.dir);
      }
      this.cur.face = { x: mx / (ml || 1), y: my / (ml || 1) };
    } else {
      this.mech.sink(h, dt);
      if (h.anim === "walk") h.anim = "idle";
    }
    h.animT += dt;
    if ((h.anim === "attack" || h.anim === "cast" || h.anim === "hit") && h.animT > 0.35 / (h.animRate ?? 1) && !this.cur.pending) {
      h.anim = ml > 0.05 ? "walk" : "idle";
      h.animT = 0;
      h.animRate = undefined;
    }

    if (stunned) return;

    if (input.dodge && this.dodgeCd <= 0) {
      const dx = ml > 0.05 ? mx : this.lastAim.x;
      const dy = ml > 0.05 ? my : this.lastAim.y;
      const l = Math.hypot(dx, dy) || 1;
      this.dodgeDir = { x: dx / l, y: dy / l };
      this.dodgeT = 0.28;
      h.invulnT = Math.max(h.invulnT, 0.32);
      // Rolling cancels a strike that is still winding up and a half-drawn bow.
      this.cur.pending = null;
      this.cur.swing = null;
      this.cur.strikeT = 0;
      this.cur.charge = 0;
      this.dodgeCd = s.dodgeCooldown * (1 - Math.min(0.8, this.buffSum("dodge")));
      this.events.sound("dodge");
      this.addFx(h.x, h.y, "fx_bannerCharge", 0.35, 0.6, true);
      if (s.armorRelic === "smoke") {
        this.areaDamage(h.x, h.y, 2.2, 1, 0, "phys", { stun: 1 });
        this.addFx(h.x, h.y, "fx_corrosiveFog", 0.8, 1.2);
      }
    }

    if (input.potion && this.potionCd <= 0 && h.hp < h.maxHp && this.extra.has("nopotion")) {
      this.potionCd = 3;
      this.events.message("Fastenzeit: kein Heiltrank in dieser Prüfung", "warn", true);
    } else if (input.potion && this.potionCd <= 0 && h.hp < h.maxHp) {
      this.heal(h, h.maxHp * 0.5 * (1 + (s.potionHeal ?? 0)));
      this.potionCd = s.potionCooldown;
      this.events.sound("potion");
      this.addFx(h.x, h.y, "fx_herbHeal", 0.6, 1);
    }

    if (input.attack && this.attackCd <= 0) {
      this.aimAssist();
      this.meleeSwing();
    } else this.updateRanged(dt, input);

    for (let i = 0; i < SPELL_SLOTS; i++) {
      if (!input.spell[i] || this.cooldowns[i] > 0 || this.cur.castLock > 0) continue;
      if (!slotUnlocked(this.profile.level, i)) continue;
      const id = this.profile.loadout[i];
      if (!id) continue;
      const def = SPELLS[id];
      const rank = this.profile.skills[id] ?? 0;
      if (!def || !rank) continue;
      const modded = withMod(def, rank, this.profile.spellMods?.[id]);
      if (castSpell(this, modded, rank, { x: input.aimX, y: input.aimY })) {
        const cd = scaled(modded, rank).cd * (1 - s.cooldown);
        this.cooldowns[i] = cd;
        this.cur.castLock = CAST_LOCK;
        // Bow skills show the bow and its string snap instead of the spell pose.
        h.anim = bowSkill(modded) ? "idle" : "cast";
        h.animT = 0;
        h.animRate = undefined;
        h.dir = dirOf(this.lastAim.x, this.lastAim.y, h.dir);
      }
    }

    if (input.interact) this.interact();
    const c = this.carry;
    if (c) {
      // The carried crate rides along on the hero's tile (for co-op snapshots and plates).
      c.x = Math.floor(h.x);
      c.y = Math.floor(h.y);
    }
    this.touchObjects();
  }

  // ---------- hero actions ----------

  /** Buffs and level: every level adds 3 % damage, so levelling up is felt in every hit. */
  heroDamageMul(): number {
    const bushido = this.stats.armorRelic === "bushido" && this.hero.hp < this.hero.maxHp * 0.5 ? 1.3 : 1;
    return (1 + 0.03 * Math.max(0, this.profile.level - 1)) * (1 + this.buffSum("dmg")) * bushido;
  }

  rollCrit(extra = 0): boolean {
    const c = (this.stats.ench["ench.critical"] ?? 0) * 0.06 + (this.stats.crit ?? 0) + this.buffSum("crit") + extra;
    return this.rng() < c;
  }

  /** Snaps a swing towards an enemy close to the aim direction (soft lock, like most ARPGs). */
  private aimAssist() {
    const h = this.hero;
    const reach = this.stats.melee.range + 1.2;
    const a = this.lastAim;
    let best: Actor | null = null;
    let bd = Infinity;
    for (const e of this.actors) {
      if (e.team !== 1 || e.dead) continue;
      const dx = e.x - h.x;
      const dy = e.y - h.y;
      const d = Math.hypot(dx, dy);
      if (d > reach + e.r || d < 0.01) continue;
      if ((dx * a.x + dy * a.y) / d < 0.77) continue; // within about 40 degrees
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    if (best) this.lastAim = { x: (best.x - h.x) / bd, y: (best.y - h.y) / bd };
  }

  /** Starts the next strike of the weapon's combo chain. */
  meleeSwing() {
    const h = this.hero;
    const m = this.stats.melee;
    const ms = movesetOf(m.def);
    const n = ms.strikes.length;
    this.combo = (this.combo % n) + 1;
    const st = ms.strikes[this.combo - 1];
    const interval = 1 / (m.speed * (1 + this.buffSum("atkspd")));
    this.attackCd = Math.max(interval * st.recover, st.windup + 0.12);
    this.comboT = this.attackCd + 0.45;
    this.cur.strikeT = st.windup + 0.2;
    this.cur.strikeMove = ms.moveMul;
    this.cur.charge = 0;
    h.anim = "attack";
    h.animT = 0;
    h.animRate = ms.animRate * (st.windup > 0 ? 0.7 : 1);
    h.dir = dirOf(this.lastAim.x, this.lastAim.y, h.dir);
    const ang = Math.atan2(this.lastAim.y, this.lastAim.x);
    const p: PendingStrike = { t: st.windup, strike: st, ang, finisher: this.combo === n };
    const swingDur = st.shape === "slam" ? 0.2 : st.shape === "spin" ? 0.3 : st.shape === "thrust" ? 0.16 : 0.22;
    const prevHand = this.cur.swing?.hand ?? -1;
    this.cur.swing = {
      kind: weaponKind(m.def), shape: st.shape, side: st.side, dir: ang, windup: st.windup,
      dur: swingDur / Math.max(0.6, ms.animRate), t: 0, color: m.color, hand: prevHand === 1 ? -1 : 1,
      rarity: this.stats.meleeLook.rarity, def: m.def,
    };
    if (st.windup > 0) {
      this.cur.pending = p;
      if (st.windup >= 0.2) this.events.sound("swing", h.x, h.y);
    } else this.resolveStrike(p);
  }

  /** The blow lands: hit test by shape, damage, knockback, freeze frames and shake. */
  private resolveStrike(p: PendingStrike) {
    const h = this.hero;
    const m = this.stats.melee;
    // Benkei's naginata: the finishing blow sweeps all around.
    const st = m.relic === "sweep" && p.finisher ? { ...p.strike, shape: "spin" as const, reach: Math.max(1, p.strike.reach) } : p.strike;
    const ang = p.ang;
    const ax = Math.cos(ang);
    const ay = Math.sin(ang);
    const range = m.range * st.reach;
    const arc = st.arc ?? m.arc;
    const half = ((arc / 2) * Math.PI) / 180;
    const radius = st.radius ?? 0;

    // Step into the blow, unless an enemy already stands right in front.
    if (st.lunge > 0) {
      const blocked = this.actors.some((e) => e.team === 1 && !e.dead && Math.hypot(e.x - h.x, e.y - h.y) < e.r + 0.9 && (e.x - h.x) * ax + (e.y - h.y) * ay > 0);
      if (!blocked) {
        h.vx += ax * st.lunge * 4;
        h.vy += ay * st.lunge * 4;
      }
    }

    const dur = st.shape === "slam" ? 0.32 : st.shape === "spin" ? 0.26 : st.shape === "thrust" ? 0.16 : 0.2;
    const look = this.stats.meleeLook;
    this.attackFx = {
      t: dur, dur, dir: ang, arc: st.shape === "spin" ? 360 : arc, range, color: m.color, shape: st.shape, side: st.side, radius,
      rarity: look.rarity, el: look.el, elLv: look.elLevel, forge: look.forge,
    };
    this.events.sound(st.sound, h.x, h.y);

    const cx = h.x + ax * range;
    const cy = h.y + ay * range;
    const inside = (dx: number, dy: number, r: number): boolean => {
      const d = Math.hypot(dx, dy);
      switch (st.shape) {
        case "arc":
          return d <= range + r && (d < 0.6 || Math.abs(angleDiff(Math.atan2(dy, dx), ang)) <= half);
        case "thrust": {
          const along = dx * ax + dy * ay;
          const perp = Math.abs(dx * ay - dy * ax);
          return along > -0.3 && along <= range + r && perp <= r + 0.45;
        }
        case "slam":
          return Math.hypot(h.x + dx - cx, h.y + dy - cy) <= radius + r || d < 0.8;
        case "spin":
          return d <= range + r;
      }
    };

    const me = this.stats.meleeEnch;
    let hits = 0;
    let kills = 0;
    let crits = 0;
    for (const e of this.actors) {
      if (e.team !== 1 || e.dead) continue;
      if (!inside(e.x - h.x, e.y - h.y, e.r)) continue;
      hits++;
      const third = m.relic === "every3" && ++this.cur.relicHits % 3 === 0;
      const crit = third || this.rollCrit(st.crit ?? 0);
      if (crit) crits++;
      const dmg = m.damage * this.heroDamageMul() * st.dmg * (crit ? 3 : 1) * (1 + this.talent("meleeDmg"));
      const src = st.shape === "slam" ? { x: cx, y: cy } : h;
      this.damage(e, dmg, {
        from: h,
        el: "phys",
        crit,
        knock: m.knockback * st.knock,
        kx: e.x - src.x,
        ky: e.y - src.y,
        stun: st.stagger || undefined,
        heavy: p.finisher || st.stagger >= 0.3,
        melee: true,
        burn: me["ench.burning"] ? me["ench.burning"] * 4 * this.mult : 0,
        slow: me["ench.freezing"] ? me["ench.freezing"] * 0.12 : 0,
      });
      if (e.dead) kills++;
      this.addFx(e.x, e.y, "fx_hit", 0.22, crit ? 1 : 0.6);
      if (me["ench.chain"] && this.rng() < me["ench.chain"] * 0.1) this.chainLightning(e, m.damage * 0.8, 3, 0);
      if (m.relic === "quake" && p.finisher) this.addFx(e.x, e.y, "fx_creakClatter", 0.4, 1, true);
    }
    if (st.shape === "slam") this.addFx(cx, cy, "fx_slam", 0.4, radius * 0.75, true);
    if (m.relic === "quake" && p.finisher) {
      this.areaDamage(h.x + ax * 1.5, h.y + ay * 1.5, 2.4, m.damage * 0.8 * this.heroDamageMul(), 0, "phys", { stun: 0.6 });
    }
    if (p.finisher) this.relicFinisher(m.relic, h, ax, ay, m.damage * this.heroDamageMul());
    // Objects in reach: crates, barrels, cracked walls, ice, levers.
    for (const o of this.objects) {
      if (inside(o.x + 0.5 - h.x, o.y + 0.5 - h.y, 0.5)) this.hitObject(o, m.damage * st.dmg, "phys");
    }
    if (hits) {
      const kind = weaponKind(m.def);
      this.events.sound(kind === "hammer" || kind === "fist" ? "hit_blunt" : kind === "dagger" || kind === "spear" || st.shape === "thrust" ? "hit_pierce" : "hit_blade");
      if (crits) this.events.sound("crit");
      this.addShake(st.shake + (crits ? 1.5 : 0) + (kills && st.shake ? 1 : 0));
    } else if (st.shape === "slam") this.addShake(st.shake * 0.4);
  }

  /** Every ranged weapon fires while the button is held; the weapon's speed sets the pace. */
  private updateRanged(_dt: number, input: InputFrame) {
    this.cur.charge = 0;
    if (input.shoot && this.shootCd <= 0) this.shoot();
  }

  shoot() {
    const h = this.hero;
    const r = this.stats.ranged;
    const kind = rangedKind(r.def);
    if (this.arrows <= 0) {
      this.shootCd = 0.4;
      this.events.message("Keine Pfeile mehr", "warn", true);
      return;
    }
    this.arrows--;
    // Attack speed (Rapid Fire, Bloodlust, gear) shortens the pause between shots.
    this.shootCd = 1 / (r.speed * (kind === "bow" ? BOW_RATE : 1) * (1 + this.buffSum("atkspd")));
    // No sword swing for a shot: the renderer draws the bow and its string snap instead.
    if (h.anim === "attack") {
      h.anim = "idle";
      h.animRate = undefined;
    }
    h.dir = dirOf(this.lastAim.x, this.lastAim.y, h.dir);
    const re = this.stats.rangedEnch;
    // Bow arrows fly fast and push a little.
    const velMul = kind === "bow" ? 1.2 : 1;
    const knock = kind === "crossbow" ? 1.2 : kind === "bow" ? 0.6 : undefined;
    const multi = re["ench.multishot"] && this.rng() < re["ench.multishot"] * 0.15;
    const angles = multi ? [-0.2, 0, 0.2] : [0];
    const base = Math.atan2(this.lastAim.y, this.lastAim.x);
    if (kind === "crossbow") {
      // Recoil: the heavy bolt shoves the shooter back a little.
      h.vx -= this.lastAim.x * 2.4;
      h.vy -= this.lastAim.y * 2.4;
      this.addShake(2.5);
    }
    for (const off of angles) {
      const a = base + off + (kind === "shortbow" ? (this.rng() - 0.5) * 0.1 : 0);
      const crit = this.rollCrit();
      this.projectiles.push({
        x: h.x + Math.cos(a) * 0.5,
        y: h.y + Math.sin(a) * 0.5,
        vx: Math.cos(a) * r.projectileSpeed * velMul,
        vy: Math.sin(a) * r.projectileSpeed * velMul,
        team: 0,
        dmg: r.damage * this.heroDamageMul() * (crit ? 3 : 1),
        crit,
        pierce: r.pierce,
        knock,
        hit: new Set(),
        life: 1.2,
        r: 0.25,
        sprite: "proj_arrow",
        el: re["ench.burning"] ? "fire" : "phys",
        slow: re["ench.freezing"] ? re["ench.freezing"] * 0.12 : undefined,
        slowDur: 2,
        dot: re["ench.burning"] ? { dps: re["ench.burning"] * 4 * this.mult, dur: 3 } : undefined,
        explode: r.relic === "splash" ? 1.6 : undefined,
        bounce: r.relic === "ricochet" ? 1 : undefined,
        isArrow: true,
        tint: arrowTint(this.stats.rangedLook),
        source: h.id,
      });
    }
    this.events.sound(kind === "crossbow" ? "crossbow" : "bow");
  }

  private interact() {
    // Carrying: set the crate down. Else lever or chest in reach first, then lift a crate.
    if (this.carry) return void this.putDown();
    if (this.story.talk()) return;
    const best = this.usableNear();
    if (best && this.mech.use(best, this.hero)) return;
    if (best?.ch === "%") return this.extra.fireEngine(best);
    if (best?.ch === "L") return this.pullLever(best);
    if (best?.ch === "C" && best.state === 0) return this.openChest(best);
    const crate = this.crateNear();
    if (crate) this.lift(crate);
  }

  /** Closed lever or chest within reach of the hero. */
  private usableNear(): MapObj | null {
    const h = this.hero;
    let best: MapObj | null = null;
    let bd = 1.8;
    for (const o of this.objects) {
      if (!(o.ch === "L" && o.state === 0) && !(o.ch === "C" && o.state === 0) && o.ch !== "%" && !this.mech.usable(o)) continue;
      const d = Math.hypot(o.x + 0.5 - h.x, o.y + 0.5 - h.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  // ---------- mouse orders ----------

  /** What a click at this spot would do, for the mouse cursor. */
  hoverKind(x: number, y: number): Order["kind"] | null {
    return this.pick(x, y)?.kind ?? null;
  }

  /** Enemy or usable object under the cursor, else null. */
  private pick(x: number, y: number): Order | null {
    let best: Actor | null = null;
    let bd = Infinity;
    for (const a of this.actors) {
      if (a.team !== 1 || a.dead) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < a.r + 0.7 && d < bd) {
        bd = d;
        best = a;
      }
    }
    if (best) return { kind: "attack", target: best };
    const npc = this.story.npcAt(x, y);
    if (npc) return { kind: "talk", ...npc };
    // A click on a cave walks into it (its gate lies just in front).
    const gate = this.map.def.story ? this.story.caveAt(x, y)?.gate : null;
    if (gate) return { kind: "move", ...gate };
    let obj: MapObj | null = null;
    let od = 0.95;
    for (const o of this.objects) {
      const crate = o.ch === "K" && o.state === 0 && !this.carry;
      const plate = o.ch === "_" && !!this.carry && this.crateSpot(o.x, o.y);
      if (!(o.ch === "L" && o.state === 0) && !(o.ch === "C" && o.state === 0) && o.ch !== "%" && !crate && !plate && !this.mech.usable(o)) continue;
      const d = Math.hypot(o.x + 0.5 - x, o.y + 0.5 - y);
      if (d < od) {
        od = d;
        obj = o;
      }
    }
    return obj ? { kind: "use", obj } : null;
  }

  /** Turns the current mouse order into a movement vector and acts when in reach. */
  private followOrder(input: InputFrame, dt: number): { x: number; y: number } {
    const h = this.hero;
    if (input.click) {
      this.order = this.pick(input.aimX, input.aimY) ?? { kind: "move", x: input.aimX, y: input.aimY };
      this.orderBest = Infinity;
      this.orderStuck = 0;
    } else if (input.hold && (!this.order || this.order.kind === "move")) {
      // Hold to keep walking towards the cursor, also after an order ended (target dead, wall).
      this.order = { kind: "move", x: input.aimX, y: input.aimY };
      this.orderBest = Infinity;
    }
    const o = this.order;
    if (!o) return { x: 0, y: 0 };
    // Give up when the hero stops getting closer (target inside a wall, path blocked by a crate).
    const goal = o.kind === "move" || o.kind === "talk" ? o : o.kind === "attack" ? o.target : { x: o.obj.x + 0.5, y: o.obj.y + 0.5 };
    const gd = Math.hypot(goal.x - h.x, goal.y - h.y);
    if (gd < this.orderBest - 0.05) {
      this.orderBest = gd;
      this.orderStuck = 0;
    } else if ((this.orderStuck += dt) > 0.8 && !(o.kind === "attack" && gd < 3)) {
      this.order = null;
      this.orderBest = Infinity;
      return { x: 0, y: 0 };
    }
    if (o.kind === "move") {
      if (Math.hypot(o.x - h.x, o.y - h.y) < 0.2) {
        if (!input.hold) this.order = null;
        return { x: 0, y: 0 };
      }
      return this.steer(o.x, o.y, dt, input.hold);
    }
    if (o.kind === "attack") {
      const e = o.target;
      if (e.dead || !this.actors.includes(e)) {
        this.order = null;
        return { x: 0, y: 0 };
      }
      const d = Math.hypot(e.x - h.x, e.y - h.y);
      if (d - e.r <= this.stats.melee.range * 0.9) {
        this.lastAim = { x: (e.x - h.x) / (d || 1), y: (e.y - h.y) / (d || 1) };
        if (this.attackCd <= 0 && h.st.stunT <= 0) this.meleeSwing();
        return { x: 0, y: 0 };
      }
      return this.steer(e.x, e.y, dt);
    }
    if (o.kind === "talk") {
      // Walk up to the person or shrine, then talk.
      if (gd < TALK_R - 0.2) {
        this.order = null;
        this.events.talk?.(o.id, this.cur.pid);
        return { x: 0, y: 0 };
      }
      return this.steer(o.x, o.y, dt);
    }
    // use: walk up to the object, then pull the lever / open the chest / lift the crate
    const ob = o.obj;
    const cx = ob.x + 0.5;
    const cy = ob.y + 0.5;
    if (ob.ch === "K" || ob.ch === "_") {
      // Click on a crate lifts it; with a crate in hand, a click on a pressure plate sets it there.
      const reach = Math.hypot(cx - h.x, cy - h.y);
      if (reach < 1.5 && (ob.ch === "K" || reach > 0.6)) {
        this.order = null;
        if (ob.ch === "K" && !this.carry && ob.state === 0) this.lift(ob);
        else if (ob.ch === "_" && this.carry) this.putDown(ob);
        return { x: 0, y: 0 };
      }
      // Standing on the plate itself: step off it first.
      if (ob.ch === "_" && reach <= 0.6) return { x: h.x - cx || 0.01, y: h.y - cy };
      return this.steer(cx, cy, dt);
    }
    if (Math.hypot(cx - h.x, cy - h.y) < 1.4) {
      this.order = null;
      if (ob.ch === "L") this.pullLever(ob);
      else if (ob.ch === "%") this.extra.fireEngine(ob);
      else if (ob.ch === "C") this.openChest(ob);
      else this.mech.use(ob, h);
      return { x: 0, y: 0 };
    }
    return this.steer(cx, cy, dt);
  }

  /** Direction towards a point: straight when the way is clear, else along a BFS path. */
  private steer(tx: number, ty: number, dt: number, hold = false): { x: number; y: number } {
    const h = this.hero;
    const dx = tx - h.x;
    const dy = ty - h.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.01) return { x: 0, y: 0 };
    if (this.lineClear(h.x, h.y, tx, ty, h.r)) return { x: dx / d, y: dy / d };
    const gx = Math.floor(tx);
    const gy = Math.floor(ty);
    const key = gy * this.map.w + gx;
    this.pathT -= dt;
    if (key !== this.pathKey || this.pathT <= 0 || !this.path) {
      this.pathKey = key;
      this.pathT = 0.4;
      // BFS from the goal; a blocked goal (lever, chest, crate) is entered from its neighbours.
      this.path = bfs(this.map, { x: gx + 0.5, y: gy + 0.5 }, (x, y) => (x === gx && y === gy) || !this.tileBlocked(x, y));
    }
    const p = this.path;
    const hx = Math.floor(h.x);
    const hy = Math.floor(h.y);
    const here = p[hy * this.map.w + hx];
    let best: { x: number; y: number } | null = null;
    let bestD = here < 0 ? Infinity : here;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = hx + ox;
      const ny = hy + oy;
      if (nx < 0 || ny < 0 || nx >= this.map.w || ny >= this.map.h) continue;
      const v = p[ny * this.map.w + nx];
      if (v < 0 || v >= bestD) continue;
      if (ox && oy && (this.tileBlocked(hx + ox, hy) || this.tileBlocked(hx, hy + oy))) continue;
      if (this.tileBlocked(nx, ny) && !(nx === gx && ny === gy)) continue;
      bestD = v;
      best = { x: nx + 0.5, y: ny + 0.5 };
    }
    if (!best) {
      // Unreachable (cursor over a wall or water): a held button keeps pushing that way.
      if (here < 0 && !hold) this.order = null;
      return here < 0 && !hold ? { x: 0, y: 0 } : { x: dx / d, y: dy / d };
    }
    const sx = best.x - h.x;
    const sy = best.y - h.y;
    const sl = Math.hypot(sx, sy) || 1;
    return { x: sx / sl, y: sy / sl };
  }

  private lineClear(x0: number, y0: number, x1: number, y1: number, r: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(d / 0.25);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!this.walkable(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r)) return false;
    }
    return true;
  }

  /** Crate within arm's reach of the hero, from any side. */
  private crateNear(): MapObj | null {
    const h = this.hero;
    let best: MapObj | null = null;
    let bd = 1.6;
    for (const o of this.objects) {
      if (o.ch !== "K" || o.state !== 0) continue;
      const d = Math.hypot(o.x + 0.5 - h.x, o.y + 0.5 - h.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /** A crate may go here: open ground, no other crate, nobody standing on it. */
  private crateSpot(x: number, y: number): boolean {
    if (this.tileBlocked(x, y)) return false;
    if (this.objects.some((o) => o.ch === "K" && o.state === 0 && o.x === x && o.y === y)) return false;
    return !this.actors.some((a) => !a.dead && Math.abs(a.x - (x + 0.5)) < 0.5 + a.r * 0.85 && Math.abs(a.y - (y + 0.5)) < 0.5 + a.r * 0.85);
  }

  /** Lifts a crate above the hero's head. */
  private lift(o: MapObj) {
    const h = this.hero;
    this.solid[o.y * this.map.w + o.x] = 0;
    o.state = 1;
    o.hp = h.id; // the carrier, so co-op guests draw the crate on the right hero
    o.x = Math.floor(h.x);
    o.y = Math.floor(h.y);
    this.carry = o;
    this.order = null;
    this.events.sound("push");
  }

  /** Lets go of a carried crate no matter what: set down nearby, else where the hero stands. */
  private dropCarry() {
    const o = this.carry;
    if (!o || this.putDown()) return;
    o.state = 0;
    o.hp = 1;
    o.x = Math.floor(this.hero.x);
    o.y = Math.floor(this.hero.y);
    this.solid[o.y * this.map.w + o.x] = 1;
    this.carry = null;
  }

  /**
   * Sets the carried crate down: on the given or a nearby free pressure plate first, else on the
   * free tile the hero faces (or the closest free one around). False when there is no room.
   */
  private putDown(at?: MapObj): boolean {
    const o = this.carry;
    if (!o) return false;
    const h = this.hero;
    const hx = Math.floor(h.x);
    const hy = Math.floor(h.y);
    let spot: { x: number; y: number } | null = at && this.crateSpot(at.x, at.y) ? at : null;
    if (!spot) {
      let pd = 1.7;
      for (const p of this.objects) {
        if (p.ch !== "_" || !this.crateSpot(p.x, p.y)) continue;
        const d = Math.hypot(p.x + 0.5 - h.x, p.y + 0.5 - h.y);
        if (d < pd) {
          pd = d;
          spot = p;
        }
      }
    }
    if (!spot) {
      const f = this.cur.face;
      let sd = -Infinity;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = hx + dx;
        const y = hy + dy;
        if (!this.crateSpot(x, y)) continue;
        // No diagonal drop through a wall corner.
        if (dx && dy && (this.tileBlocked(hx + dx, hy) || this.tileBlocked(hx, hy + dy))) continue;
        const sc = (dx * f.x + dy * f.y) / Math.hypot(dx, dy) - (dx && dy ? 0.15 : 0);
        if (sc > sd) {
          sd = sc;
          spot = { x, y };
        }
      }
    }
    if (!spot) {
      this.events.sound("thud");
      this.events.message("Hier ist kein Platz für die Kiste", "info", true);
      return false;
    }
    o.x = spot.x;
    o.y = spot.y;
    o.state = 0;
    o.hp = 1;
    this.solid[o.y * this.map.w + o.x] = 1;
    this.carry = null;
    this.order = null;
    this.addFx(o.x + 0.5, o.y + 0.5, "fx_creakClatter", 0.3, 0.6, true);
    this.events.sound("push");
    return true;
  }

  /** What the interact key would do right now, for the on-screen hint. */
  interactHint(): "lever" | "chest" | "use" | "lift" | "drop" | "talk" | null {
    if (this.carry) return "drop";
    if (this.story.npcNear(this.hero)) return "talk";
    const best = this.usableNear();
    if (best) return best.ch === "L" ? "lever" : best.ch === "C" ? "chest" : "use";
    return this.crateNear() ? "lift" : null;
  }

  private touchObjects() {
    const h = this.hero;
    const tx = Math.floor(h.x);
    const ty = Math.floor(h.y);
    for (const o of this.objects) {
      const d = Math.hypot(o.x + 0.5 - h.x, o.y + 0.5 - h.y);
      // In the open land the banner touched last counts, in any order; missions go up one by one.
      if (/[1-9]/.test(o.ch) && d < 1.3 && (this.map.def.land ? +o.ch !== this.checkpoint : +o.ch > this.checkpoint)) this.reachCheckpoint(o);
      if (o.ch === "C" && o.state === 0 && d < 1.25) this.openChest(o);
      // A cave mouth catches the hero anywhere in front of the opening, not just on its one tile.
      const mouth = o.ch === "E" && this.map.def.story && this.story.caveMouth(o.x, o.y);
      if (o.ch === "E" && (mouth ? d < 1.4 : d < 1.0 && tx === o.x && ty === o.y)) {
        if (this.map.def.story) this.story.touchGate(o);
        else this.tryExit();
      }
    }
    if (this.cur === this.local) this.story.leftGates(h);
    this.mech.touch(h);
  }

  // ---------- objects ----------

  private hitObject(o: MapObj, dmg: number, el: Element) {
    if (this.mech.hit(o)) return;
    if (o.ch === "c" || o.ch === "b") {
      o.hp--;
      o.t = 0.15;
      if (o.hp <= 0) this.breakObject(o.key);
      else this.events.sound("thud");
    } else if (o.ch === "$" && dmg >= 0) {
      this.breakObject(o.key);
    } else if (o.ch === "I" && el === "fire") {
      this.breakObject(o.key);
    } else if (o.ch === "I") {
      this.events.message("Das Eis braucht Feuer", "info");
    } else if (o.ch === "L" && o.state === 0 && o.t <= 0) {
      this.pullLever(o);
    } else if (o.ch === "C" && o.state === 0) {
      this.openChest(o);
    }
  }

  breakObject(key: string, silent = false) {
    const o = this.objByKey.get(key);
    if (!o || o.state === 9) return;
    o.state = 9; // broken
    const i = o.y * this.map.w + o.x;
    this.solid[i] = 0;
    if (o.ch === "$") {
      this.map.wall[i] = null;
      this.wallVer++;
      this.solved.add(`break:${key}`);
      if (!silent) {
        this.events.secret();
        this.events.message("Geheimgang entdeckt!", "good");
        this.events.sound("rubble");
        this.addFx(o.x + 0.5, o.y + 0.5, "fx_creakClatter", 0.6, 1.4, true);
      }
    } else if (o.ch === "I") {
      this.solved.add(`break:${key}`);
      if (!silent) {
        this.events.sound("melt");
        this.addFx(o.x + 0.5, o.y + 0.5, "fx_holyFlame", 0.6, 1);
      }
    } else if (!silent) {
      this.events.sound("crate");
      this.addFx(o.x + 0.5, o.y + 0.5, "fx_creakClatter", 0.4, 0.8, true);
      const r = this.rng();
      if (r < 0.35) this.dropTaler(o.x + 0.5, o.y + 0.5, 2 + Math.round(this.rng() * 4 * this.mult));
      else if (r < 0.5) this.pickups.push(this.pickup(o.x + 0.5, o.y + 0.5, "arrows", 8));
      else if (r < 0.6) this.pickups.push(this.pickup(o.x + 0.5, o.y + 0.5, "food", 1));
    }
    if (silent) {
      this.solid[i] = 0;
    }
  }

  // Levers latch: once open (green) they stay open, so a stray click never shuts a door again.
  private pullLever(o: MapObj) {
    if (o.state === 1) return;
    o.state = 1;
    o.t = 0.6;
    this.events.sound("lever");
    const wires = this.map.def.wires ?? [];
    wires.forEach((w, idx) => {
      if (!w.triggers.includes(o.key)) return;
      if (w.mode === "all") return;
      this.fireWire(idx, o.state === 1);
    });
    this.solved.add(`lever:${o.key}`);
  }

  fireWire(idx: number, on: boolean, silent = false) {
    const w = this.map.def.wires?.[idx];
    if (!w) return;
    for (const t of w.targets) {
      if (t === "ESC") {
        if (on) this.mech.startEscape();
      } else if (t === "S") {
        this.drained = on;
        for (const o of this.objects) {
          if (o.ch !== "S") continue;
          const i = o.y * this.map.w + o.x;
          this.map.ground[i] = on ? "mud" : "water";
        }
        if (!silent) this.events.message(on ? "Das Wasser fließt ab" : "Die Schleuse schließt sich", "info");
      } else {
        const o = this.objByKey.get(t);
        if (!o) continue;
        if (o.ch === "D") {
          o.state = on ? 1 : 0;
          this.solid[o.y * this.map.w + o.x] = on ? 0 : 1;
        } else if (o.ch === "*" || o.ch === "A" || o.ch === "^") {
          o.state = on ? 9 : 0; // disarmed
        }
      }
    }
    if (on) this.solved.add(`wire:${idx}`);
    else this.solved.delete(`wire:${idx}`);
    if (!silent) this.events.sound("gate");
  }

  private openChest(o: MapObj) {
    if (o.state !== 0) return;
    o.state = 1;
    o.t = 0;
    // Open chests stand in corridors, so they must not stay in the way.
    this.solid[o.y * this.map.w + o.x] = 0;
    this.looted.add(o.key);
    this.chestsOpened++;
    this.events.chest?.();
    this.events.sound("chest");
    const x = o.x + 0.5;
    const y = o.y + 0.5;
    this.dropTaler(x, y, Math.round((8 + this.rng() * 10) * this.mult * (1 + this.difficulty * 0.5)));
    const n = this.rng() < 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) this.dropItem(x, y, 0.6);
    if (this.rng() < 0.4) this.pickups.push(this.pickup(x, y, "arrows", 10));
    if (this.rng() < 0.15 + this.difficulty * 0.05) this.pickups.push(this.pickup(x, y, "splitter", 1));
  }

  private reachCheckpoint(o: MapObj) {
    const n = +o.ch;
    const land = !!this.map.def.land;
    const raised = o.state === 1;
    for (const x of this.objects) if (/[1-9]/.test(x.ch) && (land ? x === o : +x.ch <= n)) x.state = 1;
    this.checkpoint = n;
    this.checkpointPos = { x: o.x + 0.5, y: o.y + 1.3 };
    if (!this.walkable(this.checkpointPos.x, this.checkpointPos.y, 0.4)) this.checkpointPos = { x: this.hero.x, y: this.hero.y };
    if (raised) {
      // Back at a banner raised before: only the place to get up moves, no second heal.
      this.events.message("Banner: Hier stehst du wieder auf", "info");
      this.extra.onCheckpoint();
      this.events.checkpoint(this.missionState());
      return;
    }
    for (const s of this.slots) if (!s.actor.dead) s.actor.hp = s.actor.maxHp;
    this.events.sound("checkpoint");
    this.events.message("Banner gehisst – Fortschritt gespeichert", "good");
    this.addFx(o.x + 0.5, o.y + 0.5, "fx_baldGleam", 0.8, 1.2);
    this.extra.onCheckpoint();
    this.events.checkpoint(this.missionState());
  }

  // ---------- open land (prototype) ----------

  private postT = 0;
  private leashT = new Map<HeroSlot, number>();

  private updateLand(dt: number) {
    if ((this.postT -= dt) <= 0) {
      this.postT = 0.5;
      this.map.def.posts?.forEach((p, i) => {
        const key = `post${i}`;
        if (this.solved.has(key)) return;
        const inside = (a: Actor) => Math.hypot(a.x - p.x - 0.5, a.y - p.y - 0.5) <= p.r;
        if (!this.slots.some((s) => !s.actor.dead && inside(s.actor))) return;
        if (this.actors.some((a) => a.kind === "enemy" && !a.dead && inside(a))) return;
        this.solved.add(key);
        this.raiseFlags(p);
        this.events.postFreed?.(i);
        this.events.message(`${p.name.de} befreit!`, "good");
        this.events.sound("checkpoint", p.x + 0.5, p.y + 0.5);
        this.dropItem(p.x + 0.5, p.y + 0.5, 1);
      });
    }
    // Co-op leash: a hero who wanders off too far from the host is brought back after a warning.
    const host = this.local.actor;
    for (const s of this.slots) {
      if (s === this.local || s.actor.dead || host.dead) continue;
      // A trip to the village is alone (shopping, smith, chest): nobody is pulled out of it or after it.
      if (this.story.inVillage(s) || this.story.inVillage(this.local)) {
        this.leashT.set(s, 0);
        continue;
      }
      const far = Math.hypot(s.actor.x - host.x, s.actor.y - host.y) > LEASH_R;
      const t = far ? (this.leashT.get(s) ?? 0) + dt : 0;
      if (far && t - dt <= 0) this.events.message(`${s.profile.name} ist zu weit weg vom Trupp`, "warn");
      if (t >= LEASH_WAIT) {
        const spot = this.spawnSpot(host.x, host.y, 1);
        s.actor.x = spot.x;
        s.actor.y = spot.y;
        this.leashT.set(s, 0);
        this.events.message(`${s.profile.name} wurde zum Trupp zurückgeholt`, "info");
      } else this.leashT.set(s, t);
    }
  }

  /** Raises the lowered flags inside a freed post. */
  private raiseFlags(p: { x: number; y: number; r: number }) {
    for (const o of this.objects) {
      if (o.ch !== "&" || Math.hypot(o.x - p.x, o.y - p.y) > p.r) continue;
      if (this.map.def.landmarks?.[+o.key.slice(1)] === "flag_down") o.state = 1;
    }
  }

  /** The castle gate of the open land opens only when every living hero stands by it. */
  private partyAtExit(): boolean {
    const ex = this.objects.find((o) => o.ch === "E");
    if (!ex || this.slots.length < 2) return true;
    const alive = this.slots.filter((s) => !s.actor.dead);
    const there = alive.filter((s) => Math.hypot(s.actor.x - ex.x - 0.5, s.actor.y - ex.y - 0.5) <= GATE_R);
    if (there.length === alive.length) return true;
    if (this.time - this.gateMsgT > 3) {
      this.gateMsgT = this.time;
      this.events.message(`Wartet am Tor aufeinander (${there.length}/${alive.length})`, "info");
    }
    return false;
  }
  private gateMsgT = -99;

  private tryExit() {
    const goal = this.map.def.goal ?? (this.mission.boss ? "boss" : "exit");
    if (goal === "boss" && this.bossId !== null && this.actors.some((a) => a.id === this.bossId && !a.dead)) {
      this.events.message("Erst den Boss besiegen!", "warn");
      return;
    }
    if (!this.mech.exitReady()) {
      this.events.message("Erst die Karawane sicher hierher bringen!", "warn");
      return;
    }
    if (this.map.def.land && !this.partyAtExit()) return;
    this.finished = true;
    const side: string[] = [];
    if (this.objects.filter((x) => x.ch === "C").every((x) => x.state === 1)) side.push("all_chests");
    if (this.objects.some((x) => x.ch === "$" && x.state === 9)) side.push("secret");
    if (this.deaths === 0) side.push("no_death");
    if (this.solved.has(RIVAL_KEY)) side.push("rival");
    this.mech.sideGoals(side);
    this.events.complete({ sideGoals: side, kills: this.kills, chests: this.chestsOpened, time: this.time, deaths: this.deaths });
  }

  // ---------- combat ----------

  damage(
    t: Actor,
    amount: number,
    o: {
      from?: Actor;
      el?: Element;
      crit?: boolean;
      knock?: number;
      stun?: number;
      slow?: number;
      slowDur?: number;
      burn?: number;
      melee?: boolean;
      silent?: boolean;
      kx?: number;
      ky?: number;
      /** A finisher or other heavy blow: breaks a shield guard's guard. */
      heavy?: boolean;
    } = {},
  ) {
    if (t.dead || amount <= 0) return;
    const ts = this.slotOf(t);
    const isHero = !!ts;
    if (ts && (t.invulnT > 0 || this.hasBuff("invuln", ts))) return;
    if (this.mech.shield(t, o)) return;
    let dmg = amount;
    if (t.st.markT > 0) dmg *= 1 + t.st.markV;
    // Long Shot: a hero hits harder from afar.
    const from = o.from ? this.slotOf(o.from) : undefined;
    if (from && !ts && Math.hypot(t.x - from.actor.x, t.y - from.actor.y) > 6) dmg *= 1 + this.talent("farDmg", from);
    if (o.from && o.from.st.weakT > 0) dmg *= 1 - o.from.st.weakV;
    if (ts) {
      const red = Math.min(0.85, ts.stats.reduction + this.buffSum("armor", ts));
      dmg *= 1 - Math.max(-0.5, red);
      // Fire, poison and lightning resistances; on nightmare each counts 30 % less.
      const el = o.el === "fire" || o.el === "poison" || o.el === "lightning" ? o.el : null;
      if (el && ts.stats.res) dmg *= 1 - effectiveRes(ts.stats.res[el], this.difficulty);
      if (ts.stats.armorRelic === "hide" && t.hp < t.maxHp * 0.3) dmg *= 0.6;
      // Wrath: every hit taken fuels 4 s of extra damage.
      const wrath = this.talent("wrath", ts);
      if (wrath && o.from && !o.silent) this.withSlot(ts, () => this.addBuff({ id: "talent_wrath", t: 4, dmg: wrath }));
      if (o.from && o.melee !== false && o.from.kind === "enemy") {
        const thorns = ts.stats.thorns + this.buffSum("thorns", ts);
        if (thorns > 0) this.damage(o.from, amount * thorns, { el: "phys", silent: true });
      }
    }
    // Shield guards block most damage from the front, until a heavy blow breaks their guard.
    dmg *= this.eliteDamageMul(t, o.from, !!o.heavy);
    // Chronicle bonus and trial hardships; spear walls; a retainer's chest piece.
    if (ts) dmg *= this.extra.takenMul();
    else if (t.team === 1) {
      const owner = this.slotOf(o.from) ?? this.slots.find((s) => o.from?.owner === s.actor.id);
      dmg *= this.extra.dealtMul(t, owner);
      dmg *= this.extra.wallMul(t, o.from, !!o.heavy || (o.stun ?? 0) >= 1);
    }
    if (t.retainer) dmg *= 1 - this.extra.retainerReduction(t);
    if (t.champion === "stubborn") {
      o = { ...o, knock: 0, stun: 0 };
    }
    const guardBroken = (t.guardT ?? -1) > this.time;
    if (guardBroken) dmg *= 1.5;
    else if (t.def?.behavior === "shield" && o.from && t.windup <= 0) {
      const facing = dirVec(t.dir);
      const dx = o.from.x - t.x;
      const dy = o.from.y - t.y;
      const l = Math.hypot(dx, dy) || 1;
      const front = (dx / l) * facing.x + (dy / l) * facing.y > 0.4;
      if (front && (o.heavy || (o.stun ?? 0) >= 1) && o.from.team === 0) {
        t.guardT = this.time + 3;
        t.st.stunT = Math.max(t.st.stunT, 1.4);
        dmg *= 1.5;
        this.text(t.x, t.y, "Deckung gebrochen!", "#ffd43a", true);
        this.events.sound("slam", t.x, t.y);
        this.addFx(t.x, t.y, "fx_creakClatter", 0.45, 1.2);
        this.addShake(4);
      } else if (front) {
        dmg *= 0.25;
        if (!o.silent) {
          this.text(t.x, t.y, "Block", "#c8d0dc");
          this.events.sound("block", t.x, t.y);
        }
      }
    }
    if (t.shield > 0) {
      const absorbed = Math.min(t.shield, dmg);
      t.shield -= absorbed;
      dmg -= absorbed;
    }
    // Life actually taken: overkill on a dying enemy feeds no leech.
    const taken = Math.max(0, Math.min(dmg, t.hp));
    t.hp -= dmg;
    t.hitFlash = 0.12;
    if (o.from && o.from === this.local.actor && t.team === 1 && dmg > this.extra.bestHit) this.extra.bestHit = Math.round(dmg);
    if (o.from) {
      t.lastHitBy = o.from.id;
      t.lastMelee = !!o.melee;
    }
    if (t.kind === "enemy") t.aggro = true;
    if (!o.silent) {
      const col = isHero ? "#ff5a4a" : o.crit ? "#ffd43a" : elColor(o.el ?? "phys");
      this.text(t.x, t.y, String(Math.max(1, Math.round(dmg + (t.shield > 0 ? 0 : 0)))), col, o.crit);
    }
    if (o.knock && t.def?.behavior !== "boss" && t.def?.behavior !== "siege") {
      let kx = o.kx;
      let ky = o.ky;
      if (kx === undefined || ky === undefined) {
        const src = o.from ?? this.hero;
        kx = t.x - src.x;
        ky = t.y - src.y;
      }
      const l = Math.hypot(kx, ky) || 1;
      const f = o.knock * 6 * (isHero ? 0.6 : 1);
      t.vx += (kx / l) * f;
      t.vy += (ky / l) * f;
    }
    if (o.stun) t.st.stunT = Math.max(t.st.stunT, t.def?.behavior === "boss" ? o.stun * 0.3 : o.stun);
    if (o.slow) {
      t.st.slowV = Math.max(t.st.slowT > 0 ? t.st.slowV : 0, Math.min(0.85, o.slow));
      t.st.slowT = Math.max(t.st.slowT, o.slowDur ?? 2);
    }
    if (o.burn) {
      t.st.burnDps = Math.max(t.st.burnDps, o.burn);
      t.st.burnT = 3;
    }
    if (isHero && o.from?.champion === "poisoner") {
      t.st.poisonDps = Math.max(t.st.poisonDps, o.from.dmg * 0.3);
      t.st.poisonT = 4;
    }
    if (isHero && o.from?.def?.poison && o.melee) {
      t.st.poisonDps = Math.max(t.st.poisonDps, o.from.dmg * 0.25);
      t.st.poisonT = 3;
    }
    if (isHero) {
      // Burn and poison ticks stay quiet here (tickStatus plays a soft tick instead).
      if (!o.silent) this.events.sound("hurt");
      if (amount > t.maxHp * 0.12) {
        this.addShake(4);
      }
    } else {
      // Bosses grunt when hit, but not on every tick of a fast weapon.
      if (t.def?.behavior === "boss" && !o.silent && dmg > 0 && this.time - (t.sndT ?? -9) > 0.7) {
        t.sndT = this.time;
        this.events.sound(t.def.boss?.sounds?.hurt ?? "boss_hurt", t.x, t.y);
      }
      const fs = this.slotOf(o.from);
      if (fs) {
        // Bloodthirst (weapon or ring) and the reeve's blade work on melee blows only; otherwise an
        // area spell healed once per enemy hit. Leech buffs keep working on every hit.
        const gear = o.melee
          ? ((fs.stats.meleeEnch["ench.leech"] ?? 0) + (fs.stats.armorEnch["ench.leech"] ?? 0)) * 0.02 + (fs.stats.melee.relic === "leech" ? 0.04 : 0)
          : 0;
        const leech = gear + this.buffSum("leech", fs);
        if (leech > 0 && taken > 0) this.heal(fs.actor, taken * leech, true);
      }
    }
    if (t.hp <= 0 && !this.mech.zeroHp(t, o.el)) this.kill(t);
  }

  shakeAmount = 0;
  addShake(v: number) {
    this.shakeAmount = Math.max(this.shakeAmount, v);
  }

  heal(t: Actor, amount: number, silent = false) {
    if (t.dead) return;
    const before = t.hp;
    const ts = this.slotOf(t);
    if (ts) {
      amount *= 1 + this.talent("healPower", ts);
      // Grace: healing above full life turns into a shield.
      const grace = this.talent("grace", ts);
      const over = before + amount - t.maxHp;
      if (grace && over > 0) {
        t.shield = Math.min(Math.max(t.shield, t.maxHp * grace), t.shield + over);
        t.shieldT = Math.max(t.shieldT, 4);
      }
    }
    t.hp = Math.min(t.maxHp, t.hp + amount);
    if (!silent && t.hp - before >= 1) this.text(t.x, t.y, `+${Math.round(t.hp - before)}`, "#7dff7a");
  }

  private kill(t: Actor) {
    t.dead = true;
    t.hp = 0;
    t.anim = "dead";
    t.animT = 0;
    t.deadT = 0;
    const ts = this.slotOf(t);
    if (ts) {
      this.withSlot(ts, () => this.heroDeath());
      return;
    }
    if (t.kind !== "enemy") return;
    this.kills++;
    this.events.kill(t);
    this.extra.onKill(t);
    this.killFeedback(t);
    const def = t.def!;
    if (t.key) this.defeated.add(t.key);
    const xp = def.xp * (1 + this.mission.tier * 0.25) * (1 + this.difficulty * 0.5) * (t.champion ? 3 : 1);
    this.events.xp(xp);
    const lootBonus = this.buffSum("loot") + this.stats.lootBonus;
    const talerAmt = def.taler * this.mult * (1 + this.difficulty * 0.4) * (0.6 + this.rng() * 0.8) * (1 + lootBonus + (this.stats.talerFind ?? 0));
    if (t.id === this.rivalId) {
      this.solved.add(RIVAL_KEY);
      this.events.message(`${t.title} ist erledigt!`, "good");
      // The ringleader carries a proper chest's worth: a rare-or-better item and a heap of taler.
      const it = rollItem(this.profile, this.rng, this.mission.tier, this.difficulty, { rarity: this.rng() < 0.3 ? "epic" : "rare" });
      this.pickups.push({ ...this.pickup(t.x, t.y, "item", 1), item: it });
      this.dropTaler(t.x, t.y, Math.round(def.taler * this.mult * 6));
    }
    const plunder = this.slots.find((s) => s.actor.id === t.lastHitBy)?.stats.melee.relic === "plunder" && t.lastMelee ? 2 : 1;
    // Runaways threw half their pay away already.
    const fled = t.routed ? 0.5 : 1;
    if (talerAmt * fled >= 1) this.dropTaler(t.x, t.y, Math.round(talerAmt * plunder * fled));
    if (def.behavior === "boss") {
      this.events.sound("boss_dead");
      if (def.boss?.sounds?.die) this.events.sound(def.boss.sounds.die, t.x, t.y);
      if (def.boss?.taunts?.death) this.events.message(def.boss.taunts.death, "boss");
      this.addShake(10);
      for (let i = 0; i < 3; i++) this.dropItem(t.x, t.y, 1.2);
      // The relic is certain on the first win per difficulty, so a new run brings a stronger one.
      const firstKill = !missionDone(this.profile, this.mission.id, this.difficulty);
      if (def.boss?.relic && (firstKill || this.rng() < 0.25)) {
        const it = rollItem(this.profile, this.rng, this.mission.tier, this.difficulty, { rarity: "relic", def: def.boss.relic });
        this.pickups.push({ ...this.pickup(t.x, t.y, "item", 1), item: it });
      }
      this.pickups.push(this.pickup(t.x, t.y, "splitter", 1 + this.difficulty));
      this.events.bossKilled(t);
      // Remaining minions flee.
      for (const a of this.actors) if (a.kind === "enemy" && !a.dead && a !== t) a.st.fearT = 6;
    } else {
      const chance = (def.behavior === "charger" || def.behavior === "brute" || def.behavior === "shield" ? 0.25 : 0.04) * (1 + lootBonus);
      if (this.rng() < chance) this.dropItem(t.x, t.y, def.behavior === "melee" ? 0 : 0.5);
      if (this.rng() < (t.champion ? 1 : 0.1)) this.pickups.push(this.pickup(t.x, t.y, "food", 1));
      if (t.champion) {
        this.dropItem(t.x, t.y, 0.8);
        this.dropTaler(t.x, t.y, Math.round(def.taler * this.mult * 2));
      }
      if (this.rng() < 0.08) this.pickups.push(this.pickup(t.x, t.y, "arrows", 5));
      if (def.behavior === "thief") this.dropItem(t.x, t.y, 1);
    }
    if (def.voice && def.behavior !== "boss") this.events.sound(`${def.voice}_die`, t.x, t.y);
    this.events.sound("enemy_dead", t.x, t.y);
  }

  /**
   * What a kill gives back, like souls in other action RPGs: spell cooldowns tick down, a kill
   * streak builds a short rush, the body flies off, and the last enemy of a fight or an elite
   * falls in slow motion.
   */
  private killFeedback(t: Actor) {
    const def = t.def!;
    const elite = !!t.champion || def.behavior === "charger" || def.behavior === "brute" || def.behavior === "shield";
    const killer = this.slots.find((s) => s.actor.id === t.lastHitBy)
      ?? this.slots.find((s) => this.actors.some((a) => a.id === t.lastHitBy && a.owner === s.actor.id));
    if (def.behavior !== "boss") {
      const src = this.actors.find((a) => a.id === t.lastHitBy) ?? killer?.actor;
      if (src) {
        const dx = t.x - src.x;
        const dy = t.y - src.y;
        const l = Math.hypot(dx, dy) || 1;
        t.vx += (dx / l) * (elite ? 4 : 6);
        t.vy += (dy / l) * (elite ? 4 : 6);
      }
      this.addFx(t.x, t.y, "fx_hit", 0.3, elite ? 1.4 : 1);
    }
    if (t.champion === "explosive") {
      const x = t.x;
      const y = t.y;
      const dmg = t.dmg * 1.6;
      this.telegraphs.push({ x, y, r: 2.3, t: 0, dur: 0.9, kind: "circle", color: AFFIXES.explosive.color });
      this.timers.push({ t: 0.9, fn: () => {
        this.areaDamage(x, y, 2.3, dmg, 1, "fire", { knock: 1.2 });
        this.addFx(x, y, "fx_fertilizerBlast", 0.5, 1.8);
        this.addShake(5);
        this.events.sound("boom", x, y);
      } });
    }
    if (!killer) return;
    const cdr = t.champion ? 2 : elite ? 0.8 : 0.3;
    for (let i = 0; i < SPELL_SLOTS; i++) killer.cooldowns[i] = Math.max(0, killer.cooldowns[i] - cdr);
    // Only elites and champions speed up the potion; trash in an area spell drained it to zero.
    if (elite) killer.potionCd = Math.max(0, killer.potionCd - cdr * 0.5);
    killer.streak++;
    killer.streakT = 2.8;
    const h = killer.actor;
    if (killer.streak >= 5 && killer.streak % 5 === 0) {
      const lvl = Math.min(3, killer.streak / 5);
      this.withSlot(killer, () => this.addBuff({ id: "rush", t: 4 + lvl, speed: 0.12 + 0.06 * lvl, atkspd: 0.1 + 0.08 * lvl }));
      this.text(h.x, h.y, `Rausch ×${killer.streak}!`, "#ffd43a", true);
      this.events.sound("buff");
      this.addFx(h.x, h.y, "fx_bannerCharge", 0.4, 1, true);
    }
    // A fight of three or more ends: a short shake (no slow motion, not wanted).
    const fightOver = killer.streak >= 3 && !this.actors.some((a) => a.kind === "enemy" && !a.dead && a.aggro && Math.hypot(a.x - h.x, a.y - h.y) < 12);
    if (def.behavior !== "boss" && fightOver) this.addShake(3);
  }

  private heroDeath() {
    this.dropCarry();
    this.deaths++;
    this.lives--;
    this.events.sound("hero_dead");
    this.events.heroDied(this.lives, this.cur.pid);
    if (this.lives <= 0) {
      this.finished = true;
      this.events.failed();
      return;
    }
    this.respawnT = 2.5;
  }

  private respawnHero() {
    const h = this.hero;
    h.dead = false;
    h.hp = h.maxHp;
    h.x = this.checkpointPos.x;
    h.y = this.checkpointPos.y;
    h.vx = h.vy = 0;
    h.st = newStatus();
    h.anim = "idle";
    h.invulnT = 2;
    // Enemies that chased the hero calm down a little.
    for (const a of this.actors) {
      if (a.kind === "enemy" && !a.dead && Math.hypot(a.x - h.x, a.y - h.y) < 7 && a.def?.behavior !== "boss") {
        a.st.fearT = 1.5;
      }
    }
    this.addFx(h.x, h.y, "fx_baldGleam", 0.8, 1.2);
  }

  areaDamage(
    x: number,
    y: number,
    r: number,
    dmg: number,
    team: 0 | 1,
    el: Element,
    o: { stun?: number; slow?: number; slowDur?: number; knock?: number; from?: Actor; burn?: number } = {},
  ): number {
    let n = 0;
    for (const a of this.actors) {
      if (a.dead || a.team === team) continue;
      if (Math.hypot(a.x - x, a.y - y) > r + a.r) continue;
      this.damage(a, dmg, { ...o, el, kx: a.x - x, ky: a.y - y, from: o.from ?? (team === 0 ? this.hero : undefined) });
      n++;
    }
    if (team === 0) {
      for (const ob of this.objects) {
        if (Math.hypot(ob.x + 0.5 - x, ob.y + 0.5 - y) <= r + 0.3) this.hitObject(ob, dmg, el);
      }
    }
    return n;
  }

  chainLightning(first: Actor, dmg: number, jumps: number, team: 0 | 1, el: Element = "lightning", stun = 0) {
    let cur: Actor | null = first;
    const hit = new Set<number>();
    let prev = { x: this.hero.x, y: this.hero.y };
    for (let i = 0; i <= jumps && cur; i++) {
      hit.add(cur.id);
      this.damage(cur, dmg, { el, from: team === 0 ? this.hero : undefined, stun });
      this.addFx((prev.x + cur.x) / 2, (prev.y + cur.y) / 2, "fx_chainHit", 0.3, 1);
      prev = { x: cur.x, y: cur.y };
      let next: Actor | null = null;
      let bd = 5;
      for (const a of this.actors) {
        if (a.dead || a.team === team || hit.has(a.id)) continue;
        const d = Math.hypot(a.x - prev.x, a.y - prev.y);
        if (d < bd) {
          bd = d;
          next = a;
        }
      }
      cur = next;
    }
  }

  nearestEnemy(x: number, y: number, maxD: number, team: 0 | 1 = 0): Actor | null {
    let best: Actor | null = null;
    let bd = maxD;
    for (const a of this.actors) {
      if (a.dead || a.team === team || a.kind === "player" && team === 0) continue;
      if (team === 1 && a.team !== 0) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  private tickStatus(a: Actor, dt: number) {
    const s = a.st;
    for (const k of ["slowT", "stunT", "burnT", "poisonT", "frogT", "confuseT", "fearT", "rootT", "markT", "weakT"] as const) {
      if (s[k] > 0) s[k] = Math.max(0, s[k] - dt);
    }
    if (a.dead) return;
    if (s.burnT > 0) this.damage(a, s.burnDps * dt, { el: "fire", silent: true });
    if (s.poisonT > 0) this.damage(a, s.poisonDps * dt, { el: "poison", silent: true });
    // A hero under poison or fire hears one soft tick now and then, not a cry every frame.
    if (a.kind === "player" && (s.poisonT > 0 || s.burnT > 0) && this.time - (a.dotSndT ?? -9) > 0.9) {
      a.dotSndT = this.time;
      this.events.sound(s.poisonT > 0 ? "poison_tick" : "burn_tick", a.x, a.y);
    }
    if (a.kind !== "player") {
      a.hitFlash = Math.max(0, a.hitFlash - dt);
      if (a.vx || a.vy) {
        this.moveActor(a, a.vx * dt, a.vy * dt);
        a.vx *= Math.pow(0.01, dt);
        a.vy *= Math.pow(0.01, dt);
        if (Math.hypot(a.vx, a.vy) < 0.2) a.vx = a.vy = 0;
      }
      if (a.life !== undefined) {
        a.life -= dt;
        if (a.life <= 0) {
          a.dead = true;
          a.deadT = 1.5;
          this.addFx(a.x, a.y, "fx_banish", 0.5, 1);
        }
      }
    }
  }

  private separate() {
    const list = this.actors.filter((a) => !a.dead);
    if (list.length < 2) return;
    // Only neighbours are compared: a grid with cells as wide as the largest contact distance,
    // so every touching pair shares a cell or sits in adjacent ones (like Siege's unit grid).
    let maxR = 0;
    for (const a of list) maxR = Math.max(maxR, a.r);
    const cell = Math.max(1, maxR * 2 * 0.85);
    const grid = new Map<number, number[]>();
    const keyOf = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
    const cx = new Int32Array(list.length);
    const cy = new Int32Array(list.length);
    for (let i = 0; i < list.length; i++) {
      cx[i] = Math.floor(list[i].x / cell);
      cy[i] = Math.floor(list[i].y / cell);
      const k = keyOf(cx[i], cy[i]);
      const c = grid.get(k);
      if (c) c.push(i);
      else grid.set(k, [i]);
    }
    const heavy = (a: Actor) => (a.def?.behavior === "boss" || a.def?.behavior === "siege" ? 0.1 : 1);
    for (let i = 0; i < list.length; i++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const c = grid.get(keyOf(cx[i] + ox, cy[i] + oy));
          if (!c) continue;
          for (const j of c) {
            if (j <= i) continue;
            const a = list[i];
            const b = list[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const min = (a.r + b.r) * 0.85;
            const d2 = dx * dx + dy * dy;
            if (d2 >= min * min || d2 === 0) continue;
            const d = Math.sqrt(d2);
            const push = (min - d) / 2;
            const ux = dx / d;
            const uy = dy / d;
            const wa = heavy(a);
            const wb = heavy(b);
            this.moveActor(a, -ux * push * wa, -uy * push * wa);
            this.moveActor(b, ux * push * wb, uy * push * wb);
          }
        }
      }
    }
  }

  // ---------- projectiles, zones, totems, traps ----------

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      p.life -= dt;
      if (p.lob) {
        p.lob.t += dt;
        const f = Math.min(1, p.lob.t / p.lob.dur);
        p.x = p.lob.sx + (p.lob.tx - p.lob.sx) * f;
        p.y = p.lob.sy + (p.lob.ty - p.lob.sy) * f;
        if (f >= 1) {
          this.explode(p);
          p.life = 0;
        }
        continue;
      }
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      const tx = Math.floor(nx);
      const ty = Math.floor(ny);
      if (this.tileBlocked(tx, ty, true)) {
        const o = this.objAt(tx, ty);
        if (o && p.team === 0) this.hitObject(o, p.dmg, p.el);
        if (p.explode) this.explode(p);
        p.life = 0;
        continue;
      }
      p.x = nx;
      p.y = ny;
      if (p.tick) {
        p.tick.t -= dt;
        if (p.tick.t <= 0) {
          p.tick.t = p.tick.every;
          for (const a of this.actors) {
            if (a.dead || a.team === p.team || Math.hypot(a.x - p.x, a.y - p.y) > p.tick.radius) continue;
            this.chainLightning(a, p.dmg, 0, p.team, p.el, p.stun);
            break;
          }
        }
        continue;
      }
      for (const a of this.actors) {
        if (a.dead || a.team === p.team || p.hit.has(a.id)) continue;
        if (Math.hypot(a.x - p.x, a.y - p.y) > a.r + p.r) continue;
        p.hit.add(a.id);
        if (p.explode) {
          this.explode(p);
          // A piercing explosive arrow bursts at every enemy it passes through.
          if (p.pierce > 0) {
            p.pierce--;
            // Enemies caught in this burst are not burst again by the same arrow.
            for (const b of this.actors) if (Math.hypot(b.x - p.x, b.y - p.y) <= (p.explode ?? 1.4)) p.hit.add(b.id);
            continue;
          }
          p.life = 0;
          break;
        }
        const src = p.source !== undefined ? this.actors.find((x) => x.id === p.source) : undefined;
        this.damage(a, p.dmg, {
          from: src,
          el: p.el,
          crit: p.crit,
          stun: p.stun,
          slow: p.slow,
          slowDur: p.slowDur,
          knock: p.knock ?? (p.isArrow ? 0.2 : 0),
          kx: p.vx,
          ky: p.vy,
          melee: false,
        });
        if (p.bounce) this.bounceArrow(p, a);
        if (p.dot) {
          if (p.el === "poison") {
            a.st.poisonDps = Math.max(a.st.poisonDps, p.dot.dps);
            a.st.poisonT = p.dot.dur;
          } else {
            a.st.burnDps = Math.max(a.st.burnDps, p.dot.dps);
            a.st.burnT = p.dot.dur;
          }
        }
        if (p.split) {
          for (let i = 0; i < p.split; i++) {
            const ang = (i / p.split) * Math.PI * 2;
            this.projectiles.push({ ...p, x: a.x, y: a.y, vx: Math.cos(ang) * 18, vy: Math.sin(ang) * 18, split: 0, hit: new Set([a.id]), life: 0.45, dmg: p.dmg * 0.4, pierce: 0 });
          }
        }
        if (p.heal && p.team === 0) {
          const owner = this.slots.find((x) => x.actor.id === p.source)?.actor ?? this.hero;
          this.heal(owner, owner.maxHp * p.heal);
        }
        if (p.pierce > 0) p.pierce--;
        else {
          p.life = 0;
          break;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  /** Legendary powers that fire on the last blow of a combo. */
  private relicFinisher(relic: string | undefined, h: Actor, ax: number, ay: number, dmg: number) {
    if (relic === "ember") {
      const x = h.x + ax * 1.6;
      const y = h.y + ay * 1.6;
      for (let i = 1; i <= 4; i++) this.timers.push({ t: i * 0.5, fn: () => this.areaDamage(x, y, 1.8, dmg * 0.25, 0, "fire", { from: h }) });
      this.addFx(x, y, "fx_holyFlame", 2, 1.2, true);
    } else if (relic === "wave") {
      const a = Math.atan2(ay, ax);
      this.projectiles.push({
        x: h.x + ax * 0.6, y: h.y + ay * 0.6, vx: Math.cos(a) * 16, vy: Math.sin(a) * 16, team: 0, dmg: dmg * 1.2, pierce: 99,
        hit: new Set(), life: 0.6, r: 0.45, sprite: "proj_orb", el: "ice", source: h.id,
      });
    }
  }

  /** A ricochet arrow flies on to the nearest other enemy (once). */
  private bounceArrow(p: Projectile, from: Actor) {
    let best: Actor | null = null;
    let bd = 6;
    for (const a of this.actors) {
      if (a.dead || a.team === p.team || a === from || p.hit.has(a.id)) continue;
      const d = Math.hypot(a.x - from.x, a.y - from.y);
      if (d < bd) { bd = d; best = a; }
    }
    if (!best) return;
    const sp = Math.hypot(p.vx, p.vy);
    const a = Math.atan2(best.y - from.y, best.x - from.x);
    this.projectiles.push({ ...p, x: from.x, y: from.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, hit: new Set([...p.hit, from.id]), bounce: p.bounce! - 1 || undefined, life: 0.6, pierce: 0, dmg: p.dmg * (p.bounceMul ?? 0.8) });
  }

  explode(p: Projectile) {
    const r = p.explode ?? 1.4;
    this.areaDamage(p.x, p.y, r, p.dmg, p.team, p.el, { stun: p.stun, slow: p.slow, slowDur: p.slowDur, knock: p.knock });
    if (p.dot) {
      for (const a of this.actors) {
        if (a.dead || a.team === p.team || Math.hypot(a.x - p.x, a.y - p.y) > r) continue;
        if (p.el === "poison") {
          a.st.poisonDps = Math.max(a.st.poisonDps, p.dot.dps);
          a.st.poisonT = p.dot.dur;
        } else {
          a.st.burnDps = Math.max(a.st.burnDps, p.dot.dps);
          a.st.burnT = p.dot.dur;
        }
      }
    }
    if (p.heal && p.team === 0) for (const s of this.heroesNear(p.x, p.y, r + 1)) this.heal(s.actor, s.actor.maxHp * p.heal);
    this.addFx(p.x, p.y, elFx(p.el, true), 0.45, r * 0.8);
    this.events.sound(p.sprite === "proj_bottle" ? "glass" : "boom", p.x, p.y);
  }

  private updateZones(dt: number) {
    for (const z of this.zones) {
      z.t += dt;
      if (z.t < z.delay) continue;
      z.tick -= dt;
      if (z.tick > 0) continue;
      z.tick = z.every;
      if (z.hits >= z.maxHits) continue;
      z.hits++;
      if (z.dmg > 0 || z.stun || z.slow || z.confuse || z.frog || z.root || z.mark || z.weaken || z.fear) {
        for (const a of this.actors) {
          if (a.dead || a.team === z.team) continue;
          if (Math.hypot(a.x - z.x, a.y - z.y) > z.r + a.r) continue;
          if (z.dmg > 0) this.damage(a, z.dmg, { el: z.el, stun: z.stun, slow: z.slow, slowDur: z.every + 0.5, knock: z.knock, kx: a.x - z.x, ky: a.y - z.y, from: z.team === 0 ? this.slots.find((x) => x.actor.id === z.owner)?.actor ?? this.hero : undefined, melee: false });
          else if (z.slow) {
            a.st.slowV = Math.max(a.st.slowV, z.slow);
            a.st.slowT = Math.max(a.st.slowT, z.every + 0.3);
          }
          const sd = z.statusDur ?? z.every + 0.3;
          if (a.def?.behavior !== "boss") {
            if (z.confuse) a.st.confuseT = Math.max(a.st.confuseT, sd);
            if (z.frog) a.st.frogT = Math.max(a.st.frogT, sd);
            if (z.root) a.st.rootT = Math.max(a.st.rootT, sd);
            if (z.fear) a.st.fearT = Math.max(a.st.fearT, sd);
          }
          if (z.mark) {
            a.st.markV = z.mark;
            a.st.markT = sd;
          }
          if (z.weaken) {
            a.st.weakV = z.weaken;
            a.st.weakT = sd;
          }
        }
        if (z.team === 0 && z.dmg > 0) {
          for (const ob of this.objects) {
            if (Math.hypot(ob.x + 0.5 - z.x, ob.y + 0.5 - z.y) <= z.r) this.hitObject(ob, z.dmg, z.el);
          }
        }
      }
      if (z.heal && z.team === 0) for (const s of this.heroesNear(z.x, z.y, z.r + 0.4)) this.heal(s.actor, s.actor.maxHp * z.heal, true);
      if (z.armor && z.team === 0) {
        for (const s of this.heroesNear(z.x, z.y, z.r + 0.4)) this.withSlot(s, () => this.addBuff({ id: "zone_armor", t: z.every + 0.2, armor: z.armor }));
      }
      if (z.fx && z.maxHits > 1 && z.dmg > 0) {
        const a = this.rng() * Math.PI * 2;
        const rr = Math.sqrt(this.rng()) * z.r;
        this.addFx(z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr, z.fx, 0.4, 0.8);
      } else if (z.fx && z.hits === 1) {
        this.addFx(z.x, z.y, z.fx, 0.5, z.r * 0.7);
        if (z.dmg > 0) this.events.sound("boom", z.x, z.y);
      }
    }
    this.zones = this.zones.filter((z) => z.t < z.delay + z.dur && !(z.hits >= z.maxHits && z.t > z.delay + 0.1 && z.dur <= z.every));
  }

  private updateTotems(dt: number) {
    for (const t of this.totems) {
      t.t += dt;
      t.tick -= dt;
      if (t.tick > 0) continue;
      t.tick = t.every;
      if (t.kind === "turret") {
        const e = this.nearestEnemy(t.x, t.y, t.radius);
        if (e) {
          const dx = e.x - t.x;
          const dy = e.y - t.y;
          const l = Math.hypot(dx, dy) || 1;
          this.projectiles.push({ x: t.x, y: t.y, vx: (dx / l) * 22, vy: (dy / l) * 22, team: 0, dmg: t.dmg, pierce: 0, hit: new Set(), life: 1, r: 0.25, sprite: "proj_arrow", el: "phys", isArrow: true });
        }
      } else if (t.kind === "heal") {
        for (const s of this.heroesNear(t.x, t.y, t.radius)) this.heal(s.actor, s.actor.maxHp * t.heal, true);
        this.addFx(t.x, t.y, "fx_chamomileAura", 0.6, t.radius * 0.5, true);
      } else if (t.kind === "pulse") {
        this.areaDamage(t.x, t.y, t.radius, t.dmg, 0, t.el);
        this.addFx(t.x, t.y, "fx_baldGleam", 0.4, t.radius * 0.5, true);
      } else if (t.kind === "taunt") {
        for (const a of this.actors) {
          if (a.team === 1 && !a.dead && a.def?.behavior !== "boss" && Math.hypot(a.x - t.x, a.y - t.y) < t.radius) a.target = { x: t.x, y: t.y };
        }
      }
    }
    this.totems = this.totems.filter((t) => t.t < t.dur);
  }

  private updateTraps(dt: number) {
    for (const tr of this.traps) {
      tr.t += dt;
      for (const a of this.actors) {
        if (a.dead || a.team === tr.team) continue;
        if (Math.hypot(a.x - tr.x, a.y - tr.y) > tr.r + a.r) continue;
        this.areaDamage(tr.x, tr.y, tr.r, tr.dmg, tr.team, tr.el, { stun: tr.stun });
        if (tr.root) for (const b of this.actors) if (b.team !== tr.team && Math.hypot(b.x - tr.x, b.y - tr.y) < tr.r + b.r) b.st.rootT = 2.5;
        this.addFx(tr.x, tr.y, "fx_bearHug", 0.5, 1, true);
        this.events.sound("trap", tr.x, tr.y);
        tr.t = tr.dur;
        break;
      }
    }
    this.traps = this.traps.filter((t) => t.t < t.dur);
  }

  private updateObjects(dt: number) {
    // Pressure plates: pressed by anyone standing on them or a pushed crate.
    const plates = this.objects.filter((o) => o.ch === "_");
    for (const p of plates) {
      const crate = this.objects.some((o) => o.ch === "K" && o.state === 0 && o.x === p.x && o.y === p.y);
      const actor = this.actors.some((a) => !a.dead && Math.floor(a.x) === p.x && Math.floor(a.y) === p.y);
      const was = p.state;
      p.state = crate || actor ? 1 : 0;
      if (p.state && !was) this.events.sound("plate");
    }
    (this.map.def.wires ?? []).forEach((w, idx) => {
      if (w.mode !== "all" || this.solved.has(`wire:${idx}`)) return;
      // Defend banners count once held (state 2), everything else when on (1).
      if (w.triggers.every((k) => { const o = this.objByKey.get(k); return o?.state === (o?.ch === "V" ? 2 : 1); })) {
        this.fireWire(idx, true);
        this.events.message("Ein Mechanismus rastet ein", "good");
      }
    });

    for (const o of this.objects) {
      if (o.ch === "L" && o.t > 0) o.t -= dt;
      if ((o.ch === "c" || o.ch === "b") && o.t > 0) o.t -= dt;
      if (o.ch === "C" && o.state === 1) o.t += dt;
      if (o.state === 9) continue;
      if (o.ch === "^" || o.ch === "*") {
        o.t += dt;
        const period = 2.6;
        const ph = o.t % period;
        const active = o.ch === "^" ? ph > 1.6 && ph < 2.4 : ph > 1.5 && ph < 2.5;
        const was = o.hp;
        o.hp = active ? 2 : 1; // 2 = active
        if (active && was !== 2) {
          if (this.heroDist(o.x + 0.5, o.y + 0.5) < 6) this.events.sound(o.ch === "^" ? "spikes" : "fire", o.x, o.y);
        }
        if (active) {
          for (const a of this.actors) {
            if (a.dead || Math.floor(a.x) !== o.x || Math.floor(a.y) !== o.y) continue;
            if (a.invulnT > 0.0 && a.kind === "player") continue;
            const key = `trap${o.key}:${Math.floor(o.t / period)}`;
            if ((a as Actor & { _trap?: string })._trap === key) continue;
            (a as Actor & { _trap?: string })._trap = key;
            const dmg = a.kind === "player" ? a.maxHp * 0.15 : a.maxHp * 0.25 + 10;
            this.damage(a, dmg, { el: o.ch === "*" ? "fire" : "phys", burn: o.ch === "*" ? 4 * this.mult : 0 });
          }
          if (o.ch === "*" && this.rng() < dt * 8) this.addFx(o.x + 0.5, o.y + 0.5, "fx_holyFlame", 0.5, 0.8);
        }
      }
      if (o.ch === "A" && o.dir) {
        o.t += dt;
        if (o.t >= 2.2) {
          o.t = 0;
          if (this.heroDist(o.x, o.y) < 14) {
            const [dx, dy] = o.dir;
            this.projectiles.push({
              x: o.x + 0.5 + dx * 0.6,
              y: o.y + 0.5 + dy * 0.6,
              vx: dx * 12,
              vy: dy * 12,
              team: 1,
              dmg: 9 * this.mult,
              pierce: 0,
              hit: new Set(),
              life: 2,
              r: 0.25,
              sprite: "proj_arrow",
              el: "phys",
              isArrow: true,
            });
            this.events.sound("bow", o.x, o.y);
          }
        }
      }
    }
  }

  // ---------- pickups ----------

  pickup(x: number, y: number, kind: Pickup["kind"], amount: number): Pickup {
    const a = this.rng() * Math.PI * 2;
    const d = 0.4 + this.rng() * 0.9;
    let px = x + Math.cos(a) * d;
    let py = y + Math.sin(a) * d;
    if (this.tileBlocked(Math.floor(px), Math.floor(py))) {
      px = x;
      py = y;
    }
    return { x: px, y: py, kind, amount, t: 0, z: 0, vz: 5 + this.rng() * 2 };
  }

  dropTaler(x: number, y: number, amount: number) {
    amount = Math.round(amount * (this.extra?.talerMul() ?? 1));
    if (amount <= 0) return;
    this.pickups.push(this.pickup(x, y, "taler", amount));
  }

  dropItem(x: number, y: number, rarityBonus: number) {
    // Magic find: better rarity, as in Diablo 2 (0.1 = +10 %).
    const rarity = rollRarity(this.rng, this.difficulty, rarityBonus + (this.stats.magicFind ?? 0));
    const it = rollItem(this.profile, this.rng, this.mission.tier, this.difficulty, { rarity });
    this.pickups.push({ ...this.pickup(x, y, "item", 1), item: it });
  }

  private updatePickups(dt: number) {
    for (const p of this.pickups) {
      p.t += dt;
      if (p.z > 0 || p.vz > 0) {
        p.vz -= 22 * dt;
        p.z = Math.max(0, p.z + p.vz * dt);
        if (p.z === 0) p.vz = 0;
      }
      if (p.t < 0.4) continue;
      // The closest hero picks it up (co-op: loot goes to whoever gets there first).
      const h = this.nearestHero(p.x, p.y, false);
      const slot = this.slotOf(h);
      if (!h || !slot) continue;
      this.withSlot(slot, () => this.collect(p, h, dt));
    }
    this.pickups = this.pickups.filter((p) => p.t >= 0);
  }

  private collect(p: Pickup, h: Actor, dt: number) {
    const d = Math.hypot(h.x - p.x, h.y - p.y);
    const magnet = p.kind === "taler" || p.kind === "splitter" ? 2.6 : 0;
    if (d < magnet && d > 0.4) {
      p.x += ((h.x - p.x) / d) * 9 * dt;
      p.y += ((h.y - p.y) / d) * 9 * dt;
    }
    if (!touchesPickup(h.x, h.y, p.x, p.y)) return;
    p.t = -999; // consumed
    const pid = this.cur.pid;
    switch (p.kind) {
      case "taler":
        this.events.currency(p.amount, 0, pid);
        this.events.sound("coin");
        this.text(h.x, h.y, `+${p.amount} Taler`, "#ffd43a");
        break;
      case "splitter":
        this.events.currency(0, p.amount, pid);
        this.events.sound("gem");
        this.text(h.x, h.y, `+${p.amount} Splitter`, "#c47bff");
        break;
      case "arrows":
        this.arrows = Math.min(99, this.arrows + p.amount);
        this.events.sound("pickup");
        this.text(h.x, h.y, `+${p.amount} Pfeile`, "#e8d8b0");
        break;
      case "food":
        this.heal(h, h.maxHp * 0.25);
        this.events.sound("eat");
        break;
      case "item":
        if (p.item) this.events.loot(p.item, pid);
        this.events.sound("loot");
        break;
    }
  }

  // ---------- fx ----------

  addFx(x: number, y: number, key: string, dur: number, scale = 1, ground = false, z = 0) {
    const f = { x, y, z, key, t: 0, dur, scale, ground };
    this.fx.push(f);
    this.netLog?.fx.push(f);
  }

  text(x: number, y: number, text: string, color: string, big = false) {
    const f = { x: x + (this.rng() - 0.5) * 0.4, y, z: 40, text, color, t: 0, big };
    this.texts.push(f);
    this.netLog?.texts.push(f);
  }

  summon(kind: string, n: number, hp: number, dmg: number, dur: number, ranged = false) {
    const look = SUMMON_SPRITES[kind] ?? SUMMON_SPRITES.spirit;
    const existing = this.actors.filter((a) => a.kind === "summon" && !a.dead && !a.escort && !a.retainer && a.follow === undefined);
    if (existing.length > 8) for (const a of existing.slice(0, existing.length - 8)) a.life = 0;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + this.rng();
      const x = this.hero.x + Math.cos(ang) * 1.2;
      const y = this.hero.y + Math.sin(ang) * 1.2;
      const a: Actor = {
        id: this.nextId++,
        team: 0,
        kind: "summon",
        owner: this.hero.id,
        x: this.walkable(x, y, 0.3) ? x : this.hero.x,
        y: this.walkable(x, y, 0.3) ? y : this.hero.y,
        vx: 0,
        vy: 0,
        r: 0.35,
        hp: hp * this.mult,
        maxHp: hp * this.mult,
        speed: kind === "wolf" ? 6 : kind === "golem" || kind === "wyrm" ? 3.6 : 5,
        dmg: dmg * this.mult,
        dir: "s",
        anim: "idle",
        animT: 0,
        sprite: look.sprite || this.hero.sprite,
        scale: look.scale,
        tint: look.tint,
        alpha: look.alpha,
        st: newStatus(),
        shield: 0,
        shieldT: 0,
        invulnT: 0,
        hitFlash: 0,
        dead: false,
        deadT: 0,
        section: 0,
        aggro: true,
        cd: 0,
        windup: 0,
        moveIdx: 0,
        phase: kind === "decoy" ? 1 : 0,
        life: dur,
        ranged,
        homeX: 0,
        homeY: 0,
      };
      this.actors.push(a);
      this.addFx(a.x, a.y, "fx_banish", 0.5, 0.9);
    }
  }
}

export function heroSprite(p: ProfileData): string {
  return HERO_LOOKS.includes(p.look) ? p.look : "lancelot";
}

export const HERO_LOOKS = ["lancelot", "jeanne", "robin", "hildegard", "karl", "barde", "nostradamus", "papst", "glyphosat", "kuschelbaer"];
/** Looks a new hero can pick: Karl and Hildegard are people of the story (older heroes keep theirs). */
export const NEW_HERO_LOOKS = HERO_LOOKS.filter((l) => l !== "karl" && l !== "hildegard");

export function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dirVec(d: Dir): { x: number; y: number } {
  // Inverse of dirOf: screen direction -> world unit vector.
  const idx = DIR8.indexOf(d);
  const a = (idx * Math.PI) / 4;
  const sx = Math.cos(a);
  const sy = Math.sin(a) * 2;
  // screen sx = x - y, sy = x + y  =>  x = (sx + sy) / 2, y = (sy - sx) / 2
  const x = (sx + sy) / 2;
  const y = (sy - sx) / 2;
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

export function elColor(el: Element): string {
  return { phys: "#ffffff", fire: "#ff9a3a", ice: "#9ad8ff", lightning: "#fff27a", holy: "#ffe9a8", arcane: "#d59bff", poison: "#9bdc5a" }[el];
}

export function elFx(el: Element, big = false): string {
  switch (el) {
    case "fire":
      return big ? "fx_fertilizerBlast" : "fx_holyFlame";
    case "ice":
      return "fx_astroShield";
    case "lightning":
      return "fx_chainHit";
    case "holy":
      return "fx_baldGleam";
    case "arcane":
      return "fx_banish";
    case "poison":
      return "fx_corrosiveFog";
    default:
      return "fx_creakClatter";
  }
}

export type { EnemyDef };

/** Trail colour of an upgraded arrow: the element if enchanted, else the rarity (none for common). */
export function arrowTint(look: WeaponLook): string | undefined {
  if (look.elLevel > 0) return { fire: "#ff7a1e", ice: "#78c8ff", lightning: "#fff05a", phys: "" }[look.el] || undefined;
  return look.rarity === "rare" || look.rarity === "epic" || look.rarity === "relic" ? RARITY_COLORS[look.rarity] : undefined;
}

/**
 * Whether a hero standing at (hx, hy) touches a pickup lying at (px, py).
 * Checked on screen, not as a round world circle: in the iso view one tile of
 * depth is only half as tall as it is wide, and the hero's body and the loot
 * icon both stand up from their ground points. A plain 0.7 tile circle only
 * reached about 16 px up or down on screen, so a hero walking onto loot from
 * above or below covered the icon without picking it up.
 */
export function touchesPickup(hx: number, hy: number, px: number, py: number): boolean {
  const dx = px - hx;
  const dy = py - hy;
  // Offset of the pickup from the hero's feet in screen px at zoom 1 (64 x 32 tiles).
  const sx = (dx - dy) * 32;
  const sy = (dx + dy) * 16;
  // Reach: about 34 px to each side, 52 px up (behind the hero, where the body
  // covers it) and 28 px down (in front of the feet, where the icon pokes up).
  const ex = sx / 34;
  const ey = (sy + 12) / 40;
  return ex * ex + ey * ey <= 1;
}
