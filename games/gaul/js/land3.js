// Land III, the shogunate (13.11.2026 "Land II/III"): a green coast. The walled castle town in
// the middle with its market, the shogun's castle above it behind a wide moat, the horse market
// with paddock and race track in the west, rice paddies east of the river, a bamboo forest in the
// north-east, the harbour below the town, a fishing village on the east coast and a mountain pass
// in the north-west. Same tile size as Land I. Called from buildWorld with its helper kit; returns
// the quarter of a tile (districts, VILLAGES order).
// world.js imports this file, so its W and H are not set yet while this module loads (same map size).
import { G, FOOT } from './world.js';
const W = 2048, H = 1152;

// quarters in VILLAGES order: 0 Burgstadt, 1 Burg, 2 Pferdemarkt, 3 Reisfelder, 4 Bambuswald,
// 5 Hafen, 6 Bergpass, 7 Fischerdorf
export const STADT = { x: 780, y: 440, w: 440, h: 340 };
export const BURG = { cx: 1000, cy: 215, rx: 250, ry: 120 };
export const PMARKT = { x: 220, y: 420, w: 340, h: 220 };
// the horse market's square sits on the crossing of the west road (y 530) and the pass road (x 390)
export const PSQUARE = { x: 373, y: 517, w: 34, h: 26 };
export const PPADDOCK = { x: PMARKT.x + 12, y: PMARKT.y + 24, w: 70, h: 44 };
export const PRENN = { cx: 390, cy: 820, rx: 140, ry: 60 };
export const COAST = 1030; // the sea begins about here
export const HAFEN = { x: 700, y: COAST - 70, w: 520, h: 70 };
export const BAMBUS = { x: 1520, y: 0, w: W - 1520, h: 330 };
export const PASS = { x: 0, y: 0, w: 560, h: 330 };
export const FISCHER = { cx: 1850, cy: 990 };
export const PADDIES = { x: 1420, y: 380, w: 420, h: 500 };
const GY = 600; // the town's east-west street
// the river: from the bamboo hills, past the town's east wall, into the sea
const RIVER = [[1420, -10], [1400, 180], [1330, 360], [1350, 520], [1300, 700], [1340, 860], [1280, COAST + 40]];
const MOAT = 1.1; // the moat rings the castle grounds out to this ellipse scale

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
const coastY = (x, nz) => COAST + Math.sin(x / 110) * 12 + (nz(x / 40, 5.1) - 0.5) * 16;

export function districtOf(x, y) {
  if (inside(STADT, x, y, 10)) return 0;
  if (inEll(BURG, x, y, MOAT + 0.05)) return 1;
  if (inside(PMARKT, x, y, 10) || inEll(PRENN, x, y, 1.4)) return 2;
  if (x > 1600 && y > 840) return 7;
  if (inside(HAFEN, x, y, 20) || y > COAST - 80) return 5;
  if (inside(BAMBUS, x, y)) return 4;
  if (inside(PASS, x, y)) return 6;
  return 3; // paddies and farmland
}

export const VILLAGES_III = [
  { x: STADT.x + STADT.w / 2, y: GY + 30, name: 'Burgstadt' }, { x: BURG.cx, y: BURG.cy + 70, name: 'Burg' },
  { x: PMARKT.x + PMARKT.w / 2, y: PMARKT.y + PMARKT.h / 2, name: 'Pferdemarkt' }, { x: 1620, y: 640, name: 'Reisfelder' },
  { x: 1780, y: 170, name: 'Bambuswald' }, { x: HAFEN.x + HAFEN.w / 2, y: HAFEN.y + 30, name: 'Hafen' },
  { x: 260, y: 170, name: 'Bergpass' }, { x: FISCHER.cx, y: FISCHER.cy - 40, name: 'Fischerdorf' },
];

export function layShogunat(k, out) {
  const { fuhrhof, rand, nz, nz2, ground, solid, road, zone, horseSpots, boards, routes, idx, ok, set, rect, mark, isWater, roadRect, path, free, place, placeFree, near, pick, fillHouses } = k;
  const { START, VILLAGES, HEHLERS, PAINTERS, CRIERS } = out;
  VILLAGES.length = 0; VILLAGES.push(...VILLAGES_III);
  const STYLE = {
    town: { sq: ['j_house_curtain', 'j_house_lantern', 'j_house_white', 'j_house_straw'], long: ['j_long_shop', 'j_long_store'], big: ['j_villa', 'j_warehouse', 'j_teahouse'] },
    rich: { sq: ['j_house_white', 'j_house_lantern'], long: ['j_long_store'], big: ['j_villa', 'j_villa', 'j_teahouse'] },
    country: { sq: ['j_house_straw', 'j_house_straw', 'j_house_curtain'], long: ['j_long_farm'], big: ['j_stable', 'j_long_farm'] },
  };
  const stalls = ['j_stall_rice', 'j_stall_fish', 'j_stall_sake', 'j_stall_veg'];
  const goods = ['ricebales', 'sake', 'fish', 'tea', 'barrel', 'crate', 'sacks'];
  const trees = ['pine_j', 'sakura', 'maple'];
  // on a paved square the board may stand on the road, only solid ground is in the way
  const onFloor = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j)) return false; return true; };
  const placeOn = (kk, x, y) => { const [w, h] = FOOT[kk]; if (onFloor(x, y, w, h)) place(kk, x, y); };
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
    if (a) { place('j_board', a[0], a[1]); boards.push({ x: a[0] + 1.5, y: a[1] + 2.5, d }); }
  };
  const scatter = (n, x0, y0, w, h, keys, within = () => true, m = 1) => {
    for (let t = 0; t < n; t++) {
      const x = x0 + Math.floor(rand() * w), y = y0 + Math.floor(rand() * h);
      if (!within(x, y)) continue;
      const kk = pick(keys), [fw, fh] = FOOT[kk];
      if (free(x - m, y - m, fw + 2 * m, fh + 2 * m)) place(kk, x, y);
    }
  };

  // ---- grass, the river, the sea with a sandy beach, the moat ----
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const kk = idx(x, y);
    const cy = coastY(x, nz);
    const rd = y < cy + 30 ? segDist(x, y, RIVER) : Infinity;
    const rw = 7 + 3 * nz(x / 30, y / 30);
    if (y > cy || rd < rw) { ground[kk] = G.water; solid[kk] = 2; continue; }
    if (y > cy - 7 - 4 * nz2(x / 20, 3)) ground[kk] = G.sand;
    else if (nz2(x / 18, y / 18) > 0.62) ground[kk] = G.lush;
    const e = ((x - BURG.cx) / BURG.rx) ** 2 + ((y - BURG.cy) / BURG.ry) ** 2;
    if (e >= 1 && e < MOAT * MOAT) { ground[kk] = G.water; solid[kk] = 2; }
  }
  // the mountain pass: dark stone in streaks
  for (let y = 0; y < PASS.h + 30; y++) for (let x = 0; x < PASS.w + 30; x++) {
    if (x > PASS.w - 30 * nz(3, y / 50) || y > PASS.h - 30 * nz(x / 50, 7)) continue;
    if (nz2(x / 30 + 9, y / 30) > 0.42 && !isWater(x, y)) set(x, y, G.dark);
  }
  // ---- towns' ground ----
  rect(STADT.x, STADT.y, STADT.w, STADT.h, G.cobble); mark(zone, STADT.x - 6, STADT.y - 6, STADT.w + 12, STADT.h + 12);
  for (let y = BURG.cy - BURG.ry; y < BURG.cy + BURG.ry; y++) for (let x = BURG.cx - BURG.rx; x < BURG.cx + BURG.rx; x++) {
    if (ok(x, y) && inEll(BURG, x, y) && !isWater(x, y)) { zone[idx(x, y)] = 1; ground[idx(x, y)] = G.lush; }
  }
  mark(zone, PMARKT.x - 6, PMARKT.y - 6, PMARKT.w + 12, PMARKT.h + 12);
  mark(zone, HAFEN.x, HAFEN.y - 30, HAFEN.w, HAFEN.h + 60);
  mark(zone, FISCHER.cx - 150, FISCHER.cy - 90, 300, 160);

  // ---- roads ----
  const gx = STADT.x + STADT.w / 2;
  const MAIN = [
    [[30, 530], [PMARKT.x, 530], [PMARKT.x + PMARKT.w, 530], [680, 560], [STADT.x, GY]], // west edge - horse market - town
    [[STADT.x + STADT.w, GY], [1340, GY], [1500, 620], [1700, 610], [2030, 590]], // town - river bridge - paddies - east
    [[gx, STADT.y + STADT.h], [gx, HAFEN.y - 6], [1330, HAFEN.y - 6], [1560, 940], [FISCHER.cx, FISCHER.cy - 50]], // south gate - harbour - fishing village
    [[gx, STADT.y], [gx, BURG.cy + BURG.ry - 26]], // north gate - over the moat - castle
    [[390, 530], [390, PMARKT.y], [330, 330], [230, 190], [120, 60]], // horse market - pass
    [[390, 530], [390, PMARKT.y + PMARKT.h], [PRENN.cx, PRENN.cy - PRENN.ry - 10]], // horse market - race track
    [[BURG.cx + BURG.rx - 10, BURG.cy], [1250, 230], [1420, 220], [1640, 190], [1900, 160], [2030, 140]], // castle - bamboo forest
  ];
  for (const pts of MAIN) { path(pts, 5, G.cobble); routes.push(pts); }
  const TRACKS = [[[PRENN.cx + PRENN.rx, PRENN.cy], [640, 900], [HAFEN.x, HAFEN.y - 6]], [[230, 190], [520, 120], [BURG.cx - BURG.rx + 10, BURG.cy]],
    [[1500, 620], [1480, 420], [1420, 300], [1420, 220]], [[1700, 610], [1720, 860], [1760, 920]], [[1900, 160], [1940, 380], [1840, 600]],
    [[680, 560], [700, 360], [BURG.cx - BURG.rx + 30, BURG.cy + 60]], [[PRENN.cx - PRENN.rx, PRENN.cy], [80, 700], [30, 530]]];
  for (const pts of TRACKS) path(pts, 3, G.dirt);

  // ---- rice paddies: flooded fields between grass dikes, rows of rice in the water; the roads
  // and tracks keep their dikes, so no bridge crosses a paddy ----
  const P = PADDIES, paddy = [];
  for (let y = P.y; y < P.y + P.h; y += 14) for (let x = P.x; x < P.x + P.w; x += 18) {
    const fw = 14 + Math.floor(rand() * 2), fh = 10;
    let wet = rand() > 0.08;
    for (let j = y - 2; j < y + fh + 2 && wet; j++) for (let i = x - 2; i < x + fw + 2; i++) if (!ok(i, j) || isWater(i, j) || road[idx(i, j)] || segDist(i, j, RIVER) < 14) { wet = false; break; }
    if (!wet) continue;
    for (let j = y; j < y + fh; j++) for (let i = x; i < x + fw; i++) { ground[idx(i, j)] = G.water; solid[idx(i, j)] = 2; }
    paddy.push([x, y, fw, fh]);
    for (let j = y + 1; j < y + fh - 1; j += 2) for (let i = x + 1; i < x + fw - 1; i += 2) place('tuft', i, j, false, { s: rand() < 0.15 ? 'tuft_big' : 'tuft_' + Math.floor(rand() * 2) });
  }

  // ---- the castle town: white walls with towers and four gates, lanes, the market square ----
  const S = STADT;
  for (let x = S.x; x + 4 <= S.x + S.w; x += 4) {
    if (Math.abs(x + 2 - gx) > 9) { place('j_wall_h', x, S.y - 2); place('j_wall_h', x, S.y + S.h - 2); }
  }
  for (let y = S.y; y + 5 <= S.y + S.h; y += 5) {
    if (Math.abs(y + 2.5 - GY) > 6) { place('j_wall_v', S.x - 2, y); place('j_wall_v', S.x + S.w, y); }
  }
  for (const [tx, ty] of [[S.x - 3, S.y - 3], [S.x + S.w - 2, S.y - 3], [S.x - 3, S.y + S.h - 3], [S.x + S.w - 2, S.y + S.h - 3]]) place('j_tower', tx, ty);
  for (let x = S.x + 60; x < S.x + S.w - 40; x += 80) if (Math.abs(x - gx) > 20) { place('j_tower', x, S.y - 3); place('j_tower', x, S.y + S.h - 3); }
  place('j_gatehouse', gx - 6, S.y - 3, (i) => i < 4 || i > 8); place('j_gatehouse', gx - 6, S.y + S.h - 3, (i) => i < 4 || i > 8);
  for (const sx of [S.x - 4, S.x + S.w - 1]) { place('j_tower', sx, GY - 9); place('j_tower', sx, GY + 6); }
  const LX = [], LY = [];
  for (let x = S.x + 30; x < S.x + S.w - 20; x += 44 + Math.floor(rand() * 10)) LX.push(x);
  for (let y = S.y + 30; y < S.y + S.h - 20; y += 38 + Math.floor(rand() * 8)) LY.push(y);
  for (const x of LX) roadRect(x, S.y + 2, 3, S.h - 4, G.dirt);
  for (const y of LY) roadRect(S.x + 2, y, S.w - 4, 3, G.dirt);
  roadRect(gx - 2, S.y, 5, S.h); roadRect(S.x, GY - 2, S.w, 5);
  const SQ = { x: gx - 15, y: GY - 11, w: 30, h: 22 };
  roadRect(SQ.x, SQ.y, SQ.w, SQ.h);
  stallRows(SQ, gx, GY);
  place('j_well', gx - 1, GY - 7);
  for (const [kk, dx, dy] of [['ricebales', -12, -6], ['sake', 9, -6], ['fish', -12, 6], ['tea', 9, 6], ['j_trough', -6, 7], ['j_lantern', -14, -9], ['j_lantern', 13, -9], ['j_lantern', -14, 8], ['j_lantern', 13, 8], ['barrel', 5, -7], ['crate', -5, -7], ['sacks', 6, 7]]) placeOn(kk, gx + dx, GY + dy);
  board(gx - 11, GY + 3, 0, 6, true);
  horseSpots.push({ x: gx + 6, y: GY + 4.5, owner: true }, { x: gx - 6, y: GY - 3.5, owner: true });
  CRIERS.length = 0; CRIERS.push({ x: gx + 3, y: GY + 2 });
  fillHouses({ x: S.x + 3, y: S.y + 3, w: S.w - 6, h: S.h - 6 }, STYLE.town, 0.95, (x, y) => !inside(SQ, x, y, 3), 1);
  for (let n = 0; n < 700; n++) {
    const x = S.x + 4 + Math.floor(rand() * (S.w - 8)), y = S.y + 4 + Math.floor(rand() * (S.h - 8));
    const kk = pick([...goods, 'j_lantern', 'sakura', 'pine_j']);
    const [w, h] = FOOT[kk];
    if (free(x - 1, y - 1, w + 2, h + 2)) place(kk, x, y);
  }
  for (let n = 0; n < 8; n++) { const s = near(2, 2, S.x + 20 + Math.floor(rand() * (S.w - 40)), S.y + 20 + Math.floor(rand() * (S.h - 40)), 10); if (s) horseSpots.push({ x: s[0] + 1, y: s[1] + 1, owner: rand() < 0.7 }); }

  // ---- the castle: the keep on its stone court, lords' mansions in gardens, the moat around ----
  const B = BURG, cX = B.cx - 20, cY = B.cy - B.ry + 22;
  rect(cX - 6, cY - 4, 52, 22, G.cobble); mark(road, cX - 6, cY + 10, 52, 8);
  place('j_castle', cX, cY);
  roadRect(B.cx - 2, cY + 10, 5, B.ry * 2 - 34);
  for (const [vx, vy] of [[B.cx - 170, B.cy - 20], [B.cx - 100, B.cy + 45], [B.cx + 100, B.cy + 45], [B.cx + 170, B.cy - 20], [B.cx - 50, B.cy + 80], [B.cx + 50, B.cy + 80]]) {
    const a = near(10, 7, vx, vy, 18);
    if (!a) continue;
    place('j_villa', a[0] + 1, a[1] + 1);
    for (let x = a[0] - 1; x < a[0] + 10; x += 3) placeFree('bamboo_h', x, a[1] + 6);
    horseSpots.push({ x: a[0] + 9.5, y: a[1] + 4.5, owner: true });
  }
  fillHouses({ x: B.cx - B.rx, y: B.cy - B.ry, w: B.rx * 2, h: B.ry * 2 }, STYLE.rich, 0.2, (x, y) => inEll(B, x, y, 0.85) && !(Math.abs(x - B.cx) < 40 && y < cY + 24), 3);
  for (let n = 0; n < 2400; n++) {
    const x = B.cx - B.rx + Math.floor(rand() * B.rx * 2), y = B.cy - B.ry + Math.floor(rand() * B.ry * 2);
    if (!inEll(B, x, y, 0.92)) continue;
    const kk = rand() < 0.35 ? 'sakura' : rand() < 0.4 ? 'pine_j' : rand() < 0.5 ? 'azalea' : 'flowers';
    const [w, h] = FOOT[kk];
    if (free(x - 1, y - 1, w + 2, h + 2)) place(kk, x, y, kk !== 'flowers', kk === 'flowers' ? { s: 'flowers_' + Math.floor(rand() * 3) } : undefined);
  }
  board(B.cx + 12, B.cy + 70, 1, 12);

  // ---- the horse market: square, paddock, race track below ----
  const M = PMARKT, Q = PSQUARE, PD = PPADDOCK;
  rect(M.x, M.y, M.w, M.h, G.dirt);
  rect(M.x + 4, M.y + 4, M.w - 8, M.h - 8, G.grass);
  roadRect(Q.x, Q.y, Q.w, Q.h);
  roadRect(M.x, 528, M.w, 5);
  const kx = Q.x + Q.w / 2, ky = Q.y + Q.h / 2;
  stallRows(Q, kx, ky);
  for (const [kk, dx, dy] of [['j_trough', -14, -8], ['j_trough', 11, -8], ['j_well', 10, 6], ['ricebales', -7, -8], ['sake', 5, -8], ['tea', -7, 7], ['fish', 5, 7], ['j_lantern', -16, -11], ['j_lantern', 15, -11], ['j_lantern', -16, 10], ['j_lantern', 15, 10], ['sacks', -4, 5], ['crate', 3, -6]]) placeOn(kk, kx + dx, ky + dy);
  board(kx - 13, ky + 6, 2, 6, true);
  horseSpots.push({ x: kx - 8, y: ky - 3.5, owner: true }, { x: kx + 8, y: ky + 4.5, owner: true }, { x: kx + 9, y: ky - 3.5, owner: true });
  Object.assign(START, { x: kx - 5.5, y: ky + 5.5 });
  CRIERS.push({ x: START.x - 9, y: START.y - 4 });
  fuhrhof('j_stable', Q.x + Q.w + 4, Q.y + 10);
  rect(PD.x, PD.y, PD.w, PD.h, G.dirt); mark(road, PD.x, PD.y, PD.w, PD.h);
  for (let x = PD.x; x + 3 <= PD.x + PD.w; x += 3) { place('bamboo_h', x, PD.y - 1); if (Math.abs(x - (PD.x + PD.w / 2)) > 4) place('bamboo_h', x, PD.y + PD.h); }
  for (let y = PD.y; y + 2 <= PD.y + PD.h; y += 2) { place('bamboo_v', PD.x - 1, y); place('bamboo_v', PD.x + PD.w, y); }
  for (let i = 0; i < 9; i++) horseSpots.push({ x: PD.x + 10 + (i % 3) * 22, y: PD.y + 9 + Math.floor(i / 3) * 12, owner: true });
  place('j_stable', PD.x + 2, PD.y - 7, false); place('j_teahouse', PD.x + 16, PD.y - 6);
  fillHouses({ x: M.x + 3, y: M.y + 3, w: M.w - 6, h: M.h - 6 }, STYLE.country, 0.8, (x, y) => !inside(Q, x, y, 4) && !inside(PD, x, y, 8) && Math.abs(y - 530) > 6, 1);
  const R = PRENN;
  for (let y = R.cy - R.ry - 8; y <= R.cy + R.ry + 8; y++) for (let x = R.cx - R.rx - 8; x <= R.cx + R.rx + 8; x++) {
    const e = ((x - R.cx) / R.rx) ** 2 + ((y - R.cy) / R.ry) ** 2, ei = ((x - R.cx) / (R.rx - 12)) ** 2 + ((y - R.cy) / (R.ry - 12)) ** 2;
    if (e < 1 && ei >= 1) { set(x, y, G.dirt); road[idx(x, y)] = 1; } else if (ei < 1) set(x, y, G.lush);
  }
  mark(zone, R.cx - R.rx - 10, R.cy - R.ry - 10, R.rx * 2 + 20, R.ry * 2 + 20);
  place('j_grandstand', R.cx - 5, R.cy - R.ry - 4); place('j_grandstand', R.cx - 24, R.cy - R.ry - 4);
  place('j_finish', R.cx + 3, R.cy + R.ry - 13, false); place('j_finish', R.cx + 3, R.cy + R.ry, false);

  // ---- the harbour and the fishing village: warehouses on the quay, piers with boats ----
  const quay = (x0, x1, qy, keys, rows) => {
    for (let x = x0; x < x1; x++) for (let y = qy + 2; y < qy + 90 && !isWater(x, y); y++) { set(x, y, G.cobble); road[idx(x, y)] = 1; }
    for (let y = qy + 5, r = 0; y < qy + 70; y += 13, r++) for (let x = x0 + 8 + (r % 2) * 11; x < x1 - 12; x += 23) {
      let dry = true;
      for (let j = y; j < y + 18 && dry; j++) if (isWater(x + 3, j)) dry = false;
      if (dry) placeOn(pick(keys), x, y);
    }
    let pierN = 0;
    for (let x = x0 + 30; x < x1 - 20; x += 46) {
      let y = qy + 3;
      while (y < qy + 100 && !isWater(x + 2, y)) y++;
      if (!isWater(x + 2, y)) continue;
      let n = 0;
      for (; n < 6 && isWater(x + 2, y + n * 2 + 3); n++) {
        place('j_pier', x, y + n * 2, false);
        for (let j = y + n * 2; j < y + n * 2 + 2; j++) for (let i = x; i < x + 4; i++) if (ok(i, j)) { solid[idx(i, j)] = 0; k.bridge[idx(i, j)] = 1; }
      }
      if (n >= 3) place(pierN++ % 2 ? rows : 'sampan_boat', x + 5, y + 3, false);
    }
    for (let y = qy + 8; y < qy + 80; y += 5) for (let x = x0 + 6; x < x1 - 8; x += 6) {
      if (rand() < 0.3) continue;
      const kk = pick([...goods, 'j_lantern']);
      const [w, h] = FOOT[kk];
      let okq = true;
      for (let j = y - 1; j <= y + h && okq; j++) for (let i = x - 1; i <= x + w; i++) if (!ok(i, j) || solid[idx(i, j)] || isWater(i, j) || ground[idx(i, j)] !== G.cobble) { okq = false; break; }
      if (okq) place(kk, x, y);
    }
  };
  const qy = HAFEN.y;
  for (let x = HAFEN.x + 4; x < HAFEN.x + HAFEN.w - 10; x += 11) {
    const kk = rand() < 0.45 ? 'j_warehouse' : pick(['j_long_store', 'j_long_shop', 'j_house_curtain', 'j_house_white']);
    const [w, h] = FOOT[kk];
    if (free(x, qy - h - 9, w, h)) place(kk, x, qy - h - 9);
  }
  quay(HAFEN.x, HAFEN.x + HAFEN.w, qy, ['j_warehouse', 'j_warehouse', 'j_long_store'], 'junk');
  board(HAFEN.x + HAFEN.w / 2 + 8, qy - 1, 5, 10);
  const F = FISCHER, fq = Math.round(coastY(F.cx, nz)) - 22;
  for (let r = 0; r < 3; r++) for (let x = F.cx - 130 + r * 4; x < F.cx + 120; x += 11 + Math.floor(rand() * 4)) {
    const kk = pick(['j_house_straw', 'j_house_straw', 'j_house_curtain', 'j_long_farm', 'j_long_store']), [w, h] = FOOT[kk];
    if (free(x, fq - h - 4 - r * 10, w, h)) place(kk, x, fq - h - 4 - r * 10);
  }
  quay(F.cx - 130, F.cx + 130, fq, ['j_long_store', 'j_house_straw'], 'sampan_boat');
  board(F.cx, fq - 40, 7, 16);

  // ---- the bamboo forest: thick stands, a tea house by the road ----
  const BA = BAMBUS;
  for (const [hx, hy] of [[1700, 230], [1850, 120], [1980, 260], [1620, 90]]) {
    const a = near(8, 6, hx, hy, 20);
    if (a) { place(pick(['j_teahouse', 'j_house_straw']), a[0] + 1, a[1] + 1); placeFree('tea', a[0] + 7, a[1] + 4); mark(zone, a[0] - 4, a[1] - 4, 16, 14); }
  }
  board(1780, 175, 4, 16);
  scatter(30000, BA.x, BA.y, BA.w, BA.h, ['bamboo', 'bamboo', 'bamboo', 'pine_j', 'maple'], () => true, 0);

  // ---- the mountain pass: rocks and pines, hideouts between them ----
  board(260, 175, 6, 20);
  for (const [hx, hy] of [[110, 90], [420, 70], [180, 290], [480, 250]]) {
    const a = near(9, 6, hx, hy, 20);
    if (a) { place(pick(['j_house_straw', 'j_house_curtain']), a[0] + 2, a[1] + 1); mark(zone, a[0] - 6, a[1] - 6, 21, 18); }
  }
  // ---- the paddies: farmsteads on the dikes ----
  for (let n = 0; n < 120; n++) {
    const x = 1380 + Math.floor(rand() * 500), y = 340 + Math.floor(rand() * 560);
    if (zone[idx(x, y)]) continue;
    const a = near(9, 6, x, y, 8);
    if (!a) continue;
    place(pick(STYLE.country.sq), a[0] + 1, a[1] + 1);
    placeFree('ricebales', a[0] + 7, a[1] + 4);
    mark(zone, a[0] - 4, a[1] - 4, 17, 14);
    if (rand() < 0.5) horseSpots.push({ x: a[0] + 8, y: a[1] + 6, owner: true });
  }
  board(VILLAGES_III[3].x, VILLAGES_III[3].y, 3, 40);

  // ---- the Hehler's yards and the dyers ----
  const yard = (sx, sy) => {
    const a = near(16, 20, sx, sy, 50);
    if (!a) return null;
    const r = { x: a[0] + 1, y: a[1] + 1, w: 14, h: 18 };
    rect(r.x, r.y, r.w, r.h, G.mud); mark(road, r.x, r.y, r.w, r.h); mark(zone, r.x - 6, r.y - 6, r.w + 12, r.h + 12);
    HEHLERS.push(r);
    place('sake', r.x + 9, r.y + 1); place('ricebales', r.x + 2, r.y + 15); place('fish', r.x + 11, r.y + 15);
    rect(r.x + 4, r.y + 9, 6, 3, G.hay);
    place('stable', r.x + 4, r.y + 9, false, { open: true });
    path([[r.x + 7, r.y + r.h], [r.x + 7, r.y + r.h + 6]], 3, G.dirt);
    return r;
  };
  for (const [sx, sy] of [[150, 420], [1900, 450], [620, 960]]) yard(sx, sy);
  for (const [sx, sy] of [[700, 420], [1560, 300], [1150, 880]]) {
    const a = near(10, 10, sx, sy, 40);
    if (!a) continue;
    const pt = { x: a[0] + 1, y: a[1] + 1, w: 8, h: 8 };
    rect(pt.x, pt.y, pt.w, pt.h, G.dark); mark(road, pt.x, pt.y, pt.w, pt.h);
    place('j_dye', pt.x + 1, pt.y - 1); place('sake', pt.x + 7, pt.y + 1);
    PAINTERS.push(pt);
  }
  for (const r of [...HEHLERS, ...PAINTERS]) {
    const sx = Math.round(r.x + r.w / 2), sy = r.y + r.h + 1;
    let best = null;
    for (let d = 2; d < 60 && !best; d++) for (let j = -d; j <= d && !best; j++) for (let i = -d; i <= d; i++) {
      const x = sx + i, y = sy + j;
      if (ok(x, y) && road[idx(x, y)] && !inside(r, x, y, 1)) { best = [x, y]; break; }
    }
    if (best) path([[sx, sy], [sx, best[1]], best], 3, G.dirt);
  }

  // ---- bridges get a gate each side (the moat bridge a gate house) ----
  const seen = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const k0 = idx(x, y);
    if (!k.bridge[k0] || seen[k0] || inside(HAFEN, x, y, 40) || inside(PADDIES, x, y, 10) || y > COAST - 60) continue;
    let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
    const st = [k0]; seen[k0] = 1;
    while (st.length) {
      const kk = st.pop(), cx = kk % W, cy = (kk - cx) / W; n++;
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const k2 of [kk + 1, kk - 1, kk + W, kk - W]) if (k.bridge[k2] && !seen[k2]) { seen[k2] = 1; st.push(k2); }
    }
    if (n < 30 || x1 - x0 > 60 || y1 - y0 > 60) continue;
    if (y1 - y0 > x1 - x0) place('j_gate', Math.round((x0 + x1) / 2) - 3, y0 - 3, (i) => i < 2 || i > 4);
    else { place('j_tower', x0 - 5, y0 - 4); place('j_tower', x1 + 1, y0 - 4); }
  }

  // ---- hamlets in the countryside: a few houses round a well under cherry trees ----
  const hamlets = [];
  for (let t = 0; t < 4000 && hamlets.length < 14; t++) {
    const x = 60 + Math.floor(rand() * (W - 120)), y = 60 + Math.floor(rand() * (COAST - 160));
    const g0 = ground[idx(x, y)];
    if ((g0 !== G.grass && g0 !== G.lush) || zone[idx(x, y)] || hamlets.some((h) => Math.hypot(h.x - x, h.y - y) < 110)) continue;
    if (!free(x - 14, y - 10, 28, 20)) continue;
    hamlets.push({ x, y });
    place('j_well', x - 1, y);
    const spots = [[-12, -8], [3, -9], [-13, 4], [6, 4], [-4, -16]];
    for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i++) placeFree(pick(STYLE.country.sq), x + spots[i][0], y + spots[i][1]);
    placeFree('j_trough', x + 4, y + 1);
    for (let i = 0; i < 9; i++) { const kk = pick([...trees, 'azalea']); const [w, h] = FOOT[kk]; const px = x - 18 + Math.floor(rand() * 36), py = y - 14 + Math.floor(rand() * 26); if (free(px - 1, py - 1, w + 2, h + 2)) place(kk, px, py); }
    horseSpots.push({ x: x + 5, y: y + 3.5, owner: true });
    mark(zone, x - 20, y - 18, 40, 32);
  }
  // mossy rock clusters
  for (let t = 0, n = 0; t < 3000 && n < 50; t++) {
    const x = 40 + Math.floor(rand() * (W - 80)), y = 20 + Math.floor(rand() * (COAST - 80));
    if (zone[idx(x, y)] || !free(x - 3, y - 3, 14, 9)) continue;
    place('j_rocks', x, y); n++;
    for (let i = 0; i < 4; i++) { const kk = pick(['rock', 'boulder', 'pine_j']); const [w, h] = FOOT[kk]; const px = x - 4 + Math.floor(rand() * 14), py = y - 2 + Math.floor(rand() * 8); if (free(px, py, w, h)) place(kk, px, py); }
  }

  // ---- nature: pine and maple woods, cherry trees on lush ground, rocks in the pass ----
  for (let y = 4; y < H - 4; y += 3) for (let x = 4; x < W - 4; x += 3) {
    const kk0 = idx(x, y);
    if (zone[kk0] || road[kk0]) continue;
    const g = ground[kk0], jx = x + Math.floor(rand() * 2), jy = y + Math.floor(rand() * 2);
    const wood = nz2(x / 60 + 3, y / 60) > 0.58;
    let kk = null;
    if (g === G.lush) { const t = rand(); if (t < 0.16) kk = pick(['sakura', 'sakura', 'maple', 'azalea']); else if (t < 0.24) kk = pick(['azalea', 'bush']); }
    else if (g === G.dark) { if (rand() < 0.1) kk = pick(['j_rocks', 'rock', 'boulder', 'pine_j', 'pine_j']); }
    else if (g === G.grass) { const t = rand(); if (wood && t < 0.3) kk = pick(['pine_j', 'pine_j', 'maple', 'bamboo']); else if (t < 0.02) kk = pick(trees); else if (t < 0.03) kk = pick(['bush', 'azalea', 'rock']); }
    if (!kk) continue;
    const [w, h] = FOOT[kk];
    if (free(jx - 1, jy - 1, w + 2, h + 2)) place(kk, jx, jy);
  }
  // reeds on the banks, tufts in the meadows
  for (let n = 0; n < 30000; n++) {
    const x = 4 + Math.floor(rand() * (W - 8)), y = 4 + Math.floor(rand() * (H - 8)), kk = idx(x, y);
    if (solid[kk] || road[kk] || ground[kk] === G.mud) continue;
    const wet = isWater(x + 1, y) || isWater(x - 1, y) || isWater(x, y + 1) || isWater(x, y - 1);
    if (wet && y < COAST - 40) place('reed', x, y, false, { s: 'reed_' + Math.floor(rand() * 2) });
    else if ((ground[kk] === G.lush || ground[kk] === G.grass) && rand() < 0.25) place('tuft', x, y, false, { s: rand() < 0.2 ? 'tuft_big' : 'tuft_' + Math.floor(rand() * 2) });
  }
  // horses grazing in the meadows
  for (let n = 0, t = 0; n < 60 && t < 8000; t++) {
    const x = 20 + Math.floor(rand() * (W - 40)), y = 20 + Math.floor(rand() * (H - 40)), kk = idx(x, y);
    if (zone[kk] || (ground[kk] !== G.lush && ground[kk] !== G.grass) || !free(x - 1, y - 1, 3, 3)) continue;
    horseSpots.push({ x: x + 0.5, y: y + 0.5, owner: false }); n++;
  }
  for (const [x, y, fw, fh] of paddy) mark(zone, x, y, fw, fh, 0);
  return districtOf;
}
