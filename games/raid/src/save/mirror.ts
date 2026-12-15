// Copies outside the browser storage: an automatic backup file (File System Access API,
// Chrome and Edge), a manual .sav download, and the text save code.

import type { Mirror } from "./saveService";
import type { SaveStore } from "./store";

interface FsHandle {
  name: string;
  queryPermission?(o: { mode: string }): Promise<string>;
  requestPermission?(o: { mode: string }): Promise<string>;
  createWritable(): Promise<{ write(d: BufferSource): Promise<void>; close(): Promise<void> }>;
}

type PickerWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FsHandle>;
};

export class FileMirror implements Mirror {
  constructor(private store: SaveStore) {}

  static supported(): boolean {
    return typeof (window as PickerWindow).showSaveFilePicker === "function";
  }

  async handle(slot: number): Promise<FsHandle | undefined> {
    return this.store.getKv<FsHandle>(`mirror:${slot}`);
  }

  /** Asks for a file location; must run from a click. */
  async setup(slot: number, suggestedName: string): Promise<string | null> {
    const pick = (window as PickerWindow).showSaveFilePicker;
    if (!pick) return null;
    const h = await pick({
      suggestedName,
      types: [{ description: "Burg Mumpitz", accept: { "application/octet-stream": [".sav"] } }],
    });
    await this.store.setKv(`mirror:${slot}`, h);
    return h.name;
  }

  async disable(slot: number) {
    await this.store.setKv(`mirror:${slot}`, undefined);
  }

  /** Re-grants write access after a browser restart; must run from a click. */
  async regrant(slot: number): Promise<boolean> {
    const h = await this.handle(slot);
    if (!h?.requestPermission) return false;
    return (await h.requestPermission({ mode: "readwrite" })) === "granted";
  }

  async needsPermission(slot: number): Promise<boolean> {
    const h = await this.handle(slot);
    if (!h?.queryPermission) return false;
    return (await h.queryPermission({ mode: "readwrite" })) !== "granted";
  }

  async write(slot: number, bytes: Uint8Array): Promise<void> {
    const h = await this.handle(slot);
    if (!h) return;
    if (h.queryPermission && (await h.queryPermission({ mode: "readwrite" })) !== "granted") return;
    // createWritable writes to a temporary file and swaps it in on close.
    const w = await h.createWritable();
    await w.write(bytes as BufferSource);
    await w.close();
    await this.store.setKv(`mirror-at:${slot}`, Date.now());
  }
}

export function downloadBytes(bytes: Uint8Array, name: string) {
  const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function pickFile(): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".sav,application/octet-stream";
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? new Uint8Array(await f.arrayBuffer()) : null);
    };
    input.click();
  });
}

export function saveFileName(name: string): string {
  const safe = name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 20) || "held";
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `mumpitz-${safe}-${stamp}.sav`;
}
