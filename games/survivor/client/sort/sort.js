// Sortierstall: sort farm animals so every pen holds four of one kind. Tap a pen to pick up its
// top animals, tap another pen to put them there (onto the same kind or into an empty pen).
// Solo, endless numbered levels, stars against the solver's move count, progress in localStorage.
// Looks and HUD follow HerpDerp v6 and the shared Puddlehold menu like the other phone games.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { ANIMALS } from './animals.js';
import { phoneDpr, snapZoom, testHooks } from '../js/phone.js';
import { sharp } from '../js/prescale.js';
import { makeLevel, clone, topRun, canMove, move, penDone, solved, legalMoves, deadEnd, cleanSave, cleanRun, stars as starsFor } from './logic.js';

const TEXT = {
  de: {
    title: 'Sortierstall', level: 'Level', par: '/ {n}',
    names: ['Küken', 'Schwein', 'Schaf', 'Henne', 'Kuh', 'Gans', 'Ratte', 'Ziege', 'Kampfhahn', 'Wolf'],
    introTitle: 'Willkommen im Sortierstall!',
    introBody: 'Tippe einen Stall an, um die obersten Tiere hochzuheben.\nTippe einen anderen Stall an, um sie dort abzusetzen: in einen leeren Stall oder auf die gleiche Tierart.\n\nJeder Stall soll am Ende vier gleiche Tiere haben.\nUnter dem Heu versteckt sich ein Tier, bis es oben steht.\nWenige Züge bringen drei Sterne.',
    go: 'Los geht’s',
    winTitle: 'Stall sortiert!', winBody: 'Level {l} geschafft\nZüge: {m} (Ziel: {p})', next: 'Nächstes Level', again: 'Nochmal',
    penDone: 'Stall voll {n}!', stuck: 'Kein Zug mehr. Zurück oder neu starten.', stuckPen: 'Kein Zug mehr. Extra-Stall, zurück oder neu.',
    dead: 'Sackgasse. Zurück oder neu starten.', deadPen: 'Festgefahren. Extra-Stall, zurück oder neu.',
    undo: 'Zurück', undoNone: 'Keine Rücknahme mehr in diesem Level',
    pen: 'Extra-Stall', penUsed: 'Extra-Stall aufgebaut: höchstens zwei Sterne', penNone: 'Nur ein Extra-Stall pro Level',
    restart: 'Neu starten', restarted: 'Level neu gestartet', restartAsk: 'Neu starten? Nochmal tippen.',
    moves: 'Züge', stars: 'Sterne', best: 'Bestes Level',
    menuSub: 'Level {l}, {m} Züge', leave: 'Aufgeben', leaveHint: 'Der Versuch endet, das Level beginnt neu. Sterne und Fortschritt bleiben.',
    keys: [['← →', 'Stall wählen'], ['Leertaste Enter', 'Hochheben / Absetzen'], ['1–9 0', 'Stall direkt'], ['Z Rücktaste', 'Zurück'], ['E', 'Extra-Stall'], ['R', 'Neu starten'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Stall antippen', 'Tiere hochheben'], ['Anderen Stall antippen', 'Absetzen'], ['Pfeil', 'Zurück'], ['Zaun', 'Extra-Stall'], ['☰', 'Menü']],
  },
  en: {
    title: 'Barn Sort', level: 'Level', par: '/ {n}',
    names: ['Chick', 'Pig', 'Sheep', 'Hen', 'Cow', 'Goose', 'Rat', 'Goat', 'Battle rooster', 'Wolf'],
    introTitle: 'Welcome to the sorting barn!',
    introBody: 'Tap a pen to lift its top animals.\nTap another pen to set them down there: into an empty pen or onto the same kind.\n\nIn the end every pen holds four animals of one kind.\nAn animal under the hay stays hidden until it is on top.\nFew moves earn three stars.',
    go: 'Let’s go',
    winTitle: 'Barn sorted!', winBody: 'Level {l} done\nMoves: {m} (goal: {p})', next: 'Next level', again: 'Again',
    penDone: 'Pen of {n} full!', stuck: 'No moves left. Undo or restart.', stuckPen: 'No moves left. Extra pen, undo or restart.',
    dead: 'Dead end. Undo or restart.', deadPen: 'Stuck. Extra pen, undo or restart.',
    undo: 'Undo', undoNone: 'No undo left in this level',
    pen: 'Extra pen', penUsed: 'Extra pen built: two stars at most', penNone: 'Only one extra pen per level',
    restart: 'Restart', restarted: 'Level restarted', restartAsk: 'Restart? Tap again.',
    moves: 'Moves', stars: 'Stars', best: 'Best level',
    menuSub: 'Level {l}, {m} moves', leave: 'Give up', leaveHint: 'This attempt ends and the level starts over. Stars and progress are kept.',
    keys: [['← →', 'Pick a pen'], ['Space Enter', 'Lift / set down'], ['1–9 0', 'Pen directly'], ['Z Backspace', 'Undo'], ['E', 'Extra pen'], ['R', 'Restart'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Tap a pen', 'Lift animals'], ['Tap another pen', 'Set down'], ['Arrow', 'Undo'], ['Fence', 'Extra pen'], ['☰', 'Menu']],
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
const fmt = (s, o) => s.replace(/\{(\w)\}/g, (_, k) => o[k]);

// --- images: HerpDerp figures and props, own pen parts from ./sprites ---
const img = {};
const PROPS = ['tex_grass', 'tex_dirt', 'tex_hay', 'hay', 'barrels', 'sacks', 'cart_hay', 'bush', 'bush2', 'woodpile', 'crate', 'fence',
  'fx_levelup_0', 'fx_levelup_1', 'fx_levelup_2', 'fx_levelup_3', 'drop_dust_0', 'drop_dust_1', 'drop_dust_2', 'drop_dust_3', 'drop_dust_4'];
const OWN = ['board', 'post', 'cap', 'floor', 'rung', 'gate', 'gate_done', 'arrow', 'arrow_hint', 'rosette'];
const loadOne = (k, src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { img[k] = im; res(); };
  im.onerror = () => res();
  im.src = src;
});
const loadAll = () => Promise.all([
  ...ANIMALS.flatMap((a) => a.frames.map((f) => loadOne(f[0], f[0]))),
  ...PROPS.map((k) => loadOne(k, `../assets/herpderp/${k}.png`)),
  ...OWN.map((k) => loadOne(k, `sprites/${k}.png`)),
]);
const STAR = '../rumpel/sprites/star.png';
const UNDOS = 5;

// --- save ---
const KEY = 'ph.sort.v1';
// progress and the running level (SO-04); a damaged save starts fresh
let saved = cleanSave(null);
try { saved = cleanSave(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* first visit */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } };
const totalStars = () => Object.values(saved.stars).reduce((s, n) => s + n, 0);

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
  pick: () => tone(420, 640, 0.07, 'triangle', 0.07),
  land: (i) => tone(300 + i * 40, 180 + i * 30, 0.08, 'triangle', 0.07),
  drop: () => tone(240, 160, 0.06, 'triangle', 0.05),
  done: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.1, 'square', 0.05, i * 0.07)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
  undo: () => tone(600, 380, 0.08, 'triangle', 0.06),
  pen: () => { tone(300, 600, 0.08, 'triangle', 0.06); tone(600, 800, 0.08, 'square', 0.04, 0.08); },
  reveal: () => tone(880, 1320, 0.08, 'square', 0.04),
};

// --- world layout (units; one own-sprite art pixel = one unit) ---
const POST = 6, PEN_IN = 46, PEN_W = PEN_IN + 2 * POST, PITCH = PEN_W + 4, MARGIN = 6;
const SLOT = 40, LIFT = 46, GATE = 5, FLOOR_H = 6, ROW_GAP = 14;
let WW = 360, WH = 480, cols = 1, rows = 1, penH = 0;
const penBox = [];
function layout(n, cap, r = rows) {
  rows = Math.min(n, r);
  cols = Math.ceil(n / rows);
  penH = LIFT + GATE + cap * SLOT + FLOOR_H;
  WW = cols * PITCH + 2 * MARGIN;
  WH = rows * penH + (rows - 1) * ROW_GAP;
  penBox.length = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = Math.min(cols, n - r * cols);
    const x = MARGIN + 2 + c * PITCH + (cols - inRow) * PITCH / 2;
    penBox.push({ x, y: r * (penH + ROW_GAP) });
  }
}
// Foot of slot j (0 = bottom) in pen i
const slotX = (i) => penBox[i].x + PEN_W / 2;
const slotY = (i, j) => penBox[i].y + LIFT + GATE + (state.cap - j) * SLOT;

// --- canvas and camera ---
const cv = $('game');
const cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, S = 1, P = 1, OX = 0, OY = 0;
let bgLayer = null;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H); // HerpDerp v6 pixel budget
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const top = $('topbar').getBoundingClientRect().bottom + 6;
  const bottom = $('bottom').getBoundingClientRect().top - 6;
  // one, two or three rows of pens, whichever shows them biggest (portrait phones: two); on a tie the
  // raw fit decides, so 11 to 13 pens in three rows win on a short screen when they come out larger
  const fitOf = () => Math.min(cv.width / WW, (bottom - top) * DPR / WH);
  let best = 1, bestQ = 0, bestFit = 0;
  for (let r = 1; r <= 3; r++) {
    layout(state.pens.length, state.cap, r);
    const f = fitOf(), q = snapZoom(f);
    if (q > bestQ + 1e-6 || (Math.abs(q - bestQ) <= 1e-6 && f > bestFit)) { best = r; bestQ = q; bestFit = f; }
  }
  layout(state.pens.length, state.cap, best);
  // HerpDerp v6: whole device pixels per world unit, below 2 also 1.5 (SO-01), so the pens' pixel art stays on a clean grid
  P = snapZoom(fitOf());
  S = P / DPR;
  OX = Math.round((W - WW * S) / 2 * DPR) / DPR;
  OY = Math.round((top + (bottom - top - WH * S) / 2) * DPR) / DPR;
  buildLayer();
}
const wx = (x) => OX + x * S, wy = (y) => OY + y * S;
const dev = (v) => Math.round(v * DPR);

// Own pixel sprites are 2x files of 1-unit art pixels: tile them crisp on the device grid.
function tile(c, key, x, y, w, h) {
  const im = img[key]; if (!im) return;
  const tw = im.width / 2, th = im.height / 2;
  c.imageSmoothingEnabled = false;
  for (let ty = y; ty < y + h; ty += th) {
    for (let tx = x; tx < x + w; tx += tw) {
      const cw = Math.min(tw, x + w - tx), ch = Math.min(th, y + h - ty);
      const dx = dev(wx(tx)), dy = dev(wy(ty));
      c.drawImage(im, 0, 0, cw * 2, ch * 2, dx, dy, dev(wx(tx + cw)) - dx, dev(wy(ty + ch)) - dy);
    }
  }
}
// HerpDerp v6 draws a sprite pixel on whole device pixels. qOf turns the wanted device pixels per
// file pixel into such a step (half, 1, 2, 3 ...); an enlargement is always whole (textures and effects).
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
function blit(c, im, dx, dy, q, { flip = false, center = false, at = null } = {}) {
  const w = Math.round(im.width * q), h = Math.round(im.height * q);
  const x0 = Math.round(dx) + (at ? Math.round(at[0] * q) : -Math.round(w / 2));
  const y0 = Math.round(dy) + (at ? Math.round(at[1] * q) : center ? -Math.round(h / 2) : -h);
  // between whole steps: a copy made sharp once (js/prescale.js); only a shrink below 1 is smoothed
  const src = crisp(q) || q < 1 ? im : sharp(im, w, h);
  c.imageSmoothingEnabled = q < 1;
  if (flip) {
    c.save(); c.translate(Math.round(dx) * 2, 0); c.scale(-1, 1);
    c.drawImage(src, x0, y0, w, h); c.restore();
  } else c.drawImage(src, x0, y0, w, h);
}
// Painted HerpDerp textures (64 px, one file pixel = half a unit), tiled on the device grid.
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
// Painted props around the barn floor: [key, x as share of the width, foot y offset from the edge]
const DECOR_TOP = [['bush2', 0.0, -34], ['woodpile', 0.3, -30], ['barrels', 0.66, -32], ['bush', 1.0, -36]];
const DECOR_BOTTOM = [['hay', 0.05, 62], ['sacks', 0.24, 54], ['cart_hay', 0.55, 66], ['crate', 0.8, 52], ['bush2', 1.0, 70]];
function buildLayer() {
  bgLayer = document.createElement('canvas');
  bgLayer.width = cv.width; bgLayer.height = cv.height;
  const b = bgLayer.getContext('2d');
  texture(b, 'tex_grass', -OX / S - 64, -OY / S - 64, W / S + 128, H / S + 128);
  // trodden barn floor under the pens
  texture(b, 'tex_dirt', 0, LIFT - 14, WW, WH - LIFT + 22);
  const q = qFit(P / 2);
  for (const [k, fx, dy] of DECOR_TOP) if (img[k]) blit(b, img[k], dev(wx(fx * WW)), dev(wy(LIFT - 16 + dy)), q);
  for (const [k, fx, dy] of DECOR_BOTTOM) if (img[k]) blit(b, img[k], dev(wx(fx * WW)), dev(wy(WH + dy)), q);
  for (let i = 0; i < penBox.length; i++) {
    const { x, y } = penBox[i];
    const top = y + LIFT, bot = y + penH - FLOOR_H;
    tile(b, 'board', x + POST, top, PEN_IN, bot - top);
    texture(b, 'tex_hay', x + POST, bot - 6, PEN_IN, 6);
    for (let j = 1; j < state.cap; j++) tile(b, 'rung', x + POST, slotY(i, j) - 2, PEN_IN, 3);
    tile(b, 'post', x, top - 2, POST, bot - top + 2);
    tile(b, 'post', x + PEN_W - POST, top - 2, POST, bot - top + 2);
    tile(b, 'floor', x - 2, bot, PEN_W + 4, FLOOR_H);
  }
}

// --- game state ---
let state = null, level = 1, par = 0, moves = 0, undos = 5, extra = 1, usedExtra = false;
let history = [], sel = -1, cursor = -1, won = false, paused = true, started = false, time = 0;
let fly = [], fx = [], pending = [], doneAt = [], shake = [];
let res = null;        // the finished level shown in the win window: { level, moves, par, stars }
let armedAt = 0;       // 1 after the first tap on "restart", which asks for a second one
// The running level is saved after every change: pens, moves, undos, extra pen and the undoable states.
// Only the last few states can ever be undone, so only those are kept.
function saveRun() {
  saved.run = won || !state || (!moves && !usedExtra) ? null : {
    level, pens: state.pens, hid: state.hid, moves, undos, extra, usedExtra, history: history.slice(-Math.max(1, undos)).map(({ pens, hid }) => ({ pens, hid })),
  };
  store();
}
function startLevel(n, resumeRun = false) {
  level = n;
  const lv = makeLevel(n);
  const run = resumeRun ? cleanRun(saved.run, lv, UNDOS) : null;
  state = { pens: run ? run.pens : lv.pens, hid: run ? run.hid : lv.hid, cap: lv.cap };
  par = lv.par;
  moves = run ? run.moves : 0; undos = run ? run.undos : UNDOS; extra = run ? run.extra : 1; usedExtra = run ? run.usedExtra : false;
  history = run ? run.history : []; sel = -1; won = false; res = null; disarm();
  fly = []; fx = [];
  hint('');
  sync();
  if (started) resize(); else layout(state.pens.length, state.cap, 2);
  saveRun();
  updateHud(true);
  return !!run;
}
// per-pen bookkeeping arrays follow the pen count
function sync() {
  const n = state.pens.length;
  pending = Array(n).fill(0);
  doneAt = state.pens.map((_, i) => (penDone(state, i) ? -10 : 0));
  shake = Array(n).fill(0);
}
function pick(i) {
  if (paused || won || i < 0 || i >= state.pens.length) return;
  disarm();
  if (sel < 0) {
    if (!state.pens[i].length || penDone(state, i) || pending[i]) { shake[i] = 0.3; sfx.no(); return; }
    sel = i; sfx.pick();
    return;
  }
  if (sel === i) { sel = -1; sfx.drop(); return; }
  if (!canMove(state, sel, i) || pending[i]) {
    // tapping another filled pen picks that one instead
    if (state.pens[i].length && !penDone(state, i) && !pending[i]) { sel = i; sfx.pick(); return; }
    shake[i] = 0.3; sfx.no(); return;
  }
  doMove(sel, i);
  sel = -1;
}
function doMove(a, b) {
  history.push(clone(state));
  const from = state.pens[a].length, run = topRun(state, a);
  const kind = run.kind;
  const { n, revealed } = move(state, a, b);
  moves++;
  const to = state.pens[b].length - n;
  for (let k = 0; k < n; k++) {
    fly.push({ kind, a, b, j0: from - 1 - k, j1: to + k, t: -k * 0.06, dur: 0.28, k });
  }
  pending[b] += n;
  if (revealed >= 0) { sfx.reveal(); puff(slotX(a), slotY(a, revealed), 22); }
  saveRun();
  updateHud();
}
function landed(f) {
  pending[f.b]--;
  sfx.land(f.k);
  if (!pending[f.b] && penDone(state, f.b) && !doneAt[f.b]) {
    doneAt[f.b] = time;
    burst(slotX(f.b), slotY(f.b, state.cap - 1) - SLOT, 70);
    sfx.done();
    banner(fmt(T.penDone, { n: T.names[state.pens[f.b][0]] }));
  }
}
function afterSettle() {
  if (solved(state)) { win(); return; }
  checkPosition();
}
// A lost position gets a standing hint (SO-05): no move at all, or moves that cannot lead to a win
// (proven by the solver; a position too big to settle quickly gets no hint). Taking moves back or
// building the extra pen re-checks it.
// While the extra pen is free the hint names it, and a position it can still solve is no dead end.
function lostText() {
  const pen = extra > 0;
  const noMove = !legalMoves(state).length;
  if (!noMove && !deadEnd(state, 5000)) return '';
  if (!pen) return noMove ? T.stuck : T.dead;
  if (deadEnd(state, 5000, true)) return T.dead;
  return noMove ? T.stuckPen : T.deadPen;
}
function checkPosition() { hint(lostText()); }
function undo() {
  if (paused || won) return;
  disarm();
  if (!history.length) return;
  if (!undos) { banner(T.undoNone); sfx.no(); return; }
  state = history.pop();
  undos--; moves = Math.max(0, moves - 1); sel = -1; fly = [];
  const n = state.pens.length;
  if (n !== penBox.length) resize();
  sync();
  hint('');
  checkPosition();
  saveRun();
  sfx.undo(); updateHud();
}
function addPen() {
  if (paused || won) return;
  disarm();
  if (!extra) { banner(T.penNone); sfx.no(); return; }
  extra = 0; usedExtra = true;
  for (const h of history) { h.pens.push([]); h.hid.push([]); }
  state.pens.push([]); state.hid.push([]);
  pending.push(0); doneAt.push(0); shake.push(0);
  resize();
  banner(T.penUsed); sfx.pen(); updateHud();
  checkPosition();
  saveRun();
}
// "Restart" throws the level's moves away, so a level in progress asks for a second tap within 3 s (SO-03)
let armTimer = 0;
function disarm() {
  armedAt = 0; clearTimeout(armTimer);
  $('btnRestart')?.classList.remove('armed');
}
function restart() {
  if (paused) return;
  if ((moves > 0 || usedExtra) && !armedAt) {
    armedAt = 1; $('btnRestart').classList.add('armed');
    armTimer = setTimeout(disarm, 3000);
    banner(T.restartAsk); sfx.no();
    return;
  }
  startLevel(level);
  banner(T.restarted);
}
function giveUp() { // the menu's red button: only this attempt ends, progress and stars stay
  paused = false;
  startLevel(level);
  banner(T.restarted);
}
function win() {
  if (won) return;
  won = true;
  const s = starsFor(moves, par, usedExtra);
  saved.stars[level] = Math.max(saved.stars[level] || 0, s);
  saved.level = Math.max(saved.level, level + 1);
  saveRun();
  res = { level, moves, par, stars: s };
  for (let i = 0; i < state.pens.length; i++) if (state.pens[i].length) burst(slotX(i), slotY(i, 2), 80);
  sfx.win();
  setTimeout(() => { if (won && res) showResult(); }, 900);
  updateHud();
}

// --- effects: HerpDerp level-up sparkle and dust puffs ---
function burst(x, y, size) { fx.push({ kind: 'spark', x, y, size, t: 0 }); }
function puff(x, y, r) {
  if (fx.length > 40) return;
  fx.push({ kind: 'dust', x: x - r * 0.4, y, size: r, t: 0 }, { kind: 'dust', x: x + r * 0.4, y, size: r, t: 0.03, flip: true });
}
let bannerT = 0, hintText = '';
function banner(text) {
  const el = $('banner');
  el.textContent = text; el.classList.remove('hidden'); bannerT = 2.4;
}
// the standing hint stays until it is cleared; short banners cover it and give it back
function hint(text) {
  hintText = text;
  const el = $('banner');
  if (text) { el.textContent = text; el.classList.remove('hidden'); bannerT = 0; } else if (bannerT <= 0) el.classList.add('hidden');
}

// --- input ---
function penAt(px, py) {
  const x = (px - OX) / S, y = (py - OY) / S;
  for (let i = 0; i < penBox.length; i++) {
    const b = penBox[i];
    if (x >= b.x - 2 && x <= b.x + PEN_W + 2 && y >= b.y && y <= b.y + penH + 6) return i;
  }
  return -1;
}
cv.addEventListener('pointerdown', (e) => {
  audio(); e.preventDefault();
  if (paused || won) return;
  const i = penAt(e.clientX, e.clientY);
  cursor = -1;
  if (i < 0) { if (sel >= 0) { sel = -1; sfx.drop(); } return; }
  pick(i);
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (windowOpen()) return;
    if (!e.repeat) menu.toggle();
    e.preventDefault(); return;
  }
  if (e.code === 'KeyM') { if (!e.repeat) { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); } return; }
  if (e.code === 'KeyN') { if (!e.repeat) { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); } return; }
  if (e.code === 'Space' || e.code === 'Enter') {
    if (windowOpen() && e.target === $('btnAgain')) return; // a focused button keeps its own Enter and Space
    audio(); e.preventDefault();
    if (e.repeat) return;
    if (windowOpen()) { mainButton().click(); return; }
    if (cursor < 0) cursor = sel >= 0 ? sel : 0; else pick(cursor);
    return;
  }
  if (paused || won) return;
  if (e.repeat && !/^(Arrow|Key[ADWS]$)/.test(e.code)) return; // holding a key must not undo or restart again and again
  const n = state.pens.length;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') cursor = cursor < 0 ? 0 : (cursor + n - 1) % n;
  else if (e.code === 'ArrowRight' || e.code === 'KeyD') cursor = cursor < 0 ? 0 : (cursor + 1) % n;
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'ArrowDown' || e.code === 'KeyS') {
    if (rows > 1) cursor = cursor < 0 ? 0 : Math.min(n - 1, (cursor + cols) % (cols * rows));
  } else if (/^Digit\d$/.test(e.code)) { audio(); const d = +e.code[5]; cursor = -1; pick(d === 0 ? 9 : d - 1); }
  else if (e.code === 'KeyZ' || e.code === 'Backspace') { audio(); undo(); }
  else if (e.code === 'KeyE') { audio(); addPen(); }
  else if (e.code === 'KeyR') { audio(); restart(); }
});
$('btnUndo').addEventListener('click', () => { audio(); undo(); });
$('btnPen').addEventListener('click', () => { audio(); addPen(); });
$('btnRestart').addEventListener('click', () => { audio(); restart(); });

// --- HUD ---
function starImgs(el, n) {
  [...el.children].forEach((im, i) => { im.src = STAR; im.classList.toggle('off', i >= n); });
}
let lastHud = '';
function updateHud(force = false) {
  const live = starsFor(moves, par, usedExtra);
  const key = `${level}|${moves}|${par}|${undos}|${extra}|${lang}|${live}|${history.length}`;
  if (!force && key === lastHud) return;
  lastHud = key;
  $('levelNum').textContent = level;
  $('movesNum').textContent = moves;
  $('parLbl').textContent = fmt(T.par, { n: par });
  starImgs($('starRow'), live);
  $('undoNum').textContent = undos;
  $('btnUndo').classList.toggle('off', !undos || !history.length);
  $('penNum').textContent = extra;
  $('btnPen').classList.toggle('off', !extra);
}
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  $('levelLbl').textContent = T.level;
  for (const [id, k] of [['btnUndo', 'undo'], ['btnPen', 'pen'], ['btnRestart', 'restart']]) { $(id).title = T[k]; $(id).setAttribute('aria-label', T[k]); }
  fillScreens();
  // a standing hint changes language with the rest
  if (hintText) hint(lostText());
  updateHud(true);
}
// --- start and win windows (shared look from ../css/phone.css); refilled when the language changes ---
const windowOpen = () => !$('start').classList.contains('hidden') || !$('result').classList.contains('hidden');
const mainButton = () => ($('start').classList.contains('hidden') ? $('btnNext') : $('btnGo'));
function fillScreens() {
  $('startTitle').textContent = T.title;
  $('startSub').textContent = T.introTitle;
  $('startHow').textContent = T.introBody;
  $('btnGo').textContent = T.go;
  $('btnNext').textContent = T.next;
  $('btnAgain').textContent = T.again;
  if (!res) return;
  $('resTitle').textContent = T.winTitle;
  $('resBody').textContent = fmt(T.winBody, { l: res.level, m: res.moves, p: res.par });
  starImgs($('resStars'), res.stars);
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
$('btnNext').addEventListener('click', () => { closeWindows(); startLevel(level + 1); });
$('btnAgain').addEventListener('click', () => { closeWindows(); startLevel(level); });

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => fmt(T.menuSub, { l: level, m: moves }),
  stats: () => [[T.level, level], [T.moves, `${moves} / ${par}`], [T.stars, totalStars()], [T.best, Math.max(1, saved.level - 1)]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true,
  scores: false, // the stars stay on this device
  // the red button only while a level runs: it ends this attempt, the level starts over
  leave: () => (started && !won && !windowOpen() ? { label: T.leave, hint: T.leaveHint } : {}),
  onLeave: () => giveUp(),
  onOpen: () => { paused = true; },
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
  if (document.hidden && started && !won && !menu.isOpen() && !windowOpen()) menu.open();
});

// --- drawing ---
// Each animal fits one box (scale from its first frame, so all frames share it), snapped to
// whole device pixels per sprite pixel (v6). Frames are pinned on the first frame's foot anchor.
const BOX_W = 44, BOX_H = 37;
const scaleOf = [];
function animalQ(kind) {
  if (scaleOf[kind]?.P === P) return scaleOf[kind].q;
  const [, w, h] = ANIMALS[kind].frames[0];
  const q = qFit(Math.min(BOX_W / w, BOX_H / h) * P);
  scaleOf[kind] = { P, q };
  return q;
}
function animal(kind, x, y, { flip = false, seed = 0, hay = false } = {}) {
  cx.save();
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (hay) {
    const im = img.hay;
    if (im) blit(cx, im, dev(wx(x)), dev(wy(y)), qFit(Math.min(BOX_W / im.width, BOX_H / im.height) * P));
    cx.restore();
    return;
  }
  const a = ANIMALS[kind], fi = Math.floor((time + seed) * a.fps) % a.frames.length;
  const [src, , , ax, ay] = a.frames[fi], [, w0, h0, ax0, ay0] = a.frames[0];
  const im = img[src];
  if (im) blit(cx, im, dev(wx(x)), dev(wy(y)), animalQ(kind), { flip, at: [ax0 - w0 / 2 - ax, ay0 - h0 - ay] });
  cx.restore();
}
function drawPens() {
  const pinned = (i) => ((sel === i) ? topRun(state, i).n : 0);
  for (let i = 0; i < state.pens.length; i++) {
    const { x, y } = penBox[i];
    const p = state.pens[i], h = state.hid[i];
    const sh = shake[i] > 0 ? Math.round(Math.sin(shake[i] * 60) * 2) : 0;
    const lifted = pinned(i);
    const show = p.length - pending[i];
    for (let j = 0; j < show; j++) {
      let ly = 0;
      if (j >= p.length - lifted) ly = -14 - Math.round(Math.abs(Math.sin(time * 7 + j)) * 3);
      animal(p[j], slotX(i) + sh, slotY(i, j) + ly - 1, { flip: (i + j) % 2 === 1, seed: i * 0.7 + j * 0.3, hay: h[j] });
    }
    // top bar across the pen: wood while open, gold once sorted
    const done = doneAt[i] && penDone(state, i);
    tile(cx, done ? 'gate_done' : 'gate', x + POST - 1, y + LIFT, PEN_IN + 2, GATE);
    tile(cx, 'cap', x - 2, y + LIFT - 4, 10, 6);
    tile(cx, 'cap', x + PEN_W - POST - 2, y + LIFT - 4, 10, 6);
    if (done && img.rosette) {
      const age = time - doneAt[i];
      const pop = age < 0.25 ? Math.round((0.25 - age) * 24) : 0;
      tile(cx, 'rosette', x + PEN_W / 2 - 8, y + LIFT - 18 - pop, 16, 22);
    }
    if (sel === i || cursor === i) {
      const bob = Math.round(Math.abs(Math.sin(time * 5)) * 4);
      const top = y + LIFT - 18 - (sel === i ? 22 : 0) - bob;
      tile(cx, sel === i ? 'arrow' : 'arrow_hint', x + PEN_W / 2 - 9.5, Math.max(-18, top), 19, 16);
    }
  }
}
function drawFly(dt) {
  for (const f of fly) {
    f.t += dt;
    const u = Math.max(0, Math.min(1, f.t / f.dur));
    const x0 = slotX(f.a), y0 = slotY(f.a, f.j0), x1 = slotX(f.b), y1 = slotY(f.b, f.j1);
    const top = Math.min(y0, y1) - SLOT * 1.2;
    // quadratic arc over both pens
    const mx = (x0 + x1) / 2, my = top;
    const x = (1 - u) ** 2 * x0 + 2 * (1 - u) * u * mx + u * u * x1;
    const y = (1 - u) ** 2 * y0 + 2 * (1 - u) * u * my + u * u * y1;
    animal(f.kind, x, y, { flip: x1 < x0 });
  }
  const done = fly.filter((f) => f.t >= f.dur);
  if (!done.length) return;
  fly = fly.filter((f) => f.t < f.dur);
  for (const f of done) landed(f);
  if (!fly.length) afterSettle();
}
function drawFx(dt) {
  for (const f of fx) {
    f.t += dt;
    if (f.t < 0) continue;
    const spark = f.kind === 'spark';
    const i = spark ? Math.min(3, Math.floor(f.t / 0.07)) : Math.min(4, Math.floor(f.t / 0.06));
    const im = img[spark ? `fx_levelup_${i}` : `drop_dust_${i}`];
    if (!im) continue;
    cx.globalAlpha = Math.max(0, 1 - f.t / (spark ? 0.32 : 0.3));
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0);
    blit(cx, im, dev(wx(f.x)), dev(wy(f.y)), qOf(f.size / im.width * (spark ? 1 : 1.4) * P), { center: spark, flip: f.flip });
    cx.restore();
  }
  cx.globalAlpha = 1;
  fx = fx.filter((f) => f.t < 0.34);
}
function draw(dt) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  // everything below draws in device pixels on the identity transform
  if (bgLayer) cx.drawImage(bgLayer, 0, 0);
  drawPens();
  drawFly(dt);
  drawFx(dt);
}

// --- loop ---
let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  time += dt;
  for (let i = 0; i < shake.length; i++) shake[i] = Math.max(0, shake[i] - dt);
  if (bannerT > 0) {
    bannerT -= dt;
    if (bannerT <= 0) { if (hintText) $('banner').textContent = hintText; else $('banner').classList.add('hidden'); }
  }
  draw(paused && !won ? 0 : dt);
  requestAnimationFrame(frame);
}

// Test hook for Playwright checks, only on a local copy (X-20).
if (testHooks()) {
  window.__sort = {
    get state() { return state; }, get level() { return level; }, get moves() { return moves; }, get par() { return par; },
    get won() { return won; }, get sel() { return sel; }, get hint() { return hintText; }, get run() { return saved.run; }, get T() { return T; },
    get geom() { return { P, S, DPR, rows, cols, penW: PEN_W * S, W, H }; },
    tap: (i) => pick(i), start: (n) => { closeWindows(); paused = false; startLevel(n); },
    center: (i) => [wx(slotX(i)), wy(penBox[i].y + penH / 2)],
    // put a crafted position on the board (checks only)
    load: (pens, hid) => { state.pens = pens; state.hid = hid || pens.map((p) => p.map(() => false)); sync(); resize(); checkPosition(); },
  };
}

startLevel(Math.max(1, saved.level), true);
const resumed = !!saved.run;
applyLang();
window.addEventListener('resize', resize);
await loadAll();
// start window art at 1x: chick, sheep and hen
for (const [src, cls] of [['../stall/sprites/chick_1.png', ''], ['../assets/herpderp/sheep_idle1.png', ''], ['../assets/herpderp/hen_idle1.png', 'flip']]) {
  const im = new Image();
  im.src = src; im.alt = '';
  if (cls) im.className = cls;
  $('startArt').append(im);
}
started = true;
resize();
if (!saved.intro) {
  showStart();
} else {
  paused = false;
  // a level reloaded in a won or lost position says so again
  if (resumed) { if (solved(state)) win(); else checkPosition(); }
}
requestAnimationFrame(frame);
