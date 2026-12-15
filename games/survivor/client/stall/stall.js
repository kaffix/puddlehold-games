// Stall-Merge: drop farm animals into a pen, two of a kind merge into the next bigger one.
// Solo, best score and the running round in localStorage. The rules and physics live in rules.js
// (no DOM, tested in Node); this file draws, plays sounds from the rules' events and handles input.
// Looks and HUD follow HerpDerp v6 and the shared Puddlehold menu like the other games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { phoneDpr, snapZoom, rotateHint, testHooks, DEVICE_ONLY } from '../js/phone.js';
import { sharp } from '../js/prescale.js';
import * as R from './rules.js';

const TEXT = {
  de: {
    title: 'Stall-Merge', best: 'Rekord', next: 'Als Nächstes',
    names: ['Küken', 'Henne', 'Gans', 'Ziege', 'Schaf', 'Schwein', 'Kuh', 'Ochse', 'Wutgans', 'Stalltroll'],
    newAnimal: 'Neu im Stall: {n}!', chain: 'Kette ×{n}', fest: 'Stallfest! +{p}',
    introTitle: 'Willkommen im Stall!',
    introBody: 'Zieh, um zu zielen, und lass los, damit das Tier fällt.\nZwei gleiche Tiere werden zum nächstgrößeren.\nBleib unter dem Wimpelseil, sonst ist der Stall voll.\n\nDer Bauer bestellt Tiere: Züchte sie durch Verschmelzen. Ein fallen gelassenes Tier zählt nicht. Das gibt Punkte und eine Heugabel.\nIm Korb parkst du ein Tier für später.\nMit der Heugabel bringst du ein Tier aus dem Stall.',
    order: 'Auftrag', left: 'noch {n}', orderDone: 'Auftrag erfüllt! +{p} und eine Heugabel', orderLost: 'Auftrag verpasst',
    basket: 'Korb', fork: 'Heugabel', forkHint: 'Tippe ein Tier an, um es wegzubringen', forkNone: 'Keine Heugabel. Erfülle Aufträge!',
    go: 'Los geht’s', overTitle: 'Der Stall ist voll!', gaveTitle: 'Aufgegeben', record: 'Neuer Rekord!',
    resumeTitle: 'Deine Runde wartet', resumeBody: 'Der Stall steht, wie du ihn verlassen hast.\nPunkte: {s}\nTiere im Stall: {n}',
    again: 'Nochmal', home: 'Alle Spiele', leaveFest: 'Der Stalltroll zieht weiter.',
    orders: 'Aufträge', score: 'Punkte', top: 'Größtes', topAnimal: 'Größtes Tier', count: 'Tiere im Stall', drops: 'Fallen gelassen',
    menuSub: '{n} Tiere im Stall', menuSub1: '1 Tier im Stall', leave: 'Aufgeben', leaveHint: 'Die Runde endet, deine Punkte zählen und der Rekord bleibt.',
    keys: [['← → Maus', 'Zielen'], ['Leertaste Klick', 'Fallen lassen'], ['C', 'Korb tauschen'], ['F', 'Heugabel'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Ziehen', 'Zielen'], ['Loslassen', 'Fallen lassen'], ['Korb', 'Tier parken oder tauschen'], ['Gabel', 'Tier wegbringen'], ['☰', 'Menü']],
  },
  en: {
    title: 'Barn Merge', best: 'Best', next: 'Next',
    names: ['Chick', 'Hen', 'Goose', 'Goat', 'Sheep', 'Pig', 'Cow', 'Ox', 'Furious goose', 'Barn troll'],
    newAnimal: 'New in the barn: {n}!', chain: 'Chain ×{n}', fest: 'Barn party! +{p}',
    introTitle: 'Welcome to the barn!',
    introBody: 'Drag to aim and let go to drop the animal.\nTwo of a kind become the next bigger one.\nStay below the pennant rope or the barn is full.\n\nThe farmer orders animals: breed them by merging. A dropped animal does not count. That earns points and a pitchfork.\nThe basket keeps one animal for later.\nThe pitchfork takes one animal out of the barn.',
    order: 'Order', left: '{n} left', orderDone: 'Order done! +{p} and a pitchfork', orderLost: 'Order missed',
    basket: 'Basket', fork: 'Pitchfork', forkHint: 'Tap an animal to take it away', forkNone: 'No pitchfork. Fill orders!',
    go: 'Let’s go', overTitle: 'The barn is full!', gaveTitle: 'Given up', record: 'New record!',
    resumeTitle: 'Your round is waiting', resumeBody: 'The barn is as you left it.\nScore: {s}\nAnimals in the barn: {n}',
    again: 'Again', home: 'All games', leaveFest: 'The barn troll moves on.',
    orders: 'Orders', score: 'Score', top: 'Biggest', topAnimal: 'Biggest animal', count: 'Animals in the barn', drops: 'Dropped',
    menuSub: '{n} animals in the barn', menuSub1: '1 animal in the barn', leave: 'Give up', leaveHint: 'The round ends, your score counts and the record stays.',
    keys: [['← → Mouse', 'Aim'], ['Space Click', 'Drop'], ['C', 'Swap basket'], ['F', 'Pitchfork'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag', 'Aim'], ['Let go', 'Drop'], ['Basket', 'Park or swap an animal'], ['Fork', 'Take an animal away'], ['☰', 'Menu']],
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
  applyLang();
  sys?.refresh(); menu?.refresh?.(); rotor?.refresh();
}
const $ = (id) => document.getElementById(id);

// --- the animals: HerpDerp idle frames, smallest first. Chick and cow are this game's own
// sprites (scripts/make-stall.py) because HerpDerp has neither. ---
const ANIMALS = [
  { frames: ['chick_1', 'chick_2'], fps: 2.5 },
  { frames: ['hen_idle1', 'hen_idle2'], fps: 3 },
  { frames: ['goose_idle1', 'goose_idle2', 'goose_idle3', 'goose_idle4'], fps: 5 },
  { frames: ['drop_goat', 'goat_2'], blink: 3.6 },
  { frames: ['sheep_idle1', 'sheep_idle2', 'sheep_idle3', 'sheep_idle4'], fps: 4 },
  { frames: ['pig_idle1', 'pig_idle2', 'pig_idle3', 'pig_idle4'], fps: 5 },
  { frames: ['cow', 'cow_2'], blink: 4.3 },
  { frames: ['oxram_idle1', 'oxram_idle2', 'oxram_idle3', 'oxram_idle4'], fps: 4 },
  { frames: ['angryGoose_idle1', 'angryGoose_idle2', 'angryGoose_idle3', 'angryGoose_idle4'], fps: 6 },
  { frames: ['cavetroll_idle1', 'cavetroll_idle2', 'cavetroll_idle3', 'cavetroll_idle4'], fps: 4 },
];
// Goat and cow rest on their first frame and blink with the second (own derived sprites, scripts/make-stall.py).
// Foot anchors [ax, ay] in file pixels, from client/assets/herpderp/manifest.json (own sprites: bottom centre).
const ANCHOR = {
  chick_1: [25, 51], chick_2: [25, 51], hen_idle1: [25, 51], hen_idle2: [24, 51],
  goose_idle1: [35, 72], goose_idle2: [33, 72], goose_idle3: [34, 72], goose_idle4: [35, 72],
  drop_goat: [38, 37], goat_2: [38, 37], sheep_idle1: [38, 65], sheep_idle2: [40, 67], sheep_idle3: [38, 66],
  sheep_idle4: [40, 66], pig_idle1: [57, 85], pig_idle2: [58, 86], pig_idle3: [62, 86],
  pig_idle4: [58, 86], cow: [69, 114], cow_2: [69, 114], oxram_idle1: [115, 134], oxram_idle2: [115, 134],
  oxram_idle3: [115, 134], oxram_idle4: [119, 134], angryGoose_idle1: [80, 174], angryGoose_idle2: [78, 176],
  angryGoose_idle3: [77, 173], angryGoose_idle4: [79, 167], cavetroll_idle1: [84, 163], cavetroll_idle2: [82, 162],
  cavetroll_idle3: [82, 162], cavetroll_idle4: [82, 162],
};
const OWN_ANIMALS = new Set(['chick_1', 'chick_2', 'cow', 'cow_2', 'goat_2']);
const imgPath = (k) => (OWN_ANIMALS.has(k) ? `sprites/${k}.png` : `../assets/herpderp/${k}.png`);
// UI icons: one trimmed square per animal from scripts/make-stall.py, so all slots match
const iconPath = (lv) => `sprites/icon_${lv}.png`;
const TOP = R.TOP, RADIUS = R.RADIUS;
const FX = ['fx_levelup_0', 'fx_levelup_1', 'fx_levelup_2', 'fx_levelup_3',
  'drop_dust_0', 'drop_dust_1', 'drop_dust_2', 'drop_dust_3', 'drop_dust_4', 'tex_grass', 'tex_hay',
  'hay', 'barrels', 'sacks', 'cart_hay', 'bush', 'bush2', 'woodpile', 'crate'];

// --- images: HerpDerp figures from ../assets/herpderp, own pen sprites from ./sprites ---
const img = {};
const OWN = ['barn', 'post', 'cap', 'floor', 'rail', 'trolley', 'rope', 'hook', 'warn', 'warn_hot', 'dot'];
const loadOne = (k, src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { img[k] = im; res(); };
  im.onerror = () => res();
  im.src = src;
});
const loadAll = () => Promise.all([
  ...ANIMALS.flatMap((a) => a.frames).concat(FX).map((k) => loadOne(k, imgPath(k))),
  ...OWN.map((k) => loadOne(k, `sprites/${k}.png`)),
]);

// --- world (units): pen inside x 22..318, floor at 450, pennant rope at 124 (rules.js) ---
const { WW, WH, PX0, PX1, FLOOR, LINE, RAIL } = R;
// Painted HerpDerp props around the pen (outside the play area, at native size): [key, x, foot y]
const DECOR = [
  ['bush2', -70, 70], ['barrels', -24, 92], ['hay', -52, 470], ['sacks', -18, 478], ['bush', -96, 300],
  ['woodpile', WW + 26, 90], ['bush', WW + 80, 60], ['cart_hay', WW + 52, 476], ['crate', WW + 20, 474], ['bush2', WW + 92, 320],
];

// --- save: the record, the largest animal ever bred and the running round (checked on load) ---
const KEY = 'ph.stall.v1';
let saved = R.cleanSaved(null);
try { saved = R.cleanSaved(JSON.parse(localStorage.getItem(KEY))); } catch { /* first visit or blocked storage */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };

// --- sound: shared ph.audio settings, Survivor's lounge music, small synth blips ---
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
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
const sfx = {
  drop: () => tone(320, 160, 0.08, 'triangle', 0.08),
  thud: (v) => tone(120, 60, 0.1, 'triangle', Math.min(0.1, 0.02 + v / 9000)),
  merge: (lv, chain) => {
    const f = 330 * 2 ** ((SCALE[lv] + Math.min(chain - 1, 5) * 2) / 12);
    tone(f, f * 1.5, 0.07, 'square', 0.05); tone(f * 1.5, f * 2, 0.1, 'square', 0.04, 0.06);
  },
  fest: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  newAnimal: () => [784, 988, 1175].forEach((f, i) => tone(f, f, 0.1, 'square', 0.04, 0.1 + i * 0.07)),
  warn: () => tone(880, 860, 0.06, 'square', 0.03),
  swap: () => { tone(500, 700, 0.06, 'triangle', 0.06); tone(700, 500, 0.06, 'triangle', 0.05, 0.06); },
  fork: () => { tone(300, 900, 0.12, 'sawtooth', 0.05); tone(900, 1200, 0.08, 'square', 0.04, 0.1); },
  order: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, f, 0.12, 'square', 0.05, i * 0.09)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
  over: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.2, 'sawtooth', 0.05, i * 0.16)),
};

// --- canvas and camera ---
const cv = $('game');
const cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, S = 1, P = 1, OX = 0, OY = 0;
let bgLayer = null, fgLayer = null;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H); // HerpDerp v6 pixel budget
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const top = $('topbar').getBoundingClientRect().bottom + 2;
  const bottom = $('bottom').getBoundingClientRect().top - 4;
  // HerpDerp v6: whole device pixels per world unit, so the pen's pixel art stays on a clean grid;
  // below 2 also 1.5 (snapZoom), so a small or ratio-2 phone does not drop to half size
  const fit = Math.min(cv.width / WW, (bottom - top) * DPR / WH);
  P = snapZoom(fit);
  S = P / DPR;
  OX = Math.round((W - WW * S) / 2 * DPR) / DPR;
  OY = Math.round((top + (bottom - top - WH * S) / 2) * DPR) / DPR;
  buildLayers();
}
const wx = (x) => OX + x * S, wy = (y) => OY + y * S;

// Own pixel sprites are 2x files of 1-unit art pixels: draw them crisp at S/2 per file pixel.
function tile(c, key, x, y, w, h) {
  const im = img[key]; if (!im) return;
  const tw = im.width / 2, th = im.height / 2;
  for (let ty = y; ty < y + h; ty += th) {
    for (let tx = x; tx < x + w; tx += tw) {
      const cw = Math.min(tw, x + w - tx), ch = Math.min(th, y + h - ty);
      c.drawImage(im, 0, 0, cw * 2, ch * 2, Math.round(wx(tx) * DPR), Math.round(wy(ty) * DPR), Math.round(cw * S * DPR), Math.round(ch * S * DPR));
    }
  }
}
function pixel(c, key, x, y, sc = 1) {
  const im = img[key]; if (!im) return;
  c.drawImage(im, wx(x) * DPR, wy(y) * DPR, im.width / 2 * S * sc * DPR, im.height / 2 * S * sc * DPR);
}
// HerpDerp v6 draws a sprite pixel on whole device pixels. qOf turns the wanted device pixels per
// file pixel into such a step (half, 1, 2, 3 ...): an enlargement is always whole (textures and effects).
// Only a shrink below 1 may stay smooth.
function qOf(kd, down = false) {
  if (kd < 0.75) return 0.5;
  if (kd < 1) return Math.abs(1 - kd) / kd <= 0.15 ? 1 : kd; // shrinking may stay smooth
  const r = Math.round(kd);
  if (Math.abs(r - kd) / kd <= 0.15) return r;
  return down ? Math.floor(kd) : r; // never a smooth or odd enlargement; textures round down so the tiles fit
}
// Figures, animals and decor keep their wanted size (v6 whole step when within 15 %, else exact);
// a size between whole steps is drawn sharp bilinear by blit (js/prescale.js), never a smooth enlargement.
function qFit(kd) {
  const q = kd < 0.75 ? 0.5 : Math.round(kd);
  return Math.abs(q - kd) / kd <= 0.15 ? q : kd;
}
const crisp = (q) => Number.isInteger(q);
// Draw image im with its foot (bottom centre) or centre at device pixel (dx, dy), q device px per file px.
// at: top-left offset in file px from (dx, dy), used to pin animation frames on one foot anchor.
function blit(c, im, dx, dy, q, { flip = false, center = false, at = null, anim = false } = {}) {
  const w = Math.round(im.width * q), h = Math.round(im.height * q);
  const x0 = Math.round(dx) + (at ? Math.round(at[0] * q) : -Math.round(w / 2));
  const y0 = Math.round(dy) + (at ? Math.round(at[1] * q) : center ? -Math.round(h / 2) : -h);
  // between whole steps: a copy made sharp once (or, while the size changes, the next whole step shrunk per frame)
  const src = crisp(q) || q < 1 ? im : sharp(im, w, h, anim), shrunk = q < 1 || (anim && src !== im);
  c.imageSmoothingEnabled = shrunk;
  c.imageSmoothingQuality = shrunk && q >= 1 ? 'high' : 'low';
  if (flip) {
    c.save(); c.translate(Math.round(dx) * 2, 0); c.scale(-1, 1);
    c.drawImage(src, x0, y0, w, h); c.restore();
  } else c.drawImage(src, x0, y0, w, h);
}
// Painted HerpDerp textures (64 px, one file pixel = half a world unit), tiled on the device grid.
function texture(c, key, x, y, w, h) {
  const im = img[key]; if (!im) return;
  const q = qOf(P / 2, true), step = im.width * q;
  const x0 = Math.round(wx(x) * DPR), y0 = Math.round(wy(y) * DPR), x1 = Math.round(wx(x + w) * DPR), y1 = Math.round(wy(y + h) * DPR);
  c.imageSmoothingEnabled = !crisp(q);
  for (let ty = y0; ty < y1; ty += step) for (let tx = x0; tx < x1; tx += step) {
    const cw = Math.min(step, x1 - tx), ch = Math.min(step, y1 - ty);
    c.drawImage(im, 0, 0, cw / q, ch / q, tx, ty, cw, ch);
  }
}
function buildLayers() {
  const mk = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; return c; };
  bgLayer = mk(); fgLayer = mk();
  const b = bgLayer.getContext('2d'), f = fgLayer.getContext('2d');
  // grass all around, reaching past the world box to the screen edges
  texture(b, 'tex_grass', -OX / S - 64, -OY / S - 64, W / S + 128, H / S + 128);
  b.imageSmoothingEnabled = false;
  tile(b, 'barn', PX0, LINE - 34, PX1 - PX0, FLOOR - LINE + 34);
  texture(b, 'tex_hay', PX0, FLOOR - 14, PX1 - PX0, 14);
  // painted props on the grass around the pen, native HerpDerp size (half a file pixel per unit)
  for (const [k, x, y] of DECOR) if (img[k]) blit(b, img[k], wx(x) * DPR, wy(y) * DPR, qFit(P / 2));
  b.imageSmoothingEnabled = false;
  // rail on two posts above the pen
  tile(b, 'post', 6, RAIL, 12, LINE - 34 - RAIL);
  tile(b, 'post', WW - 18, RAIL, 12, LINE - 34 - RAIL);
  tile(b, 'rail', 2, RAIL - 4, WW - 4, 8);
  // pen walls and floor go in front of the animals so overhanging sprites hide behind them
  f.imageSmoothingEnabled = false;
  tile(f, 'post', PX0 - 12, LINE - 34, 12, FLOOR - LINE + 34);
  tile(f, 'post', PX1, LINE - 34, 12, FLOOR - LINE + 34);
  pixel(f, 'cap', PX0 - 14, LINE - 40);
  pixel(f, 'cap', PX1 - 2, LINE - 40);
  tile(f, 'floor', PX0 - 14, FLOOR, PX1 - PX0 + 28, 12);
}

// --- game state: the rules own the barn, this file only adds what is on screen ---
const g = R.createGame();
let fx = [], floaters = [];
let started = false, menuOpen = false, turned = false, forkArmed = false, time = 0;
const modalOpen = () => !$('modal').classList.contains('hidden');
// the barn stands still behind a window, the menu, the turn-your-phone hint and before the first load
const isPaused = () => !started || menuOpen || turned || modalOpen();
function newRound() {
  R.reset(g);
  fx = []; floaters = []; forkArmed = false;
  saved.run = null;
  updateHud(true);
}

// What the rules report (merges, orders, the end ...) becomes sound, sparkles and banners.
function handle(ev) {
  switch (ev.k) {
    case 'drop': sfx.drop(); break;
    case 'thud': sfx.thud(ev.v); puff(ev.x, FLOOR, ev.r); break;
    case 'merge': {
      const y = ev.y - RADIUS[ev.lv] * 0.4;
      burst(ev.x, ev.y, RADIUS[ev.lv] * 2.2);
      floaters.push({ text: `+${ev.p}`, x: ev.x, y, t: 0 });
      if (ev.chain > 1) floaters.push({ text: T.chain.replace('{n}', ev.chain), x: ev.x, y: y - 16, t: -0.05, gold: true });
      sfx.merge(ev.lv, ev.chain);
      break;
    }
    case 'fest':
      burst(ev.x, ev.y, 160); burst(ev.x - 60, ev.y + 20, 100); burst(ev.x + 60, ev.y + 20, 100);
      floaters.push({ text: `+${ev.p}`, x: ev.x, y: ev.y, t: 0, big: true });
      banner(T.fest.replace('{p}', ev.p)); sfx.fest();
      break;
    case 'leave': burst(ev.x, ev.y, ev.r * 1.4); banner(T.leaveFest); break;
    case 'top':
      // the troll's own party announces it, a second banner would cover that
      if (ev.lv > saved.top) { saved.top = ev.lv; store(); if (ev.lv !== TOP) { banner(T.newAnimal.replace('{n}', T.names[ev.lv])); sfx.newAnimal(); } }
      break;
    case 'orderStep': floaters.push({ text: `${ev.have}/${ev.need}`, x: ev.x, y: ev.y - 30, t: 0.1, gold: true }); break;
    case 'order':
      banner(T.orderDone.replace('{p}', ev.p)); sfx.order();
      floaters.push({ text: `+${ev.p}`, x: ev.x, y: ev.y - 30, t: 0.1, big: true });
      break;
    case 'orderLost': banner(T.orderLost); sfx.no(); break;
    case 'swap': sfx.swap(); break;
    case 'fork': puff(ev.x, ev.y + ev.r * 0.6, ev.r); burst(ev.x, ev.y, ev.r * 1.6); sfx.fork(); break;
    case 'warn': sfx.warn(); break;
    case 'over': roundOver(ev.gaveUp); break;
  }
}
const flush = () => { for (const ev of R.takeEvents(g)) handle(ev); };
const largest = () => R.largest(g);

function swapBasket() {
  if (isPaused() || g.over) return;
  if (R.swapBasket(g)) { flush(); updateHud(); }
}
function toggleFork() {
  if (isPaused() || g.over) return;
  if (!g.forks) { banner(T.forkNone); sfx.no(); return; }
  forkArmed = !forkArmed;
  if (forkArmed) banner(T.forkHint);
  updateHud(true);
}
function useFork(wx0, wy0) {
  R.useFork(g, wx0, wy0);
  forkArmed = false;
  flush(); updateHud(true);
}
function drop() {
  if (isPaused() || g.over) return;
  if (R.drop(g)) { flush(); updateHud(); }
}

// --- effects: HerpDerp level-up sparkle and dust puffs ---
function burst(x, y, size) { fx.push({ kind: 'spark', x, y, size, t: 0 }); }
function puff(x, y, r) {
  if (fx.length > 40) return;
  fx.push({ kind: 'dust', x: x - r * 0.5, y, size: r, t: 0 }, { kind: 'dust', x: x + r * 0.5, y, size: r, t: 0.03, flip: true });
}
let bannerT = 0;
function banner(text) {
  const el = $('banner');
  el.textContent = text; el.classList.remove('hidden'); bannerT = 2.2;
}

// --- input: the first finger aims, other fingers are ignored ---
const toWorldX = (px) => (px - OX) / S;
let aimId = null, keyDir = 0;
cv.addEventListener('pointerdown', (e) => {
  audio(); e.preventDefault();
  if (isPaused() || g.over) return;
  if (forkArmed) { useFork(toWorldX(e.clientX), (e.clientY - OY) / S); return; }
  if (aimId !== null) return;
  aimId = e.pointerId; R.aim(g, toWorldX(e.clientX));
  cv.setPointerCapture?.(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (isPaused() || g.over) return;
  if (e.pointerId === aimId || (aimId === null && e.pointerType === 'mouse')) R.aim(g, toWorldX(e.clientX));
});
const release = (e) => {
  if (e.pointerId !== aimId) return;
  aimId = null;
  if (e.type === 'pointerup') { R.aim(g, toWorldX(e.clientX)); drop(); }
};
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);
cv.addEventListener('lostpointercapture', release);
let modalAt = 0; // a key still held from play must not answer a window that just opened
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    // an open menu closes itself on Esc; when a click inside it dropped the focus the key lands here
    e.preventDefault();
    if (menu.isOpen()) menu.close();
    else if (!modalOpen()) menu.open();
    return;
  }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (modalOpen()) {
    if ((e.code === 'Space' || e.code === 'Enter') && !menu.isOpen()) {
      e.preventDefault();
      if (!e.repeat && performance.now() - modalAt > 500) $('modalOk').click();
    }
    return;
  }
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keyDir = -1;
  else if (e.code === 'ArrowRight' || e.code === 'KeyD') keyDir = 1;
  else if (e.code === 'KeyC' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { audio(); swapBasket(); }
  else if (e.code === 'KeyF') { audio(); toggleFork(); }
  else if (e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Enter') {
    audio(); e.preventDefault();
    if (!e.repeat) drop();
  }
});
window.addEventListener('keyup', (e) => {
  if ((e.code === 'ArrowLeft' || e.code === 'KeyA') && keyDir < 0) keyDir = 0;
  if ((e.code === 'ArrowRight' || e.code === 'KeyD') && keyDir > 0) keyDir = 0;
});
window.addEventListener('blur', () => { keyDir = 0; aimId = null; });

// --- HUD ---
function ladder() {
  $('ladder').innerHTML = ANIMALS.map((a, i) => `<span class="slot w" data-lv="${i}"><img src="${iconPath(i)}" alt=""></span>`).join('');
}
let lastHud = '';
function updateHud(force = false) {
  const order = g.order;
  const key = `${g.score}|${g.next}|${g.runTop}|${saved.top}|${lang}|${g.basket}|${g.swapped}|${g.forks}|${forkArmed}|${order?.lv}|${order?.have}|${order?.left}`;
  if (!force && key === lastHud) return;
  lastHud = key;
  $('scoreNum').textContent = g.score;
  $('nextImg').src = iconPath(g.next);
  $('nextImg').alt = T.names[g.next];
  if (order) {
    $('orderImg').src = iconPath(order.lv);
    $('orderImg').alt = T.names[order.lv];
    $('orderNum').textContent = `${order.have}/${order.need}`;
    $('orderLeft').textContent = T.left.replace('{n}', order.left);
    $('orderSlot').classList.toggle('ready', order.left <= 4);
  }
  $('basketImg').classList.toggle('hidden', g.basket < 0);
  if (g.basket >= 0) { $('basketImg').src = iconPath(g.basket); $('basketImg').alt = T.names[g.basket]; }
  $('btnBasket').classList.toggle('off', g.swapped);
  $('forkNum').textContent = g.forks;
  $('btnFork').classList.toggle('off', !g.forks);
  $('btnFork').classList.toggle('evo', forkArmed);
  for (const el of $('ladder').children) {
    const lv = +el.dataset.lv;
    el.classList.toggle('seen', lv <= Math.max(saved.top, 4));
    el.classList.toggle('evo', lv === g.runTop);
    el.title = lv <= Math.max(saved.top, 4) ? T.names[lv] : '?';
  }
}
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  $('nextLbl').textContent = T.next;
  $('orderLbl').textContent = T.order;
  $('btnBasket').title = T.basket; $('btnBasket').setAttribute('aria-label', T.basket);
  $('btnFork').title = T.fork; $('btnFork').setAttribute('aria-label', T.fork);
  fillModal();
  updateHud(true);
}

// One window for the first visit, a round that is waiting and the end of a round. What it says is
// rebuilt from modalKind, so a language switch while it is open changes it too (X-13).
let modalKind = null, modalData = null, onModalOk = null;
function fillModal() {
  const kind = modalKind; if (!kind) return;
  const card = $('modalCard');
  let title, sub = '', how = '', ok = T.go;
  card.hidden = true;
  if (kind === 'intro') { title = T.introTitle; how = T.introBody; }
  else if (kind === 'resume') { title = T.resumeTitle; how = T.resumeBody.replace('{s}', modalData.score).replace('{n}', modalData.n); }
  else {
    // the end: one title for a full barn, another for giving up; the record gets a line of its own
    const d = modalData;
    title = d.gaveUp ? T.gaveTitle : T.overTitle; sub = d.record ? T.record : ''; ok = T.again;
    card.hidden = false; card.replaceChildren();
    const row = (l, v) => {
      const r = document.createElement('div'); r.className = 'row';
      const a = document.createElement('span'), b = document.createElement('b');
      a.textContent = l; b.textContent = v; r.append(a, b); card.append(r);
    };
    row(T.score, d.score); row(T.best, d.best); row(T.topAnimal, T.names[d.top]);
    // the record lives in this browser only (X-14)
    const dev = document.createElement('p'); dev.className = 'hdev'; dev.textContent = DEVICE_ONLY[lang]; card.append(dev);
  }
  $('modalTitle').textContent = title;
  $('modalSub').textContent = sub; $('modalSub').hidden = !sub;
  $('modalHow').textContent = how; $('modalHow').hidden = !how;
  $('modalOk').textContent = ok;
  $('modalHome').textContent = T.home; $('modalHome').classList.toggle('hidden', kind !== 'over');
}
function showModal(kind, data, onOk) {
  modalKind = kind; modalData = data; onModalOk = onOk;
  aimId = null; keyDir = 0;
  fillModal();
  modalAt = performance.now();
  $('modal').classList.remove('hidden');
}
$('modalOk').addEventListener('click', () => {
  audio();
  $('modal').classList.add('hidden');
  modalKind = null;
  onModalOk?.();
});
$('modalHome').addEventListener('click', () => { location.href = 'https://puddlehold.com/'; });
// The round is over (barn full or given up): the record, the saved round and the window with the result.
function roundOver(gaveUp) {
  const record = g.score > saved.best;
  if (record) saved.best = g.score;
  saved.run = null; store(); sfx.over();
  const data = { score: g.score, best: saved.best, top: largest(), record: record && g.score > 0, gaveUp };
  setTimeout(() => showModal('over', data, newRound), gaveUp ? 500 : 900);
}
// The running round survives a closed or reloaded tab (SM-09).
function saveRun() {
  if (!started || g.over || !g.drops) return; // an untouched barn is not worth coming back to
  saved.run = R.snapshot(g); store();
}

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => (g.bodies.length === 1 ? T.menuSub1 : T.menuSub.replace('{n}', g.bodies.length)),
  stats: () => [[T.score, g.score], [T.best, Math.max(saved.best, g.score)], [T.top, T.names[largest()]], [T.orders, g.orders]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true, // the way home is a plain link; the red button only gives up a running round
  scores: false,  // the record stays on this device
  leave: () => (started && !g.over && !modalOpen() ? { label: T.leave, hint: T.leaveHint } : {}),
  onLeave: () => { R.giveUp(g); flush(); },
  onOpen: () => { menuOpen = true; aimId = null; },
  onClose: () => { menuOpen = false; },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});
// Phones held sideways: the barn is too small to play there, so ask for upright and stand still.
const rotor = rotateHint({ lang: () => lang, onChange: (on) => { turned = on; aimId = null; } });
document.addEventListener('visibilitychange', () => {
  applyAudio();
  if (!document.hidden) return;
  saveRun();
  if (started && !g.over && !menu.isOpen() && !modalOpen()) menu.open();
});
window.addEventListener('pagehide', saveRun);

// --- drawing ---
function frameOf(b) {
  const a = ANIMALS[b.lv], t = time + b.seed;
  // blinkers keep their eyes open and close them for a moment every few seconds
  if (a.blink) return a.frames[t % a.blink < 0.16 ? 1 : 0];
  return a.frames[Math.floor(t * a.fps) % a.frames.length];
}
// Fit each animal to its circle (between width and area fit so long animals like the ox cart do
// not dwarf their neighbours), then snap to whole device pixels per sprite pixel (v6). No rotation
// or squash, which would smear the pixels; landing and merging show as a small hop instead.
function animal(lv, key, x, y, opts = {}) {
  const im = img[key], base = img[ANIMALS[lv].frames[0]]; if (!im || !base) return;
  const r = RADIUS[lv];
  // size from the first frame so every frame shares one scale
  const span = (Math.max(base.width, base.height) + Math.sqrt(base.width * base.height)) / 2;
  const kd = (2 * r * 1.06 / span) * P;
  const pop = opts.scale ?? 1;
  const q = pop === 1 ? qFit(kd) : kd * pop; // a pop changes the size every frame
  // feet on the bottom of the circle, a little sunk in so the pile looks packed
  const hop = Math.round((opts.hop ?? 0) * P);
  cx.save();
  cx.setTransform(1, 0, 0, 1, 0, 0);
  // place this frame's foot anchor where the first frame's anchor sits, so idle frames do not jitter
  const a = ANCHOR[key], a1 = ANCHOR[ANIMALS[lv].frames[0]];
  const at = a && a1 ? [a1[0] - base.width / 2 - a[0], a1[1] - base.height - a[1]] : null;
  blit(cx, im, wx(x) * DPR, wy(y + r) * DPR + r * 0.12 * P - hop, q, { flip: opts.flip, at, anim: pop !== 1 });
  cx.restore();
}
function drawHook() {
  const lv = g.cur, x = Math.round(R.clampHook(g, g.hookX, lv));
  const hy = R.holdY(g, lv) - RADIUS[lv] - 6;
  cx.imageSmoothingEnabled = false;
  const tw = img.trolley ? img.trolley.width / 2 : 16;
  cx.drawImage(img.trolley, wx(x - tw / 2), wy(RAIL - 2), tw * S, (img.trolley.height / 2) * S);
  // rope from the trolley down to the hook
  const ry0 = RAIL + 6, ry1 = hy - 2;
  for (let y = ry0; y < ry1; y += 4) cx.drawImage(img.rope, 0, 0, 8, Math.min(4, ry1 - y) * 2, wx(x - 2), wy(y), 4 * S, Math.min(4, ry1 - y) * S);
  cx.drawImage(img.hook, wx(x - 6), wy(hy - 4), 12 * S, 12 * S);
  // aim guide down to the floor
  if (g.holdIn <= 0 && !g.over) {
    for (let y = LINE + 8; y < FLOOR - 6; y += 14) cx.drawImage(img.dot, wx(x - 2), wy(y), 4 * S, 4 * S);
  }
  cx.imageSmoothingEnabled = true;
  if (g.holdIn <= 0 && !g.over) {
    const a = ANIMALS[lv];
    animal(lv, a.blink ? a.frames[0] : a.frames[Math.floor(time * a.fps) % a.frames.length], x, R.holdY(g, lv) - RADIUS[lv]);
  }
}
function drawLine() {
  const hot = g.warnT > 0.25 && Math.floor(time * 6) % 2 === 0;
  const key = hot ? 'warn_hot' : 'warn', im = img[key]; if (!im) return;
  cx.imageSmoothingEnabled = false;
  for (let x = PX0; x < PX1; x += 16) {
    const w = Math.min(16, PX1 - x);
    cx.drawImage(im, 0, 0, w * 2, im.height, wx(x), wy(LINE - 2), w * S, im.height / 2 * S);
  }
  cx.imageSmoothingEnabled = true;
}
function drawFx(dt) {
  for (const f of fx) {
    f.t += dt;
    if (f.t < 0) continue;
    if (f.kind === 'spark') {
      const i = Math.min(3, Math.floor(f.t / 0.07)), im = img[`fx_levelup_${i}`];
      if (!im) continue;
      cx.globalAlpha = Math.max(0, 1 - f.t / 0.32);
      cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
      blit(cx, im, wx(f.x) * DPR, wy(f.y) * DPR, qOf(f.size / im.width * P), { center: true });
      cx.restore();
    } else {
      const i = Math.min(4, Math.floor(f.t / 0.06)), im = img[`drop_dust_${i}`];
      if (!im) continue;
      cx.globalAlpha = Math.max(0, 1 - f.t / 0.3);
      cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
      blit(cx, im, wx(f.x) * DPR, wy(f.y) * DPR, qOf(f.size / im.width * 1.4 * P), { flip: f.flip });
      cx.restore();
    }
  }
  cx.globalAlpha = 1;
  fx = fx.filter((f) => f.t < 0.34);
}
function drawFloaters(dt) {
  cx.textAlign = 'center';
  for (const f of floaters) {
    f.t += dt;
    if (f.t < 0) continue;
    const px = f.big ? 2 * 56 / 3 : 56 / 3;
    cx.font = `700 ${Math.round((px) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    const a = Math.max(0, 1 - f.t / 1.1), y = wy(f.y - f.t * 40);
    cx.globalAlpha = a;
    cx.lineWidth = 3; cx.strokeStyle = '#2b1a0e';
    cx.strokeText(f.text, wx(f.x), y);
    cx.fillStyle = f.gold || f.big ? '#ffd43a' : '#fff6dc';
    cx.fillText(f.text, wx(f.x), y);
  }
  cx.globalAlpha = 1;
  floaters = floaters.filter((f) => f.t < 1.1);
}
function draw(dt) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (bgLayer) cx.drawImage(bgLayer, 0, 0);
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.imageSmoothingEnabled = true;
  drawLine();
  for (const b of g.bodies) {
    b.sq = Math.max(0, b.sq - dt * 5);
    b.pop = Math.min(1, b.pop + dt * 7);
    const pop = b.pop < 1 ? 0.7 + 0.45 * Math.sin(b.pop * Math.PI * 0.75) : 1;
    animal(b.lv, frameOf(b), b.x, b.y - b.r, { scale: pop, flip: b.flip, hop: b.sq * 3 });
  }
  drawFx(dt);
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (fgLayer) cx.drawImage(fgLayer, 0, 0);
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawHook();
  drawFloaters(dt);
}

// --- loop ---
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  const paused = isPaused();
  if (!paused && !g.over) {
    if (keyDir) R.aim(g, g.hookX + keyDir * 260 * dt); else R.aim(g, g.hookX); // the held animal may have changed size
    R.step(g, dt);
    flush();
    updateHud();
  } else {
    g.acc = 0;
  }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
  draw(paused ? 0 : dt);
  requestAnimationFrame(frame);
}

$('btnBasket').addEventListener('click', () => { audio(); swapBasket(); });
$('btnFork').addEventListener('click', () => { audio(); toggleFork(); });

// Test hooks for Playwright checks, only on a local copy.
if (testHooks()) {
  window.__stall = {
    g, R, saved, handle, flush, newRound, roundOver,
    swap: () => swapBasket(), fork: (x, y) => { g.forks = Math.max(g.forks, 1); forkArmed = true; useFork(x, y); },
    get order() { return g.order; }, get basket() { return g.basket; }, get cur() { return g.cur; },
    get bodies() { return g.bodies; }, get score() { return g.score; }, get over() { return g.over; },
    get zoom() { return P; }, get paused() { return isPaused(); },
    drop: (x) => { if (x != null) R.aim(g, x); drop(); }, set: (lv, nx) => { g.cur = lv; if (nx != null) g.next = nx; }, RADIUS, LINE, FLOOR,
  };
}

ladder();
applyLang();
// a round left running in a closed or reloaded tab comes back (rules.js checked what was saved)
const waiting = saved.run;
newRound();
if (waiting) { R.restore(g, waiting); updateHud(true); }
window.addEventListener('resize', resize);
await loadAll();
resize();
started = true;
if (!saved.intro) showModal('intro', null, () => { saved.intro = true; store(); });
else if (waiting) showModal('resume', { score: g.score, n: g.bodies.length });
requestAnimationFrame(frame);
