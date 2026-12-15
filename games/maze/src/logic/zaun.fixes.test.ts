// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rngFrom } from './rng';
import { createState } from './state';
import { startWave, step } from './sim';
import { useAbility } from './hero';
import { place } from './towers';
import { CARDS, makeZaunWave, RAVEN_WAVES } from './zaun';
import { createController } from '../game/controller';

describe('revision 11.11. (Zaunwacht)', () => {
  it('ZAU-06: the feast never heals above 20 lives and does not recharge between waves', () => {
    const s = createState(3, 'wald', 'koch', false, { zaun: { field: 'wiese' } });
    s.hero.sk.a2 = 1;
    expect(useAbility(s, 'a2')).toBe(true);
    expect(s.lives).toBe(20);
    const cd = s.hero.cd2;
    for (let i = 0; i < 600; i++) step(s, 1 / 30, rngFrom(1));
    expect(s.hero.cd2).toBe(cd);
    s.lives = 17;
    expect(CARDS.repair!.val!(s)).toBe(3);
    CARDS.repair!.apply(s);
    expect(s.lives).toBe(20);
    expect(CARDS.repair!.ok!(s)).toBe(false);
  });
  it('ZAU-06: abilities and the board wait while a card is on offer', () => {
    const c = createController({ seed: 4, hero: 'koch', zaun: { field: 'wiese' }, waveIntervalSec: 0 });
    c.run((s) => { s.zaun!.cards = ['sharp', 'quick', 'eyes']; s.hero.sk.a2 = 1; });
    const t0 = c.state.t;
    c.fastForward(5);
    expect(c.state.t).toBe(t0);
    expect(c.ability('a2')).toBe(false);
  });
  it('ZAU-08: monks never throw at ravens', () => {
    const s = createState(8, 'wald', 'ritter', false, { zaun: { field: 'wiese' } });
    s.gold = 999;
    expect(place(s, 1, 2, 'moench').ok).toBe(true);
    s.wave = RAVEN_WAVES[0]! - 1;
    startWave(s);
    s.queue = s.queue.filter((e) => e.fly);
    let thrown = 0;
    for (let i = 0; i < 60 * 40 && s.phase === 'wave'; i++) { step(s, 1 / 60, rngFrom(2)); thrown += s.shots.filter((x) => x.type === 'moench').length; }
    expect(thrown).toBe(0);
  });
  it('ZAU-09: a wave with ravens is announced as flying', () => {
    const n = RAVEN_WAVES[0]!, w = makeZaunWave(n, 5);
    expect(w.list.some((e) => e.fly)).toBe(true);
    const s = createState(5, 'wald', 'ritter', false, { zaun: { field: 'wiese' } });
    s.wave = n - 1;
    startWave(s);
    expect(s.events.some((e) => e.type === 'waveStart' && e.fly)).toBe(true);
  });
  it('ZAU-10: no countdown before the first Zaunwacht wave', () => {
    const c = createController({ seed: 4, hero: 'ritter', zaun: { field: 'wiese' } });
    expect(c.waveCountdown()).toBeNull();
    const k = createController({ seed: 4, hero: 'ritter' });
    expect(k.waveCountdown()).toBe(30);
  });
});
