// Red screen edge (HerpDerp v6, same as Raid and Siege): flares when the own hero is hit and
// pulses below 30 % health. A CSS layer under the HUD, so it costs the canvas nothing.
export class HurtEdge {
  constructor() {
    this.el = typeof document === 'undefined' ? null : document.getElementById('hurt-edge');
    this.hurt = 0;
    this.last = -1;
  }

  // frac: the own hero's health 0..1, or null when there is no living hero.
  update(frac, dt) {
    if (!this.el) return;
    let a = 0;
    if (frac == null) { this.last = -1; this.hurt = 0; }
    else {
      if (this.last >= 0 && this.last - frac > 0.002) this.hurt = Math.min(1, Math.max(this.hurt, 0.45 + (this.last - frac) * 5));
      this.last = frac;
      this.hurt = Math.max(0, this.hurt - dt * 1.2);
      const low = frac < 0.3 ? ((0.3 - frac) / 0.3) * 0.35 + 0.2 + 0.12 * Math.sin(performance.now() / 200) : 0;
      a = Math.min(0.85, Math.max(this.hurt * 0.8, low));
    }
    const v = a > 0.01 ? a.toFixed(3) : '0';
    if (this.el.style.opacity !== v) this.el.style.opacity = v;
  }
}
