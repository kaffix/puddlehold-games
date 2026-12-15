// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createController } from '../game/controller';
import { buildPayload, createPresence, createTracker, HEARTBEAT_MS, LEGACY_KEYS, removeLegacyKeys, sendMatch, type ChronikEnv, type MatchReport } from './chronik';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};
const report: MatchReport = { mode: 'single', dur: 125.4, result: 'win', kills: 210, wave: 30, hero: 'ritter' };
let env: ChronikEnv, fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (url: string) => (url === '/chronik.json'
    ? { ok: true, json: async () => ({ api: 'https://api.example.workers.dev' }) }
    : { ok: true }));
  env = { storage: mem(), origin: 'https://puddlehold.com', app: false, fetch: fetchMock as unknown as typeof fetch };
});

describe('legacy keys', () => {
  it('removes the old consent, key and name once', () => {
    for (const k of LEGACY_KEYS) env.storage!.setItem(k, 'x');
    env.storage!.setItem('irrgarten.lang', 'de');
    removeLegacyKeys(env);
    for (const k of LEGACY_KEYS) expect(env.storage!.getItem(k), k).toBeNull();
    expect(env.storage!.getItem('irrgarten.lang')).toBe('de');
  });
  it('survives blocked storage', () => {
    const bad = { removeItem: () => { throw new Error('blocked'); } } as unknown as Storage;
    expect(() => removeLegacyKeys({ ...env, storage: bad })).not.toThrow();
  });
});

describe('payload and sending', () => {
  it('is anonymous: no key and no name, even with old values stored', async () => {
    env.storage!.setItem('puddlehold.chronik.key', 'k'); env.storage!.setItem('puddlehold.chronik.name', 'Ede');
    const p = buildPayload(report);
    expect(p).toEqual({ v: 1, game: 'maze', mode: 'single', dur: 125, result: 'win', kills: 210, wave: 30, extra: { hero: 'ritter' } });
    await sendMatch(report, env);
    const body = JSON.parse(fetchMock.mock.calls[1]![1].body);
    expect(body).not.toHaveProperty('key');
    expect(body).not.toHaveProperty('name');
  });
  it('posts text/plain with keepalive to the configured api', async () => {
    expect(await sendMatch(report, env)).toBe(true);
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe('https://api.example.workers.dev/v1/match');
    expect(init).toMatchObject({ method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' } });
    expect(JSON.parse(init.body)).toMatchObject({ v: 1, game: 'maze', mode: 'single', result: 'win', wave: 30 });
  });
  it('does not send for dur < 60, foreign origin, app build or disabled api', async () => {
    expect(await sendMatch({ ...report, dur: 59 }, env)).toBe(false);
    expect(await sendMatch(report, { ...env, origin: 'https://example.org' })).toBe(false);
    expect(await sendMatch(report, { ...env, app: true })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    const off = vi.fn(async () => ({ ok: true, json: async () => ({ api: null }) })) as unknown as typeof fetch;
    expect(await sendMatch(report, { ...env, fetch: off })).toBe(false);
    const bad = vi.fn(async () => { throw new Error('net'); }) as unknown as typeof fetch;
    expect(await sendMatch(report, { ...env, fetch: bad })).toBe(false);
  });
});

describe('presence', () => {
  const mk = () => {
    const timers: { fn: () => void; ms: number; cleared?: boolean }[] = [];
    const win = {
      setInterval: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; },
      clearInterval: (id: number) => { timers[id - 1]!.cleared = true; },
      addEventListener: () => undefined, removeEventListener: () => undefined,
    } as unknown as Window;
    const doc = { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as Document;
    const beats = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/v1/presence')).map(([, i]) => JSON.parse(i.body));
    return { p: createPresence({ ...env, doc, win }), timers, doc, beats };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  it('beats from the menu on, switches to playing and back, and says goodbye', async () => {
    const { p, timers, doc, beats } = mk();
    p.open(); p.open();
    await tick(); await tick();
    expect(beats()).toHaveLength(1);
    const sid = beats()[0].sid;
    expect(beats()[0]).toEqual({ v: 1, game: 'maze', sid: expect.stringMatching(/^[a-f0-9]{32}$/), st: 'menu' });
    expect(timers[0]!.ms).toBe(HEARTBEAT_MS);
    p.start(); p.start();
    expect(p.active).toBe(true);
    expect(beats().at(-1)).toEqual({ v: 1, game: 'maze', sid });
    timers[0]!.fn();
    expect(beats()).toHaveLength(3);
    (doc as { hidden: boolean }).hidden = true; timers[0]!.fn();
    expect(beats()).toHaveLength(3);
    (doc as { hidden: boolean }).hidden = false;
    p.stop(); p.stop();
    expect(p.active).toBe(false);
    expect(beats().at(-1)).toEqual({ v: 1, game: 'maze', sid, st: 'menu' });
    expect(timers).toHaveLength(1);
    p.close(); p.close();
    expect(timers[0]!.cleared).toBe(true);
    expect(beats().at(-1)).toEqual({ v: 1, game: 'maze', sid, off: true });
    expect(fetchMock.mock.calls.at(-1)![1]).toMatchObject({ keepalive: true });
  });
  it('is silent in the app build and off puddlehold.com', async () => {
    createPresence({ ...env, app: true }).start();
    createPresence({ ...env, origin: 'https://example.org' }).open();
    await tick(); await tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('tracker', () => {
  const mk = (demo = false) => {
    const ctrl = createController({ seed: 3, biome: 'wald', hero: 'ritter', waveIntervalSec: 0 });
    let t = 0;
    const sent: MatchReport[] = [];
    const presence = { active: false, opened: false, open() { this.opened = true; }, start() { this.active = true; }, stop() { this.active = false; }, close() { this.active = false; } };
    const tr = createTracker(ctrl, { isDemo: () => demo, now: () => t, send: (r) => sent.push(r), presence });
    const advance = (ms: number) => { t += ms; ctrl.run(() => undefined); };
    return { ctrl, tr, sent, advance, presence };
  };
  it('keeps presence on from the first wave until the match ends', () => {
    const { ctrl, presence, advance } = mk();
    advance(1000);
    expect(presence.active).toBe(false);
    ctrl.startWave();
    advance(1000);
    expect(presence.active).toBe(true);
    ctrl.newGame({ hero: null });
    expect(presence.active).toBe(false);
  });
  it('never beats for the menu demo', () => {
    const { ctrl, presence, advance } = mk(true);
    ctrl.startWave();
    advance(1000);
    expect(presence.active).toBe(false);
  });
  it('reports a quit after 60 s of active play with wave and hero', () => {
    const { ctrl, sent, advance } = mk();
    ctrl.startWave();
    for (let i = 0; i < 70; i++) advance(1000);
    ctrl.newGame({ hero: null });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ mode: 'single', result: 'quit', wave: 1, hero: 'ritter' });
    expect(sent[0]!.dur).toBeGreaterThanOrEqual(60);
  });
  it('reports a loss once when the game ends', () => {
    const { ctrl, sent, advance } = mk();
    ctrl.startWave();
    for (let i = 0; i < 65; i++) advance(1000);
    ctrl.run((s) => { s.over = 'lose'; });
    ctrl.run(() => undefined);
    ctrl.newGame({ hero: null });
    expect(sent.map((r) => r.result)).toEqual(['loss']);
  });
  it('sends nothing for the demo board or a match that never started', () => {
    const d = mk(true);
    d.ctrl.startWave();
    for (let i = 0; i < 70; i++) d.advance(1000);
    d.ctrl.newGame({ hero: null });
    expect(d.sent).toHaveLength(0);
    const n = mk();
    n.advance(5000);
    n.ctrl.newGame({ hero: null });
    n.tr.flush();
    expect(n.sent).toHaveLength(0);
  });
  it('reports every mode: variants as custom, the daily maze with its day, Zaunwacht as zaun (ZAU-28)', () => {
    const v = mk();
    v.ctrl.newGame({ seed: 4, biome: 'wald', hero: 'ritter', variants: { fog: true, traps: false, hunter: false } });
    v.ctrl.startWave();
    for (let i = 0; i < 70; i++) v.advance(1000);
    v.ctrl.newGame({ hero: null });
    expect(v.sent).toHaveLength(1);
    expect(buildPayload(v.sent[0]!).extra).toEqual({ hero: 'ritter', var: 'custom', lives: 20 });
    v.ctrl.newGame({ seed: 4, biome: 'eis', hero: 'ritter', variants: { fog: false, traps: true, hunter: false }, daily: '20261106' });
    v.ctrl.startWave();
    for (let i = 0; i < 70; i++) v.advance(1000);
    v.ctrl.newGame({ hero: null });
    expect(v.sent).toHaveLength(2);
    expect(v.sent[1]).toMatchObject({ daily: '20261106', result: 'quit' });
    expect(buildPayload(v.sent[1]!).extra).toMatchObject({ hero: 'ritter', daily: '20261106' });
    v.ctrl.newGame({ seed: 4, biome: 'wald', hero: 'koch', zaun: { field: 'wiese' } });
    v.ctrl.startWave();
    for (let i = 0; i < 70; i++) v.advance(1000);
    v.ctrl.newGame({ hero: null });
    expect(v.sent).toHaveLength(3);
    expect(buildPayload(v.sent[2]!).extra).toMatchObject({ hero: 'koch', var: 'zaun' });
    expect(typeof (buildPayload(v.sent[2]!).extra as { lives: number }).lives).toBe('number');
  });
});
