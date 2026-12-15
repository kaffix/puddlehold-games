// Deck builder: card pool with filters on the left, the deck on the right. Standard rules:
// at least 60 cards, at most 4 of a card, basic lands unlimited.
import { CARDS, COLORS, DECK_CARDS, DECK_MIN, cmc, coreDeck } from './cards.js';
import * as D from './decks.js';
import * as A from './account.js';

const $ = (s) => document.querySelector(s);
const TYPE = { figur: 'Kreatur', kniff: 'Spontanzauber', erlass: 'Hexerei', bann: 'Verzauberung', ramsch: 'Artefakt' };
const GROUPS = [['figur', 'Kreaturen'], ['kniff', 'Spontanzauber'], ['erlass', 'Hexereien'], ['bann', 'Verzauberungen'], ['ramsch', 'Artefakte'], ['pfuetze', 'Länder']];
const LANDS = Object.keys(COLORS).map((c) => COLORS[c].land);

let H = null;          // helpers from ui.js
let deck = null;       // deck being edited
let dirty = false;
const filt = { colors: new Set(), type: '', edition: '', mv: '', q: '' };

function blank() { return { id: null, name: 'Neues Deck', cards: {} }; }
const count = (id) => deck.cards[id] || 0;
const maxOf = (id) => (CARDS[id].basic ? 99 : 4);

function add(id, n = 1) {
  const c = Math.max(0, Math.min(maxOf(id), count(id) + n));
  if (c === count(id)) { if (n > 0) flash(`${CARDS[id].name}: höchstens ${maxOf(id)} Exemplare.`); return; }
  deck.cards[id] = c;
  if (!c) delete deck.cards[id];
  dirty = true;
  renderDeck();
  renderPoolCounts();
}

function flash(msg, bad = true) {
  const f = $('#bd-msg');
  f.textContent = msg;
  f.className = bad ? 'bad' : 'ok';
  clearTimeout(flash.t);
  flash.t = setTimeout(() => { f.textContent = ''; }, 3500);
}

export function openBuilder(helpers, deckId = null) {
  H = helpers;
  deck = deckId && D.get(deckId) ? structuredClone(D.get(deckId)) : blank();
  dirty = false;
  $('#menu').hidden = true;
  $('#builder').hidden = false;
  if (!openBuilder.wired) wire();
  renderAll();
}

function close() {
  const go = () => { $('#builder').hidden = true; $('#menu').hidden = false; H.onExit?.(deck?.id); };
  if (!dirty) { go(); return; }
  H.showOverlay('<h2>Ungespeicherte Änderungen</h2><p>Das Deck wurde seit dem letzten Speichern verändert.</p>', [
    ['Speichern', () => { if (doSave()) { H.hideOverlay(); go(); } }, 'gold'],
    ['Verwerfen', () => { H.hideOverlay(); dirty = false; go(); }],
    ['Weiter bauen', H.hideOverlay],
  ]);
}

function doSave() {
  deck.name = ($('#bd-name').value || '').trim().slice(0, 40) || 'Ohne Namen';
  try {
    deck = structuredClone(D.save(deck));
  } catch (e) { flash(e.message); return false; }
  dirty = false;
  const p = D.problems(deck);
  flash(p.length ? `Gespeichert. Noch nicht spielbar: ${p[0]}` : 'Gespeichert. Das Deck ist spielbar.', !!p.length);
  renderDeckSelect();
  return true;
}

function wire() {
  openBuilder.wired = true;
  $('#bd-back').addEventListener('click', close);
  $('#bd-save').addEventListener('click', doSave);
  $('#bd-new').addEventListener('click', () => { const go = () => { deck = blank(); dirty = false; renderAll(); }; dirty ? confirmLose(go) : go(); });
  $('#bd-del').addEventListener('click', () => {
    if (!deck.id) { deck = blank(); dirty = false; renderAll(); return; }
    H.showOverlay(`<h2>Deck löschen?</h2><p>„${H.esc(deck.name)}“ wird gelöscht${A.session() ? ', auch in deinem Konto' : ''}.</p>`, [
      ['Löschen', () => { D.remove(deck.id); deck = blank(); dirty = false; H.hideOverlay(); renderAll(); flash('Deck gelöscht.', false); }, 'gold'],
      ['Abbrechen', H.hideOverlay],
    ]);
  });
  $('#bd-decks').addEventListener('change', (e) => {
    const id = e.target.value;
    const go = () => { deck = id ? structuredClone(D.get(id)) : blank(); dirty = false; renderAll(); };
    dirty ? confirmLose(go, () => { e.target.value = deck.id || ''; }) : go();
  });
  $('#bd-name').addEventListener('input', () => { dirty = true; });
  $('#bd-template').addEventListener('change', (e) => {
    const v = e.target.value; e.target.value = '';
    if (!v) return;
    const [a, b, ed] = v.split(':');
    const base = {};
    for (const id of coreDeck(a, b, ed)) base[id] = (base[id] || 0) + 1;
    // Standard needs 60: the 40-card starter scaled by 1.5 (24 lands), capped at 4 copies.
    const cards = {};
    for (const [id, n] of Object.entries(base)) if (!CARDS[id].basic) cards[id] = Math.min(4, Math.ceil(n * 1.5));
    deck = { id: null, name: `${COLORS[a].name}-${COLORS[b].name}`, cards };
    fillLands(true);
    dirty = true;
    renderAll();
  });
  $('#bd-fill').addEventListener('click', () => fillLands());
  $('#bd-account').addEventListener('click', () => H.showAccount());
  // Phone tabs: cards or deck, one at a time.
  for (const b of document.querySelectorAll('.bd-tabs button')) b.addEventListener('click', () => {
    for (const x of document.querySelectorAll('.bd-tabs button')) x.classList.toggle('active', x === b);
    document.querySelector('.bd-main').classList.toggle('show-deck', b.dataset.t === 'deck');
  });
  // filters
  const fc = $('#bd-fcolors');
  for (const c of [...Object.keys(COLORS), 'X']) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.c = c;
    b.className = `pip c-${c}`;
    b.textContent = c === 'X' ? '◇' : COLORS[c].sym;
    b.title = c === 'X' ? 'Farblos (Artefakte)' : COLORS[c].name;
    b.addEventListener('click', () => { filt.colors.has(c) ? filt.colors.delete(c) : filt.colors.add(c); renderPool(); });
    fc.appendChild(b);
  }
  for (const [id, key] of [['#bd-ftype', 'type'], ['#bd-fed', 'edition'], ['#bd-fmv', 'mv']]) $(id).addEventListener('change', (e) => { filt[key] = e.target.value; renderPool(); });
  $('#bd-fq').addEventListener('input', (e) => { filt.q = e.target.value.trim().toLowerCase(); renderPool(); });
  D.onChange((st) => renderSync(st));
}

function confirmLose(go, cancel) {
  H.showOverlay('<h2>Änderungen verwerfen?</h2><p>Das aktuelle Deck ist nicht gespeichert.</p>', [
    ['Verwerfen', () => { H.hideOverlay(); go(); }, 'gold'],
    ['Abbrechen', () => { H.hideOverlay(); cancel?.(); }],
  ]);
}

// Adds basic lands in proportion to the colored mana symbols until the deck has 60 cards.
function fillLands(quiet = false) {
  const need = DECK_MIN - D.size(deck);
  if (need <= 0) { if (!quiet) flash('Das Deck hat schon 60 Karten.', false); return; }
  const pips = {};
  for (const [id, n] of Object.entries(deck.cards)) for (const ch of (CARDS[id].cost || '').replace(/^[0-9]+/, '')) pips[ch] = (pips[ch] || 0) + n;
  const cols = Object.keys(pips).filter((c) => COLORS[c]);
  if (!cols.length) { flash('Erst farbige Karten hinzufügen.'); return; }
  const total = cols.reduce((s, c) => s + pips[c], 0);
  let left = need;
  cols.sort((a, b) => pips[b] - pips[a]).forEach((c, i) => {
    const n = i === cols.length - 1 ? left : Math.round((need * pips[c]) / total);
    const land = COLORS[c].land;
    deck.cards[land] = (deck.cards[land] || 0) + Math.min(n, left);
    left -= Math.min(n, left);
  });
  dirty = true;
  renderDeck(); renderPoolCounts();
}

// ---------------------------------------------------------------- Rendering
function renderAll() {
  $('#bd-name').value = deck.name;
  renderDeckSelect();
  renderPool();
  renderDeck();
  renderSync();
}

function renderDeckSelect() {
  const sel = $('#bd-decks');
  sel.innerHTML = '<option value="">– Neues Deck –</option>' + D.all().map((d) => `<option value="${d.id}">${H.esc(d.name)} (${D.size(d)})</option>`).join('');
  sel.value = deck.id || '';
  const t = $('#bd-template');
  const pairs = [];
  const cs = Object.keys(COLORS);
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) pairs.push([cs[i], cs[j]]);
  t.innerHTML = '<option value="">Vorlage laden …</option>' + ['basis', 'reiche'].map((ed) => `<optgroup label="${ed === 'basis' ? 'Grundspiel' : 'Die drei Reiche'}">${pairs.map(([a, b]) => `<option value="${a}:${b}:${ed}">${COLORS[a].name}-${COLORS[b].name}</option>`).join('')}</optgroup>`).join('');
}

function renderSync(st) {
  const s = A.session();
  const el = $('#bd-account');
  el.textContent = s ? `☁ ${s.name}${st?.state === 'sync' ? ' …' : st?.state === 'error' ? ' ⚠' : ''}` : '☁ Anmelden';
  el.title = s ? (st?.state === 'error' ? A.errorText(st.error) : 'Decks werden in deinem Konto gespeichert') : 'Mit Konto werden Decks auf allen Geräten gespeichert';
  if (st?.state === 'ok' && !$('#builder').hidden) renderDeckSelect();
}

function poolIds() {
  return DECK_CARDS.filter((id) => {
    const c = CARDS[id];
    const col = c.color || 'X';
    if (filt.colors.size && !filt.colors.has(col)) return false;
    if (filt.type && c.type !== filt.type) return false;
    if (filt.edition && (c.set || 'basis') !== filt.edition) return false;
    if (filt.mv) { const m = cmc(c.cost); if (filt.mv === '6' ? m < 6 : m !== +filt.mv) return false; }
    if (filt.q && !`${c.name} ${c.text || ''} ${c.sub || ''}`.toLowerCase().includes(filt.q)) return false;
    return true;
  }).sort((a, b) => {
    const x = CARDS[a], y = CARDS[b];
    return ('WTJBM'.indexOf(x.color) + 10 * !x.color) - ('WTJBM'.indexOf(y.color) + 10 * !y.color) || cmc(x.cost) - cmc(y.cost) || x.name.localeCompare(y.name, 'de');
  });
}

function renderPool() {
  const box = $('#bd-pool');
  box.innerHTML = '';
  for (const b of document.querySelectorAll('#bd-fcolors button')) b.classList.toggle('off', filt.colors.size > 0 && !filt.colors.has(b.dataset.c));
  const ids = poolIds();
  $('#bd-poolcount').textContent = `${ids.length} Karten`;
  for (const id of ids) {
    const el = H.cardEl(id, '');
    el.dataset.id = id;
    el.classList.add('pool');
    el.title = 'Klick: ins Deck · Rechtsklick: groß ansehen';
    // A long press on touch only zooms; it must not also add the card.
    let t = null, long = false;
    el.addEventListener('click', () => { if (long) { long = false; return; } add(id, 1); });
    el.addEventListener('mouseenter', () => preview(id));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); H.showZoom(id); });
    el.addEventListener('pointerdown', (e) => { long = false; if (e.pointerType === 'touch') t = setTimeout(() => { long = true; H.showZoom(id); }, 450); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => clearTimeout(t));
    box.appendChild(el);
  }
  renderPoolCounts();
}
function renderPoolCounts() {
  for (const el of document.querySelectorAll('#bd-pool .card')) {
    const n = count(el.dataset.id);
    let b = el.querySelector('.incount');
    if (!n) { b?.remove(); el.classList.remove('indeck'); continue; }
    if (!b) { b = document.createElement('div'); b.className = 'incount'; el.appendChild(b); }
    b.textContent = '×' + n;
    el.classList.add('indeck');
  }
}

function preview(id) {
  const box = $('#bd-preview');
  box.innerHTML = '';
  box.appendChild(H.cardEl(id, 'big'));
}

function renderDeck() {
  const list = $('#bd-list');
  list.innerHTML = '';
  const ids = Object.keys(deck.cards);
  // basic lands are always listed, so they can be added from here
  for (const l of LANDS) if (!ids.includes(l)) ids.push(l);
  for (const [type, label] of GROUPS) {
    const g = ids.filter((id) => CARDS[id].type === type).sort((a, b) => cmc(CARDS[a].cost) - cmc(CARDS[b].cost) || CARDS[a].name.localeCompare(CARDS[b].name, 'de'));
    if (!g.length) continue;
    const n = g.reduce((s, id) => s + count(id), 0);
    if (!n && type !== 'pfuetze') continue;
    const h = document.createElement('h4');
    h.textContent = `${label} (${n})`;
    list.appendChild(h);
    for (const id of g) {
      const c = CARDS[id];
      if (!count(id) && !c.basic) continue;
      const row = document.createElement('div');
      row.className = 'bd-row' + (count(id) ? '' : ' zero');
      row.innerHTML = `<button type="button" class="mini" data-d="-1" title="Eins weniger">−</button><b>${count(id)}</b><button type="button" class="mini" data-d="1" title="Eins mehr">+</button>
        <span class="nm" style="--cc:${c.color ? `var(--c-${c.color})` : 'var(--c-X)'}">${H.esc(c.name)}</span><span class="cost">${H.pipsHtml(c.cost)}</span>`;
      row.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) add(id, +b.dataset.d); });
      row.addEventListener('mouseenter', () => preview(id));
      list.appendChild(row);
    }
  }
  // stats
  const total = D.size(deck);
  const curve = [0, 0, 0, 0, 0, 0, 0];
  let lands = 0;
  for (const [id, n] of Object.entries(deck.cards)) {
    if (CARDS[id].type === 'pfuetze') { lands += n; continue; }
    curve[Math.min(6, cmc(CARDS[id].cost))] += n;
  }
  const max = Math.max(1, ...curve);
  $('#bd-count').innerHTML = `<b class="${total >= DECK_MIN ? 'ok' : 'bad'}">${total}</b> / ${DECK_MIN}+ Karten · ${lands} Länder`;
  const tc = $('#bd-tabcount'); if (tc) tc.textContent = total;
  $('#bd-curve').innerHTML = curve.map((n, i) => `<div class="bar" title="Manawert ${i}${i === 6 ? '+' : ''}: ${n}"><span style="height:${(n / max) * 100}%"></span><i>${n || ''}</i><em>${i}${i === 6 ? '+' : ''}</em></div>`).join('');
  const cols = D.colorsOf(deck);
  $('#bd-colors').innerHTML = cols.map((c) => `<span class="pip c-${c}">${COLORS[c].sym}</span>`).join('');
  const probs = D.problems(deck);
  $('#bd-problems').innerHTML = probs.length ? probs.map((p) => `<li>${H.esc(p)}</li>`).join('') : '<li class="ok">Turnierfähig nach Standard-Regeln ✓</li>';
}
