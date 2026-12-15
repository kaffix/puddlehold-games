// Isometric canvas renderer: textured ground, depth-sorted sprites from Siege Happens, soft fog
// of war, selection rings, health bars, projectiles and effects.
import { pickDpr } from './dpr.js';
import { walkStride } from './stride.js';
import { sprite, frameCount, SITE_STAGES, blit, blitPart, toCanvas } from './assets.js';
import { sharpened } from './pixelstyle.js';
import { T } from '../shared/map.js';
import { BUILDINGS, ANIM_INSIDE, ANIM_BUILD } from '../shared/data.js';

export const TW = 64;
export const TH = 32;
// HerpDerp v6 deviation (RTS): free zoom steps and UNIT_SCALE instead of pixel-exact steps with @1
// variants, because units and buildings of very different sizes share one view.
export const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const UNIT_SCALE = 0.62;
// Eight screen directions for figures with a directional sheet (as in Siege Happens): the
// sheets carry S, SE, NE and N for idle and walk; SW, NW and W are SE, NE and the side view
// mirrored. Other poses only exist as the side view.
const SECTORS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
const VIEW = { e: [null, false], se: ['se', false], s: ['s', false], sw: ['se', true], w: [null, true], nw: ['ne', true], n: ['n', false], ne: ['ne', false] };
// Building sprite width relative to its footprint diamond, and how far the art reaches below
// the front corner (fraction of the diamond height).
const FIT = {
  hall: [1.08, 0.1], farm: [1.25, 0.1], barracks: [1.12, 0.12], workshop: [1.25, 0.12], tower: [0.62, 0.3],
  mine: [0.9, 0.06], camp: [0.95, 0.02],
};
const TREE_KEYS = ['oak', 'oak2', 'pine'];
const COLLAPSE_MS = 1600;
// Below this share of their hit points buildings show damage; below half of it they burn harder.
const DAMAGED = 0.5;
// Relation colours for health bars and selection rings: own green, allies blue, enemies and creeps red.
const REL = { own: '#59d24a', ally: '#4aa8ff', enemy: '#ff4a3a' };
// 5x7 bitmap glyphs: Jersey at the badge size renders blurry, pixels stay crisp at 2x.
export const GLYPH = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110',
  D: '11110100011000110001100011000111110', E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001', I: '01110001000010000100001000010001110',
  J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000', Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100', U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111',
  0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111',
  3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110',
  9: '01110100011000101111000010001001100',
};
GLYPH.s = '00000000000111110000011100000111110'; GLYPH.c = '00000000000111010000100001000001110';

// Entity id -> lowest control group number it belongs to (1..9, then 0 as on the keyboard).
export function groupIndex(groups) {
  const m = new Map();
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) for (const id of groups?.[n] || []) if (!m.has(id)) m.set(id, n);
  return m;
}

export function relColor(e) {
  return e.own ? REL.own : e.ally ? REL.ally : REL.enemy;
}

// Construction stage (ground, foundation, walls, roof) for a build progress in [0, 1).
export function siteKey(e) {
  return `site_${e.fac}_${e.type}_${Math.min(SITE_STAGES - 1, Math.floor((e.progress || 0) * SITE_STAGES))}`;
}

// True when a known building stands on any tile of the ruin's plot.
function covered(w, r) {
  for (const e of w.ents.values()) {
    if (e.kind !== 'b') continue;
    if (e.tx < r.tx + r.size && r.tx < e.tx + e.size && e.ty < r.ty + r.size && r.ty < e.ty + e.size) return true;
  }
  return false;
}

const MAT = { [T.GRASS]: 'tex_grass', [T.LUSH]: 'tex_lush', [T.DIRT]: 'tex_dirt', [T.SAND]: 'tex_sand', [T.WATER]: 'tex_water' };
const MAT_TINT = { [T.GRASS]: [94, 132, 52], [T.LUSH]: [76, 132, 58], [T.DIRT]: [150, 122, 86], [T.SAND]: [200, 172, 118], [T.WATER]: [40, 90, 120] };

export class Camera {
  constructor() {
    this.x = 0; this.y = 0; this.zoom = 1; this.w = 800; this.h = 600; this.dpr = 1;
  }
  // Snap to whole device pixels: with a fractional devicePixelRatio (browser zoom, 125 % / 150 %
  // display scaling) whole CSS pixels land between device pixels and sprites resample as they move.
  snap(v) { return Math.round(v * this.dpr) / this.dpr; }
  ox() { return this.snap(this.w / 2 - (this.x - this.y) * (TW / 2) * this.zoom); }
  oy() { return this.snap(this.h / 2 - (this.x + this.y) * (TH / 2) * this.zoom); }
  toScreen(x, y) {
    return { x: this.ox() + (x - y) * (TW / 2) * this.zoom, y: this.oy() + (x + y) * (TH / 2) * this.zoom };
  }
  toWorld(sx, sy) {
    const a = (sx - this.ox()) / ((TW / 2) * this.zoom);
    const b = (sy - this.oy()) / ((TH / 2) * this.zoom);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.cam = new Camera();
    this.patterns = {};
    this.drawn = [];
    this.marks = [];
    this.fogCanvas = null;
    this.tintCanvas = null;
    this.fogDrawn = -1;
  }

  resize() {
    // HerpDerp v6: whole-number fractions of the real ratio within the pixel budget (dpr.js).
    const dpr = pickDpr(window.devicePixelRatio || 1, window.innerWidth, window.innerHeight, this.level || 0);
    this.cam.dpr = dpr;
    this.cam.w = window.innerWidth;
    this.cam.h = window.innerHeight;
    this.canvas.width = Math.round(this.cam.w * dpr);
    this.canvas.height = Math.round(this.cam.h * dpr);
  }

  // Slow machine: a coarser backing store instead of a stuttering game. Returns false at the floor.
  lowerQuality() {
    const before = this.cam.dpr;
    this.level = (this.level || 0) + 1;
    this.resize();
    if (this.cam.dpr < before) return true;
    this.level--;
    this.resize();
    return false;
  }

  pattern(key, ctx = this.ctx) {
    if (this.patterns[key] !== undefined) return this.patterns[key];
    const s = sprite(key);
    this.patterns[key] = s ? ctx.createPattern(toCanvas(s), 'repeat') : null;
    return this.patterns[key];
  }

  buildStatic() {
    const w = this.world, n = w.size;
    // One extra black tile around the map so the soft fog edge never shows the map border.
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = n + 2;
    this.fogCanvas.height = n + 2;
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogImg = this.fogCtx.createImageData(n + 2, n + 2);
    // Soft colour wash over the ground textures hides the hard diamond seams between materials.
    this.tintCanvas = document.createElement('canvas');
    this.tintCanvas.width = n;
    this.tintCanvas.height = n;
    const tctx = this.tintCanvas.getContext('2d');
    const img = tctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const c = MAT_TINT[w.map.terrain[i]];
      img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
  }

  isoTransform(ctx, dpr) {
    const z = this.cam.zoom;
    ctx.setTransform((TW / 2) * z * dpr, (TH / 2) * z * dpr, -(TW / 2) * z * dpr, (TH / 2) * z * dpr, this.cam.ox() * dpr, this.cam.oy() * dpr);
  }

  visibleRange() {
    const c = this.cam, n = this.world.size;
    const pts = [c.toWorld(0, 0), c.toWorld(c.w, 0), c.toWorld(0, c.h), c.toWorld(c.w, c.h)];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return {
      x0: Math.max(0, Math.floor(Math.min(...xs)) - 3), x1: Math.min(n - 1, Math.ceil(Math.max(...xs)) + 3),
      y0: Math.max(0, Math.floor(Math.min(...ys)) - 3), y1: Math.min(n - 1, Math.ceil(Math.max(...ys)) + 6),
    };
  }

  draw(now, ui) {
    const { ctx, cam, world: w } = this;
    const dpr = cam.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0d0a06';
    ctx.fillRect(0, 0, cam.w, cam.h);
    if (!w.ready) return;
    if (!this.fogCanvas) this.buildStatic();
    const R = this.visibleRange();
    this.drawGround(R);
    // Fog covers the ground only; objects standing in fogged tiles are darkened one by one,
    // so tall sprites at the edge of sight are not cut off by the fog of the tiles behind them.
    this.drawFog();
    this.drawObjects(now, R, ui);
    this.drawEffects(now);
    this.drawOverlay(now, ui);
  }

  // The ground is static, so it is rendered once per chunk of tiles and zoom level and then only
  // blitted. Filling thousands of tile diamonds every frame made far zoom levels drop frames.
  drawGround(R) {
    const { ctx, cam } = this;
    const z = cam.zoom, dpr = cam.dpr;
    // About 512 device pixels per chunk, whatever the zoom.
    const C = Math.max(2, Math.min(32, 2 ** Math.round(Math.log2(512 / (TW * z * dpr)))));
    const key = `${z}|${dpr}`;
    if (this.groundKey !== key) { this.groundKey = key; this.groundChunks = new Map(); }
    const ox = Math.round(cam.ox() * dpr), oy = Math.round(cam.oy() * dpr);
    const W = this.canvas.width, H = this.canvas.height;
    const hw = (TW / 2) * z * dpr, hh = (TH / 2) * z * dpr;
    const cw = Math.ceil(2 * C * hw) + 4, ch = Math.ceil(2 * C * hh) + 4;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    let shown = 0;
    for (let cy = Math.floor(R.y0 / C); cy <= Math.floor(R.y1 / C); cy++) {
      for (let cx = Math.floor(R.x0 / C); cx <= Math.floor(R.x1 / C); cx++) {
        const left = Math.floor((cx - cy - 1) * C * hw) - 2, top = Math.floor((cx + cy) * C * hh) - 2;
        if (ox + left > W || ox + left + cw < 0 || oy + top > H || oy + top + ch < 0) continue;
        ctx.drawImage(this.groundChunk(cx, cy, C, left, top, cw, ch), ox + left, oy + top);
        shown++;
      }
    }
    ctx.restore();
    // Keep about two screens of chunks; Map order is least recently used first.
    for (const k of this.groundChunks.keys()) {
      if (this.groundChunks.size <= 2 * shown + 8) break;
      this.groundChunks.delete(k);
    }
    ctx.save();
    this.isoTransform(ctx, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.28;
    ctx.drawImage(this.tintCanvas, 0, 0);
    ctx.restore();
  }

  // One chunk of C x C tiles; left, top place it in device pixels relative to the map origin.
  groundChunk(cx, cy, C, left, top, cw, ch) {
    const k = `${cx},${cy}`;
    let c = this.groundChunks.get(k);
    if (c) {
      this.groundChunks.delete(k);
    } else {
      const { cam, world: w } = this;
      const z = cam.zoom, n = w.size, dpr = cam.dpr;
      const hw = (TW / 2) * z, hh = (TH / 2) * z;
      c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      // Draw in CSS pixels relative to the map origin, like the camera does.
      g.setTransform(dpr, 0, 0, dpr, -left, -top);
      const x0 = cx * C, y0 = cy * C, x1 = Math.min(n, x0 + C), y1 = Math.min(n, y0 + C);
      for (const mat of [T.GRASS, T.LUSH, T.DIRT, T.SAND, T.WATER]) {
        g.beginPath();
        let any = false;
        for (let y = Math.max(0, y0); y < y1; y++) {
          for (let x = Math.max(0, x0); x < x1; x++) {
            if (w.map.terrain[y * n + x] !== mat) continue;
            any = true;
            const sx = (x - y) * hw, sy = (x + y) * hh;
            g.moveTo(sx, sy - 0.5);
            g.lineTo(sx + hw + 0.5, sy + hh);
            g.lineTo(sx, sy + 2 * hh + 0.5);
            g.lineTo(sx - hw - 0.5, sy + hh);
            g.closePath();
          }
        }
        if (!any) continue;
        const pat = this.pattern(MAT[mat], g);
        if (pat) {
          pat.setTransform(new DOMMatrix().scale(z));
          g.fillStyle = pat;
        } else g.fillStyle = `rgb(${MAT_TINT[mat].join(',')})`;
        g.fill();
      }
    }
    this.groundChunks.set(k, c);
    return c;
  }

  spriteDraw(s, sx, sy, scale, flip, alpha = 1) {
    const { ctx } = this;
    const snap = (v) => this.cam.snap(v);
    const w = snap(s.width * scale), h = snap(s.height * scale);
    // A flipped sprite mirrors its anchor too, so it keeps standing on the same spot.
    const x = snap(flip ? sx + s.ax * scale - w : sx - s.ax * scale), y = snap(sy - s.ay * scale);
    const dpr = this.cam.dpr;
    const img = sharpened(s, Math.round(w * dpr), Math.round(h * dpr));
    if (alpha !== 1) ctx.globalAlpha = alpha;
    if (flip) {
      ctx.save();
      ctx.translate(2 * x + w, 0);
      ctx.scale(-1, 1);
      blit(ctx, img, x, y, w, h);
      ctx.restore();
    } else blit(ctx, img, x, y, w, h);
    if (alpha !== 1) ctx.globalAlpha = 1;
  }

  // Darkened copy of a sprite for things remembered under the fog.
  dark(s) {
    if (s.darkCopy) return s.darkCopy;
    const c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const x = c.getContext('2d');
    blit(x, s, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = 'rgba(13,10,6,.5)';
    x.fillRect(0, 0, c.width, c.height);
    Object.assign(c, { ss: s.ss, ax: s.ax, ay: s.ay, box: s.box });
    s.darkCopy = c;
    return c;
  }

  // Own units hidden behind a building drawn later show through as a silhouette in their colour.
  xray() {
    const blds = [];
    for (let i = 0; i < this.drawn.length; i++) {
      const d = this.drawn[i];
      if (d.kind === 'b' && !d.fog) blds.push([i, d.r]);
      else if (d.kind === 'u' && d.e.own && d.s) d.i = i;
    }
    if (!blds.length) return;
    for (const d of this.drawn) {
      if (d.kind !== 'u' || d.i === undefined) continue;
      const u = d.r;
      const cx = u.x + u.w / 2, cy = u.y + u.h / 2;
      const hidden = blds.some(([i, r]) => i > d.i && cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.bottom);
      if (hidden) this.spriteDraw(this.silhouette(d.s, this.world.colorOf(d.e.slot)), d.px, d.py, d.sc, d.flip, 0.55);
    }
  }

  // Flat single-colour copy of a sprite (cached per colour).
  silhouette(s, col) {
    s.sil ??= {};
    if (s.sil[col]) return s.sil[col];
    const c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const x = c.getContext('2d');
    blit(x, s, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = col;
    x.fillRect(0, 0, c.width, c.height);
    Object.assign(c, { ss: s.ss, ax: s.ax, ay: s.ay, box: s.box });
    s.sil[col] = c;
    return c;
  }

  // Green or red copy of a sprite for the placement preview.
  tinted(s, ok) {
    const k = ok ? 'okCopy' : 'badCopy';
    if (s[k]) return s[k];
    const c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const x = c.getContext('2d');
    blit(x, s, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = ok ? 'rgba(70,220,60,.45)' : 'rgba(240,50,30,.55)';
    x.fillRect(0, 0, c.width, c.height);
    Object.assign(c, { ss: s.ss, ax: s.ax, ay: s.ay, box: s.box });
    s[k] = c;
    return c;
  }

  fogged(tx, ty, size = 1) {
    const w = this.world;
    for (let y = ty; y < ty + size; y++) for (let x = tx; x < tx + size; x++) if (w.vis[y * w.size + x]) return false;
    return true;
  }

  // Draws a building-like sprite fitted to a footprint; returns its screen rect.
  // Flames and smoke on a damaged building, at spots fixed per building so they do not jump.
  burn(e, r, hurt, now) {
    const z = this.cam.zoom;
    const n = hurt < DAMAGED / 2 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const u = ((e.id * 0.618 + i * 0.37) % 1), v = ((e.id * 0.383 + i * 0.29) % 1);
      const x = r.x + r.w * (0.25 + 0.5 * u), y = r.y + r.h * (0.3 + 0.35 * v);
      const t = Math.floor(now / 120) + i * 2;
      const fire = sprite(`campfire_${t % 5}`);
      const sc = z * 0.15 * Math.max(3, e.size);
      if (fire) this.spriteDraw(fire, x, y, sc, i % 2 === 1);
      const smoke = sprite(`fx_smoke_${Math.floor(now / 260 + i) % 4}`);
      if (smoke) this.spriteDraw(smoke, x, y - 40 * sc, sc, false, 0.55);
    }
  }

  fitDraw(s, tx, ty, size, fit, clip = 1, alpha = 1) {
    const { ctx, cam } = this;
    const z = cam.zoom;
    const box = s.box || { x0: 0, y0: 0, x1: s.width, y1: s.height };
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    const W = size * TW * z * fit[0];
    // Painted damage and ruin art may be wider than the finished building: refW keeps its scale.
    const sc = W / (s.refW || bw);
    const front = cam.toScreen(tx + size, ty + size);
    const H = bh * sc;
    const dw = bw * sc;
    const x = front.x - dw / 2, bottom = front.y + size * TH * z * fit[1];
    const y = bottom - H;
    // The whole sheet sampled at its device-pixel size, the box scaled along.
    const img = sharpened(s, Math.round(s.width * sc * cam.dpr), Math.round(s.height * sc * cam.dpr));
    const k = img.width / s.width;
    ctx.imageSmoothingEnabled = false;
    if (alpha !== 1) ctx.globalAlpha = alpha;
    if (clip < 1) {
      const vis = Math.max(0.05, clip);
      blitPart(ctx, img, box.x0 * k, (box.y0 + bh * (1 - vis)) * k, bw * k, bh * vis * k, cam.snap(x), cam.snap(y + H * (1 - vis)), cam.snap(dw), cam.snap(H * vis));
    } else blitPart(ctx, img, box.x0 * k, box.y0 * k, bw * k, bh * k, cam.snap(x), cam.snap(y), cam.snap(dw), cam.snap(H));
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    return { x, y: clip < 1 ? y + H * (1 - clip) : y, w: dw, h: clip < 1 ? H * clip : H, bottom };
  }

  diamond(tx, ty, sw, sh, fill, stroke, lw = 2) {
    const { ctx, cam } = this;
    const a = cam.toScreen(tx, ty), b = cam.toScreen(tx + sw, ty), c = cam.toScreen(tx + sw, ty + sh), d = cam.toScreen(tx, ty + sh);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  ellipse(x, y, rx, ry, fill, stroke, lw = 2) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  // Direction a unit faces: the way it last walked, cut into eight 45° sectors on screen.
  // Snapshots step in small increments, so a step must be long enough to give a direction.
  // Attacks turn the figure to the sim's left/right facing, the target's side.
  heading(e) {
    if (e.hx === undefined) { e.hx = e.x; e.hy = e.y; e.dir = e.face < 0 ? 'w' : 'e'; }
    const dx = e.x - e.hx, dy = e.y - e.hy;
    if (e.anim === 1) {
      if (Math.hypot(dx, dy) >= 0.15) {
        const sx = dx - dy, sy = (dx + dy) / 2;
        e.dir = SECTORS[((Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) % 8) + 8) % 8];
        e.hx = e.x; e.hy = e.y;
      }
    } else {
      e.hx = e.x; e.hy = e.y;
      if (e.anim >= 2) e.dir = e.face < 0 ? 'w' : 'e';
    }
    return e.dir;
  }

  // Sprite key and mirror flag. Frame counts come from the loaded sprite set; walk speed
  // scales with the frame count so longer cycles look smoother instead of slower.
  unitFrame(e, now) {
    const sp = e.def.sprite;
    // RAF time can trail the snapshot time that set animStart; a negative t would pick frame 0.
    const t = Math.max(0, now - (e.animStart || 0)) / 1000;
    let base = sp, flip = e.face < 0;
    if (e.anim <= 1 && frameCount(`${sp}_s`, 'idle')) {
      const [v, m] = VIEW[this.heading(e)];
      // A view the sheet lacks falls back to the side view.
      if (v && frameCount(`${sp}_${v}`, e.anim === 1 ? 'walk' : 'idle')) { base = `${sp}_${v}`; flip = m; }
      else if (!v) flip = m;
    } else if (e.anim >= 2) this.heading(e);
    // Walk frames follow the ground covered (HerpDerp v6), so slowed units step slower.
    // Drawn (interpolated) position: the snapshot target jumps only when a snapshot arrives.
    const moved = e.wx === undefined ? 0 : Math.hypot(e.rx - e.wx, e.ry - e.wy);
    const fdt = e.wt === undefined ? 0 : Math.max(0, now - e.wt) / 1000;
    e.wx = e.rx; e.wy = e.ry; e.wt = now;
    if (e.walkP === undefined) e.walkP = (e.id * 0.618) % 1;
    if (e.anim === 1) {
      e.walkP = walkStride(e.walkP, moved, Math.min(0.1, fdt), e.def.speed || 2.4);
      const n = frameCount(base, 'walk') || 1;
      return [`${base}_walk${1 + (Math.floor(e.walkP * n) % n)}`, flip];
    }
    if (e.anim === 2) {
      const n = frameCount(sp, 'attack') || 1, cd = e.def.cd || 1;
      // Swing in the first 80 % of the cooldown, hold the last frame.
      return [`${sp}_attack${1 + Math.min(n - 1, Math.floor(((t % cd) / cd) * (n + 1)))}`, flip];
    }
    if (e.anim === 3 || e.anim === ANIM_BUILD) {
      // Workers swing the tool of the job (axe for wood, hammer for building); older sheets
      // without tool rows fall back to the attack swing.
      const job = e.anim === 3 ? 'chop' : 'build';
      const tool = frameCount(sp, job) ? job : 'attack';
      const n = frameCount(sp, tool) || 1;
      return [`${sp}_${tool}${1 + (Math.floor(t * n) % n)}`, flip];
    }
    const n = frameCount(base, 'idle');
    if (n > 1) return [`${base}_idle${1 + (Math.floor(t * 3 + (e.id % 7) * 0.37) % n)}`, flip];
    return [n ? `${base}_idle1` : `${sp}_idle`, flip];
  }

  // Workers inside a mine are hidden; while any is in, one of them swings a pickaxe at the
  // entrance so the mining reads (drawing only, it cannot be clicked or hit).
  drawMiner(m, now) {
    let u = null;
    for (const e of this.world.ents.values()) {
      if (e.kind === 'u' && e.anim === ANIM_INSIDE && Math.abs(e.rx - m.x) < m.size && Math.abs(e.ry - m.y) < m.size) { u = e; break; }
    }
    const sp = u && u.def.sprite;
    const n = sp ? frameCount(sp, 'mine') : 0;
    if (!n) return;
    const s = sprite(`${sp}_mine${1 + (Math.floor(now / 1000 * n) % n)}`);
    if (!s) return;
    const z = this.cam.zoom;
    const p = this.cam.toScreen(m.x + m.size * 0.5 + 0.15, m.y + m.size * 0.5 - 0.35);
    this.spriteDraw(s, p.x, p.y, (z / s.ss) * UNIT_SCALE * (u.def.scale || 1), true);
  }

  // Neutral camp: tent, fire and woodpile; owner flag; capture ring with progress.
  drawCamp(c, now) {
    const { cam, ctx } = this;
    const z = cam.zoom;
    const fog = this.fogged(c.tx, c.ty, c.size);
    let s = sprite('camp_tent');
    if (s) { if (fog) s = this.dark(s); c.screen = this.fitDraw(s, c.tx, c.ty, c.size, FIT.camp); }
    const fire = sprite(`campfire_${Math.floor(now / 120) % 5}`);
    const fp = cam.toScreen(c.x + 1.6, c.y + 0.6);
    if (fire && !fog) this.spriteDraw(fire, fp.x, fp.y, z * 0.5, false);
    let wp = sprite('camp_woodpile');
    if (wp) { if (fog) wp = this.dark(wp); const p = cam.toScreen(c.x - 0.4, c.y + 1.7); this.spriteDraw(wp, p.x, p.y, z * 0.4, false); }
    const top = c.screen ? c.screen.y : cam.toScreen(c.x, c.y).y - 40 * z;
    const mid = cam.toScreen(c.x, c.y);
    if (c.slot >= 0) this.campBanner(c, fog);
    if (fog) return;
    // Capture circle once the guards are gone.
    if (!c.guards) {
      const R = 3.5;
      ctx.save();
      ctx.setLineDash([6 * z, 6 * z]);
      this.ellipse(mid.x, mid.y, R * (TW / 2) * z * 1.41, R * (TH / 2) * z * 1.41, null, c.slot >= 0 ? this.world.colorOf(c.slot) : 'rgba(255,230,160,.55)', 1.5);
      ctx.restore();
      if (c.prog > 0 && c.capSlot >= 0) {
        const bw = 46 * z, x = mid.x - bw / 2, y = top - 8 * z;
        ctx.fillStyle = 'rgba(20,12,6,.8)'; ctx.fillRect(x - 1, y - 1, bw + 2, 7 * z + 2);
        ctx.fillStyle = this.world.colorOf(c.capSlot); ctx.fillRect(x, y, bw * Math.min(1, c.prog), 7 * z);
      }
    }
  }

  drawChest(t, now) {
    const { cam } = this;
    let s = sprite('chest');
    if (!s) return;
    const fog = this.fogged(Math.floor(t.x), Math.floor(t.y));
    if (fog) s = this.dark(s);
    const p = cam.toScreen(t.x, t.y);
    // Gentle bob and glint so a chest catches the eye.
    const bob = fog ? 0 : Math.sin(now / 400 + t.n) * 1.5 * cam.zoom;
    this.spriteDraw(s, p.x, p.y + 4 * cam.zoom + bob, cam.zoom * 0.55, t.n % 2 === 1);
    if (!fog && Math.floor(now / 900 + t.n) % 3 === 0) {
      const g = sprite(`fx_glint_${Math.floor(now / 110) % 4}`);
      if (g) this.spriteDraw(g, p.x + 6 * cam.zoom, p.y - 16 * cam.zoom, cam.zoom / g.ss, false);
    }
    t.screen = { x: p.x - 14 * cam.zoom, y: p.y - 24 * cam.zoom, w: 28 * cam.zoom, h: 28 * cam.zoom };
  }

  drawObjects(now, R, ui) {
    const { cam, world: w } = this;
    const z = cam.zoom, n = w.size;
    const list = [];
    const stumps = [];
    for (let y = R.y0; y <= R.y1; y++) {
      for (let x = R.x0; x <= R.x1; x++) {
        const i = w.treeAt[y * n + x];
        if (i < 0 || !w.explored[y * n + x]) continue;
        if (!w.treeAlive[i]) { stumps.push([x, y]); continue; }
        list.push({ d: x + y + 1, t: 'tree', x, y, k: w.map.trees[i][2], i });
      }
    }
    const inR = (x, y, pad = 4) => x >= R.x0 - pad && x <= R.x1 + pad && y >= R.y0 - pad && y <= R.y1 + pad;
    for (const m of w.mines.values()) if (m.seen && inR(m.x, m.y)) list.push({ d: m.tx + m.ty + m.size * 2 - 0.5, t: 'mine', e: m });
    for (const e of w.ents.values()) {
      if (!inR(e.rx, e.ry)) continue;
      if (e.kind === 'b') list.push({ d: e.tx + e.ty + e.size * 2 - 0.5, t: 'bld', e });
      // Inside a mine: not drawn, so also no ring, bar or click target.
      else if (e.anim !== ANIM_INSIDE) list.push({ d: e.rx + e.ry, t: 'unit', e });
    }
    for (const c of w.camps.values()) if (c.seen && inR(c.x, c.y)) list.push({ d: c.tx + c.ty + c.size * 2 - 0.5, t: 'camp', e: c });
    for (const tr of w.treasures.values()) if (!tr.taken && w.exploredAt(tr.x, tr.y) && inR(tr.x, tr.y)) list.push({ d: tr.x + tr.y - 0.2, t: 'chest', e: tr });
    for (const c of w.corpses) if (inR(c.x, c.y)) list.push({ d: c.x + c.y - 0.3, t: 'corpse', c });
    for (const r of w.ruins) if (inR(r.x, r.y)) list.push({ d: r.tx + r.ty + r.size - 1, t: 'ruin', r });
    list.sort((a, b) => a.d - b.d);
    // Stumps of felled trees lie flat on the ground: walkable, never picked.
    const st = sprite('stump');
    if (st) for (const [x, y] of stumps) this.fitDraw(this.fogged(x, y) ? this.dark(st) : st, x, y, 1, [0.42, -0.3]);
    // Footprints and rings go under everything.
    for (const o of list) if (o.t === 'unit') this.unitRing(o.e, ui);
    for (const o of list) if (o.t === 'bld' && ui.selected.has(o.e.id)) this.diamond(o.e.tx, o.e.ty, o.e.size, o.e.size, 'rgba(89,210,74,.15)', relColor(o.e), 2);
    this.drawn = [];
    for (const o of list) {
      if (o.t === 'tree') {
        let s = sprite(TREE_KEYS[o.k]);
        if (!s) continue;
        if (this.fogged(o.x, o.y)) s = this.dark(s);
        const r = this.fitDraw(s, o.x, o.y, 1, [o.k === 2 ? 1.05 : 1.35, -0.25]);
        this.drawn.push({ kind: 'tree', i: o.i, r });
      } else if (o.t === 'mine') {
        const m = o.e;
        let s = sprite(m.empty ? 'goldmine_empty' : 'goldmine');
        if (!s) continue;
        const fog = this.fogged(m.tx, m.ty, m.size);
        if (fog) s = this.dark(s);
        const k = m.emptyAt && !fog ? (now - m.emptyAt) / COLLAPSE_MS : 1;
        const r = k < 1 ? this.collapse(m, k) : this.fitDraw(s, m.tx, m.ty, m.size, FIT.mine);
        if (!fog && !m.empty) this.drawMiner(m, now);
        this.drawn.push({ kind: 'mine', e: m, r });
      } else if (o.t === 'bld') {
        const e = o.e;
        const site = !e.done && sprite(siteKey(e));
        const hurt = e.done && !e.ghost ? e.hp / e.def.hp : 1;
        let s = site || (hurt < DAMAGED && sprite(`dmg_${e.fac}_${e.type}`)) || sprite(e.def.sprite);
        if (!s) { this.diamond(e.tx, e.ty, e.size, e.size, '#777', '#000'); continue; }
        const fog = e.ghost || this.fogged(e.tx, e.ty, e.size);
        if (fog) s = this.dark(s);
        const r = this.fitDraw(s, e.tx, e.ty, e.size, FIT[e.type]);
        if (e.done) this.banner(e, r);
        if (hurt < DAMAGED && !fog) this.burn(e, r, hurt, now);
        e.screen = r;
        this.drawn.push({ kind: 'b', e, r, fog });
      } else if (o.t === 'unit') {
        const e = o.e;
        const [key, flip] = this.unitFrame(e, now);
        const s = sprite(key) || sprite(`${e.def.sprite}_idle`);
        const p = cam.toScreen(e.rx, e.ry);
        if (!s) { this.ellipse(p.x, p.y - 8, 6, 10, w.colorOf(e.slot)); continue; }
        const sc = (z / s.ss) * UNIT_SCALE * (e.def.scale || 1);
        this.spriteDraw(s, p.x, p.y, sc, flip);
        if (e.carry) {
          const c = sprite(e.carry === 1 ? 'coins' : 'woodpile');
          if (c) this.spriteDraw(c, p.x + 8 * z * e.face, p.y - 22 * z, (z / 2) * 0.5, false);
        }
        const hgt = (s.ay * sc) * 0.9;
        const hw = (e.role === 'siege' ? 22 : 14) * z * (e.def.scale || 1);
        const r = { x: p.x - hw, y: p.y - hgt, w: hw * 2, h: hgt + 4 * z };
        e.screen = r;
        this.drawn.push({ kind: 'u', e, r, s, px: p.x, py: p.y, sc, flip });
      } else if (o.t === 'camp') {
        this.drawCamp(o.e, now);
        this.drawn.push({ kind: 'camp', e: o.e, r: o.e.screen || { x: 0, y: 0, w: 0, h: 0 } });
      } else if (o.t === 'chest') {
        this.drawChest(o.e, now);
        this.drawn.push({ kind: 'chest', e: o.e, r: o.e.screen });
      } else if (o.t === 'corpse') {
        const c = o.c;
        const age = (now - c.t0) / 1000;
        const nd = frameCount(c.s, 'dead') || 4;
        const fr = Math.min(nd, 1 + Math.floor((age / 0.4) * nd)); // fall in 0.4 s (HerpDerp v6)
        const s = sprite(`${c.s}_dead${fr}`);
        if (s) {
          const p = cam.toScreen(c.x, c.y);
          this.spriteDraw(s, p.x, p.y, (z / s.ss) * UNIT_SCALE * (c.sc || 1), c.face < 0, age > 8 ? Math.max(0, 1 - (age - 8) / 4) : 1);
        }
      } else if (o.t === 'ruin') {
        const r = o.r;
        let s = sprite(`ruin_${r.fac}_${r.type}`);
        if (s && this.fogged(r.tx, r.ty, r.size)) s = this.dark(s);
        if (s) this.drawn.push({ kind: 'ruin', e: r, r: this.fitDraw(s, r.tx, r.ty, r.size, FIT[r.type]) });
        else this.diamond(r.tx, r.ty, r.size, r.size, 'rgba(40,30,20,.5)');
      }
    }
    this.xray();
    w.corpses = w.corpses.filter((c) => now - c.t0 < 12000);
    // A ruin stays until a new building takes its plot.
    w.ruins = w.ruins.filter((r) => !covered(w, r));
  }

  unitRing(e, ui) {
    const z = this.cam.zoom;
    const p = this.cam.toScreen(e.rx, e.ry);
    const rx = (e.role === 'siege' ? 22 : e.role === 'knight' ? 16 : 13) * z, ry = rx * 0.5;
    const col = this.world.colorOf(e.slot);
    if (ui.selected.has(e.id)) {
      this.ellipse(p.x, p.y, rx + 2, ry + 1, null, relColor(e), 2.5);
    }
    this.ctx.globalAlpha = 0.55;
    this.ellipse(p.x, p.y, rx, ry, null, col, 2);
    this.ctx.globalAlpha = 1;
  }

  // Exhausted mine caving in: the full mine shakes and sinks while the rubble fades in under dust.
  collapse(m, k) {
    const { ctx, cam } = this;
    const z = cam.zoom;
    const full = sprite('goldmine'), done = sprite('goldmine_empty');
    const shake = Math.sin(k * 90) * 2.5 * z * (1 - k);
    ctx.save();
    ctx.translate(shake, 0);
    let r = null;
    if (done) r = this.fitDraw(done, m.tx, m.ty, m.size, FIT.mine, 1, Math.min(1, k * 1.6));
    if (full && k < 0.7) {
      const fit = [FIT.mine[0], FIT.mine[1]];
      const q = this.fitDraw(full, m.tx, m.ty, m.size, fit, 1 - k * 0.9, 1 - k / 0.7);
      r = r || q;
    }
    ctx.restore();
    const c = cam.toScreen(m.x, m.y);
    // dust puffs drifting out of the cave-in
    for (let i = 0; i < 7; i++) {
      const smoke = sprite(`fx_smoke_${(i + Math.floor(k * 8)) % 4}`);
      if (!smoke) break;
      const a = (i / 7) * Math.PI * 2 + i;
      const d = (12 + 40 * k) * z;
      const sc = ((0.5 + 0.9 * k) * z * (0.7 + (i % 3) * 0.2)) / smoke.ss;
      this.spriteDraw(smoke, c.x + Math.cos(a) * d * 1.6, c.y + smoke.height * sc * 0.5 - 10 * z + Math.sin(a) * d * 0.6 - 14 * k * z, sc, i % 2 === 1, 0.7 * (1 - k));
    }
    return r;
  }

  // Team-coloured pennant on every building, so owners read at a glance.
  banner(e, r) {
    const z = this.cam.zoom;
    const x = r.x + r.w * 0.12, y = r.y + r.h * 0.15 + 26 * z * 0.8;
    this.pennant(x, y, this.world.colorOf(e.slot), z * 0.8, false, true, e.fac);
  }

  // Pixel pennant (scripts/pixel-sprites.py) standing on (x, y): pole, cloth in the player's colour,
  // optionally the faction sign on it. k = screen pixels per art pixel; left streams the cloth left.
  pennant(x, y, col, k, left, pole = true, fac = null) {
    const f = Math.floor(performance.now() / 260) % 3;
    const p = sprite(`pennant_${f}`), cl = this.clothTinted(`pennantCloth_${f}`, col);
    if (!p || !cl) return;
    const sc = k / p.ss;
    if (pole) this.spriteDraw(p, x, y, sc, left);
    this.spriteDraw(cl, x, y, sc, left);
    const sign = fac && sprite(`sign_${fac}`);
    if (sign) {
      const dir = left ? -1 : 1;
      this.spriteDraw(sign, x + dir * 8 * k, y - 20 * k, sc * 0.8, false);
    }
  }

  // Copy of a sprite with its light pixels tinted (multiply), keeping the ink outline; cached.
  // Named apart from tinted(): a second method of the same name silently replaced the preview tint.
  clothTinted(key, col) {
    const s = sprite(key);
    if (!s) return null;
    s.tints ||= new Map();
    let c = s.tints.get(col);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const x = c.getContext('2d');
    blit(x, s, 0, 0);
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = col;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'destination-in';
    blit(x, s, 0, 0);
    Object.assign(c, { ss: s.ss, ax: s.ax, ay: s.ay });
    s.tints.set(col, c);
    return c;
  }

  drawEffects(now) {
    const { cam, world: w } = this;
    const z = cam.zoom;
    const keep = [];
    for (const f of w.effects) {
      const k = (now - f.t0) / f.dur;
      if (k >= 1) continue;
      keep.push(f);
      if (!w.visibleAt(f.x, f.y) && !(f.x0 !== undefined && w.visibleAt(f.x0, f.y0))) continue;
      if (f.k === 'arrow' || f.k === 'boulder' || f.k === 'cannonball') {
        const x = f.x0 + (f.x - f.x0) * k, y = f.y0 + (f.y - f.y0) * k;
        const dist = Math.hypot(f.x - f.x0, f.y - f.y0);
        const arc = (f.k === 'boulder' ? 0.35 : f.k === 'cannonball' ? 0.18 : 0.12) * dist * 32 * z;
        const lift = 18 * z + Math.sin(k * Math.PI) * arc;
        const p = cam.toScreen(x, y);
        const p2 = cam.toScreen(f.x, f.y), p1 = cam.toScreen(f.x0, f.y0);
        const vy = (p2.y - p1.y) - Math.cos(k * Math.PI) * Math.PI * arc;
        const ang = Math.atan2(vy, p2.x - p1.x);
        const s = sprite(f.k === 'arrow' ? 'proj_arrow_0' : `proj_${f.k}_${Math.floor(k * 8) % 4}`);
        // Muzzle smoke where the cannon fired, fading over the first part of the flight.
        const sm = f.k === 'cannonball' && sprite(`fx_smoke_${Math.min(3, Math.floor(k * 6))}`);
        if (sm && k < 0.66 && w.visibleAt(f.x0, f.y0)) { const p0 = cam.toScreen(f.x0, f.y0); this.spriteDraw(sm, p0.x, p0.y - 14 * z, z * 0.5, false, 1 - k * 1.2); }
        if (s) {
          this.ctx.save();
          this.ctx.translate(p.x, p.y - lift);
          if (f.k === 'arrow') this.ctx.rotate(ang);
          const sc = z * 0.45;
          blit(this.ctx, s, -s.width * sc / 2, -s.height * sc / 2, s.width * sc, s.height * sc);
          this.ctx.restore();
        }
      } else {
        if (f.k === 'loot') {
          const p = cam.toScreen(f.x, f.y);
          const { ctx } = this;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - k);
          // the HUD's readable sans face, also on the field (LOR-32)
          ctx.font = `700 ${Math.round(15 * Math.max(0.8, z))}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#1a0f06';
          const txt = `+${f.amt}`;
          const ty = p.y - 30 * z - k * 30 * z;
          ctx.strokeText(txt, p.x - 8 * z, ty);
          ctx.fillStyle = f.k2 === 'wood' ? '#e2bd84' : '#ffd84a';
          ctx.fillText(txt, p.x - 8 * z, ty);
          const ic = sprite(f.k2 === 'wood' ? 'woodpile' : 'coins');
          if (ic) this.spriteDraw(ic, p.x + 20 * z, ty + 4 * z, z * 0.35, false);
          ctx.restore();
          continue;
        }
        const key = f.k === 'heal' || f.k === 'camp' ? 'fx_heal' : f.k === 'boom' ? 'fx_meteorHit' : f.k === 'hit' ? 'fx_smash' : null;
        if (key) {
          const s = sprite(`${key}_${Math.min(4, Math.floor(k * 5))}`);
          if (s) {
            const p = cam.toScreen(f.x, f.y);
            const sc = (z / 2) * (f.k === 'boom' ? 0.8 * (f.big ? f.big * 0.6 : 1) : 0.5);
            blit(this.ctx, s, p.x - s.width * sc / 2, p.y - s.height * sc * 0.7, s.width * sc, s.height * sc);
          }
        }
      }
    }
    w.effects = keep;
  }

  drawFog() {
    const { ctx, world: w } = this;
    const n = w.size;
    if (this.fogDrawn !== w.fogVersion) {
      const d = this.fogImg.data;
      const m = n + 2;
      for (let y = 0; y < m; y++) {
        for (let x = 0; x < m; x++) {
          const o = (y * m + x) * 4;
          d[o] = 13; d[o + 1] = 10; d[o + 2] = 6;
          if (x === 0 || y === 0 || x === m - 1 || y === m - 1) { d[o + 3] = 255; continue; }
          const i = (y - 1) * n + (x - 1);
          d[o + 3] = w.vis[i] ? 0 : w.explored[i] ? 125 : 255;
        }
      }
      this.fogCtx.putImageData(this.fogImg, 0, 0);
      this.fogDrawn = w.fogVersion;
    }
    ctx.save();
    this.isoTransform(ctx, this.cam.dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, -1, -1);
    ctx.restore();
    ctx.setTransform(this.cam.dpr, 0, 0, this.cam.dpr, 0, 0);
  }

  // Control group digit left of the health bar: dark plate, parchment 5x7 pixel glyph.
  groupBadge(right, cy, n, z) {
    const { ctx } = this;
    const S = z >= 1.5 ? 2 : 1;
    const w = 5 * S + 4, h = 7 * S + 4;
    const x0 = right - w - 1, y0 = Math.round(cy - h / 2);
    ctx.fillStyle = '#2b1a0e';
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = '#fff1c2';
    const bits = GLYPH[String(n)];
    for (let p = 0; p < 35; p++) if (bits[p] === '1') ctx.fillRect(x0 + 2 + (p % 5) * S, y0 + 2 + Math.floor(p / 5) * S, S, S);
  }

  drawOverlay(now, ui) {
    const { ctx, cam, world: w } = this;
    const z = cam.zoom;
    // Health bars coloured by relation (own/ally/enemy). Units always show one so
    // ownership reads at a glance; buildings only when selected, damaged or unfinished.
    const group = groupIndex(ui.groups);
    for (const d of this.drawn) {
      const e = d.e;
      if (!e || (d.kind !== 'u' && d.kind !== 'b')) continue;
      if (d.kind === 'u' && !w.visibleAt(e.rx, e.ry) && !e.ally) continue;
      const max = e.def.hp;
      const sel = ui.selected.has(e.id);
      if (d.kind === 'b' && !sel && e.hp >= max && e.done) continue;
      const bw = d.kind === 'u' ? 30 * z : Math.min(120, d.r.w * 0.5);
      const x = (d.kind === 'u' ? cam.toScreen(e.rx, e.ry).x : d.r.x + d.r.w / 2) - bw / 2;
      const y = d.r.y - 7;
      ctx.fillStyle = '#2b1a0e';
      ctx.fillRect(Math.round(x - 1), Math.round(y - 1), Math.round(bw + 2), 6);
      const k = Math.max(0, Math.min(1, e.hp / max));
      ctx.fillStyle = relColor(e);
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(bw * k), 4);
      const g = e.own ? group.get(e.id) : undefined;
      if (g != null) this.groupBadge(Math.round(x - 1), Math.round(y + 2), g, z);
      // Hammer and saw over workers sent to repair, centred above the bar.
      if (d.kind === 'u' && e.own && e.order === 'repair') {
        const ic = sprite('icon_repair');
        if (ic) this.spriteDraw(ic, x + bw / 2, y - 2 - (e.anim === 3 || e.anim === ANIM_BUILD ? Math.abs(Math.sin(now / 160)) * 2 : 0), Math.max(0.3, 0.34 * z), false);
      }
      if (d.kind === 'b' && !e.done) {
        ctx.fillStyle = '#2b1a0e';
        ctx.fillRect(Math.round(x - 1), Math.round(y + 5), Math.round(bw + 2), 5);
        ctx.fillStyle = '#ffd43a';
        ctx.fillRect(Math.round(x), Math.round(y + 6), Math.round(bw * e.progress), 3);
      }
    }
    // Rally points of selected own buildings.
    for (const id of ui.selected) {
      const e = w.ents.get(id);
      if (!e || e.kind !== 'b' || !e.own || !e.rally) continue;
      const a = cam.toScreen(e.x, e.y), b = cam.toScreen(e.rally[0], e.rally[1]);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,241,194,.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
      this.flag(b.x, b.y, w.colorOf(e.slot));
    }
    // Command markers.
    this.marks = this.marks.filter((m) => now - m.t0 < 600);
    for (const m of this.marks) {
      const k = (now - m.t0) / 600;
      const p = cam.toScreen(m.x, m.y);
      ctx.globalAlpha = 1 - k;
      this.ellipse(p.x, p.y, (14 - 8 * k) * z, (7 - 4 * k) * z, null, m.c, 3);
      ctx.globalAlpha = 1;
    }
    // Placement preview.
    if (ui.placing) {
      const { type, tx, ty, fac } = ui.placing;
      const def = BUILDINGS[fac][type];
      for (let y = ty; y < ty + def.size; y++) {
        for (let x = tx; x < tx + def.size; x++) {
          const ok = x >= 0 && y >= 0 && x < w.size && y < w.size && w.tileFree(x, y);
          this.diamond(x, y, 1, 1, ok ? 'rgba(89,210,74,.35)' : 'rgba(255,90,60,.45)', null);
        }
      }
      // Whole ghost tinted green when the spot is free, red when blocked.
      const ok = w.buildable(type, tx, ty, def.size);
      const s = sprite(def.sprite);
      if (s) this.fitDraw(this.tinted(s, ok), tx, ty, def.size, FIT[type], 1, 0.7);
    }
    // Selection rectangle.
    if (ui.drag) {
      const { x0, y0, x1, y1 } = ui.drag;
      ctx.strokeStyle = '#59d24a';
      ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(89,210,74,.12)';
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }

  // Captured camp: the owner's faction banner beside the tent, a player-colour pennant on top.
  campBanner(c, fog) {
    const { cam } = this;
    const z = cam.zoom;
    const owner = [...this.world.players.values()].find((p) => p.slot === c.slot);
    let s = owner && sprite(`banner_${owner.fac}`);
    const p = cam.toScreen(c.x + 1.15, c.y - 0.55);
    if (!s) { this.flag(p.x, p.y, this.world.colorOf(c.slot)); return; }
    if (fog) s = this.dark(s);
    const sc = z * 0.9;
    this.spriteDraw(s, p.x, p.y, sc, false);
    // Pennant streams left from the pole top (its cloth starts 25.5 art px above the pole foot);
    // the faction cloth hangs to the right.
    const px = Math.round(p.x - 1 * sc), py = Math.round(p.y - (s.ay - 8) * sc);
    this.pennant(px, py + 25.5 * 0.75 * z, this.world.colorOf(c.slot), 0.75 * z, true, false);
  }

  flag(x, y, col) {
    this.pennant(x, y, col, 0.85, false);
  }

  mark(x, y, c) {
    this.marks.push({ x, y, c, t0: performance.now() });
  }

  // Top-most thing under a screen point: units, then buildings, then mines and trees.
  pick(sx, sy) {
    const w = this.world;
    const hit = (r) => sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h;
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (d.kind === 'u' && hit(d.r) && (d.e.ally || w.visibleAt(d.e.rx, d.e.ry))) return d;
    }
    const wp = this.cam.toWorld(sx, sy);
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (d.kind === 'b' || d.kind === 'mine' || d.kind === 'ruin') {
        const e = d.e;
        if (wp.x >= e.tx && wp.x < e.tx + e.size && wp.y >= e.ty && wp.y < e.ty + e.size) return d;
      }
    }
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if ((d.kind === 'b' || d.kind === 'mine') && hit({ x: d.r.x + d.r.w * 0.15, y: d.r.y + d.r.h * 0.3, w: d.r.w * 0.7, h: d.r.h * 0.7 })) return d;
    }
    const tx = Math.floor(wp.x), ty = Math.floor(wp.y);
    if (tx >= 0 && ty >= 0 && tx < w.size && ty < w.size) {
      const ti = w.treeAt[ty * w.size + tx];
      if (ti >= 0 && w.treeAlive[ti] && w.explored[ty * w.size + tx]) return { kind: 'tree', i: ti };
    }
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (d.kind === 'tree' && hit({ x: d.r.x + d.r.w * 0.25, y: d.r.y, w: d.r.w * 0.5, h: d.r.h })) return d;
    }
    return null;
  }
}
