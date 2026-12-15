import { describe, expect, it } from 'vitest';
import { createController, STEP } from './controller';

describe('drawPos', () => {
  it('blends between the last two steps by the time left over', () => {
    const c = createController({ seed: 3, biome: 'wald', hero: 'ritter', waveIntervalSec: 0 });
    const h = c.state.hero;
    c.tap(h.x + 3, h.y);
    c.tick(STEP * 5);
    const before = { x: h.x, y: h.y };
    c.tick(STEP * 1.5);
    const mid = c.drawPos(h);
    expect(h.x).not.toBe(before.x);
    // half a step left in the accumulator: drawn half way between the previous and the current step
    expect(mid.x).toBeCloseTo((before.x + h.x) / 2, 6);
    expect(mid.y).toBeCloseTo((before.y + h.y) / 2, 6);
  });
  it('draws the current position while paused or for objects never stepped', () => {
    const c = createController({ seed: 3, biome: 'wald', hero: 'ritter', waveIntervalSec: 0 });
    const o = { x: 2, y: 2 };
    expect(c.drawPos(o)).toBe(o);
    c.setPaused(true);
    expect(c.drawPos(c.state.hero)).toBe(c.state.hero);
  });
});
