// RTS game data: factions, units, buildings, upgrades. Stats are per role with per-faction
// overrides, so both factions share one command layout but play differently.
export const MAX_PLAYERS = 8;
// HerpDerp v6 deviation (RTS): 20 Hz instead of 30 Hz; many units per tick, drawing is interpolated.
// No hurt edge either: the player has no hit points of their own.
export const TICK = 0.05; // fixed simulation step (20 Hz)
export const SUPPLY_CAP = 80;
export const START_RES = { gold: 400, wood: 200 };
// Lobby option for starting resources.
export const START_PRESETS = { low: { gold: 200, wood: 100 }, normal: START_RES, high: { gold: 1000, wood: 600 } };
export const CHAT_MAX = 120;
export const CARRY = { gold: 10, wood: 10 };
// Unit anim state for a worker inside a gold mine: not drawn, not targetable.
export const ANIM_INSIDE = 4;
// Unit anim state for a worker building or repairing (hammer); 3 is chopping wood (axe).
export const ANIM_BUILD = 5;
export const MINE_GOLD = 9000;
export const TREE_WOOD = 80;

// Player colours (team colour rings, minimap, banners). Order = slot.
export const COLORS = ['#d33b2c', '#2f6fd6', '#2fae4a', '#e0b62a', '#8a3fc2', '#e07a22', '#2ab5b5', '#e05aa8'];

export const FACTIONS = {
  kingdom: { sprite: 'herpderp' },
  sultanate: { sprite: 'rts' },
  shogunate: { sprite: 'rts' },
};
export const FACTION_LIST = Object.keys(FACTIONS);

// Base stats per role. range in tiles (melee ~1), speed in tiles/s, cd = seconds between hits.
// vs: damage multiplier against a unit role (before armour), a light rock-paper-scissors:
// footmen hold riders, riders run down archers, healers and siege, archers wear down footmen.
const BASE_UNITS = {
  worker: { hp: 220, armor: 0, dmg: 5, range: 0.9, cd: 1.2, speed: 2.4, sight: 7, cost: { gold: 50, wood: 0 }, time: 12, supply: 1, from: 'hall', key: 'W', worker: true },
  footman: { hp: 360, armor: 2, dmg: 11, range: 0.9, cd: 1.0, speed: 2.4, sight: 7, cost: { gold: 100, wood: 0 }, time: 15, supply: 1, from: 'barracks', key: 'F', vs: { knight: 1.35 } },
  archer: { hp: 250, armor: 0, dmg: 13, range: 5.5, cd: 1.3, speed: 2.6, sight: 8, cost: { gold: 60, wood: 30 }, time: 16, supply: 1, from: 'barracks', key: 'A', proj: 'arrow', vs: { footman: 1.5 } },
  healer: { hp: 220, armor: 0, dmg: 0, heal: 12, range: 5, cd: 1.0, speed: 2.4, sight: 8, cost: { gold: 80, wood: 40 }, time: 20, supply: 1, from: 'barracks', key: 'H', healer: true },
  knight: { hp: 820, armor: 4, dmg: 22, range: 1.0, cd: 1.3, speed: 3.4, sight: 8, cost: { gold: 150, wood: 55 }, time: 24, supply: 2, from: 'workshop', key: 'K', vs: { archer: 1.2, healer: 1.5, siege: 1.5 } },
  siege: { hp: 380, armor: 2, dmg: 60, range: 8, minRange: 2.5, splash: 1.3, cd: 4, speed: 1.6, sight: 9, cost: { gold: 150, wood: 150 }, time: 30, supply: 3, from: 'workshop', key: 'S', proj: 'boulder', bldMult: 2.5 },
};

const OVERRIDES = {
  // Sturdy all-rounders: armoured footmen and heavy riders.
  kingdom: {
    footman: { hp: 360, armor: 3 },
    knight: { hp: 860 },
  },
  sultanate: {
    footman: { hp: 365, armor: 2, dmg: 12, cd: 1.0, speed: 2.6 },
    archer: { hp: 240, range: 6, dmg: 13, cd: 1.3 },
    healer: { heal: 15, cd: 1.2 },
    knight: { hp: 840, armor: 3, dmg: 23, speed: 3.9 },
    // Battering ram instead of a catapult: melee, only hurts buildings, very tough.
    siege: { hp: 650, armor: 5, dmg: 115, cost: { gold: 150, wood: 130 }, range: 1.2, minRange: 0, splash: 0, cd: 3, speed: 1.8, proj: null, bldMult: 1, onlyBuildings: true },
  },
  // Glass cannon: hard-hitting samurai and long bows, fragile support, a slow long-range cannon.
  shogunate: {
    footman: { hp: 350, armor: 2, dmg: 13, cd: 1.0 },
    // Longest reach, but 10 damage a second like the other archers: at 16 the Shogunate won
    // about 65 % of 1v1 games against both other factions.
    archer: { hp: 230, range: 6.5, dmg: 15, cd: 1.5 },
    healer: { hp: 300, armor: 1, heal: 10 },
    knight: { hp: 800, armor: 3, dmg: 26, speed: 3.5 },
    siege: { hp: 320, armor: 1, dmg: 75, range: 9, splash: 1.0, cd: 5, speed: 1.4, proj: 'cannonball' },
  },
};

// Sprite base keys (frames: <key>_idle, _walk1..6, _attack1..4, _dead1..4).
const SPRITES = {
  kingdom: { worker: 'peasant', footman: 'landsknecht', archer: 'poacher', healer: 'monk', knight: 'raubritter', siege: 'catapult' },
  sultanate: { worker: 'or_worker', footman: 'or_footman', archer: 'or_archer', healer: 'or_healer', knight: 'or_knight', siege: 'or_siege' },
  shogunate: { worker: 'jp_worker', footman: 'jp_footman', archer: 'jp_archer', healer: 'jp_healer', knight: 'jp_knight', siege: 'jp_siege' },
};

// Draw scale per sprite, relative to the worker (1). The sprite sheets are all cut to about the
// same height, so siege engines and armoured troops get scaled up to read as bigger than
// infantry; siege crews end up only slightly taller than a worker.
const SCALES = {
  landsknecht: 1.05, raubritter: 1.12, catapult: 1.4,
  or_footman: 1.05, or_knight: 1.12, or_siege: 1.4,
  jp_footman: 1.05, jp_knight: 1.12, jp_siege: 1.4,
};

export const ROLES = Object.keys(BASE_UNITS);

export const UNITS = {};
for (const f of FACTION_LIST) {
  UNITS[f] = {};
  for (const r of ROLES) UNITS[f][r] = { role: r, ...BASE_UNITS[r], ...(OVERRIDES[f][r] || {}), sprite: SPRITES[f][r], scale: SCALES[SPRITES[f][r]] || 1 };
}

// size = footprint in tiles (square). supply = supply provided.
const BASE_BUILDINGS = {
  // The hall shoots a weak arrow so a lone raid does not take a base for free.
  hall: { size: 4, hp: 2400, armor: 5, cost: { gold: 400, wood: 200 }, time: 80, supply: 10, sight: 9, trains: ['worker'], dropoff: true, key: 'H', dmg: 8, range: 6, cd: 1.5, proj: 'arrow' },
  farm: { size: 2, hp: 500, armor: 1, cost: { gold: 60, wood: 40 }, time: 22, supply: 8, sight: 5, trains: [], key: 'F' },
  barracks: { size: 3, hp: 1100, armor: 3, cost: { gold: 150, wood: 80 }, time: 40, supply: 0, sight: 6, trains: ['footman', 'archer', 'healer'], key: 'B' },
  workshop: { size: 3, hp: 1000, armor: 3, cost: { gold: 150, wood: 120 }, time: 45, supply: 0, sight: 6, trains: ['knight', 'siege'], research: ['weapons', 'armor'], req: 'barracks', key: 'W' },
  tower: { size: 2, hp: 700, armor: 4, cost: { gold: 80, wood: 100 }, time: 32, supply: 0, sight: 9, trains: [], req: 'barracks', key: 'T', dmg: 14, range: 7, cd: 1.2, proj: 'arrow' },
};

const BUILDING_SPRITES = {
  kingdom: { hall: 'kd_hall', farm: 'kd_farm', barracks: 'kd_barracks', workshop: 'kd_workshop', tower: 'kd_tower' },
  sultanate: { hall: 'or_hall', farm: 'or_farm', barracks: 'or_barracks', workshop: 'or_workshop', tower: 'or_tower' },
  shogunate: { hall: 'jp_hall', farm: 'jp_farm', barracks: 'jp_barracks', workshop: 'jp_workshop', tower: 'jp_tower' },
};

export const BUILDING_LIST = Object.keys(BASE_BUILDINGS);
// Production queue length; a building may override it with def.queue.
export const QUEUE_DEFAULT = 12;
export const queueMax = (def) => def.queue || QUEUE_DEFAULT;
export const BUILDINGS = {};
for (const f of FACTION_LIST) {
  BUILDINGS[f] = {};
  for (const b of BUILDING_LIST) BUILDINGS[f][b] = { type: b, ...BASE_BUILDINGS[b], sprite: BUILDING_SPRITES[f][b] };
}

export const UPGRADES = {
  weapons: { cost: { gold: 150, wood: 100 }, time: 40, levels: 2, key: 'U' },
  armor: { cost: { gold: 150, wood: 100 }, time: 40, levels: 2, key: 'R' },
};

// Bonus per upgrade level for military units.
export const UPGRADE_BONUS = { weapons: 2, armor: 2 };

export function upgradeCost(key, level) {
  const u = UPGRADES[key];
  const m = 1 + level * 0.75;
  return { gold: Math.round(u.cost.gold * m), wood: Math.round(u.cost.wood * m) };
}

export const AI_LEVELS = ['easy', 'normal', 'hard'];

// Neutral camp guards (owner NEUTRAL, slot NEUTRAL_SLOT). A camp holds one guard and two wolves:
// roughly a fair fight for five early footmen, a quick one for a mid-game army.
export const NEUTRAL = '~n';
export const NEUTRAL_SLOT = 8;
export const CREEPS = {
  guard: { role: 'guard', hp: 640, armor: 3, dmg: 18, range: 1.0, cd: 1.2, speed: 2.2, sight: 6, supply: 0, sprite: 'relicGuard', creep: true, scale: 0.78 },
  wolf: { role: 'wolf', hp: 290, armor: 0, dmg: 11, range: 0.9, cd: 0.9, speed: 3.0, sight: 6, supply: 0, sprite: 'wolf', creep: true },
};
export const CAMP_GUARDS = ['guard', 'wolf', 'wolf'];
export const CAMP = {
  radius: 3.5, // capture circle around the camp centre
  time: 8, // seconds of uncontested presence to capture
  leash: 7, // guards give up a chase this far from home
};
// Bonus for all own fighting units per owned camp (stacks across camps).
export const CAMP_BONUS_VALUE = { dmg: 1, armor: 1, speed: 0.08, regen: 0.6 };

// Repair: a full repair costs this share of the building's price and takes about its build time
// for one worker (more workers help, capped like construction).
export const REPAIR_COST = 0.5;
// Raising a building again on its ruin costs this share of the build price.
export const REBUILD_COST = 0.5;

// Stalemate: from DRAW_AFTER s of play on, a match ends as a draw once different teams have dealt no
// damage to each other for DRAW_IDLE s.
export const DRAW_AFTER = 30 * 60;
export const DRAW_IDLE = 5 * 60;

// End-of-game statistics per player, in the order the final snapshot sends them.
export const STAT_KEYS = ['trained', 'lost', 'unitKills', 'built', 'bLost', 'bKills', 'gold', 'wood', 'camps'];
