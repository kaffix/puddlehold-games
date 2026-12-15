// Own decks: kept in localStorage and, when signed in, synced to the account's cloud slot.
// Each deck: { id, name, cards: { cardId: count }, ts }. Deleted decks stay as tombstones
// ({ id, del: true, ts }) so a delete on one device wins over an older copy on another.
import { CARDS, COLORS, checkDeck } from './cards.js';
import * as A from './account.js';

const KEY = 'ph.cards.decks';
export const MAX_DECKS = 40;

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.decks)) return s; } catch { /* ignore */ }
  return { v: 1, decks: [], cloudTs: null };
}
let store = load();
function persist() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode */ } }

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = (status) => listeners.forEach((fn) => fn(status));

export const all = () => store.decks.filter((d) => !d.del).sort((a, b) => a.name.localeCompare(b.name, 'de'));
export const get = (id) => store.decks.find((d) => d.id === id && !d.del) || null;

export function toList(deck) {
  const list = [];
  for (const [id, n] of Object.entries(deck.cards || {})) if (CARDS[id]) for (let i = 0; i < n; i++) list.push(id);
  return list;
}
export const size = (deck) => Object.values(deck.cards || {}).reduce((a, b) => a + b, 0);
export const problems = (deck) => checkDeck(toList(deck));
export function colorsOf(deck) {
  const cs = new Set();
  for (const id of Object.keys(deck.cards || {})) { const c = CARDS[id]; if (c?.color && !c.basic) cs.add(c.color); }
  return Object.keys(COLORS).filter((c) => cs.has(c));
}

export function save(deck) {
  const d = { ...deck, cards: Object.fromEntries(Object.entries(deck.cards).filter(([, n]) => n > 0)), ts: Date.now() };
  if (!d.id) d.id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const i = store.decks.findIndex((x) => x.id === d.id);
  if (i >= 0) store.decks[i] = d; else store.decks.push(d);
  if (all().length > MAX_DECKS) throw new Error(`Höchstens ${MAX_DECKS} Decks.`);
  persist();
  schedulePush();
  return d;
}
export function remove(id) {
  const i = store.decks.findIndex((x) => x.id === id);
  if (i < 0) return;
  store.decks[i] = { id, del: true, ts: Date.now() };
  persist();
  schedulePush();
}

// Newest wins per deck id; tombstones older than 90 days are dropped.
export function merge(a, b) {
  const by = new Map();
  for (const d of [...(a || []), ...(b || [])]) {
    const cur = by.get(d.id);
    if (!cur || (d.ts || 0) > (cur.ts || 0)) by.set(d.id, d);
  }
  const cutoff = Date.now() - 90 * 86400e3;
  return [...by.values()].filter((d) => !d.del || d.ts > cutoff);
}

// ---------------------------------------------------------------- Cloud
let pushTimer = null;
let busy = false;
function schedulePush() {
  if (!A.session()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => sync().catch(() => {}), 600);
}

// Pull, merge, push. Safe to call any time; reports through onChange.
export async function sync() {
  if (!A.session() || busy) return;
  busy = true;
  emit({ state: 'sync' });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cloud = await A.cloudGet();
      const merged = merge(store.decks, cloud.data?.decks);
      const changed = JSON.stringify(merged) !== JSON.stringify(cloud.data?.decks || []);
      store.decks = merged;
      store.cloudTs = cloud.ts;
      persist();
      if (!changed) { emit({ state: 'ok' }); return; }
      try {
        store.cloudTs = await A.cloudPut({ v: 1, decks: merged }, cloud.ts);
        persist();
        emit({ state: 'ok' });
        return;
      } catch (e) {
        if (e.code !== 'conflict') throw e; // another device saved in between: merge again
      }
    }
    throw new A.AccountError('conflict');
  } catch (e) {
    emit({ state: 'error', error: e });
    throw e;
  } finally { busy = false; }
}
