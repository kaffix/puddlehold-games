// Flow fields: one Dijkstra distance map per destination, shared by every unit heading
// there (a whole army ordered to one spot costs one search, not one per unit).
import { Heap, lineClear } from './path.js';

const MAX_FIELDS = 48;
// A field this many blocked footprints behind is rebuilt instead of patched.
const MAX_PATCH = 24;
const EPS = 1e-3; // Float32 distances: two path lengths closer than this count as equal
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export class Nav {
  constructor(grid, size) {
    this.grid = grid;
    this.size = size;
    this.fields = new Map();
    // Bumped when a field must not be patched any more (rebuilt on use); blocked footprints go to
    // `log` via block() and are patched into each field the next time it is used.
    this.version = 0;
    this.log = [];
    this.tick = 0;
    this.budget = 0;
  }

  // Called once per simulation step: how many fields may be (re)built this step.
  beginTick() {
    this.tick++;
    this.budget = 1;
  }

  // A footprint (tx, ty, s) has just become blocked in the grid. Fields are not thrown away: each is
  // patched when next used, and only the tiles whose best route led through the footprint change.
  block(tx, ty, s) {
    this.log.push([tx, ty, s]);
  }

  // goalTiles: array of tile indices. Returns the field, or null when the build budget of this
  // step is used up (the caller simply waits a step).
  get(key, goalTiles) {
    let f = this.fields.get(key);
    if (f && f.version === this.version && this.catchUp(f)) {
      f.used = this.tick;
      return f;
    }
    if (this.budget <= 0) return f || null;
    this.budget--;
    f = this.build(goalTiles);
    f.used = this.tick;
    this.fields.set(key, f);
    if (this.fields.size > MAX_FIELDS) {
      let oldK = null, oldT = Infinity;
      for (const [k, v] of this.fields) if (v.used < oldT) { oldT = v.used; oldK = k; }
      this.fields.delete(oldK);
    }
    return f;
  }

  build(goalTiles) {
    const { grid, size } = this;
    const dist = new Float32Array(size * size).fill(Infinity);
    const heap = new Heap();
    for (const i of goalTiles) {
      if (grid[i] !== 0) continue;
      dist[i] = 0;
      heap.push(0, i);
    }
    while (heap.size) {
      const i = heap.pop();
      const d = dist[i];
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy, cost] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (grid[j] !== 0) continue;
        if (dx && dy && (grid[y * size + nx] !== 0 || grid[ny * size + x] !== 0)) continue;
        const nd = d + cost;
        if (nd < dist[j]) { dist[j] = nd; heap.push(nd, j); }
      }
    }
    return { dist, version: this.version, used: 0, applied: this.log.length, goals: goalTiles.filter((i) => grid[i] === 0) };
  }

  // Brings a field up to date with the footprints blocked since it was built. False when it has to
  // be rebuilt: too far behind, or a footprint covers one of its goal tiles (the goal moves then).
  catchUp(f) {
    if (f.applied === this.log.length) return true;
    const rects = this.log.slice(f.applied);
    if (rects.length > MAX_PATCH) return false;
    const { size } = this;
    for (const [tx, ty, s] of rects) {
      for (const g of f.goals) {
        const gx = g % size, gy = (g / size) | 0;
        if (gx >= tx && gx < tx + s && gy >= ty && gy < ty + s) return false;
      }
    }
    this.patch(f, rects);
    f.applied = this.log.length;
    return true;
  }

  // Exact update of a distance field after tiles became blocked. A tile keeps its distance while
  // some free neighbour still leads to it along a shortest step; tiles that lost all such support
  // are cleared (spreading to the tiles they supported) and refilled by Dijkstra from the rest.
  patch(f, rects) {
    const { grid, size } = this;
    const dist = f.dist;
    const ok = (x, y, nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || grid[ny * size + nx] !== 0) return false;
      return !(x !== nx && y !== ny && (grid[y * size + nx] !== 0 || grid[ny * size + x] !== 0));
    };
    const queue = [];
    const dead = [];
    for (const [tx, ty, s] of rects) {
      for (let y = ty - 1; y <= ty + s; y++) {
        for (let x = tx - 1; x <= tx + s; x++) {
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const i = y * size + x;
          if (grid[i] !== 0) { dist[i] = Infinity; continue; }
          queue.push(i);
        }
      }
    }
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h];
      const d = dist[i];
      if (d === Infinity || d === 0 || grid[i] !== 0) continue;
      const x = i % size, y = (i / size) | 0;
      let supported = false;
      for (const [dx, dy, cost] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!ok(x, y, nx, ny)) continue;
        if (Math.abs(dist[ny * size + nx] + cost - d) < EPS) { supported = true; break; }
      }
      if (supported) continue;
      dist[i] = Infinity;
      dead.push(i);
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < size && ny < size && dist[ny * size + nx] !== Infinity) queue.push(ny * size + nx);
      }
    }
    if (!dead.length) return;
    const heap = new Heap();
    for (const i of dead) {
      const x = i % size, y = (i / size) | 0;
      let best = Infinity;
      for (const [dx, dy, cost] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (ok(x, y, nx, ny) && dist[ny * size + nx] + cost < best) best = dist[ny * size + nx] + cost;
      }
      if (best < Infinity) { dist[i] = best; heap.push(best, i); }
    }
    while (heap.size) {
      const i = heap.pop();
      const d = dist[i];
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy, cost] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!ok(x, y, nx, ny)) continue;
        const j = ny * size + nx;
        const nd = d + cost;
        if (nd < dist[j]) { dist[j] = nd; heap.push(nd, j); }
      }
    }
  }

  // Next steering point for a unit at (x, y) following field f: the farthest of the next few
  // downhill tiles that is reachable in a straight line. null when the unit is off the field.
  steer(f, x, y) {
    const { grid, size } = this;
    let tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= size || ty >= size) return null;
    let i = ty * size + tx;
    if (!(f.dist[i] < Infinity)) {
      // Standing on a blocked or cut-off tile: step to the best neighbour.
      let best = -1, bd = Infinity;
      for (const [dx, dy] of DIRS) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (f.dist[j] < bd) { bd = f.dist[j]; best = j; }
      }
      if (best < 0) return null;
      return { x: (best % size) + 0.5, y: ((best / size) | 0) + 0.5, end: false };
    }
    const chain = [];
    for (let k = 0; k < 5; k++) {
      if (f.dist[i] === 0) break;
      let best = -1, bd = f.dist[i];
      for (const [dx, dy] of DIRS) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (grid[j] !== 0) continue;
        if (dx && dy && (grid[ty * size + nx] !== 0 || grid[ny * size + tx] !== 0)) continue;
        if (f.dist[j] < bd) { bd = f.dist[j]; best = j; }
      }
      if (best < 0) break;
      i = best; tx = i % size; ty = (i / size) | 0;
      chain.push({ x: tx + 0.5, y: ty + 0.5, end: f.dist[i] === 0 });
    }
    if (!chain.length) return { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5, end: true };
    for (let k = chain.length - 1; k > 0; k--) {
      if (lineClear(grid, size, x, y, chain[k].x, chain[k].y, 0.25)) return chain[k];
    }
    return chain[0];
  }
}
