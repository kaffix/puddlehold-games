// Mouse and keyboard: selection (click, box, double click, control groups), smart right click,
// targeted commands (attack-move, move, gather), building placement, camera scrolling and zoom.
import { ZOOMS } from './render.js';
import { BUILDINGS } from '../shared/data.js';
import { bindGame, bark, selectSound } from './audio.js';

const EDGE = 12;
const SCROLL = 1100; // screen px per second

export class Input {
  constructor({ canvas, renderer, world, ui, send, hud }) {
    Object.assign(this, { canvas, renderer, world, ui, send, hud });
    this.mouse = { x: 0, y: 0, in: false };
    this.keys = new Set();
    this.lastClick = { t: 0, id: 0 };
    this.lastGroup = { t: 0, n: -1 };
    this.pan = null;
    bindGame(world, renderer);
    canvas.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mousemove', (e) => this.move(e));
    window.addEventListener('mouseup', (e) => this.up(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('mouseenter', () => { this.mouse.in = true; });
    document.addEventListener('mouseleave', () => { this.mouse.in = false; });
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.key));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get active() { return this.ui.playing && !this.ui.paused; }

  ownSelected(kind = 'u') {
    const out = [];
    for (const id of this.ui.selected) {
      const e = this.world.ents.get(id);
      if (e && e.own && e.kind === kind) out.push(e);
    }
    return out;
  }

  updatePlacing() {
    const p = this.ui.placing;
    if (!p) return;
    const wp = this.renderer.cam.toWorld(this.mouse.x, this.mouse.y);
    const s = BUILDINGS[p.fac][p.type].size;
    p.tx = Math.round(wp.x - s / 2);
    p.ty = Math.round(wp.y - s / 2);
  }

  down(e) {
    if (!this.active) return;
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (e.button === 1) { this.pan = { x: e.clientX, y: e.clientY, cx: this.renderer.cam.x, cy: this.renderer.cam.y }; e.preventDefault(); return; }
    if (e.button === 2) {
      if (this.ui.placing || this.ui.mode) { this.ui.placing = null; this.ui.mode = null; this.hud.refresh(); return; }
      this.smart(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (e.button !== 0) return;
    if (this.ui.placing) { this.place(e.shiftKey); return; }
    if (this.ui.mode) { this.targeted(e.clientX, e.clientY, e.shiftKey); return; }
    this.ui.drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
  }

  move(e) {
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    if (this.pan) {
      const z = this.renderer.cam.zoom;
      const dx = (e.clientX - this.pan.x) / z, dy = (e.clientY - this.pan.y) / z;
      // Screen delta to world delta (inverse iso).
      this.renderer.cam.x = this.pan.cx - (dx / 32 + dy / 16) / 2;
      this.renderer.cam.y = this.pan.cy - (dy / 16 - dx / 32) / 2;
      return;
    }
    if (this.ui.drag) { this.ui.drag.x1 = e.clientX; this.ui.drag.y1 = e.clientY; }
    this.updatePlacing();
  }

  up(e) {
    if (e.button === 1) { this.pan = null; return; }
    if (e.button !== 0 || !this.ui.drag) return;
    const d = this.ui.drag;
    this.ui.drag = null;
    if (Math.abs(d.x1 - d.x0) < 6 && Math.abs(d.y1 - d.y0) < 6) this.clickSelect(d.x1, d.y1, d.shift, d.ctrl);
    else this.boxSelect(d, d.shift);
    this.hud.refresh();
  }

  wheel(e) {
    e.preventDefault();
    if (!this.active) return;
    const cam = this.renderer.cam;
    const before = cam.toWorld(e.clientX, e.clientY);
    const i = ZOOMS.indexOf(cam.zoom);
    const ni = Math.max(0, Math.min(ZOOMS.length - 1, i + (e.deltaY < 0 ? 1 : -1)));
    cam.zoom = ZOOMS[ni];
    const after = cam.toWorld(e.clientX, e.clientY);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    this.clampCam();
  }

  clampCam() {
    const cam = this.renderer.cam, n = this.world.size || 64;
    cam.x = Math.max(0, Math.min(n, cam.x));
    cam.y = Math.max(0, Math.min(n, cam.y));
  }

  // Context cursor over the map: axe on trees and pickaxe on gold mines for workers, hammer
  // while placing, over an own building site or an own ruin, saw over a damaged own building,
  // crosshair for attacks.
  cursorFor() {
    if (!this.active || !this.mouse.in || this.ui.drag || this.pan) return '';
    if (this.ui.placing) return 'build';
    const mode = this.ui.mode;
    const units = this.ownSelected();
    if (!units.length) return '';
    if (mode === 'attack' || mode === 'move') return 'aim';
    const d = this.renderer.pick(this.mouse.x, this.mouse.y);
    const workers = units.some((u) => u.def.worker);
    if (workers) {
      if (d?.kind === 'tree') return 'axe';
      if (d?.kind === 'mine' && !d.e.empty) return 'pick';
      if (d?.kind === 'b' && d.e.own && !d.e.done) return 'build';
      if (d?.kind === 'ruin' && d.e.own) return 'build';
      if (d?.kind === 'b' && d.e.own && d.e.hp < d.e.def.hp && (mode === 'repair' || !(d.e.def.dropoff && units.some((u) => u.def.worker && u.carry)))) return 'repair';
      if (mode === 'gather') return 'pick';
      if (mode === 'repair') return 'repair';
    }
    if (d && (d.kind === 'u' || d.kind === 'b') && !d.e.ally && units.some((u) => u.def.dmg > 0)) return 'attack';
    return '';
  }

  updateCursor() {
    const cur = this.cursorFor();
    if (this.canvas.dataset.cur !== cur) this.canvas.dataset.cur = cur;
  }

  // Keyboard and edge scrolling, called every frame.
  update(dt) {
    this.updateCursor();
    if (!this.active) return;
    let sx = 0, sy = 0;
    if (this.keys.has('ArrowLeft')) sx -= 1;
    if (this.keys.has('ArrowRight')) sx += 1;
    if (this.keys.has('ArrowUp')) sy -= 1;
    if (this.keys.has('ArrowDown')) sy += 1;
    const { x, y } = this.mouse;
    const hudTop = window.innerHeight - this.hud.hudH;
    if (this.mouse.in && !this.ui.drag) {
      if (x < EDGE) sx -= 1;
      if (x > window.innerWidth - EDGE) sx += 1;
      if (y < EDGE) sy -= 1;
      if (y > window.innerHeight - EDGE && y > hudTop) sy += 1;
    }
    if (sx || sy) {
      const cam = this.renderer.cam;
      const px = (sx * SCROLL * dt) / cam.zoom, py = (sy * SCROLL * dt) / cam.zoom;
      cam.x += (px / 32 + py / 16) / 2;
      cam.y += (py / 16 - px / 32) / 2;
      this.clampCam();
      this.updatePlacing();
    }
  }

  center(x, y) {
    this.renderer.cam.x = x;
    this.renderer.cam.y = y;
    this.clampCam();
  }

  select(ids) {
    this.ui.selected = new Set(ids);
    this.ui.buildMenu = false;
    selectSound(ids.map((id) => this.world.ents.get(id)).filter(Boolean));
    this.hud.refresh();
  }

  // Acknowledgement bark for an order: attack orders answer from fighters, work orders from workers.
  ack(units, kind) {
    let who = units;
    if (kind === 'attack') who = units.filter((u) => u.def.dmg > 0);
    else if (kind === 'work') who = units.filter((u) => u.def.worker);
    if (!who.length) { who = units; kind = 'move'; }
    bark(kind, who);
  }

  clickSelect(sx, sy, shift, ctrl) {
    const d = this.renderer.pick(sx, sy);
    const now = performance.now();
    if (!d || d.kind === 'tree') { if (!shift) this.select([]); return; }
    const e = d.e;
    const dbl = now - this.lastClick.t < 350 && this.lastClick.id === e.id;
    this.lastClick = { t: now, id: e.id };
    if (d.kind === 'u' && e.own && (dbl || ctrl)) {
      // All own units of this type on screen.
      const ids = this.renderer.drawn.filter((o) => o.kind === 'u' && o.e.own && o.e.role === e.role).map((o) => o.e.id);
      this.select(shift ? [...this.ui.selected, ...ids] : ids);
      return;
    }
    if (d.kind === 'b' && e.own && (dbl || ctrl)) {
      const ids = this.renderer.drawn.filter((o) => o.kind === 'b' && o.e.own && o.e.type === e.type).map((o) => o.e.id);
      this.select(ids);
      return;
    }
    if (shift && e.own && d.kind === 'u') {
      const s = new Set(this.ui.selected);
      if (s.has(e.id)) s.delete(e.id); else s.add(e.id);
      // Mixed selections keep only own units.
      for (const id of [...s]) { const x = this.world.ents.get(id); if (!x || !x.own || x.kind !== 'u') s.delete(id); }
      this.select([...s]);
      return;
    }
    this.select([e.id]);
  }

  boxSelect(d, shift) {
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    const inBox = (r) => {
      const cx = r.x + r.w / 2, cy = r.y + r.h * 0.8;
      return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
    };
    let ids = this.renderer.drawn.filter((o) => o.kind === 'u' && o.e.own && inBox(o.r)).map((o) => o.e.id);
    if (!ids.length) {
      const b = this.renderer.drawn.filter((o) => o.kind === 'b' && o.e.own && inBox(o.r)).map((o) => o.e.id);
      ids = b.slice(0, 1);
    }
    if (shift) ids = [...new Set([...this.ownSelected().map((u) => u.id), ...ids])];
    this.select(ids.slice(0, 96));
  }

  target(sx, sy) {
    const d = this.renderer.pick(sx, sy);
    const wp = this.renderer.cam.toWorld(sx, sy);
    const out = { x: Math.round(wp.x * 100) / 100, y: Math.round(wp.y * 100) / 100 };
    if (d) {
      if (d.kind === 'tree') out.tree = d.i;
      else if (d.e && d.kind !== 'camp' && d.kind !== 'chest') out.target = d.e.id;
    }
    return { out, d, wp };
  }

  smart(sx, sy, shift) {
    const units = this.ownSelected();
    const { out, d, wp } = this.target(sx, sy);
    if (units.length) {
      this.send({ t: 'cmd', c: 'smart', ids: units.map((u) => u.id), q: shift, ...out });
      const enemy = d && d.e && (d.kind === 'u' || d.kind === 'b') && !d.e.ally;
      const site = d && ((d.kind === 'b' && d.e.own && (!d.e.done || d.e.hp < d.e.def.hp)) || (d.kind === 'ruin' && d.e.own));
      this.ack(units, enemy ? 'attack' : site || (d && (d.kind === 'mine' || d.kind === 'tree')) ? 'work' : 'move');
      this.renderer.mark(wp.x, wp.y, enemy ? '#ff5a3c' : d && (d.kind === 'mine' || d.kind === 'tree') ? '#ffd43a' : '#59d24a');
      return;
    }
    const blds = this.ownSelected('b');
    if (blds.length) {
      this.send({ t: 'rally', ids: blds.map((b) => b.id), ...out });
      this.renderer.mark(wp.x, wp.y, '#ffd43a');
    }
  }

  targeted(sx, sy, shift) {
    const units = this.ownSelected();
    const mode = this.ui.mode;
    if (!shift) this.ui.mode = null;
    if (!units.length) { this.hud.refresh(); return; }
    const { out, wp, d } = this.target(sx, sy);
    if (mode === 'repair') {
      // Only a damaged own building or an own ruin is a repair target; anything else keeps the mode open.
      const ok = d && ((d.kind === 'b' && d.e.own && d.e.done && d.e.hp < d.e.def.hp) || (d.kind === 'ruin' && d.e.own));
      if (!ok) { this.ui.mode = mode; this.hud.refresh(); return; }
      this.send({ t: 'cmd', c: 'repair', ids: units.map((u) => u.id), q: shift, target: d.e.id });
      this.ack(units, 'work');
      this.renderer.mark(wp.x, wp.y, '#ffd43a');
      this.hud.refresh();
      return;
    }
    const c = mode === 'attack' ? 'amove' : mode === 'gather' ? 'gather' : 'move';
    if (c === 'move') { delete out.target; delete out.tree; }
    this.send({ t: 'cmd', c, ids: units.map((u) => u.id), q: shift, ...out });
    this.ack(units, mode === 'attack' ? 'attack' : mode === 'gather' ? 'work' : 'move');
    this.renderer.mark(wp.x, wp.y, mode === 'attack' ? '#ff5a3c' : '#59d24a');
    this.hud.refresh();
  }

  place(shift) {
    const p = this.ui.placing;
    const workers = this.ownSelected().filter((u) => u.def.worker);
    if (!workers.length) { this.ui.placing = null; return; }
    // A spot the host would refuse is not sent; the player keeps placing (LOR-05).
    if (!this.world.buildable(p.type, p.tx, p.ty, BUILDINGS[p.fac][p.type].size)) {
      this.world.event({ e: 'err', pid: this.world.me?.pid, k: 'place' }, performance.now());
      return;
    }
    this.send({ t: 'place', ids: workers.map((u) => u.id), b: p.type, tx: p.tx, ty: p.ty, q: shift });
    bark('work', workers);
    if (!shift) { this.ui.placing = null; this.ui.buildMenu = false; }
    this.hud.refresh();
  }

  key(e) {
    if (!this.ui.playing) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const k = e.key;
    if (k.startsWith('Arrow')) { this.keys.add(k); e.preventDefault(); return; }
    if (k === 'Escape') {
      // LOR-08: Esc ends a placement or target mode, then leaves the build menu, then presses the
      // card's own Esc button (cancel the queue or the construction); only then it opens the menu.
      const cardEsc = !this.ui.paused && this.hud.buttons.find((b) => b.key === 'Escape' && !b.off);
      if (this.ui.placing || this.ui.mode) { this.ui.placing = null; this.ui.mode = null; }
      else if (this.ui.buildMenu) this.ui.buildMenu = false;
      else if (cardEsc) cardEsc.run(e.shiftKey);
      else this.hud.togglePause();
      this.hud.refresh();
      return;
    }
    // M mutes, except where it is the Move hotkey of the command card.
    if (this.ui.paused) return;
    if (/^[0-9]$/.test(k)) {
      const n = Number(k);
      if (e.ctrlKey || e.metaKey) {
        // A unit belongs to one group only, so the number shown on it is unambiguous.
        const ids = [...this.ui.selected].filter((id) => this.world.ents.get(id)?.own);
        for (const k in this.ui.groups) this.ui.groups[k] = this.ui.groups[k].filter((id) => !ids.includes(id));
        this.ui.groups[n] = ids;
        e.preventDefault();
        this.hud.refresh();
        return;
      }
      const ids = (this.ui.groups[n] || []).filter((id) => this.world.ents.has(id));
      if (!ids.length) return;
      const now = performance.now();
      if (this.lastGroup.n === n && now - this.lastGroup.t < 400) {
        const e0 = this.world.ents.get(ids[0]);
        if (e0) this.center(e0.rx ?? e0.x, e0.ry ?? e0.y);
      }
      this.lastGroup = { n, t: now };
      if (e.shiftKey) this.select([...this.ui.selected, ...ids]); else this.select(ids);
      return;
    }
    if (k === 'F1' || k === '.') { e.preventDefault(); this.idleWorker(); return; }
    if (k === 'F2') { e.preventDefault(); this.select([...this.world.ents.values()].filter((u) => u.own && u.kind === 'u' && !u.def.worker).map((u) => u.id)); return; }
    if (k === ' ') {
      e.preventDefault();
      const a = this.world.lastAlert;
      if (a) this.center(a.x, a.y);
      else { const sel = this.world.ents.get([...this.ui.selected][0]); if (sel) this.center(sel.rx ?? sel.x, sel.ry ?? sel.y); }
      return;
    }
    if (k === 'Home' || k === 'Backspace') { e.preventDefault(); const h = [...this.world.ents.values()].find((b) => b.own && b.kind === 'b' && b.type === 'hall'); if (h) this.center(h.x, h.y); return; }
    // Command card hotkeys.
    const btn = this.hud.buttons.find((b) => b.key && b.key.toLowerCase() === k.toLowerCase());
    if (btn) { e.preventDefault(); btn.run(e.shiftKey); }
  }

  // Next idle worker (cycling, camera follows); all = every idle worker at once.
  idleWorker(all = false) {
    const idle = this.hud.idleWorkers();
    if (!idle.length) return;
    if (all) { this.select(idle.map((u) => u.id)); return; }
    this.idleI = ((this.idleI || 0) + 1) % idle.length;
    const u = idle[this.idleI];
    this.select([u.id]);
    this.center(u.rx ?? u.x, u.ry ?? u.y);
  }
}
