// Small canvas drawing helpers shared by all procedural art.
export const OUT = '#1a120b';

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) {
    r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f;
  } else {
    r *= 1 + f; g *= 1 + f; b *= 1 + f;
  }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

export function poly(ctx, pts, fill, stroke = OUT, lw = 1.4) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
}

export function ell(ctx, x, y, rx, ry, fill, stroke = OUT, lw = 1.4) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

export function rect(ctx, x, y, w, h, fill, stroke = OUT, lw = 1.4) {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

export function rrect(ctx, x, y, w, h, r, fill, stroke = OUT, lw = 1.4) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

export function line(ctx, x1, y1, x2, y2, color = OUT, lw = 1.4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.stroke();
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c;
}

// Draws a sprite: a canvas, or a sheet sprite ({sheet, sx, sy, sw, sh, width, height}, see
// assets.js) blitted from its window of the sheet, so a frame costs no canvas of its own.
export function blit(ctx, img, dx, dy, dw = img.width, dh = img.height) {
  if (img.sheet) ctx.drawImage(img.sheet, img.sx, img.sy, img.sw, img.sh, dx, dy, dw, dh);
  else ctx.drawImage(img, dx, dy, dw, dh);
}

// A canvas holding the sprite's pixels, for code that reads them (getImageData): the sprite
// itself when it is a canvas already.
export function toCanvas(img) {
  if (!img.sheet) return img;
  const c = makeCanvas(img.width, img.height);
  blit(c.getContext('2d'), img, 0, 0);
  return c;
}

// Deterministic hash noise in [0, 1).
export function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

// Iso point in local building space: tile offsets and pixel height.
export function ip(x, y, z = 0) {
  return [(x - y) * 32, (x + y) * 16 - z];
}

// Soft outline used by the painted building style (hard black outlines read as cartoon).
export const SOFT = 'rgba(30,22,14,.6)';

export function lerp2(a, b, f) {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// Brightness shift f (-1..1) plus warmth w (>0 warmer, <0 cooler).
export function tone(col, f = 0, w = 0) {
  let r, g, b;
  if (col[0] === '#') {
    const n = parseInt(col.slice(1), 16);
    r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
  } else {
    [r, g, b] = col.match(/[\d.]+/g).map(Number);
  }
  if (f >= 0) {
    r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f;
  } else {
    r *= 1 + f; g *= 1 + f; b *= 1 + f;
  }
  r += w * 22; g += w * 6; b -= w * 22;
  const c = (v) => Math.max(0, Math.min(255, v | 0));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

export function pathOf(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Blurred ground shadow of a box, cast to the lower right (sun from the upper left).
export function boxShadow(ctx, x, y, w, d, h, alpha = 0.3, blur = 6) {
  const base = [ip(x, y), ip(x + w, y), ip(x + w, y + d), ip(x, y + d)];
  // Sun from the upper right: long, soft shadows to the lower left.
  const sx = -h * 0.62, sy = h * 0.24;
  const pts = hull(base.concat(base.map((p) => [p[0] + sx, p[1] + sy])));
  ctx.save();
  ctx.filter = `blur(${blur}px)`;
  pathOf(ctx, pts);
  ctx.fillStyle = `rgba(22,26,12,${alpha})`;
  ctx.fill();
  ctx.restore();
}

export function blobShadow(ctx, x, y, rx, ry, alpha = 0.3, blur = 4) {
  ctx.save();
  ctx.filter = `blur(${blur}px)`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(22,26,12,${alpha})`;
  ctx.fill();
  ctx.restore();
}

// Rough natural stone with mortar joints, colour variation, weathering and moss.
function stoneTex(ctx, p0, p1, h, base, seed, o) {
  const rowH = o.rowH || 7, stoneW = o.stoneW || 14;
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const len = Math.max(1, Math.hypot(dx, dy));
  let y = 0;
  for (let r = 0; y < h + rowH; r++) {
    const rh = rowH * (0.75 + hash(r, seed, 11) * 0.5);
    let f = -hash(r, seed, 12) * stoneW / len;
    for (let s = 0; f < 1; s++) {
      const sw = (stoneW * (0.55 + hash(r, s, seed + 13) * 0.9)) / len;
      const q0 = [p0[0] + dx * f, p0[1] + dy * f - y], q1 = [p0[0] + dx * (f + sw), p0[1] + dy * (f + sw) - y];
      const pts = [q0, q1, [q1[0], q1[1] - rh], [q0[0], q0[1] - rh]];
      pathOf(ctx, pts);
      const n = hash(r, s, seed + 17), w = hash(s, r, seed + 19);
      ctx.fillStyle = tone(base, (n - 0.5) * 0.26, (w - 0.5) * 0.7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(36,28,20,.72)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // chipped top edge catches the light, the underside sits in shadow
      ctx.beginPath();
      ctx.moveTo(pts[3][0] + 1, pts[3][1] + 1);
      ctx.lineTo(pts[2][0] - 1, pts[2][1] + 1);
      ctx.strokeStyle = 'rgba(255,242,215,.26)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + 1, pts[0][1] - 1);
      ctx.lineTo(pts[1][0] - 1, pts[1][1] - 1);
      ctx.strokeStyle = 'rgba(20,14,8,.22)';
      ctx.stroke();
      f += sw;
    }
    y += rh;
  }
  const mid = (p0[1] + p1[1]) / 2;
  const g = ctx.createLinearGradient(0, mid, 0, mid - h);
  g.addColorStop(0, 'rgba(30,26,16,.42)');
  g.addColorStop(Math.min(0.5, 14 / Math.max(h, 1)), 'rgba(30,26,16,0)');
  g.addColorStop(0.85, 'rgba(255,246,222,0)');
  g.addColorStop(1, 'rgba(255,246,222,.14)');
  ctx.fillStyle = g;
  ctx.fillRect(Math.min(p0[0], p1[0]) - 2, mid - h - 40, Math.abs(dx) + 4, h + 80);
  if (o.moss !== 0) {
    const nm = Math.round((len / 10) * (o.moss ?? 1));
    for (let i = 0; i < nm; i++) {
      const f = hash(i, seed, 31), z = Math.pow(hash(seed, i, 32), 2) * Math.min(h, 30);
      ctx.beginPath();
      ctx.ellipse(p0[0] + dx * f, p0[1] + dy * f - z, 2 + hash(i, i, seed) * 4, 1.2 + hash(i, seed, 33) * 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${70 + (hash(i, 2, seed) * 30) | 0},${96 + (hash(i, 3, seed) * 30) | 0},40,.38)`;
      ctx.fill();
    }
    // rain streaks
    for (let i = 0; i < len / 26; i++) {
      const f = hash(i, seed, 41);
      const x = p0[0] + dx * f, yy = p0[1] + dy * f - h * (0.4 + hash(seed, i, 42) * 0.6);
      ctx.fillStyle = 'rgba(40,34,24,.12)';
      ctx.fillRect(x, yy, 1.4, h * 0.3);
    }
  }
}

function planksTex(ctx, p0, p1, h, base, seed) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const n = Math.max(2, Math.round(Math.hypot(dx, dy) / 5));
  for (let i = 0; i < n; i++) {
    const a = lerp2(p0, p1, i / n), b = lerp2(p0, p1, (i + 1) / n);
    pathOf(ctx, [a, b, [b[0], b[1] - h], [a[0], a[1] - h]]);
    ctx.fillStyle = tone(base, (hash(i, seed, 5) - 0.5) * 0.22, (hash(seed, i, 6) - 0.5) * 0.4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(28,16,6,.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0], a[1] - h); ctx.stroke();
    // grain
    ctx.strokeStyle = 'rgba(40,24,10,.18)';
    for (let k = 0; k < 2; k++) {
      const x = a[0] + (b[0] - a[0]) * (0.3 + k * 0.4);
      ctx.beginPath(); ctx.moveTo(x, a[1] - h * hash(i, k, seed)); ctx.lineTo(x, a[1] - h * hash(k, i, seed + 1)); ctx.stroke();
    }
    if (hash(i, seed, 7) > 0.8) {
      ctx.beginPath(); ctx.ellipse(a[0] + 2, a[1] - h * hash(i, 9, seed), 1, 1.4, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,22,8,.5)'; ctx.fill();
    }
  }
  const mid = (p0[1] + p1[1]) / 2;
  const g = ctx.createLinearGradient(0, mid, 0, mid - h);
  g.addColorStop(0, 'rgba(25,15,5,.35)');
  g.addColorStop(0.3, 'rgba(25,15,5,0)');
  ctx.fillStyle = g;
  ctx.fillRect(Math.min(p0[0], p1[0]) - 2, mid - h - 40, Math.abs(dx) + 4, h + 80);
}

function plasterTex(ctx, p0, p1, h, base, seed) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  ctx.fillStyle = base;
  ctx.fillRect(Math.min(p0[0], p1[0]) - 2, Math.min(p0[1], p1[1]) - h - 2, Math.abs(dx) + 4, h + Math.abs(dy) + 4);
  const len = Math.hypot(dx, dy);
  for (let i = 0; i < len * h / 30; i++) {
    const f = hash(i, seed, 51), z = hash(seed, i, 52) * h;
    ctx.fillStyle = hash(i, 3, seed) > 0.5 ? 'rgba(120,100,70,.12)' : 'rgba(255,255,240,.18)';
    ctx.fillRect(p0[0] + dx * f, p0[1] + dy * f - z, 2 + hash(i, 4, seed) * 3, 1 + hash(i, 5, seed) * 2);
  }
  const mid = (p0[1] + p1[1]) / 2;
  const g = ctx.createLinearGradient(0, mid, 0, mid - h);
  g.addColorStop(0, 'rgba(70,55,35,.35)');
  g.addColorStop(0.25, 'rgba(70,55,35,0)');
  ctx.fillStyle = g;
  ctx.fillRect(Math.min(p0[0], p1[0]) - 2, mid - h - 40, Math.abs(dx) + 4, h + 80);
}

// Fills a vertical face (base segment p0-p1, height h) with a material.
export function texFace(ctx, kind, face, p0, p1, h, base, seed = 0, o = {}) {
  ctx.save();
  pathOf(ctx, face);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.clip();
  if (kind === 'stone') stoneTex(ctx, p0, p1, h, base, seed, o);
  else if (kind === 'planks') planksTex(ctx, p0, p1, h, base, seed);
  else if (kind === 'plaster') plasterTex(ctx, p0, p1, h, base, seed);
  ctx.restore();
  pathOf(ctx, face);
  ctx.strokeStyle = o.stroke || SOFT;
  ctx.lineWidth = o.lw || 1;
  ctx.stroke();
}

// Iso box. opts.tex ('stone' | 'planks' | 'plaster') paints a material on the visible
// faces; opts.bricks / opts.planks keep the older flat look.
export function isoBox(ctx, x, y, w, d, h, z, top, left, right, opts = {}) {
  // Callers pass the lit tone as `left`; the sun stands upper right, so the right face takes it.
  [left, right] = [right, left];
  const A = ip(x, y, z + h), B = ip(x + w, y, z + h), C = ip(x + w, y + d, z + h), D = ip(x, y + d, z + h);
  const B0 = ip(x + w, y, z), C0 = ip(x + w, y + d, z), D0 = ip(x, y + d, z);
  const st = opts.stroke ?? OUT, lw = opts.lw ?? 1.2;
  if (opts.tex) {
    const seed = opts.seed ?? ((x * 7 + y * 13 + z) | 0);
    texFace(ctx, opts.tex, [D, C, C0, D0], D0, C0, h, left, seed, opts);
    texFace(ctx, opts.tex, [B, C, C0, B0], C0, B0, h, right, seed + 101, opts);
    if (top) {
      poly(ctx, [A, B, C, D], top, opts.stroke || SOFT, opts.lw || 1);
      if (opts.topTex === 'planks') {
        ctx.save();
        pathOf(ctx, [A, B, C, D]);
        ctx.clip();
        ctx.strokeStyle = 'rgba(40,24,10,.35)';
        ctx.lineWidth = 0.8;
        const n = Math.max(2, Math.round(w * 6));
        for (let i = 1; i < n; i++) {
          const a = lerp2(A, B, i / n), b = lerp2(D, C, i / n);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        ctx.restore();
      }
    }
    return;
  }
  poly(ctx, [D, C, C0, D0], left, st, lw);
  if (opts.bricks) faceBricks(ctx, [D, C, C0, D0], D0, C0, h, opts.bricks);
  if (opts.planks) facePlanks(ctx, [D, C, C0, D0], D0, C0, h);
  poly(ctx, [B, C, C0, B0], right, st, lw);
  if (opts.bricks) faceBricks(ctx, [B, C, C0, B0], C0, B0, h, opts.bricks);
  if (opts.planks) facePlanks(ctx, [B, C, C0, B0], C0, B0, h);
  if (top) poly(ctx, [A, B, C, D], top, st, lw);
}

function clipTo(ctx, pts) {
  pathOf(ctx, pts);
  ctx.clip();
}

function faceBricks(ctx, face, p0, p1, h, color) {
  ctx.save();
  clipTo(ctx, face);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  const rowH = 7;
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.round(len / 13));
  for (let r = 0; r * rowH < h; r++) {
    const y = -r * rowH;
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1] + y);
    ctx.lineTo(p1[0], p1[1] + y);
    ctx.stroke();
    for (let s = 0; s < steps; s++) {
      const f = (s + (r % 2 ? 0.5 : 0)) / steps;
      const x = p0[0] + dx * f, yy = p0[1] + dy * f + y;
      ctx.beginPath();
      ctx.moveTo(x, yy);
      ctx.lineTo(x, yy - rowH);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function facePlanks(ctx, face, p0, p1, h) {
  ctx.save();
  clipTo(ctx, face);
  ctx.strokeStyle = 'rgba(30,18,8,.45)';
  ctx.lineWidth = 0.9;
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const n = Math.max(2, Math.round(Math.hypot(dx, dy) / 6));
  for (let i = 1; i < n; i++) {
    const x = p0[0] + (dx * i) / n, y = p0[1] + (dy * i) / n;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - h);
    ctx.stroke();
  }
  ctx.restore();
}

// Roof slope between eave e0-e1 and ridge r0-r1 (r0 === r1 for a pyramid face),
// covered in 'shingle', 'tile' or 'thatch'.
export function roofFace(ctx, e0, e1, r0, r1, base, style = 'shingle', seed = 0, light = 0) {
  const pts = r0 === r1 ? [e0, e1, r0] : [e0, e1, r1, r0];
  ctx.save();
  pathOf(ctx, pts);
  ctx.fillStyle = tone(base, light);
  ctx.fill();
  ctx.clip();
  const m0 = lerp2(e0, e1, 0.5), m1 = lerp2(r0, r1, 0.5);
  const depth = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]);
  const rows = Math.max(3, Math.round(depth / (style === 'thatch' ? 4 : style === 'tile' ? 5.5 : 4.5)));
  for (let i = 0; i < rows; i++) {
    const f0 = i / rows, f1 = (i + 1.15) / rows;
    const a0 = lerp2(e0, r0, f0), b0 = lerp2(e1, r1, f0), a1 = lerp2(e0, r0, f1), b1 = lerp2(e1, r1, f1);
    const rowLen = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
    if (style === 'thatch') {
      const n = Math.max(2, Math.round(rowLen / 1.6));
      for (let k = 0; k < n; k++) {
        const g = (k + hash(i, k, seed)) / n;
        const p = lerp2(a0, b0, g), q = lerp2(a1, b1, g + (hash(k, i, seed) - 0.5) * 0.02);
        ctx.beginPath();
        ctx.moveTo(q[0], q[1]);
        ctx.lineTo(p[0], p[1] + 1.5 + hash(k, i, seed + 3) * 2);
        ctx.strokeStyle = tone(base, light + (hash(i, k, seed + 1) - 0.55) * 0.4, 0.2);
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      continue;
    }
    const unit = style === 'tile' ? 5 : 6.5;
    const n = Math.max(1, Math.round(rowLen / unit));
    const off = (i % 2) * 0.5;
    for (let k = -1; k <= n; k++) {
      const g0 = (k + off) / n, g1 = (k + 1 + off) / n;
      const q = [lerp2(a0, b0, g0), lerp2(a0, b0, g1), lerp2(a1, b1, g1), lerp2(a1, b1, g0)];
      const nz = hash(i, k, seed + 7);
      pathOf(ctx, q);
      ctx.fillStyle = tone(base, light + (nz - 0.5) * 0.22 + (style === 'shingle' && nz > 0.97 ? 0.1 : 0), (hash(k, i, seed) - 0.5) * 0.3);
      ctx.fill();
      if (style === 'tile') {
        // rounded clay tile: light crest, dark trough
        const c0 = lerp2(q[0], q[1], 0.35), c1 = lerp2(q[3], q[2], 0.35);
        ctx.beginPath(); ctx.moveTo(c0[0], c0[1]); ctx.lineTo(c1[0], c1[1]);
        ctx.strokeStyle = 'rgba(255,220,180,.25)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(q[1][0], q[1][1]); ctx.lineTo(q[2][0], q[2][1]);
        ctx.strokeStyle = 'rgba(40,10,5,.4)'; ctx.lineWidth = 0.8; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[3][0], q[3][1]);
        ctx.strokeStyle = 'rgba(10,14,24,.35)'; ctx.lineWidth = 0.6; ctx.stroke();
      }
      // shadow under the overlapping row
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[1][0], q[1][1]);
      ctx.strokeStyle = 'rgba(8,10,18,.5)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  // eaves darker, ridge brighter
  const g = ctx.createLinearGradient(m0[0], m0[1], m1[0], m1[1]);
  g.addColorStop(0, 'rgba(0,0,0,.22)');
  g.addColorStop(0.4, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(255,250,230,.12)');
  ctx.fillStyle = g;
  pathOf(ctx, pts);
  ctx.fill();
  ctx.restore();
  pathOf(ctx, pts);
  ctx.strokeStyle = SOFT;
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function pyramidRoof(ctx, x, y, w, d, z, rh, left, right, style = 'shingle', seed = 0) {
  const A = ip(x, y, z), B = ip(x + w, y, z), C = ip(x + w, y + d, z), D = ip(x, y + d, z);
  const T = ip(x + w / 2, y + d / 2, z + rh);
  // Lit tone on the faces turned to the upper right.
  roofFace(ctx, A, B, T, T, left, style, seed + 1, -0.12);
  roofFace(ctx, D, A, T, T, right, style, seed + 2, -0.2);
  roofFace(ctx, D, C, T, T, right, style, seed + 3, -0.04);
  roofFace(ctx, C, B, T, T, left, style, seed + 4, 0.04);
  // ridge highlights from corners to the apex
  for (const P of [D, C, B]) line(ctx, P[0], P[1], T[0], T[1], 'rgba(220,230,255,.28)', 1.2);
  return T;
}

// Gable roof with the ridge running along x. Returns the gable triangle.
export function gableRoof(ctx, x, y, w, d, z, rh, slope, gable, style = 'shingle', seed = 0) {
  const A = ip(x, y, z), B = ip(x + w, y, z), C = ip(x + w, y + d, z), D = ip(x, y + d, z);
  const R0 = ip(x, y + d / 2, z + rh), R1 = ip(x + w, y + d / 2, z + rh);
  roofFace(ctx, A, B, R0, R1, slope, style, seed + 1, 0.04);
  if (gable) poly(ctx, [B, C, R1], gable, SOFT, 1);
  roofFace(ctx, D, C, R0, R1, slope, style, seed + 2, -0.24);
  line(ctx, R0[0], R0[1], R1[0], R1[1], 'rgba(255,240,210,.35)', 1.4);
  return [B, C, R1];
}

export function crenels(ctx, x, y, w, d, z, color, size = 0.45, part = 'all') {
  const n = Math.max(1, Math.round(w / (size * 2)));
  const m = Math.max(1, Math.round(d / (size * 2)));
  const o = { stroke: SOFT, lw: 0.8 };
  // per-merlon variation so the parapet reads as weathered stone, not plastic blocks
  const box = (bx, by, i) => {
    const v = (hash(i, (bx * 10) | 0, (by * 10) | 0) - 0.5) * 0.14;
    isoBox(ctx, bx, by, size, size, 6, z, tone(color, -0.1 + v, 0.06), tone(color, -0.06 + v, 0.12), tone(color, -0.34 + v, -0.25), o);
  };
  const back = part !== 'front', front = part !== 'back';
  if (back) for (let i = 0; i < n; i++) box(x + (i * w) / n, y, i);
  if (back) for (let j = 1; j < m; j++) box(x, y + (j * d) / m, j + 50);
  if (front) for (let j = 1; j < m; j++) box(x + w - size, y + (j * d) / m, j + 100);
  if (front) for (let i = 0; i < n; i++) box(x + (i * w) / n, y + d - size, i + 150);
}
