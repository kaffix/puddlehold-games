// Client-side mirror of the last snapshot with smoothed positions for rendering.
import { TYPE_LIST, HEROES, CREEPS } from '../shared/data.js';
import { walkStride } from './stride.js';
import { FLAG, TICK } from '../shared/game.js';

// Walk cycle by ground covered (HerpDerp v6, from Raid): one cycle per half second at the figure's
// normal speed, so slowed or hasted figures step slower or faster instead of sliding their feet.
// Against a wall the legs keep going slowly; a dash cannot spin them faster than twice the rate.
export function stride(e, moved, dt) {
  return walkStride(e.walkP, moved, dt, (HEROES[e.type] || CREEPS[e.type])?.speed || 3);
}

export class ClientState {
  constructor() {
    this.ents = new Map();
    this.snap = null;
    this.me = null;
    // Sim time of the newest snapshot, the smoothed interval between snapshots and the render
    // clock (in sim time) the units are drawn at.
    this.time = 0;
    this.interval = 1 / 15;
    this.snapAt = 0;
    this.rt = undefined;
    this.frameAt = 0;
  }

  apply(snap) {
    this.snap = snap;
    this.me = snap.me;
    const now = performance.now();
    const dt = (now - this.snapAt) / 1000;
    if (this.snapAt && dt > 0.01 && dt < 1) this.interval = this.interval * 0.8 + dt * 0.2;
    this.snapAt = now;
    // Snapshots are sent on a timer around the sim step, so one may carry no step or two.
    // A new host after migration restarts from a save a few seconds back: treat that as a step too.
    const advanced = !(snap.tm <= this.time) || snap.tm < this.time - 0.5;
    this.time = snap.tm;
    const rt = this.rt ?? snap.tm;
    const seen = new Set();
    for (const [id, ti, team, x10, y10, hp, flags, slot, side] of snap.u) {
      const x = x10 / 10, y = y10 / 10;
      let e = this.ents.get(id);
      if (!e) {
        e = { id, x, y, tx: x, ty: y, fx: x, fy: y, ft: rt, tt: snap.tm, walkT: Math.random() * 4, walkP: Math.random(), atkT: 0, born: now };
        this.ents.set(id, e);
      }
      // Teleports and respawns snap instead of gliding across the map.
      if (Math.hypot(x - e.tx, y - e.ty) > 6) { e.x = x; e.y = y; e.fx = x; e.fy = y; e.jumped = true; }
      // Each move runs from where the unit is drawn now to the new position at its sim time.
      if (advanced) { e.fx = e.x; e.fy = e.y; e.ft = rt; e.tt = snap.tm; }
      e.tx = x; e.ty = y;
      e.type = TYPE_LIST[ti];
      e.team = team;
      e.side = side;
      // A drop in health plays the hit pose, at most once per 0.8 s so a swarmed unit keeps moving.
      if (e.hp !== undefined && hp / 1000 < e.hp - 0.002 && !(e.hitCd > 0)) { e.hitT = 0.25; e.hitCd = 0.8; }
      e.hp = hp / 1000;
      e.flags = flags;
      e.slot = slot;
      seen.add(id);
    }
    for (const id of this.ents.keys()) if (!seen.has(id)) this.ents.delete(id);
  }

  // Units follow a render clock in sim time that trails the newest snapshot by about one
  // snapshot interval, so they walk at sim speed even when snapshots arrive unevenly or carry
  // an uneven number of sim steps. Easing towards the newest position instead made walking
  // speed swing with every snapshot.
  update(dt) {
    const now = performance.now();
    const ft = this.frameAt ? Math.min(0.25, (now - this.frameAt) / 1000) : 0;
    this.frameAt = now;
    const target = this.time - Math.min(0.5, this.interval + TICK);
    if (this.rt === undefined || Math.abs(target - this.rt) > 0.5) this.rt = target;
    else this.rt = Math.min(this.time, this.rt + ft + (target - this.rt) * Math.min(1, ft * 2));
    for (const e of this.ents.values()) {
      const span = e.tt - e.ft;
      const k = span > 1e-6 ? Math.max(0, Math.min(1, (this.rt - e.ft) / span)) : 1;
      const px = e.x, py = e.y;
      e.x = e.fx + (e.tx - e.fx) * k;
      e.y = e.fy + (e.ty - e.fy) * k;
      if (e.flags & FLAG.MOVE) { e.walkT += dt; e.walkP = stride(e, Math.hypot(e.x - px, e.y - py), dt); }
      e.atkT = e.flags & FLAG.ATTACK ? e.atkT + dt : 0;
      for (const k of ['hitT', 'hitCd', 'castT', 'ultT', 'specialT']) if (e[k] > 0) e[k] -= dt;
    }
  }

  myHero() {
    return this.me ? this.ents.get(this.me.id) : null;
  }
}
