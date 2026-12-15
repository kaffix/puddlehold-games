/* Trodden dirt road along the current enemy route; redrawn into a canvas only when the path changes */
import { EXIT, SPAWN, W } from '../logic/config';
import { nextCell } from '../logic/path';
import { CS, INK, SS } from './textures';

export function routePoints(D: Int16Array): Array<[number, number]> {
  const pts: Array<[number, number]> = [[SPAWN.x, SPAWN.y]];
  let x = SPAWN.x, y = SPAWN.y;
  while (D[y * W + x]! > 0) {
    const n = nextCell(D, x, y);
    if (!n) break;
    x = n.x; y = n.y; pts.push([x, y]);
  }
  return pts;
}

function trace(c: CanvasRenderingContext2D, pts: Array<[number, number]>, u: number): void {
  c.beginPath();
  pts.forEach(([x, y], i) => { const px = (x + 0.5) * u, py = (y + 0.5) * u; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
}

/** Rounded square path; arcTo instead of roundRect, which Safari before 16 and Firefox before 112 lack (ZAU-01) */
function roundBox(c: CanvasRenderingContext2D, x: number, y: number, d: number, r: number): void {
  c.moveTo(x + r, y);
  c.arcTo(x + d, y, x + d, y + d, r); c.arcTo(x + d, y + d, x, y + d, r);
  c.arcTo(x, y + d, x, y, r); c.arcTo(x, y, x + d, y, r);
  c.closePath();
}

/** Cobbled yard in front of the barracks and the castle, so the road runs into the buildings */
function yards(c: CanvasRenderingContext2D, u: number, grow: number): void {
  c.beginPath();
  for (const g of [SPAWN, EXIT]) {
    const r = u * (0.62 + grow), cx = (g.x + 0.5) * u, cy = (g.y + 0.5) * u;
    roundBox(c, cx - r, cy - r, 2 * r, u * 0.28);
  }
}

/** Paints the road in the HerpDerp look: an ink rim around a band of the doodle dirt texture, ending in cobbled yards
    at the gate and the castle. The canvas is SS times the world size; `tile` is one cell of road surface at that scale. */
export function drawRoad(c: CanvasRenderingContext2D, D: Int16Array, tile: HTMLCanvasElement, cobble?: HTMLCanvasElement): void {
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  const pts = routePoints(D), u = CS * SS;
  if (D[SPAWN.y * W + SPAWN.x]! < 0 || pts.length < 2) return;
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = INK; c.lineWidth = u * 0.62; trace(c, pts, u); c.stroke();
  if (cobble) { c.fillStyle = INK; yards(c, u, 0.05); c.fill(); }
  c.strokeStyle = c.createPattern(tile, 'repeat') ?? '#a58659'; c.lineWidth = u * 0.52; trace(c, pts, u); c.stroke();
  if (cobble) { c.fillStyle = c.createPattern(cobble, 'repeat') ?? '#8a8478'; yards(c, u, 0); c.fill(); }
  // worn middle track
  c.globalAlpha = 0.18; c.strokeStyle = '#fff1c2'; c.lineWidth = u * 0.18; trace(c, pts, u); c.stroke();
  c.restore();
}
