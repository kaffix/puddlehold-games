import { describe, expect, it } from "vitest";
import { LOBBY_MAX, LobbyHub, applyLobbyMsg, cleanPlayer, lobbyRoom, type LobbyPlayer } from "../src/net/lobby";
import type { Msg } from "../src/net/p2p";
import type { ChatLine } from "../src/net/coop";

function fakeNet() {
  const sent: { to: string; msg: Msg }[] = [];
  return {
    sent,
    send: (to: string, msg: Msg) => void sent.push({ to, msg }),
    broadcast: (msg: Msg) => void sent.push({ to: "*", msg }),
  };
}
const me = (name: string, status: LobbyPlayer["status"] = "camp") => ({ name, look: "lancelot", level: 3, status });

describe("lobby net", () => {
  it("channel ids differ per channel", () => {
    expect(lobbyRoom(1)).not.toBe(lobbyRoom(2));
    expect(lobbyRoom(1)).toMatch(/^[a-z0-9-]+$/);
  });

  it("checks player entries from other browsers", () => {
    expect(cleanPlayer({ name: "<b>x</b>", look: "nope", level: 999, status: "hack" }, "p1")).toEqual({
      pid: "p1", name: "bx/b", look: "lancelot", level: expect.any(Number), status: "camp",
    });
    expect(cleanPlayer({ name: "Anna", look: "robin", level: 7, status: "mission" }, "p2")).toMatchObject({ name: "Anna", look: "robin", level: 7, status: "mission" });
  });

  it("host welcomes a guest with everyone and tells the others", () => {
    const net = fakeNet();
    const hub = new LobbyHub(net, { pid: "h", ...me("Wirt") }, () => {});
    expect(hub.join("p1", { t: "join", me: me("Anna") })).toBeNull();
    expect(net.sent[0]).toMatchObject({ to: "p1", msg: { t: "welcome", pid: "p1" } });
    net.sent.length = 0;
    hub.join("p2", { t: "join", me: me("Bert") });
    expect((net.sent[0].msg.players as unknown[]).length).toBe(2);
    expect(net.sent[1]).toMatchObject({ to: "p1", msg: { t: "add", pid: "p2" } });
    hub.message("p2", { t: "set", me: me("Bert", "mission") }, 0);
    expect(hub.others.get("p2")?.status).toBe("mission");
    hub.leave("p1");
    expect(net.sent.at(-1)).toEqual({ to: "*", msg: { t: "del", pid: "p1" } });
  });

  it(`refuses hero ${LOBBY_MAX + 1}`, () => {
    const hub = new LobbyHub(fakeNet(), { pid: "h", ...me("Wirt") }, () => {});
    for (let i = 1; i < LOBBY_MAX; i++) expect(hub.join(`p${i}`, { t: "join", me: me(`H${i}`) })).toBeNull();
    expect(hub.join("p999", { t: "join", me: me("Zu viel") })).toBe("net_full");
  });

  it("relays chat with a flood guard", () => {
    const lines: ChatLine[] = [];
    const hub = new LobbyHub(fakeNet(), { pid: "h", ...me("Wirt") }, (l) => lines.push(l));
    hub.join("p1", { t: "join", me: me("Anna") });
    for (let i = 0; i < 8; i++) hub.message("p1", { t: "chat", text: `hallo ${i}` }, 1000 + i);
    expect(lines.length).toBe(5);
    expect(lines[0]).toMatchObject({ name: "Anna", text: "hallo 0", mine: false });
    hub.message("p1", { t: "chat", text: "später" }, 7000);
    hub.say("Willkommen");
    expect(lines.slice(-2).map((l) => l.mine)).toEqual([false, true]);
  });

  it("guests follow the host's messages", () => {
    const others = new Map<string, LobbyPlayer>();
    applyLobbyMsg(others, { t: "add", pid: "h", me: me("Wirt") }, "p1");
    applyLobbyMsg(others, { t: "add", pid: "p1", me: me("Ich") }, "p1");
    expect([...others.keys()]).toEqual(["h"]);
    applyLobbyMsg(others, { t: "set", pid: "h", me: me("Wirt", "coop") }, "p1");
    expect(others.get("h")?.status).toBe("coop");
    expect(applyLobbyMsg(others, { t: "chat", p: "p1", n: "Ich", text: " hi\u0007 " }, "p1")).toMatchObject({ text: "hi", mine: true });
    applyLobbyMsg(others, { t: "del", pid: "h" }, "p1");
    expect(others.size).toBe(0);
  });
});
