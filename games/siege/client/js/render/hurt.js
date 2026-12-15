// Red screen edge (HerpDerp v6, from Classic Raid): flares when the own hero is hit and pulses
// below 30 % health. A CSS layer under the HUD, so it costs the canvas nothing.
import { FLAG } from '../../shared/game.js';

const ID = 'fs-hurt';

export class HurtEdge {
  constructor() {
    this.el = null;
    this.hurt = 0;
    this.lastHp = -1;
    this.lastId = -1;
    if (typeof document === 'undefined') return;
    let el = document.getElementById(ID);
    if (!el) {
      el = document.createElement('div');
      el.id = ID;
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, {
        position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2', opacity: '0',
        background: 'radial-gradient(ellipse at center, rgba(200,20,10,0) 40%, rgba(200,20,10,.7) 78%, rgba(120,0,0,.95) 100%)',
      });
      document.body.appendChild(el);
    }
    this.el = el;
  }

  // me: the own hero from the client state (hp 0..1), or null outside a match.
  update(me, dt) {
    if (!this.el) return;
    const dead = !me || (me.flags & FLAG.DEAD);
    if (!me || me.id !== this.lastId || dead) {
      this.lastId = me ? me.id : -1;
      this.lastHp = me ? me.hp : -1;
      this.hurt = 0;
    }
    let a = 0;
    if (me && !dead) {
      const lost = this.lastHp - me.hp;
      this.lastHp = me.hp;
      if (lost > 0.002) this.hurt = Math.min(1, Math.max(this.hurt, 0.45 + lost * 5));
      this.hurt = Math.max(0, this.hurt - dt * 1.2);
      const now = performance.now() / 1000;
      const low = me.hp < 0.3 ? ((0.3 - me.hp) / 0.3) * 0.35 + 0.2 + 0.12 * Math.sin(now * 5) : 0;
      a = Math.min(0.85, Math.max(this.hurt * 0.8, low));
    }
    const v = a > 0.01 ? a.toFixed(3) : '0';
    if (this.el.style.opacity !== v) this.el.style.opacity = v;
  }
}
