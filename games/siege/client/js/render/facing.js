// Eight screen directions for figures with a directional sprite set. Sheets carry the five
// views S, SE, E, NE and N (facing the viewer, down-right, right, up-right, away); SW, W and
// NW are the mirrored SE, E and NE. The classic left/right sets are the E view.
export const VIEWS = { s: 's', se: 'se', e: 'e', ne: 'ne', n: 'n', sw: 'se', w: 'e', nw: 'ne' };
export const MIRRORED = new Set(['sw', 'w', 'nw']);
const SECTORS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

// Direction code for a world-space step (dx, dy): projected to the screen (x - y right,
// x + y down, half as steep) and cut into eight 45° sectors. Returns null when the step is
// too short to tell.
export function headingDir(dx, dy, min = 1e-6) {
  const sx = dx - dy, sy = (dx + dy) / 2;
  if (Math.hypot(sx, sy) < min) return null;
  const a = Math.atan2(sy, sx); // 0 = right, +π/2 = down (screen y grows downwards)
  return SECTORS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

// Sheet view and mirror flag for a direction code.
export function viewFor(dir) {
  return { view: VIEWS[dir] || 'e', mirror: MIRRORED.has(dir) };
}
