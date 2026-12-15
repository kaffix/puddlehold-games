// Co-op state transfer. The host's World runs the mission; each guest gets a compact picture of
// what is around its hero about 20 times a second and draws it with its own World ("mirror"),
// which never simulates. Arrays instead of objects keep a snapshot well under the 16 KB a
// PeerJS JSON message may have.

import { ENEMIES } from "../game/content/enemies";
import { MOVESETS, type WeaponKind } from "../game/content/movesets";
import type { Element } from "../game/content/spells";
import { newStatus, type Actor, type Anim, type Dir, type MapObj, type Pickup, type Projectile, type Telegraph, type Totem, type Trap, type Zone } from "../engine/entities";
import { DIR8, type HeroSlot, type World } from "../engine/world";
import { SPELL_SLOTS } from "../game/progression";
import type { ItemInstance } from "../save/schema";

/** Tiles around the guest's hero that it gets to see; the screen shows about 14. */
export const VIEW_R = 22;
const MAX_ACTORS = 90;
const MAX_PROJ = 70;
const MAX_OBJ_PER_SNAP = 120;

const KINDS: Actor["kind"][] = ["player", "enemy", "summon"];
const ANIMS: Anim[] = ["idle", "walk", "attack", "cast", "hit", "dead"];
const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;

export type NetEvent =
  | ["xp", number]
  | ["cur", number, number]
  | ["loot", ItemInstance]
  | ["msg", string, string]
  | ["snd", string, number, number]
  | ["died", number]
  | ["boss", string]
  /** Story: a camp was freed (index into the map's posts). */
  | ["post", number]
  /** Story: a chest was opened, a troop routed (titles count them for every hero). */
  | ["chest"]
  | ["rout"]
  /** Story: the host took an answer that changes the land (npc, node, answer index). */
  | ["choice", string, string, number]
  | ["kill", string?]
  | ["secret"];

export interface Snap {
  t: "s";
  me: number;
  a: unknown[][];
  p: unknown[][];
  k: unknown[][];
  z: unknown[];
  to: unknown[];
  tr: unknown[];
  tg: unknown[];
  o: number[][];
  fx: unknown[][];
  tx: unknown[][];
  sl: unknown[];
  lv: number;
  cp: number;
  b: number | null;
  sh: number;
  dr: boolean;
  ev: NetEvent[];
  /** World time (storm cycle and other time-driven looks). */
  tm?: number;
}

/** What a guest already knows, so objects are only sent when they change. */
export class GuestView {
  objs: string[] = [];
  reset() {
    this.objs = [];
  }
}

function near(x: number, y: number, cx: number, cy: number, r = VIEW_R) {
  return Math.abs(x - cx) < r && Math.abs(y - cy) < r;
}

function encodeActor(a: Actor, name?: string): unknown[] {
  const s = a.st;
  const st = s.frogT || s.stunT || s.slowT || s.confuseT || s.burnT ? [r1(s.frogT), r1(s.stunT), r1(s.slowT), r2(s.slowV), r1(s.confuseT), r1(s.burnT)] : 0;
  return [
    a.id, KINDS.indexOf(a.kind), a.team, r2(a.x), r2(a.y), r2(a.r), Math.ceil(a.hp), Math.round(a.maxHp),
    DIR8.indexOf(a.dir), ANIMS.indexOf(a.anim), a.sprite, r2(a.scale), a.tint ?? 0, a.alpha ?? 0,
    a.def?.id ?? 0, (a.dead ? 1 : 0) | (a.aggro ? 2 : 0), r1(a.deadT), Math.round(a.shield), r1(a.invulnT), r2(a.hitFlash),
    r1(a.windup), a.phase, st, a.owner ?? 0, name ?? 0, a.aura ?? 0,
  ];
}

/** Snapshot for one guest. Objects that changed since the last one go along (all of them at first). */
export function encodeSnapshot(w: World, slot: HeroSlot, view: GuestView, ev: NetEvent[], fresh: { fx: World["fx"]; texts: World["texts"] }): Snap {
  const h = slot.actor;
  const cx = h.x;
  const cy = h.y;
  const actors = w.actors
    .filter((a) => a.kind === "player" || near(a.x, a.y, cx, cy))
    .sort((a, b) => (a.kind === "player" ? -1 : 0) - (b.kind === "player" ? -1 : 0) || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))
    .slice(0, MAX_ACTORS)
    .map((a) => encodeActor(a, a.kind === "player" ? w.slotOf(a)?.profile.name : a.title));
  const proj = w.projectiles
    .filter((p) => near(p.x, p.y, cx, cy))
    .slice(0, MAX_PROJ)
    .map((p) => [r2(p.x), r2(p.y), r1(p.vx), r1(p.vy), p.sprite, p.el, p.lob ? [r2(p.lob.t), r2(p.lob.dur), r2(p.lob.sx), r2(p.lob.sy), r2(p.lob.tx), r2(p.lob.ty)] : 0, p.tint ?? 0]);
  const picks = w.pickups
    .filter((p) => near(p.x, p.y, cx, cy))
    .map((p) => [r2(p.x), r2(p.y), p.kind, p.amount, r2(p.z), r1(p.t), p.item ? [p.item.def, p.item.rarity] : 0]);
  const zones = w.zones.filter((z) => near(z.x, z.y, cx, cy)).map((z) => [r2(z.x), r2(z.y), r2(z.r), r2(z.t), z.el, r2(z.delay), r2(z.dur)]);
  const totems = w.totems.filter((t) => near(t.x, t.y, cx, cy)).map((t) => [r2(t.x), r2(t.y), t.kind]);
  const traps = w.traps.filter((t) => near(t.x, t.y, cx, cy)).map((t) => [r2(t.x), r2(t.y)]);
  const tele = w.telegraphs
    .filter((t) => near(t.x, t.y, cx, cy))
    .map((t) => [r2(t.x), r2(t.y), r2(t.r), r2(t.t), r2(t.dur), t.kind, r2(t.dx ?? 0), r2(t.dy ?? 0), r2(t.len ?? 0), t.color ?? 0]);
  const objs: number[][] = [];
  for (let i = 0; i < w.objects.length && objs.length < MAX_OBJ_PER_SNAP; i++) {
    const o = w.objects[i];
    const sig = `${o.state}|${o.x}|${o.y}|${o.hp}`;
    if (view.objs[i] === sig) continue;
    view.objs[i] = sig;
    objs.push([i, o.state, o.x, o.y, o.hp]);
  }
  const fx = fresh.fx.filter((f) => near(f.x, f.y, cx, cy)).map((f) => [r2(f.x), r2(f.y), r1(f.z), f.key, r2(f.dur), r2(f.scale), f.ground ? 1 : 0]);
  const tx = fresh.texts.filter((f) => near(f.x, f.y, cx, cy)).map((f) => [r2(f.x), r2(f.y), f.text, f.color, f.big ? 1 : 0]);
  const fxA = slot.attackFx;
  const buffs = (w.hasBuff("invuln", slot) ? 1 : 0) | (w.hasBuff("stealth", slot) ? 2 : 0);
  return {
    t: "s",
    me: h.id,
    a: actors,
    p: proj,
    k: picks,
    z: zones,
    to: totems,
    tr: traps,
    tg: tele,
    o: objs,
    fx,
    tx,
    sl: [
      slot.cooldowns.map(r1), r1(slot.potionCd), r1(slot.dodgeCd), slot.arrows, r1(slot.respawnT), buffs,
      [0, r1(w.mech.escapeT), w.mech.status], fxA ? [r2(fxA.t), r2(fxA.dir), fxA.arc, r2(fxA.range), fxA.color, fxA.shape, fxA.side, r2(fxA.dur), r2(fxA.radius), fxA.rarity ?? 0, fxA.el ?? 0, fxA.elLv ?? 0, fxA.forge ?? 0] : 0,
      r2(slot.charge),
      slot.swing ? [slot.swing.kind, slot.swing.shape, slot.swing.side, r2(slot.swing.dir), r2(slot.swing.windup), r2(slot.swing.dur), r2(slot.swing.t), slot.swing.color, slot.swing.hand, slot.swing.rarity ?? "", slot.swing.def ?? ""] : 0,
    ],
    lv: w.lives,
    cp: w.checkpoint,
    b: w.bossId,
    sh: r1(w.shakeAmount),
    dr: w.drained,
    tm: r1(w.time),
    ev,
  };
}

// ---------- guest side ----------

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v.slice(0, 64) : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Applies host snapshots to a guest's World and keeps it moving smoothly in between.
 * Everything from the host is checked for type before it touches the World.
 */
export class Mirror {
  private targets = new Map<number, { x: number; y: number }>();
  /** Hero names by actor id, for the name tags. */
  readonly names = new Map<number, string>();
  got = false;

  constructor(readonly w: World) {}

  apply(s: Snap) {
    const w = this.w;
    const byId = new Map<number, Actor>();
    for (const a of w.actors) byId.set(a.id, a);
    const list: Actor[] = [];
    const me = num(s.me, -1);
    const first = !this.got;
    this.got = true;
    for (const raw of arr(s.a)) {
      const r = arr(raw);
      const id = num(r[0], -1);
      if (id < 0) continue;
      const kind = KINDS[num(r[1])] ?? "enemy";
      let a = first ? undefined : byId.get(id);
      const x = num(r[3]);
      const y = num(r[4]);
      if (!a || a.kind !== kind) {
        a = blankActor(id, kind, x, y);
      }
      const t = this.targets.get(id) ?? { x, y };
      t.x = x;
      t.y = y;
      this.targets.set(id, t);
      // Far jumps (respawn, pull) snap; short ones are smoothed in tick().
      if (Math.hypot(a.x - x, a.y - y) > 3) {
        a.x = x;
        a.y = y;
      }
      a.team = num(r[2]) === 1 ? 1 : 0;
      a.r = num(r[5], 0.4);
      a.hp = num(r[6]);
      a.maxHp = Math.max(1, num(r[7], 1));
      a.dir = DIR8[num(r[8])] ?? a.dir;
      const anim = ANIMS[num(r[9])] ?? "idle";
      if (anim !== a.anim) a.animT = 0;
      a.anim = anim;
      a.sprite = str(r[10]);
      a.scale = num(r[11], 1);
      a.tint = typeof r[12] === "string" ? r[12] : undefined;
      a.aura = typeof r[25] === "string" ? r[25].slice(0, 16) : undefined;
      a.alpha = num(r[13]) || undefined;
      const def = typeof r[14] === "string" ? ENEMIES[r[14]] : undefined;
      a.def = def;
      const flags = num(r[15]);
      a.dead = (flags & 1) !== 0;
      a.aggro = (flags & 2) !== 0;
      a.deadT = num(r[16]);
      a.shield = num(r[17]);
      a.invulnT = num(r[18]);
      a.hitFlash = num(r[19]);
      a.windup = num(r[20]);
      a.phase = num(r[21]);
      const st = arr(r[22]);
      a.st.frogT = num(st[0]);
      a.st.stunT = num(st[1]);
      a.st.slowT = num(st[2]);
      a.st.slowV = num(st[3]);
      a.st.confuseT = num(st[4]);
      a.st.burnT = num(st[5]);
      a.owner = num(r[23]) || undefined;
      if (kind === "player" && typeof r[24] === "string") this.names.set(id, r[24].slice(0, 20));
      else a.title = typeof r[24] === "string" ? r[24].slice(0, 40) : undefined;
      list.push(a);
      if (id === me) w.local.actor = a;
    }
    for (const id of this.targets.keys()) if (!list.some((a) => a.id === id)) this.targets.delete(id);
    w.actors = list;
    w.bossId = typeof s.b === "number" ? s.b : null;

    w.projectiles = arr(s.p).map((raw) => {
      const r = arr(raw);
      const lob = arr(r[6]);
      const p: Projectile = {
        x: num(r[0]), y: num(r[1]), vx: num(r[2]), vy: num(r[3]), team: 0, dmg: 0, pierce: 0, hit: new Set(), life: 1, r: 0.25,
        sprite: str(r[4], "proj_arrow"), el: str(r[5], "phys") as Element,
      };
      if (lob.length === 6) p.lob = { t: num(lob[0]), dur: Math.max(0.01, num(lob[1], 1)), sx: num(lob[2]), sy: num(lob[3]), tx: num(lob[4]), ty: num(lob[5]) };
      const tint = str(r[7]);
      if (/^#[0-9a-f]{6}$/i.test(tint)) p.tint = tint;
      return p;
    });
    w.pickups = arr(s.k).map((raw) => {
      const r = arr(raw);
      const it = arr(r[6]);
      const kind = (["taler", "item", "arrows", "food", "splitter"].includes(str(r[2])) ? str(r[2]) : "taler") as Pickup["kind"];
      const p: Pickup = { x: num(r[0]), y: num(r[1]), kind, amount: num(r[3]), z: num(r[4]), vz: 0, t: num(r[5]) };
      if (it.length === 2) p.item = { uid: "", def: str(it[0]), rarity: str(it[1], "common") as ItemInstance["rarity"], power: 0, enchants: [] };
      return p;
    });
    w.zones = arr(s.z).map((raw) => {
      const r = arr(raw);
      return { x: num(r[0]), y: num(r[1]), r: num(r[2]), t: num(r[3]), el: str(r[4], "phys") as Element, delay: num(r[5]), dur: num(r[6]), team: 0, dmg: 0, every: 1, tick: 1, hits: 0, maxHits: 0, fx: "" } as Zone;
    });
    w.totems = arr(s.to).map((raw) => {
      const r = arr(raw);
      const kind = (["turret", "heal", "pulse", "taunt"].includes(str(r[2])) ? str(r[2]) : "pulse") as Totem["kind"];
      return { x: num(r[0]), y: num(r[1]), kind, t: 0, dur: 1, team: 0, dmg: 0, radius: 0, every: 1, tick: 1, el: "phys", heal: 0 } as Totem;
    });
    w.traps = arr(s.tr).map((raw) => {
      const r = arr(raw);
      return { x: num(r[0]), y: num(r[1]), r: 0.6, dmg: 0, team: 0, dur: 1, t: 0, el: "phys" } as Trap;
    });
    w.telegraphs = arr(s.tg).map((raw) => {
      const r = arr(raw);
      const t: Telegraph = { x: num(r[0]), y: num(r[1]), r: num(r[2]), t: num(r[3]), dur: Math.max(0.01, num(r[4], 1)), kind: str(r[5]) === "line" ? "line" : "circle" };
      if (t.kind === "line") Object.assign(t, { dx: num(r[6]), dy: num(r[7]), len: num(r[8]) });
      if (typeof r[9] === "string") t.color = r[9];
      return t;
    });

    if (typeof s.dr === "boolean" && s.dr !== w.drained) setDrained(w, s.dr);
    for (const raw of arr(s.o)) {
      const r = arr(raw);
      const o = w.objects[num(r[0], -1)];
      if (o) applyObject(w, o, num(r[1]), num(r[2], o.x), num(r[3], o.y), num(r[4], o.hp));
    }
    for (const raw of arr(s.fx)) {
      const r = arr(raw);
      w.fx.push({ x: num(r[0]), y: num(r[1]), z: num(r[2]), key: str(r[3]), t: 0, dur: Math.max(0.05, num(r[4], 0.5)), scale: num(r[5], 1), ground: r[6] === 1 });
    }
    for (const raw of arr(s.tx)) {
      const r = arr(raw);
      w.texts.push({ x: num(r[0]), y: num(r[1]), z: 40, text: str(r[2]), color: str(r[3], "#fff"), t: 0, big: r[4] === 1 });
    }

    const sl = arr(s.sl);
    const slot = w.local;
    const cds = arr(sl[0]);
    for (let i = 0; i < SPELL_SLOTS; i++) slot.cooldowns[i] = num(cds[i]);
    slot.potionCd = num(sl[1]);
    slot.dodgeCd = num(sl[2]);
    slot.arrows = num(sl[3]);
    slot.respawnT = num(sl[4]);
    const buffs = num(sl[5]);
    slot.buffs = [];
    if (buffs & 1) slot.buffs.push({ id: "net_invuln", t: 1, invuln: true });
    if (buffs & 2) slot.buffs.push({ id: "net_stealth", t: 1, stealth: true });
    const mx = arr(sl[6]);
    w.mech.escapeT = mx.length ? num(mx[1], -1) : -1;
    w.mech.status = str(mx[2]);
    if (typeof s.tm === "number" && Number.isFinite(s.tm)) w.time = s.tm;
    const fa = arr(sl[7]);
    const shape = str(fa[5], "arc");
    slot.attackFx = fa.length >= 5
      ? {
          t: num(fa[0]), dir: num(fa[1]), arc: num(fa[2]), range: num(fa[3]), color: str(fa[4], "#fff"),
          shape: shape === "thrust" || shape === "slam" || shape === "spin" ? shape : "arc",
          side: num(fa[6], 1) < 0 ? -1 : 1,
          dur: num(fa[7], 0.22) || 0.22,
          radius: num(fa[8]),
          rarity: str(fa[9], "none"),
          el: str(fa[10], "phys"),
          elLv: Math.max(0, Math.min(3, num(fa[11]))),
          forge: Math.max(0, Math.min(99, num(fa[12]))),
        }
      : null;
    slot.charge = Math.max(0, Math.min(1, num(sl[8])));
    const sw = arr(sl[9]);
    const kind = str(sw[0]);
    slot.swing = sw.length >= 9 && kind in MOVESETS
      ? {
          kind: kind as WeaponKind,
          shape: (["arc", "thrust", "slam", "spin"] as const).find((x) => x === sw[1]) ?? "arc",
          side: num(sw[2], 1) < 0 ? -1 : 1,
          dir: num(sw[3]), windup: num(sw[4]), dur: num(sw[5], 0.2) || 0.2, t: num(sw[6]),
          color: str(sw[7], "#c9ced6"), hand: num(sw[8], 1) < 0 ? -1 : 1,
          rarity: str(sw[9]) || undefined, def: str(sw[10]) || undefined,
        }
      : null;
    w.lives = num(s.lv, w.lives);
    w.checkpoint = num(s.cp, w.checkpoint);
    w.shakeAmount = Math.max(w.shakeAmount, num(s.sh));
  }

  /** Moves the picture on between snapshots. */
  tick(dt: number) {
    const w = this.w;
    w.time += dt;
    const k = Math.min(1, dt * 14);
    for (const a of w.actors) {
      a.animT += dt;
      const t = this.targets.get(a.id);
      if (t) {
        a.x += (t.x - a.x) * k;
        a.y += (t.y - a.y) * k;
      }
      if (a.dead) a.deadT += dt;
      a.hitFlash = Math.max(0, a.hitFlash - dt);
    }
    for (const p of w.projectiles) {
      if (p.lob) p.lob.t += dt;
      else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
    for (const p of w.pickups) p.t += dt;
    for (const z of w.zones) z.t += dt;
    for (const t of w.telegraphs) t.t += dt;
    for (const f of w.fx) f.t += dt;
    w.fx = w.fx.filter((f) => f.t < f.dur);
    for (const t of w.texts) t.t += dt;
    w.texts = w.texts.filter((t) => t.t < 1.1);
    for (const o of w.objects) {
      if (o.ch === "L" && o.t > 0) o.t -= dt;
      if ((o.ch === "c" || o.ch === "b") && o.t > 0) o.t -= dt;
      if (o.ch === "C" && o.state === 1) o.t += dt;
    }
    const s = w.local;
    for (let i = 0; i < SPELL_SLOTS; i++) s.cooldowns[i] = Math.max(0, s.cooldowns[i] - dt);
    s.potionCd = Math.max(0, s.potionCd - dt);
    s.dodgeCd = Math.max(0, s.dodgeCd - dt);
    s.respawnT = Math.max(0, s.respawnT - dt);
    if (s.attackFx) {
      s.attackFx.t -= dt;
      if (s.attackFx.t <= 0) s.attackFx = null;
    }
    if (s.swing && (s.swing.t += dt) > s.swing.windup + s.swing.dur + 0.12) s.swing = null;
  }
}

function blankActor(id: number, kind: Actor["kind"], x: number, y: number): Actor {
  return {
    id, team: kind === "enemy" ? 1 : 0, kind, x, y, vx: 0, vy: 0, r: 0.4, hp: 1, maxHp: 1, speed: 0, dmg: 0,
    dir: "s" as Dir, anim: "idle", animT: 0, sprite: "", scale: 1, st: newStatus(), shield: 0, shieldT: 0, invulnT: 0,
    hitFlash: 0, dead: false, deadT: 0, section: 0, aggro: false, cd: 0, windup: 0, moveIdx: 0, phase: 0, homeX: x, homeY: y,
  };
}

/** Same ground change the host's sluice lever makes. */
function setDrained(w: World, on: boolean) {
  w.drained = on;
  for (const o of w.objects) {
    if (o.ch !== "S") continue;
    w.map.ground[o.y * w.map.w + o.x] = on ? "mud" : "water";
  }
}

function applyObject(w: World, o: MapObj, state: number, x: number, y: number, hp: number) {
  if (state === 9 && o.state !== 9 && (o.ch === "$" || o.ch === "I" || o.ch === "c" || o.ch === "b")) {
    // Opens the secret wall in the guest's map too, so the ground is redrawn.
    w.breakObject(o.key, true);
  }
  if (o.ch === "C" && state === 1 && o.state !== 1) o.t = 0;
  if (o.ch === "L" && state !== o.state) o.t = 0.6;
  if ((o.ch === "c" || o.ch === "b") && hp < o.hp) o.t = 0.15;
  if (x !== o.x || y !== o.y) {
    w.solid[o.y * w.map.w + o.x] = 0;
    o.x = Math.max(0, Math.min(w.map.w - 1, Math.round(x)));
    o.y = Math.max(0, Math.min(w.map.h - 1, Math.round(y)));
    w.solid[o.y * w.map.w + o.x] = 1;
  }
  o.state = state;
  o.hp = hp;
  // A crate carried by a hero (state 1) rides along and blocks nothing.
  if (o.ch === "K") w.solid[o.y * w.map.w + o.x] = state === 1 ? 0 : 1;
}
