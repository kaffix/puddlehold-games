// Terrain classification, cached ground chunks and deterministic decoration layout.
import { ZONES, LANES, CASTLE, PADS, CAMPS, ARTIFACT_SPOTS, WORLD, inZone } from '../../shared/map.js';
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

function laneDist(x, y) {
  let best = Infinity;
  for (const l of LANES) {
    const pts = [l.barracks, ...l.path, CASTLE];
    for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segDist(x, y, pts[i], pts[i + 1]));
  }
  return best;
}

// The neutral camps keep their site clear of ponds, woods and rocks.
const nearCamp = (x, y, m) => CAMPS.some((c) => Math.hypot(c.x - x, c.y - y) < c.r + m);

// Decorative ponds; the realm's name is earned. Kept clear of lanes and of each other.
const PUDDLES = [];
for (let i = 0; i < 40 && PUDDLES.length < 14; i++) {
  const x = 8 + hash(i, 1, 7) * 112, y = 8 + hash(i, 2, 7) * 112;
  const r = 1.6 + hash(i, 3, 7) * 2.2;
  if (laneDist(x, y) < r + 4 || Math.hypot(x - CASTLE.x, y - CASTLE.y) < 26) continue;
  if (PUDDLES.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 6)) continue;
  if (nearCamp(x, y, r + 1)) continue;
  PUDDLES.push({ x, y, r });
}
export const PONDS = PUDDLES;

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
      if (x < 130 && y < 130) LANE[y * WORLD.w + x] = Math.max(0, 1 - laneDist(x + 0.5, y + 0.5) / 2.6);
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

// Pixel tiles per material, anchored to the world so neighbouring chunks line up, then the
// ponds in water. Works under a scale transform too (the 1/4 stand-ins).
function paintTexTiles(ctx, x0, y0, ox, oy, w, h, ponds, fringe = true) {
  const fillTex = (mat) => {
    ctx.translate(-ox, -oy);
    ctx.fillStyle = texPattern(ctx, mat);
    ctx.fillRect(ox, oy, w, h);
  };
  // Painted borders of a set that brings edge strips (Ultra HD `tex_edge_<family>_n`: the
  // material on top, a band of pebbles and tufts, then air). The band is laid along every
  // border a material shares with one painted before it, turned to the border's direction
  // and read from the strip at the position along the border, so neighbouring borders
  // continue the same band instead of cutting it. Scaled by half, the band is 32 px deep:
  // 6 px of the material inside the border, the rest over the neighbour.
  const fringe_ = fringe && asset('tex_edge_dirt_n');
  const K = 0.5, ROW0 = 84, ROWS = 64, IN = 6;
  const paintFringe = (family, edges) => {
    const strip = asset(`tex_edge_${family}_n`);
    // A strip without the band rows (HerpDerp's are 64 px) paints nothing, as before: the
    // sheet window must not be read past, that would show the neighbouring sprites.
    if (!strip || !edges.length || strip.height < ROW0 + ROWS) return;
    const W = strip.width;
    for (const [ax, ay, bx, by, t] of edges) {
      const len = Math.hypot(bx - ax, by - ay);
      ctx.save();
      ctx.translate((ax + bx) / 2, (ay + by) / 2);
      ctx.rotate(Math.atan2(by - ay, bx - ax));
      // source window (strip px) for this border: continuous along the border line
      const sw = (len + 4) / K;
      let sx = ((t / K) % W + W) % W;
      let dx = -len / 2 - 2;
      for (let left = sw; left > 0;) {
        const part = Math.min(left, W - sx);
        ctx.drawImage(strip.sheet || strip, (strip.sx || 0) + sx, (strip.sy || 0) + ROW0, part, ROWS, dx, -IN, part * K, ROWS * K);
        dx += part * K; left -= part; sx = 0;
      }
      ctx.restore();
    }
  };
  // Borders of material `m` tiles against tiles painted before it, as chunk-space segments
  // oriented so the tile's inside is to the left of a->b (the strip's opaque side).
  const tileEdges = (m) => {
    const out = [];
    for (let y = y0 - 1; y <= y0 + CHUNK; y++) {
      for (let x = x0 - 1; x <= x0 + CHUNK; x++) {
        if (gridAt(x, y) !== m) continue;
        const sx = isoX(x, y) - ox, sy = isoY(x, y) - oy;
        const c = [[sx, sy], [sx + TW / 2, sy + TH / 2], [sx, sy + TH], [sx - TW / 2, sy + TH / 2]];
        const nb = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
        for (let i = 0; i < 4; i++) {
          const n = gridAt(nb[i][0], nb[i][1]);
          // only against grass: the strip paints a material-to-grass transition
          if (n === m || n > 1) continue;
          const a = c[i], b = c[(i + 1) % 4];
          // position along the border's line in chunk space, so collinear borders continue
          const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy);
          const t = (b[0] + ox) * dx / l + (b[1] + oy) * dy / l;
          out.push([b[0], b[1], a[0], a[1], t]);
        }
      }
    }
    return out;
  };
  // Everything stays inside this chunk's diamond (a few pixels over, like the soft painter:
  // neighbours draw the same world-anchored pattern there), so a chunk drawn later never
  // covers its neighbour's tiles with the rectangle of its canvas.
  const corner = (x, y) => [isoX(x, y) - ox, isoY(x, y) - oy];
  const c = [corner(x0, y0), corner(x0 + CHUNK, y0), corner(x0 + CHUNK, y0 + CHUNK), corner(x0, y0 + CHUNK)];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(c[0][0], c[0][1] - 5);
  ctx.lineTo(c[1][0] + 10, c[1][1]);
  ctx.lineTo(c[2][0], c[2][1] + 5);
  ctx.lineTo(c[3][0] - 10, c[3][1]);
  ctx.closePath();
  ctx.clip();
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
    if (fringe_) paintFringe('dirt', tileEdges(m));
  }
  for (const p of ponds) {
    if (p.x + p.r + 1 < x0 - 1 || p.x - p.r - 1 > x0 + CHUNK + 1 || p.y + p.r + 1 < y0 - 1 || p.y - p.r - 1 > y0 + CHUNK + 1) continue;
    ctx.save();
    pondPath(ctx, p, (wx, wy) => [isoX(wx, wy) - ox, isoY(wx, wy) - oy]);
    ctx.clip();
    fillTex(9);
    ctx.restore();
    if (fringe_) {
      // the shore: the outline's segments with the water to their left, the band read on
      // around the pond
      const pts = pondPoints(p, (wx, wy) => [isoX(wx, wy) - ox, isoY(wx, wy) - oy]);
      let t = hash(Math.round(p.x * 7), Math.round(p.y * 7), 4) * 256;
      const edges = pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const e = [b[0], b[1], a[0], a[1], t];
        t += Math.hypot(a[0] - b[0], a[1] - b[1]) + 4;
        return e;
      });
      paintFringe('water', edges);
    }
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

// Outline of a pond as the soft painter shapes it (its radius wanders with the noise).
function pondPoints(p, toPx) {
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const rr = p.r * (0.85 + noise(Math.atan2(dy, dx) * 1.6 + p.x, p.y) * 0.3);
    pts.push(toPx(p.x + dx * rr, p.y + dy * rr));
  }
  return pts;
}
function pondPath(ctx, p, toPx) {
  ctx.beginPath();
  pondPoints(p, toPx).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Flat colours per material index (terrain.js MAT order) for the stand-in chunks.
const ROUGH = ['#5f7d38', '#548a3a', '#8c7050', '#6a4e30', '#c8a850', '#8a8374', '#cdb27e', '#3e3a44', '#5f7d38', '#24506a'];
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
  for (const [key, z] of Object.entries(ZONES)) {
    if (!inZone(key, tx, ty)) continue;
    if (key === 'main') {
      const dc = Math.hypot(tx - CASTLE.x, ty - CASTLE.y);
      if (dc < 7.2) return 'cobble';
      if (dc < 12 && hash(x, y, 3) > dc / 14) return 'cobble';
      for (const p of PUDDLES) if (Math.hypot(tx - p.x, ty - p.y) < p.r) return 'puddle';
      const ld = laneDist(tx, ty);
      if (ld < 2.2 || (ld < 3 && hash(x, y, 5) > 0.5)) return 'dirt';
      for (const l of LANES) if (Math.hypot(tx - l.barracks.x, ty - l.barracks.y) < 4.5) return 'dirt';
      return 'grass';
    }
    if (key === 'farm') return hash(x, y, 9) > 0.8 ? 'hay' : 'mud';
    if (key === 'duel') {
      const d = Math.hypot(tx - z.x, ty - z.y);
      return d > z.r - 2 ? 'cobble' : 'sand';
    }
    if (key === 'hall') return 'darkstone';
    return Math.hypot(tx - z.x, ty - z.y) < 3 ? 'cobble' : 'lush';
  }
  return edgeDist(tx, ty) < RIM ? 'grass' : 'water';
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
      paintTexTiles(ctx, x0, y0, ox, oy, w, h, PUDDLES, false);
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
      const ponds = PUDDLES.filter((p) => p.x + p.r + 1 > x0 - 1 && p.x - p.r - 1 < x0 + CHUNK + 1 && p.y + p.r + 1 > y0 - 1 && p.y - p.r - 1 < y0 + CHUNK + 1);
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
    const ponds = PUDDLES.filter((p) => p.x + p.r + 1 > x0 - 1 && p.x - p.r - 1 < x0 + CHUNK + 1 && p.y + p.r + 1 > y0 - 1 && p.y - p.r - 1 < y0 + CHUNK + 1);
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
      paintTexTiles(ctx, x0, y0, ox, oy, w, h, ponds);
      // Light, material borders, banks and pond shores come from the soft painter, laid
      // over the tiles as a tint so the pixel texture stays crisp.
      const soft = makeCanvas(w, h);
      paintGround(soft.getContext('2d'), ox, oy, w, h, gridAt, laneAt, ponds, x0, y0, CHUNK);
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.75;
      ctx.drawImage(soft, 0, 0);
      ctx.restore();
      // Shore: a muddy bank around the pond and a darker rim just inside the water.
      for (const p of ponds) {
        ctx.save();
        pondPath(ctx, p, toPx);
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(96,78,44,.5)';
        ctx.stroke();
        ctx.clip();
        pondPath(ctx, p, toPx);
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(16,48,120,.5)';
        ctx.stroke();
        ctx.restore();
      }
      for (let y = y0; y < y0 + CHUNK; y++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const m = gridAt(x, y);
          if (m === 9 || hash(x, y, 999) > STYLE.detail) continue;
          // The pond outline wanders up to 15 % past its radius: no tufts in the water.
          if (PUDDLES.some((p) => Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < p.r * 1.15 + 0.6)) continue;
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
          if (PUDDLES.some((p) => Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < p.r + 0.6)) continue;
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

// Decorations: {kind, x, y, v}. Kept off lanes, plazas and arena centers.
export function buildDecor() {
  const out = [];
  const add = (kind, x, y, v = 0) => out.push({ kind, x, y, v });
  const nearPond = (x, y, m) => PUDDLES.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + m);
  // Woods grow in noisy stands (same species together), thinning towards the village.
  for (let i = 0; i < Math.round(5200 * STYLE.decor); i++) {
    const x = 2 + hash(i, 11, 3) * 124, y = 2 + hash(i, 12, 3) * 124;
    if (terrainAt(Math.floor(x), Math.floor(y)) !== 'grass' || nearPond(x, y, 0.8) || nearCamp(x, y, 1.5)) continue;
    const ld = laneDist(x, y);
    if (ld < 4.2 || Math.hypot(x - CASTLE.x, y - CASTLE.y) < 22) continue;
    const r = hash(i, 13, 3);
    const edge = Math.min(x, y, 128 - x, 128 - y);
    const forest = Math.max(0, fbm(x * 0.07, y * 0.07) - 0.48) * 1.5 + (edge < 14 ? 0.32 : 0) + (ld > 9 ? 0.03 : 0);
    if (r < forest) {
      const kind = noise(x * 0.09 + 70, y * 0.09) > 0.5 ? 'pine' : 'oak';
      add(kind, x, y, Math.floor(hash(i, 15, 3) * 12));
    } else if (r < forest + 0.035) add('bush', x, y, Math.floor(hash(i, 16, 3) * 8));
    else if (r < forest + 0.045 && ld > 5.5) add('boulder', x, y, Math.floor(hash(i, 17, 3) * 6));
  }
  // Rock outcrops: small clusters of boulders.
  for (let k = 0; k < Math.round(10 * STYLE.decor); k++) {
    const cx = 10 + hash(k, 1, 81) * 108, cy = 10 + hash(k, 2, 81) * 108;
    if (laneDist(cx, cy) < 7 || Math.hypot(cx - CASTLE.x, cy - CASTLE.y) < 24 || nearPond(cx, cy, 3) || nearCamp(cx, cy, 3)) continue;
    for (let j = 0; j < 4; j++) add('boulder', cx + (hash(k, j, 82) - 0.5) * 3, cy + (hash(k, j, 83) - 0.5) * 3, Math.floor(hash(k, j, 84) * 6));
  }
  // Village of Mumpitz around the castle.
  for (let i = 0; i < 40; i++) {
    const a = hash(i, 21, 4) * Math.PI * 2, d = 14 + hash(i, 22, 4) * 9;
    const x = CASTLE.x + Math.cos(a) * d, y = CASTLE.y + Math.sin(a) * d;
    if (laneDist(x, y) < 4.5) continue;
    if (Object.entries(PADS).some(([k, p]) => Math.hypot(p.x - x, p.y - y) < (k === 'shop' ? 7 : 4))) continue;
    if (out.some((o) => o.kind === 'house' && Math.hypot(o.x - x, o.y - y) < 3.4) || nearPond(x, y, 2)) continue;
    const isHouse = hash(i, 23, 4) > 0.25;
    add(isHouse ? 'house' : 'hay', x, y, Math.floor(hash(i, 24, 4) * 3));
    if (!isHouse) continue;
    // Yard clutter beside the house, kept off the lanes.
    const props = ['woodpile', 'crate', 'cart', 'hay', 'crate', 'bush'];
    for (let j = 0; j < Math.round(2 * STYLE.decor); j++) {
      const a2 = hash(i, 30 + j, 4) * Math.PI * 2;
      const px = x + Math.cos(a2) * 1.9, py = y + Math.sin(a2) * 1.9;
      if (laneDist(px, py) < 3.4) continue;
      add(props[Math.floor(hash(i, 40 + j, 4) * props.length)], px, py, Math.floor(hash(i, 50 + j, 4) * 6));
    }
  }
  // The village well on the square, a chest by the first house.
  for (let i = 0; i < 40; i++) {
    const a = hash(i, 61, 4) * Math.PI * 2, d = 15 + hash(i, 62, 4) * 5;
    const x = CASTLE.x + Math.cos(a) * d, y = CASTLE.y + Math.sin(a) * d;
    if (laneDist(x, y) < 4 || nearPond(x, y, 2) || out.some((o) => o.kind === 'house' && Math.hypot(o.x - x, o.y - y) < 3)) continue;
    add('well', x, y);
    break;
  }
  // A few dropped coins glinting in the grass near the village.
  for (let i = 0; i < 10; i++) {
    const a = hash(i, 1, 91) * Math.PI * 2, d = 12 + hash(i, 2, 91) * 14;
    const x = CASTLE.x + Math.cos(a) * d, y = CASTLE.y + Math.sin(a) * d;
    if (laneDist(x, y) < 3 || nearPond(x, y, 1)) continue;
    add('coin', x, y);
  }
  const ring = (zone, n, kind, inset, v = 0) => {
    const z = ZONES[zone];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // fence and hedge pieces run along world x; mirror them where the ring runs along y
      const vv = kind === 'fence' || kind === 'hedge' ? (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) ? 1 : 0) : v;
      add(kind, z.x + Math.cos(a) * (z.r - inset), z.y + Math.sin(a) * (z.r - inset), vv);
    }
  };
  ring('farm', 22, 'fence', 1);
  for (let i = 0; i < 6; i++) add('hay', ZONES.farm.x - 8 + hash(i, 1, 9) * 16, ZONES.farm.y - 8 + hash(i, 2, 9) * 16);
  add('house', ZONES.farm.x - 9, ZONES.farm.y - 7, 1);
  ring('duel', 12, 'pillar', 1, '#8a1a1a');
  for (const z of ['garden1', 'garden2', 'garden3']) {
    ring(z, 14, 'hedge', 1);
    add('statue', ZONES[z].x + 6, ZONES[z].y - 6);
    add('pine', ZONES[z].x - 8, ZONES[z].y + 5, 1);
    add('oak', ZONES[z].x + 8, ZONES[z].y + 6, 2);
  }
  ring('hall', 10, 'pillar', 1.2, '#26262c');
  ring('hall', 6, 'brazier', 3);
  for (const s of ARTIFACT_SPOTS) add('pillar', s.x + 2.5, s.y - 2.5, '#d8b850');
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

// Minimap as in Schlammschlacht: a flat top-down map (arenas in a column, see MINI_LAYOUT), muted
// ground so the unit symbols stand out, the four lanes as bright outlined roads, a blue glow
// around the castle and the village shop as a gold coin.
const MINI_GROUND = {
  grass: '#4b6c34', lush: '#43703a', dirt: '#6a5a3e', mud: '#5a4832', hay: '#857646',
  cobble: '#6e6a62', sand: '#93835f', darkstone: '#3a3640', puddle: '#3a86b4', water: '#2f78a6',
};
export const MINI_TEAM = { own: '#4fa6ff', enemy: '#ff5446', neutral: '#f3e2a0' };

export function buildMinimap(w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const scale = w / MINI_LAYOUT.w;
  ctx.fillStyle = VOID_BG;
  ctx.fillRect(0, 0, w, h);
  grids();
  const tile = (x, y, color, grow = 0) => {
    const p = miniPos(x, y, w, h, miniZone(x + 0.5, y + 0.5));
    const k = miniTile(x + 0.5, y + 0.5, w);
    grow *= k / scale;
    ctx.fillStyle = color;
    // A hair over one tile, so no seams show between neighbours.
    ctx.fillRect(p.x - grow, p.y - grow, k + 2 * grow + 0.4, k + 2 * grow + 0.4);
  };
  // shoreline pass, then land
  // Only the playable land: the woodland rim beyond each zone stays dark, as in the game.
  const land = (x, y) => gridAt(x, y) !== 9 && edgeDist(x + 0.5, y + 0.5) <= 0.5;
  for (let y = 0; y < WORLD.h; y++) for (let x = 0; x < WORLD.w; x++) if (land(x, y)) tile(x, y, '#0c0805', scale * 0.6);
  for (let y = 0; y < WORLD.h; y++) {
    for (let x = 0; x < WORLD.w; x++) {
      if (!land(x, y)) continue;
      const m = gridAt(x, y);
      const tt = MAT[m];
      const f = tt === 'grass' || tt === 'lush' ? (hash(x, y, 77) - 0.5) * 0.06 : 0;
      tile(x, y, shade(MINI_GROUND[tt] || MINI_COLORS[tt], f));
    }
  }
  // Woods a shade darker, so the open field and the lanes read at a glance.
  for (const d of DECOR_FOR_MINI()) {
    if (d.kind === 'house' || edgeDist(d.x, d.y) > 0.5) continue;
    const p = miniPos(d.x, d.y, w, h);
    ctx.fillStyle = 'rgba(16,34,12,.45)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, scale * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  // The players' castle: a soft blue tint around it.
  const cp = miniPos(CASTLE.x, CASTLE.y, w, h);
  const r = 18 * scale;
  const g = ctx.createRadialGradient(cp.x, cp.y, 0, cp.x, cp.y, r);
  g.addColorStop(0, MINI_TEAM.own + '88');
  g.addColorStop(1, MINI_TEAM.own + '00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cp.x, cp.y, r, 0, Math.PI * 2);
  ctx.fill();
  // Lanes: a dark casing under a light road, from each barracks to the castle wall.
  const lane = (width, color) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const l of LANES) {
      ctx.beginPath();
      [l.barracks, ...l.path].forEach((q, i) => { const p = miniPos(q.x, q.y, w, h); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.stroke();
    }
  };
  lane(Math.max(4, scale * 2.9), 'rgba(20,12,4,.7)');
  lane(Math.max(2, scale * 1.6), '#d9c08a');
  // Wild camps as small campfires, the village shop as a gold coin.
  for (const cmp of CAMPS) {
    const p = miniPos(cmp.x, cmp.y, w, h);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2.5, scale * 1.4), 0, Math.PI * 2);
    ctx.fillStyle = '#e8762c';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#1a1309';
    ctx.stroke();
  }
  const sp = miniPos(PADS.shop.x, PADS.shop.y, w, h);
  ctx.beginPath();
  ctx.arc(sp.x, sp.y, Math.max(3, scale * 2), 0, Math.PI * 2);
  ctx.fillStyle = '#f2c94c';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#1a1309';
  ctx.stroke();
  return c;
}

let miniDecor = null;
function DECOR_FOR_MINI() {
  if (!miniDecor) miniDecor = buildDecor().filter((d) => d.kind === 'pine' || d.kind === 'oak' || d.kind === 'house');
  return miniDecor;
}

// Compact layout: the main field fills a square on the left, the six arenas sit in one narrow
// column beside it, each shrunk around its centre. Units are layout cells (one tile = one cell
// in the main field); the canvas scales the whole layout.
const MAIN_SPAN = 130;
const ARENAS = Object.entries(ZONES).filter(([, z]) => z.kind === 'circle').map(([key, z]) => ({ key, ...z }));
const SLOT_H = MAIN_SPAN / ARENAS.length;
const ARENA_S = 0.7;
const COL_X = MAIN_SPAN + 2 + SLOT_H / 2 + 1;
export const MINI_LAYOUT = { w: MAIN_SPAN + 4 + SLOT_H + 2, h: MAIN_SPAN };

// The arena a world point belongs to, or -1 for the main field.
export function miniZone(x, y) {
  if (x <= MAIN_SPAN + 6) return -1;
  let best = 0, bd = Infinity;
  ARENAS.forEach((z, i) => { const d = Math.hypot(x - z.x, y - z.y); if (d < bd) { bd = d; best = i; } });
  return best;
}

// zone: -1 main field, i arena slot; left out, it follows the point itself.
export function miniPos(x, y, w, h, zone = miniZone(x, y)) {
  const kx = w / MINI_LAYOUT.w, ky = h / MINI_LAYOUT.h;
  if (zone < 0) return { x: x * kx, y: y * ky };
  const z = ARENAS[zone];
  return { x: (COL_X + (x - z.x) * ARENA_S) * kx, y: ((zone + 0.5) * SLOT_H + (y - z.y) * ARENA_S) * ky };
}

// Size of one world tile on the minimap at a point.
export function miniTile(x, y, w) {
  return (w / MINI_LAYOUT.w) * (miniZone(x, y) < 0 ? 1 : ARENA_S);
}

export function miniToWorld(px, py, w, h) {
  const lx = (px * MINI_LAYOUT.w) / w, ly = (py * MINI_LAYOUT.h) / h;
  if (lx < MAIN_SPAN + 2) return { x: lx, y: ly };
  const i = Math.max(0, Math.min(ARENAS.length - 1, Math.floor(ly / SLOT_H)));
  const z = ARENAS[i];
  return { x: z.x + (lx - COL_X) / ARENA_S, y: z.y + (ly - (i + 0.5) * SLOT_H) / ARENA_S };
}
