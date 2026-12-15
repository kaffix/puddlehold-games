import { describe, expect, it } from 'vitest';
import { buildPresence, clearPresence, decEnemies, decTowers, encEnemies, encTowers, matchesPresence, MAX_ENEMIES, MAX_TOWERS } from './protocol';

describe('protocol', () => {
  it('Tuerme: hin und zurueck', () => {
    const t = [{ x: 0, y: 0, type: 'bogen', lvl: 1 }, { x: 35, y: 20, type: 'gift', lvl: 12 }, { x: 10, y: 11, type: 'netz', lvl: 3 }];
    const s = encTowers(t);
    expect(s).toBe('00' + '01' + 'z' + 'k' + '3a' + 'ab' + '2' + '3');
    expect(decTowers(s)).toEqual([{ x: 0, y: 0, type: 0, lvl: 1 }, { x: 35, y: 20, type: 3, lvl: 10 }, { x: 10, y: 11, type: 2, lvl: 3 }]);
  });
  it('Gegner: Rundung, Klemmung, Art', () => {
    const s = encEnemies([{ x: 1, y: 1 }, { x: 99, y: -5, boss: true }, { x: 2.0, y: 4.6, fly: true }]);
    const d = decEnemies(s);
    expect(d.map((e) => e.kind)).toEqual(['n', 'b', 'f']);
    expect(d[0].x).toBeCloseTo(1); expect(d[0].y).toBeCloseTo(2 / 2.3);
    expect(d[1]).toEqual({ x: 35 / 3, y: 0, kind: 'b' });
  });
  it('leer und voll', () => {
    expect(encTowers([])).toBe(''); expect(encEnemies([])).toBe('');
    expect(decTowers('')).toEqual([]); expect(decEnemies(undefined)).toEqual([]);
    const tw = Array.from({ length: 200 }, () => ({ x: 1, y: 2, type: 'netz', lvl: 2 }));
    expect(encTowers(tw).length).toBe(MAX_TOWERS * 4);
    expect(decTowers(encTowers(tw))).toHaveLength(MAX_TOWERS);
    const en = Array.from({ length: 200 }, () => ({ x: 1, y: 1 }));
    expect(encEnemies(en).length).toBe(MAX_ENEMIES * 3);
    expect(decEnemies(encEnemies(en))).toHaveLength(MAX_ENEMIES);
  });
  it('Presence v:1', () => {
    const base = { hero: { kind: 'ritter', lvl: 2 }, picking: false, wave: 3, phase: 'build', lives: 5, gold: 40, order: { w: 4, c: {} }, towers: [], enemies: [], maxWave: 3 };
    expect(buildPresence('guest', 'ABC', null, null)).toEqual({ v: 1, role: 'guest', code: 'ABC' });
    const h = buildPresence('host', 'ABC', { seed: 7, biome: 'wald' }, base, 4);
    expect(h).toMatchObject({ v: 1, seed: 7, biome: 'wald', hero: 'ritter', hl: 2, ready: 4, inc: 0, tw: '', en: '', lost: false, done: true });
    expect(buildPresence('host', 'A', { seed: 1, biome: 'x' }, { ...base, picking: true, lives: 0 }).hero).toBe('');
    expect(buildPresence('host', 'A', null, { ...base, over: 'lose' }).lost).toBe(true);
    expect(matchesPresence(h, 'host', 'ABC')).toBe(true);
    expect(matchesPresence(h, 'guest', 'ABC')).toBe(false);
    expect(Object.values(clearPresence()).every((v) => v === null)).toBe(true);
  });
});
