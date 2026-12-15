// Cloud copy of the three hero slots for a signed-in player. The browser keeps working as before
// (IndexedDB is the copy the game plays from); every save is also uploaded, at most every few
// seconds and right away on leaving. Signing in on a new or cleared browser brings the heroes back.
//
// Sync state per account and slot: the cloud version (`ts`) and the local save (`savedAt` from
// the save header) that were identical at the last upload or download. From that it is clear
// which side changed since.

import { AccountError, call, normName, storeSession, type Session } from "../net/account";
import { peekHeader } from "./format";
import { bytesToProfile, deletedHeroes, metaFrom, setDeletedHeroes, type Mirror } from "./saveService";
import type { SaveStore } from "./store";

export const SLOTS = 3;
const UPLOAD_GAP_MS = 15_000;
const RETRY_MS = 60_000;

export type CloudState = "off" | "syncing" | "synced" | "pending" | "offline" | "expired";

interface SlotSync {
  ts: number;
  savedAt: number;
}
type SyncState = Record<number, SlotSync | undefined>;

interface CloudSlot {
  slot: number;
  ts: number;
  meta: CloudMeta | null;
}

export interface CloudMeta {
  profileId: string;
  savedAt: number;
  playtimeSec: number;
  name: string;
  look?: string;
  level: number;
  location: string;
}

export interface SyncReport {
  downloaded: number;
  uploaded: number;
  /** A local hero had to make room for a cloud hero; it stays in the slot's backups. */
  displaced: number;
}

export function toB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class CloudSync implements Mirror {
  session: Session | null = null;
  state: CloudState = "off";
  lastSync = 0;
  private listeners = new Set<(s: CloudState) => void>();
  private pending = new Map<number, Uint8Array>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastUpload = 0;
  private chain: Promise<unknown> = Promise.resolve();
  /** Called when the worker no longer knows the session (signed out elsewhere, expired). */
  onExpired: (() => void) | null = null;

  constructor(private store: SaveStore) {}

  onState(fn: (s: CloudState) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(s: CloudState) {
    this.state = s;
    if (s === "synced") this.lastSync = Date.now();
    for (const fn of this.listeners) fn(s);
  }

  private kvKey() {
    return `cloud:${normName(this.session!.name)}`;
  }

  private async syncState(): Promise<SyncState> {
    return (await this.store.getKv<SyncState>(this.kvKey())) ?? {};
  }

  private async setSlotSync(slot: number, v: SlotSync | undefined) {
    const s = await this.syncState();
    s[slot] = v;
    await this.store.setKv(this.kvKey(), s);
  }

  /** Resolves when no upload or sync is running (before a hero opens). */
  settled(): Promise<void> {
    return this.chain.then(() => undefined);
  }

  /** Runs one job at a time, so uploads and the sign-in sync never interleave. */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private fail(e: unknown) {
    if (e instanceof AccountError && e.code === "session") {
      this.session = null;
      storeSession(null);
      this.pending.clear();
      this.set("expired");
      this.onExpired?.();
      return;
    }
    this.set("offline");
    this.later(RETRY_MS);
  }

  private later(ms: number) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  // ---------- Mirror: every local save ----------

  async write(slot: number, bytes: Uint8Array): Promise<void> {
    if (!this.session) return;
    this.pending.set(slot, bytes);
    this.set("pending");
    const wait = this.lastUpload + UPLOAD_GAP_MS - Date.now();
    if (wait <= 0) await this.flush();
    else this.later(wait);
  }

  /** Uploads waiting saves now (leaving the mission or the tab). */
  flush(keepalive = false): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.queue(async () => {
      if (!this.session || this.pending.size === 0) return;
      const jobs = [...this.pending];
      this.pending.clear();
      this.lastUpload = Date.now();
      try {
        for (const [slot, bytes] of jobs) await this.upload(slot, bytes, false, keepalive);
        if (this.pending.size === 0) this.set("synced");
      } catch (e) {
        // Keep what did not go up; newer saves of the same slot win.
        for (const [slot, bytes] of jobs) if (!this.pending.has(slot)) this.pending.set(slot, bytes);
        this.fail(e);
      }
    });
  }

  private async upload(slot: number, bytes: Uint8Array, force: boolean, keepalive = false) {
    const st = await this.syncState();
    const h = peekHeader(bytes);
    const rec = await this.store.readSlot(slot);
    const meta: CloudMeta = {
      profileId: h.profileId,
      savedAt: h.savedAt,
      playtimeSec: h.playtimeSec,
      name: rec?.meta.name ?? "",
      look: rec?.meta.look,
      level: rec?.meta.level ?? 1,
      location: rec?.meta.location ?? "",
    };
    const body = { token: this.session!.token, slot, prev: st[slot]?.ts ?? null, data: toB64(bytes), meta, force };
    try {
      const r = await call<{ ts: number }>("/v1/save/put", body, { keepalive: keepalive && body.data.length < 60_000 });
      await this.setSlotSync(slot, { ts: r.ts, savedAt: h.savedAt });
    } catch (e) {
      if (!(e instanceof AccountError) || e.code !== "conflict" || force) throw e;
      // Another device saved this slot in the meantime. This one is playing now, so it wins,
      // but the other version stays here as a backup of the slot.
      await this.keepCloudAsBackup(slot);
      await this.upload(slot, bytes, true, keepalive);
    }
  }

  private async keepCloudAsBackup(slot: number) {
    try {
      const g = await call<{ data: string; meta: CloudMeta | null }>("/v1/save/get", { token: this.session!.token, slot });
      const bytes = fromB64(g.data);
      const { profile } = await bytesToProfile(bytes);
      await this.store.addBackup(slot, { blob: bytes, meta: metaFrom(profile, g.meta?.location ?? "Cloud") }, "import");
    } catch (e) {
      if (e instanceof AccountError && e.code === "session") throw e;
      /* unreadable or gone: nothing to keep */
    }
  }

  /** Clears a slot in the cloud when the hero is deleted here; offline, the next sync does it. */
  remove(slot: number, profileId?: string): Promise<void> {
    this.pending.delete(slot);
    if (!this.session) return Promise.resolve();
    return this.queue(async () => {
      try {
        await call("/v1/save/put", { token: this.session!.token, slot, data: null, force: true });
        await this.setSlotSync(slot, undefined);
        if (profileId) await setDeletedHeroes(this.store, (await deletedHeroes(this.store)).filter((x) => x !== profileId));
      } catch (e) {
        this.fail(e);
      }
    });
  }

  // ---------- sign-in: bring both sides together ----------

  /**
   * Downloads cloud heroes this browser lacks or holds an older state of, then makes the cloud
   * match the local slots. Nothing is thrown away: a local hero that has to give way stays in
   * its slot's backups.
   */
  sync(): Promise<SyncReport> {
    return this.queue(async () => {
      const rep: SyncReport = { downloaded: 0, uploaded: 0, displaced: 0 };
      if (!this.session) return rep;
      this.set("syncing");
      try {
        await this.reconcile(rep);
        this.set(this.pending.size ? "pending" : "synced");
      } catch (e) {
        this.fail(e);
        throw e;
      }
      return rep;
    });
  }

  private async reconcile(rep: SyncReport) {
    const token = this.session!.token;
    const list = await call<{ slots: CloudSlot[] }>("/v1/save/list", { token });
    const cloud = new Map<number, CloudSlot>();
    for (const c of list.slots) if (c.meta && typeof c.meta.profileId === "string") cloud.set(c.slot, c);
    const st = await this.syncState();

    const local = new Map<number, { profileId: string; savedAt: number; playtimeSec: number }>();
    for (let s = 0; s < SLOTS; s++) {
      const r = await this.store.readSlot(s);
      if (!r) continue;
      try {
        local.set(s, peekHeader(r.blob));
      } catch {
        /* broken main record: the load chain falls back to a backup later */
      }
    }

    // 0. Heroes deleted here while offline or signed out leave the cloud too, unless one came
    // back into a slot here (restored from a backup).
    const gone = await deletedHeroes(this.store);
    const back = new Set([...local.values()].map((l) => l.profileId));
    for (const c of [...cloud.values()]) {
      const id = c.meta!.profileId;
      if (!gone.includes(id) || back.has(id)) continue;
      await call("/v1/save/put", { token, slot: c.slot, data: null, force: true });
      await this.setSlotSync(c.slot, undefined);
      cloud.delete(c.slot);
      gone.splice(gone.indexOf(id), 1);
    }
    await setDeletedHeroes(this.store, gone.filter((id) => !back.has(id)));

    // 1. Cloud heroes that changed since the last sync (or that this browser never saw).
    const taken = new Set<number>();
    for (const c of [...cloud.values()].sort((a, b) => a.slot - b.slot)) {
      const cm = c.meta!;
      const known = st[c.slot];
      const sameHere = local.get(c.slot);
      if (known && known.ts === c.ts && sameHere?.profileId === cm.profileId) {
        taken.add(c.slot);
        continue; // cloud unchanged; the local copy is the same or newer
      }
      let target = [...local.entries()].find(([s, l]) => l.profileId === cm.profileId && !taken.has(s))?.[0];
      if (target !== undefined) {
        const l = local.get(target)!;
        const lk = st[target];
        const localChanged = !(lk && lk.savedAt === l.savedAt);
        if (localChanged && l.playtimeSec > cm.playtimeSec) {
          taken.add(target);
          continue; // both changed, the local hero has played longer: it goes up below
        }
      } else {
        target = !local.has(c.slot) && !taken.has(c.slot) ? c.slot : [...Array(SLOTS).keys()].find((s) => !local.has(s) && !taken.has(s));
        if (target === undefined) {
          target = c.slot;
          rep.displaced++;
        }
      }
      await this.download(c, target);
      local.set(target, { profileId: cm.profileId, savedAt: cm.savedAt, playtimeSec: cm.playtimeSec });
      taken.add(target);
      rep.downloaded++;
    }

    // 2. The cloud now takes the local layout: upload what differs, clear what is gone.
    const now = await this.syncState();
    for (let s = 0; s < SLOTS; s++) {
      const l = local.get(s);
      const c = cloud.get(s);
      const k = now[s];
      if (l) {
        if (k && c && k.ts === c.ts && k.savedAt === l.savedAt) continue;
        const r = await this.store.readSlot(s);
        if (!r) continue;
        await this.upload(s, r.blob, true);
        rep.uploaded++;
      } else if (c) {
        await call("/v1/save/put", { token, slot: s, data: null, force: true });
        await this.setSlotSync(s, undefined);
      }
    }
  }

  private async download(c: CloudSlot, slot: number) {
    const g = await call<{ data: string; ts: number; meta: CloudMeta | null }>("/v1/save/get", { token: this.session!.token, slot: c.slot });
    const bytes = fromB64(g.data);
    const { profile } = await bytesToProfile(bytes); // refuses anything the game could not load
    const cur = await this.store.readSlot(slot);
    if (cur) await this.store.addBackup(slot, cur, "import");
    await this.store.writeSlot(slot, { blob: bytes, meta: { ...metaFrom(profile, g.meta?.location ?? c.meta?.location ?? ""), savedAt: c.meta?.savedAt ?? Date.now() } });
    const h = peekHeader(bytes);
    // The cloud slot of this hero may differ from the local one; step 2 moves it if so.
    await this.setSlotSync(slot, slot === c.slot ? { ts: g.ts, savedAt: h.savedAt } : undefined);
  }
}
