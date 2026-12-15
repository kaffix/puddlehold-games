// Bauernhaufen: steer a peasant mob up the road, pick the better gate (+, ×, −, ÷), fight
// mercenary squads, gather stragglers, dodge hay bales, mud holes, wolves and roadside archers,
// gamble on chests and storm the castle at the end. Four landscapes take turns.
// Prototype, solo, progress in localStorage. Art is HerpDerp plus own pixel sprites
// (scripts/make-haufen.py); only text and bars are drawn in code.
import { mountMenu, mountSysButtons, readSeconds } from '../vendor/puddlehold-hud/menu.js';
import { Music } from '../js/music.js';
import { SPR } from './sprites.js';
import { ROAD, SPEED, SP, ESP, CAP, MAX_LEVEL, applyOp, makeLevel, easeFor, cleanProg, levelPage } from './levels.js';
import { halveSteps, drain } from './lod.js';
import { DEVICE_ONLY, phoneDpr, testHooks } from '../js/phone.js';

const TEXT = {
  de: {
    title: 'Bauernhaufen', level: 'Stufe', go: 'Los geht’s', next: 'Weiter', again: 'Nochmal', retry: 'Nochmal versuchen',
    how: '← → Ziehen: Haufen lenken\nBlaue Tore helfen, rote schaden.\nAn der Burg: schnell tippen zum Anfeuern!',
    won: 'Burg erobert!', lost: 'Haufen zerstreut', survivors: '{n} Bauern stehen noch.', lostBody: 'Kein Bauer mehr übrig.',
    boss: 'Der Schwarze Ritter bewacht das Tor!', storm: 'Sturm! Tippen zum Anfeuern!', steer: 'Ziehen zum Lenken',
    gateName: 'Burgtor', bossName: 'Der Schwarze Ritter', menuSub: 'Stufe {l} · {s} Sterne', leave: 'Aufgeben', leaveHint: 'Die Stufe endet ohne Niederlage. Fortschritt und Sterne bleiben.',
    loading: 'Lädt …', levels: 'Stufen', older: 'Ältere Stufen', levelsBtn: 'Stufen',
    stats: ['Stufe', 'Bauern', 'Sterne'],
    keys: [['← → A D', 'Haufen lenken'], ['Leertaste', 'Anfeuern (an der Burg)'], ['Esc P', 'Pause'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Ziehen', 'Haufen lenken'], ['Tippen', 'Anfeuern (an der Burg)'], ['☰', 'Menü']],
    bossLvl: 'Bossstufe', start: 'Stufe {l}',
    biomes: ['Wiese', 'Erntefeld', 'Wald', 'Dorf'],
    intro: { mud: 'Schlammloch: bremst und verschluckt Bauern!', wolves: 'Wolfsrudel! Jeder Wolf reißt einen Bauern.', archers: 'Wegelagerer mit Bögen: ausweichen oder überrennen!', chest: 'Eine Truhe: Glück oder Falle?', bale: 'Rollende Heuballen!' },
    chestGood: 'Gold! Bauern laufen herbei.', chestBad: 'Falle! Landsknechte!',
    easier: 'Leichter: weniger Gegner', easierNext: 'Beim nächsten Versuch kommen weniger Gegner.', skip: 'Überspringen',
  },
  en: {
    title: 'Peasant Mob', level: 'Level', go: 'Let’s go', next: 'Next', again: 'Again', retry: 'Try again',
    how: '← → Drag: steer the mob\nBlue gates help, red ones hurt.\nAt the castle: tap fast to cheer!',
    won: 'Castle taken!', lost: 'Mob scattered', survivors: '{n} peasants still standing.', lostBody: 'No peasant left.',
    boss: 'The Black Knight guards the gate!', storm: 'Charge! Tap to cheer!', steer: 'Drag to steer',
    gateName: 'Castle gate', bossName: 'The Black Knight', menuSub: 'Level {l} · {s} stars', leave: 'Give up', leaveHint: 'The level ends without a defeat. Progress and stars stay.',
    loading: 'Loading …', levels: 'Levels', older: 'Older levels', levelsBtn: 'Levels',
    stats: ['Level', 'Peasants', 'Stars'],
    keys: [['← → A D', 'Steer the mob'], ['Space', 'Cheer (at the castle)'], ['Esc P', 'Pause'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag', 'Steer the mob'], ['Tap', 'Cheer (at the castle)'], ['☰', 'Menu']],
    bossLvl: 'Boss level', start: 'Level {l}',
    biomes: ['Meadow', 'Harvest field', 'Forest', 'Village'],
    intro: { mud: 'Mud hole: slows you and swallows peasants!', wolves: 'Wolf pack! Each wolf takes a peasant.', archers: 'Bandit archers: dodge or run them down!', chest: 'A chest: luck or trap?', bale: 'Rolling hay bales!' },
    chestGood: 'Gold! Peasants come running.', chestBad: 'A trap! Mercenaries!',
    easier: 'Easier: fewer foes', easierNext: 'Next try brings fewer foes.', skip: 'Skip',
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
  hud(true); sys?.refresh(); fillScreens();
}
document.documentElement.lang = lang;
document.title = `Puddlehold: ${T.title}`;

// --- sprites: loaded when a level needs them, 1x images built in the browser (lod.js) ---
const img = {};
const srcOf = (k) => (window.HAUFEN_IMG && window.HAUFEN_IMG[k]) || SPR[k][0];
const saveData = !!navigator.connection?.saveData; // no background loading on a metered connection
const settled = new Map(); // key -> promise, settled when the picture is in or has failed
const failed = new Set();
const jobs = [];           // waiting for a free connection, urgent ones first
const LANES = 6;
let lanes = 0;

function pump() {
  while (lanes < LANES && jobs.length) {
    const job = jobs.shift();
    lanes++;
    const im = new Image();
    const free = () => { lanes--; pump(); };
    im.onload = () => { free(); finish(job.key, im).then(job.res, job.res); };
    im.onerror = () => { failed.add(job.key); free(); job.res(); };
    im.src = srcOf(job.key);
  }
}
// The 2x picture plus its 1x variant (when the sprite has one) appear together.
async function finish(key, src) {
  const lod = SPR[key][4]?.lod;
  let one = null;
  if (lod) {
    try { one = await lodCanvas(src); } catch { /* the 2x picture alone still draws */ }
  }
  img[key] = src;
  if (one) img[`${key}@1`] = one;
}
const pixels = (src, clear) => {
  const c = document.createElement('canvas');
  c.width = src.naturalWidth || src.width; c.height = src.naturalHeight || src.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0);
  for (const [x0, y0, x1, y1] of clear || []) g.clearRect(x0, y0, x1 - x0, y1 - y0);
  return { c, d: g.getImageData(0, 0, c.width, c.height) };
};
async function lodCanvas(src) {
  const { d } = pixels(src);
  const gen = halveSteps(d);
  let r;
  if (d.width * d.height < 150000) r = drain(gen);
  else { // the castle: in slices between frames, no hitch while the mob walks
    let t = performance.now();
    for (;;) {
      const n = gen.next();
      if (n.done) { r = n.value; break; }
      if (performance.now() - t > 5) { await new Promise((res) => setTimeout(res, 0)); t = performance.now(); }
    }
  }
  const c = document.createElement('canvas');
  c.width = r.width; c.height = r.height;
  c.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
  return c;
}
// Resolves when the picture is in or failed; a missing picture is never an error.
function load(key, urgent = false) {
  if (!SPR[key]) return Promise.resolve();
  let p = settled.get(key);
  if (p) {
    if (urgent) { const i = jobs.findIndex((j) => j.key === key); if (i > 0) jobs.unshift(...jobs.splice(i, 1)); }
    return p;
  }
  const of = SPR[key][4]?.of;
  if (of) { // the taken castle: the castle image without its banner
    p = load(of, urgent).then(async () => {
      if (!img[of]) { failed.add(key); return; }
      const { c } = pixels(img[of], SPR[key][4].clear);
      await finish(key, c);
    });
  } else {
    p = new Promise((res) => { const job = { key, res }; if (urgent) jobs.unshift(job); else jobs.push(job); });
    pump();
  }
  settled.set(key, p);
  return p;
}
// A picture that is drawn but not there yet is asked for, so nothing a level forgot to announce stays empty.
const request = (key) => { if (!settled.has(key)) load(key, true); };
// Key lists: a name is one sprite, `name*` is a numbered frame set (name1, name2, ...).
const pick = (names) => names.flatMap((n) => {
  if (!n.endsWith('*')) return SPR[n] ? [n] : [];
  const re = new RegExp(`^${n.slice(0, -1)}\\d+$`);
  return Object.keys(SPR).filter((k) => re.test(k));
});
// What a road needs before its first step, and what the castle needs by the end.
const BASE = ['font_cream', 'font_gold', 'font_red', 'font_green', 'shadow', 'peasant_n_walk*', 'peasant_s_idle*', 'peasant_dead*', 'peasant_attack*',
  'gate_good', 'gate_bad', 'fence', 'fx_levelup_*', 'drop_dust_*', 'fx_hit_*', 'edge_v', 'edge_h'];
const SQUAD = (kind) => [`${kind}_s_idle*`, `${kind}_attack*`, `${kind}_dead*`];
const ROW_KEYS = { wolves: ['wolf_walk*', 'wolf_dead*'], archers: ['robin_attack*', 'robin_dead*', 'proj_arrow_*'], chest: ['chest', 'proj_coin_*', ...SQUAD('landsknecht')], bale: ['bale_*'], mud: ['mud'] };
function roadKeys(L) {
  const b = BIOMES[L.biome], out = [...BASE, b.road, b.ground, ...b.decor.map((d) => d[0])];
  for (const r of L.rows) {
    out.push(...(ROW_KEYS[r.t] || []));
    if (r.t === 'squad') out.push(...SQUAD(r.kind));
  }
  return pick(out);
}
function castleKeys(L) {
  return pick(['keep', 'keep_bare', 'flag_*', 'fx_smash_*', 'proj_coin_*', 'pig_walk*', ...SQUAD('raubritter'), ...SQUAD('landsknecht'), ...(L.castle.boss ? SQUAD('blackKnight') : [])]);
}
// the rest of the game, quietly, when nothing urgent is left
function loadRest() {
  const all = new Set();
  for (let b = 0; b < BIOMES.length; b++) roadKeys({ biome: b, rows: [{ t: 'squad', kind: 'landsknecht' }, ...Object.keys(ROW_KEYS).map((t) => ({ t }))] }).forEach((k) => all.add(k));
  castleKeys({ castle: { boss: true } }).forEach((k) => all.add(k));
  for (const k of all) load(k);
}

// --- progress ---
const SAVE = 'ph.haufen.v1';
let prog = cleanProg(null);
try { prog = cleanProg(JSON.parse(localStorage.getItem(SAVE) || 'null')); } catch { /* fresh */ }
const saveProg = () => { try { localStorage.setItem(SAVE, JSON.stringify(prog)); } catch { /* blocked */ } };
const starTotal = () => Object.values(prog.stars).reduce((a, b) => a + b, 0);

// --- sound: shared ph.audio settings, Survivor's night music, small synth blips ---
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), ...p })); } catch { /* blocked */ } };
const P0 = prefs();
const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
let ac = null, sfxBus = null, musicBus = null, music = null;
// +11 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 3.5;
function applyAudio() {
  if (!ac) return;
  const on = snd.muted ? 0 : snd.master;
  sfxBus.gain.value = on * snd.sfx * LOUD;
  musicBus.gain.value = on * snd.music * 0.5 * LOUD;
  if (snd.musicOn && !snd.muted && !document.hidden) music.start(); else music.stop();
}
function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      sfxBus = ac.createGain(); sfxBus.connect(ac.destination);
      musicBus = ac.createGain(); musicBus.connect(ac.destination);
      music = new Music(ac, musicBus);
    } catch { ac = null; return; }
  }
  if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume(); // iOS: 'interrupted' after a call or Siri
  applyAudio();
}
function setSnd(patch) { Object.assign(snd, patch); savePrefs(patch); applyAudio(); }
let sfxBudget = 0;
function tone(f0, f1, dur, type = 'square', vol = 0.06, delay = 0) {
  if (!ac) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + dur);
}
const sfx = {
  good: () => [523, 659, 784].forEach((f, i) => tone(f, f * 1.02, 0.09, 'square', 0.05, i * 0.06)),
  bad: () => { tone(330, 160, 0.25, 'sawtooth', 0.06); tone(220, 110, 0.3, 'square', 0.04, 0.05); },
  hit: () => { if (sfxBudget > 0) return; sfxBudget = 0.07; tone(160 + Math.random() * 120, 70, 0.07, 'square', 0.04); },
  join: () => tone(880, 1320, 0.06, 'square', 0.04),
  arrow: () => tone(1800, 600, 0.08, 'triangle', 0.025),
  thump: () => { tone(110, 50, 0.18, 'sawtooth', 0.09); },
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, 0.14, 'square', 0.05, i * 0.11)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.2, 'triangle', 0.06, i * 0.16)),
  cheer: () => tone(600 + Math.random() * 300, 900, 0.05, 'square', 0.025),
};

// --- canvas and camera (world units: road is x -150..150, the mob walks towards negative y) ---
const cv = document.getElementById('game');
const cx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
let W = 0, H = 0, DPR = 1, S = 1, OX = 0, camTop = 0;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H); // HerpDerp v6 pixel budget
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  S = Math.min(W / 380, H / 620);
  OX = W / 2;
  patterns = {};
}
let patterns = {};
// Device pixels per art pixel on the ground (textures, fringes): a whole number, never below 1.
const artPx = () => Math.max(1, Math.round(S * DPR));
const pat = (k) => {
  if (!patterns[k] && img[k]) {
    patterns[k] = cx.createPattern(img[k], 'repeat');
    // drawn under scale(S): one texture pixel = artPx() device pixels, not S * DPR (3.08 on a Pixel)
    patterns[k].setTransform(new DOMMatrix().scale(artPx() / (S * DPR)));
  }
  return patterns[k];
};
const sx = (x) => OX + x * S, sy = (y) => (y - camTop) * S;

// HerpDerp v6 zoom steps: sprites with a 1x variant (key@1, built by lod.js) are blitted at a whole
// number of device pixels per art pixel, without smoothing, also when rotated (arrows). Tiny zooms
// fall back to the 2x image, shrunk by the browser.
function sprite(key, x, y, sc = 1, flip = false, alpha = 1, rot = 0) {
  const m = SPR[key];
  let im = img[`${key}@1`], k, pixel = false;
  const want = S * sc * DPR; // device pixels per 1x art pixel
  if (im && want >= 0.75) { k = Math.max(1, Math.round(want)) / DPR; pixel = true; }
  else { im = img[key]; if (!im) { request(key); return; } k = S * sc / m[3]; }
  const [ax, ay] = pixel ? m[4].lod : [m[1], m[2]];
  cx.save();
  cx.globalAlpha = alpha;
  cx.imageSmoothingEnabled = !pixel;
  cx.translate(Math.round(sx(x) * DPR) / DPR, Math.round(sy(y) * DPR) / DPR);
  if (rot) cx.rotate(rot);
  if (flip) cx.scale(-1, 1);
  cx.drawImage(im, -ax * k, -ay * k, im.width * k, im.height * k);
  cx.restore();
  return k * (pixel ? 1 : m[3]) / S; // the scale actually drawn (whole device pixels can differ from sc)
}
// Numbers are pixel-font sprites (font_*.png). Each art pixel lands on whole device pixels.
function num(str, x, y, color = 'gold', sc = 1, alpha = 1) {
  const key = `font_${color}`, im = img[key]; if (!im) return;
  const { order, cw, ch } = SPR[key][4];
  const px = Math.max(1, Math.round(S * sc * DPR)) / DPR; // screen size of one art pixel
  const k = px / 2, step = (cw - 4) * k;
  const w = step * (str.length - 1) + cw * k;
  let X = Math.round((sx(x) - w / 2) * DPR) / DPR;
  const Y = Math.round((sy(y) - ch * k / 2) * DPR) / DPR;
  cx.save();
  cx.globalAlpha = alpha;
  cx.imageSmoothingEnabled = false;
  for (const c of str) {
    const gi = order.indexOf(c);
    if (gi >= 0) cx.drawImage(im, gi * cw, 0, cw, ch, X, Y, cw * k, ch * k);
    X += step;
  }
  cx.restore();
}

// --- levels (levels.js): seeded roads, each checked with a trial run ---
const FIG = 0.5;

// landscapes in turn (07.11.2026: more variety): road texture and roadside decor
// [sprite, scale, extra distance from the road]
const BIOMES = [
  { road: 'tex_dirt', ground: 'tex_grass', skip: 0.25, decor: [['oak'], ['pine'], ['bush'], ['oak2'], ['bush2'], ['rock'], ['pine'], ['hay'], ['boulder']] },
  { road: 'tex_dirt', ground: 'tex_hay', skip: 0.2, decor: [['hay'], ['cart_hay', 0.8], ['sacks'], ['woodpile'], ['hay'], ['sheep_eat1', 0.5], ['sheep_idle1', 0.5], ['barrels'], ['bush']] },
  { road: 'tex_dirt', ground: 'tex_lush', skip: 0.12, decor: [['pine'], ['pine'], ['oak'], ['oak2'], ['boulder'], ['rock'], ['pine'], ['bush2'], ['camp_tent', 0.6, 30]] },
  { road: 'tex_cobble', ground: 'tex_grass', skip: 0.4, decor: [['house_a', 0.55, 40], ['house_b', 0.55, 40], ['house_c', 0.55, 40], ['well', 0.6], ['stall', 0.55, 30], ['hedge', 0.6], ['barrels'], ['oak']] },
];

// --- run state ---
let lvl = null, st = 'idle', paused = false;
let mob = null, members = [], corpses = [], fx = [], arrows = [], coins = [], squads = [], pigs = [];
// Keep drawn centred on the road; door and main spire in art px from the keep's anchor (keep.png / 2).
const KEEP_SC = 0.7, KEEP_Y = 8, DOOR_X = Math.round((386 - 522) / 2 * KEEP_SC), SPIRE = [(518 - 522) / 2, (71 - 656) / 2];
let fight = null, boost = 0, peak = 0, endT = 0, bossObj = null, doorHp = 0, flagUp = false, hintShown = false, time = 0;
const shake = { t: 0 };

function newSquad(row, kind, n, x, y) {
  const sq = { row, kind, n, x, y, mem: [], dead: false };
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, r = ESP * Math.sqrt(i);
    sq.mem.push({ ox: Math.cos(a) * r, oy: Math.sin(a) * r * 0.7, f: Math.random() * 4 });
  }
  return sq;
}
function startLevel(L, built = makeLevel(L, easeFor(prog.fails[L]))) {
  lvl = built;
  mob = { n: 3, x: 0, tx: 0, y: 0, speed: SPEED };
  members = []; corpses = []; fx = []; arrows = []; coins = []; pigs = [];
  fight = null; boost = 0; peak = 3; bossObj = null; flagUp = false; time = 0;
  squads = [];
  for (const r of lvl.rows) {
    r.done = false;
    if (r.t === 'squad') squads.push(r.sq = newSquad(r, r.kind, r.n, r.x, r.y));
    if (r.t === 'wolves') r.pack = Array.from({ length: r.n }, (_, k) => ({ k, alive: true }));
    if (r.t === 'archers') r.bows = Array.from({ length: r.n }, (_, k) => ({ x: r.side * (ROAD - 18 - (k % 2) * 22), y: r.y - k * 38, cd: 0.4 + k * 0.35, shot: 9, alive: true }));
    if (r.t === 'recruits') r.mem = Array.from({ length: r.n }, (_, i) => ({ ox: (i % 3 - 1) * 16 + (Math.random() - 0.5) * 6, oy: Math.floor(i / 3) * 12 - 10, f: Math.random() * 4 }));
  }
  const c = lvl.castle;
  c.sq = newSquad(null, 'raubritter', c.guards, 0, c.y + 190);
  c.sq.guard = true;
  squads.push(c.sq);
  doorHp = c.door;
  if (c.boss) bossObj = { hp: c.bossHp, max: c.bossHp, x: DOOR_X, y: c.y + 70, t: 0, dead: false, deadT: 0 };
  syncMembers();
  camTop = mob.y - (H / S) * 0.7;
  st = 'run';
  hintShown = false; seen = new Set();
  // the castle comes in the background while the mob walks; the road holds before the castle if it is late
  gateKeys = pick(['keep', ...SQUAD('raubritter'), ...(lvl.castle.boss ? SQUAD('blackKnight') : [])]);
  for (const k of castleKeys(lvl)) load(k, true);
  // a lighter try says so instead of the steering hint (the player knows the road by now)
  if (lvl.ease) { hintShown = true; banner(T.easier, 2.2); }
  hud(true);
}
let seen = new Set(); // obstacle kinds already explained this level
let gateKeys = [];

// formation slot i around the mob centre (sunflower spiral, flattened like seen from above-behind)
const slot = (i) => { const a = i * 2.39996, r = SP * Math.sqrt(i); return [Math.cos(a) * r, Math.sin(a) * r * 0.75]; };
const mobR = () => SP * Math.sqrt(Math.min(mob.n, CAP));
function syncMembers(from) {
  const want = Math.min(mob.n, CAP);
  while (members.length < want) {
    const p = from ? { x: from.x + (Math.random() - 0.5) * 20, y: from.y + (Math.random() - 0.5) * 10 } : { x: mob.x, y: mob.y + 6 };
    members.push({ ...p, f: Math.random() * 8, atk: 0 });
  }
  while (members.length > want) {
    const m = members.pop();
    corpse('peasant_dead', m.x, m.y, 5);
  }
}
function corpse(k, x, y, frames, flip = Math.random() < 0.5) {
  corpses.push({ k, x, y, frames, t: 0, flip });
  if (corpses.length > 140) corpses.shift();
}
function addFx(k, x, y, sc = 0.5, frames = 5, dur = 0.35) { fx.push({ k, x, y, sc, frames, dur, t: 0 }); }
function addMob(d, from) {
  mob.n = Math.max(0, mob.n + d);
  peak = Math.max(peak, mob.n);
  syncMembers(from);
}
function killMember(m) {
  const i = members.indexOf(m);
  if (i < 0) { addMob(-1); return; }
  members.splice(i, 1);
  corpse('peasant_dead', m.x, m.y, 5);
  mob.n = Math.max(0, mob.n - 1);
  syncMembers();
}

function banner(s, dur = 2) {
  const el = $('banner');
  el.textContent = s; el.classList.remove('hidden');
  clearTimeout(banner.t);
  banner.t = setTimeout(() => el.classList.add('hidden'), readSeconds(s, dur) * 1000); // long enough to read
}
const opLabel = (g) => g.op + g.v; // font glyphs: + - x(×) /(÷)
const isGood = (g) => g.op === '+' || g.op === 'x';

// --- update ---
function update(dt) {
  time += dt;
  sfxBudget -= dt;
  boost = Math.max(0, boost - dt * 0.9);
  if (shake.t > 0) shake.t -= dt;
  // effects
  for (const c of corpses) c.t += dt;
  corpses = corpses.filter((c) => c.t < 1.8); // HerpDerp v6: gone after 1.8 s
  for (const f of fx) f.t += dt;
  fx = fx.filter((f) => f.t < f.dur);
  for (const c of coins) { c.t += dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 420 * dt; }
  coins = coins.filter((c) => c.t < 1.6);
  for (const p of pigs) { p.x += p.vx * dt; p.y += p.vy * dt; p.f += dt * 12; }
  pigs = pigs.filter((p) => Math.abs(p.x) < 320);

  if (st === 'run' || st === 'fight' || st === 'siege') {
    if (stepArrows(dt)) lose();
  }
  if (st === 'run') runStep(dt);
  else if (st === 'fight') fightStep(dt);
  else if (st === 'siege') siegeStep(dt);
  else if (st === 'won' || st === 'lost') {
    endT += dt;
    if (st === 'won') {
      for (const m of members) { m.y -= 60 * dt; m.f += dt * 10; }
      if (Math.random() < dt * 8) coinBurst(DOOR_X, lvl.castle.y - 40, 2);
    }
    if (endT > 2 && $('result').classList.contains('hidden')) showResult();
  }
  moveMembers(dt);
  // camera
  const viewH = H / S;
  let target = mob.y - viewH * 0.7;
  if (st === 'siege' || st === 'won' || (st === 'fight' && fight?.sq.guard)) target = Math.min(target, lvl.castle.y - Math.max(260, viewH * 0.36));
  camTop += (target - camTop) * Math.min(1, dt * 4);
  hud();
}

function runStep(dt) {
  mob.x += (mob.tx - mob.x) * Math.min(1, dt * 12);
  const prevY = mob.y;
  const r = mobR();
  const inMud = lvl.rows.some((row) => row.t === 'mud' && Math.abs(mob.x - row.x) < 58 && Math.abs(mob.y - row.y) < 20 + r * 0.4);
  mob.y -= mob.speed * (inMud ? 0.5 : 1) * dt;
  // first sight of a new obstacle kind: one line of explanation
  for (const row of lvl.rows) {
    if (T.intro[row.t] && !seen.has(row.t) && row.y > camTop + 40 && row.y < mob.y) { seen.add(row.t); banner(T.intro[row.t], 2.2); }
  }
  if (!hintShown && mob.y < -60) { hintShown = true; banner(T.steer, 1.8); }
  for (const row of lvl.rows) {
    if (row.done) continue;
    if (row.t === 'gates' && prevY > row.y && mob.y <= row.y) {
      row.done = true;
      // the nearer gate counts; dead centre between two takes the worse one, so steering matters
      let g = null, gd = Infinity;
      for (const q of row.gates) {
        const d = Math.abs(mob.x - gx(row, q));
        if (d > 75) continue;
        if (d < gd - 1 || (d <= gd + 1 && applyOp(mob.n, q) < applyOp(mob.n, g))) { g = q; gd = Math.min(gd, d); }
      }
      if (g) {
        g.hit = true;
        const before = mob.n;
        mob.n = applyOp(mob.n, g);
        peak = Math.max(peak, mob.n);
        const d = mob.n - before;
        if (d > 0) { sfx.good(); syncMembers({ x: gx(row, g), y: row.y }); } else { sfx.bad(); syncMembers(); shake.t = 0.2; }
        g.hitX = gx(row, g);
        addFx('fx_levelup_', g.hitX, row.y, 0.6, 5, 0.5);
        if (mob.n <= 0) return lose();
      }
    } else if (row.t === 'recruits' && !row.done) {
      if (Math.abs(row.y - mob.y) < r * 0.75 + 14 && Math.abs(row.x - mob.x) < r + 26) {
        row.done = true; row.taken = true; sfx.join();
        addMob(row.n, { x: row.x, y: row.y });
      } else if (mob.y < row.y - 60) row.done = true;
    } else if (row.t === 'mud') {
      if (mob.y < row.y - 60 - r) { row.done = true; continue; }
      row.cool = (row.cool || 0) - dt;
      if (row.cool <= 0) {
        const stuck = members.find((m) => Math.abs(m.x - row.x) < 54 && Math.abs(m.y - row.y) < 16);
        if (stuck) { killMember(stuck); row.cool = 0.32; addFx('drop_dust_', stuck.x, stuck.y, 0.5, 5, 0.35); sfx.hit(); if (mob.n <= 0) return lose(); }
      }
    } else if (row.t === 'wolves') {
      if (mob.y < row.y - 90) { row.done = true; continue; }
      for (const w of row.pack) {
        if (!w.alive) continue;
        const wx = wolfX(row, w);
        const hit = members.find((m) => Math.abs(m.y - row.y) < 12 && Math.abs(m.x - wx) < 14);
        if (hit) {
          killMember(hit); w.alive = false; sfx.hit();
          corpse('wolf_dead', wx, row.y, 4, wolfDir(row) < 0);
          addFx('fx_hit_', wx, row.y - 10, 0.45);
          if (mob.n <= 0) return lose();
        }
      }
    } else if (row.t === 'archers') {
      if (mob.y < row.y - 260) { row.done = true; continue; }
      if (mob.y > row.y + 300) continue;
      for (const b of row.bows) {
        if (!b.alive) continue;
        // trampled: running them down costs a peasant each but stops the arrows
        const hit = members.find((m) => Math.abs(m.x - b.x) < 15 && Math.abs(m.y - b.y) < 12);
        if (hit) {
          b.alive = false; killMember(hit); sfx.hit();
          corpse('robin_dead', b.x, b.y, 5, row.side > 0);
          addFx('fx_hit_', b.x, b.y - 12, 0.45);
          if (mob.n <= 0) return lose();
          continue;
        }
        b.shot += dt; b.cd -= dt;
        if (b.cd > 0) continue;
        b.cd = 1.15;
        const inRange = members.filter((m) => Math.hypot(m.x - b.x, (m.y - b.y) * 0.8) < 250);
        if (!inRange.length) continue;
        const m = inRange[Math.floor(Math.random() * inRange.length)];
        b.shot = 0;
        arrows.push({ x0: b.x, y0: b.y - 26, m, x1: m.x, y1: m.y - mob.speed * 0.5, t: 0, dur: 0.5 }); // aim ahead of the walking mob
        sfx.arrow();
      }
    } else if (row.t === 'chest' && !row.done) {
      if (Math.abs(row.y - mob.y) < r * 0.75 + 14 && Math.abs(row.x - mob.x) < r + 22) {
        row.done = true; row.open = true;
        if (row.good) {
          sfx.good(); coinBurst(row.x, row.y - 20, 14); banner(T.chestGood, 1.6);
          addMob(row.n, { x: row.x, y: row.y });
        } else {
          sfx.bad(); shake.t = 0.2; banner(T.chestBad, 1.6);
          const sq = newSquad(null, 'landsknecht', row.n, row.x * 0.5, mob.y - r * 0.75 - ESP * Math.sqrt(row.n) - 6);
          squads.push(sq);
        }
      } else if (mob.y < row.y - 60) row.done = true;
    } else if (row.t === 'bale') {
      if (mob.y < row.y - 80) { row.done = true; continue; }
      if (Math.abs(row.y - mob.y) < r + 20) {
        row.cool = (row.cool || 0) - dt;
        if (row.cool <= 0) {
          const hit = members.find((m) => Math.abs(m.y - row.y) < 12 && [...Array(row.n).keys()].some((k) => Math.abs(m.x - baleX(row, k)) < 13));
          if (hit) { killMember(hit); sfx.hit(); row.cool = 0.1; addFx('drop_dust_', hit.x, hit.y, 0.5, 5, 0.3); if (mob.n <= 0) return lose(); }
        }
      }
    }
  }
  for (const sq of squads) {
    if (sq.dead) continue;
    const er = ESP * Math.sqrt(sq.n);
    const front = mob.y - r * 0.75;
    const wide = sq.guard || sq.x === 0; // the castle guard and centre squads block the whole road
    if (front <= sq.y + er * 0.7 + 10 && (mob.y > sq.y - er || sq.guard) && (wide || Math.abs(mob.x - sq.x) < r * 0.85 + er + 6)) {
      fight = { sq, acc: 0, eacc: 0 };
      st = 'fight';
      return;
    }
    if (mob.y < sq.y - er - 10 && !sq.guard) sq.dead = true; // walked past
  }
}
// arrows (castle walls and roadside archers): each one that lands takes its peasant
function stepArrows(dt) {
  for (const a of arrows) {
    a.t += dt;
    if (a.t >= a.dur && !a.done) {
      a.done = true;
      if (members.includes(a.m)) { killMember(a.m); addFx('fx_hit_', a.m.x, a.m.y, 0.35); }
    }
  }
  arrows = arrows.filter((a) => !a.done);
  return mob.n <= 0;
}
// wolves run across the road and back as a loose line
const wolfPos = (row) => Math.sin(time * row.speed + row.phase);
const wolfDir = (row) => (Math.cos(time * row.speed + row.phase) > 0 ? 1 : -1);
const wolfX = (row, w) => wolfPos(row) * (ROAD + 30) - wolfDir(row) * (w.k - (row.n - 1) / 2) * 24;
const baleX = (row, k = 0) => Math.sin(time * row.speed + row.phase + k * Math.PI) * (ROAD - 12);
// a swapping gate pair trades sides every row.swap seconds
const gx = (row, g) => (row.swap && Math.floor(time / row.swap) % 2 ? -g.x : g.x);

function fightStep(dt) {
  const sq = fight.sq;
  mob.x += (mob.tx - mob.x) * Math.min(1, dt * 6);
  const rate = Math.max(7, Math.min(mob.n, sq.n) * 1.6);
  fight.acc += rate * dt;
  while (fight.acc >= 1 && sq.n > 0 && mob.n > 0) {
    fight.acc -= 1;
    sq.n--; mob.n--;
    const e = sq.mem.pop();
    const ex = sq.x + (e ? e.ox : 0), ey = sq.y + (e ? e.oy : 0);
    corpse(`${sq.kind}_dead`, ex, ey, sq.kind === 'raubritter' ? 5 : 4);
    syncMembers();
    if (Math.random() < 0.5) addFx('fx_hit_', ex + (Math.random() - 0.5) * 20, ey + 6, 0.45);
    sfx.hit();
  }
  if (mob.n <= 0) return lose();
  if (sq.n <= 0) {
    sq.dead = true;
    if (sq.guard) startSiege();
    else st = 'run';
  }
}

function startSiege() {
  st = 'siege';
  mob.siegeY = lvl.castle.y + 78;
  // fewer bowmen against a mob that arrives small: no death spiral on long roads
  const c = lvl.castle;
  c.archerRate = Math.max(0.6, Math.min(c.archers, mob.n * Math.min(0.08, 0.015 + lvl.L * 0.002)));
  c.bossKNow = Math.max(1, Math.min(c.bossK, Math.round(mob.n * 0.03))); // the Black Knight too
  banner(lvl.castle.boss ? T.boss : T.storm, 2.4);
  music?.setIntensity(lvl.castle.boss ? 2 : 1);
  for (let i = 0; i < 4; i++) pigs.push({ x: (i % 2 ? -1 : 1) * (60 + i * 30), y: lvl.castle.y + 120 + i * 30, vx: (i % 2 ? -1 : 1) * (120 + i * 25), vy: -10, f: i });
}

function siegeStep(dt) {
  const c = lvl.castle;
  mob.y += (mob.siegeY - mob.y) * Math.min(1, dt * 1.5);
  mob.x += (DOOR_X - mob.x) * Math.min(1, dt * 2);
  const power = mob.n * (1 + boost);
  // arrows from the walls
  c.arrowAcc = (c.arrowAcc || 0) + (c.archerRate || c.archers) * dt;
  while (c.arrowAcc >= 1 && members.length) {
    c.arrowAcc -= 1;
    const m = members[Math.floor(Math.random() * members.length)];
    const x0 = (Math.random() - 0.5) * 300, y0 = c.y - 120 - Math.random() * 60;
    arrows.push({ x0, y0, m, x1: m.x, y1: m.y, t: 0, dur: 0.55 });
    sfx.arrow();
  }
  if (mob.n <= 0) return lose();
  const atDoor = Math.abs(mob.y - mob.siegeY) < 30;
  if (bossObj && !bossObj.dead) {
    const b = bossObj;
    b.t += dt;
    if (atDoor) {
      b.hp -= power * 0.5 * dt;
      b.swing = (b.swing || 0) + dt;
      if (b.swing > 0.8) {
        b.swing = 0;
        const k = Math.min(members.length, c.bossKNow || c.bossK);
        const near = [...members].sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y)).slice(0, k);
        near.forEach(killMember);
        addFx('fx_smash_', b.x, b.y + 14, 0.6); sfx.thump(); shake.t = 0.15;
      }
      if (Math.random() < dt * 10) addFx('fx_hit_', b.x + (Math.random() - 0.5) * 40, b.y - 20 - Math.random() * 40, 0.4);
    }
    if (b.hp <= 0) { b.dead = true; b.deadT = 0; corpse('blackKnight_dead', b.x, b.y, 4, false); sfx.win(); shake.t = 0.3; }
    if (mob.n <= 0) return lose();
    return;
  }
  if (!atDoor) return;
  doorHp -= power * 0.6 * dt;
  c.thumpT = (c.thumpT || 0) + dt;
  if (c.thumpT > 0.35) {
    c.thumpT = 0; sfx.thump(); shake.t = 0.08;
    addFx('drop_dust_', DOOR_X + (Math.random() - 0.5) * 50, c.y + 14, 0.6, 5, 0.4);
  }
  if (doorHp <= 0) win();
}

function cheer() {
  if (st !== 'siege') return;
  boost = Math.min(2.5, boost + 0.22);
  sfx.cheer();
  const m = members[Math.floor(Math.random() * members.length)];
  if (m) { m.hop = 0.25; }
}

function coinBurst(x, y, n) {
  for (let i = 0; i < n; i++) coins.push({ x, y, vx: (Math.random() - 0.5) * 260, vy: -260 - Math.random() * 200, t: 0, f: Math.random() * 4 });
}

function win() {
  st = 'won'; endT = 0; flagUp = true;
  arrows = []; // no arrows hanging over the cheering mob
  addFx('fx_smash_', DOOR_X, lvl.castle.y + 10, 1.2, 5, 0.6);
  coinBurst(DOOR_X, lvl.castle.y - 30, 24);
  shake.t = 0.4;
  sfx.win();
  music?.setIntensity(0);
  const ratio = mob.n / lvl.par;
  // a lighter try wins the level but keeps the third star for a full one
  const stars = Math.min(lvl.ease ? 2 : 3, ratio >= 0.9 ? 3 : ratio >= 0.5 ? 2 : 1);
  lvl.stars = stars;
  prog.stars[lvl.L] = Math.max(prog.stars[lvl.L] || 0, stars);
  if (prog.lvl <= lvl.L) prog.lvl = Math.min(MAX_LEVEL, lvl.L + 1);
  delete prog.fails[lvl.L];
  saveProg();
}
function lose() {
  st = 'lost'; endT = 0;
  arrows = [];
  sfx.lose();
  music?.setIntensity(0);
  prog.fails[lvl.L] = Math.min(99, (prog.fails[lvl.L] || 0) + 1);
  saveProg();
}
// after six defeats on one level (three of them already lighter) the level may be skipped
const canSkip = () => st === 'lost' && (prog.fails[lvl.L] || 0) >= 6 && lvl.L < MAX_LEVEL;
function skipLevel() {
  delete prog.fails[lvl.L];
  if (prog.lvl <= lvl.L) prog.lvl = lvl.L + 1;
  saveProg();
}

function moveMembers(dt) {
  const siege = st === 'siege' || st === 'won';
  const fighting = st === 'fight';
  members.forEach((m, i) => {
    let [ox, oy] = slot(i);
    let tx = mob.x + ox, ty = mob.y + oy;
    if (siege && st !== 'won') {
      // spread wide in front of the gate, front rows press against it
      tx = mob.x + Math.max(-ROAD + 10, Math.min(ROAD - 10, ox * 1.9));
      ty = mob.y + oy * 0.55;
    }
    if (fighting) ty -= 6 + Math.sin(time * 9 + i) * 4;
    if (st === 'won') return;
    const k = Math.min(1, dt * (siege ? 4 : 8));
    m.x += (tx - m.x) * k; m.y += (ty - m.y) * k;
    m.f += dt * (st === 'run' ? 11 : 8);
    if (m.hop) m.hop = Math.max(0, m.hop - dt);
    m.atk = (siege || fighting) && oy < -mobR() * 0.25;
  });
}

// --- draw ---
function draw() {
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.imageSmoothingEnabled = true;
  const jolt = () => (shake.t > 0 ? Math.round((Math.random() - 0.5) * 6 * DPR) / DPR : 0); // whole device pixels
  cx.translate(jolt(), jolt());
  drawGround();
  if (!lvl) return;
  const viewTop = camTop - 80, viewBot = camTop + H / S + 120;
  const list = []; // [y, fn]
  const vis = (y) => y > viewTop && y < viewBot + 200;
  // fences and decor along the road
  const f0 = Math.floor(viewTop / 36) - 1, f1 = Math.ceil(viewBot / 36) + 1;
  for (let j = f0; j <= f1; j++) {
    const y = j * 36;
    if (y < lvl.castle.y + 260 || y > 220) continue;
    list.push([y, () => { sprite('fence', -ROAD - 14, y, 1); sprite('fence', ROAD + 14, y, 1, true); }]);
  }
  const d0 = Math.floor(viewTop / 70) - 1, d1 = Math.ceil(viewBot / 70) + 1;
  const B = BIOMES[lvl.biome];
  for (let j = d0; j <= d1; j++) {
    for (const side of [-1, 1]) {
      const h = Math.abs(Math.sin(j * 12.9898 + side * 78.233) * 43758.5453) % 1;
      if (h < B.skip) continue;
      const [k, sc = 1, far = 0] = B.decor[Math.floor(h * 977) % B.decor.length];
      const x = side * (ROAD + 38 + far + (h * 1000 % 1) * 160), y = j * 70 + h * 30;
      if (y < lvl.castle.y + 120 && Math.abs(x) < 300) continue;
      if (lvl.rows.some((r) => r.t === 'archers' && r.side === side && Math.abs(y - r.y) < 120)) continue; // room for the archers
      list.push([y, () => sprite(k, x, y, sc, side < 0)]);
    }
  }
  // corpses lie flat: draw first
  for (const c of corpses) {
    if (!vis(c.y)) continue;
    const fr = Math.min(c.frames, 1 + Math.floor(c.t / 0.4 * c.frames)); // v6: the fall takes 0.4 s
    const a = Math.max(0, Math.min(1, 2 * (1 - c.t / 1.8)));
    sprite(`${c.k}${fr}`, c.x, c.y, c.k.startsWith('blackKnight') ? 0.8 : FIG, c.flip, a);
  }
  // mud holes lie flat as well
  for (const row of lvl.rows) if (row.t === 'mud' && vis(row.y)) sprite('mud', row.x, row.y, 1);
  // rows
  for (const row of lvl.rows) {
    if (!vis(row.y) && !(row.t === 'archers' && vis(row.y - 120))) continue;
    if (row.t === 'wolves') {
      for (const w of row.pack) {
        if (!w.alive) continue;
        const wx = wolfX(row, w), wy = row.y + ((w.k * 7) % 3 - 1) * 5;
        list.push([wy, () => { sprite('shadow', wx, wy, 0.9); sprite(`wolf_walk${1 + Math.floor(time * 12 + w.k * 3) % 8}`, wx, wy, FIG, wolfDir(row) < 0); }]);
      }
    } else if (row.t === 'archers') {
      for (const b of row.bows) {
        if (!b.alive) continue;
        const f = b.shot < 0.6 ? 1 + Math.min(5, Math.floor(b.shot / 0.1)) : 1;
        list.push([b.y, () => { sprite('shadow', b.x, b.y, 0.8); sprite(`robin_attack${f}`, b.x, b.y, FIG, row.side > 0); }]);
      }
    } else if (row.t === 'chest' && !row.open) {
      list.push([row.y, () => {
        sprite('shadow', row.x, row.y, 1.1);
        sprite('chest', row.x, row.y - Math.max(0, Math.sin(time * 5)) * 3, 1);
      }]);
    }
    if (row.t === 'gates') {
      for (const g of row.gates) {
        list.push([row.y, () => {
          const x = g.hit ? g.hitX : gx(row, g);
          sprite(isGood(g) ? 'gate_good' : 'gate_bad', x, row.y, 1, false, g.hit ? 0.55 : 1);
          const [, , , , ex] = SPR.gate_good;
          const ly = row.y - (SPR.gate_good[2] - ex.label[1]) / 2;
          num(opLabel(g), x, ly, 'cream', 1, g.hit ? 0.5 : 1);
        }]);
      }
    } else if (row.t === 'recruits' && !row.taken) {
      for (const m of row.mem) {
        const x = row.x + m.ox, y = row.y + m.oy;
        list.push([y, () => { sprite('shadow', x, y, 0.8); sprite(`peasant_s_idle${1 + Math.floor(time * 6 + m.f) % 4}`, x, y, FIG); }]);
      }
      list.push([row.y + 40, () => num(`+${row.n}`, row.x, row.y - 50, 'green', 1.3)]);
    } else if (row.t === 'bale') {
      for (let k = 0; k < row.n; k++) {
        const bx = baleX(row, k);
        const dir = Math.cos(time * row.speed + row.phase + k * Math.PI) > 0 ? 1 : -1;
        list.push([row.y, () => {
          sprite('shadow', bx, row.y, 1.3);
          sprite(`bale_${(Math.floor(time * 10 * dir) % 4 + 4) % 4}`, bx, row.y, 1);
        }]);
      }
    }
  }
  // enemy squads
  for (const sq of squads) {
    if (sq.dead || !vis(sq.y)) continue;
    const busy = fight && fight.sq === sq;
    for (const e of sq.mem) {
      const x = sq.x + e.ox, y = sq.y + e.oy;
      const key = busy ? `${sq.kind}_attack${1 + Math.floor(time * 10 + e.f) % 6}` : `${sq.kind}_s_idle${1 + Math.floor(time * 5 + e.f) % 4}`;
      list.push([y, () => { sprite('shadow', x, y, 0.8); sprite(key, x, y, FIG, e.ox > 0); }]);
    }
    const er = ESP * Math.sqrt(sq.n);
    list.push([sq.y + er + 50, () => num(String(sq.n), sq.x, sq.y - er * 0.7 - 44, 'red', 1.5)]);
  }
  // castle, boss, door
  const c = lvl.castle;
  if (vis(c.y) || vis(c.y + 300)) {
    list.push([c.y + 8, () => {
      // taken: the castle's own banner comes down and the peasants' flag goes up on the same spire
      const k = sprite(flagUp ? 'keep_bare' : 'keep', 0, c.y + KEEP_Y, KEEP_SC) || KEEP_SC;
      if (flagUp) sprite(`flag_${Math.floor(time * 4) % 2}`, SPIRE[0] * k, c.y + KEEP_Y + SPIRE[1] * k, 1.6);
    }]);
    if (bossObj) {
      const b = bossObj;
      list.push([b.y, () => {
        if (b.dead) return;
        const fighting = st === 'siege' && Math.abs(mob.y - mob.siegeY) < 30;
        const k = fighting ? `blackKnight_attack${1 + Math.floor(b.swing / 0.8 * 6) % 6}` : `blackKnight_s_idle${1 + Math.floor(time * 5) % 4}`;
        sprite('shadow', b.x, b.y, 2.4);
        sprite(k, b.x, b.y, 0.8);
      }]);
    }
  }
  // the mob
  members.forEach((m) => {
    list.push([m.y, () => {
      const hop = m.hop ? Math.sin(m.hop / 0.25 * Math.PI) * 8 : 0;
      sprite('shadow', m.x, m.y, 0.8);
      if (m.atk) sprite(`peasant_attack${1 + Math.floor(m.f) % 6}`, m.x, m.y - hop, FIG, m.x > mob.x);
      else sprite(`peasant_n_walk${1 + Math.floor(m.f) % 8}`, m.x, m.y - hop, FIG);
    }]);
  });
  for (const p of pigs) list.push([p.y, () => sprite(`pig_walk${1 + Math.floor(p.f) % 9}`, p.x, p.y, FIG, p.vx < 0)]);
  list.sort((a, b) => a[0] - b[0]);
  for (const [, fn] of list) fn();
  // on top: arrows, effects, coins, mob count
  for (const a of arrows) {
    const k = Math.min(1, a.t / a.dur);
    const x = a.x0 + (a.x1 - a.x0) * k, y = a.y0 + (a.y1 - a.y0) * k - Math.sin(k * Math.PI) * 50;
    const ang = Math.atan2((a.y1 - a.y0) - Math.cos(k * Math.PI) * 50 * Math.PI, a.x1 - a.x0);
    sprite(`proj_arrow_${Math.floor(time * 12) % 4}`, x, y, 1, false, 1, ang);
  }
  for (const f of fx) sprite(`${f.k}${Math.min(f.frames - 1, Math.floor(f.t / f.dur * f.frames))}`, f.x, f.y, f.sc);
  for (const cn of coins) sprite(`proj_coin_${Math.floor(cn.t * 12 + cn.f) % 4}`, cn.x, cn.y, 0.7);
  if (mob && (st === 'run' || st === 'fight' || st === 'siege') && mob.n > 0) {
    const r = mobR();
    const ly = st === 'siege' ? mob.y + r * 0.45 + 34 : mob.y - r * 0.75 - 40; // in the siege the gate is above
    num(String(mob.n), mob.x, ly, boost > 0.3 ? 'cream' : 'gold', 1.7);
  }
}

function drawGround() {
  cx.save();
  cx.translate(Math.round(OX * DPR) / DPR, Math.round(-camTop * S * DPR) / DPR); // textures start on a device pixel
  cx.scale(S, S);
  cx.imageSmoothingEnabled = false; // 1x pixel textures stay crisp
  const top = camTop - 20, h = H / S + 60, w = W / S + 40;
  const grass = pat(lvl ? BIOMES[lvl.biome].ground : 'tex_grass');
  if (grass) { cx.fillStyle = grass; cx.fillRect(-w / 2, top, w, h); }
  const dirt = pat(lvl ? BIOMES[lvl.biome].road : 'tex_dirt');
  if (dirt && lvl) {
    cx.fillStyle = dirt;
    const c = lvl.castle, yEnd = c.y + 150, PW = ROAD + 60, pTop = c.y - 60, pBot = yEnd + 10;
    // road, then the trampled square in front of the castle
    const y0 = Math.max(top, pBot - 2), y1 = Math.min(top + h, 260);
    if (y1 > y0) cx.fillRect(-ROAD, y0, ROAD * 2, y1 - y0);
    const p0 = Math.max(top, pTop), p1 = Math.min(top + h, pBot);
    if (p1 > p0) cx.fillRect(-PW, p0, PW * 2, p1 - p0);
    // grass fringes (edge_v / edge_h) so no edge is a hard straight line
    cx.imageSmoothingEnabled = false;
    const tile = 32 * artPx() / (S * DPR), a0 = Math.floor(Math.max(top, pBot) / tile) * tile; // a tile = whole device pixels
    if (y1 > y0) { fringe('edge_v', -ROAD - 3, a0, y1 - a0, false, false, false); fringe('edge_v', ROAD + 3, a0, y1 - a0, false, true, false); }
    if (p1 > p0) {
      const b0 = Math.floor(p0 / tile) * tile;
      fringe('edge_v', -PW - 3, b0, p1 - b0, false, false, false);
      fringe('edge_v', PW + 3, b0, p1 - b0, false, true, false);
      fringe('edge_h', -PW - 3, pTop - 3, PW * 2 + 4, true, false, false);
      fringe('edge_h', -PW - 2, pBot + 3, PW - ROAD + 4, true, false, true);
      fringe('edge_h', ROAD - 2, pBot + 3, PW - ROAD + 4, true, false, true);
    }
    cx.imageSmoothingEnabled = true;
  }
  cx.restore();
}
// Tiles a fringe sprite from (x0, y0) along len world units; flips put the grass on the other side.
// Drawn in device pixels: each art pixel is artPx() whole pixels and the tiles sit on whole pixels.
function fringe(key, x0, y0, len, horiz, flipX, flipY) {
  const im = img[key]; if (!im) return;
  const m = cx.getTransform(), n = artPx();
  const tw = im.width / 2 * n, th = im.height / 2 * n; // the files are 2x
  const count = Math.ceil(len * m.a / (horiz ? tw : th));
  cx.save();
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.translate(Math.round(m.a * x0 + m.e), Math.round(m.d * y0 + m.f));
  cx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  for (let i = 0; i < count; i++) cx.drawImage(im, horiz ? i * tw : 0, horiz ? 0 : i * th, tw, th);
  cx.restore();
}

// --- HUD and screens ---
let lastHud = '';
function hud(force = false) {
  const s = `${lang}|${lvl?.L}|${mob?.n}|${starTotal()}|${st}|${lvl ? Math.round(Math.min(1, -mob.y / (lvl.len - 120)) * 100) : 0}|${Math.round(doorHp)}|${Math.round(bossObj?.hp || 0)}`;
  if (!force && s === lastHud) return;
  lastHud = s;
  const f = lvl ? Math.min(1, Math.max(0, -mob.y / (lvl.len - 120))) : 0;
  $('xp-fill').style.width = `${f * 100}%`;
  $('xp-text').textContent = `${T.level} ${lvl ? lvl.L : prog.lvl}`;
  $('mobNum').textContent = mob ? mob.n : 0;
  $('starNum').textContent = starTotal();
  // gate or Black Knight: Survivor's boss bar
  const c = lvl?.castle, boss = bossObj && !bossObj.dead;
  const show = c && st === 'siege';
  $('bossbar').classList.toggle('hidden', !show);
  if (show) {
    $('boss-name').textContent = boss ? T.bossName : T.gateName;
    $('boss-fill').style.width = `${Math.max(0, boss ? bossObj.hp / bossObj.max : doorHp / c.door) * 100}%`;
  }
}
// Level to start: the reached one unless the player picks an older one (BH-09).
let sel = prog.lvl, listed = 24;
const PAGE = 24;
function fillLevels() {
  const R = prog.lvl, box = $('startLevels');
  box.classList.toggle('hidden', R < 2); // nothing to choose on the first level
  if (R < 2) return;
  $('lvlTitle').textContent = T.levels;
  const grid = $('lvlGrid');
  grid.textContent = '';
  const page = levelPage(R, listed);
  for (const l of page) {
    const n = Math.min(3, prog.stars[l] || 0);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lv'; b.dataset.l = l;
    b.setAttribute('aria-pressed', l === sel ? 'true' : 'false');
    b.setAttribute('aria-label', `${T.level} ${l}: ${n} / 3`);
    const num = document.createElement('b');
    num.textContent = l;
    const row = document.createElement('span');
    for (let i = 0; i < 3; i++) {
      const im = document.createElement('img');
      im.src = srcOf(i < n ? 'star' : 'star_empty'); im.alt = '';
      row.appendChild(im);
    }
    b.append(num, row);
    grid.appendChild(b);
  }
  const more = $('lvlMore');
  more.classList.toggle('hidden', page.length >= R);
  more.textContent = T.older;
  $('lvlLocal').textContent = DEVICE_ONLY[lang];
}
function fillScreens() {
  $('startTitle').textContent = T.title;
  const L = sel;
  $('startLvl').textContent = `${T.start.replace('{l}', L)} · ${T.biomes[(L - 1) % 4]}` + (L % 5 === 0 ? ` · ${T.bossLvl}` : '');
  $('startHow').textContent = T.how;
  $('btnGo').textContent = T.go;
  fillLevels();
  $('btnAgain').textContent = st === 'lost' ? T.retry : T.again;
  $('btnNext').textContent = st === 'lost' ? T.skip : T.next;
  $('btnLevels').textContent = T.levelsBtn;
  $('wait').textContent = T.loading;
  if (st === 'won' || st === 'lost') {
    // texts of the result window, also when the language changes while it is open
    $('resTitle').textContent = st === 'won' ? T.won : T.lost;
    $('resBody').textContent = st === 'won' ? T.survivors.replace('{n}', mob.n) : T.lostBody + (easeFor(prog.fails[lvl.L]) > lvl.ease ? `\n${T.easierNext}` : '');
  }
}
$('lvlGrid').addEventListener('click', (e) => {
  const b = e.target.closest('.lv');
  if (!b) return;
  sel = Number(b.dataset.l);
  fillScreens();
  $('lvlGrid').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
});
$('lvlMore').addEventListener('click', () => { listed += PAGE; fillScreens(); });
// the level shown behind the start window, no figures on the road
function backdrop(L) {
  lvl = makeLevel(L);
  mob = { n: 0, x: 0, tx: 0, y: 0, speed: 0 };
  members = []; corpses = []; fx = []; arrows = []; coins = []; pigs = []; squads = [];
  fight = null; bossObj = null; flagUp = false; boost = 0;
  camTop = -(H / S) * 0.7;
  hud(true);
}
function showStart(L = prog.lvl) {
  sel = Math.max(1, Math.min(prog.lvl, L));
  fillScreens();
  $('result').classList.add('hidden');
  $('start').classList.remove('hidden');
  st = 'idle';
}
function showResult() {
  fillScreens();
  const won = st === 'won';
  const box = $('resStars');
  box.innerHTML = '';
  if (won) {
    for (let i = 0; i < 3; i++) {
      const im = document.createElement('img');
      im.src = srcOf(i < lvl.stars ? 'star' : 'star_empty');
      im.alt = '';
      if (i < lvl.stars) { im.className = 'pop'; im.style.animationDelay = `${0.15 + i * 0.25}s`; }
      box.appendChild(im);
    }
  }
  $('btnNext').classList.toggle('hidden', !won && !canSkip());
  // after a defeat trying again is the main button, skipping stays the quiet one
  $('btnNext').classList.toggle('phm-big', won); $('btnNext').classList.toggle('phm-quiet', !won);
  $('btnAgain').classList.toggle('phm-big', !won); $('btnAgain').classList.toggle('phm-quiet', won);
  $('result').classList.remove('hidden');
}
// "Loading ..." over the road while something the game needs is still on its way
let loadingOn = false;
function setLoading(on) {
  if (on === loadingOn) return;
  loadingOn = on;
  $('wait').textContent = T.loading;
  $('wait').classList.toggle('hidden', !on);
}
let starting = false;
function begin(L) {
  L = Math.max(1, Math.min(MAX_LEVEL, L));
  if (starting) return;
  audio();
  $('start').classList.add('hidden');
  $('result').classList.add('hidden');
  const built = makeLevel(L, easeFor(prog.fails[L]));
  const need = roadKeys(built);
  const run = () => { starting = false; setLoading(false); startLevel(L, built); music?.setIntensity(1); };
  if (need.every((k) => img[k] || failed.has(k))) { run(); return; }
  // not everything is here yet: ask for it first, show "Loading ..." after a moment, never wait for ever
  starting = true;
  const t = setTimeout(() => setLoading(true), 250);
  const give = new Promise((res) => setTimeout(res, 20000));
  Promise.race([Promise.all(need.map((k) => load(k, true))), give]).then(() => { clearTimeout(t); run(); });
}
$('btnGo').addEventListener('click', () => begin(sel));
$('btnNext').addEventListener('click', () => { if (st === 'lost') skipLevel(); begin(lvl.L + 1); });
$('btnAgain').addEventListener('click', () => begin(lvl.L));
$('btnLevels').addEventListener('click', () => { const L = st === 'won' ? prog.lvl : lvl.L; backdrop(L); showStart(L); });
// Give up: the level ends without a defeat on the record; back to the start window on that level
function giveUp() {
  const L = lvl.L;
  music?.setIntensity(0);
  backdrop(L);
  showStart(L);
}

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => T.menuSub.replace('{l}', lvl ? lvl.L : prog.lvl).replace('{s}', starTotal()),
  stats: () => [[T.stats[0], lvl ? lvl.L : prog.lvl], [T.stats[1], mob ? mob.n : 0], [T.stats[2], starTotal()]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  allGames: true,
  scores: false, // stars and levels stay on this device
  // the red button only while a level runs; it ends that level, nothing else
  leave: () => (st === 'run' || st === 'fight' || st === 'siege' ? { label: T.leave, hint: T.leaveHint } : {}),
  onLeave: giveUp,
  onOpen: () => { paused = true; },
  onClose: () => { paused = false; prev = performance.now(); },
});
const sys = mountSysButtons(document.body, {
  lang: () => lang,
  music: { on: () => snd.musicOn, toggle: () => { audio(); setSnd({ musicOn: !snd.musicOn }); } },
  sound: { on: () => !snd.muted, toggle: () => { audio(); setSnd({ muted: !snd.muted }); } },
  menu: { onClick: () => { audio(); menu.toggle(); } },
  touchMusic: true,
});

// --- input: drag to steer, tap to cheer at the castle ---
let drag = null;
cv.addEventListener('pointerdown', (e) => {
  audio();
  // the first finger steers; more fingers only cheer
  if (!drag || drag.id === e.pointerId) {
    drag = { x: e.clientX, id: e.pointerId };
    cv.setPointerCapture?.(e.pointerId);
  }
  cheer();
});
cv.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId || !mob) return;
  const lim = Math.max(0, ROAD - 14 - mobR() * 0.7);
  mob.tx = Math.max(-lim, Math.min(lim, mob.tx + (e.clientX - drag.x) / S * 1.15));
  drag.x = e.clientX;
});
const endDrag = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('lostpointercapture', endDrag);
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') { menu.toggle(); e.preventDefault(); return; }
  if (e.code === 'KeyM') { audio(); setSnd({ muted: !snd.muted }); sys.refresh(); return; }
  if (e.code === 'KeyN') { audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh(); return; }
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (e.repeat) return; // a key held for cheering must not click through the result window
    if (!$('start').classList.contains('hidden')) $('btnGo').click();
    else if (!$('result').classList.contains('hidden')) (st === 'won' ? $('btnNext') : $('btnAgain')).click(); // a defeat never skips by key
    else cheer();
    return;
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { drag = null; keys.clear(); }); // nothing stays held after switching apps
function keySteer(dt) {
  if (!mob) return;
  const d = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  if (!d) return;
  const lim = Math.max(0, ROAD - 14 - mobR() * 0.7);
  mob.tx = Math.max(-lim, Math.min(lim, mob.tx + d * 280 * dt));
}

// --- start ---
// The start window comes as soon as the font, the start card and the ground are in (a few KB); the
// rest of the game follows in the background, the road of the first level first.
resize();
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { applyAudio(); prev = performance.now(); });
$('icoMob').src = srcOf('icon_mob');
$('icoStar').src = srcOf('icon_star');
setLoading(true);
backdrop(prog.lvl); // a level runs behind the start screen
const ground = [BIOMES[lvl.biome].road, BIOMES[lvl.biome].ground, 'edge_v', 'edge_h'];
const card = [['peasant_s_idle1', true], ['peasant_attack3', false], ['peasant_s_idle1', false]];
await Promise.all([document.fonts.load("18.667px 'Jersey 10'").catch(() => {}), ...ground.map((k) => load(k, true)), ...card.map(([k]) => load(k, true))]);
// start card: the mob at 1x art (one art pixel per CSS pixel), like the hero row in Rucksack-Rumpel
for (const [k, flip] of card) {
  if (!img[`${k}@1`]) continue; // a missing picture leaves the card shorter, the window still opens
  const im = new Image();
  im.src = img[`${k}@1`].toDataURL(); im.alt = '';
  if (flip) im.className = 'flip';
  $('startArt').append(im);
}
setLoading(false);
showStart();
if (!saveData) { for (const k of roadKeys(lvl)) load(k); loadRest(); }

let prev = performance.now(), heldSince = 0;
// Before the castle comes into view its pictures must be in: wait for them with "Loading ...",
// but not for ever: after 15 s the game goes on without what is still missing.
function holdForLoad() {
  if (!lvl || (st !== 'run' && st !== 'fight') || camTop > lvl.castle.y + 900) return false;
  const miss = gateKeys.filter((k) => !img[k] && !failed.has(k));
  miss.forEach((k) => load(k, true));
  if (!miss.length) { heldSince = 0; return false; }
  const now = performance.now();
  if (!heldSince) heldSince = now;
  if (now - heldSince > 15000) { miss.forEach((k) => failed.add(k)); heldSince = 0; return false; }
  return true;
}
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  const hold = !paused && holdForLoad();
  if (!starting) setLoading(hold);
  if (!paused && st !== 'idle' && !hold) { keySteer(dt); update(dt); }
  else if (st === 'idle') time += dt;
  draw();
  if (ac && music) music.update();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// test hooks for headless checks
if (testHooks()) window.__haufen = {
  get st() { return st; }, get mob() { return mob; }, get lvl() { return lvl; }, get prog() { return prog; },
  get time() { return time; }, get arrows() { return arrows; }, get img() { return img; }, get failed() { return failed; },
  roadKeys, castleKeys, load,
  makeLevel, begin, menu, gateX: (row, g) => gx(row, g),
  steer(x) { mob.tx = x; },
  fast(sec, step = 1 / 60) { for (let t = 0; t < sec; t += step) { keySteer(step); update(step); } },
  cheer,
};
