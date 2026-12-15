// Authoritative simulation. Runs on the Node server for multiplayer and inside the
// browser for singleplayer, so it must stay free of DOM and Node APIs.
import {
  HEROES, ABILITIES, CREEPS, BUILDINGS, ITEMS, GARDEN_BOSSES, ARTIFACTS, UNLOCK_KILLS, TYPE_INDEX,
} from './data.js';
import {
  CASTLE, LANES, ZONES, SHOP_RADIUS, CAMPS, CAMP_BLESS, BLESS_PARTY, BLESS_TIME, BLESS_TIME_SMALL, TROLL_INTERVAL, clampToZone, zoneCenter, inZone,
} from './map.js';
import { partyScale } from './scaling.js';
import {
  CAPS, MAX_RELICS, DRAFT_SIZE, RELICS, MUTATORS, validateMutators, ablassOf, sumMods, modMult, modFlat, relicFlag, mutatorValue, itemPrice, draftRelics,
} from './relics.js';
import { bossMechanics, updateFarmBoss, FARM_BOSS_DELAY, updateGuildChain, onGuildBossKilled, GUILD_CHAIN, GUILD_FIRST_DELAY } from './bosses.js';

export const TICK = 1 / 30;
export const WAVE_INTERVAL = 30;
export const FIRST_WAVE_DELAY = 20;
export const MAX_PLAYERS = 8;
export const INV_SLOTS = 9;
export const AB_SLOTS = 4;
// Each further copy of an item counts this much of the previous one; caps keep stacks sane.
export const ITEM_STACK_FALLOFF = 0.5;
// Neutral camps: seconds between spawns, rest after a camp was cleared, aggro and leash range.
export const CAMP_SPAWN_MIN = 8;
export const CAMP_SPAWN_MAX = 16;
export const CAMP_REST = 40;
export const CAMP_AGGRO = 3.5;
export const CAMP_LEASH = 9;
// Bigger parties clear camps faster: camp creeps get this much more life per extra player,
// on top of the usual party scaling.
export const CAMP_PARTY_HP = 0.15;
export const ITEM_CAPS = { lifesteal: 0.5, cdr: 0.3, range: 0.5 };
const MAX_CREEPS = 520;
// Largest coordinate a command may carry; the world is 240 x 140.
const COORD_LIMIT = 1000;
// Gold instead of an artifact when the killer's bag is full.
const ARTIFACT_FULL_GOLD = 5000;
// Tax shot bonus on bosses: capped, else one shot quadrupled a guild boss bounty.
const TAX_BOSS_CAP = 500;
// Seconds between two potions of the same kind (was 0.5 s: 19 potions in 10 s).
export const POTION_CD = 8;
// Plastic grail: gold from damage taken, at most this much per second.
const GRAIL_GOLD_PER_SEC = 40;
// Gold the winner of a duel takes from the loser (taken, not created).
const DUEL_BOUNTY = 150;
// Castle growth: life per wave, regeneration per wave, and the share of life and arrows each
// extra hero adds (enemies scale with the party, so the walls have to as well).
const CASTLE_WAVE_HP = 150;
const CASTLE_WAVE_REGEN = 0.25;
const CASTLE_PARTY_HP = 0.25;
// Archer upgrades: each one costs this fraction of the base price more than the last.
export const ARCHER_RISE = 0.25;
// Wave bosses (every 10th wave) share one base life, so wave 30 is no longer easier than 20.
const WAVE_BOSS_HP = 10000;
const CELL = 4;
// Enemy life, damage, wave size and bounty per difficulty. Hard mostly sends more enemies for
// less gold: extra damage on heroes hit the melee heroes far harder than the ranged ones.
const DIFFICULTY = {
  easy: { hp: 0.7, dmg: 0.7, spawn: 0.85, gold: 1 },
  normal: { hp: 1, dmg: 1, spawn: 1, gold: 1 },
  hard: { hp: 1.1, dmg: 1.05, spawn: 1.25, gold: 0.85 },
};

export const FLAG = {
  ATTACK: 1, MOVE: 2, STUN: 4, SHIELD: 8, BANISH: 16, TAUNT: 32, BOSS: 64, LEFT: 128, DEAD: 256,
  PHASE1: 512, PHASE2: 1024, FAITH: 2048, // FAITH: Jeanne's ultimate is burning around her
  SLOW: 4096, POISON: 8192, CURSE: 16384, HIDDEN: 32768, ABSORB: 65536, FEAR: 131072,
  BUFF: 262144, RAGE: 524288, DISARM: 1048576,
};

// Timed status effects every unit carries; each counts down in Game.step.
const STATUS_TIMERS = [
  'slowT', 'poisonT', 'weakT', 'vulnT', 'missT', 'armorDebuffT', 'hiddenT', 'absorbT', 'undyingT',
  'dmgRedT', 'disarmT', 'fearT', 'rootT', 'moveBuffT', 'atkBuffT', 'fluffT', 'bossRageT', 'blessT',
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (rad) => Math.round((rad * 180) / Math.PI);
// True when u stands inside the cone from (x, y) facing `ang` with half-opening `half` (radians).
export function inCone(u, x, y, ang, half) {
  const d = Math.atan2(u.y - y, u.x - x) - ang;
  const wrapped = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(wrapped) <= half || Math.hypot(u.x - x, u.y - y) < 1;
}
const armorMult = (a) => (a >= 0 ? 1 / (1 + 0.06 * a) : 2 - Math.pow(0.94, -a));

export function xpToNext(level) {
  return 100 + 60 * level;
}

export function waveHpMult(n) {
  const k = n - 1;
  return 1 + 0.15 * k + 0.008 * k * k;
}

export function waveDmgMult(n) {
  const k = n - 1;
  return 1 + 0.09 * k + 0.003 * k * k;
}

export class Game {
  constructor(opts = {}) {
    this.rng = mulberry32(opts.seed ?? 1337);
    this.diffKey = Object.hasOwn(DIFFICULTY, opts.difficulty) ? opts.difficulty : 'normal';
    this.diff = DIFFICULTY[this.diffKey];
    this.party = partyScale(1);
    // Sünden-Katalog: mutators picked before the run (1-1-1 rule) and the Ablass multiplier.
    this.mutators = validateMutators(opts.mutators);
    this.ablass = ablassOf(this.mutators);
    this.inflation = 0;
    this.farmBossT = FARM_BOSS_DELAY;
    this.farmBossId = 0;
    this.farmBossNext = 'battleChicken';
    this.time = 0;
    this.castleHitT = -1;
    this.nextId = 1;
    this.units = new Map();
    this.players = new Map();
    this.events = [];
    this.timers = [];
    this.grid = new Map();
    this.wave = 0;
    this.waveTimer = opts.firstWaveDelay ?? FIRST_WAVE_DELAY;
    this.spawnQueue = [];
    this.finalWave = 'none';
    this.portalOpen = false;
    this.stage = 0;
    this.stageBossId = 0;
    // Heroes of players who left, by their browser key, so a rejoin gets the hero back.
    this.saves = new Map();
    // Neutral camps: alive members, spawn timer, the rest after being cleared, whether the camp
    // was full since its last rest (only a full camp blesses) and the cave troll's timer.
    this.camps = CAMPS.map((c) => ({ ...c, ids: [], t: 2 + this.rng() * 4, full: false, trollT: c.leader ? TROLL_INTERVAL : 0, trollId: 0 }));
    this.totalKills = 0;
    // Quest flags for the whole party: a full camp was cleared or the troll fell, an artifact dropped.
    this.campCleared = false;
    this.artifactWon = false;
    this.result = null;
    this.castleDmgMult = 1;
    // Wall and archer upgrades bought so far (archers get dearer with each one).
    this.castleBuys = 0;
    this.archerBuys = 0;
    this.farmTimer = 0;
    // Guild arena boss chain (see bosses.js): round index, current boss, countdown, full clears.
    this.guildRound = 0;
    this.guildBossId = 0;
    this.guildT = GUILD_FIRST_DELAY;
    this.guildDone = 0;
    this.acc = 0;

    this.castle = this.addBuilding('castle', CASTLE.x, CASTLE.y, 0);
    this.wallsHp = 0;
    this.castlePartyN = 1;
    this.barracks = LANES.map((l, i) => {
      const b = this.addBuilding('barracks', l.barracks.x, l.barracks.y, 1);
      b.lane = i;
      return b;
    });
  }

  // ---------- entity creation ----------

  newUnit(props) {
    const u = {
      id: this.nextId++, x: 0, y: 0, zone: 'main', team: 1, r: 0.5,
      hp: 1, maxHp: 1, mp: 0, maxMp: 0, armor: 0, dmg: 0, range: 1, atkCd: 1, atkT: 0, speed: 0,
      hpRegen: 0, mpRegen: 0, proj: null, target: 0, dead: false, facing: 1, atkAnim: 0, moving: false,
      stun: 0, shield: 0, banish: 0, banishDmg: 0, banishSrc: 0, taunt: 0, tauntId: 0,
      armorBuff: 0, armorBuffT: 0, auraArmor: 0, auraRegen: 0, taxMark: 0, gold: 0, xp: 0,
      slowF: 1, poisonDps: 0, poisonSrc: 0, poisonTick: 0, weakF: 1, vulnF: 1, missP: 0, armorDebuff: 0,
      absorb: 0, dmgRedF: 1, fearX: 0, fearY: 0, moveBuffF: 1, atkBuffF: 1, ambush: 0,
      loveT: 0, loveSrc: 0, loveDmg: 0, greedT: 0,
      ...Object.fromEntries(STATUS_TIMERS.map((k) => [k, 0])),
      ...props,
    };
    this.units.set(u.id, u);
    return u;
  }

  addBuilding(type, x, y, team) {
    const d = BUILDINGS[type];
    return this.newUnit({
      kind: 'building', type, team, x, y, r: d.radius, hp: d.hp, maxHp: d.hp, armor: d.armor,
      dmg: d.dmg || 0, range: d.range || 0, atkCd: d.atkCd || 1, proj: d.proj || null,
      hpRegen: type === 'castle' ? 4 : 0,
    });
  }

  spawnCreep(type, x, y, zone, { hpMult = 1, dmgMult = 1, goldMult = 1, xpMult = 1, lane = -1 } = {}) {
    // Party size scales every enemy here, with the player count at the moment it spawns.
    const ps = this.party;
    hpMult *= ps.hp; dmgMult *= ps.dmg; goldMult *= ps.reward;
    hpMult *= 1 + mutatorValue(this.mutators, 'creepHp');
    const d = CREEPS[type];
    const hp = Math.round(d.hp * hpMult);
    return this.newUnit({
      kind: 'creep', type, team: 1, x, y, zone, r: d.radius, hp, maxHp: hp, armor: d.armor,
      dmg: d.dmg * dmgMult, range: d.range, atkCd: d.atkCd, speed: d.speed * (1 + mutatorValue(this.mutators, 'creepSpeed')), proj: d.proj || null,
      siege: !!d.siege, boss: !!d.boss, passive: !!d.passive, artifact: !!d.artifact, neutral: !!d.neutral, camp: null,
      gold: Math.round(d.gold * goldMult), xp: Math.round(d.xp * xpMult), lane, wp: 0,
      slamT: 6, phase: 0, wanderT: 0, wx: x, wy: y, homeX: x, homeY: y,
    });
  }

  addPlayer(pid, name, heroType, key = '') {
    if (this.players.has(pid)) return this.players.get(pid);
    // The key is "browser.tab": the browser part names the save, the tab part tells a reload
    // of the same tab apart from a second tab of the same browser.
    key = typeof key === 'string' ? key.slice(0, 64) : '';
    const dot = key.indexOf('.');
    const tab = dot >= 0 ? key.slice(dot + 1) : '';
    if (dot >= 0) key = key.slice(0, dot);
    // Same tab joining again while its old connection has not timed out yet: that old hero is
    // a ghost, so it is parked as a save and handed straight back. A second tab of the same
    // browser is a separate player and must not take over the first tab's hero.
    const ghost = key && [...this.players.values()].find((q) => q.key === key && q.tab === tab);
    if (ghost) this.removePlayer(ghost.pid);
    if (this.players.size >= MAX_PLAYERS) return null;
    const save = key ? this.saves.get(key) : null;
    if (save) { this.saves.delete(key); heroType = save.type; }
    if (!Object.hasOwn(HEROES, heroType)) heroType = 'karl';
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const d = HEROES[heroType];
    // Late joiners (no save) start at the average level, gold and kill credit of the heroes
    // already here; dead heroes count too, so joining a wiped party is not a fresh start.
    const peers = [...this.players.values()].map((q) => this.units.get(q.heroId)).filter(Boolean);
    const h = this.newUnit({
      kind: 'hero', type: heroType, team: 0, pid, slot, r: d.radius, range: d.range, proj: d.proj || null,
      str: d.str, agi: d.agi, int: d.int, level: 1, xp: 0, gold: 300, kills: 0, deaths: 0, part: 0,
      items: new Array(INV_SLOTS).fill(null), charges: new Array(INV_SLOTS).fill(0), abCd: new Array(AB_SLOTS).fill(0),
      respawnT: 0, tpCd: 0, potCd: 0, manaCd: 0, rageT: 0, hasteT: 0, faithT: 0, faithTick: 0, cdr: 0,
      order: null, castOrder: null, tomes: 0, tomeBuys: {}, lifesteal: 0, chain: null, relics: [], draft: null, draftsQueued: 0, mods: null, dealt: 0, baseSpeed: 0,
    });
    if (save) {
      for (const k of ['level', 'xp', 'str', 'agi', 'int', 'tomes', 'gold', 'kills', 'deaths']) h[k] = save[k];
      h.part = save.part ?? save.kills;
      h.tomeBuys = { ...save.tomeBuys };
      h.items = save.items.slice();
      h.charges = save.charges.slice();
      h.relics = (save.relics || []).slice();
      h.draft = save.draft ? save.draft.slice() : null;
      h.draftsQueued = save.draftsQueued || 0;
    } else if (peers.length) {
      const avg = (f) => Math.floor(peers.reduce((a, u) => a + f(u), 0) / peers.length);
      h.level = Math.max(1, avg((u) => u.level));
      h.gold = avg((u) => u.gold);
      h.part = avg((u) => u.part);
      const g = d.gain;
      h.str += g.str * (h.level - 1); h.agi += g.agi * (h.level - 1); h.int += g.int * (h.level - 1);
    }
    this.placeAtCastle(h);
    this.recalc(h, true);
    const p = { pid, name: String(name || 'Knight').slice(0, 16), slot, heroId: h.id, type: heroType, key, tab };
    this.players.set(pid, p);
    if (save) this.emit({ k: 'msg', key: 'msg.rejoined', p: { name: p.name, lvl: h.level } });
    else this.emit({ k: 'msg', key: 'msg.joined', p: { name: p.name } });
    this.rescaleParty();
    return p;
  }

  removePlayer(pid) {
    const p = this.players.get(pid);
    if (!p) return;
    // Mark dead first so in-flight timers ignore the departed hero.
    const h = this.units.get(p.heroId);
    if (h && p.key && !this.result) {
      this.saves.delete(p.key);
      this.saves.set(p.key, {
        type: h.type, level: h.level, xp: h.xp, str: h.str, agi: h.agi, int: h.int, tomes: h.tomes, tomeBuys: { ...h.tomeBuys },
        gold: h.gold, kills: h.kills, deaths: h.deaths, part: h.part, items: h.items.slice(), charges: h.charges.slice(),
        relics: h.relics.slice(), draft: h.draft ? h.draft.slice() : null, draftsQueued: h.draftsQueued,
      });
      while (this.saves.size > 32) this.saves.delete(this.saves.keys().next().value);
    }
    if (h) { h.dead = true; h.removed = true; h.gold = 0; }
    this.units.delete(p.heroId);
    this.players.delete(pid);
    this.emit({ k: 'msg', key: 'msg.left', p: { name: p.name } });
    this.rescaleParty();
  }

  heroOf(pid) {
    const p = this.players.get(pid);
    return p ? this.units.get(p.heroId) : null;
  }

  placeAtCastle(h) {
    // Spawn on an arc around the castle that leaves out the south-east, where the shop
    // building would hide the hero (shop pad at 45°, kept 40° clear on both sides).
    const gap = (40 / 180) * Math.PI;
    const a = Math.PI / 4 + gap + (h.slot / (MAX_PLAYERS - 1)) * (Math.PI * 2 - 2 * gap);
    h.x = CASTLE.x + Math.cos(a) * 7.5;
    h.y = CASTLE.y + Math.sin(a) * 7.5;
    h.zone = 'main';
  }

  // Item bonuses add up, but each further copy of the same item counts half as much as the
  // one before (1, 0.5, 0.25, ...), so stacking one item never beats a varied build.
  itemSum(h) {
    const s = { str: 0, agi: 0, int: 0, dmg: 0, armor: 0, hp: 0, hpRegen: 0, mpRegen: 0, speed: 0, atkSpeed: 0, lifesteal: 0, cdr: 0, range: 0, chain: null };
    const copies = {};
    for (const key of h.items) {
      if (!key) continue;
      const it = ITEMS[key];
      if (it.kind === 'potion') continue;
      const f = ITEM_STACK_FALLOFF ** (copies[key] || 0);
      copies[key] = (copies[key] || 0) + 1;
      for (const k of Object.keys(s)) if (k !== 'chain' && it[k]) s[k] += it[k] * f;
      if (it.chain && (!s.chain || it.chain.dmg > s.chain.dmg)) s.chain = it.chain;
    }
    return s;
  }

  recalc(h, fill = false) {
    const d = HEROES[h.type];
    const it = this.itemSum(h);
    const m = h.mods = sumMods(h.relics || [], this.mutators);
    const str = h.str + it.str, agi = h.agi + it.agi, int = h.int + it.int;
    h.tStr = str; h.tAgi = agi; h.tInt = int;
    const prim = { str, agi, int }[d.primary];
    const hpFrac = h.maxHp > 1 ? h.hp / h.maxHp : 1;
    const mpFrac = h.maxMp > 0 ? h.mp / h.maxMp : 1;
    h.maxHp = (150 + str * 20 + it.hp) * modMult(m, 'hp');
    h.maxMp = 60 + int * 12;
    h.hp = fill ? h.maxHp : Math.max(1, h.maxHp * hpFrac);
    h.mp = fill ? h.maxMp : h.maxMp * mpFrac;
    // Relic and mutator percentages are one additive pool per value (see relics.js).
    // d.dmgMult: per-hero balance knob (see HEROES); 1 when unset.
    h.dmg = (d.baseDmg + prim + it.dmg) * modMult(m, 'dmg') * (d.dmgMult || 1);
    h.armor = (1 + agi * 0.15 + it.armor + (d.armor || 0)) * modMult(m, 'armor');
    h.atkCd = Math.max(0.12, d.atkCd / modMult(m, 'atkSpeed', agi * 0.012 + it.atkSpeed));
    h.baseSpeed = Math.min(9, d.speed + it.speed);
    h.speed = Math.min(9, h.baseSpeed * modMult(m, 'speed'));
    h.hpRegen = 0.5 + str * 0.08 + it.hpRegen;
    h.mpRegen = (0.6 + int * 0.06 + it.mpRegen) * modMult(m, 'mpRegen');
    h.lifesteal = Math.max(0, Math.min(CAPS.lifesteal, it.lifesteal + modFlat(m, 'lifesteal')));
    h.cdr = Math.max(0, Math.min(CAPS.cdr, it.cdr + modFlat(m, 'cdr')));
    h.range = d.range * (1 + Math.min(ITEM_CAPS.range, it.range));
    h.chain = it.chain;
  }

  // ---------- helpers ----------

  emit(ev) {
    this.events.push(ev);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  after(t, fn) {
    this.timers.push({ t, fn });
  }

  heroCount() {
    return this.players.size || 1;
  }

  // Castle life and regeneration grow with the wave, the wall upgrades and the party size.
  // Growth from waves and walls is added to the current life; a party change keeps the percent.
  rescaleCastle() {
    const c = this.castle;
    if (!c || c.dead) return;
    const base = BUILDINGS.castle.hp + this.wallsHp + CASTLE_WAVE_HP * this.wave;
    const max = base * (1 + CASTLE_PARTY_HP * (this.heroCount() - 1));
    const frac = c.hp / c.maxHp;
    const gain = Math.max(0, max - c.maxHp);
    c.hp = this.castlePartyN === this.heroCount() ? Math.min(max, c.hp + gain) : max * frac;
    c.maxHp = max;
    c.hpRegen = 4 + CASTLE_WAVE_REGEN * this.wave;
    this.castlePartyN = this.heroCount();
  }

  // A hero joined or left: new spawns use the new party size, and enemies already on the
  // field are rescaled by the same ratio, keeping their remaining health in percent.
  rescaleParty() {
    const old = this.party, now = partyScale(this.heroCount());
    this.rescaleCastle();
    if (now.n === old.n) return;
    this.party = now;
    const hp = now.hp / old.hp, dmg = now.dmg / old.dmg, gold = now.reward / old.reward;
    for (const u of this.units.values()) {
      if (u.kind !== 'creep' || u.dead) continue;
      u.maxHp *= hp; u.hp *= hp; u.dmg *= dmg;
      u.gold = Math.round(u.gold * gold);
    }
  }

  alive(u) {
    return u && !u.dead && u.banish <= 0 && this.units.has(u.id);
  }

  isEnemy(a, b) {
    if (a.team !== b.team) return true;
    return a.kind === 'hero' && b.kind === 'hero' && a !== b && a.zone === 'duel' && b.zone === 'duel';
  }

  rebuildGrid() {
    this.grid.clear();
    for (const u of this.units.values()) {
      if (u.dead) continue;
      const key = Math.floor(u.x / CELL) * 1000 + Math.floor(u.y / CELL);
      let cell = this.grid.get(key);
      if (!cell) this.grid.set(key, (cell = []));
      cell.push(u);
    }
  }

  // Calls fn for every live unit within r of (x, y); building radius counts toward reach.
  query(x, y, r, fn) {
    // Last line of defence against bad input: never walk more than the world's cells.
    if (!(Math.abs(x) <= COORD_LIMIT && Math.abs(y) <= COORD_LIMIT && r >= 0 && r <= 200)) return;
    const reach = r + 5.5;
    const cx0 = Math.floor((x - reach) / CELL), cx1 = Math.floor((x + reach) / CELL);
    const cy0 = Math.floor((y - reach) / CELL), cy1 = Math.floor((y + reach) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const cell = this.grid.get(cx * 1000 + cy);
        if (!cell) continue;
        for (const u of cell) {
          if (u.dead || u.banish > 0) continue;
          if (Math.hypot(u.x - x, u.y - y) - u.r <= r) fn(u);
        }
      }
    }
  }

  // In the guild arena a hero's area damage only hits heroes they are dueling (an explicit
  // attack or single-target spell on each other), never a partner fighting the same boss.
  enemiesAround(src, x, y, r) {
    const out = [];
    this.query(x, y, r, (u) => {
      if (u.zone !== src.zone || !this.isEnemy(src, u) || u.kind === 'building') return;
      if (u.kind === 'hero' && src.kind === 'hero' && !src.duelIds?.has(u.id)) return;
      out.push(u);
    });
    return out;
  }

  markDuel(a, b) {
    if (a.kind !== 'hero' || b.kind !== 'hero' || a === b) return;
    (a.duelIds ||= new Set()).add(b.id);
    (b.duelIds ||= new Set()).add(a.id);
  }

  nearestEnemy(src, r, { heroes = true, buildings = true, passive = true } = {}) {
    let best = null, bestD = Infinity;
    this.query(src.x, src.y, r, (u) => {
      if (u.zone !== src.zone || !this.isEnemy(src, u)) return;
      if (u.kind === 'building' && !buildings) return;
      if (u.kind === 'hero' && !heroes) return;
      if (u.passive && !passive) return;
      if (src.kind === 'hero' && u.kind === 'hero') return; // PvP only by explicit order
      if (u.hiddenT > 0 && src.kind !== 'hero') return;
      let d = dist(src, u) - u.r;
      if (u.kind === 'building') d += 4; // prefer units over buildings
      if (d < bestD) { bestD = d; best = u; }
    });
    return best;
  }

  // ---------- combat ----------

  damage(src, tgt, amount, type = 'phys') {
    if (!tgt || tgt.dead || tgt.shield > 0 || tgt.banish > 0 || amount <= 0) return 0;
    let amt = amount;
    if (src && src.blessT > 0) amt *= this.blessMult(src, 'dmg');
    if (type === 'phys') amt *= armorMult(tgt.armor + tgt.armorBuff + tgt.auraArmor - tgt.armorDebuff);
    if (src && src.weakT > 0) amt *= src.weakF;
    if (tgt.vulnT > 0) amt *= tgt.vulnF;
    if (tgt.dmgRedT > 0) amt *= tgt.dmgRedF;
    if (tgt.loveT > 0) { amt *= 1.5; tgt.loveDmg += amt; }
    if (tgt.kind === 'hero') amt *= modMult(tgt.mods, 'dmgTaken');
    if (tgt.absorb > 0) {
      const soak = Math.min(tgt.absorb, amt);
      tgt.absorb -= soak; amt -= soak;
      if (amt <= 0) return 0;
    }
    if (tgt.fluffT > 0 && src && src.kind !== 'building') this.slow(src, 0.6, 1.5);
    if (tgt.undyingT > 0) amt = Math.min(amt, Math.max(0, tgt.hp - 1));
    // Pitchforks barely scratch stone walls; siege engines are what threaten buildings.
    if (tgt.kind === 'building' && src && src.kind === 'creep' && !src.siege) amt *= 0.5;
    tgt.hp -= amt;
    if (src && src.kind === 'hero') src.dealt += Math.min(amt, amt + tgt.hp);
    // A heavy blow on a hero (a sixth of its life or more) gets its own sound, twice a second at most.
    if (tgt.kind === 'hero' && amt >= tgt.maxHp / 6 && !(this.time - (tgt.hurtT ?? -1) < 0.5)) {
      tgt.hurtT = this.time;
      this.emit({ k: 'hurt', pid: tgt.pid });
    }
    // Plastic grail: part of the damage taken comes back as gold, at most GRAIL_GOLD_PER_SEC
    // per second (a cap per hit paid out a fortune while tanking crowds).
    if (tgt.kind === 'hero' && tgt.relics.length) {
      const g = relicFlag(tgt.relics, 'dmgToGold');
      if (g > 0) {
        if (!(this.time - (tgt.grailT ?? -1) < 1)) { tgt.grailT = this.time; tgt.grailGot = 0; }
        const got = Math.min(GRAIL_GOLD_PER_SEC - tgt.grailGot, amt * g);
        if (got > 0) { tgt.gold += got; tgt.grailGot += got; }
      }
    }
    // Throttled so a siege on the walls is one alarm, not hundreds of events.
    if (tgt === this.castle && this.time - this.castleHitT > 0.7) {
      this.castleHitT = this.time;
      this.emit({ k: 'castleHit', x: r1(tgt.x), y: r1(tgt.y), hp: r2(tgt.hp / tgt.maxHp) });
    }
    // Life steal works on normal attacks only (the hit and its cleave), never on abilities.
    const steal = src && src.kind === 'hero' && this.attackHit ? src.lifesteal + (src.rageT > 0 ? 0.3 : 0) : 0;
    if (steal > 0 && type === 'phys' && !src.dead) {
      this.healUnit(null, src, amt * steal, false);
    }
    if (tgt.kind === 'creep' && src && tgt.passive && tgt.type !== 'chicken') tgt.target = src.id;
    // Bosses turn on whoever hurts them, even from beyond their acquire range.
    if (tgt.boss && src && src.kind === 'hero' && !this.validTarget(tgt, tgt.target)) tgt.target = src.id;
    // Hitting one camp creep wakes its whole pack.
    if (tgt.camp && src && src.kind === 'hero') {
      const camp = this.camps.find((k) => k.key === tgt.camp);
      for (const id of camp.ids) {
        const m = this.units.get(id);
        if (m && !m.dead && !this.validTarget(m, m.target)) { m.target = src.id; m.returning = false; }
      }
    }
    if (tgt.hp <= 0) this.kill(tgt, src);
    return amt;
  }

  attack(u, tgt) {
    // Karl's rage and Robin's leap speed up attacks for a while.
    u.atkT = u.atkCd * (u.rageT > 0 ? 0.6 : u.hasteT > 0 ? 0.55 : 1) * (u.atkBuffT > 0 ? u.atkBuffF : 1)
      * (u.bossRageT > 0 ? 0.65 : 1) / this.blessMult(u, 'atkSpeed');
    u.atkAnim = Math.min(0.35, u.atkCd * 0.6);
    u.facing = (tgt.x - tgt.y) - (u.x - u.y) >= 0 ? 1 : -1;
    let dmg = u.dmg;
    if (u.rageT > 0) dmg *= 1.6;
    if (u.bossRageT > 0) dmg *= 1.4;
    // The ambush crit only counts while still hidden; the squeaky duck relic gives it away.
    if (u.ambush) {
      if (u.hiddenT > 0 && !(u.relics && relicFlag(u.relics, 'noAmbush'))) dmg *= u.ambush;
      u.ambush = 0; u.hiddenT = 0;
    }
    // Cursed or blinded units often swing at thin air.
    if (u.missT > 0 && this.rng() < u.missP) { u.atkAnim = Math.min(0.35, u.atkCd * 0.6); return; }
    if (u.kind === 'building') dmg *= this.castleDmgMult * (1 + this.wave * 0.12);
    if (u.proj) {
      const speed = u.proj === 'boulder' ? 9 : 20;
      const travel = Math.min(0.9, dist(u, tgt) / speed);
      this.emit({ k: 'proj', p: u.proj, x: r1(u.x), y: r1(u.y), tx: r1(tgt.x), ty: r1(tgt.y), d: r2(travel), tid: tgt.id, src: u.type });
      this.after(travel, () => {
        if (!tgt.dead) this.hit(u, tgt, dmg);
      });
    } else {
      if (u.kind === 'hero') this.emit({ k: 'swing', src: u.type, x: r1(u.x), y: r1(u.y) });
      this.hit(u, tgt, dmg);
    }
  }

  hit(u, tgt, dmg) {
    this.attackHit = true;
    try { this.attackSwing(u, tgt, dmg); } finally { this.attackHit = false; }
    if (u.kind === 'hero' && u.chain && this.rng() < u.chain.chance && !u.dead) this.chainLightning(u, tgt, u.chain);
  }

  attackSwing(u, tgt, dmg) {
    this.damage(u, tgt, dmg, 'phys');
    // Heroes cleave: hero siege is about mowing down crowds.
    // Melee heroes swing wider and harder: they have to walk into the crowd to hit at all.
    if (u.kind === 'hero') {
      const melee = !u.proj;
      for (const e of this.enemiesAround(u, tgt.x, tgt.y, melee ? 2.8 : 2.2)) {
        if (e !== tgt && e.kind !== 'hero') this.damage(u, e, dmg * (melee ? 0.7 : 0.4), 'phys');
      }
    }
  }

  chainLightning(u, first, chain) {
    const hitSet = new Set();
    let cur = first;
    const pts = [[r1(u.x), r1(u.y)]];
    const dmg = chain.dmg + u.dmg * 0.5;
    for (let i = 0; i < chain.jumps && cur; i++) {
      hitSet.add(cur.id);
      pts.push([r1(cur.x), r1(cur.y)]);
      this.damage(u, cur, dmg, 'magic');
      let next = null, bd = Infinity;
      for (const e of this.enemiesAround(u, cur.x, cur.y, 5)) {
        if (hitSet.has(e.id)) continue;
        const d = dist(cur, e);
        if (d < bd) { bd = d; next = e; }
      }
      cur = next;
    }
    this.emit({ k: 'fx', n: 'chain', pts });
  }

  kill(u, src) {
    if (u.dead) return;
    u.dead = true;
    u.hp = 0;
    this.emit({ k: 'death', ty: u.type, x: r1(u.x), y: r1(u.y), id: u.id });

    if (u.kind === 'hero') {
      u.respawnT = Math.min(30, 4 + u.level * 0.4) * (1 + mutatorValue(this.mutators, 'respawn'));
      u.faithT = 0; u.rageT = 0; u.hasteT = 0; u.greedT = 0;
      for (const k of STATUS_TIMERS) u[k] = 0;
      u.absorb = 0; u.poisonDps = 0; u.loveT = 0;
      u.deaths++;
      u.order = null; u.castOrder = null; u.target = 0;
      const p = this.players.get(u.pid);
      if (src && src.kind === 'hero') {
        const take = Math.min(DUEL_BOUNTY, Math.floor(u.gold));
        u.gold -= take; src.gold += take;
        const sp = this.players.get(src.pid);
        this.emit({ k: 'msg', key: 'msg.duelWin', p: { a: sp?.name, b: p?.name } });
      } else {
        this.emit({ k: 'msg', key: 'msg.heroDied', p: { name: p?.name } });
      }
      return;
    }

    if (u.kind === 'building') {
      if (u === this.castle) {
        this.result = 'defeat';
        this.emit({ k: 'end', res: 'defeat' });
      } else {
        this.emit({ k: 'msg', key: 'msg.barracksDown', p: { lane: LANES[u.lane].key } });
        if (src && src.kind === 'hero') src.gold += 1500;
        if (this.barracks.every((b) => b.dead)) this.startFinalWave();
      }
      return;
    }

    // creep
    this.totalKills++;
    const killer = src && src.kind === 'hero' && !src.removed ? src : null;
    if (killer) {
      killer.kills++;
      const greedy = this.greedBonus(killer);
      const bounty = Math.round(u.gold * modMult(killer.mods, 'gold', greedy - 1));
      killer.gold += bounty;
      this.emit({ k: 'gold', pid: killer.pid, x: r1(u.x), y: r1(u.y), v: bounty });
      for (const p of this.players.values()) {
        if (p.pid === killer.pid) continue;
        const h = this.units.get(p.heroId);
        if (h) h.gold += Math.round(u.gold * 0.15 * modMult(h.mods, 'gold'));
      }
    }
    if (u.taxMark) {
      const marker = this.units.get(u.taxMark);
      if (marker) {
        const bonus = u.boss ? Math.min(TAX_BOSS_CAP, u.gold * 3 + 25) : u.gold * 3 + 25;
        marker.gold += bonus;
        this.emit({ k: 'gold', pid: marker.pid, x: r1(u.x), y: r1(u.y), v: bonus, tax: 1 });
      }
    }
    const near = [];
    for (const p of this.players.values()) {
      const h = this.units.get(p.heroId);
      if (h && !h.dead && h.zone === u.zone && dist(h, u) < 20) near.push(h);
    }
    if (near.length) {
      const share = u.xp / Math.sqrt(near.length);
      for (const h of near) this.giveXp(h, share);
    }
    // Kill credit for the arena unlocks: every hero who fought nearby, so supporters and
    // heroes who rarely land the last hit unlock with their group.
    if (killer && !near.includes(killer)) near.push(killer);
    for (const h of near) this.addPart(h);

    if (u.boss) this.onBossKilled(u, killer);
    if (u.camp && this.camps.some((c) => c.trollId === u.id)) this.onTrollKilled(killer);
  }

  // Kill credit for the arena unlocks (own kills always count).
  credit(h) {
    return Math.max(h.part || 0, h.kills || 0);
  }

  addPart(h) {
    h.part++;
    for (const z of ['farm', 'duel']) {
      if (h.part === UNLOCK_KILLS[z]) {
        this.emit({ k: 'msg', key: z === 'farm' ? 'msg.unlockFarm' : 'msg.unlockDuel', pid: h.pid, p: {} });
        this.emit({ k: 'unlock', pid: h.pid, z });
      }
    }
  }

  giveXp(h, amount) {
    h.xp += amount * modMult(h.mods, 'xp');
    let leveled = false;
    while (h.xp >= xpToNext(h.level)) {
      h.xp -= xpToNext(h.level);
      this.levelUp(h);
      leveled = true;
    }
    if (leveled) this.emit({ k: 'fx', n: 'level', x: r1(h.x), y: r1(h.y), id: h.id });
  }

  levelUp(h) {
    const g = HEROES[h.type].gain;
    h.level++;
    h.str += g.str; h.agi += g.agi; h.int += g.int;
    this.recalc(h);
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.25);
  }

  onBossKilled(u, killer) {
    this.emit({ k: 'msg', key: 'msg.bossDown', p: { boss: u.type } });
    this.offerRelics();
    if (u.id === this.guildBossId) onGuildBossKilled(this);
    if (u.artifact) {
      if (killer) {
        // Roll among the artifacts the killer does not carry yet (all four owned: any).
        const fresh = ARTIFACTS.filter((a) => !killer.items.includes(a));
        const pool = fresh.length ? fresh : ARTIFACTS;
        const art = pool[Math.floor(this.rng() * pool.length)];
        const slot = killer.items.indexOf(null);
        const name = this.players.get(killer.pid)?.name;
        this.artifactWon = true;
        if (slot >= 0) {
          killer.items[slot] = art;
          this.recalc(killer);
          this.emit({ k: 'msg', key: 'msg.artifact', p: { name, item: art } });
        } else {
          killer.gold += ARTIFACT_FULL_GOLD;
          this.emit({ k: 'msg', key: 'msg.artifactFull', p: { name, item: art, gold: ARTIFACT_FULL_GOLD } });
          this.emit({ k: 'gold', pid: killer.pid, x: r1(killer.x), y: r1(killer.y), v: ARTIFACT_FULL_GOLD });
        }
      }
      return;
    }
    if (u.id === this.stageBossId) {
      this.stageBossId = 0;
      if (u.type === 'blackKnight') {
        this.result = 'victory';
        this.emit({ k: 'end', res: 'victory' });
        return;
      }
      const from = GARDEN_BOSSES[this.stage].zone;
      this.stage++;
      const to = GARDEN_BOSSES[this.stage].zone;
      this.emit({ k: 'msg', key: 'msg.gardenCleared', p: { next: to } });
      this.after(4, () => {
        for (const p of this.players.values()) {
          const h = this.units.get(p.heroId);
          if (h && !h.dead && h.zone === from) this.teleport(h, to);
        }
      });
    }
  }

  // ---------- waves ----------

  waveComposition(n) {
    const f = 0.5 * this.party.spawn * this.diff.spawn;
    const c = [];
    const add = (type, k) => { for (let i = 0; i < Math.max(0, Math.round(k)); i++) c.push(type); };
    add('peasant', (3 + n * 0.3) * f);
    if (n >= 2) add('rat', (1 + n * 0.2) * f);
    if (n >= 4) add('monk', (1 + n * 0.12) * f);
    if (n >= 6) add('landsknecht', (1 + (n - 6) * 0.15) * f);
    if (n >= 10) add('raubritter', (1 + (n - 10) * 0.1) * f);
    if (this.siegeWave(n, 'catapult')) add('catapult', 1 + Math.floor(n / 15));
    if (this.siegeWave(n, 'oxram')) add('oxram', 1 + Math.floor(n / 20));
    return c;
  }

  // Siege engines never come with a wave boss, and catapults and rams never in the same wave:
  // a ram that would share a catapult wave comes one wave later instead.
  siegeWave(n, type) {
    const boss = (k) => k % 10 === 0;
    const cat = (k) => k >= 5 && k % 3 === 2 && !boss(k);
    if (type === 'catapult') return cat(n);
    const ram = (k) => k >= 8 && k % 4 === 0 && !boss(k);
    return (ram(n) && !cat(n)) || (ram(n - 1) && cat(n - 1) && !cat(n) && !boss(n));
  }

  creepScale(n, extra = 1) {
    return {
      hpMult: waveHpMult(n) * this.diff.hp * extra,
      dmgMult: waveDmgMult(n) * this.diff.dmg * extra,
      goldMult: (1 + 0.06 * (n - 1)) * this.diff.gold,
      xpMult: 1 + 0.08 * (n - 1),
    };
  }

  spawnWave(n) {
    this.emit({ k: 'msg', key: 'msg.wave', p: { n } });
    const comp = this.waveComposition(n);
    const scale = this.creepScale(n);
    const liveLanes = this.barracks.filter((b) => !b.dead).map((b) => b.lane);
    // Small groups face siege engines on fewer lanes at a time.
    const siegeLanes = Math.min(liveLanes.length, 1 + Math.floor(this.heroCount() / 2));
    liveLanes.forEach((lane, li) => {
      const L = liveLanes.length;
      const hasSiege = (((li - n) % L) + L) % L < siegeLanes;
      comp.forEach((type, i) => {
        if (CREEPS[type].siege && !hasSiege) return;
        this.spawnQueue.push({ t: i * 0.18, type, lane, scale });
      });
    });
    if (n % 10 === 0 && liveLanes.length) {
      const lane = liveLanes[(n / 10) % liveLanes.length];
      const type = (n / 10) % 2 === 1 ? 'barbarossa' : 'johann';
      const scale = this.creepScale(n, 0.4);
      scale.hpMult *= WAVE_BOSS_HP / CREEPS[type].hp;
      this.spawnQueue.push({ t: 2, type, lane, scale, boss: true });
      this.emit({ k: 'msg', key: 'msg.bossWave', p: { boss: type, lane: LANES[lane].key } });
    }
  }

  startFinalWave() {
    if (this.finalWave !== 'none') return;
    this.finalWave = 'active';
    this.emit({ k: 'msg', key: 'msg.finalWave', p: {} });
    const n = this.wave + 2;
    const scale = this.creepScale(n);
    const pack = [
      ...Array(8).fill('raubritter'), ...Array(8).fill('landsknecht'), ...Array(6).fill('monk'),
      ...Array(2).fill('oxram'), 'catapult',
    ];
    const size = Math.round(pack.length * this.party.spawn);
    LANES.forEach((_, lane) => {
      for (let i = 0; i < size; i++) this.spawnQueue.push({ t: 15 + i * 0.25, type: pack[i % pack.length], lane, scale });
      const boss = lane % 2 ? 'johann' : 'barbarossa';
      this.spawnQueue.push({ t: 18, type: boss, lane, scale: this.creepScale(n, 0.8) });
    });
  }

  updateWaves(dt) {
    if (this.finalWave === 'none') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.wave++;
        this.waveTimer = WAVE_INTERVAL;
        this.rescaleCastle();
        this.spawnWave(this.wave);
      }
    }
    if (this.spawnQueue.length) {
      let creepCount = 0;
      for (const u of this.units.values()) if (u.kind === 'creep' && !u.dead && !u.neutral) creepCount++;
      for (let i = this.spawnQueue.length - 1; i >= 0; i--) {
        const s = this.spawnQueue[i];
        s.t -= dt;
        if (s.t > 0) continue;
        this.spawnQueue.splice(i, 1);
        if (creepCount >= MAX_CREEPS && !CREEPS[s.type].boss) continue;
        const start = LANES[s.lane].path[0];
        const c = this.spawnCreep(s.type, start.x + (this.rng() - 0.5) * 3, start.y + (this.rng() - 0.5) * 3, 'main', { ...s.scale, lane: s.lane });
        c.wp = 1;
        creepCount++;
      }
    }
    this.updateCamps(dt);
    if (this.finalWave === 'active' && !this.spawnQueue.length) {
      let any = false;
      for (const u of this.units.values()) {
        if (u.kind === 'creep' && !u.dead && u.zone === 'main' && !u.neutral) { any = true; break; }
      }
      if (!any) {
        this.finalWave = 'done';
        this.portalOpen = true;
        this.emit({ k: 'msg', key: 'msg.portalOpen', p: {} });
      }
    }
  }

  updateArenas(dt) {
    const heroesIn = (zone) => {
      for (const p of this.players.values()) {
        const h = this.units.get(p.heroId);
        if (h && !h.dead && h.zone === zone) return true;
      }
      return false;
    };

    // Farm arena keeps a herd of animals topped up while someone is farming.
    this.farmTimer -= dt;
    if (heroesIn('farm')) updateFarmBoss(this, dt);
    if (this.farmTimer <= 0 && heroesIn('farm')) {
      this.farmTimer = 0.5;
      let n = 0;
      for (const u of this.units.values()) if (!u.dead && u.zone === 'farm' && u.kind === 'creep') n++;
      if (n < 26) {
        const r = this.rng();
        const type = r < 0.5 ? 'chicken' : r < 0.8 ? 'goose' : 'pig';
        const z = ZONES.farm;
        const a = this.rng() * Math.PI * 2, rr = this.rng() * (z.r - 2);
        const w = Math.max(1, this.wave);
        this.spawnCreep(type, z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr, 'farm', {
          hpMult: (1 + 0.12 * w) * this.diff.hp, dmgMult: 1 + 0.06 * w, goldMult: 1 + 0.05 * w, xpMult: 1 + 0.08 * w,
        });
      }
    }

    if (heroesIn('duel')) updateGuildChain(this, dt);

    if (this.portalOpen && !this.stageBossId && this.stage < GARDEN_BOSSES.length) {
      const g = GARDEN_BOSSES[this.stage];
      if (heroesIn(g.zone)) this.spawnGardenBoss();
    }
  }

  spawnGardenBoss() {
    const g = GARDEN_BOSSES[this.stage];
    const c = zoneCenter(g.zone);
    const b = this.spawnCreep(g.type, c.x, c.y - 4, g.zone, { hpMult: g.hpMult * this.diff.hp, dmgMult: g.dmgMult * this.diff.dmg });
    this.stageBossId = b.id;
    const minion = g.type === 'blackKnight' ? 'raubritter' : 'landsknecht';
    const ms = this.creepScale(Math.max(20, this.wave + 10 + this.stage * 5));
    for (let i = 0; i < 6 + this.stage * 2; i++) {
      const a = (i / (6 + this.stage * 2)) * Math.PI * 2;
      this.spawnCreep(minion, c.x + Math.cos(a) * 6, c.y + Math.sin(a) * 6, g.zone, ms);
    }
    this.emit({ k: 'bark', id: b.id, key: `bark.${g.type}.intro` });
  }

  // ---------- per-unit AI ----------

  moveToward(u, tx, ty, dt) {
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) return true;
    if (u.rootT > 0) return false;
    const step = Math.min(d, this.moveSpeed(u) * dt);
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
    u.moving = true;
    u.facing = dx - dy >= 0 ? 1 : -1;
    clampToZone(u.zone, u);
    return d - step < 0.05;
  }

  engage(u, tgt, dt) {
    const gap = dist(u, tgt) - u.r - tgt.r;
    if (gap <= u.range) {
      if (u.atkT <= 0 && !(u.disarmT > 0)) this.attack(u, tgt);
      return;
    }
    this.moveToward(u, tgt.x, tgt.y, dt);
  }

  validTarget(u, id) {
    const t = id && this.units.get(id);
    if (!t || t.dead || t.banish > 0 || t.zone !== u.zone || !this.isEnemy(u, t)) return null;
    if (t.hiddenT > 0 && u.kind !== 'hero') return null;
    return t;
  }

  updateHero(h, dt) {
    if (h.dead) {
      h.respawnT -= dt;
      if (h.respawnT <= 0) {
        h.dead = false;
        this.placeAtCastle(h);
        h.hp = h.maxHp; h.mp = h.maxMp;
        this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
      }
      return;
    }
    h.hp = Math.min(h.maxHp, h.hp + (h.hpRegen + h.auraRegen) * dt);
    h.mp = Math.min(h.maxMp, h.mp + h.mpRegen * dt);
    for (let i = 0; i < AB_SLOTS; i++) h.abCd[i] = Math.max(0, h.abCd[i] - dt);
    h.tpCd = Math.max(0, h.tpCd - dt);
    h.potCd = Math.max(0, h.potCd - dt);
    h.manaCd = Math.max(0, (h.manaCd || 0) - dt);
    h.rageT = Math.max(0, h.rageT - dt);
    h.hasteT = Math.max(0, h.hasteT - dt);
    if (h.faithT > 0) this.faithPulse(h, dt);
    if (h.stun > 0) return;
    if (h.fearT > 0) { this.flee(h, dt); return; }

    if (h.castOrder) {
      const co = h.castOrder;
      const ab = ABILITIES[HEROES[h.type].abilities[co.slot]];
      let tx = co.x, ty = co.y;
      if (ab.target === 'unit') {
        const t = this.validTarget(h, co.id);
        if (!t) { h.castOrder = null; return; }
        tx = t.x; ty = t.y;
      }
      const d = Math.hypot(tx - h.x, ty - h.y);
      if (d <= (ab.range || 0) + 0.5) {
        h.castOrder = null;
        this.castNow(h, co.slot, tx, ty, co.id);
      } else {
        this.moveToward(h, tx, ty, dt);
      }
      return;
    }

    const o = h.order;
    if (o && o.k === 'move') {
      if (this.moveToward(h, o.x, o.y, dt)) h.order = null;
      return;
    }
    if (o && o.k === 'attack') {
      const t = this.validTarget(h, o.id);
      if (!t) h.order = null;
      else { this.engage(h, t, dt); return; }
    }
    let t = this.validTarget(h, h.target);
    if (t && dist(h, t) > 9 + t.r) t = null;
    if (!t) t = this.nearestEnemy(h, 7);
    h.target = t ? t.id : 0;
    if (t) this.engage(h, t, dt);
  }

  updateCreep(c, dt) {
    if (c.stun > 0) return;
    if (c.fearT > 0) { this.flee(c, dt); return; }
    if (c.camp) { this.updateCampCreep(c, dt); return; }
    if (c.boss) bossMechanics(this, c, dt);

    if (c.passive && !c.target) {
      c.wanderT -= dt;
      if (c.wanderT <= 0) {
        c.wanderT = 2 + this.rng() * 3;
        c.wx = c.x + (this.rng() - 0.5) * 8;
        c.wy = c.y + (this.rng() - 0.5) * 8;
        clampToZone(c.zone, { x: c.wx, y: c.wy });
      }
      const old = c.speed;
      c.speed = old * 0.4;
      this.moveToward(c, c.wx, c.wy, dt);
      c.speed = old;
      return;
    }

    let t = null;
    if (c.taunt > 0) t = this.validTarget(c, c.tauntId);
    if (!t && c.siege && c.zone === 'main') t = this.castle.dead ? null : this.castle;
    if (!t) {
      t = this.validTarget(c, c.target);
      const leash = c.boss ? 22 : 9;
      if (t && dist(c, t) - t.r > leash) t = null;
    }
    if (!t) {
      const acquire = c.artifact ? 11 : c.zone === 'main' ? (c.boss ? 8 : 5.5) : c.zone === 'farm' || c.zone === 'duel' ? 7 : 22;
      t = this.nearestEnemy(c, acquire);
    }
    c.target = t ? t.id : 0;
    if (t) { this.engage(c, t, dt); return; }

    if (c.artifact) { this.patrol(c, dt); return; }

    if (c.zone === 'main' && c.lane >= 0) {
      const path = LANES[c.lane].path;
      if (c.wp < path.length) {
        const p = path[c.wp];
        if (this.moveToward(c, p.x, p.y, dt) || Math.hypot(p.x - c.x, p.y - c.y) < 1.2) c.wp++;
      } else if (!this.castle.dead) {
        this.engage(c, this.castle, dt);
      }
    }
  }

  // Neutral camps refill one creep at a time at the campfire, up to the camp's cap. A camp
  // that was wiped out rests a while first, so farming one camp nonstop is not the best play.
  // Clearing a full camp blesses the heroes nearby; the cave troll wakes on a fixed timer.
  updateCamps(dt) {
    const w = Math.max(1, this.wave);
    const extra = 1 + CAMP_PARTY_HP * (this.players.size - 1);
    const mult = () => ({
      hpMult: (1 + 0.15 * w) * this.diff.hp * extra, dmgMult: 1 + 0.08 * w, goldMult: 1 + 0.05 * w, xpMult: 1 + 0.07 * w,
    });
    for (const c of this.camps) {
      c.ids = c.ids.filter((id) => { const u = this.units.get(id); return u && !u.dead; });
      if (!c.ids.length && c.had) {
        if (c.full) { this.blessCamp(c); this.campCleared = true; }
        c.had = false; c.full = false; c.rest = true; c.t = CAMP_REST;
      }
      if (c.leader && this.units.has(c.trollId) && !this.units.get(c.trollId).dead) c.trollT = TROLL_INTERVAL;
      else if (c.leader && (c.trollT -= dt) <= 0) {
        c.trollT = TROLL_INTERVAL;
        const u = this.spawnCreep(c.leader, c.x, c.y, 'main', mult());
        this.joinCamp(c, u);
        c.trollId = u.id;
        this.emit({ k: 'msg', key: 'msg.trollAwake' });
      }
      c.t -= dt;
      if (c.t > 0 || c.ids.length >= c.cap) continue;
      c.t = CAMP_SPAWN_MIN + this.rng() * (CAMP_SPAWN_MAX - CAMP_SPAWN_MIN);
      const type = c.mix[Math.floor(this.rng() * c.mix.length)];
      const a = this.rng() * Math.PI * 2, rr = 0.8 + this.rng() * 1.5;
      this.joinCamp(c, this.spawnCreep(type, c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr, 'main', mult()));
      if (c.ids.length >= c.cap) c.full = true;
    }
  }

  joinCamp(c, u) {
    u.camp = c.key;
    u.homeX = c.x; u.homeY = c.y;
    c.ids.push(u.id);
    c.had = true;
    c.rest = false;
  }

  // Every living hero close to a camp when its last member falls gets the camp's blessing.
  blessCamp(c) {
    const time = c.small ? BLESS_TIME_SMALL : BLESS_TIME;
    const power = Math.pow(this.players.size, -BLESS_PARTY);
    for (const p of this.players.values()) {
      const h = this.units.get(p.heroId);
      if (!h || h.dead || h.zone !== 'main' || Math.hypot(h.x - c.x, h.y - c.y) > c.r + CAMP_LEASH + 2) continue;
      h.blessK = c.bless; h.blessT = time; h.blessP = power;
      this.emit({ k: 'msg', key: 'msg.blessed', p: { name: p.name, bless: c.bless } });
      this.emit({ k: 'fx', n: 'level', x: r1(h.x), y: r1(h.y), id: h.id });
    }
  }

  // Factor of a unit's camp blessing on one value (1 without a blessing for it).
  blessMult(u, key) {
    if (!(u.blessT > 0)) return 1;
    const v = CAMP_BLESS[u.blessK][key];
    return v ? 1 + (v - 1) * (u.blessP ?? 1) : 1;
  }

  // The cave troll drops a relic draft for its killer, or healing potions once the relics are full.
  onTrollKilled(killer) {
    this.campCleared = true;
    if (!killer) return;
    const name = this.players.get(killer.pid)?.name;
    if (killer.relics.length + (killer.draft ? 1 : 0) + killer.draftsQueued < MAX_RELICS) {
      killer.draftsQueued++;
      this.nextDraft(killer);
      this.emit({ k: 'msg', key: 'msg.trollRelic', p: { name } });
      return;
    }
    // A potion stack with room for all five, else an empty slot, else gold.
    const stack = ITEMS.potHealth.stack;
    let free = killer.items.findIndex((k, i) => k === 'potHealth' && killer.charges[i] + 5 <= stack);
    if (free < 0) free = killer.items.indexOf(null);
    if (free >= 0) {
      killer.charges[free] = (killer.items[free] === 'potHealth' ? killer.charges[free] : 0) + 5;
      killer.items[free] = 'potHealth';
      this.emit({ k: 'msg', key: 'msg.trollPotions', p: { name } });
    } else {
      killer.gold += 300;
      this.emit({ k: 'msg', key: 'msg.trollGold', p: { name } });
    }
  }

  // Camp creeps: idle by the fire, fight back as a pack, give up the chase and walk home.
  updateCampCreep(c, dt) {
    const camp = this.camps.find((k) => k.key === c.camp);
    let t = this.validTarget(c, c.target);
    const away = Math.hypot(c.x - camp.x, c.y - camp.y);
    if (t && (away > camp.r + CAMP_LEASH || Math.hypot(t.x - camp.x, t.y - camp.y) > camp.r + CAMP_LEASH + 2)) t = null;
    if (!t && !c.returning) t = this.nearestEnemy(c, CAMP_AGGRO, { buildings: false });
    c.target = t ? t.id : 0;
    if (t) { this.engage(c, t, dt); return; }
    if (away > camp.r) {
      c.returning = true;
      c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.1 * dt);
      this.moveToward(c, camp.x, camp.y, dt);
      return;
    }
    c.returning = false;
    this.patrolCamp(c, camp, dt);
  }

  patrolCamp(c, camp, dt) {
    c.wanderT -= dt;
    if (c.wanderT <= 0) {
      c.wanderT = 3 + this.rng() * 4;
      const a = this.rng() * Math.PI * 2, r = 1 + this.rng() * (camp.r - 1.5);
      c.wx = camp.x + Math.cos(a) * r; c.wy = camp.y + Math.sin(a) * r;
    }
    if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.02 * dt);
    const old = c.speed;
    c.speed = old * 0.3;
    this.moveToward(c, c.wx, c.wy, dt);
    c.speed = old;
  }

  // Arena bosses guard their spot: walk back after a chase, then pace around it slowly.
  patrol(c, dt) {
    const away = Math.hypot(c.x - c.homeX, c.y - c.homeY);
    if (away > 4) {
      if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.02 * dt);
      this.moveToward(c, c.homeX, c.homeY, dt);
      return;
    }
    c.wanderT -= dt;
    if (c.wanderT <= 0) {
      c.wanderT = 3 + this.rng() * 3;
      const a = this.rng() * Math.PI * 2, r = 1 + this.rng() * 2.5;
      const p = clampToZone(c.zone, { x: c.homeX + Math.cos(a) * r, y: c.homeY + Math.sin(a) * r });
      c.wx = p.x; c.wy = p.y;
    }
    const old = c.speed;
    c.speed = old * 0.35;
    this.moveToward(c, c.wx, c.wy, dt);
    c.speed = old;
  }

  updateCastle(c, dt) {
    if (c.dead) return;
    c.hp = Math.min(c.maxHp, c.hp + c.hpRegen * dt);
    if (c.atkT > 0) return;
    // Several archers on the walls: one arrow each at the closest enemies.
    const shots = BUILDINGS.castle.volley + Math.floor(this.wave / 5) + (this.heroCount() - 1);
    const foes = this.enemiesAround(c, c.x, c.y, c.range + c.r)
      .map((e) => [dist(c, e) - (e.siege ? 20 : 0), e]).sort((a, b) => a[0] - b[0]).slice(0, shots);
    for (const [, e] of foes) this.attack(c, e);
  }

  // Jeanne's passive aura is recomputed every tick so it ends as soon as she leaves.
  applyAuras() {
    for (const u of this.units.values()) { u.auraArmor = 0; u.auraRegen = 0; }
    for (const p of this.players.values()) {
      const j = this.units.get(p.heroId);
      if (!j || j.dead || j.type !== 'jeanne') continue;
      const armor = 4 + j.tStr * 0.03, regen = 2 + j.tStr * 0.04;
      this.query(j.x, j.y, ABILITIES.holyAura.radius, (u) => {
        if (u.team !== 0 || u.zone !== j.zone) return;
        u.auraArmor = Math.max(u.auraArmor, armor);
        u.auraRegen = Math.max(u.auraRegen, regen);
      });
    }
  }

  separate() {
    for (const cell of this.grid.values()) {
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i];
        if (a.kind === 'building') continue;
        for (let j = i + 1; j < cell.length; j++) {
          const b = cell[j];
          if (b.kind === 'building' || a.zone !== b.zone) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const min = (a.r + b.r) * 0.85;
          if (d >= min) continue;
          const push = (min - d) * 0.25;
          const nx = dx / d, ny = dy / d;
          const wa = a.boss ? 0.1 : 1, wb = b.boss ? 0.1 : 1;
          a.x -= nx * push * wa; a.y -= ny * push * wa;
          b.x += nx * push * wb; b.y += ny * push * wb;
        }
      }
    }
    // Keep everyone out of building footprints.
    const blockers = [this.castle, ...this.barracks];
    for (const u of this.units.values()) {
      if (u.kind === 'building' || u.dead || u.zone !== 'main') continue;
      for (const b of blockers) {
        const dx = u.x - b.x, dy = u.y - b.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const min = b.r * 0.9 + u.r;
        if (d < min) { u.x = b.x + (dx / d) * min; u.y = b.y + (dy / d) * min; }
      }
    }
  }

  // ---------- abilities ----------

  requestCast(h, slot, x, y, id) {
    if (h.dead || h.stun > 0) return;
    const key = HEROES[h.type].abilities[slot];
    const ab = key && this.heroAbility(h, key);
    if (!ab || ab.passive || h.abCd[slot] > 0 || h.mp < ab.mana) return;
    if (ab.gold && h.gold < ab.gold) { this.emit({ k: 'err', pid: h.pid, key: 'err.gold' }); return; }
    if (ab.target === 'self') { this.castNow(h, slot, h.x, h.y, 0); return; }
    if (ab.target === 'unit') {
      let t = this.validTarget(h, id);
      if (!t) {
        ({ x, y } = clampToZone(h.zone, { x, y }));
        let bd = 3;
        for (const e of this.enemiesAround(h, x, y, 3)) {
          const d = Math.hypot(e.x - x, e.y - y);
          if (d < bd) { bd = d; t = e; }
        }
      }
      if (!t) { this.emit({ k: 'err', pid: h.pid, key: 'err.noTarget' }); return; }
      this.markDuel(h, t);
      h.castOrder = { slot, id: t.id };
      return;
    }
    const p = clampToZone(h.zone, { x, y });
    h.castOrder = { slot, x: p.x, y: p.y };
  }

  castNow(h, slot, x, y, id) {
    const key = HEROES[h.type].abilities[slot];
    const ab = this.heroAbility(h, key);
    if (h.abCd[slot] > 0 || h.mp < ab.mana) return;
    h.abCd[slot] = ab.cd * (1 - h.cdr);
    h.mp -= ab.mana;
    h.atkAnim = 0.35;
    const lv = 1 + h.level * 0.04;
    const fx = (n, extra = {}) => this.emit({ k: 'fx', n, x: r1(x), y: r1(y), src: h.id, ab: key, ...extra });

    const allies = (r, cx = h.x, cy = h.y) => {
      const out = [];
      for (const p of this.players.values()) {
        const a = this.units.get(p.heroId);
        if (a && !a.dead && a.zone === h.zone && Math.hypot(a.x - cx, a.y - cy) <= r) out.push(a);
      }
      return out;
    };
    const ang = Math.atan2(y - h.y, x - h.x);

    switch (key) {
      // ---- Karl ----
      case 'baldGleam': {
        // The sun bounces off the royal scalp: everyone nearby is blinded.
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 1.5 + 60) * lv, 'magic');
          if (!e.dead) e.stun = Math.max(e.stun, e.boss ? 0.4 : ab.stun);
        }
        fx('vision', { r: ab.radius });
        break;
      }
      case 'roar': {
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          e.taunt = ab.duration; e.tauntId = h.id; e.target = h.id;
          this.damage(h, e, (h.tStr * 3 + 50) * lv, 'magic');
        }
        h.armorBuff = 10 + h.tStr * 0.05; h.armorBuffT = ab.duration;
        fx('roar', { r: ab.radius });
        break;
      }
      case 'civilService': {
        // A pile of files lands: everyone inside wades through paperwork, then the stamp falls.
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'buff', ab: key });
        fx('slamWarn', { r: ab.radius, d: ab.duration });
        this.zoneLoop(h, ab.duration, 1, () => {
          for (const e of this.enemiesAround(h, x, y, ab.radius)) this.slow(e, 0.35, 1.2);
        });
        this.after(ab.duration, () => {
          if (h.removed) return;
          fx('slam', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tStr * 5 + 150) * lv, 'phys');
            if (!e.dead) e.stun = Math.max(e.stun, e.boss ? 0.3 : ab.stun);
          }
        });
        break;
      }
      case 'lastShirt': {
        // Karl gives his last shirt: he cannot fall, and every enemy around wants a piece.
        this.healUnit(h, h, h.maxHp * 0.3);
        h.undyingT = ab.duration;
        h.rageT = ab.duration;
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          e.taunt = ab.duration; e.tauntId = h.id; e.target = h.id;
        }
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Hildegard ----
      case 'herbHeal': {
        const amt = (120 + h.tInt * 5) * lv;
        this.query(h.x, h.y, ab.radius, (u) => {
          if (u.team !== 0 || u.zone !== h.zone) return;
          if (u.kind === 'building') u.hp = Math.min(u.maxHp, u.hp + h.tInt * 2);
          else this.healUnit(h, u, amt);
        });
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.6, kind: 'heal', ab: key });
        fx('heal', { r: ab.radius });
        break;
      }
      case 'chamomileAura': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'heal', ab: key });
        const hp = (h.tInt * 1.4 + 20) * lv * 0.5, mp = (h.tInt * 0.3 + 4) * 0.5;
        this.zoneLoop(h, ab.duration, 0.5, () => {
          for (const a of allies(ab.radius, x, y)) {
            this.healUnit(h, a, hp);
            a.mp = Math.min(a.maxMp, a.mp + mp);
            a.stun = 0;
          }
        });
        fx('heal', { r: ab.radius });
        break;
      }
      case 'nettleField': {
        fx('slamWarn', { r: ab.radius, d: ab.duration });
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 1.6 + 30) * lv, 0, (e) => this.slow(e, 0.6, 0.8));
        break;
      }
      case 'revelation': {
        // Every defender on the map is healed and refreshed, wherever they stand.
        for (const p of this.players.values()) {
          const a = this.units.get(p.heroId);
          if (!a || a.dead) continue;
          // Through healUnit, so healing handicaps (grail, beard, Laktose) apply as well.
          this.healUnit(h, a, a.maxHp - a.hp);
          a.mp = Math.min(a.maxMp, a.mp + a.maxMp * 0.5);
          a.stun = 0;
          this.emit({ k: 'fx', n: 'heal', x: r1(a.x), y: r1(a.y), r: 2, src: h.id });
          this.tele(h, { shape: 'circle', x: a.x, y: a.y, r: 2, d: 1, kind: 'heal', ab: key, follow: a.id });
        }
        this.castle.hp = Math.min(this.castle.maxHp, this.castle.hp + h.tInt * 20);
        this.emit({ k: 'fx', n: 'vision', x: r1(h.x), y: r1(h.y), r: 4, src: h.id, ab: key });
        break;
      }
      // ---- Robin ----
      case 'taxShot': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const travel = Math.min(0.6, dist(h, t) / 26);
        this.emit({ k: 'proj', p: 'taxArrow', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id });
        this.after(travel, () => {
          if (t.dead) return;
          t.taxMark = h.id;
          this.damage(h, t, (h.dmg * 1.5 + h.tAgi * 4) * lv, 'phys');
          if (!t.dead) t.taxMark = 0;
        });
        break;
      }
      case 'bushCamo': {
        // Robin becomes a shrub: enemies lose him, and the first arrow out of the bush hurts.
        h.hiddenT = ab.duration;
        h.moveBuffT = ab.duration; h.moveBuffF = 1.3;
        h.ambush = 2;
        for (const u of this.units.values()) if (u.target === h.id && u.kind !== 'hero') u.target = 0;
        fx('tp');
        break;
      }
      case 'smugMockery': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: 0.8, kind: 'danger', ab: key });
        for (const e of this.enemiesAround(h, x, y, ab.radius)) {
          e.vulnT = ab.duration; e.vulnF = 1.25;
          e.weakT = ab.duration; e.weakF = 0.75;
        }
        fx('vision', { r: ab.radius });
        break;
      }
      case 'arrowRain': {
        // Justice arrives in volleys over a wide area.
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'danger', ab: key });
        const step = ab.duration / ab.volleys;
        for (let i = 0; i < ab.volleys; i++) {
          this.after(0.4 + i * step, () => {
            if (h.removed) return;
            fx('arrowRain', { r: ab.radius });
            for (const e of this.enemiesAround(h, x, y, ab.radius)) this.damage(h, e, (h.tAgi * 2.6 + 70) * lv, 'phys');
          });
        }
        break;
      }
      // ---- Jeanne ----
      case 'holyFlame': {
        const half = (ab.angle / 2) * Math.PI / 180;
        this.tele(h, { shape: 'cone', x: h.x, y: h.y, r: ab.radius, a: deg(ang), w: ab.angle, d: ab.duration, kind: 'fire', ab: key });
        const ox = h.x, oy = h.y;
        const inFlame = () => this.enemiesAround(h, ox, oy, ab.radius).filter((e) => inCone(e, ox, oy, ang, half));
        for (const e of inFlame()) this.damage(h, e, (h.tStr * 3.5 + h.dmg) * lv, 'magic');
        this.zoneLoop(h, ab.duration, 0.5, () => {
          for (const e of inFlame()) this.damage(h, e, (h.tStr * 0.8 + 20) * lv * 0.5, 'magic');
        });
        fx('meteor', { r: 2, x: r1(ox + Math.cos(ang) * 3), y: r1(oy + Math.sin(ang) * 3) });
        break;
      }
      case 'bannerCharge': {
        const t = this.validTarget(h, id);
        if (!t) break;
        fx('tp');
        const d = dist(h, t) || 1;
        const stop = Math.max(0, d - (h.r + t.r + 0.3)) / d;
        h.x += (t.x - h.x) * stop; h.y += (t.y - h.y) * stop;
        this.damage(h, t, (h.dmg * 2 + h.tStr * 4) * lv, 'phys');
        if (!t.dead) t.stun = Math.max(t.stun, t.boss ? 0.4 : ab.stun);
        for (const e of this.enemiesAround(h, t.x, t.y, 3)) if (e !== t) this.damage(h, e, (h.dmg + h.tStr) * lv, 'phys');
        // The banner gives courage: allies nearby speed up.
        for (const a of allies(ab.radius)) { a.moveBuffT = ab.duration; a.moveBuffF = 1.3; a.atkBuffT = ab.duration; a.atkBuffF = 0.8; }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        h.order = { k: 'attack', id: t.id };
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'divineShield': {
        h.shield = ab.duration;
        fx('shield');
        break;
      }
      case 'blazingFaith': {
        // Jeanne raises her banner: a burst of holy fire, allied heroes nearby are healed and
        // fired up, and for a few seconds she burns everything around her wherever she walks.
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 6 + h.dmg * 3) * lv, 'magic');
          if (!e.dead) e.stun = Math.max(e.stun, e.boss ? 0.3 : 1);
        }
        for (const a of allies(ab.allyRadius)) {
          this.healUnit(h, a, a.maxHp * 0.3);
          a.hasteT = Math.max(a.hasteT, ab.duration);
          if (a !== h) this.emit({ k: 'fx', n: 'heal', x: r1(a.x), y: r1(a.y), r: 1.5, src: h.id });
        }
        h.faithT = ab.duration;
        h.faithTick = 1;
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: ab.duration, kind: 'fire', ab: key, follow: h.id });
        fx('heal', { r: ab.allyRadius });
        fx('meteor', { r: ab.radius });
        break;
      }
      // ---- Nostradamus ----
      case 'doomMeteor': {
        fx('meteorWarn', { r: ab.radius, d: ab.delay });
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay, kind: 'danger', ab: key });
        this.after(ab.delay, () => {
          fx('meteor', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tInt * 5 + 150) * lv, 'magic');
            if (!e.dead) e.stun = Math.max(e.stun, e.boss ? 0.3 : 1);
          }
        });
        break;
      }
      case 'plagueProphecy': {
        fx('slamWarn', { r: ab.radius, d: ab.duration });
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        // Misfortune grows the longer it lasts, and the cursed keep missing.
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 2.2 + 40) * lv, 0.25, (e) => { e.missT = 1; e.missP = 0.35; });
        break;
      }
      case 'astroShield': {
        const amt = (100 + h.tInt * 5) * lv;
        for (const a of allies(ab.radius)) { a.absorb = Math.max(a.absorb, amt); a.absorbT = ab.duration; }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('shield');
        break;
      }
      case 'endOfDays': {
        fx('meteorWarn', { r: ab.radius, d: ab.delay });
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay, kind: 'danger', ab: key });
        this.after(ab.delay, () => {
          fx('meteor', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tInt * 12 + 600) * lv, 'magic');
            if (!e.dead) e.stun = Math.max(e.stun, e.boss ? 0.6 : 2.5);
          }
        });
        break;
      }
      // ---- Lancelot ----
      case 'creakClatter': {
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 4 + 80) * lv, 'magic');
          this.slow(e, 0.6, ab.duration);
        }
        fx('roar', { r: ab.radius });
        break;
      }
      case 'rustKick': {
        const t = this.validTarget(h, id);
        if (!t) break;
        this.damage(h, t, (h.dmg * 2 + h.tStr * 3) * lv, 'phys');
        // The rust flakes fly: everyone right behind the target takes half.
        for (const e of this.enemiesAround(h, t.x, t.y, 2.5)) if (e !== t) this.damage(h, e, (h.dmg + h.tStr * 1.5) * lv, 'phys');
        if (!t.dead) {
          t.armorDebuff = 6; t.armorDebuffT = ab.duration;
          if (!t.boss && t.kind !== 'building') this.knockback(t, h.x, h.y, 3);
        }
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'rustGrease': {
        h.moveBuffT = ab.duration; h.moveBuffF = 1.6;
        // Grease frees Lancelot from slows and roots, but not from his own jammed armour
        // (Totaler Ladestopp), and never weakens a stronger damage reduction.
        const jammed = h.dmgRedT > 0 && h.dmgRedF < 0.7;
        if (!jammed) { h.dmgRedT = ab.duration; h.dmgRedF = 0.7; h.rootT = 0; }
        h.slowT = 0;
        fx('shield');
        break;
      }
      case 'loadingStop': {
        // The armor jams shut: Lancelot is stuck, nearly untouchable, and everyone wants to hit him.
        h.rootT = ab.duration;
        h.dmgRedT = ab.duration; h.dmgRedF = 0.15;
        h.order = null; h.castOrder = null;
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) { e.taunt = ab.duration; e.tauntId = h.id; e.target = h.id; }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: 4, d: ab.duration, kind: 'poison', ab: key, follow: h.id });
        this.zoneLoop(h, ab.duration, 1, () => {
          if (h.dead) return;
          for (const e of this.enemiesAround(h, h.x, h.y, 4)) this.damage(h, e, (h.tStr * 3 + 80) * lv, 'magic');
        });
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Glyphosat ----
      case 'weedKiller': {
        const t = this.validTarget(h, id);
        if (!t) break;
        // Poison does nothing to stone: refund like Deadly Love does.
        if (t.kind === 'building') {
          h.abCd[slot] = 0; h.mp += ab.mana;
          this.emit({ k: 'err', pid: h.pid, key: 'err.noTarget' });
          break;
        }
        const travel = Math.min(0.6, dist(h, t) / 18);
        this.emit({ k: 'proj', p: 'vial', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id, src: h.type });
        this.after(travel, () => {
          if (h.removed) return;
          const dps = (h.tInt * 1.4 + 30) * lv;
          for (const e of this.enemiesAround(h, t.x, t.y, ab.radius)) this.poison(e, h, dps, ab.duration);
          this.emit({ k: 'fx', n: 'chain', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        });
        break;
      }
      case 'fertilizerBlast': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay, kind: 'danger', ab: key });
        fx('meteorWarn', { r: ab.radius, d: ab.delay });
        this.after(ab.delay, () => {
          if (h.removed) return;
          fx('meteor', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tInt * 5 + 180) * lv, 'magic');
            if (!e.dead && !e.boss) this.knockback(e, x, y, 2.5);
          }
        });
        break;
      }
      case 'corrosiveFog': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 1.8 + 35) * lv, 0, (e) => { e.armorDebuff = Math.max(e.armorDebuff, 5); e.armorDebuffT = 1; });
        break;
      }
      case 'clearCutting': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 3 + 80) * lv, 0.15, (e) => {
          if (!e.boss && !e.dead && e.hp < e.maxHp * 0.15) this.kill(e, h);
        });
        fx('slamWarn', { r: ab.radius, d: ab.duration });
        break;
      }
      // ---- Papst ----
      case 'bagThrow': {
        const first = this.validTarget(h, id);
        if (!first) break;
        const hitList = [first];
        while (hitList.length < ab.targets) {
          const last = hitList[hitList.length - 1];
          const next = this.enemiesAround(h, last.x, last.y, 5).find((e) => !hitList.includes(e) && e.kind !== 'hero');
          if (!next) break;
          hitList.push(next);
        }
        let from = h;
        hitList.forEach((t, i) => {
          const fx0 = from;
          this.after(i * 0.2, () => {
            if (h.removed) return;
            this.emit({ k: 'proj', p: 'coin', x: r1(fx0.x), y: r1(fx0.y), tx: r1(t.x), ty: r1(t.y), d: 0.2, tid: t.id, src: h.type });
            if (t.dead) return;
            this.damage(h, t, (h.tInt * 3 + 80) * lv, 'magic');
            h.gold += 8;
            this.emit({ k: 'gold', pid: h.pid, x: r1(t.x), y: r1(t.y), v: 8 });
          });
          from = t;
        });
        break;
      }
      case 'indulgenceShield': {
        // Salvation has a price: gold for a thick shield on every ally nearby.
        h.gold -= ab.gold;
        const amt = (150 + h.tInt * 6) * lv;
        for (const a of allies(ab.radius)) { a.absorb = Math.max(a.absorb, amt); a.absorbT = ab.duration; }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('shield');
        break;
      }
      case 'greedAura': {
        h.greedT = ab.duration;
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: ab.duration, kind: 'buff', ab: key, follow: h.id });
        this.zoneLoop(h, ab.duration, 0.5, () => {
          if (h.dead) return;
          for (const a of allies(ab.radius)) { a.atkBuffT = 0.7; a.atkBuffF = 0.8; }
        });
        fx('vision', { r: ab.radius });
        break;
      }
      case 'greatAbsolution': {
        // Sins forgiven: weakened sinners are absolved on the spot (and pay for it).
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'heal', ab: key });
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          if (e.kind === 'hero') continue;
          if (!e.boss && e.hp < e.maxHp * 0.4) this.kill(e, h);
          else this.damage(h, e, (h.tInt * 6 + 300) * lv, 'magic');
        }
        for (const a of allies(ab.radius)) this.healUnit(h, a, a.maxHp * 0.25);
        fx('heal', { r: ab.radius });
        break;
      }
      // ---- Barde ----
      case 'offKey': {
        const half = (ab.angle / 2) * Math.PI / 180;
        this.tele(h, { shape: 'cone', x: h.x, y: h.y, r: ab.radius, a: deg(ang), w: ab.angle, d: 0.5, kind: 'danger', ab: key });
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          if (!inCone(e, h.x, h.y, ang, half)) continue;
          this.damage(h, e, (h.tAgi * 2.5 + 60) * lv, 'magic');
          if (!e.dead) e.disarmT = e.boss ? 1 : ab.duration;
        }
        fx('roar', { r: 2 });
        break;
      }
      case 'snappedString': {
        const first = this.validTarget(h, id);
        if (!first) break;
        const hitList = [first];
        while (hitList.length < ab.targets) {
          const last = hitList[hitList.length - 1];
          const next = this.enemiesAround(h, last.x, last.y, 4).find((e) => !hitList.includes(e) && e.kind !== 'hero');
          if (!next) break;
          hitList.push(next);
        }
        for (const t of hitList) {
          this.damage(h, t, (h.tAgi * 2.5 + 60) * lv, 'magic');
          if (!t.dead) t.stun = Math.max(t.stun, t.boss ? 0.3 : ab.stun);
          this.emit({ k: 'fx', n: 'chain', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        }
        break;
      }
      case 'escapeBallad': {
        for (const a of allies(ab.radius)) { a.moveBuffT = ab.duration; a.moveBuffF = 1.5; }
        h.hiddenT = 1.5;
        for (const u of this.units.values()) if (u.target === h.id && u.kind !== 'hero') u.target = 0;
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('tp');
        break;
      }
      case 'concert': {
        // An unbearable concert where the bard stands: slow, painful, and every 2 s people flee.
        const cx = h.x, cy = h.y;
        this.tele(h, { shape: 'circle', x: cx, y: cy, r: ab.radius, d: ab.duration, kind: 'danger', ab: key });
        let tick = 0;
        this.zoneLoop(h, ab.duration, 1, () => {
          tick++;
          for (const e of this.enemiesAround(h, cx, cy, ab.radius)) {
            this.damage(h, e, (h.tAgi * 2 + 50) * lv, 'magic');
            this.slow(e, 0.5, 1.2);
            if (tick % 2 === 0 && !e.boss) { e.fearT = 1; e.fearX = cx; e.fearY = cy; }
          }
        });
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Kuschelbaer ----
      case 'teddySlap': {
        const t = this.validTarget(h, id);
        if (!t) break;
        this.damage(h, t, (h.dmg * 2 + h.tStr * 3) * lv, 'phys');
        // The paw is big: enemies next to the target get 60 % of the slap.
        for (const e of this.enemiesAround(h, t.x, t.y, ab.radius)) if (e !== t) this.damage(h, e, (h.dmg * 2 + h.tStr * 3) * lv * 0.6, 'phys');
        if (!t.dead) {
          t.stun = Math.max(t.stun, t.boss ? 0.3 : ab.stun);
          t.weakT = ab.duration; t.weakF = 0.7;
        }
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'bearHug': {
        const t = this.validTarget(h, id);
        if (!t) break;
        if (!t.boss && t.kind !== 'building') {
          const d = dist(h, t) || 1;
          const k = Math.max(0, d - (h.r + t.r)) / d;
          t.x -= (t.x - h.x) * k; t.y -= (t.y - h.y) * k;
        }
        const hold = t.boss ? 1 : ab.duration;
        t.stun = Math.max(t.stun, hold);
        this.zoneLoop(h, hold, 0.5, () => {
          if (!t.dead) this.damage(h, t, (h.tStr * 3 + 60) * lv * 0.5, 'phys');
        });
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'fluffyArmor': {
        h.absorb = Math.max(h.absorb, h.maxHp * 0.25); h.absorbT = ab.duration;
        h.fluffT = ab.duration;
        fx('shield');
        break;
      }
      case 'deadlyLove': {
        const t = this.validTarget(h, id);
        if (!t) break;
        // Buildings cannot love back: no cast, cooldown and mana are refunded.
        if (t.kind === 'building') {
          h.abCd[slot] = 0; h.mp += ab.mana;
          this.emit({ k: 'err', pid: h.pid, key: 'err.noTarget' });
          break;
        }
        // The love spreads: the target and every normal enemy around it (never buildings).
        for (const e of [t, ...this.enemiesAround(h, t.x, t.y, ab.radius).filter((e) => e !== t && !e.boss && e.kind !== 'hero' && e.kind !== 'building')]) {
          e.loveT = ab.duration; e.loveSrc = h.id; e.loveDmg = 0;
        }
        this.tele(h, { shape: 'circle', x: t.x, y: t.y, r: t.r + 1, d: ab.duration, kind: 'danger', ab: key, follow: t.id });
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
    }
  }

  // Ticks twice a second; `ramp` raises each tick's damage by that fraction.
  // Blazing faith: holy fire around Jeanne once per second while the ultimate lasts.
  faithPulse(h, dt) {
    h.faithT = Math.max(0, h.faithT - dt);
    h.faithTick -= dt;
    if (h.faithTick > 0 || h.dead) return;
    h.faithTick = 1;
    const ab = ABILITIES.blazingFaith;
    const lv = 1 + h.level * 0.04;
    for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.damage(h, e, (h.tStr * 2.5 + h.dmg) * lv, 'magic');
    this.emit({ k: 'fx', n: 'roar', x: r1(h.x), y: r1(h.y), r: ab.radius, src: h.id, ab: 'faithPulse' });
  }

  damageOverTime(h, x, y, radius, duration, perSecond, ramp, onHit = null) {
    const ticks = Math.round(duration * 2);
    for (let i = 1; i <= ticks; i++) {
      this.after(i * 0.5, () => {
        if (h.removed) return;
        const amt = (perSecond / 2) * (1 + ramp * i);
        for (const e of this.enemiesAround(h, x, y, radius)) {
          this.damage(h, e, amt, 'magic');
          if (onHit && !e.dead) onHit(e);
        }
      });
    }
  }

  // Runs fn every `interval` seconds for `duration` seconds while the caster is in the game.
  zoneLoop(h, duration, interval, fn) {
    const n = Math.round(duration / interval);
    for (let i = 1; i <= n; i++) this.after(i * interval, () => { if (!h.removed) fn(i); });
  }

  // Telegraph for the overlays: a zone that warns (danger) or marks an effect area.
  // Ability data as this hero casts it: relics change area size and mana cost.
  heroAbility(h, key) {
    const ab = ABILITIES[key];
    const aoe = modMult(h.mods, 'aoe'), mana = modMult(h.mods, 'manaCost');
    if (aoe === 1 && mana === 1) return ab;
    const out = { ...ab, mana: Math.round(ab.mana * mana) };
    for (const k of ['radius', 'allyRadius']) if (ab[k]) out[k] = ab[k] * aoe;
    return out;
  }

  // Every heal goes through here: healer bonus, the target's healing received, and the
  // Laktose-Intoleranz mutator (healing slows its target for a moment).
  healUnit(src, tgt, amount, spell = true) {
    if (!tgt || tgt.dead || amount <= 0) return 0;
    let amt = amount;
    if (src && src.mods) amt *= modMult(src.mods, 'heal');
    if (tgt.mods) amt *= modMult(tgt.mods, 'healTaken');
    const before = tgt.hp;
    tgt.hp = Math.min(tgt.maxHp, tgt.hp + amt);
    const slowT = mutatorValue(this.mutators, 'healSlow');
    if (spell && slowT > 0 && tgt.kind === 'hero') this.slow(tgt, 0.7, slowT);
    return tgt.hp - before;
  }

  // ---------- relics ----------

  // After any boss falls, every hero in the run earns a relic draft, wherever they are and even
  // while dead. Drafts queue up: the next one opens when the current one is picked. A hero
  // never has more relics plus open drafts than MAX_RELICS.
  offerRelics() {
    for (const p of this.players.values()) {
      const h = this.units.get(p.heroId);
      if (!h || h.relics.length + (h.draft ? 1 : 0) + h.draftsQueued >= MAX_RELICS) continue;
      h.draftsQueued++;
      this.nextDraft(h);
    }
  }

  // Rolls the next queued draft if none is open. Rolled late, so it never offers a relic the
  // hero picked in the meantime.
  nextDraft(h) {
    if (h.draft || h.draftsQueued <= 0) return;
    const n = Math.max(DRAFT_SIZE, mutatorValue(this.mutators, 'draftSize'));
    const pick = draftRelics(h.relics, n, this.rng);
    h.draftsQueued--;
    if (!pick.length) { h.draftsQueued = 0; return; }
    h.draft = pick;
    this.emit({ k: 'draft', pid: h.pid, relics: pick });
  }

  pickRelic(h, i) {
    if (!h.draft) return;
    const key = h.draft[i];
    if (!key || !RELICS[key]) return;
    h.draft = null;
    h.relics.push(key);
    this.recalc(h);
    this.emit({ k: 'msg', key: 'msg.relic', p: { name: this.players.get(h.pid)?.name, relic: key } });
    this.nextDraft(h);
  }

  // Shop price right now, with the economy mutators.
  priceOf(key, h = null) {
    const bought = key === 'castleArchers' ? this.archerBuys : h?.tomeBuys?.[key] || 0;
    return itemPrice(ITEMS[key], this.inflation, mutatorValue(this.mutators, 'consumablePrice'), bought);
  }

  tele(src, t) {
    this.emit({
      k: 'tele', side: src.team === 0 ? 'ally' : 'enemy', src: src.id, ...t,
      x: r1(t.x), y: r1(t.y), r: r1(t.r), d: r2(t.d),
    });
  }

  // Final movement speed: slows, buffs and relic penalties together never drop a unit below
  // 30 % of its base speed (the 70 % slow cap).
  moveSpeed(u) {
    const base = u.baseSpeed || u.speed;
    return Math.max(base * (1 - CAPS.slow), u.speed * this.speedMult(u));
  }

  speedMult(u) {
    return (u.slowT > 0 ? Math.max(1 - CAPS.slow, u.slowF) : 1) * (u.moveBuffT > 0 ? u.moveBuffF : 1)
      * this.blessMult(u, 'speed');
  }

  slow(u, f, t) {
    if (u.kind === 'building') return;
    f = Math.max(1 - CAPS.slow, f);
    if (!(u.slowT > 0) || f <= u.slowF) u.slowF = f;
    u.slowT = Math.max(u.slowT, t);
  }

  poison(u, src, dps, t) {
    // A running poison keeps the stronger dose; an expired one is replaced.
    u.poisonDps = Math.max(dps, u.poisonT > 0 ? u.poisonDps : 0);
    u.poisonT = Math.max(u.poisonT, t);
    u.poisonSrc = src.id;
  }

  knockback(u, fx, fy, d) {
    const dx = u.x - fx, dy = u.y - fy, len = Math.hypot(dx, dy) || 1;
    u.x += (dx / len) * d; u.y += (dy / len) * d;
    clampToZone(u.zone, u);
  }

  flee(u, dt) {
    const dx = u.x - u.fearX, dy = u.y - u.fearY, len = Math.hypot(dx, dy) || 1;
    this.moveToward(u, u.x + (dx / len) * 3, u.y + (dy / len) * 3, dt);
  }

  // Heroes near a Papst with his greed aura earn more per kill.
  greedBonus(h) {
    for (const p of this.players.values()) {
      const a = this.units.get(p.heroId);
      if (a && a.greedT > 0 && !a.dead && a.zone === h.zone && dist(a, h) <= ABILITIES.greedAura.radius) return 1.3;
    }
    return 1;
  }

  tickStatus(u, dt) {
    for (const k of STATUS_TIMERS) if (u[k] > 0) u[k] -= dt;
    if (u.absorbT <= 0) u.absorb = 0;
    if (u.armorDebuffT <= 0) u.armorDebuff = 0;
    if (u.greedT > 0) u.greedT -= dt;
    if (u.poisonT > 0 && !u.dead) {
      u.poisonTick -= dt;
      if (u.poisonTick <= 0) {
        u.poisonTick = 0.5;
        this.damage(this.units.get(u.poisonSrc) || null, u, u.poisonDps * 0.5, 'magic');
      }
    }
    if (u.loveT > 0) {
      u.loveT -= dt;
      if (u.loveT <= 0 && !u.dead) {
        // Deadly love bursts: a share of everything the target suffered comes back at once.
        const src = this.units.get(u.loveSrc);
        const burst = u.loveDmg * 0.25;
        u.loveDmg = 0;
        if (src && !src.dead) this.healUnit(src, src, burst * 0.2);
        this.emit({ k: 'fx', n: 'meteor', x: r1(u.x), y: r1(u.y), r: 1.5, src: u.loveSrc, ab: 'deadlyLove' });
        this.damage(src || null, u, burst, 'magic');
        if (!u.dead && !u.boss && u.hp < u.maxHp * 0.2) this.kill(u, src || null);
      }
    }
  }

  // ---------- commands ----------

  handle(pid, msg) {
    const h = this.heroOf(pid);
    if (!h || !msg || this.result) return;
    // Guests send these numbers: anything outside the world (or huge) is clamped, because an
    // unbounded point once made query() loop forever on float precision.
    const num = (v) => (Number.isFinite(v) ? Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, v)) : 0);
    switch (msg.t) {
      case 'move': {
        if (h.dead) return;
        const p = clampToZone(h.zone, { x: num(msg.x), y: num(msg.y) });
        h.order = { k: 'move', x: p.x, y: p.y };
        h.castOrder = null; h.target = 0;
        break;
      }
      case 'attack': {
        if (h.dead) return;
        const t = this.validTarget(h, msg.id | 0);
        if (t) { h.order = { k: 'attack', id: t.id }; h.castOrder = null; this.markDuel(h, t); }
        break;
      }
      case 'stop':
        h.order = null; h.castOrder = null; h.target = 0;
        break;
      case 'cast':
        this.requestCast(h, Math.max(0, Math.min(AB_SLOTS - 1, msg.slot | 0)), num(msg.x), num(msg.y), msg.id | 0);
        break;
      case 'buy':
        this.buy(h, String(msg.item), Math.min(100, Math.max(1, msg.qty | 0)));
        break;
      case 'sell':
        this.sell(h, msg.slot | 0);
        break;
      case 'relic':
        this.pickRelic(h, msg.i | 0);
        break;
      case 'use':
        this.usePotion(h, msg.slot | 0);
        break;
      case 'tp':
        this.requestTeleport(h, String(msg.dest));
        break;
      case 'chat': {
        const p = this.players.get(pid);
        const text = String(msg.text || '').slice(0, 140).trim();
        if (text) this.emit({ k: 'chat', from: pid, name: p.name, slot: p.slot, text });
        break;
      }
    }
  }

  canShop(h) {
    return h.zone === 'main' && (h.dead || Math.hypot(h.x - CASTLE.x, h.y - CASTLE.y) <= SHOP_RADIUS);
  }

  buy(h, key, qty) {
    const it = Object.hasOwn(ITEMS, key) ? ITEMS[key] : null;
    if (!it || it.artifact) return;
    if (!this.canShop(h)) { this.emit({ k: 'err', pid: h.pid, key: 'err.tooFar' }); return; }
    if (it.kind !== 'tome' && it.kind !== 'potion') qty = 1;
    const cost = this.priceOf(key, h);
    if (it.kind === 'tome') {
      // Rising price: copy n costs more than copy n-1, so buy one by one while the gold lasts.
      let n = 0, spent = 0;
      for (; n < qty; n++) {
        const c = this.priceOf(key, h);
        if (h.gold - spent < c) break;
        spent += c;
        h.tomeBuys[key] = (h.tomeBuys[key] || 0) + 1;
      }
      if (n <= 0) { this.emit({ k: 'err', pid: h.pid, key: 'err.gold' }); return; }
      h.gold -= spent;
      h.str += (it.str || 0) * n;
      h.agi += (it.agi || 0) * n;
      h.int += (it.int || 0) * n;
      h.tomes += n;
      this.recalc(h);
      for (let i = 0; i < (it.level || 0) * n; i++) this.levelUp(h);
      this.emit({ k: 'fx', n: 'tome', x: r1(h.x), y: r1(h.y), id: h.id });
      this.emit({ k: 'buy', pid: h.pid, item: key });
      return;
    }
    qty = Math.min(qty, Math.floor(h.gold / cost));
    if (qty <= 0) { this.emit({ k: 'err', pid: h.pid, key: 'err.gold' }); return; }
    if (it.kind === 'potion') {
      // Fill an existing stack of the same potion first, then open new slots.
      let bought = 0;
      while (bought < qty) {
        let slot = h.items.findIndex((k, i) => k === key && h.charges[i] < it.stack);
        if (slot < 0) slot = h.items.indexOf(null);
        if (slot < 0) break;
        if (!h.items[slot]) { h.items[slot] = key; h.charges[slot] = 0; }
        const n = Math.min(qty - bought, it.stack - h.charges[slot]);
        h.charges[slot] += n;
        bought += n;
      }
      if (!bought) { this.emit({ k: 'err', pid: h.pid, key: 'err.full' }); return; }
      h.gold -= cost * bought;
      this.emit({ k: 'buy', pid: h.pid, item: key });
    } else if (it.kind === 'item') {
      const slot = h.items.indexOf(null);
      if (slot < 0) { this.emit({ k: 'err', pid: h.pid, key: 'err.full' }); return; }
      h.items[slot] = key;
      h.gold -= cost;
      this.recalc(h);
      this.emit({ k: 'buy', pid: h.pid, item: key });
    } else if (it.kind === 'castle') {
      const c = this.castle;
      if (c.dead) return;
      // Repairing a castle at full life would only burn gold.
      if (it.repair && c.hp >= c.maxHp - 1) { this.emit({ k: 'err', pid: h.pid, key: 'err.castleFull' }); return; }
      h.gold -= cost;
      if (it.repair) c.hp = Math.min(c.maxHp, c.hp + it.repair);
      if (it.maxHp) { this.wallsHp += it.maxHp; this.rescaleCastle(); this.castleBuys++; }
      if (it.dmgMult) { this.castleDmgMult += it.dmgMult; this.archerBuys++; this.castleBuys++; }
      this.emit({ k: 'buy', pid: h.pid, item: key });
      this.emit({ k: 'msg', key: 'msg.castleUpgrade', p: { name: this.players.get(h.pid)?.name, item: key } });
    }
  }

  sell(h, slot) {
    const key = h.items[slot];
    if (!key) return;
    if (!this.canShop(h)) { this.emit({ k: 'err', pid: h.pid, key: 'err.tooFar' }); return; }
    const it = ITEMS[key];
    const n = it.kind === 'potion' ? h.charges[slot] : 1;
    h.items[slot] = null;
    h.charges[slot] = 0;
    if (!mutatorValue(this.mutators, 'noRefund')) h.gold += Math.floor((it.cost || 2000) * 0.5) * n;
    this.recalc(h);
  }

  usePotion(h, slot) {
    const key = h.items[slot];
    const it = key && ITEMS[key];
    if (!it || it.kind !== 'potion' || h.dead) return;
    // Health and mana potions each have their own cooldown.
    const cd = it.heal ? 'potCd' : 'manaCd';
    if (h[cd] > 0) { this.emit({ k: 'err', pid: h.pid, key: 'err.potionCd', p: { s: Math.ceil(h[cd]) } }); return; }
    if (it.heal) this.healUnit(null, h, h.maxHp * it.heal, false);
    if (it.mana) h.mp = Math.min(h.maxMp, h.mp + h.maxMp * it.mana);
    h[cd] = POTION_CD;
    if (--h.charges[slot] <= 0) { h.items[slot] = null; h.charges[slot] = 0; }
    this.emit({ k: 'fx', n: it.heal ? 'heal' : 'vision', x: r1(h.x), y: r1(h.y), r: 1.2, src: h.id, ab: key });
  }

  unlocks(h) {
    return {
      farm: this.credit(h) >= UNLOCK_KILLS.farm,
      duel: this.credit(h) >= UNLOCK_KILLS.duel,
      portal: this.portalOpen && this.stage < GARDEN_BOSSES.length,
    };
  }

  requestTeleport(h, dest) {
    if (h.dead || h.tpCd > 0) return;
    const u = this.unlocks(h);
    if (dest === 'castle') {
      if (h.zone === 'main') return;
      this.teleport(h, 'main');
    } else if (dest === 'farm' && u.farm) this.teleport(h, 'farm');
    else if (dest === 'duel' && u.duel) this.teleport(h, 'duel');
    else if (dest === 'portal' && u.portal) this.teleport(h, GARDEN_BOSSES[this.stage].zone);
    else if (dest === 'farm' || dest === 'duel') {
      this.emit({ k: 'err', pid: h.pid, key: 'err.lockedKills', p: { n: UNLOCK_KILLS[dest] - this.credit(h) } });
    } else this.emit({ k: 'err', pid: h.pid, key: 'err.locked' });
  }

  teleport(h, zone) {
    this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
    if (zone === 'main') this.placeAtCastle(h);
    else {
      const c = zoneCenter(zone);
      const z = ZONES[zone];
      h.zone = zone;
      h.x = c.x + (this.rng() - 0.5) * 4;
      h.y = c.y + z.r * 0.6 + (this.rng() - 0.5) * 2;
    }
    h.order = null; h.castOrder = null; h.target = 0; h.tpCd = 6;
    // Leaving or entering an arena ends every duel of this hero.
    if (h.duelIds) for (const id of h.duelIds) this.units.get(id)?.duelIds?.delete(h.id);
    h.duelIds = null;
    this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
  }

  // ---------- main loop ----------

  // Advances by real elapsed time using fixed ticks; returns number of ticks run.
  advance(elapsed) {
    this.acc = Math.min(this.acc + elapsed, 0.5);
    let n = 0;
    while (this.acc >= TICK) {
      this.step(TICK);
      this.acc -= TICK;
      n++;
    }
    return n;
  }

  step(dt) {
    if (this.result) return;
    this.time += dt;
    // Inflation mutator: shop prices climb in steps over the run.
    const inf = this.mutators.includes('inflation') ? MUTATORS.inflation : null;
    if (inf) this.inflation = Math.min(inf.inflationMax, Math.floor(this.time / inf.inflationEvery) * inf.inflation);

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
        if (this.result) return;
      }
    }

    this.rebuildGrid();
    this.applyAuras();
    this.updateWaves(dt);
    this.updateArenas(dt);

    for (const u of this.units.values()) {
      u.moving = false;
      if (u.atkT > 0) u.atkT -= dt;
      if (u.atkAnim > 0) u.atkAnim -= dt;
      if (u.stun > 0) u.stun -= dt;
      if (u.shield > 0) u.shield -= dt;
      if (u.taunt > 0) u.taunt -= dt;
      if (u.armorBuffT > 0) { u.armorBuffT -= dt; if (u.armorBuffT <= 0) u.armorBuff = 0; }
      this.tickStatus(u, dt);
      if (u.banish > 0) {
        u.banish -= dt;
        if (u.banish <= 0 && !u.dead) {
          const src = this.units.get(u.banishSrc);
          this.emit({ k: 'fx', n: 'unbanish', x: r1(u.x), y: r1(u.y) });
          this.damage(src || null, u, u.banishDmg, 'magic');
        }
        continue;
      }
      if (u.dead && u.kind !== 'hero') continue;
      if (u.kind === 'hero') this.updateHero(u, dt);
      else if (u.kind === 'creep') this.updateCreep(u, dt);
      else if (u === this.castle) this.updateCastle(u, dt);
      if (this.result) return;
    }

    this.rebuildGrid();
    this.separate();

    for (const u of this.units.values()) {
      if (u.dead && u.kind === 'creep') this.units.delete(u.id);
    }
  }

  // ---------- serialization ----------

  unitFlags(u) {
    let f = 0;
    if (u.atkAnim > 0) f |= FLAG.ATTACK;
    if (u.moving) f |= FLAG.MOVE;
    if (u.stun > 0) f |= FLAG.STUN;
    if (u.shield > 0) f |= FLAG.SHIELD;
    if (u.banish > 0) f |= FLAG.BANISH;
    if (u.taunt > 0) f |= FLAG.TAUNT;
    if (u.boss) f |= FLAG.BOSS;
    if (u.facing < 0) f |= FLAG.LEFT;
    if (u.dead) f |= FLAG.DEAD;
    if (u.phase === 1) f |= FLAG.PHASE1;
    if (u.phase === 2) f |= FLAG.PHASE2;
    if (u.faithT > 0) f |= FLAG.FAITH;
    if (u.slowT > 0) f |= FLAG.SLOW;
    if (u.poisonT > 0) f |= FLAG.POISON;
    if (u.missT > 0 || u.vulnT > 0 || u.weakT > 0 || u.loveT > 0) f |= FLAG.CURSE;
    if (u.hiddenT > 0) f |= FLAG.HIDDEN;
    if (u.absorb > 0) f |= FLAG.ABSORB;
    if (u.fearT > 0) f |= FLAG.FEAR;
    if (u.moveBuffT > 0 || u.atkBuffT > 0 || u.greedT > 0 || u.blessT > 0) f |= FLAG.BUFF;
    if (u.bossRageT > 0 || u.rageT > 0) f |= FLAG.RAGE;
    if (u.disarmT > 0) f |= FLAG.DISARM;
    return f;
  }

  snapshot(pid) {
    const u = [];
    const bosses = [];
    for (const x of this.units.values()) {
      if (x.dead && x.kind === 'hero') continue;
      u.push([
        x.id, TYPE_INDEX[x.type], x.team, Math.round(x.x * 10), Math.round(x.y * 10),
        Math.round((x.hp / x.maxHp) * 1000), this.unitFlags(x), x.slot ?? -1,
      ]);
      if (x.boss && !x.dead) bosses.push({ id: x.id, ty: x.type, hp: Math.round(x.hp), mhp: Math.round(x.maxHp), z: x.zone });
    }
    const heroes = [];
    for (const p of this.players.values()) {
      const h = this.units.get(p.heroId);
      if (!h) continue;
      heroes.push({ id: h.id, pid: p.pid, n: p.name, ty: h.type, s: p.slot, l: h.level, k: h.kills, d: h.dead ? 1 : 0, r: h.dead ? Math.ceil(h.respawnT) : 0, z: h.zone });
    }
    const me = this.heroOf(pid);
    if (me && bosses.length > 1) {
      // The HUD shows the first boss in the player's zone: the one they fight, else the closest.
      const fight = me.order?.id || me.target;
      const key = (b) => (b.id === fight ? -1 : Math.hypot(this.units.get(b.id).x - me.x, this.units.get(b.id).y - me.y));
      bosses.sort((a, b) => key(a) - key(b));
    }
    return {
      t: 's', tm: r2(this.time), w: this.wave, nw: Math.ceil(this.waveTimer),
      ca: [Math.round(this.castle.hp), Math.round(this.castle.maxHp)],
      bk: this.barracks.map((b) => Math.round((b.hp / b.maxHp) * 1000)),
      cp: this.camps.map((c) => (c.rest ? 0 : 1)), fw: this.finalWave, po: this.portalOpen ? 1 : 0, st: this.stage, gc: [this.guildDone ? GUILD_CHAIN.length : this.guildRound, GUILD_CHAIN.length], tk: this.totalKills,
      mu: this.mutators, ab: r2(this.ablass), inf: r2(this.inflation), cc: this.campCleared ? 1 : 0, af: this.artifactWon ? 1 : 0, cu: this.castleBuys, ar: this.archerBuys,
      res: this.result, u, h: heroes, b: bosses, me: me ? this.heroDetail(me) : null,
    };
  }

  heroDetail(h) {
    return {
      id: h.id, ty: h.type, lvl: h.level, xp: Math.floor(h.xp), xpn: xpToNext(h.level),
      hp: Math.round(h.hp), mhp: Math.round(h.maxHp), mp: Math.round(h.mp), mmp: Math.round(h.maxMp),
      str: Math.floor(h.tStr), agi: Math.floor(h.tAgi), int: Math.floor(h.tInt),
      dmg: Math.round(h.dmg), arm: r1(h.armor + h.armorBuff + h.auraArmor), as: r2(1 / h.atkCd), spd: r1(h.speed),
      gold: Math.floor(h.gold), kills: h.kills, pk: this.credit(h), items: h.items, ch: h.charges, cd: h.abCd.map(r1), tp: r1(h.tpCd), pc: [r1(h.potCd), r1(h.manaCd || 0)],
      dead: h.dead ? 1 : 0, resp: h.dead ? Math.ceil(h.respawnT) : 0, zone: h.zone,
      shop: this.canShop(h) ? 1 : 0, un: this.unlocks(h), tomes: h.tomes, tb: h.tomeBuys,
      rl: h.relics, dr: h.draft, dq: h.draftsQueued, cdr: r2(h.cdr), dealt: Math.round(h.dealt),
      mc: HEROES[h.type].abilities.map((k) => this.heroAbility(h, k).mana), aoe: r2(modMult(h.mods, 'aoe')),
      bl: h.blessT > 0 ? [h.blessK, Math.ceil(h.blessT), Math.round((Object.values(CAMP_BLESS[h.blessK])[0] - 1) * 100 * (h.blessP ?? 1))] : null,
    };
  }
}

function r1(v) {
  return Math.round(v * 10) / 10;
}
function r2(v) {
  return Math.round(v * 100) / 100;
}

export { inZone };
