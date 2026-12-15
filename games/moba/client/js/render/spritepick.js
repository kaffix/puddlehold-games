// Mouse hit test against a sprite exactly where drawSprite puts it, so hovering and clicking
// a building matches its art (the anchor sits well above the sprite's bottom edge).

import { toCanvas } from './draw.js';

// Coarse opacity mask per sprite: one bit per CELL x CELL asset pixels, grown by one cell
// so the outline stays easy to hit.
const CELL = 4;
const ALPHA = 40;
const masks = new WeakMap();

function maskOf(img) {
  if (masks.has(img)) return masks.get(img);
  let mask = null;
  try {
    const data = toCanvas(img).getContext('2d').getImageData(0, 0, img.width, img.height).data;
    const cols = Math.ceil(img.width / CELL), rows = Math.ceil(img.height / CELL);
    const raw = new Uint8Array(cols * rows);
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (data[(y * img.width + x) * 4 + 3] > ALPHA) raw[((y / CELL) | 0) * cols + ((x / CELL) | 0)] = 1;
      }
    }
    const bits = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!raw[r * cols + c]) continue;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr, cc = c + dc;
            if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) bits[rr * cols + cc] = 1;
          }
        }
      }
    }
    mask = { cols, bits };
  } catch {
    // No pixel access (no 2D context, tainted canvas): the drawn rectangle has to do.
  }
  masks.set(img, mask);
  return mask;
}

// True when screen point (px, py) lands on img drawn with its anchor at screen (sx, sy).
export function spriteHit(img, sx, sy, zoom, scale, px, py) {
  const zf = (zoom * scale) / (img.ss || 1);
  const u = (px - sx) / zf + img.ax;
  const v = (py - sy) / zf + img.ay;
  if (u < 0 || v < 0 || u >= img.width || v >= img.height) return false;
  const m = maskOf(img);
  if (!m) return true;
  return m.bits[((v / CELL) | 0) * m.cols + ((u / CELL) | 0)] === 1;
}
