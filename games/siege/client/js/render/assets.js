// Pre-rendered sprite assets (client/assets/<set>, cut from the sprite sheets of the style).
// Loaded once at startup and published all at once, so the scene never shows a mix of
// procedural art and half-arrived sprites; renderers fall back to the procedural art only
// for anything the sheets do not cover. Each entry is a sheet sprite: the decoded sheet and
// the frame's window on it (sheet, sx, sy, sw, sh; drawn with blit, draw.js), its drawn size
// (width, height) and the metadata the baked sprites carry: ss (asset px per screen px at
// zoom 1), ax/ay (anchor, the feet or ground centre) and faceLeft (the figure looks left, so
// mirroring is inverted). One decoded bitmap per sheet instead of a canvas per frame keeps
// the GPU's texture count and memory low (3700 canvases, 300 MB, made every machine stutter).
import { STYLE } from './style.js';

// Sets to load, in order: the fallback set first, then the style's own set over it, so a
// half-finished set shows its own sprites where it has them and the fallback's elsewhere.
const SET_NAMES = [STYLE.fallback, STYLE.sheets].filter(Boolean);
const SETS = SET_NAMES.map((set) => new URL(`../../assets/${set}/`, import.meta.url));

// Asset px per screen px at zoom 1 when the manifest gives no `ss`: figures are ~128 px
// tall on the sheet and should stand ~64 px; props are sized to the footprint of the
// procedural pieces they replace.
const SS = {
  stall: 1.5, well: 1.6, cart_empty: 1.5, cart_hay: 1.5, hay: 1.6, barrels: 1.8, crate: 1.8, crate2: 1.8,
  sacks: 1.8, chest: 2, coins: 1.2, coins2: 1.2, silver: 1.2, portrait_robin: 1,
};

const images = new Map();
let ready = false, started = false, readyAt = 0;
const listeners = [];
// Called after every later publish (a figure group fetched on demand), for caches keyed by
// sprite that must drop the fallback's frames once the style's own arrive.
const updateListeners = [];
// Figure groups of the style's atlas not fetched yet (STYLE.lazy): group -> loader. A group
// is fetched by priority (OWN: the player's hero, DRAWN: a figure on screen, REST: the
// prefetch), two at a time, so the player's own hero is never stuck behind the crowd on a
// slow connection.
const pending = new Map();
const priority = new Map();
const queue = [];
let running = 0;
const PARALLEL = 2;
export const PRIORITY = { REST: 0, DRAWN: 1, OWN: 2 };
let prefetch = false;

// Zoom-step variants: a set may carry `<key>@<ss>` entries rasterised for one zoom step
// (scripts/funnyderpy-import.py), with `ss` = the device pixels one screen pixel at zoom 1
// covers, so the renderer blits them 1:1 instead of shrinking the 2x image. The renderer
// sets the current pixel scale (zoom * dpr) for the duration of a frame; outside a frame
// (portraits, the hero grid) the base entry is used.
let pixelScale = 0;
const STEPS = [0.5, 1, 2];
export function setPixelScale(s) {
  // zoom * dpr lands on a step up to float noise (0.5 / 1.5 * 1.5)
  pixelScale = STEPS.find((v) => Math.abs(v - s) < 1e-6) ?? s;
}
export function pixelScaleOf() {
  return pixelScale;
}
export function variantKey(key, scale) {
  return scale && scale !== 2 ? `${key}@${scale}` : key;
}

export function asset(key) {
  if (pixelScale && pixelScale !== 2) {
    const v = images.get(variantKey(key, pixelScale));
    if (v) return v;
  }
  return images.get(key) || null;
}

// Test hook: publishes canvases as if they had been loaded.
export function _publish(entries) {
  for (const [k, v] of Object.entries(entries)) images.set(k, v);
}

export function assetsReady() {
  return ready;
}

// performance.now() when the assets were published (0 while loading); for measurements.
export function assetsReadyAt() {
  return readyAt;
}

// Bytes the decoded sprites occupy (w*h*4 per sheet, or per canvas); for measurements.
export function assetBytes() {
  let n = 0;
  const sheets = new Set();
  for (const c of images.values()) {
    if (!c.sheet) n += c.width * c.height * 4;
    else if (!sheets.has(c.sheet)) { sheets.add(c.sheet); n += c.sheet.width * c.sheet.height * 4; }
  }
  return n;
}

// URL of an asset's file; null when it is not in the manifest.
const urls = new Map();
export function assetUrl(key) {
  return urls.get(key) || null;
}

// Metadata from the manifest.
const meta = new Map();
export function assetMeta(key) {
  return meta.get(key) || null;
}

// Runs fn once the assets are in (immediately when they already are).
export function onAssets(fn) {
  if (ready) fn(); else listeners.push(fn);
}

// Runs fn after every group published later (see wantAssets); never before the assets are in.
export function onAssetsUpdate(fn) {
  updateListeners.push(fn);
}

// Asks for the figure group `type` of the style's atlas with a priority: the renderer calls
// this for every figure it draws (DRAWN), the menu for the player's own hero (OWN), so a
// figure asked for out of turn moves ahead of the prefetch (REST). The priority is kept
// when the call comes before the atlas is in. Cheap when nothing is pending.
export function wantAssets(type, prio = PRIORITY.DRAWN) {
  // the figure's zoom-step variants are a group of their own (scripts/v6.py)
  if (pixelScale && pixelScale !== 2 && pending.has(`${type}@${pixelScale}`)) want(`${type}@${pixelScale}`, prio);
  want(type, prio);
}

function want(type, prio) {
  if ((priority.get(type) ?? -1) < prio) priority.set(type, prio);
  const job = pending.get(type);
  if (!job || job.state !== 'idle') return;
  job.state = 'queued';
  queue.push(type);
  pump();
}

// Starts the next queued groups, highest priority first, first asked first among equals.
function pump() {
  while (running < PARALLEL && queue.length) {
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
      if ((priority.get(queue[i]) ?? 0) > (priority.get(queue[best]) ?? 0)) best = i;
    }
    const [g] = queue.splice(best, 1);
    const job = pending.get(g);
    if (!job) continue;
    running++;
    job.state = 'loading';
    job.load().finally(() => { running--; pump(); });
  }
}

// True while the figure group `type` is still to come: nothing of it is drawn meanwhile.
export function assetPending(type) {
  return pending.has(type);
}

// Figure groups still to fetch; for measurements.
export function pendingAssets() {
  return [...pending.keys()];
}

// Sprites asked for that no loaded sheet holds, each reported once. Nothing is drawn by code in
// their place, so a gap in the sheets shows up here (and in scripts/check-sprites.js) instead of
// as a stand-in. `group` is the figure group of the key: while it is on its way, nothing is missing.
const missing = new Set();
export function reportMissing(key, group = null) {
  if (!ready || (group && pending.has(group)) || missing.has(key)) return;
  missing.add(key);
  console.error(`missing sprite: ${key}`);
}

// Decoded sheet: an ImageBitmap, decoded off the main thread, so a sheet arriving mid-game
// costs no frame; an Image where the browser has no createImageBitmap.
async function loadImage(url) {
  if (typeof createImageBitmap === 'function') {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`asset ${url}`);
    return createImageBitmap(await r.blob());
  }
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error(`asset ${url}`));
    im.src = url;
  });
}

// One sprite as a window of its sheet (a single file or an atlas sheet), with the metadata
// the renderers expect; nothing is copied.
function stageSprite(staged, key, m, im, sx, sy, sw, sh, setName, url) {
  const c = {
    sheet: im, sx, sy, sw, sh, width: m.w, height: m.h,
    ss: m.ss || SS[key] || 2,
    ax: m.ax ?? Math.round(m.w / 2),
    ay: m.ay ?? m.h,
    faceLeft: !!m.left,
    // Painted art (hero portraits from the raw sheets) is scaled smoothly, not on the pixel grid.
    smooth: !!m.smooth,
    // The set the frame comes from, so an animation never mixes two sets' frames.
    set: setName,
  };
  staged.images.set(key, c);
  staged.urls.set(key, url);
  staged.meta.set(key, m);
}

// Stages every sprite of the atlas sheets `which` (indices into atlas.files).
async function stageSheets(base, atlas, which, staged) {
  const sheets = new Map(await Promise.all(which.map(async (i) => [i, await loadImage(new URL(atlas.files[i], base))])));
  for (const [key, m] of Object.entries(atlas.sprites)) {
    if (!sheets.has(m.a)) continue;
    stageSprite(staged, key, m, sheets.get(m.a), m.x, m.y, m.w, m.h, m.set, new URL(atlas.files[m.a], base).href);
  }
}

// Stages the figure or world group `g`. A group the atlas marks `shared` (scripts/v6.py) comes
// from puddlehold.com/v6/sheets/, the copy every game loads, so the browser fetches a figure
// once for all of them; when that fails (opened from a file, an older /v6/), the set's own
// sheets stand in.
async function stageGroup(base, atlas, g, which, staged) {
  const shared = atlas.shared?.[g];
  if (shared) {
    try {
      const sheets = await Promise.all(shared.files.map((f) => loadImage(new URL(f, base))));
      const part = new Map();
      for (const [key, p] of Object.entries(shared.sprites)) {
        const m = atlas.sprites[key];
        if (!m || !sheets[p.a]) throw new Error(`shared sprite ${key}`);
        part.set(key, [m, sheets[p.a], p.x, p.y, new URL(shared.files[p.a], base).href]);
      }
      for (const [key, [m, im, x, y, url]] of part) stageSprite(staged, key, m, im, x, y, m.w, m.h, m.set, url);
      return;
    } catch (e) {
      console.warn(`shared sheets of ${g} unavailable, using the set's own`, e);
    }
  }
  await stageSheets(base, atlas, which, staged);
}

function publish(staged) {
  for (const [k, v] of staged.images) images.set(k, v);
  for (const [k, v] of staged.urls) urls.set(k, v);
  for (const [k, v] of staged.meta) meta.set(k, v);
}

// Atlas sheets (scripts/atlas.py): a handful of files instead of one request per sprite.
// The sheets are packed per group (`world`: ground, buildings, props, fx; one group per
// figure). A lazy set fetches only `world` now and each figure group on demand (wantAssets)
// or by the prefetch that follows the first publish, so the style's 26 MB of figures do
// not hold up the start. The fallback set is fetched the same way, and a figure group the
// style has itself replaces the fallback's loader before anything is fetched, so the
// fallback's figures are only decoded where the style has none (assetPending tells the
// renderer to wait for a group instead of drawing the procedural art meanwhile).
async function loadFromAtlas(base, atlas, staged, lazy) {
  const groups = atlas.groups || { world: atlas.files.map((_, i) => i) };
  const eager = lazy ? ['world'] : Object.keys(groups);
  await Promise.all(eager.filter((g) => groups[g]).map((g) => stageGroup(base, atlas, g, groups[g], staged)));
  for (const [g, which] of Object.entries(groups)) {
    if (eager.includes(g)) continue;
    pending.set(g, {
      state: 'idle',
      load: async () => {
        const part = { images: new Map(), urls: new Map(), meta: new Map() };
        try {
          await stageGroup(base, atlas, g, which, part);
        } catch (e) {
          console.warn(`sprite group ${g} unavailable`, e);
          pending.delete(g);
          return;
        }
        pending.delete(g);
        publish(part);
        for (const fn of updateListeners) fn(g);
      },
    });
  }
  return true;
}

// Queues every pending group behind the ones already asked for, so the whole style is in
// after a while even for figures not drawn yet.
// Not from the menu any more: that fetched all 87 sheets (34 MB) even when nobody played.
// The match start calls startPrefetch(); with the browser's data saver on, figures only come
// when they are drawn.
export function startPrefetch(nav = globalThis.navigator) {
  if (prefetch || nav?.connection?.saveData) return false;
  prefetch = true;
  if (ready) prefetchPending();
  return true;
}

// Resolves once the assets are in and none of the figure groups `types` is pending any more,
// or after timeoutMs (a lost sheet must not keep the match from starting). onProgress gets
// the share done (0..1) while it waits.
export function whenLoaded(types, { onProgress = () => {}, timeoutMs = 20000 } = {}) {
  for (const ty of types) wantAssets(ty, PRIORITY.OWN);
  const total = types.length + 1;
  const done = () => (ready ? 1 : 0) + types.filter((ty) => ready && !pending.has(ty)).length;
  return new Promise((resolve) => {
    const t0 = Date.now();
    const check = () => {
      const n = done();
      onProgress(n / total);
      if (n >= total || Date.now() - t0 > timeoutMs) { resolve(n >= total); return; }
      setTimeout(check, 100);
    };
    check();
  });
}

function prefetchPending() {
  // queued as a whole before the first fetch starts, so a group asked for earlier wins
  for (const [g, job] of pending) {
    if (job.state !== 'idle') continue;
    job.state = 'queued';
    queue.push(g);
  }
  pump();
}

// Single files of one set (no atlas built): one request per sprite.
async function loadFromFiles(base, name, staged) {
  const manifest = await (await fetch(new URL('manifest.json', base))).json();
  await Promise.all(Object.entries(manifest).map(async ([key, m]) => {
    const url = new URL(m.file || `${key}.png`, base);
    const im = await loadImage(url);
    // Drawn scaled to the manifest size, like the atlas builder does.
    stageSprite(staged, key, m, im, 0, 0, im.width, im.height, name, url.href);
  }));
  return true;
}

// One set: its atlas, or its single files when no atlas was built.
async function loadSet(base, name, staged, lazy = false) {
  let atlas = null;
  try { const r = await fetch(new URL('atlas.json', base)); if (r.ok) atlas = await r.json(); } catch { /* no atlas: single files */ }
  try {
    return atlas ? await loadFromAtlas(base, atlas, staged, lazy) : await loadFromFiles(base, name, staged);
  } catch (e) {
    console.warn(`sprite set ${name} unavailable`, e);
    if (atlas) { try { return await loadFromFiles(base, name, staged); } catch (e2) { console.warn(`sprite set ${name} unavailable`, e2); } }
  }
  return false;
}

export async function loadAssets() {
  if (started || typeof Image === 'undefined' || !STYLE.sheets) return;
  started = true;
  // Staged until everything is in, then published in one step. The fallback set goes first,
  // the style's own set over it, so each atlas holds only its own sprites and the fallback's
  // is shared (and cached) by every style.
  const staged = { images: new Map(), urls: new Map(), meta: new Map() };
  let loaded = false;
  for (const [i, base] of SETS.entries()) {
    if (await loadSet(base, SET_NAMES[i], staged, !!STYLE.lazy)) loaded = true;
  }
  if (loaded) publish(staged);
  // Published even when nothing loaded: the procedural art then stays, but the page goes on.
  ready = true;
  readyAt = performance.now();
  // Groups asked for before the atlas was in (the own hero picked in the menu) go first.
  for (const g of [...pending.keys()]) if (priority.has(g)) want(g, priority.get(g));
  // A match that started before the atlas was in still gets its prefetch (startPrefetch).
  if (pending.size && prefetch) prefetchPending();
  for (const fn of listeners.splice(0)) fn();
}
