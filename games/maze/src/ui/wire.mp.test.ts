// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createController, type Controller } from '../game/controller';
import { createMpSession } from '../game/mpSession';
import { createBroadcastTransport } from '../net/adapters/broadcast';
import { LINK_CODE } from '../net/match';
import { setLang } from './i18n';
import { buildLayout, type UIRefs } from './layout';
import { WAIT_HINT_MS, wireUI, type Wired } from './wire';

HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext; // jsdom has no canvas
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
interface Side { c: Controller; refs: UIRefs; w: Wired; created: number }
const sides: Side[] = [];
const noop = { isMuted: () => true, setMuted: () => {}, unlock: () => {}, isEnabled: () => false, setEnabled: () => {} };

function side(): Side {
  const c = createController({ seed: 1, biome: 'wald', hero: null, waveIntervalSec: 0 });
  const refs = buildLayout(document.createElement('div'));
  const o: Side = { c, refs, created: 0, w: undefined as unknown as Wired };
  o.w = wireUI(c, refs, {
    synth: noop, music: noop,
    createSession: (role, code) => {
      o.created++;
      return createMpSession(c, { role, code, links: [{ label: LINK_CODE, transport: createBroadcastTransport('wt-') }], autoTick: false, waveIntervalSec: 0 });
    },
  });
  sides.push(o);
  return o;
}
const tap = (el: Element | null): void => { (el as HTMLElement).click(); };
const m = (s: Side, k: string): Element | null => s.refs.menu.querySelector(`[data-m="${k}"]`);
const q = (s: Side, sel: string): HTMLElement => s.refs.menu.querySelector<HTMLElement>(sel)!;
// detached forms never submit on a button click, so the tests fire the event themselves
const submit = (f: HTMLElement): void => { f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); };
/** Lobby (draft A): "with others", then open your own 1v1 room (host) or type the rival's code (guest). */
const ownRoom = (s: Side): void => { s.refs.menu.querySelector<HTMLElement>('[data-go="mp"]')?.click(); tap(q(s, '[data-go="create"]')); };
function host(s: Side): void { ownRoom(s); tap(q(s, '[data-mode="duel"]')); submit(q(s, 'form[data-form="create"]')); }
function joinCode(s: Side, code: string): void {
  tap(q(s, '[data-go="mp"]'));
  const i = q(s, '#mjoinCode') as HTMLInputElement;
  i.value = code; i.dispatchEvent(new Event('input', { bubbles: true }));
  submit(q(s, 'form[data-form="code"]'));
}
async function rounds(a: Side, b: Side, k = 4): Promise<void> {
  for (let i = 0; i < k; i++) { a.w.session()?.tick(); b.w.session()?.tick(); await wait(); a.w.render(); b.w.render(); }
}
async function connected(): Promise<{ h: Side; g: Side }> {
  const h = side(), g = side();
  host(h);
  joinCode(g, h.refs.codeShown.textContent!.toLowerCase());
  await rounds(h, g);
  return { h, g };
}

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(sides.splice(0).map(async (s) => { const p = s.w.session()?.leave(); s.w.destroy(); await p; }));
  setLang('de');
});

describe('wireUI multiplayer', () => {
  it('connects only after the tap and shows code, diag and timeout hint', async () => {
    setLang('de');
    const h = side();
    expect(h.created).toBe(0);
    ownRoom(h);
    tap(q(h, '[data-mode="duel"]'));
    expect(h.created).toBe(0);
    vi.useFakeTimers({ toFake: ['Date'] });
    submit(q(h, 'form[data-form="create"]'));
    expect(h.created).toBe(1);
    expect(h.refs.menuWait.hidden).toBe(false);
    expect(h.refs.codeShown.textContent).toMatch(/^[A-Z2-9]{4}$/);
    expect(h.refs.diag.textContent).toContain('Coderaum');
    expect(h.refs.diag.textContent).not.toContain('Noch niemand');
    vi.advanceTimersByTime(WAIT_HINT_MS + 1000);
    h.w.render();
    expect(h.refs.diag.textContent).toContain('andere Spieler sichtbar: 0');
    expect(h.refs.diag.textContent).toContain('Noch niemand gefunden');
  });

  it('passes the room password on, lists only the waiting host and follows the hand-over', async () => {
    const c = createController({ seed: 1, biome: 'wald', hero: null, waveIntervalSec: 0 });
    const refs = buildLayout(document.createElement('div'));
    const got: Array<[string, string, string | undefined]> = [];
    let listed: (() => unknown) | null = null, stopped = 0;
    const w = wireUI(c, refs, {
      synth: noop, music: noop,
      createSession: (role, code, pw) => { got.push([role, code, pw]); return createMpSession(c, { role, code, links: [{ label: LINK_CODE, transport: createBroadcastTransport('wt-pw-') }], autoTick: false, waveIntervalSec: 0 }); },
      announce: (get) => { listed = get; return () => { stopped++; }; },
      handover: { kind: 'create', mode: 'duel', title: 'Torhaus 42', pw: 'geheim', max: 2 },
    });
    expect(got).toEqual([['host', refs.codeShown.textContent!, 'geheim']]);
    expect(refs.menuWait.hidden).toBe(false);
    expect(listed!()).toEqual({ room: refs.codeShown.textContent!.toLowerCase(), name: 'Torhaus 42', lock: true, mode: 'duel' });
    tap(refs.menu.querySelector('[data-m="leave"]'));
    expect(stopped).toBe(1);
    expect(listed!()).toBeNull();
    w.destroy();

    const refs2 = buildLayout(document.createElement('div'));
    const w2 = wireUI(c, refs2, { synth: noop, music: noop, createSession: (role, code, pw) => { got.push([role, code, pw]); return createMpSession(c, { role, code, links: [{ label: LINK_CODE, transport: createBroadcastTransport('wt-pw-') }], autoTick: false, waveIntervalSec: 0 }); }, handover: { kind: 'join', room: 'k7qd', pw: '' } });
    expect(got[1]).toEqual(['guest', 'K7QD', undefined]);
    await w2.session()!.leave();
    w2.destroy();

    const refs3 = buildLayout(document.createElement('div'));
    const w3 = wireUI(c, refs3, { synth: noop, music: noop, handover: { kind: 'solo', mode: 'solo' } });
    expect(refs3.menu.hidden).toBe(true);
    w3.destroy();
  });

  it('rejects a short code and cancels back to the lobby', () => {
    const g = side();
    joinCode(g, 'AB');
    expect(g.created).toBe(0);
    expect(q(g, '#phl-toast').textContent).toBe('Der Code hat 4 Zeichen.');
    host(g);
    expect(g.refs.menuWait.hidden).toBe(false);
    tap(m(g, 'leave'));
    expect(g.w.session()).toBeNull();
    expect(g.refs.menuHome.hidden).toBe(false);
    expect(q(g, '[data-go="mp"]')).not.toBeNull();
  });

  it('plays a round: ready button, shop reaches the opponent, verdict titles', async () => {
    const { h, g } = await connected();
    for (const s of [h, g]) {
      expect(s.refs.menu.hidden).toBe(true);
      expect(s.refs.pick.hidden).toBe(false);
    }
    expect(h.refs.opp.hidden).toBe(false);
    h.refs.heroButtons.koch.click(); g.refs.heroButtons.ritter.click();
    await rounds(h, g);
    expect(g.refs.oppHero.textContent).toBe('Kräuterfrau Lv 1');
    expect(h.refs.shop.hidden).toBe(false);
    expect(h.refs.sendButtons.bettler.querySelector('.p')!.textContent).toBe('4');
    expect(h.refs.sendButtons.bettler.querySelector('.sl')!.textContent).toBe('0/12');

    // shop is a drawer: toggle next to #go opens it, close button / backdrop / Escape close it
    expect(h.refs.shopToggle.hidden).toBe(false);
    expect(h.refs.shop.classList.contains('open')).toBe(false);
    h.refs.shopToggle.click();
    expect(h.refs.shop.classList.contains('open')).toBe(true);
    expect(h.refs.shopScrim.hidden).toBe(false);
    expect(h.refs.shopToggle.getAttribute('aria-expanded')).toBe('true');
    h.refs.shopScrim.click();
    expect(h.refs.shop.classList.contains('open')).toBe(false);
    h.refs.shopToggle.click(); h.refs.shopClose.click();
    expect(h.refs.shop.classList.contains('open')).toBe(false);
    expect(h.refs.shopScrim.hidden).toBe(true);

    // shop purchase: price, limit counter, opponent sees the order
    g.refs.sendButtons.bettler.click(); g.refs.sendButtons.bettler.click();
    expect(g.c.state.gold).toBe(50 - 8);
    expect(g.refs.sendButtons.bettler.querySelector('.sl')!.textContent).toBe('2/12');
    await rounds(h, g);
    expect(h.refs.oppSend.textContent).toContain('2 Creeps gekauft');

    // ready button: no direct wave start
    expect(h.refs.go.textContent).toContain('Bereit');
    h.refs.go.click();
    await rounds(h, g);
    expect(h.c.state.phase).toBe('build');
    expect(h.refs.go.disabled).toBe(true);
    expect(h.refs.go.textContent).toContain('Warte');
    expect(h.refs.sendButtons.bettler.disabled).toBe(true);
    expect(g.refs.oppStatus.textContent).toBe('bereit');
    g.refs.go.click();
    await rounds(h, g);
    expect(h.c.state.phase).toBe('wave');
    expect(g.c.state.phase).toBe('wave');
    expect(h.c.state.queue.length + h.c.state.enemies.length).toBe(g.c.state.queue.length + g.c.state.enemies.length + 2); // the guest's two ordered creeps

    // verdict
    g.c.run((s) => { s.lives = 0; s.over = 'lose'; });
    await rounds(h, g);
    expect(h.refs.overlay.hidden).toBe(false);
    expect(h.refs.overlayTitle.textContent).toBe('Sieg!');
    expect(g.refs.overlayTitle.textContent).toBe('Niederlage');
    expect(h.refs.overlayButton.textContent).toBe('Zum Menü');
    h.refs.overlayButton.click();
    expect(h.w.session()).toBeNull();
    expect(h.refs.menu.hidden).toBe(false);
    expect(h.c.state.mp).toBe(false);
  });

  it('shows an abort hint when the opponent disappears', async () => {
    const { h, g } = await connected();
    await g.w.session()!.leave();
    await wait(60);
    h.w.session()!.tick(); h.w.render();
    expect(h.refs.oppStatus.textContent).toMatch(/^Gegner nicht erreichbar … \d+ s/);
  });
});
