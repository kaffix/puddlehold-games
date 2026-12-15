// Pfützenhüpfer: hold to charge, release to hop from puddle to puddle. Solo, local best list.
// Rules live in shared/hops.js; this file draws, plays sound and handles input.
// HerpDerp v6: fixed 30 Hz tick with interpolation, whole-pixel zoom steps, pickDpr budget,
// ph.lang / ph.audio, #atmosphere layer, red edge flash on a miss (the game's only "damage").
import { HOPS, createRun, press, release, step, chargeOf } from '../shared/hops.js';
import { pickDpr } from '../js/dpr.js';
import { Lounge } from '../js/lounge.js';
import { DEVICE_ONLY, testHooks } from '../js/phone.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';

const TEXT = {
  de: {
    title: 'Pfützenhüpfer',
    how1: 'Finger halten: Kraft sammeln',
    how2: 'Loslassen: springen',
    how3: 'Daneben heißt Schlamm.',
    start: 'Los geht’s',
    streak: 'Serie',
    again: 'Noch eine Runde',
    score: 'Pfützen',
    perfect: 'Volltreffer!',
    skip: 'Doppelsprung!',
    mud: 'Schlamm!',
    over: 'Zeit um!',
    best: 'Bestenliste',
    newBest: 'Neuer Rekord!',
    giveUp: 'Aufgeben',
    giveUpHint: 'Die Runde endet jetzt und zählt mit den bisherigen Punkten. Die Bestenliste bleibt.',
    stTime: 'Zeit', stStreak: 'Serie', stBest: 'Rekord',
    keys: [['Leertaste', 'Halten: Kraft sammeln, loslassen: springen'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Halten', 'Kraft sammeln'], ['Loslassen', 'Springen'], ['☰', 'Menü']],
  },
  en: {
    title: 'Puddle Hopper',
    how1: 'Hold: build up power',
    how2: 'Release: hop',
    how3: 'Miss and you land in the mud.',
    start: 'Let’s go',
    streak: 'Streak',
    again: 'Another round',
    score: 'Puddles',
    perfect: 'Bullseye!',
    skip: 'Double hop!',
    mud: 'Mud!',
    over: 'Time is up!',
    best: 'Best list',
    newBest: 'New record!',
    giveUp: 'Give up',
    giveUpHint: 'The round ends now and counts with the points so far. The best list stays.',
    stTime: 'Time', stStreak: 'Streak', stBest: 'Best',
    keys: [['Space', 'Hold: build up power, release: hop'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Hold', 'Build up power'], ['Release', 'Hop'], ['☰', 'Menu']],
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
const applyLang = () => { T = TEXT[lang]; document.documentElement.lang = lang; document.title = `Puddlehold: ${T.title}`; };
applyLang();

const VIEW_W = 300;   // world units wanted across a phone in portrait
const MIN_VIEW = 230; // never show less than this many world units across or 250 up

// HerpDerp sprites (anchor and 2x supersampling from client/assets/herpderp/manifest.json)
const SPR = {
  idle1: ['peasant_idle1', 53, 113], idle2: ['peasant_idle2', 51, 111],
  idle3: ['peasant_idle3', 50, 109], idle4: ['peasant_idle4', 50, 114],
  crouch: ['peasant_attack2', 46, 117], fly: ['peasant_walk3', 52, 116],
  shock: ['peasant_hit1', 52, 119], flat: ['peasant_dead3', 60, 53],
  sheep: ['sheep_idle1', 38, 65], goose: ['goose_idle1', 35, 72],
  hedge: ['hedge', 67, 104], rock: ['rock', 66, 98], pine: ['pine', 82, 244], oak: ['oak', 98, 210],
  dust0: ['drop_dust_0', 28, 24],
  grass: ['tex_grass', 0, 0], mud: ['tex_mud', 0, 0],
};
const img = {};
const loadImg = (k, src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { img[k] = im; res(); };
  im.onerror = () => res();
  im.src = src;
});
// Own sprites of this game (scripts/make-hops.py): sprites.json holds [w, h, ax, ay] in file pixels.
const loadAll = async () => {
  const own = await fetch('sprites/sprites.json').then((r) => r.json()).catch(() => ({}));
  for (const [k, [, , ax, ay]] of Object.entries(own)) SPR[k] = [null, ax, ay];
  await Promise.all([
    document.fonts ? document.fonts.load('20px "Jersey 10"').catch(() => {}) : null,
    ...Object.entries(SPR).filter(([, [file]]) => file).map(([k, [file]]) => loadImg(k, `../assets/herpderp/${file}.png`)),
    ...Object.keys(own).map((k) => loadImg(k, `sprites/${k}.png`)),
  ]);
};

// --- screen: whole device pixels per art pixel (Z), so every sprite pixel stays square ---
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, Z = 2, S = 1, GROUND = 0, HUD = 1, quality = 0;
let pattern = {};
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = pickDpr(window.devicePixelRatio || 1, W, H, quality);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  // even steps keep the 2x supersampled sprites at whole device pixels too
  const want = Math.min(W / VIEW_W, H / 290) * DPR;
  Z = Math.max(2, 2 * Math.round(want / 2));
  while (Z > 2 && (W * DPR / Z < MIN_VIEW || H * DPR / Z < 250)) Z -= 2;
  if (W * DPR / Z < MIN_VIEW * 0.8) Z = 1;
  S = Z / DPR;
  GROUND = snap(H * 0.6);
  HUD = W >= 1600 ? 1.5 : W >= 1100 ? 1.25 : 1;
  pattern = {};
  renderHud(true);
}
const snap = (v) => Math.round(v * DPR) / DPR;
const pat = (k) => {
  if (!pattern[k] && img[k]) pattern[k] = cx.createPattern(img[k], 'repeat');
  return pattern[k];
};
// Step down the pixel budget when more than half the frames of 3 s take over 28 ms.
const perf = { t: 0, n: 0, slow: 0 };
function watchFrames(dt) {
  perf.t += dt; perf.n++; if (dt > 0.028) perf.slow++;
  if (perf.t < 3) return;
  if (perf.slow > perf.n / 2 && quality < 3) { quality++; resize(); }
  perf.t = 0; perf.n = 0; perf.slow = 0;
}

// --- sound: ph.audio volumes like every game, Survivor's lounge music, tiny WebAudio blips (created on first touch) ---
const audioPrefs = (() => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } })();
const vol = (k, d) => (typeof audioPrefs[k] === 'number' ? Math.max(0, Math.min(1, audioPrefs[k])) : d);
const musicOn = () => audioPrefs.musicOn !== false;
// +5 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 1.78;
let ac = null, sfxBus = null, musicBus = null, lounge = null;
function applyAudio() {
  if (!ac) return;
  const on = audioPrefs.muted === true ? 0 : vol('master', 0.8);
  sfxBus.gain.value = (LOUD * on * vol('sfx', 0.8)) / 0.64;
  // Survivor's lounge tune at the level of the other phone games (sort, kegeln, heu)
  musicBus.gain.value = on * vol('music', 0.5) * 0.5 * 3.5;
  if (musicOn() && on > 0 && !document.hidden) lounge.start(); else lounge.stop();
}
// only the changed values go into ph.audio (the other games keep their own defaults)
const setAudioPref = (patch) => {
  Object.assign(audioPrefs, patch);
  try { localStorage.setItem('ph.audio', JSON.stringify({ ...JSON.parse(localStorage.getItem('ph.audio') || '{}'), ...patch })); } catch { /* storage may be blocked */ }
  applyAudio();
};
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
function tone(f0, f1, dur, type = 'square', vol = 0.08) {
  if (!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur);
}
function noise(dur, freq, vol = 0.25) {
  if (!ac) return;
  const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  s.buffer = b; s.connect(f).connect(g).connect(sfxBus); s.start();
}
const sfx = {
  hop: () => tone(260, 620, 0.16),
  splash: () => { noise(0.35, 2400); tone(900, 300, 0.12, 'sine', 0.06); },
  bull: () => { noise(0.3, 2600); tone(660, 1320, 0.1, 'square', 0.06); setTimeout(() => tone(990, 1980, 0.12, 'square', 0.05), 90); },
  mud: () => { noise(0.4, 380, 0.45); tone(140, 60, 0.3, 'sawtooth', 0.08); },
  over: () => { tone(520, 260, 0.25); setTimeout(() => tone(390, 130, 0.4), 220); },
};

// --- background props: seeded per run, not part of the rules ---
let deco = 1;
const drnd = () => { deco = (deco * 1664525 + 1013904223) >>> 0; return deco / 4294967296; };
const dr = (a, b) => a + drnd() * (b - a);
let decor = [], clouds = [];
function addDecor(upto) {
  while (!decor.length || decor[decor.length - 1].x < upto) {
    const x = (decor.length ? decor[decor.length - 1].x : -200) + dr(70, 190);
    const k = ['hedge', 'rock', 'pine', 'oak', 'sheep', 'goose', 'hedge', 'pine'][Math.floor(drnd() * 8)];
    decor.push({ x, k, depth: dr(0.35, 0.6), flip: drnd() < 0.5 });
  }
  while (!clouds.length || clouds[clouds.length - 1].x < upto * 0.1 + VIEW_W * 2) {
    const x = (clouds.length ? clouds[clouds.length - 1].x : -100) + dr(90, 220);
    clouds.push({ x, k: `cloud_${Math.floor(drnd() * 3)}`, y: dr(0.12, 0.45) });
  }
}

// --- game state ---
let state = 'title'; // title | play | over
let paused = false; // the shared menu is open
let g, camX = 0, prev = { x: 0, y: 0, cam: 0 }, acc = 0, pressAt = 0, overT = 0;
let popups = [], fxs = [], lastBest = null;
let pressPtr = null; // pointer (or 'key') that holds the charge: other fingers are ignored
const FX_FRAME = 0.07; // splash_0..4, mud_0..4

function setup(seed) {
  g = createRun(seed);
  deco = seed * 31 + 7; decor = []; clouds = [];
  camX = g.x - VIEW_W * 0.15; prev = { x: g.x, y: g.y, cam: camX };
  popups = []; fxs = [];
}
function newRun() {
  setup((Date.now() & 0xffffff) | 1);
  lastBest = null; overT = 0; acc = 0;
  state = 'play'; pressPtr = null;
  showCard();
}

const KEY = 'ph.hops.best';
// a broken list in the browser storage must not stop the round end: keep only well-formed entries
const cleanBest = (raw) => (Array.isArray(raw)
  ? raw.filter((e) => e && Number.isFinite(e.s) && e.s >= 0 && typeof e.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.d))
    .map((e) => ({ s: Math.floor(e.s), d: e.d })).sort((a, b) => b.s - a.s).slice(0, 5)
  : []);
let best = (() => { try { return cleanBest(JSON.parse(localStorage.getItem(KEY))); } catch { return []; } })();
function endRun() {
  state = 'over'; overT = 0;
  sfx.over();
  // the local day, not the UTC one: a round shortly after midnight belongs to the new day
  const now = new Date();
  const entry = { s: g.score, d: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` };
  best = [...best, entry].sort((a, b) => b.s - a.s).slice(0, 5);
  lastBest = g.score > 0 && best.includes(entry) ? entry : null; // no record for 0 puddles
  try { localStorage.setItem(KEY, JSON.stringify(best)); } catch { /* private mode */ }
  showCard();
}

// numbers and dates follow the game language, not the browser's
const locale = () => (lang === 'de' ? 'de-DE' : 'en-GB');
const num = (v) => v.toLocaleString(locale());
const popup = (text, color, dy = 0) => popups.push({ text, color, x: g.x, y: -76 + dy, t: 0 });
const hurt = document.getElementById('hurt-edge');
function onEvent(e) {
  if (e.type === 'hop') sfx.hop();
  else if (e.type === 'mud') {
    sfx.mud(); popup(T.mud, '#c9a06a'); fxs.push({ kind: 'mud', x: e.x, t: 0 });
    if (hurt) { hurt.style.transition = 'none'; hurt.style.opacity = '0.55'; requestAnimationFrame(() => { hurt.style.transition = 'opacity .6s'; hurt.style.opacity = '0'; }); }
  } else if (e.type === 'splash' || e.type === 'bull') {
    fxs.push({ kind: 'splash', x: e.x, t: 0 });
    if (e.type === 'bull') { sfx.bull(); popup(`${T.perfect} +${num(HOPS.BONUS_TIME)} s`, '#ffe066'); } else sfx.splash();
    if (e.jumped > 1) popup(T.skip, '#9fd8ff');
    if (e.gain) popup(`+${e.gain}`, '#ffffff', -26);
  } else if (e.type === 'over') endRun();
}

function tick() {
  prev = { x: g.x, y: g.y, cam: camX };
  if (state === 'play' && !paused) {
    step(g);
    for (const e of g.events) onEvent(e);
    g.events.length = 0;
  }
  if (lounge) lounge.setIntensity(state === 'play' && g.timeLeft < 8 ? 1 : 0); // busier tune for the last seconds
  camX += (g.x - VIEW_W * 0.15 - camX) * 0.16;
  addDecor(camX + VIEW_W * 2.5);
  decor = decor.filter((d) => d.x - camX * d.depth > -300);
  clouds = clouds.filter((c) => c.x - camX * 0.08 > -300);
}
function animate(dt) {
  if (paused) return;
  for (const q of fxs) q.t += dt;
  fxs = fxs.filter((q) => q.t < FX_FRAME * 5);
  for (const q of popups) q.t += dt;
  popups = popups.filter((q) => q.t < 1.1);
  if (state === 'over') overT += dt;
}

// --- drawing: every position snaps to a device pixel ---
function sprite(key, wx, wy, flip = false, alpha = 1) {
  const im = img[key]; if (!im) return;
  const [, ax, ay] = SPR[key];
  const k = S / 2; // 2x supersampled files
  const w = im.width * k, h = im.height * k;
  cx.globalAlpha = alpha;
  if (flip) {
    cx.save(); cx.translate(snap(wx), 0); cx.scale(-1, 1);
    cx.drawImage(im, snap(-ax * k), snap(wy - ay * k), w, h);
    cx.restore();
  } else cx.drawImage(im, snap(wx - ax * k), snap(wy - ay * k), w, h);
  cx.globalAlpha = 1;
}
let view = { x: 0, y: 0, cam: 0 };
const sx = (x) => (x - view.cam) * S;

function strip(key, depth, y) {
  const im = img[key]; if (!im) return;
  const w = im.width * S / 2, h = im.height * S / 2;
  let x = -((((view.cam * depth * S) % w) + w) % w);
  for (; x < W; x += w) cx.drawImage(im, snap(x), snap(y - h), w, h);
}

// 9-slice of the wooden board sprite (4 art px frame); z = device px per art px.
function board(x, y, w, h, z) {
  const im = img.board; if (!im) return;
  x = snap(x); y = snap(y); w = snap(w); h = snap(h);
  const c = 8, cz = Math.min(4 * z / DPR, w / 2, h / 2), m = im.width - 2 * c;
  const xs = [[0, c, x, cz], [c, m, x + cz, w - 2 * cz], [c + m, c, x + w - cz, cz]];
  const ys = [[0, c, y, cz], [c, m, y + cz, h - 2 * cz], [c + m, c, y + h - cz, cz]];
  for (const [sx0, sw, dx, dw] of xs) for (const [sy0, sh, dy, dh] of ys) {
    if (dw > 0 && dh > 0) cx.drawImage(im, sx0, sy0, sw, sh, dx, dy, dw, dh);
  }
}
// Bar fill: the fill sprite is 6 art px tall; it is drawn at whole art pixels only.
function barFill(key, x, y, w, h, z) {
  const f = img[key]; if (!f || w <= 0 || h <= 0) return;
  cx.drawImage(f, snap(x), snap(y), snap(w), snap(h));
}
const fillKey = (c) => (c >= 0.8 ? 'fill_red' : c >= 0.5 ? 'fill_yellow' : 'fill_green');

function drawWorld() {
  // tiled across at art-pixel size, stretched only down to the horizon: stretching the 4 px
  // strip over the whole width smeared its dithered band seams into wide blocks
  if (img.sky) for (let x = 0, tw = img.sky.width * S / 2; x < W; x += tw) cx.drawImage(img.sky, x, 0, tw, GROUND);
  for (const c of clouds) {
    const x = (c.x - view.cam * 0.08) * S;
    if (x > -150 && x < W + 150) sprite(c.k, x, GROUND * c.y);
  }
  strip('hills_far', 0.12, GROUND);
  strip('hills_near', 0.28, GROUND);
  for (const d of decor) {
    const x = (d.x - view.cam * d.depth) * S;
    if (x > -200 && x < W + 200) sprite(d.k, x, GROUND - 6 * S, d.flip);
  }
  // ground: HerpDerp grass edge over mud, one texture pixel = one art pixel
  cx.save();
  cx.translate(snap(-((view.cam * S) % (64 * S))), GROUND);
  cx.scale(S, S);
  cx.fillStyle = pat('mud') || '#5a3b1e'; cx.fillRect(-64, 0, W / S + 128, (H - GROUND) / S + 64);
  cx.fillStyle = pat('grass') || '#4c8a2c'; cx.fillRect(-64, -4, W / S + 128, 10);
  cx.restore();
  for (const p of g.puddles) {
    const x = sx(p.x);
    if (x > -60 * S && x < W + 60 * S) sprite(`puddle_${p.w}`, x, GROUND + 16 * S);
  }
}

function drawPlayer(now) {
  const x = sx(view.x), feet = GROUND + 14 * S, y = feet + view.y * S;
  if (g.mode !== 'stuck') sprite('shadow', x, feet + 2 * S, false, 1 - Math.min(0.7, -view.y / 120));
  let key = `idle${1 + (Math.floor(now / 180) % 4)}`;
  if (state === 'over') key = 'shock';
  else if (g.charging) key = 'crouch';
  else if (g.mode === 'air') key = 'fly';
  else if (g.mode === 'stuck') key = g.t < HOPS.STUCK * 0.7 ? 'flat' : 'shock';
  sprite(key, x, g.mode === 'stuck' ? y + 6 * S : y);
  if (g.mode === 'stuck') sprite('dust0', x, feet - 2 * S, false, Math.max(0, 1 - g.t / HOPS.STUCK));

  if (g.charging) {
    // power bar beside the peasant: wooden frame, fill grows from below
    const c = chargeOf((now - pressAt) / 1000);
    const bw = 14 * S, bh = 64 * S, bx = x - 44 * S, by = feet - 74 * S, pad = 4 * S;
    board(bx, by, bw, bh, Z);
    const ih = bh - 2 * pad, fh = snap(ih * c);
    barFill(fillKey(c), bx + pad, by + pad + ih - fh, bw - 2 * pad, fh, Z);
  }
}

function drawFx() {
  for (const q of fxs) sprite(`${q.kind}_${Math.min(4, Math.floor(q.t / FX_FRAME))}`, sx(q.x), GROUND + 16 * S);
  for (const q of popups) {
    const a = 1 - q.t / 1.1;
    text(q.text, Math.min(W * 0.7, Math.max(W * 0.3, sx(q.x))), GROUND + (q.y - q.t * 30) * S, Math.max(18, 11 * S) * HUD, q.color, 'center', a);
  }
}

function text(s, x, y, size, color = '#fff', align = 'center', alpha = 1) {
  cx.globalAlpha = alpha;
  // readable sans face (15.11.2026), slightly larger than the nominal size
  cx.font = `700 ${Math.round(size * 1.05)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  cx.textAlign = align; cx.textBaseline = 'middle';
  cx.lineJoin = 'round'; cx.lineWidth = Math.max(3, size / 5); cx.strokeStyle = '#2a1608';
  cx.strokeText(s, x, y); cx.fillStyle = color; cx.fillText(s, x, y);
  cx.globalAlpha = 1;
}

// Round HUD: score, time and streak sit in the wooden #topbar (DOM); the canvas only draws the time bar below it.
const $ = (id) => document.getElementById(id);
let hudKey = '', hudBottom = 56;
function renderHud(force = false) {
  const show = state !== 'title';
  const t = Math.ceil(g.timeLeft);
  const key = [show, lang, g.score, t, g.streak].join('|');
  if (key === hudKey && !force) return;
  hudKey = key;
  $('topbar').hidden = !show;
  $('hud-score-l').textContent = T.score; $('hud-score').textContent = num(g.score);
  $('hud-time').textContent = t; $('hud-time').classList.toggle('low', g.timeLeft < 8);
  $('hud-streak-w').hidden = g.streak <= 1;
  $('hud-streak-l').textContent = T.streak; $('hud-streak').textContent = g.streak;
  if (show) hudBottom = $('topbar').getBoundingClientRect().bottom;
}
function drawHud() {
  if (state === 'title') return;
  const u = HUD, uz = Math.max(2, Math.round(1.5 * u * DPR)); // device px per art px for boards
  const top = hudBottom + 10;
  const bw = Math.min(W - 2 * 24, 420 * u), bx = (W - bw) / 2, bh = 14 * uz / DPR, pad = 4 * uz / DPR;
  board(bx, top, bw, bh, uz);
  barFill(g.timeLeft < 8 ? 'fill_red' : 'fill_yellow', bx + pad, top + pad, (bw - 2 * pad) * Math.min(1, g.timeLeft / HOPS.ROUND), bh - 2 * pad, uz);
}

function frame(now, alpha) {
  view = { x: prev.x + (g.x - prev.x) * alpha, y: prev.y + (g.y - prev.y) * alpha, cam: prev.cam + (camX - prev.cam) * alpha };
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.imageSmoothingEnabled = false;
  drawWorld();
  drawPlayer(now);
  drawFx();
  renderHud();
  drawHud();
}

// --- input: the first finger (or Space/Enter) holds the charge; further fingers are ignored ---
function down(id) {
  audio();
  if (paused || state !== 'play' || pressPtr !== null) return;
  if (press(g)) { pressAt = performance.now(); pressPtr = id; }
}
function up(id) {
  if (id !== pressPtr) return;
  pressPtr = null;
  if (state === 'play' && !paused && g.charging) release(g, (performance.now() - pressAt) / 1000);
}
cv.addEventListener('pointerdown', (e) => { e.preventDefault(); down(e.pointerId); });
window.addEventListener('pointerup', (e) => up(e.pointerId));
window.addEventListener('pointercancel', (e) => up(e.pointerId));
const toggleMute = () => { audio(); setAudioPref({ muted: audioPrefs.muted !== true }); sys.refresh(); };
const toggleMusic = () => { audio(); setAudioPref({ musicOn: !musicOn() }); sys.refresh(); };
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  // the open menu handles Esc itself; this is only for the closed menu
  if (e.code === 'Escape' || e.code === 'KeyP') { menu.toggle(); e.preventDefault(); return; }
  if (e.code === 'KeyM') { toggleMute(); return; }
  if (e.code === 'KeyN') { toggleMusic(); return; }
  if (paused || (e.code !== 'Space' && e.code !== 'Enter')) return;
  e.preventDefault();
  if (state === 'play') down('key'); else startRound();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') up('key'); });
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (document.hidden && g) { g.charging = false; pressPtr = null; } applyAudio(); });

// --- start and result windows: the shared phone windows (css/phone.css), in a card layer of their own;
// the canvas only draws the world and the time bar ---
const card = document.createElement('div');
card.className = 'hops-card';
card.hidden = true;
document.body.append(card);
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dayOf = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), lang === 'de' ? { day: '2-digit', month: '2-digit' } : { day: 'numeric', month: 'short' });
let cardTimer = 0;
// (Re)fills the open window; also called when the language changes.
function showCard() {
  clearTimeout(cardTimer);
  if (state === 'play') { card.hidden = true; return; }
  let sub = '', mid;
  if (state === 'title') {
    mid = `<p class="hhow">${esc(T.how1)}\n${esc(T.how2)}\n${esc(T.how3)}</p>`;
  } else {
    sub = `<p class="hsub">${esc(`${T.score}: ${num(g.score)}`)}${lastBest && best[0] === lastBest ? `\n${esc(T.newBest)}` : ''}</p>`;
    const rows = best.map((e, i) => `<li${e === lastBest ? ' class="me"' : ''}><span>${i + 1}.</span><b>${esc(num(e.s))}</b><small>${esc(dayOf(e.d))}</small></li>`).join('');
    mid = `<div class="hcard"><h3>${esc(T.best)}</h3><ol class="hops-best">${rows}</ol><p class="hops-dev">${esc(DEVICE_ONLY[lang])}</p></div>`;
  }
  // A tap that was still on the screen as the round ended must not start the next one.
  const wait = state === 'over' ? Math.max(0, 0.8 - overT) : 0;
  card.innerHTML = `<div class="phm-panel hpanel"><h2>${esc(state === 'title' ? T.title : T.over)}</h2>${sub}<div class="hscroll">${mid}</div>
    <div class="hbtns"><button class="phm-btn phm-big" type="button" data-go${wait ? ' disabled' : ''}>${esc(state === 'title' ? T.start : T.again)}</button></div></div>`;
  card.hidden = false;
  if (wait) cardTimer = setTimeout(() => { const bt = card.querySelector('[data-go]'); if (bt) bt.disabled = false; }, wait * 1000);
}
function startRound() {
  const bt = card.querySelector('[data-go]');
  if (card.hidden || !bt || bt.disabled) return;
  audio();
  newRun();
}
card.addEventListener('click', (e) => { if (e.target.closest('[data-go]')) startRound(); });

// --- shared Puddlehold menu and system buttons (vendor/puddlehold-hud) ---
const menu = mountMenu(document.body, {
  lang: () => lang,
  setLang: (l) => { lang = l; try { localStorage.setItem('ph.lang', l); } catch { /* storage may be blocked */ } applyLang(); sys.refresh(); showCard(); renderHud(true); },
  group: () => false,
  title: () => T.title,
  subtitle: () => (state === 'play' ? `${T.score}: ${num(g.score)}` : ''),
  stats: () => (state === 'play' ? [[T.score, num(g.score)], [T.stTime, `${Math.ceil(g.timeLeft)} s`], [T.stStreak, g.streak], [T.stBest, best[0] ? num(best[0].s) : 0]] : []),
  audio: {
    master: { get: () => vol('master', 0.8), set: (v) => setAudioPref({ master: v }) },
    music: { get: () => vol('music', 0.5), set: (v) => setAudioPref({ music: v }) },
    sfx: { get: () => vol('sfx', 0.8), set: (v) => setAudioPref({ sfx: v }) },
    muted: () => audioPrefs.muted === true,
    toggleMute,
  },
  allGames: true,
  scores: false, // the list stays on this device
  keys: () => T.keys,
  touch: () => T.touch,
  // the red button only while a round runs; the way back is the fixed "All games" link
  leave: () => (state === 'play' ? { label: T.giveUp, hint: T.giveUpHint } : {}),
  onLeave: () => { if (state === 'play') endRun(); },
  onOpen: () => { paused = true; if (g) g.charging = false; pressPtr = null; },
  onClose: () => { paused = false; },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: musicOn, toggle: toggleMusic },
  sound: { on: () => audioPrefs.muted !== true, toggle: toggleMute },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});

setup(7); // calm demo field behind the title
showCard();
resize();
await loadAll();
pattern = {};
renderHud(true);
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  watchFrames(dt);
  acc += dt;
  while (acc >= HOPS.TICK) { tick(); acc -= HOPS.TICK; }
  animate(dt);
  frame(now, acc / HOPS.TICK);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// test hook for headless checks (local copy only)
if (testHooks()) window.__hops = { get paused() { return paused; }, get state() { return state; }, get g() { return g; }, get z() { return Z; }, get best() { return best; }, get pressPtr() { return pressPtr; }, get lounge() { return lounge; }, get hudBottom() { return hudBottom; }, get popups() { return popups; }, event: onEvent };
