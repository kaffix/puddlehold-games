/* Transport adapter over Trystero (WebRTC, signalling via public Nostr relays, no own server). */
import type { PeerInfo, PeersEvent, PresencePatch, Room, Transport } from '../transport';

export const MAX_PRESENCE_CHARS = 4096;
export const APP_ID = 'irrgarten-wacht';

export interface TurnServer { urls: string | string[]; username?: string; credential?: string }

export interface TrysteroOptions {
  /** Room id prefix; the match code is appended. */
  prefix?: string;
  /** Nostr relay URLs; omitted = library defaults. */
  relayUrls?: string[];
  /** Number of relays used in parallel (library default if omitted). */
  relayRedundancy?: number;
  /** Optional TURN servers; credentials come from runtime config, never from the repo. */
  turnServers?: TurnServer[];
  /** Extra RTCConfiguration, e.g. custom STUN. */
  rtcConfig?: RTCConfiguration;
  /** After this many ms without any peer, status().timedOut becomes true. */
  waitTimeoutMs?: number;
}

export interface TrysteroStatus {
  relaysConnected: number;
  relaysTotal: number;
  peerCount: number;
  /** True once waitTimeoutMs passed without a remote peer. */
  timedOut: boolean;
}
export interface TrysteroRoom extends Room {
  /** Data for the diagnostics line. */
  status(): TrysteroStatus;
}

// Minimal structural view of the library so the adapter is testable with a mock.
interface LibAction {
  send(data: unknown, opts?: { target?: string | string[] | null }): Promise<unknown>;
  onMessage: ((data: unknown, ctx: { peerId: string }) => void) | null;
}
interface LibRoom {
  makeAction(ns: string): LibAction;
  leave(): Promise<void>;
  onPeerJoin: ((id: string) => void) | null;
  onPeerLeave: ((id: string) => void) | null;
}
interface Lib {
  joinRoom(cfg: Record<string, unknown>, roomId: string): LibRoom;
  selfId: string;
  getRelaySockets(): Record<string, { readyState: number }>;
}

type Wire = { v: 1; presence: Record<string, unknown> };

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function parseWire(raw: unknown): Wire | null {
  let o = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_PRESENCE_CHARS + 64) return null;
    try { o = JSON.parse(raw); } catch { return null; }
  }
  if (!isRecord(o) || o.v !== 1 || !isRecord(o.presence)) return null;
  if (JSON.stringify(o.presence).length > MAX_PRESENCE_CHARS) return null;
  return { v: 1, presence: o.presence };
}

export function createTrysteroTransport(opts: TrysteroOptions = {}): Transport {
  return { connect: (code) => connectTrystero(code, opts) };
}

async function connectTrystero(code: string, opts: TrysteroOptions): Promise<TrysteroRoom> {
  // Lazy import keeps the WebRTC/Nostr code out of the initial bundle.
  const lib = (await import('trystero/nostr')) as unknown as Lib;
  const cfg: Record<string, unknown> = { appId: APP_ID };
  if (opts.relayUrls || opts.relayRedundancy) {
    cfg.relayConfig = { urls: opts.relayUrls, redundancy: opts.relayRedundancy };
  }
  if (opts.turnServers?.length) cfg.turnConfig = opts.turnServers;
  if (opts.rtcConfig) cfg.rtcConfig = opts.rtcConfig;

  const room = lib.joinRoom(cfg, (opts.prefix ?? 'irrgarten-wacht-') + code);
  const action = room.makeAction('presence');
  const me = lib.selfId;
  const remote = new Map<string, PeerInfo>();
  const mine: Record<string, unknown> = {};
  let subs: Array<(ev: PeersEvent) => void> = [];
  let open = true;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wire = (): string => JSON.stringify({ v: 1, presence: mine } satisfies Wire);
  function snapshot(): readonly PeerInfo[] {
    const arr: PeerInfo[] = [{ peer: me, isMe: true, sameTab: true, kind: 'viewer', guest: false, by: null, presence: Object.freeze({ ...mine }), updatedAt: Date.now() }];
    remote.forEach((v) => arr.push(v));
    return Object.freeze(arr);
  }
  function fire(ev: Partial<Omit<PeersEvent, 'peers'>>): void {
    const full: PeersEvent = { peers: snapshot(), joined: [], left: [], updated: [], ...ev };
    subs.forEach((f) => f(full));
  }
  function send(target?: string): void {
    if (!open) return;
    action.send(wire(), target ? { target } : undefined).catch(() => { /* peer gone; next join replays */ });
  }
  function clearTimer(): void { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } }

  action.onMessage = (raw, ctx) => {
    if (!open) return;
    const w = parseWire(raw);
    if (!w) return;
    const known = remote.has(ctx.peerId);
    remote.set(ctx.peerId, { peer: ctx.peerId, isMe: false, sameTab: false, kind: 'viewer', guest: false, by: null, presence: Object.freeze(w.presence), updatedAt: Date.now() });
    fire(known ? { updated: [ctx.peerId] } : { joined: [ctx.peerId] });
  };
  room.onPeerJoin = (id) => {
    clearTimer(); timedOut = false;
    // Replay the latest state so a late joiner sees it at once.
    send(id);
    if (!remote.has(id)) {
      remote.set(id, { peer: id, isMe: false, sameTab: false, kind: 'viewer', guest: false, by: null, presence: Object.freeze({}), updatedAt: Date.now() });
      fire({ joined: [id] });
    }
  };
  room.onPeerLeave = (id) => {
    if (remote.delete(id)) fire({ left: [id] });
  };

  if (opts.waitTimeoutMs) {
    timer = setTimeout(() => {
      timer = undefined;
      if (open && remote.size === 0) { timedOut = true; fire({}); }
    }, opts.waitTimeoutMs);
  }

  return {
    setPresence(p: PresencePatch): Promise<void> {
      const next: Record<string, unknown> = { ...mine };
      Object.keys(p).forEach((k) => {
        if (p[k] === null) delete next[k]; else next[k] = JSON.parse(JSON.stringify(p[k]));
      });
      if (JSON.stringify(next).length > MAX_PRESENCE_CHARS) return Promise.reject({ code: 'invalid_argument' });
      Object.keys(mine).forEach((k) => { delete mine[k]; });
      Object.assign(mine, next);
      send();
      return Promise.resolve();
    },
    peers: snapshot,
    onPeers(cb) {
      subs.push(cb);
      return () => { subs = subs.filter((x) => x !== cb); };
    },
    connected: () => open,
    status(): TrysteroStatus {
      const socks = Object.values(lib.getRelaySockets());
      return { relaysConnected: socks.filter((s) => s.readyState === 1).length, relaysTotal: socks.length, peerCount: remote.size, timedOut };
    },
    async leave() {
      if (!open) return;
      open = false; clearTimer(); subs = []; remote.clear();
      room.onPeerJoin = null; room.onPeerLeave = null; action.onMessage = null;
      await room.leave();
    },
  };
}
