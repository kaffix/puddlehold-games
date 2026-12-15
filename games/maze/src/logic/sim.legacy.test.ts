/*
 * Abgleich mit dem Original: reference/legacy.html wird ohne Browser (node:vm, DOM als Attrappe) geladen
 * und mit demselben Drehbuch gespielt wie die neue Simulation. Alle Zahlen müssen exakt gleich sein.
 */
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ORDER, type HeroKind, type TowerKind } from './config';
import { rngFrom } from './rng';
import { createState, type GameState, type SkillKey } from './state';
import { place, upgrade } from './towers';
import { setGoal, skillUp, useAbility } from './hero';
import { startWave, step } from './sim';
import { buySend } from './shop';
import { oppSends } from './waves';

const LEGACY = new URL('../../reference/legacy.html', import.meta.url);

/* Allesfresser-Attrappe für DOM, Canvas usw. */
function stub(): unknown {
  const cache = new Map<PropertyKey, unknown>();
  return new Proxy(function () { /* leer */ }, {
    get(_t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'then') return undefined;
      if (!cache.has(k)) cache.set(k, stub());
      return cache.get(k);
    },
    set(_t, k, v) { cache.set(k, v); return true; },
    apply() { return stub(); },
    construct() { return stub() as object; },
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Legacy = any;
function loadLegacy(): Legacy {
  const html = readFileSync(LEGACY, 'utf8');
  const a = html.indexOf("(function(){\n'use strict';");
  const end = html.lastIndexOf('})();', html.indexOf('</script>', a));
  const expose = "window.__dbg={get S(){return S;},set MP(v){MP=v;},newGame:newGame,choose:choose,place:place,upgrade:upgrade,sell:sell,skillUp:skillUp,setGoal:setGoal,useAbility:useAbility,startWave:startWave,step:step,buySend:buySend};\n";
  const src = html.slice(a, end) + expose + '})();';
  const ctx: any = {
    document: stub(), navigator: stub(), location: { hash: '', search: '', href: '' },
    localStorage: { getItem: () => null, setItem: () => undefined },
    requestAnimationFrame: () => 0, setTimeout: () => 0, clearTimeout: () => undefined,
    setInterval: () => 0, clearInterval: () => undefined, console,
    addEventListener: () => undefined, devicePixelRatio: 1,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.__dbg;
}

/* Gemeinsame Schnittstelle, damit dasselbe Drehbuch beide Fassungen spielt */
interface Api {
  S(): any;
  place(x: number, y: number, k: TowerKind): void;
  upgrade(i: number): void;
  skillUp(k: SkillKey): void;
  ability(slot: 'a1' | 'a2'): void;
  goal(x: number, y: number): void;
  start(): void;
  step(dt: number): void;
  buy?(k: string): void;
}

function legacyApi(L: Legacy, seed: number, biome: string, hero: HeroKind, mp?: { oppOrder: () => any }): Api {
  L.newGame(seed, biome);
  if (mp) {
    L.MP = { started: true, ready: 0, rooms: [], result: null, leftT: 0, lastSend: 0, opp: { get order() { return mp.oppOrder(); } } };
    L.S.income = 0; L.S.order = { w: 1, c: {} };
  }
  L.choose(hero);
  return {
    S: () => L.S,
    place: (x, y, k) => { L.S.build = k; L.place(x, y); },
    upgrade: (i) => { L.S.sel = L.S.towers[i]; L.upgrade(); L.S.sel = null; },
    skillUp: (k) => L.skillUp(k),
    ability: (slot) => L.useAbility(slot),
    goal: (x, y) => L.setGoal(x, y),
    start: () => L.startWave(),
    step: (dt) => L.step(dt),
    buy: (k) => L.buySend(k),
  };
}
function newApi(seed: number, biome: string, hero: HeroKind, mp?: { oppOrder: () => any }): Api {
  const s: GameState = createState(seed, biome, hero, !!mp);
  const rng = rngFrom(99);
  return {
    S: () => s,
    place: (x, y, k) => { place(s, x, y, k); },
    upgrade: (i) => { const t = s.towers[i]; if (t) upgrade(s, t); },
    skillUp: (k) => { skillUp(s, k); },
    ability: (slot) => { useAbility(s, slot); },
    goal: (x, y) => { setGoal(s, x, y); },
    start: () => { startWave(s, mp ? oppSends(s.wave + 1, mp.oppOrder()) : []); },
    step: (dt) => { step(s, dt, rng); },
    buy: (k) => { buySend(s, k); },
  };
}

let curWave = 0;
const SK: SkillKey[] = ['a2', 'pas', 'str', 'a1', 'spd', 'a2', 'pas', 'str', 'a1', 'spd'];
const CELLS: Array<[number, number]> = [];
for (let y = 2; y <= 12; y += 2) for (let x = 0; x <= 10; x++) CELLS.push([(y % 4 === 2 ? x : 10 - x), y]);

/** Drehbuch: bauen, aufwerten, Fähigkeiten, Held bewegen, Wellen spielen; liefert Messpunkte */
function play(api: Api, waves: number, shop = false, build = true): unknown[] {
  const out: unknown[] = [];
  let ci = 0, n = 0;
  const snap = (tag: string) => {
    const S = api.S(), h = S.hero;
    out.push([tag, S.wave, S.phase, S.over, S.gold, S.lives, S.income || 0, h.lvl, h.xp, h.sp, h.x, h.y, h.cd1, h.cd2, h.rageT,
      JSON.stringify(h.sk), S.towers.map((t: any) => [t.x, t.y, t.type, t.lvl, t.invested, t.cd]),
      S.enemies.map((e: any) => [e.kind, e.x, e.y, e.hp, e.slowT, e.slowF, e.poisonT, e.poisonDps, e.stunT]),
      S.shots.length, Array.from(S.grid as Uint8Array).join('')]);
  };
  for (let w = 1; w <= waves; w++) {
    const S = api.S();
    if (S.over) break;
    for (let k = 0; k < 4; k++) {
      if (build && S.gold >= 20 && ci < CELLS.length) { const c = CELLS[ci++]!; api.place(c[0], c[1], ORDER[(ci + w) % 4]!); }
    }
    for (let i = 0; i < S.towers.length && S.gold > 60; i++) api.upgrade(i);
    while (S.hero.sp > 0 && n < 60) { api.skillUp(SK[n % SK.length]!); n++; if (S.hero.sp > 0 && n % SK.length === 0) break; }
    if (shop) { api.buy!('bettler'); api.buy!('rabe'); api.buy!('bettler'); }
    if (w === 3) api.goal(5, 4);
    if (w === 7) api.goal(3, 9);
    curWave = w;
    api.start();
    snap('start' + w);
    for (let f = 0; f < 60 * 400 && S.phase === 'wave' && !S.over; f++) {
      if (f % 7 === 0) api.ability('a1');
      if (f % 11 === 0) api.ability('a2');
      api.step(f % 3 === 0 ? 1 / 60 : 0.021);
      if (f % 450 === 0) snap('w' + w + 'f' + f);
    }
    snap('end' + w);
  }
  return out;
}

describe.skipIf(!existsSync(LEGACY))('Abgleich mit reference/legacy.html', () => {
  const L = loadLegacy();
  const cases: Array<[number, string, HeroKind]> = [[7, 'wald', 'zauberer'], [11, 'winter', 'ritter'], [3, 'sand', 'amazone'], [5, 'herbst', 'koch'], [21, 'wasser', 'ritter']];
  for (const [seed, biome, hero] of cases) {
    // From wave 9 on classic Maze deviates on purpose (Revision 11.11.2026, ZAU-16: lighter traders and first boss)
    it(`Einzelspieler ${hero} / ${biome} / Seed ${seed}: 8 Wellen identisch`, () => {
      const a = play(legacyApi(L, seed, biome, hero), 8);
      const b = play(newApi(seed, biome, hero), 8);
      expect(b.length).toBe(a.length);
      for (let i = 0; i < a.length; i++) expect(b[i]).toEqual(a[i]);
    });
  }
  it('ohne Türme: Lecks, Bossleck und Niederlage identisch', () => {
    const a = play(legacyApi(L, 13, 'wald', 'koch'), 30, false, false);
    const b = play(newApi(13, 'wald', 'koch'), 30, false, false);
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) expect(b[i]).toEqual(a[i]);
    expect((b[b.length - 1] as unknown[])[3]).toBe('lose');
  });
  it('Mehrspieler: Shop, Einkommen und gemischte Wellen identisch', () => {
    const oppOrder = () => ({ w: curWave, c: { raeuber: 3, rabe: 2, hauptmann: 9 } });
    const la = legacyApi(L, 9, 'sand', 'koch', { oppOrder });
    const na = newApi(9, 'sand', 'koch', { oppOrder });
    const a = play(la, 8, true), b = play(na, 8, true);
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) expect(b[i]).toEqual(a[i]);
  });
});
