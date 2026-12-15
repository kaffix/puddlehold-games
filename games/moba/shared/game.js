// Authoritative simulation of a 4 v 4 match. Runs on the Node server for multiplayer and inside
// the browser for singleplayer and peer-to-peer hosts, so it stays free of DOM and Node APIs.
import {
  HEROES, ABILITIES, CREEPS, BUILDINGS, ITEMS, TYPE_INDEX, TEAM_CREEPS, TOWER_TIER, pickableHeroes,
} from './data.js';
import {
  BASES, FOUNTAIN_RADIUS, SHOPS, SHOP_RADIUS, MARKETS, MARKET_RADIUS, LANE_KEYS, lanePath, TOWERS, BARRACKS,
  CAMPS, CAMP_BLESS, BLESS_TIME, BLESS_TIME_SMALL, OBJECTIVES, RUNE_SPOTS, RUNE_EVERY, RUNE_KINDS,
  VISION, TRUE_SIGHT, NEUTRAL, clampToZone, inZone,
} from './map.js';
import { updateBot, botBuild } from './bots.js';

export const TICK = 1 / 30;
export const MAX_PLAYERS = 8;
export const TEAM_SIZE = 4;
export const INV_SLOTS = 6;
export const AB_SLOTS = 4;
export const MAX_LEVEL = 18;
export const WAVE_INTERVAL = 30;
export const FIRST_WAVE = 15;
export const START_GOLD = 600;
export const PASSIVE_GOLD = 1.2;
export const ITEM_STACK_FALLOFF = 0.5;
export const ITEM_CAPS = { lifesteal: 0.4, cdr: 0.3, range: 0.4 };
export const CAPS = { cdr: 0.3, slow: 0.7, lifesteal: 0.4 };
// Ability strength per rank (index = rank); ultimates have three ranks.
export const RANK_MULT = [0, 0.6, 0.85, 1.1, 1.35];
export const ULT_RANK_MULT = [0, 0.75, 1, 1.25];
export const ULT_LEVELS = [6, 11, 16];
// Q, W and E have four ranks, the ultimate three: 15 points fill every ability.
export const MAX_RANKS = 3 * 4 + 3;
// A level-up past that gives every attribute this much instead of a point nobody can spend.
export const LATE_LEVEL_ATTR = 2;
// Seconds an unspent skill point waits for the player before the usual build spends it.
export const AUTO_LEARN_DELAY = 30;
// Hero against hero: spells hit for less, crowd control lasts shorter.
export const PVP_SPELL = 0.9;
export const PVP_CC = 0.6;
// Spring flask: radius, seconds, share of health and mana healed per second inside.
const SPRING = { r: 3.5, time: 12, heal: 0.07 };
// Creep and camp behaviour.
const CREEP_ACQUIRE = 6;
const CREEP_LEASH = 9;
const CAMP_AGGRO = 3.5;
const CAMP_LEASH = 9;
const CAMP_FIRST = 30;
const CAMP_EVERY = 60;
const CELL = 4;
const ASSIST_WINDOW = 15;
const ASSIST_RADIUS = 13;
const XP_RADIUS = 13;
// Bot strength (reaction, ability use, item timing).
export const BOT_DIFF = ['easy', 'normal', 'hard'];

export const FLAG = {
  ATTACK: 1, MOVE: 2, STUN: 4, SHIELD: 8, BANISH: 16, TAUNT: 32, BOSS: 64, LEFT: 128, DEAD: 256,
  PHASE1: 512, PHASE2: 1024, FAITH: 2048,
  SLOW: 4096, POISON: 8192, CURSE: 16384, HIDDEN: 32768, ABSORB: 65536, FEAR: 131072,
  BUFF: 262144, RAGE: 524288, DISARM: 1048576, INVULN: 2097152, CHANNEL: 4194304, AEGIS: 8388608,
};

const STATUS_TIMERS = [
  'slowT', 'poisonT', 'weakT', 'vulnT', 'missT', 'armorDebuffT', 'hiddenT', 'absorbT', 'undyingT',
  'dmgRedT', 'disarmT', 'fearT', 'rootT', 'moveBuffT', 'atkBuffT', 'fluffT', 'blessT', 'aggroT',
  'runeHasteT', 'runeDoubleT', 'silenceT', 'sleepT',
];

// The state lives in a plain object so a saved game (shared/save.js) can carry it.
export function mulberry32(st) {
  return () => {
    st.a = (st.a + 0x6d2b79f5) >>> 0;
    let t = st.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (rad) => Math.round((rad * 180) / Math.PI);
export function inCone(u, x, y, ang, half) {
  const d = Math.atan2(u.y - y, u.x - x) - ang;
  const wrapped = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(wrapped) <= half || Math.hypot(u.x - x, u.y - y) < 1;
}
const armorMult = (a) => (a >= 0 ? 1 / (1 + 0.06 * a) : 2 - Math.pow(0.94, -a));

export function xpToNext(level) {
  return 160 + 90 * level;
}

// Creeps grow a little stronger over time so late lanes still push.
export function creepGrowth(minutes) {
  return 1 + 0.02 * minutes;
}

// Basic abilities need these levels per rank; the ultimate needs ULT_LEVELS.
export function canLearn(h, slot) {
  const ult = slot === 3;
  const r = h.ranks[slot];
  if (h.skillPts <= 0) return false;
  if (ult) return r < 3 && h.level >= ULT_LEVELS[r];
  return r < 4 && h.level >= r * 2 + 1;
}

export function itemPrice(key) {
  return ITEMS[key]?.cost || 0;
}

export class Game {
  constructor(opts = {}) {
    this.rngState = { a: (opts.seed ?? 1337) >>> 0 };
    this.rng = mulberry32(this.rngState);
    // Heroes still waiting for their sprite sheets only join a preview game.
    this.allHeroes = !!opts.allHeroes;
    this.botDiff = BOT_DIFF.includes(opts.difficulty) ? opts.difficulty : 'normal';
    this.diffKey = this.botDiff;
    this.phase = 'lobby';
    this.time = 0;
    this.realTime = 0;
    this.nextId = 1;
    this.units = new Map();
    this.players = new Map();
    this.events = [];
    // Damage taken by player heroes since the last drain, sent as one 'hurt' event each.
    this.hurtBuf = new Map();
    this.timers = [];
    this.grid = new Map();
    this.wave = 0;
    this.waveTimer = FIRST_WAVE;
    this.spawnQueue = [];
    this.result = null;
    this.winner = -1;
    this.score = [0, 0];
    this.firstBlood = false;
    this.teamBuff = [0, 0];
    this.superLanes = [[false, false, false], [false, false, false]];
    this.hostPid = null;
    this.goldAcc = 0;
    this.rune = null;
    this.runeT = RUNE_EVERY;
    // Healing springs from the spring flask: { team, x, y, until }.
    this.springs = [];
    this.acc = 0;
    this.trueSight = [[], []];
    this.visTime = -1;
    this.vis = [new Set(), new Set()];
    this.visSrc = [[], []];
    // Lasting spell areas: { team, src, x, y, r, until }. They reveal their spot for the
    // caster's team until they run out, also after the caster died.
    this.spellVis = [];
    this.spellSrc = [[], []];
    // Camps: alive members and the next spawn check.
    this.camps = CAMPS.map((c) => ({ ...c, ids: [], t: CAMP_FIRST }));
    this.objectives = Object.fromEntries(Object.entries(OBJECTIVES).map(([k, o]) => [k, { ...o, key: k, id: 0, t: o.first }]));

    // Buildings of both teams. protectedBy: buildings that must fall before this one can be hurt.
    this.burgs = [];
    this.towers = [[], []];
    this.barracks = [[], []];
    for (let team = 0; team < 2; team++) {
      for (const t of TOWERS[team]) {
        const b = this.addBuilding('tower', t.x, t.y, team, TOWER_TIER[t.tier]);
        b.lane = t.lane; b.tier = t.tier;
        this.towers[team].push(b);
      }
      for (const r of BARRACKS[team]) {
        const b = this.addBuilding('barracks', r.x, r.y, team);
        b.lane = r.lane;
        this.barracks[team].push(b);
      }
      const base = BASES[team];
      this.burgs.push(this.addBuilding('burg', base.x, base.y, team));
    }
    for (let team = 0; team < 2; team++) {
      const tw = this.towers[team];
      for (const t of tw) {
        if (t.tier === 2) t.protectedBy = tw.filter((o) => o.tier === 1 && o.lane === t.lane).map((o) => o.id);
        if (t.tier === 3) t.protectedAny = this.barracks[team].map((b) => b.id);
      }
      for (const b of this.barracks[team]) b.protectedBy = tw.filter((o) => o.tier === 2 && o.lane === b.lane).map((o) => o.id);
      this.burgs[team].protectedBy = tw.filter((o) => o.tier === 3).map((o) => o.id);
    }

    // Eight seats, 0-3 Mumpitz and 4-7 Morast. Every seat always has a hero: a bot plays it
    // until a person takes the seat, and takes it back when that person leaves.
    this.seats = [];
    const pool = pickableHeroes(this.allHeroes);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const seat = { slot, team: slot < TEAM_SIZE ? 0 : 1, pid: null, heroId: 0, ownerKey: '' };
      this.seats.push(seat);
      this.makeHero(seat, pool[slot]);
      this.setBot(seat);
    }
    if (opts.autostart) this.start();
  }

  // ---------- entity creation ----------

  newUnit(props) {
    const u = {
      id: this.nextId++, x: 0, y: 0, zone: 'main', team: NEUTRAL, r: 0.5,
      hp: 1, maxHp: 1, mp: 0, maxMp: 0, armor: 0, dmg: 0, range: 1, atkCd: 1, atkT: 0, speed: 0,
      hpRegen: 0, mpRegen: 0, proj: null, target: 0, dead: false, facing: 1, atkAnim: 0, moving: false,
      stun: 0, shield: 0, taunt: 0, tauntId: 0,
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

  addBuilding(type, x, y, team, over = {}) {
    const d = { ...BUILDINGS[type], ...over };
    return this.newUnit({
      kind: 'building', type, team, x, y, r: d.radius, hp: d.hp, maxHp: d.hp, armor: d.armor,
      dmg: d.dmg || 0, range: d.range || 0, atkCd: d.atkCd || 1, proj: d.proj || null, bounty: d.gold || 0,
    });
  }

  spawnCreep(type, x, y, team, { hpMult = 1, dmgMult = 1, goldMult = 1, xpMult = 1, lane = -1 } = {}) {
    const d = CREEPS[type];
    const hp = Math.round(d.hp * hpMult);
    return this.newUnit({
      kind: 'creep', type, team, x, y, r: d.radius, hp, maxHp: hp, armor: d.armor,
      dmg: d.dmg * dmgMult, range: d.range, atkCd: d.atkCd, speed: d.speed, proj: d.proj || null,
      siege: !!d.siege, boss: !!d.boss, neutral: !!d.neutral, camp: null, role: d.role || null,
      gold: Math.round(d.gold * goldMult), xp: Math.round(d.xp * xpMult), lane, wp: 0,
      wanderT: 0, wx: x, wy: y, homeX: x, homeY: y, slamT: 6,
    });
  }

  makeHero(seat, heroType) {
    const old = seat.heroId && this.units.get(seat.heroId);
    if (old) this.units.delete(old.id);
    const d = HEROES[heroType];
    const h = this.newUnit({
      kind: 'hero', type: heroType, team: seat.team, slot: seat.slot, r: d.radius, range: d.range, proj: d.proj || null,
      str: d.str, agi: d.agi, int: d.int, level: 1, xp: 0, gold: START_GOLD,
      kills: 0, deaths: 0, assists: 0, lastHits: 0, denies: 0, streak: 0, dealt: 0,
      items: new Array(INV_SLOTS).fill(null), charges: new Array(INV_SLOTS).fill(0), abCd: new Array(AB_SLOTS).fill(0),
      ranks: [0, 0, 0, 0], skillPts: 1, learnT: 0,
      respawnT: 0, potCd: 0, rageT: 0, hasteT: 0, faithT: 0, faithTick: 0, cdr: 0, tpT: 0,
      order: null, castOrder: null, lifesteal: 0, chain: null, baseSpeed: 0, dmgBy: new Map(), revive: null,
    });
    seat.heroId = h.id;
    this.placeAtFountain(h);
    this.recalc(h, true);
    return h;
  }

  // ---------- seats and players ----------

  // A bot takes the seat: its player entry is keyed bot<slot>.
  setBot(seat) {
    const h = this.units.get(seat.heroId);
    const pid = `bot${seat.slot}`;
    seat.pid = pid;
    seat.bot = true;
    // A bot standing in for a player who just left keeps their gold for a minute, in case they come back.
    const calm = seat.ownerKey ? this.time + 60 : 0;
    this.players.set(pid, { pid, name: '', slot: seat.slot, heroId: seat.heroId, type: h.type, team: seat.team, bot: true, key: '', tab: '', ai: { lane: -1, mode: 'lane', t: 0, calm } });
  }

  seatOf(pid) {
    return this.seats.find((s) => s.pid === pid) || null;
  }

  humans() {
    return [...this.players.values()].filter((p) => !p.bot);
  }

  addPlayer(pid, name, heroType, key = '', teamPref = -1) {
    if (this.players.has(pid)) return this.players.get(pid);
    if (this.result) return null;
    key = typeof key === 'string' ? key.slice(0, 64) : '';
    const dot = key.indexOf('.');
    const tab = dot >= 0 ? key.slice(dot + 1) : '';
    if (dot >= 0) key = key.slice(0, dot);
    // Same tab again while its old connection lingers: that one is a ghost, hand its seat back.
    const ghost = key && [...this.players.values()].find((q) => !q.bot && q.key === key && q.tab === tab);
    if (ghost) this.removePlayer(ghost.pid);
    // A player who left comes back to the seat they had, if a bot still holds it.
    let seat = key ? this.seats.find((s) => s.bot && s.ownerKey === key) : null;
    if (!seat) {
      const pref = teamPref === 0 || teamPref === 1 ? teamPref : this.smallerTeam();
      const free = (team) => this.seats.filter((s) => s.bot && s.team === team);
      let cand = free(pref);
      if (!cand.length) cand = free(1 - pref);
      if (!cand.length) return null;
      seat = cand.find((s) => this.units.get(s.heroId)?.type === heroType) || cand[0];
    }
    this.takeSeat(seat, pid, name, key, tab);
    // A wish held by a bot is swapped over, as with a pick; one held by a human stays theirs.
    const holder = this.seats.find((s) => s !== seat && this.units.get(s.heroId)?.type === heroType);
    if (this.phase === 'lobby' && (!holder || holder.bot)) this.pickHero(pid, heroType);
    const p = this.players.get(pid);
    p.type = this.units.get(seat.heroId).type;
    p.heroId = seat.heroId;
    // Joined during the match: the hero comes with the seat, say so when it is not the wished one.
    if (this.phase !== 'lobby' && heroType && HEROES[heroType] && p.type !== heroType) {
      this.emit({ k: 'msg', pid, key: 'msg.lateHero', p: { name: `#${p.type}` } });
    }
    if (!this.hostPid || !this.players.has(this.hostPid)) this.hostPid = pid;
    this.emit({ k: 'msg', key: 'msg.joined', p: { name: p.name, team: seat.team } });
    return p;
  }

  smallerTeam() {
    const n = [0, 0];
    for (const p of this.players.values()) if (!p.bot) n[p.team]++;
    return n[1] < n[0] ? 1 : 0;
  }

  takeSeat(seat, pid, name, key, tab) {
    this.players.delete(seat.pid);
    seat.pid = pid;
    seat.bot = false;
    seat.ownerKey = key;
    const h = this.units.get(seat.heroId);
    h.order = null; h.castOrder = null; h.target = 0;
    this.players.set(pid, { pid, name: this.freeName(name), slot: seat.slot, heroId: seat.heroId, type: h.type, team: seat.team, bot: false, key, tab });
  }

  // Two players of one name (both left the field empty, say) get a number, so chat and reports
  // can tell them apart.
  freeName(name) {
    const base = String(name || '').trim().slice(0, 16) || 'Ritter';
    const taken = new Set(this.humans().map((q) => q.name));
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) {
      const n = `${base.slice(0, 13)} ${i}`;
      if (!taken.has(n)) return n;
    }
  }

  removePlayer(pid) {
    const p = this.players.get(pid);
    if (!p || p.bot) return;
    const seat = this.seatOf(pid);
    this.players.delete(pid);
    if (seat) this.setBot(seat);
    this.emit({ k: 'msg', key: 'msg.left', p: { name: p.name } });
    if (this.hostPid === pid) this.hostPid = this.humans()[0]?.pid ?? null;
  }

  // Lobby: a player moves to a free bot seat of the other team, keeping their hero choice.
  switchTeam(pid) {
    if (this.phase !== 'lobby') return;
    const p = this.players.get(pid);
    const seat = this.seatOf(pid);
    if (!p || !seat) return;
    const target = this.seats.find((s) => s.bot && s.team !== seat.team);
    if (!target) { this.emit({ k: 'err', pid, key: 'err.teamFull' }); return; }
    const type = this.units.get(seat.heroId).type;
    const botType = this.units.get(target.heroId).type;
    // The two seats trade heroes, so the player keeps theirs.
    this.makeHero(target, type);
    this.makeHero(seat, botType);
    this.players.delete(pid);
    // The old seat is no longer the player's: a rejoin must lead to the new one.
    seat.ownerKey = '';
    this.setBot(seat);
    this.takeSeat(target, pid, p.name, p.key, p.tab);
  }

  pickHero(pid, type) {
    if (this.phase !== 'lobby' || !pickableHeroes(this.allHeroes).includes(type)) return;
    const seat = this.seatOf(pid);
    if (!seat) return;
    const other = this.seats.find((s) => s !== seat && this.units.get(s.heroId)?.type === type);
    if (other && !other.bot) { this.emit({ k: 'err', pid, key: 'err.heroTaken' }); return; }
    const mine = this.units.get(seat.heroId).type;
    if (other) { this.makeHero(other, mine); this.players.get(other.pid).heroId = other.heroId; this.players.get(other.pid).type = mine; }
    this.makeHero(seat, type);
    const p = this.players.get(pid);
    p.heroId = seat.heroId; p.type = type;
  }

  start() {
    if (this.phase !== 'lobby') return;
    this.phase = 'play';
    for (const s of this.seats) {
      const h = this.units.get(s.heroId);
      this.placeAtFountain(h);
      h.order = null;
    }
    this.emit({ k: 'msg', key: 'msg.start' });
    this.emit({ k: 'start' });
  }

  heroOf(pid) {
    const p = this.players.get(pid);
    return p ? this.units.get(p.heroId) : null;
  }

  heroes(team = -1) {
    const out = [];
    for (const s of this.seats) {
      if (team >= 0 && s.team !== team) continue;
      const h = this.units.get(s.heroId);
      if (h) out.push(h);
    }
    return out;
  }

  playerOfHero(h) {
    return this.players.get(this.seats[h.slot]?.pid);
  }

  nameOf(h) {
    const p = this.playerOfHero(h);
    return p && !p.bot ? p.name : `#${h.type}`;
  }

  placeAtFountain(h) {
    const base = BASES[h.team];
    const i = h.slot % TEAM_SIZE;
    // Arc on the open side of the Burg, facing the map centre.
    const a = (h.team === 0 ? -Math.PI / 4 : (3 * Math.PI) / 4) + (i - 1.5) * 0.45;
    h.x = base.x + Math.cos(a) * 7;
    h.y = base.y + Math.sin(a) * 7;
    h.zone = 'main';
  }

  itemSum(h) {
    const s = { str: 0, agi: 0, int: 0, dmg: 0, armor: 0, hp: 0, hpRegen: 0, mpRegen: 0, speed: 0, atkSpeed: 0, lifesteal: 0, cdr: 0, range: 0, spellAmp: 0, chain: null };
    const copies = {};
    for (const key of h.items) {
      if (!key) continue;
      const it = ITEMS[key];
      if (it.kind !== 'item') continue;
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
    const str = h.str + it.str, agi = h.agi + it.agi, int = h.int + it.int;
    h.tStr = str; h.tAgi = agi; h.tInt = int;
    const prim = { str, agi, int }[d.primary];
    const hpFrac = h.maxHp > 1 ? h.hp / h.maxHp : 1;
    const mpFrac = h.maxMp > 0 ? h.mp / h.maxMp : 1;
    h.maxHp = 150 + str * 20 + it.hp;
    h.maxMp = 60 + int * 12;
    h.hp = fill ? h.maxHp : Math.max(1, h.maxHp * hpFrac);
    h.mp = fill ? h.maxMp : h.maxMp * mpFrac;
    h.dmg = (d.baseDmg + prim + it.dmg) * (d.dmgMult || 1);
    h.armor = 1 + agi * 0.15 + it.armor + (d.armor || 0);
    h.atkCd = Math.max(0.3, d.atkCd / (1 + agi * 0.012 + it.atkSpeed));
    h.baseSpeed = Math.min(8, d.speed + it.speed);
    h.speed = h.baseSpeed;
    h.hpRegen = 0.8 + str * 0.06 + it.hpRegen;
    h.mpRegen = 0.6 + int * 0.05 + it.mpRegen;
    h.lifesteal = Math.max(0, Math.min(CAPS.lifesteal, it.lifesteal));
    h.cdr = Math.max(0, Math.min(CAPS.cdr, it.cdr));
    h.range = d.range * (1 + Math.min(ITEM_CAPS.range, it.range));
    h.chain = it.chain;
    h.spellAmp = it.spellAmp + (d.spellAmp || 0);
  }

  // ---------- helpers ----------

  emit(ev) {
    this.events.push(ev);
  }

  drainEvents() {
    for (const [id, b] of this.hurtBuf) {
      const h = this.units.get(id);
      const pid = h && h.slot !== undefined ? this.seats[h.slot]?.pid : undefined;
      if (pid !== undefined && b.v >= 1) this.emit({ k: 'hurt', pid, v: Math.round(b.v), f: r2(b.v / h.maxHp), m: b.m, tw: b.tw });
    }
    this.hurtBuf.clear();
    const e = this.events;
    this.events = [];
    return e;
  }

  after(t, fn) {
    this.timers.push({ t, fn });
  }

  alive(u) {
    return u && !u.dead && this.units.has(u.id);
  }

  isEnemy(a, b) {
    return a.team !== b.team;
  }

  // A building that still has protectors standing takes no damage.
  invulnerable(u) {
    if (u.kind !== 'building') return false;
    if (u.protectedBy && u.protectedBy.some((id) => { const p = this.units.get(id); return p && !p.dead; })) return true;
    if (u.protectedAny && u.protectedAny.every((id) => { const p = this.units.get(id); return p && !p.dead; })) return true;
    return false;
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

  query(x, y, r, fn) {
    const reach = r + 5.5;
    const cx0 = Math.floor((x - reach) / CELL), cx1 = Math.floor((x + reach) / CELL);
    const cy0 = Math.floor((y - reach) / CELL), cy1 = Math.floor((y + reach) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const cell = this.grid.get(cx * 1000 + cy);
        if (!cell) continue;
        for (const u of cell) {
          if (u.dead) continue;
          if (Math.hypot(u.x - x, u.y - y) - u.r <= r) fn(u);
        }
      }
    }
  }

  // Enemies of src that spells can hit: no buildings, no wards, nothing invisible to src's team.
  enemiesAround(src, x, y, r) {
    const out = [];
    this.query(x, y, r, (u) => {
      if (!this.isEnemy(src, u) || u.kind === 'building' || u.kind === 'ward') return;
      if (src.team !== NEUTRAL && !this.revealed(u, src.team)) return;
      out.push(u);
    });
    return out;
  }

  // Hidden units (Robin's bush, the invisibility flask, scarecrows) are seen only by true sight.
  revealed(u, team) {
    if (u.team === team || team === NEUTRAL) return true;
    if (!(u.hiddenT > 0) && u.kind !== 'ward') return true;
    for (const s of this.trueSight[team]) if (Math.hypot(s.x - u.x, s.y - u.y) <= s.r) return true;
    return false;
  }

  nearestEnemy(src, r, { heroes = true, buildings = true, creeps = true, neutrals = true } = {}) {
    let best = null, bestD = Infinity;
    this.query(src.x, src.y, r, (u) => {
      if (!this.isEnemy(src, u)) return;
      if (u.kind === 'building' && (!buildings || this.invulnerable(u))) return;
      if (u.kind === 'hero' && !heroes) return;
      if (u.kind === 'creep' && !creeps) return;
      if (u.team === NEUTRAL && !neutrals) return;
      if (src.team !== NEUTRAL && !this.revealed(u, src.team)) return;
      let d = dist(src, u) - u.r;
      if (u.kind === 'building') d += 4;
      if (u.kind === 'hero' && src.kind !== 'hero') d += 3;
      if (d < bestD) { bestD = d; best = u; }
    });
    return best;
  }

  // Deny: your own lane creeps (or towers) under half health may be finished off by you.
  deniable(h, t) {
    return t && t.team === h.team && t !== h && (t.kind === 'creep' || (t.kind === 'building' && t.type === 'tower'))
      && !t.dead && t.hp < t.maxHp * (t.kind === 'building' ? 0.1 : 0.5);
  }

  // ---------- combat ----------

  damage(src, tgt, amount, type = 'phys') {
    if (!tgt || tgt.dead || tgt.shield > 0 || amount <= 0) return 0;
    if (tgt.kind === 'building' && this.invulnerable(tgt)) return 0;
    let amt = amount;
    if (tgt.kind === 'ward') amt = 1;
    else {
      if (src && src.blessT > 0) amt *= this.blessMult(src, 'dmg');
      if (src && src.kind === 'hero' && src.team < 2 && this.teamBuff[src.team]) amt *= 1 + 0.04 * this.teamBuff[src.team];
      if (type === 'phys') amt *= armorMult(tgt.armor + tgt.armorBuff + tgt.auraArmor - tgt.armorDebuff);
      if (src && src.weakT > 0) amt *= src.weakF;
      if (tgt.vulnT > 0) amt *= tgt.vulnF;
      if (tgt.dmgRedT > 0) amt *= tgt.dmgRedF;
      if (tgt.loveT > 0) { amt *= 1.5; tgt.loveDmg += amt; }
      // Casters had no item for spell damage (the staff now gives some).
      if (src && src.kind === 'hero' && type === 'magic' && src.spellAmp) amt *= 1 + src.spellAmp;
      if (src && src.kind === 'hero' && tgt.kind === 'hero' && type === 'magic') amt *= PVP_SPELL;
      if (tgt.kind === 'building') {
        if (src && src.kind === 'creep' && src.siege) amt *= 1.5;
        // Without attacking soldiers nearby, buildings shrug off most of the damage.
        if (src && !this.creepsNear(tgt, 1 - tgt.team, 10)) amt *= 0.5;
      }
      if (tgt.absorb > 0) {
        const soak = Math.min(tgt.absorb, amt);
        tgt.absorb -= soak; amt -= soak;
        if (amt <= 0) return 0;
      }
      if (tgt.fluffT > 0 && src && src.kind !== 'building') this.slow(src, 0.6, 1.5);
      if (tgt.undyingT > 0) amt = Math.min(amt, Math.max(0, tgt.hp - 1));
    }
    tgt.hp -= amt;
    if (tgt.kind === 'hero' && this.players.get(this.seats[tgt.slot]?.pid)?.bot === false) {
      const b = this.hurtBuf.get(tgt.id) || { v: 0, m: 0, tw: 0 };
      b.v += amt;
      if (type === 'magic') b.m = 1;
      if (src && src.kind === 'building') b.tw = 1;
      this.hurtBuf.set(tgt.id, b);
    }
    // A sleeper wakes up when hurt.
    if (tgt.sleepT > 0) { tgt.sleepT = 0; tgt.stun = 0; }
    if (src && src.kind === 'hero') {
      if (tgt.kind === 'hero') { src.dealt += Math.min(amt, amt + tgt.hp); tgt.dmgBy.set(src.id, this.time); src.aggroT = 2.5; }
    }
    const steal = src && src.kind === 'hero' ? src.lifesteal + (src.rageT > 0 ? 0.25 : 0) : 0;
    if (steal > 0 && type === 'phys' && !src.dead && tgt.kind !== 'building' && tgt.kind !== 'ward') this.healUnit(null, src, amt * steal, false);
    // Bosses and camp creeps turn on whoever hurts them.
    if (tgt.team === NEUTRAL && src && src.kind === 'hero' && !this.validTarget(tgt, tgt.target)) tgt.target = src.id;
    if (tgt.camp && src && src.kind === 'hero') {
      const camp = this.camps.find((k) => k.key === tgt.camp);
      for (const id of camp?.ids || []) {
        const m = this.units.get(id);
        if (m && !m.dead && !this.validTarget(m, m.target)) { m.target = src.id; m.returning = false; }
      }
    }
    if (tgt.hp <= 0) this.kill(tgt, src);
    return amt;
  }

  creepsNear(u, team, r) {
    let found = false;
    this.query(u.x, u.y, r, (c) => { if (!found && c.kind === 'creep' && c.team === team) found = true; });
    return found;
  }

  stunUnit(u, t) {
    if (u.kind === 'building' || u.kind === 'ward') return;
    if (u.boss) t = Math.min(t, 0.4);
    else if (u.kind === 'hero') t *= PVP_CC;
    u.stun = Math.max(u.stun, t);
    if (u.kind === 'hero' && u.tpT > 0) this.cancelTp(u);
  }

  attack(u, tgt) {
    u.atkT = u.atkCd * (u.rageT > 0 ? 0.6 : u.hasteT > 0 ? 0.55 : 1) * (u.atkBuffT > 0 ? u.atkBuffF : 1) / this.blessMult(u, 'atkSpeed');
    u.atkAnim = Math.min(0.35, u.atkCd * 0.6);
    u.facing = (tgt.x - tgt.y) - (u.x - u.y) >= 0 ? 1 : -1;
    let dmg = u.dmg;
    if (u.rageT > 0) dmg *= 1.6;
    if (u.runeDoubleT > 0) dmg *= 2;
    // Any attack out of hiding gives the attacker away; an ambush bonus only counts while hidden.
    if (u.hiddenT > 0 || u.ambush) {
      if (u.hiddenT > 0 && u.ambush) dmg *= u.ambush;
      u.ambush = 0; u.hiddenT = 0;
    }
    if (u.missT > 0 && this.rng() < u.missP) return;
    if (u.kind === 'creep' && tgt.kind === 'hero') dmg *= 1;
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
    this.damage(u, tgt, dmg, 'phys');
    if (u.kind === 'hero' && u.chain && this.rng() < u.chain.chance && !u.dead && tgt.kind !== 'building') this.chainLightning(u, tgt, u.chain);
  }

  chainLightning(u, first, chain) {
    const hitSet = new Set();
    let cur = first;
    const pts = [[r1(u.x), r1(u.y)]];
    const dmg = chain.dmg + u.dmg * 0.3;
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

  // Hero who gets the credit when src is not a hero (a tower, creep or poison without owner).
  creditHero(src) {
    if (!src) return null;
    if (src.kind === 'hero') return src;
    // Summons earn for the hero who called them.
    if (src.summon) { const o = this.units.get(src.owner); if (o) return o; }
    return null;
  }

  kill(u, src) {
    if (u.dead) return;
    u.dead = true;
    u.hp = 0;
    this.emit({ k: 'death', ty: u.type, x: r1(u.x), y: r1(u.y), id: u.id });
    if (u.kind === 'hero') { this.killHero(u, src); return; }
    if (u.kind === 'building') { this.killBuilding(u, src); return; }
    if (u.kind === 'ward') { this.units.delete(u.id); return; }

    const killer = this.creditHero(src);
    const denied = killer && killer.team === u.team;
    if (killer && !denied) {
      killer.lastHits++;
      const bounty = Math.round(u.gold * this.greedBonus(killer));
      killer.gold += bounty;
      this.emit({ k: 'gold', pid: this.seats[killer.slot].pid, x: r1(u.x), y: r1(u.y), v: bounty });
      if (u.taxMark === killer.id) {
        const bonus = Math.round(u.gold * 0.8 + 20);
        killer.gold += bonus;
        this.emit({ k: 'gold', pid: this.seats[killer.slot].pid, x: r1(u.x), y: r1(u.y), v: bonus, tax: 1 });
      }
    }
    if (denied) {
      killer.denies++;
      this.emit({ k: 'fx', n: 'deny', x: r1(u.x), y: r1(u.y) });
    }
    // Experience goes to the heroes of the side that fought this unit.
    const xpTeam = u.team === NEUTRAL ? (src ? src.team : -1) : 1 - u.team;
    if (xpTeam === 0 || xpTeam === 1) {
      const near = this.heroes(xpTeam).filter((h) => !h.dead && dist(h, u) < XP_RADIUS);
      if (near.length) {
        const share = (u.xp * (denied ? 0.5 : 1)) / Math.pow(near.length, 0.75);
        for (const h of near) this.giveXp(h, share);
      }
    }
    // Camp ids are pruned only once per tick, so a flask of area damage can drop two members at
    // once: the blessing goes with the kill that leaves no living member.
    for (const c of this.camps) {
      if (u.camp !== c.key || !killer || !c.ids.includes(u.id)) continue;
      if (c.ids.every((id) => id === u.id || !(this.units.get(id) && !this.units.get(id).dead))) this.blessCamp(c, killer.team);
    }
    for (const o of Object.values(this.objectives)) if (o.id === u.id) this.onObjective(o, u, src);
  }

  killHero(u, src) {
    // The Ablassbrief forgives one death: back on the spot after three seconds.
    const aegis = u.items.indexOf('ablass');
    if (aegis >= 0) {
      u.items[aegis] = null;
      u.respawnT = 3;
      u.revive = { x: u.x, y: u.y };
      this.emit({ k: 'msg', key: 'msg.aegisUsed', p: { name: this.nameOf(u), team: u.team } });
      this.clearOnDeath(u);
      return;
    }
    u.respawnT = Math.min(42, 6 + 2 * u.level);
    this.clearOnDeath(u);
    u.deaths++;
    const loss = Math.min(u.gold, 20 * u.level);
    u.gold -= loss;
    const enemy = 1 - u.team;
    // Summons (Kaveh's insurgents, the forty thieves) kill for the hero who called them.
    const credit = this.creditHero(src);
    const killer = credit && credit.team === enemy ? credit : null;
    // Assists: enemy heroes who hurt the victim lately or stood close by.
    const helpers = this.heroes(enemy).filter((h) => h !== killer && !h.dead
      && ((u.dmgBy.get(h.id) ?? -99) > this.time - ASSIST_WINDOW || dist(h, u) < ASSIST_RADIUS));
    const streakBonus = u.streak >= 3 ? Math.min(400, 60 * (u.streak - 2)) : 0;
    const bounty = 180 + 8 * u.level + streakBonus;
    if (killer) {
      killer.kills++;
      killer.streak++;
      killer.gold += bounty;
      this.emit({ k: 'gold', pid: this.seats[killer.slot].pid, x: r1(u.x), y: r1(u.y), v: bounty });
    }
    const share = Math.round((60 + 6 * u.level) * (killer ? 1 : 1.6));
    for (const h of helpers) {
      h.assists++;
      h.gold += share;
      this.emit({ k: 'gold', pid: this.seats[h.slot].pid, x: r1(u.x), y: r1(u.y), v: share });
    }
    // Experience for the kill, shared by the enemy heroes nearby.
    const xpNear = this.heroes(enemy).filter((h) => !h.dead && (h === killer || dist(h, u) < XP_RADIUS));
    if (xpNear.length) {
      const xp = (100 + 35 * u.level) / Math.pow(xpNear.length, 0.75);
      for (const h of xpNear) this.giveXp(h, xp);
    }
    this.score[enemy]++;
    const victimName = this.nameOf(u);
    if (killer) {
      this.emit({ k: 'kill', a: this.nameOf(killer), at: killer.type, as: killer.slot, b: victimName, bt: u.type, bs: u.slot, g: bounty });
      if (!this.firstBlood) { this.firstBlood = true; this.emit({ k: 'msg', key: 'msg.firstBlood', p: { name: this.nameOf(killer), team: killer.team } }); }
      if (killer.streak >= 3) this.emit({ k: 'msg', key: `msg.streak${Math.min(killer.streak, 8)}`, p: { name: this.nameOf(killer), team: killer.team } });
    } else {
      this.emit({ k: 'kill', a: '', at: src?.type || '', as: -1, b: victimName, bt: u.type, bs: u.slot, g: 0 });
    }
    if (u.streak >= 3) this.emit({ k: 'msg', key: 'msg.streakEnded', p: { name: victimName, team: u.team } });
    u.streak = 0;
    u.dmgBy.clear();
  }

  // Every lasting effect on a hero ends with its death, also one the Ablassbrief forgives:
  // a love mark or a stun must not carry over into the second life.
  clearOnDeath(u) {
    u.faithT = 0; u.rageT = 0; u.hasteT = 0; u.greedT = 0; u.tpT = 0;
    for (const k of STATUS_TIMERS) u[k] = 0;
    u.absorb = 0; u.poisonDps = 0; u.loveT = 0; u.loveDmg = 0; u.ambush = 0;
    u.stun = 0; u.taunt = 0; u.shield = 0; u.armorBuff = 0; u.armorBuffT = 0;
    u.order = null; u.castOrder = null; u.target = 0;
  }

  killBuilding(u, src) {
    const enemy = 1 - u.team;
    if (u.type === 'burg') {
      this.result = 'end';
      this.winner = enemy;
      this.phase = 'end';
      this.emit({ k: 'end', win: enemy });
      return;
    }
    // Team gold for everyone on the side that brought it down, a bonus for the last hit.
    for (const h of this.heroes(enemy)) h.gold += Math.round(u.bounty * 0.5);
    const killer = this.creditHero(src);
    if (killer && killer.team === enemy) {
      killer.gold += Math.round(u.bounty * 0.5);
      this.emit({ k: 'gold', pid: this.seats[killer.slot].pid, x: r1(u.x), y: r1(u.y), v: Math.round(u.bounty) });
    } else if (killer && killer.team === u.team) {
      killer.denies++;
      this.emit({ k: 'fx', n: 'deny', x: r1(u.x), y: r1(u.y) });
    }
    if (u.type === 'barracks') {
      this.superLanes[enemy][u.lane] = true;
      this.emit({ k: 'msg', key: 'msg.barracksDown', p: { lane: LANE_KEYS[u.lane], team: u.team } });
    } else {
      this.emit({ k: 'msg', key: 'msg.towerDown', p: { lane: u.lane >= 0 ? LANE_KEYS[u.lane] : 'base', team: u.team, tier: u.tier } });
    }
  }

  giveXp(h, amount) {
    if (h.level >= MAX_LEVEL) return;
    h.xp += amount;
    let leveled = false;
    while (h.level < MAX_LEVEL && h.xp >= xpToNext(h.level)) {
      h.xp -= xpToNext(h.level);
      this.levelUp(h);
      leveled = true;
    }
    if (h.level >= MAX_LEVEL) h.xp = 0;
    if (leveled) this.emit({ k: 'fx', n: 'level', x: r1(h.x), y: r1(h.y), id: h.id });
  }

  levelUp(h) {
    const g = HEROES[h.type].gain;
    h.level++;
    const ranks = h.ranks.reduce((a, b) => a + b, 0);
    if (ranks + h.skillPts < MAX_RANKS) h.skillPts++;
    else { h.str += LATE_LEVEL_ATTR; h.agi += LATE_LEVEL_ATTR; h.int += LATE_LEVEL_ATTR; }
    h.str += g.str; h.agi += g.agi; h.int += g.int;
    this.recalc(h);
    h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.1);
  }

  learn(h, slot) {
    if (slot < 0 || slot >= AB_SLOTS || !canLearn(h, slot)) return false;
    h.ranks[slot]++;
    h.skillPts--;
    h.learnT = 0;
    this.emit({ k: 'learn', pid: this.seats[h.slot].pid, slot, rank: h.ranks[slot] });
    return true;
  }

  // Unspent points are spent along the hero's usual build after a while (at once for bots).
  autoLearn(h) {
    const order = botBuild(h.type);
    for (const slot of [3, ...order]) if (this.learn(h, slot)) return true;
    for (let s = 0; s < AB_SLOTS; s++) if (this.learn(h, s)) return true;
    return false;
  }

  // ---------- waves ----------

  minutes() {
    return this.time / 60;
  }

  spawnWave() {
    this.wave++;
    const growth = creepGrowth(this.minutes());
    for (let team = 0; team < 2; team++) {
      const fig = TEAM_CREEPS[team];
      for (let lane = 0; lane < 3; lane++) {
        const sup = this.superLanes[team][lane];
        const scale = { hpMult: growth * (sup ? 1.5 : 1), dmgMult: growth * (sup ? 1.5 : 1), goldMult: sup ? 0.7 : 1, xpMult: sup ? 0.8 : 1, lane };
        const list = [fig.melee, fig.melee, fig.melee, fig.ranged];
        if (this.wave % 5 === 0) list.push(fig.siege);
        list.forEach((type, i) => this.spawnQueue.push({ t: i * 0.35, type, team, lane, scale }));
      }
    }
  }

  updateWaves(dt) {
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = WAVE_INTERVAL;
      this.spawnWave();
    }
    for (let i = this.spawnQueue.length - 1; i >= 0; i--) {
      const s = this.spawnQueue[i];
      s.t -= dt;
      if (s.t > 0) continue;
      this.spawnQueue.splice(i, 1);
      const start = lanePath(s.team, s.lane)[0];
      const c = this.spawnCreep(s.type, start.x + (this.rng() - 0.5) * 1.6, start.y + (this.rng() - 0.5) * 1.6, s.team, s.scale);
      c.wp = 1;
    }
  }

  // ---------- jungle, objectives, flasks ----------

  updateCamps(dt) {
    const growth = creepGrowth(this.minutes());
    for (const c of this.camps) {
      c.ids = c.ids.filter((id) => { const u = this.units.get(id); return u && !u.dead; });
      c.t -= dt;
      if (c.t > 0) continue;
      c.t = CAMP_EVERY;
      if (c.ids.length) continue;
      // A camp only comes back when nobody stands on it.
      if (this.heroes().some((h) => !h.dead && Math.hypot(h.x - c.x, h.y - c.y) < c.r + 3)) continue;
      c.mix.forEach((type, i) => {
        const a = (i / c.mix.length) * Math.PI * 2;
        const u = this.spawnCreep(type, c.x + Math.cos(a) * 1.6, c.y + Math.sin(a) * 1.6, NEUTRAL, { hpMult: growth, dmgMult: growth, goldMult: 1 + this.minutes() * 0.01, xpMult: growth });
        u.camp = c.key; u.homeX = c.x; u.homeY = c.y;
        c.ids.push(u.id);
      });
    }
  }

  blessCamp(c, team) {
    const time = c.small ? BLESS_TIME_SMALL : BLESS_TIME;
    for (const h of this.heroes(team)) {
      if (h.dead || Math.hypot(h.x - c.x, h.y - c.y) > c.r + CAMP_LEASH + 2) continue;
      h.blessK = c.bless; h.blessT = time;
      this.emit({ k: 'fx', n: 'level', x: r1(h.x), y: r1(h.y), id: h.id });
      this.emit({ k: 'msg', pid: this.seats[h.slot].pid, key: 'msg.blessed', p: { bless: c.bless } });
    }
  }

  blessMult(u, key) {
    if (!(u.blessT > 0) || !u.blessK) return 1;
    return CAMP_BLESS[u.blessK][key] || 1;
  }

  updateObjectives(dt) {
    for (const o of Object.values(this.objectives)) {
      if (o.id) continue;
      o.t -= dt;
      if (o.t > 0) continue;
      const growth = creepGrowth(this.minutes());
      const u = this.spawnCreep(o.type, o.x, o.y, NEUTRAL, { hpMult: growth, dmgMult: growth });
      u.homeX = o.x; u.homeY = o.y; u.objective = o.key;
      o.id = u.id;
      this.emit({ k: 'msg', key: `msg.${o.key}Awake` });
    }
  }

  onObjective(o, u, src) {
    o.id = 0;
    o.t = o.every;
    const team = src && src.team < 2 ? src.team : -1;
    if (team < 0) return;
    if (o.key === 'troll') {
      for (const h of this.heroes(team)) h.gold += 150;
      // The Ablassbrief goes to the last hitter, or the nearest hero of the team.
      let to = this.creditHero(src);
      if (!to) to = this.heroes(team).filter((h) => !h.dead).sort((a, b) => dist(a, u) - dist(b, u))[0];
      if (to) {
        const slot = to.items.indexOf(null);
        if (slot >= 0 && !to.items.includes('ablass')) {
          to.items[slot] = 'ablass';
          this.emit({ k: 'msg', key: 'msg.aegis', p: { name: this.nameOf(to), team } });
        } else {
          to.gold += 600;
          this.emit({ k: 'msg', key: 'msg.trollGold', p: { name: this.nameOf(to), team } });
        }
      }
    } else if (o.key === 'chicken') {
      this.teamBuff[team] = Math.min(4, this.teamBuff[team] + 1);
      for (const h of this.heroes(team)) h.gold += 80;
      this.emit({ k: 'msg', key: 'msg.chickenDown', p: { team, n: this.teamBuff[team] } });
    }
  }

  // Bosses wind up a telegraphed slam on their target every few seconds.
  bossSlam(c, dt) {
    c.slamT -= dt;
    if (c.slamT > 0) return;
    const t = this.validTarget(c, c.target);
    if (!t) { c.slamT = 1; return; }
    c.slamT = c.type === 'cavetroll' ? 7 : 6;
    const x = t.x, y = t.y, r = c.type === 'cavetroll' ? 3.2 : 4;
    this.tele(c, { shape: 'circle', x, y, r, d: 1.2, kind: 'danger', ab: 'bossAoe' });
    this.emit({ k: 'fx', n: 'slamWarn', x: r1(x), y: r1(y), r, d: 1.2 });
    this.after(1.2, () => {
      if (c.dead) return;
      this.emit({ k: 'fx', n: 'slam', x: r1(x), y: r1(y), r });
      for (const e of this.enemiesAround(c, x, y, r)) {
        this.damage(c, e, c.dmg * 1.6, 'magic');
        if (e.dead) continue;
        if (c.type === 'cavetroll') this.stunUnit(e, 1.2);
        else this.knockback(e, x, y, 3);
      }
    });
  }

  updateRune(dt) {
    if (this.rune) {
      const r = this.rune;
      for (const h of this.heroes()) {
        if (h.dead || Math.hypot(h.x - r.x, h.y - r.y) > 1.4) continue;
        this.takeRune(h, r.k);
        this.rune = null;
        break;
      }
    }
    this.runeT -= dt;
    if (this.runeT > 0) return;
    this.runeT = RUNE_EVERY;
    const spot = RUNE_SPOTS[Math.floor(this.rng() * RUNE_SPOTS.length)];
    this.rune = { x: spot.x, y: spot.y, k: RUNE_KINDS[Math.floor(this.rng() * RUNE_KINDS.length)] };
    this.emit({ k: 'msg', key: 'msg.rune' });
  }

  takeRune(h, k) {
    if (k === 'haste') { h.runeHasteT = 25; }
    else if (k === 'double') { h.runeDoubleT = 30; }
    else if (k === 'invis') { h.hiddenT = 30; h.ambush = 1.3; for (const u of this.units.values()) if (u.target === h.id && u.team !== h.team) u.target = 0; }
    else if (k === 'regen') {
      // The spring flask: a healing spring at the spot for the whole team, not a full refill.
      this.springs.push({ team: h.team, x: h.x, y: h.y, until: this.time + SPRING.time });
      this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: SPRING.r, d: SPRING.time, kind: 'heal', ab: 'spring' });
    }
    this.emit({ k: 'fx', n: 'tome', x: r1(h.x), y: r1(h.y), id: h.id });
    this.emit({ k: 'msg', key: `msg.rune_${k}`, p: { name: this.nameOf(h), team: h.team } });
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
    clampToZone('main', u);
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
    if (!t || t.dead) return null;
    if (!this.isEnemy(u, t) && !(u.kind === 'hero' && this.deniable(u, t))) return null;
    if (u.team !== NEUTRAL && !this.revealed(t, u.team)) return null;
    return t;
  }

  updateHero(h, dt) {
    // Cooldowns keep running while the hero waits to respawn.
    for (let i = 0; i < AB_SLOTS; i++) h.abCd[i] = Math.max(0, h.abCd[i] - dt);
    h.potCd = Math.max(0, h.potCd - dt);
    if (h.dead) {
      h.respawnT -= dt;
      if (h.respawnT <= 0) {
        h.dead = false;
        if (h.revive) { h.x = h.revive.x; h.y = h.revive.y; h.revive = null; } else this.placeAtFountain(h);
        h.hp = h.maxHp; h.mp = h.maxMp;
        this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
      }
      return;
    }
    const regenBuff = h.team < 2 ? 2 * this.teamBuff[h.team] : 0;
    h.hp = Math.min(h.maxHp, h.hp + (h.hpRegen + h.auraRegen + regenBuff) * dt);
    h.mp = Math.min(h.maxMp, h.mp + h.mpRegen * dt);
    for (const s of this.springs) {
      if (s.team !== h.team || s.until <= this.time || Math.hypot(h.x - s.x, h.y - s.y) > SPRING.r) continue;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * SPRING.heal * dt);
      h.mp = Math.min(h.maxMp, h.mp + h.maxMp * SPRING.heal * dt);
    }
    // The fountain at the own Burg heals quickly.
    const base = BASES[h.team];
    if (Math.hypot(h.x - base.x, h.y - base.y) < FOUNTAIN_RADIUS) {
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.06 * dt);
      h.mp = Math.min(h.maxMp, h.mp + h.maxMp * 0.06 * dt);
    }
    h.rageT = Math.max(0, h.rageT - dt);
    h.hasteT = Math.max(0, h.hasteT - dt);
    if (h.skillPts > 0 && this.phase === 'play') {
      h.learnT += dt;
      if (h.learnT > AUTO_LEARN_DELAY) this.autoLearn(h);
    }
    if (h.faithT > 0) this.faithPulse(h, dt);
    if (h.tpT > 0) {
      h.tpT -= dt;
      if (h.tpT <= 0) {
        this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
        this.placeAtFountain(h);
        this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y) });
        h.order = null; h.castOrder = null; h.target = 0;
      }
      return;
    }
    if (h.stun > 0) return;
    if (h.fearT > 0) { this.flee(h, dt); return; }
    // A taunt forces the hero to attack the taunter.
    if (h.taunt > 0) {
      const t = this.validTarget(h, h.tauntId);
      if (t) { this.engage(h, t, dt); return; }
    }

    if (h.castOrder) {
      const co = h.castOrder;
      const ab = ABILITIES[HEROES[h.type].abilities[co.slot]];
      let tx = co.x, ty = co.y;
      if (ab.target === 'unit') {
        const t = this.validTarget(h, co.id) || this.allyTarget(h, co.id);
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
    if (o && o.k === 'amove') {
      const t = this.nearestEnemy(h, 7);
      if (t) { this.engage(h, t, dt); return; }
      if (this.moveToward(h, o.x, o.y, dt)) h.order = null;
      return;
    }
    if (o && o.k === 'attack') {
      const t = this.validTarget(h, o.id);
      if (!t) h.order = null;
      else { this.engage(h, t, dt); return; }
    }
    if (o && o.k === 'hold') {
      const t = this.nearestEnemy(h, h.range + 0.5);
      if (t && dist(h, t) - h.r - t.r <= h.range && h.atkT <= 0 && !(h.disarmT > 0)) this.attack(h, t);
      return;
    }
    let t = this.validTarget(h, h.target);
    if (t && (dist(h, t) > 9 + t.r || (t.kind === 'building' && this.invulnerable(t)))) t = null;
    if (!t) t = this.nearestEnemy(h, 6, { neutrals: false });
    h.target = t ? t.id : 0;
    if (t) this.engage(h, t, dt);
  }

  // Unit-target spells on allies (heals and buffs) accept a friendly hero.
  allyTarget(h, id) {
    const t = id && this.units.get(id);
    return t && !t.dead && t.team === h.team && t.kind === 'hero' ? t : null;
  }

  updateCreep(c, dt) {
    if (c.stun > 0) return;
    if (c.fearT > 0) { this.flee(c, dt); return; }
    if (c.team === NEUTRAL) { this.updateNeutral(c, dt); return; }
    if (c.summon) { this.updateSummon(c, dt); return; }

    let t = null;
    if (c.taunt > 0) t = this.validTarget(c, c.tauntId);
    // Creeps defend their heroes: an enemy hero who attacks one of theirs draws their fire.
    if (!t) {
      this.query(c.x, c.y, CREEP_ACQUIRE, (u) => {
        if (!t && u.kind === 'hero' && u.team !== c.team && u.aggroT > 0 && this.revealed(u, c.team)) t = u;
      });
    }
    if (!t) {
      t = this.validTarget(c, c.target);
      if (t && (dist(c, t) - t.r > CREEP_LEASH || t.team === NEUTRAL)) t = null;
    }
    if (!t) t = this.nearestEnemy(c, CREEP_ACQUIRE, { neutrals: false });
    c.target = t ? t.id : 0;
    if (t) { this.engage(c, t, dt); return; }

    const path = lanePath(c.team, c.lane);
    if (c.wp < path.length) {
      const p = path[c.wp];
      if (this.moveToward(c, p.x, p.y, dt) || Math.hypot(p.x - c.x, p.y - c.y) < 1.2) c.wp++;
    } else {
      const burg = this.burgs[1 - c.team];
      if (!burg.dead) this.engage(c, burg, dt);
    }
  }

  // Summoned helpers fight around their hero and vanish when their time is up.
  updateSummon(c, dt) {
    c.lifeT -= dt;
    const owner = this.units.get(c.owner);
    if (c.lifeT <= 0 || !owner) { c.dead = true; this.emit({ k: 'fx', n: 'tp', x: r1(c.x), y: r1(c.y) }); return; }
    let t = this.validTarget(c, c.target);
    if (t && dist(t, owner) > 12) t = null;
    if (!t) t = this.nearestEnemy(c, 8, { neutrals: false });
    c.target = t ? t.id : 0;
    if (t) { this.engage(c, t, dt); return; }
    if (dist(c, owner) > 3) this.moveToward(c, owner.x, owner.y, dt);
  }

  summon(h, type, n, life, { hpMult = 1, dmgMult = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = clampToZone('main', { x: h.x + Math.cos(a) * 1.5, y: h.y + Math.sin(a) * 1.5 });
      const c = this.spawnCreep(type, p.x, p.y, h.team, { hpMult, dmgMult, goldMult: 0.3, xpMult: 0.3 });
      c.summon = true; c.owner = h.id; c.lifeT = life;
    }
    this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y), r: 2, src: h.id });
  }

  sleepUnit(u, t) {
    if (u.kind === 'building' || u.kind === 'ward') return;
    this.stunUnit(u, t);
    u.sleepT = u.stun;
  }

  blink(h, x, y, range) {
    const d = Math.hypot(x - h.x, y - h.y);
    const k = d > range ? range / d : 1;
    const p = clampToZone('main', { x: h.x + (x - h.x) * k, y: h.y + (y - h.y) * k });
    this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y), src: h.id });
    h.x = p.x; h.y = p.y;
    h.order = null;
    this.emit({ k: 'fx', n: 'tp', x: r1(h.x), y: r1(h.y), src: h.id });
  }

  // Camp creeps and bosses: idle at home, fight back as a pack, give up the chase and heal.
  updateNeutral(c, dt) {
    if (c.boss) this.bossSlam(c, dt);
    const camp = c.camp ? this.camps.find((k) => k.key === c.camp) : null;
    const hx = c.homeX, hy = c.homeY, hr = camp ? camp.r : 3;
    let t = this.validTarget(c, c.target);
    const away = Math.hypot(c.x - hx, c.y - hy);
    if (t && (away > hr + CAMP_LEASH || Math.hypot(t.x - hx, t.y - hy) > hr + CAMP_LEASH + 2 || t.kind !== 'hero')) t = null;
    if (!t && !c.returning) t = this.nearestEnemy(c, CAMP_AGGRO, { buildings: false, creeps: false });
    c.target = t ? t.id : 0;
    if (t) { this.engage(c, t, dt); return; }
    if (away > hr) {
      c.returning = true;
      c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.15 * dt);
      this.moveToward(c, hx, hy, dt);
      return;
    }
    c.returning = false;
    if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.05 * dt);
    c.wanderT -= dt;
    if (c.wanderT <= 0) {
      c.wanderT = 3 + this.rng() * 4;
      const a = this.rng() * Math.PI * 2, r = this.rng() * (hr - 1);
      c.wx = hx + Math.cos(a) * r; c.wy = hy + Math.sin(a) * r;
    }
    const old = c.speed;
    c.speed = old * 0.3;
    this.moveToward(c, c.wx, c.wy, dt);
    c.speed = old;
  }

  // Towers keep shooting their target, but switch to a hero who attacks one of their heroes.
  updateTower(b, dt) {
    if (b.atkT > 0) return;
    const reach = b.range + b.r;
    let t = null;
    this.query(b.x, b.y, reach, (u) => {
      if (!t && u.kind === 'hero' && u.team === 1 - b.team && u.aggroT > 0 && !u.dead && this.revealed(u, b.team)
        && this.heroes(b.team).some((a) => !a.dead && dist(a, b) < reach + 4 && a.dmgBy.get(u.id) > this.time - 2.5)) t = u;
    });
    if (!t) {
      const cur = this.validTarget(b, b.target);
      if (cur && dist(b, cur) - cur.r <= reach && cur.team !== NEUTRAL) t = cur;
    }
    if (!t) {
      let best = null, bd = Infinity;
      this.query(b.x, b.y, reach, (u) => {
        if (u.team !== 1 - b.team || u.kind === 'building' || u.kind === 'ward' || !this.revealed(u, b.team)) return;
        const d = dist(b, u) + (u.kind === 'hero' ? 100 : 0);
        if (d < bd) { bd = d; best = u; }
      });
      t = best;
    }
    b.target = t ? t.id : 0;
    if (t) this.attack(b, t);
  }

  // The Burg defends its fountain: two arrows at a time, heroes first.
  updateBurg(b, dt) {
    if (b.atkT > 0) return;
    const foes = this.enemiesAround(b, b.x, b.y, b.range + b.r)
      .filter((e) => e.team !== NEUTRAL)
      .map((e) => [dist(b, e) - (e.kind === 'hero' ? 30 : 0), e]).sort((a, c) => a[0] - c[0]).slice(0, BUILDINGS.burg.volley);
    for (const [, e] of foes) this.attack(b, e);
  }

  // Jeanne's passive aura is recomputed every tick so it ends as soon as she leaves.
  applyAuras() {
    for (const u of this.units.values()) { u.auraArmor = 0; u.auraRegen = 0; }
    for (const j of this.heroes()) {
      if (j.dead || j.type !== 'jeanne') continue;
      const armor = 3 + j.tStr * 0.02, regen = 1.5 + j.tStr * 0.03;
      this.query(j.x, j.y, ABILITIES.holyAura.radius, (u) => {
        if (u.team !== j.team || u.kind === 'building') return;
        u.auraArmor = Math.max(u.auraArmor, armor);
        u.auraRegen = Math.max(u.auraRegen, regen);
      });
    }
  }

  separate() {
    for (const cell of this.grid.values()) {
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i];
        if (a.kind === 'building' || a.kind === 'ward') continue;
        for (let j = i + 1; j < cell.length; j++) {
          const b = cell[j];
          if (b.kind === 'building' || b.kind === 'ward') continue;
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
    for (const u of this.units.values()) {
      if (u.kind === 'building' || u.kind === 'ward' || u.dead) continue;
      this.query(u.x, u.y, u.r + 0.1, (b) => {
        if (b.kind !== 'building' || b.dead) return;
        const dx = u.x - b.x, dy = u.y - b.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const min = b.r * 0.9 + u.r;
        if (d < min) { u.x = b.x + (dx / d) * min; u.y = b.y + (dy / d) * min; }
      });
    }
  }

  // ---------- abilities ----------

  requestCast(h, slot, x, y, id) {
    if (h.dead || h.stun > 0) return;
    if (h.silenceT > 0) { this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.silenced' }); return; }
    const key = HEROES[h.type].abilities[slot];
    const ab = key && ABILITIES[key];
    if (!ab || ab.passive) return;
    if (!h.ranks[slot]) { this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.notLearned' }); return; }
    if (h.abCd[slot] > 0 || h.mp < ab.mana) return;
    if (ab.gold && h.gold < ab.gold) { this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.gold' }); return; }
    if (h.tpT > 0) this.cancelTp(h);
    if (ab.target === 'self') { this.castNow(h, slot, h.x, h.y, 0); return; }
    if (ab.target === 'unit') {
      let t = this.validTarget(h, id);
      if (t && t.team === h.team) t = null;
      if (!t) {
        let bd = 3;
        for (const e of this.enemiesAround(h, x, y, 3)) {
          const d = Math.hypot(e.x - x, e.y - y);
          if (d < bd) { bd = d; t = e; }
        }
      }
      if (!t) { this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.noTarget' }); return; }
      h.castOrder = { slot, id: t.id };
      return;
    }
    const p = clampToZone('main', { x, y });
    h.castOrder = { slot, x: p.x, y: p.y };
  }

  castNow(h, slot, x, y, id) {
    const key = HEROES[h.type].abilities[slot];
    const ab = ABILITIES[key];
    if (h.abCd[slot] > 0 || h.mp < ab.mana || !h.ranks[slot]) return;
    h.abCd[slot] = ab.cd * (1 - h.cdr);
    h.mp -= ab.mana;
    h.atkAnim = 0.35;
    // Casting gives a hidden hero away; the hiding spells set their own cover after this.
    if (h.hiddenT > 0) { h.hiddenT = 0; h.ambush = 0; }
    const rank = h.ranks[slot];
    const lv = (1 + h.level * 0.03) * (ab.ult ? ULT_RANK_MULT[rank] : RANK_MULT[rank]);
    const fx = (n, extra = {}) => this.emit({ k: 'fx', n, x: r1(x), y: r1(y), src: h.id, ab: key, ...extra });

    const allies = (r, cx = h.x, cy = h.y) => this.heroes(h.team).filter((a) => !a.dead && Math.hypot(a.x - cx, a.y - cy) <= r);
    const ang = Math.atan2(y - h.y, x - h.x);

    switch (key) {
      // ---- Karl ----
      case 'baldGleam': {
        // The sun bounces off the royal scalp: everyone nearby is blinded.
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 1.5 + 60) * lv, 'magic');
          if (!e.dead) this.stunUnit(e, ab.stun);
        }
        fx('vision', { r: ab.radius });
        break;
      }
      case 'roar': {
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.tauntUnit(e, h, ab.duration);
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
          fx('slam', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tStr * 5 + 150) * lv, 'phys');
            if (!e.dead) this.stunUnit(e, ab.stun);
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
          this.tauntUnit(e, h, ab.duration);
        }
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Hildegard ----
      case 'herbHeal': {
        const amt = (90 + h.tInt * 3.5) * lv;
        this.query(h.x, h.y, ab.radius, (u) => {
          if (u.team !== h.team) return;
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
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 1.4 + 26) * lv, 0, (e) => this.slow(e, 0.6, 0.8));
        break;
      }
      case 'revelation': {
        // Every defender on the map is healed and refreshed, wherever they stand.
        for (const a of this.heroes(h.team)) {
          if (a.dead) continue;
          a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.3);
          a.mp = Math.min(a.maxMp, a.mp + a.maxMp * 0.5);
          a.stun = 0;
          this.emit({ k: 'fx', n: 'heal', x: r1(a.x), y: r1(a.y), r: 2, src: h.id });
          this.tele(h, { shape: 'circle', x: a.x, y: a.y, r: 2, d: 1, kind: 'heal', ab: key, follow: a.id });
        }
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
        for (const u of this.units.values()) if (u.target === h.id && u.team !== h.team) u.target = 0;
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
        for (const e of inFlame()) this.damage(h, e, (h.tStr * 2.8 + h.dmg * 0.85) * lv, 'magic');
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
        if (!t.dead) this.stunUnit(t, ab.stun);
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
          this.damage(h, e, (h.tStr * 5.2 + h.dmg * 2.6) * lv, 'magic');
          if (!e.dead) this.stunUnit(e, 1);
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
            this.damage(h, e, (h.tInt * 4.2 + 125) * lv, 'magic');
            if (!e.dead) this.stunUnit(e, 1);
          }
        });
        break;
      }
      case 'plagueProphecy': {
        fx('slamWarn', { r: ab.radius, d: ab.duration });
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        // Misfortune grows the longer it lasts, and the cursed keep missing.
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 1.3 + 24) * lv, 0.25, (e) => { e.missT = 1; e.missP = 0.35; });
        break;
      }
      case 'astroShield': {
        const amt = (80 + h.tInt * 4) * lv;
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
            this.damage(h, e, (h.tInt * 8 + 400) * lv, 'magic');
            if (!e.dead) this.stunUnit(e, 1.5);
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
        this.damage(h, t, (h.dmg * 1.8 + h.tStr * 2.7) * lv, 'phys');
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
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) { this.tauntUnit(e, h, ab.duration); }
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
        const travel = Math.min(0.6, dist(h, t) / 18);
        this.emit({ k: 'proj', p: 'vial', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id, src: h.type });
        this.after(travel, () => {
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
          if (e.kind !== 'hero' && !e.boss && !e.dead && e.hp < e.maxHp * 0.15) this.kill(e, h);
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
          const next = this.enemiesAround(h, last.x, last.y, 5).find((e) => !hitList.includes(e));
          if (!next) break;
          hitList.push(next);
        }
        let from = h;
        hitList.forEach((t, i) => {
          const fx0 = from;
          this.after(i * 0.2, () => {
            this.emit({ k: 'proj', p: 'coin', x: r1(fx0.x), y: r1(fx0.y), tx: r1(t.x), ty: r1(t.y), d: 0.2, tid: t.id, src: h.type });
            if (t.dead) return;
            this.damage(h, t, (h.tInt * 4.8 + 125) * lv, 'magic');
            h.gold += 8;
            this.emit({ k: 'gold', pid: this.seats[h.slot].pid, x: r1(t.x), y: r1(t.y), v: 8 });
          });
          from = t;
        });
        break;
      }
      case 'indulgenceShield': {
        // Salvation has a price: gold for a thick shield on every ally nearby.
        h.gold -= ab.gold;
        const amt = (180 + h.tInt * 7) * lv;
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
          if (e.kind !== 'hero' && !e.boss && e.hp < e.maxHp * 0.4) this.kill(e, h);
          else this.damage(h, e, (h.tInt * 7 + 360) * lv, 'magic');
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
          const next = this.enemiesAround(h, last.x, last.y, 4).find((e) => !hitList.includes(e) && (e.kind !== 'hero' || hitList.filter((q) => q.kind === 'hero').length < 2));
          if (!next) break;
          hitList.push(next);
        }
        for (const t of hitList) {
          this.damage(h, t, (h.tAgi * 2.5 + 60) * lv, 'magic');
          if (!t.dead) this.stunUnit(t, ab.stun);
          this.emit({ k: 'fx', n: 'chain', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        }
        break;
      }
      case 'escapeBallad': {
        for (const a of allies(ab.radius)) { a.moveBuffT = ab.duration; a.moveBuffF = 1.5; }
        h.hiddenT = 1.5;
        for (const u of this.units.values()) if (u.target === h.id && u.team !== h.team) u.target = 0;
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
      // ---- Rostam ----
      case 'maceSmash': {
        const half = (ab.angle / 2) * Math.PI / 180;
        this.tele(h, { shape: 'cone', x: h.x, y: h.y, r: ab.radius, a: deg(ang), w: ab.angle, d: 0.5, kind: 'danger', ab: key });
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          if (!inCone(e, h.x, h.y, ang, half)) continue;
          this.damage(h, e, (h.dmg * 1.75 + h.tStr * 3.7) * lv, 'phys');
          if (!e.dead) this.slow(e, 0.6, ab.duration);
        }
        fx('slam', { r: 2, x: r1(h.x + Math.cos(ang) * 1.8), y: r1(h.y + Math.sin(ang) * 1.8) });
        break;
      }
      case 'rakhshKick': {
        // His horse kicks out behind him: everyone close flies away.
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 3 + 70) * lv, 'phys');
          if (!e.dead && !e.boss) this.knockback(e, h.x, h.y, 3);
        }
        fx('roar', { r: ab.radius });
        break;
      }
      case 'leopardHide': {
        h.armorBuff = 12 + h.tStr * 0.1; h.armorBuffT = ab.duration;
        fx('shield');
        break;
      }
      case 'tooHardStomp': {
        // Far too strong: the ground cracks, everyone falls over, and Rostam sinks in for a moment.
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tStr * 6 + 200) * lv, 'phys');
          if (!e.dead) this.stunUnit(e, ab.stun);
        }
        h.rootT = 1;
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'danger', ab: key });
        fx('slam', { r: ab.radius });
        break;
      }
      // ---- Kaveh ----
      case 'hammerThrow': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const travel = Math.min(0.6, dist(h, t) / 20);
        this.emit({ k: 'proj', p: 'boulder', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id, src: h.type });
        this.after(travel, () => {
          if (t.dead) return;
          this.damage(h, t, (h.dmg + h.tStr * 3 + 60) * lv, 'phys');
          if (!t.dead) this.stunUnit(t, ab.stun);
          this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        });
        break;
      }
      case 'apronBanner': {
        const amt = 6 + h.tStr * 0.08;
        for (const a of allies(ab.radius)) { a.armorBuff = Math.max(a.armorBuff, amt); a.armorBuffT = ab.duration; }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('roar', { r: ab.radius });
        break;
      }
      case 'anvilDrop': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay, kind: 'danger', ab: key });
        fx('meteorWarn', { r: ab.radius, d: ab.delay });
        this.after(ab.delay, () => {
          fx('slam', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tStr * 5 + 180) * lv, 'phys');
            if (!e.dead) this.stunUnit(e, ab.stun);
          }
        });
        break;
      }
      case 'uprising': {
        // The workshop joins the revolt: angry folk with pitchforks, and every ally nearby takes heart.
        this.summon(h, TEAM_CREEPS[h.team].melee, ab.count, ab.duration, { hpMult: 1.2 * lv, dmgMult: 1.5 * lv });
        for (const a of allies(ab.radius)) { a.moveBuffT = 4; a.moveBuffF = 1.25; a.atkBuffT = 6; a.atkBuffF = 0.8; }
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Sindbad ----
      case 'anchorHook': {
        const t = this.validTarget(h, id);
        if (!t) break;
        this.emit({ k: 'proj', p: 'boulder', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: 0.25, tid: t.id, src: h.type });
        this.damage(h, t, (h.dmg + h.tStr * 2.5 + 50) * lv, 'phys');
        if (!t.dead && !t.boss && t.kind !== 'building') {
          const d = dist(h, t) || 1;
          const k = Math.max(0, d - (h.r + t.r + 0.2)) / d;
          t.x -= (t.x - h.x) * k; t.y -= (t.y - h.y) * k;
        }
        if (!t.dead) this.stunUnit(t, ab.stun);
        h.order = { k: 'attack', id: t.id };
        break;
      }
      case 'seaLegs': {
        // He sways so much that most blows miss him.
        h.dmgRedT = ab.duration; h.dmgRedF = 0.55;
        h.moveBuffT = ab.duration; h.moveBuffF = 1.2;
        fx('shield');
        break;
      }
      case 'shipwreck': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: 0.6, kind: 'danger', ab: key });
        for (const e of this.enemiesAround(h, x, y, ab.radius)) {
          this.damage(h, e, (h.tStr * 3.5 + 110) * lv, 'magic');
          if (!e.dead && !e.boss) { this.knockback(e, h.x, h.y, 2.5); this.slow(e, 0.6, 2); }
        }
        fx('slam', { r: ab.radius });
        break;
      }
      case 'rocAttack': {
        // The giant bird drops three boulders on the spot.
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay + 1.2, kind: 'danger', ab: key });
        fx('meteorWarn', { r: ab.radius, d: ab.delay });
        for (let i = 0; i < 3; i++) {
          this.after(ab.delay + i * 0.6, () => {
            fx('meteor', { r: ab.radius });
            for (const e of this.enemiesAround(h, x, y, ab.radius)) {
              this.damage(h, e, (h.tStr * 3 + 120) * lv, 'phys');
              if (!e.dead && i === 0) this.stunUnit(e, 1.2);
            }
          });
        }
        break;
      }
      // ---- Ali Baba ----
      case 'pickpocket': {
        const t = this.validTarget(h, id);
        if (!t) break;
        this.damage(h, t, (h.dmg * 1.9 + h.tAgi * 2.4) * lv, 'phys');
        const loot = t.kind === 'hero' ? Math.min(t.gold, Math.round(20 * lv)) : Math.round(8 * lv);
        if (t.kind === 'hero') t.gold -= loot;
        h.gold += loot;
        this.emit({ k: 'gold', pid: this.seats[h.slot].pid, x: r1(t.x), y: r1(t.y), v: loot });
        this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'oilJar': {
        h.hiddenT = ab.duration;
        h.ambush = 1.6;
        h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.08);
        for (const u of this.units.values()) if (u.target === h.id && u.team !== h.team) u.target = 0;
        fx('tp');
        break;
      }
      case 'openSesame': {
        this.blink(h, x, y, ab.range);
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.damage(h, e, (h.tAgi * 2.5 + 60) * lv, 'phys');
        this.emit({ k: 'fx', n: 'smash', x: r1(h.x), y: r1(h.y), src: h.id, ab: key });
        break;
      }
      case 'fortyThieves': {
        // Not quite forty, but they run fast and hit hard.
        this.summon(h, 'poacher', ab.count, ab.duration, { hpMult: 1 * lv, dmgMult: 1.6 * lv });
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.slow(e, 0.6, 2);
        fx('roar', { r: ab.radius });
        break;
      }
      // ---- Antara ----
      case 'mockingVerse': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const travel = Math.min(0.6, dist(h, t) / 26);
        this.emit({ k: 'proj', p: 'taxArrow', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id });
        this.after(travel, () => {
          if (t.dead) return;
          this.damage(h, t, (h.dmg * 1.25 + h.tAgi * 3.7 + 60) * lv, 'phys');
          if (!t.dead && t.kind === 'hero') t.silenceT = ab.duration * PVP_CC;
          else if (!t.dead) t.disarmT = ab.duration;
        });
        break;
      }
      case 'selfPraise': {
        h.atkBuffT = ab.duration; h.atkBuffF = 0.7;
        h.moveBuffT = ab.duration; h.moveBuffF = 1.2;
        fx('vision', { r: 2 });
        break;
      }
      case 'camelLeap': {
        // Jumps away from the aimed spot and fires at whoever stands nearest to it.
        const t = this.nearestEnemy({ ...h, x, y }, 5) || null;
        const bx = h.x - Math.cos(ang) * 5, by = h.y - Math.sin(ang) * 5;
        this.blink(h, bx, by, 5);
        if (t) {
          this.emit({ k: 'proj', p: 'arrow', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: 0.3, tid: t.id, src: h.type });
          this.after(0.3, () => { if (!t.dead) this.damage(h, t, (h.dmg * 1.5 + h.tAgi * 2) * lv, 'phys'); });
        }
        break;
      }
      case 'victoryOde': {
        // One arrow across the whole map; it stops at the first enemy hero on its line.
        const dx = Math.cos(ang), dy = Math.sin(ang);
        let best = null, bestT = Infinity;
        for (const e of this.heroes(1 - h.team)) {
          if (e.dead) continue;
          const tt = (e.x - h.x) * dx + (e.y - h.y) * dy;
          if (tt < 0 || tt > ab.range) continue;
          const off = Math.abs((e.x - h.x) * dy - (e.y - h.y) * dx);
          if (off <= ab.radius + e.r && tt < bestT) { best = e; bestT = tt; }
        }
        const reach = best ? bestT : ab.range;
        const travel = Math.min(2.5, reach / 30);
        this.emit({ k: 'proj', p: 'taxArrow', x: r1(h.x), y: r1(h.y), tx: r1(h.x + dx * reach), ty: r1(h.y + dy * reach), d: r2(travel), tid: best ? best.id : 0 });
        if (best) {
          this.after(travel, () => {
            if (best.dead) return;
            this.damage(h, best, (h.tAgi * 8 + 300) * lv, 'phys');
            if (!best.dead) this.stunUnit(best, ab.stun);
            this.emit({ k: 'fx', n: 'smash', x: r1(best.x), y: r1(best.y), src: h.id, ab: key });
          });
        }
        break;
      }
      // ---- Ibn Sina ----
      case 'honeyDraught': {
        // The weakest ally hero nearby gets the honey, else Ibn Sina himself.
        const hurt = allies(ab.radius).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || h;
        this.healUnit(h, hurt, (150 + h.tInt * 6) * lv);
        hurt.slowT = 0;
        this.emit({ k: 'fx', n: 'heal', x: r1(hurt.x), y: r1(hurt.y), r: 1.5, src: h.id, ab: key });
        break;
      }
      case 'bloodletting': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const done = this.damage(h, t, (h.tInt * 5.2 + 140) * lv, 'magic');
        this.healUnit(h, h, done * 0.6);
        this.emit({ k: 'fx', n: 'chain', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        break;
      }
      case 'canonThrow': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const travel = Math.min(0.6, dist(h, t) / 18);
        this.emit({ k: 'proj', p: 'boulder', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id, src: h.type });
        this.after(travel, () => {
          if (t.dead) return;
          this.damage(h, t, (h.tInt * 4.8 + 135) * lv, 'magic');
          if (!t.dead) this.stunUnit(t, ab.stun);
        });
        break;
      }
      case 'grandRounds': {
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: ab.duration, kind: 'heal', ab: key, follow: h.id });
        const per = (h.tInt * 2 + 60) * lv;
        this.zoneLoop(h, ab.duration, 1, () => {
          if (h.dead) return;
          for (const a of allies(ab.radius)) { this.healUnit(h, a, per + a.maxHp * 0.04); a.stun = 0; }
        });
        fx('heal', { r: ab.radius });
        break;
      }
      // ---- Schwafelbart ----
      case 'literalWish': {
        // "I wish you'd stand still" - and so the foe turns into a goat for a while.
        const t = this.validTarget(h, id);
        if (!t) break;
        this.damage(h, t, (h.tInt * 4 + 110) * lv, 'magic');
        if (!t.dead) { this.stunUnit(t, ab.stun); t.vulnT = ab.stun; t.vulnF = 1.15; }
        this.emit({ k: 'fx', n: 'vision', x: r1(t.x), y: r1(t.y), r: 1.5, src: h.id, ab: key });
        break;
      }
      case 'smokeCloud': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'poison', ab: key });
        this.zoneLoop(h, ab.duration, 0.5, () => {
          for (const e of this.enemiesAround(h, x, y, ab.radius)) { e.missT = 0.7; e.missP = 0.5; }
        });
        this.damageOverTime(h, x, y, ab.radius, ab.duration, (h.tInt * 1.0 + 25) * lv, 0);
        break;
      }
      case 'backToLamp': {
        // He leaves the lamp behind, rushes in, and is sucked back into it a moment later.
        const lx = h.x, ly = h.y;
        h.moveBuffT = ab.duration; h.moveBuffF = 1.4;
        this.tele(h, { shape: 'circle', x: lx, y: ly, r: 1, d: ab.duration, kind: 'buff', ab: key });
        this.after(ab.duration, () => {
          if (h.dead) return;
          this.blink(h, lx, ly, 999);
          this.healUnit(h, h, h.maxHp * 0.15);
        });
        fx('tp');
        break;
      }
      case 'threeWishes': {
        // Three wishes, granted at random and taken literally. Every wish hurts the foes around;
        // chance only decides what comes on top, so the ultimate is no gamble any more.
        const pick = Math.floor(this.rng() * 3);
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.damage(h, e, (h.tInt * 4 + 150) * lv, 'magic');
        if (pick === 0) {
          this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'fire', ab: key });
          for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
            this.damage(h, e, (h.tInt * 5 + 200) * lv, 'magic');
            if (!e.dead) this.stunUnit(e, 1);
          }
          fx('meteor', { r: ab.radius });
        } else if (pick === 1) {
          for (const a of allies(ab.radius + 3)) { this.healUnit(h, a, a.maxHp * 0.45); a.stun = 0; }
          fx('heal', { r: ab.radius + 3 });
        } else {
          h.rageT = ab.duration; h.dmgRedT = ab.duration; h.dmgRedF = 0.5;
          for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.tauntUnit(e, h, 2);
          fx('roar', { r: ab.radius });
        }
        this.emit({ k: 'fx', n: 'wish', x: r1(h.x), y: r1(h.y), v: pick, src: h.id, ab: key });
        break;
      }
      // ---- Al-Dschasari ----
      case 'waterPump': {
        const half = (ab.angle / 2) * Math.PI / 180;
        this.tele(h, { shape: 'cone', x: h.x, y: h.y, r: ab.radius, a: deg(ang), w: ab.angle, d: 0.5, kind: 'danger', ab: key });
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          if (!inCone(e, h.x, h.y, ang, half)) continue;
          this.damage(h, e, (h.tInt * 3.5 + 100) * lv, 'magic');
          if (!e.dead && !e.boss) this.knockback(e, h.x, h.y, 2);
        }
        break;
      }
      case 'automaton': {
        // A clockwork servant keeps watch: vision and true sight like a scarecrow, for a while.
        const p = clampToZone('main', { x, y });
        const w = this.addBuilding('ward', p.x, p.y, h.team);
        w.kind = 'ward';
        w.lifeT = ab.duration;
        this.emit({ k: 'fx', n: 'tp', x: r1(w.x), y: r1(w.y), team: h.team });
        break;
      }
      case 'gearTrap': {
        // The trap waits until the first enemy steps in.
        let sprung = false;
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.duration, kind: 'buff', ab: key });
        this.zoneLoop(h, ab.duration, 0.25, () => {
          if (sprung) return;
          const caught = this.enemiesAround(h, x, y, ab.radius);
          if (!caught.length) return;
          sprung = true;
          for (const e of caught) {
            this.damage(h, e, (h.tInt * 3 + 90) * lv, 'phys');
            if (!e.dead) { this.stunUnit(e, ab.stun); }
          }
          this.emit({ k: 'fx', n: 'smash', x: r1(x), y: r1(y), src: h.id, ab: key });
        });
        break;
      }
      case 'elephantClock': {
        this.tele(h, { shape: 'circle', x, y, r: ab.radius, d: ab.delay, kind: 'danger', ab: key });
        fx('slamWarn', { r: ab.radius, d: ab.delay });
        this.zoneLoop(h, ab.delay, 0.5, () => { for (const e of this.enemiesAround(h, x, y, ab.radius)) this.slow(e, 0.5, 0.7); });
        this.after(ab.delay, () => {
          fx('slam', { r: ab.radius });
          for (const e of this.enemiesAround(h, x, y, ab.radius)) {
            this.damage(h, e, (h.tInt * 8 + 300) * lv, 'magic');
            if (!e.dead) this.stunUnit(e, ab.stun);
          }
        });
        break;
      }
      // ---- Harun ----
      case 'goldPurse': {
        const t = this.validTarget(h, id);
        if (!t) break;
        const travel = Math.min(0.5, dist(h, t) / 20);
        this.emit({ k: 'proj', p: 'coin', x: r1(h.x), y: r1(h.y), tx: r1(t.x), ty: r1(t.y), d: r2(travel), tid: t.id, src: h.type });
        this.after(travel, () => {
          if (t.dead) return;
          this.damage(h, t, (h.tInt * 5.2 + 160) * lv, 'magic');
          if (!t.dead) this.slow(t, 0.6, 1.5);
        });
        break;
      }
      case 'disguise': {
        h.hiddenT = ab.duration;
        h.moveBuffT = ab.duration; h.moveBuffF = 1.25;
        for (const u of this.units.values()) if (u.target === h.id && u.team !== h.team) u.target = 0;
        fx('tp');
        break;
      }
      case 'caliphGrace': {
        // The caliph hands out coins: allies nearby run faster and are a little richer.
        h.gold -= ab.gold;
        for (const a of allies(ab.radius)) {
          a.moveBuffT = ab.duration; a.moveBuffF = 1.3;
          if (a !== h) { a.gold += 20; this.emit({ k: 'gold', pid: this.seats[a.slot].pid, x: r1(a.x), y: r1(a.y), v: 20 }); }
        }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('vision', { r: ab.radius });
        break;
      }
      case 'treasury': {
        // The treasury opens for the whole team, wherever they are.
        const gift = Math.round(110 * lv);
        for (const a of this.heroes(h.team)) {
          a.gold += gift;
          this.emit({ k: 'gold', pid: this.seats[a.slot].pid, x: r1(a.x), y: r1(a.y), v: gift });
          if (a.dead) continue;
          a.atkBuffT = ab.duration; a.atkBuffF = 0.8;
          a.moveBuffT = ab.duration; a.moveBuffF = 1.15;
        }
        fx('heal', { r: 3 });
        break;
      }
      // ---- Scheherazade ----
      case 'thrillingTale': {
        // Everyone around stops to listen; a blow wakes them up. The opening line stings first,
        // so the sleep still holds (bot sims had her at about 33 % wins with sleep alone).
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tInt * 2 + 60) * lv, 'magic');
          if (!e.dead) this.sleepUnit(e, ab.stun);
        }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: 0.8, kind: 'buff', ab: key });
        fx('vision', { r: ab.radius });
        break;
      }
      case 'flyingCarpet': {
        this.blink(h, x, y, ab.range);
        h.moveBuffT = 2; h.moveBuffF = 1.3;
        break;
      }
      case 'cliffhanger': {
        const t = this.validTarget(h, id);
        if (!t) break;
        this.slow(t, 0.5, ab.duration);
        this.tele(h, { shape: 'circle', x: t.x, y: t.y, r: t.r + 0.8, d: ab.duration, kind: 'danger', ab: key, follow: t.id });
        this.after(ab.duration, () => {
          if (t.dead) return;
          this.damage(h, t, (h.tInt * 4 + 125) * lv, 'magic');
          this.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: h.id, ab: key });
        });
        break;
      }
      case 'thousandNights': {
        for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) {
          this.damage(h, e, (h.tInt * 3 + 120) * lv, 'magic');
          if (!e.dead) this.sleepUnit(e, ab.stun);
        }
        this.tele(h, { shape: 'circle', x: h.x, y: h.y, r: ab.radius, d: ab.stun, kind: 'buff', ab: key });
        fx('vision', { r: ab.radius });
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
          this.stunUnit(t, ab.stun);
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
        this.stunUnit(t, hold);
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
        if (t.kind === 'building' || t.kind === 'ward') {
          h.abCd[slot] = 0; h.mp += ab.mana;
          this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.noTarget' });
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

  tauntUnit(e, h, t) {
    if (e.kind === 'building' || e.kind === 'ward') return;
    if (e.kind === 'hero') t *= PVP_CC;
    e.taunt = t; e.tauntId = h.id; e.target = h.id;
  }

  faithPulse(h, dt) {
    h.faithT = Math.max(0, h.faithT - dt);
    h.faithTick -= dt;
    if (h.faithTick > 0 || h.dead) return;
    h.faithTick = 1;
    const ab = ABILITIES.blazingFaith;
    const lv = (1 + h.level * 0.03) * ULT_RANK_MULT[h.ranks[3] || 1];
    for (const e of this.enemiesAround(h, h.x, h.y, ab.radius)) this.damage(h, e, (h.tStr * 2.5 + h.dmg) * lv, 'magic');
    this.emit({ k: 'fx', n: 'roar', x: r1(h.x), y: r1(h.y), r: ab.radius, src: h.id, ab: 'faithPulse' });
  }

  damageOverTime(h, x, y, radius, duration, perSecond, ramp, onHit = null) {
    const ticks = Math.round(duration * 2);
    for (let i = 1; i <= ticks; i++) {
      this.after(i * 0.5, () => {
        const amt = (perSecond / 2) * (1 + ramp * i);
        for (const e of this.enemiesAround(h, x, y, radius)) {
          this.damage(h, e, amt, 'magic');
          if (onHit && !e.dead) onHit(e);
        }
      });
    }
  }

  zoneLoop(h, duration, interval, fn) {
    const n = Math.round(duration / interval);
    for (let i = 1; i <= n; i++) this.after(i * interval, () => fn(i));
  }

  healUnit(src, tgt, amount) {
    if (!tgt || tgt.dead || amount <= 0) return 0;
    const before = tgt.hp;
    tgt.hp = Math.min(tgt.maxHp, tgt.hp + amount);
    return tgt.hp - before;
  }

  tele(src, t) {
    if (src.kind === 'hero' && !t.follow && t.d > 0) {
      let { x, y, r } = t;
      if (t.shape === 'cone') {
        // Circle around the cone's middle that covers cones up to ~110 degrees.
        const a = (t.a || 0) * Math.PI / 180;
        x += Math.cos(a) * r * 0.5; y += Math.sin(a) * r * 0.5; r *= 0.85;
      }
      this.spellVis.push({ team: src.team, src: src.id, x, y, r, until: this.time + t.d });
    }
    this.emit({
      k: 'tele', team: src.team, src: src.id, ...t,
      x: r1(t.x), y: r1(t.y), r: r1(t.r), d: r2(t.d),
    });
  }

  moveSpeed(u) {
    const base = u.baseSpeed || u.speed;
    return Math.max(base * (1 - CAPS.slow), u.speed * this.speedMult(u));
  }

  speedMult(u) {
    return (u.slowT > 0 ? Math.max(1 - CAPS.slow, u.slowF) : 1) * (u.moveBuffT > 0 ? u.moveBuffF : 1)
      * (u.runeHasteT > 0 ? 1.6 : 1) * this.blessMult(u, 'speed');
  }

  slow(u, f, t) {
    if (u.kind === 'building' || u.kind === 'ward') return;
    f = Math.max(1 - CAPS.slow, f);
    if (u.kind === 'hero') t *= 0.8;
    if (!(u.slowT > 0) || f <= u.slowF) u.slowF = f;
    u.slowT = Math.max(u.slowT, t);
  }

  poison(u, src, dps, t) {
    u.poisonDps = Math.max(dps, u.poisonT > 0 ? u.poisonDps : 0);
    u.poisonT = Math.max(u.poisonT, t);
    u.poisonSrc = src.id;
  }

  knockback(u, fx, fy, d) {
    if (u.kind === 'building' || u.kind === 'ward') return;
    const dx = u.x - fx, dy = u.y - fy, len = Math.hypot(dx, dy) || 1;
    u.x += (dx / len) * d; u.y += (dy / len) * d;
    clampToZone('main', u);
  }

  flee(u, dt) {
    const dx = u.x - u.fearX, dy = u.y - u.fearY, len = Math.hypot(dx, dy) || 1;
    this.moveToward(u, u.x + (dx / len) * 3, u.y + (dy / len) * 3, dt);
  }

  greedBonus(h) {
    for (const a of this.heroes(h.team)) {
      if (a.greedT > 0 && !a.dead && dist(a, h) <= ABILITIES.greedAura.radius) return 1.3;
    }
    return 1;
  }

  tickStatus(u, dt) {
    for (const k of STATUS_TIMERS) if (u[k] > 0) u[k] -= dt;
    // An ambush bonus ends with the cover it came with.
    if (u.ambush && !(u.hiddenT > 0)) u.ambush = 0;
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
        const src = this.units.get(u.loveSrc);
        const burst = u.loveDmg * 0.25;
        u.loveDmg = 0;
        if (src && !src.dead) this.healUnit(src, src, burst * 0.2);
        this.emit({ k: 'fx', n: 'meteor', x: r1(u.x), y: r1(u.y), r: 1.5, src: u.loveSrc, ab: 'deadlyLove' });
        this.damage(src || null, u, burst, 'magic');
        if (!u.dead && !u.boss && u.kind !== 'hero' && u.hp < u.maxHp * 0.2) this.kill(u, src || null);
      }
    }
  }

  // ---------- commands ----------

  handle(pid, msg) {
    if (!msg) return;
    const p = this.players.get(pid);
    if (!p || p.bot) return;
    const num = (v) => (Number.isFinite(v) ? v : 0);
    switch (msg.t) {
      case 'team': this.switchTeam(pid); return;
      case 'pick': this.pickHero(pid, String(msg.hero)); return;
      case 'start': if (pid === this.hostPid) this.start(); return;
      case 'botDiff': if (pid === this.hostPid && this.phase === 'lobby' && BOT_DIFF.includes(msg.d)) { this.botDiff = msg.d; this.diffKey = msg.d; } return;
      case 'chat': {
        const text = String(msg.text || '').slice(0, 140).trim();
        if (text) this.emit({ k: 'chat', from: pid, name: p.name, slot: p.slot, team: p.team, all: msg.all ? 1 : 0, text });
        return;
      }
      default: break;
    }
    if (this.result) return;
    const h = this.heroOf(pid);
    if (!h) return;
    this.command(h, msg, num);
  }

  // Orders of players and bots alike.
  command(h, msg, num = (v) => (Number.isFinite(v) ? v : 0)) {
    switch (msg.t) {
      case 'move': {
        if (h.dead) return;
        const p = clampToZone('main', { x: num(msg.x), y: num(msg.y) });
        h.order = { k: msg.a ? 'amove' : 'move', x: p.x, y: p.y };
        h.castOrder = null; h.target = 0;
        if (h.tpT > 0) this.cancelTp(h);
        break;
      }
      case 'attack': {
        if (h.dead) return;
        const t = this.validTarget(h, msg.id | 0);
        if (t) { h.order = { k: 'attack', id: t.id }; h.castOrder = null; if (h.tpT > 0) this.cancelTp(h); }
        break;
      }
      case 'stop':
        h.order = null; h.castOrder = null; h.target = 0;
        break;
      case 'hold':
        h.order = { k: 'hold' }; h.castOrder = null; h.target = 0;
        break;
      case 'cast':
        this.requestCast(h, Math.max(0, Math.min(AB_SLOTS - 1, msg.slot | 0)), num(msg.x), num(msg.y), msg.id | 0);
        break;
      case 'learn':
        this.learn(h, msg.slot | 0);
        break;
      case 'buy':
        this.buy(h, String(msg.item), Math.min(20, Math.max(1, msg.qty | 0)));
        break;
      case 'sell':
        this.sell(h, msg.slot | 0);
        break;
      case 'use':
        this.useItem(h, msg.slot | 0, msg.x === undefined ? null : { x: num(msg.x), y: num(msg.y) });
        break;
    }
  }

  shopAccess(h) {
    const base = BASES[h.team];
    const atHome = h.dead || Math.hypot(h.x - base.x, h.y - base.y) <= SHOP_RADIUS + 4 || Math.hypot(h.x - SHOPS[h.team].x, h.y - SHOPS[h.team].y) <= SHOP_RADIUS;
    const atMarket = !h.dead && MARKETS.some((m) => Math.hypot(h.x - m.x, h.y - m.y) <= MARKET_RADIUS);
    return { home: atHome, market: atMarket };
  }

  canShop(h) {
    const a = this.shopAccess(h);
    return a.home || a.market;
  }

  buy(h, key, qty) {
    const it = Object.hasOwn(ITEMS, key) ? ITEMS[key] : null;
    const pid = this.seats[h.slot].pid;
    if (!it || it.drop) return;
    const a = this.shopAccess(h);
    if (it.market ? !a.market : !(a.home || a.market)) { this.emit({ k: 'err', pid, key: it.market ? 'err.market' : 'err.tooFar' }); return; }
    const cost = it.cost;
    if (it.kind !== 'item') {
      qty = Math.min(qty, Math.floor(h.gold / cost));
      if (qty <= 0) { this.emit({ k: 'err', pid, key: 'err.gold' }); return; }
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
      if (!bought) { this.emit({ k: 'err', pid, key: 'err.full' }); return; }
      h.gold -= cost * bought;
      this.emit({ k: 'buy', pid, item: key });
      return;
    }
    if (h.gold < cost) { this.emit({ k: 'err', pid, key: 'err.gold' }); return; }
    const slot = h.items.indexOf(null);
    if (slot < 0) { this.emit({ k: 'err', pid, key: 'err.full' }); return; }
    h.items[slot] = key;
    h.charges[slot] = 0;
    h.gold -= cost;
    this.recalc(h);
    this.emit({ k: 'buy', pid, item: key });
  }

  sell(h, slot) {
    const key = h.items[slot];
    if (!key) return;
    const it = ITEMS[key];
    if (it.drop) return;
    if (!this.canShop(h)) { this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.tooFar' }); return; }
    const n = it.kind === 'item' ? 1 : h.charges[slot];
    h.items[slot] = null;
    h.charges[slot] = 0;
    h.gold += Math.floor(it.cost * 0.5) * n;
    this.recalc(h);
  }

  useItem(h, slot, at = null) {
    const key = h.items[slot];
    const it = key && ITEMS[key];
    if (!it || h.dead || h.stun > 0) return;
    if (it.kind === 'potion') {
      if (h.potCd > 0) return;
      if (it.heal) this.healUnit(null, h, h.maxHp * it.heal);
      if (it.mana) h.mp = Math.min(h.maxMp, h.mp + h.maxMp * it.mana);
      h.potCd = 8;
      this.emit({ k: 'fx', n: it.heal ? 'heal' : 'vision', x: r1(h.x), y: r1(h.y), r: 1.2, src: h.id, ab: key });
    } else if (it.kind === 'ward') {
      // Planted at the given spot when it is within reach, else beside the hero.
      let px, py;
      if (at && Math.hypot(at.x - h.x, at.y - h.y) <= 6) { px = at.x; py = at.y; } else {
        const a = h.facing > 0 ? Math.PI / 4 : (-3 * Math.PI) / 4;
        px = h.x + Math.cos(a) * 0.9; py = h.y + Math.sin(a) * 0.9;
      }
      const p = clampToZone('main', { x: px, y: py });
      const w = this.addBuilding('ward', p.x, p.y, h.team);
      w.kind = 'ward';
      w.lifeT = 360;
      this.emit({ k: 'fx', n: 'tp', x: r1(w.x), y: r1(w.y), team: h.team });
    } else if (it.kind === 'tp') {
      if (h.tpT > 0) return;
      h.tpT = 3;
      h.order = null; h.castOrder = null; h.target = 0;
      this.emit({ k: 'fx', n: 'tpWarn', x: r1(h.x), y: r1(h.y), id: h.id, d: 3 });
    } else return;
    if (--h.charges[slot] <= 0) { h.items[slot] = null; h.charges[slot] = 0; }
  }

  cancelTp(h) {
    h.tpT = 0;
    this.emit({ k: 'err', pid: this.seats[h.slot].pid, key: 'err.tpCancel' });
  }

  // ---------- vision ----------

  updateVision() {
    if (this.spellVis.length) this.spellVis = this.spellVis.filter((z) => z.until > this.time);
    if (this.springs.length) this.springs = this.springs.filter((s) => s.until > this.time);
    for (let team = 0; team < 2; team++) {
      const ts = [];
      const src = [];
      for (const u of this.units.values()) {
        if (u.team !== team || u.dead) continue;
        let r = 0;
        if (u.kind === 'hero') r = VISION.hero;
        else if (u.kind === 'creep') r = VISION.creep;
        else if (u.kind === 'ward') { r = VISION.ward; ts.push({ x: u.x, y: u.y, r: TRUE_SIGHT.ward }); }
        else if (u.type === 'tower') { r = VISION.tower; ts.push({ x: u.x, y: u.y, r: TRUE_SIGHT.tower }); }
        else if (u.type === 'barracks') r = VISION.barracks;
        else if (u.type === 'burg') { r = VISION.burg; ts.push({ x: u.x, y: u.y, r: VISION.burg }); }
        if (r) src.push({ x: u.x, y: u.y, r });
      }
      const spells = [];
      for (const z of this.spellVis) {
        if (z.team !== team) continue;
        spells.push(z);
        src.push(z);
      }
      this.spellSrc[team] = spells;
      this.trueSight[team] = ts;
      this.visSrc[team] = src;
    }
  }

  // Units the given team sees right now (cached per sim step).
  visibleSet(team) {
    if (this.visTime !== this.time) {
      this.visTime = this.time;
      for (let tm = 0; tm < 2; tm++) {
        const set = this.vis[tm];
        set.clear();
        for (const u of this.units.values()) {
          if (u.team === tm || u.kind === 'building') { set.add(u.id); continue; }
          if (u.dead && u.kind === 'hero') continue;
          if (!this.revealed(u, tm)) continue;
          if (this.pointVisible(tm, u.x, u.y, u.r)) set.add(u.id);
        }
      }
    }
    return this.vis[team];
  }

  pointVisible(team, x, y, pad = 0) {
    for (const s of this.visSrc[team]) if (Math.hypot(s.x - x, s.y - y) <= s.r + pad) return true;
    return false;
  }

  // Events about places a player's team cannot see are left out of that player's stream.
  filterEvents(evs, pid) {
    const p = this.players.get(pid);
    const team = p ? p.team : 0;
    return evs.filter((e) => {
      if (e.pid !== undefined) return e.pid === pid;
      if (e.k === 'chat') return e.all || e.team === team;
      if (e.k === 'tele' && e.team === team) return true;
      if ((e.k === 'proj' || e.k === 'fx' || e.k === 'death' || e.k === 'tele' || e.k === 'swing') && e.x !== undefined && this.phase === 'play') {
        return this.pointVisible(team, e.x, e.y, 2);
      }
      return true;
    });
  }

  // ---------- main loop ----------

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
    this.realTime += dt;
    const playing = this.phase === 'play';
    if (playing) this.time += dt;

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
    this.updateVision();
    this.applyAuras();
    if (playing) {
      this.updateWaves(dt);
      this.updateCamps(dt);
      this.updateObjectives(dt);
      this.updateRune(dt);
      this.goldAcc += dt * PASSIVE_GOLD;
      if (this.goldAcc >= 1) {
        const g = Math.floor(this.goldAcc);
        this.goldAcc -= g;
        for (const h of this.heroes()) h.gold += g;
      }
      // Who acts first in a tick wins close trades: the sides take turns going first, else
      // Mumpitz (created first) always struck first and won about 3 % more bot matches.
      this.tickN = (this.tickN || 0) + 1;
      const bots = [...this.players.values()];
      if (this.tickN % 2) bots.reverse();
      for (const p of bots) {
        if (!p.bot) continue;
        const h = this.units.get(p.heroId);
        if (h) updateBot(this, p, h, dt);
      }
    }

    const order = [...this.units.values()];
    if ((this.tickN || 0) % 2) order.reverse();
    for (const u of order) {
      u.moving = false;
      if (u.atkT > 0) u.atkT -= dt;
      if (u.atkAnim > 0) u.atkAnim -= dt;
      if (u.stun > 0) u.stun -= dt;
      if (u.shield > 0) u.shield -= dt;
      if (u.taunt > 0) u.taunt -= dt;
      if (u.armorBuffT > 0) { u.armorBuffT -= dt; if (u.armorBuffT <= 0) u.armorBuff = 0; }
      this.tickStatus(u, dt);
      if (u.dead && u.kind !== 'hero') continue;
      if (u.kind === 'hero') this.updateHero(u, dt);
      else if (!playing) continue;
      else if (u.kind === 'creep') this.updateCreep(u, dt);
      else if (u.kind === 'ward') { u.lifeT -= dt; if (u.lifeT <= 0) { u.dead = true; } }
      else if (u.type === 'tower') this.updateTower(u, dt);
      else if (u.type === 'burg') this.updateBurg(u, dt);
      if (this.result) return;
    }

    this.rebuildGrid();
    this.separate();

    for (const u of this.units.values()) {
      if (u.dead && (u.kind === 'creep' || u.kind === 'ward')) this.units.delete(u.id);
    }
  }

  // ---------- serialization ----------

  unitFlags(u) {
    let f = 0;
    if (u.atkAnim > 0) f |= FLAG.ATTACK;
    if (u.moving) f |= FLAG.MOVE;
    if (u.stun > 0) f |= FLAG.STUN;
    if (u.shield > 0) f |= FLAG.SHIELD;
    if (u.taunt > 0) f |= FLAG.TAUNT;
    if (u.boss) f |= FLAG.BOSS;
    if (u.facing < 0) f |= FLAG.LEFT;
    if (u.dead) f |= FLAG.DEAD;
    if (u.faithT > 0) f |= FLAG.FAITH;
    if (u.slowT > 0) f |= FLAG.SLOW;
    if (u.poisonT > 0) f |= FLAG.POISON;
    if (u.missT > 0 || u.vulnT > 0 || u.weakT > 0 || u.loveT > 0 || u.silenceT > 0) f |= FLAG.CURSE;
    if (u.hiddenT > 0) f |= FLAG.HIDDEN;
    if (u.absorb > 0) f |= FLAG.ABSORB;
    if (u.fearT > 0) f |= FLAG.FEAR;
    if (u.moveBuffT > 0 || u.atkBuffT > 0 || u.greedT > 0 || u.blessT > 0 || u.runeHasteT > 0 || u.runeDoubleT > 0) f |= FLAG.BUFF;
    if (u.rageT > 0) f |= FLAG.RAGE;
    if (u.disarmT > 0) f |= FLAG.DISARM;
    if (u.kind === 'building' && this.invulnerable(u)) f |= FLAG.INVULN;
    if (u.tpT > 0) f |= FLAG.CHANNEL;
    if (u.kind === 'hero' && u.items.includes('ablass')) f |= FLAG.AEGIS;
    return f;
  }

  snapshot(pid) {
    const p = this.players.get(pid);
    const team = p ? p.team : 0;
    const vis = this.visibleSet(team);
    const u = [];
    const bosses = [];
    for (const x of this.units.values()) {
      if (x.dead && x.kind === 'hero') continue;
      if (!vis.has(x.id)) continue;
      const rel = x.team === team ? 0 : x.team === NEUTRAL ? 2 : 1;
      u.push([
        x.id, TYPE_INDEX[x.type], rel, Math.round(x.x * 10), Math.round(x.y * 10),
        Math.round((x.hp / x.maxHp) * 1000), this.unitFlags(x), x.slot ?? -1, x.team,
      ]);
      if (x.boss && !x.dead) bosses.push({ id: x.id, ty: x.type, hp: Math.round(x.hp), mhp: Math.round(x.maxHp) });
    }
    const heroes = [];
    for (const s of this.seats) {
      const h = this.units.get(s.heroId);
      const pl = this.players.get(s.pid);
      if (!h) continue;
      const mine = s.team === team;
      heroes.push({
        id: h.id, pid: s.pid, n: pl && !pl.bot ? pl.name : '', b: s.bot ? 1 : 0, ty: h.type, s: s.slot, tm: s.team,
        l: h.level, k: h.kills, d: h.deaths, a: h.assists, lh: h.lastHits, dn: h.denies,
        dead: h.dead ? 1 : 0, r: h.dead ? Math.ceil(h.respawnT) : 0,
        it: h.items, g: mine ? Math.floor(h.gold) : -1,
        hp: mine ? Math.round((h.hp / h.maxHp) * 100) : -1,
      });
    }
    const me = this.heroOf(pid);
    const rune = this.rune && this.pointVisible(team, this.rune.x, this.rune.y) ? [r1(this.rune.x), r1(this.rune.y), this.rune.k] : null;
    return {
      t: 's', tm: r2(this.time), ph: this.phase, w: this.wave, nw: Math.ceil(this.waveTimer),
      tm0: team, sc: this.score, hb: this.teamBuff, rn: rune, host: this.hostPid === pid ? 1 : 0, bd: this.botDiff,
      ob: Object.fromEntries(Object.entries(this.objectives).map(([k, o]) => [k, o.id ? 1 : 0])),
      res: this.result ? (this.winner === team ? 'victory' : 'defeat') : null,
      u, h: heroes, b: bosses, me: me ? this.heroDetail(me) : null,
      vz: this.spellSrc[team].map((z) => [r1(z.x), r1(z.y), r1(z.r)]),
      // Camp fires burn while their camp has someone at home (index as in map.js CAMPS).
      cp: this.camps.map((c) => (c.ids.length ? 1 : 0)),
    };
  }

  heroDetail(h) {
    const a = this.shopAccess(h);
    return {
      id: h.id, ty: h.type, slot: h.slot, team: h.team, lvl: h.level, xp: Math.floor(h.xp), xpn: h.level >= MAX_LEVEL ? 0 : xpToNext(h.level),
      hp: Math.round(h.hp), mhp: Math.round(h.maxHp), mp: Math.round(h.mp), mmp: Math.round(h.maxMp),
      str: Math.floor(h.tStr), agi: Math.floor(h.tAgi), int: Math.floor(h.tInt),
      dmg: Math.round(h.dmg), arm: r1(h.armor + h.armorBuff + h.auraArmor), as: r2(1 / h.atkCd), spd: r1(h.speed),
      gold: Math.floor(h.gold), kills: h.kills, deaths: h.deaths, assists: h.assists, lh: h.lastHits, dn: h.denies,
      items: h.items, ch: h.charges, cd: h.abCd.map(r1), rk: h.ranks, sp: h.skillPts,
      lt: h.skillPts > 0 ? Math.max(0, Math.ceil(AUTO_LEARN_DELAY - h.learnT)) : 0,
      dead: h.dead ? 1 : 0, resp: h.dead ? Math.ceil(h.respawnT) : 0, tp: r1(h.tpT), pc: r1(h.potCd),
      shop: a.home ? 1 : 0, mk: a.market ? 1 : 0, cdr: r2(h.cdr), dealt: Math.round(h.dealt),
      mc: HEROES[h.type].abilities.map((k) => ABILITIES[k].mana),
      bl: h.blessT > 0 ? [h.blessK, Math.ceil(h.blessT)] : null,
      rh: h.runeHasteT > 0 ? Math.ceil(h.runeHasteT) : 0, rd: h.runeDoubleT > 0 ? Math.ceil(h.runeDoubleT) : 0,
      hd: h.hiddenT > 0 && !h.dead ? Math.ceil(h.hiddenT) : 0,
      ag: this.towersOn(h),
    };
  }

  // Enemy buildings that currently aim at the hero, so the client can warn about tower aggro.
  towersOn(h) {
    const ids = [];
    if (h.dead) return ids;
    for (const u of this.units.values()) if (u.kind === 'building' && !u.dead && u.team !== h.team && u.target === h.id && dist(u, h) - h.r <= u.range + u.r + 1) ids.push(u.id);
    return ids;
  }
}

function r1(v) {
  return Math.round(v * 10) / 10;
}
function r2(v) {
  return Math.round(v * 100) / 100;
}

export { inZone };
