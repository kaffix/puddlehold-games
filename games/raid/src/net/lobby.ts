// Lobby, as in Diablo 2: once a hero is chosen, everyone online shares a chat channel and sees
// who else is there and what they are doing. There is no server: as in co-op, one player's
// browser hosts the channel. The room ids are well known (channel number), so the first hero
// to arrive becomes the host and later ones join. A full channel sends newcomers on to the
// next one, and when the host leaves (main menu, closed tab) the others take over.

import { NetGuest, NetHost, type Msg } from "./p2p";
import { CONTENT_VERSION, cleanChat, type ChatLine } from "./coop";
import { cleanName } from "./profile";
import { HERO_LOOKS } from "../engine/world";
import { MAX_LEVEL } from "../game/progression";
import type { ProfileData } from "../save/schema";
import { TITLE_BY_ID, crestCode, crestOf, heroTitle, parseCrest } from "../game/chronicle";

/** Heroes per channel, including the host. Only names and chat travel, so the host copes. */
export const LOBBY_MAX = 40;
/** Channels tried before giving up. */
export const LOBBY_CHANNELS = 8;
const RETRY_MS = 30000;
const PING_EVERY_MS = 3000;
const CHAT_BURST = 5;
const CHAT_WINDOW = 5000;
/** Chat lines kept for the lobby window. */
export const LOBBY_HISTORY = 100;
const HOST_PID = "h";

/** What a hero is doing right now. */
export type LobbyStatus = "camp" | "mission" | "coop";
const STATUSES: LobbyStatus[] = ["camp", "mission", "coop"];

/** Room id of a channel; builds with other maps or content never meet. */
export function lobbyRoom(channel: number): string {
  return `lobby-${CONTENT_VERSION}-${channel}`;
}

/** One hero in the channel. */
export interface LobbyPlayer {
  pid: string;
  name: string;
  look: string;
  level: number;
  status: LobbyStatus;
  /** Title id and coat of arms ("field.charge"), both optional. */
  title?: string;
  crest?: string;
}

/** A player entry from another browser, checked. */
export function cleanPlayer(raw: unknown, pid: string): LobbyPlayer {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<LobbyPlayer>;
  return {
    pid,
    name: cleanName(p.name),
    look: typeof p.look === "string" && HERO_LOOKS.includes(p.look) ? p.look : "lancelot",
    level: Number.isInteger(p.level) ? Math.max(1, Math.min(MAX_LEVEL, p.level as number)) : 1,
    status: STATUSES.includes(p.status as LobbyStatus) ? (p.status as LobbyStatus) : "camp",
    title: typeof p.title === "string" && TITLE_BY_ID[p.title] ? p.title : undefined,
    crest: parseCrest(p.crest) ? (p.crest as string) : undefined,
  };
}

export function meOf(p: ProfileData, status: LobbyStatus): Omit<LobbyPlayer, "pid"> {
  return { name: p.name, look: p.look, level: p.level, status, title: heroTitle(p)?.id, crest: crestCode(crestOf(p)) };
}

/** Name colour of a player (index into the chat colours), the same in every browser. */
export function chatSlot(pid: string): number {
  let s = 0;
  for (let i = 0; i < pid.length; i++) s = (s * 31 + pid.charCodeAt(i)) >>> 0;
  return s % 4;
}

/** Guest side: applies one message from the host to the player list. Returns a chat line, if any. */
export function applyLobbyMsg(others: Map<string, LobbyPlayer>, msg: Msg, myPid: string): ChatLine | null {
  switch (msg.t) {
    case "add":
    case "set": {
      const pid = typeof msg.pid === "string" ? msg.pid.slice(0, 12) : "";
      if (!pid || pid === myPid || (!others.has(pid) && others.size >= LOBBY_MAX)) return null;
      others.set(pid, cleanPlayer(msg.me, pid));
      return null;
    }
    case "del":
      others.delete(String(msg.pid));
      return null;
    case "chat": {
      const text = cleanChat(msg.text);
      if (!text) return null;
      const pid = String(msg.p);
      return { name: others.get(pid)?.name ?? cleanName(msg.n), slot: chatSlot(pid), text, mine: pid === myPid };
    }
  }
  return null;
}

export interface HubTransport {
  send(pid: string, msg: Msg): void;
  broadcast(msg: Msg): void;
}

/** Host side, without the network: who is in the channel and the chat relay. The host is "h". */
export class LobbyHub {
  readonly others = new Map<string, LobbyPlayer>();
  private chatTimes = new Map<string, number[]>();

  constructor(
    private net: HubTransport,
    public me: LobbyPlayer,
    private onChat: (line: ChatLine) => void,
  ) {}

  /** A guest knocked: welcome it with everyone present and tell the others. Returns an error key to refuse. */
  join(pid: string, hello: Msg): string | null {
    if (this.others.size + 1 >= LOBBY_MAX) return "net_full";
    const p = cleanPlayer(hello.me, pid);
    this.net.send(pid, { t: "welcome", pid, players: [this.me, ...this.others.values()] });
    for (const o of this.others.keys()) this.net.send(o, { t: "add", pid, me: p });
    this.others.set(pid, p);
    return null;
  }

  leave(pid: string) {
    if (!this.others.delete(pid)) return;
    this.chatTimes.delete(pid);
    this.net.broadcast({ t: "del", pid });
  }

  message(pid: string, msg: Msg, now: number) {
    const p = this.others.get(pid);
    if (!p) return;
    if (msg.t === "set") {
      const next = cleanPlayer(msg.me, pid);
      this.others.set(pid, next);
      this.net.broadcast({ t: "set", pid, me: next });
    } else if (msg.t === "chat") {
      if (!cleanChat(msg.text)) return;
      const times = (this.chatTimes.get(pid) ?? []).filter((x) => now - x < CHAT_WINDOW);
      if (times.length >= CHAT_BURST) return;
      times.push(now);
      this.chatTimes.set(pid, times);
      this.relay(pid, p.name, msg.text);
    }
  }

  setMe(me: LobbyPlayer) {
    this.me = me;
    this.net.broadcast({ t: "set", pid: HOST_PID, me });
  }

  say(text: string) {
    this.relay(HOST_PID, this.me.name, text);
  }

  private relay(pid: string, name: string, raw: unknown) {
    const text = cleanChat(raw);
    if (!text) return;
    this.net.broadcast({ t: "chat", p: pid, n: name, text });
    this.onChat({ name, slot: chatSlot(pid), text, mine: pid === HOST_PID });
  }

  /** Keeps the guests' links alive (they close after a long silence). */
  ping() {
    this.net.broadcast({ t: "hb" });
  }
}

export interface LobbyHooks {
  /** Someone came, left or changed, or the connection changed. */
  changed(): void;
  chat(line: ChatLine): void;
}

/** This browser's link to its lobby channel: joins one, or hosts it when nobody does. */
export class LobbyNet {
  role: "off" | "joining" | "host" | "guest" = "off";
  channel = 0;
  /** The channel's chat, newest last. */
  readonly history: ChatLine[] = [];
  private myPid = "";
  private guestOthers = new Map<string, LobbyPlayer>();
  private host: NetHost | null = null;
  private guest: NetGuest | null = null;
  private hub: LobbyHub | null = null;
  private me: Omit<LobbyPlayer, "pid"> | null = null;
  private timer = 0;
  private gen = 0;
  /** Who takes over when the host leaves (announced by the host just before it goes). */
  private heir: string | null = null;

  constructor(private hooks: LobbyHooks) {}

  get online(): boolean {
    return this.role === "host" || this.role === "guest";
  }

  /** The other heroes in this channel. */
  get others(): Map<string, LobbyPlayer> {
    return this.hub?.others ?? this.guestOthers;
  }

  /** Everyone in the channel, this hero first. */
  players(): LobbyPlayer[] {
    return this.me ? [{ pid: this.hub ? HOST_PID : this.myPid, ...this.me }, ...this.others.values()] : [...this.others.values()];
  }

  /** Enters the lobby with this hero; already in it: just updates name, level and status. */
  start(p: ProfileData, status: LobbyStatus) {
    if (this.role !== "off") return this.update(p, status);
    this.me = meOf(p, status);
    void this.connect(1, this.gen);
  }

  /** New level or status: tell the others. */
  update(p: ProfileData, status: LobbyStatus) {
    const me = meOf(p, status);
    if (JSON.stringify(me) === JSON.stringify(this.me)) return;
    this.me = me;
    if (this.hub) this.hub.setMe({ pid: HOST_PID, ...me });
    else this.guest?.send({ t: "set", me });
    this.hooks.changed();
  }

  say(text: string) {
    if (this.hub) this.hub.say(text);
    else if (this.role === "guest") this.guest?.send({ t: "chat", text });
  }

  stop() {
    this.gen++;
    clearInterval(this.timer);
    // Leaving host: the longest-staying guest takes over the channel, the others follow.
    const heir = this.hub?.others.keys().next().value;
    if (heir) this.host?.broadcast({ t: "heir", pid: heir });
    this.host?.stop();
    this.guest?.stop();
    this.host = this.guest = this.hub = null;
    this.heir = null;
    this.guestOthers.clear();
    this.history.length = 0;
    this.myPid = "";
    this.me = null;
    if (this.role !== "off") {
      this.role = "off";
      this.hooks.changed();
    }
  }

  private chat(line: ChatLine) {
    this.history.push(line);
    if (this.history.length > LOBBY_HISTORY) this.history.shift();
    this.hooks.chat(line);
  }

  /** claim: we are the heir of a host that just left, so take over its room right away. */
  private async connect(channel: number, gen: number, claim = false) {
    this.role = "joining";
    this.hooks.changed();
    let retried = false;
    let claims = 0;
    for (let tries = 0; tries < LOBBY_CHANNELS * 4 && channel <= LOBBY_CHANNELS; tries++) {
      const room = lobbyRoom(channel);
      if (!claim) {
        const g = new NetGuest();
        try {
          const welcome = await g.start(room, { t: "join", me: this.me });
          if (gen !== this.gen) return g.stop();
          return this.becomeGuest(g, welcome, channel, gen);
        } catch (e) {
          if (gen !== this.gen) return;
          const key = (e as Error).message;
          // No broker (offline, blocked): play alone, try again later.
          if (key === "connect") break;
          if (key !== "net_no_room") {
            // A host that does not answer may be just leaving: ask once more, then try the next channel.
            if (key === "net_connect" && !retried) retried = true;
            else {
              channel++;
              retried = false;
            }
            continue;
          }
        }
      }
      const h = new NetHost();
      h.max = LOBBY_MAX;
      const hub = new LobbyHub(h, { pid: HOST_PID, ...this.me! }, (line) => this.chat(line));
      h.onJoin = (pid, hello) => {
        const err = hub.join(pid, hello);
        if (!err) this.hooks.changed();
        return err;
      };
      h.onMessage = (pid, msg) => {
        hub.message(pid, msg, performance.now());
        if (msg.t === "set") this.hooks.changed();
      };
      h.onLeave = (pid) => {
        hub.leave(pid);
        this.hooks.changed();
      };
      try {
        await h.start(room);
      } catch (e) {
        if (gen !== this.gen) return;
        if ((e as Error).message !== "taken") break;
        // The broker may still hold the old host's id for a moment.
        if (claim && ++claims < 12) {
          await new Promise((r) => setTimeout(r, 400));
          if (gen !== this.gen) return;
        } else claim = false; // someone was quicker: join them
        continue;
      }
      if (gen !== this.gen) return h.stop();
      this.host = h;
      this.hub = hub;
      this.channel = channel;
      this.role = "host";
      this.timer = window.setInterval(() => hub.ping(), PING_EVERY_MS);
      this.hooks.changed();
      return;
    }
    if (gen !== this.gen) return;
    this.role = "off";
    this.hooks.changed();
    setTimeout(() => {
      if (gen === this.gen && this.role === "off" && this.me) void this.connect(1, gen);
    }, RETRY_MS);
  }

  private becomeGuest(g: NetGuest, welcome: Msg, channel: number, gen: number) {
    this.guest = g;
    this.channel = channel;
    this.role = "guest";
    this.myPid = typeof welcome.pid === "string" ? welcome.pid : "";
    this.guestOthers.clear();
    for (const p of Array.isArray(welcome.players) ? welcome.players.slice(0, LOBBY_MAX) : []) {
      const pid = (p as LobbyPlayer)?.pid;
      if (typeof pid === "string") applyLobbyMsg(this.guestOthers, { t: "add", pid, me: p }, this.myPid);
    }
    this.heir = null;
    g.onMessage = (msg) => {
      if (msg.t === "heir") this.heir = String(msg.pid);
      const line = applyLobbyMsg(this.guestOthers, msg, this.myPid);
      if (line) this.chat(line);
      if (msg.t === "add" || msg.t === "del" || msg.t === "set") this.hooks.changed();
    };
    g.onClose = (reason) => {
      if (gen !== this.gen) return;
      this.guest = null;
      this.guestOthers.clear();
      // The host left: its heir takes over at once and the others join a moment later. Without
      // an heir (a crashed tab) everyone waits a moment at random and the quickest takes over.
      const next = reason === "net_full" ? channel + 1 : channel;
      const mine = !!this.heir && this.heir === this.myPid;
      const wait = mine ? 0 : this.heir ? 1200 + Math.random() * 800 : 200 + Math.random() * 1300;
      this.heir = null;
      setTimeout(() => gen === this.gen && void this.connect(next, gen, mine), wait);
      this.role = "joining";
      this.hooks.changed();
    };
    this.hooks.changed();
  }
}
