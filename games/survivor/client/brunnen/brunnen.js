// Brunnengräber: dig the village well down to the water vein. Each shift lasts as long as the
// Puste does; finds go into the basket and are sold at the surface, where the workshop sells
// better tools. Rules live in rules.js (pure, also run by the bot balancer and the tests).
// Looks and HUD follow HerpDerp v6 and the shared Puddlehold menu like the other games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { buzz, vibration, testHooks, DEVICE_ONLY } from '../js/phone.js';
import {
  COLS, START_X, LAYERS, goalOf, wellReward, nextWell, layerOf, UPGRADES, UPGRADE_LIST, MAX_LEVEL, upgradeCost, stat, T as K,
  createGame, startShift, act, tick, endShift, buy, canBuy, kindAt, findAt, hpAt, fullHp, isSeen,
  serialize, deserialize, settleOpenShift,
} from './rules.js';

const TEXT = {
  de: {
    title: 'Brunnengräber', m: 'm',
    layers: ['Mutterboden', 'Lehm', 'Sandstein', 'Schiefer', 'Granit', 'Tropfsteinhöhle', 'Ruinen', 'Glutgestein'],
    finds: { beutel: 'Münzen', hammer: 'Opas Hammer', kupfer: 'Kupfererz', silber: 'Silbererz', gold: 'Golderz', gem_1: 'Blauer Kristall', gem_2: 'Grüner Kristall', gem_3: 'Roter Kristall', gem_4: 'Sonnenstein', truhe: 'Schatztruhe', ente: 'Badeente', hufeisen: 'Hufeisen', kerze: 'Kirchenkerze', kochtopf: 'Alter Kochtopf', gral: 'Heiliger Gral', glutstein: 'Glutstein' },
    village: ['ein Marktstand und Hühner', 'ein neues Haus und Schafe', 'eine Statue und ein Mönch', 'ein Fachwerkhaus und ein Schwein', 'ein Laden und ein Barde', 'ein Heuwagen und eine Gans', 'Hildegard kommt zu Besuch'],
    ups: { tool: 'Spitzhacke', puste: 'Brotzeit', kiepe: 'Kiepe', lamp: 'Laterne' },
    upFx: { tool: 'Kraft {a} → {b}', puste: 'Puste {a} → {b}', kiepe: 'Platz {a} → {b}', lamp: 'Licht {a} → {b}' },
    upMax: { tool: 'Kraft {a}', puste: 'Puste {a}', kiepe: 'Platz {a}', lamp: 'Licht {a}' },
    shop: 'Werkstatt', shopSub: '{w}. Brunnen · {d} m tief · Wasser bei {g} m',
    howto: 'Halte den Finger neben, unter oder über den Bauern, dann gräbt er dorthin. Jeder Hieb kostet Puste, Klettern auch.\nFunde kommen in die Kiepe und werden oben verkauft. Für jeden neuen Meter zahlt das Dorf Lohn.\nZieh rechtzeitig am Seil: Wer aus der Puste kommt, verliert die halbe Kiepe.',
    down: 'Runter!', up: 'Hoch', wage: 'Lohn für {n} m', lost: 'Verloren: {n}', nothing: 'Nichts gefunden.',
    full: 'Kiepe voll! Der Fund bleibt liegen.', loading: 'Lädt …', hard: 'Zu hart! Spitzhacke Stufe {n} nötig', newLayer: '{l}!', newLayerRock: '{l}! Fels braucht Spitzhacke Stufe {n}',
    tired: 'Aus der Puste! Die halbe Kiepe fällt raus.', bonk: 'Autsch! Ein Findling.', low: 'Puste wird knapp',
    puste: 'Puste', welcome: 'Willkommen zurück!', resumed: 'Willkommen zurück! Das Seil hat dich hochgezogen.',
    winTitle: 'Wasser!', winSub: 'Das Dorf hat wieder Wasser und zahlt {r} Taler Belohnung.', winVillage: 'Neu im Dorf: {v}.',
    winNext: 'Das Nachbardorf braucht auch Wasser: {g} m tief, härterer Boden, wertvollere Funde.', winNextLayer: 'Unten wartet eine neue Schicht: {l}.',
    shifts: 'Schichten', findsLbl: 'Funde', earned: 'Taler',
    book: 'Brunnenbuch', bookRow: '{w}. Brunnen · {g} m', bookShifts: ['1 Schicht', '{s} Schichten'], newWell: 'Weiter!', emptyBook: 'Noch kein Brunnen fertig.',
    depth: 'Tiefe', record: 'Rekord', shift: 'Schicht', coins: 'Taler',
    menuSub: 'Schicht {s} · {d} m', menuSubTop: 'In der Werkstatt · {d} m',
    leaveShift: 'Aufgeben', leaveShiftHint: 'Die Schicht endet, das Seil zieht dich hoch. Kiepe und Lohn werden bezahlt, der Brunnen bleibt.',
    keys: [['← → ↓ ↑', 'Graben, gehen, klettern'], ['Leertaste', 'Hoch / Runter'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Halten', 'Graben in die Richtung'], ['Seil', 'Hochziehen lassen'], ['☰', 'Menü']],
  },
  en: {
    title: 'Well Digger', m: 'm',
    layers: ['Topsoil', 'Clay', 'Sandstone', 'Slate', 'Granite', 'Dripstone cave', 'Ruins', 'Ember rock'],
    finds: { beutel: 'Coins', hammer: 'Grandpa\'s hammer', kupfer: 'Copper ore', silber: 'Silver ore', gold: 'Gold ore', gem_1: 'Blue crystal', gem_2: 'Green crystal', gem_3: 'Red crystal', gem_4: 'Sunstone', truhe: 'Treasure chest', ente: 'Rubber duck', hufeisen: 'Horseshoe', kerze: 'Church candle', kochtopf: 'Old cooking pot', gral: 'Holy Grail', glutstein: 'Ember stone' },
    village: ['a market stall and hens', 'a new house and sheep', 'a statue and a monk', 'a timber house and a pig', 'a shop and a bard', 'a hay cart and a goose', 'Hildegard comes to visit'],
    ups: { tool: 'Pickaxe', puste: 'Snack', kiepe: 'Basket', lamp: 'Lantern' },
    upFx: { tool: 'Power {a} → {b}', puste: 'Stamina {a} → {b}', kiepe: 'Room {a} → {b}', lamp: 'Light {a} → {b}' },
    upMax: { tool: 'Power {a}', puste: 'Stamina {a}', kiepe: 'Room {a}', lamp: 'Light {a}' },
    shop: 'Workshop', shopSub: 'Well {w} · {d} m deep · water at {g} m',
    howto: 'Hold your finger beside, below or above the farmer and he digs that way. Every swing costs stamina, so does climbing.\nFinds go into the basket and are sold up top. The village pays for every new metre.\nPull the rope in time: run out of stamina and half the basket is lost.',
    down: 'Down!', up: 'Up', wage: 'Pay for {n} m', lost: 'Lost: {n}', nothing: 'Nothing found.',
    full: 'Basket full! The find stays put.', loading: 'Loading …', hard: 'Too hard! Pickaxe level {n} needed', newLayer: '{l}!', newLayerRock: '{l}! Rock needs pickaxe level {n}',
    tired: 'Out of stamina! Half the basket falls out.', bonk: 'Ouch! A boulder.', low: 'Stamina running low',
    puste: 'Stamina', welcome: 'Welcome back!', resumed: 'Welcome back! The rope pulled you up.',
    winTitle: 'Water!', winSub: 'The village has water again and pays a reward of {r} coins.', winVillage: 'New in the village: {v}.',
    winNext: 'The next village needs water too: {g} m deep, harder ground, richer finds.', winNextLayer: 'A new layer waits below: {l}.',
    shifts: 'Shifts', findsLbl: 'Finds', earned: 'Coins',
    book: 'Well book', bookRow: 'Well {w} · {g} m', bookShifts: ['1 shift', '{s} shifts'], newWell: 'Onward!', emptyBook: 'No well finished yet.',
    depth: 'Depth', record: 'Record', shift: 'Shift', coins: 'Coins',
    menuSub: 'Shift {s} · {d} m', menuSubTop: 'In the workshop · {d} m',
    leaveShift: 'Give up', leaveShiftHint: 'The shift ends and the rope pulls you up. Basket and pay are sold, the well stays.',
    keys: [['← → ↓ ↑', 'Dig, walk, climb'], ['Space', 'Up / Down'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Hold', 'Dig that way'], ['Rope', 'Get pulled up'], ['☰', 'Menu']],
  },
};
let lang = (() => {
  try { const l = localStorage.getItem('ph.lang'); if (l === 'de' || l === 'en') return l; } catch { /* storage blocked */ }
  return (navigator.language || 'de').startsWith('de') ? 'de' : 'en';
})();
let L = TEXT[lang];
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
const $ = (id) => document.getElementById(id);
function setLang(l) {
  lang = l; L = TEXT[l];
  try { localStorage.setItem('ph.lang', l); } catch { /* storage blocked */ }
  applyLang();
  sys?.refresh();
}

// --- save ---
const KEY = 'ph.brunnen.v1';
let saved = { intro: false, book: [], game: null };
try { saved = { ...saved, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* first visit */ }
const store = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ ...saved, game: g ? serialize(g) : null })); } catch { /* private mode */ }
};
let g = deserialize(saved.game) || createGame(newSeed());
function newSeed() { return (Math.random() * 2 ** 31) >>> 0; }
// A shift the closed page left open is paid out at once, so a reload never costs the basket.
const resumedReceipt = settleOpenShift(g);
if (resumedReceipt) store();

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
  const t = ac.currentTime + delay, o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  gn.gain.setValueAtTime(vol, t); gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(gn).connect(sfxBus); o.start(t); o.stop(t + dur);
}
const sfx = {
  hit: (layer) => { tone(180 - layer * 18 + Math.random() * 40, 70, 0.07, 'square', 0.05); tone(900 + layer * 200, 400, 0.03, 'triangle', 0.02); },
  brk: () => { tone(220, 60, 0.14, 'sawtooth', 0.06); tone(120, 50, 0.16, 'square', 0.04, 0.02); },
  find: (v) => { const f = 523 * (v > 40 ? 1.5 : v > 15 ? 1.26 : 1); [f, f * 1.26, f * 1.5].forEach((x, i) => tone(x, x * 1.01, 0.08, 'square', 0.045, i * 0.06)); },
  clank: () => { tone(1400, 900, 0.06, 'square', 0.04); tone(700, 500, 0.08, 'triangle', 0.03, 0.02); },
  step: () => tone(140, 100, 0.04, 'triangle', 0.03),
  full: () => tone(300, 200, 0.12, 'square', 0.04),
  rope: () => [392, 523, 659].forEach((f, i) => tone(f, f * 1.02, 0.1, 'triangle', 0.05, i * 0.08)),
  tired: () => [392, 330, 262].forEach((f, i) => tone(f, f * 0.98, 0.18, 'sawtooth', 0.05, i * 0.14)),
  bonk: () => { tone(90, 40, 0.3, 'sawtooth', 0.09); tone(600, 200, 0.1, 'square', 0.05); },
  rumble: () => tone(60, 40, 0.5, 'sawtooth', 0.05),
  buy: () => [659, 784, 988].forEach((f, i) => tone(f, f, 0.08, 'square', 0.045, i * 0.06)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
  win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.14, 'square', 0.05, i * 0.11)),
};

// --- images (BG-05, X-15): scripts/pack-brunnen.py packs the 2x sprites, the HerpDerp props and
// the digger's frames into a few lossless WebP sheets (client/brunnen/sheets). The workshop shows
// as soon as the shaft tiles, the surface and the digger's frames for the current tool are in;
// the rest follows in the background (never with data saver on) or when it is needed. ---
const img = {};
// Digger frames: the HerpDerp peasant with fork or pickaxe (scripts/make-brunnen-digger.py).
// DIG[frame] = [ax, ay, backX, backY, hipX, hipY, rear] in file px, copied from sprites/digger.json
const DIG = {"idle1":[81,141,42,59,42,101,0],"idle2":[79,139,44,57,42,99,0],"idle3":[78,137,47,55,43,97,0],"idle4":[78,142,41,60,43,102,0],"walk1":[81,142,42,60,45,102,0],"walk2":[81,142,41,60,45,102,0],"walk3":[80,144,40,62,45,104,0],"walk4":[81,142,41,60,46,102,0],"walk5":[83,142,41,60,47,102,0],"walk6":[81,142,42,60,45,102,0],"walk7":[81,142,41,60,45,102,0],"walk8":[81,141,41,59,46,101,0],"attack1":[85,159,58,77,63,119,0],"attack2":[74,145,47,63,50,105,0],"attack3":[88,140,57,58,48,100,0],"attack4":[98,137,59,55,49,97,0],"attack5":[93,135,56,53,51,95,0],"attack6":[84,140,43,58,46,100,0],"n_walk1":[78,145,76,65,119,105,1],"n_walk2":[77,147,72,67,112,107,1],"n_walk3":[78,146,74,66,116,106,1],"n_walk4":[79,148,74,68,115,108,1],"n_walk5":[80,148,74,68,115,108,1],"n_walk6":[80,147,77,67,120,107,1],"n_walk7":[79,150,74,70,115,110,1],"n_walk8":[78,148,74,68,116,108,1],"hit1":[80,147,41,65,49,107,0],"hit2":[80,144,44,62,47,104,0]};
const TOOLS = ['gabel', 'eisen', 'stahl', 'gold'];
// level 0 nothing (the fork for the tool), then three looks: 1-3, 4-6, 7-10
const gearTier = (lv) => (lv <= 0 ? 0 : lv <= 3 ? 1 : lv <= 6 ? 2 : 3);
const toolTier = gearTier, kiepeTier = gearTier, lampTier = gearTier;
// Foot anchors [ax, ay] in file px from assets/herpderp/manifest.json
const ANCHOR = {"well":[60,136],"oak":[98,210],"pine":[82,244],"hay":[45,78],"crate":[30,60],"house_a":[132,222],"boulder":[34,45],"chest":[37,66],"coins2":[24,28],"drop_hammer":[38,26],"gem_1":[9,14],"gem_2":[9,15],"gem_3":[11,16],"gem_4":[11,17],"sacks":[39,69],"woodpile":[39,52],"stall":[102,168],"house_b":[132,238],"house_c":[131,194],"shop":[195,314],"statue":[35,103],"cart_hay":[56,86],"fence":[36,59],"hen_idle1":[25,51],"hen_idle2":[24,51],"sheep_idle1":[38,65],"sheep_idle2":[40,67],"sheep_idle3":[38,66],"sheep_idle4":[40,66],"monk_idle1":[52,110],"monk_idle2":[52,110],"monk_idle3":[52,112],"monk_idle4":[52,110],"pig_idle1":[57,85],"pig_idle2":[58,86],"pig_idle3":[62,86],"pig_idle4":[58,86],"barde_idle1":[72,128],"barde_idle2":[68,129],"barde_idle3":[71,128],"barde_idle4":[73,128],"goose_idle1":[35,72],"goose_idle2":[33,72],"goose_idle3":[34,72],"goose_idle4":[35,72],"hildegard_idle1":[60,128],"hildegard_idle2":[61,126],"hildegard_idle3":[59,128],"hildegard_idle4":[59,126]};
const SAVE_DATA = !!(navigator.connection && navigator.connection.saveData);
const sheetMeta = fetch('sheets/sheets.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
const sheetJobs = new Map();   // name -> promise of true (in img) or false (did not load)
const have = new Set();
const loadImage = (src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => res(im); im.onerror = () => res(null);
  im.src = src;
});
function loadSheet(name) {
  if (!sheetJobs.has(name)) {
    sheetJobs.set(name, (async () => {
      // one retry: a mobile connection drops a request now and then
      let im = await loadImage(`sheets/${name}.webp`);
      if (!im) { await new Promise((r) => setTimeout(r, 700)); im = await loadImage(`sheets/${name}.webp`); }
      const rects = (await sheetMeta)[name];
      if (!im || !rects) { sheetJobs.delete(name); return false; }   // the game goes on without it; a later need asks again
      // cut the sheet into single images: bitmaps scale down like the old single PNGs did
      const cut = await Promise.all(Object.entries(rects).map(async ([k, [x, y, w, h]]) => [k, await createImageBitmap(im, x, y, w, h)]));
      for (const [k, bm] of cut) img[k] = bm;
      have.add(name);
      return true;
    })());
  }
  return sheetJobs.get(name);
}
const toolSheet = (lv) => `dig_${TOOLS[toolTier(lv)]}`;
const villageStage = () => g.well + (g.done ? 1 : 0);
// what the picture needs right now: the shaft, the surface, the digger with his tool, the village so far
const needNow = () => ['world', 'surface', toolSheet(g.up.tool), ...(villageStage() > 0 ? ['village'] : [])];
const ensure = (names) => Promise.all(names.map(loadSheet));
async function prefetch() {
  if (SAVE_DATA) return;
  const next = `dig_${TOOLS[Math.min(TOOLS.length - 1, toolTier(g.up.tool) + 1)]}`;
  for (const n of [toolSheet(g.up.tool), 'extras', next, 'village']) await loadSheet(n);
}

// --- canvas: whole device pixels per file pixel (HerpDerp v6), q from {2, 1, 1/2, 1/4} ---
const cv = $('game');
const cx = cv.getContext('2d');
const TF = 128;             // tile size in file px (64 art px at 2x)
let W = 0, H = 0, DPR = 1, q = 1, TD = 128;
function resize() {
  const real = Math.min(window.devicePixelRatio || 1, 3);
  W = window.innerWidth; H = window.innerHeight;
  DPR = real;
  while (DPR > 1 && W * H * DPR * DPR > 8.4e6) DPR -= 0.5;   // HerpDerp v6 pixel budget
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  // about eight tiles across on a phone; a larger zoom step only when the view still holds that many
  q = 0.25;
  for (const s of [2, 1, 0.5]) if (cv.width / (TF * s) >= 7.5 && cv.height / (TF * s) >= 7) { q = s; break; }
  TD = TF * q;
  camSnap = true;
}
window.addEventListener('resize', resize);

// --- view state ---
let mode = 'top';           // top (workshop), shift, win
let time = 0, paused = false, started = false;
let camX = 0, camY = 0, camSnap = true;
// the digger's drawn position in tiles (tweens towards g.x, g.y)
const dig = { x: START_X + 1, y: 0, fx: 0, fy: 0, t: 1, dur: 0.15, anim: 'idle', at: 0, cool: 0 };
let fx = [], floaters = [], falls = [], wobble = [];
let holdDir = null, keyDir = null, lowWarned = false, tiredT = 0, lastLayer = -1, saveT = 0;
let receipt = resumedReceipt, resumed = !!resumedReceipt;

const tileOf = (x, y) => (y * COLS + x);
function setDiggerTo(x, y) { dig.x = x; dig.y = y; dig.fx = x; dig.fy = y; dig.t = 1; }

// --- input: hold a finger beside, below or above the digger ---
function dirFrom(px, py) {
  const s = diggerScreen();
  const dx = px * DPR - s.x, dy = py * DPR - (s.y - TD / 2);
  if (Math.hypot(dx, dy) < TD * 0.35) return null;
  return Math.abs(dy) > Math.abs(dx) ? [0, Math.sign(dy)] : [Math.sign(dx), 0];
}
let pointerId = null;
cv.addEventListener('pointerdown', (e) => {
  audio();
  if (mode !== 'shift' || menu.isOpen()) return;
  e.preventDefault();
  pointerId = e.pointerId;
  try { cv.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
  holdDir = dirFrom(e.clientX, e.clientY);
});
cv.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) holdDir = dirFrom(e.clientX, e.clientY); });
const release = (e) => { if (e.pointerId === pointerId) { pointerId = null; holdDir = null; } };
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);
const KEYS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowDown: [0, 1], KeyS: [0, 1], ArrowUp: [0, -1], KeyW: [0, -1] };
const held = new Set();
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); menu.toggle(); return; }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (menu.isOpen()) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    // a held key repeats: one press is one shift
    if (e.repeat) return;
    audio();
    if (mode === 'shift') pullUp(false);
    else if (mode === 'top' && !$('shop').classList.contains('hidden')) goDown();
    else if (mode === 'win' && !$('win').classList.contains('hidden')) newWell();
    return;
  }
  if (KEYS[e.code]) { e.preventDefault(); audio(); held.add(e.code); keyDir = KEYS[e.code]; }
});
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  const last = [...held].pop();
  keyDir = last ? KEYS[last] : null;
});
// a key released while the window had no focus never sends keyup
function dropKeys() { held.clear(); keyDir = null; holdDir = null; }
window.addEventListener('blur', dropKeys);

// --- shift flow ---
let diving = false;
async function goDown() {
  if (g.done) { showWin(); return; }
  if (mode !== 'top' || diving) return;
  // a new tool's sheet or the finds' sheet may still be on its way (slow connection, data saver)
  const need = [...needNow(), 'extras'];
  if (!need.every((n) => have.has(n))) {
    diving = true;
    $('btnDown').disabled = true; $('btnDown').textContent = L.loading;
    await ensure(need);
    diving = false;
    $('btnDown').disabled = false; $('btnDown').textContent = L.down;
    if (mode !== 'top' || g.done) return;
  }
  // locked during the fade, so a double tap starts one shift
  mode = 'lower';
  audio();
  sfx.rope();
  fadeThen(() => {
    $('shop').classList.add('hidden');
    startShift(g);
    setDiggerTo(g.x, g.y);
    mode = 'shift'; lowWarned = false; tiredT = 0; lastLayer = layerOf(g.y);
    $('hud').classList.remove('hidden');
    $('hurt-edge').style.opacity = '0';
    camSnap = true;
    updateHud();
    store();
  });
}
function pullUp(exhausted) {
  if (mode !== 'shift') return;
  mode = 'rope';
  holdDir = null;
  if (!exhausted) sfx.rope();
  fadeThen(() => {
    receipt = endShift(g, exhausted); resumed = false;
    setDiggerTo(START_X + 1, 0);
    falls = []; wobble = [];
    mode = 'top';
    $('hud').classList.add('hidden');
    $('hurt-edge').style.opacity = '0';
    camSnap = true;
    showShop();
    store();
  });
}
function fadeThen(fn) {
  const f = $('fade');
  f.classList.add('on');
  setTimeout(() => { fn(); requestAnimationFrame(() => f.classList.remove('on')); }, 380);
}
function win() {
  mode = 'win';
  holdDir = null;
  sfx.win(); buzz([60, 40, 60, 40, 120]);
  for (let i = 0; i < 10; i++) fx.push({ kind: 'spark', x: g.x + (Math.random() - 0.5) * 2, y: g.y - Math.random(), t: -i * 0.08, size: 1 });
  const entry = { w: g.well + 1, g: g.world.goal, s: g.shift, f: g.stats.finds, e: g.stats.earned, d: Date.now() };
  // the latest wells first
  saved.book = [...(saved.book || []), entry].sort((a, b) => b.d - a.d).slice(0, 5);
  lastBook = entry.d;
  store();
  setTimeout(showWin, 1600);
}
function showWin() {
  mode = 'win';
  $('hud').classList.add('hidden');
  $('shop').classList.add('hidden');
  $('winShifts').textContent = g.shift;
  $('winFinds').textContent = g.stats.finds;
  $('winEarned').textContent = g.stats.earned;
  winText();
  renderBook();
  $('win').classList.remove('hidden');
}
function winText() {
  const next = goalOf(g.well + 1), v = L.village[g.well];
  const lines = [fmt(L.winSub, { r: wellReward(g.well) })];
  if (v) lines.push(fmt(L.winVillage, { v }));
  lines.push(fmt(L.winNext, { g: next }));
  if (next > g.world.goal) lines.push(fmt(L.winNextLayer, { l: L.layers[layerOf(next - 1)] }));
  $('winSub').textContent = lines.join(' ');
}
let lastBook = 0;
function renderBook() {
  const ol = $('book'); ol.innerHTML = '';
  const b = saved.book || [];
  if (!b.length) { const li = document.createElement('li'); li.textContent = L.emptyBook; ol.appendChild(li); return; }
  b.forEach((e, i) => {
    const li = document.createElement('li'); if (e.d === lastBook) li.className = 'me';
    const n = document.createElement('span'); n.className = 'n'; n.textContent = `${i + 1}.`;
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = fmt(L.bookRow, { w: e.w || 1, g: e.g || goalOf(0) });
    const v = document.createElement('span'); v.textContent = fmt(L.bookShifts[e.s === 1 ? 0 : 1], { s: e.s });
    li.append(n, nm, v); ol.appendChild(li);
  });
}
// After a finished well: on to the next village with the gear.
async function newWell() {
  if (!g.done || mode !== 'win') return;
  mode = 'next';
  // the village grows with the new well: its sheet must be in before the surface shows
  if (!have.has('village')) { setLoading(true); await ensure(['village']); setLoading(false); }
  g = nextWell(g, newSeed());
  receipt = null; resumed = false;
  setDiggerTo(START_X + 1, 0);
  mode = 'top'; camSnap = true;
  $('win').classList.add('hidden');
  showShop();
  store();
}

// --- one action from the held direction ---
function step(dt) {
  if (dig.t < 1) { dig.t = Math.min(1, dig.t + dt / dig.dur); }
  dig.cool -= dt;
  if (mode !== 'shift') return;
  const dir = holdDir || keyDir;
  if (!dir || dig.cool > 0 || dig.t < 1) { if (dig.t >= 1 && dig.cool <= 0 && dig.anim !== 'idle') dig.anim = 'idle'; return; }
  const [dx, dy] = dir;
  const fromX = g.x, fromY = g.y;
  const ev = act(g, dx, dy);
  handle(ev, fromX, fromY, dx, dy);
}
// A find goes into the basket (dug out, or picked up after the basket had been full).
function found(ev) {
  const x = ev.x ?? g.x, y = ev.y ?? g.y;
  sfx.find(ev.value);
  if (ev.value > 40) buzz(20);
  floaters.push({ text: `+${ev.value}`, sub: L.finds[ev.find], x: x + 0.5, y, t: 0, gold: true });
  if (ev.find.startsWith('gem') || ev.find === 'truhe') fx.push({ kind: 'spark', x: x + 0.5, y: y + 0.5, t: 0, size: 0.8 });
}
function handle(ev, fromX, fromY, dx, dy) {
  const layer = layerOf(Math.max(1, ev.y ?? g.y));
  switch (ev.type) {
    case 'move': case 'climb':
      dig.fx = fromX; dig.fy = fromY; dig.x = g.x; dig.y = g.y; dig.t = 0;
      dig.dur = ev.type === 'climb' ? 0.24 : dy > 0 ? 0.12 : 0.16;
      dig.anim = ev.type === 'climb' ? 'climb' : dy > 0 ? 'idle' : 'walk';
      dig.cool = dig.dur;
      if (ev.type === 'move' && dy === 0) sfx.step();
      if (ev.find) found(ev);
      break;
    case 'hit':
      dig.anim = dy > 0 ? 'digDown' : dy < 0 ? 'digUp' : 'dig'; dig.at = 0; dig.cool = 0.22;
      sfx.hit(layer);
      fx.push({ kind: 'dust', x: ev.x + 0.5 - dx * 0.45, y: ev.y + (dy > 0 ? 0.1 : dy < 0 ? 0.95 : 0.7), t: 0, size: 0.45, flip: dx < 0 });
      break;
    case 'break': case 'win':
      dig.anim = dy > 0 ? 'digDown' : dy < 0 ? 'digUp' : 'dig'; dig.at = 0;
      dig.fx = fromX; dig.fy = fromY; dig.x = g.x; dig.y = g.y; dig.t = 0; dig.dur = 0.14;
      dig.cool = 0.26;
      sfx.brk();
      fx.push({ kind: 'dust', x: ev.x + 0.5, y: ev.y + 0.85, t: 0, size: 0.8, flip: Math.random() < 0.5 });
      if (ev.find) found(ev);
      if (ev.lostFind) { banner(L.full); sfx.full(); floaters.push({ text: L.finds[ev.lostFind], x: ev.x + 0.5, y: ev.y, t: 0, red: true }); }
      if (ev.metre && ev.y % 5 === 0) floaters.push({ text: `${ev.y} ${L.m}`, x: ev.x + 0.5, y: ev.y + 0.6, t: 0.15, small: true });
      if (ev.type === 'win') { win(); return; }
      if (layerOf(g.y) !== lastLayer && g.y > lastLayer) {
        const ly = layerOf(g.y);
        if (ly > lastLayer) {
          const rock = LAYERS[ly].rock;
          banner(rock <= MAX_LEVEL && g.up.tool < rock ? fmt(L.newLayerRock, { l: L.layers[ly], n: rock }) : fmt(L.newLayer, { l: L.layers[ly] }));
        }
        lastLayer = Math.max(lastLayer, ly);
      }
      break;
    case 'hard':
      dig.anim = 'dig'; dig.at = 0; dig.cool = 0.35;
      sfx.clank();
      banner(fmt(L.hard, { n: ev.need }));
      break;
    case 'blocked':
      dig.cool = 0.2;
      break;
    default: break;
  }
  if (ev.tired) exhausted();
  updateHud();
}
function exhausted() {
  if (mode !== 'shift') return;
  mode = 'tired';
  holdDir = null;
  sfx.tired(); buzz([80, 60, 120]);
  banner(L.tired);
  hurt(0.9);
  setTimeout(() => { mode = 'shift'; pullUp(true); }, 1300);
}
function hurt(peak) {
  const el = $('hurt-edge');
  el.style.transition = 'none'; el.style.opacity = String(peak);
  requestAnimationFrame(() => { el.style.transition = 'opacity .6s'; el.style.opacity = '0'; });
}

// --- HUD ---
let bannerT = 0;
function banner(text) {
  const b = $('banner'); b.textContent = text; b.classList.remove('hidden'); bannerT = 2.2;
}
function updateHud() {
  const max = stat(g, 'puste');
  const p = Math.max(0, g.puste);
  $('puste-fill').style.width = `${Math.round(p / max * 100)}%`;
  $('puste-text').textContent = `${L.puste} ${Math.ceil(p)} / ${max}`;
  const low = p / max < 0.2;
  document.querySelector('.xpbar.puste').classList.toggle('low', low);
  if (low && !lowWarned && mode === 'shift') { lowWarned = true; banner(L.low); }
  $('depthNum').textContent = Math.max(0, g.y);
  $('depthUnit').textContent = L.m;
  $('bagNum').textContent = `${g.bag.length}/${stat(g, 'kiepe')}`;
  const coins = g.coins + g.bag.reduce((s, f) => s + f.v, 0) + g.wage;
  $('coinNum').textContent = coins >= 100000 ? `${Math.floor(coins / 1000)}k` : coins;
}

// --- workshop ---
function showShop() {
  $('shopTitle').textContent = L.shop;
  $('shopSub').textContent = fmt(L.shopSub, { w: g.well + 1, d: g.deepest, g: g.world.goal });
  $('shopHow').textContent = L.howto;
  $('shopHow').classList.toggle('hidden', saved.intro && g.shift > 0);
  const r = $('receipt');
  r.innerHTML = '';
  if (receipt) {
    if (resumed) { const d = document.createElement('div'); d.textContent = L.resumed; r.appendChild(d); }
    const counts = new Map();
    for (const f of receipt.sold) {
      const c = counts.get(f.k) || { n: 0, v: 0 };
      c.n++; c.v += f.v; counts.set(f.k, c);
    }
    const row = (a, b, cls = '') => { const d = document.createElement('div'); d.className = `row ${cls}`; const s = document.createElement('span'); s.textContent = a; const v = document.createElement('b'); v.textContent = b; d.append(s, v); r.appendChild(d); };
    for (const [k, c] of counts) row(`${c.n}× ${L.finds[k]}`, `+${c.v}`);
    if (receipt.wage) row(fmt(L.wage, { n: receipt.metres }), `+${receipt.wage}`);
    if (!counts.size && !receipt.wage) row(L.nothing, '');
    if (receipt.lost.length) row(fmt(L.lost, { n: receipt.lost.map((f) => L.finds[f.k]).join(', ') }), '', 'lost');
  } else if (saved.game && g.shift > 0) {
    const d = document.createElement('div'); d.textContent = L.welcome; r.appendChild(d);
  }
  r.classList.toggle('hidden', !r.childNodes.length);
  renderUps();
  $('btnDown').textContent = diving ? L.loading : L.down;
  $('shop').classList.remove('hidden');
}
function renderUps() {
  $('shopCoins').textContent = g.coins;
  const box = $('ups'); box.innerHTML = '';
  for (const k of UPGRADE_LIST) {
    const lv = g.up[k], max = lv >= MAX_LEVEL;
    const row = document.createElement('div'); row.className = `up${max ? ' max' : ''}`;
    const ic = document.createElement('img'); ic.src = `sprites/up_${k}.png`; ic.alt = '';
    const mid = document.createElement('div');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = L.ups[k];
    const ef = document.createElement('div'); ef.className = 'fx';
    const val = (v) => (k === 'tool' || k === 'lamp' ? String(v).replace('.', lang === 'de' ? ',' : '.') : v);
    ef.textContent = max ? fmt(L.upMax[k], { a: val(UPGRADES[k].vals[lv]) }) : fmt(L.upFx[k], { a: val(UPGRADES[k].vals[lv]), b: val(UPGRADES[k].vals[lv + 1]) });
    const pips = document.createElement('div'); pips.className = 'pips';
    for (let i = 0; i < MAX_LEVEL; i++) { const p = document.createElement('i'); if (i < lv) p.className = 'on'; pips.appendChild(p); }
    mid.append(nm, ef, pips);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'phm-btn';
    const ci = document.createElement('img'); ci.src = 'sprites/icon_coin.png'; ci.alt = '';
    const cs = document.createElement('span'); cs.textContent = max ? '' : upgradeCost(k, lv);
    b.append(ci, cs);
    b.disabled = !canBuy(g, k);
    b.dataset.up = k;
    b.addEventListener('click', () => {
      audio();
      if (buy(g, k)) { sfx.buy(); buzz(15); renderUps(); store(); if (k === 'tool') { ensure([toolSheet(g.up.tool)]); prefetch(); } } else sfx.no();
    });
    row.append(ic, mid, b);
    box.appendChild(row);
  }
}

// --- drawing ---
function diggerScreen() {
  const e = ease(dig.t);
  const x = dig.fx + (dig.x - dig.fx) * e, y = dig.fy + (dig.y - dig.fy) * e;
  return { x: Math.round((x + 0.5) * TD - camX), y: Math.round((y + 1) * TD - camY) };
}
const ease = (t) => t * t * (3 - 2 * t);
function updateCamera(dt) {
  const e = ease(dig.t);
  const x = dig.fx + (dig.x - dig.fx) * e, y = dig.fy + (dig.y - dig.fy) * e;
  const worldW = COLS * TD;
  let tx = (x + 0.5) * TD - cv.width / 2;
  if (worldW <= cv.width) tx = (worldW - cv.width) / 2;
  else tx = Math.max(-TD * 0.5, Math.min(worldW - cv.width + TD * 0.5, tx));
  // the digger a little above the middle; at the surface the ground line sits low on the screen
  let ty = mode === 'top' || y < 1 ? TD - cv.height * 0.62 : (y + 0.5) * TD - cv.height * 0.46;
  // two rows of rim below the water, so at the bottom the digger stands clear of the rope button (BG-08)
  ty = Math.min(ty, (g.world.rows + 2) * TD - cv.height);
  if (camSnap) { camX = tx; camY = ty; camSnap = false; }
  const k = Math.min(1, dt * 8);
  camX += (tx - camX) * k; camY += (ty - camY) * k;
}
// Draw image im with its anchor at device pixel (dx, dy), s device px per file px (whole steps).
function blit(im, dx, dy, s, ax, ay, flip = false, alpha = 1) {
  if (!im) return;
  const w = Math.round(im.width * s), h = Math.round(im.height * s);
  const x0 = Math.round(dx - ax * s), y0 = Math.round(dy - ay * s);
  cx.imageSmoothingEnabled = s < 1;
  cx.globalAlpha = alpha;
  if (flip) { cx.save(); cx.translate(Math.round(dx) * 2, 0); cx.scale(-1, 1); cx.drawImage(im, x0, y0, w, h); cx.restore(); }
  else cx.drawImage(im, x0, y0, w, h);
  cx.globalAlpha = 1;
}
const tileImg = (k) => img[k];
function drawTile(key, sx, sy) { const im = img[key]; if (im) cx.drawImage(im, sx, sy, TD, TD); }
function drawGrass(sx, sy) { const im = img.gras; if (im) cx.drawImage(im, sx, sy - 4 * q, TD, im.height * q); }
const variant = (x, y) => (((x * 7 + y * 13) ^ (y * 5 + x)) >>> 0) % 3;

function drawSky(groundY) {
  const sky = img.sky_day;
  if (sky) {
    // the sky band at whole pixel steps, its top colour fills what is above
    const s = q * 2, h = Math.round(sky.height * s), top = groundY - h;
    cx.imageSmoothingEnabled = false;
    if (top > 0) cx.drawImage(sky, 0, 0, sky.width, 1, 0, 0, cv.width, top + 1);
    cx.drawImage(sky, 0, Math.round(top), cv.width, h);
  }
  // clouds drift slowly
  for (let i = 0; i < 6; i++) {
    const im = img[`cloud${1 + (i % 3)}`]; if (!im) continue;
    const span = cv.width + 400 * q;
    const x = ((i * 337 * q + time * (6 + i * 2) * q) % span) - 200 * q;
    const y = groundY - (260 + (i * 97) % 180) * q * 1.4 - camY * 0;
    blit(im, x, y, q, 0, 0);
  }
  for (const [k, lift] of [['hills_far', 110], ['hills_near', 70]]) {
    const im = img[k]; if (!im) continue;
    const w = im.width * q;
    const ox = -((camX * (k === 'hills_far' ? 0.3 : 0.5)) % w) - w;
    for (let x = ox; x < cv.width; x += w) blit(im, x, groundY - lift * q, q, 0, 0);
  }
}
// What each finished well adds to the village: [sprite, column, flip], villagers [sprite, frames, column, flip]
const VILLAGE = [
  { back: ['stall', 8.1], who: ['hen', 2, 4.6, true] },
  { back: ['house_b', 3.3], who: ['sheep', 4, 7.2] },
  { front: ['statue', 6.8], who: ['monk', 4, 2.9, true] },
  { back: ['house_c', 10.4], who: ['pig', 4, 8.7] },
  { back: ['shop', 0.2], who: ['barde', 4, 3.9] },
  { front: ['cart_hay', 9.0, true], who: ['goose', 4, 1.0] },
  { who: ['hildegard', 4, 7.9, true] },
];
function drawSurfaceProps(groundY) {
  // painted HerpDerp props on the ground line at native size (q device px per file px)
  const at = (k, col, flip = false, lift = 0) => { const a = ANCHOR[k]; if (a) blit(img[k], col * TD - camX, groundY + (6 - lift) * q, q, a[0], a[1], flip); };
  // the village grows with every finished well: buildings in a back row, people and animals in front
  const built = g.well + (g.done ? 1 : 0);
  const stage = VILLAGE.slice(0, built);
  for (const v of stage) if (v.back) at(v.back[0], v.back[1], v.back[2], 30);
  at('pine', -0.6); at('house_a', 1.6); at('woodpile', 3.3); at('hay', 4.2);
  if (built < 1) { at('crate', 7.6); at('sacks', 8.2); }
  at('oak', 9.6); at('pine', 11.6, true);
  for (const v of stage) {
    if (v.front) at(v.front[0], v.front[1], v.front[2]);
    if (v.who) {
      const [k, n, col, flip] = v.who;
      at(`${k}_idle${1 + (Math.floor(time * 4 + col * 3) % n)}`, col, flip);
    }
  }
  return () => at('well', START_X + 0.5);
}
function drawWorld() {
  const groundY = Math.round(TD - camY);
  cx.fillStyle = '#160d06'; cx.fillRect(0, 0, cv.width, cv.height);
  if (groundY > 0) drawSky(groundY);
  const wellFront = groundY > -TD * 3 ? drawSurfaceProps(groundY) : null;
  const x0 = Math.floor(camX / TD) - 1, x1 = Math.ceil((camX + cv.width) / TD) + 1;
  const y0 = Math.max(1, Math.floor(camY / TD)), y1 = Math.min(g.world.rows + 2, Math.ceil((camY + cv.height) / TD) + 1);
  cx.imageSmoothingEnabled = q < 0.5;
  const lamp = stat(g, 'lamp');
  const lx = dig.x, ly = dig.y;
  const loose = new Set(g.loose.map((b) => tileOf(b.x, b.y)));
  // a boulder that is still falling lands on its tile only when the animation ends (BG-07)
  const landing = new Set(falls.filter((f) => !f.bonk).map((f) => tileOf(f.x, f.to)));
  const kindV = (x, y) => { const k = kindAt(g, x, y); return k === K.BOULDER && landing.has(tileOf(x, y)) ? K.AIR : k; };
  for (let y = y0; y < y1; y++) {
    const L0 = layerOf(Math.min(y, g.world.goal - 1));
    for (let x = x0; x < x1; x++) {
      const sx = Math.round(x * TD - camX), sy = Math.round(y * TD - camY);
      const inside = x >= 0 && x < COLS && y < g.world.rows;
      const k = inside ? kindV(x, y) : K.BED;
      if (k === K.BED) { drawTile('grund', sx, sy); if (y === 1) drawGrass(sx, sy); continue; }
      const mat = `${LAYERS[L0].key}`;
      if (k === K.AIR) {
        drawTile(`${mat}_back`, sx, sy);
        if (solid(kindV(x, y - 1)) || y === 1) { if (y > 1) drawTile('shade_top', sx, sy); }
        // a find that did not fit into the basket lies where it was dug out
        const lying = findAt(g, x, y);
        if (lying && isSeen(g, x, y)) drawFind(lying, sx, sy);
      } else if (k === K.WATER) {
        drawTile('wasser', sx, sy);
      } else {
        drawTile(`${mat}_${variant(x, y)}`, sx, sy);
        const f = findAt(g, x, y);
        if (k === K.ROCK) drawTile('fels', sx, sy);
        if (k === K.BOULDER) {
          const wob = loose.has(tileOf(x, y)) ? Math.round(Math.sin(time * 60) * 2 * q * 2) : 0;
          drawTile(`${mat}_back`, sx, sy);
          const im = img.findling; blit(im, sx + TD / 2 + wob, sy + TD - 4 * q, q, im ? im.width / 2 : 0, im ? im.height : 0);
        }
        if (f && isSeen(g, x, y)) drawFind(f, sx, sy);
        const hp = hpAt(g, x, y), full = fullHp(g, x, y);
        if (hp < full - 0.001) drawTile(`crack_${hp / full > 0.66 ? 1 : hp / full > 0.33 ? 2 : 3}`, sx, sy);
        // rims where the tile meets the tunnel
        if (inside) {
          if (!solid(kindV(x, y - 1)) && y > 1) drawTile('edge_n', sx, sy);
          if (!solid(kindV(x, y + 1))) drawTile('edge_s', sx, sy);
          if (x > 0 && !solid(kindV(x - 1, y))) drawTile('edge_w', sx, sy);
          if (x < COLS - 1 && !solid(kindV(x + 1, y))) drawTile('edge_e', sx, sy);
        }
      }
      if (y === 1 && k !== K.AIR) drawGrass(sx, sy);
      // light: lit around the digger, remembered tiles dim, the rest dark
      if (y > 2 && inside) {
        const d = Math.hypot(x - lx, y - ly);
        const seen = isSeen(g, x, y);
        if (!seen) drawTile('dark', sx, sy);
        else if (mode === 'top' || d > lamp) drawTile('dim', sx, sy);
      } else if (y > 2) drawTile('dark', sx, sy);
    }
  }
  // falling boulders
  for (const f of falls) {
    const t = Math.min(1, f.t / f.dur);
    const yy = f.from + (f.to - f.from) * t * t;
    const im = img.findling;
    blit(im, f.x * TD - camX + TD / 2, (yy + 1) * TD - camY - 4 * q, q, im ? im.width / 2 : 0, im ? im.height : 0);
  }
  drawDigger();
  if (wellFront) wellFront();
}
const solid = (k) => k !== K.AIR;
const RELICS = ['ente', 'hufeisen', 'kerze', 'kochtopf', 'gral'];
function drawFind(f, sx, sy) {
  if (f === 'kupfer' || f === 'silber' || f === 'gold') { drawTile(`ore_${f}`, sx, sy); return; }
  if (f === 'glutstein') { drawTile('ore_glut', sx, sy); return; }
  const key = f === 'beutel' ? 'coins2' : f === 'hammer' ? 'drop_hammer' : f === 'truhe' ? 'chest' : RELICS.includes(f) ? `find_${f}` : f;
  const im = img[key]; if (!im) return;
  // gems are own pixel sprites (2x): drawn at twice the zoom; painted props at the zoom itself
  const s = f.startsWith('gem') || RELICS.includes(f) ? q * 2 : q;
  blit(im, sx + TD / 2, sy + TD / 2, s, im.width / 2, im.height / 2);
}
function drawDigger() {
  if (mode === 'win' && dig.t >= 1) { /* stands in the water */ }
  const s = diggerScreen();
  // HerpDerp peasant: about one tile tall at q 1; whole steps only
  const ds = q >= 1 ? q : q;
  let key;
  const fr = (n, fps) => 1 + (Math.floor(time * fps) % n);
  if (mode === 'top') key = `idle${fr(4, 4)}`;
  else if (mode === 'tired') key = `hit${fr(2, 3)}`;
  else if (dig.anim === 'walk' && dig.t < 1) key = `walk${1 + Math.floor(dig.t * 8) % 8}`;
  else if (dig.anim === 'climb' && dig.t < 1) key = `n_walk${1 + Math.floor(dig.t * 8) % 8}`;
  else if (dig.anim === 'digDown' || dig.anim === 'digUp') key = dig.at < 0.12 ? 'attack1' : 'attack2';
  else if (dig.anim === 'dig') key = `attack${Math.min(6, 3 + Math.floor(dig.at / 0.05))}`;
  else key = `idle${fr(4, 4)}`;
  const a = DIG[key] || DIG.idle1, flip = g.face < 0;
  const x = s.x, y = s.y - 4 * q;
  // gear in the frame's own file px, mirrored with the figure
  const at = (gx, gy) => [flip ? x - (gx - a[0]) * ds : x + (gx - a[0]) * ds, y + (gy - a[1]) * ds];
  const kt = kiepeTier(g.up.kiepe), lt = lampTier(g.up.lamp);
  const kiepe = kt ? img[`kiepe_${kt}`] : null, lamp = lt ? img[`laterne_${lt}`] : null;
  const drawKiepe = () => {
    if (!kiepe) return;
    const [kx, ky] = at(a[2], a[3]);
    // front view: the basket hangs behind the shoulder; rear view: centred on the back
    if (a[6]) blit(kiepe, kx, ky, ds, kiepe.width / 2, 0, flip);
    else blit(kiepe, kx, ky, ds, kiepe.width - 6, kiepe.height * 0.3, flip);
  };
  if (!a[6]) drawKiepe();
  // a tool whose sheet is still loading shows as the best one that is in
  let tt = toolTier(g.up.tool);
  while (tt > 0 && !img[`dig_${TOOLS[tt]}_${key}`]) tt--;
  blit(img[`dig_${TOOLS[tt]}_${key}`], x, y, ds, a[0], a[1], flip);
  if (a[6]) drawKiepe();
  if (lamp) {
    const [lx, ly] = at(a[4], a[5]);
    blit(lamp, lx, ly + Math.sin(time * 6) * ds, ds, lamp.width / 2, 4, flip);
  }
}
function drawFx(dt) {
  for (const f of fx) {
    f.t += dt;
    if (f.t < 0) continue;
    const sx = f.x * TD - camX, sy = f.y * TD - camY;
    if (f.kind === 'spark') {
      const i = Math.min(3, Math.floor(f.t / 0.07)), im = img[`fx_levelup_${i}`];
      blit(im, sx, sy, q * (f.size || 1), im ? im.width / 2 : 0, im ? im.height / 2 : 0, false, Math.max(0, 1 - f.t / 0.32));
    } else {
      const i = Math.min(4, Math.floor(f.t / 0.06)), im = img[`drop_dust_${i}`];
      const s = f.size >= 0.75 ? q : q * 0.5;
      blit(im, sx, sy, s, im ? im.width / 2 : 0, im ? im.height : 0, f.flip, Math.max(0, 1 - f.t / 0.3));
    }
  }
  fx = fx.filter((f) => f.t < 0.34);
}
function drawFloaters(dt) {
  cx.textAlign = 'center';
  cx.textBaseline = 'alphabetic';
  for (const f of floaters) {
    f.t += dt;
    if (f.t < 0) continue;
    const px = Math.round((f.small ? 56 / 3 : 2 * 56 / 3) * DPR);
    const a = Math.max(0, Math.min(1, 1.6 - f.t * 1.3));
    const x = Math.round(f.x * TD - camX), y = Math.round(f.y * TD - camY - f.t * 40 * DPR);
    cx.globalAlpha = a;
    cx.font = `700 ${Math.round((px) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    cx.lineWidth = Math.max(2, Math.round(3 * DPR)); cx.strokeStyle = '#2b1a0e'; cx.lineJoin = 'round';
    cx.strokeText(f.text, x, y);
    cx.fillStyle = f.red ? '#ff6b5a' : f.gold ? '#ffd43a' : '#fff6dc';
    cx.fillText(f.text, x, y);
    if (f.sub) {
      const p2 = Math.round(56 / 3 * DPR);
      cx.font = `700 ${Math.round((p2) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
      cx.strokeText(f.sub, x, y + p2);
      cx.fillStyle = '#fff6dc'; cx.fillText(f.sub, x, y + p2);
    }
  }
  cx.globalAlpha = 1;
  floaters = floaters.filter((f) => f.t < 1.3);
}

// --- loop ---
let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (!paused) {
    time += dt;
    dig.at += dt;
    step(dt);
    if (mode === 'shift' || mode === 'tired') {
      const before = g.puste;
      for (const f of tick(g, dt)) {
        falls.push({ ...f, t: 0, dur: Math.max(0.18, Math.sqrt(Math.max(1, f.to - f.from)) * 0.16) });
        sfx.rumble();
        if (f.bonk) { sfx.bonk(); buzz([60, 30, 90]); banner(L.bonk); hurt(0.9); dig.anim = 'idle'; }
      }
      if (g.puste !== before) updateHud();
      if (g.puste <= 0 && mode === 'shift') exhausted();
      saveT += dt;
      if (saveT > 3) { saveT = 0; store(); }
    }
    for (const f of falls) f.t += dt;
    falls = falls.filter((f) => f.t < f.dur);
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
  }
  updateCamera(paused ? 0 : dt);
  cx.setTransform(1, 0, 0, 1, 0, 0);
  drawWorld();
  drawFx(paused ? 0 : dt);
  drawFloaters(paused ? 0 : dt);
  requestAnimationFrame(frame);
}

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => L.title,
  subtitle: () => (mode === 'shift' ? fmt(L.menuSub, { s: g.shift, d: g.y }) : fmt(L.menuSubTop, { d: g.deepest })),
  stats: () => [[L.depth, `${Math.max(0, g.y)} ${L.m}`], [L.record, `${g.deepest} ${L.m}`], [L.shift, g.shift], [L.coins, g.coins]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); }, vibrate: vibration },
  allGames: true, scores: false,
  keys: () => L.keys,
  touch: () => L.touch,
  // only a running shift can be given up (the rope pays out the basket); no button that leaves the page or wipes the well
  leave: () => (mode === 'shift' ? { label: L.leaveShift, hint: L.leaveShiftHint } : {}),
  onLeave: () => { paused = false; if (mode === 'shift') pullUp(false); },
  onOpen: () => { paused = true; dropKeys(); },
  onClose: () => { paused = false; last = performance.now(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});
document.addEventListener('visibilitychange', () => {
  applyAudio();
  if (document.hidden) { store(); if (started && mode === 'shift' && !menu.isOpen()) menu.open(); }
});
window.addEventListener('pagehide', store);

function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${L.title}`;
  $('btnUpTxt').textContent = L.up;
  $('winTitle').textContent = L.winTitle;
  if (g.done) winText();
  $('winShiftsLbl').textContent = L.shifts;
  $('winFindsLbl').textContent = L.findsLbl;
  $('winEarnedLbl').textContent = L.earned;
  $('bookTitle').textContent = L.book;
  $('bookDev').textContent = DEVICE_ONLY[lang];
  $('loading').firstElementChild.textContent = L.loading;
  $('btnNew').textContent = L.newWell;
  renderBook();
  if (!$('shop').classList.contains('hidden')) showShop();
  updateHud();
  menu?.refresh?.();
}

$('btnDown').addEventListener('click', () => { goDown(); });
$('btnUp').addEventListener('click', () => { audio(); pullUp(false); });
$('btnNew').addEventListener('click', () => { audio(); newWell(); });

// Test hooks for Playwright checks and screenshots, only on a local copy (X-20)
if (testHooks()) window.__brunnen = {
  get g() { return g; }, get mode() { return mode; }, get q() { return q; }, get loaded() { return [...have]; }, img,
  get camX() { return camX; }, get camY() { return camY; }, get TD() { return TD; }, falls: () => falls,
  act: (dx, dy) => { const fx0 = g.x, fy0 = g.y; const ev = act(g, dx, dy); handle(ev, fx0, fy0, dx, dy); dig.t = 1; dig.cool = 0; return ev; },
  down: () => goDown(), up: () => pullUp(false), shop: () => showShop(),
  zoom: (s) => { q = s; TD = TF * s; camSnap = true; },
  skip: (s = 1) => { for (let i = 0; i < s * 60; i++) frame(last + 1000 / 60); },
};

const setLoading = (on) => $('loading').classList.toggle('hidden', !on);
applyLang();
setDiggerTo(START_X + 1, 0);
window.addEventListener('pointerdown', () => audio(), { once: true });
await ensure(needNow());
setLoading(false);
resize();
started = true;
prefetch();
if (g.done) { lastBook = (saved.book && saved.book[0] && saved.book[0].d) || 0; showWin(); } else showShop();
if (!saved.intro) { saved.intro = true; store(); }
requestAnimationFrame(frame);
