import { describe, expect, it } from 'vitest';
import { HMAX, SKMAX, type HeroKind } from './config';
import { createState, type Enemy, type GameState } from './state';
import { AB, addXp, choose, hCd, hDmg, heroAttack, setGoal, skillUp, useAbility, xpNeed } from './hero';
import { kill, killReward, step } from './sim';
import { auraMul, dmgOf, place, rangeMul, rangeOf } from './towers';
import { rngFrom } from './rng';

function game(hero: HeroKind): GameState { const s = createState(1, 'wald', hero); s.events = []; return s; }
function foe(s: GameState, x: number, y: number, hp = 1000, extra: Partial<Enemy> = {}): Enemy {
  const e: Enemy = { x, y, tx: Math.round(x), ty: Math.round(y), hp, maxhp: hp, speed: 1, fly: false, boss: false, kind: 'bettler', reward: 4, ph: 0,
    slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false, ...extra };
  s.enemies.push(e);
  return e;
}
/** Nur Geschosse bewegen: Gegner betäubt, Held ohne Angriff */
function flyShots(s: GameState, frames = 120) {
  for (const e of s.enemies) e.stunT = 99;
  for (let i = 0; i < frames && s.shots.length; i++) { s.hero.atkCd = 99; step(s, 1 / 60, rngFrom(1)); }
}

describe('Heldenwerte', () => {
  it('xpNeed, Grundschaden, Tempo, Abklingzeit', () => {
    expect([1, 2, 3, 9].map(xpNeed)).toEqual([22, 33, 50, 564]);
    const s = game('ritter');
    expect(hDmg(s)).toBeCloseTo(8 * 1.7);
    s.hero.lvl = 3; s.hero.sk.str = 2;
    expect(hDmg(s)).toBeCloseTo(16 * 1.7 * 1.6);
    s.hero.sk.spd = 2;
    expect(hCd(s)).toBeCloseTo(0.75 / 1.24);
  });
  it('Erfahrung und Stufenaufstieg, Obergrenze HMAX', () => {
    const s = game('zauberer');
    addXp(s, 22 + 33 + 5);
    expect(s.hero.lvl).toBe(3); expect(s.hero.xp).toBe(5); expect(s.hero.sp).toBe(3);
    expect(s.events.filter((e) => e.type === 'levelUp').length).toBe(2);
    addXp(s, 1e6);
    expect(s.hero.lvl).toBe(HMAX); expect(s.hero.xp).toBe(0);
  });
  it('Fähigkeitspunkte: braucht Punkt, höchstens SKMAX', () => {
    const s = game('koch');
    s.hero.sp = 10;
    for (let i = 0; i < 7; i++) skillUp(s, 'str');
    expect(s.hero.sk.str).toBe(SKMAX); expect(s.hero.sp).toBe(10 - SKMAX);
    s.hero.sp = 0;
    expect(skillUp(s, 'spd')).toBe(false);
  });
  it('choose beendet die Wahl', () => {
    const s = createState(1, 'wald', null);
    expect(s.picking).toBe(true);
    expect(useAbility(s, 'a1')).toBe(false);
    choose(s, 'amazone');
    expect(s.picking).toBe(false); expect(s.hero.kind).toBe('amazone');
  });
  it('setGoal: Weg zum Ziel, blockiertes Ziel abgelehnt', () => {
    const s = game('ritter');
    s.grid.fill(0); s.obst.fill(0);
    expect(setGoal(s, 5, 9)).toBe(true);
    expect(s.hero.path).toEqual([{ x: 5, y: 8 }, { x: 5, y: 9 }]);
    s.grid[3 * 11 + 3] = 1;
    expect(setGoal(s, 3, 3)).toBe(false);
  });
});

describe('Normalangriffe', () => {
  it('Nahkampf (Ritter, Koch) trifft sofort', () => {
    for (const k of ['ritter', 'koch'] as HeroKind[]) {
      const s = game(k), e = foe(s, 6, 7);
      const ev = step(s, 1 / 60, rngFrom(1));
      expect(e.hp).toBeCloseTo(1000 - hDmg(s));
      expect(s.hero.atkCd).toBeCloseTo(hCd(s));
      expect(ev).toContainEqual({ type: 'sound', name: k === 'ritter' ? 'hero_atk' : 'pan' });
    }
  });
  it('Fernkampf (Zauberer Blitz, Amazone Speer) als Geschoss, nächster Gegner zuerst', () => {
    for (const k of ['zauberer', 'amazone'] as HeroKind[]) {
      const s = game(k), far = foe(s, 5, 9.2), near = foe(s, 6, 7.5);
      heroAttack(s, near, Math.hypot(1, 0.5));
      expect(s.shots[0]!.type).toBe(k === 'zauberer' ? 'bolt' : 'spear');
      expect(s.shots[0]!.spd).toBe(k === 'zauberer' ? 9 : 11);
      expect(near.hp).toBe(1000);
      flyShots(s);
      expect(near.hp).toBeCloseTo(1000 - hDmg(s));
      expect(far.hp).toBe(1000);
    }
  });
  it('Kill durch den Helden gibt doppelte Erfahrung', () => {
    const s = game('ritter'), e = foe(s, 6, 7, 1, { reward: 5 });
    step(s, 1 / 60, rngFrom(1));
    expect(e.dead).toBe(true); expect(s.hero.xp).toBe(10); expect(s.gold).toBe(55);
  });
});

describe('Fähigkeiten aller Helden', () => {
  it('Zauberer F1 Schock: Schaden und Bremse im Umkreis', () => {
    const s = game('zauberer'), a = AB(s, 'a1'), inR = foe(s, 6, 8), out = foe(s, 5, 10);
    expect(a.dmg).toBeCloseTo(8 * 2.1); expect(a.rad).toBeCloseTo(2.05); expect(a.cd).toBeCloseTo(14.4);
    expect(useAbility(s, 'a1')).toBe(true);
    expect(inR.hp).toBeCloseTo(1000 - 16.8); expect(inR.slowF).toBe(0.5); expect(inR.slowT).toBe(2);
    expect(out.hp).toBe(1000);
    expect(s.hero.cd1).toBeCloseTo(14.4);
    expect(useAbility(s, 'a1')).toBe(false);
  });
  it('Zauberer F2 Feuerball: Explosion beim stärksten Gegner', () => {
    const s = game('zauberer');
    expect(useAbility(s, 'a2')).toBe(false);
    s.hero.sk.a2 = 1;
    expect(useAbility(s, 'a2')).toBe(false);
    expect(s.events.some((e) => e.type === 'msg' && e.error)).toBe(true);
    const weak = foe(s, 7, 9, 500), strong = foe(s, 8, 9, 900), far = foe(s, 5, 0, 5000);
    expect(useAbility(s, 'a2')).toBe(true);
    expect(s.shots[0]!.target).toBe(strong);
    flyShots(s, 200);
    const d = 8 * 3.3;
    expect(strong.hp).toBeCloseTo(900 - d); expect(weak.hp).toBeCloseTo(500 - d); expect(far.hp).toBe(5000);
    expect(s.hero.cd2).toBeGreaterThan(12);
  });
  it('Ritter F1 Wirbel: Schaden im Kreis', () => {
    const s = game('ritter'), a = AB(s, 'a1'), e1 = foe(s, 6, 8), e2 = foe(s, 5, 9);
    expect(a.rad).toBeCloseTo(1.65);
    useAbility(s, 'a1');
    expect(e1.hp).toBeCloseTo(1000 - 25.6); expect(e2.hp).toBe(1000);
    expect(s.hero.cd1).toBeCloseTo(10.8);
  });
  it('Ritter F2 Ansturm: springt zum stärksten Bodengegner und betäubt', () => {
    const s = game('ritter');
    s.grid.fill(0); s.obst.fill(0);
    s.hero.sk.a2 = 1;
    foe(s, 5, 6, 5000, { fly: true });
    const tgt = foe(s, 7.2, 10, 800), side = foe(s, 7, 11, 300), far = foe(s, 2, 12, 900);
    expect(useAbility(s, 'a2')).toBe(true);
    expect([s.hero.x, s.hero.y, s.hero.tx, s.hero.ty]).toEqual([7, 10, 7, 10]);
    expect(tgt.hp).toBeCloseTo(800 - 21.6); expect(tgt.stunT).toBe(1.25);
    expect(side.hp).toBeCloseTo(300 - 21.6); expect(side.stunT).toBe(1.25);
    expect(far.hp).toBe(900);
    expect(s.hero.cd2).toBeCloseTo(16.5);
  });
  it('Amazone F1 Speerhagel: mehrere Speere, stärkste zuerst', () => {
    const s = game('amazone'), a = AB(s, 'a1'), lo = foe(s, 6, 8, 100), hi = foe(s, 4, 8, 400);
    expect(a.count).toBe(3); expect(a.dmg).toBeCloseTo(13.6);
    useAbility(s, 'a1');
    expect(s.shots.map((x) => x.target)).toEqual([hi, lo, hi]);
    flyShots(s);
    expect(hi.hp).toBeCloseTo(400 - 27.2); expect(lo.hp).toBeCloseTo(100 - 13.6);
  });
  it('Amazone F2 Jagdrausch: doppeltes Tempo, +30 % Schaden', () => {
    const s = game('amazone');
    s.hero.sk.a2 = 1;
    const d0 = hDmg(s), c0 = hCd(s);
    expect(useAbility(s, 'a2')).toBe(true);
    expect(s.hero.rageT).toBe(4);
    expect(hDmg(s)).toBeCloseTo(d0 * 1.3); expect(hCd(s)).toBeCloseTo(c0 / 2);
    expect(s.hero.cd2).toBeCloseTo(18.4);
  });
  it('Koch F1 Pfefferwolke: bremst und vergiftet', () => {
    const s = game('koch'), e = foe(s, 6, 8), out = foe(s, 5, 11);
    useAbility(s, 'a1');
    expect(e.slowF).toBe(0.55); expect(e.slowT).toBe(3); expect(e.poisonT).toBe(4); expect(e.poisonDps).toBeCloseTo(6);
    expect(out.poisonT).toBe(0);
    expect(s.hero.cd1).toBeCloseTo(12.7);
  });
  it('Koch F2 Festmahl: +1 Leben und Gold', () => {
    const s = game('koch');
    s.hero.sk.a2 = 2;
    expect(useAbility(s, 'a2')).toBe(true);
    expect(s.lives).toBe(21); expect(s.gold).toBe(50 + 22); expect(s.hero.cd2).toBe(37);
  });
});

describe('Passive Fähigkeiten', () => {
  it('Zauberer/Ritter: Türme in der Nähe +10 % Schaden je Stufe', () => {
    for (const k of ['zauberer', 'ritter'] as HeroKind[]) {
      const s = game(k);
      s.hero.sk.pas = 2;
      const near = { x: 5, y: 9, type: 'bogen' as const, lvl: 1, cd: 0, invested: 8 }, far = { ...near, y: 12 };
      expect(auraMul(s, near)).toBeCloseTo(1.2); expect(dmgOf(s, near)).toBeCloseTo(7.2);
      expect(auraMul(s, far)).toBe(1); expect(rangeMul(s, near)).toBe(1);
    }
  });
  it('Amazone: Türme in der Nähe +6 % Reichweite je Stufe', () => {
    const s = game('amazone');
    s.hero.sk.pas = 3;
    const t = { x: 6, y: 9, type: 'netz' as const, lvl: 1, cd: 0, invested: 12 };
    expect(rangeOf(s, t)).toBeCloseTo(2.4 * 1.18); expect(auraMul(s, t)).toBe(1);
  });
  it('Koch-Gold: mehr Gold für Gegner in seiner Nähe', () => {
    const s = game('koch');
    s.hero.sk.pas = 3;
    const near = foe(s, 6, 8, 1, { reward: 10 }), far = foe(s, 5, 12, 1, { reward: 10 }), tiny = foe(s, 5, 8, 1, { reward: 1 });
    expect(killReward(s, near)).toBe(10 + Math.round(4.5)); expect(killReward(s, far)).toBe(10); expect(killReward(s, tiny)).toBe(2);
    kill(s, near, false);
    expect(s.gold).toBe(65);
    const r = game('ritter'); r.hero.sk.pas = 3;
    expect(killReward(r, foe(r, 6, 8, 1, { reward: 10 }))).toBe(10);
  });
  it('Bauen vor dem Helden wird abgelehnt, Heldenweg wird neu berechnet', () => {
    const s = game('ritter');
    s.grid.fill(0); s.obst.fill(0);
    expect(place(s, 5, 7).ok).toBe(false);
    setGoal(s, 5, 10);
    expect(place(s, 5, 9).ok).toBe(true);
    expect(s.hero.path.some((c) => c.x === 5 && c.y === 9)).toBe(false);
    expect(s.hero.path[s.hero.path.length - 1]).toEqual({ x: 5, y: 10 });
  });
});
