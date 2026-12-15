// Puddlehold: Cards – Oberfläche. Menü, Spieltisch, Eingaben, KI-Takt.
import { CARDS, COLORS, KEYWORDS, coreDeck, randomDeck, DECK_CARDS, cmc, REALMS, EDITIONS } from './cards.js';
import * as E from './engine.js';
import { aiAct } from './ai.js';
import * as Acct from './account.js';
import * as Decks from './decks.js';
import { openBuilder } from './builder.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { Tunes } from '../vendor/puddlehold-music/tunes.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ME = 0;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* privat */ } },
};

// ---------------------------------------------------------------- Einstellungen
const cfg = Object.assign({ mode: '1v1', colors: ['B', 'M'], decktype: 'core', edition: 'reiche' }, store.get('ph.karten', {}));
if (!EDITIONS[cfg.edition]) cfg.edition = 'reiche';
// Stored settings may come from older versions; bad values must not break the menu.
if (!['1v1', '2v2'].includes(cfg.mode)) cfg.mode = '1v1';
if (!['core', 'random', 'own'].includes(cfg.decktype)) cfg.decktype = 'core';
cfg.colors = Array.isArray(cfg.colors) ? [...new Set(cfg.colors.filter((c) => COLORS[c]))].slice(0, 2) : [];
if (cfg.colors.length < 2) cfg.colors = ['B', 'M'];
const OPP_NAMES = ['Vogt Schmalzbart', 'Gräfin Rotznase', 'Abt Kassian der Durstige', 'Ritter Rostfraß', 'Hexe Krötenbein', 'Bürgermeister Wampe', 'Zöllner Raffzahn', 'Bischof Kerzenwachs'];
const ALLY_NAME = 'Knappe Kunibert';

let S = null;          // Spielzustand
let ui = freshUi();
function freshUi() {
  return { targeting: null, attackers: new Set(), blocks: [], selBlocker: null, picks: new Set(), hover: null, lastSeq: 0, endTurn: -1, skipTurn: -1, lastCast: null, stopAll: false, rects: new Map() };
}
// Stops like MTGO: steps where the game halts for you even without an obvious reason
const stops = new Set(store.get('ph.karten.stops', []));

// ---------------------------------------------------------------- Ton (Web Audio, keine Dateien)
let actx = null;
// +5 dB: the common Puddlehold loudness, measured against Siege, Schlammschlacht and Lords
const LOUD = 1.78;
function audioCfg() { return Object.assign({ muted: false, musicOn: true, master: 0.8, music: 0.6, sfx: 0.8 }, store.get('ph.audio', {})); }
function ctx() { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (!document.hidden && (actx.state === 'suspended' || actx.state === 'interrupted')) actx.resume(); return actx; }
// A hidden tab throttles the music timer, so the music would stutter: pause the whole context
// while hidden (moves made meanwhile stay silent) and carry on when the tab comes back.
document.addEventListener('visibilitychange', () => {
  if (!actx) return;
  if (document.hidden) actx.suspend().catch(() => {});
  else actx.resume().catch(() => {});
});
let noiseBuf = null;
function noise(dest, t, dur, freq, q, vol) {
  if (!noiseBuf) {
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest); src.start(t); src.stop(t + dur + 0.02);
}
function sfx(kind) {
  const a = audioCfg();
  if (a.muted || document.hidden) return;
  try {
    ctx();
    const t = actx.currentTime;
    const g = actx.createGain();
    g.connect(actx.destination);
    const vol = 0.18 * LOUD * (a.master ?? 0.8) * (a.sfx ?? 0.8);
    const tone = (f0, f1, dur, type = 'triangle', delay = 0) => {
      const o = actx.createOscillator();
      o.type = type; o.frequency.setValueAtTime(f0, t + delay); o.frequency.exponentialRampToValueAtTime(f1, t + delay + dur);
      const gg = actx.createGain();
      gg.gain.setValueAtTime(0.0001, t + delay); gg.gain.exponentialRampToValueAtTime(vol, t + delay + 0.01); gg.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      o.connect(gg); gg.connect(g); o.start(t + delay); o.stop(t + delay + dur + 0.02);
    };
    if (kind === 'cast') { tone(520, 780, 0.12); tone(780, 1040, 0.1, 'triangle', 0.07); }
    else if (kind === 'land') tone(220, 140, 0.18, 'sine');
    else if (kind === 'hurt') tone(160, 60, 0.22, 'square');
    else if (kind === 'heal') { tone(660, 880, 0.15, 'sine'); tone(880, 1320, 0.15, 'sine', 0.08); }
    else if (kind === 'die') tone(300, 70, 0.35, 'sawtooth');
    else if (kind === 'turn') { tone(392, 392, 0.12, 'sine'); tone(523, 523, 0.18, 'sine', 0.12); }
    else if (kind === 'tap') { noise(g, t, 0.07, 1800, 3, vol * 2.2); tone(180, 120, 0.08, 'sine'); }
    else if (kind === 'mana') { noise(g, t, 0.06, 2200, 4, vol * 2); tone(880, 1320, 0.09, 'sine', 0.03); }
    else if (kind === 'untap') { noise(g, t, 0.18, 900, 1.2, vol * 1.2); tone(300, 420, 0.12, 'sine', 0.05); }
    else if (kind === 'attack') { tone(196, 196, 0.22, 'sawtooth'); tone(262, 262, 0.3, 'sawtooth', 0.16); }
    else if (kind === 'block') { noise(g, t, 0.12, 400, 1, vol * 2.5); tone(140, 90, 0.14, 'square'); }
    else if (kind === 'strike') { noise(g, t, 0.16, 1200, 0.8, vol * 3); tone(220, 70, 0.18, 'square', 0.02); }
    else if (kind === 'win') [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.2, 'triangle', i * 0.12));
    else if (kind === 'lose') [392, 330, 262].forEach((f, i) => tone(f, f * 0.98, 0.3, 'triangle', i * 0.18));
  } catch (e) { /* kein Ton */ }
}

// ---------------------------------------------------------------- Musik (gemeinsame Puddlehold-Melodien)
// The shared cheerful tunes (vendor/puddlehold-music): market swing in the menu, meadow jig at the table.
const music = (() => {
  let gain = null, tunes = null;
  function level() { const a = audioCfg(); return a.muted || !a.musicOn ? 0 : 0.9 * LOUD * (a.master ?? 0.8) * (a.music ?? 0.6); }
  return {
    sync() {
      const v = level();
      if (!v) { if (tunes?.on) { gain.gain.setTargetAtTime(0, actx.currentTime, 0.3); tunes.stop(); } return; }
      try { ctx(); } catch (e) { return; }
      if (!gain) { gain = actx.createGain(); gain.gain.value = 0; gain.connect(actx.destination); tunes = new Tunes(actx, gain, { mood: 'menu', timer: true }); }
      gain.gain.setTargetAtTime(v, actx.currentTime, 0.8);
      tunes.setMood(S ? 'calm' : 'menu');
      if (!tunes.on) tunes.start();
    },
  };
})();

// ---------------------------------------------------------------- Kartenbausteine
// Scene illustrations from tools/cardart.py
const artUrl = (d) => `assets/cards/${d.id}.webp`;
const TYPE_NAME = { figur: 'Kreatur', kniff: 'Spontanzauber', erlass: 'Hexerei', bann: 'Verzauberung', ramsch: 'Artefakt', pfuetze: 'Land' };
const colorVar = (d) => d.type === 'pfuetze' ? 'var(--c-L)' : d.color ? `var(--c-${d.color})` : 'var(--c-X)';
export function pipsHtml(cost) {
  if (!cost) return '';
  const m = cost.match(/^[0-9]+/);
  let h = m ? `<span class="pip c-G">${m[0]}</span>` : '';
  for (const ch of cost.replace(/^[0-9]+/, '')) h += `<span class="pip c-${ch}">${COLORS[ch].sym}</span>`;
  return h;
}
const SYM_KEY = { W: 'W', U: 'T', B: 'J', R: 'B', G: 'M' };
function richText(t) {
  return esc(t).replace(/\{T\}/g, '<span class="pip tap" title="Tappe diese Karte">↻</span>').replace(/\{(\d+)\}/g, '<span class="pip c-G">$1</span>')
    .replace(/\{([WUBRG])\}/g, (_, c) => `<span class="pip c-${SYM_KEY[c]}">${c}</span>`)
    .replace(/^(I{1,3}) – /gm, '<b class="ch">$1</b> ').replace(/^Bonus /, '<b>Bonus</b> ').replace(/\. Bonus /, '. <b>Bonus</b> ').replace(/^Gefolge – /, '<b>Gefolge</b> – ')
    .replace(/\n/g, '<br>');
}
function typeLine(d) {
  let t = TYPE_NAME[d.type];
  if (d.artifact) t = 'Artefaktkreatur';
  if (d.legend) t = (t === 'Artefakt' ? 'Legendäres ' : 'Legendäre ') + t;
  if (d.token) t = 'Spielstein-Kreatur';
  if (d.aura) t += ' – Aura';
  if (d.saga) t += ' – Sage';
  if (d.equip) t += ' – Ausrüstung';
  if (d.sub && d.type === 'figur') t += ' – ' + d.sub;
  if (d.basic) t = 'Standardland – ' + COLORS[d.color].name;
  if (d.realm && !d.token) t += ' · ' + REALMS[d.realm].name;
  return t;
}
// Small cards have room for one short word; gallery and large cards show the full type line.
// Legendary cards show that by their golden frame.
function shortType(d) {
  if (d.basic) return 'Land';
  if (d.type === 'figur') return d.sub || 'Kreatur';
  if (d.saga) return 'Sage';
  if (d.aura) return 'Aura';
  if (d.type === 'kniff') return 'Spontan';
  return TYPE_NAME[d.type];
}
function cardEl(id, size = '', live = null) {
  const d = CARDS[id];
  const el = document.createElement('div');
  el.className = 'card ' + size + (d.realm ? ' realm-' + d.realm : '') + (d.legend ? ' legend' : '') + (d.type === 'figur' ? ' cr' : '');
  el.style.setProperty('--cc', colorVar(d));
  const kws = live ? [...live.kw] : (d.kw || []);
  const kwHtml = kws.length ? `<p class="kwl">${kws.map(k => `<b>${KEYWORDS[k][0]}</b>`).join(', ')}${size === 'big' ? '<br>' + kws.map(k => `<span class="fl">${KEYWORDS[k][0]}: ${KEYWORDS[k][1]}</span>`).join('<br>') : ''}</p>` : '';
  const pt = d.type === 'figur' ? (live ? `${live.p}/${live.t}` : `${d.p}/${d.t}`) : '';
  const ptCls = live && d.type === 'figur' ? (live.p + live.t > d.p + d.t ? ' up' : live.p + live.t < d.p + d.t ? ' down' : '') : '';
  // Only the large card has room for the cost next to the name. Elsewhere cost and
  // power/toughness sit on the picture, so name and type line keep their full width.
  const cost = `<span class="cost">${pipsHtml(d.cost)}</span>`;
  const ptHtml = pt ? `<div class="pt${ptCls}">${pt}</div>` : '';
  const big = size === 'big', small = size === '';
  el.innerHTML = `<div class="inner">
    <div class="ct"><span class="nm">${esc(d.name)}</span>${big ? cost : ''}</div>
    <div class="art"><img src="${artUrl(d)}" alt="" draggable="false">${big ? '' : cost}${small ? ptHtml : ''}</div>
    <div class="ty">${esc(small ? shortType(d) : typeLine(d))}</div>
    <div class="tx">${kwHtml}${d.text ? `<p>${richText(d.text)}</p>` : ''}${live?.extra || ''}${d.flavor ? `<p class="fl">${esc(d.flavor)}</p>` : ''}</div>
  </div>${small ? '' : ptHtml}`;
  return el;
}

// Vorschau / Zoom
function liveInfo(p) {
  if (!p || !S.bf.includes(p)) return null;
  const s = E.stats(S, p);
  const bits = [];
  if (p.dmg) bits.push(`Schaden: ${p.dmg}`);
  if (p.counters) bits.push(`+1/+1-Marken: +${p.counters}/+${p.counters}`);
  if (p.temp.length) bits.push('Bis Zugende verändert');
  const att = S.bf.filter(a => a.attachedTo === p.iid).map(a => CARDS[a.card.id].name);
  if (att.length) bits.push('Angehängt: ' + att.join(', '));
  const host = p.attachedTo != null && E.perm(S, p.attachedTo);
  if (host) bits.push('Angelegt an: ' + CARDS[host.card.id].name);
  if (p.tapped) bits.push('Getappt');
  if (p.sick && E.isCreature(p) && !s.kw.has('eilig')) bits.push('Einsatzverzögerung');
  if (p.frozen) bits.push('Enttappt sich im nächsten Zug nicht');
  s.extra = bits.length ? `<p class="fl">${esc(bits.join(' · '))}</p>` : '';
  return s;
}
function showPreview(id, p = null) {
  ui.hover = { id, iid: p?.iid ?? null };
  const box = $('#preview');
  box.innerHTML = '';
  box.appendChild(cardEl(id, 'big', liveInfo(p)));
}
function showZoom(id, p = null) {
  const z = $('#zoom');
  z.innerHTML = '';
  z.appendChild(cardEl(id, 'big', liveInfo(p)));
  z.hidden = false;
}
$('#zoom').addEventListener('click', () => { $('#zoom').hidden = true; });

let pressTimer = null, suppressClick = false;
function hookCard(el, id, getPerm, onClick) {
  el.addEventListener('mouseenter', () => showPreview(id, getPerm?.()));
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); showZoom(id, getPerm?.()); });
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { suppressClick = true; showZoom(id, getPerm?.()); }, 450);
  });
  const cancel = () => clearTimeout(pressTimer);
  el.addEventListener('pointerup', cancel); el.addEventListener('pointerleave', cancel); el.addEventListener('pointercancel', cancel);
  el.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; return; }
    onClick?.(e);
  });
}

// ---------------------------------------------------------------- Menü
function initMenu() {
  const colors = $('#colors');
  for (const [c, info] of Object.entries(COLORS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.v = c;
    b.innerHTML = `<img src="assets/art/pfuetze_${c}.png" alt=""><span>${info.name}</span>`;
    b.title = info.faction;
    b.addEventListener('click', () => {
      const i = cfg.colors.indexOf(c);
      if (i >= 0) { if (cfg.colors.length > 1) cfg.colors.splice(i, 1); }
      else { cfg.colors.push(c); if (cfg.colors.length > 2) cfg.colors.shift(); }
      syncMenu();
    });
    colors.appendChild(b);
  }
  for (const seg of ['mode', 'decktype', 'edition']) {
    $('#' + seg).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      cfg[seg] = b.dataset.v; syncMenu();
    });
  }
  $('#btn-play').addEventListener('click', startGame);
  const build = () => openBuilder(builderHelpers(), cfg.decktype === 'own' ? cfg.deckId : null);
  $('#btn-build').addEventListener('click', build);
  $('#btn-build2').addEventListener('click', build);
  $('#own-deck').addEventListener('change', (e) => { cfg.deckId = e.target.value; syncMenu(); });
  $('#btn-account').addEventListener('click', () => showAccount());
  Decks.onChange(() => { if (!$('#menu').hidden) syncMenu(); });
  if (Acct.session()) Decks.sync().catch(() => {});
  $('#btn-rules').addEventListener('click', showRules);
  $('#btn-cards').addEventListener('click', showGallery);
  syncMenu();
}
const FACTION_HINT = {
  W: 'Mönche, Leben und Exil', T: 'Karten ziehen, Ablehnen und Zurückschicken', J: 'Todesberührung, Gift und Leben stehlen',
  B: 'Schnelle Bauern, Eile und Explosionen', M: 'Große Tiere, Trampelschaden und mehr Länder',
};
function syncMenu() {
  for (const seg of ['mode', 'decktype', 'edition']) for (const b of document.querySelectorAll(`#${seg} button`)) b.classList.toggle('active', b.dataset.v === cfg[seg]);
  for (const b of document.querySelectorAll('#colors button')) b.classList.toggle('active', cfg.colors.includes(b.dataset.v));
  $('#mode-hint').textContent = cfg.mode === '1v1' ? 'Du gegen eine KI. Je 20 Leben.' : `Du und ${ALLY_NAME} (KI) gegen zwei KI-Gegner. Jedes Team teilt sich 30 Leben und einen Zug.`;
  $('#color-hint').textContent = cfg.colors.map(c => `${COLORS[c].faction}: ${FACTION_HINT[c]}`).join(' · ') + (cfg.colors.length < 2 ? ' · Wähle eine zweite Farbe.' : '');
  const own = cfg.decktype === 'own';
  const decks = Decks.all();
  if (own && !Decks.get(cfg.deckId)) cfg.deckId = decks[0]?.id || null;
  const sel = $('#own-deck');
  sel.innerHTML = decks.length ? decks.map((d) => `<option value="${d.id}">${esc(d.name)} (${Decks.size(d)})</option>`).join('') : '<option value="">Noch keine Decks</option>';
  sel.value = cfg.deckId || '';
  $('#own-row').hidden = !own;
  const od = own ? Decks.get(cfg.deckId) : null;
  const probs = od ? Decks.problems(od) : [];
  $('#deck-hint').textContent = own
    ? (od ? (probs.length ? 'Noch nicht spielbar: ' + probs[0] : `${Decks.size(od)} Karten, Farben: ${Decks.colorsOf(od).map(c => COLORS[c].name).join(', ') || 'farblos'}.`) : 'Baue im Deckbau ein Deck mit mindestens 60 Karten.')
    : '40 Karten: 24 Zauber und 16 Länder. Die wilde Mischung zieht jedes Mal andere Karten.';
  $('#colors').closest('.field').hidden = own;
  const s = Acct.session();
  $('#btn-account').textContent = s ? `☁ Angemeldet als ${s.name}` : '☁ Puddlehold-Konto: nicht angemeldet (Decks nur auf diesem Gerät)';
  $('#btn-play').disabled = own ? !od || probs.length > 0 : cfg.colors.length !== 2;
  $('#edition-hint').textContent = {
    basis: 'Das Grundspiel: 81 Karten aus dem Königreich.',
    reiche: 'Neu: Königreich, Sultanat und Shogunat. Mit Bonus, Sagen, historischen Zaubern und legendären Hexereien.',
    alle: 'Grundspiel und Die drei Reiche gemischt.',
  }[cfg.edition];
  store.set('ph.karten', cfg);
}

function randomPair(avoid = []) {
  const cs = Object.keys(COLORS);
  let a, b, guard = 0;
  do {
    a = cs[Math.floor(Math.random() * 5)];
    do b = cs[Math.floor(Math.random() * 5)]; while (b === a);
  } while (guard++ < 20 && avoid.some(p => p.includes(a) && p.includes(b)));
  return [a, b];
}
function buildDeck(pair) { return cfg.decktype === 'random' ? randomDeck(pair[0], pair[1], Math.random, cfg.edition) : coreDeck(pair[0], pair[1], cfg.edition); }

// ---------------------------------------------------------------- Deckbau und Konto
function builderHelpers() {
  return { cardEl, showZoom, esc, pipsHtml, showOverlay, hideOverlay, showAccount,
    onExit: (id) => { if (id) { cfg.decktype = 'own'; cfg.deckId = id; } syncMenu(); } };
}

function accountForm(fields, submit, label) {
  const f = document.createElement('form');
  f.className = 'acct-form';
  f.innerHTML = fields.map(([id, lab, type, ac]) => `<label>${lab}<input id="${id}" type="${type}" autocomplete="${ac}" required></label>`).join('') +
    `<p class="acct-err" hidden></p><div class="ov-actions"><button type="submit" class="btn gold">${label}</button></div>`;
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = f.querySelector('.acct-err');
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true; err.hidden = true;
    try { await submit(Object.fromEntries(fields.map(([id]) => [id, f.querySelector('#' + id).value]))); }
    catch (x) { err.textContent = x.code ? Acct.errorText(x) : x.message; err.hidden = false; }
    finally { btn.disabled = false; }
  });
  return f;
}

function showCode(name, code, after) {
  showOverlay(`<h2>Dein Wiederherstellungscode</h2>
    <p>Konto <b>${esc(name)}</b>. Schreib dir diesen Code auf. Er wird nur jetzt angezeigt und ist der einzige Weg zurück, wenn du dein Passwort vergisst.</p>
    <p class="rec-code">${esc(code)}</p>`, [['Code kopieren', () => { navigator.clipboard?.writeText(code).catch(() => {}); }], ['Ich habe ihn notiert', () => { hideOverlay(); after?.(); }, 'gold']]);
}

function showAccount(tab = 'login') {
  const s = Acct.session();
  const box = document.createElement('div');
  box.className = 'acct';
  const done = () => { Decks.sync().catch(() => {}); syncMenu(); };
  if (s) {
    box.innerHTML = `<h2>Konto</h2><p>Angemeldet als <b>${esc(s.name)}</b>. Das ist dein Puddlehold-Konto, dasselbe wie in Raid. Deine Decks (${Decks.all().length}) werden darin gespeichert und auf allen Geräten abgeglichen. Abmelden gilt für beide Spiele.</p><p class="acct-err" hidden></p>`;
    const err = box.querySelector('.acct-err');
    showOverlay(box, [
      ['Jetzt abgleichen', async () => { try { await Decks.sync(); err.textContent = 'Abgeglichen.'; } catch (x) { err.textContent = Acct.errorText(x); } err.hidden = false; syncMenu(); }],
      ['Abmelden', async () => { await Acct.logout(); hideOverlay(); syncMenu(); }],
      ['Konto löschen', () => {
        const d = document.createElement('div');
        d.innerHTML = '<h2>Konto löschen</h2><p>Das Puddlehold-Konto wird endgültig gelöscht, mit deinen Decks und deinen Raid-Helden in der Cloud. Die Decks auf diesem Gerät bleiben.</p>';
        d.appendChild(accountForm([['a-pw', 'Passwort zur Bestätigung', 'password', 'current-password']], async (v) => { await Acct.deleteAccount(v['a-pw']); hideOverlay(); syncMenu(); }, 'Endgültig löschen'));
        showOverlay(d, [['Abbrechen', hideOverlay]]);
      }],
      ['Schließen', hideOverlay, 'gold'],
    ]);
    return;
  }
  const tabs = { login: 'Anmelden', register: 'Neues Konto', recover: 'Passwort vergessen' };
  box.innerHTML = `<h2>Konto</h2><p>Ein Puddlehold-Konto für alle Spiele: Hast du eins in Raid, melde dich hier einfach mit demselben Namen und Passwort an. Deine Decks liegen dann auf allen Geräten bereit. Nur Name und Passwort, keine E-Mail. Das Passwort verlässt deinen Browser nie.</p>
    <div class="seg acct-tabs">${Object.entries(tabs).map(([k, l]) => `<button type="button" data-t="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>`;
  box.querySelector('.acct-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showAccount(b.dataset.t); });
  if (tab === 'login') {
    box.appendChild(accountForm([['a-name', 'Name', 'text', 'username'], ['a-pw', 'Passwort', 'password', 'current-password']], async (v) => {
      await Acct.login(v['a-name'].trim(), v['a-pw']); hideOverlay(); done();
    }, 'Anmelden'));
  } else if (tab === 'register') {
    box.appendChild(accountForm([['a-name', 'Name (3–16 Zeichen)', 'text', 'username'], ['a-pw', `Passwort (mindestens ${Acct.MIN_PASSWORD} Zeichen)`, 'password', 'new-password'], ['a-pw2', 'Passwort wiederholen', 'password', 'new-password']], async (v) => {
      if (v['a-pw'].length < Acct.MIN_PASSWORD) throw new Error(`Das Passwort braucht mindestens ${Acct.MIN_PASSWORD} Zeichen.`);
      if (v['a-pw'] !== v['a-pw2']) throw new Error('Die Passwörter stimmen nicht überein.');
      const r = await Acct.register(v['a-name'].trim(), v['a-pw']);
      showCode(r.name, r.code, done);
    }, 'Konto anlegen'));
  } else {
    box.appendChild(accountForm([['a-name', 'Name', 'text', 'username'], ['a-code', 'Wiederherstellungscode', 'text', 'off'], ['a-pw', `Neues Passwort (mindestens ${Acct.MIN_PASSWORD} Zeichen)`, 'password', 'new-password']], async (v) => {
      if (v['a-pw'].length < Acct.MIN_PASSWORD) throw new Error(`Das Passwort braucht mindestens ${Acct.MIN_PASSWORD} Zeichen.`);
      const r = await Acct.recover(v['a-name'].trim(), v['a-code'], v['a-pw']);
      showCode(r.name, r.code, done);
    }, 'Passwort neu setzen'));
  }
  showOverlay(box, [['Schließen', hideOverlay]]);
  box.querySelector('input')?.focus();
}

function startGame() {
  const od = cfg.decktype === 'own' ? Decks.get(cfg.deckId) : null;
  if (cfg.decktype === 'own' ? !od || Decks.problems(od).length : cfg.colors.length !== 2) return;
  const names = [...OPP_NAMES].sort(() => Math.random() - 0.5);
  const mine = od ? Decks.colorsOf(od).slice(0, 2) : [...cfg.colors];
  const players = [{ name: 'Du', deck: od ? Decks.toList(od) : buildDeck(mine), ctrl: 'human', deckName: od ? od.name : mine.join('') }];
  if (cfg.mode === '2v2') {
    const ally = randomPair([mine]);
    players.push({ name: ALLY_NAME, deck: buildDeck(ally), ctrl: 'ai', deckName: ally.join('') });
    const o1 = randomPair(), o2 = randomPair([o1]);
    players.push({ name: names[0], deck: buildDeck(o1), ctrl: 'ai', deckName: o1.join('') });
    players.push({ name: names[1], deck: buildDeck(o2), ctrl: 'ai', deckName: o2.join('') });
  } else {
    const o = randomPair();
    players.push({ name: names[0], deck: buildDeck(o), ctrl: 'ai', deckName: o.join('') });
  }
  const stopAll = ui.stopAll;
  ui = freshUi(); ui.stopAll = stopAll;
  S = E.createGame({ mode: cfg.mode, players });
  ui.lastSeq = S.evSeq || 0;
  music.sync();
  $('#menu').hidden = true; $('#game').hidden = false;
  $('#preview').innerHTML = '<div class="placeholder">Fahre über eine Karte, um sie groß zu sehen. Rechtsklick oder langes Drücken zeigt sie bildschirmfüllend.</div>';
  hideOverlay();
  render();
  pump();
}

// ---------------------------------------------------------------- Spielfluss
let pumping = false;
const whoActs = () => S.pending[0]?.pid ?? S.priority;

function fallbackAction(pid) {
  const p = S.pending[0];
  const pl = S.players[pid];
  if (!p) return { type: 'pass' };
  switch (p.type) {
    case 'mulligan': return { type: 'keep' };
    case 'bottom': return { type: 'bottom', iids: pl.hand.slice(0, p.n).map(c => c.iid) };
    case 'discard': return { type: 'discard', iids: pl.hand.slice(0, Math.min(p.n, pl.hand.length)).map(c => c.iid) };
    case 'target': return { type: 'target', targets: p.specs.map(s => s.upTo ? null : E.legalTargets(S, pid, s, p.trig.src.iid)[0] || null) };
    case 'attackers': return { type: 'attackers', iids: [] };
    case 'blockers': return { type: 'blockers', blocks: [] };
  }
  return { type: 'pass' };
}

function autoPass(pid) {
  const acts = E.getActions(S, pid);
  if (acts.length <= 1) return true;
  if (ui.stopAll) return false;
  if (ui.endTurn === S.turn && E.isActive(S, pid)) return true;
  if (ui.skipTurn === S.turn && !E.isActive(S, pid)) return true;
  const top = E.topOfStack(S);
  if (top) return S.players[top.ctrl].team === S.players[pid].team;
  const usable = acts.some(a => a.type === 'cast' || a.type === 'activate' || a.type === 'equip' || a.type === 'land');
  if (!usable) return true;
  if (stops.has(S.step)) return false;
  if (E.isActive(S, pid)) {
    if (S.step === 'main1' || S.step === 'main2') return false;
    if (S.step === 'blockers' && S.combat?.attackers.length) return false;
    return true;
  }
  if ((S.step === 'attackers' || S.step === 'blockers') && S.combat?.attackers.length) return false;
  if (S.step === 'end') return false;
  return true;
}

async function pump() {
  if (pumping || !S) return;
  pumping = true;
  let n = 0;
  try {
    while (S && !S.over) {
      await hold();
      if (!S || S.over) break;
      const pid = whoActs();
      if (pid == null) break;
      const pl = S.players[pid];
      if (pl.ctrl === 'ai') {
        let a;
        try { a = aiAct(S, pid); } catch (e) { console.error(e); a = fallbackAction(pid); }
        const visible = a && a.type !== 'pass' && !(a.type === 'attackers' && !a.iids.length) && !(a.type === 'blockers' && !a.blocks.length) && a.type !== 'keep';
        if (visible) { render(); await sleep(a.type === 'blockers' || a.type === 'attackers' ? 650 : 750); if (!S) break; }
        try { E.act(S, pid, a); } catch (e) {
          console.error(e);
          try { E.act(S, pid, fallbackAction(pid)); } catch (e2) { console.error(e2); break; }
        }
        if (visible) render();
        else if (++n % 25 === 0) { render(); await sleep(0); }
        await beat();
        continue;
      }
      // Mensch
      if (!S.pending.length && S.priority === pid && autoPass(pid)) {
        E.act(S, pid, { type: 'pass' });
        if (++n % 25 === 0) { render(); await sleep(0); }
        await beat();
        continue;
      }
      if (S.pending[0]?.pid === pid && S.pending[0].type === 'attackers' && (ui.endTurn === S.turn || ui.skipTurn === S.turn)) {
        E.act(S, pid, { type: 'attackers', iids: [] });
        continue;
      }
      break;
    }
  } finally { pumping = false; }
  render();
  if (S?.over) showEnd();
}

// The game menu pauses the table: the AI waits until it closes.
let paused = false;
async function hold() { while (paused && S) await sleep(120); }

// Give combat its moment: show lunges and blocks before the game moves on.
async function beat() {
  if (!S) return;
  const fresh = S.events.filter(e => e.seq > ui.lastSeq);
  if (!fresh.some(e => e.k === 'strike' || e.k === 'attack' || e.k === 'block')) return;
  const hits = fresh.filter(e => e.k === 'strike').length;
  render();
  await sleep(hits ? 650 + Math.min(hits, 6) * 110 : 450);
}

function humanAct(a) {
  try { E.act(S, ME, a); }
  catch (e) { flashPrompt(e.message); return; }
  ui.targeting = null;
  render();
  pump();
}
function flashPrompt(msg) {
  const p = $('#prompt');
  p.innerHTML = `<b>${esc(msg)}</b>`;
}

// ---------------------------------------------------------------- Zielwahl
const refKey = (r) => r ? `${r.k}:${r.k === 'perm' ? r.iid : r.k === 'player' ? r.id : r.sid}` : '';
function currentTargetSpec() {
  const p = S.pending[0];
  if (p && p.pid === ME && p.type === 'target') {
    if (!ui.targeting || ui.targeting.pending !== p) ui.targeting = { pending: p, specs: p.specs, chosen: [], src: p.trig.src.iid, name: CARDS[p.trig.src.card.id].name };
  }
  const t = ui.targeting;
  if (!t) return null;
  const spec = t.specs[t.chosen.length];
  if (!spec) return null;
  const legal = E.legalTargets(S, ME, spec, t.src).filter(r => !t.chosen.some(c => refKey(c) === refKey(r)));
  return { spec, legal: new Set(legal.map(refKey)), list: legal };
}
function chooseTarget(r) {
  const t = ui.targeting;
  t.chosen.push(r);
  if (t.chosen.length < t.specs.length) { render(); return; }
  if (t.pending) humanAct({ type: 'target', targets: t.chosen });
  else humanAct({ ...t.action, targets: t.chosen });
}
function specText(spec) {
  const what = { creature: 'eine Kreatur', any: 'ein Ziel (Kreatur oder Spieler)', player: 'einen Spieler', spell: 'einen Zauber auf dem Stapel', artbann: 'ein Artefakt oder eine Verzauberung', land: 'ein Land' }[spec.what];
  const bits = [];
  if (spec.ctrl === 'opp') bits.push(spec.what === 'player' ? 'Gegner' : 'eines Gegners');
  if (spec.ctrl === 'mine') bits.push('von dir');
  if (spec.minPow) bits.push(`mit Stärke ${spec.minPow}+`);
  if (spec.flying) bits.push('mit Fliegend');
  if (spec.combat) bits.push('die angreift oder blockt');
  return what + (bits.length ? ' ' + bits.join(' ') : '');
}
function startAction(a, name, srcIid) {
  if (!a.specs || !a.specs.length) { humanAct({ ...a, targets: [] }); return; }
  ui.targeting = { action: a, specs: a.specs, chosen: [], src: srcIid, name };
  render();
}

// ---------------------------------------------------------------- Klicks
function myActions() { return S && !S.over && whoActs() === ME ? E.getActions(S, ME) : []; }

function onHandClick(card) {
  const pend = S.pending[0];
  if (pend && pend.pid === ME && (pend.type === 'discard')) {
    if (ui.picks.has(card.iid)) ui.picks.delete(card.iid); else if (ui.picks.size < pend.n) ui.picks.add(card.iid);
    render(); return;
  }
  if (ui.targeting) return;
  const acts = myActions();
  const a = acts.find(x => (x.type === 'cast' || x.type === 'land') && x.iid === card.iid);
  if (!a) {
    const d = CARDS[card.id];
    if (S.priority === ME && !S.pending.length) flashPrompt(whyNot(d));
    return;
  }
  if (a.type === 'land') { sfx('land'); humanAct(a); return; }
  ui.lastCast = card.id;
  const d = CARDS[card.id];
  const kick = acts.find(x => x.type === 'cast' && x.iid === card.iid && x.kicked);
  const plain = acts.find(x => x.type === 'cast' && x.iid === card.iid && !x.kicked);
  if (kick) {
    const go = (x) => { hideOverlay(); startAction(x, d.name + (x.kicked ? ' (Bonus)' : ''), card.iid); };
    const box = document.createElement('div');
    box.innerHTML = `<h2>${esc(d.name)}</h2><p>Mit <b>Bonus</b> zahlst du zusätzlich ${pipsHtml(d.kicker)} und bekommst den stärkeren Effekt.</p>`;
    box.appendChild(cardEl(card.id, 'big'));
    const opts = [[`Mit Bonus (${cmc(E.addCost(d.cost, d.kicker))} Mana)`, () => go(kick), 'gold']];
    if (plain) opts.push(['Ohne Bonus', () => go(plain)]);
    opts.push(['Abbrechen', hideOverlay]);
    showOverlay(box, opts);
    return;
  }
  startAction(a, d.name, card.iid);
}
function whyNot(d) {
  const sorcery = E.isActive(S, ME) && (S.step === 'main1' || S.step === 'main2') && !S.stack.length;
  if (d.type === 'pfuetze') return sorcery ? 'Du hast in diesem Zug schon ein Land gespielt.' : 'Länder nur in deiner eigenen Hauptphase.';
  if (d.type !== 'kniff' && !sorcery) return `${TYPE_NAME[d.type]}: nur in deiner Hauptphase bei leerem Stapel.`;
  if (!E.canPay(S, ME, d.cost)) return 'Nicht genug Mana.';
  return 'Kein gültiges Ziel.';
}

function onPermClick(p) {
  const ts = currentTargetSpec();
  if (ts) { const r = { k: 'perm', iid: p.iid }; if (ts.legal.has(refKey(r))) chooseTarget(r); return; }
  const pend = S.pending[0];
  if (pend && pend.pid === ME && pend.type === 'attackers') {
    if (!E.attackOptions(S, ME).includes(p)) return;
    if (ui.attackers.has(p.iid)) ui.attackers.delete(p.iid); else ui.attackers.add(p.iid);
    render(); return;
  }
  if (pend && pend.pid === ME && pend.type === 'blockers') {
    const existing = ui.blocks.findIndex(b => b[0] === p.iid);
    if (p.ctrl === ME) {
      if (existing >= 0) { ui.blocks.splice(existing, 1); ui.selBlocker = null; render(); return; }
      if (E.blockOptions(S, ME).includes(p)) { ui.selBlocker = ui.selBlocker === p.iid ? null : p.iid; render(); }
      return;
    }
    if (p.attacking && ui.selBlocker != null) {
      const b = E.perm(S, ui.selBlocker);
      if (E.canBlock(S, b, p)) { ui.blocks.push([b.iid, p.iid]); ui.selBlocker = null; render(); }
      else flashPrompt(`${CARDS[b.card.id].name} kann ${CARDS[p.card.id].name} nicht blocken (Fliegend?).`);
    }
    return;
  }
  const acts = myActions().filter(x => (x.type === 'activate' || x.type === 'equip') && x.iid === p.iid);
  if (acts.length) { startAction(acts[0], CARDS[p.card.id].name, p.iid); return; }
  if (p.ctrl === ME && E.canTapForMana(S, ME, p.iid)) { humanAct({ type: 'mana', iid: p.iid }); return; }
  if (p.ctrl === ME && E.isLand(p) && !p.tapped && whoActs() !== ME) flashPrompt('Mana nur, wenn du Priorität hast.');
}
function onPlayerClick(pid) {
  const ts = currentTargetSpec();
  if (!ts) return;
  const r = { k: 'player', id: pid };
  if (ts.legal.has(refKey(r))) chooseTarget(r);
}

// ---------------------------------------------------------------- Darstellung
const STEP_SHOW = ['upkeep', 'draw', 'main1', 'combatBegin', 'attackers', 'blockers', 'damage', 'combatEnd', 'main2', 'end'];
function render() {
  if (!S) return;
  renderTop();
  renderSides();
  renderHand();
  renderMid();
  renderSidebar();
  processEvents();
  if (ui.hover) {
    const p = ui.hover.iid != null ? E.perm(S, ui.hover.iid) : null;
    if (ui.hover.iid == null || p) showPreview(ui.hover.id, p);
  }
}

function renderTop() {
  const ti = $('#turninfo');
  const mineTurn = E.isActive(S, ME);
  const rel = mineTurn ? (S.teams[S.active].players.length > 1 ? 'Euer Zug' : 'Dein Zug') : `Am Zug: ${esc(E.teamName(S, S.active))}`;
  ti.className = mineTurn ? 'mine' : 'theirs';
  ti.innerHTML = `<span class="tnum">Zug ${S.turn}</span><span class="twho">${rel}</span>`;
  const ol = $('#steps');
  ol.innerHTML = STEP_SHOW.map(s => `<li data-step="${s}" class="${s === S.step || (s === 'damage' && S.step === 'firstDamage') ? 'now' : ''}${stops.has(s) ? ' stop' : ''}" title="Klicken: hier immer anhalten (Stopp)">${E.STEP_LABEL[s]}</li>`).join('');
  sys.refresh();
  $('#opt-stop').checked = ui.stopAll;
}

function renderSides() {
  ui.rects = new Map([...document.querySelectorAll('#board .perm[data-iid]')].map(el => [+el.dataset.iid, { r: el.getBoundingClientRect(), html: el.outerHTML }]));
  const opp = $('#opp-side'), mine = $('#my-side');
  opp.innerHTML = ''; mine.innerHTML = '';
  const myTeam = S.players[ME].team;
  const oppIds = S.players.filter(p => p.team !== myTeam).map(p => p.id);
  const allyIds = S.players.filter(p => p.team === myTeam && p.id !== ME).map(p => p.id);
  for (const pid of oppIds) opp.appendChild(zoneEl(pid, true));
  for (const pid of allyIds) { const z = zoneEl(pid, false); z.classList.add('ally'); mine.appendChild(z); }
  mine.appendChild(zoneEl(ME, false));
}

function zoneEl(pid, top) {
  const pl = S.players[pid];
  const team = S.teams[pl.team];
  const z = document.createElement('div');
  const acts = !S.over && whoActs() === pid;
  z.className = 'zone' + (pl.team === S.active ? ' active-turn' : '') + (acts ? ' prio' : '');
  z.dataset.team = pl.team;
  z.dataset.pid = pid;
  const ts = currentTargetSpec();
  const pr = { k: 'player', id: pid };
  const tgt = ts && ts.legal.has(refKey(pr));
  const head = document.createElement('div');
  head.className = 'zhead' + (tgt ? ' target-ok' : '');
  const lifeLabel = S.mode === '2v2' ? `♥ ${team.life}` : `♥ ${team.life}`;
  head.innerHTML = `<span class="life${S.mode === '2v2' ? ' team' : ''}" data-life="${pl.team}" title="${S.mode === '2v2' ? 'Gemeinsames Leben des Teams' : 'Leben'}">${lifeLabel}</span>
    <span class="zname">${esc(pl.name)}</span>
    ${pl.team === S.active ? '<span class="tag turn" title="Dieses Team ist am Zug">am Zug</span>' : ''}
    ${acts ? `<span class="tag act" title="Muss gerade entscheiden (Priorität)">${pid === ME ? 'du entscheidest' : 'entscheidet …'}</span>` : ''}
    <span class="cost">${pl.colors.map(c => `<span class="pip c-${c}">${COLORS[c].sym}</span>`).join('')}</span>
    ${E.poolSize(pl) ? `<span class="pool" title="Manapool: leert sich am Ende des Schritts">${E.MANA_KEYS.map(k => `<span class="pip c-${k === 'A' ? 'X' : k}">${k === 'A' ? '✶' : COLORS[k].sym}</span>`.repeat(pl.pool[k])).join('')}</span>` : ''}
    <span class="zstat">Hand <b>${pl.hand.length}</b> · Bibliothek <b>${pl.library.length}</b> · <a href="#" class="gy">Friedhof <b>${pl.graveyard.length}</b></a></span>`;
  head.addEventListener('click', (e) => {
    if (e.target.closest('.gy')) { e.preventDefault(); showGraveyard(pid); return; }
    onPlayerClick(pid);
  });
  const crRow = document.createElement('div'); crRow.className = 'row creatures';
  const lRow = document.createElement('div'); lRow.className = 'row lands';
  const perms = S.bf.filter(p => p.ctrl === pid);
  const nonLand = perms.filter(p => !E.isLand(p) && !(p.attachedTo != null && E.perm(S, p.attachedTo)));
  for (const p of nonLand) crRow.appendChild(permStack(p));
  if (!nonLand.length) crRow.innerHTML = '<div class="empty-row">Noch keine Kreaturen.</div>';
  for (const p of perms.filter(E.isLand)) lRow.appendChild(landEl(p));
  z.appendChild(head);
  if (top) { z.appendChild(lRow); z.appendChild(crRow); } else { z.appendChild(crRow); z.appendChild(lRow); }
  return z;
}

// A permanent with its equipment and auras: they lie under it, peeking out above with their name,
// and stay clickable (targets such as artifact removal, equip).
function permStack(p) {
  const att = S.bf.filter(a => a.attachedTo === p.iid);
  if (!att.length) return permEl(p);
  const st = document.createElement('div');
  st.className = 'pstack';
  st.style.setProperty('--n', att.length);
  att.forEach((a, i) => {
    const el = permEl(a);
    el.classList.add('under');
    el.style.setProperty('--i', i);
    const d = CARDS[a.card.id];
    el.insertAdjacentHTML('afterbegin', `<div class="uname" title="${esc(d.name)} ist an ${esc(CARDS[p.card.id].name)} angelegt">${d.equip ? '⚔' : '✦'} ${esc(d.name)}</div>`);
    st.appendChild(el);
  });
  st.appendChild(permEl(p));
  return st;
}

function permEl(p) {
  const d = CARDS[p.card.id];
  const el = document.createElement('div');
  el.className = 'perm';
  el.dataset.iid = p.iid;
  el.style.setProperty('--cc', colorVar(d));
  const isCr = E.isCreature(p);
  const s = isCr ? E.stats(S, p) : null;
  if (p.tapped) el.classList.add('tapped');
  if (isCr && p.sick && !s.kw.has('eilig')) el.classList.add('sick');
  if (p.attacking) el.classList.add('attacking');
  if (p.blocking != null) el.classList.add('blocking');
  // Hervorhebungen je Modus
  const pend = S.pending[0];
  const ts = currentTargetSpec();
  if (ts) { if (ts.legal.has(refKey({ k: 'perm', iid: p.iid }))) el.classList.add('target-ok'); }
  else if (pend?.pid === ME && pend.type === 'attackers') {
    if (ui.attackers.has(p.iid)) el.classList.add('sel');
    else if (E.attackOptions(S, ME).includes(p)) el.classList.add('can');
  } else if (pend?.pid === ME && pend.type === 'blockers') {
    if (ui.selBlocker === p.iid) el.classList.add('sel');
    else if (p.ctrl === ME && E.blockOptions(S, ME).includes(p) && !ui.blocks.some(b => b[0] === p.iid)) el.classList.add('can');
    if (p.attacking && ui.selBlocker != null && E.canBlock(S, E.perm(S, ui.selBlocker), p)) el.classList.add('target-ok');
  } else if (myActions().some(a => (a.type === 'activate' || a.type === 'equip') && a.iid === p.iid)) el.classList.add('can');

  const badges = [];
  if (isCr && p.dmg) badges.push(`<span class="badge dmg">−${p.dmg}</span>`);
  if (p.counters) badges.push(`<span class="badge">+${p.counters}</span>`);
  if (isCr && p.sick && !s.kw.has('eilig')) badges.push('<span class="badge zz" title="Einsatzverzögerung">zZ</span>');
  if (p.frozen) badges.push('<span class="badge zz" title="Erholt sich nicht">❄</span>');
  if (d.saga) badges.push(`<span class="badge lore" title="Kunde-Marken: Kapitel ${p.lore} von ${d.saga.length}">${E.ROMAN[p.lore - 1] || '–'}/${E.ROMAN[d.saga.length - 1]}</span>`);
  if (p.kicked) badges.push('<span class="badge" title="Mit Bonus gewirkt">B+</span>');
  const myBlock = ui.blocks.find(b => b[0] === p.iid);
  if (myBlock) badges.push(`<span class="badge blk">→ ${esc(CARDS[E.perm(S, myBlock[1])?.card.id]?.name || '')}</span>`);
  if (p.blocking != null) badges.push('<span class="badge blk">blockt</span>');
  if (p.attacking && S.combat) {
    const nb = (S.combat.order[p.iid] || []).length + ui.blocks.filter(b => b[1] === p.iid).length;
    badges.push(`<span class="badge atk">${nb ? 'geblockt ×' + nb : 'greift an'}</span>`);
  }
  el.innerHTML = `<div class="pic"><img src="${artUrl(d)}" alt="" draggable="false"></div>
    <div class="pname">${esc(d.name)}</div><div class="frame"></div>
    ${badges.length ? `<div class="badges">${badges.join('')}</div>` : ''}
    ${isCr ? `<div class="pt${s.p + s.t > d.p + d.t ? ' up' : s.p + s.t < d.p + d.t ? ' down' : ''}">${s.p}/${s.t - p.dmg}${p.dmg ? '' : ''}</div>` : ''}`;
  hookCard(el, p.card.id, () => E.perm(S, p.iid), () => onPermClick(p));
  return el;
}

function landEl(p) {
  const d = CARDS[p.card.id];
  const el = document.createElement('div');
  el.className = 'land' + (p.tapped ? ' tapped' : '');
  el.dataset.iid = p.iid;
  el.title = d.name + (p.tapped ? ' (getappt)' : '');
  el.innerHTML = `<img src="assets/art/${d.art}.png" alt="" draggable="false">`;
  hookCard(el, p.card.id, () => E.perm(S, p.iid), () => onPermClick(p));
  return el;
}

function renderHand() {
  const h = $('#hand');
  h.innerHTML = '';
  const pl = S.players[ME];
  const pend = S.pending[0];
  const acts = myActions();
  const discarding = pend?.pid === ME && pend.type === 'discard';
  for (const c of pl.hand) {
    const el = cardEl(c.id);
    el.dataset.iid = c.iid;
    if (discarding) { if (ui.picks.has(c.iid)) el.classList.add('sel'); }
    else if (!ui.targeting && acts.some(a => (a.type === 'cast' || a.type === 'land') && a.iid === c.iid)) el.classList.add('can');
    else if (ui.targeting && ui.targeting.src === c.iid) el.classList.add('sel');
    else el.classList.add('dim');
    hookCard(el, c.id, null, () => onHandClick(c));
    h.appendChild(el);
  }
  if (!pl.hand.length) h.innerHTML = '<div class="empty-row">Keine Handkarten.</div>';
}

function button(label, fn, cls = '') {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

function renderMid() {
  const prompt = $('#prompt'), btns = $('#buttons');
  btns.innerHTML = '';
  $('#midbar').classList.toggle('my-move', !S.over && (whoActs() === ME || !!ui.targeting));
  if (S.over) { prompt.innerHTML = S.winner === S.players[ME].team ? '<b>Sieg!</b>' : '<b>Niederlage.</b>'; return; }
  const pend = S.pending[0];
  const who = whoActs();
  const ts = currentTargetSpec();
  if (ts) {
    const t = ui.targeting;
    prompt.innerHTML = `<b>${esc(t.name)}</b>: Wähle ${esc(specText(ts.spec))}.`;
    // Knöpfe für Spieler- und Stapelziele (auch auf kleinen Bildschirmen erreichbar)
    for (const r of ts.list) {
      if (r.k === 'player') btns.appendChild(button(S.players[r.id].name, () => chooseTarget(r), 'quiet'));
      if (r.k === 'stack') btns.appendChild(button(E.describeRef(S, r), () => chooseTarget(r), 'quiet'));
    }
    if (ts.spec.upTo) btns.appendChild(button('Kein Ziel', () => chooseTarget(null)));
    if (!t.pending) btns.appendChild(button('Abbrechen', () => { ui.targeting = null; render(); }));
    if (!ts.list.length && t.pending) btns.appendChild(button('Weiter', () => humanAct({ type: 'target', targets: t.specs.map(() => null) })));
    return;
  }
  if (pend && pend.pid === ME) {
    if (pend.type === 'mulligan' || pend.type === 'bottom') { prompt.innerHTML = 'Starthand prüfen …'; showMulligan(pend); return; }
    if (pend.type === 'discard') {
      prompt.innerHTML = `<b>${esc(pend.reason)}</b>: Wirf ${pend.n} Karte${pend.n > 1 ? 'n' : ''} ab (angeklickt: ${ui.picks.size}).`;
      const b = button('Abwerfen', () => { const iids = [...ui.picks]; ui.picks.clear(); humanAct({ type: 'discard', iids }); }, 'gold');
      b.disabled = ui.picks.size !== Math.min(pend.n, S.players[ME].hand.length);
      btns.appendChild(b);
      return;
    }
    if (pend.type === 'attackers') {
      prompt.innerHTML = '<b>Angriff:</b> Klicke Kreaturen an, die angreifen sollen.';
      btns.appendChild(button(ui.attackers.size ? `Angreifen (${ui.attackers.size})` : 'Nicht angreifen', () => { const iids = [...ui.attackers]; ui.attackers.clear(); humanAct({ type: 'attackers', iids }); }, 'gold'));
      const all = E.attackOptions(S, ME);
      if (all.length > 1 && ui.attackers.size < all.length) btns.appendChild(button('Alle', () => { all.forEach(p => ui.attackers.add(p.iid)); render(); }, 'quiet'));
      return;
    }
    if (pend.type === 'blockers') {
      const inc = S.combat.attackers.map(i => E.perm(S, i)).filter(Boolean).reduce((s, a) => s + E.stats(S, a).p, 0);
      prompt.innerHTML = ui.selBlocker != null
        ? `Jetzt den <b>Angreifer</b> anklicken, den ${esc(CARDS[E.perm(S, ui.selBlocker).card.id].name)} blocken soll.`
        : `<b>Blocken:</b> Erst deine Kreatur, dann den Angreifer anklicken. Ungeblockt: ${inc} Schaden.`;
      btns.appendChild(button(ui.blocks.length ? `Blocken (${ui.blocks.length})` : 'Nicht blocken', () => { const blocks = ui.blocks; ui.blocks = []; ui.selBlocker = null; humanAct({ type: 'blockers', blocks }); }, 'gold'));
      return;
    }
  }
  if (who === ME && S.priority === ME) {
    const top = E.topOfStack(S);
    const myTurn = E.isActive(S, ME);
    let msg, label;
    if (top) {
      const mine = S.players[top.ctrl].team === S.players[ME].team;
      msg = `Auf dem Stapel: <b>${esc(CARDS[top.card.id].name)}</b> von ${esc(S.players[top.ctrl].name)}.${mine ? '' : ' Antworten?'}`;
      label = 'Abhandeln lassen';
    } else if (myTurn && S.step === 'main1') { msg = '<b>Deine Hauptphase.</b> Land spielen, Karten wirken, dann zum Kampf.'; label = 'Zum Kampf'; }
    else if (myTurn && S.step === 'main2') { msg = '<b>Zweite Hauptphase.</b> Noch etwas spielen?'; label = 'Zug beenden'; }
    else if (S.combat?.attackers.length) { msg = `<b>${E.STEP_LABEL[S.step]}</b>: Spontanzauber jetzt nutzen?`; label = 'Weiter'; }
    else { msg = `<b>${E.STEP_LABEL[S.step]}</b> von ${esc(E.teamName(S, S.active))}. Spontanzauber wirken?`; label = 'Weiter'; }
    prompt.innerHTML = msg;
    btns.appendChild(button(label, () => humanAct({ type: 'pass' }), 'gold'));
    if (myTurn && S.step === 'main1' && !top) btns.appendChild(button('Zug beenden', () => { ui.endTurn = S.turn; humanAct({ type: 'pass' }); }, 'quiet'));
    if (!myTurn && !top) btns.appendChild(button('Bis zu meinem Zug', () => { ui.skipTurn = S.turn; humanAct({ type: 'pass' }); }, 'quiet'));
    return;
  }
  const actor = who != null ? S.players[who] : null;
  prompt.innerHTML = actor ? `<span class="wait">⏳ Warte auf <b>${esc(actor.name)}</b> …</span>` : '…';
}

function renderSidebar() {
  const st = $('#stack');
  st.innerHTML = '';
  const ts = currentTargetSpec();
  S.stack.forEach((it, i) => {
    const d = CARDS[it.card.id];
    const div = document.createElement('div');
    div.className = 'sitem' + (i === S.stack.length - 1 ? ' top' : '');
    const r = { k: 'stack', sid: it.sid };
    if (ts && ts.legal.has(refKey(r))) div.classList.add('target-ok');
    div.textContent = `${d.name}${it.kind === 'ability' ? ' (Fähigkeit)' : ''} · ${S.players[it.ctrl].name}${(it.targets || []).filter(Boolean).length ? ' → ' + it.targets.filter(Boolean).map(t => E.describeRef(S, t)).join(', ') : ''}`;
    hookCard(div, it.card.id, null, () => { if (ts && ts.legal.has(refKey(r))) chooseTarget(r); });
    st.appendChild(div);
  });
  if (!S.stack.length) st.innerHTML = '<div class="empty-row">leer</div>';
  // Phones hide the sidebar, so the midbar repeats the stack (same items, same taps).
  const ms = $('#mstack');
  if (ms) ms.innerHTML = '';
  if (ms && S.stack.length) {
    ms.insertAdjacentHTML('beforeend', '<span class="sb-title">Stapel:</span>');
    for (const n of st.children) { const c = n.cloneNode(true); c.addEventListener('click', () => n.click()); ms.appendChild(c); }
  }
  const lg = $('#log');
  lg.innerHTML = S.log.slice(-80).map(l => `<div class="${l.startsWith('—') ? 'turn' : ''}">${esc(germanize(l))}</div>`).join('');
  lg.scrollTop = lg.scrollHeight;
}

// Die Engine schreibt in der dritten Person; „Du“ und Teams brauchen andere Verbformen.
const DU = { legt: 'legst', wirkt: 'wirkst', greift: 'greifst', blockt: 'blockst', rüstet: 'rüstest', wirft: 'wirfst', mischt: 'mischst', erhält: 'erhältst', gewinnt: 'gewinnst', erleidet: 'erleidest', findet: 'findest', gräbt: 'gräbst', muss: 'musst', kann: 'kannst', verliert: 'verlierst', beginnt: 'beginnst' };
const PLURAL = { gewinnt: 'gewinnen', erleidet: 'erleiden', erhält: 'erhalten', beginnt: 'beginnen', verliert: 'verlieren' };
function germanize(l) {
  if (l.startsWith('Du & ') || / & [^—]+ (gewinnt|erleidet|erhält|beginnt|verliert)/.test(l)) return l.replace(/ (gewinnt|erleidet|erhält|beginnt|verliert)\b/, (m, v) => ' ' + PLURAL[v]);
  if (l.startsWith('Du ')) return l.replace(/^Du (\S+)/, (m, v) => 'Du ' + (DU[v] || v));
  return l;
}

function processEvents() {
  const evs = S.events.filter(e => e.seq > ui.lastSeq);
  if (evs.length) ui.lastSeq = evs[evs.length - 1].seq;
  let sound = null, strikes = 0;
  const once = new Set();
  for (const e of evs) {
    if (e.k === 'tap' && !once.has('tap')) { once.add('tap'); sfx(e.manual ? 'mana' : 'tap'); }
    if (e.k === 'untap' && !once.has('untap')) { once.add('untap'); sfx('untap'); }
    if (e.k === 'attack') { if (!once.has('attack')) { once.add('attack'); sfx('attack'); } charge(e.iid); }
    if (e.k === 'block' && !once.has('block')) { once.add('block'); sfx('block'); }
    if (e.k === 'strike') { lunge(e, strikes); strikes++; }
    if (e.k === 'leave' && e.died) ghost(e.iid, strikes ? 380 : 0);
    if (e.k === 'dmg') dmgFloat(e, strikes ? 260 : 0);
    if (e.k === 'dmg') { document.querySelector(`.perm[data-iid="${e.iid}"]`)?.classList.add('hurt'); sound = sound || (strikes ? null : 'hurt'); }
    if (e.k === 'enter') document.querySelector(`[data-iid="${e.iid}"]`)?.classList.add('entered');
    if (e.k === 'hurt' || e.k === 'heal') {
      for (const lb of document.querySelectorAll(`.life[data-life="${e.team}"]`)) {
        const r = lb.getBoundingClientRect();
        const f = document.createElement('div');
        f.className = 'float' + (e.k === 'heal' ? ' heal' : '');
        f.textContent = (e.k === 'heal' ? '+' : '−') + e.n;
        f.style.left = r.left + r.width / 2 - 10 + 'px'; f.style.top = r.top - 8 + 'px';
        document.body.appendChild(f);
        setTimeout(() => f.remove(), 1200);
      }
      sound = e.k;
    }
    if (e.k === 'cast') sound = sound || 'cast';
    if (e.k === 'leave' && e.died) sound = 'die';
    if (e.k === 'turn') { sound = sound || 'turn'; turnBanner(); }
  }
  if (strikes) sfx('strike');
  if (sound) sfx(sound);
  drawCombatLines();
}

// ---------------------------------------------------------------- Kampfanimationen
const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
function rectOf(ref) {
  if (ref.k === 'perm') {
    const el = document.querySelector(`#board .perm[data-iid="${ref.iid}"]`);
    return el ? el.getBoundingClientRect() : ui.rects.get(ref.iid)?.r;
  }
  if (ref.k === 'player') return document.querySelector(`.zone[data-pid="${ref.id}"] .zhead`)?.getBoundingClientRect();
  return null;
}
function charge(iid) {
  const el = document.querySelector(`#board .perm[data-iid="${iid}"]`);
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.animate([{ translate: '0 0' }, { translate: '0 -14px' }, { translate: '0 0' }], { duration: 380, easing: 'ease-out' });
}
function lunge(e, i) {
  const el = document.querySelector(`#board .perm[data-iid="${e.from}"]`);
  const from = el ? el.getBoundingClientRect() : ui.rects.get(e.from)?.r;
  const to = rectOf(e.to);
  if (!from || !to) return;
  const a = center(from), b = center(to);
  const dx = (b.x - a.x) * 0.55, dy = (b.y - a.y) * 0.55;
  const delay = i * 110;
  if (el && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.animate([{ translate: '0 0', zIndex: 5 }, { translate: `${dx}px ${dy}px`, scale: '1.08', zIndex: 5, offset: 0.45 }, { translate: '0 0', zIndex: 5 }],
      { duration: 520, delay, easing: 'cubic-bezier(.5,0,.3,1)' });
  }
  setTimeout(() => {
    const f = document.createElement('div');
    f.className = 'impact';
    f.style.left = b.x - 28 + 'px'; f.style.top = b.y - 28 + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 450);
  }, delay + 230);
}
function dmgFloat(e, delay) {
  const r = rectOf({ k: 'perm', iid: e.iid });
  if (!r) return;
  setTimeout(() => {
    const f = document.createElement('div');
    f.className = 'float';
    f.textContent = '−' + e.n;
    f.style.left = r.left + r.width / 2 - 10 + 'px'; f.style.top = r.top + 10 + 'px';
    document.body.appendChild(f);
    setTimeout(() => f.remove(), 1200);
  }, delay);
}
// The card is already gone from the table; replay its fall from the last known spot.
function ghost(iid, delay) {
  const old = ui.rects.get(iid);
  if (!old || document.querySelector(`#board .perm[data-iid="${iid}"]`)) return;
  const g = document.createElement('div');
  g.className = 'ghost';
  g.innerHTML = old.html;
  Object.assign(g.style, { left: old.r.left + 'px', top: old.r.top + 'px', width: old.r.width + 'px', height: old.r.height + 'px', animationDelay: delay + 'ms' });
  document.body.appendChild(g);
  setTimeout(() => g.remove(), 1800 + delay);
}
// Lines from blockers to the attackers they block, like on the MTGO table.
function drawCombatLines() {
  const svg = $('#combat-lines');
  if (!svg) return;
  const pairs = [];
  if (S?.combat) for (const p of S.bf) if (p.blocking != null) pairs.push([p.iid, p.blocking]);
  for (const [b, a] of ui.blocks) pairs.push([b, a]);
  const box = svg.getBoundingClientRect();
  svg.innerHTML = pairs.map(([b, a]) => {
    const rb = rectOf({ k: 'perm', iid: b }), ra = rectOf({ k: 'perm', iid: a });
    if (!rb || !ra) return '';
    const p = center(rb), q = center(ra);
    const x1 = p.x - box.left, y1 = p.y - box.top, x2 = q.x - box.left, y2 = q.y - box.top;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ln-ink"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ln"/><circle cx="${x1}" cy="${y1}" r="7" class="dot"/><circle cx="${x2}" cy="${y2}" r="7" class="dot"/>`;
  }).join('');
}

function turnBanner() {
  document.querySelector('.turn-banner')?.remove();
  const mine = E.isActive(S, ME);
  const b = document.createElement('div');
  b.className = 'turn-banner ' + (mine ? 'mine' : 'theirs');
  b.innerHTML = mine ? (S.teams[S.active].players.length > 1 ? 'Euer Zug!' : 'Dein Zug!') : `Zug von ${esc(E.teamName(S, S.active))}`;
  document.body.appendChild(b);
  setTimeout(() => b.remove(), 1600);
}

// ---------------------------------------------------------------- Overlays
function showOverlay(node, actions = []) {
  const box = $('#overlay-box');
  box.innerHTML = '';
  if (typeof node === 'string') box.innerHTML = node; else box.appendChild(node);
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'ov-actions';
    actions.forEach(([label, fn, cls]) => row.appendChild(button(label, fn, cls || '')));
    box.appendChild(row);
  }
  $('#overlay').hidden = false;
}
function hideOverlay() { $('#overlay').hidden = true; }

function showMulligan(pend) {
  const pl = S.players[ME];
  const wrap = document.createElement('div');
  const picks = new Set();
  const lands = pl.hand.filter(c => CARDS[c.id].type === 'pfuetze').length;
  if (pend.type === 'mulligan') {
    wrap.innerHTML = `<h2>Deine Starthand</h2><p>${lands} ${lands === 1 ? 'Land' : 'Länder'} und ${pl.hand.length - lands} Zauber. ${pl.mulligans ? `Schon ${pl.mulligans}× neu gemischt: Danach legst du ${pl.mulligans + 1} Karte(n) unter deine Bibliothek.` : 'Neu mischen kostet dich am Ende eine Karte.'}</p>`;
  } else {
    wrap.innerHTML = `<h2>Karten unter deine Bibliothek</h2><p>Wähle ${pend.n} Karte${pend.n > 1 ? 'n' : ''}, die unter deinen Stapel kommen.</p>`;
  }
  const cards = document.createElement('div');
  cards.className = 'ov-cards';
  let confirmBtn = null;
  for (const c of pl.hand) {
    const el = cardEl(c.id);
    // Starting hand: a click shows the card big; when picking cards for the bottom, a click selects
    // and right-click or a long press shows it big.
    hookCard(el, c.id, null, pend.type === 'bottom' ? () => {
      if (picks.has(c.iid)) picks.delete(c.iid); else if (picks.size < pend.n) picks.add(c.iid);
      el.classList.toggle('sel', picks.has(c.iid));
      confirmBtn.disabled = picks.size !== pend.n;
    } : () => showZoom(c.id));
    if (pend.type === 'mulligan') el.classList.add('zoomable');
    cards.appendChild(el);
  }
  wrap.appendChild(cards);
  const tip = document.createElement('p');
  tip.className = 'hint';
  tip.textContent = pend.type === 'mulligan' ? 'Klick auf eine Karte zeigt sie groß.' : 'Rechtsklick oder langes Drücken zeigt eine Karte groß.';
  wrap.appendChild(tip);
  if (pend.type === 'mulligan') {
    showOverlay(wrap, [
      ['Behalten', () => { hideOverlay(); humanAct({ type: 'keep' }); }, 'gold'],
      ...(pl.mulligans < 3 ? [['Neu mischen', () => { hideOverlay(); humanAct({ type: 'mulligan' }); }]] : []),
    ]);
  } else {
    showOverlay(wrap, [['Unter die Bibliothek', () => { hideOverlay(); humanAct({ type: 'bottom', iids: [...picks] }); }, 'gold']]);
    confirmBtn = $('#overlay-box .ov-actions button');
    confirmBtn.disabled = true;
  }
}

function showEnd() {
  const won = S.winner === S.players[ME].team;
  sfx(won ? 'win' : 'lose');
  const div = document.createElement('div');
  div.className = 'end-title';
  div.innerHTML = `<h2>${won ? 'Sieg! Die Pfütze gehört dir.' : 'Niederlage. Ab in den Matsch.'}</h2>
    <p>${esc(S.log[S.log.length - 1] || '')} Nach ${S.turn} Zügen.</p>`;
  showOverlay(div, [['Nochmal', () => { hideOverlay(); startGame(); }, 'gold'], ['Menü', toMenu], ['Tisch ansehen', hideOverlay, 'quiet']]);
}

function toMenu() {
  menu.close();
  hideOverlay();
  S = null;
  $('#game').hidden = true; $('#menu').hidden = false;
}

function showGraveyard(pid) {
  const pl = S.players[pid];
  const wrap = document.createElement('div');
  wrap.innerHTML = `<h2>Friedhof von ${esc(pl.name)}</h2>`;
  const cards = document.createElement('div');
  cards.className = 'ov-cards';
  for (const c of pl.graveyard) { const el = cardEl(c.id, 'mid'); cards.appendChild(el); }
  if (!pl.graveyard.length) cards.innerHTML = '<p>Noch leer. Riecht trotzdem.</p>';
  wrap.appendChild(cards);
  showOverlay(wrap, [['Schließen', hideOverlay, 'gold']]);
}

function showRules() {
  const frag = $('#rules-tpl').content.cloneNode(true);
  const dl = frag.querySelector('#kw-list');
  for (const [, [n, t]] of Object.entries(KEYWORDS)) dl.insertAdjacentHTML('beforeend', `<dt>${esc(n)}</dt><dd>${esc(t)}</dd>`);
  const div = document.createElement('div');
  div.appendChild(frag);
  showOverlay(div, [['Verstanden', hideOverlay, 'gold']]);
}

function showGallery() {
  const div = document.createElement('div');
  div.innerHTML = `<h2>Alle Karten (${DECK_CARDS.length})</h2><p>Rechtsklick oder langes Drücken vergrößert eine Karte.</p>`;
  const groups = [...Object.keys(COLORS), ''];
  for (const g of groups) {
    const col = document.createElement('div');
    col.className = 'gallery-col';
    col.innerHTML = `<h3>${g ? `<span class="pip c-${g}">${COLORS[g].sym}</span> ${COLORS[g].name} – ${COLORS[g].faction}` : 'Artefakte und Länder'}</h3>`;
    const gal = document.createElement('div');
    gal.className = 'gallery';
    const ids = Object.values(CARDS).filter(c => !c.token && (g ? c.color === g && !c.basic : (c.color === '' || c.basic)))
      .sort((a, b) => (a.basic - b.basic) || cmc(a.cost) - cmc(b.cost)).map(c => c.id);
    for (const id of ids) {
      const el = cardEl(id, 'mid');
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); showZoom(id); });
      let t = null;
      el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') t = setTimeout(() => showZoom(id), 450); });
      el.addEventListener('pointerup', () => clearTimeout(t));
      gal.appendChild(el);
    }
    col.appendChild(gal);
    div.appendChild(col);
  }
  showOverlay(div, [['Schließen', hideOverlay, 'gold']]);
}

// ---------------------------------------------------------------- Knöpfe oben, Tastatur
$('#btn-help').addEventListener('click', showRules);
$('#btn-log')?.addEventListener('click', () => {
  if (!S) return;
  const div = document.createElement('div');
  div.innerHTML = `<h2>Chronik</h2><div class="log-list">${S.log.slice(-60).reverse().map(l => `<div class="${l.startsWith('—') ? 'turn' : ''}">${esc(germanize(l))}</div>`).join('')}</div>`;
  showOverlay(div, [['Schließen', hideOverlay, 'gold']]);
});
$('#opt-stop').addEventListener('change', (e) => { ui.stopAll = e.target.checked; });

// ---------------------------------------------------------------- Spielmenü (gemeinsam mit allen Puddlehold-Spielen)
function setAudio(patch) { store.set('ph.audio', Object.assign(audioCfg(), patch)); music.sync(); sys.refresh(); }
const vol = (k) => ({ get: () => audioCfg()[k], set: (v) => setAudio({ [k]: v }) });
function toggleMute() { setAudio({ muted: !audioCfg().muted }); }
function toggleMusic() { const a = audioCfg(); const on = !(a.musicOn && !a.muted); setAudio(on ? { musicOn: true, muted: false } : { musicOn: false }); }
const menu = mountMenu(document.body, {
  lang: () => 'de',
  title: () => 'Cards',
  subtitle: () => S ? `${S.mode === '2v2' ? '2 gegen 2' : '1 gegen 1'} · Zug ${S.turn}` : '',
  stats: () => {
    if (!S) return [];
    const me = S.players[ME], mine = S.teams[me.team], opp = S.teams.find(t => t.id !== me.team);
    return [['Zug', S.turn], ['Dein Leben', mine.life], ['Gegner', opp ? opp.life : '–'], ['Hand', me.hand.length]];
  },
  audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: () => audioCfg().muted, toggleMute },
  keys: () => [['Leertaste Enter F2', 'Weiter / OK'], ['F4', 'Zug beenden'], ['F6', 'Bis zu deinem Zug passen'], ['Rechtsklick', 'Karte groß'], ['Esc', 'Menü, Ziel abbrechen']],
  touch: () => [['Tippen', 'Karte wählen, spielen'], ['Lang drücken', 'Karte groß'], ['☰', 'Menü']],
  leave: () => S && !S.over ? { label: 'Aufgeben', hint: 'Die Partie geht verloren.' } : { label: 'Zum Menü', hint: '' },
  onLeave: () => toMenu(),
  onOpen: () => { paused = true; },
  onClose: () => { paused = false; },
});
const sys = mountSysButtons($('#game'), {
  lang: () => 'de',
  music: { on: () => { const a = audioCfg(); return a.musicOn && !a.muted; }, toggle: toggleMusic },
  sound: { on: () => !audioCfg().muted, toggle: toggleMute },
  menu: { onClick: () => menu.open() },
});
$('#steps').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-step]');
  if (!li) return;
  const st = li.dataset.step;
  if (stops.has(st)) stops.delete(st); else stops.add(st);
  store.set('ph.karten.stops', [...stops]);
  renderTop();
});
window.addEventListener('resize', () => { if (S) drawCombatLines(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#zoom').hidden) { $('#zoom').hidden = true; return; }
    if (!$('#overlay').hidden || !S) return;
    if (ui.targeting && !ui.targeting.pending && !menu.isOpen()) { ui.targeting = null; render(); return; }
    menu.toggle();
    return;
  }
  // MTGO keys: F2 = OK/pass, F4 = end my turn, F6 = pass until my next turn
  if (menu.isOpen()) return;
  if ((e.key === 'F4' || e.key === 'F6') && S && !S.over) {
    e.preventDefault();
    if (E.isActive(S, ME)) ui.endTurn = S.turn; else if (e.key === 'F6') ui.skipTurn = S.turn;
    if (whoActs() === ME && !S.pending.length) humanAct({ type: 'pass' }); else pump();
    return;
  }
  if ((e.key === ' ' || e.key === 'Enter' || e.key === 'F2') && S && !S.over && $('#overlay').hidden && !e.target.closest('button, input')) {
    const b = $('#buttons .btn.gold');
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  }
});

initMenu();

// Local test hook: ?debug exposes the game for browser tests.
if (new URLSearchParams(location.search).has('debug')) window.__pf = { get S() { return S; }, E, render };
