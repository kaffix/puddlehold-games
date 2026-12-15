import { describe, expect, it } from 'vitest';
import { rngFrom } from './rng';

describe('rngFrom', () => {
  it('ist bei gleichem Startwert reproduzierbar', () => {
    const a = rngFrom(42), b = rngFrom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('liefert Werte in [0,1)', () => {
    const r = rngFrom(7);
    for (let i = 0; i < 1000; i++) { const v = r(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});
