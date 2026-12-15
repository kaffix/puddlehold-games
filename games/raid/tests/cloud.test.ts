import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/net/api", () => ({ loadApi: async () => "https://chronik.test" }));

import { SaveService } from "../src/save/saveService";
import { CloudSync } from "../src/save/cloud";
import { newProfile, addXp } from "../src/game/profile";
import { peekHeader } from "../src/save/format";
import { fromB64 } from "../src/save/cloud";

// The worker's save routes, in memory (same rules as worker/src/accounts.js: versions per slot,
// a write with an outdated `prev` is refused unless forced).
class FakeCloud {
  slots = new Map<number, { ts: number; meta: unknown; data: string }>();
  clock = 1000;
  calls: string[] = [];
  offline = false;
  async fetch(url: string, init: RequestInit) {
    if (this.offline) throw new TypeError("offline");
    const path = new URL(url).pathname;
    const b = JSON.parse(String(init.body));
    this.calls.push(path);
    const ok = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
    if (b.token !== "tok") return new Response(JSON.stringify({ error: "session" }), { status: 401 });
    if (path === "/v1/save/list") return ok({ name: "Hans", slots: [...this.slots].map(([slot, s]) => ({ slot, ts: s.ts, meta: s.meta })) });
    if (path === "/v1/save/get") {
      const s = this.slots.get(b.slot);
      return s ? ok({ slot: b.slot, ...s }) : new Response(JSON.stringify({ error: "empty" }), { status: 404 });
    }
    if (path === "/v1/save/put") {
      const cur = this.slots.get(b.slot);
      if (cur && !b.force && cur.ts !== b.prev) return new Response(JSON.stringify({ error: "conflict", ts: cur.ts }), { status: 409 });
      if (b.data === null) {
        this.slots.delete(b.slot);
        return ok({ ts: null });
      }
      const ts = ++this.clock;
      this.slots.set(b.slot, { ts, meta: b.meta, data: b.data });
      return ok({ ts });
    }
    return new Response("{}", { status: 404 });
  }
  profileIn(slot: number) {
    const s = this.slots.get(slot);
    return s ? peekHeader(fromB64(s.data)).profileId : null;
  }
}

let n = 0;
let cloud: FakeCloud;
beforeEach(() => {
  cloud = new FakeCloud();
  vi.stubGlobal("fetch", (u: string, i: RequestInit) => cloud.fetch(u, i));
});

async function device() {
  const saves = await SaveService.open(`cloud-test-${n++}`);
  const sync = new CloudSync(saves.store);
  sync.session = { name: "Hans", token: "tok" };
  saves.cloud = sync;
  return { saves, sync };
}

async function settle(sync: CloudSync) {
  await new Promise((r) => setTimeout(r, 0));
  await sync.flush();
}

describe("cloud saves", () => {
  it("first sign-in uploads the local heroes, later saves follow", async () => {
    const { saves, sync } = await device();
    const p = newProfile("Lanze");
    saves.cloud = null; // played before signing in
    await saves.saveNow(1, p, "Lager");
    saves.cloud = sync;
    const r = await sync.sync();
    expect(r).toEqual({ downloaded: 0, uploaded: 1, displaced: 0 });
    expect(cloud.profileIn(1)).toBe(p.profileId);
    expect(sync.state).toBe("synced");

    addXp(p, 300);
    await saves.saveNow(1, p, "Mission 1");
    await settle(sync);
    expect((cloud.slots.get(1)!.meta as { level: number }).level).toBe(p.level);
    // A second sync has nothing to do.
    expect(await sync.sync()).toEqual({ downloaded: 0, uploaded: 0, displaced: 0 });
  });

  it("a cleared browser gets its heroes back on sign-in", async () => {
    const a = await device();
    const p = newProfile("Ritter");
    addXp(p, 2000);
    await a.saves.saveNow(0, p, "Burg");
    await settle(a.sync);

    const b = await device(); // empty browser
    const r = await b.sync.sync();
    expect(r.downloaded).toBe(1);
    const loaded = await b.saves.load(0);
    expect(loaded?.profile).toEqual(p);
  });

  it("a cloud hero never overwrites a different local hero", async () => {
    const a = await device();
    const theirs = newProfile("Wolke");
    await a.saves.saveNow(0, theirs, "x");
    await settle(a.sync);

    const b = await device();
    b.saves.cloud = null;
    const mine = newProfile("Hier");
    await b.saves.saveNow(0, mine, "x");
    b.saves.cloud = b.sync;
    const r = await b.sync.sync();
    expect(r.downloaded).toBe(1);
    expect((await b.saves.load(0))?.profile.profileId).toBe(mine.profileId);
    expect((await b.saves.load(1))?.profile.profileId).toBe(theirs.profileId);
    // The cloud now holds both, in the same places.
    expect(cloud.profileIn(0)).toBe(mine.profileId);
    expect(cloud.profileIn(1)).toBe(theirs.profileId);
  });

  it("the newer state of the same hero wins on sign-in", async () => {
    const a = await device();
    const p = newProfile("Held");
    await a.saves.saveNow(0, p, "x");
    await settle(a.sync);
    const b = await device();
    await b.sync.sync();

    // Device A plays on.
    p.playtimeSec = 900;
    p.currency.taler = 555;
    await a.saves.saveNow(0, p, "x");
    await settle(a.sync);

    expect((await b.sync.sync()).downloaded).toBe(1);
    expect((await b.saves.load(0))?.profile.currency.taler).toBe(555);
  });

  it("a save from another device in between is kept as a backup, this device wins", async () => {
    const a = await device();
    const b = await device();
    const p = newProfile("Doppel");
    await a.saves.saveNow(0, p, "x");
    await settle(a.sync);
    await b.sync.sync();

    const pa = structuredClone(p);
    pa.currency.taler = 111;
    await a.saves.saveNow(0, pa, "x");
    await settle(a.sync);

    const pb = (await b.saves.load(0))!.profile;
    pb.currency.taler = 222;
    await b.saves.saveNow(0, pb, "x");
    await settle(b.sync);

    const g = await (await cloud.fetch("https://chronik.test/v1/save/get", { body: JSON.stringify({ token: "tok", slot: 0 }) } as RequestInit)).json();
    expect(peekHeader(fromB64(g.data)).profileId).toBe(p.profileId);
    expect((await (await device()).sync.sync()).downloaded).toBe(1);
    const backups = await b.saves.listBackups(0);
    expect(backups.some((x) => x.kind === "import")).toBe(true);
  });

  it("deleting a hero clears its cloud slot", async () => {
    const { saves, sync } = await device();
    await saves.saveNow(2, newProfile("Weg"), "x");
    await settle(sync);
    expect(cloud.slots.has(2)).toBe(true);
    await saves.deleteProfile(2);
    expect(cloud.slots.has(2)).toBe(false);
  });

  it("a hero deleted offline stays deleted when the cloud is back", async () => {
    const { saves, sync } = await device();
    await saves.saveNow(0, newProfile("Weg"), "x");
    await settle(sync);
    expect(cloud.slots.has(0)).toBe(true);
    cloud.offline = true;
    await saves.deleteProfile(0);
    cloud.offline = false;
    const r = await sync.sync();
    expect(r.downloaded).toBe(0);
    expect(cloud.slots.has(0)).toBe(false);
    // Only the slot is empty; the local "deleted" backup still allows a restore.
    expect((await saves.listProfiles()).has(0)).toBe(false);
  });

  it("a hero deleted while signed out stays deleted after signing in again", async () => {
    const { saves, sync } = await device();
    const p = newProfile("Weg");
    await saves.saveNow(1, p, "x");
    await settle(sync);
    const session = sync.session;
    saves.cloud = null;
    sync.session = null;
    await saves.deleteProfile(1);
    sync.session = session;
    saves.cloud = sync;
    expect((await sync.sync()).downloaded).toBe(0);
    expect(cloud.profileIn(1)).toBeNull();
    // The same hero brought back from a save file is a wish, not a ghost: it goes up again.
    await saves.importBytes(2, (await saves.store.listBackups(1).then((b) => b.find((x) => x.kind === "deleted")))!.blob);
    await sync.sync();
    expect(cloud.profileIn(2)).toBe(p.profileId);
  });

  it("offline saves wait and go up later; the browser copy is never blocked", async () => {
    const { saves, sync } = await device();
    cloud.offline = true;
    const p = newProfile("Funkloch");
    await saves.saveNow(0, p, "x");
    await settle(sync);
    expect(sync.state).toBe("offline");
    expect((await saves.load(0))?.profile.name).toBe("Funkloch");
    cloud.offline = false;
    await sync.flush();
    expect(cloud.profileIn(0)).toBe(p.profileId);
    expect(sync.state).toBe("synced");
  });

  it("an expired session signs out and stops uploading", async () => {
    const { saves, sync } = await device();
    let expired = false;
    sync.onExpired = () => (expired = true);
    sync.session = { name: "Hans", token: "alt" };
    await saves.saveNow(0, newProfile("X"), "x");
    await settle(sync);
    expect(expired).toBe(true);
    expect(sync.session).toBeNull();
    expect(cloud.slots.size).toBe(0);
  });
});
