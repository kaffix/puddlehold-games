// Heuballen: a block puzzle in a barn loft. Drag one of three bale shapes onto the 8 x 8 loft;
// full rows and columns are carted away. The rules live in sim.js.
import { Heu, SHAPES, N } from './sim.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { buzz, DEVICE_ONLY, phoneDpr, snapZoom, testHooks, vibration } from '../js/phone.js';
import { sharp } from '../js/prescale.js';

const TEXT = {
  de: {
    title: 'Heuballen', best: 'Rekord', streak: 'Serie',
    introTitle: 'Willkommen auf dem Heuboden!',
    introBody: 'Zieh die Heuballen von unten auf den Heuboden.\nEine volle Reihe oder Spalte wird abgeholt und gibt Punkte.\nRäumst du mehrmals kurz nacheinander, wächst deine Serie.\n\nPasst keiner der drei Ballen mehr, ist der Heuboden voll.',
    go: 'Los geht’s',
    lines: ['', 'Reihe!', 'Doppelt!', 'Dreifach!', 'Vierfach!', 'Fünffach!', 'Sechsfach!'],
    streakUp: 'Serie ×{n}', empty: 'Heuboden leer! +{p}',
    overTitle: 'Der Heuboden ist voll!', gaveUp: 'Aufgegeben', record: 'Neuer Rekord!',
    again: 'Nochmal', home: 'Alle Spiele',
    score: 'Punkte', cleared: 'Abgeholte Reihen', placed: 'Ballen gelegt',
    menuSub: '{n} Ballen auf dem Boden', leave: 'Aufgeben', leaveHint: 'Die Runde endet hier. Punkte und Rekord bleiben.',
    keys: [['Ziehen mit der Maus', 'Ballen legen'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Ziehen', 'Ballen legen'], ['☰', 'Menü']],
  },
  en: {
    title: 'Hay Bales', best: 'Best', streak: 'Streak',
    introTitle: 'Welcome to the hayloft!',
    introBody: 'Drag the hay bales from below onto the loft.\nA full row or column is carted away for points.\nClear again and again in quick succession to grow your streak.\n\nWhen none of the three bales fits, the loft is full.',
    go: 'Let’s go',
    lines: ['', 'Row!', 'Double!', 'Triple!', 'Quadruple!', 'Fivefold!', 'Sixfold!'],
    streakUp: 'Streak ×{n}', empty: 'Loft cleared! +{p}',
    overTitle: 'The hayloft is full!', gaveUp: 'Given up', record: 'New record!',
    again: 'Again', home: 'All games',
    score: 'Score', cleared: 'Rows carted off', placed: 'Bales placed',
    menuSub: '{n} bales on the loft', leave: 'Give up', leaveHint: 'The round ends here. Score and best are kept.',
    keys: [['Drag with the mouse', 'Place a bale'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag', 'Place a bale'], ['☰', 'Menu']],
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
  sys?.refresh();
}
const $ = (id) => document.getElementById(id);

// --- images: own bale and loft sprites (scripts/make-heu.py), painted HerpDerp props around ---
const img = {};
const OWN = ['cell', 'glow', 'beam_h', 'beam_v', 'corner', ...[0, 1, 2, 3, 4, 5].flatMap((k) => [`bale_${k}`, `mini_${k}`])];
const HD = ['tex_grass', 'tex_hay', 'hay', 'cart_hay', 'sacks', 'woodpile', 'fence', 'bush', 'bush2', 'barrels', 'crate',
  'hen_idle1', 'hen_idle2', 'peasant_idle1', 'peasant_idle2', 'peasant_idle3', 'peasant_idle4',
  'drop_dust_0', 'drop_dust_1', 'drop_dust_2', 'drop_dust_3', 'drop_dust_4', 'fx_levelup_0', 'fx_levelup_1', 'fx_levelup_2', 'fx_levelup_3'];
const loadOne = (k, src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { img[k] = im; res(); };
  im.onerror = () => res();
  im.src = src;
});
const loadAll = () => Promise.all([
  ...OWN.map((k) => loadOne(k, `sprites/${k}.png`)),
  ...HD.map((k) => loadOne(k, `../assets/herpderp/${k}.png`)),
]);

// --- world (units, one art pixel of the own sprites each): loft board on top, tray below ---
const WW = 340, WH = 452;
const CELL = 36, MINI = 18;
const BX = (WW - N * CELL) / 2, BY = 14;           // top-left of the loft's first cell
const TRAY_Y = 330, TRAY_H = 110, TRAY_X0 = 14, TRAY_X1 = WW - 14;
const SLOT_W = (TRAY_X1 - TRAY_X0) / 3;
// Painted HerpDerp props on the grass around the loft (native size): [key, x, foot y]
const DECOR = [
  ['bush2', -40, -10], ['woodpile', 50, -14], ['fence', 150, -18], ['hay', 250, -12], ['bush', WW + 40, -6],
  ['barrels', -30, 250], ['sacks', WW + 26, 200], ['bush', -50, 120], ['crate', WW + 30, 300],
  ['cart_hay', 70, 530], ['fence', 190, 512], ['sacks', 286, 524], ['bush2', WW + 60, 520], ['bush', -60, 540],
];
// figures that move a little: the farmer watching and a hen pecking
const FOLK = [
  { frames: ['peasant_idle1', 'peasant_idle2', 'peasant_idle3', 'peasant_idle4'], fps: 4, x: 150 + 6, y: 548, flip: false },
  { frames: ['hen_idle1', 'hen_idle2'], fps: 3, x: 244, y: 548, flip: true },
];

// --- save: best score and the running game, so closing the tab loses nothing ---
const KEY = 'ph.heu.v1';
const saved = { best: 0, intro: false, run: null };
try {
  // a damaged save starts fresh: only plain numbers and objects are taken over (the run is checked by Heu.load)
  const r = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (r && typeof r === 'object') {
    if (Number.isFinite(r.best) && r.best > 0) saved.best = Math.floor(r.best);
    saved.intro = r.intro === true;
    saved.run = r.run && typeof r.run === 'object' ? r.run : null;
  }
} catch { /* first visit */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };
// the record counts once a round ends; until then the running score is compared on the fly
const bestNow = () => Math.max(saved.best, game?.score ?? 0);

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
const sfx = {
  lift: () => tone(420, 560, 0.06, 'triangle', 0.06),
  place: () => { tone(160, 90, 0.09, 'triangle', 0.1); tone(90, 60, 0.12, 'sine', 0.08); },
  back: () => tone(300, 200, 0.08, 'triangle', 0.05),
  clear: (lines, streak) => {
    const base = 440 * 2 ** (Math.min(streak - 1, 7) * 2 / 12);
    for (let i = 0; i < Math.min(lines + 1, 5); i++) tone(base * 2 ** (i * 4 / 12), base * 2 ** (i * 4 / 12) * 1.02, 0.1, 'square', 0.05, i * 0.06);
  },
  empty: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  over: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.2, 'sawtooth', 0.05, i * 0.16)),
};

// --- canvas and camera ---
const cv = $('game');
const cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, S = 1, P = 1, OX = 0, OY = 0;
let bgLayer = null;
let dirty = true; // a redraw is due although nothing animates (resize)
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H); // HerpDerp v6 pixel budget
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const top = $('topbar').getBoundingClientRect().bottom + 4;
  const bottom = H - 6;
  // whole device pixels per world unit (v6), below 2 also 1.5 so a small phone keeps a big loft (HB-01)
  const fit = Math.min(cv.width / (WW + 8), (bottom - top) * DPR / WH);
  P = snapZoom(fit);
  S = P / DPR;
  OX = Math.round((W - WW * S) / 2 * DPR) / DPR;
  // a little above the middle, so the thumb area below the tray stays free on tall phones
  const spare = bottom - top - WH * S;
  OY = Math.round((top + Math.max(0, spare * 0.4)) * DPR) / DPR;
  buildLayer();
  dirty = true;
}
const wx = (x) => OX + x * S, wy = (y) => OY + y * S;
const dev = (v) => Math.round(v * DPR);

// Own pixel sprites are 2x files of 1-unit art pixels: drawn at P device pixels per art pixel.
// Edges are rounded, not sizes, so neighbours meet without gaps when P is 1.5.
function own(c, key, x, y) {
  const im = img[key]; if (!im) return;
  const dx = dev(wx(x)), dy = dev(wy(y));
  c.drawImage(im, dx, dy, dev(wx(x + im.width / 2)) - dx, dev(wy(y + im.height / 2)) - dy);
}
function tile(c, key, x, y, w, h) {
  const im = img[key]; if (!im) return;
  const tw = im.width / 2, th = im.height / 2;
  for (let ty = y; ty < y + h; ty += th) {
    for (let tx = x; tx < x + w; tx += tw) {
      const cw = Math.min(tw, x + w - tx), ch = Math.min(th, y + h - ty);
      const dx = dev(wx(tx)), dy = dev(wy(ty));
      c.drawImage(im, 0, 0, cw * 2, ch * 2, dx, dy, dev(wx(tx + cw)) - dx, dev(wy(ty + ch)) - dy);
    }
  }
}
// HerpDerp v6 draws a sprite pixel on whole device pixels. qOf turns the wanted device pixels per
// file pixel into such a step (an enlargement is always whole; textures round down so the tiles fit).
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
function blit(c, im, dx, dy, q, { flip = false, center = false, anim = false } = {}) {
  const w = Math.round(im.width * q), h = Math.round(im.height * q);
  const x0 = Math.round(dx) - Math.round(w / 2);
  const y0 = Math.round(dy) - (center ? Math.round(h / 2) : h);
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
  const x0 = dev(wx(x)), y0 = dev(wy(y)), x1 = dev(wx(x + w)), y1 = dev(wy(y + h));
  c.imageSmoothingEnabled = !crisp(q);
  for (let ty = y0; ty < y1; ty += step) for (let tx = x0; tx < x1; tx += step) {
    const cw = Math.min(step, x1 - tx), ch = Math.min(step, y1 - ty);
    c.drawImage(im, 0, 0, cw / q, ch / q, tx, ty, cw, ch);
  }
}
// A wooden frame of beams with corner posts around a box (units).
function beams(c, x, y, w, h) {
  c.imageSmoothingEnabled = false;
  tile(c, 'beam_h', x - 12, y - 12, w + 24, 12);
  tile(c, 'beam_h', x - 12, y + h, w + 24, 12);
  tile(c, 'beam_v', x - 12, y - 12, 12, h + 24);
  tile(c, 'beam_v', x + w, y - 12, 12, h + 24);
  for (const [px, py] of [[x - 14, y - 14], [x + w - 2, y - 14], [x - 14, y + h - 2], [x + w - 2, y + h - 2]]) own(c, 'corner', px, py);
}
function buildLayer() {
  bgLayer = document.createElement('canvas');
  bgLayer.width = cv.width; bgLayer.height = cv.height;
  const b = bgLayer.getContext('2d');
  // grass all around, reaching past the world box to the screen edges
  texture(b, 'tex_grass', -OX / S - 64, -OY / S - 64, W / S + 128, H / S + 128);
  for (const [k, x, y] of DECOR) if (img[k]) blit(b, img[k], dev(wx(x)), dev(wy(y)), qFit(P / 2));
  // the loft: plank cells inside a beam frame
  b.imageSmoothingEnabled = false;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) own(b, 'cell', BX + c * CELL, BY + r * CELL);
  beams(b, BX, BY, N * CELL, N * CELL);
  // the tray: loose hay on the ground, framed the same way
  texture(b, 'tex_hay', TRAY_X0, TRAY_Y, TRAY_X1 - TRAY_X0, TRAY_H);
  beams(b, TRAY_X0, TRAY_Y, TRAY_X1 - TRAY_X0, TRAY_H);
}

// --- game state ---
let game = null, over = false, paused = true, started = false, time = 0;
let res = null;            // the finished round shown in the result window: { gaveUp, record, score, best, lines }
let hand = null;           // the bale being dragged: { id (pointer), i, x, y (top-left, units), r, c (snap or null), lift }
let returning = [];        // bales sliding back to the tray after an invalid drop
let landing = new Map();   // board index -> seconds since it landed (little hop)
let fading = [];           // cleared bales: { idx, k, t }
let fx = [], floaters = [];
let bannerT = 0;

function newGame() {
  game = new Heu();
  res = null;
  over = false; hand = null; returning = []; landing = new Map(); fading = []; fx = []; floaters = [];
  saved.run = game.toJSON(); store();
  updateHud(true);
}
function resume() {
  try { if (saved.run) { game = new Heu({ state: saved.run }); if (!game.over) return true; } } catch { /* broken save */ }
  return false;
}

// tray slot geometry: piece drawn with MINI cells, centred in its third of the tray
function slotBox(i) {
  const x = TRAY_X0 + SLOT_W * i;
  return { x, y: TRAY_Y, w: SLOT_W, h: TRAY_H };
}
function trayOrigin(i, s) {
  const sh = SHAPES[s], b = slotBox(i);
  return { x: Math.round(b.x + (b.w - sh.cols * MINI) / 2), y: Math.round(b.y + (b.h - sh.rows * MINI) / 2) };
}

// --- input: drag a bale from the tray onto the loft ---
const toWorld = (e) => ({ x: (e.clientX - OX) / S, y: (e.clientY - OY) / S });
function snapOf(s, x, y) {
  const c = Math.round((x - BX) / CELL), r = Math.round((y - BY) / CELL);
  return game.fits(s, r, c) ? { r, c } : null;
}
function moveHand(e) {
  const p = toWorld(e), sh = SHAPES[game.tray[hand.i].s];
  // the finger sits under the bale so the bale stays visible; the mouse holds it in the middle
  hand.x = Math.round(p.x - sh.cols * CELL / 2);
  hand.y = Math.round(p.y - sh.rows * CELL - hand.lift);
  const sn = snapOf(game.tray[hand.i].s, hand.x, hand.y);
  hand.r = sn?.r ?? null; hand.c = sn?.c ?? null;
}
cv.addEventListener('pointerdown', (e) => {
  audio(); e.preventDefault();
  if (paused || over || hand) return; // a second finger never takes over the bale (HB-02)
  const p = toWorld(e);
  if (p.y < TRAY_Y - 20 || p.y > TRAY_Y + TRAY_H + 20) return;
  const i = Math.max(0, Math.min(2, Math.floor((p.x - TRAY_X0) / SLOT_W)));
  if (!game.tray[i]) return;
  returning = returning.filter((b) => b.i !== i);
  hand = { id: e.pointerId, i, x: 0, y: 0, r: null, c: null, lift: e.pointerType === 'mouse' ? -SHAPES[game.tray[i].s].rows * CELL / 2 : 30 };
  moveHand(e);
  cv.setPointerCapture?.(e.pointerId);
  sfx.lift();
});
cv.addEventListener('pointermove', (e) => { if (hand && !paused && e.pointerId === hand.id) moveHand(e); });
function release(e) {
  if (!hand || (e.pointerId != null && e.pointerId !== hand.id)) return;
  if (e.type === 'pointerup' && !paused) moveHand(e);
  const h = hand; hand = null;
  if (h.r != null && e.type === 'pointerup' && !paused) { drop(h.i, h.r, h.c); return; }
  const o = trayOrigin(h.i, game.tray[h.i].s);
  returning.push({ i: h.i, x: h.x, y: h.y, tx: o.x, ty: o.y, t: 0 });
  sfx.back();
}
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (windowOpen()) return;
    menu.toggle(); e.preventDefault(); return;
  }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if ((e.code === 'Space' || e.code === 'Enter') && windowOpen()) {
    if (e.target === $('btnHome')) return; // the link keeps its own Enter
    e.preventDefault();
    if (!e.repeat) mainButton().click();
  }
});

function drop(i, r, c) {
  const res = game.place(i, r, c);
  if (!res) return;
  sfx.place();
  for (const idx of res.placed) landing.set(idx, 0);
  const L = res.rows.length + res.cols.length;
  if (L) {
    // carted off from the dropped bale outwards along each line
    const cr = res.placed.reduce((s, idx) => s + Math.floor(idx / N), 0) / res.placed.length;
    const cc = res.placed.reduce((s, idx) => s + (idx % N), 0) / res.placed.length;
    for (const { idx, k } of res.cleared) {
      const d = Math.abs(Math.floor(idx / N) - cr) + Math.abs((idx % N) - cc);
      fading.push({ idx, k, t: -d * 0.025 });
      landing.delete(idx);
    }
    sfx.clear(L, res.streak); buzz(L > 1 ? [20, 30, 20] : 20);
    const mid = centreOf(res.placed);
    floaters.push({ text: `+${res.points}`, x: mid.x, y: mid.y, t: 0, big: L > 1 });
    say(T.lines[Math.min(L, T.lines.length - 1)] + (res.streak > 1 ? `  ${T.streakUp.replace('{n}', Math.min(res.streak, 8))}` : ''));
    if (res.empty) { sfx.empty(); setTimeout(() => say(T.empty.replace('{p}', 300)), 700); }
  } else {
    const mid = centreOf(res.placed);
    floaters.push({ text: `+${res.points}`, x: mid.x, y: mid.y, t: 0, small: true });
  }
  for (const idx of res.placed) puff(idx, 0.6);
  saved.run = game.toJSON(); store();
  updateHud();
  if (res.over) gameOver();
}
function centreOf(list) {
  let x = 0, y = 0;
  for (const idx of list) { x += BX + (idx % N + 0.5) * CELL; y += BY + (Math.floor(idx / N) + 0.5) * CELL; }
  return { x: x / list.length, y: y / list.length };
}
function puff(idx, size, delay = 0) {
  fx.push({ kind: 'dust', x: BX + (idx % N + 0.5) * CELL, y: BY + (Math.floor(idx / N) + 1) * CELL, t: -delay, size, flip: Math.random() < 0.5 });
}
function say(text) {
  $('banner').textContent = text;
  $('banner').classList.remove('hidden');
  bannerT = 1.4;
}

// --- HUD ---
let lastHud = '';
function updateHud(force = false) {
  const key = `${game?.score}|${bestNow()}|${game?.streak}|${lang}`;
  if (!force && key === lastHud) return;
  lastHud = key;
  $('scoreNum').textContent = game?.score ?? 0;
  $('bestNum').textContent = bestNow();
  const st = game?.streak ?? 0;
  $('streakBox').classList.toggle('hidden', st < 2);
  $('streakNum').textContent = `×${Math.min(st, 8)}`;
}
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  $('bestLbl').textContent = T.best;
  $('streakLbl').textContent = T.streak;
  fillScreens();
  updateHud(true);
}
// --- start and result windows (shared look from ../css/phone.css); refilled when the language changes ---
const windowOpen = () => !$('start').classList.contains('hidden') || !$('result').classList.contains('hidden');
const mainButton = () => ($('start').classList.contains('hidden') ? $('btnAgain') : $('btnGo'));
function fillScreens() {
  $('startTitle').textContent = T.title;
  $('startSub').textContent = T.introTitle;
  $('startHow').textContent = T.introBody;
  $('btnGo').textContent = T.go;
  $('btnAgain').textContent = T.again;
  $('btnHome').textContent = T.home;
  $('resNote').textContent = DEVICE_ONLY[lang];
  if (!res) return;
  $('resTitle').textContent = res.gaveUp ? T.gaveUp : T.overTitle;
  $('resRecord').textContent = T.record;
  $('resRecord').hidden = !res.record;
  const box = $('resStats');
  box.replaceChildren();
  for (const [label, v] of [[T.score, res.score], [T.best, res.best], [T.cleared, res.lines]]) {
    const row = document.createElement('div'), b = document.createElement('b');
    row.className = 'row'; b.textContent = v;
    row.append(label, b);
    box.append(row);
  }
}
function showStart() {
  fillScreens();
  $('start').classList.remove('hidden');
  paused = true;
}
function showResult() {
  fillScreens();
  $('result').classList.remove('hidden');
  paused = true;
}
function closeWindows() {
  audio();
  $('start').classList.add('hidden'); $('result').classList.add('hidden');
  paused = menu.isOpen();
}
$('btnGo').addEventListener('click', () => { closeWindows(); saved.intro = true; store(); });
$('btnAgain').addEventListener('click', () => { closeWindows(); newGame(); });
function hurt() { // HerpDerp v6 hit edge, here as the "loft is full" signal
  const el = $('hurt-edge');
  el.style.transition = 'none'; el.style.opacity = '0.8';
  requestAnimationFrame(() => { el.style.transition = 'opacity .9s'; el.style.opacity = '0'; });
}
// gaveUp: the player ended the round from the menu; no crash sound, the result comes at once
function gameOver(gaveUp = false) {
  if (over) return;
  over = true; hand = null;
  // a record needs more points than the old one, a tie is not one (HB-03)
  const record = game.score > saved.best;
  saved.best = bestNow();
  saved.run = null; store();
  res = { gaveUp, record, score: game.score, best: saved.best, lines: game.lines };
  if (gaveUp) { showResult(); return; }
  hurt(); sfx.over(); buzz([60, 40, 90]);
  setTimeout(() => { if (over && res) showResult(); }, 1100);
}

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => T.menuSub.replace('{n}', game ? game.filled() : 0),
  stats: () => [[T.score, game?.score ?? 0], [T.best, bestNow()], [T.cleared, game?.lines ?? 0], [T.placed, game?.moves ?? 0]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); }, vibrate: vibration },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true,
  scores: false, // the record stays on this device
  // the red button only while a round runs: it ends the round, the result window follows
  leave: () => (started && !over && !windowOpen() ? { label: T.leave, hint: T.leaveHint } : {}),
  onLeave: () => { paused = false; gameOver(true); },
  onOpen: () => { paused = true; if (hand) release({ type: 'pointercancel' }); },
  onClose: () => { paused = windowOpen(); },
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
  if (document.hidden && started && !over && !menu.isOpen() && !windowOpen()) menu.open();
});

// --- drawing ---
function bale(k, x, y, mini = false) { own(cx, `${mini ? 'mini' : 'bale'}_${k}`, x, y); }
function drawBoard(dt) {
  for (let idx = 0; idx < N * N; idx++) {
    const k = game.grid[idx]; if (k < 0) continue;
    let hop = 0;
    if (landing.has(idx)) {
      const t = landing.get(idx) + dt;
      if (t > 0.14) landing.delete(idx); else { landing.set(idx, t); hop = Math.round(5 * (1 - t / 0.14)); }
    }
    if (over) cx.globalAlpha = 0.55;
    bale(k, BX + (idx % N) * CELL, BY + Math.floor(idx / N) * CELL - hop);
    cx.globalAlpha = 1;
  }
  // cleared bales jump up and fade, then leave a puff of chaff
  for (const f of fading) {
    const t0 = f.t; f.t += dt;
    if (t0 < 0 && f.t >= 0) puff(f.idx, 0.9);
    if (f.t < 0) { bale(f.k, BX + (f.idx % N) * CELL, BY + Math.floor(f.idx / N) * CELL); continue; }
    cx.globalAlpha = Math.max(0, 1 - f.t / 0.22);
    bale(f.k, BX + (f.idx % N) * CELL, BY + Math.floor(f.idx / N) * CELL - Math.round(f.t * 40));
    cx.globalAlpha = 1;
  }
  fading = fading.filter((f) => f.t < 0.22);
}
function drawPreview() {
  if (!hand || hand.r == null) return;
  const p = game.tray[hand.i], sh = SHAPES[p.s];
  const { rows, cols } = game.wouldClear(p.s, hand.r, hand.c);
  // lines this drop would complete light up
  for (const r of rows) for (let c = 0; c < N; c++) own(cx, 'glow', BX + c * CELL, BY + r * CELL);
  for (const c of cols) for (let r = 0; r < N; r++) if (!rows.includes(r)) own(cx, 'glow', BX + c * CELL, BY + r * CELL);
  cx.globalAlpha = 0.45;
  for (const [dr, dc] of sh.cells) bale(p.k, BX + (hand.c + dc) * CELL, BY + (hand.r + dr) * CELL);
  cx.globalAlpha = 1;
}
function drawTray(dt) {
  for (let i = 0; i < 3; i++) {
    const p = game.tray[i]; if (!p || hand?.i === i) continue;
    const back = returning.find((b) => b.i === i);
    const sh = SHAPES[p.s];
    if (back) {
      back.t += dt;
      const a = Math.min(1, back.t / 0.16);
      // slides back at full size, then sits in the tray small again
      if (a < 1) {
        const x = Math.round(back.x + (back.tx - back.x) * a), y = Math.round(back.y + (back.ty - back.y) * a);
        for (const [dr, dc] of sh.cells) bale(p.k, x + dc * CELL, y + dr * CELL);
        continue;
      }
    }
    const o = trayOrigin(i, p.s);
    if (!over && !game.anyFit(p.s)) cx.globalAlpha = 0.4; // this one has no place left
    for (const [dr, dc] of sh.cells) bale(p.k, o.x + dc * MINI, o.y + dr * MINI, true);
    cx.globalAlpha = 1;
  }
  returning = returning.filter((b) => b.t < 0.16 && game.tray[b.i]);
}
function drawHand() {
  if (!hand) return;
  const p = game.tray[hand.i]; if (!p) return;
  for (const [dr, dc] of SHAPES[p.s].cells) bale(p.k, hand.x + dc * CELL, hand.y + dr * CELL);
}
function drawFolk() {
  for (const f of FOLK) {
    const key = f.frames[Math.floor(time * f.fps) % f.frames.length], im = img[key];
    if (im) blit(cx, im, dev(wx(f.x)), dev(wy(f.y)), qFit(P / 2), { flip: f.flip });
  }
}
function drawFx(dt) {
  for (const f of fx) {
    f.t += dt;
    if (f.t < 0) continue;
    const i = Math.min(4, Math.floor(f.t / 0.06)), im = img[`drop_dust_${i}`];
    if (!im) continue;
    cx.globalAlpha = Math.max(0, 1 - f.t / 0.3);
    blit(cx, im, dev(wx(f.x)), dev(wy(f.y)), qOf(CELL * f.size * 1.4 / im.width * P), { flip: f.flip });
  }
  cx.globalAlpha = 1;
  fx = fx.filter((f) => f.t < 0.34);
}
function drawFloaters(dt) {
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.textAlign = 'center';
  for (const f of floaters) {
    f.t += dt;
    const px = f.big ? 2 * 56 / 3 : 56 / 3;
    cx.font = `700 ${Math.round((px) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    cx.globalAlpha = Math.max(0, 1 - f.t / 1.0);
    const y = wy(f.y - f.t * 36);
    cx.lineWidth = 3; cx.strokeStyle = '#2b1a0e';
    cx.strokeText(f.text, wx(f.x), y);
    cx.fillStyle = f.small ? '#fff6dc' : '#ffd43a';
    cx.fillText(f.text, wx(f.x), y);
  }
  cx.globalAlpha = 1;
  cx.setTransform(1, 0, 0, 1, 0, 0);
  floaters = floaters.filter((f) => f.t < 1.0);
}
function draw(dt) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (bgLayer) cx.drawImage(bgLayer, 0, 0);
  cx.imageSmoothingEnabled = false;
  drawFolk();
  cx.imageSmoothingEnabled = false;
  drawBoard(dt);
  drawPreview();
  drawTray(dt);
  drawHand();
  drawFx(dt);
  drawFloaters(dt);
}

// --- loop ---
let last = performance.now(), lastSig = '', redraws = 0;
// everything a still picture shows: the two idle figures' frames, the loft, the tray
function stillSig() {
  const fr = FOLK.map((f) => Math.floor(time * f.fps) % f.frames.length).join('');
  return `${fr}|${over}|${game.grid.join(',')}|${game.tray.map((t) => (t ? `${t.s}.${t.k}` : '-')).join(',')}`;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
  // redraw only when something moves or changed (HB-05): bales and fx animate, the rest is a still picture
  const sig = stillSig();
  if (hand || returning.length || fading.length || fx.length || floaters.length || landing.size || dirty || sig !== lastSig) {
    draw(paused ? 0 : dt);
    lastSig = sig; dirty = false; redraws++;
  }
  requestAnimationFrame(frame);
}

// Test hook for Playwright checks and screenshots, only on a local copy (X-20).
if (testHooks()) {
  window.__heu = {
    get game() { return game; }, get over() { return over; }, get hand() { return hand; }, get res() { return res; },
    get P() { return P; }, get DPR() { return DPR; },
    place: (i, r, c) => drop(i, r, c), newGame,
    set: (grid, tray) => { game.grid = grid.slice(); if (tray) game.tray = tray.map((t) => (t ? { ...t } : null)); game.over = false; over = false; updateHud(true); },
    cellAt: (r, c) => ({ x: wx(BX + (c + 0.5) * CELL), y: wy(BY + (r + 0.5) * CELL) }),
    slotAt: (i) => { const b = slotBox(i); return { x: wx(b.x + b.w / 2), y: wy(b.y + b.h / 2) }; },
    redraws: () => redraws,
  };
}

applyLang();
if (!resume()) newGame();
updateHud(true);
window.addEventListener('resize', resize);
await loadAll();
// start window art at 1x: three small bales and the hen from the farm
for (const [src, cls] of [['sprites/mini_0.png', ''], ['sprites/mini_2.png', ''], ['sprites/mini_4.png', ''], ['../assets/herpderp/hen_idle1.png', 'flip']]) {
  const im = new Image();
  im.src = src; im.alt = '';
  if (cls) im.className = cls;
  $('startArt').append(im);
}
resize();
started = true;
if (!saved.intro) {
  showStart();
} else {
  paused = false;
}
requestAnimationFrame(frame);
