// Painterly ground: per-pixel material blending with domain-warped edges, baked into
// chunk canvases once. Tile types still come from world.js (gameplay-neutral).
import { TW, TH } from './iso.js';
import { hash, blit } from './draw.js';
import { asset } from './assets.js';

// ---------- value noise (table based, cheap) ----------
const NS = 256;
const TABLE = new Float32Array(NS * NS);
for (let i = 0; i < NS * NS; i++) TABLE[i] = hash(i % NS, Math.floor(i / NS), 77);

export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = xi & 255, y0 = yi & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
  const a = TABLE[y0 * NS + x0], b = TABLE[y0 * NS + x1], c = TABLE[y1 * NS + x0], d = TABLE[y1 * NS + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm(x, y) {
  return noise(x, y) * 0.55 + noise(x * 2.03 + 17, y * 2.03 + 9) * 0.3 + noise(x * 4.1 + 31, y * 4.1 + 5) * 0.15;
}

// ---------- materials ----------
// Index order matters only for the Uint8 tile grid built in world.js.
export const MAT = ['grass', 'lush', 'dirt', 'mud', 'hay', 'cobble', 'sand', 'darkstone', 'puddle', 'water'];
const M = Object.fromEntries(MAT.map((k, i) => [k, i]));
export { M as MAT_INDEX };

const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const GRASS_A = rgb('#567f2e'), GRASS_B = rgb('#7a9e42'), GRASS_DRY = rgb('#98944e'), GRASS_DARK = rgb('#466a26');
const LUSH_A = rgb('#4a8634'), LUSH_B = rgb('#6c9e44');
const DIRT_A = rgb('#8d7252'), DIRT_B = rgb('#a68c68'), DIRT_DUST = rgb('#bca57c');
const MUD_A = rgb('#5e4229'), MUD_B = rgb('#7a5a3a');
const HAY_A = rgb('#a88a48'), HAY_B = rgb('#c4aa62');
const COB_A = rgb('#7f786a'), COB_B = rgb('#a39b8a'), COB_M = rgb('#5a5246');
const SAND_A = rgb('#c2a46e'), SAND_B = rgb('#dcc394');
const DARK_A = rgb('#34303a'), DARK_B = rgb('#4a4552');
const WATER_DEEP = rgb('#1f4c66'), WATER_SH = rgb('#3f8290'), FOAM = rgb('#bfe0e6');

const out = [0, 0, 0];
function mix3(a, b, t) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

// Material colour at world point (x, y); `path` is 0..1 closeness to a lane centre.
// Kept to two noise reads per pixel: the ground is painted at quarter resolution and gets
// its fine grain from a tiled texture at draw time, so chunks bake in a few milliseconds.
function shadeMat(m, x, y, path, res) {
  let n;
  switch (m) {
    case 0: case 8: { // grass (puddle tiles are painted as grass, ponds go on top)
      n = noise(x * 0.35, y * 0.35) * 0.65 + noise(x * 0.9 + 17, y * 0.9 + 9) * 0.35;
      mix3(GRASS_DARK, GRASS_A, Math.min(1, n * 1.8));
      res[0] = out[0]; res[1] = out[1]; res[2] = out[2];
      const g = Math.max(0, n - 0.45) * 1.6;
      mix3(res, GRASS_B, g);
      res[0] = out[0]; res[1] = out[1]; res[2] = out[2];
      if (n > 0.6) { mix3(res, GRASS_DRY, (n - 0.6) * 0.9); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; }
      break;
    }
    case 1: n = noise(x * 0.4 + 3, y * 0.4); mix3(LUSH_A, LUSH_B, n); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; break;
    case 2: {
      n = noise(x * 0.9, y * 0.9 + 20) * 0.7 + noise(x * 2.5, y * 2.5) * 0.3;
      mix3(DIRT_A, DIRT_B, n);
      res[0] = out[0]; res[1] = out[1]; res[2] = out[2];
      // Trampled, dusty middle of the lanes.
      if (path > 0) { mix3(res, DIRT_DUST, path * 0.5 * n); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; }
      break;
    }
    case 3: n = noise(x * 0.7, y * 0.7); mix3(MUD_A, MUD_B, n); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; break;
    case 4: n = noise(x * 1.2, y * 1.2); mix3(HAY_A, HAY_B, n); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; break;
    case 5: case 7: {
      // Cobbles: flat stone colour per tile; the cell pattern is stamped on afterwards.
      const A = m === 5 ? COB_A : DARK_A, B = m === 5 ? COB_B : DARK_B;
      mix3(A, B, hash(Math.floor(x), Math.floor(y), m) * 0.6 + 0.2);
      res[0] = out[0]; res[1] = out[1]; res[2] = out[2];
      break;
    }
    case 6: n = noise(x * 0.5, y * 0.5); mix3(SAND_A, SAND_B, n); res[0] = out[0]; res[1] = out[1]; res[2] = out[2]; break;
    default: res[0] = WATER_DEEP[0]; res[1] = WATER_DEEP[1]; res[2] = WATER_DEEP[2];
  }
  return res;
}

const ss = (t) => t * t * (3 - 2 * t);
// Material borders blend over a short distance so grass meets dirt in a crisp, wandering edge.
const edgeCurve = (t) => ss(ss(t));
// Ground colour is painted at 1/4 resolution and upscaled with smoothing; the material
// borders then blend over a few pixels, which is the calm look wanted here.
export const PAINT_SCALE = 4;

// Soft hills: per-tile-corner light factor, built once for the whole map.
let LIGHT = null, LW = 0;
function lightAt(wx, wy) {
  const x = Math.max(0, Math.min(LW - 2, Math.floor(wx))), y = Math.max(0, Math.min(LW - 2, Math.floor(wy)));
  const fx = Math.min(1, Math.max(0, wx - x)), fy = Math.min(1, Math.max(0, wy - y));
  const i = y * LW + x;
  const a = LIGHT[i], b = LIGHT[i + 1], c = LIGHT[i + LW], d = LIGHT[i + LW + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function buildLight(size) {
  LW = size + 1;
  LIGHT = new Float32Array(LW * LW);
  for (let y = 0; y < LW; y++) {
    for (let x = 0; x < LW; x++) {
      const hgt = fbm(x * 0.22, y * 0.22), hgt2 = fbm(x * 0.22 + 0.04, y * 0.22 - 0.15);
      LIGHT[y * LW + x] = 1 + (hgt - hgt2) * 1.6;
    }
  }
}

// Tiled grain texture, composited over the painted ground for fine surface detail.
let GRAIN = null;
export function grainPattern(ctx) {
  if (!GRAIN) {
    const n = 128;
    const c = document.createElement('canvas');
    c.width = n; c.height = n;
    const g = c.getContext('2d');
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        // Wraps at the tile edge because the noise table repeats every 256 units.
        const v = (noise(x * 2, y * 2) - 0.5) * 0.9 + (noise(x * 0.5 + 300, y * 0.5 + 300) - 0.5) * 0.5;
        const i = (y * n + x) * 4;
        d(img.data, i, 128 + v * 110);
      }
    }
    g.putImageData(img, 0, 0);
    GRAIN = c;
  }
  return ctx.createPattern(GRAIN, 'repeat');
}
function d(data, i, v) { data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; }

// Cobble cells, stamped over stone tiles.
let COBBLE = null;
export function cobblePattern(ctx) {
  if (!COBBLE) {
    const n = 96;
    const c = document.createElement('canvas');
    c.width = n; c.height = n;
    const g = c.getContext('2d');
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const s = 1 / 24;
        // Iso-squashed cells: twice as wide as tall.
        const cx = x * s * 0.5 + (noise(x * 0.3, y * 0.3) - 0.5) * 0.25, cy = y * s + (noise(x * 0.3 + 9, y * 0.3) - 0.5) * 0.25;
        const fx = cx - Math.floor(cx), fy = cy - Math.floor(cy);
        const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
        const stone = hash(Math.floor(cx), Math.floor(cy), 5);
        let v = 128 + (stone - 0.5) * 50 + (fy - 0.5) * 20;
        if (edge < 0.1) v -= (0.1 - edge) * 500;
        const i = (y * n + x) * 4;
        d(img.data, i, Math.max(0, Math.min(255, v)));
      }
    }
    g.putImageData(img, 0, 0);
    COBBLE = c;
  }
  return ctx.createPattern(COBBLE, 'repeat');
}

/**
 * Bakes the ground of one chunk into ctx.
 * grid(x, y) -> material index, lane(x, y) -> lane closeness 0..1, ponds: [{x,y,r}] near the chunk.
 */
export function paintGround(ctx, ox, oy, w, h, grid, lane, ponds, bx0, by0, size, SCALE = PAINT_SCALE) {
  const pw = Math.ceil(w / SCALE), ph = Math.ceil(h / SCALE);
  const img = new ImageData(pw, ph);
  const dd = img.data;
  const sample = [0, 0, 0];
  const memoM = [0, 0, 0, 0], memoC = new Float32Array(12);
  for (let py = 0; py < ph; py++) {
    for (let px = 0; px < pw; px++) {
      const sx = (px + 0.5) * SCALE + ox, sy = (py + 0.5) * SCALE + oy;
      const a = sx / (TW / 2), b = sy / (TH / 2);
      const wx = (a + b) / 2, wy = (b - a) / 2;
      const tx = Math.floor(wx), ty = Math.floor(wy);
      // Outside this chunk (with a small margin): leave transparent.
      if (wx < bx0 - 0.35 || wy < by0 - 0.35 || wx > bx0 + size + 0.35 || wy > by0 + size + 0.35) continue;
      const own = grid(tx, ty);
      let r = 0, g = 0, bl = 0;
      const i = (py * pw + px) * 4;
      if (own === 9) {
        // Open water: deep blue, lighter shallows near land, slow wave bands.
        let land = 0;
        for (let k = 0; k < 4; k++) {
          const nx = tx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = ty + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (grid(nx, ny) !== 9) {
            const dist = k === 0 ? tx + 1 - wx : k === 1 ? wx - tx : k === 2 ? ty + 1 - wy : wy - ty;
            land = Math.max(land, 1 - dist);
          }
        }
        mix3(WATER_DEEP, WATER_SH, land * land * 0.8);
        const wave = Math.sin((wx + wy) * 3 + noise(wx * 0.8, wy * 0.8) * 6);
        const k = 1 + wave * 0.03;
        let wr = out[0] * k, wg = out[1] * k, wb = out[2] * k;
        const foam = Math.max(0, land - 0.75) * 3;
        if (foam > 0) { wr += (FOAM[0] - wr) * foam; wg += (FOAM[1] - wg) * foam; wb += (FOAM[2] - wb) * foam; }
        dd[i] = wr; dd[i + 1] = wg; dd[i + 2] = wb; dd[i + 3] = 255;
        continue;
      }
      // Domain warp so material borders wander instead of following tile edges.
      const qx = wx + (noise(wx * 0.9, wy * 0.9) - 0.5) * 1.1 - 0.5;
      const qy = wy + (noise(wx * 0.9 + 40, wy * 0.9) - 0.5) * 1.1 - 0.5;
      const ix = Math.floor(qx), iy = Math.floor(qy);
      const fx = edgeCurve(qx - ix), fy = edgeCurve(qy - iy);
      const pathv = lane(wx, wy);
      let wsum = 0, wown = 0, mixed = false, nm = 0;
      for (let k = 0; k < 4; k++) {
        const cx = ix + (k & 1), cy = iy + (k >> 1);
        let m = grid(cx, cy);
        if (m === 9) continue;
        if (m === 8) m = 0;
        const wgt = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy);
        if (wgt < 0.002) continue;
        if (m === own || (m === 0 && own === 8)) wown += wgt; else mixed = true;
        let j = 0;
        while (j < nm && memoM[j] !== m) j++;
        if (j === nm) { memoM[nm] = m; shadeMat(m, wx, wy, pathv, sample); memoC[nm * 3] = sample[0]; memoC[nm * 3 + 1] = sample[1]; memoC[nm * 3 + 2] = sample[2]; nm++; }
        r += memoC[j * 3] * wgt; g += memoC[j * 3 + 1] * wgt; bl += memoC[j * 3 + 2] * wgt;
        wsum += wgt;
      }
      if (wsum <= 0) { shadeMat(own, wx, wy, pathv, sample); r = sample[0]; g = sample[1]; bl = sample[2]; wsum = 1; }
      r /= wsum; g /= wsum; bl /= wsum;
      // Uneven ground: light from the upper right on a soft height field.
      let lit = lightAt(wx, wy);
      // A thin shadow line along material borders defines the edge of the turf.
      if (mixed) {
        const edge = 1 - Math.abs(2 * (wown / wsum) - 1);
        lit *= 1 - edge * edge * edge * 0.25;
      }
      // The land darkens where it meets the void.
      let wat = 0;
      for (let k = 0; k < 4; k++) {
        const nx = tx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = ty + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (grid(nx, ny) === 9) {
          const dist = k === 0 ? tx + 1 - wx : k === 1 ? wx - tx : k === 2 ? ty + 1 - wy : wy - ty;
          wat = Math.max(wat, 1 - dist);
        }
      }
      if (wat > 0.4) lit *= 1 - (wat - 0.4) * 0.8;
      r *= lit; g *= lit; bl *= lit;
      // Ponds with muddy banks.
      for (const p of ponds) {
        let dx, dy, dist, rr;
        // A pond with its own depth function (the river) gives the distance inside its bank.
        if (p.depth) {
          const inside = p.depth(wx, wy);
          if (inside < -1) continue;
          dx = 0; dy = 0; rr = 2; dist = rr - inside;
        } else {
          dx = wx - p.x; dy = wy - p.y;
          dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > p.r + 1) continue;
          rr = p.r * (0.85 + noise(Math.atan2(dy, dx) * 1.6 + p.x, p.y) * 0.3);
        }
        if (dist < rr) {
          const depth = Math.min(1, (rr - dist) / 1.4);
          mix3(WATER_SH, WATER_DEEP, depth * depth);
          let wr = out[0], wg = out[1], wb = out[2];
          // Sky reflected along the far (upper) shore.
          const far = Math.max(0, -(dx + dy) / (dist + 0.001)) * Math.max(0, 1 - (rr - dist) / 1.1);
          wr += (200 - wr) * far * 0.45; wg += (222 - wg) * far * 0.45; wb += (228 - wb) * far * 0.45;
          const aa = Math.min(1, (rr - dist) / 0.15);
          r = r * (1 - aa) + wr * aa; g = g * (1 - aa) + wg * aa; bl = bl * (1 - aa) + wb * aa;
          if (aa < 1) { r *= 0.8; g *= 0.75; bl *= 0.7; }
        } else if (dist < rr + 0.45) {
          const t = (dist - rr) / 0.45;
          mix3(MUD_A, [r, g, bl], t);
          r = out[0]; g = out[1]; bl = out[2];
        }
      }
      // Warm daylight grade baked into the ground.
      dd[i] = r * 1.05 + 4; dd[i + 1] = g * 1.0 + 2; dd[i + 2] = bl * 0.9; dd[i + 3] = 255;
    }
  }
  const tmpC = document.createElement('canvas');
  tmpC.width = pw;
  tmpC.height = ph;
  tmpC.getContext('2d').putImageData(img, 0, 0);
  const corner = (x, y) => [((x - y) * TW) / 2 - ox, ((x + y) * TH) / 2 - oy];
  const c = [corner(bx0, by0), corner(bx0 + size, by0), corner(bx0 + size, by0 + size), corner(bx0, by0 + size)];
  ctx.save();
  ctx.beginPath();
  // The clip reaches a few pixels past the diamond: neighbouring chunks overdraw each other
  // with identical paint, so no hairline seam shows when the view is zoomed out.
  ctx.moveTo(c[0][0], c[0][1] - 5);
  ctx.lineTo(c[1][0] + 10, c[1][1]);
  ctx.lineTo(c[2][0], c[2][1] + 5);
  ctx.lineTo(c[3][0] - 10, c[3][1]);
  ctx.closePath();
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(tmpC, 0, 0, pw * SCALE, ph * SCALE);
  ctx.restore();
}

// Flat tiles of the classic style: one colour per tile, a few blades or specks.
const FLAT = {
  0: ['#5f8f3a', '#6a9a40', '#58863a', '#649440'], 1: ['#4f9a3c', '#58a442', '#4a9038', '#5aa846'],
  2: ['#8c6a42', '#967248', '#82623c', '#8f6c44'], 3: ['#6e5132', '#76583a', '#68492c', '#7a5c3a'],
  4: ['#c8a850', '#d0b058', '#bfa048', '#c8aa54'], 5: ['#8e8778', '#968f80', '#878070', '#9a9384'],
  6: ['#cdb27e', '#d4b986', '#c6aa76', '#d0b480'], 7: ['#3e3a44', '#444049', '#39353f', '#47434d'],
  8: ['#3d6f8a', '#41758f', '#3a6a84', '#447a94'], 9: ['#24506a', '#26546e', '#225066', '#285670'],
};
export function paintFlatTile(ctx, x, y, mat, sx, sy) {
  const col = FLAT[mat][Math.floor(hash(x, y, 1) * 4)];
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + TW / 2, sy + TH / 2);
  ctx.lineTo(sx, sy + TH);
  ctx.lineTo(sx - TW / 2, sy + TH / 2);
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  // Fill hairline seams between tiles and across chunk borders.
  ctx.strokeStyle = col;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.lineWidth = 1;
  const cx = sx, cy = sy + TH / 2;
  if (mat === 0 || mat === 1 || mat === 8) {
    ctx.strokeStyle = 'rgba(30,60,15,.5)';
    for (let i = 0; i < 2; i++) {
      const gx = cx + (hash(x, y, 10 + i) - 0.5) * 36, gy = cy + (hash(x, y, 20 + i) - 0.5) * 14;
      ctx.beginPath();
      ctx.moveTo(gx, gy); ctx.lineTo(gx - 1.5, gy - 4);
      ctx.moveTo(gx + 2, gy); ctx.lineTo(gx + 3, gy - 4);
      ctx.stroke();
    }
    if (mat === 1 && hash(x, y, 31) > 0.7) {
      ctx.fillStyle = ['#f0e04a', '#e8507a', '#ffffff', '#a070e0'][Math.floor(hash(x, y, 32) * 4)];
      ctx.beginPath();
      ctx.arc(cx + (hash(x, y, 33) - 0.5) * 30, cy + (hash(x, y, 34) - 0.5) * 10, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mat === 2 || mat === 3 || mat === 6) {
    ctx.fillStyle = 'rgba(40,25,10,.25)';
    for (let i = 0; i < 2; i++) ctx.fillRect(cx + (hash(x, y, 40 + i) - 0.5) * 34, cy + (hash(x, y, 50 + i) - 0.5) * 12, 2, 1.5);
  } else if (mat === 5 || mat === 7) {
    ctx.strokeStyle = 'rgba(0,0,0,.18)';
    ctx.beginPath();
    ctx.moveTo(sx - TW / 4, sy + TH / 4); ctx.lineTo(sx + TW / 4, sy + TH * 0.75);
    ctx.moveTo(sx + TW / 4, sy + TH / 4); ctx.lineTo(sx - TW / 4, sy + TH * 0.75);
    ctx.stroke();
  } else if (mat === 9) {
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.beginPath();
    const gx = cx + (hash(x, y, 70) - 0.5) * 30, gy = cy + (hash(x, y, 71) - 0.5) * 10;
    ctx.moveTo(gx - 6, gy); ctx.lineTo(gx + 6, gy);
    ctx.stroke();
  }
}

// ---------- vector detail baked on top ----------
const GREENS = ['#3a6a22', '#467a2a', '#5a8e34', '#7aa848', '#2f5a1c'];
const FLOWERS = ['#f4e45a', '#f2f2ea', '#e8708a', '#b98ae0', '#f0a040'];

// A pixel sprite (scripts/pixel-sprites.py) baked at its art size, standing on (x, y).
function put(ctx, key, x, y, flip = false) {
  const img = asset(key);
  if (!img) return;
  const k = 1 / (img.ss || 2), w = img.width * k, h = img.height * k;
  if (flip) {
    ctx.save(); ctx.translate(Math.round(x), 0); ctx.scale(-1, 1);
    blit(ctx, img, -img.ax * k, Math.round(y - img.ay * k), w, h);
    ctx.restore();
  } else blit(ctx, img, Math.round(x - img.ax * k), Math.round(y - img.ay * k), w, h);
}

// Ground detail from pixel sprites; false while they are not loaded (the painter below draws then).
function detailSprites(ctx, x, y, mat, cx, cy, path) {
  if (!asset('tuft_0')) return false;
  if (mat === 0 || mat === 1 || mat === 8) {
    const n = 1 + Math.floor(hash(x, y, 101) * 3);
    for (let i = 0; i < n; i++) {
      put(ctx, `tuft_${Math.floor(hash(x, y, 150 + i) * 3)}`, cx + (hash(x, y, 110 + i) - 0.5) * 50, cy + (hash(x, y, 130 + i) - 0.5) * 22, hash(x, y, 170 + i) > 0.5);
    }
    if (hash(x, y, 205) > 0.85) put(ctx, 'tuft_big', cx + (hash(x, y, 206) - 0.5) * 30, cy + (hash(x, y, 207) - 0.5) * 12);
    if (hash(x, y, 220) > (mat === 1 ? 0.6 : 0.9)) put(ctx, `flowers_${Math.floor(hash(x, y, 221) * 5)}`, cx + (hash(x, y, 222) - 0.5) * 34, cy + (hash(x, y, 223) - 0.5) * 12);
    if (hash(x, y, 250) > 0.94) put(ctx, `pebble_${Math.floor(hash(x, y, 253) * 3)}`, cx + (hash(x, y, 251) - 0.5) * 36, cy + (hash(x, y, 252) - 0.5) * 12);
    return true;
  }
  if (mat === 2 || mat === 3 || mat === 6) {
    const n = 1 + Math.floor(hash(x, y, 300) * 2);
    for (let i = 0; i < n; i++) {
      const v = mat === 3 ? 3 + Math.floor(hash(x, y, 330 + i) * 2) : Math.floor(hash(x, y, 330 + i) * 3);
      put(ctx, `pebble_${v}`, cx + (hash(x, y, 310 + i) - 0.5) * 50, cy + (hash(x, y, 320 + i) - 0.5) * 22);
    }
    if (mat === 2 && path < 0.35 && hash(x, y, 350) > 0.5) put(ctx, 'tuft_1', cx + (hash(x, y, 351) - 0.5) * 40, cy + (hash(x, y, 352) - 0.5) * 14);
    // wheel ruts stay painted: they are marks in the ground, not objects on it
    return mat !== 2 || !(path > 0.4 && hash(x, y, 340) > 0.4);
  }
  return false;
}

export function paintDetail(ctx, x, y, mat, cx, cy, path) {
  // cx, cy: tile centre in chunk pixels.
  if (detailSprites(ctx, x, y, mat, cx, cy, path)) return;
  if (mat === 0 || mat === 1 || mat === 8) {
    const n = 2 + Math.floor(hash(x, y, 101) * 3);
    for (let i = 0; i < n; i++) {
      const gx = cx + (hash(x, y, 110 + i) - 0.5) * 50, gy = cy + (hash(x, y, 130 + i) - 0.5) * 22;
      const col = GREENS[Math.floor(hash(x, y, 150 + i) * GREENS.length)];
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const blades = 3 + Math.floor(hash(x, y, 170 + i) * 3);
      for (let k = 0; k < blades; k++) {
        const lean = (k - blades / 2) * 1.3;
        const hgt = 3 + hash(x + k, y, 190 + i) * 4;
        ctx.moveTo(gx + k - blades / 2, gy);
        ctx.quadraticCurveTo(gx + k - blades / 2 + lean * 0.4, gy - hgt * 0.6, gx + k - blades / 2 + lean, gy - hgt);
      }
      ctx.stroke();
    }
    // Darker clumps of thick grass.
    if (hash(x, y, 205) > 0.85) {
      const gx = cx + (hash(x, y, 206) - 0.5) * 30, gy = cy + (hash(x, y, 207) - 0.5) * 12;
      ctx.fillStyle = 'rgba(40,70,20,.35)';
      ctx.beginPath();
      ctx.ellipse(gx, gy, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#33601e';
      ctx.beginPath();
      for (let k = -4; k <= 4; k += 1.5) { ctx.moveTo(gx + k, gy + 1); ctx.lineTo(gx + k * 1.4, gy - 6 - Math.abs(4 - Math.abs(k))); }
      ctx.stroke();
    }
    // Flowers, in little clusters.
    const fl = mat === 1 ? 0.6 : 0.9;
    if (hash(x, y, 220) > fl) {
      const col = FLOWERS[Math.floor(hash(x, y, 221) * FLOWERS.length)];
      const fx = cx + (hash(x, y, 222) - 0.5) * 34, fy = cy + (hash(x, y, 223) - 0.5) * 12;
      for (let k = 0; k < 5; k++) {
        const px = fx + (hash(x, y, 230 + k) - 0.5) * 12, py = fy + (hash(x, y, 240 + k) - 0.5) * 5;
        ctx.fillStyle = '#2f5a1c';
        ctx.fillRect(px, py, 1, 3);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px + 0.5, py - 0.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Small stones in the grass.
    if (hash(x, y, 250) > 0.94) stone(ctx, cx + (hash(x, y, 251) - 0.5) * 36, cy + (hash(x, y, 252) - 0.5) * 12, 2 + hash(x, y, 253) * 2.5);
  } else if (mat === 2 || mat === 3 || mat === 6) {
    const n = 1 + Math.floor(hash(x, y, 300) * 3);
    for (let i = 0; i < n; i++) {
      stone(ctx, cx + (hash(x, y, 310 + i) - 0.5) * 50, cy + (hash(x, y, 320 + i) - 0.5) * 22, 1 + hash(x, y, 330 + i) * 2.6, mat === 3);
    }
    // Wheel ruts and footprints along the lanes.
    if (mat === 2 && path > 0.4 && hash(x, y, 340) > 0.4) {
      ctx.strokeStyle = 'rgba(70,45,20,.22)';
      ctx.lineWidth = 1.2;
      const ox = (hash(x, y, 341) - 0.5) * 20;
      ctx.beginPath();
      ctx.moveTo(cx - 14 + ox, cy - 4); ctx.lineTo(cx + 10 + ox, cy + 5);
      ctx.moveTo(cx - 8 + ox, cy - 7); ctx.lineTo(cx + 16 + ox, cy + 2);
      ctx.stroke();
    }
    // Weeds creeping in from the edges.
    if (mat === 2 && path < 0.35 && hash(x, y, 350) > 0.5) {
      const gx = cx + (hash(x, y, 351) - 0.5) * 40, gy = cy + (hash(x, y, 352) - 0.5) * 14;
      ctx.strokeStyle = GREENS[1];
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = -2; k <= 2; k++) { ctx.moveTo(gx + k, gy); ctx.lineTo(gx + k * 2, gy - 4 - hash(x, y, 353 + k) * 3); }
      ctx.stroke();
    }
  } else if (mat === 4) {
    ctx.strokeStyle = 'rgba(120,90,30,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const gx = cx + (hash(x, y, 400 + i) - 0.5) * 44, gy = cy + (hash(x, y, 410 + i) - 0.5) * 16;
      ctx.moveTo(gx, gy); ctx.lineTo(gx + 5, gy - 2);
    }
    ctx.stroke();
  }
}

function stone(ctx, x, y, r, wet = false) {
  ctx.fillStyle = 'rgba(0,0,0,.2)';
  ctx.beginPath();
  ctx.ellipse(x + 1.2, y + 1, r * 1.25, r * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = wet ? '#6a6458' : '#948d7e';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.2, r * 0.7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,32,22,.35)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,250,235,.35)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.3, y - r * 0.25, r * 0.6, r * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
}

// Reeds and lily pads around a pond (pond centre at chunk pixels px, py).
export function paintPondEdge(ctx, p, toPx) {
  if (p.edge) { p.edge(ctx, toPx); return; }
  const n = Math.round(p.r * 9);
  if (asset('reed_0')) {
    for (let i = 0; i < n; i++) {
      const a = hash(i, Math.round(p.x * 10), 500) * Math.PI * 2;
      const rr = p.r * (1.18 + hash(i, Math.round(p.y * 10), 501) * 0.2);
      if (hash(i, 3, 502) > 0.35) {
        const [x, y] = toPx(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
        put(ctx, `reed_${hash(i, 4, 504) > 0.5 ? 0 : 1}`, x, y, hash(i, 6, 506) > 0.5);
      } else {
        const [lx, ly] = toPx(p.x + Math.cos(a) * rr * 0.55, p.y + Math.sin(a) * rr * 0.55);
        put(ctx, `lily_${hash(i, 5, 505) > 0.6 ? 1 : 0}`, lx, ly + 3);
      }
    }
    return;
  }
  for (let i = 0; i < n; i++) {
    const a = hash(i, Math.round(p.x * 10), 500) * Math.PI * 2;
    // Reeds stand on the bank, outside the wandering outline (up to 1.15 r); lilies float well inside.
    const rr = p.r * (1.18 + hash(i, Math.round(p.y * 10), 501) * 0.2);
    const [x, y] = toPx(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
    if (hash(i, 3, 502) > 0.35) {
      // Reed bunch with a cattail.
      ctx.strokeStyle = '#4f7a2a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = -2; k <= 2; k++) {
        ctx.moveTo(x + k * 1.5, y);
        ctx.quadraticCurveTo(x + k * 1.8, y - 8, x + k * 2.6, y - 13 - hash(i, k, 503) * 6);
      }
      ctx.stroke();
      if (hash(i, 4, 504) > 0.5) {
        ctx.fillStyle = '#6a4424';
        ctx.fillRect(x + 1, y - 19, 2, 5);
      }
    } else {
      const [lx, ly] = toPx(p.x + Math.cos(a) * rr * 0.55, p.y + Math.sin(a) * rr * 0.55);
      ctx.fillStyle = '#4f8a3a';
      ctx.beginPath();
      ctx.ellipse(lx, ly, 4, 2, 0, 0.3, Math.PI * 2);
      ctx.lineTo(lx, ly);
      ctx.fill();
      if (hash(i, 5, 505) > 0.6) { ctx.fillStyle = '#f4f0f4'; ctx.beginPath(); ctx.arc(lx + 1, ly - 1, 1.3, 0, Math.PI * 2); ctx.fill(); }
    }
  }
}
