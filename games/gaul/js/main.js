// Gaul-Klau: renderer, input, HUD, map and menu around sim.js.
// v6 deviation (12.11. and 13.11.2026): a bird's-eye camera far out like the early genre
// games, houses and props seen from the front as on Siege's map; the figures stand upright
// exactly as in v6, five drawn views mirrored to eight, with a round shadow. Time of day and
// weather follow Frankfurt (weather.js). Speed zoom while galloping, with
// rings under the thief and the chasing watch. Everything else follows HERPDERP-V6.md:
// pixel-exact zoom steps, 30 Hz tick, walk frames by distance (stride.js), pixel budget,
// hurt edge, shared menu.
import { mountMenu, mountSysButtons, readSeconds } from '../vendor/puddlehold-hud/menu.js';
import { G, HEHLERS, PAINTERS, VILLAGES, quarterNames, FLAT_KEYS, HOUSE_KEYS, START, STUD, CRIERS, FUHRHOF, eachNear } from './world.js';
import { LANDS, land, landNo } from './lands.js';
import { loadProgress, coupReady, earn, coupDone, atFuhrhof, startCoup, convoyKind, endOpen, chooseEnd, raiseGrade, ENDS, MAX_GRADE } from './coup.js';
import { applyRules, fameMul, SOLD_PAY, TOLL } from './ending.js';
import { declineSide } from './jobs.js';
import { newsItems, say, balladStep, crierStep } from './news.js';
import { loadWeather, drawWeather, sightFactor, daylight, clockText, sky, wxHooks } from './weather.js';
import * as A from './audio.js';
import { blocked, createGame, step, action, jump, fire, autoAim, cycleWeapon, whistle, takeMission, nearestHorse, nearestTraveller, gaitOf, addHorse, isBoat, deed, startSeats, addSeat, removeSeat, KINDS, COAT_PRICE, TICK, MAX_WANTED, MAX_HP, MAX_ARMOUR, WEAPON_ORDER } from './sim.js';
import { atGate, buy, breed, breedBlock, release, spawnStud, loadStud, saveStud, newStud, stableCheck, bookKey, BOOK, STUD_COST, SLOT_COST, SHED_COST, MAX_SLOTS, tempo, stamina } from './stud.js';
import { newLegend, loadLegend, legendStep, moritaten, RECORDS } from './legend.js';
import { riotInfo } from './riot.js';
import { CLASSIC, newRun, runStep, runScore, runLeft } from './classic.js';
import { DAILY, dailyOf, dailyStep } from './daily.js';
import { startMatch, reportMatch, submitScore, topList, initPresence, startPresence, stopPresence } from './chronik.js';
import { T, lang, setLang } from './i18n.js';
import { useSeat, eventFor, activeSeats, playerOf } from './seats.js';
import { makeSnap, newIds, applySnap, newMirror, glide } from './snap.js';
import { Host, Guest, normalizeRoom, randomRoom, startTicker, cleanName, SEATS } from './net.js';
import { announceRoom } from './rooms.js';
import { mountLobby, readHandover } from '../vendor/puddlehold-lobby/lobby.js';
import { GANGS, WATCH, BURGBERG, STAGES, stage, attacker, owner, boardUp, hereDistrict, BOSS_PRICE, isOwn } from './gangs.js';
import { RANKS, BRANCHES, MAX_LV, loadCraft, rankOf, points, learn, toNext, fameStep } from './fame.js';
import { BAND, loadBand, applyBand, foundBand, recruit, ownQuarters } from './band.js';
import { MODES, startParty, partyLeft, ranking } from './party.js';

const PIXEL_BUDGET = 8.4e6;
const CHUNK = 8; // tiles per ground chunk side
const canvas = document.getElementById('game');
const screen = canvas.getContext('2d', { alpha: false });
let ctx = screen; // the world is drawn here, or into `view` when the camera zooms out
const view = document.createElement('canvas');
const $ = (id) => document.getElementById(id);

// ---------- assets ----------
// the build id (scripts/stamp-modules.mjs) also tags sheet and image URLs, so after a deploy a
// cached old sheet cannot pair with new frame data
const BUILD = document.querySelector('meta[name="ph-build"]')?.content;
const stamp = (src) => (BUILD ? `${src}?v=${BUILD}` : src);
const loadImg = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('missing sprite ' + src)); i.src = stamp(src); });
const loadJson = (src) => fetch(stamp(src)).then((r) => r.json());
const TILES = { [G.grass]: 'grass', [G.cobble]: 'cobble', [G.dirt]: 'dirt', [G.water]: 'water', [G.mud]: 'mud', [G.sand]: 'sand', [G.lush]: 'lush', [G.dark]: 'darkstone', [G.hay]: 'hay' };
const sheets = {};
// the ground texture of a ground type in the land played (lands.js tiles)
const tileOf = (g) => tiles[land().tiles?.[TILES[g]] || TILES[g]];
const tiles = {};
const mapIcons = {};
async function loadFig(n) {
  const [img, meta] = await Promise.all([loadImg(`assets/v6/${n}@1.webp`), loadJson(`assets/v6/${n}@1.json`)]);
  const count = {};
  for (const key of Object.keys(meta.frames)) {
    const m = /^(.*)_(s|se|e|ne|n)_([a-z]+?)(\d+)$/.exec(key);
    if (m) { const c = `${m[2]}_${m[3]}`; count[c] = Math.max(count[c] || 0, +m[4]); }
  }
  v6[n] = { one: { img, frames: meta.frames }, two: null, count };
  if (twoLoading) loadTwoOf(n);
}
/** The sheets not needed in the first seconds, one after the other behind the game. */
async function loadLate() {
  for (const n of LATE) await loadFig(n).catch((e) => console.error(e.message));
}
async function loadAll() {
  const names = ['props_top', 'hud_top', 'items_top', 'yard_top', 'houses_top'];
  await Promise.all(names.map(async (n) => {
    const [img, meta] = await Promise.all([loadImg(`assets/sprites/${n}.png`), loadJson(`assets/sprites/${n}.json`)]);
    sheets[n] = { img, frames: meta.frames, dirs: meta.dirs };
  }));
  // zoom 1 frames always; the 2x sheets follow once a zoom step of 2 or more is in use. The carts
  // and the gangs come after the start (loadLate), so a slow line waits for the people only.
  await Promise.all(V6_FIGS.filter((n) => !LATE.has(n)).map(loadFig));
  const names2 = [...Object.values(TILES), ...LANDS.flatMap((L) => Object.values(L.tiles || {}))];
  await Promise.all(names2.map(async (t) => { tiles[t] = await loadImg(`assets/tiles/tex_${t}.png`); }));
  tiles.pointer = await loadImg('assets/ui/pointer.png');
  await Promise.all(['board', 'coin', 'paint', 'flag', 'horse', 'fork'].map(async (n) => { mapIcons[n] = await loadImg(`assets/ui/tb_${n}.png`); }));
}
function frame(key) {
  for (const s of Object.values(sheets)) { const f = s.frames[key]; if (f) return [s.img, f]; }
  console.error('missing sprite', key);
  return null;
}
// ---------- upright v6 figures (decision 13.11.2026: flat world, figures as in Siege) ----------
// Original HerpDerp v6 figures from Siege (scripts/import-v6.py); the horse, which v6 lacks, is
// painted after them (scripts/cut-v6.py). Five drawn views, the west half mirrored.
const V6_FIGS = ['robin', 'landsknecht', 'peasant', 'vill1', 'vill2', 'vill3', 'vill4', 'vill5', 'vill6', 'goose', 'chicken', 'pig', 'horse', 'rider', 'farmer', 'coach', 'coachr', ...['pony', 'donkey', 'draft', 'oxcart', 'hay', 'post', 'vogt', 'raft'].flatMap((k) => [k, k + 'r']), 'props', 'gang_mill', 'gang_mud', 'gang_raft', 'gang_own', 'goose_gold'];
const v6 = {};
// every cart and gang sheet: drawn once loaded, skipped quietly until then
const LATE = new Set(V6_FIGS.filter((n) => /^(coach|pony|donkey|draft|oxcart|hay|post|vogt|raft|gang_)/.test(n)));
// the other lands' people, mounts and props: loaded when the land is first entered, quiet till then
const LAND_FIGS = [[], ['wesir', 'dattel', 'basar1', 'basar2', 'basar3', 'props_sultan', 'camel', 'camelr', 'camelf', 'camcart', 'camcartr',
  'elephant', 'elephantr', 'dhow', 'dhowr', 'gang_carpet', 'gang_spice', 'gang_camel', 'gang_own2'],
  ['samurai', 'reisbauer', 'machi1', 'machi2', 'machi3', 'props_shogun', 'wanderer', 'rickshaw', 'rickshawr', 'gissha', 'gisshar',
    'sampan', 'sampanr', 'gang_rice', 'gang_fish', 'gang_ronin', 'gang_own3']];
const LATER = new Set(LAND_FIGS.flat());
const quiet = (sheet) => LATE.has(sheet) || LATER.has(sheet);
/** Loads the sheets of land i that are not there yet. */
function loadLand(i) {
  return Promise.all((LAND_FIGS[i] || []).filter((n) => !v6[n]).map((n) => loadFig(n).catch((e) => console.error(e.message))));
}
// Mounts and carts (Fahrzeuge, 13.11.): every kind has its own painted sheet, '<kind>r' with
// Robin aboard; the saddle horse comes in coats, the coach keeps its grey. Carts without Robin
// carry their own driver.
function mountKey(kind = 'horse', coat, robin, dir, n) {
  let sheet = kind + (robin ? 'r' : ''), c = '';
  if (kind === 'horse') { sheet = robin ? 'rider' : 'horse'; c = coat; }
  else if (kind === 'coach') c = 'grey';
  return { sheet, key: `${sheet}_${c ? c + '_' : ''}${dir}_gallop${n}` };
}
const VIEW8 = [['n', false], ['ne', false], ['e', false], ['se', false], ['s', false], ['se', true], ['e', true], ['ne', true]];
const view8 = (heading) => VIEW8[((Math.round(heading / (Math.PI / 4)) % 8) + 8) % 8];
const IDLE_FPS = 3;
const SHOT_SCALE = 3;
const GUARD_SWING_FROM = 0.6; // a guard's hit cool-down starts at 1 s; the swing shows for 0.4 s
const RING_THIEF = '#f2c14e', RING_GUARD = '#d8432e', RING_FRIEND = '#7ec850';
// gang colours on the map and in the standing panel
const GANG_COLOUR = { mill: '#efe4c4', mud: '#86b03c', raft: '#4a86e0', carpet: '#d0508a', spice: '#e6b830', camel: '#6a78e8', rice: '#d8c050', fish: '#3cb8a0', ronin: '#a060c0' };
// the own band (band.js): scarlet, in the Sultanat emerald (the crimson there is the carpet traders')
const OWN_COLOUR = ['#e2483a', '#3cc060', '#e2483a'];
const gangColour = (k) => (k.own ? OWN_COLOUR[landNo()] : GANG_COLOUR[k.id]);
const gangSheet = (k) => (k.own ? ['gang_own', 'gang_own2', 'gang_own3'][landNo()] : 'gang_' + k.id);
/** A text in the variant of the land now played (key_<land id>), else the common one. */
const TL = (k, ...a) => { const lk = k + '_' + land().id; const v = T(lk, ...a); return v === lk ? T(k, ...a) : v; };
const looks = new WeakMap();
// a figure keeps one look (which villager, which animal) for as long as it exists
function look(q, n) {
  let v = looks.get(q);
  if (v === undefined) { v = Math.random(); looks.set(q, v); }
  return Math.floor(v * n);
}
const v6count = (fig, dir, anim) => v6[fig]?.count[`${dir}_${anim}`] || 0;
function pose(fig, q, knocked, anim) {
  const [dir, flip] = view8(q.heading);
  if (knocked) {
    // knocked over ("umgehauen"): the last frame of the fall, which v6 draws side-on only
    const n = v6count(fig, 'e', 'dead');
    const west = Math.sin(q.heading) < 0;
    if (n) return { sheet: fig, key: `${fig}_e_dead${n}`, x: q.x, y: q.y, flip: west };
    // figures without a fall lie on their side
    return { sheet: fig, key: `${fig}_e_idle1`, x: q.x, y: q.y, flip: west, rot: west ? Math.PI / 2 : -Math.PI / 2 };
  }
  let n = v6count(fig, dir, anim);
  if (!n) { anim = 'walk'; n = v6count(fig, dir, anim); }
  const i = anim === 'walk' ? Math.floor((q.phase || 0) * n) % n : Math.floor(game.t * IDLE_FPS + look(q, 7)) % n;
  return { sheet: fig, key: `${fig}_${dir}_${anim}${i + 1}`, x: q.x, y: q.y, flip };
}
// the frame for the zoom step: the 2x image at k/2 once loaded, else the zoom 1 image at k
let twoLoading = false;
function loadTwo() {
  if (twoLoading) return;
  twoLoading = true;
  for (const n of Object.keys(v6)) loadTwoOf(n);
}
function loadTwoOf(n) {
  Promise.all([loadImg(`assets/v6/${n}.webp`), loadJson(`assets/v6/${n}.json`)])
    .then(([img, meta]) => { v6[n].two = { img, frames: meta.frames }; })
    .catch((e) => console.error(e.message));
}
function v6frame(sheet, key) {
  const s = v6[sheet];
  if (!s) { if (!quiet(sheet)) console.error('missing sprite', key); return null; }
  if (k >= 2 && !s.two) loadTwo();
  const two = k >= 2 && s.two;
  const r = (two || s.one).frames[key];
  if (!r) { console.error('missing sprite', key); return null; }
  return { img: (two || s.one).img, r, sc: two ? k / 2 : k };
}
function figure(sheet, key, x, y, flip, rot) {
  const f = v6frame(sheet, key);
  if (!f) return;
  const [sx, sy, sw, sh, ax, ay] = f.r;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (rot) ctx.rotate(rot);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(f.img, sx, sy, sw, sh, -Math.round(ax * f.sc), -Math.round(ay * f.sc), sw * f.sc, sh * f.sc);
  ctx.restore();
}
// round shadow under the feet (v6: shadows may be drawn in code); rings in the far view
// a torn-down notice board is gone from the street until it is put up again
function downProp(o) {
  if (!game.boardDown.size) return false;
  for (const [b, t] of game.boardDown) if (t > game.t && Math.abs(o.x + 1.5 - b.x) < 0.6 && Math.abs(o.y + 2.5 - b.y) < 0.6) return true;
  return false;
}
function footShadow(e, x, y) {
  const f = v6frame(e.sheet, e.key);
  if (!f || e.held) return;
  const w = (e.rot ? f.r[3] : f.r[2]) * f.sc;
  const rx = Math.max(4 * k, w * 0.34), ry = Math.max(2 * k, rx * 0.34);
  ctx.fillStyle = 'rgba(30, 20, 8, 0.3)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  if (e.ring && (zoom < 0.97 || e.always)) {
    ctx.globalAlpha = e.always ? 1 : Math.min(1, (0.97 - zoom) * 6);
    ctx.strokeStyle = e.ring;
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.ellipse(Math.round(x), Math.round(y), rx + 4 * k, ry + 3 * k, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
// Buildings, walls, trees and props in the oblique view (13.11.2026): the sprite stands on
// the front edge of its footprint and is sorted with the figures by that line. Whoever stands
// behind it (the thief, his horse) would vanish, so then it is drawn see-through.
const FADE = 0.42;
function drawProp(o, toX, toY, seen) {
  if (o.key === 'board' && downProp(o)) return;
  const key = o.s || o.key, own = land().props, mine = own !== 'props' && v6[own]?.one.frames[key];
  const f = mine ? v6frame(own, key) : v6[own] || own === 'props' ? v6frame('props', key) : null;
  if (!f) return;
  const [sx, sy, sw, sh, ax, ay] = f.r;
  const x = Math.round(toX(o.x + o.w / 2) - ax * f.sc), y = Math.round(toY(o.y + o.h) - ay * f.sc), w = sw * f.sc, h = sh * f.sc;
  let fade = false;
  for (const e of seen) if (e.y < o.y + o.h && e.sx > x + w * 0.08 && e.sx < x + w * 0.92 && e.sy > y + h * 0.05 && e.sy < y + h) { fade = true; break; }
  if (fade) ctx.globalAlpha = FADE;
  ctx.drawImage(f.img, sx, sy, sw, sh, x, y, w, h);
  if (fade) ctx.globalAlpha = 1;
}
const DIRS = 16;
const dirOf = (heading) => ((Math.round(heading / (Math.PI * 2 / DIRS)) % DIRS) + DIRS) % DIRS;

// ---------- view ----------
let dpr = 1, k = 2, kWant = 2, cw = 0, ch = 0;
function pickDpr() {
  const real = window.devicePixelRatio || 1;
  let d = real, n = 1;
  while (innerWidth * innerHeight * d * d > PIXEL_BUDGET && n < 6) d = real / ++n;
  return d;
}
function resize() {
  shown.clock = null;
  dpr = pickDpr();
  cw = Math.round(innerWidth * dpr); ch = Math.round(innerHeight * dpr);
  canvas.width = cw; canvas.height = ch;
  chunks.clear();
}
// zoom step k: one art pixel = k device pixels, one tile = 32k device pixels. About 50 tiles
// over the longer side (the bird's-eye height of image 24 in the draft), one step further out
// in a gallop when that stays readable (big screens only; on a 1080p screen k is already 1).
function zoomFor() {
  const long = Math.max(cw, ch);
  // phones show less of the town, or a figure is only a few millimetres tall
  const across = Math.max(innerWidth, innerHeight) < 1000 ? 34 : 50;
  return Math.max(1, Math.round(long / (across * 32)));
}
// Speed zoom (like the early genre games): the faster you ride, the further the camera goes
// up, without steps. Deviation from the pixel-exact v6 zoom while moving fast: the world is
// drawn pixel-exact at step k and the picture is scaled down smoothly. Standing or walking
// it is exactly 1.
let zoom = 1;
const ZOOM_OUT = 0.45;
function zoomTarget(v) { return 1 - ZOOM_OUT * Math.min(1, Math.max(0, (v - 4) / 7)); }
// the furthest the camera goes: the speed zoom, but never more than ~12 million pixels
const zoomMin = () => Math.max(1 - ZOOM_OUT, Math.sqrt((cw * ch) / 12e6));

// ---------- ground chunks (drawn once per zoom step, kept while near) ----------
const chunks = new Map();
let chunkKeep = 64; // set per frame: every chunk the farthest zoom shows, or a gallop redraws ground
// Soft ground edges (13.11.): next to a different ground every pixel is worked out from the
// four nearest tile centres (bilinear, like marching squares), so tile steps along a shore or a
// diagonal lane become smooth lines; a little noise makes the line wander and the two grounds
// fade into each other over a few pixels. Tiles with the same ground all round are drawn whole.
const OVER = { [G.sand]: 1, [G.water]: 2, [G.cobble]: 3, [G.dark]: 3, [G.mud]: 4, [G.dirt]: 4, [G.hay]: 5, [G.grass]: 6, [G.lush]: 7 };
let texData = null, texTp = 0, texLand = -1;
function texturesAt(tp) {
  if (texTp === tp && texLand === landNo()) return texData;
  texData = {};
  const c = document.createElement('canvas');
  c.width = c.height = tp;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = tp < 64; x.imageSmoothingQuality = 'high';
  for (const g of Object.keys(TILES)) { x.clearRect(0, 0, tp, tp); x.drawImage(tileOf(+g), 0, 0, tp, tp); texData[g] = x.getImageData(0, 0, tp, tp).data; }
  texTp = tp; texLand = landNo();
  return texData;
}
// smooth value noise, about one bump per tile
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(u, v) {
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}
let chunksOf = null;
function chunk(cx, cy) {
  if (chunksOf !== game.world) { chunks.clear(); chunksOf = game.world; }
  const key = cx + ',' + cy;
  let c = chunks.get(key);
  if (c) { chunks.delete(key); chunks.set(key, c); return c; }
  const tp = 32 * k;
  c = document.createElement('canvas');
  c.width = c.height = CHUNK * tp;
  const x2 = c.getContext('2d', { willReadFrequently: true });
  // at k = 1 a 64 px tile is drawn at 32 px: an exact 2:1 box filter, not dropped pixels
  x2.imageSmoothingEnabled = tp < 64;
  x2.imageSmoothingQuality = 'high';
  const w = game.world;
  const at = (x, y) => w.ground[Math.max(0, Math.min(w.H - 1, y)) * w.W + Math.max(0, Math.min(w.W - 1, x))];
  const mixed = [];
  for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) {
    const tx = cx * CHUNK + i, ty = cy * CHUNK + j;
    if (tx >= w.W || ty >= w.H) continue;
    const g = w.ground[ty * w.W + tx];
    x2.drawImage(tileOf(g), i * tp, j * tp, tp, tp);
    let same = true;
    for (let dy = -1; dy <= 1 && same; dy++) for (let dx = -1; dx <= 1; dx++) if (at(tx + dx, ty + dy) !== g) { same = false; break; }
    if (!same) mixed.push(i, j);
  }
  if (mixed.length) {
    const tex = texturesAt(tp), S = CHUNK * tp;
    const img = x2.getImageData(0, 0, S, S), d = img.data;
    const gs = [0, 0, 0, 0], ws = [0, 0, 0, 0];
    for (let m = 0; m < mixed.length; m += 2) {
      const i = mixed[m], j = mixed[m + 1], tx = cx * CHUNK + i, ty = cy * CHUNK + j;
      for (let py = 0; py < tp; py++) for (let px = 0; px < tp; px++) {
        // position relative to the tile centres around this pixel
        const u = tx + (px + 0.5) / tp - 0.5, v = ty + (py + 0.5) / tp - 0.5;
        const i0 = Math.floor(u), j0 = Math.floor(v), fu = u - i0, fv = v - j0;
        const g00 = at(i0, j0), g10 = at(i0 + 1, j0), g01 = at(i0, j0 + 1), g11 = at(i0 + 1, j0 + 1);
        if (g00 === g10 && g00 === g01 && g00 === g11) {
          const s = (py * tp + px) * 4, o = ((j * tp + py) * S + i * tp + px) * 4, t = tex[g00];
          d[o] = t[s]; d[o + 1] = t[s + 1]; d[o + 2] = t[s + 2];
          continue;
        }
        let n = 0;
        const add = (g, wt) => { for (let q = 0; q < n; q++) if (gs[q] === g) { ws[q] += wt; return; } gs[n] = g; ws[n++] = wt; };
        add(g00, (1 - fu) * (1 - fv)); add(g10, fu * (1 - fv)); add(g01, (1 - fu) * fv); add(g11, fu * fv);
        // the stronger ground wins ties; noise lets the line wander
        const nz = (vnoise(u * 1.7, v * 1.7) - 0.5) * 0.34;
        let b1 = -1, b2 = -1, w1 = -9, w2 = -9;
        for (let q = 0; q < n; q++) {
          const wt = ws[q] + OVER[gs[q]] * 0.004 + (OVER[gs[q]] > 3 ? nz : -nz) * (n > 1 ? 1 : 0);
          if (wt > w1) { b2 = b1; w2 = w1; b1 = q; w1 = wt; } else if (wt > w2) { b2 = q; w2 = wt; }
        }
        const s = (py * tp + px) * 4, o = ((j * tp + py) * S + i * tp + px) * 4;
        const ta = tex[gs[b1]];
        // fade the two grounds into each other over a narrow band
        const tb = b2 >= 0 ? tex[gs[b2]] : ta;
        // two greens melt into each other over a wide band, other grounds over a narrow one
        const soft = b2 >= 0 && (gs[b1] === G.grass || gs[b1] === G.lush) && (gs[b2] === G.grass || gs[b2] === G.lush) ? 0.9 : 0.22;
        let f = b2 >= 0 ? 0.5 + (w1 - w2) / soft : 1;
        f = f > 1 ? 1 : f;
        d[o] = ta[s] * f + tb[s] * (1 - f); d[o + 1] = ta[s + 1] * f + tb[s + 1] * (1 - f); d[o + 2] = ta[s + 2] * f + tb[s + 2] * (1 - f);
      }
    }
    x2.putImageData(img, 0, 0);
  }
  chunks.set(key, c);
  while (chunks.size > chunkKeep) chunks.delete(chunks.keys().next().value);
  return c;
}

// ---------- drawing ----------
const cam = { x: 0, y: 0, lx: 0, ly: 0 };
function sprite(key, cxp, cyp, scale = 1) {
  // centre of the image at device position (cxp, cyp); sprites are stored at 2 px per art pixel
  const f = frame(key);
  if (!f) return;
  const [img, [sx, sy, sw, sh]] = f;
  const w = (sw * k * scale) / 2, h = (sh * k * scale) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, Math.round(cxp - w / 2), Math.round(cyp - h / 2), w, h);
}
// pickups at double size over a pulsing gold ring, so bread and arrows read at a glance
function pickup(q, x, y, bob) {
  const f = frame('pk_' + q.kind);
  if (!f) return;
  const [img, [sx, sy, sw, sh]] = f;
  const pulse = 0.5 + 0.5 * Math.sin(game.t * 5 + q.x);
  const rx = 13 * k + pulse * 3 * k, ry = rx * 0.42, gy = Math.round(y + sh * k * 0.32);
  ctx.fillStyle = 'rgba(30, 20, 8, 0.32)';
  ctx.beginPath(); ctx.ellipse(Math.round(x), gy, 10 * k, 4 * k, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(Math.round(x), gy, rx, ry, 0, 0, Math.PI * 2);
  ctx.globalAlpha = 0.16 + 0.16 * pulse; ctx.fillStyle = RING_THIEF; ctx.fill();
  ctx.globalAlpha = 0.75 + 0.25 * pulse; ctx.strokeStyle = RING_THIEF; ctx.lineWidth = 2 * k; ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.drawImage(img, sx, sy, sw, sh, Math.round(x - (sw * k) / 2), Math.round(y - sh * k * 0.62 - bob), sw * k, sh * k);
}
function propKey(key) { return Object.values(sheets).some((s) => s.frames[key]) ? key : key + '@0'; }

const lights = [];
let wxLast = 0;
function draw(alpha) {
  const tp = 32 * k;
  const p = game.player;
  // camera: the player plus a look-ahead in the riding direction, eased
  const ahead = p.horse ? p.horse.speed * 0.55 : p.speed * 0.25;
  cam.lx += (Math.sin(p.heading) * ahead - cam.lx) * 0.06;
  cam.ly += (-Math.cos(p.heading) * ahead - cam.ly) * 0.06;
  const px = lerp(prev.x, p.x, alpha), py = lerp(prev.y, p.y, alpha);
  cam.x = px + cam.lx; cam.y = py + cam.ly;
  const ox = Math.round(cw / 2 - cam.x * tp), oy = Math.round(ch / 2 - cam.y * tp);
  const toX = (x) => ox + x * tp, toY = (y) => oy + y * tp;
  plScreen.x = toX(px) * zoom / dpr; plScreen.y = toY(py) * zoom / dpr;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cw, ch);
  // ground
  const w = game.world;
  const c0 = Math.max(0, Math.floor((cam.x - cw / 2 / tp) / CHUNK)), c1 = Math.min(Math.ceil(w.W / CHUNK) - 1, Math.floor((cam.x + cw / 2 / tp) / CHUNK));
  const r0 = Math.max(0, Math.floor((cam.y - ch / 2 / tp) / CHUNK)), r1 = Math.min(Math.ceil(w.H / CHUNK) - 1, Math.floor((cam.y + ch / 2 / tp) / CHUNK));
  for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) ctx.drawImage(chunk(cx, cy), toX(cx * CHUNK), toY(cy * CHUNK));
  const vis = (x, y, m = 6) => Math.abs(x - cam.x) < cw / 2 / tp + m && Math.abs(y - cam.y) < ch / 2 / tp + m;
  const vx0 = cam.x - cw / 2 / tp - 8, vx1 = cam.x + cw / 2 / tp + 8, vy0 = cam.y - ch / 2 / tp - 8, vy1 = cam.y + ch / 2 / tp + 8;
  eachNear(w.decalCells, vx0, vy0, vx1, vy1, (d) => { if (vis(d.x, d.y)) sprite(d.key, toX(d.x + 0.5), toY(d.y + 0.5)); });
  for (const d of game.splats) if (vis(d.x, d.y)) sprite('splat', toX(d.x), toY(d.y));
  // pickups bob by one art pixel; roof ones are drawn after the roofs
  const bob = (Math.floor(game.t * 2.5) % 2) * 2 * k;
  const items = (level) => { for (const q of game.pickups) if (!q.wait && q.level === level && vis(q.x, q.y)) pickup(q, toX(q.x), toY(q.y), bob); };
  const shots = (level) => {
    for (const s of game.shots) {
      if (s.level !== level || !vis(s.x, s.y)) continue;
      // three times the art size and a fading trail, so you see where a shot flies (13.11.)
      const key = s.kind === 'bow' ? `shot_bolt@${dirOf(s.heading)}` : s.kind === 'eggs' ? 'shot_egg' : 'shot_stone';
      const sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
      for (const [d, a] of [[1.2, 0.18], [0.8, 0.3], [0.4, 0.45]]) {
        ctx.globalAlpha = a;
        sprite(key, toX(s.x - ux * d), toY(s.y - uy * d) - 14 * k, SHOT_SCALE);
      }
      ctx.globalAlpha = 1;
      sprite(key, toX(s.x), toY(s.y) - 14 * k, SHOT_SCALE);
    }
  };
  // flat things (piers, flowers, tufts) on the ground; everything else stands up and is sorted
  // with the figures (a castle reaches 16 tiles up from its foot line)
  const tall = [];
  eachNear(w.propCells, vx0 - 12, vy0 - 4, vx1 + 12, vy1 + 20, (o) => {
    if (o.x > vx1 || o.x + o.w < vx0 || o.y > vy1 + 18 || o.y + o.h < vy0) return;
    if (FLAT_KEYS.has(o.key)) drawProp(o, toX, toY, []);
    else tall.push(o);
  });
  items(0);
  // figures stand upright (v6) and are sorted by their foot line together with the tall props
  const list = [];
  const L = land(); // the land's people, animals and riders
  for (const q of game.geese) {
    if (!vis(q.x, q.y)) continue;
    const kind = L.animals[look(q, L.animals.length)];
    list.push(pose(kind, q, q.knocked > 0, q.wait > 0 && !q.knocked ? 'idle' : 'walk'));
  }
  // the town criers stand at the markets, facing the street
  for (const c of crierSpots()) if (vis(c.x, c.y)) list.push(pose(L.crier, { x: c.x, y: c.y, heading: Math.PI, phase: 0 }, false, 'idle'));
  for (const q of game.peasants) {
    if (!vis(q.x, q.y)) continue;
    // horse owners carry the pitchfork, everybody else is one of the six villagers
    const fig = q.horse || q.riot ? L.farmer : L.folk[look(q, L.folk.length)];
    const e = pose(fig, q, q.knocked > 0, q.wait > 0 ? 'idle' : 'walk');
    // in an uprising the farmers take up their pitchforks against the watch
    if (q.riot && !q.knocked) {
      if (q.swing > 0 && q.foe) { const n = v6count(fig, 'e', 'attack'); e.key = `${fig}_e_attack${Math.min(n, 1 + Math.floor((1 - q.swing / 0.4) * n))}`; e.flip = q.foe.x < q.x; }
      e.ring = RING_FRIEND;
    }
    list.push(e);
  }
  for (const q of game.guards) {
    if (!vis(q.x, q.y)) continue;
    const e = pose(L.guard, q, q.knocked > 0, q.wait > 0 && !q.chasing ? 'idle' : 'walk');
    // swing at the thief right after a hit (attack exists only in the side view)
    if (q.riot && !q.knocked && q.swing > 0 && q.foe) {
      const n = v6count(L.guard, 'e', 'attack');
      e.key = `${L.guard}_e_attack${Math.min(n, 1 + Math.floor((1 - q.swing / 0.4) * n))}`;
      e.flip = q.foe.x < q.x;
    } else if (!q.knocked && q.hitCool > GUARD_SWING_FROM && !q.riot) {
      const n = v6count(L.guard, 'e', 'attack');
      e.key = `${L.guard}_e_attack${Math.min(n, 1 + Math.floor((1 - (q.hitCool - GUARD_SWING_FROM) / (1 - GUARD_SWING_FROM)) * n))}`;
      e.flip = p.x < q.x;
    }
    e.ring = (q.chasing || q.riot) && !q.knocked ? RING_GUARD : null;
    list.push(e);
  }
  // the gangs' people in their colours; out for you: red ring, on your side: green ring
  for (const q of game.members) {
    if (!vis(q.x, q.y)) continue;
    const fig = gangSheet(GANGS[q.gang]);
    const e = pose(fig, q, q.knocked > 0, q.wait > 0 && !q.chasing ? 'idle' : 'walk');
    if (!q.knocked && q.swing > 0) {
      const n = v6count(fig, 'e', 'attack');
      e.key = `${fig}_e_attack${Math.min(n, 1 + Math.floor((1 - q.swing / 0.4) * n))}`;
      e.flip = (q.chasing ? p.x : q.x + Math.sin(q.heading)) < q.x;
    }
    e.ring = q.knocked ? null : q.chasing ? RING_GUARD : q.helper ? RING_FRIEND : null;
    e.always = !!q.helper && !q.knocked;
    list.push(e);
  }
  const others = otherThieves();
  for (const h of game.horses) {
    const mine = h === p.horse, hx = mine ? px : h.x, hy = mine ? py : h.y;
    if (!vis(hx, hy)) continue;
    const [dir, flip] = view8(h.heading);
    // a raft bobs on the water even when it lies still
    const n = 1 + (isBoat(h) ? Math.floor(game.t * 1.6 + h.x) % 4 : h.speed > 0.3 ? Math.floor(h.phase * 4) % 4 : 0);
    const marked = (game.mission && game.mission.horse === h) || (h.boss !== undefined && !h.rider);
    const mate = h.rider && !mine ? others.find((o) => o.horse === h) : null;
    list.push({ ...mountKey(h.kind, h.coat, h.rider, dir, n), x: hx, y: hy, flip, ring: mate ? SEAT_RING[mate.seat] : mine || marked ? RING_THIEF : null, always: marked || !!mate });
  }
  // farmers riding and coaches on the roads
  for (const t of game.travellers) {
    if (!vis(t.x, t.y)) continue;
    const [dir, flip] = view8(t.heading);
    const n = 1 + (t.speed > 0.3 ? Math.floor(t.phase * 4) % 4 : 0);
    const m = t.kind === 'rider' ? { sheet: L.rider, key: `${L.rider}_${t.coat ? t.coat + '_' : ''}${dir}_gallop${n}` } : mountKey(t.kind, '', false, dir, n);
    list.push({ ...m, x: t.x, y: t.y, flip, ring: t.mark ? RING_THIEF : null, always: !!t.mark });
  }
  // a jump lifts the thief a few art pixels; on the roofs he is drawn after them
  const lift = p.air > 0 ? Math.round(Math.sin((p.air / 0.45) * Math.PI) * 6) * k : 0;
  const thief = pose('robin', { x: px, y: py, heading: p.heading, phase: p.phase }, false, p.speed > 0.2 && !p.air ? 'walk' : 'idle');
  // standing still he really stands: v6's idle frames shift by a pixel or two (13.11.)
  if (!p.attackT && thief.key.includes('_idle')) thief.key = thief.key.replace(/_idle\d+$/, '_idle1');
  if (p.attackT > 0) {
    // the shot or the shove, drawn side-on as in v6
    const n = v6count('robin', 'e', 'attack');
    thief.key = `robin_e_attack${Math.min(n, 1 + Math.floor((1 - p.attackT / 0.35) * n))}`;
    thief.flip = Math.sin(p.heading) < 0;
  }
  thief.lift = lift; thief.ring = RING_THIEF;
  if (!p.horse && p.level === 0) list.push(thief);
  // the other thieves in town, each with the ring of his seat
  for (const o of others) {
    if (o.horse || !vis(o.x, o.y)) continue;
    const e = pose('robin', o, false, o.speed > 0.2 && !o.air ? 'walk' : 'idle');
    if (e.key.includes('_idle')) e.key = e.key.replace(/_idle\d+$/, '_idle1');
    if (o.attackT > 0) { const n = v6count('robin', 'e', 'attack'); e.key = `robin_e_attack${Math.min(n, 1 + Math.floor((1 - o.attackT / 0.35) * n))}`; e.flip = Math.sin(o.heading) < 0; }
    e.lift = o.air > 0 ? Math.round(Math.sin((o.air / 0.45) * Math.PI) * 6) * k : 0;
    e.ring = SEAT_RING[o.seat]; e.always = true;
    list.push(e);
  }
  // party mode Goldene Gans: the golden goose on the street with a gold ring, or held up over
  // the head of the thief who carries it
  const gq = game.party?.goose;
  if (gq && !game.party.over) {
    const c = gq.c, o = c < 0 ? null : c === mySeat() ? { x: px, y: py, horse: p.horse, heading: p.heading, level: p.level } : others.find((q) => q.seat === c);
    const gx = o ? (o.horse ? o.horse.x : o.x) : gq.x, gy = o ? (o.horse ? o.horse.y : o.y) : gq.y;
    if (vis(gx, gy) && (!o || !o.level)) {
      const e = pose('goose_gold', { x: gx, y: gy, heading: o ? o.horse?.heading ?? o.heading : game.t * 0.7, phase: game.t * 2 }, false, o ? 'walk' : 'idle');
      if (o) { e.y += 0.02; e.lift = (o.horse ? 58 : 44) * k; e.held = true; } else { e.ring = RING_THIEF; e.always = true; }
      list.push(e);
    }
  }
  for (const o of tall) list.push({ prop: o, y: o.y + o.h });
  // shadows and rings first, so no figure's shadow falls on a figure standing in front
  for (const e of list) if (!e.prop) footShadow(e, toX(e.x), toY(e.y));
  list.sort((a, b) => a.y - b.y);
  // a house in front of the thief (or a chasing guard) turns see-through
  const seen = [{ y: py, sx: toX(px), sy: toY(py) - 24 * k }];
  for (const q of game.guards) if (q.chasing && vis(q.x, q.y)) seen.push({ y: q.y, sx: toX(q.x), sy: toY(q.y) - 24 * k });
  for (const e of list) {
    if (e.prop) drawProp(e.prop, toX, toY, seen);
    else figure(e.sheet, e.key, toX(e.x), toY(e.y) - (e.lift || 0), e.flip, e.rot);
  }
  shots(0);
  items(1);
  if (!p.horse && p.level === 1) { footShadow(thief, toX(px), toY(py)); figure(thief.sheet, thief.key, toX(px), toY(py) - lift, thief.flip); }
  shots(1);
  nameTags(others, toX, toY, vis);
  // Frankfurt's sky: night with lit lanterns and windows, rain, snow, fog
  if (daylight() < 0.9) {
    lights.length = 0;
    for (const o of tall) {
      if (o.key === 'lantern') lights.push({ x: toX(o.x + 0.8), y: toY(o.y), r: 7 * tp });
      else if (HOUSE_KEYS.has(o.key)) lights.push({ x: toX(o.x + o.w / 2), y: toY(o.y + o.h - 1), r: Math.min(9, 2 + o.w * 0.6) * tp });
    }
    lights.push({ x: toX(px), y: toY(py) - 12 * k, r: 6 * tp });
  }
  const wnow = performance.now() / 1000;
  drawWeather(ctx, cw, ch, k, wnow, Math.min(0.1, wnow - (wxLast || wnow)), lights, { x: cam.x * tp, y: cam.y * tp });
  wxLast = wnow;
  // pointer: to the job's goal, else on a stolen horse to the paint shop (hunted) or the Hehler
  const goal = target();
  if (goal) {
    const sx = toX(goal.x), sy = toY(goal.y);
    const m = 48 * dpr;
    if (sx < m || sy < m || sx > cw - m || sy > ch - m) {
      const a = Math.atan2(sy - ch / 2, sx - cw / 2);
      const r = Math.min(cw, ch) / 2 - m;
      const img = tiles.pointer, s = Math.max(1, Math.round(k));
      ctx.save();
      ctx.translate(Math.round(cw / 2 + Math.cos(a) * r), Math.round(ch / 2 + Math.sin(a) * r));
      ctx.rotate(a);
      ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
      ctx.restore();
    }
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
/** The other thieves' names over their heads, in the seat colour. */
function nameTags(others, toX, toY, vis) {
  if (!others.length) return;
  const fs = Math.max(12, Math.round(13 * dpr));
  ctx.font = `700 ${fs}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.lineWidth = Math.max(2, Math.round(3 * dpr)); ctx.strokeStyle = '#1c1208';
  for (const o of others) {
    const x = o.horse ? o.horse.x : o.x, y = o.horse ? o.horse.y : o.y;
    if (!vis(x, y) || !o.name) continue;
    const held = game.party?.goose?.c === o.seat && !game.party.over;
    const sx = Math.round(toX(x)), sy = Math.round(toY(y) - ((o.horse ? 72 : 60) + (held ? 40 : 0)) * k);
    ctx.strokeText(o.name, sx, sy);
    ctx.fillStyle = SEAT_RING[o.seat]; ctx.fillText(o.name, sx, sy);
  }
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
function nearestOf(list, p) {
  let best = null, bd = Infinity;
  for (const r of list) { const c = centre(r), d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
}
function target() {
  const g = game, p = g.player;
  if (g.mission) return g.mission.target || null;
  // party mode Goldene Gans: everybody after the goose (or whoever carries it)
  if (g.party?.goose && !g.party.over && g.party.goose.c !== mySeat()) return g.party.goose;
  if (p.horse && p.horse.stolen) return nearestOf(g.wanted > 0 ? PAINTERS : HEHLERS, p);
  // an uprising somewhere: that is where things happen
  if (g.riot) return { x: g.riot.x, y: g.riot.y };
  // nothing on: point to the nearest notice board once the first horse is sold
  if (!p.horse && g.sold > 0) {
    let best = null, bd = 150 * 150;
    for (const b of g.world.boards) { const d = (b.x - p.x) ** 2 + (b.y - p.y) ** 2; if (d < bd && d > 9) { bd = d; best = b; } }
    return best;
  }
  return null;
}

// ---------- input ----------
const keys = new Set();
const touch = { id: null, x0: 0, y0: 0, x: 0, y: 0, run: false };
// mouse: hold the left button to walk or ride towards the pointer, right button = E
const mouse = { down: false, x: 0, y: 0 };
const plScreen = { x: 0, y: 0 };
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return; // typing a name on the end screen
  if (menu?.isOpen?.()) return;
  if (studOpen) { if (e.code === 'Escape' || e.code === 'KeyB') closeStud(); return; }
  if (landsOpen) { if (e.code === 'Escape' || e.code === 'KeyE') closeLands(); return; }
  if (e.code === 'Escape') { if (mapOpen) toggleMap(false); else menu.toggle(); return; }
  if (mapOpen) {
    if (e.code === 'KeyM') toggleMap(false);
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') mapZoom(1.5);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') mapZoom(1 / 1.5);
    return;
  }
  keys.add(e.code);
  if (!e.repeat && playing) {
    if (e.code === 'KeyE' || e.code === 'Enter') act();
    else if (e.code === 'KeyH') cmd('whistle');
    else if (e.code === 'KeyJ') cmd('decline');
    else if (e.code === 'KeyM') toggleMap();
    else if (e.code === 'KeyB') openStud(!net && atGate(game.player) && !game.player.horse ? 'horses' : 'legend');
    // Space: jump on foot, gallop on horseback (held, read in readInput)
    else if (e.code === 'Space' && !game.player.horse) cmd('jump');
    else if (e.code === 'KeyF' || e.code === 'ControlLeft' || e.code === 'ControlRight') cmd('fire', autoAim(game) ?? undefined);
    else if (e.code === 'KeyQ' || e.code === 'Tab') cmd('cycle');
  }
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.down = false; });
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') {
    if (e.button === 0) { mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; canvas.setPointerCapture(e.pointerId); }
    else if (e.button === 2 && playing) rightClick(e.clientX, e.clientY);
    return;
  }
  // the stick starts only on the left part, so a slip beside the buttons does not steer
  if (touch.id !== null || e.clientX > innerWidth * 0.62) return;
  touch.id = e.pointerId; touch.x0 = touch.x = e.clientX; touch.y0 = touch.y = e.clientY;
  showStick();
});
const STICK_R = 55; // px of thumb travel to full speed; at the rim the horse gallops
function showStick() {
  const el = $('stick');
  if (touch.id === null) { el.classList.add('hidden'); return; }
  let dx = touch.x - touch.x0, dy = touch.y - touch.y0;
  const l = Math.hypot(dx, dy);
  if (l > STICK_R) { dx = (dx / l) * STICK_R; dy = (dy / l) * STICK_R; }
  el.classList.remove('hidden');
  el.style.left = `${touch.x0}px`; el.style.top = `${touch.y0}px`;
  el.firstChild.style.transform = `translate(${dx}px, ${dy}px)`;
  el.classList.toggle('gallop', !!game?.player.horse && l >= STICK_R * 0.92);
}
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; }
  else if (e.pointerId === touch.id) { touch.x = e.clientX; touch.y = e.clientY; showStick(); }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { if (playing) cmd('cycle'); e.preventDefault(); }, { passive: false });
// right button: shoot at the pointer when armed (unless a free horse is right there), else E
function rightClick(x, y) {
  const p = game.player;
  // right button: shoot at the pointer (or shove without arrows); next to a horse it steals
  if (p.horse || (!nearestHorse(game) && !nearestTraveller(game))) cmd('fire', Math.atan2(x - plScreen.x, -(y - plScreen.y)));
  else act();
}
const endTouch = (e) => { if (e.pointerType === 'mouse' && e.button === 0) mouse.down = false; if (e.pointerId === touch.id) { touch.id = null; showStick(); } };
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
$('tAct').addEventListener('pointerdown', (e) => { e.preventDefault(); act(); });
$('tRun').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!game.player.horse) { cmd('jump'); return; } // on foot the same button jumps
  touch.run = !touch.run; $('tRun').classList.toggle('on', touch.run);
});
// touch shots aim at the nearest guard roughly ahead, else straight on
$('tFire').addEventListener('pointerdown', (e) => { e.preventDefault(); cmd('fire', autoAim(game) ?? undefined); });
$('tMap').addEventListener('pointerdown', (e) => { e.preventDefault(); if (playing) toggleMap(); });
$('map').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button');
  if (b?.id === 'mapPlus') { e.preventDefault(); mapZoom(1.5); return; }
  if (b?.id === 'mapMinus') { e.preventDefault(); mapZoom(1 / 1.5); return; }
  if (b?.id === 'mapBook') { e.preventDefault(); toggleMap(false); openStud('legend'); return; }
  if (b?.id === 'mapClose' || !e.target.closest('.box')) { e.preventDefault(); toggleMap(false); }
});
$('weapons').addEventListener('pointerdown', (e) => {
  const sl = e.target.closest('.slot');
  if (!sl) return;
  e.preventDefault();
  const pl = game.player, k = sl.dataset.w;
  if (pl.ammo[k] > 0) cmd('weapon', k); else cmd('cycle');
});
$('minimap').addEventListener('pointerdown', (e) => { e.preventDefault(); if (playing) toggleMap(true); });
function readInput() {
  let x = 0, y = 0, stickRun = false;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
  if (touch.id !== null) {
    const dx = touch.x - touch.x0, dy = touch.y - touch.y0, d = Math.hypot(dx, dy);
    if (d > 10) { x = dx / Math.max(d, STICK_R); y = dy / Math.max(d, STICK_R); }
    if (d >= STICK_R * 0.92) stickRun = true;
  }
  if (mouse.down) {
    // full speed beyond a short ring around the figure, so it does not jitter under the pointer
    const dx = mouse.x - plScreen.x, dy = mouse.y - plScreen.y, d = Math.hypot(dx, dy);
    if (d > 10) { x = dx / Math.max(d, 48); y = dy / Math.max(d, 48); }
  }
  return { x, y, run: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space') || ((touch.run || stickRun) && !!game.player.horse) };
}
function missionHint(m) {
  if (m.side) return m.offer ? TL('side_' + m.type) : TL('hint' + m.type[0].toUpperCase() + m.type.slice(1));
  if (m.type === 'order') return T('hintOrder', T('coat_' + m.coat));
  if (m.type === 'race') return T('hintRace', m.village);
  if (m.type === 'fetch') return T(game.player.horse === m.horse ? 'hintFetchGo' : 'hintFetch');
  if (m.type === 'escape') return T('hintEscape');
  if (m.type === 'rampage') return T('hintRampage');
  if (m.type === 'coup') return m.robbed ? T('hintCoupHehler') : T('hintCoup', T('coup_' + LANDS[m.land].id));
  if (m.type === 'defend') return T('hintDefend', T('gang_' + GANGS[m.foe].id), m.hits, m.need);
  const gang = T('gang_' + GANGS[m.gang].id);
  const p = game.player;
  if (m.type === 'deliver') return T('hintDeliver', T('coat_' + m.coat), gang);
  if (m.type === 'sabotage') return T('hintSabotage', ownerName(owner(game, m.foeBoard)));
  if (m.type === 'chase') return T(p.horse && p.horse.mark ? 'hintBackTo' : 'hintChase', gang);
  if (m.type === 'distract') return T('hintDistract', Math.ceil(m.need - m.held));
  if (m.type === 'carry') return T(p.horse === m.horse ? 'hintCarryGo' : 'hintCarry');
  if (m.type === 'conquer') return T('hintConquer', gang);
  if (m.type === 'boss') return T(p.horse === m.horse ? 'hintBackTo' : 'hintBoss', p.horse === m.horse ? gang : T('gang_' + GANGS[m.rival].id));
  if (m.type === 'turf') return m.away > 0 ? T('hintTurfBack') : T('hintTurf', Math.ceil(m.left));
  return '';
}
const ownerName = (o) => (o === WATCH ? T(landNo() ? 'watch_' + land().id : 'watch') : T('gang_' + GANGS[o].id));
/** Hint at a notice board: whose it is, what E gives, and whether it can be torn down for an ally. */
function boardHint(b) {
  const g = game, o = owner(g, b);
  if (g.mission && g.mission.type !== 'conquer') return '';
  if (!boardUp(g, b)) return T('hintBoardDown');
  const a = attacker(g);
  if (!g.mission && isOwn(o)) return T('hintBoardOwn');
  const tear = a >= 0 && a !== o && b.d !== BURGBERG ? ' · ' + T('hintTear', T('gang_' + GANGS[a].id)) : '';
  if (g.mission) return tear ? T('hintTearNow', T('gang_' + GANGS[a].id)) : '';
  if (o === WATCH) return T('hintBoard') + tear;
  return (stage(g.rep[o]) <= 1 ? T('hintBoardHostile', ownerName(o)) : T('hintBoardGang', ownerName(o))) + tear;
}
function act() {
  if (net?.role === 'guest') { net.guest.cmd('act'); return; }
  if (!net && !game.player.horse && atGate(game.player) && !nearestHorse(game)) { openStud('horses'); return; }
  if (!game.player.horse && atFuhrhof(game.player) && !nearestHorse(game) && !classicGame) { openLands(); return; }
  const nb = !net && !game.player.horse && !game.mission && nearBoardOf(game.player);
  if (nb && isOwn(owner(game, nb)) && boardUp(game, nb)) { openStud('band'); return; }
  const o = actCore(game);
  if (o) actBanner(o);
}
/** E for whoever sits in g right now; what happened, for the banner. */
function actCore(g) {
  if (takeMission(g)) return null;
  const r = action(g);
  return { r, kd: g.player.horse?.kind, quiet: r === 'steal' && g.wanted === 0 };
}
function actBanner({ r, kd, quiet }) {
  if (r === 'steal' && quiet) banner(T('quietSteal'));
  if (r === 'rob') banner(kd && kd !== 'horse' ? T('robbedK', T('k_' + kd)) : T('robbedRider'));
  if ((r === 'mount' || r === 'rob') && kd === 'vogt') banner(T('vogtCoach'), 3);
}
/** A key or button: done here, or sent to the host when this is a guest. */
function cmd(c, a) {
  if (!playing) return;
  if (net?.role === 'guest') { net.guest.cmd(c, c === 'fire' && a !== undefined ? { a } : c === 'weapon' ? { k: a } : {}); return; }
  runCmd(game, c, a);
}
function runCmd(g, c, a) {
  if (c === 'whistle') whistle(g);
  else if (c === 'decline') declineSide(g);
  else if (c === 'jump') jump(g);
  else if (c === 'fire') fire(g, a);
  else if (c === 'cycle') cycleWeapon(g);
  else if (c === 'weapon' && g.player.ammo[a] > 0) g.player.weapon = a;
}

// ---------- map (M) ----------
// The ground at one pixel per tile, coloured from the ground textures. Zoomed in (it opens so),
// houses, stalls and trees stand on it from the front, true to scale as in the world; only the
// whole-island view shows them in miniature.
let mapBase = null, mapOpen = false;
function meanColour(img, sx = 0, sy = 0, sw = img.width, sh = img.height) {
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const x = c.getContext('2d'); x.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  const d = x.getImageData(0, 0, sw, sh).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : [0, 0, 0];
}
function spriteMean(key) { const f = frame(key); return f ? meanColour(f[0], ...f[1]) : [90, 60, 40]; }
// The world map as a painted miniature (13.11.): one pixel per tile, ground colours taken
// from the tile textures and softened, deep water darker than the banks, and every house, tree
// and wall drawn as its own sprite shrunk to map size, with a small shadow.
function buildMap(w) {
  const cv = document.createElement('canvas');
  cv.width = w.W; cv.height = w.H;
  const x = cv.getContext('2d');
  const W = w.W, H = w.H, N = W * H;
  // texture samples per ground: the mean plus a little of the texture's own grain
  const tex = {};
  for (const g of Object.keys(TILES)) {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const cx = c.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(tileOf(+g), 0, 0, 16, 16);
    tex[g] = cx.getImageData(0, 0, 16, 16).data;
  }
  const r = new Float32Array(N), gr = new Float32Array(N), b = new Float32Array(N), wet = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const k = y * W + xx, g = w.ground[k], t = tex[g], s = ((y & 15) * 16 + (xx & 15)) * 4;
    r[k] = t[s]; gr[k] = t[s + 1]; b[k] = t[s + 2]; wet[k] = g === G.water ? 1 : 0;
  }
  // a separable box blur, run twice: soft borders between grounds
  const blur = (a, rad) => {
    const tmp = new Float32Array(N), n = 2 * rad + 1;
    for (let y = 0; y < H; y++) {
      let acc = 0;
      for (let i = -rad; i <= rad; i++) acc += a[y * W + Math.min(W - 1, Math.max(0, i))];
      for (let xx = 0; xx < W; xx++) {
        tmp[y * W + xx] = acc / n;
        acc += a[y * W + Math.min(W - 1, xx + rad + 1)] - a[y * W + Math.max(0, xx - rad)];
      }
    }
    for (let xx = 0; xx < W; xx++) {
      let acc = 0;
      for (let i = -rad; i <= rad; i++) acc += tmp[Math.min(H - 1, Math.max(0, i)) * W + xx];
      for (let y = 0; y < H; y++) {
        a[y * W + xx] = acc / n;
        acc += tmp[Math.min(H - 1, y + rad + 1) * W + xx] - tmp[Math.max(0, y - rad) * W + xx];
      }
    }
  };
  for (const a of [r, gr, b]) { blur(a, 1); blur(a, 1); }
  blur(wet, 4); blur(wet, 4);
  const id = x.createImageData(W, H), d = id.data;
  for (let k = 0; k < N; k++) {
    let R = r[k], Gc = gr[k], B = b[k];
    if (w.ground[k] === G.water) {
      // the further from the bank, the deeper blue
      const deep = Math.min(1, Math.max(0, (wet[k] - 0.55) / 0.45));
      R = R * (1 - 0.45 * deep); Gc = Gc * (1 - 0.3 * deep); B = B * (1 - 0.12 * deep);
    }
    // a little less saturated and warmer, like a painted map
    const L = 0.3 * R + 0.59 * Gc + 0.11 * B;
    d[k * 4] = (R * 0.8 + L * 0.2) * 1.03; d[k * 4 + 1] = (Gc * 0.8 + L * 0.2) * 0.98; d[k * 4 + 2] = (B * 0.8 + L * 0.2) * 0.9; d[k * 4 + 3] = 255;
  }
  x.putImageData(id, 0, 0);
  // the ground alone, for the zoomed map and the minimap, where the props are drawn true to scale
  const ground = document.createElement('canvas');
  ground.width = W; ground.height = H;
  ground.getContext('2d').drawImage(cv, 0, 0);
  // the props in miniature, back to front, each on a small shadow (the whole-island view)
  const s1 = v6.props && v6.props.one;
  if (s1) {
    const list = w.props.filter((o) => !FLAT_KEYS.has(o.key)).sort((a, c) => a.y + a.h - c.y - c.h);
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.fillStyle = 'rgba(30,20,10,0.28)';
    for (const o of list) {
      const pf = prop1(o.s || o.key);
      if (!pf) continue;
      const [img, f] = pf;
      // trees and houses drawn larger than true size, so woods close up and towns read as towns
      const big = o.key === 'oak' || o.key === 'pine' ? 2 : o.key === 'bush' ? 1.5 : HOUSE_KEYS.has(o.key) ? 1.35 : 1;
      const [sx, sy, sw, sh, ax, ay] = f, sc = big / 32;
      const fx = o.x + o.w / 2, fy = o.y + o.h;
      x.beginPath(); x.ellipse(fx + 0.4 * big, fy - 0.2, Math.max(0.8, o.w * 0.5 * big), Math.max(0.5, o.w * 0.18 * big), 0, 0, Math.PI * 2); x.fill();
      x.drawImage(img, sx, sy, sw, sh, fx - ax * sc, fy - ay * sc, sw * sc, sh * sc);
    }
  }
  return { cv, ground, world: w };
}
/** A prop's zoom 1 frame: the land's own sheet first, then Land I's. */
function prop1(key) {
  const own = v6[land().props]?.one, f = own && own.frames[key];
  if (f) return [own.img, f];
  const b = v6.props?.one, g = b && b.frames[key];
  return g ? [b.img, g] : null;
}
/** The props (houses, trees, stalls) from the front, true to scale at s canvas pixels per tile,
 *  as in the world itself: the map in Siege's oblique view (13.11.). */
function mapProps(x, x0, y0, s, wpx, hpx) {
  const s1 = v6.props && v6.props.one, w = game.world;
  if (!s1) return;
  const x1 = x0 + wpx / s, y1 = y0 + hpx / s, list = [];
  eachNear(w.propCells, x0 - 12, y0 - 4, x1 + 12, y1 + 20, (o) => {
    if (o.x > x1 || o.x + o.w < x0 || o.y > y1 + 18 || o.y + o.h < y0) return;
    if (!FLAT_KEYS.has(o.key)) list.push(o);
  });
  list.sort((a, c) => a.y + a.h - c.y - c.h);
  const sc = s / 32;
  x.fillStyle = 'rgba(30,20,10,0.28)';
  for (const o of list) {
    const pf = prop1(o.s || o.key);
    if (!pf) continue;
    const [img, f] = pf;
    const [sx, sy, sw, sh, ax, ay] = f, fx = (o.x + o.w / 2 - x0) * s, fy = (o.y + o.h - y0) * s;
    x.beginPath(); x.ellipse(fx + 0.3 * s, fy - 0.1 * s, Math.max(1, o.w * 0.5 * s), Math.max(0.6, o.w * 0.16 * s), 0, 0, Math.PI * 2); x.fill();
    x.drawImage(img, sx, sy, sw, sh, fx - ax * sc, fy - ay * sc, sw * sc, sh * sc);
  }
}
// the map's view: centre in tiles and canvas pixels per tile (1 = the whole island)
const mapView = { x: 0, y: 0, s: 5 };
// in screen pixels per tile: it opens with houses a finger wide, and goes in to twice that
const MAP_OPEN = 7, MAP_MAX = 16;
const mapFit = () => Math.max($('mapCv').width / game.world.W, $('mapCv').height / game.world.H);
/** Canvas pixels per screen pixel of the map (the canvas is drawn larger or smaller than it is). */
const mapRatio = () => { const cv = $('mapCv'), r = cv.getBoundingClientRect().width; return r > 0 ? cv.width / r : 1; };
function mapZoom(f, ax, ay) {
  const cv = $('mapCv'), s0 = mapView.s, s1 = Math.max(mapFit(), Math.min(MAP_MAX * mapRatio(), s0 * f));
  // keep the point under the pointer (canvas px) where it is
  const px = ax ?? cv.width / 2, py = ay ?? cv.height / 2;
  mapView.x += (px - cv.width / 2) * (1 / s0 - 1 / s1);
  mapView.y += (py - cv.height / 2) * (1 / s0 - 1 / s1);
  mapView.s = s1;
  drawMapView();
}
function toggleMap(force) {
  mapOpen = force ?? !mapOpen;
  $('map').classList.toggle('hidden', !mapOpen);
  paused = mapOpen || !!menu?.isOpen?.();
  if (!mapOpen) { last = performance.now(); return; }
  const p = game.player;
  mapView.x = p.x; mapView.y = p.y; mapView.s = Math.max(mapFit(), MAP_OPEN * mapRatio());
  drawMapView();
  $('mapLegend').textContent = T('mapLegend');
  standingPanel();
}
/** Draws the map at mapView: ground, gang colours, houses from the front, icons, names, thieves. */
function drawMapView() {
  const w = game.world;
  if (!mapBase || mapBase.world !== w) mapBase = buildMap(w);
  const cv = $('mapCv'), x = cv.getContext('2d'), CW = cv.width, CH = cv.height;
  const s = mapView.s;
  // keep the island on the canvas
  const hw = CW / 2 / s, hh = CH / 2 / s;
  mapView.x = hw * 2 >= w.W ? w.W / 2 : Math.max(hw, Math.min(w.W - hw, mapView.x));
  mapView.y = hh * 2 >= w.H ? w.H / 2 : Math.max(hh, Math.min(w.H - hh, mapView.y));
  const x0 = mapView.x - hw, y0 = mapView.y - hh;
  const at = (px, py) => [(px - x0) * s, (py - y0) * s];
  x.fillStyle = '#2b5a7a'; x.fillRect(0, 0, CW, CH);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  const close = s >= 2;
  x.drawImage(close ? mapBase.ground : mapBase.cv, x0, y0, CW / s, CH / s, 0, 0, CW, CH);
  // the quarters in their gang's colour (Reviere); the watch's quarters stay plain
  const D = w.districts, tl = turfLayer(w), cell = w.W / D.gw;
  x.drawImage(tl, x0 / cell, y0 / cell, CW / s / cell, CH / s / cell, 0, 0, CW, CH);
  if (close) mapProps(x, x0, y0, s, CW, CH);
  const vg = x.createRadialGradient(CW / 2, CH / 2, CH * 0.45, CW / 2, CH / 2, CW * 0.62);
  vg.addColorStop(0, 'rgba(60,36,12,0)'); vg.addColorStop(1, 'rgba(60,36,12,0.38)');
  x.fillStyle = vg; x.fillRect(0, 0, CW, CH);
  const u = mapRatio() * 1.1; // icons and names keep their size on the screen, whatever the canvas is shown at
  const icon = (name, px, py) => { const [ix, iy] = at(px, py); x.drawImage(mapIcons[name], Math.round(ix - 14 * u), Math.round(iy - 14 * u), 28 * u, 28 * u); };
  x.font = `700 ${Math.round(17 * u)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; x.textAlign = 'center'; x.lineJoin = 'round'; x.lineWidth = 4 * u; x.strokeStyle = '#2b1a0e'; x.fillStyle = '#fff6dc';
  for (const b of w.boards) { if (!boardUp(game, b)) x.globalAlpha = 0.35; icon('board', b.x, b.y); x.globalAlpha = 1; }
  for (const r of HEHLERS) icon('coin', r.x + r.w / 2, r.y + r.h / 2);
  for (const r of PAINTERS) icon('paint', r.x + r.w / 2, r.y + r.h / 2);
  if (STUD.gate) icon('horse', STUD.gate.x, STUD.gate.y);
  if (game.riot) icon('fork', game.riot.x, game.riot.y);
  VILLAGES.forEach((v, i) => {
    const [vx, vy] = at(v.x, v.y);
    x.fillStyle = '#fff6dc';
    x.strokeText(v.name, vx, vy + 30 * u); x.fillText(v.name, vx, vy + 30 * u);
    const o = game.turf[i];
    if (o === WATCH) return;
    x.font = `700 ${Math.round(13 * u)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; x.fillStyle = gangColour(GANGS[o]);
    x.strokeText(T('gang_' + GANGS[o].id), vx, vy + 46 * u); x.fillText(T('gang_' + GANGS[o].id), vx, vy + 46 * u);
    x.font = `700 ${Math.round(17 * u)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  });
  const t = target();
  if (t) icon('flag', t.x, t.y);
  const gq = game.party?.goose;
  if (gq && !game.party.over) { const [gx, gy] = at(gq.x, gq.y); x.fillStyle = RING_THIEF; x.strokeStyle = '#2b1a0e'; x.lineWidth = 2 * u; x.fillRect(gx - 7 * u, gy - 7 * u, 14 * u, 14 * u); x.strokeRect(gx - 7 * u, gy - 7 * u, 14 * u, 14 * u); }
  for (const o of otherThieves()) {
    const [ox, oy] = at(o.horse ? o.horse.x : o.x, o.horse ? o.horse.y : o.y);
    x.fillStyle = SEAT_RING[o.seat]; x.strokeStyle = '#2b1a0e'; x.lineWidth = 2 * u;
    x.beginPath(); x.arc(ox, oy, 7 * u, 0, Math.PI * 2); x.fill(); x.stroke();
  }
  const p = game.player, img = tiles.pointer, [pxs, pys] = at(p.x, p.y);
  x.save(); x.translate(pxs, pys); x.rotate((p.horse || p).heading - Math.PI / 2);
  x.drawImage(img, -img.width * u / 2, -img.height * u / 2, img.width * u, img.height * u); x.restore();
}
// dragging, the wheel and two fingers move and zoom the map; a tap beside it closes it
const mapPtrs = new Map();
let mapPinch = 0;
const toCanvas = (e) => { const cv = $('mapCv'), r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
function mapPointer() {
  const cv = $('mapCv');
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); cv.setPointerCapture(e.pointerId); mapPtrs.set(e.pointerId, toCanvas(e)); mapPinch = 0; });
  cv.addEventListener('pointermove', (e) => {
    const was = mapPtrs.get(e.pointerId);
    if (!was) return;
    const now = toCanvas(e);
    if (mapPtrs.size === 2) {
      const [a, b] = [...mapPtrs.values()];
      const other = a === was ? b : a, d = Math.hypot(now[0] - other[0], now[1] - other[1]);
      if (mapPinch) mapZoom(d / mapPinch, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
      mapPinch = d;
    } else {
      mapView.x -= (now[0] - was[0]) / mapView.s; mapView.y -= (now[1] - was[1]) / mapView.s;
      drawMapView();
    }
    mapPtrs.set(e.pointerId, now);
  });
  const up = (e) => { mapPtrs.delete(e.pointerId); mapPinch = 0; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [ax, ay] = toCanvas(e); mapZoom(e.deltaY < 0 ? 1.25 : 0.8, ax, ay); }, { passive: false });
}
// gang colours over the quarters, one cell per 8 tiles, drawn smooth; rebuilt when a quarter changes hands
function turfLayer(w) {
  const key = game.turf.join();
  if (turfShown && turfShown.key === key) return turfShown.cv;
  const D = w.districts, cv = document.createElement('canvas');
  cv.width = D.gw; cv.height = D.gh;
  const x = cv.getContext('2d'), img = x.createImageData(D.gw, D.gh);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (let k = 0; k < D.cells.length; k++) {
    const o = game.turf[D.cells[k]];
    if (o === WATCH) continue;
    const [r, gg, b] = rgb(gangColour(GANGS[o]));
    img.data[k * 4] = r; img.data[k * 4 + 1] = gg; img.data[k * 4 + 2] = b; img.data[k * 4 + 3] = 92;
  }
  x.putImageData(img, 0, 0);
  turfShown = { key, cv };
  return cv;
}
// standing with each gang under the map: the gang's man (v6 sprite), name, stage and a bar
function standingPanel() {
  const box = $('gangs');
  if (box.children.length !== GANGS.length || box.dataset.land !== String(landNo())) {
    box.innerHTML = ''; box.dataset.land = landNo();
    for (const k of GANGS) {
      box.insertAdjacentHTML('beforeend', `<div class="gang" data-g="${k.id}"><canvas width="40" height="40"></canvas><div><b></b><span></span><div class="bar thin rep"><div class="fill"></div></div></div></div>`);
    }
  }
  GANGS.forEach((k, i) => {
    const row = box.children[i], r = game.rep[i], st = stage(r);
    // the gang's picture, once its sheet has come in
    const c = row.querySelector('canvas'), sh = gangSheet(k), f = !c.dataset.done && v6frame(sh, `${sh}_s_idle1`);
    if (f) { const cx = c.getContext('2d'), [sx, sy, sw, sh] = f.r, sc = Math.min(36 / sw, 38 / sh); cx.imageSmoothingEnabled = false; cx.drawImage(f.img, sx, sy, sw, sh, (40 - sw * sc) / 2, 40 - sh * sc, sw * sc, sh * sc); c.dataset.done = '1'; }
    row.querySelector('b').textContent = T('gang_' + k.id);
    row.querySelector('b').style.color = gangColour(k);
    row.querySelector('span').textContent = `${k.own ? T('bandMen', game.band?.men || 0) : T('stage_' + STAGES[st])} · ${T('turfCount', game.turf.filter((o) => o === i).length)}`;
    const bar = row.querySelector('.fill');
    bar.style.width = ((r + 100) / 2) + '%';
    bar.className = 'fill st' + st;
  });
}

// minimap in the corner, as in Siege: the land around the thief, his heading, the goal
let miniT = 0;
function drawMini() {
  const cv = $('minimap');
  if (!cv.offsetParent) return;
  const w = game.world;
  if (!mapBase || mapBase.world !== w) mapBase = buildMap(w);
  const x = cv.getContext('2d'), p = game.player;
  const span = 64, sc = cv.width / span; // tiles across, px per tile: houses read as houses
  const tw = span, th = cv.height / sc;
  const x0 = p.x - tw / 2, y0 = p.y - th / 2;
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.fillStyle = '#2b5a7a'; x.fillRect(0, 0, cv.width, cv.height);
  x.drawImage(mapBase.ground, x0, y0, tw, th, 0, 0, cv.width, cv.height);
  mapProps(x, x0, y0, sc, cv.width, cv.height);
  const at = (px, py) => [(px - x0) * sc, (py - y0) * sc];
  const icon = (name, px, py) => {
    let [ix, iy] = at(px, py);
    ix = Math.max(10, Math.min(cv.width - 10, ix)); iy = Math.max(10, Math.min(cv.height - 10, iy));
    x.drawImage(mapIcons[name], Math.round(ix - 10), Math.round(iy - 10), 20, 20);
  };
  for (const r of HEHLERS) icon('coin', r.x + r.w / 2, r.y + r.h / 2);
  for (const r of PAINTERS) icon('paint', r.x + r.w / 2, r.y + r.h / 2);
  if (STUD.gate) icon('horse', STUD.gate.x, STUD.gate.y);
  if (game.riot) icon('fork', game.riot.x, game.riot.y);
  for (const b of w.boards) { const [bx, by] = at(b.x, b.y); if (bx > 0 && by > 0 && bx < cv.width && by < cv.height) icon('board', b.x, b.y); }
  // pickups as gold dots
  x.fillStyle = RING_THIEF;
  for (const q of game.pickups) if (!q.wait) { const [qx, qy] = at(q.x, q.y); if (qx > 0 && qy > 0 && qx < cv.width && qy < cv.height) x.fillRect(Math.round(qx) - 2, Math.round(qy) - 2, 4, 4); }
  // the chasing watch as red dots, like the rings under them in the far view
  x.fillStyle = RING_GUARD;
  for (const q of [...game.guards, ...game.members]) if (q.chasing && !q.knocked) { const [gx, gy] = at(q.x, q.y); x.fillRect(Math.round(gx) - 2, Math.round(gy) - 2, 5, 5); }
  for (const o of otherThieves()) { const ox = o.horse ? o.horse.x : o.x, oy = o.horse ? o.horse.y : o.y; const [gx, gy] = at(ox, oy); x.fillStyle = SEAT_RING[o.seat]; x.fillRect(Math.round(gx) - 3, Math.round(gy) - 3, 6, 6); }
  const gq = game.party?.goose;
  if (gq && !game.party.over) { const [gx, gy] = at(gq.x, gq.y); x.fillStyle = '#2b1a0e'; x.fillRect(Math.round(gx) - 5, Math.round(gy) - 5, 10, 10); x.fillStyle = RING_THIEF; x.fillRect(Math.round(gx) - 4, Math.round(gy) - 4, 8, 8); }
  const t = target();
  if (t) icon('flag', t.x, t.y);
  const img = tiles.pointer;
  x.save(); x.translate(cv.width / 2, cv.height / 2); x.rotate((p.horse || p).heading - Math.PI / 2);
  x.drawImage(img, -img.width / 2, -img.height / 2); x.restore();
}
// Robin's head from his v6 front view, doubled, for the portrait box
function drawPortrait() {
  const s = v6.robin?.one, r = s?.frames.robin_s_idle1;
  if (!r) return;
  const cv = $('portrait'), x = cv.getContext('2d');
  const [sx, sy, sw] = r, size = Math.min(sw, 56);
  x.imageSmoothingEnabled = false;
  x.fillStyle = '#4a6a2a'; x.fillRect(0, 0, cv.width, cv.height);
  x.drawImage(s.img, sx + Math.round((sw - size) / 2), sy, size, size, (cv.width - size * 2) / 2, 4, size * 2, size * 2);
}

// ---------- HUD ----------
// Banners stay their reading time (hud/README.md). A new one waits until the current one has been
// read; one with the same key (a running count) replaces it at once.
let bannerT = 0, bannerHold = 0, bannerKey = '', bannerQ = [];
// ---------- town criers and the ballad singer (news.js) ----------
let criers = null, criersOf = null;
const news = {};
/** The criers' places: the Altstadt's middle and the market, each on the nearest open tile. */
function crierSpots() {
  if (criersOf === game.world) return criers;
  const w = game.world, at = CRIERS.length ? CRIERS : [{ x: START.x - 9, y: START.y - 4 }];
  criers = at.map((a) => {
    for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = Math.floor(a.x) + dx, y = Math.floor(a.y) + dy;
      if (!w.solid[y * w.W + x]) return { x: x + 0.5, y: y + 0.5 };
    }
    return a;
  });
  criersOf = w;
  return criers;
}
function newsLine(n) {
  const items = newsItems(game, sky.live ? T(WX[sky.kind]) : null);
  return say(T, items[n % items.length]);
}
function showNews(who, text, sound) {
  const el = $('news');
  el.firstChild.textContent = who; el.lastChild.textContent = text;
  el.style.top = Math.round($('clock').getBoundingClientRect().bottom + 4) + 'px';
  el.style.opacity = 1; newsT = 7.5;
  A.sfx(sound);
}
let newsT = 0;
function newsStep(dt) {
  const c = crierStep(news, game, crierSpots(), dt);
  if (c) showNews(T('crier'), newsLine(news.call), 'bell');
  const b = balladStep(news, game, dt);
  if (b && b.who === 'crier') showNews(T('crier'), newsLine(b.verse), 'bell');
  else if (b && b.mor) showNews(`${T('ballad')} · ${T('mt_' + b.mor[0])}`, T('mor_' + b.mor[0], b.mor[1]), 'strum');
  else if (b) {
    const lines = b.station === 'gang' ? T('song_gang', T('gang_' + GANGS[b.gang].id)) : TL('song_' + b.station);
    showNews(`${T('ballad')} · ${TL('st_' + b.station)}`, lines[b.verse % lines.length], 'strum');
  }
  if (newsT > 0 && (newsT -= dt) <= 0) $('news').style.opacity = 0;
}
function banner(text, s = 2.2, key = '') {
  if (bannerT > 0 && bannerHold > 0 && text !== $('banner').textContent && !(key && key === bannerKey)) {
    bannerQ = bannerQ.filter((b) => b.text !== text && !(key && b.key === key));
    bannerQ.push({ text, s, key });
    if (bannerQ.length > 3) bannerQ.shift();
    return;
  }
  showBanner(text, s, key);
}
function showBanner(text, s, key) {
  $('banner').textContent = text; $('banner').style.opacity = 1;
  bannerT = readSeconds(text, s); bannerHold = readSeconds(text); bannerKey = key;
}
function tickBanner(dt) {
  if (bannerT <= 0) return;
  bannerT -= dt; bannerHold -= dt;
  if (bannerQ.length && (bannerHold <= 0 || bannerT <= 0)) { const b = bannerQ.shift(); showBanner(b.text, b.s, b.key); }
  else if (bannerT <= 0) $('banner').style.opacity = 0;
}
function buildForks() {
  $('forks').innerHTML = Array.from({ length: game.rules?.maxWanted || MAX_WANTED }, () => '<img src="assets/ui/tb_fork_off.png" alt="">').join('');
  // weapon slots as Siege's ability slots: icon, ammo, the key on the armed one
  $('weapons').innerHTML = WEAPON_ORDER.map((k) => `<div class="slot" data-w="${k}"><img src="assets/ui/tb_${k}.png" alt=""><b class="charges">0</b></div>`).join('');
}
let shown = {};
let clopN = -1;
const WX = { clear: 'wxClear', cloudy: 'wxCloudy', fog: 'wxFog', drizzle: 'wxDrizzle', rain: 'wxRain', snow: 'wxSnow', storm: 'wxStorm' };
function hud(dt) {
  const g = game;
  g.sightMul = sightFactor();
  A.onEvents(g.events);
  // hoofbeats on every gallop frame, louder the faster
  const hh = g.player.horse;
  if (hh && hh.speed > 0.3) { const n = Math.floor(hh.phase * 4) % 4; if (n !== clopN) { clopN = n; A.sfx(isBoat(hh) ? (n % 2 ? '' : 'paddle') : 'clop', Math.min(1, 0.35 + hh.speed / 12)); } }
  A.mood(g.wanted >= 2 ? 'action' : g.wanted === 1 || daylight() < 0.3 ? 'sneak' : 'calm');
  A.ambience(sky, 1 - daylight(), dt);
  const clock = clockText() + (sky.live ? ` · ${T(WX[sky.kind])}${sky.temp != null ? ` ${Math.round(sky.temp)}°` : ''}` : '');
  if (clock !== shown.clock) {
    // right under the top bar, which wraps to more rows on narrow phones
    $('clock').style.top = Math.round($('topbar').getBoundingClientRect().bottom + 3) + 'px';
    $('clock').textContent = clock; shown.clock = clock;
  }
  if (g.wanted !== shown.wanted) {
    [...$('forks').children].forEach((img, i) => { img.src = `assets/ui/tb_fork${i < g.wanted ? '' : '_off'}.png`; });
    shown.wanted = g.wanted;
  }
  partyHud();
  if (run) { const left = mmss(runLeft(run)) + (run.daily ? ' · ' + dailyTask(run) : ''); if (left !== shown.run) { $('runT').textContent = left; shown.run = left; $('runBox').classList.toggle('late', runLeft(run) <= 60); } }
  if (g.taler !== shown.taler) { $('taler').textContent = g.taler; shown.taler = g.taler; }
  // the legend rank beside the name, in free play (fame.js)
  const nm = g.craft === meta.craft && net?.role !== 'guest' ? `Robin · ${T('rank_' + RANKS[g.rank || 0])}` : 'Robin';
  if (shown.name !== nm) { $('hName').textContent = nm; shown.name = nm; }
  if (g.sold !== shown.sold) { $('sold').textContent = g.sold; shown.sold = g.sold; }
  const pl = g.player;
  if (pl.hp !== shown.hp) {
    $('hpFill').style.width = (100 * pl.hp) / (pl.maxHp || MAX_HP) + '%';
    $('hpTxt').textContent = `${Math.ceil(pl.hp / 2)} / ${(pl.maxHp || MAX_HP) / 2}`;
    shown.hp = pl.hp;
  }
  if (pl.armour !== shown.armour) { $('vestFill').style.width = (100 * pl.armour) / MAX_ARMOUR + '%'; $('vestBar').classList.toggle('hidden', !pl.armour); shown.armour = pl.armour; }
  if (g.lives !== shown.lives) { $('lives').textContent = g.lives; shown.lives = g.lives; }
  if (g.gold !== shown.gold) { $('golds').textContent = g.gold; shown.gold = g.gold; }
  const wk = pl.weapon + ':' + WEAPON_ORDER.map((k) => pl.ammo[k]).join(',');
  if (wk !== shown.weapon) {
    shown.weapon = wk;
    for (const sl of $('weapons').children) {
      const k = sl.dataset.w, n = pl.ammo[k];
      sl.classList.toggle('armed', pl.weapon === k);
      sl.classList.toggle('empty', !n);
      sl.querySelector('.charges').textContent = n;
      sl.title = T('w_' + k);
      const hk = sl.querySelector('.hk');
      if (pl.weapon === k && !hk) sl.insertAdjacentHTML('beforeend', '<span class="hk">F</span>');
      else if (pl.weapon !== k && hk) hk.remove();
    }
  }
  $('tRun').lastChild.textContent = T(pl.horse ? 'btnRun' : 'btnJump');
  const h = g.player.horse;
  // the third bar is the horse's breath; on foot it stays empty and says so
  $('stam').classList.toggle('off', !h);
  if (h) {
    $('stamFill').style.width = h.stamina + '%';
    $('stamFill').classList.toggle('low', h.stamina < 25);
    const gt = gaitOf(g);
    $('gait').textContent = gt ? T(gt) : '';
  } else if ($('gait').textContent !== T('onFoot')) $('gait').textContent = T('onFoot');
  newsStep(dt);
  metaStep(dt);
  miniT -= dt;
  if (miniT <= 0) { miniT = 0.2; drawMini(); }
  // context hint
  let hint = '';
  const nh = !h && nearestHorse(g);
  const nt = !h && !nh && nearestTraveller(g);
  if (nh) hint = isBoat(nh) ? TL('hintMountRaft') : nh.stolen ? T('hintMount') : !nh.kind || nh.kind === 'horse' ? T('hintSteal') : T('hintStealK', T('k_' + nh.kind));
  else if (nt) hint = nt.kind === 'rider' ? T('hintRobRider') : T('hintStealK', T('k_' + nt.kind));
  else if (riotInfo(g)?.near) { const r = riotInfo(g); hint = T('hintRiot', r.hits, r.need, mmss(r.left)); }
  else if (!h && !net && atGate(pl)) hint = g.stud.owned ? T('hintStud') : T('hintStudBuy', STUD_COST);
  else if (!h && net?.role !== 'guest' && !classicGame && atFuhrhof(pl)) hint = T('hintFuhrhof');
  else if (h && stableCheck(g, h) === 'ok') hint = T('hintStable');
  else if (h && h.speed < 0.3 && h.kind === 'hay') hint = T('hidHay');
  else if (!h && nearBoardOf(pl) && boardHint(nearBoardOf(pl))) hint = boardHint(nearBoardOf(pl));
  else if (g.mission) hint = missionHint(g.mission);
  else if (h && g.wanted > 0) hint = T(h.stolen ? 'hintPaint' : 'hintLose');
  else if (h && h.stolen) hint = T('hintSell');
  else if (!h && g.sold > 0) hint = T('hintJobs');
  else if (!h) hint = T('hintFind');
  const dNow = hereDistrict(g);
  if (dNow !== lastD) { if (lastD !== null && bannerT <= 0) banner(T('enter', VILLAGES[dNow].name, ownerName(g.turf[dNow])), 1.8, 'enter'); lastD = dNow; }
  if ($('hint').textContent !== hint) { $('hint').textContent = hint; $('hint').classList.toggle('hidden', !hint); }
  // touch buttons name what they do right now; the context button dims when nothing is in reach
  const nearBoard = !h && !g.mission && g.world.boards.some((b) => (b.x - pl.x) ** 2 + (b.y - pl.y) ** 2 < 2.2 * 2.2);
  const gate = !h && !nh && !net && atGate(pl), yard = !h && !nh && net?.role !== 'guest' && !classicGame && atFuhrhof(pl);
  $('tAct').lastChild.textContent = h ? T('btnOff') : nh ? T(nh.stolen ? 'btnMount' : 'btnSteal') : nt ? T('btnSteal') : gate ? T('btnStud') : yard ? T('btnFuhrhof') : nearBoard ? T('btnJob') : T('btnSteal');
  $('tAct').classList.toggle('idle', !h && !nh && !nt && !nearBoard && !gate && !yard);
  const armed = pl.weapon && pl.ammo[pl.weapon] > 0;
  $('tFire').lastChild.textContent = T(armed ? 'btnFire' : 'btnShove');
  const fi = $('tFire').firstChild;
  fi.hidden = !armed;
  if (armed && !fi.src.endsWith(`tb_${pl.weapon}.png`)) fi.src = `assets/ui/tb_${pl.weapon}.png`;
  $('tRun').classList.toggle('on', !!h && touch.run);
  // current job and its time
  const m = g.mission;
  $('mission').classList.toggle('hidden', !m);
  if (m) {
    // the fight for a quarter counts down to the bell, everything else to its deadline
    const left = m.offer ? 0 : Math.max(0, Math.ceil(m.type === 'turf' ? m.left : m.until - g.t));
    const txt = m.type === 'order' ? T('mOrder', T('coat_' + m.coat)) : m.type === 'race' ? T('mRace', m.village)
      : m.type === 'fetch' ? T('mFetch') : m.type === 'escape' ? T('mEscape') : m.type === 'rampage' ? T('mRampage', m.count, m.need)
      : m.type === 'deliver' ? T('mDeliver', T('coat_' + m.coat)) : m.type === 'distract' ? T('mDistract', Math.floor(m.held), m.need)
      : m.type === 'turf' ? T('mTurf', VILLAGES[m.district].name) : m.type === 'defend' ? T('mDefend', VILLAGES[m.district].name)
      : m.side ? (m.offer ? T('mOffer') : m.type === 'medic' ? T('mMedic', m.village) : T('m' + m.type[0].toUpperCase() + m.type.slice(1))) : T('m_' + m.type);
    if ($('mText').textContent !== txt) $('mText').textContent = txt;
    const icon = { order: 'horse', fetch: 'horse', race: 'flag', escape: 'flag', rampage: 'eggs', deliver: 'horse', chase: 'horse', carry: 'horse', boss: 'horse', coup: 'coin', distract: 'flag', sabotage: 'board', conquer: 'board', turf: 'board', defend: 'board', fare: 'coin', ferry: 'flag', medic: 'heart', bailiff: 'horse' }[m.type];
    if (!$('mIcon').src.endsWith(`tb_${icon}.png`)) $('mIcon').src = `assets/ui/tb_${icon}.png`;
    $('mTime').textContent = m.offer ? '' : left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left;
    $('mission').classList.toggle('late', !m.offer && left <= 15);
  }
  for (const e of g.events) {
    if (e.type === 'sold') banner(e.bonus ? T('soldOrder', e.price, e.bonus) : T('sold', e.price));
    else if (e.type === 'painted') banner(T('painted', T('coat_' + e.coat)));
    else if (e.type === 'poor') banner(T('poor', e.cost));
    else if (e.type === 'gold') banner(T('gold', e.count), 2.6);
    else if (e.type === 'whistle') banner(T('whistle'), 1.4);
    else if (e.type === 'mission') banner(e.state === 'start' && e.mission.gang !== undefined ? `${T('gang_' + GANGS[e.mission.gang].id)}: ${T('m_start', e.mission.reward)}` : T('m_' + e.state, e.mission.reward), e.state === 'start' ? 2.6 : 3);
    else if (e.type === 'wanted' && e.why === 'paint') { /* the painted banner says it */ }
    else if (e.type === 'refuse') banner(T('refuse'));
    else if (e.type === 'caught') { banner(T('caught', e.lost, e.lives), 3); hurt(); }
    else if (e.type === 'gameover') { banner(T('gameover', e.taler, e.sold), 4.5); hurt(); }
    else if (e.type === 'hurt') hurt();
    else if (e.type === 'pickup') banner(T('got_' + e.kind), 1.6);
    else if (e.type === 'mail') banner(T('mail', e.taler), 2.2);
    else if (e.type === 'side' && e.state === 'start') banner(T('sideStart_' + e.mission.type), 2);
    else if (e.type === 'side' && e.state === 'caught') banner(T('sideCaught'), 2);
    else if (e.type === 'perk') banner(TL('perk_' + e.perk), 4);
    else if (e.type === 'balk') banner(T('balk'), 1.4);
    else if (e.type === 'joined' && e.who !== mySeat()) banner(T('netJoined', e.name), 2.6);
    else if (e.type === 'left') banner(T('netLeft', e.name), 2.6);
    else if (e.type === 'party') partyBanner(e);
    else if (e.type === 'riot') { if (e.state === 'start') banner(T('riotStart', VILLAGES[e.d].name), 4); else if (e.state === 'hit') banner(T('riotHit', e.hits, e.need), 1.2, 'riotHit'); else banner(T(e.state === 'won' ? 'riotWon' : 'riotLost', VILLAGES[e.d].name, e.reward), 4); }
    else if (e.type === 'stud') banner(T('stud_' + e.what, e.name ?? e.n ?? e.reward ?? e.pay), e.what === 'bookDone' || e.what === 'yard' ? 4 : 2.6);
    else if (e.type === 'rep' && e.changed) banner(T('repStage', T('gang_' + GANGS[e.gang].id), T('stage_' + STAGES[e.stage])), 2.6);
    else if (e.type === 'gangRefuse') banner(T('gangRefuse', T('gang_' + GANGS[e.gang].id)), 2.4);
    else if (e.type === 'boardGone') banner(T('hintBoardDown'), 1.8);
    else if (e.type === 'turf') { banner(T('turfWon', VILLAGES[e.district].name, T('gang_' + GANGS[e.gang].id)), 3.5); turfShown = null; }
    else if (e.type === 'coup') {
      if (net?.role !== 'guest') coupDone(meta.prog, e.land);
      meta.t = 0;
      const next = LANDS[e.land + 1];
      banner(next ? T('coupDone', T('land_' + next.id)) : T('coupLast'), 5); A.sfx('perk');
      // the Great Coup: what becomes of the register is chosen at once (Drei Enden)
      if (!next && !net && endOpen(meta.prog)) setTimeout(() => { if (!landsOpen && playing) openLands(); }, 2500);
    }
    else if (e.type === 'bossHorse') banner(T('bossHorse', T('gang_' + GANGS[e.gang].id)), 4);
    else if (e.type === 'pick') banner(T('pick', e.pay), 1.6);
    else if (e.type === 'toll') banner(T('endToll', e.pay), 2);
    else if (e.type === 'daily') { banner(T('dailyDone', e.bonus), 3.5); A.jingle('victory'); }
    else if (e.type === 'band') banner(T('band_' + e.what, e.pay ?? e.n), e.what === 'found' ? 4 : 2.6);
    else if (e.type === 'raid') {
      if (e.state === 'start') { banner(T('raidStart', T('gang_' + GANGS[e.gang].id), VILLAGES[e.d].name), 4); A.sfx('refuse'); }
      else if (e.state === 'hit') banner(T('raidHit', e.hits, e.need), 1.2, 'raidHit');
      else banner(T(e.state === 'won' ? 'raidWon' : 'raidLost', VILLAGES[e.d].name, e.reward), 4);
    }
    else if (e.type === 'cover' && g.t - coverT > 8) { coverT = g.t; banner(T('cover', T('gang_' + GANGS[e.gang].id)), 2); }
    else if (e.type === 'pulled') { banner(T(e.gang !== undefined ? 'pulledGang' : 'pulled')); hurt(); }
    else if (e.type === 'wanted' && e.why !== 'cool') banner(T('wanted' + Math.min(e.level, 3)));
    else if (e.type === 'wanted' && e.level === 0) banner(T('lost'));
  }
  for (const e of g.events) e.hudSeen = true;
  tickBanner(dt);
}
function nearBoardOf(pl) { return game.world.boards.find((b) => (b.x - pl.x) ** 2 + (b.y - pl.y) ** 2 < 2.2 * 2.2) || null; }
let coverT = -99, turfShown = null, lastD = null;
function hurt() { const e = $('hurt-edge'); e.style.opacity = 1; setTimeout(() => { e.style.opacity = 0; }, 350); }

// ---------- stud farm and Moritaten (Gestüt, 13.11.2026) ----------
// Both outlive a game over and a new game: they are kept in localStorage and handed to every game.
const STORE = { stud: 'ph.gaul.stud', legend: 'ph.gaul.legend', lands: 'ph.gaul.lands', craft: 'ph.gaul.craft', band: 'ph.gaul.band' };
const readStore = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const writeStore = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked: only this visit */ } };
const meta = {
  stud: loadStud(readStore(STORE.stud)), legend: loadLegend(readStore(STORE.legend)), prog: loadProgress(readStore(STORE.lands)),
  craft: loadCraft(readStore(STORE.craft)), band: loadBand(readStore(STORE.band)), run: {}, fameRun: {}, saved: {}, t: 0, taler: 0,
};
const coupsDone = () => meta.prog.coup.filter(Boolean).length;
/** Hands the kept things to a new game. mode 'story' (free play alone): stud, craft and own band;
 *  'net' (a town of several thieves): the craft only; 'run' (classic, daily): nothing of the story. */
function attachMeta(g, mode = 'story') {
  g.stud = meta.stud; g.legend = meta.legend; meta.run = {}; meta.fameRun = {}; meta.taler = g.taler;
  g.craft = mode === 'run' ? {} : meta.craft;
  g.rank = mode === 'run' ? 0 : rankOf(meta.craft.fame);
  applyRules(g, mode === 'run' ? null : meta.prog);
  applyBand(g, mode === 'story' ? meta.band : null);
  spawnStud(g, addHorse);
}
function metaStep(dt) {
  const g = game;
  // thaler earned in free play count toward the land's goal (Drei Lande); classic runs do not
  const gain = g.taler - meta.taler;
  meta.taler = g.taler;
  if (!run && !classicGame && net?.role !== 'guest' && earn(meta.prog, landNo(), gain)) { banner(T('goalReached', T('in_' + land().id)), 4.5); A.sfx('perk'); meta.t = 0; }
  for (const [key, v] of net ? [] : legendStep(meta.legend, meta.run, g, dt)) {
    deed(g, 'legend', { key, v });
    banner(T('legendNew', T('mt_' + key)), 3.2);
    A.sfx('perk');
  }
  // fame and the legend ranks (fame.js): free play only, the host's own thief in a town of several
  if (!run && !classicGame && net?.role !== 'guest') {
    const up = fameStep(meta.craft, meta.fameRun, g, fameMul(meta.prog));
    if (up >= 0) {
      g.rank = up;
      banner(T('rankUp', T('rank_' + RANKS[up])), 4.5); A.jingle('levelup');
      deed(g, 'rank', { rank: up });
      meta.t = 0;
    }
  }
  if ((meta.t -= dt) > 0) return;
  meta.t = 2;
  for (const [k, v] of [['stud', saveStud(meta.stud)], ['legend', JSON.stringify(meta.legend)], ['lands', JSON.stringify(meta.prog)], ['craft', JSON.stringify(meta.craft)], ['band', JSON.stringify(meta.band)]]) {
    if (meta.saved[k] !== v) { writeStore(STORE[k], v); meta.saved[k] = v; }
  }
}

let studOpen = false, studTab = 'horses', studPick = [], studOpenT = 0, studMsg = '';
function openStud(tab) {
  studTab = tab; studPick = []; studOpen = true; studMsg = ''; studOpenT = performance.now();
  paused = true;
  $('stud').classList.remove('hidden');
  renderStud();
}
function closeStud() {
  studOpen = false;
  $('stud').classList.add('hidden');
  paused = mapOpen || !!menu?.isOpen?.();
  last = performance.now();
  meta.t = 0; // save what was bought or bred right away
}
const priceOf = (r) => (r.boss !== undefined ? BOSS_PRICE : KINDS[r.kind].price || COAT_PRICE[r.coat || '']);
const kindName = (r) => (r.boss !== undefined ? T('bossOf', T('gang_' + GANGS[r.boss].id)) : r.kind === 'horse' ? T('coat_' + (r.coat || '')) : T('k_' + r.kind));
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** A mount's side view, painted into a small canvas (the stud book and the horse list). */
function mountPic(cv, kind, coat) {
  const { sheet, key } = mountKey(kind, coat, false, 'e', 1);
  const s = v6[sheet], r = s && s.one.frames[key];
  const x = cv.getContext('2d');
  x.clearRect(0, 0, cv.width, cv.height);
  if (!r) { if (s || !quiet(sheet)) console.error('missing sprite', key); return; }
  const [sx, sy, sw, sh] = r, sc = Math.min((cv.width - 2) / sw, (cv.height - 2) / sh);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(s.one.img, sx, sy, sw, sh, Math.round((cv.width - sw * sc) / 2), Math.round(cv.height - sh * sc), Math.round(sw * sc), Math.round(sh * sc));
}
function renderStud() {
  const g = game, S = g.stud, here = atGate(g.player) && !g.player.horse;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const btn = (act, label, on = true, arg = '') => `<button type="button" class="wood" data-act="${act}" data-arg="${arg}"${on ? '' : ' disabled'}>${esc(label)}</button>`;
  for (const b of $('stud').querySelectorAll('.tabs [data-tab]')) { b.textContent = T('tab' + b.dataset.tab[0].toUpperCase() + b.dataset.tab.slice(1)); b.classList.toggle('on', b.dataset.tab === studTab); }
  $('studT').textContent = T(studTab === 'horses' || studTab === 'book' ? 'studTitle' : 'bookTitle');
  $('studX').textContent = T('close');
  let html = '';
  const pics = [];
  if (studTab === 'horses') {
    if (!S.owned) html = `<p>${esc(T('studLead'))}</p><p>${btn('yard', T('studBuy', STUD_COST), here && g.taler >= STUD_COST)}</p>`;
    else {
      html += `<p class="row"><span>${esc(T('studSlots', S.horses.length + (S.foal ? 1 : 0), S.slots))}</span>`;
      if (S.slots < MAX_SLOTS) html += btn('slots', T('studMore', SLOT_COST), here && g.taler >= SLOT_COST);
      if (!S.shed) html += btn('shed', T('studShed', SHED_COST), here && g.taler >= SHED_COST);
      html += '</p>';
      if (!S.horses.length && !S.foal) html += `<p>${esc(T('studEmpty'))}</p>`;
      html += '<div class="horses">';
      for (const r of S.horses) {
        const picked = studPick.includes(r.id);
        html += `<div class="horse${picked ? ' on' : ''}" data-act="pick" data-arg="${r.id}"><canvas width="72" height="52"></canvas><div><b>${esc(r.name)}</b><span>${esc(kindName(r))}</span>`
          + `<span>${esc(T('tempo'))} ${tempo(r.gene)} · ${esc(T('stamina'))} ${stamina(r.gene)}</span>${r.gene.trait ? `<span class="trait">${esc(T('trait_' + r.gene.trait))}</span>` : ''}</div>`
          + `${btn('sell', T('studSell', Math.round(priceOf(r) * r.gene.speed)), here, r.id)}</div>`;
        pics.push([r.kind, r.boss !== undefined ? GANGS[r.boss].horse : r.coat]);
      }
      if (S.foal) {
        html += `<div class="horse foal"><canvas width="72" height="52"></canvas><div><b>${esc(T('studFoal', S.foal.name, mmss(S.foal.left)))}</b><span>${esc(kindName(S.foal))}</span></div></div>`;
        pics.push([S.foal.kind, S.foal.coat]);
      }
      html += '</div>';
      const [a, b] = studPick.map((id) => S.horses.find((r) => r.id === id));
      const why = breedBlock(g, a, b);
      html += `<p class="row">${btn('breed', T('studBreed'), here && !why)}<span>${esc(why ? T('breed_' + why) : '')}</span></p>`;
    }
    if (!here) html += `<p class="away">${esc(T('studAway'))}</p>`;
  } else if (studTab === 'book') {
    html += `<p>${esc(T('bookCount', BOOK.filter((k) => S.book[k]).length))}</p><div class="book">`;
    for (const k of BOOK) {
      const [kind, coat, label] = k.startsWith('boss_') ? ['horse', GANGS.find((q) => 'boss_' + q.id === k).horse, T('bossOf', T('gang_' + k.slice(5)))]
        : k.startsWith('k_') ? [k.slice(2), '', T(k)] : ['horse', k.slice(5), T(k)];
      html += `<div class="cell${S.book[k] ? '' : ' missing'}"><canvas width="64" height="46"></canvas><span>${esc(S.book[k] ? label : T('bookMissing'))}</span></div>`;
      pics.push([kind, coat]);
    }
    html += '</div>';
    if (!S.owned) html += `<p class="away">${esc(T('studHowTo'))}</p>`;
  } else if (studTab === 'craft') html += craftHtml(esc, btn);
  else if (studTab === 'band') html += bandHtml(esc, btn);
  else {
    const have = new Map(moritaten(g.legend));
    if (!have.size) html += `<p>${esc(T('legendEmpty'))}</p>`;
    html += '<div class="legend">';
    for (const k of RECORDS) if (have.has(k)) html += `<div><b>${esc(T('mt_' + k))}</b><span>${esc(T('mor_' + k, have.get(k)))}</span></div>`;
    html += '</div>';
  }
  if (studMsg) html = `<p class="msg">${esc(studMsg)}</p>` + html;
  $('studBody').innerHTML = html;
  [...$('studBody').querySelectorAll('canvas')].forEach((cv, i) => mountPic(cv, ...pics[i]));
}
function studClick(e) {
  if (performance.now() - studOpenT < 250) return; // the tap that opened it from the map
  const tab = e.target.closest('[data-tab]');
  if (tab) { studTab = tab.dataset.tab; studMsg = ''; renderStud(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const g = game, act = el.dataset.act, id = +el.dataset.arg;
  if (act === 'yard' || act === 'slots' || act === 'shed') buy(g, act);
  else if (act === 'sell') { e.stopPropagation(); release(g, id, priceOf(g.stud.horses.find((r) => r.id === id))); studPick = studPick.filter((q) => q !== id); }
  else if (act === 'pick') studPick = studPick.includes(id) ? studPick.filter((q) => q !== id) : [...studPick, id].slice(-2);
  else if (act === 'breed' && studPick.length === 2 && breed(g, studPick[0], studPick[1])) studPick = [];
  else if (act === 'learn' && learn(meta.craft, el.dataset.arg, coupsDone())) { g.events.push({ type: 'learnt', branch: el.dataset.arg, lv: meta.craft[el.dataset.arg] }); meta.t = 0; }
  else if (act === 'found') { foundBand(g, rankOf(meta.craft.fame)); meta.t = 0; }
  else if (act === 'recruit') { recruit(g); meta.t = 0; }
  if (act === 'pick') A.sfx('clop');
  // what happened (bought, sold, bred) is said in the panel at once, the game being paused
  A.onEvents(g.events);
  studMsg = '';
  for (const ev of g.events.splice(0)) if (ev.type === 'stud') studMsg = T('stud_' + ev.what, ev.name ?? ev.n ?? ev.reward ?? ev.pay);
  else if (ev.type === 'poor') studMsg = T('poor', ev.cost);
  else if (ev.type === 'band') studMsg = T('band_' + ev.what, ev.pay ?? ev.n);
  else if (ev.type === 'learnt') { studMsg = T('learnt', T('cr_' + ev.branch + ev.lv)); A.sfx('perk'); }
  renderStud();
}

/** The craft tab: legend rank, fame to the next one, the four branches and what each step does. */
function craftHtml(esc, btn) {
  const c = meta.craft, r = rankOf(c.fame), nx = toNext(c.fame), pts = points(c, coupsDone());
  const story = !run && !classicGame && !net;
  let h = `<p class="row"><b>${esc(T('rank_' + RANKS[r]))}</b><span>${esc(nx ? T('fameNext', nx[0], nx[1], T('rank_' + RANKS[r + 1])) : T('fameTop'))}</span></p>`;
  h += `<div class="bar thin fame"><div class="fill" style="width:${nx ? Math.round((100 * nx[0]) / nx[1]) : 100}%"></div></div>`;
  h += `<p>${esc(T('craftLead'))} <b>${esc(T('craftPoints', pts))}</b></p><div class="craft">`;
  for (const b of BRANCHES) {
    h += `<div class="branch"><b>${esc(T('br_' + b))}</b>`;
    for (let lv = 1; lv <= MAX_LV; lv++) h += `<span class="${c[b] >= lv ? 'have' : ''}">${c[b] >= lv ? '✓ ' : ''}${esc(T('cr_' + b + lv))}</span>`;
    if (c[b] < MAX_LV) h += btn('learn', T('learnBtn'), story && pts > 0, b);
    h += '</div>';
  }
  h += '</div>';
  if (!story) h += `<p class="away">${esc(T('craftStory'))}</p>`;
  return h;
}
/** The band tab: found it, hire men, its quarters in all lands and their protection money. */
function bandHtml(esc, btn) {
  const b = meta.band, r = rankOf(meta.craft.fame), story = !run && !classicGame && !net;
  if (!b.on) {
    let h = `<p>${esc(T('bandLead'))}</p>`;
    h += r < BAND.rank ? `<p class="away">${esc(T('bandRank', T('rank_' + RANKS[BAND.rank])))}</p>` : `<p>${btn('found', T('bandFound', BAND.found), story && game.taler >= BAND.found)}</p>`;
    return h;
  }
  let h = `<p class="row"><span>${esc(T('bandMen', b.men))} / ${BAND.maxMen}</span>${b.men < BAND.maxMen ? btn('recruit', T('bandHire', BAND.man), story && game.taler >= BAND.man) : ''}</p>`;
  h += `<p>${esc(T('bandToll', ownQuarters(b) * BAND.toll, BAND.tollEvery))}</p><div class="legend">`;
  LANDS.forEach((L, i) => {
    const names = b.turf[i].map((d) => quarterNames(i)[d]);
    h += `<div><b>${esc(T('land_' + L.id))}</b><span>${esc(names.length ? names.join(', ') : T('bandNone'))}</span></div>`;
  });
  h += `</div><p class="away">${esc(T('bandHow'))}</p>`;
  return h;
}

// ---------- the Fuhrhof: the lands, their goals and coups, travel (Drei Lande, 13.11.2026) ----------
let landsOpen = false, landsMsg = '', landsOpenT = 0, gradeAsk = false;
function openLands() {
  landsOpen = true; landsMsg = ''; landsOpenT = performance.now(); gradeAsk = false;
  if (!net) paused = true;
  $('lands').classList.remove('hidden');
  renderLands();
}
function closeLands() {
  landsOpen = false;
  $('lands').classList.add('hidden');
  paused = mapOpen || studOpen || !!menu?.isOpen?.();
  last = performance.now();
}
function renderLands() {
  const pr = meta.prog, here = landNo();
  $('landsT').textContent = T('fuhrhof');
  $('landsX').textContent = T('close');
  // the Great Coup is done: first the choice of the end (Drei Enden)
  if (!net && endOpen(pr)) {
    let h = `<p>${T('endLead')}</p>`;
    for (const k of ENDS) {
      const pick = k === 'sold' ? LANDS[here].gangs.map((q, i) => `<button type="button" class="wood" data-act="end" data-arg="sold:${i}">${T('gang_' + q.id)}</button>`).join('')
        : `<button type="button" class="wood" data-act="end" data-arg="${k}">${T('endPick')}</button>`;
      h += `<div class="land end"><div><b>${T('end_' + k)}</b><span>${T('endTxt_' + k, SOLD_PAY, TOLL.pay)}</span></div><div class="picks">${pick}</div></div>`;
    }
    if (landsMsg) h += `<p class="msg">${landsMsg}</p>`;
    $('landsBody').innerHTML = h;
    return;
  }
  let html = `<p>${T('landsLead')}</p>`;
  if (pr.end || pr.grade) html += `<p class="row"><b>${pr.end && pr.endAt >= 0 ? T('endNow', T('end_' + pr.end)) : ''}</b><span>${pr.grade ? T('gradeNow', pr.grade) : ''}</span></p>`;
  LANDS.forEach((L, i) => {
    const name = T('land_' + L.id), coup = T('coup_' + L.id), open = i <= pr.open;
    const state = i === here ? T('landHere') : open ? T('landOpen') : T('landLocked');
    const goal = T('landGoal', Math.min(pr.earned[i], L.goal), L.goal);
    const cs = pr.coup[i] ? T('coupDoneL', coup) : coupReady(pr, i) ? T('coupReadyL', coup) : T('coupLater', coup, L.goal);
    let btn = '';
    if (i === here && coupReady(pr, i)) btn = `<button type="button" class="wood" data-act="coup"${game.mission ? ' disabled' : ''}>${T('coupBtn')}</button>`;
    else if (i !== here && open) btn = `<button type="button" class="wood" data-act="go" data-arg="${i}"${net ? ' disabled' : ''}>${T('travelBtn')}</button>`;
    html += `<div class="land${i === here ? ' on' : ''}${open ? '' : ' shut'}"><div><b>${name}</b><span>${state}</span><span>${open ? goal + ' · ' + cs : ''}</span></div>${btn}</div>`;
  });
  if (net && LANDS.length > 1) html += `<p class="away">${T('travelNet')}</p>`;
  // after an end: a sharper wanted poster (new game plus)
  if (pr.end && pr.endAt >= 0 && pr.grade < MAX_GRADE && !net) {
    html += `<div class="land grade"><div><b>${T('gradeT', pr.grade + 1)}</b><span>${T('gradeTxt')}</span></div><button type="button" class="wood" data-act="grade">${T(gradeAsk ? 'gradeSure' : 'gradeBtn')}</button></div>`;
  }
  if (landsMsg) html += `<p class="msg">${landsMsg}</p>`;
  $('landsBody').innerHTML = html;
}
function landsClick(e) {
  if (performance.now() - landsOpenT < 250) return;
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  if (el.dataset.act === 'coup') {
    if (game.mission) { landsMsg = T('coupBusy'); renderLands(); return; }
    if (!startCoup(game)) { landsMsg = T('coupNoRoad'); renderLands(); return; }
    closeLands();
  } else if (el.dataset.act === 'go' && !net) travelTo(+el.dataset.arg);
  else if (el.dataset.act === 'end' && !net) {
    const [end, gang] = el.dataset.arg.split(':');
    if (!chooseEnd(meta.prog, end, +gang || 0)) return;
    if (end === 'sold') game.taler += SOLD_PAY;
    // the world turns at once: patrols, gangs and quarters as the end says
    applyRules(game, meta.prog); applyBand(game, meta.band); buildForks(); shown = {}; turfShown = null;
    meta.t = 0;
    deed(game, 'end', { end });
    A.jingle('victory');
    closeLands();
    banner(T('endDone_' + end), 6);
  } else if (el.dataset.act === 'grade' && !net) {
    if (!gradeAsk) { gradeAsk = true; renderLands(); return; }
    if (!raiseGrade(meta.prog)) return;
    meta.t = 0;
    travelTo(0).then(() => banner(T('gradeStart', meta.prog.grade), 5));
  }
}
/** The cart to another land: a new town there, the stud stays where it is. */
async function travelTo(i) {
  if (i > meta.prog.open || net) return;
  closeLands();
  banner(T('travelling'), 2);
  paused = true;
  await loadLand(i);
  meta.prog.at = i; meta.t = 0;
  game = createGame(Date.now() % 100000, i);
  attachMeta(game);
  prev = { x: game.player.x, y: game.player.y }; buildForks(); shown = {}; lastD = null;
  paused = mapOpen || studOpen || !!menu?.isOpen?.();
  last = performance.now(); acc = 0;
  banner(T('arrive', T('in_' + land().id)), 3.5);
}

// ---------- classic mode (Klassik, 15 minutes for the Chronik's high score list) ----------
let run = null, runNo = 0, record = null, classicGame = false, runMode = true;
const NAME_KEY = 'ph.gaul.name';
/** Starts free play (the endless land, the own stud), a classic run on the fixed land, or the
 *  daily raid (classic = 'daily'). */
function startPlay(classic) {
  $('title').classList.add('hidden'); $('result').classList.add('hidden');
  const daily = classic === 'daily' ? dailyOf() : null;
  if (classic || classicGame) {
    // a run that started yesterday's raid before midnight is a new raid now: the town follows the day
    game = createGame(daily ? daily.seed : classic ? CLASSIC.seed : Date.now() % 100000, classic ? 0 : meta.prog.at);
    attachMeta(game, classic ? 'run' : 'story');
    // the classic run is the same for everybody: no horses from the own stud
    if (classic) { game.stud = newStud(); game.horses = game.horses.filter((h) => h.studId === undefined); }
    if (daily) placeDaily(game, daily);
    prev = { x: game.player.x, y: game.player.y }; buildForks(); shown = {}; lastD = null;
    classicGame = !!classic;
  }
  if (classic) runMode = classic;
  run = classic ? (daily ? Object.assign(newRun(DAILY.time, DAILY.finish), { daily, task: 0 }) : newRun()) : null;
  runNo++;
  if (classic) startMatch();
  $('runBox').classList.toggle('hidden', !classic);
  playing = true; paused = false; last = performance.now(); acc = 0;
  A.unlock(); A.mood('calm');
  startPresence();
}
/** The daily raid starts in the day's quarter, in the saddle of the day's mount. */
function placeDaily(g, d) {
  const v = VILLAGES[d.district], w = g.world;
  let at = null;
  for (let r = 0; r < 40 && !at; r += 2) for (let a = 0; a < 16 && !at; a++) {
    const x = v.x + Math.sin(a * 0.39) * r, y = v.y - Math.cos(a * 0.39) * r;
    if (x > 4 && y > 4 && x < w.W - 4 && y < w.H - 4 && w.road[Math.floor(y) * w.W + Math.floor(x)] && !blocked(w, x, y, 0.5)) at = { x, y };
  }
  if (!at) return;
  const h = addHorse(g, at.x, at.y, false, '', d.mount);
  const p = g.player;
  h.stolen = true; h.rider = true;
  p.horse = h; p.x = h.x; p.y = h.y; p.heading = h.heading;
  g.myHorse = h;
}
/** The day's task under the clock: what and how far. */
const dailyTask = (r) => (r.daily ? `${r.taskDone ? '✓' : `${Math.min(r.task, r.daily.need)}/${r.daily.need}`}` : '');
function dailyText(d) {
  return T('dailyLead', quarterNames(0)[d.district], T('k_' + d.mount), d.task === 'coat' ? T('taskCoat', d.need, T('coat_' + d.coat)) : d.task === 'cart' ? T('taskCart', d.need, T('k_' + d.cart)) : T('taskWatch', d.need), DAILY.bonus);
}
function endRun() {
  const r = run, no = runNo;
  playing = false; run = null; record = null;
  stopPresence();
  const score = runScore(r);
  $('rTitle').textContent = r.daily ? T(r.over === 'win' ? 'rDailyWin' : 'rLoss') : T(r.over === 'win' ? 'rWin' : 'rLoss');
  $('rScore').textContent = T('rScore', score);
  $('rLines').textContent = T('rLines', r.earned, r.sold, r.over === 'win' ? r.finish : 0) + (r.daily ? ' ' + T(r.taskDone ? 'rTaskDone' : 'rTaskMissed', DAILY.bonus) : '');
  $('rRank').classList.add('hidden'); $('rName').classList.add('hidden');
  $('rTop').innerHTML = '';
  $('result').classList.remove('hidden');
  A.jingle(r.over === 'win' ? 'victory' : 'defeat');
  const say = (text) => { if (no === runNo) { $('rRank').textContent = text; $('rRank').classList.remove('hidden'); } };
  reportMatch({ dur: r.t, result: r.over, earned: r.earned, sold: r.sold, daily: r.daily?.day }, {
    onRecord: (d) => {
      if (no !== runNo) return;
      record = d;
      say(T('rRank', d.rank));
      $('rNick').value = (() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } })();
      $('rName').classList.remove('hidden');
      $('rNick').focus();
    },
    onFail: () => say(T('rSync')),
  });
  showTop(no, r.daily?.day);
}
async function showTop(no, day = null) {
  $('rTopT').textContent = T(day ? 'rTopDaily' : 'rTop');
  const top = await topList({ day });
  if (no !== runNo) return;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  $('rTop').innerHTML = top ? top.map((q) => `<li><b>${esc(q.nick)}</b><span>${esc(Number(q.score).toLocaleString(lang()))}</span></li>`).join('') : `<li class="off"><b>${esc(T('rOffline'))}</b></li>`;
}
async function nameRun() {
  const d = record, no = runNo, nick = $('rNick').value.trim();
  if (!d || !nick) return;
  try { localStorage.setItem(NAME_KEY, nick); } catch { /* only this visit */ }
  const r = await submitScore(d.token, nick);
  if (no !== runNo) return;
  if (Number.isInteger(r.rank)) { record = null; $('rName').classList.add('hidden'); $('rRank').textContent = T('rNamed', r.rank, nick); showTop(no, runMode === 'daily' ? dailyOf().day : null); }
  else $('rRank').textContent = T(r.error === 'nick' ? 'rBadName' : r.error === 'expired' ? 'rExpired' : 'rNet');
}
/** Leaving a classic run through the menu: it counts in the chronicle, never on the list. */
function quitRun() {
  reportMatch({ dur: run.t, result: 'quit', earned: run.earned, sold: run.sold, daily: run.daily?.day });
  run = null;
  $('runBox').classList.add('hidden');
  banner(T('quitClassic'), 2.5);
}


// ---------- party modes (party.js): Klau-Duell and Goldene Gans ----------
// The host picks the mode when he opens the town. The round clock, the own place and score sit in
// the top bar (where a classic run shows its clock); between two rounds a board shows the result.
let mpMode = 'free';
const partyRank = (P) => (P.rank || ranking(P).map(([i, v]) => [i, v, game.seats?.[i]?.name || '']));
const partyScore = (P, v) => (P.mode === 'duel' ? T('partyTaler', v) : T('partySecs', v));
function partyHud() {
  const P = game.party;
  if (!P || !net) {
    if (shown.party) { $('runBox').classList.add('hidden'); $('partyBoard').classList.add('hidden'); shown.party = null; }
    return;
  }
  const me = mySeat(), rank = partyRank(P), left = partyLeft(game);
  const place = rank.findIndex((r) => r[0] === me) + 1, mine = rank.find((r) => r[0] === me)?.[1] ?? 0;
  const line = P.over ? T('partyNext', mmss(left)) : T('partyLine', mmss(left), place || rank.length + 1, rank.length, partyScore(P, mine));
  if (shown.party !== line) {
    shown.party = line;
    $('runBox').classList.remove('hidden');
    $('runT').textContent = line;
    $('runBox').classList.toggle('late', !P.over && left <= 30);
  }
  const board = P.over ? JSON.stringify([P.best, rank, P.round]) : '';
  if (board !== shown.pBoard) {
    shown.pBoard = board;
    $('partyBoard').classList.toggle('hidden', !P.over);
    if (P.over) {
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const nm = (r) => r[2] || seatName('', r[0]);
      const best = rank.find((r) => r[0] === P.best);
      $('pbT').textContent = best ? (best[0] === me ? T('partyWonMe') : T('partyWon', nm(best))) : T('partyNone');
      $('pbList').innerHTML = rank.map((r) => `<li${r[0] === me ? ' class="me"' : ''}><b>${esc(nm(r))}</b><span>${esc(partyScore(P, r[1]))}</span></li>`).join('');
    }
  }
  if (P.over) $('pbNext').textContent = T('partyNext', mmss(left));
}
function partyBanner(e) {
  const me = mySeat(), who = e.name || seatName('', e.who ?? 0);
  if (e.state === 'start') { banner(T('partyStart_' + e.mode, e.round), 4); A.jingle('levelup'); }
  else if (e.state === 'over') {
    banner(e.best === me ? T('partyWonMe') : e.best !== null && e.best !== undefined ? T('partyWon', e.name || seatName('', e.best)) : T('partyNone'), 4);
    if (e.best === me) A.jingle('victory');
  }
  else if (e.state === 'grab') { banner(e.who === me ? T('gooseMine') : T('gooseGrab', who), 2.6); if (e.who === me) A.sfx('gold'); }
  else if (e.state === 'drop') banner(e.who === me ? T('gooseLost') : e.by === me ? T('gooseHit', who) : T('gooseDrop', who), 2.2);
}
function pickMode(m) {
  if (MODES.includes(m)) mpMode = m;
}

// ---------- Mehrspieler bis 8 (net.js, seats.js, snap.js) ----------
// The host's tab runs the town from a ticker (it keeps going in a hidden tab) and sends each guest
// what is around his thief twelve times a second; guests send their stick and their keys.
let net = null;
const SNAP_HZ = 12;
const NAME_MP = 'ph.gaul.name';
// rings of the other thieves, by seat (your own stays gold)
const SEAT_RING = ['#ffffff', '#5ab0ff', '#ff7ad1', '#7ef0c8', '#ffa04a', '#c59bff', '#e8f06a', '#ff6a6a'];
const myName = () => { try { return cleanName(localStorage.getItem(NAME_MP)); } catch { return ''; } };
const seatName = (name, seat) => name || `${T('netYou')} ${seat + 1}`;
/** The other thieves in town: { seat, name, x, y, heading, phase, speed, air, level, attackT, horse }. */
function otherThieves() {
  if (!net) return [];
  if (net.role === 'guest') return net.mirror.others;
  return activeSeats(game).filter((i) => i !== 0).map((i) => { const q = playerOf(game, i); return { seat: i, name: game.seats[i].name, x: q.x, y: q.y, heading: q.heading, phase: q.phase, speed: q.speed, air: q.air, level: q.level, attackT: q.attackT, horse: q.horse }; });
}
const mySeat = () => (net?.role === 'guest' ? net.seat : 0);

/** A message of the room step (opening, connecting, errors) shows as the lobby's toast. */
const mpSay = (key) => lobby?.toast(T(key));
const busy = (on) => lobby?.setBusy(on);

async function hostGame() {
  if (net) return; // already in a round: a second room would leave a ghost seat behind
  busy(true);
  mpSay('netOpening');
  // the host's land goes to the guests with the seed (land * 1e6 + seed)
  const seed = Date.now() % 100000, at = meta.prog.at;
  const g = createGame(seed, at);
  attachMeta(g, 'net');
  startSeats(g, seatName(myName(), 0));
  const mode = mpMode;
  startParty(g, mode);
  const h = new Host({
    onJoin: (seat, name) => { if (!net || net.host !== h) return false; addSeat(game, seat, seatName(name, seat)); net.inputs[seat] = {}; net.pend[seat] = []; net.slow = true; return true; },
    onLeave: (seat) => { if (!net || net.host !== h) return; removeSeat(game, seat); net.inputs[seat] = null; net.pend[seat] = null; },
    onMsg: (seat, m) => {
      if (!net || net.host !== h || !game.seats?.[seat]) return;
      if (m.t === 'in') { net.inputs[seat] = m; return; }
      useSeat(game, seat);
      if (m.c === 'act') { const o = actCore(game); if (o) game.events.push({ type: 'act', ...o }); } else runCmd(game, m.c, m.c === 'fire' ? m.a : m.k);
      useSeat(game, 0);
    },
  });
  let room = randomRoom();
  try {
    try { await h.open(room, seed + at * 1e6); } catch (e) { if (e.message !== 'netTaken') throw e; room = randomRoom(); await h.open(room, seed + at * 1e6); }
  } catch (e) { busy(false); mpSay(e.message.startsWith('net') ? e.message : 'netFail'); h.close(); return; }
  busy(false);
  game = g;
  net = { role: 'host', host: h, room, ids: newIds(), inputs: [{}], pend: [], snapT: 0, snapN: 0, slow: true, last: performance.now() };
  net.stopAnnounce = announceRoom(() => (net?.role === 'host' ? { room, n: h.count, max: SEATS, lock: false, run: true, ...(mode !== 'free' ? { mode } : {}) } : null));
  net.ticker = startTicker(hostTick, 1000 / 30);
  enterNetGame();
}
let joining = false;
async function joinGame(code) {
  const room = normalizeRoom(code);
  if (!room) { mpSay('netCode'); return; }
  if (net || joining) return;
  joining = true; busy(true);
  mpSay('netConnecting');
  const mirror = newMirror(), events = [];
  let w = null;
  const gst = new Guest({
    onSnap: (sn) => {
      if (net?.guest !== gst || !sn || !sn.l || !sn.me) return;
      events.push(...applySnap(game, sn, mirror));
      if (events.length > 300) events.splice(0, events.length - 300); // a hidden tab draws nothing
    },
    onClose: (key) => { if (net?.guest === gst) leaveNet(key); },
  });
  try { w = await gst.open(room, myName()); } catch (e) { joining = false; busy(false); mpSay(e.message.startsWith('net') ? e.message : 'netFail'); return; }
  joining = false; busy(false);
  const at = Math.max(0, Math.min(LANDS.length - 1, Math.floor(w.seed / 1e6)));
  await loadLand(at);
  const g = createGame(w.seed % 1e6, at);
  g.stud = newStud();
  for (const k of ['horses', 'peasants', 'guards', 'geese', 'travellers', 'members', 'shots', 'splats']) g[k] = [];
  game = g;
  net = { role: 'guest', guest: gst, room, seat: w.seat, mirror, events };
  enterNetGame();
}
function enterNetGame() {
  $('title').classList.add('hidden'); $('result').classList.add('hidden');
  run = null; classicGame = false; runNo++;
  $('runBox').classList.add('hidden');
  $('roomBox').classList.remove('hidden');
  prev = { x: game.player.x, y: game.player.y }; buildForks(); shown = {}; lastD = null;
  roomLabel(1);
  playing = true; paused = false; last = performance.now(); acc = 0;
  A.unlock(); A.mood('calm');
  startPresence();
  banner(T(net.role === 'host' ? 'netHosting' : 'netIn', roomText()), 4);
  history.replaceState(null, '', location.pathname + '?room=' + net.room);
}
const roomText = () => (net ? net.room.replace(/(\d{4})(\d{4})/, '$1 $2') : '');
/** Code and head count in the top bar; the clock moves down when the bar wraps on a phone. */
function roomLabel(n) {
  const t = `${roomText()} · ${n}/${SEATS}`;
  if ($('roomN').textContent !== t) { $('roomN').textContent = t; shown.clock = null; }
}
/** Leaves the town (or closes it, as host) and goes back to the title. */
function leaveNet(key) {
  const n = net;
  if (!n) return;
  net = null;
  if (n.role === 'host') { n.ticker?.stop(); n.stopAnnounce?.(); n.host.close(); } else n.guest.close();
  $('roomBox').classList.add('hidden'); $('roomN').textContent = '';
  history.replaceState(null, '', location.pathname);
  stopPresence();
  playing = false;
  game = createGame(Date.now() % 100000, meta.prog.at);
  attachMeta(game);
  prev = { x: game.player.x, y: game.player.y }; buildForks(); shown = {};
  showLobby();
  if (key) banner(T(key), 4);
}
/** Host: the town's ticks, from the ticker. */
function hostTick() {
  if (!net || net.role !== 'host') return;
  const now = performance.now(), dt = Math.min(0.25, (now - net.last) / 1000);
  net.last = now;
  if (!playing) return;
  acc += dt;
  while (acc >= TICK) {
    prev = { x: game.player.x, y: game.player.y };
    net.inputs[0] = paused ? {} : readInput();
    // a guest's command between two ticks is sent on once (out), the host's own keys as before
    const early = game.events.filter((e) => !e.hudSeen && !e.out);
    step(game, net.inputs);
    if (early.length) game.events.unshift(...early);
    for (const e of game.events) {
      if (e.out) continue;
      e.out = true;
      for (const i of activeSeats(game)) if (i && net.pend[i] && eventFor(e, i)) net.pend[i].push(e);
    }
    mine(() => hud(TICK));
    acc -= TICK;
  }
  net.snapT += dt;
  if (net.snapT < 1 / SNAP_HZ) return;
  net.snapT = Math.min(net.snapT - 1 / SNAP_HZ, 1 / SNAP_HZ);
  const slow = net.slow || ++net.snapN % 6 === 0;
  net.slow = false;
  for (const i of activeSeats(game)) {
    if (!i || !net.pend[i]) continue;
    const ev = net.pend[i];
    if (net.host.send(i, JSON.stringify({ t: 's', s: makeSnap(game, i, net.ids, ev, slow) }))) net.pend[i] = [];
    else if (ev.length > 200) ev.splice(0, ev.length - 200);
  }
  roomLabel(activeSeats(game).length);
}
/** Runs fn with only this screen's events in game.events (the host's town has everybody's). */
function mine(fn) {
  if (!net) return fn();
  const all = game.events, me = mySeat();
  game.events = all.filter((e) => eventFor(e, me));
  try { fn(); } finally { game.events = all; }
}
/** Guest, every frame: follow the snapshots, send the stick, show what happened. */
function guestFrame(dt) {
  glide(game, net.mirror, dt);
  prev = { x: game.player.x, y: game.player.y };
  if (!paused) net.guest.input(readInput());
  game.events = net.events.splice(0);
  for (const e of game.events) if (e.type === 'act') actBanner(e);
  hud(dt);
  roomLabel(net.mirror.others.length + 1);
}
function copyRoomLink() {
  if (!net) return;
  const url = location.origin + location.pathname + '?room=' + net.room;
  navigator.clipboard?.writeText(url).then(() => banner(T('netCopied'), 2), () => banner(url, 4));
}

// ---------- menu ----------
let menu = null, sys = null, paused = false, playing = false;
function mountUi() {
  const vol = (key) => ({ get: () => A.snd[key], set: (v) => A.setSnd({ [key]: v }) });
  menu = mountMenu(document.body, {
    lang: () => lang(), setLang: (l) => { setLang(l); texts(); menu.refresh?.(); },
    group: () => false,
    title: () => 'Gaul-Klau',
    subtitle: () => T('subtitle'),
    stats: () => [[T('statTaler'), game.taler], [T('statSold'), game.sold], [T('statCaught'), game.caught]],
    allGames: true,
    audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => A.snd.muted, toggleMute: () => { A.setSnd({ muted: !A.snd.muted }); sys.refresh(); } },
    keys: () => [['WASD / ←↑→↓', T('kMove')], [T('kMouseL'), T('kMove')], ['E', T('kAct')], [T('kSpace'), T('kJump')], [T('kShiftKey'), T('kRun')], ['F / Strg / ' + T('kMouseR'), T('kFire')], ['Q / Tab / ' + T('kWheel'), T('kCycle')], ['H', T('kWhistle')], ['M', T('kMap')], ['B', T('kBook')], ['Esc', T('kMenu')]],
    touch: () => [[T('tStick'), T('kMove')], [T('btnSteal'), T('kAct')], [T('btnJump') + ' / ' + T('btnRun'), T('kJump') + ' / ' + T('kRun')], [T('btnFire'), T('kFire')], [T('tWeapon'), T('kCycle')], [T('btnMap'), T('kMap')], [T('btnMap') + ' → ' + T('btnBook'), T('kBook')]],
    leave: () => (net ? { label: T(net.role === 'host' ? 'netClose' : 'netLeave'), hint: T('netLeaveHint') } : { label: T('restart'), hint: T('restartHint') }),
    onLeave: () => { if (net) { leaveNet(); return; } if (run) quitRun(); classicGame = false; game = createGame(Date.now() % 100000, meta.prog.at); attachMeta(game); prev = { x: game.player.x, y: game.player.y }; buildForks(); shown = {}; },
    onOpen: () => { if (mapOpen) toggleMap(false); if (studOpen) closeStud(); if (landsOpen) closeLands(); paused = true; },
    onClose: () => { paused = false; last = performance.now(); },
  });
  sys = mountSysButtons(document.body, {
    lang: () => lang(),
    music: { on: () => A.snd.musicOn, toggle: () => { A.unlock(); A.setSnd({ musicOn: !A.snd.musicOn }); } },
    sound: { on: () => !A.snd.muted, toggle: () => { A.unlock(); A.setSnd({ muted: !A.snd.muted }); } },
    menu: { onClick: () => menu.open() },
    touchMusic: true,
  });
}
function texts() {
  document.documentElement.lang = lang();
  $('tMapL').textContent = T('btnMap');
  $('mapBook').textContent = T('btnBook');
  $('mapClose').textContent = T('mapClose');
  for (const [id, key] of [['rSave', 'rSave'], ['rAgain', 'rAgain'], ['rFree', 'rFree'], ['rTopT', 'rTop']]) $(id).textContent = T(key);
  $('rNick').placeholder = T('rNick');
  lobby?.update();
}

// ---------- loop ----------
let game = createGame(7, meta.prog.at);
attachMeta(game);
let prev = { x: game.player.x, y: game.player.y };
let last = 0, acc = 0;
function frameLoop(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  // a host's town runs from its ticker (hostTick), a guest follows the host's snapshots
  if (net?.role === 'guest') { if (playing) guestFrame(dt); } else if (playing && !paused && !net) {
    acc += dt;
    while (acc >= TICK) {
      prev = { x: game.player.x, y: game.player.y };
      A.onEvents(game.events);
      // what a key did between two ticks (steal, stable, shove) would be cleared by the step unseen
      const early = game.events.filter((e) => !e.hudSeen);
      step(game, readInput());
      if (early.length) game.events.unshift(...early);
      hud(TICK);
      acc -= TICK;
      if (run) dailyStep(run, game);
      if (run && runStep(run, game, TICK)) { endRun(); acc = 0; break; }
    }
  }
  kWant = zoomFor();
  if (kWant !== k) { k = kWant; chunks.clear(); }
  const pl = game.player;
  // no more than ~12 million pixels in the zoomed-out picture
  const zt = Math.max(zoomTarget(pl.horse ? pl.horse.speed : pl.speed), zoomMin());
  const side = CHUNK * 32 * k, zm = zoomMin();
  chunkKeep = Math.max(64, Math.ceil((cw / zm / side + 2) * (ch / zm / side + 2) * 1.25));
  zoom += (Math.min(1, zt) - zoom) * Math.min(1, dt * 1.6);
  if (zoom > 0.995) { zoom = Math.min(1, zt) > 0.995 ? 1 : zoom; }
  if (zoom < 1) {
    const vw = Math.ceil(cw / zoom), vh = Math.ceil(ch / zoom);
    // the canvas is made once for the farthest zoom; resizing it every frame made the ride stutter
    const mw = Math.ceil(cw / zoomMin()) + 2, mh = Math.ceil(ch / zoomMin()) + 2;
    if (view.width < mw || view.height < mh || view.width > mw * 1.5) { view.width = mw; view.height = mh; }
    const sw = cw, sh = ch;
    ctx = view.getContext('2d', { alpha: false }); cw = vw; ch = vh;
    draw(playing ? acc / TICK : 1);
    ctx = screen; cw = sw; ch = sh;
    screen.imageSmoothingEnabled = true; screen.imageSmoothingQuality = 'medium';
    screen.drawImage(view, 0, 0, vw, vh, 0, 0, cw, ch);
  } else draw(playing ? acc / TICK : 1);
  requestAnimationFrame(frameLoop);
}

// ---------- start: the shared Puddlehold lobby ----------
let lobby = null;
let codeDraft = '';
const escHtml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Solo modes of the lobby: free play, a classic run, the daily raid. */
function startSolo(mode) { startPlay(mode === 'classic' ? true : mode === 'daily' ? 'daily' : false); }
function showLobby() { $('title').classList.remove('hidden'); lobby?.home(); }
function mountTitleLobby() {
  const el = $('lobbyEl');
  lobby = mountLobby(el, {
    game: 'gaul',
    lang: () => lang(),
    setLang: (l) => { setLang(l); texts(); menu.refresh?.(); },
    music: { on: () => A.snd.musicOn, toggle: () => { A.unlock(); A.setSnd({ musicOn: !A.snd.musicOn }); } },
    name: { get: () => myName(), set: (v) => { try { localStorage.setItem(NAME_MP, cleanName(v)); } catch { /* only this visit */ } } },
    nameMax: 12,
    // a town has a code, no name, no password, always 8 seats
    roomForm: false,
    onSolo: (mode) => startSolo(mode),
    onCreate: ({ mode }) => { pickMode(mode); hostGame(); },
    onJoin: ({ room }) => joinGame(room),
    // the daily raid's job of today, the keys under free play, what a party mode is about
    extra: (mode) => {
      const line = mode === 'daily' ? dailyText(dailyOf()) : mode === 'solo' ? T(matchMedia('(pointer: coarse)').matches ? 'leadTouch' : 'leadKeys') : MODES.includes(mode) ? T('modeLead_' + mode) : '';
      return line ? `<p class="phl-note">${escHtml(line)}</p>` : '';
    },
    // the 8-digit code from a friend joins beside the room list
    mpExtra: () => `<form class="gjoin" data-form="code"><label for="gjoinCode">${escHtml(T('netCodeHint'))}</label><span><input id="gjoinCode" inputmode="numeric" maxlength="9" autocomplete="off" spellcheck="false" value="${escHtml(codeDraft)}"><button class="phl-btn" type="submit">${escHtml(T('netJoin'))}</button></span></form>`,
  });
  el.addEventListener('input', (e) => { if (e.target.id === 'gjoinCode') codeDraft = e.target.value; });
  el.addEventListener('submit', (e) => { if (e.target.dataset?.form !== 'code') return; e.preventDefault(); e.stopPropagation(); joinGame(codeDraft); });
  // the game's keys must not see typing in the lobby
  for (const ev of ['keydown', 'keyup']) el.addEventListener(ev, (e) => e.stopPropagation());
}

async function boot() {
  resize();
  addEventListener('resize', resize);
  await loadAll();
  await loadLand(meta.prog.at);
  loadWeather();
  mountUi();
  texts();
  buildForks();
  drawPortrait();
  $('loading').classList.add('hidden');
  loadLate();
  $('hud').classList.remove('hidden');
  mountTitleLobby();
  showLobby();
  // any touch or key wakes the sound (browsers start audio only after a gesture)
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => A.unlock(), { capture: true, passive: true });
  wxHooks.bolt = () => A.sfx('thunder', sky.storm);
  A.music(true);
  $('studX').addEventListener('click', closeStud);
  $('landsX').addEventListener('click', closeLands);
  $('lands').addEventListener('click', landsClick);
  mapPointer();
  $('stud').addEventListener('click', studClick);
  $('rAgain').addEventListener('click', () => startPlay(runMode));
  $('rFree').addEventListener('click', () => startPlay(false));
  $('rSave').addEventListener('click', nameRun);
  $('rNick').addEventListener('keydown', (e) => { if (e.key === 'Enter') nameRun(); });
  $('roomBox').addEventListener('click', copyRoomLink);
  initPresence();
  const q = new URLSearchParams(location.search);
  // hand-over from puddlehold.com or another game's lobby (?play=MODE, ?new=MODE, ?room=CODE&join=1)
  const ho = readHandover('gaul');
  if (ho?.kind === 'solo') startSolo(ho.mode);
  else if (ho?.kind === 'create') { pickMode(ho.mode); hostGame(); }
  else if (ho?.kind === 'join') joinGame(ho.room);
  // a shared link (?room=CODE): straight into that room
  else if (normalizeRoom(q.get('room'))) joinGame(q.get('room'));
  window.__gaul = { get game() { return game; }, get k() { return k; }, get run() { return run; }, get net() { return net; } };
  requestAnimationFrame(frameLoop);
}
boot().catch((e) => { console.error(e); $('loading').innerHTML = '<p class="out">Fehler beim Laden / Loading failed</p>'; });
