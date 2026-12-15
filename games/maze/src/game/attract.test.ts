import { describe, expect, it } from 'vitest';
import { createController } from './controller';
import { createAttract, demoFits } from './attract';

describe('menu demo', () => {
  it('runs quietly on the board and restores the original pristine state', () => {
    const c = createController({ seed: 31, biome: 'wald', hero: null });
    const sounds: string[] = [];
    c.onEvents((ev) => { for (const e of ev) if (e.type === 'sound' || e.type === 'msg') sounds.push(e.type); });
    const a = createAttract(c, () => true);
    a.sync(true);
    expect(a.active).toBe(true);
    for (let i = 0; i < 60 * 40; i++) c.tick(1 / 60);
    expect(c.state.towers.length).toBeGreaterThan(3);
    expect(c.state.wave).toBeGreaterThan(0);
    expect(sounds).toEqual([]);
    a.sync(false);
    expect(a.active).toBe(false);
    expect(c.state.seed).toBe(31);
    expect(c.state.towers.length).toBe(0);
    expect(c.state.picking).toBe(true);
  });

  it('leaves a running game alone', () => {
    const c = createController({ seed: 5, biome: 'wald', hero: 'ritter' });
    c.build(3, 3, 'bogen');
    const a = createAttract(c, () => true);
    a.sync(true);
    expect(a.active).toBe(false);
    expect(c.state.towers.length).toBe(1);
  });

  it('yields when a match replaces the state', () => {
    const c = createController({ seed: 5, biome: 'wald', hero: null });
    const a = createAttract(c, () => true);
    a.sync(true);
    c.newGame({ seed: 9, biome: 'sand', hero: null, mp: true });
    c.tick(1 / 60);
    expect(a.active).toBe(false);
    expect(c.state.seed).toBe(9);
  });

  it('only fits when the panel stays on screen', () => {
    expect(demoFits(1024, 768)).toBe(false);
    expect(demoFits(1366, 768)).toBe(true);
    expect(demoFits(2560, 1440)).toBe(true);
    expect(demoFits(1280, 720)).toBe(true);
    expect(demoFits(1920, 1080)).toBe(true);
    expect(demoFits(1188, 720)).toBe(true);
    expect(demoFits(1180, 720)).toBe(false);
    expect(demoFits(900, 500)).toBe(false);
  });
});
