// Keyboard, mouse, gamepad and touch, mapped to game actions. Movement is screen-relative
// (W is up on screen) and converted to world axes of the iso grid.

import { noSpells, type InputFrame } from "./world";
import { TouchPad, type SpellButton } from "./touch";

export type Device = "keyboard" | "gamepad" | "touch";

export function screenToWorldDir(sx: number, sy: number): { x: number; y: number } {
  // Screen px direction -> world direction (TW = 64, TH = 32).
  const x = sx / 32 + sy / 16;
  const y = sy / 16 - sx / 32;
  const l = Math.hypot(x, y);
  return l > 1e-6 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
}

export interface Bindings {
  up: string;
  down: string;
  left: string;
  right: string;
  dodge: string;
  potion: string;
  interact: string;
  spell1: string;
  spell2: string;
  spell3: string;
  spell4: string;
  spell5: string;
}

export const DEFAULT_BINDINGS: Bindings = {
  up: "KeyW",
  down: "KeyS",
  left: "KeyA",
  right: "KeyD",
  dodge: "Space",
  potion: "KeyE",
  interact: "KeyF",
  spell1: "Digit1",
  spell2: "Digit2",
  spell3: "Digit3",
  spell4: "Digit4",
  spell5: "Digit5",
};

// Hack-and-slay defaults: I / B inventory, C character sheet, K skills (S is walking here), U upgrade at the smith.
export type MenuKey = "gear" | "char" | "spells" | "smith";
const MENU_KEYS: Record<string, MenuKey> = { KeyI: "gear", KeyB: "gear", KeyC: "char", KeyK: "spells", KeyU: "smith" };

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseL = false;
  mouseR = false;
  // Latched presses, so a click shorter than one frame is not lost.
  private clickL = false;
  private clickR = false;
  device: Device = "keyboard";
  bindings: Bindings = { ...DEFAULT_BINDINGS };
  private padPrev: boolean[] = [];
  padAim: { x: number; y: number } | null = null;
  onPause: (() => void) | null = null;
  /** In-mission menu keys: I/B/C gear, K spells, U smith. */
  onMenu: ((tab: MenuKey) => void) | null = null;
  /** Tab / gamepad LB RB while the menu is open. */
  onMenuCycle: ((dir: 1 | -1) => boolean) | null = null;
  onDeviceChange: ((d: Device) => void) | null = null;
  enabled = true;
  readonly touch: TouchPad;

  constructor(target: HTMLElement) {
    this.touch = new TouchPad(target);
    this.touch.onTouch = () => this.setDevice("touch");
    // A tap is a left click at that spot: walk there, attack or use.
    this.touch.onTap = (x, y) => {
      const r = target.getBoundingClientRect();
      this.mouseX = x - r.left;
      this.mouseY = y - r.top;
      this.clickL = true;
    };
    window.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.code === "Escape" || e.code === "KeyP") {
        this.onPause?.();
        return;
      }
      const menu = MENU_KEYS[e.code];
      if (menu && !e.repeat) {
        this.onMenu?.(menu);
        return;
      }
      if (e.code === "Tab" && !this.enabled && this.onMenuCycle?.(e.shiftKey ? -1 : 1)) {
        e.preventDefault();
        return;
      }
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.setDevice("keyboard");
      if (this.enabled && (e.code === "Space" || e.code.startsWith("Arrow") || e.code === "Tab")) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.mouseL = this.mouseR = false;
      this.touch.reset();
    });
    // On the window, so a held button keeps steering when the cursor sweeps over HUD or off the map.
    window.addEventListener("mousemove", (e) => {
      if (this.touch.recent()) return;
      if (e.target !== target && !this.mouseL && !this.mouseR) return;
      const r = target.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
      this.setDevice("keyboard");
    });
    target.addEventListener("mousedown", (e) => {
      if (this.touch.recent()) return;
      if (e.button === 0) this.mouseL = this.clickL = true;
      if (e.button === 2) this.mouseR = this.clickR = true;
      this.setDevice("keyboard");
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouseL = false;
      if (e.button === 2) this.mouseR = false;
    });
    target.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  private setDevice(d: Device) {
    if (this.device !== d) {
      this.device = d;
      this.onDeviceChange?.(d);
    }
  }

  /** Ranged aim or attack-in-place is active: shows the aim cursor. */
  aiming() {
    return this.mouseR || this.down("ShiftLeft") || this.down("ShiftRight");
  }

  /** Drops held buttons and latched clicks, e.g. when a mission starts. */
  reset() {
    this.clickL = this.clickR = false;
    this.mouseL = this.mouseR = false;
    this.touch.reset();
  }

  /** A mouse click on a HUD slot counts like its key, e.g. "spell1" like Digit1. */
  clickSlot(slot: "potion" | SpellButton) {
    this.pressed.add(this.bindings[slot]);
  }

  private down(code: string) {
    return this.keys.has(code);
  }
  private hit(code: string) {
    return this.pressed.has(code);
  }

  /**
   * Reads the current state. `toWorld` converts screen px to world coordinates; `target`
   * finds the enemy that touch play aims at automatically.
   */
  frame(
    toWorld: (x: number, y: number) => { x: number; y: number },
    hero: { x: number; y: number },
    target?: () => { x: number; y: number } | null,
  ): InputFrame {
    const b = this.bindings;
    let sx = (this.down(b.right) || this.down("ArrowRight") ? 1 : 0) - (this.down(b.left) || this.down("ArrowLeft") ? 1 : 0);
    let sy = (this.down(b.down) || this.down("ArrowDown") ? 1 : 0) - (this.down(b.up) || this.down("ArrowUp") ? 1 : 0);
    let mv = screenToWorldDir(sx, sy);
    let aim = toWorld(this.mouseX, this.mouseY);
    // Mouse play: LMB walks, attacks or uses what is under the cursor; Shift+LMB swings in place.
    const shift = this.down("ShiftLeft") || this.down("ShiftRight");
    let attack = (this.mouseL || this.clickL) && shift;
    const hold = this.mouseL && !shift;
    const click = this.clickL && !shift;
    let shoot = this.mouseR || this.clickR;
    const tapped = this.clickL;
    this.clickL = this.clickR = false;
    let dodge = this.hit(b.dodge);
    let potion = this.hit(b.potion);
    let interact = this.hit(b.interact);
    let grab = this.down(b.interact);
    const spell = [this.hit(b.spell1), this.hit(b.spell2), this.hit(b.spell3), this.hit(b.spell4), this.hit(b.spell5)];

    const pad = this.gamepad();
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.2 ? 0 : v);
      const lx = dz(pad.axes[0] ?? 0);
      const ly = dz(pad.axes[1] ?? 0);
      const rx = dz(pad.axes[2] ?? 0);
      const ry = dz(pad.axes[3] ?? 0);
      const btn = (i: number) => !!pad.buttons[i]?.pressed;
      const edge = (i: number) => btn(i) && !this.padPrev[i];
      const any = lx || ly || rx || ry || pad.buttons.some((x) => x.pressed);
      if (any) this.setDevice("gamepad");
      if (this.device === "gamepad") {
        if (lx || ly) {
          const d = screenToWorldDir(lx, ly);
          const m = Math.min(1, Math.hypot(lx, ly));
          mv = { x: d.x * m, y: d.y * m };
          sx = lx;
          sy = ly;
        }
        if (rx || ry) {
          const d = screenToWorldDir(rx, ry);
          this.padAim = d;
        } else if (lx || ly) {
          this.padAim = screenToWorldDir(lx, ly);
        }
        const ad = this.padAim ?? { x: 1, y: 1 };
        aim = { x: hero.x + ad.x * 5, y: hero.y + ad.y * 5 };
        attack = attack || btn(0);
        shoot = shoot || btn(7) || (pad.buttons[7]?.value ?? 0) > 0.4;
        dodge = dodge || edge(1);
        potion = potion || edge(2);
        interact = interact || edge(13) || edge(6);
        grab = grab || btn(13) || btn(6);
        spell[0] = spell[0] || edge(4);
        spell[1] = spell[1] || edge(5);
        spell[2] = spell[2] || edge(3);
        // Slots 4 and 5 on the D-pad, left and right: the thumb leaves the stick only briefly.
        spell[3] = spell[3] || edge(14);
        spell[4] = spell[4] || edge(15);
        if (edge(9)) this.onPause?.();
        if (edge(8)) this.onMenu?.("gear");
      }
      this.padPrev = pad.buttons.map((x) => x.pressed);
    }
    if (this.device === "touch") {
      const tp = this.touch;
      if (tp.sx || tp.sy) {
        const d = screenToWorldDir(tp.sx, tp.sy);
        const m = Math.min(1, Math.hypot(tp.sx, tp.sy));
        mv = { x: d.x * m, y: d.y * m };
        this.padAim = d;
      }
      // Without a mouse there is nothing to point with: aim at the nearest enemy, else ahead.
      if (!tapped) {
        const e = target?.();
        const ad = this.padAim ?? { x: 1, y: 1 };
        aim = e ?? { x: hero.x + ad.x * 5, y: hero.y + ad.y * 5 };
      }
      attack = attack || tp.down("attack");
      shoot = shoot || tp.down("shoot");
      dodge = dodge || tp.hit("dodge");
      potion = potion || tp.hit("potion");
      interact = interact || tp.hit("interact");
      grab = grab || tp.down("interact");
      spell[0] = spell[0] || tp.hit("spell1");
      spell[1] = spell[1] || tp.hit("spell2");
      spell[2] = spell[2] || tp.hit("spell3");
      spell[3] = spell[3] || tp.hit("spell4");
      spell[4] = spell[4] || tp.hit("spell5");
    }
    this.touch.endFrame();
    this.pressed.clear();
    if (!this.enabled) {
      return { mx: 0, my: 0, aimX: aim.x, aimY: aim.y, attack: false, shoot: false, dodge: false, potion: false, interact: false, grab: false, click: false, hold: false, spell: noSpells() };
    }
    return { mx: mv.x, my: mv.y, aimX: aim.x, aimY: aim.y, attack, shoot, dodge, potion, interact, grab, click, hold, spell };
  }

  gamepad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Edge-detected gamepad buttons for menus. */
  menuButtons(): { a: boolean; b: boolean; up: boolean; down: boolean; left: boolean; right: boolean; start: boolean; lb: boolean; rb: boolean; back: boolean } {
    const pad = this.gamepad();
    const none = { a: false, b: false, up: false, down: false, left: false, right: false, start: false, lb: false, rb: false, back: false };
    if (!pad) return none;
    const prev = (this as unknown as { menuPrev?: boolean[] }).menuPrev ?? [];
    const now = pad.buttons.map((x) => x.pressed);
    const e = (i: number) => !!now[i] && !prev[i];
    (this as unknown as { menuPrev?: boolean[] }).menuPrev = now;
    return { a: e(0), b: e(1), up: e(12), down: e(13), left: e(14), right: e(15), start: e(9), lb: e(4), rb: e(5), back: e(8) };
  }
}
