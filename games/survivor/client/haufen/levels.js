// Bauernhaufen levels: seeded roads, a trial run that every built level has to pass, lighter
// tries after repeated defeats, and a checked save. Runs in the browser and in Node (tests).
export const ROAD = 150, SPEED = 120, GAP = 330, SP = 7, ESP = 8, CAP = 160, MAX_LEVEL = 9999;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const applyOp = (n, g) => {
  switch (g.op) {
    case '+': return n + g.v;
    case '-': return Math.max(0, n - g.v);
    case 'x': return n * g.v;
    case '/': return Math.ceil(n / g.v);
    default: return n;
  }
};

// Hazard sizes depend on the level only.
const hazardN = (t, L) => (t === 'wolves' ? Math.min(9, 3 + Math.floor(L / 3)) : t === 'archers' ? Math.min(4, 2 + Math.floor(L / 6)) : t === 'bale' ? (L >= 8 ? 2 : 1) : 0);

// What one row does to the mob. 'best' is a clean run, 'careful' what an average run keeps.
// Losses measured with a bot in the browser (11.11.2026, 900 runs over levels 1-100):
// archers ~3 per archer, wolves 0.3-0.75 per wolf growing with the mob, bales 1-3 per bale.
// Chests are luck, so neither run counts on them.
export function pass(n, row, mode) {
  const best = mode === 'best';
  switch (row.t) {
    case 'gates': return Math.max(row.gates.length > 1 ? 0 : n, ...row.gates.map((g) => applyOp(n, g)));
    case 'squad': return row.x ? n : n - row.n; // only a squad in the middle blocks the whole road
    case 'recruits': return n + row.n;
    case 'mud': return best ? n : n - 2;
    case 'wolves': return n - Math.min(row.n, Math.ceil(row.n * (best ? 0.3 : 0.8)));
    case 'archers': return n - row.n * 3;
    case 'bale': return n - Math.ceil(row.n * (best ? 1.5 : Math.min(4, 1.2 + n / 60)));
    default: return n;
  }
}

// The siege as siegeStep plays it: the walls shoot from the start at a rate fixed by the mob
// that arrives, the Black Knight blocks the gate first, then the door takes the blows.
// tap = taps per second while cheering. Returns the peasants left, 0 if the mob falls.
export const TAP_CAREFUL = 4, TAP_GOOD = 6;
export function siegeSim(n0, c, L, tap) {
  if (n0 <= 0) return 0;
  const dt = 1 / 30;
  const rate = Math.max(0.6, Math.min(c.archers, n0 * Math.min(0.08, 0.015 + L * 0.002)));
  const bossK = Math.max(1, Math.min(c.bossK, Math.round(n0 * 0.03)));
  // walk from the guards to the gate (mob.y eases in at 1.5/s until 30 units away)
  const d0 = 122 + ESP * Math.sqrt(c.guards) * 0.7 + SP * Math.sqrt(Math.min(n0, CAP)) * 0.75;
  const walk = Math.log(d0 / 30) / 1.5;
  let n = n0, t = 0, boost = 0, tapAcc = 0, arrowAcc = 0, swing = 0, hp = c.boss ? c.bossHp : 0, door = c.door;
  const flying = [];
  while (t < 90) {
    t += dt;
    boost = Math.max(0, boost - dt * 0.9);
    tapAcc += tap * dt;
    while (tapAcc >= 1) { tapAcc -= 1; boost = Math.min(2.5, boost + 0.22); }
    arrowAcc += rate * dt;
    while (arrowAcc >= 1) { arrowAcc -= 1; flying.push(t + 0.55); }
    while (flying.length && flying[0] <= t) { flying.shift(); n--; }
    if (n <= 0) return 0;
    if (t < walk) continue;
    const power = n * (1 + boost);
    if (hp > 0) {
      hp -= power * 0.5 * dt;
      swing += dt;
      if (swing > 0.8) { swing = 0; n -= bossK; if (n <= 0) return 0; }
      continue;
    }
    door -= power * 0.6 * dt;
    if (door <= 0) return n;
  }
  return 0;
}

// What the careful run has to keep at the end: a share that shrinks slowly with the level,
// so the castle gets a little meaner level by level instead of jumping around.
const reserveGoal = (L, after) => Math.max(3, Math.round(after * Math.max(0.2, 0.45 - L * 0.004)));
const SAFE = 8; // a careful mob keeps at least this many after any squad or hazard

// Castle strength k scales door and Black Knight. Pick the strongest k up to kMax (higher on
// later levels) that the careful run still survives with its reserve.
function tuneCastle(c, L, after) {
  const boss = c.boss;
  const set = (k) => {
    c.k = k;
    c.door = Math.max(5, Math.round(after * 3 * k));
    c.bossHp = boss ? Math.max(5, Math.round(after * 0.5 * (2.2 + Math.min(1.5, L * 0.05)) * k)) : 0;
  };
  const goal = reserveGoal(L, after);
  let k = L < 12 ? 1 : Math.min(1.4, 1 + (L - 11) * 0.02);
  set(k);
  while (k > 0.3 && siegeSim(after, c, L, TAP_CAREFUL) < goal) set(k *= 0.92);
}

// Walks the built road. Returns the low point, where it falls, and the castle outcome.
export function trialRun(lvl, mode = 'careful') {
  const c = lvl.castle;
  let n = 3, low = Infinity, failAt = -1;
  lvl.rows.forEach((row, i) => {
    if (failAt >= 0) return;
    n = pass(n, row, mode);
    low = Math.min(low, n);
    if (n <= 0) failAt = i;
  });
  const after = failAt >= 0 ? 0 : n - c.guards;
  const left = after > 0 ? siegeSim(after, c, lvl.L, mode === 'best' ? TAP_GOOD : TAP_CAREFUL) : 0;
  return { arrive: n, low, failAt, after, left, goal: reserveGoal(lvl.L, Math.max(0, after)) };
}

// par = what a clean run with good cheering keeps; three stars from 90 % of it
const parOf = (lvl) => Math.max(1, trialRun(lvl, 'best').left);

export function makeLevel(L, ease = 0) {
  const R = rng(L * 9973 + 17);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const between = (a, b) => a + Math.floor(R() * (b - a + 1));
  const rows = [];
  // B: a clean run (sizes the gates), C: a careful run (sizes squads and castle)
  let B = 3, C = 3, y = -380;
  const goodGate = () => {
    const opts = [{ op: '+', v: Math.max(3, Math.min(90 + L * 4, Math.round(B * (0.3 + R() * 0.6))) + between(2, 8)) }]; // capped so the mob stays countable
    if (B < 70) opts.push({ op: 'x', v: 2 });
    if (B < 22) opts.push({ op: 'x', v: 3 });
    return pick(opts);
  };
  const badGate = () => {
    const opts = [{ op: '-', v: Math.max(2, Math.round(B * (0.25 + R() * 0.35))) }];
    if (B > 16) opts.push({ op: '/', v: 2 });
    return pick(opts);
  };
  const recruits = () => ({ t: 'recruits', y, n: between(3, 6) + Math.floor(L / 2), x: R() < 0.5 ? -90 : 90 });
  // longer roads (07.11.2026): 7 rows on level 1, up to 16
  const nRows = Math.min(16, 6 + Math.ceil(L * 0.7));
  // what can show up between the gates, unlocked level by level
  const kinds = [['gates', 40], ['squad', 20], ['recruits', 10]];
  if (L >= 2) kinds.push(['bale', 7], ['mud', 8]);
  if (L >= 3) kinds.push(['wolves', 8], ['chest', 6]);
  if (L >= 4) kinds.push(['archers', 7]);
  const total = kinds.reduce((a, k) => a + k[1], 0);
  let last = '';
  for (let i = 0; i < nRows; i++) {
    let t = 'gates';
    if (i > 0 && i < nRows - 1) {
      let r = R() * total;
      t = kinds.find((k) => (r -= k[1]) < 0)[0];
      if (t === last && t !== 'gates') t = 'gates';
      // a hazard that would leave a careful mob too thin brings stragglers instead
      if (hazardN(t, L) || t === 'mud') { if (pass(C, { t, n: hazardN(t, L) }, 'careful') < SAFE) t = 'recruits'; }
    }
    let row;
    if (t === 'gates') {
      let a = goodGate(), b;
      const r = R();
      if (i === 0) { b = goodGate(); if (b.op === a.op && b.v === a.v) b = { op: '+', v: a.v + 4 }; }
      else if (r < Math.min(0.75, 0.5 + L * 0.015)) b = badGate(); // more traps later on
      else if (r < 0.85) { b = goodGate(); if (b.op === a.op && b.v === a.v) b = badGate(); }
      else b = null; // one gate, the other side stays open
      const left = R() < 0.5;
      const gates = [{ ...a, x: left ? -75 : 75 }];
      if (b) gates.push({ ...b, x: left ? 75 : -75 });
      row = { t, y, gates };
      // from level 6 some gate pairs swap sides on a beat: watch and time the pass
      if (L >= 6 && i > 0 && b && R() < Math.min(0.5, (L - 5) * 0.07)) row.swap = 1.4 - Math.min(0.5, L * 0.02);
    } else if (t === 'squad') {
      const side = L > 1 && R() < 0.35 && C < 60;
      // sized on the careful mob, and never more than it can spare: one squad must not decide the road
      const n = Math.min(Math.max(2, Math.round(C * (0.22 + R() * 0.2 + Math.min(0.18, L * 0.012)))), C - Math.max(SAFE, Math.ceil(C * 0.35)));
      if (n >= 2) row = { t, y, x: side ? (R() < 0.5 ? -88 : 88) : 0, n, kind: 'landsknecht' };
      else { t = 'recruits'; row = recruits(); }
    } else if (t === 'recruits') {
      row = recruits();
    } else if (t === 'mud') {
      row = { t, y, x: R() < 0.5 ? -72 : 72 }; // half the road: go round it
    } else if (t === 'wolves') {
      row = { t, y, n: hazardN(t, L), speed: 0.9 + Math.min(0.8, L * 0.04), phase: R() * 6.28 };
    } else if (t === 'archers') {
      row = { t, y, n: hazardN(t, L), side: R() < 0.5 ? -1 : 1 };
    } else if (t === 'chest') {
      const good = R() < 0.6;
      row = { t, y, x: R() < 0.5 ? -92 : 92, good, n: good ? between(6, 10) + L : Math.max(3, Math.round(B * 0.25)) };
    } else {
      row = { t, y, phase: R() * 6.28, speed: 1.3 + Math.min(1.2, L * 0.08), n: hazardN(t, L) }; // two bales later
    }
    rows.push(row);
    B = Math.max(1, pass(B, row, 'best'));
    C = Math.max(1, pass(C, row, 'careful'));
    last = t;
    y -= GAP;
  }
  const yC = y - 420;
  const guards = Math.max(3, Math.min(C - 3, Math.round(C * (0.22 + Math.min(0.2, L * 0.015)))));
  const boss = L % 5 === 0;
  const castle = { y: yC, guards, boss, archers: 0, door: 0, bossHp: 0, bossK: 0 };
  const lvl = { L, rows, castle, par: 1, len: -yC, biome: (L - 1) % 4, ease: 0 };
  const build = () => {
    const after = Math.max(1, trialRun(lvl).arrive - castle.guards);
    castle.archers = Math.max(0.6, after * Math.min(0.08, 0.015 + L * 0.002));
    castle.bossK = Math.max(1, Math.round(after * 0.03));
    tuneCastle(castle, L, after);
  };
  build();
  // trial run: if the careful mob still falls, trim the last squad in the middle before the
  // spot where it falls (or the guards), then size the castle again
  for (let tries = 0; tries < 40; tries++) {
    const run = trialRun(lvl);
    if (run.failAt < 0 && run.left >= run.goal && run.low >= 1) break;
    const upTo = run.failAt >= 0 ? run.failAt : rows.length - 1;
    const sq = rows.slice(0, upTo + 1).reverse().find((r) => r.t === 'squad' && !r.x && r.n > 2);
    if (run.failAt < 0 && castle.guards > 3) castle.guards = Math.max(3, Math.round(castle.guards * 0.8));
    else if (sq) sq.n = Math.max(2, Math.round(sq.n * 0.8));
    else if (castle.guards > 3) castle.guards = Math.max(3, Math.round(castle.guards * 0.8));
    else break;
    build();
  }
  if (ease) easeLevel(lvl, ease);
  lvl.par = parOf(lvl);
  return lvl;
}

// After three defeats on a level each new try gets lighter (ease 1..3), the road stays the same.
export const easeFor = (fails) => Math.max(0, Math.min(3, (fails || 0) - 2));
export function easeLevel(lvl, ease) {
  const f = 1 - 0.15 * ease;
  const less = (n, min = 1) => Math.max(min, Math.round(n * f));
  for (const r of lvl.rows) {
    if (r.t === 'squad' || r.t === 'wolves' || r.t === 'archers') r.n = less(r.n, r.t === 'squad' ? 2 : 1);
    else if (r.t === 'bale' && ease >= 2) r.n = 1;
  }
  const c = lvl.castle;
  c.guards = less(c.guards, 2);
  c.door = less(c.door, 5);
  if (c.boss) c.bossHp = less(c.bossHp, 5);
  c.archers = Math.max(0.6, c.archers * f);
  c.bossK = less(c.bossK);
  lvl.ease = ease;
  return lvl;
}

// A broken save (wrong types, odd levels) starts fresh instead of locking the game.
export function cleanProg(raw) {
  const p = { lvl: 1, stars: {}, fails: {} };
  if (!raw || typeof raw !== 'object') return p;
  const isLvl = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_LEVEL;
  if (isLvl(raw.lvl)) p.lvl = raw.lvl;
  if (raw.stars && typeof raw.stars === 'object') {
    for (const [k, v] of Object.entries(raw.stars)) if (isLvl(Number(k)) && (v === 1 || v === 2 || v === 3)) p.stars[k] = v;
  }
  if (raw.fails && typeof raw.fails === 'object') {
    for (const [k, v] of Object.entries(raw.fails)) if (isLvl(Number(k)) && Number.isInteger(v) && v > 0) p.fails[k] = Math.min(99, v);
  }
  return p;
}

// Levels listed in the start window, newest first: the reached one, then older ones, at most `count`.
export function levelPage(reached, count) {
  const out = [];
  for (let l = reached; l >= 1 && out.length < count; l--) out.push(l);
  return out;
}
