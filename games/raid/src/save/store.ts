// IndexedDB storage for saves. Every write is one transaction: the new save, the backup of
// the old one and the pruning either all happen or none does, so closing the tab mid-save
// always leaves the previous state intact.

import type { SaveMeta } from "./schema";

export const DB_NAME = "puddlehold-raid";
const DB_VERSION = 1;

export type BackupKind = "auto" | "daily" | "boss" | "premigration" | "import" | "deleted";

/** How many backups of each kind are kept per slot. */
export const KEEP: Record<BackupKind, number> = {
  auto: 5,
  daily: 7,
  boss: 5,
  premigration: 3,
  import: 3,
  deleted: 3,
};

export interface SlotRecord {
  blob: Uint8Array;
  meta: SaveMeta;
}

export interface BackupRecord extends SlotRecord {
  id?: number;
  slot: number;
  kind: BackupKind;
  createdAt: number;
  day: string;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
    tx.onerror = () => reject(tx.error);
  });
}

export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export class SaveStore {
  private constructor(private db: IDBDatabase) {}

  static async open(name = DB_NAME): Promise<SaveStore> {
    const r = indexedDB.open(name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("slots")) db.createObjectStore("slots");
      if (!db.objectStoreNames.contains("backups")) {
        const b = db.createObjectStore("backups", { keyPath: "id", autoIncrement: true });
        b.createIndex("slot", "slot");
      }
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    const db = await req(r);
    // Another tab upgrading the schema must not be blocked by this one.
    db.onversionchange = () => db.close();
    return new SaveStore(db);
  }

  close() {
    this.db.close();
  }

  async readSlot(slot: number): Promise<SlotRecord | undefined> {
    const tx = this.db.transaction("slots", "readonly");
    return req(tx.objectStore("slots").get(slot));
  }

  async listSlots(): Promise<Map<number, SaveMeta>> {
    const tx = this.db.transaction("slots", "readonly");
    const store = tx.objectStore("slots");
    const keys = (await req(store.getAllKeys())) as number[];
    const vals = (await req(store.getAll())) as SlotRecord[];
    const out = new Map<number, SaveMeta>();
    keys.forEach((k, i) => out.set(k, vals[i].meta));
    return out;
  }

  /**
   * Writes a save atomically. The previous save of the slot becomes an "auto" backup,
   * the first save of each day is kept as "daily", and `tag` keeps an extra copy
   * (e.g. after a boss). `failForTest` aborts after the put to prove atomicity.
   */
  async writeSlot(
    slot: number,
    record: SlotRecord,
    opts: { tag?: BackupKind; now?: number; failForTest?: boolean } = {},
  ): Promise<void> {
    const now = opts.now ?? Date.now();
    const tx = this.db.transaction(["slots", "backups"], "readwrite");
    const finished = done(tx);
    const slots = tx.objectStore("slots");
    const backups = tx.objectStore("backups");
    try {
      const old = (await req(slots.get(slot))) as SlotRecord | undefined;
      const existing = (await req(backups.index("slot").getAll(slot))) as BackupRecord[];
      const today = dayKey(now);

      if (old) {
        await req(backups.add({ ...old, slot, kind: "auto", createdAt: now, day: today } satisfies BackupRecord));
      }
      if (!existing.some((b) => b.kind === "daily" && b.day === today)) {
        await req(backups.add({ ...record, slot, kind: "daily", createdAt: now, day: today } satisfies BackupRecord));
      }
      if (opts.tag) {
        await req(backups.add({ ...record, slot, kind: opts.tag, createdAt: now, day: today } satisfies BackupRecord));
      }
      await req(slots.put(record, slot));
      if (opts.failForTest) throw new Error("simulated crash");
      await this.prune(backups, slot);
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await finished.catch(() => undefined);
      throw e;
    }
    await finished;
  }

  private async prune(backups: IDBObjectStore, slot: number) {
    const all = (await req(backups.index("slot").getAll(slot))) as BackupRecord[];
    const byKind = new Map<BackupKind, BackupRecord[]>();
    for (const b of all) {
      const list = byKind.get(b.kind) ?? [];
      list.push(b);
      byKind.set(b.kind, list);
    }
    for (const [kind, list] of byKind) {
      list.sort((a, b) => b.createdAt - a.createdAt || (b.id ?? 0) - (a.id ?? 0));
      for (const old of list.slice(KEEP[kind])) await req(backups.delete(old.id!));
    }
  }

  /** Adds a backup without touching the slot (pre-migration copy, import, delete). */
  async addBackup(slot: number, record: SlotRecord, kind: BackupKind, now = Date.now()) {
    const tx = this.db.transaction("backups", "readwrite");
    const finished = done(tx);
    const backups = tx.objectStore("backups");
    await req(backups.add({ ...record, slot, kind, createdAt: now, day: dayKey(now) } satisfies BackupRecord));
    await this.prune(backups, slot);
    await finished;
  }

  /** Backups of a slot, newest first. */
  async listBackups(slot: number): Promise<BackupRecord[]> {
    const tx = this.db.transaction("backups", "readonly");
    const all = (await req(tx.objectStore("backups").index("slot").getAll(slot))) as BackupRecord[];
    return all.sort((a, b) => b.createdAt - a.createdAt || (b.id ?? 0) - (a.id ?? 0));
  }

  /** Removes the slot but keeps its last state as a "deleted" backup, so a misclick is recoverable. */
  async deleteSlot(slot: number, now = Date.now()) {
    const tx = this.db.transaction(["slots", "backups"], "readwrite");
    const finished = done(tx);
    const slots = tx.objectStore("slots");
    const old = (await req(slots.get(slot))) as SlotRecord | undefined;
    if (old) {
      await req(tx.objectStore("backups").add({ ...old, slot, kind: "deleted", createdAt: now, day: dayKey(now) } satisfies BackupRecord));
    }
    await req(slots.delete(slot));
    await finished;
  }

  async getKv<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction("kv", "readonly");
    return req(tx.objectStore("kv").get(key));
  }

  async setKv(key: string, value: unknown) {
    const tx = this.db.transaction("kv", "readwrite");
    const finished = done(tx);
    await req(tx.objectStore("kv").put(value, key));
    await finished;
  }
}
