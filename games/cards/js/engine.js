// Puddlehold: Cards – Regel-Engine. DOM-frei, läuft im Browser und unter Node (Tests).
// Ablauf wie bei Magic: Enttappen, Versorgung, Ziehen, Hauptphase, Kampf (Beginn, Angreifer,
// Blocker, Kampfschaden, Ende), Hauptphase 2, Endsegment, Aufräumen. Manapool leert sich nach jedem Schritt. Zauber und
// Fähigkeiten gehen auf den Stapel; alle Spieler müssen nacheinander passen, dann wird das
// oberste Objekt abgehandelt. 2 gegen 2 spielt wie „Zwei Köpfe, ein Leben“: Teams teilen sich
// 30 Leben und ihren Zug.
import { CARDS, cmc } from './cards.js';

export const STEPS = ['untap', 'upkeep', 'draw', 'main1', 'combatBegin', 'attackers', 'blockers', 'firstDamage', 'damage', 'combatEnd', 'main2', 'end', 'cleanup'];
export const STEP_LABEL = {
  pregame: 'Vorbereitung', untap: 'Enttappen', upkeep: 'Versorgung', draw: 'Ziehen', main1: 'Hauptphase',
  combatBegin: 'Kampfbeginn', attackers: 'Angreifer', blockers: 'Blocker', firstDamage: 'Erstschlag-Schaden', damage: 'Kampfschaden',
  combatEnd: 'Kampfende', main2: 'Zweite Hauptphase', end: 'Endsegment', cleanup: 'Aufräumen',
};
const PRIORITY_STEPS = new Set(['upkeep', 'draw', 'main1', 'combatBegin', 'attackers', 'blockers', 'firstDamage', 'damage', 'combatEnd', 'main2', 'end']);
export const MANA_KEYS = ['W', 'T', 'J', 'B', 'M', 'A'];
export const MAX_HAND = 7;

// ---------------------------------------------------------------- Grundlagen
const def = (card) => CARDS[card.id];
export { def as cardDef };

function rng(state) {
  // mulberry32
  let t = (state.rng = (state.rng + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle(state, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function createGame({ mode = '1v1', players, seed = (Math.random() * 2 ** 32) >>> 0, startTeam = null }) {
  const n = mode === '2v2' ? 4 : 2;
  if (players.length !== n) throw new Error(`${mode} braucht ${n} Spieler`);
  const state = {
    mode, rng: seed >>> 0, nextIid: 1, turn: 0, active: 0, step: 'pregame', stepDone: false,
    priority: null, passes: 0, stack: [], bf: [], pending: [], trigQueue: [], combat: null,
    log: [], events: [], over: false, winner: null, landsPlayed: {},
    teams: mode === '2v2'
      ? [{ id: 0, life: 30, players: [0, 1], lost: false }, { id: 1, life: 30, players: [2, 3], lost: false }]
      : [{ id: 0, life: 20, players: [0], lost: false }, { id: 1, life: 20, players: [1], lost: false }],
    players: [],
  };
  players.forEach((p, i) => {
    const team = mode === '2v2' ? (i < 2 ? 0 : 1) : i;
    const cards = p.deck.map(id => ({ iid: state.nextIid++, id, owner: i }));
    const colors = [...new Set(p.deck.map(id => CARDS[id]?.color).filter(Boolean))];
    state.players.push({ id: i, name: p.name, ctrl: p.ctrl || 'ai', team, library: cards, hand: [], graveyard: [], exile: [], mulligans: 0, drewEmpty: false, colors, deckName: p.deckName || '', pool: emptyPool() });
  });
  state.players.forEach(p => { shuffle(state, p.library); draw(state, p.id, 7, true); });
  state.active = startTeam ?? (rng(state) < 0.5 ? 0 : 1);
  state.startTeam = state.active;
  log(state, `${teamName(state, state.active)} beginnt.`);
  // Mulligan-Entscheidungen der Reihe nach
  for (const pid of seatOrder(state)) state.pending.push({ type: 'mulligan', pid });
  advance(state);
  return state;
}

export function log(state, msg) { state.log.push(msg); if (state.log.length > 400) state.log.splice(0, 100); }
function ev(state, e) { e.seq = state.evSeq = (state.evSeq || 0) + 1; state.events.push(e); if (state.events.length > 200) state.events.splice(0, 100); }

export const player = (state, pid) => state.players[pid];
export const teamOf = (state, pid) => state.teams[state.players[pid].team];
export function teamName(state, tid) {
  return state.teams[tid].players.map(pid => state.players[pid].name).join(' & ');
}
export const opponents = (state, pid) => state.players.filter(p => p.team !== state.players[pid].team).map(p => p.id);
export const isActive = (state, pid) => state.players[pid].team === state.active;
export const activePlayers = (state) => state.teams[state.active].players;
export const defendingTeam = (state) => 1 - state.active;
export function seatOrder(state) {
  const a = state.teams[state.active].players, d = state.teams[1 - state.active].players;
  return [...a, ...d];
}
function nextSeat(state, pid) {
  const order = seatOrder(state);
  return order[(order.indexOf(pid) + 1) % order.length];
}

export const perm = (state, iid) => state.bf.find(p => p.iid === iid);
export const isCreature = (p) => def(p.card).type === 'figur';
export const isLand = (p) => def(p.card).type === 'pfuetze';
export const permsOf = (state, pid) => state.bf.filter(p => p.ctrl === pid);
export const creaturesOf = (state, pid) => state.bf.filter(p => p.ctrl === pid && isCreature(p));

// ---------------------------------------------------------------- Werte
export function stats(state, p) {
  const d = def(p.card);
  let pw = d.p || 0, tg = d.t || 0;
  const kw = new Set(d.kw || []);
  const flags = { cantAttack: false, cantBlock: false };
  pw += p.counters; tg += p.counters;
  for (const m of p.temp) { pw += m.p || 0; tg += m.tt || 0; (m.kw || []).forEach(k => kw.add(k)); }
  for (const a of state.bf) {
    if (a.attachedTo !== p.iid) continue;
    const ad = def(a.card);
    const b = ad.attach || ad.equip;
    if (!b) continue;
    pw += b.p || 0; tg += b.tt || 0; (b.kw || []).forEach(k => kw.add(k));
    if (b.cantAttack) flags.cantAttack = true;
    if (b.cantBlock) flags.cantBlock = true;
  }
  for (const s of state.bf) {
    const st = def(s.card).static;
    if (st?.mineBuff && s.ctrl === p.ctrl && isCreature(p)) {
      pw += st.mineBuff.p || 0; tg += st.mineBuff.tt || 0; (st.mineBuff.kw || []).forEach(k => kw.add(k));
    }
    if (st?.othersBuff && s.ctrl === p.ctrl && s !== p && isCreature(p)) {
      pw += st.othersBuff.p || 0; tg += st.othersBuff.tt || 0; (st.othersBuff.kw || []).forEach(k => kw.add(k));
    }
  }
  // Gefolge: stärker, solange der Beherrscher eine Legende kontrolliert
  if (d.whileLegend && controlsLegend(state, p.ctrl)) {
    pw += d.whileLegend.p || 0; tg += d.whileLegend.tt || 0; (d.whileLegend.kw || []).forEach(k => kw.add(k));
  }
  return { p: pw, t: tg, kw, ...flags };
}
export const hasKw = (state, p, k) => stats(state, p).kw.has(k);
export const controlsLegend = (state, pid, creatureOnly = false) => state.bf.some(x => x.ctrl === pid && def(x.card).legend && (!creatureOnly || isCreature(x)));
// Historisch: Legenden, Artefakte und Sagen
export const isHistoric = (d) => !!(d.legend || d.type === 'ramsch' || d.artifact || d.saga);

export function canAttack(state, p) {
  if (!isCreature(p) || p.tapped) return false;
  const s = stats(state, p);
  if (p.sick && !s.kw.has('eilig')) return false;
  if (s.kw.has('mauer') || s.cantAttack) return false;
  if (s.p >= 4 && state.bf.some(x => def(x.card).static?.cantAttackPow && s.p >= def(x.card).static.cantAttackPow)) return false;
  return true;
}
export function canBlock(state, b, a) {
  if (!isCreature(b) || b.tapped) return false;
  const s = stats(state, b);
  if (s.cantBlock) return false;
  if (a && hasKw(state, a, 'flattert') && !s.kw.has('flattert') && !s.kw.has('langerArm')) return false;
  return true;
}

// ---------------------------------------------------------------- Mana
export function parseCost(cost) {
  const r = { g: 0, W: 0, T: 0, J: 0, B: 0, M: 0 };
  const m = (cost || '').match(/^[0-9]+/);
  if (m) r.g = +m[0];
  for (const ch of (cost || '').replace(/^[0-9]+/, '')) r[ch]++;
  return r;
}
function manaSources(state, pid, exclude) {
  const out = [];
  for (const p of state.bf) {
    if (p.ctrl !== pid || p.tapped || p.iid === exclude) continue;
    const d = def(p.card);
    if (d.type === 'pfuetze') out.push({ p, c: d.color });
    else if (d.abilities?.some(a => a.mana)) {
      if (isCreature(p) && p.sick && !hasKw(state, p, 'eilig')) continue;
      out.push({ p, c: 'any' });
    }
  }
  return out;
}
export function addCost(a, b) {
  if (!b) return a || '';
  const x = parseCost(a), y = parseCost(b);
  const g = x.g + y.g;
  return (g ? String(g) : '') + ['W', 'T', 'J', 'B', 'M'].map(c => c.repeat(x[c] + y[c])).join('');
}
const emptyPool = () => ({ W: 0, T: 0, J: 0, B: 0, M: 0, A: 0 });
export const poolSize = (pl) => MANA_KEYS.reduce((n, k) => n + (pl.pool?.[k] || 0), 0);
// What the pool covers of a cost: returns {use, rest} (pool mana spent, cost still to pay by tapping).
function poolCover(pool, cost) {
  const need = parseCost(cost);
  const left = { ...emptyPool(), ...(pool || {}) };
  const use = emptyPool();
  for (const c of ['W', 'T', 'J', 'B', 'M']) {
    while (need[c] > 0 && left[c] > 0) { need[c]--; left[c]--; use[c]++; }
    while (need[c] > 0 && left.A > 0) { need[c]--; left.A--; use.A++; }
  }
  // generic: plainest mana first, wild mana last
  for (const k of ['W', 'T', 'J', 'B', 'M', 'A']) while (need.g > 0 && left[k] > 0) { need.g--; left[k]--; use[k]++; }
  const rest = (need.g ? String(need.g) : '') + ['W', 'T', 'J', 'B', 'M'].map(c => c.repeat(need[c])).join('');
  return { use, rest };
}
export function findPayment(state, pid, cost, exclude) {
  return findTapPayment(state, pid, poolCover(state.players[pid].pool, cost).rest, exclude);
}
function findTapPayment(state, pid, cost, exclude) {
  const need = parseCost(cost);
  const src = manaSources(state, pid, exclude);
  const used = new Set();
  const pick = (pred) => { const s = src.find(x => !used.has(x) && pred(x)); if (s) used.add(s); return s; };
  for (const c of ['W', 'T', 'J', 'B', 'M']) {
    for (let i = 0; i < need[c]; i++) {
      if (!pick(x => x.c === c) && !pick(x => x.c === 'any')) return null;
    }
  }
  // Allgemeine Kosten: zuerst Länder der Farbe, die man am häufigsten hat (schont knappe Farben),
  // „beliebige“ Quellen zuletzt.
  for (let i = 0; i < need.g; i++) {
    const left = src.filter(x => !used.has(x));
    if (!left.length) return null;
    const cnt = {};
    left.forEach(x => { cnt[x.c] = (cnt[x.c] || 0) + 1; });
    left.sort((a, b) => (a.c === 'any') - (b.c === 'any') || cnt[b.c] - cnt[a.c]);
    used.add(left[0]);
  }
  return [...used].map(x => x.p);
}
export const canPay = (state, pid, cost, exclude) => findPayment(state, pid, cost, exclude) !== null;
export function availableMana(state, pid) { return manaSources(state, pid).length; }

// ---------------------------------------------------------------- Ziele
// Ziel-Referenzen: {k:'perm', iid} | {k:'player', id} | {k:'stack', sid}
export function targetLegal(state, pid, spec, ref, srcIid) {
  if (!ref) return !!spec.upTo;
  if (spec.what === 'player') {
    if (ref.k !== 'player') return false;
    const pl = state.players[ref.id];
    if (!pl || state.teams[pl.team].lost) return false;
    if (spec.ctrl === 'opp' && pl.team === state.players[pid].team) return false;
    return true;
  }
  if (spec.what === 'spell') {
    if (ref.k !== 'stack') return false;
    const s = state.stack.find(x => x.sid === ref.sid);
    return !!s && s.kind === 'spell' && s.sid !== srcIid;
  }
  if (spec.what === 'any' && ref.k === 'player') return !state.teams[state.players[ref.id].team].lost;
  if (ref.k !== 'perm') return false;
  const p = perm(state, ref.iid);
  if (!p) return false;
  const d = def(p.card);
  if (spec.what === 'creature' || spec.what === 'any') {
    if (!isCreature(p)) return false;
  } else if (spec.what === 'artbann') {
    if (!(d.type === 'ramsch' || d.type === 'bann' || d.artifact)) return false;
  } else if (spec.what === 'land') {
    if (d.type !== 'pfuetze') return false;
  }
  const mine = state.players[p.ctrl].team === state.players[pid].team;
  if (spec.ctrl === 'opp' && mine) return false;
  if (spec.ctrl === 'mine' && p.ctrl !== pid) return false;
  if (spec.minPow && stats(state, p).p < spec.minPow) return false;
  if (spec.maxPow != null && stats(state, p).p > spec.maxPow) return false;
  if (spec.flying && !hasKw(state, p, 'flattert')) return false;
  if (spec.combat && !(p.attacking || p.blocking)) return false;
  return true;
}
export function legalTargets(state, pid, spec, srcIid) {
  const out = [];
  if (spec.what === 'player' || spec.what === 'any') {
    for (const pl of state.players) {
      const r = { k: 'player', id: pl.id };
      if (targetLegal(state, pid, spec, r, srcIid)) out.push(r);
    }
  }
  if (spec.what === 'spell') {
    for (const s of state.stack) { const r = { k: 'stack', sid: s.sid }; if (targetLegal(state, pid, spec, r, srcIid)) out.push(r); }
  }
  if (spec.what !== 'player' && spec.what !== 'spell') {
    for (const p of state.bf) { const r = { k: 'perm', iid: p.iid }; if (targetLegal(state, pid, spec, r, srcIid)) out.push(r); }
  }
  return out;
}
const targetsPossible = (state, pid, specs, srcIid) =>
  (specs || []).every(s => s.upTo || legalTargets(state, pid, s, srcIid).length > 0);

// ---------------------------------------------------------------- Ziehen, Zonen
function draw(state, pid, n = 1, silent = false) {
  const pl = state.players[pid];
  for (let i = 0; i < n; i++) {
    const c = pl.library.shift();
    if (!c) { pl.drewEmpty = true; continue; }
    pl.hand.push(c);
  }
  if (!silent) ev(state, { k: 'draw', pid, n });
}

function enterBattlefield(state, card, ctrl, opts = {}) {
  const d = def(card);
  const p = { iid: card.iid, card, ctrl, tapped: !!opts.tapped, sick: true, dmg: 0, dt: false, counters: 0, temp: [], attachedTo: opts.attachedTo ?? null, frozen: false, token: !!d.token, attacking: false, blocking: null, blocked: false, since: state.nextIid++, kicked: !!opts.kicked, lore: 0 };
  if (opts.kicked && d.kcounters) p.counters += d.kcounters;
  state.bf.push(p);
  ev(state, { k: 'enter', iid: p.iid });
  if (d.on?.enter) queueTrigger(state, p, d.on.enter);
  if (opts.kicked && d.on?.kicked) queueTrigger(state, p, d.on.kicked);
  if (d.saga) addLore(state, p);
  if (isCreature(p)) {
    for (const o of state.bf) {
      if (o === p || o.ctrl !== ctrl) continue;
      const t = def(o.card).on?.otherEnterMine;
      if (t) queueTrigger(state, o, t);
    }
  }
  return p;
}

// Sage: Kunde-Marke dazu, das Kapitel löst aus
function addLore(state, p) {
  const ch = def(p.card).saga;
  p.lore++;
  const c = ch[p.lore - 1];
  if (c) { queueTrigger(state, p, { ...c, chapter: p.lore }); log(state, `${def(p.card).name}: Kapitel ${ROMAN[p.lore - 1]}.`); }
}
export const ROMAN = ['I', 'II', 'III', 'IV'];
function chapterOpen(state, p) {
  const mine = (src) => src && src.iid === p.iid;
  return state.stack.some(x => mine(x.src)) || state.trigQueue.some(q => mine(q.src)) || state.pending.some(x => x.type === 'target' && mine(x.trig.src));
}

function createToken(state, tok, ctrl) {
  const card = { iid: state.nextIid++, id: tok, owner: ctrl };
  return enterBattlefield(state, card, ctrl);
}

// Verlässt das Spielfeld: dest = 'graveyard' | 'hand' | 'exile'
function leaveBattlefield(state, p, dest) {
  const i = state.bf.indexOf(p);
  if (i < 0) return;
  state.bf.splice(i, 1);
  const died = dest === 'graveyard' && isCreature(p);
  for (const a of state.bf) if (a.attachedTo === p.iid) a.attachedTo = null; // Anhängsel fallen per SBA ab
  if (state.combat) {
    state.combat.attackers = state.combat.attackers.filter(x => x !== p.iid);
    for (const k of Object.keys(state.combat.order)) state.combat.order[k] = state.combat.order[k].filter(x => x !== p.iid);
  }
  if (!p.token) {
    const owner = state.players[p.card.owner];
    owner[dest === 'graveyard' ? 'graveyard' : dest].push(p.card);
  }
  ev(state, { k: 'leave', iid: p.iid, dest, died });
  if (died) {
    const d = def(p.card);
    if (d.on?.die) queueTrigger(state, p, d.on.die);
    for (const o of state.bf) {
      const t = def(o.card).on?.otherDies;
      if (t) queueTrigger(state, o, t);
    }
  }
}

// ---------------------------------------------------------------- Schaden, Leben
function teamLife(state, tid, delta, why) {
  const t = state.teams[tid];
  if (t.lost) return;
  t.life += delta;
  ev(state, { k: delta < 0 ? 'hurt' : 'heal', team: tid, n: Math.abs(delta) });
}
function damage(state, src, ref, n, isCombat = false) {
  if (n <= 0 || !ref) return 0;
  const srcPerm = src?.perm;
  const kws = srcPerm ? stats(state, srcPerm).kw : new Set();
  if (ref.k === 'player') {
    const tid = state.players[ref.id].team;
    teamLife(state, tid, -n);
    if (srcPerm && isCombat) {
      const t = def(srcPerm.card).on?.combatDamagePlayer;
      if (t) queueTrigger(state, srcPerm, t);
    }
  } else if (ref.k === 'perm') {
    const p = perm(state, ref.iid);
    if (!p || !isCreature(p)) return 0;
    p.dmg += n;
    if (kws.has('pesthauch')) p.dt = true;
    ev(state, { k: 'dmg', iid: p.iid, n });
  }
  if (kws.has('zehnt') && src?.ctrl != null) teamLife(state, state.players[src.ctrl].team, n);
  return n;
}

// ---------------------------------------------------------------- Zustandsprüfung (SBA)
function checkSBA(state) {
  for (let guard = 0; guard < 50; guard++) {
    let changed = false;
    for (const pl of state.players) {
      if (pl.drewEmpty && !state.teams[pl.team].lost) {
        state.teams[pl.team].lost = true; changed = true;
        log(state, `${pl.name} kann nicht mehr ziehen.`);
      }
    }
    for (const t of state.teams) {
      if (!t.lost && t.life <= 0) { t.lost = true; changed = true; }
    }
    const lost = state.teams.filter(t => t.lost);
    if (lost.length && !state.over) {
      state.over = true;
      const win = state.teams.find(t => !t.lost);
      state.winner = win ? win.id : null;
      log(state, win ? `${teamName(state, win.id)} gewinnt die Fehde!` : 'Unentschieden – alle liegen im Matsch.');
      ev(state, { k: 'over', winner: state.winner });
      state.priority = null; state.pending = [];
      return;
    }
    for (const p of [...state.bf]) {
      if (!isCreature(p)) continue;
      const s = stats(state, p);
      if (s.t <= 0 || p.dmg >= s.t || (p.dt && p.dmg > 0)) {
        log(state, `${def(p.card).name} stirbt.`);
        leaveBattlefield(state, p, 'graveyard'); changed = true;
      }
    }
    // Sagen: nach dem letzten Kapitel auf den Friedhof
    for (const p of [...state.bf]) {
      const ch = def(p.card).saga;
      if (ch && p.lore >= ch.length && !chapterOpen(state, p)) {
        log(state, `${def(p.card).name} ist zu Ende erzählt.`);
        leaveBattlefield(state, p, 'graveyard'); changed = true;
      }
    }
    // Legenden: pro Spieler nur eine gleichen Namens (die neueste bleibt)
    const seen = new Map();
    for (const p of [...state.bf].sort((a, b) => b.since - a.since)) {
      if (!def(p.card).legend) continue;
      const key = p.ctrl + ':' + p.card.id;
      if (seen.has(key)) { log(state, `Legendenregel: ${def(p.card).name} kommt auf den Friedhof.`); leaveBattlefield(state, p, 'graveyard'); changed = true; }
      else seen.set(key, p);
    }
    // Auras without a creature fall off
    for (const p of [...state.bf]) {
      const d = def(p.card);
      if (d.aura) {
        const host = p.attachedTo != null && perm(state, p.attachedTo);
        if (!host || !isCreature(host)) { leaveBattlefield(state, p, 'graveyard'); changed = true; }
      } else if (d.equip && p.attachedTo != null) {
        const host = perm(state, p.attachedTo);
        if (!host || !isCreature(host)) { p.attachedTo = null; changed = true; }
      }
    }
    if (!changed) return;
  }
}

// ---------------------------------------------------------------- Auslöser
function queueTrigger(state, p, trig) {
  state.trigQueue.push({ ctrl: p.ctrl, src: { iid: p.iid, card: p.card, perm: p }, trig });
}
function flushTriggers(state) {
  while (state.trigQueue.length) {
    const q = state.trigQueue.shift();
    const specs = q.trig.target;
    if (specs) {
      if (!targetsPossible(state, q.ctrl, specs, q.src.iid) && !specs.every(s => s.upTo)) continue;
      const opts = specs.map(s => legalTargets(state, q.ctrl, s, q.src.iid));
      if (opts.every(o => o.length === 0)) continue;
      state.pending.push({ type: 'target', pid: q.ctrl, trig: q, specs });
    } else {
      pushAbility(state, q.ctrl, q.src, q.trig.fx, [], true);
    }
  }
}
let sidCounter = 1;
function pushAbility(state, ctrl, src, fx, targets, isTrigger) {
  state.stack.push({ sid: 's' + sidCounter++ + '_' + state.nextIid++, kind: 'ability', ctrl, src, fx, targets, trigger: !!isTrigger, card: src.card });
  if (state.priority != null) state.passes = 0;
}

// ---------------------------------------------------------------- Aktionen
// Liefert alle erlaubten Aktionen für Spieler pid (Priorität oder offene Entscheidung).
export function getActions(state, pid) {
  if (state.over) return [];
  const pend = state.pending[0];
  if (pend) return pend.pid === pid ? [{ type: 'decision', pending: pend }] : [];
  if (state.priority !== pid) return [];
  const acts = [{ type: 'pass' }];
  const pl = state.players[pid];
  const sorcery = isActive(state, pid) && (state.step === 'main1' || state.step === 'main2') && state.stack.length === 0;
  for (const c of pl.hand) {
    const d = def(c);
    if (d.type === 'pfuetze') {
      if (sorcery && (state.landsPlayed[pid] || 0) < 1) acts.push({ type: 'land', iid: c.iid });
      continue;
    }
    if (d.type !== 'kniff' && !sorcery) continue;
    if (d.legend && d.type === 'erlass' && !controlsLegend(state, pid, true)) continue;
    if (canPay(state, pid, d.cost) && targetsPossible(state, pid, d.target, c.iid)) acts.push({ type: 'cast', iid: c.iid, specs: d.target || [] });
    if (d.kicker && canPay(state, pid, addCost(d.cost, d.kicker)) && targetsPossible(state, pid, spellSpecs(d, true), c.iid)) {
      acts.push({ type: 'cast', iid: c.iid, specs: spellSpecs(d, true), kicked: true });
    }
  }
  for (const p of state.bf) {
    if (p.ctrl !== pid) continue;
    const d = def(p.card);
    (d.abilities || []).forEach((ab, i) => {
      if (ab.mana) return;
      if (ab.tap && (p.tapped || (isCreature(p) && p.sick && !hasKw(state, p, 'eilig')))) return;
      if (!canPay(state, pid, ab.cost, ab.tap ? p.iid : null)) return;
      if (!targetsPossible(state, pid, ab.target, p.iid)) return;
      acts.push({ type: 'activate', iid: p.iid, ai: i, specs: ab.target || [] });
    });
    if (d.equip && sorcery && canPay(state, pid, d.equip.cost)) {
      const spec = { what: 'creature', ctrl: 'mine' };
      if (legalTargets(state, pid, spec).some(r => r.iid !== p.attachedTo)) acts.push({ type: 'equip', iid: p.iid, specs: [spec] });
    }
  }
  return acts;
}

export const spellSpecs = (d, kicked) => (kicked && d.ktarget) || d.target || [];

function payCost(state, pid, cost, exclude) {
  const pl = state.players[pid];
  const { use, rest } = poolCover(pl.pool, cost);
  const pay = findTapPayment(state, pid, rest, exclude);
  if (!pay) return false;
  for (const k of MANA_KEYS) pl.pool[k] -= use[k];
  pay.forEach(p => { p.tapped = true; ev(state, { k: 'tap', iid: p.iid, mana: true }); });
  return true;
}

// Mana ability: tap a land or mana source by hand; the mana waits in the pool until the step ends.
export function manaSourceOf(state, pid, iid) {
  return manaSources(state, pid).find(x => x.p.iid === iid) || null;
}
export function canTapForMana(state, pid, iid) {
  if (state.over || state.pending.length || state.priority !== pid) return false;
  return !!manaSourceOf(state, pid, iid);
}

// Führt eine Aktion aus. Wirft bei unerlaubten Aktionen einen Fehler.
export function act(state, pid, a) {
  if (state.over) return state;
  const pend = state.pending[0];
  if (pend) {
    if (pend.pid !== pid) throw new Error('Nicht an der Reihe');
    resolveDecision(state, pend, a);
    advance(state);
    return state;
  }
  if (state.priority !== pid) throw new Error('Keine Priorität');
  const pl = state.players[pid];
  if (a.type === 'mana') {
    const src = manaSourceOf(state, pid, a.iid);
    if (!src) throw new Error('Keine Manaquelle');
    src.p.tapped = true;
    const c = src.c === 'any' ? 'A' : src.c;
    pl.pool[c]++;
    ev(state, { k: 'tap', iid: src.p.iid, mana: true, manual: true });
    return state; // mana abilities don't use the stack and keep priority
  }
  if (a.type === 'pass') {
    passPriority(state, pid);
  } else if (a.type === 'land') {
    const c = pl.hand.find(x => x.iid === a.iid);
    const ok = getActions(state, pid).some(x => x.type === 'land' && x.iid === a.iid);
    if (!c || !ok) throw new Error('Land nicht spielbar');
    pl.hand.splice(pl.hand.indexOf(c), 1);
    state.landsPlayed[pid] = (state.landsPlayed[pid] || 0) + 1;
    enterBattlefield(state, c, pid);
    log(state, `${pl.name} legt ${def(c).name}.`);
    state.passes = 0;
  } else if (a.type === 'cast') {
    const c = pl.hand.find(x => x.iid === a.iid);
    const kicked = !!a.kicked;
    const legal = getActions(state, pid).find(x => x.type === 'cast' && x.iid === a.iid && !!x.kicked === kicked);
    if (!c || !legal) throw new Error('Karte nicht spielbar');
    const d = def(c);
    const targets = checkChosenTargets(state, pid, spellSpecs(d, kicked), a.targets, c.iid);
    if (!payCost(state, pid, kicked ? addCost(d.cost, d.kicker) : d.cost)) throw new Error('Nicht genug Mana');
    pl.hand.splice(pl.hand.indexOf(c), 1);
    const item = { sid: 'c' + c.iid, kind: 'spell', ctrl: pid, card: c, targets, kicked };
    state.stack.push(item);
    log(state, `${pl.name} wirkt ${d.name}${kicked ? ' mit Bonus' : ''}${describeTargets(state, targets)}.`);
    ev(state, { k: 'cast', pid, iid: c.iid });
    if (isHistoric(d)) for (const o of state.bf) if (o.ctrl === pid && def(o.card).on?.castHistoric) queueTrigger(state, o, def(o.card).on.castHistoric);
    state.passes = 0;
  } else if (a.type === 'activate') {
    const p = perm(state, a.iid);
    const legal = getActions(state, pid).find(x => x.type === 'activate' && x.iid === a.iid && x.ai === a.ai);
    if (!p || !legal) throw new Error('Fähigkeit nicht nutzbar');
    const ab = def(p.card).abilities[a.ai];
    const targets = checkChosenTargets(state, pid, ab.target, a.targets, p.iid);
    if (!payCost(state, pid, ab.cost, ab.tap ? p.iid : null)) throw new Error('Nicht genug Mana');
    if (ab.tap) p.tapped = true;
    const src = { iid: p.iid, card: p.card, perm: { ...p } };
    if (ab.sac) leaveBattlefield(state, p, 'graveyard');
    else src.perm = p;
    pushAbility(state, pid, src, ab.fx || [], targets);
    state.stack[state.stack.length - 1].abSpecs = ab.target || null;
    log(state, `${pl.name} nutzt ${def(p.card).name}${describeTargets(state, targets)}.`);
    state.passes = 0;
  } else if (a.type === 'equip') {
    const p = perm(state, a.iid);
    const legal = getActions(state, pid).find(x => x.type === 'equip' && x.iid === a.iid);
    if (!p || !legal) throw new Error('Ausrüsten nicht möglich');
    const targets = checkChosenTargets(state, pid, legal.specs, a.targets, p.iid);
    if (!payCost(state, pid, def(p.card).equip.cost)) throw new Error('Nicht genug Mana');
    pushAbility(state, pid, { iid: p.iid, card: p.card, perm: p }, [{ op: 'attach', t: 0 }], targets);
    state.stack[state.stack.length - 1].abSpecs = legal.specs;
    log(state, `${pl.name} rüstet ${def(p.card).name} aus${describeTargets(state, targets)}.`);
    state.passes = 0;
  } else throw new Error('Unbekannte Aktion ' + a.type);
  checkSBA(state);
  advance(state);
  return state;
}

function checkChosenTargets(state, pid, specs, chosen, srcIid) {
  specs = specs || [];
  chosen = chosen || [];
  return specs.map((s, i) => {
    const r = chosen[i] ?? null;
    if (!targetLegal(state, pid, s, r, srcIid)) throw new Error('Ungültiges Ziel');
    return r;
  });
}

export function describeRef(state, r) {
  if (!r) return '–';
  if (r.k === 'player') return state.players[r.id].name;
  if (r.k === 'perm') { const p = perm(state, r.iid); return p ? def(p.card).name : '?'; }
  if (r.k === 'stack') { const s = state.stack.find(x => x.sid === r.sid); return s ? def(s.card).name : '?'; }
  return '?';
}
function describeTargets(state, targets) {
  const t = (targets || []).filter(Boolean);
  return t.length ? ' auf ' + t.map(r => describeRef(state, r)).join(' und ') : '';
}

function passPriority(state, pid) {
  state.passes++;
  const living = state.players.filter(p => !state.teams[p.team].lost).length;
  if (state.passes >= living) {
    state.passes = 0;
    if (state.stack.length) {
      resolveTop(state);
      checkSBA(state);
      if (!state.over) state.priority = activePlayers(state)[0];
    } else {
      state.priority = null;
      state.stepDone = true;
    }
  } else {
    state.priority = nextSeat(state, pid);
  }
}

// ---------------------------------------------------------------- Abhandeln
function resolveTop(state) {
  const item = state.stack.pop();
  const d = def(item.card);
  // Ziele erneut prüfen
  let targets = item.targets || [];
  const specList = item.kind === 'spell' ? spellSpecs(d, item.kicked) : (item.trigSpecs || item.abSpecs || null);
  if (specList && specList.length) {
    const legal = targets.map((r, i) => (r && targetLegal(state, item.ctrl, specList[i], r, item.src?.iid ?? item.card.iid)) ? r : null);
    if (targets.some(Boolean) && legal.every(x => !x)) {
      log(state, `${d.name} verpufft (kein gültiges Ziel mehr).`);
      if (item.kind === 'spell') state.players[item.card.owner].graveyard.push(item.card);
      return;
    }
    targets = legal;
  }
  if (item.kind === 'spell') {
    if (d.type === 'figur' || d.type === 'ramsch' || d.type === 'bann') {
      if (d.aura) {
        if (!targets[0]) { state.players[item.card.owner].graveyard.push(item.card); return; }
        enterBattlefield(state, item.card, item.ctrl, { attachedTo: targets[0].iid, kicked: item.kicked });
      } else {
        enterBattlefield(state, item.card, item.ctrl, { kicked: item.kicked });
      }
      log(state, `${d.name} kommt ins Spiel.`);
      return;
    }
    runFx(state, (item.kicked && d.kfx) || d.fx || [], { ctrl: item.ctrl, src: { iid: item.card.iid, card: item.card }, targets });
    state.players[item.card.owner].graveyard.push(item.card);
  } else {
    runFx(state, item.fx || [], { ctrl: item.ctrl, src: { ...item.src, ctrl: item.ctrl }, targets });
  }
}

function refPerm(state, ctx, t) {
  if (t === 'self') return ctx.src?.perm && perm(state, ctx.src.perm.iid);
  const r = ctx.targets[t];
  return r && r.k === 'perm' ? perm(state, r.iid) : null;
}

function runFx(state, fx, ctx) {
  const me = state.players[ctx.ctrl];
  const myTeam = me.team;
  for (const f of fx) {
    switch (f.op) {
      case 'gain': teamLife(state, myTeam, f.n); log(state, `${teamName(state, myTeam)} erhält ${f.n} Leben.`); break;
      case 'damage': {
        const r = ctx.targets[f.t];
        if (r) { damage(state, ctx.src, r, f.n); log(state, `${def(ctx.src.card).name} fügt ${describeRef(state, r)} ${f.n} Schaden zu.`); }
        break;
      }
      case 'damageEachOpp':
        for (const o of opponents(state, ctx.ctrl)) damage(state, ctx.src, { k: 'player', id: o }, f.n);
        log(state, `${def(ctx.src.card).name} fügt jedem Gegner ${f.n} Schaden zu.`);
        break;
      case 'damageAllCreatures':
        for (const p of [...state.bf]) if (isCreature(p) && !(f.noFlying && hasKw(state, p, 'flattert'))) damage(state, ctx.src, { k: 'perm', iid: p.iid }, f.n);
        break;
      case 'drain': {
        const r = ctx.targets[f.t];
        if (r) { teamLife(state, state.players[r.id].team, -f.n); teamLife(state, myTeam, f.n); log(state, `${describeRef(state, r)} verliert ${f.n} Leben.`); }
        break;
      }
      case 'drainEach': {
        const teams = new Set(opponents(state, ctx.ctrl).map(o => state.players[o].team));
        for (const o of opponents(state, ctx.ctrl)) teamLife(state, state.players[o].team, -f.n);
        teamLife(state, myTeam, f.n);
        if (teams.size) log(state, `${def(ctx.src.card).name}: Gegner verlieren Leben.`);
        break;
      }
      case 'draw': draw(state, ctx.ctrl, f.n); break;
      case 'loseLife': teamLife(state, myTeam, -f.n); log(state, `${teamName(state, myTeam)} verliert ${f.n} Leben.`); break;
      case 'exileAllOppPow':
        for (const p of [...state.bf]) if (isCreature(p) && state.players[p.ctrl].team !== myTeam && stats(state, p).p >= f.minPow) leaveBattlefield(state, p, 'exile');
        log(state, `${def(ctx.src.card).name}: Die Großen müssen gehen.`);
        break;
      case 'bounceAllOpp':
        for (const p of [...state.bf]) if (isCreature(p) && state.players[p.ctrl].team !== myTeam) leaveBattlefield(state, p, 'hand');
        log(state, `${def(ctx.src.card).name}: Alle gegnerischen Kreaturen gehen nach Hause.`);
        break;
      case 'damageAllOppCreatures':
        for (const p of [...state.bf]) if (isCreature(p) && state.players[p.ctrl].team !== myTeam) damage(state, ctx.src, { k: 'perm', iid: p.iid }, f.n);
        log(state, `${def(ctx.src.card).name} fügt jeder gegnerischen Kreatur ${f.n} Schaden zu.`);
        break;
      case 'loot': draw(state, ctx.ctrl, f.n); state.pending.push({ type: 'discard', pid: ctx.ctrl, n: f.n, reason: def(ctx.src.card).name }); break;
      case 'discardSelf': state.pending.push({ type: 'discard', pid: ctx.ctrl, n: f.n, reason: def(ctx.src.card).name }); break;
      case 'discard': {
        const r = ctx.targets[f.t];
        if (r) state.pending.push({ type: 'discard', pid: r.id, n: f.n, reason: def(ctx.src.card).name });
        break;
      }
      case 'destroy': { const p = refPerm(state, ctx, f.t); if (p) { log(state, `${def(p.card).name} wird zerstört.`); leaveBattlefield(state, p, 'graveyard'); } break; }
      case 'exile': { const p = refPerm(state, ctx, f.t); if (p) { log(state, `${def(p.card).name} wird ins Exil geschickt.`); leaveBattlefield(state, p, 'exile'); } break; }
      case 'bounce': { const p = refPerm(state, ctx, f.t); if (p) { log(state, `${def(p.card).name} geht zurück auf die Hand.`); leaveBattlefield(state, p, 'hand'); } break; }
      case 'tap': { const p = refPerm(state, ctx, f.t); if (p) p.tapped = true; break; }
      case 'freeze': { const p = refPerm(state, ctx, f.t); if (p) { p.tapped = true; p.frozen = true; } break; }
      case 'tapAllOpp':
        for (const p of state.bf) if (isCreature(p) && state.players[p.ctrl].team !== myTeam) p.tapped = true;
        log(state, `Alle gegnerischen Kreaturen sind geblendet.`);
        break;
      case 'bounceAll': for (const p of [...state.bf]) if (isCreature(p)) leaveBattlefield(state, p, 'hand'); log(state, 'Alle Kreaturen gehen nach Hause.'); break;
      case 'destroyAll': for (const p of [...state.bf]) if (isCreature(p)) leaveBattlefield(state, p, 'graveyard'); log(state, 'Alle Kreaturen werden erlöst.'); break;
      case 'pump': { const p = refPerm(state, ctx, f.t); if (p) p.temp.push({ p: f.p || 0, tt: f.tt || 0, kw: f.kw }); break; }
      case 'pumpMine': for (const p of state.bf) if (isCreature(p) && p.ctrl === ctx.ctrl) p.temp.push({ p: f.p || 0, tt: f.tt || 0, kw: f.kw }); break;
      case 'pumpAll': for (const p of state.bf) if (isCreature(p)) p.temp.push({ p: f.p || 0, tt: f.tt || 0 }); break;
      case 'pumpOtherAttackers': for (const p of state.bf) if (p.attacking && p.iid !== ctx.src.iid) p.temp.push({ p: f.p || 0, tt: f.tt || 0 }); break;
      case 'counters': { const p = refPerm(state, ctx, f.t); if (p) p.counters += f.n; break; }
      case 'token': for (let i = 0; i < f.n; i++) createToken(state, f.tok, ctx.ctrl); log(state, `${me.name} erhält ${f.n}× ${CARDS[f.tok].name}.`); break;
      case 'fight': {
        const a = refPerm(state, ctx, f.a), b = refPerm(state, ctx, f.b);
        if (a && b) {
          const pa = stats(state, a).p, pb = stats(state, b).p;
          damage(state, { ctrl: a.ctrl, perm: a, card: a.card }, { k: 'perm', iid: b.iid }, pa);
          damage(state, { ctrl: b.ctrl, perm: b, card: b.card }, { k: 'perm', iid: a.iid }, pb);
          log(state, `${def(a.card).name} rangelt mit ${def(b.card).name}.`);
        }
        break;
      }
      case 'counter': {
        const r = ctx.targets[f.t];
        const i = r ? state.stack.findIndex(x => x.sid === r.sid) : -1;
        if (i >= 0) {
          const [s] = state.stack.splice(i, 1);
          state.players[s.card.owner].graveyard.push(s.card);
          log(state, `${def(s.card).name} wird wegen Formfehler abgelehnt.`);
        }
        break;
      }
      case 'rampLand': {
        const lib = me.library;
        const cols = me.colors.length ? me.colors : ['W', 'T', 'J', 'B', 'M'];
        const have = c => state.bf.filter(p => p.ctrl === ctx.ctrl && def(p.card).type === 'pfuetze' && def(p.card).color === c).length;
        const order = [...cols].sort((a, b) => have(a) - have(b));
        let card = null;
        for (const c of order) { card = lib.find(x => def(x).type === 'pfuetze' && def(x).color === c); if (card) break; }
        if (!card) card = lib.find(x => def(x).type === 'pfuetze');
        if (card) {
          lib.splice(lib.indexOf(card), 1);
          enterBattlefield(state, card, ctx.ctrl, { tapped: true });
          log(state, `${me.name} findet ${def(card).name}.`);
        }
        shuffle(state, lib);
        break;
      }
      case 'returnCreature': {
        const g = me.graveyard.filter(c => def(c).type === 'figur').sort((a, b) => cmc(def(b).cost) - cmc(def(a).cost));
        if (g[0]) { me.graveyard.splice(me.graveyard.indexOf(g[0]), 1); me.hand.push(g[0]); log(state, `${me.name} gräbt ${def(g[0]).name} aus.`); }
        break;
      }
      case 'selfToHand': {
        const owner = state.players[ctx.src.card.owner];
        const i = owner.graveyard.indexOf(ctx.src.card);
        if (i >= 0) { owner.graveyard.splice(i, 1); owner.hand.push(ctx.src.card); log(state, `${def(ctx.src.card).name}: „Ist doch nur ein Kratzer!“`); }
        break;
      }
      case 'oppBounceLand': {
        const r = ctx.targets[f.t];
        if (!r) break;
        const lands = state.bf.filter(p => p.ctrl === r.id && isLand(p));
        if (!lands.length) break;
        const cnt = {};
        lands.forEach(p => { const c = def(p.card).color; cnt[c] = (cnt[c] || 0) + 1; });
        lands.sort((a, b) => (b.tapped - a.tapped) || cnt[def(b.card).color] - cnt[def(a.card).color]);
        log(state, `${state.players[r.id].name} muss ${def(lands[0].card).name} zurücknehmen.`);
        leaveBattlefield(state, lands[0], 'hand');
        break;
      }
      case 'attach': {
        const eq = ctx.src.perm && perm(state, ctx.src.perm.iid);
        const p = refPerm(state, ctx, f.t);
        if (eq && p && eq.ctrl === ctx.ctrl) eq.attachedTo = p.iid;
        break;
      }
      default: throw new Error('Unbekannter Effekt ' + f.op);
    }
  }
}

// ---------------------------------------------------------------- Entscheidungen
function resolveDecision(state, pend, a) {
  const pl = state.players[pend.pid];
  switch (pend.type) {
    case 'mulligan': {
      if (a.type === 'mulligan' && pl.mulligans < 3) {
        pl.library.push(...pl.hand); pl.hand = [];
        shuffle(state, pl.library);
        draw(state, pl.id, 7, true);
        pl.mulligans++;
        log(state, `${pl.name} mischt neu (${pl.mulligans}).`);
        state.pending[0] = { type: 'mulligan', pid: pl.id };
        if (pl.mulligans >= 3) state.pending[0] = { type: 'bottom', pid: pl.id, n: pl.mulligans };
        return;
      }
      if (a.type !== 'keep' && a.type !== 'mulligan') throw new Error('Behalten oder neu mischen');
      state.pending.shift();
      if (pl.mulligans > 0) state.pending.unshift({ type: 'bottom', pid: pl.id, n: pl.mulligans });
      return;
    }
    case 'bottom': {
      const iids = a.iids || [];
      if (a.type !== 'bottom' || iids.length !== pend.n || new Set(iids).size !== pend.n) throw new Error(`Genau ${pend.n} Karten wählen`);
      for (const iid of iids) {
        const c = pl.hand.find(x => x.iid === iid);
        if (!c) throw new Error('Karte nicht auf der Hand');
        pl.hand.splice(pl.hand.indexOf(c), 1); pl.library.push(c);
      }
      state.pending.shift();
      return;
    }
    case 'discard': {
      const n = Math.min(pend.n, pl.hand.length);
      const iids = a.iids || [];
      if (a.type !== 'discard' || iids.length !== n || new Set(iids).size !== n) throw new Error(`Genau ${n} Karten abwerfen`);
      for (const iid of iids) {
        const c = pl.hand.find(x => x.iid === iid);
        if (!c) throw new Error('Karte nicht auf der Hand');
        pl.hand.splice(pl.hand.indexOf(c), 1); pl.graveyard.push(c);
        log(state, `${pl.name} wirft ${def(c).name} ab.`);
      }
      state.pending.shift();
      return;
    }
    case 'target': {
      const targets = pend.specs.map((s, i) => {
        const r = (a.targets || [])[i] ?? null;
        if (!targetLegal(state, pend.pid, s, r, pend.trig.src.iid)) throw new Error('Ungültiges Ziel');
        return r;
      });
      state.pending.shift();
      if (targets.every(x => !x)) return; // „bis zu einer“: nichts gewählt
      const item = { sid: 't' + state.nextIid++, kind: 'ability', ctrl: pend.pid, src: pend.trig.src, fx: pend.trig.trig.fx, targets, trigger: true, card: pend.trig.src.card, trigSpecs: pend.specs };
      state.stack.push(item);
      return;
    }
    case 'attackers': {
      const iids = a.iids || [];
      for (const iid of iids) {
        const p = perm(state, iid);
        if (!p || p.ctrl !== pend.pid || !canAttack(state, p)) throw new Error('Diese Kreatur kann nicht angreifen');
      }
      state.pending.shift();
      for (const iid of iids) {
        const p = perm(state, iid);
        p.attacking = true;
        if (!hasKw(state, p, 'wachsam')) p.tapped = true;
        ev(state, { k: 'attack', iid });
        state.combat.attackers.push(iid);
        state.combat.order[iid] = [];
      }
      if (iids.length) log(state, `${pl.name} greift an mit ${iids.map(i => def(perm(state, i).card).name).join(', ')}.`);
      for (const iid of iids) { const p = perm(state, iid); const t = def(p.card).on?.attack; if (t) queueTrigger(state, p, t); }
      return;
    }
    case 'blockers': {
      const blocks = a.blocks || [];
      const used = new Set();
      for (const [b, at] of blocks) {
        const bp = perm(state, b), ap = perm(state, at);
        if (!bp || bp.ctrl !== pend.pid || used.has(b) || !ap || !ap.attacking || !canBlock(state, bp, ap)) throw new Error('Ungültiger Block');
        used.add(b);
      }
      state.pending.shift();
      for (const [b, at] of blocks) {
        const bp = perm(state, b);
        bp.blocking = at;
        ev(state, { k: 'block', iid: b, at });
        state.combat.order[at].push(b);
      }
      if (blocks.length) log(state, `${pl.name} blockt: ${blocks.map(([b, at]) => `${def(perm(state, b).card).name} → ${def(perm(state, at).card).name}`).join(', ')}.`);
      if (!state.pending.some(p => p.type === 'blockers')) finishBlocks(state);
      return;
    }
    default: throw new Error('Unbekannte Entscheidung');
  }
}

function finishBlocks(state) {
  const c = state.combat;
  for (const at of c.attackers) {
    const ap = perm(state, at);
    let order = c.order[at];
    if (order.length === 1 && hasKw(state, ap, 'graesslich')) {
      const bp = perm(state, order[0]);
      log(state, `${def(ap.card).name} ist bedrohlich: ein einzelner Blocker reicht nicht.`);
      bp.blocking = null; order = c.order[at] = [];
    }
    ap.blocked = order.length > 0;
    // Schadensreihenfolge: schwächste Blocker zuerst
    order.sort((x, y) => stats(state, perm(state, x)).t - stats(state, perm(state, y)).t);
  }
}

// ---------------------------------------------------------------- Kampfschaden
function combatDamage(state, first) {
  const c = state.combat;
  const defenders = state.teams[defendingTeam(state)].players;
  const defPlayer = defenders.find(pid => !state.teams[state.players[pid].team].lost) ?? defenders[0];
  const deals = [];
  const strikes = (p) => (first ? hasKw(state, p, 'zuerst') : !(hasKw(state, p, 'zuerst') && c.firstDone));
  for (const at of c.attackers) {
    const ap = perm(state, at);
    if (!ap || !strikes(ap)) continue;
    let pw = stats(state, ap).p;
    if (pw <= 0) continue;
    const src = { ctrl: ap.ctrl, perm: ap, card: ap.card };
    if (!ap.blocked) { deals.push([src, { k: 'player', id: defPlayer }, pw]); continue; }
    const blockers = c.order[at].map(i => perm(state, i)).filter(Boolean);
    if (!blockers.length) { if (hasKw(state, ap, 'trampelt')) deals.push([src, { k: 'player', id: defPlayer }, pw]); continue; }
    const dt = hasKw(state, ap, 'pesthauch');
    const tr = hasKw(state, ap, 'trampelt');
    blockers.forEach((b, i) => {
      if (pw <= 0) return;
      const s = stats(state, b);
      const lethal = dt ? 1 : Math.max(0, s.t - b.dmg);
      const last = i === blockers.length - 1;
      const n = last && !tr ? pw : Math.min(pw, lethal);
      if (n > 0) deals.push([src, { k: 'perm', iid: b.iid }, n]);
      pw -= n;
    });
    if (pw > 0 && tr) deals.push([src, { k: 'player', id: defPlayer }, pw]);
  }
  for (const p of state.bf) {
    if (p.blocking == null || !strikes(p)) continue;
    const ap = perm(state, p.blocking);
    if (!ap) continue;
    const pw = stats(state, p).p;
    if (pw > 0) deals.push([{ ctrl: p.ctrl, perm: p, card: p.card }, { k: 'perm', iid: ap.iid }, pw]);
  }
  let toPlayers = 0;
  for (const [src, ref, n] of deals) {
    ev(state, { k: 'strike', from: src.perm.iid, to: ref, n });
    damage(state, src, ref, n, true);
    if (ref.k === 'player') toPlayers += n;
  }
  if (toPlayers) log(state, `${teamName(state, defendingTeam(state))} erleidet ${toPlayers} Kampfschaden.`);
  if (first) c.firstDone = true;
  checkSBA(state);
}

// ---------------------------------------------------------------- Schritte
function enterStep(state, step) {
  for (const pl of state.players) pl.pool = emptyPool();
  state.step = step;
  state.stepDone = false;
  state.priority = null;
  state.passes = 0;
  const act = activePlayers(state);
  switch (step) {
    case 'untap':
      for (const p of state.bf) {
        if (!act.includes(p.ctrl)) continue;
        p.sick = false;
        if (p.frozen) { p.frozen = false; continue; }
        if (p.tapped) ev(state, { k: 'untap', iid: p.iid });
        p.tapped = false;
      }
      for (const pid of act) state.landsPlayed[pid] = 0;
      break;
    case 'upkeep':
      for (const p of state.bf) if (act.includes(p.ctrl) && def(p.card).on?.upkeep) queueTrigger(state, p, def(p.card).on.upkeep);
      break;
    case 'main1':
      for (const p of [...state.bf]) if (act.includes(p.ctrl) && def(p.card).saga) addLore(state, p);
      break;
    case 'draw':
      if (!(state.turn === 1 && state.active === state.startTeam)) for (const pid of act) draw(state, pid, 1);
      break;
    case 'attackers': {
      state.combat = { attackers: [], order: {}, firstDone: false };
      for (const pid of act) if (creaturesOf(state, pid).some(p => canAttack(state, p))) state.pending.push({ type: 'attackers', pid });
      break;
    }
    case 'blockers': {
      if (!state.combat?.attackers.length) { state.stepDone = true; break; }
      const attackers = state.combat.attackers.map(i => perm(state, i));
      for (const pid of state.teams[defendingTeam(state)].players) {
        if (creaturesOf(state, pid).some(b => attackers.some(a => canBlock(state, b, a)))) state.pending.push({ type: 'blockers', pid });
      }
      if (!state.pending.some(p => p.type === 'blockers')) finishBlocks(state);
      break;
    }
    case 'firstDamage': {
      if (!state.combat?.attackers.length) { state.stepDone = true; break; }
      const any = state.bf.some(p => (p.attacking || p.blocking != null) && hasKw(state, p, 'zuerst'));
      if (!any) { state.stepDone = true; break; }
      combatDamage(state, true);
      break;
    }
    case 'damage':
      if (!state.combat?.attackers.length) { state.stepDone = true; break; }
      combatDamage(state, false);
      break;
    case 'combatEnd':
      // creatures stay attacking/blocking until the end-of-combat step is over (see nextStep)
      break;
    case 'cleanup':
      for (const pid of act) {
        const over = state.players[pid].hand.length - MAX_HAND;
        if (over > 0) state.pending.push({ type: 'discard', pid, n: over, reason: 'Handlimit' });
      }
      break;
  }
}

function nextStep(state) {
  const s = state.step;
  if (s === 'pregame' || s === 'cleanup') {
    if (s === 'cleanup') {
      for (const p of state.bf) { p.dmg = 0; p.dt = false; p.temp = []; }
      state.active = 1 - state.active;
    }
    state.turn++;
    log(state, `— Zug ${state.turn}: ${teamName(state, state.active)} —`);
    ev(state, { k: 'turn', team: state.active });
    enterStep(state, 'untap');
    return;
  }
  if (s === 'combatEnd') {
    for (const p of state.bf) { p.attacking = false; p.blocking = null; p.blocked = false; }
    state.combat = null;
  }
  // No attackers: skip blockers and damage, the end-of-combat step still happens
  if (s === 'attackers' && !state.combat?.attackers.length) { enterStep(state, 'combatEnd'); return; }
  enterStep(state, STEPS[STEPS.indexOf(s) + 1]);
}

export function advance(state) {
  for (let guard = 0; guard < 500; guard++) {
    if (state.over) return state;
    checkSBA(state);
    if (state.over) return state;
    flushTriggers(state);
    while (state.pending[0]?.type === 'discard' && state.players[state.pending[0].pid].hand.length === 0) state.pending.shift();
    if (state.pending.length) return state;
    if (state.priority != null) return state;
    if (!state.stepDone && ['attackers', 'blockers', 'firstDamage', 'damage'].includes(state.step) && !state.combat?.attackers.length && !state.stack.length) { state.stepDone = true; continue; }
    if (state.stepDone) { nextStep(state); continue; }
    if (PRIORITY_STEPS.has(state.step) || state.stack.length) {
      state.priority = activePlayers(state).find(pid => !state.teams[state.players[pid].team].lost);
      state.passes = 0;
      return state;
    }
    state.stepDone = true;
  }
  throw new Error('Engine hängt');
}

// Hilfen für Oberfläche und KI
export function attackOptions(state, pid) { return creaturesOf(state, pid).filter(p => canAttack(state, p)); }
export function blockOptions(state, pid) {
  const attackers = (state.combat?.attackers || []).map(i => perm(state, i)).filter(Boolean);
  return creaturesOf(state, pid).filter(b => attackers.some(a => canBlock(state, b, a)));
}
export function topOfStack(state) { return state.stack[state.stack.length - 1] || null; }

// Nur für Tests und Werkzeuge: legt eine Karte direkt ins Spiel.
export function debugPut(state, id, ctrl, opts = {}) {
  const card = { iid: state.nextIid++, id, owner: ctrl };
  const p = enterBattlefield(state, card, ctrl, opts);
  state.trigQueue = opts.keepTriggers ? state.trigQueue : [];
  if (!opts.sick) p.sick = false;
  return p;
}
export function debugHand(state, id, pid) {
  const card = { iid: state.nextIid++, id, owner: pid };
  state.players[pid].hand.push(card);
  return card;
}
