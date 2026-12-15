// Executes a spell archetype. Values come from the spell data scaled by rank and by the
// hero's average item power, so spells keep up with gear.

import { bowSkill, scaled, synergyMul, type SpellDef, type Element } from "../game/content/spells";
import { spellGearMul } from "../game/stats";
import { angleDiff, arrowTint, elFx, type World } from "./world";
import type { Projectile, Zone } from "./entities";

/** Trail colour of a skill arrow by element; plain skill arrows glow in the bow's colour or gold. */
const SKILL_TINT: Partial<Record<Element, string>> = { fire: "#ff7a1e", ice: "#78c8ff", lightning: "#fff05a", poison: "#7dd93a" };

/**
 * A skill arrow leaves the hero's bow: it gets a coloured trail so it reads as a skill, and the
 * bow's enchantments (burning, freezing) and legendary power (ricochet, splash) ride along.
 */
function fromBow(w: World, p: Projectile): Projectile {
  const re = w.stats.rangedEnch;
  const relic = w.stats.ranged.relic;
  p.isArrow = true;
  p.sprite = "proj_arrow";
  p.tint = SKILL_TINT[p.el] ?? arrowTint(w.stats.rangedLook) ?? "#ffd76a";
  if (re["ench.burning"] && !p.dot) p.dot = { dps: re["ench.burning"] * 4 * w.mult, dur: 3 };
  if (re["ench.freezing"]) {
    p.slow = Math.max(p.slow ?? 0, re["ench.freezing"] * 0.12);
    p.slowDur = Math.max(p.slowDur ?? 0, 2);
  }
  if (relic === "ricochet") p.bounce = (p.bounce ?? 0) + 1;
  if (relic === "splash" && !p.explode) p.explode = 1.6;
  return p;
}

const FX: Partial<Record<SpellDef["arch"], string>> = {
  heal: "fx_heal",
  shield: "fx_shield",
  buff: "fx_tele_buff",
  stealth: "fx_bushCamo",
  blink: "fx_teleport",
  summon: "fx_banish",
};

export function castSpell(w: World, def: SpellDef, rank: number, aim: { x: number; y: number }): boolean {
  if (def.arch === "talent") return false;
  const h = w.hero;
  const el: Element = def.el ?? "phys";
  // Synergies (points in related skills) raise damage, healing, shields and helper damage alike.
  const syn = synergyMul(def, w.profile.skills);
  const base = scaled(def, rank);
  const sc = { ...base, dmg: base.dmg * syn, heal: base.heal * syn, shield: base.shield * syn, summonDmg: base.summonDmg * syn };
  const helpers = 1 + w.talent("helpers");
  sc.summonHp *= helpers;
  sc.summonDmg *= helpers;
  const bow = bowSkill(def);
  // Elemental Lore raises every skill; Element Swap rewards a skill of another element than the last.
  let talentMul = 1 + w.talent("spellDmg");
  if (el !== "phys" && w.cur.lastEl && w.cur.lastEl !== el) talentMul *= 1 + w.talent("elemSwap");
  if (el !== "phys" && def.dmg) w.cur.lastEl = el;
  const mul = spellGearMul(w.stats, def) * w.heroDamageMul() * (w.stats.armorRelic === "spellpower" ? 1.25 : 1) * talentMul;
  const dmg = sc.dmg * mul;
  let ax = aim.x - h.x;
  let ay = aim.y - h.y;
  const al = Math.hypot(ax, ay) || 1;
  ax /= al;
  ay /= al;
  const range = def.range ?? 8;
  const tdist = Math.min(al, range);
  let tx = h.x + ax * tdist;
  let ty = h.y + ay * tdist;
  if (def.range === 0) {
    tx = h.x;
    ty = h.y;
  }
  const icon = FX[def.arch] ?? `fx_${def.icon.replace(/^icon_/, "")}`;
  const statusDur = sc.dur || 3;

  switch (def.arch) {
    case "strike": {
      const hits = def.count ?? 1;
      for (let i = 0; i < hits; i++) {
        w.later(i * 0.18, () => {
          const half = (((def.arc ?? 90) / 2) * Math.PI) / 180;
          const ang = Math.atan2(ay, ax);
          for (const e of w.actors) {
            if (e.team !== 1 || e.dead) continue;
            const dx = e.x - h.x;
            const dy = e.y - h.y;
            const d = Math.hypot(dx, dy);
            if (d > (def.range ?? 2.5) + e.r) continue;
            if (d > 0.6 && Math.abs(angleDiff(Math.atan2(dy, dx), ang)) > half) continue;
            const exec = def.execute && e.hp / e.maxHp < 0.3 ? 1 + def.execute : 1;
            w.damage(e, dmg * exec, { from: h, el, knock: def.knock, stun: def.stun, slow: def.slow, slowDur: statusDur });
          }
          w.attackFx = { t: 0.22, dir: ang, arc: def.arc ?? 90, range: def.range ?? 2.5, color: el === "fire" ? "#ff9a3a" : "#fff6dc", dur: 0.22, shape: "arc", side: 1, radius: 0 };
          w.addFx(h.x + ax * 1.4, h.y + ay * 1.4, el === "phys" ? "fx_rustKick" : elFx(el), 0.35, 1.1);
        });
      }
      if (def.heal) w.heal(h, h.maxHp * sc.heal);
      w.events.sound("swing_heavy");
      return true;
    }
    case "spin": {
      const r = def.radius ?? 2.5;
      const ticks = def.ticks ?? 1;
      const dur = sc.dur || 0;
      for (let i = 0; i < ticks; i++) {
        w.later(dur ? (i * dur) / ticks : 0, () => {
          w.areaDamage(h.x, h.y, r, dmg, 0, el, { knock: def.knock, from: h });
          w.addFx(h.x, h.y, "fx_clearCutting", 0.3, r * 0.6, true);
        });
      }
      if (def.buff) w.addBuff({ id: def.id, t: dur || 1, ...def.buff });
      w.events.sound("spin");
      return true;
    }
    case "leap": {
      if (!w.walkable(tx, ty, h.r)) {
        const p = lastWalkable(w, h.x, h.y, tx, ty);
        tx = p.x;
        ty = p.y;
      }
      h.invulnT = Math.max(h.invulnT, 0.45);
      w.addFx(h.x, h.y, "fx_sherwoodLeap", 0.35, 1);
      w.later(0.3, () => {
        h.x = tx;
        h.y = ty;
        w.areaDamage(tx, ty, def.radius ?? 2.2, dmg, 0, el, { stun: def.stun, knock: def.knock ?? 1, from: h });
        w.addFx(tx, ty, "fx_slam", 0.5, (def.radius ?? 2) * 0.8, true);
        w.addShake(5);
        w.events.sound("slam");
      });
      return true;
    }
    case "projectile": {
      const n = def.count ?? 1;
      const spread = ((def.spread ?? 0) * Math.PI) / 180;
      const base = Math.atan2(ay, ax);
      const speed = def.speed ?? 18;
      const sprite = projSprite(el, def);
      for (let i = 0; i < n; i++) {
        const off = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
        const fire = () => {
          const a = base + off;
          const dot = el === "poison" && def.ticks ? { dps: (dmg * (def.ticks ?? 1)) / (sc.dur || 1), dur: sc.dur || 3 } : el === "fire" ? { dps: dmg * 0.15, dur: 2 } : undefined;
          if (def.delay) {
            const d = Math.min(al, def.range ?? 10);
            w.projectiles.push({ x: h.x, y: h.y, vx: 0, vy: 0, team: 0, dmg, pierce: 0, hit: new Set(), life: def.delay + 0.3, r: 0.3, sprite, el, explode: def.explode, knock: def.knock, lob: { t: 0, dur: def.delay, sx: h.x, sy: h.y, tx: h.x + Math.cos(a) * d, ty: h.y + Math.sin(a) * d }, source: h.id });
            w.telegraphs.push({ x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d, r: def.explode ?? 1.5, t: 0, dur: def.delay, kind: "circle", color: "rgba(255,200,80,.25)" });
            return;
          }
          const p: Projectile = {
            x: h.x + Math.cos(a) * 0.5,
            y: h.y + Math.sin(a) * 0.5,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            team: 0,
            dmg: def.ticks && def.radius ? dmg : dmg,
            pierce: def.pierce ?? 0,
            hit: new Set(),
            life: (def.range ?? 10) / speed,
            r: 0.3,
            sprite,
            el,
            explode: def.explode,
            slow: def.slow,
            slowDur: statusDur,
            stun: def.stun,
            knock: def.knock,
            dot,
            split: def.split,
            heal: def.heal,
            fromSpell: true,
            tick: def.ticks && def.radius && el === "lightning" ? { every: (def.range ?? 10) / speed / (def.ticks ?? 1), t: 0, radius: def.radius } : undefined,
            source: h.id,
          };
          w.projectiles.push(bow ? fromBow(w, p) : p);
        };
        fire();
      }
      if (bow) bowRelease(w);
      w.events.sound(bow || el === "phys" ? "bow" : "cast");
      return true;
    }
    case "rain": {
      const ticks = def.ticks ?? 1;
      const dur = sc.dur || 0.1;
      const delay = def.delay ?? 0.35;
      w.telegraphs.push({ x: tx, y: ty, r: def.radius ?? 2.5, t: 0, dur: delay + (ticks > 1 ? dur : 0.1), kind: "circle", color: "rgba(255,210,90,.22)" });
      w.zones.push(zone(tx, ty, def.radius ?? 2.5, dur, ticks > 1 ? dur / ticks : 0.1, delay, ticks, dmg, el, def, statusDur, icon));
      if (bow) bowRelease(w);
      w.events.sound(bow ? "bow_full_shot" : "cast");
      return true;
    }
    case "nova": {
      const r = def.radius ?? 3.5;
      const n = w.areaDamage(h.x, h.y, r, dmg, 0, el, { stun: def.stun, slow: def.slow, slowDur: statusDur, knock: def.knock, from: h });
      if (def.heal) forParty(w, def, (a) => w.heal(a, a.maxHp * sc.heal));
      if (def.buff?.leech) w.heal(h, dmg * n * 0.15);
      if (def.confuse) for (const e of w.actors) if (e.team === 1 && !e.dead && Math.hypot(e.x - h.x, e.y - h.y) < r && e.def?.behavior !== "boss") e.st.confuseT = statusDur;
      w.addFx(h.x, h.y, elFx(el, true), 0.55, r * 0.6);
      w.addFx(h.x, h.y, "fx_tele_danger", 0.4, r * 0.55, true);
      w.addShake(3);
      w.events.sound("boom");
      return true;
    }
    case "chain": {
      let first = null;
      let bd = range;
      for (const e of w.actors) {
        if (e.team !== 1 || e.dead) continue;
        const d = Math.hypot(e.x - aim.x, e.y - aim.y) * 0.6 + Math.hypot(e.x - h.x, e.y - h.y) * 0.4;
        if (Math.hypot(e.x - h.x, e.y - h.y) > range) continue;
        if (d < bd) {
          bd = d;
          first = e;
        }
      }
      if (!first) {
        w.events.message("Kein Ziel in Reichweite", "warn");
        return false;
      }
      if (bow) {
        // A chain arrow: one arrow that ricochets from enemy to enemy without losing force.
        const a = Math.atan2(first.y - h.y, first.x - h.x);
        const sp = 30;
        w.projectiles.push(fromBow(w, {
          x: h.x + Math.cos(a) * 0.5, y: h.y + Math.sin(a) * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, team: 0, dmg,
          pierce: 0, hit: new Set(), life: (range + 2) / sp, r: 0.3, sprite: "proj_arrow", el, stun: def.stun,
          bounce: def.chain ?? 3, bounceMul: 1, source: h.id,
        }));
        bowRelease(w);
        w.events.sound("bow_full_shot");
        return true;
      }
      w.chainLightning(first, dmg, def.chain ?? 3, 0, el, def.stun ?? 0);
      if (def.weaken) {
        first.st.weakV = def.weaken;
        first.st.weakT = statusDur;
      }
      w.events.sound("zap");
      return true;
    }
    case "zone": {
      const dur = sc.dur || 5;
      w.zones.push({
        ...zone(tx, ty, def.radius ?? 2.5, dur, 0.5, 0, Math.ceil(dur / 0.5), dmg * 0.5 > 0 ? dmg : 0, el, def, 0.8, icon),
        heal: def.heal ? sc.heal / 2 : undefined,
        armor: def.buff?.armor,
      });
      w.addFx(tx, ty, icon, 0.6, (def.radius ?? 2.5) * 0.5, true);
      w.events.sound("cast");
      return true;
    }
    case "buff": {
      forParty(w, def, () => w.addBuff({ id: def.id, t: sc.dur || 6, ...def.buff }));
      if (def.fear) {
        for (const e of w.actors) if (e.team === 1 && !e.dead && e.def?.behavior !== "boss" && Math.hypot(e.x - h.x, e.y - h.y) < (def.radius ?? 4)) e.st.fearT = 2.5;
      }
      w.addFx(h.x, h.y, icon, 0.7, 1.2);
      w.events.sound("buff");
      return true;
    }
    case "heal": {
      forParty(w, def, (a) => {
        w.heal(a, a.maxHp * sc.heal);
        if (def.buff) w.addBuff({ id: def.id, t: sc.dur || 4, ...def.buff });
        a.st.burnT = a.st.poisonT = a.st.slowT = a.st.rootT = 0;
        w.addFx(a.x, a.y, "fx_heal", 0.7, 1.2);
      });
      w.events.sound("heal");
      return true;
    }
    case "shield": {
      forParty(w, def, (a) => {
        a.shield = Math.max(a.shield, a.maxHp * sc.shield);
        a.shieldT = Math.max(a.shieldT, sc.dur || 5);
        if (def.buff) w.addBuff({ id: def.id, t: sc.dur || 5, ...def.buff });
        if (a !== h) w.addFx(a.x, a.y, "fx_shield", 0.7, 1.2);
      });
      if (def.radius && def.slow) {
        w.areaDamage(h.x, h.y, def.radius, 0.01, 0, el, { slow: def.slow, slowDur: 3 });
        w.addFx(h.x, h.y, "fx_astroShield", 0.5, def.radius * 0.6);
      }
      w.addFx(h.x, h.y, "fx_shield", 0.7, 1.2);
      w.events.sound("buff");
      return true;
    }
    case "summon": {
      const s = def.summon!;
      w.summon(s.kind, s.n, sc.summonHp, sc.summonDmg, sc.dur || 15, !!s.ranged);
      w.events.sound("summon");
      return true;
    }
    case "totem": {
      const kind = def.turret ? "turret" : def.heal ? "heal" : def.dmg ? "pulse" : "taunt";
      const p = w.walkable(tx, ty, 0.3) ? { x: tx, y: ty } : { x: h.x, y: h.y };
      if (kind !== "turret") {
        p.x = h.x;
        p.y = h.y;
      }
      w.totems.push({ x: p.x, y: p.y, t: 0, dur: sc.dur || 10, team: 0, kind, dmg: dmg, radius: def.radius ?? def.range ?? 6, every: kind === "turret" ? 1 / (def.speed ?? 1) : 1, tick: 0, el, heal: sc.heal });
      w.addFx(p.x, p.y, "fx_civilService", 0.6, 1);
      w.events.sound("summon");
      return true;
    }
    case "debuff": {
      const z = zone(tx, ty, def.radius ?? 3, 0.1, 0.1, 0.05, 1, dmg, el, def, statusDur, icon);
      w.zones.push(z);
      w.addFx(tx, ty, icon, 0.6, (def.radius ?? 3) * 0.5);
      w.events.sound("hex");
      return true;
    }
    case "dash": {
      const dirx = def.back ? -ax : ax;
      const diry = def.back ? -ay : ay;
      const end = lastWalkable(w, h.x, h.y, h.x + dirx * range, h.y + diry * range);
      const sx = h.x;
      const sy = h.y;
      h.invulnT = Math.max(h.invulnT, 0.35);
      if (def.buff) w.addBuff({ id: def.id, t: 0.6, ...def.buff });
      const steps = 5;
      const hit = new Set<number>();
      for (let i = 1; i <= steps; i++) {
        w.later((0.25 * i) / steps, () => {
          const f = i / steps;
          h.x = sx + (end.x - sx) * f;
          h.y = sy + (end.y - sy) * f;
          if (dmg > 0) {
            for (const e of w.actors) {
              if (e.team !== 1 || e.dead || hit.has(e.id) || Math.hypot(e.x - h.x, e.y - h.y) > 1.4 + e.r) continue;
              hit.add(e.id);
              if (!def.shoot) w.damage(e, dmg, { from: h, el, stun: def.stun, knock: def.knock, kx: dirx, ky: diry });
            }
          }
          if (i === steps && def.shoot) {
            for (const off of [-0.15, 0, 0.15]) {
              const a = Math.atan2(ay, ax) + off;
              w.projectiles.push(fromBow(w, { x: h.x, y: h.y, vx: Math.cos(a) * 26, vy: Math.sin(a) * 26, team: 0, dmg, pierce: 0, hit: new Set(), life: 0.6, r: 0.25, sprite: "proj_arrow", el: "phys", isArrow: true, source: h.id }));
            }
            bowRelease(w);
            w.events.sound("bow");
          }
        });
      }
      w.addFx(sx, sy, "fx_bannerCharge", 0.4, 1, true);
      w.events.sound("dodge");
      return true;
    }
    case "blink": {
      // Swap: trade places with the enemy closest to the aim point.
      if (def.swap) {
        const e = w.nearestEnemy(aim.x, aim.y, 3, 0);
        if (!e || Math.hypot(e.x - h.x, e.y - h.y) > range || e.def?.behavior === "boss") {
          w.events.message("Kein Ziel zum Tauschen", "warn");
          return false;
        }
        const ox = h.x;
        const oy = h.y;
        h.x = e.x;
        h.y = e.y;
        e.x = ox;
        e.y = oy;
        w.damage(e, dmg, { from: h, stun: def.stun });
      } else {
        const p = lastWalkable(w, h.x, h.y, tx, ty);
        w.addFx(h.x, h.y, "fx_teleport", 0.4, 1);
        h.x = p.x;
        h.y = p.y;
      }
      if (def.buff) w.addBuff({ id: def.id, t: sc.dur || 2, ...def.buff });
      w.addFx(h.x, h.y, "fx_teleport", 0.4, 1);
      w.events.sound("blink");
      return true;
    }
    case "trap": {
      w.traps.push({ x: h.x, y: h.y, r: def.radius ?? 1.6, dmg, team: 0, root: def.root, stun: def.stun, dur: 30, t: 0, el });
      w.addFx(h.x, h.y, "fx_nettleField", 0.4, 0.8, true);
      w.events.sound("trap_set");
      return true;
    }
    case "pull": {
      const r = def.radius ?? 5;
      const targets = w.actors
        .filter((e) => e.team === 1 && !e.dead && Math.hypot(e.x - h.x, e.y - h.y) < r && e.def?.behavior !== "boss" && e.def?.behavior !== "siege")
        .sort((a, b) => Math.hypot(a.x - aim.x, a.y - aim.y) - Math.hypot(b.x - aim.x, b.y - aim.y))
        .slice(0, def.count ?? 99);
      for (const e of targets) {
        const dx = h.x - e.x;
        const dy = h.y - e.y;
        const l = Math.hypot(dx, dy) || 1;
        e.vx += (dx / l) * Math.min(14, l * 3);
        e.vy += (dy / l) * Math.min(14, l * 3);
        w.damage(e, dmg, { from: h, el, stun: def.stun });
      }
      w.addFx(h.x, h.y, "fx_greedAura", 0.6, r * 0.4, true);
      w.events.sound("hex");
      return true;
    }
    case "stealth": {
      w.addBuff({ id: def.id, t: sc.dur || 4, stealth: true, ...def.buff });
      for (const e of w.actors) if (e.team === 1) e.windup = 0;
      if (def.confuse) {
        for (const e of w.actors) if (e.team === 1 && !e.dead && Math.hypot(e.x - h.x, e.y - h.y) < (def.radius ?? 3) && e.def?.behavior !== "boss") e.st.confuseT = 3;
        w.addFx(h.x, h.y, "fx_corrosiveFog", 0.8, 1.6);
      }
      w.addFx(h.x, h.y, "fx_bushCamo", 0.6, 1);
      w.events.sound("stealth");
      return true;
    }
  }
  return false;
}

/**
 * Runs fn for the caster, and for a party skill also for every fellow hero within the skill's
 * radius (6 tiles by default), with that hero as the current slot (so buffs land on them).
 */
function forParty(w: World, def: SpellDef, fn: (a: World["hero"]) => void) {
  if (!def.party) {
    fn(w.hero);
    return;
  }
  const h = w.hero;
  for (const s of w.heroesNear(h.x, h.y, def.radius ?? 6)) w.withSlot(s, () => fn(s.actor));
}

/** Shows the bow and its string snap for a skill shot (the renderer reacts to a fresh shot cooldown). */
function bowRelease(w: World) {
  if (w.cur.charge > 0) return;
  w.cur.shootCd = Math.max(w.cur.shootCd, 0.3);
}

function zone(
  x: number,
  y: number,
  r: number,
  dur: number,
  every: number,
  delay: number,
  maxHits: number,
  dmg: number,
  el: Element,
  def: SpellDef,
  statusDur: number,
  fx: string,
): Zone {
  return {
    x,
    y,
    r,
    t: 0,
    dur,
    team: 0,
    dmg: def.dmg ? dmg : 0,
    every,
    tick: 0,
    el,
    slow: def.slow,
    stun: def.stun,
    confuse: def.confuse,
    frog: def.frog,
    root: def.root,
    mark: def.mark,
    weaken: def.weaken,
    fear: def.fear,
    knock: def.knock,
    statusDur,
    delay,
    hits: 0,
    maxHits,
    fx,
  };
}

function projSprite(el: Element, def: SpellDef): string {
  if (def.cat === "hunter") return "proj_arrow";
  switch (el) {
    case "fire":
      return "proj_orb";
    case "ice":
      return "proj_vial";
    case "lightning":
      return "proj_orb";
    case "holy":
      return "proj_herb";
    case "poison":
      return "proj_vial";
    case "arcane":
      return "proj_note";
    default:
      return "proj_boulder";
  }
}

function lastWalkable(w: World, x0: number, y0: number, x1: number, y1: number) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(d * 4);
  let last = { x: x0, y: y0 };
  for (let i = 1; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    const y = y0 + ((y1 - y0) * i) / steps;
    if (!w.walkable(x, y, w.hero.r)) break;
    last = { x, y };
  }
  return last;
}
