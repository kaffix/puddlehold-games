// Wall tiles put together from painted pictures (worldart.ts): textures skewed onto the iso
// faces, painted merlons and fence panels, Siege rock sprites. Everything that used to be drawn
// with paths (stone blocks, gates, levers, plates, spikes, ice, banners, crates, stakes) is now a
// sprite: the Siege atlas, the painted pieces or the pixel pieces of pixelart.ts. Each tile is
// composed once per pixel scale into a cached canvas; the ink lines on open wall edges and the
// shade of dark walls are drawn there on top of the pictures.

import type { WallKind } from "./map";
import { drawSprite, sprite, type Sprite } from "./assets";

export const OUT = "#2b1a0e";

type Pt = [number, number];
const cache = new Map<string, { c: HTMLCanvasElement; ox: number; oy: number }>();

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function poly(ctx: CanvasRenderingContext2D, pts: Pt[], fill: string | null, lw: number, stroke = OUT) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

function line(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, lw: number, col = OUT) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.lineWidth = lw;
  ctx.strokeStyle = col;
  ctx.lineCap = "round";
  ctx.stroke();
}

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Returns a cached drawing; (ox, oy) is where the tile's north corner sits in the canvas.
 * Coordinates inside `draw` are iso px at zoom 1 with the north corner at (0, 0).
 */
export function cached(key: string, scale: number, w: number, h: number, ox: number, oy: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const k = `${key}@${scale}`;
  let e = cache.get(k);
  if (!e) {
    const c = canvas(w * scale, h * scale);
    const ctx = c.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.translate(ox, oy);
    draw(ctx);
    e = { c, ox: ox * scale, oy: oy * scale };
    cache.set(k, e);
  }
  return e;
}

export function clearPropCache() {
  cache.clear();
}

// Tile corners relative to the north corner.
const N: Pt = [0, 0];
const E: Pt = [32, 16];
const S: Pt = [0, 32];
const W: Pt = [-32, 16];
const up = (p: Pt, h: number): Pt => [p[0], p[1] - h];

const WALL_H: Record<WallKind, number> = { stone: 44, rock: 38, palisade: 46, cracked: 44, hedge: 28, sandstone: 44, bamboo: 46, plaster: 44 };

/** Stone palettes: castle grey, desert sandstone and the white plaster walls of the Shogunate. */
export type StonePal = "grey" | "sand" | "plaster";

export function wallHeight(kind: WallKind) {
  return WALL_H[kind];
}

/** An empty prop: what a tile shows for the frames before its pictures have loaded. */
export function blank(scale: number) {
  return cached("blank", scale, 1, 1, 0, 0, () => undefined);
}

function lerp(a: Pt, b: Pt, f: number): Pt {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Leafy moss clump like on the Siege rock sprite. */
// Neighbour bits for a wall tile: which sides touch another wall of the same kind.
export const NB_BACK = 1; // (x, y-1): top edge N-E
export const NB_RIGHT = 2; // (x+1, y): right face S-E
export const NB_FRONT = 4; // (x, y+1): left face W-S
export const NB_LEFT = 8; // (x-1, y): top edge W-N

/** Castle wall tile: faces only where open, inked outline only along open edges, merlons on top. */
/**
 * Draws `img` onto the parallelogram with top-left p0, top-right p1 and bottom-left p3 (the
 * painted wall surfaces, art/gpt-raid/decor), clipped to it. `shade` darkens it (0..1).
 */
export function texQuad(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, p0: Pt, p1: Pt, p3: Pt, shade = 0, sx = 0, sw = img.width, sy = 0, sh = img.height, bleed = 0) {
  if (bleed) {
    // Widen the quad (and its image slice) along its length so neighbours overlap: no seam.
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d: Pt = [((p1[0] - p0[0]) / len) * bleed, ((p1[1] - p0[1]) / len) * bleed];
    const ds = (bleed / len) * sw;
    return texQuad(ctx, img, [p0[0] - d[0], p0[1] - d[1]], [p1[0] + d[0], p1[1] + d[1]], [p3[0] - d[0], p3[1] - d[1]], shade, sx - ds, sw + 2 * ds, sy, sh);
  }
  const p2: Pt = [p1[0] + p3[0] - p0[0], p1[1] + p3[1] - p0[1]];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.lineTo(p2[0], p2[1]);
  ctx.lineTo(p3[0], p3[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform((p1[0] - p0[0]) / sw, (p1[1] - p0[1]) / sw, (p3[0] - p0[0]) / sh, (p3[1] - p0[1]) / sh, p0[0], p0[1]);
  ctx.imageSmoothingQuality = "high";
  // A hair larger than the quad so no seam shows at the clip edge.
  ctx.drawImage(img, sx, sy, sw, sh, -0.5, -0.5, sw + 1, sh + 1);
  ctx.restore();
  if (shade > 0) poly(ctx, [p0, p1, p2, p3], `rgba(20,12,6,${shade})`, 0);
}

type WallTex = { face: HTMLImageElement; top: HTMLImageElement; key: string; full?: boolean; merlon?: Sprite };

/** Painted wall block (sandstone, tomb stone, palace plaster, castle stone, hedge): ChatGPT
 * surfaces skewed onto the block faces, light from the left like the HerpDerp sprites. */
function texturedBlock(ctx: CanvasRenderingContext2D, nb: number, variant: number, H: number, tex: WallTex, crenel: boolean, dark: boolean, beam: boolean) {
  // Neighbouring blocks show different halves of the surface; a `full` face (tower with a window) shows all of it.
  const half = tex.full ? 0 : (variant % 2) * 0.5;
  const fw = tex.full ? tex.face.width : tex.face.width / 2;
  if (!(nb & NB_FRONT)) {
    texQuad(ctx, tex.face, up(W, H), up(S, H), W, dark ? 0.45 : 0, half * tex.face.width, fw);
    poly(ctx, [W, S, up(S, H), up(W, H)], null, 2.8);
  }
  if (!(nb & NB_RIGHT)) {
    texQuad(ctx, tex.face, up(S, H), up(E, H), S, dark ? 0.6 : 0.22, tex.full ? 0 : (0.5 - half) * tex.face.width, fw);
    poly(ctx, [S, E, up(E, H), up(S, H)], null, 2.8);
  }
  const tN = up(N, H);
  const tE = up(E, H);
  const tS = up(S, H);
  const tW = up(W, H);
  texQuad(ctx, tex.top, tN, tE, tW, dark ? 0.4 : 0);
  if (beam) {
    for (const [a, b, bit] of [[W, S, NB_FRONT], [S, E, NB_RIGHT]] as [Pt, Pt, number][]) {
      if (nb & bit) continue;
      poly(ctx, [up(a, H - 6), up(b, H - 6), up(b, H - 1), up(a, H - 1)], "#3a2a1e", 1.5);
    }
  }
  const edges: [Pt, Pt, number][] = [[tN, tE, NB_BACK], [tE, tS, NB_RIGHT], [tS, tW, NB_FRONT], [tW, tN, NB_LEFT]];
  if (tex.merlon) {
    for (const [a, b, bit] of edges) if (!(nb & bit)) line(ctx, a, b, 2.8, OUT);
    if (!crenel) return;
    // Painted merlons along the open edges, back edges first so the front ones overlap them.
    const m = tex.merlon;
    const k = 15 / (m.w / m.ss);
    for (const [a, b, bit] of [edges[3], edges[0], edges[1], edges[2]]) {
      if (nb & bit) continue;
      for (const f of [0.25, 0.75]) {
        const p = lerp(a, b, f);
        drawSprite(ctx, m, p[0], p[1] + 2, k);
      }
    }
    return;
  }
  for (const [a, b, bit] of edges) {
    if (nb & bit) continue;
    line(ctx, a, b, 2.8, OUT);
    if (!crenel) continue;
    // Merlons from the same painted stone.
    for (const f of [0.12, 0.62]) {
      const p0 = lerp(a, b, f);
      const p1 = lerp(a, b, f + 0.26);
      const mh = 10;
      const d: Pt = [(N[0] - W[0]) * 0.12, (N[1] - W[1]) * 0.12 - 1];
      texQuad(ctx, tex.face, up(p0, mh), up(p1, mh), p0, dark ? 0.45 : 0.08, 0, tex.face.width / 4);
      poly(ctx, [p0, p1, up(p1, mh), up(p0, mh)], null, 2.2);
      const q0 = up(p0, mh);
      const q1 = up(p1, mh);
      texQuad(ctx, tex.top, q0, q1, [q0[0] + d[0], q0[1] + d[1]], dark ? 0.4 : 0, 0, tex.top.width / 4);
      poly(ctx, [q0, q1, [q1[0] + d[0], q1[1] + d[1]], [q0[0] + d[0], q0[1] + d[1]]], null, 2.2);
    }
  }
}

/** Concept 2 wall surfaces (art/gpt-raid/decor wall2): front strips two tiles long with the
 * crest above the face, a top texture two tiles wide, face and total height in world px. */
/** Strip images carry W2_PAD px of wrap-around on both ends, so a slice can bleed past its end. */
export const W2_PAD = 8;
type Img = HTMLCanvasElement;
export type Wall2Tex = { l: Img; r: Img; top: Img; h: number; ht: number; key: string; flat: boolean };

/** Source x and width of half p (0 or 1) of a padded strip, share f0..f1 of that half. */
export function w2Half(img: Img, p: number, f0 = 0, f1 = 1): [number, number] {
  const w = (img.width - 2 * W2_PAD) / 2;
  return [W2_PAD + (p + f0) * w, (f1 - f0) * w];
}

/**
 * Wall block of the painted concept 2 walls: the painted wall front stands on each open front
 * face, the crest alone on open back edges. Copies alternate the two halves of the strip by
 * tile parity (px, py), so a run of tiles shows the painted wall without seams. `hide` drops
 * front faces that a gate covers.
 */
export function wall2Tile(nb: number, px: number, py: number, scale: number, t: Wall2Tex, dark: boolean, hide = 0) {
  return cached(`wall2:${t.key}:${nb}:${px}:${py}:${dark}:${hide}`, scale, 110, 170, 55, 140, (ctx) => {
    const { h: H, ht: HT } = t;
    const half = w2Half;
    const tN = up(N, H), tE = up(E, H), tS = up(S, H), tW = up(W, H);
    texQuad(ctx, t.top, tN, tE, tW, dark ? 0.45 : 0.04, ...half(t.top, px));
    // Back edges: only inked; merlons there read as a second wall row.
    if (!(nb & NB_LEFT)) line(ctx, tW, tN, 2.4, OUT);
    if (!(nb & NB_BACK)) line(ctx, tN, tE, 2.4, OUT);
    const left = !(nb & NB_FRONT) && !(hide & NB_FRONT);
    const right = !(nb & NB_RIGHT) && !(hide & NB_RIGHT);
    if (right) texQuad(ctx, t.r, up(S, HT), up(E, HT), S, dark ? 0.55 : 0.14, ...half(t.r, py), 0, t.r.height, 0.8);
    if (left) texQuad(ctx, t.l, up(W, HT), up(S, HT), W, dark ? 0.45 : 0, ...half(t.l, px), 0, t.l.height, 0.8);
    // Inked corners where a face ends.
    if (left && !(nb & NB_LEFT)) line(ctx, W, tW, 2.6, OUT);
    if ((left || right) && !(nb & NB_FRONT) && !(nb & NB_RIGHT)) line(ctx, S, tS, 2.6, OUT);
    if (right && !(nb & NB_BACK)) line(ctx, E, tE, 2.6, OUT);
  });
}

/** Hedge (or any plain block) with painted surfaces; joins its neighbours like stone walls. */
export function texWallTile(kind: WallKind, nb: number, variant: number, scale: number, tex: WallTex) {
  return cached(`texwall:${kind}:${nb}:${variant}:${tex.key}`, scale, 80, 120, 40, 80, (ctx) => texturedBlock(ctx, nb, variant, WALL_H[kind], tex, false, false, false));
}

export function stoneTile(nb: number, variant: number, scale: number, dark: boolean, crenel: boolean, pal: StonePal = "grey", tex: WallTex | null = null) {
  // Painted faces carry their own eave or cornice. Without the pictures (not loaded yet) nothing is drawn.
  if (!tex) return blank(scale);
  return cached(`stone2:${nb}:${variant}:${dark}:${crenel}:${pal}:${tex.key}`, scale, 80, 120, 40, 80, (ctx) => texturedBlock(ctx, nb, variant, WALL_H.stone, tex, crenel, dark, false));
}

const sandyCache = new Map<string, Sprite>();

/**
 * The rock sprite with its moss turned to dry sandstone, for desert borders: green pixels take
 * a sand tone of the same brightness, everything else stays as drawn.
 */
function sandy(key: string): Sprite | null {
  const hit = sandyCache.get(key);
  if (hit) return hit;
  const s = sprite(key);
  if (!s) return null;
  const c = document.createElement("canvas");
  c.width = s.w;
  c.height = s.h;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, 0, 0, s.w, s.h);
  const img = ctx.getImageData(0, 0, s.w, s.h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (d[i + 3] === 0 || g <= r + 8 || g <= b + 8) continue;
    const l = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
    d[i] = Math.min(255, 70 + l * 200);
    d[i + 1] = Math.min(255, 50 + l * 170);
    d[i + 2] = Math.min(255, 25 + l * 110);
  }
  ctx.putImageData(img, 0, 0);
  const out: Sprite = { ...s, sheet: c, sx: 0, sy: 0 };
  sandyCache.set(key, out);
  return out;
}

/**
 * Border tile from HerpDerp sprites. `mode` 0 = rocks, 1 = forest, 2 = rocks with a tree or bush,
 * chosen per tile from a smooth noise so the border mixes patches of rock and woodland.
 * Null until the world atlas is loaded.
 */
export function hdRockTile(nb: number, variant: number, scale: number, mode: 0 | 1 | 2, sand = false, rocks: [Sprite, Sprite] | null = null) {
  // `rocks`: painted sandstone or basalt (worldart.ts); until then sand-tinted Siege rocks.
  const rk = rocks ? rocks[0] : sand ? sandy("rock") : sprite("rock");
  const bd = rocks ? rocks[1] : sand ? sandy("boulder") : sprite("boulder");
  const trees = [sprite("oak"), sprite("pine"), sprite("oak2"), sprite("pine")];
  const bushes = [sprite("bush"), sprite("bush2")];
  if (!rk || !bd || trees.some((t) => !t) || bushes.some((t) => !t)) return null;
  return cached(`hdrock3:${nb}:${variant}:${mode}:${sand}:${rocks ? "art" : ""}`, scale, 120, 170, 60, 130, (ctx) => {
    const r = (i: number) => hash(variant * 11 + nb * 3 + mode, i);
    poly(ctx, [N, E, S, W], mode === 1 ? "#2f5a1f" : sand ? "#b08a50" : "#5c5544", 0);
    if (mode === 1) {
      // Woodland: a tree, sometimes a bush or boulder at the open front.
      if (nb & NB_BACK && r(1) < 0.5) drawSprite(ctx, bushes[r(2) < 0.5 ? 0 : 1]!, (r(3) - 0.5) * 24, 12, 0.6, r(4) < 0.5);
      drawSprite(ctx, trees[variant % 4]!, (r(5) - 0.5) * 14, 24 + (r(6) - 0.5) * 6, 0.8 + r(7) * 0.2, r(8) < 0.5);
      if (!(nb & NB_FRONT) && r(9) < 0.6) {
        if (r(10) < 0.5) drawSprite(ctx, bushes[r(11) < 0.5 ? 0 : 1]!, -10 + r(12) * 20, 32, 0.55 + r(13) * 0.15, r(14) < 0.5);
        else drawSprite(ctx, bd, -12 + r(12) * 16, 32, 0.65, r(14) < 0.5);
      }
      return;
    }
    if (nb & NB_BACK && r(1) < 0.6) drawSprite(ctx, bd, (r(2) - 0.5) * 20, 10, 0.95 + r(3) * 0.3, r(4) < 0.5);
    if (mode === 2 && r(15) < 0.55) {
      // A tree growing out of the rocks behind the main rock.
      drawSprite(ctx, trees[(variant + 1) % 4]!, (r(16) - 0.5) * 18, 14, 0.7 + r(17) * 0.15, r(18) < 0.5);
    }
    drawSprite(ctx, rk, (r(5) - 0.5) * 10, 27 + (r(6) - 0.5) * 4, 1.05 + r(7) * 0.25, variant % 2 === 1);
    if (!(nb & NB_FRONT) && r(8) < 0.55) {
      if (mode === 2 && r(19) < 0.5) drawSprite(ctx, bushes[r(20) < 0.5 ? 0 : 1]!, -12 + r(9) * 16, 33, 0.5, r(11) < 0.5);
      else drawSprite(ctx, bd, -14 + r(9) * 8, 32, 0.6 + r(10) * 0.2, r(11) < 0.5);
    }
  });
}

/** Push crate from the HerpDerp crate sprite. Null until the world atlas is loaded. */
export function hdCrate(scale: number) {
  const cr = sprite("crate");
  if (!cr) return null;
  return cached("hdcrate", scale, 90, 110, 45, 70, (ctx) => {
    ctx.beginPath();
    ctx.ellipse(0, 26, 24, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fill();
    drawSprite(ctx, cr, 0, 28, 1.75);
  });
}

/** Painted fence: the ChatGPT panel (palisade or bamboo) stood up along each run from the tile
 * centre to its neighbours, back runs first. Same runs as the drawn stakes below. */
const outlined = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

/** The panel with a dark HerpDerp outline, so the fence reads against grass, rock and trees. */
function outlinePanel(img: HTMLImageElement) {
  let c = outlined.get(img);
  if (c) return c;
  const P = 4;
  c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height + 2 * P;
  const g = c.getContext("2d")!;
  for (let a = 0; a < 16; a++) g.drawImage(img, Math.cos((a * Math.PI) / 8) * P, P + Math.sin((a * Math.PI) / 8) * P);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "#2a1a0c";
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-over";
  g.drawImage(img, 0, P);
  outlined.set(img, c);
  return c;
}

function paintedFence(ctx: CanvasRenderingContext2D, nb: number, diag: number, variant: number, img: HTMLImageElement, H: number) {
  const panel = outlinePanel(img);
  const C: Pt = [0, 16];
  const ends: Pt[] = [];
  if (nb & NB_BACK) ends.push([16, 8]);
  if (nb & NB_LEFT) ends.push([-16, 8]);
  if (nb & NB_RIGHT) ends.push([16, 24]);
  if (nb & NB_FRONT) ends.push([-16, 24]);
  if (diag & 1) ends.push([32, 16]);
  if (diag & 2) ends.push([0, 32]);
  if (diag & 4) ends.push([-32, 16]);
  if (diag & 8) ends.push([0, 0]);
  const runs: [Pt, Pt][] = ends.length ? ends.map((e) => [C, e] as [Pt, Pt]) : [[[-9, 11.5], [9, 20.5]]];
  ctx.beginPath();
  ctx.ellipse(0, 18, 20, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(40,20,5,.25)";
  ctx.fill();
  // One panel covers PANEL world px of fence; each run shows its own slice of it.
  const PANEL = 90;
  runs.sort((a, b) => a[1][1] - b[1][1]);
  for (const [a, b] of runs) {
    const len = Math.hypot(b[0] - a[0], (b[1] - a[1]) * 2);
    const sw = Math.min(panel.width, (panel.width * len) / PANEL);
    const sx = ((variant * 37 + Math.round(b[0] + b[1])) % 3) * ((panel.width - sw) / 2);
    // Left to right on screen so the panel is never mirrored.
    const [l, r] = a[0] <= b[0] ? [a, b] : [b, a];
    const shade = (r[1] - l[1]) * (r[0] - l[0]) > 0 ? 0.28 : 0;
    texQuad(ctx, panel, up(l, H), up(r, H), l, shade, sx, sw);
  }
}

export function palisadeTile(nb: number, diag: number, variant: number, scale: number, bamboo = false, panel: HTMLImageElement | null = null) {
  // The fence panel is a picture; until it has loaded nothing stands there.
  if (!panel) return blank(scale);
  return cached(`hdpal:${nb}:${diag}:${variant}:${bamboo}:art`, scale, 110, 130, 55, 92, (ctx) => paintedFence(ctx, nb, diag, variant, panel, bamboo ? 50 : 46));
}
