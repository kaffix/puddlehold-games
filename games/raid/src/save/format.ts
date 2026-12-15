// Binary save format shared by the .sav file, the save code and the IndexedDB records.
//
// Layout (little endian):
//   0  magic "MUMP"          4
//   4  containerVersion u16  2
//   6  schemaVersion u16     2
//   8  keyVersion u8         1
//   9  reserved u8           1
//  10  savedAt f64 (ms)      8
//  18  playtimeSec u32       4
//  22  profileId             16
//  38  iv                    12
//  50  payloadLength u32     4
//  54  payload               AES-256-GCM(gzip(JSON)), incl. 16 byte tag
//
// Bytes 0-49 are GCM additional data and the length (50-53) is checked against the real
// size, so any edit to header or payload makes the file invalid.

export const MAGIC = [0x4d, 0x55, 0x4d, 0x50]; // "MUMP"
export const CONTAINER_VERSION = 1;
export const HEADER_SIZE = 54;
export const CURRENT_KEY_VERSION = 1;

export class SaveFormatError extends Error {
  constructor(
    public readonly reason: "magic" | "truncated" | "version" | "key" | "tampered" | "json",
    message: string,
  ) {
    super(message);
    this.name = "SaveFormatError";
  }
}

export interface DecodedSave {
  schemaVersion: number;
  savedAt: number;
  playtimeSec: number;
  profileId: string;
  data: unknown;
}

// ---------- keys ----------

function secretBytes(keyVersion: number): Uint8Array {
  if (keyVersion !== 1) {
    throw new SaveFormatError("key", `Unbekannte Schlüsselversion ${keyVersion}`);
  }
  // Assembled at runtime so the key never appears as plain text in the bundle.
  const a = typeof __SAVE_K1__ !== "undefined" ? __SAVE_K1__ : TEST_K1;
  const b = typeof __SAVE_K2__ !== "undefined" ? __SAVE_K2__ : TEST_K2;
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
  return out;
}

// Only used by tests that run without the Vite define.
const TEST_K2 = [17, 99, 3, 250, 41, 7, 128, 64, 33, 90, 11, 200, 5, 77, 140, 2];
const TEST_K1 = Array.from(new TextEncoder().encode("test-schluessel!")).map((v, i) => v ^ TEST_K2[i]);

const keyCache = new Map<number, Promise<CryptoKey>>();

function getKey(keyVersion: number): Promise<CryptoKey> {
  let k = keyCache.get(keyVersion);
  if (!k) {
    k = (async () => {
      const base = await crypto.subtle.importKey("raw", secretBytes(keyVersion) as BufferSource, "HKDF", false, [
        "deriveKey",
      ]);
      return crypto.subtle.deriveKey(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: new TextEncoder().encode(`mumpitz-salt-v${keyVersion}`),
          info: new TextEncoder().encode("spielstand"),
        },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    })();
    keyCache.set(keyVersion, k);
  }
  return k;
}

// ---------- compression ----------

async function streamBytes(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(input as BufferSource);
  void writer.close();
  const buf = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export const gzip = (b: Uint8Array) => streamBytes(b, new CompressionStream("gzip"));
export const gunzip = (b: Uint8Array) => streamBytes(b, new DecompressionStream("gzip"));

// ---------- UUID ----------

export function uuidToBytes(id: string): Uint8Array {
  const hex = id.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error("Ungültige Profil-ID");
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToUuid(b: Uint8Array): string {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------- encode / decode ----------

export async function encodeSave(opts: {
  schemaVersion: number;
  profileId: string;
  playtimeSec: number;
  data: unknown;
  savedAt?: number;
}): Promise<Uint8Array> {
  const json = new TextEncoder().encode(JSON.stringify(opts.data));
  const packed = await gzip(json);
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const header = new Uint8Array(HEADER_SIZE);
  const dv = new DataView(header.buffer);
  header.set(MAGIC, 0);
  dv.setUint16(4, CONTAINER_VERSION, true);
  dv.setUint16(6, opts.schemaVersion, true);
  dv.setUint8(8, CURRENT_KEY_VERSION);
  dv.setFloat64(10, opts.savedAt ?? Date.now(), true);
  dv.setUint32(18, Math.max(0, Math.floor(opts.playtimeSec)) >>> 0, true);
  header.set(uuidToBytes(opts.profileId), 22);
  header.set(iv, 38);

  const key = await getKey(CURRENT_KEY_VERSION);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: header.subarray(0, 50) }, key, packed as BufferSource),
  );
  dv.setUint32(50, cipher.length, true);

  const out = new Uint8Array(HEADER_SIZE + cipher.length);
  out.set(header, 0);
  out.set(cipher, HEADER_SIZE);
  return out;
}

/** Reads the header without decrypting (menus only); not trusted. */
export function peekHeader(bytes: Uint8Array) {
  if (bytes.length < HEADER_SIZE) throw new SaveFormatError("truncated", "Datei zu kurz");
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== MAGIC[i]) throw new SaveFormatError("magic", "Keine Burg-Mumpitz-Speicherdatei");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    containerVersion: dv.getUint16(4, true),
    schemaVersion: dv.getUint16(6, true),
    keyVersion: dv.getUint8(8),
    savedAt: dv.getFloat64(10, true),
    playtimeSec: dv.getUint32(18, true),
    profileId: bytesToUuid(bytes.subarray(22, 38)),
    payloadLength: dv.getUint32(50, true),
  };
}

export async function decodeSave(bytes: Uint8Array): Promise<DecodedSave> {
  const h = peekHeader(bytes);
  if (h.containerVersion > CONTAINER_VERSION) {
    throw new SaveFormatError("version", "Spielstand stammt aus einer neueren Spielversion");
  }
  if (bytes.length !== HEADER_SIZE + h.payloadLength) {
    throw new SaveFormatError("truncated", "Länge stimmt nicht");
  }
  const key = await getKey(h.keyVersion);
  let packed: Uint8Array;
  try {
    packed = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.subarray(38, 50) as BufferSource, additionalData: bytes.subarray(0, 50) as BufferSource },
        key,
        bytes.subarray(HEADER_SIZE) as BufferSource,
      ),
    );
  } catch {
    throw new SaveFormatError("tampered", "Spielstand beschädigt oder verändert");
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(await gunzip(packed)));
  } catch {
    throw new SaveFormatError("json", "Inhalt nicht lesbar");
  }
  return {
    schemaVersion: h.schemaVersion,
    savedAt: h.savedAt,
    playtimeSec: h.playtimeSec,
    profileId: h.profileId,
    data,
  };
}

// ---------- save code (text) ----------

const CODE_PREFIX = "MUMPITZ1:";

export function bytesToCode(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  const b64 = btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  // 64-char lines are easier to copy by hand.
  return CODE_PREFIX + "\n" + (b64.match(/.{1,64}/g) ?? []).join("\n");
}

export function codeToBytes(code: string): Uint8Array {
  const trimmed = code.trim();
  if (!trimmed.startsWith(CODE_PREFIX)) throw new SaveFormatError("magic", "Das ist kein Burg-Mumpitz-Spielstand-Code");
  const b64 = trimmed.slice(CODE_PREFIX.length).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  let bin: string;
  try {
    bin = atob(b64 + pad);
  } catch {
    throw new SaveFormatError("truncated", "Code unvollständig");
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
