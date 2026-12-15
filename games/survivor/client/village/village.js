// Idle village: build up Puddlehold, buildings fill their stores even while the game is closed,
// tap to collect, spend gold on upgrades, found a new village after the castle. Solo, saved in localStorage.
// The rules live in rules.js (no DOM, tested in Node); this file draws, taps and talks.
// Looks and HUD follow HerpDerp v6 and the shared Puddlehold menu like the other games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { exact, level } from '../js/prescale.js';
import { phoneDpr, rotateHint, testHooks } from '../js/phone.js';
import * as R from './rules.js';
import { createSprites, saveData } from './sheets.js';
import { SHEETS, SPRITES } from './img/sheets.js';

const TEXT = {
  de: {
    title: 'Idle-Dorf', perSec: '/s', level: 'Stufe', build: 'Bauen', upgrade: 'Ausbauen', collect: 'Einsammeln',
    full: 'Voll!', nothing: 'Lager leer', notBuilt: 'Noch nicht gebaut.', need: 'Noch {g} Gold nötig. Sammle Gold am Rübenacker.',
    yield: 'Ertrag', folk: 'Dörfler', store: 'Lager', every: 'alle', bonus: 'Bonus', gold: 'Gold', buildings: 'Gebäude',
    welcome: 'Willkommen zurück!', away: 'Du warst {t} weg.', earned: 'Deine Lager haben {g} Gold gesammelt.\nTippe die Gebäude an, um es einzusammeln.',
    loading: 'Lädt …', go: 'Los geht’s', chest: 'Schatzkiste! +{g}', built: '{n} gebaut!', intro: 'Willkommen in Puddlehold!',
    maxed: 'Höchststufe', found: 'Neues Dorf gründen', foundTitle: 'Neues Dorf gründen?', foundNo: 'Weiterspielen', foundYes: 'Neu gründen',
    foundBody: 'Gold, Gebäude und Lager fangen von vorn an.\nDauerhaft bleibt: +25 % Ertrag je Gründung.\nJetzt +{a} %, danach +{b} %.',
    foundDone: 'Dorf {n} gegründet! Dauerbonus +{b} %', castleHint: 'Die Burg steht! Du kannst ein neues Dorf gründen.', founder: 'Dauerbonus',
    introBody: 'Tippe Gebäude an, um Gold einzusammeln.\nBlasse Gebäude kannst du neu bauen.\nBaue aus, damit das Dorf wächst.\nAuch wenn du weg bist, füllen sich die Lager.',
    h: 'h', min: 'min', s: 's',
    menuSub: '{n} Gebäude · {f} Dörfler',
    keys: [['Klick', 'Gebäude wählen und einsammeln'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Tippen', 'Gebäude wählen und einsammeln'], ['☰', 'Menü']],
    names: {
      acker: 'Rübenacker', huette: 'Hütte', stand: 'Marktstand', brunnen: 'Brunnen', holz: 'Holzfäller',
      haus: 'Bauernhaus', laden: 'Krämerladen', hof: 'Gehöft', kaserne: 'Steuerstube', hoehle: 'Schatzhöhle', burg: 'Burg Puddlehold',
    },
    desc: {
      gold: 'Bringt Gold ins Lager.',
      folk: 'Mehr Dörfler: je +2 % Ertrag.',
      store: 'Größere Lager: +30 min je Stufe.',
      auto: 'Ein Eintreiber sammelt alle Lager ein, solange das Spiel offen ist.',
      mult: 'Die Burg verdoppelt jeden Ertrag.',
    },
  },
  en: {
    title: 'Idle Village', perSec: '/s', level: 'Level', build: 'Build', upgrade: 'Upgrade', collect: 'Collect',
    full: 'Full!', nothing: 'Store empty', notBuilt: 'Not built yet.', need: '{g} more gold needed. Collect gold at the turnip field.',
    yield: 'Yield', folk: 'Villagers', store: 'Store', every: 'every', bonus: 'Bonus', gold: 'Gold', buildings: 'Buildings',
    welcome: 'Welcome back!', away: 'You were away for {t}.', earned: 'Your stores gathered {g} gold.\nTap the buildings to collect it.',
    loading: 'Loading …', go: 'Let’s go', chest: 'Treasure chest! +{g}', built: '{n} built!', intro: 'Welcome to Puddlehold!',
    maxed: 'Top level', found: 'Found a new village', foundTitle: 'Found a new village?', foundNo: 'Keep playing', foundYes: 'Found it',
    foundBody: 'Gold, buildings and stores start over.\nStays for good: +25 % yield per founding.\nNow +{a} %, then +{b} %.',
    foundDone: 'Village {n} founded! Lasting bonus +{b} %', castleHint: 'The castle stands! You can found a new village.', founder: 'Lasting bonus',
    introBody: 'Tap buildings to collect gold.\nFaded buildings can be built.\nUpgrade them to grow the village.\nStores keep filling while you are away.',
    h: 'h', min: 'min', s: 's',
    menuSub: '{n} buildings · {f} villagers',
    keys: [['Click', 'Select building and collect'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Tap', 'Select building and collect'], ['☰', 'Menu']],
    names: {
      acker: 'Turnip field', huette: 'Hut', stand: 'Market stall', brunnen: 'Well', holz: 'Woodcutter',
      haus: 'Farmhouse', laden: 'General store', hof: 'Homestead', kaserne: 'Tax office', hoehle: 'Treasure cave', burg: 'Castle Puddlehold',
    },
    desc: {
      gold: 'Fills its store with gold.',
      folk: 'More villagers: +2 % yield each.',
      store: 'Bigger stores: +30 min per level.',
      auto: 'A collector empties all stores while the game is open.',
      mult: 'The castle doubles every yield.',
    },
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
  document.documentElement.lang = l;
  document.title = `Puddlehold: ${T.title}`;
  refresh(true); sys?.refresh(); menu?.refresh?.(); rotor?.refresh(); fillModal();
}
document.documentElement.lang = lang;
document.title = `Puddlehold: ${T.title}`;

// HerpDerp sprites: [anchorX, anchorY, supersampling] from client/assets/herpderp/manifest.json
const SPR = {
  barracks: [263, 395, 2], keep: [522, 656, 2], house_a: [132, 222, 2], house_b: [132, 238, 2], house_c: [131, 194, 2],
  shop: [195, 314, 2], stall: [102, 168, 2], well: [60, 136, 2], camp_tent: [67, 105, 1.3], cave: [220, 307, 2],
  vill1: [44, 105, 2], vill2: [41, 105, 2], vill3: [38, 95, 2], vill4: [27, 90, 2], vill5: [41, 101, 2], vill6: [45, 101, 2],
  hen: [25, 51, 2], coins: [31, 34, 2], chest: [37, 66, 2], pad_farm: [128, 176, 2],
  pine: [82, 244, 2], oak: [98, 210, 2], oak2: [110, 206, 2], bush: [56, 106, 2], bush2: [56, 92, 2], hedge: [67, 104, 2],
  rock: [66, 98, 2], boulder: [34, 45, 2], fence: [36, 59, 2], hay: [45, 78, 2], woodpile: [39, 52, 2], cart_hay: [56, 86, 2],
  barrels: [44, 64, 2], sacks: [39, 69, 2], crate: [30, 60, 2], statue: [35, 103, 2], brazier: [24, 76, 2],
  campfire_0: [34, 63, 2], campfire_1: [36, 66, 2], campfire_2: [35, 63, 2], campfire_3: [35, 55, 2],
  proj_coin_0: [14, 9, 2], proj_coin_1: [14, 8, 2], proj_coin_2: [14, 8, 2], proj_coin_3: [16, 9, 2],
  fx_levelup_0: [42, 61, 2], fx_levelup_1: [68, 86, 2], fx_levelup_2: [82, 91, 2], fx_levelup_3: [65, 85, 2],
  sheep_idle1: [38, 65, 2], sheep_walk1: [38, 66, 2], sheep_walk2: [36, 66, 2], sheep_walk3: [37, 66, 2], sheep_walk4: [36, 66, 2],
  goose_walk1: [34, 74, 2], goose_walk2: [32, 74, 2], goose_walk3: [34, 74, 2], goose_walk4: [33, 73, 2],
  goose_walk5: [34, 74, 2], goose_walk6: [33, 73, 2], goose_walk7: [33, 73, 2], goose_walk8: [33, 73, 2],
  peasant_walk1: [53, 114, 2], peasant_walk2: [53, 114, 2], peasant_walk3: [52, 116, 2], peasant_walk4: [53, 114, 2],
  peasant_walk5: [55, 114, 2], peasant_walk6: [53, 114, 2], peasant_walk7: [53, 114, 2], peasant_walk8: [53, 113, 2],
  tex_grass: [0, 0, 1], tex_lush: [0, 0, 1], tex_cobble: [0, 0, 1], tex_dirt: [0, 0, 1], tex_water: [0, 0, 1],
};
// The sprites come in sheets (scripts/make-phone-sheets.py): group a is the first picture, b the
// rest of the village (in the background), keep the castle (when it shows). `img` holds one
// canvas per sprite once its sheet is in; what is missing is not drawn, a building says "Loading".
// Any group that arrives redraws the detail card (its picture may have been waiting for it).
const sprites = createSprites(SHEETS, SPRITES, 'img/', () => { lastUi = ''; });
const img = sprites.img;
const loadGroup = (g) => sprites.load(g);
// the groups the first picture needs: the buildings built or shown as ghosts, their props and the walkers
function groupsNow() {
  const keys = ['tex_grass'];
  for (const b of BUILD) {
    const L = lv(b.id);
    if (!L && !ghosts().includes(b)) continue;
    keys.push(b.spr);
    if (L) for (const [need, k] of b.props || []) if (L >= need) keys.push(k);
  }
  if (folk() > 0) keys.push('vill1', 'peasant_walk1');
  if (lv('holz')) keys.push('campfire_0');
  return new Set(keys.map((k) => sprites.keyGroup(k)).filter(Boolean));
}

// --- iso ground (tile diamonds like Siege, 40 x 20 world units, plaza tile 0/0) ---
const TW = 40, TH = 20, PX = 200, PY = 360;
const isoX = (i, j) => PX + (i - j) * TW / 2, isoY = (i, j) => PY + (i + j) * TH / 2;
const hash = (i, j) => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
// Ground material per tile: cobbled square and castle path, two dirt roads, the puddle, lush patches.
// The puddle Puddlehold is named after, bottom left.
const POND = new Set(['4,11', '5,11', '3,12', '4,12', '5,12', '6,12', '4,13', '5,13', '6,13', '5,14']);
function matAt(i, j) {
  if (Math.abs(i) <= 1 && Math.abs(j) <= 1) return 'cobble';
  if (i <= -2 && i >= -6 && (j === i || j === i + 1)) return 'cobble';
  if (j === 0 || i === 0) return 'dirt';
  if (POND.has(`${i},${j}`)) return 'water';
  // soft meadow blobs instead of a checkerboard
  const n = Math.sin(i * 0.55 + 1) + Math.sin(j * 0.6 + 2) + Math.sin((i + j) * 0.3) + hash(i, j) * 0.8;
  return n > 1.7 ? 'lush' : 'grass';
}
// Tiles and the outer woods cover whatever the screen shows around the village (rebuilt on resize).
let TILES = [], WOODS = [];
const WOOD_KINDS = ['pine', 'pine', 'oak', 'oak2', 'pine', 'bush', 'bush2', 'rock'];
function buildSurroundings(x0, y0, x1, y1) {
  TILES = [];
  const u0 = Math.floor((x0 - PX) / (TW / 2)) - 2, u1 = Math.ceil((x1 - PX) / (TW / 2)) + 2;
  const v0 = Math.floor((y0 - PY) / (TH / 2)) - 3, v1 = Math.ceil((y1 - PY) / (TH / 2)) + 2;
  for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
    if ((u + v) & 1) continue;
    const i = (u + v) / 2, j = (v - u) / 2;
    TILES.push({ i, j, x: isoX(i, j), y: isoY(i, j), m: matAt(i, j) });
  }
  // a loose forest outside the village square, never on the roads
  WOODS = [];
  const G = 46;
  for (let gx = Math.floor(x0 / G) - 1; gx <= x1 / G + 1; gx++) for (let gy = Math.floor(y0 / G); gy <= y1 / G + 2; gy++) {
    const x = gx * G + hash(gx, gy + 7) * 30, y = gy * G + hash(gx + 3, gy) * 30;
    if (x > -20 && x < 420 && y > 110 && y < 640) continue;
    if (hash(gx * 3, gy * 5) > 0.6) continue;
    const i = ((x - PX) / (TW / 2) + (y - PY) / (TH / 2)) / 2, j = ((y - PY) / (TH / 2) - (x - PX) / (TW / 2)) / 2;
    if (Math.abs(i) < 1.6 || Math.abs(j) < 1.6) continue;
    const k = WOOD_KINDS[Math.floor(hash(gx + 11, gy - 5) * WOOD_KINDS.length)];
    WOODS.push([k, x, y, k === 'rock' ? 0.28 : 0.34 + hash(gx, gy) * 0.1]);
  }
}

// --- buildings ---
// Costs and yields are in rules.js (R.ECON); this is how each one looks and where it stands.
// x/y is the foot point in world units, sc the sprite scale; props appear at the given levels.
const LOOKS = [
  { id: 'acker', spr: 'pad_farm', x: 270, y: 470, sc: 0.6, props: [[3, 'hay', 48, -2, 0.4], [10, 'cart_hay', -50, 8, 0.38]] },
  { id: 'huette', spr: 'house_a', x: 115, y: 455, sc: 0.5, props: [[3, 'barrels', 40, 4, 0.34]] },
  { id: 'stand', spr: 'stall', x: 290, y: 390, sc: 0.58, props: [[5, 'sacks', 34, 6, 0.34], [15, 'crate', -36, 6, 0.36]] },
  { id: 'brunnen', spr: 'well', x: 200, y: 368, sc: 0.62 },
  { id: 'holz', spr: 'camp_tent', x: 205, y: 545, sc: 0.6, props: [[1, 'woodpile', 40, 4, 0.5], [5, 'woodpile', -42, 6, 0.45]] },
  { id: 'haus', spr: 'house_b', x: 95, y: 380, sc: 0.5, props: [[5, 'hedge', -40, 10, 0.36]] },
  { id: 'laden', spr: 'shop', x: 335, y: 335, sc: 0.44, props: [[5, 'barrels', 46, 8, 0.34]] },
  { id: 'hof', spr: 'house_c', x: 80, y: 305, sc: 0.52, props: [[5, 'hen', 36, 6, 0.34]] },
  { id: 'kaserne', spr: 'barracks', x: 320, y: 255, sc: 0.38, props: [[3, 'brazier', -58, 6, 0.36]] },
  { id: 'hoehle', spr: 'cave', x: 70, y: 235, sc: 0.32 },
  { id: 'burg', spr: 'keep', x: 200, y: 262, sc: 0.3, props: [[2, 'statue', -88, 30, 0.4], [3, 'statue', 88, 30, 0.4]] },
];
const BUILD = LOOKS.map((l) => ({ ...R.ECON_BY[l.id], ...l }));
const BY = Object.fromEntries(BUILD.map((b) => [b.id, b]));

// Props that frame the village (never interactive): a forest edge at the back, brush at the sides.
const DECOR = [
  ['pine', 10, 160, 0.4], ['oak', 45, 150, 0.36], ['pine', 120, 165, 0.38], ['oak2', 150, 140, 0.34], ['pine', 255, 150, 0.36],
  ['oak', 290, 165, 0.36], ['pine', 395, 165, 0.4], ['pine', 370, 140, 0.34], ['oak2', 20, 120, 0.36], ['pine', 210, 130, 0.32],
  ['pine', 10, 260, 0.36], ['bush', 390, 300, 0.36], ['oak', 395, 420, 0.4], ['bush2', 380, 520, 0.38], ['pine', 395, 600, 0.38],
  ['oak2', 10, 590, 0.4], ['bush', 25, 470, 0.34], ['rock', 150, 600, 0.3], ['boulder', 330, 600, 0.4], ['hedge', 250, 300, 0.3],
  ['bush2', 150, 300, 0.3], ['rock', 135, 505, 0.26], ['bush', 280, 580, 0.3], ['fence', 335, 490, 0.45], ['fence', 355, 480, 0.45],
  ['bush2', 110, 545, 0.3], ['rock', 40, 605, 0.28], ['boulder', 95, 590, 0.34], ['hedge', 30, 500, 0.3],
];
const FIRE = { x: 245, y: 560 };

const WORLD_W = 400, WORLD_H = 470, WORLD_Y0 = 150; // the part that must fit on screen
const lv = (id) => R.levelOf(state, id);
const costOf = (b) => R.costOf(b, lv(b.id));
const folk = () => R.folkOf(state);
const mult = () => R.multOf(state);
const prodAt = R.prodAt;
const prod = (b) => R.prodOf(state, b);
const totalProd = () => R.totalProd(state);
const cap = (b) => R.capOf(state, b);
const autoEvery = () => R.autoEvery(state);
const ghosts = () => R.ghostIds(state).map((id) => BY[id]);

// --- save ---
const KEY = 'ph.village.v2'; // v2: rebalanced costs and yields (2026-11-07)
let state = R.freshState();
function load() {
  try {
    // a damaged save starts a new village instead of breaking the page
    const s = R.cleanState(JSON.parse(localStorage.getItem(KEY)));
    if (s) state = s;
  } catch { /* first visit or blocked storage */ }
}
function save() {
  state.t = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
}

// --- number and time formatting ---
const fmt = (n) => R.fmtNum(n, lang);
function fmtTime(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return m ? `${h} ${T.h} ${m} ${T.min}` : `${h} ${T.h}`;
  if (m) return `${m} ${T.min}`;
  return `${Math.floor(sec)} ${T.s}`;
}

// --- sound: shared ph.audio settings, calm lounge music from Survivor, tiny synth blips ---
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...p })); } catch { /* blocked */ } };
const P0 = prefs();
const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
let ac = null, sfxBus = null, musicBus = null, lounge = null;
// +11 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 3.5;
function applyAudio() {
  if (!ac) return;
  const on = snd.muted ? 0 : snd.master;
  sfxBus.gain.value = on * snd.sfx * LOUD;
  musicBus.gain.value = on * snd.music * 0.5 * LOUD;
  if (snd.musicOn && !snd.muted && !document.hidden) lounge.start(); else lounge.stop();
  lounge.update?.();
}
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      sfxBus = ac.createGain(); sfxBus.connect(ac.destination);
      musicBus = ac.createGain(); musicBus.connect(ac.destination);
      lounge = new Lounge(ac, musicBus, 'calm');
    } catch { ac = null; return; }
  }
  if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume(); // iOS: 'interrupted' after a call or Siri
  applyAudio();
}
function setSnd(patch) { Object.assign(snd, patch); savePrefs(patch); applyAudio(); }
function tone(f0, f1, dur, type = 'square', vol = 0.06, delay = 0) {
  if (!ac) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur);
}
const sfx = {
  coin: () => { tone(1200, 1800, 0.06); tone(1600, 2400, 0.08, 'square', 0.05, 0.06); },
  build: () => { tone(180, 90, 0.15, 'sawtooth', 0.08); tone(523, 523, 0.1, 'square', 0.05, 0.12); tone(784, 784, 0.18, 'square', 0.05, 0.2); },
  chest: () => [660, 880, 1100, 1320].forEach((f, i) => tone(f, f * 1.01, 0.1, 'square', 0.05, i * 0.07)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
};

// --- canvas and camera ---
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
let W = 0, H = 0, DPR = 1, S = 1, OX = 0, OY = 0;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H); // HerpDerp v6 pixel budget
  // Setting a canvas size clears it, even to the same value. The status bar and the sheet change
  // height on many taps, and the ResizeObserver runs after this frame's draw but before paint:
  // the cleared canvas showed as a black flash. So resize only when the size really changes,
  // and draw again right away (below) for the new layout.
  const cw = Math.round(W * DPR), ch = Math.round(H * DPR);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const barBottom = $('vtop').getBoundingClientRect().bottom;
  $('banner').style.top = `${Math.round(barBottom + 8)}px`; // below the status bar, also when it wraps
  const top = barBottom - 8;
  const bottom = $('sheet').getBoundingClientRect().top + 6;
  S = Math.min(W / WORLD_W, (bottom - top) / WORLD_H, 2);
  OX = (W - WORLD_W * S) / 2; OY = top + (bottom - top - WORLD_H * S) / 2 - WORLD_Y0 * S;
  buildSurroundings(-OX / S, -OY / S, (W - OX) / S, (H - OY) / S);
  patterns = {};
  draw();
}
let patterns = {};
const pat = (k) => {
  if (!patterns[k] && img[k]) patterns[k] = cx.createPattern(img[k], 'repeat');
  return patterns[k];
};
const wx = (x) => OX + x * S, wy = (y) => OY + y * S;

// Sprites are 2x painted. The phone overview shows the whole village below Siege's zoom 1, so the
// v6 pixel-exact zoom steps cannot apply: each sprite is drawn from a copy shrunk once with the
// high-quality filter, 1:1 on device pixels. Sizes that change every frame (live) use the
// nearest halving instead, so no copy is made per frame.
const snap = (v) => Math.round(v * DPR) / DPR;
function sprite(key, x, y, sc = 1, flip = false, alpha = 1, live = false) {
  const im = img[key]; if (!im) { sprites.want(key); return; }
  const [ax, ay, ss] = SPR[key];
  const k = S * sc / ss, w = im.width * k, h = im.height * k;
  const a0 = cx.globalAlpha;
  cx.globalAlpha = alpha;
  if (live) {
    cx.save();
    cx.translate(wx(x), wy(y));
    if (flip) cx.scale(-1, 1);
    cx.drawImage(level(im, w * DPR), -ax * k, -ay * k, w, h);
    cx.restore();
  } else {
    const src = exact(im, w * DPR, h * DPR), dw = src === im ? w : src.width / DPR, dh = src === im ? h : src.height / DPR;
    const left = snap(flip ? wx(x) + ax * k : wx(x) - ax * k), top = snap(wy(y) - ay * k);
    if (flip) { cx.save(); cx.translate(left, top); cx.scale(-1, 1); cx.drawImage(src, 0, 0, dw, dh); cx.restore(); }
    else cx.drawImage(src, left, top, dw, dh);
  }
  cx.globalAlpha = a0;
}
// The box comes from the sprite's size, so a building whose sheet is still missing can be tapped.
function box(b) {
  const dim = sprites.size(b.spr); if (!dim) return null;
  const [ax, ay, ss] = SPR[b.spr], k = S * b.sc / ss;
  return { x: wx(b.x) - ax * k, y: wy(b.y) - ay * k, w: dim[0] * k, h: dim[1] * k };
}

// --- living things ---
const walkers = [];
const RNG = (a, b) => a + Math.random() * (b - a);
// Villagers keep to the roads and the square.
function spot() {
  const r = Math.random(), u = RNG(-7, 7), v = RNG(-0.35, 0.35);
  const [i, j] = r < 0.35 ? [u, v] : r < 0.7 ? [v, u] : [RNG(-1.3, 1.3), RNG(-1.3, 1.3)];
  return { x: isoX(i, j), y: isoY(i, j) + TH / 2 };
}
function syncWalkers() {
  const want = Math.min(14, folk() + 1);
  let have = walkers.filter((w) => w.k === 'folk').length;
  for (let i = walkers.length - 1; i >= 0 && have > want; i--) if (walkers[i].k === 'folk') { walkers.splice(i, 1); have--; }
  while (have < want) {
    const p = spot();
    walkers.push({ k: 'folk', skin: have === 0 ? 'peasant' : `vill${1 + (have % 6)}`, x: p.x, y: p.y, tx: p.x, ty: p.y, wait: RNG(0, 2), t: RNG(0, 9) });
    have++;
  }
}
function addAnimals() {
  const field = [230, 485, 330, 520];
  walkers.push({ k: 'sheep', x: 250, y: 500, tx: 250, ty: 500, wait: 1, t: 0, area: field });
  walkers.push({ k: 'sheep', x: 310, y: 510, tx: 310, ty: 510, wait: 3, t: 0, area: field });
  walkers.push({ k: 'hen', x: 60, y: 420, tx: 60, ty: 420, wait: 0, t: 0, area: [40, 400, 150, 480] });
  walkers.push({ k: 'hen', x: 130, y: 470, tx: 130, ty: 470, wait: 2, t: 0, area: [40, 400, 150, 480] });
  walkers.push({ k: 'goose', x: 330, y: 620, tx: 330, ty: 620, wait: 1, t: 0, area: [300, 600, 380, 630] });
}
function moveWalkers(dt) {
  for (const w of walkers) {
    w.t += dt;
    const dx = w.tx - w.x, dy = w.ty - w.y, d = Math.hypot(dx, dy);
    if (d < 1) {
      w.moving = false;
      w.wait -= dt;
      if (w.wait <= 0) {
        if (w.area) { w.tx = RNG(w.area[0], w.area[2]); w.ty = RNG(w.area[1], w.area[3]); } else { const p = spot(); w.tx = p.x; w.ty = p.y; }
        w.wait = RNG(1, 4);
      }
      continue;
    }
    const sp = (w.k === 'hen' ? 24 : w.k === 'folk' ? 16 : 10) * dt;
    w.moving = true; w.flip = dx < 0;
    const step = Math.min(sp, d);
    w.x += dx / d * step; w.y += dy / d * step;
    // walk frames by distance, not time (HerpDerp v6 stride): one cycle per 0.5 s at 16 units/s
    w.stride = ((w.stride || 0) + step / (16 * 0.5)) % 1;
  }
}
function drawWalker(w) {
  if (w.k === 'folk') {
    if (w.skin === 'peasant') {
      const f = w.moving ? 1 + Math.floor(w.stride * 8) % 8 : 1;
      sprite(`peasant_walk${f}`, w.x, w.y, 0.4, w.flip);
    } else {
      const hop = w.moving ? Math.abs(Math.sin(w.t * 9)) * 2 : 0;
      sprite(w.skin, w.x, w.y - hop, 0.46, w.flip);
    }
  } else if (w.k === 'sheep') {
    sprite(w.moving ? `sheep_walk${1 + Math.floor(w.t * 6) % 4}` : 'sheep_idle1', w.x, w.y, 0.32, w.flip);
  } else if (w.k === 'goose') {
    sprite(`goose_walk${w.moving ? 1 + Math.floor(w.t * 10) % 8 : 1}`, w.x, w.y, 0.3, w.flip);
  } else {
    const peck = !w.moving && Math.sin(w.t * 5) > 0.7 ? 1.5 : 0;
    sprite('hen', w.x, w.y + peck, 0.34, w.flip);
  }
}

// --- effects ---
let coinsFx = [], floaters = [], sparks = [], chest = null, chestIn = 40, autoT = 0, bannerT = 0;
function goldTarget() {
  const r = $('goldNum').previousElementSibling.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function payout(b, x, y) {
  const g = Math.floor(state.store[b.id] || 0);
  if (g < 1) return 0;
  state.gold += g; state.store[b.id] -= g;
  burstCoins(x, y, Math.min(8, 2 + Math.floor(Math.log10(g + 1) * 2)));
  floaters.push({ text: `+${fmt(g)}`, x, y: y - 10, t: 0, color: '#ffd43a' });
  return g;
}
function burstCoins(x, y, n) {
  const to = goldTarget();
  for (let i = 0; i < n; i++) coinsFx.push({ x0: x + RNG(-14, 14), y0: y + RNG(-10, 10), x1: to.x, y1: to.y, t: -i * 0.05, dur: RNG(0.5, 0.75) });
}
function banner(text) {
  const el = $('banner');
  el.textContent = text; el.classList.remove('hidden'); bannerT = 2.2;
}

// --- input ---
let selected = 'acker', paused = false, menuOpen = false, turned = false;
const syncPause = () => { paused = menuOpen || turned; };
// Tap test. The coin pile floats above its building, outside the sprite box, so piles go first
// (with a finger-sized area). Buildings are then tested on their painted pixels, front first:
// the sprite boxes overlap a lot, and a box test let a front building swallow taps meant for the
// one behind it.
const masks = {};
function opaqueAt(key, ix, iy) {
  const im = img[key]; if (!im) return true;
  let m = masks[key];
  if (!m) {
    try {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      m = masks[key] = { w: im.width, d: g.getImageData(0, 0, im.width, im.height).data };
    } catch { return true; }
  }
  const x = Math.floor(ix), y = Math.floor(iy);
  if (x < 0 || y < 0 || x >= m.w || y >= m.d.length / 4 / m.w) return false;
  return m.d[(y * m.w + x) * 4 + 3] > 40;
}
function hit(px, py) {
  const order = [...BUILD].sort((a, b) => b.y - a.y); // front first
  const tappable = order.filter((b) => lv(b.id) || ghosts().includes(b));
  const half = Math.max(22, 18 * S); // at least a 44 px target
  for (const b of tappable) {
    if (!lv(b.id) || (state.store[b.id] || 0) < 1) continue;
    const r = box(b); if (!r) continue;
    if (Math.abs(px - wx(b.x)) <= half && py >= r.y - half && py <= r.y + half) return b;
  }
  let near = null, nd = Infinity;
  for (const b of tappable) {
    const r = box(b);
    if (!r || px < r.x || px > r.x + r.w || py < r.y || py > r.y + r.h) continue;
    const [iw, ih] = sprites.size(b.spr);
    if (opaqueAt(b.spr, (px - r.x) / r.w * iw, (py - r.y) / r.h * ih)) return b;
    const d = Math.hypot(px - wx(b.x), py - (r.y + r.h * 0.6));
    if (d < nd) { nd = d; near = b; }
  }
  // A tap on a gap inside the sprite boxes still picks the closest building.
  return near;
}
cv.addEventListener('pointerdown', (e) => {
  audio();
  e.preventDefault();
  if (paused) return;
  const px = e.clientX, py = e.clientY;
  if (chest) {
    const cxp = wx(chest.x), cyp = wy(chest.y);
    if (Math.abs(px - cxp) < 26 * S && py > cyp - 36 * S && py < cyp + 8 * S) { openChest(); return; }
  }
  const b = hit(px, py);
  if (!b) return;
  selected = b.id;
  if (lv(b.id) && b.kind === 'gold') {
    const r = box(b);
    if (payout(b, px, r.y + r.h * 0.3)) sfx.coin();
  }
  refresh(true);
});
function openChest() {
  const g = Math.max(20, totalProd() * 60);
  state.gold += g;
  burstCoins(wx(chest.x), wy(chest.y) - 20, 10);
  sparks.push({ x: chest.x, y: chest.y, t: 0 });
  banner(T.chest.replace('{g}', fmt(g)));
  chest = null; chestIn = RNG(60, 120);
  sfx.chest(); refresh(true);
}
$('btnCollect').addEventListener('click', () => {
  audio();
  const b = BY[selected], r = box(b);
  if (r && payout(b, r.x + r.w / 2, r.y + r.h * 0.3)) sfx.coin();
  refresh(true);
});
$('btnBuy').addEventListener('click', () => {
  audio();
  const b = BY[selected], c = costOf(b);
  if (R.atMax(state, b)) return; // nothing left to improve
  // Stays tappable when too poor so the player learns why nothing happens.
  if (state.gold < c) { sfx.no(); banner(T.need.replace('{g}', fmt(Math.ceil(c - state.gold)))); return; }
  state.gold -= c;
  const first = !lv(b.id);
  state.lv[b.id] = lv(b.id) + 1;
  sparks.push({ x: b.x, y: b.y - 10, t: 0 });
  if (first) banner(b.id === 'burg' ? T.castleHint : T.built.replace('{n}', T.names[b.id]));
  sfx.build(); syncWalkers(); save(); refresh(true);
});
// One window for the first visit, the welcome back and the "found a new village" question.
// What it says is rebuilt from modalKind, so a language switch while it is open changes it too.
let modalKind = null, modalData = null;
const modalOpen = () => !$('modal').classList.contains('hidden');
function fillModal() {
  const kind = modalKind; if (!kind) return;
  let title, sub = '', body, ok = T.go, alt = '';
  if (kind === 'intro') { title = T.intro; body = T.introBody; }
  else if (kind === 'welcome') {
    title = T.welcome; sub = T.away.replace('{t}', fmtTime(modalData.away)); body = T.earned.replace('{g}', fmt(modalData.gained));
  } else {
    // the safe answer is the main button, so Space or Enter never starts over by accident
    const a = Math.round(R.FOUND_BONUS * 100 * R.foundedOf(state));
    title = T.foundTitle; ok = T.foundNo; alt = T.foundYes;
    body = T.foundBody.replace('{a}', a).replace('{b}', a + Math.round(R.FOUND_BONUS * 100));
  }
  $('modalTitle').textContent = title;
  $('modalSub').textContent = sub; $('modalSub').hidden = !sub;
  $('modalBody').textContent = body;
  $('modalOk').textContent = ok;
  $('modalAlt').textContent = alt; $('modalAlt').classList.toggle('hidden', !alt);
}
function showModal(kind, data = null) {
  modalKind = kind; modalData = data;
  fillModal();
  $('modal').classList.remove('hidden');
}
function closeModal() { $('modal').classList.add('hidden'); modalKind = null; }
$('modalOk').addEventListener('click', () => {
  audio();
  const kind = modalKind;
  closeModal();
  if (kind !== 'found') { state.intro = true; save(); }
});
$('modalAlt').addEventListener('click', () => {
  audio();
  if (modalKind !== 'found') return;
  closeModal();
  foundVillage();
});
// New village: gold, buildings and stores start over, the founding count (and its bonus) stays.
function foundVillage() {
  if (!R.canFound(state)) return;
  state = R.found(state);
  selected = 'acker'; chest = null; chestIn = RNG(60, 120); autoT = 0; coinsFx = []; floaters = [];
  syncWalkers(); save(); refresh(true);
  const n = R.foundedOf(state);
  banner(T.foundDone.replace('{n}', n + 1).replace('{b}', Math.round(R.FOUND_BONUS * 100 * n)));
  sfx.chest();
}
$('btnFound').addEventListener('click', () => { audio(); if (R.canFound(state)) showModal('found'); });

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => T.menuSub.replace('{n}', BUILD.filter((b) => lv(b.id)).length).replace('{f}', folk()),
  stats: () => [[T.gold, fmt(state.gold)], [`${T.yield}${T.perSec}`, fmt(totalProd())], [T.folk, folk()],
    R.foundedOf(state) ? [T.founder, `+${Math.round(R.FOUND_BONUS * 100 * R.foundedOf(state))} %`] : [T.buildings, BUILD.filter((b) => lv(b.id)).length]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true, // the village has no rounds, so there is no red button; the way home is a plain link
  scores: false,  // nothing here goes to the Chronik
  leave: () => ({}),
  onOpen: () => { menuOpen = true; syncPause(); },
  onClose: () => { menuOpen = false; syncPause(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});
// Phones held sideways: the village is too small to tap there, so ask for upright and stand still.
const rotor = rotateHint({ lang: () => lang, onChange: (on) => { turned = on; syncPause(); } });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    // an open menu closes itself on Esc and stops the event, unless a click inside it dropped the focus
    // (then the key lands here); an open menu is always closed first, never answered around
    e.preventDefault();
    if (menu.isOpen()) { menu.close(); return; }
    if (modalOpen()) { $('modalOk').click(); return; }
    menu.open();
  } else if ((e.code === 'Space' || e.code === 'Enter') && modalOpen() && !menu.isOpen()) {
    e.preventDefault();
    if (!e.repeat) $('modalOk').click(); // a held key must not click through the next window
  } else if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); }
  else if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); }
});

// --- bottom sheet ---
let lastUi = '';
function statLine(b) {
  const L = lv(b.id);
  switch (b.kind) {
    case 'gold': return `${T.yield} ${fmt(L ? prod(b) : 0)}${T.perSec} → ${fmt(prodAt(b, L + 1) * mult())}${T.perSec}`;
    case 'folk': return `${T.folk} ${folk()} → ${folk() + b.per}`;
    case 'store': return `${T.store} ${fmtTime(R.BASE_CAP + R.WELL_CAP * L)} → ${fmtTime(R.BASE_CAP + R.WELL_CAP * (L + 1))}`;
    case 'auto': return L ? (R.atMax(state, b) ? `${T.every} ${autoEvery()} ${T.s}` : `${T.every} ${autoEvery()} ${T.s} → ${Math.max(R.AUTO_MIN, autoEvery() - R.AUTO_STEP)} ${T.s}`) : `${T.every} ${R.AUTO_FIRST} ${T.s}`;
    case 'mult': return `${T.bonus} ×${2 ** L} → ×${2 ** (L + 1)}`;
    default: return '';
  }
}
// the picture in the detail card comes from the loaded sprite (no second request for the same file)
const icons = new Map();
function setIcon(key) {
  const el = $('selImg');
  if (!img[key]) { sprites.want(key); el.removeAttribute('src'); return; }
  if (!icons.has(key)) icons.set(key, img[key].toDataURL());
  el.src = icons.get(key);
}
function refresh(force = false) {
  const b = BY[selected], L = lv(b.id), c = costOf(b);
  const stored = Math.floor(state.store[b.id] || 0);
  $('goldNum').textContent = fmt(state.gold);
  $('rate').textContent = `+${fmt(totalProd())}${T.perSec}`;
  $('folkNum').textContent = folk();
  const ui = [lang, Math.floor(state.gold), selected, L, stored, c <= state.gold, folk(), state.founded].join('|');
  if (!force && ui === lastUi) return;
  lastUi = ui;
  setIcon(b.spr);
  $('selName').textContent = T.names[b.id];
  $('selDesc').textContent = L ? `${T.level} ${L} · ${T.desc[b.kind]}` : `${T.notBuilt} ${T.desc[b.kind]}`;
  $('selStat').textContent = statLine(b);
  const coll = $('btnCollect');
  coll.classList.toggle('hidden', !(L && b.kind === 'gold'));
  coll.disabled = stored < 1;
  coll.textContent = stored < 1 ? T.nothing : `${T.collect} ${fmt(stored)}`;
  const buy = $('btnBuy'), maxed = R.atMax(state, b);
  buy.disabled = maxed;
  buy.classList.toggle('poor', !maxed && state.gold < c);
  if (maxed) buy.replaceChildren(T.maxed);
  else {
    buy.replaceChildren(`${L ? T.upgrade : T.build} `);
    const coin = document.createElement('img'); coin.src = '../assets/herpderp/coins.png'; coin.alt = '';
    buy.append(coin, ` ${fmt(c)}`);
  }
  const fb = $('btnFound');
  fb.classList.toggle('hidden', !(b.id === 'burg' && R.canFound(state)));
  fb.textContent = T.found;
}

// --- update and draw ---
function update(dt) {
  for (const b of BUILD) {
    if (b.kind !== 'gold' || !lv(b.id)) continue;
    state.store[b.id] = Math.min(cap(b), (state.store[b.id] || 0) + prod(b) * dt);
  }
  if (lv('kaserne')) {
    autoT += dt;
    if (autoT >= autoEvery()) {
      autoT = 0;
      let any = false;
      for (const b of BUILD) {
        if (b.kind !== 'gold' || !lv(b.id)) continue;
        const r = box(b);
        if (r && payout(b, r.x + r.w / 2, r.y + r.h * 0.3)) any = true;
      }
      if (any) sfx.coin();
    }
  }
  if (!paused) {
    chestIn -= dt;
    if (!chest && chestIn <= 0) { const p = spot(); chest = { x: p.x, y: p.y, t: 0 }; }
    if (chest) { chest.t += dt; if (chest.t > 25) { chest = null; chestIn = RNG(60, 120); } }
    moveWalkers(dt);
  }
  for (const c of coinsFx) c.t += dt;
  coinsFx = coinsFx.filter((c) => c.t < c.dur);
  for (const f of floaters) f.t += dt;
  floaters = floaters.filter((f) => f.t < 1.2);
  for (const s of sparks) s.t += dt;
  sparks = sparks.filter((s) => s.t < 0.5);
  if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').classList.add('hidden');
}

// Iso ground: every tile is a diamond filled with its material's texture, anchored to the world
// so tiles of the same material join without seams (as in Siege).
function drawGround() {
  cx.save();
  cx.translate(OX, OY); cx.scale(S, S);
  // textures are 64 px tiles; half size keeps their pixels in step with the 2x sprites
  const half = new DOMMatrix().scale(0.5);
  const fillOf = (k) => { const p = pat(k); p?.setTransform?.(half); return p; };
  cx.fillStyle = fillOf('tex_grass') || '#4c8a2c';
  cx.fillRect(-OX / S, -OY / S, W / S, H / S);
  const seam = 0.6 / S; // a hair of overlap hides anti-aliased seams between diamonds
  for (const m of ['lush', 'dirt', 'cobble', 'water']) {
    const p = fillOf(`tex_${m}`); if (!p) continue;
    cx.beginPath();
    for (const t of TILES) {
      if (t.m !== m) continue;
      cx.moveTo(t.x, t.y - seam); cx.lineTo(t.x + TW / 2 + seam, t.y + TH / 2);
      cx.lineTo(t.x, t.y + TH + seam); cx.lineTo(t.x - TW / 2 - seam, t.y + TH / 2); cx.closePath();
    }
    cx.fillStyle = p;
    cx.fill();
  }
  cx.restore();
}

function draw() {
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  drawGround();
  const list = [];
  for (const d of WOODS) list.push({ y: d[2], f: () => sprite(d[0], d[1], d[2], d[3]) });
  for (const d of DECOR) list.push({ y: d[2], f: () => sprite(d[0], d[1], d[2], d[3]) });
  const g = ghosts();
  for (const b of BUILD) {
    const L = lv(b.id);
    if (!L && !g.includes(b)) continue;
    list.push({ y: b.y, f: () => drawBuilding(b) });
    if (L) for (const [need, k, ox, oy, sc] of b.props || []) if (L >= need) list.push({ y: b.y + oy, f: () => sprite(k, b.x + ox, b.y + oy, sc) });
  }
  if (lv('holz')) list.push({ y: FIRE.y, f: () => sprite(`campfire_${Math.floor(performance.now() / 120) % 4}`, FIRE.x, FIRE.y, 0.42) });
  for (const w of walkers) list.push({ y: w.y, f: () => drawWalker(w) });
  if (chest) list.push({ y: chest.y, f: () => sprite('chest', chest.x, chest.y - Math.abs(Math.sin(chest.t * 4)) * 4, 0.42) });
  list.sort((a, b) => a.y - b.y);
  for (const it of list) it.f();
  for (const b of BUILD) if (lv(b.id) && b.kind === 'gold') drawStore(b);
  for (const s of sparks) sprite(`fx_levelup_${Math.min(3, Math.floor(s.t / 0.125))}`, s.x, s.y, 0.8);
  for (const c of coinsFx) {
    if (c.t < 0) continue;
    const k = c.t / c.dur, e = k * k;
    const x = c.x0 + (c.x1 - c.x0) * e, y = c.y0 + (c.y1 - c.y0) * e - Math.sin(k * Math.PI) * 40;
    const im = img[`proj_coin_${Math.floor(c.t * 16) % 4}`];
    if (im) cx.drawImage(im, x - im.width / 2, y - im.height / 2, im.width, im.height);
  }
  for (const f of floaters) text(f.text, f.x, f.y - f.t * 40, f.color, 1 - f.t / 1.2);
}

function drawBuilding(b) {
  const L = lv(b.id);
  if (!img[b.spr]) {
    // the sheet is on its way: say so instead of leaving a hole
    sprites.want(b.spr);
    if (sprites.pending(b.spr)) text(T.loading, wx(b.x), wy(b.y) - 24 * S, '#fff6dc', 0.8);
    return;
  }
  if (!L) {
    sprite(b.spr, b.x, b.y, b.sc, false, 0.42);
    const r = box(b);
    if (r) {
      const ok = state.gold >= costOf(b);
      const ty = wy(b.y) - r.h * 0.55;
      sprite('coins', b.x - 16, (ty - OY) / S + 6, 0.7);
      text(fmt(costOf(b)), wx(b.x) - 2 * S, ty, ok ? '#9fd86a' : '#fff6dc', 1, 'left');
    }
    return;
  }
  const grow = 1 + Math.min(0.12, (L - 1) * 0.008);
  const pulse = selected === b.id ? 1 + Math.sin(performance.now() / 220) * 0.012 : 1;
  sprite(b.spr, b.x, b.y, b.sc * grow * pulse, false, 1, pulse !== 1);
}
function drawStore(b) {
  const s = state.store[b.id] || 0;
  if (s < 1) return;
  const full = s >= cap(b) - 0.01, k = s / cap(b);
  const r = box(b); if (!r) return;
  const bob = Math.sin(performance.now() / 300 + b.x) * 3;
  const x = b.x, y = (r.y - OY) / S + 6 + bob / S;
  sprite('coins', x, y, full ? 1.4 : 0.8 + 0.45 * k, false, 1, !full); // the pile grows as the store fills
  if (full) text(T.full, wx(x), wy(y) - 26 * S, '#ff9a6a', 0.75 + 0.25 * Math.sin(performance.now() / 150));
}

function text(s, x, y, color = '#fff', alpha = 1, align = 'center') {
  cx.globalAlpha = Math.max(0, alpha);
  cx.font = `700 15px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  cx.textAlign = align; cx.textBaseline = 'middle';
  cx.lineJoin = 'round'; cx.lineWidth = 4; cx.strokeStyle = '#2b1a0e';
  cx.strokeText(s, x, y); cx.fillStyle = color; cx.fillText(s, x, y);
  cx.globalAlpha = 1;
}

// --- start ---
load();
// settle() moves the clock to now, so a page that loads in a hidden tab does not pay the time twice (ID-02)
const { sec: away, gained } = R.settle(state, Date.now());
$('boot').textContent = T.loading;
// The start window waits for what the first picture shows (sheet a, more for a grown village) and
// the font, at most FIRST_MS: a slow line must not keep the player out; late sprites just pop in.
const FIRST_MS = 8000;
await Promise.race([
  Promise.all([...new Set(['a', ...groupsNow()])].map(loadGroup).concat(document.fonts.load("18.667px 'Jersey 10'").catch(() => {}))),
  new Promise((r) => setTimeout(r, FIRST_MS)),
]);
$('boot').remove();
syncWalkers(); addAnimals();
refresh(true);
resize();
const ro = new ResizeObserver(resize);
ro.observe($('sheet')); ro.observe($('vtop')); // the status bar may wrap to two lines on a narrow phone
if (!state.intro) showModal('intro');
else if (away > 60 && gained >= 1) showModal('welcome', { away, gained });

// The rest of the village (and the castle last) loads in the background; with "data saver" on
// only what the player needs right now is fetched (sprite() asks for it).
if (!saveData()) (async () => { for (const g of ['b', 'keep']) await loadGroup(g); })();

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { save(); applyAudio(); return; }
  // returning to the tab: count the time it was hidden like offline time (once, see settle)
  R.settle(state, Date.now());
  prev = performance.now();
  applyAudio();
});
// hidden tabs skip the save so the offline catch-up still sees the real gap
setInterval(() => { if (!document.hidden) save(); }, 5000);

let prev = performance.now(), uiT = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  update(dt);
  uiT += dt;
  if (uiT > 0.2) { uiT = 0; refresh(); }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// test hooks for headless checks, only on a local copy
if (testHooks()) {
  window.__village = {
    get state() { return state; }, BUILD, prod: totalProd, menu,
    age(sec) { state.t -= sec * 1000; return R.settle(state, Date.now()).gained; },
    give(g) { state.gold += g; refresh(true); },
    level(id, n) { state.lv[id] = n; syncWalkers(); refresh(true); },
    select(id) { selected = id; refresh(true); },
    sprites,
    screen(id) { const r = box(BY[id]); return r && { x: r.x + r.w / 2, y: r.y + r.h / 2 }; },
  };
}
