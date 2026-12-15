import type { Actor } from "./entities";

/** Where an enemy sprite was drawn on screen, in CSS px. */
export interface HitBox {
  a: Actor;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Screen box of a sprite drawn with its anchor (feet) at sx, sy. Frames carry some empty
 * margin around the figure, so the box is trimmed a little at the sides and top.
 */
export function spriteBox(a: Actor, sx: number, sy: number, w: number, h: number, ax: number, ay: number, mirror: boolean): HitBox {
  const left = mirror ? sx - (w - ax) : sx - ax;
  const top = sy - ay;
  const padX = w * 0.15;
  const padY = h * 0.08;
  // A small figure stays at least about 28 px wide, so it can still be hit.
  const grow = Math.max(0, (28 - (w - 2 * padX)) / 2);
  return { a, x0: left + padX - grow, x1: left + w - padX + grow, y0: top + padY, y1: Math.max(sy + 6, top + h) };
}

/**
 * The enemy whose drawn figure is under the screen point, else null. Overlapping figures:
 * the one whose body middle is closest to the point, the front one on a tie.
 */
export function enemyUnder(boxes: readonly HitBox[], px: number, py: number): Actor | null {
  let best: Actor | null = null;
  let bd = Infinity;
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    if (b.a.dead || px < b.x0 || px > b.x1 || py < b.y0 || py > b.y1) continue;
    const d = Math.hypot(px - (b.x0 + b.x1) / 2, py - (b.y0 + b.y1) / 2);
    if (d < bd - 0.5) {
      bd = d;
      best = b.a;
    }
  }
  return best;
}
