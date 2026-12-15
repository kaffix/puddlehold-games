// Pixel-art downscale for the HerpDerp sprites. They are stored at 2x and drawn at fractional
// scales (0.31 at zoom 1); plain nearest-neighbour sampling then drops rows and columns, so the
// dark outlines break up. This samples one real source pixel per screen pixel (no blending, no
// new colours), but keeps the ink where a screen pixel covers mostly outline and sets the
// silhouette by coverage. Figures re-cut in full colour (`hq`) average their block instead.
// Cached per on-screen pixel size on the sprite canvas.
import { toCanvas } from './assets.js';

const INK_R = 24, INK_G = 14, INK_B = 16;
const INK_SUM = 150;      // r+g+b below this counts as outline ink
const INK_SHARE = 0.67;   // share of ink in a screen pixel's source block that keeps it ink

function source(s) {
  if (s.px) return s.px;
  const { data } = toCanvas(s).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, s.width, s.height);
  const n = s.width * s.height;
  const op = new Uint8Array(n), ink = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (data[i + 3] < 128) continue;
    op[p] = 1;
    if (data[i] + data[i + 1] + data[i + 2] < INK_SUM) ink[p] = 1;
  }
  s.px = { data, op, ink };
  return s.px;
}

// The sprite sampled down to w x h device pixels.
export function sharpened(s, w, h) {
  w = Math.max(1, w | 0); h = Math.max(1, h | 0);
  if (w >= s.width && h >= s.height) return s;
  const id = `${w}x${h}`;
  s.sharp ??= new Map();
  let c = s.sharp.get(id);
  if (c) return c;
  const { data, op, ink } = source(s);
  const sw = s.width, sh = s.height;
  c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sh / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sh / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sw / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / w));
      let cnt = 0, opq = 0, inked = 0, first = -1;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const p = yy * sw + xx;
          cnt++;
          if (op[p]) { opq++; if (first < 0) first = p; }
          if (ink[p]) inked++;
        }
      }
      if (opq * 2 < cnt) continue;
      const o = (y * w + x) * 4;
      if (s.hq) {
        // painted figures (manifest hq): mean colour of the covered pixels, hard silhouette
        let r = 0, g = 0, b = 0;
        for (let yy = y0; yy < y1; yy++) {
          for (let xx = x0; xx < x1; xx++) {
            const p = yy * sw + xx;
            if (op[p]) { r += data[p * 4]; g += data[p * 4 + 1]; b += data[p * 4 + 2]; }
          }
        }
        d[o] = r / opq; d[o + 1] = g / opq; d[o + 2] = b / opq; d[o + 3] = 255;
        continue;
      }
      const cp = Math.min(sh - 1, (y0 + y1) >> 1) * sw + Math.min(sw - 1, (x0 + x1) >> 1);
      if (ink[cp] || inked >= INK_SHARE * cnt) {
        d[o] = INK_R; d[o + 1] = INK_G; d[o + 2] = INK_B;
      } else {
        const p = op[cp] ? cp : first;
        d[o] = data[p * 4]; d[o + 1] = data[p * 4 + 1]; d[o + 2] = data[p * 4 + 2];
      }
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  s.sharp.set(id, c);
  return c;
}
