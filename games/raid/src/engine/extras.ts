// What a mission gained from the chronicle ideas: troops that break and flee when their captain
// falls, pikes and archers that fight in formation, usable siege engines in the castles, festival
// props by the calendar, hired retainers, the weekly trial's hardships, and the numbers of the
// battle report. Everything drawn here is a HerpDerp sprite (atlas or painted decor).

import type { Actor, MapObj } from "./entities";
import { newStatus } from "./entities";
import type { HeroSlot, World } from "./world";
import { dirVec } from "./world";
import { chronicleBonus } from "../game/chronicle";
import { FESTIVAL_BY_ID, FEAST_TALER, type Festival } from "../game/festivals";
import { FOLLOWER_BY_ID, FOLLOWER_REVIVE, followerStats } from "../game/follower";
import type { Hardship } from "../game/weekly";
import type { Mod } from "./map";

export interface WorldOpts {
  /** Weekly trial: its two hardships. */
  hardships?: Hardship[];
  /** Festival running in this mission's world (festivals.ts id). */
  festival?: string | null;
  /** Co-op guest: the host simulates, nothing is spawned here. */
  guest?: boolean;
  /** Story area: the people present (id and HerpDerp figure). */
  npcs?: { id: string; sprite: string; name: string }[];
}

/** Real animals do not care whether a captain falls. */
const ANIMALS = new Set(["rat", "wolf", "goose", "scorpion", "snake", "croc"]);
/** Kinds whose fall can break the troop around them. */
const CAPTAIN_BEHAVIOURS = new Set(["charger", "brute", "shield"]);
const CAPTAINS = new Set(["samurai", "raubritter", "palaceguard", "guard", "camel"]);
/** Pike and spear men close ranks into a wall. */
export const PIKES = new Set(["landsknecht", "ashigaru"]);
/** Archers and throwers loose together. */
export const VOLLEYERS = new Set(["poacher", "yumi", "knifer"]);
export const FORMATION_MIN = 3;
/** Damage the front of a closed spear wall takes. */
export const WALL_FRONT = 0.6;
/** Seconds a broken line stays broken. */
const WALL_BREAK = 3;
/** Siege engine: reload time and reach in tiles. */
export const ENGINE_CD = 14;
export const ENGINE_RANGE = 18;

export interface Deco {
  x: number;
  y: number;
  key: string;
  mirror: boolean;
}

export class Extras {
  readonly festival: Festival | null;
  readonly hardships: Hardship[];
  readonly mods: Mod[] = [];
  deco: Deco[] = [];
  /** Battle report numbers (this browser's hero). */
  routs = 0;
  bestHit = 0;
  elites = 0;
  private retainers = new Map<HeroSlot, { actor: Actor | null; reviveT: number }>();
  private formT = 0;
  private volleyMsgT = -99;
  private wallMsgT = -99;

  constructor(readonly w: World, readonly opts: WorldOpts) {
    this.festival = opts.festival ? FESTIVAL_BY_ID[opts.festival] ?? null : null;
    this.hardships = opts.hardships ?? [];
    if (this.hardships.includes("night")) this.mods.push("night");
    if (this.hardships.includes("fog")) this.mods.push("fog");
  }

  has(h: Hardship) {
    return this.hardships.includes(h);
  }

  /** Runs once the map, the objects and the heroes stand. */
  setup() {
    const w = this.w;
    if (w.mission.act === 2 && !w.map.def.land) this.placeEngine();
    if (this.festival && this.festival.world === w.mission.world) this.placeDeco(this.festival);
    if (this.opts.guest) return;
    if (this.festival?.guests && this.festival.world === w.mission.world) this.spawnGuests(this.festival.guests);
    for (const s of w.slots) this.ensureRetainer(s);
  }

  // ---------- spots on the map ----------

  private free(x: number, y: number, r = 0.45): boolean {
    const w = this.w;
    if (!w.walkable(x + 0.5, y + 0.5, r)) return false;
    if (w.objects.some((o) => Math.abs(o.x - x) <= 1 && Math.abs(o.y - y) <= 1)) return false;
    if (this.deco.some((d) => Math.abs(d.x - x) < 1.5 && Math.abs(d.y - y) < 1.5)) return false;
    return true;
  }

  /** Banners in order, the start first: where props and engines go. */
  private spots(): { x: number; y: number }[] {
    const w = this.w;
    const cps = w.objects.filter((o) => /[1-9]/.test(o.ch)).sort((a, b) => +a.ch - +b.ch).map((o) => ({ x: o.x, y: o.y }));
    return [{ x: Math.floor(w.map.start.x), y: Math.floor(w.map.start.y) }, ...cps];
  }

  /** A tile near (cx, cy) at a distance between lo and hi that stands at the edge of the open ground. */
  private edgeTile(cx: number, cy: number, lo: number, hi: number, seed: number, solid = false): { x: number; y: number } | null {
    const w = this.w;
    const cands: { x: number; y: number; k: number }[] = [];
    for (let y = Math.floor(cy - hi); y <= cy + hi; y++) {
      for (let x = Math.floor(cx - hi); x <= cx + hi; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < lo || d > hi || !this.free(x, y)) continue;
        // Next to something solid, so the prop stands aside instead of in the way.
        let blocked = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!w.walkable(x + dx + 0.5, y + dy + 0.5, 0.3)) blocked++;
        if (blocked < 1 || blocked > 2) continue;
        if (solid && !this.besideWay(x, y)) continue;
        cands.push({ x, y, k: ((x * 73856093) ^ (y * 19349663) ^ seed) >>> 0 });
      }
    }
    cands.sort((a, b) => a.k - b.k);
    return cands[0] ?? null;
  }

  /**
   * True when a solid prop on (x, y) stands aside of the way: it leaves at least two free
   * tiles across from every wall it touches (no narrowed corridor or gateway) and the open
   * tiles around it stay joined, so it never cuts one part of the map off from another.
   */
  private besideWay(x: number, y: number): boolean {
    const w = this.w;
    const open = (tx: number, ty: number) => w.walkable(tx + 0.5, ty + 0.5, 0.3);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (open(x + dx, y + dy)) continue;
      for (let k = 1; k <= 2; k++) if (!open(x - dx * k, y - dy * k)) return false;
      // The way past it must be wide too, not just the tile in front.
      for (let k = 1; k <= 2; k++) if (!open(x - dx * k + dy, y - dy * k + dx) || !open(x - dx * k - dy, y - dy * k - dx)) return false;
    }
    // The 8 tiles around it, in a ring: the open ones must form a single run.
    const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([dx, dy]) => open(x + dx, y + dy));
    let runs = 0;
    for (let i = 0; i < 8; i++) if (ring[i] && !ring[(i + 7) % 8]) runs++;
    return runs <= 1;
  }

  private placeDeco(f: Festival) {
    let n = 0;
    for (const [i, s] of this.spots().entries()) {
      for (let j = 0; j < 3; j++) {
        const t = this.edgeTile(s.x, s.y, 2, 7, i * 31 + j * 7 + 1);
        if (!t) continue;
        this.deco.push({ x: t.x + 0.5, y: t.y + 0.5, key: f.deco[(n + j) % f.deco.length], mirror: (n + j) % 2 === 1 });
      }
      n++;
    }
  }

  private placeEngine() {
    const w = this.w;
    const s = this.spots();
    const at = s[1] ?? s[0];
    const t = this.edgeTile(at.x, at.y, 2, 6, 99, true) ?? this.edgeTile(s[0].x, s[0].y, 2, 8, 99, true);
    if (!t) return;
    const o: MapObj = { key: "engine0", ch: "%", x: t.x, y: t.y, state: 0, t: 0, hp: 1, variant: 0 };
    w.objects.push(o);
    w.objByKey.set(o.key, o);
    w.solid[t.y * w.map.w + t.x] = 1;
  }

  /** Martinmas: angry geese wait by the banners. */
  private spawnGuests(id: string) {
    const w = this.w;
    for (const s of this.spots().slice(1, 3)) {
      for (let i = 0; i < 3; i++) {
        const t = this.edgeTile(s.x, s.y, 3, 8, 500 + i * 13 + s.x);
        if (t) w.spawnEnemy(id, t.x + 0.5, t.y + 0.5);
      }
    }
  }

  // ---------- each frame ----------

  update(dt: number) {
    const w = this.w;
    for (const o of w.objects) if (o.ch === "%" && o.t > 0) o.t = Math.max(0, o.t - dt);
    if (this.opts.guest) return;
    this.formT -= dt;
    if (this.formT <= 0) {
      this.formT = 0.4;
      this.formations();
    }
    for (const s of w.slots) this.tickRetainer(s, dt);
  }

  // ---------- morale ----------

  /** An enemy fell: if it led others, the troop around it may break and run. */
  onKill(t: Actor) {
    const w = this.w;
    const def = t.def;
    if (!def || def.behavior === "boss") return;
    if (t.champion || def.behavior === "charger" || def.behavior === "brute" || def.behavior === "shield") this.elites++;
    const rival = t.id === w.rivalId || !!t.title;
    const captain = rival || !!t.champion || CAPTAIN_BEHAVIOURS.has(def.behavior) || CAPTAINS.has(def.id);
    if (!captain) return;
    const troop = w.actors.filter((a) => a.kind === "enemy" && !a.dead && a !== t && a.def && !a.routed
      && a.def.behavior !== "boss" && a.def.behavior !== "siege" && a.def.behavior !== "thief" && !ANIMALS.has(a.def.id)
      && !a.champion && !a.title && !a.escort && Math.hypot(a.x - t.x, a.y - t.y) < 7);
    if (troop.length < 2) return;
    const chance = rival || t.champion ? 1 : 0.7;
    if (w.rng() > chance) return;
    for (const a of troop) {
      a.routed = true;
      a.formed = false;
      a.windup = 0;
      // A moment of shock, then they run; each drops part of its pay as it flees.
      a.st.stunT = Math.max(a.st.stunT, 0.6);
      a.st.fearT = Math.max(a.st.fearT, 5);
      const pay = Math.round((a.def?.taler ?? 2) * w.mult * 0.5);
      if (pay >= 1) w.dropTaler(a.x, a.y, pay);
    }
    w.text(troop[0].x, troop[0].y, "Flieht!", "#ffd43a", true);
    w.events.message("Die Truppe bricht ein und flieht!", "good");
    w.events.sound("coins_throw", t.x, t.y);
    this.routs++;
    w.events.rout?.();
  }

  // ---------- formations ----------

  private formations() {
    const w = this.w;
    const now = w.time;
    const seen = new Set<Actor>();
    for (const a of w.actors) {
      if (a.kind !== "enemy" || a.dead || !a.aggro || seen.has(a) || !a.def) continue;
      const pike = PIKES.has(a.def.id);
      if (!pike) {
        a.formed = false;
        continue;
      }
      const group = w.actors.filter((b) => b.kind === "enemy" && !b.dead && b.aggro && b.def?.id === a.def!.id && !b.routed
        && (b.formBreakT ?? 0) < now && b.st.stunT <= 0 && Math.hypot(b.x - a.x, b.y - a.y) < 4.5);
      for (const b of group) seen.add(b);
      const h = w.nearestHero(a.x, a.y);
      if (group.length < FORMATION_MIN || !h) {
        for (const b of group) b.formed = false;
        continue;
      }
      const cx = group.reduce((s, b) => s + b.x, 0) / group.length;
      const cy = group.reduce((s, b) => s + b.y, 0) / group.length;
      const dx = h.x - cx;
      const dy = h.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      // The line stands across the way to the hero and steps forward together.
      const vx = -uy;
      const vy = ux;
      const step = Math.min(0.9, Math.max(0, d - 2));
      group.sort((p, q) => (p.x - cx) * vx + (p.y - cy) * vy - ((q.x - cx) * vx + (q.y - cy) * vy));
      const fresh = group.some((b) => !b.formed);
      group.forEach((b, i) => {
        const off = (i - (group.length - 1) / 2) * 1.15;
        b.formed = true;
        b.formX = cx + ux * step + vx * off;
        b.formY = cy + uy * step + vy * off;
      });
      if (fresh && now - this.wallMsgT > 6) {
        this.wallMsgT = now;
        w.text(cx, cy, "Speerwall!", "#c8d0dc", true);
      }
    }
  }

  /** A blow that stuns or throws a pikeman out of line breaks the wall for a moment. */
  breakLine(t: Actor) {
    if (!t.formed) return;
    for (const b of this.w.actors) {
      if (b.formed && b.def?.id === t.def?.id && Math.hypot(b.x - t.x, b.y - t.y) < 4.5) {
        b.formed = false;
        b.formBreakT = this.w.time + WALL_BREAK;
      }
    }
    this.w.text(t.x, t.y, "Linie gebrochen!", "#ffd43a", true);
  }

  /** Archers of a volley group loose together: the others' bows are ready when one draws. */
  volley(a: Actor) {
    const w = this.w;
    if (!a.def || !VOLLEYERS.has(a.def.id)) return;
    const group = w.actors.filter((b) => b !== a && b.kind === "enemy" && !b.dead && b.aggro && !b.routed && b.def?.id === a.def!.id && Math.hypot(b.x - a.x, b.y - a.y) < 5);
    if (group.length + 1 < FORMATION_MIN) return;
    for (const b of group) if (b.windup <= 0) b.cd = Math.min(b.cd, 0);
    if (w.time - this.volleyMsgT > 6) {
      this.volleyMsgT = w.time;
      w.text(a.x, a.y, "Salve!", "#ff9a5a", true);
    }
  }

  // ---------- damage ----------

  /** Factor for damage an enemy takes from a hero, a retainer or a summon. */
  dealtMul(t: Actor, from: HeroSlot | undefined): number {
    let f = 1;
    if (from && t.def) f *= 1 + chronicleBonus(from.profile, t.def.id);
    if (from && this.has("glass")) f *= 1.3;
    return f;
  }

  /** Factor for damage a hero takes. */
  takenMul(): number {
    return this.has("glass") ? 1.5 : 1;
  }

  /** Spear wall: hits on its front glance off. */
  wallMul(t: Actor, from: Actor | undefined, heavy: boolean): number {
    if (!t.formed || !from || from.team !== 0) return 1;
    if (heavy) {
      this.breakLine(t);
      return 1;
    }
    const facing = dirVec(t.dir);
    const dx = from.x - t.x;
    const dy = from.y - t.y;
    const l = Math.hypot(dx, dy) || 1;
    return (dx / l) * facing.x + (dy / l) * facing.y > 0.3 ? WALL_FRONT : 1;
  }

  talerMul(): number {
    return this.festival && this.festival.world === this.w.mission.world ? FEAST_TALER : 1;
  }

  // ---------- siege engine ----------

  /** A hero works the engine: it hurls a stone at the thickest crowd in reach. */
  fireEngine(o: MapObj) {
    const w = this.w;
    if (o.t > 0) {
      w.events.message(`Die Blide wird noch gespannt (${Math.ceil(o.t)} s)`, "info", true);
      return;
    }
    const cx = o.x + 0.5;
    const cy = o.y + 0.5;
    let best: Actor | null = null;
    let bn = 0;
    for (const a of w.actors) {
      if (a.kind !== "enemy" || a.dead || a.hidden || Math.hypot(a.x - cx, a.y - cy) > ENGINE_RANGE) continue;
      const n = w.actors.filter((b) => b.kind === "enemy" && !b.dead && Math.hypot(b.x - a.x, b.y - a.y) < 2.6).length + (a.def?.behavior === "boss" ? 3 : 0);
      if (n > bn) {
        bn = n;
        best = a;
      }
    }
    if (!best) {
      w.events.message("Kein Ziel in Reichweite der Blide", "info", true);
      return;
    }
    o.t = ENGINE_CD;
    o.state = 1;
    const tx = best.x;
    const ty = best.y;
    const dist = Math.hypot(tx - cx, ty - cy);
    const dur = Math.max(0.8, dist / 9);
    const dmg = Math.max(60, w.hero.maxHp * 0.6) * (1 + w.difficulty * 0.3);
    w.telegraphs.push({ x: tx, y: ty, r: 2.6, t: 0, dur, kind: "circle", color: "rgba(255,212,58,.35)" });
    w.projectiles.push({
      x: cx, y: cy, vx: 0, vy: 0, team: 0, dmg, pierce: 0, hit: new Set(), life: dur + 0.2, r: 0.4,
      sprite: "proj_boulder", el: "phys", explode: 2.6, knock: 1.6,
      lob: { t: 0, dur, tx, ty, sx: cx, sy: cy }, source: w.hero.id,
    });
    w.events.sound("catapult", cx, cy);
    w.addShake(3);
    w.later(0.6, () => (o.state = 0));
  }

  // ---------- retainers ----------

  ensureRetainer(s: HeroSlot) {
    if (this.opts.guest) return;
    const def = s.profile.follower && FOLLOWER_BY_ID[s.profile.follower.id];
    const cur = this.retainers.get(s);
    if (!def) {
      if (cur?.actor && !cur.actor.dead) cur.actor.life = 0;
      this.retainers.delete(s);
      return;
    }
    if (cur?.actor && !cur.actor.dead && cur.actor.sprite === def.sprite) return;
    if (cur?.actor && !cur.actor.dead) cur.actor.life = 0;
    this.spawnRetainer(s);
  }

  private spawnRetainer(s: HeroSlot) {
    const w = this.w;
    const def = FOLLOWER_BY_ID[s.profile.follower!.id];
    const st = followerStats(s.profile)!;
    const h = s.actor;
    let x = h.x - 1;
    let y = h.y - 0.5;
    if (!w.walkable(x, y, 0.35)) {
      x = h.x;
      y = h.y;
    }
    const mul = 1 + w.difficulty * 0.3;
    const a: Actor = {
      id: w.nextId++, team: 0, kind: "summon", owner: h.id, x, y, vx: 0, vy: 0, r: 0.4,
      hp: st.hp * mul, maxHp: st.hp * mul, speed: def.speed, dmg: st.dmg * mul,
      dir: "s", anim: "idle", animT: 0, sprite: def.sprite, scale: (def.sprite === "palaceguard" ? 0.8 : 1),
      st: newStatus(), shield: 0, shieldT: 0, invulnT: 1, hitFlash: 0, dead: false, deadT: 0, section: 0,
      aggro: true, cd: 0, windup: 0, moveIdx: 0, phase: 0, ranged: def.ranged, homeX: 0, homeY: 0,
      retainer: true, aura: "#7dff7a", title: `${s.profile.name}: ${def.name.de.split(" ").pop()}`,
    };
    w.actors.push(a);
    w.addFx(x, y, "fx_banish", 0.5, 0.9);
    this.retainers.set(s, { actor: a, reviveT: 0 });
  }

  private tickRetainer(s: HeroSlot, dt: number) {
    const r = this.retainers.get(s);
    if (!r) return;
    if (r.actor && !r.actor.dead) return;
    if (r.actor) {
      r.actor = null;
      r.reviveT = FOLLOWER_REVIVE;
      this.w.events.message("Deine Begleitung ist gefallen und kommt am nächsten Banner wieder", "warn", true);
    }
    r.reviveT -= dt;
    if (r.reviveT <= 0 && !s.actor.dead) this.spawnRetainer(s);
  }

  /** A banner raised: fallen retainers are back at once. */
  onCheckpoint() {
    for (const r of this.retainers.values()) if (!r.actor) r.reviveT = 0;
  }

  /** Orders given to retainers in the tactical pause, by retainer id. */
  private orders = new Map<number, { mode: "follow" | "hold" | "attack"; x: number; y: number; target?: Actor }>();

  orderOf(a: Actor) {
    return this.orders.get(a.id);
  }

  /** The hero's retainer gets an order: follow (clears), hold a spot, or attack a target. */
  giveOrder(s: HeroSlot, mode: "follow" | "hold" | "attack", x: number, y: number) {
    const r = this.retainers.get(s)?.actor;
    if (!r || r.dead) return false;
    if (mode === "follow") this.orders.delete(r.id);
    else if (mode === "hold") this.orders.set(r.id, { mode, x, y });
    else {
      const target = this.w.nearestEnemy(x, y, 3, 0);
      if (!target) return false;
      this.orders.set(r.id, { mode, x, y, target });
    }
    return true;
  }

  retainerReduction(t: Actor): number {
    for (const [s, r] of this.retainers) if (r.actor === t) return followerStats(s.profile)?.reduction ?? 0;
    return 0;
  }

  removeSlot(s: HeroSlot) {
    const r = this.retainers.get(s);
    if (r?.actor) r.actor.life = 0;
    this.retainers.delete(s);
  }
}
