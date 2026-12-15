// Backing-store size (HerpDerp v6, from Puddlehold: Survivor). The canvas uses the device pixel
// ratio, very dense screens a whole-number fraction of it (3 -> 1.5, scaled 2x by the browser),
// and the whole store stays under a pixel budget of one 4K screen (Survivor uses 4.2 M; Raid keeps
// Retina laptops sharp). It never drops below that on slow frames: a halved store blurs every
// figure (2026-11-03: no quality drop).
export const PIXEL_BUDGET = 8.4e6;
const MIN_DPR = 0.5;

export function pickDpr(real: number, w: number, h: number): number {
  let k = Math.ceil(real / 2);
  while (real / (k + 1) >= MIN_DPR && w * h * (real / k) ** 2 > PIXEL_BUDGET) k++;
  return Math.max(real / k, Math.min(real, MIN_DPR));
}
