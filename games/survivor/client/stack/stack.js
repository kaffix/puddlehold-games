import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { phoneDpr, snapZoom, testHooks, buzz, vibration, DEVICE_ONLY } from '../js/phone.js';
import {
  BW, BH, STONE, makePart, swingSpeed, swingAmp, newSway, stepSway, shiftOf, judgeDrop, dropScore, calmAfter,
  unstableAt, leanRatio, LEAN_WARN, cleanBoard, cleanName, addEntry, renameEntry,
} from './rules.js';

// Own sprites (scripts/make-stack.py) plus figures and props from the shared HerpDerp set
const HD = '../assets/herpderp/';
const OWN = [
  ...['wall', 'window', 'arrowslit', 'banner', 'gate', 'battlement', 'tower'].flatMap(k => [`${k}_grey`, `${k}_sand`]),
  'flag1', 'flag2', 'beam', 'pulley', 'hook', 'rope', 'heart', 'heart_empty', 'cloud1', 'cloud2', 'cloud3',
  'hills_far', 'hills_near', 'sky_day', 'sky_dusk', 'star', 'star_small', 'sparkle', 'shadow', 'shadow_wide', 'icon_floors', 'icon_points',
];
const IMG_SRC = {
  oak: HD + 'oak.png', pine: HD + 'pine.png', grass: HD + 'tex_grass.png', hay: HD + 'hay.png',
  ...Object.fromEntries([1, 2, 3, 4].flatMap(i => [[`peasant${i}`, `${HD}peasant_idle${i}.png`], [`pig${i}`, `${HD}pig_idle${i}.png`]])),
  ...Object.fromEntries([0, 1, 2, 3, 4].map(i => [`dust${i}`, `${HD}drop_dust_${i}.png`])),
  ...Object.fromEntries(OWN.map(k => [k, `sprites/${k}.png`])),
};

// ---------- i18n ----------
const TEXT = {
  de: {
    title: 'Turmstapler', play: 'Los geht’s', again: 'Nochmal', menu: 'Menü', best: 'Bestenliste',
    howto: 'Tippe im richtigen Moment, damit das Burgteil genau auf den Turm fällt. Je höher, desto mehr wackelt er. Hängt der Turm zu weit zu einer Seite, stürzt er ein, auch wenn noch Herzen übrig sind: Gleiche die Schieflage mit dem nächsten Teil aus.',
    enterName: 'Neuer Eintrag! Dein Name:', empty: 'Noch keine Türme.', floors: 'Stockwerk', floorsShort: 'Stockwerke',
    perfect: 'Perfekt!', combo: 'Serie', miss: 'Daneben!', collapse: 'Eingestürzt!', outOfParts: 'Keine Teile mehr!',
    tapToDrop: 'Tippen!', detail: (f, p) => `${f} Stockwerke · ${p} perfekt`, sound: on => on ? 'Ton an' : 'Ton aus',
    lang: 'English', anon: 'Namenlos', paused: 'Pause', gaveUp: 'Aufgegeben',
    giveUp: 'Aufgeben', giveUpHint: 'Die Runde endet, der Turm wird so gewertet, wie er steht.',
    keys: [['Leertaste', 'Burgteil fallen lassen'], ['Esc P', 'Pause'], ['M', 'Ton'], ['N', 'Musik']], touch: [['Tippen', 'Burgteil fallen lassen'], ['☰', 'Menü']],
    perfectShort: 'Perfekt', points: 'Punkte', comboShort: 'Beste Serie',
    peakShort: 'Höchste Höhe', peakSub: n => `Eingestürzt bei ${n} Stockwerken`, lean: 'Schieflage!',
  },
  en: {
    title: 'Tower Stacker', play: 'Let’s go', again: 'Again', menu: 'Menu', best: 'High scores',
    howto: 'Tap at the right moment so the castle part lands right on the tower. The higher it gets, the more it wobbles. If the tower leans too far to one side it collapses, even with hearts left: balance the lean with the next part.',
    enterName: 'New entry! Your name:', empty: 'No towers yet.', floors: 'floor', floorsShort: 'floors',
    perfect: 'Perfect!', combo: 'Streak', miss: 'Missed!', collapse: 'Collapsed!', outOfParts: 'Out of parts!',
    tapToDrop: 'Tap!', detail: (f, p) => `${f} floors · ${p} perfect`, sound: on => on ? 'Sound on' : 'Sound off',
    lang: 'Deutsch', anon: 'Nameless', paused: 'Paused', gaveUp: 'Given up',
    giveUp: 'Give up', giveUpHint: 'The round ends and the tower counts as it stands.',
    keys: [['Space', 'Drop the castle part'], ['Esc P', 'Pause'], ['M', 'Sound'], ['N', 'Music']], touch: [['Tap', 'Drop the castle part'], ['☰', 'Menu']],
    perfectShort: 'Perfect', points: 'points', comboShort: 'Best streak',
    peakShort: 'Peak height', peakSub: n => `Collapsed at ${n} floors`, lean: 'Leaning!',
  },
};
const store = {
  get(k, d) { try { const v = localStorage.getItem('ph-stack-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ph-stack-' + k, JSON.stringify(v)); } catch {} },
};
// Language and sound are shared by every Puddlehold game (HerpDerp v6: ph.lang, ph.audio)
const shared = {
  lang() { try { const l = localStorage.getItem('ph.lang'); if (l === 'de' || l === 'en') return l; } catch {} return (navigator.language || 'de').startsWith('de') ? 'de' : 'en'; },
  setLang(l) { try { localStorage.setItem('ph.lang', l); } catch {} },
  audio() { try { const a = JSON.parse(localStorage.getItem('ph.audio') || '{}'); return a && typeof a === 'object' ? a : {}; } catch { return {}; } },
  setAudio(patch) { try { localStorage.setItem('ph.audio', JSON.stringify({ ...shared.audio(), ...patch })); } catch {} },
};
let lang = shared.lang();
const t = k => TEXT[lang][k];
// Every open window is refilled when the language changes (X-13)
function applyText() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${t('title')}`;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll('[data-dev]').forEach(el => { el.textContent = DEVICE_ONLY[lang]; });
  renderBoards();
  if (!$('over').classList.contains('hidden')) fillOver();
}
const $ = id => document.getElementById(id);

// ---------- images ----------
const IMG = {};
const loadAll = Promise.all(Object.entries(IMG_SRC).map(([k, src]) => new Promise(res => {
  const im = new Image(); im.onload = () => { IMG[k] = im; res(); }; im.onerror = res; im.src = src;
})));

// ---------- audio ----------
// Effects default to 80 like every Puddlehold game; LOUD lifts the level by +5 dB to the common
// loudness, measured against Siege, Schlammschlacht and Lords. It applies to both buses.
const AP = shared.audio();
const lvl01 = (v, d) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
const snd = { muted: !!AP.muted, musicOn: AP.musicOn !== false, master: lvl01(AP.master, 0.8), music: lvl01(AP.music, 0.5), sfx: lvl01(AP.sfx, 0.8) };
const LOUD = 2.22;
let actx = null, sfxBus = null, musicBus = null, lounge = null;
function applyAudio() {
  if (!actx) return;
  const on = snd.muted ? 0 : snd.master;
  sfxBus.gain.value = on * snd.sfx * LOUD;
  // Survivor's lounge tune at the level of the other phone games (sort, kegeln, heu)
  musicBus.gain.value = on * snd.music * 0.5 * 3.5;
  if (snd.musicOn && !snd.muted && !document.hidden) lounge.start(); else lounge.stop();
}
// Created at the first tap or key (the start button counts), so the first round is not mute on iOS
function audio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      sfxBus = actx.createGain(); sfxBus.connect(actx.destination);
      musicBus = actx.createGain(); musicBus.connect(actx.destination);
      lounge = new Lounge(actx, musicBus, 'calm');
    } catch { actx = null; return; }
  }
  if (actx.state === 'suspended' || actx.state === 'interrupted') actx.resume(); // iOS: 'interrupted' after a call or Siri
  applyAudio();
}
function setSnd(patch) { Object.assign(snd, patch); shared.setAudio(patch); applyAudio(); }
function beep(freq, dur, type = 'square', vol = 0.12, slide = 0) {
  if (!actx || snd.muted) return;
  try {
    const o = actx.createOscillator(), g = actx.createGain(), now = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, now);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), now + dur);
    g.gain.setValueAtTime(Math.max(0.0002, vol), now); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(sfxBus); o.start(now); o.stop(now + dur);
  } catch {}
}
const sfx = {
  drop: () => beep(520, 0.08, 'triangle', 0.08, -200),
  land: () => { beep(110, 0.14, 'square', 0.14, -60); beep(70, 0.2, 'sine', 0.2, -30); },
  perfect: n => { const b = 660 * Math.pow(1.06, Math.min(n, 12)); beep(b, 0.09, 'square', 0.08); setTimeout(() => beep(b * 1.5, 0.14, 'square', 0.08), 70); },
  miss: () => beep(300, 0.5, 'sawtooth', 0.1, -240),
  crash: () => { for (let i = 0; i < 5; i++) setTimeout(() => beep(90 + Math.random() * 80, 0.25, 'sawtooth', 0.12, -50), i * 70); },
};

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
      const s = document.createElement('span'); s.textContent = `${e.s} · ${e.f} ${t('floorsShort')}`;
      li.append(n, nm, s); ol.appendChild(li);
    });
  }
}

// ---------- canvas ----------
const cv = $('c'), ctx = cv.getContext('2d');
// The logical size is at least 340 x 480: the camera keeps the tower top 286 px below the screen top,
// so a scale from the width alone hid the tower in landscape and in wide PC windows. snapZoom gives
// whole steps from 2 up and 1.5 below (X-10), the backing store stays inside the pixel budget (X-11).
let VW = 360, VH = 640, scale = 1;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), w, h);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  scale = snapZoom(Math.min(cv.width / 340, cv.height / 480));
  VW = cv.width / scale; VH = cv.height / scale;
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener('resize', () => { resize(); hudKey = ''; }); resize();
// Visible area (on-screen keyboard): the windows follow it, so their buttons stay reachable (TS-08)
function fitWindows() {
  const vv = window.visualViewport, root = document.documentElement.style;
  if (!vv) return;
  root.setProperty('--vvh', `${Math.round(vv.height)}px`);
  root.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
}
window.visualViewport?.addEventListener('resize', fitWindows);
window.visualViewport?.addEventListener('scroll', fitWindows);
fitWindows();

// ---------- game state ----------
const GROUND = 86;            // ground band height
const TOP_PIVOT = 78;         // crane pivot, below the status bar
const ROPE = 112;
let state = 'menu';
let G;
function newGame() {
  G = {
    blocks: [{ x: 0, kind: 'gate', tint: 0 }],  // x = offset of the block centre from the tower axis
    lives: 3, score: 0, perfects: 0, combo: 0, bestCombo: 0,
    peak: 0,              // most floors the tower stood at any time (a collapse removes them)
    calm: 1,              // wobble multiplier: misaligned drops raise it, perfect drops lower it
    t: 0, swingT: 0, sway: newSway(),
    hanging: makePart(1), falling: null, debris: [], parts: [], puffs: [], texts: [],
    cam: 0, camTarget: 0, shake: 0, collapse: null, overT: 0, entry: 0,
  };
}
const floors = () => G.blocks.length - 1;
const blockShift = i => shiftOf(G.sway, i);

// world: x from tower axis (screen centre), y up from ground surface
function groundScreenY() { return VH - GROUND; }
function toScreenY(wy) { return groundScreenY() - wy + G.cam; }
function hookPos() {
  const a = swingAmp(floors()) * Math.sin(G.swingT);
  return { x: Math.sin(a) * ROPE, sy: TOP_PIVOT + Math.cos(a) * ROPE, a };
}

function drop() {
  if (state !== 'play' || G.falling || !G.hanging || G.collapse) return;
  const h = hookPos();
  const wy = groundScreenY() + G.cam - (h.sy + BH / 2);  // centre of the part in world y
  G.falling = { ...G.hanging, x: h.x, y: wy, vy: 0, rot: 0 };
  G.hanging = null;
  sfx.drop();
}

function land(f) {
  const n = floors();
  const topY = (n + 1) * BH;                 // world y of the tower's top surface
  const topX = G.blocks[n].x + blockShift(n);
  const d = f.x - topX;
  const how = judgeDrop(d);
  G.calm = calmAfter(G.calm, how, d);
  if (how === 'miss') {
    G.debris.push({ ...f, vx: Math.sign(d || 1) * 60, vy: 40, vr: Math.sign(d || 1) * 3, y: topY + BH / 2 });
    G.lives--; G.combo = 0;
    say(t('miss'), f.x, topY + BH, '#ff6b5a');
    sfx.miss(); buzz([40, 40, 40]); G.shake = 6; hurt();
    if (G.lives <= 0) endGame('outOfParts');
    else G.hanging = makePart(n + 1);
    return;
  }
  let x = G.blocks[n].x + d;
  const perfect = how === 'perfect';
  if (perfect) {
    x = G.blocks[n].x;
    G.combo++; G.perfects++; G.bestCombo = Math.max(G.bestCombo, G.combo);
    G.score += dropScore('perfect', G.combo);
    say(G.combo > 1 ? `${t('perfect')} x${G.combo}` : t('perfect'), x, topY + BH, '#ffd43a');
    sfx.perfect(G.combo);
    if (G.combo % 5 === 0) buzz(25);          // only streak milestones, not every drop
    sparkle(x, topY);
  } else {
    G.combo = 0;
    G.score += dropScore('ok', 0);
    sfx.land();
  }
  G.blocks.push({ x, kind: f.kind, tint: f.tint });
  G.peak = Math.max(G.peak, floors());
  dust(x + blockShift(n), topY, perfect);
  G.shake = perfect ? 3 : 4;
  // stability: the mass above each block must rest on it
  const k = unstableAt(G.blocks);
  if (k >= 0) { startCollapse(k); return; }
  G.camTarget = Math.max(0, (floors() + 1) * BH - (groundScreenY() - (TOP_PIVOT + ROPE + BH * 2.4)));
  G.hanging = makePart(floors() + 1);
}
function startCollapse(k) {
  const dir = Math.sign(G.blocks[G.blocks.length - 1].x - G.blocks[k - 1].x) || 1;
  const fallen = G.blocks.splice(k);
  fallen.forEach((b, i) => G.debris.push({
    ...b, x: b.x, y: (k + i) * BH + BH / 2, vx: dir * (30 + i * 18 + Math.random() * 20),
    vy: 30 + Math.random() * 40, vr: dir * (1.2 + Math.random() * 2),
  }));
  sfx.crash(); buzz([80, 40, 120]); G.shake = 14; hurt();
  say(t('collapse'), 0, k * BH + BH * 2, '#ff6b5a');
  endGame('collapse');
}
function endGame(reason) {
  if (state !== 'play') return;
  state = 'over'; G.reason = reason; G.overT = 0;
  G.hanging = null;
  // The entry is made now, with the last name used, so closing the tab afterwards loses nothing (TS-07)
  const nm = cleanName(store.get('name', '')) || t('anon');
  const res = addEntry(getBoard(), nm, G.score, G.peak);
  if (res.entry) { store.set('board', res.board); G.entry = res.entry.d; lastEntry = G.entry; }
}
// Window text that depends on the round; also called on a language change while it is open
function fillOver() {
  $('over-title').textContent = t(G.reason);
  $('over-score').textContent = G.score;
  $('over-floors').textContent = G.peak;
  $('over-perfect').textContent = G.perfects;
  $('over-sub').textContent = G.peak > floors() ? t('peakSub')(G.peak) : '';
  $('over-sub').hidden = !$('over-sub').textContent;
  renderBoards();
}
let overShownAt = 0;
function showOver() {
  fillOver();
  const mine = !!G.entry;
  $('name-row').classList.toggle('hidden', !mine);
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

// HerpDerp v6 hit edge: red flash on a lost part, steady glow on the last one
function hurt() {
  const el = $('hurt-edge');
  el.style.transition = 'none'; el.style.opacity = '0.9';
  requestAnimationFrame(() => { el.style.transition = 'opacity .6s'; el.style.opacity = G.lives === 1 && state === 'play' ? '0.35' : '0'; });
}

// ---------- particles / texts ----------
function say(text, x, y, color) { G.texts.push({ text, x, y, color, life: 1.2 }); }
function dust(x, y, big) { G.puffs.push({ x, y, t: 0, s: big ? 0.9 : 0.7 }); }
function sparkle(x, y) {
  for (let i = 0; i < 12; i++) G.parts.push({
    x: x + (Math.random() - 0.5) * BW, y: y + Math.random() * 10, vx: (Math.random() - 0.5) * 120, vy: 60 + Math.random() * 120,
    life: 0.6 + Math.random() * 0.5, g: -200,
  });
}

// ---------- update ----------
function update(dt) {
  if (!G) return;
  G.t += dt;
  {
    G.swingT += dt * swingSpeed(floors());
    stepSway(G.sway, dt, floors(), G.calm);
    G.calm += (1 - G.calm) * Math.min(dt * 0.05, 1) * (G.calm > 1 ? 0.6 : 0); // slow settle toward normal
  }
  if (G.falling) {
    const f = G.falling;
    f.vy -= 1500 * dt; f.y += f.vy * dt;
    const topY = (floors() + 1) * BH;
    if (f.y - BH / 2 <= topY) { G.falling = null; land(f); }
  }
  for (const d of G.debris) {
    d.vy -= 900 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.rot = (d.rot || 0) + d.vr * dt;
    if (d.y < -BH * 2 && !d.thud) { d.thud = true; }
  }
  G.debris = G.debris.filter(d => d.y > -G.cam - VH);
  for (const p of G.parts) { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const pf of G.puffs) pf.t += dt;
  G.puffs = G.puffs.filter(pf => pf.t < 0.42);
  for (const tx of G.texts) { tx.y += 30 * dt; tx.life -= dt; }
  G.texts = G.texts.filter(tx => tx.life > 0);
  G.cam += (G.camTarget - G.cam) * Math.min(dt * 4, 1);
  G.shake = Math.max(0, G.shake - dt * 30);
  if (state === 'over') { G.overT += dt; if (G.overT > 1.1 && $('over').classList.contains('hidden')) showOver(); }
}

// ---------- drawing (every visible object is a HerpDerp sprite) ----------
// The sky strips carry a dithered gradient: tile them across at their own pixel size and stretch
// only down the screen, so the dither does not smear into wide blocks.
function sky(name) { const im = IMG[name]; if (im) for (let x = 0; x < VW; x += im.width) ctx.drawImage(im, x, 0, im.width, VH); }
function spr(name, x, y, w, h) { const im = IMG[name]; if (im) ctx.drawImage(im, Math.round(x), Math.round(y), w || im.width, h || im.height); return im; }
function drawPart(b, cx, cy, rot = 0) {
  const im = IMG[`${b.kind}_${STONE[b.tint || 0]}`];
  if (!im) return;
  ctx.save(); ctx.translate(Math.round(cx), Math.round(cy)); if (rot) ctx.rotate(rot);
  const extra = im.height - BH;              // merlons stick out above the body
  ctx.drawImage(im, -BW / 2, -BH / 2 - extra);
  if (b.kind === 'tower') {
    const f = IMG['flag' + (1 + (Math.floor((G ? G.t : 0) * 5) % 2))];
    if (f) ctx.drawImage(f, -2, -BH / 2 - extra - f.height + 6);
  }
  ctx.restore();
}

const CLOUDS = Array.from({ length: 14 }, (_, i) => ({ x: (i * 137) % 420 - 30, y: 120 + i * 170 + (i * 53) % 90, k: 1 + (i % 3), v: 4 + (i % 4) * 3 }));
const STARS = Array.from({ length: 60 }, (_, i) => ({ x: (i * 97) % 420, y: (i * 211) % 900, big: i % 5 === 0 }));

function drawBackground() {
  const h = G ? G.cam / BH : 0;
  const night = Math.min(Math.max((h - 15) / 30, 0), 1);   // daylight up to ~15 floors, then dusk
  sky('sky_day');
  if (night > 0) { ctx.globalAlpha = night; sky('sky_dusk'); ctx.globalAlpha = 1; }
  const cam = G ? G.cam : 0, time = G ? G.t : performance.now() / 1000;
  if (night > 0.3) {
    ctx.globalAlpha = Math.min(1, (night - 0.3) * 1.6);
    for (const s of STARS) {
      if (s.big && Math.sin(time * 2 + s.x) < -0.6) continue;  // twinkle
      spr(s.big ? 'star' : 'star_small', s.x * Math.max(1, VW / 420), (s.y + cam * 0.1) % VH);
    }
    ctx.globalAlpha = 1;
  }
  // clouds drift and scroll slower than the tower (parallax); spread over wide screens too
  const span = Math.max(480, VW + 160);
  for (const c of CLOUDS) {
    const im = IMG['cloud' + c.k]; if (!im) continue;
    const cx = ((c.x * span / 480 + time * c.v) % span) - 80, cy = groundScreenY() - c.y + cam * 0.55;
    if (cy < -60 || cy > VH + 40) continue;
    ctx.globalAlpha = night > 0.5 ? 0.55 : 0.95;
    spr('cloud' + c.k, cx, cy);
    ctx.globalAlpha = 1;
  }
  const gy = toScreenYSafe(0);
  if (gy < VH + 200) {
    for (const [name, par, lift] of [['hills_far', 0.2, 58], ['hills_near', 0.35, 66]]) {
      const im = IMG[name]; if (!im) continue;
      const ox = -((time * 0) % im.width);
      for (let x = ox; x < VW; x += im.width) spr(name, x, gy - lift + (G ? 0 : 0));
    }
  }
}
const toScreenYSafe = wy => G ? toScreenY(wy) : groundScreenY() - wy;

// Patterns are made once per image, not every frame (TS-09)
const PAT = {};
const pattern = name => (PAT[name] = PAT[name] || (IMG[name] ? ctx.createPattern(IMG[name], 'repeat') : null));
function drawGround() {
  const gy = Math.round(toScreenYSafe(0));
  if (gy > VH + 10) return;
  spr('oak', -76, gy - 212 + 14);
  spr('pine', Math.round(VW) - 96, gy - 246 + 10);
  if (IMG.grass) {
    const pat = pattern('grass');
    ctx.save(); ctx.translate(0, gy); ctx.fillStyle = pat; ctx.fillRect(0, 0, VW, VH - gy + 4); ctx.restore();
  }
}
// HerpDerp figures at their own size, anchored at the feet (manifest ax/ay), each with a shadow
function figure(name, footX, footY, flip, shadow) {
  const im = IMG[name]; if (!im) return;
  const a = ANCHOR[name.replace(/\d+$/, '')] || [im.width / 2, im.height - 4];
  footX = Math.round(footX); footY = Math.round(footY);
  if (shadow) { const sh = IMG[shadow]; if (sh) ctx.drawImage(sh, footX - sh.width / 2, footY - sh.height / 2); }
  if (flip) { ctx.save(); ctx.translate(footX, 0); ctx.scale(-1, 1); ctx.drawImage(im, -a[0], footY - a[1]); ctx.restore(); }
  else ctx.drawImage(im, footX - a[0], footY - a[1]);
}
const ANCHOR = { peasant: [53, 113], pig: [57, 85], hay: [45, 78] };
function drawFolk() {
  const gy = Math.round(toScreenYSafe(0));
  if (gy > VH + 10 || !G) return;
  const fr = 1 + (Math.floor(G.t * 4) % 4);
  const nerv = G.calm > 1.4 ? Math.round(Math.sin(G.t * 30)) : 0;   // spectators fret when it wobbles
  const L = VW / 2 - BW / 2, Rr = VW / 2 + BW / 2;                    // tower base edges
  figure('hay', L * 0.3, gy + 10, false, 'shadow_wide');
  figure('peasant' + fr, L * 0.66 + nerv, gy + 30, false, 'shadow');
  figure('pig' + fr, Rr + (VW - Rr) * 0.5, gy + 28, true, 'shadow_wide');
}

function drawTower() {
  const cx = VW / 2, n = Math.max(floors(), 1);
  for (let i = 0; i < G.blocks.length; i++) {
    const b = G.blocks[i], sy = toScreenY(i * BH + BH / 2);
    if (sy < -BH * 2 || sy > VH + BH) continue;
    drawPart(b, cx + b.x + blockShift(i), sy);
  }
}
function ropeLine(x0, y0, x1, y1) {
  const im = IMG.rope; if (!im) return;
  const len = Math.hypot(x1 - x0, y1 - y0);
  ctx.save(); ctx.translate(x0, y0); ctx.rotate(Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2);
  ctx.fillStyle = pattern('rope'); ctx.fillRect(-3, 0, 6, len);
  ctx.restore();
}
function drawCrane() {
  const h = hookPos(), px = VW / 2;
  const beam = IMG.beam;
  if (beam) for (let x = -6; x < VW; x += beam.width) spr('beam', x, TOP_PIVOT - 14);
  const hx = px + h.x, hy = h.sy;
  ropeLine(px, TOP_PIVOT, hx, hy - 10);
  if (G.hanging) {
    ropeLine(hx, hy - 2, hx - BW / 2 + 12, hy + 4);
    ropeLine(hx, hy - 2, hx + BW / 2 - 12, hy + 4);
    drawPart(G.hanging, hx, hy + BH / 2 + 2);
  }
  spr('hook', hx - 9, hy - 14);
  spr('pulley', px - 13, TOP_PIVOT - 13);
}
function drawFalling() {
  if (G.falling) drawPart(G.falling, VW / 2 + G.falling.x, toScreenY(G.falling.y));
  for (const d of G.debris) drawPart(d, VW / 2 + d.x, toScreenY(d.y), d.rot);
}
function drawFx() {
  for (const pf of G.puffs) {   // landing dust: the HerpDerp dust puff frames
    const im = IMG['dust' + Math.min(4, Math.floor(pf.t * 12))]; if (!im) continue;
    // whole device pixels per dust pixel, and the corner on the device grid
    const sz = Math.max(1, Math.round(scale * pf.s)) / scale;
    const w = im.width * sz, hh = im.height * sz;
    const sx = Math.round((VW / 2 + pf.x - w / 2) * scale) / scale, sy = Math.round((toScreenY(pf.y) - hh * 0.6) * scale) / scale;
    ctx.drawImage(im, sx, sy, w, hh);
  }
  for (const p of G.parts) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    spr('sparkle', VW / 2 + p.x - 7, toScreenY(p.y) - 7);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const tx of G.texts) {
    ctx.globalAlpha = Math.min(1, tx.life * 2);
    outlined(tx.text, VW / 2 + tx.x, toScreenY(tx.y), 112 / 3, tx.color);
    ctx.globalAlpha = 1;
  }
}
const INK = '#2b1a0e';
function outlined(text, x, y, size, color) {
  ctx.font = `700 ${Math.round((size) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.fillStyle = INK;
  for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2], [0, 3]]) ctx.fillText(text, x + ox, y + oy);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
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
  if (state !== 'menu' && floors() === 0 && !G.falling && state === 'play') {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(G.t * 5);
    outlined(t('tapToDrop'), VW / 2, VH * 0.6, 112 / 3, '#fff6dc');
    ctx.globalAlpha = 1;
  }
  // TS-02: the tower caves in when it leans too far, whatever the hearts say: warn before that
  const lean = state === 'play' && !G.collapse ? leanRatio(G.blocks) : 0;
  if (lean >= LEAN_WARN && lean <= 1) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(G.t * (lean > 0.85 ? 14 : 7));
    outlined(t('lean'), VW / 2, Math.max(112, toScreenY((floors() + 1) * BH) + BH * 1.6), 112 / 3, lean > 0.85 ? '#ff6b5a' : '#ffd43a');
    ctx.globalAlpha = 1;
  }
  const key = `${state}|${G.lives}|${floors()}|${G.score}`;
  if (key === hudKey) return;
  hudKey = key;
  $('topbar').classList.toggle('hidden', state === 'menu');
  $('hud-floors').textContent = floors();
  $('hud-floors').title = t('floorsShort'); $('hud-score').title = t('points');
  $('hud-score').textContent = G.score;
  $('hearts').innerHTML = [0, 1, 2].map(i => `<img alt="" src="${IMG_SRC[i < G.lives ? 'heart' : 'heart_empty']}">`).join('');
  fitTopbar();
}

function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1d2a12'; ctx.fillRect(0, 0, cv.width, cv.height);
  const sh = G ? G.shake : 0;
  ctx.setTransform(scale, 0, 0, scale, (Math.random() - 0.5) * sh * scale, (Math.random() - 0.5) * sh * scale);
  ctx.imageSmoothingEnabled = false;
  drawBackground();
  drawGround();
  if (G) { drawTower(); drawFolk(); drawFalling(); drawCrane(); drawFx(); drawHud(); }
}

// ---------- loop ----------
let last = performance.now(), paused = false;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 20); last = now;
  if (!paused) update(dt);
  render();
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') menu.open(); last = performance.now(); applyAudio(); });

// ---------- input ----------
// Only the first finger counts: a second finger on the screen must not drop a second part
let tapId = null;
cv.addEventListener('pointerdown', e => {
  audio();
  if (tapId !== null || state !== 'play' || menu.isOpen()) return;
  e.preventDefault();
  tapId = e.pointerId;
  drop();
});
const tapEnd = e => { if (e.pointerId === tapId) tapId = null; };
window.addEventListener('pointerup', tapEnd);
window.addEventListener('pointercancel', tapEnd);
window.addEventListener('blur', () => { tapId = null; });
const windowOpen = id => !$(id).classList.contains('hidden');
window.addEventListener('keydown', e => {
  // Esc while the menu is open is handled by the menu itself; typing in the name field is left alone
  if (e.target === $('name')) { if (e.code === 'Escape') $('name').blur(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); menu.toggle(); return; }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (e.repeat || menu.isOpen()) return;
  if (state === 'play') { e.preventDefault(); audio(); drop(); return; }
  if (e.target && e.target.tagName === 'BUTTON') return;     // a focused button reacts by itself
  // main button of the open window; a key just used to drop parts must not click through the result
  if (windowOpen('menu')) { e.preventDefault(); $('play').click(); }
  else if (windowOpen('over') && performance.now() - overShownAt > 500) { e.preventDefault(); $('again').click(); }
});

function start() {
  audio();
  $('menu').classList.add('hidden'); $('over').classList.add('hidden');
  newGame(); state = 'play'; tapId = null; $('hurt-edge').style.opacity = '0';
}
$('play').onclick = start;
$('again').onclick = start;
$('tomenu').onclick = () => { $('over').classList.add('hidden'); $('menu').classList.remove('hidden'); state = 'menu'; newGame(); G.hanging = makePart(1); renderBoards(); };
$('name').addEventListener('input', renameLast);
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') { renameLast(); $('name').blur(); } });

// Shared Puddlehold game menu and system buttons (vendor/puddlehold-hud, draft B)
const vol = k => ({ get: () => snd[k], set: v => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang,
  setLang: l => { lang = l; shared.setLang(lang); applyText(); sys.refresh(); hudKey = ''; },
  group: () => false,
  title: () => t('title'),
  subtitle: () => state === 'play' ? `${floors()} ${t('floorsShort')}` : '',
  stats: () => G && state === 'play' ? [[t('floorsShort'), floors()], [t('perfectShort'), G.perfects], [t('comboShort'), G.bestCombo]] : [],
  audio: {
    master: vol('master'), music: vol('music'), sfx: vol('sfx'),
    muted: () => snd.muted, toggleMute: () => { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); },
    vibrate: vibration,
  },
  keys: () => t('keys'),
  touch: () => t('touch'),
  allGames: true,
  scores: false,        // the lists of the phone games stay on the device
  leave: () => state === 'play' ? { label: t('giveUp'), hint: t('giveUpHint') } : {},
  onLeave: () => { if (state === 'play') endGame('gaveUp'); },
  onOpen: () => { paused = true; tapId = null; },
  onClose: () => { paused = false; last = performance.now(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.open(); } },
  touchMusic: true,
});

document.querySelectorAll('[data-ico]').forEach(im => { im.src = IMG_SRC[im.dataset.ico]; });
applyText();
newGame();
loadAll.then(() => requestAnimationFrame(frame));
// Test hooks (Playwright smoke test and balancing bot), only on a local copy (X-20)
if (testHooks()) {
  window.__stack = {
    get G() { return G; }, get state() { return state; }, get scale() { return scale; }, get cw() { return cv.width; }, get ch() { return cv.height; },
    drop, start, step: dt => update(dt),
    hookX: () => hookPos().x, topX: () => G.blocks[floors()].x + blockShift(floors()),
  };
}
