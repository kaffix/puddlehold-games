import { DIRS, EXIT, H, W } from './config';

export interface Cell { x: number; y: number }

/* Breitensuche vom Ausgang: Abstand jeder Zelle zur Burg, -1 = nicht erreichbar */
export function field(grid: ArrayLike<number>): Int16Array {
  const D = new Int16Array(W * H).fill(-1);
  const q: number[] = [EXIT.y * W + EXIT.x];
  D[q[0]!] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!, cx = c % W, cy = (c / W) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIRS[d]![0], ny = cy + DIRS[d]![1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (grid[n] || D[n]! >= 0) continue;
      D[n] = D[c]! + 1; q.push(n);
    }
  }
  return D;
}

/* Nächste Zelle auf dem Weg zur Burg (D = Ergebnis von field) */
export function nextCell(D: ArrayLike<number>, x: number, y: number): Cell | null {
  const cur = D[y * W + x]!;
  if (cur <= 0) return null;
  for (let d = 0; d < 4; d++) {
    const nx = x + DIRS[d]![0], ny = y + DIRS[d]![1];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    if (D[ny * W + nx] === cur - 1) return { x: nx, y: ny };
  }
  return null;
}

/* Heldenweg von Zelle (tx,ty) nach (gx,gy); null wenn blockiert/unerreichbar */
export function heroPathTo(grid: ArrayLike<number>, tx: number, ty: number, gx: number, gy: number): Cell[] | null {
  const g = gy * W + gx, s = ty * W + tx;
  if (grid[g]) return null;
  const prev = new Int16Array(W * H).fill(-2), q: number[] = [s];
  prev[s] = -1;
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!;
    if (c === g) break;
    const cx = c % W, cy = (c / W) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIRS[d]![0], ny = cy + DIRS[d]![1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (grid[n] || prev[n] !== -2) continue;
      prev[n] = c; q.push(n);
    }
  }
  if (prev[g] === -2) return null;
  const path: Cell[] = [];
  let c2 = g;
  while (c2 !== s) { path.push({ x: c2 % W, y: (c2 / W) | 0 }); c2 = prev[c2]!; }
  path.reverse();
  return path;
}
