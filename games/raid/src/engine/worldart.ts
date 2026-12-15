// Painted props of the Sultanate and the Shogunate (ChatGPT, HerpDerp style): palms, desert
// shrubs, sandstone and basalt rocks, cherry trees, bamboo, charred trees, obelisks and stone
// lanterns, puzzle pieces, traps and gates. Raw sheets and the cut script live in
// art/gpt-raid/decor. Each file is one prop with its foot at the bottom centre; manifest.json
// gives its image px per world px. Until a picture has loaded the
// game falls back to the Siege sprite or the drawn prop of decor.ts.

import { addSprite, drawSprite, sprite, type Sprite } from "./assets";
import { W2_PAD, cached, type Wall2Tex } from "./props";
import MANIFEST from "../assets/decor/manifest.json";

const FILES = import.meta.glob("../assets/decor/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
/** Image px per world px of each painted prop (cut.py keeps raw pixels, so this varies). */
const META = MANIFEST as unknown as Record<string, { ss: number; dx?: number; side?: string; hole?: number[]; anchor?: number[]; wall?: number[] }>;
const URLS: Record<string, string> = {};
for (const [path, url] of Object.entries(FILES)) URLS[path.replace(/^.*\/(.+)\.png$/, "$1")] = url;

const started = new Set<string>();

/** The painted prop once loaded (starts loading on first ask), else null. */
export function worldArt(key: string): Sprite | null {
  if (!URLS[key]) return null;
  if (!started.has(key)) {
    started.add(key);
    if (typeof Image === "undefined") return null;
    const img = new Image();
    img.onload = () => {
      const ss = META[key]?.ss ?? 4;
      addSprite(key, { sheet: img, sx: 0, sy: 0, w: img.naturalWidth, h: img.naturalHeight, ax: img.naturalWidth / 2, ay: img.naturalHeight - ss, ss, faceLeft: false });
    };
    img.src = URLS[key];
  }
  return sprite(key);
}

const SAND = new Set(["desert", "palace", "tomb"]);
const JAPAN = new Set(["japan", "jcastle"]);

/** Keys a theme swaps for a Siege sprite or drawn prop: map char + variant -> art key. */
function artKey(theme: string, ch: string, v: number): string | null {
  if (SAND.has(theme)) {
    if (ch === "T") return `palm_${v % 3}`;
    if (ch === "t") return `shrub_${v % 3}`;
    if (ch === "o") return v % 2 ? "sandboulder" : "sandrock";
    if (ch === "y") return "obelisk";
  } else if (JAPAN.has(theme)) {
    if (ch === "T") return v % 3 === 2 ? "bamboo" : `cherry_${v % 2}`;
    if (ch === "y") return "lantern_on";
  } else if (theme === "volcano") {
    if (ch === "T") return "charred";
    if (ch === "o") return v % 2 ? "basaltboulder" : "basaltrock";
    if (ch === "y") return "lantern_off";
  }
  return null;
}

/** Painted prop for a map object in this theme, if one exists and has loaded. */
export function themeArt(theme: string, ch: string, v: number): { key: string; s: Sprite } | null {
  const key = artKey(theme, ch, v);
  const s = key ? worldArt(key) : null;
  return key && s ? { key, s } : null;
}

/** Border rocks of a theme (sand or basalt) once loaded, else null (Siege rocks then). */
export function themeRocks(theme: string): [Sprite, Sprite] | null {
  const p = SAND.has(theme) ? "sand" : theme === "volcano" ? "basalt" : null;
  if (!p) return null;
  const r = worldArt(`${p}rock`);
  const b = worldArt(`${p}boulder`);
  return r && b ? [r, b] : null;
}

/** Map chars whose look comes from themeArt when the picture exists. */
export function hasThemeArt(theme: string, ch: string, v: number) {
  const k = artKey(theme, ch, v);
  return !!k && !!URLS[k];
}

/** Which of the three realms a map theme belongs to (picks towers, gates). */
export function realm(theme: string): "kd" | "or" | "jp" {
  return SAND.has(theme) ? "or" : JAPAN.has(theme) || theme === "volcano" ? "jp" : "kd";
}

/** Turret spell: the watch tower of the world's faction, cut from the Lords sheets. */
export function turretArt(theme: string): Sprite | null {
  return worldArt(`tower_${realm(theme)}`);
}

/** Extra placement data of a painted prop (e.g. a grille's offset in its gate frame). */
export function artMeta(key: string) {
  return META[key];
}

/**
 * Painted portcullis of the realm (frame + grille, ChatGPT): the grille slides up behind the
 * frame and vanishes above the lintel. Drawn for a gate along x; mirrored for y. Null until
 * both pictures have loaded (the drawn gate stands in).
 */
const GATE_FIT = 32 / 46;
const GATE_FENCE = 1;

export function gateArt(theme: string, axis: "x" | "y", open: number, scale: number, fence = false) {
  const r = realm(theme);
  // Desert walls are plain sandstone, so their gate takes the wall's colour, not the tiled arch.
  const fk = theme === "tomb" ? "tomb" : SAND.has(theme) ? "sand" : r;
  const frame = worldArt(`gate_${fk}_frame`);
  const grille = worldArt(`gate_${r}_grille`);
  if (!frame || !grille) return null;
  const o = Math.round(open * 16);
  return cached(`artgate:${fk}:${axis}:${o}:${fence}`, scale, 120, 150, 60, 110, (ctx) => {
    if (axis === "y") ctx.scale(-1, 1);
    // Wall blocks fill whole tiles, so the arch stands flush with their front faces (the tile's
    // front edge) and spans exactly that edge; centred, the next block hid half of it.
    // A fence runs through the tile centre and covers nothing, so its gate stands there,
    // bigger and taller than the stakes.
    if (fence) {
      ctx.translate(0, 16);
      ctx.scale(GATE_FENCE, GATE_FENCE);
      ctx.translate(0, -16);
    } else {
      ctx.translate(-16, 24);
      ctx.scale(GATE_FIT, GATE_FIT);
      ctx.translate(0, -16);
    }
    const fh = frame.h / frame.ss;
    const top = 17 - fh;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-60, top + 6, 120, fh + 20);
    ctx.clip();
    drawSprite(ctx, grille, META[`gate_${r}_grille`]?.dx ?? 0, 15.5 - (o / 16) * 44, 1);
    ctx.restore();
    drawSprite(ctx, frame, 0, 17, 1);
  });
}

/**
 * Exit of a mission: the realm's painted gate standing free on its tile, its portcullis down
 * while the boss lives and rising once the way is clear, daylight shining through the opening
 * (no magic portal: house rule that everything fits its world). `open` 0..1; `axis` as for
 * gates. Returns the gate and the light behind it (drawn first, it pulses); null until loaded.
 */
export function exitArt(theme: string, axis: "x" | "y", open: number, scale: number) {
  const r = realm(theme);
  const fk = theme === "tomb" ? "tomb" : SAND.has(theme) ? "sand" : r;
  const frame = worldArt(`gate_${fk}_frame`);
  const grille = worldArt(`gate_${r}_grille`);
  if (!frame || !grille) return null;
  const hole = openingOf(grille);
  if (!hole) return null;
  const o = Math.round(open * 16);
  const dx = META[`gate_${r}_grille`]?.dx ?? 0;
  // Top-left of the closed grille in the gate's px (its foot sits 1.5 px above the frame's).
  const gx = dx - grille.ax / grille.ss;
  const gy = -1.5 - grille.ay / grille.ss;
  const gw = grille.w / grille.ss;
  const gh = grille.h / grille.ss;
  const base = (ctx: CanvasRenderingContext2D) => {
    if (axis === "y") ctx.scale(-1, 1);
    ctx.translate(0, EXIT_FOOT);
    ctx.scale(EXIT_SIZE, EXIT_SIZE);
  };
  const gate = cached(`exitgate:${fk}:${axis}:${o}`, scale, 140, 170, 70, 130, (ctx) => {
    base(ctx);
    if (o < 16) {
      // The grille slides up inside its own outline, so it vanishes behind the lintel.
      const c = document.createElement("canvas");
      c.width = grille.w;
      c.height = grille.h;
      const g = c.getContext("2d")!;
      g.drawImage(grille.sheet, grille.sx, grille.sy, grille.w, grille.h, 0, -(o / 16) * grille.h, grille.w, grille.h);
      g.globalCompositeOperation = "destination-in";
      g.drawImage(hole.mask, 0, 0);
      ctx.drawImage(c, gx, gy, gw, gh);
    }
    drawSprite(ctx, frame, 0, 0, 1);
  });
  const light = cached(`exitlight:${r}:${axis}`, scale, 140, 170, 70, 130, (ctx) => {
    base(ctx);
    // Light pool on the ground in front of the gate.
    ctx.save();
    ctx.scale(1, 0.5);
    const pool = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
    pool.addColorStop(0, "rgba(255,236,170,0.6)");
    pool.addColorStop(1, "rgba(255,220,140,0)");
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Daylight filling the opening.
    ctx.drawImage(hole.light, gx, gy, gw, gh);
  });
  return { gate, light };
}

/** Feet of the exit gate below the tile's north corner (the tile centre is 16). */
const EXIT_FOOT = 20;
/** The exit gate stands a bit taller than a wall gate: a hero fits through with room. */
const EXIT_SIZE = 1.25;

type Opening = { mask: HTMLCanvasElement; light: HTMLCanvasElement };
const openings = new WeakMap<object, Opening | null>();
/** A gate's opening, from its closed grille: each row filled from its first to its last bar.
 * `mask` is solid; `light` is warm daylight, brightest near the ground. */
function openingOf(g: Sprite): Opening | null {
  if (openings.has(g.sheet)) return openings.get(g.sheet)!;
  let out: Opening | null = null;
  try {
    const make = () => {
      const c = document.createElement("canvas");
      c.width = g.w;
      c.height = g.h;
      return [c, c.getContext("2d")!] as const;
    };
    const [mc, m] = make();
    const [lc, l] = make();
    m.drawImage(g.sheet, g.sx, g.sy, g.w, g.h, 0, 0, g.w, g.h);
    const src = m.getImageData(0, 0, g.w, g.h);
    const mask = m.createImageData(g.w, g.h);
    const light = l.createImageData(g.w, g.h);
    for (let y = 0; y < g.h; y++) {
      let a = -1;
      let b = -1;
      for (let x = 0; x < g.w; x++) {
        if (src.data[(y * g.w + x) * 4 + 3] > 100) {
          if (a < 0) a = x;
          b = x;
        }
      }
      if (a < 0) continue;
      const k = 0.7 + 0.3 * (y / g.h);
      for (let x = a; x <= b; x++) {
        const i = (y * g.w + x) * 4;
        mask.data[i + 3] = 255;
        if (x < a + 2 || x > b - 2) continue;
        light.data[i] = 255;
        light.data[i + 1] = 232;
        light.data[i + 2] = 150;
        light.data[i + 3] = Math.round(255 * k);
      }
    }
    m.putImageData(mask, 0, 0);
    l.putImageData(light, 0, 0);
    out = { mask: mc, light: lc };
  } catch {
    out = null;
  }
  openings.set(g.sheet, out);
  return out;
}

const TEX_FILES = import.meta.glob("../assets/decor/tex/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const texImgs = new Map<string, HTMLImageElement>();

/** Painted surface texture (walls, wall tops, ground) once loaded, else null. */
export function texArt(key: string): HTMLImageElement | null {
  let img = texImgs.get(key);
  if (!img) {
    const url = Object.entries(TEX_FILES).find(([p]) => p.endsWith(`/${key}.png`))?.[1];
    if (!url || typeof Image === "undefined") return null;
    img = new Image();
    img.src = url;
    texImgs.set(key, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Face and top textures (and painted merlon) for a wall kind in a theme, null until loaded. */
export function wallTex(kind: string, theme: string): { face: HTMLImageElement; top: HTMLImageElement; key: string; merlon?: Sprite } | null {
  // Surfaces painted to match the wall blocks of gates and towers (walls_tex_*.png).
  let k: string | null = null;
  let m: string | null = null;
  if (kind === "sandstone") [k, m] = theme === "tomb" ? ["tomb2", null] : ["ott2", "merlon_ott2"];
  else if (kind === "stone") [k, m] = ["kd", theme === "dungeon" ? null : "merlon_kd"];
  else if (kind === "hedge") k = "hg";
  else if (kind === "plaster") [k, m] = SAND.has(theme) ? ["pal", "merlon_pal"] : ["jp", null];
  if (!k) return null;
  const face = texArt(`wall_${k}`);
  const t = texArt(`top_${k}`);
  const merlon = m ? worldArt(m) : null;
  if (!face || !t || (m && !merlon)) return null;
  return { face, top: t, key: `${k}${merlon ? "-m" : ""}`, ...(merlon ? { merlon } : {}) };
}

/** Gatehouse tower faces (window in the middle, so each face shows the whole tile): Ottoman
 * sandstone or Japanese plaster. */
export function towerTex(theme: string, kind = "sandstone") {
  const k = kind === "plaster" && !SAND.has(theme) ? "jp" : kind === "sandstone" && (theme === "desert" || theme === "palace") ? "ott" : null;
  if (!k) return null;
  const face = texArt(`tower_${k}`);
  const top = texArt(`top_${k}`);
  return face && top ? { face, top, key: `tower-${k}`, full: true } : null;
}

/** Painted isometric wall set of a wall kind in a theme (ChatGPT walls_*.png), or null. */
export function blockSet(kind: string, theme: string): string | null {
  if (kind === "stone") return "kd";
  if (kind === "hedge") return "hedge";
  if (kind === "sandstone") return theme === "tomb" ? "tomb" : "ott";
  if (kind === "plaster") return SAND.has(theme) ? "palace" : "jp";
  return null;
}

/**
 * Painted blocks are drawn larger than their tile, about its centre, so walls stand taller than
 * the heroes and a gate's opening fits them; neighbours overlap into one continuous wall.
 */
const BLOCK_SCALE = { wall: 1.45, tower: 1.45, gate: 1.75 };

function blockGrow(ctx: CanvasRenderingContext2D, k: number) {
  ctx.translate(0, 16);
  ctx.scale(k, k);
  ctx.translate(0, -16);
}

/**
 * One painted wall block (plain, tower or gate) standing on tile (0, 0): the sprite's diamond is
 * one tile wide and its bottom corner sits on the tile's south corner. Blocks are drawn whole;
 * the next block in depth order covers the faces that touch it. Null until the picture loads.
 */
export function blockTile(kind: string, theme: string, role: "wall" | "tower" | "gate", scale: number, dark = false, mirror = false) {
  const set = blockSet(kind, theme);
  const s = set ? worldArt(`blk_${set}_${role}`) : null;
  if (!s) return null;
  const k = BLOCK_SCALE[role];
  const w = (s.w / s.ss) * k;
  const h = (s.h / s.ss) * k;
  return cached(`blk:${set}:${role}:${dark}:${mirror}`, scale, w + 8, h + 8, w / 2 + 4, h + 2 - 16 - 16 * k, (ctx) => {
    blockGrow(ctx, k);
    drawSprite(ctx, { ...s, ay: s.h }, 0, 32, 1, mirror);
    if (dark) {
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = "rgba(10,8,14,.45)";
      ctx.fillRect(-w, -h, 2 * w, h + 40);
    }
  });
}

/**
 * Painted gate block with its grille: the opening (hole mask) shows a dark passage and the
 * realm's grille, lifted by `open`; the sprite goes on top. The opening faces the lower left;
 * `mirror` turns it to the lower right. Null until all pictures have loaded.
 */
export function gateBlockTile(kind: string, theme: string, open: number, scale: number, dark: boolean, mirror: boolean, k = BLOCK_SCALE.gate) {
  const set = blockSet(kind, theme);
  if (!set) return null;
  const s = worldArt(`blk_${set}_gate`);
  const hole = worldArt(`blk_${set}_hole`);
  const grille = worldArt(set === "jp" ? "gate_jp_grille" : set === "kd" || set === "hedge" ? "gate_kd_grille" : "gate_or_grille");
  const box = META[`blk_${set}_gate`]?.hole;
  if (!s || !hole || !grille || !box) return null;
  const o = Math.round(open * 16);
  const w = (s.w / s.ss) * k;
  const h = (s.h / s.ss) * k;
  return cached(`blkgate:${set}:${o}:${dark}:${mirror}:${k}`, scale, w + 8, h + 8, w / 2 + 4, h + 2 - 16 - 16 * k, (ctx) => {
    blockGrow(ctx, k);
    if (mirror) ctx.scale(-1, 1);
    drawSprite(ctx, { ...hole, ay: hole.h }, 0, 32, 1);
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = "#24160d";
    ctx.fillRect(-w, -h, 2 * w, h + 40);
    const [x0, y0, x1, y1] = box;
    const gw = (x1 - x0) * 1.15;
    drawSprite(ctx, grille, (x0 + x1) / 2, 32 - y0 + 1 - (o / 16) * (y1 - y0), gw / (grille.w / grille.ss));
    ctx.globalCompositeOperation = "source-over";
    drawSprite(ctx, { ...s, ay: s.h }, 0, 32, 1);
    if (dark) {
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = "rgba(10,8,14,.45)";
      ctx.fillRect(-w, -h, 2 * w, h + 40);
    }
  });
}

const pads = new Map<HTMLImageElement, HTMLCanvasElement>();

/** The strip with W2_PAD px of its other end added on each side (it wraps), once loaded. */
function padded(img: HTMLImageElement | null) {
  if (!img) return null;
  let c = pads.get(img);
  if (!c) {
    const P = W2_PAD;
    c = document.createElement("canvas");
    c.width = img.width + 2 * P;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, P, 0);
    g.drawImage(img, img.width - P, 0, P, img.height, 0, 0, P, img.height);
    g.drawImage(img, 0, 0, P, img.height, img.width + P, 0, P, img.height);
    pads.set(img, c);
  }
  return c;
}

/** Concept 2 wall surfaces of a wall kind in a theme (ChatGPT wall2_*.png), null until loaded. */
export function wall2Tex(kind: string, theme: string): Wall2Tex | null {
  const set = blockSet(kind, theme);
  const m = set ? W2META[`w2_${set}`]?.wall : undefined;
  if (!set || !m) return null;
  // Dungeon walls are flat-topped: no merlons under a ceiling.
  const flat = theme === "dungeon";
  const l = padded(texArt(flat ? `w2_${set}_f` : `w2_${set}_l`));
  const r = padded(texArt(flat ? `w2_${set}_f` : `w2_${set}_r`));
  const top = padded(texArt(`w2_${set}_top`));
  if (!l || !r || !top) return null;
  return { l, r, top, h: m[0], ht: flat ? m[2] : m[1], key: `${set}${flat ? "-f" : ""}`, flat };
}

const W2META = MANIFEST as unknown as Record<string, { wall?: number[]; g1?: number[]; g3?: number[] }>;
const facades = new Map<string, HTMLCanvasElement>();

/**
 * Concept 2 gate facade (ChatGPT, painted after the wall strip): the flat wall front with its
 * gateway, the dark passage and grille behind the opening, lifted by `open`. Narrow: three
 * tiles, opening in the middle one; wide: four tiles. Null until loaded.
 */
export function wall2Facade(kind: string, theme: string, wide: boolean, open: number) {
  const set = blockSet(kind, theme);
  const t = wall2Tex(kind, theme);
  const g = wide ? "g3" : "g1";
  const box = set ? W2META[`w2_${set}`]?.[g] : undefined;
  const img = set ? texArt(`w2_${set}_${g}`) : null;
  const grille = set ? texArt(`w2_${set}_grille`) : null;
  if (!t || !box || !img || !grille) return null;
  const o = Math.round(open * 16);
  const key = `${set}:${g}:${o}:${t.flat}`;
  let c = facades.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    if (t.flat) {
      // Under a dungeon ceiling the facade stops at the flat wall's height, like its walls.
      ctx.clearRect(0, 0, c.width, c.height * (1 - t.ht / (W2META[`w2_${set}`]!.wall![1])));
    }
    const [u0, u1, v0] = box;
    const x0 = u0 * c.width, x1 = u1 * c.width, y0 = v0 * c.height;
    ctx.globalCompositeOperation = "destination-over";
    const gw = (x1 - x0) * 1.04;
    const gh = (grille.height * gw) / grille.width;
    const lift = (o / 16) * (c.height - y0) * 0.85;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, c.height - y0);
    ctx.clip();
    ctx.drawImage(grille, (x0 + x1) / 2 - gw / 2, c.height - gh + 4 - lift, gw, gh);
    ctx.restore();
    // An open gateway is shade, so the ground and heroes behind it still show.
    ctx.globalAlpha = 1 - 0.7 * (o / 16);
    ctx.fillStyle = "#24160d";
    ctx.fillRect(x0, y0, x1 - x0, c.height - y0);
    facades.set(key, c);
  }
  return { c, tiles: wide ? 4 : 3, ht: W2META[`w2_${set}`]!.wall![1] };
}
