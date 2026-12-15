/* Mock-Adapter ueber BroadcastChannel (Vorbild: tests/mock_room.js). */
import type { PeerInfo, PeersEvent, PresencePatch, Room, Transport } from '../transport';

type Msg =
  | { t: 'hello' }
  | { t: 'p'; peer: string; presence: Record<string, unknown> }
  | { t: 'bye'; peer: string };

export const MAX_PRESENCE_CHARS = 4096;

export function createBroadcastTransport(prefix = 'room-'): Transport {
  return { connect: (code) => Promise.resolve(createBroadcastRoom(prefix + code)) };
}

export type BroadcastMode = 'both' | 'named' | 'lobby';
export const LOBBY_CHANNEL = 'lobby';

/** Beide Wege der Seite: Vorraum (Haupt-Presence, ohne Code) und benannte Raeume.
 *  Modi wie in tests/mock_room.js (#both, #named, #lobby). */
export interface BroadcastApi {
  /** Vorraum der Seite; null im Modus 'named'. */
  readonly lobby: Room | null;
  /** Benannter Raum; im Modus 'lobby' abgelehnt mit { code: 'not_permitted' }. */
  join(name: string): Promise<Room>;
}

export function createBroadcastApi(mode: BroadcastMode = 'both', prefix = 'room-'): BroadcastApi {
  const lobby = mode === 'named' ? null : createBroadcastRoom(LOBBY_CHANNEL);
  return {
    lobby,
    join: (name) => (mode === 'lobby'
      ? Promise.reject({ code: 'not_permitted' })
      : Promise.resolve(createBroadcastRoom(prefix + name))),
  };
}

export function createBroadcastRoom(channel: string): Room {
  const me = 'p' + Math.random().toString(36).slice(2, 10);
  const bc = new BroadcastChannel(channel);
  const peers = new Map<string, PeerInfo>();
  const mine: Record<string, unknown> = {};
  let subs: Array<(ev: PeersEvent) => void> = [];
  let open = true;

  function snapshot(): readonly PeerInfo[] {
    const arr: PeerInfo[] = [{ peer: me, isMe: true, sameTab: true, kind: 'viewer', guest: false, by: null, presence: Object.freeze({ ...mine }), updatedAt: Date.now() }];
    peers.forEach((v) => arr.push(v));
    return Object.freeze(arr);
  }
  function fire(): void {
    const s = snapshot();
    subs.forEach((f) => { setTimeout(() => f({ peers: s, joined: [], left: [], updated: [] }), 0); });
  }
  bc.onmessage = (ev: MessageEvent<Msg>) => {
    const m = ev.data;
    if (m.t === 'p') {
      peers.set(m.peer, { peer: m.peer, isMe: false, sameTab: false, kind: 'viewer', guest: false, by: null, presence: Object.freeze(m.presence), updatedAt: Date.now() });
      fire();
    } else if (m.t === 'hello') {
      bc.postMessage({ t: 'p', peer: me, presence: mine } satisfies Msg);
    } else if (m.t === 'bye') {
      peers.delete(m.peer); fire();
    }
  };
  bc.postMessage({ t: 'hello' } satisfies Msg);

  return {
    setPresence(p: PresencePatch): Promise<void> {
      Object.keys(p).forEach((k) => {
        if (p[k] === null) delete mine[k]; else mine[k] = JSON.parse(JSON.stringify(p[k]));
      });
      if (JSON.stringify(mine).length > MAX_PRESENCE_CHARS) return Promise.reject({ code: 'invalid_argument' });
      if (open) bc.postMessage({ t: 'p', peer: me, presence: mine } satisfies Msg);
      return Promise.resolve();
    },
    peers: snapshot,
    onPeers(f) {
      subs.push(f); setTimeout(fire, 0);
      return () => { subs = subs.filter((x) => x !== f); };
    },
    connected: () => open,
    leave() {
      if (open) { open = false; bc.postMessage({ t: 'bye', peer: me } satisfies Msg); bc.close(); }
      return Promise.resolve();
    },
  };
}
