// Ground telegraphs: animated pixel overlays that mark spell areas before and while they
// hit. Hostile zones are tile grids in the owner's colour (red for enemies, gold for the own
// hero, turquoise for allies) with poison gas and flame variants; friendly zones are soft
// glowing rings. Figures themselves barely animate on the ground, so these overlays are what
// tells a player where to stand and where not to.
//
// A telegraph is { type, shape, x, y, r, r2, a, w, t, d, color?, fill?, edge?, seed, charge?,
// hold?, grow? }: shape 'circle' (default), 'ring' (r2 inner radius, safe inside), 'cone'
// (a direction in degrees, w opening angle) or 'line' (a direction, r length, w width).
import { TW, TH } from './iso.js';
import { asset, onAssets } from './assets.js';
import { blit } from './draw.js';

// Palette per telegraph type. `warn` takes the owner's colour at runtime.
export const TELEGRAPH = {
  warn: { c: '#ff3a2a', fill: 'rgba(255,50,30,.30)', hostile: true },
  poison: { c: '#2a9a2a', c2: '#e2ff4a', fill: 'rgba(190,255,40,.58)', hostile: true },
  fire: { c: '#ff6a10', c2: '#ffe04a', fill: 'rgba(255,90,10,.62)', hostile: true },
  heal: { c: '#2fe07a', glow: 'rgba(47,224,122,.35)', fill: 'rgba(47,224,122,.14)' },
  buff: { c: '#ffd24a', glow: 'rgba(255,210,74,.35)', fill: 'rgba(255,210,74,.14)' },
  shield: { c: '#5ab8ff', glow: 'rgba(90,184,255,.38)', fill: 'rgba(90,184,255,.14)' },
};

// Thick dark outlines are the HerpDerp signature.
const LOOK = { outline: 2.5, width: 3, dash: false, join: 'miter' };

const RAD = Math.PI / 180;

// Deterministic per-cell noise so flicker does not jump when the frame rate changes.
function hash(a, b, c = 0) {
  let n = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return (n ^ (n >>> 16)) / 4294967296;
}

// Relative depth (0 centre .. 1 edge) of a world point inside the telegraph, or -1 outside.
function inside(f, px, py) {
  const dx = px - f.x, dy = py - f.y, d = Math.hypot(dx, dy);
  switch (f.shape) {
    case 'ring': return d <= f.r && d >= (f.r2 || 0) ? d / f.r : -1;
    case 'cone': {
      if (d > f.r) return -1;
      const diff = ((Math.atan2(dy, dx) / RAD - (f.a || 0)) % 360 + 540) % 360 - 180;
      return Math.abs(diff) <= (f.w || 60) / 2 ? d / f.r : -1;
    }
    case 'line': {
      const ar = (f.a || 0) * RAD, ux = Math.cos(ar), uy = Math.sin(ar);
      const t = dx * ux + dy * uy, n = Math.abs(dy * ux - dx * uy);
      return t >= 0 && t <= f.r && n <= (f.w || 1) / 2 ? t / f.r : -1;
    }
    default: return d <= f.r ? d / f.r : -1;
  }
}

// World tiles whose centre lies inside the telegraph, as parallel arrays. The result depends
// only on the shape parameters and the centre, so a field that lives several frames reuses it;
// `follow` fields move every frame and bypass the cache.
const CELL_CACHE_MAX = 64;
const cellCache = new Map();
function computeCells(f) {
  const tx = [], ty = [], dd = [];
  let x0 = f.x - f.r, x1 = f.x + f.r, y0 = f.y - f.r, y1 = f.y + f.r;
  if (f.shape === 'line') {
    const ar = (f.a || 0) * RAD, ex = f.x + Math.cos(ar) * f.r, ey = f.y + Math.sin(ar) * f.r, hw = (f.w || 1) / 2;
    x0 = Math.min(f.x, ex) - hw; x1 = Math.max(f.x, ex) + hw; y0 = Math.min(f.y, ey) - hw; y1 = Math.max(f.y, ey) + hw;
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
    const d = inside(f, x + 0.5, y + 0.5);
    if (d >= 0) { tx.push(x); ty.push(y); dd.push(d); }
  }
  return { n: tx.length, tx: Int32Array.from(tx), ty: Int32Array.from(ty), d: Float64Array.from(dd) };
}
function cellsOf(f) {
  if (f.follow) return computeCells(f);
  const key = `${f.shape}|${f.r}|${f.r2}|${f.a}|${f.w}|${f.x}|${f.y}`;
  let c = cellCache.get(key);
  if (!c) {
    if (cellCache.size >= CELL_CACHE_MAX) cellCache.clear();
    c = computeCells(f);
    cellCache.set(key, c);
  }
  return c;
}

// Visible cells of the current frame in reusable scratch arrays (no per-frame allocation):
// tile coordinates, screen centre, depth, and two per-cell batch keys filled by the caller.
const V = { n: 0, cap: 0, tx: null, ty: null, sx: null, sy: null, d: null, b: null, k: null, a: null };
function growV(n) {
  if (n <= V.cap) return;
  V.cap = Math.max(n, V.cap * 2, 64);
  V.tx = new Int32Array(V.cap); V.ty = new Int32Array(V.cap);
  V.sx = new Float64Array(V.cap); V.sy = new Float64Array(V.cap); V.d = new Float64Array(V.cap);
  V.b = new Uint8Array(V.cap); V.k = new Uint8Array(V.cap); V.a = new Float64Array(V.cap);
}
// Culls tiles whose diamond lies fully outside the canvas (one tile of margin also covers
// flame tongues, stroke widths and screen shake). Screen projection is linear, so the origin
// is projected once and every centre derived from it.
function visible(ctx, cam, f) {
  const c = cellsOf(f);
  growV(c.n);
  const z = cam.zoom, o = cam.toScreen(0, 0), m = TW * z;
  const W = (cam.w || ctx.canvas.width) + m, H = (cam.h || ctx.canvas.height) + m;
  const kx = (TW / 2) * z, ky = (TH / 2) * z;
  let n = 0;
  for (let i = 0; i < c.n; i++) {
    const tx = c.tx[i], ty = c.ty[i];
    const sx = o.x + (tx - ty) * kx, sy = o.y + (tx + ty + 1) * ky;
    if (sx < -m || sx > W || sy < -m || sy > H) continue;
    V.tx[n] = tx; V.ty[n] = ty; V.sx[n] = sx; V.sy[n] = sy; V.d[n] = c.d[i];
    n++;
  }
  V.n = n;
  return n;
}

// Adds the diamond of every visible cell whose key equals `k` (any key when k < 0) to the
// current path; `inset` shrinks the tile.
function addDiamonds(ctx, cam, inset, keys, k, from = 0, to = V.n) { // ctx may also be a Path2D
  const h = 0.5 - inset, hx = h * TW * cam.zoom, hy = h * TH * cam.zoom;
  for (let i = from; i < to; i++) {
    if (k >= 0 && keys[i] !== k) continue;
    const x = V.sx[i], y = V.sy[i];
    ctx.moveTo(x, y - hy); ctx.lineTo(x + hx, y); ctx.lineTo(x, y + hy); ctx.lineTo(x - hx, y); ctx.closePath();
  }
}

// Cells per path in warn grids: the software rasteriser strokes many small paths faster than
// one huge one (fills do not care).
const GRID_CHUNK = 8;

// Alpha levels per batch: pulsing fills are quantised so one path serves all cells of a level.
const NB = 16;
const bucket = (a) => (a <= 0 ? 0 : Math.min(NB, Math.round(a * NB)));
// Fills the cells of each alpha level (keys 1..NB in `keys`, 0 = invisible) with one path each.
function fillLevels(ctx, cam, inset, keys, color) {
  ctx.fillStyle = color;
  for (let k = 1; k <= NB; k++) {
    let any = false;
    for (let i = 0; i < V.n; i++) if (keys[i] === k) { any = true; break; }
    if (!any) continue;
    ctx.globalAlpha = k / NB;
    ctx.beginPath(); addDiamonds(ctx, cam, inset, keys, k); ctx.fill();
  }
}

// Outline of the telegraph at scale k of its radius, sampled in world space so cones and
// lines project correctly; `jag` adds the sawtooth edge of hostile zones.
function outline(ctx, cam, f, k = 1, jag = false) {
  const pt = (wx, wy, i = 0) => { const s = cam.toScreen(wx, wy); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); };
  const r = f.r * k;
  ctx.beginPath();
  if (f.shape === 'line') {
    const ar = (f.a || 0) * RAD, ux = Math.cos(ar), uy = Math.sin(ar), hw = (f.w || 1) / 2;
    // Long edges get the sawtooth across the width, the ends stay straight.
    const n = 12, nx = -uy, ny = ux;
    const edge = (x0, y0, x1, y1, side, start) => { for (let i = 0; i <= n; i++) { const t = i / n, j = jag && i % 2 ? 0.12 * hw * side : 0; pt(x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j, start + i); } };
    const ax = f.x + nx * hw, ay = f.y + ny * hw, bx = f.x + ux * r + nx * hw, by = f.y + uy * r + ny * hw;
    const cx = f.x + ux * r - nx * hw, cy = f.y + uy * r - ny * hw, dx = f.x - nx * hw, dy = f.y - ny * hw;
    edge(ax, ay, bx, by, 1, 0); pt(cx, cy, 1); edge(cx, cy, dx, dy, -1, 1); pt(ax, ay, 1);
  } else if (f.shape === 'cone') {
    const a0 = ((f.a || 0) - (f.w || 60) / 2) * RAD, a1 = ((f.a || 0) + (f.w || 60) / 2) * RAD, n = 24;
    pt(f.x, f.y, 0);
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n), rr = r * (jag && i % 2 ? 1.05 : jag ? 0.96 : 1);
      pt(f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr, 1);
    }
  } else {
    const n = 48;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, rr = r * (jag && i % 2 ? 1.05 : jag ? 0.96 : 1);
      pt(f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr, i);
    }
  }
  ctx.closePath();
}

function stroke(ctx, color, width, zoom) {
  const z = Math.max(0.7, zoom);
  ctx.lineJoin = LOOK.join;
  if (LOOK.outline) { ctx.strokeStyle = '#1a0c06'; ctx.lineWidth = (width + LOOK.outline) * z; ctx.stroke(); }
  ctx.strokeStyle = color;
  ctx.lineWidth = width * z;
  ctx.stroke();
}

// Tile grid of a field as straight runs along the cell edges: every edge lies on a world
// x or y line, so the cells' shared edges merge into a few dozen segments (computed once per
// field, cached with its cells) and the whole grid is one path with no clipping.
function gridRuns(c) {
  if (c.runs) return c.runs;
  // edge x = k spans ty..ty+1 of each cell with tx == k or tx == k - 1 (and likewise for y).
  const build = (ks, vs) => {
    const by = new Map();
    for (let i = 0; i < c.n; i++) {
      const k = ks[i], v = vs[i];
      for (const e of [k, k + 1]) { let l = by.get(e); if (!l) by.set(e, (l = [])); l.push(v); }
    }
    const out = [];
    for (const [e, l] of by) {
      l.sort((p, q) => p - q);
      let s0 = l[0], prev = l[0];
      for (let i = 1; i <= l.length; i++) {
        const v = l[i];
        if (v === prev || v === prev + 1) { prev = v; continue; }
        out.push(e, s0, prev + 1);
        s0 = v; prev = v;
      }
    }
    return Float64Array.from(out);
  };
  c.runs = { x: build(c.tx, c.ty), y: build(c.ty, c.tx) };
  return c.runs;
}
function gridLines(ctx, cam, f) {
  const c = cellsOf(f);
  if (!c.n) return false;
  const { x, y } = gridRuns(c);
  ctx.beginPath();
  for (let i = 0; i < x.length; i += 3) { const a = cam.toScreen(x[i], x[i + 1]), b = cam.toScreen(x[i], x[i + 2]); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  for (let i = 0; i < y.length; i += 3) { const a = cam.toScreen(y[i + 1], y[i]), b = cam.toScreen(y[i + 2], y[i]); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  return true;
}

// Many fields at once: the grids are dropped and the areas keep outline, tint and animation,
// so the frame rate holds when a boss fight stacks warnings.
const GRID_MAX = 2;
let frameTime = -1, frameFields = 0;
function simpleMode(time) {
  if (time !== frameTime) { frameTime = time; frameFields = 0; }
  return ++frameFields > GRID_MAX;
}

// Hostile grid: pulsing tile outlines, filled from the centre outwards as the hit charges.
function drawWarn(ctx, cam, f, time, p, pal) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 11);
  const charge = f.charge === false ? 1 : p;
  // Base tint: the whole area in one path.
  outline(ctx, cam, f, 1, false);
  if (f.shape === 'ring' && f.r2) { outline(ctx, cam, { ...f, shape: 'circle' }, f.r2 / f.r, false); }
  ctx.globalAlpha = 0.95; ctx.fillStyle = pal.fill;
  if (f.shape === 'ring' && f.r2) {
    // Two outline() calls each begin a path: rebuild both rings in one for an even-odd fill.
    ctx.beginPath();
    const n = 48;
    for (const rr of [f.r, f.r2]) for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, sp = cam.toScreen(f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr); if (i) ctx.lineTo(sp.x, sp.y); else { ctx.closePath(); ctx.moveTo(sp.x, sp.y); } }
    ctx.closePath();
    ctx.fill('evenodd');
  } else ctx.fill();
  // Charged area: cell by cell, or in simple mode the outline scaled to the charge (one path).
  if (charge > 0 && f.simple) {
    ctx.fillStyle = pal.c; ctx.globalAlpha = 0.35 + 0.15 * pulse;
    if (f.shape === 'ring' || f.shape === 'line') { outline(ctx, cam, f, 1, false); ctx.globalAlpha *= charge; }
    else outline(ctx, cam, f, charge, false);
    ctx.fill();
  } else if (charge > 0 && visible(ctx, cam, f)) {
    for (let i = 0; i < V.n; i++) V.b[i] = V.d[i] <= charge ? 1 : 0;
    ctx.beginPath(); addDiamonds(ctx, cam, 0.08, V.b, 1);
    ctx.fillStyle = pal.c; ctx.globalAlpha = 0.35 + 0.15 * pulse; ctx.fill();
  }
  if (!f.simple && gridLines(ctx, cam, f)) {
    // One solid pass: dashes would raster every grid run as dozens of segments, and the ink
    // halo stays on the outer edge.
    ctx.globalAlpha = 0.6 + 0.4 * pulse;
    ctx.strokeStyle = pal.c; ctx.lineWidth = LOOK.width * Math.max(0.7, cam.zoom); ctx.lineJoin = LOOK.join; ctx.stroke();
  }
  ctx.setLineDash([]);
  // Outer edge, jagged so the zone reads as hostile even without colour.
  outline(ctx, cam, f, 1, true);
  ctx.globalAlpha = 0.7 + 0.3 * pulse;
  stroke(ctx, pal.c, LOOK.width + 1.5, cam.zoom);
  if (f.shape === 'ring' && f.r2) { outline(ctx, cam, { ...f, shape: 'circle' }, f.r2 / f.r, true); stroke(ctx, pal.c, LOOK.width, cam.zoom); }
}

// Per-blob random numbers only depend on the seed and the blob count: computed once per field.
const blobCache = new Map();
function blobNoise(seed, blobs) {
  const key = `${seed}|${blobs}`;
  let b = blobCache.get(key);
  if (!b) {
    if (blobCache.size >= CELL_CACHE_MAX) blobCache.clear();
    b = new Float64Array(blobs * 3);
    for (let i = 0; i < blobs; i++) { b[i * 3] = hash(i, 1, seed); b[i * 3 + 1] = hash(i, 2, seed); b[i * 3 + 2] = hash(i, 3, seed); }
    blobCache.set(key, b);
  }
  return b;
}

// Poison: a green gas field with drifting blobs and bright specks.
function drawPoison(ctx, cam, f, time, p, pal) {
  const fade = Math.min(1, p * 6, (1 - p) * 4);
  if (f.simple) {
    // Simple mode: the whole area breathes as one path.
    outline(ctx, cam, f, 1, false);
    ctx.globalAlpha = fade * (0.7 + 0.15 * Math.sin(time * 3)); ctx.fillStyle = pal.fill; ctx.fill();
  } else if (visible(ctx, cam, f)) {
    // Cells pulse individually; they are grouped into alpha levels, one path each.
    for (let i = 0; i < V.n; i++) {
      const w = 0.55 + 0.45 * Math.sin(time * 3 + hash(V.tx[i], V.ty[i], f.seed) * 9);
      V.b[i] = bucket(fade * (0.6 + 0.4 * w) * (1 - V.d[i] * 0.3));
    }
    fillLevels(ctx, cam, 0.04, V.b, pal.fill);
  }
  if (!f.simple && gridLines(ctx, cam, f)) {
    ctx.globalAlpha = fade * 0.5; ctx.strokeStyle = '#1a3a0a'; ctx.lineWidth = Math.max(0.7, cam.zoom); ctx.stroke();
  }
  const blobs = Math.min(f.simple ? 12 : 28, Math.max(4, Math.round(f.r * f.r * 1.8)));
  const sz = Math.max(1, Math.round(2 * cam.zoom));
  const noise = blobNoise(f.seed, blobs);
  const rxk = (TW / 2) * Math.SQRT2 * cam.zoom, ryk = (TH / 2) * Math.SQRT2 * cam.zoom;
  const W = (cam.w || ctx.canvas.width) + TW * cam.zoom, H = (cam.h || ctx.canvas.height) + TW * cam.zoom, m = TW * cam.zoom;
  // Blobs overlap and cover each other's outlines, so they stay one path each (look unchanged).
  for (let i = 0; i < blobs; i++) {
    const n1 = noise[i * 3], n2 = noise[i * 3 + 1], n3 = noise[i * 3 + 2];
    const a = n1 * Math.PI * 2 + time * 0.4 * (n2 - 0.5), rr = Math.sqrt(n2) * f.r * 0.85;
    const bx = f.x + Math.cos(a) * rr, by = f.y + Math.sin(a) * rr;
    if (inside(f, bx, by) < 0) continue;
    const br = 0.4 + 0.35 * n3 + 0.1 * Math.sin(time * 2.5 + n3 * 7);
    const s = cam.toScreen(bx, by);
    if (s.x < -m || s.x > W || s.y < -m || s.y > H) continue;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, br * rxk, br * ryk, 0, 0, Math.PI * 2);
    ctx.globalAlpha = fade * 0.7; ctx.fillStyle = pal.c; ctx.fill();
    ctx.globalAlpha = fade * 0.95; ctx.strokeStyle = pal.c2; ctx.lineWidth = 1.5 * Math.max(0.7, cam.zoom); ctx.stroke();
    // Bubbles popping above the cloud.
    const b = cam.toScreen(bx, by, 10 + 8 * Math.sin(time * 4 + n1 * 9));
    ctx.fillStyle = pal.c2; ctx.fillRect(Math.round(b.x), Math.round(b.y), sz, sz);
  }
  outline(ctx, cam, f, 1, true);
  ctx.setLineDash([5 * cam.zoom, 4 * cam.zoom]);
  ctx.globalAlpha = fade * 0.9; stroke(ctx, pal.edge || pal.c, LOOK.width, cam.zoom);
  ctx.setLineDash([]);
}

// Fire: tiles flicker orange, flame tongues lick upwards from random cells.
function drawFire(ctx, cam, f, time, p, pal) {
  const fade = Math.min(1, p * 6, (1 - p) * 4);
  if (visible(ctx, cam, f)) {
    const z = cam.zoom;
    let tongues = false;
    for (let i = 0; i < V.n; i++) {
      const n = hash(V.tx[i], V.ty[i], f.seed);
      const fl = 0.5 + 0.5 * Math.sin(time * (9 + n * 6) + n * 20);
      V.b[i] = bucket(fade * (0.6 + 0.4 * fl) * (1 - V.d[i] * 0.25));
      V.a[i] = fade * (0.4 + 0.5 * fl); V.k[i] = fl > 0.6 ? 1 : 0;
      if (n > 0.35) tongues = true;
    }
    fillLevels(ctx, cam, 0.03, V.b, pal.fill);
    if (!f.simple && gridLines(ctx, cam, f)) {
      ctx.globalAlpha = fade * (0.55 + 0.3 * Math.sin(time * 9));
      ctx.strokeStyle = pal.c; ctx.lineWidth = 1.5 * Math.max(0.7, z); ctx.stroke();
    }
    if (tongues) {
      // Flame tongues: small triangles that grow and shrink per cell, outer then inner flame.
      ctx.globalAlpha = fade * 0.95;
      ctx.beginPath();
      for (let i = 0; i < V.n; i++) {
        const n = hash(V.tx[i], V.ty[i], f.seed);
        if (n <= 0.35) continue;
        const fl = 0.5 + 0.5 * Math.sin(time * (9 + n * 6) + n * 20);
        const h = (10 + 14 * n) * z * (0.6 + 0.6 * fl), bx = V.sx[i], by = V.sy[i];
        const wobble = Math.sin(time * 13 + n * 30) * 3 * z;
        ctx.moveTo(bx - 7 * z, by); ctx.lineTo(bx + wobble, by - h); ctx.lineTo(bx + 7 * z, by); ctx.closePath();
      }
      ctx.fillStyle = pal.c; ctx.fill();
      if (LOOK.outline) { ctx.strokeStyle = '#1a0c06'; ctx.lineWidth = 1.2 * z; ctx.stroke(); }
      ctx.beginPath();
      for (let i = 0; i < V.n; i++) {
        const n = hash(V.tx[i], V.ty[i], f.seed);
        if (n <= 0.35) continue;
        const fl = 0.5 + 0.5 * Math.sin(time * (9 + n * 6) + n * 20);
        const h = (10 + 14 * n) * z * (0.6 + 0.6 * fl), bx = V.sx[i], by = V.sy[i];
        const wobble = Math.sin(time * 13 + n * 30) * 3 * z;
        ctx.moveTo(bx - 3 * z, by); ctx.lineTo(bx + wobble * 0.6, by - h * 0.55); ctx.lineTo(bx + 3 * z, by); ctx.closePath();
      }
      ctx.fillStyle = pal.c2; ctx.fill();
    }
  }
  outline(ctx, cam, f, 1, true);
  ctx.globalAlpha = fade * 0.9; stroke(ctx, pal.edge || pal.c, LOOK.width, cam.zoom);
}

// Friendly zone: layered soft rings with a faint fill and rising sparkle pixels.
function drawFriendly(ctx, cam, f, time, p, pal) {
  const fade = f.hold ? Math.min(1, p * 6, (1 - p) * 4) : 1 - p * p;
  const k = (f.grow ? 0.3 + 0.7 * Math.min(1, p * 2) : 1) * (1 + 0.03 * Math.sin(time * 4));
  const z = Math.max(0.7, cam.zoom);
  outline(ctx, cam, f, k);
  ctx.globalAlpha = fade; ctx.fillStyle = pal.fill; ctx.fill();
  ctx.lineJoin = 'round';
  for (const [w, a] of [[10, 0.2], [6, 0.4]]) { ctx.globalAlpha = fade * a; ctx.strokeStyle = pal.glow; ctx.lineWidth = w * z; ctx.stroke(); }
  ctx.globalAlpha = fade;
  if (LOOK.outline) { ctx.strokeStyle = '#1a0c06'; ctx.lineWidth = (2.5 + LOOK.outline) * z; ctx.stroke(); }
  ctx.strokeStyle = pal.c; ctx.lineWidth = 2.5 * z; ctx.stroke();
  if (f.shape === 'ring' && f.r2) {
    outline(ctx, cam, { ...f, shape: 'circle' }, (f.r2 / f.r) * k);
    ctx.strokeStyle = pal.c; ctx.lineWidth = 2 * z; ctx.stroke();
  } else {
    // Inner guide ring so the centre of the buff is readable at a glance.
    outline(ctx, cam, f, k * 0.55);
    ctx.setLineDash([3 * cam.zoom, 4 * cam.zoom]);
    ctx.globalAlpha = fade * 0.5; ctx.strokeStyle = pal.c; ctx.lineWidth = 1.2 * z; ctx.stroke();
    ctx.setLineDash([]);
  }
  const sparks = Math.max(6, Math.round(f.r * 8));
  const sz = Math.max(1, Math.round(2 * cam.zoom));
  ctx.fillStyle = pal.c;
  for (let i = 0; i < sparks; i++) {
    const n1 = hash(i, 4, f.seed), n2 = hash(i, 5, f.seed);
    const life = (time * (0.5 + n2) + n1) % 1;
    const a = n1 * Math.PI * 2, rr = f.r * k * (0.2 + 0.75 * n2);
    const wx = f.x + Math.cos(a) * rr, wy = f.y + Math.sin(a) * rr;
    if (inside({ ...f, r: f.r * k }, wx, wy) < 0) continue;
    const s = cam.toScreen(wx, wy, life * 28);
    ctx.globalAlpha = fade * (1 - life);
    ctx.fillRect(Math.round(s.x), Math.round(s.y), sz, sz);
  }
}

// Painted floor rings from the sheets (`fx_tele_<kind>_0..N-1`, flat iso ellipses): drawn
// under the procedural overlay of round zones when a style ships them, so the grid and the
// glow sit on a textured disc. Rings, cones and lines stay procedural, their shape is the point.
const TEX_KIND = { warn: 'danger', poison: 'poison', fire: 'fire', heal: 'heal', buff: 'buff', shield: 'buff' };
const texCount = new Map();
onAssets(() => texCount.clear());
function texFrames(kind) {
  let n = texCount.get(kind);
  if (n === undefined) { n = 0; while (asset(`fx_tele_${kind}_${n}`)) n++; texCount.set(kind, n); }
  return n;
}
function drawTexture(ctx, cam, f, time, p) {
  if (f.shape && f.shape !== 'circle') return;
  const kind = TEX_KIND[f.type] || 'danger', n = texFrames(kind);
  if (!n) return;
  const img = asset(`fx_tele_${kind}_${Math.floor(time * 8) % n}`);
  const s = cam.toScreen(f.x, f.y);
  const k = f.grow ? 0.3 + 0.7 * Math.min(1, p * 2) : 1;
  const rx = f.r * k * (TW / 2) * Math.SQRT2 * cam.zoom, ry = f.r * k * (TH / 2) * Math.SQRT2 * cam.zoom;
  // The disc sits at the bottom of the frame; flames, clouds and sparks rise above it, so the
  // frame keeps its aspect and is anchored a disc's half-height above the zone's far edge.
  const w = rx * 2, h = w * img.height / img.width;
  // Past a threefold upscale the painted disc turns into blocks; the procedural overlay alone
  // reads better on the big fields.
  if (w > (img.width / (img.ss || 1)) * 3 * cam.zoom) return;
  ctx.globalAlpha = (f.hold || f.type === 'warn' ? Math.min(1, p * 6, (1 - p) * 4 + 0.3) : 1 - p * p) * 0.85;
  blit(ctx, img, s.x - rx, s.y + ry - h, w, h);
  ctx.globalAlpha = 1;
}

// Draws one telegraph `f` (see the header).
export function drawTelegraph(ctx, cam, f, time) {
  const p = Math.max(0, Math.min(1, f.t / f.d));
  const base = TELEGRAPH[f.type] || TELEGRAPH.warn;
  const pal = f.color ? { ...base, c: f.color, fill: f.fill || base.fill } : f.edge ? { ...base, edge: f.edge } : base;
  f.simple = simpleMode(time);
  ctx.save();
  drawTexture(ctx, cam, f, time, p);
  if (f.type === 'warn') drawWarn(ctx, cam, f, time, p, pal);
  else if (f.type === 'poison') drawPoison(ctx, cam, f, time, p, pal);
  else if (f.type === 'fire') drawFire(ctx, cam, f, time, p, pal);
  else drawFriendly(ctx, cam, f, time, p, pal);
  ctx.restore();
}
