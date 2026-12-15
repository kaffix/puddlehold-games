// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rngFrom } from './rng';
import { createState, type GameState } from './state';
import { startWave, step } from './sim';
import { place } from './towers';
import { pickCard } from './zaun';
import { applySnapshot, canSave, parseSnapshot, snapshot } from './save';

function playWave(s: GameState): void {
  startWave(s);
  const rng = rngFrom(4);
  for (let i = 0; i < 60 * 60 * 5 && s.phase === 'wave' && !s.over; i++) step(s, 1 / 30, rng);
}
const fresh = (s: GameState): GameState => createState(s.seed, s.biomeKey, s.hero.kind, false, { zaun: s.zaun ? { field: s.zaun.field } : null, variants: s.variants });

describe('run snapshot', () => {
  it('restores a Zaunwacht run between waves, cards on offer included', () => {
    const s = createState(11, 'wald', 'koch', false, { zaun: { field: 'wiese' } });
    expect(canSave(s)).toBe(false);
    expect(place(s, 3, 3, 'bogen').ok).toBe(true);
    playWave(s);
    expect(s.phase).toBe('build');
    expect(s.zaun!.cards).not.toBeNull();
    const raw = JSON.stringify(snapshot(s, { dur: 42, kills: 7 }));
    const back = parseSnapshot(raw)!;
    const r = fresh(s);
    expect(applySnapshot(r, back)).toBe(true);
    expect(r.wave).toBe(1);
    expect(r.gold).toBe(s.gold);
    expect(r.towers).toEqual(s.towers);
    expect(Array.from(r.D)).toEqual(Array.from(s.D));
    expect(r.zaun!.cards).toEqual(s.zaun!.cards);
    // the same card can be taken after the reload
    expect(pickCard(r, r.zaun!.cards![0]!)).toBe(true);
    expect(back.dur).toBe(42);
  });
  it('never saves a running wave or a finished game', () => {
    const s = createState(5, 'wald', 'ritter', false, { zaun: { field: 'wiese' } });
    place(s, 3, 3, 'bogen');
    startWave(s);
    expect(canSave(s)).toBe(false);
    s.phase = 'build'; s.over = 'lose';
    expect(canSave(s)).toBe(false);
  });
  it('drops broken or foreign data', () => {
    expect(parseSnapshot('{')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ v: 99 }))).toBeNull();
    const s = createState(5, 'wald', 'ritter');
    place(s, 3, 3, 'bogen');
    const snap = snapshot(s, { dur: 0, kills: 0 });
    expect(applySnapshot(createState(6, 'wald', 'ritter'), snap)).toBe(false);
  });
});
