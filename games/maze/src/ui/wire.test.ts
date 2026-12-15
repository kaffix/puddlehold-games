// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController, type Controller } from '../game/controller';
import { setLang } from './i18n';
import { buildLayout, type UIRefs } from './layout';
import { wireUI, type Wired } from './wire';

describe('wireUI', () => {
  let ctrl: Controller, refs: UIRefs, w: Wired, muted: boolean, music: boolean, saved: Record<string, string>;
  const deps = () => ({
    synth: { isMuted: () => muted, setMuted: (m: boolean) => { muted = m; }, unlock: () => {} },
    music: { isEnabled: () => music, setEnabled: (m: boolean) => { music = m; } },
    store: { get: (k: string) => saved[k] ?? null, set: (k: string, v: string) => { saved[k] = v; } },
  });
  beforeEach(() => {
    vi.useFakeTimers();
    setLang('de');
    muted = false; music = true; saved = {};
    ctrl = createController({ seed: 3, biome: 'wald', hero: null, waveIntervalSec: 0 });
    refs = buildLayout(document.createElement('div'));
    w = wireUI(ctrl, refs, deps());
  });
  afterEach(() => { w.destroy(); vi.useRealTimers(); });
  // Shared system buttons (top right) and pause menu: these replaced the old icon-bar toggles and sliders.
  const sys = (k: string) => document.querySelector<HTMLElement>(`.phm-b-${k}`)!;
  // Lobby draft A: the door "Allein spielen" opens the solo step, its main button starts
  const soloStep = () => refs.menu.querySelector<HTMLElement>('[data-go="solo"]')?.click();
  const startSolo = () => { soloStep(); refs.menu.querySelector<HTMLElement>('[data-act="solo"]')!.click(); };
  const openMenu = (tab?: string) => {
    sys('menu').click();
    if (tab) document.querySelector<HTMLElement>(`.phm-menu [data-tab="${tab}"]`)!.click();
  };
  const slide = (key: string, v: string) => {
    const el = document.querySelector<HTMLInputElement>(`#phm-${key}`)!;
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('walks menu -> hero pick -> game', () => {
    expect(refs.menu.hidden).toBe(false);
    expect(refs.menu.querySelector('[data-mode="duel"]')).toBeNull(); // no 1v1 without a session factory
    expect(refs.menu.querySelector('[data-go="mp"]')).toBeNull(); // and no door "with others"
    startSolo();
    expect(refs.menu.hidden).toBe(true);
    expect(refs.pick.hidden).toBe(false);
    refs.heroButtons.ritter.click();
    expect(ctrl.state.picking).toBe(false);
    expect(ctrl.state.hero.kind).toBe('ritter');
    expect(refs.pick.hidden).toBe(true);
    expect(refs.heroName.textContent).toBe('Ritter');
    expect(refs.banner.hidden).toBe(false);
  });

  it('toggles build mode with the tower buttons and keys', () => {
    // classic mode: Zaunwacht is the default mode now and has its own bar order (zaun.ui.test.ts)
    soloStep();
    refs.menu.querySelector<HTMLElement>('[data-mode="solo"]')!.click();
    refs.menu.querySelector<HTMLElement>('[data-act="solo"]')!.click();
    ctrl.chooseHero('zauberer');
    const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    expect(ctrl.buildMode).toBe(false);
    expect(refs.towerButtons.bogen.classList.contains('sel')).toBe(false);
    refs.towerButtons.bogen.click();
    expect(ctrl.buildMode).toBe(true);
    expect(refs.towerButtons.bogen.classList.contains('sel')).toBe(true);
    refs.towerButtons.bogen.click(); // same tower again: off
    expect(ctrl.buildMode).toBe(false);
    expect(refs.towerButtons.bogen.getAttribute('aria-pressed')).toBe('false');
    key('2');
    expect(ctrl.state.build).toBe('katapult');
    expect(ctrl.buildMode).toBe(true);
    key('Escape');
    expect(ctrl.buildMode).toBe(false);
    key('b');
    expect(ctrl.buildMode).toBe(true);
    key('B');
    expect(ctrl.buildMode).toBe(false);
  });

  it('selects towers, shows costs and starts a wave', () => {
    ctrl.chooseHero('zauberer');
    refs.towerButtons.katapult.click();
    expect(ctrl.state.build).toBe('katapult');
    expect(refs.towerButtons.katapult.classList.contains('sel')).toBe(true);
    expect(refs.towerButtons.katapult.querySelector('.c')!.textContent).toBe('15');
    expect(refs.go.disabled).toBe(false);
    refs.go.click();
    expect(ctrl.state.phase).toBe('wave');
    expect(refs.go.disabled).toBe(true);
    expect(refs.next.classList.contains('live')).toBe(true);
    expect(refs.msg.textContent).toContain('Welle 1');
  });

  it('shows tower info with upgrade and sell', () => {
    ctrl.chooseHero('zauberer');
    expect(ctrl.build(3, 3).ok).toBe(true);
    ctrl.tap(3, 3);
    expect(refs.info.textContent).toContain('Bogenturm');
    const gold = ctrl.state.gold;
    refs.info.querySelector<HTMLElement>('[data-act="up"]')!.click();
    expect(ctrl.state.towers[0]!.lvl).toBe(2);
    expect(ctrl.state.gold).toBeLessThan(gold);
    refs.info.querySelector<HTMLElement>('[data-act="sell"]')!.click();
    expect(ctrl.state.towers.length).toBe(0);
    expect(refs.info.hidden).toBe(true);
    expect(refs.hint.textContent).toContain('Turm wählen');
  });

  it('spends hero skill points and uses abilities', () => {
    ctrl.chooseHero('zauberer');
    refs.heroSel.click();
    expect(ctrl.selection).toEqual({ kind: 'hero' });
    expect(refs.heroPoints.hidden).toBe(false);
    refs.info.querySelector<HTMLElement>('[data-act="skill"][data-k="a2"]')!.click();
    expect(ctrl.state.hero.sk.a2).toBe(1);
    expect(refs.heroPoints.hidden).toBe(true);
    expect(refs.fire.disabled).toBe(false);
  });

  it('toggles sound and music with storage, and cycles speed', () => {
    expect(sys('sound').getAttribute('aria-pressed')).toBe('true');
    sys('sound').click();
    expect(muted).toBe(true);
    expect(saved['irrgarten.muted']).toBe('1');
    expect(sys('sound').getAttribute('aria-pressed')).toBe('false');
    sys('music').click();
    expect(music).toBe(false);
    expect(saved['irrgarten.music']).toBe('0');
    expect(sys('music').getAttribute('aria-pressed')).toBe('false');
    sys('sound').click();
    expect(muted).toBe(false);
    expect(saved['irrgarten.muted']).toBe('0');
    refs.speed.click();
    expect(ctrl.speed).toBe(2);
    expect(refs.speed.querySelector('img')!.getAttribute('src')).toContain('speed2');
    expect(refs.speed.getAttribute('aria-label')).toBe('Tempo 2x');
  });

  it('sets music and sound volume separately (default 20 %) and stores them', () => {
    let mv = 0.2, sv = 0.2;
    w.destroy();
    refs = buildLayout(document.createElement('div'));
    const d = deps();
    w = wireUI(ctrl, refs, {
      ...d,
      synth: { ...d.synth, volume: () => sv, setVolume: (v: number) => { sv = v; } },
      music: { ...d.music, volume: () => mv, setVolume: (v: number) => { mv = v; } },
    });
    startSolo();
    openMenu('sound');
    expect(document.querySelector<HTMLInputElement>('#phm-music')!.value).toBe('20');
    expect(document.querySelector<HTMLInputElement>('#phm-sfx')!.value).toBe('20');
    muted = true; music = false;
    slide('music', '55');
    expect(mv).toBe(0.55);
    expect(sv).toBe(0.2);
    expect(music).toBe(true);
    expect(muted).toBe(true);
    expect(saved['irrgarten.vol.music']).toBe('55');
    expect(document.querySelector('[data-out="music"]')!.textContent).toBe('55');
    slide('sfx', '0');
    expect(sv).toBe(0);
    expect(muted).toBe(true);
    expect(saved['irrgarten.vol.sound']).toBe('0');
    slide('sfx', '35');
    expect(sv).toBe(0.35);
    expect(muted).toBe(false); // raising a channel switches it on again
    expect(saved['irrgarten.vol.sound']).toBe('35');
  });

  it('shows the automatic wave start countdown on the wave button', () => {
    w.destroy();
    const c = createController({ seed: 3, biome: 'wald', hero: 'koch', waveIntervalSec: 30 });
    refs = buildLayout(document.createElement('div'));
    w = wireUI(c, refs, deps());
    expect(refs.goCount.textContent).toMatch(/^in \d+ s$/);
    expect(refs.go.getAttribute('aria-label')).toContain('in ');
    expect(refs.go.disabled).toBe(false);
  });

  it('survives a failing store', () => {
    w.destroy();
    refs = buildLayout(document.createElement('div'));
    w = wireUI(ctrl, refs, { ...deps(), store: { get: () => null, set: () => { throw new Error('blocked'); } } });
    expect(() => sys('sound').click()).not.toThrow();
    expect(() => { startSolo(); openMenu('sound'); slide('music', '40'); }).not.toThrow();
  });

  it('restarts only on the second tap and shows the end screen', () => {
    ctrl.chooseHero('ritter');
    ctrl.build(2, 2);
    refs.reset.click();
    expect(ctrl.state.towers.length).toBe(1);
    expect(refs.reset.classList.contains('armed')).toBe(true);
    refs.reset.click();
    expect(ctrl.state.towers.length).toBe(0);
    expect(ctrl.state.picking).toBe(true);
    expect(refs.pick.hidden).toBe(false);
    ctrl.chooseHero('koch');
    ctrl.state.lives = 0; ctrl.state.over = 'lose';
    w.render();
    expect(refs.overlay.hidden).toBe(false);
    expect(refs.overlayTitle.textContent).toBe('Burg gefallen');
    refs.overlayButton.click();
    expect(ctrl.state.over).toBeNull();
  });

  it('goes back to the main menu through the pause menu: leave asks for a second tap, in the hero pick and in a match', () => {
    const leave = () => document.querySelector<HTMLElement>('.phm-menu [data-act="leave"]')!;
    startSolo();
    expect(refs.pick.hidden).toBe(false);
    openMenu();
    expect(ctrl.paused).toBe(true);
    leave().click();
    expect(leave().classList.contains('armed')).toBe(true);
    expect(refs.menu.hidden).toBe(true);
    leave().click();
    expect(refs.menu.hidden).toBe(false);
    expect(refs.menuHome.hidden).toBe(false);
    expect(ctrl.paused).toBe(false);
    startSolo();
    ctrl.chooseHero('ritter');
    // the new game has a random map, so mark the match as running instead of building on a fixed cell
    ctrl.run((s) => { s.wave = 1; });
    openMenu();
    leave().click();
    expect(refs.menu.hidden).toBe(true);
    expect(leave().classList.contains('armed')).toBe(true);
    leave().click();
    expect(refs.menu.hidden).toBe(false);
    expect(ctrl.state.wave).toBe(0);
    expect(ctrl.state.picking).toBe(true);
    expect(refs.pick.hidden).toBe(true);
  });

  it('goes back from the hero pick to the solo step of the menu', () => {
    startSolo();
    expect(refs.pick.hidden).toBe(false);
    expect(refs.pickBack.hidden).toBe(false);
    refs.pickBack.click();
    expect(refs.menu.hidden).toBe(false);
    expect(refs.pick.hidden).toBe(true);
    expect(refs.menu.querySelector('.phl-s-solo [data-act="solo"]')).not.toBeNull();
  });

  it('resumes from the pause menu without leaving', () => {
    startSolo();
    ctrl.chooseHero('ritter');
    openMenu();
    expect(ctrl.paused).toBe(true);
    document.querySelector<HTMLElement>('.phm-menu [data-act="resume"].phm-btn')!.click();
    expect(ctrl.paused).toBe(false);
    expect(refs.menu.hidden).toBe(true);
  });

  it('disarms the restart button after a timeout', () => {
    refs.reset.click();
    vi.advanceTimersByTime(3100);
    expect(refs.reset.classList.contains('armed')).toBe(false);
  });

  it('opens the legal overlay from the menu and from the icon bar; showMenu (Android back) closes it first', () => {
    refs.menu.querySelector<HTMLElement>('[data-m="legal"]')!.click();
    expect(refs.legal.hidden).toBe(false);
    refs.legalBody.querySelector<HTMLElement>('[data-l="licenses"]')!.click();
    w.showMenu(); // page -> index
    expect(refs.legalTitle.textContent).toBe('Rechtliches');
    w.showMenu(); // index -> closed, menu unchanged
    expect(refs.legal.hidden).toBe(true);
    startSolo();
    expect(refs.menu.hidden).toBe(true);
    refs.about.click(); // in-game entry
    expect(refs.legal.hidden).toBe(false);
    w.showMenu();
    expect(refs.legal.hidden).toBe(true);
    expect(refs.menu.hidden).toBe(true);
    w.showMenu(); // nothing open: the real menu
    expect(refs.menu.hidden).toBe(false);
  });
});
