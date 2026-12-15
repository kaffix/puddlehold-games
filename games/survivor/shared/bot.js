import { WEAPONS, HEROES } from './data.js';
// Simple bot for the balance probe and tests: keeps away from crowds, drifts toward gems.
// opts.melee: for short-range weapons (cone, aura, pulse, smash, orbit): flees only from enemies
// that are very close and otherwise closes in on the nearest enemy, still dodging telegraphs.
export function botInput(g, p, opts = {}) {
  let fx = 0, fy = 0;
  const melee = !!opts.melee;
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy;
    if (d2 > (melee ? (e.boss ? 30 : (opts.fr ?? 6)) : e.boss ? 50 : 20)) continue;
    const w = (e.boss ? 25 : 1) / Math.max(0.3, d2);
    fx += dx * w; fy += dy * w;
  }
  for (const z of g.zones) {
    if (!z.hostile) continue;
    const dx = p.x - z.x, dy = p.y - z.y, d2 = dx * dx + dy * dy;
    if (d2 < (z.r + 1.5) ** 2) { fx += dx * 3; fy += dy * 3; }
  }
  // sidestep incoming projectiles
  for (const h of g.hostile) {
    const dx = p.x - h.x, dy = p.y - h.y, d2 = dx * dx + dy * dy;
    if (d2 > 12 || dx * h.vx + dy * h.vy <= 0) continue;
    const l = Math.hypot(h.vx, h.vy) || 1, side = (dx * h.vy - dy * h.vx) >= 0 ? 1 : -1;
    fx += (h.vy / l) * side * 2; fy += (-h.vx / l) * side * 2;
  }
  if (melee) {
    let near = null, nd = 64;
    for (const e of g.enemies) {
      const d2 = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d2 < nd) { nd = d2; near = e; }
    }
    if (near) { const d = Math.sqrt(nd) || 1; fx += ((near.x - p.x) / d) * (opts.pull ?? 0.5); fy += ((near.y - p.y) / d) * (opts.pull ?? 0.5); }
  }
  let close = false;
  for (const e of g.enemies) if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (e.boss ? 16 : 4)) { close = true; break; }
  let best = null, bd = close ? 0 : 150;
  for (const gm of g.gems) {
    const d2 = (gm.x - p.x) ** 2 + (gm.y - p.y) ** 2;
    if (d2 < bd) { bd = d2; best = gm; }
  }
  if (best) { const d = Math.sqrt(bd) || 1; fx += ((best.x - p.x) / d) * 1.5; fy += ((best.y - p.y) / d) * 1.5; }
  for (const k of g.pickups) { const d = Math.hypot(k.x - p.x, k.y - p.y) || 1; if (d < 15) { fx += ((k.x - p.x) / d) * 0.5; fy += ((k.y - p.y) / d) * 0.5; } }
  // gentle circling so a calm bot does not stand still
  fx += Math.cos(g.t * 0.3) * 0.05; fy += Math.sin(g.t * 0.3) * 0.05;
  const l = Math.hypot(fx, fy);
  return l < 1e-3 ? { mx: 0, my: 0 } : { mx: fx / l, my: fy / l };
}

// Takes an evolution first, then prefers upgrading weapons it carries, then new weapons, then relics.
export function botChoice(offer) {
  const rank = (c) => (c.kind === 'evolve' ? -1 : c.kind === 'weapon' ? (c.lv > 1 ? 0 : 1) : c.kind === 'gift' ? 1 : c.kind === 'passive' ? 2 : 3);
  let bi = 0;
  offer.forEach((c, i) => { if (rank(c) < rank(offer[bi])) bi = i; });
  return bi;
}

const MELEE_KINDS = new Set(['cone', 'aura', 'pulse', 'smash', 'orbit']);
// True when the hero's hero's starting weapon fights at short range (used by the balance probe).
export const isMelee = (g, p) => MELEE_KINDS.has(WEAPONS[HEROES[p.hero]?.weapon]?.kind);
