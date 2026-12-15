// Mechanics of the new worlds and the random events of every world: weather (sandstorm,
// thunder, fog, night), light puzzles (sun disc, mirrors, crystals), bells rung in order, wake
// stones and lanterns, cages, defend banners with waves, escorts, mine carts, a timed escape,
// map scraps, and the shrines, cursed chests and pickpockets that turn up at random.
//
// Only the host simulates. Everything a guest draws comes from synced object states, actors
// and fx, or is derived from w.time (storm cycle), so the guest's mirror needs no extra state
// apart from the escape timer and the objective line (snapshot "sl").

import { newStatus, type Actor, type MapObj } from "./entities";
import { ENEMY_CHARS, bfs, type Mod } from "./map";
import { ENEMIES } from "../game/content/enemies";
import { dirOf, type World } from "./world";
import { THUNDER_DUR } from "./thunderfx";

/** Seconds of one sandstorm cycle and when in it the storm blows. */
const STORM_CYCLE = 50;
const STORM_FROM = 34;
/** Fx key of a lightning strike; the renderer flashes the screen when one appears. */
export const THUNDER_FX = "fx_chainLightning";

const BELL_NAMES = ["Rot", "Blau", "Gold", "Grün"];

type Dir4 = [number, number];
/** The caravan behind Kamal's lead cart: gap = tiles back along its tracks. */
const TRAIN = [
  { sprite: "peasant", scale: 1, gap: 2 },
  { sprite: "oxram", scale: 1.3, gap: 4.4 },
  { sprite: "peasant", scale: 1, gap: 6.1 },
  { sprite: "sheep", scale: 0.9, gap: 7.2 },
  { sprite: "sheep", scale: 0.85, gap: 8 },
];
const TRAIL_STEP = 0.1;
const TRAIN_LEN = 8.4;

/** What the merchant says on the road, in this order (German; English in i18n). */
const CARAVAN_CHAT = [
  "Kaufmann Kamal: Sind wir bald da?",
  "Kaufmann Kamal: Ja, ich heiße Kamal. Nein, ich habe kein Kamel. Fragt den Ochsen.",
  "Kaufmann Kamal: Und jetzt? Sind wir jetzt da?",
  "Kaufmann Kamal: Vierzig Fässer Wasser quer durch die Wüste. Fragt nicht, warum.",
  "Kaufmann Kamal: Der Ochse sagt, ihr lauft zu schnell. Ich sage, zu langsam.",
  "Kaufmann Kamal: Sind wir jetzt da? … Nein? … Jetzt?",
];

const DIRS: Dir4[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Beam segments from tile centre to tile centre, for the renderer and the crystal check. */
export interface Beam {
  pts: { x: number; y: number }[];
  /** Tiles the beam crosses (index y * w + x). */
  cells: number[];
  hit?: MapObj;
}

/** Sandstorm strength 0..1 at a world time (ramps in and out over two seconds). */
export function stormAt(t: number): number {
  const p = t % STORM_CYCLE;
  if (p < STORM_FROM) return 0;
  return Math.min(1, (p - STORM_FROM) / 2, (STORM_CYCLE - p) / 2);
}

export function hasMod(w: World, m: Mod): boolean {
  return !!w.map.def.mods?.includes(m) || !!w.extra?.mods.includes(m);
}

/** Traces every sun disc's beam over mirrors until it hits a wall, a blocker or a crystal. */
export function traceBeams(w: World): Beam[] {
  const out: Beam[] = [];
  const m = w.map;
  for (const g of w.objects) {
    if (g.ch !== "G" || !g.dir) continue;
    let [dx, dy] = g.dir;
    let x = g.x;
    let y = g.y;
    const beam: Beam = { pts: [{ x: x + 0.5, y: y + 0.5 }], cells: [] };
    const seen = new Set<string>();
    for (let step = 0; step < 120; step++) {
      x += dx;
      y += dy;
      if (x < 0 || y < 0 || x >= m.w || y >= m.h) break;
      const i = y * m.w + x;
      const k = `${x},${y},${dx},${dy}`;
      if (seen.has(k)) break;
      seen.add(k);
      if (m.wall[i]) break;
      const o = w.objAt(x, y);
      if (o && o.state !== 9) {
        if (o.ch === "J") {
          beam.pts.push({ x: x + 0.5, y: y + 0.5 });
          // "/" (state 0) and "\" (state 1) in a y-down grid.
          [dx, dy] = o.state % 2 === 0 ? [-dy, -dx] : [dy, dx];
          continue;
        }
        if (o.ch === "Z") {
          beam.hit = o;
          break;
        }
        if (o.ch === "D" && o.state === 1) {
          beam.cells.push(i);
          continue;
        }
        if (w.solid[i]) break;
      }
      beam.cells.push(i);
    }
    beam.pts.push({ x: x + 0.5, y: y + 0.5 });
    out.push(beam);
  }
  return out;
}

export class Mechanics {
  /** Seconds left on the timed escape, or -1 when none runs. */
  escapeT = -1;
  /** Short status for the objective line (waves, escort), mirrored to guests. */
  status = "";
  beams: Beam[] = [];
  escort: Actor | null = null;
  /** Escort missions: the town well beside the exit, where the caravan is headed (tile). */
  well: { x: number; y: number } | null = null;
  private chatT = 14;
  private chatIdx = 0;
  private waitT = 0;
  private arrived = false;
  /** Tracks of the lead cart, newest first, one point every TRAIL_STEP tiles. */
  private trail: { x: number; y: number }[] = [];
  private escortDist: Int32Array | null = null;
  private waveAlive = new Map<string, number[]>();
  private waveIdx = new Map<string, number>();
  private wavePause = new Map<string, number>();
  private bellHint = false;
  private thunderT = 6;
  private storming = false;
  private thief: Actor | null = null;
  private cursedAlive = new Map<string, number[]>();

  constructor(readonly w: World) {
    const m = w.map;
    // Sun discs shine along the first line that meets a mirror or crystal, else at open ground.
    for (const g of w.objects.filter((o) => o.ch === "G")) {
      let pick: Dir4 | undefined;
      for (const d of DIRS) {
        for (let s = 1; s < 30; s++) {
          const x = g.x + d[0] * s;
          const y = g.y + d[1] * s;
          if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.wall[y * m.w + x]) break;
          const o = w.objAt(x, y);
          if (o && (o.ch === "J" || o.ch === "Z")) {
            pick = d;
            break;
          }
          if (o && w.solid[y * m.w + x]) break;
        }
        if (pick) break;
      }
      g.dir = pick ?? DIRS.find((d) => m.wall[(g.y + d[1]) * m.w + g.x + d[0]] === null) ?? [1, 0];
    }
    // Bells: each sequence gets shuffled colours, so the inscription differs per run.
    for (const wire of m.def.wires ?? []) {
      if (wire.mode !== "seq") continue;
      const cols = [0, 1, 2, 3].sort(() => w.rng() - 0.5);
      wire.triggers.forEach((k, i) => {
        const o = w.objByKey.get(k);
        if (o) o.variant = cols[i % 4];
      });
    }
    // The escort walks to the exit along a distance field.
    const ex = w.objects.find((o) => o.ch === "E");
    if (ex && m.def.goal === "escort") this.placeWell(ex);
    if (ex && (m.def.goal === "escort" || w.objects.some((o) => o.ch === "F"))) {
      this.escortDist = bfs(m, { x: ex.x, y: ex.y }, (x, y) => {
        const i = y * m.w + x;
        // Trees and other props block; gates count as open, the escort waits at them.
        const blocked = w.solid[i] && w.objAt(x, y)?.ch !== "D";
        return !m.wall[i] && !blocked && m.ground[i] !== "water" && m.ground[i] !== "lava" && m.ground[i] !== "void";
      });
    }
    this.spawnEvents();
  }

  // ---------- setup ----------

  /** The well the caravan must reach stands next to the exit; it blocks its tile like a prop. */
  private placeWell(ex: MapObj) {
    const w = this.w;
    const m = w.map;
    for (const [dx, dy] of [[1, -2], [2, -1], [0, -2], [2, 0], [-1, -2], [2, 1], [1, 2], [-2, -1]]) {
      const x = ex.x + dx;
      const y = ex.y + dy;
      if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) continue;
      const i = y * m.w + x;
      if (m.wall[i] || w.solid[i] || w.objAt(x, y) || !w.walkable(x + 0.5, y + 0.5, 0.45)) continue;
      w.solid[i] = 1;
      this.well = { x, y };
      return;
    }
  }

  /** Shrine, cursed chest and pickpocket, placed with the world's seed so co-op guests agree. */
  private spawnEvents() {
    const w = this.w;
    const m = w.map;
    const spots = (): { x: number; y: number } | null => {
      for (let tries = 0; tries < 60; tries++) {
        const x = 2 + Math.floor(w.rng() * (m.w - 4));
        const y = 2 + Math.floor(w.rng() * (m.h - 4));
        const d = w.sectionOf[y * m.w + x];
        if (d < 20) continue;
        let ok = true;
        for (let dy = -1; dy <= 1 && ok; dy++)
          for (let dx = -1; dx <= 1 && ok; dx++) {
            const i = (y + dy) * m.w + x + dx;
            if (m.wall[i] || m.ground[i] === "water" || m.ground[i] === "lava" || m.ground[i] === "quicksand" || m.ground[i] === "rail" || w.solid[i] || w.objAt(x + dx, y + dy)) ok = false;
          }
        if (ok) return { x, y };
      }
      return null;
    };
    const add = (ch: string, key: string, p: { x: number; y: number }) => {
      const o: MapObj = { key, ch, x: p.x, y: p.y, state: 0, t: 0, hp: 1, variant: 0 };
      w.objects.push(o);
      w.objByKey.set(key, o);
      w.solid[p.y * m.w + p.x] = 1;
    };
    const r1 = w.rng();
    const r2 = w.rng();
    const r3 = w.rng();
    if (r1 < 0.6) {
      const p = spots();
      if (p) add("shrine", "ev.shrine", p);
    }
    if (r2 < 0.45) {
      const p = spots();
      if (p) add("cursed", "ev.cursed", p);
    }
    if (r3 < 0.4) {
      const p = spots();
      if (p) this.thief = w.spawnEnemy("thief", p.x + 0.5, p.y + 0.5, "ev.thief");
    }
  }

  /** Puts mechanics back the way a checkpoint saved them. */
  resume(solved: Set<string>) {
    const w = this.w;
    for (const k of solved) {
      const [kind, key] = k.split(":");
      const o = key ? w.objByKey.get(key) : undefined;
      if (!o) continue;
      if (kind === "lit") o.state = 1;
      if (kind === "cage" || kind === "scrap" || kind === "shrine") this.clear(o);
      if (kind === "banner") o.state = 2;
      if (kind === "bell") o.state = 2;
      if (kind === "cursed") o.state = 2;
    }
  }

  private clear(o: MapObj) {
    o.state = o.ch === "shrine" ? 1 : 9;
    if (o.ch !== "shrine") this.w.solid[o.y * this.w.map.w + o.x] = 0;
  }

  /** Spawns the escort at its start, or at the last checkpoint when a run resumes. */
  spawnEscort() {
    const w = this.w;
    const f = w.objects.find((o) => o.ch === "F");
    if (!f) return;
    const theme = w.map.def.theme;
    const japan = theme === "japan" || theme === "jcastle" || theme === "volcano";
    const at = w.checkpoint > 0 ? { x: w.checkpointPos.x + 1, y: w.checkpointPos.y } : { x: f.x + 0.5, y: f.y + 0.5 };
    const a: Actor = {
      id: w.nextId++, team: 0, kind: "summon", x: at.x, y: at.y, vx: 0, vy: 0, r: 0.5,
      hp: 260 * w.mult, maxHp: 260 * w.mult, speed: 2.4, dmg: 0, dir: "s", anim: "idle", animT: 0,
      sprite: japan ? "hildegard" : "oxram", scale: japan ? 1 : 1.3, tint: japan ? "=#f2a0c0" : undefined,
      st: newStatus(), shield: 0, shieldT: 0, invulnT: 0, hitFlash: 0, dead: false, deadT: 0, section: 0,
      aggro: true, cd: 0, windup: 0, moveIdx: 0, phase: 0, homeX: at.x, homeY: at.y, escort: true,
    };
    if (!w.walkable(a.x, a.y, a.r)) {
      a.x = at.x - 1;
    }
    w.actors.push(a);
    this.escort = a;
    if (!japan && w.map.def.goal === "escort") this.spawnTrain(a);
  }

  /**
   * The rest of the caravan walks in the lead cart's tracks: a porter, a second cask cart,
   * another porter and Kamal's sheep. Only the lead cart can be hit (its hp is the caravan's).
   */
  private spawnTrain(lead: Actor) {
    const w = this.w;
    // Tracks behind the start, so the train stands in a line from the first frame.
    let px = lead.x;
    let py = lead.y;
    for (let d = 0; d <= TRAIN_LEN; d += TRAIL_STEP) {
      const x = lead.x - d * 0.8;
      const y = lead.y + d * 0.6;
      if (w.walkable(x, y, 0.35)) {
        px = x;
        py = y;
      }
      this.trail.push({ x: px, y: py });
    }
    TRAIN.forEach((t, i) => {
      const p = this.trailAt(t.gap);
      w.actors.push({
        id: w.nextId++, team: 0, kind: "summon", x: p.x, y: p.y, vx: 0, vy: 0, r: 0.4,
        hp: 1, maxHp: 1, speed: lead.speed, dmg: 0, dir: "e", anim: "idle", animT: i * 0.37,
        sprite: t.sprite, scale: t.scale, st: newStatus(), shield: 0, shieldT: 0, invulnT: 0, hitFlash: 0,
        dead: false, deadT: 0, section: 0, aggro: false, cd: 0, windup: 0, moveIdx: 0, phase: 0,
        homeX: p.x, homeY: p.y, follow: t.gap,
      });
    });
  }

  /** The point `gap` tiles back along the lead cart's tracks. */
  private trailAt(gap: number): { x: number; y: number } {
    const i = Math.min(this.trail.length - 1, Math.round(gap / TRAIL_STEP));
    return this.trail[Math.max(0, i)] ?? { x: 0, y: 0 };
  }

  /** Lays the lead cart's tracks and moves the rest of the train along them. */
  private updateTrain(lead: Actor, dt: number) {
    const w = this.w;
    const head = this.trail[0];
    if (head) {
      let d = Math.hypot(lead.x - head.x, lead.y - head.y);
      // Fill in a track point every TRAIL_STEP tiles of road the cart covered.
      while (d >= TRAIL_STEP) {
        const t = TRAIL_STEP / d;
        const h = this.trail[0];
        this.trail.unshift({ x: h.x + (lead.x - h.x) * t, y: h.y + (lead.y - h.y) * t });
        d -= TRAIL_STEP;
      }
      const keep = Math.ceil(TRAIN_LEN / TRAIL_STEP) + 2;
      if (this.trail.length > keep) this.trail.length = keep;
    }
    const moving = lead.anim === "walk";
    for (const f of w.actors) {
      if (f.follow === undefined || f.dead) continue;
      f.animT += dt;
      const p = this.trailAt(f.follow);
      const dx = p.x - f.x;
      const dy = p.y - f.y;
      const l = Math.hypot(dx, dy);
      if (l > 0.01) {
        // Glide onto the track point (a step behind it at most), facing the way the road goes.
        const step = Math.min(l, Math.max(lead.speed, l * 4) * dt);
        f.x += (dx / l) * step;
        f.y += (dy / l) * step;
        f.dir = dirOf(dx, dy, f.dir);
      }
      f.anim = moving && l > 0.01 ? "walk" : "idle";
    }
  }

  // ---------- per frame (host) ----------

  update(dt: number) {
    const w = this.w;
    this.status = "";
    if (hasMod(w, "sandstorm")) this.updateStorm(dt);
    if (hasMod(w, "thunder")) this.updateThunder(dt);
    this.updateVisibility();
    this.updateBeams(dt);
    this.updateObjects(dt);
    this.updateWaves(dt);
    this.updateEscape(dt);
    this.updateEvents();
    if (this.escort) {
      this.updateEscort(this.escort, dt);
      if (this.trail.length) this.updateTrain(this.escort, dt);
    }
  }

  private updateStorm(dt: number) {
    const w = this.w;
    const s = stormAt(w.time);
    const on = s > 0;
    if (on && !this.storming) {
      w.events.message("Sandsturm zieht auf!", "warn");
      w.events.sound("spin");
    }
    this.storming = on;
    if (!on) return;
    // Gusts push everyone downwind; walls and props stop them as usual.
    const gx = 1.1 * s;
    const gy = 0.45 * s;
    for (const a of w.actors) {
      if (a.dead || a.def?.behavior === "boss" || a.def?.behavior === "siege") continue;
      w.moveActor(a, gx * dt, gy * dt);
    }
  }

  private updateThunder(dt: number) {
    const w = this.w;
    this.thunderT -= dt;
    if (this.thunderT > 0) return;
    this.thunderT = 5 + w.rng() * 5;
    const alive = w.slots.filter((s) => !s.actor.dead);
    if (!alive.length) return;
    const h = alive[Math.floor(w.rng() * alive.length)].actor;
    const x = h.x + (w.rng() - 0.5) * 3;
    const y = h.y + (w.rng() - 0.5) * 3;
    if (!w.walkable(x, y, 0.1)) return;
    w.telegraphs.push({ x, y, r: 1.6, t: 0, dur: 1.2, kind: "circle", color: "rgba(255,240,120,.35)" });
    w.zones.push({ x, y, r: 1.6, t: 0, dur: 0.1, team: 1, dmg: 26 * w.mult, every: 0.1, tick: 0, el: "lightning", delay: 1.2, hits: 0, maxHits: 1, fx: "", stun: 0.4 }); // the strike fx comes from the timer below
    w.later(1.2, () => {
      w.addFx(x, y, THUNDER_FX, THUNDER_DUR, 1.6);
      w.events.sound("thunder", x, y);
      // Lightning also hurts enemies near the strike.
      w.areaDamage(x, y, 1.6, 26 * w.mult, 0, "lightning", { stun: 0.6 });
    });
  }

  /** Light for lantern ghosts (night) and stealth for sand wraiths and ninjas. */
  private updateVisibility() {
    const w = this.w;
    for (const a of w.actors) {
      if (a.dead || a.kind !== "enemy" || !a.def) continue;
      if (a.def.ghost) a.alpha = this.lit(a.x, a.y) ? 1 : 0.07;
      else if (a.def.stealth) {
        const near = w.heroDist(a.x, a.y) < 3.6 || a.hitFlash > 0 || a.windup > 0 || a.anim === "attack";
        const target = near ? 1 : 0.12;
        a.alpha = (a.alpha ?? 1) + (target - (a.alpha ?? 1)) * 0.15;
      }
    }
  }

  /** Is this point lit at night: near a hero, a burning brazier, a lit lantern or the beam. */
  lit(x: number, y: number): boolean {
    const w = this.w;
    if (!hasMod(w, "night") && !w.map.def.dark) return true;
    for (const s of w.slots) if (!s.actor.dead && Math.hypot(s.actor.x - x, s.actor.y - y) < 3.4) return true;
    for (const o of w.objects) {
      const lamp = (o.ch === "Q" && o.state === 1) || o.ch === "x" || o.ch === "G" || (o.ch === "Z" && o.state === 1);
      if (lamp && Math.hypot(o.x + 0.5 - x, o.y + 0.5 - y) < 4.6) return true;
    }
    return false;
  }

  private updateBeams(dt: number) {
    const w = this.w;
    if (!w.objects.some((o) => o.ch === "G")) return;
    this.beams = traceBeams(w);
    for (const b of this.beams) {
      if (b.hit && b.hit.state === 0) {
        b.hit.state = 1;
        w.solved.add(`lit:${b.hit.key}`);
        w.events.sound("checkpoint", b.hit.x, b.hit.y);
        w.events.message("Der Kristall leuchtet auf!", "good");
        w.addFx(b.hit.x + 0.5, b.hit.y + 0.5, "fx_baldGleam", 0.8, 1.4);
      }
      // The beam scorches enemies standing in it.
      const cells = new Set(b.cells);
      for (const a of w.actors) {
        if (a.dead || a.team !== 1) continue;
        if (cells.has(Math.floor(a.y) * w.map.w + Math.floor(a.x))) w.damage(a, 30 * w.mult * dt, { el: "fire", silent: true });
      }
    }
  }

  private updateObjects(dt: number) {
    const w = this.w;
    for (const o of w.objects) {
      if (o.ch === "N" && o.t > 0) o.t = Math.max(0, o.t - dt);
      if (o.ch === "U" && o.state === 1) this.rollCart(o, dt);
    }
    // Inscription for the bells, once a hero comes near the first one.
    if (!this.bellHint) {
      for (const wire of w.map.def.wires ?? []) {
        if (wire.mode !== "seq") continue;
        const bells = wire.triggers.map((k) => w.objByKey.get(k)).filter((o): o is MapObj => !!o);
        if (bells.some((b) => w.heroDist(b.x + 0.5, b.y + 0.5) < 6)) {
          this.bellHint = true;
          w.events.message(`Inschrift: ${bells.map((b) => BELL_NAMES[b.variant % 4]).join(", dann ")}`, "info");
        }
      }
    }
  }

  // ---------- touch and use ----------

  /** Things the hero triggers by walking up to them (called per hero slot). */
  touch(h: Actor) {
    const w = this.w;
    for (const o of w.objects) {
      const d = Math.hypot(o.x + 0.5 - h.x, o.y + 0.5 - h.y);
      if (o.ch === "M" && o.state === 0 && d < 1.1) {
        this.clear(o);
        w.solved.add(`scrap:${o.key}`);
        w.events.sound("chest");
        w.events.message("Kartenfetzen gefunden!", "good");
        w.addFx(o.x + 0.5, o.y + 0.5, "fx_baldGleam", 0.6, 1);
      }
      if (o.ch === "V" && o.state === 0 && d < 3 && w.map.def.waves?.[o.key]) this.startWaves(o);
      if (o.ch === "shrine" && o.state === 0 && d < 1.6) this.useShrine(o);
      if (o.ch === "cursed" && o.state === 0 && d < 1.6) this.openCursed(o);
    }
  }

  /** Objects a press of the use key or a click acts on. */
  usable(o: MapObj): boolean {
    return o.ch === "J" || (o.ch === "N" && o.state !== 2) || (o.ch === "Q" && o.state === 0) || (o.ch === "X" && o.state === 0) || (o.ch === "U" && o.state === 0);
  }

  /** Uses a mechanics object; false when it is not one. */
  use(o: MapObj, by: Actor): boolean {
    const w = this.w;
    switch (o.ch) {
      case "J":
        o.state = (o.state + 1) % 2;
        w.events.sound("lever", o.x, o.y);
        return true;
      case "N":
        this.ringBell(o);
        return true;
      case "Q":
        if (o.state !== 0) return true;
        o.state = 1;
        w.solved.add(`lit:${o.key}`);
        w.events.sound("checkpoint", o.x, o.y);
        w.addFx(o.x + 0.5, o.y + 0.5, "fx_holyFlame", 0.6, 1);
        return true;
      case "X":
        if (o.state !== 0) return true;
        this.openCage(o);
        return true;
      case "U":
        if (o.state !== 0) return true;
        this.pushCart(o, by);
        return true;
    }
    return false;
  }

  /** A blow on a bell rings it too. */
  hit(o: MapObj): boolean {
    if (o.ch === "N" && o.state !== 2) {
      this.ringBell(o);
      return true;
    }
    return false;
  }

  private ringBell(o: MapObj) {
    const w = this.w;
    if (o.t > 0.3) return;
    o.t = 1;
    w.events.sound("bell", o.x, o.y);
    const wires = w.map.def.wires ?? [];
    const idx = wires.findIndex((x) => x.mode === "seq" && x.triggers.includes(o.key));
    if (idx < 0) return;
    const wire = wires[idx];
    if (w.solved.has(`wire:${idx}`)) return;
    const next = wire.triggers.find((k) => w.objByKey.get(k)?.state !== 2);
    if (next === o.key) {
      o.state = 2;
      w.solved.add(`bell:${o.key}`);
      if (wire.triggers.every((k) => w.objByKey.get(k)?.state === 2)) {
        w.fireWire(idx, true);
        w.events.message("Die Glocken klingen zusammen – ein Weg öffnet sich", "good");
      }
    } else {
      for (const k of wire.triggers) {
        const b = w.objByKey.get(k);
        if (b) {
          b.state = 0;
          w.solved.delete(`bell:${k}`);
        }
      }
      w.events.message("Falscher Ton – von vorn!", "warn");
    }
  }

  private openCage(o: MapObj) {
    const w = this.w;
    this.clear(o);
    w.solved.add(`cage:${o.key}`);
    w.events.sound("gate", o.x, o.y);
    w.text(o.x + 0.5, o.y + 0.5, "Befreit!", "#7dff7a", true);
    w.events.xp(25 * (1 + w.mission.tier * 0.25));
    w.dropTaler(o.x + 0.5, o.y + 0.5, Math.round(6 * w.mult));
    // The prisoner fights alongside for a while.
    w.summon("villager", 1, 70, 7, 30);
    const freed = w.objects.filter((x) => x.ch === "X");
    if (freed.every((x) => x.state === 9)) w.events.message("Alle Gefangenen befreit!", "good");
  }

  private useShrine(o: MapObj) {
    const w = this.w;
    o.state = 1;
    w.solved.add(`shrine:${o.key}`);
    const kinds = [
      { msg: "Brunnen der Kraft: +30 % Schaden", b: { id: "shrine", t: 60, dmg: 0.3 } },
      { msg: "Brunnen der Eile: schneller laufen und schlagen", b: { id: "shrine", t: 60, speed: 0.25, atkspd: 0.2 } },
      { msg: "Brunnen des Lebens: Heilung über Zeit", b: { id: "shrine", t: 60, regen: 0.02 } },
      { msg: "Brunnen des Glücks: mehr Beute", b: { id: "shrine", t: 90, loot: 0.6 } },
    ];
    const k = kinds[Math.floor(w.rng() * kinds.length)];
    for (const s of w.slots) w.withSlot(s, () => w.addBuff({ ...k.b }));
    w.events.message(k.msg, "good");
    w.events.sound("potion", o.x, o.y);
    w.addFx(o.x + 0.5, o.y + 0.5, "fx_herbHeal", 0.8, 1.6);
  }

  private openCursed(o: MapObj) {
    const w = this.w;
    o.state = 1;
    w.events.message("Verfluchte Truhe! Besiegt die Wächter!", "warn");
    w.events.sound("boss_roar", o.x, o.y);
    const chars = new Set(w.map.def.rows.join(""));
    const pool = Object.entries({ ...ENEMY_CHARS, ...(w.map.def.enemies ?? {}) })
      .filter(([ch, id]) => chars.has(ch) && ENEMIES[id] && ENEMIES[id].behavior !== "siege")
      .map(([, id]) => id);
    if (!pool.length) pool.push("peasant");
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const x = o.x + 0.5 + Math.cos(ang) * 2.6;
      const y = o.y + 0.5 + Math.sin(ang) * 2.6;
      if (!w.walkable(x, y, 0.4)) continue;
      const a = w.spawnEnemy(pool[Math.floor(w.rng() * pool.length)], x, y);
      if (!a) continue;
      if (i === 0 && !a.champion) w.makeChampion(a, "brutal");
      a.aggro = true;
      ids.push(a.id);
      w.addFx(x, y, "fx_teleport", 0.5, 1);
    }
    this.cursedAlive.set(o.key, ids);
  }

  private updateEvents() {
    const w = this.w;
    for (const [key, ids] of this.cursedAlive) {
      if (ids.some((id) => w.actors.some((a) => a.id === id && !a.dead))) continue;
      this.cursedAlive.delete(key);
      const o = w.objByKey.get(key);
      if (!o) continue;
      o.state = 2;
      w.solved.add(`cursed:${key}`);
      w.solid[o.y * w.map.w + o.x] = 0;
      w.events.sound("chest", o.x, o.y);
      w.events.message("Der Fluch ist gebrochen!", "good");
      for (let i = 0; i < 2; i++) w.dropItem(o.x + 0.5, o.y + 0.5, 1);
      w.dropTaler(o.x + 0.5, o.y + 0.5, Math.round(30 * w.mult));
    }
    const t = this.thief;
    if (t && !t.dead && t.aggro) {
      if (t.life === undefined) w.events.message("Ein Taschendieb! Schnappt ihn!", "warn");
      t.life = t.life ?? 22;
      if (t.life < 1.2) {
        w.events.message("Der Dieb ist entkommen!", "warn");
        this.thief = null;
      }
    }
  }

  // ---------- defend banners ----------

  private startWaves(o: MapObj) {
    const w = this.w;
    const spec = w.map.def.waves?.[o.key];
    if (!spec) return;
    o.state = 1;
    this.waveIdx.set(o.key, 0);
    this.wavePause.set(o.key, 1.5);
    this.waveAlive.set(o.key, []);
    w.events.message(spec.duel ? "Ein Duell! Stellt euch dem Herausforderer!" : "Haltet das Banner!", "warn");
    w.events.sound("boss_roar", o.x, o.y);
  }

  private updateWaves(dt: number) {
    const w = this.w;
    for (const [key, alive] of this.waveAlive) {
      const o = w.objByKey.get(key)!;
      const spec = w.map.def.waves![key];
      const idx = this.waveIdx.get(key) ?? 0;
      const left = alive.filter((id) => w.actors.some((a) => a.id === id && !a.dead));
      this.waveAlive.set(key, left);
      this.status = spec.duel ? "Duell" : `Welle ${Math.min(idx, spec.waves.length)}/${spec.waves.length}`;
      if (left.length) continue;
      if (idx >= spec.waves.length) {
        o.state = 2;
        w.solved.add(`banner:${key}`);
        this.waveAlive.delete(key);
        w.events.message(spec.duel ? "Duell gewonnen!" : "Das Banner ist gehalten!", "good");
        w.events.sound("checkpoint", o.x, o.y);
        (w.map.def.wires ?? []).forEach((wire, i) => {
          if (wire.triggers.includes(key) && wire.mode !== "all") w.fireWire(i, true);
        });
        continue;
      }
      const p = (this.wavePause.get(key) ?? 0) - dt;
      this.wavePause.set(key, p);
      if (p > 0) continue;
      this.wavePause.set(key, 2.5);
      this.waveIdx.set(key, idx + 1);
      if (idx > 0) w.events.message(`Welle ${idx + 1}!`, "warn");
      const ids: number[] = [];
      for (const part of spec.waves[idx].split(/\s+/)) {
        const [id, n] = part.split("*");
        for (let i = 0; i < (+n || 1); i++) {
          const spot = this.spawnSpot(o.x + 0.5, o.y + 0.5);
          if (!spot) continue;
          const a = w.spawnEnemy(id, spot.x, spot.y);
          if (!a) continue;
          a.aggro = true;
          ids.push(a.id);
          w.addFx(spot.x, spot.y, "fx_teleport", 0.5, 1);
        }
      }
      this.waveAlive.set(key, ids);
    }
  }

  private spawnSpot(cx: number, cy: number): { x: number; y: number } | null {
    const w = this.w;
    for (let i = 0; i < 30; i++) {
      const ang = w.rng() * Math.PI * 2;
      const r = 6 + w.rng() * 3;
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      if (w.walkable(x, y, 0.45) && w.lineOfSight(cx, cy, x, y)) return { x, y };
    }
    return null;
  }

  // ---------- escort ----------

  private updateEscort(a: Actor, dt: number) {
    const w = this.w;
    if (a.dead) return;
    a.animT += dt;
    if ((a.downT ?? 0) > 0) {
      a.downT! -= dt;
      a.anim = "dead";
      if (a.downT! <= 0) {
        a.hp = a.maxHp * 0.5;
        a.anim = "idle";
        w.text(a.x, a.y, "Weiter geht's!", "#7dff7a");
      }
      this.status = "Karawane am Boden";
      return;
    }
    if (a.hp < a.maxHp) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.01 * dt);
    const dist = this.escortDist;
    const ex = w.objects.find((o) => o.ch === "E");
    if (!dist || !ex) return;
    const heroNear = w.heroDist(a.x, a.y) < 6;
    const danger = w.actors.some((e) => e.kind === "enemy" && !e.dead && e.aggro && Math.hypot(e.x - a.x, e.y - a.y) < 5);
    const atExit = Math.hypot(ex.x + 0.5 - a.x, ex.y + 0.5 - a.y) < 2;
    this.status = atExit ? "" : danger ? "Schützt die Karawane!" : heroNear ? "Begleitet die Karawane" : "Die Karawane wartet";
    const kamal = a.sprite === "oxram" && w.map.def.goal === "escort";
    if (kamal && atExit && !this.arrived) this.arrive(a);
    this.waitT = kamal && !heroNear && !atExit && !danger ? this.waitT + dt : 0;
    if (this.waitT > 6 && this.waitT - dt <= 6) this.say( "Kaufmann Kamal: Der Ochse wartet. Der Ochse ist geduldig. Ich nicht.");
    const go = heroNear && !danger && !atExit;
    // Speed eases in and out, so the wagon starts and stops like a heavy ox cart.
    const v0 = a.escortV ?? 0;
    const v = go ? Math.min(a.speed, v0 + a.speed * 1.6 * dt) : Math.max(0, v0 - a.speed * (danger ? 5 : 2.5) * dt);
    a.escortV = v;
    if (v <= 0) {
      if (a.anim === "walk") a.anim = "idle";
      return;
    }
    const aim = this.escortAim(a, dist);
    if (!aim) {
      a.escortV = 0;
      a.anim = "idle";
      return;
    }
    // Steer: the heading turns towards a point a few tiles down the road instead of hopping from
    // tile centre to tile centre, so the cart rolls in smooth curves and keeps its view.
    const want = Math.atan2(aim[1] - a.y, aim[0] - a.x);
    let h = a.escortH ?? want;
    const diff = Math.atan2(Math.sin(want - h), Math.cos(want - h));
    const maxTurn = 3.2 * dt;
    h += Math.max(-maxTurn, Math.min(maxTurn, diff));
    const step = v * dt;
    const x0 = a.x;
    const y0 = a.y;
    w.moveActor(a, Math.cos(h) * step, Math.sin(h) * step);
    if (Math.hypot(a.x - x0, a.y - y0) < step * 0.3) {
      // Stuck on a corner: turn straight to the aim point.
      h = want;
      w.moveActor(a, Math.cos(h) * step, Math.sin(h) * step);
    }
    a.escortH = h;
    a.dir = dirOf(Math.cos(h), Math.sin(h), a.dir);
    a.anim = "walk";
    if (a.sprite === "oxram" && w.map.def.goal === "escort") this.escortChatter(dt);
  }

  /** Kamal, the merchant on the cart, asks what every passenger asks. */
  private escortChatter(dt: number) {
    this.chatT -= dt;
    if (this.chatT > 0) return;
    this.chatT = 20 + this.w.rng() * 8;
    this.say(CARAVAN_CHAT[this.chatIdx % CARAVAN_CHAT.length]);
    this.chatIdx++;
  }

  private say(line: string) {
    this.w.events.message(line, "info");
  }

  /** The punch line at the well: it has run dry, so the caravan sells it water. */
  private arrive(a: Actor) {
    const w = this.w;
    this.arrived = true;
    const wl = this.well ?? { x: a.x, y: a.y };
    w.text(wl.x + 0.5, wl.y + 0.5, "Versiegt!", "#ffd43a", true);
    w.events.message("Brunnenwart: Willkommen! Der Brunnen ist versiegt. Seit drei Sommern.", "info");
    w.later(2.5, () => {
      w.events.message("Kaufmann Kamal: Darum haben wir ja vierzig Fässer Wasser geladen.", "info");
      w.text(a.x, a.y, "Muuuh!", "#fff4d0");
    });
    w.later(5, () => {
      w.events.message("Kaufmann Kamal: Ein Eimer drei Dinar. Für Brunnenwarte fünf.", "good");
      w.text(wl.x + 0.5, wl.y + 0.5, "Wucher!", "#ff9a6a");
    });
  }

  /** The farthest point a few tiles down the distance field that the cart can roll to straight. */
  private escortAim(a: Actor, dist: Int32Array): [number, number] | null {
    const w = this.w;
    const m = w.map;
    let tx = Math.floor(a.x);
    let ty = Math.floor(a.y);
    let aim: [number, number] | null = null;
    for (let i = 0; i < 6; i++) {
      const here = dist[ty * m.w + tx];
      let best: [number, number] | null = null;
      let bd = here < 0 ? Infinity : here;
      for (const [dx, dy] of DIRS) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
        const d = dist[ny * m.w + nx];
        if (d >= 0 && d < bd && w.walkable(nx + 0.5, ny + 0.5, 0.3)) {
          bd = d;
          best = [nx, ny];
        }
      }
      if (!best) break;
      [tx, ty] = best;
      const p: [number, number] = [tx + 0.5, ty + 0.5];
      if (i === 0) aim = p;
      else if (this.clearRun(a.x, a.y, p[0], p[1])) aim = p;
      else break;
    }
    return aim;
  }

  private clearRun(x0: number, y0: number, x1: number, y1: number): boolean {
    const w = this.w;
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!w.walkable(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0.4)) return false;
    }
    return true;
  }

  /** The exit waits for the escort when the mission is an escort. */
  exitReady(): boolean {
    const w = this.w;
    if (w.map.def.goal !== "escort" || !this.escort) return true;
    const ex = w.objects.find((o) => o.ch === "E");
    return !!ex && Math.hypot(ex.x + 0.5 - this.escort.x, ex.y + 0.5 - this.escort.y) < 3.5;
  }

  // ---------- mine carts ----------

  private pushCart(o: MapObj, by: Actor) {
    const w = this.w;
    const m = w.map;
    const rail = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.ground[y * m.w + x] === "rail";
    const ax = o.x + 0.5 - by.x;
    const ay = o.y + 0.5 - by.y;
    const pref: Dir4[] = Math.abs(ax) > Math.abs(ay) ? [[Math.sign(ax), 0], [0, Math.sign(ay) || 1], [0, -(Math.sign(ay) || 1)]] : [[0, Math.sign(ay)], [Math.sign(ax) || 1, 0], [-(Math.sign(ax) || 1), 0]];
    const d = pref.find(([dx, dy]) => rail(o.x + dx, o.y + dy));
    if (!d) {
      w.events.sound("thud", o.x, o.y);
      return;
    }
    o.dir = d;
    o.state = 1;
    o.t = 0;
    w.events.sound("charge", o.x, o.y);
  }

  private rollCart(o: MapObj, dt: number) {
    const w = this.w;
    const m = w.map;
    o.t += dt;
    if (o.t < 0.11) return;
    o.t = 0;
    const rail = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.ground[y * m.w + x] === "rail";
    let [dx, dy] = o.dir ?? [1, 0];
    if (!rail(o.x + dx, o.y + dy)) {
      // Follow a bend; at the end of the line crash into whatever stands there.
      const turn = ([[dy, dx], [-dy, -dx]] as Dir4[]).find(([tx, ty]) => rail(o.x + tx, o.y + ty));
      if (!turn) {
        this.cartCrash(o, o.x + dx, o.y + dy);
        return;
      }
      [dx, dy] = turn;
      o.dir = turn;
    }
    o.x += dx;
    o.y += dy;
    for (const a of w.actors) {
      if (a.dead || a.kind === "player" || a.escort) continue;
      if (Math.hypot(a.x - (o.x + 0.5), a.y - (o.y + 0.5)) < 0.9) w.damage(a, 60 * w.mult, { knock: 2, kx: dx, ky: dy, stun: 1 });
    }
  }

  private cartCrash(o: MapObj, x: number, y: number) {
    const w = this.w;
    o.state = 2;
    w.addShake(6);
    w.events.sound("rubble", o.x, o.y);
    w.addFx(x + 0.5, y + 0.5, "fx_creakClatter", 0.6, 1.6, true);
    const t = w.objAt(x, y);
    if (t && (t.ch === "$" || t.ch === "b" || t.ch === "c" || t.ch === "o")) w.breakObject(t.key);
    if (t?.ch === "o") {
      t.state = 9;
      w.solid[y * w.map.w + x] = 0;
    }
  }

  // ---------- escape ----------

  startEscape() {
    const w = this.w;
    if (this.escapeT >= 0) return;
    this.escapeT = w.map.def.escape ?? 60;
    w.events.message("Alles stürzt ein! Raus hier!", "warn");
    w.events.sound("rubble");
    w.addShake(8);
  }

  private updateEscape(dt: number) {
    const w = this.w;
    if (this.escapeT < 0) return;
    this.escapeT = Math.max(0, this.escapeT - dt);
    if (w.rng() < dt * 2) {
      w.addShake(2);
      const h = w.slots[Math.floor(w.rng() * w.slots.length)].actor;
      const x = h.x + (w.rng() - 0.5) * 8;
      const y = h.y + (w.rng() - 0.5) * 8;
      w.telegraphs.push({ x, y, r: 1.2, t: 0, dur: 0.9, kind: "circle" });
      w.zones.push({ x, y, r: 1.2, t: 0, dur: 0.1, team: 1, dmg: 14 * w.mult, every: 0.1, tick: 0, el: "phys", delay: 0.9, hits: 0, maxHits: 1, fx: "fx_creakClatter" });
    }
    if (this.escapeT <= 0) for (const s of w.slots) if (!s.actor.dead) w.damage(s.actor, s.actor.maxHp * 0.08 * dt, { silent: true });
  }

  // ---------- combat hooks ----------

  /** True when the hit is stopped: counter stance, flying or burrowed, lying down, unseen ghost. */
  shield(t: Actor, o: { from?: Actor; melee?: boolean; el?: string }): boolean {
    const w = this.w;
    if (t.follow !== undefined) return true;
    if (t.hidden || (t.downT ?? 0) > 0 && !(t.def?.revive && o.el === "fire")) return true;
    if (t.def?.ghost && t.team === 1 && !this.lit(t.x, t.y)) return true;
    if ((t.stanceT ?? 0) > w.time && o.from && o.from.team !== t.team && o.melee) {
      // Parry: the blow glances off and the attacker is struck back.
      w.text(t.x, t.y, "Konter!", "#ffd43a", true);
      w.events.sound("block", t.x, t.y);
      w.addFx(t.x, t.y, "fx_hit", 0.3, 1.2);
      t.stanceT = 0;
      w.damage(o.from, t.dmg * 0.8, { from: t, knock: 1.2, stun: 0.6 });
      return true;
    }
    return false;
  }

  /** Called when a hit takes the last hp; true when the actor does not die (yet). */
  zeroHp(t: Actor, el?: string): boolean {
    const w = this.w;
    if (t.escort) {
      t.hp = 1;
      t.downT = 8;
      w.events.message("Die Karawane ist getroffen! Verteidigt sie!", "warn");
      if (t.sprite === "oxram") w.text(t.x, t.y, "Der Ochse stellt sich tot.", "#fff4d0");
      return true;
    }
    if (t.def?.revive && !t.revived && el !== "fire") {
      t.revived = true;
      t.hp = 1;
      t.downT = 2.8;
      t.anim = "dead";
      t.animT = 0;
      t.deadT = 0;
      t.windup = 0;
      w.later(2.8, () => {
        if (t.dead) return;
        t.hp = t.maxHp * 0.5;
        t.anim = "idle";
        w.text(t.x, t.y, "Steht wieder auf!", "#ece4cc");
      });
      return true;
    }
    return false;
  }

  /** Lying mummies tick down here (their AI is held while downT runs). */
  tickActor(a: Actor, dt: number) {
    if ((a.downT ?? 0) > 0 && !a.escort) a.downT = Math.max(0, a.downT! - dt);
  }

  /** Side goals of the new worlds. */
  sideGoals(side: string[]) {
    const w = this.w;
    if (w.objects.some((o) => o.ch === "M" && o.state === 9)) side.push("scrap");
    const cages = w.objects.filter((o) => o.ch === "X");
    if (cages.length && cages.every((o) => o.state === 9)) side.push("freed");
  }

  /** Movement factor of a hero: quicksand slows. */
  speedMul(h: Actor): number {
    const w = this.w;
    const g = w.map.ground[Math.floor(h.y) * w.map.w + Math.floor(h.x)];
    let f = 1;
    if (g === "quicksand") f *= 0.5;
    return f;
  }

  /** Quicksand pulls whoever stands in it towards the middle of the tile. */
  sink(a: Actor, dt: number) {
    const w = this.w;
    const tx = Math.floor(a.x);
    const ty = Math.floor(a.y);
    if (w.map.ground[ty * w.map.w + tx] !== "quicksand") return;
    w.moveActor(a, (tx + 0.5 - a.x) * dt * 1.2, (ty + 0.5 - a.y) * dt * 1.2);
  }

  /** Objective line additions (escape timer, waves, escort). */
  statusLine(): string {
    const parts: string[] = [];
    if (this.escapeT >= 0) parts.push(`${Math.ceil(this.escapeT)} s`);
    if (this.status) parts.push(this.status);
    return parts.join(" · ");
  }
}

/** Extra sprite groups a map's mechanics need (prisoners, escort, thief, summoned helpers). */
export function mechanicGroups(rows: string[], theme: string): string[] {
  const chars = new Set(rows.join(""));
  // The pickpocket of the random events can turn up in any mission; without his sheet he was a red dot.
  const out = ["peasant", "thief"];
  const japan = theme === "japan" || theme === "jcastle" || theme === "volcano";
  if (chars.has("F")) out.push(japan ? "hildegard" : "oxram");
  if (chars.has("F") && !japan) out.push("sheep");
  return out;
}
