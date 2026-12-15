import { describe, expect, it } from 'vitest';
import { makeWave, mixWave, oppSends, spawnGap, tierKind, titleOf, waveKind } from './waves';
import { CREEPS, SENDS, TIERS, sendCost } from './config';

describe('Wellenart', () => {
  it('jede 5. Welle fliegt (Rabe), jede 10. ist Boss', () => {
    for (let n = 1; n <= 40; n++) {
      const k = waveKind(n);
      if (n % 10 === 0) expect(CREEPS[k]!.boss).toBe(1);
      else if (n % 5 === 0) expect(k).toBe('rabe');
      else { expect(CREEPS[k]!.fly).toBeUndefined(); expect(CREEPS[k]!.boss).toBeUndefined(); }
    }
    expect(waveKind(10)).toBe('boss1');
    expect(waveKind(20)).toBe('boss2');
    expect(waveKind(30)).toBe('boss3');
    expect(waveKind(40)).toBe('boss3');
  });
});

describe('Tier-Zuordnung', () => {
  it('Grenzen der Stufen', () => {
    const exp: Array<[number, string]> = [[1, 'bettler'], [4, 'bettler'], [5, 'raeuber'], [8, 'raeuber'], [9, 'haendler'], [12, 'haendler'], [13, 'soldat'], [16, 'soldat'], [17, 'krieger'], [20, 'krieger'], [21, 'ritter'], [25, 'ritter'], [26, 'hauptmann'], [30, 'hauptmann']];
    for (const [n, k] of exp) expect(tierKind(n)).toBe(k);
    expect(TIERS.length).toBe(7);
  });
});

describe('makeWave', () => {
  it('Normale Welle: Anzahl und Werte', () => {
    const w = makeWave(1);
    expect(w.kind).toBe('bettler');
    expect(w.list.length).toBe(12);
    expect(w.list[0]!.hp).toBeCloseTo(18 * 0.8);
    expect(w.list[0]!.reward).toBe(Math.max(1, Math.round((2 + 1 / 8) * 1)));
    expect(w.title).toBe('Hungrige Bettler');
  });
  it('Rabenwelle fliegt, Anzahl 8+n/5', () => {
    const w = makeWave(15);
    expect(w.list.length).toBe(8 + 3);
    expect(w.list.every((e) => e.fly && !e.boss)).toBe(true);
  });
  it('Bosswelle: 1 Boss + 10 Begleiter der Stufe', () => {
    const w = makeWave(20);
    expect(w.list.length).toBe(11);
    expect(w.list[0]).toMatchObject({ kind: 'boss2', boss: true, reward: 50 });
    expect(w.list[1]!.kind).toBe('krieger');
  });
  it('Biom ändert nur den Titel', () => {
    expect(titleOf('rabe', 'sand')).toBe('Kreisende Geier');
    expect(makeWave(1, 'winter').title).toBe('Frierende Holzfäller');
  });
});

describe('Mehrspieler', () => {
  it('oppSends beachtet Welle und Limit', () => {
    expect(oppSends(3, { w: 2, c: { bettler: 3 } })).toEqual([]);
    const l = oppSends(3, { w: 3, c: { hauptmann: 99, xyz: 4 } });
    expect(l.length).toBe(2);
    expect(l[0]!.sent).toBe(true);
  });
  it('mixWave mischt abwechselnd, sendCost und spawnGap', () => {
    const a = makeWave(1).list.slice(0, 2), b = makeWave(5).list.slice(0, 2);
    expect(mixWave(a, b).length).toBe(4);
    expect(sendCost(SENDS[0]!, 1)).toBe(4);
    expect(sendCost(SENDS[0]!, 11)).toBe(Math.round(4 * 2.2));
    expect(spawnGap(a[0]!)).toBeCloseTo(0.83, 1);
  });
});

describe('waveHp growth', () => {
  it('keeps the original 1.21^n up to wave 12 and grows slower afterwards', async () => {
    const { waveHp, HP_GROWTH, HP_GROWTH_LATE, HP_LATE_FROM } = await import('./waves');
    for (let n = 1; n <= HP_LATE_FROM; n++) expect(waveHp(n)).toBeCloseTo(18 * Math.pow(1.21, n - 1), 9);
    expect(HP_GROWTH_LATE).toBeLessThan(HP_GROWTH);
    for (let n = HP_LATE_FROM; n < 30; n++) expect(waveHp(n + 1)).toBeGreaterThan(waveHp(n)); // still strictly rising
    expect(waveHp(30) / waveHp(12)).toBeCloseTo(Math.pow(HP_GROWTH_LATE, 18), 6);
  });
});

describe('late wave totals', () => {
  it('rise smoothly from wave 13 on, without jumps when a new creep kind arrives', async () => {
    const { makeWave, waveKind, PACK_FROM } = await import('./waves');
    const total = (n: number) => makeWave(n).list.reduce((a, e) => a + e.hp, 0);
    let prev = 0;
    for (let n = PACK_FROM; n <= 29; n++) {
      if (waveKind(n) === 'rabe' || n % 10 === 0) continue;
      const t = total(n);
      if (prev) expect(t / prev).toBeLessThan(1.35); // two plain waves apart at most (around a raven or boss wave)
      prev = t;
    }
    // a boss stays the strongest creep of its wave
    const w = makeWave(30), boss = w.list.find((e) => e.boss)!;
    expect(w.list.every((e) => e === boss || e.hp < boss.hp)).toBe(true);
  });

  it('keeps waves 1 to 8 unchanged, wave 9 no longer triples the hp (ZAU-16)', async () => {
    const { makeWave, waveHp } = await import('./waves');
    expect(makeWave(8).list[0]!.hp).toBeCloseTo(waveHp(8) * 0.6, 9); // Räuber
    const tot = (n: number): number => makeWave(n).list.reduce((a, e) => a + e.hp, 0);
    expect(tot(9) / tot(8)).toBeLessThan(1.6);
    expect(tot(10) / tot(9)).toBeLessThan(2);
  });
});
