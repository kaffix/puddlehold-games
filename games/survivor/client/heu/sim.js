// Heuballen: the rules, without drawing. Runs in the browser and in Node (tests, bot).
// An 8 x 8 barn loft; three bale shapes on offer; full rows and columns are carted away.

export const N = 8;
export const KINDS = 6; // hay, straw, clover, lavender, flax, red clover

// Shape families: [weight, cells as [row, col]]. Rotations are added below.
const FAMILIES = [
  [2, [[0, 0]]],
  [4, [[0, 0], [0, 1]]],
  [5, [[0, 0], [0, 1], [0, 2]]],
  [4, [[0, 0], [0, 1], [0, 2], [0, 3]]],
  [2, [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]],
  [5, [[0, 0], [0, 1], [1, 0], [1, 1]]],
  [1.5, [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]], 'big'],
  [3, [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]]],
  [5, [[0, 0], [1, 0], [1, 1]]],
  [4, [[0, 0], [1, 0], [2, 0], [2, 1]]],
  [4, [[0, 1], [1, 1], [2, 1], [2, 0]]],
  [3, [[0, 0], [0, 1], [0, 2], [1, 1]]],
  [2.5, [[0, 1], [0, 2], [1, 0], [1, 1]]],
  [2.5, [[0, 0], [0, 1], [1, 1], [1, 2]]],
  [2, [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], 'big'],
];

function norm(cells) {
  const r0 = Math.min(...cells.map((c) => c[0])), c0 = Math.min(...cells.map((c) => c[1]));
  return cells.map(([r, c]) => [r - r0, c - c0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const rot = (cells) => norm(cells.map(([r, c]) => [c, -r]));
const key = (cells) => cells.map((c) => c.join(',')).join(';');

// Every distinct orientation becomes its own shape; a family's weight is shared among them.
export const SHAPES = [];
for (const [w, base, tag] of FAMILIES) {
  const seen = new Map();
  let cur = norm(base);
  for (let i = 0; i < 4; i++) { seen.set(key(cur), cur); cur = rot(cur); }
  for (const cells of seen.values()) {
    SHAPES.push({
      cells, w: w / seen.size, big: tag === 'big',
      rows: Math.max(...cells.map((c) => c[0])) + 1, cols: Math.max(...cells.map((c) => c[1])) + 1,
    });
  }
}

// Points for clearing L lines at once (before the streak multiplier).
export const LINE_PTS = [0, 20, 50, 90, 140, 200, 260, 330, 400, 480, 560, 640, 720, 800, 880, 960, 1040];
export const EMPTY_BONUS = 300;
export const STREAK_KEEP = 3; // placements without a clear before the streak breaks
export const MAX_MULT = 8;

// Small seeded generator so tests and the bot can replay a game.
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Heu {
  constructor({ rng = Math.random, state = null } = {}) {
    this.rng = rng;
    this.grid = new Array(N * N).fill(-1);
    this.tray = [null, null, null];
    this.score = 0; this.streak = 0; this.miss = 0; this.moves = 0; this.lines = 0;
    this.over = false;
    if (state) this.load(state); else this.refill();
  }

  at(r, c) { return this.grid[r * N + c]; }

  fits(s, r, c) {
    const sh = SHAPES[s];
    if (r < 0 || c < 0 || r + sh.rows > N || c + sh.cols > N) return false;
    for (const [dr, dc] of sh.cells) if (this.grid[(r + dr) * N + c + dc] >= 0) return false;
    return true;
  }

  anyFit(s) {
    const sh = SHAPES[s];
    for (let r = 0; r + sh.rows <= N; r++) for (let c = 0; c + sh.cols <= N; c++) if (this.fits(s, r, c)) return true;
    return false;
  }

  filled() { return this.grid.reduce((n, v) => n + (v >= 0), 0); }

  // Rows and columns that placing shape s at (r, c) would complete; for the drag preview.
  wouldClear(s, r, c) {
    if (!this.fits(s, r, c)) return { rows: [], cols: [] };
    const g = this.grid.slice();
    for (const [dr, dc] of SHAPES[s].cells) g[(r + dr) * N + c + dc] = 0;
    return full(g);
  }

  pickShape() {
    // bigger pieces turn up more often as the score grows
    const hard = Math.min(this.score / 4000, 1);
    let sum = 0;
    const w = SHAPES.map((s) => { const x = s.w * (s.big ? 1 + hard : 1); sum += x; return x; });
    let x = this.rng() * sum;
    for (let i = 0; i < w.length; i++) { x -= w[i]; if (x < 0) return i; }
    return w.length - 1;
  }

  // Three new bales. At least one of them must fit when any shape still fits, so a game never
  // ends on a hand that was hopeless from the start; on a crowded loft one in three offers is
  // drawn from the shapes that fit.
  refill() {
    const fitting = SHAPES.map((_, i) => i).filter((i) => this.anyFit(i));
    const crowded = this.filled() > N * N * 0.45;
    for (let tries = 0; tries < 12; tries++) {
      const tray = [0, 1, 2].map(() => ({ s: this.pickShape(), k: Math.floor(this.rng() * KINDS) }));
      if (fitting.length && crowded && this.rng() < 0.33) {
        tray[Math.floor(this.rng() * 3)].s = fitting[Math.floor(this.rng() * fitting.length)];
      }
      if (!fitting.length || tray.some((p) => this.anyFit(p.s)) || tries === 11) {
        if (fitting.length && !tray.some((p) => this.anyFit(p.s))) tray[0].s = fitting[Math.floor(this.rng() * fitting.length)];
        this.tray = tray;
        return;
      }
    }
  }

  // Place tray piece i with its top-left cell at (r, c). Returns what happened, or null.
  place(i, r, c) {
    const p = this.tray[i];
    if (this.over || !p || !this.fits(p.s, r, c)) return null;
    const sh = SHAPES[p.s];
    const placed = sh.cells.map(([dr, dc]) => (r + dr) * N + c + dc);
    for (const idx of placed) this.grid[idx] = p.k;
    this.tray[i] = null;
    this.moves++;
    let points = sh.cells.length;
    const { rows, cols } = full(this.grid);
    const L = rows.length + cols.length;
    const cleared = [];
    if (L) {
      const set = new Set();
      for (const rr of rows) for (let cc = 0; cc < N; cc++) set.add(rr * N + cc);
      for (const cc of cols) for (let rr = 0; rr < N; rr++) set.add(rr * N + cc);
      for (const idx of set) { cleared.push({ idx, k: this.grid[idx] }); this.grid[idx] = -1; }
      this.streak++; this.miss = 0;
      const mult = Math.min(this.streak, MAX_MULT);
      points += LINE_PTS[Math.min(L, LINE_PTS.length - 1)] * mult;
      this.lines += L;
    } else if (this.streak && ++this.miss >= STREAK_KEEP) {
      this.streak = 0; this.miss = 0;
    }
    const empty = L > 0 && this.grid.every((v) => v < 0);
    if (empty) points += EMPTY_BONUS;
    this.score += points;
    if (this.tray.every((t) => !t)) this.refill();
    this.over = !this.tray.some((t) => t && this.anyFit(t.s));
    return { placed, kind: p.k, rows, cols, cleared, points, streak: this.streak, empty, over: this.over };
  }

  toJSON() {
    return { grid: this.grid.slice(), tray: this.tray.map((t) => (t ? { ...t } : null)), score: this.score, streak: this.streak, miss: this.miss, moves: this.moves, lines: this.lines };
  }

  load(s) {
    if (!Array.isArray(s.grid) || s.grid.length !== N * N || !Array.isArray(s.tray) || s.tray.length !== 3) throw new Error('bad save');
    this.grid = s.grid.map((v) => (Number.isInteger(v) && v >= 0 && v < KINDS ? v : -1));
    this.tray = s.tray.map((t) => (t && SHAPES[t.s] && t.k >= 0 && t.k < KINDS ? { s: t.s, k: t.k } : null));
    if (this.tray.every((t) => !t)) this.refill();
    const n = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    this.score = n(s.score); this.streak = n(s.streak); this.miss = n(s.miss); this.moves = n(s.moves); this.lines = n(s.lines);
    this.over = !this.tray.some((t) => t && this.anyFit(t.s));
  }
}

function full(g) {
  const rows = [], cols = [];
  for (let r = 0; r < N; r++) { let ok = true; for (let c = 0; c < N; c++) if (g[r * N + c] < 0) { ok = false; break; } if (ok) rows.push(r); }
  for (let c = 0; c < N; c++) { let ok = true; for (let r = 0; r < N; r++) if (g[r * N + c] < 0) { ok = false; break; } if (ok) cols.push(c); }
  return { rows, cols };
}

// A greedy player for tests and balancing: best immediate points, then the tidiest loft
// (few isolated holes, room for a 3 x 3).
export function botMove(h) {
  let best = null;
  for (let i = 0; i < 3; i++) {
    const p = h.tray[i]; if (!p) continue;
    const sh = SHAPES[p.s];
    for (let r = 0; r + sh.rows <= N; r++) for (let c = 0; c + sh.cols <= N; c++) {
      if (!h.fits(p.s, r, c)) continue;
      const g = h.grid.slice();
      for (const [dr, dc] of sh.cells) g[(r + dr) * N + c + dc] = 0;
      const { rows, cols } = full(g);
      for (const rr of rows) for (let cc = 0; cc < N; cc++) g[rr * N + cc] = -1;
      for (const cc of cols) for (let rr = 0; rr < N; rr++) g[rr * N + cc] = -1;
      const score = (rows.length + cols.length) * 40 - holes(g) * 6 - edges(g);
      if (!best || score > best.score) best = { i, r, c, score };
    }
  }
  return best;
}
function holes(g) {
  let n = 0;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (g[r * N + c] >= 0) continue;
    const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    if (nb.every(([a, b]) => a < 0 || b < 0 || a >= N || b >= N || g[a * N + b] >= 0)) n++;
  }
  return n;
}
function edges(g) { // filled/empty borders: a ragged loft scores worse
  let n = 0;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const v = g[r * N + c] >= 0;
    if (c + 1 < N && v !== (g[r * N + c + 1] >= 0)) n++;
    if (r + 1 < N && v !== (g[(r + 1) * N + c] >= 0)) n++;
  }
  return n;
}
