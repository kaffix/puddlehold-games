// Story areas in the world: people who stand and turn towards the hero, gates to other areas,
// and the water level. The conversations themselves run outside the simulation (story/flow.ts).

import { newStatus, type Actor, type MapObj } from "./entities";
import { dirOf, GATE_R, type World } from "./world";
import { TH, TW } from "./iso";

/** How close a hero must stand to talk to someone. */
export const TALK_R = 1.9;
/** How close the whole party must stand to a shrine to travel together. */
export const SHRINE_R = 4;
/** The shrine in Puddlehold, where merchant, smith and chest stand. */
export const VILLAGE_SHRINE = "kreuz_dorf";
/** Region name of the village on the act I map. */
const VILLAGE = "Puddlehold";
/** A companion this far off counts as away (worth a trip to them). */
const AWAY_R = 12;

export class StoryWorld {
  /** People standing in the area (drawn like actors, never hit, never in w.actors). */
  readonly npcs: (Actor & { npc: string })[] = [];
  /** Wayside shrines: landmarks of the map one can talk to (fast travel). Same id prefix as story/act1. */
  readonly shrines: { id: string; x: number; y: number }[] = [];
  /** Gate the leader stood on last, so a gate fires once per step onto it. */
  private onGate: string | null = null;
  private gateMsgT = -99;

  constructor(private w: World, present: { id: string; sprite: string; name: string }[]) {
    const def = w.map.def;
    if (!def.story) return;
    for (const spot of def.npcs ?? []) {
      if (spot.id.startsWith("kreuz_")) {
        this.shrines.push({ id: spot.id, x: spot.x + 0.5, y: spot.y + 0.5 });
        continue;
      }
      const who = present.find((p) => p.id === spot.id);
      if (!who) continue;
      const a = {
        id: w.nextId++, team: 0 as const, kind: "summon" as const, x: spot.x + 0.5, y: spot.y + 0.5, vx: 0, vy: 0, r: 0.4,
        hp: 1, maxHp: 1, speed: 0, dmg: 0, dir: "s" as const, anim: "idle" as const, animT: Math.random() * 2, sprite: who.sprite, scale: 1,
        st: newStatus(), shield: 0, shieldT: 0, invulnT: 0, hitFlash: 0, dead: false, deadT: 0, section: 0,
        aggro: false, cd: 0, windup: 0, moveIdx: 0, phase: 0, homeX: spot.x, homeY: spot.y, npc: spot.id, title: who.name,
      };
      this.npcs.push(a);
      // People block their tile, like a crate.
      w.solid[spot.y * w.map.w + spot.x] = 1;
    }
  }

  /** Someone leaves the area (a companion who joined): drawn no more, tile free again. */
  leave(ids: Set<string>) {
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const a = this.npcs[i];
      if (!ids.has(a.npc)) continue;
      this.npcs.splice(i, 1);
      this.w.solid[Math.floor(a.homeY) * this.w.map.w + Math.floor(a.homeX)] = 0;
    }
  }

  update(dt: number) {
    for (const a of this.npcs) {
      a.animT += dt;
      // Turn towards a hero who comes close.
      let best: Actor | null = null;
      let bd = 5;
      for (const s of this.w.slots) {
        const d = Math.hypot(s.actor.x - a.x, s.actor.y - a.y);
        if (!s.actor.dead && d < bd) {
          bd = d;
          best = s.actor;
        }
      }
      if (best) a.dir = dirOf(best.x - a.x, best.y - a.y, a.dir);
    }
  }

  /** Person within talking distance of this hero, nearest first. */
  npcNear(h: Actor): string | null {
    let best: string | null = null;
    let bd = TALK_R;
    for (const a of [...this.npcs.map((n) => ({ id: n.npc, x: n.x, y: n.y })), ...this.shrines]) {
      const d = Math.hypot(a.x - h.x, a.y - h.y);
      if (d < bd) {
        bd = d;
        best = a.id;
      }
    }
    return best;
  }

  /** Person or shrine under the mouse at (x, y), for click to talk. */
  npcAt(x: number, y: number): { id: string; x: number; y: number } | null {
    // Compare on screen (isometric): people and shrines stand up from their tile.
    const hit = (px: number, py: number, half: number, tall: number) => {
      const sx = (x - px - (y - py)) * (TW / 2);
      const sy = (x - px + (y - py)) * (TH / 2);
      return Math.abs(sx) < half && sy > -tall && sy < 12;
    };
    for (const a of this.npcs) if (hit(a.x, a.y, 22, 64)) return { id: a.npc, x: a.x, y: a.y };
    for (const s of this.shrines) if (hit(s.x, s.y, 60, 100)) return s; // travel catapult
    return null;
  }

  /**
   * A cave landmark under the mouse: its entrance (the nearest gate within a few steps), or
   * `gate: null` for a cave that is only scenery. Null when no cave is under the mouse.
   */
  caveAt(x: number, y: number): { gate: { x: number; y: number } | null } | null {
    for (const o of this.w.objects) {
      if (o.ch !== "&" || (this.w.map.def.landmarks?.[+o.key.slice(1)] ?? "").split("@")[0] !== "cave") continue;
      const sx = (x - o.x - 0.5 - (y - o.y - 0.5)) * (TW / 2);
      const sy = (x - o.x - 0.5 + (y - o.y - 0.5)) * (TH / 2);
      if (!(Math.abs(sx) < 70 && sy > -110 && sy < 30)) continue;
      let gate: { x: number; y: number } | null = null;
      let gd = 6;
      for (const g of this.w.objects) {
        if (g.ch !== "E") continue;
        const d = Math.hypot(g.x - o.x, g.y - o.y);
        if (d < gd) {
          gd = d;
          gate = { x: g.x + 0.5, y: g.y + 0.5 };
        }
      }
      return { gate };
    }
    return null;
  }

  /** The current hero asks to talk: true when someone was there. */
  talk(): boolean {
    const id = this.npcNear(this.w.hero);
    if (!id) return false;
    this.w.events.talk?.(id, this.w.cur.pid);
    return true;
  }

  /** A hero stands on gate `o`: with the whole party there, the area changes. */
  touchGate(o: MapObj) {
    const idx = +o.key.slice(1);
    const g = this.w.map.def.gates?.[idx];
    if (!g) return;
    if (this.onGate === o.key) return;
    const alive = this.w.slots.filter((s) => !s.actor.dead);
    const there = alive.filter((s) => Math.hypot(s.actor.x - o.x - 0.5, s.actor.y - o.y - 0.5) <= GATE_R);
    if (there.length < alive.length) {
      if (this.w.time - this.gateMsgT > 3) {
        this.gateMsgT = this.w.time;
        this.w.events.message(`Wartet am Tor aufeinander (${there.length}/${alive.length})`, "info");
      }
      return;
    }
    this.onGate = o.key;
    this.w.events.gate?.(g.to);
  }

  /** Leader stepped off every gate: the next step onto one counts again. */
  leftGates(h: Actor) {
    if (!this.onGate) return;
    const o = this.w.objByKey.get(this.onGate);
    if (!o || Math.hypot(o.x + 0.5 - h.x, o.y + 0.5 - h.y) > 1.6) this.onGate = null;
  }

  /** Shrine by id, or null. */
  shrine(id: string) {
    return this.shrines.find((s) => s.id === id) ?? null;
  }

  /** Heroes standing at a shrine, and all who are up. */
  atShrine(id: string): { there: number; alive: number } {
    const s = this.shrine(id);
    const alive = this.w.slots.filter((x) => !x.actor.dead);
    const there = s ? alive.filter((x) => Math.hypot(x.actor.x - s.x, x.actor.y - s.y) <= SHRINE_R).length : 0;
    return { there, alive: alive.length };
  }

  /** Moves the given heroes (all when none are named) next to shrine `id`; the banner moves along. */
  travel(id: string, pids?: Set<string>): boolean {
    const s = this.shrine(id);
    if (!s) return false;
    const who = this.w.slots.filter((x) => !x.actor.dead && (!pids || pids.has(x.pid)));
    const spots = this.w.freeSpots(s.x, s.y + 1.2, who.length);
    who.forEach((x, i) => this.w.placeHero(x, spots[i]));
    if (!pids) this.w.checkpointPos = { ...spots[0] };
    return true;
  }

  /** Hero stands inside the village region. */
  inVillage(s: { actor: Actor }): boolean {
    const v = this.w.map.def.regions?.find((r) => r.name.de === VILLAGE);
    const h = s.actor;
    return !!v && h.x >= v.x0 && h.x < v.x1 && h.y >= v.y0 && h.y < v.y1;
  }

  /** One hero alone to the village shrine (shopping, smith, chest); the others stay where they are. */
  goHome(pid: string): boolean {
    const me = this.w.slots.find((x) => x.pid === pid);
    if (!me || me.actor.dead || !this.travel(VILLAGE_SHRINE, new Set([pid]))) return false;
    me.actor.invulnT = 1.5;
    return true;
  }

  /** A companion who is up and far from this hero, or null. */
  friendAway(pid: string) {
    const me = this.w.slots.find((x) => x.pid === pid);
    if (!me) return null;
    return this.w.slots.find((s) => s !== me && !s.actor.dead && Math.hypot(s.actor.x - me.actor.x, s.actor.y - me.actor.y) > AWAY_R) ?? null;
  }

  /** One hero alone next to a companion who is away (back from the village). */
  joinFriend(pid: string): boolean {
    const me = this.w.slots.find((x) => x.pid === pid);
    const friend = this.friendAway(pid);
    if (!me || me.actor.dead || !friend) return false;
    this.w.placeHero(me, this.w.freeSpots(friend.actor.x, friend.actor.y, 2)[1]);
    me.actor.invulnT = 1.5;
    return true;
  }

  /** Free spot a few steps inside the gate that leads to `from` (arriving from there). */
  /** A gate right in front of a cave (one step down on screen): the cave itself is the way in. */
  caveMouth(x: number, y: number): boolean {
    if (this.mouthsOf !== this.w.map) {
      this.mouthsOf = this.w.map;
      this.mouths = new Set();
      for (const o of this.w.objects) {
        if (o.ch === "&" && (this.w.map.def.landmarks?.[+o.key.slice(1)] ?? "").split("@")[0] === "cave") this.mouths.add(`${o.x + 1},${o.y + 1}`);
      }
    }
    return this.mouths.has(`${x},${y}`);
  }
  private mouths = new Set<string>();
  private mouthsOf: unknown = null;

  arrivalFrom(from: string): { x: number; y: number } | null {
    const gates = this.w.map.def.gates ?? [];
    const g = gates.find((x) => x.to === from);
    if (!g) return null;
    // The walkable cell nearest to two tiles away from the gate, away from the map edge.
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    const mouth = this.caveMouth(g.x, g.y);
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = g.x + dx;
        const y = g.y + dy;
        const r = Math.hypot(dx, dy);
        if (r < 2 || !this.w.walkable(x + 0.5, y + 0.5, 0.4)) continue;
        // Out of a cave: step out in front of it, not behind the rock.
        const score = Math.abs(r - 2.5) + (mouth && dx + dy < 1 ? 3 : 0);
        if (score < bd) {
          bd = score;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
    // Only a block away: start there so the gate does not fire at once.
    if (best) this.onGate = this.w.objects.find((o) => o.ch === "E" && o.x === g.x && o.y === g.y)?.key ?? null;
    return best;
  }
}
