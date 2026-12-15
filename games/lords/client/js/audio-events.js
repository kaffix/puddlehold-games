// Game -> sound mapping. The Director turns world events and snapshot state changes into
// catalogue sounds, places them on screen (pan and gain by camera, muted in fog) and
// measures how hot the fighting near the camera is, which drives the music intensity.
import { UNITS, FACTION_LIST, ANIM_INSIDE, ANIM_BUILD } from '../shared/data.js';

const SPRITE_ROLE = {};
for (const f of FACTION_LIST) for (const [role, d] of Object.entries(UNITS[f])) SPRITE_ROLE[d.sprite] = role;

const rnd = (a, b) => a + Math.random() * (b - a);
const HEAT_ON = 3.5;
const HEAT_OFF = 1.2;
const HEAT_TAU = 5; // seconds
const HEAT_MAX = 12;
const REACH = 2.2; // tiles from a work site that count as "working there"

export class Director {
  constructor(se, hooks = {}) {
    this.se = se;
    this.hooks = hooks;
    this.world = null;
    this.renderer = null;
    this.heat = 0;
    this.battle = false;
    this.shells = [];
    this.ended = false;
    this.startedAt = 0;
    this.lastSnap = 0;
    se.spatial = (x, y) => this.spatial(x, y);
  }

  bind(world, renderer) {
    this.world = world;
    this.renderer = renderer;
  }

  // Called when the match initialises (first snapshot).
  begin() {
    this.heat = 0;
    this.battle = false;
    this.ended = false;
    this.shells = [];
    this.startedAt = performance.now();
    this.lastSnap = 0;
    this.lastSel = '';
    this.hooks.theme?.(this.world.myFac);
    this.hooks.intensity?.(0);
  }

  // ----- screen mapping -----

  // How far (in half-screens) a world point lies outside the visible area; 0 when on screen.
  outside(x, y) {
    const cam = this.renderer?.cam;
    if (!cam) return { nx: 0, ny: 0, out: 9 };
    const s = cam.toScreen(x, y);
    const nx = (s.x - cam.w / 2) / (cam.w / 2), ny = (s.y - cam.h / 2) / (cam.h / 2);
    return { nx, ny, out: Math.hypot(Math.max(0, Math.abs(nx) - 1), Math.max(0, Math.abs(ny) - 1)) };
  }

  spatial(x, y) {
    const w = this.world;
    if (!w?.ready || !this.renderer) return null;
    if (!w.visibleAt(x, y)) return null;
    const { nx, ny, out } = this.outside(x, y);
    if (out >= 0.6) return null;
    const inner = 1 - 0.35 * Math.min(1, Math.hypot(nx, ny) / 1.4);
    return { gain: inner * (1 - out / 0.6) ** 1.5, pan: Math.max(-0.85, Math.min(0.85, nx * 0.8)) };
  }

  heatAt(x, y, amount) {
    const o = this.outside(x, y);
    if (o.out < 0.8) this.heat += amount * (1 - o.out / 0.8);
  }

  // ----- helpers -----

  play(name, x, y, p, opts = {}) {
    return this.se.playSound(name, { x, y, p, ...opts });
  }

  // Faction of the nearest unit (optionally of a role) around a point, for flavouring sounds.
  facAt(x, y, role) {
    let best = null, bd = 6;
    for (const e of this.world.ents.values()) {
      if (e.kind !== 'u' || (role && e.role !== role)) continue;
      const d = Math.abs(e.x - x) + Math.abs(e.y - y);
      if (d < bd) { bd = d; best = e; }
    }
    return best?.fac || this.world.myFac || 'kingdom';
  }

  // ----- events -----

  onEvent(ev, now) {
    const w = this.world;
    if (!w?.ready || !this.se.running) return;
    const me = w.myPid;
    switch (ev.e) {
      case 'shot':
        if (ev.k === 'arrow') {
          this.play('bow', ev.x0, ev.y0, { fac: ev.tower ? w.myFac : this.facAt(ev.x0, ev.y0, 'archer') });
          this.play('arrowHit', ev.x1, ev.y1, {}, { delay: Math.min(1.5, ev.d || 0) });
          this.heatAt(ev.x1, ev.y1, 0.2);
        } else {
          const fac = this.facAt(ev.x0, ev.y0, 'siege');
          this.play(fac === 'shogunate' ? 'cannon' : 'catapult', ev.x0, ev.y0, {});
          this.shells.push({ x: ev.x1, y: ev.y1, fac, until: now + ((ev.d || 1) + 1) * 1000 });
          if (this.shells.length > 12) this.shells.shift();
        }
        break;
      case 'boom': {
        this.shells = this.shells.filter((s) => s.until > now);
        const i = this.shells.findIndex((s) => Math.hypot(s.x - ev.x, s.y - ev.y) < 2);
        const fac = i >= 0 ? this.shells.splice(i, 1)[0].fac : 'kingdom';
        this.play(fac === 'shogunate' ? 'boomBlast' : 'boomRock', ev.x, ev.y, {});
        this.heatAt(ev.x, ev.y, 1.5);
        break;
      }
      case 'melee':
        if (ev.k === 'siege') this.play('ram', ev.x, ev.y, {});
        else if (ev.k === 'worker') this.play('whack', ev.x, ev.y, {});
        else this.play('sword', ev.x, ev.y, { fac: this.facAt(ev.x, ev.y, ev.k) });
        this.heatAt(ev.x, ev.y, 0.15);
        break;
      case 'heal': this.play('heal', ev.x, ev.y, {}); break;
      case 'die':
        this.play('die', ev.x, ev.y, { role: SPRITE_ROLE[ev.s] || 'footman', fac: w.facOfSlot(ev.sl) });
        this.heatAt(ev.x, ev.y, 1.2);
        break;
      case 'bdie':
        this.play('bdie', ev.x, ev.y, { size: ev.size }, { prio: 2 });
        this.heatAt(ev.x, ev.y, 2);
        break;
      case 'alert':
        this.se.playSound('alert', { global: true });
        this.heat += 4;
        break;
      case 'err': this.se.playSound('error', { global: true, p: { kind: ev.k } }); break;
      case 'built': this.se.playSound('built', { global: true, p: { fac: w.myFac } }); break;
      case 'trained': this.se.playSound('trained', { global: true, vol: 0.8, p: { fac: w.myFac } }); break;
      case 'researched': this.se.playSound('researched', { global: true }); break;
      case 'found': this.se.playSound('treasure', { global: true }); break;
      case 'campwon': this.se.playSound('campWon', { global: true }); break;
      case 'camplost': this.se.playSound('campLost', { global: true }); break;
      case 'defeat':
        if (ev.who === me) this.finish(false);
        break;
      case 'over': {
        const mine = w.me;
        this.finish(!!mine && mine.alive && ev.team === mine.team);
        break;
      }
      default: break;
    }
  }

  finish(win) {
    if (this.ended) return;
    this.ended = true;
    this.se.playSound(win ? 'victory' : 'defeat', { global: true, p: { fac: this.world.myFac } });
    this.hooks.theme?.(null);
  }

  // ----- bark API (called from input.js) -----

  // kind: sel | move | attack | work. `units` are client entities; the jingle comes from one of them.
  bark(kind, units) {
    if (!units.length || performance.now() - this.startedAt < 2000) return;
    const rank = { siege: 5, knight: 4, footman: 3, archer: 2, healer: 1, worker: 0 };
    let u = units[Math.floor(Math.random() * units.length)];
    // Mixed groups answer with their heaviest member more often.
    if (units.length > 1 && Math.random() < 0.5) u = units.reduce((a, b) => (rank[b.role] > rank[a.role] ? b : a));
    const name = { sel: 'sel', move: 'ackMove', attack: 'ackAttack', work: 'ackWork' }[kind];
    this.se.playSound(name, { global: true, p: { fac: u.fac, role: u.role } });
  }

  selectSound(ents) {
    const units = ents.filter((e) => e.kind === 'u' && e.own);
    const key = ents.map((e) => e.id).sort().join(',');
    if (key === this.lastSel && performance.now() - (this.lastSelAt || 0) < 1500) return;
    this.lastSel = key;
    this.lastSelAt = performance.now();
    if (units.length) this.bark('sel', units);
    else if (ents[0]?.kind === 'b' && ents[0].own && performance.now() - this.startedAt > 2000) {
      this.se.playSound('selBuilding', { global: true, p: { big: ents[0].size > 3 } });
    }
  }

  // ----- snapshot-derived sounds -----

  nearRect(x, y, r) {
    const dx = Math.max(r.x0 - x, 0, x - r.x1), dy = Math.max(r.y0 - y, 0, y - r.y1);
    return Math.hypot(dx, dy) < REACH;
  }

  onSnapshot(now) {
    const w = this.world;
    if (!w?.ready || !this.se.running) return;
    const first = !this.lastSnap;
    const dt = first ? 0.1 : Math.min(1, (now - this.lastSnap) / 1000);
    this.lastSnap = now;
    const cons = [];
    for (const e of w.ents.values()) {
      if (e.kind !== 'b' || e.ghost) continue;
      if (!e.aud) {
        e.aud = { builders: 0, next: 0 };
        // A fresh construction site (not one that merely came into view).
        if (!first && e.progress < 0.12) this.play('place', e.x, e.y, {}, { vol: e.own ? 1 : 0.7 });
      }
      e.aud.builders = 0;
      if (!e.done) cons.push(e);
    }
    let fighters = 0;
    for (const e of w.ents.values()) {
      if (e.kind !== 'u') continue;
      const st = e.aud || (e.aud = { carry: e.carry, next: now + rnd(0, 700) });
      const x = e.rx ?? e.x, y = e.ry ?? e.y;
      const vol = e.own ? 1 : 0.6;
      if (e.carry !== st.carry) {
        if (st.carry && !e.carry && !first) this.play(st.carry === 1 ? 'dropGold' : 'dropWood', x, y, {}, { vol });
        st.carry = e.carry;
      }
      if (e.anim === 2 && !e.def.healer && this.outside(x, y).out < 0.3) fighters++;
      if (e.anim !== 3 && e.anim !== ANIM_BUILD && e.anim !== ANIM_INSIDE) continue;
      const site = cons.find((b) => this.nearRect(x, y, { x0: b.tx, y0: b.ty, x1: b.tx + b.size, y1: b.ty + b.size }));
      if (site) { site.aud.builders++; continue; }
      if (now < st.next) continue;
      let mine = false;
      for (const m of w.mines.values()) {
        if (!m.empty && this.nearRect(x, y, { x0: m.tx, y0: m.ty, x1: m.tx + m.size, y1: m.ty + m.size })) { mine = true; break; }
      }
      this.play(mine ? 'mine' : 'chop', x, y, {}, { vol });
      st.next = now + (mine ? rnd(800, 1300) : rnd(750, 1200));
    }
    for (const b of cons) {
      if (!b.aud.builders || now < b.aud.next) continue;
      this.play('hammer', b.x, b.y, {}, { vol: b.own ? 1 : 0.7 });
      b.aud.next = now + rnd(420, 680) / Math.sqrt(Math.min(4, b.aud.builders));
    }
    this.tickHeat(dt, fighters);
  }

  tickHeat(dt, fighters) {
    // Capped so a long brawl calms down within ~12 s of the last blow.
    this.heat = Math.min(HEAT_MAX, this.heat * Math.exp(-dt / HEAT_TAU) + fighters * 0.02);
    if (!this.battle && this.heat >= HEAT_ON) this.battle = true;
    else if (this.battle && this.heat < HEAT_OFF) this.battle = false;
    this.hooks.intensity?.(this.battle ? 1 : 0);
  }
}
