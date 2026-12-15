/* Texture factory. Figures, buildings, trees, rocks, ground tiles and most projectiles come from
   the HerpDerp sprite sheet (cartoony doodle art with dark ink outlines, taken over from Feudal
   Siege, see herpderp/README.md); tower plinths, palms (dried bushes), reeds and banks are
   recoloured sprites of the same sheet. Everything is packed into one main atlas and one atlas per biome.
   All frames are SS times the world scale; BoardScene shows them at 1/SS, so the board stays
   sharp when the camera zooms in on high-density phone screens. */
import type Phaser from 'phaser';
import { ALL_TOWERS, CREEPS, figOf, type HeroKind, type TowerKind } from '../logic/config';
import { BIOMES, frozen, type Biome } from '../logic/map';
import { rngFrom } from '../logic/rng';
import sheetUrl from './herpderp/sprites.webp';
import sheet2Url from './herpderp/sprites2.webp';
import sheet from './herpderp/sprites.json';

/** Cell size in world pixels */
export const CS = 80;
/** Texture supersampling: frames are painted at SS x world scale */
export const SS = 3;
const U = CS * SS;
/** Ink colour of the HerpDerp outlines */
export const INK = '#2b1a0e';
export const MAIN = 'atlas_main';
export const biomeKey = (b: string): string => 'atlas_' + b;
export const CREEP_KINDS = ['bettler', 'raeuber', 'haendler', 'soldat', 'krieger', 'ritter', 'hauptmann', 'rabe', 'boss1', 'boss2', 'boss3', 'jaeger'];
/** Zaunwacht foes with their own figures: one shared atlas (they are not recoloured per biome, and the biome atlases are full) */
export const ZAUN_CREEPS = ['ratte', 'huhn', 'schwein', 'zehntgraf', 'troll', 'schwarzritter'];
export const ZFOES = 'atlas_zfoes';
/** Classic creeps: one shared atlas as well. They used to sit in every biome atlas, which kept ~50 MB per visited world (ZAU-05) */
export const CFOES = 'atlas_cfoes';
/** Atlas that holds the frames of a creep kind */
export function creepAtlas(kind: string, _bk?: string): string { return ZAUN_CREEPS.includes(figOf(kind)) ? ZFOES : CFOES; }
export const CREEP_FRAMES = 6; // walk cycle
export const DEAD_FRAMES = 4;
export const HERO_FRAMES = 7; // 0 = idle, 1..6 = walk cycle
export const GROUND_VARIANTS = 6;
const HD = 'hd_src';
const HEROES: HeroKind[] = ['zauberer', 'ritter', 'amazone', 'koch'];

type Ctx = CanvasRenderingContext2D;
type Cv = HTMLCanvasElement;
interface SheetFrame { x: number; y: number; w: number; h: number; ax: number; ay: number; p?: number }
const FRAMES = (sheet as { frames: Record<string, SheetFrame> }).frames;

/* ---------- facing: eight directions as in Siege Happens ---------- */
/** Views the HerpDerp sheets carry for idle and walk; SW, NW and W are SE, NE and the side view mirrored */
export const VIEWS = ['s', 'se', 'ne', 'n'] as const;
export type View = (typeof VIEWS)[number];
const SECTORS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'] as const;
export type Dir = (typeof SECTORS)[number];
const VIEW_OF: Record<Dir, [View | null, boolean]> = {
  e: [null, false], se: ['se', false], s: ['s', false], sw: ['se', true], w: [null, true], nw: ['ne', true], n: ['n', false], ne: ['ne', false],
};
/** Direction of a board step (cells), cut into eight 45° sectors; null when too short to tell */
export function dirOf(dx: number, dy: number, min = 0.15): Dir | null {
  if (Math.hypot(dx, dy) < min) return null;
  return SECTORS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8]!;
}
/** Frame prefix and mirror flag for a figure (`c_bettler`, `h_zauberer`) facing `dir`; the side view when the sheet lacks the view */
export function viewFrames(prefix: string, dir: Dir): [string, boolean] {
  const [v, m] = VIEW_OF[dir];
  return v && FRAMES[prefix + '_' + v + '_0'] ? [prefix + '_' + v, m] : [prefix, dir === 'w' || dir === 'sw' || dir === 'nw'];
}

/** Queues the sprite sheet; BootScene calls this in preload() */
export function preloadSprites(load: Phaser.Loader.LoaderPlugin): void { load.image(HD, sheetUrl); load.image(HD + '2', sheet2Url); }

/* ---------- small canvas helpers ---------- */
function mk(w: number, h: number): Cv {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
function g2(c: Cv): Ctx { return c.getContext('2d', { willReadFrequently: true })!; }
function disc(c: Ctx, x: number, y: number, r: number, col: string | CanvasGradient): void { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
function line(c: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, col: string): void {
  c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
}
function rgbOf(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hexOf(r: number, g: number, b: number): string {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + f(r) + f(g) + f(b);
}
export function mix(a: string, b: string, t: number): string {
  const A = rgbOf(a), B = rgbOf(b);
  return hexOf(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}
/** f > 0 lightens towards a warm white, f < 0 darkens towards a warm black */
export function shade(h: string, f: number): string { return f >= 0 ? mix(h, '#fff6e6', f) : mix(h, '#1a120a', -f); }

/* ---------- HerpDerp paint pass: thick ink outline, flat colours, a hint of top light ---------- */

/* ---------- sprite sheet access ---------- */
const srcs: CanvasImageSource[] = [];
/** Sheet page (the generator opens a second page once the first is 4096 px high) */
function sheetImage(tm: Phaser.Textures.TextureManager, page = 0): CanvasImageSource {
  return (srcs[page] ??= tm.get(page ? HD + (page + 1) : HD).getSourceImage() as CanvasImageSource);
}
/** One sheet frame as its own canvas, plus its foot anchor in pixels */
function hd(tm: Phaser.Textures.TextureManager, name: string): { cv: Cv; ax: number; ay: number } {
  const f = FRAMES[name];
  if (!f) throw new Error('missing sprite ' + name);
  const cv = mk(f.w, f.h);
  g2(cv).drawImage(sheetImage(tm, f.p ?? 0), f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  return { cv, ax: f.ax, ay: f.ay };
}
/** Per-pixel recolour of a canvas in place */
function recolor(cv: Cv, fn: (r: number, g: number, b: number, y: number) => [number, number, number] | null): Cv {
  const c = g2(cv), d = c.getImageData(0, 0, cv.width, cv.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3]! < 8) continue;
    const o = fn(p[i]!, p[i + 1]!, p[i + 2]!, Math.floor(i / 4 / cv.width) / cv.height);
    if (o) { p[i] = o[0]; p[i + 1] = o[1]; p[i + 2] = o[2]; }
  }
  c.putImageData(d, 0, 0);
  return cv;
}
const leafy = (r: number, g: number, b: number): boolean => g > r * 1.08 && g > b;
const lum = (r: number, g: number, b: number): number => (r * 0.3 + g * 0.59 + b * 0.11) / 255;
/** Autumn foliage: green leaves turn ochre (v = 0) or rust red (v = 1), trunks stay */
const autumn = (v: number) => (r: number, g: number, b: number): [number, number, number] | null =>
  leafy(r, g, b) ? [Math.min(255, g * 1.1 + 30), g * (v ? 0.42 : 0.62), b * 0.35] : null;
/** Frost: leaves and the upper part of rocks are dusted with snow */
const frost = (k: number) => (r: number, g: number, b: number, y: number): [number, number, number] | null => {
  const t = leafy(r, g, b) ? k * (0.55 + 0.6 * lum(r, g, b)) : y < 0.45 ? k * 0.8 : 0;
  if (t <= 0) return null;
  const s = Math.min(1, t);
  return [r + (238 - r) * s, g + (243 - g) * s, b + (248 - b) * s];
};
/** Maps a tile's brightness onto one base colour (keeps the doodle texture, changes the season) */
function gradientMap(cv: Cv, base: string, gain: number): Cv {
  const c = g2(cv), d = c.getImageData(0, 0, cv.width, cv.height), p = d.data;
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += lum(p[i]!, p[i + 1]!, p[i + 2]!);
  const mean = sum / (p.length / 4), B = rgbOf(base);
  for (let i = 0; i < p.length; i += 4) {
    const t = Math.max(-1, Math.min(1, (lum(p[i]!, p[i + 1]!, p[i + 2]!) - mean) * gain));
    const T: [number, number, number] = t >= 0 ? [255, 250, 236] : [40, 26, 14];
    const a = Math.abs(t);
    p[i] = B[0] + (T[0] - B[0]) * a; p[i + 1] = B[1] + (T[1] - B[1]) * a; p[i + 2] = B[2] + (T[2] - B[2]) * a;
  }
  c.putImageData(d, 0, 0);
  return cv;
}

/* ---------- atlas packing ---------- */
const ORIGINS = new Map<string, [number, number]>();
/** Origin of a frame (pivot), set when it was painted */
export function originOf(key: string, frame: string): [number, number] { return ORIGINS.get(key + ':' + frame) ?? [0.5, 0.5]; }

// Atlas canvases grow to fit; 4096 px is the texture limit every target phone supports.
const PACK_W = 4096, PACK_MAX_H = 4096;
class Packer {
  private x = 0; private y = 0; private row = 0;
  private frames: Array<{ n: string; src: Cv; x: number; y: number; w: number; h: number }> = [];
  constructor(private key: string) {}
  add(n: string, src: Cv, ox = 0.5, oy = 0.5): void {
    const P = 2;
    if (this.x + src.width + P > PACK_W) { this.x = 0; this.y += this.row + P; this.row = 0; }
    this.frames.push({ n, src, x: this.x, y: this.y, w: src.width, h: src.height });
    ORIGINS.set(this.key + ':' + n, [ox, oy]);
    this.x += src.width + P; this.row = Math.max(this.row, src.height);
  }
  /** Sheet frame with its pivot moved `down` world cells below the foot anchor's cell centre */
  addHd(tm: Phaser.Textures.TextureManager, n: string, name: string, below: number, tf?: (cv: Cv) => Cv): void {
    const s = hd(tm, name), cv = tf ? tf(s.cv) : s.cv;
    this.add(n, cv, s.ax / cv.width, (s.ay - below * SS) / cv.height);
  }
  commit(tm: Phaser.Textures.TextureManager): void {
    const h = this.y + this.row;
    // frames past the canvas edge used to be clipped silently (boss sprites went missing)
    if (h > PACK_MAX_H) throw new Error(`atlas ${this.key} needs ${h} px, limit ${PACK_MAX_H}`);
    const out = mk(PACK_W, h), c = g2(out);
    for (const f of this.frames) c.drawImage(f.src, f.x, f.y);
    if (tm.exists(this.key)) tm.remove(this.key);
    const tex = tm.addCanvas(this.key, out)!;
    for (const f of this.frames) tex.add(f.n, 0, f.x, f.y, f.w, f.h);
  }
}

/* ---------- towers: stone plinth in the tier colours, HerpDerp figure on top ---------- */
const TOWER_TOP = 0.1; // extra canvas height above the cell (in cells); the figure stays inside its cell
const TOWER_FIG: Record<TowerKind, string> = { bogen: 'f_bogen', katapult: 'f_katapult', netz: 'f_netz', gift: 'f_gift', moench: 'f_moench', lands: 'f_lands', zaun: 'fence' };

/** HerpDerp stone pad as the plinth; the wooden disc turns bronze, silver or gold with the tier */
const TIER_MAP: Array<[string, number] | null> = [null, ['#b8864a', 1.3], ['#c9d1d9', 1.2], ['#f0c867', 1.3]];
function plinthHd(tm: Phaser.Textures.TextureManager, tier: number): Cv {
  const f = hd(tm, 'plinth'), cv = mk(U, U * (1 + TOWER_TOP)), c = g2(cv);
  const m = TIER_MAP[tier];
  if (m) {
    const B = rgbOf(m[0]);
    recolor(f.cv, (r, g, b) => {
      // wood: warm brown pixels (the stone frame is pale beige, the ring dark grey)
      if (!(r > g * 1.15 && g > b * 1.1 && r > 90 && r < 235)) return null;
      const t = (lum(r, g, b) - 0.45) * m[1], T = t >= 0 ? [255, 250, 236] : [40, 26, 14], a = Math.min(1, Math.abs(t));
      return [B[0] + (T[0]! - B[0]) * a, B[1] + (T[1]! - B[1]) * a, B[2] + (T[2]! - B[2]) * a];
    });
  }
  c.drawImage(f.cv, (U - f.cv.width) / 2, TOWER_TOP * U + U * 0.52 - f.cv.height / 2);
  return cv;
}
function towerTex(tm: Phaser.Textures.TextureManager, type: TowerKind, tier: number): Cv {
  const cv = mk(U, U * (1 + TOWER_TOP)), c = g2(cv);
  if (type === 'zaun') {
    // a fence is no tower: no plinth, the fence stands on the ground
    const f = hd(tm, 'fence');
    c.drawImage(f.cv, U * 0.5 - f.ax, TOWER_TOP * U + U * 0.78 - f.ay);
    return cv;
  }
  c.drawImage(plinthHd(tm, tier), 0, 0);
  const f = hd(tm, TOWER_FIG[type]);
  // feet in the middle of the top face
  c.drawImage(f.cv, U * 0.5 - f.ax, TOWER_TOP * U + U * 0.52 - f.ay);
  return cv;
}

/** Creep unit size in world px (k = cs*0.2*scale as in the original) */
export function creepUnit(sc: number): number { return CS * 0.2 * sc; }
export const HERO_UNIT = CS * 0.21;
/** Figures stand with their feet this far below the cell centre (world px), so each one sits inside its cell */
export const FEET_Y = CS * 0.28;

/* ---------- terrain (per biome) ---------- */
const GROUND: Record<string, { tile: string; map?: [string, number] }> = {
  wald: { tile: 'tex_grass' },
  winter: { tile: 'tex_sand', map: ['#dfe8ef', 0.9] },
  sand: { tile: 'tex_sand' },
  herbst: { tile: 'tex_grass', map: ['#9c8236', 1.5] },
  wasser: { tile: 'tex_lush' },
  keller: { tile: 'tex_cobble', map: ['#8a8478', 1.0] },
  sumpf: { tile: 'tex_lush', map: ['#5f7036', 1.4] },
  eis: { tile: 'tex_sand', map: ['#d3e6f1', 0.9] },
  fruehling: { tile: 'tex_lush', map: ['#7cbc4a', 1.2] },
  tundra: { tile: 'tex_grass', map: ['#a3ab8c', 1.1] },
  dungeon: { tile: 'tex_darkstone' },
};
const tileCache = new Map<string, Cv>();
function baseTile(tm: Phaser.Textures.TextureManager, name: string, map?: [string, number], quiet = 0): Cv {
  const id = name + (map ? map.join() : '') + quiet;
  let cv = tileCache.get(id);
  if (!cv) { cv = hd(tm, name).cv; if (map) gradientMap(cv, map[0], map[1]); if (quiet) calm(cv, quiet); tileCache.set(id, cv); }
  return cv;
}
/** Calms a ground tile towards its mean colour, so figures and towers stand out from the busy doodle grass */
function calm(cv: Cv, k: number): Cv {
  const c = g2(cv), d = c.getImageData(0, 0, cv.width, cv.height), p = d.data, n = p.length / 4, m = [0, 0, 0];
  for (let i = 0; i < p.length; i += 4) { m[0] += p[i]!; m[1] += p[i + 1]!; m[2] += p[i + 2]!; }
  for (let i = 0; i < p.length; i += 4) for (let j = 0; j < 3; j++) p[i + j] = p[i + j]! + (m[j]! / n - p[i + j]!) * k;
  c.putImageData(d, 0, 0);
  return cv;
}
/** Road surface for road.ts (one cell, SS scale) */
export function roadTile(tm: Phaser.Textures.TextureManager, bk: string): Cv {
  return baseTile(tm, 'tex_dirt', frozen(bk) ? ['#8d7c68', 1.1] : bk === 'sand' ? ['#b08850', 1.1] : bk === 'keller' || bk === 'dungeon' ? ['#5e5246', 1.1] : undefined);
}
/** Cobbles of the yards at the gate and the castle */
export function yardTile(tm: Phaser.Textures.TextureManager, bk: string): Cv {
  return baseTile(tm, 'tex_cobble', frozen(bk) ? ['#9aa6b1', 1.0] : bk === 'sand' ? ['#c2a26a', 1.0] : undefined, 0.15);
}
function groundTile(tm: Phaser.Textures.TextureManager, bk: string, v: number): Cv {
  const g = GROUND[bk] ?? GROUND.wald!, base = baseTile(tm, g.tile, g.map, 0.35);
  const cv = mk(U, U), c = g2(cv), rng = rngFrom(1000 + v * 31 + bk.length);
  // variants: shifted (and mirrored) crops of the seamless tile, so no two neighbours repeat exactly
  const ox = Math.floor(rng() * U), oy = Math.floor(rng() * U);
  c.save();
  if (v % 2) { c.translate(U, 0); c.scale(-1, 1); }
  for (const dx of [0, U]) for (const dy of [0, U]) c.drawImage(base, dx - ox, dy - oy);
  c.restore();
  // faint cell border so the grid stays readable for building
  c.fillStyle = 'rgba(43,26,14,' + (frozen(bk) ? 0.07 : 0.1) + ')'; c.fillRect(U - SS, 0, SS, U); c.fillRect(0, U - SS, U, SS);
  return cv;
}
function pondTile(tm: Phaser.Textures.TextureManager, bk: string): Cv {
  const cv = mk(U, U), c = g2(cv);
  // muted biome water colour instead of the sheet's saturated blue, which clashes with the warm palette
  c.drawImage(baseTile(tm, 'tex_water', frozen(bk) ? ['#b9dcee', 0.9] : [BIOMES[bk]?.water ?? '#5a8497', 1.2]), 0, 0);
  if (frozen(bk)) {
    c.strokeStyle = '#f4f8fb'; c.lineWidth = SS * 1.4;
    c.beginPath(); c.moveTo(U * 0.2, U * 0.3); c.lineTo(U * 0.5, U * 0.55); c.lineTo(U * 0.45, U * 0.85); c.moveTo(U * 0.5, U * 0.55); c.lineTo(U * 0.85, U * 0.4); c.stroke();
  }
  return cv;
}
/** Special ground of the theme maps: mud (HerpDerp mud), ice (water tile frozen pale), rubble (dark stone with a boulder) */
/** Special ground sits on its cell with a hard pixel rim (no soft fade): the rim is stamped per open edge, see floorEdge */
function floorTile(tm: Phaser.Textures.TextureManager, kind: 'mud' | 'ice' | 'rubble'): Cv {
  const cell = mk(U, U), c = g2(cell);
  if (kind === 'mud') c.drawImage(baseTile(tm, 'tex_mud', ['#5e4a30', 1.0], 0.15), 0, 0);
  else if (kind === 'ice') c.drawImage(baseTile(tm, 'tex_water', ['#94c8e8', 1.3], 0.1), 0, 0);
  else {
    c.drawImage(baseTile(tm, 'tex_darkstone', undefined, 0.2), 0, 0);
    const r = hd(tm, 'rubble').cv;
    c.drawImage(r, (U - r.width) / 2, (U - r.height) / 2);
  }
  return cell;
}
const FLOOR_RIM: Record<'mud' | 'ice' | 'rubble', [string, string]> = { mud: ['#3a2a18', '#6e5536'], ice: ['#5f8fae', '#d8eef8'], rubble: ['#1f1d1a', '#4a463e'] };
/** Floor cell with its rim baked in, one frame per set of open edges (bit 1 = north, 2 = south, 4 = west, 8 = east):
 *  one or two art pixels of dark ink and a light pixel row inside, stepped like the HerpDerp tiles.
 *  Baked, so each cell takes a single stamp. */
function floorRimmed(cell: Cv, kind: 'mud' | 'ice' | 'rubble', mask: number): Cv {
  const strip = mk(U, U), c = g2(strip), [ink, lit] = FLOOR_RIM[kind];
  for (let x = 0; x < U; x += SS) {
    const n = ((x / SS) * 7) % 5 < 2 ? 2 : 1;
    c.fillStyle = ink; c.fillRect(x, 0, SS, n * SS);
    c.fillStyle = lit; c.fillRect(x, n * SS, SS, SS);
  }
  const out = mk(U, U), o = g2(out);
  o.drawImage(cell, 0, 0);
  [0, Math.PI, -Math.PI / 2, Math.PI / 2].forEach((rot, d) => {
    if (!(mask & (1 << d))) return;
    o.save(); o.translate(U / 2, U / 2); o.rotate(rot); o.drawImage(strip, -U / 2, -U / 2); o.restore();
  });
  return out;
}
/** Bank along one edge of a pond cell (0 = north, 1 = south, 2 = west, 3 = east): the bank of the HerpDerp water edge tile,
 *  water pixels cut away and the grass mapped to the biome's shore colour */
function shoreTile(tm: Phaser.Textures.TextureManager, b: Biome, dir: number): Cv {
  const f = hd(tm, (['tex_edge_water_n', 'tex_edge_water_s', 'tex_edge_water_w', 'tex_edge_water_e'] as const)[dir]!), cv = f.cv, c = g2(cv), d = c.getImageData(0, 0, cv.width, cv.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) if (p[i + 2]! > p[i]! + 40 && p[i + 2]! > p[i + 1]! - 10) p[i + 3] = 0;
  c.putImageData(d, 0, 0);
  const out = mk(U, U);
  g2(out).drawImage(gradientMap(cv, b.shore, 1.0), 0, 0, U, U);
  return out;
}
/** Dry desert scrub: HerpDerp bushes in olive and straw (no palm in the HerpDerp set) */
const dry = (r: number, g: number, b: number): [number, number, number] | null =>
  leafy(r, g, b) ? [g * 0.85 + 30, g * 0.78 + 12, b * 0.4] : null;
/** Spring blossom: some leaves turn pink and white */
const blossom = (r: number, g: number, b: number, y: number): [number, number, number] | null => {
  if (!leafy(r, g, b)) return null;
  const k = Math.sin(r * 0.37 + g * 0.11 + y * 31) > 0.15 ? 1 : 0;
  return k ? [Math.min(255, g * 0.9 + 110), g * 0.62 + 60, g * 0.7 + 70] : [r * 0.9, Math.min(255, g * 1.12), b * 0.8];
};
/** Trees (t0, t1) and rocks (r0, r1) of a biome */
function addPlants(p: Packer, tm: Phaser.Textures.TextureManager, b: Biome, bk: string, rng: () => number): void {
  const treeBelow = CS * 0.36, rockBelow = CS * 0.24;
  if (b.tree === 'palm') {
    p.addHd(tm, 't0', 'bush', treeBelow * 0.7, (cv) => recolor(cv, dry));
    p.addHd(tm, 't1', 'bush2', treeBelow * 0.7, (cv) => recolor(cv, dry));
  } else if (b.tree === 'cellar') {
    // cellar: barrels and crates stand where the other maps have trees
    p.addHd(tm, 't0', 'barrels', treeBelow * 0.75);
    p.addHd(tm, 't1', 'crate', treeBelow * 0.7);
  } else if (b.tree === 'reed') {
    p.addHd(tm, 't0', 'bush', treeBelow * 0.7);
    p.addHd(tm, 't1', 'bush2', treeBelow * 0.7);
  } else if (b.tree === 'snow') {
    p.addHd(tm, 't0', 'pine', treeBelow, (cv) => recolor(cv, frost(0.45)));
    p.addHd(tm, 't1', 'pine', treeBelow, (cv) => recolor(cv, frost(0.7)));
  } else if (b.tree === 'blossom') {
    p.addHd(tm, 't0', 'oak', treeBelow, (cv) => recolor(cv, blossom));
    p.addHd(tm, 't1', 'oak2', treeBelow, (cv) => recolor(cv, blossom));
  } else if (b.tree === 'tundra') {
    // tundra: low frosted scrub and a lone pine
    p.addHd(tm, 't0', 'bush', treeBelow * 0.7, (cv) => recolor(cv, frost(0.35)));
    p.addHd(tm, 't1', 'pine', treeBelow * 0.85, (cv) => recolor(cv, frost(0.3)));
  } else if (b.tree === 'dungeon') {
    // dungeon: stone pillars and stacked crates
    p.addHd(tm, 't0', 'pillar', treeBelow * 0.75);
    p.addHd(tm, 't1', 'barrels', treeBelow * 0.75);
  } else if (b.tree === 'autumn') {
    p.addHd(tm, 't0', 'oak', treeBelow, (cv) => recolor(cv, autumn(0)));
    p.addHd(tm, 't1', 'oak2', treeBelow, (cv) => recolor(cv, autumn(1)));
  } else {
    p.addHd(tm, 't0', 'oak', treeBelow);
    p.addHd(tm, 't1', 'pine', treeBelow);
  }
  const rockTf = frozen(bk) ? (cv: Cv) => recolor(cv, frost(0.5))
    : bk === 'sand' ? (cv: Cv) => recolor(cv, (r, g, bl) => [r + (214 - r) * 0.3, g + (180 - g) * 0.3, bl + (120 - bl) * 0.3])
      : undefined;
  // the castle cellar has stone pillars instead of field rocks
  // hedges of the Zaunwacht fields (field path, half open)
  // underground worlds wall their chambers with stone pillars instead
  if (bk === 'keller' || bk === 'dungeon') p.addHd(tm, 'h0', 'pillar', rockBelow * 0.9);
  else p.addHd(tm, 'h0', 'hedge', rockBelow, frozen(bk) ? (cv: Cv) => recolor(cv, frost(0.45)) : bk === 'herbst' ? (cv: Cv) => recolor(cv, autumn(0))
    : bk === 'sand' ? (cv: Cv) => recolor(cv, dry) : bk === 'fruehling' ? (cv: Cv) => recolor(cv, blossom) : undefined);
  if (bk === 'keller') p.addHd(tm, 'r0', 'pillar', rockBelow * 0.9);
  else if (bk === 'dungeon') p.addHd(tm, 'r0', 'rubble', rockBelow * 0.8);
  else p.addHd(tm, 'r0', 'rock', rockBelow, rockTf);
  p.addHd(tm, 'r1', 'boulder', rockBelow * 0.8, rockTf);
}

/* ---------- projectiles, weather, misc ---------- */
function weather(n: string, w: number, h: number, d: (c: Ctx) => void): Cv {
  const cv = mk(w * SS, h * SS), c = g2(cv);
  c.scale(SS, SS); d(c);
  return cv;
}

/** Static textures (independent of biome) */
export const FX = 'atlas_fx';
export function buildMain(tm: Phaser.Textures.TextureManager): void {
  const p = new Packer(MAIN), fxPack = new Packer(FX);
  for (const t of ALL_TOWERS) for (let tier = 0; tier < 4; tier++) p.add('tw_' + t + '_' + tier, towerTex(tm, t, tier), 0.5, (TOWER_TOP + 0.5) / (1 + TOWER_TOP));
  for (const hk of HEROES) for (const pre of ['h_' + hk, ...VIEWS.map((v) => 'h_' + hk + '_' + v)]) {
    if (FRAMES[pre + '_0']) for (let f = 0; f < HERO_FRAMES; f++) p.addHd(tm, pre + '_' + f, pre + '_' + f, FEET_Y);
  }
  p.addHd(tm, 'gate', 'gate', CS * 0.42);
  // variants: torch, portcullis, pressure plate (flat), slam trap (flat, 0..4)
  p.addHd(tm, 'torch', 'torch', CS * 0.3);
  p.addHd(tm, 'fence', 'fence', CS * 0.3);
  { const f = hd(tm, 'lever'); p.add('lever', f.cv, 0.5, 0.5); }
  for (const n of ['slam0', 'slam1', 'slam2', 'slam3', 'slam4']) { const f = hd(tm, n); p.add(n, f.cv, 0.5, 0.5); }
  for (let i = 0; i < 3; i++) p.addHd(tm, 'castle' + i, 'castle' + i, CS * 0.34);
  // projectiles point to the right; BoardScene rotates them along the flight
  const PROJ: Array<[string, string]> = [['p_bogen', 'p_arrow'], ['p_bolt', 'p_orb'], ['p_feuer', 'p_fire'], ['p_katapult', 'p_boulder'], ['p_gift', 'p_vial'], ['p_netz', 'p_note'], ['p_moench', 'p_bottle']];
  for (const [n, s] of PROJ) { const f = hd(tm, s); p.add(n, f.cv, 0.5, 0.5); }
  // the standard-bearer's darts: the HerpDerp arrow as it is (a stretched arrow posing as a spear broke the pixel grid)
  p.add('p_spear', hd(tm, 'p_arrow').cv, 0.5, 0.5);
  // effects: hit (smash), pepper cloud (fog), ring (level-up glow)
  for (const n of ['fx_smash0', 'fx_smash1', 'fx_smash2', 'fx_smash3', 'fx_smash4', 'fx_fog0', 'fx_fog1', 'fx_fog2', 'fx_fog3', 'fx_fog4', 'fx_ring0', 'fx_ring1', 'fx_ring2', 'fx_ring3', 'fx_ring4']) {
    const f = hd(tm, n); fxPack.add(n, f.cv, 0.5, 0.5);
  }
  // status and marker sprites: stun star, poison bubble, level badge, tintable diamond
  for (const n of ['mk_star', 'mk_bubble', 'mk_badge', 'mk_diamond']) { const f = hd(tm, n); p.add(n, f.cv, 0.5, 0.5); }
  // Zaunwacht card pictures (DOM card picker)
  for (const n of Object.keys(FRAMES)) if (n.startsWith('ic_')) { const f = hd(tm, n); p.add(n, f.cv, 0.5, 0.5); }
  // leaf for the autumn and forest weather
  { const f = hd(tm, 'leaf'); p.add('w_leafhd', f.cv, 0.5, 0.5); }
  // soft ground shadow (only under arcing projectiles: HerpDerp figures have none)
  const sh = mk(64, 24), sc = g2(sh), gr = sc.createRadialGradient(32, 12, 0, 32, 12, 31);
  gr.addColorStop(0, 'rgba(20,12,4,.42)'); gr.addColorStop(1, 'rgba(20,12,4,0)');
  sc.save(); sc.translate(0, 12); sc.scale(1, 11 / 31); sc.translate(0, -12); sc.fillStyle = gr; sc.fillRect(0, 0, 64, 24); sc.restore();
  p.add('shadow', sh, 0.5, 0.5);
  // weather particles
  p.add('w_snow', weather('w_snow', 8, 8, (c) => { disc(c, 4, 4, 3.4, 'rgba(255,255,255,.95)'); }));
  p.add('w_rain', weather('w_rain', 3, 26, (c) => { line(c, 1.5, 1, 1.5, 25, 1.4, 'rgba(205,228,248,.75)'); }));
  p.add('w_dust', weather('w_dust', 40, 3, (c) => { line(c, 1, 1.5, 39, 1.5, 1.2, 'rgba(255,240,205,.45)'); }));
  p.commit(tm);
  fxPack.commit(tm);
  const zp = new Packer(ZFOES);
  addCreeps(zp, tm, ZAUN_CREEPS);
  zp.commit(tm);
  const cp = new Packer(CFOES);
  addCreeps(cp, tm, CREEP_KINDS);
  cp.commit(tm);
}
function addCreeps(p: Packer, tm: Phaser.Textures.TextureManager, kinds: string[]): void {
  for (const kind of kinds) {
    const below = FEET_Y;
    for (const pre of ['c_' + kind, ...VIEWS.map((v) => 'c_' + kind + '_' + v)]) {
      if (FRAMES[pre + '_0']) for (let f = 0; f < CREEP_FRAMES; f++) p.addHd(tm, pre + '_' + f, pre + '_' + f, below);
    }
    for (let f = 0; f < DEAD_FRAMES; f++) p.addHd(tm, 'c_' + kind + '_d' + f, 'c_' + kind + '_d' + f, below);
  }
}

const builtBiomes = new Set<string>();
/** Biome textures (ground, ponds, trees, rocks, creeps); built once per biome, lazily */
export function ensureBiome(tm: Phaser.Textures.TextureManager, bk: string): void {
  if (builtBiomes.has(bk) && tm.exists(biomeKey(bk))) return;
  // only the world on the board stays in memory; a phone runs out of canvas memory after a few worlds otherwise (ZAU-05)
  for (const old of builtBiomes) { if (tm.exists(biomeKey(old))) tm.remove(biomeKey(old)); }
  builtBiomes.clear();
  const b = BIOMES[bk]!, p = new Packer(biomeKey(bk)), rng = rngFrom(4242 + bk.length * 13);
  for (let v = 0; v < GROUND_VARIANTS; v++) p.add('g' + v, groundTile(tm, bk, v), 0, 0);
  p.add('pond', pondTile(tm, bk), 0, 0);
  for (let d = 0; d < 4; d++) p.add('shore' + d, shoreTile(tm, b, d), 0, 0);
  addPlants(p, tm, b, bk, rng);
  if (b.floor) {
    const cell = floorTile(tm, b.floor);
    for (let m = 0; m < 16; m++) p.add('floor' + m, floorRimmed(cell, b.floor, m), 0, 0);
  }
  p.commit(tm);
  builtBiomes.add(bk);
}
export function kindScale(kind: string): number { return CREEPS[kind]?.sc ?? 1; }
