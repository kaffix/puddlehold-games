// Rules of Rucksack-Rumpel: backpack placement, shop, auto battle, bot opponents, ghost codes.
// No DOM; the page and the Node tests use the same code, so a fight replays identically.
import { ITEMS, ITEM_IDS, MAX_LVL, statsOf, shapeCells } from './items.js';

export const BASE_HP = 40;
export const WIN_GOAL = 10;
export const LIVES = 4;
export const SHOP_SIZE = 5;
export const REROLL = 1;
export const BENCH = 6;
const DT = 0.1;
const FATIGUE_AT = 20;
const MAX_T = 60;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(...parts) {
  let h = 2166136261;
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function bagSize(round) {
  if (round <= 2) return { w: 4, h: 3 };
  if (round <= 4) return { w: 5, h: 3 };
  if (round <= 6) return { w: 5, h: 4 };
  return { w: 6, h: 4 };
}

export function income(round) {
  return round === 1 ? 12 : 8 + Math.min(round, 6);
}

// ---- backpack ----

export function cellsOf(it) {
  return shapeCells(it.id, it.rot).map(([x, y]) => [it.x + x, it.y + y]);
}

export function fits(bag, id, x, y, rot, ignoreUid) {
  const occ = new Set();
  for (const it of bag.items) if (it.uid !== ignoreUid) for (const [cx, cy] of cellsOf(it)) occ.add(cx + ',' + cy);
  for (const [cx, cy] of shapeCells(id, rot)) {
    const px = x + cx, py = y + cy;
    if (px < 0 || py < 0 || px >= bag.w || py >= bag.h || occ.has(px + ',' + py)) return false;
  }
  return true;
}

export function itemAt(bag, x, y) {
  return bag.items.find((it) => cellsOf(it).some(([cx, cy]) => cx === x && cy === y));
}

export function neighbours(bag, it) {
  const mine = cellsOf(it);
  const near = new Set(mine.flatMap(([x, y]) => [`${x + 1},${y}`, `${x - 1},${y}`, `${x},${y + 1}`, `${x},${y - 1}`]));
  return bag.items.filter((o) => o !== it && cellsOf(o).some(([x, y]) => near.has(x + ',' + y)));
}

// All free spots for an item, best first for bots: buffs want many neighbours, the rest top-left.
export function spots(bag, id) {
  const out = [];
  for (let rot = 0; rot < 4; rot++) {
    for (let y = 0; y < bag.h; y++) {
      for (let x = 0; x < bag.w; x++) {
        if (fits(bag, id, x, y, rot)) out.push({ x, y, rot });
      }
    }
  }
  return out;
}

// ---- fighters and battle ----

export function baseHp(round = 1) {
  return BASE_HP + 12 * (round - 1);
}

export function buildFighter(bag, name = '', round = 1) {
  const items = bag.items.map((it) => ({ ...it, s: statsOf(it.id, it.lvl) }));
  const f = { name, hp: 0, maxHp: baseHp(round), block: 0, poison: 0, stun: 0, dodge: 0, revive: 0, lowHeal: 0, items: [] };
  for (const it of items) {
    const s = it.s;
    if (s.maxHp) f.maxHp += s.maxHp;
    if (s.dodge) f.dodge += s.dodge;
    if (s.revive) f.revive = Math.max(f.revive, s.revive);
    if (s.lowHeal) f.lowHeal = Math.max(f.lowHeal, s.lowHeal);
  }
  f.dodge = Math.min(0.45, f.dodge);
  for (const it of items) {
    if (!it.s.cd) continue;
    let speed = 1, dmgBonus = 0, mul = 1;
    for (const n of neighbours(bag, it)) {
      const ns = statsOf(n.id, n.lvl);
      if (ns.adjSpeed) speed += ns.adjSpeed;
      if (ns.adjDmg && it.s.dmg) dmgBonus += ns.adjDmg;
      if (ns.adjMul) mul += ns.adjMul;
    }
    f.items.push({
      uid: it.uid, id: it.id, lvl: it.lvl, cd: it.s.cd / speed, timer: 0,
      dmg: it.s.dmg ? it.s.dmg + dmgBonus : 0,
      block: it.s.block ? Math.round(it.s.block * mul) : 0,
      heal: it.s.heal ? Math.round(it.s.heal * mul) : 0,
      poison: it.s.poison || 0, stun: it.s.stun || 0, cleanse: it.s.cleanse || 0,
    });
  }
  f.hp = f.maxHp;
  return f;
}

export function createBattle(bagA, bagB, seed, names = ['', ''], round = 1) {
  const r = rng(seed);
  const f = [buildFighter(bagA, names[0], round), buildFighter(bagB, names[1], round)];
  const b = { t: 0, f, done: false, winner: -1, acc: 0, nextTick: 1, used: [{}, {}] };

  const ev = (out, e) => out.push({ t: +b.t.toFixed(2), ...e });

  function damage(out, side, amount, src, uid) {
    const d = f[side];
    if (src === 'hit' && r() < d.dodge) return ev(out, { type: 'dodge', side, uid });
    let left = amount;
    if (src === 'hit' && d.block > 0) {
      const a = Math.min(d.block, left);
      d.block -= a;
      left -= a;
      if (a) ev(out, { type: 'blocked', side, amount: a });
    }
    if (left > 0) {
      d.hp -= left;
      ev(out, { type: src, side, amount: left, uid });
    }
    checkSaves(out, side);
  }

  function checkSaves(out, side) {
    const d = f[side], u = b.used[side];
    if (d.hp <= 0 && d.revive && !u.revive) {
      u.revive = true;
      d.hp = Math.round(d.maxHp * 0.2);
      d.block += d.revive;
      d.poison = 0;
      ev(out, { type: 'revive', side, amount: d.revive });
    }
    if (d.hp > 0 && d.hp < d.maxHp / 2 && d.lowHeal && !u.lowHeal) {
      u.lowHeal = true;
      const h = Math.round(d.maxHp * d.lowHeal);
      d.hp = Math.min(d.maxHp, d.hp + h);
      ev(out, { type: 'heal', side, amount: h, big: true });
    }
  }

  // One item firing is split in two phases so that both sides act in the same tick: first everything
  // defensive (block, heal, cleanse), then everything aggressive (damage, stun, poison). Nobody dies
  // before the other side has fired too, so who happens to be side 0 gives no edge (RR-05).
  function fireDefence(out, side, it) {
    const me = f[side];
    if (it.block) {
      me.block += it.block;
      ev(out, { type: 'block', side, amount: it.block });
    }
    if (it.cleanse && me.poison) {
      const c = Math.min(me.poison, it.cleanse);
      me.poison -= c;
      ev(out, { type: 'cleanse', side, amount: c });
    }
    if (it.heal) {
      const h = Math.min(it.heal, me.maxHp - me.hp);
      me.hp += h;
      if (h > 0) ev(out, { type: 'heal', side, amount: h });
    }
  }

  function fireAttack(out, side, it) {
    const foe = f[1 - side], other = 1 - side;
    if (it.dmg) {
      damage(out, other, it.dmg, 'hit', it.uid);
      if (it.stun && foe.hp > 0) {
        foe.stun = Math.max(foe.stun, it.stun);
        ev(out, { type: 'stun', side: other, amount: it.stun });
      }
    }
    if (it.poison) {
      foe.poison += it.poison;
      ev(out, { type: 'poisoned', side: other, amount: it.poison });
    }
  }

  function tick() {
    const out = [];
    b.t += DT;
    // who may act is fixed at the start of the tick, a stun landed now takes effect next tick
    const acts = [f[0].stun <= 0, f[1].stun <= 0];
    const fired = [[], []];
    for (let side = 0; side < 2; side++) {
      const me = f[side];
      if (!acts[side]) {
        me.stun = Math.max(0, me.stun - DT);
        continue;
      }
      for (const it of me.items) {
        it.timer += DT;
        if (it.timer >= it.cd - 1e-9) {
          it.timer -= it.cd;
          fired[side].push(it);
          ev(out, { type: 'use', side, uid: it.uid, id: it.id });
        }
      }
    }
    for (let side = 0; side < 2; side++) for (const it of fired[side]) fireDefence(out, side, it);
    for (let side = 0; side < 2; side++) for (const it of fired[side]) fireAttack(out, side, it);
    if (b.t >= b.nextTick - 1e-9) {
      b.nextTick += 1;
      for (let side = 0; side < 2; side++) {
        if (f[side].poison > 0 && f[side].hp > 0) damage(out, side, f[side].poison, 'poison');
      }
      if (b.t >= FATIGUE_AT) {
        const amt = 2 * Math.floor(b.t - FATIGUE_AT + 1);
        for (let side = 0; side < 2; side++) if (f[side].hp > 0) damage(out, side, amt, 'fatigue');
      }
    }
    const dead = [f[0].hp <= 0, f[1].hp <= 0];
    if (dead[0] || dead[1] || b.t >= MAX_T) {
      b.done = true;
      if (dead[0] && dead[1]) b.winner = -1;
      else if (dead[0]) b.winner = 1;
      else if (dead[1]) b.winner = 0;
      else b.winner = f[0].hp / f[0].maxHp > f[1].hp / f[1].maxHp ? 0 : 1;
      ev(out, { type: 'end', winner: b.winner });
    }
    return out;
  }

  // Advance by real seconds; internal steps stay fixed so every replay matches.
  b.advance = (sec) => {
    const out = [];
    b.acc += sec;
    while (b.acc >= DT && !b.done) {
      b.acc -= DT;
      out.push(...tick());
    }
    return out;
  };
  b.run = () => {
    const out = [];
    while (!b.done) out.push(...tick());
    return out;
  };
  return b;
}

// ---- shop ----

export function tierWeights(round) {
  if (round <= 2) return [1, 0.15, 0];
  if (round <= 4) return [1, 0.6, 0.15];
  if (round <= 7) return [0.8, 0.8, 0.4];
  return [0.6, 0.9, 0.7];
}

export function rollShop(round, rand) {
  const w = tierWeights(round);
  const pool = ITEM_IDS.map((id) => [id, w[ITEMS[id].tier - 1]]).filter(([, x]) => x > 0);
  const total = pool.reduce((s, [, x]) => s + x, 0);
  const out = [];
  for (let i = 0; i < SHOP_SIZE; i++) {
    let p = rand() * total;
    for (const [id, x] of pool) {
      p -= x;
      if (p <= 0) {
        out.push(id);
        break;
      }
    }
    if (out.length < i + 1) out.push(pool[pool.length - 1][0]);
  }
  return out;
}

export function roundGold(round, bag) {
  let g = income(round);
  for (const it of bag.items) if (ITEMS[it.id].gold) g += statsOf(it.id, it.lvl).gold;
  return g;
}

// Merge target: same item at same level below max.
export function mergeTarget(bag, id, lvl = 1) {
  return bag.items.find((it) => it.id === id && it.lvl === lvl && it.lvl < MAX_LVL);
}

// ---- bots (stand-ins for other players' builds) ----

const STYLES = {
  hau: ['stein', 'spiess', 'pantoffel', 'hammer', 'hufeisen', 'kerze', 'deckel', 'bart'],
  gift: ['socke', 'kessel', 'weihwasser', 'kerze', 'deckel', 'bart', 'spiess'],
  panzer: ['deckel', 'klammer', 'wurstbrot', 'honig', 'bart', 'hammer', 'gral', 'ablass'],
  glueck: ['ente', 'pantoffel', 'kronkorken', 'hufeisen', 'kerze', 'stein', 'honig'],
};
export const STYLE_NAMES = Object.keys(STYLES);

function placeBest(bag, id, rand) {
  const opts = spots(bag, id);
  if (!opts.length) return null;
  const d = ITEMS[id];
  const buff = d.adjSpeed || d.adjDmg || d.adjMul;
  let best = opts[0], bestScore = -Infinity;
  for (const o of opts) {
    const probe = { ...bag, items: [...bag.items, { id, lvl: 1, uid: -1, ...o }] };
    const me = probe.items[probe.items.length - 1];
    let score = -(o.y * bag.w + o.x) * 0.01 + rand() * 0.005;
    for (const n of neighbours(probe, me)) {
      const nd = ITEMS[n.id];
      if (buff) score += d.adjDmg ? (nd.dmg ? 1 : 0) : nd.cd ? 1 : 0;
      else if ((nd.adjDmg && d.dmg) || (nd.adjSpeed && d.cd) || (nd.adjMul && (d.block || d.heal))) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

// Plays the shop for rounds 1..round like a casual player and returns the backpack.
export function botBag(round, seed, style = STYLE_NAMES[seed % STYLE_NAMES.length], skill = 0.75, handicap = 2) {
  const rand = rng(seed);
  const likes = STYLES[style] || STYLES.hau;
  const bag = { ...bagSize(1), items: [] };
  let uid = 1, gold = 0;
  for (let r = 1; r <= round; r++) {
    Object.assign(bag, bagSize(r));
    // bots stay a little behind so a careful player wins most rounds
    gold += roundGold(r, bag) - (r > 1 ? handicap : 0);
    for (let rolls = 0; rolls < 3; rolls++) {
      const shop = rollShop(r, rand);
      const order = shop
        .map((id, i) => ({ id, i, want: (likes.includes(id) ? 2 : 0) + (mergeTarget(bag, id) ? 3 : 0) + rand() }))
        .sort((a, b) => b.want - a.want);
      for (const o of order) {
        const cost = ITEMS[o.id].cost;
        if (cost > gold || rand() > skill) continue;
        const m = mergeTarget(bag, o.id);
        if (m) {
          m.lvl++;
          gold -= cost;
          continue;
        }
        if (o.want < 2 && rand() < 0.6) continue;
        const spot = placeBest(bag, o.id, rand);
        if (!spot) continue;
        bag.items.push({ id: o.id, lvl: 1, uid: uid++, ...spot });
        gold -= cost;
      }
      if (gold < REROLL + 2) break;
      gold -= REROLL;
    }
  }
  return bag;
}

// ---- ghost codes: a build that can be passed to a friend as text ----

// Figures the page has sprites for; a ghost with any other figure would stop the fight (RR-02).
export const HEROES = ['peasant', 'landsknecht', 'poacher', 'monk', 'hildegard', 'barde', 'karl', 'johann', 'jeanne', 'nostradamus', 'papst', 'kaveh', 'lancelot'];
export const MAX_ROUND = 30;

export function encodeGhost(g) {
  const data = [1, g.name, g.hero, g.round, g.bag.w, g.bag.h, g.bag.items.map((it) => [ITEMS[it.id].idx, it.lvl, it.x, it.y, it.rot])];
  const json = JSON.stringify(data);
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
  return 'RR1.' + b64.replace(/=+$/, '');
}

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// A backpack from outside (code, storage): known items, sane numbers, everything inside and apart.
// Returns a clean copy with fresh uids, or null.
export function cleanBag(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  if (!isInt(raw.w, 1, 6) || !isInt(raw.h, 1, 4) || raw.items.length > raw.w * raw.h) return null;
  const bag = { w: raw.w, h: raw.h, items: [] };
  let uid = 1;
  for (const it of raw.items) {
    if (!it || !ITEMS[it.id] || !isInt(it.lvl, 1, MAX_LVL) || !isInt(it.x, 0, 5) || !isInt(it.y, 0, 3) || !isInt(it.rot, 0, 3)) return null;
    if (!fits(bag, it.id, it.x, it.y, it.rot)) return null;
    bag.items.push({ id: it.id, lvl: it.lvl, x: it.x, y: it.y, rot: it.rot, uid: uid++ });
  }
  return bag;
}

export function decodeGhost(code) {
  try {
    const s = String(code).trim().replace(/^RR1\./, '');
    const json = typeof atob === 'function' ? decodeURIComponent(escape(atob(s))) : Buffer.from(s, 'base64').toString('utf8');
    const [v, name, hero, round, w, h, items] = JSON.parse(json);
    if (v !== 1 || !Array.isArray(items) || !HEROES.includes(hero) || !isInt(round, 1, MAX_ROUND)) return null;
    const rawItems = items.map((row) => (Array.isArray(row) ? { id: ITEM_IDS[row[0]], lvl: row[1], x: row[2], y: row[3], rot: row[4] } : null));
    const bag = cleanBag({ w, h, items: rawItems });
    if (!bag) return null;
    return { name: typeof name === 'string' ? name.replace(/[\u0000-\u001f<>&"]/g, '').trim().slice(0, 20) : '', hero, round, bag };
  } catch {
    return null;
  }
}

// ---- saved data from the browser: never trust it ----

export const RUN_PHASES = ['shop', 'battle', 'result'];

function cleanFoe(f) {
  if (!f || typeof f !== 'object' || typeof f.name !== 'string' || !HEROES.includes(f.hero)) return null;
  const bag = cleanBag(f.bag);
  return bag ? { name: f.name.slice(0, 24), hero: f.hero, bag, ghost: !!f.ghost } : null;
}

// A run read from storage: every field checked, else null and the page starts fresh (RR-13).
export function cleanRun(raw) {
  try {
    if (!raw || typeof raw !== 'object') return null;
    if (!isInt(raw.round, 1, MAX_ROUND) || !isInt(raw.lives, 0, LIVES) || !isInt(raw.wins, 0, WIN_GOAL)) return null;
    if (!isInt(raw.gold, 0, 9999) || !isInt(raw.rerolls, 0, 9999) || !isInt(raw.uid, 1, 1e6) || !Number.isFinite(raw.seed)) return null;
    if (typeof raw.id !== 'string' || !RUN_PHASES.includes(raw.phase)) return null;
    const size = bagSize(raw.round);
    if (!raw.bag || raw.bag.w !== size.w || raw.bag.h !== size.h) return null;
    const bag = cleanBag(raw.bag);
    if (!bag) return null;
    // uids must stay unique and below the counter, so keep the stored ones
    const seen = new Set();
    for (let k = 0; k < bag.items.length; k++) {
      const u = raw.bag.items[k].uid;
      if (!isInt(u, 1, raw.uid - 1) || seen.has(u)) return null;
      seen.add(u);
      bag.items[k].uid = u;
    }
    if (!Array.isArray(raw.bench) || raw.bench.length > BENCH || !Array.isArray(raw.shop) || raw.shop.length !== SHOP_SIZE) return null;
    const bench = [];
    for (const it of raw.bench) {
      if (!it || !ITEMS[it.id] || !isInt(it.lvl, 1, MAX_LVL) || !isInt(it.uid, 1, raw.uid - 1) || seen.has(it.uid)) return null;
      seen.add(it.uid);
      bench.push({ id: it.id, lvl: it.lvl, rot: 0, uid: it.uid });
    }
    if (!raw.shop.every((id) => id === null || ITEMS[id])) return null;
    const foe = cleanFoe(raw.foe);
    if (!foe) return null;
    return { id: raw.id, seed: raw.seed, round: raw.round, lives: raw.lives, wins: raw.wins, gold: raw.gold, rerolls: raw.rerolls, uid: raw.uid,
      bag, bench, shop: raw.shop.slice(), foe, phase: raw.phase };
  } catch {
    return null;
  }
}

// Saved ghosts: valid ones only; friends' codes (up to 40) and your own earlier builds (up to 80) are capped apart.
export const isImported = (g) => typeof g.runId === 'string' && g.runId.startsWith('import-');
export function cleanGhosts(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const g of raw) {
    if (!g || typeof g !== 'object' || !HEROES.includes(g.hero) || !isInt(g.round, 1, MAX_ROUND) || typeof g.runId !== 'string') continue;
    const bag = cleanBag(g.bag);
    if (!bag) continue;
    out.push({ name: typeof g.name === 'string' ? g.name.slice(0, 20) : '', hero: g.hero, round: g.round, runId: g.runId, bag });
  }
  return [...out.filter(isImported).slice(-40), ...out.filter((g) => !isImported(g)).slice(-80)];
}
