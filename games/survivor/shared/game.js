// Authoritative simulation of one night. DOM- and Node-free; runs in the browser (single player,
// multiplayer host) and in Node (tests, bot simulation). Fixed step, seeded random
// numbers: the same seed and inputs give the same night.
import {
  RUN_SECONDS, FINALE_LIMIT, CD_FLOOR, MAX_PLAYERS, MAX_SLOTS, MAX_LEVEL, levelEffect, PLAYER_BASE, HEROES, isHero, WEAPONS, WEAPON_LIST, EVOLVE, EVOLVED, PASSIVES, PASSIVE_LIST,
  ENEMIES, BOSS_LIST, WAVES, ENEMY_CAP, EVENTS, BARRAGE, FINALE, GROUP, enemyScale, xpNeed, scoreParts, SCORE_BOSSES,
  REVIVE_TIME, REVIVE_RANGE, REVIVE_HP, REVIVE_INVULN, BUDDY_RANGE, BUDDY_DMG, SLOW, OFFER_INVULN, RESPEC_LEVELS, MOVE_MAX,
} from './data.js';
import { DAILY_MODS, NO_MOD } from './daily.js';

export const DT = 1 / 30;
const SPAWN_MIN = 16.5, SPAWN_MAX = 19; // ring around a hero, just outside the view
const DESPAWN = 30; // enemies this far from every hero come back on the ring
const GEM_CAP = 350;
const HEAL_CHANCE = 0.012;
const HEAL_FRACTION = 0.3;
const LEVEL_HEAL = 0.1;
const LATE_INVULN = 3; // seconds a late joiner is safe after arriving
// A hero who was standing when the guest left (a reload) still holds the night this long, so
// the last one standing does not lose it for everyone by reloading.
export const AWAY_HOLD = 25;
export const MAX_GONE = 16; // heroes who left stay in the summary, but only this many
const REJOIN_INVULN = 2; // seconds after a reload: enough to see the screen again, too short to farm
const PICKUP_REACH = 1.3;
const CONTACT_CD = 0.8;
// Hit sound per weapon kind: a blade swing, a shot, a heavy blow or a magic fizz.
const HIT_SOUND = { cone: 'cut', shot: 'shot', smash: 'thud', orbit: 'thud', meteor: 'thud', aura: 'fizz', pulse: 'fizz', lob: 'fizz' };

// mulberry32: small, fast, good enough for gameplay.
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (n) => Math.floor(next() * n),
    // Key of a { key: weight } table.
    weighted(table) {
      let sum = 0;
      for (const w of Object.values(table)) sum += w;
      let r = next() * sum;
      for (const [k, w] of Object.entries(table)) { r -= w; if (r < 0) return k; }
      return Object.keys(table).at(-1);
    },
  };
}

// Uniform grid for neighbour queries; rebuilt every tick.
class Grid {
  constructor(cell = 2) { this.cell = cell; this.map = new Map(); }
  clear() { this.map.clear(); }
  key(cx, cy) { return cx * 73856093 ^ cy * 19349663; }
  insert(e) {
    const k = this.key(Math.floor(e.x / this.cell), Math.floor(e.y / this.cell));
    const b = this.map.get(k);
    if (b) b.push(e); else this.map.set(k, [e]);
  }
  // Calls fn(e) for every entry whose cell touches the circle (callers check the distance).
  query(x, y, r, fn) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const b = this.map.get(this.key(cx, cy));
        if (b) for (const e of b) fn(e);
      }
    }
  }
}

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export class Game {
  constructor({ seed = 1, mod = null } = {}) {
    this.seed = seed;
    this.modKey = DAILY_MODS[mod] ? mod : null; // daily handicap
    this.mod = { ...NO_MOD, ...DAILY_MODS[mod] };
    this.rand = makeRng(seed);
    this.t = 0;
    this.tick = 0;
    this.players = [];
    this.goneSeq = 0; // order in which heroes left
    this.enemies = [];
    this.shots = []; // hero projectiles
    this.lobs = []; // thrown vials in flight
    this.hostile = []; // enemy projectiles
    this.zones = []; // delayed area hits (meteors, boss slams)
    this.gems = [];
    this.pickups = []; // heal and chest
    this.events = []; // drained by the client each frame: effects, numbers, banners
    this.grid = new Grid(2);
    this.nextId = 1;
    this.kills = 0;
    this.bosses = 0;
    this.bossT = SCORE_BOSSES.map(() => 0); // fight seconds per boss, for the tempo bonus
    this.spawnAcc = 0;
    this.eventIdx = 0;
    this.bossIdx = 0;
    this.barrage = null; // { until, acc, every? } while catapult stones rain down
    this.finale = false; // the Black Knight is on the field
    this.result = null; // 'win' | 'loss'
    this.endReason = null; // 'time' when the finale ran out of time
  }

  // ---- players ----

  addPlayer({ id, name = '', hero = 'karl' }) {
    // Players who left stay in the list for the summary, but their slot is free again.
    const active = this.players.filter((q) => !q.gone);
    if (active.length >= MAX_PLAYERS) throw new Error('room full');
    if (!isHero(hero)) throw new Error(`unknown hero ${hero}`);
    const used = new Set(active.map((q) => q.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const a = (slot / MAX_PLAYERS) * Math.PI * 2;
    const p = {
      id, name, hero, slot,
      x: slot ? Math.cos(a) * 1.5 : 0, y: slot ? Math.sin(a) * 1.5 : 0,
      mx: 0, my: 0, fx: 1, fy: 0, moving: false,
      alive: true, hp: 1, maxHp: 1, level: 1, xp: 0, xpNext: xpNeed(1),
      weapons: [], passives: {}, gift: 0, offer: null, offerT: 0, pending: 0, respec: false, respecOffer: false, redo: 0, hpBank: null,
      picks: [], mark: 0, from: 0, // upgrades in order; a respec only takes back those since `from`
      invulnT: 0, hitT: 0, kills: 0, dmgDone: 0, dmgTaken: 0, s: null,
      ghost: false, gone: false, holdLeft: AWAY_HOLD, goneAt: 0, reviveT: 0, buddy: false, claim: null, grave: null, seq: 0,
    };
    // a half-made hero must never stay in the night: the next step would throw for everyone
    this.giveWeapon(p, HEROES[hero].weapon);
    this.recalc(p);
    p.hp = p.maxHp;
    this.players.push(p);
    if (this.t > 0) this.lateJoin(p, active.filter((q) => q.alive));
    return p;
  }

  // Joining a running night (26.10.2026): the hero starts next to a living hero at the
  // average level of the living heroes; the missing levels wait as card picks.
  lateJoin(p, peers) {
    if (!peers.length) return;
    const near = peers[0];
    const a = (p.slot / MAX_PLAYERS) * Math.PI * 2;
    p.x = near.x + Math.cos(a) * 1.5;
    p.y = near.y + Math.sin(a) * 1.5;
    p.invulnT = LATE_INVULN;
    const level = Math.floor(peers.reduce((n, q) => n + q.level, 0) / peers.length);
    if (level <= 1) return;
    p.level = level;
    p.xpNext = xpNeed(level);
    p.pending = level - 1;
  }

  player(id) { return this.players.find((p) => p.id === id) || null; }

  // Movement wish in world space; longer than 1 is cut to 1. Guests also send where they see
  // themselves (x, y): the host walks the hero there at a capped speed, so a guest's own hero
  // reacts without waiting for the network and still cannot outrun the others.
  // `sq` is the guest's last known position epoch: claims from before a revive (which moves the
  // hero to the grave) are stale and ignored.
  setInput(id, { mx = 0, my = 0, x, y, sq } = {}) {
    const p = this.player(id);
    if (!p) return;
    const l = Math.hypot(mx, my), k = l > MOVE_MAX ? MOVE_MAX / l : 1;
    p.mx = mx * k;
    p.my = my * k;
    const fresh = sq === undefined || sq === p.seq;
    p.claim = fresh && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  // A guest left: the hero stays in the summary but is out of the night. Returns the ids of
  // heroes dropped from the list to keep it bounded (see MAX_GONE), so the host can forget their seats.
  removePlayer(id) {
    const p = this.player(id);
    if (!p || p.gone) return [];
    // kept for a return after a reload (rejoin): who had fallen stays fallen. The hold time is
    // spent while away and never refills, so repeated leaving cannot keep a lost night open.
    p.away = { alive: p.alive, ghost: p.ghost, grave: p.grave, t: this.t, left: p.holdLeft };
    p.gone = true;
    p.goneAt = ++this.goneSeq;
    p.alive = false;
    p.ghost = false;
    p.grave = null;
    p.offer = null;
    p.mx = 0; p.my = 0; p.claim = null;
    return this.trimGone(p);
  }

  // Keeps at most MAX_GONE departed heroes. Order of leaving: no kills before kills (a real
  // guest must not be pushed out by a flood of strangers), then those past their hold time before
  // those still in it, then the oldest.
  trimGone(keep) {
    const dropped = [];
    for (;;) {
      const gone = this.players.filter((q) => q.gone && q !== keep);
      if (gone.length + 1 <= MAX_GONE) return dropped;
      const rank = (q) => (q.kills ? 2 : 0) + (this.holding(q) ? 1 : 0);
      const out = gone.reduce((m, q) => (rank(q) < rank(m) || (rank(q) === rank(m) && q.goneAt < m.goneAt) ? q : m));
      this.players.splice(this.players.indexOf(out), 1);
      dropped.push(out.id);
    }
  }

  // The guest who left comes back to the same hero (SV-08): level, cards and kills stay, a
  // fallen hero is still a ghost at the old grave. Null when there is no such hero to return to.
  rejoin(id) {
    const p = this.player(id);
    if (!p || !p.gone) return null;
    const active = this.players.filter((q) => !q.gone);
    if (active.length >= MAX_PLAYERS) throw new Error('room full');
    const used = new Set(active.map((q) => q.slot));
    if (used.has(p.slot)) { let slot = 0; while (used.has(slot)) slot++; p.slot = slot; }
    const was = p.away || { alive: false, ghost: false, grave: null, t: this.t, left: p.holdLeft };
    p.holdLeft = Math.max(0, was.left - (this.t - was.t));
    p.away = null;
    p.gone = false;
    p.alive = was.alive;
    p.ghost = was.ghost;
    p.grave = was.grave;
    p.reviveT = 0;
    p.mx = 0; p.my = 0; p.claim = null;
    p.seq++; // position claims from the old tab are stale
    if (p.alive) p.invulnT = Math.max(p.invulnT, REJOIN_INVULN);
    return p;
  }

  // Picks card `i` of the open level-up offer. `want` ({ kind, key }) names the card the guest
  // saw: the offer may have been drawn anew since (chest), so the place in the list can be stale.
  choose(id, i, want = null) {
    const p = this.player(id);
    if (!p || !p.offer) return false;
    if (want) i = p.offer.findIndex((c) => c.kind === want.kind && c.key === want.key);
    if (!p.offer[i]) return false;
    if (p.offer[i].kind === 'respec') {
      // the level's own pick is kept: it is made again with the refunded ones
      this.respec(p);
      p.offer = null;
      return true;
    }
    if (!this.apply(p, p.offer[i])) {
      // the card no longer fits (a chest filled the slot meanwhile): a fresh offer, nothing is spent
      this.rerollOffer(p);
      return false;
    }
    p.offer = null;
    p.pending--;
    if (p.redo > 0 && --p.redo === 0) p.hpBank = null;
    p.invulnT = Math.min(p.invulnT, 0.5);
    return true;
  }

  // Takes back the upgrades since the previous milestone (on level 10: all of them; on 20: those
  // after 10, and so on;, 24.10.2026) and refunds them as picks.
  respec(p) {
    const keep = p.picks.slice(0, p.from), n = p.picks.length - keep.length;
    p.hpBank = p.hp; // the refunded picks may restore health only up to this, never heal beyond it
    p.weapons = [];
    this.giveWeapon(p, HEROES[p.hero].weapon);
    p.passives = {};
    p.gift = 0;
    p.picks = [];
    for (const c of keep) this.apply(p, c);
    p.respec = false;
    this.recalc(p);
    p.hp = Math.min(p.hp, p.maxHp);
    p.pending += n;
    p.redo = p.pending;
  }

  // Effective stats from hero, base, gift and passives.
  recalc(p) {
    const h = HEROES[p.hero];
    const { gift, weapon, ...own } = h;
    const b = { ...PLAYER_BASE, ...own };
    const m = { hpMult: 0, speedMult: 0, dmg: 0, cdCut: 0, area: 0, pickupMult: 0, armor: 0, regen: 0 };
    for (const [k, lv] of Object.entries(p.passives)) m[PASSIVES[k].stat] += PASSIVES[k].per * levelEffect(lv);
    for (const k of Object.keys(m)) if (gift[k]) m[k] += gift[k] * levelEffect(p.gift);
    const oldMax = p.maxHp;
    p.s = {
      maxHp: Math.round(b.hp * (1 + m.hpMult) * this.mod.hp),
      speed: b.speed * (1 + m.speedMult),
      dmg: b.dmg * (1 + m.dmg),
      cd: Math.max(CD_FLOOR, b.cd * (1 - m.cdCut)),
      area: b.area * (1 + m.area),
      pickup: b.pickup * (1 + m.pickupMult),
      armor: b.armor + m.armor,
      regen: (b.regen + m.regen) * this.mod.heal,
      radius: b.radius,
    };
    p.maxHp = p.s.maxHp;
    if (p.maxHp > oldMax && oldMax > 1) {
      const grow = p.maxHp - oldMax;
      // while refunded picks are made again, max health coming back must not heal (Wurstbrot loophole)
      p.hp += p.redo > 0 && p.hpBank !== null ? Math.max(0, Math.min(grow, p.hpBank - p.hp)) : grow;
    }
  }

  giveWeapon(p, key) {
    p.weapons.push({ key, lv: 1, cd: 0.5, ang: 0, tickT: 0, hits: new Map() });
  }

  // Cards a hero may pick from: upgrades of what they carry, new weapons and relics.
  options(p) {
    const out = [];
    if (p.gift < MAX_LEVEL) out.push({ kind: 'gift', key: p.hero, lv: p.gift + 1, w: 3 });
    for (const w of p.weapons) if (w.lv < MAX_LEVEL) out.push({ kind: 'weapon', key: w.key, lv: w.lv + 1, w: 3 });
    if (p.weapons.length < MAX_SLOTS) {
      for (const k of WEAPON_LIST) if (!p.weapons.some((w) => w.key === k)) out.push({ kind: 'weapon', key: k, lv: 1, w: 2 });
    }
    for (const w of p.weapons) {
      const e = EVOLVE[w.key];
      if (e && !w.evo && w.lv >= MAX_LEVEL && p.passives[e.passive]) out.push({ kind: 'evolve', key: w.key, lv: MAX_LEVEL, w: 1 });
    }
    for (const [k, lv] of Object.entries(p.passives)) if (lv < MAX_LEVEL && this.useful(p, k)) out.push({ kind: 'passive', key: k, lv: lv + 1, w: 2 });
    if (Object.keys(p.passives).length < MAX_SLOTS) {
      for (const k of PASSIVE_LIST) if (!p.passives[k] && this.useful(p, k)) out.push({ kind: 'passive', key: k, lv: 1, w: 2 });
    }
    return out;
  }

  // False for a relic card that would change nothing: the cooldown cut sits at its floor
  // (Squeaky Duck, also reached through a hero gift). A relic that a carried weapon still needs
  // for its evolution stays on offer, since holding it is the point.
  useful(p, key) {
    if (PASSIVES[key].stat !== 'cdCut' || p.s.cd > CD_FLOOR) return true;
    return p.weapons.some((w) => !w.evo && EVOLVE[w.key]?.passive === key && !p.passives[key]);
  }

  // Whether the card can still be taken: free slot, level below the top, evolution ready.
  fits(p, card) {
    switch (card.kind) {
      case 'gift': return p.gift < MAX_LEVEL;
      case 'weapon': {
        const w = p.weapons.find((x) => x.key === card.key);
        return w ? w.lv < MAX_LEVEL : p.weapons.length < MAX_SLOTS;
      }
      case 'passive': {
        const lv = p.passives[card.key] || 0;
        return lv ? lv < MAX_LEVEL : Object.keys(p.passives).length < MAX_SLOTS;
      }
      case 'evolve': {
        const w = p.weapons.find((x) => x.key === card.key), e = EVOLVE[card.key];
        return !!(w && e && !w.evo && w.lv >= MAX_LEVEL && p.passives[e.passive]);
      }
      default: return true;
    }
  }

  makeOffer(p, n = 3) {
    const pool = this.options(p);
    // a ready evolution always shows up, so nobody misses it by bad luck
    const out = pool.filter((o) => o.kind === 'evolve').slice(0, n).map(({ w, ...card }) => card);
    for (const c of out) pool.splice(pool.findIndex((o) => o.kind === 'evolve' && o.key === c.key), 1);
    while (out.length < n && pool.length) {
      const table = Object.fromEntries(pool.map((o, i) => [i, o.w]));
      const i = Number(this.rand.weighted(table));
      const { w, ...card } = pool.splice(i, 1)[0];
      out.push(card);
    }
    if (!out.length) out.push({ kind: 'heal', key: 'brotzeit', lv: 1 });
    return out;
  }

  // Draws the open offer anew from what the hero can still take (after a chest or a card that no
  // longer fits). The take-back card stays if it was there; the shield time is not touched.
  rerollOffer(p) {
    const respec = p.offer?.find((c) => c.kind === 'respec');
    p.offer = this.makeOffer(p);
    if (respec) p.offer.push(respec);
  }

  // Takes the card; false (nothing changed) when it does not fit any more.
  apply(p, card) {
    if (!this.fits(p, card)) return false;
    if (card.kind !== 'heal') p.picks.push({ kind: card.kind, key: card.key });
    if (card.kind === 'weapon') {
      const w = p.weapons.find((x) => x.key === card.key);
      if (w) w.lv = Math.min(MAX_LEVEL, w.lv + 1); else this.giveWeapon(p, card.key);
    } else if (card.kind === 'evolve') {
      const w = p.weapons.find((x) => x.key === card.key);
      if (w) { w.evo = true; this.events.push({ t: 'evolve', id: p.id, key: w.key }); }
    } else if (card.kind === 'passive') {
      p.passives[card.key] = Math.min(MAX_LEVEL, (p.passives[card.key] || 0) + 1);
      this.recalc(p);
    } else if (card.kind === 'gift') {
      p.gift = Math.min(MAX_LEVEL, p.gift + 1);
      this.recalc(p);
    } else {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * HEAL_FRACTION);
    }
    return true;
  }

  // ---- main step ----

  step() {
    if (this.result) return;
    const dt = DT;
    this.t += dt;
    this.tick++;
    this.spawn(dt);
    this.movePlayers(dt);
    this.moveEnemies(dt);
    this.rebuildGrid();
    this.fireWeapons(dt);
    this.moveShots(dt);
    this.moveHostile(dt);
    this.updateZones(dt);
    this.collect(dt);
    this.levelUps(dt);
    this.cleanup();
    if (!this.players.some((p) => p.alive || this.holding(p)) && this.players.length) this.end('loss');
  }

  // Gone, but standing when they left and maybe back in a moment (see AWAY_HOLD).
  holding(p) { return p.gone && !!p.away?.alive && this.t - p.away.t < p.away.left; }

  end(result, reason = null) {
    if (this.result) return;
    this.result = result;
    this.endReason = reason;
    this.events.push({ t: 'end', result });
  }

  // Totals of the night, also what the high score list will get.
  summary() {
    const seconds = Math.floor(this.t);
    const win = this.result === 'win';
    const parts = scoreParts({ kills: this.kills, seconds, bosses: this.bosses, win, bossT: this.bossT });
    return {
      seconds, kills: this.kills, bosses: this.bosses, win, timeUp: this.endReason === 'time', bossT: [...this.bossT],
      score: parts.total, parts,
      players: this.players.map((p) => ({
        id: p.id, slot: p.slot, name: p.name, hero: p.hero, level: p.level, kills: p.kills, dmg: Math.round(p.dmgDone),
        taken: Math.round(p.dmgTaken), evo: p.weapons.filter((w) => w.evo).length, alive: p.alive, gone: p.gone,
      })),
    };
  }

  alivePlayers() { return this.players.filter((p) => p.alive); }

  nearestPlayer(x, y) {
    let best = null, bd = Infinity;
    for (const p of this.players) {
      if (!p.alive) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---- spawning ----

  wave() {
    const min = this.t / 60;
    let w = WAVES[0];
    for (const x of WAVES) if (x.from <= min) w = x;
    return w;
  }

  // Group size scaling (24.10.2026: from 4 players on it got far too easy).
  group() { return Math.max(1, this.alivePlayers().length) - 1; }
  crowd() { return 1 + GROUP.crowd * this.group(); }
  toughness() {
    // past the enemy cap a big group would face fewer enemies than intended: make them tougher instead
    const over = Math.max(1, (this.wave().cap * this.crowd()) / ENEMY_CAP);
    return (1 + GROUP.hp * this.group()) * over ** GROUP.over;
  }

  spawn(dt) {
    const heroes = this.alivePlayers();
    if (!heroes.length) return;
    // bosses on their minute
    while (this.bossIdx < BOSS_LIST.length && this.t >= ENEMIES[BOSS_LIST[this.bossIdx]].at) {
      const type = BOSS_LIST[this.bossIdx++];
      const p = heroes[this.rand.int(heroes.length)];
      const a = this.rand.next() * Math.PI * 2;
      const e = this.addEnemy(type, p.x + Math.cos(a) * 12, p.y + Math.sin(a) * 12);
      this.events.push({ t: 'boss', type, id: e.id });
      e.bornT = this.t;
      if (ENEMIES[type].final) this.startFinale(e);
    }
    // timed events (none during the duel)
    if (this.finale) this.eventIdx = EVENTS.length;
    while (this.eventIdx < EVENTS.length && this.t >= EVENTS[this.eventIdx].at) {
      const ev = EVENTS[this.eventIdx++];
      const p = heroes[this.rand.int(heroes.length)];
      const n = Math.round((ev.count || 0) * this.crowd() * this.mod.crowd);
      if (ev.kind === 'barrage') {
        this.barrage = { until: this.t + ev.dur, acc: 0 };
      } else if (ev.kind === 'stampede') {
        // a broad line running straight across the hero, from out of sight
        const a = this.rand.next() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const sp = ENEMIES[ev.type].speed;
        for (let i = 0; i < n; i++) {
          const side = (i / Math.max(1, n - 1) - 0.5) * 14 + this.rand.range(-0.6, 0.6), back = 17 + this.rand.range(0, 4);
          const e = this.addEnemy(ev.type, p.x - ca * back - sa * side, p.y - sa * back + ca * side);
          e.cx = ca * sp; e.cy = sa * sp;
        }
      } else if (ev.kind === 'flock') {
        const a = this.rand.next() * Math.PI * 2;
        const cx = p.x + Math.cos(a) * 9, cy = p.y + Math.sin(a) * 9;
        for (let i = 0; i < n; i++) this.addEnemy(ev.type, cx + this.rand.range(-2.5, 2.5), cy + this.rand.range(-2.5, 2.5));
      } else if (ev.kind === 'ring') {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          this.addEnemy(ev.type, p.x + Math.cos(a) * 13, p.y + Math.sin(a) * 13);
        }
      } else {
        const a = this.rand.next() * Math.PI * 2;
        const cx = p.x + Math.cos(a) * 18, cy = p.y + Math.sin(a) * 18;
        for (let i = 0; i < n; i++) this.addEnemy(ev.type, cx + this.rand.range(-3, 3), cy + this.rand.range(-3, 3));
      }
      this.events.push({ t: 'event', kind: ev.kind, type: ev.type });
    }
    if (this.barrage) {
      if (this.t > this.barrage.until) this.barrage = null;
      else {
        this.barrage.acc += dt * heroes.length;
        const sc = enemyScale(this.t).dmg, every = this.barrage.every || BARRAGE.every;
        while (this.barrage.acc >= every) {
          this.barrage.acc -= every;
          const q = heroes[this.rand.int(heroes.length)];
          const a = this.rand.next() * Math.PI * 2, r = this.rand.range(0, BARRAGE.spread);
          this.zones.push({ x: q.x + Math.cos(a) * r, y: q.y + Math.sin(a) * r, r: BARRAGE.radius, t: BARRAGE.delay, dur: BARRAGE.delay,
            dmg: BARRAGE.dmg * sc, hostile: true, kind: 'slam', fx: 'catapult_rock' });
        }
      }
    }
    if (this.finale) return; // the duel: no waves
    const w = this.wave();
    const f = this.crowd() * this.mod.crowd;
    const cap = Math.min(ENEMY_CAP, Math.round(w.cap * f));
    this.spawnAcc += w.rate * f * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length >= cap) continue;
      const p = heroes[this.rand.int(heroes.length)];
      const a = this.rand.next() * Math.PI * 2;
      const r = this.rand.range(SPAWN_MIN, SPAWN_MAX);
      this.addEnemy(this.rand.weighted(w.types), p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
    }
  }

  addEnemy(type, x, y) {
    const d = ENEMIES[type];
    const sc = enemyScale(this.t);
    let hp = d.hp * sc.hp * this.toughness();
    // Bosses are sized for the whole group and do not grow with time.
    if (d.boss) hp = d.hp * (1 + 0.6 * (this.alivePlayers().length - 1));
    else hp *= this.mod.ehp;
    const e = {
      id: this.nextId++, type, x, y, vx: 0, vy: 0, kx: 0, ky: 0,
      hp, maxHp: hp, dmg: d.dmg * (d.boss ? 1 : sc.dmg), armor: d.armor || 0, r: d.radius, speed: d.speed * (d.boss ? 1 : this.mod.espeed), xp: d.xp,
      boss: !!d.boss, atkCd: 0, shootCd: d.shoot ? this.rand.range(0.5, d.shoot.cd) : 0, slamCd: d.slam ? d.slam.cd : 0,
      hitT: 0, slowT: 0, dead: false, life: d.charge || d.flee || 0, cx: 0, cy: 0,
    };
    this.enemies.push(e);
    return e;
  }

  // ---- movement ----

  movePlayers(dt) {
    for (const p of this.players) {
      p.hitT = Math.max(0, p.hitT - dt);
      p.invulnT = Math.max(0, p.invulnT - dt);
      if (!p.alive && !p.ghost) continue;
      p.moving = p.mx !== 0 || p.my !== 0;
      if (p.claim) {
        // A little above the fastest walk (MOVE_MAX) lets the host catch up after jitter, no more
        const dx = p.claim.x - p.x, dy = p.claim.y - p.y, d = Math.hypot(dx, dy);
        const max = p.s.speed * MOVE_MAX * 1.15 * dt;
        if (d <= max) { p.x = p.claim.x; p.y = p.claim.y; } else { p.x += (dx / d) * max; p.y += (dy / d) * max; }
      } else if (p.moving) {
        p.x += p.mx * p.s.speed * dt;
        p.y += p.my * p.s.speed * dt;
      }
      if (p.moving) {
        const l = Math.hypot(p.mx, p.my);
        p.fx = p.mx / l; p.fy = p.my / l;
      }
      if (p.alive && p.s.regen) p.hp = Math.min(p.maxHp, p.hp + p.s.regen * dt);
    }
    const alive = this.alivePlayers();
    for (const h of alive) {
      const g = HEROES[h.hero].gift;
      if (!g.auraR || !h.s.regen) continue;
      const heal = h.s.regen * dt;
      for (const q of alive) if (q !== h && dist2(q, h) <= g.auraR ** 2) q.hp = Math.min(q.maxHp, q.hp + heal);
    }
    for (const p of this.players) {
      if (p.alive) p.buddy = alive.some((q) => q !== p && dist2(p, q) <= BUDDY_RANGE ** 2);
      if (!p.ghost) continue;
      // Allies raise the fallen at their grave; the ghost itself may roam and scout.
      if (alive.some((q) => dist2(p.grave, q) <= REVIVE_RANGE ** 2)) p.reviveT += dt;
      else p.reviveT = Math.max(0, p.reviveT - dt);
      if (p.reviveT >= REVIVE_TIME) {
        p.ghost = false;
        p.alive = true;
        p.reviveT = 0;
        p.x = p.grave.x; p.y = p.grave.y;
        p.grave = null;
        p.claim = null;
        p.seq++;
        p.hp = Math.round(p.maxHp * REVIVE_HP);
        p.invulnT = REVIVE_INVULN;
        this.events.push({ t: 'revive', id: p.id, x: p.x, y: p.y });
      }
    }
  }

  moveEnemies(dt) {
    const decay = Math.exp(-8 * dt);
    for (const e of this.enemies) {
      e.hitT = Math.max(0, e.hitT - dt);
      e.slowT = Math.max(0, e.slowT - dt);
      e.atkCd -= dt;
      const p = this.nearestPlayer(e.x, e.y);
      if (!p) break;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const def = ENEMIES[e.type];
      if (e.phase && this.finaleMoves(e, p, d, dt)) continue;
      if (e.life) {
        // event creatures leave on their own, without a kill
        e.life -= dt;
        if (e.life <= 0) { e.dead = true; continue; }
      }
      if (def.charge || def.flee) {
        let vx = e.cx, vy = e.cy;
        if (def.flee) {
          const run = d < 7 ? 1 : 0.25;
          vx = (-dx / d) * e.speed * run + Math.cos(e.id + this.t * 0.7) * 0.6;
          vy = (-dy / d) * e.speed * run + Math.sin(e.id * 1.7 + this.t * 0.6) * 0.6;
        }
        const slow = e.slowT > 0 ? SLOW : 1;
        e.vx = vx * slow; e.vy = vy * slow;
        e.x += (e.vx + e.kx) * dt; e.y += (e.vy + e.ky) * dt;
        e.kx *= decay; e.ky *= decay;
        if (e.dmg && d < e.r + p.s.radius + 0.05 && e.atkCd <= 0) { e.atkCd = CONTACT_CD; this.hurtPlayer(p, e.dmg); }
        continue;
      }
      if (!e.boss && d > DESPAWN) {
        // fell far behind: back onto the ring ahead of the group
        const a = this.rand.next() * Math.PI * 2;
        e.x = p.x + Math.cos(a) * SPAWN_MAX; e.y = p.y + Math.sin(a) * SPAWN_MAX;
        continue;
      }
      // shooters keep some distance
      let want = 1;
      if (def.shoot) {
        if (d < def.shoot.range * 0.65) want = e.boss ? 1 : -0.4; else if (d < def.shoot.range) want = e.boss ? 1 : 0.2;
        e.shootCd -= dt;
        if (e.shootCd <= 0 && d < def.shoot.range) {
          e.shootCd = def.shoot.cd;
          this.shootAt(e, p, def.shoot);
        }
      }
      if (def.slam && !(e.phase > 1)) { // no slams without arms
        e.slamCd -= dt;
        if (e.slamCd <= 0 && d < 9) {
          e.slamCd = def.slam.cd;
          this.zones.push({ x: p.x, y: p.y, r: def.slam.radius, t: def.slam.delay, dur: def.slam.delay, dmg: def.slam.dmg, hostile: true, kind: 'slam' });
          this.events.push({ t: 'slam', id: e.id });
        }
      }
      const sp = e.speed * want * (e.slowT > 0 ? SLOW : 1);
      e.vx = (dx / d) * sp; e.vy = (dy / d) * sp;
      e.x += (e.vx + e.kx) * dt;
      e.y += (e.vy + e.ky) * dt;
      e.kx *= decay; e.ky *= decay;
      // contact damage
      if (d < e.r + p.s.radius + 0.05 && e.atkCd <= 0) {
        e.atkCd = CONTACT_CD;
        this.hurtPlayer(p, e.dmg);
      }
    }
    // Separation: crowds spread instead of stacking on one spot.
    this.rebuildGrid();
    for (const e of this.enemies) {
      this.grid.query(e.x, e.y, e.r + 1.2, (o) => {
        if (o === e || o.id < e.id) return;
        const dx = o.x - e.x, dy = o.y - e.y;
        const min = e.r + o.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 === 0) return;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        // bosses barely move for small fry
        const we = e.boss && !o.boss ? 0.1 : o.boss && !e.boss ? 0.9 : 0.5;
        e.x -= (dx / d) * push * 2 * we; e.y -= (dy / d) * push * 2 * we;
        o.x += (dx / d) * push * 2 * (1 - we); o.y += (dy / d) * push * 2 * (1 - we);
      });
    }
  }

  shootAt(e, p, s) {
    const n = s.spread || 1;
    const base = Math.atan2(p.y - e.y, p.x - e.x);
    for (let i = 0; i < n; i++) {
      const a = base + (i - (n - 1) / 2) * 0.25;
      this.hostile.push({ x: e.x, y: e.y, vx: Math.cos(a) * s.speed, vy: Math.sin(a) * s.speed, dmg: s.dmg * (e.boss ? 1 : enemyScale(this.t).dmg), life: (s.range * 1.6) / s.speed, proj: s.proj });
    }
  }

  rebuildGrid() {
    this.grid.clear();
    for (const e of this.enemies) if (!e.dead) this.grid.insert(e);
  }

  // Living enemies within r of (x, y), nearest first when `sorted`.
  enemiesNear(x, y, r, sorted = false) {
    const out = [];
    this.grid.query(x, y, r + 1.2, (e) => {
      if (!e.dead && (e.x - x) ** 2 + (e.y - y) ** 2 <= (r + e.r) ** 2) out.push(e);
    });
    if (sorted) out.sort((a, b) => ((a.x - x) ** 2 + (a.y - y) ** 2) - ((b.x - x) ** 2 + (b.y - y) ** 2) || a.id - b.id);
    return out;
  }

  // ---- damage ----

  hurtEnemy(e, raw, owner, fromX, fromY, knock = 0, snd) {
    if (e.dead || e.shieldT > 0) return;
    let d = Math.max(1, raw - e.armor);
    if (e.phase && e.phase < FINALE.phases) {
      // a phase ends at its third of life, however big the hit
      const floor = (e.maxHp * (FINALE.phases - e.phase)) / FINALE.phases;
      if (e.hp - d <= floor) { d = e.hp - floor; this.nextPhase(e); } // the cut below brings hp to the floor
    }
    e.hp -= d;
    e.hitT = 0.15;
    if (owner) owner.dmgDone += Math.min(d, e.hp + d);
    if (knock && !e.boss) {
      const dx = e.x - fromX, dy = e.y - fromY, l = Math.hypot(dx, dy) || 1;
      e.kx += (dx / l) * knock * 10; e.ky += (dy / l) * knock * 10;
    }
    this.events.push({ t: 'dmg', x: e.x, y: e.y, v: Math.round(d), boss: e.boss, w: snd });
    if (e.hp <= 0) this.killEnemy(e, owner);
  }

  // The Black Knight arrives: every other creature falls, stray shots and stones are gone.
  startFinale(k) {
    this.finale = true;
    this.barrage = null;
    this.hostile = [];
    this.zones = this.zones.filter((z) => !z.hostile);
    for (const o of this.enemies) {
      if (o === k || o.dead) continue;
      o.dead = true;
      this.events.push({ t: 'death', type: o.type, x: o.x, y: o.y, vx: o.vx, vy: o.vy });
    }
    Object.assign(k, { phase: 1, shieldT: 0, chargeCd: 0, chargeT: 0, cvx: 0, cvy: 0, guardCd: 4 });
    this.events.push({ t: 'phase', id: k.id, n: 1 });
  }

  nextPhase(e) {
    e.phase++;
    e.shieldT = FINALE.shield;
    e.speed = ENEMIES[e.type].speed * FINALE.speed[e.phase - 1];
    e.chargeCd = 1.5;
    const w = FINALE.wave;
    this.zones.push({ x: e.x, y: e.y, r: w.radius, t: w.delay, dur: w.delay, dmg: w.dmg, hostile: true, kind: 'slam' });
    if (e.phase === FINALE.phases) this.barrage = { until: Infinity, acc: 0, every: FINALE.barrage };
    this.events.push({ t: 'phase', id: e.id, n: e.phase });
  }

  // Phase moves of the Black Knight; true while a charge moves him instead of walking.
  finaleMoves(e, p, d, dt) {
    const F = FINALE;
    e.shieldT = Math.max(0, e.shieldT - dt);
    if (e.chargeT > 0) {
      e.chargeT -= dt;
      e.x += e.cvx * dt; e.y += e.cvy * dt;
      return true;
    }
    if (e.phase >= 2) {
      e.chargeCd -= dt;
      if (e.chargeCd <= 0 && d < F.charge.reach) {
        // the spot is marked, he arrives with the blow
        const i = e.phase - 1, time = F.charge.time[i];
        e.chargeCd = F.charge.cd[i];
        e.chargeT = time;
        e.cvx = (p.x - e.x) / time; e.cvy = (p.y - e.y) / time;
        this.zones.push({ x: p.x, y: p.y, r: F.charge.radius[i], t: time, dur: time, dmg: F.charge.dmg[i], hostile: true, kind: 'slam' });
        return true;
      }
    }
    if (e.phase >= 3) {
      e.guardCd -= dt;
      if (e.guardCd <= 0) {
        e.guardCd = F.guards.cd;
        for (let i = 0; i < F.guards.n; i++) this.addEnemy(F.guards.type, e.x + this.rand.range(-3, 3), e.y + this.rand.range(-3, 3));
      }
    }
    return false;
  }

  killEnemy(e, owner) {
    e.dead = true;
    this.kills++;
    if (owner) owner.kills++;
    this.events.push({ t: 'death', type: e.type, x: e.x, y: e.y, vx: e.vx, vy: e.vy });
    if (e.xp) this.gems.push({ id: this.nextId++, x: e.x, y: e.y, v: e.xp, fly: false });
    if (e.boss) {
      if (!ENEMIES[e.type].mini) {
        this.bosses++;
        const i = SCORE_BOSSES.indexOf(e.type);
        if (i >= 0) this.bossT[i] = Math.max(1, Math.ceil(this.t - (e.bornT ?? this.t)));
      }
      if (ENEMIES[e.type].final) { this.end('win'); return; }
      this.pickups.push({ id: this.nextId++, kind: 'chest', x: e.x, y: e.y });
    } else if (this.rand.next() < HEAL_CHANCE && this.mod.heal) {
      this.pickups.push({ id: this.nextId++, kind: 'heal', x: e.x + 0.3, y: e.y });
    }
  }

  hurtPlayer(p, raw) {
    if (!p.alive || p.invulnT > 0 || (p.offer && p.offerT < OFFER_INVULN)) return;
    const d = Math.max(1, raw - p.s.armor);
    p.hp -= d;
    p.dmgTaken += Math.min(d, p.hp + d);
    p.hitT = 0.2;
    this.events.push({ t: 'hurt', id: p.id, v: Math.round(d) });
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      p.offer = null;
      p.buddy = false;
      // In a group the fallen walk on as ghosts until someone raises them.
      if (this.players.length > 1) { p.ghost = true; p.reviveT = 0; p.grave = { x: p.x, y: p.y }; }
      this.events.push({ t: 'fall', id: p.id, x: p.x, y: p.y });
    }
  }

  // ---- weapons ----

  fireWeapons(dt) {
    for (const p of this.players) {
      if (!p.alive) continue;
      for (const w of p.weapons) this.fire(p, w, dt);
    }
  }

  fire(p, w, dt) {
    const def = w.evo ? EVOLVED[w.key] : WEAPONS[w.key];
    const L = (k) => def.lv[k][w.lv - 1];
    const dmg = () => L('dmg') * p.s.dmg * (p.buddy ? BUDDY_DMG : 1);
    const snd = HIT_SOUND[def.kind];
    switch (def.kind) {
      case 'cone': {
        w.cd -= dt;
        if (w.cd > 0) return;
        w.cd = L('cd') * p.s.cd;
        const range = L('range') * p.s.area, half = L('arc') / 2;
        // aims at the nearest enemy in reach, else where the hero walks
        const near = this.enemiesNear(p.x, p.y, range, true)[0];
        const dirs = [near ? Math.atan2(near.y - p.y, near.x - p.x) : Math.atan2(p.fy, p.fx)];
        if (L('back')) dirs.push(dirs[0] + Math.PI);
        for (const dir of dirs) {
          for (const e of this.enemiesNear(p.x, p.y, range)) {
            let da = Math.atan2(e.y - p.y, e.x - p.x) - dir;
            da = Math.atan2(Math.sin(da), Math.cos(da));
            if (Math.abs(da) <= half) {
              if (def.slow) e.slowT = Math.max(e.slowT, def.slow);
              this.hurtEnemy(e, dmg(), p, p.x, p.y, def.knock, snd);
            }
          }
          this.events.push({ t: 'fx', k: 'cone', x: p.x, y: p.y, dir, range, arc: half * 2, fx: def.fx });
        }
        return;
      }
      case 'shot': {
        w.cd -= dt;
        if (w.cd > 0) return;
        const targets = this.enemiesNear(p.x, p.y, def.range, true);
        if (!targets.length) { w.cd = 0.1; return; }
        w.cd = L('cd') * p.s.cd;
        const n = L('count');
        for (let i = 0; i < n; i++) {
          const e = targets[i % targets.length];
          const a = Math.atan2(e.y - p.y, e.x - p.x) + (i >= targets.length ? (i - targets.length + 1) * 0.18 : 0);
          this.shots.push({ x: p.x, y: p.y, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed, dmg: dmg(), pierce: L('pierce'),
            life: def.range / def.speed, owner: p, hit: new Set(), proj: def.proj, knock: def.knock, slow: def.slow || 0, snd });
        }
        return;
      }
      case 'lob': {
        w.cd -= dt;
        if (w.cd > 0) return;
        const targets = this.enemiesNear(p.x, p.y, def.range);
        if (!targets.length) { w.cd = 0.1; return; }
        w.cd = L('cd') * p.s.cd;
        for (let i = 0; i < L('count'); i++) {
          const e = targets[this.rand.int(targets.length)];
          this.lobs.push({ x0: p.x, y0: p.y, x: e.x, y: e.y, t: 0, dur: def.flight, dmg: dmg(), r: L('radius') * p.s.area, owner: p, proj: def.proj, fx: def.fx, knock: def.knock, snd,
            pool: def.pool ? { ...def.pool, dur: L('dur') } : null });
        }
        return;
      }
      case 'aura': {
        w.tickT -= dt;
        if (w.tickT > 0) return;
        w.tickT = L('tick');
        for (const e of this.enemiesNear(p.x, p.y, L('radius') * p.s.area)) this.hurtEnemy(e, dmg(), p, p.x, p.y, def.knock, snd);
        return;
      }
      case 'orbit': {
        w.ang += def.spin * dt;
        const n = L('count'), rad = L('radius') * p.s.area;
        for (const [id, until] of w.hits) if (until <= this.t) w.hits.delete(id);
        for (let i = 0; i < n; i++) {
          const a = w.ang + (i / n) * Math.PI * 2;
          const cx = p.x + Math.cos(a) * rad, cy = p.y + Math.sin(a) * rad;
          for (const e of this.enemiesNear(cx, cy, 0.45)) {
            if (w.hits.has(e.id)) continue;
            w.hits.set(e.id, this.t + def.hitCd);
            this.hurtEnemy(e, dmg(), p, p.x, p.y, def.knock, snd);
          }
        }
        return;
      }
      case 'meteor': {
        w.cd -= dt;
        if (w.cd > 0) return;
        const targets = this.enemiesNear(p.x, p.y, def.range);
        if (!targets.length) { w.cd = 0.2; return; }
        w.cd = L('cd') * p.s.cd;
        for (let i = 0; i < L('count'); i++) {
          const e = targets[this.rand.int(targets.length)];
          this.zones.push({ x: e.x, y: e.y, r: L('radius') * p.s.area, t: def.delay, dur: def.delay, dmg: dmg(), hostile: false, owner: p, kind: 'meteor', fx: def.fx, knock: def.knock, snd });
        }
        return;
      }
      case 'pulse': {
        w.cd -= dt;
        if (w.cd > 0) return;
        const r = L('radius') * p.s.area;
        const hits = this.enemiesNear(p.x, p.y, r);
        if (!hits.length) { w.cd = 0.1; return; }
        w.cd = L('cd') * p.s.cd;
        for (const e of hits) { e.slowT = Math.max(e.slowT, def.slow); this.hurtEnemy(e, dmg(), p, p.x, p.y, def.knock, snd); }
        this.events.push({ t: 'fx', k: 'ring', x: p.x, y: p.y, r, fx: def.fx });
        return;
      }
      case 'smash': {
        w.cd -= dt;
        if (w.cd > 0) return;
        const e = this.enemiesNear(p.x, p.y, def.reach * p.s.area, true)[0];
        if (!e) { w.cd = 0.1; return; }
        w.cd = L('cd') * p.s.cd;
        const r = L('radius') * p.s.area, x = e.x, y = e.y;
        if (def.delay) {
          // thrown from above: it hits when it lands, pushing away from the hero
          this.zones.push({ x, y, r, t: def.delay, dur: def.delay, dmg: dmg(), hostile: false, owner: p, kind: 'meteor', fx: def.fx, knock: def.knock, ox: p.x, oy: p.y, snd });
          return;
        }
        for (const o of this.enemiesNear(x, y, r)) this.hurtEnemy(o, dmg(), p, p.x, p.y, def.knock, snd);
        this.events.push({ t: 'fx', k: 'burst', x, y, r, fx: def.fx });
        return;
      }
      default:
    }
  }

  moveShots(dt) {
    for (const s of this.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      for (const e of this.enemiesNear(s.x, s.y, 0.3)) {
        if (s.hit.has(e.id) || s.pierce <= 0) continue;
        s.hit.add(e.id);
        if (s.slow) e.slowT = Math.max(e.slowT, s.slow);
        this.hurtEnemy(e, s.dmg, s.owner, s.x - s.vx, s.y - s.vy, s.knock, s.snd);
        s.pierce--;
      }
      if (s.pierce <= 0) s.life = 0;
    }
    for (const l of this.lobs) {
      l.t += dt;
      if (l.t < l.dur) continue;
      this.events.push({ t: 'fx', k: 'burst', x: l.x, y: l.y, r: l.r, fx: l.fx });
      if (l.pool) {
        // the first tick lands with the vial
        this.zones.push({ x: l.x, y: l.y, r: l.r, t: l.pool.dur, dur: l.pool.dur, dmg: l.dmg, hostile: false, owner: l.owner, kind: 'pool', tick: l.pool.tick, tickT: 0, fx: l.pool.fx, snd: l.snd });
        continue;
      }
      for (const e of this.enemiesNear(l.x, l.y, l.r)) this.hurtEnemy(e, l.dmg, l.owner, l.x, l.y, l.knock, l.snd);
    }
  }

  moveHostile(dt) {
    for (const h of this.hostile) {
      h.x += h.vx * dt; h.y += h.vy * dt; h.life -= dt;
      for (const p of this.players) {
        if (p.alive && (p.x - h.x) ** 2 + (p.y - h.y) ** 2 < (p.s.radius + 0.25) ** 2) {
          this.hurtPlayer(p, h.dmg);
          h.life = 0;
          break;
        }
      }
    }
  }

  updateZones(dt) {
    for (const z of this.zones) {
      z.t -= dt;
      if (z.kind === 'pool') {
        z.tickT -= dt;
        if (z.tickT > 0) continue;
        z.tickT += z.tick;
        for (const e of this.enemiesNear(z.x, z.y, z.r)) this.hurtEnemy(e, z.dmg, z.owner, z.x, z.y, 0, z.snd);
        continue;
      }
      if (z.t > 0) continue;
      if (z.hostile) {
        for (const p of this.players) if (p.alive && dist2(p, z) <= (z.r + p.s.radius) ** 2) this.hurtPlayer(p, z.dmg);
        this.events.push({ t: 'fx', k: 'slam', x: z.x, y: z.y, r: z.r, fx: z.fx });
      } else {
        for (const e of this.enemiesNear(z.x, z.y, z.r)) this.hurtEnemy(e, z.dmg, z.owner, z.ox ?? z.x, z.oy ?? z.y, z.knock, z.snd);
        this.events.push({ t: 'fx', k: 'meteor', x: z.x, y: z.y, r: z.r, fx: z.fx });
      }
    }
  }

  // ---- pickups and levels ----

  collect(dt) {
    const heroes = this.alivePlayers();
    if (this.gems.length > GEM_CAP) {
      // fold the oldest gems into one so the floor stays readable
      const extra = this.gems.splice(0, this.gems.length - GEM_CAP);
      this.gems[0].v += extra.reduce((s, g) => s + g.v, 0);
    }
    for (const g of this.gems) {
      // a gem on its way to a hero who has fallen since is free for the others again
      if (g.fly && !heroes.some((p) => p.id === g.fly)) g.fly = false;
      let target = null;
      for (const p of heroes) {
        const d2 = dist2(p, g);
        if (g.fly ? g.fly === p.id : d2 <= p.s.pickup ** 2) { target = p; break; }
      }
      if (!target) continue;
      g.fly = target.id;
      const dx = target.x - g.x, dy = target.y - g.y, d = Math.hypot(dx, dy);
      if (d < 0.5) {
        g.v = -g.v; // collected
        // Experience is shared: everyone alive gains it, split by the extra crowd a group faces,
        // so each hero levels about as fast as alone.
        const xp = -g.v / this.crowd();
        for (const p of heroes) p.xp += xp;
        this.events.push({ t: 'gem' });
        continue;
      }
      const sp = Math.min(d / dt, 12);
      g.x += (dx / d) * sp * dt; g.y += (dy / d) * sp * dt;
    }
    for (const k of this.pickups) {
      for (const p of heroes) {
        // Generous reach: the sprite stands above its ground point, and guests lag a little.
        if (dist2(p, k) > (p.s.radius + PICKUP_REACH) ** 2) continue;
        k.taken = true;
        if (k.kind === 'heal') {
          // A snack break feeds the whole band, wherever they stand.
          for (const q of heroes) {
            q.hp = Math.min(q.maxHp, q.hp + q.maxHp * HEAL_FRACTION);
            this.events.push({ t: 'heal', id: q.id });
          }
        } else {
          // Boss chest: three free upgrades for the one who opens it.
          const cards = [];
          for (let i = 0; i < 3; i++) {
            const [c] = this.makeOffer(p, 1);
            this.apply(p, c);
            cards.push(c);
          }
          // an open pick was drawn before the chest: draw it again, so it cannot offer what no longer fits
          if (p.offer) this.rerollOffer(p);
          this.events.push({ t: 'chest', id: p.id, cards });
        }
        break;
      }
    }
  }

  levelUps(dt) {
    for (const p of this.players) {
      if (!p.alive) continue;
      while (p.xp >= p.xpNext) {
        // a level-up on an empty queue starts a fresh shield budget; a queue shares one
        if (!p.offer && !p.pending) p.offerT = 0;
        p.xp -= p.xpNext;
        p.level++;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * LEVEL_HEAL);
        p.xpNext = xpNeed(p.level);
        p.pending++;
        if (RESPEC_LEVELS.includes(p.level)) {
          // what was picked before the previous milestone stays for good
          p.respec = p.level - 10; // level the refund reaches back to
          p.respecOffer = true; // on this level-up's offer only, not on every later one
          p.from = p.mark;
          p.mark = p.picks.length;
        }
        this.events.push({ t: 'level', id: p.id, level: p.level });
      }
      if (p.offer) p.offerT += dt;
      else if (p.pending > 0) {
        p.offer = this.makeOffer(p);
        if (p.respecOffer && !p.redo) p.offer.push({ kind: 'respec', key: 'all', lv: p.respec });
        p.respecOffer = false;
        // offerT is not reset here: all offers of a queue (late joiner, refunded picks) share one shield of OFFER_INVULN
      }
    }
  }

  cleanup() {
    this.enemies = this.enemies.filter((e) => !e.dead);
    this.shots = this.shots.filter((s) => s.life > 0);
    this.lobs = this.lobs.filter((l) => l.t < l.dur);
    this.hostile = this.hostile.filter((h) => h.life > 0);
    this.zones = this.zones.filter((z) => z.t > 0);
    this.gems = this.gems.filter((g) => g.v > 0);
    this.pickups = this.pickups.filter((k) => !k.taken);
    // The night lasts RUN_SECONDS; the final boss arrives then and the dawn needs his defeat.
    if (this.t > RUN_SECONDS + FINALE_LIMIT) this.end('loss', 'time');
  }
}
