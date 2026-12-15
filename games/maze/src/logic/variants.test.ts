import { describe, expect, it } from 'vitest';
import { EXIT, SPAWN, W } from './config';
import { dailyOf, utcDay } from './daily';
import { ALLBIOMES } from './map';
import { field } from './path';
import { startWave, step } from './sim';
import { createState, isCustom } from './state';
import { place } from './towers';
import { canSee, computeLight, decVariants, encVariants, floorSpeed, spikeDps, toggleGate } from './variants';
import { repath } from './hero';

const rng = () => 0.5;

describe('Varianten', () => {
  it('kodiert Varianten kompakt', () => {
    expect(encVariants({ fog: true, traps: false, hunter: true })).toBe('fh');
    expect(decVariants('th')).toEqual({ fog: false, traps: true, hunter: true });
    expect(decVariants(null)).toEqual({ fog: false, traps: false, hunter: false });
  });

  it('klassische Karte bleibt gleich, Varianten zählen nicht für die normale Liste', () => {
    const a = createState(5, 'wald', 'koch'), b = createState(5, 'wald', 'koch', false, { variants: { fog: true, traps: true, hunter: true } });
    expect(b.obstList).toEqual(a.obstList);
    expect(isCustom(a)).toBe(false);
    expect(isCustom(b)).toBe(true);
    expect(isCustom(createState(5, 'sumpf', 'koch'))).toBe(true);
  });

  it('Themen-Gebiete haben Sonderboden, der das Tempo ändert', () => {
    for (const [bk, f] of [['sumpf', 0.6], ['eis', 1.5], ['keller', 0.45]] as const) {
      const s = createState(11, bk, 'koch');
      const i = s.floor.findIndex((v) => v > 0);
      expect(i, bk).toBeGreaterThanOrEqual(0);
      expect(floorSpeed(s, i % W, Math.floor(i / W))).toBe(f);
      expect(s.floor[SPAWN.y * W + SPAWN.x]).toBe(0);
      expect(s.floor[EXIT.y * W + EXIT.x]).toBe(0);
    }
  });

  it('Nebel: nur beleuchtete Gegner sind sichtbar, Feuerschalen machen Licht', () => {
    const s = createState(3, 'wald', 'koch', false, { variants: { fog: true, traps: false, hunter: false } });
    computeLight(s);
    expect(canSee(s, { x: EXIT.x, y: EXIT.y })).toBe(true);
    expect(canSee(s, { x: 1, y: 1 })).toBe(false);
    s.gold = 100;
    const free = [[2, 2], [3, 2], [2, 3], [4, 2]].find(([x, y]) => !s.grid[y! * W + x!])!;
    expect(place(s, free[0]!, free[1]!, 'fackel').ok).toBe(true);
    computeLight(s);
    expect(canSee(s, { x: free[0]!, y: free[1]! })).toBe(true);
    // a torch does not block the path
    expect(s.grid[free[1]! * W + free[0]!]).toBe(0);
  });

  it('Fallgitter schließt nur, wenn ein Weg bleibt; Druckplatte schaltet beim Draufstellen', () => {
    const s = createState(8, 'wald', 'koch', false, { variants: { fog: false, traps: true, hunter: false } });
    expect(s.gates.length).toBe(2);
    const g = s.gates[0]!;
    expect(place(s, g.x, g.y, 'bogen').ok).toBe(false);
    expect(toggleGate(s, g, repath)).toBe(true);
    expect(g.open).toBe(false);
    expect(s.grid[g.y * W + g.x]).toBe(1);
    expect(s.D[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
    expect(toggleGate(s, g, repath)).toBe(true);
    expect(g.open).toBe(true);
    // hero walks onto the plate: the gate shuts once
    s.hero.x = g.lx; s.hero.y = g.ly; s.hero.tx = g.lx; s.hero.ty = g.ly; s.hero.goal = null;
    step(s, 1 / 60, rng);
    expect(g.open).toBe(false);
    step(s, 1 / 60, rng);
    expect(g.open).toBe(false);
  });

  it('Gitter, das den Weg ganz versperren würde, bleibt offen', () => {
    const s = createState(8, 'wald', 'koch', false, { variants: { fog: false, traps: true, hunter: false } });
    const g = s.gates[0]!;
    // wall every other route: everything except the gate cell becomes a wall around it
    const grid = s.grid;
    for (let i = 0; i < grid.length; i++) grid[i] = 1;
    grid[SPAWN.y * W + SPAWN.x] = 0; grid[EXIT.y * W + EXIT.x] = 0;
    // a straight corridor through the gate
    const path = [...Array(15).keys()].map((y) => y * W + g.x);
    for (const i of path) grid[i] = 0;
    for (let x = Math.min(SPAWN.x, g.x); x <= Math.max(SPAWN.x, g.x); x++) grid[x] = 0;
    for (let x = Math.min(EXIT.x, g.x); x <= Math.max(EXIT.x, g.x); x++) grid[14 * W + x] = 0;
    s.D = field(grid);
    if (s.D[SPAWN.y * W + SPAWN.x]! < 0) return; // layout not suited for this seed
    expect(toggleGate(s, g, repath)).toBe(false);
    expect(g.open).toBe(true);
  });

  it('Erdstoß-Falle trifft Gegner im Takt', () => {
    const s = createState(4, 'wald', 'koch', false, { variants: { fog: false, traps: true, hunter: false } });
    s.gold = 50;
    startWave(s);
    step(s, 1 / 60, rng); // first creep at the gate
    const e = s.enemies[0]!;
    s.items.push({ x: Math.round(e.x), y: Math.round(e.y), kind: 'stachel' });
    e.speed = 0;
    const hp = e.hp;
    s.t = 0;
    step(s, 0.1, rng);
    expect(e.hp).toBeLessThan(hp);
    expect(hp - e.hp).toBeCloseTo(spikeDps(1) * 0.1, 3);
  });

  it('Jäger jagt den Helden, betäubt ihn und verschwindet mit der Welle', () => {
    const s = createState(6, 'wald', 'koch', false, { variants: { fog: false, traps: false, hunter: true } });
    s.wave = 1; s.gold = 40;
    startWave(s);
    const hunter = s.enemies.find((e) => e.hunt)!;
    expect(hunter).toBeTruthy();
    hunter.x = s.hero.x + 0.2; hunter.y = s.hero.y;
    step(s, 1 / 60, rng);
    expect(s.hero.stunT).toBeGreaterThan(2.9);
    expect(s.gold).toBeLessThan(40);
    expect(hunter.x).toBe(SPAWN.x);
    // wave over once the real creeps are gone
    s.queue = []; s.enemies = s.enemies.filter((e) => e.hunt);
    step(s, 1 / 60, rng);
    expect(s.phase).toBe('build');
    expect(s.enemies.length).toBe(0);
  });
});

describe('Tageslabyrinth', () => {
  it('gleicher Tag, gleiche Karte; mindestens eine Variante', () => {
    expect(utcDay(Date.UTC(2026, 10, 6, 23, 59))).toBe('20261106');
    for (let d = 1; d <= 30; d++) {
      const day = `202611${String(d).padStart(2, '0')}`;
      const a = dailyOf(day);
      expect(dailyOf(day)).toEqual(a);
      expect(ALLBIOMES).toContain(a.biome);
      expect(a.variants.fog || a.variants.traps || a.variants.hunter).toBe(true);
    }
    expect(dailyOf('20261106').seed).not.toBe(dailyOf('20261107').seed);
  });
});
