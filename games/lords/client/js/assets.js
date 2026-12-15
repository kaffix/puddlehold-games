// Sprite loading: the HerpDerp set of Siege Happens, the faction, Lords and RTS sets. Each set
// comes from its atlas when built (static build: scripts/build-atlas.py), single files otherwise. Each sprite is a window on
// its decoded sheet (sheet, sx, sy, sw, sh; drawn with blit) with its drawn size (width, height), its manifest metadata and
// the bounding box of its opaque pixels (used to fit buildings). One decoded bitmap per sheet instead of a canvas per
// sprite keeps the browser's memory low (HerpDerp v6, same as Siege).
import { UNITS, BUILDINGS, FACTION_LIST, CREEPS } from '../shared/data.js';

const HD = new URL('../assets/herpderp/', import.meta.url);
const RTS = new URL('../assets/rts/', import.meta.url);
// Sultanate and Shogunate units cut from the ChatGPT sheets: scripts/sheet-import.py.
const FACTIONS = new URL('../assets/factions/', import.meta.url);
// Hand-painted set (gold mine, stump, construction stages, emblems): scripts/lords-sprites.py.
const LORDS = new URL('../assets/lords/', import.meta.url);
export const SITE_STAGES = 4;
// Animation frames are optional and counted after loading, so sprite sets may differ in length.
// chop/mine/build: worker tool swings (axe, pickaxe, hammer).
const ANIM_MAX = { idle: 6, walk: 12, attack: 8, dead: 8, hit: 3, chop: 8, mine: 8, build: 8 };
const FRAMES = ['idle', ...Object.entries(ANIM_MAX).flatMap(([a, n]) => Array.from({ length: n }, (_, i) => `${a}${i + 1}`))];
// Directional views of the Siege sheets (see render.js viewOf): idle and walk only, the
// other poses exist as the side view.
const DIR_VIEWS = ['s', 'se', 'ne', 'n'];
const DIR_FRAMES = DIR_VIEWS.flatMap((v) => ['idle', 'walk'].flatMap((a) => Array.from({ length: ANIM_MAX[a] }, (_, i) => `${v}_${a}${i + 1}`)));
const counts = new Map();

// Number of frames <base>_<anim>1..N that loaded (0 if none).
export function frameCount(base, anim) {
  const id = `${base}|${anim}`;
  let n = counts.get(id);
  if (n === undefined) {
    n = 0;
    while (n < ANIM_MAX[anim] && images.has(`${base}_${anim}${n + 1}`)) n++;
    counts.set(id, n);
  }
  return n;
}

const images = new Map();

export function sprite(key) {
  return images.get(key) || null;
}

// Every sprite key the game may draw; also used by scripts/build-static.js to pick atlas content.
export function wantedSprites() {
  const k = new Set(['oak', 'oak2', 'pine', 'coins', 'coins2', 'woodpile', 'rock', 'bush', 'goldmine', 'goldmine_empty', 'stump',
    'chest', 'camp_tent', 'camp_woodpile', 'campfire_0', 'campfire_1', 'campfire_2', 'campfire_3', 'campfire_4']);
  const unit = (sp) => { for (const fr of FRAMES) k.add(`${sp}_${fr}`); for (const fr of DIR_FRAMES) k.add(`${sp}_${fr}`); };
  for (const u of Object.values(CREEPS)) unit(u.sprite);
  for (const f of FACTION_LIST) {
    for (const u of Object.values(UNITS[f])) unit(u.sprite);
    for (const b of Object.values(BUILDINGS[f])) {
      k.add(b.sprite);
      for (let i = 0; i < SITE_STAGES; i++) k.add(`site_${f}_${b.type}_${i}`);
      k.add(`ruin_${f}_${b.type}`);
      k.add(`dmg_${f}_${b.type}`);
    }
    k.add(`emblem_${f}`);
    k.add(`banner_${f}`);
  }
  for (const t of ['grass', 'lush', 'dirt', 'sand', 'water']) k.add(`tex_${t}`);
  for (const i of ['move', 'stop', 'hold', 'attack', 'weapons', 'armor', 'back', 'cancel', 'gather', 'build', 'repair']) k.add(`icon_${i}`);
  for (let i = 0; i < 4; i++) { k.add(`proj_arrow_${i}`); k.add(`proj_boulder_${i}`); k.add(`proj_cannonball_${i}`); k.add(`fx_smoke_${i}`); }
  for (let i = 0; i < 5; i++) { k.add(`fx_heal_${i}`); k.add(`fx_smash_${i}`); k.add(`fx_meteorHit_${i}`); }
  // pixel sprites (scripts/pixel-sprites.py): owner pennants, faction signs, loot glint, marks
  for (let i = 0; i < 3; i++) { k.add(`pennant_${i}`); k.add(`pennantCloth_${i}`); }
  for (let i = 0; i < 4; i++) k.add(`fx_glint_${i}`);
  for (const f of FACTION_LIST) k.add(`sign_${f}`);
  for (const m of ['ico_food', 'mark_star', 'mark_cross', 'mark_lock']) k.add(m);
  return k;
}

// Draws a sprite: a canvas, or a sheet sprite blitted from its window of the sheet.
export function blit(ctx, img, dx, dy, dw = img.width, dh = img.height) {
  if (img.sheet) ctx.drawImage(img.sheet, img.sx, img.sy, img.sw, img.sh, dx, dy, dw, dh);
  else ctx.drawImage(img, dx, dy, dw, dh);
}

// Draws the part (sx, sy, sw, sh in sprite pixels) of a sprite.
export function blitPart(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh) {
  if (img.sheet) ctx.drawImage(img.sheet, img.sx + sx, img.sy + sy, sw, sh, dx, dy, dw, dh);
  else ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

// A canvas holding the sprite's pixels, for code that reads them (getImageData, patterns):
// the sprite itself when it is a canvas already.
export function toCanvas(img) {
  if (!img.sheet) return img;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  blit(c.getContext('2d', { willReadFrequently: true }), img, 0, 0);
  return c;
}

// Decoded sheet: an ImageBitmap, decoded off the main thread; an Image where the browser has
// no createImageBitmap. Each URL is fetched and decoded once: the shared /v6/ sheets are named
// by several groups and sets, and used to come five times over (L9).
const decoded = new Map();
function loadImage(url) {
  const key = String(url);
  let p = decoded.get(key);
  if (!p) {
    p = decodeImage(url);
    p.catch(() => decoded.delete(key));
    decoded.set(key, p);
  }
  return p;
}

async function decodeImage(url) {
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

function opaqueBox(s) {
  const c = toCanvas(s);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (data[(y * c.width + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? { x0: 0, y0: 0, x1: c.width, y1: c.height } : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

function stage(key, m, im, sx, sy, sw, sh) {
  // A cell stored at another size than drawn (a single file off its manifest size) gets a
  // canvas of the drawn size, scaled pixel-exact.
  if (sw !== m.w || sh !== m.h) {
    const c = document.createElement('canvas');
    c.width = m.w;
    c.height = m.h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, m.w, m.h);
    im = c; sx = 0; sy = 0; sw = m.w; sh = m.h;
  }
  images.set(key, {
    sheet: im, sx, sy, sw, sh, width: m.w, height: m.h,
    ss: m.ss || 2,
    ax: m.ax ?? Math.round(m.w / 2),
    ay: m.ay ?? m.h,
    // re-cut from the raw sheets in full colour: shrunk by averaging, not by pixel picking
    hq: !!m.hq,
  });
}

// Fetches one set and returns its sprites as [key, meta, image, sx, sy, sw, sh] without staging,
// so all sets can load at once while earlier sets still take precedence.
async function loadSet(base, keys) {
  try {
    const r = await fetch(new URL('atlas.json', base));
    if (r.ok) {
      const atlas = await r.json();
      const groups = atlas.groups || { world: atlas.files.map((_, i) => i) };
      const out = (await Promise.all(Object.entries(groups).map(([g, which]) => loadGroup(base, atlas, g, which)))).flat()
        .filter(([k]) => keys.has(k));
      // Sprites too large for a sheet stay single files.
      return out.concat(await loadFiles(base, keys, new Set(Object.keys(atlas.sprites))));
    }
  } catch { /* fall back to single files */ }
  return loadFiles(base, keys, new Set());
}

// One sheet group of an atlas as [key, meta, image, sx, sy, sw, sh]. A group marked `shared`
// (scripts/v6.py) comes from puddlehold.com/v6/sheets/, the copy every Puddlehold game loads,
// so the browser fetches a figure once for all of them; when that fails (local server, an
// older /v6/), the set's own sheets stand in.
async function loadGroup(base, atlas, g, which) {
  const shared = atlas.shared?.[g];
  if (shared) {
    try {
      const sheets = await Promise.all(shared.files.map((f) => loadImage(new URL(f, base))));
      return Object.entries(shared.sprites).map(([k, p]) => {
        const m = atlas.sprites[k];
        if (!m || !sheets[p.a]) throw new Error(`shared sprite ${k}`);
        return [k, m, sheets[p.a], p.x, p.y, m.w, m.h];
      });
    } catch (e) {
      console.warn(`shared sheets of ${g} unavailable, using the set's own`, e);
    }
  }
  const sheets = new Map(await Promise.all(which.map(async (i) => [i, await loadImage(new URL(atlas.files[i], base))])));
  return Object.entries(atlas.sprites).filter(([, m]) => sheets.has(m.a)).map(([k, m]) => [k, m, sheets.get(m.a), m.x, m.y, m.sw ?? m.w, m.sh ?? m.h]);
}

async function loadFiles(base, keys, skip) {
  const manifest = await (await fetch(new URL('manifest.json', base))).json();
  const out = await Promise.all(Object.entries(manifest).filter(([k]) => keys.has(k) && !skip.has(k)).map(async ([key, m]) => {
    try {
      const im = await loadImage(new URL(m.file || `${key}.png`, base));
      return [key, m, im, 0, 0, im.width, im.height];
    } catch (e) { console.warn(e.message); return null; }
  }));
  return out.filter(Boolean);
}

export async function loadAssets(onProgress) {
  const keys = wantedSprites();
  onProgress?.(0);
  // Precedence: Lords over factions over RTS over HerpDerp (first staged key wins).
  const sets = await Promise.all([LORDS, FACTIONS, RTS, HD].map((b) => loadSet(b, keys)));
  onProgress?.(0.5);
  for (const set of sets) for (const [key, m, im, sx, sy, sw, sh] of set) if (!images.has(key)) stage(key, m, im, sx, sy, sw, sh);
  // Buildings and props are fitted to their footprint by their visible pixels.
  for (const k of ['goldmine', 'goldmine_empty', 'stump', 'camp_tent', 'oak', 'oak2', 'pine', ...FACTION_LIST.flatMap((f) => Object.values(BUILDINGS[f]).flatMap((b) => [b.sprite, ...Array.from({ length: SITE_STAGES }, (_, i) => `site_${f}_${b.type}_${i}`)]))]) {
    const c = images.get(k);
    if (c) c.box = opaqueBox(c);
  }
  // Sites, damage and ruins share the finished building's canvas, so they take its box to stay aligned.
  for (const f of FACTION_LIST) for (const b of Object.values(BUILDINGS[f])) {
    const full = images.get(b.sprite);
    if (!full?.box) continue;
    for (const k of [...Array.from({ length: SITE_STAGES }, (_, i) => `site_${f}_${b.type}_${i}`), `ruin_${f}_${b.type}`, `dmg_${f}_${b.type}`]) {
      const c = images.get(k);
      if (!c) continue;
      if (c.width === full.width && c.height === full.height) c.box = full.box;
      else if (k.startsWith('dmg_') || k.startsWith('ruin_')) {
        // Painted states on their own canvas: own box, drawn at the finished building's scale.
        c.box = opaqueBox(c);
        c.refW = full.box.x1 - full.box.x0;
      }
    }
  }
  onProgress?.(1);
}

// Small square thumbnail of a sprite for buttons and portraits.
const thumbs = new Map();
export function thumb(key, size, flip = false) {
  const id = `${key}|${size}|${flip}`;
  let c = thumbs.get(id);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const s = sprite(key);
  if (s) {
    const box = s.box || opaqueBox(s);
    s.box = box;
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    const sc = Math.min(size / bw, size / bh) * 0.92;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = sc < 1;
    ctx.save();
    if (flip) { ctx.translate(size, 0); ctx.scale(-1, 1); }
    blitPart(ctx, s, box.x0, box.y0, bw, bh, (size - bw * sc) / 2, (size - bh * sc) / 2, bw * sc, bh * sc);
    ctx.restore();
  }
  // Before the sheets are in the thumb is blank; it is not kept, so the next call draws it (LOR-35).
  if (s) thumbs.set(id, c);
  return c;
}

// Thumbnails on the page get a backing store of their shown size in device pixels, so the
// browser does not rescale them a second time: a 64 px icon in a 42 px slot lost pixel rows,
// and on a 2x screen every icon was blown up. Their CSS sets the shown size (never the
// canvas's own), and they are redrawn whenever it changes: shown at last, other layout, zoom.
let fitter = null;
function fitThumb(c, css) {
  const px = Math.round(css * (window.devicePixelRatio || 1));
  if (!px || c.width === px) return;
  c.width = c.height = px;
  c.getContext('2d').drawImage(thumb(c.dataset.thumb, px), 0, 0);
}

export function thumbCanvas(key, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(thumb(key, size), 0, 0);
  c.dataset.thumb = key;
  if (typeof ResizeObserver === 'function') {
    if (!fitter) {
      fitter = new ResizeObserver((list) => {
        for (const e of list) {
          if (e.target.isConnected) fitThumb(e.target, e.contentRect.width);
          else fitter.unobserve(e.target);
        }
      });
      // Zooming changes the pixel density but not the CSS size, which the observer misses.
      window.addEventListener('resize', () => {
        for (const t of document.querySelectorAll('canvas[data-thumb]')) fitThumb(t, t.clientWidth);
      });
    }
    fitter.observe(c);
  }
  return c;
}

export function thumbInto(el, key, size) {
  const c = thumb(key, size);
  const copy = document.createElement('canvas');
  copy.width = c.width;
  copy.height = c.height;
  copy.getContext('2d').drawImage(c, 0, 0);
  el.appendChild(copy);
  return copy;
}
