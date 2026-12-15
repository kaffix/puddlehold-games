// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createController, type Controller } from '../game/controller';
import { createMpSession, type MpSession } from '../game/mpSession';
import { MAXW, SENDMAP, sendCost } from '../logic/config';
import { incomeGain } from '../logic/shop';
import type { SimEvent } from '../logic/state';
import { tr } from '../ui/i18n';
import { createBroadcastApi, createBroadcastTransport } from './adapters/broadcast';
import { LEAVE_MS, LINK_CODE, LINK_LOBBY, newCode, normalizeCode, STALL_MS, type MatchLink } from './match';

const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
let clock = 1_000_000;
const now = () => clock;
const sessions: MpSession[] = [];
afterEach(async () => { await Promise.all(sessions.splice(0).map((s) => s.leave())); });

interface Side { c: Controller; mp: MpSession; ev: SimEvent[] }
function side(role: 'host' | 'guest', code: string, links: MatchLink[], waveIntervalSec = 0): Side {
  const c = createController({ seed: 99, biome: 'wald', hero: 'koch' }); // a running single player game before joining
  const ev: SimEvent[] = [];
  c.onEvents((e) => { ev.push(...e); });
  const mp = createMpSession(c, { role, code, links, now, seed: 4242, biome: 'winter', autoTick: false, waveIntervalSec });
  sessions.push(mp);
  return { c, mp, ev };
}
let n = 0;
function pair(iv = 0): { h: Side; g: Side } {
  const code = 'T' + (n++).toString().padStart(3, '0');
  const link = (): MatchLink[] => [{ label: LINK_CODE, transport: createBroadcastTransport('mt-') }];
  return { h: side('host', code, link(), iv), g: side('guest', code, link(), iv) };
}
/** Real channel delivery plus advancing fake clock (one round = 250 ms) */
async function rounds(h: Side, g: Side, k = 4): Promise<void> {
  for (let i = 0; i < k; i++) { clock += 250; h.mp.tick(); g.mp.tick(); await wait(); }
}
async function started(iv = 0): Promise<{ h: Side; g: Side }> {
  const p = pair(iv);
  await rounds(p.h, p.g);
  p.h.c.chooseHero('zauberer'); p.g.c.chooseHero('ritter');
  return p;
}

describe('Match ueber Broadcast-Adapter', () => {
  it('Link-IDs sind neutral (Uebersetzung liegt in der UI)', () => {
    expect([LINK_LOBBY, LINK_CODE]).toEqual(['lobby', 'code']);
  });

  it('Code-Helfer', () => {
    expect(newCode(() => 0)).toBe('AAAA');
    expect(newCode(() => 0.999)).toBe('9999');
    expect(normalizeCode(' ab-1c ')).toBe('AB1C');
    expect(normalizeCode('abc')).toBeNull();
  });

  it('Host und Gast starten auf derselben Karte, Diagnose als Daten', async () => {
    const { h, g } = pair();
    expect(h.mp.match.diag().started).toBe(false);
    await rounds(h, g);
    for (const s of [h, g]) {
      expect(s.mp.match.started).toBe(true);
      expect(s.c.state).toMatchObject({ seed: 4242, biomeKey: 'winter', mp: true, picking: true, income: 0, order: { w: 1, c: {} } });
    }
    expect(g.mp.match.seed).toBe(4242);
    const d = g.mp.match.diag();
    expect(d).toMatchObject({ links: [{ label: LINK_CODE, state: 'connected' }], visible: 1, withGame: 1, active: LINK_CODE, error: null, started: true });
    const bn = g.ev.find((e) => e.type === 'banner') as Extract<SimEvent, { type: 'banner' }>;
    expect([tr(bn.title), tr(bn.sub)]).toEqual(['1 gegen 1', 'Code ' + g.mp.match.code + ' · Wintergebiet']);
  });

  it('Bereit-Abgleich: Welle startet erst, wenn beide bereit sind, dann gleichzeitig', async () => {
    const { h, g } = await started();
    expect(h.mp.ready()).toBe(true);
    expect(h.mp.match.ready).toBe(1);
    await rounds(h, g);
    expect(h.c.state.phase).toBe('build');
    expect(g.c.state.phase).toBe('build');
    expect(g.mp.match.opp?.ready).toBe(1);
    expect(g.mp.ready()).toBe(true);
    await rounds(h, g, 1);
    await rounds(h, g, 1);
    expect([h.c.state.phase, g.c.state.phase]).toEqual(['wave', 'wave']);
    expect([h.c.state.wave, g.c.state.wave]).toEqual([1, 1]);
    expect([h.mp.match.ready, g.mp.match.ready]).toEqual([0, 0]);
  });

  it('ohne gewaehlten Gegner-Helden startet keine Welle', async () => {
    const { h, g } = pair();
    await rounds(h, g);
    h.c.chooseHero('amazone');
    h.mp.ready();
    expect(g.mp.ready()).toBe(false); // guest still picking
    g.c.run((s) => { s.ready = 1; }); // forced ready without hero
    await rounds(h, g);
    expect(h.c.state.phase).toBe('build');
  });

  it('Shop-Bestellung kommt in der naechsten Welle beim Gegner an, Einkommen +20 %', async () => {
    const { h, g } = await started();
    const cost = sendCost(SENDMAP.bettler!, 1), gold0 = g.c.state.gold;
    expect(g.mp.buySend('bettler').ok).toBe(true);
    expect(g.mp.buySend('bettler').ok).toBe(true);
    expect(g.c.state.gold).toBe(gold0 - 2 * cost);
    expect(g.c.state.income).toBe(2 * incomeGain(cost));
    expect(g.c.state.income).toBe(2 * Math.max(1, Math.round(cost * 0.2)));
    g.mp.ready();
    expect(g.mp.buySend('bettler')).toEqual({ ok: false, err: { key: 'err.shopReady' } });
    h.mp.ready();
    await rounds(h, g, 3);
    expect(h.c.state.wave).toBe(1);
    const sent = (s: Side) => s.c.state.queue.filter((e) => e.sent).length + s.c.state.enemies.filter((e) => e.sent).length;
    expect(sent(h)).toBe(2);
    expect(sent(g)).toBe(0);
    const banner = h.ev.filter((e) => e.type === 'banner').pop() as Extract<SimEvent, { type: 'banner' }>;
    expect(tr(banner.sub)).toMatch(/ \+ 2 vom Gegner$/);
    // income is paid at the end of the wave
    g.c.fastForward(120);
    const end = g.ev.find((e) => e.type === 'waveEnd') as Extract<SimEvent, { type: 'waveEnd' }>;
    expect(end.income).toBe(2 * incomeGain(cost));
  });

  it('Burg zuerst gefallen verliert, Gegner gewinnt', async () => {
    const { h, g } = await started();
    h.mp.ready(); g.mp.ready();
    await rounds(h, g, 2);
    h.c.run((s) => { s.lives = 1; });
    h.c.fastForward(60);
    expect(h.c.state.over).toBe('lose');
    await rounds(h, g);
    expect(h.mp.match.result).toBe('lose');
    expect(tr(h.mp.match.resultText!)).toBe('Deine Burg ist in Welle 1 gefallen.');
    expect(h.ev.filter((e) => e.type === 'over')).toHaveLength(1);
    expect(g.mp.match.result).toBe('win');
    expect(tr(g.mp.match.resultText!)).toBe('Die Burg deines Gegners ist gefallen.');
    expect(g.c.state.over).toBe('win');
    expect(g.ev).toContainEqual({ type: 'sound', name: 'win' });
    expect(g.ev.filter((e) => e.type === 'over')).toHaveLength(1);
  });

  it('beide ueberstehen alle Wellen: mehr Leben gewinnt, gleich = Unentschieden', async () => {
    const { h, g } = await started();
    h.c.run((s) => { s.wave = MAXW; s.lives = 12; });
    g.c.run((s) => { s.wave = MAXW; s.lives = 9; });
    h.mp.match.push(true); g.mp.match.push(true);
    await rounds(h, g);
    expect(h.mp.match.result).toBe('win');
    expect(tr(h.mp.match.resultText!)).toBe('Beide haben alle 30 Wellen überstanden, du mit mehr Leben (12 zu 9).');
    expect(g.mp.match.result).toBe('lose');
    expect(tr(g.mp.match.resultText!)).toBe('Beide haben alle 30 Wellen überstanden, dein Gegner mit mehr Leben (12 zu 9).');

    const p = await started();
    p.h.c.run((s) => { s.wave = MAXW; s.lives = 7; });
    p.g.c.run((s) => { s.wave = MAXW; s.lives = 7; });
    await rounds(p.h, p.g);
    expect([p.h.mp.match.result, p.g.mp.match.result]).toEqual(['draw', 'draw']);
    expect(tr(p.g.mp.match.resultText!)).toBe('Beide haben alle 30 Wellen mit 7 Leben überstanden.');
    expect(p.g.c.state.over).toBe('lose'); // as in mpFinish
  });

  it('Gegner 30 s weg: Sieg (Fake-Clock), kurzes Wegbleiben zaehlt nicht', async () => {
    const { h, g } = await started();
    await g.mp.leave();
    await wait(60);
    expect(h.mp.match.result).toBeNull();
    expect(h.mp.match.oppGoneMs).not.toBeNull();
    clock += LEAVE_MS; h.mp.tick();
    expect(h.mp.match.result).toBeNull();
    expect(h.mp.match.oppGoneMs).toBe(LEAVE_MS);
    clock += 1; h.mp.tick();
    expect(h.mp.match.result).toBe('win');
    expect(tr(h.mp.match.resultText!)).toBe('Dein Gegner hat das Spiel verlassen.');
    expect(h.c.state.over).toBe('win');
    expect(h.mp.match.oppGoneMs).toBeNull();
  });

  it('Vorraum allein reicht, Fehler des Coderaums steht in der Diagnose', async () => {
    const code = newCode();
    const lobbies: Array<{ leave(): Promise<void> }> = [];
    const mk = (role: 'host' | 'guest') => {
      const api = createBroadcastApi('lobby');
      lobbies.push(api.lobby!);
      return side(role, code, [
        { label: LINK_LOBBY, transport: { connect: () => Promise.resolve(api.lobby!) }, shared: true },
        { label: LINK_CODE, transport: { connect: (c) => api.join('irr-' + c.toLowerCase()) } },
      ]);
    };
    const h = mk('host'), g = mk('guest');
    await rounds(h, g);
    expect(g.mp.match.started).toBe(true);
    const d = g.mp.match.diag();
    expect(d.links).toEqual([{ label: LINK_LOBBY, state: 'connected' }, { label: LINK_CODE, state: 'failed' }]);
    expect(d.active).toBe(LINK_LOBBY);
    expect(d.error).toEqual({ label: LINK_CODE, code: 'not_permitted', send: false });
    await h.mp.leave();
    await wait();
    expect(g.c.state.over).toBeNull();
    expect(g.mp.match.opp).not.toBeNull(); // shared lobby: presence cleared, room kept
    expect(g.mp.match.diag().visible).toBe(1);
    await Promise.all(lobbies.map((l) => l.leave()));
  });

  describe('Automatischer Wellenstart', () => {
    const phases = (h: Side, g: Side) => [h.c.state.phase, g.c.state.phase];
    it('startet nach Ablauf (hier 4 s statt 30) ohne Bereit gleichzeitig, Countdown beider Seiten gleich', async () => {
      const { h, g } = await started(4);
      await rounds(h, g, 5);
      expect(h.mp.waveCountdown()).not.toBeNull();
      expect(h.mp.waveCountdown()!).toBeGreaterThanOrEqual(2);
      expect(Math.abs(h.mp.waveCountdown()! - g.mp.waveCountdown()!)).toBeLessThanOrEqual(1);
      await rounds(h, g, 4); // 2.25 s in total
      expect(phases(h, g)).toEqual(['build', 'build']);
      expect(Math.abs(h.mp.waveCountdown()! - g.mp.waveCountdown()!)).toBeLessThanOrEqual(1);
      expect(h.mp.waveCountdown()!).toBeLessThanOrEqual(3);
      await rounds(h, g, 12); // beyond 4 s, plus handshake latency
      expect(phases(h, g)).toEqual(['wave', 'wave']);
      expect([h.c.state.wave, g.c.state.wave]).toEqual([1, 1]);
      expect([h.mp.waveCountdown(), g.mp.waveCountdown()]).toEqual([null, null]);
      expect(h.ev.filter((e) => e.type === 'waveStart')).toHaveLength(1);
      expect(g.ev.filter((e) => e.type === 'waveStart')).toHaveLength(1);
    });
    it('Bereit beider startet sofort, kein Doppelstart durch den Timer', async () => {
      const { h, g } = await started(4);
      await rounds(h, g, 2);
      h.mp.ready(); g.mp.ready();
      await rounds(h, g, 3);
      expect(phases(h, g)).toEqual(['wave', 'wave']);
      await rounds(h, g, 6);
      expect([h.c.state.wave, g.c.state.wave]).toEqual([1, 1]);
      expect(h.ev.filter((e) => e.type === 'waveStart')).toHaveLength(1);
    });
    it('einseitiges Bereit wartet auf den Timer', async () => {
      const { h, g } = await started(4);
      g.mp.ready();
      await rounds(h, g, 6);
      expect(phases(h, g)).toEqual(['build', 'build']);
      await rounds(h, g, 14);
      expect(phases(h, g)).toEqual(['wave', 'wave']);
    });
    it('ohne Helden des Gegners laeuft kein Countdown und es startet nichts', async () => {
      const { h, g } = pair(4);
      await rounds(h, g);
      h.c.chooseHero('amazone'); // guest still picking
      await rounds(h, g, 24);
      expect(h.mp.waveCountdown()).toBeNull();
      expect(phases(h, g)).toEqual(['build', 'build']);
      g.c.chooseHero('ritter');
      await rounds(h, g, 4);
      expect(h.mp.waveCountdown()).not.toBeNull();
    });
    it('Countdown beginnt nach Wellenende neu', async () => {
      const { h, g } = await started(4);
      await rounds(h, g, 24);
      expect(phases(h, g)).toEqual(['wave', 'wave']);
      h.c.fastForward(120); g.c.fastForward(120);
      expect(phases(h, g)).toEqual(['build', 'build']);
      await rounds(h, g, 3);
      expect(h.mp.waveCountdown()!).toBeGreaterThanOrEqual(2);
      expect(g.mp.waveCountdown()!).toBeGreaterThanOrEqual(2);
    });
    it('Abbruch: Gegner weg stoppt den Countdown, nach LEAVE_MS Sieg', async () => {
      const { h, g } = await started(4);
      await rounds(h, g, 4);
      await g.mp.leave();
      await wait(60);
      clock += 1000; h.mp.tick();
      expect(h.mp.waveCountdown()).toBeNull();
      clock += LEAVE_MS; h.mp.tick();
      expect(h.mp.match.result).toBe('win');
      expect(h.c.state.phase).toBe('build');
    });
  });

  describe('Revision 11.11.', () => {
    it('ZAU-03: wer den neuen Stand des Gegners (schon in Welle n+1) sieht, startet trotzdem', async () => {
      const { h, g } = await started();
      h.mp.ready(); g.mp.ready();
      await rounds(h, g, 2);
      // the guest misses the ready flag: it only sees the host already fighting wave 2 with ready back at 0
      const hs = h.c.state, gs = g.c.state;
      expect([hs.wave, gs.wave]).toEqual([1, 1]);
      h.c.fastForward(600); g.c.fastForward(600);
      expect([hs.phase, gs.phase]).toEqual(['build', 'build']);
      h.mp.ready();
      await rounds(h, g, 1);
      g.mp.ready();
      h.c.run((s) => { s.ready = 0; s.wave = 2; s.phase = 'wave'; });
      await rounds(h, g, 2);
      expect(g.c.state.wave).toBe(2);
    });
    it('ZAU-20: ein dritter Spieler mit demselben Code bekommt "Raum belegt" und stört das Duell nicht', async () => {
      const code = 'Z' + (n++).toString().padStart(3, '0');
      const link = (): MatchLink[] => [{ label: LINK_CODE, transport: createBroadcastTransport('mt-') }];
      const h = side('host', code, link()), g = side('guest', code, link());
      await rounds(h, g);
      const x = side('guest', code, link());
      for (let i = 0; i < 4; i++) { clock += 250; h.mp.tick(); g.mp.tick(); x.mp.tick(); await wait(); }
      expect(x.mp.match.started).toBe(false);
      expect(x.mp.match.full).toBe(true);
      await x.mp.leave();
      await wait(60);
      clock += LEAVE_MS + 1; h.mp.tick(); g.mp.tick();
      expect(h.mp.match.result).toBeNull();
    });
    it('ZAU-21: steht das Spiel des Gegners still, heißt es "pausiert", nach STALL_MS gewinnt man', async () => {
      const { h, g } = await started();
      h.c.fastForward(3); g.c.fastForward(3);
      await rounds(h, g, 2);
      // the guest's tab sleeps: its presence still arrives, its game time does not move
      for (let i = 0; i < 10; i++) { clock += 1000; h.c.fastForward(1); h.mp.tick(); g.mp.tick(); await wait(5); }
      expect(h.mp.match.oppPausedMs).not.toBeNull();
      clock += STALL_MS; h.mp.tick();
      expect(h.mp.match.result).toBe('win');
    });
  });
});
