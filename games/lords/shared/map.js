// Deterministic map generation: every peer builds the same map from (seed, player count),
// so only the seed (plus player count and size option) travels over the network. Terrain: 0 grass, 1 lush, 2 dirt, 3 sand, 4 water.
import { mulberry32, makeNoise } from './rng.js';

export const T = { GRASS: 0, LUSH: 1, DIRT: 2, SAND: 3, WATER: 4 };
export const MINE_SIZE = 3;
export const MINE_DIST = 10;
export const CAMP_SIZE = 2;
// Treasure rings: same kind and amount for every player, so the map stays fair.
export const TREASURES = [{ k: 'gold', amt: 200 }, { k: 'wood', amt: 150 }];
// Camp bonus kinds, handed out in order around the map.
export const CAMP_BONUS = ['dmg', 'armor', 'speed', 'regen'];

// Lobby option: extra tiles on top of the size the player count needs.
export const MAP_SIZES = { normal: 0, large: 32, huge: 64 };

export function mapSize(n, opt = 'normal') {
  return (n <= 2 ? 72 : n <= 4 ? 96 : 128) + (MAP_SIZES[opt] || 0);
}

export function generateMap(seed, nPlayers, opt = 'normal') {
  const rnd = mulberry32(seed);
  const size = mapSize(nPlayers, opt);
  const N = size * size;
  const terrain = new Uint8Array(N);
  const tree = new Uint8Array(N); // 0 none, 1..3 kind+1
  const reserved = new Uint8Array(N); // no trees / water here
  const c = size / 2;
  const idx = (x, y) => y * size + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < size && y < size;
  const nTer = makeNoise(seed ^ 0x51ed);
  const nWood = makeNoise(seed ^ 0x2b7);
  const nWater = makeNoise(seed ^ 0x9e3);

  // Start positions on a circle; two players face each other across the diagonal.
  const starts = [];
  const a0 = nPlayers === 2 ? Math.PI / 4 + (rnd() < 0.5 ? 0 : Math.PI / 2) : rnd() * Math.PI * 2;
  const R = size * (nPlayers === 2 ? 0.34 : 0.37);
  for (let i = 0; i < nPlayers; i++) {
    const a = a0 + (i / nPlayers) * Math.PI * 2;
    starts.push({ x: Math.round(c + Math.cos(a) * R), y: Math.round(c + Math.sin(a) * R), a });
  }

  const disc = (cx, cy, r, fn) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (inside(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) fn(x, y);
      }
    }
  };

  // Gold mines: one per start (outward, slightly to the side) plus expansions.
  const mines = [];
  const addMine = (x, y) => {
    x = Math.max(2, Math.min(size - 5, Math.round(x - 1)));
    y = Math.max(2, Math.min(size - 5, Math.round(y - 1)));
    mines.push({ x, y });
    disc(x + 1, y + 1, 3.5, (px, py) => { reserved[idx(px, py)] = 1; });
  };
  for (const s of starts) {
    // Far enough that gold trips take a few seconds and the hall can't hug the mine.
    const side = rnd() < 0.5 ? -1.1 : 1.1;
    const a = s.a + side;
    addMine(s.x + Math.cos(a) * MINE_DIST, s.y + Math.sin(a) * MINE_DIST);
    s.mineSide = side;
  }
  for (let i = 0; i < nPlayers; i++) {
    const a = a0 + ((i + 0.5) / nPlayers) * Math.PI * 2;
    const r = size * (nPlayers === 2 ? 0.3 : 0.27);
    addMine(c + Math.cos(a) * r, c + Math.sin(a) * r);
  }
  if (nPlayers >= 3) addMine(c, c);

  // Neutral camps between neighbouring bases and rare treasure chests. Both follow the rotation
  // of the start circle, so every player has the same distances to them.
  const clampT = (v) => Math.max(4, Math.min(size - 5, Math.round(v)));
  const camps = [];
  // Bonus kinds in a per-map order (own random stream, so the rest of the map stays the same):
  // small games do not always get damage and armour only.
  const kinds = [...CAMP_BONUS];
  const rk = mulberry32(seed ^ 0xca3b);
  for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(rk() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  for (let i = 0; i < nPlayers; i++) {
    const a = a0 + ((i + 0.5) / nPlayers) * Math.PI * 2;
    const r = size * (nPlayers === 2 ? 0.17 : 0.16);
    const x = clampT(c + Math.cos(a) * r), y = clampT(c + Math.sin(a) * r);
    camps.push({ x: x - 1, y: y - 1, b: kinds[i % kinds.length] });
    disc(x, y, 4.5, (px, py) => { reserved[idx(px, py)] = 1; });
  }
  const treasures = [];
  TREASURES.forEach((t, k) => {
    for (let i = 0; i < nPlayers; i++) {
      const a = a0 + ((i + (k ? -0.25 : 0.25)) / nPlayers) * Math.PI * 2;
      const r = size * (k ? 0.22 : 0.36);
      const x = clampT(c + Math.cos(a) * r), y = clampT(c + Math.sin(a) * r);
      treasures.push({ x: x + 0.5, y: y + 0.5, k: t.k, amt: t.amt });
      disc(x, y, 1.5, (px, py) => { reserved[idx(px, py)] = 1; });
    }
  });

  for (const s of starts) disc(s.x, s.y, 9, (x, y) => { reserved[idx(x, y)] = 1; });

  // Ground materials.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = nTer(x * 0.07, y * 0.07);
      terrain[idx(x, y)] = v > 0.66 ? T.LUSH : v < 0.3 ? T.DIRT : T.GRASS;
    }
  }
  for (const s of starts) disc(s.x, s.y, 6.5, (x, y) => { terrain[idx(x, y)] = T.DIRT; });
  for (const cp of camps) disc(cp.x + 1, cp.y + 1, 3, (x, y) => { terrain[idx(x, y)] = T.DIRT; });

  // Lakes away from bases and mines.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(x, y);
      if (reserved[i]) continue;
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (edge < 3) continue;
      if (nWater(x * 0.06, y * 0.06) > 0.74) terrain[i] = T.WATER;
    }
  }
  // Sand shore.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (terrain[idx(x, y)] === T.WATER) continue;
      let shore = false;
      for (let dy = -1; dy <= 1 && !shore; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (inside(x + dx, y + dy) && terrain[idx(x + dx, y + dy)] === T.WATER) { shore = true; break; }
      }
      if (shore) terrain[idx(x, y)] = T.SAND;
    }
  }

  const kindAt = (x, y) => 1 + (nWood(x * 0.21 + 50, y * 0.21) > 0.52 ? 2 : (x * 7 + y * 13) % 2);
  // Forests: noise patches, a dense border, and a wood line behind every base.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(x, y);
      if (reserved[i] || terrain[i] === T.WATER) continue;
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      const v = nWood(x * 0.09, y * 0.09);
      if (edge < 2 || v > 0.63 || (edge < 5 && v > 0.45)) tree[i] = kindAt(x, y);
    }
  }
  for (const s of starts) {
    const a = s.a - s.mineSide * 1.6;
    const fx = s.x + Math.cos(a) * 10, fy = s.y + Math.sin(a) * 10;
    disc(fx, fy, 4.5, (x, y) => {
      const i = idx(x, y);
      if (terrain[i] !== T.WATER && (x - s.x) ** 2 + (y - s.y) ** 2 > 7.5 ** 2) tree[i] = kindAt(x, y);
    });
  }
  // Mines stay clear of trees on their footprint and one tile around it.
  for (const m of mines) {
    for (let y = m.y - 1; y <= m.y + MINE_SIZE; y++) for (let x = m.x - 1; x <= m.x + MINE_SIZE; x++) {
      if (inside(x, y)) { tree[idx(x, y)] = 0; if (terrain[idx(x, y)] === T.WATER) terrain[idx(x, y)] = T.SAND; }
    }
  }

  // Two-player maps are point-symmetric around the centre: the half of start 0 is mirrored onto
  // the other half, with mines, camps, chests and the second start, so neither side has more
  // wood or shorter gold trips.
  const mirror = nPlayers === 2;
  if (mirror) {
    const vx = starts[0].x - c, vy = starts[0].y - c;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const side = (x + 0.5 - c) * vx + (y + 0.5 - c) * vy;
        const j = idx(size - 1 - x, size - 1 - y), i = idx(x, y);
        if (side > 0 || (side === 0 && i < j)) { terrain[j] = terrain[i]; tree[j] = tree[i]; }
      }
    }
    starts[1].x = size - starts[0].x;
    starts[1].y = size - starts[0].y;
    const flipRect = (o, n) => { o.x = size - n - o.x; o.y = size - n - o.y; };
    for (let k = 0; k + 1 < mines.length; k += 2) { Object.assign(mines[k + 1], mines[k]); flipRect(mines[k + 1], MINE_SIZE); }
    Object.assign(camps[1], { x: camps[0].x, y: camps[0].y });
    flipRect(camps[1], CAMP_SIZE);
    for (let k = 0; k + 1 < treasures.length; k += 2) Object.assign(treasures[k + 1], { x: size - treasures[k].x, y: size - treasures[k].y });
    for (const m of mines) {
      for (let y = m.y - 1; y <= m.y + MINE_SIZE; y++) for (let x = m.x - 1; x <= m.x + MINE_SIZE; x++) {
        if (inside(x, y)) { tree[idx(x, y)] = 0; if (terrain[idx(x, y)] === T.WATER) terrain[idx(x, y)] = T.SAND; }
      }
    }
  }

  // Every base must reach every other base without cutting trees: carve corridors if needed.
  const mineAt = new Uint8Array(N);
  for (const m of mines) for (let y = m.y; y < m.y + MINE_SIZE; y++) for (let x = m.x; x < m.x + MINE_SIZE; x++) mineAt[idx(x, y)] = 1;
  for (const cp of camps) for (let y = cp.y; y < cp.y + CAMP_SIZE; y++) for (let x = cp.x; x < cp.x + CAMP_SIZE; x++) mineAt[idx(x, y)] = 1;
  const open = (i) => !tree[i] && terrain[i] !== T.WATER && !mineAt[i];
  const flood = (sx, sy) => {
    const seen = new Uint8Array(N);
    const q = [idx(sx, sy)];
    seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop();
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (!inside(nx, ny)) continue;
        const j = idx(nx, ny);
        if (!seen[j] && open(j)) { seen[j] = 1; q.push(j); }
      }
    }
    return seen;
  };
  const carve = (ax, ay, bx, by, again = mirror) => {
    if (again) carve(size - ax, size - ay, size - bx, size - by, false);
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let k = 0; k <= steps; k++) {
      const px = ax + ((bx - ax) * k) / steps, py = ay + ((by - ay) * k) / steps;
      disc(px, py, 1.5, (x, y) => {
        const i = idx(x, y);
        if (mineAt[i]) return;
        tree[i] = 0;
        if (terrain[i] === T.WATER) terrain[i] = T.SAND;
      });
    }
  };
  // Cut-off bases, camps and chests get a straight corridor to the centre and on to base 0.
  const targets = [...starts, ...camps.map((cp) => ({ x: cp.x + 1, y: cp.y + CAMP_SIZE })), ...treasures.map((t) => ({ x: Math.floor(t.x), y: Math.floor(t.y) }))];
  for (let pass = 0; pass < targets.length; pass++) {
    const seen = flood(starts[0].x, starts[0].y);
    const bad = targets.find((s) => !seen[idx(s.x, s.y)]);
    if (!bad) break;
    carve(bad.x, bad.y, c, c);
    carve(c, c, starts[0].x, starts[0].y);
  }

  const trees = [];
  for (let i = 0; i < N; i++) if (tree[i]) trees.push([i % size, (i / size) | 0, tree[i] - 1]);
  return { seed, size, terrain, trees, mines, camps, treasures, starts: starts.map(({ x, y }) => ({ x, y })) };
}
