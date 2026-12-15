// Item icons painted with ChatGPT in the HerpDerp style (src/assets/icons, cut by
// art/gpt-raid-icons/cut.py). Rare and epic items get their metal redone like the held
// weapons (clean steel, bright silver), so an upgrade shows in the bag as well. Legendary items
// keep their own painting; common ones stay rusty as painted.

import { METAL } from "./weapons";
import { spriteUrl } from "./assets";
import { ITEM_ICONS } from "../game/stats";

const FILES = import.meta.glob("../assets/icons/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const URLS: Record<string, string> = Object.fromEntries(
  Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".webp".length), url]),
);

const recoloured = new Map<string, string | "loading">();
const images = new Map<string, HTMLImageElement | HTMLCanvasElement>();
const listeners = new Map<string, HTMLImageElement[]>();

function key(def: string, rarity: string) {
  return METAL[rarity] && rarity !== "relic" ? `${def}|${rarity}` : def;
}

/** Grey, unsaturated pixels are metal: map their brightness onto the rarity's metal ramp. */
function recolour(src: HTMLImageElement, rarity: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  const [lo, hi] = METAL[rarity]!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    if (l < 0.22 || (max - min) / (max || 1) > 0.2) continue; // outline, wood, gold, cloth
    const t = Math.max(0, Math.min(1, (l - 0.25) / 0.6));
    for (let k = 0; k < 3; k++) d[i + k] = Math.round(lo[k] + (hi[k] - lo[k]) * t);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** URL of an item's icon in its rarity's look (falls back to the old atlas icon). */
export function itemIconUrl(def: string, rarity: string, size = 96): string {
  const base = URLS[def];
  if (!base) return spriteUrl(ITEM_ICONS[def] ?? "item_chainSword", size);
  const k = key(def, rarity);
  if (k === def) return base;
  const got = recoloured.get(k);
  if (got && got !== "loading") return got;
  if (!got && typeof Image !== "undefined") {
    recoloured.set(k, "loading");
    const im = new Image();
    im.onload = () => {
      const c = recolour(im, rarity);
      images.set(k, c);
      const url = c.toDataURL();
      recoloured.set(k, url);
      for (const el of listeners.get(k) ?? []) el.src = url;
      listeners.delete(k);
    };
    im.src = base;
  }
  return base;
}

/** An <img> for the bag, shop and loot feed; swaps to the recoloured icon once it is ready. */
export function itemIconImg(def: string, rarity: string, size = 96, cls = ""): HTMLImageElement {
  const el = document.createElement("img");
  el.alt = "";
  el.draggable = false;
  if (cls) el.className = cls;
  el.src = itemIconUrl(def, rarity, size);
  const k = key(def, rarity);
  if (recoloured.get(k) === "loading") listeners.set(k, [...(listeners.get(k) ?? []), el]);
  return el;
}

/** The icon as a drawable for loot on the ground, or null while it loads (use the atlas then). */
export function itemIconImage(def: string, rarity: string): HTMLImageElement | HTMLCanvasElement | null {
  if (!URLS[def] || typeof Image === "undefined") return null;
  const k = key(def, rarity);
  const hit = images.get(k);
  if (hit) return hit;
  if (k !== def) {
    itemIconUrl(def, rarity);
    return images.get(def) ?? loadPlain(def);
  }
  return loadPlain(def);
}

function loadPlain(def: string): HTMLImageElement | null {
  const got = images.get(def);
  if (got) return got as HTMLImageElement;
  const im = new Image();
  im.src = URLS[def];
  images.set(def, im);
  return null;
}

export function hasPaintedIcon(def: string): boolean {
  return !!URLS[def];
}
