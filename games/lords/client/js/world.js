// Client view of the battle: the map rebuilt from the seed, entities from snapshots with
// interpolation, own fog of war (explored / visible), remembered enemy buildings, effects.
import { generateMap, MINE_SIZE, CAMP_SIZE, T } from '../shared/map.js';
import { computeVision } from '../shared/vision.js';
import { siteAllowed, RADIUS } from '../shared/game.js';
import { UNITS, BUILDINGS, COLORS, CREEPS, NEUTRAL_SLOT, TICK } from '../shared/data.js';
import { gameBegin, gameEvent, gameSnapshot } from './audio.js';

// Corpses keep the draw scale of the unit that died.
const CORPSE_SCALE = Object.fromEntries([...Object.values(CREEPS), ...Object.values(UNITS).flatMap((f) => Object.values(f))].map((d) => [d.sprite, d.scale || 1]));

export class World {
  constructor() {
    this.ready = false;
    this.ents = new Map();
    this.effects = [];
    this.corpses = [];
    this.ruins = [];
    this.players = new Map();
    this.snapAt = 0;
    this.interval = 0.1;
    this.lastAlert = null;
  }

  init(info) {
    this.map = generateMap(info.seed, info.n, info.map);
    this.size = this.map.size;
    this.mySlot = info.slot;
    this.myFac = info.fac;
    this.start = info.start;
    const N = this.size * this.size;
    this.treeAlive = new Uint8Array(this.map.trees.length).fill(1);
    this.treeAt = new Int32Array(N).fill(-1);
    this.map.trees.forEach(([x, y], i) => { this.treeAt[y * this.size + x] = i; });
    this.vis = new Uint8Array(N);
    this.explored = new Uint8Array(N);
    this.mines = new Map();
    for (const m of this.map.mines) {
      // Ids are assigned by the host in order, mines first.
      this.mines.set(this.mines.size + 1, { id: this.mines.size + 1, kind: 'm', tx: m.x, ty: m.y, size: MINE_SIZE, x: m.x + MINE_SIZE / 2, y: m.y + MINE_SIZE / 2, gold: 1, seen: false });
    }
    // Camps and chests are known from the seed; their state arrives while they are in sight.
    this.camps = new Map();
    this.map.camps.forEach((c, i) => this.camps.set(i, {
      id: `c${i}`, kind: 'c', tx: c.x, ty: c.y, size: CAMP_SIZE, x: c.x + CAMP_SIZE / 2, y: c.y + CAMP_SIZE / 2,
      bonus: c.b, slot: -1, capSlot: -1, prog: 0, guards: 3, seen: false,
    }));
    this.treasures = new Map();
    this.map.treasures.forEach((t, i) => this.treasures.set(i, { id: `t${i}`, n: i, kind: 't', x: t.x, y: t.y, k: t.k, amt: t.amt, taken: false }));
    this.ready = true;
    this.fogVersion = 0;
    // The menu backdrop reuses this world without starting match audio.
    if (!info.preview) gameBegin();
  }

  colorOf(slot) {
    return COLORS[slot] || '#999';
  }

  player(pid) { return this.players.get(pid); }

  get me() { return this.players.get(this.myPid); }

  isAllySlot(slot) {
    const me = this.me;
    if (!me) return false;
    for (const p of this.players.values()) if (p.slot === slot) return p.team === me.team;
    return false;
  }

  facOfSlot(slot) {
    for (const p of this.players.values()) if (p.slot === slot) return p.fac;
    return 'kingdom';
  }

  apply(snap, now) {
    if (snap.init) this.init(snap.init);
    if (!this.ready) return;
    const dt = (now - this.snapAt) / 1000;
    if (this.snapAt && dt > 0.01 && dt < 1) this.interval = this.interval * 0.8 + dt * 0.2;
    this.snapAt = now;
    // Host timers tick around the 20 Hz sim step, so a snapshot may carry no step or two.
    const advanced = !(snap.time <= this.time);
    this.time = snap.time;
    const rt = this.rt ?? snap.time;
    this.phase = snap.phase;
    this.res = snap.me;
    this.result = snap.result || null;
    if (snap.st) this.stats = snap.st;
    if (snap.pl) {
      this.players.clear();
      for (const [pid, slot, name, fac, team, alive, ai] of snap.pl) this.players.set(pid, { pid, slot, name, fac, team, alive: !!alive, ai: !!ai });
    }
    if (snap.tg) for (const i of snap.tg) this.treeAlive[i] = 0;
    if (snap.ru) for (const [id, tx, ty, size, type, fac, slot] of snap.ru) {
      if (!this.ruins.some((r) => r.id === id)) this.ruins.push({ id, kind: 'ruin', slot, tx, ty, size, type, fac, x: tx + size / 2, y: ty + size / 2, own: slot === this.mySlot });
    }
    if (snap.tr) for (const i of snap.tr) { const t = this.treasures.get(i); if (t) t.taken = true; }
    if (snap.c) for (const [id, slot, capSlot, prog, guards] of snap.c) {
      const c = this.camps.get(id);
      if (c) Object.assign(c, { slot, capSlot, prog, guards });
    }
    this.bonus = snap.me?.b || null;
    // Units and buildings.
    const seen = new Set();
    for (const r of snap.u) {
      const [id, slot, role, x, y, hp, anim, face, carry, order] = r;
      seen.add(id);
      let e = this.ents.get(id);
      const creep = slot === NEUTRAL_SLOT;
      const fac = creep ? null : this.facOfSlot(slot);
      if (!e) {
        e = { id, kind: 'u', slot, role, fac, creep, def: creep ? CREEPS[role] : UNITS[fac][role], px: x, py: y, x, y, rx: x, ry: y, pt: rt, t: snap.time, animStart: now };
        this.ents.set(id, e);
      }
      // Each move runs from where the unit is drawn now to the new position at its sim time.
      if (advanced) { e.px = e.rx; e.py = e.ry; e.pt = rt; e.t = snap.time; }
      e.x = x; e.y = y;
      if (e.anim !== anim) e.animStart = now;
      e.hp = hp; e.anim = anim; e.face = face; e.carry = carry; e.order = order;
      e.own = slot === this.mySlot;
      e.ally = this.isAllySlot(slot);
    }
    for (const r of snap.b) {
      const [id, slot, type, tx, ty, hp, prog, queue, rally] = r;
      seen.add(id);
      let e = this.ents.get(id);
      const fac = this.facOfSlot(slot);
      if (!e) {
        const def = BUILDINGS[fac][type];
        e = { id, kind: 'b', slot, type, fac, def, tx, ty, size: def.size, x: tx + def.size / 2, y: ty + def.size / 2, rx: tx + def.size / 2, ry: ty + def.size / 2 };
        this.ents.set(id, e);
      }
      e.hp = hp; e.done = prog >= 1; e.progress = prog; e.queue = queue || []; e.rally = rally || null; e.ghost = false;
      e.own = slot === this.mySlot;
      e.ally = this.isAllySlot(slot);
    }
    for (const [id, e] of this.ents) {
      if (seen.has(id)) continue;
      if (e.kind === 'b' && !e.ally && !e.dead) { e.ghost = true; continue; }
      this.ents.delete(id);
    }
    // Mines: known positions; gold amounts while visible.
    const mineSeen = new Set();
    for (const [id, tx, ty, gold] of snap.m) {
      mineSeen.add(id);
      let m = this.mines.get(id);
      if (!m) { m = { id, kind: 'm', tx, ty, size: MINE_SIZE, x: tx + MINE_SIZE / 2, y: ty + MINE_SIZE / 2 }; this.mines.set(id, m); }
      m.gold = gold;
    }
    for (const [id, m] of this.mines) {
      if (mineSeen.has(id) || m.empty) continue;
      // Caves in on screen when it runs dry in sight; found empty later it is simply rubble.
      if (this.visibleAt(m.x, m.y)) m.emptyAt = now;
      m.gold = 0;
      m.empty = true;
    }
    this.updateVision();
    // Ghost buildings disappear once their ground is seen empty.
    for (const [id, e] of this.ents) {
      if (e.kind === 'b' && e.ghost && this.rectVisible(e)) this.ents.delete(id);
    }
    if (snap.ev) for (const ev of snap.ev) this.event(ev, now);
    gameSnapshot(now);
  }

  rectVisible(e) {
    for (let y = e.ty; y < e.ty + e.size; y++) for (let x = e.tx; x < e.tx + e.size; x++) if (this.vis[y * this.size + x]) return true;
    return false;
  }

  updateVision() {
    const me = this.me;
    const full = !me || !me.alive || this.phase === 'over';
    if (full) { this.vis.fill(1); this.explored.fill(1); this.fogVersion++; return; }
    const src = [];
    for (const e of this.ents.values()) {
      if (!e.ally || e.ghost) continue;
      // Like the host: a site nobody has worked on yet sees nothing (LOR-05).
      if (e.kind === 'b' && !e.done && !(e.progress > 0)) continue;
      if (e.kind === 'u') src.push({ x: e.x, y: e.y, sight: e.def.sight });
      else src.push({ x: e.x, y: e.y, sight: (e.done ? e.def.sight : 3) + e.size / 2 });
    }
    computeVision(this.size, src, this.vis);
    for (let i = 0; i < this.vis.length; i++) if (this.vis[i]) this.explored[i] = 1;
    for (const m of this.mines.values()) if (this.explored[Math.floor(m.y) * this.size + Math.floor(m.x)]) m.seen = true;
    for (const c of this.camps.values()) if (this.explored[Math.floor(c.y) * this.size + Math.floor(c.x)]) c.seen = true;
    this.fogVersion++;
  }

  visibleAt(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return false;
    return this.vis[ty * this.size + tx] === 1;
  }

  exploredAt(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return false;
    return this.explored[ty * this.size + tx] === 1;
  }

  // Interpolated render positions. They follow a render clock in sim time that trails the newest
  // snapshot by about one snapshot interval, so units walk at sim speed even when snapshots
  // arrive unevenly or carry an uneven number of sim steps.
  interpolate(now) {
    const dt = this.frameAt ? Math.min(0.25, (now - this.frameAt) / 1000) : 0;
    this.frameAt = now;
    const target = this.time - Math.min(0.5, this.interval + TICK);
    if (this.rt === undefined || Math.abs(target - this.rt) > 0.5) this.rt = target;
    else this.rt = Math.min(this.time, this.rt + dt + (target - this.rt) * Math.min(1, dt * 2));
    for (const e of this.ents.values()) {
      if (e.kind !== 'u') continue;
      const span = e.t - e.pt;
      const k = span > 1e-6 ? Math.max(0, Math.min(1, (this.rt - e.pt) / span)) : 1;
      e.rx = e.px + (e.x - e.px) * k;
      e.ry = e.py + (e.y - e.py) * k;
      if (Math.abs(e.x - e.px) > 3 || Math.abs(e.y - e.py) > 3) { e.rx = e.x; e.ry = e.y; }
    }
  }

  event(ev, now) {
    const fx = (k, x, y, dur, extra = {}) => this.effects.push({ k, x, y, t0: now, dur: dur * 1000, ...extra });
    switch (ev.e) {
      case 'shot': fx(ev.k, ev.x1, ev.y1, ev.d, { x0: ev.x0, y0: ev.y0 }); break;
      case 'boom': fx('boom', ev.x, ev.y, 0.5); break;
      case 'heal': fx('heal', ev.x, ev.y, 0.5); break;
      case 'melee': if (Math.random() < 0.35) fx('hit', ev.x, ev.y, 0.3); break;
      case 'die': this.corpses.push({ s: ev.s, x: ev.x, y: ev.y, face: ev.f, slot: ev.sl, t0: now, sc: CORPSE_SCALE[ev.s] || 1 }); break;
      case 'bdie': fx('boom', ev.x, ev.y, 0.8, { big: ev.size }); break;
      case 'loot': fx('loot', ev.x, ev.y, 1.4, { k2: ev.k, amt: ev.amt }); break;
      case 'camp': fx('camp', ev.x, ev.y, 1.0); break;
      case 'alert':
        this.lastAlert = { x: ev.x, y: ev.y, t: now };
        // An attack inside the camera view needs no warning; Space still jumps to it.
        if (this.inView?.(ev.x, ev.y)) return;
        break;
      default: break;
    }
    gameEvent(ev, now);
    this.onEvent?.(ev);
  }

  // Site free to build on as far as this client knows; the host checks again. siteAllowed is the
  // host's own rule for border, explored ground, camps and the free ring around mines (LOR-05).
  buildable(type, tx, ty, size) {
    const mines = [...this.mines.values()].filter((m) => !m.empty);
    if (!siteAllowed({ size: this.size, explored: this.explored, mines, camps: [...this.camps.values()] }, type, size, tx, ty)) return false;
    for (let y = ty; y < ty + size; y++) {
      for (let x = tx; x < tx + size; x++) {
        if (!this.tileFree(x, y)) return false;
      }
    }
    // Other players' units on the spot (allies and creeps too) block it; own units step aside.
    for (const e of this.ents.values()) {
      if (e.kind !== 'u' || e.own) continue;
      const r = e.creep ? 0.45 : RADIUS[e.role] || 0.3;
      if (e.x + r > tx && e.x - r < tx + size && e.y + r > ty && e.y - r < ty + size) return false;
    }
    return true;
  }

  tileFree(x, y) {
    const i = y * this.size + x;
    if (!this.explored[i]) return false;
    if (this.map.terrain[i] === T.WATER) return false;
    const ti = this.treeAt[i];
    if (ti >= 0 && this.treeAlive[ti]) return false;
    for (const c of this.camps.values()) if (Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) < 4.5) return false;
    for (const m of this.mines.values()) if (!m.empty && x >= m.tx && x < m.tx + m.size && y >= m.ty && y < m.ty + m.size) return false;
    for (const e of this.ents.values()) if (e.kind === 'b' && x >= e.tx && x < e.tx + e.size && y >= e.ty && y < e.ty + e.size) return false;
    return true;
  }
}
