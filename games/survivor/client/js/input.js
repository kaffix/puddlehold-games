// Movement from keys (WASD, arrows) or a floating thumb stick, turned from screen directions
// into world directions on the iso plane.
const KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const STICK_R = 50;

// Screen direction (right, down) to a world step: screen x = (x - y), screen y = (x + y) / 2.
// Left/right keeps world speed 1. Up/down on screen runs at UP_SCREEN of that, a middle way:
// equal screen speed felt too fast on the squashed iso floor (twice the tiles per second), equal
// floor speed too slow. Other directions lie on the ellipse between, in the pressed direction.
export const UP_SCREEN = 0.7;
const H = Math.SQRT2, V = H * UP_SCREEN; // screen speed right and up, in half-tile units
export function screenToWorld(sx, sy) {
  const l = Math.hypot(sx, sy);
  if (l < 1e-6) return { mx: 0, my: 0 };
  const ux = sx / l, uy = sy / l;
  const r = (H * V) / Math.hypot(V * ux, H * uy);
  const vx = ux * r, vy = uy * r;
  return { mx: vy + vx / 2, my: vy - vx / 2 };
}

export class Input {
  constructor(canvas, stickEl, knobEl) {
    this.down = new Set();
    this.touch = null; // { id, ox, oy, x, y }
    this.stickEl = stickEl;
    this.knobEl = knobEl;
    // Keys typed into a text field (name, room code) are text, not movement.
    const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    addEventListener('keydown', (e) => { if (KEYS[e.code] && !typing(e)) { this.down.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    const start = (e) => {
      if (this.touch) return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      this.touch = { id: t.identifier ?? 'mouse', ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
      this.showStick();
      e.preventDefault();
    };
    const move = (e) => {
      if (!this.touch) return;
      for (const t of e.changedTouches || [e]) {
        if ((t.identifier ?? 'mouse') !== this.touch.id) continue;
        this.touch.x = t.clientX; this.touch.y = t.clientY;
        this.showStick();
      }
    };
    const end = (e) => {
      if (!this.touch) return;
      for (const t of e.changedTouches || [e]) {
        if ((t.identifier ?? 'mouse') === this.touch.id) { this.touch = null; this.stickEl.classList.add('hidden'); }
      }
    };
    canvas.addEventListener('touchstart', start, { passive: false });
    addEventListener('touchmove', move, { passive: false });
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
    // Mouse drag works the same way on desktop.
    canvas.addEventListener('mousedown', start);
    addEventListener('mousemove', move);
    addEventListener('mouseup', end);
  }

  showStick() {
    const t = this.touch;
    this.stickEl.classList.remove('hidden');
    this.stickEl.style.left = `${t.ox}px`;
    this.stickEl.style.top = `${t.oy}px`;
    let dx = t.x - t.ox, dy = t.y - t.oy;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) { dx = (dx / l) * STICK_R; dy = (dy / l) * STICK_R; }
    this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  reset() { this.down.clear(); this.touch = null; this.stickEl.classList.add('hidden'); }

  // World movement wish (see screenToWorld for its length).
  read() {
    let sx = 0, sy = 0;
    for (const k of this.down) { sx += KEYS[k][0]; sy += KEYS[k][1]; }
    if (this.touch) {
      const dx = this.touch.x - this.touch.ox, dy = this.touch.y - this.touch.oy;
      if (Math.hypot(dx, dy) > 8) { sx = dx; sy = dy; }
    }
    return screenToWorld(sx, sy);
  }
}
