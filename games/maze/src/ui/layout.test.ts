// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildLayout, HERO_KINDS, SEND_KINDS, speedIcon, TOWER_KINDS } from './layout';

describe('buildLayout', () => {
  const root = document.createElement('div');
  const refs = buildLayout(root);

  it('provides the original selectors', () => {
    expect(root.querySelector('[data-m="leave"]')).not.toBeNull();
    expect(root.querySelector('#menuHome')).toBe(refs.menuHome);
    expect(root.querySelector('#go')).toBe(refs.go);
    expect(root.querySelector('#diag')).toBe(refs.diag);
    expect(root.querySelectorAll('.hc[data-h]').length).toBe(HERO_KINDS.length);
    expect(root.querySelectorAll('[data-s]').length).toBe(SEND_KINDS.length);
    expect(root.querySelectorAll('[data-t]').length).toBe(TOWER_KINDS.length);
    for (const id of ['speed', 'reset', 'menu', 'pick', 'shop', 'info', 'next', 'opp', 'overlay'])
      expect(root.querySelector(`#${id}`), id).not.toBeNull();
  });

  it('has unique ids and typed refs that match the DOM', () => {
    const ids = [...root.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [k, v] of Object.entries(refs)) expect(v, k).toBeTruthy();
    expect(refs.heroButtons.ritter.dataset.h).toBe('ritter');
    expect(refs.sendButtons.rabe.dataset.s).toBe('rabe');
  });

  it('labels every button', () => {
    for (const b of root.querySelectorAll('button'))
      expect((b.getAttribute('aria-label') ?? b.textContent ?? '').trim() || b.querySelector('b'), b.outerHTML).toBeTruthy();
  });

  it('keeps only the icon bar controls that are still wired: area/legal, speed, restart', () => {
    expect([...refs.tools.children]).toEqual([refs.about, refs.speed, refs.reset]);
    expect(refs.about.querySelector('img.pxi')).not.toBeNull();
    // audio and leaving live in the shared menu and system buttons (wire.ts); no hidden twins any more
    for (const sel of ['#music', '#snd', '#home', '#musicVol', '#soundVol', '.legacy', '.vol', '.more'])
      expect(root.querySelector(sel), sel).toBeNull();
  });

  it('has a hidden shop drawer toggle with a close button and backdrop', () => {
    expect(refs.shopToggle.hidden).toBe(true);
    expect(refs.shopToggle.getAttribute('aria-controls')).toBe('shop');
    expect(refs.shopToggle.closest('#next')).not.toBeNull();
    expect(refs.shop.contains(refs.shopClose)).toBe(true);
    expect(refs.shopScrim.hidden).toBe(true);
    expect(refs.shopToggle.textContent).toBe('Creeps');
    expect(refs.shopClose.textContent).toBe('Schließen');
  });

  it('gives each tower button an icon canvas and the speed icon 1 to 3 chevrons (pixel icons)', () => {
    for (const k of TOWER_KINDS) expect(refs.towerButtons[k].querySelector('canvas'), k).not.toBeNull();
    for (const n of [1, 2, 3]) expect(speedIcon(n)).toContain(`speed${n}`);
    expect(refs.speed.querySelector('img')!.getAttribute('src')).toContain('speed1');
  });

  it('can be rebuilt on the same root', () => {
    buildLayout(root);
    expect(root.querySelectorAll('#go').length).toBe(1);
  });
});
