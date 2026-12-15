// Soft contact shadow under figures and props: a radial gradient, the only piece of the old
// terrain props kept, since it is a shading and not an object (revision 11.11.2026).
import { makeCanvas } from './draw.js';

let shadow = null;
// The renderer offsets it towards the lower left.
export function shadowSprite() {
  if (shadow) return shadow;
  shadow = makeCanvas(128, 64);
  const ctx = shadow.getContext('2d');
  ctx.translate(64, 32);
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 60);
  g.addColorStop(0, 'rgba(10,18,4,.42)');
  g.addColorStop(0.6, 'rgba(10,18,4,.2)');
  g.addColorStop(1, 'rgba(10,18,4,0)');
  ctx.scale(1, 0.5);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  shadow.ax = 64;
  shadow.ay = 32;
  return shadow;
}
