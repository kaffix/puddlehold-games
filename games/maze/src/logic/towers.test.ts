import { tr } from '../ui/i18n';
import type { TextRef } from './state';
import { describe, expect, it } from 'vitest';
import { EXIT, SPAWN, TMAX, TYPES, W, type TowerKind } from './config';
import { field } from './path';
import { createState, type GameState } from './state';
import { cdOf, dmgOf, place, plinthTier, rangeOf, sell, sellValue, splashOf, netFactor, tierColor, towerAt, upCost, upgrade } from './towers';

/** Leere Karte ohne Hindernisse, viel Gold */
function open(gold = 10000): GameState {
  const s = createState(1, 'wald', 'zauberer');
  s.grid.fill(0); s.obst.fill(0); s.D = field(s.grid); s.gold = gold; s.events = [];
  return s;
}
const errs = (s: GameState) => s.events.filter((e) => e.type === 'msg' && e.error).map((e) => tr((e as { text: TextRef }).text));

describe('Turmwerte je Stufe', () => {
  it('Schaden, Reichweite, Abklingzeit, Kosten', () => {
    const s = open();
    for (const k of Object.keys(TYPES) as TowerKind[]) {
      for (let l = 1; l <= TMAX; l++) {
        const t = { x: 0, y: 14, type: k, lvl: l, cd: 0, invested: 0 };
        expect(dmgOf(s, t)).toBeCloseTo(TYPES[k].dmg * Math.pow(1.3, l - 1), 10);
        expect(rangeOf(s, t)).toBeCloseTo(TYPES[k].range + 0.06 * (l - 1), 10);
        expect(cdOf(t)).toBeCloseTo(TYPES[k].cd * Math.pow(0.96, l - 1), 10);
        expect(upCost(t)).toBe(Math.round(TYPES[k].cost * 0.9 * l));
      }
    }
    expect(upCost({ type: 'bogen', lvl: 1 })).toBe(7);
    expect(upCost({ type: 'katapult', lvl: 3 })).toBe(41);
    expect(sellValue({ invested: 15 })).toBe(10);
    expect(splashOf(1)).toBeCloseTo(0.95); expect(splashOf(10)).toBeCloseTo(1.31);
    expect(netFactor(1)).toBeCloseTo(0.6); expect(netFactor(10)).toBeCloseTo(0.33);
  });
  it('Aufwerten bis Stufe 10, Sockel Stein/Bronze/Silber/Gold', () => {
    const s = open();
    place(s, 3, 3, 'bogen');
    const t = towerAt(s, 3, 3)!;
    let invested = 8;
    const tiers: number[] = [plinthTier(1)];
    for (let l = 1; l < TMAX; l++) { invested += upCost(t); expect(upgrade(s, t).ok).toBe(true); tiers.push(plinthTier(t.lvl)); }
    expect(t.lvl).toBe(10); expect(t.invested).toBe(invested); expect(invested).toBe(332);
    expect(upgrade(s, t).ok).toBe(false); expect(t.lvl).toBe(10);
    expect(tiers).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3]);
    expect([1, 4, 7, 10].map(tierColor)).toEqual(['#4a463e', '#b8864a', '#c9d1d9', '#f0c867']);
    expect(s.gold).toBe(10000 - invested);
  });
  it('Aufwerten ohne Gold scheitert', () => {
    const s = open(14);
    place(s, 3, 3, 'bogen');
    expect(upgrade(s, s.towers[0]!).ok).toBe(false);
    expect(errs(s)).toEqual(['Zu wenig Gold für die Aufwertung.']);
  });
  it('Verkaufen: 70 % abgerundet, Feld wird frei', () => {
    const s = open();
    place(s, 3, 3, 'katapult'); upgrade(s, s.towers[0]!);
    const g = s.gold;
    expect(sell(s, s.towers[0]!).ok).toBe(true);
    expect(s.gold).toBe(g + Math.floor((15 + 14) * 0.7));
    expect(s.grid[3 * W + 3]).toBe(0); expect(s.towers.length).toBe(0);
    expect(s.D).toEqual(field(s.grid));
  });
});

describe('Bauen', () => {
  it('Kosten und Ablehnungen', () => {
    const s = createState(1, 'wald', 'zauberer');
    s.events = [];
    const ob = s.obstList[0]!;
    expect(place(s, SPAWN.x, SPAWN.y).ok).toBe(false);
    expect(place(s, EXIT.x, EXIT.y).ok).toBe(false);
    expect(place(s, ob.x, ob.y).ok).toBe(false);
    expect(place(s, 5, 7).ok).toBe(false);
    expect(errs(s)).toEqual(['Tor und Burg bleiben frei.', 'Tor und Burg bleiben frei.', 'Hier kann man nicht bauen.', 'Dort steht dein Held.']);
  });
  it('Gold reicht nicht, besetztes Feld still abgelehnt', () => {
    const s = open(20);
    expect(place(s, 2, 2, 'katapult').ok).toBe(true);
    expect(s.gold).toBe(5);
    expect(place(s, 2, 4, 'bogen').ok).toBe(false);
    expect(place(s, 2, 2, 'bogen')).toEqual({ ok: false, err: null });
    expect(errs(s)).toEqual(['Zu wenig Gold.']);
  });
  it('nicht auf einen laufenden Gegner, fliegende stören nicht', () => {
    const s = open();
    s.enemies.push({ x: 3.4, y: 4, tx: 4, ty: 4, hp: 1, maxhp: 1, speed: 1, fly: false, boss: false, kind: 'bettler', reward: 1, ph: 0, slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false });
    s.enemies.push({ x: 7, y: 7, tx: 7, ty: 7, hp: 1, maxhp: 1, speed: 1, fly: true, boss: false, kind: 'rabe', reward: 1, ph: 0, slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false });
    expect(place(s, 3, 4).ok).toBe(false);
    expect(place(s, 4, 4).ok).toBe(false);
    expect(place(s, 7, 7).ok).toBe(true);
  });
});

describe('Regel: nie komplett zubauen', () => {
  it('eine Reihe darf nicht ganz geschlossen werden', () => {
    const s = open();
    for (let x = 0; x < W - 1; x++) expect(place(s, x, 5).ok).toBe(true);
    const gold = s.gold, D = s.D;
    expect(place(s, W - 1, 5).ok).toBe(false);
    expect(errs(s)).toEqual(['Der Weg darf nicht komplett blockiert werden.']);
    expect(s.grid[5 * W + W - 1]).toBe(0); expect(s.gold).toBe(gold); expect(s.D).toBe(D); expect(s.towers.length).toBe(W - 1);
    expect(s.D[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
  });
  it('kein Gegner darf eingesperrt werden, auch wenn das Tor frei bleibt', () => {
    const s = open();
    // Ecke oben rechts: (10,0) nur über (9,0) und (10,1) erreichbar
    s.enemies.push({ x: 10, y: 0, tx: 10, ty: 0, hp: 1, maxhp: 1, speed: 1, fly: false, boss: false, kind: 'bettler', reward: 1, ph: 0, slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false });
    expect(place(s, 9, 0).ok).toBe(true);
    expect(place(s, 10, 1).ok).toBe(false);
    expect(errs(s)).toEqual(['Der Weg darf nicht komplett blockiert werden.']);
    s.enemies[0]!.dead = true;
    expect(place(s, 10, 1).ok).toBe(true);
  });
  it('zufällige Bauversuche lassen immer einen Weg', () => {
    const s = createState(42, 'winter', 'ritter');
    s.gold = 1e6;
    for (let i = 0; i < 400; i++) place(s, (i * 7) % W, (i * 5 + (i >> 3)) % 15, 'netz');
    expect(field(s.grid)[SPAWN.y * W + SPAWN.x]).toBeGreaterThan(0);
    expect(s.towers.length).toBeGreaterThan(30);
  });
});
