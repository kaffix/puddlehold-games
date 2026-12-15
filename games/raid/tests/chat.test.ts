import { describe, expect, it } from "vitest";
import { newProfile } from "../src/game/profile";
import { heroCard } from "../src/net/profile";
import { GuestView } from "../src/net/snapshot";
import { CHAT_MAX, CoopHost, cleanChat, cleanChatLine, type ChatLine } from "../src/net/coop";
import type { Msg } from "../src/net/p2p";

function host() {
  const lines: ChatLine[] = [];
  const sent: Msg[] = [];
  const noop = () => undefined;
  const h = new CoopHost(() => newProfile("Hans"), {
    changed: noop, toast: noop, start: noop, event: noop, end: noop, abort: noop, needLook: noop,
    chat: (l) => lines.push(l),
  });
  (h.net as unknown as { broadcast: (m: Msg) => void }).broadcast = (m) => sent.push(m);
  const p = newProfile("Gast", "jeanne");
  h.guests.set("p1", { card: heroCard(p), profile: p, ready: false, view: new GuestView(), queue: [], chatTimes: [] });
  const fromGuest = (text: unknown) => (h as unknown as { message: (pid: string, m: Msg) => void }).message("p1", { t: "chat", text });
  return { h, lines, sent, fromGuest };
}

describe("co-op chat", () => {
  it("keeps one clean line of limited length", () => {
    expect(cleanChat("  hallo\n\twelt  ")).toBe("hallo welt");
    expect(cleanChat(42)).toBe("");
    expect(cleanChat("   ")).toBe("");
    expect(cleanChat("x".repeat(500))).toHaveLength(CHAT_MAX);
  });

  it("relays the host's and guests' lines to everyone with the sender's name", () => {
    const { h, lines, sent, fromGuest } = host();
    h.say("Auf zur Burg!");
    fromGuest("Bin dabei");
    expect(sent).toEqual([
      { t: "chat", p: "host", n: "Hans", s: 0, text: "Auf zur Burg!" },
      { t: "chat", p: "p1", n: "Gast", s: 1, text: "Bin dabei" },
    ]);
    expect(lines.map((l) => [l.name, l.slot, l.mine])).toEqual([["Hans", 0, true], ["Gast", 1, false]]);
  });

  it("drops empty lines and floods from one guest", () => {
    const { sent, fromGuest } = host();
    fromGuest("   ");
    for (let i = 0; i < 20; i++) fromGuest(`spam ${i}`);
    expect(sent).toHaveLength(5);
  });

  it("checks relayed lines on the guest side", () => {
    expect(cleanChatLine({ t: "chat", p: "p2", n: "<b>X</b>", s: 9, text: "hi" }, "p2")).toEqual({ name: "bX/b", slot: 3, text: "hi", mine: true });
    expect(cleanChatLine({ t: "chat", n: "A", text: "" }, "p1")).toBeNull();
  });
});
