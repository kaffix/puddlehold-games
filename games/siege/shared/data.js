// Static game data shared by server and client. Display names live in client/i18n/*.json.

export const PLAYER_COLORS = [
  '#d8312b', '#2f6fd8', '#1fb3a5', '#8a44c9', '#e8c22c', '#ec7d22', '#3fa83a', '#e463a7',
];

export const ENEMY_COLOR = '#5b2a1c';

// Primary attribute adds 1 damage per point; see Game.recalc(). dmgMult is an optional balance
// knob on the hero's total damage (the melee heroes get a little, bot sims showed them behind).
export const HEROES = {
  karl: {
    primary: 'str', str: 26, agi: 12, int: 14,
    gain: { str: 3.2, agi: 1.2, int: 1.4 },
    baseDmg: 36, range: 1.7, atkCd: 1.25, speed: 5.2, radius: 0.6, dmgMult: 1.15,
    abilities: ['baldGleam', 'roar', 'civilService', 'lastShirt'],
  },
  hildegard: {
    primary: 'int', str: 16, agi: 13, int: 25,
    gain: { str: 1.7, agi: 1.2, int: 3.1 },
    baseDmg: 24, range: 6, atkCd: 1.3, speed: 5.0, radius: 0.5, proj: 'herb',
    abilities: ['herbHeal', 'chamomileAura', 'nettleField', 'revelation'],
  },
  robin: {
    primary: 'agi', str: 15, agi: 26, int: 13,
    gain: { str: 1.5, agi: 3.2, int: 1.3 },
    baseDmg: 26, range: 7.5, atkCd: 1.1, speed: 5.6, radius: 0.5, proj: 'arrow',
    abilities: ['taxShot', 'bushCamo', 'smugMockery', 'arrowRain'],
  },
  jeanne: {
    primary: 'str', str: 23, agi: 17, int: 15,
    gain: { str: 2.8, agi: 1.7, int: 1.5 },
    baseDmg: 32, range: 1.7, atkCd: 1.3, speed: 5.3, radius: 0.55, dmgMult: 1.15,
    abilities: ['holyFlame', 'bannerCharge', 'divineShield', 'blazingFaith'],
  },
  nostradamus: {
    primary: 'int', str: 15, agi: 12, int: 27,
    gain: { str: 1.4, agi: 1.1, int: 3.3 },
    baseDmg: 22, range: 6.5, atkCd: 1.4, speed: 5.0, radius: 0.5, proj: 'orb',
    abilities: ['doomMeteor', 'plagueProphecy', 'astroShield', 'endOfDays'],
  },
  // Rusty plate: clunky, but the extra armor makes him the sturdiest tank. (Speed and attack
  // rate were raised after bot sims: at 4.6 / 1.3 he often fell behind at the wave-20 boss.)
  lancelot: {
    primary: 'str', str: 28, agi: 8, int: 12, armor: 4,
    gain: { str: 3.8, agi: 0.9, int: 1.4 },
    baseDmg: 36, range: 1.7, atkCd: 1.2, speed: 5.2, radius: 0.65, dmgMult: 1.15,
    abilities: ['creakClatter', 'rustKick', 'rustGrease', 'loadingStop'],
  },
  // Shown as Paracelsus; the internal key stays so sprites and saves keep working.
  glyphosat: {
    primary: 'int', str: 14, agi: 14, int: 26,
    gain: { str: 1.5, agi: 1.3, int: 3.2 },
    baseDmg: 22, range: 6.5, atkCd: 1.35, speed: 5.0, radius: 0.5, proj: 'vial',
    abilities: ['weedKiller', 'fertilizerBlast', 'corrosiveFog', 'clearCutting'],
  },
  papst: {
    primary: 'int', str: 17, agi: 11, int: 24,
    gain: { str: 1.8, agi: 1.0, int: 3.0 },
    baseDmg: 22, range: 6, atkCd: 1.4, speed: 4.8, radius: 0.6, proj: 'coin', dmgMult: 1.08, party: true,
    abilities: ['bagThrow', 'indulgenceShield', 'greedAura', 'greatAbsolution'],
  },
  // Papst and Barde are party heroes (marked in the hero pick); the bard got a little damage
  // on top because solo bot runs never reached the farm unlock with him.
  barde: {
    primary: 'agi', str: 14, agi: 24, int: 16,
    gain: { str: 1.4, agi: 3.0, int: 1.6 },
    baseDmg: 24, range: 6.5, atkCd: 1.15, speed: 5.6, radius: 0.5, proj: 'note', dmgMult: 1.1, party: true,
    abilities: ['offKey', 'snappedString', 'escapeBallad', 'concert'],
  },
  kuschelbaer: {
    primary: 'str', str: 27, agi: 13, int: 11,
    gain: { str: 3.7, agi: 1.3, int: 1.3 },
    baseDmg: 44, range: 1.7, atkCd: 1.25, speed: 5.2, radius: 0.7, dmgMult: 1.08,
    abilities: ['teddySlap', 'bearHug', 'fluffyArmor', 'deadlyLove'],
  },
};

// Q W E R per hero. target: self | unit | point. shape 'cone' uses radius as length and
// angle as the full opening in degrees. R is the ultimate (ult: true).
export const ABILITIES = {
  // Karl
  baldGleam: { target: 'self', mana: 60, cd: 10, radius: 5.5, stun: 1.6 },
  roar: { target: 'self', mana: 60, cd: 12, radius: 6.5, duration: 4 },
  civilService: { target: 'point', mana: 80, cd: 13, range: 10, radius: 4, duration: 4, stun: 1 },
  lastShirt: { target: 'self', mana: 150, cd: 75, radius: 9, duration: 6, ult: true },
  // Hildegard
  herbHeal: { target: 'self', mana: 80, cd: 10, radius: 8.5 },
  chamomileAura: { target: 'point', mana: 90, cd: 14, range: 9, radius: 4.5, duration: 6 },
  nettleField: { target: 'point', mana: 90, cd: 11, range: 10, radius: 4.5, duration: 5 },
  revelation: { target: 'self', mana: 200, cd: 80, ult: true },
  // Robin
  taxShot: { target: 'unit', mana: 40, cd: 5, range: 11 },
  bushCamo: { target: 'self', mana: 60, cd: 14, duration: 4 },
  smugMockery: { target: 'point', mana: 70, cd: 12, range: 10, radius: 4.5, duration: 6 },
  arrowRain: { target: 'point', mana: 180, cd: 60, range: 12, radius: 7, duration: 3, volleys: 4, ult: true },
  // Jeanne (her holy aura is a trait, see Game.applyAuras)
  holyAura: { passive: true, radius: 9 },
  holyFlame: { target: 'point', mana: 60, cd: 8, range: 6, radius: 6, angle: 70, duration: 3, shape: 'cone' },
  bannerCharge: { target: 'unit', mana: 60, cd: 10, range: 9, stun: 1.2, radius: 8, duration: 4 },
  divineShield: { target: 'self', mana: 100, cd: 30, duration: 4 },
  blazingFaith: { target: 'self', mana: 150, cd: 60, radius: 6, duration: 8, allyRadius: 10, ult: true },
  // Nostradamus
  doomMeteor: { target: 'point', mana: 110, cd: 10, range: 12, radius: 5, delay: 1.0 },
  plagueProphecy: { target: 'point', mana: 100, cd: 12, range: 11, radius: 5, duration: 5 },
  astroShield: { target: 'self', mana: 100, cd: 18, radius: 9, duration: 6 },
  endOfDays: { target: 'point', mana: 250, cd: 90, range: 14, radius: 10, delay: 2, ult: true },
  // Lancelot
  creakClatter: { target: 'self', mana: 25, cd: 6, radius: 5, duration: 3 },
  rustKick: { target: 'unit', mana: 50, cd: 8, range: 2.5, duration: 6 },
  rustGrease: { target: 'self', mana: 60, cd: 16, duration: 6 },
  loadingStop: { target: 'self', mana: 150, cd: 70, radius: 8, duration: 6, ult: true },
  // Glyphosat
  weedKiller: { target: 'unit', mana: 50, cd: 6, range: 9, radius: 2.5, duration: 5 },
  fertilizerBlast: { target: 'point', mana: 90, cd: 11, range: 10, radius: 4, delay: 1 },
  corrosiveFog: { target: 'point', mana: 100, cd: 14, range: 10, radius: 4.5, duration: 6 },
  clearCutting: { target: 'point', mana: 220, cd: 85, range: 12, radius: 9, duration: 8, ult: true },
  // Papst
  bagThrow: { target: 'unit', mana: 55, cd: 7, range: 9, targets: 4 },
  indulgenceShield: { target: 'self', mana: 80, cd: 16, radius: 8, duration: 6, gold: 60 },
  greedAura: { target: 'self', mana: 90, cd: 25, radius: 9, duration: 10 },
  greatAbsolution: { target: 'self', mana: 200, cd: 80, radius: 10, ult: true },
  // Barde
  offKey: { target: 'point', mana: 60, cd: 8, range: 7, radius: 7, angle: 60, duration: 2.5, shape: 'cone' },
  snappedString: { target: 'unit', mana: 70, cd: 10, range: 8, targets: 4, stun: 1 },
  escapeBallad: { target: 'self', mana: 60, cd: 16, radius: 8, duration: 4 },
  concert: { target: 'self', mana: 180, cd: 75, radius: 8, duration: 6, ult: true },
  // Kuschelbaer
  teddySlap: { target: 'unit', mana: 25, cd: 6, range: 2.5, radius: 2.2, stun: 0.8, duration: 4 },
  bearHug: { target: 'unit', mana: 55, cd: 12, range: 6, duration: 2.5 },
  fluffyArmor: { target: 'self', mana: 60, cd: 16, duration: 6 },
  deadlyLove: { target: 'unit', mana: 150, cd: 60, range: 8, radius: 3.5, duration: 6, ult: true },
};

// gold/xp are base bounties; scaled by wave in Game.spawnCreep().
export const CREEPS = {
  peasant: { hp: 70, dmg: 9, armor: 0, range: 1.3, atkCd: 1.3, speed: 3.2, gold: 16, xp: 12, radius: 0.42 },
  monk: { hp: 100, dmg: 11, armor: 0, range: 5, atkCd: 1.8, speed: 2.9, gold: 21, xp: 14, radius: 0.45, proj: 'bottle' },
  rat: { hp: 40, dmg: 6, armor: 0, range: 1.0, atkCd: 0.8, speed: 4.6, gold: 10, xp: 8, radius: 0.3 },
  landsknecht: { hp: 220, dmg: 18, armor: 3, range: 1.5, atkCd: 1.4, speed: 3.0, gold: 38, xp: 24, radius: 0.5 },
  raubritter: { hp: 450, dmg: 30, armor: 6, range: 1.6, atkCd: 1.5, speed: 3.6, gold: 70, xp: 40, radius: 0.6 },
  catapult: { hp: 520, dmg: 45, armor: 2, range: 9, atkCd: 4, speed: 1.8, gold: 108, xp: 50, radius: 0.9, proj: 'boulder', siege: true },
  oxram: { hp: 900, dmg: 60, armor: 8, range: 1.4, atkCd: 2.5, speed: 2.2, gold: 135, xp: 60, radius: 0.95, siege: true },
  // Farm arena
  chicken: { hp: 380, dmg: 0, armor: 0, range: 1, atkCd: 2, speed: 3.5, gold: 25, xp: 45, radius: 0.3, passive: true },
  goose: { hp: 900, dmg: 70, armor: 2, range: 1.2, atkCd: 1.2, speed: 4, gold: 50, xp: 85, radius: 0.4 },
  pig: { hp: 1700, dmg: 40, armor: 4, range: 1.3, atkCd: 1.6, speed: 2.8, gold: 81, xp: 130, radius: 0.6, passive: true },
  // Neutral camps at the map edge: they stay by their campfire and only fight back.
  poacher: { hp: 480, dmg: 32, armor: 2, range: 6, atkCd: 1.5, speed: 3.2, gold: 34, xp: 60, radius: 0.45, proj: 'arrow', neutral: true },
  wolf: { hp: 340, dmg: 24, armor: 1, range: 1.1, atkCd: 0.9, speed: 5.4, gold: 24, xp: 44, radius: 0.45, neutral: true },
  cavetroll: { hp: 3600, dmg: 130, armor: 7, range: 1.7, atkCd: 1.9, speed: 2.8, gold: 300, xp: 480, radius: 0.95, neutral: true, leader: true },
  // Bosses
  barbarossa: { hp: 6000, dmg: 160, armor: 6, range: 2, atkCd: 1.6, speed: 3.0, gold: 1080, xp: 900, radius: 1.0, boss: true },
  johann: { hp: 16000, dmg: 220, armor: 12, range: 2, atkCd: 1.5, speed: 3.0, gold: 1620, xp: 1400, radius: 1.0, boss: true },
  ablass: { hp: 40000, dmg: 400, armor: 15, range: 6, atkCd: 1.8, speed: 2.8, gold: 3600, xp: 3000, radius: 1.0, boss: true, proj: 'scroll' },
  relicGuard: { hp: 120000, dmg: 900, armor: 25, range: 2.2, atkCd: 1.6, speed: 2.6, gold: 9000, xp: 8000, radius: 1.1, boss: true, artifact: true },
  titheCount: { hp: 200000, dmg: 1200, armor: 25, range: 6, atkCd: 1.4, speed: 2.6, gold: 14400, xp: 12000, radius: 1.0, boss: true, artifact: true, proj: 'coin' },
  // Farm arena bosses
  battleChicken: { hp: 14000, dmg: 140, armor: 6, range: 1.6, atkCd: 1.2, speed: 4.2, gold: 900, xp: 1100, radius: 0.9, boss: true },
  angryGoose: { hp: 18000, dmg: 170, armor: 8, range: 1.8, atkCd: 1.4, speed: 3.8, gold: 1100, xp: 1300, radius: 1.0, boss: true },
  blackKnight: { hp: 3000000, dmg: 9000, armor: 60, range: 2.4, atkCd: 1.5, speed: 3.2, gold: 0, xp: 0, radius: 1.2, boss: true },
};

export const BUILDINGS = {
  castle: { hp: 10000, armor: 10, dmg: 55, range: 11, atkCd: 0.9, radius: 5.2, proj: 'arrow', volley: 4 },
  barracks: { hp: 22000, armor: 12, radius: 3.0 },
};

// Boss garden stages; scaled by player count in Game.
export const GARDEN_BOSSES = [
  { zone: 'garden1', type: 'barbarossa', hpMult: 45, dmgMult: 6 },
  { zone: 'garden2', type: 'johann', hpMult: 45, dmgMult: 9 },
  { zone: 'garden3', type: 'ablass', hpMult: 35, dmgMult: 8 },
  { zone: 'hall', type: 'blackKnight', hpMult: 1, dmgMult: 1 },
];

// kind: tome (consumed, stacks forever), item (9 slots), potion (stacks in a slot, used from
// the inventory), castle (applies to Burg Mumpitz). `rise` raises the price by this fraction of
// the base cost per copy already bought (tomes per hero, archers for the castle; see itemPrice).
export const ITEMS = {
  tomeStr: { kind: 'tome', cost: 100, rise: 0.004, str: 5 },
  tomeAgi: { kind: 'tome', cost: 100, rise: 0.004, agi: 5 },
  tomeInt: { kind: 'tome', cost: 100, rise: 0.004, int: 5 },
  tomeAll: { kind: 'tome', cost: 1000, rise: 0.015, str: 18, agi: 18, int: 18 },
  tomeGiant: { kind: 'tome', cost: 9000, rise: 0.1, str: 300, agi: 300, int: 300 },
  tomeLevel: { kind: 'tome', cost: 400, rise: 0.025, level: 1 },
  dagger: { kind: 'item', cost: 450, dmg: 12, lifesteal: 0.15 },
  chainSword: { kind: 'item', cost: 900, dmg: 25, chain: { chance: 0.25, dmg: 120, jumps: 4 } },
  boots: { kind: 'item', cost: 300, speed: 1.2 },
  mail: { kind: 'item', cost: 400, armor: 6 },
  cowl: { kind: 'item', cost: 500, int: 10, mpRegen: 2 },
  amulet: { kind: 'item', cost: 600, hpRegen: 8, hp: 250 },
  greatsword: { kind: 'item', cost: 2500, dmg: 120, atkSpeed: 0.15 },
  guardShield: { kind: 'item', cost: 1200, armor: 14, hp: 600 },
  pilgrimStaff: { kind: 'item', cost: 1400, int: 30, mpRegen: 6, cdr: 0.15 },
  spyglass: { kind: 'item', cost: 1500, range: 0.25, agi: 10 },
  tyrantCrown: { kind: 'item', cost: 3500, str: 90, agi: 90, int: 90, hp: 1800, armor: 12, dmg: 60 },
  potHealth: { kind: 'potion', cost: 60, heal: 0.45, stack: 20 },
  potMana: { kind: 'potion', cost: 60, mana: 0.5, stack: 20 },
  castleRepair: { kind: 'castle', cost: 250, repair: 1500 },
  castleWalls: { kind: 'castle', cost: 800, maxHp: 2500 },
  castleArchers: { kind: 'castle', cost: 600, rise: 0.25, dmgMult: 0.4 },
  // Artifacts: dropped by artifact bosses, not sold.
  slipper: { kind: 'item', artifact: true, str: 60, agi: 60, int: 60 },
  candle: { kind: 'item', artifact: true, dmg: 400, lifesteal: 0.2 },
  indulgence: { kind: 'item', artifact: true, armor: 40, hpRegen: 120 },
  reliquary: { kind: 'item', artifact: true, hp: 6000, atkSpeed: 0.4 },
};

export const SHOP_ORDER = {
  tomes: ['tomeStr', 'tomeAgi', 'tomeInt', 'tomeAll', 'tomeGiant', 'tomeLevel'],
  gear: ['potHealth', 'potMana', 'boots', 'mail', 'dagger', 'cowl', 'amulet', 'chainSword', 'guardShield', 'pilgrimStaff', 'spyglass', 'greatsword', 'tyrantCrown'],
  castle: ['castleRepair', 'castleWalls', 'castleArchers'],
};

export const ARTIFACTS = ['slipper', 'candle', 'indulgence', 'reliquary'];

export const UNLOCK_KILLS = { farm: 150, duel: 500 };

// Stable index for compact snapshots.
export const TYPE_LIST = [
  ...Object.keys(HEROES),
  ...Object.keys(CREEPS),
  ...Object.keys(BUILDINGS),
];
export const TYPE_INDEX = Object.fromEntries(TYPE_LIST.map((t, i) => [t, i]));
