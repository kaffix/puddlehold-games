// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController, type Controller } from '../game/controller';
import { setLang } from './i18n';
import { buildLayout, type UIRefs } from './layout';
import { wireUI, type Wired } from './wire';

describe('Zaunwacht UI', () => {
  let ctrl: Controller, refs: UIRefs, w: Wired, saved: Record<string, string>;
  beforeEach(() => {
    vi.useFakeTimers();
    setLang('de');
    saved = {};
    ctrl = createController({ seed: 3, biome: 'wald', hero: null, waveIntervalSec: 0 });
    refs = buildLayout(document.createElement('div'));
    w = wireUI(ctrl, refs, {
      synth: { isMuted: () => true, setMuted: () => {}, unlock: () => {} },
      music: { isEnabled: () => false, setEnabled: () => {} },
      store: { get: (k: string) => saved[k] ?? null, set: (k: string, v: string) => { saved[k] = v; } },
    });
  });
  afterEach(() => { w.destroy(); vi.useRealTimers(); });
  const visible = (): string[] => Object.entries(refs.towerButtons).filter(([, b]) => !b.hidden).sort((a, b) => Number(a[1].style.order) - Number(b[1].style.order)).map(([k]) => k);

  it('is the default mode: 15 waves, fence first, locked guards hidden', () => {
    refs.menu.querySelector<HTMLElement>('[data-go="solo"]')!.click(); // lobby draft A: solo step first
    const sel = refs.menu.querySelector<HTMLSelectElement>('select[data-v="field"]')!;
    sel.value = 'wiese';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    refs.menu.querySelector<HTMLElement>('[data-act="solo"]')!.click();
    ctrl.chooseHero('ritter');
    expect(ctrl.state.zaun?.field).toBe('wiese');
    expect(refs.wave.textContent).toBe('0/15');
    expect(visible()).toEqual(['zaun', 'bogen', 'moench', 'netz', 'gift']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(ctrl.state.build).toBe('zaun');
  });

  it('offers three cards after a wave and blocks the next wave until one is taken', () => {
    refs.menu.querySelector<HTMLElement>('[data-go="solo"]')!.click();
    refs.menu.querySelector<HTMLElement>('[data-act="solo"]')!.click();
    ctrl.newGame({ seed: 5, biome: 'wald', hero: 'ritter', zaun: { field: 'feldweg' } });
    const s = ctrl.state;
    s.gold = 500;
    for (let i = 0; i < s.grid.length; i++) if (!s.grid[i] && !s.lock[i]) ctrl.build(i % 11, Math.floor(i / 11), 'bogen');
    ctrl.startWave();
    for (let i = 0; i < 600 && ctrl.state.phase === 'wave'; i++) ctrl.fastForward(1);
    w.render();
    expect(refs.cards.hidden).toBe(false);
    const cards = refs.cardsGrid.querySelectorAll<HTMLButtonElement>('[data-card]');
    expect(cards).toHaveLength(3);
    expect(refs.go.disabled).toBe(true);
    refs.cardsReroll.click();
    expect(refs.cardsReroll.disabled).toBe(true);
    refs.cardsGrid.querySelector<HTMLButtonElement>('[data-card]')!.click();
    expect(refs.cards.hidden).toBe(true);
    expect(ctrl.state.zaun!.picked).toHaveLength(1);
    expect(refs.go.disabled).toBe(false);
  });
});
