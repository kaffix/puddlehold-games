// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createController } from '../game/controller';
import { createTracker, NICK_RE, sendMatch, submitScore, type ChronikEnv, type MatchReport, type RecordInfo } from './chronik';

const report: MatchReport = { mode: 'single', dur: 125, result: 'win', kills: 10, wave: 30, hero: 'ritter' };
const mkEnv = (status: number, body?: unknown): { env: ChronikEnv; fetchMock: ReturnType<typeof vi.fn> } => {
  const fetchMock = vi.fn(async (url: string) => (url === '/chronik.json'
    ? { ok: true, status: 200, json: async () => ({ api: 'https://api.example.workers.dev' }) }
    : { ok: status === 200, status, json: async () => body }));
  // a fresh fetch function per env keeps the per-fetch config cache apart
  return { env: { storage: null, origin: 'https://puddlehold.com', app: false, fetch: fetchMock as unknown as typeof fetch }, fetchMock };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('sendMatch onRecord', () => {
  it('calls back for a 200 with token and integer rank', async () => {
    const { env } = mkEnv(200, { score: 5, rank: 3, token: 'tok' });
    const got: RecordInfo[] = [];
    expect(await sendMatch(report, env, (d) => got.push(d))).toBe(true);
    await tick();
    expect(got).toEqual([{ score: 5, rank: 3, token: 'tok' }]);
  });
  it('stays silent for 204, bad bodies, quit and the app build', async () => {
    const cb = vi.fn();
    for (const [status, body] of [[204, undefined], [200, { rank: 1.5, token: 't' }], [200, { rank: 1 }], [500, {}]] as const) {
      await sendMatch(report, mkEnv(status, body).env, cb);
    }
    const q = mkEnv(200, { score: 1, rank: 1, token: 't' });
    await sendMatch({ ...report, result: 'quit' }, q.env, cb);
    const app = mkEnv(200, { score: 1, rank: 1, token: 't' });
    await sendMatch(report, { ...app.env, app: true }, cb);
    await tick();
    expect(cb).not.toHaveBeenCalled();
  });
});

describe('submitScore', () => {
  it('maps the statuses', async () => {
    expect(await submitScore('t', 'Ede', mkEnv(200, { rank: 2, top: [] }).env)).toEqual({ rank: 2, top: [] });
    expect(await submitScore('t', 'Ede', mkEnv(422).env)).toEqual({ error: 'nick' });
    expect(await submitScore('t', 'Ede', mkEnv(404).env)).toEqual({ error: 'expired' });
    expect(await submitScore('t', 'Ede', mkEnv(500).env)).toEqual({ error: 'network' });
    expect(await submitScore('t', 'Ede', mkEnv(200, {}).env)).toEqual({ error: 'network' });
  });
  it('posts token and nick and never throws', async () => {
    const { env, fetchMock } = mkEnv(200, { rank: 1, top: [] });
    await submitScore('tok', 'Ede', env);
    const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/v1/score'))!;
    expect(JSON.parse(call[1].body)).toEqual({ v: 1, token: 'tok', nick: 'Ede' });
    const boom = { ...env, fetch: (async () => { throw new Error('offline'); }) as unknown as typeof fetch };
    expect(await submitScore('t', 'Ede', boom)).toEqual({ error: 'network' });
    expect(await submitScore('t', 'Ede', { ...env, app: true })).toEqual({ error: 'network' });
  });
});

describe('NICK_RE', () => {
  it('follows the worker rule', () => {
    for (const ok of ['Ede', 'Müller-X', 'a b_c-d', 'abcdefghij']) expect(NICK_RE.test(ok), ok).toBe(true);
    for (const bad of ['ab', 'abcdefghijk', ' Ede', 'Ede ', 'a<b>c', '']) expect(NICK_RE.test(bad), bad).toBe(false);
  });
});

describe('tracker onRecord', () => {
  const mk = () => {
    const ctrl = createController({ seed: 3, biome: 'wald', hero: 'ritter', waveIntervalSec: 0 });
    let t = 0;
    const got: RecordInfo[] = [];
    let cb: ((d: RecordInfo) => void) | undefined;
    const presence = { active: false, open() {}, start() {}, stop() {}, close() {} };
    const tr = createTracker(ctrl, { isDemo: () => false, now: () => t, send: (_r, c) => { cb = c; }, presence, onRecord: (d) => got.push(d) });
    const advance = (ms: number) => { t += ms; ctrl.run(() => undefined); };
    return { ctrl, tr, got, advance, cb: () => cb };
  };
  const d: RecordInfo = { score: 9, rank: 2, token: 'x' };
  it('passes a record of the finished, still shown match through', () => {
    const { ctrl, got, advance, cb } = mk();
    ctrl.startWave(); advance(1000);
    ctrl.state.over = 'win'; advance(1000);
    cb()!(d);
    expect(got).toEqual([d]);
  });
  it('drops records after a new game and gives quit no callback', () => {
    const a = mk();
    a.ctrl.startWave(); a.advance(1000);
    a.ctrl.state.over = 'lose'; a.advance(1000);
    const late = a.cb()!;
    a.ctrl.newGame({ hero: null });
    late(d);
    expect(a.got).toEqual([]);
    const b = mk();
    b.ctrl.startWave(); b.advance(1000);
    b.ctrl.newGame({ hero: null });
    expect(b.cb()).toBeUndefined();
  });
});

describe('match ticket', () => {
  it('is asked for when a match starts and goes out with its report', async () => {
    const { matchTicket } = await import('./chronik');
    const sent: Array<[string, Record<string, unknown> | null]> = [];
    const fetchFn = (async (url: string, opts?: RequestInit) => {
      if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
      sent.push([url, opts?.body ? JSON.parse(String(opts.body)) : null]);
      if (url.endsWith('/v1/match/start')) return { status: 200, json: async () => ({ mid: 'd'.repeat(32) }) };
      return { status: 204, json: async () => null };
    }) as unknown as typeof fetch;
    const env: ChronikEnv = { origin: 'https://puddlehold.com', app: false, storage: null, fetch: fetchFn };
    const t = matchTicket(env);
    expect(await t).toBe('d'.repeat(32));
    expect(sent[0]).toEqual(['https://chronik.example/v1/match/start', { v: 1, game: 'maze' }]);
    await sendMatch({ mode: 'single', dur: 300, result: 'loss', kills: 10, wave: 5, hero: 'koch' }, env, undefined, t);
    await new Promise((r) => setTimeout(r, 5));
    expect(sent.at(-1)![1]!.mid).toBe('d'.repeat(32));
    // the app and other hosts never ask
    expect(await matchTicket({ ...env, app: true })).toBeNull();
    expect(await matchTicket({ ...env, origin: 'http://localhost' })).toBeNull();
  });
});
