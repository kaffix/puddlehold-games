// What a guest sees: the host's snapshots, shaped like a Game so the renderer and HUD read it
// the same way. Snapshots arrive unevenly over the network, so figures are not drawn at the
// newest one: the view keeps the last second of snapshots and draws enemies and other heroes
// a little in the past (about one snapshot gap plus jitter), between the two snapshots around
// that moment on the host's clock. Projectiles, vials, warnings and coins keep moving in between.
import { WEAPONS, scoreParts } from '../shared/data.js';

const HIST_MAX = 16;
const SNAP_DIST2 = 9; // farther than 3 tiles between two snapshots: a jump, not a walk
const EXTRAP_MAX = 0.2; // seconds a figure walks on when snapshots stay away

// What a guest does when the room closes under it (SV-14), as a pure decision:
// 'silent' = to the menu without reporting the night (it goes on in another tab),
// 'menu' = to the menu (no night here), 'end' = the end screen with the known outcome,
// 'cut' = the end screen with what was reached of a night nobody finished.
export function afterRoomClosed(key, view, endSummary) {
  if (key === 'err.elsewhere') return 'silent';
  if (!view || (key !== 'err.hostLeft' && key !== 'err.crash')) return 'menu';
  if (endSummary || view.result === 'win' || view.result === 'loss') return 'end';
  return 'cut';
}

export class GuestView {
  constructor(pid) {
    this.pid = pid;
    this.t = 0;
    this.kills = 0;
    this.bosses = 0;
    this.bossT = [];
    this.result = null;
    this.players = [];
    this.enemies = [];
    this.gems = [];
    this.shots = [];
    this.hostile = [];
    this.lobs = [];
    this.zones = [];
    this.pickups = [];
    this.events = [];
    this.hist = []; // [{ t: host time, pos: Map key -> [x, y] }], oldest first
    this.offset = null; // host time minus local time, smoothed
    this.jitter = 0.02; // mean deviation of arrival from that clock
    this.gap = 1 / 12; // host time between snapshots, smoothed
    this.local = null; // own hero position, moved here and not by snapshots
  }

  player(id) { return this.players.find((p) => p.id === id) || null; }

  // The night as far as this guest saw it, shaped like Game.summary(): for the end screen when
  // the host vanished (SV-14). A guest knows only its own kills and damage (null = not known).
  summary() {
    const seconds = Math.floor(this.t);
    const win = this.result === 'win';
    // a lost night with heroes still standing ran out of time (the host sends that flag only with its own summary)
    const timeUp = this.result === 'loss' && this.players.some((p) => p.alive && !p.gone);
    const parts = scoreParts({ kills: this.kills, seconds, bosses: this.bosses, win, bossT: this.bossT });
    return {
      seconds, kills: this.kills, bosses: this.bosses, win, timeUp, bossT: [...this.bossT],
      score: parts.total, parts,
      players: this.players.map((p) => ({
        id: p.id, slot: p.slot, name: p.name, hero: p.hero, level: p.level,
        kills: p.id === this.pid ? p.kills : null, dmg: null, taken: null,
        evo: p.weapons.filter((w) => w.evo).length, alive: p.alive, gone: p.gone,
      })),
    };
  }

  // Positions are set per frame in advance(), so the renderer has nothing left to blend.
  alpha() { return 1; }

  // How far behind the host's clock figures are drawn: enough that the next snapshot is
  // nearly always there already.
  delay() { return Math.min(0.4, Math.max(0.06, this.gap + 2.5 * this.jitter + 0.015)); }

  renderTime(now = performance.now()) {
    return this.offset === null ? this.t : now / 1000 + this.offset - this.delay();
  }

  apply(s, now = performance.now()) {
    const sample = s.t - now / 1000;
    const last = this.hist[this.hist.length - 1];
    if (this.offset === null || Math.abs(sample - this.offset) > 1 || (last && s.t < last.t)) {
      // first snapshot, a new night or a long stall: start the clock over
      this.offset = sample;
      this.hist = [];
    } else {
      const dev = sample - this.offset;
      this.offset += dev * 0.08;
      this.jitter += (Math.abs(dev) - this.jitter) * 0.08;
      if (last && s.t > last.t) this.gap += (Math.min(0.5, s.t - last.t) - this.gap) * 0.2;
    }
    // Keep each figure's object across snapshots: the renderer ties walk phase and hit pose to it.
    const keep = (prev, next, same) => {
      const old = new Map(prev.map((e) => [e.id, e]));
      return next.map((e) => {
        const o = old.get(e.id);
        if (!o || !same(o, e)) return e;
        for (const k of Object.keys(o)) if (!(k in e)) delete o[k];
        return Object.assign(o, e);
      });
    };
    this.enemies = keep(this.enemies, s.enemies, (a, b) => a.type === b.type);
    this.players = keep(this.players, s.players, () => true);
    if (!last || s.t > last.t) {
      const pos = new Map();
      for (const e of this.enemies) pos.set(e.id, [e.x, e.y]);
      for (const p of this.players) pos.set(`p:${p.id}`, [p.x, p.y]);
      this.hist.push({ t: s.t, pos });
      if (this.hist.length > HIST_MAX) this.hist.shift();
    }
    this.t = s.t;
    this.kills = s.kills;
    this.bosses = s.bosses | 0;
    this.bossT = Array.isArray(s.bossT) ? s.bossT : [];
    this.result = s.result;
    this.gems = s.gems;
    this.shots = s.shots;
    this.hostile = s.hostile;
    this.lobs = s.lobs;
    this.zones = s.zones;
    this.pickups = s.pickups;
    this.events.push(...s.events);
    if (this.events.length > 2000) this.events.splice(0, this.events.length - 2000);
    const me = this.player(this.pid);
    if (me) {
      // Rising at the grave (new seq) or a large gap (lag, host moved us): take the host's position.
      if (!this.local || me.seq !== this.seq || (me.x - this.local.x) ** 2 + (me.y - this.local.y) ** 2 > 9) this.local = { x: me.x, y: me.y };
      this.seq = me.seq;
      this.placeLocal(me);
    }
    this.place(now);
  }

  placeLocal(me) {
    me.x = me.px = this.local.x;
    me.y = me.py = this.local.y;
  }

  // Where a figure stood at host time rt, from the snapshots around it.
  posAt(key, rt, i) {
    const h = this.hist;
    const a = i >= 0 ? h[i].pos.get(key) : null;
    const b = i + 1 < h.length ? h[i + 1].pos.get(key) : null;
    if (a && b) {
      if ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 > SNAP_DIST2) return b;
      const k = (rt - h[i].t) / (h[i + 1].t - h[i].t);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
    if (b) return b; // came into view (or was born) after rt
    if (!a) return null;
    if (i === h.length - 1 && i > 0) {
      // the next snapshot is late: walk on along the last step for a moment
      const p = h[i - 1].pos.get(key);
      const span = h[i].t - h[i - 1].t;
      if (p && span > 0 && (a[0] - p[0]) ** 2 + (a[1] - p[1]) ** 2 <= SNAP_DIST2) {
        const k = Math.min(rt - h[i].t, EXTRAP_MAX) / span;
        return [a[0] + (a[0] - p[0]) * k, a[1] + (a[1] - p[1]) * k];
      }
    }
    return a;
  }

  // Puts enemies and other heroes where they stood at the render time.
  place(now = performance.now()) {
    const h = this.hist;
    if (!h.length) return;
    const rt = this.result ? h[h.length - 1].t : this.renderTime(now);
    let i = h.length - 1;
    while (i >= 0 && h[i].t > rt) i--;
    const set = (e, key) => {
      const p = this.posAt(key, rt, i);
      if (!p) return;
      e.x = e.px = p[0];
      e.y = e.py = p[1];
    };
    for (const e of this.enemies) set(e, e.id);
    for (const p of this.players) if (p.id !== this.pid) set(p, `p:${p.id}`);
  }

  // Moves the own hero from the stick and keeps short-lived things moving between snapshots.
  advance(dt, inp, now = performance.now()) {
    const me = this.player(this.pid);
    if (me && this.local && (me.alive || me.ghost) && !this.result) {
      this.local.x += inp.mx * me.s.speed * dt;
      this.local.y += inp.my * me.s.speed * dt;
      me.moving = inp.mx !== 0 || inp.my !== 0;
      if (me.moving) { me.fx = inp.mx; me.fy = inp.my; }
      this.placeLocal(me);
    }
    this.place(now);
    if (this.result) return;
    for (const s of this.shots) { s.x += s.vx * dt; s.y += s.vy * dt; }
    for (const h of this.hostile) { h.x += h.vx * dt; h.y += h.vy * dt; }
    for (const l of this.lobs) l.t = Math.min(l.dur, l.t + dt);
    for (const z of this.zones) z.t = Math.max(0, z.t - dt);
    for (const p of this.players) {
      for (const w of p.weapons) if (WEAPONS[w.key]?.kind === 'orbit') w.ang += WEAPONS[w.key].spin * dt;
    }
  }
}
