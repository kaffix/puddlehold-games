// Static game data shared by server and client. Display names live in client/i18n/*.json.

// By seat: 0-3 play for Mumpitz (warm colours), 4-7 for Morast (cool colours).
export const PLAYER_COLORS = [
  '#d8312b', '#ec7d22', '#e8c22c', '#e463a7', '#2f6fd8', '#1fb3a5', '#8a44c9', '#3fa83a',
];

export const ENEMY_COLOR = '#5b2a1c';

// Team colours: Mumpitz red, Morast blue. Player colours follow the seat (0-3 Mumpitz, 4-7 Morast).
export const TEAM_COLORS = ['#d8312b', '#2f6fd8'];

// Primary attribute adds 1 damage per point; see Game.recalc(). dmgMult is an optional balance
// knob on the hero's total damage (the melee heroes get a little, bot sims showed them behind);
// spellAmp does the same for magic damage and may be negative.
export const HEROES = {
  karl: {
    primary: 'str', str: 26, agi: 12, int: 14,
    gain: { str: 3.2, agi: 1.2, int: 1.4 },
    baseDmg: 36, range: 1.7, atkCd: 1.25, speed: 5.2, radius: 0.6, dmgMult: 1.22,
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
    baseDmg: 26, range: 7.5, atkCd: 1.1, speed: 5.6, radius: 0.5, proj: 'arrow', dmgMult: 1.06,
    abilities: ['taxShot', 'bushCamo', 'smugMockery', 'arrowRain'],
  },
  jeanne: {
    primary: 'str', str: 23, agi: 17, int: 15,
    gain: { str: 2.4, agi: 1.7, int: 1.5 },
    baseDmg: 28, range: 1.7, atkCd: 1.3, speed: 5.3, radius: 0.55, dmgMult: 0.9, spellAmp: -0.1,
    abilities: ['holyFlame', 'bannerCharge', 'divineShield', 'blazingFaith'],
  },
  nostradamus: {
    primary: 'int', str: 15, agi: 12, int: 26,
    gain: { str: 1.4, agi: 1.1, int: 3.1 },
    baseDmg: 20, range: 6.5, atkCd: 1.4, speed: 5.0, radius: 0.5, proj: 'orb', spellAmp: -0.2,
    abilities: ['doomMeteor', 'plagueProphecy', 'astroShield', 'endOfDays'],
  },
  // Rusty plate: clunky, but the extra armor makes him the sturdiest tank. (Speed and attack
  // rate were raised after bot sims: at 4.6 / 1.3 he often fell behind at the wave-20 boss.)
  lancelot: {
    primary: 'str', str: 27, agi: 8, int: 12, armor: 1,
    gain: { str: 3.1, agi: 0.9, int: 1.4 },
    baseDmg: 36, range: 1.7, atkCd: 1.2, speed: 5.2, radius: 0.65, dmgMult: 1.08,
    abilities: ['creakClatter', 'rustKick', 'rustGrease', 'loadingStop'],
  },
  // Shown as Paracelsus; the internal key stays so sprites and saves keep working.
  glyphosat: {
    primary: 'int', str: 14, agi: 14, int: 26,
    gain: { str: 1.5, agi: 1.3, int: 3.0 },
    baseDmg: 22, range: 6.5, atkCd: 1.35, speed: 5.0, radius: 0.5, proj: 'vial',
    abilities: ['weedKiller', 'fertilizerBlast', 'corrosiveFog', 'clearCutting'],
  },
  papst: {
    primary: 'int', str: 25, agi: 11, int: 24,
    gain: { str: 2.4, agi: 1.0, int: 3.2 },
    baseDmg: 36, range: 6, atkCd: 1.4, speed: 4.8, radius: 0.6, proj: 'coin', dmgMult: 1.2, spellAmp: 0.15,
    abilities: ['bagThrow', 'indulgenceShield', 'greedAura', 'greatAbsolution'],
  },
  barde: {
    primary: 'agi', str: 14, agi: 24, int: 16,
    gain: { str: 1.4, agi: 3.0, int: 1.6 },
    baseDmg: 24, range: 6.5, atkCd: 1.15, speed: 5.6, radius: 0.5, proj: 'note', dmgMult: 1.08,
    abilities: ['offKey', 'snappedString', 'escapeBallad', 'concert'],
  },
  kuschelbaer: {
    primary: 'str', str: 27, agi: 13, int: 11,
    gain: { str: 3.7, agi: 1.3, int: 1.3 },
    baseDmg: 44, range: 1.7, atkCd: 1.25, speed: 5.2, radius: 0.7, dmgMult: 1.08,
    abilities: ['teddySlap', 'bearHug', 'fluffyArmor', 'deadlyLove'],
  },
  // ---- Sultanate (Arabian and Persian legends). Mirrors the roles of the ten above. ----
  rostam: {
    primary: 'str', str: 27, agi: 11, int: 13,
    gain: { str: 3.3, agi: 1.1, int: 1.3 },
    baseDmg: 38, range: 1.7, atkCd: 1.3, speed: 5.1, radius: 0.65, dmgMult: 1.2,
    abilities: ['maceSmash', 'rakhshKick', 'leopardHide', 'tooHardStomp'],
  },
  kaveh: {
    primary: 'str', str: 26, agi: 11, int: 13, armor: 2,
    gain: { str: 3.4, agi: 1.1, int: 1.4 },
    baseDmg: 36, range: 1.7, atkCd: 1.25, speed: 5.2, radius: 0.6, dmgMult: 1.18,
    abilities: ['hammerThrow', 'apronBanner', 'anvilDrop', 'uprising'],
  },
  sindbad: {
    primary: 'str', str: 23, agi: 17, int: 14,
    gain: { str: 2.8, agi: 1.7, int: 1.4 },
    baseDmg: 32, range: 1.7, atkCd: 1.25, speed: 5.3, radius: 0.55, dmgMult: 1.15,
    abilities: ['anchorHook', 'seaLegs', 'shipwreck', 'rocAttack'],
  },
  alibaba: {
    primary: 'agi', str: 21, agi: 25, int: 12,
    gain: { str: 2.2, agi: 3.1, int: 1.2 },
    baseDmg: 30, range: 1.7, atkCd: 1.1, speed: 5.6, radius: 0.5,
    abilities: ['pickpocket', 'oilJar', 'openSesame', 'fortyThieves'],
  },
  antara: {
    primary: 'agi', str: 15, agi: 26, int: 14,
    gain: { str: 1.5, agi: 3.2, int: 1.4 },
    baseDmg: 28, range: 7.5, atkCd: 1.1, speed: 5.5, radius: 0.5, proj: 'arrow', dmgMult: 1.12,
    abilities: ['mockingVerse', 'selfPraise', 'camelLeap', 'victoryOde'],
  },
  ibnsina: {
    primary: 'int', str: 24, agi: 12, int: 25,
    gain: { str: 2.3, agi: 1.1, int: 3.3 },
    baseDmg: 33, range: 6, atkCd: 1.35, speed: 5.0, radius: 0.55, proj: 'vial', dmgMult: 1.15, spellAmp: 0.25,
    abilities: ['honeyDraught', 'bloodletting', 'canonThrow', 'grandRounds'],
  },
  dschinn: {
    primary: 'int', str: 21, agi: 13, int: 27,
    gain: { str: 2.1, agi: 1.2, int: 3.3 },
    baseDmg: 28, range: 6.5, atkCd: 1.4, speed: 5.1, radius: 0.55, proj: 'orb',
    abilities: ['literalWish', 'smokeCloud', 'backToLamp', 'threeWishes'],
  },
  dschasari: {
    primary: 'int', str: 20, agi: 14, int: 25,
    gain: { str: 2.2, agi: 1.3, int: 3.3 },
    baseDmg: 34, range: 6.5, atkCd: 1.25, speed: 5.0, radius: 0.5, proj: 'orb', spellAmp: -0.05,
    abilities: ['waterPump', 'automaton', 'gearTrap', 'elephantClock'],
  },
  harun: {
    primary: 'int', str: 25, agi: 11, int: 24,
    gain: { str: 2.3, agi: 1.0, int: 3.2 },
    baseDmg: 40, range: 6, atkCd: 1.4, speed: 4.9, radius: 0.6, proj: 'coin', dmgMult: 1.15, spellAmp: 0.2,
    abilities: ['goldPurse', 'disguise', 'caliphGrace', 'treasury'],
  },
  scheherazade: {
    primary: 'int', str: 21, agi: 16, int: 25, armor: 1,
    gain: { str: 2.4, agi: 1.6, int: 3.0 },
    baseDmg: 33, range: 6.5, atkCd: 1.2, speed: 5.4, radius: 0.5, proj: 'orb',
    abilities: ['thrillingTale', 'flyingCarpet', 'cliffhanger', 'thousandNights'],
  },
};

// Heroes left out of the pick and the bots unless a game runs with { allHeroes: true }
// (single player with ?vorschau in the address): for a hero whose sheets are not in yet.
export const PREVIEW_HEROES = new Set();
export const pickableHeroes = (all = false) => Object.keys(HEROES).filter((k) => all || !PREVIEW_HEROES.has(k));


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
  revelation: { target: 'self', mana: 200, cd: 120, ult: true },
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
  blazingFaith: { target: 'self', mana: 150, cd: 75, radius: 6, duration: 8, allyRadius: 10, ult: true },
  // Nostradamus
  doomMeteor: { target: 'point', mana: 110, cd: 10, range: 12, radius: 5, delay: 1.0 },
  plagueProphecy: { target: 'point', mana: 100, cd: 12, range: 11, radius: 5, duration: 5 },
  astroShield: { target: 'self', mana: 100, cd: 18, radius: 9, duration: 6 },
  endOfDays: { target: 'point', mana: 250, cd: 90, range: 14, radius: 8, delay: 2, ult: true },
  // Lancelot
  creakClatter: { target: 'self', mana: 42, cd: 6, radius: 5, duration: 3 },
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
  indulgenceShield: { target: 'self', mana: 80, cd: 16, radius: 8, duration: 6, gold: 15 },
  greedAura: { target: 'self', mana: 70, cd: 25, radius: 9, duration: 10 },
  greatAbsolution: { target: 'self', mana: 200, cd: 80, radius: 10, ult: true },
  // Barde
  offKey: { target: 'point', mana: 60, cd: 8, range: 7, radius: 7, angle: 60, duration: 2.5, shape: 'cone' },
  snappedString: { target: 'unit', mana: 70, cd: 10, range: 8, targets: 4, stun: 1 },
  escapeBallad: { target: 'self', mana: 60, cd: 16, radius: 8, duration: 4 },
  concert: { target: 'self', mana: 180, cd: 75, radius: 8, duration: 6, ult: true },
  // Kuschelbaer
  teddySlap: { target: 'unit', mana: 42, cd: 6, range: 2.5, radius: 2.2, stun: 0.8, duration: 4 },
  bearHug: { target: 'unit', mana: 55, cd: 12, range: 6, duration: 2.5 },
  fluffyArmor: { target: 'self', mana: 60, cd: 16, duration: 6 },
  deadlyLove: { target: 'unit', mana: 150, cd: 60, range: 8, radius: 3.5, duration: 6, ult: true },
  // ---- Rostam ----
  maceSmash: { target: 'point', mana: 50, cd: 7, range: 3.5, radius: 3.5, angle: 110, duration: 2, shape: 'cone' },
  rakhshKick: { target: 'self', mana: 60, cd: 11, radius: 3.5 },
  leopardHide: { target: 'self', mana: 70, cd: 18, duration: 6 },
  tooHardStomp: { target: 'self', mana: 160, cd: 75, radius: 7, stun: 2.5, ult: true },
  // ---- Kaveh ----
  hammerThrow: { target: 'unit', mana: 60, cd: 9, range: 8, stun: 1.2 },
  apronBanner: { target: 'self', mana: 70, cd: 16, radius: 8, duration: 6 },
  anvilDrop: { target: 'point', mana: 90, cd: 11, range: 9, radius: 2.8, delay: 1, stun: 1 },
  uprising: { target: 'self', mana: 170, cd: 80, radius: 9, duration: 12, count: 5, ult: true },
  // ---- Sindbad ----
  anchorHook: { target: 'unit', mana: 70, cd: 12, range: 9, stun: 0.6 },
  seaLegs: { target: 'self', mana: 60, cd: 16, duration: 4 },
  shipwreck: { target: 'point', mana: 90, cd: 11, range: 8, radius: 4 },
  rocAttack: { target: 'point', mana: 200, cd: 80, range: 12, radius: 6, delay: 1.2, ult: true },
  // ---- Ali Baba ----
  pickpocket: { target: 'unit', mana: 40, cd: 7, range: 2.5 },
  oilJar: { target: 'self', mana: 60, cd: 16, duration: 4 },
  openSesame: { target: 'point', mana: 70, cd: 12, range: 9, radius: 2.5 },
  fortyThieves: { target: 'self', mana: 160, cd: 75, radius: 8, duration: 10, count: 6, ult: true },
  // ---- Antara ----
  mockingVerse: { target: 'unit', mana: 50, cd: 8, range: 10, duration: 2 },
  selfPraise: { target: 'self', mana: 60, cd: 16, duration: 6 },
  camelLeap: { target: 'point', mana: 60, cd: 12, range: 10, radius: 5 },
  victoryOde: { target: 'point', mana: 180, cd: 70, range: 60, radius: 1.6, stun: 2, ult: true },
  // ---- Ibn Sina ----
  honeyDraught: { target: 'self', mana: 70, cd: 9, radius: 9 },
  bloodletting: { target: 'unit', mana: 60, cd: 9, range: 7 },
  canonThrow: { target: 'unit', mana: 80, cd: 12, range: 8, stun: 1.4 },
  grandRounds: { target: 'self', mana: 200, cd: 80, radius: 10, duration: 5, ult: true },
  // ---- Schwafelbart ----
  literalWish: { target: 'unit', mana: 60, cd: 10, range: 8, stun: 1.8 },
  smokeCloud: { target: 'point', mana: 80, cd: 13, range: 10, radius: 4, duration: 5 },
  backToLamp: { target: 'self', mana: 60, cd: 18, duration: 4 },
  threeWishes: { target: 'self', mana: 200, cd: 75, radius: 7, duration: 8, ult: true },
  // ---- Al-Dschasari ----
  waterPump: { target: 'point', mana: 60, cd: 8, range: 7, radius: 7, angle: 35, shape: 'cone' },
  automaton: { target: 'point', mana: 70, cd: 20, range: 6, duration: 40 },
  gearTrap: { target: 'point', mana: 70, cd: 12, range: 8, radius: 3, duration: 20, stun: 2 },
  elephantClock: { target: 'point', mana: 220, cd: 85, range: 12, radius: 6, delay: 2, stun: 1.8, ult: true },
  // ---- Harun ----
  goldPurse: { target: 'unit', mana: 50, cd: 5, range: 9 },
  disguise: { target: 'self', mana: 60, cd: 16, duration: 5 },
  caliphGrace: { target: 'self', mana: 80, cd: 22, radius: 9, duration: 5, gold: 0 },
  treasury: { target: 'self', mana: 200, cd: 90, duration: 8, ult: true },
  // ---- Scheherazade ----
  thrillingTale: { target: 'self', mana: 70, cd: 12, radius: 5.5, stun: 1.8 },
  flyingCarpet: { target: 'point', mana: 60, cd: 12, range: 8 },
  cliffhanger: { target: 'unit', mana: 70, cd: 10, range: 8, duration: 3 },
  thousandNights: { target: 'self', mana: 180, cd: 75, radius: 8, stun: 3.5, ult: true },
};


// Lane soldiers: each team has its own three figures with the same values per role.
// role: melee | ranged | siege. Neutral camp creeps and the two river objectives follow.
export const CREEPS = {
  // Mumpitz
  peasant: { role: 'melee', hp: 550, dmg: 20, armor: 2, range: 1.3, atkCd: 1.0, speed: 3.2, gold: 38, xp: 55, radius: 0.45 },
  monk: { role: 'ranged', hp: 320, dmg: 24, armor: 0, range: 5, atkCd: 1.0, speed: 3.2, gold: 46, xp: 66, radius: 0.45, proj: 'bottle' },
  catapult: { role: 'siege', hp: 850, dmg: 50, armor: 0, range: 8, atkCd: 2.8, speed: 2.6, gold: 70, xp: 88, radius: 0.9, proj: 'boulder', siege: true },
  // Morast
  landsknecht: { role: 'melee', hp: 550, dmg: 20, armor: 2, range: 1.3, atkCd: 1.0, speed: 3.2, gold: 38, xp: 55, radius: 0.5 },
  poacher: { role: 'ranged', hp: 320, dmg: 24, armor: 0, range: 5, atkCd: 1.0, speed: 3.2, gold: 46, xp: 66, radius: 0.45, proj: 'arrow' },
  oxram: { role: 'siege', hp: 850, dmg: 50, armor: 0, range: 1.6, atkCd: 2.8, speed: 2.6, gold: 70, xp: 88, radius: 0.95, siege: true },
  // Morast lanes (Sultanate units from Lords); same numbers as the Mumpitz creeps they face
  palaceGuard: { role: 'melee', hp: 550, dmg: 20, armor: 2, range: 1.3, atkCd: 1.0, speed: 3.2, gold: 38, xp: 55, radius: 0.5 },
  bazaarArcher: { role: 'ranged', hp: 320, dmg: 24, armor: 0, range: 5, atkCd: 1.0, speed: 3.2, gold: 46, xp: 66, radius: 0.45, proj: 'arrow' },
  camelRam: { role: 'siege', hp: 850, dmg: 50, armor: 0, range: 1.6, atkCd: 2.8, speed: 2.6, gold: 70, xp: 88, radius: 0.95, siege: true },
  // Jungle
  wolf: { hp: 380, dmg: 20, armor: 1, range: 1.1, atkCd: 1.0, speed: 5.0, gold: 30, xp: 50, radius: 0.45, neutral: true },
  rat: { hp: 220, dmg: 12, armor: 0, range: 1.0, atkCd: 0.8, speed: 4.6, gold: 18, xp: 30, radius: 0.3, neutral: true },
  goose: { hp: 450, dmg: 24, armor: 1, range: 1.2, atkCd: 1.1, speed: 4.0, gold: 36, xp: 58, radius: 0.4, neutral: true },
  pig: { hp: 1000, dmg: 36, armor: 3, range: 1.3, atkCd: 1.5, speed: 2.8, gold: 72, xp: 110, radius: 0.6, neutral: true },
  raubritter: { hp: 1150, dmg: 44, armor: 5, range: 1.6, atkCd: 1.5, speed: 3.4, gold: 88, xp: 130, radius: 0.6, neutral: true },
  // River objectives
  cavetroll: { hp: 7500, dmg: 150, armor: 8, range: 1.8, atkCd: 1.6, speed: 2.8, gold: 220, xp: 600, radius: 0.95, neutral: true, boss: true },
  battleChicken: { hp: 4200, dmg: 95, armor: 5, range: 1.6, atkCd: 1.3, speed: 3.2, gold: 140, xp: 360, radius: 0.85, neutral: true, boss: true },
};

// Figures per team and role.
export const TEAM_CREEPS = [
  { melee: 'peasant', ranged: 'monk', siege: 'catapult' },
  { melee: 'palaceGuard', ranged: 'bazaarArcher', siege: 'camelRam' },
];

// tier: tower strength by position (1 outer, 2 inner, 3 at the Burg).
export const BUILDINGS = {
  tower: { hp: 1800, armor: 10, dmg: 105, range: 8.5, atkCd: 1.0, radius: 1.1, proj: 'arrow', gold: 260 },
  barracks: { hp: 2400, armor: 10, radius: 2.6, gold: 300 },
  burg: { hp: 5000, armor: 12, dmg: 180, range: 11, atkCd: 0.9, radius: 5, proj: 'arrow', volley: 2 },
  // A scarecrow that watches: vision, true sight, three hits and it falls.
  ward: { hp: 3, armor: 0, radius: 0.35 },
};
export const TOWER_TIER = {
  1: { hp: 1800, dmg: 105 },
  2: { hp: 2200, dmg: 125 },
  3: { hp: 2600, dmg: 140 },
};

// kind: item (6 slots), potion (stacks in a slot, used from the inventory), ward and tp are
// consumables used from the inventory too. market: only sold at the black market in the jungle.
export const ITEMS = {
  potHealth: { kind: 'potion', cost: 60, heal: 0.35, stack: 10 },
  potMana: { kind: 'potion', cost: 60, mana: 0.45, stack: 10 },
  scarecrow: { kind: 'ward', cost: 75, stack: 4 },
  tpScroll: { kind: 'tp', cost: 90, stack: 3 },
  boots: { kind: 'item', cost: 350, speed: 0.9 },
  mail: { kind: 'item', cost: 400, armor: 5 },
  dagger: { kind: 'item', cost: 450, dmg: 12, lifesteal: 0.12 },
  cowl: { kind: 'item', cost: 500, int: 10, mpRegen: 1.5 },
  gauntlets: { kind: 'item', cost: 500, str: 10, hp: 100 },
  slippers: { kind: 'item', cost: 500, agi: 10, atkSpeed: 0.05 },
  amulet: { kind: 'item', cost: 650, hpRegen: 6, hp: 250 },
  chainSword: { kind: 'item', cost: 1100, dmg: 25, chain: { chance: 0.2, dmg: 90, jumps: 4 } },
  guardShield: { kind: 'item', cost: 1300, armor: 12, hp: 500 },
  pilgrimStaff: { kind: 'item', cost: 1500, int: 25, mpRegen: 4, cdr: 0.15, spellAmp: 0.15 },
  spyglass: { kind: 'item', cost: 1600, range: 0.25, agi: 15 },
  greatsword: { kind: 'item', cost: 2800, dmg: 90, atkSpeed: 0.15, market: true },
  tyrantCrown: { kind: 'item', cost: 5200, str: 35, agi: 35, int: 35, hp: 600, armor: 6, dmg: 30, market: true },
  // Dropped by the cave troll: the next death is forgiven, the item is used up.
  ablass: { kind: 'item', drop: true },
};

export const SHOP_ORDER = {
  basics: ['potHealth', 'potMana', 'scarecrow', 'tpScroll', 'boots', 'mail', 'dagger', 'cowl', 'gauntlets', 'slippers', 'amulet'],
  gear: ['chainSword', 'guardShield', 'pilgrimStaff', 'spyglass', 'greatsword', 'tyrantCrown'],
};

// Stable index for compact snapshots.
export const TYPE_LIST = [
  ...Object.keys(HEROES),
  ...Object.keys(CREEPS),
  ...Object.keys(BUILDINGS),
];
export const TYPE_INDEX = Object.fromEntries(TYPE_LIST.map((t, i) => [t, i]));
