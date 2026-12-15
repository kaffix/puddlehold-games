import { describe, expect, it } from "vitest";
import { World, idleInput, type WorldEvents } from "../src/engine/world";
import { MAPS } from "../src/maps";
import { MISSIONS } from "../src/game/content/missions";
import { newProfile, rollItem } from "../src/game/profile";
import { mulberry32 } from "../src/game/rng";
import { SPELLS, bowSkill, SPELL_LIST } from "../src/game/content/spells";
import { withMod } from "../src/game/content/spellmods";
import { castSpell } from "../src/engine/spellcast";
import { heroStats, spellGearMul } from "../src/game/stats";
import type { Actor } from "../src/engine/entities";

const noop = () => undefined;

function setup(bow = "ranged.bow.hunting", enchants: { id: string; level: number }[] = [], power?: number) {
  const ev: WorldEvents = {
    loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop,
    heroDied: noop, bossKilled: noop, message: noop, secret: noop, sound: noop,
  };
  const p = newProfile("Test", "lancelot", 1);
  const it = rollItem(p, mulberry32(3), 0, 0, { rarity: "common", def: bow });
  it.enchants = enchants;
  if (power) it.power = power;
  p.inventory.push(it);
  p.equipped.ranged = it.uid; // straight onto the hero: these tests are about the bow, not its requirement
  const m = MISSIONS[0];
  const w = new World(MAPS[m.id], m, 0, p, ev, null, 7, 1);
  w.actors = w.actors.filter((a) => a.kind === "player");
  w.objects = [];
  w.hero.invulnT = 999;
  return { w, h: w.hero, p };
}

function dummy(w: World, h: Actor, dx: number, dy: number): Actor {
  const e = w.spawnEnemy("landsknecht", h.x + dx, h.y + dy)!;
  e.hp = e.maxHp = 100000;
  e.st.stunT = 99;
  return e;
}

const run = (w: World, frames: number) => {
  for (let i = 0; i < frames; i++) w.update(1 / 60, idleInput(w.hero.x + 5, w.hero.y));
};

describe("bow skills", () => {
  it("covers the arrow skills and leaves traps, buffs and crows alone", () => {
    const bow = SPELL_LIST.filter((s) => bowSkill(s)).map((s) => s.id.split(".")[2]);
    expect(bow).toEqual(expect.arrayContaining(["arrow_rain", "pierce_shot", "evade_shot", "chain_arrow", "snipe", "arrow_storm"]));
    for (const k of ["bear_trap", "eagle_eye", "rapid_fire", "smoke_bomb", "light_foot", "long_shot"]) expect(bow).not.toContain(k);
    expect(bowSkill(SPELLS["spell.mage.fireball"])).toBe(false);
  });

  it("shoots skill arrows from the bow, coloured by element, with the bow snap", () => {
    const { w, h } = setup();
    expect(castSpell(w, withMod(SPELLS["spell.hunter.snipe"], 5, 0), 5, { x: h.x + 5, y: h.y })).toBe(true);
    const p = w.projectiles[0];
    expect(p.isArrow).toBe(true);
    expect(p.sprite).toBe("proj_arrow");
    expect(p.tint).toBe("#ff7a1e");
    expect(w.local.shootCd).toBeGreaterThan(0.2);
  });

  it("scales bow skills with the bow, other spells with the average gear", () => {
    const weak = heroStats(setup("ranged.bow.hunting", [], 5).p);
    const strong = heroStats(setup("ranged.bow.hunting", [{ id: "ench.power", level: 3 }], 60).p);
    const arrow = SPELLS["spell.hunter.pierce_shot"];
    expect(spellGearMul(strong, arrow)).toBeGreaterThan(spellGearMul(weak, arrow) * 2);
    const fireball = SPELLS["spell.mage.fireball"];
    expect(spellGearMul(strong, fireball)).toBeCloseTo(spellGearMul({ ...strong, rangedEnch: {} }, fireball), 5);
  });

  it("carries the bow's burning enchantment onto skill arrows", () => {
    const { w, h } = setup("ranged.bow.hunting", [{ id: "ench.burning", level: 2 }]);
    const e = dummy(w, h, 3, 0);
    castSpell(w, SPELLS["spell.hunter.pierce_shot"], 1, { x: e.x, y: e.y });
    run(w, 30);
    expect(e.st.burnT).toBeGreaterThan(0);
  });

  it("carries the ricochet legendary onto skill arrows", () => {
    const { w, h } = setup("ranged.bow.lamp");
    dummy(w, h, 3, 0);
    const second = dummy(w, h, 3, 2.5);
    castSpell(w, SPELLS["spell.hunter.snipe"], 1, { x: h.x + 3, y: h.y });
    run(w, 60);
    expect(second.hp).toBeLessThan(second.maxHp);
  });

  it("fires the chain arrow as one arrow that ricochets through the group", () => {
    const { w, h } = setup();
    const es = [dummy(w, h, 3, 0), dummy(w, h, 3, 2), dummy(w, h, 4.5, 3)];
    castSpell(w, SPELLS["spell.hunter.chain_arrow"], 1, { x: es[0].x, y: es[0].y });
    expect(w.projectiles[0].isArrow).toBe(true);
    run(w, 90);
    for (const e of es) expect(e.hp).toBeLessThan(e.maxHp);
    // No damage lost along the chain.
    expect(es[2].maxHp - es[2].hp).toBeCloseTo(es[0].maxHp - es[0].hp, 0);
  });

  it("lets the piercing variant of an exploding arrow fly on through the line", () => {
    const { w, h } = setup();
    const near = dummy(w, h, 2, 0);
    const far = dummy(w, h, 6, 0);
    const def = withMod(SPELLS["spell.hunter.snipe"], 5, 0);
    expect(def.pierce).toBe(99);
    expect(def.explode).toBe(3);
    castSpell(w, def, 5, { x: h.x + 8, y: h.y });
    run(w, 60);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBeLessThan(far.maxHp);
  });

  it("lets Rapid Fire shorten the pause between bow shots", () => {
    const { w, h } = setup();
    w.shoot();
    const plain = w.local.shootCd;
    castSpell(w, SPELLS["spell.hunter.rapid_fire"], 1, { x: h.x + 5, y: h.y });
    w.local.shootCd = 0;
    w.shoot();
    expect(w.local.shootCd).toBeLessThan(plain * 0.75);
  });
});
