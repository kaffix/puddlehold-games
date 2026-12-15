// Matschkegeln: aim, release, and a volley of mud balls bounces through the pins. Solo, local best list.
// Rules live in shared/kegeln.js; this file draws, plays sound and handles input.
// HerpDerp v6: fixed 30 Hz tick with interpolation, whole device pixels per art pixel, pixel budget,
// ph.lang / ph.audio, #atmosphere layer, red edge on a lost heart, fall 0.4 s / gone after 1.8 s.
import { K, createRun, throwBalls, step, recall, choosePerk, level, lowestRow, cellX, cellY, PERKS, cleanBoard, cleanName, addEntry, renameEntry } from '../shared/kegeln.js';
import { PIXEL_BUDGET } from '../js/dpr.js';
import { Lounge } from '../js/lounge.js';
import { snapZoom, rotateHint, testHooks, buzz, vibration, DEVICE_ONLY } from '../js/phone.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';

// ---------- i18n ----------
const TEXT = {
  de: {
    title: 'Matschkegeln', play: 'Los geht’s', again: 'Nochmal', menu: 'Menü', best: 'Bestenliste',
    howto: 'Ziel mit dem Finger, loslassen wirft alle Matschkugeln. Wirf die Kegel um, bevor sie bei dir ankommen. Alle fünf Runden gibt es ein Extra.',
    enterName: 'Neuer Eintrag! Dein Name:', empty: 'Noch keine Würfe.', rounds: 'Runde', kills: 'Kegel', points: 'Punkte',
    perkTitle: 'Such dir ein Extra aus', perkHint: 'Gilt bis zum Ende des Spiels.', recall: 'Zurückholen',
    over: 'Überrollt!', gaveUp: 'Aufgegeben', anon: 'Namenlos', lvl: 'Stufe',
    reach: n => n > 1 ? `${n} Herzen weg!` : 'Herz weg!', crit: 'Doppelt!', boss: 'Der Kegelkönig!', mire: 'Matsch hält die Kegel auf',
    aim: 'Ziehen und loslassen', balls: 'Kugeln', hearts: 'Herzen',
    giveUp: 'Aufgeben', giveUpHint: 'Das Spiel endet und zählt mit den bisherigen Punkten.',
    keys: [['Maus', 'Zielen, loslassen wirft'], ['R', 'Kugeln zurückholen'], ['Esc P', 'Pause'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Finger ziehen', 'Zielen'], ['Loslassen', 'Werfen'], ['Nach unten ziehen', 'Abbrechen'], ['☰', 'Menü']],
    perks: {
      more: ['Mehr Matsch', '+2 Kugeln'], heavy: ['Schwerer Matsch', '+1 Schaden pro Treffer'],
      splash: ['Spritzer', '25 % Chance: auch die Nachbarn kriegen 1 ab'], pierce: ['Durchschlag', 'Kugeln fliegen durch umgeworfene Kegel'],
      bank: ['Bandenwurf', '+1 Schaden pro Abpraller an der Bande'], crit: ['Volltreffer', '15 % Chance auf doppelten Schaden'],
      heart: ['Brotzeit', '+1 Herz'], shovel: ['Schaufel', 'Räumt die unterste Reihe sofort ab'], mire: ['Sumpfboden', 'Die Kegel rücken 2 Runden nicht vor'],
    },
  },
  en: {
    title: 'Mud Pins', play: 'Let’s go', again: 'Again', menu: 'Menu', best: 'High scores',
    howto: 'Aim with your finger, release to throw all mud balls. Knock the pins over before they reach you. Every five rounds you get a perk.',
    enterName: 'New entry! Your name:', empty: 'No throws yet.', rounds: 'Round', kills: 'Pins', points: 'Points',
    perkTitle: 'Pick a perk', perkHint: 'Lasts until the game ends.', recall: 'Call back',
    over: 'Overrun!', gaveUp: 'Given up', anon: 'Nameless', lvl: 'level',
    reach: n => n > 1 ? `${n} hearts lost!` : 'Heart lost!', crit: 'Double!', boss: 'The Pin King!', mire: 'Mud holds the pins back',
    aim: 'Drag and release', balls: 'Balls', hearts: 'Hearts',
    giveUp: 'Give up', giveUpHint: 'The game ends and counts with the points so far.',
    keys: [['Mouse', 'Aim, release to throw'], ['R', 'Call the balls back'], ['Esc P', 'Pause'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag', 'Aim'], ['Release', 'Throw'], ['Drag down', 'Cancel'], ['☰', 'Menu']],
    perks: {
      more: ['More mud', '+2 balls'], heavy: ['Heavy mud', '+1 damage per hit'],
      splash: ['Splash', '25 % chance: the neighbours take 1 too'], pierce: ['Pierce', 'Balls fly on through pins they knock over'],
      bank: ['Bank shot', '+1 damage per bounce off the rail'], crit: ['Bullseye', '15 % chance of double damage'],
      heart: ['Snack', '+1 heart'], shovel: ['Shovel', 'Clears the lowest row right now'], mire: ['Mire', 'The pins do not move for 2 rounds'],
    },
  },
};
const shared = {
  lang() { try { const l = localStorage.getItem('ph.lang'); if (l === 'de' || l === 'en') return l; } catch {} return (navigator.language || 'de').startsWith('de') ? 'de' : 'en'; },
  setLang(l) { try { localStorage.setItem('ph.lang', l); } catch {} },
};
const store = {
  get(k, d) { try { const v = localStorage.getItem('ph-kegeln-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ph-kegeln-' + k, JSON.stringify(v)); } catch {} },
};
let lang = shared.lang();
const t = (k) => TEXT[lang][k];
const $ = (id) => document.getElementById(id);
// Every open window is refilled when the language changes (X-13)
function applyText() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${t('title')}`;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll('[data-dev]').forEach((el) => { el.textContent = DEVICE_ONLY[lang]; });
  $('hud-hearts').parentElement.title = t('hearts'); $('hud-wave').parentElement.title = t('rounds');
  $('hud-score').parentElement.title = t('points');
  renderBoards();
  if (G && G.phase === 'perk' && !$('perk').classList.contains('hidden')) showPerks();
  if (G && !$('over').classList.contains('hidden')) fillOver();
}

// ---------- images ----------
const HD = '../assets/herpderp/';
const OWN = ['ball', 'block_wood', 'block_iron', 'bucket', 'chest', 'dot', 'warn', 'rail_v', 'rail_h', 'foul', 'lane', 'approach', 'gutter', 'post', 'pit', 'arrow', 'shadow', 'shadow_wide', 'king', 'king_down',
  ...['birch', 'oak', 'iron'].flatMap((w) => [`pin_${w}`, `pin_${w}_down`]), ...[0, 1, 2, 3].map((i) => `splat_${i}`)];
const IMG_SRC = {
  grass: HD + 'tex_grass.png', hay: HD + 'hay.png',
  ...Object.fromEntries([1, 2, 3, 4].map((i) => [`back${i}`, `${HD}peasant_n_idle${i}.png`])),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`walk${i}`, `${HD}peasant_walk${i}.png`])),
  ...Object.fromEntries([1, 2, 3, 4].map((i) => [`goose${i}`, `${HD}goose_idle${i}.png`])),
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`dust${i}`, `${HD}drop_dust_${i}.png`])),
  ...Object.fromEntries(OWN.map((k) => [k, `sprites/${k}.png`])),
};
// foot anchors from the HerpDerp manifest (ax, ay)
const ANCHOR = { back1: [48, 106], back2: [45, 106], back3: [48, 107], back4: [47, 108], walk: [53, 114], goose: [35, 72], hay: [45, 78] };
const IMG = {};
const loadAll = Promise.all(Object.entries(IMG_SRC).map(([k, src]) => new Promise((res) => {
  const im = new Image(); im.onload = () => { IMG[k] = im; res(); }; im.onerror = res; im.src = src;
})));

// ---------- sound: shared ph.audio settings, Survivor's lounge music, small synth blips ----------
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
let blips = 0;   // a volley makes many hits in one tick; keep the mixer calm
function tone(f0, f1, dur, type = 'square', vol = 0.06, delay = 0) {
  if (!ac || blips > 6) return;
  blips++;
  const at = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(sfxBus); o.start(at); o.stop(at + dur);
}
const sfx = {
  throw: () => tone(240, 120, 0.1, 'triangle', 0.07),
  hit: (n) => tone(180 + Math.min(n, 12) * 30, 90, 0.05, 'triangle', 0.05),
  wall: () => tone(110, 80, 0.03, 'triangle', 0.03),
  down: () => { tone(520, 260, 0.08, 'square', 0.05); tone(300, 140, 0.12, 'triangle', 0.06, 0.03); },
  pickup: () => [660, 880].forEach((f, i) => tone(f, f, 0.06, 'square', 0.04, i * 0.05)),
  perk: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.12, 'square', 0.05, i * 0.07)),
  reach: () => { tone(220, 80, 0.4, 'sawtooth', 0.08); tone(110, 50, 0.5, 'square', 0.06, 0.05); },
  over: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.22, 'triangle', 0.07, i * 0.18)),
};
// Vibration patterns, made once (the shared switch lives in the menu's sound tab). Only the
// moments that matter buzz: a lost heart, the end, the pin king falling; not every pin.
const BUZZ = { reach: [60, 40, 90], over: [120, 60, 160], king: 40 };

// ---------- leaderboard (local until the Chronik knows this game) ----------
const getBoard = () => cleanBoard(store.get('board', []));
let lastEntry = 0;
function renderBoards() {
  const b = getBoard();
  for (const id of ['board-menu', 'board-over']) {
    const ol = $(id); ol.innerHTML = '';
    if (!b.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = t('empty'); ol.appendChild(li); continue; }
    b.forEach((e, i) => {
      const li = document.createElement('li'); if (e.d === lastEntry) li.className = 'me';
      const n = document.createElement('span'); n.className = 'n'; n.textContent = (i + 1) + '.';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = e.n;
      const s = document.createElement('span'); s.textContent = `${e.s} · ${t('rounds')} ${e.w}`;
      li.append(n, nm, s); ol.appendChild(li);
    });
  }
}

// ---------- canvas ----------
const cv = $('c'), ctx = cv.getContext('2d');
// Device pixels per world pixel come from snapZoom: whole steps from 2 up, 1.5 below (X-10, so a small
// screen or a desktop window does not fall back to the smallest lane). A whole zoom keeps every world
// pixel a whole number of device pixels even at a lower canvas resolution.
let VW = 360, VH = 640, scale = 1, OX = 0, OY = 0, quality = 0, maxQuality = 0;
const divisors = (n) => [...Array(n)].map((_, i) => i + 1).filter((d) => n % d === 0);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const real = Math.min(window.devicePixelRatio || 1, 4);
  // The lane's size on screen comes from the CSS size at the real pixel ratio: the zoom at which the lane
  // with its rails (344) fills the width and lane plus thrower still fit the height.
  const dev = snapZoom(Math.min(w * real / 344, h * real / (K.H + 90)));
  // Slow frames and the pixel budget only lower the canvas resolution, by whole divisors of a whole zoom:
  // a world pixel stays a whole number of canvas pixels and the browser scales the canvas up
  // (pixelated), so the lane keeps its size. Lowering the ratio in half steps shrank it for good.
  const steps = Number.isInteger(dev) ? divisors(dev) : [1];
  maxQuality = steps.length - 1;
  let i = Math.min(quality, maxQuality);
  while (i < maxQuality && w * h * (real / steps[i]) ** 2 > PIXEL_BUDGET) i++;
  const f = steps[i];
  cv.width = Math.round(w * real / f); cv.height = Math.round(h * real / f);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${w}px`; cv.style.height = `${h}px`;
  scale = dev / f;
  VW = cv.width / scale; VH = cv.height / scale;
  // lane centred; its bottom (the throw line) leaves room for the thrower's upper body
  OX = Math.round((VW - K.W) / 2);
  // below the status bar (about 64 px) with the thrower's zone (about 110 px) under it; spare height is split
  OY = Math.round(Math.max(Math.min(76, VH - K.H - 60), 76 + (VH - 76 - K.H - 110) / 2));
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener('resize', () => { resize(); hudKey = ''; }); resize();

// ---------- game state ----------
let G = null, state = 'menu';
let prev = new Map();             // ball id -> position before the last tick (interpolation)
let acc = 0, alpha = 0, flyT = 0;
let rows = new Map();             // target id -> drawn row (slides down after a turn)
let hitT = new Map();             // target id -> wobble time after a hit
let corpses = [], splats = [], texts = [], puffs = [];
let thrower = { x: K.W / 2, walkT: 0, dir: 1 };
let aim = null;                   // { x, y } in lane coordinates while the finger is down
let shake = 0;

function newGame(seed = (Math.random() * 2 ** 31) >>> 0) {
  G = createRun(seed);
  prev = new Map(); rows = new Map(); hitT = new Map(); corpses = []; splats = []; texts = []; puffs = [];
  thrower = { x: G.lx, walkT: 0, dir: 1 }; aim = null; acc = 0; flyT = 0;
  for (const tg of G.targets) rows.set(tg.id, tg.row - 1);
}

function say(text, x, y, color = '#fff6dc', size = 112 / 3) { texts.push({ text, x, y, color, size, life: 1.3 }); }
function hurt(low) {
  const el = $('hurt-edge');
  el.classList.remove('low');
  el.style.transition = 'none'; el.style.opacity = '0.9';
  requestAnimationFrame(() => {
    el.style.transition = 'opacity .6s'; el.style.opacity = '0';
    if (low) setTimeout(() => { if (G && G.hearts === 1 && state === 'play') el.classList.add('low'); }, 650);
  });
}

function handleEvents() {
  for (const e of G.events) {
    if (e.type === 'throw') sfx.throw();
    else if (e.type === 'hit') {
      hitT.set(e.id, 0.18); sfx.hit(e.n);
      if (e.crit) say(t('crit'), cellX(e.col), cellY(e.row) - 18, '#ffd43a', 56 / 3);
    } else if (e.type === 'wall') sfx.wall();
    else if (e.type === 'down') {
      const kind = e.kind === 'king' ? 'king' : e.kind === 'block' ? 'block' : 'pin';
      corpses.push({ x: cellX(e.col), y: cellY(e.row), sprite: spriteOf({ kind: e.kind, max: e.max }), down: kind === 'block' ? null : `${spriteOf({ kind: e.kind, max: e.max })}_down`, t: 0 });
      puffs.push({ x: cellX(e.col), y: cellY(e.row) + 10, t: 0 });
      say(`+${e.max * (e.kind === 'king' ? 3 : 1)}`, cellX(e.col), cellY(e.row) - 10, '#ffd43a', 56 / 3);
      sfx.down(); if (e.kind === 'king') buzz(BUZZ.king);
    } else if (e.type === 'splash') splats.push({ x: cellX(e.col), y: cellY(e.row), t: 0 });
    else if (e.type === 'pickup') {
      sfx.pickup();
      say(e.kind === 'ball' ? '+1' : '!', cellX(e.col), cellY(e.row) - 12, e.kind === 'ball' ? '#fff6dc' : '#ffd43a', 56 / 3);
    } else if (e.type === 'land') { /* the first one sets where the thrower walks */ }
    else if (e.type === 'reach') {
      sfx.reach(); buzz(BUZZ.reach); shake = 10; hurt(G.hearts === 1);
      say(t('reach')(e.n), K.W / 2, K.H - 70, '#ff6b5a');
      for (const c of e.cols) splats.push({ x: cellX(c), y: K.H - K.CELL / 2, t: 0 });
    } else if (e.type === 'mire') say(t('mire'), K.W / 2, K.H / 2, '#cfe6a0', 56 / 3);
    else if (e.type === 'perk') sfx.perk();
    else if (e.type === 'over') { sfx.over(); buzz(BUZZ.over); endGame('over'); }
  }
  // splashes at every ball/target contact are drawn from hits directly
  G.events.length = 0;
}

function tick() {
  for (const b of G.flying) prev.set(b.id, { x: b.x, y: b.y });
  const before = G.wave;
  step(G);
  for (const b of G.flying) if (b.t === 1) prev.set(b.id, { x: G.lx, y: K.H - K.R - 1 });
  handleEvents();
  if (G.wave !== before || G.phase !== 'fly') afterTurn(before);
}
function afterTurn(before) {
  prev.clear(); flyT = 0;
  $('flybar').classList.add('hidden');
  if (G.wave !== before && G.wave % K.BOSS_EVERY === 0) say(t('boss'), K.W / 2, K.CELL * 1.6, '#ffd43a');
  for (const tg of G.targets) if (!rows.has(tg.id)) rows.set(tg.id, tg.row - 1);
  if (G.phase === 'perk') showPerks();
}

function endGame(reason) {
  if (state !== 'play') return;
  state = 'over'; G.reason = reason; G.overT = 0;
  $('flybar').classList.add('hidden');
  $('hurt-edge').classList.remove('low');
  // The entry is made now, with the last name used, so closing the page afterwards loses nothing (MK-04)
  const nm = cleanName(store.get('name', '')) || t('anon');
  const res = addEntry(getBoard(), nm, G.score, G.wave);
  G.entry = 0;
  if (res.entry) { store.set('board', res.board); G.entry = res.entry.d; lastEntry = G.entry; }
}
// Window text that depends on the round; also called on a language change while it is open
function fillOver() {
  $('over-title').textContent = t(G.reason);
  $('over-score').textContent = G.score;
  $('over-wave').textContent = G.wave;
  $('over-kills').textContent = G.kills;
  renderBoards();
}
let overShownAt = 0;
function showOver() {
  fillOver();
  $('name-row').classList.toggle('hidden', !G.entry);
  $('name').value = store.get('name', '');
  overShownAt = performance.now();
  $('over').classList.remove('hidden');
}
// A change in the name field updates the entry at once; an empty field keeps the default name
function renameLast() {
  if (!G || !G.entry) return;
  const typed = cleanName($('name').value);
  if (typed) store.set('name', typed);
  store.set('board', renameEntry(getBoard(), G.entry, typed || t('anon')));
  renderBoards();
}

function showPerks() {
  const list = $('perk-list'); list.innerHTML = '';
  G.offer.forEach((p, i) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'phm-btn mk-perk';
    const img = document.createElement('img'); img.src = `sprites/perk_${p}.png`; img.alt = '';
    const name = document.createElement('b');
    const lv = level(G, p);
    name.textContent = t('perks')[p][0] + (PERKS[p] > 1 || (!PERKS[p] && lv) ? ` · ${t('lvl')} ${lv + 1}` : '');
    const d = document.createElement('small'); d.textContent = t('perks')[p][1];
    btn.append(img, name, d);
    btn.onclick = () => {
      if (!choosePerk(G, i)) return;
      handleEvents();
      for (const tg of G.targets) if (!rows.has(tg.id)) rows.set(tg.id, tg.row);
      if (G.phase === 'perk') showPerks(); else $('perk').classList.add('hidden');
    };
    list.appendChild(btn);
  });
  $('perk').classList.remove('hidden');
}

// ---------- update ----------
function update(dt) {
  if (!G) return;
  if (state === 'play' && G.phase === 'fly') {
    flyT += dt;
    // long volleys speed up so a turn never drags: x2 after 5 s, x3 after 10 s
    const speed = flyT > 10 ? 3 : flyT > 5 ? 2 : 1;
    acc += dt * speed;
    let n = 0;
    while (acc >= K.TICK && G.phase === 'fly' && n++ < 12) { acc -= K.TICK; tick(); }
    alpha = Math.min(1, acc / K.TICK);
    if (flyT > 2.5 && G.phase === 'fly') $('flybar').classList.remove('hidden');
  } else { acc = 0; alpha = 1; }
  // pins slide down to their new row
  for (const tg of G.targets) {
    const r = rows.has(tg.id) ? rows.get(tg.id) : tg.row - 1;
    rows.set(tg.id, r + Math.min(tg.row - r, dt * 4));
  }
  for (const [id, v] of hitT) { if (v - dt <= 0) hitT.delete(id); else hitT.set(id, v - dt); }
  // the thrower walks to where the first ball landed
  const tx = G.phase === 'fly' && G.landX != null ? G.landX : G.lx;
  const d = tx - thrower.x;
  if (Math.abs(d) > 1) { thrower.dir = Math.sign(d); thrower.x += Math.sign(d) * Math.min(Math.abs(d), dt * 140); thrower.walkT += dt; }
  else { thrower.x = tx; thrower.walkT = 0; }
  for (const c of corpses) c.t += dt;
  corpses = corpses.filter((c) => c.t < 1.8);
  for (const s of splats) s.t += dt;
  splats = splats.filter((s) => s.t < 0.4);
  for (const p of puffs) p.t += dt;
  puffs = puffs.filter((p) => p.t < 0.42);
  for (const tx2 of texts) { tx2.y -= 26 * dt; tx2.life -= dt; }
  texts = texts.filter((x) => x.life > 0);
  shake = Math.max(0, shake - dt * 30);
  if (state === 'over') { G.overT += dt; if (G.overT > 1.2 && $('over').classList.contains('hidden')) showOver(); }
}

// ---------- drawing (every visible object is a sprite; only text is rendered) ----------
function spr(name, x, y) { const im = IMG[name]; if (im) ctx.drawImage(im, Math.round(x), Math.round(y)); return im; }
function sprC(name, cx, cy) { const im = IMG[name]; if (im) ctx.drawImage(im, Math.round(cx - im.width / 2), Math.round(cy - im.height / 2)); return im; }
function figure(name, anchor, footX, footY, flip) {
  const im = IMG[name]; if (!im) return;
  footX = Math.round(footX); footY = Math.round(footY);
  if (flip) { ctx.save(); ctx.translate(footX, 0); ctx.scale(-1, 1); ctx.drawImage(im, -anchor[0], footY - anchor[1]); ctx.restore(); }
  else ctx.drawImage(im, footX - anchor[0], footY - anchor[1]);
}
function spriteOf(tg) {
  if (tg.kind === 'king') return 'king';
  if (tg.kind === 'block') return tg.max >= 30 ? 'block_iron' : 'block_wood';
  return tg.max >= 30 ? 'pin_iron' : tg.max >= 10 ? 'pin_oak' : 'pin_birch';
}
// Patterns are made once per image, not every frame (MK-10)
const PAT = {};
function pattern(name, x, y, w, h) {
  const im = IMG[name]; if (!im) return;
  PAT[name] = PAT[name] || ctx.createPattern(im, 'repeat');
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.fillStyle = PAT[name]; ctx.fillRect(0, 0, w, h); ctx.restore();
}
const INK = '#2b1a0e';
function outlined(text, x, y, size, color) {
  ctx.font = `700 ${Math.round((size) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2], [0, 3]]) ctx.fillText(text, Math.round(x + ox), Math.round(y + oy));
  ctx.fillStyle = color; ctx.fillText(text, Math.round(x), Math.round(y));
}

// Wooden lane with gutters, side rails and a back board; every part is a tile or sprite from
// scripts/make-kegeln.py, filled to exact lengths so nothing overhangs at the corners.
function drawLane() {
  pattern('grass', 0, 0, VW, VH);
  const L = OX, R = OX + K.W, top = OY, foul = OY + K.H;
  pattern('lane', L, top, K.W, K.H);
  pattern('approach', L, foul, K.W, VH - foul);
  const gw = IMG.gutter ? IMG.gutter.width : 6;
  pattern('gutter', L, top, gw, VH - top);
  ctx.save(); ctx.translate(R, 0); ctx.scale(-1, 1); pattern('gutter', 0, top, gw, VH - top); ctx.restore();
  const ar = IMG.arrow;
  if (ar) for (let c = 0; c < K.COLS; c++) spr('arrow', L + cellX(c) - ar.width / 2, foul - 96);
  const pit = IMG.pit; if (pit) pattern('pit', L, top, K.W, pit.height);
  const fl = IMG.foul; if (fl) pattern('foul', L, foul - fl.height / 2, K.W, fl.height);
  const rv = IMG.rail_v, rh = IMG.rail_h;
  const rw = rv ? rv.width : 12, bh = rh ? rh.height : 15;
  pattern('rail_v', L - rw, top - bh, rw, VH - top + bh);
  pattern('rail_v', R, top - bh, rw, VH - top + bh);
  pattern('rail_h', L - rw, top - bh, K.W + 2 * rw, bh);
  const po = IMG.post;
  if (po) { sprC('post', L - rw / 2, top - bh / 2); sprC('post', R + rw / 2, top - bh / 2); }
}
function drawTargets(time) {
  const low = lowestRow(G);
  // the busy tune while pins stand in the last two rows
  lounge?.setIntensity(low >= K.ROWS - 2 ? 1 : 0);
  const list = [...G.targets].sort((a, b) => a.row - b.row);   // lower rows in front (tall pins poke upwards)
  for (const tg of list) {
    const r = rows.get(tg.id) ?? tg.row;
    let x = OX + cellX(tg.col), y = OY + cellY(r);
    const h = hitT.get(tg.id);
    if (h) x += Math.round(Math.sin(h * 70) * 2);
    const danger = tg.row >= K.ROWS - 2;
    if (danger && G.phase === 'aim') x += Math.round(Math.sin(time * 18 + tg.col)) ;
    ctx.globalAlpha = Math.min(1, Math.max(0, r + 1));
    const name = spriteOf(tg);
    sprC(tg.kind === 'block' ? 'shadow_wide' : 'shadow', x, y + K.CELL / 2 - 6);
    const im = IMG[name];
    if (im) ctx.drawImage(im, Math.round(x - im.width / 2), Math.round(y + K.CELL / 2 - 2 - im.height));
    outlined(String(Math.max(0, tg.hp)), x, y + (tg.kind === 'block' ? 6 : 11), 112 / 3, tg.row === low && danger ? '#ff8a6a' : '#fff6dc');
    if (danger) spr('warn', x + 16, y - 34);
    ctx.globalAlpha = 1;
  }
  for (const p of G.pickups) {
    const x = OX + cellX(p.col), y = OY + cellY(p.row) + Math.round(Math.sin(time * 3 + p.col) * 2);
    sprC(p.kind === 'ball' ? 'bucket' : 'chest', x, y);
  }
}
function drawCorpses() {
  for (const c of corpses) {
    const x = OX + c.x, y = OY + c.y;
    ctx.globalAlpha = Math.max(0, Math.min(1, 2 * (1 - c.t / 1.8)));
    if (c.t < 0.4 || !c.down) {
      const im = IMG[c.sprite];   // falls backwards: sinks while it tips
      if (im) ctx.drawImage(im, Math.round(x - im.width / 2), Math.round(y + K.CELL / 2 - 2 - im.height + Math.min(c.t, 0.4) * 30));
    } else sprC(c.down, x, y + 18);
    ctx.globalAlpha = 1;
  }
}
function drawBalls() {
  if (G.phase !== 'fly') return;
  for (const b of G.flying) {
    const p = prev.get(b.id) || b;
    sprC('ball', OX + p.x + (b.x - p.x) * alpha, OY + p.y + (b.y - p.y) * alpha);
  }
}
function drawFx() {
  for (const s of splats) sprC('splat_' + Math.min(3, Math.floor(s.t * 10)), OX + s.x, OY + s.y);
  for (const p of puffs) {
    const im = IMG['dust' + Math.min(4, Math.floor(p.t * 12))];
    if (im) ctx.drawImage(im, Math.round(OX + p.x - im.width / 2), Math.round(OY + p.y - im.height * 0.7));
  }
  for (const tx of texts) {
    ctx.globalAlpha = Math.min(1, tx.life * 2);
    outlined(tx.text, OX + tx.x, OY + tx.y, tx.size, tx.color);
  }
  ctx.globalAlpha = 1;
}
// dotted aim line up to the first rail or pin, like a stretched string of mud drops
function drawAim() {
  if (!aim || G.phase !== 'aim' || state !== 'play') return;
  const dx = aim.x - G.lx, dy = aim.y - (K.H - K.R);
  if (dy > -8) return;
  const l = Math.hypot(dx, dy); let ux = dx / l, uy = dy / l;
  if (-uy < K.MIN_SIN) { uy = -K.MIN_SIN; ux = Math.sign(ux || 1) * Math.sqrt(1 - uy * uy); }
  let x = G.lx, y = K.H - K.R, bounced = 0;
  for (let s = 0, n = 0; s < 900 && n < 40; s += 3) {
    x += ux * 3; y += uy * 3;
    if (x < K.R || x > K.W - K.R) { ux = -ux; bounced++; if (bounced > 1) break; }
    if (y < K.R) break;
    if (G.targets.some((tg) => Math.hypot(x - cellX(tg.col), y - cellY(tg.row)) < (tg.kind === 'block' ? K.CELL / 2 - K.BOX_PAD : tg.kind === 'king' ? K.KING_R : K.PIN_R) + K.R)) break;
    if (s % 15 === 0) { sprC('dot', OX + x, OY + y); n++; }
  }
}
// Feet of the thrower: below the lane, but never so low that the figure is cut off at the screen bottom
const throwerFoot = () => Math.min(OY + K.H + 88, VH - 8);
function drawThrower(time) {
  const fy = throwerFoot();
  figure('goose' + (1 + (Math.floor(time * 4) % 4)), ANCHOR.goose, OX + K.W + 4, VH + 20, true);
  if (thrower.walkT > 0) {
    const f = 1 + (Math.floor(thrower.walkT * 14) % 8);
    figure('walk' + f, ANCHOR.walk, OX + thrower.x, fy, thrower.dir < 0);
  } else {
    const f = 1 + (Math.floor(time * 4) % 4);
    figure('back' + f, ANCHOR['back' + f], OX + thrower.x, fy, false);
  }
  if (G.phase === 'aim' && state === 'play') {
    sprC('ball', OX + G.lx, OY + K.H - K.R);
    const right = G.lx < K.W - 70;   // count beside the ball, on the side with room
    outlined(`x${G.balls}`, OX + G.lx + (right ? 40 : -40), OY + K.H - 14, 112 / 3, '#fff6dc');
  }
}

// Keeps the status bar clear of the system buttons: when it would reach them, the digits use the small size
function fitTopbar() {
  const bar = $('topbar'); bar.classList.remove('tight');
  const btns = [...document.querySelectorAll('.phm-sys [data-sys]')].filter((b) => b.offsetParent);
  if (!btns.length || bar.classList.contains('hidden')) return;
  const edge = Math.min(...btns.map((b) => b.getBoundingClientRect().left));
  const last = bar.lastElementChild.getBoundingClientRect().right;   // the content may spill past the capped box
  if (Math.max(bar.getBoundingClientRect().right, last + 12) > edge - 4) bar.classList.add('tight');
}
let hudKey = '';
function drawHud() {
  const key = `${state}|${G.hearts}|${G.wave}|${G.balls}|${G.score}`;
  if (key === hudKey) return;
  hudKey = key;
  $('topbar').classList.toggle('hidden', state === 'menu');
  $('hud-hearts').textContent = G.hearts;
  $('hud-wave').textContent = G.wave;
  $('hud-score').textContent = G.score;
  fitTopbar();
}

function render(now) {
  const time = now / 1000;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  const sx = Math.round((Math.random() - 0.5) * shake), sy = Math.round((Math.random() - 0.5) * shake);
  ctx.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);
  ctx.imageSmoothingEnabled = false;
  drawLane();
  if (!G) return;
  drawCorpses();
  drawTargets(time);
  drawBalls();
  drawFx();
  drawAim();
  drawThrower(time);
  if (state === 'play' && G.phase === 'aim' && G.wave === 1 && !aim) {
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 5);
    outlined(t('aim'), OX + K.W / 2, OY + K.H - 60, 112 / 3, '#fff6dc');
    ctx.globalAlpha = 1;
  }
  drawHud();
}

// ---------- loop (HerpDerp v6: step down the pixel ratio when frames are slow) ----------
let last = performance.now(), paused = false, slow = 0, frames = 0, checkT = 0;
function frame(now) {
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(raw, 1 / 15);
  // only clearly below 30 frames a second counts as slow (a steady 30 is fine)
  frames++; if (raw > 0.040) slow++;
  checkT += raw;
  if (checkT > 3) { if (slow > frames / 2 && quality < maxQuality) { quality++; resize(); } slow = 0; frames = 0; checkT = 0; }
  blips = 0;
  if (!paused) update(dt);
  render(now);
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'play') menu.open();
  last = performance.now(); applyAudio();
});

// ---------- input ----------
function toLane(e) {
  const r = cv.getBoundingClientRect();
  const px = (e.clientX - r.left) * (cv.width / r.width) / scale, py = (e.clientY - r.top) * (cv.height / r.height) / scale;
  return { x: px - OX, y: py - OY };
}
const canAim = () => state === 'play' && G.phase === 'aim' && !menu.isOpen();
// Only the first finger aims; a throw needs a short drag first, so a stray tap (or a thumb that lands
// on the screen to press something else) does not spend the volley (MK-09).
const DRAG_MIN = 10;     // CSS px
let aimId = null, aimFrom = null, dragged = false;
function endAim() { aim = null; aimId = null; aimFrom = null; dragged = false; }
cv.addEventListener('pointerdown', (e) => {
  audio();
  if (aimId !== null || !canAim()) return;
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch {}
  aimId = e.pointerId; aimFrom = { x: e.clientX, y: e.clientY }; dragged = false;
  aim = toLane(e);
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerId !== aimId || !aim || !canAim()) return;
  if (!dragged && Math.hypot(e.clientX - aimFrom.x, e.clientY - aimFrom.y) >= DRAG_MIN) dragged = true;
  aim = toLane(e);
});
function release(e) {
  if (e.pointerId !== aimId) return;
  const p = aim ? toLane(e) : null, ok = dragged && canAim();
  endAim();
  if (!p || !ok) return;
  if (p.y >= K.H - 8) return;   // dragged back below the throw line: cancel
  if (throwBalls(G, p.x - G.lx, p.y - (K.H - K.R))) { handleEvents(); acc = K.TICK; }
}
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', (e) => { if (e.pointerId === aimId) endAim(); });
cv.addEventListener('lostpointercapture', (e) => { if (e.pointerId === aimId) endAim(); });
function doRecall() { if (state === 'play' && G.phase === 'fly') { recall(G); handleEvents(); tick(); } }
$('recall').onclick = doRecall;
const windowOpen = (id) => !$(id).classList.contains('hidden');
window.addEventListener('keydown', (e) => {
  // Esc while the menu is open is handled by the menu itself; typing in the name field is left alone
  if (e.target === $('name')) { if (e.code === 'Escape') $('name').blur(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); menu.toggle(); return; }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (e.code === 'KeyR') { doRecall(); return; }
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (e.repeat || menu.isOpen() || rotate.on) return;
  if (e.target && e.target.tagName === 'BUTTON') return;      // a focused button reacts by itself
  // main button of the open window; the perk window has no main button (three choices)
  if (windowOpen('menu')) { e.preventDefault(); $('play').click(); }
  else if (windowOpen('over') && performance.now() - overShownAt > 500) { e.preventDefault(); $('again').click(); }
});

function start() {
  audio();
  $('menu').classList.add('hidden'); $('over').classList.add('hidden'); $('perk').classList.add('hidden');
  newGame(); state = 'play'; hudKey = ''; endAim();
  $('hurt-edge').style.opacity = '0'; $('hurt-edge').classList.remove('low');
}
$('play').onclick = start;
$('again').onclick = start;
$('tomenu').onclick = () => { $('over').classList.add('hidden'); $('menu').classList.remove('hidden'); state = 'menu'; newGame(); hudKey = ''; renderBoards(); };
$('name').addEventListener('input', renameLast);
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { renameLast(); $('name').blur(); } });

// Shared Puddlehold game menu and system buttons (vendor/puddlehold-hud, draft B)
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang,
  setLang: (l) => { lang = l; shared.setLang(lang); applyText(); sys.refresh(); rotate.refresh(); hudKey = ''; },
  group: () => false,
  title: () => t('title'),
  subtitle: () => state === 'play' ? `${t('rounds')} ${G.wave}` : '',
  stats: () => (G && state === 'play' ? [[t('points'), G.score], [t('kills'), G.kills], [t('balls'), G.balls]] : []),
  audio: {
    master: vol('master'), music: vol('music'), sfx: vol('sfx'),
    muted: () => snd.muted, toggleMute: () => { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); },
    vibrate: vibration,
  },
  keys: () => t('keys'),
  touch: () => t('touch'),
  allGames: true,
  scores: false,        // the lists of the phone games stay on the device
  leave: () => (state === 'play' ? { label: t('giveUp'), hint: t('giveUpHint') } : {}),
  onLeave: () => { if (state === 'play') { $('perk').classList.add('hidden'); endGame('gaveUp'); } },
  onOpen: () => { paused = true; endAim(); },
  onClose: () => { paused = rotate.on; last = performance.now(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.open(); } },
  touchMusic: true,
});
// The lane is too small on a phone held sideways (X-09): ask to turn it, and stand still meanwhile
const rotate = rotateHint({
  lang: () => lang,
  onChange: (on) => { if (on) { paused = true; endAim(); } else if (!menu.isOpen()) { paused = false; last = performance.now(); } },
});

newGame();
applyText();
loadAll.then(() => requestAnimationFrame(frame));
// Test hooks (Playwright smoke test and screenshots), only on a local copy (X-20)
if (testHooks()) {
  window.__kegeln = {
    get G() { return G; }, get state() { return state; }, get scale() { return scale; }, start,
    throwAt: (x, y) => { if (canAim() && throwBalls(G, x - G.lx, y - (K.H - K.R))) handleEvents(); },
    run: (ticks) => { for (let i = 0; i < ticks && G.phase === 'fly'; i++) tick(); },
    pick: (i) => { const b = $('perk-list').children[i]; if (b) b.click(); },
    // screen rows of the thrower's figure (top, bottom) and the screen height, in world pixels
    throwerBox: () => { const im = IMG.back1, a = ANCHOR.back1, fy = throwerFoot(); return { top: fy - a[1], bottom: fy - a[1] + im.height, VH }; },
    lane: () => ({ OX, OY, VW, VH, scale }),
  };
}
