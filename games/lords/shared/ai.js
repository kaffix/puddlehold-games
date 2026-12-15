// Computer opponent. Plays through the same command interface as humans (game.handle), so it
// cannot do anything a player could not. Runs every half second per AI player.
import { UNITS, BUILDINGS, UPGRADES, upgradeCost, MINE_GOLD } from './data.js';

// Expansion: a new hall goes up once the gold left at the own halls drops below this share of a
// full mine. Workers per extra hall on top of the level's worker count.
const EXPAND_AT = 0.3;
const MAX_HALLS = 3;
const WORKERS_PER_HALL = 6;
// Defence: enemy units this close to the hall count as a threat; the defenders sent are worth this
// many times the threat. Enemy buildings within BLOCK_GAP tiles of an own mine are torn down by up
// to BLOCK_CREW idle units.
const DEFEND_R = 14;
const DEFEND_MARGIN = 1.5;
const BLOCK_GAP = 3;
const BLOCK_CREW = 4;
const worth = (def) => (def.cost ? (def.cost.gold || 0) + (def.cost.wood || 0) : 150);

// Difficulty knobs. Easy plays like a slow beginner: fewer actions, a small economy, no workshop
// or upgrades early, and it never banks a big army between waves. Hard keeps the old pace.
// think: acts every n-th AI tick (0.5 s each). queue: max units queued per building.
// reserve: units kept beyond the next wave before production pauses.
// surplus: gold held above this counts as spare: the AI then builds one more barracks, researches one
// level more, queues one more unit per building and lets the next wave grow by one unit per 150 gold,
// at most `grow` units.
// waveGap: seconds between the end of one wave and the next. campFrom: earliest camp raid.
const LEVELS = {
  easy: {
    think: 2, workers: 12, queue: 2, barracks: 2, workshopAt: 480, tower: 1, upgrades: 0,
    wave: 6, waveStep: 1, waveMax: 14, firstAttack: 400, waveGap: 120, reserve: 3, surplus: 650, grow: 20,
    mix: ['footman', 'archer', 'footman', 'knight', 'archer'], trickle: 0, campArmy: 6, campFrom: 480,
  },
  normal: {
    think: 2, workers: 13, queue: 2, barracks: 2, workshopAt: 240, tower: 1, upgrades: 1,
    wave: 7, waveStep: 2, waveMax: 18, firstAttack: 360, waveGap: 90, reserve: 3, surplus: 600, grow: 10,
    mix: ['footman', 'archer', 'footman', 'knight', 'archer', 'healer', 'siege'], trickle: 0, campArmy: 5, campFrom: 240,
  },
  hard: {
    think: 1, workers: 14, queue: 2, barracks: 2, workshopAt: 100, tower: 2, upgrades: 2,
    wave: 8, waveStep: 3, waveMax: 40, firstAttack: 300, waveGap: 60, reserve: 10, surplus: 500, grow: 10,
    mix: ['footman', 'archer', 'knight', 'archer', 'knight', 'healer', 'siege', 'footman'], trickle: 0, campArmy: 5, campFrom: 0,
  },
};

export class AI {
  constructor(game, p) {
    this.g = game;
    this.p = p;
    this.cfg = LEVELS[p.ai] || LEVELS.normal;
    this.waveSize = this.cfg.wave;
    this.attacking = false;
    this.targetPid = null;
    this.mixI = p.slot;
    this.n = p.slot;
    this.nextWave = 0;
  }

  cmd(msg) {
    this.g.handle(this.p.pid, msg);
  }

  update() {
    const g = this.g, p = this.p;
    if (!p.alive || g.phase !== 'play') return;
    this.cfg = LEVELS[p.ai] || LEVELS.normal;
    if (this.cfg.trickle) p.gold += this.cfg.trickle;
    if (this.n++ % this.cfg.think) return;
    const units = [], blds = [];
    for (const e of g.ents.values()) {
      if (e.dead || e.owner !== p.pid) continue;
      if (e.kind === 'u') units.push(e); else if (e.kind === 'b') blds.push(e);
    }
    const workers = units.filter((u) => u.def.worker);
    const army = units.filter((u) => !u.def.worker);
    const done = (t) => blds.filter((b) => b.type === t && b.done);
    const all = (t) => blds.filter((b) => b.type === t);
    const halls = done('hall');
    const rich = p.gold > this.cfg.surplus;
    // Without a hall the AI rebuilds one; until then any building (or the workers) anchors the base,
    // so the army still defends and attacks.
    const anchor = halls[0] || all('hall')[0] || blds[0] || units[0];
    if (!anchor) return;
    const hall = anchor;
    const building = (t) => all(t).some((b) => !b.done);
    if (!all('hall').length && workers.length) this.expand(workers, anchor);

    // Economy: idle workers go to work at the nearest hall that still has gold, about 60 % on gold.
    const onGold = workers.filter((u) => u.order?.type === 'gather' && u.order.res === 'gold').length;
    const goldHalls = halls.map((h) => ({ h, mine: g.findMine(h.x, h.y, 20) })).filter((x) => x.mine);
    for (const w of workers) {
      if (w.order) continue;
      const ratio = p.gold > p.wood * 2 + 300 ? 0.4 : p.wood > p.gold * 2 + 300 ? 0.75 : 0.55;
      const wantGold = onGold < Math.max(3, workers.length * ratio);
      const near = goldHalls.slice().sort((a, b) => Math.hypot(a.h.x - w.x, a.h.y - w.y) - Math.hypot(b.h.x - w.x, b.h.y - w.y))[0];
      const base = near ? near.h : hall;
      const mine = near ? near.mine : null;
      if (wantGold && mine) this.cmd({ t: 'cmd', c: 'gather', ids: [w.id], target: mine.id });
      else {
        const tree = g.findTree(base.x, base.y, 16);
        if (tree >= 0) this.cmd({ t: 'cmd', c: 'gather', ids: [w.id], tree });
        else if (mine) this.cmd({ t: 'cmd', c: 'gather', ids: [w.id], target: mine.id });
      }
    }
    const workerCap = this.cfg.workers + Math.max(0, goldHalls.length - 1) * WORKERS_PER_HALL;
    for (const h of halls) if (workers.length < workerCap && h.queue.length < this.cfg.queue) { this.cmd({ t: 'train', id: h.id, u: 'worker' }); break; }

    // Expand before the gold at the own halls runs dry.
    const goldLeft = goldHalls.reduce((s, x) => s + x.mine.gold, 0);
    if (halls.length && halls.length < MAX_HALLS && !building('hall') && goldLeft < MINE_GOLD * EXPAND_AT && done('barracks').length) this.expand(workers, halls[0]);

    // Supply ahead of need.
    const queued = g.queuedSupply(p);
    if (p.supplyMax < 80 && p.supplyMax - queued < 5 && !building('farm')) this.build('farm', workers, hall);

    // Build order.
    if (workers.length >= 7 && all('barracks').length < 1 && !building('barracks')) this.build('barracks', workers, hall);
    else if (done('barracks').length && workers.length >= Math.min(10, this.cfg.workers) && g.time >= this.cfg.workshopAt && all('workshop').length < 1 && !building('workshop')) this.build('workshop', workers, hall);
    else if (done('barracks').length && all('barracks').length < this.cfg.barracks + (rich ? 1 : 0) && p.gold > 450 && !building('barracks')) this.build('barracks', workers, hall);
    else if (done('barracks').length && all('tower').length < this.cfg.tower && p.wood > 200 && !building('tower')) this.build('tower', workers, hall);

    // Upgrades come before more workshop units: a workshop with research due stops taking
    // units until its queue is empty, then researches as soon as it can pay.
    const wantUp = Object.keys(UPGRADES).filter((r) => p.up[r] < Math.min(UPGRADES[r].levels, this.cfg.upgrades + (rich ? 1 : 0)));
    const researching = (r) => done('workshop').some((w) => w.queue.some((it) => it.r === r));
    const holdWs = new Set();
    for (const ws of done('workshop')) {
      const r = wantUp.find((k) => !researching(k));
      if (!r || g.time < this.cfg.workshopAt + 60) continue;
      holdWs.add(ws.id);
      const cost = upgradeCost(r, p.up[r]);
      if (!ws.queue.length && p.gold >= cost.gold + 100 && p.wood >= cost.wood) this.cmd({ t: 'research', id: ws.id, r });
    }

    // Army production, paused once the next wave plus reserve is ready.
    const cap = Math.min(this.waveSize, this.cfg.waveMax) + this.cfg.reserve + (rich ? Math.min(this.cfg.grow, Math.floor((p.gold - this.cfg.surplus) / 150)) : 0);
    let queuedArmy = 0;
    for (const b of [...done('barracks'), ...done('workshop')]) queuedArmy += b.queue.length;
    for (const b of [...done('barracks'), ...done('workshop')]) {
      if (b.queue.length >= this.cfg.queue + (rich ? 1 : 0) || army.length + queuedArmy >= cap || holdWs.has(b.id)) continue;
      let role = null;
      for (let k = 0; k < this.cfg.mix.length; k++) {
        const r = this.cfg.mix[(this.mixI + k) % this.cfg.mix.length];
        if (b.def.trains.includes(r)) { role = r; this.mixI++; break; }
      }
      if (!role) role = b.def.trains[0];
      const def = UNITS[p.fac][role];
      if (g.canAfford(p, def.cost)) { this.cmd({ t: 'train', id: b.id, u: role }); queuedArmy++; }
    }

    this.repair(blds, workers);

    // Defence: enemy fighters near the base pull as many units home as they are worth.
    const defenders = this.defend(army, hall);
    if (defenders && defenders >= army.length) return;
    this.clearBlockers(army, halls);

    // Attack waves against the nearest surviving enemy base.
    const wave = Math.min(this.waveSize, this.cfg.waveMax);
    if (!this.attacking && army.length >= wave && g.time >= this.cfg.firstAttack && g.time >= this.nextWave) {
      this.attacking = true;
      this.waveSize += this.cfg.waveStep;
    }
    // Between waves the army takes neutral or enemy camps for their bonus.
    if (!this.attacking && army.length >= this.cfg.campArmy && g.time >= this.cfg.campFrom) {
      const camp = this.pickCamp(hall);
      const idle = army.filter((u) => !u.order);
      if (camp && idle.length >= Math.min(army.length, this.cfg.campArmy)) this.cmd({ t: 'cmd', c: 'amove', ids: idle.map((u) => u.id), x: camp.x, y: camp.y + 1.5 });
    }
    if (this.attacking) {
      if (army.length < Math.max(2, wave * 0.25)) { this.endWave(); return; }
      const target = this.pickTarget(hall);
      if (!target) { this.endWave(); return; }
      const idle = army.filter((u) => !u.order || (u.order.type === 'move' && !u.queue.length));
      if (idle.length) this.cmd({ t: 'cmd', c: 'amove', ids: idle.map((u) => u.id), x: target.x, y: target.y });
    }
  }

  // Sends the units nearest to the enemy units around the base, enough to outweigh them by half
  // again (a lone scout is met by one unit, not by the whole army). Returns how many were sent,
  // or 0 when nothing threatens the base.
  defend(army, hall) {
    const g = this.g, p = this.p;
    let power = 0, near = null, bd = Infinity;
    g.near(hall.x, hall.y, DEFEND_R + 3, (e) => {
      if (e.kind !== 'u' || e.dead || e.inside || !g.enemies(p.pid, e.owner) || !g.entVisibleTo(p.team, e)) return;
      const d = Math.hypot(e.x - hall.x, e.y - hall.y);
      if (d > DEFEND_R) return;
      power += worth(e.def);
      if (d < bd) { bd = d; near = e; }
    });
    if (!near || !army.length) return 0;
    const need = power * DEFEND_MARGIN;
    const sorted = army.slice().sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y));
    const ids = [];
    let have = 0;
    for (const u of sorted) {
      if (have >= need) break;
      ids.push(u.id);
      have += worth(u.def);
    }
    this.cmd({ t: 'cmd', c: 'amove', ids, x: near.x, y: near.y });
    return ids.length;
  }

  // Enemy buildings close to a mine of the own halls (sites above all) pen the miners in or block
  // the way to the gold: a few idle units tear them down.
  clearBlockers(army, halls) {
    const g = this.g, p = this.p;
    const idle = army.filter((u) => !u.order && u.def.dmg > 0);
    if (!idle.length) return;
    let best = null, bd = Infinity;
    for (const h of halls) {
      const m = g.findMine(h.x, h.y, 20);
      if (!m) continue;
      for (const e of g.ents.values()) {
        if (e.kind !== 'b' || e.dead || !g.enemies(p.pid, e.owner) || !g.entVisibleTo(p.team, e)) continue;
        const gap = Math.max(0, Math.max(e.tx - (m.tx + m.size), m.tx - (e.tx + e.size), e.ty - (m.ty + m.size), m.ty - (e.ty + e.size)));
        if (gap > BLOCK_GAP) continue;
        const d = Math.hypot(e.x - m.x, e.y - m.y);
        if (d < bd) { bd = d; best = e; }
      }
    }
    if (!best) return;
    idle.sort((a, b) => Math.hypot(a.x - best.x, a.y - best.y) - Math.hypot(b.x - best.x, b.y - best.y));
    this.cmd({ t: 'cmd', c: 'attack', ids: idle.slice(0, BLOCK_CREW).map((u) => u.id), target: best.id });
  }

  // Damaged buildings get up to two workers once the attackers are gone; they go back to
  // their resource afterwards.
  repair(blds, workers) {
    const g = this.g, p = this.p;
    if (p.gold < 60) return;
    for (const b of blds) {
      if (!b.done || b.hp > b.maxHp * 0.7) continue;
      const near = g.findEnemy({ x: b.x, y: b.y, owner: p.pid }, b.size / 2 + 6);
      if (near && near.kind === 'u') continue;
      const busy = workers.filter((w) => w.order?.type === 'repair' && w.order.target === b.id).length;
      if (busy >= 2) continue;
      const pool = workers.filter((w) => (!w.order || w.order.type === 'gather') && w.carry.amt === 0);
      if (!pool.length) return;
      pool.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
      for (const u of pool.slice(0, 2 - busy)) {
        const back = u.order?.type === 'gather' ? { ...u.order, phase: 'go' } : null;
        this.cmd({ t: 'cmd', c: 'repair', ids: [u.id], target: b.id });
        if (back && u.order?.type === 'repair') u.queue.push(back);
      }
    }
  }

  // New hall next to the richest free mine near the base (or anywhere when the base is gone).
  expand(workers, from) {
    const g = this.g, p = this.p;
    const def = BUILDINGS[p.fac].hall;
    if (!workers.length || !g.canAfford(p, def.cost)) return;
    const halls = [...g.ents.values()].filter((e) => e.kind === 'b' && !e.dead && e.type === 'hall');
    let best = null, bs = Infinity;
    for (const m of g.ents.values()) {
      if (m.kind !== 'm' || m.dead || m.gold < MINE_GOLD * 0.4) continue;
      if (halls.some((h) => Math.hypot(h.x - m.x, h.y - m.y) < 14)) continue;
      const enemy = g.findEnemy({ x: m.x, y: m.y, owner: p.pid }, 12);
      if (enemy && enemy.kind === 'b') continue;
      const d = Math.hypot(m.x - from.x, m.y - from.y);
      if (d < bs) { bs = d; best = m; }
    }
    if (!best) return;
    const s = def.size;
    let seen = false;
    for (let r = 6; r < 11; r++) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2 + p.slot;
        const tx = Math.round(best.x + Math.cos(ang) * r - s / 2), ty = Math.round(best.y + Math.sin(ang) * r - s / 2);
        if (!g.rectFree(tx - 1, ty - 1, s + 2)) continue;
        if (!g.canPlace(p, 'hall', tx, ty)) {
          if (!g.canPlace(p, 'hall', tx, ty, null)) continue;
          seen = true; // fine except for the fog
          continue;
        }
        const pool = workers.filter((w) => w.carry.amt === 0 && w.order?.type !== 'construct');
        const list = (pool.length ? pool : workers).slice().sort((u, v) => Math.hypot(u.x - tx, u.y - ty) - Math.hypot(v.x - tx, v.y - ty));
        this.cmd({ t: 'place', ids: [list[0].id], b: 'hall', tx, ty, q: false });
        return;
      }
    }
    // Sites only go up on explored ground: a worker goes to look at the mine first.
    if (seen) this.scout(best, workers);
  }

  scout(m, workers) {
    const g = this.g;
    const cur = this.scoutId ? g.ents.get(this.scoutId) : null;
    if (cur && !cur.dead && cur.order?.type === 'move') return;
    const pool = workers.filter((w) => w.carry.amt === 0 && w.order?.type !== 'construct');
    if (!pool.length) return;
    pool.sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
    this.scoutId = pool[0].id;
    this.cmd({ t: 'cmd', c: 'move', ids: [pool[0].id], x: m.x, y: m.y });
  }

  endWave() {
    this.attacking = false;
    this.nextWave = this.g.time + this.cfg.waveGap;
  }

  // Nearest camp not held by the own team, within reach of the base.
  pickCamp(hall) {
    let best = null, bd = this.g.size * 0.6;
    for (const c of this.g.camps) {
      if (c.team === this.p.team) continue;
      const d = Math.hypot(c.x - hall.x, c.y - hall.y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // Nearest enemy building the AI knows about: start positions are public knowledge.
  pickTarget(hall) {
    const g = this.g;
    let best = null, bd = Infinity;
    for (const e of g.ents.values()) {
      if (e.kind !== 'b' || e.dead || !g.enemies(this.p.pid, e.owner)) continue;
      const d = Math.hypot(e.x - hall.x, e.y - hall.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  build(type, workers, hall) {
    const g = this.g, p = this.p;
    const def = BUILDINGS[p.fac][type];
    if (!g.canAfford(p, def.cost)) return;
    const spot = this.findSpot(type, hall);
    if (!spot) return;
    const free = workers.filter((w) => w.order?.type === 'gather' && w.carry.amt === 0);
    const pool = free.length ? free : workers;
    if (!pool.length) return;
    pool.sort((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y));
    this.cmd({ t: 'place', ids: [pool[0].id], b: type, tx: spot.x, ty: spot.y, q: false });
    // Back to work afterwards.
    const u = pool[0];
    if (u.order?.type !== 'construct') return;
    if (u.lastRes?.mine !== undefined) u.queue.push({ type: 'gather', res: 'gold', mine: u.lastRes.mine, phase: 'go' });
    else if (u.lastRes?.tree !== undefined) u.queue.push({ type: 'gather', res: 'wood', tree: u.lastRes.tree, phase: 'go' });
  }

  // Free spot near the hall with a one-tile gap around it, off the hall-to-mine path.
  findSpot(type, hall) {
    const g = this.g, p = this.p;
    const s = BUILDINGS[p.fac][type].size;
    const mines = [...g.ents.values()].filter((e) => e.kind === 'm' && !e.dead && Math.hypot(e.x - hall.x, e.y - hall.y) < 14);
    const segDist = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    };
    const cx = Math.floor(hall.x), cy = Math.floor(hall.y);
    for (let r = 4; r < 16; r++) {
      const cands = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) cands.push([cx + dx, cy + dy]);
      // Deterministic but varied order.
      cands.sort((a, b) => ((a[0] * 31 + a[1] * 17 + p.slot) % 7) - ((b[0] * 31 + b[1] * 17 + p.slot) % 7));
      for (const [x, y] of cands) {
        const tx = x - Math.floor(s / 2), ty = y - Math.floor(s / 2);
        if (!g.rectFree(tx - 1, ty - 1, s + 2)) continue;
        if (!g.canPlace(p, type, tx, ty)) continue;
        const mx = tx + s / 2, my = ty + s / 2;
        if (mines.some((m) => segDist(mx, my, hall.x, hall.y, m.x, m.y) < 2.5 + s / 2)) continue;
        return { x: tx, y: ty };
      }
    }
    return null;
  }
}
