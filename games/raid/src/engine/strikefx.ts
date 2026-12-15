// Painted strike effects (made with ChatGPT in the HerpDerp style, src/assets/combat): one strip
// of 5 equal frames per strike shape, scaled down from the full-size originals to 4 px per world px. Frames are aligned so they play in place.

import type { StrikeShape } from "../game/content/movesets";

const FRAMES = 5;
const RES = 4;
const URLS: Record<StrikeShape, string> = {
  arc: new URL("../assets/combat/fx_arc.png", import.meta.url).href,
  thrust: new URL("../assets/combat/fx_thrust.png", import.meta.url).href,
  slam: new URL("../assets/combat/fx_slam.png", import.meta.url).href,
  spin: new URL("../assets/combat/fx_spin.png", import.meta.url).href,
};

export interface FxStrip {
  img: HTMLCanvasElement;
  /** Size of one frame in world pixels. */
  w: number;
  h: number;
}

const strips = new Map<StrikeShape, FxStrip | "loading">();
const tinted = new Map<string, HTMLCanvasElement>();

export function fxStrip(shape: StrikeShape): FxStrip | null {
  if (typeof Image === "undefined") return null;
  const got = strips.get(shape);
  if (got) return got === "loading" ? null : got;
  strips.set(shape, "loading");
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")?.drawImage(img, 0, 0);
    strips.set(shape, { img: c, w: img.width / FRAMES / RES, h: img.height / RES });
  };
  img.src = URLS[shape];
  return null;
}

/** The strip washed towards a colour (element glow), keeping the dark outline. */
function tintStrip(shape: StrikeShape, s: FxStrip, col: string): HTMLCanvasElement {
  const id = `${shape}|${col}`;
  const hit = tinted.get(id);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = s.img.width;
  c.height = s.img.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(s.img, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = col;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(s.img, 0, 0);
  tinted.set(id, c);
  return c;
}

/**
 * Draws frame `f` (0..1 over the strike) centred at (x, y), its long side along `ang`.
 * `k` is screen pixels per world pixel; `flipY` mirrors it across its long side.
 */
export function drawFxFrame(
  ctx: CanvasRenderingContext2D,
  shape: StrikeShape,
  s: FxStrip,
  f: number,
  x: number,
  y: number,
  ang: number,
  k: number,
  flipY: boolean,
  opt: { tint?: string | null; glow?: string | null; anchorX?: number } = {},
) {
  const i = Math.min(FRAMES - 1, Math.max(0, Math.floor(f * FRAMES)));
  const src = opt.tint ? tintStrip(shape, s, opt.tint) : s.img;
  const cw = s.img.width / FRAMES;
  const ch = s.img.height;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(k / RES, (flipY ? -k : k) / RES);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (opt.glow) {
    ctx.shadowColor = opt.glow;
    ctx.shadowBlur = 10;
  }
  const ax = opt.anchorX ?? 0.5;
  ctx.drawImage(src, i * cw, 0, cw, ch, -cw * ax, -ch / 2, cw, ch);
  ctx.restore();
}

// Painted upgrade effects (ChatGPT, art/gpt-raid-icons): one strip of 5 frames per effect,
// 96x64 each: sparks (cream, tinted per rarity), legendary glint, fire, ice and lightning.
export type UpFx = "spark" | "glint" | "fire" | "ice" | "bolt";
const UP_URLS: Record<UpFx, string> = {
  spark: new URL("../assets/combat/fx_up_spark.png", import.meta.url).href,
  glint: new URL("../assets/combat/fx_up_glint.png", import.meta.url).href,
  fire: new URL("../assets/combat/fx_up_fire.png", import.meta.url).href,
  ice: new URL("../assets/combat/fx_up_ice.png", import.meta.url).href,
  bolt: new URL("../assets/combat/fx_up_bolt.png", import.meta.url).href,
};
const ups = new Map<string, HTMLCanvasElement | "loading">();

function upStrip(name: UpFx, tint?: string | null): HTMLCanvasElement | null {
  if (typeof Image === "undefined") return null;
  const id = `${name}|${tint ?? ""}`;
  const got = ups.get(id);
  if (got) return got === "loading" ? null : got;
  const base = ups.get(`${name}|`);
  if (tint && base && base !== "loading") {
    // Sparks are painted cream so they can take the rarity colour; the outline stays dark.
    const c = document.createElement("canvas");
    c.width = base.width;
    c.height = base.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(base, 0, 0);
    ups.set(id, c);
    return c;
  }
  if (!ups.has(`${name}|`)) {
    ups.set(`${name}|`, "loading");
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")?.drawImage(img, 0, 0);
      ups.set(`${name}|`, c);
    };
    img.src = UP_URLS[name];
  }
  return null;
}

/**
 * Draws frame `f` (0..1) of an upgrade effect centred at (x, y), `h` screen pixels tall.
 * Returns false while the strip is still loading, so the caller can draw a fallback.
 */
export function drawUpFx(ctx: CanvasRenderingContext2D, name: UpFx, f: number, x: number, y: number, h: number, tint?: string | null, alpha = 1): boolean {
  const s = upStrip(name, tint);
  if (!s) return false;
  const i = Math.min(FRAMES - 1, Math.max(0, Math.floor(f * FRAMES)));
  const cw = s.width / FRAMES;
  const w = (h * cw) / s.height;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(s, i * cw, 0, cw, s.height, x - w / 2, y - h / 2, w, h);
  ctx.restore();
  return true;
}
