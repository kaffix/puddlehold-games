// @vitest-environment node
/* Sprite check (npm run check:sprites): every sprite frame the render code asks the HerpDerp atlas for exists in sprites.json. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_FRAMES, CREEP_FRAMES, CREEP_KINDS, DEAD_FRAMES, VIEWS } from './textures';
import sheet from './herpderp/sprites.json';

const FRAMES = new Set(Object.keys((sheet as { frames: Record<string, unknown> }).frames));
const code = readFileSync(new URL('./textures.ts', import.meta.url), 'utf8');
const all = (re: RegExp): string[] => [...code.matchAll(re)].map((m) => m[1]!);

describe('sprite atlas', () => {
  it('contains every frame name written out in textures.ts', () => {
    const names = new Set([
      ...all(/\bhd\(tm, '([^']+)'/g),
      ...all(/addHd\(tm, '[^']*', '([^']+)'/g),
      ...all(/'(f_[a-z]+)'/g),
      ...all(/'(tex_[a-z]+)'/g),
      ...all(/\['p_[a-z]+', '(p_[a-z]+)'\]/g),
    ]);
    expect(names.size).toBeGreaterThan(15); // the scan itself must not silently find nothing
    expect([...names].filter((n) => !FRAMES.has(n))).toEqual([]);
  });

  it('contains the generated creep, death and hero frames (side view required, directional views complete if present)', () => {
    const missing: string[] = [];
    const need = (n: string): void => { if (!FRAMES.has(n)) missing.push(n); };
    for (const k of CREEP_KINDS) {
      for (let f = 0; f < CREEP_FRAMES; f++) need(`c_${k}_${f}`);
      for (let f = 0; f < DEAD_FRAMES; f++) need(`c_${k}_d${f}`);
      for (const v of VIEWS) if (FRAMES.has(`c_${k}_${v}_0`)) for (let f = 0; f < CREEP_FRAMES; f++) need(`c_${k}_${v}_${f}`);
    }
    for (const h of ['zauberer', 'ritter', 'amazone', 'koch']) {
      for (let f = 0; f < HERO_FRAMES; f++) need(`h_${h}_${f}`);
      for (const v of VIEWS) if (FRAMES.has(`h_${h}_${v}_0`)) for (let f = 0; f < HERO_FRAMES; f++) need(`h_${h}_${v}_${f}`);
    }
    expect(missing).toEqual([]);
  });
});
