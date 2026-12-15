import { describe, expect, it } from 'vitest';
import { BIOMES, BIOORDER, genMap, setBiome } from './map';
import { field, nextCell, heroPathTo } from './path';
import { EXIT, H, SPAWN, W } from './config';
import { rngFrom } from './rng';

function gridOf(list: { x: number; y: number }[]): Uint8Array {
  const g = new Uint8Array(W * H);
  list.forEach((o) => { g[o.y * W + o.x] = 1; });
  return g;
}

describe('genMap', () => {
  it('800 Zufallskarten sind nie zugebaut', () => {
    for (let s = 1; s <= 800; s++) {
      const k = BIOORDER[s % BIOORDER.length]!;
      const list = genMap(rngFrom(s * 7919), BIOMES[k]!);
      const D = field(gridOf(list));
      expect(D[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
      expect(D[7 * W + 5]).toBeGreaterThanOrEqual(0);
      expect(heroPathTo(gridOf(list), SPAWN.x, SPAWN.y, EXIT.x, EXIT.y)).not.toBeNull();
    }
  });
  it('ist reproduzierbar und hält Tor/Burg/Heldenplatz frei', () => {
    const a = genMap(rngFrom(5), BIOMES.wald!), b = genMap(rngFrom(5), BIOMES.wald!);
    expect(a).toEqual(b);
    for (const o of a) {
      expect(Math.abs(o.x - SPAWN.x) <= 1 && Math.abs(o.y - SPAWN.y) <= 1).toBe(false);
      expect(Math.abs(o.x - EXIT.x) <= 1 && Math.abs(o.y - EXIT.y) <= 1).toBe(false);
      expect(Math.abs(o.x - 5) <= 1 && Math.abs(o.y - 7) <= 1).toBe(false);
    }
  });
  it('setBiome liefert Karte und Lookup', () => {
    const r = setBiome('sand', 3, rngFrom);
    expect(r.biome.name).toBe('Sandgebiet');
    for (const o of r.obst) expect(r.obstMap[o.y * W + o.x]).toBe(o.t);
  });
});

describe('path', () => {
  it('field auf leerer Karte = Manhattan-Abstand zur Burg', () => {
    const D = field(new Uint8Array(W * H));
    expect(D[EXIT.y * W + EXIT.x]).toBe(0);
    expect(D[0]).toBe(EXIT.x + EXIT.y);
  });
  it('nextCell läuft in Burg und endet dort', () => {
    const D = field(new Uint8Array(W * H));
    let c: { x: number; y: number } | null = { x: SPAWN.x, y: SPAWN.y };
    let steps = 0;
    for (;;) { const n = nextCell(D, c.x, c.y); if (!n) break; c = n; steps++; }
    expect(c).toEqual(EXIT);
    expect(steps).toBe(D[SPAWN.y * W + SPAWN.x]);
  });
  it('heroPathTo: Wand und Unerreichbares geben null', () => {
    const g = new Uint8Array(W * H);
    g[3 * W + 3] = 1;
    expect(heroPathTo(g, 5, 7, 3, 3)).toBeNull();
    for (let y = 0; y < H; y++) g[y * W + 8] = 1;
    expect(heroPathTo(g, 5, 7, 10, 7)).toBeNull();
    expect(heroPathTo(g, 5, 7, 5, 9)!.length).toBe(2);
  });
});
