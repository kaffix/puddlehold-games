// Client-only village life: villagers, chickens and sheep (the castle bakes in its own wall
// guards). Pure decoration, never part of the simulation, so clients may differ.
import { STYLE } from './style.js';
import { CASTLE, LANES } from '../../shared/map.js';
import { villagerSprite } from './sprites.js';
import { asset, onAssets, onAssetsUpdate, wantAssets, assetPending, reportMissing } from './assets.js';
import { hasDirSet } from './sprites.js';
import { headingDir, viewFor } from './facing.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nearLane(x, y, d) {
  for (const l of LANES) {
    const pts = [l.barracks, ...l.path, CASTLE];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
      if (Math.hypot(x - a.x - dx * t, y - a.y - dy * t) < d) return true;
    }
  }
  return false;
}

// Sheet frame of a hen or sheep: the walk cycle while moving (6 frames in 0.5 s, 2 frames on
// the early sheets), otherwise a peck / graze (`_eat1..N`) in the middle of each pause, else the
// standing pose, cycling `_idle1..N` at 3 fps when the sheet has them. Frame counts are looked
// up once per sheet load.
const animalFrames = new Map();
onAssets(() => animalFrames.clear());
onAssetsUpdate(() => animalFrames.clear());
// `view` (s, se, ne, n) picks that view's walk or idle frames; null when the sheet lacks them
// or the animal is eating (eating is drawn from the side), so the caller falls back.
function animalSprite(kind, a, moving, view = null) {
  wantAssets(kind);
  const pre = view && view !== 'e' ? `${view}_` : '';
  const ck = `${kind}|${pre}`;
  let n = animalFrames.get(ck);
  if (!n) {
    // Only frames of the set that draws the animal's side idle count: a style whose other
    // views are missing falls back to its own mirrored side view, not the fallback's frames.
    const own = asset(`${kind}_idle1`) || asset(kind);
    const ownKey = (k) => { const a = asset(k); return !!a && (!own || a.set === own.set); };
    n = { walk: 0, eat: 0, idle: 0 };
    while (ownKey(`${kind}_${pre}walk${n.walk + 1}`)) n.walk++;
    while (ownKey(`${kind}_${pre}eat${n.eat + 1}`)) n.eat++;
    while (ownKey(`${kind}_${pre}idle${n.idle + 1}`)) n.idle++;
    animalFrames.set(ck, n);
  }
  if (moving) {
    if (n.walk) return asset(`${kind}_${pre}walk${(Math.floor(a.walk * n.walk * 2) % n.walk) + 1}`);
    if (pre) return null;
    return asset(`${kind}_${Math.floor(a.walk * (kind === 'hen' ? 12 : 7)) % 2}`) || asset(kind);
  }
  const eating = a.wait < a.pause * 0.7 && a.wait > a.pause * 0.2;
  if (eating && (n.eat || pre)) return n.eat ? asset(`${kind}_${pre}eat${(Math.floor((a.pause - a.wait) * 4) % n.eat) + 1}`) : null;
  if (n.idle) return asset(`${kind}_${pre}idle${(Math.floor(Math.max(0, a.pause - a.wait) * 3) % n.idle) + 1}`);
  if (pre) return null;
  return asset(kind) || asset(`${kind}_0`);
}

export class Ambient {
  constructor(decor) {
    const rand = rng(1234);
    this.rand = rand;
    this.agents = [];
    const houses = decor.filter((d) => d.kind === 'house');
    // Villagers stay out of the lanes so they never read as creeps in the fight.
    const blocked = (x, y) => houses.some((h) => Math.hypot(h.x - x, h.y - y) < 1.6) || nearLane(x, y, 3.2) || Math.hypot(x - CASTLE.x, y - CASTLE.y) < 9;
    const add = (kind, hx, hy, radius, speed, v) => {
      for (let tries = 0; tries < 12; tries++) {
        const a = rand() * Math.PI * 2, r = 1.8 + rand() * radius;
        const x = hx + Math.cos(a) * r, y = hy + Math.sin(a) * r;
        if (blocked(x, y)) continue;
        this.agents.push({ kind, hx, hy, radius, speed, v, x, y, tx: x, ty: y, wait: rand() * 3, pause: 3, walk: 0, left: false, blocked });
        return;
      }
    };
    for (const h of houses) {
      if (rand() < 0.1 + 0.8 * STYLE.decor) add('villager', h.x, h.y, 4, 0.7 + rand() * 0.4, Math.floor(rand() * 12));
      const hens = Math.floor(rand() * 3.5 * STYLE.decor);
      for (let i = 0; i < hens; i++) add('chicken', h.x, h.y, 2.5, 0.9, Math.floor(rand() * 2));
    }
    // A few flocks of sheep in the quieter meadows.
    for (let f = 0, n = 0; f < 40 && n < Math.ceil(5 * STYLE.decor); f++) {
      const x = 12 + rand() * 104, y = 12 + rand() * 104;
      if (blocked(x, y) || nearLane(x, y, 8) || Math.hypot(x - CASTLE.x, y - CASTLE.y) < 20) continue;
      n++;
      const size = 2 + Math.floor(rand() * 4 * STYLE.decor);
      for (let i = 0; i < size; i++) add('sheep', x, y, 3, 0.35, Math.floor(rand() * 3));
    }
  }

  update(dt) {
    const rand = this.rand;
    for (const a of this.agents) {
      if (a.wait > 0) { a.wait -= dt; continue; }
      const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
      if (d < 0.05) {
        a.wait = a.kind === 'chicken' ? rand() * 1.5 : 1 + rand() * 4;
        a.pause = a.wait;
        for (let tries = 0; tries < 6; tries++) {
          const ang = rand() * Math.PI * 2, r = rand() * a.radius;
          const x = a.hx + Math.cos(ang) * (1.8 + r), y = a.hy + Math.sin(ang) * (1.8 + r);
          if (!a.blocked(x, y)) { a.tx = x; a.ty = y; break; }
        }
        continue;
      }
      const step = Math.min(d, a.speed * dt);
      a.x += (dx / d) * step;
      a.y += (dy / d) * step;
      a.walk += dt;
      // Screen-space facing: moving towards -x on screen means x - y decreases.
      a.left = dx - dy < 0;
      a.dir = headingDir(dx, dy) || a.dir;
    }
  }

  items(bounds) {
    const out = [];
    for (const a of this.agents) {
      if (a.x < bounds.x0 || a.x > bounds.x1 || a.y < bounds.y0 || a.y > bounds.y1) continue;
      const moving = a.wait <= 0;
      // Figures with a directional sheet face the way they walk (see facing.js); a pose the
      // sheet lacks falls back to the side view with the screen-space facing.
      const type = a.kind === 'villager' ? `vill${(a.v % 6) + 1}` : a.kind === 'chicken' ? 'hen' : 'sheep';
      // a figure whose sheet is still on its way is not drawn, nor one the sheets lack
      if (assetPending(type)) { wantAssets(type); continue; }
      const v = hasDirSet(type) ? viewFor(a.dir || (a.left ? 'w' : 'e')) : null;
      let img = null, left = a.left, lean = 1;
      if (v && v.view !== 'e') {
        img = a.kind === 'villager' ? villagerSprite(a.v, moving ? a.walk : Math.max(0, a.pause - a.wait) + a.v * 0.37, moving, v.view) : animalSprite(type, a, moving, v.view);
        if (img) { left = v.mirror; lean = v.view === 's' || v.view === 'n' ? 0 : 1; }
      }
      if (!img) {
        if (a.kind === 'villager') img = villagerSprite(a.v, moving ? a.walk : Math.max(0, a.pause - a.wait) + a.v * 0.37, moving);
        else img = animalSprite(type, a, moving);
      }
      if (!img) { reportMissing(type, type); continue; }
      const amb = { img, x: a.x, y: a.y, z: 0, left, lean, shadow: a.kind !== 'chicken', r: a.kind === 'villager' ? 0.36 : 0.3 };
      if (a.kind === 'villager') { amb.walk = a.walk; amb.moving = moving; }
      out.push({ depth: a.x + a.y, amb });
    }
    return out;
  }
}
