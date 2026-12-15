// Grid pathfinding: 8-way A* without corner cutting, a straight-line shortcut for open
// ground, and string pulling so units walk smooth lines instead of tile zigzags.
// grid: Uint8Array, 0 = walkable, anything else blocks.

export function blockedAt(grid, size, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= size || ty >= size) return true;
  return grid[ty * size + tx] !== 0;
}

// True when a unit of radius r can walk the segment without touching a blocked tile.
export function lineClear(grid, size, x0, y0, x1, y1, r = 0.28) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(d / 0.25));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps, y = y0 + ((y1 - y0) * i) / steps;
    if (blockedAt(grid, size, x - r, y - r) || blockedAt(grid, size, x + r, y - r)
      || blockedAt(grid, size, x - r, y + r) || blockedAt(grid, size, x + r, y + r)) return false;
  }
  return true;
}

// Nearest walkable tile to (x, y), searching rings outwards; null when none within maxR.
export function nearestFree(grid, size, x, y, maxR = 12) {
  const cx = Math.floor(x), cy = Math.floor(y);
  if (!blockedAt(grid, size, cx + 0.5, cy + 0.5)) return { x: cx, y: cy };
  let best = null, bestD = Infinity;
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx, ty = cy + dy;
        if (blockedAt(grid, size, tx + 0.5, ty + 0.5)) continue;
        const d = (tx + 0.5 - x) ** 2 + (ty + 0.5 - y) ** 2;
        if (d < bestD) { bestD = d; best = { x: tx, y: ty }; }
      }
    }
    if (best) return best;
  }
  return null;
}

export class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let m = i;
        const l = 2 * i + 1, r = l + 1;
        if (l < n && k[l] < (m === i ? lk : k[m])) m = l;
        if (r < n && k[r] < (m === i ? lk : k[m])) m = r;
        if (m === i) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

// Scratch buffers reused between searches (one simulation thread).
let bufSize = 0, gScore, came, stamp, closed, curStamp = 0;

// Returns a list of waypoints {x, y} (tile centres, last one = goal point) or null.
// When the goal cannot be reached, the path leads to the closest reachable tile.
export function findPath(grid, size, sx, sy, gx, gy, maxNodes = 6000) {
  if (lineClear(grid, size, sx, sy, gx, gy)) return [{ x: gx, y: gy }];
  const N = size * size;
  if (bufSize !== N) {
    bufSize = N;
    gScore = new Float32Array(N);
    came = new Int32Array(N);
    stamp = new Uint32Array(N);
    closed = new Uint32Array(N);
    curStamp = 0;
  }
  curStamp++;
  let goal = { x: Math.floor(gx), y: Math.floor(gy) };
  let goalPoint = { x: gx, y: gy };
  if (blockedAt(grid, size, goal.x + 0.5, goal.y + 0.5)) {
    const f = nearestFree(grid, size, gx, gy, 16);
    if (!f) return null;
    goal = f;
    goalPoint = { x: f.x + 0.5, y: f.y + 0.5 };
  }
  let start = { x: Math.floor(sx), y: Math.floor(sy) };
  if (blockedAt(grid, size, start.x + 0.5, start.y + 0.5)) {
    const f = nearestFree(grid, size, sx, sy, 4);
    if (!f) return null;
    start = f;
  }
  const si = start.y * size + start.x, gi = goal.y * size + goal.x;
  const h = (x, y) => {
    const dx = Math.abs(x - goal.x), dy = Math.abs(y - goal.y);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };
  const open = new Heap();
  stamp[si] = curStamp;
  gScore[si] = 0;
  came[si] = -1;
  open.push(h(start.x, start.y), si);
  let best = si, bestH = h(start.x, start.y), expanded = 0, found = false;
  while (open.size) {
    const i = open.pop();
    if (closed[i] === curStamp) continue;
    closed[i] = curStamp;
    if (i === gi) { found = true; break; }
    if (++expanded > maxNodes) break;
    const x = i % size, y = (i / size) | 0;
    const hi = h(x, y);
    if (hi < bestH) { bestH = hi; best = i; }
    for (const [dx, dy, cost] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const j = ny * size + nx;
      if (grid[j] !== 0) continue;
      // No squeezing diagonally between two blocked tiles.
      if (dx && dy && (grid[y * size + nx] !== 0 || grid[ny * size + x] !== 0)) continue;
      const g = gScore[i] + cost;
      if (stamp[j] === curStamp && g >= gScore[j]) continue;
      stamp[j] = curStamp;
      gScore[j] = g;
      came[j] = i;
      open.push(g + h(nx, ny) * 1.001, j);
    }
  }
  const end = found ? gi : best;
  const tiles = [];
  for (let i = end; i !== -1; i = came[i]) tiles.push(i);
  tiles.reverse();
  const pts = tiles.map((i) => ({ x: (i % size) + 0.5, y: ((i / size) | 0) + 0.5 }));
  if (found) pts[pts.length - 1] = goalPoint;
  // String pulling, with a bounded look-ahead so long paths stay cheap.
  const out = [];
  let cx = sx, cy = sy, k = 0;
  while (k < pts.length) {
    let far = k;
    for (let j = Math.min(pts.length - 1, k + 14); j > k; j--) {
      if (lineClear(grid, size, cx, cy, pts[j].x, pts[j].y)) { far = j; break; }
    }
    out.push(pts[far]);
    cx = pts[far].x; cy = pts[far].y;
    k = far + 1;
  }
  return out;
}
