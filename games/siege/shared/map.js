// World layout in tile units. All zones share one coordinate space so the client
// can render arenas as islands in the surrounding puddle.

export const WORLD = { w: 240, h: 140 };

export const CASTLE = { x: 64, y: 64, r: 5.2 };

export const SHOP_RADIUS = 13;

export const ZONES = {
  main: { kind: 'rect', x0: 1, y0: 1, x1: 127, y1: 127 },
  farm: { kind: 'circle', x: 172, y: 28, r: 15 },
  duel: { kind: 'circle', x: 172, y: 76, r: 15, pvp: true },
  garden1: { kind: 'circle', x: 220, y: 22, r: 13 },
  garden2: { kind: 'circle', x: 220, y: 66, r: 13 },
  garden3: { kind: 'circle', x: 220, y: 110, r: 13 },
  hall: { kind: 'circle', x: 172, y: 122, r: 12 },
};

// Lane path runs from the barracks to the castle wall.
export const LANES = [
  { key: 'north', barracks: { x: 64, y: 7 }, path: [{ x: 64, y: 11 }, { x: 60, y: 30 }, { x: 66, y: 46 }, { x: 64, y: 58 }] },
  { key: 'east', barracks: { x: 121, y: 64 }, path: [{ x: 117, y: 64 }, { x: 98, y: 60 }, { x: 82, y: 66 }, { x: 70, y: 64 }] },
  { key: 'south', barracks: { x: 64, y: 121 }, path: [{ x: 64, y: 117 }, { x: 68, y: 98 }, { x: 62, y: 82 }, { x: 64, y: 70 }] },
  { key: 'west', barracks: { x: 7, y: 64 }, path: [{ x: 11, y: 64 }, { x: 30, y: 68 }, { x: 46, y: 62 }, { x: 58, y: 64 }] },
];

// Neutral creep camps: four in the corners of the main field and two smaller ones between the
// lanes, every one well away from the lane paths. kind names the scenery the renderer draws
// around the campfire at (x, y); bless is the buff for clearing a full camp (see CAMP_BLESS).
// The cave's leader (the cave troll) comes on its own timer, not from the mix.
export const CAMPS = [
  { key: 'stones', kind: 'stonecircle', x: 20, y: 20, r: 6, cap: 5, mix: ['wolf', 'wolf', 'wolf', 'poacher'], bless: 'pack' },
  { key: 'poachers', kind: 'campfire', x: 108, y: 20, r: 6, cap: 5, mix: ['poacher', 'poacher', 'wolf'], bless: 'hunt' },
  { key: 'cave', kind: 'cave', x: 108, y: 108, r: 6, cap: 4, mix: ['wolf', 'poacher'], leader: 'cavetroll', bless: 'cave' },
  { key: 'mill', kind: 'campfire', x: 20, y: 108, r: 6, cap: 5, mix: ['poacher', 'wolf', 'wolf'], bless: 'hunt' },
  { key: 'glade', kind: 'stonecircle', x: 90, y: 38, r: 5, cap: 3, mix: ['wolf', 'wolf', 'poacher'], bless: 'pack', small: true },
  { key: 'hideout', kind: 'campfire', x: 38, y: 90, r: 5, cap: 3, mix: ['poacher', 'poacher', 'wolf'], bless: 'hunt', small: true },
];

// Camp blessings: whoever helps clear a full camp gets one of these for a while (small camps
// give a shorter one). Only one blessing at a time; a new one replaces the old.
export const CAMP_BLESS = {
  pack: { speed: 1.2 },
  hunt: { atkSpeed: 1.2 },
  cave: { dmg: 1.2 },
};
// Larger parties farm camps much faster, so each blessing is weaker: its bonus is divided by
// players ^ BLESS_PARTY (4 players: half the bonus).
export const BLESS_PARTY = 0.5;
export const BLESS_TIME = 90;
export const BLESS_TIME_SMALL = 60;
// The cave troll wakes this long after the start and after each time it falls.
export const TROLL_INTERVAL = 180;

// Decorative pads around the castle; teleports are triggered from the HUD. The farm sits far
// enough north to clear the keep's roof; the shop stands south-east of the gate, inside
// SHOP_RADIUS of the castle centre so buying works next to the building.
export const PADS = {
  farm: { x: 53, y: 53 },
  duel: { x: 72, y: 56 },
  portal: { x: 56, y: 72 },
  shop: { x: 73.5, y: 69.5 },
};

// Artifact boss spawn points inside the duel arena.
export const ARTIFACT_SPOTS = [
  { x: 162, y: 70, type: 'relicGuard' },
  { x: 182, y: 82, type: 'titheCount' },
];

export function inZone(zone, x, y, pad = 0) {
  const z = ZONES[zone];
  if (z.kind === 'rect') return x >= z.x0 + pad && x <= z.x1 - pad && y >= z.y0 + pad && y <= z.y1 - pad;
  const dx = x - z.x, dy = y - z.y;
  return dx * dx + dy * dy <= (z.r - pad) * (z.r - pad);
}

export function clampToZone(zone, p, pad = 0.5) {
  const z = ZONES[zone];
  if (z.kind === 'rect') {
    p.x = Math.min(z.x1 - pad, Math.max(z.x0 + pad, p.x));
    p.y = Math.min(z.y1 - pad, Math.max(z.y0 + pad, p.y));
    return p;
  }
  const dx = p.x - z.x, dy = p.y - z.y;
  const d = Math.hypot(dx, dy), max = z.r - pad;
  if (d > max) {
    p.x = z.x + (dx / d) * max;
    p.y = z.y + (dy / d) * max;
  }
  return p;
}

export function zoneAt(x, y) {
  for (const key of Object.keys(ZONES)) if (inZone(key, x, y)) return key;
  return null;
}

export function zoneCenter(zone) {
  const z = ZONES[zone];
  return z.kind === 'rect' ? { x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2 } : { x: z.x, y: z.y };
}
