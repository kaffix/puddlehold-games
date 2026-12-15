// Co-op session: who is in the game, and the messages between host and guests.
// The host's App runs the mission World with one hero per player; guests send their input and
// draw what the host's snapshots show (see snapshot.ts). Each player keeps their own profile:
// rewards travel as events and every browser saves its own hero.

import type { MissionDef } from "../game/content/missions";
import { MAPS } from "../maps";
import { ENEMIES } from "../game/content/enemies";
import { ITEMS } from "../game/content/items";
import { SPELLS } from "../game/content/spells";
import { idleInput, type InputFrame, type World } from "../engine/world";
import type { MissionState, ProfileData } from "../save/schema";
import { NET_VERSION, MAX_PLAYERS, NetGuest, NetHost, type Msg } from "./p2p";
import { GuestView, Mirror, encodeSnapshot, type NetEvent, type Snap } from "./snapshot";
import { cleanName, heroCard, profileFromCard, type HeroCard } from "./profile";
import { RoomAnnouncer, cleanRoomName, randomRoomName } from "./rooms";
import { getLang, t } from "../i18n";

export { MAX_PLAYERS };
const SNAP_HZ = 20;
const INPUT_HZ = 30;
export const CHAT_MAX = 140;
/** Host-side flood guard: at most this many chat lines per player within CHAT_WINDOW ms. */
const CHAT_BURST = 5;
const CHAT_WINDOW = 5000;

/** One chat line; `slot` is the player's place in the player list and picks the name colour. */
export interface ChatLine {
  name: string;
  slot: number;
  text: string;
  mine: boolean;
}

/** Chat text as it may travel: one line, no control characters, at most CHAT_MAX characters. */
export function cleanChat(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, CHAT_MAX).trim();
}

export interface CoopPlayer {
  pid: string;
  name: string;
  look: string;
  level: number;
  inMission: boolean;
  host: boolean;
}

export interface MissionStart {
  m: string;
  d: number;
  seed: number;
  resume: MissionState | null;
  party: number;
}

/** Fingerprint of maps and content, so only identical builds play together. */
export const CONTENT_VERSION = (() => {
  let h = 2166136261;
  const add = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  };
  for (const [id, m] of Object.entries(MAPS)) add(id + m.rows.join(""));
  add(Object.keys(ENEMIES).join() + Object.keys(ITEMS).join() + Object.keys(SPELLS).join());
  return (h >>> 0).toString(36);
})();

/** What the App provides; keeps this module free of DOM screens. */
export interface CoopHooks {
  changed(): void;
  toast(text: string, kind?: "info" | "warn" | "good"): void;
  /** Guest: the host started (or is in) a mission. */
  start(s: MissionStart, looks: string[]): void;
  /** Guest: an event for the local hero (reward, sound, message). */
  event(ev: NetEvent): void;
  /** Guest: the mission ended for everyone. */
  end(ok: boolean, summary: unknown): void;
  /** Guest: the host left the mission, or the whole game ended. */
  abort(reason: string): void;
  /** Host: another player's hero look must be loaded. */
  needLook(look: string): void;
  /** A chat line from anyone in the game, including our own. */
  chat(line: ChatLine): void;
}

function decodeInput(raw: unknown, prev: InputFrame): InputFrame {
  const r = Array.isArray(raw) ? raw : [];
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const b = n(r[4]);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    mx: clamp(n(r[0])),
    my: clamp(n(r[1])),
    aimX: n(r[2]),
    aimY: n(r[3]),
    attack: (b & 1) !== 0,
    shoot: (b & 2) !== 0,
    hold: (b & 4) !== 0,
    grab: (b & 8) !== 0,
    // One-shot presses stay set until the host's world has used them once.
    click: prev.click || (b & 16) !== 0,
    dodge: prev.dodge || (b & 32) !== 0,
    potion: prev.potion || (b & 64) !== 0,
    interact: prev.interact || (b & 128) !== 0,
    // Spell slot i is bit 8 + i.
    spell: prev.spell.map((v, i) => v || (b & (256 << i)) !== 0),
  };
}

function encodeInput(i: InputFrame): unknown[] {
  const b = (i.attack ? 1 : 0) | (i.shoot ? 2 : 0) | (i.hold ? 4 : 0) | (i.grab ? 8 : 0) | (i.click ? 16 : 0) | (i.dodge ? 32 : 0)
    | (i.potion ? 64 : 0) | (i.interact ? 128 : 0) | i.spell.reduce((m, v, k) => m | (v ? 256 << k : 0), 0);
  const r = (v: number) => Math.round(v * 100) / 100;
  return [r(i.mx), r(i.my), r(i.aimX), r(i.aimY), b];
}

function cleanPlayers(raw: unknown): CoopPlayer[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_PLAYERS).map((x) => {
    const p = (x ?? {}) as Partial<CoopPlayer>;
    return {
      pid: typeof p.pid === "string" ? p.pid.slice(0, 12) : "?",
      name: cleanName(p.name),
      look: typeof p.look === "string" && /^[a-zA-Z]{1,20}$/.test(p.look) ? p.look : "lancelot",
      level: Number.isInteger(p.level) ? Math.max(1, Math.min(99, p.level as number)) : 1,
      inMission: p.inMission === true,
      host: p.host === true,
    };
  });
}

export function cleanStart(raw: Msg): MissionStart | null {
  const m = typeof raw.m === "string" && MAPS[raw.m] ? raw.m : null;
  if (!m) return null;
  const d = Number.isInteger(raw.d) ? Math.max(0, Math.min(3, raw.d as number)) : 0;
  const seed = Number.isInteger(raw.seed) ? (raw.seed as number) >>> 0 : 1;
  const party = Number.isInteger(raw.party) ? Math.max(1, Math.min(MAX_PLAYERS, raw.party as number)) : 1;
  const r = raw.resume as MissionState | null;
  // The resume state only rebuilds the same map picture as the host's (opened gates, chests).
  const resume = r && typeof r === "object" && r.missionId === m && Array.isArray(r.solved) && Array.isArray(r.looted) && Array.isArray(r.defeated)
    ? {
        missionId: m, difficulty: d, checkpoint: Number.isInteger(r.checkpoint) ? Math.max(0, Math.min(50, r.checkpoint)) : 0,
        solved: r.solved.filter((x) => typeof x === "string").slice(0, 500),
        looted: r.looted.filter((x) => typeof x === "string").slice(0, 500),
        defeated: r.defeated.filter((x) => typeof x === "string").slice(0, 500),
        hp: 0, lives: 3, arrows: 40,
      }
    : null;
  return { m, d, seed, resume, party };
}

/** A relayed chat message as a guest receives it; null if it is not usable. */
export function cleanChatLine(msg: Msg, myPid: string): ChatLine | null {
  const text = cleanChat(msg.text);
  if (!text) return null;
  const slot = Number.isInteger(msg.s) ? Math.max(0, Math.min(MAX_PLAYERS - 1, msg.s as number)) : 0;
  return { name: cleanName(msg.n), slot, text, mine: !!myPid && msg.p === myPid };
}

// ---------- host ----------

interface Guest {
  card: HeroCard;
  profile: ProfileData;
  ready: boolean;
  view: GuestView;
  queue: NetEvent[];
  chatTimes: number[];
}

/** How a host opens a game: listed on puddlehold.com, room name, password, seats. */
export interface HostOptions {
  listed: boolean;
  title?: string;
  pw?: string;
  max?: number;
}

export class CoopHost {
  readonly role = "host" as const;
  readonly net = new NetHost();
  readonly guests = new Map<string, Guest>();
  room = "";
  world: World | null = null;
  mission: MissionStart | null = null;
  private snapAcc = 0;
  private announcer: RoomAnnouncer | null = null;
  listed = true;
  /** Room password; only keeps strangers out, the host checks it on join. */
  private pw = "";

  constructor(private me: () => ProfileData, readonly hooks: CoopHooks) {}

  async start(o: HostOptions) {
    this.listed = o.listed;
    this.pw = String(o.pw ?? "").slice(0, 24);
    // Seats chosen in the lobby (2..4, host included).
    const max = Number.isInteger(o.max) && (o.max as number) >= 2 && (o.max as number) <= MAX_PLAYERS ? (o.max as number) : MAX_PLAYERS;
    this.net.max = max;
    this.room = await this.net.start();
    this.net.onJoin = (pid, hello) => this.join(pid, hello);
    this.net.onMessage = (pid, msg) => this.message(pid, msg);
    this.net.onLeave = (pid) => this.leave(pid);
    if (o.listed) {
      const name = cleanRoomName(o.title) ?? randomRoomName(getLang());
      this.announcer = new RoomAnnouncer(this.room, name, max, !!this.pw);
    }
    window.addEventListener("pagehide", this.onUnload);
    this.hooks.changed();
  }

  private onUnload = () => this.stop();

  players(): CoopPlayer[] {
    const p = this.me();
    const list: CoopPlayer[] = [{ pid: "host", name: p.name, look: p.look, level: p.level, inMission: !!this.mission, host: true }];
    for (const [pid, g] of this.guests) list.push({ pid, name: g.card.name, look: g.card.look, level: g.profile.level, inMission: g.ready, host: false });
    return list;
  }

  private join(pid: string, hello: Msg): string | null {
    if (hello.v !== NET_VERSION || hello.cv !== CONTENT_VERSION) return "net_version";
    if (this.pw && String(hello.pw ?? "") !== this.pw) return "net_password";
    const profile = profileFromCard(hello.card);
    const card = heroCard(profile);
    this.guests.set(pid, { card, profile, ready: false, view: new GuestView(), queue: [], chatTimes: [] });
    this.hooks.needLook(profile.look);
    this.net.send(pid, { t: "welcome", pid, room: this.room, players: this.players() });
    if (this.mission) this.net.send(pid, { t: "start", ...this.mission, looks: this.players().map((x) => x.look) });
    this.hooks.toast(t("coop_joined", { n: card.name }), "good");
    this.lobby();
    return null;
  }

  private message(pid: string, msg: Msg) {
    const g = this.guests.get(pid);
    if (!g) return;
    switch (msg.t) {
      case "in": {
        const s = this.world?.slotByPid(pid);
        if (s) s.input = decodeInput(msg.i, s.input);
        return;
      }
      case "prof": {
        g.profile = profileFromCard(msg.card);
        g.card = heroCard(g.profile);
        this.hooks.needLook(g.profile.look);
        this.world?.setProfile(pid, g.profile);
        this.lobby();
        return;
      }
      case "ready": {
        if (!this.mission || !this.world || g.ready) return;
        g.ready = true;
        g.view.reset();
        g.queue = [];
        this.world.addPlayer(pid, g.profile);
        this.lobby();
        return;
      }
      case "leave": {
        g.ready = false;
        this.world?.removePlayer(pid);
        this.lobby();
        return;
      }
      case "go": {
        // A guest travels alone: home to the village or back to a companion.
        const st = this.world?.story;
        if (!st || !g.ready) return;
        if (msg.to === "village") st.goHome(pid);
        else if (msg.to === "friends") st.joinFriend(pid);
        return;
      }
      case "chat": {
        if (!cleanChat(msg.text)) return;
        const now = performance.now();
        g.chatTimes = g.chatTimes.filter((x) => now - x < CHAT_WINDOW);
        if (g.chatTimes.length >= CHAT_BURST) return;
        g.chatTimes.push(now);
        this.relayChat(pid, g.card.name, msg.text);
        return;
      }
    }
  }

  /** The host's own chat line. */
  say(text: string) {
    this.relayChat("host", this.me().name, text);
  }

  /** Sends a chat line to every guest and shows it here; the host is the only one who relays. */
  private relayChat(pid: string, name: string, raw: unknown) {
    const text = cleanChat(raw);
    if (!text) return;
    const slot = Math.max(0, this.players().findIndex((p) => p.pid === pid));
    this.net.broadcast({ t: "chat", p: pid, n: name, s: slot, text });
    this.hooks.chat({ name, slot, text, mine: pid === "host" });
  }

  private leave(pid: string) {
    const g = this.guests.get(pid);
    if (!g) return;
    this.guests.delete(pid);
    this.world?.removePlayer(pid);
    this.hooks.toast(t("coop_left", { n: g.card.name }), "warn");
    this.lobby();
  }

  /** Tells everyone who is in the game. */
  lobby() {
    this.net.broadcast({ t: "lobby", players: this.players() });
    this.hooks.changed();
  }

  missionStarted(w: World, m: MissionDef, resume: MissionState | null) {
    this.world = w;
    w.netLog = { fx: [], texts: [] };
    this.mission = { m: m.id, d: w.difficulty, seed: w.seed, resume, party: w.party };
    for (const g of this.guests.values()) g.ready = false;
    this.net.broadcast({ t: "start", ...this.mission, looks: this.players().map((x) => x.look) });
    this.lobby();
  }

  /** Mission over for everyone (won or lost). */
  missionEnded(ok: boolean, summary: unknown) {
    this.flush();
    for (const [pid, g] of this.guests) if (g.ready) this.net.send(pid, { t: "end", ok, s: summary });
    this.reset();
  }

  /** The host left the mission early. */
  missionAborted() {
    for (const [pid, g] of this.guests) if (g.ready) this.net.send(pid, { t: "abort" });
    this.reset();
  }

  private reset() {
    if (this.world) this.world.netLog = null;
    this.world = null;
    this.mission = null;
    for (const g of this.guests.values()) {
      g.ready = false;
      g.queue = [];
    }
    this.lobby();
  }

  // Event routing: pid "local" is the host's own hero.
  queue(pid: string, ev: NetEvent) {
    const g = this.guests.get(pid);
    if (g?.ready) g.queue.push(ev);
  }

  queueAll(ev: NetEvent) {
    for (const g of this.guests.values()) if (g.ready) g.queue.push(ev);
  }

  guestCount() {
    return this.guests.size;
  }

  /** After each world step: snapshots to the guests a few times a second. */
  afterUpdate(dt: number) {
    this.announcer?.tick(performance.now(), 1 + this.guests.size, !!this.mission);
    this.snapAcc += dt;
    if (this.snapAcc < 1 / SNAP_HZ) return;
    this.snapAcc = 0;
    this.flush();
  }

  private flush() {
    const w = this.world;
    if (!w) return;
    const fresh = w.netLog ?? { fx: [], texts: [] };
    if (w.netLog) w.netLog = { fx: [], texts: [] };
    for (const [pid, g] of this.guests) {
      if (!g.ready) continue;
      const slot = w.slotByPid(pid);
      if (!slot) continue;
      const snap = encodeSnapshot(w, slot, g.view, g.queue.splice(0), fresh);
      if (!this.net.send(pid, snap as unknown as Msg)) g.view.reset(); // dropped: resend objects later
    }
  }

  stop() {
    window.removeEventListener("pagehide", this.onUnload);
    this.announcer?.close();
    this.net.stop();
  }
}

// ---------- guest ----------

export class CoopGuest {
  readonly role = "guest" as const;
  readonly net = new NetGuest();
  room = "";
  pid = "";
  playersList: CoopPlayer[] = [];
  mirror: Mirror | null = null;
  private pending: InputFrame = idleInput();
  private inputAcc = 0;
  private stopped = false;

  constructor(readonly hooks: CoopHooks) {}

  async join(room: string, p: ProfileData, pw = "") {
    this.room = room;
    this.net.onMessage = (m) => this.message(m);
    this.net.onClose = (reason) => {
      if (this.stopped) return;
      this.stopped = true;
      this.mirror = null;
      this.hooks.abort(reason);
    };
    const w = await this.net.start(room, { t: "join", v: NET_VERSION, cv: CONTENT_VERSION, card: heroCard(p), ...(pw ? { pw: pw.slice(0, 24) } : {}) });
    this.pid = typeof w.pid === "string" ? w.pid : "";
    this.playersList = cleanPlayers(w.players);
    this.hooks.changed();
  }

  players() {
    return this.playersList;
  }

  private message(msg: Msg) {
    switch (msg.t) {
      case "lobby":
        this.playersList = cleanPlayers(msg.players);
        this.hooks.changed();
        return;
      case "start": {
        const s = cleanStart(msg);
        const looks = Array.isArray(msg.looks) ? msg.looks.filter((x): x is string => typeof x === "string" && /^[a-zA-Z]{1,20}$/.test(x)).slice(0, MAX_PLAYERS) : [];
        if (s) this.hooks.start(s, looks);
        return;
      }
      case "s":
        if (!this.mirror) return;
        this.mirror.apply(msg as unknown as Snap);
        for (const ev of Array.isArray(msg.ev) ? (msg.ev as NetEvent[]) : []) if (Array.isArray(ev)) this.hooks.event(ev);
        return;
      case "end":
        if (!this.mirror) return;
        this.mirror = null;
        this.hooks.end(msg.ok === true, msg.s);
        return;
      case "abort":
        if (!this.mirror) return;
        this.mirror = null;
        this.hooks.abort("coop_aborted");
        return;
      case "chat": {
        const line = cleanChatLine(msg, this.pid);
        if (line) this.hooks.chat(line);
        return;
      }
    }
  }

  say(text: string) {
    const clean = cleanChat(text);
    if (clean) this.net.send({ t: "chat", text: clean });
  }

  /** Mission world is built: the host may add our hero now. */
  ready(w: World) {
    this.mirror = new Mirror(w);
    this.pending = idleInput();
    this.net.send({ t: "ready" });
  }

  /** Collects input every frame and sends it a few times a second; presses are never lost. */
  input(i: InputFrame, dt: number) {
    const p = this.pending;
    this.pending = {
      ...i,
      attack: i.attack || p.attack,
      shoot: i.shoot || p.shoot,
      click: i.click || p.click,
      dodge: i.dodge || p.dodge,
      potion: i.potion || p.potion,
      interact: i.interact || p.interact,
      spell: i.spell.map((v, k) => v || !!p.spell[k]),
    };
    this.inputAcc += dt;
    if (this.inputAcc < 1 / INPUT_HZ) return;
    this.inputAcc = 0;
    this.net.send({ t: "in", i: encodeInput(this.pending) });
    this.pending = idleInput();
  }

  profile(p: ProfileData) {
    this.net.send({ t: "prof", card: heroCard(p) });
  }

  /** Ask the host to move this hero alone: home to the village or to a companion. */
  go(to: "village" | "friends") {
    this.net.send({ t: "go", to });
  }

  leaveMission() {
    this.mirror = null;
    this.net.send({ t: "leave" });
  }

  stop() {
    this.stopped = true;
    this.mirror = null;
    this.net.stop();
  }
}

export type Coop = CoopHost | CoopGuest;
