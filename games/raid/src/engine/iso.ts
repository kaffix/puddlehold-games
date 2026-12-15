// Isometric projection (same grid as Puddlehold: Siege): world tile (x, y) -> 64 x 32 diamond.
export const TW = 64;
export const TH = 32;

export const isoX = (x: number, y: number) => (x - y) * (TW / 2);
export const isoY = (x: number, y: number) => (x + y) * (TH / 2);

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  dpr = 1;
  w = 800; // css px
  h = 600;
  shake = 0;
  private shakeX = 0;
  private shakeY = 0;

  /** Zoom levels where one sheet pixel (2x art) maps to whole device pixels. */
  steps(): number[] {
    return [0.5, 1, 2].map((p) => p / this.dpr).filter((z) => z >= 0.45);
  }

  update(dt: number) {
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 18);
      this.shakeX = (Math.random() - 0.5) * this.shake;
      this.shakeY = (Math.random() - 0.5) * this.shake;
    } else {
      this.shakeX = this.shakeY = 0;
    }
  }

  // Origin snapped to the device pixel grid so sprites keep their relative positions.
  private ox() {
    return Math.round((isoX(this.x, this.y) * this.zoom + this.shakeX) * this.dpr) / this.dpr;
  }
  private oy() {
    return Math.round((isoY(this.x, this.y) * this.zoom + this.shakeY) * this.dpr) / this.dpr;
  }

  sx(x: number, y: number) {
    return isoX(x, y) * this.zoom - this.ox() + this.w / 2;
  }
  sy(x: number, y: number, z = 0) {
    return (isoY(x, y) - z) * this.zoom - this.oy() + this.h / 2;
  }

  toWorld(px: number, py: number) {
    const a = ((px - this.w / 2) / this.zoom + isoX(this.x, this.y)) / (TW / 2);
    const b = ((py - this.h / 2) / this.zoom + isoY(this.x, this.y)) / (TH / 2);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  visible(pad = 4) {
    const pts = [this.toWorld(0, 0), this.toWorld(this.w, 0), this.toWorld(0, this.h), this.toWorld(this.w, this.h)];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
  }
}
