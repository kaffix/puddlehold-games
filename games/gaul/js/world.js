// Land I (Mumpitz) after the owner's sketch (13.11.2026, art/raw/karte_vorlage.jpg): a river loops
// round the walled Altstadt in the west and the Mühlenviertel in the east and runs past the
// Flusslände harbour in the south; between them the Marktflecken grid with the horse paddock
// and the Rennbahn, above it the Burgberg with castle and villas on a rocky hill, the farms of
// Matschauen in the north-west and the Wilderwald in the north-east. Bridges with gate towers
// join the districts. The water comes from the sketch (js/mapdata.js, scripts/make-map.py),
// everything else is laid out here in the sketch's pixel coordinates. Built from a seed in one
// pass, no DOM, so the tests run it under node.
import { SKETCH, WATER_RUNS } from './mapdata.js';
import { laySultanat, VILLAGES_II } from './land2.js';
import { layShogunat, VILLAGES_III } from './land3.js';

export const TILE = 64; // screen px per tile at zoom 1 (size of the v6 ground tiles)
export const W = 2048;
export const H = 1152;
export const CELL = 32; // tiles per side of a spatial index cell
const K = W / SKETCH.w; // tiles per sketch pixel
const T = (v) => Math.round(v * K);
const TP = (pts) => pts.map(([x, y]) => [T(x), T(y)]);

export const G = { grass: 0, cobble: 1, dirt: 2, water: 3, mud: 4, sand: 5, lush: 6, dark: 7, hay: 8 };

// Footprints in tiles (ground the prop stands on). The sprite (assets/v6/props) is drawn with
// the middle of its front edge on the middle of the footprint's front edge and rises above it
// (oblique view, 13.11.2026).
export const FOOT = {
  cottage_red: [5, 3], cottage_straw: [5, 3], cottage_slate: [5, 3], cottage_shingle: [5, 3],
  long_red: [9, 3], long_straw: [9, 3], long_slate: [9, 3],
  barn: [6, 4], stable: [6, 3], villa: [7, 4], warehouse: [7, 4],
  stall_red: [3, 2], stall_blue: [3, 2], stall_green: [3, 2], stall_yellow: [3, 2], well: [3, 2],
  wall_h: [4, 2], wall_v: [2, 5], tower_round: [4, 3], gatehouse: [13, 3], bridge_gate: [7, 3],
  rocks: [6, 3], rock: [2, 1], boulder: [1, 1], castle: [24, 8],
  windmill: [5, 3], watermill: [7, 4], sawmill: [8, 4], logs: [3, 2], planks: [3, 2], crane: [4, 2],
  rowboat: [4, 2], ship: [8, 3], pier: [4, 2], grandstand: [11, 3], finish: [1, 1], dye: [6, 2],
  fence_h: [3, 1], fence_v: [1, 2], trough: [2, 1], board: [3, 1], lantern: [1, 1], haybales: [3, 2],
  oak: [2, 2], pine: [2, 2], bush: [2, 1], hedge: [2, 1], barrel: [1, 1], crate: [1, 1], sacks: [1, 1],
  woodpile: [1, 1], hay: [1, 1], cart_hay: [2, 1], cart_empty: [2, 1], statue: [1, 1], chest: [1, 1],
  flowers: [1, 1], tuft: [1, 1], reed: [1, 1],
  // Land II (Sultanat), sheet props_sultan
  s_house_white: [5, 3], s_house_ochre: [5, 3], s_house_sand: [5, 3], s_house_pink: [5, 3],
  s_long_white: [9, 3], s_long_ochre: [9, 3], s_long_pink: [9, 3], s_caravan: [8, 4], s_shade: [5, 3],
  s_villa: [7, 4], s_warehouse: [7, 4], s_stall_carpet: [3, 2], s_stall_spice: [3, 2], s_stall_pots: [3, 2],
  s_stall_fruit: [3, 2], s_well: [3, 2], s_wall_h: [4, 2], s_gatehouse: [13, 3], s_tower: [4, 3], s_wall_v: [2, 5],
  s_gate: [7, 3], s_rocks: [6, 3], s_palace: [40, 10], palm: [2, 1], palm2: [3, 1], palm_date: [2, 1],
  shrub_dry: [2, 1], bush_flower: [2, 1], dhow_ship: [8, 3], felucca: [4, 2], s_pier: [4, 2], s_grandstand: [11, 3],
  s_finish: [1, 1], mudwall_h: [3, 1], mudwall_v: [1, 2], s_trough: [2, 1], s_board: [3, 1], s_lantern: [1, 1],
  pots: [2, 1], carpets: [2, 1], spices: [2, 1], dates: [2, 1], s_dye: [6, 2],
  // Land III (Shogunat), sheet props_shogun
  j_house_curtain: [5, 3], j_house_lantern: [5, 3], j_house_white: [5, 3], j_house_straw: [5, 3],
  j_long_shop: [9, 3], j_long_farm: [9, 3], j_long_store: [7, 3], j_stable: [6, 3], j_teahouse: [5, 3],
  j_villa: [7, 4], j_warehouse: [7, 4], j_stall_rice: [3, 2], j_stall_fish: [3, 2], j_stall_sake: [3, 2],
  j_stall_veg: [3, 2], j_well: [3, 2], j_wall_h: [4, 2], j_gatehouse: [13, 3], j_tower: [4, 3], j_wall_v: [2, 5],
  j_gate: [7, 3], j_rocks: [6, 3], j_castle: [40, 10], pine_j: [3, 1], sakura: [3, 1], bamboo: [2, 1], maple: [3, 1],
  azalea: [2, 1], junk: [8, 3], sampan_boat: [4, 2], j_pier: [4, 2], j_grandstand: [11, 3], j_finish: [1, 1],
  bamboo_h: [3, 1], bamboo_v: [1, 2], j_trough: [2, 1], j_board: [3, 1], j_lantern: [1, 1],
  ricebales: [2, 1], sake: [2, 1], fish: [2, 1], tea: [2, 1], j_dye: [6, 2],
};
// Sprite names that differ from the prop key.
const SPRITE = { barrel: 'barrels' };
// Props you can jump over on foot (a ridden horse leaps them), props lying flat on the ground
// or the water (drawn under the figures, nothing blocks), and buildings (for the map).
export const LOW_KEYS = new Set(['trough', 'barrel', 'crate', 'sacks', 'hay', 'haybales', 'fence_h', 'fence_v', 'bush', 'woodpile', 'planks', 'chest',
  's_trough', 'mudwall_h', 'mudwall_v', 'shrub_dry', 'bush_flower', 'pots', 'carpets', 'spices', 'dates',
  'j_trough', 'bamboo_h', 'bamboo_v', 'azalea', 'ricebales', 'sake', 'fish', 'tea']);
export const FLAT_KEYS = new Set(['pier', 'flowers', 'tuft', 'reed', 's_pier', 'j_pier']);
export const HOUSE_KEYS = new Set(['cottage_red', 'cottage_straw', 'cottage_slate', 'cottage_shingle', 'long_red', 'long_straw', 'long_slate',
  'barn', 'stable', 'villa', 'warehouse', 'wall_h', 'wall_v', 'tower_round', 'gatehouse', 'bridge_gate', 'castle', 'windmill', 'watermill', 'sawmill', 'grandstand',
  's_house_white', 's_house_ochre', 's_house_sand', 's_house_pink', 's_long_white', 's_long_ochre', 's_long_pink', 's_caravan', 's_shade',
  's_villa', 's_warehouse', 's_wall_h', 's_wall_v', 's_tower', 's_gatehouse', 's_gate', 's_palace', 's_grandstand',
  'j_house_curtain', 'j_house_lantern', 'j_house_white', 'j_house_straw', 'j_long_shop', 'j_long_farm', 'j_long_store', 'j_stable', 'j_teahouse',
  'j_villa', 'j_warehouse', 'j_wall_h', 'j_wall_v', 'j_tower', 'j_gatehouse', 'j_gate', 'j_castle', 'j_grandstand']);
// Roofs cannot be walked on any more in the oblique view; kept empty for the rules in sim.js.
export const ROOF_KEYS = new Set();
const STYLES = {
  town: { sq: ['cottage_red', 'cottage_red', 'cottage_slate', 'cottage_shingle'], long: ['long_red', 'long_slate', 'long_red'], big: ['villa', 'warehouse'] },
  country: { sq: ['cottage_straw', 'cottage_straw', 'cottage_shingle', 'cottage_red'], long: ['long_straw', 'long_straw', 'long_red'], big: ['barn', 'barn', 'stable'] },
};
// What lies around: weapons, bread (hearts full), leather vest (armour), horseshoe (a life).
export const PICKUPS = ['sling', 'sling', 'sling', 'eggs', 'eggs', 'bow', 'bow', 'bread', 'bread', 'vest', 'vest', 'shoe'];

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
/** Smooth value noise in 0..1, three octaves. */
function noise(seed) {
  const r = rng(seed);
  const P = new Float32Array(256 * 256);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const i0 = (yi & 255) * 256, i1 = ((yi + 1) & 255) * 256, j0 = xi & 255, j1 = (xi + 1) & 255;
    const a = P[i0 + j0], b = P[i0 + j1], c = P[i1 + j0], d = P[i1 + j1];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  return (x, y) => (n(x, y) * 0.5 + n(x * 2.1, y * 2.1) * 0.25 + n(x * 4.3, y * 4.3) * 0.125) / 0.875;
}

// ---------- the sketch's water, 0/1 per cell ----------
let sketchWater = null;
function waterGrid() {
  if (sketchWater) return sketchWater;
  const { cw, ch } = SKETCH;
  const a = new Uint8Array(cw * ch);
  WATER_RUNS.forEach((row, y) => {
    let x = 0, v = 0;
    for (const n of row.split('.').map(Number)) { if (v) a.fill(1, y * cw + x, y * cw + x + n); x += n; v ^= 1; }
  });
  return (sketchWater = a);
}
/** 0..1: how much water the sketch has at tile (x, y), bilinear between its cells. */
function wetness(x, y) {
  const g = waterGrid(), { cw, ch, step } = SKETCH;
  const u = Math.max(0, Math.min(cw - 1.001, (x + 0.5) / K / step - 0.5)), v = Math.max(0, Math.min(ch - 1.001, (y + 0.5) / K / step - 0.5));
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const at = (a, b) => g[b * cw + a];
  return at(i, j) * (1 - fx) * (1 - fy) + at(i + 1, j) * fx * (1 - fy) + at(i, j + 1) * (1 - fx) * fy + at(i + 1, j + 1) * fx * fy;
}

// ---------- layout (tiles, from the sketch's pixels) ----------
export const ALT = { cx: T(228), cy: T(525), r: T(176) }; // walled round Altstadt
ALT.x = ALT.cx - ALT.r; ALT.y = ALT.cy - ALT.r; ALT.w = ALT.h = ALT.r * 2;
export const BURG = { cx: T(822), cy: T(230), rx: T(294), ry: T(122) }; // rocky hill
BURG.x = BURG.cx - BURG.rx; BURG.y = BURG.cy - BURG.ry; BURG.w = BURG.rx * 2; BURG.h = BURG.ry * 2;
export const CASTLE = { x: T(806) - 42, y: T(78), w: 86, h: 56 }; // castle walls on top
const SX = [495, 572, 650, 728, 806, 900, 1075].map(T); // Marktflecken streets
const SY = [360, 425, 492, 560, 630, 705].map(T);
export const MF = { x: SX[0], y: SY[0], w: SX[6] - SX[0] + 5, h: SY[5] - SY[0] + 5 };
export const MARKET = { x: SX[2] + 50, y: SY[1] + 12, w: 92, h: 60 };
export const PADDOCK = { x: SX[5] + 14, y: SY[1] + 12, w: 60, h: 40 };
export const RENN = { cx: T(960), cy: T(640), rx: 132, ry: 58 }; // race track
export const MUEHL = { cx: T(1390), cy: T(510), rx: T(222), ry: T(192) }; // island of the mills
MUEHL.x = MUEHL.cx - MUEHL.rx; MUEHL.y = MUEHL.cy - MUEHL.ry; MUEHL.w = MUEHL.rx * 2; MUEHL.h = MUEHL.ry * 2;
export const HAFEN = { x: T(445), y: T(722), w: T(700), h: T(70) }; // Flusslände quay
export const MATSCH = { x: 0, y: 0, w: T(470), h: T(255) };
export const WILD = { x: T(1130), y: 0, w: W - T(1130), h: T(285) };
// The Hehler's yards (found near these sketch points), paint shops, and the district names
// for the map and the race jobs.
export const HEHLERS = [];
export const PAINTERS = [];
export const CRIERS = []; // where the town criers stand
export const VILLAGES = [
  { x: ALT.cx, y: ALT.cy + 30, name: 'Altstadt' }, { x: T(806), y: T(300), name: 'Burgberg' },
  { x: SX[4], y: SY[2] + 40, name: 'Marktflecken' }, { x: RENN.cx, y: RENN.cy + RENN.ry + 12, name: 'Rennbahn' },
  { x: MUEHL.cx, y: MUEHL.cy, name: 'Mühlenviertel' }, { x: T(806), y: T(780), name: 'Flusslände' },
  { x: T(300), y: T(160), name: 'Matschauen' }, { x: T(1450), y: T(160), name: 'Wilderwald' },
];
export let HEHLER = null;
// the stud farm outside the town (Gestüt): yard, paddock and the gate where you buy and build
export const STUD = {};
// the Fuhrhof by the market: carts to the other lands, and the land's coup (lands.js)
export const FUHRHOF = { x: 0, y: 0 };
export const START = { x: MARKET.x + MARKET.w / 2 + 0.5, y: MARKET.y + MARKET.h / 2 + 8.5 };
const START_I = { ...START };
const VILLAGES_I = VILLAGES.slice();
/** The quarter names of land i, whichever land is played now (the own band's list). */
export const quarterNames = (i) => [VILLAGES_I, VILLAGES_II, VILLAGES_III][i].map((v) => v.name);

function inside(r, x, y, m = 0) { return x >= r.x - m && y >= r.y - m && x < r.x + r.w + m && y < r.y + r.h + m; }
export function inRect(r, x, y) { return inside(r, x, y); }
const inEll = (e, x, y, s = 1) => ((x - e.cx) / (e.rx * s)) ** 2 + ((y - e.cy) / (e.ry * s)) ** 2 < 1;

// Roads as sketch polylines: [points, width, ground]. Riders and coaches travel the main ones.
const MAIN = [
  [[806, 186], [806, 707]], // castle gate down through the Marktflecken
  [[250, 707], [1175, 707], [1290, 702], [1420, 692], [1480, 662]], // south road over two bridges
  [[392, 495], [495, 495]], // Altstadt east gate to the grid
  [[1075, 495], [1300, 495], [1400, 440], [1520, 420], [1600, 470]], // grid to the mills
  [[450, 792], [1140, 792]], // quay
  [[420, 175], [420, 350], [410, 470], [392, 495]], // Matschauen bridge to the Altstadt
  [[1205, 440], [1205, 250], [1175, 175], [1090, 105], [985, 40]], // north bridge into the hills
];
const COUNTRY = [
  [[1205, 250], [1300, 205], [1450, 245], [1620, 250]],
  [[420, 175], [300, 165], [170, 150], [40, 190]], [[420, 175], [480, 110], [560, 60], [640, 15]],
  [[300, 165], [320, 60], [390, 15]], [[170, 150], [160, 60]], [[1300, 495], [1350, 600], [1480, 662], [1580, 640]],
  [[600, 707], [600, 792]], [[1000, 707], [1000, 792]], [[1560, 248], [1560, 120]], [[1330, 220], [1330, 150]],
  [[600, 300], [1030, 300]],
];

export function buildWorld(seed = 7, land = 0) {
  HEHLERS.length = 0; PAINTERS.length = 0;
  for (const k of Object.keys(STUD)) delete STUD[k];
  let sandOk = false; // Land II stands on sand: houses and trees may go there
  const rand = rng(seed);
  const nz = noise(seed + 11), nz2 = noise(seed + 23);
  const N = W * H;
  const ground = new Uint8Array(N).fill(G.grass);
  const solid = new Uint8Array(N); // 1 wall/prop, 2 water
  const bridge = new Uint8Array(N);
  const road = new Uint8Array(N); // no houses or trees here
  const zone = new Uint8Array(N); // town or village: no forest
  const low = new Uint8Array(N); // jumpable props
  const house = new Uint8Array(N); // buildings (map colour)
  const roof = new Uint8Array(N); // unused in the oblique view (sim.js keeps the rules)
  const stair = new Uint8Array(N);
  const sea = new Uint8Array(N);
  const props = [], decals = [], horseSpots = [], pickups = [], boards = [], routes = [];
  const idx = (x, y) => y * W + x;
  const ok = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const set = (x, y, g) => { if (ok(x, y)) ground[idx(x, y)] = g; };
  const rect = (x, y, w, h, g) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, g); };
  const mark = (arr, x, y, w, h, v = 1) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (ok(i, j)) arr[idx(i, j)] = v; };
  const isWater = (x, y) => ok(x, y) && ground[idx(x, y)] === G.water;
  // roads cross the water on bridges
  const roadTile = (x, y, g) => {
    if (!ok(x, y) || x < 2 || y < 2 || x >= W - 2 || y >= H - 2) return;
    const k = idx(x, y);
    if (solid[k] === 1) return;
    if (ground[k] === G.water) { bridge[k] = 1; solid[k] = 0; ground[k] = G.cobble; } else if (!bridge[k]) ground[k] = g;
    road[k] = 1;
  };
  const roadRect = (x, y, w, h, g = G.cobble) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) roadTile(i, j, g); };
  const path = (pts, wd, g) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let s = 0; s <= n; s++) {
        const x = ax + ((bx - ax) * s) / n, y = ay + ((by - ay) * s) / n;
        roadRect(Math.round(x - wd / 2), Math.round(y - wd / 2), wd, wd, g);
      }
    }
  };
  const free = (x, y, w, h) => {
    if (x < 3 || y < 3 || x + w > W - 3 || y + h > H - 3) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const k = idx(i, j), g = ground[k];
      if (solid[k] || road[k] || bridge[k] || g === G.water || (g === G.sand && !sandOk) || g === G.dirt || g === G.mud || g === G.hay) return false;
    }
    return true;
  };
  // block: true = all solid, false = nothing, or a function (i, j) -> solid inside the footprint
  const place = (key, x, y, block = true, extra) => {
    const [w, h] = FOOT[key] || [1, 1];
    const o = { key, x, y, w, h, ...extra };
    if (SPRITE[key]) o.s = SPRITE[key];
    props.push(o);
    if (block) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (!ok(i, j) || (typeof block === 'function' && !block(i - x, j - y))) continue;
      const k = idx(i, j);
      if (solid[k] === 2) continue;
      solid[k] = 1;
      if (LOW_KEYS.has(key)) low[k] = 1;
      if (HOUSE_KEYS.has(key)) house[k] = 1;
    }
    return o;
  };
  const placeFree = (key, x, y, m = 0) => { const [w, h] = FOOT[key]; if (!free(x - m, y - m, w + 2 * m, h + 2 * m)) return null; return place(key, x, y); };
  // the nearest free spot for a footprint within r tiles of (x, y)
  const near = (w, h, x, y, r = 30, test = free) => {
    for (let d = 0; d <= r; d++) for (let j = -d; j <= d; j++) for (let i = -d; i <= d; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== d) continue;
      if (test(x + i, y + j, w, h)) return [x + i, y + j];
    }
    return null;
  };
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const house1 = (x, y, style, longOk = true) => {
    const tryKey = (key) => (placeFree(key, x, y) ? FOOT[key][0] : 0);
    let w = 0;
    if (rand() < 0.1) w = tryKey(pick(style.big));
    if (!w && longOk && rand() < 0.25) w = tryKey(pick(style.long));
    return w || tryKey(pick(style.sq));
  };
  // rows of houses facing the viewer; `within` limits them to a shape
  const fillHouses = (r, style, p = 0.9, within = () => true, jit = 0) => {
    for (let y = r.y; y + 3 <= r.y + r.h; y += 6) {
      for (let x = r.x + Math.floor(rand() * 2); x + 5 <= r.x + r.w; x += 6 + Math.floor(rand() * (jit + 1))) {
        const hy = y + Math.floor(rand() * (jit + 1));
        if (rand() > p || !within(x, hy) || !within(x + 5, hy + 3)) continue;
        const w = house1(x, hy, style, within(x + 9, hy + 3) && x + 9 <= r.x + r.w);
        if (w > 5) x += w - 5;
      }
    }
  };

  // the Fuhrhof: its building on open ground near the market (dirt and grass, no road), the yard in front
  const yardOk = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const kk = idx(i, j); if (!ok(i, j) || solid[kk] || road[kk] || bridge[kk] || ground[kk] === G.water) return false; } return true; };
  const fuhrhof = (key, x, y) => {
    const [w, h] = FOOT[key], a = near(w + 2, h + 3, x, y, 60, yardOk);
    if (!a) return;
    place(key, a[0] + 1, a[1] + 1);
    Object.assign(FUHRHOF, { x: a[0] + 1 + w / 2, y: a[1] + h + 2.2 });
    horseSpots.push({ x: a[0] + 1 + w + 1, y: a[1] + h + 2, owner: false });
  };
  const kit = { fuhrhof, rand, nz, nz2, N, ground, solid, bridge, road, zone, low, house, sea, props, decals, horseSpots, pickups, boards, routes,
    idx, ok, set, rect, mark, isWater, roadTile, roadRect, path, free, place, placeFree, near, pick, house1, fillHouses, sandOk: () => { sandOk = true; } };
  let districtFn = districtOf;
  if (land === 1) {
    districtFn = laySultanat(kit, { START, VILLAGES, HEHLERS, PAINTERS, CRIERS, STUD });
  } else if (land === 2) {
    districtFn = layShogunat(kit, { START, VILLAGES, HEHLERS, PAINTERS, CRIERS, STUD });
  } else {
    Object.assign(START, START_I); VILLAGES.length = 0; VILLAGES.push(...VILLAGES_I);
    CRIERS.length = 0; CRIERS.push({ x: ALT.cx + 6, y: ALT.cy + 4 }, { x: START.x - 9, y: START.y - 4 });
    // ---- meadows and the sketch's rivers, sand on the banks ----
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = idx(x, y);
      const wet = wetness(x, y) + 0.35 * (nz(x / 7, y / 7) - 0.5);
      if (wet > 0.5) { ground[k] = G.water; solid[k] = 2; } else if (nz2(x / 18, y / 18) > 0.64) ground[k] = G.lush;
    }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = idx(x, y);
      if (ground[k] === G.water) continue;
      if (isWater(x + 1, y) || isWater(x - 1, y) || isWater(x, y + 1) || isWater(x, y - 1)) ground[k] = G.sand;
    }
    // gardens and the towns' ground
    for (let y = ALT.y; y < ALT.y + ALT.h; y++) for (let x = ALT.x; x < ALT.x + ALT.w; x++) {
      const d = Math.hypot(x - ALT.cx, y - ALT.cy);
      if (d < ALT.r + 4 && ok(x, y) && !isWater(x, y)) { zone[idx(x, y)] = 1; if (d < ALT.r) ground[idx(x, y)] = G.cobble; }
    }
    for (let y = BURG.y; y < BURG.y + BURG.h; y++) for (let x = BURG.x; x < BURG.x + BURG.w; x++) {
      if (inEll(BURG, x, y, 1.02) && !isWater(x, y)) { zone[idx(x, y)] = 1; ground[idx(x, y)] = G.lush; }
    }
    rect(CASTLE.x, CASTLE.y, CASTLE.w, CASTLE.h, G.dark); mark(zone, CASTLE.x - 4, CASTLE.y - 4, CASTLE.w + 8, CASTLE.h + 8);
    mark(zone, MF.x - 4, MF.y - 4, MF.w + 8, MF.h + 8);
    for (let y = MUEHL.y; y < MUEHL.y + MUEHL.h; y++) for (let x = MUEHL.x; x < MUEHL.x + MUEHL.w; x++) {
      if (inEll(MUEHL, x, y) && ok(x, y)) zone[idx(x, y)] = 1;
    }
    mark(zone, HAFEN.x, HAFEN.y, HAFEN.w, HAFEN.h + 60);

    // ---- roads; bridges where they cross the river ----
    for (const pts of MAIN) { const tp = TP(pts); path(tp, 5, G.cobble); routes.push(tp); }
    for (const pts of COUNTRY) path(TP(pts), 3, G.dirt);
    // the Marktflecken grid (no streets through the paddock and the race track)
    for (let i = 0; i < SX.length; i++) roadRect(SX[i], SY[0], 5, (SX[i] === SX[5] ? SY[3] : SY[5]) - SY[0] + 5);
    for (const y of SY) roadRect(SX[0], y, (y === SY[4] ? SX[4] : SX[6]) - SX[0] + 5, 5);
    // riders and coaches use the grid's long streets too
    for (const y of [SY[1], SY[2], SY[3]]) routes.push([[SX[0] + 2, y + 2], [SX[6] + 2, y + 2]]);
    for (const x of [SX[1], SX[3]]) routes.push([[x + 2, SY[0] + 2], [x + 2, SY[5] + 2]]);
    for (let i = 0; i + 1 < SX.length; i++) for (let j = 0; j + 1 < SY.length; j++) {
      const x0 = SX[i] + 5, x1 = SX[i + 1], y0 = SY[j] + 5, y1 = SY[j + 1];
      if (x0 >= SX[4] && y0 >= SY[3]) continue;
      rect(x0, y0, x1 - x0, 2, G.cobble); rect(x0, y1 - 2, x1 - x0, 2, G.cobble);
      rect(x0, y0, 2, y1 - y0, G.cobble); rect(x1 - 2, y0, 2, y1 - y0, G.cobble);
    }

    // ---- Altstadt: ring wall with towers, gatehouse in the south, a gate tower pair in the east ----
    const A = ALT;
    const ring = (t) => [A.cx + Math.cos(t) * A.r, A.cy + Math.sin(t) * A.r];
    const eastY = T(495), southX = T(250);
    roadRect(A.cx, eastY - 2, A.r + 6, 5); // east gate to the centre
    roadRect(southX - 2, A.cy, 5, A.r + 8); // south gate to the centre
    path(TP([[250, 707], [250, 690]]), 5, G.cobble);
    for (let t = 0; t < Math.PI * 2; t += 0.5 / A.r) {
      const [x, y] = ring(t);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const tx = Math.round(x) + i, ty = Math.round(y) + j;
        if (!ok(tx, ty) || road[idx(tx, ty)] || isWater(tx, ty)) continue;
        solid[idx(tx, ty)] = 1; house[idx(tx, ty)] = 1;
      }
    }
    const wallAt = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (ok(i, j) && road[idx(i, j)]) return false; return true; };
    // front-facing pieces along the top and bottom, pieces seen along the wall on the sides
    for (let x = A.cx - A.r; x < A.cx + A.r; x += 4) {
      const dx = x + 2 - A.cx;
      if (Math.abs(dx) > A.r * 0.7) continue;
      const dy = Math.sqrt(A.r * A.r - dx * dx);
      for (const y of [A.cy - dy, A.cy + dy]) if (wallAt(x, Math.round(y) - 1, 4, 2)) place('wall_h', x, Math.round(y) - 1, false);
    }
    for (let y = A.cy - A.r; y < A.cy + A.r; y += 5) {
      const dy = y + 2.5 - A.cy;
      if (Math.abs(dy) > A.r * 0.72) continue;
      const dx = Math.sqrt(A.r * A.r - dy * dy);
      for (const x of [A.cx - dx, A.cx + dx]) if (wallAt(Math.round(x) - 1, y, 2, 5)) place('wall_v', Math.round(x) - 1, y, false);
    }
    for (let n = 0; n < 12; n++) {
      const t = (n / 12) * Math.PI * 2 + 0.26;
      const [x, y] = ring(t);
      const tx = Math.round(x) - 2, ty = Math.round(y) - 1;
      if (wallAt(tx - 1, ty - 1, 6, 5)) place('tower_round', tx, ty);
    }
    const sgY = Math.round(A.cy + Math.sqrt(A.r * A.r - (southX - A.cx) ** 2)) - 1;
    place('gatehouse', southX - 6, sgY - 1, (i) => i < 4 || i > 8);
    const egX = Math.round(A.cx + Math.sqrt(A.r * A.r - (eastY - A.cy) ** 2));
    place('tower_round', egX - 2, eastY - 6); place('tower_round', egX - 2, eastY + 4);
    // lanes: a ring and four spokes, the square in the middle with stalls and the well
    for (let t = 0; t < Math.PI * 2; t += 0.4 / 110) roadRect(Math.round(A.cx + Math.cos(t) * 110) - 1, Math.round(A.cy + Math.sin(t) * 110) - 1, 3, 3, G.dirt);
    for (const t of [0.8, 2.4, 3.9, 5.5]) for (let d = 26; d < A.r - 6; d += 0.5) roadRect(Math.round(A.cx + Math.cos(t) * d) - 1, Math.round(A.cy + Math.sin(t) * d) - 1, 3, 3, G.dirt);
    roadRect(A.cx - 15, A.cy - 10, 30, 20);
    place('well', A.cx - 1, A.cy - 1);
    const stalls4 = ['stall_red', 'stall_green', 'stall_blue', 'stall_yellow'];
    place('board', A.cx - 13, A.cy + 3); boards.push({ x: A.cx - 11.5, y: A.cy + 5.5, d: 0 });
    horseSpots.push({ x: A.cx - 8, y: A.cy + 4.5, owner: true }, { x: A.cx + 6, y: A.cy + 4.5, owner: true });
    // a lively square: stalls in two rows, carts and crates between them (13.11.: towns were too empty)
    const SQ = { x: A.cx - 15, y: A.cy - 10, w: 30, h: 20 };
    const onSq = (key, x, y, m = 1) => { const [w, h] = FOOT[key]; for (let j = y - m; j < y + h + m; j++) for (let i = x - m; i < x + w + m; i++) if (!ok(i, j) || solid[idx(i, j)]) return; place(key, x, y); };
    for (let i = 0; i < 5; i++) { onSq(stalls4[i % 4], A.cx - 14 + i * 6, A.cy - 9); onSq(stalls4[(i + 1) % 4], A.cx - 14 + i * 6, A.cy + 7); }
    for (const [k, dx, dy] of [['cart_hay', -7, -5], ['cart_empty', 8, 2], ['barrel', -4, 2], ['crate', 4, -5], ['sacks', 6, -5], ['barrel', 10, -2], ['trough', -11, 0], ['lantern', -14, -6], ['lantern', 13, -6], ['lantern', -14, 5], ['lantern', 13, 5], ['woodpile', 11, 1], ['crate', -11, -4], ['sacks', -9, -4]]) onSq(k, A.cx + dx, A.cy + dy);
    const altIn = (x, y) => Math.hypot(x - A.cx, y - A.cy) < A.r - 9 && !inside(SQ, x, y, 3);

    // ---- Burgberg: rocks round the hill, castle walls on top, villas with gardens ----
    const B = BURG;
    const mainX = T(806);
    for (let t = 0; t < Math.PI * 2; t += 0.02) {
      const x = Math.round(B.cx + Math.cos(t) * B.rx), y = Math.round(B.cy + Math.sin(t) * B.ry);
      if (inside(CASTLE, x, y, 10) || Math.abs(x - mainX) < 8 && y > B.cy) continue;
      for (let j = -1; j <= 1; j++) for (let i = -2; i <= 2; i++) if (ok(x + i, y + j) && !road[idx(x + i, y + j)] && !isWater(x + i, y + j)) { solid[idx(x + i, y + j)] = 1; ground[idx(x + i, y + j)] = G.dark; }
    }
    for (let t = 0; t < Math.PI * 2; t += 5.5 / B.rx) {
      const x = Math.round(B.cx + Math.cos(t) * B.rx), y = Math.round(B.cy + Math.sin(t) * B.ry);
      if (inside(CASTLE, x, y, 10) || Math.abs(x - mainX) < 10 && y > B.cy) continue;
      place(rand() < 0.7 ? 'rocks' : 'rock', x - 3, y - 1, false);
    }
    const C = CASTLE;
    for (let x = C.x; x + 4 <= C.x + C.w; x += 4) {
      place('wall_h', x, C.y, true);
      if (Math.abs(x + 2 - mainX) > 9) place('wall_h', x, C.y + C.h - 2, true);
    }
    for (let y = C.y + 2; y + 5 <= C.y + C.h - 2; y += 5) { place('wall_v', C.x, y); place('wall_v', C.x + C.w - 2, y); }
    for (const [x, y] of [[C.x - 1, C.y - 1], [C.x + C.w - 3, C.y - 1], [C.x - 1, C.y + C.h - 3], [C.x + C.w - 3, C.y + C.h - 3]]) place('tower_round', x, y);
    place('gatehouse', mainX - 6, C.y + C.h - 3, (i) => i < 4 || i > 8);
    place('castle', mainX - 12, C.y + 14);
    mark(road, mainX - 2, C.y + 22, 5, C.h - 22);
    rect(mainX - 2, C.y + 22, 5, C.h - 22, G.cobble);
    for (const [vx, vy] of [[635, 238], [725, 262], [1015, 252], [930, 262], [680, 200], [960, 205], [760, 300], [880, 300], [600, 280], [1050, 290]]) {
      const at = near(9, 6, T(vx) - 4, T(vy) - 3, 14);
      if (!at) continue;
      place('villa', at[0] + 1, at[1] + 1);
      for (let x = at[0] - 2; x < at[0] + 11; x += 2) placeFree('hedge', x, at[1] + 7);
      horseSpots.push({ x: at[0] + 10.5, y: at[1] + 4.5, owner: true });
    }
    fillHouses({ x: B.x, y: B.y, w: B.w, h: B.h }, { sq: ['cottage_slate', 'cottage_red', 'cottage_shingle'], long: ['long_slate'], big: ['villa', 'villa'] }, 0.42, (x, y) => inEll(B, x, y, 0.86) && !inside(CASTLE, x, y, 8), 3);
    // orchards and hedged gardens between the villas
    for (let n = 0; n < 2600; n++) {
      const x = B.cx - B.rx + Math.floor(rand() * B.rx * 2), y = B.cy - B.ry + Math.floor(rand() * B.ry * 2);
      if (!inEll(B, x, y, 0.88) || inside(CASTLE, x, y, 6)) continue;
      const key = rand() < 0.45 ? 'oak' : rand() < 0.5 ? 'hedge' : rand() < 0.6 ? 'bush' : 'flowers';
      const [w, h] = FOOT[key];
      if (free(x - 1, y - 1, w + 2, h + 2)) place(key, x, y, key !== 'flowers', key === 'flowers' ? { s: 'flowers_' + Math.floor(rand() * 3) } : undefined);
    }
    const fountain = near(2, 2, T(660), T(282), 10);
    if (fountain) place('statue', fountain[0], fountain[1]);
    const bb = near(3, 3, T(840), T(290), 12);
    if (bb) { place('board', bb[0], bb[1]); boards.push({ x: bb[0] + 1.5, y: bb[1] + 2.5, d: 1 }); }

    // ---- the Hehler's yards (stable you ride into) and the paint shops ----
    const yard = (sx, sy, list) => {
      const a = near(16, 20, T(sx), T(sy), 40);
      if (!a) return null;
      const r = { x: a[0] + 1, y: a[1] + 1, w: 14, h: 18 };
      rect(r.x, r.y, r.w, r.h, G.mud); mark(road, r.x, r.y, r.w, r.h); mark(zone, r.x - 6, r.y - 6, r.w + 12, r.h + 12);
      list.push(r);
      return r;
    };
    for (const [sx, sy] of [[175, 75], [1560, 110], [470, 760]]) {
      const hh = yard(sx, sy, HEHLERS);
      if (!hh) continue;
      place('haybales', hh.x + 9, hh.y + 1); place('barrel', hh.x + 2, hh.y + 15); place('crate', hh.x + 11, hh.y + 15);
      place('cart_hay', hh.x + 1, hh.y + 2);
      rect(hh.x + 4, hh.y + 9, 6, 3, G.hay);
      place('stable', hh.x + 4, hh.y + 9, false, { open: true });
      path([[hh.x + 7, hh.y + hh.h], [hh.x + 7, hh.y + hh.h + 6]], 3, G.dirt);
    }
    HEHLER = HEHLERS[0];
    fuhrhof('stable', START.x + 16, START.y - 12);
    // ---- the stud farm (Gestüt, 13.11.2026): a run-down yard outside the town to buy ----
    for (const k of Object.keys(STUD)) delete STUD[k];
    const sa = near(30, 25, T(330), T(300), 80);
    if (sa) {
      const sy = { x: sa[0] + 1, y: sa[1] + 1, w: 28, h: 23 };
      rect(sy.x, sy.y, sy.w, sy.h, G.dirt); mark(road, sy.x, sy.y, sy.w, sy.h); mark(zone, sy.x - 6, sy.y - 6, sy.w + 12, sy.h + 12);
      place('long_straw', sy.x + 1, sy.y + 1); place('stable', sy.x + 11, sy.y + 1); place('barn', sy.x + 20, sy.y);
      const P = { x: sy.x + 2, y: sy.y + 8, w: 24, h: 12 };
      rect(P.x, P.y, P.w, P.h, G.lush);
      // fences round the paddock with a gate in the middle of the top and the bottom side
      for (let x = P.x; x + 3 <= P.x + P.w; x += 3) {
        if (Math.abs(x + 1.5 - (P.x + P.w / 2)) > 3) { place('fence_h', x, P.y - 1); place('fence_h', x, P.y + P.h); }
      }
      for (let y = P.y; y + 2 <= P.y + P.h; y += 2) { place('fence_v', P.x - 1, y); place('fence_v', P.x + P.w, y); }
      place('trough', P.x + 2, P.y + 2); place('haybales', P.x + P.w - 5, P.y + 1);
      place('cart_empty', sy.x + 1, sy.y + 5); place('woodpile', sy.x + sy.w - 2, sy.y + 5);
      Object.assign(STUD, sy, { paddock: P, gate: { x: P.x + P.w / 2, y: P.y - 2.5 } });
    }
    for (const [sx, sy] of [[300, 470], [1500, 640], [530, 680]]) {
      const a = near(10, 10, T(sx), T(sy), 40);
      if (!a) continue;
      const pt = { x: a[0] + 1, y: a[1] + 1, w: 8, h: 8 };
      rect(pt.x, pt.y, pt.w, pt.h, G.dark); mark(road, pt.x, pt.y, pt.w, pt.h);
      place('dye', pt.x + 1, pt.y - 1); place('barrel', pt.x + 7, pt.y + 1);
      PAINTERS.push(pt);
    }
    // ---- Marktflecken: market square, paddock, race track, houses in the blocks ----
    const M = MARKET;
    rect(M.x, M.y, M.w, M.h, G.cobble); mark(road, M.x, M.y, M.w, M.h);
    const stalls = ['stall_red', 'stall_blue', 'stall_green', 'stall_yellow'];
    for (let i = 0; i < 8; i++) { place(stalls[i % 4], M.x + 8 + i * 10, M.y + 8); place(stalls[(i + 2) % 4], M.x + 8 + i * 10, M.y + 44); }
    place('well', M.x + M.w / 2 - 1, M.y + 24);
    place('trough', M.x + 20, M.y + 30); place('trough', M.x + M.w - 22, M.y + 30);
    place('barrel', M.x + 30, M.y + 22); place('crate', M.x + 60, M.y + 22); place('sacks', M.x + 61, M.y + 23);
    place('board', M.x + M.w / 2 - 9, M.y + 30); boards.push({ x: M.x + M.w / 2 - 7.5, y: M.y + 32.5, d: 2 });
    place('lantern', M.x + 4, M.y + 4); place('lantern', M.x + M.w - 5, M.y + 4);
    horseSpots.push({ x: M.x + 12, y: M.y + 34.5, owner: true }, { x: M.x + M.w - 12, y: M.y + 34.5, owner: true });
    const P = PADDOCK;
    rect(P.x, P.y, P.w, P.h, G.dirt); mark(road, P.x, P.y, P.w, P.h);
    for (let x = P.x; x + 3 <= P.x + P.w; x += 3) { place('fence_h', x, P.y - 1); if (Math.abs(x - (P.x + P.w / 2)) > 4) place('fence_h', x, P.y + P.h); }
    for (let y = P.y; y + 2 <= P.y + P.h; y += 2) { place('fence_v', P.x - 1, y); place('fence_v', P.x + P.w, y); }
    roadRect(P.x + P.w / 2 - 2, P.y + P.h, 5, SY[3] - P.y - P.h, G.dirt);
    for (let i = 0; i < 9; i++) horseSpots.push({ x: P.x + 8 + (i % 3) * 20, y: P.y + 8 + Math.floor(i / 3) * 12, owner: true });
    place('stable', P.x + 2, P.y - 6, false); place('barn', P.x + 14, P.y - 7); place('haybales', P.x + 24, P.y - 4);
    // race track: an oval of dirt with a grass middle, the grandstand behind it
    const R = RENN;
    for (let y = R.cy - R.ry - 8; y <= R.cy + R.ry + 8; y++) for (let x = R.cx - R.rx - 8; x <= R.cx + R.rx + 8; x++) {
      const e = ((x - R.cx) / R.rx) ** 2 + ((y - R.cy) / R.ry) ** 2, ei = ((x - R.cx) / (R.rx - 12)) ** 2 + ((y - R.cy) / (R.ry - 12)) ** 2;
      if (e < 1 && ei >= 1) { set(x, y, G.dirt); road[idx(x, y)] = 1; } else if (ei < 1) set(x, y, G.lush);
    }
    place('grandstand', R.cx - 5, R.cy - R.ry - 4); place('grandstand', R.cx - 24, R.cy - R.ry - 4);
    place('finish', R.cx + 3, R.cy + R.ry - 13, false); place('finish', R.cx + 3, R.cy + R.ry, false);
    const rb = near(3, 3, R.cx + 26, R.cy - R.ry - 6, 12);
    if (rb) { place('board', rb[0], rb[1]); boards.push({ x: rb[0] + 1.5, y: rb[1] + 2.5, d: 3 }); }
    for (let x = R.cx - 60; x < R.cx + 60; x += 3) if (Math.abs(x - R.cx) > 22) placeFree('fence_h', x, R.cy - R.ry - 2);
    for (let i = 0; i + 1 < SX.length; i++) for (let j = 0; j + 1 < SY.length; j++) {
      const x0 = SX[i] + 7, x1 = SX[i + 1] - 2, y0 = SY[j] + 7, y1 = SY[j + 1] - 2;
      if (inside({ x: M.x - 6, y: M.y - 6, w: M.w + 12, h: M.h + 12 }, (x0 + x1) / 2, (y0 + y1) / 2)) {
        fillHouses({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, STYLES.town, 0.9, (x, y) => !inside(M, x, y, 3));
        continue;
      }
      if (x0 >= SX[5] && y0 < SY[3]) continue; // paddock block
      if (x0 >= SX[4] && y0 >= SY[3]) continue; // race track
      fillHouses({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, STYLES.town, 0.85, (x, y) => Math.min(x - x0, x1 - x, y - y0, y1 - y) < 16 || rand() < 0.3);
      if (rand() < 0.4) horseSpots.push({ x: SX[i] + 6.5, y: SY[j] + 12 + Math.floor(rand() * 20), owner: rand() < 0.5 });
    }

    // the Altstadt's houses, packed tight between its lanes
    fillHouses({ x: ALT.x, y: ALT.y, w: ALT.w, h: ALT.h }, STYLES.town, 0.92, (x, y) => altIn(x, y), 2);
    for (let n = 0; n < 8; n++) { const s = near(2, 2, ALT.cx - 150 + Math.floor(rand() * 300), ALT.cy - 150 + Math.floor(rand() * 300), 10); if (s && altIn(s[0], s[1])) horseSpots.push({ x: s[0] + 1, y: s[1] + 1, owner: rand() < 0.7 }); }

    // ---- Flusslände: warehouses on the quay, piers, boats and cranes ----
    const qy = T(792);
    const stallsQ = ['stall_red', 'stall_blue', 'stall_green', 'stall_yellow'];
    for (let x = HAFEN.x + 4; x < HAFEN.x + HAFEN.w - 10; x += 11) {
      const key = rand() < 0.4 ? 'warehouse' : pick(['long_red', 'long_slate', 'cottage_red', 'cottage_slate']);
      const [w, h] = FOOT[key];
      if (free(x, qy - h - 4, w, h)) place(key, x, qy - h - 4);
    }
    for (let x = HAFEN.x + 2; x < HAFEN.x + HAFEN.w; x++) {
      // the quay runs down to the water
      for (let y = qy + 3; y < qy + 40 && !isWater(x, y); y++) { set(x, y, G.dark); road[idx(x, y)] = 1; }
    }
    let pierN = 0;
    for (let x = HAFEN.x + 30; x < HAFEN.x + HAFEN.w - 20; x += 46) {
      let y = qy + 3;
      while (y < qy + 60 && !isWater(x + 2, y)) y++;
      if (!isWater(x + 2, y)) continue;
      let n = 0;
      for (; n < 6 && isWater(x + 2, y + n * 2 + 3); n++) {
        place('pier', x, y + n * 2, false);
        for (let j = y + n * 2; j < y + n * 2 + 2; j++) for (let i = x; i < x + 4; i++) if (ok(i, j)) { solid[idx(i, j)] = 0; bridge[idx(i, j)] = 1; }
      }
      if (n >= 3) place(pierN++ % 2 ? 'ship' : 'rowboat', x + 5, y + 3, false);
      const c = near(4, 2, x - 6, qy + 6, 6, (a, b, w, h) => { for (let j = b; j < b + h; j++) for (let i = a; i < a + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j)) return false; return true; });
      if (c && rand() < 0.6) place('crane', c[0], c[1]);
    }
    // cargo stacked in yards across the quay, lanes left free between them
    const quayFree = (a, b, w, h) => { for (let j = b - 1; j <= b + h; j++) for (let i = a - 1; i <= a + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j) || bridge[idx(i, j)] || ground[idx(i, j)] !== G.dark) return false; return true; };
    // rows of warehouses and quay houses where the quay runs deep, lanes between them
    for (const ry of [qy + 11, qy + 25]) for (let x = HAFEN.x + 8; x < HAFEN.x + HAFEN.w - 12; x += 13 + Math.floor(rand() * 4)) {
      if (rand() < 0.25) continue;
      const key = rand() < 0.55 ? 'warehouse' : pick(['long_red', 'long_slate', 'long_straw', 'cottage_red', 'cottage_slate', 'cottage_straw']);
      const [w, h] = FOOT[key];
      if (quayFree(x - 1, ry - 1, w + 2, h + 8)) place(key, x, ry);
    }
    for (let y = qy + 7; y < qy + 40; y += 7) for (let x = HAFEN.x + 6; x < HAFEN.x + HAFEN.w - 8; x += 8) {
      if (rand() < 0.15) continue;
      const kind = rand();
      if (kind < 0.12) { if (quayFree(x, y, 4, 2)) place(pick(['cart_hay', 'cart_empty']), x, y); continue; }
      if (kind < 0.22) { const st = pick(stallsQ); if (quayFree(x, y, 4, 2)) place(st, x, y); continue; }
      if (kind < 0.3) { if (quayFree(x, y, 3, 2)) place(rand() < 0.5 ? 'logs' : 'planks', x, y); continue; }
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
        if (rand() < 0.25) continue;
        const k = pick(['barrel', 'barrel', 'crate', 'crate', 'sacks']);
        if (quayFree(x + i, y + j, 1, 1) || (i && j && !solid[idx(x + i, y + j)] && ground[idx(x + i, y + j)] === G.dark)) place(k, x + i, y + j);
      }
    }
    for (let n = 0; n < 30; n++) {
      const x = HAFEN.x + 4 + Math.floor(rand() * (HAFEN.w - 8)), y = qy + 4 + Math.floor(rand() * 34);
      if (quayFree(x, y, 1, 1)) place('lantern', x, y);
    }
    const hb = near(3, 1, T(806) + 8, qy - 1, 10, (a, b) => !solid[idx(a, b)] && !solid[idx(a + 2, b)] && !isWater(a, b));
    if (hb) { place('board', hb[0], hb[1]); boards.push({ x: hb[0] + 1.5, y: hb[1] + 2.5, d: 5 }); }

    // ---- Mühlenviertel: windmills, water mills by the races, the sawmill, the dye works ----
    for (const [mx, my] of [[1335, 360], [1430, 345], [1530, 380]]) { const a = near(7, 5, T(mx) - 3, T(my) - 2, 16); if (a) place('windmill', a[0] + 1, a[1] + 1); }
    for (const [mx, my] of [[1255, 465], [1215, 545], [1300, 555], [1255, 640], [1340, 480]]) {
      // a water mill wants the race right next to its wheel
      const wet = (a, b, w, h) => free(a, b, w, h) && [0, 1, 2, 3].some((j) => isWater(a + w + 1, b + j) || isWater(a + w + 2, b + j));
      const a = near(7, 4, T(mx) - 3, T(my) - 2, 22, wet);
      if (a) place('watermill', a[0], a[1]);
    }
    const saw = near(10, 6, T(1480) - 4, T(470) - 3, 20);
    if (saw) {
      place('sawmill', saw[0] + 1, saw[1] + 1);
      for (let n = 0; n < 14; n++) placeFree(rand() < 0.5 ? 'logs' : 'planks', saw[0] - 8 + Math.floor(rand() * 26), saw[1] + 7 + Math.floor(rand() * 10));
    }
    const mb = near(3, 3, T(1300) + 6, T(495) + 4, 10);
    if (mb) { place('board', mb[0], mb[1]); boards.push({ x: mb[0] + 1.5, y: mb[1] + 2.5, d: 4 }); }
    fillHouses({ x: MUEHL.cx - MUEHL.rx, y: MUEHL.cy - MUEHL.ry, w: MUEHL.rx * 2, h: MUEHL.ry * 2 }, STYLES.country, 0.16, (x, y) => inEll(MUEHL, x, y, 0.95), 3);
    for (let n = 0; n < 900; n++) {
      const x = MUEHL.cx - MUEHL.rx + Math.floor(rand() * MUEHL.rx * 2), y = MUEHL.cy - MUEHL.ry + Math.floor(rand() * MUEHL.ry * 2);
      if (!inEll(MUEHL, x, y, 0.92)) continue;
      const key = pick(['logs', 'planks', 'woodpile', 'barrel', 'crate', 'sacks', 'cart_empty', 'haybales', 'oak', 'bush']);
      const [w, h] = FOOT[key];
      if (free(x - 1, y - 1, w + 2, h + 2)) place(key, x, y);
    }
    for (let n = 0; n < 6; n++) { const s = near(2, 2, MUEHL.cx - 120 + Math.floor(rand() * 240), MUEHL.cy - 80 + Math.floor(rand() * 160), 12); if (s) horseSpots.push({ x: s[0] + 1, y: s[1] + 1, owner: true }); }

    // ---- Matschauen: farmsteads, fields, paddocks; huts in the Wilderwald ----
    const farm = (x, y) => {
      const a = near(14, 10, x, y, 20);
      if (!a) return;
      place(pick(STYLES.country.sq), a[0], a[1] + 1); place('barn', a[0] + 7, a[1]);
      for (let fx = a[0]; fx < a[0] + 14; fx += 3) placeFree('fence_h', fx, a[1] + 8);
      placeFree('haybales', a[0] + 1, a[1] + 5); placeFree('cart_hay', a[0] + 10, a[1] + 5);
      horseSpots.push({ x: a[0] + 6.5, y: a[1] + 6, owner: true });
    };
    for (const [fx, fy] of [[60, 60], [175, 105], [380, 40], [440, 90], [360, 190], [100, 210], [520, 150], [250, 230]]) farm(T(fx), T(fy));
    for (const [fx, fy] of [[60, 20], [230, 30], [140, 165], [250, 130], [120, 120], [320, 100], [420, 230]]) {
      const x = T(fx), y = T(fy), w = 24 + Math.floor(rand() * 16), h = 16 + Math.floor(rand() * 10);
      if (!free(x - 1, y - 1, w + 2, h + 2)) continue;
      rect(x, y, w, h, G.hay); mark(zone, x - 2, y - 2, w + 4, h + 4);
      for (let j = y + 1; j < y + h - 1; j += 4) for (let i = x + 1; i < x + w - 1; i += 4) if (rand() < 0.7) place('hay', i, j);
    }
    mark(zone, MATSCH.x, MATSCH.y, MATSCH.w, MATSCH.h);
    const mtb = near(3, 3, T(300) + 5, T(165) + 4, 10);
    if (mtb) { place('board', mtb[0], mtb[1]); boards.push({ x: mtb[0] + 1.5, y: mtb[1] + 2.5, d: 6 }); }
    for (const [hx, hy] of [[1210, 115], [1330, 160], [1460, 60], [1580, 180], [1250, 230]]) {
      const a = near(9, 6, T(hx), T(hy), 16);
      if (a) { place('cottage_shingle', a[0] + 2, a[1] + 1); placeFree('woodpile', a[0] + 8, a[1] + 3); mark(zone, a[0] - 6, a[1] - 6, 21, 18); }
    }

    // every yard gets a lane out to the nearest road
    for (const r of [...HEHLERS, ...PAINTERS]) {
      const sx = Math.round(r.x + r.w / 2), sy = r.y + r.h + 1;
      let best = null;
      for (let d = 2; d < 60 && !best; d++) for (let j = -d; j <= d && !best; j++) for (let i = -d; i <= d; i++) {
        const x = sx + i, y = sy + j;
        if (ok(x, y) && road[idx(x, y)] && !inside(r, x, y, 1)) { best = [x, y]; break; }
      }
      if (best) path([[sx, sy], [sx, best[1]], best], 3, G.dirt);
    }

    // ---- gate towers at the bridgeheads ----
    const seen = new Uint8Array(N);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const k0 = idx(x, y);
      if (!bridge[k0] || seen[k0]) continue;
      let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
      const st = [k0]; seen[k0] = 1;
      while (st.length) {
        const k = st.pop(), cx = k % W, cy = (k - cx) / W; n++;
        x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
        for (const kk of [k + 1, k - 1, k + W, k - W]) if (bridge[kk] && !seen[kk]) { seen[kk] = 1; st.push(kk); }
      }
      if (n < 60 || x1 - x0 > 60 || y1 - y0 > 60) continue;
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (bh > bw) { const gx = Math.round((x0 + x1) / 2) - 3; place('bridge_gate', gx, y0 - 3, (i) => i < 2 || i > 4); }
      else { place('tower_round', x0 - 4, y0 - 4); place('tower_round', x1 + 1, y0 - 4); }
    }

    // the Wilderwald's board in a clearing by the country road, cleared before the forest grows
    const wb = near(3, 3, T(1450), T(250) - 6, 14);
    if (wb) { place('board', wb[0], wb[1]); boards.push({ x: wb[0] + 1.5, y: wb[1] + 2.5, d: 7 }); mark(zone, wb[0] - 8, wb[1] - 8, 19, 19); }

    // ---- forests by noise (thick in the Wilderwald and beyond the river), single trees elsewhere ----
    for (let y = 4; y < H - 4; y += 3) for (let x = 4; x < W - 4; x += 3) {
      const k = idx(x, y);
      if (zone[k] || road[k]) continue;
      const wild = inside(WILD, x, y) || y > T(860) || x < T(25) || x > W - T(25);
      const dense = wild || nz2(x / 60 + 40, y / 60 + 40) > 0.56, p = wild ? 0.85 : dense ? 0.75 : 0.09;
      if (rand() > p) continue;
      const jx = x + Math.floor(rand() * 2), jy = y + Math.floor(rand() * 2);
      const t = rand();
      const key = dense ? (t < (wild ? 0.7 : 0.45) ? 'pine' : t < 0.88 ? 'oak' : 'bush') : (t < 0.3 ? 'oak' : t < 0.45 ? 'pine' : t < 0.75 ? 'bush' : 'flowers');
      const [w, h] = FOOT[key];
      if (free(jx - 1, jy - 1, w + 2, h + 2)) place(key, jx, jy, !FLAT_KEYS.has(key), key === 'flowers' ? { s: 'flowers_' + Math.floor(rand() * 3) } : undefined);
    }
    for (let n = 0; n < 5000; n++) {
      const x = 4 + Math.floor(rand() * (W - 8)), y = 4 + Math.floor(rand() * (H - 8));
      if (!zone[idx(x, y)]) continue;
      const key = rand() < 0.35 ? 'bush' : rand() < 0.4 ? 'oak' : 'flowers';
      const [w, h] = FOOT[key];
      if (free(x - 1, y - 1, w + 2, h + 2) && !horseSpots.some((s) => Math.abs(s.x - x) < 3 && Math.abs(s.y - y) < 3)) place(key, x, y, !FLAT_KEYS.has(key), key === 'flowers' ? { s: 'flowers_' + Math.floor(rand() * 3) } : undefined);
    }
    // reeds on the banks, tufts in the meadows
    for (let n = 0; n < 30000; n++) {
      const x = 4 + Math.floor(rand() * (W - 8)), y = 4 + Math.floor(rand() * (H - 8)), k = idx(x, y);
      if (solid[k] || road[k]) continue;
      if (ground[k] === G.sand) place('reed', x, y, false, { s: 'reed_' + Math.floor(rand() * 2) });
      else if ((ground[k] === G.grass || ground[k] === G.lush) && rand() < 0.3) place('tuft', x, y, false, { s: rand() < 0.2 ? 'tuft_big' : 'tuft_' + Math.floor(rand() * 2) });
    }

    // ---- horses grazing on meadows out in the country ----
    for (let n = 0, t = 0; n < 70 && t < 8000; t++) {
      const x = 20 + Math.floor(rand() * (W - 40)), y = 20 + Math.floor(rand() * (H - 40)), k = idx(x, y);
      if (zone[k] || ground[k] !== G.lush || !free(x - 1, y - 1, 3, 3)) continue;
      horseSpots.push({ x: x + 0.5, y: y + 0.5, owner: false }); n++;
    }

  }

  // ---- decals: puddles on cobbles, tracks and dung on dirt ----
  for (let n = 0; n < 100000; n++) {
    const x = 2 + Math.floor(rand() * (W - 4)), y = 2 + Math.floor(rand() * (H - 4));
    const k = idx(x, y), g = ground[k];
    if (solid[k] || bridge[k]) continue;
    if ((g === G.cobble || g === G.dark) && rand() < 0.12) { if (land !== 1) decals.push({ key: rand() < 0.7 ? 'puddle_small' : 'puddle', x, y }); } // no puddles in the desert
    else if (g === G.dirt || g === G.mud) decals.push({ key: rand() < 0.5 ? 'track' : 'dung', x, y });
  }

  // map border: solid so nobody walks off the edge
  for (let x = 0; x < W; x++) { solid[x] = 2; solid[(H - 1) * W + x] = 2; }
  for (let y = 0; y < H; y++) { solid[y * W] = 2; solid[y * W + W - 1] = 2; }

  HEHLER = HEHLERS[0];
  const world = { W, H, land, ground, solid, bridge, road, low, roof, stair, sea, zone, house, props, decals, horseSpots, pickups, boards, routes };
  world.districts = districtGrid(districtFn);
  // only what can be reached from the market counts (the far bank of the river is wild wood)
  const reach = flowField(world, START.x, START.y, 65534);
  const can = (x, y) => reach[Math.floor(y) * W + Math.floor(x)] !== 65535;
  world.horseSpots = horseSpots.filter((s) => can(s.x, s.y));
  world.boards = boards.filter((b) => can(b.x, b.y));

  // ---- pickups: most in town, some out in the country ----
  const groundSpot = (town) => {
    for (let t = 0; t < 300; t++) {
      const x = 3 + Math.floor(rand() * (W - 6)), y = 3 + Math.floor(rand() * (H - 6)), k = idx(x, y);
      if (town && !zone[k]) continue;
      if (!solid[k] && ground[k] !== G.water && can(x + 0.5, y + 0.5)) return { x: x + 0.5, y: y + 0.5, level: 0 };
    }
    return null;
  };
  pickups.push({ x: START.x - 6, y: START.y + 1, level: 0, kind: 'sling' }, { x: START.x + 4, y: START.y + 1, level: 0, kind: 'bread' });
  const near3 = (s) => pickups.some((q) => Math.abs(q.x - s.x) < 3 && Math.abs(q.y - s.y) < 3);
  for (let n = 0; n < 700; n++) {
    const s = groundSpot(rand() < 0.7);
    if (s && !near3(s)) pickups.push({ ...s, kind: PICKUPS[Math.floor(rand() * PICKUPS.length)] });
  }
  // 20 golden horseshoes in odd places: forests, fields, river banks, behind the houses
  const golds = [];
  for (let t = 0; golds.length < 20 && t < 60000; t++) {
    const x = 20 + Math.floor(rand() * (W - 40)), y = 20 + Math.floor(rand() * (H - 40)), k = idx(x, y);
    const hidden = ground[k] === G.sand || ground[k] === G.hay || house[idx(x, Math.min(H - 1, y + 2))] || (!zone[k] && nz2(x / 60 + 40, y / 60 + 40) > 0.62);
    if (!hidden || solid[k] || ground[k] === G.water || !can(x + 0.5, y + 0.5)) continue;
    if (golds.some((q) => Math.abs(q.x - x) < 130 && Math.abs(q.y - y) < 130)) continue;
    golds.push({ x: x + 0.5, y: y + 0.5, level: 0, kind: 'gold', once: true });
  }
  pickups.push(...golds);

  world.propCells = buckets(props, (o) => [o.x + o.w / 2, o.y + o.h / 2]);
  world.decalCells = buckets(decals, (o) => [o.x, o.y]);
  return world;
}

// ---------- districts (Reviere): which of the eight quarters a tile belongs to ----------
// Index = VILLAGES order: 0 Altstadt, 1 Burgberg, 2 Marktflecken, 3 Rennbahn, 4 Mühlenviertel,
// 5 Flusslände, 6 Matschauen, 7 Wilderwald. Drawn shapes first, the rest goes to the nearest centre.
export const DCELL = 8; // tiles per cell of the district grid
export function districtOf(x, y) {
  if ((x - ALT.cx) ** 2 + (y - ALT.cy) ** 2 < (ALT.r + 8) ** 2) return 0;
  if (inEll(BURG, x, y, 1.05) || inside(CASTLE, x, y, 6)) return 1;
  if (inEll(RENN, x, y, 1.35)) return 3;
  if (inside(MF, x, y, 6)) return 2;
  if (inEll(MUEHL, x, y, 1.05)) return 4;
  if (inside(HAFEN, x, y, 10) || (x > HAFEN.x && x < HAFEN.x + HAFEN.w && y > HAFEN.y)) return 5;
  if (inside(MATSCH, x, y)) return 6;
  if (inside(WILD, x, y)) return 7;
  let best = 0, bd = Infinity;
  VILLAGES.forEach((v, i) => { const d = (v.x - x) ** 2 + (v.y - y) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}
function districtGrid(of = districtOf) {
  const gw = Math.ceil(W / DCELL), gh = Math.ceil(H / DCELL), out = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) out[j * gw + i] = of((i + 0.5) * DCELL, (j + 0.5) * DCELL);
  return { gw, gh, cells: out };
}
/** District index (0..7) of a point, from the grid. */
export function districtAt(world, x, y) {
  const D = world.districts, i = Math.max(0, Math.min(D.gw - 1, Math.floor(x / DCELL))), j = Math.max(0, Math.min(D.gh - 1, Math.floor(y / DCELL)));
  return D.cells[j * D.gw + i];
}

/** Spatial index: one list per CELL x CELL tiles, so drawing only looks at what is near. */
export function buckets(list, at) {
  const cw = Math.ceil(W / CELL), cells = Array.from({ length: cw * Math.ceil(H / CELL) }, () => []);
  for (const o of list) {
    const [x, y] = at(o);
    cells[Math.max(0, Math.min(cells.length - 1, Math.floor(y / CELL) * cw + Math.floor(x / CELL)))].push(o);
  }
  return cells;
}
/** Calls fn for every entry of the cells that overlap the tile rectangle. */
export function eachNear(cells, x0, y0, x1, y1, fn) {
  const cw = Math.ceil(W / CELL), chh = Math.ceil(H / CELL);
  const c0 = Math.max(0, Math.floor(x0 / CELL)), c1 = Math.min(cw - 1, Math.floor(x1 / CELL));
  const r0 = Math.max(0, Math.floor(y0 / CELL)), r1 = Math.min(chh - 1, Math.floor(y1 / CELL));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) for (const o of cells[r * cw + c]) fn(o);
}

export function isSolid(world, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.W || ty >= world.H) return true;
  return world.solid[ty * world.W + tx] !== 0;
}

let queue = null;
/** Breadth-first distance field from (x, y) over walkable tiles, capped at `max` steps. */
export function flowField(world, x, y, max = 60, out) {
  const n = world.W * world.H;
  const dist = out && out.length === n ? out : new Uint16Array(n);
  dist.fill(65535);
  if (!queue || queue.length !== n) queue = new Int32Array(n);
  const q = queue;
  let h = 0, t = 0;
  const s = Math.floor(y) * world.W + Math.floor(x);
  if (s < 0 || s >= n) return dist;
  dist[s] = 0; q[t++] = s;
  while (h < t) {
    const c = q[h++], d = dist[c];
    if (d >= max) continue;
    const cx = c % world.W, cy = (c - cx) / world.W;
    for (let i = 0; i < 4; i++) {
      const nx = cx + (i === 0 ? 1 : i === 1 ? -1 : 0), ny = cy + (i === 2 ? 1 : i === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= world.W || ny >= world.H) continue;
      const k = ny * world.W + nx;
      if (world.solid[k] || dist[k] !== 65535) continue;
      dist[k] = d + 1; q[t++] = k;
    }
  }
  return dist;
}
