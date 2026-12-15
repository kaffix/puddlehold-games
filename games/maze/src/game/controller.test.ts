import { describe, expect, it } from 'vitest';
import { createController, STEP, type Controller } from './controller';
import type { SimEvent } from '../logic/state';
import { field } from '../logic/path';

/** Free board so tests do not depend on random obstacles */
function clear(c: Controller): void {
  const s = c.state;
  s.grid.fill(0); s.obst.fill(0); s.D = field(s.grid);
}
function snapshot(c: Controller): string {
  const s = c.state;
  return JSON.stringify({
    gold: s.gold, lives: s.lives, wave: s.wave, phase: s.phase, over: s.over,
    towers: s.towers.map((t) => [t.x, t.y, t.lvl, +t.cd.toFixed(9)]),
    enemies: s.enemies.map((e) => [+e.x.toFixed(9), +e.y.toFixed(9), +e.hp.toFixed(9)]),
    hero: [s.hero.x, s.hero.y, s.hero.lvl, s.hero.xp],
  });
}
function script(c: Controller, frame: number, frames: number): SimEvent[] {
  const all: SimEvent[] = [];
  c.onEvents((ev) => { for (const e of ev) all.push(e); });
  clear(c);
  c.build(2, 3, 'bogen'); c.build(4, 5, 'katapult'); c.build(6, 3, 'gift');
  c.startWave();
  for (let i = 0; i < frames; i++) c.tick(frame);
  return all;
}

describe('Controller: Fixed-Timestep-Loop', () => {
  it('gleicher Startwert und gleiche Eingaben ergeben denselben Verlauf', () => {
    const a = createController({ seed: 42, biome: 'wald' }), b = createController({ seed: 42, biome: 'wald' });
    const ea = script(a, 1 / 60, 1200), eb = script(b, 1 / 60, 1200);
    expect(snapshot(a)).toBe(snapshot(b));
    expect(ea).toEqual(eb);
    expect(a.steps).toBe(1200);
  });
  it('unabhängig von der Bildrate: 30 fps und 60 fps simulieren gleich', () => {
    const a = createController({ seed: 7, biome: 'sand' }), b = createController({ seed: 7, biome: 'sand' });
    script(a, 1 / 60, 600); script(b, 1 / 30, 300);
    expect(a.steps).toBe(600); expect(b.steps).toBe(600);
    expect(snapshot(a)).toBe(snapshot(b));
  });
  it('Tempo multipliziert die Schritte, lange Frames werden begrenzt', () => {
    const c = createController({ seed: 1 });
    c.setSpeed(3);
    expect(c.tick(1 / 60)).toBe(3);
    expect(c.tick(1)).toBe(Math.round(0.05 * 3 / STEP));
    expect(c.cycleSpeed()).toBe(1);
  });
  it('fastForward springt synchron und hält bei Spielende an', () => {
    const c = createController({ seed: 3 });
    clear(c); c.startWave();
    c.fastForward(120);
    expect(c.state.phase).toBe('build');
    expect(c.state.wave).toBe(1);
    c.state.lives = 1; c.startWave(); c.fastForward(200);
    expect(c.state.over).toBe('lose');
    const n = c.steps; c.tick(1 / 60);
    expect(c.steps).toBe(n);
  });
  it('Startwert legt Gebiet und Karte fest', () => {
    const a = createController({ seed: 99 }), b = createController({ seed: 99 });
    expect(a.state.biomeKey).toBe(b.state.biomeKey);
    expect(a.state.obstList).toEqual(b.state.obstList);
  });
});

describe('Controller: Aktionen und Eingabe', () => {
  it('Baumodus: standardmäßig aus, Tippen schickt den Helden statt zu bauen', () => {
    const c = createController({ seed: 5, biome: 'wald' });
    clear(c);
    expect(c.buildMode).toBe(false);
    c.tap(2, 2);
    expect(c.state.towers.length).toBe(0);
    expect(c.state.hero.goal).toEqual({ x: 2, y: 2 });
    c.setBuildKind('katapult');
    expect(c.buildMode).toBe(true);
    c.tap(3, 3);
    expect(c.state.towers.map((t) => t.type)).toEqual(['katapult']);
    c.tap(4, 4); // stays on for several towers
    expect(c.state.towers.length).toBe(2);
    c.setBuildMode(false);
    c.tap(6, 6);
    expect(c.state.towers.length).toBe(2);
    c.setBuildMode(true);
    c.newGame({ seed: 5, biome: 'wald' });
    expect(c.buildMode).toBe(false);
  });
  it('tap: bauen, Turm wählen, abwählen, Held wählen und schicken', () => {
    const c = createController({ seed: 5, biome: 'wald' });
    clear(c);
    c.setBuildMode(true);
    c.tap(2, 2);
    expect(c.state.towers.length).toBe(1);
    c.tap(2, 2);
    expect(c.selection).toEqual({ kind: 'tower', tower: c.state.towers[0] });
    c.tap(3, 3);
    expect(c.selection).toBeNull();
    expect(c.state.towers.length).toBe(1);
    c.tap(5, 7);
    expect(c.selection).toEqual({ kind: 'hero' });
    c.tap(5, 10);
    expect(c.state.hero.goal).toEqual({ x: 5, y: 10 });
    c.fastForward(3);
    expect(c.state.hero.x).toBeCloseTo(5, 3); expect(c.state.hero.y).toBeCloseTo(10, 3);
  });
  it('upgrade/sell wirken auf die Auswahl und melden {ok,err}', () => {
    const c = createController({ seed: 5, biome: 'wald' });
    clear(c);
    expect(c.upgrade()).toEqual({ ok: false, err: null });
    c.build(2, 2, 'bogen');
    c.select({ kind: 'tower', tower: c.state.towers[0]! });
    c.state.gold = 100;
    expect(c.upgrade().ok).toBe(true);
    expect(c.state.towers[0]!.lvl).toBe(2);
    expect(c.sell().ok).toBe(true);
    expect(c.state.towers.length).toBe(0);
    expect(c.selection).toBeNull();
    c.state.gold = 0;
    expect(c.build(3, 3, 'katapult')).toEqual({ ok: false, err: { key: 'err.noGold' } });
  });
  it('Ereignisse aus Aktionen kommen sofort, onChange feuert, Abmelden wirkt', () => {
    const c = createController({ seed: 5, biome: 'wald' });
    clear(c);
    const got: SimEvent[] = []; let changes = 0;
    const off = c.onEvents((ev) => got.push(...ev));
    c.onChange(() => { changes++; });
    c.build(2, 2);
    expect(got).toContainEqual({ type: 'sound', name: 'build' });
    expect(changes).toBe(1);
    off(); c.build(3, 3);
    expect(got.filter((e) => e.type === 'sound' && e.name === 'build').length).toBe(1);
  });
  it('Heldenwahl: ohne Held ist das Feld gesperrt, chooseHero gibt es frei', () => {
    const c = createController({ seed: 5, biome: 'wald', hero: null });
    expect(c.state.picking).toBe(true);
    expect(c.startWave()).toBe(false);
    c.tap(2, 2);
    expect(c.state.towers.length).toBe(0);
    c.chooseHero('koch');
    expect(c.state.hero.kind).toBe('koch');
    expect(c.startWave()).toBe(true);
  });
  it('Fähigkeit F1 nutzt die Abklingzeit', () => {
    const c = createController({ seed: 5, biome: 'wald', hero: 'zauberer' });
    expect(c.ability('a1')).toBe(true);
    expect(c.ability('a1')).toBe(false);
    expect(c.state.hero.cd1).toBeGreaterThan(0);
  });
});

describe('Controller: automatischer Wellenstart', () => {
  const run = (c: Controller, sec: number, dt = 0.1) => { for (let i = 0; i < Math.round(sec / dt); i++) c.tick(dt); };
  it('Countdown 30 s, danach startet die Welle', () => {
    const c = createController({ seed: 3 });
    expect(c.waveCountdown()).toBe(30);
    run(c, 29);
    expect(c.state.wave).toBe(0);
    expect(c.waveCountdown()).toBe(1);
    run(c, 1.2);
    expect(c.state.wave).toBe(1);
    expect(c.state.phase).toBe('wave');
    expect(c.waveCountdown()).toBeNull();
  });
  it('Knopf startet sofort und setzt den Timer zurueck; Welle laeuft: Timer steht', () => {
    const c = createController({ seed: 3 });
    run(c, 20);
    expect(c.waveCountdown()).toBe(10);
    expect(c.startWave()).toBe(true);
    run(c, 5);
    expect(c.state.wave).toBe(1); // no second start during the wave
    expect(c.state.phase).toBe('wave');
    c.fastForward(120);
    expect(c.state.phase).toBe('build');
    expect(c.waveCountdown()).toBe(30);
    run(c, 10);
    expect(c.waveCountdown()).toBe(20);
  });
  it('Tempo aendert den Countdown nicht (Echtzeit)', () => {
    const c = createController({ seed: 3 });
    c.setSpeed(3);
    run(c, 10);
    expect(c.waveCountdown()).toBe(20);
    run(c, 21);
    expect(c.state.wave).toBe(1);
  });
  it('0 = aus', () => {
    const c = createController({ seed: 3, waveIntervalSec: 0 });
    expect(c.waveCountdown()).toBeNull();
    run(c, 200);
    expect(c.state.wave).toBe(0);
  });
  it('eigenes Intervall, Pause bei Heldenwahl und Spielende, kein Autostart im Mehrspieler', () => {
    const c = createController({ seed: 3, waveIntervalSec: 5 });
    run(c, 6);
    expect(c.state.wave).toBe(1);
    const p = createController({ seed: 3, hero: null, waveIntervalSec: 5 });
    expect(p.waveCountdown()).toBeNull();
    run(p, 20);
    expect(p.state.wave).toBe(0);
    p.chooseHero('ritter');
    expect(p.waveCountdown()).toBe(5);
    p.run((s) => { s.over = 'lose'; });
    expect(p.waveCountdown()).toBeNull();
    const m = createController({ seed: 3, mp: true, hero: 'ritter', waveIntervalSec: 5 });
    run(m, 20);
    expect(m.state.wave).toBe(0);
    expect(m.waveCountdown()).toBeNull();
  });
});

