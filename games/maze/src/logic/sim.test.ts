import { tr } from '../ui/i18n';
import { describe, expect, it } from 'vitest';
import { EXIT, MAXW, ORDER, SPAWN, W, type HeroKind } from './config';
import { field } from './path';
import { rngFrom } from './rng';
import { createState, drainEvents, type Enemy, type GameState, type SimEvent, type TextRef } from './state';
import { place, upgrade } from './towers';
import { skillUp, useAbility } from './hero';
import { leak, startWave, step } from './sim';
import { makeWave, spawnGap } from './waves';

function open(): GameState {
  const s = createState(1, 'wald', 'zauberer');
  s.grid.fill(0); s.obst.fill(0); s.D = field(s.grid); s.events = [];
  s.hero.x = s.hero.tx = 0; s.hero.y = s.hero.ty = 7; // Held abseits, greift nicht ein
  return s;
}
function foe(s: GameState, x: number, y: number, extra: Partial<Enemy> = {}): Enemy {
  const e: Enemy = { x, y, tx: x, ty: y, hp: 100, maxhp: 100, speed: 1, fly: false, boss: false, kind: 'bettler', reward: 3, ph: 0,
    slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false, ...extra };
  s.enemies.push(e);
  return e;
}
const rng = rngFrom(5);

describe('Wellen', () => {
  it('Wellenstart: Warteschlange, Abstand, Ereignisse; nicht während Wahl/Welle', () => {
    const p = createState(1, 'wald', null);
    expect(startWave(p)).toBe(false);
    const s = open();
    expect(startWave(s)).toBe(true);
    expect(startWave(s)).toBe(false);
    const w = makeWave(1);
    expect(s.wave).toBe(1); expect(s.phase).toBe('wave'); expect(s.queue.length).toBe(w.list.length);
    expect(s.spawnGap).toBe(spawnGap(w.list[0]!));
    const ev = drainEvents(s);
    expect(ev).toContainEqual({ type: 'sound', name: 'wave_start' });
    const bn = ev.find((e) => e.type === 'banner') as Extract<SimEvent, { type: 'banner' }>;
    expect([tr(bn.title), tr(bn.sub)]).toEqual(['Welle 1', 'Hungrige Bettler']);
    expect(ev).toContainEqual({ type: 'waveStart', wave: 1, kind: 'bettler', extra: 0 });
  });
  it('Spawns im festen Abstand am Tor', () => {
    const s = open();
    startWave(s);
    const n0 = s.queue.length;
    step(s, 0.01, rng);
    expect(s.enemies.length).toBe(1); expect(s.queue.length).toBe(n0 - 1);
    // im selben Schritt erzeugt und schon bewegt (wie im Original)
    expect(s.enemies[0]!.x).toBe(SPAWN.x); expect(s.enemies[0]!.y).toBeCloseTo(SPAWN.y + 1.2 * 0.01);
    const gap = s.spawnGap; // 1/1.2
    let t = 0;
    while (s.enemies.length < 2) { step(s, 0.01, rng); t += 0.01; }
    expect(t).toBeCloseTo(Math.ceil(gap / 0.01) * 0.01, 5);
  });
  it('Wellenende: Bonus 5+2·Welle, 5 % Zinsen (max 15)', () => {
    const s = open();
    s.gold = 100; startWave(s); s.queue = [];
    const ev = step(s, 0.01, rng);
    expect(s.gold).toBe(100 + 7 + 5);
    expect(ev.filter((e) => e.type === 'msg').map((e) => tr((e as { text: TextRef }).text))).toContain('Welle 1 geschafft: +7 Gold, +5 Zinsen.');
    s.gold = 1000; startWave(s); s.queue = [];
    step(s, 0.01, rng);
    expect(s.gold).toBe(1000 + 9 + 15);
  });
  it('Sieg nach Welle 30', () => {
    const s = open();
    s.wave = MAXW - 1; startWave(s); s.queue = [];
    const ev = step(s, 0.01, rng);
    expect(s.over).toBe('win');
    expect(ev.find((e) => e.type === 'over')).toMatchObject({ result: 'win' });
    expect(step(s, 0.01, rng)).toEqual([]);
  });
});

describe('Bewegung, Leck, Niederlage', () => {
  it('Bodengegner folgen dem Weg, Flieger fliegen gerade zur Burg', () => {
    const s = open();
    const g = foe(s, SPAWN.x, SPAWN.y), f = foe(s, SPAWN.x, SPAWN.y, { fly: true, kind: 'rabe' });
    for (let i = 0; i < 60; i++) step(s, 1 / 60, rng);
    expect(g.x + g.y).toBeCloseTo(SPAWN.x + SPAWN.y + 1, 5);
    const d0 = Math.hypot(EXIT.x - SPAWN.x, EXIT.y - SPAWN.y);
    expect(Math.hypot(EXIT.x - f.x, EXIT.y - f.y)).toBeCloseTo(d0 - 1, 5);
  });
  it('Leck kostet 1 Leben, Boss 5; bei 0 verloren', () => {
    const s = open();
    leak(s, foe(s, 1, 1));
    expect(s.lives).toBe(19);
    leak(s, foe(s, 1, 1, { boss: true }));
    expect(s.lives).toBe(14);
    s.lives = 3;
    leak(s, foe(s, 1, 1, { boss: true }));
    expect(s.lives).toBe(0); expect(s.over).toBe('lose');
    const ov = drainEvents(s).find((e) => e.type === 'over') as Extract<SimEvent, { type: 'over' }>;
    expect(ov.result).toBe('lose');
    expect(tr(ov.text)).toBe('Die Verteidigung ist in Welle 0 gefallen.');
  });
  it('Gegner am Ausgang leckt', () => {
    const s = open();
    const e = foe(s, EXIT.x, EXIT.y - 0.5, { tx: EXIT.x, ty: EXIT.y });
    step(s, 1, rng);
    expect(e.dead).toBe(true); expect(s.lives).toBe(19); expect(s.enemies.length).toBe(0);
  });
});

describe('Zustände: Gift, Netz, Betäubung', () => {
  it('Gift: Schaden pro Sekunde, endet nach Ablauf', () => {
    const s = open();
    const e = foe(s, 5, 2, { poisonT: 0.05, poisonDps: 10, stunT: 9 });
    step(s, 0.03, rng);
    expect(e.hp).toBeCloseTo(99.7); expect(e.poisonDps).toBe(10);
    step(s, 0.03, rng);
    expect(e.hp).toBeCloseTo(99.4); expect(e.poisonDps).toBe(0);
    step(s, 0.03, rng);
    expect(e.hp).toBeCloseTo(99.4);
  });
  it('Gift kann töten (zählt nicht als Heldenkill)', () => {
    const s = open();
    const e = foe(s, 5, 2, { hp: 1, poisonT: 4, poisonDps: 200, reward: 7 });
    step(s, 0.01, rng);
    expect(e.dead).toBe(true); expect(s.gold).toBe(57); expect(s.hero.xp).toBe(7);
  });
  it('Betäubung hält an, Verlangsamung bremst', () => {
    const s = open();
    const a = foe(s, 1, 1, { stunT: 0.24 }), b = foe(s, 1, 1, { slowT: 5, slowF: 0.5 }), c = foe(s, 1, 1);
    for (let i = 0; i < 6; i++) step(s, 0.05, rng);
    const moved = (e: Enemy) => Math.abs(e.x - 1) + Math.abs(e.y - 1);
    expect(moved(a)).toBeCloseTo(0.05, 5); expect(moved(b)).toBeCloseTo(0.15, 5); expect(moved(c)).toBeCloseTo(0.3, 5);
  });
  it('Netzwerfer bremst, Alchemist vergiftet, Katapult trifft Fläche', () => {
    const s = open();
    s.gold = 1000;
    place(s, 4, 3, 'netz'); place(s, 6, 3, 'gift'); place(s, 5, 1, 'katapult');
    const t = foe(s, 5, 3, { hp: 1000, stunT: 99 }), n = foe(s, 5.5, 2.5, { tx: 5, ty: 2, hp: 1000, stunT: 99 });
    for (let i = 0; i < 60; i++) step(s, 1 / 60, rng);
    expect(t.slowT).toBeGreaterThan(1); expect(t.slowF).toBeCloseTo(0.6);
    expect(t.poisonT).toBeGreaterThan(3); expect(t.poisonDps).toBeCloseTo(3 * 1.6);
    // Katapult: Ziel voll, Nachbar 60 %
    expect(n.hp).toBeLessThan(1000);
  });
});

/* Fester Spielverlauf über 12 Wellen */
function autoplay(seed: number, biome: string, hero: HeroKind, waves: number): { s: GameState; log: SimEvent[] } {
  const s = createState(seed, biome, hero), r = rngFrom(seed), log: SimEvent[] = [];
  const spots: Array<[number, number]> = [];
  for (let y = 2; y <= 12; y += 3) for (let x = 0; x < W; x++) spots.push([y % 2 ? W - 1 - x : x, y]);
  let si = 0;
  for (let w = 1; w <= waves && !s.over; w++) {
    while (si < spots.length && s.gold >= 15) { const [x, y] = spots[si]!; place(s, x, y, ORDER[si % 4]); si++; }
    for (const t of s.towers) if (s.gold > 40) upgrade(s, t);
    const order = ['a2', 'str', 'pas', 'a1', 'spd'] as const;
    for (let k = 0; s.hero.sp > 0 && k < 25; k++) skillUp(s, order[k % 5]!);
    startWave(s);
    for (let f = 0; f < 60 * 300 && s.phase === 'wave' && !s.over; f++) {
      useAbility(s, 'a1'); useAbility(s, 'a2');
      log.push(...step(s, 1 / 60, r));
    }
  }
  return { s, log };
}
function summary(s: GameState) {
  return {
    wave: s.wave, phase: s.phase, over: s.over, gold: s.gold, lives: s.lives,
    hero: { lvl: s.hero.lvl, xp: s.hero.xp, sp: s.hero.sp, sk: s.hero.sk },
    towers: s.towers.length, levels: s.towers.reduce((a, t) => a + t.lvl, 0), invested: s.towers.reduce((a, t) => a + t.invested, 0),
  };
}

describe('Deterministischer Spielverlauf', () => {
  it('12 Wellen mit festem Seed: stabile Endwerte', () => {
    const { s, log } = autoplay(2024, 'wald', 'zauberer', 12);
    expect(summary(s)).toMatchInlineSnapshot(`
      {
        "gold": 176,
        "hero": {
          "lvl": 7,
          "sk": {
            "a1": 1,
            "a2": 5,
            "pas": 0,
            "spd": 0,
            "str": 2,
          },
          "sp": 0,
          "xp": 207,
        },
        "invested": 779,
        "levels": 52,
        "lives": 20,
        "over": null,
        "phase": "build",
        "towers": 33,
        "wave": 12,
      }
    `);
    const kills = log.filter((e) => e.type === 'kill').length, leaks = log.filter((e) => e.type === 'leak').length;
    expect({ kills, leaks }).toMatchInlineSnapshot(`
      {
        "kills": 142,
        "leaks": 0,
      }
    `);
  });
  it('gleicher Seed = gleicher Verlauf, auch für alle Helden', () => {
    for (const h of ['zauberer', 'ritter', 'amazone', 'koch'] as HeroKind[]) {
      const a = autoplay(77, 'herbst', h, 12), b = autoplay(77, 'herbst', h, 12);
      expect(summary(a.s)).toEqual(summary(b.s));
      expect(a.log).toEqual(b.log);
      expect(a.s.wave).toBe(12);
    }
  });
});
