// Balancing bot for Brunnengräber: digs wells with a simple strategy and reports how many shifts
// and how much play time a first well takes. Usage: node scripts/brunnen-sim.js [wells] [style]
// style: greedy (takes finds nearby), straight (only digs down), careless (always digs until it collapses)
import {
  createGame, startShift, act, tick, endShift, buy, canBuy, upgradeCost, stat, kindAt, findAt, isSeen,
  T, COLS, UPGRADE_LIST, LAYERS, layerOf, solid, nextWell,
} from '../client/brunnen/rules.js';

const HIT_S = 0.24, MOVE_S = 0.16, SHIFT_S = 9; // seconds per hit, per move, rope and shop per shift

export function playWell(seed, style = 'greedy', maxShifts = 200, from = null) {
  const g = from ? nextWell(from, seed) : createGame(seed);
  let time = 0;
  const log = [];
  while (!g.done && g.shift < maxShifts) {
    startShift(g);
    let exhausted = false, steps = 0;
    while (g.inShift && steps++ < 4000) {
      const [dx, dy] = choose(g, style);
      if (style !== 'careless' && (g.bag.length >= stat(g, 'kiepe') || g.puste < 2)) break;
      const ev = act(g, dx, dy);
      time += ev.type === 'hit' || ev.type === 'break' ? HIT_S : MOVE_S;
      for (const f of tick(g, ev.type === 'hit' || ev.type === 'break' ? HIT_S : MOVE_S)) void f;
      if (ev.type === 'win') break;
      if (ev.tired || g.puste <= 0) { exhausted = true; break; }
      if (ev.type === 'blocked' || ev.type === 'hard') {
        // try sideways, then give up the shift
        const alt = act(g, g.face, 0);
        if (alt.type === 'blocked' || alt.type === 'hard') { const b = act(g, -g.face, 0); if (b.type === 'blocked' || b.type === 'hard') break; }
      }
    }
    if (g.done) break;
    const r = endShift(g, exhausted);
    time += SHIFT_S;
    shop(g);
    log.push({ shift: g.shift, depth: g.rest.y, earned: r.earned, lost: r.lost.length });
  }
  return { g, coins: g.coins, rest: g.rest, shifts: g.shift, time, done: g.done, up: { ...g.up }, stats: g.stats, log };
}

// Greedy: go for a visible find next to the digger, else down; around hard rock sideways.
export function choose(g, style) {
  if (style === 'greedy') {
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      const x = g.x + dx, y = g.y + dy;
      if (findAt(g, x, y) && isSeen(g, x, y) && kindAt(g, x, y) === T.SOIL && g.bag.length < stat(g, 'kiepe')) return [dx, dy];
    }
    // a find two tiles to the side: step towards it
    for (const dx of [2, -2]) {
      const x = g.x + dx;
      if (x > 0 && x < COLS - 1 && findAt(g, x, g.y) && isSeen(g, x, g.y) && kindAt(g, g.x + Math.sign(dx), g.y) !== T.ROCK) return [Math.sign(dx), 0];
    }
  }
  return path(g);
}

// Cheapest first step towards any tile one row deeper (cost = hits, climbing counts double).
function path(g) {
  const power = stat(g, 'tool');
  const cost = (x, y, fromY) => {
    const k = kindAt(g, x, y);
    if (k === T.BED || y < 1) return Infinity;
    if (k === T.ROCK && g.up.tool < LAYERS[layerOf(y)].rock) return Infinity;
    if (!solid(k)) return y < fromY ? 2 : 0.3;
    return Math.ceil(g.world.hp[y * COLS + x] / power);
  };
  const key = (x, y) => y * COLS + x;
  const dist = new Map([[key(g.x, g.y), 0]]), first = new Map();
  const open = [[0, g.x, g.y]];
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [d, x, y] = open.shift();
    if (d > dist.get(key(x, y))) continue;
    if (y > g.deepest && first.has(key(x, y))) return first.get(key(x, y));
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
      const nx = x + dx, ny = y + dy, c = cost(nx, ny, y);
      if (c === Infinity) continue;
      const nd = d + c, k = key(nx, ny);
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        first.set(k, x === g.x && y === g.y ? [dx, dy] : first.get(key(x, y)));
        open.push([nd, nx, ny]);
      }
    }
  }
  return [0, 1];
}

// Buy upgrades: tool and Puste first, the basket when it filled up, the lamp when cheap.
function shop(g) {
  const weight = { tool: 1, puste: 1.1, kiepe: 1.4, lamp: 2.2 };
  for (let n = 0; n < 20; n++) {
    let best = null, bestScore = Infinity;
    for (const k of UPGRADE_LIST) {
      if (!canBuy(g, k)) continue;
      const s = upgradeCost(k, g.up[k]) * weight[k];
      if (s < bestScore) { best = k; bestScore = s; }
    }
    if (!best) return;
    buy(g, best);
  }
}

// Several wells in a row with the gear carried over: shifts and minutes per well.
export function playCampaign(seed, wells = 5, style = 'greedy') {
  const out = [];
  let prev = null;
  for (let n = 0; n < wells; n++) {
    const r = playWell(seed * 31 + n, style, 200, prev);
    out.push({ well: n, goal: r.g.world.goal, shifts: r.shifts, time: r.time, done: r.done, up: r.up, coins: r.coins });
    if (!r.done) break;
    prev = r.g;
  }
  return out;
}

const isMain = process.argv[1] && process.argv[1].endsWith('brunnen-sim.js');
if (isMain && process.argv[2] === 'campaign') {
  const runs = Number(process.argv[3] || 12), wells = Number(process.argv[4] || 6);
  const all = [];
  for (let s = 1; s <= runs; s++) all.push(playCampaign(s * 7919, wells));
  for (let n = 0; n < wells; n++) {
    const rs = all.map((c) => c[n]).filter(Boolean);
    const done = rs.filter((r) => r.done);
    const avg = (f) => (done.length ? done.reduce((a, r) => a + f(r), 0) / done.length : NaN);
    console.log(`well ${n + 1} (${rs[0] ? rs[0].goal : '?'} m): done ${done.length}/${runs}, shifts ${avg((r) => r.shifts).toFixed(1)}, ${(avg((r) => r.time) / 60).toFixed(1)} min, gear`,
      Object.fromEntries(UPGRADE_LIST.map((k) => [k, avg((r) => r.up[k]).toFixed(1)])));
  }
} else if (isMain) {
  const wells = Number(process.argv[2] || 40), style = process.argv[3] || 'greedy';
  const res = [];
  for (let s = 1; s <= wells; s++) res.push(playWell(s * 7919, style));
  const avg = (f) => res.reduce((a, r) => a + f(r), 0) / res.length;
  const med = (f) => { const v = res.map(f).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  console.log(`style ${style}, ${wells} wells, done ${res.filter((r) => r.done).length}`);
  console.log(`shifts avg ${avg((r) => r.shifts).toFixed(1)} median ${med((r) => r.shifts)}, time median ${(med((r) => r.time) / 60).toFixed(1)} min`);
  console.log(`bonks avg ${avg((r) => r.stats.bonks).toFixed(1)}, finds avg ${avg((r) => r.stats.finds).toFixed(0)}, lost avg ${avg((r) => r.stats.lost).toFixed(1)}`);
  console.log('upgrades at the end (avg):', Object.fromEntries(['tool', 'puste', 'kiepe', 'lamp'].map((k) => [k, avg((r) => r.up[k]).toFixed(1)])));
  const r0 = res[0];
  console.log('first well, per shift (depth reached / Taler):', r0.log.map((l) => `${l.depth}/${l.earned}`).join(' '));
}
