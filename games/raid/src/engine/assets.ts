// HerpDerp sprite atlas (scripts/build-atlas.py). Sheets are fetched per group: the world,
// effects and interface groups at start, figure groups when a mission needs them.

export interface Sprite {
  sheet: ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  sx: number;
  sy: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
  ss: number; // sheet px per screen px at zoom 1
  faceLeft: boolean;
}

interface AtlasEntry {
  f: number;
  g: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
  ss: number;
  left: boolean;
}

/** A figure puddlehold.com/v6/ holds byte for byte (scripts/v6.py): its sheets and places there. */
interface SharedGroup {
  files: string[];
  sprites: Record<string, { a: number; x: number; y: number }>;
}

const BASE = `${import.meta.env.BASE_URL}assets/atlas/`;
let atlas: { files: string[]; sprites: Record<string, AtlasEntry>; shared?: Record<string, SharedGroup> } | null = null;
// sprites of shared figures, drawn from the /v6/ sheets: key -> sheet and place
const sharedAt = new Map<string, { sheet: ImageBitmap | HTMLImageElement; x: number; y: number }>();
const sheets = new Map<number, Promise<ImageBitmap | HTMLImageElement>>();
const loaded = new Map<number, ImageBitmap | HTMLImageElement>();
const groupsLoaded = new Set<string>();
const cache = new Map<string, Sprite | null>();

const ATLAS_V: Record<string, string> = __ATLAS_V__;
/** An own atlas file with its content hash: a cached old sheet never meets a newer atlas.json. */
function versioned(name: string): string {
  const v = Object.hasOwn(ATLAS_V, name) ? ATLAS_V[name] : "";
  return v ? `${BASE}${name}?v=${v}` : BASE + name;
}

// index.html starts the boot sheets' downloads before this script has loaded (see
// vite.config.ts). Each early response is used once; retries fetch again.
const early = (globalThis as { __atlasEarly?: Record<string, Promise<Response>> }).__atlasEarly ?? {};
function get(name: string): Promise<Response> {
  const p = early[name];
  delete early[name];
  return p ?? fetch(versioned(name));
}

async function loadImage(name: string): Promise<ImageBitmap | HTMLImageElement> {
  // a shared sheet's name is absolute (/v6/sheets/…), the own ones are relative to BASE
  const url = name.startsWith("/") ? name : versioned(name);
  if (typeof createImageBitmap === "function") {
    const r = name.startsWith("/") ? await fetch(url) : await get(name);
    if (!r.ok) throw new Error(`asset ${url}: ${r.status}`);
    return createImageBitmap(await r.blob());
  }
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(`asset ${url}`));
    im.src = url;
  });
}

export async function loadAtlas() {
  if (atlas) return;
  const r = await get("atlas.json");
  if (!r.ok) throw new Error("atlas.json missing");
  atlas = await r.json();
}

/** Loads a shared figure from /v6/sheets/, the copy every Puddlehold game uses, so the browser
 *  fetches it once for all of them. False when that fails (local dev server, an older /v6/):
 *  the own sheets stand in. */
async function loadShared(g: string): Promise<boolean> {
  const sh = atlas!.shared?.[g];
  if (!sh) return false;
  try {
    const sheets = await Promise.all(sh.files.map((f) => loadImage(f)));
    const part: [string, { sheet: ImageBitmap | HTMLImageElement; x: number; y: number }][] = [];
    for (const [key, p] of Object.entries(sh.sprites)) {
      if (!atlas!.sprites[key] || !sheets[p.a]) throw new Error(`shared sprite ${key}`);
      part.push([key, { sheet: sheets[p.a], x: p.x, y: p.y }]);
    }
    for (const [key, v] of part) sharedAt.set(key, v);
    return true;
  } catch (e) {
    console.warn(`shared sheets of ${g} unavailable, using the own`, e);
    return false;
  }
}

/** Loads the sheets of the given groups; resolves when all are decoded. */
export async function loadGroups(groups: string[], onProgress?: (done: number, total: number) => void) {
  await loadAtlas();
  const own = new Set(groups);
  await Promise.all(groups.filter((g) => !groupsLoaded.has(g)).map(async (g) => { if (await loadShared(g)) own.delete(g); }));
  const files = new Set<number>();
  for (const e of Object.values(atlas!.sprites)) if (own.has(e.g)) files.add(e.f);
  const list = [...files];
  let done = 0;
  await Promise.all(
    list.map(async (f) => {
      let p = sheets.get(f);
      if (!p) {
        // A failed fetch is forgotten, so a later call (e.g. after a background prefetch) retries.
        p = loadImage(atlas!.files[f]).catch((e) => {
          sheets.delete(f);
          throw e;
        });
        sheets.set(f, p);
      }
      loaded.set(f, await p);
      onProgress?.(++done, list.length);
    }),
  );
  // Only misses are dropped (a key asked for before the atlas was there): found sprites stay
  // the same objects, so the baked and downsampled frames keyed by them (tint.ts, crisp.ts)
  // survive a group load instead of being rebuilt mid-game.
  for (const g of groups) groupsLoaded.add(g);
  for (const [k, v] of cache) if (v === null) cache.delete(k);
}

export function hasGroup(g: string) {
  return groupsLoaded.has(g);
}

/** Single-image sprites added outside the atlas (painted world props, see worldart.ts). */
const extra = new Map<string, Sprite>();
export function addSprite(key: string, s: Sprite) {
  extra.set(key, s);
}

export function sprite(key: string): Sprite | null {
  const x = extra.get(key);
  if (x) return x;
  const c = cache.get(key);
  if (c !== undefined) return c;
  const e = atlas?.sprites[key];
  const sh = sharedAt.get(key);
  const sheet = sh ? sh.sheet : e ? loaded.get(e.f) : undefined;
  const s = e && sheet
    ? { sheet, sx: sh ? sh.x : e.x, sy: sh ? sh.y : e.y, w: e.w, h: e.h, ax: e.ax, ay: e.ay, ss: e.ss, faceLeft: e.left }
    : null;
  if (s || !e) cache.set(key, s);
  return s;
}

export function hasSprite(key: string) {
  return !!atlas?.sprites[key];
}

/** Frame count of an animation (`<base>1`, `<base>2` …). */
const frameCounts = new Map<string, number>();
export function frames(base: string): number {
  let n = frameCounts.get(base);
  if (n === undefined) {
    n = 0;
    while (atlas?.sprites[`${base}${n + 1}`]) n++;
    frameCounts.set(base, n);
  }
  return n;
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  s: Sprite,
  x: number,
  y: number,
  scale: number,
  mirror = false,
) {
  const w = (s.w / s.ss) * scale;
  const h = (s.h / s.ss) * scale;
  const ax = (s.ax / s.ss) * scale;
  const ay = (s.ay / s.ss) * scale;
  if (mirror) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(-1, 1);
    ctx.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, -ax, -ay, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, x - ax, y - ay, w, h);
  }
}

/** A sprite as a data URL (for DOM icons). */
const urlCache = new Map<string, string>();
export function spriteUrl(key: string, size = 64): string {
  const k = `${key}@${size}`;
  const hit = urlCache.get(k);
  if (hit) return hit;
  const s = sprite(key);
  if (!s) return "";
  const c = document.createElement("canvas");
  const f = size / Math.max(s.w, s.h);
  c.width = Math.round(s.w * f);
  c.height = Math.round(s.h * f);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, 0, 0, c.width, c.height);
  const url = c.toDataURL();
  urlCache.set(k, url);
  return url;
}

/** A figure's head as a square picture (talk portrait of people without a painted one), `size`
 *  px wide. `box` is [right of the feet, above the feet, side] in world px; without it the
 *  square sits on top of the frame, centred over the feet. Scaled by whole pixels first, then
 *  smoothly to the size, so no art pixel comes out wider than its neighbour. */
export function headUrl(key: string, size: number, box?: readonly [number, number, number]): string {
  const k = `${key}@head${size}`;
  const hit = urlCache.get(k);
  if (hit) return hit;
  const s = sprite(key);
  if (!s) return "";
  const side = Math.round((box ? box[2] : Math.min(36, Math.max(20, (0.56 * s.h) / s.ss))) * s.ss);
  const x = Math.round(s.ax + (box ? box[0] * s.ss : 0) - side / 2);
  const y = Math.round(box ? s.ay - box[1] * s.ss : -s.ss);
  // Only the frame's own pixels: past its edge the sheet holds other sprites.
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(s.w, x + side);
  const y1 = Math.min(s.h, y + side);
  if (x1 <= x0 || y1 <= y0) return "";
  const n = Math.max(1, Math.ceil(size / side));
  const up = document.createElement("canvas");
  up.width = up.height = side * n;
  const u = up.getContext("2d")!;
  u.imageSmoothingEnabled = false;
  u.drawImage(s.sheet, s.sx + x0, s.sy + y0, x1 - x0, y1 - y0, (x0 - x) * n, (y0 - y) * n, (x1 - x0) * n, (y1 - y0) * n);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(up, 0, 0, size, size);
  const url = c.toDataURL();
  urlCache.set(k, url);
  return url;
}
