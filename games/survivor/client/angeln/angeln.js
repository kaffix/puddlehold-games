// Angelpfütze: fish fish and nonsense out of puddles and fill a collection book.
// Rare catches depend on the real time of day and weekday; every puddle refills over time.
// Prototype, solo, progress stays on this device (localStorage). Rules without DOM: rules.js.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { buzz, phoneDpr, rotateHint, snapZoom, testHooks, vibration } from '../js/phone.js';
import {
  BY_ID, CATALOG, PLACES, REFILL_MS, STOCK_MAX, TEST_REFILL_MS, cleanSave, localDateKey, openPlaceIds, phaseOfHour,
  refillStock, rollCatch as rollFrom, rollSize, todaysCatch as pickToday,
} from './rules.js';

// ---------------------------------------------------------------------------------------------
// Text
const TEXT = {
  de: {
    title: 'Angelpfütze',
    places: { dorf: 'Dorfpfütze', wald: 'Waldpfütze', graben: 'Burggraben' },
    times: { morgen: 'Morgen', tag: 'Tag', abend: 'Abend', nacht: 'Nacht' },
    days: ['sonntags', 'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags'],
    tapCast: 'Tippen: Auswerfen',
    wait: 'Warten … erst bei »!« tippen',
    bite: 'JETZT!',
    reel: 'Halten: einholen · Loslassen: Schnur geben',
    surge: 'Er zieht! Locker lassen!',
    early: 'Zu früh! Weggeschwommen.',
    late: 'Zu langsam. Weg ist er.',
    snap: 'Schnur gerissen!',
    slack: 'Zu locker. Abgehauen.',
    reelIn: 'Eingeholt. Nichts dran.',
    empty: 'Leer gefischt. Komm später wieder.',
    full: 'voll',
    refill: (t) => `+1 in ${t}`,
    locked: (n) => `ab ${n} Einträgen`,
    lockedHint: (n) => `Noch zu. Ab ${n} Einträgen im Buch.`,
    tension: 'Spannung', distance: 'Strecke',
    caught: 'Gefangen!', newEntry: 'Neu im Buch!', record: 'Neuer Rekord!',
    cm: (n) => `${n} cm`,
    ok: 'Weiter',
    book: 'Buch', bookTitle: 'Sammelbuch', fish: 'Fische', junk: 'Krempel', close: 'Schließen',
    count: (a, b) => `${a}/${b}`,
    unknown: '???',
    where: 'Wo', when: 'Wann', always: 'immer',
    caughtN: (n) => `${n}× gefangen`, biggest: (n) => `größter: ${n} cm`,
    pick: 'Tippe auf ein Feld.',
    today: (n) => `Tagesfang: ${n}`,
    menuSub: (p, t) => `${p} · ${t}`,
    stEntries: 'Einträge', stCatches: 'Fänge', stBiggest: 'Größter', stPlace: 'Pfütze',
    go: 'Los geht’s',
    howStart: 'Tippen: Auswerfen\nBei »!« tippen: Anschlagen\nHalten: Einholen, loslassen: Schnur geben\nZieht er, lass locker.',
    giveUp: 'Aufgeben', giveUpHint: 'Der Wurf endet ohne Fang. Buch und Vorrat bleiben.',
    keys: [['Leertaste', 'Auswerfen, Anhauen, Einholen'], ['← →', 'Pfütze wechseln'], ['B', 'Sammelbuch'], ['Esc P', 'Pause'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Tippen', 'Auswerfen, bei »!« anhauen'], ['Halten', 'Einholen'], ['‹ ›', 'Pfütze wechseln'], ['☰', 'Menü']],
  },
  en: {
    title: 'Puddle Angler',
    places: { dorf: 'Village Puddle', wald: 'Forest Puddle', graben: 'Castle Moat' },
    times: { morgen: 'Morning', tag: 'Day', abend: 'Evening', nacht: 'Night' },
    days: ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'],
    tapCast: 'Tap: cast',
    wait: 'Wait … tap only at "!"',
    bite: 'NOW!',
    reel: 'Hold: reel in · Release: give line',
    surge: 'It pulls! Ease off!',
    early: 'Too early! It swam off.',
    late: 'Too slow. Gone.',
    snap: 'Line snapped!',
    slack: 'Too slack. It got away.',
    reelIn: 'Reeled in. Nothing on it.',
    empty: 'Fished out. Come back later.',
    full: 'full',
    refill: (t) => `+1 in ${t}`,
    locked: (n) => `from ${n} entries`,
    lockedHint: (n) => `Still closed. Opens at ${n} book entries.`,
    tension: 'Tension', distance: 'Distance',
    caught: 'Caught!', newEntry: 'New in the book!', record: 'New record!',
    cm: (n) => `${n} cm`,
    ok: 'Continue',
    book: 'Book', bookTitle: 'Collection', fish: 'Fish', junk: 'Junk', close: 'Close',
    count: (a, b) => `${a}/${b}`,
    unknown: '???',
    where: 'Where', when: 'When', always: 'any time',
    caughtN: (n) => `caught ${n}×`, biggest: (n) => `biggest: ${n} cm`,
    pick: 'Tap a field.',
    today: (n) => `Catch of the day: ${n}`,
    menuSub: (p, t) => `${p} · ${t}`,
    stEntries: 'Entries', stCatches: 'Catches', stBiggest: 'Biggest', stPlace: 'Puddle',
    go: 'Let’s go',
    howStart: 'Tap: cast\nTap at "!": strike\nHold: reel in, release: give line\nWhen it pulls, ease off.',
    giveUp: 'Give up', giveUpHint: 'The cast ends without a catch. Book and stock stay.',
    keys: [['Space', 'Cast, strike, reel in'], ['← →', 'Change puddle'], ['B', 'Book'], ['Esc P', 'Pause'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Tap', 'Cast, strike at "!"'], ['Hold', 'Reel in'], ['‹ ›', 'Change puddle'], ['☰', 'Menu']],
  },
};
let lang = (() => {
  try {
    const l = localStorage.getItem('ph.lang');
    if (l === 'de' || l === 'en') return l;
  } catch { /* storage may be blocked */ }
  return (navigator.language || 'de').startsWith('de') ? 'de' : 'en';
})();
let T = TEXT[lang];

// ---------------------------------------------------------------------------------------------
const L = (pair) => pair[lang === 'de' ? 0 : 1];

// ---------------------------------------------------------------------------------------------
// Test switches (?test, ?zeit=nacht, ?tag=0..6): fast refill, all puddles open, fixed clock. They work
// on a local copy only, and then nothing is written to the real saved game.
const Q = new URLSearchParams(testHooks() ? location.search : '');
const TEST = Q.has('test');
const NO_SAVE = TEST || Q.has('zeit') || Q.has('tag');
const REFILL = TEST ? TEST_REFILL_MS : REFILL_MS;

function phaseNow() {
  const z = Q.get('zeit');
  if (z && TEXT.de.times[z]) return z;
  return phaseOfHour(new Date().getHours());
}
function dayNow() {
  const d = Q.get('tag');
  if (d !== null && /^[0-6]$/.test(d)) return +d;
  return new Date().getDay();
}

// ---------------------------------------------------------------------------------------------
// Save (this device only); whatever the storage holds is checked on load (rules.js cleanSave)
const SAVE_KEY = 'ph.angeln.v1';
const save = (() => {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { /* ignore */ }
  return cleanSave(raw);
})();
function persist() {
  if (NO_SAVE) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}
const entries = () => Object.keys(save.book).filter((id) => BY_ID[id]).length;
const isOpen = (p) => TEST || entries() >= p.need;

// Stock per puddle refills one bite every REFILL ms, counted from the last change.
function stock(pid) {
  const now = Date.now();
  let st = save.stock[pid];
  if (!st) st = save.stock[pid] = { n: STOCK_MAX, t: now };
  if (refillStock(st, now, REFILL)) persist();
  return st;
}
function useStock(pid) {
  const st = stock(pid);
  if (st.n >= STOCK_MAX) st.t = Date.now();
  st.n = Math.max(0, st.n - 1);
  persist();
}
const fmtMs = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------------------------------------------------------------------------------------------
// What can bite here and now; the catch of the day (by local date) counts triple.
const todaysCatch = () => pickToday(localDateKey(), dayNow(), openPlaceIds(entries(), TEST));
const rollCatch = (pid) => rollFrom(pid, phaseNow(), dayNow(), todaysCatch());

// ---------------------------------------------------------------------------------------------
// Sprites
const HD = {
  oak: 'oak', hedge: 'hedge', bush: 'bush', bush2: 'bush2', rock: 'rock', fence: 'fence', goose1: 'goose_idle1', goose2: 'goose_idle2',
  goose3: 'goose_idle3', goose4: 'goose_idle4', grass: 'tex_grass', lush: 'tex_lush',
};
// Anchors of those HerpDerp files (file pixels, from client/assets/herpderp/manifest.json): the 443 KB manifest
// is not loaded for 13 images.
const HD_ANCHOR = {
  oak: [98, 210], hedge: [67, 104], bush: [56, 106], bush2: [56, 92], rock: [66, 98], fence: [36, 59],
  goose1: [35, 72], goose2: [33, 72], goose3: [34, 72], goose4: [35, 72], grass: [0, 0], lush: [0, 0],
};
const SPR = {}; // key -> [ax, ay]
const img = {};
const srcOf = (key) => (HD[key] ? `../assets/herpderp/${HD[key]}.png` : `sprites/${key}.png`);
function loadImg(k, src) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => { img[k] = im; res(); };
    im.onerror = () => res();
    im.src = src;
  });
}
async function loadAll() {
  const own = await fetch('sprites/sprites.json').then((r) => r.json()).catch(() => ({}));
  for (const [k, [, , ax, ay]] of Object.entries(own)) SPR[k] = [ax, ay];
  Object.assign(SPR, HD_ANCHOR);
  await Promise.all([
    ...Object.keys(own).map((k) => loadImg(k, `sprites/${k}.png`)),
    ...Object.keys(HD).map((k) => loadImg(k, srcOf(k))),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Canvas: world is 360 x 600 file pixels. The scale follows the HerpDerp v6 zoom steps (whole from 2 up,
// 1.5 and 1 below, shrunk to fit under 1, see snapZoom), so a small phone does not drop to half size.
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
const WW = 360, WH = 600;
// Outside the 360 x 600 world the meadow tiles go on (no black map edge as in Raid): the
// world is a single clearing, not a map to walk to the end of.
let z = 1, ox = 0, oy = 0, DPR = 1;
function resize() {
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), innerWidth, innerHeight); // HerpDerp v6 pixel budget
  cv.width = Math.round(innerWidth * DPR); cv.height = Math.round(innerHeight * DPR);
  z = snapZoom(Math.min(cv.width / WW, cv.height / WH));
  ox = Math.floor((cv.width - WW * z) / 2);
  oy = Math.floor((cv.height - WH * z) / 2);
}
function spr(key, x, y, { flip = false, alpha = 1, k = 1 } = {}) {
  const im = img[key]; if (!im) return;
  const [ax, ay] = SPR[key] || [0, 0];
  const s = z * k;
  cx.globalAlpha = alpha;
  if (flip) {
    cx.save(); cx.translate(Math.round(ox + x * z), Math.round(oy + y * z)); cx.scale(-1, 1);
    cx.drawImage(im, -ax * s, -ay * s, im.width * s, im.height * s);
    cx.restore();
  } else {
    cx.drawImage(im, Math.round(ox + x * z - ax * s), Math.round(oy + y * z - ay * s), im.width * s, im.height * s);
  }
  cx.globalAlpha = 1;
}

// Layout in world pixels
const PUD = { x: 180, y: 250, rx: 144, ry: 76 };
const FEET = { x: 172, y: 520 };
const TIP = { x: FEET.x + 50, y: FEET.y - 116 }; // rod tip of angler_* (ROD_TIP in scripts/make-angeln.py)
const waterK = () => [0.62, 0.8, 0.93][level()] * 0.95;
function level() { const n = stock(place().id).n; return n >= 4 ? 2 : n >= 2 ? 1 : 0; }
const place = () => PLACES.find((p) => p.id === save.place) || PLACES[0];
function inWater(x, y, m = 0.8) {
  const k = waterK() * m;
  const dx = (x - PUD.x) / (PUD.rx * k), dy = (y - PUD.y - 4) / (PUD.ry * k);
  return dx * dx + dy * dy <= 1;
}
function randInWater(m = 0.7) {
  for (let i = 0; i < 40; i++) {
    const x = PUD.x + (Math.random() * 2 - 1) * PUD.rx, y = PUD.y + (Math.random() * 2 - 1) * PUD.ry;
    if (inWater(x, y, m)) return { x, y };
  }
  return { x: PUD.x, y: PUD.y + 4 };
}

// ---------------------------------------------------------------------------------------------
// Sound: shared ph.audio settings (HerpDerp v6: muted, musicOn, master, music, sfx), Survivor's lounge music
// and tiny WebAudio blips. Only the values the player changes are written back.
const stored = () => { try { return JSON.parse(localStorage.getItem('ph.audio')) || {}; } catch { return {}; } };
const AP = stored();
const level01 = (k, d) => (typeof AP[k] === 'number' && AP[k] >= 0 && AP[k] <= 1 ? AP[k] : d);
const AUD = {
  get muted() { return AP.muted === true; }, get musicOn() { return AP.musicOn !== false; },
  get master() { return level01('master', 0.8); }, get music() { return level01('music', 0.5); }, get sfx() { return level01('sfx', 0.8); },
};
function setAud(patch) {
  Object.assign(AP, patch);
  try { localStorage.setItem('ph.audio', JSON.stringify({ ...stored(), ...patch })); } catch { /* private mode */ }
  applyAudio();
}
// +15 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 5.6;
let ac = null, sfxBus = null, musicBus = null, lounge = null;
function applyAudio() {
  if (!ac) return;
  const on = AUD.muted ? 0 : AUD.master;
  sfxBus.gain.value = on * AUD.sfx * LOUD;
  musicBus.gain.value = on * AUD.music * 0.5 * LOUD;
  if (AUD.musicOn && on > 0 && !document.hidden) lounge.start(); else lounge.stop();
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
const toggleMute = () => { audio(); setAud({ muted: !AUD.muted }); sys.refresh(); };
const toggleMusic = () => { audio(); setAud({ musicOn: !AUD.musicOn }); sys.refresh(); };
function tone(f0, f1, dur, type = 'square', v = 0.07) {
  if (!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur);
}
function noise(dur, freq, v = 0.2) {
  if (!ac) return;
  const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = v;
  s.buffer = b; s.connect(f).connect(g).connect(sfxBus); s.start();
}
const sfx = {
  cast: () => { noise(0.25, 3000, 0.12); tone(500, 900, 0.12, 'triangle', 0.05); },
  plop: () => { tone(700, 260, 0.1, 'sine', 0.12); },
  nibble: () => tone(900, 600, 0.05, 'sine', 0.08),
  bite: () => { noise(0.2, 2400, 0.25); tone(880, 1320, 0.08); },
  hook: () => tone(300, 700, 0.12),
  click: () => tone(1400, 1300, 0.02, 'square', 0.025),
  surge: () => noise(0.3, 1600, 0.2),
  snap: () => { tone(1200, 120, 0.25, 'sawtooth', 0.08); },
  lost: () => { tone(400, 200, 0.2); setTimeout(() => tone(300, 150, 0.3), 160); },
  catch: () => { noise(0.3, 2600, 0.2); [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, f * 1.01, 0.12, 'square', 0.06), i * 90)); },
};

// ---------------------------------------------------------------------------------------------
// Game state
let mode = 'idle'; // idle | cast | wait | bite | reel | jump | card
let tm = 0;        // time in mode
let bob = null;    // { x, y, sx, sy, frame }
let hooked = null; // catalog entry
let fishSh = null; // the shadow that comes for the bait
let events = [];   // scheduled nibbles and the bite during wait
let reel = null;   // { t, d, surge, warn, next, slack }
let holding = false;
let holdPtr = null; // pointer (or 'key') that holds the reel; other fingers are ignored
let menuOpen = false, rotated = false, started = false;
let paused = false; // menu open or phone held sideways
let fx = [];       // { k: 'ripple'|'splash', x, y, t }
let jump = null;   // the catch flying out of the water
let msg = { text: '', t: 0, warn: false };
let shadows = [];
let flies = [];
let goose = { x: 318, y: 470, f: 0, t: 0, flip: true };
let lastCatch = null;
let alpha = 0; // share of the next tick, for drawing between ticks
const bx = () => (bob.px === undefined ? bob.x : bob.px + (bob.x - bob.px) * alpha);
const by = () => (bob.py === undefined ? bob.y : bob.py + (bob.y - bob.py) * alpha);

function setPaused() { paused = menuOpen || rotated; if (paused) { holding = false; holdPtr = null; } }
function say(text, warn = false, dur = 2.2) { msg = { text, t: dur, warn }; }
function spawnShadows() {
  const n = isOpen(place()) ? Math.min(4, stock(place().id).n) : 0;
  shadows = [];
  for (let i = 0; i < n; i++) {
    const p = randInWater(0.6);
    shadows.push({ ...p, tx: p.x, ty: p.y, sz: ['s', 'm', 's', 'l'][i], f: 0, t: Math.random() * 3, flip: false });
  }
}
function retarget(s) { const p = randInWater(0.65); s.tx = p.x; s.ty = p.y; s.t = 1.5 + Math.random() * 3; }

function cast() {
  const st = stock(place().id);
  if (st.n <= 0) { say(T.empty, true); return; }
  const p = randInWater(0.55);
  bob = { x: TIP.x, y: TIP.y, sx: TIP.x, sy: TIP.y, tx: p.x, ty: p.y, frame: 0 };
  mode = 'cast'; tm = 0; sfx.cast();
}
function landBob() {
  bob.x = bob.tx; bob.y = bob.ty; bob.frame = 0;
  fx.push({ k: 'ripple', x: bob.x, y: bob.y, t: 0 }); sfx.plop();
  mode = 'wait'; tm = 0;
  hooked = rollCatch(place().id);
  // one shadow (or a new one) comes for the bait after a while; 0-2 nibbles; then the bite
  fishSh = shadows.length ? shadows[Math.floor(Math.random() * shadows.length)] : null;
  if (fishSh) fishSh.sz = hooked.sh;
  const t0 = 1.6 + Math.random() * 2.6;
  const nibbles = Math.floor(Math.random() * 3);
  events = [{ at: t0 - 1.2, k: 'approach' }];
  let t = t0;
  for (let i = 0; i < nibbles; i++) { events.push({ at: t, k: 'nibble' }); t += 0.6 + Math.random() * 0.8; }
  events.push({ at: t, k: 'bite' });
}
function strike(id) {
  // tap during wait: too early when a fish is already close, otherwise just reel in
  if (mode === 'wait') {
    const near = events.some((e) => e.done);
    say(near ? T.early : T.reelIn, near);
    if (near) scare();
    endLine(); return;
  }
  if (mode === 'bite') {
    sfx.hook();
    mode = 'reel'; tm = 0; holding = true; holdPtr = id;
    reel = { t: 0.35, d: 1, surge: 0, warn: 0, next: 1.2 + Math.random() * 1.5, slack: 0, s: hooked.s, junk: hooked.k === 'junk' };
    fx.push({ k: 'splash', x: bob.x, y: bob.y, t: 0 });
  }
}
function scare() { if (fishSh) { retarget(fishSh); fishSh.t = 0.5; } }
function endLine() { mode = 'idle'; tm = 0; bob = null; reel = null; events = []; fishSh = null; holding = false; holdPtr = null; }

function lose(text) { sfx.lost(); say(text, true); scare(); endLine(); }

function landed() {
  // the catch jumps out of the water towards the peasant
  sfx.catch();
  useStock(place().id);
  const c = hooked;
  const e = save.book[c.id] || { n: 0, max: 0 };
  const isNew = !save.book[c.id];
  let cm = null, rec = false;
  if (c.cm) {
    cm = rollSize(c);
    rec = !isNew && cm > e.max;
    e.max = Math.max(e.max, cm);
  }
  e.n += 1;
  save.book[c.id] = e; save.total += 1; persist();
  lastCatch = { c, cm, isNew, rec };
  if (fishSh) shadows.splice(shadows.indexOf(fishSh), 1);
  jump = { x: bob.x, y: bob.y, t: 0 };
  fx.push({ k: 'splash', x: bob.x, y: bob.y, t: 0 });
  bob = null; reel = null; fishSh = null; holding = false; holdPtr = null;
  mode = 'jump'; tm = 0;
}

function update(dt) {
  if (paused) return;
  tm += dt;
  msg.t -= dt;
  for (const f of fx) f.t += dt;
  fx = fx.filter((f) => f.t < 0.6);

  // ambient: shadows swim, goose idles, fireflies at night
  for (const s of shadows) {
    if (s === fishSh && (mode === 'wait' || mode === 'bite' || mode === 'reel')) continue;
    s.t -= dt;
    if (s.t <= 0) retarget(s);
    const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy);
    if (d > 1) { const sp = Math.min(d, 18 * dt); s.x += dx / d * sp; s.y += dy / d * sp; s.flip = dx < 0; }
    s.f = Math.floor(performance.now() / 260) % 2;
  }
  goose.t += dt; if (goose.t > 0.22) { goose.t = 0; goose.f = (goose.f + 1) % 4; }
  if (phaseNow() === 'nacht') {
    while (flies.length < 7) flies.push({ x: Math.random() * WW, y: 60 + Math.random() * 420, a: Math.random() * 6, s: 6 + Math.random() * 8 });
    for (const f of flies) { f.a += dt * 0.7; f.x += Math.cos(f.a) * f.s * dt; f.y += Math.sin(f.a * 1.3) * f.s * dt * 0.6; }
  } else flies = [];

  if (mode === 'cast') {
    const k = Math.min(1, tm / 0.55);
    bob.x = bob.sx + (bob.tx - bob.sx) * k;
    bob.y = bob.sy + (bob.ty - bob.sy) * k - Math.sin(Math.PI * k) * 70;
    if (k >= 1) landBob();
  } else if (mode === 'wait') {
    for (const e of events) {
      if (e.done || tm < e.at) continue;
      e.done = true;
      if (e.k === 'approach' && fishSh) { fishSh.tx = bob.x - (fishSh.x < bob.x ? 10 : -10); fishSh.ty = bob.y + 3; }
      if (e.k === 'nibble') { bob.frame = 1; bob.nib = 0.22; fx.push({ k: 'ripple', x: bob.x, y: bob.y, t: 0.2 }); sfx.nibble(); }
      if (e.k === 'bite') {
        mode = 'bite'; tm = 0; bob.frame = 2; sfx.bite();
        fx.push({ k: 'splash', x: bob.x, y: bob.y, t: 0 });
        buzz(60); // once per bite, not on every nibble
      }
    }
    if (bob.nib !== undefined) { bob.nib -= dt; if (bob.nib <= 0) { bob.frame = 0; delete bob.nib; } }
    if (fishSh && mode === 'wait') {
      const dx = fishSh.tx - fishSh.x, dy = fishSh.ty - fishSh.y, d = Math.hypot(dx, dy);
      if (d > 0.5) { const sp = Math.min(d, 24 * dt); fishSh.x += dx / d * sp; fishSh.y += dy / d * sp; fishSh.flip = dx < 0; }
    }
  } else if (mode === 'bite') {
    const win = hooked.legend ? 0.65 : 0.85;
    if (tm > win) lose(T.late);
  } else if (mode === 'reel') {
    const r = reel;
    // surges: warned 0.45 s ahead, then the fish pulls for a while
    r.next -= dt;
    if (r.next <= 0 && !r.warn && !r.surge && !r.junk) { r.warn = hooked.legend ? 0.3 : 0.45; }
    if (r.warn) { r.warn -= dt; if (r.warn <= 0) { r.warn = 0; r.surge = 0.5 + Math.random() * 0.25 * r.s; sfx.surge(); fx.push({ k: 'splash', x: bob.x, y: bob.y, t: 0 }); } }
    if (r.surge) { r.surge -= dt; if (r.surge <= 0) { r.surge = 0; r.next = (2.2 - r.s * 0.2) + Math.random() * 1.4; } }
    const s = r.s;
    if (holding) {
      r.t += (0.22 + 0.08 * s + (r.surge ? 0.9 + 0.25 * s : 0)) * dt;
      if (!r.surge) r.d -= (r.junk ? 0.3 : 0.36 / (0.5 + 0.25 * s)) * dt;
      if (Math.random() < dt * 8) sfx.click();
    } else {
      r.t -= (r.surge ? 0.4 : 0.7) * dt;
      r.d += (r.surge ? 0.06 * s : 0.02 * s) * dt;
    }
    r.t = Math.max(0, r.t); r.d = Math.min(1, r.d);
    r.slack = r.t < 0.06 && !holding ? r.slack + dt : 0;
    if (r.t >= 1) { sfx.snap(); lose(T.snap); return; }
    if (r.slack > (r.junk ? 99 : 1.4)) { lose(T.slack); return; }
    // bobber is pulled to the shore with the remaining distance
    const shore = { x: TIP.x - 18, y: PUD.y + PUD.ry * waterK() * 0.82 };
    const tx = shore.x + (bob.tx - shore.x) * r.d, ty = shore.y + (bob.ty - shore.y) * r.d;
    const wob = r.surge ? 3 : r.t > 0.3 ? 1 : 0;
    bob.x = tx + (Math.random() * 2 - 1) * wob; bob.y = ty + (Math.random() * 2 - 1) * wob * 0.5;
    bob.frame = r.surge ? 2 : 1;
    if (fishSh) { fishSh.x = bob.x - (fishSh.flip ? -8 : 8); fishSh.y = bob.y + 4; fishSh.flip = bob.x > PUD.x; }
    if (Math.random() < dt * (r.surge ? 6 : 1.5)) fx.push({ k: 'ripple', x: bob.x, y: bob.y, t: 0 });
    if (r.d <= 0) landed();
  } else if (mode === 'jump') {
    if (tm > 0.9) { mode = 'card'; showCard(); }
  }
  // keep the number of shadows in line with the stock
  if (mode === 'idle' && isOpen(place()) && shadows.length !== Math.min(4, stock(place().id).n)) spawnShadows();
}

// ---------------------------------------------------------------------------------------------
// Drawing
function drawGround() {
  // grass tiles fill the screen outside the world; inside lies the composed meadow (same tile phase)
  const g = img.grass;
  if (g) {
    const t = 64 * 2 * z;
    for (let y = oy % t - t; y < cv.height; y += t) for (let x = ox % t - t; x < cv.width; x += t) cx.drawImage(g, x, y, t, t);
  }
  if (img.ground) cx.drawImage(img.ground, ox, oy, WW * z, WH * z);
}
function drawLine() {
  if (!bob || mode === 'jump') return;
  const tip = mode === 'reel' && holding ? { x: TIP.x - 4, y: TIP.y + 4 } : TIP;
  const tight = mode === 'reel' ? Math.min(1, reel.t * 1.5) : mode === 'cast' ? 1 : 0;
  const sag = 24 * (1 - tight);
  const bX = bx(), bY = by();
  const n = Math.ceil(Math.hypot(bX - tip.x, bY - tip.y) / 3);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = tip.x + (bX - tip.x) * t, y = tip.y + (bY - 8 - tip.y) * t + Math.sin(Math.PI * t) * sag;
    spr('linedot', x, y);
  }
}
function drawScene() {
  const ph = phaseNow(), pid = place().id;
  drawGround();
  // back row
  spr('oak', 40, 128); spr('hedge', 196, 92); spr('hedge', 330, 110, { flip: true });
  spr('fence', 120, 96); spr('reeds_0', 64, 216);
  spr(`puddle_${pid}_${level()}`, PUD.x, PUD.y);
  if (ph === 'nacht') spr('glint_moon', PUD.x + 50, PUD.y - 28);
  else if (ph !== 'abend') spr('glint_sun', PUD.x - 60, PUD.y - 30);
  // lily pads only where water still is
  if (level() >= 1) { spr('lily_0', PUD.x + 82, PUD.y + 26); spr('lily_1', PUD.x - 92, PUD.y + 6); }
  for (const s of shadows) spr(`shadow_${s.sz}_${s.f}`, s.x, s.y, { flip: s.flip });
  for (const f of fx) {
    const fr = Math.min(3, Math.floor(f.t / 0.15));
    spr(`${f.k}_${fr}`, f.x, f.y);
  }
  if (bob) spr(`bobber_${bob.frame}`, bx(), by() + 2);
  if (mode === 'bite' || (mode === 'reel' && reel.warn)) {
    const bounce = Math.abs(Math.sin(tm * 12)) * 4;
    spr('bang', bx() + 8, by() - 14 - bounce, { k: 1.5 });
  }
  spr('reeds_1', 300, 296); spr('reeds_0', 40, 330, { flip: true });
  spr('rock', 44, 420); spr('bush', 330, 380); spr('bush2', 14, 560); spr('bucket', 122, 528);
  spr(`goose${goose.f + 1}`, goose.x, goose.y, { flip: goose.flip });
  drawLine();
  // peasant: back view while fishing, turns around to show the catch
  const speed = mode === 'reel' && holding ? 90 : 200;
  spr(`angler_${1 + (Math.floor(performance.now() / speed) % 4)}`, FEET.x, FEET.y);
  if (jump) {
    const k = Math.min(1, (tm + alpha * TICK) / 0.9);
    const x = jump.x + (FEET.x - 10 - jump.x) * k, y = jump.y + (FEET.y - 150 - jump.y) * k - Math.sin(Math.PI * k) * 90;
    spr(lastCatch.c.spr, x, y);
  }
  for (const f of flies) spr(`firefly_${Math.floor(performance.now() / 300 + f.a) % 2}`, f.x, f.y);
}
function frame() {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.imageSmoothingEnabled = false;
  drawScene();
}

// ---------------------------------------------------------------------------------------------
// DOM HUD
const $ = (id) => document.getElementById(id);
let hudKey = '';
function updateHud() {
  const ph = phaseNow(), p = place(), st = stock(p.id), open = isOpen(p);
  const key = [lang, ph, p.id, st.n, open, entries(), mode, localDateKey()].join('|');
  if (key !== hudKey) {
    hudKey = key;
    $('st-time').src = `sprites/time_${ph}.png`;
    $('st-time-l').textContent = TEST ? `${T.times[ph]}*` : T.times[ph]; // * marks the local test clock
    $('st-stock').textContent = st.n;
    $('st-stock-max').textContent = `/${STOCK_MAX}`;
    $('st-book').textContent = entries();
    $('st-book-max').textContent = `/${CATALOG.length}`;
    $('today-l').textContent = T.today(L(todaysCatch().n));
    document.getElementById('tint').dataset.ph = ph;
    $('place-n').textContent = T.places[p.id];
    $('book-l').textContent = T.book;
    const i = PLACES.indexOf(p);
    $('prev').disabled = i === 0 || mode !== 'idle';
    $('next').disabled = i === PLACES.length - 1 || mode !== 'idle';
    $('bookbtn').disabled = mode !== 'idle'; // a book open during the wait would hide the bite
    $('reel-t-l').textContent = T.tension; $('reel-d-l').textContent = T.distance;
  }
  // refill timer and hint change every frame
  $('place-s').textContent = !open ? T.locked(p.need) : st.n >= STOCK_MAX ? T.full : T.refill(fmtMs(st.t + REFILL - Date.now()));
  let h = '', warn = false, big = false;
  if (msg.t > 0) { h = msg.text; warn = msg.warn; }
  else if (!open) { h = T.lockedHint(p.need); warn = true; }
  else if (mode === 'idle') { h = st.n > 0 ? T.tapCast : T.empty; warn = st.n <= 0; }
  else if (mode === 'wait') h = T.wait;
  else if (mode === 'bite') { h = T.bite; warn = true; big = true; }
  else if (mode === 'reel') { h = reel.warn || reel.surge ? T.surge : T.reel; warn = !!(reel.warn || reel.surge); }
  const hint = $('hint');
  if (hint.textContent !== h) hint.textContent = h;
  hint.classList.toggle('warn', warn); hint.classList.toggle('big', big);
  const rv = $('reel');
  rv.hidden = mode !== 'reel';
  if (mode === 'reel') {
    const t = $('reel-t');
    t.style.width = `${Math.round(reel.t * 100)}%`;
    t.className = `fill${reel.t >= 0.85 ? ' red' : reel.t >= 0.6 ? ' yellow' : ''}`;
    $('reel-d').style.width = `${Math.round((1 - reel.d) * 100)}%`;
  }
}

function spriteUrl(c) { return srcOf(c.spr); }
function sizeImg(el, c, maxH) {
  // integer upscale of the file pixels so the art stays crisp
  const im = img[c.spr];
  if (!im) return;
  const k = Math.max(1, Math.min(2, Math.floor(Math.min(maxH / im.height, 280 / im.width))));
  el.width = im.width * k; el.height = im.height * k;
}
function fillCard() {
  const { c, cm, isNew, rec } = lastCatch;
  const h = $('card-h');
  h.textContent = isNew ? T.newEntry : rec ? T.record : T.caught;
  h.className = isNew || rec ? 'new' : '';
  const im = $('card-img');
  im.src = spriteUrl(c); sizeImg(im, c, 150);
  $('card-n').textContent = L(c.n);
  $('card-size').textContent = cm ? T.cm(cm) : '';
  $('card-d').textContent = L(c.d);
  $('card-ok').textContent = T.ok;
}
function showCard() {
  fillCard();
  $('card').hidden = false;
  setTimeout(() => $('card-ok').focus(), 50);
}
function fillStart() {
  $('start-t').textContent = T.title;
  $('start-sub').textContent = T.menuSub(T.places[place().id], T.times[phaseNow()]);
  $('start-how').textContent = T.howStart;
  $('start-go').textContent = T.go;
}
function startGame() {
  if ($('start').hidden) return;
  audio();
  started = true;
  $('start').hidden = true;
}
function closeCard() {
  $('card').hidden = true; jump = null; endLine(); spawnShadows();
}

// Book
let tab = 'fish', sel = null;
function condText(c) {
  const where = c.at.map((p) => T.places[p]).join(', ');
  const parts = [];
  if (c.time) parts.push(c.time.map((t) => T.times[t]).join(', '));
  if (c.day) parts.push(c.day.map((d) => T.days[d]).join(', '));
  return `${T.where}: ${where} · ${T.when}: ${parts.length ? parts.join(', ') : T.always}`;
}
function renderBook() {
  $('bk-title').textContent = T.bookTitle;
  $('bk-count').textContent = T.count(entries(), CATALOG.length);
  $('bk-close').textContent = T.close;
  for (const b of document.querySelectorAll('.tab')) {
    b.textContent = T[b.dataset.tab];
    b.classList.toggle('on', b.dataset.tab === tab);
  }
  const tc = todaysCatch();
  const grid = $('bk-grid');
  grid.innerHTML = '';
  for (const c of CATALOG.filter((x) => x.k === tab)) {
    const e = save.book[c.id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cell${e ? '' : ' unknown'}${sel === c.id ? ' sel' : ''}`;
    b.innerHTML = `<img src="${spriteUrl(c)}" alt="">${e ? `<span class="n">${e.n}</span>` : ''}${c === tc ? '<img class="st" src="sprites/icon_star.png" alt="">' : ''}`;
    b.addEventListener('click', () => { sel = c.id; renderBook(); });
    grid.appendChild(b);
  }
  const d = $('bk-detail');
  const c = sel && BY_ID[sel];
  if (!c || c.k !== tab) { d.innerHTML = `<span class="q">${T.pick}</span>`; return; }
  const e = save.book[c.id];
  const esc = (s) => s.replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  d.innerHTML = e
    ? `<b>${esc(L(c.n))}</b><span class="q">${esc(L(c.d))}</span><span>${T.caughtN(e.n)}${e.max ? ` · ${T.biggest(e.max)}` : ''}</span><span class="cond">${esc(condText(c))}</span>`
    : `<b>${T.unknown}</b><span class="cond">${esc(condText(c))}</span>`;
}
function openBook() { if (mode !== 'idle' || paused || !started) return; $('book').hidden = false; renderBook(); }
function closeBook() { $('book').hidden = true; }

function switchPlace(dir) {
  if (mode !== 'idle') return;
  const i = PLACES.indexOf(place()) + dir;
  if (i < 0 || i >= PLACES.length) return;
  save.place = PLACES[i].id; persist();
  spawnShadows(); hudKey = '';
}

// ---------------------------------------------------------------------------------------------
// Input: the first finger (or Space/Enter) holds the reel; other fingers neither start nor stop it
function press(id) {
  audio();
  if (paused || !started || !$('book').hidden || !$('card').hidden) return;
  if (!isOpen(place())) { say(T.lockedHint(place().need), true); return; }
  if (mode === 'idle') cast();
  else if (mode === 'wait' || mode === 'bite') strike(id);
  else if (mode === 'reel' && !holding) { holding = true; holdPtr = id; }
}
function lift(id) { if (id === holdPtr) { holding = false; holdPtr = null; } }
cv.addEventListener('pointerdown', (e) => { e.preventDefault(); press(e.pointerId); });
window.addEventListener('pointerup', (e) => lift(e.pointerId));
window.addEventListener('pointercancel', (e) => lift(e.pointerId));
$('prev').addEventListener('click', () => { audio(); switchPlace(-1); });
$('next').addEventListener('click', () => { audio(); switchPlace(1); });
$('bookbtn').addEventListener('click', () => { audio(); openBook(); });
$('bk-close').addEventListener('click', closeBook);
$('book').addEventListener('click', (e) => { if (e.target === $('book')) closeBook(); });
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => { tab = b.dataset.tab; renderBook(); });
$('card-ok').addEventListener('click', closeCard);
$('start-go').addEventListener('click', startGame);

const menu = mountMenu(document.body, {
  lang: () => lang,
  setLang: (l) => { lang = l; T = TEXT[l]; try { localStorage.setItem('ph.lang', l); } catch { /* ignore */ } applyLang(); },
  group: () => false,
  title: () => T.title,
  subtitle: () => T.menuSub(T.places[place().id], T.times[phaseNow()]),
  stats: () => {
    const big = Math.max(0, ...Object.values(save.book).map((e) => e.max || 0));
    return [[T.stEntries, `${entries()}/${CATALOG.length}`], [T.stCatches, save.total], [T.stBiggest, big ? T.cm(big) : '-'], [T.stPlace, stock(place().id).n + '/' + STOCK_MAX]];
  },
  audio: {
    master: { get: () => AUD.master, set: (v) => setAud({ master: v }) },
    music: { get: () => AUD.music, set: (v) => setAud({ music: v }) },
    sfx: { get: () => AUD.sfx, set: (v) => setAud({ sfx: v }) },
    muted: () => AUD.muted, toggleMute,
    vibrate: vibration,
  },
  allGames: true,
  scores: false, // the book stays on this device
  keys: () => T.keys,
  touch: () => T.touch,
  // the red button only while a cast is out; the way back is the fixed "All games" link
  leave: () => (['cast', 'wait', 'bite', 'reel'].includes(mode) ? { label: T.giveUp, hint: T.giveUpHint } : {}),
  onLeave: () => { scare(); endLine(); },
  onOpen: () => { menuOpen = true; setPaused(); },
  onClose: () => { menuOpen = false; setPaused(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => AUD.musicOn, toggle: toggleMusic },
  sound: { on: () => !AUD.muted, toggle: toggleMute },
  menu: { onClick: () => { audio(); menu.open(); } },
  touchMusic: true,
});
// held sideways the scene is too small: a hint covers it and the game waits
const rot = rotateHint({ lang: () => lang, onChange: (on) => { rotated = on; setPaused(); } });
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  hudKey = '';
  menu.refresh?.(); sys.refresh?.(); rot.refresh();
  fillStart();
  if (!$('card').hidden) fillCard();
  if (!$('book').hidden) renderBook();
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!$('book').hidden) { closeBook(); return; }
    if (!$('card').hidden) { closeCard(); return; }
    menu.toggle(); return;
  }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyN') { toggleMusic(); return; }
  if (paused) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (!$('start').hidden) { startGame(); return; }
    if (!$('card').hidden) { closeCard(); return; }
    press('key');
  } else if (!started) return;
  else if (e.code === 'ArrowLeft') switchPlace(-1);
  else if (e.code === 'ArrowRight') switchPlace(1);
  else if (e.code === 'KeyB') { if ($('book').hidden) openBook(); else closeBook(); }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') lift('key'); });
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (document.hidden) { holding = false; holdPtr = null; } else hudKey = ''; applyAudio(); });

// ---------------------------------------------------------------------------------------------
applyLang();
resize();
await loadAll();
spawnShadows();
// HerpDerp v6: fixed 30 Hz simulation, drawing interpolates the bobber between ticks.
const TICK = 1 / 30;
let prev = performance.now(), acc = 0;
function loop(now) {
  acc += Math.min(0.25, (now - prev) / 1000); prev = now;
  while (acc >= TICK) {
    if (bob) { bob.px = bob.x; bob.py = bob.y; }
    update(TICK);
    acc -= TICK;
  }
  alpha = acc / TICK;
  frame();
  updateHud();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// test hook for headless checks (local copy only)
if (testHooks()) {
  window.__angeln = {
    get mode() { return mode; }, get reel() { return reel; }, get hooked() { return hooked; }, get holding() { return holding; },
    get paused() { return paused; }, get started() { return started; }, get z() { return z; }, get rotated() { return rotated; }, save,
    catalog: CATALOG, rollCatch, todaysCatch, phaseNow, dayNow, get lounge() { return lounge; },
    // lands the given catch as if it had been reeled in
    testCatch(id) {
      bob = { x: 180, y: 250, sx: 180, sy: 250, tx: 180, ty: 250, frame: 0 };
      hooked = BY_ID[id]; mode = 'reel'; reel = { t: 0, d: 0, surge: 0, warn: 0, next: 9, slack: 0, s: 1, junk: false };
      landed();
    },
  };
}
