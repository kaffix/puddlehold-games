import { beforeEach, describe, expect, it } from "vitest";
import { SaveService, bytesToProfile, profileToBytes, ProfileDecodeError } from "../src/save/saveService";
import { encodeSave, bytesToCode, codeToBytes } from "../src/save/format";
import { newProfile, addXp } from "../src/game/profile";
import { MIGRATIONS } from "../src/save/migrate";

let n = 0;
let svc: SaveService;
beforeEach(async () => {
  svc = await SaveService.open(`svc-test-${n++}`);
});

describe("SaveService", () => {
  it("saves and loads a profile", async () => {
    const p = newProfile("Hans");
    addXp(p, 500);
    await svc.saveNow(0, p, "Lager");
    const r = await svc.load(0);
    expect(r?.profile).toEqual(p);
    expect(r?.source).toBe("main");
    expect((await svc.listProfiles()).get(0)?.name).toBe("Hans");
  });

  it("falls back to the newest valid backup when the main save is broken", async () => {
    const p = newProfile("A");
    await svc.saveNow(0, p, "x");
    p.currency.taler = 77;
    await svc.saveNow(0, p, "x");
    // Corrupt the main record directly in IndexedDB.
    const main = (await svc.store.readSlot(0))!;
    const broken = main.blob.slice();
    broken[broken.length - 3] ^= 0xff;
    await svc.store.writeSlot(0, { blob: broken, meta: main.meta });
    const r = await svc.load(0);
    expect(r?.source).toBe("backup");
    expect(r?.profile.currency.taler).toBe(77);
    expect(r?.skipped).toBe(1);
  });

  it("rejects a correctly encrypted but implausible save", async () => {
    const p = newProfile("A");
    p.level = 40; // without the XP
    const bytes = await encodeSave({ schemaVersion: 1, profileId: p.profileId, playtimeSec: 0, data: p });
    await expect(bytesToProfile(bytes)).rejects.toMatchObject({ reason: "implausible" });
  });

  it("rejects a payload whose id differs from the header", async () => {
    const p = newProfile("A");
    const other = newProfile("B");
    const bytes = await encodeSave({ schemaVersion: 1, profileId: other.profileId, playtimeSec: 0, data: p });
    await expect(bytesToProfile(bytes)).rejects.toBeInstanceOf(ProfileDecodeError);
  });

  it("exports and imports via file bytes and save code", async () => {
    const p = newProfile("Wanderer");
    await svc.saveNow(0, p, "x");
    const bytes = (await svc.exportBytes(0))!;
    const imported = await svc.importBytes(2, codeToBytes(bytesToCode(bytes)));
    expect(imported).toEqual(p);
    expect((await svc.load(2))?.profile.name).toBe("Wanderer");
  });

  it("keeps the replaced profile when importing over it", async () => {
    const a = newProfile("Alt");
    await svc.saveNow(1, a, "x");
    await svc.importBytes(1, await profileToBytes(newProfile("Neu")));
    const backups = await svc.listBackups(1);
    expect(backups.some((b) => b.kind === "import" && b.meta.name === "Alt")).toBe(true);
  });

  it("coalesces scheduled saves and flushes them", async () => {
    const p = newProfile("A");
    svc.schedule(0, p, "x", 10_000);
    p.currency.taler = 5;
    svc.schedule(0, p, "x", 10_000);
    expect(await svc.store.readSlot(0)).toBeUndefined();
    await svc.flush(0);
    expect((await svc.load(0))?.profile.currency.taler).toBe(5);
  });

  it("serialises concurrent saves", async () => {
    const p = newProfile("A");
    const writes = [];
    for (let i = 0; i < 20; i++) {
      p.currency.taler = i;
      writes.push(svc.saveNow(0, p, "x"));
    }
    await Promise.all(writes);
    expect((await svc.load(0))?.profile.currency.taler).toBe(19);
  });

  it("migrates old schemas and keeps a pre-migration copy", async () => {
    const p = newProfile("Alt");
    const old = { ...p } as Record<string, unknown>;
    delete old.shopSeed; // pretend schema 0 had no shop
    const bytes = await encodeSave({ schemaVersion: 0, profileId: p.profileId, playtimeSec: 0, data: old });
    MIGRATIONS[0] = (d) => ({ ...d, shopSeed: 1 });
    try {
      await svc.store.writeSlot(0, { blob: bytes, meta: { name: "Alt", level: 1, playtimeSec: 0, savedAt: 0, location: "x" } });
      const r = await svc.load(0);
      expect(r?.migrated).toBe(true);
      expect(r?.profile.shopSeed).toBe(1);
      expect((await svc.listBackups(0)).some((b) => b.kind === "premigration")).toBe(true);
    } finally {
      delete MIGRATIONS[0];
    }
  });

  it("refuses saves from a newer game version instead of breaking them", async () => {
    const p = newProfile("Zukunft");
    const bytes = await encodeSave({ schemaVersion: 99, profileId: p.profileId, playtimeSec: 0, data: p });
    await expect(bytesToProfile(bytes)).rejects.toMatchObject({ reason: "newer" });
  });
});
