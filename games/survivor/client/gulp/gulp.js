// Pfützenschlucker: you are a puddle that roams the Puddlehold countryside and swallows
// everything smaller than itself, hens first, houses and the castle at the end. Whoever
// swallows the castle first wins the round. Online without a lobby (07.11.2026): enter a
// name and you are in the running round with everybody else on the meadow; bots fill up to six
// puddles. One browser hosts and runs the world (see net.js); after a round everyone sees the
// leaderboard and the next round starts by itself. Looks and HUD follow HerpDerp v6 and the
// shared Puddlehold menu like the other games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Music } from '../js/music.js';
import { pickDpr } from '../js/dpr.js';
import { walkStride } from '../js/stride.js';
import { exact, level } from '../js/prescale.js';
import { testHooks, DEVICE_ONLY } from '../js/phone.js';
import { joinWorld, startTicker, cleanName } from './net.js';
import { createSprites, saveData } from '../village/sheets.js';
import { SHEETS, SPRITES } from './img/sheets.js';
import {
  R0, EDIBLE, MAX_ROUND, AWAY_SEC, grownArea, canEatThing, thingInside, canEatPuddle, comebackR, PUDDLE_GAIN,
  speedOf as speedFor, clampMove, nextId, uniqueIds, shownName, newKey, tagOf, TAG_RE, carryR, hurry, tickDue, roundEnd, botPrey, botFull,
} from './rules.js';

const TEXT = {
  de: {
    title: 'Pfützenschlucker', loading: 'Lädt …', rank: 'Platz', start: 'Mit anderen', solo: 'Allein spielen',
    onlineNote: '„Mit anderen“ verbindet dich über einen Vermittlungsdienst (PeerJS) mit anderen Spielern. Sie sehen dabei deine IP-Adresse.', privacy: 'Datenschutz',
    intro: 'Du bist eine Pfütze.\nSchluck alles, was kleiner ist als du: erst Hühner und Kisten, dann Schafe, Bäume, Häuser und am Ende die Burg.\nGroße Pfützen schlucken kleine, also Vorsicht!\nWer zuerst die Burg schluckt, gewinnt. Online kommen andere Spieler einfach dazu.',
    introTouch: 'Daumen aufs Feld und ziehen, um zu steuern.', introMouse: 'Die Pfütze folgt der Maus. Oder WASD und Pfeiltasten.',
    nameLbl: 'Dein Name', namePh: 'Pfütze',
    best: 'Deine Bestzeit bis zur Burg: {s}', noBest: 'Noch keine Burg geschluckt.', newBest: 'Neue Bestzeit! {s}',
    won: 'Du hast die Burg geschluckt!', lost: '{n} hat die Burg geschluckt!', timeUp: 'Zeit um! {n} ist am größten.', timeUpMe: 'Zeit um! Du bist am größten.',
    board: 'Bestenliste', next: 'Neue Runde in {s} s',
    connecting: 'Suche die Pfützenwiese …', offline: 'Keine Verbindung: Du spielst mit Bots.', reconnect: 'Verbindung weg, suche neu …', stall: 'Verbindung hakt …',
    joined: '{n} ist dazugekommen.', left: '{n} ist weg.',
    eaten: '{n} hat dich geschluckt!', youAte: 'Du hast {n} geschluckt!', back: 'Weiter geht\'s!',
    gulped: '{n} geschluckt!', you: 'Du', bot: 'Bot',
    names: ['Matschi', 'Tümpel', 'Lache', 'Brühe', 'Pfuhl'],
    big: { house: 'Haus', shop: 'Laden', cave: 'Höhle', barracks: 'Kaserne', keep: 'die Burg', stall: 'Marktstand', field: 'Acker', stones: 'Steinkreis', well: 'Brunnen', tree: 'Baum' },
    menuSub: '{s} · Platz {r} von {m}', leave: 'Aufgeben', leaveHint: 'Die Runde endet, deine Größe zählt.', leaveHintGroup: 'Deine Pfütze verlässt die Runde, die anderen spielen weiter.',
    gaveTitle: 'Aufgegeben', gaveLine: 'Platz {r} von {m} · {s} m', leftNext: 'Zurück zum Start in {s} s',
    stats: { time: 'Zeit', size: 'Größe', rank: 'Platz', eaten: 'Happen', players: 'Spieler' },
    keys: [['Maus', 'Pfütze steuern'], ['WASD ↑↓←→', 'Pfütze steuern'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Daumen ziehen', 'Pfütze steuern'], ['☰', 'Menü']],
    m: 'm',
  },
  en: {
    title: 'Puddle Gulp', loading: 'Loading …', rank: 'Rank', start: 'With others', solo: 'Play alone',
    onlineNote: '“With others” connects you to other players through a matchmaking service (PeerJS). They see your IP address.', privacy: 'Privacy',
    intro: 'You are a puddle.\nSwallow everything smaller than you: hens and crates first, then sheep, trees, houses and finally the castle.\nBig puddles swallow small ones, so watch out!\nWhoever swallows the castle first wins. Online, other players simply drop in.',
    introTouch: 'Put your thumb down and drag to steer.', introMouse: 'The puddle follows the mouse. Or WASD and arrow keys.',
    nameLbl: 'Your name', namePh: 'Puddle',
    best: 'Your best time to the castle: {s}', noBest: 'No castle swallowed yet.', newBest: 'New best time! {s}',
    won: 'You swallowed the castle!', lost: '{n} swallowed the castle!', timeUp: 'Time\'s up! {n} is the biggest.', timeUpMe: 'Time\'s up! You are the biggest.',
    board: 'Leaderboard', next: 'Next round in {s} s',
    connecting: 'Looking for the meadow …', offline: 'No connection: you play against bots.', reconnect: 'Connection lost, reconnecting …', stall: 'Connection stalling …',
    joined: '{n} joined.', left: '{n} left.',
    eaten: '{n} swallowed you!', youAte: 'You swallowed {n}!', back: 'Back in!',
    gulped: '{n} swallowed!', you: 'You', bot: 'Bot',
    names: ['Muddy', 'Sloshy', 'Splotch', 'Broth', 'Murk'],
    big: { house: 'House', shop: 'Shop', cave: 'Cave', barracks: 'Barracks', keep: 'the castle', stall: 'Market stall', field: 'Field', stones: 'Stone circle', well: 'Well', tree: 'Tree' },
    menuSub: '{s} · rank {r} of {m}', leave: 'Give up', leaveHint: 'The round ends, your size counts.', leaveHintGroup: 'Your puddle leaves the round, the others play on.',
    gaveTitle: 'You gave up', gaveLine: 'Rank {r} of {m} · {s} m', leftNext: 'Back to start in {s} s',
    stats: { time: 'Time', size: 'Size', rank: 'Rank', eaten: 'Gulps', players: 'Players' },
    keys: [['Mouse', 'Steer the puddle'], ['WASD ↑↓←→', 'Steer the puddle'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag thumb', 'Steer the puddle'], ['☰', 'Menu']],
    m: 'm',
  },
};
// Language is shared by all Puddlehold games (ph.lang).
let lang = (() => {
  try {
    const l = localStorage.getItem('ph.lang');
    if (l === 'de' || l === 'en') return l;
  } catch { /* storage may be blocked */ }
  return (navigator.language || 'de').startsWith('de') ? 'de' : 'en';
})();
let T = TEXT[lang];
function setLang(l) {
  lang = l; T = TEXT[l];
  try { localStorage.setItem('ph.lang', l); } catch { /* storage blocked */ }
  applyLang(); sys?.refresh();
}

// --- sprites: HerpDerp stock [anchorX, anchorY, supersampling] (client/assets/herpderp/manifest.json)
// and the game's own sprites [anchorX, anchorY] (client/gulp/sprites/sprites.json, scripts/make-gulp.py) ---
const HD = {
  mark_star: [13, 13, 2], hen: [25, 51, 2], crate: [30, 60, 2], sacks: [39, 69, 2], boulder: [34, 45, 2], brazier: [24, 76, 2], barrels: [44, 64, 2], fence: [36, 59, 2], woodpile: [39, 52, 2], hay: [45, 78, 2], bush: [56, 106, 2], bush2: [56, 92, 2], cart_hay: [56, 86, 2], cart_empty: [60, 90, 2], statue: [35, 103, 2], pillar: [31, 84, 2], hedge: [67, 104, 2], well: [60, 136, 2], chest: [37, 66, 2], rock: [66, 98, 2], camp_tent: [67, 105, 1.3], stall: [102, 168, 2], pine: [82, 244, 2], oak: [98, 210, 2], oak2: [110, 206, 2], pad_farm: [128, 176, 2], house_a: [132, 222, 2], house_b: [132, 238, 2], house_c: [131, 194, 2], shop: [195, 314, 2], cave: [220, 307, 2], barracks: [263, 395, 2], stonecircle: [200, 293, 2], keep: [522, 656, 2], drop_dust_0: [28, 24, 2], drop_dust_1: [35, 30, 2], drop_dust_2: [41, 33, 2], drop_dust_3: [38, 33, 2], drop_dust_4: [40, 46, 2], tex_grass: [0, 0, 1], tex_lush: [0, 0, 1], tex_cobble: [0, 0, 1], tex_dirt: [0, 0, 1], goose_walk1: [34, 74, 2], goose_walk2: [32, 74, 2], goose_walk3: [34, 74, 2], goose_walk4: [33, 73, 2], goose_walk5: [34, 74, 2], goose_walk6: [33, 73, 2], goose_walk7: [33, 73, 2], goose_walk8: [33, 73, 2], sheep_walk1: [38, 66, 2], sheep_walk2: [36, 66, 2], sheep_walk3: [37, 66, 2], sheep_walk4: [36, 66, 2], sheep_walk5: [38, 65, 2], sheep_walk6: [37, 65, 2], peasant_walk1: [53, 114, 2], peasant_walk2: [53, 114, 2], peasant_walk3: [52, 116, 2], peasant_walk4: [53, 114, 2], peasant_walk5: [55, 114, 2], peasant_walk6: [53, 114, 2], peasant_walk7: [53, 114, 2], peasant_walk8: [53, 113, 2], vill1: [44, 105, 2], vill2: [41, 105, 2], vill3: [38, 95, 2], vill4: [27, 90, 2], vill5: [41, 101, 2], vill6: [45, 101, 2],
};
const OWN = {
  crown: [22, 30], eye: [22, 26], eye_half: [22, 26], eye_shut: [22, 26], mouth_open: [34, 22], mouth_smile: [34, 10], mouth_worry: [34, 20], pond_0: [548, 310], pond_1: [416, 244], pond_2: [504, 288], pond_3: [372, 222], pupil: [10, 10], splash_0: [72, 80], splash_1: [72, 80], splash_2: [72, 80], splash_3: [72, 80], splash_4: [72, 80],
};
const WATERS = ['blue', 'mud', 'green', 'violet', 'orange', 'grey', 'red', 'teal'];
// every water colour has its puddle frames and its eight edge arrows (PS-05)
for (const w of WATERS) {
  for (let f = 0; f < 3; f++) OWN[`puddle_${w}_${f}`] = [248, 136];
  for (let d = 0; d < 8; d++) OWN[`arrow_${w}_${d}`] = [20, 20];
}
const SPR = {};
for (const [k, [ax, ay, ss]] of Object.entries(HD)) SPR[k] = { ax, ay, ss };
for (const [k, [ax, ay]] of Object.entries(OWN)) SPR[k] = { ax, ay, ss: 2 };
// The sprites come in sheets (scripts/make-phone-sheets.py): group a is everything small (the
// first picture and the puddles), b the buildings (in the background), keep the castle (when it
// shows). `img` holds one canvas per sprite once its sheet is in; what is missing is not drawn,
// an object in view says "Loading". Sizes come from the sheet list, so every player agrees on
// them before a single pixel is in.
const sprites = createSprites(SHEETS, SPRITES);
const img = sprites.img;
// A bundled single-file build passes its images in window.__GULP_IMG (path -> data URL).
const srcOf = (p) => (window.__GULP_IMG && window.__GULP_IMG[p]) || p;
const PUDDLE_HALF = 112; // half width of the water in art pixels of the puddle sprites

// --- world ---
const WW = 3000, WH = 2000, CX0 = WW / 2, CY0 = WH / 2;
let GROW = 0.35; // share of a swallowed footprint that adds to the puddle's area
// HerpDerp v6: every sprite is drawn at the same scale (SC world units per art pixel), so a hen,
// a farmer and the castle keep the proportions they have in Siege. The footprint radius `size`
// comes from the sprite width once the images are in (setSizes).
const SC = 0.45;
// kind: sprite (or frames), walk = speed for animals, big = banner label when swallowed
const KINDS = {
  hen: { spr: 'hen', walk: 26, hop: true },
  goose: { frames: 'goose_walk', n: 8, walk: 30 },
  sheep: { frames: 'sheep_walk', n: 6, walk: 18 },
  peasant: { frames: 'peasant_walk', n: 8, walk: 24 },
  vill: { spr: 'vill1' }, // villagers have no walk frames in the set: they stand and stare
  crate: { spr: 'crate' }, sacks: { spr: 'sacks' },
  boulder: { spr: 'boulder' }, brazier: { spr: 'brazier' },
  chest: { spr: 'chest', bonus: 3 },
  barrels: { spr: 'barrels' }, fence: { spr: 'fence' },
  woodpile: { spr: 'woodpile' }, hay: { spr: 'hay' },
  bush: { spr: 'bush' }, bush2: { spr: 'bush2' },
  cart_hay: { spr: 'cart_hay' }, cart_empty: { spr: 'cart_empty' },
  statue: { spr: 'statue' }, pillar: { spr: 'pillar' },
  hedge: { spr: 'hedge' }, well: { spr: 'well', big: 'well' },
  rock: { spr: 'rock' }, tent: { spr: 'camp_tent' },
  stall: { spr: 'stall', big: 'stall' },
  pine: { spr: 'pine', big: 'tree' }, oak: { spr: 'oak', big: 'tree' }, oak2: { spr: 'oak2', big: 'tree' },
  field: { spr: 'pad_farm', big: 'field', flat: true },
  house_a: { spr: 'house_a', big: 'house' }, house_b: { spr: 'house_b', big: 'house' }, house_c: { spr: 'house_c', big: 'house' },
  stones: { spr: 'stonecircle', big: 'stones' },
  shop: { spr: 'shop', big: 'shop' }, cave: { spr: 'cave', big: 'cave' },
  barracks: { spr: 'barracks', big: 'barracks' }, keep: { spr: 'keep', big: 'keep' },
};
function setSizes() {
  for (const K of Object.values(KINDS)) {
    const key = K.frames ? `${K.frames}1` : K.spr, dim = sprites.size(key);
    K.size = dim ? Math.max(4, Math.round(dim[0] / SPR[key].ss * SC * 0.5 * 0.85)) : 10;
  }
}
const SMALL = ['hen', 'hen', 'goose', 'sheep', 'peasant', 'vill', 'crate', 'sacks', 'barrels', 'boulder'];
// everything that can grow back (not the castle: it is the prize of the round)
const FOOD = Object.keys(KINDS).filter((k) => k !== 'keep');

let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const R = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// --- ground: iso diamonds like Siege (40 x 20 world units) ---
const TW = 40, TH = 20;
const tileX = (i, j) => (i - j) * TW / 2, tileY = (i, j) => (i + j) * TH / 2;
const tileOf = (x, y) => [Math.round((x / (TW / 2) + y / (TH / 2)) / 2), Math.round((y / (TH / 2) - x / (TW / 2)) / 2)];
const isoDist = (dx, dy) => Math.hypot(dx, dy * 2);
// The four quarters sit on the iso diagonals from the village square.
const DIAG = { ne: [2, -1], se: [2, 1], sw: [-2, 1], nw: [-2, -1] };
const zone = (d, k) => { const [a, b] = DIAG[d]; const l = Math.hypot(a, b); return [CX0 + a / l * k, CY0 + b / l * k]; };
const KEEP = zone('ne', 760), FARM = zone('se', 700), PASTURE = zone('sw', 700), FOREST = zone('nw', 720);
// Ponds are scenery (pond_0..3 sprites, drawn at the common scale; r = their half width).
const PONDS = [[CX0 - 80, CY0 + 420, 120], [CX0 + 560, CY0 - 40, 90], [CX0 - 980, CY0 + 60, 110], [CX0 + 1100, CY0 + 640, 80]];
function matAt(x, y) {
  if (isoDist(x - CX0, y - CY0) < 230) return 'cobble';
  if (isoDist(x - KEEP[0], y - KEEP[1]) < 300) return 'cobble';
  // dirt roads from the square along the diagonals
  for (const d of Object.values(DIAG)) {
    const l = Math.hypot(d[0], d[1]), ux = d[0] / l, uy = d[1] / l;
    const t = (x - CX0) * ux + (y - CY0) * uy;
    if (t > 0 && t < 1000 && Math.abs((x - CX0) * -uy + (y - CY0) * ux) < 22) return 'dirt';
  }
  if (isoDist(x - FARM[0], y - FARM[1]) < 360) {
    const n = Math.sin(x * 0.011) + Math.sin(y * 0.017);
    if (n > 0.9) return 'dirt';
  }
  const n = Math.sin(x * 0.004 + 1) + Math.sin(y * 0.006 + 2) + Math.sin((x + y) * 0.003);
  return n > 2.1 ? 'lush' : 'grass';
}
const GROUND = { lush: [], dirt: [], cobble: [] };
{
  const [i0] = tileOf(-200, -200), [i1] = tileOf(WW + 200, WH + 200);
  const [, j0] = tileOf(WW + 200, -200), [, j1] = tileOf(-200, WH + 200);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const x = tileX(i, j), y = tileY(i, j);
    if (x < -100 || x > WW + 100 || y < -100 || y > WH + 100) continue;
    const m = matAt(x, y);
    if (m !== 'grass') GROUND[m].push(x, y);
  }
}
const onWater = (x, y) => PONDS.some(([px, py, r]) => isoDist(x - px, y - py) < r + 20);
// --- objects: every one has an id the host hands out, so guests can mirror the world ---
let objs = [], nextObj = 1;
const objById = new Map();
const KIND_LIST = Object.keys(KINDS);
function add(kind, x, y, extra = {}) {
  if (x < 40 || x > WW - 40 || y < 40 || y > WH - 40 || onWater(x, y)) return null;
  const K = KINDS[kind];
  const o = { id: nextObj++, kind, K, x, y, size: K.size, flip: rnd() < 0.5, vx: 0, vy: 0, t: rnd() * 10, wob: 0, ...extra };
  if (kind === 'vill') o.spr = `vill${1 + Math.floor(rnd() * 6)}`;
  objs.push(o); objById.set(o.id, o);
  return o;
}
function dropObj(o) { o.gone = true; objById.delete(o.id); }
function clearObjs() { objs = []; objById.clear(); }
// [id, kind, x, y, flags]: flip in bit 0, villager look in bits 1-3
const packObj = (o) => [o.id, KIND_LIST.indexOf(o.kind), Math.round(o.x), Math.round(o.y), (o.flip ? 1 : 0) | (o.spr ? Number(o.spr.slice(4)) << 1 : 0)];
function unpackObj(a) {
  if (!Array.isArray(a)) return null;
  const kind = KIND_LIST[a[1] | 0], K = KINDS[kind];
  if (!K || !Number.isFinite(a[0]) || !Number.isFinite(a[2]) || !Number.isFinite(a[3])) return null;
  const f = a[4] | 0, o = { id: a[0] | 0, kind, K, x: a[2], y: a[3], tx: a[2], ty: a[3], size: K.size, flip: !!(f & 1), vx: 0, vy: 0, t: 0, wob: 0 };
  if (kind === 'vill') o.spr = `vill${Math.max(1, Math.min(6, f >> 1))}`;
  return o;
}
const ring = (cx, cy, r, n, f) => { for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + R(-0.1, 0.1); f(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5, a); } };
const scatter = (cx, cy, r, n, kinds) => { for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r; add(pick(kinds), cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.5); } };
function buildMap() {
  clearObjs();
  // village square: well in the middle, houses and stalls around, villagers and their stuff
  add('well', CX0, CY0);
  ring(CX0, CY0, 330, 7, (x, y) => add(pick(['house_a', 'house_b', 'house_c']), x, y));
  add('shop', CX0 - 520, CY0 - 120); add('shop', CX0 + 300, CY0 + 360);
  ring(CX0, CY0, 150, 4, (x, y) => add('stall', x, y));
  scatter(CX0, CY0, 420, 30, ['barrels', 'crate', 'sacks', 'crate', 'brazier', 'woodpile', 'cart_empty']);
  scatter(CX0, CY0, 380, 18, ['vill', 'vill', 'peasant', 'hen']);
  // castle quarter
  add('keep', KEEP[0], KEEP[1]);
  add('barracks', KEEP[0] - 380, KEEP[1] + 40);
  ring(KEEP[0], KEEP[1] + 60, 260, 6, (x, y) => add(pick(['statue', 'pillar', 'brazier']), x, y));
  scatter(KEEP[0], KEEP[1], 520, 18, ['peasant', 'barrels', 'crate', 'hedge', 'brazier']);
  // farm: fields, hay, carts, hens and geese
  for (let k = 0; k < 6; k++) add('field', FARM[0] + (k % 3 - 1) * 170 + R(-15, 15), FARM[1] + (Math.floor(k / 3) - 0.5) * 120 + R(-10, 10));
  add('house_c', FARM[0] + 330, FARM[1] - 140); add('house_a', FARM[0] - 340, FARM[1] + 160);
  scatter(FARM[0], FARM[1], 520, 26, ['hay', 'hay', 'cart_hay', 'woodpile', 'fence', 'sacks']);
  scatter(FARM[0], FARM[1], 500, 40, ['hen', 'hen', 'hen', 'goose', 'goose', 'peasant']);
  // pasture: sheep behind fences, bushes and a stone circle
  add('stones', PASTURE[0] - 160, PASTURE[1] + 120);
  ring(PASTURE[0], PASTURE[1], 260, 16, (x, y) => add('fence', x, y));
  scatter(PASTURE[0], PASTURE[1], 240, 30, ['sheep']);
  scatter(PASTURE[0], PASTURE[1], 560, 24, ['bush', 'bush2', 'hedge', 'boulder', 'sheep', 'goose']);
  // forest with a cave and a camp
  add('cave', FOREST[0] - 260, FOREST[1] - 140);
  add('tent', FOREST[0] + 120, FOREST[1] + 60); add('tent', FOREST[0] + 190, FOREST[1] + 20);
  scatter(FOREST[0], FOREST[1], 620, 46, ['pine', 'pine', 'oak', 'oak2', 'rock', 'bush', 'boulder']);
  scatter(FOREST[0], FOREST[1], 400, 10, ['peasant', 'chest', 'woodpile']);
  // everywhere: small stuff, so every path has something to swallow
  scatter(CX0, CY0, 1500, 260, ['hen', 'hen', 'crate', 'sacks', 'boulder', 'goose', 'sheep', 'peasant', 'chest']);
  scatter(CX0, CY0, 1500, 110, ['bush', 'bush2', 'hay', 'barrels', 'woodpile', 'fence', 'pine', 'oak', 'rock']);
  // forest edge around the map
  for (let x = 60; x < WW; x += R(70, 120)) { add(pick(['pine', 'pine', 'oak']), x, R(50, 90)); add(pick(['pine', 'oak2', 'bush']), x, WH - R(50, 90)); }
  for (let y = 120; y < WH - 100; y += R(60, 100)) { add(pick(['pine', 'oak']), R(50, 90), y); add(pick(['pine', 'oak']), WW - R(50, 90), y); }
  // keep stuff out of each other's way: drop small things standing inside a bigger footprint
  objs.sort((a, b) => b.size - a.size);
  const keep = [];
  for (const o of objs) {
    if (keep.some((p) => p.size >= 20 && isoDist(o.x - p.x, o.y - p.y) < p.size * 0.9 + o.size * 0.5)) { objById.delete(o.id); continue; }
    keep.push(o);
  }
  objs = keep;
}

// --- puddles: humans (one per browser) and bots that fill up to six ---
const TARGET = 6, MAX_HUMANS = 8;
let puddles = [], me = null, nextPuddle = 1;
const puddleById = (id) => puddles.find((p) => p.id === id);
// ids always above every puddle on the list, also right after a host change (PS-04)
function newPuddle(o) {
  const id = Math.max(nextPuddle, nextId(puddles));
  nextPuddle = id + 1;
  return { id, tag: null, name: '', water: 'blue', bot: false, bi: -1, human: false, cid: 0, x: 0, y: 0, r: R0, area: R0 * R0, vx: 0, vy: 0, dirx: 1, diry: 0, eaten: 0, kills: 0, dead: 0, safe: 2, gulp: 0, blink: R(1, 4), worry: 0, away: 0, jmp: 0, vw: 600, vh: 400, ai: { t: 0, tx: 0, ty: 0 }, skill: o.bot ? R(0.82, 0.95) : 1, frame: rnd() * 3, ...o };
}
const nameOf = (p) => (p === me ? T.you : p.bot ? T.names[p.bi] || T.bot : p.name || '?');
function spawnSpot(p) {
  for (let k = 0; k < 40; k++) {
    const x = R(200, WW - 200), y = R(180, WH - 180);
    if (onWater(x, y)) continue;
    if (puddles.some((q) => q !== p && !q.dead && isoDist(x - q.x, y - q.y) < q.r * 2 + 250)) continue;
    return [x, y];
  }
  return [R(200, WW - 200), R(180, WH - 180)];
}
const speedOf = (p) => speedFor(p.r, p.skill);
const freeWater = () => WATERS.find((w) => !puddles.some((p) => p.water === w)) || 'grey';

// --- game state ---
// phase: 'start' (name screen, the village idles behind it), 'join' (connecting), 'play', 'end'
// (leaderboard, the next round starts after END_SEC). Only the host runs the rules; a guest mirrors.
const END_SEC = 10;
let phase = 'start', elapsed = 0, endT = 0, result = null, shake = 0;
let endAt = MAX_ROUND; // when time runs out this round (rules.js roundEnd)
let net = null; // null: offline or not yet joined; else { isHost, ... } from net.js
// While looking for a new host nobody runs the rules (PS-04): a guest that briefly counted itself
// as host would drop puddles and add bots that clash with the new host's.
let searching = false;
const isHost = () => !searching && (!net || net.isHost);
// Nobody else on the meadow: the menu and a hidden tab really pause the round (PS-01, PS-07).
const alone = () => !searching && (!net || (net.isHost && guests.size === 0));
const held = () => alone() && (menu.isOpen() || document.hidden);
const sinking = [], fx = [], floaters = [];
function resetFx() { sinking.length = 0; fx.length = 0; floaters.length = 0; }
function newRound() {
  seed = (Date.now() % 100000) + 7;
  buildMap();
  for (const p of puddles) {
    Object.assign(p, { r: R0, area: R0 * R0, vx: 0, vy: 0, eaten: 0, kills: 0, dead: 0, gulp: 0, worry: 0 });
    [p.x, p.y] = spawnSpot(p); p.safe = 2; p.jmp++;
  }
  resetFx();
  elapsed = 0; endAt = MAX_ROUND; result = null; phase = 'play';
  if (me) { cam.x = me.x; cam.y = me.y; cam.q = 1; cam.q = pickQ(); cam.z = zoomOf(cam.q); }
}
// Bots fill the meadow up to TARGET puddles; a newcomer takes the smallest bot's place.
function fillBots() {
  while (puddles.length < TARGET) {
    const used = new Set(puddles.filter((p) => p.bot).map((p) => p.bi));
    const bi = [0, 1, 2, 3, 4].find((i) => !used.has(i));
    if (bi === undefined) break;
    const p = newPuddle({ bot: true, bi, water: freeWater(), skill: R(0.82, 0.95) });
    [p.x, p.y] = spawnSpot(p); p.safe = 2;
    puddles.push(p);
  }
  while (puddles.length > TARGET) {
    const bots = puddles.filter((p) => p.bot).sort((a, b) => a.r - b.r);
    if (!bots.length) break;
    puddles.splice(puddles.indexOf(bots[0]), 1);
  }
}

// --- bots: go for the best food nearby, hunt smaller puddles, flee from bigger ones ---
function think(p) {
  let best = null, bestV = 0;
  const reach = 260 + p.r * 4;
  for (const o of objs) {
    if (o.size > p.r * EDIBLE || (p.bot && o.kind === 'keep')) continue;
    const d = isoDist(o.x - p.x, o.y - p.y);
    if (d > reach) continue;
    const v = (o.size * o.size + 20) / (d + 40);
    if (v > bestV) { bestV = v; best = o; }
  }
  let fx = 0, fy = 0;
  const hunts = !p.bot || !botFull(p.area, KINDS.keep.size);
  for (const q of puddles) {
    if (q === p || q.dead) continue;
    const d = isoDist(q.x - p.x, q.y - p.y);
    if (q.r > p.r * 1.15 && d < q.r * 2.5 + 160) { // threat
      const w = 1.6 * (1 - d / (q.r * 2.5 + 160));
      fx -= (q.x - p.x) / (d || 1) * w; fy -= (q.y - p.y) / (d || 1) * w;
    } else if (hunts && p.r > q.r * 1.25 && botPrey(p, q) && q.safe <= 0 && d < reach) { // prey; bots leave the tiny ones alone
      const v = (q.area * 0.6 + 20) / (d + 40);
      if (v > bestV) { bestV = v; best = q; }
    }
  }
  let tx, ty;
  if (best) { tx = best.x - p.x; ty = best.y - p.y; }
  else {
    if (p.ai.t <= 0 || Math.hypot(p.ai.tx - p.x, p.ai.ty - p.y) < 40) { p.ai.tx = R(200, WW - 200); p.ai.ty = R(180, WH - 180); p.ai.t = 6; }
    tx = p.ai.tx - p.x; ty = p.ai.ty - p.y;
  }
  const l = Math.hypot(tx, ty) || 1;
  const ux = tx / l + fx, uy = ty / l + fy;
  const m = Math.hypot(ux, uy) || 1;
  p.ai.ux = ux / m; p.ai.uy = uy / m;
  p.worry = Math.hypot(fx, fy) > 0.3 ? 0.6 : p.worry;
}

// --- host rules: everything that changes the world goes out as an event, and the host shows
// the same event to itself (show), so host and guests see one story ---
let outbox = [];
function emit(ev, local) { outbox.push(ev); show(ev, local); }
// bots stop just below castle size (rules.js)
function grow(p, add) {
  p.area = grownArea(p.area, add, p.bot, KINDS.keep.size);
  p.r = Math.sqrt(p.area);
}
function swallowObj(p, o) {
  dropObj(o);
  grow(p, o.size * o.size * GROW * (o.K.bonus || 1));
  p.gulp = 0.35; p.eaten++;
  emit(['e', o.id, p.id], o);
  if (o.kind === 'keep') endRound(p, false);
}
function swallowPuddle(a, b) {
  grow(a, b.area * PUDDLE_GAIN);
  a.gulp = 0.5; a.kills++;
  // PS-03: back in after a moment with a share of the old size
  b.dead = 2.5; b.r = comebackR(b.r); b.area = b.r * b.r; b.vx = b.vy = 0;
  emit(['s', a.id, b.id]);
}
// one puddle's movement: a little inertia so the water sloshes into turns
function move(p, ux, uy, dt) {
  const sp = speedOf(p), a = Math.min(1, dt * 7);
  p.vx += (ux * sp - p.vx) * a; p.vy += (uy * sp * 0.75 - p.vy) * a;
  p.x = Math.max(70, Math.min(WW - 70, p.x + p.vx * dt));
  p.y = Math.max(60, Math.min(WH - 60, p.y + p.vy * dt));
  if (Math.hypot(ux, uy) > 0.1) { p.dirx = ux; p.diry = uy; }
}
let respawnT = 0, autopilot = false, spawnTurn = 0;
function step(dt) {
  if (phase === 'end') {
    if ((endT -= dt) <= 0) {
      if (result?.exit) toStart(); // gave up and left the room: the start window decides what comes next
      else { newRound(); sendWorld(); }
    }
    return;
  }
  if (phase !== 'play') return;
  elapsed += dt;
  endAt = roundEnd(endAt, elapsed, puddles.reduce((m, p) => (p.human || p === me ? Math.max(m, p.r) : m), 0), KINDS.keep.size);
  if (elapsed >= endAt) { endRound([...puddles].sort((a, b) => b.r - a.r)[0], true); return; }
  for (const p of puddles) {
    p.gulp = Math.max(0, p.gulp - dt); p.worry = Math.max(0, p.worry - dt); p.safe = Math.max(0, p.safe - dt);
    if (p.away && (p.away -= dt) <= 0) { puddles.splice(puddles.indexOf(p), 1); fillBots(); sendRoster(); refreshMenu(); break; }
  }
  for (const p of puddles) {
    if (p.dead) {
      if ((p.dead -= dt) <= 0) { p.dead = 0; [p.x, p.y] = spawnSpot(p); p.safe = 2.5; p.jmp++; }
      continue;
    }
    if (p.bot || (p === me && autopilot)) {
      p.ai.t -= dt;
      p.ai.n = (p.ai.n || 0) - dt;
      if (p.ai.n <= 0) { think(p); p.ai.n = 0.3 + rnd() * 0.2; }
      move(p, p.ai.ux || 0, p.ai.uy || 0, dt);
    } else if (p === me) move(p, input.x, input.y, dt);
    // guests move themselves and report where they are (see hostMsg)
  }
  // swallowing things
  for (const o of objs) {
    if (o.gone) continue;
    for (const p of puddles) {
      // the castle is the players' prize: bots grow and hunt, but never take it
      if (p.dead || (p.bot && o.kind === 'keep')) continue;
      const d = isoDist(o.x - p.x, o.y - p.y);
      if (d > p.r + o.size) continue;
      if (canEatThing(p.r, o.size)) { if (thingInside(p.r, o.size, d)) { swallowObj(p, o); break; } }
      else if (p === me && d < p.r) o.wob = 0.25; // too big yet: it trembles
    }
    if (phase !== 'play') break;
  }
  if (objs.some((o) => o.gone)) objs = objs.filter((o) => !o.gone);
  if (phase !== 'play') return;
  // puddles swallow puddles
  for (const a of puddles) for (const b of puddles) {
    if (canEatPuddle(a, b, isoDist(a.x - b.x, a.y - b.y))) swallowPuddle(a, b);
  }
  // animals wander, and run from puddles that could swallow them
  for (const o of objs) {
    o.wob = Math.max(0, o.wob - dt);
    if (!o.K.walk) continue;
    o.t += dt;
    let fx2 = 0, fy2 = 0;
    for (const p of puddles) {
      if (p.dead || o.size > p.r * EDIBLE) continue;
      const d = isoDist(o.x - p.x, o.y - p.y);
      if (d < p.r + 90) { fx2 += (o.x - p.x) / (d || 1); fy2 += (o.y - p.y) / (d || 1); }
    }
    const sp = o.K.walk;
    if (fx2 || fy2) {
      const l = Math.hypot(fx2, fy2);
      o.vx = fx2 / l * sp * 2.2; o.vy = fy2 / l * sp * 1.6; o.panic = 0.6;
    } else if ((o.panic = (o.panic || 0) - dt) <= 0 && rnd() < dt * 0.5) {
      const a = rnd() * Math.PI * 2, go = rnd() < 0.6;
      o.vx = go ? Math.cos(a) * sp : 0; o.vy = go ? Math.sin(a) * sp * 0.5 : 0;
    }
    const nx = o.x + o.vx * dt, ny = o.y + o.vy * dt;
    o.phase = walkStride(o.phase, Math.hypot(o.vx, o.vy) * dt / TW, dt, sp / TW);
    if (nx > 50 && nx < WW - 50 && ny > 50 && ny < WH - 50 && !onWater(nx, ny)) { o.x = nx; o.y = ny; }
    else { o.vx = -o.vx; o.vy = -o.vy; }
    if (Math.abs(o.vx) > 1) o.flip = o.vx < 0;
  }
  // Supply (07.11.2026: "es muss auch was nachspawnen"): small things wander in where no
  // player looks, so the meadow never runs dry, and for every puddle, bot or player, things of
  // its own size (creeps, trees, houses, up to the barracks) grow back. Big ones pop up in a
  // dust puff, also in sight, so they read as new.
  respawnT -= dt;
  if (respawnT <= 0) {
    respawnT = 0.25;
    const humans = puddles.filter((p) => p.human || p === me);
    const seen = (x, y) => humans.some((p) => Math.abs(x - p.x) < p.vw * 1.2 && Math.abs(y - p.y) < p.vh * 1.2);
    const want = [];
    if (objs.reduce((n, o) => n + (o.size <= 12), 0) < 420) want.push(SMALL);
    const live = puddles.filter((p) => !p.dead);
    for (let k = 0; k < live.length && want.length < 3; k++) {
      const p = live[(spawnTurn + k) % live.length], lo = p.r * 0.2, hi = p.r * EDIBLE;
      if (hi < 12) continue; // the small things cover it
      const have = objs.reduce((n, o) => n + (o.size >= lo && o.size <= hi && o.kind !== 'keep'), 0);
      if (have >= Math.max(10, 36 - p.r / 8)) continue;
      let pool = FOOD.filter((kd) => KINDS[kd].size >= lo && KINDS[kd].size <= hi);
      if (!pool.length) { const fit = FOOD.filter((kd) => KINDS[kd].size <= hi); const top = Math.max(...fit.map((kd) => KINDS[kd].size)); pool = fit.filter((kd) => KINDS[kd].size === top); }
      if (pool.length) want.push(pool);
    }
    spawnTurn++;
    for (const pool of want) {
      const kind = pick(pool), size = KINDS[kind].size;
      for (let k = 0; k < 10; k++) {
        const x = R(100, WW - 100), y = R(100, WH - 100);
        const vis = seen(x, y);
        if (vis && (size < 18 || k < 6)) continue;
        if (puddles.some((p) => !p.dead && isoDist(x - p.x, y - p.y) < p.r + size + 60)) continue;
        if (isoDist(x - KEEP[0], y - KEEP[1]) < 260) continue;
        if (objs.some((q) => (q.size >= 20 || size >= 20) && isoDist(x - q.x, y - q.y) < Math.max(q.size, size) * 0.9 + Math.min(q.size, size) * 0.5)) continue;
        const o = add(kind, x, y);
        if (o) emit(['a', ...packObj(o), vis || size >= 18 ? 1 : 0], o);
        break;
      }
    }
  }
}
// The round is over: the castle is gone (or time ran out). Everyone gets the same leaderboard.
function makeResult(win, up) {
  const list = [...puddles].sort((a, b) => (b === win) - (a === win) || b.r - a.r);
  return { win: win.id, up, time: Math.round(elapsed), list: list.map((p) => [p.id, p.bot ? '' : p.name, p.water, p.bi, Math.round(p.r * 10), p.eaten, p.kills]) };
}
function endRound(win, up) {
  phase = 'end'; endT = END_SEC;
  result = makeResult(win, up);
  net?.isHost && net.broadcast({ t: 'end', ...result, left: END_SEC });
  showEnd(result, END_SEC);
}
// "Give up" in the menu: my round ends like a normal one (own result window, nothing is saved
// as a win). Alone, the next round follows by itself. With others on the meadow I leave the room
// by the usual way (net.close: a guest just goes, a host hands the room over, see lostHost on the
// other side) and the start window follows, so nobody is put into an offline round unasked.
let epoch = 0; // counts group give-ups: a search for the room that started before one must not pull me back in
function giveUp() {
  if (phase !== 'play' || !me) return;
  const top = [...puddles].sort((a, b) => b.r - a.r)[0];
  const group = !alone();
  const res = { ...makeResult(top, true), gave: true, exit: group };
  // alone against bots while the first search still runs (PS-02): that search may still bring me online
  if (group) {
    epoch++;
    net?.close();
    net = null; searching = false; guests.clear(); recvObjs = null; outbox = [];
    // the others carry on without me: bots take their places in what is left of this world
    puddles = puddles.filter((p) => p === me || p.bot);
    fillBots();
  }
  phase = 'end'; endT = END_SEC; result = res;
  $('banner').classList.add('hidden'); bannerT = 0;
  showEnd(res, END_SEC);
  refreshMenu();
}
// Back to the name window with the village idling behind it, as after loading.
function toStart() {
  net = null; me = null; puddles = []; guests.clear(); result = null; myId = 0;
  resetFx(); seed = (Date.now() % 100000) + 7;
  buildMap();
  phase = 'start';
  hideScreens(); $('start').classList.remove('hidden');
  applyLang(); applyAudio(); refreshMenu();
}

// --- sound: shared ph.audio settings, Survivor's night music, small synth sounds ---
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...p })); } catch { /* blocked */ } };
const P0 = prefs();
const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
let ac = null, sfxBus = null, musicBus = null, music = null;
// +11 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 3.5;
function applyAudio() {
  if (!ac) return;
  const on = snd.muted ? 0 : snd.master;
  sfxBus.gain.value = on * snd.sfx * LOUD;
  musicBus.gain.value = on * snd.music * 0.45 * LOUD;
  if (snd.musicOn && !snd.muted && !document.hidden && (phase === 'play' || phase === 'end')) music.start(); else music.stop();
}
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      sfxBus = ac.createGain(); sfxBus.connect(ac.destination);
      musicBus = ac.createGain(); musicBus.connect(ac.destination);
      music = new Music(ac, musicBus);
    } catch { ac = null; return; }
  }
  if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume(); // iOS: 'interrupted' after a call or Siri
  applyAudio();
}
function setSnd(patch) { Object.assign(snd, patch); savePrefs(patch); applyAudio(); }
function tone(f0, f1, dur, type = 'sine', vol = 0.08, delay = 0) {
  if (!ac) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur);
}
let gulpGap = 0;
const sfx = {
  gulp: (size) => {
    if (gulpGap > 0) return; gulpGap = 0.05;
    const f = Math.max(90, 700 - size * 9);
    tone(f, f * 0.45, 0.14, 'sine', 0.12); tone(f * 1.6, f * 2.2, 0.05, 'square', 0.025, 0.1);
  },
  big: () => { tone(160, 50, 0.5, 'sawtooth', 0.09); tone(90, 40, 0.6, 'sine', 0.14, 0.05); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.14, 'square', 0.05, i * 0.08)),
  lose: () => { tone(400, 120, 0.5, 'sawtooth', 0.07); tone(300, 90, 0.6, 'square', 0.04, 0.1); },
  tick: () => tone(1200, 1100, 0.04, 'square', 0.04),
};

// --- canvas and camera ---
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
let W = 0, H = 0, DPR = 1, quality = 0;
const cam = { x: CX0, y: CY0, z: 2, q: 0.5 };
// HerpDerp v6 pixel budget: whole-number fractions of the real pixel ratio, stepped down when slow.
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = pickDpr(window.devicePixelRatio || 1, W, H, quality);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  patterns = {};
  cam.z = zoomOf(cam.q);
}
let slow = 0, frames = 0, slowT = 0;
function watchFrames(ms) {
  frames++; if (ms > 28) slow++;
  if ((slowT += ms) < 3000) return;
  if (slow > frames / 2 && DPR > 0.5) { quality++; resize(); }
  slow = frames = slowT = 0;
}
let patterns = {};
const pat = (k) => {
  if (!patterns[k] && img[k]) patterns[k] = cx.createPattern(img[k], 'repeat');
  return patterns[k];
};
// Zoom only in steps where one sprite file pixel covers 1, 1/2, 1/4 or 1/8 device pixel (v6).
// The camera steps out when the player's puddle passes 14 % of the short screen side.
const QSTEPS = [1, 0.5, 0.25, 0.125];
const zoomOf = (q) => q * 2 / (SC * DPR);
function pickQ() {
  const r = me ? me.r : R0, lim = Math.min(W, H) * 0.14;
  for (const q of QSTEPS) if (r * zoomOf(q) <= (q > cam.q ? lim * 0.85 : lim)) return q;
  return QSTEPS[QSTEPS.length - 1];
}
const snap = (v) => Math.round(v * DPR) / DPR;
const sx = (x) => (x - cam.x) * cam.z + W / 2, sy = (y) => (y - cam.y) * cam.z + H / 2 + 20;

// World sprites at the common scale; corners land on device pixels so nothing shimmers.
// o.k overrides the scale only for the puddles and their faces and for things sinking away.
// Below its size a sprite comes from a copy shrunk once with the high filter (js/prescale.js),
// else the browser skips pixels per frame and it turns grainy or soft.
function sprite(key, x, y, o = {}) {
  const im = img[key]; if (!im) { sprites.want(key); return; }
  const s = SPR[key], k = cam.z * (o.k ?? SC) / s.ss;
  const w = im.width * k, h = im.height * k;
  cx.globalAlpha = o.alpha ?? 1;
  if (o.rot || o.sy || o.k != null || cam.gliding) {
    // turned, squashed or sized every frame (a zoom step gliding too): from the nearest
    // halving, no copy per frame
    cx.save();
    cx.translate(sx(x), sy(y));
    if (o.rot) cx.rotate(o.rot);
    cx.scale(o.flip ? -1 : 1, o.sy ?? 1);
    cx.drawImage(level(im, w * DPR), -s.ax * k, -s.ay * k, w, h);
    cx.restore();
  } else {
    // the shrunk copy goes on 1:1; a size off by a rounding would filter it a second time
    const src = exact(im, w * DPR, h * DPR), dw = src === im ? w : src.width / DPR, dh = src === im ? h : src.height / DPR;
    const left = o.flip ? snap(sx(x) + s.ax * k) : snap(sx(x) - s.ax * k), top = snap(sy(y) - s.ay * k);
    if (o.flip) { cx.save(); cx.translate(left, top); cx.scale(-1, 1); cx.drawImage(src, 0, 0, dw, dh); cx.restore(); }
    else cx.drawImage(src, left, top, dw, dh);
  }
  cx.globalAlpha = 1;
}
// Screen markers: whole device pixels per file pixel, snapped, so they stay crisp at any zoom.
function mark(key, x, y, n = 1) {
  const im = img[key]; if (!im) { sprites.want(key); return; }
  const s = SPR[key], k = n / DPR;
  cx.drawImage(im, snap(x - s.ax * k), snap(y - s.ay * k), im.width * k, im.height * k);
}
function text(s, x, y, color = '#fff6dc', alpha = 1, size = 18.667) {
  cx.globalAlpha = Math.max(0, alpha);
  cx.font = `700 ${Math.round((size) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.lineJoin = 'round'; cx.lineWidth = 4; cx.strokeStyle = '#2b1a0e';
  cx.strokeText(s, x, y); cx.fillStyle = color; cx.fillText(s, x, y);
  cx.globalAlpha = 1;
}

// --- input: drag anywhere (touch), follow the mouse, or keys ---
const input = { x: 0, y: 0 };
let drag = null, mouse = null;
const keys = new Set();
cv.addEventListener('pointerdown', (e) => {
  audio();
  if (e.pointerType === 'mouse') { mouse = { x: e.clientX, y: e.clientY }; return; }
  drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  showStick();
  try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') { mouse = { x: e.clientX, y: e.clientY }; return; }
  if (drag && drag.id === e.pointerId) {
    drag.x = e.clientX; drag.y = e.clientY;
    // the stick origin follows a thumb that wanders far, so a long drag still steers
    const dx = drag.x - drag.x0, dy = drag.y - drag.y0, d = Math.hypot(dx, dy);
    if (d > STICK_R) { drag.x0 = drag.x - dx / d * STICK_R; drag.y0 = drag.y - dy / d * STICK_R; }
    showStick();
  }
});
const endDrag = (e) => { if (drag && drag.id === e.pointerId) { drag = null; hideStick(); } };
// Same floating thumb stick as Survivor (.stick / .knob in ../css/style.css).
const STICK_R = 50;
function showStick() {
  if (phase !== 'play' || !drag) return;
  const st = $('stick');
  st.classList.remove('hidden');
  st.style.left = `${drag.x0}px`; st.style.top = `${drag.y0}px`;
  $('stick-knob').style.transform = `translate(${drag.x - drag.x0}px, ${drag.y - drag.y0}px)`;
}
function hideStick() { $('stick').classList.add('hidden'); }
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mouse = null; });
function readInput() {
  let x = 0, y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  if (x || y) { const l = Math.hypot(x, y); input.x = x / l; input.y = y / l; return; }
  if (drag) {
    const dx = drag.x - drag.x0, dy = drag.y - drag.y0, d = Math.hypot(dx, dy);
    if (d < 6) { input.x = input.y = 0; return; }
    const k = Math.min(1, d / STICK_R);
    input.x = dx / d * k; input.y = dy / d * k; return;
  }
  if (mouse && me) {
    const dx = mouse.x - sx(me.x), dy = mouse.y - sy(me.y), d = Math.hypot(dx, dy);
    const dead = me.r * cam.z * 0.25;
    if (d < dead) { input.x = input.y = 0; return; }
    const k = Math.min(1, (d - dead) / 120);
    input.x = dx / d * k; input.y = dy / d * k; return;
  }
  input.x = input.y = 0;
}

// --- what an event looks like on screen (host and guests alike) ---
const showBanner = (s, sec = 1.6, kind = '') => { const b = $('banner'); b.textContent = s; b.dataset.kind = kind; b.classList.remove('hidden'); bannerT = sec; };
let bannerT = 0, hurt = 0, eatenCount = 0;
// Effects keep their sprite size; bigger events get more of them, spread and staggered.
function puff(k, x, y, size) {
  const n = Math.max(1, Math.min(9, Math.round(size / 10)));
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, d = n > 1 ? size * 0.6 : 0;
    fx.push({ k, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.5, t: -i * 0.04 });
  }
}
// ev: ['e', obj, puddle] swallowed a thing, ['a', ...packed obj, seen] a thing appeared,
// ['s', a, b] puddle a swallowed puddle b. o: the object itself on the host.
function show(ev, o) {
  if (ev[0] === 'e') {
    const p = puddleById(ev[2]);
    if (!o) { o = objById.get(ev[1]); if (!o) return; dropObj(o); objs = objs.filter((x) => x !== o); }
    if (!p) return;
    p.gulp = 0.35;
    sinking.push({ o, p, t: 0, x0: o.x, y0: o.y });
    puff('splash', o.x, o.y, o.size);
    if (p !== me) return;
    eatenCount++;
    sfx.gulp(o.size);
    if (o.size >= 18) {
      shake = Math.min(14, o.size * 0.15); sfx.big();
      puff('dust', o.x, o.y, o.size);
      if (o.K.big && o.kind !== 'keep') showBanner(T.gulped.replace('{n}', T.big[o.K.big]));
    }
    if (o.K.bonus) floaters.push({ spr: 'mark_star', x: o.x, y: o.y, t: 0 });
  } else if (ev[0] === 'a') {
    if (!o) { o = unpackObj(ev.slice(1, 6)); if (!o || objById.has(o.id)) return; objs.push(o); objById.set(o.id, o); }
    if (ev[6]) puff('dust', o.x, o.y, o.size);
  } else if (ev[0] === 's') {
    const a = puddleById(ev[1]), b = puddleById(ev[2]);
    if (!a || !b) return;
    a.gulp = 0.5;
    puff('splash', b.x, b.y, b.r);
    if (b === me) { hurt = 1; sfx.lose(); showBanner(T.eaten.replace('{n}', nameOf(a)), 2.4); }
    if (a === me) { sfx.win(); showBanner(T.youAte.replace('{n}', nameOf(b))); shake = 8; }
  }
}

// --- host side of the network ---
const SNAP_MS = 100;
// [id, name, water, bot index, tag]: the tag lets whoever hosts next check a returning player
const rosterMsg = () => ({ t: 'r', P: puddles.map((p) => [p.id, p.bot ? '' : p.name, p.water, p.bi, p.tag || '']) });
function sendRoster() { if (net?.isHost) net.broadcast(rosterMsg()); }
// The whole world for one guest (or all): objects in chunks, so no message gets too big.
function worldMsgs() {
  const out = [], CH = 300;
  for (let k = 0; k < objs.length || k === 0; k += CH) out.push({ t: 'o', reset: k === 0, O: objs.slice(k, k + CH).map(packObj) });
  // a newcomer did not give up: it sees a plain time-up result
  const res = result?.gave ? { ...result, gave: undefined, exit: undefined } : result;
  out.push({ t: 'w', ph: phase, e: +elapsed.toFixed(1), z: endAt, left: +endT.toFixed(1), res });
  return out;
}
function sendWorld(cid) {
  if (!net?.isHost) return;
  const msgs = [rosterMsg(), ...worldMsgs()];
  if (cid) { for (const m of msgs) net.send(cid, m); const c = guests.get(cid); if (c) c.evq = []; return; }
  for (const m of msgs) net.broadcast(m);
  for (const c of guests.values()) c.evq = [];
  outbox = [];
}
const guests = new Map(); // cid -> { pid, evq, lastIn }
const hostHandlers = {
  async join(cid, msg) {
    const tag = await tagOf(msg.key).catch(() => null);
    const humans = puddles.filter((p) => p.human || p === me).length;
    // a player coming back (reload, or a new host after the old one left) gets their puddle back,
    // but only with the key that belongs to it (PS-06, PS-12)
    let p = tag ? puddles.find((q) => q.human && q.tag === tag && q !== me && !q.cid) : null;
    if (!p && humans >= MAX_HUMANS) throw new Error('err.full');
    const name = shownName(msg.name, T.namePh);
    if (p) { p.cid = cid; p.away = 0; p.name = name; }
    else {
      // a key already in use (a copied tab) does not make a second owner
      p = newPuddle({ human: true, cid, name, water: 'grey', tag: tag && !puddles.some((q) => q.tag === tag) ? tag : null });
      // PS-02: started against bots while the connection came up: the puddle comes along
      p.r = carryR(Number(msg.size), KINDS.keep.size); p.area = p.r * p.r;
      puddles.push(p);
      fillBots();
      // the newcomer takes a bot's water if all eight are in use
      p.water = WATERS.find((w) => !puddles.some((q) => q !== p && q.water === w)) || 'grey';
      [p.x, p.y] = spawnSpot(p); p.safe = 2.5;
      emitJoin(p);
    }
    guests.set(cid, { pid: p.id, evq: [], lastIn: performance.now() });
    return p.id;
  },
  joined(cid) { sendRoster(); sendWorld(cid); refreshMenu(); },
  msg(cid, msg) {
    const g = guests.get(cid), p = g && puddleById(g.pid);
    if (!p || msg.t !== 'in') return;
    const now = performance.now(), dt = Math.min(0.5, (now - g.lastIn) / 1000);
    g.lastIn = now;
    p.vw = Math.max(200, Math.min(3000, Number(msg.vw) || 600)); p.vh = Math.max(150, Math.min(2000, Number(msg.vh) || 400));
    if (p.dead || msg.j !== p.jmp || phase !== 'play' || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
    // trust the guest's own position, but no faster than its puddle can flow in that time (PS-06)
    const [nx, ny] = clampMove(p.x, p.y, msg.x, msg.y, speedOf(p), dt);
    p.vx = (nx - p.x) / (dt || 0.05); p.vy = (ny - p.y) / (dt || 0.05);
    p.x = Math.max(70, Math.min(WW - 70, nx)); p.y = Math.max(60, Math.min(WH - 60, ny));
    if (Number.isFinite(msg.dx) && Number.isFinite(msg.dy) && Math.hypot(msg.dx, msg.dy) > 0.1) { p.dirx = Math.max(-1, Math.min(1, msg.dx)); p.diry = Math.max(-1, Math.min(1, msg.dy)); }
  },
  leave(cid) {
    const g = guests.get(cid);
    guests.delete(cid);
    const p = g && puddleById(g.pid);
    // a short grace, so a reload keeps the puddle; it stands still meanwhile
    if (p) { p.cid = 0; p.away = AWAY_SEC; p.vx = p.vy = 0; showBanner(T.left.replace('{n}', p.name), 1.6); }
    refreshMenu();
  },
};
function emitJoin(p) { showBanner(T.joined.replace('{n}', p.name), 1.6); }
let snapT = 0;
function hostNet(dtMs) {
  if (!net?.isHost) { outbox = []; return; }
  snapT += dtMs;
  if (snapT < SNAP_MS) return;
  snapT = Math.min(snapT - SNAP_MS, SNAP_MS);
  const ev = outbox; outbox = [];
  if (!guests.size) return;
  const flags = (p) => (p.dead ? 1 : 0) | (p.safe > 0 ? 2 : 0) | (p.gulp > 0 ? 4 : 0) | (p.worry > 0 ? 8 : 0) | (p.away ? 16 : 0);
  const P = puddles.map((p) => [p.id, Math.round(p.x), Math.round(p.y), Math.round(p.r * 10), flags(p), p.jmp, Math.round(Math.atan2(p.diry, p.dirx) * 100), p.eaten]);
  for (const [cid, g] of guests) {
    g.evq.push(...ev);
    // a guest that fell far behind gets the whole world again instead of a long event queue
    if (g.evq.length > 2000) { sendWorld(cid); continue; }
    if (net.backlog(cid) > 64 * 1024) continue;
    const me2 = puddleById(g.pid), O = [];
    if (me2) {
      const hw = me2.vw * 1.3 + 100, hh = me2.vh * 1.3 + 100;
      for (const o of objs) if (o.K.walk && Math.abs(o.x - me2.x) < hw && Math.abs(o.y - me2.y) < hh) O.push([o.id, Math.round(o.x), Math.round(o.y)]);
    }
    net.send(cid, { t: 's', ph: phase, e: +elapsed.toFixed(1), z: +endAt.toFixed(1), P, O, ev: g.evq });
    g.evq = [];
  }
}

// --- guest side: mirror what the host sends ---
function syncRoster(list) {
  if (!Array.isArray(list)) return;
  const keep = [];
  // one puddle per id, whatever the host sends (PS-04)
  for (const a of uniqueIds(list.filter(Array.isArray), (a) => a[0] | 0)) {
    const id = a[0] | 0;
    let p = puddleById(id);
    if (!p) { p = newPuddle({ id }); p.fresh = true; }
    p.bot = typeof a[3] === 'number' && a[3] >= 0; p.bi = p.bot ? a[3] | 0 : -1; p.human = !p.bot;
    p.name = p.bot ? '' : shownName(a[1], T.namePh); p.water = WATERS.includes(a[2]) ? a[2] : 'grey';
    p.tag = typeof a[4] === 'string' && TAG_RE.test(a[4]) ? a[4] : null;
    keep.push(p);
  }
  // somebody new on the meadow
  if (phase === 'play') for (const p of keep) if (!puddleById(p.id) && p.human && p.id !== myId) showBanner(T.joined.replace('{n}', p.name), 1.6);
  for (const p of puddles) if (!keep.includes(p) && p.human && p !== me && phase === 'play') showBanner(T.left.replace('{n}', p.name), 1.6);
  puddles = keep;
  me = puddleById(myId) || null;
}
let myId = 0, recvObjs = null;
function guestMsg(msg) {
  if (msg.t === 'r') syncRoster(msg.P);
  else if (msg.t === 'o') {
    if (msg.reset) recvObjs = [];
    if (!recvObjs || !Array.isArray(msg.O)) return;
    for (const a of msg.O) { const o = unpackObj(a); if (o) recvObjs.push(o); }
  } else if (msg.t === 'w') {
    if (recvObjs) {
      clearObjs();
      for (const o of recvObjs) { objs.push(o); objById.set(o.id, o); }
      nextObj = objs.reduce((m, o) => Math.max(m, o.id + 1), 1);
      recvObjs = null;
    }
    elapsed = Number(msg.e) || 0;
    endAt = Number(msg.z) || MAX_ROUND;
    if (msg.ph === 'end' && msg.res) { phase = 'end'; result = msg.res; endT = Number(msg.left) || END_SEC; showEnd(result, endT); }
    else { if (phase === 'end') resetFx(); phase = 'play'; result = null; hideScreens(); }
  } else if (msg.t === 's') guestSnap(msg);
  else if (msg.t === 'end') { phase = 'end'; result = msg; endT = Number(msg.left) || END_SEC; showEnd(msg, endT); }
}
function guestSnap(msg) {
  if (msg.ph === 'play' && phase === 'end') return; // the new world ('w') comes first
  elapsed = Number(msg.e) || elapsed;
  endAt = Number(msg.z) || endAt;
  if (Array.isArray(msg.ev)) for (const ev of msg.ev) if (Array.isArray(ev)) show(ev);
  if (Array.isArray(msg.P)) for (const a of msg.P) {
    const p = Array.isArray(a) && puddleById(a[0]);
    if (!p) continue;
    const r = (a[3] | 0) / 10, f = a[4] | 0;
    const wasDead = p.dead;
    p.r = Math.max(R0 * 0.5, r); p.area = p.r * p.r;
    p.dead = f & 1 ? 1 : 0; p.safe = f & 2 ? 1 : 0; p.worry = f & 8 ? 0.3 : 0; p.away = f & 16 ? 1 : 0;
    if (f & 4 && !p.gulp) p.gulp = 0.3;
    p.eaten = a[7] | 0;
    if (p === me) {
      // my own puddle runs here; the host only moves it when it respawns (jmp)
      if (p.jmp !== a[5] || p.fresh) { p.x = a[1]; p.y = a[2]; p.jmp = a[5]; p.fresh = false; p.vx = p.vy = 0; }
      continue;
    }
    p.tx = a[1]; p.ty = a[2]; p.jmp = a[5];
    const ang = (a[6] | 0) / 100; p.dirx = Math.cos(ang); p.diry = Math.sin(ang);
    if (p.fresh || wasDead || Math.hypot(p.tx - p.x, p.ty - p.y) > 300) { p.x = p.tx; p.y = p.ty; p.fresh = false; }
  }
  if (Array.isArray(msg.O)) for (const a of msg.O) {
    const o = Array.isArray(a) && objById.get(a[0]);
    if (o) { o.tx = a[1]; o.ty = a[2]; }
  }
}
// between snapshots: others glide to where the host saw them, animals walk there
function guestFrame(dt) {
  const k = Math.min(1, dt * 10);
  for (const p of puddles) {
    if (p === me || p.tx === undefined) continue;
    p.vx = (p.tx - p.x) * 10; p.vy = (p.ty - p.y) * 10;
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
    p.gulp = Math.max(0, p.gulp - dt);
  }
  if (me) me.gulp = Math.max(0, me.gulp - dt);
  if (me && !me.dead && phase === 'play') move(me, input.x, input.y, dt);
  for (const o of objs) {
    o.wob = Math.max(0, o.wob - dt);
    if (!o.K.walk || o.tx === undefined) continue;
    const dx = o.tx - o.x, dy = o.ty - o.y;
    o.vx = dx * 6; o.vy = dy * 6;
    o.x += dx * k; o.y += dy * k;
    o.phase = walkStride(o.phase, Math.hypot(dx, dy) * k / TW, dt, o.K.walk / TW);
    if (Math.abs(dx) > 0.5) o.flip = dx < 0;
  }
}
let inT = 0;
function guestSend(dtMs) {
  if (!net || net.isHost || !me) return;
  if ((inT += dtMs) < 66) return;
  inT = 0;
  net.send({ t: 'in', x: +me.x.toFixed(1), y: +me.y.toFixed(1), dx: +me.dirx.toFixed(2), dy: +me.diry.toFixed(2), j: me.jmp, vw: Math.round(W / 2 / cam.z), vh: Math.round(H / 2 / cam.z) });
}

// --- joining: name, then straight into the running round ---
// PS-12: the key of my puddle stays with this tab, so a reload gets the puddle back
const myKey = (() => {
  try {
    const k = sessionStorage.getItem('ph.gulp.key');
    if (k && /^[0-9a-f]{32}$/.test(k)) return k;
    const n = newKey();
    sessionStorage.setItem('ph.gulp.key', n);
    return n;
  } catch { return newKey(); }
})();
const myTag = await tagOf(myKey).catch(() => null);
const FALLBACK_MS = 5500; // PS-02: then the round starts with bots while the search goes on
const stallBanner = (on) => {
  if (on) showBanner(T.stall, 1e9, 'stall');
  // found by its kind, not its text: the language may have changed meanwhile
  else if ($('banner').dataset.kind === 'stall') { $('banner').classList.add('hidden'); bannerT = 0; }
};
const guestHandlers = { msg: (m) => guestMsg(m), close: (key) => lostHost(key), stall: stallBanner };
async function connect(name) {
  // size: read when the connection opens, so a puddle grown against bots meanwhile comes along
  const join = { t: 'join', name, key: myKey, get size() { return me && !net ? +me.r.toFixed(1) : undefined; } };
  try {
    return await joinWorld(join, { host: hostHandlers, guest: guestHandlers });
  } catch {
    return null;
  }
}
// online: join the shared meadow over PeerJS; solo: the same round against bots, nothing leaves the browser.
let solo = false;
async function play(online = true) {
  if (phase !== 'start') return;
  const name = cleanName($('nameIn').value) || T.namePh;
  try { localStorage.setItem('ph.gulp.name', name); } catch { /* blocked */ }
  audio();
  $('start').classList.add('hidden');
  phase = 'join';
  solo = !online;
  if (solo) { becomeOnline(null, name, true); return; }
  showBanner(T.connecting, 1e9);
  let early = false;
  const t = setTimeout(() => { early = true; becomeOnline(null, name, true, true); }, FALLBACK_MS);
  const mine = epoch;
  const n = await connect(name);
  clearTimeout(t);
  if (mine !== epoch) { n?.close(); return; }
  if (early) lateJoin(n);
  else becomeOnline(n, name, true);
}
// n: what joinWorld gave (null: offline). fresh: a new visitor (not a host takeover).
// still: the search goes on in the background, so its line stays.
function becomeOnline(n, name, fresh, still = false) {
  net = n;
  if (!still) { $('banner').classList.add('hidden'); bannerT = 0; }
  if (!n && !solo && !still) showBanner(T.offline, 3);
  if (!n || n.isHost) {
    // host (or offline): run the world here
    if (fresh || !me) {
      puddles = []; guests.clear();
      me = newPuddle({ human: true, name, water: 'blue', tag: myTag });
      puddles.push(me); fillBots();
      newRound();
    } else {
      // took the room over: keep the world as this browser last saw it; the others get a
      // moment to come back and claim their puddles
      guests.clear();
      puddles = uniqueIds(puddles);
      nextPuddle = nextId(puddles);
      nextObj = objs.reduce((m, o) => Math.max(m, o.id + 1), 1);
      for (const p of puddles) {
        p.cid = 0;
        if (p !== me && p.human) p.away = AWAY_SEC;
        p.ai = { t: 0, tx: 0, ty: 0 }; p.skill = p.bot ? R(0.82, 0.95) : 1;
        if (p.tx !== undefined) { p.x = p.tx; p.y = p.ty; }
      }
      if (phase === 'join') phase = 'play';
    }
    if (phase === 'end') showEnd(result, endT); else hideScreens();
    applyAudio(); hud(); refreshMenu();
    return;
  }
  myId = n.id;
  me = puddleById(myId) || null;
  applyAudio(); hud(); refreshMenu();
}
// PS-02: the connection came through after the round had started with bots.
function lateJoin(n) {
  $('banner').classList.add('hidden'); bannerT = 0;
  if (!n) { showBanner(T.offline, 3); return; }
  net = n;
  if (n.isHost) {
    // an empty room: my round simply becomes the room's round
    guests.clear(); nextPuddle = nextId(puddles);
    refreshMenu();
    return;
  }
  // the host's round replaces mine; my puddle went along in the join message (its size)
  myId = n.id;
  puddles = []; me = null; clearObjs(); resetFx();
  phase = 'join'; hideScreens();
  refreshMenu();
}
// The host left: try to take the room over (or join whoever was quicker), with my puddle.
async function lostHost() {
  if (searching) return;
  const mine = epoch;
  const name = me?.name || cleanName($('nameIn').value) || T.namePh;
  net = null;
  searching = true;
  showBanner(T.reconnect, 1e9);
  await new Promise((r) => setTimeout(r, Math.random() * 400));
  const n = await connect(name);
  if (mine === epoch) searching = false;
  if (mine !== epoch) { n?.close(); return; }
  if (n && !n.isHost) { myId = n.id; }
  becomeOnline(n, name, false);
}

// --- draw ---
function drawGround() {
  cx.fillStyle = '#000';
  cx.fillRect(-20, -20, W + 40, H + 40);
  cx.save();
  cx.translate(snap(W / 2 - cam.x * cam.z), snap(H / 2 + 20 - cam.y * cam.z));
  cx.scale(cam.z, cam.z);
  // one texture pixel per sprite file pixel, like Siege's ground
  const tex = new DOMMatrix().scale(SC / 2);
  const fillOf = (k) => { const p = pat(k); p?.setTransform?.(tex); return p; };
  const x0 = Math.max(0, cam.x - W / 2 / cam.z - 40), x1 = Math.min(WW, cam.x + W / 2 / cam.z + 40);
  const y0 = Math.max(0, cam.y - (H / 2 + 20) / cam.z - 20), y1 = Math.min(WH, cam.y + H / 2 / cam.z + 20);
  cx.beginPath(); cx.rect(0, 0, WW, WH); cx.clip();
  cx.fillStyle = fillOf('tex_grass') || '#4c8a2c';
  cx.fillRect(x0, y0, x1 - x0, y1 - y0);
  const seam = 0.6 / cam.z;
  for (const m of ['lush', 'dirt', 'cobble']) {
    const p = fillOf(`tex_${m}`); if (!p) continue;
    const g = GROUND[m];
    cx.beginPath();
    for (let k = 0; k < g.length; k += 2) {
      const x = g[k], y = g[k + 1];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      cx.moveTo(x, y - TH / 2 - seam); cx.lineTo(x + TW / 2 + seam, y);
      cx.lineTo(x, y + TH / 2 + seam); cx.lineTo(x - TW / 2 - seam, y); cx.closePath();
    }
    cx.fillStyle = p;
    cx.fill();
  }
  cx.restore();
}
function objSprite(o) {
  const K = o.K;
  if (K.frames) {
    const moving = Math.abs(o.vx) + Math.abs(o.vy) > 1;
    const f = moving ? 1 + Math.floor((o.phase || 0) * K.n) % K.n : 1;
    return `${K.frames}${f}`;
  }
  return o.spr || K.spr;
}
function drawObj(o, alpha = 1) {
  const K = o.K;
  const moving = Math.abs(o.vx) + Math.abs(o.vy) > 1;
  const hop = K.hop && moving ? Math.round(Math.abs(Math.sin((o.phase || 0) * Math.PI * 2)) * 3) : 0;
  const rot = o.wob > 0 ? Math.sin(performance.now() / 30) * 0.06 : 0;
  const key = objSprite(o);
  if (!img[key]) {
    // its sheet is on its way: say so instead of leaving a hole
    sprites.want(key);
    if (sprites.pending(key)) text(T.loading, sx(o.x), sy(o.y) - 12 * cam.z, '#fff6dc', 0.8);
    return;
  }
  sprite(key, o.x, o.y - hop, rot ? { flip: o.flip, rot, k: SC, alpha } : { flip: o.flip, alpha });
}
function drawPuddle(p) {
  if (p.dead) return;
  const sc = p.r / PUDDLE_HALF;
  const blink = p.away ? 0.4 : p.safe > 0 ? 0.55 + 0.45 * Math.sin(performance.now() / 70) : 1;
  const pulse = 1 + (p.gulp > 0 ? Math.sin(p.gulp / 0.35 * Math.PI) * 0.06 : 0);
  // v6 exception (genre): the puddle and its face grow smoothly with the puddle itself, so they
  // scale freely; everything else stays at the common scale.
  sprite(`puddle_${p.water}_${Math.floor(p.frame) % 3}`, p.x, p.y, { k: sc * pulse, alpha: blink });
  // face: eyes look where the puddle goes, mouth gulps or worries
  const ex = p.r * 0.26, ey = -p.r * 0.13;
  const eyeK = p.blink < 0 ? 'eye_shut' : p.worry > 0 ? 'eye_half' : 'eye';
  const look = 4 * sc;
  for (const s of [-1, 1]) {
    sprite(eyeK, p.x + s * ex, p.y + ey, { k: sc, alpha: blink });
    if (eyeK !== 'eye_shut') sprite('pupil', p.x + s * ex + p.dirx * look, p.y + ey + 2 * sc + p.diry * look, { k: sc, alpha: blink });
  }
  sprite(p.gulp > 0 ? 'mouth_open' : p.worry > 0 ? 'mouth_worry' : 'mouth_smile', p.x, p.y + p.r * 0.12, { k: sc, alpha: blink });
}
function drawNames(lead) {
  for (const p of puddles) {
    if (p.dead) continue;
    const x = sx(p.x), y = sy(p.y) - p.r * cam.z * 0.5 - 14;
    if (x < -60 || x > W + 60 || y < -40 || y > H + 60) continue;
    if (p === lead) mark('crown', x, y - 16);
    text(nameOf(p), x, y, p === me ? '#ffd43a' : '#fff6dc');
  }
}
function drawArrows() {
  // rivals off screen: a marker on the screen edge in their water colour
  for (const p of puddles) {
    if (p === me || p.dead) continue;
    const x = sx(p.x), y = sy(p.y);
    if (x > 0 && x < W && y > 60 && y < H) continue;
    const dx = x - W / 2, dy = y - H / 2, a = Math.atan2(dy, dx);
    const k = Math.min((W / 2 - 22) / Math.abs(dx || 1e-6), (H / 2 - 70) / Math.abs(dy || 1e-6));
    const dir = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
    mark(`arrow_${p.water}_${dir}`, W / 2 + dx * k, H / 2 + dy * k, p.r > me.r * 1.15 ? 2 : 1);
  }
}
function draw() {
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (shake > 0) cx.translate(snap((Math.random() - 0.5) * shake), snap((Math.random() - 0.5) * shake));
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  drawGround();
  const vx0 = cam.x - W / 2 / cam.z - 300, vx1 = cam.x + W / 2 / cam.z + 300;
  const vy0 = cam.y - H / 2 / cam.z - 100, vy1 = cam.y + H / 2 / cam.z + 500;
  // flat things first: fields, then the puddles (smaller ones on top), sinking loot on the water
  PONDS.forEach(([px, py], i) => sprite(`pond_${i}`, px, py));
  for (const o of objs) if (o.K.flat && o.x > vx0 && o.x < vx1 && o.y > vy0 && o.y < vy1) drawObj(o);
  const order = puddles.filter((p) => !p.dead).sort((a, b) => b.r - a.r);
  for (const p of order) drawPuddle(p);
  for (const s of sinking) {
    const k = s.t / 0.5, e = k * k;
    const o = s.o;
    const x = s.x0 + (s.p.x - s.x0) * e, y = s.y0 + (s.p.y - s.y0) * e;
    sprite(objSprite(o), x, y + o.size * 0.3 * k, { k: SC * (1 - 0.7 * k), flip: o.flip, rot: k * (o.flip ? -1.2 : 1.2), alpha: 1 - k, sy: 1 - 0.4 * k });
  }
  // standing things sorted by their foot; anything hiding the player's puddle goes see-through
  const list = [];
  for (const o of objs) if (!o.K.flat && o.x > vx0 && o.x < vx1 && o.y > vy0 && o.y < vy1) list.push(o);
  list.sort((a, b) => a.y - b.y);
  for (const o of list) {
    const cover = me && o.size >= 14 && o.y > me.y && Math.abs(o.x - me.x) < o.size * 1.4 + me.r * 0.6 && o.y - me.y < o.size * 3.5 + me.r * 0.5;
    drawObj(o, cover ? 0.45 : 1);
  }
  for (const f of fx) {
    const k = Math.min(4, Math.floor(f.t / 0.1));
    if (f.t < 0) continue;
    if (f.k === 'splash') sprite(`splash_${k}`, f.x, f.y);
    else sprite(`drop_dust_${k}`, f.x, f.y, { alpha: 1 - f.t / 0.5 });
  }
  const lead = [...puddles].sort((a, b) => b.r - a.r)[0];
  drawNames(lead);
  for (const f of floaters) {
    if (f.spr) sprite(f.spr, f.x, f.y - (f.t * 40) / cam.z, { k: 1.4, alpha: Math.max(0, 1 - f.t) });
    else text(f.text, sx(f.x), sy(f.y) - f.t * 40, f.color, 1 - f.t);
  }
  if (phase === 'play' && me) drawArrows();
}

// --- per frame on every client: animations, effects, camera ---
let tickE = 0;
function frameFx(dt) {
  // PS-10: a tick in the last minute (every ten seconds, then every second)
  // (not after a jump: joining a round late or a new round)
  if (phase === 'play' && elapsed > tickE && elapsed - tickE < 1 && tickDue(tickE, elapsed, endAt)) sfx.tick();
  tickE = elapsed;
  if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').classList.add('hidden');
  shake = Math.max(0, shake - dt * 30);
  hurt = Math.max(0, hurt - dt * 1.2);
  gulpGap -= dt;
  for (const p of puddles) {
    p.frame += dt * 3;
    if ((p.blink -= dt) < -0.12) p.blink = R(2, 5);
  }
  for (const s of sinking) s.t += dt;
  while (sinking.length && sinking[0].t > 0.5) sinking.shift();
  for (const f of fx) f.t += dt;
  for (let k = fx.length - 1; k >= 0; k--) if (fx[k].t > 0.5) fx.splice(k, 1);
  for (const f of floaters) f.t += dt;
  for (let k = floaters.length - 1; k >= 0; k--) if (floaters[k].t > 1) floaters.splice(k, 1);
  if (phase === 'end' && !isHost()) endT = Math.max(0, endT - dt);
  if (phase === 'end') {
    const s = String(Math.ceil(endT));
    if ($('endNext').dataset.s !== s) { $('endNext').dataset.s = s; $('endNext').textContent = (result?.exit ? T.leftNext : T.next).replace('{s}', s); }
  }
}
function camFrame(dt) {
  if (!me) { cam.x += Math.sin(performance.now() / 4000) * 0.4; clampCam(); return; }
  me.vw = W / 2 / cam.z; me.vh = H / 2 / cam.z;
  // a zoom step glides over a moment, then sits exactly on the step again
  cam.q = pickQ();
  const z = zoomOf(cam.q);
  cam.z += (z - cam.z) * Math.min(1, dt * 5);
  if (Math.abs(z - cam.z) < z * 0.004) cam.z = z;
  cam.gliding = cam.z !== z;
  cam.x += (me.x - cam.x) * Math.min(1, dt * 6);
  cam.y += (me.y - cam.y) * Math.min(1, dt * 6);
  clampCam();
  // music speeds up as the leader closes in on the castle
  const lead = puddles.reduce((m, p) => Math.max(m, p.r), 0), need = KINDS.keep.size / EDIBLE;
  if (music) music.setIntensity(lead > need * 0.8 ? 2 : lead > need * 0.5 ? 1 : 0);
}
function clampCam() {
  const hw = W / 2 / cam.z, hh = H / 2 / cam.z, m = 40; // v6: black beyond the map edge
  cam.x = hw * 2 > WW + 2 * m ? WW / 2 : Math.max(hw - m, Math.min(WW + m - hw, cam.x));
  cam.y = hh * 2 > WH + 2 * m ? WH / 2 : Math.max(hh - m, Math.min(WH + m - hh, cam.y));
}

// --- HUD ---
const meters = (r) => (r * 2 / 20).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rankOf = (p) => [...puddles].sort((a, b) => b.r - a.r).indexOf(p) + 1;
const fmtClock = (s) => `${Math.floor(Math.floor(s) / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
let uiT = 0;
function hud() {
  $('gtop').classList.toggle('hidden', !me);
  $('clock').textContent = fmtClock(elapsed);
  $('clock').classList.toggle('hurry', phase === 'play' && hurry(elapsed, endAt));
  if (!me) return;
  $('sizeNum').textContent = `${meters(me.r)} ${T.m}`;
  $('rankNum').textContent = `${rankOf(me)}/${puddles.length}`;
}
const loadBest = () => {
  try { const v = Number(localStorage.getItem('ph.gulp.bestWin')); return Number.isInteger(v) && v > 0 && v <= MAX_ROUND ? v : 0; } catch { return 0; }
};
const saveBest = (v) => { try { localStorage.setItem('ph.gulp.bestWin', String(v)); } catch { /* blocked */ } };
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  $('rankLbl').textContent = T.rank;
  $('startTitle').textContent = T.title;
  const touch = matchMedia('(pointer: coarse)').matches;
  $('startHow').textContent = `${T.intro}\n\n${touch ? T.introTouch : T.introMouse}`;
  $('nameLbl').textContent = T.nameLbl; $('nameIn').placeholder = T.namePh;
  const b = loadBest();
  $('startBest').textContent = b ? T.best.replace('{s}', fmtClock(b)) : T.noBest;
  $('startDev').textContent = b ? DEVICE_ONLY[lang] : '';
  $('btnStart').textContent = T.start;
  $('btnSolo').textContent = T.solo;
  const priv = document.createElement('a');
  priv.href = 'https://puddlehold.com/datenschutz.html'; priv.target = '_blank'; priv.rel = 'noopener'; priv.textContent = T.privacy;
  $('startOnline').replaceChildren(`${T.onlineNote} `, priv);
  $('endBoard').textContent = T.board;
  if ($('banner').dataset.kind === 'stall') $('banner').textContent = T.stall;
  if (phase === 'end' && result) showEnd(result, endT);
  hud();
}
function hideScreens() { $('start').classList.add('hidden'); $('end').classList.add('hidden'); }
const endSeen = new WeakMap(); // result -> what this device made of it (best time), see showEnd
// The leaderboard after a round, the same for everyone: winner first, then by size.
function showEnd(res, left) {
  if (!res || !Array.isArray(res.list)) return;
  const rows = res.list.filter(Array.isArray);
  const win = rows.find((a) => a[0] === res.win);
  const label = (a) => (a[0] === myIdNow() ? `${cleanName(a[1]) || T.you} (${T.you})` : a[3] >= 0 ? T.names[a[3]] || T.bot : shownName(a[1], T.namePh));
  const iWon = res.win === myIdNow();
  const rank = rows.findIndex((a) => a[0] === myIdNow()) + 1;
  const mySize = rows.find((a) => a[0] === myIdNow());
  $('endTitle').textContent = res.gave ? T.gaveTitle : res.up ? (iWon ? T.timeUpMe : T.timeUp.replace('{n}', win ? label(win) : '?'))
    : iWon ? T.won : T.lost.replace('{n}', win ? label(win) : '?');
  $('endList').replaceChildren(...rows.map((a) => {
    const li = document.createElement('li');
    if (a[0] === myIdNow()) li.className = 'me';
    if (a[0] === res.win) { const c = document.createElement('img'); c.src = img.crown ? img.crown.toDataURL() : srcOf('sprites/crown.png'); c.alt = ''; c.className = 'crown'; li.append(c); }
    const b = document.createElement('b'); b.textContent = label(a);
    const s = document.createElement('span'); s.textContent = `${meters((a[4] | 0) / 10)} ${T.m}`;
    li.append(b, s);
    return li;
  }));
  // This device's best time and the sounds are kept beside the result, never in it: the host sends
  // the result to newcomers, who must not see the host's best time.
  let mine = endSeen.get(res);
  if (!mine) {
    mine = { bestNew: false, bestT: 0 };
    if (iWon && !res.up) {
      const best = loadBest(), t = res.time | 0;
      // the time comes from the host: only a possible one counts, like a saved one
      if (t > 0 && t <= MAX_ROUND) { mine.bestNew = !best || t < best; mine.bestT = mine.bestNew ? t : best; if (mine.bestNew) saveBest(t); }
      else mine.bestT = best;
    }
    endSeen.set(res, mine);
    if (!res.gave) { if (iWon) sfx.win(); else if (win) sfx.lose(); }
  }
  // built from the result, so a language change while the window is open says it again
  const bestLine = res.gave
    ? (mySize ? T.gaveLine.replace('{r}', rank).replace('{m}', rows.length).replace('{s}', meters((mySize[4] | 0) / 10)) : '')
    : mine.bestT ? (mine.bestNew ? T.newBest : T.best).replace('{s}', fmtClock(mine.bestT)) : '';
  $('endBest').textContent = bestLine;
  $('endDev').textContent = bestLine && !res.gave ? DEVICE_ONLY[lang] : '';
  endT = left;
  $('endNext').dataset.s = '';
  $('start').classList.add('hidden');
  $('end').classList.remove('hidden');
  drag = null; hideStick();
}
const myIdNow = () => me?.id ?? -1;
// the menu's title and tiles follow who is on the meadow
const refreshMenu = () => { if (menu?.isOpen()) menu.refresh(); };

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  // with other players the round runs on behind the menu, alone it pauses (PS-01)
  group: () => !alone(),
  title: () => T.title,
  subtitle: () => (me ? T.menuSub.replace('{s}', `${meters(me.r)} ${T.m}`).replace('{r}', rankOf(me)).replace('{m}', puddles.length) : ''),
  // the menu shows four tiles: with other players the head count instead of the gulps (PS-10)
  stats: () => {
    if (!me) return [];
    const humans = puddles.filter((p) => !p.bot).length;
    return [[T.stats.time, fmtClock(elapsed)], [T.stats.size, `${meters(me.r)} ${T.m}`], [T.stats.rank, `${rankOf(me)}/${puddles.length}`],
      humans > 1 ? [T.stats.players, humans] : [T.stats.eaten, eatenCount]];
  },
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true, // the way home is a plain link; the red button only gives up a running round
  scores: false,  // the best time stays on this device
  leave: () => (phase === 'play' && me ? { label: T.leave, hint: alone() ? T.leaveHint : T.leaveHintGroup } : {}),
  onLeave: giveUp,
  // alone the round stands still while the menu is open (see held); with others it runs on
  onOpen: () => { drag = null; hideStick(); keys.clear(); },
  onClose: () => {},
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});
window.addEventListener('keydown', (e) => {
  // typing the name: only Enter means something
  if (e.target instanceof HTMLInputElement) {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); if (!e.repeat) $('btnStart').click(); }
    return;
  }
  if (e.code === 'Escape' || e.code === 'KeyP') { menu.toggle(); e.preventDefault(); return; }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  // Space and Enter press the start window's main button, a held key only once
  // (on a focused button or link of the window they keep their own meaning: "Allein spielen" must not go online)
  if ((e.code === 'Enter' || e.code === 'Space') && phase === 'start') {
    if (e.target instanceof Element && e.target.closest('#start button, #start a')) return;
    e.preventDefault(); if (!e.repeat) $('btnStart').click(); return;
  }
  keys.add(e.code); audio();
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
$('btnStart').addEventListener('click', () => play(true));
$('btnSolo').addEventListener('click', () => play(false));

// --- start ---
$('boot').textContent = T.loading;
// The start window waits for sheet a and the font, at most FIRST_MS: a slow line must not keep the
// player out; late sprites just pop in (an object in view says "Loading" until its sheet is there).
const FIRST_MS = 8000;
await Promise.race([
  Promise.all([sprites.load('a'), document.fonts.load("18.667px 'Jersey 10'").catch(() => {})]),
  new Promise((r) => setTimeout(r, FIRST_MS)),
]);
setSizes();
resize();
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { applyAudio(); prev = lastStep = performance.now(); });
try { $('nameIn').value = cleanName(localStorage.getItem('ph.gulp.name') || ''); } catch { /* blocked */ }
// The start screen shows the village behind it.
seed = (Date.now() % 100000) + 7;
buildMap();
applyLang();
$('boot').remove();
$('start').classList.remove('hidden');
// The buildings load in the background, the castle last; with "data saver" on only what is
// in view is fetched (sprite() asks for it).
if (!saveData()) (async () => { for (const g of ['b', 'keep']) await sprites.load(g); })();
addEventListener('pageshow', (e) => { if (e.persisted && net) location.reload(); });

// The host's world runs from a worker tick as well, so a hidden host tab (no animation frames)
// keeps the round going for everybody; whichever comes first advances it.
let lastStep = performance.now();
function advance(now) {
  const ms = now - lastStep;
  if (ms < 8) return;
  lastStep = now;
  const dt = Math.min(0.1, ms / 1000);
  if (held()) return;
  if (isHost() && (phase === 'play' || phase === 'end')) {
    readInput();
    // fine steps keep fast puddles from skipping over small things
    for (let t = dt; t > 1e-6; t -= 1 / 30) step(Math.min(t, 1 / 30));
  }
  hostNet(ms);
}
startTicker(() => { if (performance.now() - lastStep > 60) advance(performance.now()); }, 50);
let prev = performance.now();
function loop(now) {
  const ms = now - prev, dt = Math.min(0.05, ms / 1000); prev = now;
  if (phase === 'play') watchFrames(ms);
  const he = $('hurt-edge'), hv = hurt > 0.01 ? (hurt * 0.8).toFixed(2) : '0';
  if (he.style.opacity !== hv) he.style.opacity = hv;
  readInput();
  if (isHost()) advance(now);
  else { guestFrame(dt); guestSend(ms); }
  frameFx(dt);
  camFrame(dt);
  if (music && ac) music.update();
  uiT += dt;
  if (uiT > 0.1) { uiT = 0; hud(); }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// test hooks for headless checks, only on a local copy (X-20)
if (testHooks()) window.__gulp = {
  get me() { return me; }, get puddles() { return puddles; }, get objs() { return objs; },
  get phase() { return phase; }, get elapsed() { return elapsed; }, set elapsed(v) { elapsed = v; }, get endAt() { return endAt; },
  get net() { return net && { isHost: net.isHost, room: net.room }; }, get result() { return result; },
  get endT() { return endT; }, set endT(v) { endT = v; },
  sprites, play, grow: (a) => grow(me, a), menu, keepNeed: () => KINDS.keep.size / EDIBLE,
  set autopilot(v) { autopilot = v; }, set growth(v) { GROW = v; },
  area: () => objs.reduce((n, o) => n + o.size * o.size, 0),
  sim(sec) { for (let t = 0; t < sec && phase === 'play'; t += 1 / 30) step(1 / 30); },
  get held() { return held(); }, get searching() { return searching; }, get guests() { return guests.size; },
  get key() { return myKey; }, get tag() { return myTag; }, net0: () => net, sfx,
};
