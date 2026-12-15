// Land II, the sultanate (13.11.2026 "Land II/III"): a desert coast. The walled Basar in the
// west with its covered market, above it the palace quarter with gardens and villas, a river
// running south through green gardens to the sea, the camel market with paddock and race track
// east of the river, the harbour on the coast, an oasis far east, the dune road along the north
// and a rocky valley in the far west. Same tile size as Land I (world.js W x H). Called from
// buildWorld with its helper kit; returns the quarter of a tile (districts, VILLAGES order).
// world.js imports this file, so its W and H are not set yet while this module loads (same map size).
import { G, FOOT } from './world.js';
const W = 2048, H = 1152;

// quarters in VILLAGES order: 0 Basar, 1 Palast, 2 Kamelmarkt, 3 Gärten, 4 Oase, 5 Hafen,
// 6 Dünenstraße, 7 Felsental
export const BASAR = { x: 300, y: 420, w: 440, h: 360 };
export const PALAST = { cx: 520, cy: 210, rx: 300, ry: 135 };
export const KMARKT = { x: 1330, y: 400, w: 360, h: 230 };
// the camel market's square sits on the crossing of the east road (y 520) and the north-south road (x 1507)
export const KSQUARE = { x: 1490, y: 507, w: 34, h: 26 };
export const KPADDOCK = { x: KMARKT.x + 250, y: KMARKT.y + 30, w: 70, h: 44 };
export const KRENN = { cx: 1510, cy: 790, rx: 140, ry: 60 };
export const OASE = { cx: 1840, cy: 260, r: 34 };
export const COAST = 1010; // the sea begins about here
export const HAFEN = { x: 380, y: COAST - 70, w: 560, h: 70 };
export const DUNES = { x: 1250, y: 0, w: W - 1250, h: 330 };
export const ROCKS = { x: 0, y: 0, w: 250, h: H };
// the river: from the dunes in the north, round the gardens, into the sea
const RIVER = [[1180, -10], [1225, 140], [1150, 290], [1205, 440], [1110, 600], [1170, 760], [1060, 900], [1030, COAST + 40]];

const inside = (r, x, y, m = 0) => x >= r.x - m && y >= r.y - m && x < r.x + r.w + m && y < r.y + r.h + m;
const inEll = (e, x, y, s = 1) => ((x - e.cx) / (e.rx * s)) ** 2 + ((y - e.cy) / (e.ry * s)) ** 2 < 1;
function segDist(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}
const coastY = (x, nz) => COAST + Math.sin(x / 90) * 10 + (nz(x / 40, 3.3) - 0.5) * 16;

export function districtOf(x, y) {
  if (inside(BASAR, x, y, 10)) return 0;
  if (inEll(PALAST, x, y, 1.05)) return 1;
  if (inside(KMARKT, x, y, 10) || inEll(KRENN, x, y, 1.4)) return 2;
  if (inside(HAFEN, x, y, 20) || y > COAST - 80) return 5;
  if ((x - OASE.cx) ** 2 + (y - OASE.cy) ** 2 < 170 ** 2) return 4;
  if (inside(DUNES, x, y)) return 6;
  if (x < ROCKS.w) return 7;
  return 3; // gardens along the river
}

export const VILLAGES_II = [
  { x: BASAR.x + BASAR.w / 2, y: BASAR.y + BASAR.h / 2 + 30, name: 'Basar' }, { x: PALAST.cx, y: PALAST.cy + 70, name: 'Palast' },
  { x: KMARKT.x + KMARKT.w / 2, y: KMARKT.y + KMARKT.h / 2, name: 'Kamelmarkt' }, { x: 950, y: 520, name: 'Gärten' },
  { x: OASE.cx, y: OASE.cy + 50, name: 'Oase' }, { x: HAFEN.x + HAFEN.w / 2, y: HAFEN.y + 30, name: 'Hafen' },
  { x: 1650, y: 140, name: 'Dünenstraße' }, { x: 130, y: 560, name: 'Felsental' },
];

export function laySultanat(k, out) {
  const { fuhrhof, rand, nz, nz2, ground, solid, road, zone, horseSpots, boards, routes, idx, ok, set, rect, mark, isWater, roadRect, path, free, place, placeFree, near, pick, fillHouses } = k;
  k.sandOk();
  const { START, VILLAGES, HEHLERS, PAINTERS, CRIERS } = out;
  VILLAGES.length = 0; VILLAGES.push(...VILLAGES_II);
  const STYLE = {
    town: { sq: ['s_house_ochre', 's_house_white', 's_house_pink', 's_house_sand'], long: ['s_long_ochre', 's_long_white', 's_long_pink'], big: ['s_villa', 's_warehouse', 's_caravan'] },
    rich: { sq: ['s_house_white', 's_house_white', 's_house_pink'], long: ['s_long_white', 's_long_pink'], big: ['s_villa', 's_villa'] },
    country: { sq: ['s_house_ochre', 's_house_sand', 's_house_sand'], long: ['s_long_ochre'], big: ['s_shade', 's_caravan'] },
  };
  const stalls = ['s_stall_carpet', 's_stall_spice', 's_stall_pots', 's_stall_fruit'];
  // on a paved square the board may stand on the road, only solid ground is in the way
  const onFloor = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j)) return false; return true; };
  // a prop on a paved square, wherever nothing solid stands
  const placeOn = (kk, x, y) => { const [w, h] = FOOT[kk]; if (onFloor(x, y, w, h)) place(kk, x, y); };
  // stalls along the top and the bottom edge of a square and four in its quarters, the roads through it kept free
  const stallRows = (Q, cx, cy) => {
    let n = 0;
    for (let x = Q.x + 1; x + 3 <= Q.x + Q.w - 1; x += 4) {
      if (Math.abs(x + 1.5 - cx) < 4) continue;
      placeOn(stalls[n % 4], x, Q.y + 1); placeOn(stalls[(n + 2) % 4], x, Q.y + Q.h - 3); n++;
    }
    for (const [dx, dy] of [[-11, -5], [8, -5], [-11, 3], [8, 3]]) placeOn(stalls[n++ % 4], cx + dx, cy + dy);
  };
  const board = (x, y, d, r = 10, sq = false) => {
    const a = near(3, 3, x, y, r, sq ? onFloor : free);
    if (a) { place('s_board', a[0], a[1]); boards.push({ x: a[0] + 1.5, y: a[1] + 2.5, d }); }
  };

  // ---- sand everywhere, the river, the sea, green banks ----
  ground.fill(G.sand);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const kk = idx(x, y);
    const cy = coastY(x, nz);
    const rd = y < cy + 30 ? segDist(x, y, RIVER) : Infinity;
    const rw = 8 + 3 * nz(x / 30, y / 30);
    if (y > cy || rd < rw) { ground[kk] = G.water; solid[kk] = 2; continue; }
    if (rd < rw + 55 + 25 * nz2(x / 40, y / 40) && y < cy - 30) ground[kk] = G.lush; // irrigated gardens
    else if (nz2(x / 22, y / 22) > 0.7 && x > ROCKS.w) ground[kk] = G.dirt; // stony patches
  }
  // the oasis pond and its green ring
  for (let y = OASE.cy - 90; y < OASE.cy + 90; y++) for (let x = OASE.cx - 90; x < OASE.cx + 90; x++) {
    if (!ok(x, y)) continue;
    const d = Math.hypot(x - OASE.cx, (y - OASE.cy) * 1.3) + 6 * (nz(x / 9, y / 9) - 0.5);
    if (d < OASE.r) { ground[idx(x, y)] = G.water; solid[idx(x, y)] = 2; } else if (d < OASE.r + 55) ground[idx(x, y)] = G.lush;
  }
  // the rocky valley in the west: dark stone ground in streaks
  for (let y = 0; y < H; y++) for (let x = 0; x < ROCKS.w + 30; x++) {
    if (x > ROCKS.w - 30 * nz(3, y / 50)) continue;
    if (nz2(x / 30 + 9, y / 30) > 0.45 && !isWater(x, y)) set(x, y, G.dark);
  }

  // ---- towns' ground ----
  rect(BASAR.x, BASAR.y, BASAR.w, BASAR.h, G.cobble); mark(zone, BASAR.x - 6, BASAR.y - 6, BASAR.w + 12, BASAR.h + 12);
  for (let y = PALAST.cy - PALAST.ry; y < PALAST.cy + PALAST.ry; y++) for (let x = PALAST.cx - PALAST.rx; x < PALAST.cx + PALAST.rx; x++) {
    if (ok(x, y) && inEll(PALAST, x, y, 1.02) && !isWater(x, y)) { zone[idx(x, y)] = 1; ground[idx(x, y)] = G.lush; }
  }
  mark(zone, KMARKT.x - 6, KMARKT.y - 6, KMARKT.w + 12, KMARKT.h + 12);
  mark(zone, HAFEN.x, HAFEN.y - 30, HAFEN.w, HAFEN.h + 60);

  // ---- roads: the coast road, the river road, the dune road and the town links ----
  const MAIN = [
    [[260, 600], [BASAR.x, 600]], [[BASAR.x + BASAR.w, 600], [900, 600], [1110, 560], [KMARKT.x, 520], [KMARKT.x + KMARKT.w, 520], [2030, 520]], // Basar - bridge - camel market - east
    [[BASAR.x + BASAR.w / 2, BASAR.y + BASAR.h], [BASAR.x + BASAR.w / 2, HAFEN.y - 6], [1300, HAFEN.y - 6], [KRENN.cx, KRENN.cy + KRENN.ry + 10], [1900, KRENN.cy + 50]], // south gate - harbour - race track
    [[BASAR.x + BASAR.w / 2, BASAR.y], [PALAST.cx, PALAST.cy + PALAST.ry - 20]], // north gate - palace
    [[1507, 520], [1507, KMARKT.y], [1450, 300], [1600, 180], [OASE.cx - 40, OASE.cy + 40]], // camel market - dunes - oasis
    [[1507, 520], [1507, KMARKT.y + KMARKT.h], [KRENN.cx, KRENN.cy - KRENN.ry - 10]],
  ];
  for (const pts of MAIN) { path(pts, 5, G.cobble); routes.push(pts); }
  const TRACKS = [[[PALAST.cx + PALAST.rx, PALAST.cy], [1000, 260], [1180, 250], [1450, 300]], [[OASE.cx, OASE.cy - 40], [1700, 60], [1300, 40]],
    [[260, 600], [120, 420], [140, 200], [PALAST.cx - PALAST.rx, PALAST.cy]], [[120, 420], [100, 880], [BASAR.x, 900], [BASAR.x + 60, HAFEN.y - 6]], [[900, 600], [930, 900], [BASAR.x + BASAR.w, HAFEN.y - 6]]];
  for (const pts of TRACKS) path(pts, 3, G.dirt);

  // ---- the Basar: wall with towers and four gates, lanes, the covered market in the middle ----
  const B = BASAR, gx = B.x + B.w / 2, gy = 600;
  for (let x = B.x; x + 4 <= B.x + B.w; x += 4) {
    if (Math.abs(x + 2 - gx) > 9) { place('s_wall_h', x, B.y - 2); place('s_wall_h', x, B.y + B.h - 2); }
  }
  for (let y = B.y; y + 5 <= B.y + B.h; y += 5) {
    if (Math.abs(y + 2.5 - gy) > 6) { place('s_wall_v', B.x - 2, y); place('s_wall_v', B.x + B.w, y); }
  }
  for (const [tx, ty] of [[B.x - 3, B.y - 3], [B.x + B.w - 2, B.y - 3], [B.x - 3, B.y + B.h - 3], [B.x + B.w - 2, B.y + B.h - 3]]) place('s_tower', tx, ty);
  for (let x = B.x + 60; x < B.x + B.w - 40; x += 80) if (Math.abs(x - gx) > 20) { place('s_tower', x, B.y - 3); place('s_tower', x, B.y + B.h - 3); }
  place('s_gatehouse', gx - 6, B.y - 3, (i) => i < 4 || i > 8); place('s_gatehouse', gx - 6, B.y + B.h - 3, (i) => i < 4 || i > 8);
  for (const sx of [B.x - 4, B.x + B.w - 1]) { place('s_tower', sx, gy - 9); place('s_tower', sx, gy + 6); }
  // lanes: a grid with a crooked jitter, the market square in the middle
  const LX = [], LY = [];
  for (let x = B.x + 30; x < B.x + B.w - 20; x += 46 + Math.floor(rand() * 10)) LX.push(x);
  for (let y = B.y + 30; y < B.y + B.h - 20; y += 40 + Math.floor(rand() * 8)) LY.push(y);
  for (const x of LX) roadRect(x, B.y + 2, 3, B.h - 4, G.dirt);
  for (const y of LY) roadRect(B.x + 2, y, B.w - 4, 3, G.dirt);
  roadRect(gx - 2, B.y, 5, B.h); roadRect(B.x, gy - 2, B.w, 5);
  // the market square: close rows of stalls round the well, like the Altstadt square of Land I
  const SQ = { x: gx - 15, y: gy - 11, w: 30, h: 22 };
  roadRect(SQ.x, SQ.y, SQ.w, SQ.h);
  stallRows(SQ, gx, gy);
  place('s_well', gx - 1, gy - 7);
  for (const [kk, dx, dy] of [['pots', -12, -6], ['carpets', 9, -6], ['spices', -12, 6], ['dates', 9, 6], ['s_trough', -6, 7], ['s_lantern', -14, -9], ['s_lantern', 13, -9], ['s_lantern', -14, 8], ['s_lantern', 13, 8], ['barrel', 5, -7], ['crate', -5, -7], ['sacks', 6, 7]]) placeOn(kk, gx + dx, gy + dy);
  board(gx - 11, gy + 3, 0, 6, true);
  horseSpots.push({ x: gx + 6, y: gy + 4.5, owner: true }, { x: gx - 6, y: gy - 3.5, owner: true });
  CRIERS.length = 0; CRIERS.push({ x: gx + 3, y: gy + 2 });
  fillHouses({ x: B.x + 3, y: B.y + 3, w: B.w - 6, h: B.h - 6 }, STYLE.town, 0.95, (x, y) => !inside(SQ, x, y, 3), 1);
  for (let n = 0; n < 700; n++) {
    const x = B.x + 4 + Math.floor(rand() * (B.w - 8)), y = B.y + 4 + Math.floor(rand() * (B.h - 8));
    const kk = pick(['pots', 'carpets', 'spices', 'dates', 's_lantern', 'barrel', 'crate', 'sacks', 'palm']);
    const [w, h] = FOOT[kk];
    if (free(x - 1, y - 1, w + 2, h + 2)) place(kk, x, y);
  }
  for (let n = 0; n < 8; n++) { const s = near(2, 2, B.x + 20 + Math.floor(rand() * (B.w - 40)), B.y + 20 + Math.floor(rand() * (B.h - 40)), 10); if (s) horseSpots.push({ x: s[0] + 1, y: s[1] + 1, owner: rand() < 0.7 }); }

  // ---- the palace quarter: the palace on top, villas in walled gardens ----
  const P = PALAST, palX = P.cx - 20, palY = P.cy - P.ry + 18;
  rect(palX - 6, palY - 4, 52, 22, G.cobble); mark(road, palX - 6, palY + 10, 52, 8);
  place('s_palace', palX, palY);
  roadRect(P.cx - 2, palY + 10, 5, P.ry * 2 - 30);
  for (const [vx, vy] of [[P.cx - 200, P.cy - 30], [P.cx - 120, P.cy + 40], [P.cx + 120, P.cy + 40], [P.cx + 200, P.cy - 30], [P.cx - 60, P.cy + 80], [P.cx + 60, P.cy + 80], [P.cx - 230, P.cy + 40], [P.cx + 230, P.cy + 40]]) {
    const a = near(10, 7, vx, vy, 18);
    if (!a) continue;
    place('s_villa', a[0] + 1, a[1] + 1);
    for (let x = a[0] - 1; x < a[0] + 10; x += 3) placeFree('mudwall_h', x, a[1] + 6);
    horseSpots.push({ x: a[0] + 9.5, y: a[1] + 4.5, owner: true });
  }
  fillHouses({ x: P.cx - P.rx, y: P.cy - P.ry, w: P.rx * 2, h: P.ry * 2 }, STYLE.rich, 0.25, (x, y) => inEll(P, x, y, 0.85) && !(Math.abs(x - P.cx) < 40 && y < palY + 24), 3);
  for (let n = 0; n < 2400; n++) {
    const x = P.cx - P.rx + Math.floor(rand() * P.rx * 2), y = P.cy - P.ry + Math.floor(rand() * P.ry * 2);
    if (!inEll(P, x, y, 0.9)) continue;
    const kk = rand() < 0.4 ? 'palm' : rand() < 0.4 ? 'bush_flower' : rand() < 0.5 ? 'palm_date' : 'flowers';
    const [w, h] = FOOT[kk];
    if (free(x - 1, y - 1, w + 2, h + 2)) place(kk, x, y, kk !== 'flowers', kk === 'flowers' ? { s: 'flowers_' + Math.floor(rand() * 3) } : undefined);
  }
  board(P.cx + 10, P.cy + 70, 1, 12);

  // ---- the camel market: square, paddock, the race track below ----
  const M = KMARKT, S = KSQUARE, PD = KPADDOCK;
  rect(M.x, M.y, M.w, M.h, G.sand); // packed sand: the trader's houses stand on it
  roadRect(S.x, S.y, S.w, S.h);
  roadRect(M.x, 518, M.w, 5);
  const kx = S.x + S.w / 2, ky = S.y + S.h / 2;
  stallRows(S, kx, ky);
  for (const [kk, dx, dy] of [['s_trough', -14, -8], ['s_trough', 11, -8], ['s_well', 10, 6], ['pots', -7, -8], ['carpets', 5, -8], ['spices', -7, 7], ['dates', 5, 7], ['s_lantern', -16, -11], ['s_lantern', 15, -11], ['s_lantern', -16, 10], ['s_lantern', 15, 10], ['sacks', -4, 5], ['crate', 3, -6]]) placeOn(kk, kx + dx, ky + dy);
  board(kx - 13, ky + 6, 2, 6, true);
  horseSpots.push({ x: kx - 8, y: ky - 3.5, owner: true }, { x: kx + 8, y: ky + 4.5, owner: true }, { x: kx + 9, y: ky - 3.5, owner: true });
  Object.assign(START, { x: kx - 5.5, y: ky + 5.5 });
  CRIERS.push({ x: START.x - 9, y: START.y - 4 });
  fuhrhof('s_caravan', S.x + S.w + 4, S.y + 10);
  rect(PD.x, PD.y, PD.w, PD.h, G.dirt); mark(road, PD.x, PD.y, PD.w, PD.h);
  for (let x = PD.x; x + 3 <= PD.x + PD.w; x += 3) { place('mudwall_h', x, PD.y - 1); if (Math.abs(x - (PD.x + PD.w / 2)) > 4) place('mudwall_h', x, PD.y + PD.h); }
  for (let y = PD.y; y + 2 <= PD.y + PD.h; y += 2) { place('mudwall_v', PD.x - 1, y); place('mudwall_v', PD.x + PD.w, y); }
  for (let i = 0; i < 9; i++) horseSpots.push({ x: PD.x + 10 + (i % 3) * 22, y: PD.y + 9 + Math.floor(i / 3) * 12, owner: true });
  place('s_caravan', PD.x + 2, PD.y - 7, false); place('s_shade', PD.x + 14, PD.y - 6);
  fillHouses({ x: M.x + 3, y: M.y + 3, w: M.w - 6, h: M.h - 6 }, STYLE.town, 0.8, (x, y) => !inside(S, x, y, 4) && !inside(PD, x, y, 8) && Math.abs(y - 520) > 6, 1);
  const R = KRENN;
  for (let y = R.cy - R.ry - 8; y <= R.cy + R.ry + 8; y++) for (let x = R.cx - R.rx - 8; x <= R.cx + R.rx + 8; x++) {
    const e = ((x - R.cx) / R.rx) ** 2 + ((y - R.cy) / R.ry) ** 2, ei = ((x - R.cx) / (R.rx - 12)) ** 2 + ((y - R.cy) / (R.ry - 12)) ** 2;
    if (e < 1 && ei >= 1) { set(x, y, G.dirt); road[idx(x, y)] = 1; } else if (ei < 1) set(x, y, G.lush);
  }
  mark(zone, R.cx - R.rx - 10, R.cy - R.ry - 10, R.rx * 2 + 20, R.ry * 2 + 20);
  place('s_grandstand', R.cx - 5, R.cy - R.ry - 4); place('s_grandstand', R.cx - 24, R.cy - R.ry - 4);
  place('s_finish', R.cx + 3, R.cy + R.ry - 13, false); place('s_finish', R.cx + 3, R.cy + R.ry, false);

  // ---- the harbour: warehouses on the quay, piers with dhows ----
  const qy = HAFEN.y;
  for (let x = HAFEN.x + 4; x < HAFEN.x + HAFEN.w - 10; x += 11) {
    const kk = rand() < 0.45 ? 's_warehouse' : pick(['s_long_ochre', 's_long_white', 's_house_sand', 's_house_ochre']);
    const [w, h] = FOOT[kk];
    if (free(x, qy - h - 9, w, h)) place(kk, x, qy - h - 9);
  }
  for (let x = HAFEN.x; x < HAFEN.x + HAFEN.w; x++) for (let y = qy + 2; y < qy + 90 && !isWater(x, y); y++) { set(x, y, G.cobble); road[idx(x, y)] = 1; }
  // warehouses on the quay itself, lanes between them down to the piers
  for (let x = HAFEN.x + 8; x < HAFEN.x + HAFEN.w - 12; x += 23) placeOn(rand() < 0.6 ? 's_warehouse' : 's_long_ochre', x, qy + 5);
  let pierN = 0;
  for (let x = HAFEN.x + 30; x < HAFEN.x + HAFEN.w - 20; x += 46) {
    let y = qy + 3;
    while (y < qy + 100 && !isWater(x + 2, y)) y++;
    if (!isWater(x + 2, y)) continue;
    let n = 0;
    for (; n < 6 && isWater(x + 2, y + n * 2 + 3); n++) {
      place('s_pier', x, y + n * 2, false);
      for (let j = y + n * 2; j < y + n * 2 + 2; j++) for (let i = x; i < x + 4; i++) if (ok(i, j)) { solid[idx(i, j)] = 0; k.bridge[idx(i, j)] = 1; }
    }
    if (n >= 3) place(pierN++ % 2 ? 'dhow_ship' : 'felucca', x + 5, y + 3, false);
  }
  for (let y = qy + 8; y < qy + 60; y += 7) for (let x = HAFEN.x + 6; x < HAFEN.x + HAFEN.w - 8; x += 8) {
    if (rand() < 0.35) continue;
    const kk = pick(['pots', 'carpets', 'spices', 'dates', 'barrel', 'crate', 'sacks', 's_lantern']);
    const [w, h] = FOOT[kk];
    let okq = true;
    for (let j = y - 1; j <= y + h && okq; j++) for (let i = x - 1; i <= x + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j) || ground[idx(i, j)] !== G.cobble) { okq = false; break; }
    if (okq) place(kk, x, y);
  }
  board(HAFEN.x + HAFEN.w / 2 + 8, qy - 1, 5, 10);

  // ---- the oasis: palms round the pond, a few huts and a caravanserai ----
  for (let n = 0; n < 700; n++) {
    const t = rand() * Math.PI * 2, r = OASE.r + 4 + rand() * 50, x = Math.round(OASE.cx + Math.cos(t) * r), y = Math.round(OASE.cy + Math.sin(t) * r / 1.3);
    const kk = rand() < 0.6 ? pick(['palm', 'palm2', 'palm_date']) : pick(['bush_flower', 'shrub_dry']);
    const [w, h] = FOOT[kk];
    if (free(x - 1, y - 1, w + 2, h + 2)) place(kk, x, y);
  }
  for (const [hx, hy] of [[-70, 60], [60, 66], [-20, 80], [90, 10], [-100, 0]]) {
    const a = near(10, 6, OASE.cx + hx, OASE.cy + hy, 16);
    if (a) { place(pick(['s_house_sand', 's_shade', 's_house_ochre']), a[0] + 1, a[1] + 1); mark(zone, a[0] - 4, a[1] - 4, 18, 14); }
  }
  const cs = near(10, 6, OASE.cx - 20, OASE.cy + 100, 20);
  if (cs) { place('s_caravan', cs[0] + 1, cs[1] + 1); horseSpots.push({ x: cs[0] + 10, y: cs[1] + 7, owner: true }); }
  board(OASE.cx + 10, OASE.cy + 70, 4, 14);

  // ---- the dune road: rocks, dry shrubs, a caravanserai halfway ----
  const cv = near(10, 6, 1600, 200, 30);
  if (cv) { place('s_caravan', cv[0] + 1, cv[1] + 1); place('s_trough', cv[0] + 3, cv[1] + 6); horseSpots.push({ x: cv[0] + 10, y: cv[1] + 8, owner: true }); }
  board(1640, 150, 6, 16);
  // ---- the rocky valley: hideouts between rocks ----
  board(150, 560, 7, 20);
  for (const [hx, hy] of [[110, 300], [160, 760], [90, 980], [180, 120]]) {
    const a = near(9, 6, hx, hy, 20);
    if (a) { place(pick(['s_house_sand', 's_house_ochre']), a[0] + 2, a[1] + 1); mark(zone, a[0] - 6, a[1] - 6, 21, 18); }
  }
  // ---- gardens along the river: farmsteads, palm groves, date stands ----
  for (let n = 0; n < 160; n++) {
    const x = 760 + Math.floor(rand() * 600), y = 100 + Math.floor(rand() * 820);
    if (ground[idx(x, y)] !== G.lush || zone[idx(x, y)]) continue;
    const a = near(9, 7, x, y, 10);
    if (!a) continue;
    place(pick(STYLE.country.sq), a[0] + 1, a[1] + 1);
    placeFree('s_trough', a[0] + 7, a[1] + 4);
    mark(zone, a[0] - 4, a[1] - 4, 17, 14);
    if (rand() < 0.5) horseSpots.push({ x: a[0] + 8, y: a[1] + 6, owner: true });
  }
  board(VILLAGES_II[3].x, VILLAGES_II[3].y, 3, 40);

  // ---- the Hehler's yards and the dye yards ----
  const yard = (sx, sy) => {
    const a = near(16, 20, sx, sy, 50);
    if (!a) return null;
    const r = { x: a[0] + 1, y: a[1] + 1, w: 14, h: 18 };
    rect(r.x, r.y, r.w, r.h, G.mud); mark(road, r.x, r.y, r.w, r.h); mark(zone, r.x - 6, r.y - 6, r.w + 12, r.h + 12);
    HEHLERS.push(r);
    place('dates', r.x + 9, r.y + 1); place('pots', r.x + 2, r.y + 15); place('carpets', r.x + 11, r.y + 15);
    rect(r.x + 4, r.y + 9, 6, 3, G.hay);
    place('stable', r.x + 4, r.y + 9, false, { open: true });
    path([[r.x + 7, r.y + r.h], [r.x + 7, r.y + r.h + 6]], 3, G.dirt);
    return r;
  };
  for (const [sx, sy] of [[160, 380], [1760, 640], [880, 860]]) yard(sx, sy);
  for (const [sx, sy] of [[820, 470], [1720, 420], [520, 880]]) {
    const a = near(10, 10, sx, sy, 40);
    if (!a) continue;
    const pt = { x: a[0] + 1, y: a[1] + 1, w: 8, h: 8 };
    rect(pt.x, pt.y, pt.w, pt.h, G.dark); mark(road, pt.x, pt.y, pt.w, pt.h);
    place('s_dye', pt.x + 1, pt.y - 1); place('pots', pt.x + 7, pt.y + 1);
    PAINTERS.push(pt);
  }
  // every yard gets a lane out to the nearest road
  for (const r of [...HEHLERS, ...PAINTERS]) {
    const sx = Math.round(r.x + r.w / 2), sy = r.y + r.h + 1;
    let best = null;
    for (let d = 2; d < 60 && !best; d++) for (let j = -d; j <= d && !best; j++) for (let i = -d; i <= d; i++) {
      const x = sx + i, y = sy + j;
      if (ok(x, y) && road[idx(x, y)] && !inside(r, x, y, 1)) { best = [x, y]; break; }
    }
    if (best) path([[sx, sy], [sx, best[1]], best], 3, G.dirt);
  }

  // ---- bridges get a gate tower each side ----
  const seen = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const k0 = idx(x, y);
    if (!k.bridge[k0] || seen[k0] || inside(HAFEN, x, y, 40)) continue;
    let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
    const st = [k0]; seen[k0] = 1;
    while (st.length) {
      const kk = st.pop(), cx = kk % W, cy = (kk - cx) / W; n++;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const k2 of [kk + 1, kk - 1, kk + W, kk - W]) if (k.bridge[k2] && !seen[k2]) { seen[k2] = 1; st.push(k2); }
    }
    if (n < 40 || x1 - x0 > 60 || y1 - y0 > 60) continue;
    if (y1 - y0 > x1 - x0) place('s_gate', Math.round((x0 + x1) / 2) - 3, y0 - 3, (i) => i < 2 || i > 4);
    else { place('s_tower', x0 - 5, y0 - 4); place('s_tower', x1 + 1, y0 - 4); }
  }

  // ---- hamlets out in the desert: a few houses round a well under palms, camels at the trough ----
  const hamlets = [];
  for (let t = 0; t < 4000 && hamlets.length < 16; t++) {
    const x = 260 + Math.floor(rand() * (W - 300)), y = 30 + Math.floor(rand() * (COAST - 120));
    if (ground[idx(x, y)] !== G.sand || zone[idx(x, y)] || hamlets.some((h) => Math.hypot(h.x - x, h.y - y) < 110)) continue;
    if (!free(x - 14, y - 10, 28, 20)) continue;
    hamlets.push({ x, y });
    place('s_well', x - 1, y);
    const spots = [[-12, -8], [3, -9], [-13, 4], [6, 4], [-4, -16]];
    for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i++) placeFree(pick(STYLE.country.sq), x + spots[i][0], y + spots[i][1]);
    placeFree('s_trough', x + 4, y + 1);
    for (let i = 0; i < 9; i++) { const kk = pick(['palm', 'palm2', 'palm_date', 'shrub_dry']); const [w, h] = FOOT[kk]; const px = x - 18 + Math.floor(rand() * 36), py = y - 14 + Math.floor(rand() * 26); if (free(px - 1, py - 1, w + 2, h + 2)) place(kk, px, py); }
    horseSpots.push({ x: x + 5, y: y + 3.5, owner: true });
    mark(zone, x - 20, y - 18, 40, 32);
  }
  // rock outcrops in the dunes and the desert
  for (let t = 0, n = 0; t < 3000 && n < 70; t++) {
    const x = 260 + Math.floor(rand() * (W - 300)), y = 20 + Math.floor(rand() * (COAST - 60));
    if (ground[idx(x, y)] !== G.sand || zone[idx(x, y)] || !free(x - 3, y - 3, 14, 9)) continue;
    place('s_rocks', x, y); n++;
    for (let i = 0; i < 4; i++) { const kk = pick(['rock', 'boulder', 'shrub_dry']); const [w, h] = FOOT[kk]; const px = x - 4 + Math.floor(rand() * 14), py = y - 2 + Math.floor(rand() * 8); if (free(px, py, w, h)) place(kk, px, py); }
  }

  // ---- nature: palm groves in the gardens, rocks and dry shrubs in the desert ----
  for (let y = 4; y < H - 4; y += 3) for (let x = 4; x < W - 4; x += 3) {
    const kk0 = idx(x, y);
    if (zone[kk0] || road[kk0]) continue;
    const g = ground[kk0], jx = x + Math.floor(rand() * 2), jy = y + Math.floor(rand() * 2);
    let kk = null;
    if (g === G.lush) { const t = rand(); if (t < 0.22) kk = pick(['palm', 'palm', 'palm2', 'palm_date']); else if (t < 0.3) kk = pick(['bush_flower', 'bush']); }
    else if (g === G.dark) { if (rand() < 0.08) kk = pick(['s_rocks', 'rock', 'boulder', 'shrub_dry']); }
    else if (g === G.sand) { const t = rand(); if (t < 0.02) kk = 'shrub_dry'; else if (t < 0.026) kk = pick(['rock', 'boulder']); else if (t < 0.019 && inside(DUNES, x, y)) kk = 's_rocks'; else if (t < 0.021) kk = 'palm'; }
    if (!kk) continue;
    const [w, h] = FOOT[kk];
    if (free(jx - 1, jy - 1, w + 2, h + 2)) place(kk, jx, jy);
  }
  // reeds on the river banks, tufts in the gardens
  for (let n = 0; n < 30000; n++) {
    const x = 4 + Math.floor(rand() * (W - 8)), y = 4 + Math.floor(rand() * (H - 8)), kk = idx(x, y);
    if (solid[kk] || road[kk]) continue;
    const wet = isWater(x + 1, y) || isWater(x - 1, y) || isWater(x, y + 1) || isWater(x, y - 1);
    if (wet && y < COAST - 40) place('reed', x, y, false, { s: 'reed_' + Math.floor(rand() * 2) });
    else if (ground[kk] === G.lush && rand() < 0.3) place('tuft', x, y, false, { s: rand() < 0.2 ? 'tuft_big' : 'tuft_' + Math.floor(rand() * 2) });
  }
  // camels and horses grazing in the gardens and at the oasis
  for (let n = 0, t = 0; n < 60 && t < 8000; t++) {
    const x = 20 + Math.floor(rand() * (W - 40)), y = 20 + Math.floor(rand() * (H - 40)), kk = idx(x, y);
    if (zone[kk] || ground[kk] !== G.lush || !free(x - 1, y - 1, 3, 3)) continue;
    horseSpots.push({ x: x + 0.5, y: y + 0.5, owner: false }); n++;
  }
  return districtOf;
}
