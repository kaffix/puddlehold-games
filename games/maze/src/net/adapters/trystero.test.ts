// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Ctx = { peerId: string };
interface FakeAction { onMessage: ((d: unknown, c: Ctx) => void) | null; send: ReturnType<typeof vi.fn> }
interface FakeRoom { id: string; cfg: Record<string, unknown>; onPeerJoin: ((id: string) => void) | null; onPeerLeave: ((id: string) => void) | null; action: FakeAction; leave: ReturnType<typeof vi.fn> }

const h = vi.hoisted(() => ({ rooms: [] as unknown[], sockets: {} as Record<string, { readyState: number }> }));

vi.mock('trystero/nostr', () => ({
  selfId: 'me',
  getRelaySockets: () => h.sockets,
  joinRoom: (cfg: Record<string, unknown>, id: string) => {
    const action = { onMessage: null, send: vi.fn(() => Promise.resolve()) };
    const room = { id, cfg, onPeerJoin: null, onPeerLeave: null, action, makeAction: () => action, leave: vi.fn(() => Promise.resolve()) };
    h.rooms.push(room);
    return room;
  },
}));

import { createTrysteroTransport } from './trystero';

const last = () => h.rooms[h.rooms.length - 1] as FakeRoom;
const msg = (presence: Record<string, unknown>) => JSON.stringify({ v: 1, presence });

beforeEach(() => { h.rooms.length = 0; h.sockets = {}; });
afterEach(() => { vi.useRealTimers(); });

describe('Trystero-Adapter', () => {
  it('Raum-ID aus Praefix + Code, Optionen werden durchgereicht', async () => {
    await createTrysteroTransport({ relayUrls: ['wss://r1'], turnServers: [{ urls: 'turn:x' }] }).connect('AB12');
    expect(last().id).toBe('irrgarten-wacht-AB12');
    expect(last().cfg).toMatchObject({ relayConfig: { urls: ['wss://r1'] }, turnConfig: [{ urls: 'turn:x' }] });
  });

  it('Presence wird gemerged, null loescht, zu gross wird abgelehnt', async () => {
    const r = await createTrysteroTransport().connect('A');
    await r.setPresence({ a: 1, b: 2 }); await r.setPresence({ a: null });
    expect(JSON.parse(last().action.send.mock.calls[1][0])).toEqual({ v: 1, presence: { b: 2 } });
    await expect(r.setPresence({ big: 'x'.repeat(5000) })).rejects.toEqual({ code: 'invalid_argument' });
    expect(r.peers()[0].presence).toEqual({ b: 2 });
  });

  it('Peer-Beitritt: erhaelt sofort den letzten Zustand (Replay), Austritt entfernt ihn', async () => {
    const r = await createTrysteroTransport().connect('A');
    await r.setPresence({ role: 'host' });
    const evs: Array<{ joined: string[]; left: string[] }> = [];
    r.onPeers((e) => evs.push(e));
    last().onPeerJoin?.('p1');
    expect(last().action.send).toHaveBeenLastCalledWith(msg({ role: 'host' }), { target: 'p1' });
    expect(r.peers().filter((p) => !p.isMe)).toHaveLength(1);
    last().onPeerLeave?.('p1');
    expect(r.peers()).toHaveLength(1);
    expect(evs.map((e) => [e.joined, e.left])).toEqual([[['p1'], []], [[], ['p1']]]);
  });

  it('empfaengt Presence, Updates, ignoriert Muell', async () => {
    const r = await createTrysteroTransport().connect('A');
    const upd: string[][] = [];
    r.onPeers((e) => upd.push(e.updated));
    last().onPeerJoin?.('p1');
    last().action.onMessage?.(msg({ n: 1 }), { peerId: 'p1' });
    last().action.onMessage?.(msg({ n: 2 }), { peerId: 'p1' });
    last().action.onMessage?.('{kaputt', { peerId: 'p1' });
    last().action.onMessage?.({ v: 2, presence: {} }, { peerId: 'p1' });
    expect(r.peers().find((p) => p.peer === 'p1')?.presence).toEqual({ n: 2 });
    expect(upd).toContainEqual(['p1']);
  });

  it('status zaehlt Relays und Peers, Timeout ohne Peer', async () => {
    vi.useFakeTimers();
    h.sockets = { a: { readyState: 1 }, b: { readyState: 0 } };
    const r = await createTrysteroTransport({ waitTimeoutMs: 1000 }).connect('A');
    const t = r as unknown as { status(): { relaysConnected: number; relaysTotal: number; peerCount: number; timedOut: boolean } };
    expect(t.status()).toEqual({ relaysConnected: 1, relaysTotal: 2, peerCount: 0, timedOut: false });
    vi.advanceTimersByTime(1000);
    expect(t.status().timedOut).toBe(true);
    last().onPeerJoin?.('p1');
    expect(t.status()).toMatchObject({ peerCount: 1, timedOut: false });
  });

  it('leave raeumt auf, ist idempotent, danach kein Senden', async () => {
    const r = await createTrysteroTransport().connect('A');
    await r.leave(); await r.leave();
    expect(last().leave).toHaveBeenCalledTimes(1);
    expect(r.connected()).toBe(false);
    await r.setPresence({ x: 1 });
    expect(last().action.send).not.toHaveBeenCalled();
  });
});
