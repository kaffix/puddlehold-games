// Crisp figures at any zoom (HerpDerp v6). Raid's zoom follows the window width (~22 tiles
// across), so a 2x sheet pixel rarely lands on whole device pixels and the browser blurs every
// figure a little. Like Siege's @1 variants and Lords' pixelstyle.js, each figure frame is
// sampled down once to its exact on-screen size in device pixels: mean colour of the covered
// sheet pixels and a hard silhouette, so the dark outline stays solid. Cached per frame and size.
import type { Sprite } from "./assets";

const ALPHA = 128;
interface Src {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}
const sources = new WeakMap<Sprite, Src | null>();
const sized = new WeakMap<Sprite, Map<number, HTMLCanvasElement>>();

function source(s: Sprite): Src | null {
  if (sources.has(s)) return sources.get(s)!;
  let src: Src | null = null;
  try {
    const c = document.createElement("canvas");
    c.width = s.w;
    c.height = s.h;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, 0, 0, s.w, s.h);
    src = { data: g.getImageData(0, 0, s.w, s.h).data, w: s.w, h: s.h };
  } catch {
    src = null; // tainted or unavailable: fall back to the browser's scaling
  }
  sources.set(s, src);
  return src;
}

/** The frame resampled to w x h device pixels, or null when it cannot be read. */
export function downsample(s: Sprite, w: number, h: number): HTMLCanvasElement | null {
  const key = w * 4096 + h;
  let m = sized.get(s);
  const hit = m?.get(key);
  if (hit) return hit;
  const src = source(s);
  if (!src) return null;
  const { data, w: sw, h: sh } = src;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * sh) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * sw) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / w));
      let cnt = 0;
      let opq = 0;
      let r = 0;
      let gg = 0;
      let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * sw + xx) * 4;
          cnt++;
          if (data[p + 3] >= ALPHA) {
            opq++;
            r += data[p];
            gg += data[p + 1];
            b += data[p + 2];
          }
        }
      }
      if (opq * 2 < cnt) continue;
      const o = (y * w + x) * 4;
      d[o] = r / opq;
      d[o + 1] = gg / opq;
      d[o + 2] = b / opq;
      d[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  if (!m) {
    m = new Map();
    sized.set(s, m);
  }
  m.set(key, c);
  return c;
}

/**
 * Draws a sprite like drawSprite, but when it is shrunk on screen it uses the exact-size
 * version, placed on whole device pixels. `ctx` carries the dpr transform.
 */
export function drawCrisp(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, scale: number, mirror: boolean, dpr: number): boolean {
  const k = (scale / s.ss) * dpr; // device px per sheet px
  if (k >= 0.95 || typeof document === "undefined") return false;
  const w = Math.max(1, Math.round(s.w * k));
  const h = Math.max(1, Math.round(s.h * k));
  const c = downsample(s, w, h);
  if (!c) return false;
  const ax = s.ax * k;
  const ay = s.ay * k;
  const left = Math.round(mirror ? x * dpr + ax - w : x * dpr - ax);
  const top = Math.round(y * dpr - ay);
  ctx.save();
  ctx.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? left + w : left, top);
  ctx.drawImage(c, 0, 0);
  ctx.restore();
  return true;
}
