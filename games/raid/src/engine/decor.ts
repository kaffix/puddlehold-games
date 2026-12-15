// Props of the Sultanate and the Shogunate that the Siege sheets lack: palms, cherry trees,
// bamboo, obelisks, stone lanterns, and the puzzle pieces (mirrors, light, crystals, bells,
// wake stones, cages, defend banners). Only pictures: the painted pieces of worldart.ts and
// the pixel glows of pixelart.ts. Coordinates are iso px at zoom 1 with the tile's north
// corner at (0, 0); the foot of a prop stands on the tile centre (0, 16).

import { cached } from "./props";
import { drawSprite, sprite, type Sprite } from "./assets";
import { pixelArt } from "./pixelart";
import { worldArt } from "./worldart";

/** Soft light behind a lit piece: a pixel glow (glow_<name> of world-sprites.py). */
function glow(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale = 1) {
  const g = pixelArt(`glow_${name}`);
  if (g) drawSprite(ctx, g, x, y, scale);
}

function shadow(ctx: CanvasRenderingContext2D, rx: number, ry = rx * 0.45) {
  ctx.beginPath();
  ctx.ellipse(0, 18, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,.22)";
  ctx.fill();
}

type Prop = { c: HTMLCanvasElement; ox: number; oy: number };

const BELL_COLORS = ["#e3343a", "#3a6fd8", "#f2c23a", "#3fae3a"];

// The event well (art/gpt-raid/shrines/sebil): one fountain in every world, nothing religious
// (revision 11.11.2026). 4 image px per world px; the foot stands on the tile centre.
const WELL_ART: Record<string, string> = {
  on: new URL("../assets/shrines/sebil_on.png", import.meta.url).href,
  off: new URL("../assets/shrines/sebil_off.png", import.meta.url).href,
};
const wellImgs = new Map<string, HTMLImageElement>();

/** The well picture once it has loaded (starts loading on first ask), else null. */
function wellImage(key: string): HTMLImageElement | null {
  let img = wellImgs.get(key);
  if (!img) {
    if (typeof Image === "undefined" || !WELL_ART[key]) return null;
    img = new Image();
    img.src = WELL_ART[key];
    wellImgs.set(key, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function wellArt(ctx: CanvasRenderingContext2D, img: HTMLImageElement, used: boolean) {
  shadow(ctx, 18);
  if (!used) glow(ctx, "green", 0, -30, 1.1);
  const w = img.naturalWidth / 4;
  const h = img.naturalHeight / 4;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, -w / 2, 20 - h, w, h);
}

function cursedChest(ctx: CanvasRenderingContext2D, state: number) {
  const ch = sprite(state === 2 ? "chest_open" : "chest");
  // Drawn as large as the normal chest (DRAW_SCALE.chest in render.ts).
  if (state !== 2) glow(ctx, state === 1 ? "red" : "purple", 0, 2, 1.1);
  if (ch) drawSprite(ctx, ch, 0, 16, 1.35);
  const mark = worldArt("mark_curse");
  if (state === 0 && mark) drawSprite(ctx, mark, 0, -16, 1);
}

/**
 * Cached drawing of a new-world prop. `kind` is the map character (T, y, Q, G, J, Z, N, X, V, M)
 * or an event prop ("shrine", "cursed"); `theme` picks the look of trees and stones.
 */
export function decorProp(kind: string, theme: string, variant: number, state: number, scale: number, t = 0): Prop {
  const anim = kind === "M" ? Math.floor(t * 8) % 16 : 0;
  // Event well (map kind "shrine"): the picture once loaded (the key changes then).
  const art = kind === "shrine" ? wellImage(state === 1 ? "off" : "on") : null;
  const painted = kind === "shrine" ? null : puzzleArt(kind, theme, variant, state);
  // the cursed chest's marker is a picture too: cache again once it has loaded
  const lit = pixelArt("glow_green") ? "g" : ""; // the glows load with the pixel art; cache again once there
  const tag = (art || painted || (kind === "cursed" && worldArt("mark_curse")) ? "art" : "") + lit;
  return cached(`decor:${kind}:${theme}:${variant}:${state}:${anim}${tag}`, scale, 120, 140, 60, 104, (ctx) => {
    if (painted) {
      // Painted piece (art/gpt-raid/decor): soft glow for lit states, the scroll floats.
      if (painted.glow) glow(ctx, painted.glow, 0, -painted.s.h / painted.s.ss / 2 + 14);
      const bob = kind === "M" ? Math.sin((anim / 8) * 3) * 2 - 6 : 0;
      if (kind === "M") shadow(ctx, 9, 3);
      drawSprite(ctx, painted.s, 0, 17 + bob, 1, painted.mirror);
      return;
    }
    if (kind === "shrine" && art) wellArt(ctx, art, state === 1);
    else if (kind === "cursed") cursedChest(ctx, state);
  });
}

const tints = new Map<string, Sprite>();

/** A painted sprite with its white parts (bell band, banner cloth) dyed in `col`. */
export function dyed(key: string, col: string): Sprite | null {
  const base = worldArt(key);
  if (!base || typeof document === "undefined") return base;
  const id = `${key}:${col}`;
  let t = tints.get(id);
  if (!t) {
    const c = document.createElement("canvas");
    c.width = base.w;
    c.height = base.h;
    const g = c.getContext("2d")!;
    g.drawImage(base.sheet, base.sx, base.sy, base.w, base.h, 0, 0, base.w, base.h);
    const d = g.getImageData(0, 0, c.width, c.height);
    const [r, gg, b] = [1, 3, 5].map((i) => parseInt(col.slice(i, i + 2), 16));
    for (let i = 0; i < d.data.length; i += 4) {
      const mn = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]);
      const mx = Math.max(d.data[i], d.data[i + 1], d.data[i + 2]);
      if (d.data[i + 3] === 0 || mn < 150 || mx - mn > 40) continue;
      const l = mx / 255;
      d.data[i] = r * l;
      d.data[i + 1] = gg * l;
      d.data[i + 2] = b * l;
    }
    g.putImageData(d, 0, 0);
    t = { ...base, sheet: c, sx: 0, sy: 0 };
    tints.set(id, t);
  }
  return t;
}

/** Painted look of a puzzle piece, null while it loads (the drawn one stands in). */
function puzzleArt(kind: string, theme: string, variant: number, state: number): { s: Sprite; glow?: string; mirror?: boolean } | null {
  const jp = theme === "japan" || theme === "jcastle";
  const pick = (key: string, glow?: string, mirror?: boolean) => {
    const s = worldArt(key);
    return s ? { s, glow, mirror } : null;
  };
  switch (kind) {
    case "Q":
      if (jp) return pick(state === 1 ? "plantern_on" : "plantern_off", state === 1 ? "amber" : undefined);
      return pick(`${theme === "tomb" ? "windtomb" : "windsand"}_${state === 1 ? "on" : "off"}`, state === 1 ? "blue" : undefined);
    case "G":
      return pick("sundisc", "gold");
    case "J":
      return pick(state % 2 ? "mirror_1" : "mirror_0");
    case "Z":
      return pick(state === 1 ? "crystal_on" : "crystal_off", state === 1 ? "violet" : undefined);
    case "N": {
      const s = dyed(state === 2 ? "bell_1" : "bell_0", BELL_COLORS[variant % 4]);
      return s ? { s } : null;
    }
    case "X":
      return pick(state === 9 ? "cage_open" : "cage_closed");
    case "V": {
      const s = dyed("banner", state === 2 ? "#f2c23a" : state === 1 ? "#e3343a" : "#3a6fd8");
      return s ? { s } : null;
    }
    case "M":
      return pick("scroll");
  }
  return null;
}

/** Themes whose trees and stones come from decorProp instead of the Siege sprites. */
export const DECOR_THEMES = new Set(["desert", "palace", "tomb", "japan", "jcastle", "volcano"]);

export const BELL_COLOR = BELL_COLORS;
