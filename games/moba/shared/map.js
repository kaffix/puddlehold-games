// World layout in tile units. Burg Mumpitz (team 0) sits in the south-west corner, Burg Morast
// (team 1) in the north-east; the map is point-symmetric through its centre, so every feature
// of one side has a twin at (160 - x, 160 - y). Isometric screen: Mumpitz left, Morast right.

export const WORLD = { w: 160, h: 160 };
export const SIZE = 160;
export const TEAMS = 2;
export const NEUTRAL = 2;

export const mirror = (p) => ({ ...p, x: SIZE - p.x, y: SIZE - p.y });

// One walkable field; the river and the woods are scenery, nothing blocks movement.
export const ZONES = {
  main: { kind: 'rect', x0: 2, y0: 2, x1: 158, y1: 158 },
};

// Burg, fountain (spawn, healing, shop) of each team.
export const BASES = [
  { x: 14, y: 146, r: 5 },
  { x: 146, y: 14, r: 5 },
];
export const FOUNTAIN_RADIUS = 10;
export const SHOP_RADIUS = 12;
// Shop building of each team, beside the Burg.
export const SHOPS = [{ x: 9, y: 134 }, mirror({ x: 9, y: 134 })];
// Black markets in the jungle sell the most expensive gear.
export const MARKETS = [{ x: 50, y: 86 }, mirror({ x: 50, y: 86 })];
export const MARKET_RADIUS = 5;

// Lane paths from Mumpitz to Morast; Morast creeps walk them backwards.
export const LANE_KEYS = ['top', 'mid', 'bot'];
export const LANE_PATHS = [
  [{ x: 17, y: 134 }, { x: 17, y: 100 }, { x: 17, y: 66 }, { x: 18, y: 30 }, { x: 30, y: 18 }, { x: 66, y: 17 }, { x: 100, y: 17 }, { x: 134, y: 17 }],
  [{ x: 26, y: 134 }, { x: 46, y: 114 }, { x: 63, y: 97 }, { x: 80, y: 80 }, { x: 97, y: 63 }, { x: 114, y: 46 }, { x: 134, y: 26 }],
  [{ x: 26, y: 143 }, { x: 60, y: 143 }, { x: 94, y: 143 }, { x: 130, y: 142 }, { x: 142, y: 130 }, { x: 143, y: 94 }, { x: 143, y: 60 }, { x: 143, y: 26 }],
];
export function lanePath(team, lane) {
  const p = LANE_PATHS[lane];
  return team === 0 ? p : p.slice().reverse();
}

// Towers stand beside the lane so the creep stream flows past them. tier 1 = outer, 2 = inner,
// 3 = the two guards in front of the Burg. Listed for Mumpitz, mirrored for Morast.
const TOWERS0 = [
  { lane: 0, tier: 1, x: 20.5, y: 70 },
  { lane: 0, tier: 2, x: 20.5, y: 104 },
  { lane: 1, tier: 1, x: 64, y: 100 },
  { lane: 1, tier: 2, x: 49, y: 115 },
  { lane: 2, tier: 1, x: 90, y: 139.5 },
  { lane: 2, tier: 2, x: 58, y: 139.5 },
  { lane: -1, tier: 3, x: 27, y: 129 },
  { lane: -1, tier: 3, x: 31, y: 137 },
];
const BARRACKS0 = [
  { lane: 0, x: 23, y: 122 },
  { lane: 1, x: 39, y: 128 },
  { lane: 2, x: 42, y: 138 },
];
// The point mirror swaps the outer lanes: Mumpitz' top lane runs past Morast's bottom-side
// buildings, so a mirrored building takes the opposite lane index.
const mirrorLane = (p) => ({ ...mirror(p), lane: p.lane >= 0 ? 2 - p.lane : p.lane });
export const TOWERS = [TOWERS0.map((t) => ({ ...t })), TOWERS0.map(mirrorLane)];
export const BARRACKS = [BARRACKS0.map((b) => ({ ...b })), BARRACKS0.map(mirrorLane)];

// The river (the Great Puddle) runs along the diagonal from the north-west to the south-east
// corner, crossing the mid lane at the centre. It slows nobody; it is where the objectives are.
export function riverCenter(x) {
  return x + 3 * Math.sin(x * 0.07);
}
export const RIVER_HALF = 3.4;
export function riverDist(x, y) {
  // Distance across the river, measured perpendicular to the diagonal.
  return Math.abs(y - riverCenter(x)) / Math.SQRT2;
}

// Jungle areas (woods with camps). Two per team, each between two lanes on its own side of
// the river.
const JUNGLE0 = [
  [[27, 46], [55, 72], [64, 84], [38, 110], [27, 110]],
  [[60, 116], [86, 106], [116, 132], [60, 134]],
];
export const JUNGLES = [...JUNGLE0, ...JUNGLE0.map((poly) => poly.map(([x, y]) => [SIZE - x, SIZE - y]))];

export function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export const inJungle = (x, y) => JUNGLES.some((p) => inPoly(p, x, y));

// Neutral camps: mix lists the creeps, kind the scenery around the fire, bless the buff for
// clearing it (see CAMP_BLESS). Listed for the Mumpitz side, mirrored for Morast.
const CAMPS0 = [
  { key: 'wolves', kind: 'stonecircle', x: 35, y: 66, r: 4, mix: ['wolf', 'wolf', 'wolf'], bless: 'pack', small: true },
  { key: 'knights', kind: 'campfire', x: 42, y: 100, r: 4, mix: ['raubritter', 'wolf', 'wolf'], bless: 'cave' },
  { key: 'geese', kind: 'campfire', x: 74, y: 127, r: 4, mix: ['goose', 'goose', 'rat', 'rat'], bless: 'hunt', small: true },
  { key: 'pigs', kind: 'stonecircle', x: 97, y: 125, r: 4, mix: ['pig', 'rat', 'rat'], bless: 'hunt' },
];
export const CAMPS = [
  ...CAMPS0.map((c) => ({ ...c, key: `${c.key}0` })),
  ...CAMPS0.map((c) => ({ ...mirror(c), key: `${c.key}1` })),
];

// Camp blessings: whoever helps clear a camp gets one of these for a while.
export const CAMP_BLESS = {
  pack: { speed: 1.12 },
  hunt: { atkSpeed: 1.12 },
  cave: { dmg: 1.1 },
};
export const BLESS_TIME = 60;
export const BLESS_TIME_SMALL = 40;

// Big objectives in the river: the cave troll (drops the Ablassbrief, a second life) and the
// battle chicken (a stack of the team-wide Hühnersegen).
export const OBJECTIVES = {
  troll: { x: 37, y: 34, r: 5, type: 'cavetroll', first: 600, every: 480 },
  chicken: { x: 123, y: 126, r: 5, type: 'battleChicken', first: 300, every: 300 },
};

// Pfützenflaschen (runes) appear at one of these river spots.
export const RUNE_SPOTS = [{ x: 66, y: 64 }, { x: 94, y: 95 }];
export const RUNE_EVERY = 120;
export const RUNE_KINDS = ['haste', 'double', 'invis', 'regen'];

export function inZone(zone, x, y, pad = 0) {
  const z = ZONES[zone] || ZONES.main;
  return x >= z.x0 + pad && x <= z.x1 - pad && y >= z.y0 + pad && y <= z.y1 - pad;
}

export function clampToZone(zone, p, pad = 0.5) {
  const z = ZONES[zone] || ZONES.main;
  p.x = Math.min(z.x1 - pad, Math.max(z.x0 + pad, p.x));
  p.y = Math.min(z.y1 - pad, Math.max(z.y0 + pad, p.y));
  return p;
}

export function zoneAt(x, y) {
  return inZone('main', x, y) ? 'main' : null;
}

export function zoneCenter() {
  return { x: SIZE / 2, y: SIZE / 2 };
}

// Vision radius by unit kind (fog of war).
export const VISION = { hero: 11, creep: 7.5, tower: 10, barracks: 7, burg: 13, ward: 10 };
// Wards and towers see hidden units this close.
export const TRUE_SIGHT = { tower: 7, ward: 8 };
