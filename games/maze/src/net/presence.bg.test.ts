// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createController } from '../game/controller';
import { BG_TICK_MS, createMpSession, type MpSession } from '../game/mpSession';
import { createBroadcastTransport } from './adapters/broadcast';
import { LEAVE_MS, LINK_CODE } from './match';

/* The Phaser loop (rAF) stops in a hidden tab. The session timer alone must keep presence going and
 * must not hand the win to the opponent before LEAVE_MS has really passed. */
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
let clock = 5_000_000;
const sessions: MpSession[] = [];
const listeners: Record<string, Array<() => void>> = {};
const doc = {
  hidden: false,
  addEventListener: (n: string, f: () => void) => { (listeners[n] ??= []).push(f); },
  removeEventListener: (n: string, f: () => void) => { listeners[n] = (listeners[n] ?? []).filter((x) => x !== f); },
};

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((s) => s.leave()));
  vi.useRealTimers(); vi.unstubAllGlobals();
});

function mk(role: 'host' | 'guest', code: string, autoTick: boolean): MpSession {
  const c = createController({ seed: 1, biome: 'wald', hero: 'koch' });
  const s = createMpSession(c, { role, code, links: [{ label: LINK_CODE, transport: createBroadcastTransport('bg-') }], now: () => clock, seed: 7, biome: 'winter', autoTick, waveIntervalSec: 0 });
  sessions.push(s);
  return s;
}

describe('Hintergrund-Tab: Timer treibt Presence und Leave-Pruefung', () => {
  it('LEAVE_MS ist grosszuegig genug fuer gedrosselte Tabs', () => {
    expect(LEAVE_MS).toBeGreaterThanOrEqual(30000);
    expect(BG_TICK_MS).toBeLessThanOrEqual(1000);
  });

  it('Timer tickt ohne Render-Schleife, Gegner weg erst nach LEAVE_MS, Timer endet mit leave()', async () => {
    vi.stubGlobal('document', doc);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const h = mk('host', 'BG01', true);
    const g = mk('guest', 'BG01', false); // driven by hand
    for (let i = 0; i < 6; i++) { clock += 250; g.tick(); vi.advanceTimersByTime(BG_TICK_MS); await wait(); }
    expect(h.match.started).toBe(true);
    expect(h.match.opp).not.toBeNull();
    expect(listeners['visibilitychange']?.length).toBe(1);

    await g.leave();
    await wait(60);
    vi.advanceTimersByTime(BG_TICK_MS); // only the timer ticks, no controller change
    expect(h.match.oppGoneMs).not.toBeNull();
    clock += LEAVE_MS - 5000; vi.advanceTimersByTime(BG_TICK_MS);
    expect(h.match.result).toBeNull(); // 8 s old limit would have fired already
    clock += 6000; vi.advanceTimersByTime(BG_TICK_MS);
    expect(h.match.result).toBe('win');

    await h.leave();
    expect(listeners['visibilitychange']?.length ?? 0).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
