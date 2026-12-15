// Idle village rules without any DOM: costs, yields, stores, offline progress, the new-village
// restart and the save check. The page (village.js) draws and taps; tests run this in Node.

export const BASE_CAP = 3600;       // seconds a store holds before it is full
export const WELL_CAP = 1800;       // extra seconds per well level
export const MILESTONES = [25, 50, 100, 200]; // yield doubles at these levels of a building
export const FOLK_BONUS = 0.02;     // yield per villager
export const FOUND_BONUS = 0.25;    // permanent yield per founded village
export const AUTO_FIRST = 40;       // the collector's first interval in seconds
export const AUTO_STEP = 5;         // faster by this much per level
export const AUTO_MIN = 5;
export const MAX_LEVEL = 999;       // the most a save may claim (a check, not a game limit)

// kind: gold (fills a store), folk (villagers), store (store size), auto (collector), mult (x2 yield)
export const ECON = [
  { id: 'acker', kind: 'gold', base: 0.5, cost: 8, grow: 1.18 },
  { id: 'huette', kind: 'folk', per: 1, cost: 50, grow: 1.6 },
  { id: 'stand', kind: 'gold', base: 3, cost: 300, grow: 1.18 },
  { id: 'brunnen', kind: 'store', cost: 3000, grow: 4 },
  { id: 'holz', kind: 'gold', base: 12, cost: 8000, grow: 1.18 },
  { id: 'haus', kind: 'folk', per: 2, cost: 6e4, grow: 1.6 },
  { id: 'laden', kind: 'gold', base: 50, cost: 4e5, grow: 1.18 },
  { id: 'hof', kind: 'gold', base: 200, cost: 6e6, grow: 1.18 },
  { id: 'kaserne', kind: 'auto', cost: 3e7, grow: 6 },
  { id: 'hoehle', kind: 'gold', base: 800, cost: 8e7, grow: 1.18 },
  { id: 'burg', kind: 'mult', cost: 6e8, grow: 50 },
];
export const ECON_BY = Object.fromEntries(ECON.map((b) => [b.id, b]));

export const levelOf = (st, id) => st.lv[id] || 0;
export const costOf = (b, L) => Math.ceil(b.cost * b.grow ** L);
export const folkOf = (st) => ECON.filter((b) => b.kind === 'folk').reduce((n, b) => n + b.per * levelOf(st, b.id), 0);
export const foundedOf = (st) => st.founded || 0;
// Every founded village adds a flat share of the base yield for good.
export const foundBonus = (st) => 1 + FOUND_BONUS * foundedOf(st);
export const multOf = (st) => (1 + FOLK_BONUS * folkOf(st)) * 2 ** levelOf(st, 'burg') * foundBonus(st);
export const prodAt = (b, L) => b.base * L * 2 ** MILESTONES.filter((m) => L >= m).length;
export const prodOf = (st, b) => (b.kind === 'gold' ? prodAt(b, levelOf(st, b.id)) * multOf(st) : 0);
export const totalProd = (st) => ECON.reduce((s, b) => s + prodOf(st, b), 0);
export const capOf = (st, b) => prodOf(st, b) * (BASE_CAP + WELL_CAP * levelOf(st, 'brunnen'));
export const autoEvery = (st) => Math.max(AUTO_MIN, AUTO_FIRST - AUTO_STEP * (levelOf(st, 'kaserne') - 1));
// The collector stops getting faster at 5 s; more levels would cost a fortune and change nothing.
export const maxLevel = (b) => (b.kind === 'auto' ? Math.ceil((AUTO_FIRST - AUTO_MIN) / AUTO_STEP) + 1 : Infinity);
export const atMax = (st, b) => levelOf(st, b.id) >= maxLevel(b);
// The next two unbuilt buildings show as ghosts so the player sees what comes next.
export const ghostIds = (st) => ECON.filter((b) => !levelOf(st, b.id)).slice(0, 2).map((b) => b.id);
export const chestGold = (st) => Math.max(20, totalProd(st) * 60);

// Every store fills up to its cap while the game is closed (the collector only works while it is open).
export function catchUp(st, sec) {
  let gained = 0;
  for (const b of ECON) {
    if (b.kind !== 'gold' || !levelOf(st, b.id)) continue;
    const before = st.store[b.id] || 0;
    const after = Math.min(capOf(st, b), before + prodOf(st, b) * sec);
    st.store[b.id] = after; gained += after - before;
  }
  return gained;
}
// Credit the time since st.t and move st.t to now, so the same time is never paid twice
// (a page that loads in a hidden tab is settled again when the tab shows).
export function settle(st, now) {
  const sec = Math.max(0, (now - st.t) / 1000);
  const gained = catchUp(st, sec);
  st.t = now;
  return { sec, gained };
}

// New village: everything but the founding count and the seen intro starts over.
export const freshState = (now = Date.now(), founded = 0, intro = false) => ({ gold: 50, lv: { acker: 1 }, store: {}, t: now, intro, founded });
export const canFound = (st) => levelOf(st, 'burg') >= 1;
export const found = (st, now = Date.now()) => freshState(now, foundedOf(st) + 1, st.intro);

// Save check: a clean copy, or null when the data is not a usable village (the page then starts fresh).
export function cleanState(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !raw.lv || typeof raw.lv !== 'object' || Array.isArray(raw.lv)) return null;
  const num = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  if (!num(raw.gold, 0, 1e100) || !num(raw.t, 0, 1e15)) return null;
  const lv = {};
  for (const [id, v] of Object.entries(raw.lv)) {
    if (!ECON_BY[id]) continue;
    if (!Number.isInteger(v) || v < 0 || v > MAX_LEVEL) return null;
    if (v) lv[id] = v;
  }
  if (!lv.acker) return null;
  const store = {};
  if (raw.store != null) {
    if (typeof raw.store !== 'object' || Array.isArray(raw.store)) return null;
    for (const [id, v] of Object.entries(raw.store)) {
      if (!ECON_BY[id]) continue;
      if (!num(v, 0, 1e100)) return null;
      store[id] = v;
    }
  }
  let founded = 0;
  if (raw.founded != null) {
    if (!Number.isInteger(raw.founded) || raw.founded < 0 || raw.founded > 1e6) return null;
    founded = raw.founded;
  }
  // a clock set back must not turn into negative time away
  return { gold: raw.gold, lv, store, t: Math.min(raw.t, now), intro: raw.intro === true, founded };
}

// Numbers for the HUD: 12,3 Tsd / 12.3 K. German short forms follow the long scale (Mrd, Bio, Brd, Trio).
const UNITS = { de: ['Tsd', 'Mio', 'Mrd', 'Bio', 'Brd', 'Trio'], en: ['K', 'M', 'B', 'T', 'Qa', 'Qi'] };
export function fmtNum(n, lang = 'de') {
  const dec = lang === 'de' ? ',' : '.';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '0';
  if (n < 0) n = 0;
  if (n < 10 && n % 1) { const s = n.toFixed(1); return s === '10.0' ? '10' : s.replace('.', dec); }
  if (n < 1e4) return String(Math.floor(n));
  if (n >= 1e21) return n.toExponential(1).replace('.', dec).replace('e+', 'e');
  const units = UNITS[lang] || UNITS.en;
  let i = -1;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
  let s = n < 100 ? n.toFixed(1) : String(Math.floor(n));
  if (n < 100 && Number(s) >= 100) s = '100'; // 99,96 must not read 100,0
  return `${s.replace('.', dec)} ${units[i]}`;
}
