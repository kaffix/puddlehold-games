// Sortierstall rules: pens hold animals bottom to top; the top run of one kind moves onto an
// empty pen or onto the same kind, as many as fit. Hidden animals (under hay) show once they are
// on top and never move along with a run. Pure functions, shared by the game and the tests.

export const CAP = 4;
export const EMPTY = 2;
export const MAX_KINDS = 10;

// Small seeded generator (mulberry32), so a level number always gives the same puzzle.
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

// Difficulty ramp: one more kind every two levels up to ten, hay from level 6.
export function levelSpec(level) {
  const kinds = Math.min(MAX_KINDS, 2 + Math.ceil(level / 2));
  const hidden = level < 6 ? 0 : Math.min(0.4, 0.15 + (level - 6) * 0.02);
  return { kinds, cap: CAP, empty: EMPTY, hidden };
}

export const clone = (st) => ({ ...st, pens: st.pens.map((p) => p.slice()), hid: st.hid.map((p) => p.slice()) });

// Top run: the visible animals of one kind on top of pen i.
export function topRun(st, i) {
  const p = st.pens[i], h = st.hid[i];
  if (!p.length) return { kind: -1, n: 0 };
  const kind = p[p.length - 1];
  let n = 0;
  for (let j = p.length - 1; j >= 0 && p[j] === kind && !h[j]; j--) n++;
  return { kind, n };
}

export function canMove(st, a, b) {
  if (a === b) return false;
  const pa = st.pens[a], pb = st.pens[b];
  if (!pa.length || pb.length >= st.cap) return false;
  return !pb.length || pb[pb.length - 1] === pa[pa.length - 1];
}

// Moves the top run (as many as fit). Returns the number moved and what got uncovered.
export function move(st, a, b) {
  if (!canMove(st, a, b)) return { n: 0, revealed: -1 };
  const { kind, n: run } = topRun(st, a);
  const n = Math.min(run, st.cap - st.pens[b].length);
  for (let k = 0; k < n; k++) {
    st.pens[a].pop(); st.hid[a].pop();
    st.pens[b].push(kind); st.hid[b].push(false);
  }
  // a sorted pen shows everything under the hay
  if (penDone(st, b)) st.hid[b].fill(false);
  let revealed = -1;
  const top = st.hid[a].length - 1;
  if (top >= 0 && st.hid[a][top]) { st.hid[a][top] = false; revealed = top; }
  return { n, revealed };
}

export const penDone = (st, i) => {
  const p = st.pens[i];
  return p.length === st.cap && p.every((k) => k === p[0]);
};
export const solved = (st) => st.pens.every((p, i) => !p.length || penDone(st, i));

export function legalMoves(st) {
  const out = [];
  for (let a = 0; a < st.pens.length; a++) for (let b = 0; b < st.pens.length; b++) if (canMove(st, a, b)) out.push([a, b]);
  return out;
}

// Lower bound-ish estimate: animals not resting on a clean base of their own kind must move.
function estimate(st) {
  let h = 0;
  for (let i = 0; i < st.pens.length; i++) {
    const p = st.pens[i];
    let base = 0;
    while (base < p.length && p[base] === p[0]) base++;
    h += p.length - base;
    if (p.length && base < p.length) h += 1;
  }
  return h;
}
const key = (st) => st.pens.map((p, i) => p.map((k, j) => (st.hid[i][j] ? `h${k}` : k)).join(',')).sort().join('|');

// Weighted best-first search. Returns { moves, exhausted }: a short (not always shortest) solution
// or null, and whether the whole reachable space was searched (so null then means "no solution").
function search(start, limit, w) {
  const seen = new Set([key(start)]);
  const heap = [];
  const push = (n) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (heap[j].f <= heap[i].f) break;
      [heap[i], heap[j]] = [heap[j], heap[i]]; i = j;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
      }
    }
    return top;
  };
  push({ st: start, g: 0, f: estimate(start), path: null });
  let nodes = 0;
  while (heap.length) {
    if (nodes++ >= limit) return { moves: null, exhausted: false };
    const cur = pop();
    if (solved(cur.st)) {
      const moves = [];
      for (let p = cur.path; p; p = p.prev) moves.push(p.m);
      return { moves: moves.reverse(), exhausted: false };
    }
    for (const [a, b] of legalMoves(cur.st)) {
      const pa = cur.st.pens[a];
      // moving a whole single-kind pen into an empty pen changes nothing
      if (!cur.st.pens[b].length && topRun(cur.st, a).n === pa.length) continue;
      const nx = clone(cur.st);
      move(nx, a, b);
      const k = key(nx);
      if (seen.has(k)) continue;
      seen.add(k);
      push({ st: nx, g: cur.g + 1, f: cur.g + 1 + w * estimate(nx), path: { m: [a, b], prev: cur.path } });
    }
  }
  return { moves: null, exhausted: true };
}
export const solve = (start, limit = 80000, w = 2) => search(start, limit, w).moves;

// True only when the position is proven lost: no move sequence solves it. The search is capped, so
// an unclear position (too big to finish) answers false; a lost one with few moves left answers true fast.
// withExtra counts the extra pen that is still free: a position it can save is no dead end.
export const deadEnd = (st, limit = 4000, withExtra = false) => {
  const c = clone(st);
  if (withExtra) { c.pens.push([]); c.hid.push([]); }
  const r = search(c, limit, 2);
  return r.moves === null && r.exhausted;
};

// Builds level n: shuffled full pens plus two empty ones, checked solvable by the solver.
// par is the solver's move count; players can beat it.
export function makeLevel(level) {
  const spec = levelSpec(level);
  for (let attempt = 0; attempt < 50; attempt++) {
    const r = rng(level * 7919 + attempt * 104729 + 17);
    const pool = [];
    for (let k = 0; k < spec.kinds; k++) for (let c = 0; c < spec.cap; c++) pool.push(k);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const pens = [];
    for (let k = 0; k < spec.kinds; k++) pens.push(pool.slice(k * spec.cap, (k + 1) * spec.cap));
    // a pen that already holds three of a kind makes the start too easy
    if (pens.some((p) => p.filter((k) => k === p[0]).length >= 3 && new Set(p).size <= 2 && p.slice(0, 3).every((k) => k === p[0]))) continue;
    const hid = pens.map((p) => p.map((_, j) => j < p.length - 1 && r() < spec.hidden));
    for (let e = 0; e < spec.empty; e++) { pens.push([]); hid.push([]); }
    const st = { pens, hid, cap: spec.cap };
    if (solved(st)) continue;
    const sol = solve(clone(st));
    if (!sol) continue;
    // a slower, closer-to-optimal search tightens par where it finishes in time
    const fine = solve(clone(st), 40000, 1.2);
    const par = Math.min(sol.length, fine ? fine.length : Infinity);
    return { ...st, level, kinds: spec.kinds, par };
  }
  throw new Error(`level ${level}: no solvable layout`);
}

// Stars: 3 at or under par, 2 within a quarter more, else 1. The extra pen caps it at 2.
export function stars(moves, par, usedExtra = false) {
  const s = moves <= par ? 3 : moves <= Math.ceil(par * 1.25) + 1 ? 2 : 1;
  return usedExtra ? Math.min(2, s) : s;
}

// --- saves: whatever comes out of localStorage is checked before the game uses it ---
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isPens = (pens, hid, kinds, cap, n) =>
  Array.isArray(pens) && Array.isArray(hid) && pens.length === n && hid.length === n &&
  pens.every((p, i) => Array.isArray(p) && p.length <= cap && p.every((k) => int(k, 0, kinds - 1)) &&
    Array.isArray(hid[i]) && hid[i].length === p.length && hid[i].every((x) => typeof x === 'boolean'));

// Progress: { level, stars, intro }. Anything odd falls back to a fresh start.
export function cleanSave(raw) {
  const out = { level: 1, stars: {}, intro: false, run: null };
  if (!raw || typeof raw !== 'object') return out;
  if (int(raw.level, 1, 1e6)) out.level = raw.level;
  out.intro = raw.intro === true;
  if (raw.stars && typeof raw.stars === 'object' && !Array.isArray(raw.stars)) {
    for (const [k, v] of Object.entries(raw.stars)) if (int(+k, 1, 1e6) && int(v, 1, 3)) out.stars[k] = v;
  }
  out.run = raw.run && typeof raw.run === 'object' ? raw.run : null;
  return out;
}

// The running level saved with the progress: { level, pens, hid, moves, undos, extra, usedExtra, history }.
// Valid only for level `lv` (from makeLevel): same kinds, four of each, the extra pen if it was built.
// Returns the cleaned run or null.
export function cleanRun(raw, lv, UNDOS = 5) {
  if (!raw || typeof raw !== 'object' || raw.level !== lv.level) return null;
  const { moves, undos, extra, usedExtra, history } = raw;
  if (!int(moves, 0, 1e5) || !int(undos, 0, UNDOS) || typeof usedExtra !== 'boolean') return null;
  if (!int(extra, 0, 1) || extra !== (usedExtra ? 0 : 1)) return null;
  const n = lv.pens.length + (usedExtra ? 1 : 0);
  if (!isPens(raw.pens, raw.hid, lv.kinds, lv.cap, n)) return null;
  const counts = Array(lv.kinds).fill(0);
  for (const p of raw.pens) for (const k of p) counts[k]++;
  if (counts.some((c) => c !== lv.cap)) return null;
  if (!Array.isArray(history) || history.length > UNDOS + 1) return null;
  const hist = [];
  for (const h of history) {
    if (!h || !isPens(h.pens, h.hid, lv.kinds, lv.cap, n)) return null;
    const c = Array(lv.kinds).fill(0);
    for (const p of h.pens) for (const k of p) c[k]++;
    if (c.some((x) => x !== lv.cap)) return null;
    hist.push({ pens: h.pens.map((p) => p.slice()), hid: h.hid.map((p) => p.slice()), cap: lv.cap });
  }
  return {
    pens: raw.pens.map((p) => p.slice()), hid: raw.hid.map((p) => p.slice()),
    moves, undos, extra, usedExtra, history: hist,
  };
}
