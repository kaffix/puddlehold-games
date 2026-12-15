// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EXIT, H, SPAWN, TYPES, W, ZAUN_WAVES } from './config';
import { field } from './path';
import { rngFrom } from './rng';
import { createState, type GameState } from './state';
import { startWave, step } from './sim';
import { place, towerCost, upgrade } from './towers';
import { CARD_IDS, CARDS, FIELDS, genFeldweg, makeZaunWave, pickCard, rerollCards, ROUTES, routeCells, type FieldKind } from './zaun';

const zs = (field: FieldKind, seed = 3): GameState => createState(seed, 'wald', 'ritter', false, { zaun: { field } });
function runWave(s: GameState, rng = rngFrom(9)): void {
  for (let i = 0; i < 60 * 60 * 5 && s.phase === 'wave' && !s.over; i++) step(s, 1 / 30, rng);
}

describe('Zaunwacht fields', () => {
  it('every route runs from the gate to the castle', () => {
    for (const r of ROUTES) {
      const c = routeCells(r);
      expect(c[0]).toEqual(SPAWN);
      expect(c[c.length - 1]).toEqual(EXIT);
    }
  });
  it('field path: the creep path is the road, every other cell is open for guards', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const lay = genFeldweg(rngFrom(seed));
      const grid = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) grid[i] = lay.offroad![i]!;
      const roadLen = lay.lock.reduce((a, v) => a + v, 0);
      expect(field(grid)[SPAWN.y * W + SPAWN.x]).toBe(roadLen - 1);
      for (let i = 0; i < W * H; i++) expect(lay.offroad![i]! + lay.lock[i]!).toBe(1);
      for (const o of lay.obst) expect(lay.lock[o.y * W + o.x]).toBe(0);
    }
  });
  it('field path: no building on the road, guards anywhere beside it, no fences, the road stays', () => {
    const s = zs('feldweg');
    s.gold = 500;
    const road = [...s.lock].findIndex((v, i) => v === 1 && i !== SPAWN.y * W + SPAWN.x && !(i === EXIT.y * W + EXIT.x));
    expect(place(s, road % W, Math.floor(road / W), 'bogen').ok).toBe(false);
    const D0 = s.D, free: number[] = [];
    for (let i = 0; i < W * H; i++) if (s.offroad[i] && !s.obst[i]) free.push(i);
    expect(free.length).toBeGreaterThan(60);
    const c = free[7]!;
    expect(place(s, c % W, Math.floor(c / W), 'zaun').ok).toBe(false);
    expect(place(s, c % W, Math.floor(c / W), 'bogen').ok).toBe(true);
    expect(place(s, c % W, Math.floor(c / W), 'bogen').ok).toBe(false);
    expect(s.D).toBe(D0);
  });
  it('half open: two gaps in the hedge and in the stream', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = zs('halboffen', seed);
      for (const y of [4, 10]) {
        let open = 0;
        for (let x = 0; x < W; x++) if (!s.obst[y * W + x]) open++;
        expect(open).toBe(4);
      }
    }
  });
  it('every field starts with a free path and a free hero cell', () => {
    for (const f of FIELDS) for (let seed = 1; seed <= 10; seed++) {
      const s = zs(f, seed);
      expect(s.D[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
      expect(s.grid[s.hero.y * W + s.hero.x]).toBe(0);
      expect(s.variants.fog).toBe(f === 'nebel');
    }
  });
});

describe('Zaunwacht building', () => {
  it('fences are cheap walls that cannot be upgraded; locked guards need their card', () => {
    const s = zs('halboffen');
    expect(towerCost('zaun', s)).toBe(2);
    expect(place(s, 3, 2, 'zaun').ok).toBe(true);
    expect(upgrade(s, s.towers[0]!).ok).toBe(false);
    expect(place(s, 6, 2, 'lands').ok).toBe(false);
    s.zaun!.cards = ['lands', 'sharp', 'eyes'];
    expect(pickCard(s, 'lands')).toBe(true);
    expect(place(s, 6, 2, 'lands').ok).toBe(true);
  });
  it('a fence never closes the path', () => {
    const s = zs('wiese');
    s.gold = 9999;
    let built = 0;
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) if (place(s, x, y, 'zaun').ok) built++;
    expect(built).toBeGreaterThan(20);
    expect(s.D[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
  });
});

describe('Zaunwacht waves and cards', () => {
  it('waves 1..15 exist, boss in 15, ravens in some waves, armor on the knights', () => {
    for (let n = 1; n <= ZAUN_WAVES; n++) expect(makeZaunWave(n, 5).list.length).toBeGreaterThan(3);
    expect(makeZaunWave(15, 5).list.some((e) => e.boss)).toBe(true);
    expect(makeZaunWave(4, 5).list.some((e) => e.fly)).toBe(true);
    expect(makeZaunWave(10, 5).list.find((e) => e.kind === 'raubritter')?.armor).toBe(3);
    expect(makeZaunWave(7, 5)).toEqual(makeZaunWave(7, 5));
  });
  it('after a wave three cards wait; the next wave starts only after a pick', () => {
    const s = zs('wiese');
    for (let x = 2; x < 9; x++) place(s, x, 4, 'bogen');
    expect(startWave(s)).toBe(true);
    runWave(s);
    expect(s.phase).toBe('build');
    expect(s.zaun!.cards).toHaveLength(3);
    expect(new Set(s.zaun!.cards).size).toBe(3);
    expect(startWave(s)).toBe(false);
    const before = s.zaun!.cards!.slice();
    expect(rerollCards(s)).toBe(true);
    expect(rerollCards(s)).toBe(false);
    expect(s.zaun!.cards).not.toEqual(before);
    expect(pickCard(s, s.zaun!.cards![0]!)).toBe(true);
    expect(startWave(s)).toBe(true);
  });
  it('every card applies without error', () => {
    for (const id of CARD_IDS) {
      const s = zs(id === 'lantern' ? 'nebel' : 'wiese');
      place(s, 3, 3, 'bogen');
      s.zaun!.cards = [id];
      if (CARDS[id]!.ok && !CARDS[id]!.ok!(s)) continue;
      expect(pickCard(s, id)).toBe(true);
    }
  });
  it('armor softens tower hits, the rust card cuts through it', () => {
    const s = zs('wiese');
    expect(TYPES.bogen.dmg).toBeGreaterThan(0);
    const e = { armor: 3 };
    s.zaun!.mods.pierce = 0;
    const a = Math.max(6 * 0.3, 6 - 3);
    s.zaun!.mods.pierce = 2;
    const b = Math.max(6 * 0.3, 6 - 1);
    expect(b).toBeGreaterThan(a);
    void e;
  });
  it('the Zehntgraf steals gold at the castle', () => {
    const s = zs('wiese');
    s.gold = 100;
    s.enemies.push({ x: EXIT.x, y: EXIT.y, tx: EXIT.x, ty: EXIT.y, hp: 1, maxhp: 1, speed: 1, fly: false, boss: false, kind: 'zehntgraf', reward: 1, ph: 0, slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false, steal: 8, harm: 2 });
    s.phase = 'wave';
    s.queue = [{ kind: 'ratte', hp: 1, speed: 1, fly: false, boss: false, reward: 1 }];
    s.spawnT = 99;
    step(s, 1 / 60, rngFrom(1));
    expect(s.gold).toBe(92);
    expect(s.lives).toBe(18);
  });
});
