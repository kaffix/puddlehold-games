// Enemy and summon behaviour. Every attack has a short wind-up with a ground marker, so a
// hit can always be dodged.

import type { Actor } from "./entities";
import { dirOf, type World } from "./world";
import { FOLLOWER_BY_ID } from "../game/follower";

const AGGRO = 9;
/** Enemies made to be mirror images of a boss (one hit bursts them). */
const ENEMY_IMAGES = new Set(["djinnling", "foximage"]);
const LEASH = 22;

/** How far ahead a chasing enemy checks its straight path for water, crates and corners. */
const LOOKAHEAD = 4;
/** Seconds an enemy pulled too far walks back home before it settles where it stands. */
const HOMING = 8;

type Homing = Actor & { homing?: number; homeFlow?: Int32Array };

/**
 * Walks towards a point. `field` is the flow field to follow around obstacles: the one towards
 * the heroes by default, another one (walking home), or null for moves away from the hero.
 */
function stepTowards(w: World, a: Actor, tx: number, ty: number, speed: number, dt: number, field: Int32Array | null = w.flow) {
  let dx = tx - a.x;
  let dy = ty - a.y;
  let d = Math.hypot(dx, dy);
  if (d < 0.05) return false;
  const viaFlow = () => {
    const s = field && w.flowStep(a, field);
    if (!s) return false;
    dx = s.x - a.x;
    dy = s.y - a.y;
    d = Math.hypot(dx, dy) || 1;
    return true;
  };
  // Around walls: follow the flow field when the straight line is blocked. A clear sight line
  // is not enough: water, crates, trees and wall corners stop the body but not the eye.
  let flowed = false;
  if (a.team === 1 && field) {
    const k = Math.min(1, LOOKAHEAD / d);
    const blocked = !w.lineOfSight(a.x, a.y, tx, ty) || !w.walkClear(a.x, a.y, a.x + dx * k, a.y + dy * k, w.bodyR(a));
    if (blocked) flowed = viaFlow();
  }
  const ox = a.x;
  const oy = a.y;
  let step = Math.min(d, speed * dt);
  w.moveActor(a, (dx / d) * step, (dy / d) * step);
  // Still stuck on something: try the flow field once more before giving up this frame.
  if (a.team === 1 && field && !flowed && Math.hypot(a.x - ox, a.y - oy) < step * 0.25 && viaFlow()) {
    step = Math.min(d, speed * dt);
    w.moveActor(a, (dx / d) * step, (dy / d) * step);
  }
  // Caught on a wall corner: slide towards the middle of its own tile to get free.
  if (a.team === 1 && field && Math.hypot(a.x - ox, a.y - oy) < step * 0.25) {
    const cx = Math.floor(a.x) + 0.5 - a.x;
    const cy = Math.floor(a.y) + 0.5 - a.y;
    const cd = Math.hypot(cx, cy);
    if (cd > 0.02) w.moveActor(a, (cx / cd) * Math.min(cd, step), (cy / cd) * Math.min(cd, step));
  }
  // Face the way it really moved (sliding along a wall) and don't walk on the spot when stuck.
  const mx = a.x - ox;
  const my = a.y - oy;
  const moved = Math.hypot(mx, my) > step * 0.25;
  a.dir = dirOf(moved ? mx : dx, moved ? my : dy, a.dir);
  if (a.anim !== "attack" && a.anim !== "cast") {
    a.anim = moved ? "walk" : "idle";
    if (!(a as Actor & { charging?: number }).charging) a.animRate = undefined;
  }
  return moved;
}

/**
 * An enemy pulled too far from home walks back along its own path, ignoring heroes. If it
 * can't get there in time it makes the spot where it stands its new home, so it never
 * freezes on the way.
 */
function walkHome(w: World, a: Homing, dt: number): boolean {
  if (!a.homing) return false;
  a.homing -= dt;
  const far = Math.hypot(a.homeX - a.x, a.homeY - a.y);
  a.homeFlow ??= w.flowTo(a.homeX, a.homeY);
  const moved = far > 1 && stepTowards(w, a, a.homeX, a.homeY, speedOf(a), dt, a.homeFlow);
  if (far <= 1.5 || a.homing <= 0 || !moved) {
    if (far > 1.5) {
      a.homeX = a.x;
      a.homeY = a.y;
    }
    a.homing = 0;
    a.homeFlow = undefined;
    if (a.anim === "walk") a.anim = "idle";
  }
  return true;
}

function speedOf(a: Actor) {
  return a.speed * (a.st.slowT > 0 ? 1 - a.st.slowV : 1) * (a.st.frogT > 0 ? 0.5 : 1);
}

export function updateEnemy(w: World, a: Actor, dt: number) {
  const def = a.def!;
  // Co-op: each enemy goes for the closest hero it can see.
  const h = w.nearestHero(a.x, a.y);
  a.animT += dt;
  if (a.anim === "hit" && a.animT > 0.25) a.anim = "idle";
  if ((a.anim === "attack" || a.anim === "cast") && a.animT * (a.animRate ?? 1) > 0.5 && a.windup <= 0) {
    a.anim = "idle";
    a.animRate = undefined;
  }
  a.cd -= dt * (a.champion === "swift" ? 1.4 : 1) * (a.haste ?? 1);
  if (a.champion) w.eliteUpdate(a, dt);
  // Shielded elites rebuild their bubble a while after it broke.
  if (a.champion === "shielded" && a.shield <= 0) {
    const sh = a as Actor & { shieldRegen?: number };
    sh.shieldRegen = (sh.shieldRegen ?? 6) - dt;
    if (sh.shieldRegen <= 0) {
      a.shield = a.maxHp * 0.3;
      sh.shieldRegen = 6;
    }
  }
  // Shout once on noticing a hero (a whole group waking at once is merged by the mixer).
  const v = a as Actor & { voiced?: boolean };
  if (a.aggro && !v.voiced) {
    v.voiced = true;
    if (def.voice && def.behavior !== "boss") w.events.sound(def.voice, a.x, a.y);
  }

  if (a.st.stunT > 0 || (a.downT ?? 0) > 0) {
    a.windup = 0;
    return;
  }
  const ch = a as Actor & { charging?: number };
  if (def.behavior !== "boss" && ch.charging && ch.charging > 0) {
    ch.charging -= dt;
    if (ch.charging <= 0) {
      a.anim = "idle";
      a.animRate = undefined;
    }
    for (const t of w.actors) {
      if (t.dead || t.team === a.team) continue;
      if (Math.hypot(t.x - a.x, t.y - a.y) < a.r + t.r + 0.2) {
        w.damage(t, a.dmg * 1.2, { from: a, knock: 1.5 });
        ch.charging = 0;
        a.vx = a.vy = 0;
      }
    }
    return;
  }

  const target = h ? pickTarget(a, h, w) : { x: a.homeX, y: a.homeY };
  const tx = a.target?.x ?? target.x;
  const ty = a.target?.y ?? target.y;
  a.target = undefined;
  const d = Math.hypot(tx - a.x, ty - a.y);

  if (!a.aggro && walkHome(w, a, dt)) return;
  if (!a.aggro) {
    if (h && Math.hypot(h.x - a.x, h.y - a.y) < AGGRO && w.lineOfSight(a.x, a.y, h.x, h.y)) {
      a.aggro = true;
      // Wake up the group around it.
      for (const b of w.actors) if (b.kind === "enemy" && !b.dead && Math.hypot(b.x - a.x, b.y - a.y) < 6) b.aggro = true;
    } else {
      if (a.anim === "walk") a.anim = "idle";
      return;
    }
  }
  if (!h) {
    // Lost the hero: drift home.
    if (Math.hypot(a.homeX - a.x, a.homeY - a.y) > 1) stepTowards(w, a, a.homeX, a.homeY, speedOf(a) * 0.6, dt, null);
    else a.anim = "idle";
    a.windup = 0;
    if (!w.nearestHero(a.x, a.y, false)) a.aggro = false;
    return;
  }
  if (Math.hypot(a.homeX - a.x, a.homeY - a.y) > LEASH && def.behavior !== "boss") {
    // Pulled too far: give up the chase and walk back (it used to stand frozen here).
    a.aggro = false;
    a.windup = 0;
    (a as Homing).homing = HOMING;
    return;
  }

  // Status: fear runs away, confusion wanders and hits allies, frogs only hop.
  if (a.st.fearT > 0) {
    stepTowards(w, a, a.x - (h.x - a.x), a.y - (h.y - a.y), speedOf(a), dt, null);
    a.windup = 0;
    return;
  }
  if (a.st.frogT > 0) {
    if (Math.random() < dt * 2) stepTowards(w, a, a.x + (Math.random() - 0.5) * 3, a.y + (Math.random() - 0.5) * 3, speedOf(a), 0.3, null);
    a.windup = 0;
    return;
  }
  if (a.st.confuseT > 0) {
    const ally = w.actors.find((b) => b !== a && b.kind === "enemy" && !b.dead && Math.hypot(b.x - a.x, b.y - a.y) < 6);
    if (ally) {
      if (Math.hypot(ally.x - a.x, ally.y - a.y) < def.range + ally.r && a.cd <= 0) {
        w.damage(ally, a.dmg, { from: a, el: "phys" });
        a.cd = def.cd;
        a.anim = "attack";
        a.animT = 0;
      } else stepTowards(w, a, ally.x, ally.y, speedOf(a), dt);
    }
    return;
  }

  if (a.windup > 0) {
    a.windup -= dt;
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    if (a.windup <= 0) resolveFor(w, a, tx, ty);
    return;
  }

  switch (def.behavior) {
    case "ranged":
    case "lobber":
      return rangedAi(w, a, tx, ty, d, dt);
    case "siege":
      return siegeAi(w, a, tx, ty, d);
    case "boss":
      return bossAi(w, a, tx, ty, d, dt);
    case "summoner":
    case "healer":
      return supportAi(w, a, tx, ty, d, dt);
    case "thief":
      return thiefAi(w, a, tx, ty, d, dt);
    default:
      return meleeAi(w, a, tx, ty, d, dt);
  }
}

function pickTarget(a: Actor, hero: Actor, w: World): { x: number; y: number } {
  // Summons and decoys draw aggro when closer than the hero.
  let best: { x: number; y: number } = hero;
  let bd = Math.hypot(hero.x - a.x, hero.y - a.y);
  for (const s of w.actors) {
    if (s.kind !== "summon" || s.dead || s.follow !== undefined) continue;
    const d = Math.hypot(s.x - a.x, s.y - a.y) * (s.phase === 1 ? 0.4 : 1);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function meleeAi(w: World, a: Actor, tx: number, ty: number, d: number, dt: number) {
  const def = a.def!;
  // Ninjas and foxes vanish and appear right behind their target.
  if (def.blink && d > 3 && d < 8 && a.cd <= 0 && Math.random() < dt * 1.2) {
    const back = Math.atan2(ty - a.y, tx - a.x);
    const x = tx + Math.cos(back) * 1.1;
    const y = ty + Math.sin(back) * 1.1;
    if (w.walkable(x, y, a.r)) {
      w.addFx(a.x, a.y, "fx_teleport", 0.4, 0.9);
      a.x = x;
      a.y = y;
      w.addFx(x, y, "fx_teleport", 0.4, 0.9);
      w.events.sound("dodge", x, y);
      a.windup = 0.4;
      a.windupKind = "hit";
      a.anim = "attack";
      a.animT = 0;
      a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
      return;
    }
  }
  // Samurai: now and then a guard stance; a melee blow into it is parried and answered.
  if (def.counter && d < 3.2 && a.cd <= 0 && (a.stanceT ?? 0) < w.time - 3 && Math.random() < dt * 0.8) {
    a.stanceT = w.time + 1.3;
    a.cd = 1.3;
    w.text(a.x, a.y, "Haltung!", "#ffd43a");
    w.telegraphs.push({ x: a.x, y: a.y, r: a.r + 0.6, t: 0, dur: 1.3, kind: "circle", color: "rgba(255,212,58,.3)" });
    a.anim = "idle";
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }
  if ((a.stanceT ?? 0) > w.time) {
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }
  if (def.behavior === "charger" && d > 3 && d < 8 && a.cd <= 0 && w.lineOfSight(a.x, a.y, tx, ty)) {
    a.windup = 0.6;
    a.windupKind = "charge";
    if (def.voice) w.events.sound(def.voice, a.x, a.y);
    const l = d || 1;
    w.telegraphs.push({ x: a.x, y: a.y, r: 0.6, t: 0, dur: 0.6, kind: "line", dx: (tx - a.x) / l, dy: (ty - a.y) / l, len: Math.min(9, d + 2) });
    a.anim = "attack";
    a.animT = 0;
    return;
  }
  // Foot soldiers lunge in from a few steps away instead of always walking up first.
  if (def.behavior === "melee" && d > 2.2 && d < 4.2 && a.cd <= 0 && Math.random() < dt * 1.5 && w.lineOfSight(a.x, a.y, tx, ty)) {
    a.windup = 0.45;
    a.windupKind = "lunge";
    const l = d || 1;
    w.telegraphs.push({ x: a.x, y: a.y, r: 0.45, t: 0, dur: 0.45, kind: "line", dx: (tx - a.x) / l, dy: (ty - a.y) / l, len: d + 0.6 });
    a.anim = "attack";
    a.animT = 0;
    return;
  }
  if (d <= def.range + 0.4) {
    if (a.cd <= 0) {
      a.windup = def.behavior === "brute" ? 0.75 : 0.35;
      a.windupKind = def.behavior === "brute" ? "slam" : "hit";
      if (def.behavior === "brute") {
        w.telegraphs.push({ x: tx, y: ty, r: 2.2, t: 0, dur: 0.75, kind: "circle" });
        w.events.sound("boss_windup", a.x, a.y);
      }
      a.anim = "attack";
      a.animT = 0;
    } else if (a.anim === "walk") a.anim = "idle";
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }
  // Spear wall: walk to the own place in the line; the line steps forward together.
  if (a.formed && a.formX !== undefined && a.formY !== undefined && d < 10) {
    const fd = Math.hypot(a.formX - a.x, a.formY - a.y);
    if (fd > 0.2) stepTowards(w, a, a.formX, a.formY, speedOf(a) * 0.75, dt);
    else if (a.anim === "walk") a.anim = "idle";
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }
  // Close in from the side: each enemy keeps its own angle around the hero, so a group
  // spreads out and surrounds instead of queueing up in a line.
  if (d < 5.5 && def.behavior !== "brute") {
    const off = (((a.id * 0.618034) % 1) - 0.5) * 2.2;
    const ang = Math.atan2(a.y - ty, a.x - tx) + off * 0.45;
    const r = def.range * 0.8;
    stepTowards(w, a, tx + Math.cos(ang) * r, ty + Math.sin(ang) * r, speedOf(a), dt);
    return;
  }
  stepTowards(w, a, tx, ty, speedOf(a), dt);
}

function rangedAi(w: World, a: Actor, tx: number, ty: number, d: number, dt: number) {
  const def = a.def!;
  const sees = w.lineOfSight(a.x, a.y, tx, ty);
  if (d < 3.5 && sees) {
    // Too close: back off.
    stepTowards(w, a, a.x - (tx - a.x), a.y - (ty - a.y), speedOf(a) * 0.9, dt, null);
    return;
  }
  if (d <= def.range && sees) {
    if (a.cd <= 0) {
      a.windup = def.behavior === "lobber" ? 0.6 : 0.45;
      a.windupKind = "shoot";
      a.target = undefined;
      w.extra?.volley(a);
      if (def.behavior === "lobber") w.telegraphs.push({ x: tx, y: ty, r: 1.4, t: 0, dur: 0.6 + Math.min(1.2, d / (def.projSpeed ?? 9)), kind: "circle" });
      a.anim = "attack";
      a.animT = 0;
      (a as Actor & { aimX?: number; aimY?: number }).aimX = tx;
      (a as Actor & { aimX?: number; aimY?: number }).aimY = ty;
    } else if (a.anim === "walk") a.anim = "idle";
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }
  stepTowards(w, a, tx, ty, speedOf(a), dt);
}

/** Snake charmers call snakes, dervishes and mountain monks heal; both keep away from heroes. */
function supportAi(w: World, a: Actor, tx: number, ty: number, d: number, dt: number) {
  const def = a.def!;
  if (d < 4 && w.lineOfSight(a.x, a.y, tx, ty)) {
    stepTowards(w, a, a.x - (tx - a.x), a.y - (ty - a.y), speedOf(a) * 0.9, dt, null);
    return;
  }
  if (a.cd <= 0) {
    if (def.behavior === "healer") {
      const hurt = w.actors.find((b) => b.kind === "enemy" && !b.dead && b !== a && b.hp < b.maxHp * 0.8 && Math.hypot(b.x - a.x, b.y - a.y) < 7);
      if (hurt) {
        a.windup = 0.7;
        a.windupKind = "heal";
        a.target = undefined;
        (a as Actor & { aimX?: number; aimY?: number }).aimX = hurt.x;
        (a as Actor & { aimX?: number; aimY?: number }).aimY = hurt.y;
        w.telegraphs.push({ x: hurt.x, y: hurt.y, r: 3, t: 0, dur: 0.7, kind: "circle", color: "rgba(120,255,140,.3)" });
        a.anim = "cast";
        a.animT = 0;
        return;
      }
    } else if (w.actors.filter((b) => b.kind === "enemy" && !b.dead && b.def?.id === def.summon).length < 4 && d < 10) {
      a.windup = 0.8;
      a.windupKind = "summon_small";
      a.anim = "cast";
      a.animT = 0;
      w.events.sound("cast", a.x, a.y);
      return;
    }
  }
  if (d > 7) stepTowards(w, a, tx, ty, speedOf(a), dt);
  else {
    if (a.anim === "walk") a.anim = "idle";
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
  }
}

/** Pickpockets run off with their loot; catch them before they vanish. */
function thiefAi(w: World, a: Actor, tx: number, ty: number, d: number, dt: number) {
  if (d < 9) {
    const ang = Math.atan2(a.y - ty, a.x - tx) + Math.sin(w.time * 1.7 + a.id) * 0.9;
    if (!stepTowards(w, a, a.x + Math.cos(ang) * 3, a.y + Math.sin(ang) * 3, speedOf(a), dt, null)) {
      // Cornered: dash sideways.
      stepTowards(w, a, a.x + Math.cos(ang + 1.6) * 3, a.y + Math.sin(ang + 1.6) * 3, speedOf(a), dt, null);
    }
    if (Math.random() < dt * 0.4) w.text(a.x, a.y, "Hihi!", "#ffd43a");
  } else if (a.anim === "walk") a.anim = "idle";
}

function siegeAi(w: World, a: Actor, tx: number, ty: number, d: number) {
  const def = a.def!;
  if (d <= def.range && a.cd <= 0) {
    a.windup = 1.0;
    a.windupKind = "shoot";
    w.telegraphs.push({ x: tx, y: ty, r: 1.8, t: 0, dur: 1.0 + d / (def.projSpeed ?? 8), kind: "circle" });
    (a as Actor & { aimX?: number; aimY?: number }).aimX = tx;
    (a as Actor & { aimX?: number; aimY?: number }).aimY = ty;
    a.anim = "attack";
    a.animT = 0;
  }
}

function resolveAttack(w: World, a: Actor, tx: number, ty: number) {
  const def = a.def!;
  a.cd = def.cd * (0.85 + Math.random() * 0.3);
  const kind = a.windupKind;
  a.windupKind = undefined;
  const aim = a as Actor & { aimX?: number; aimY?: number };
  if (kind === "shoot") {
    const ax = aim.aimX ?? tx;
    const ay = aim.aimY ?? ty;
    const dx = ax - a.x;
    const dy = ay - a.y;
    const l = Math.hypot(dx, dy) || 1;
    if (def.behavior === "lobber" || def.behavior === "siege") {
      const dur = Math.max(0.4, l / (def.projSpeed ?? 9));
      w.projectiles.push({
        x: a.x, y: a.y, vx: 0, vy: 0, team: 1, dmg: a.dmg, pierce: 0, hit: new Set(), life: dur + 0.2, r: 0.3,
        sprite: `proj_${def.proj}`, el: def.behavior === "lobber" ? "poison" : "phys", explode: def.behavior === "siege" ? 1.8 : 1.4,
        slow: def.behavior === "lobber" ? 0.4 : undefined, slowDur: 2, knock: def.behavior === "siege" ? 1.2 : 0,
        lob: { t: 0, dur, tx: ax, ty: ay, sx: a.x, sy: a.y }, source: a.id,
      });
    } else {
      const sp = def.projSpeed ?? 14;
      w.projectiles.push({
        x: a.x + (dx / l) * 0.5, y: a.y + (dy / l) * 0.5, vx: (dx / l) * sp, vy: (dy / l) * sp, team: 1, dmg: a.dmg,
        pierce: 0, hit: new Set(), life: (def.range + 3) / sp, r: 0.25, sprite: `proj_${def.proj ?? "arrow"}`, el: "phys", isArrow: true, source: a.id,
      });
    }
    w.events.sound(def.behavior === "siege" ? "catapult" : def.behavior === "lobber" ? "throw" : "bow", a.x, a.y);
    return;
  }
  if (kind === "charge" || kind === "lunge") {
    const dx = tx - a.x;
    const dy = ty - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const sp = kind === "lunge" ? 12 : 16;
    a.vx = (dx / l) * sp;
    a.vy = (dy / l) * sp;
    (a as Actor & { charging?: number }).charging = kind === "lunge" ? 0.3 : 0.5;
    // Run instead of sliding on the last frame of the attack.
    a.dir = dirOf(dx, dy, a.dir);
    a.anim = "walk";
    a.animT = 0;
    a.animRate = 2;
    w.events.sound("charge", a.x, a.y);
    return;
  }
  if (kind === "heal") {
    const ax = aim.aimX ?? a.x;
    const ay = aim.aimY ?? a.y;
    for (const b of w.actors) {
      if (b.kind !== "enemy" || b.dead || Math.hypot(b.x - ax, b.y - ay) > 3) continue;
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.3);
      w.text(b.x, b.y, `+${Math.round(b.maxHp * 0.3)}`, "#7dff7a");
    }
    w.addFx(ax, ay, "fx_herbHeal", 0.7, 1.6);
    w.events.sound("potion", a.x, a.y);
    a.cd = def.cd;
    return;
  }
  if (kind === "summon_small") {
    for (let i = 0; i < 2; i++) {
      const ang = Math.random() * Math.PI * 2;
      const x = a.x + Math.cos(ang) * 1.5;
      const y = a.y + Math.sin(ang) * 1.5;
      if (!w.walkable(x, y, 0.3)) continue;
      const m = w.spawnEnemy(def.summon ?? "rat", x, y);
      if (m) {
        m.aggro = true;
        w.addFx(x, y, "fx_teleport", 0.4, 0.8);
      }
    }
    w.events.sound("summon", a.x, a.y);
    return;
  }
  if (kind === "slam") {
    w.areaDamage(tx, ty, 2.2, a.dmg * 1.3, 1, "phys", { stun: 0.4, knock: 1.2, from: a });
    w.addFx(tx, ty, "fx_slam", 0.45, 1.4, true);
    w.addShake(5);
    w.events.sound("slam", a.x, a.y);
    return;
  }
  // Plain melee hit: anything of the other team still in reach. A miss only whooshes.
  let hit = false;
  for (const t of w.actors) {
    if (t.dead || t.team === a.team) continue;
    if (Math.hypot(t.x - a.x, t.y - a.y) <= def.range + t.r + 0.3) {
      w.damage(t, a.dmg, { from: a, el: "phys", knock: 0.4, melee: true });
      w.addFx(t.x, t.y, "fx_hit", 0.25, 0.7);
      hit = true;
      break;
    }
  }
  w.events.sound(hit ? "enemy_hit" : def.behavior === "critter" ? "bite" : "swing", a.x, a.y);
}

// ---------- bosses ----------

type BossState = Actor & {
  charging?: number;
  cvx?: number;
  cvy?: number;
  spinning?: number;
  spinTick?: number;
  lockT?: number; // stands still while a volley or summon plays out
  kiting?: boolean;
  stepT?: number;
  taunted?: boolean;
  halfTaunt?: boolean;
  summonTaunt?: boolean;
  flyT?: number; // in the air, lands with a slam
  burrowT?: number; // under the ground, erupts under the target
  upX?: number;
  upY?: number;
};

/** Starts a boss wind-up: the attack animation is stretched so the blow lands when the wind-up ends. */
function bossWindup(a: Actor, dur: number, kind: string, anim: "attack" | "cast" = "attack") {
  a.windup = dur;
  a.windupKind = kind;
  a.anim = anim;
  a.animT = 0;
  a.animRate = Math.min(1, 0.4 / dur);
}

/** Heavy footsteps while a boss walks, so it can be heard coming. */
function bossSteps(w: World, a: BossState, dt: number, every = 0.42) {
  if (a.anim !== "walk") {
    a.stepT = 0;
    return;
  }
  a.stepT = (a.stepT ?? 0) - dt;
  if (a.stepT <= 0) {
    a.stepT = every;
    w.events.sound(a.def?.boss?.sounds?.step ?? "boss_step", a.x, a.y);
  }
}

function bossAi(w: World, a: Actor, tx: number, ty: number, d: number, dt: number) {
  const def = a.def!;
  const boss = def.boss!;
  const b = a as BossState;
  if (!b.taunted) {
    b.taunted = true;
    w.events.sound(def.voice ?? "boss_roar", a.x, a.y);
    if (boss.taunts?.aggro) w.events.message(boss.taunts.aggro, "boss");
  }
  if (!b.halfTaunt && a.hp < a.maxHp * 0.5) {
    b.halfTaunt = true;
    if (boss.taunts?.half) {
      w.events.sound(boss.sounds?.roar ?? "boss_roar", a.x, a.y);
      w.events.message(boss.taunts.half, "boss");
    }
  }
  if (b.charging && b.charging > 0) {
    b.charging -= dt;
    const ox = a.x;
    const oy = a.y;
    w.moveActor(a, (b.cvx ?? 0) * dt, (b.cvy ?? 0) * dt);
    // Ran into a wall: stop instead of running on the spot.
    if (Math.hypot(a.x - ox, a.y - oy) < Math.hypot(b.cvx ?? 0, b.cvy ?? 0) * dt * 0.3) {
      b.charging = 0;
      w.addShake(3);
      w.events.sound("thud", a.x, a.y);
    }
    for (const t of w.actors) {
      if (t.dead || t.team === a.team) continue;
      if (Math.hypot(t.x - a.x, t.y - a.y) < a.r + t.r + 0.2) {
        w.damage(t, a.dmg * 1.3, { from: a, knock: 2, stun: 0.3 });
        b.charging = 0;
      }
    }
    bossSteps(w, b, dt, 0.18);
    if (b.charging <= 0) {
      b.cvx = b.cvy = 0;
      a.anim = "idle";
      a.animRate = undefined;
    }
    return;
  }
  // Phases: the Black Knight sheds armour, the new bosses change their moves.
  if (boss.phases) {
    const f = a.hp / a.maxHp;
    const phase = boss.phases === 2 ? (f < 0.5 ? 1 : 0) : f < 0.33 ? 2 : f < 0.66 ? 1 : 0;
    if (phase > a.phase) {
      a.phase = phase;
      a.moveIdx = 0;
      a.speed *= 1.15;
      w.addFx(a.x, a.y, "fx_crownSmash", 0.7, 2);
      const line = boss.phaseLines?.[phase - 1] ?? (phase === 1 ? "Der Usurpator wirft die Arme ab!" : "Der Usurpator wird rasend!");
      w.events.message(line, "warn");
      w.events.sound(boss.sounds?.roar ?? "boss_roar", a.x, a.y);
      a.st.stunT = 1;
    }
  }
  if (b.flyT !== undefined && b.flyT > 0) {
    // Airborne: drifts over the target, out of reach, then comes down hard.
    b.flyT -= dt;
    a.hidden = true;
    a.alpha = 0.45;
    stepTowards(w, a, tx, ty, speedOf(a) * 2.2, dt);
    a.anim = "walk";
    if (b.flyT <= 0) {
      a.hidden = false;
      a.alpha = undefined;
      bossWindup(a, 0.6, "slam_big");
      w.telegraphs.push({ x: a.x, y: a.y, r: 3.4, t: 0, dur: 0.6, kind: "circle" });
      w.events.sound("boss_windup", a.x, a.y);
    }
    return;
  }
  if (b.burrowT !== undefined && b.burrowT > 0) {
    // Under the sand or the water: the ground bulges where it will come up.
    b.burrowT -= dt;
    a.hidden = true;
    a.alpha = 0;
    a.anim = "idle";
    if (b.burrowT <= 0) {
      a.x = b.upX ?? a.x;
      a.y = b.upY ?? a.y;
      a.hidden = false;
      a.alpha = undefined;
      w.areaDamage(a.x, a.y, 2.4, a.dmg * 1.4, 1, "phys", { knock: 1.8, stun: 0.5, from: a });
      w.addFx(a.x, a.y, "fx_slam", 0.5, 2.2, true);
      w.addShake(6);
      w.events.sound("slam", a.x, a.y);
      a.anim = "attack";
      a.animT = 0;
    }
    return;
  }
  if ((a.stanceT ?? 0) > w.time) {
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    a.anim = "idle";
    return;
  }
  if (b.spinning && b.spinning > 0) {
    b.spinning -= dt;
    b.spinTick = (b.spinTick ?? 0) - dt;
    stepTowards(w, a, tx, ty, speedOf(a) * 0.8, dt);
    if (b.spinTick <= 0) {
      b.spinTick = 0.4;
      w.areaDamage(a.x, a.y, 2.6, a.dmg * 0.5, 1, "phys", { from: a, knock: 0.6 });
      w.addFx(a.x, a.y, "fx_clearCutting", 0.35, 1.6, true);
      w.events.sound("swing_heavy", a.x, a.y);
    }
    a.anim = "attack";
    if (b.spinning <= 0) {
      a.anim = "idle";
      a.animRate = undefined;
    }
    return;
  }
  if (b.lockT && b.lockT > 0) {
    b.lockT -= dt;
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    return;
  }

  if (a.cd <= 0 && d < 14) {
    const cycle = (a.phase > 0 && boss.phaseMoves?.[a.phase - 1]) || boss.moves;
    const move = cycle[a.moveIdx % cycle.length];
    a.moveIdx++;
    a.cd = def.cd * 1.6 * (a.phase === 2 ? 0.7 : 1);
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    switch (move) {
      case "slam":
        bossWindup(a, 0.9, "slam_big");
        w.telegraphs.push({ x: a.x, y: a.y, r: 3.4, t: 0, dur: 0.9, kind: "circle" });
        w.events.sound("boss_windup", a.x, a.y);
        return;
      case "charge": {
        const l = d || 1;
        bossWindup(a, 0.7, "charge");
        w.telegraphs.push({ x: a.x, y: a.y, r: a.r, t: 0, dur: 0.7, kind: "line", dx: (tx - a.x) / l, dy: (ty - a.y) / l, len: Math.min(12, d + 3) });
        w.events.sound("boss_windup", a.x, a.y);
        return;
      }
      case "volley":
        bossWindup(a, 0.5, "volley");
        return;
      case "summon":
        bossWindup(a, 0.8, "summon", "cast");
        w.addFx(a.x, a.y, "fx_roar", 0.8, 1.6);
        w.events.sound("boss_roar", a.x, a.y);
        if (boss.taunts?.summon && !b.summonTaunt) {
          b.summonTaunt = true;
          w.events.message(boss.taunts.summon, "boss");
        }
        return;
      case "spin":
        b.spinning = 2.6;
        b.spinTick = 0;
        a.anim = "attack";
        a.animT = 0;
        w.events.sound("spin", a.x, a.y);
        return;
      case "rain":
        bossWindup(a, 0.4, "rain", "cast");
        w.events.sound("cast", a.x, a.y);
        return;
      case "nova":
        bossWindup(a, 1.3, "nova", "cast");
        w.telegraphs.push({ x: a.x, y: a.y, r: 5.5, t: 0, dur: 1.3, kind: "circle", color: "rgba(160,60,255,.35)" });
        w.events.sound("boss_windup", a.x, a.y);
        return;
      case "teleport": {
        // Vanishes and reappears beside the target, then strikes at once.
        for (let i = 0; i < 12; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 2.2 + Math.random() * 1.5;
          const x = tx + Math.cos(ang) * r;
          const y = ty + Math.sin(ang) * r;
          if (!w.walkable(x, y, a.r)) continue;
          w.addFx(a.x, a.y, "fx_teleport", 0.5, 1.6);
          a.x = x;
          a.y = y;
          w.addFx(x, y, "fx_teleport", 0.5, 1.6);
          break;
        }
        a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
        bossWindup(a, 0.7, "slam_big");
        w.telegraphs.push({ x: a.x, y: a.y, r: 3.4, t: 0, dur: 0.7, kind: "circle" });
        w.events.sound("summon", a.x, a.y);
        return;
      }
      case "clones": {
        // Mirror images that look like the boss and burst at a touch; the boss hides among them.
        const n = 3;
        const spots: { x: number; y: number }[] = [{ x: a.x, y: a.y }];
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + Math.random();
          const x = a.x + Math.cos(ang) * 3;
          const y = a.y + Math.sin(ang) * 3;
          if (!w.walkable(x, y, 0.5)) continue;
          const c = w.spawnEnemy(boss.summon && ENEMY_IMAGES.has(boss.summon) ? boss.summon : "djinnling", x, y);
          if (!c) continue;
          c.sprite = a.sprite;
          c.tint = a.tint;
          c.scale = a.scale;
          c.aggro = true;
          c.life = 14;
          spots.push({ x, y });
          w.addFx(x, y, "fx_teleport", 0.5, 1.4);
        }
        const swap = spots[Math.floor(Math.random() * spots.length)];
        a.x = swap.x;
        a.y = swap.y;
        w.events.sound("summon", a.x, a.y);
        if (boss.taunts?.summon && !b.summonTaunt) {
          b.summonTaunt = true;
          w.events.message(boss.taunts.summon, "boss");
        }
        b.lockT = 0.5;
        a.anim = "cast";
        a.animT = 0;
        return;
      }
      case "fly":
        b.flyT = 2.2;
        w.addFx(a.x, a.y, "fx_bannerCharge", 0.5, 2, true);
        w.events.sound("spin", a.x, a.y);
        return;
      case "burrow": {
        b.burrowT = 1.6;
        b.upX = tx;
        b.upY = ty;
        w.addFx(a.x, a.y, "fx_creakClatter", 0.6, 2, true);
        w.telegraphs.push({ x: tx, y: ty, r: 2.4, t: 0, dur: 1.6, kind: "circle" });
        w.events.sound("rubble", a.x, a.y);
        return;
      }
      case "counter":
        a.stanceT = w.time + 1.8;
        w.text(a.x, a.y, "Konter-Haltung!", "#ffd43a", true);
        w.telegraphs.push({ x: a.x, y: a.y, r: a.r + 0.8, t: 0, dur: 1.8, kind: "circle", color: "rgba(255,212,58,.3)" });
        w.events.sound("block", a.x, a.y);
        return;
    }
  }
  if (a.windup > 0) return;
  const face = () => {
    a.dir = dirOf(tx - a.x, ty - a.y, a.dir);
    if (a.anim === "walk") a.anim = "idle";
    b.stepT = 0;
  };
  if (def.range < 4) {
    if (d <= def.range + 0.3) {
      if (a.cd <= def.cd * 0.8) bossWindup(a, 0.4, "hit");
      face();
      return;
    }
  } else {
    // Ranged bosses keep their distance: back off when the hero gets close, hold position in
    // range, close in when out of range. The gap between the thresholds stops it from
    // twitching back and forth on one line.
    const near = def.range * 0.45;
    const far = def.range * 0.9;
    if (d < near || (b.kiting && d < near + 1.2)) {
      b.kiting = stepTowards(w, a, a.x - (tx - a.x), a.y - (ty - a.y), speedOf(a) * 0.7, dt, null);
      if (!b.kiting) face();
      bossSteps(w, b, dt);
      return;
    }
    b.kiting = false;
    if (d <= far && w.lineOfSight(a.x, a.y, tx, ty)) {
      face();
      return;
    }
  }
  stepTowards(w, a, tx, ty, speedOf(a), dt);
  bossSteps(w, b, dt);
}

/** Boss-specific attack resolution (called through updateEnemy's wind-up). */
const baseResolve = resolveAttack;
function resolveBoss(w: World, a: Actor, tx: number, ty: number) {
  const def = a.def!;
  const kind = a.windupKind;
  switch (kind) {
    case "slam_big":
      a.windupKind = undefined;
      w.areaDamage(a.x, a.y, 3.4, a.dmg * 1.6, 1, "phys", { stun: 0.6, knock: 2, from: a });
      w.addFx(a.x, a.y, "fx_slam", 0.5, 2.6, true);
      w.addShake(8);
      w.events.sound("slam", a.x, a.y);
      return;
    case "charge": {
      a.windupKind = undefined;
      const dx = tx - a.x;
      const dy = ty - a.y;
      const l = Math.hypot(dx, dy) || 1;
      // Own velocity: a.vx/vy is knockback, which tickStatus also moves and slows down.
      const b = a as BossState;
      b.cvx = (dx / l) * 15;
      b.cvy = (dy / l) * 15;
      b.charging = Math.min(0.8, (l + 3) / 15);
      a.dir = dirOf(dx, dy, a.dir);
      a.anim = "walk";
      a.animT = 0;
      a.animRate = 2;
      w.events.sound("charge", a.x, a.y);
      return;
    }
    case "volley": {
      a.windupKind = undefined;
      const base = Math.atan2(ty - a.y, tx - a.x);
      for (let wave = 0; wave < 3; wave++) {
        w.later(wave * 0.35, () => {
          if (a.dead || w.finished) return;
          for (let i = -3; i <= 3; i++) {
            const ang = base + i * 0.17 + (wave % 2 ? 0.085 : 0);
            const sp = def.projSpeed ?? 12;
            w.projectiles.push({ x: a.x, y: a.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, team: 1, dmg: a.dmg * 0.7, pierce: 0, hit: new Set(), life: 1.6, r: 0.3, sprite: `proj_${def.proj ?? "coin"}`, el: "phys", source: a.id });
          }
          w.events.sound(def.proj === "coin" ? "coins_throw" : def.proj === "scroll" ? "throw" : "bow", a.x, a.y);
        });
      }
      a.anim = "cast";
      a.animT = 0;
      a.animRate = 0.6;
      (a as BossState).lockT = 0.8;
      return;
    }
    case "summon": {
      a.windupKind = undefined;
      const minions = w.actors.filter((b) => b.kind === "enemy" && !b.dead && b !== a).length;
      const n = Math.max(0, Math.min(def.boss?.summonMax ?? 4, 8 - minions));
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        const x = a.x + Math.cos(ang) * 2.2;
        const y = a.y + Math.sin(ang) * 2.2;
        if (!w.walkable(x, y, 0.4)) continue;
        const m = w.spawnEnemy(def.boss?.summon ?? "peasant", x, y);
        if (m) {
          m.aggro = true;
          w.addFx(x, y, "fx_teleport", 0.5, 1);
        }
      }
      if (n > 0) w.events.sound("summon", a.x, a.y);
      (a as BossState).lockT = 0.35;
      return;
    }
    case "rain":
      a.windupKind = undefined;
      for (let i = 0; i < 5; i++) {
        const x = tx + (Math.random() - 0.5) * 6;
        const y = ty + (Math.random() - 0.5) * 6;
        w.telegraphs.push({ x, y, r: 1.5, t: 0, dur: 1.0, kind: "circle" });
        w.zones.push({ x, y, r: 1.5, t: 0, dur: 0.1, team: 1, dmg: a.dmg * 1.1, every: 0.1, tick: 0, el: "fire", delay: 1.0, hits: 0, maxHits: 1, fx: "fx_meteorHit" });
      }
      return;
    case "nova":
      a.windupKind = undefined;
      w.areaDamage(a.x, a.y, 5.5, a.dmg * 1.2, 1, "arcane", { knock: 1.5, from: a });
      w.addFx(a.x, a.y, "fx_endOfDays", 0.6, 3);
      w.addShake(6);
      w.events.sound("nova", a.x, a.y);
      return;
  }
  baseResolve(w, a, tx, ty);
}

// Bosses route their wind-ups through resolveBoss.
export function resolveFor(w: World, a: Actor, tx: number, ty: number) {
  if (a.def?.behavior === "boss") resolveBoss(w, a, tx, ty);
  else resolveAttack(w, a, tx, ty);
}

// ---------- summons ----------

export function updateSummon(w: World, a: Actor, dt: number) {
  if (a.escort || a.follow !== undefined) return; // walks in mechanics.ts
  a.animT += dt;
  a.cd -= dt;
  if (a.st.stunT > 0) return;
  if (a.phase === 1 && a.dmg <= 0) {
    // Decoy: stands still and draws aggro.
    a.anim = "idle";
    return;
  }
  const e = w.nearestEnemy(a.x, a.y, 9, 0);
  if (!e) {
    // Follow the hero that called it.
    const o = w.slots.find((s) => s.actor.id === a.owner)?.actor ?? w.hero;
    const d = Math.hypot(o.x - a.x, o.y - a.y);
    if (d > 2.5) stepTowards(w, a, o.x, o.y, a.speed, dt);
    else a.anim = "idle";
    if (d > 14) {
      a.x = o.x;
      a.y = o.y;
    }
    return;
  }
  const d = Math.hypot(e.x - a.x, e.y - a.y);
  const range = a.ranged ? 6 : 1.2 + e.r;
  if (d > range) {
    stepTowards(w, a, e.x, e.y, a.speed, dt);
    return;
  }
  a.dir = dirOf(e.x - a.x, e.y - a.y, a.dir);
  if (a.cd > 0) return;
  a.cd = a.ranged ? 1.2 : 0.9;
  a.anim = "attack";
  a.animT = 0;
  if (a.ranged) {
    const dx = e.x - a.x;
    const dy = e.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    w.projectiles.push({ x: a.x, y: a.y, vx: (dx / l) * 16, vy: (dy / l) * 16, team: 0, dmg: a.dmg, pierce: 0, hit: new Set(), life: 0.8, r: 0.25, sprite: "proj_orb", el: "arcane", source: a.id });
  } else {
    w.damage(e, a.dmg, { from: a, el: "phys", knock: 0.3 });
    w.addFx(e.x, e.y, "fx_hit", 0.25, 0.6);
  }
}

/**
 * A hero's retainer: keeps near its hero, goes for the closest enemy around them, an archer
 * keeps a few steps away. Shots fly like the enemies' arrows (proper sprites, no magic orbs).
 */
export function updateRetainer(w: World, a: Actor, dt: number) {
  a.animT += dt;
  a.cd -= dt;
  if (a.anim === "attack" && a.animT > 0.5) a.anim = "idle";
  if (a.st.stunT > 0) return;
  const slot = w.slots.find((s) => s.actor.id === a.owner);
  const o = slot?.actor ?? w.hero;
  const od = Math.hypot(o.x - a.x, o.y - a.y);
  const order = w.extra.orderOf(a);
  if (od > 16 && order?.mode !== "hold") {
    a.x = o.x;
    a.y = o.y;
    return;
  }
  // A healer patches its hero up first (story companions, follower.ts `heals`).
  const def = FOLLOWER_BY_ID[slot?.profile.follower?.id ?? ""];
  if (def?.heals && !o.dead && o.hp < o.maxHp * 0.6 && a.cd <= 0 && od < 8) {
    a.cd = 4;
    a.anim = "attack";
    a.animT = 0;
    a.dir = dirOf(o.x - a.x, o.y - a.y, a.dir);
    w.heal(o, def.heals * (1 + ((slot?.profile.level ?? 1) - 1) * 0.08) * (1 + w.difficulty * 0.3));
    w.addFx(o.x, o.y, "fx_herbHeal", 0.8, 1);
    w.events.sound("heal", o.x, o.y);
    return;
  }
  // Story companions follow a stance: careful ones stay close and back off when hurt.
  const tactic = slot?.profile.story?.companion?.id === def?.id ? slot?.profile.story?.companion?.tactic ?? "balanced" : "balanced";
  const reach = tactic === "careful" ? 5 : tactic === "wild" ? 12 : 8;
  if (order?.mode === "hold") {
    const e = w.nearestEnemy(a.x, a.y, a.ranged ? 7 : 3, 0);
    const hd = Math.hypot(order.x - a.x, order.y - a.y);
    if (!e) {
      if (hd > 0.6) stepTowards(w, a, order.x, order.y, a.speed, dt);
      else if (a.anim === "walk") a.anim = "idle";
      return;
    }
    return strikeAt(w, a, e, dt);
  }
  if (order?.mode === "attack" && order.target && !order.target.dead) return strikeAt(w, a, order.target, dt);
  if (tactic === "careful" && a.hp < a.maxHp * 0.35) {
    if (od > 1.6) stepTowards(w, a, o.x - 0.6, o.y - 0.6, a.speed * 1.2, dt);
    else if (a.anim === "walk") a.anim = "idle";
    return;
  }
  // Too far from the hero: come back first.
  const e = od < reach + 1 ? w.nearestEnemy(o.x, o.y, reach, 0) : null;
  if (!e) {
    if (od > 2.5) stepTowards(w, a, o.x - 0.8, o.y - 0.8, a.speed * 1.1, dt);
    else if (a.anim === "walk") a.anim = "idle";
    return;
  }
  strikeAt(w, a, e, dt);
}

/** A retainer closes in on (or keeps its distance to) an enemy and strikes or shoots. */
function strikeAt(w: World, a: Actor, e: Actor, dt: number) {
  const d = Math.hypot(e.x - a.x, e.y - a.y);
  if (a.ranged) {
    if (d < 3) {
      stepTowards(w, a, a.x - (e.x - a.x), a.y - (e.y - a.y), a.speed * 0.9, dt, null);
      return;
    }
    if (d > 7 || !w.lineOfSight(a.x, a.y, e.x, e.y)) {
      stepTowards(w, a, e.x, e.y, a.speed, dt);
      return;
    }
  } else if (d > 1.3 + e.r) {
    stepTowards(w, a, e.x, e.y, a.speed, dt);
    return;
  }
  a.dir = dirOf(e.x - a.x, e.y - a.y, a.dir);
  if (a.cd > 0) {
    if (a.anim === "walk") a.anim = "idle";
    return;
  }
  a.cd = a.ranged ? 1.3 : 1.0;
  a.anim = "attack";
  a.animT = 0;
  if (a.ranged) {
    const dx = e.x - a.x;
    const dy = e.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const knife = a.sprite === "knifer";
    w.projectiles.push({
      x: a.x + (dx / l) * 0.5, y: a.y + (dy / l) * 0.5, vx: (dx / l) * 18, vy: (dy / l) * 18, team: 0, dmg: a.dmg, pierce: 0,
      hit: new Set(), life: 0.6, r: 0.25, sprite: knife ? "proj_taxArrow" : "proj_arrow", el: "phys", isArrow: true, source: a.id,
    });
    w.events.sound("bow", a.x, a.y);
  } else {
    w.damage(e, a.dmg, { from: a, el: "phys", knock: 0.3, melee: true });
    w.addFx(e.x, e.y, "fx_hit", 0.25, 0.6);
    w.events.sound("hit_blade", e.x, e.y);
  }
}
