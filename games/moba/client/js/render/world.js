// Terrain classification, cached ground chunks and deterministic decoration layout.
import {
  ZONES, WORLD, SIZE, BASES, SHOPS, MARKETS, LANE_PATHS, CAMPS, OBJECTIVES, RUNE_SPOTS, TOWERS, BARRACKS,
  riverCenter, RIVER_HALF, inJungle, inZone,
} from '../../shared/map.js';
import { hash, makeCanvas, shade, toCanvas } from './draw.js';
import { TW, TH, isoX, isoY } from './iso.js';
import { paintGround, paintFlatTile, paintDetail, paintPondEdge, buildLight, grainPattern, cobblePattern, MAT_INDEX, MAT, fbm, noise } from './terrain.js';
import { STYLE } from './style.js';
import { asset, onAssets } from './assets.js';

// 8-tile chunks bake in a few ms each; several fit in a frame's time budget and a ring of
// chunks around the view is baked ahead of time while the camera is still.
const CHUNK = 8;
// Pixel margin around a chunk canvas: neighbours overdraw each other to hide seams.
const M = 8;

function segDist(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}

// Lane polylines from one Burg to the other.
const LANE_LINES = LANE_PATHS.map((p) => [BASES[0], ...p, BASES[1]]);
export function laneDist(x, y) {
  let best = Infinity;
  for (const pts of LANE_LINES) {
    for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segDist(x, y, pts[i], pts[i + 1]));
  }
  return best;
}

const baseDist = (x, y) => Math.min(...BASES.map((b) => Math.hypot(b.x - x, b.y - y)));

// The neutral camps keep their site clear of ponds, woods and rocks.
const nearCamp = (x, y, m) => CAMPS.some((c) => Math.hypot(c.x - x, c.y - y) < c.r + m);
const OBJ = Object.values(OBJECTIVES);
const nearSpot = (x, y) => nearCamp(x, y, 1.5)
  || OBJ.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 2)
  || MARKETS.some((m) => Math.hypot(m.x - x, m.y - y) < 4.5)
  || SHOPS.some((m) => Math.hypot(m.x - x, m.y - y) < 5)
  || RUNE_SPOTS.some((m) => Math.hypot(m.x - x, m.y - y) < 2.5)
  || TOWERS.some((ts) => ts.some((t) => Math.hypot(t.x - x, t.y - y) < 3.2))
  || BARRACKS.some((bs) => bs.some((b) => Math.hypot(b.x - x, b.y - y) < 4.5));

// The Great Puddle: a river along the diagonal, painted like a long pond. Its bank wanders a
// little; the sim treats it as plain walkable ground.
const riverHalf = (x) => RIVER_HALF * Math.SQRT2 * (0.9 + noise(x * 0.11, 7.3) * 0.25);
const RIVER = {
  river: true,
  depth: (wx, wy) => (riverHalf(wx) - Math.abs(wy - riverCenter(wx))) / Math.SQRT2,
  // Reeds along both banks.
  edge(ctx, toPx, x0 = this.cx0, x1 = this.cx1) {
    for (let x = Math.floor(x0); x < x1; x += 0.6) {
      for (const side of [-1, 1]) {
        const k = hash(Math.round(x * 10), side, 511);
        if (k > 0.35) continue;
        const y = riverCenter(x) + side * (riverHalf(x) + 0.35 + k * 0.6);
        const [px, py] = toPx(x, y);
        ctx.strokeStyle = '#4f7a2a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let j = -2; j <= 2; j++) {
          ctx.moveTo(px + j * 1.5, py);
          ctx.quadraticCurveTo(px + j * 1.8, py - 8, px + j * 2.6, py - 13 - hash(j, Math.round(x * 10), 503) * 6);
        }
        ctx.stroke();
      }
    }
  },
};
const PUDDLES = [];
for (let i = 0; i < 80 && PUDDLES.length < 10; i++) {
  const x = 8 + hash(i, 1, 7) * 144, y = 8 + hash(i, 2, 7) * 144;
  const r = 1.4 + hash(i, 3, 7) * 1.8;
  if (laneDist(x, y) < r + 4 || baseDist(x, y) < 22 || RIVER.depth(x, y) > -r - 4) continue;
  if (PUDDLES.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 8)) continue;
  if (nearSpot(x, y) || nearCamp(x, y, r + 3)) continue;
  PUDDLES.push({ x, y, r });
}
export const PONDS = PUDDLES;

// Ponds near a chunk, the river included when it passes close by.
function pondsNear(x0, y0) {
  const out = PUDDLES.filter((p) => p.x + p.r + 1 > x0 - 1 && p.x - p.r - 1 < x0 + CHUNK + 1 && p.y + p.r + 1 > y0 - 1 && p.y - p.r - 1 < y0 + CHUNK + 1);
  if (RIVER.depth(x0 + CHUNK / 2, y0 + CHUNK / 2) > -CHUNK - 3) out.push({ ...RIVER, edge: (ctx, toPx) => RIVER.edge(ctx, toPx, x0 - 1, x0 + CHUNK + 1), cx0: x0 - 2, cx1: x0 + CHUNK + 2 });
  return out;
}
const inPond = (x, y, m) => PUDDLES.some((p) => Math.hypot(x - p.x, y - p.y) < p.r * 1.15 + m) || RIVER.depth(x, y) > -m - 0.3;

// Per-tile material and lane-closeness grids, built once for chunk painting.
let GRID = null, LANE = null;
function grids() {
  if (GRID) return;
  GRID = new Uint8Array(WORLD.w * WORLD.h);
  LANE = new Float32Array(WORLD.w * WORLD.h);
  buildLight(Math.max(WORLD.w, WORLD.h));
  for (let y = 0; y < WORLD.h; y++) {
    for (let x = 0; x < WORLD.w; x++) {
      GRID[y * WORLD.w + x] = MAT_INDEX[terrainAt(x, y)];
      LANE[y * WORLD.w + x] = Math.max(0, 1 - laneDist(x + 0.5, y + 0.5) / 2.6);
    }
  }
}

// Repeating ground tiles of the texture style, one pattern per material.
const texPats = new Map();
function texPattern(ctx, mat) {
  let p = texPats.get(mat);
  if (!p) {
    // Assets arrive one by one: never cache the grass stand-in for a tile still loading.
    const own = asset(`tex_${MAT[mat]}`);
    p = ctx.createPattern(toCanvas(own || asset('tex_grass')), 'repeat');
    if (own) texPats.set(mat, p);
  }
  return p;
}

// A chunk's diamond, a few pixels over (neighbours paint the same there).
function chunkPath(ctx, x0, y0, ox, oy) {
  const corner = (x, y) => [isoX(x, y) - ox, isoY(x, y) - oy];
  const c = [corner(x0, y0), corner(x0 + CHUNK, y0), corner(x0 + CHUNK, y0 + CHUNK), corner(x0, y0 + CHUNK)];
  ctx.beginPath();
  ctx.moveTo(c[0][0], c[0][1] - 5);
  ctx.lineTo(c[1][0] + 10, c[1][1]);
  ctx.lineTo(c[2][0], c[2][1] + 5);
  ctx.lineTo(c[3][0] - 10, c[3][1]);
  ctx.closePath();
}

// Pixel tiles per material, anchored to the world so neighbouring chunks line up, then the
// ponds in water. Works under a scale transform too (the 1/4 stand-ins).
function paintTexTiles(ctx, x0, y0, ox, oy, w, h, ponds, clip = true) {
  const fillTex = (mat) => {
    ctx.translate(-ox, -oy);
    ctx.fillStyle = texPattern(ctx, mat);
    ctx.fillRect(ox, oy, w, h);
  };
  // Everything stays inside this chunk's diamond (a few pixels over, like the soft painter:
  // neighbours draw the same world-anchored pattern there), so a chunk drawn later never
  // covers its neighbour's tiles with the rectangle of its canvas.
  ctx.save();
  if (clip) { chunkPath(ctx, x0, y0, ox, oy); ctx.clip(); }
  // Grass under everything: the anti-aliased edges of the clips would otherwise let the page
  // background show through as thin lines along the tile seams.
  ctx.save();
  fillTex(0);
  ctx.restore();
  for (let m = 1; m < MAT.length; m++) {
    if (m === 8 || m === 9) continue;
    ctx.save();
    ctx.beginPath();
    // One ring of neighbouring tiles too: the overlap past the diamond then carries the
    // neighbour's material, not this chunk's grass.
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) {
      for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
        if (gridAt(x, y) !== m) continue;
        raggedTile(ctx, x, y, ox, oy);
      }
    }
    ctx.clip();
    fillTex(m);
    ctx.restore();
  }
  for (const p of ponds) {
    if (p.x + p.r + 1 < x0 - 1 || p.x - p.r - 1 > x0 + CHUNK + 1 || p.y + p.r + 1 < y0 - 1 || p.y - p.r - 1 > y0 + CHUNK + 1) continue;
    ctx.save();
    pondPath(ctx, p, (wx, wy) => [isoX(wx, wy) - ox, isoY(wx, wy) - oy]);
    ctx.clip();
    fillTex(9);
    ctx.restore();
  }
  ctx.restore();
}

// A tile diamond whose edges wander a few pixels in 6 px steps, so material borders read as
// hand-drawn pixel fringes instead of straight lines. The wander is a function of the world
// point, so the two tiles sharing an edge (and neighbouring chunks) wander identically and the
// union of same-material tiles stays seamless.
const EDGE_STEPS = 6;
function raggedEdge(ctx, ax, ay, bx, by, ox, oy, first) {
  // Canonical direction so both sides sample the same points.
  const flip = ay > by || (ay === by && ax > bx);
  const [px, py, qx, qy] = flip ? [bx, by, ax, ay] : [ax, ay, bx, by];
  const dx = qx - px, dy = qy - py, len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;
  const pts = [];
  for (let i = 0; i <= EDGE_STEPS; i++) {
    const t = i / EDGE_STEPS;
    let x = px + dx * t, y = py + dy * t;
    if (i > 0 && i < EDGE_STEPS) {
      const d = Math.round((hash(Math.round(x * 2), Math.round(y * 2), 77) - 0.5) * 7);
      x += nx * d; y += ny * d;
    }
    pts.push([x - ox, y - oy]);
  }
  if (flip) pts.reverse();
  for (let i = first ? 0 : 1; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[0][0], pts[0][1]); else ctx.lineTo(pts[i][0], pts[i][1]);
  }
}
function raggedTile(ctx, x, y, ox, oy) {
  const sx = isoX(x, y), sy = isoY(x, y);
  const c = [[sx, sy], [sx + TW / 2, sy + TH / 2], [sx, sy + TH], [sx - TW / 2, sy + TH / 2]];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    raggedEdge(ctx, a[0], a[1], b[0], b[1], ox, oy, i === 0);
  }
  ctx.closePath();
}

// Outline of a pond as the soft painter shapes it (its radius wanders with the noise); the
// river is traced along both banks over the given x range.
// k shrinks the outline towards the middle (k < 1: the deeper water). With banks set, the
// river gets only its two banks as open lines: closing the outline would run a stroke straight
// across the water at both ends of the chunk's stretch (the dark streaks over the river).
function pondPath(ctx, p, toPx, k = 1, banks = false) {
  ctx.beginPath();
  if (p.river) {
    const a = p.cx0, b = p.cx1;
    for (let x = a; x <= b; x += 0.5) { const [px, py] = toPx(x, riverCenter(x) - riverHalf(x) * k); if (x === a) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    for (let x = b; x >= a; x -= 0.5) { const [px, py] = toPx(x, riverCenter(x) + riverHalf(x) * k); if (banks && x === b) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    if (!banks) ctx.closePath();
    return;
  }
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const rr = k * p.r * (0.85 + noise(Math.atan2(dy, dx) * 1.6 + p.x, p.y) * 0.3);
    const [x, y] = toPx(p.x + dx * rr, p.y + dy * rr);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

// Bank and water depth of a pond or the river, over the pixel tiles: a sandy bank with a wet
// rim outside, then light shallows, a foam line at the waterline and darker steps towards the
// middle, so the water reads as deep instead of as a flat blue cut-out.
function paintShore(ctx, p, toPx, w, h) {
  const bank = (width, style) => {
    pondPath(ctx, p, toPx, 1, true);
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.stroke();
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Outside the water only.
  ctx.save();
  pondPath(ctx, p, toPx);
  ctx.rect(0, 0, w, h);
  ctx.clip('evenodd');
  bank(30, 'rgba(184,156,96,.5)');
  bank(12, 'rgba(112,86,48,.65)');
  ctx.restore();
  ctx.save();
  pondPath(ctx, p, toPx);
  ctx.clip();
  for (const [k, a] of [[0.8, 0.08], [0.64, 0.08], [0.48, 0.08], [0.32, 0.08], [0.16, 0.06]]) {
    pondPath(ctx, p, toPx, k);
    ctx.fillStyle = `rgba(6,28,92,${a})`;
    ctx.fill();
  }
  bank(30, 'rgba(120,226,232,.22)');
  bank(14, 'rgba(176,242,240,.32)');
  bank(4, 'rgba(255,255,255,.7)');
  ctx.restore();
}

// Flat colours per material index (terrain.js MAT order) for the stand-in chunks.
const ROUGH = ['#5f7d38', '#548a3a', '#8c7050', '#6a4e30', '#c8a850', '#8a8374', '#cdb27e', '#3e3a44', '#3d6f8a', '#24506a'];
const gridAt = (x, y) => (x < 0 || y < 0 || x >= WORLD.w || y >= WORLD.h ? 9 : GRID[y * WORLD.w + x]);
const laneAt = (wx, wy) => {
  const x = Math.floor(wx - 0.5), y = Math.floor(wy - 0.5);
  if (x < 0 || y < 0 || x >= WORLD.w - 1 || y >= WORLD.h - 1) return 0;
  const fx = wx - 0.5 - x, fy = wy - 0.5 - y, i = y * WORLD.w + x;
  const a = LANE[i], b = LANE[i + 1], c = LANE[i + WORLD.w], d = LANE[i + WORLD.w + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
};

// Beyond the playable land lies darkness, as in Raid: a strip of woodland just past each
// zone's edge (scenery only, nobody walks there), then nothing. Water tiles (9) are that void.
export const VOID_BG = '#1b1410';
const RIM = 3;
// Signed distance to the nearest zone edge: negative inside a zone, positive outside.
function edgeDist(x, y) {
  let best = Infinity;
  for (const z of Object.values(ZONES)) {
    let d;
    if (z.kind === 'circle') d = Math.hypot(x - z.x, y - z.y) - z.r;
    else {
      const ox = Math.max(z.x0 - x, 0, x - z.x1), oy = Math.max(z.y0 - y, 0, y - z.y1);
      d = ox || oy ? Math.hypot(ox, oy) : -Math.min(x - z.x0, z.x1 - x, y - z.y0, z.y1 - y);
    }
    if (d < best) best = d;
  }
  return best;
}

export function terrainAt(x, y) {
  const tx = x + 0.5, ty = y + 0.5;
  if (!inZone('main', tx, ty)) return edgeDist(tx, ty) < RIM ? 'grass' : 'water';
  // Burg courtyards are paved, fraying at the edge.
  const bd = baseDist(tx, ty);
  if (bd < 12) return 'cobble';
  if (bd < 17 && hash(x, y, 3) > (bd - 12) / 5) return 'cobble';
  if (SHOPS.some((s) => Math.hypot(tx - s.x, ty - s.y) < 4)) return 'cobble';
  if (RIVER.depth(tx, ty) > -0.2) return 'puddle';
  for (const p of PUDDLES) if (Math.hypot(tx - p.x, ty - p.y) < p.r) return 'puddle';
  const ld = laneDist(tx, ty);
  if (ld < 2.2 || (ld < 3 && hash(x, y, 5) > 0.5)) return 'dirt';
  for (const bs of BARRACKS) for (const b of bs) if (Math.hypot(tx - b.x, ty - b.y) < 4) return 'dirt';
  for (const ts of TOWERS) for (const t of ts) if (Math.hypot(tx - t.x, ty - t.y) < 2) return 'dirt';
  if (MARKETS.some((m) => Math.hypot(tx - m.x, ty - m.y) < 3.2)) return 'sand';
  if (OBJ.some((o) => Math.hypot(tx - o.x, ty - o.y) < o.r)) return 'mud';
  if (CAMPS.some((c) => Math.hypot(tx - c.x, ty - c.y) < 2.6)) return hash(x, y, 8) > 0.3 ? 'dirt' : 'mud';
  if (inJungle(tx, ty)) return 'lush';
  return 'grass';
}

const COLORS = {
  grass: ['#5f8f3a', '#6a9a40', '#58863a', '#649440'],
  lush: ['#4f9a3c', '#58a442', '#4a9038', '#5aa846'],
  dirt: ['#8c6a42', '#967248', '#82623c', '#8f6c44'],
  mud: ['#6e5132', '#76583a', '#68492c', '#7a5c3a'],
  hay: ['#c8a850', '#d0b058', '#bfa048', '#c8aa54'],
  cobble: ['#8e8778', '#968f80', '#878070', '#9a9384'],
  sand: ['#cdb27e', '#d4b986', '#c6aa76', '#d0b480'],
  darkstone: ['#3e3a44', '#444049', '#39353f', '#47434d'],
  puddle: ['#3d6f8a', '#41758f', '#3a6a84', '#447a94'],
  water: ['#24506a', '#26546e', '#225066', '#285670'],
};

export const MINI_COLORS = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, v[0]]));

// Void tiles are cut out of the chunk along the same ragged outline the materials use, so the
// land ends in a hand-drawn edge and the dark background shows beyond. Every tile the chunk's
// canvas rectangle touches counts: its overlap, shore strokes and reeds must not show there.
function cutVoid(ctx, x0, y0, ox, oy) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  for (let y = y0 - CHUNK; y <= y0 + 2 * CHUNK; y++) {
    for (let x = x0 - CHUNK; x <= x0 + 2 * CHUNK; x++) if (gridAt(x, y) === 9) raggedTile(ctx, x, y, ox, oy);
  }
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
}

export class Ground {
  constructor() {
    this.chunks = new Map();
    this.order = [];
    this.max = 240;
    this.roughs = new Map();
    // Chunks shrunk to the device pixel size of a zoomed-out view (see draw), keyed like chunks;
    // scaled.s is the device scale they were made for.
    this.scaled = new Map();
    this.scaled.s = 1;
    this.deadline = 0;
    // Ground tiles arrive with the sprite assets: chunks baked before that are repainted.
    onAssets(() => { texPats.clear(); this.chunks.clear(); this.roughs.clear(); this.scaled.clear(); this.order.length = 0; });
  }

  // Quick stand-in while the chunk is not baked yet: the same ground painted at 1/4 size
  // without detail, so it only looks slightly blurred until the real chunk replaces it.
  rough(cx, cy) {
    const key = cx * 100 + cy;
    let c = this.roughs.get(key);
    if (c) return c;
    grids();
    const R = 4;
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const ox = isoX(x0, y0 + CHUNK) - M, oy = isoY(x0, y0) - M;
    const w = CHUNK * TW + M * 2, h = CHUNK * TH + M * 2 + 16;
    const canvas = makeCanvas(Math.ceil(w / R), Math.ceil(h / R));
    const ctx = canvas.getContext('2d');
    ctx.scale(1 / R, 1 / R);
    if (STYLE.ground === 'tex' && asset('tex_grass')) {
      paintTexTiles(ctx, x0, y0, ox, oy, w, h, pondsNear(x0, y0));
    } else if (STYLE.ground !== 'soft') {
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const sx = isoX(x, y) - ox, sy = isoY(x, y) - oy;
          ctx.fillStyle = ROUGH[gridAt(x, y)];
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4); ctx.lineTo(sx + TW / 2 + 4, sy + TH / 2); ctx.lineTo(sx, sy + TH + 4); ctx.lineTo(sx - TW / 2 - 4, sy + TH / 2);
          ctx.fill();
        }
      }
    } else {
      const ponds = pondsNear(x0, y0);
      paintGround(ctx, ox, oy, w, h, gridAt, laneAt, ponds, x0, y0, CHUNK, 16);
    }
    cutVoid(ctx, x0, y0, ox, oy);
    c = { canvas, ox, oy, w, h };
    this.roughs.set(key, c);
    return c;
  }

  chunk(cx, cy) {
    const key = cx * 100 + cy;
    let c = this.chunks.get(key);
    if (c) return c;
    // Bake within this frame's time budget, stand in for the rest.
    if (performance.now() > this.deadline) return this.rough(cx, cy);
    return this.bake(cx, cy, key);
  }

  bake(cx, cy, key) {
    let c;
    this.roughs.delete(key);
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    const ox = isoX(x0, y0 + CHUNK) - M;
    const oy = isoY(x0, y0) - M;
    const w = CHUNK * TW + M * 2, h = CHUNK * TH + M * 2 + 16;
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    grids();
    const ponds = pondsNear(x0, y0);
    const tilePath = (fn) => {
      ctx.beginPath();
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          if (!fn(gridAt(x, y))) continue;
          const sx = isoX(x, y) - ox, sy = isoY(x, y) - oy;
          ctx.moveTo(sx, sy - 1); ctx.lineTo(sx + TW / 2 + 1, sy + TH / 2); ctx.lineTo(sx, sy + TH + 1); ctx.lineTo(sx - TW / 2 - 1, sy + TH / 2);
        }
      }
    };
    const toPx = (wx, wy) => [isoX(wx, wy) - ox, isoY(wx, wy) - oy];
    if (STYLE.ground === 'flat') {
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) paintFlatTile(ctx, x, y, gridAt(x, y), isoX(x, y) - ox, isoY(x, y) - oy);
      }
    } else if (STYLE.ground === 'tex' && asset('tex_grass')) {
      // Painted past the diamond and cut to it once at the end (see below).
      paintTexTiles(ctx, x0, y0, ox, oy, w, h, ponds, false);
      // Light, material borders, banks and pond shores come from the soft painter, laid
      // over the tiles as a tint so the pixel texture stays crisp.
      const soft = makeCanvas(w, h);
      paintGround(soft.getContext('2d'), ox, oy, w, h, gridAt, laneAt, ponds, x0, y0, CHUNK);
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.75;
      ctx.drawImage(soft, 0, 0);
      ctx.restore();
      for (const p of ponds) paintShore(ctx, p, toPx, w, h);
      // Cut to the diamond only now: the light and the shores were laid over opaque ground, so
      // the soft rim of the cut has the same colour as the neighbour below it. Clipping each
      // layer instead blended the light into a half-transparent rim (a hairline on every chunk
      // border) and let half-transparent strokes land on the neighbour a second time.
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      chunkPath(ctx, x0, y0, ox, oy);
      ctx.fill();
      ctx.restore();
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const m = gridAt(x, y);
          if (m === 9 || hash(x, y, 999) > STYLE.detail) continue;
          // The pond outline wanders up to 15 % past its radius: no tufts in the water.
          if (inPond(x + 0.5, y + 0.5, 0.6)) continue;
          paintDetail(ctx, x, y, m, isoX(x + 0.5, y + 0.5) - ox, isoY(x + 0.5, y + 0.5) - oy, laneAt(x + 0.5, y + 0.5));
        }
      }
      for (const p of ponds) paintPondEdge(ctx, p, toPx);
    } else {
      paintGround(ctx, ox, oy, w, h, gridAt, laneAt, ponds, x0, y0, CHUNK);
      // Cobble cells on stone, fine grain on all land.
      ctx.save();
      tilePath((m) => m === 5 || m === 7);
      ctx.clip();
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = cobblePattern(ctx);
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      if (STYLE.grain) {
        ctx.save();
        tilePath((m) => m !== 9);
        ctx.clip();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = grainPattern(ctx);
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const m = gridAt(x, y);
          if (m === 9 || hash(x, y, 999) > STYLE.detail) continue;
          if (inPond(x + 0.5, y + 0.5, 0.6)) continue;
          paintDetail(ctx, x, y, m, isoX(x + 0.5, y + 0.5) - ox, isoY(x + 0.5, y + 0.5) - oy, laneAt(x + 0.5, y + 0.5));
        }
      }
      for (const p of ponds) paintPondEdge(ctx, p, toPx);
    }
    cutVoid(ctx, x0, y0, ox, oy);
    c = { canvas, ox, oy };
    this.chunks.set(key, c);
    this.order.push(key);
    if (this.order.length > this.max) this.chunks.delete(this.order.shift());
    return c;
  }

  // A baked chunk shrunk to device scale s (< 1): w, h keep its size in zoom-1 pixels so it is
  // placed like the original, while its canvas holds exactly the device pixels it will cover.
  shrink(key, c, s) {
    const w = c.canvas.width, h = c.canvas.height;
    const canvas = makeCanvas(w * s, h * s);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(c.canvas, 0, 0, canvas.width, canvas.height);
    const d = { canvas, ox: c.ox, oy: c.oy, w, h };
    this.scaled.set(key, d);
    return d;
  }

  // Bakes chunks just outside the visible area while there is frame time left, so scrolling
  // reveals painted ground instead of flat stand-ins.
  prefetch(cx0, cy0, cx1, cy1, deadline, have = (key) => this.chunks.has(key)) {
    const maxX = Math.ceil(WORLD.w / CHUNK), maxY = Math.ceil(WORLD.h / CHUNK);
    for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) {
      for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
        if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) continue;
        if (cx < 0 || cy < 0 || cx > maxX || cy > maxY) continue;
        const key = cx * 100 + cy;
        if (have(key)) continue;
        if (performance.now() > deadline) return;
        this.bake(cx, cy, key);
      }
    }
  }

  draw(ctx, cam, dpr = 1) {
    const t0 = performance.now();
    // First frame may take longer so the opening view is painted at once.
    this.deadline = t0 + (this.chunks.size ? 6 : 60);
    const b = cam.visibleBounds(2);
    const cx0 = Math.max(0, Math.floor(b.x0 / CHUNK)), cx1 = Math.min(Math.ceil(WORLD.w / CHUNK), Math.floor(b.x1 / CHUNK));
    const cy0 = Math.max(0, Math.floor(b.y0 / CHUNK)), cy1 = Math.min(Math.ceil(WORLD.h / CHUNK), Math.floor(b.y1 / CHUNK));
    // Zoomed out (a chunk covers fewer device pixels than it was baked with) each chunk is
    // shrunk once to that size and then blitted 1:1. Filtering every visible chunk down each
    // frame, several hundred of them at the far zoom step, dropped frames; and with more chunks
    // in view than the bake cache holds, chunks were evicted and baked again every frame.
    const s = cam.zoom * dpr;
    const shrink = s < 1 - 1e-6;
    if (shrink && this.scaled.s !== s) { this.scaled.clear(); this.scaled.s = s; }
    const have = (key) => this.chunks.has(key) || (shrink && this.scaled.has(key));
    // Bake missing chunks nearest the camera first, so a zoomed-out view fills from the middle.
    const missing = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (!have(cx * 100 + cy)) missing.push([cx, cy, Math.hypot(cx * CHUNK + CHUNK / 2 - cam.x, cy * CHUNK + CHUNK / 2 - cam.y)]);
      }
    }
    if (missing.length) {
      missing.sort((a, b) => a[2] - b[2]);
      // Many chunks missing (a zoom-out): spend more of the frame on them.
      if (missing.length > 8) this.deadline += 6;
      for (const [cx, cy] of missing) {
        if (performance.now() > this.deadline) break;
        this.bake(cx, cy, cx * 100 + cy);
      }
    }
    let shown = 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = cx * 100 + cy;
        let c = shrink ? this.scaled.get(key) : null;
        if (c) {
          // Map order is least recently used first.
          this.scaled.delete(key);
          this.scaled.set(key, c);
        } else {
          c = this.chunk(cx, cy);
          if (shrink && this.chunks.get(key) === c) c = this.shrink(key, c, s);
        }
        // Snap to the device pixel grid: fractional offsets at zoom 1 cause hairline seams
        // between chunks and texture shimmer while scrolling.
        // Same snapped camera origin as the sprites, so ground and figures never drift apart.
        const x = Math.round((c.ox * cam.zoom - cam.originX() + cam.w / 2) * dpr) / dpr;
        const y = Math.round((c.oy * cam.zoom - cam.originY() + cam.h / 2) * dpr) / dpr;
        const w = (c.w || c.canvas.width) * cam.zoom, h = (c.h || c.canvas.height) * cam.zoom;
        if (x > cam.w || y > cam.h || x + w < 0 || y + h < 0) continue;
        ctx.drawImage(c.canvas, x, y, w, h);
        shown++;
      }
    }
    // Keep about two screens of shrunk chunks.
    for (const k of this.scaled.keys()) {
      if (this.scaled.size <= 2 * shown + 16) break;
      this.scaled.delete(k);
    }
    // Use the remaining budget to look ahead.
    if (performance.now() < this.deadline) this.prefetch(cx0, cy0, cx1, cy1, this.deadline, have);
  }
}

// Decorations: {kind, x, y, v}. Woods fill the jungle and the land beyond the lanes; lanes,
// river, camps and the Burg courtyards stay clear.
export function buildDecor() {
  const out = [];
  const add = (kind, x, y, v = 0) => out.push({ kind, x, y, v });
  const n = Math.round(9000 * STYLE.decor);
  for (let i = 0; i < n; i++) {
    const x = 2 + hash(i, 11, 3) * (SIZE - 4), y = 2 + hash(i, 12, 3) * (SIZE - 4);
    const tt = terrainAt(Math.floor(x), Math.floor(y));
    if (tt !== 'grass' && tt !== 'lush') continue;
    const ld = laneDist(x, y);
    if (ld < 4 || inPond(x, y, 1.2) || nearSpot(x, y) || baseDist(x, y) < 19) continue;
    const r = hash(i, 13, 3);
    const edge = Math.min(x, y, SIZE - x, SIZE - y);
    // Dense woods in the jungle, between the outer lanes and the map edge, thinner elsewhere.
    const jungle = tt === 'lush';
    const forest = (jungle ? 0.42 : 0.12) + Math.max(0, fbm(x * 0.07, y * 0.07) - 0.45) * 1.4 + (edge < 15 ? 0.55 : 0) + (ld > 8 ? 0.08 : 0);
    if (r < forest) {
      const kind = noise(x * 0.09 + 70, y * 0.09) > 0.5 ? 'pine' : 'oak';
      add(kind, x, y, Math.floor(hash(i, 15, 3) * 12));
    } else if (r < forest + 0.05) add('bush', x, y, Math.floor(hash(i, 16, 3) * 8));
    else if (r < forest + 0.06 && ld > 5.5) add('boulder', x, y, Math.floor(hash(i, 17, 3) * 6));
  }
  // Rock outcrops: small clusters of boulders.
  for (let k = 0; k < Math.round(16 * STYLE.decor); k++) {
    const cx = 10 + hash(k, 1, 81) * 140, cy = 10 + hash(k, 2, 81) * 140;
    if (laneDist(cx, cy) < 7 || baseDist(cx, cy) < 24 || inPond(cx, cy, 3) || nearSpot(cx, cy)) continue;
    for (let j = 0; j < 4; j++) add('boulder', cx + (hash(k, j, 82) - 0.5) * 3, cy + (hash(k, j, 83) - 0.5) * 3, Math.floor(hash(k, j, 84) * 6));
  }
  // A small village behind each Burg, away from the lanes.
  BASES.forEach((base, team) => {
    for (let i = 0; i < 30; i++) {
      const a = hash(i, 21 + team, 4) * Math.PI * 2, d = 13 + hash(i, 22, 4) * 7;
      const x = base.x + Math.cos(a) * d, y = base.y + Math.sin(a) * d;
      if (!inZone('main', x, y, 1.5) || laneDist(x, y) < 4.5 || nearSpot(x, y)) continue;
      if (out.some((o) => o.kind === 'house' && Math.hypot(o.x - x, o.y - y) < 3.4)) continue;
      add(hash(i, 23, 4) > 0.3 ? 'house' : 'hay', x, y, Math.floor(hash(i, 24, 4) * 3));
    }
  });
  // Braziers light the black markets.
  for (const m of MARKETS) { add('brazier', m.x - 2.4, m.y - 1); add('brazier', m.x + 1, m.y - 2.4); add('crate', m.x + 2, m.y + 1.2, 1); }
  // The rim, as in Raid: a thick wall of trees with patches of boulders where the land ends.
  for (let y = 0; y < WORLD.h; y++) {
    for (let x = 0; x < WORLD.w; x++) {
      const px = x + 0.2 + hash(x, y, 201) * 0.6, py = y + 0.2 + hash(x, y, 202) * 0.6;
      const d = edgeDist(px, py);
      if (d >= RIM - 0.4 || d < -2.5) continue;
      if (d <= 0) {
        // Inside the field only along straight edges, on plain ground and away from lanes.
        const tt = terrainAt(x, y);
        if ((tt !== 'grass' && tt !== 'lush') || laneDist(px, py) < 4.5 || CAMPS.some((c) => Math.hypot(c.x - px, c.y - py) < (c.r || 3) + 2.5)) continue;
        if (hash(x, y, 203) > 0.55 + d * 0.12) continue;
      } else if (hash(x, y, 203) > 0.9) continue;
      const n = noise(x * 0.12 + 31, y * 0.12 + 17);
      const r = hash(x, y, 204);
      const kind = n < 0.36 ? (r < 0.8 ? 'boulder' : 'bush') : r < 0.08 ? 'bush' : r < 0.12 ? 'boulder' : noise(x * 0.09 + 70, y * 0.09) > 0.5 ? 'pine' : 'oak';
      add(kind, px, py, Math.floor(hash(x, y, 205) * 12));
    }
  }
  out.sort((a, b) => a.x + a.y - (b.x + b.y));
  return out;
}

// Minimap base, built once at the canvas's native (2x) resolution. Top-down and square like the
// HUD frame (Mumpitz bottom left, Morast top right). Muted, darker ground so the
// unit symbols on top stand out; jungle darker still, lanes as bright outlined roads, river and
// the team bases tinted so the map reads at a glance.
const MINI_GROUND = {
  grass: '#4b6c34', lush: '#43703a', dirt: '#6a5a3e', mud: '#5a4832', hay: '#857646',
  cobble: '#6e6a62', sand: '#93835f', darkstone: '#3a3640', puddle: '#3a86b4', water: '#2f78a6',
};
export const MINI_TEAM = ['#ff5446', '#4fa6ff'];

export function buildMinimap(w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const scale = w / WORLD.w;
  ctx.fillStyle = VOID_BG;
  ctx.fillRect(0, 0, w, h);
  grids();
  const tile = (x, y, color, grow = 0) => {
    const p = miniPos(x, y, w, h);
    ctx.fillStyle = color;
    // A hair over one tile, so no seams show between neighbours.
    ctx.fillRect(p.x - grow, p.y - grow, scale + 2 * grow + 0.4, scale + 2 * grow + 0.4);
  };
  // shoreline pass, then land
  for (let y = 0; y < WORLD.h; y++) for (let x = 0; x < WORLD.w; x++) if (gridAt(x, y) !== 9) tile(x, y, '#1a1309', scale * 0.6);
  for (let y = 0; y < WORLD.h; y++) {
    for (let x = 0; x < WORLD.w; x++) {
      const m = gridAt(x, y);
      if (m === 9) continue;
      const tt = MAT[m];
      let f = tt === 'grass' || tt === 'lush' ? (hash(x, y, 77) - 0.5) * 0.06 : 0;
      if (tt !== 'puddle' && inJungle(x + 0.5, y + 0.5)) f -= 0.3;
      tile(x, y, shade(MINI_GROUND[tt] || MINI_COLORS[tt], f));
    }
  }
  // Team bases: a soft tint of the team colour around each Burg.
  BASES.forEach((b, i) => {
    const p = miniPos(b.x, b.y, w, h);
    const r = 22 * scale;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, MINI_TEAM[i] + '88');
    g.addColorStop(1, MINI_TEAM[i] + '00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  // Lanes: a dark casing under a light road, so all three read against grass and jungle.
  const lane = (width, color) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const path of LANE_PATHS) {
      ctx.beginPath();
      path.forEach((q, i) => { const p = miniPos(q.x, q.y, w, h); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.stroke();
    }
  };
  lane(Math.max(4, scale * 2.9), 'rgba(20,12,4,.7)');
  lane(Math.max(2, scale * 1.6), '#d9c08a');
  // Black markets and shops as small gold coins, so the shopping spots can be found.
  for (const m of [...MARKETS, ...SHOPS]) {
    const p = miniPos(m.x, m.y, w, h);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(3, scale * 2), 0, Math.PI * 2);
    ctx.fillStyle = '#f2c94c';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#1a1309';
    ctx.stroke();
  }
  return c;
}

export function miniPos(x, y, w, h) {
  return { x: (x * w) / WORLD.w, y: (y * h) / WORLD.h };
}

export function miniToWorld(px, py, w, h) {
  return { x: (px * WORLD.w) / w, y: (py * WORLD.h) / h };
}
