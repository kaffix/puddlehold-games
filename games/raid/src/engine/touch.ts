// Touch play for phones and tablets. A floating stick on the left part of the screen moves
// the hero, a short tap anywhere on the map acts like a left click (walk there, attack or
// use), and the HUD adds action buttons. Only touch pointers are handled here, so mouse,
// keyboard and gamepad play stay exactly as they are.

export type SpellButton = "spell1" | "spell2" | "spell3" | "spell4" | "spell5";
export type TouchButton = "attack" | "shoot" | "dodge" | "potion" | "interact" | SpellButton;

const RADIUS = 56; // stick travel in CSS px
const TAP_MOVE = 14; // a touch that moves further is a drag, not a tap
const TAP_MS = 300;

interface Stick {
  id: number;
  ox: number;
  oy: number;
  x0: number;
  y0: number;
  t: number;
  moved: boolean;
}

export class TouchPad {
  /** Stick deflection in screen axes, -1..1. */
  sx = 0;
  sy = 0;
  onTouch: () => void = () => {};
  onTap: (clientX: number, clientY: number) => void = () => {};
  private lastTouch = -1e9;
  private held = new Set<TouchButton>();
  private hits = new Set<TouchButton>();
  private stick: Stick | null = null;
  private taps = new Map<number, { x: number; y: number; t: number }>();
  private base: HTMLDivElement;
  private knob: HTMLDivElement;

  constructor(target: HTMLElement) {
    this.base = document.createElement("div");
    this.base.id = "tstick";
    this.base.hidden = true;
    this.knob = document.createElement("div");
    this.base.appendChild(this.knob);
    document.body.appendChild(this.base);

    const mark = () => {
      this.lastTouch = performance.now();
      this.onTouch();
    };
    window.addEventListener("pointerdown", (e) => e.pointerType === "touch" && mark(), { capture: true, passive: true });
    window.addEventListener("touchstart", mark, { capture: true, passive: true });
    target.addEventListener("pointerdown", (e) => this.onDown(e));
    window.addEventListener("pointermove", (e) => this.onMove(e));
    window.addEventListener("pointerup", (e) => this.onUp(e, false));
    window.addEventListener("pointercancel", (e) => this.onUp(e, true));
  }

  /** True shortly after a touch: the browser's emulated mouse events must not count as mouse play. */
  recent() {
    return performance.now() - this.lastTouch < 1200;
  }

  press(b: TouchButton, on: boolean) {
    if (on) {
      if (!this.held.has(b)) this.hits.add(b);
      this.held.add(b);
    } else {
      this.held.delete(b);
    }
  }

  down(b: TouchButton) {
    return this.held.has(b);
  }

  hit(b: TouchButton) {
    return this.hits.has(b);
  }

  endFrame() {
    this.hits.clear();
  }

  reset() {
    this.held.clear();
    this.hits.clear();
    this.taps.clear();
    this.stick = null;
    this.sx = this.sy = 0;
    this.base.hidden = true;
  }

  private onDown(e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    e.preventDefault();
    const now = performance.now();
    if (!this.stick && e.clientX < innerWidth * 0.45) {
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x0: e.clientX, y0: e.clientY, t: now, moved: false };
      this.draw(e.clientX, e.clientY);
    } else {
      this.taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });
    }
  }

  private onMove(e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    const s = this.stick;
    if (s && s.id === e.pointerId) {
      let dx = e.clientX - s.ox;
      let dy = e.clientY - s.oy;
      const d = Math.hypot(dx, dy);
      // Past the rim the stick follows the thumb, so turning around stays quick.
      if (d > RADIUS) {
        s.ox = e.clientX - (dx / d) * RADIUS;
        s.oy = e.clientY - (dy / d) * RADIUS;
        dx = e.clientX - s.ox;
        dy = e.clientY - s.oy;
      }
      if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > TAP_MOVE) s.moved = true;
      const l = Math.hypot(dx, dy);
      // Small dead zone so a resting thumb does not creep.
      const k = l < 6 ? 0 : 1 / RADIUS;
      this.sx = dx * k;
      this.sy = dy * k;
      this.draw(e.clientX, e.clientY);
      return;
    }
    const tp = this.taps.get(e.pointerId);
    if (tp && Math.hypot(e.clientX - tp.x, e.clientY - tp.y) > TAP_MOVE) this.taps.delete(e.pointerId);
  }

  private onUp(e: PointerEvent, cancel: boolean) {
    if (e.pointerType !== "touch") return;
    const now = performance.now();
    const s = this.stick;
    if (s && s.id === e.pointerId) {
      if (!cancel && !s.moved && now - s.t < TAP_MS) this.onTap(s.x0, s.y0);
      this.stick = null;
      this.sx = this.sy = 0;
      this.base.hidden = true;
      return;
    }
    const tp = this.taps.get(e.pointerId);
    if (tp) {
      this.taps.delete(e.pointerId);
      if (!cancel) this.onTap(tp.x, tp.y);
    }
  }

  private draw(x: number, y: number) {
    const s = this.stick!;
    this.base.hidden = false;
    this.base.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
    this.knob.style.transform = `translate(${x - s.ox}px, ${y - s.oy}px)`;
  }
}
