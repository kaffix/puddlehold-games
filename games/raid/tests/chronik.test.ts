import { describe, expect, it, vi } from "vitest";
import { OutingTracker, buildPayload, createPresence, sendOuting, type OutingReport } from "../src/net/chronik";

const presence = () => ({ open: vi.fn(), start: vi.fn(), stop: vi.fn() });

describe("Lande unter in the Puddlehold Chronik", () => {
  it("counts one trip from entering the world to the camp, paused time excluded", () => {
    const p = presence();
    const sent: OutingReport[] = [];
    const t = new OutingTracker(p, (r) => sent.push(r));
    expect(p.open).toHaveBeenCalledOnce();
    t.frame(0.1, false, false, 10, false);
    expect(p.start).not.toHaveBeenCalled();
    for (let i = 0; i < 900; i++) t.frame(0.1, true, true, 10 + Math.floor(i / 30), false);
    for (let i = 0; i < 600; i++) t.frame(0.1, true, false, 40, false); // paused
    expect(p.start).toHaveBeenCalledOnce();
    t.frame(0.1, false, false, 40, false);
    expect(p.stop).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
    expect(sent[0].mode).toBe("single");
    expect(sent[0].result).toBe("quit");
    expect(sent[0].kills).toBe(30);
    expect(sent[0].dur).toBeCloseTo(90, 0);
  });

  it("a beaten boss is a win, a fall without one a loss, co-op is multi", () => {
    const sent: OutingReport[] = [];
    const t = new OutingTracker(presence(), (r) => sent.push(r));
    t.frame(0.1, true, true, 0, false);
    t.heroFell();
    t.bossBeaten();
    t.end(5);
    t.frame(0.1, true, true, 5, true);
    t.heroFell();
    t.end(5);
    t.end(5); // nothing running: no second report
    expect(sent.map((r) => [r.result, r.mode])).toEqual([["win", "single"], ["loss", "multi"]]);
  });

  it("sends the worker's v1 contract without names, clamped to its limits", async () => {
    expect(buildPayload({ mode: "single", dur: 20_000.4, result: "win", kills: 9 })).toEqual({ v: 1, game: "raid", mode: "single", dur: 10_800, result: "win", kills: 9 });
    expect(buildPayload({ mode: "multi", dur: 61, result: "quit", kills: 99_999 }).kills).toBe(61 * 20);
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    expect(await sendOuting({ mode: "single", dur: 30, result: "quit", kills: 1 }, { api: async () => "https://c.example", fetch: f })).toBe(false);
    expect(await sendOuting({ mode: "single", dur: 120, result: "quit", kills: 1 }, { api: async () => null, fetch: f })).toBe(false);
    expect(await sendOuting({ mode: "single", dur: 120, result: "quit", kills: 1 }, { api: async () => "https://c.example", fetch: f })).toBe(true);
    expect(f).toHaveBeenCalledOnce();
    expect(f.mock.calls[0][0]).toBe("https://c.example/v1/match");
  });

  it("presence beats menu, then playing, under one random id; nothing off puddlehold.com", async () => {
    const f = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const win = { setInterval: vi.fn(), addEventListener: vi.fn() } as unknown as Window;
    const doc = { hidden: false, addEventListener: vi.fn() } as unknown as Document;
    const p = createPresence({ api: async () => "https://c.example", fetch: f, win, doc });
    p.open();
    await Promise.resolve();
    await Promise.resolve();
    p.start();
    p.stop();
    const bodies = f.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(bodies.map((b) => b.st ?? "play")).toEqual(["menu", "play", "menu"]);
    expect(new Set(bodies.map((b) => b.sid)).size).toBe(1);
    expect(bodies[0].game).toBe("raid");
    const g = vi.fn();
    const off = createPresence({ api: async () => null, fetch: g, win, doc });
    off.start();
    await Promise.resolve();
    expect(g).not.toHaveBeenCalled();
  });
});
