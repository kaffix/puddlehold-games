// Hofgeschichte: merge-2 on a field, producers make items, villagers order them and pay stars that
// rebuild the farm. Solo, saved in localStorage, strength refills while away.
// Looks and HUD follow HerpDerp v6 and the shared Puddlehold menu like the other phone games.
// The rules live in logic.js (tested in Node, balanced with scripts/hof-sim.js).
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { phoneDpr, rotateHint, snapZoom, testHooks } from '../js/phone.js';
import * as L from './logic.js';

const TEXT = {
  de: {
    title: 'Hofgeschichte',
    items: {
      egg: ['Ei', 'Nest', 'Eierkorb', 'Spiegelei', 'Pfannkuchen', 'Festtorte'],
      grain: ['Saatkorn', 'Ähre', 'Garbe', 'Mehlsack', 'Brot', 'Brotkorb'],
      wood: ['Zweig', 'Scheit', 'Holzbündel', 'Bretter', 'Kiste', 'Fass'],
      apple: ['Blüte', 'Grüner Apfel', 'Roter Apfel', 'Apfelkorb', 'Apfelsaft', 'Apfelkuchen'],
    },
    gens: { egg: 'Hühnerstall', grain: 'Kornfeld', wood: 'Hackklotz', apple: 'Apfelbaum' },
    chains: { egg: 'Eier', grain: 'Korn', wood: 'Holz', apple: 'Äpfel' },
    tasks: {
      fence: 'Zaun flicken', well: 'Brunnen freilegen', hay: 'Heu einbringen', field: 'Kornfeld einfassen', house: 'Bauernhaus decken',
      woodpile: 'Holz stapeln', cart: 'Heuwagen flicken', fire: 'Feuerstelle bauen', stores: 'Vorräte einlagern', garden: 'Gartenhaus bauen',
      tree: 'Apfelbaum pflanzen', market: 'Marktstand aufbauen', statue: 'Statue aufstellen', sheep: 'Schafe holen', shop: 'Hofladen eröffnen',
    },
    story: {
      fence: 'Der Zaun steht. Die Hühner bleiben jetzt drin, meistens.',
      well: 'Unter dem Gestrüpp lag der alte Brunnen. Das Wasser schmeckt nach Abenteuer.',
      hay: 'Das Heu ist trocken. Die Nachbarn schauen schon neidisch.',
      field: 'Das Kornfeld hat einen festen Rahmen. Die Raben haben es auch bemerkt.',
      house: 'Das Bauernhaus hat wieder ein Dach. Am Hackklotz wartet Arbeit.',
      woodpile: 'Ordentlich gestapelt. Der Vogt nickt anerkennend.',
      cart: 'Der Heuwagen rollt wieder, nur ein bisschen schief.',
      fire: 'Am Feuer erzählt man sich Geschichten, vor allem diese.',
      stores: 'Fässer und Säcke sind voll. Der Winter kann kommen.',
      garden: 'Das Gartenhaus steht. Daneben ist Platz für einen Baum.',
      tree: 'Ein Apfelbaum für den Hof. Die Bienen ziehen gleich ein, und die Leute wollen Äpfel.',
      market: 'Der Marktstand ist auf. Die ersten Kunden feilschen schon.',
      statue: 'Eine Statue des Hofritters. Er sieht besser aus als im Leben.',
      sheep: 'Zwei Schafe sind eingezogen. Sie fressen sofort den Rasen.',
      shop: 'Der Hofladen ist eröffnet!',
    },
    chapters: ['Der verwilderte Hof', 'Die Werkstatt', 'Markttag'],
    chapter: 'Kapitel {n} von 3',
    build: 'Bauen', built: 'Fertig', needStars: 'Noch {n} Sterne',
    // no-break spaces: the line may break between phrases, not inside "Stufe 1 von 6"
    level: 'Stufe\u00a0{l}\u00a0von\u00a0{m}', worth: 'Wert {v}', maxLevel: 'Höchste\u00a0Stufe', sell: 'Verkaufen +{v}', sure: 'Wirklich?',
    genSub: 'Tippen: {i} für\u00a01\u00a0Kraft', bush: 'Gestrüpp', bushSub: 'Verschmilz daneben etwas, dann ist es weg.', clear: 'Roden −{v}',
    idleName: 'Dein Feld', idleSub: 'Tippe den Hühnerstall. Zieh zwei gleiche Dinge aufeinander.',
    idleSub2: 'Zieh zwei gleiche Dinge aufeinander. Erfülle Aufträge für Sterne.',
    noPower: 'Keine Kraft mehr', noPowerSub: 'Nächste Kraft in {t}.', buy: '+{n} Kraft −{v}',
    full: 'Kein Platz auf dem Feld. Verschmilz oder verkaufe etwas.', noCoins: 'Nicht genug Münzen.',
    buildFull: 'Kein Platz für den neuen Erzeuger. Verschmilz oder verkaufe erst etwas.',
    deliver: 'Liefern!', orderDone: 'Auftrag erfüllt! +{c} Münzen, +{s} Stern', orderDone2: 'Auftrag erfüllt! +{c} Münzen, +{s} Sterne',
    newGen: 'Neu auf dem Feld: {g}!', newGenBody: 'Der {g} steht jetzt auf deinem Feld. Ab sofort wollen die Leute auch {i}.',
    field: 'Feld', farm: 'Hof',
    introTitle: 'Willkommen auf dem Hof!',
    introBody: 'Der alte Hof ist verwildert. Bring ihn wieder in Schuss!\n\nTippe den Hühnerstall oder das Kornfeld: Das kostet 1 Kraft.\nZieh zwei gleiche Dinge aufeinander, dann wird daraus etwas Besseres.\nDie Leute oben wollen Dinge haben: Liefere sie für Münzen und Sterne.\nMit Sternen baust du im Hof Zaun, Brunnen, Haus und mehr.\n\nKraft kommt von allein zurück, auch wenn du weg bist.',
    go: 'Los geht’s', ok: 'Weiter',
    endTitle: 'Hoffest!', endBody: 'Der Hof ist wieder ganz. Alle feiern, die Schafe auch.\n\nDu hast aus einem verwilderten Fleck einen Hof gemacht, auf dem etwas los ist. Die Leute bestellen weiter, und Münzen sammeln geht immer.',
    endCard: 'Dein Hof', endStats: ['Gebaut', 'Aufträge', 'Verschmolzen', 'Höchste Stufe'],
    welcome: 'Willkommen zurück! +{n} Kraft',
    orders: 'Aufträge', coins: 'Münzen', stars: 'Sterne', progress: 'Hof',
    menuSub: 'Kapitel {c}: {t}',
    keys: [['Maus ziehen', 'Verschieben, verschmelzen'], ['Klick', 'Erzeuger antippen, auswählen'], ['H', 'Feld oder Hof'], ['Esc P', 'Menü'], ['M', 'Ton'], ['N', 'Musik']],
    touch: [['Ziehen', 'Verschieben, verschmelzen'], ['Tippen', 'Erzeuger, auswählen'], ['Auftrag', 'Liefern, wenn er leuchtet'], ['☰', 'Menü']],
  },
  en: {
    title: 'Farm Story',
    items: {
      egg: ['Egg', 'Nest', 'Egg basket', 'Fried egg', 'Pancakes', 'Party cake'],
      grain: ['Seeds', 'Ear of wheat', 'Sheaf', 'Flour sack', 'Bread', 'Bread basket'],
      wood: ['Twig', 'Log', 'Bundle', 'Planks', 'Crate', 'Barrel'],
      apple: ['Blossom', 'Green apple', 'Red apple', 'Apple basket', 'Apple juice', 'Apple pie'],
    },
    gens: { egg: 'Hen house', grain: 'Wheat field', wood: 'Chopping block', apple: 'Apple tree' },
    chains: { egg: 'eggs', grain: 'grain', wood: 'wood', apple: 'apples' },
    tasks: {
      fence: 'Mend the fence', well: 'Dig out the well', hay: 'Bring in the hay', field: 'Frame the wheat field', house: 'Roof the farmhouse',
      woodpile: 'Stack the wood', cart: 'Fix the hay cart', fire: 'Build a fire pit', stores: 'Fill the stores', garden: 'Build the garden house',
      tree: 'Plant an apple tree', market: 'Set up a market stall', statue: 'Raise a statue', sheep: 'Fetch some sheep', shop: 'Open the farm shop',
    },
    story: {
      fence: 'The fence is up. The hens stay in now, mostly.',
      well: 'The old well was under the brambles. The water tastes of adventure.',
      hay: 'The hay is dry. The neighbours look jealous already.',
      field: 'The wheat field has a sturdy frame. The ravens have noticed too.',
      house: 'The farmhouse has a roof again. Work waits at the chopping block.',
      woodpile: 'Neatly stacked. The reeve nods in approval.',
      cart: 'The hay cart rolls again, only a little crooked.',
      fire: 'Stories are told by the fire, mostly this one.',
      stores: 'Barrels and sacks are full. Let winter come.',
      garden: 'The garden house stands. There is room for a tree beside it.',
      tree: 'An apple tree for the farm. The bees move in at once, and people want apples.',
      market: 'The market stall is open. The first customers haggle already.',
      statue: 'A statue of the farm knight. He looks better than in life.',
      sheep: 'Two sheep moved in. They eat the lawn right away.',
      shop: 'The farm shop is open!',
    },
    chapters: ['The overgrown farm', 'The workshop', 'Market day'],
    chapter: 'Chapter {n} of 3',
    build: 'Build', built: 'Done', needStars: '{n} more stars',
    level: 'Level\u00a0{l}\u00a0of\u00a0{m}', worth: 'Worth {v}', maxLevel: 'Top\u00a0level', sell: 'Sell +{v}', sure: 'Sure?',
    genSub: 'Tap: {i} for\u00a01\u00a0strength', bush: 'Brambles', bushSub: 'Merge something next to it and it is gone.', clear: 'Clear −{v}',
    idleName: 'Your field', idleSub: 'Tap the hen house. Drag two alike things onto each other.',
    idleSub2: 'Drag two alike things onto each other. Fill orders for stars.',
    noPower: 'Out of strength', noPowerSub: 'Next strength in {t}.', buy: '+{n} strength −{v}',
    full: 'No room on the field. Merge or sell something.', noCoins: 'Not enough coins.',
    buildFull: 'No room for the new producer. Merge or sell something first.',
    deliver: 'Deliver!', orderDone: 'Order done! +{c} coins, +{s} star', orderDone2: 'Order done! +{c} coins, +{s} stars',
    newGen: 'New on the field: {g}!', newGenBody: 'The {g} now stands on your field. From now on people also want {i}.',
    field: 'Field', farm: 'Farm',
    introTitle: 'Welcome to the farm!',
    introBody: 'The old farm is overgrown. Get it back in shape!\n\nTap the hen house or the wheat field: it costs 1 strength.\nDrag two alike things onto each other to make something better.\nThe people at the top want things: deliver them for coins and stars.\nStars build the fence, well, house and more on the farm.\n\nStrength comes back by itself, even while you are away.',
    go: 'Let’s go', ok: 'Continue',
    endTitle: 'Farm fair!', endBody: 'The farm is whole again. Everyone celebrates, the sheep too.\n\nYou turned an overgrown patch into a farm with life on it. Orders keep coming, and coins are always good.',
    endCard: 'Your farm', endStats: ['Built', 'Orders', 'Merges', 'Top level'],
    welcome: 'Welcome back! +{n} strength',
    orders: 'Orders', coins: 'Coins', stars: 'Stars', progress: 'Farm',
    menuSub: 'Chapter {c}: {t}',
    keys: [['Mouse drag', 'Move, merge'], ['Click', 'Tap producers, select'], ['H', 'Field or farm'], ['Esc P', 'Menu'], ['M', 'Sound'], ['N', 'Music']],
    touch: [['Drag', 'Move, merge'], ['Tap', 'Producers, select'], ['Order', 'Deliver when it glows'], ['☰', 'Menu']],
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
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
const itemName = (it) => T.items[it.c][it.lv - 1];
const itemKey = (it) => (it.t === 'gen' ? `gen_${it.c}` : `${it.c}_${it.lv}`);
const spritePath = (k) => `sprites/${k}.png`;

// --- images: own pixel sprites from ./sprites, HerpDerp farm and figures from ../assets/herpderp ---
const img = {};
const OWN = ['tile_a', 'tile_b', 'bush_0', 'bush_1', 'plate', 'sel', 'glint', 'spark', 'rail_h', 'rail_v', 'stake',
  ...L.CHAINS.flatMap((c) => [1, 2, 3, 4, 5, 6].map((l) => `${c}_${l}`)), ...L.CHAINS.map((c) => `gen_${c}`)];
const HD = new Set(['tex_grass', 'tex_dirt', 'pine', 'bush', 'bush2', 'rock', 'boulder', 'hedge',
  'peasant_idle1', 'peasant_idle2', 'peasant_idle3', 'peasant_idle4', 'hen_idle1', 'hen_idle2',
  'fx_levelup_0', 'fx_levelup_1', 'fx_levelup_2', 'fx_levelup_3', 'drop_dust_0', 'drop_dust_1', 'drop_dust_2', 'drop_dust_3', 'drop_dust_4',
  ...L.TASKS.flatMap((t) => [t.sprite, ...(t.anim || []), ...(t.alt || [])])]);
const loadOne = (k, src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { img[k] = im; res(); };
  im.onerror = () => res();
  im.src = src;
});
const loadAll = () => Promise.all([
  ...OWN.map((k) => loadOne(k, spritePath(k))),
  ...[...HD].map((k) => loadOne(k, `../assets/herpderp/${k}.png`)),
]);
// Foot anchors [ax, ay] in file pixels from client/assets/herpderp/manifest.json.
const ANCHOR = {
  fence: [36, 59], well: [60, 136], hay: [45, 78], pad_farm: [128, 176], house_a: [132, 222], woodpile: [39, 53],
  cart_hay: [56, 86], barrels: [44, 64], sacks: [38, 70], house_c: [131, 194], oak: [98, 210], stall: [102, 168],
  statue: [35, 103], sheep_eat1: [57, 57], sheep_eat2: [57, 57], sheep_eat3: [57, 57], sheep_eat4: [57, 57], shop: [195, 314],
  pine: [80, 236], bush: [52, 96], bush2: [52, 96], rock: [62, 92], boulder: [32, 52],
};

// --- save ---
const KEY = 'ph.hof.v1';
let S = null;
let meta = { intro: false, endSeen: false };
try {
  const m = JSON.parse(localStorage.getItem(`${KEY}.meta`) || '{}');
  if (m && typeof m === 'object') meta = { intro: m.intro === true, endSeen: m.endSeen === true };
} catch { /* first visit or a broken value */ }
function load() {
  try { S = L.restore(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S) S = L.newGame(Math.floor(Math.random() * 2 ** 31));
}
let saveT = 0;
function save() {
  saveT = 0;
  try { localStorage.setItem(KEY, JSON.stringify(S)); localStorage.setItem(`${KEY}.meta`, JSON.stringify(meta)); } catch { /* private mode */ }
}
const saveSoon = () => { saveT = 0.5; };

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
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12];
const sfx = {
  pop: () => tone(520, 760, 0.07, 'triangle', 0.07),
  pick: () => tone(400, 480, 0.04, 'triangle', 0.05),
  put: () => tone(300, 220, 0.06, 'triangle', 0.06),
  merge: (lv) => {
    const f = 392 * 2 ** (SCALE[lv] / 12);
    tone(f, f * 1.5, 0.07, 'square', 0.05); tone(f * 1.5, f * 2, 0.1, 'square', 0.04, 0.06);
  },
  rustle: () => tone(1400, 500, 0.12, 'sawtooth', 0.025),
  coin: () => { tone(988, 988, 0.05, 'square', 0.04); tone(1319, 1319, 0.12, 'square', 0.04, 0.05); },
  order: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, f, 0.12, 'square', 0.05, i * 0.09)),
  build: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
};

// --- canvas ---
const cv = $('game');
const cx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
// field: A device px per art px, board origin (device px)
let A = 1, BX = 0, BY = 0, CELL = 24;
// farm: Q device px per HerpDerp file px, scene origin (device px)
let Q = 1, FX = 0, FY = 0;
const SW = 1100, SH = 1260;
// the yard in the middle must fit the screen; the rest of the farm is reached by dragging
const CORE_W = 760, CORE_H = 900;
let camX = SW / 2, camY = 760, VP = [0, 0, 0, 0];
let view = 'field';

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  // pixel budget (X-11): the canvas never gets more than about 8.4 MP
  DPR = phoneDpr(Math.min(window.devicePixelRatio || 1, 3), W, H);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  // CSS 100vh is taller than innerHeight on phones with a URL bar; a stretched canvas puts taps off target.
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  // DOM item icons: whole device pixels per art pixel, about 32 CSS px
  const k = Math.max(1, Math.round(32 * DPR / 24));
  document.documentElement.style.setProperty('--ic', `${24 * k / DPR}px`);
  // order cards: three side by side must fit portrait, two wares and gaps without wrapping (HG-02)
  const card = Math.min(128, (W - 24) / 3) - 14;
  const ko = Math.max(1, Math.min(k, Math.floor((card - 32 - 9) / 2 * DPR / 24)));
  document.documentElement.style.setProperty('--oic', `${24 * ko / DPR}px`);
  layout();
}
function layout() {
  const bottom = $('bottom').getBoundingClientRect().top - 6;
  if (view === 'field') {
    const top = $('orders').getBoundingClientRect().bottom + 8;
    // HerpDerp v6: whole device pixels per art pixel (1.5 below 2, X-10); the board plus its 5 px rail
    const fitW = (cv.width - 8 * DPR) / (L.COLS * 24 + 10), fitH = (bottom - top) * DPR / (L.ROWS * 24 + 10);
    A = snapZoom(Math.min(fitW, fitH));
    CELL = 24 * A;
    BX = Math.round((cv.width - L.COLS * CELL) / 2);
    // a little above the middle, closer to the orders the board is played for
    BY = Math.round(top * DPR + ((bottom - top) * DPR - L.ROWS * CELL) * 0.35);
  } else {
    const top = $('topbar').getBoundingClientRect().bottom + 4;
    const fb = $('farm').getBoundingClientRect().top - 4;
    // the scene at whole device pixels per file pixel (1.5 below 2, X-10), as large as the yard fits
    const fit = Math.min(cv.width / CORE_W, (fb - top) * DPR / CORE_H);
    Q = Math.min(3, Math.max(0.5, snapZoom(fit))); // not below the old half step: the yard is reached by dragging
    VP = [0, top * DPR, cv.width, (fb - top) * DPR];
    placeCam();
  }
}
// keep the camera inside the scene (or centred when the scene is smaller than the screen)
function placeCam() {
  const [vx, vy, vw, vh] = VP;
  const hw = vw / 2 / Q, hh = vh / 2 / Q;
  camX = SW <= 2 * hw ? SW / 2 : Math.min(SW - hw, Math.max(hw, camX));
  camY = SH <= 2 * hh ? SH / 2 : Math.min(SH - hh, Math.max(hh, camY));
  FX = Math.round(vx + vw / 2 - camX * Q);
  FY = Math.round(vy + vh / 2 - camY * Q);
}
const cellXY = (i) => { const [x, y] = L.xy(i); return [BX + x * CELL, BY + y * CELL]; };
function hit(px, py) {
  const x = Math.floor((px * DPR - BX) / CELL), y = Math.floor((py * DPR - BY) / CELL);
  return x >= 0 && y >= 0 && x < L.COLS && y < L.ROWS ? L.idx(x, y) : -1;
}

// --- drawing helpers (device px) ---
function blit(key, x, y, q) {
  const im = img[key]; if (!im) return;
  cx.imageSmoothingEnabled = !Number.isInteger(q);
  cx.drawImage(im, Math.round(x), Math.round(y), Math.round(im.width * q), Math.round(im.height * q));
}
// HerpDerp sprite with its foot at (x, y)
function foot(key, x, y, q, flip = false) {
  const im = img[key]; if (!im) return;
  const a = ANCHOR[key] || [im.width / 2, im.height];
  const w = Math.round(im.width * q), h = Math.round(im.height * q);
  const x0 = Math.round(x - a[0] * q), y0 = Math.round(y - a[1] * q);
  cx.imageSmoothingEnabled = !Number.isInteger(q);
  if (flip) {
    cx.save(); cx.translate(x0 * 2 + w, 0); cx.scale(-1, 1); cx.drawImage(im, x0, y0, w, h); cx.restore();
  } else cx.drawImage(im, x0, y0, w, h);
}
function texture(key, x0, y0, x1, y1, q) {
  const im = img[key]; if (!im) return;
  const step = im.width * q;
  cx.imageSmoothingEnabled = !Number.isInteger(q);
  for (let ty = y0; ty < y1; ty += step) for (let tx = x0; tx < x1; tx += step) {
    const cw = Math.min(step, x1 - tx), ch = Math.min(step, y1 - ty);
    cx.drawImage(im, 0, 0, cw / q, ch / q, tx, ty, cw, ch);
  }
}

// --- game state on screen ---
let selected = -1, sellArm = 0, drag = null, idleT = 0, time = 0;
let fx = [], floaters = [], flights = [], pops = new Map();
let bannerT = 0, paused = true, started = false, menuOpen = false, rotated = false;
// the game waits behind a window, the menu or the rotate hint
function setPaused() {
  paused = !started || menuOpen || rotated || !$('modal').classList.contains('hidden');
  if (paused) { drag = null; pdown = null; pan = null; }
}

function banner(text, sec = 2.4) {
  const b = $('banner');
  b.textContent = text; b.classList.remove('hidden');
  bannerT = sec;
}
function spark(i, n = 1) {
  const [x, y] = cellXY(i);
  for (let k = 0; k < n; k++) fx.push({ kind: 'spark', x: x + CELL / 2, y: y + CELL / 2, t: -k * 0.08 });
}
function dust(i) {
  const [x, y] = cellXY(i);
  fx.push({ kind: 'dust', x: x + CELL / 2, y: y + CELL * 0.9, t: 0 });
}
function floater(i, text, gold = false) {
  const [x, y] = cellXY(i);
  floaters.push({ x: x + CELL / 2, y: y + CELL / 3, text, gold, t: 0 });
}

// --- actions ---
function act(fn) {
  idleT = 0;
  const r = fn();
  // a producer that had no room earlier arrives once a cell is free
  for (const i of L.placeMissingGens(S)) pops.set(i, 0);
  refresh(); saveSoon();
  return r;
}
function tapGen(i) {
  const r = act(() => L.produce(S, i));
  if (r.err === 'power') { sfx.no(); select(i, true); banner(T.noPower); return; }
  if (r.err === 'full') { sfx.no(); banner(T.full); return; }
  if (r.err) return;
  sfx.pop();
  const [fx0, fy0] = cellXY(i);
  flights.push({ to: r.to, key: itemKey(S.board[r.to]), x: fx0, y: fy0, t: 0 });
  pops.set(r.to, 0);
}
function drop(from, to) {
  const it = S.board[from];
  const r = act(() => L.move(S, from, to));
  if (r.kind === 'merge') {
    sfx.merge(r.lv);
    pops.set(to, 0);
    spark(to, 2);
    for (const j of r.cleared) dust(j);
    if (r.cleared.length) sfx.rustle();
    for (const j of r.loot) pops.set(j, 0);
    selected = to;
  } else if (r.kind === 'move' || r.kind === 'swap') {
    sfx.put();
    selected = it?.t === 'item' || it?.t === 'gen' ? to : -1;
  }
  sellArm = 0;
  refresh();
}
function deliver(k) {
  const r = act(() => L.deliver(S, k));
  if (r.err) { sfx.no(); return; }
  sfx.order(); setTimeout(sfx.coin, 300);
  for (const i of r.cells) { spark(i, 3); pops.delete(i); if (selected === i) selected = -1; }
  floater(r.cells[0], `+${r.coins}`, true);
  banner(fmt(r.stars === 1 ? T.orderDone : T.orderDone2, { c: r.coins, s: r.stars }), 1.8);
  freshOrder = k;
  refresh();
}
let freshOrder = -1;
function buildNext() {
  const r = act(() => L.build(S));
  if (r.err === 'full') { sfx.no(); banner(T.buildFull, 2.6); return; }
  if (r.err) { sfx.no(); return; }
  sfx.build();
  const t = r.task;
  for (const [x, y] of t.at) farmFx.push({ x, y, t: 0 });
  banner(T.story[t.key], 3.6);
  if (r.gen >= 0) {
    pops.set(r.gen, 0);
    const chain = t.chain;
    setTimeout(() => showModal(() => ({
      title: fmt(T.newGen, { g: T.gens[chain] }),
      body: fmt(T.newGenBody, { g: lang === 'en' ? T.gens[chain].toLowerCase() : T.gens[chain], i: T.chains[chain] }),
      ok: T.ok, art: [{ src: spritePath(`gen_${chain}`), w: 48 }],
    }), () => setView('field')), 1400);
  }
  if (r.end && !meta.endSeen) {
    meta.endSeen = true; save();
    // the farm fair: a short thanks with the farm's numbers, then orders go on
    setTimeout(() => showModal(() => ({
      title: T.endTitle, body: T.endBody, ok: T.ok,
      art: [{ src: '../assets/herpderp/sheep_eat1.png', w: 57 }, { src: '../assets/herpderp/peasant_idle1.png', w: 76 }, { src: '../assets/herpderp/sheep_eat3.png', w: 57, flip: true }],
      card: T.endCard,
      stats: [[T.endStats[0], `${L.TASKS.length}/${L.TASKS.length}`], [T.endStats[1], S.stats.orders], [T.endStats[2], S.stats.merges], [T.endStats[3], `${S.stats.best}/${L.MAXLV}`]],
    })), 2200);
  }
}
function buyPower() {
  const r = act(() => L.buyPower(S));
  if (r.err) { sfx.no(); banner(T.noCoins); return; }
  sfx.coin();
  sellArm = 0;
  refresh();
}
let farmFx = [];

// --- selection and the info bar ---
function select(i, keep = false) {
  if (!keep && selected === i) i = -1;
  selected = i; sellArm = 0;
  refreshInfo();
}
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function refreshInfo() {
  const c = selected >= 0 ? S.board[selected] : null;
  const imgEl = $('infoImg'), btn = $('infoBtn');
  btn.classList.add('hidden'); btn.onclick = null;
  if (!c) {
    imgEl.removeAttribute('src');
    $('infoName').textContent = T.idleName;
    $('infoSub').textContent = S.stats.merges < 2 ? T.idleSub : T.idleSub2;
    return;
  }
  if (c.t === 'bush') {
    imgEl.src = spritePath('bush_0');
    $('infoName').textContent = T.bush; $('infoSub').textContent = T.bushSub;
    btn.textContent = fmt(T.clear, { v: L.BUSH_PRICE }); btn.classList.remove('hidden');
    btn.onclick = () => {
      audio();
      const i = selected, r = act(() => L.clearBush(S, i));
      if (r.err) { sfx.no(); banner(T.noCoins); return; }
      sfx.rustle(); dust(i); selected = -1; refresh();
    };
    return;
  }
  imgEl.src = spritePath(itemKey(c));
  if (c.t === 'gen') {
    $('infoName').textContent = T.gens[c.c];
    L.regen(S);
    if (S.power < 1) {
      $('infoSub').textContent = fmt(T.noPowerSub, { t: mmss(L.nextPowerIn(S)) });
      btn.textContent = fmt(T.buy, { n: L.BUY_POWER, v: L.BUY_PRICE }); btn.classList.remove('hidden');
      btn.onclick = () => { audio(); buyPower(); };
    } else {
      $('infoSub').textContent = fmt(T.genSub, { i: T.items[c.c][0] });
    }
    return;
  }
  $('infoName').textContent = itemName(c);
  const sub = fmt(T.level, { l: c.lv, m: L.MAXLV });
  $('infoSub').textContent = c.lv >= L.MAXLV ? `${sub} · ${T.maxLevel}` : sub;
  btn.textContent = sellArm > 0 ? T.sure : fmt(T.sell, { v: L.itemValue(c.lv) });
  btn.classList.remove('hidden');
  btn.onclick = () => {
    audio();
    if (sellArm <= 0) { sellArm = 2.5; refreshInfo(); return; }
    const i = selected, r = act(() => L.sell(S, i));
    if (r.err) return;
    sfx.coin(); floater(i, `+${r.coins}`, true); dust(i);
    selected = -1; sellArm = 0; refresh();
  };
}

// --- orders (DOM cards) ---
function refreshOrders() {
  const box = $('orders');
  box.textContent = '';
  S.orders.forEach((o, k) => {
    const have = L.orderHave(S, o), ready = have.every(Boolean);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `order${ready ? ' ready' : ''}${k === freshOrder ? ' fresh' : ''}`;
    const row = document.createElement('span'); row.className = 'row';
    const who = document.createElement('img'); who.className = 'who'; who.alt = ''; who.src = `../assets/herpderp/portrait_${o.who}.png`;
    row.append(who);
    o.items.forEach((it, j) => {
      const w = document.createElement('span'); w.className = 'w';
      w.title = T.items[it.c][it.lv - 1];
      const im = document.createElement('img'); im.alt = w.title; im.src = spritePath(`${it.c}_${it.lv}`);
      w.append(im);
      if (have[j]) { const t = document.createElement('img'); t.className = 'tick'; t.alt = ''; t.src = spritePath('icon_check'); w.append(t); }
      row.append(w);
    });
    b.append(row);
    const rew = document.createElement('span'); rew.className = 'rew';
    rew.innerHTML = `<img src="sprites/icon_star.png" alt="">${o.stars} <img src="sprites/icon_coin.png" alt="">${o.coins}`;
    const go = document.createElement('span'); go.className = 'go'; go.textContent = T.deliver;
    b.append(rew, go);
    b.addEventListener('click', () => { audio(); if (L.orderCells(S, S.orders[k])) deliver(k); else { sfx.no(); hintOrder(k); } });
    box.append(b);
  });
  freshOrder = -1;
}
// briefly mark the items of an order that are already on the board
let hintCells = [], hintT = 0;
function hintOrder(k) {
  const o = S.orders[k];
  hintCells = [];
  for (const w of o.items) S.board.forEach((it, i) => { if (it?.t === 'item' && it.c === w.c && it.lv === w.lv) hintCells.push(i); });
  hintT = 1.2;
}

// --- farm panel ---
function refreshFarm() {
  const ch = L.chapterOf(S.done);
  $('chapterName').textContent = T.chapters[ch];
  $('chapterNum').textContent = fmt(T.chapter, { n: ch + 1 });
  const ol = $('tasks');
  ol.textContent = '';
  for (let j = ch * L.CHAPTER_SIZE; j < (ch + 1) * L.CHAPTER_SIZE; j++) {
    const t = L.TASKS[j];
    const li = document.createElement('li');
    const state = j < S.done ? 'done' : j === S.done ? 'next' : 'later';
    li.className = state;
    const ic = document.createElement('img'); ic.alt = '';
    ic.src = state === 'done' ? spritePath('icon_check') : state === 'next' ? spritePath('icon_star') : spritePath('icon_lock');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = T.tasks[t.key];
    li.append(ic, n);
    if (state === 'next') {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn';
      b.innerHTML = `${T.build} <img src="sprites/icon_star.png" alt="">${t.cost}`;
      b.disabled = S.stars < t.cost;
      if (S.stars < t.cost) b.title = fmt(T.needStars, { n: t.cost - S.stars });
      b.addEventListener('click', () => { audio(); buildNext(); });
      li.append(b);
    } else if (state === 'later') {
      const c = document.createElement('span'); c.className = 'cost';
      c.innerHTML = `<img src="sprites/icon_star.png" alt="">${t.cost}`;
      li.append(c);
    }
    ol.append(li);
  }
}

function refreshTop() {
  L.regen(S);
  $('stCoins').textContent = S.coins;
  $('stStars').textContent = S.stars;
  $('stPower').textContent = S.power;
  const ms = L.nextPowerIn(S);
  $('stPowerT').textContent = ms > 0 ? `/${L.POWER_MAX} ${mmss(ms)}` : `/${L.POWER_MAX}`;
}
function refresh() {
  refreshTop();
  refreshOrders();
  refreshInfo();
  if (view === 'farm') refreshFarm();
  menu?.refresh?.();
  // the cards may have changed height: fit the field under them again (HG-02)
  if (view === 'field' && started) layout();
}
function setView(v) {
  view = v;
  $('banner').classList.toggle('top', v === 'farm');
  $('orders').classList.toggle('hidden', v !== 'field');
  $('farm').classList.toggle('hidden', v !== 'farm');
  $('bottom').classList.toggle('farm', v === 'farm');
  $('viewImg').src = spritePath(v === 'field' ? 'icon_farm' : 'icon_field');
  $('viewLbl').textContent = v === 'field' ? T.farm : T.field;
  drag = null; pan = null;
  if (v === 'farm') {
    // look at the next building plot
    const t = L.TASKS[Math.min(S.done, L.TASKS.length - 1)];
    [camX, camY] = t.at[0]; camY -= 120;
  }
  refresh();
  layout();
}
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${T.title}`;
  bannerT = 0; $('banner').classList.add('hidden');
  setView(view);
  fillModal(); // an open window changes language too
  rot?.refresh();
}

// --- input ---
let pdown = null;
cv.addEventListener('pointerdown', (e) => {
  audio();
  if (paused) return;
  // the first finger plays, more fingers are ignored
  if (pdown || pan) return;
  if (view === 'farm') { pan = { x: e.clientX, y: e.clientY, id: e.pointerId }; cv.setPointerCapture?.(e.pointerId); return; }
  const i = hit(e.clientX, e.clientY);
  if (i < 0) { select(-1, true); return; }
  const c = S.board[i];
  pdown = { i, x: e.clientX, y: e.clientY, id: e.pointerId };
  if (c && c.t !== 'bush') {
    drag = { from: i, x: e.clientX, y: e.clientY, ox: 0, oy: 0, moved: false };
    const [x0, y0] = cellXY(i);
    drag.ox = x0 - e.clientX * DPR; drag.oy = y0 - e.clientY * DPR;
    cv.setPointerCapture?.(e.pointerId);
  }
});
let pan = null;
cv.addEventListener('pointermove', (e) => {
  if (pan && pan.id === e.pointerId) {
    camX -= (e.clientX - pan.x) * DPR / Q; camY -= (e.clientY - pan.y) * DPR / Q;
    pan.x = e.clientX; pan.y = e.clientY;
    placeCam();
    return;
  }
  if (!drag || pdown?.id !== e.pointerId) return;
  drag.x = e.clientX; drag.y = e.clientY;
  if (!drag.moved && Math.hypot(e.clientX - pdown.x, e.clientY - pdown.y) > 8) { drag.moved = true; sfx.pick(); idleT = 0; }
});
const endPointer = (e, cancel = false) => {
  if (pan?.id === e.pointerId) { pan = null; return; }
  if (!pdown || pdown.id !== e.pointerId) return;
  const i = pdown.i, d = drag;
  pdown = null; drag = null;
  if (cancel || paused) return;
  if (d?.moved) {
    const to = hit(e.clientX, e.clientY);
    if (to >= 0) drop(d.from, to);
    return;
  }
  const c = S.board[i];
  if (c?.t === 'gen') { select(i, true); tapGen(i); return; }
  select(c ? i : -1, !c);
};
cv.addEventListener('pointerup', (e) => endPointer(e));
cv.addEventListener('pointercancel', (e) => endPointer(e, true));

$('btnView').addEventListener('click', () => { audio(); setView(view === 'field' ? 'farm' : 'field'); });
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
    audio(); menu.toggle(); e.preventDefault();
  } else if (e.key === 'm' || e.key === 'M') {
    audio(); setSnd({ muted: !snd.muted }); sys.refresh();
  } else if (e.key === 'n' || e.key === 'N') {
    audio(); setSnd({ musicOn: !snd.musicOn }); sys.refresh();
  } else if (e.key === ' ' || e.key === 'Enter') {
    // the main button of an open window; elsewhere Space and Enter keep their normal job
    if (!menuOpen && !rotated && !$('modal').classList.contains('hidden')) { e.preventDefault(); $('modalOk').click(); }
  } else if ((e.key === 'h' || e.key === 'H') && !paused) {
    setView(view === 'field' ? 'farm' : 'field');
  }
});

// --- windows (welcome, new producer, farm fair): one shared window, filled by a function so it can be
// filled again when the language changes ---
let modalOk = null, modalFill = null;
function fillModal() {
  if (!modalFill || $('modal').classList.contains('hidden')) return;
  const m = modalFill();
  $('modalTitle').textContent = m.title;
  $('modalBody').textContent = m.body;
  $('modalOk').textContent = m.ok;
  const art = $('modalArt');
  art.textContent = '';
  for (const a of m.art || []) {
    const im = new Image(); im.alt = ''; im.src = a.src;
    if (a.w) im.style.width = `${a.w}px`;
    if (a.flip) im.className = 'flip';
    art.append(im);
  }
  const card = $('modalStats');
  card.textContent = '';
  card.classList.toggle('hidden', !m.stats);
  if (m.stats) {
    const h = document.createElement('h3'); h.textContent = m.card || ''; card.append(h);
    for (const [k, v] of m.stats) {
      const row = document.createElement('div'); row.className = 'row';
      const a = document.createElement('span'); a.textContent = k;
      const b = document.createElement('b'); b.textContent = v;
      row.append(a, b); card.append(row);
    }
  }
}
function showModal(fill, fn) {
  modalFill = fill; modalOk = fn;
  // no focused button behind the window: Space and Enter belong to the window's main button
  document.activeElement?.blur?.();
  $('modal').classList.remove('hidden');
  fillModal();
  setPaused();
}
$('modalOk').addEventListener('click', () => {
  audio();
  $('modal').classList.add('hidden');
  setPaused();
  const fn = modalOk; modalOk = null; modalFill = null;
  fn?.();
});

// --- shared Puddlehold menu and system buttons ---
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });
const menu = mountMenu(document.body, {
  lang: () => lang, setLang,
  group: () => false,
  title: () => T.title,
  subtitle: () => { const c = L.chapterOf(S.done); return fmt(T.menuSub, { c: c + 1, t: T.chapters[c] }); },
  stats: () => [[T.orders, S.stats.orders], [T.coins, S.coins], [T.stars, S.stars], [T.progress, `${S.done}/${L.TASKS.length}`]],
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => { setSnd({ muted: !snd.muted }); sys.refresh(); } },
  keys: () => T.keys,
  touch: () => T.touch,
  // no rounds here, so no red button (X-04); the way out is the fixed "Alle Spiele" link
  leave: () => ({}),
  allGames: true, scores: false,
  onOpen: () => { menuOpen = true; setPaused(); save(); },
  onClose: () => { menuOpen = false; setPaused(); },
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
  if (document.hidden) save();
  else if (started) { const n = L.regen(S); if (n > 0) banner(fmt(T.welcome, { n })); refresh(); }
});
window.addEventListener('pagehide', save);

// --- drawing: field ---
function drawField(dt) {
  // grass all around, the painted HerpDerp texture at whole device px per file px
  texture('tex_grass', 0, 0, cv.width, cv.height, Math.max(1, Math.round(A / 2)));
  cx.imageSmoothingEnabled = false;
  // rail around the board
  const rh = img.rail_h, rv = img.rail_v, t = 5 * A, bw = L.COLS * CELL, bh = L.ROWS * CELL;
  if (rh && rv) {
    for (let x = -t; x < bw + t; x += 8 * A) {
      const w = Math.min(8 * A, bw + t - x);
      cx.drawImage(rh, 0, 0, w / A, 5, BX + x, BY - t, w, t);
      cx.drawImage(rh, 0, 0, w / A, 5, BX + x, BY + bh, w, t);
    }
    for (let y = 0; y < bh; y += 8 * A) {
      const h = Math.min(8 * A, bh - y);
      cx.drawImage(rv, 0, 0, 5, h / A, BX - t, BY + y, t, h);
      cx.drawImage(rv, 0, 0, 5, h / A, BX + bw, BY + y, t, h);
    }
  }
  const pair = idleT > 6 && !drag ? L.findPair(S) : null;
  for (let i = 0; i < L.CELLS; i++) {
    const [x, y] = cellXY(i), [gx, gy] = L.xy(i), c = S.board[i];
    if (c?.t === 'bush') { blit(`bush_${(gx * 3 + gy) % 2}`, x, y, A); continue; }
    blit((gx + gy) % 2 ? 'tile_b' : 'tile_a', x, y, A);
    if (!c || (drag?.moved && drag.from === i) || flights.some((f) => f.to === i)) continue;
    let hop = 0;
    if (pops.has(i)) {
      const p = pops.get(i) + dt; pops.set(i, p);
      hop = p < 0.3 ? Math.round(Math.sin(p / 0.3 * Math.PI) * 3) * A : 0;
      if (p >= 0.3) pops.delete(i);
    }
    if (pair && pair.includes(i)) hop = Math.floor(time * 4) % 2 ? A : 0;
    if (c.t === 'gen') {
      blit('plate', x, y, A);
      // producers bob a little while there is strength to spend
      if (S.power > 0 && !hop) hop = Math.floor(time * 2 + i) % 2 ? A : 0;
    }
    blit(itemKey(c), x, y - hop, A);
  }
  // order hint and selection
  if (hintT > 0) { hintT -= dt; if (Math.floor(hintT * 6) % 2) for (const i of hintCells) { const [x, y] = cellXY(i); blit('sel', x, y, A); } }
  if (selected >= 0 && !drag?.moved) { const [x, y] = cellXY(selected); blit('sel', x, y, A); }
  if (pair) for (const i of pair) {
    const [x, y] = cellXY(i);
    if (Math.floor(time * 3) % 2) blit('glint', x + CELL - 9 * A, y, A);
  }
  // items flying from a producer to their cell
  for (const f of flights) {
    f.t += dt;
    const k = Math.min(1, f.t / 0.18), [tx, ty] = cellXY(f.to);
    const x = f.x + (tx - f.x) * k, y = f.y + (ty - f.y) * k - Math.sin(k * Math.PI) * CELL * 0.4;
    blit(f.key, Math.round(x / A) * A, Math.round(y / A) * A, A);
  }
  flights = flights.filter((f) => f.t < 0.18);
  // the dragged item follows the finger, lifted a little
  if (drag?.moved) {
    const c = S.board[drag.from];
    if (c) {
      const to = hit(drag.x, drag.y);
      if (to >= 0 && to !== drag.from && L.canMerge(c, S.board[to])) { const [x, y] = cellXY(to); blit('sel', x, y, A); }
      const x = Math.round((drag.x * DPR + drag.ox) / A) * A, y = Math.round((drag.y * DPR + drag.oy - 6 * A) / A) * A;
      if (c.t === 'gen') blit('plate', x, y, A);
      blit(itemKey(c), x, y, A);
    }
  }
  drawFx(dt);
}
function drawFx(dt) {
  for (const f of fx) {
    f.t += dt;
    if (f.t < 0) continue;
    // effects about one cell wide, at whole (or half) device px per file px
    const fit = (im) => { const k = CELL / im.width; return k >= 1 ? Math.floor(k) : 0.5; };
    if (f.kind === 'spark') {
      const i = Math.min(3, Math.floor(f.t / 0.07)), im = img[`fx_levelup_${i}`];
      if (!im) continue;
      cx.globalAlpha = Math.max(0, 1 - f.t / 0.32);
      const q = fit(img.fx_levelup_0);
      blit(`fx_levelup_${i}`, f.x - im.width * q / 2, f.y - im.height * q / 2, q);
    } else {
      const i = Math.min(4, Math.floor(f.t / 0.06)), im = img[`drop_dust_${i}`];
      if (!im) continue;
      cx.globalAlpha = Math.max(0, 1 - f.t / 0.3);
      const q = fit(img.drop_dust_0);
      blit(`drop_dust_${i}`, f.x - im.width * q / 2, f.y - im.height * q, q);
    }
  }
  cx.globalAlpha = 1;
  fx = fx.filter((f) => f.t < 0.34);
  // floating numbers in the readable sans face
  cx.textAlign = 'center';
  for (const f of floaters) {
    f.t += dt;
    const px = 2 * 56 / 3 * DPR;
    cx.font = `700 ${Math.round((px) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    cx.globalAlpha = Math.max(0, 1 - f.t / 1.1);
    const y = f.y - f.t * 40 * DPR;
    cx.lineWidth = 3 * DPR; cx.strokeStyle = '#2b1a0e';
    cx.strokeText(f.text, f.x, y);
    cx.fillStyle = f.gold ? '#ffd43a' : '#fff6dc';
    cx.fillText(f.text, f.x, y);
  }
  cx.globalAlpha = 1;
  floaters = floaters.filter((f) => f.t < 1.1);
}

// --- drawing: farm ---
// fixed decor around the yard: [sprite, x, foot y, flip]
const DECOR = [
  ['pine', 40, 300], ['pine', 1060, 290], ['pine', 980, 230, true], ['bush', 700, 260], ['bush2', 380, 250],
  ['rock', 1040, 700], ['bush', 30, 980], ['bush2', 1070, 1000, true], ['boulder', 720, 1000], ['pine', 120, 250, true],
];
function drawFarm(dt) {
  texture('tex_grass', 0, 0, cv.width, cv.height, Math.max(1, Q));
  // dirt path from the gate up to the yard
  const px = (x) => FX + x * Q, py = (y) => FY + y * Q;
  const path = (x0, y0, x1, y1) => texture('tex_dirt', Math.round(px(x0)), Math.round(py(y0)), Math.round(px(x1)), Math.round(py(y1)), Q);
  path(500, 520, 620, SH);
  path(140, 520, 980, 620);
  const list = [];
  for (const d of DECOR) list.push({ key: d[0], x: d[1], y: d[2], flip: !!d[3] });
  L.TASKS.forEach((t, j) => {
    t.at.forEach(([x, y], k) => {
      if (j < S.done) {
        let key = t.alt ? t.alt[k % t.alt.length] : t.sprite;
        if (t.anim) key = t.anim[Math.floor(time * (t.key === 'fire' ? 10 : 4) + k * 2) % t.anim.length];
        list.push({ key, x, y, flip: t.key === 'sheep' && k === 1 });
      } else if (k === 0 && L.chapterOf(j) === L.chapterOf(S.done)) {
        // plots of this chapter's open tasks
        list.push({ key: 'stake', x, y, own: true, next: j === S.done });
      }
    });
  });
  // the farmer and two hens, always there
  list.push({ key: `peasant_idle${1 + Math.floor(time * 4) % 4}`, x: 640, y: 760, foot: [38, 70] });
  list.push({ key: `hen_idle${1 + Math.floor(time * 3) % 2}`, x: 420 + Math.round(Math.sin(time * 0.4) * 40), y: 1000, foot: [25, 51], flip: Math.cos(time * 0.4) < 0 });
  list.push({ key: `hen_idle${1 + Math.floor(time * 3 + 1) % 2}`, x: 700 + Math.round(Math.sin(time * 0.3 + 2) * 50), y: 1040, foot: [25, 51], flip: Math.cos(time * 0.3 + 2) < 0 });
  list.sort((a, b) => a.y - b.y);
  for (const o of list) {
    if (o.own) {
      const im = img[o.key]; if (!im) continue;
      // building plots: the stake at twice the file size so it reads at the farm's scale
      const q = Q * 2, hop = o.next && Math.floor(time * 2) % 2 ? 2 * q : 0;
      blit(o.key, px(o.x) - im.width * q / 2, py(o.y) - im.height * q - hop, q);
      if (o.next && Math.floor(time * 3) % 2) blit('glint', px(o.x) + 6 * q, py(o.y) - im.height * q - 10 * q, q * 2);
      continue;
    }
    if (o.foot) ANCHOR[o.key] = o.foot;
    foot(o.key, px(o.x), py(o.y), Q, o.flip);
  }
  // build puffs
  for (const f of farmFx) {
    f.t += dt;
    const i = Math.min(4, Math.floor(f.t / 0.08));
    cx.globalAlpha = Math.max(0, 1 - f.t / 0.5);
    foot(`drop_dust_${i}`, px(f.x), py(f.y) + 10 * Q, Q);
    const s = Math.min(3, Math.floor(f.t / 0.1));
    foot(`fx_levelup_${s}`, px(f.x), py(f.y), Q);
  }
  cx.globalAlpha = 1;
  farmFx = farmFx.filter((f) => f.t < 0.5);
}

// --- loop ---
let last = performance.now(), topT = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  time += dt;
  if (!paused) idleT += dt;
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
  if (sellArm > 0) { sellArm -= dt; if (sellArm <= 0) refreshInfo(); }
  if (saveT > 0) { saveT -= dt; if (saveT <= 0) save(); }
  topT -= dt;
  if (topT <= 0) {
    topT = 0.5;
    const p = S.power;
    refreshTop();
    if (S.power !== p) refreshInfo();
  }
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.fillStyle = '#1d2a12';
  cx.fillRect(0, 0, cv.width, cv.height);
  if (view === 'field') drawField(paused ? 0 : dt); else drawFarm(paused ? 0 : dt);
  requestAnimationFrame(frame);
}

// Test hook for Playwright checks, only on a local copy (X-20).
if (testHooks()) window.__hof = {
  get s() { return S; }, L, get paused() { return paused; }, get A() { return A; }, get Q() { return Q; }, get DPR() { return DPR; }, get BY() { return BY; }, get BX() { return BX; }, get CELL() { return CELL; }, get cv() { return cv; },
  get rotated() { return rotated; }, get modal() { return !$('modal').classList.contains('hidden'); },
  tap: (i) => tapGen(i), drop: (a, b) => drop(a, b), deliver: (k) => deliver(k), build: () => buildNext(),
  view: (v) => setView(v), cell: (i) => { const [x, y] = cellXY(i); return [(x + CELL / 2) / DPR, (y + CELL / 2) / DPR]; },
  give: (patch) => { Object.assign(S, patch); refresh(); },
  reset: () => { S = L.newGame(7); selected = -1; refresh(); },
};

// held sideways the farm is too small: a hint covers it and the game waits (X-09)
const rot = rotateHint({ lang: () => lang, onChange: (on) => { rotated = on; setPaused(); } });
load();
const back = L.regen(S);
applyLang();
window.addEventListener('resize', () => { resize(); });
// order cards change height with the font and the language: fit the field again
if (typeof ResizeObserver === 'function') {
  const ro = new ResizeObserver(() => { if (started && view === 'field') layout(); });
  ro.observe($('orders')); ro.observe($('bottom'));
}
await Promise.all([loadAll(), document.fonts.load("18.667px 'Jersey 10'").catch(() => {})]);
resize();
started = true;
if (!meta.intro) {
  showModal(() => ({
    title: T.introTitle, body: T.introBody, ok: T.go,
    art: [{ src: '../assets/herpderp/peasant_idle1.png', w: 76 }, { src: '../assets/herpderp/hen_idle1.png', w: 50 }],
  }), () => { meta.intro = true; save(); });
} else {
  setPaused();
  if (back > 0) banner(fmt(T.welcome, { n: back }));
}
requestAnimationFrame(frame);
