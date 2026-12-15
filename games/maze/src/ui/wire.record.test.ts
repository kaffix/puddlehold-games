// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ScoreResult } from '../app/chronik';
import { createController, type Controller } from '../game/controller';
import { setLang } from './i18n';
import { buildLayout, type UIRefs } from './layout';
import { wireUI, type Wired } from './wire';

describe('high score entry in the end overlay', () => {
  let ctrl: Controller, refs: UIRefs, w: Wired, saved: Record<string, string>, submit: Mock<(token: string, nick: string) => Promise<ScoreResult>>;
  const flush = () => new Promise((r) => { setTimeout(r, 0); vi.advanceTimersByTime(1); });
  const type = (v: string) => { refs.recordInput.value = v; };
  const send = () => { refs.recordBox.dispatchEvent(new Event('submit', { cancelable: true })); };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setLang('de');
    saved = { 'irrgarten.name': 'Ede' };
    submit = vi.fn(async (_t: string, _n: string): Promise<ScoreResult> => ({ rank: 4, top: [] }));
    ctrl = createController({ seed: 3, biome: 'wald', hero: 'ritter', waveIntervalSec: 0 });
    refs = buildLayout(document.createElement('div'));
    w = wireUI(ctrl, refs, {
      synth: { isMuted: () => false, setMuted: () => {}, unlock: () => {} },
      music: { isEnabled: () => false, setEnabled: () => {} },
      store: { get: (k) => saved[k] ?? null, set: (k, v) => { saved[k] = v; } },
      skipMenu: true, submitScore: submit,
    });
    ctrl.state.over = 'win'; w.render();
  });
  afterEach(() => { w.destroy(); vi.useRealTimers(); });

  it('stays hidden without a record and ignores one when no end overlay is shown', () => {
    expect(refs.recordBox.hidden).toBe(true);
    w.destroy();
    ctrl.newGame({ hero: 'ritter' });
    w.offerRecord({ score: 1, rank: 1, token: 't' });
    expect(refs.recordBox.hidden).toBe(true);
  });
  it('shows rank and prefilled name, submits and confirms', async () => {
    w.offerRecord({ score: 5, rank: 3, token: 'tok' });
    expect(refs.recordBox.hidden).toBe(false);
    expect(refs.recordText.textContent).toBe('Platz 3 in der Bestenliste!');
    expect(refs.recordInput.value).toBe('Ede');
    expect(refs.recordInput.maxLength).toBe(10);
    type('Berta');
    send();
    await flush();
    expect(submit).toHaveBeenCalledWith('tok', 'Berta');
    expect(saved['irrgarten.name']).toBe('Berta');
    expect(refs.recordText.textContent).toBe('Eingetragen als Berta, Platz 4.');
    expect(refs.recordRow.hidden).toBe(true);
  });
  it('validates locally and keeps the form on nick and network errors', async () => {
    w.offerRecord({ score: 5, rank: 3, token: 'tok' });
    type('x');
    send();
    expect(submit).not.toHaveBeenCalled();
    expect(refs.recordText.textContent).toContain('Name nicht erlaubt');
    submit.mockResolvedValueOnce({ error: 'nick' });
    type('Böse');
    send();
    await flush();
    expect(refs.recordText.textContent).toContain('Name nicht erlaubt');
    expect(refs.recordRow.hidden).toBe(false);
    submit.mockResolvedValueOnce({ error: 'expired' });
    send();
    await flush();
    expect(refs.recordText.textContent).toContain('Zu spät, Eintrag abgelaufen');
    submit.mockResolvedValueOnce({ error: 'network' });
    send();
    await flush();
    expect(refs.recordText.textContent).toContain('Keine Verbindung');
  });
  it('hides when a new game starts and keeps key events away from game hotkeys', () => {
    w.offerRecord({ score: 5, rank: 3, token: 'tok' });
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    refs.recordInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(seen).not.toHaveBeenCalled();
    document.removeEventListener('keydown', seen);
    ctrl.newGame({ hero: 'ritter' });
    w.render();
    expect(refs.recordBox.hidden).toBe(true);
  });
});
