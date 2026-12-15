// Marktstau rules: pure functions, no DOM. The market square is a grid; every animal or ox
// wagon faces one way. Tapped, it walks that way: off the square if the lane is clear,
// otherwise it bumps into the first piece in its way and walks back (a mistake).
// Levels are generated so that they can always be cleared (see generate()).

export const DIRS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
export const SMALL = ['goose', 'sheep', 'pig', 'peasant'];
export const WAGON = 'oxram';
export const HEARTS = 3;

// Seeded random numbers (mulberry32), so level n looks the same on every device.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cells a piece covers: its head, and for a wagon the cell behind it.
export function cellsOf(p) {
  const [dx, dy] = DIRS[p.dir];
  return p.len === 2 ? [[p.x, p.y], [p.x - dx, p.y - dy]] : [[p.x, p.y]];
}

export function occupancy(board) {
  const grid = new Array(board.cols * board.rows).fill(-1);
  for (const p of board.pieces) for (const [x, y] of cellsOf(p)) grid[y * board.cols + x] = p.id;
  return grid;
}

// Cells from in front of the head to the edge of the square.
export function lane(board, p) {
  const [dx, dy] = DIRS[p.dir];
  const out = [];
  for (let x = p.x + dx, y = p.y + dy; x >= 0 && y >= 0 && x < board.cols && y < board.rows; x += dx, y += dy) out.push([x, y]);
  return out;
}

// What happens when piece id is tapped: { free: true } or { free: false, blocker, steps }
// where steps is how many cells it gets before the bump.
export function tryMove(board, id, grid = occupancy(board)) {
  const p = board.pieces.find((q) => q.id === id);
  if (!p) return null;
  const path = lane(board, p);
  for (let i = 0; i < path.length; i++) {
    const [x, y] = path[i];
    const o = grid[y * board.cols + x];
    if (o >= 0) return { free: false, blocker: o, steps: i };
  }
  return { free: true, steps: path.length };
}

export const freePieces = (board) => {
  const grid = occupancy(board);
  return board.pieces.filter((p) => tryMove(board, p.id, grid).free).map((p) => p.id);
};

// Removing a piece never blocks another, so clearing every free piece round after round
// decides solvability. Rounds = how deep the jam is. Built as a blocker graph (who stands in
// whose lane) and peeled level by level, so one call is linear in the lane cells.
export function solve(board) {
  const n = board.pieces.length;
  const grid = new Array(board.cols * board.rows).fill(-1);
  board.pieces.forEach((p, i) => { for (const [x, y] of cellsOf(p)) grid[y * board.cols + x] = i; });
  const count = new Array(n).fill(0), waits = Array.from({ length: n }, () => []);
  board.pieces.forEach((p, i) => {
    const seen = new Set();
    for (const [x, y] of lane(board, p)) {
      const o = grid[y * board.cols + x];
      if (o >= 0 && !seen.has(o)) { seen.add(o); count[i]++; waits[o].push(i); }
    }
  });
  let frontier = [];
  for (let i = 0; i < n; i++) if (!count[i]) frontier.push(i);
  const free = frontier.length;
  let rounds = 0, gone = 0;
  while (frontier.length) {
    rounds++;
    const next = [];
    for (const i of frontier) { gone++; for (const d of waits[i]) if (--count[d] === 0) next.push(d); }
    frontier = next;
  }
  return { ok: gone === n, rounds, left: n - gone, free };
}

export function removePiece(board, id) {
  return { ...board, pieces: board.pieces.filter((p) => p.id !== id) };
}

// Difficulty by level: square size, how full it is, how many wagons.
export function spec(level) {
  const n = Math.max(1, level);
  const sizes = [[4, 4], [4, 5], [5, 5], [5, 6], [5, 7], [6, 7], [6, 8], [6, 9], [7, 9], [7, 10]];
  const step = n <= 3 ? n - 1 : Math.min(sizes.length - 1, 2 + Math.floor((n - 3) / 4));
  const [cols, rows] = sizes[step];
  const fill = Math.min(0.94, 0.6 + n * 0.012);
  const wagons = n < 3 ? 0 : Math.min(0.5, 0.12 + n * 0.01);
  const turns = 1500;
  // target depth of the jam (rounds in solve()): 3 for the first level, 32 at level 25 when the
  // square has its full size, then slower up to 42 at level 55. From there the game is endless.
  const depth = n <= 25 ? Math.round(3 + (n - 1) * 1.2) : Math.min(42, 32 + Math.floor((n - 25) / 3));
  return { cols, rows, fill, wagons, turns, depth };
}

// Build a level that can always be cleared: pieces are placed one by one, each with a lane to
// the edge that is free of the pieces placed before it. Clearing in reverse order then always
// works. Of several tries, keep the one with the deepest jam.
export function generate(level, seedBase = 0) {
  const sp = spec(level);
  let best = null;
  for (let t = 0; t < 6; t++) {
    const rnd = rng((level * 7919 + seedBase * 104729 + t * 31337) >>> 0);
    const b = tighten(attempt(sp, rnd), rnd, sp);
    const { score } = rate(b);
    if (!best || score > best.score) best = { board: b, score };
  }
  return { ...best.board, level };
}

// Harder = deeper jam and fewer pieces that can leave right away. Later levels weigh it more.
function rate(b) {
  const s = solve(b);
  if (!s.ok) return { score: -Infinity, rounds: 0 };
  return { score: s.rounds * 4 + b.pieces.length - s.free * 2, rounds: s.rounds };
}

// Hill climb: turn single pieces around or fill empty cells while the level stays solvable and
// gets no easier, until the jam is as deep as sp.depth asks.
function tighten(board, rnd, sp) {
  let b = board, { score, rounds } = rate(b);
  const dirs = Object.keys(DIRS);
  for (let i = 0; i < sp.turns && rounds < sp.depth; i++) {
    const pieces = b.pieces.slice();
    if (rnd() < 0.25) {
      // a new piece in a random empty cell
      const grid = occupancy(b);
      const x = Math.floor(rnd() * b.cols), y = Math.floor(rnd() * b.rows);
      if (grid[y * b.cols + x] >= 0) continue;
      pieces.push({ id: Math.max(-1, ...pieces.map((p) => p.id)) + 1, len: 1, x, y, dir: dirs[Math.floor(rnd() * 4)], kind: SMALL[Math.floor(rnd() * SMALL.length)] });
    } else {
      const k = Math.floor(rnd() * pieces.length), p = pieces[k];
      if (p.len === 2) {
        // a wagon can only turn around on its own two cells
        const [[hx, hy], [tx, ty]] = cellsOf(p);
        const back = { n: 's', s: 'n', e: 'w', w: 'e' }[p.dir];
        pieces[k] = { ...p, x: tx, y: ty, dir: back };
        if (hx === tx && hy === ty) continue;
      } else {
        pieces[k] = { ...p, dir: dirs[Math.floor(rnd() * 4)] };
      }
    }
    const nb = { ...b, pieces };
    const r = rate(nb);
    if (r.score >= score) { b = nb; score = r.score; rounds = r.rounds; }
  }
  return b;
}

function attempt({ cols, rows, fill, wagons }, rnd) {
  const board = { cols, rows, pieces: [] };
  const grid = new Array(cols * rows).fill(-1);
  const target = Math.round(cols * rows * fill);
  let covered = 0, id = 0, fails = 0;
  const dirs = Object.keys(DIRS);
  while (covered < target && fails < 400) {
    const len = rnd() < wagons ? 2 : 1;
    const p = {
      id, len, x: Math.floor(rnd() * cols), y: Math.floor(rnd() * rows),
      dir: dirs[Math.floor(rnd() * 4)],
      kind: len === 2 ? WAGON : SMALL[Math.floor(rnd() * SMALL.length)],
    };
    const cells = cellsOf(p);
    const fits = cells.every(([x, y]) => x >= 0 && y >= 0 && x < cols && y < rows && grid[y * cols + x] < 0);
    // the lane must be clear of everything already placed
    if (!fits || lane(board, p).some(([x, y]) => grid[y * cols + x] >= 0)) { fails++; continue; }
    for (const [x, y] of cells) grid[y * cols + x] = id;
    board.pieces.push(p);
    covered += len; id++;
  }
  return board;
}
