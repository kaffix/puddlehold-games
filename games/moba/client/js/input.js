// Mouse/keyboard input -> game commands and camera control.
import { HEROES, ABILITIES } from '../shared/data.js';
import { toggleMute, toggleMusic } from './audio.js';
import { t } from './i18n.js';

const AB_KEYS = ['q', 'w', 'e', 'r'];

function isControl(el) {
  if (!(el instanceof Element)) return false;
  if (el.closest('button, input, select, textarea, a, #shop, #chat, #help, #minimap')) return true;
  return getComputedStyle(el).cursor === 'pointer';
}

export class Input {
  constructor({ canvas, renderer, state, send, hud, onPause, isChatOpen, openChat }) {
    Object.assign(this, { canvas, renderer, state, send, hud, onPause, isChatOpen, openChat });
    this.mouse = { x: 0, y: 0, inside: false, overCanvas: false };
    this.keys = new Set();
    // Touch: the last pointer was a finger or pen. Then there is no edge scrolling (a tap at the
    // rim used to send the camera off for good); a drag pans the map, two fingers zoom.
    this.touch = false;
    this.pts = new Map();
    this.dragged = false;
    this.dragEnd = 0;
    this.pinch = 0;
    // Ability picked by clicking its HUD slot; the next left click on the map casts it.
    this.armed = -1;
    // One controller per session so all listeners go away with dispose().
    this.ac = new AbortController();
    const opt = { signal: this.ac.signal };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e), opt);
    window.addEventListener('pointerdown', (e) => { this.touch = e.pointerType !== 'mouse'; if (this.touch) this.mouse.inside = false; }, opt);
    canvas.addEventListener('pointerdown', (e) => this.touchDown(e), opt);
    canvas.addEventListener('pointermove', (e) => this.touchMove(e), opt);
    for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => this.touchUp(e), opt);
    // Tracked on the window so edge scrolling also works while the pointer is over HUD edges.
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.inside = true;
      this.mouse.overCanvas = e.target === canvas;
      this.mouse.overControl = !this.mouse.overCanvas && isControl(e.target);
    }, opt);
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; }, opt);
    // Keys released while another window has the focus never send keyup: forget them all.
    window.addEventListener('blur', () => { this.mouse.inside = false; this.keys.clear(); this.hud.showScore?.(false); }, opt);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY > 0 ? 0.9 : 1.1);
    }, { passive: false, signal: this.ac.signal });
    this.onKeyDown = (e) => this.keyDown(e);
    this.onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      // Point abilities aim while held and fire on release.
      const slot = AB_KEYS.indexOf(k);
      if (this.keys.has(k) && slot >= 0 && this.isPointSlot(slot)) this.cast(slot);
      this.keys.delete(k);
      if (k === 'tab') this.hud.showScore?.(false);
    };
    window.addEventListener('keydown', this.onKeyDown, opt);
    window.addEventListener('keyup', this.onKeyUp, opt);
  }

  dispose() {
    this.ac.abort();
  }

  zoom(f) {
    const cam = this.renderer.cam;
    // The camera snaps the value to its pixel-exact steps; the clamp spans them.
    const st = cam.steps;
    cam.zoom = Math.min(st[st.length - 1], Math.max(st[0], cam.zoom * f));
  }

  touchDown(e) {
    if (e.pointerType === 'mouse') return;
    this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (this.pts.size === 1) this.dragged = false;
    if (this.pts.size === 2) {
      const [a, b] = [...this.pts.values()];
      this.pinch = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.dragged = true;
    }
  }

  touchMove(e) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    const cam = this.renderer.cam;
    if (this.pts.size >= 2) {
      p.x = e.clientX; p.y = e.clientY;
      const [a, b] = [...this.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.zoom(d / this.pinch);
      this.pinch = d;
      return;
    }
    if (!this.dragged && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 12) this.dragged = true;
    if (this.dragged) {
      const w0 = cam.toWorld(p.x, p.y), w1 = cam.toWorld(e.clientX, e.clientY);
      cam.x += w0.x - w1.x;
      cam.y += w0.y - w1.y;
      cam.follow = false;
    }
    p.x = e.clientX; p.y = e.clientY;
  }

  touchUp(e) {
    if (!this.pts.delete(e.pointerId)) return;
    if (this.dragged) this.dragEnd = performance.now();
  }

  // Back to the own hero (Space on the keyboard, the centre button on touch).
  center() {
    this.renderer.cam.follow = true;
  }

  // Attack-move: the next click (or tap) on the map walks there and fights on the way.
  armAttackMove() {
    this.disarm();
    this.armed = 'amove';
    this.canvas.classList.add('targeting');
    this.hud.feed(t(this.touch ? 'msg.amoveTouch' : 'msg.amove'));
  }

  worldAtMouse() {
    return this.renderer.cam.toWorld(this.mouse.x, this.mouse.y);
  }

  // Click on an ability slot: self abilities fire at once, targeted ones wait for a map click.
  armAbility(slot) {
    const me = this.state.me;
    if (!me) return;
    const ab = ABILITIES[HEROES[me.ty].abilities[slot]];
    if (!ab || ab.passive) return;
    if (ab.target === 'self') { this.cast(slot); this.disarm(); return; }
    // A second tap on the armed ability puts it away again.
    if (this.armed === slot) { this.disarm(); return; }
    this.armed = slot;
    this.canvas.classList.add('targeting');
    this.hud.setArmed?.(slot);
  }

  disarm() {
    if (this.armed === 'amove') { this.armed = -1; this.canvas.classList.remove('targeting'); return; }
    this.armed = -1;
    this.canvas.classList.remove('targeting');
    this.hud.setArmed?.(-1);
  }

  onMouseDown(e) {
    const me = this.state.me;
    if (!me) return;
    // A drag or a pinch on a touch screen moves the view, it is no order.
    if (this.touch && (this.pts.size > 1 || (this.dragged && this.pts.size) || performance.now() - this.dragEnd < 350)) return;
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    const p = this.worldAtMouse();
    if (this.armed === 'amove') {
      this.disarm();
      if (e.button === 0) { this.send({ t: 'move', x: p.x, y: p.y, a: 1 }); this.renderer.setMarker(p.x, p.y, true); }
      return;
    }
    if (this.armed >= 0) {
      if (e.button === 0) this.cast(this.armed);
      this.disarm();
      return;
    }
    const target = this.renderer.pick(this.state, e.clientX, e.clientY);
    // Enemies and neutrals are attacked; an own creep or ward under half health is denied.
    const deny = target && target.team === 0 && target.id !== me.id && target.slot < 0 && target.hp < 0.5;
    if (target && (target.team !== 0 || deny)) {
      this.send({ t: 'attack', id: target.id });
      this.renderer.setMarker(target.x, target.y, true);
    } else {
      this.send({ t: 'move', x: p.x, y: p.y });
      this.renderer.setMarker(p.x, p.y, false);
    }
  }

  cast(slot) {
    const me = this.state.me;
    if (!me) return;
    const ab = ABILITIES[HEROES[me.ty].abilities[slot]];
    if (ab.passive) return;
    const p = this.worldAtMouse();
    const target = this.renderer.pick(this.state, this.mouse.x, this.mouse.y);
    this.send({ t: 'cast', slot, x: p.x, y: p.y, id: target && target.id !== me.id ? target.id : 0 });
  }

  isPointSlot(slot) {
    const me = this.state.me;
    return !!me && ABILITIES[HEROES[me.ty].abilities[slot]].target === 'point';
  }

  keyDown(e) {
    if (this.isChatOpen()) return;
    const k = e.key.toLowerCase();
    // Esc closes the menu even while one of its sliders has the focus.
    if (k === 'escape' && e.target?.closest?.('.phm-menu')) { this.onPause(); return; }
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    this.keys.add(k);
    switch (k) {
      case 'q': case 'w': case 'e': case 'r': {
        const slot = AB_KEYS.indexOf(k);
        // Shift + key learns the ability (one skill point per level).
        if (e.shiftKey) { if (!e.repeat) this.send({ t: 'learn', slot }); break; }
        this.disarm();
        if (!e.repeat && !this.isPointSlot(slot)) this.cast(slot);
        break;
      }
      case '1': case '2': case '3': case '4': case '5': case '6':
        if (!e.repeat) this.send({ t: 'use', slot: Number(k) - 1, x: this.worldAtMouse().x, y: this.worldAtMouse().y });
        break;
      case 'a': if (!e.repeat) this.armAttackMove(); break;
      case 'x': this.send({ t: 'hold' }); break;
      case 'tab': this.hud.showScore?.(true); e.preventDefault(); break;
      case '+': this.zoom(1.15); e.preventDefault(); break;
      case '-': this.zoom(1 / 1.15); e.preventDefault(); break;
      case 's': this.send({ t: 'stop' }); break;
      case 'b': this.hud.toggleShop(); break;
      case ' ': this.center(); e.preventDefault(); break;
      case 'h': case 'f1': this.hud.toggleHelp(); e.preventDefault(); break;
      case 'enter': this.openChat(); e.preventDefault(); break;
      case 'escape':
        // Any armed order (an ability or the attack-move) is dropped first.
        if (this.armed !== -1) this.disarm();
        else this.onPause();
        break;
      case 'm':
        this.hud.feed(t(toggleMute() ? 'msg.soundOff' : 'msg.soundOn'));
        window.dispatchEvent(new Event('fs-music'));
        break;
      case 'n':
        this.hud.feed(t(toggleMusic() ? 'msg.musicOn' : 'msg.musicOff'));
        window.dispatchEvent(new Event('fs-music'));
        break;
    }
  }

  // Aim preview for point abilities while the key is held.
  aimPreview() {
    const me = this.state.me;
    if (!me || !this.mouse.overCanvas) return null;
    for (const [slot, key] of AB_KEYS.entries()) {
      if (!this.keys.has(key) && this.armed !== slot) continue;
      const ab = ABILITIES[HEROES[me.ty].abilities[slot]];
      if (ab.target === 'point') {
        const p = this.worldAtMouse();
        return { x: p.x, y: p.y, r: ab.radius * (me.aoe || 1) };
      }
    }
    return null;
  }

  update(dt) {
    const cam = this.renderer.cam;
    const speed = 900 / cam.zoom;
    let dx = 0, dy = 0;
    if (this.keys.has('arrowleft')) dx -= 1;
    if (this.keys.has('arrowright')) dx += 1;
    if (this.keys.has('arrowup')) dy -= 1;
    if (this.keys.has('arrowdown')) dy += 1;
    // Scroll zone: the old 8 px strip plus 5 % of the screen size on each side.
    // Over buttons and other controls only the outer strip scrolls, so they stay usable.
    const full = !this.mouse.overControl;
    const ex = 8 + (full ? cam.w * 0.05 : 0);
    const ey = 8 + (full ? cam.h * 0.05 : 0);
    if (this.mouse.inside && !this.touch && document.hasFocus()) {
      if (this.mouse.x < ex) dx -= 1;
      if (this.mouse.x > cam.w - ex) dx += 1;
      if (this.mouse.y < ey) dy -= 1;
      if (this.mouse.y > cam.h - ey) dy += 1;
    }
    if (dx || dy) {
      cam.follow = false;
      // Screen-space pan converted to world deltas.
      const sx = dx * speed * dt, sy = dy * speed * dt;
      cam.x += (sx / 32 + sy / 16) / 2;
      cam.y += (sy / 16 - sx / 32) / 2;
    }
    this.renderer.hover = this.mouse.overCanvas ? this.renderer.pick(this.state, this.mouse.x, this.mouse.y) : null;
    // Cursor shape: crosshair while aiming, sword over an enemy, arrow otherwise (CSS classes).
    const aiming = this.armed !== -1 || AB_KEYS.some((k, s) => this.keys.has(k) && this.isPointSlot(s));
    this.canvas.classList.toggle('targeting', aiming);
    this.canvas.classList.toggle('enemy', !aiming && !!this.renderer.hover && this.renderer.hover.team !== 0);
  }
}
