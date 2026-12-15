// Marktstau: the market square is jammed with geese, sheep, pigs, farmers and ox wagons.
// Tap one and it walks the way it faces: off the square if the lane is clear, otherwise it
// bumps into the first one in its way, walks back and costs a heart. Clear the square.
// Rules and level generator live in shared/stau.js. Looks and HUD follow HerpDerp v6 and the
// shared Puddlehold menu like the other phone games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { buzz, vibration, testHooks, rotateHint } from '../js/phone.js';
import { DIRS, HEARTS, generate, tryMove, removePiece, freePieces, cellsOf } from '../shared/stau.js';

const TEXT = {
  de: {
    title: 'Marktstau', level: 'Level', left: 'Noch',
    introTitle: 'Stau auf dem Markt!',
    introBody: 'Tippe ein Tier oder einen Ochsenkarren an: Es läuft in Pfeilrichtung los.\nIst der Weg frei, verlässt es den Markt.\nSteht jemand im Weg, gibt es Gedränge und du verlierst ein Herz.\n\nRäum den ganzen Markt, bevor die drei Herzen weg sind.',
    go: 'Los geht’s', winTitle: 'Markt frei!', winBody: 'Level {n} geschafft.', next: 'Nächstes Level', again: 'Nochmal',
    failTitle: 'Zu viel Gedränge!', failBody: 'Die Herzen sind weg. Versuch Level {n} noch einmal.', retry: 'Nochmal versuchen',
    giveTitle: 'Aufgegeben', giveBody: 'Das Level ist abgebrochen. Level {n} beginnt von vorn, deine Sterne bleiben.',
    loading: 'Lädt …',
    home: 'Alle Spiele', hint: 'Hinweis', hintCost: 'Mit Hinweis gibt es höchstens 2 Sterne', restart: 'Level neu starten',
    bump: 'Gedränge!', lastHeart: 'Letztes Herz!',
    stars: 'Sterne', best: 'Bestes Level', pieces: 'Übrig', menuSub: 'Level {n}',
    leave: 'Aufgeben', leaveHint: 'Das Level endet ohne Sterne. Level, Sterne und Bestwert bleiben, du kannst es neu versuchen.',
    keys: [['Klick', 'Losschicken'], ['H', 'Hinweis'], ['R', 'Neu starten'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Tippen', 'Losschicken'], ['Laterne', 'Hinweis'], ['Pfeil', 'Neu starten'], ['☰', 'Menü']],
  },
  en: {
    title: 'Market Jam', level: 'Level', left: 'Left',
    introTitle: 'The market is jammed!',
    introBody: 'Tap an animal or an ox cart: it walks the way its arrow points.\nIf the way is clear, it leaves the market.\nIf someone is in the way, there is a crush and you lose a heart.\n\nClear the whole market before your three hearts are gone.',
    go: 'Let’s go', winTitle: 'Market cleared!', winBody: 'Level {n} done.', next: 'Next level', again: 'Again',
    failTitle: 'Too much crush!', failBody: 'Your hearts are gone. Try level {n} again.', retry: 'Try again',
    giveTitle: 'Gave up', giveBody: 'The level is over. Level {n} starts again, your stars stay.',
    loading: 'Loading …',
    home: 'All games', hint: 'Hint', hintCost: 'With a hint you get at most 2 stars', restart: 'Restart level',
    bump: 'Crush!', lastHeart: 'Last heart!',
    stars: 'Stars', best: 'Best level', pieces: 'Left', menuSub: 'Level {n}',
    leave: 'Give up', leaveHint: 'The level ends without stars. Level, stars and best stay, you can try it again.',
    keys: [['Click', 'Send off'], ['H', 'Hint'], ['R', 'Restart'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Tap', 'Send off'], ['Lantern', 'Hint'], ['Arrow', 'Restart'], ['☰', 'Menu']],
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
const setLoading = (on) => $('loading').classList.toggle('hidden', !on);

// --- save ---
const KEY = 'ph.stau.v1';
let saved = { level: 1, best: 1, stars: {}, intro: false };
try {
  // take only sane values from storage, a broken or edited save must not break the game
  const raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  const lv = (v) => (Number.isInteger(v) && v >= 1 && v <= 100000 ? v : 1);
  saved.level = lv(raw.level);
  saved.best = Math.max(saved.level, lv(raw.best));
  saved.intro = raw.intro === true;
  if (raw.stars && typeof raw.stars === 'object') {
    for (const [k, v] of Object.entries(raw.stars)) if (lv(+k) === +k && [1, 2, 3].includes(v)) saved.stars[k] = v;
  }
} catch { /* first visit */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };
const starSum = () => Object.values(saved.stars).reduce((s, v) => s + v, 0);

// --- sound: shared ph.audio settings, Survivor's lounge music, small synth blips ---
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...p })); } catch { /* blocked */ } };
const P0 = prefs();
const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
let ac = null, sfxBus = null, musicBus = null, lounge = null;
// +12 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 4;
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
      lounge = new Lounge(ac, musicBus);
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
// each kind gets its own little voice when it sets off
const VOICE = { goose: [700, 520], sheep: [420, 380], pig: [260, 200], peasant: [330, 440], oxram: [150, 120] };
const sfx = {
  go: (kind) => { const [a, b] = VOICE[kind] || [400, 500]; tone(a, b, 0.09, 'square', 0.05); tone(b, b * 1.3, 0.07, 'triangle', 0.04, 0.07); },
  bump: () => { tone(160, 70, 0.14, 'triangle', 0.12); tone(90, 60, 0.12, 'square', 0.04, 0.02); },
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  fail: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.2, 'sawtooth', 0.05, i * 0.16)),
  hint: () => [880, 1175].forEach((f, i) => tone(f, f, 0.08, 'triangle', 0.05, i * 0.07)),
};

// --- sprites: sheets from scripts/make-stau.py, one decoded image per sheet (HerpDerp v6) ---
// Only the sheets the level on screen needs are loaded first: the board, the road and the props,
// plus the figures that level uses (the ox wagon only from level 3). The rest follows in the
// background, never with data saver on (MS-02).
let SHEETS = [], FR = {}, SHEET_NAMES = [];
const SAVE_DATA = !!(navigator.connection && navigator.connection.saveData);
const sheetMeta = fetch('sprites/sheets.json').then((r) => r.json()).then((m) => { FR = m.frames; SHEET_NAMES = m.sheets; }).catch(() => {});
const BASE_SHEETS = ['own', 'props', 'tex_grass', 'tex_dirt'];
const sheetJobs = new Map();
const loadImage = (src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => res(im); im.onerror = () => res(null);
  im.src = src;
});
function loadSheet(name) {
  if (!sheetJobs.has(name)) {
    sheetJobs.set(name, (async () => {
      await sheetMeta;
      const i = SHEET_NAMES.indexOf(`${name}.webp`);
      if (i < 0) return false;
      // one retry: a mobile connection drops a request now and then
      let im = await loadImage(`sprites/${name}.webp`);
      if (!im) { await new Promise((r) => setTimeout(r, 700)); im = await loadImage(`sprites/${name}.webp`); }
      if (!im) { sheetJobs.delete(name); return false; }   // play on without these figures; a later need asks again
      SHEETS[i] = im;
      return true;
    })());
  }
  return sheetJobs.get(name);
}
const haveSheet = (name) => SHEETS[SHEET_NAMES.indexOf(`${name}.webp`)] != null;
const kindsOf = (b) => [...new Set(b.pieces.map((p) => p.kind))];
const ensure = (names) => Promise.all(names.map(loadSheet));
async function prefetch() {
  if (SAVE_DATA) return;
  for (const n of ['goose', 'sheep', 'pig', 'peasant', 'oxram']) await loadSheet(n);
}
// frame lists per figure, direction and pose; e/w share the side view (w is mirrored)
const ANIM = {};
function animOf(kind, dir, pose) {
  const k = `${kind}|${dir}|${pose}`;
  if (!ANIM[k]) {
    const pre = dir === 'n' ? `${kind}_n_` : dir === 's' ? `${kind}_s_` : `${kind}_`;
    // frame numbers may skip (scripts/make-stau.py keeps every second walk frame)
    const re = new RegExp(`^${pre}${pose}(\\d+)$`);
    ANIM[k] = Object.keys(FR).filter((f) => re.test(f)).sort((x, y) => +x.match(re)[1] - +y.match(re)[1]);
  }
  return ANIM[k];
}

// --- canvas, pixel budget and layout ---
const cv = $('game');
const cx = cv.getContext('2d');
const CELL_F = 140; // file px per cell (scripts/make-stau.py: 70 art px at SS 2)
const CURB_F = 12;
let W = 0, H = 0, DPR = 1, Q = 1, CELL = 140, BX = 0, BY = 0, bgLayer = null;
// HerpDerp v6 pixel budget: whole fractions of the real density, at most 8.4 M pixels
function pickDpr(w, h) {
  const real = Math.min(window.devicePixelRatio || 1, 3);
  let d = real;
  while (d > 1 && w * h * d * d > 8.4e6) d = real / (Math.round(real / d) + 1);
  return d;
}
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = pickDpr(W, H);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  layout();
}
function layout() {
  if (!board) return;
  const top = ($('topbar').getBoundingClientRect().bottom + 8) * DPR;
  const bottom = ($('bottom').getBoundingClientRect().top - 8) * DPR;
  const bw = board.cols * CELL_F + 2 * CURB_F, bh = board.rows * CELL_F + 2 * CURB_F;
  // room for the top row's heads above the square
  const kd = Math.min(cv.width * 0.96 / bw, (bottom - top) / (bh + 40));
  // v6: whole device pixels per sprite pixel where that costs at most 22 % of the size
  const steps = [3, 2, 1, 0.5].filter((q) => q <= kd);
  Q = steps.length && steps[0] >= kd * 0.78 ? steps[0] : kd;
  CELL = CELL_F * Q;
  BX = Math.round((cv.width - board.cols * CELL) / 2);
  BY = Math.round(top + 40 * Q + Math.max(0, (bottom - top - (bh + 40) * Q) / 2) + CURB_F * Q);
  buildBackground();
}
const crisp = () => Number.isInteger(Q);

// Draw frame key with its foot anchor at device pixel (dx, dy), scale q device px per file px.
function blit(c, key, dx, dy, q = Q, { flip = false, center = false, alpha = 1 } = {}) {
  const f = FR[key]; if (!f) return;
  const im = SHEETS[f[0]]; if (!im) return;
  const [, sx, sy, w, h, ax, ay] = f;
  const dw = Math.round(w * q), dh = Math.round(h * q);
  let x0 = center ? Math.round(dx - dw / 2) : Math.round(dx - (flip ? w - ax : ax) * q);
  const y0 = center ? Math.round(dy - dh / 2) : Math.round(dy - ay * q);
  c.imageSmoothingEnabled = !Number.isInteger(q);
  c.globalAlpha = alpha;
  if (flip) {
    c.save(); c.translate(x0 * 2 + dw, 0); c.scale(-1, 1);
    c.drawImage(im, sx, sy, w, h, x0, y0, dw, dh); c.restore();
  } else c.drawImage(im, sx, sy, w, h, x0, y0, dw, dh);
  c.globalAlpha = 1;
}
// own sprites: top-left placement
function put(c, key, x, y, q = Q) {
  const f = FR[key]; if (!f) return;
  const im = SHEETS[f[0]]; if (!im) return;
  c.imageSmoothingEnabled = !Number.isInteger(q);
  c.drawImage(im, f[1], f[2], f[3], f[4], Math.round(x), Math.round(y), Math.round(f[3] * q), Math.round(f[4] * q));
}
function texture(c, key, x0, y0, x1, y1) {
  const f = FR[key]; if (!f) return;
  const im = SHEETS[f[0]]; if (!im) return;
  const step = f[3] * Q;
  c.imageSmoothingEnabled = !crisp();
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) c.drawImage(im, Math.round(x), Math.round(y), Math.ceil(step), Math.ceil(step));
}
// Painted HerpDerp props on the grass around the square, at the figures' scale: [key, side]
const DECOR_TOP = ['stall', 'barrels', 'well', 'sacks', 'crate', 'stall', 'cart_hay'];
const DECOR_BOTTOM = ['hay', 'cart_empty', 'barrels', 'bush', 'sacks', 'crate', 'bush2'];
function buildBackground() {
  bgLayer = document.createElement('canvas');
  bgLayer.width = cv.width; bgLayer.height = cv.height;
  const b = bgLayer.getContext('2d');
  const step = 64 * Q;
  texture(b, 'tex_grass', BX - Math.ceil(BX / step) * step, BY - Math.ceil(BY / step) * step, cv.width, cv.height);
  // a dirt road ring right around the square, where the animals walk off
  const ring = CELL * 0.5;
  texture(b, 'tex_dirt', BX - ring - CURB_F * Q, BY - ring - CURB_F * Q, BX + board.cols * CELL + ring + CURB_F * Q, BY + board.rows * CELL + ring + CURB_F * Q);
  // props: a row above and below the square, only where they fit on screen
  const rowProps = (keys, footY, seed) => {
    let x = BX - ring * 2 + (seed % 3) * 10 * Q;
    for (let i = 0; x < cv.width + 40; i++) {
      const k = keys[(i + seed) % keys.length], f = FR[k]; if (!f) continue;
      const w = f[3] * Q;
      if (x + w > 0) blit(b, k, x + f[5] * Q, footY);
      x += w + 24 * Q;
    }
  };
  const topRoom = BY - ring - CURB_F * Q;
  if (topRoom > 30 * Q) rowProps(DECOR_TOP, BY - ring - CURB_F * Q - 6 * Q, board.level);
  const bottomStart = BY + board.rows * CELL + ring + CURB_F * Q;
  if (cv.height - bottomStart > 30 * Q) rowProps(DECOR_BOTTOM, Math.min(cv.height, bottomStart + 120 * Q), board.level + 2);
  // slabs and kerb
  for (let y = 0; y < board.rows; y++) for (let x = 0; x < board.cols; x++) {
    put(b, `slab_${(x * 7 + y * 13 + board.level) % 4}`, BX + x * CELL, BY + y * CELL);
  }
  const c = CURB_F * Q;
  for (let x = 0; x < board.cols; x++) {
    put(b, 'curb_h', BX + x * CELL, BY - c);
    put(b, 'curb_h', BX + x * CELL, BY + board.rows * CELL);
  }
  for (let y = 0; y < board.rows; y++) {
    put(b, 'curb_v', BX - c, BY + y * CELL);
    put(b, 'curb_v', BX + board.cols * CELL, BY + y * CELL);
  }
  for (const [x, y] of [[BX - c, BY - c], [BX + board.cols * CELL, BY - c], [BX - c, BY + board.rows * CELL], [BX + board.cols * CELL, BY + board.rows * CELL]]) put(b, 'curb_c', x, y);
}

// --- game state ---
let board = null;       // logical board: pieces still on the square (shared/stau.js)
let actors = [];        // drawn pieces, including the ones walking off
let level = saved.level, hearts = HEARTS, hintUsed = false, done = false, paused = true, started = false;
let menuOpen = false, rotated = false;
// The game stands still while a window, the menu or the "hold your phone upright" hint covers it,
// and until the first level is in.
const modalOpen = () => !$('modal').classList.contains('hidden');
const syncPause = () => { paused = !started || rotated || menuOpen || modalOpen(); };
let hintId = -1, hintT = 0, fx = [], floaters = [];
const TICK = 1 / 30, SPEED = 7, BACK = 5;

// Big levels take up to a second to build on a phone, so a worker builds them and the next
// level is prepared while the current one is played. Without workers it falls back to the
// main thread.
const built = new Map();
let worker = null;
const waiting = new Map();
try {
  worker = new Worker('levels.js', { type: 'module' });
  worker.onmessage = (e) => { waiting.get(e.data.level)?.(e.data.board); waiting.delete(e.data.level); };
  worker.onerror = () => { worker = null; for (const [n, res] of waiting) res(generate(n)); waiting.clear(); };
} catch { worker = null; }
function levelBoard(n) {
  if (!built.has(n)) {
    built.set(n, new Promise((res) => {
      if (worker) { waiting.set(n, res); worker.postMessage(n); } else setTimeout(() => res(generate(n)), 0);
    }));
  }
  return built.get(n);
}
// Timers belong to one run of one level; a restart in between cancels them.
let run = 0;
const later = (fn, ms) => { const r = run; setTimeout(() => { if (r === run) fn(); }, ms); };
async function startLevel(n) {
  const r = ++run;
  level = n; saved.level = n; store();
  done = true;
  const b = await levelBoard(n);
  if (r !== run) return;
  // a figure sheet that is not in yet (slow connection, data saver): say so, do not show a bare square
  const need = [...BASE_SHEETS, ...kindsOf(b)];
  if (!need.every(haveSheet)) {
    setLoading(true);
    await ensure(need);
    setLoading(false);
    if (r !== run) return;
  }
  // the next level's figures come in while this one is played
  levelBoard(n + 1).then((nb) => { if (!SAVE_DATA) ensure(kindsOf(nb)); });
  board = b;
  actors = board.pieces.map((p) => ({ ...p, off: 0, prev: 0, mode: 'idle', target: 0, seed: (p.id * 0.37) % 1, shake: 0, alpha: 1 }));
  hearts = HEARTS; hintUsed = false; done = false; hintId = -1; fx = []; floaters = [];
  $('hurt-edge').style.opacity = '0';
  layout();
  updateHud();
}

function send(id) {
  if (done || paused) return;
  const a = actors.find((q) => q.id === id);
  if (!a || a.mode !== 'idle') return;
  const r = tryMove(board, id);
  audio();
  sfx.go(a.kind);
  if (hintId === id) hintId = -1;
  if (r.free) {
    board = removePiece(board, id);
    a.mode = 'exit';
    updateHud();
    if (!board.pieces.length) later(win, 700);
  } else {
    a.mode = 'bump'; a.target = r.steps + 0.18; a.blocker = r.blocker;
  }
}
// Judged when the piece arrives, not when it was tapped: if the way got clear meanwhile it
// just walks on, without costing a heart.
function arrive(a) {
  const r = tryMove(board, a.id);
  if (r.free) {
    board = removePiece(board, a.id);
    a.mode = 'exit';
    updateHud();
    if (!board.pieces.length) later(win, 700);
  } else if (r.steps + 0.18 > a.off + 0.01) {
    a.target = r.steps + 0.18; a.blocker = r.blocker;
  } else {
    a.mode = 'back';
    bumped(a);
  }
}
function bumped(a) {
  const b = actors.find((q) => q.id === a.blocker);
  if (b) b.shake = 0.3;
  const [dx, dy] = DIRS[a.dir];
  dust(a.x + dx * (a.off + 0.5), a.y + dy * (a.off + 0.5));
  sfx.bump();
  // after the last heart, further bumps only animate
  if (done) return;
  buzz([40, 30, 60]);
  hearts--;
  hurt();
  banner(hearts === 1 ? T.lastHeart : T.bump);
  updateHud();
  if (hearts <= 0) { done = true; later(fail, 700); }
}
function hurt() {
  const el = $('hurt-edge');
  el.style.transition = 'none'; el.style.opacity = '0.9';
  requestAnimationFrame(() => { el.style.transition = 'opacity .6s'; el.style.opacity = hearts === 1 && !done ? '0.35' : '0'; });
}
function dust(x, y) { fx.push({ kind: 'dust', x, y, t: 0 }); }
function win() {
  if (hearts <= 0) return;
  done = true;
  const got = Math.min(hintUsed ? 2 : 3, hearts);
  saved.stars[level] = Math.max(saved.stars[level] || 0, got);
  saved.best = Math.max(saved.best, level + 1);
  saved.level = level + 1;
  store(); sfx.win();
  for (let i = 0; i < 6; i++) fx.push({ kind: 'spark', x: Math.floor(Math.random() * board.cols), y: Math.floor(Math.random() * board.rows), t: -i * 0.08 });
  later(() => {
    showModal('win', { stars: got, ok: () => startLevel(level + 1), alt: () => startLevel(level) });
  }, 500);
}
function fail() {
  sfx.fail();
  showModal('fail', { ok: () => startLevel(level) });
}
// Menu: give the level up. It ends here, level, stars and best stay.
function giveUp() {
  if (done || !board) return;
  done = true; run++;
  showModal('give', { ok: () => startLevel(level) });
}
function hint() {
  if (done || paused) return;
  audio();
  const free = freePieces(board).filter((id) => actors.find((a) => a.id === id)?.mode === 'idle');
  if (!free.length) return;
  // the free piece nearest the middle, so the hint is easy to see
  const mid = [(board.cols - 1) / 2, (board.rows - 1) / 2];
  free.sort((a, b) => {
    const pa = board.pieces.find((p) => p.id === a), pb = board.pieces.find((p) => p.id === b);
    return Math.hypot(pa.x - mid[0], pa.y - mid[1]) - Math.hypot(pb.x - mid[0], pb.y - mid[1]);
  });
  hintId = free[0]; hintT = 0;
  if (!hintUsed) { hintUsed = true; banner(T.hintCost); }
  sfx.hint();
  updateHud();
}

// --- input ---
function pieceAt(px, py) {
  const gx = Math.floor((px * DPR - BX) / CELL), gy = (py * DPR - BY) / CELL;
  // figures stand up out of their cell, so a tap on a head counts for the cell below
  for (const y of [Math.floor(gy), Math.floor(gy + 0.35)]) {
    for (const a of actors) {
      if (a.mode !== 'idle') continue;
      if (cellsOf(a).some(([x, yy]) => x === gx && yy === y)) return a.id;
    }
  }
  return -1;
}
cv.addEventListener('pointerdown', (e) => {
  if (!started) return;
  const id = pieceAt(e.clientX, e.clientY);
  if (id >= 0) send(id);
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (modalOpen()) return;
    menu.toggle(); e.preventDefault(); return;
  }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (e.code === 'Enter' || e.code === 'Space') {
    // a held key repeats: it must not click through the next window
    if (modalOpen() && !e.repeat) { e.preventDefault(); $('modalOk').click(); }
    return;
  }
  if (paused) return;
  if (e.code === 'KeyH') hint();
  else if (e.code === 'KeyR') restart();
});
function restart() { if (paused) return; audio(); startLevel(level); }
$('btnHint').addEventListener('click', hint);
$('btnRestart').addEventListener('click', restart);

// --- HUD ---
let bannerT = 0;
function banner(text) {
  const el = $('banner');
  el.textContent = text; el.classList.remove('hidden');
  bannerT = 1.8;
}
function updateHud() {
  $('levelNum').textContent = level;
  const hs = $('hearts');
  if (hs.children.length !== HEARTS) hs.innerHTML = '<img alt="">'.repeat(HEARTS);
  [...hs.children].forEach((im, i) => { im.src = i < hearts ? 'sprites/heart.png' : 'sprites/heart_empty.png'; });
  $('leftNum').textContent = board ? board.pieces.length : 0;
  const st = $('stars');
  if (st.children.length !== 3) st.innerHTML = '<img alt="">'.repeat(3);
  const got = Math.min(hintUsed ? 2 : 3, hearts);
  [...st.children].forEach((im, i) => { im.src = i < got ? 'sprites/star.png' : 'sprites/star_empty.png'; });
  $('btnHint').classList.toggle('evo', hintId >= 0);
}
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  $('leftLbl').textContent = T.left;
  $('btnHint').title = T.hint; $('btnHint').setAttribute('aria-label', T.hint);
  $('btnRestart').title = T.restart; $('btnRestart').setAttribute('aria-label', T.restart);
  $('loading').firstElementChild.textContent = T.loading;
  renderModal();
  updateHud();
}
// The open window is kept as a description, not as text, so a language switch fills it again (X-13).
let modalSpec = null;
function renderModal() {
  const m = modalSpec;
  if (!m) return;
  const n = level;
  const [title, body, ok] = {
    intro: [T.introTitle, T.introBody, T.go],
    win: [T.winTitle, T.winBody.replace('{n}', n), T.next],
    fail: [T.failTitle, T.failBody.replace('{n}', n), T.retry],
    give: [T.giveTitle, T.giveBody.replace('{n}', n), T.again],
  }[m.kind];
  $('modalTitle').textContent = title; $('modalBody').textContent = body; $('modalOk').textContent = ok;
  const ms = $('modalStars'), stars = m.kind === 'win' ? m.stars : -1;
  ms.classList.toggle('hidden', stars < 0);
  if (stars >= 0) ms.innerHTML = [0, 1, 2].map((i) => `<img alt="" src="sprites/${i < stars ? 'star' : 'star_empty'}.png">`).join('');
  $('modalAlt').classList.toggle('hidden', m.kind !== 'win');
  $('modalAlt').textContent = T.again;
  $('modalHome').classList.toggle('hidden', m.kind !== 'fail' && m.kind !== 'give');
  $('modalHome').textContent = T.home;
}
function showModal(kind, spec = {}) {
  modalSpec = { kind, ...spec };
  renderModal();
  $('modal').classList.remove('hidden');
  syncPause();
}
const closeModal = (pick) => () => {
  audio();
  const m = modalSpec;
  modalSpec = null;
  $('modal').classList.add('hidden');
  syncPause();
  m?.[pick]?.();
};
$('modalOk').addEventListener('click', closeModal('ok'));
$('modalAlt').addEventListener('click', closeModal('alt'));

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => T.menuSub.replace('{n}', level),
  stats: () => [[T.level, level], [T.pieces, board ? board.pieces.length : 0], [T.stars, starSum()], [T.best, saved.best]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); }, vibrate: vibration },
  allGames: true, scores: false,
  keys: () => T.keys,
  touch: () => T.touch,
  // only a level that is running can be given up; restarting stays in the HUD and the windows
  leave: () => (started && !done && !modalOpen() ? { label: T.leave, hint: T.leaveHint } : {}),
  onLeave: giveUp,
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
document.addEventListener('visibilitychange', () => {
  applyAudio();
  if (document.hidden && started && !done && !menu.isOpen() && !modalOpen()) menu.open();
});

// --- simulation at a fixed 30 Hz (HerpDerp v6), drawing interpolates ---
function tick() {
  for (const a of actors) {
    a.prev = a.off;
    a.shake = Math.max(0, a.shake - TICK);
    if (a.mode === 'exit') {
      a.off += SPEED * TICK;
      // fade out once past the road ring
      const [dx, dy] = DIRS[a.dir];
      const hx = a.x + dx * a.off, hy = a.y + dy * a.off;
      const out = Math.max(-1 - hx, hx - board.cols, -1 - hy, hy - board.rows);
      a.alpha = Math.max(0, Math.min(1, 1 - (out - 0.6) / 1.2));
      if (a.alpha <= 0) a.mode = 'gone';
    } else if (a.mode === 'bump') {
      a.off = Math.min(a.target, a.off + SPEED * TICK);
      if (a.off >= a.target) arrive(a);
    } else if (a.mode === 'back') {
      a.off = Math.max(0, a.off - BACK * TICK);
      if (a.off <= 0) { a.mode = 'idle'; a.prev = 0; }
    }
  }
  actors = actors.filter((a) => a.mode !== 'gone');
}

// --- drawing ---
let time = 0;
// foot point of a piece in grid units: middle of its cells, near the bottom of the lowest one
function footOf(a, off) {
  const [dx, dy] = DIRS[a.dir];
  const cells = cellsOf(a);
  let x = cells.reduce((s, c) => s + c[0], 0) / cells.length + 0.5;
  let y = Math.max(...cells.map((c) => c[1])) + 0.8;
  // an upright wagon stands in the middle of its two cells, so both read as taken
  if (a.len === 2 && (a.dir === 'n' || a.dir === 's')) y -= 0.25;
  x += dx * off; y += dy * off;
  return [x, y];
}
function frameOf(a, moving, off) {
  const list = animOf(a.kind, a.dir === 'w' ? 'e' : a.dir, moving ? 'walk' : 'idle');
  if (!list.length) return null;
  // walk frames by distance (one cycle per cell), idle frames by time
  const i = moving ? Math.floor(Math.abs(off) * list.length) : Math.floor((time + a.seed * 3) * 3.2);
  return list[i % list.length];
}
function draw(alpha) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (bgLayer) cx.drawImage(bgLayer, 0, 0);
  if (!board) return;
  // figures back to front by foot line
  const list = actors.map((a) => {
    const off = a.prev + (a.off - a.prev) * alpha;
    return { a, off, foot: footOf(a, off) };
  }).sort((p, q) => p.foot[1] - q.foot[1]);
  // ground shadows first: they also show which cells a piece takes
  for (const { a, off } of list) {
    const [dx, dy] = DIRS[a.dir];
    const cells = cellsOf(a);
    const mx = cells.reduce((t, c) => t + c[0], 0) / cells.length + 0.5 + dx * off;
    const vert = a.len === 2 && dx === 0;
    const my = (vert ? cells.reduce((t, c) => t + c[1], 0) / 2 + 0.5 : cells[0][1] + 0.8) + dy * off;
    const k = a.len === 1 ? 'shadow_1' : vert ? 'shadow_v' : 'shadow_h', f = FR[k];
    if (!f) continue;
    cx.globalAlpha = a.alpha;
    put(cx, k, BX + mx * CELL - f[3] * Q / 2, BY + my * CELL - f[4] * Q / 2);
    cx.globalAlpha = 1;
  }
  for (const { a, off, foot } of list) {
    const key = frameOf(a, a.mode !== 'idle', off);
    if (!key) continue;
    const sh = a.shake > 0 ? Math.round(Math.sin(a.shake * 60) * 3 * Q) : 0;
    blit(cx, key, BX + foot[0] * CELL + sh, BY + foot[1] * CELL, Q, { flip: a.dir === 'w', alpha: a.alpha });
  }
  drawFx();
  // hint frame and heading arrows on top, so every piece's way is readable in a full square
  if (hintId >= 0) {
    const a = actors.find((q) => q.id === hintId);
    if (a && a.mode === 'idle' && Math.floor(hintT * 4) % 2 === 0) for (const [x, y] of cellsOf(a)) put(cx, 'hint', BX + x * CELL, BY + y * CELL);
    if (hintT > 3) hintId = -1;
  }
  // arrows at a whole multiple of the art scale, at least 18 CSS px, at most half a cell
  const fa = FR.arrow_n;
  let aq = Q * 2;
  if (fa) {
    const k = Math.ceil((18 * DPR) / (fa[3] * Q));
    aq = Q * Math.max(2, Math.min(k, Math.floor((CELL * 0.5) / (fa[3] * Q)) || 2));
  }
  for (const { a, off } of list) {
    if (a.mode === 'exit' && off > 0.6) continue;
    const [dx, dy] = DIRS[a.dir];
    // side arrows sit low, below the faces
    const hx = a.x + dx * off + 0.5 + dx * 0.36, hy = a.y + dy * off + 0.5 + dy * 0.36 + (dx ? 0.14 : 0);
    const f = FR[`arrow_${a.dir}`];
    if (!f) continue;
    const key = a.id === hintId ? `arrowhot_${a.dir}` : `arrow_${a.dir}`;
    put(cx, key, BX + hx * CELL - (f[3] * aq) / 2, BY + hy * CELL - (f[4] * aq) / 2, aq);
  }
  drawFloaters();
}
function drawFx() {
  for (const f of fx) {
    if (f.t < 0) continue;
    if (f.kind === 'dust') {
      const i = Math.min(4, Math.floor(f.t / 0.07));
      blit(cx, `drop_dust_${i}`, BX + f.x * CELL, BY + f.y * CELL + CELL * 0.3, Q, { alpha: Math.max(0, 1 - f.t / 0.35) });
    } else {
      const i = Math.min(3, Math.floor(f.t / 0.08));
      blit(cx, `fx_levelup_${i}`, BX + (f.x + 0.5) * CELL, BY + (f.y + 0.5) * CELL, Q * 2, { center: true, alpha: Math.max(0, 1 - f.t / 0.4) });
    }
  }
}
function drawFloaters() { /* reserved: text floaters are not used, the banner tells the player */ }

// --- loop ---
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused) {
    time += dt;
    acc += dt;
    while (acc >= TICK) { tick(); acc -= TICK; }
    for (const f of fx) f.t += dt;
    if (hintId >= 0) hintT += dt;
    fx = fx.filter((f) => f.t < 0.45);
  }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
  draw(paused ? 1 : acc / TICK);
  requestAnimationFrame(frame);
}

// Held sideways the square is too small: a hint covers the game and it waits (X-09, MS-07).
rotateHint({ lang: () => lang, onChange: (on) => { rotated = on; syncPause(); } });

// Test hook for Playwright checks, only on a local copy (X-20).
if (testHooks()) window.__stau = {
  get board() { return board; }, get hearts() { return hearts; }, get level() { return level; },
  get actors() { return actors; }, get done() { return done; }, get paused() { return paused; }, get modal() { return modalSpec?.kind || null; },
  get loaded() { return SHEET_NAMES.filter((n) => haveSheet(n.replace('.webp', ''))); },
  send, free: () => freePieces(board), start: (n) => { modalSpec = null; $('modal').classList.add('hidden'); syncPause(); startLevel(n); },
  cellCenter: (x, y) => [(BX + (x + 0.5) * CELL) / DPR, (BY + (y + 0.5) * CELL) / DPR],
};

applyLang();
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
// The first window does not wait for the figures: its text is in the page, the sheets load behind it.
if (!saved.intro) showModal('intro', { ok: () => { saved.intro = true; store(); } });
await startLevel(saved.level);
resize();
setLoading(false);
started = true;
syncPause();
prefetch();
