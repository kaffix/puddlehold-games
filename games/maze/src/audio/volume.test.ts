import { describe, expect, it } from 'vitest';
import { DEFAULT_VOL_PCT, storedVolume, volPct } from './volume';

describe('volume', () => {
  it('defaults to 20 % without a stored value', () => {
    expect(DEFAULT_VOL_PCT).toBe(20);
    expect(storedVolume(null)).toBe(0.2);
    expect(storedVolume(undefined)).toBe(0.2);
    expect(storedVolume('')).toBe(0.2);
    expect(storedVolume('abc')).toBe(0.2);
  });
  it('keeps a stored choice, including 0 and 100', () => {
    expect(storedVolume('0')).toBe(0);
    expect(storedVolume('65')).toBe(0.65);
    expect(storedVolume('100')).toBe(1);
  });
  it('clamps out-of-range values', () => {
    expect(storedVolume('250')).toBe(1);
    expect(storedVolume('-5')).toBe(0);
  });
  it('converts back to whole percent', () => {
    expect(volPct(0.2)).toBe(20);
    expect(volPct(0.655)).toBe(66);
    expect(volPct(2)).toBe(100);
  });
});
