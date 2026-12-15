// Pixel sprites of the world pieces that used to be drawn with canvas paths (scripts/world-sprites.py,
// HerpDerp look: ink outline, light from the top left, 1x art grid doubled with nearest neighbour).
// manifest.json gives each picture's anchor in sheet px. All pictures start loading at once and are
// tiny, so they are there before a mission draws its first frame.

import type { Sprite } from "./assets";
import MANIFEST from "../assets/world/manifest.json";

const FILES = import.meta.glob("../assets/world/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const META = MANIFEST as unknown as Record<string, { w: number; h: number; ax: number; ay: number; ss: number }>;
const URLS: Record<string, string> = {};
for (const [path, url] of Object.entries(FILES)) URLS[path.replace(/^.*\/(.+)\.png$/, "$1")] = url;

const loaded = new Map<string, Sprite>();
const started = new Set<string>();

/** The sprite once loaded (starts loading on first ask), else null. */
export function pixelArt(key: string): Sprite | null {
  const hit = loaded.get(key);
  if (hit) return hit;
  const m = META[key];
  if (!m || !URLS[key] || started.has(key) || typeof Image === "undefined") return null;
  started.add(key);
  const img = new Image();
  img.onload = () => loaded.set(key, { sheet: img, sx: 0, sy: 0, w: m.w, h: m.h, ax: m.ax, ay: m.ay, ss: m.ss, faceLeft: false });
  img.src = URLS[key];
  return null;
}

/** Starts loading every picture; they are small and used all over the missions. */
export function preloadPixelArt() {
  for (const k of Object.keys(URLS)) pixelArt(k);
}
preloadPixelArt();

export function hasPixelArt(key: string) {
  return !!URLS[key];
}
