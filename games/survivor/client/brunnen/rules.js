// Brunnengräber rules: a seeded grid of soil layers, digging with stamina ("Puste"), a basket
// ("Kiepe") for finds, loose boulders and four upgrades. Pure and turn based, so the bot
// balancer (scripts/brunnen-sim.js) and the tests run it in Node; the client animates the events.

export const COLS = 11;          // columns 0 and COLS-1 are bedrock walls
export const GOAL = 60;          // the first well's water vein lies in this row (one row = one metre)
export const ROWS = GOAL + 2;    // one row of bedrock below the water
export const START_X = 5;        // the shaft starts under the well
// Every finished well brings the digger to the next village, whose water lies one layer deeper,
// down to the glowing layer. From then on the depth stays and the finds pay more.
export const goalOf = (well) => GOAL + 12 * Math.min(well, 3);
// Each village's ground is harder and its finds are worth more, so the carried gear keeps mattering.
export const hardScale = (well) => 1.45 ** Math.min(well, 6);
export const valueScale = (well) => 1.35 ** Math.min(well, 6);
// The village pays a reward for every finished well.
export const wellReward = (well) => 120 * (well + 1);

// Soil layers from the top: hit points per tile and the tool level hard rock ("Fels") needs there.
export const LAYERS = [
  { key: 'erde', from: 1, hp: 6, rock: 99 },
  { key: 'lehm', from: 12, hp: 14, rock: 2 },
  { key: 'sand', from: 24, hp: 28, rock: 3 },
  { key: 'schiefer', from: 36, hp: 50, rock: 5 },
  { key: 'granit', from: 48, hp: 80, rock: 6 },
  { key: 'hoehle', from: 60, hp: 120, rock: 7 },
  { key: 'ruine', from: 72, hp: 170, rock: 8 },
  { key: 'glut', from: 84, hp: 240, rock: 9 },
];
export const layerOf = (y) => {
  let i = 0;
  while (i + 1 < LAYERS.length && y >= LAYERS[i + 1].from) i++;
  return i;
};

// Finds hidden in the soil: value in Taler, layers where they occur and chance per tile.
export const FINDS = {
  beutel: { value: 8, layers: [0, 1], p: 0.025 },
  hammer: { value: 4, layers: [0, 1, 2], p: 0.012 },
  kupfer: { value: 7, layers: [0, 1, 2], p: 0.08 },
  silber: { value: 16, layers: [1, 2, 3], p: 0.06 },
  gold: { value: 36, layers: [2, 3, 4, 5], p: 0.05 },
  gem_1: { value: 24, layers: [1, 2], p: 0.015 },
  gem_2: { value: 40, layers: [2, 3], p: 0.015 },
  gem_3: { value: 65, layers: [3, 4, 5], p: 0.014 },
  gem_4: { value: 110, layers: [4, 5, 6, 7], p: 0.014 },
  ente: { value: 90, layers: [5], p: 0.012 },          // a lost bath duck in the dripstone cave
  hufeisen: { value: 130, layers: [5, 6], p: 0.012 },
  kerze: { value: 150, layers: [6], p: 0.014 },
  kochtopf: { value: 180, layers: [6, 7], p: 0.012 },
  gral: { value: 650, layers: [6, 7], p: 0.0025 },
  glutstein: { value: 160, layers: [7], p: 0.05 },
  truhe: { value: 45, layers: [0, 1, 2, 3, 4, 5, 6, 7], p: 0.004, perLayer: 35 },
};
export const findValue = (k, y, well = 0) => Math.round((FINDS[k].value + (FINDS[k].perLayer || 0) * layerOf(y)) * valueScale(well));

// Upgrades, level 0 to 10. Tool: damage per hit. Puste: hits per shift. Kiepe: finds carried.
// Lamp: light radius in tiles.
export const UPGRADES = {
  tool: { vals: [1, 1.5, 2.2, 3.2, 4.6, 6.5, 9, 12.5, 17, 23, 31], base: 18, grow: 1.9 },
  puste: { vals: [60, 75, 95, 120, 150, 185, 230, 290, 360, 440, 540], base: 14, grow: 1.8 },
  kiepe: { vals: [5, 8, 11, 15, 20, 26, 33, 42, 52, 63, 75], base: 12, grow: 1.75 },
  lamp: { vals: [1.6, 2.1, 2.6, 3.1, 3.7, 4.3, 5, 5.8, 6.6, 7.4, 8.2], base: 10, grow: 1.8 },
};
export const UPGRADE_LIST = Object.keys(UPGRADES);
export const MAX_LEVEL = 10;
export const upgradeCost = (k, lv) => Math.round(UPGRADES[k].base * UPGRADES[k].grow ** lv / 5) * 5;
export const stat = (g, k) => UPGRADES[k].vals[g.up[k]];

// The village pays for every new metre of well, so progress always earns a little.
export const metrePay = (y) => 1 + layerOf(y);
export const CLIMB_COST = 0.5;     // Puste per tile climbed up
export const BONK = 0.2;           // share of max Puste a falling boulder costs
export const LOOSE_TIME = 0.7;     // seconds a boulder wobbles before it falls

// Tile kinds in the saved grid string
export const T = { AIR: '.', BED: '#', SOIL: 's', ROCK: 'X', BOULDER: 'O', WATER: 'W' };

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

const idx = (x, y) => y * COLS + x;

// A fresh well: grid of tile kinds, hit points and finds, all from the seed.
export function createWorld(seed, goal = GOAL, hard = 1) {
  const R = rng(seed);
  const rows = goal + 2;
  const kind = [], hp = [], find = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < COLS; x++) {
      let k = T.SOIL, f = '';
      if (y === 0) k = T.AIR;
      else if (x === 0 || x === COLS - 1 || y === rows - 1) k = T.BED;
      else if (y === goal) k = T.WATER;
      else {
        const L = layerOf(y), r = R();
        // a little hard rock from the clay down, boulders from metre 4
        if (L >= 1 && r < 0.05 + L * 0.012 && y < goal - 1) k = T.ROCK;
        else if (y >= 4 && r > 0.955 - L * 0.006 && y < goal - 2) k = T.BOULDER;
        if (k === T.SOIL) {
          let roll = R();
          for (const [name, d] of Object.entries(FINDS)) {
            if (!d.layers.includes(L)) continue;
            if (roll < d.p) { f = name; break; }
            roll -= d.p;
          }
        }
      }
      kind.push(k); find.push(f);
      hp.push(tileHp(k, y, f, goal, hard));
    }
  }
  // the first metre under the well is already dug, so the digger has somewhere to stand
  kind[idx(START_X, 1)] = T.AIR; find[idx(START_X, 1)] = ''; hp[idx(START_X, 1)] = 0;
  return { seed, goal, rows, hard, kind, hp, find };
}

export function tileHp(k, y, f = '', goal = GOAL, hard = 1) {
  if (k === T.SOIL) return LAYERS[layerOf(y)].hp * hard * (f ? 1.25 : 1);
  if (k === T.BOULDER) return LAYERS[layerOf(y)].hp * hard * 1.5;
  if (k === T.ROCK) return LAYERS[layerOf(y)].hp * hard * 2.5;
  if (k === T.WATER) return LAYERS[layerOf(goal - 1)].hp * hard;
  return 0;
}

export function createGame(seed = 1, well = 0) {
  return {
    well,                        // wells finished before this one
    world: createWorld(seed, goalOf(well), hardScale(well)),
    x: START_X, y: 0,            // the digger; y 0 is the surface
    face: 1,
    up: { tool: 0, puste: 0, kiepe: 0, lamp: 0 },
    puste: 0, bag: [], coins: 0, wage: 0, wageM: 0,
    shift: 0, inShift: false, deepest: 0, done: false,
    rest: { x: START_X, y: 1 },  // where the last shift ended; the next one starts there
    loose: [],                   // boulders about to fall: { x, y, t }
    seen: new Set(),
    stats: { dug: 0, finds: 0, earned: 0, bonks: 0, lost: 0 },
  };
}

export const kindAt = (g, x, y) => (x < 0 || x >= COLS || y < 0 || y >= g.world.rows ? (y < 0 ? T.AIR : T.BED) : g.world.kind[idx(x, y)]);
export const findAt = (g, x, y) => (x < 0 || x >= COLS || y < 0 || y >= g.world.rows ? '' : g.world.find[idx(x, y)]);
export const hpAt = (g, x, y) => g.world.hp[idx(x, y)];
export const fullHp = (g, x, y) => tileHp(kindAt(g, x, y), y, findAt(g, x, y), g.world.goal, g.world.hard);
const setKind = (g, x, y, k) => { g.world.kind[idx(x, y)] = k; g.world.hp[idx(x, y)] = tileHp(k, y, '', g.world.goal, g.world.hard); };
export const solid = (k) => k !== T.AIR;

// Start a shift: full Puste, lowered back to where the last shift ended.
export function startShift(g) {
  g.shift++;
  g.inShift = true;
  g.puste = stat(g, 'puste');
  g.x = g.rest.x; g.y = Math.max(1, g.rest.y);
  // a boulder may have landed on the old spot meanwhile: go up to the first free tile
  while (g.y > 1 && solid(kindAt(g, g.x, g.y))) g.y--;
  if (solid(kindAt(g, g.x, g.y))) { g.x = START_X; g.y = 1; }
  look(g);
}

// Mark tiles within the lamp's light as seen. Daylight reaches the top metres.
export function look(g) {
  const r = stat(g, 'lamp'), ri = Math.ceil(r);
  for (let y = g.y - ri; y <= g.y + ri; y++) for (let x = g.x - ri; x <= g.x + ri; x++) {
    if ((x - g.x) ** 2 + (y - g.y) ** 2 <= r * r && y >= 0 && y < g.world.rows && x >= 0 && x < COLS) g.seen.add(idx(x, y));
  }
  for (let y = 0; y <= 2; y++) for (let x = 0; x < COLS; x++) g.seen.add(idx(x, y));
}
export const isSeen = (g, x, y) => g.seen.has(idx(x, y));

// One action towards dx, dy (one of the four directions). Returns an event for the client:
// move, climb, hit, break, hard, blocked, tired, win.
export function act(g, dx, dy) {
  if (!g.inShift || g.done) return { type: 'idle' };
  if (dx) g.face = dx;
  const tx = g.x + dx, ty = g.y + dy;
  if (ty < 1) return { type: 'blocked' };    // the rope brings the digger up, not the ladder
  const k = kindAt(g, tx, ty);
  if (k === T.BED) return { type: 'blocked' };
  if (!solid(k)) {
    if (dy < 0) {
      if (g.puste < CLIMB_COST) return tired(g);
      g.puste -= CLIMB_COST;
    }
    g.x = tx; g.y = ty;
    look(g);
    const ev = { type: dy < 0 ? 'climb' : 'move' };
    pickUp(g, tx, ty, ev);
    if (g.puste <= 0) return tired(g, ev);
    return ev;
  }
  if (k === T.ROCK && g.up.tool < LAYERS[layerOf(ty)].rock) return { type: 'hard', x: tx, y: ty, need: LAYERS[layerOf(ty)].rock };
  if (g.puste < 1) return tired(g);
  g.puste -= 1;
  const i = idx(tx, ty);
  g.world.hp[i] -= stat(g, 'tool');
  if (g.world.hp[i] > 0.001) return { type: 'hit', x: tx, y: ty, left: g.world.hp[i] / fullHp(g, tx, ty) };
  // broken through
  const f = g.world.find[i];
  setKind(g, tx, ty, T.AIR);
  g.stats.dug++;
  const ev = { type: 'break', x: tx, y: ty, kind: k };
  if (k === T.WATER) {
    g.done = true; g.inShift = false;
    g.x = tx; g.y = ty;
    g.deepest = g.world.goal;
    // the basket, the last metres and the village's reward are paid out at once
    const reward = wellReward(g.well);
    const earned = g.bag.reduce((sum, b) => sum + b.v, 0) + g.wage + reward;
    g.coins += earned; g.stats.earned += earned;
    g.bag = []; g.wage = 0; g.wageM = 0;
    return { ...ev, type: 'win', earned, reward };
  }
  // the digger steps into the opened tile; a find that does not fit stays lying there
  g.x = tx; g.y = ty;
  if (f) { if (!pickUp(g, tx, ty, ev)) ev.lostFind = f; }
  if (g.y > g.deepest) { g.deepest = g.y; g.wage += metrePay(g.y); g.wageM++; ev.metre = metrePay(g.y); }
  look(g);
  loosen(g);
  if (g.puste <= 0) return tired(g, ev);
  return ev;
}

// Take the find lying on tile x, y into the basket if there is room. A full basket leaves it
// there until the digger comes by with room (the next shift, or after a climb).
function pickUp(g, x, y, ev) {
  const i = idx(x, y), f = g.world.find[i];
  if (!f || g.bag.length >= stat(g, 'kiepe')) return false;
  const v = findValue(f, y, g.well);
  g.bag.push({ k: f, v });
  g.world.find[i] = '';
  g.stats.finds++;
  ev.find = f; ev.value = v;
  return true;
}

function tired(g, ev = { type: 'tired' }) {
  return { ...ev, tired: true };
}

// Boulders with air below start to wobble; tick() lets them fall.
function loosen(g) {
  for (let y = 1; y < g.world.rows - 1; y++) for (let x = 1; x < COLS - 1; x++) {
    if (kindAt(g, x, y) !== T.BOULDER || solid(kindAt(g, x, y + 1))) continue;
    if (!g.loose.some((b) => b.x === x && b.y === y)) g.loose.push({ x, y, t: LOOSE_TIME });
  }
}

// Advance falling boulders by dt seconds. Returns falls: { x, from, to, bonk }.
export function tick(g, dt) {
  const falls = [];
  for (const b of g.loose) {
    b.t -= dt;
    if (b.t > 0) continue;
    if (kindAt(g, b.x, b.y) !== T.BOULDER) { b.gone = true; continue; }
    let y = b.y;
    let bonk = false;
    while (!solid(kindAt(g, b.x, y + 1))) {
      if (g.inShift && b.x === g.x && y + 1 === g.y) { bonk = true; break; }
      y++;
    }
    setKind(g, b.x, b.y, T.AIR);
    if (bonk) {
      // it bursts on the straw hat
      g.puste = Math.max(0, g.puste - stat(g, 'puste') * BONK);
      g.stats.bonks++;
    } else { setKind(g, b.x, y, T.BOULDER); g.world.find[idx(b.x, y)] = ''; }
    falls.push({ x: b.x, from: b.y, to: bonk ? y + 1 : y, bonk });
    b.gone = true;
  }
  g.loose = g.loose.filter((b) => !b.gone);
  if (falls.length) loosen(g);
  return falls;
}

// End a shift. Pulled up by the rope (voluntary) keeps the whole basket; collapsing from
// exhaustion drops half of it. Sells everything and returns the receipt.
export function endShift(g, exhausted) {
  g.inShift = false;
  g.loose = [];
  g.rest = { x: g.x, y: g.y };
  g.x = START_X; g.y = 0;
  let lost = [];
  if (exhausted && g.bag.length) {
    const keep = Math.ceil(g.bag.length / 2);
    // the most valuable finds stay in the basket
    g.bag.sort((a, b) => b.v - a.v);
    lost = g.bag.slice(keep);
    g.bag = g.bag.slice(0, keep);
    g.stats.lost += lost.length;
  }
  const sold = g.bag, wage = g.wage, metres = g.wageM;
  const earned = sold.reduce((s, f) => s + f.v, 0) + wage;
  g.wage = 0; g.wageM = 0;
  g.coins += earned;
  g.stats.earned += earned;
  g.bag = [];
  return { sold, lost, wage, metres, earned };
}

// After a finished well: the next village, one layer deeper. Tools, coins and the count stay.
export function nextWell(g, seed) {
  const n = createGame(seed, g.well + 1);
  n.up = { ...g.up };
  n.coins = g.coins;
  return n;
}

export function canBuy(g, k) {
  return g.up[k] < MAX_LEVEL && g.coins >= upgradeCost(k, g.up[k]);
}
export function buy(g, k) {
  if (!canBuy(g, k)) return false;
  g.coins -= upgradeCost(k, g.up[k]);
  g.up[k]++;
  return true;
}

// Save and load: the grid as strings, the rest as plain JSON.
export function serialize(g) {
  const s = {
    v: 2, well: g.well, seed: g.world.seed, rest: g.rest, face: g.face, up: g.up, coins: g.coins, shift: g.shift,
    deepest: g.deepest, done: g.done, stats: g.stats,
    kind: g.world.kind.join(''), find: g.world.find.map((f) => f || '-').join(','),
    dmg: g.world.hp.map((h, i) => Math.round((tileHp(g.world.kind[i], Math.floor(i / COLS), g.world.find[i], g.world.goal, g.world.hard) - h) * 10) / 10)
      .map((d, i) => (d > 0 ? `${i}:${d}` : '')).filter(Boolean).join(','),
    seen: [...g.seen].join(','),
  };
  // The grid already lacks the finds in the basket, so an open shift has to keep the basket too.
  if (g.inShift) s.open = { x: g.x, y: g.y, puste: g.puste, bag: g.bag, wage: g.wage, wageM: g.wageM };
  return s;
}
export function deserialize(s) {
  // v1 saves come from before there were several wells: they are the first well
  if (!s || (s.v !== 1 && s.v !== 2)) return null;
  const g = createGame(s.seed, s.v === 2 ? Math.max(0, s.well | 0) : 0);
  const rows = g.world.rows;
  const kind = String(s.kind || '').split('');
  const find = String(s.find || '').split(',').map((f) => (f === '-' ? '' : f));
  if (kind.length !== COLS * rows || find.length !== COLS * rows) return null;
  g.world.kind = kind; g.world.find = find;
  g.world.hp = kind.map((k, i) => tileHp(k, Math.floor(i / COLS), find[i], g.world.goal, g.world.hard));
  for (const p of String(s.dmg || '').split(',').filter(Boolean)) {
    const [i, d] = p.split(':').map(Number);
    if (g.world.hp[i] > d) g.world.hp[i] -= d;
  }
  Object.assign(g, {
    face: s.face === -1 ? -1 : 1, coins: s.coins | 0, shift: s.shift | 0,
    deepest: s.deepest | 0, done: !!s.done,
  });
  for (const k of UPGRADE_LIST) g.up[k] = Math.max(0, Math.min(MAX_LEVEL, (s.up && s.up[k]) | 0));
  Object.assign(g.stats, s.stats || {});
  for (const i of String(s.seen || '').split(',').filter(Boolean)) g.seen.add(Number(i));
  if (s.rest) g.rest = { x: Math.max(1, Math.min(COLS - 2, s.rest.x | 0)), y: Math.max(1, Math.min(g.world.goal - 1, s.rest.y | 0)) };
  const o = s.open;
  if (o && !g.done) {
    // a shift that was still running when the page closed; the client settles it like the rope
    g.inShift = true;
    g.x = Math.max(1, Math.min(COLS - 2, o.x | 0));
    g.y = Math.max(1, Math.min(g.world.goal - 1, o.y | 0));
    g.puste = Math.max(0, Number(o.puste) || 0);
    g.bag = (Array.isArray(o.bag) ? o.bag : []).filter((b) => b && FINDS[b.k] && Number.isFinite(b.v))
      .slice(0, stat(g, 'kiepe')).map((b) => ({ k: b.k, v: Math.max(0, Math.round(b.v)) }));
    g.wage = Math.max(0, o.wage | 0); g.wageM = Math.max(0, o.wageM | 0);
  }
  return g;
}

// Settle a shift that a closed page left open: pay out as if the rope pulled the digger up, or
// as if he ran out of Puste when he already had. Returns the receipt, or null without an open shift.
export function settleOpenShift(g) {
  if (!g.inShift) return null;
  return endShift(g, g.puste <= 0);
}
