// HerpDerp sprites from the packed atlas (Pages workflow, `npm run atlas`). Without atlas.json
// loadAssets fails, so the start page can say so, instead of fetching 3500 single files. Each sprite is a window on its decoded sheet (sheet, sx, sy,
// sw, sh; drawn with blit) with its drawn size (width, height), its anchor (ax, ay = feet), its
// scale (ss = sheet px per screen px at zoom 1) and whether the figure looks left. One decoded
// bitmap per sheet instead of a canvas per frame keeps the browser's memory low (HerpDerp v6,
// same as Siege).
const BASE = new URL('../assets/herpderp/', import.meta.url);
const images = new Map();

export const asset = (key) => images.get(key) || null;

// Draws a sprite: a canvas, or a sheet sprite blitted from its window of the sheet.
export function blit(ctx, img, dx, dy, dw = img.width, dh = img.height) {
  if (img.sheet) ctx.drawImage(img.sheet, img.sx, img.sy, img.sw, img.sh, dx, dy, dw, dh);
  else ctx.drawImage(img, dx, dy, dw, dh);
}

// A canvas holding the sprite's pixels, for code that needs an image source of its own
// (patterns): the sprite itself when it is a canvas already.
export function toCanvas(img) {
  if (!img.sheet) return img;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  blit(c.getContext('2d'), img, 0, 0);
  return c;
}

// Decoded sheet: an ImageBitmap, decoded off the main thread; an Image where the browser has
// no createImageBitmap.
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

function stage(key, m, im, sx, sy, sw, sh) {
  images.set(key, {
    sheet: im, sx, sy, sw, sh, width: m.w, height: m.h,
    ss: m.ss || 2,
    ax: m.ax ?? Math.round(m.w / 2),
    ay: m.ay ?? m.h,
    faceLeft: !!m.left,
    // Painted art (hero portraits from the raw sheets) is scaled smoothly, not on the pixel grid.
    smooth: !!m.smooth,
    // Figures cut from the raw sheets in full colour: shrunk once per size with the best filter.
    hq: !!m.hq,
  });
}

// One sheet group of the atlas. A group marked `shared` (scripts/v6.py) comes from
// puddlehold.com/v6/sheets/, the copy every Puddlehold game loads, so the browser fetches a
// figure once for all of them; when that fails (local server, an older /v6/), the own sheets
// stand in. `sheet` is told about every sheet that arrived (progress).
async function loadGroup(atlas, g, which, sheet = () => {}) {
  const fetchImage = async (url) => { const im = await loadImage(url); sheet(); return im; };
  const shared = atlas.shared?.[g];
  if (shared) {
    try {
      const sheets = await Promise.all(shared.files.map((f) => fetchImage(new URL(f, BASE))));
      const part = Object.entries(shared.sprites).map(([key, p]) => {
        const m = atlas.sprites[key];
        if (!m || !sheets[p.a]) throw new Error(`shared sprite ${key}`);
        return [key, m, sheets[p.a], p.x, p.y];
      });
      for (const [key, m, im, x, y] of part) stage(key, m, im, x, y, m.w, m.h);
      return;
    } catch (e) {
      console.warn(`shared sheets of ${g} unavailable, using the own`, e);
    }
  }
  const sheets = new Map(await Promise.all(which.map(async (i) => [i, await fetchImage(new URL(atlas.files[i], BASE))])));
  for (const [key, m] of Object.entries(atlas.sprites)) if (sheets.has(m.a)) stage(key, m, sheets.get(m.a), m.x, m.y, m.w, m.h);
}

// Groups not fetched yet: group -> loader. The menu holds up only for the world sheets with
// what it shows (hero portraits, marks in the room list); the rest of the world group
// (WORLD_REST: ground props, effects, icons) and every figure group wait for a night (SV-26):
// prepareNight() asks for the own hero and WORLD_REST, startPrefetch() then queues the rest in
// the background, unless the browser asks to save data. A figure group is fetched by priority
// (OWN: the picked hero, DRAWN: a figure on screen, REST: the background prefetch), two at a time,
// so the own hero is never stuck behind the crowd on a slow connection (same scheme as Siege).
export const PRIORITY = { REST: 0, DRAWN: 1, OWN: 2 };
export const WORLD_REST = '@world';
const MENU_SPRITE = /^(portrait|mark)_/;
const PARALLEL = 2;
// a failed group is fetched again after 2, 4, 8 ... s, at most every 30 s
const RETRY_MS = 2000, RETRY_MAX = 30000;
const pending = new Map();
const priority = new Map();
const queue = [];
let running = 0;
let prefetch = false; // a night has started: the background prefetch may run
let worldWaiters = [];
const arrived = new Set(); // called after any group came in

// fn() runs each time a sheet group arrives, so icons drawn without it can be drawn again.
export function onAssets(fn) { arrived.add(fn); return () => arrived.delete(fn); }

// Data saver on (Chrome, Android): figures come only when they are drawn.
export const saveData = () => { try { return !!globalThis.navigator?.connection?.saveData; } catch { return false; } };

// Asks for the group `type`; cheap when nothing is pending. A priority asked for before the
// atlas is in is kept.
export function wantAssets(type, prio = PRIORITY.DRAWN) {
  if ((priority.get(type) ?? -1) < prio) priority.set(type, prio);
  const job = pending.get(type);
  if (!job || job.state !== 'idle') return;
  job.state = 'queued';
  queue.push(type);
  pump();
}

// The own hero first, then the world sheets the menu did not need.
export function prepareNight(hero) {
  if (hero) wantAssets(hero, PRIORITY.OWN);
  wantAssets(WORLD_REST, PRIORITY.OWN);
}

// A night starts: every other figure group follows in the background (not with data saver on).
export function startPrefetch() {
  prefetch = true;
  if (saveData()) return;
  for (const g of pending.keys()) wantAssets(g, PRIORITY.REST);
}

// True until the rest of the world group is in; worldReady() resolves then.
export const worldPending = () => pending.has(WORLD_REST);
export function worldReady() {
  if (!worldPending()) return Promise.resolve();
  return new Promise((resolve) => worldWaiters.push(resolve));
}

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

// True while the figure group `type` is still to come: its figures are not drawn meanwhile.
export const assetPending = (type) => pending.has(type);

// Group names still to fetch; for measurements.
export const pendingAssets = () => [...pending.keys()];

export async function loadAssets(onProgress = () => {}) {
  const res = await fetch(new URL('atlas.json', BASE));
  if (!res.ok) throw new Error(`atlas.json ${res.status}`);
  const atlas = await res.json();
  const groups = { ...(atlas.groups || { world: atlas.files.map((_, i) => i) }) };
  // Shared world sheets (puddlehold.com/v6/sheets/) come as one set the other games cached already.
  if (groups.world && !atlas.shared?.world) {
    const menu = new Set();
    for (const [key, m] of Object.entries(atlas.sprites)) if (MENU_SPRITE.test(key) && groups.world.includes(m.a)) menu.add(m.a);
    const rest = groups.world.filter((i) => !menu.has(i));
    if (menu.size && rest.length) { groups.world = groups.world.filter((i) => menu.has(i)); groups[WORLD_REST] = rest; }
  }
  const eager = Object.keys(groups).filter((g) => g === 'world');
  const total = eager.reduce((n, g) => n + (atlas.shared?.[g]?.files.length ?? groups[g].length), 0) || 1;
  let done = 0;
  await Promise.all(eager.map((g) => loadGroup(atlas, g, groups[g], () => onProgress(++done / total))));
  for (const [g, which] of Object.entries(groups)) {
    if (eager.includes(g)) continue;
    const job = {
      state: 'idle', tries: 0,
      load: async () => {
        try {
          await loadGroup(atlas, g === WORLD_REST ? 'world' : g, which);
        } catch (e) {
          // A dead spot or a network change must not hide these figures until a reload: the
          // group stays pending (its figures show their shadow) and is fetched again later.
          console.warn(`sprite group ${g} unavailable, trying again`, e);
          job.state = 'retry';
          job.tries++;
          setTimeout(() => { job.state = 'queued'; queue.push(g); pump(); }, Math.min(RETRY_MAX, RETRY_MS * 2 ** (job.tries - 1)));
          return;
        }
        // frames cached while the group was missing must not stay empty
        frameCache.clear();
        refHeight.clear();
        pending.delete(g);
        if (g === WORLD_REST) { for (const w of worldWaiters) w(); worldWaiters = []; }
        for (const fn of arrived) { try { fn(g); } catch (e) { console.warn(e); } }
      },
    };
    pending.set(g, job);
  }
  // groups asked for while the atlas was on its way (a hero picked early, a figure drawn)
  for (const g of priority.keys()) { const job = pending.get(g); if (job?.state === 'idle') { job.state = 'queued'; queue.push(g); } }
  if (prefetch) startPrefetch();
  pump();
}

// Frames of one pose: `<type>_<view>_<pose>1..n` for the views S, SE, NE, N, `<type>_<pose>1..n`
// for the side view (E). Falls back to the side view, then to the bare `<type>_<pose>` sprite.
const frameCache = new Map();
// `phase` picks a variant set such as the Black Knight's `_p1` (no arms) and `_p2` (no legs).
export function frames(type, pose, view = 'e', phase = '') {
  // not cached and not drawn while the group is on its way
  if (pending.has(type)) { wantAssets(type); return []; }
  const ck = `${type}|${pose}|${view}|${phase}`;
  let out = frameCache.get(ck);
  if (out) return out;
  const seq = (base) => {
    const r = [];
    for (let i = 1; asset(`${base}${i}${phase}`); i++) r.push(asset(`${base}${i}${phase}`));
    if (!r.length && asset(`${base}${phase}`)) r.push(asset(`${base}${phase}`));
    return r;
  };
  out = view !== 'e' ? seq(`${type}_${view}_${pose}`) : [];
  if (!out.length) out = seq(`${type}_${pose}`);
  if (!out.length && pose !== 'idle') out = frames(type, 'idle', view, phase);
  if (!out.length && phase) out = frames(type, pose, view);
  // variants are meant to differ in height (a legless knight is shorter)
  if (SIZE_POSES.has(pose) && !phase) evenSize(type, out);
  frameCache.set(ck, out);
  return out;
}

// Some sheets draw a figure taller in one view than in another (Jeanne's side view is about 11 %
// smaller than her front and back), so she grew and shrank while turning. Walk and idle frames
// are scaled to the figure's mean height over all views; attacks and falls keep their poses.
const SIZE_POSES = new Set(['walk', 'idle']);
const SIZE_VIEWS = ['', 's_', 'se_', 'ne_', 'n_'];
const refHeight = new Map();
const meanHeight = (list) => list.reduce((sum, c) => sum + c.height / c.ss, 0) / list.length;
function rawSeq(base) {
  const r = [];
  for (let i = 1; asset(`${base}${i}`); i++) r.push(asset(`${base}${i}`));
  return r;
}
function evenSize(type, list) {
  if (!list.length || list[0].evened) return;
  let ref = refHeight.get(type);
  if (ref === undefined) {
    const sets = [];
    for (const v of SIZE_VIEWS) for (const p of SIZE_POSES) { const r = rawSeq(`${type}_${v}${p}`); if (r.length) sets.push(meanHeight(r)); }
    ref = sets.length ? sets.reduce((a, b) => a + b, 0) / sets.length : 0;
    refHeight.set(type, ref);
  }
  const f = ref ? ref / meanHeight(list) : 1;
  const k = Math.abs(f - 1) < 0.02 ? 1 : Math.max(0.85, Math.min(1.15, f));
  for (const c of list) { if (!c.evened) { c.ss /= k; c.evened = true; } }
}

// Effect animations: fx_<name>_0..4.
export function fxFrames(name) {
  const ck = `fx|${name}`;
  let out = frameCache.get(ck);
  if (!out) {
    out = [];
    for (let i = 0; asset(`${name}_${i}`); i++) out.push(asset(`${name}_${i}`));
    frameCache.set(ck, out);
  }
  return out;
}

// Inline mark for text (crown, lock, star, cross): a sprite sized like the letters around it.
export function markIcon(key) {
  const c = iconCanvas(key, 32);
  c.className = 'mark';
  return c;
}

// Small copy of a sprite for the DOM (portraits, slot icons, cards).
export function iconCanvas(key, size = 64) {
  const src = asset(key);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  if (!src) return c;
  if (src.smooth) ctx.imageSmoothingQuality = 'high';
  const k = Math.min(size / src.width, size / src.height);
  const w = src.width * k, h = src.height * k;
  blit(ctx, src, (size - w) / 2, (size - h) / 2, w, h);
  return c;
}
