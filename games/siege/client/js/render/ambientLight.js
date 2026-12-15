// Screen-space atmosphere: warm daylight wash, distant haze at the top, soft vignette.
// It lives in a CSS layer over the game canvas, so the browser composites it for free
// instead of the canvas blending a full-screen overlay every frame. The HUD (z-index 10)
// stays above it. Most of the warm grade is also baked into the ground (terrain.js).
const ID = 'fs-atmosphere';

export class Atmosphere {
  constructor(canvas) {
    if (typeof document === 'undefined' || !canvas || !canvas.parentNode) return;
    let el = document.getElementById(ID);
    if (!el) {
      el = document.createElement('div');
      el.id = ID;
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        pointerEvents: 'none',
        zIndex: '1',
        background: [
          'linear-gradient(to bottom, rgba(206,214,222,.14) 0%, rgba(206,214,222,.05) 18%, rgba(206,214,222,0) 36%)',
          'radial-gradient(ellipse 78% 72% at 50% 55%, rgba(20,12,4,0) 60%, rgba(20,12,4,.26) 100%)',
          'linear-gradient(rgba(255,186,96,.06), rgba(255,186,96,.06))',
        ].join(','),
      });
      canvas.parentNode.insertBefore(el, canvas.nextSibling);
    }
    this.el = el;
  }
}
