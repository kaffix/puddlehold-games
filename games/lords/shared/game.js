// Authoritative RTS simulation. DOM- and Node-free: runs on the Node server, in a P2P host's
// browser and in single player. Clients send commands, the host sends filtered snapshots.
import {
  MAX_PLAYERS, TICK, SUPPLY_CAP, START_PRESETS, CHAT_MAX, CARRY, ANIM_INSIDE, ANIM_BUILD, MINE_GOLD, TREE_WOOD, COLORS, FACTION_LIST,
  UNITS, BUILDINGS, UPGRADES, UPGRADE_BONUS, upgradeCost, ROLES, BUILDING_LIST, AI_LEVELS, queueMax,
  NEUTRAL, NEUTRAL_SLOT, CREEPS, CAMP_GUARDS, CAMP, CAMP_BONUS_VALUE, REPAIR_COST, REBUILD_COST, STAT_KEYS, DRAW_AFTER, DRAW_IDLE,
} from './data.js';
import { generateMap, MINE_SIZE, CAMP_SIZE, MAP_SIZES, T } from './map.js';
import { lineClear, blockedAt, nearestFree, findPath } from './path.js';
import { Nav } from './nav.js';
import { computeVision } from './vision.js';
import { mulberry32 } from './rng.js';
import { AI } from './ai.js';

export { MAX_PLAYERS };

const G_FREE = 0, G_WATER = 1, G_TREE = 2, G_BLD = 3, G_MINE = 4;
const CELL = 2; // spatial hash cell in tiles
const MAX_IDS = 96;
const PROJ_SPEED = { arrow: 13, boulder: 7, cannonball: 10 };
export const RADIUS = { worker: 0.36, footman: 0.4, archer: 0.38, healer: 0.38, knight: 0.48, siege: 0.62 };
const GATHER_GOLD_T = 2.0;
const CHOP_T = 0.35;
const REACH = 0.75;
const LOOT_R = 1.0; // a unit this close to a chest picks it up
const NO_BONUS = { dmg: 0, armor: 0, speed: 0, regen: 0 };
// Healers keep this gap beyond an enemy's reach (melee reach counts as at most 2 tiles),
// trail the foremost fighter by HEALER_LAG and stand HEALER_BACK behind a group's slots.
const HEALER_GAP = 2;
const HEALER_LAG = 1.5;
const HEALER_BACK = 2;
// Seconds without a finished hall before a player's buildings are shown to everyone.
const REVEAL_AFTER = 60;
// Seconds a dropped player may take their base back from the computer.
export const REJOIN_WINDOW = 120;
// Damage share per weapons level for siege engines.
const SIEGE_UP = 0.1;
const ALERT_GAP = 6; // seconds of quiet per front after an attack alert
const ALERT_RADIUS = 14; // tiles; hits closer than this to a recent alert belong to the same front

// A site's ring around a gold mine stays free (one tile), and sealing the ground around a mine is refused.
const MINE_GAP = 1;
const WALL_OPEN = 300; // free tiles that must stay reachable from the ground around a mine
const QUEUE_ORDERS = 16; // length of a worker's order queue

// Static part of the building-site rule, shared by the host (Game.canPlace) and the client preview.
// ctx: { size: map size in tiles, explored: Uint8Array(size*size) of the player's team or null,
// mines: [{ tx, ty, size }] of the gold mines still in the ground, camps: [{ x, y }] centres }.
// Checks the map border, explored ground, camp surroundings and the free gap around mines. Terrain,
// trees, buildings and units are the caller's business (Game.canPlace adds them).
export function siteAllowed(ctx, type, s, tx, ty) {
  const { size, explored, mines, camps } = ctx;
  if (tx < 1 || ty < 1 || tx + s > size - 1 || ty + s > size - 1) return false;
  if (explored) for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (!explored[y * size + x]) return false;
  // No walling in or towering a camp.
  for (const c of camps) {
    const dx = c.x - Math.max(tx, Math.min(tx + s, c.x)), dy = c.y - Math.max(ty, Math.min(ty + s, c.y));
    if (Math.hypot(dx, dy) < CAMP.radius + 1) return false;
  }
  for (const m of mines) {
    if (tx < m.tx + m.size + MINE_GAP && tx + s > m.tx - MINE_GAP && ty < m.ty + m.size + MINE_GAP && ty + s > m.ty - MINE_GAP) return false;
    if (type === 'hall') {
      const cx = tx + s / 2, cy = ty + s / 2;
      if (Math.hypot(cx - Math.max(m.tx, Math.min(m.tx + m.size, cx)), cy - Math.max(m.ty, Math.min(m.ty + m.size, cy))) < 3) return false;
    }
  }
  return true;
}

const newStats = () => Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r2 = (v) => Math.round(v * 100) / 100;
// Seconds of "starting in 3, 2, 1" in the lobby chat between the host's start and the map.
export const COUNTDOWN = 3;

export class Game {
  constructor({ seed = 1, maxPlayers = MAX_PLAYERS } = {}) {
    this.seed = seed >>> 0;
    // Seats the host chose in the lobby (2..8); humans and computer players share them.
    this.maxPlayers = Number.isInteger(maxPlayers) && maxPlayers >= 2 && maxPlayers <= MAX_PLAYERS ? maxPlayers : MAX_PLAYERS;
    this.rnd = mulberry32(this.seed ^ 0xa5a5);
    this.phase = 'lobby';
    this.players = new Map();
    this.hostPid = null;
    this.events = [];
    this.time = 0;
    this.acc = 0;
    this.tickN = 0;
    this.nextId = 1;
    this.nextAi = 1;
    this.result = null;
    this.opts = { map: 'normal', res: 'normal' };
    this.chat = [];
    this.chatId = 0;
    this.starting = 0; // seconds left of the lobby start countdown
    this.explored = new Map(); // team -> Uint8Array of every tile the team has seen
    this.lastClash = 0; // sim time of the last damage between different teams
  }

  // ---------- lobby ----------
  freeSlot() {
    const used = new Set([...this.players.values()].map((p) => p.slot));
    for (let s = 0; s < this.maxPlayers; s++) if (!used.has(s)) return s;
    return -1;
  }

  addPlayer(pid, name, opts = {}) {
    if (this.phase !== 'lobby' || this.starting > 0) return null;
    const slot = this.freeSlot();
    if (slot < 0) return null;
    const p = {
      pid, slot, name: String(name || '').slice(0, 16),
      fac: FACTION_LIST.includes(opts.fac) ? opts.fac : FACTION_LIST[slot % FACTION_LIST.length],
      team: slot + 1, ai: opts.ai || null, alive: true, gold: 0, wood: 0,
      supply: 0, supplyMax: 0, up: { weapons: 0, armor: 0 }, sentInit: false, treeCursor: 0, lootCursor: 0, ruinsSent: new Set(), treePend: [], lootPend: [], mineMem: new Map(), alerts: [], bonus: NO_BONUS, lobbyErr: null,
      stats: newStats(), ready: false, lastChat: -9,
    };
    this.players.set(pid, p);
    if (!this.hostPid && !p.ai) this.hostPid = pid;
    return p;
  }

  removePlayer(pid) {
    const p = this.players.get(pid);
    if (!p) return;
    if (this.phase === 'lobby') {
      this.players.delete(pid);
    } else if (!p.ai) {
      // A leaver's base is taken over by the computer so allies are not left alone. The player
      // may come back within REJOIN_WINDOW s with the token from the welcome (see rejoin()).
      p.ai = 'normal';
      p.left = true;
      p.leftAt = this.time;
      p.aiCtl = new AI(this, p);
    }
    if (this.hostPid === pid) {
      const next = [...this.players.values()].find((q) => !q.ai && !q.left);
      this.hostPid = next ? next.pid : null;
    }
  }

  // A dropped player takes their base back from the computer. Returns the player or null.
  rejoin(token) {
    if (this.phase !== 'play' || typeof token !== 'string' || token.length < 16) return null;
    const p = [...this.players.values()].find((q) => q.left && q.token === token);
    if (!p || !p.alive || this.time - p.leftAt > REJOIN_WINDOW) return null;
    p.ai = null;
    p.aiCtl = null;
    p.left = false;
    // The returning client starts from scratch: map, trees and loot again.
    p.sentInit = false;
    p.treeCursor = 0;
    p.lootCursor = 0;
    p.ruinsSent = new Set();
    p.treePend = [];
    p.lootPend = [];
    if (!this.hostPid) this.hostPid = p.pid;
    return p;
  }

  // Everyone but the host must press ready; computer players always are.
  allReady() {
    return [...this.players.values()].every((p) => p.ai || p.pid === this.hostPid || p.ready);
  }

  // Lobby and in-game chat; team chat goes to allies only.
  say(p, msg) {
    const now = this.phase === 'lobby' ? Date.now() / 1000 : this.time;
    if (now - p.lastChat < 0.3 && now >= p.lastChat) return;
    p.lastChat = now;
    const text = String(msg.text ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CHAT_MAX);
    if (!text) return;
    const team = msg.to === 'team' && this.phase !== 'lobby' ? p.team : undefined;
    const line = { id: ++this.chatId, from: p.pid, slot: p.slot, name: p.name, text, team };
    if (team === undefined) {
      this.chat.push(line);
      if (this.chat.length > 30) this.chat.shift();
    }
    if (this.phase !== 'lobby') this.emit({ e: 'chat', ...line });
  }

  // System line in the lobby chat; clients render it translated.
  sysChat(sys, n) {
    this.chat.push({ id: ++this.chatId, slot: -1, name: '', text: '', sys, n });
    if (this.chat.length > 30) this.chat.shift();
  }

  lobbyMsg(pid, msg) {
    const isHost = pid === this.hostPid;
    // The setup is locked while the start countdown runs.
    if (this.starting > 0) return;
    if (msg.t === 'cfg') {
      // The host may configure computer players; everyone configures themselves.
      const target = isHost && typeof msg.pid === 'string' && this.players.get(msg.pid)?.ai ? this.players.get(msg.pid) : this.players.get(pid);
      if (!target) return;
      if (FACTION_LIST.includes(msg.fac)) target.fac = msg.fac;
      const team = num(msg.team);
      if (team !== null && team >= 1 && team <= MAX_PLAYERS) target.team = team | 0;
      if (target.ai && AI_LEVELS.includes(msg.level)) target.ai = msg.level;
      if (typeof msg.name === 'string' && !target.ai) target.name = msg.name.slice(0, 16) || target.name;
      // Changing your setup withdraws your ready.
      if (target.pid === pid) target.ready = false;
    } else if (msg.t === 'ready') {
      this.players.get(pid).ready = !!msg.v;
    } else if (msg.t === 'opt' && isHost) {
      if (Object.hasOwn(MAP_SIZES, msg.map)) this.opts.map = msg.map;
      if (Object.hasOwn(START_PRESETS, msg.res)) this.opts.res = msg.res;
      for (const p of this.players.values()) p.ready = false;
    } else if (msg.t === 'ai' && isHost) {
      if (msg.op === 'add') {
        const level = AI_LEVELS.includes(msg.level) ? msg.level : 'normal';
        const id = `ai${this.nextAi++}`;
        const p = this.addPlayer(id, '', { ai: level, fac: FACTION_LIST.includes(msg.fac) ? msg.fac : undefined });
      } else if (msg.op === 'del' && typeof msg.pid === 'string' && this.players.get(msg.pid)?.ai) {
        this.players.delete(msg.pid);
      }
    } else if (msg.t === 'start' && isHost && this.allReady()) {
      // A battle needs two sides; with everyone in one team it would end after a second.
      if (this.teamCount() < 2) { this.lobbyError(this.players.get(pid), 'err.oneTeam'); return; }
      this.starting = COUNTDOWN;
      this.sysChat('start', COUNTDOWN);
    }
  }

  teamCount() {
    return new Set([...this.players.values()].map((p) => p.team)).size;
  }

  // One-shot message for a player in the lobby; the next lobby snapshot for them carries it as `err`.
  lobbyError(p, key) {
    if (p) p.lobbyErr = key;
  }

  // ---------- setup ----------
  start() {
    if (this.phase !== 'lobby' || this.players.size < 1) return;
    const list = [...this.players.values()].sort((a, b) => a.slot - b.slot);
    this.nPlayers = Math.max(2, list.length);
    this.map = generateMap(this.seed, this.nPlayers, this.opts.map);
    const { size, terrain, trees, mines } = this.map;
    this.size = size;
    const N = size * size;
    this.grid = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (terrain[i] === T.WATER) this.grid[i] = G_WATER;
    this.treeAt = new Int32Array(N).fill(-1);
    this.treeWood = new Int16Array(trees.length);
    trees.forEach(([x, y], i) => { this.treeAt[y * size + x] = i; this.treeWood[i] = TREE_WOOD; this.grid[y * size + x] = G_TREE; });
    this.treeLog = [];
    // Destroyed buildings leave their ruin on the plot until someone builds over it.
    this.ruins = [];
    this.nav = new Nav(this.grid, size);
    this.ents = new Map();
    this.projs = [];
    // Every mine for the whole game: emptied ones leave this.ents but stay known for the fog filter.
    this.mineList = [];
    this.explored = new Map();
    this.lastClash = 0;
    for (const m of mines) {
      const e = { id: this.nextId++, kind: 'm', tx: m.x, ty: m.y, size: MINE_SIZE, x: m.x + MINE_SIZE / 2, y: m.y + MINE_SIZE / 2, gold: MINE_GOLD };
      this.ents.set(e.id, e);
      this.mineList.push(e);
      this.markRect(e.tx, e.ty, MINE_SIZE, G_MINE);
    }
    // Camps block their tent footprint; guards stand around it.
    this.camps = this.map.camps.map((cp, i) => {
      this.markRect(cp.x, cp.y, CAMP_SIZE, G_MINE);
      const camp = { id: i, tx: cp.x, ty: cp.y, x: cp.x + CAMP_SIZE / 2, y: cp.y + CAMP_SIZE / 2, bonus: cp.b, owner: null, team: 0, slot: -1, cap: null, prog: 0, guards: [] };
      // In front of the tent (towards the viewer) so the guards are not hidden behind it.
      const spots = [[1.9, 1.9], [2.8, 0.6], [0.6, 2.8]];
      CAMP_GUARDS.forEach((role, k) => {
        const [dx, dy] = spots[k % spots.length];
        const g = this.spawnCreep(role, camp.x + dx, camp.y + dy);
        g.camp = i;
        camp.guards.push(g.id);
      });
      return camp;
    });
    this.treasures = this.map.treasures.map((t, i) => ({ id: i, ...t, taken: false }));
    this.lootLog = [];
    // Start positions are shuffled so slot 1 is not always in the same corner.
    const order = this.map.starts.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    list.forEach((p, i) => {
      const s = this.map.starts[order[i]];
      p.start = { x: s.x, y: s.y };
      p.gold = START_PRESETS[this.opts.res].gold;
      p.wood = START_PRESETS[this.opts.res].wood;
      const hall = this.placeBuilding(p, 'hall', s.x - 2, s.y - 2, true);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        this.spawnUnit(p, 'worker', s.x + Math.cos(a) * 3.2, s.y + Math.sin(a) * 3.2);
      }
      void hall;
      if (p.ai) p.aiCtl = new AI(this, p);
    });
    this.vis = new Map();
    this.updateVision();
    this.recountSupply();
    this.phase = 'play';
    this.time = 0;
  }

  markRect(tx, ty, s, v) {
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) this.grid[y * this.size + x] = v;
  }

  rectFree(tx, ty, s) {
    if (tx < 1 || ty < 1 || tx + s > this.size - 1 || ty + s > this.size - 1) return false;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) if (this.grid[y * this.size + x] !== G_FREE) return false;
    return true;
  }

  placeBuilding(p, type, tx, ty, done) {
    const def = BUILDINGS[p.fac][type];
    const b = {
      id: this.nextId++, kind: 'b', owner: p.pid, slot: p.slot, fac: p.fac, type, def, tx, ty, size: def.size,
      x: tx + def.size / 2, y: ty + def.size / 2, hp: done ? def.hp : Math.ceil(def.hp * 0.1), maxHp: def.hp,
      done: !!done, progress: done ? 1 : 0, builders: 0, queue: [], rally: null, cd: 0, target: 0,
    };
    this.ents.set(b.id, b);
    this.ruins = this.ruins.filter((r) => r.tx + r.size <= tx || tx + def.size <= r.tx || r.ty + r.size <= ty || ty + def.size <= r.ty);
    this.markRect(tx, ty, def.size, G_BLD);
    this.nav.block(tx, ty, def.size);
    // Units standing on the new footprint step out of it.
    for (const e of this.ents.values()) {
      if (e.kind !== 'u') continue;
      if (e.x >= tx && e.x < tx + def.size && e.y >= ty && e.y < ty + def.size) {
        const f = nearestFree(this.grid, this.size, e.x, e.y, 8);
        if (f) { e.x = f.x + 0.5; e.y = f.y + 0.5; }
      }
    }
    return b;
  }

  spawnUnit(p, role, x, y) {
    const def = UNITS[p.fac][role];
    const f = nearestFree(this.grid, this.size, x, y, 10) || { x: Math.floor(x), y: Math.floor(y) };
    const u = {
      id: this.nextId++, kind: 'u', owner: p.pid, slot: p.slot, fac: p.fac, role, def,
      x: f.x + 0.5, y: f.y + 0.5, hp: def.hp, maxHp: def.hp, r: RADIUS[role] || 0.3,
      order: null, queue: [], cd: 0, anim: 0, face: 1, carry: { type: null, amt: 0 }, scanT: this.rnd() * 0.3,
      stuckT: 0, directT: 0, direct: false, workT: 0, lastRes: null, moved: false, lastAttacker: 0,
    };
    this.ents.set(u.id, u);
    return u;
  }

  spawnCreep(role, x, y) {
    const def = CREEPS[role];
    const f = nearestFree(this.grid, this.size, x, y, 10) || { x: Math.floor(x), y: Math.floor(y) };
    const u = {
      id: this.nextId++, kind: 'u', owner: NEUTRAL, slot: NEUTRAL_SLOT, fac: null, role, def,
      x: f.x + 0.5, y: f.y + 0.5, hp: def.hp, maxHp: def.hp, r: role === 'wolf' ? 0.38 : 0.45,
      order: null, queue: [], cd: 0, anim: 0, face: 1, carry: { type: null, amt: 0 }, scanT: this.rnd() * 0.3,
      stuckT: 0, directT: 0, direct: false, workT: 0, lastRes: null, moved: false, lastAttacker: 0,
    };
    u.home = { x: u.x, y: u.y };
    this.ents.set(u.id, u);
    return u;
  }

  // ---------- helpers ----------
  player(pid) { return this.players.get(pid); }

  // Camp bonus of an entity's owner; only fighting units profit (like upgrades).
  bonusOf(e) {
    if (e.kind !== 'u' || e.role === 'worker' || e.role === 'healer' || e.def.creep) return NO_BONUS;
    return this.players.get(e.owner)?.bonus || NO_BONUS;
  }

  speedOf(u) {
    return u.def.speed * (1 + this.bonusOf(u).speed);
  }

  enemies(a, b) {
    if (!a || !b || a === b) return false;
    // Neutral guards fight every player.
    if (a === NEUTRAL || b === NEUTRAL) return this.players.has(a === NEUTRAL ? b : a);
    const pa = this.players.get(a), pb = this.players.get(b);
    return !!pa && !!pb && pa.team !== pb.team;
  }

  allied(a, b) {
    const pa = this.players.get(a), pb = this.players.get(b);
    return !!pa && !!pb && pa.team === pb.team;
  }

  // Distance from a point to an entity's body (rect for buildings and mines).
  distTo(x, y, e) {
    if (e.kind === 'u') return Math.max(0, Math.hypot(e.x - x, e.y - y) - e.r);
    const cx = Math.max(e.tx, Math.min(e.tx + e.size, x)), cy = Math.max(e.ty, Math.min(e.ty + e.size, y));
    return Math.hypot(cx - x, cy - y);
  }

  nearestOnRect(x, y, tx, ty, s) {
    return { x: Math.max(tx, Math.min(tx + s, x)), y: Math.max(ty, Math.min(ty + s, y)) };
  }

  upLevel(e, key) {
    if (e.kind !== 'u' || e.role === 'worker' || e.role === 'healer') return 0;
    return this.players.get(e.owner)?.up[key] || 0;
  }

  visibleTo(team, x, y) {
    const v = this.vis.get(team);
    if (!v) return true;
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return false;
    return v[ty * this.size + tx] === 1;
  }

  entVisibleTo(team, e) {
    // Workers inside a mine are out of reach and out of sight for everyone but allies.
    if (e.inside) return false;
    if (e.kind === 'u') return this.visibleTo(team, e.x, e.y);
    if (this.players.get(e.owner)?.revealed) return true;
    return this.rectVisibleTo(team, e);
  }

  // Any tile of a footprint (building, mine) in the team's sight.
  rectVisibleTo(team, e) {
    const v = this.vis.get(team);
    if (!v) return true;
    for (let y = e.ty; y < e.ty + e.size; y++) for (let x = e.tx; x < e.tx + e.size; x++) if (v[y * this.size + x]) return true;
    return false;
  }

  emit(ev) {
    this.events.push(ev);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------- goals for navigation ----------
  rectGoal(tx, ty, s) {
    const tiles = [];
    for (let y = ty - 1; y <= ty + s; y++) {
      for (let x = tx - 1; x <= tx + s; x++) {
        if (x >= tx && x < tx + s && y >= ty && y < ty + s) continue;
        if (x < 0 || y < 0 || x >= this.size || y >= this.size) continue;
        tiles.push(y * this.size + x);
      }
    }
    return tiles;
  }

  pointGoal(x, y) {
    const f = nearestFree(this.grid, this.size, x, y, 16);
    return f ? [f.y * this.size + f.x] : [];
  }

  // Steps unit u towards (px, py). Open ground: straight line. Otherwise a per-unit A* path,
  // or for big group orders (shared=true) one flow field per destination shared by the group.
  // Returns 'arrived', 'moving', 'wait' or 'fail'.
  navTo(u, key, goalFn, px, py, reach, shared = false) {
    const d = Math.hypot(px - u.x, py - u.y);
    if (d <= reach) { u.stuckT = 0; return 'arrived'; }
    u.directT -= TICK;
    if (u.navKey !== key || u.directT <= 0) {
      u.direct = lineClear(this.grid, this.size, u.x, u.y, px, py, Math.min(0.42, u.r * 0.9));
      u.directT = 0.35;
      if (u.navKey !== key) { u.navKey = key; u.stuckT = 0; u.bestD = d; u.path = null; u.endAt = null; }
    }
    let sx = px, sy = py;
    if (!u.direct) {
      if (shared) {
        const f = this.nav.get(key, goalFn());
        if (!f) return 'wait';
        const s = this.nav.steer(f, u.x, u.y);
        if (!s) return 'fail';
        if (s.end && d <= reach + 1.2) return 'arrived';
        sx = s.x; sy = s.y;
      } else {
        if (!u.path || u.repath || Math.hypot(u.pathGoal.x - px, u.pathGoal.y - py) > 1.5) {
          if (this.pathBudget <= 0) return 'wait';
          this.pathBudget--;
          u.path = findPath(this.grid, this.size, u.x, u.y, px, py, 5000);
          u.pathI = 0;
          u.pathGoal = { x: px, y: py };
          u.repath = false;
          if (!u.path || !u.path.length) { u.path = null; return 'fail'; }
        }
        let wp = u.path[u.pathI];
        while (u.pathI < u.path.length - 1 && Math.hypot(wp.x - u.x, wp.y - u.y) < 0.35) wp = u.path[++u.pathI];
        if (u.pathI === u.path.length - 1 && Math.hypot(wp.x - u.x, wp.y - u.y) < 0.35) {
          if (d <= reach + 1.2) return 'arrived';
          // The path ends short of the goal (a blocked spot): one more search from here, and when
          // that ends in the same place the goal cannot be reached any closer.
          if (u.endAt && Math.hypot(u.endAt.x - u.x, u.endAt.y - u.y) < 0.5) { u.endAt = null; return 'fail'; }
          u.endAt = { x: u.x, y: u.y };
          u.repath = true;
          return 'wait';
        }
        sx = wp.x; sy = wp.y;
      }
    }
    const dx = sx - u.x, dy = sy - u.y;
    const dl = Math.hypot(dx, dy) || 1;
    const step = Math.min(this.speedOf(u) * TICK, dl);
    this.tryMove(u, u.x + (dx / dl) * step, u.y + (dy / dl) * step);
    if (Math.abs(dx) > 0.05) u.face = dx > 0 ? 1 : -1;
    u.anim = 1;
    u.moved = true;
    // Progress watchdog: crowds around a goal count as arrived, hopeless walks give up.
    if (d < u.bestD - 0.05) { u.bestD = d; u.stuckT = 0; } else u.stuckT += TICK;
    if (u.stuckT > 1.2 && d < reach + 1.5 + (u.crowd || 0)) return 'arrived';
    if (u.stuckT > 2 && !u.repathed) { u.repath = true; u.repathed = true; }
    if (u.stuckT > 5) { u.repathed = false; return 'fail'; }
    return 'moving';
  }

  tryMove(u, nx, ny) {
    const r = Math.min(0.4, u.r * 0.85);
    const ok = (x, y) => !blockedAt(this.grid, this.size, x - r, y - r) && !blockedAt(this.grid, this.size, x + r, y - r)
      && !blockedAt(this.grid, this.size, x - r, y + r) && !blockedAt(this.grid, this.size, x + r, y + r);
    if (ok(nx, ny)) { u.x = nx; u.y = ny; return true; }
    if (ok(nx, u.y)) { u.x = nx; return true; }
    if (ok(u.x, ny)) { u.y = ny; return true; }
    // Stuck inside a blocked tile (e.g. a building placed on top): free movement out.
    if (blockedAt(this.grid, this.size, u.x, u.y)) { u.x = nx; u.y = ny; return true; }
    return false;
  }

  // ---------- spatial hash ----------
  rebuildHash() {
    this.cols = Math.ceil(this.size / CELL);
    this.hash = new Map();
    for (const e of this.ents.values()) {
      if (e.kind === 'm') continue;
      const k = Math.floor(e.y / CELL) * this.cols + Math.floor(e.x / CELL);
      let a = this.hash.get(k);
      if (!a) { a = []; this.hash.set(k, a); }
      a.push(e);
    }
  }

  near(x, y, r, fn) {
    const r0 = r + 3; // buildings are hashed by centre; pad by half the largest footprint
    const cx0 = Math.floor((x - r0) / CELL), cx1 = Math.floor((x + r0) / CELL);
    const cy0 = Math.floor((y - r0) / CELL), cy1 = Math.floor((y + r0) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (cx < 0 || cy < 0 || cx >= this.cols) continue;
        const a = this.hash.get(cy * this.cols + cx);
        if (a) for (const e of a) fn(e);
      }
    }
  }

  // Nearest enemy within r: units first (attackers of buildings are the threat), then buildings.
  findEnemy(u, r, onlyBuildings = false) {
    let best = null, bd = Infinity, bestB = null, bdB = Infinity;
    const team = this.players.get(u.owner)?.team;
    this.near(u.x, u.y, r, (e) => {
      if (e.dead || !this.enemies(u.owner, e.owner)) return;
      const d = this.distTo(u.x, u.y, e);
      if (d > r) return;
      if (!this.entVisibleTo(team, e)) return;
      if (e.kind === 'u' && !onlyBuildings) {
        // Prefer fighters over workers at equal distance.
        const w = d + (e.role === 'worker' ? 1.5 : 0);
        if (w < bd) { bd = w; best = e; }
      } else if (e.kind === 'b') {
        if (d < bdB) { bdB = d; bestB = e; }
      }
    });
    return best || bestB;
  }

  // ---------- commands ----------
  handle(pid, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    const p = this.players.get(pid);
    if (!p) return;
    if (msg.t === 'chat') { this.say(p, msg); return; }
    if (this.phase === 'lobby') { this.lobbyMsg(pid, msg); return; }
    if (this.phase !== 'play' || !p.alive) return;
    switch (msg.t) {
      case 'cmd': this.cmdUnits(p, msg); break;
      case 'place': this.cmdPlace(p, msg); break;
      case 'train': this.cmdTrain(p, msg); break;
      case 'research': this.cmdResearch(p, msg); break;
      case 'cancel': this.cmdCancel(p, msg); break;
      case 'rally': this.cmdRally(p, msg); break;
      default: break;
    }
  }

  ownUnits(p, ids) {
    if (!Array.isArray(ids)) return [];
    const out = [];
    for (const id of ids.slice(0, MAX_IDS)) {
      const e = this.ents.get(id);
      if (e && e.kind === 'u' && e.owner === p.pid && !e.dead) out.push(e);
    }
    return out;
  }

  // Formation slots around (x, y), nearest first.
  slots(x, y, n) {
    const out = [];
    const sp = 0.85;
    for (let ring = 0; out.length < n; ring++) {
      if (ring === 0) { out.push({ x, y }); continue; }
      const cnt = Math.round(ring * 6.3);
      for (let k = 0; k < cnt && out.length < n; k++) {
        const a = (k / cnt) * Math.PI * 2 + ring * 0.4;
        const px = x + Math.cos(a) * ring * sp, py = y + Math.sin(a) * ring * sp;
        if (!blockedAt(this.grid, this.size, px, py)) out.push({ x: px, y: py });
      }
      if (ring > 12) break;
    }
    while (out.length < n) out.push({ x, y });
    return out;
  }

  cmdUnits(p, msg) {
    let units = this.ownUnits(p, msg.ids);
    if (!units.length) return;
    const c = msg.c;
    const q = !!msg.q;
    const x = num(msg.x), y = num(msg.y);
    const give = (u, o) => {
      if (q && (u.order || u.queue.length)) { if (u.queue.length < 16) u.queue.push(o); } else { u.order = o; u.queue = []; u.navKey = null; }
    };
    if (c === 'stop') { for (const u of units) { u.order = null; u.queue = []; } return; }
    if (c === 'hold') { for (const u of units) give(u, { type: 'hold' }); return; }
    let target = null;
    if (msg.target !== undefined) {
      const e = this.ents.get(msg.target);
      if (e && !e.dead) target = e;
      else target = this.ruins.find((r) => r.id === msg.target) || null;
    }
    let tree = -1;
    if (num(msg.tree) !== null && msg.tree >= 0 && msg.tree < this.treeWood.length && this.treeWood[msg.tree] > 0) tree = msg.tree | 0;
    const groundOk = x !== null && y !== null && x >= 0 && y >= 0 && x < this.size && y < this.size;

    const ground = (type) => {
      if (groundOk) this.groundOrders(units, x, y, type, give);
    };

    if (c === 'move') { ground('move'); return; }
    // Rams cannot hurt units, so an attack order on a unit sends them to its spot like a right click.
    const attackTarget = () => {
      const rest = [];
      for (const u of units) {
        if (!(u.def.dmg > 0)) continue;
        if (u.def.onlyBuildings && target.kind !== 'b') rest.push(u); else give(u, { type: 'attack', target: target.id });
      }
      if (rest.length) this.groundOrders(rest, groundOk ? x : target.x, groundOk ? y : target.y, 'move', give);
    };
    if (c === 'amove') {
      if (target && this.enemies(p.pid, target.owner)) { attackTarget(); return; }
      ground('amove');
      return;
    }
    if (c === 'attack') {
      if (target && target.kind !== 'm' && target.owner !== p.pid) attackTarget();
      else ground('amove');
      return;
    }
    if (c === 'repair') {
      if (target && target.kind === 'ruin') this.rebuild(p, target, units, q);
      else if (this.repairable(p, target)) for (const u of units) if (u.def.worker) this.queueBuild(u, { type: 'repair', target: target.id }, q);
      return;
    }
    if (c === 'gather') {
      // A click next to a wood or a mine still counts: take the nearest tree or mine there.
      if (!(target && target.kind === 'm') && tree < 0 && groundOk) {
        const m = this.findMine(x, y, 3);
        if (m) target = m; else tree = this.findTree(x, y, 3);
      }
      for (const u of units) if (u.def.worker) this.giveGather(u, target, tree, give);
      return;
    }
    if (c === 'smart') {
      if (target && target.kind === 'ruin') {
        // Workers sent to an own ruin put the building back up; everyone else just walks there.
        if (units.some((u) => u.def.worker) && this.rebuild(p, target, units, q)) units = units.filter((u) => !u.def.worker);
        if (!units.length) return;
        target = null;
      }
      const rest = [];
      for (const u of units) {
        if (target && target.kind !== 'm' && this.enemies(p.pid, target.owner)) {
          if (u.def.dmg > 0 && !(u.def.onlyBuildings && target.kind !== 'b')) give(u, { type: 'attack', target: target.id });
          else rest.push(u);
        } else if (u.def.worker && target && target.kind === 'b' && target.owner === p.pid && !target.done) {
          give(u, { type: 'construct', target: target.id });
        } else if (u.def.worker && this.repairable(p, target) && !(target.def.dropoff && u.carry.amt > 0)) {
          give(u, { type: 'repair', target: target.id });
        } else if (u.def.worker && target && target.kind === 'b' && target.owner === p.pid && target.def.dropoff && u.carry.amt > 0) {
          give(u, { type: 'gather', res: u.carry.type, phase: 'ret', ...(u.lastRes || {}) });
        } else if (u.def.worker && ((target && target.kind === 'm') || tree >= 0)) {
          this.giveGather(u, target, tree, give);
        } else if (u.def.healer && target && target.kind === 'u' && this.allied(p.pid, target.owner)) {
          give(u, { type: 'follow', target: target.id });
        } else rest.push(u);
      }
      if (rest.length && groundOk) this.groundOrders(rest, x, y, 'move', give);
    }
  }

  // Workers sent to an own ruin raise the same building again: the plot becomes a fresh site of
  // the old type, paid at REBUILD_COST of the build price since the foundations are still there.
  // Requirements are not checked again; the building already stood here.
  rebuild(p, r, units, q) {
    const workers = units.filter((u) => u.def.worker);
    if (!workers.length || r.owner !== p.pid || r.fac !== p.fac) return false;
    const def = BUILDINGS[p.fac][r.type];
    if (!def || !this.rectFree(r.tx, r.ty, r.size)) { this.err(p, 'place'); return false; }
    const cost = { gold: Math.floor((def.cost.gold || 0) * REBUILD_COST), wood: Math.floor((def.cost.wood || 0) * REBUILD_COST) };
    if (!this.canAfford(p, cost)) { this.err(p, p.gold < cost.gold ? 'gold' : 'wood'); return false; }
    const crew = workers.filter((u) => this.canQueueBuild(u, q));
    if (!crew.length) { this.err(p, 'queue'); return false; }
    this.pay(p, cost);
    const b = this.placeBuilding(p, r.type, r.tx, r.ty, false);
    b.paid = cost;
    for (const u of crew) this.queueBuild(u, { type: 'construct', target: b.id }, q);
    return true;
  }

  // Own finished building that has lost health.
  repairable(p, b) {
    return !!(b && b.kind === 'b' && !b.dead && b.owner === p.pid && b.done && b.hp < b.maxHp);
  }

  // Formation for a ground order: fighters take the slots at (x, y), healers in a mixed group
  // get their own slots behind them, on the side the group comes from.
  groundOrders(units, x, y, type, give) {
    const crowd = Math.sqrt(units.length) * 0.5;
    const healers = units.filter((u) => u.def.healer);
    const mix = healers.length > 0 && healers.length < units.length;
    const front = mix ? units.filter((u) => !u.def.healer) : units;
    const assign = (list, cx, cy) => {
      const sl = this.slots(cx, cy, list.length);
      const sorted = [...list].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
      sorted.forEach((u, i) => give(u, { type, x: sl[i].x, y: sl[i].y, gx: cx, gy: cy, lx: x, ly: y, crowd, mix }));
    };
    assign(front, x, y);
    if (!mix) return;
    let mx = 0, my = 0;
    for (const u of units) { mx += u.x; my += u.y; }
    let dx = mx / units.length - x, dy = my / units.length - y;
    const dl = Math.hypot(dx, dy);
    if (dl < 0.5) { dx = 0; dy = 1; } else { dx /= dl; dy /= dl; }
    const back = Math.sqrt(front.length) * 0.45 + HEALER_BACK;
    const f = nearestFree(this.grid, this.size, x + dx * back, y + dy * back, 4);
    if (f) assign(healers, f.x + 0.5, f.y + 0.5); else assign(healers, x, y);
  }

  giveGather(u, target, tree, give) {
    if (target && target.kind === 'm') give(u, { type: 'gather', res: 'gold', mine: target.id, phase: 'go' });
    else if (tree >= 0) give(u, { type: 'gather', res: 'wood', tree, phase: 'go' });
  }

  canAfford(p, cost) {
    return p.gold >= (cost.gold || 0) && p.wood >= (cost.wood || 0);
  }

  pay(p, cost, sign = 1) {
    p.gold -= (cost.gold || 0) * sign;
    p.wood -= (cost.wood || 0) * sign;
  }

  hasBuilding(p, type) {
    for (const e of this.ents.values()) if (e.kind === 'b' && e.owner === p.pid && e.type === type && e.done && !e.dead) return true;
    return false;
  }

  err(p, k) {
    this.emit({ e: 'err', pid: p.pid, k });
  }

  // The one rule for building sites: the footprint is free of terrain, trees, buildings and mines
  // (rectFree), on ground the player's team has explored, clear of other players' units, passes the
  // static rule siteAllowed (border, camps, one free tile around every mine) and does not seal off
  // the ground around a mine. `explored` defaults to the team's own; a caller that only knows part of
  // the world (the client preview) may pass its own array, or call siteAllowed with what it has.
  canPlace(p, type, tx, ty, explored = this.explored.get(p.team) || null) {
    const def = BUILDINGS[p.fac][type];
    if (!def || !Number.isInteger(tx) || !Number.isInteger(ty) || !this.rectFree(tx, ty, def.size)) return false;
    const ctx = { size: this.size, explored, mines: this.liveMines(), camps: this.camps };
    if (!siteAllowed(ctx, type, def.size, tx, ty)) return false;
    if (this.foreignUnitsOn(p, tx, ty, def.size)) return false;
    return !this.sealsMine(tx, ty, def.size);
  }

  liveMines() {
    return this.mineList.filter((m) => !m.dead && m.gold > 0);
  }

  // Units of other players on the footprint (own units step out of the way when the site goes up).
  foreignUnitsOn(p, tx, ty, s) {
    for (const e of this.ents.values()) {
      if (e.kind !== 'u' || e.dead || e.owner === p.pid || e.inside) continue;
      if (e.x + e.r > tx && e.x - e.r < tx + s && e.y + e.r > ty && e.y - e.r < ty + s) return true;
    }
    return false;
  }

  // Free ground reachable from the ring around a mine, counted up to `limit`; `skip` is a footprint
  // {tx, ty, s} that counts as built.
  openAround(m, skip, limit) {
    const { grid, size } = this;
    if (!this.bfs) { this.bfs = new Int32Array(size * size); this.bfsN = 0; }
    const mark = ++this.bfsN;
    const seen = this.bfs;
    const blocked = (x, y) => grid[y * size + x] !== G_FREE || (skip && x >= skip.tx && x < skip.tx + skip.s && y >= skip.ty && y < skip.ty + skip.s);
    const queue = [];
    for (let y = m.ty - 1; y <= m.ty + m.size; y++) {
      for (let x = m.tx - 1; x <= m.tx + m.size; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size || blocked(x, y) || seen[y * size + x] === mark) continue;
        seen[y * size + x] = mark;
        queue.push(x, y);
      }
    }
    for (let h = 0; h < queue.length && queue.length / 2 < limit; h += 2) {
      const x = queue[h], y = queue[h + 1];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= size || ny >= size || seen[ny * size + nx] === mark || blocked(nx, ny)) continue;
          if (dx && dy && (blocked(nx, y) || blocked(x, ny))) continue;
          seen[ny * size + nx] = mark;
          queue.push(nx, ny);
        }
      }
    }
    return queue.length / 2;
  }

  // Would a building here close in a gold mine? Only when it leaves fewer than WALL_OPEN reachable
  // tiles around a mine that had that much room before.
  sealsMine(tx, ty, s) {
    for (const m of this.liveMines()) {
      if (tx > m.tx + m.size + 8 || tx + s < m.tx - 8 || ty > m.ty + m.size + 8 || ty + s < m.ty - 8) continue;
      if (this.openAround(m, { tx, ty, s }, WALL_OPEN) >= WALL_OPEN) continue;
      if (this.openAround(m, null, WALL_OPEN) < WALL_OPEN) continue;
      return true;
    }
    return false;
  }

  cmdPlace(p, msg) {
    const type = msg.b;
    if (!BUILDING_LIST.includes(type)) return;
    const def = BUILDINGS[p.fac][type];
    const tx = num(msg.tx), ty = num(msg.ty);
    if (tx === null || ty === null) return;
    const workers = this.ownUnits(p, msg.ids).filter((u) => u.def.worker);
    if (!workers.length) return;
    if (def.req && !this.hasBuilding(p, def.req)) { this.err(p, 'req'); return; }
    if (!this.canAfford(p, def.cost)) { this.err(p, p.gold < def.cost.gold ? 'gold' : 'wood'); return; }
    if (!this.canPlace(p, type, Math.floor(tx), Math.floor(ty))) { this.err(p, 'place'); return; }
    const cx = tx + def.size / 2, cy = ty + def.size / 2;
    workers.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    // A full order queue would leave the paid site without a builder.
    const u = workers.find((w) => this.canQueueBuild(w, msg.q));
    if (!u) { this.err(p, 'queue'); return; }
    // The site appears and is paid right away (classic RTS), so any worker can be sent to it.
    this.pay(p, def.cost);
    const b = this.placeBuilding(p, type, Math.floor(tx), Math.floor(ty), false);
    b.paid = { gold: def.cost.gold || 0, wood: def.cost.wood || 0 };
    const o = { type: 'construct', target: b.id };
    this.queueBuild(u, o, msg.q);
  }

  // Room for one more site in the worker's orders (queueBuild adds exactly one entry).
  canQueueBuild(u, q) {
    return !q || (!u.order && !u.queue.length) || u.queue.length < QUEUE_ORDERS;
  }

  // Shift-queued sites run in order. Gathering never ends on its own, so it moves behind
  // the sites: the worker builds first and then goes back to work.
  queueBuild(u, o, q) {
    if (!q || (!u.order && !u.queue.length)) { u.order = o; u.queue = []; u.navKey = null; return; }
    if (u.queue.length >= QUEUE_ORDERS) return;
    if (u.order?.type === 'gather') {
      u.queue.unshift({ ...u.order, phase: u.order.phase === 'ret' ? 'ret' : 'go' });
      u.order = o;
      u.navKey = null;
      return;
    }
    const gi = u.queue.findIndex((x) => x.type === 'gather');
    if (gi >= 0) u.queue.splice(gi, 0, o); else u.queue.push(o);
  }

  ownBuilding(p, id) {
    const b = this.ents.get(id);
    return b && b.kind === 'b' && b.owner === p.pid && !b.dead ? b : null;
  }

  queuedSupply(p) {
    let s = 0;
    for (const e of this.ents.values()) {
      if (e.dead) continue;
      if (e.kind === 'u' && e.owner === p.pid) s += e.def.supply;
      else if (e.kind === 'b' && e.owner === p.pid) for (const it of e.queue) if (it.u) s += UNITS[p.fac][it.u].supply;
    }
    return s;
  }

  cmdTrain(p, msg) {
    const b = this.ownBuilding(p, msg.id);
    if (!b || !b.done || !b.def.trains.includes(msg.u)) return;
    if (b.queue.length >= queueMax(b.def)) { this.err(p, 'queue'); return; }
    const def = UNITS[p.fac][msg.u];
    if (!this.canAfford(p, def.cost)) { this.err(p, p.gold < def.cost.gold ? 'gold' : 'wood'); return; }
    if (this.queuedSupply(p) + def.supply > p.supplyMax) { this.err(p, 'supply'); return; }
    this.pay(p, def.cost);
    b.queue.push({ u: msg.u, t: 0, time: def.time, cost: def.cost });
  }

  cmdResearch(p, msg) {
    const b = this.ownBuilding(p, msg.id);
    const key = msg.r;
    if (!b || !b.done || !(b.def.research || []).includes(key)) return;
    const pending = [...this.ents.values()].some((e) => e.kind === 'b' && e.owner === p.pid && e.queue.some((it) => it.r === key));
    const lvl = p.up[key];
    if (pending || lvl >= UPGRADES[key].levels) return;
    if (b.queue.length >= queueMax(b.def)) { this.err(p, 'queue'); return; }
    const cost = upgradeCost(key, lvl);
    if (!this.canAfford(p, cost)) { this.err(p, p.gold < cost.gold ? 'gold' : 'wood'); return; }
    this.pay(p, cost);
    b.queue.push({ r: key, t: 0, time: UPGRADES[key].time, cost });
  }

  cmdCancel(p, msg) {
    const b = this.ownBuilding(p, msg.id);
    if (!b) return;
    if (!b.done) {
      // An untouched site is a misclick: full refund; a started one returns 75 %. Both of what was
      // actually paid (a rebuilt ruin cost less than the full price).
      const k = b.progress > 0 ? 0.75 : 1;
      const paid = b.paid || { gold: 0, wood: 0 };
      this.pay(p, { gold: Math.floor(paid.gold * k), wood: Math.floor(paid.wood * k) }, -1);
      this.destroy(b, true);
      return;
    }
    if (!b.queue.length) return;
    let i = num(msg.i);
    if (i === null || i < 0 || i >= b.queue.length) i = b.queue.length - 1;
    const [it] = b.queue.splice(i | 0, 1);
    this.pay(p, it.cost, -1);
  }

  cmdRally(p, msg) {
    const ids = Array.isArray(msg.ids) ? msg.ids.slice(0, 32) : [msg.id];
    const x = num(msg.x), y = num(msg.y);
    if (x === null || y === null) return;
    let tree = -1;
    if (num(msg.tree) !== null && msg.tree >= 0 && msg.tree < this.treeWood.length) tree = msg.tree | 0;
    const t = msg.target !== undefined ? this.ents.get(msg.target) : null;
    for (const id of ids) {
      const b = this.ownBuilding(p, id);
      if (b) b.rally = { x, y, mine: t && t.kind === 'm' ? t.id : undefined, tree: tree >= 0 ? tree : undefined };
    }
  }

  // ---------- simulation ----------
  advance(elapsed) {
    if (this.phase === 'lobby' && this.starting > 0) {
      const before = Math.ceil(this.starting);
      this.starting = Math.max(0, this.starting - Math.min(elapsed, 0.25));
      const n = Math.ceil(this.starting);
      if (n > 0 && n < before) this.sysChat('start', n);
      if (this.starting === 0) {
        // Someone left during the countdown and only one team is left: stay in the lobby.
        if (this.teamCount() < 2 && this.players.size > 1) { this.lobbyError(this.players.get(this.hostPid), 'err.oneTeam'); return; }
        this.start();
      }
      return;
    }
    if (this.phase !== 'play') return;
    this.acc += Math.min(elapsed, 0.25);
    let n = 0;
    while (this.acc >= TICK && n < 6) {
      this.acc -= TICK;
      this.step();
      n++;
    }
  }

  step() {
    this.tickN++;
    this.time += TICK;
    this.nav.beginTick();
    this.pathBudget = 8;
    this.rebuildHash();
    for (const p of this.players.values()) {
      if (p.aiCtl && p.alive && this.tickN % 10 === p.slot % 10) p.aiCtl.update();
    }
    for (const e of this.ents.values()) {
      if (e.dead) continue;
      if (e.kind === 'u') this.updateUnit(e);
      else if (e.kind === 'b') this.updateBuilding(e);
    }
    this.separate();
    this.updateProjectiles();
    if (this.tickN % 5 === 0) this.updateCamps();
    if (this.tickN % 4 === 2) this.updateTreasures();
    if (this.tickN % 20 === 10) this.regenTick();
    for (const [id, e] of this.ents) if (e.dead) this.ents.delete(id);
    this.recountSupply();
    if (this.tickN % 4 === 0) this.updateVision();
    if (this.tickN % 20 === 0) this.checkVictory();
  }

  recountSupply() {
    for (const p of this.players.values()) {
      p.supplyMax = 0;
      p.supply = 0;
    }
    for (const e of this.ents.values()) {
      const p = this.players.get(e.owner);
      if (!p || e.dead) continue;
      if (e.kind === 'b' && e.done) p.supplyMax += e.def.supply;
      if (e.kind === 'u') p.supply += e.def.supply;
    }
    for (const p of this.players.values()) p.supplyMax = Math.min(SUPPLY_CAP, p.supplyMax);
  }

  updateVision() {
    const teams = new Map();
    for (const p of this.players.values()) if (!teams.has(p.team)) teams.set(p.team, []);
    for (const e of this.ents.values()) {
      if (e.kind === 'm' || e.dead) continue;
      const p = this.players.get(e.owner);
      if (!p) continue;
      // A site nobody has worked on yet is only a marker on the ground: it sees nothing.
      if (e.kind === 'b' && !e.done && !(e.progress > 0)) continue;
      teams.get(p.team).push({ x: e.x, y: e.y, sight: e.kind === 'b' ? (e.done ? e.def.sight : 3) + e.size / 2 : e.def.sight });
    }
    for (const [team, src] of teams) {
      let v = this.vis.get(team);
      if (!v) { v = new Uint8Array(this.size * this.size); this.vis.set(team, v); }
      computeVision(this.size, src, v);
      let ex = this.explored.get(team);
      if (!ex) { ex = new Uint8Array(this.size * this.size); this.explored.set(team, ex); }
      for (let i = 0; i < v.length; i++) if (v[i]) ex[i] = 1;
    }
  }

  checkVictory() {
    const has = new Map(), hall = new Set();
    for (const e of this.ents.values()) {
      if (e.kind !== 'b' || e.dead) continue;
      has.set(e.owner, true);
      if (e.type === 'hall' && e.done) hall.add(e.owner);
    }
    // No hiding a last farm: a player without a hall for REVEAL_AFTER s is shown to everyone.
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      p.noHall = hall.has(p.pid) ? 0 : (p.noHall || 0) + 1;
      const rev = p.noHall >= REVEAL_AFTER;
      if (rev && !p.revealed) this.emit({ e: 'revealed', who: p.pid });
      p.revealed = rev;
    }
    for (const p of this.players.values()) {
      if (p.alive && !has.get(p.pid)) {
        p.alive = false;
        for (const e of this.ents.values()) if (e.kind === 'u' && e.owner === p.pid) e.dead = true;
        this.emit({ e: 'defeat', who: p.pid });
      }
    }
    const teams = new Set([...this.players.values()].filter((p) => p.alive).map((p) => p.team));
    if (teams.size <= 1 && this.players.size > 1) {
      this.phase = 'over';
      this.result = { team: [...teams][0] ?? null, time: this.time };
      this.emit({ e: 'over', team: this.result.team });
      return;
    }
    // A stalemate would run forever (no gold, no fighting): after DRAW_AFTER s the match ends as a draw
    // once the teams have not hurt each other for DRAW_IDLE s.
    if (this.phase === 'play' && this.time >= DRAW_AFTER && this.time - this.lastClash >= DRAW_IDLE) {
      this.phase = 'over';
      this.result = { team: null, draw: true, time: this.time };
      this.emit({ e: 'over', team: null, draw: true });
    }
  }

  // ---------- units ----------
  nextOrder(u) {
    u.order = u.queue.length ? u.queue.shift() : null;
    u.navKey = null;
  }

  updateUnit(u) {
    if (u.cd > 0) u.cd -= TICK;
    u.moved = false;
    u.crowd = 0;
    const prevAnim = u.anim;
    u.anim = 0;
    const o = u.order;
    if (u.def.healer && this.healerEvade(u, o)) { /* stepped away from a threat */ }
    else if (!o) this.idle(u);
    else {
      u.crowd = o.crowd || 0;
      switch (o.type) {
        case 'move': this.orderMove(u, o, false); break;
        case 'amove': this.orderMove(u, o, true); break;
        case 'attack': this.orderAttack(u, o); break;
        case 'hold': this.orderHold(u); break;
        case 'gather': this.orderGather(u, o); break;
        case 'construct': this.orderConstruct(u, o); break;
        case 'repair': this.orderRepair(u, o); break;
        case 'follow': this.orderFollow(u, o); break;
        default: this.nextOrder(u);
      }
    }
    u.inside = u.anim === ANIM_INSIDE;
    if (u.anim !== prevAnim) u.animStart = this.time;
  }

  idle(u) {
    const d = u.def;
    if (d.creep) { this.creepIdle(u); return; }
    u.scanT -= TICK;
    if (u.scanT > 0) return;
    u.scanT = 0.3;
    if (d.healer) { this.autoHeal(u, d.sight); return; }
    if (d.worker || d.dmg <= 0) return;
    const e = this.findEnemy(u, d.sight - 0.5, d.onlyBuildings);
    if (e) u.order = { type: 'attack', target: e.id, auto: true, ox: u.x, oy: u.y };
  }

  // Guards stay at their camp: walk home after a chase, heal up there, then watch again.
  creepIdle(u) {
    const h = u.home;
    if (Math.hypot(u.x - h.x, u.y - h.y) > 1.2) {
      u.order = { type: 'move', x: h.x, y: h.y };
      u.navKey = null;
      return;
    }
    if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.04 * TICK);
    u.scanT -= TICK;
    if (u.scanT > 0) return;
    u.scanT = 0.4;
    const e = this.findEnemy(u, u.def.sight - 1);
    if (e && e.kind === 'u') this.campAggro(this.camps[u.camp], e);
  }

  campAggro(camp, target) {
    if (!camp || !target || target.dead) return;
    for (const id of camp.guards) {
      const g = this.ents.get(id);
      if (g && !g.dead && (!g.order || g.order.type !== 'attack')) {
        g.order = { type: 'attack', target: target.id, auto: true, ox: g.home.x, oy: g.home.y };
        g.navKey = null;
      }
    }
  }

  // ---------- camps and treasures ----------
  updateCamps() {
    const dt = TICK * 5;
    for (const c of this.camps) {
      // Owner gone: the camp turns neutral again.
      if (c.owner && !this.players.get(c.owner)?.alive) this.setCampOwner(c, null);
      c.guards = c.guards.filter((id) => this.ents.get(id) && !this.ents.get(id).dead);
      if (c.guards.length) { c.prog = 0; c.cap = null; continue; }
      const count = new Map(); // team -> {n, pid}
      this.near(c.x, c.y, CAMP.radius, (e) => {
        if (e.kind !== 'u' || e.dead || e.def.creep) return;
        if (Math.hypot(e.x - c.x, e.y - c.y) > CAMP.radius) return;
        const p = this.players.get(e.owner);
        if (!p || !p.alive) return;
        const t = count.get(p.team) || { n: 0, pid: e.owner };
        t.n++;
        count.set(p.team, t);
      });
      if (count.size !== 1) {
        // Nobody there: progress fades; contested: progress holds.
        if (!count.size && c.prog > 0) { c.prog = Math.max(0, c.prog - dt * 0.5); if (!c.prog) c.cap = null; }
        continue;
      }
      const [team, who] = [...count.entries()][0];
      if (team === c.team) { c.prog = 0; c.cap = null; continue; }
      if (c.cap && c.cap.team !== team) c.prog = 0;
      if (!c.cap || c.cap.team !== team) c.cap = { team, pid: who.pid, slot: this.players.get(who.pid).slot };
      c.prog += dt;
      if (c.prog >= CAMP.time) this.setCampOwner(c, this.players.get(c.cap.pid) ? c.cap.pid : who.pid);
    }
  }

  setCampOwner(c, pid) {
    const old = c.owner;
    const p = pid ? this.players.get(pid) : null;
    c.owner = p ? pid : null;
    c.team = p ? p.team : 0;
    c.slot = p ? p.slot : -1;
    c.prog = 0;
    c.cap = null;
    this.recountBonus();
    if (p) this.emit({ e: 'camp', x: r2(c.x), y: r2(c.y), sl: p.slot, b: c.bonus, pid0: old || undefined });
    if (p) { p.stats.camps++; this.emit({ e: 'campwon', pid, b: c.bonus }); }
    if (old && this.players.has(old)) this.emit({ e: 'camplost', pid: old, b: c.bonus });
  }

  recountBonus() {
    for (const p of this.players.values()) {
      const b = { dmg: 0, armor: 0, speed: 0, regen: 0 };
      for (const c of this.camps) if (c.owner === p.pid) b[c.bonus] += CAMP_BONUS_VALUE[c.bonus];
      b.speed = r2(b.speed);
      p.bonus = b;
    }
  }

  updateTreasures() {
    for (const t of this.treasures) {
      if (t.taken) continue;
      let finder = null;
      this.near(t.x, t.y, LOOT_R, (e) => {
        if (finder || e.kind !== 'u' || e.dead || e.def.creep) return;
        if (Math.hypot(e.x - t.x, e.y - t.y) <= LOOT_R + e.r) finder = e;
      });
      if (!finder) continue;
      const p = this.players.get(finder.owner);
      if (!p) continue;
      t.taken = true;
      p[t.k] += t.amt;
      p.stats[t.k] += t.amt;
      this.lootLog.push(t.id);
      this.emit({ e: 'loot', x: t.x, y: t.y, k: t.k, amt: t.amt, sl: p.slot });
      this.emit({ e: 'found', pid: p.pid, k: t.k, amt: t.amt });
    }
  }

  regenTick() {
    for (const e of this.ents.values()) {
      if (e.kind !== 'u' || e.dead || e.hp >= e.maxHp) continue;
      const r = this.bonusOf(e).regen;
      if (r) e.hp = Math.min(e.maxHp, e.hp + r);
    }
  }

  // Healers on their own judgement (idle, healing, attack-move, follow) step away from enemy
  // fighters that come close. Direct move and hold orders are obeyed as given.
  healerEvade(u, o) {
    if (o && o.type !== 'amove' && o.type !== 'follow') { u.flee = null; return false; }
    u.safeT = (u.safeT || 0) - TICK;
    if (u.safeT <= 0) {
      u.safeT = 0.25;
      u.flee = this.fleeDir(u);
    }
    if (!u.flee) return false;
    for (const a of [0, 0.6, -0.6, 1.2, -1.2, 1.6, -1.6]) {
      const c = Math.cos(a), s = Math.sin(a);
      const fx = u.flee.x * c - u.flee.y * s, fy = u.flee.x * s + u.flee.y * c;
      const step = this.speedOf(u) * TICK;
      if (this.tryMove(u, u.x + fx * step, u.y + fy * step)) {
        if (Math.abs(fx) > 0.05) u.face = fx > 0 ? 1 : -1;
        u.anim = 1;
        u.moved = true;
        u.navKey = null;
        return true;
      }
    }
    u.flee = null;
    return false;
  }

  // Direction away from visible enemy units that are too close, or null when it is safe.
  fleeDir(u) {
    const team = this.players.get(u.owner)?.team;
    let fx = 0, fy = 0;
    this.near(u.x, u.y, 2 + HEALER_GAP + 1, (e) => {
      if (e.kind !== 'u' || e.dead || e.inside || !(e.def.dmg > 0) || e.def.onlyBuildings || !this.enemies(u.owner, e.owner)) return;
      const safe = Math.min(e.def.range, 2) + HEALER_GAP;
      const dx = u.x - e.x, dy = u.y - e.y;
      const dl = Math.hypot(dx, dy);
      if (dl >= safe + e.r || !this.entVisibleTo(team, e)) return;
      const w = (safe + e.r - dl) / safe + 0.2;
      fx += (dx / (dl || 1)) * w;
      fy += (dy / (dl || 1)) * w;
    });
    const l = Math.hypot(fx, fy);
    return l > 0.01 ? { x: fx / l, y: fy / l } : null;
  }

  // On attack-moves and mixed group moves a healer never gets ahead of the foremost own fighter.
  healerLags(u, o) {
    const lx = o.lx ?? o.gx, ly = o.ly ?? o.gy;
    if (lx === undefined || ly === undefined) return false;
    u.lagT = (u.lagT || 0) - TICK;
    if (u.lagT > 0) return u.lag;
    u.lagT = 0.25;
    let lead = Infinity;
    this.near(u.x, u.y, 9, (e) => {
      if (e.kind !== 'u' || e.dead || e.owner !== u.owner || e.def.healer || e.def.worker || !(e.def.dmg > 0)) return;
      const t = e.order?.type;
      if ((t !== 'amove' && t !== 'move' && t !== 'attack') || Math.hypot(e.x - u.x, e.y - u.y) > 9) return;
      lead = Math.min(lead, Math.hypot(e.x - lx, e.y - ly));
    });
    u.lag = lead < Infinity && Math.hypot(u.x - lx, u.y - ly) < lead + HEALER_LAG;
    return u.lag;
  }

  // Who a healer would heal within r: the most wounded ally, never itself and never a ram.
  healTarget(u, r) {
    let best = null, bv = 0;
    this.near(u.x, u.y, r, (e) => {
      if (e.kind !== 'u' || e.dead || e === u || !this.allied(u.owner, e.owner) || e.hp >= e.maxHp || e.def.onlyBuildings) return;
      const missing = e.maxHp - e.hp;
      if (Math.hypot(e.x - u.x, e.y - u.y) <= r && missing > bv) { bv = missing; best = e; }
    });
    return best;
  }

  autoHeal(u, r) {
    const best = this.healTarget(u, r);
    if (best) { u.order = { type: 'follow', target: best.id, auto: true }; u.navKey = null; }
  }

  orderFollow(u, o) {
    const t = this.ents.get(o.target);
    if (!t || t.dead) { this.nextOrder(u); return; }
    const d = u.def;
    const dist = Math.hypot(t.x - u.x, t.y - u.y);
    if (d.healer && t.hp < t.maxHp && dist <= d.range) {
      u.face = t.x >= u.x ? 1 : -1;
      u.anim = 2;
      if (u.cd <= 0) {
        t.hp = Math.min(t.maxHp, t.hp + d.heal);
        u.cd = d.cd;
        this.emit({ e: 'heal', x: r2(t.x), y: r2(t.y) });
      }
      return;
    }
    if (o.auto && t.hp >= t.maxHp) { this.nextOrder(u); return; }
    // Healers keep a step back from the unit they follow instead of crowding into its fight.
    const reach = d.healer ? 3 : 1.5;
    if (dist > reach + 0.1) {
      const r = this.navTo(u, `p:${Math.floor(t.y) * this.size + Math.floor(t.x)}`, () => this.pointGoal(t.x, t.y), t.x, t.y, reach);
      if (r === 'fail') this.nextOrder(u);
    }
  }

  orderMove(u, o, attackMove) {
    if (attackMove && u.def.dmg > 0) {
      u.scanT -= TICK;
      if (u.scanT <= 0) {
        u.scanT = 0.3;
        const e = this.findEnemy(u, u.def.sight - 0.5, u.def.onlyBuildings);
        if (e) {
          // Fight, then continue the attack-move.
          u.queue.unshift(o);
          u.order = { type: 'attack', target: e.id, auto: true, ox: u.x, oy: u.y };
          return;
        }
      }
    }
    if (attackMove && u.def.healer) {
      u.scanT -= TICK;
      if (u.scanT <= 0) {
        u.scanT = 0.4;
        const before = u.order;
        this.autoHeal(u, u.def.sight);
        if (u.order !== before) { u.queue.unshift(o); return; }
      }
    }
    if (u.def.healer && (attackMove || o.mix) && this.healerLags(u, o)) return;
    const gi = Math.floor(o.gy) * this.size + Math.floor(o.gx);
    const r = this.navTo(u, `p:${gi}`, () => this.pointGoal(o.gx, o.gy), o.x, o.y, 0.15, (o.crowd || 0) >= 1);
    if (r === 'arrived' || r === 'fail') this.nextOrder(u);
  }

  orderHold(u) {
    const d = u.def;
    if (d.healer) {
      u.scanT -= TICK;
      if (u.scanT <= 0) {
        u.scanT = 0.3;
        // Same targets as an idle healer, but only what is in reach: hold means hold.
        const best = this.healTarget(u, d.range);
        if (best && u.cd <= 0) { best.hp = Math.min(best.maxHp, best.hp + d.heal); u.cd = d.cd; u.anim = 2; this.emit({ e: 'heal', x: r2(best.x), y: r2(best.y) }); }
      }
      return;
    }
    if (d.dmg <= 0) return;
    let t = u.holdTarget ? this.ents.get(u.holdTarget) : null;
    if (!t || t.dead || t.inside || this.distTo(u.x, u.y, t) > d.range) {
      u.scanT -= TICK;
      if (u.scanT > 0) return;
      u.scanT = 0.25;
      t = this.findEnemy(u, d.range, d.onlyBuildings);
      u.holdTarget = t ? t.id : 0;
    }
    if (t) this.strike(u, t);
  }

  // In range: face, animate, hit when the cooldown is up.
  strike(u, t) {
    const d = u.def;
    u.face = (t.x >= u.x) ? 1 : -1;
    u.anim = 2;
    if (u.cd > 0) return;
    u.cd = d.cd;
    // Siege engines gain a share per weapons level, a flat +2 would not matter to them.
    const lvl = this.upLevel(u, 'weapons');
    const dmg = (u.role === 'siege' ? d.dmg * (1 + lvl * SIEGE_UP) : d.dmg + lvl * UPGRADE_BONUS.weapons) + this.bonusOf(u).dmg;
    if (d.proj) {
      const tx = t.x, ty = t.y;
      const dist = Math.hypot(tx - u.x, ty - u.y);
      const dur = Math.max(0.1, dist / PROJ_SPEED[d.proj]);
      this.projs.push({ k: d.proj, x0: u.x, y0: u.y, tx, ty, target: t.id, t: 0, dur, dmg, splash: d.splash || 0, bldMult: d.bldMult || 1, vs: d.vs || null, owner: u.owner, src: u.id });
      this.emit({ e: 'shot', k: d.proj, x0: r2(u.x), y0: r2(u.y), x1: r2(tx), y1: r2(ty), d: r2(dur) });
    } else {
      this.damage(t, dmg, u);
      this.emit({ e: 'melee', x: r2(t.x), y: r2(t.y), k: u.role });
    }
  }

  orderAttack(u, o) {
    const t = this.ents.get(o.target);
    const d = u.def;
    const team = this.players.get(u.owner)?.team;
    if (!t || t.dead || (t.kind === 'u' && d.onlyBuildings) || !this.entVisibleTo(team, t)) { this.nextOrder(u); return; }
    const dist = this.distTo(u.x, u.y, t);
    if (dist <= d.range) {
      if (d.minRange && dist < d.minRange) {
        if (o.auto) { this.nextOrder(u); return; }
        // Back off to minimum range.
        const dx = u.x - t.x, dy = u.y - t.y, l = Math.hypot(dx, dy) || 1;
        this.tryMove(u, u.x + (dx / l) * this.speedOf(u) * TICK, u.y + (dy / l) * this.speedOf(u) * TICK);
        u.anim = 1;
        return;
      }
      this.strike(u, t);
      return;
    }
    if (o.auto && Math.hypot(u.x - o.ox, u.y - o.oy) > (d.creep ? CAMP.leash : d.sight + 3)) { this.nextOrder(u); return; }
    let r;
    if (t.kind === 'u') {
      r = this.navTo(u, `p:${Math.floor(t.y) * this.size + Math.floor(t.x)}`, () => this.pointGoal(t.x, t.y), t.x, t.y, d.range * 0.9 + t.r);
    } else {
      const pnt = this.nearestOnRect(u.x, u.y, t.tx, t.ty, t.size);
      r = this.navTo(u, `r:${t.tx},${t.ty},${t.size}`, () => this.rectGoal(t.tx, t.ty, t.size), pnt.x, pnt.y, Math.max(0.5, d.range * 0.9));
    }
    if (r === 'fail') this.nextOrder(u);
  }

  // One alert per front: a fight keeps quiet for ALERT_GAP s, but an attack elsewhere still reports.
  // The client drops alerts that happen inside the camera view.
  alertAt(owner, x, y) {
    owner.alerts = owner.alerts.filter((a) => this.time - a.t < ALERT_GAP);
    if (owner.alerts.some((a) => Math.hypot(a.x - x, a.y - y) < ALERT_RADIUS)) return;
    owner.alerts.push({ x, y, t: this.time });
    this.emit({ e: 'alert', pid: owner.pid, x: r2(x), y: r2(y) });
  }

  damage(t, raw, src) {
    if (t.dead) return;
    const sd = src?.def;
    if (sd?.onlyBuildings && t.kind !== 'b') return;
    let mult = 1;
    if (t.kind === 'b') mult = sd?.bldMult || src?.bldMult || 1;
    // Counter bonus against a unit role (spears vs. riders, riders vs. archers and siege, ...).
    else mult = (sd?.vs || src?.vs)?.[t.role] || 1;
    const armor = (t.kind === 'u' ? t.def.armor + this.upLevel(t, 'armor') * UPGRADE_BONUS.armor + this.bonusOf(t).armor : t.def.armor);
    const amount = Math.max(1, raw * mult - armor);
    t.hp -= amount;
    const owner = this.players.get(t.owner);
    if (owner) this.alertAt(owner, t.x, t.y);
    const attacker = src && src.kind === 'u' ? src : (src?.src ? this.ents.get(src.src) : null);
    if (t.kind === 'u' && attacker && !attacker.dead) {
      t.lastAttacker = attacker.id;
      // Idle fighters strike back; idle workers flee a little.
      if (!t.order && t.def.dmg > 0 && !t.def.worker && !(t.def.onlyBuildings)) t.order = { type: 'attack', target: attacker.id, auto: true, ox: t.home?.x ?? t.x, oy: t.home?.y ?? t.y };
      // A hit guard calls the whole camp.
      if (t.def.creep && t.camp !== undefined) this.campAggro(this.camps[t.camp], attacker);
    }
    // Towers and the hall shoot arrows owned by the building; a shooter may die before its arrow lands.
    // Credit goes to the owner of whatever dealt the damage.
    const ap = src ? this.players.get(src.owner) : null;
    if (ap && owner && ap.team !== owner.team) this.lastClash = this.time;
    if (t.hp <= 0) {
      if (ap) {
        // Hostile kills only (players and creeps); unitKills also feeds the Chronik.
        if (!this.allied(ap.pid, t.owner)) ap.stats[t.kind === 'u' ? 'unitKills' : 'bKills']++;
      }
      if (t.kind === 'u') this.killUnit(t);
      else this.destroy(t, false);
    }
  }

  killUnit(u) {
    u.dead = true;
    const p = this.players.get(u.owner);
    if (p) p.stats.lost++;
    this.emit({ e: 'die', x: r2(u.x), y: r2(u.y), s: u.def.sprite, sl: u.slot, f: u.face });
  }

  destroy(b, silent) {
    if (b.dead) return;
    b.dead = true;
    this.markRect(b.tx, b.ty, b.size, G_FREE);
    const owner = this.players.get(b.owner);
    if (!silent && owner) owner.stats.bLost++;
    // Refund queued items so a lost building does not also eat the money twice.
    if (owner) for (const it of b.queue) this.pay(owner, it.cost, -1);
    b.queue = [];
    if (!silent) {
      this.ruins.push({ id: this.nextId++, kind: 'ruin', owner: b.owner, slot: b.slot, x: b.x, y: b.y, tx: b.tx, ty: b.ty, size: b.size, type: b.type, fac: b.fac });
      this.emit({ e: 'bdie', x: r2(b.x), y: r2(b.y), type: b.type, fac: b.fac, size: b.size, tx: b.tx, ty: b.ty });
    }
    else this.emit({ e: 'bgone', id: b.id });
  }

  updateProjectiles() {
    const keep = [];
    for (const pr of this.projs) {
      pr.t += TICK;
      if (pr.t < pr.dur) { keep.push(pr); continue; }
      if (pr.splash > 0) {
        this.near(pr.tx, pr.ty, pr.splash, (e) => {
          if (e.dead || e.inside || !this.enemies(pr.owner, e.owner)) return;
          const d = this.distTo(pr.tx, pr.ty, e);
          if (d <= pr.splash) this.damage(e, pr.dmg * (d < pr.splash * 0.4 ? 1 : 0.5), pr);
        });
        this.emit({ e: 'boom', x: r2(pr.tx), y: r2(pr.ty) });
      } else {
        const t = this.ents.get(pr.target);
        if (t && !t.dead && !t.inside) this.damage(t, pr.dmg, pr);
      }
    }
    this.projs = keep;
  }

  separate() {
    for (const a of this.ents.values()) {
      if (a.kind !== 'u' || a.dead) continue;
      let px = 0, py = 0;
      this.near(a.x, a.y, 1.4, (b) => {
        if (b === a || b.kind !== 'u' || b.dead) return;
        const dx = a.x - b.x, dy = a.y - b.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) return;
        const d = Math.sqrt(d2) || 0.01;
        // Moving units shoulder past idle ones; idle ones make room.
        const w = a.moved && !b.moved ? 0.25 : !a.moved && b.moved ? 0.75 : 0.5;
        const push = (min - d) * w;
        px += (d2 > 0 ? dx / d : (a.id % 7) - 3) * push;
        py += (d2 > 0 ? dy / d : (a.id % 5) - 2) * push;
      });
      if (px || py) {
        const l = Math.hypot(px, py), m = Math.min(l, 0.12);
        this.tryMove(a, a.x + (px / l) * m, a.y + (py / l) * m);
      }
    }
  }

  // ---------- gathering ----------
  nearestDrop(u) {
    let best = null, bd = Infinity;
    for (const e of this.ents.values()) {
      if (e.kind !== 'b' || e.dead || !e.done || !e.def.dropoff || e.owner !== u.owner) continue;
      const d = this.distTo(u.x, u.y, e);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  findTree(x, y, r = 10) {
    const cx = Math.floor(x), cy = Math.floor(y);
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx, ty = cy + dy;
        if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) continue;
        const i = this.treeAt[ty * this.size + tx];
        if (i < 0 || this.treeWood[i] <= 0) continue;
        // Only trees with an open side can be chopped.
        let open = false;
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = tx + ox, ny = ty + oy;
          if (nx >= 0 && ny >= 0 && nx < this.size && ny < this.size && this.grid[ny * this.size + nx] === G_FREE) { open = true; break; }
        }
        if (!open) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  findMine(x, y, r = 18) {
    let best = null, bd = Infinity;
    for (const e of this.ents.values()) {
      if (e.kind !== 'm' || e.dead || e.gold <= 0) continue;
      const d = this.distTo(x, y, e);
      if (d < r && d < bd) { bd = d; best = e; }
    }
    return best;
  }

  orderGather(u, o) {
    const p = this.players.get(u.owner);
    if (u.carry.amt > 0 && u.carry.type !== o.res) u.carry = { type: null, amt: 0 };
    if (o.phase !== 'ret' && u.carry.amt >= CARRY[o.res]) o.phase = 'ret';
    if (o.phase === 'ret') {
      const drop = this.nearestDrop(u);
      if (!drop) { this.nextOrder(u); return; }
      const pnt = this.nearestOnRect(u.x, u.y, drop.tx, drop.ty, drop.size);
      const r = this.navTo(u, `r:${drop.tx},${drop.ty},${drop.size}`, () => this.rectGoal(drop.tx, drop.ty, drop.size), pnt.x, pnt.y, REACH);
      if (r === 'arrived') {
        if (u.carry.type === 'gold') p.gold += u.carry.amt; else if (u.carry.type === 'wood') p.wood += u.carry.amt;
        if (p.stats[u.carry.type] !== undefined) p.stats[u.carry.type] += u.carry.amt;
        u.carry = { type: null, amt: 0 };
        o.phase = 'go';
        u.navKey = null;
        // A felled tree is no reason to stop: the next trip looks for one near where it stood.
        if (o.mine === undefined && o.tree === undefined && !o.treePos) this.nextOrder(u);
      } else if (r === 'fail') this.nextOrder(u);
      return;
    }
    if (o.res === 'gold') {
      let m = this.ents.get(o.mine);
      if (!m || m.dead || m.gold <= 0) {
        m = this.findMine(u.x, u.y);
        if (!m) { this.nextOrder(u); return; }
        o.mine = m.id;
      }
      u.lastRes = { mine: m.id };
      const pnt = this.nearestOnRect(u.x, u.y, m.tx, m.ty, m.size);
      if (o.phase === 'go') {
        const r = this.navTo(u, `r:${m.tx},${m.ty},${m.size}`, () => this.rectGoal(m.tx, m.ty, m.size), pnt.x, pnt.y, REACH);
        if (r === 'arrived') { o.phase = 'work'; u.workT = 0; }
        else if (r === 'fail') this.nextOrder(u);
        return;
      }
      u.anim = ANIM_INSIDE;
      u.face = m.x >= u.x ? 1 : -1;
      u.workT += TICK;
      if (u.workT >= GATHER_GOLD_T) {
        const amt = Math.min(CARRY.gold, m.gold);
        m.gold -= amt;
        u.carry = { type: 'gold', amt };
        o.phase = 'ret';
        u.navKey = null;
        if (m.gold <= 0) { m.dead = true; this.markRect(m.tx, m.ty, m.size, G_FREE); this.emit({ e: 'mineout', id: m.id }); }
      }
      return;
    }
    // wood
    let ti = o.tree;
    if (ti === undefined || this.treeWood[ti] <= 0) {
      const last = o.treePos || { x: u.x, y: u.y };
      ti = this.findTree(last.x, last.y);
      if (ti < 0) { if (u.carry.amt > 0) { o.phase = 'ret'; return; } this.nextOrder(u); return; }
      o.tree = ti;
      o.phase = 'go';
    }
    const [tx, ty] = this.map.trees[ti];
    o.treePos = { x: tx + 0.5, y: ty + 0.5 };
    u.lastRes = { tree: ti };
    if (o.phase === 'go') {
      const pnt = this.nearestOnRect(u.x, u.y, tx, ty, 1);
      const r = this.navTo(u, `t:${ti}`, () => this.rectGoal(tx, ty, 1), pnt.x, pnt.y, REACH);
      if (r === 'arrived') { o.phase = 'work'; u.workT = 0; o.failN = 0; }
      else if (r === 'fail') { o.tree = undefined; o.failN = (o.failN || 0) + 1; if (o.failN > 3) this.nextOrder(u); }
      return;
    }
    u.anim = 3;
    u.face = tx + 0.5 >= u.x ? 1 : -1;
    u.workT += TICK;
    if (u.workT >= CHOP_T) {
      u.workT = 0;
      if (u.carry.type !== 'wood') u.carry = { type: 'wood', amt: 0 };
      u.carry.amt++;
      this.treeWood[ti]--;
      if (this.treeWood[ti] <= 0) this.removeTree(ti);
      if (u.carry.amt >= CARRY.wood) { o.phase = 'ret'; u.navKey = null; }
      else if (this.treeWood[ti] <= 0) { o.tree = undefined; }
    }
  }

  removeTree(i) {
    const [x, y] = this.map.trees[i];
    this.treeWood[i] = 0;
    this.grid[y * this.size + x] = G_FREE;
    this.treeAt[y * this.size + x] = -1;
    this.treeLog.push(i);
  }

  // ---------- building ----------
  orderConstruct(u, o) {
    const b = this.ents.get(o.target);
    if (!b || b.dead || b.done) { this.nextOrder(u); return; }
    const pnt = this.nearestOnRect(u.x, u.y, b.tx, b.ty, b.size);
    const r = this.navTo(u, `r:${b.tx},${b.ty},${b.size}`, () => this.rectGoal(b.tx, b.ty, b.size), pnt.x, pnt.y, REACH + 0.3);
    if (r === 'fail') { this.nextOrder(u); return; }
    if (r !== 'arrived') return;
    b.builders++;
    u.anim = ANIM_BUILD;
    u.face = b.x >= u.x ? 1 : -1;
  }

  // Like construction, but on a finished, damaged building. The building pays for itself in
  // updateBuilding; the worker only walks there and swings the hammer.
  orderRepair(u, o) {
    const b = this.ents.get(o.target);
    if (!b || b.dead || !b.done || b.hp >= b.maxHp || b.owner !== u.owner) { this.nextOrder(u); return; }
    const pnt = this.nearestOnRect(u.x, u.y, b.tx, b.ty, b.size);
    const r = this.navTo(u, `r:${b.tx},${b.ty},${b.size}`, () => this.rectGoal(b.tx, b.ty, b.size), pnt.x, pnt.y, REACH + 0.3);
    if (r === 'fail') { this.nextOrder(u); return; }
    if (r !== 'arrived') return;
    if (b.repairStall) { this.nextOrder(u); return; }
    b.builders++;
    u.anim = ANIM_BUILD;
    u.face = b.x >= u.x ? 1 : -1;
  }

  repairTick(b, p) {
    const n = b.builders;
    b.builders = 0;
    b.repairStall = false;
    if (!n || b.hp >= b.maxHp) return;
    const rate = Math.min(2.5, 1 + 0.5 * (n - 1));
    const dhp = Math.min(b.maxHp - b.hp, (b.maxHp * TICK / b.def.time) * rate);
    const k = (REPAIR_COST * dhp) / b.maxHp;
    const g = (b.def.cost.gold || 0) * k, w = (b.def.cost.wood || 0) * k;
    if (p.gold < g || p.wood < w) {
      // Out of money: the repairers give up and the owner hears why once.
      b.repairStall = true;
      this.err(p, p.gold < g ? 'gold' : 'wood');
      return;
    }
    p.gold -= g;
    p.wood -= w;
    b.hp = Math.min(b.maxHp, b.hp + dhp);
    if (b.hp >= b.maxHp) this.emit({ e: 'repaired', pid: b.owner, type: b.type, x: r2(b.x), y: r2(b.y) });
  }

  updateBuilding(b) {
    const p = this.players.get(b.owner);
    if (b.done) this.repairTick(b, p);
    if (!b.done) {
      if (b.builders > 0) {
        const rate = Math.min(2.5, 1 + 0.5 * (b.builders - 1));
        const dp = (TICK / b.def.time) * rate;
        b.progress = Math.min(1, b.progress + dp);
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.9 * dp);
        if (b.progress >= 1) {
          b.done = true;
          if (p) p.stats.built++;
          this.emit({ e: 'built', pid: b.owner, type: b.type, x: r2(b.x), y: r2(b.y) });
        }
      }
      b.builders = 0;
      return;
    }
    if (b.def.dmg) this.towerAttack(b);
    if (!b.queue.length) return;
    const it = b.queue[0];
    it.t += TICK;
    if (it.t < it.time) return;
    if (it.u) {
      // Hold the finished unit while supply is short (a farm was lost).
      const def = UNITS[p.fac][it.u];
      if (p.supply + def.supply > p.supplyMax) { it.t = it.time; return; }
      b.queue.shift();
      const rp = b.rally;
      const ax = rp ? rp.x : b.x, ay = rp ? rp.y : b.ty + b.size + 1;
      const edge = this.nearestOnRect(ax, ay, b.tx - 0.6, b.ty - 0.6, b.size + 1.2);
      const u = this.spawnUnit(p, it.u, edge.x, edge.y);
      p.stats.trained++;
      this.emit({ e: 'trained', pid: p.pid, role: it.u, x: r2(u.x), y: r2(u.y) });
      if (rp) {
        if (u.def.worker && rp.mine !== undefined) u.order = { type: 'gather', res: 'gold', mine: rp.mine, phase: 'go' };
        else if (u.def.worker && rp.tree !== undefined) u.order = { type: 'gather', res: 'wood', tree: rp.tree, phase: 'go' };
        else u.order = { type: 'move', x: rp.x, y: rp.y, gx: rp.x, gy: rp.y, crowd: 2 };
      }
    } else if (it.r) {
      b.queue.shift();
      p.up[it.r] = Math.min(UPGRADES[it.r].levels, p.up[it.r] + 1);
      this.emit({ e: 'researched', pid: p.pid, r: it.r, lvl: p.up[it.r] });
    }
  }

  towerAttack(b) {
    if (b.cd > 0) { b.cd -= TICK; return; }
    let t = b.target ? this.ents.get(b.target) : null;
    if (!t || t.dead || t.inside || this.distTo(b.x, b.y, t) > b.def.range + b.size / 2) {
      t = null;
      const team = this.players.get(b.owner)?.team;
      let bd = Infinity;
      this.near(b.x, b.y, b.def.range + b.size / 2, (e) => {
        if (e.kind !== 'u' || e.dead || !this.enemies(b.owner, e.owner) || !this.entVisibleTo(team, e)) return;
        const d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d <= b.def.range + b.size / 2 && d < bd) { bd = d; t = e; }
      });
      b.target = t ? t.id : 0;
    }
    if (!t) return;
    b.cd = b.def.cd;
    const sx = b.x, sy = b.y - 0.5;
    const dur = Math.max(0.1, Math.hypot(t.x - sx, t.y - sy) / PROJ_SPEED.arrow);
    this.projs.push({ k: 'arrow', x0: sx, y0: sy, tx: t.x, ty: t.y, target: t.id, t: 0, dur, dmg: b.def.dmg, splash: 0, bldMult: 1, owner: b.owner, src: 0 });
    this.emit({ e: 'shot', k: 'arrow', x0: r2(sx), y0: r2(sy), x1: r2(t.x), y1: r2(t.y), d: r2(dur), tower: 1 });
  }

  // ---------- snapshots ----------
  lobbyState(pid) {
    const err = pid !== undefined ? this.players.get(pid)?.lobbyErr : null;
    if (err) this.players.get(pid).lobbyErr = null;
    return {
      ...(err ? { err } : {}),
      t: 'L', host: this.hostPid, max: this.maxPlayers, opts: this.opts, ready: this.allReady(), chat: this.chat, starting: this.starting > 0,
      pl: [...this.players.values()].sort((a, b) => a.slot - b.slot).map((p) => ({ pid: p.pid, slot: p.slot, name: p.name, fac: p.fac, team: p.team, ai: p.ai, ready: p.ready })),
    };
  }

  snapshot(pid) {
    if (this.phase === 'lobby') return this.lobbyState(pid);
    const me = this.players.get(pid);
    if (!me) return { t: 's', time: this.time };
    // Defeated players and finished games see everything.
    const full = !me.alive || this.phase === 'over';
    const snap = { t: 's', time: r2(this.time), phase: this.phase };
    if (!me.sentInit) {
      me.sentInit = true;
      snap.init = { seed: this.seed, n: this.nPlayers, map: this.opts.map, size: this.size, start: me.start, slot: me.slot, fac: me.fac };
    }
    snap.me = { g: Math.floor(me.gold), w: Math.floor(me.wood), s: me.supply, sm: me.supplyMax, up: me.up, alive: me.alive, k: me.stats.unitKills };
    snap.pl = [...this.players.values()].map((p) => [p.pid, p.slot, p.name, p.fac, p.team, p.alive ? 1 : 0, p.ai ? 1 : 0]);
    const u = [], b = [];
    for (const e of this.ents.values()) {
      if (e.kind === 'm' || e.dead) continue;
      const ally = this.allied(pid, e.owner);
      if (!full && !ally && !this.entVisibleTo(me.team, e)) continue;
      if (e.kind === 'u') {
        const row = [e.id, e.slot, e.role, r2(e.x), r2(e.y), Math.ceil(e.hp), e.anim, e.face, e.carry.amt ? (e.carry.type === 'gold' ? 1 : 2) : 0];
        if (e.owner === pid) row.push(e.order ? e.order.type : '');
        u.push(row);
      } else {
        const row = [e.id, e.slot, e.type, e.tx, e.ty, Math.ceil(e.hp), e.done ? 1 : r2(e.progress)];
        if (e.owner === pid) {
          row.push(e.queue.map((it) => [it.u || it.r, r2(it.t / it.time)]));
          row.push(e.rally ? [r2(e.rally.x), r2(e.rally.y)] : 0);
        }
        b.push(row);
      }
    }
    snap.u = u;
    snap.b = b;
    // Gold left in a mine only for mines in sight; elsewhere the last amount seen (a full mine when
    // never seen). A mine that ran dry out of sight stays listed, since the client reads a missing
    // mine as empty.
    snap.m = [];
    for (const m of this.mineList) {
      if (full) { if (!m.dead) snap.m.push([m.id, m.tx, m.ty, m.gold]); continue; }
      if (this.rectVisibleTo(me.team, m)) {
        if (m.dead) { me.mineMem.delete(m.id); continue; }
        me.mineMem.set(m.id, m.gold);
      }
      snap.m.push([m.id, m.tx, m.ty, me.mineMem.get(m.id) ?? MINE_GOLD]);
    }
    // Camps: what the player sees now; the client keeps the last known state otherwise.
    snap.c = [];
    for (const c of this.camps) {
      if (!full && !this.allied(pid, c.owner) && !this.visibleTo(me.team, c.x, c.y)) continue;
      snap.c.push([c.id, c.slot, c.cap ? c.cap.slot : -1, r2(c.prog / CAMP.time), c.guards.length]);
    }
    snap.me.b = me.bonus;
    // Ruins are sent once, when first in sight; the client keeps them until a building covers them.
    const ru = [];
    for (const r of this.ruins) {
      if (me.ruinsSent.has(r.id)) continue;
      if (!full && !this.allied(pid, r.owner) && !this.visibleTo(me.team, r.x, r.y)) continue;
      me.ruinsSent.add(r.id);
      ru.push([r.id, r.tx, r.ty, r.size, r.type, r.fac, r.slot]);
    }
    if (ru.length) snap.ru = ru;
    // Taken chests and felled trees are told once the spot is in sight (or to everyone at the end).
    if (me.lootCursor < this.lootLog.length || me.lootPend.length) {
      const todo = me.lootPend.concat(this.lootLog.slice(me.lootCursor));
      me.lootCursor = this.lootLog.length;
      me.lootPend = [];
      const out = [];
      for (const id of todo) {
        const t = this.treasures[id];
        if (full || this.visibleTo(me.team, t.x, t.y)) out.push(id); else me.lootPend.push(id);
      }
      if (out.length) snap.tr = out;
    }
    if (me.treeCursor < this.treeLog.length || me.treePend.length) {
      const todo = me.treePend.concat(this.treeLog.slice(me.treeCursor));
      me.treeCursor = this.treeLog.length;
      me.treePend = [];
      const out = [];
      for (const i of todo) {
        const [x, y] = this.map.trees[i];
        if (full || this.visibleTo(me.team, x + 0.5, y + 0.5)) out.push(i); else me.treePend.push(i);
      }
      if (out.length) snap.tg = out;
    }
    if (this.result) {
      snap.result = this.result;
      // Final tally for everyone; the game is over, so nothing is hidden by fog any more.
      snap.st = [...this.players.values()].map((p) => [p.pid, ...STAT_KEYS.map((k) => Math.floor(p.stats[k]))]);
    }
    return snap;
  }

  // Events relevant to one player: own private events plus what their team can see.
  eventsFor(pid, events) {
    const me = this.players.get(pid);
    if (!me) return [];
    const full = !me.alive || this.phase !== 'play';
    return events.filter((ev) => {
      if (ev.pid !== undefined) return ev.pid === pid;
      if (ev.team !== undefined) return ev.team === me.team;
      if (full || ev.x === undefined) return true;
      return this.visibleTo(me.team, ev.x, ev.y) || (ev.x1 !== undefined && this.visibleTo(me.team, ev.x1, ev.y1));
    });
  }
}

export const _internals = { G_FREE, G_TREE, G_BLD, G_MINE, ROLES };
