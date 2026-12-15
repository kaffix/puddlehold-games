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
    // Ability picked by clicking its HUD slot; the next left click on the map casts it.
    this.armed = -1;
    // One controller per session so all listeners go away with dispose().
    this.ac = new AbortController();
    const opt = { signal: this.ac.signal };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e), opt);
    // A finger leaves no hover behind: after a tap the browser reports the tap point as the
    // mouse position and then nothing more, which made the edge scroll run forever. Edge
    // scrolling follows a real mouse only, and on touch the camera keeps following the hero.
    this.pointer = 'mouse';
    window.addEventListener('pointerdown', (e) => this.notePointer(e), { capture: true, signal: this.ac.signal });
    window.addEventListener('pointermove', (e) => this.notePointer(e), { capture: true, signal: this.ac.signal });
    // Two fingers zoom the game (the page itself does not zoom, see touch-action in style.css).
    this.pinch = new Map();
    canvas.addEventListener('touchstart', (e) => this.onTouch(e), { passive: false, signal: this.ac.signal });
    canvas.addEventListener('touchmove', (e) => this.onTouch(e), { passive: false, signal: this.ac.signal });
    canvas.addEventListener('touchend', (e) => this.onTouch(e), { passive: false, signal: this.ac.signal });
    canvas.addEventListener('touchcancel', (e) => this.onTouch(e), { passive: false, signal: this.ac.signal });
    // Tracked on the window so edge scrolling also works while the pointer is over HUD edges.
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.inside = true;
      this.mouse.overCanvas = e.target === canvas;
      this.mouse.overControl = !this.mouse.overCanvas && isControl(e.target);
    }, opt);
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; }, opt);
    window.addEventListener('blur', () => { this.mouse.inside = false; }, opt);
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
    };
    window.addEventListener('keydown', this.onKeyDown, opt);
    window.addEventListener('keyup', this.onKeyUp, opt);
  }

  dispose() {
    this.ac.abort();
  }

  notePointer(e) {
    this.pointer = e.pointerType || 'mouse';
    if (this.pointer !== 'mouse') this.mouse.inside = false;
  }

  get touch() {
    return this.pointer !== 'mouse';
  }

  // Pinch: the distance between two fingers sets the zoom; one finger is a normal tap.
  onTouch(e) {
    if (e.touches.length >= 2) {
      e.preventDefault();
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (this.pinchD) this.zoom(d / this.pinchD);
      this.pinchD = d;
      this.pinching = true;
    } else {
      this.pinchD = 0;
      // The tap that ends a pinch must not also walk the hero.
      if (!e.touches.length) setTimeout(() => { this.pinching = false; }, 0);
    }
  }

  zoom(f) {
    const cam = this.renderer.cam;
    // The camera snaps the value to its pixel-exact steps; the clamp spans them.
    const st = cam.steps;
    cam.zoom = Math.min(st[st.length - 1], Math.max(st[0], cam.zoom * f));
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
    this.armed = slot;
    this.canvas.classList.add('targeting');
    this.hud.setArmed?.(slot);
  }

  disarm() {
    this.armed = -1;
    this.canvas.classList.remove('targeting');
    this.hud.setArmed?.(-1);
  }

  onMouseDown(e) {
    const me = this.state.me;
    if (!me || this.pinching) return;
    if (this.touch) this.renderer.cam.follow = true;
    if (this.armed >= 0) {
      if (e.button === 0) this.cast(this.armed);
      this.disarm();
      return;
    }
    const p = this.worldAtMouse();
    const target = this.renderer.pick(this.state, e.clientX, e.clientY);
    if (target && target.team === 1) {
      this.send({ t: 'attack', id: target.id });
      this.renderer.setMarker(target.x, target.y, true);
    } else if (target && target.team === 0 && target.id !== me.id && e.shiftKey) {
      // Shift-click another hero to challenge them inside the duel arena.
      this.send({ t: 'attack', id: target.id });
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
    this.send({ t: 'cast', slot, x: p.x, y: p.y, id: target && target.team === 1 ? target.id : 0 });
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
        this.disarm();
        if (!e.repeat && !this.isPointSlot(slot)) this.cast(slot);
        break;
      }
      case '1': case '2': case '3': case '4': case '5': case '6': case '7': case '8': case '9':
        this.send({ t: 'use', slot: Number(k) - 1 });
        break;
      case '+': this.zoom(1.15); e.preventDefault(); break;
      case '-': this.zoom(1 / 1.15); e.preventDefault(); break;
      case 's': this.send({ t: 'stop' }); break;
      case 'b': this.hud.toggleShop(); break;
      case 'f': this.send({ t: 'tp', dest: 'farm' }); break;
      case 'g': this.send({ t: 'tp', dest: 'duel' }); break;
      case 'p': this.send({ t: 'tp', dest: 'portal' }); break;
      case 'c': this.send({ t: 'tp', dest: 'castle' }); break;
      case ' ': this.renderer.cam.follow = true; e.preventDefault(); break;
      case 'h': case 'f1': this.hud.toggleHelp(); e.preventDefault(); break;
      case 'j': this.hud.toggleQuests(); break;
      case 'enter': this.openChat(); e.preventDefault(); break;
      case 'escape':
        if (this.armed >= 0) this.disarm();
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
    const aiming = this.armed >= 0 || AB_KEYS.some((k, s) => this.keys.has(k) && this.isPointSlot(s));
    this.canvas.classList.toggle('targeting', aiming);
    this.canvas.classList.toggle('enemy', !aiming && this.renderer.hover?.team === 1);
  }
}
