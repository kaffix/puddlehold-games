// Game data: heroes, weapons, passives, enemies, spawn schedule. Units: world tiles and seconds.
// DOM- and Node-free, shared by the browser and the bot simulation.

export const RUN_SECONDS = 20 * 60;
// The Black Knight arrives at RUN_SECONDS; the night is lost this many seconds later at the latest.
export const FINALE_LIMIT = 10 * 60;
// Cooldown multiplier floor (cdCut cannot push a hero's weapon cooldowns below this share).
export const CD_FLOOR = 0.5;
// Longest movement wish: up/down needs 1.4x world speed (client/js/input.js, UP_SCREEN).
export const MOVE_MAX = 1.4;
export const OFFER_INVULN = 5; // seconds a hero is safe while picking a card
// On these levels (only on the level-up itself, not on later offers) the offer also holds a card to
// take back every upgrade and pick them anew.
export const RESPEC_LEVELS = [10, 20, 30, 40, 50, 60];
export const MAX_PLAYERS = 8;
export const MAX_SLOTS = 6; // weapons and passives each
export const MAX_LEVEL = 10; // per weapon / passive / gift (24.10.2026: up to 10 instead of 5)
// Relic and gift levels past 5 count half, so ten levels of a stat stay playable.
export const levelEffect = (lv) => Math.min(lv, 5) + Math.max(0, lv - 5) * 0.5;

// Group play: a fallen hero turns into a ghost that a living ally can raise again.
export const REVIVE_TIME = 3; // seconds an ally has to stand close
export const REVIVE_RANGE = 1.6;
export const REVIVE_HP = 0.5; // share of max health after rising
export const REVIVE_INVULN = 2;
// "Side by side": a hero with a living ally close by deals more damage.
export const BUDDY_RANGE = 4;
export const BUDDY_DMG = 1.1;

export const PLAYER_COLORS = ['#ffd43a', '#4fc3f7', '#ef5350', '#9ccc65', '#ba68c8', '#ffa726', '#f06292', '#e0e0e0'];

// Base values every hero starts from; a hero overrides some of them.
export const PLAYER_BASE = { hp: 100, speed: 4.6, armor: 0, regen: 0, pickup: 1.6, radius: 0.45, dmg: 1, area: 1, cd: 1 };

// Each hero starts with a weapon. The gift is a hero-only bonus that level-up cards raise up to
// MAX_LEVEL; `gift` lists what one level adds (same stats as the relics). With `auraR` the hero's
// whole regeneration also heals living allies within that many tiles (Hildegard's chamomile aura).
export const HEROES = {
  karl: { weapon: 'glatze', hp: 140, armor: 1, speed: 4.3, gift: { icon: 'icon_roar', hpMult: 0.2, armor: 1 } },
  robin: { weapon: 'pfeil', hp: 90, speed: 5.1, gift: { icon: 'icon_bushCamo', speedMult: 0.08, cdCut: 0.07 } },
  hildegard: { weapon: 'kraeuter', hp: 100, regen: 0.5, gift: { icon: 'icon_chamomileAura', regen: 0.8, hpMult: 0.1, auraR: 6 } },
  jeanne: { weapon: 'flamme', hp: 110, area: 1.1, gift: { icon: 'icon_divineShield', dmg: 0.12, area: 0.1 } },
  nostradamus: { weapon: 'meteor', hp: 90, gift: { icon: 'icon_astroShield', cdCut: 0.08, area: 0.1 } },
  lancelot: { weapon: 'quietschen', hp: 150, armor: 2, speed: 4.1, gift: { icon: 'icon_rustGrease', armor: 1.5, speedMult: 0.05 } },
  glyphosat: { weapon: 'unkraut', hp: 95, gift: { icon: 'icon_corrosiveFog', area: 0.15, dmg: 0.1 } },
  papst: { weapon: 'muenzen', hp: 125, speed: 4.3, gift: { icon: 'icon_greedAura', pickupMult: 0.4, dmg: 0.16 } },
  barde: { weapon: 'laute', hp: 90, speed: 5.0, gift: { icon: 'icon_escapeBallad', speedMult: 0.08, pickupMult: 0.2 } },
  kuschelbaer: { weapon: 'klaps', hp: 160, armor: 1, speed: 4.2, gift: { icon: 'icon_fluffyArmor', hpMult: 0.2, regen: 0.4 } },
  // Sultanate (from Puddlehold DOTP): each mirrors the role of one hero above, in the same order.
  rostam: { weapon: 'maceSmash', hp: 135, armor: 1, speed: 4.4, gift: { icon: 'icon_leopardHide', hpMult: 0.2, armor: 0.8 } },
  kaveh: { weapon: 'hammerThrow', hp: 145, armor: 2, speed: 4.2, gift: { icon: 'icon_apronBanner', armor: 1.2, hpMult: 0.1 } },
  sindbad: { weapon: 'anchorHook', hp: 115, area: 1.05, gift: { icon: 'icon_seaLegs', dmg: 0.1, speedMult: 0.05 } },
  alibaba: { weapon: 'pickpocket', hp: 120, armor: 0.5, speed: 5.2, gift: { icon: 'icon_oilJar', speedMult: 0.06, regen: 0.9, armor: 0.6 } },
  antara: { weapon: 'mockingVerse', hp: 90, speed: 5.0, gift: { icon: 'icon_selfPraise', cdCut: 0.08, dmg: 0.08 } },
  ibnsina: { weapon: 'honeyDraught', hp: 100, regen: 0.4, gift: { icon: 'icon_grandRounds', regen: 0.7, hpMult: 0.1, auraR: 4 } },
  dschinn: { weapon: 'literalWish', hp: 92, speed: 4.5, gift: { icon: 'icon_smokeCloud', cdCut: 0.07, area: 0.12 } },
  dschasari: { weapon: 'waterPump', hp: 100, gift: { icon: 'icon_gearTrap', dmg: 0.1, area: 0.12 } },
  harun: { weapon: 'goldPurse', hp: 120, speed: 4.2, gift: { icon: 'icon_caliphGrace', pickupMult: 0.35, dmg: 0.14 } },
  scheherazade: { weapon: 'thrillingTale', hp: 115, speed: 5.1, gift: { icon: 'icon_cliffhanger', cdCut: 0.06, speedMult: 0.05 } },
};
export const HERO_LIST = Object.keys(HEROES);
// Own keys only: 'constructor' or '__proto__' from the network must not count as a hero.
export const isHero = (h) => typeof h === 'string' && Object.hasOwn(HEROES, h);

// Weapons fire on their own. `lv` lists the values per level (index 0 = level 1).
export const WEAPONS = {
  // Cone in the walking direction; level 5 also shines backwards.
  glatze: { kind: 'cone', icon: 'icon_baldGleam', fx: 'baldGleam',
    lv: { dmg: [18, 26, 36, 48, 64], cd: [1.3, 1.15, 1.0, 0.9, 0.8], range: [3.0, 3.4, 3.8, 4.2, 4.8], arc: [1.4, 1.6, 1.8, 2.0, 2.3], back: [0, 0, 0, 0, 1] }, knock: 0.7 },
  // Arrows at the nearest enemies, piercing.
  pfeil: { kind: 'shot', icon: 'icon_taxShot', proj: 'arrow',
    lv: { dmg: [14, 18, 23, 29, 36], cd: [1.0, 0.9, 0.8, 0.7, 0.6], count: [1, 2, 3, 3, 4], pierce: [1, 2, 2, 3, 4] }, speed: 13, range: 9, knock: 0.25 },
  // Thrown vial that bursts where it lands.
  kraeuter: { kind: 'lob', icon: 'icon_herbHeal', proj: 'vial', fx: 'herbHeal',
    lv: { dmg: [20, 27, 35, 45, 58], cd: [1.6, 1.45, 1.3, 1.15, 1.0], count: [1, 2, 2, 3, 4], radius: [1.5, 1.8, 2.0, 2.3, 2.6] }, flight: 0.6, range: 7, knock: 0.3 },
  // Burning ring around the hero.
  flamme: { kind: 'aura', icon: 'icon_holyFlame', fx: 'holyFlame',
    lv: { dmg: [7, 10, 13, 17, 22], radius: [1.8, 2.1, 2.5, 2.9, 3.4], tick: [0.5, 0.45, 0.4, 0.35, 0.3] }, knock: 0.08 },
  // Indulgence coins circling the hero.
  muenzen: { kind: 'orbit', icon: 'icon_bagThrow', proj: 'coin',
    lv: { dmg: [14, 18, 23, 29, 37], count: [2, 3, 4, 5, 6], radius: [2.0, 2.2, 2.4, 2.6, 2.9] }, spin: 3.2, hitCd: 0.5, knock: 0.35 },
  // Meteor on a random enemy nearby, after a short warning.
  meteor: { kind: 'meteor', icon: 'icon_doomMeteor', fx: 'meteorHit',
    lv: { dmg: [45, 60, 78, 100, 130], cd: [2.8, 2.5, 2.2, 1.9, 1.6], count: [1, 2, 2, 3, 4], radius: [2.0, 2.2, 2.4, 2.7, 3.0] }, delay: 0.7, range: 9, knock: 0.5 },
  // Squeaking armour: a ring around the hero that hurts and slows.
  quietschen: { kind: 'pulse', icon: 'icon_creakClatter', fx: 'creakClatter',
    lv: { dmg: [14, 19, 25, 32, 42], cd: [2.0, 1.8, 1.6, 1.4, 1.2], radius: [2.4, 2.8, 3.2, 3.6, 4.0] }, slow: 2, knock: 0.15 },
  // Poison vial that leaves a puddle hurting everything in it for a while.
  unkraut: { kind: 'lob', icon: 'icon_weedKiller', proj: 'vial', fx: 'weedKiller',
    lv: { dmg: [7, 9, 11, 13, 17], cd: [2.4, 2.1, 1.9, 1.7, 1.5], count: [1, 2, 2, 3, 4], radius: [1.4, 1.6, 1.9, 2.2, 2.5], dur: [2.5, 3, 3.5, 4, 5] },
    flight: 0.6, range: 7, knock: 0, pool: { tick: 0.5, fx: 'corrosiveFog' } },
  // Off-key notes: piercing, and whoever hears them walks slower.
  laute: { kind: 'shot', icon: 'icon_offKey', proj: 'note',
    lv: { dmg: [11, 14, 18, 23, 29], cd: [0.95, 0.85, 0.78, 0.7, 0.6], count: [1, 2, 3, 3, 4], pierce: [2, 3, 3, 4, 5] }, speed: 10, range: 8, knock: 0.1, slow: 1.5 },
  // A hard slap on the closest enemy, knocking the crowd around it away.
  klaps: { kind: 'smash', icon: 'icon_teddySlap', fx: 'teddySlap',
    lv: { dmg: [30, 40, 52, 66, 85], cd: [1.5, 1.35, 1.2, 1.05, 0.9], radius: [1.3, 1.5, 1.7, 2.0, 2.3] }, reach: 2.6, knock: 0.9 },
  // --- Sultanate weapons: the key is the first ability of the DOTP hero. ---
  // Ox-head mace: a cone that also slows.
  maceSmash: { kind: 'cone', icon: 'icon_maceSmash', fx: 'rostam_crack', slow: 1.5,
    lv: { dmg: [16, 23, 31, 41, 54], cd: [1.4, 1.25, 1.1, 1.0, 0.9], range: [2.8, 3.1, 3.5, 3.9, 4.3], arc: [1.5, 1.7, 1.9, 2.1, 2.3], back: [0, 0, 0, 0, 1] }, knock: 0.6 },
  // Smithing hammer thrown high onto the closest enemy, heavy knock-back when it lands.
  hammerThrow: { kind: 'smash', icon: 'icon_hammerThrow', fx: 'kaveh_hammer',
    lv: { dmg: [34, 45, 58, 73, 92], cd: [1.7, 1.5, 1.35, 1.2, 1.05], radius: [1.4, 1.6, 1.8, 2.0, 2.3] }, reach: 3.0, knock: 0.8, delay: 0.3 },
  // Anchors swinging around the hero.
  anchorHook: { kind: 'aura', icon: 'icon_anchorHook', fx: 'sindbad_anchor',
    lv: { dmg: [6, 9, 12, 16, 21], radius: [1.9, 2.2, 2.6, 3.0, 3.5], tick: [0.5, 0.45, 0.4, 0.35, 0.3] }, knock: 0.1 },
  // Quick stabs in a narrow cone; level 5 also behind.
  pickpocket: { kind: 'cone', icon: 'icon_pickpocket', fx: 'hit',
    lv: { dmg: [17, 24, 32, 42, 56], cd: [0.7, 0.62, 0.55, 0.5, 0.45], range: [2.5, 2.7, 2.9, 3.1, 3.4], arc: [1.2, 1.3, 1.4, 1.5, 1.7], back: [0, 0, 0, 0, 1] }, knock: 0.2 },
  // Poem scrolls, piercing.
  mockingVerse: { kind: 'shot', icon: 'icon_mockingVerse', proj: 'scroll',
    lv: { dmg: [13, 17, 22, 28, 35], cd: [1.0, 0.9, 0.8, 0.7, 0.6], count: [1, 2, 2, 3, 4], pierce: [1, 2, 3, 3, 4] }, speed: 12, range: 9.5, knock: 0.2 },
  // Honey pot dropped from the sky, bursting where it lands.
  honeyDraught: { kind: 'lob', icon: 'icon_honeyDraught', proj: 'vial', fx: 'ibnsina_honey',
    lv: { dmg: [19, 26, 34, 44, 56], cd: [1.7, 1.5, 1.35, 1.2, 1.05], count: [1, 2, 2, 3, 4], radius: [1.5, 1.8, 2.0, 2.3, 2.6] }, flight: 0.6, range: 7, knock: 0.3 },
  // A wish taken literally: the goat falls on an enemy nearby after a short warning.
  literalWish: { kind: 'meteor', icon: 'icon_literalWish', fx: 'dschinn_goat',
    lv: { dmg: [42, 56, 73, 94, 122], cd: [2.9, 2.6, 2.3, 2.0, 1.7], count: [1, 2, 2, 3, 4], radius: [1.9, 2.1, 2.3, 2.6, 2.9] }, delay: 0.8, range: 9, knock: 0.4 },
  // Jet of water: piercing, pushes back and slows.
  waterPump: { kind: 'shot', icon: 'icon_waterPump', proj: 'orb',
    lv: { dmg: [12, 16, 21, 27, 34], cd: [0.95, 0.85, 0.78, 0.7, 0.62], count: [1, 2, 3, 3, 4], pierce: [3, 4, 4, 5, 6] }, speed: 11, range: 7.5, knock: 0.6, slow: 1 },
  // Heavy gold purse thrown at an enemy nearby.
  goldPurse: { kind: 'lob', icon: 'icon_goldPurse', proj: 'coin', fx: 'harun_purse',
    lv: { dmg: [25, 34, 44, 56, 72], cd: [1.8, 1.6, 1.45, 1.3, 1.15], count: [1, 2, 2, 3, 3], radius: [1.4, 1.6, 1.8, 2.1, 2.4] }, flight: 0.6, range: 7, knock: 0.3 },
  // A story told in a ring: everyone in it is hurt and stops to listen (slowed).
  thrillingTale: { kind: 'pulse', icon: 'icon_thrillingTale', fx: 'scheherazade_book',
    lv: { dmg: [16, 23, 30, 39, 50], cd: [2.1, 1.9, 1.7, 1.5, 1.3], radius: [2.5, 2.9, 3.3, 3.7, 4.2] }, slow: 3, knock: 0.1 },
};
// Levels 6-10 continue each weapon's curve at a gentler pace: more damage, a little faster and
// wider, one more projectile or pierce on levels 7 and 10.
for (const def of Object.values(WEAPONS)) {
  for (const [k, v] of Object.entries(def.lv)) {
    while (v.length < MAX_LEVEL) {
      const i = v.length, last = v[i - 1];
      let next = last;
      if (k === 'dmg') next = Math.round(last * 1.12);
      else if (k === 'cd' || k === 'tick') next = Math.round(last * 0.95 * 100) / 100;
      else if (k === 'count' || k === 'pierce') next = last + (i === 6 || i === 9 ? 1 : 0);
      else if (k !== 'back') next = Math.round(last * 1.04 * 100) / 100;
      v.push(next);
    }
  }
}
export const WEAPON_LIST = Object.keys(WEAPONS);

// Evolutions (01.11.2026): a weapon on its last level plus its partner relic can evolve
// once. `mul`/`add` change the level values, `set` replaces values (per level or of the weapon).
export const EVOLVE = {
  glatze: { passive: 'kerze', mul: { dmg: 1.4, arc: 1.4 }, set: { back: 1 } },
  pfeil: { passive: 'hufeisen', mul: { dmg: 1.3 }, add: { count: 3, pierce: 3 } },
  kraeuter: { passive: 'weihwasser', mul: { dmg: 1.4, radius: 1.3 }, add: { count: 2 } },
  flamme: { passive: 'zahnstocher', mul: { dmg: 1.6, radius: 1.3 } },
  muenzen: { passive: 'hufeisen', mul: { dmg: 1.4, radius: 1.15 }, add: { count: 4 } },
  meteor: { passive: 'ente', mul: { dmg: 1.3, radius: 1.25 }, add: { count: 3 } },
  quietschen: { passive: 'topfdeckel', mul: { dmg: 1.6, radius: 1.3 }, set: { slow: 3 } },
  unkraut: { passive: 'kerze', mul: { dmg: 1.4, radius: 1.4, dur: 1.6 } },
  laute: { passive: 'pantoffel', mul: { dmg: 1.2 }, add: { count: 3, pierce: 3 }, set: { slow: 3 } },
  klaps: { passive: 'wurstbrot', mul: { dmg: 1.6, radius: 1.4 }, set: { knock: 1.4 } },
  maceSmash: { passive: 'zahnstocher', mul: { dmg: 1.4, arc: 1.4 }, set: { back: 1, slow: 2.5 } },
  hammerThrow: { passive: 'topfdeckel', mul: { dmg: 1.6, radius: 1.5 }, set: { knock: 1.2 } },
  anchorHook: { passive: 'wurstbrot', mul: { dmg: 1.6, radius: 1.35 } },
  pickpocket: { passive: 'pantoffel', mul: { dmg: 1.4, arc: 1.5 }, set: { back: 1 } },
  mockingVerse: { passive: 'ente', mul: { dmg: 1.3 }, add: { count: 3, pierce: 3 } },
  honeyDraught: { passive: 'weihwasser', mul: { dmg: 1.4, radius: 1.3 }, add: { count: 2 } },
  literalWish: { passive: 'ente', mul: { dmg: 1.3, radius: 1.2 }, add: { count: 3 } },
  waterPump: { passive: 'kerze', mul: { dmg: 1.2 }, add: { count: 3, pierce: 3 }, set: { knock: 1 } },
  goldPurse: { passive: 'hufeisen', mul: { dmg: 1.4, radius: 1.3 }, add: { count: 2 } },
  thrillingTale: { passive: 'weihwasser', mul: { dmg: 1.5, radius: 1.3 }, set: { slow: 4 } },
};
// The evolved weapon as a full definition, so firing reads it like any other weapon.
export const EVOLVED = {};
for (const [key, e] of Object.entries(EVOLVE)) {
  const def = WEAPONS[key], lv = {};
  for (const [k, vals] of Object.entries(def.lv)) {
    lv[k] = vals.map((v) => (e.set?.[k] !== undefined ? e.set[k] : Math.round((v * (e.mul?.[k] ?? 1) + (e.add?.[k] ?? 0)) * 100) / 100));
  }
  const top = Object.fromEntries(Object.entries(e.set || {}).filter(([k]) => !(k in def.lv)));
  EVOLVED[key] = { ...def, ...top, lv };
}

// Passive relics: each level adds `per` to the stat (multipliers are fractions). Steps are big
// on purpose: every card should be felt (24.10.2026).
export const PASSIVES = {
  wurstbrot: { stat: 'hpMult', per: 0.25 },
  pantoffel: { stat: 'speedMult', per: 0.1 },
  zahnstocher: { stat: 'dmg', per: 0.2 },
  ente: { stat: 'cdCut', per: 0.1 },
  kerze: { stat: 'area', per: 0.15 },
  hufeisen: { stat: 'pickupMult', per: 0.5 },
  topfdeckel: { stat: 'armor', per: 1.5 },
  weihwasser: { stat: 'regen', per: 0.6 },
};
export const PASSIVE_LIST = Object.keys(PASSIVES);
// Enemies hit by a slowing weapon walk at this share of their speed.
export const SLOW = 0.5;

// Enemies. hp and dmg grow with time (see enemyScale); bosses also with the player count.
export const ENEMIES = {
  rat: { hp: 6, dmg: 3, speed: 3.4, xp: 1, radius: 0.3 },
  peasant: { hp: 14, dmg: 5, speed: 2.2, xp: 1, radius: 0.4 },
  monk: { hp: 22, dmg: 5, speed: 1.8, xp: 2, radius: 0.42, shoot: { range: 6, cd: 3.2, speed: 6, dmg: 6, proj: 'bottle' } },
  wolf: { hp: 24, dmg: 6, speed: 3.3, xp: 2, radius: 0.42 },
  goose: { hp: 45, dmg: 9, speed: 3.0, xp: 3, radius: 0.38 },
  landsknecht: { hp: 70, dmg: 11, speed: 2.0, armor: 1, xp: 4, radius: 0.5 },
  poacher: { hp: 60, dmg: 8, speed: 2.4, xp: 4, radius: 0.45, shoot: { range: 7, cd: 2.4, speed: 9, dmg: 9, proj: 'arrow' } },
  raubritter: { hp: 220, dmg: 22, speed: 2.3, armor: 2, xp: 12, radius: 0.6 },
  // Event creatures. `charge`: runs straight on for that many seconds, then is gone.
  // `flee`: harmless, runs from heroes, leaves after that many seconds.
  pig: { hp: 30, dmg: 8, speed: 6.5, xp: 2, radius: 0.4, charge: 8 },
  oxram: { hp: 260, dmg: 20, speed: 4.2, armor: 2, xp: 10, radius: 0.8, charge: 10 },
  sheep: { hp: 20, dmg: 0, speed: 2.6, xp: 4, radius: 0.4, flee: 40 },
  // Mini bosses (`mini`): a boss bar and a chest, but they do not count as bosses for the score.
  cavetroll: { hp: 3000, dmg: 26, speed: 2.4, armor: 3, xp: 160, radius: 0.9, boss: true, mini: true, at: 450, slam: { cd: 4.5, radius: 2.6, delay: 1.1, dmg: 40 } },
  battleChicken: { hp: 6500, dmg: 32, speed: 3.4, armor: 3, xp: 260, radius: 0.9, boss: true, mini: true, at: 780, slam: { cd: 3.8, radius: 2.4, delay: 0.9, dmg: 45 } },
  titheCount: { hp: 14000, dmg: 40, speed: 2.6, armor: 5, xp: 420, radius: 0.8, boss: true, mini: true, at: 1050,
    shoot: { range: 9, cd: 1.5, speed: 8, dmg: 20, proj: 'coin', spread: 5 } },
  // Bosses: `at` = second of the run they arrive. The last one ends the night.
  barbarossa: { hp: 1800, dmg: 22, speed: 2.7, armor: 2, xp: 120, radius: 0.9, boss: true, at: 300, slam: { cd: 5, radius: 2.4, delay: 1.1, dmg: 35 } },
  johann: { hp: 5000, dmg: 30, speed: 2.8, armor: 3, xp: 220, radius: 0.9, boss: true, at: 600, slam: { cd: 4.5, radius: 2.6, delay: 1.0, dmg: 45 } },
  ablass: { hp: 10000, dmg: 38, speed: 2.5, armor: 4, xp: 350, radius: 0.9, boss: true, at: 900,
    slam: { cd: 4, radius: 2.8, delay: 1.0, dmg: 55 }, shoot: { range: 9, cd: 1.8, speed: 7, dmg: 18, proj: 'scroll', spread: 3 } },
  blackKnight: { hp: 60000, dmg: 55, speed: 2.9, armor: 6, xp: 0, radius: 1.1, boss: true, at: 1200, final: true, slam: { cd: 3.5, radius: 3.2, delay: 1.1, dmg: 70 } },
};
// The Black Knight's duel, as in Siege (24.10.2026): he clears the field and loses a limb
// with every third of his life (short shield and a shock wave each time). Whole: sword slams.
// Without arms: no slams, he rams into a marked spot instead. Without legs: slow, but he hops
// onto marked spots in quick succession, his robber knights join and catapults fire.
export const FINALE = {
  phases: 3, shield: 1.5, wave: { radius: 3.5, delay: 0.6, dmg: 30 },
  speed: [1, 1.25, 0.6],
  charge: { cd: [0, 4, 2.2], time: [0, 0.8, 0.7], radius: [0, 1.6, 2.2], dmg: [0, 50, 60], reach: 14 },
  guards: { cd: 12, type: 'raubritter', n: 2 },
  barrage: 0.9,
};
export const BOSS_LIST = Object.keys(ENEMIES).filter((k) => ENEMIES[k].boss).sort((a, b) => ENEMIES[a].at - ENEMIES[b].at);

// Spawn schedule by minute: spawns per second, cap of living enemies, type weights.
export const WAVES = [
  { from: 0, rate: 1.2, cap: 40, types: { peasant: 3, rat: 2 } },
  { from: 1, rate: 2, cap: 70, types: { peasant: 3, rat: 2, monk: 1 } },
  { from: 3, rate: 2.8, cap: 110, types: { peasant: 3, rat: 1, monk: 1, wolf: 2 } },
  { from: 5, rate: 3.6, cap: 150, types: { peasant: 2, wolf: 2, monk: 1, landsknecht: 1 } },
  { from: 8, rate: 4.4, cap: 200, types: { wolf: 2, goose: 2, landsknecht: 2, monk: 1, poacher: 1 } },
  { from: 12, rate: 5.2, cap: 250, types: { goose: 2, landsknecht: 3, poacher: 1, wolf: 2, raubritter: 0.3 } },
  { from: 16, rate: 6, cap: 300, types: { landsknecht: 3, goose: 2, poacher: 2, raubritter: 0.6 } },
];
export const ENEMY_CAP = 400;
// Per extra hero alive: more enemies (crowd), tougher enemies (hp). Experience is divided by the crowd.
export const GROUP = { crowd: 0.45, hp: 0.3, over: 0.75 };

// Timed events: a ring of rats closing in, or a mob from one side.
// More of them between the waves (24.10.2026): stray sheep worth experience, stampedes
// running straight through, and catapult stones raining down (`dur` seconds).
export const EVENTS = [
  { at: 90, kind: 'flock', type: 'sheep', count: 14 },
  { at: 150, kind: 'ring', type: 'rat', count: 40 },
  { at: 240, kind: 'stampede', type: 'pig', count: 24 },
  { at: 360, kind: 'barrage', dur: 12 },
  { at: 420, kind: 'mob', type: 'peasant', count: 60 },
  { at: 540, kind: 'stampede', type: 'oxram', count: 8 },
  { at: 690, kind: 'flock', type: 'sheep', count: 20 },
  { at: 750, kind: 'ring', type: 'rat', count: 70 },
  { at: 840, kind: 'barrage', dur: 15 },
  { at: 960, kind: 'stampede', type: 'pig', count: 40 },
  { at: 1020, kind: 'mob', type: 'goose', count: 50 },
  { at: 1110, kind: 'stampede', type: 'oxram', count: 12 },
  { at: 1150, kind: 'barrage', dur: 18 },
];
// Catapult stones: one every `every` seconds per hero, landing near them after `delay`.
export const BARRAGE = { every: 0.45, delay: 1.2, radius: 1.3, dmg: 22, spread: 5 };

// Enemy hp and damage multipliers after `t` seconds.
export function enemyScale(t) {
  return { hp: 1 + t / 140 + (t / 420) ** 2, dmg: 1 + t / 360 };
}

// Experience needed to go from `level` to the next one.
export function xpNeed(level) {
  return Math.round(5 + level * 5 + level ** 1.6);
}

// Score as the high score list will count it (the server recomputes it from the same totals,
// worker scoreOf on puddlehold.com). Time counts up to the Black Knight's arrival only, so a
// long duel earns nothing; a fast boss kill earns a tempo bonus instead (03.11.2026).
export const SCORE = { kill: 5, second: 10, timeCap: RUN_SECONDS, boss: 2000, win: 10000, tempo: 3000 };
// Per boss in arrival order: the fight time (s) at which its tempo bonus has run down to 0.
export const BOSS_TEMPO = { barbarossa: 120, johann: 180, ablass: 240, blackKnight: 360 };
export const SCORE_BOSSES = Object.keys(BOSS_TEMPO);

// Tempo bonus of one boss beaten after `sec` seconds of fight (0 = not beaten).
export function tempoBonus(i, sec) {
  const zero = BOSS_TEMPO[SCORE_BOSSES[i]];
  if (!zero || !(sec > 0)) return 0;
  return Math.round(SCORE.tempo * Math.max(0, 1 - sec / zero));
}

// The score in its parts, for the end screen; `bossT` = fight seconds per boss (0 = not beaten).
export function scoreParts({ kills = 0, seconds = 0, bosses = 0, win = false, bossT = [] }) {
  const parts = {
    kills: kills * SCORE.kill,
    time: Math.min(seconds, SCORE.timeCap) * SCORE.second,
    bosses: bosses * SCORE.boss,
    tempo: SCORE_BOSSES.reduce((n, _, i) => n + tempoBonus(i, bossT[i]), 0),
    win: win ? SCORE.win : 0,
  };
  parts.total = Math.round(parts.kills + parts.time + parts.bosses + parts.tempo + parts.win);
  return parts;
}

export function score(totals) {
  return scoreParts(totals).total;
}
