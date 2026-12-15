import { beforeEach, describe, expect, it } from "vitest";
import { SaveStore, KEEP } from "../src/save/store";

let n = 0;
let store: SaveStore;
const rec = (v: number) => ({ blob: new Uint8Array([v]), meta: { name: "A", level: v, playtimeSec: v, savedAt: v, location: "x" } });
const DAY = 86_400_000;

beforeEach(async () => {
  store = await SaveStore.open(`store-test-${n++}`);
});

describe("SaveStore", () => {
  it("keeps the old save as backup on every write", async () => {
    await store.writeSlot(0, rec(1), { now: 1000 });
    await store.writeSlot(0, rec(2), { now: 2000 });
    expect((await store.readSlot(0))?.blob[0]).toBe(2);
    const autos = (await store.listBackups(0)).filter((b) => b.kind === "auto");
    expect(autos.map((b) => b.blob[0])).toEqual([1]);
  });

  it("rotates auto backups", async () => {
    for (let i = 1; i <= 12; i++) await store.writeSlot(0, rec(i), { now: i * 1000 });
    const autos = (await store.listBackups(0)).filter((b) => b.kind === "auto");
    expect(autos.length).toBe(KEEP.auto);
    expect(autos.map((b) => b.blob[0])).toEqual([11, 10, 9, 8, 7]);
  });

  it("keeps one daily copy per day for a week", async () => {
    for (let d = 0; d < 10; d++) {
      await store.writeSlot(0, rec(d * 2 + 1), { now: Date.UTC(2026, 0, 1) + d * DAY });
      await store.writeSlot(0, rec(d * 2 + 2), { now: Date.UTC(2026, 0, 1) + d * DAY + 1000 });
    }
    const daily = (await store.listBackups(0)).filter((b) => b.kind === "daily");
    expect(daily.length).toBe(KEEP.daily);
    expect(new Set(daily.map((b) => b.day)).size).toBe(KEEP.daily);
  });

  it("keeps tagged boss copies", async () => {
    await store.writeSlot(0, rec(1), { tag: "boss", now: 1 });
    expect((await store.listBackups(0)).some((b) => b.kind === "boss" && b.blob[0] === 1)).toBe(true);
  });

  it("leaves the previous state intact when a write fails midway", async () => {
    await store.writeSlot(0, rec(1), { now: 1000 });
    await expect(store.writeSlot(0, rec(2), { now: 2000, failForTest: true })).rejects.toThrow();
    expect((await store.readSlot(0))?.blob[0]).toBe(1);
    expect((await store.listBackups(0)).filter((b) => b.kind === "auto")).toHaveLength(0);
  });

  it("separates slots", async () => {
    await store.writeSlot(0, rec(1));
    await store.writeSlot(2, rec(3));
    const slots = await store.listSlots();
    expect([...slots.keys()].sort()).toEqual([0, 2]);
    expect(await store.listBackups(1)).toHaveLength(0);
  });

  it("keeps a deleted profile as backup", async () => {
    await store.writeSlot(1, rec(7));
    await store.deleteSlot(1);
    expect(await store.readSlot(1)).toBeUndefined();
    expect((await store.listBackups(1)).some((b) => b.kind === "deleted" && b.blob[0] === 7)).toBe(true);
  });
});
