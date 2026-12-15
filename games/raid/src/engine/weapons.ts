// Held weapons: the painted pictures of src/assets/combat (ChatGPT, HerpDerp style) turned to the
// rarity's metal, plus the fist sprites of world-sprites.py. They are cached as small canvases at
// the figures' own pixel density and sized to the heroes, so a sword is about half a hero tall.
// While a weapon swings, a fist in the hero's colour grips it. Nothing is drawn with paths: until
// a picture has loaded (they start loading with the game) the weapon is simply not there.

import type { WeaponKind } from "../game/content/movesets";
import { drawSprite } from "./assets";
import { pixelArt } from "./pixelart";

const RES = 2; // canvas pixels per world pixel of the blank fist canvas
/** Painted weapons are scaled down from the full-size ChatGPT originals at 4 px per world px. */
const ART_RES = 4;

export interface WeaponSprite {
  c: HTMLCanvasElement;
  /** Grip point in canvas pixels; the weapon points along +x from there. */
  gx: number;
  gy: number;
  /** Reach of the weapon past the grip, in world pixels. */
  len: number;
  /** Canvas pixels per world pixel. */
  res: number;
}

// Painted weapons (made with ChatGPT in the HerpDerp style, src/assets/combat, 2 px per world px).
// The grip sits on the handle near the pommel.
// `metal`: where the blade or head starts, as a share of the width (recoloured by rarity).
const ART: Partial<Record<WeaponKind, { url: string; grip: number; metal: number }>> = {
  sword: { url: new URL("../assets/combat/sword.png", import.meta.url).href, grip: 0.17, metal: 0.33 },
  axe: { url: new URL("../assets/combat/axe.png", import.meta.url).href, grip: 0.13, metal: 0.6 },
  hammer: { url: new URL("../assets/combat/hammer.png", import.meta.url).href, grip: 0.12, metal: 0.78 },
  dagger: { url: new URL("../assets/combat/dagger.png", import.meta.url).href, grip: 0.15, metal: 0.45 },
  spear: { url: new URL("../assets/combat/spear.png", import.meta.url).href, grip: 0.22, metal: 0.8 },
  scythe: { url: new URL("../assets/combat/scythe.png", import.meta.url).href, grip: 0.12, metal: 0.78 },
};

/**
 * Metal by rarity: common weapons stay rusty as painted, rare ones are clean steel, epic ones
 * bright silver and legendary ones gold. Each ramp runs from shadow to highlight.
 */
export const METAL: Record<string, [number[], number[]] | undefined> = {
  rare: [[60, 64, 70], [200, 204, 210]],
  epic: [[112, 128, 156], [255, 255, 255]],
  relic: [[160, 92, 8], [255, 236, 110]],
};
const metals = new Map<string, WeaponSprite>();

/** The painted weapon with its blade or head redone in the rarity's metal. */
function inMetal(kind: WeaponKind, base: WeaponSprite, rarity: string | undefined): WeaponSprite {
  const ramp = rarity ? METAL[rarity] : undefined;
  if (!ramp) return base;
  const id = `${kind}|${rarity}`;
  const hit = metals.get(id);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = base.c.width;
  c.height = base.c.height;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(base.c, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const x0 = Math.floor(c.width * (ART[kind]?.metal ?? 1));
  const [lo, hi] = ramp;
  for (let y = 0; y < c.height; y++) {
    for (let x = x0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i + 3] < 128) continue;
      const l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
      if (l < 0.2) continue; // keep the dark outline
      // Stretch the painted shading so rust patches read as shade and the shine stays bright.
      const t = Math.max(0, Math.min(1, (l - 0.25) / 0.6));
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(lo[k] + (hi[k] - lo[k]) * t);
    }
  }
  ctx.putImageData(img, 0, 0);
  const ws = { ...base, c };
  metals.set(id, ws);
  return ws;
}
/** Legendary weapons with their own painting (drawn as painted, no metal recolouring). */
const ITEM_ART: Record<string, { url: string; grip: number }> = {
  "weapon.sword.vogt": { url: new URL("../assets/combat/sword_vogt.png", import.meta.url).href, grip: 0.15 },
  "weapon.hammer.millstone": { url: new URL("../assets/combat/hammer_millstone.png", import.meta.url).href, grip: 0.12 },
};

const art = new Map<string, WeaponSprite | "loading">();

function artSprite(key: string, a: { url: string; grip: number } | undefined): WeaponSprite | null {
  if (!a || typeof Image === "undefined") return null;
  const kind = key;
  const got = art.get(kind);
  if (got) return got === "loading" ? null : got;
  art.set(kind, "loading");
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const gx = Math.round(img.width * a.grip);
    // Grip height: middle of the handle at the grip column.
    const col = ctx.getImageData(gx, 0, 1, img.height).data;
    let top = -1;
    let bot = -1;
    for (let y = 0; y < img.height; y++) {
      if (col[y * 4 + 3] > 128) {
        if (top < 0) top = y;
        bot = y;
      }
    }
    const gy = top < 0 ? img.height / 2 : (top + bot + 1) / 2;
    art.set(kind, { c, gx, gy, len: (img.width - gx) / ART_RES, res: ART_RES });
  };
  img.src = a.url;
  return null;
}

const cache = new Map<string, WeaponSprite>();

export function weaponSprite(kind: WeaponKind, _color: string, rarity?: string, def?: string): WeaponSprite | null {
  const own = def ? artSprite(def, ITEM_ART[def]) : null;
  if (own) return own;
  const painted = artSprite(kind, ART[kind]);
  if (painted) return inMetal(kind, painted, rarity);
  // Bare fists hold nothing: a blank canvas, so callers treat them like any other weapon.
  if (kind !== "fist" || typeof document === "undefined") return null;
  let blank = cache.get("fist");
  if (!blank) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    blank = { c, gx: 0, gy: 0, len: 8, res: RES };
    cache.set("fist", blank);
  }
  return blank;
}

/**
 * Draws a weapon with its grip at (x, y) on screen, pointing at angle `ang`. Weapons that point
 * left are flipped so their edge stays on the outside of the swing.
 */
export function drawWeapon(ctx: CanvasRenderingContext2D, ws: WeaponSprite, x: number, y: number, ang: number, zoom: number, flip: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const k = zoom / ws.res;
  ctx.scale(k, flip ? -k : k);
  // Painted art is smooth like the hero sheets.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(ws.c, -ws.gx, -ws.gy);
  ctx.restore();
}

/** A fist gripping the weapon, in the hero's glove or skin colour (pixel sprite fist_<colour>). */
export function drawFist(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number, col: string) {
  const fist = pixelArt(`fist_${col.replace("#", "").toLowerCase()}`) ?? pixelArt("fist_e9b38b");
  if (fist) drawSprite(ctx, fist, x, y, zoom);
}

/** Glove or skin colour of each playable figure, for the fist on the grip. */
export const FIST_COLOR: Record<string, string> = {
  lancelot: "#b8642c",
  jeanne: "#aab2bd",
  robin: "#f1c39c",
  hildegard: "#f1c39c",
  karl: "#f4b09e",
  barde: "#e9b38b",
  nostradamus: "#f0c7a0",
  papst: "#f1c39c",
  glyphosat: "#7a5233",
  kuschelbaer: "#3c3a3d",
};

export function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Painted bows, crossbow and sling: upright bows (belly facing +x), crossbow pointing +x, sling hanging. */
export type RangedArt = "bow_hunting" | "bow_short" | "bow_puddle" | "crossbow" | "sling";
const RANGED_URL: Record<RangedArt, string> = {
  bow_hunting: new URL("../assets/combat/bow_hunting.png", import.meta.url).href,
  bow_short: new URL("../assets/combat/bow_short.png", import.meta.url).href,
  bow_puddle: new URL("../assets/combat/bow_puddle.png", import.meta.url).href,
  crossbow: new URL("../assets/combat/crossbow.png", import.meta.url).href,
  sling: new URL("../assets/combat/sling.png", import.meta.url).href,
};
export interface RangedSprite {
  img: HTMLImageElement;
  res: number;
  /** Bow tips (left-most opaque pixel of the top and bottom rows), in image pixels. */
  tipTop: [number, number];
  tipBot: [number, number];
  /** Middle of the opaque span in the centre row: where the hand holds it. */
  grip: [number, number];
}
const ranged = new Map<RangedArt, RangedSprite | "loading">();

export function rangedArtOf(def: string | undefined): RangedArt {
  if (!def || def === "sling") return "sling";
  if (def.includes(".crossbow.")) return "crossbow";
  if (def === "ranged.bow.short") return "bow_short";
  if (def === "ranged.bow.puddle") return "bow_puddle";
  return "bow_hunting";
}

export function rangedSprite(kind: RangedArt): RangedSprite | null {
  if (typeof Image === "undefined") return null;
  const got = ranged.get(kind);
  if (got) return got === "loading" ? null : got;
  ranged.set(kind, "loading");
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, img.width, img.height).data;
    // Tip = left-most opaque pixel within the top (bottom) 12 % of the image.
    const tip = (from: number, to: number): [number, number] => {
      let best: [number, number] = [img.width / 2, from];
      for (let y = from; y !== to; y += from < to ? 1 : -1) {
        for (let x = 0; x < img.width; x++) {
          if (d[(y * img.width + x) * 4 + 3] > 128) {
            if (x < best[0]) best = [x, y];
            break;
          }
        }
      }
      return best;
    };
    const band = Math.round(img.height * 0.12);
    const my = Math.floor(img.height / 2);
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < img.width; x++) {
      if (d[(my * img.width + x) * 4 + 3] > 128) {
        if (x0 < 0) x0 = x;
        x1 = x;
      }
    }
    const grip: [number, number] = [x0 < 0 ? img.width / 2 : (x0 + x1 + 1) / 2, my];
    ranged.set(kind, { img, res: ART_RES, tipTop: tip(0, band), tipBot: tip(img.height - 1, img.height - 1 - band), grip });
  };
  img.src = RANGED_URL[kind];
  return null;
}

// Start loading the painted weapons with the game, so they are there before the first swing.
for (const [k, a] of Object.entries(ART)) artSprite(k, a);
for (const [k, a] of Object.entries(ITEM_ART)) artSprite(k, a);
for (const k of Object.keys(RANGED_URL) as RangedArt[]) rangedSprite(k);
