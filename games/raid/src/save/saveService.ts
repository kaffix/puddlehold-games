// Save orchestration: encode -> IndexedDB transaction -> optional mirror file, and the load
// chain that falls back through the backups until it finds a valid, plausible save.

import { CURRENT_SCHEMA, type ItemInstance, type ProfileData, type SaveMeta, type SharedStash } from "./schema";
import { decodeSave, encodeSave, peekHeader, SaveFormatError } from "./format";
import { migrate, MigrationError } from "./migrate";
import { validateProfile } from "./validate";
import { tidyStory } from "../story/state";
import { SaveStore, type BackupKind, type BackupRecord } from "./store";

export type SaveStatus =
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string }
  | { kind: "mirror-error"; message: string };

export interface LoadResult {
  profile: ProfileData;
  source: "main" | "backup";
  backupAt?: number;
  migrated: boolean;
  skipped: number; // invalid entries passed over
}

export type DecodeFailure = "format" | "tampered" | "implausible" | "newer";

export class ProfileDecodeError extends Error {
  constructor(public readonly reason: DecodeFailure, message: string) {
    super(message);
  }
}

/** Decodes, migrates and validates raw bytes into a profile. */
export async function bytesToProfile(bytes: Uint8Array): Promise<{ profile: ProfileData; migrated: boolean; schema: number }> {
  let decoded;
  try {
    decoded = await decodeSave(bytes);
  } catch (e) {
    if (e instanceof SaveFormatError) {
      if (e.reason === "version") throw new ProfileDecodeError("newer", e.message);
      throw new ProfileDecodeError(e.reason === "tampered" ? "tampered" : "format", e.message);
    }
    throw e;
  }
  let data;
  try {
    data = migrate(decoded.data, decoded.schemaVersion);
  } catch (e) {
    if (e instanceof MigrationError) throw new ProfileDecodeError("newer", e.message);
    throw e;
  }
  tidyStory(data.story);
  const v = validateProfile(data);
  if (!v.ok) throw new ProfileDecodeError("implausible", v.errors.slice(0, 5).join(", "));
  const profile = data as unknown as ProfileData;
  if (profile.profileId !== decoded.profileId) throw new ProfileDecodeError("tampered", "profile id mismatch");
  return { profile, migrated: decoded.schemaVersion < CURRENT_SCHEMA, schema: decoded.schemaVersion };
}

export async function profileToBytes(p: ProfileData): Promise<Uint8Array> {
  return encodeSave({ schemaVersion: CURRENT_SCHEMA, profileId: p.profileId, playtimeSec: p.playtimeSec, data: p });
}

export interface Mirror {
  write(slot: number, bytes: Uint8Array): Promise<void>;
}

/** Cloud copy of a signed-in player (see cloud.ts); uploads run in the background. */
export interface CloudMirror extends Mirror {
  remove(slot: number, profileId?: string): Promise<void>;
}

/** Heroes deleted in this browser whose cloud copy may still be there (profile ids, newest last). */
const DELETED_KEY = "deleted-heroes";

export async function deletedHeroes(store: SaveStore): Promise<string[]> {
  const ids = await store.getKv<unknown>(DELETED_KEY);
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
}

export async function setDeletedHeroes(store: SaveStore, ids: string[]) {
  await store.setKv(DELETED_KEY, ids.slice(-20));
}

const LOCK = "puddlehold-raid-save";

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks?.request) return locks.request(LOCK, fn) as Promise<T>;
  return fn();
}

export class SaveService {
  private listeners = new Set<(s: SaveStatus) => void>();
  private pending: { profile: ProfileData; location: string; tag?: BackupKind } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  mirror: Mirror | null = null;
  cloud: CloudMirror | null = null;

  constructor(readonly store: SaveStore) {}

  static async open(dbName?: string): Promise<SaveService> {
    return new SaveService(await SaveStore.open(dbName));
  }

  /** Asks the browser not to evict our data. Returns whether storage is persistent. */
  static async requestPersistence(): Promise<boolean> {
    try {
      const s = globalThis.navigator?.storage;
      if (!s?.persist) return false;
      if (await s.persisted()) return true;
      return await s.persist();
    } catch {
      return false;
    }
  }

  onStatus(fn: (s: SaveStatus) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(s: SaveStatus) {
    for (const fn of this.listeners) fn(s);
  }

  listProfiles(): Promise<Map<number, SaveMeta>> {
    return this.store.listSlots();
  }

  async load(slot: number): Promise<LoadResult | null> {
    const candidates: { blob: Uint8Array; source: "main" | "backup"; at?: number }[] = [];
    const main = await this.store.readSlot(slot);
    if (main) candidates.push({ blob: main.blob, source: "main" });
    for (const b of await this.store.listBackups(slot)) {
      if (b.kind === "deleted" && main) continue;
      candidates.push({ blob: b.blob, source: "backup", at: b.createdAt });
    }
    let skipped = 0;
    for (const c of candidates) {
      try {
        const { profile, migrated } = await bytesToProfile(c.blob);
        if (migrated) {
          // Keep the pre-migration bytes, in case the migration itself has a bug.
          await this.store.addBackup(slot, { blob: c.blob, meta: metaFrom(profile, "Vor Update") }, "premigration");
        }
        return { profile, source: c.source, backupAt: c.at, migrated, skipped };
      } catch (e) {
        if (!(e instanceof ProfileDecodeError)) throw e;
        skipped++;
      }
    }
    return null;
  }

  /** Whether the slot or one of its backups can be opened; writes nothing. */
  async readable(slot: number): Promise<boolean> {
    const blobs: Uint8Array[] = [];
    const main = await this.store.readSlot(slot);
    if (main) blobs.push(main.blob);
    for (const b of await this.store.listBackups(slot)) if (b.kind !== "deleted" || !main) blobs.push(b.blob);
    for (const blob of blobs) {
      try {
        await bytesToProfile(blob);
        return true;
      } catch (e) {
        if (!(e instanceof ProfileDecodeError)) throw e;
      }
    }
    return false;
  }

  /** Saves now. Resolves when the transaction has committed. */
  saveNow(slot: number, profile: ProfileData, location: string, tag?: BackupKind): Promise<void> {
    const snapshot = structuredClone(profile);
    const job = async () => {
      this.emit({ kind: "saving" });
      try {
        const blob = await profileToBytes(snapshot);
        await withLock(() => this.store.writeSlot(slot, { blob, meta: metaFrom(snapshot, location) }, { tag }));
        this.emit({ kind: "saved", at: Date.now() });
        // Network must not hold up the next local save.
        if (this.cloud) void this.cloud.write(slot, blob).catch(() => undefined);
        if (this.mirror) {
          try {
            await this.mirror.write(slot, blob);
          } catch (e) {
            this.emit({ kind: "mirror-error", message: String((e as Error).message ?? e) });
          }
        }
      } catch (e) {
        this.emit({ kind: "error", message: String((e as Error).message ?? e) });
        throw e;
      }
    };
    // Saves run one after another, never interleaved.
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Collects frequent changes (loot pickups) into one save at most every `delay` ms. */
  schedule(slot: number, profile: ProfileData, location: string, delay = 2000) {
    this.pending = { profile, location };
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const p = this.pending;
      this.pending = null;
      if (p) void this.saveNow(slot, p.profile, p.location).catch(() => undefined);
    }, delay);
  }

  /** Writes a scheduled save immediately (pause, tab hidden, quit). */
  async flush(slot: number) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const p = this.pending;
    this.pending = null;
    if (p) await this.saveNow(slot, p.profile, p.location);
    await this.chain;
  }

  listBackups(slot: number): Promise<BackupRecord[]> {
    return this.store.listBackups(slot);
  }

  async restoreBackup(slot: number, backupId: number): Promise<ProfileData> {
    const b = (await this.store.listBackups(slot)).find((x) => x.id === backupId);
    if (!b) throw new Error("backup not found");
    const { profile } = await bytesToProfile(b.blob);
    await this.saveNow(slot, profile, b.meta.location);
    return profile;
  }

  async exportBytes(slot: number): Promise<Uint8Array | null> {
    await this.flush(slot);
    return (await this.store.readSlot(slot))?.blob ?? null;
  }

  /** Imports a .sav or save code into a slot. The slot's current state is kept as a backup. */
  async importBytes(slot: number, bytes: Uint8Array): Promise<ProfileData> {
    peekHeader(bytes); // fast format check with a clear error
    const { profile } = await bytesToProfile(bytes);
    const current = await this.store.readSlot(slot);
    if (current) await this.store.addBackup(slot, current, "import");
    await this.saveNow(slot, profile, "Import");
    return profile;
  }

  async deleteProfile(slot: number) {
    // Remembered until the cloud copy is gone too: deleted offline or signed out, the hero must
    // not come back with the next sync.
    let id: string | undefined;
    try {
      const rec = await this.store.readSlot(slot);
      id = rec ? peekHeader(rec.blob).profileId : undefined;
    } catch {
      id = undefined;
    }
    if (id) await setDeletedHeroes(this.store, [...(await deletedHeroes(this.store)).filter((x) => x !== id), id]);
    await this.store.deleteSlot(slot);
    if (this.cloud) await this.cloud.remove(slot, id);
  }
}

/** The shared chest compartment's own signed copy in this browser (besides the copies in every hero). */
const SHARED_KEY = "shared-stash";
const SHARED_ID = "00000000-0000-4000-8000-5354a54c0000";

export async function sharedToBytes(sh: SharedStash): Promise<Uint8Array> {
  return encodeSave({ schemaVersion: CURRENT_SCHEMA, profileId: SHARED_ID, playtimeSec: 0, data: sh });
}

export async function bytesToShared(bytes: Uint8Array): Promise<SharedStash | null> {
  try {
    const d = await decodeSave(bytes);
    if (d.profileId !== SHARED_ID) return null;
    const sh = d.data as SharedStash;
    // Checked like a hero's copy: wrap it in a minimal profile check of its items.
    if (!sh || !Number.isInteger(sh.v) || !Array.isArray(sh.items)) return null;
    const v = validateProfile({ ...MIN_PROFILE, shared: sh });
    return v.ok ? { v: sh.v, items: sh.items as ItemInstance[] } : null;
  } catch {
    return null;
  }
}

// A valid empty hero, only used to run the shared copy through the item checks.
const MIN_PROFILE = {
  profileId: "00000000-0000-4000-8000-000000000001", name: "x", look: "lancelot", createdAt: 0, playtimeSec: 0, level: 1, xp: 0,
  skillPoints: 1, skills: {}, loadout: [null, null, null, null, null], currency: { taler: 0, splitter: 0 }, inventory: [],
  equipped: {}, missions: {}, campaignFlags: [], maxDifficulty: 0, missionState: null, stats: { kills: 0, deaths: 0, chests: 0, secrets: 0 },
  shopSeed: 0, itemCounter: 0,
};

/** Every copy of the shared compartment this browser knows: its own and the one in each hero. */
export async function sharedCopies(svc: SaveService): Promise<SharedStash[]> {
  const out: SharedStash[] = [];
  const own = await svc.store.getKv<Uint8Array>(SHARED_KEY);
  if (own instanceof Uint8Array) {
    const sh = await bytesToShared(own);
    if (sh) out.push(sh);
  }
  for (const slot of (await svc.listProfiles()).keys()) {
    const rec = await svc.store.readSlot(slot);
    if (!rec) continue;
    try {
      const { profile } = await bytesToProfile(rec.blob);
      if (profile.shared) out.push(profile.shared);
    } catch {
      /* a broken slot has no say */
    }
  }
  return out;
}

export async function storeShared(svc: SaveService, sh: SharedStash) {
  await svc.store.setKv(SHARED_KEY, await sharedToBytes(sh));
}

export function metaFrom(p: ProfileData, location: string): SaveMeta {
  return { name: p.name, look: p.look, level: p.level, playtimeSec: p.playtimeSec, savedAt: Date.now(), location, title: p.title };
}
