// HerpDerp v6: walk frames follow the ground covered, so slowed figures take slower steps
// instead of sliding their feet. Kept free of imports so tests can load it under node.
export const CYCLE_S = 0.5; // one walk loop per half second at a figure's normal speed

/** Next walk phase (0..1). `ref` is the figure's normal speed in tiles per second. */
export function walkStride(phase, moved, dt, ref = 3) {
  const step = moved > 2 ? 0 : moved / (ref * CYCLE_S); // a jump (respawn, teleport) takes no step
  const adv = Math.min(Math.max(step, (dt * 0.35) / CYCLE_S), (dt * 2) / CYCLE_S);
  return ((phase || 0) + adv) % 1;
}
