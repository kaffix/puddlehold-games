// Rucksack-Rumpel: pack a backpack in the shop, then it fights another player's build on its own.
// Opponents are ghosts: bots that shopped like a player, your own earlier builds, or codes from friends.
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Lounge } from '../js/lounge.js';
import { phoneDpr, snapZoom, rotateHint, testHooks, DEVICE_ONLY } from '../js/phone.js';
import { ITEMS, TEXT, MAX_LVL, statsOf, shapeCells, shapeSize } from './items.js';
import * as S from './sim.js';

const EMBED = globalThis.RUMPEL_EMBED || null;
const OWN = /^(item_|heart|star$|coin$|trophy$|shield$|poison$|slot_|pack|buckle|card$)/;
const src = (k) => (EMBED ? EMBED.sprites[k] : OWN.test(k) ? `sprites/${k}.png` : `../assets/herpderp/${k}.png`);

const FOE_HEROES = S.HEROES.filter((h) => h !== 'peasant');
const FX_USED = ['fx_hit', 'fx_smash', 'fx_corrosiveFog', 'fx_heal'];
const FOE_NAMES = ['Gundula', 'Ritter Knurz', 'Hinz', 'Kunz', 'Frau Holle', 'Bruder Gieß', 'Grimbart', 'Lisl', 'Schorsch', 'Pfützen-Paul', 'Hedwig', 'Klaus vom Acker', 'Muffel', 'Rosi', 'Eberhard', 'Wanda'];
// Storage keys carry a version; the unversioned ones of the first release are read once and then dropped (RR-13).
const KEY_RUN = 'ph.rumpel.v2.run', KEY_GHOSTS = 'ph.rumpel.v2.ghosts', KEY_BEST = 'ph.rumpel.v2.best', KEY_LANG = 'ph.lang';
const OLD_KEYS = { [KEY_RUN]: 'ph.rumpel.run', [KEY_GHOSTS]: 'ph.rumpel.ghosts', [KEY_BEST]: 'ph.rumpel.best' };

// ---------- i18n ----------
const STR = {
  de: {
    round: 'Runde', wins: 'Siege', lives: 'Leben', gold: 'Gold', fight: 'Kämpfen!', reroll: 'Neu würfeln', bench: 'Ablage',
    next: 'Gegner', ghost: 'Geist', ghostOf: 'Geist von {n}', parts: '{n} Teile', look: 'ansehen', loading: 'Lädt …', loadFail: 'Die Bilder konnten nicht geladen werden.', reload: 'Neu laden',
    dmgS: 'Schaden {v}/s', poisonS: 'Gift {v}/s', blockS: 'Block {v}/s', healS: 'Heilung {v}/s',
    hint: 'Zieh Krempel aus dem Laden in den Rucksack. Tippen zeigt Infos, nochmal tippen dreht. Nachbarn verstärken sich.',
    buy: 'Kaufen', sell: 'Verkaufen', rotate: 'Drehen', toBag: 'Einpacken', noRoom: 'Kein Platz.', noGold: 'Zu wenig Gold.',
    benchFull: 'Ablage voll.',
    win: 'Sieg!', lose: 'Niederlage', draw: 'Unentschieden', cont: 'Weiter', fatigue: 'Erschöpfung!',
    dodge: 'Ausgewichen!', stun: 'Betäubt!', revive: 'Ablass!', blocked: 'geblockt',
    title: 'Rucksack-Rumpel', play: 'Los geht’s', resume: 'Weiterspielen', newRun: 'Neuer Lauf', addGhost: 'Geist einfügen', allGames: 'Alle Spiele',
    rules: ['Kauf Krempel und pack ihn in den Rucksack.', 'Zwei gleiche Teile verschmelzen zu einem der nächsten Stufe.', 'Der Rucksack kämpft von allein gegen die Aufstellung eines anderen Spielers.', `${S.WIN_GOAL} Siege machen dich zum Rumpelkönig, nach ${S.LIVES} Niederlagen ist Schluss.`],
    best: 'Bestes Ergebnis', king: 'Rumpelkönig!', over: 'Lauf vorbei', share: 'Deine Aufstellung als Code. Wer ihn einfügt, kämpft gegen dich.',
    copy: 'Kopieren', copied: 'Kopiert', paste: 'Code einfügen (RR1...)', add: 'Hinzufügen', back: 'Zurück', added: 'Geist gespeichert. Er kämpft in jedem Lauf in Runde {r} gegen dich.', bad: 'Code ungültig.',
    ghostName: 'Name (freiwillig)', saved: 'Gespeicherte Geister', none: 'Noch keine Geister gespeichert.', del: 'Löschen', roundN: 'Runde {r}',
    you: 'Du', youEarlier: 'Du (früher)', speed: 'Tempo', skip: 'Überspringen', sold: 'Verkauft: {n} (+{g})', undo: 'Rückgängig',
    every: 'alle {s} s', dmg: 'Schaden {v}', block: 'Block {v}', heal: 'Heilt {v}', poison: 'Gift +{v}', stunS: 'betäubt {v} s',
    cleanse: 'wäscht {v} Gift ab', maxHp: '+{v} Leben', dodgeP: '{v} % Ausweichen', reviveS: 'rettet einmal, Block {v}',
    lowHeal: 'heilt einmal {v} %', adjSpeed: 'Nachbarn +{v} % Tempo', adjDmg: 'Nachbar-Waffen +{v} Schaden', adjMul: 'Nachbarn +{v} % Block/Heilung',
    goldR: '+{v} Gold je Runde', merge: 'Zwei gleiche zusammenlegen: Stufe hoch.',
    giveUp: 'Aufgeben', giveUpHint: 'Der Lauf endet hier. Deine Siege zählen, Bestwert und Geister bleiben.', keyDrag: 'Krempel verschieben', keyTap: 'Infos, nochmal: drehen',
    keyR: 'Drehen beim Ziehen', key2: 'Drehen beim Ziehen', menu: 'Menü', dragK: 'Ziehen', tapK: 'Tippen', finger: '2. Finger',
    keyM: 'Ton', keyN: 'Musik',
  },
  en: {
    round: 'Round', wins: 'Wins', lives: 'Lives', gold: 'Gold', fight: 'Fight!', reroll: 'Reroll', bench: 'Storage',
    next: 'Opponent', ghost: 'Ghost', ghostOf: 'Ghost of {n}', parts: '{n} items', look: 'view', loading: 'Loading …', loadFail: 'The pictures could not be loaded.', reload: 'Reload',
    dmgS: 'Damage {v}/s', poisonS: 'Poison {v}/s', blockS: 'Block {v}/s', healS: 'Healing {v}/s',
    hint: 'Drag junk from the shop into the backpack. Tap for info, tap again to rotate. Neighbours boost each other.',
    buy: 'Buy', sell: 'Sell', rotate: 'Rotate', toBag: 'Pack', noRoom: 'No room.', noGold: 'Not enough gold.',
    benchFull: 'Storage full.',
    win: 'Victory!', lose: 'Defeat', draw: 'Draw', cont: 'Continue', fatigue: 'Exhaustion!',
    dodge: 'Dodged!', stun: 'Stunned!', revive: 'Forgiven!', blocked: 'blocked',
    title: 'Backpack Rumble', play: 'Let’s go', resume: 'Continue', newRun: 'New run', addGhost: 'Add ghost', allGames: 'All games',
    rules: ['Buy junk and pack it into your backpack.', 'Two equal items merge into one of the next level.', 'The backpack fights another player\'s build on its own.', `${S.WIN_GOAL} wins make you Rumble King, ${S.LIVES} defeats end the run.`],
    best: 'Best result', king: 'Rumble King!', over: 'Run over', share: 'Your build as a code. Whoever adds it fights against you.',
    copy: 'Copy', copied: 'Copied', paste: 'Paste code (RR1...)', add: 'Add', back: 'Back', added: 'Ghost saved. It fights you in round {r} of every run.', bad: 'Invalid code.',
    ghostName: 'Name (optional)', saved: 'Saved ghosts', none: 'No ghosts saved yet.', del: 'Delete', roundN: 'Round {r}',
    you: 'You', youEarlier: 'You (earlier)', speed: 'Speed', skip: 'Skip', sold: 'Sold: {n} (+{g})', undo: 'Undo',
    every: 'every {s} s', dmg: 'Damage {v}', block: 'Block {v}', heal: 'Heals {v}', poison: 'Poison +{v}', stunS: 'stuns {v} s',
    cleanse: 'washes off {v} poison', maxHp: '+{v} health', dodgeP: '{v} % dodge', reviveS: 'saves once, block {v}',
    lowHeal: 'heals {v} % once', adjSpeed: 'neighbours +{v} % speed', adjDmg: 'neighbour weapons +{v} damage', adjMul: 'neighbours +{v} % block/heal',
    goldR: '+{v} gold per round', merge: 'Put two equal ones together: level up.',
    giveUp: 'Give up', giveUpHint: 'The run ends here. Your wins count, best result and ghosts stay.', keyDrag: 'Move junk', keyTap: 'Info, again: rotate',
    keyR: 'Rotate while dragging', key2: 'Rotate while dragging', menu: 'Menu', dragK: 'Drag', tapK: 'Tap', finger: '2nd finger',
    keyM: 'Sound', keyN: 'Music',
  },
};
// saved choice first, else the browser's language (German or English)
let lang = (() => {
  try { const v = localStorage.getItem(KEY_LANG); if (v === 'de' || v === 'en') return v; } catch { /* storage blocked */ }
  return String(navigator.language || 'de').toLowerCase().startsWith('de') ? 'de' : 'en';
})();
function applyLang() {
  document.documentElement.lang = lang;
  document.title = `Puddlehold: ${t('title')}`;
}
const t = (k, vars = {}) => String(STR[lang][k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars[v]);
const nameOf = (id) => TEXT[lang][id][0];
const descOf = (id) => TEXT[lang][id][1];
const num = (v) => (lang === 'de' ? String(v).replace('.', ',') : String(v));

// ---------- storage ----------
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be unavailable */ } };
// a versioned key, falling back once to the old unversioned one
const loadV = (k, d) => load(k, null) ?? load(OLD_KEYS[k], d) ?? d;
const drop = (k) => { try { localStorage.removeItem(k); if (OLD_KEYS[k]) localStorage.removeItem(OLD_KEYS[k]); } catch { /* ignore */ } };
const loadGhosts = () => S.cleanGhosts(loadV(KEY_GHOSTS, []));
const loadBest = () => {
  const b = loadV(KEY_BEST, null);
  return b && Number.isInteger(b.wins) && b.wins >= 0 && Number.isInteger(b.rounds) && b.rounds >= 0 ? { wins: b.wins, rounds: b.rounds } : { wins: 0, rounds: 0 };
};
function loadRun() {
  const raw = loadV(KEY_RUN, null);
  const r = S.cleanRun(raw);
  if (!r && raw) drop(KEY_RUN); // broken save: start fresh
  return r;
}
// ---------- sound: shared ph.audio settings, Survivor's lounge music, small synth blips ----------
const prefs = () => load('ph.audio', {}) || {};
const P0 = prefs();
const snd = {
  muted: !!P0.muted, musicOn: P0.musicOn !== false,
  master: typeof P0.master === 'number' ? P0.master : 0.8, music: typeof P0.music === 'number' ? P0.music : 0.5, sfx: typeof P0.sfx === 'number' ? P0.sfx : 0.8,
};
let ac = null, sfxBus = null, musicBus = null, lounge = null, sys = null;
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
function setSnd(patch) { Object.assign(snd, patch); save('ph.audio', { ...prefs(), ...patch }); applyAudio(); sys?.refresh(); }
function tone(f0, f1, dur, type = 'square', vol = 0.06, delay = 0) {
  if (!ac) return;
  const at = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(sfxBus); o.start(at); o.stop(at + dur);
}
// At battle speed x4 many events land in one frame: one sound per kind and gap is enough.
const lastAt = {};
function once(kind, gap = 0.07) {
  if (!ac || ac.currentTime - (lastAt[kind] ?? -1) < gap) return false;
  lastAt[kind] = ac.currentTime;
  return true;
}
const sfx = {
  pick: () => tone(420, 640, 0.06, 'triangle', 0.06),
  place: () => tone(240, 150, 0.08, 'triangle', 0.09),
  buy: () => { tone(988, 988, 0.05, 'square', 0.035); tone(1319, 1319, 0.12, 'square', 0.035, 0.05); tone(240, 150, 0.08, 'triangle', 0.08, 0.05); },
  merge: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.01, 0.09, 'square', 0.045, i * 0.06)),
  sell: () => { tone(1319, 1319, 0.05, 'square', 0.035); tone(988, 988, 0.1, 'square', 0.035, 0.05); },
  rotate: () => tone(560, 760, 0.05, 'triangle', 0.06),
  reroll: () => [0, 0.05, 0.1].forEach((d) => tone(260 + Math.random() * 260, 180, 0.04, 'square', 0.035, d)),
  no: () => tone(200, 140, 0.12, 'square', 0.05),
  fight: () => { tone(392, 392, 0.1, 'sawtooth', 0.035); tone(523, 523, 0.22, 'sawtooth', 0.04, 0.11); },
  throw: () => once('throw') && tone(820, 300, 0.09, 'triangle', 0.035),
  hit: (big) => once('hit') && (big ? tone(130, 45, 0.16, 'sawtooth', 0.07) : tone(170 + Math.random() * 90, 60, 0.08, 'square', 0.05)),
  blocked: () => once('blocked') && tone(1250, 950, 0.05, 'square', 0.03),
  dodge: () => once('dodge') && tone(500, 1400, 0.08, 'triangle', 0.04),
  poison: () => once('poison', 0.12) && tone(300, 520, 0.07, 'sine', 0.06),
  heal: () => once('heal') && tone(660, 990, 0.12, 'sine', 0.06),
  block: () => once('block') && tone(520, 640, 0.05, 'triangle', 0.04),
  stun: () => once('stun') && [1568, 1319, 1568].forEach((f, i) => tone(f, f, 0.05, 'square', 0.025, i * 0.06)),
  revive: () => [392, 523, 659, 784].forEach((f, i) => tone(f, f, 0.1, 'triangle', 0.06, i * 0.07)),
  fatigue: () => once('fatigue', 0.25) && tone(110, 70, 0.22, 'sawtooth', 0.05),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.14, 'square', 0.05, i * 0.08)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.2, 'triangle', 0.06, i * 0.16)),
  draw: () => [440, 392, 440].forEach((f, i) => tone(f, f, 0.14, 'triangle', 0.05, i * 0.12)),
  king: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.16, 'square', 0.05, i * 0.1)),
};
// iOS lets audio start only inside a user gesture; pointerup counts there for touches.
for (const ev of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(ev, audio, { capture: true, passive: true });
document.addEventListener('visibilitychange', applyAudio);

// ---------- images ----------
const imgs = {};
function img(k) {
  if (!imgs[k]) { imgs[k] = new Image(); imgs[k].src = src(k); }
  return imgs[k];
}
let META = null;
async function loadMeta() {
  if (EMBED) return EMBED.meta;
  const r = await fetch('sprites/sprites.json');
  if (!r.ok) throw new Error('sprites.json ' + r.status);
  return r.json();
}
// Figures load on demand (RR-15): yours at start, the opponent's as soon as the round has one.
const heroLoads = {};
const heroKeys = (h) => Object.values((META.heroes[h] || {})).flatMap((a) => a.map((f) => f[0]));
const decoded = (k) => img(k).decode().then(() => true, () => { delete imgs[k]; return false; });
function loadHero(h) {
  if (!META.heroes[h]) return Promise.resolve(false);
  heroLoads[h] ||= Promise.all(heroKeys(h).map(decoded)).then((r) => { const ok = r.every(Boolean); if (!ok) delete heroLoads[h]; return ok; });
  return heroLoads[h];
}
const fxLoad = () => Promise.all(FX_USED.flatMap((f) => (META.fx[f] || []).map((fr) => decoded(fr[0])))).then((r) => r.every(Boolean));
const heroReady = (h) => !!META.heroes[h] && heroKeys(h).every((k) => imgs[k]?.complete && imgs[k].naturalWidth);

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let CELL = 52, BSLOT = 44, CARD = 70;
function layout() {
  const bw = run ? run.bag.w : 6, bh = run ? run.bag.h : 4;
  const w = Math.min(window.innerWidth, 440) - 16 - 32 - 8;
  const h = window.innerHeight - 410;
  CELL = Math.max(34, Math.min(72, Math.floor(w / bw), Math.floor(h / bh)));
  document.documentElement.style.setProperty('--cell', CELL + 'px');
  const bench = Math.min(Math.floor(CELL * 0.82), Math.floor((Math.min(window.innerWidth, 440) - 16 - 60) / S.BENCH) - 3);
  document.documentElement.style.setProperty('--bslot', bench + 'px');
  BSLOT = bench;
  CARD = Math.min(80, Math.floor((Math.min(window.innerWidth, 440) - 16 - 4 * 6) / S.SHOP_SIZE));
  document.documentElement.style.setProperty('--card', CARD + 'px');
}

// ---------- run state ----------
let run = null;
let sel = null; // { from: 'bag'|'bench'|'shop', key }
let msg = '';
let lastSale = null; // the item just sold, so a slip of the finger can be taken back (RR-10)

function newRun() {
  const seed = (Math.random() * 2 ** 32) >>> 0;
  run = { id: seed.toString(36), seed, round: 0, lives: S.LIVES, wins: 0, gold: 0, rerolls: 0, uid: 1,
    bag: { ...S.bagSize(1), items: [] }, bench: [], shop: [], foe: null, phase: 'shop' };
  nextRound();
}

function nextRound() {
  run.round++;
  Object.assign(run.bag, S.bagSize(run.round));
  layout();
  run.gold += S.roundGold(run.round, run.bag);
  run.rerolls = 0;
  run.shop = S.rollShop(run.round, S.rng(S.hash(run.seed, run.round, 0)));
  run.foe = pickFoe();
  loadHero(run.foe.hero);
  run.phase = 'shop';
  sel = null;
  msg = '';
  lastSale = null;
  persist();
}

function pickFoe() {
  const r = run.round;
  const ghosts = loadGhosts().filter((g) => g.round === r && g.runId !== run.id);
  const rand = S.rng(S.hash(run.seed, 'foe', r));
  // a friend's code always shows up in its round; your own earlier builds only now and then (RR-14)
  const friends = ghosts.filter(S.isImported);
  const pool = friends.length ? friends : ghosts;
  if (pool.length && (friends.length || rand() < 0.5)) {
    const g = pool[Math.floor(rand() * pool.length)];
    return { name: g.name || t('ghost'), hero: g.hero, bag: g.bag, ghost: true };
  }
  const seed = S.hash(run.seed, 'bot', r);
  const style = S.STYLE_NAMES[seed % S.STYLE_NAMES.length];
  return { name: FOE_NAMES[seed % FOE_NAMES.length], hero: FOE_HEROES[(seed >>> 8) % FOE_HEROES.length], bag: S.botBag(r, seed, style), ghost: false };
}

function persist() { save(KEY_RUN, run); }

function saveOwnGhost() {
  const list = loadGhosts().filter((g) => !(g.runId === run.id && g.round === run.round));
  list.push({ name: t('youEarlier'), hero: 'peasant', round: run.round, runId: run.id, bag: JSON.parse(JSON.stringify(run.bag)) });
  save(KEY_GHOSTS, list);
}

// ---------- HUD ----------
function renderTop() {
  const bar = $('rtop');
  // Room is short on a phone (the music and menu buttons sit on the right): first the hearts shrink to
  // one heart and a number, then the word "Round" to its first letter (the full word stays as the tooltip).
  const paint = (label, compact) => {
    bar.innerHTML = `<span class="tb" title="${esc(t('round'))}"><span class="long">${esc(label)}</span><b>${run.round}</b></span>`
      + `<span class="tb hearts" title="${esc(t('lives'))}">${compact ? `${icon('heart')}<b>${run.lives}</b>` : heartsHtml()}</span>`
      + `<span class="tb">${icon('trophy')}<b>${run.wins}</b>/${S.WIN_GOAL}</span>`
      + `<span class="tb">${icon('coin')}<b>${run.gold}</b></span>`;
    return bar.scrollWidth <= bar.clientWidth + 1;
  };
  const word = t('round');
  if (!paint(word, false) && !paint(word, true)) paint(word.charAt(0), true);
}
// HUD icons are 12x12 pixel art, always shown at 2x (or 1x for the small level stars)
const icon = (k, cls = 'ic') => `<img class="${cls}" src="${src(k)}" alt="">`;
function heartsHtml() {
  return Array.from({ length: S.LIVES }, (_, i) => icon(i < run.lives ? 'heart' : 'heart_empty')).join('');
}

// ---------- pixel-exact sizes ----------
// Sprites are only scaled by whole steps of device pixels (x1, x2, x3 or 1/2, 1/3), so nothing blurs.
const DPR = () => window.devicePixelRatio || 1;
const snap = (v) => Math.round(v * DPR()) / DPR();
function fit(key, bw, bh) {
  const im = img(key);
  const nw = im.naturalWidth || 64, nh = im.naturalHeight || 64, d = DPR();
  const s = Math.min((bw * d) / nw, (bh * d) / nh);
  // up to 15 % over the box is fine: the art has empty margins
  const g = s * 1.15;
  const k = g >= 1 ? Math.floor(g) : 1 / Math.ceil(1 / g);
  return [(nw * k) / d, (nh * k) / d];
}
function pix(key, bw, bh, cls) {
  const im = el('img', cls);
  im.src = src(key);
  const [w, h] = fit(key, bw, bh);
  im.style.width = w + 'px';
  im.style.height = h + 'px';
  return im;
}
const pixHtml = (key, bw, bh, extra = '') => {
  const [w, h] = fit(key, bw, bh);
  return `<img src="${src(key)}" alt="" style="width:${w}px;height:${h}px${extra}">`;
};

// ---------- shop screen ----------
function itemEl(it, cell, opts = {}) {
  const { w, h } = shapeSize(it.id, it.rot);
  const w0 = shapeSize(it.id, 0);
  const e = el('div', 'item');
  e.style.left = it.x * cell + 'px';
  e.style.top = it.y * cell + 'px';
  e.style.width = w * cell + 'px';
  e.style.height = h * cell + 'px';
  const pad = opts.mini ? 2 : 6;
  const [iw, ih] = fit(ITEMS[it.id].img, w0.w * cell - pad * 2, w0.h * cell - pad * 2);
  const im = el('img');
  im.src = src(ITEMS[it.id].img);
  im.style.width = iw + 'px';
  im.style.height = ih + 'px';
  im.style.left = snap((w * cell - iw) / 2) + 'px';
  im.style.top = snap((h * cell - ih) / 2) + 'px';
  e.style.setProperty('--rot', `rotate(${it.rot * 90}deg)`);
  im.style.transform = `rotate(${it.rot * 90}deg)`;
  e.append(im);
  if (it.lvl > 1) e.append(levelEl(it.lvl));
  const v = mainValue(it.id, it.lvl, opts.eff);
  if (v) e.append(el('span', 'val v-' + v[0], v[1]));
  return e;
}

// The number shown on an item: what it does each time it fires.
function mainValue(id, lvl, eff) {
  const s = statsOf(id, lvl);
  const e = eff || s;
  if (s.dmg) return ['dmg', e.dmg];
  if (s.poison) return ['poison', s.poison];
  if (s.block) return ['block', e.block];
  if (s.heal) return ['heal', e.heal];
  if (s.maxHp) return ['hp', '+' + s.maxHp];
  if (s.gold) return ['gold', '+' + s.gold];
  return null;
}

function levelEl(lvl) {
  const lv = el('span', 'lv');
  for (let i = 1; i < lvl; i++) { const s = el('img'); s.src = src('star'); lv.append(s); }
  return lv;
}

function renderGrid(host, bag, cell, opts = {}) {
  host.innerHTML = '';
  host.style.width = bag.w * cell + 'px';
  host.style.height = bag.h * cell + 'px';
  const effs = opts.fighter ? Object.fromEntries(opts.fighter.items.map((i) => [i.uid, i])) : {};
  for (let y = 0; y < bag.h; y++) {
    for (let x = 0; x < bag.w; x++) {
      const c = el('div', 'cell');
      c.style.left = x * cell + 'px';
      c.style.top = y * cell + 'px';
      c.style.width = cell + 'px';
      c.style.height = cell + 'px';
      c.dataset.x = x;
      c.dataset.y = y;
      host.append(c);
    }
  }
  for (const it of bag.items) {
    const e = itemEl(it, cell, { ...opts, eff: effs[it.uid] });
    e.dataset.uid = it.uid;
    if (opts.cd && ITEMS[it.id].cd) e.append(el('div', 'cdbar', '<i></i>'));
    host.append(e);
  }
}

function renderShop() {
  renderTop();
  const f = run.foe;
  $('foe-line').innerHTML = `${t('next')}: <b>${esc(f.name)}</b> <span class="muted">(${f.ghost ? t('ghost') + ', ' : ''}${t('parts', { n: f.bag.items.length })})</span> <u>${t('look')}</u>`;
  const me = S.buildFighter(run.bag, '', run.round);
  renderGrid($('bag'), run.bag, CELL, { fighter: me });
  $('bag-stats').innerHTML = statsSummary(me);
  for (const e of $('bag').querySelectorAll('.item')) {
    const it = run.bag.items.find((i) => i.uid === +e.dataset.uid);
    if (sel && sel.from === 'bag' && sel.key === it.uid) e.classList.add('sel');
    e.addEventListener('pointerdown', (ev) => startDrag(ev, 'bag', it.uid));
  }
  markSynergy();
  $('bench-lbl').textContent = t('bench');
  const bench = $('bench');
  bench.innerHTML = '';
  for (let i = 0; i < S.BENCH; i++) {
    const s = el('div', 'bslot');
    const it = run.bench[i];
    if (it) {
      const b = BSLOT - 10;
      s.append(pix(ITEMS[it.id].img, b, b));
      if (it.lvl > 1) s.append(levelEl(it.lvl));
      if (sel && sel.from === 'bench' && sel.key === it.uid) s.classList.add('sel');
      s.addEventListener('pointerdown', (ev) => startDrag(ev, 'bench', it.uid));
    }
    bench.append(s);
  }
  const shop = $('shop');
  shop.innerHTML = '';
  run.shop.forEach((id, i) => {
    const c = el('div', 'offer');
    if (!id) { c.classList.add('sold'); shop.append(c); return; }
    const d = ITEMS[id];
    if (d.cost > run.gold) c.classList.add('poor');
    if (sel && sel.from === 'shop' && sel.key === i) c.classList.add('sel');
    c.append(pix(d.img, CARD - 16, CARD - 22, 'it'));
    c.insertAdjacentHTML('beforeend', `<span class="price">${icon('coin')}${d.cost}</span>`);
    if (d.tier > 1) { const tr = el('span', 'tier'); for (let k = 1; k < d.tier; k++) { const s = el('img'); s.src = src('star'); tr.append(s); } c.append(tr); }
    c.addEventListener('pointerdown', (ev) => startDrag(ev, 'shop', i));
    shop.append(c);
  });
  $('reroll').textContent = `${t('reroll')} (${S.REROLL})`;
  $('reroll').disabled = run.gold < S.REROLL;
  $('fight').textContent = t('fight');
  renderInfo();
}

function selected() {
  if (!sel) return null;
  if (sel.from === 'bag') return run.bag.items.find((i) => i.uid === sel.key) || null;
  if (sel.from === 'bench') return run.bench.find((i) => i.uid === sel.key) || null;
  const id = run.shop[sel.key];
  return id ? { id, lvl: 1, rot: 0 } : null;
}

function statLine(id, lvl, eff) {
  const s = statsOf(id, lvl);
  const parts = [];
  const v = (k) => (eff && eff[k] != null ? eff[k] : s[k]);
  if (s.dmg) parts.push(t('dmg', { v: v('dmg') }));
  if (s.poison) parts.push(t('poison', { v: s.poison }));
  if (s.block) parts.push(t('block', { v: v('block') }));
  if (s.heal) parts.push(t('heal', { v: v('heal') }));
  if (s.cleanse) parts.push(t('cleanse', { v: s.cleanse }));
  if (s.stun) parts.push(t('stunS', { v: num(s.stun) }));
  if (s.cd) parts.push(t('every', { s: num(+(eff ? eff.cd : s.cd).toFixed(1)) }));
  if (s.maxHp) parts.push(t('maxHp', { v: s.maxHp }));
  if (s.dodge) parts.push(t('dodgeP', { v: Math.round(s.dodge * 100) }));
  if (s.revive) parts.push(t('reviveS', { v: s.revive }));
  if (s.lowHeal) parts.push(t('lowHeal', { v: Math.round(s.lowHeal * 100) }));
  if (s.adjSpeed) parts.push(t('adjSpeed', { v: Math.round(s.adjSpeed * 100) }));
  if (s.adjDmg) parts.push(t('adjDmg', { v: s.adjDmg }));
  if (s.adjMul) parts.push(t('adjMul', { v: Math.round(s.adjMul * 100) }));
  if (s.gold) parts.push(t('goldR', { v: s.gold }));
  return parts.join(' · ');
}

function renderInfo() {
  const box = $('info');
  box.innerHTML = '';
  const it = selected();
  if (!it) {
    if (lastSale) {
      const b = el('button', 'btn', esc(t('undo')));
      b.onclick = () => undoSale();
      const btns = el('div', 'btns');
      btns.append(b);
      box.append(el('div', 'txt', esc(t('sold', { n: nameOf(lastSale.item.id), g: lastSale.gold }))), btns);
      return;
    }
    box.append(el('div', 'txt', esc(msg || t('hint'))));
    return;
  }
  let eff = null;
  if (sel.from === 'bag') eff = S.buildFighter(run.bag).items.find((i) => i.uid === it.uid) || null;
  const stars = it.lvl > 1 ? ' ' + icon('star', 'ic1').repeat(it.lvl - 1) : '';
  const txt = el('div', 'txt', `<b>${esc(nameOf(it.id))}${stars}</b> ${esc(descOf(it.id))}<br><span class="istats">${esc(statLine(it.id, it.lvl, eff))}</span>`
    + (it.lvl < MAX_LVL ? `<br><span class="istats">${esc(t('merge'))}</span>` : '')
    + (msg ? `<br><span class="istats">${esc(msg)}</span>` : ''));
  const btns = el('div', 'btns');
  const btn = (label, fn) => { const b = el('button', 'btn', esc(label)); b.onclick = fn; btns.append(b); return b; };
  if (sel.from === 'shop') {
    const b = btn(`${t('buy')} (${ITEMS[it.id].cost})`, () => autoPlace('shop', sel.key));
    b.disabled = ITEMS[it.id].cost > run.gold;
  } else {
    if (sel.from === 'bag') btn(t('rotate'), () => rotateSel());
    else btn(t('toBag'), () => autoPlace('bench', sel.key));
    btn(`${t('sell')} (${statsOf(it.id, it.lvl).sell})`, () => sellSel());
  }
  box.append(txt, btns);
}

function markSynergy() {
  if (!sel || sel.from !== 'bag') return;
  const it = run.bag.items.find((i) => i.uid === sel.key);
  if (!it) return;
  const d = ITEMS[it.id];
  const buff = d.adjSpeed || d.adjDmg || d.adjMul;
  for (const n of S.neighbours(run.bag, it)) {
    const nd = ITEMS[n.id];
    const link = buff ? (d.adjDmg ? nd.dmg : d.adjMul ? nd.block || nd.heal : nd.cd)
      : (nd.adjDmg && d.dmg) || (nd.adjSpeed && d.cd) || (nd.adjMul && (d.block || d.heal));
    if (!link) continue;
    for (const [x, y] of S.cellsOf(n)) $('bag').querySelector(`.cell[data-x="${x}"][data-y="${y}"]`)?.classList.add('syn');
  }
}

// every message is a refusal (no gold, no room, storage full)
function say(m) { msg = m; sfx.no(); renderInfo(); }
const placed = (from) => (from === 'shop' ? sfx.buy() : sfx.place());

// ---------- actions ----------
function takeFrom(from, key) {
  if (from === 'bag') { const i = run.bag.items.findIndex((x) => x.uid === key); return run.bag.items.splice(i, 1)[0]; }
  if (from === 'bench') { const i = run.bench.findIndex((x) => x.uid === key); return run.bench.splice(i, 1)[0]; }
  const id = run.shop[key];
  run.gold -= ITEMS[id].cost;
  run.shop[key] = null;
  return { id, lvl: 1, rot: 0, uid: run.uid++ };
}

function source(from, key) {
  if (from === 'bag') return run.bag.items.find((x) => x.uid === key);
  if (from === 'bench') return run.bench.find((x) => x.uid === key);
  return run.shop[key] ? { id: run.shop[key], lvl: 1, rot: 0 } : null;
}

function canPay(from, key) {
  if (from !== 'shop') return true;
  if (ITEMS[run.shop[key]].cost <= run.gold) return true;
  say(t('noGold'));
  return false;
}

function autoPlace(from, key) {
  const it = source(from, key);
  if (!it || !canPay(from, key)) return;
  const m = run.bag.items.find((o) => o.id === it.id && o.lvl === it.lvl && o.lvl < MAX_LVL && o.uid !== it.uid);
  if (m) {
    takeFrom(from, key);
    m.lvl++;
    sel = { from: 'bag', key: m.uid };
    sfx.merge();
    return done();
  }
  const spot = S.spots(run.bag, it.id)[0];
  if (spot) {
    const got = takeFrom(from, key);
    Object.assign(got, spot);
    run.bag.items.push(got);
    sel = { from: 'bag', key: got.uid };
    placed(from);
    return done();
  }
  if (from === 'shop' && run.bench.length < S.BENCH) {
    const got = takeFrom(from, key);
    run.bench.push(got);
    sel = { from: 'bench', key: got.uid };
    placed(from);
    return done();
  }
  say(t('noRoom'));
}

function rotateSel() {
  const it = run.bag.items.find((i) => i.uid === sel?.key);
  if (!it) return;
  for (let r = 1; r < 4; r++) {
    const rot = (it.rot + r) & 3;
    if (S.fits(run.bag, it.id, it.x, it.y, rot, it.uid)) { it.rot = rot; sfx.rotate(); return done(); }
  }
  say(t('noRoom'));
}

function sellSel() {
  const it = source(sel.from, sel.key);
  if (!it) return;
  const gold = statsOf(it.id, it.lvl).sell, from = sel.from;
  run.gold += gold;
  const item = takeFrom(from, sel.key);
  sel = null;
  sfx.sell();
  done();
  lastSale = { item, from, gold };
  renderInfo();
}

function undoSale() {
  const s = lastSale;
  lastSale = null;
  if (!s || run.gold < s.gold) return renderInfo();
  const it = s.item;
  run.gold -= s.gold;
  if (s.from === 'bag' && S.fits(run.bag, it.id, it.x, it.y, it.rot)) run.bag.items.push(it);
  else if (run.bench.length < S.BENCH) { it.rot = 0; run.bench.push(it); s.from = 'bench'; } else { run.gold += s.gold; return renderInfo(); }
  sel = { from: s.from, key: it.uid };
  sfx.place();
  done();
}

function done() { msg = ''; lastSale = null; persist(); renderShop(); }

// ---------- drag and drop ----------
let drag = null;
function startDrag(ev, from, key) {
  if (ev.button > 0 || run.phase !== 'shop') return;
  if (drag) return; // a second finger rotates, see the capture listener below
  const it = source(from, key);
  if (!it) return;
  ev.preventDefault();
  const r = ev.currentTarget.getBoundingClientRect();
  let gx, gy;
  const { w, h } = shapeSize(it.id, it.rot);
  if (from === 'bag') { gx = (ev.clientX - r.left) / CELL; gy = (ev.clientY - r.top) / CELL; } else { gx = w / 2; gy = h / 2; }
  drag = { from, key, id: it.id, lvl: it.lvl, rot: it.rot, uid: it.uid, gx, gy, x0: ev.clientX, y0: ev.clientY, moved: false, ghost: null, pid: ev.pointerId,
    lift: ev.pointerType === 'touch' ? CELL * 0.9 : 0, target: null };
}

function rotateDrag() {
  if (!drag || !drag.moved) return;
  const { w, h } = shapeSize(drag.id, drag.rot);
  drag.rot = (drag.rot + 1) & 3;
  // keep the grab point roughly on the same cell after a quarter turn
  [drag.gx, drag.gy] = [h - drag.gy, drag.gx];
  sfx.rotate();
  buildGhost();
  moveDrag(drag.lx, drag.ly);
}

function buildGhost() {
  drag.ghost?.remove();
  const g = itemEl({ id: drag.id, rot: drag.rot, x: 0, y: 0, lvl: drag.lvl }, CELL);
  g.classList.add('drag');
  document.body.append(g);
  drag.ghost = g;
}

function moveDrag(x, y) {
  drag.lx = x;
  drag.ly = y;
  const gx = x - drag.gx * CELL, gy = y - drag.gy * CELL - drag.lift;
  drag.ghost.style.left = gx + 'px';
  drag.ghost.style.top = gy + 'px';
  for (const c of document.querySelectorAll('.cell.ok, .cell.bad, .cell.merge')) c.classList.remove('ok', 'bad', 'merge');
  $('bench').classList.remove('drop');
  $('shop').classList.remove('drop');
  drag.target = null;
  const br = $('bag').getBoundingClientRect();
  const cx = x, cy = y - drag.lift;
  const inside = (r, px, py, pad = 0) => px >= r.left - pad && px <= r.right + pad && py >= r.top - pad && py <= r.bottom + pad;
  if (inside(br, cx, cy, CELL * 0.4)) {
    const tx = Math.round((gx - br.left) / CELL), ty = Math.round((gy - br.top) / CELL);
    const under = S.itemAt(run.bag, Math.floor((cx - br.left) / CELL), Math.floor((cy - br.top) / CELL));
    if (under && under.uid !== drag.uid && under.id === drag.id && under.lvl === drag.lvl && under.lvl < MAX_LVL) {
      drag.target = { kind: 'merge', uid: under.uid };
      paint(S.cellsOf(under), 'merge');
      return;
    }
    const ok = S.fits(run.bag, drag.id, tx, ty, drag.rot, drag.from === 'bag' ? drag.uid : undefined);
    paint(shapeCells(drag.id, drag.rot).map(([a, b]) => [tx + a, ty + b]), ok ? 'ok' : 'bad');
    if (ok) drag.target = { kind: 'bag', x: tx, y: ty };
    return;
  }
  if (drag.from !== 'bench' && inside($('bench').getBoundingClientRect(), cx, cy, 10)) {
    $('bench').classList.add('drop');
    drag.target = { kind: 'bench' };
    return;
  }
  if (drag.from !== 'shop' && inside($('shop').getBoundingClientRect(), cx, cy, 10)) {
    $('shop').classList.add('drop');
    drag.target = { kind: 'sell' };
  }
}

function paint(cells, cls) {
  for (const [x, y] of cells) $('bag').querySelector(`.cell[data-x="${x}"][data-y="${y}"]`)?.classList.add(cls);
}

function endDrag() {
  const d = drag;
  drag = null;
  d.ghost?.remove();
  $('bench').classList.remove('drop');
  $('shop').classList.remove('drop');
  if (!d.moved) return tap(d.from, d.key);
  const tg = d.target;
  if (!tg) return renderShop();
  if (tg.kind === 'sell') {
    sel = { from: d.from, key: d.key };
    return sellSel();
  }
  if (!canPay(d.from, d.key)) return renderShop();
  if (tg.kind === 'merge') {
    takeFrom(d.from, d.key);
    const m = run.bag.items.find((i) => i.uid === tg.uid);
    m.lvl++;
    sel = { from: 'bag', key: m.uid };
    sfx.merge();
    return done();
  }
  if (tg.kind === 'bench') {
    if (run.bench.length >= S.BENCH) { say(t('benchFull')); return; }
    const got = takeFrom(d.from, d.key);
    got.rot = 0;
    run.bench.push(got);
    sel = { from: 'bench', key: got.uid };
    placed(d.from);
    return done();
  }
  const got = takeFrom(d.from, d.key);
  Object.assign(got, { x: tg.x, y: tg.y, rot: d.rot });
  run.bag.items.push(got);
  sel = { from: 'bag', key: got.uid };
  placed(d.from);
  done();
}

function tap(from, key) {
  if (sel && sel.from === from && sel.key === key && from === 'bag') return rotateSel();
  sel = { from, key };
  msg = '';
  lastSale = null;
  sfx.pick();
  renderShop();
}

window.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.pid) return;
  if (!drag.moved) {
    if (Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 7) return;
    drag.moved = true;
    sfx.pick();
    buildGhost();
  }
  moveDrag(ev.clientX, ev.clientY);
});
window.addEventListener('pointerup', (ev) => { if (drag && ev.pointerId === drag.pid) endDrag(); });
window.addEventListener('pointercancel', (ev) => { if (drag && ev.pointerId === drag.pid) { drag.ghost?.remove(); drag = null; renderShop(); } });
window.addEventListener('pointerdown', (ev) => { if (drag && ev.pointerId !== drag.pid) { rotateDrag(); ev.preventDefault(); } }, true);
window.addEventListener('contextmenu', (ev) => ev.preventDefault());

// ---------- battle ----------
let turned = false; // phone held sideways: the hint covers the game and the fight waits
let battle = null, view = null, speed = 1, last = 0, paused = false, skipOpen = 0, starting = false;

// Both figures and the shown effects must be there before the fight; "Lädt …" only if one is still missing.
async function startFight() {
  if (starting || !run || run.phase === 'result') return;
  starting = true;
  const need = ['peasant', run.foe.hero];
  if (!need.every(heroReady)) {
    const b = $('fight');
    b.textContent = t('loading');
    b.disabled = true;
    const ok = await Promise.race([Promise.all([...need.map(loadHero), fxLoad()]), new Promise((r) => setTimeout(r, 10000, false))]);
    b.disabled = false;
    b.textContent = t('fight');
    // a figure that cannot be loaded is replaced by the peasant, the fight goes on
    if (!ok && !heroReady(run.foe.hero)) run.foe.hero = 'peasant';
  }
  starting = false;
  if (!run) return;
  beginFight();
}

function beginFight() {
  saveOwnGhost();
  run.phase = 'battle';
  lastSale = null;
  persist();
  sel = null;
  const seed = S.hash(run.seed, 'fight', run.round);
  battle = S.createBattle(run.bag, run.foe.bag, seed, [t('you'), run.foe.name], run.round);
  view = { heroes: [{ key: 'peasant', anim: 'idle', t0: 0 }, { key: run.foe.hero, anim: 'idle', t0: 0 }], proj: [], fx: [], nums: [], banner: null, clock: 0, endAt: 0, tall: 110, k: 0 };
  view.tall = Math.max(...view.heroes.map((h) => Math.max(...(META.heroes[h.key]?.idle || [[0, 0, 110]]).map((f) => f[2]))));
  sfx.fight();
  lounge?.setIntensity(1);
  $('shop-screen').hidden = true;
  $('battle-screen').hidden = false;
  renderTop();
  // the arena gets a quarter of the height so figures and numbers can be read; both backpacks stack above and below
  const H = window.innerHeight;
  const arena = Math.max(130, Math.min(210, Math.round(H * 0.26)));
  document.documentElement.style.setProperty('--arena', arena + 'px');
  const availW = Math.min(window.innerWidth, 440) - 16 - 36;
  // topbar, arena, buttons, two backpack frames, gaps
  const availH = H - 40 - arena - 56 - 2 * 36 - 16 - 10;
  const fc = Math.max(26, Math.min(64, Math.floor(availW / Math.max(run.bag.w, run.foe.bag.w)), Math.floor(availH / (run.bag.h + run.foe.bag.h))));
  renderGrid($('mini-0'), run.bag, fc, { mini: true, cd: true, fighter: battle.f[0] });
  renderGrid($('mini-1'), run.foe.bag, fc, { mini: true, cd: true, fighter: battle.f[1] });
  $('speed').textContent = `${t('speed')} ×${speed}`;
  $('skip').textContent = t('skip');
  // "Skip" sits where "Fight!" was: a double tap must not skip the fight unseen (RR-04)
  skipOpen = performance.now() + 1000;
  $('skip').disabled = true;
  sizeArena();
  last = performance.now();
  requestAnimationFrame(frame);
}

// Backing store under the shared pixel budget; the drawing code reads the ratio back from the canvas.
function sizeArena() {
  const c = $('arena');
  const real = Math.min(window.devicePixelRatio || 1, 3);
  const d = phoneDpr(real, c.clientWidth, c.clientHeight);
  c.width = Math.round(c.clientWidth * d);
  c.height = Math.round(c.clientHeight * d);
}

function frame(now) {
  if (!battle) return;
  // rAF time can be a little older than performance.now() taken just before; never step backwards
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if ($('skip').disabled && performance.now() >= skipOpen) $('skip').disabled = false;
  if (!paused && !turned) {
    view.clock += dt * speed;
    if (!battle.done) for (const e of battle.advance(dt * speed)) onEvent(e);
    else if (!view.endAt) view.endAt = view.clock;
  }
  drawArena();
  drawBars();
  hurtLow();
  if (battle.done && view.endAt && view.clock - view.endAt > 1.9) return showResult();
  requestAnimationFrame(frame);
}

const COL = { hit: '#ff6a50', poison: '#c48cff', heal: '#9be07a', block: '#9cc8ff', gold: '#ffd43a', grey: '#eed9a8', fatigue: '#ff9a3a' };
// Damage numbers: small, and each one drifts to its own side so they do not pile on the figure (RR-03).
function num2(side, text, color) {
  const n = view.nums.filter((x) => x.side === side && view.clock - x.t0 < 0.5).length;
  view.nums.push({ side, text, color, t0: view.clock, dy: n * 10, dx: [0, -1, 1, -2, 2][n % 5] * 12 });
}

function fx(side, key, scale = 1) { view.fx.push({ side, key, t0: view.clock, scale }); }

function anim(side, a) {
  const h = view.heroes[side];
  if (h.anim === 'dead') return;
  if (a === 'hit' && h.anim === 'attack' && view.clock - h.t0 < 0.25) return;
  h.anim = a;
  h.t0 = view.clock;
}

function onEvent(e) {
  const s = e.side;
  switch (e.type) {
    case 'use': {
      const node = $(`mini-${s}`).querySelector(`.item[data-uid="${e.uid}"]`);
      if (node) {
        node.classList.remove('fired');
        void node.offsetWidth;
        node.classList.add('fired');
        floatLabel(node, battle.f[s].items.find((i) => i.uid === e.uid));
      }
      const d = ITEMS[e.id];
      if (d.dmg || d.poison) { anim(s, 'attack'); view.proj.push({ side: s, img: d.img, t0: view.clock }); sfx.throw(); }
      break;
    }
    case 'hit': hurt(s); anim(s, 'hit'); fx(s, e.amount >= 12 ? 'fx_smash' : 'fx_hit', 0.8); num2(s, '-' + e.amount, COL.hit); sfx.hit(e.amount >= 12); break;
    case 'blocked': num2(s, `${e.amount} ${t('blocked')}`, COL.block); sfx.blocked(); break;
    case 'dodge': num2(s, t('dodge'), COL.grey); sfx.dodge(); break;
    case 'poison': hurt(s); num2(s, '-' + e.amount, COL.poison); sfx.poison(); break;
    case 'poisoned': fx(s, 'fx_corrosiveFog', 0.6); break;
    case 'heal': fx(s, 'fx_heal', e.big ? 1 : 0.7); num2(s, '+' + e.amount, COL.heal); sfx.heal(); break;
    case 'block': num2(s, '+' + e.amount, COL.block); sfx.block(); break;
    case 'cleanse': num2(s, '-' + e.amount, COL.heal); sfx.heal(); break;
    case 'stun': num2(s, t('stun'), COL.gold); sfx.stun(); break;
    case 'revive': fx(s, 'fx_heal', 1.2); num2(s, t('revive'), COL.gold); sfx.revive(); break;
    case 'fatigue':
      hurt(s);
      if (!view.banner) view.banner = { text: t('fatigue'), t0: view.clock };
      anim(s, 'hit');
      num2(s, '-' + e.amount, COL.fatigue);
      sfx.fatigue();
      break;
    case 'end':
      for (let i = 0; i < 2; i++) if (battle.f[i].hp <= 0) { view.heroes[i].anim = 'dead'; view.heroes[i].t0 = view.clock; }
      break;
    default:
  }
}

// v6 hurt edge: flash when you take damage, pulse below 30 % health.
function hurt(side) {
  if (side !== 0) return;
  const e = $('hurt-edge');
  e.classList.add('flash');
  requestAnimationFrame(() => requestAnimationFrame(() => e.classList.remove('flash')));
}
function hurtLow() {
  const f = battle ? battle.f[0] : null;
  $('hurt-edge').classList.toggle('low', !!f && f.hp > 0 && f.hp < f.maxHp * 0.3);
}

// What a fired item did, rising from the item itself.
function floatLabel(node, it) {
  if (!it) return;
  const parts = [];
  if (it.dmg) parts.push(['dmg', '-' + it.dmg]);
  if (it.poison) parts.push(['poison', '+' + it.poison]);
  if (it.block) parts.push(['block', '+' + it.block]);
  if (it.heal) parts.push(['heal', '+' + it.heal]);
  if (!parts.length) return;
  const [k, txt] = parts[0];
  const f = el('span', 'flt v-' + k, txt);
  f.style.left = node.offsetLeft + node.offsetWidth / 2 + 'px';
  f.style.top = node.offsetTop + node.offsetHeight / 2 + 'px';
  node.parentNode.append(f);
  setTimeout(() => f.remove(), 950);
}

function statsSummary(f) {
  let dps = 0, pps = 0, bps = 0, hps = 0;
  for (const it of f.items) {
    dps += it.dmg / it.cd;
    pps += it.poison / it.cd;
    bps += it.block / it.cd;
    hps += it.heal / it.cd;
  }
  const n1 = (v) => num(v.toFixed(1));
  const parts = [`<b class="v-hp">${t('lives')} ${f.maxHp}</b>`];
  if (dps) parts.push(`<b class="v-dmg">${t('dmgS', { v: n1(dps) })}</b>`);
  if (pps) parts.push(`<b class="v-poison">${t('poisonS', { v: n1(pps) })}</b>`);
  if (bps) parts.push(`<b class="v-block">${t('blockS', { v: n1(bps) })}</b>`);
  if (hps) parts.push(`<b class="v-heal">${t('healS', { v: n1(hps) })}</b>`);
  if (f.dodge) parts.push(`<b>${t('dodgeP', { v: Math.round(f.dodge * 100) })}</b>`);
  return parts.join(' · ');
}

function showFoe() {
  const f = run.foe;
  openWin(() => {
    const fighter = S.buildFighter(f.bag, '', run.round);
    return { title: esc(f.name), sub: f.ghost ? t('ghost') : '',
      body: `<div class="bagwrap fight"><div class="grid" id="foe-grid"></div></div><p class="bag-stats">${statsSummary(fighter)}</p>`,
      buttons: [{ label: t('back') }],
      after: () => {
        const cell = Math.max(30, Math.min(56, Math.floor((Math.min(window.innerWidth, 440) - 110) / f.bag.w)));
        renderGrid($('foe-grid'), f.bag, cell, { mini: true, fighter });
      } };
  });
}

function heroFrame(h) {
  const a = META.heroes[h.key] || META.heroes.peasant;
  const age = view.clock - h.t0;
  if (h.anim === 'attack') {
    const i = Math.floor(age * 18);
    if (i < a.attack.length) return a.attack[i];
    h.anim = 'idle';
  }
  if (h.anim === 'hit') {
    const i = Math.floor(age * 10);
    if (i < a.hit.length) return a.hit[i];
    h.anim = 'idle';
  }
  // v6 death: fall in 0.4 s
  if (h.anim === 'dead') return a.dead[Math.min(a.dead.length - 1, Math.floor((age / 0.4) * a.dead.length))];
  return a.idle[Math.max(0, Math.floor(view.clock * 6)) % a.idle.length];
}

function drawArena() {
  const c = $('arena');
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const W = c.width, H = c.height;
  const d = c.clientWidth ? W / c.clientWidth : 1; // canvas pixels per CSS pixel
  const k = Math.max(1, Math.floor(H / 150));
  const tile = img('tex_grass');
  if (tile.complete && tile.naturalWidth) {
    const ts = 64 * k;
    for (let y = 0; y < H; y += ts) for (let x = 0; x < W; x += ts) ctx.drawImage(tile, x, y, ts, ts);
  }
  const ground = Math.round(H * 0.93);
  const bush = img('bush'), fence = img('fence');
  if (fence.complete && fence.naturalWidth) {
    const fs2 = Math.max(1, Math.floor(Math.max(1, Math.floor(H / 200)) / 2));
    const fw = fence.naturalWidth * fs2, fh = fence.naturalHeight * fs2;
    for (let x = -fw * 0.3; x < W; x += fw * 0.95) ctx.drawImage(fence, Math.round(x), Math.round(H * 0.32 - fh), fw, fh);
  }
  if (bush.complete && bush.naturalWidth) {
    const bs = Math.max(1, Math.floor(Math.max(1, Math.floor(H / 200)) / 2));
    const bw = bush.naturalWidth * bs, bh = bush.naturalHeight * bs;
    ctx.drawImage(bush, Math.round(W * 0.5 - bw / 2), Math.round(H * 0.42 - bh), bw, bh);
  }
  const pos = [W * 0.26, W * 0.74];
  // the tallest figure may use the arena below the health bars; whole steps, 1.5 below 2 (X-10), so the figures stay crisp
  const scale = snapZoom((H * 0.93 - 44 * d) / view.tall);
  for (let side = 0; side < 2; side++) {
    const h = view.heroes[side];
    const [key, ax, ay] = heroFrame(h);
    const im = img(key);
    if (!im.complete || !im.naturalWidth) continue;
    ctx.save();
    ctx.translate(Math.round(pos[side]), ground);
    if (side === 1) ctx.scale(-1, 1);
    if (battle.f[side].stun > 0 && h.anim !== 'dead') ctx.globalAlpha = 0.75;
    // v6 corpse: fades out, gone after 1.8 s
    if (h.anim === 'dead') ctx.globalAlpha = Math.max(0, Math.min(1, 2 * (1 - (view.clock - h.t0) / 1.8)));
    ctx.drawImage(im, Math.round(-ax * scale), Math.round(-ay * scale), Math.round(im.naturalWidth * scale), Math.round(im.naturalHeight * scale));
    ctx.restore();
  }
  // thrown items
  const heroH = view.tall * scale;
  view.proj = view.proj.filter((p) => {
    const u = (view.clock - p.t0) / 0.32;
    if (u >= 1) return false;
    const im = img(p.img);
    if (!im.complete || !im.naturalWidth) return true;
    const x0 = pos[p.side], x1 = pos[1 - p.side];
    const x = x0 + (x1 - x0) * u, y = ground - heroH * 0.55 - Math.sin(u * Math.PI) * heroH * 0.35;
    const sz = 26 * d;
    const r0 = sz / Math.max(im.naturalWidth, im.naturalHeight);
    const f = r0 >= 1 ? Math.floor(r0) : 1 / Math.ceil(1 / r0);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate((p.side ? -1 : 1) * u * Math.PI * 2);
    ctx.drawImage(im, Math.round(-im.naturalWidth * f / 2), Math.round(-im.naturalHeight * f / 2), Math.round(im.naturalWidth * f), Math.round(im.naturalHeight * f));
    ctx.restore();
    return true;
  });
  view.fx = view.fx.filter((f) => {
    const frames = META.fx[f.key];
    const i = Math.floor((view.clock - f.t0) * 16);
    if (!frames || i >= frames.length) return false;
    const [key, ax, ay] = frames[i];
    const im = img(key);
    if (im.complete && im.naturalWidth) {
      const s = f.scale < 1 && scale >= 2 ? Math.floor(scale / 2) : scale;
      ctx.drawImage(im, Math.round(pos[f.side] - ax * s), Math.round(ground - heroH * 0.4 - ay * s * 0.6), Math.round(im.naturalWidth * s), Math.round(im.naturalHeight * s));
    }
    return true;
  });
  const fs = Math.round(18.667 * d); // nominal size; outlined() scales it for the sans face
  ctx.font = `700 ${Math.round((fs) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  view.nums = view.nums.filter((n) => {
    const age = view.clock - n.t0;
    if (age > 1.1) return false;
    const x = pos[n.side] + n.dx * d, y = ground - heroH * 0.9 - age * 14 * d - n.dy * d;
    ctx.lineWidth = Math.max(2, fs / 6);
    ctx.strokeStyle = '#2b1a0e';
    ctx.strokeText(n.text, Math.round(x), Math.round(y));
    ctx.fillStyle = n.color;
    ctx.fillText(n.text, Math.round(x), Math.round(y));
    return true;
  });
  if (view.banner && view.clock - view.banner.t0 < 1.6) {
    ctx.font = `700 ${Math.round((fs) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    ctx.lineWidth = fs / 3;
    ctx.strokeText(view.banner.text, W / 2, H * 0.5);
    ctx.fillStyle = COL.fatigue;
    ctx.fillText(view.banner.text, W / 2, H * 0.5);
  }
}

function drawBars() {
  for (let side = 0; side < 2; side++) {
    const f = battle.f[side];
    const host = $(`fbar-${side}`);
    const hp = Math.max(0, f.hp);
    const st = [];
    if (f.block > 0) st.push(`<span>${icon('shield')} ${f.block}</span>`);
    if (f.poison > 0) st.push(`<span>${icon('poison')} ${f.poison}</span>`);
    const html = `<span class="nm">${esc(side ? run.foe.name : t('you'))}</span><span class="st">${st.join('')}</span>`
      + `<div class="bar"><div class="fill hp" style="width:${(hp / f.maxHp) * 100}%"></div><span>${hp} / ${f.maxHp}</span></div>`;
    if (host.dataset.h !== html) { host.innerHTML = html; host.dataset.h = html; }
    for (const it of f.items) {
      const bar = $(`mini-${side}`).querySelector(`.item[data-uid="${it.uid}"] .cdbar i`);
      if (bar) bar.style.width = Math.min(100, (it.timer / it.cd) * 100) + '%';
    }
  }
}

function skipFight() {
  if (!battle || battle.done) return;
  for (const e of battle.run()) if (e.type === 'end') onEvent(e);
  view.endAt = view.clock;
}

function showResult() {
  const w = battle.winner;
  $('hurt-edge').classList.remove('low');
  battle = null;
  if (w === 0) run.wins++;
  else if (w === 1) run.lives--;
  run.phase = 'result';
  persist();
  renderTop();
  lounge?.setIntensity(0);
  if (w === 0) sfx.win(); else if (w === 1) sfx.lose(); else sfx.draw();
  openWin(() => ({
    title: w === 0 ? t('win') : w === 1 ? t('lose') : t('draw'),
    body: `<p class="hearts">${heartsHtml()}</p><p class="tb">${icon('trophy')}<b>${run.wins}</b>/${S.WIN_GOAL}</p>`,
    buttons: [{ label: t('cont'), fn: afterResult }],
  }));
}

// A finished run ends, otherwise the next round starts. Also used when the page was reloaded on the result window.
const runOver = () => run.wins >= S.WIN_GOAL || run.lives <= 0;
function afterResult() {
  if (runOver()) return endRun();
  nextRound();
  showShop();
}

let endInfo = null;
function endRun() {
  const best = loadBest();
  if (run.wins > best.wins) save(KEY_BEST, { wins: run.wins, rounds: run.round });
  const code = S.encodeGhost({ name: '', hero: 'peasant', round: run.round, bag: run.bag });
  if (run.wins >= S.WIN_GOAL) sfx.king();
  lounge?.setIntensity(0);
  endInfo = { wins: run.wins, round: run.round, king: run.wins >= S.WIN_GOAL, best: Math.max(best.wins, run.wins), code };
  run = null;
  drop(KEY_RUN);
  battle = null;
  $('hurt-edge').classList.remove('low');
  // nothing of the finished run stays behind the window
  $('shop-screen').hidden = true;
  $('battle-screen').hidden = true;
  $('rtop').innerHTML = '';
  openWin(() => ({
    title: endInfo.king ? t('king') : t('over'),
    sub: `${t('wins')}: ${endInfo.wins} · ${t('round')} ${endInfo.round}`,
    body: `<p class="hsub">${t('best')}: ${endInfo.best} ${t('wins')}</p><p class="hdev">${DEVICE_ONLY[lang]}</p>`
      + `<div class="hcard">${esc(t('share'))}</div><textarea readonly id="code">${esc(endInfo.code)}</textarea>`,
    buttons: [{ label: t('newRun'), fn: () => { newRun(); showShop(); } }, { label: t('copy'), fn: (b) => copyCode(b), keep: true, quiet: true }, homeBtn()],
  }));
}

const homeBtn = () => ({ label: t('allGames'), fn: () => { location.href = 'https://puddlehold.com/'; }, keep: true, quiet: true });

function copyCode(b) {
  const ta = $('code');
  ta.select();
  const okay = () => { b.textContent = t('copied'); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(ta.value).then(okay, () => { document.execCommand?.('copy'); okay(); });
  else { document.execCommand?.('copy'); okay(); }
}

// ---------- windows (shared phone.css layout: title, line, scrolling middle, buttons) ----------
// A window is a function that builds its content from the current language, so a language switch can refill it.
let win = null;
const winOpen = () => !$('overlay').hidden;
function openWin(build) {
  // a button behind the window must not keep the focus and take Space or Enter
  if (document.activeElement instanceof HTMLElement && !document.activeElement.closest('#ov')) document.activeElement.blur();
  win = build;
  paintWin(false);
  $('overlay').hidden = false;
}
function closeWin() {
  win = null;
  $('overlay').hidden = true;
}
function paintWin(keepScroll = true) {
  const w = win();
  const ov = $('ov');
  const top = keepScroll ? ov.querySelector('.hscroll')?.scrollTop || 0 : 0;
  ov.innerHTML = `<h2>${w.title}</h2>${w.sub ? `<p class="hsub">${esc(w.sub)}</p>` : ''}<div class="hscroll">${w.art ? `<div class="hart">${w.art}</div>` : ''}${w.body || ''}</div>`;
  const row = el('div', 'hbtns');
  w.buttons.forEach((bt, i) => {
    const b = el('button', 'phm-btn ' + (i === 0 ? 'phm-big' : 'phm-quiet'), esc(bt.label));
    b.type = 'button';
    b.onclick = () => { if (!bt.keep) closeWin(); bt.fn?.(b); };
    row.append(b);
  });
  ov.append(row);
  w.after?.();
  ov.querySelector('.hscroll').scrollTop = top;
}

const HERO_PX = () => (window.innerWidth < 400 ? 84 : 120);
function showStart() {
  openWin(() => {
    const best = loadBest();
    const saved = run && run.lives > 0 && !runOver();
    const art = ['landsknecht', 'peasant', 'monk'].map((h) => pixHtml(h + '_idle', HERO_PX(), HERO_PX(), h === 'monk' ? ';transform:scaleX(-1)' : '')).join('');
    return { title: esc(t('title')), art,
      body: `<p class="hhow">${STR[lang].rules.map((r) => '• ' + esc(r)).join('\n')}</p>`
        + (best.wins ? `<p class="hsub">${t('best')}: ${best.wins} ${t('wins')}</p><p class="hdev">${DEVICE_ONLY[lang]}</p>` : ''),
      buttons: saved
        ? [{ label: t('resume'), fn: resume }, { label: t('newRun'), fn: () => { newRun(); showShop(); }, quiet: true }, { label: t('addGhost'), fn: () => showAddGhost(), quiet: true }]
        : [{ label: t('play'), fn: () => { newRun(); showShop(); } }, { label: t('addGhost'), fn: () => showAddGhost(), quiet: true }] };
  });
}

// "Continue" after a reload: a fight that was running starts again from the same backpack, so a lost fight cannot be redone with another one.
function resume() {
  if (run.phase === 'battle') { $('shop-screen').hidden = true; return startFight(); }
  showShop();
}

// what the add-ghost window keeps across a language switch
const ghostUi = { text: '', name: '', msg: null };
function showAddGhost() {
  ghostUi.text = ''; ghostUi.name = ''; ghostUi.msg = null;
  openWin(() => {
    const list = loadGhosts().filter(S.isImported);
    const rows = list.length
      ? list.map((g, i) => `<div class="grow"><span>${esc(g.name || t('ghost'))} · ${t('roundN', { r: g.round })} · ${t('parts', { n: g.bag.items.length })}</span><button class="phm-btn phm-quiet" type="button" data-del="${i}">${t('del')}</button></div>`).join('')
      : `<p>${t('none')}</p>`;
    return { title: esc(t('addGhost')),
      body: `<textarea id="paste" placeholder="${esc(t('paste'))}" maxlength="4000"></textarea>`
        + `<input id="gname" type="text" maxlength="20" placeholder="${esc(t('ghostName'))}" autocomplete="off">`
        + `<p id="paste-msg" class="hsub"></p><div class="hcard"><h3>${t('saved')}</h3>${rows}<p class="hdev">${DEVICE_ONLY[lang]}</p></div>`,
      buttons: [{ label: t('add'), fn: addGhost, keep: true }, { label: t('back'), fn: () => showStart(), quiet: true }],
      after: () => {
        const ta = $('paste'), nm = $('gname'), msgEl = $('paste-msg');
        ta.value = ghostUi.text; nm.value = ghostUi.name;
        ta.oninput = () => { ghostUi.text = ta.value; };
        nm.oninput = () => { ghostUi.name = nm.value; };
        if (ghostUi.msg) msgEl.textContent = t(ghostUi.msg.key, ghostUi.msg.vars);
        for (const b of $('ov').querySelectorAll('[data-del]')) b.onclick = () => deleteGhost(+b.dataset.del);
      } };
  });
}

function addGhost() {
  const g = S.decodeGhost($('paste').value);
  if (!g) { ghostUi.msg = { key: 'bad' }; $('paste-msg').textContent = t('bad'); return; }
  // the code carries no useful name; "Ghost of <name>" if the friend's name is typed in (RR-14)
  const typed = $('gname').value.replace(/[<>&"]/g, '').trim().slice(0, 14);
  const name = typed ? t('ghostOf', { n: typed }) : g.name;
  const list = loadGhosts();
  list.push({ ...g, name, runId: 'import-' + Date.now() });
  save(KEY_GHOSTS, S.cleanGhosts(list));
  ghostUi.text = ''; ghostUi.name = ''; ghostUi.msg = { key: 'added', vars: { r: g.round } };
  paintWin();
}

function deleteGhost(i) {
  const friends = loadGhosts().filter(S.isImported);
  const gone = friends[i];
  if (!gone) return;
  save(KEY_GHOSTS, loadGhosts().filter((g) => g !== gone && !(g.runId === gone.runId && g.round === gone.round)));
  paintWin();
}

function showShop() {
  $('battle-screen').hidden = true;
  $('shop-screen').hidden = false;
  layout();
  if (run.phase !== 'shop') run.phase = 'shop';
  renderShop();
}

// ---------- menu ----------
let menu;
function mountHud() {
  menu = mountMenu(document.body, {
    lang: () => lang,
    setLang: (l) => { lang = l; try { localStorage.setItem(KEY_LANG, l); } catch { /* ignore */ } rerender(); },
    group: () => false,
    title: () => t('title'),
    subtitle: () => (run ? `${t('round')} ${run.round} · ${t('wins')} ${run.wins}/${S.WIN_GOAL}` : ''),
    stats: () => (run ? [[t('round'), run.round], [t('wins'), run.wins], [t('lives'), run.lives], [t('gold'), run.gold]] : []),
    audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => snd.muted, toggleMute: () => setSnd({ muted: !snd.muted }) },
    keys: () => [[t('dragK'), t('keyDrag')], [t('tapK'), t('keyTap')], ['R', t('keyR')], ['Esc', t('menu')], ['M', t('keyM')], ['N', t('keyN')]],
    touch: () => [[t('dragK'), t('keyDrag')], [t('tapK'), t('keyTap')], [t('finger'), t('key2')], ['☰', t('menu')]],
    allGames: true, // the way home is a plain link; the red button only gives up a running run
    scores: false,
    leave: () => (run && !winOpen() ? { label: t('giveUp'), hint: t('giveUpHint') } : {}),
    onLeave: () => { if (run) { battle = null; endRun(); } },
    onOpen: () => { paused = true; },
    onClose: () => { paused = false; last = performance.now(); },
  });
  sys = mountSysButtons(document.body, {
    lang: () => lang,
    music: { on: () => snd.musicOn, toggle: () => setSnd({ musicOn: !snd.musicOn }) },
    sound: { on: () => !snd.muted, toggle: () => setSnd({ muted: !snd.muted }) },
    menu: { onClick: () => menu.open() },
    touchMusic: true,
  });
}
// the shop needs the full height, so a sideways phone gets a hint instead (X-09)
const rotor = rotateHint({ lang: () => lang, onChange: (on) => { turned = on; if (!on) last = performance.now(); if (on && drag) { drag.ghost?.remove(); drag = null; } } });
const vol = (k) => ({ get: () => snd[k], set: (v) => setSnd({ [k]: v }) });

// A language switch refills whatever is open: the window, the shop, the fight's labels.
function rerender() {
  applyLang();
  menu?.refresh?.();
  sys?.refresh?.();
  rotor?.refresh();
  if (win) paintWin();
  if (!run) return;
  if (battle) { $('speed').textContent = `${t('speed')} ×${speed}`; $('skip').textContent = t('skip'); renderTop(); } else if (!$('shop-screen').hidden) renderShop();
}

window.addEventListener('keydown', (e) => {
  const typing = e.target instanceof Element && e.target.matches('textarea, input');
  // letters typed into the ghost code box are text, not shortcuts; Esc still opens the menu (while it is open the menu closes itself)
  if (typing && e.key !== 'Escape') return;
  if (winOpen() && (e.key === 'Enter' || e.key === ' ')) {
    // the main button of the open window; a focused button inside the window handles its own key
    if (e.repeat) { e.preventDefault(); return; }
    if (e.target instanceof Element && e.target.closest('#ov button')) return;
    const main = $('ov').querySelector('.hbtns .phm-big');
    if (main && !main.disabled) { e.preventDefault(); main.click(); }
    return;
  }
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (!e.repeat) menu.toggle(); e.preventDefault(); }
  if ((e.key === 'r' || e.key === 'R') && drag) rotateDrag();
  if (e.repeat) return;
  if (e.code === 'KeyM') setSnd({ muted: !snd.muted });
  if (e.code === 'KeyN') setSnd({ musicOn: !snd.musicOn });
});
window.addEventListener('resize', () => {
  if (battle) sizeArena();
  else if (run && !$('shop-screen').hidden) { layout(); renderShop(); }
});

$('reroll').onclick = () => {
  if (run.gold < S.REROLL) return;
  run.gold -= S.REROLL;
  run.rerolls++;
  run.shop = S.rollShop(run.round, S.rng(S.hash(run.seed, run.round, run.rerolls)));
  if (sel?.from === 'shop') sel = null;
  done();
};
$('fight').onclick = () => startFight();
$('foe-line').onclick = () => showFoe();
$('speed').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; $('speed').textContent = `${t('speed')} ×${speed}`; };
$('skip').onclick = () => skipFight();
$('bag').addEventListener('pointerdown', (e) => { if (e.target === $('bag') || e.target.classList.contains('cell')) { sel = null; msg = ''; renderShop(); } });

async function boot() {
  applyLang();
  try {
    META = await loadMeta();
    // what the first screens need; figures and effects come when the fight is near
    const first = ['tex_grass', 'bush', 'fence', 'coin', 'landsknecht_idle', 'peasant_idle', 'monk_idle', 'item_topfdeckel', 'item_socke', ...Object.values(ITEMS).map((d) => d.img)];
    // sizes come from the natural pixel size, so wait for these before the first render
    await Promise.all(first.map((k) => img(k).decode().catch(() => {})));
  } catch {
    mountHud();
    openWin(() => ({ title: esc(t('title')), body: `<p class="hsub">${esc(t('loadFail'))}</p>`, buttons: [{ label: t('reload'), fn: () => location.reload(), keep: true }] }));
    return;
  }
  layout();
  mountHud();
  run = loadRun();
  // a result that was booked before the reload moves on now, exactly like "Continue" would have (RR-01)
  if (run && run.phase === 'result') { if (runOver()) { endRun(); return; } nextRound(); }
  if (run) { persist(); heroPrefetch(); $('shop-screen').hidden = false; renderShop(); }
  migrateKeys();
  showStart();
}
function heroPrefetch() { loadHero('peasant'); loadHero(run.foe.hero); fxLoad(); }
// the first release kept its data under unversioned keys; move what is valid and drop the rest
function migrateKeys() {
  save(KEY_GHOSTS, loadGhosts());
  const b = loadBest();
  if (b.wins) save(KEY_BEST, b);
  try { for (const k of Object.values(OLD_KEYS)) localStorage.removeItem(k); } catch { /* ignore */ }
}
if (testHooks()) {
  window.__rumpel = {
    get run() { return run; },
    get win() { return winOpen(); },
    get battle() { return battle && { t: battle.t, done: battle.done }; },
    arena: () => ({ scale: snapZoom(($('arena').height * 0.93 - 44 * ($('arena').height / $('arena').clientHeight)) / view.tall), px: ($('arena').height / $('arena').clientHeight) * 18.667, width: $('arena').clientWidth, height: $('arena').clientHeight, backing: [$('arena').width, $('arena').height] }),
    S,
  };
}
boot();
