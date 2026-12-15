// Keeps the mouse inside the game window (ported from ledestru/dotp client/js/mouselock.js).
// Browsers confine the pointer only through the Pointer Lock API, which hides the real cursor
// and reports relative movement. So while locked we steer a drawn cursor ourselves and replay
// every mouse event at its position on the element underneath, so HUD and menus keep working.
// Esc releases the lock (browser rule).

const MOVE = ["mousemove", "pointermove"];
const PRESS = ["mousedown", "mouseup", "click", "contextmenu", "pointerdown", "pointerup", "auxclick", "dblclick"];

export class MouseLock {
  x = innerWidth / 2;
  y = innerHeight / 2;
  locked = false;
  private hover: Element | null = null;
  private cursor: HTMLDivElement;
  private lastX = 0;
  private lastY = 0;

  constructor(private onChange: (locked: boolean, failed: boolean) => void = () => {}) {
    this.cursor = document.createElement("div");
    this.cursor.id = "vcursor";
    this.cursor.className = "hidden";
    document.body.appendChild(this.cursor);
    // Remember the real pointer position so the drawn cursor starts where the user was.
    window.addEventListener("mousemove", (e) => {
      if (e.isTrusted && !this.locked) {
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    }, { capture: true, passive: true });
    document.addEventListener("pointerlockchange", () => this.sync());
    document.addEventListener("pointerlockerror", () => this.onChange(false, true));
    for (const type of MOVE) window.addEventListener(type, (e) => this.onMove(e as MouseEvent), { capture: true });
    for (const type of PRESS) window.addEventListener(type, (e) => this.onPress(e as MouseEvent), { capture: true });
    window.addEventListener("wheel", (e) => this.onWheel(e), { capture: true, passive: false });
  }

  supported() {
    return "requestPointerLock" in document.documentElement;
  }

  toggle() {
    if (this.locked) document.exitPointerLock();
    else this.lock();
  }

  lock() {
    if (!this.supported()) return this.onChange(false, true);
    this.x = this.lastX || innerWidth / 2;
    this.y = this.lastY || innerHeight / 2;
    try {
      const p = document.documentElement.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => this.onChange(false, true));
    } catch {
      this.onChange(false, true);
    }
  }

  release() {
    if (this.locked) document.exitPointerLock();
  }

  /** Mirrors the game canvas cursor class (move / attack / aim) on the drawn cursor. */
  refresh() {
    if (this.locked) this.place();
  }

  private sync() {
    const was = this.locked;
    this.locked = document.pointerLockElement === document.documentElement;
    this.cursor.classList.toggle("hidden", !this.locked);
    if (this.locked) this.place();
    else this.setHover(null);
    if (was !== this.locked) this.onChange(this.locked, false);
  }

  private place() {
    this.cursor.style.transform = `translate(${this.x}px, ${this.y}px)`;
    const target = document.elementFromPoint(this.x, this.y);
    const map = !!target && target.id === "game";
    this.cursor.classList.toggle("aim", map && target!.classList.contains("targeting"));
    this.cursor.classList.toggle("attack", map && target!.classList.contains("enemy"));
    return target;
  }

  private init(e: Partial<MouseEvent>, extra: Record<string, unknown> = {}): MouseEventInit {
    return {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: this.x, clientY: this.y, screenX: this.x, screenY: this.y,
      button: e.button ?? 0, buttons: e.buttons ?? 0,
      shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey,
      ...extra,
    };
  }

  // Swallows the real (frozen-position) event and replays it at the drawn cursor.
  private onMove(e: MouseEvent) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    if (e.type !== "mousemove") return;
    this.x = Math.max(0, Math.min(innerWidth - 1, this.x + e.movementX));
    this.y = Math.max(0, Math.min(innerHeight - 1, this.y + e.movementY));
    const target = this.place();
    if (!target) return;
    this.setHover(target, e);
    target.dispatchEvent(new MouseEvent("mousemove", this.init(e)));
  }

  private onPress(e: MouseEvent) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    // Pointer events are replayed through their mouse twins only.
    if (e.type.startsWith("pointer")) return;
    const target = document.elementFromPoint(this.x, this.y);
    if (!target) return;
    if (e.type === "mousedown") {
      // Synthetic clicks do not move the focus, so do it like a real click would.
      if (target.matches("input, select, textarea")) (target as HTMLElement).focus();
      else if (document.activeElement !== document.body) (document.activeElement as HTMLElement | null)?.blur?.();
      // The audio unlock and similar listeners wait for a pointerdown.
      target.dispatchEvent(new PointerEvent("pointerdown", { ...this.init(e), pointerType: "mouse", isPrimary: true }));
    }
    // Chrome never fires contextmenu while locked; replay it from the right mousedown instead.
    if (e.type === "contextmenu") return;
    // Locked Chrome also reports a 'click' for the right button; a click means left button only.
    if (e.type === "click" && e.button !== 0) return;
    target.dispatchEvent(new MouseEvent(e.type, this.init(e)));
    if (e.type === "mousedown" && e.button === 2) target.dispatchEvent(new MouseEvent("contextmenu", this.init(e)));
  }

  private onWheel(e: WheelEvent) {
    if (!this.locked || !e.isTrusted) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const target = document.elementFromPoint(this.x, this.y);
    if (target) target.dispatchEvent(new WheelEvent("wheel", { ...this.init(e), deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }));
  }

  // mouseenter/mouseleave drive hover styles, so keep them in step with the drawn cursor.
  private setHover(target: Element | null, e: Partial<MouseEvent> = {}) {
    const prev = this.hover;
    if (prev === target) return;
    const chain = (el: Element) => {
      const out: Element[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) out.push(n);
      return out;
    };
    const oldChain = prev ? chain(prev) : [];
    const newChain = target ? chain(target) : [];
    if (prev) prev.dispatchEvent(new MouseEvent("mouseout", this.init(e, { relatedTarget: target })));
    for (const el of oldChain) if (!newChain.includes(el)) el.dispatchEvent(new MouseEvent("mouseleave", { ...this.init(e), bubbles: false }));
    if (target) target.dispatchEvent(new MouseEvent("mouseover", this.init(e, { relatedTarget: prev })));
    for (const el of newChain.reverse()) if (!oldChain.includes(el)) el.dispatchEvent(new MouseEvent("mouseenter", { ...this.init(e), bubbles: false }));
    this.hover = target;
  }
}
