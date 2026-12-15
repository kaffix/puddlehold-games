import { describe, expect, it, vi } from 'vitest';
import { announceRoom, roomKey } from './rooms';

describe('roomKey', () => {
  it('keeps the plain code without a password and folds a password in', () => {
    expect(roomKey('K7QD')).toBe('K7QD');
    expect(roomKey('K7QD', 'geheim')).toMatch(/^K7QD-[0-9a-z]+$/);
    expect(roomKey('K7QD', 'geheim')).toBe(roomKey('K7QD', 'geheim'));
    expect(roomKey('K7QD', 'geheim')).not.toBe(roomKey('K7QD', 'Geheim'));
  });
});

describe('announceRoom', () => {
  const win = () => {
    let fn: (() => void) | null = null;
    return {
      tick: () => fn?.(),
      setInterval: (f: () => void) => { fn = f; return 1; },
      clearInterval: () => { fn = null; },
      addEventListener: () => {}, removeEventListener: () => {},
    };
  };
  it('lists the waiting room, then takes it off when the state goes or on stop', async () => {
    const posts: Record<string, unknown>[] = [];
    const fetch = vi.fn(async (_u: string, init?: RequestInit) => { posts.push(JSON.parse(String(init!.body))); return new Response(null, { status: 204 }); });
    const w = win();
    let t = 0;
    let state: { room: string; name?: string; lock: boolean; mode: string } | null = { room: 'k7qd', name: 'Turmwacht 12', lock: true, mode: 'duel' };
    const stop = announceRoom(() => state, { api: Promise.resolve('https://api.test'), fetch: fetch as unknown as typeof globalThis.fetch, win: w as never, now: () => t });
    await Promise.resolve(); await Promise.resolve();
    expect(posts[0]).toMatchObject({ v: 1, game: 'maze', room: 'k7qd', name: 'Turmwacht 12', mode: 'duel', n: 1, max: 2, lock: true, run: false });
    expect(posts[0]!.key).toMatch(/^[0-9a-f]{32}$/);
    state = null; t = 5000; w.tick();
    expect(posts[1]).toMatchObject({ room: 'k7qd', off: true });
    stop();
    expect(posts.length).toBe(2);
  });
  it('sends nothing off puddlehold.com', async () => {
    const fetch = vi.fn();
    announceRoom(() => ({ room: 'abcd', lock: false, mode: 'duel' }), { api: Promise.resolve(null), fetch: fetch as never, win: win() as never })();
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });
});
