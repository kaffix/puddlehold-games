// Backing-store budget: Chrome without GPU raster (old or blocklisted driver, hardware
// acceleration off) rasterises the canvas in software, and a 4K backing store drops it to ~10 fps.
// 8.4 MP (one 4K screen) keeps Retina laptops sharp; slow machines step down via `level`.
export const PIXEL_BUDGET = 8.4e6;
const MIN_DPR = 0.5;
// Whole-number fractions of the real ratio keep the pixel art even (see resize); `level` steps
// further down when the frame rate shows the device cannot keep up.
export function pickDpr(real, w, h, level = 0) {
  let k = Math.ceil(real / 2) + level;
  while (real / (k + 1) >= MIN_DPR && w * h * (real / k) ** 2 > PIXEL_BUDGET) k++;
  return Math.max(real / k, Math.min(real, MIN_DPR));
}
