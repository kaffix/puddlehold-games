// Keeps the mouse inside the game window (handy for edge scrolling on a second monitor).
// Browsers can only confine the pointer through the Pointer Lock API, which hides the real
// cursor and reports relative movement. So while locked we steer a drawn cursor ourselves
// and replay every mouse event at its position on the element underneath, which keeps the
// HUD, shop, minimap and map clicks working unchanged. Esc releases the lock (browser rule).

const MOVE = ['mousemove', 'pointermove'];
const PRESS = ['mousedown', 'mouseup', 'click', 'contextmenu', 'pointerdown', 'pointerup', 'auxclick', 'dblclick'];

export class MouseLock {
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange;
    this.x = innerWidth / 2;
    this.y = innerHeight / 2;
    this.locked = false;
    this.hover = null;
    this.cursor = document.createElement('div');
    this.cursor.id = 'vcursor';
    this.cursor.className = 'hidden';
    document.body.appendChild(this.cursor);
    this.lastX = 0;
    this.lastY = 0;
    // Remember the real pointer position so the drawn cursor starts where the user was.
    window.addEventListener('mousemove', (e) => {
      if (e.isTrusted && !this.locked) { this.lastX = e.clientX; this.lastY = e.clientY; }
    }, { capture: true, passive: true });
    document.addEventListener('pointerlockchange', () => this.sync());
    document.addEventListener('pointerlockerror', () => this.onChange(false, true));
    for (const type of MOVE) window.addEventListener(type, (e) => this.onMove(e), { capture: true });
    for (const type of PRESS) window.addEventListener(type, (e) => this.onPress(e), { capture: true });
    window.addEventListener('wheel', (e) => this.onWheel(e), { capture: true, passive: false });
  }

  supported() {
    return 'requestPointerLock' in document.documentElement;
  }

  toggle() {
    if (this.locked) document.exitPointerLock();
    else this.lock();
  }

  lock() {
    if (!this.supported()) { this.onChange(false, true); return; }
    this.x = this.lastX || innerWidth / 2;
    this.y = this.lastY || innerHeight / 2;
    try {
      const p = document.documentElement.requestPointerLock();
      if (p && p.catch) p.catch(() => this.onChange(false, true));
    } catch {
      this.onChange(false, true);
    }
  }

  release() {
    if (this.locked) document.exitPointerLock();
  }

  sync() {
    const was = this.locked;
    this.locked = document.pointerLockElement === document.documentElement;
    this.cursor.classList.toggle('hidden', !this.locked);
    if (this.locked) this.place();
    else this.setHover(null);
    if (was !== this.locked) this.onChange(this.locked, false);
  }

  place() {
    this.cursor.style.transform = `translate(${this.x}px, ${this.y}px)`;
    const target = document.elementFromPoint(this.x, this.y);
    const map = !!target && target.id === 'game';
    this.cursor.classList.toggle('aim', map && target.classList.contains('targeting'));
    this.cursor.classList.toggle('attack', map && target.classList.contains('enemy'));
    return target;
  }

  init(e, extra = {}) {
    return {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: this.x, clientY: this.y, screenX: this.x, screenY: this.y,
      button: e.button, buttons: e.buttons,
      shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
      ...extra,
    };
  }

  // Swallows the real (frozen-position) event and replays it at the drawn cursor.
  onMove(e) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    if (e.type !== 'mousemove') return;
    this.x = Math.max(0, Math.min(innerWidth - 1, this.x + e.movementX));
    this.y = Math.max(0, Math.min(innerHeight - 1, this.y + e.movementY));
    const target = this.place();
    if (!target) return;
    this.setHover(target, e);
    target.dispatchEvent(new MouseEvent('mousemove', this.init(e)));
  }

  onPress(e) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    // Pointer events are replayed through their mouse twins only.
    if (e.type.startsWith('pointer')) return;
    const target = document.elementFromPoint(this.x, this.y);
    if (!target) return;
    // Synthetic clicks do not move the focus, so do it here like a real click would.
    if (e.type === 'mousedown') {
      if (target.matches('input, select, textarea')) target.focus();
      else if (document.activeElement !== document.body) document.activeElement?.blur?.();
    }
    if (e.type === 'mousedown') {
      // The audio unlock and similar listeners wait for a pointerdown.
      target.dispatchEvent(new PointerEvent('pointerdown', this.init(e, { pointerType: 'mouse', isPrimary: true })));
    }
    // Chrome never fires contextmenu while the pointer is locked, so a right click would
    // never reach the inventory (sell) or other right-click handlers. Replay it from the
    // right mousedown ourselves and drop any real contextmenu so it cannot fire twice.
    if (e.type === 'contextmenu') return;
    // Locked Chrome also reports a 'click' for the right button; a click means left button only.
    if (e.type === 'click' && e.button !== 0) return;
    target.dispatchEvent(new MouseEvent(e.type, this.init(e)));
    if (e.type === 'mousedown' && e.button === 2) target.dispatchEvent(new MouseEvent('contextmenu', this.init(e)));
  }

  onWheel(e) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const target = document.elementFromPoint(this.x, this.y);
    if (target) target.dispatchEvent(new WheelEvent('wheel', this.init(e, { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode })));
  }

  // mouseenter/mouseleave drive the tooltips, so keep them in step with the drawn cursor.
  setHover(target, e = {}) {
    const prev = this.hover;
    if (prev === target) return;
    const chain = (el) => { const out = []; for (let n = el; n; n = n.parentElement) out.push(n); return out; };
    const oldChain = prev ? chain(prev) : [];
    const newChain = target ? chain(target) : [];
    if (prev) prev.dispatchEvent(new MouseEvent('mouseout', this.init(e, { relatedTarget: target })));
    for (const el of oldChain) if (!newChain.includes(el)) el.dispatchEvent(new MouseEvent('mouseleave', { ...this.init(e), bubbles: false }));
    if (target) target.dispatchEvent(new MouseEvent('mouseover', this.init(e, { relatedTarget: prev })));
    for (const el of newChain.reverse()) if (!oldChain.includes(el)) el.dispatchEvent(new MouseEvent('mouseenter', { ...this.init(e), bubbles: false }));
    this.hover = target;
  }
}
