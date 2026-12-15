// Coat of arms on a painted HerpDerp banner: the banner's white cloth dyed in the field
// tincture, the heraldic beast (a HerpDerp animal figure, raw frame) set on the cloth.

import { dyed } from "./decor";
import { drawSprite, loadGroups, sprite, type Sprite } from "./assets";
import { worldArt } from "./worldart";
import { CHARGES, TINCTURES, type Crest } from "../game/chronicle";

/** Cloth of decor/banner.png in its own pixels: where the beast goes. */
const CLOTH = { x: 38, y: 70, w: 74, h: 110 };

const cache = new Map<string, HTMLCanvasElement>();

/** The finished banner at the painting's raw size, or null while banner or beast still load. */
export function crestCanvas(c: Crest): HTMLCanvasElement | null {
  const key = `${c.field}.${c.charge}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const banner = dyed("banner", TINCTURES[c.field]?.col ?? TINCTURES[0].col);
  const ch = CHARGES.find((x) => x.id === c.charge) ?? CHARGES[0];
  const beast = sprite(ch.frame);
  if (!banner || !beast || typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = banner.w;
  cv.height = banner.h;
  const g = cv.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(banner.sheet, banner.sx, banner.sy, banner.w, banner.h, 0, 0, banner.w, banner.h);
  // The beast faces the pole (heraldic "dexter"), fitted into the cloth without upscaling past 1.
  const k = Math.min(CLOTH.w / beast.w, CLOTH.h / beast.h, 1.4);
  const w = beast.w * k;
  const h = beast.h * k;
  g.drawImage(beast.sheet, beast.sx, beast.sy, beast.w, beast.h, CLOTH.x + (CLOTH.w - w) / 2, CLOTH.y + (CLOTH.h - h) / 2, w, h);
  cache.set(key, cv);
  return cv;
}

/** Sprite form of the banner for the world renderer (same scale as the painted banner). */
export function crestSprite(c: Crest): Sprite | null {
  const cv = crestCanvas(c);
  const banner = dyed("banner", TINCTURES[c.field]?.col ?? TINCTURES[0].col);
  if (!cv || !banner) return null;
  return { ...banner, sheet: cv, sx: 0, sy: 0 };
}

/** A small <img> of the banner for menus and the lobby (empty until ready). */
export function crestImg(c: Crest, height = 48): HTMLImageElement {
  const el = document.createElement("img");
  el.className = "crest";
  el.alt = "";
  el.style.height = `${height}px`;
  const cv = crestCanvas(c);
  if (cv) el.src = cv.toDataURL();
  return el;
}

export { drawSprite };

let ready: Promise<void> | null = null;

/** Loads the banner painting and every heraldic beast once (menus await it, then redraw). */
export function preloadCrests(): Promise<void> {
  ready ??= (async () => {
    await loadGroups([...new Set(CHARGES.map((c) => c.group))]);
    for (let i = 0; i < 60 && !worldArt("banner"); i++) await new Promise((r) => setTimeout(r, 100));
  })();
  return ready;
}

export function crestsReady(): boolean {
  return !!worldArt("banner") && CHARGES.every((c) => !!sprite(c.frame));
}
