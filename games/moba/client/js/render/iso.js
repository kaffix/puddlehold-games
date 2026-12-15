// Isometric projection: world tiles (x, y) -> screen diamonds TW x TH.
export const TW = 64;
export const TH = 32;

export function isoX(x, y) {
  return (x - y) * (TW / 2);
}

export function isoY(x, y) {
  return (x + y) * (TH / 2);
}

// Zoom levels where a sheet pixel (drawn 2:1 at zoom 1) covers exactly half, one or two
// device pixels, so pixel art neither blurs nor shows uneven pixel columns. On a 125 % or
// 150 % desktop scale the steps shift accordingly (a camera computes them from its dpr).
export const ZOOM_STEPS = [0.5, 1, 2];
export const PIXEL_STEPS = [0.25, 0.5, 1]; // sheet px -> device px at dpr 1 (2x sheets)
export function zoomSteps(dpr = 1) {
  return PIXEL_STEPS.map((p) => (p * 2) / dpr);
}

export class Camera {
  constructor() {
    this.x = 64;
    this.y = 64;
    this._zoom = 1;
    this.dpr = 1;
    this.w = 800;
    this.h = 600;
    this.follow = true;
  }

  get zoom() { return this._zoom; }

  // Any requested zoom lands on a step: the nearest one, or the next step in the requested
  // direction when the nearest is the current level (so wheel ticks always move).
  set zoom(v) {
    const steps = this.steps;
    const cur = this._zoom;
    let best = steps[0];
    for (const z of steps) if (Math.abs(z - v) < Math.abs(best - v)) best = z;
    if (best === cur && v !== cur) {
      const i = steps.indexOf(cur);
      best = steps[Math.max(0, Math.min(steps.length - 1, i + (v > cur ? 1 : -1)))];
    }
    this._zoom = best;
  }

  get steps() { return zoomSteps(this.dpr || 1); }

  // After the pixel ratio is known the current zoom re-snaps to the largest pixel-exact step
  // that does not exceed it (so a 125 % or 150 % desktop starts a little smaller, never larger;
  // the epsilon keeps a step that equals the value from losing to float rounding).
  setDpr(dpr) {
    this.dpr = dpr;
    const v = this._zoom, steps = this.steps;
    let best = steps[0];
    for (const z of steps) if (z <= v + 1e-9) best = z;
    this._zoom = best;
  }

  // The camera origin is snapped to the device pixel grid, so the whole scene moves in whole
  // pixels and sprites keep their relative positions while scrolling.
  originX() { return Math.round(isoX(this.x, this.y) * this.zoom * this.dpr) / this.dpr; }
  originY() { return Math.round(isoY(this.x, this.y) * this.zoom * this.dpr) / this.dpr; }

  toScreen(x, y, z = 0) {
    return {
      x: isoX(x, y) * this.zoom - this.originX() + this.w / 2,
      y: (isoY(x, y) - z) * this.zoom - this.originY() + this.h / 2,
    };
  }

  toWorld(px, py) {
    const a = ((px - this.w / 2) / this.zoom + isoX(this.x, this.y)) / (TW / 2);
    const b = ((py - this.h / 2) / this.zoom + isoY(this.x, this.y)) / (TH / 2);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  // World-space bounding box of the visible screen, padded for tall sprites.
  visibleBounds(pad = 6) {
    const pts = [this.toWorld(0, 0), this.toWorld(this.w, 0), this.toWorld(0, this.h), this.toWorld(this.w, this.h)];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return {
      x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad,
      y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad,
    };
  }
}
