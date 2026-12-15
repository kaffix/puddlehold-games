// Browser-to-browser connections for co-op, as in Puddlehold: Schlammschlacht. GitHub Pages has
// no game server, so the host's browser runs the mission and the guests connect to it over
// WebRTC. The free public PeerJS broker only brokers the handshake; game traffic goes directly
// between the browsers. PeerJS loads on demand, so solo players never download it.

import type { DataConnection, Peer, PeerOptions } from "peerjs";

// Versioned so an older cached game never joins a newer host's room.
export const NET_VERSION = 1;
const PREFIX = `puddle-raid-v${NET_VERSION}-`;
export const MAX_PLAYERS = 4;
const CONNECT_TIMEOUT_MS = 12000;
const MAX_MSGS_PER_SEC = 90;
// WebRTC notices a vanished peer only after a long ICE timeout, so both sides watch for silence.
const PING_MS = 2000;
const SILENCE_MS = 9000;

export type Msg = { t: string; [k: string]: unknown };

let peerCtor: Promise<typeof Peer> | null = null;
function loadPeer(): Promise<typeof Peer> {
  peerCtor ??= import("peerjs").then((m) => m.Peer).catch((e) => {
    peerCtor = null;
    throw e;
  });
  return peerCtor;
}

// ?peerhost=localhost&peerport=9000 points at a self-hosted broker (local tests).
function peerOptions(): PeerOptions {
  const q = new URLSearchParams(location.search);
  const host = q.get("peerhost");
  const debug = q.get("peerdebug") === "1" ? 3 : 0;
  if (!host) return { debug };
  return { debug, host, port: Number(q.get("peerport")) || 9000, path: q.get("peerpath") || "/", secure: q.get("peersecure") === "1", config: { iceServers: [] } };
}

/** Room id: digits only, so it can never spell a word. */
export function randomRoomId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map((x) => String(x % 10)).join("");
}

export function normalizeRoom(code: unknown): string | null {
  const c = String(code ?? "").toLowerCase().replace(/\s+/g, "");
  return /^[a-z0-9-]{1,24}$/.test(c) ? c : null;
}

async function openPeer(id: string | null): Promise<Peer> {
  const P = await loadPeer();
  return new Promise((resolve, reject) => {
    const peer = id ? new P(id, peerOptions()) : new P(peerOptions());
    const timer = setTimeout(() => {
      peer.destroy();
      reject(new Error("connect"));
    }, CONNECT_TIMEOUT_MS);
    peer.once("open", () => {
      clearTimeout(timer);
      peer.off("error");
      resolve(peer);
    });
    peer.once("error", (e) => {
      clearTimeout(timer);
      peer.destroy();
      reject(new Error(e.type === "unavailable-id" ? "taken" : "connect"));
    });
  });
}

/** Host side: accepts guests and passes their messages on, keyed by a player id. */
export class NetHost {
  peer: Peer | null = null;
  room = "";
  readonly conns = new Map<string, DataConnection>();
  private nextPid = 1;
  /** Players including the host. */
  max = MAX_PLAYERS;
  onJoin: (pid: string, hello: Msg) => string | null = () => null; // returns an error key to refuse
  onMessage: (pid: string, msg: Msg) => void = () => {};
  onLeave: (pid: string) => void = () => {};

  /** fixed: a well-known room id (the lobby channels); fails with "taken" when someone holds it. */
  async start(fixed?: string): Promise<string> {
    if (fixed) {
      this.peer = await openPeer(PREFIX + fixed);
      this.room = fixed;
    }
    for (let attempt = 0; attempt < 3 && !this.peer; attempt++) {
      const room = randomRoomId();
      try {
        this.peer = await openPeer(PREFIX + room);
        this.room = room;
        break;
      } catch (e) {
        if ((e as Error).message !== "taken") throw e;
      }
    }
    if (!this.peer) throw new Error("connect");
    this.peer.on("connection", (c) => this.accept(c));
    // Losing the broker keeps running games alive; reconnect so new guests can still join.
    this.peer.on("disconnected", () => {
      if (this.peer && !this.peer.destroyed) this.peer.reconnect();
    });
    this.peer.on("error", () => {});
    return this.room;
  }

  private accept(c: DataConnection) {
    let pid: string | null = null;
    let budget = MAX_MSGS_PER_SEC;
    let last = performance.now();
    const refill = setInterval(() => {
      budget = MAX_MSGS_PER_SEC;
      if (performance.now() - last > SILENCE_MS) c.close();
    }, 1000);
    c.on("data", (raw) => {
      last = performance.now();
      const msg = raw as Msg;
      if (--budget < 0 || !msg || typeof msg !== "object" || typeof msg.t !== "string" || msg.t === "ping") return;
      if (msg.t === "join") {
        if (pid) return;
        if (this.conns.size + 1 >= this.max) return void this.refuse(c, "net_full");
        const id = `p${this.nextPid++}`;
        this.conns.set(id, c);
        let err: string | null;
        try {
          err = this.onJoin(id, msg);
        } catch (e) {
          console.error("[coop host] join", e);
          err = "net_connect";
        }
        if (err) {
          this.conns.delete(id);
          return void this.refuse(c, err);
        }
        pid = id;
        return;
      }
      if (!pid) return;
      try {
        this.onMessage(pid, msg);
      } catch (e) {
        console.error("[coop host] message", e);
      }
    });
    c.on("close", () => {
      clearInterval(refill);
      if (!pid) return;
      this.conns.delete(pid);
      const id = pid;
      pid = null;
      this.onLeave(id);
    });
    c.on("error", () => c.close());
  }

  private refuse(c: DataConnection, key: string) {
    c.send({ t: "error", key });
    setTimeout(() => c.close(), 500);
  }

  send(pid: string, msg: Msg): boolean {
    const c = this.conns.get(pid);
    // Skip guests that cannot keep up instead of buffering without bound.
    if (!c?.open || (c.dataChannel && c.dataChannel.bufferedAmount > 1 << 20)) return false;
    c.send(msg);
    return true;
  }

  broadcast(msg: Msg) {
    for (const pid of this.conns.keys()) this.send(pid, msg);
  }

  kick(pid: string, key: string) {
    const c = this.conns.get(pid);
    if (c) this.refuse(c, key);
  }

  stop() {
    for (const c of this.conns.values()) if (c.open) c.send({ t: "bye" });
    this.conns.clear();
    // Drop the reference first: destroy() fires "disconnected", whose handler would otherwise
    // reconnect to the broker and keep holding the room id.
    const peer = this.peer;
    this.peer = null;
    if (peer && !peer.destroyed) peer.destroy();
  }
}

/** Guest side: one connection to the host. */
export class NetGuest {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  private watch = 0;
  private lastMsg = 0;
  private closed = false;
  onMessage: (msg: Msg) => void = () => {};
  /** reason: an error key (net_full, net_version …) or "net_host_left". */
  onClose: (reason: string) => void = () => {};

  /** Resolves with the host's welcome message. */
  async start(room: string, hello: Msg): Promise<Msg> {
    const peer = await openPeer(null);
    this.peer = peer;
    return new Promise((resolve, reject) => {
      let welcomed = false;
      let failed = false;
      const fail = (key: string) => {
        if (welcomed || failed) return;
        failed = true;
        clearTimeout(timer);
        reject(new Error(key));
        peer.destroy();
      };
      const timer = setTimeout(() => fail("net_connect"), CONNECT_TIMEOUT_MS);
      peer.on("error", (e) => fail(e.type === "peer-unavailable" ? "net_no_room" : "net_connect"));
      const conn = peer.connect(PREFIX + room, { reliable: true, serialization: "json" });
      this.conn = conn;
      conn.on("open", () => conn.send(hello));
      conn.on("data", (raw) => {
        const msg = raw as Msg;
        if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return;
        this.lastMsg = performance.now();
        if (msg.t === "bye") return void conn.close();
        if (msg.t === "error") {
          const key = typeof msg.key === "string" ? msg.key : "net_connect";
          if (!welcomed) return fail(key);
          this.finish(key);
          return;
        }
        if (msg.t === "welcome") {
          welcomed = true;
          clearTimeout(timer);
          this.watch = window.setInterval(() => {
            this.send({ t: "ping" });
            if (performance.now() - this.lastMsg > SILENCE_MS) conn.close();
          }, PING_MS);
          resolve(msg);
          return;
        }
        if (welcomed) this.onMessage(msg);
      });
      conn.on("close", () => {
        if (!welcomed) return fail("net_connect");
        this.finish("net_host_left");
      });
      conn.on("error", () => conn.close());
    });
  }

  private finish(reason: string) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.watch);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
    this.onClose(reason);
  }

  send(msg: Msg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  stop() {
    this.closed = true;
    clearInterval(this.watch);
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
  }
}
