import { afterEach, describe, expect, it, vi } from "vitest";
import { newProfile } from "../src/game/profile";
import { heroCard } from "../src/net/profile";
import { CONTENT_VERSION, CoopHost } from "../src/net/coop";
import { NET_VERSION, type Msg } from "../src/net/p2p";
import { ROOM_MODE, RoomAnnouncer, cleanRoomName, randomRoomName } from "../src/net/rooms";
import { GAMES, readHandover } from "../src/vendor/puddlehold-lobby/lobby.js";

const noop = () => undefined;

function host(pw: string) {
  const h = new CoopHost(() => newProfile("Hans"), { changed: noop, toast: noop, start: noop, event: noop, end: noop, abort: noop, needLook: noop, chat: noop });
  (h.net as unknown as { send: (pid: string, m: Msg) => boolean }).send = () => true;
  (h.net as unknown as { broadcast: (m: Msg) => void }).broadcast = noop;
  (h as unknown as { pw: string }).pw = pw;
  const join = (extra: Record<string, unknown>) =>
    (h as unknown as { join: (pid: string, m: Msg) => string | null }).join("p1", { t: "join", v: NET_VERSION, cv: CONTENT_VERSION, card: heroCard(newProfile("Gast")), ...extra });
  return { h, join };
}

describe("lobby rooms", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lets a guest in only with the room's password", () => {
    expect(host("geheim").join({})).toBe("net_password");
    expect(host("geheim").join({ pw: "falsch" })).toBe("net_password");
    expect(host("geheim").join({ pw: "geheim" })).toBeNull();
    expect(host("").join({})).toBeNull();
  });

  it("announces seats, password lock and the lobby mode", () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return Promise.resolve({ status: 200 });
    });
    vi.stubGlobal("location", { hostname: "example.test", origin: "https://example.test", search: "" });
    const a = new RoomAnnouncer("12345678", "Sturm 12", 3, true);
    (a as unknown as { base: string }).base = "https://chronik.test";
    a.tick(0, 1, false);
    expect(bodies[0]).toMatchObject({ game: "raid", room: "12345678", name: "Sturm 12", n: 1, max: 3, lock: true, run: false, mode: ROOM_MODE });
  });

  it("lists a room without a title under a random name, never the hero's", async () => {
    for (const lang of ["de", "en"] as const) expect(cleanRoomName(randomRoomName(lang))).not.toBeNull();
    vi.stubGlobal("window", { addEventListener: noop, removeEventListener: noop });
    const { h } = host("");
    (h.net as unknown as { start: () => Promise<string> }).start = () => Promise.resolve("12345678");
    await h.start({ listed: true });
    const name = (h as unknown as { announcer: { name: string } }).announcer.name;
    expect(cleanRoomName(name)).toBe(name);
    expect(name).not.toContain("Hans");
  });

  it("matches the mode ids the shared lobby lists for Raid", () => {
    const ids = GAMES.raid.modes.map((m) => m.id);
    expect(ids).toContain(ROOM_MODE);
    expect(ids).toContain("solo");
    expect(GAMES.raid.modes.find((m) => m.id === ROOM_MODE)?.max).toBe(4);
  });

  it("reads hand-overs from other lobbies", () => {
    const store = new Map<string, string>();
    const ss = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage;
    store.set("puddlehold.create", JSON.stringify({ game: "raid", title: "Sturm 12", pw: "x", max: 3, t: Date.now() }));
    expect(readHandover("raid", { search: "?new=coop" } as Location, ss)).toEqual({ kind: "create", mode: "coop", title: "Sturm 12", pw: "x", max: 3 });
    expect(readHandover("raid", { search: "?play=solo" } as Location, ss)).toEqual({ kind: "solo", mode: "solo" });
    expect(readHandover("raid", { search: "?room=12345678&join=1" } as Location, ss)).toEqual({ kind: "join", room: "12345678", pw: "" });
  });
});
