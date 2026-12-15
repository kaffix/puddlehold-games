// Colour effects baked into small per-sprite canvases (HerpDerp v6). Canvas `filter` costs a
// filter pass per draw and Safari does not apply it, so hit flashes, status colours and glows
// are drawn once per sprite frame and effect set, then blitted like any other sprite.
import type { Sprite } from "./assets";

/**
 * Effects, applied in this order: tint:<css colour> (elite colouring), frog, slow, burn,
 * flash (hit), ghost (dodge after-image), glow:<css colour> (soft halo behind the figure).
 * cask (first, caravan only): the grey ram head of the Siege ox cart becomes a wooden water cask.
 */
export type Fx = string;

const cache = new WeakMap<Sprite, Map<string, Sprite>>();
let entries = 0;
const MAX_ENTRIES = 1500;

const COLOR: Record<string, [string, number]> = {
  frog: ["#46c43c", 0.85],
  slow: ["#5aaeff", 0.7],
  burn: ["#c0783a", 0.5],
};

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

/** Recolours the figure with `color` blend (keeps light and shade), then restores its alpha. */
function recolor(g: CanvasRenderingContext2D, base: HTMLCanvasElement, color: string, alpha: number) {
  g.save();
  g.globalCompositeOperation = "color";
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.fillRect(0, 0, base.width, base.height);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "destination-in";
  g.drawImage(base, 0, 0);
  g.restore();
}

function wash(g: CanvasRenderingContext2D, color: string, alpha: number) {
  g.save();
  g.globalCompositeOperation = "source-atop";
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.restore();
}

/** Hit flash (was brightness(2.4)): the figure added onto itself, so colours glow but stay. */
function brighten(g: CanvasRenderingContext2D, base: HTMLCanvasElement) {
  g.save();
  g.globalCompositeOperation = "lighter";
  g.drawImage(base, 0, 0);
  g.globalAlpha = 0.4;
  g.drawImage(base, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "destination-in";
  g.drawImage(base, 0, 0);
  g.restore();
}

/** Cool grey pixels (the iron-capped ram) turn into oak, keeping their light and shade. */
function cask(c: HTMLCanvasElement) {
  const g = c.getContext("2d")!;
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 20) continue;
    const r = d[i];
    const gr = d[i + 1];
    const b = d[i + 2];
    const mx = Math.max(r, gr, b);
    if (mx - Math.min(r, gr, b) >= 30 || mx <= 50 || mx >= 246 || b < r - 14) continue;
    const l = (r + gr + b) / 3 / 185;
    d[i] = Math.min(255, 178 * l);
    d[i + 1] = Math.min(255, 114 * l);
    d[i + 2] = Math.min(255, 60 * l);
  }
  g.putImageData(img, 0, 0);
}

function bake(s: Sprite, fx: Fx[]): Sprite {
  const glow = fx.find((f) => f.startsWith("glow:"))?.slice(5);
  const pad = glow ? Math.ceil(4 * s.ss) : 0;
  const w = s.w + pad * 2;
  const h = s.h + pad * 2;
  const base = canvas(w, h);
  base.getContext("2d")!.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, pad, pad, s.w, s.h);
  if (fx.includes("cask")) cask(base);
  const out = canvas(w, h);
  const g = out.getContext("2d")!;
  g.drawImage(base, 0, 0);
  for (const f of fx) {
    // Elites: warm, saturated colouring (was sepia + saturate); their colour shows in the glow.
    // "tint:=#rrggbb" is a plain recolour (placeholder figures of the new worlds).
    if (f.startsWith("tint:=")) recolor(g, base, f.slice(6), 0.6);
    else if (f.startsWith("tint:")) recolor(g, base, "#d09040", 0.45);
    else if (COLOR[f]) recolor(g, base, COLOR[f][0], COLOR[f][1]);
    else if (f === "flash") brighten(g, base);
    else if (f === "ghost") wash(g, "#f2ece0", 0.5);
  }
  if (glow) {
    // Halo: the silhouette in the glow colour, stamped in rings behind the figure.
    const sil = canvas(w, h);
    const sg = sil.getContext("2d")!;
    sg.drawImage(base, 0, 0);
    sg.globalCompositeOperation = "source-in";
    sg.fillStyle = glow;
    sg.fillRect(0, 0, w, h);
    g.save();
    g.globalCompositeOperation = "destination-over";
    for (const [r, a] of [[pad, 0.14], [pad * 0.66, 0.22], [pad * 0.33, 0.32]] as const) {
      g.globalAlpha = a;
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        g.drawImage(sil, Math.cos(ang) * r, Math.sin(ang) * r);
      }
    }
    g.restore();
  }
  return { sheet: out, sx: 0, sy: 0, w, h, ax: s.ax + pad, ay: s.ay + pad, ss: s.ss, faceLeft: s.faceLeft };
}

/** The sprite with the effects baked in (the sprite itself when there are none). */
export function withFx(s: Sprite, fx: Fx[]): Sprite {
  if (!fx.length || typeof document === "undefined") return s;
  const key = fx.join("|");
  let m = cache.get(s);
  const hit = m?.get(key);
  if (hit) return hit;
  if (entries > MAX_ENTRIES) {
    // Rarely reached; dropping the per-sprite maps is enough (they are rebuilt on demand).
    entries = 0;
    sprites.forEach((sp) => cache.delete(sp));
    sprites.clear();
  }
  const b = bake(s, fx);
  if (!m) {
    m = new Map();
    cache.set(s, m);
    sprites.add(s);
  }
  m.set(key, b);
  entries++;
  return b;
}
const sprites = new Set<Sprite>();
