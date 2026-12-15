// Turmstapler rules without any DOM, so Node can import and test them (X-19).
// The page (stack.js) draws, plays sound and keeps the state; everything that decides a drop, a
// collapse, the wobble or the local list lives here.

export const BW = 112, BH = 40;   // block size in logical px
export const STONE = ['grey', 'sand'];   // stone sprite set per band of 10 floors
export const PERFECT_PX = 5;      // a drop this close to the centre is perfect
export const LEAN_WARN = 0.65;    // share of the collapse limit from which the page warns
export const BOARD_SIZE = 10;
export const NAME_MAX = 16;

// kind of the part for floor n (the tower top every 10th, merlons every 5th)
export function kindFor(n) {
  if (n % 10 === 9) return 'tower';
  if (n % 5 === 4) return 'battlement';
  const r = (n * 7919) % 11;
  return r < 3 ? 'window' : r < 5 ? 'banner' : r < 6 ? 'arrowslit' : 'wall';
}
export function makePart(n) { return { kind: kindFor(n), tint: Math.floor(n / 10) % STONE.length }; }

// swing speed and wobble grow with height
export const swingSpeed = (floors) => Math.min(1.8 + floors * 0.06, 4.2);
export const swingAmp = (floors) => Math.min(0.5 + floors * 0.008, 0.68);
// horizontal shift of the top block caused by the wobble; calm > 1 after a bad drop
export const swayTarget = (floors, calm) => Math.min((2 + floors * 1.8) * calm, 66);
export const swayRate = (floors) => 1.25 + Math.min(floors, 40) * 0.012;

// Wobble state: the phase is a running angle (never recomputed from the floor count, so a new floor
// does not jump the tower) and amplitude and bend follow their targets softly (TS-04).
export function newSway() { return { phase: 0, amp: 0, n: 1 }; }
export function stepSway(s, dt, floors, calm) {
  s.phase += dt * swayRate(floors);
  const k = Math.min(dt * 6, 1);
  s.amp += (swayTarget(floors, calm) - s.amp) * k;
  s.n += (Math.max(floors, 1) - s.n) * k;
  return s;
}
// block i bends linearly with height: it shifts by amp * sin(phase) * (i / n)
export const shiftOf = (s, i) => s.amp * Math.sin(s.phase) * (i / s.n);

// How a part lands: d is its centre minus the centre of the top block.
export function judgeDrop(d) {
  if (Math.abs(d) >= BW * 0.5) return 'miss';   // more than half hangs over: it tips off
  return Math.abs(d) <= PERFECT_PX ? 'perfect' : 'ok';
}
export const dropScore = (kind, combo) => kind === 'perfect' ? 10 + Math.min(combo, 10) * 5 : 10;
export function calmAfter(calm, kind, d) {
  if (kind === 'miss') return Math.min(calm + 0.25, 2.6);
  if (kind === 'perfect') return Math.max(calm * 0.78, 0.45);
  return Math.min(calm + Math.abs(d) / BW * 1.1, 2.6);
}

// Stability: the mass above each block must rest on it. Block x is the offset of the block centre
// from the tower axis. Returns the lowest-reaching index where the mass above overhangs, or -1.
function overhang(blocks) {
  let sum = 0, cnt = 0, worst = 0, at = -1;
  for (let i = blocks.length - 1; i > 0; i--) {
    sum += blocks[i].x; cnt++;
    const o = Math.abs(sum / cnt - blocks[i - 1].x) / (BW * 0.5);
    if (o > 1 && at < 0) at = i;
    if (o > worst) worst = o;
  }
  return { worst, at };
}
export const unstableAt = (blocks) => overhang(blocks).at;
// 0 = straight, 1 = at the collapse limit
export const leanRatio = (blocks) => overhang(blocks).worst;
export const leaning = (blocks) => { const r = leanRatio(blocks); return r >= LEAN_WARN && r <= 1; };

// ---------- local list (kept in this browser only) ----------
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// A damaged saved list is cut down to what is valid, never trusted.
export function cleanBoard(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || !num(e.s) || !num(e.f) || !num(e.d) || typeof e.n !== 'string') continue;
    if (e.s < 0 || e.f < 0 || e.s > 1e7 || e.f > 1e5) continue;
    out.push({ n: e.n.slice(0, NAME_MAX), s: Math.floor(e.s), f: Math.floor(e.f), d: e.d });
  }
  out.sort((a, c) => c.s - a.s || a.d - c.d);
  return out.slice(0, BOARD_SIZE);
}
export const cleanName = (v) => (typeof v === 'string' ? v.trim().slice(0, NAME_MAX) : '');
export function qualifies(board, score) {
  return score > 0 && (board.length < BOARD_SIZE || score > board[board.length - 1].s);
}
// Returns the new list and the entry (its d identifies it later), or the same list and null.
export function addEntry(board, name, score, floors, now = Date.now()) {
  if (!qualifies(board, score)) return { board, entry: null };
  let d = now;
  while (board.some((e) => e.d === d)) d++;
  const entry = { n: name, s: score, f: floors, d };
  const next = [...board, entry].sort((a, c) => c.s - a.s || a.d - c.d).slice(0, BOARD_SIZE);
  return { board: next, entry };
}
export function renameEntry(board, d, name) {
  return board.map((e) => (e.d === d ? { ...e, n: name } : e));
}
