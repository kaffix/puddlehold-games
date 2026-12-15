// The stud farm (Gestüt, 13.11.2026): buy the yard in the Matschauen, stable stolen mounts
// in its paddock instead of selling them, breed two of a kind for a better foal and fill the stud
// book. Horses carry genes (speed, breath, a rare trait) that every ride feels. The stud outlives
// a game over and is saved by main.js.
import { STUD, inRect } from './world.js';

export const STUD_COST = 300;
export const SLOT_COST = 150;
export const SHED_COST = 250;
export const START_SLOTS = 2;
export const MAX_SLOTS = 8;
export const FOAL_TIME = 300; // s of play until a foal is grown
export const BOOK_REWARD = 200;
export const TRAITS = ['blitz', 'heimfinder', 'furchtlos', 'dickkopf'];
// blitz: faster in a gallop; heimfinder: hears the whistle from anywhere; furchtlos: a knock
// against a wall does not slow it; dickkopf: stops now and then like a donkey, but hardly tires
export const TRAIT = { blitz: 1.06, heimfinder: 400, dickkopf: 0.7 };
export const STABLE_KINDS = ['horse', 'pony', 'donkey', 'draft'];
export const BOOK = ['coat_', 'coat_chestnut', 'coat_dun', 'coat_grey', 'coat_black', 'coat_white', 'k_pony', 'k_donkey', 'k_draft', 'boss_mill', 'boss_mud', 'boss_raft'];
const GANG_IDS = ['mill', 'mud', 'raft'];
const NAMES = ['Hafer', 'Möhre', 'Graupel', 'Rübe', 'Pfütze', 'Knolle', 'Schnuppe', 'Funke', 'Matsch', 'Wolke', 'Kiesel', 'Rumpel', 'Brösel', 'Hagel', 'Zwiebel', 'Ginster', 'Nebel', 'Kleie', 'Socke', 'Bummel'];
const GENE = { speed: [0.92, 1.08], breath: [0.85, 1.15] };
const BRED = { speed: [0.85, 1.2], breath: [0.6, 1.2], spread: 0.035, keep: 0.35, fresh: 0.05 };

const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
const round = (v) => Math.round(v * 1000) / 1000;

/** A small seeded generator, so genes do not shift the game's own random sequence. */
export function hashRand(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Genes of a horse met in the wild: speed and breath near 1, a trait now and then. */
export function newGene(rand) {
  const speed = round(GENE.speed[0] + rand() * (GENE.speed[1] - GENE.speed[0]));
  const breath = round(GENE.breath[0] + rand() * (GENE.breath[1] - GENE.breath[0]));
  const trait = rand() < 0.12 ? TRAITS[Math.floor(rand() * TRAITS.length)] : null;
  return { speed, breath, trait };
}

/** The foal of two parents: their mean plus a little spread; a parent's trait passes on now and then. */
export function foalGene(a, b, rand) {
  const spread = () => (rand() * 2 - 1) * BRED.spread;
  const speed = round(clamp((a.speed + b.speed) / 2 + spread(), BRED.speed));
  const breath = round(clamp((a.breath + b.breath) / 2 + spread(), BRED.breath));
  const from = [a.trait, b.trait].filter(Boolean);
  let trait = null;
  for (const t of from) if (!trait && rand() < BRED.keep) trait = t;
  if (!trait && rand() < BRED.fresh) trait = TRAITS[Math.floor(rand() * TRAITS.length)];
  return { speed, breath, trait };
}

/** Speed and breath as the stud book shows them, 100 being an ordinary horse. */
export const tempo = (gene) => Math.round((gene?.speed ?? 1) * 100);
export const stamina = (gene) => Math.round(100 / (gene?.breath ?? 1));

export function newStud() {
  return { owned: false, slots: START_SLOTS, shed: false, horses: [], foal: null, book: {}, bookDone: false, nextId: 1 };
}
/** A stud read back from storage: unknown fields dropped, missing ones filled in. */
export function loadStud(o) {
  const s = newStud();
  if (!o || typeof o !== 'object') return s;
  s.owned = !!o.owned; s.shed = !!o.shed;
  s.slots = Math.min(MAX_SLOTS, Math.max(START_SLOTS, o.slots | 0));
  s.nextId = Math.max(1, o.nextId | 0);
  const ok = (r) => r && STABLE_KINDS.includes(r.kind) && r.gene && Number.isFinite(r.gene.speed) && Number.isFinite(r.gene.breath);
  s.horses = (Array.isArray(o.horses) ? o.horses : []).filter(ok).slice(0, MAX_SLOTS).map((r) => ({
    id: r.id | 0, kind: r.kind, coat: typeof r.coat === 'string' ? r.coat : '', name: String(r.name || NAMES[0]).slice(0, 20),
    gene: { speed: +r.gene.speed, breath: +r.gene.breath, trait: TRAITS.includes(r.gene.trait) ? r.gene.trait : null },
    ...(Number.isInteger(r.boss) && r.boss >= 0 && r.boss < GANG_IDS.length ? { boss: r.boss } : {}),
  }));
  if (o.foal && ok(o.foal) && Number.isFinite(o.foal.left)) s.foal = { ...o.foal, left: Math.max(0, +o.foal.left) };
  for (const k of BOOK) if (o.book && o.book[k]) s.book[k] = true;
  s.bookDone = !!o.bookDone;
  return s;
}
/** What is stored: the stud without the world's horse objects. */
export function saveStud(s) { return JSON.stringify(s); }

/** Places in the paddock where nothing stands yet. */
function paddockSpot(g, i) {
  const P = STUD.paddock;
  const cols = 4, cx = i % cols, cy = Math.floor(i / cols) % 2;
  return { x: P.x + 3 + cx * ((P.w - 6) / (cols - 1)), y: P.y + 3 + cy * (P.h - 6) };
}
/** Puts the stud's horses into the world (on load or a new game). */
export function spawnStud(g, add) {
  g.horses = g.horses.filter((h) => h.studId === undefined);
  if (!g.stud.owned || !STUD.paddock) return; // the stud stays at home in Land I
  g.stud.horses.forEach((r, i) => putHorse(g, r, i, add));
}
function putHorse(g, r, i, add) {
  const at = paddockSpot(g, i);
  const h = add(g, at.x, at.y, false, r.coat, r.kind);
  h.stolen = true; h.studId = r.id; h.gene = { ...r.gene }; h.heading = Math.PI;
  if (r.boss !== undefined) h.boss = r.boss;
  return h;
}

export const bookKey = (h) => (h.boss !== undefined ? 'boss_' + GANG_IDS[h.boss] : (h.kind || 'horse') === 'horse' ? 'coat_' + (h.coat || '') : 'k_' + h.kind);
const room = (s) => s.horses.length + (s.foal ? 1 : 0) < s.slots;

/** Riding a stolen mount into the paddock and getting off stables it: 'stabled', or why not. */
export function stableCheck(g, h) {
  const s = g.stud;
  if (!s || !s.owned || !h || h.studId !== undefined || !STABLE_KINDS.includes(h.kind || 'horse') || h.bossOf !== undefined) return null;
  if (!STUD.paddock || !inRect(STUD.paddock, h.x, h.y)) return null;
  if (g.wanted > 0) return 'studHot';
  if (!room(s)) return 'studFull';
  return 'ok';
}
export function stable(g, h) {
  const s = g.stud;
  const r = { id: s.nextId++, kind: h.kind || 'horse', coat: h.coat || '', name: NAMES[(s.nextId * 7) % NAMES.length], gene: { ...(h.gene || { speed: 1, breath: 1, trait: null }) } };
  if (h.boss !== undefined) r.boss = h.boss;
  s.horses.push(r);
  h.studId = r.id; h.stolen = true;
  if (g.myHorse === h) g.myHorse = null;
  g.events.push({ type: 'stud', what: 'stabled', name: r.name });
  note(g, bookKey(h));
  return r;
}
function note(g, key) {
  const s = g.stud;
  if (s.book[key]) return;
  s.book[key] = true;
  g.events.push({ type: 'stud', what: 'book', key, n: BOOK.filter((k) => s.book[k]).length });
  if (!s.bookDone && BOOK.every((k) => s.book[k])) {
    s.bookDone = true; g.taler += BOOK_REWARD;
    g.events.push({ type: 'stud', what: 'bookDone', reward: BOOK_REWARD });
  }
}

/** Buying at the gate: the yard, two more boxes, the breeding shed. True when it was paid. */
export function buy(g, what) {
  const s = g.stud;
  const cost = what === 'yard' ? (s.owned ? 0 : STUD_COST) : what === 'slots' ? (s.owned && s.slots < MAX_SLOTS ? SLOT_COST : 0) : what === 'shed' ? (s.owned && !s.shed ? SHED_COST : 0) : 0;
  if (!cost) return false;
  if (g.taler < cost) { g.events.push({ type: 'poor', cost }); return false; }
  g.taler -= cost;
  if (what === 'yard') s.owned = true;
  else if (what === 'slots') s.slots = Math.min(MAX_SLOTS, s.slots + 2);
  else s.shed = true;
  g.events.push({ type: 'stud', what });
  return true;
}

/** Why two horses cannot be bred right now, or null. */
export function breedBlock(g, a, b) {
  const s = g.stud;
  if (!s.shed) return 'noShed';
  if (s.foal) return 'busy';
  if (!a || !b || a === b) return 'pick';
  if (a.kind !== b.kind) return 'kind';
  if (!room(s)) return 'full';
  return null;
}
export function breed(g, idA, idB) {
  const s = g.stud, a = s.horses.find((r) => r.id === idA), b = s.horses.find((r) => r.id === idB);
  if (breedBlock(g, a, b)) return null;
  const rand = hashRand(g.stud.nextId * 31 + idA * 7 + idB);
  const coat = a.kind === 'horse' ? (rand() < 0.5 ? a : b).coat : '';
  s.foal = { id: s.nextId++, kind: a.kind, coat, name: NAMES[(s.nextId * 11) % NAMES.length], gene: foalGene(a.gene, b.gene, rand), left: FOAL_TIME };
  g.events.push({ type: 'stud', what: 'bred' });
  return s.foal;
}

/** Sells a stud horse off at the gate: its price times its speed. */
export function release(g, id, price) {
  const s = g.stud, i = s.horses.findIndex((r) => r.id === id);
  if (i < 0) return 0;
  const r = s.horses[i];
  const h = g.horses.find((q) => q.studId === id);
  if (h && h.rider) return 0;
  s.horses.splice(i, 1);
  if (h) { g.horses.splice(g.horses.indexOf(h), 1); if (g.myHorse === h) g.myHorse = null; }
  const pay = Math.round(price * r.gene.speed);
  g.taler += pay;
  g.events.push({ type: 'stud', what: 'released', pay });
  return pay;
}

/** The foal grows while you play; grown, it stands in the paddock. */
export function studStep(g, dt, add) {
  const s = g.stud, f = s && s.foal;
  if (!f) return;
  f.left -= dt;
  if (f.left > 0) return;
  s.foal = null;
  const r = { id: f.id, kind: f.kind, coat: f.coat, name: f.name, gene: f.gene };
  s.horses.push(r);
  putHorse(g, r, s.horses.length - 1, add);
  g.events.push({ type: 'stud', what: 'foal', name: r.name, gene: r.gene });
}

/** True near the gate, where the stud is run from. */
export const atGate = (p) => STUD.gate && (p.x - STUD.gate.x) ** 2 + (p.y - STUD.gate.y) ** 2 < 2.6 * 2.6;
