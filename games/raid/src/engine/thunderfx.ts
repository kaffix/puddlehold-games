// Thunderstorm lightning strike in the HerpDerp v6 look, all from pixel sprites of
// scripts/world-sprites.py (bolt_<n> and the thin bolt_<n>t, glow_strike, spark_*, scorch_<n>,
// ember_*, smoke_puff): a jagged bolt from the sky with forks, a double flicker, a white screen
// flash, sparks and a pressure ring at the impact and a scorch mark that fades on the ground.
// The bolt, scorch and sparks come from a seed taken from the strike position, so host and guests
// see the same strike. Only the flat pressure ring is still placed as pixel squares.

import { drawSprite } from "./assets";
import { pixelArt } from "./pixelart";

/** How long a strike's fx lives (bolt, sparks and scorch mark). */
export const THUNDER_DUR = 1.4;

const OUTLINE = "#241a3c";
const GLOW = "#9fd4ff";
const CORE = "#fffbe8";

/** Small deterministic random numbers (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function strikeSeed(x: number, y: number) {
  return (Math.round(x * 97) * 73856093) ^ (Math.round(y * 89) * 19349663);
}

/** Size of one art pixel on screen. */
export function pixelSize(zoom: number) {
  return Math.max(2, Math.round(2.5 * zoom));
}

/** Is the bolt visible at time t (seconds since impact)? A double flicker, then gone. */
export function boltOn(t: number) {
  return t < 0.07 || (t >= 0.11 && t < 0.26);
}

/** Strength of the white screen flash at time t, 0..1. */
export function flashAt(t: number) {
  if (t < 0.07) return 1;
  if (t < 0.11) return 0.25;
  if (t < 0.3) return 0.7 * (1 - (t - 0.11) / 0.19);
  return 0;
}

/**
 * The bolt and the impact burst, over the whole scene. (sx, sy) is the impact point on screen,
 * p the size of an art pixel, t the time since impact.
 */
export function drawStrike(ctx: CanvasRenderingContext2D, sx: number, sy: number, p: number, t: number, seed: number) {
  const ox = Math.round(sx / p) * p;
  const oy = Math.round(sy / p) * p;
  ctx.save();
  // Glow pooled on the ground under the strike.
  const pool = pixelArt("glow_strike");
  if (pool && t < 0.5) {
    ctx.globalAlpha = 1 - t / 0.5;
    drawSprite(ctx, pool, ox, oy, p);
    ctx.globalAlpha = 1;
  }
  if (boltOn(t)) {
    // The second flicker takes a slightly different path, like a real return stroke.
    const v = ((seed >>> 0) + (t >= 0.11 ? 1 : 0)) % 4;
    const thin = t > 0.2; // the channel thins out before it vanishes
    const bolt = pixelArt(`bolt_${v}${thin ? "t" : ""}`);
    if (bolt) drawSprite(ctx, bolt, ox, oy, p);
  }
  // Pressure ring spreading flat over the ground.
  if (t < 0.45) {
    const k = t / 0.45;
    const rx = (5 + 20 * k) * p;
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = Math.round((ox + Math.cos(a) * rx) / p) * p;
      const y = Math.round((oy + Math.sin(a) * rx * 0.5) / p) * p;
      ctx.fillStyle = OUTLINE;
      ctx.globalAlpha = 1 - k;
      ctx.fillRect(x - p, y - p, p * 3, p * 3);
      ctx.fillStyle = i % 2 ? GLOW : CORE;
      ctx.fillRect(x, y, p, p);
    }
    ctx.globalAlpha = 1;
  }
  // Sparks thrown up and out, falling back down.
  if (t < 0.7) {
    const r = rng(seed ^ 0x5bd1e995);
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2;
      const v = 20 + r() * 30;
      const up = 30 + r() * 40;
      const life = 0.4 + r() * 0.3;
      if (t > life) continue;
      const x = Math.round((ox + Math.cos(a) * v * t * p) / p) * p;
      const y = Math.round((oy + Math.sin(a) * v * 0.5 * t * p - (up * t - 160 * t * t) * p) / p) * p;
      ctx.globalAlpha = t > life * 0.6 ? 1 - (t - life * 0.6) / (life * 0.4) : 1;
      const sp = pixelArt(i % 3 ? "spark_y" : "spark_w");
      if (sp) drawSprite(ctx, sp, x + p, y + p, p);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Charred, smoking spot on the ground where the bolt hit; fades over the fx's life. */
export function drawScorch(ctx: CanvasRenderingContext2D, sx: number, sy: number, p: number, t: number, seed: number) {
  const ox = Math.round(sx / p) * p;
  const oy = Math.round(sy / p) * p;
  const fade = t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / (THUNDER_DUR - 0.6));
  if (fade <= 0) return;
  const r = rng(seed ^ 0x2545f491);
  ctx.save();
  ctx.globalAlpha = 0.75 * fade;
  const blot = pixelArt(`scorch_${(seed >>> 0) % 4}`);
  if (blot) drawSprite(ctx, blot, ox, oy, p);
  // Embers glowing in the middle at first.
  if (t < 0.9) {
    ctx.globalAlpha = 1 - t / 0.9;
    for (let i = 0; i < 7; i++) {
      const e = pixelArt(i % 2 ? "ember_a" : "ember_b");
      const x = ox + Math.round((r() - 0.5) * 12) * p;
      const y = oy + Math.round((r() - 0.5) * 5) * p;
      if (e) drawSprite(ctx, e, x + p / 2, y + p / 2, p);
    }
  }
  // Wisps of smoke rising.
  ctx.globalAlpha = 0.5 * fade;
  const puff = pixelArt("smoke_puff");
  for (let i = 0; i < 5; i++) {
    const x0 = (r() - 0.5) * 14;
    const delay = r() * 0.4;
    const k = t - delay;
    if (k < 0) continue;
    const y = Math.round(-k * 22 - r() * 2);
    const x = Math.round(x0 + Math.sin(k * 6 + i) * 1.5);
    if (puff) drawSprite(ctx, puff, ox + x * p + p, oy + y * p + p, p);
  }
  ctx.restore();
}
