// Puddlehold: Cards – einfache, aber nicht dumme KI.
// Bewertet Figuren nach Werten und Schlagworten, greift nur sicher an (oder wenn es tödlich ist),
// blockt vorteilhaft und wirft sich vor tödlichen Schaden. Zauber nach Punktwert.
import { CARDS, cmc } from './cards.js';
import {
  getActions, legalTargets, stats, hasKw, perm, isCreature, isActive, opponents, creaturesOf,
  canBlock, attackOptions, blockOptions, topOfStack, cardDef as def, teamOf, spellSpecs, isHistoric, controlsLegend,
} from './engine.js';

const KW_VAL = { flattert: 1.5, pesthauch: 1.5, zuerst: 1, trampelt: 0.6, zehnt: 1, graesslich: 1, wachsam: 0.4, eilig: 0.3, langerArm: 0.4, mauer: -1.5 };

export function permValue(state, p) {
  if (!isCreature(p)) return 2 + cmc(def(p.card).cost) * 0.5;
  const s = stats(state, p);
  let v = s.p * 1.1 + s.t * 0.8 + 0.5;
  for (const k of s.kw) v += KW_VAL[k] || 0;
  const d = def(p.card);
  if (d.abilities) v += 1.5;
  if (d.on && Object.keys(d.on).some(k => k !== 'enter')) v += 1;
  if (p.token) v -= 0.3;
  return Math.max(0.5, v);
}
function defValue(d) {
  if (d.type !== 'figur') return cmc(d.cost) * 0.8 + 1;
  let v = (d.p || 0) * 1.1 + (d.t || 0) * 0.8 + 0.5;
  for (const k of d.kw || []) v += KW_VAL[k] || 0;
  if (d.abilities) v += 1.5;
  if (d.on) v += 1.2;
  if (d.whileLegend) v += 0.8;
  if (d.static?.othersBuff) v += 2;
  return v;
}
// Rough value of a list of one-shot effects without targets (tokens, cards, life, ramp)
function fxValue(state, pid, fx) {
  let s = 0;
  for (const f of fx || []) {
    if (f.op === 'token') s += f.n * defValue(CARDS[f.tok]);
    else if (f.op === 'draw') s += f.n * 1.4;
    else if (f.op === 'gain') s += f.n * 0.3;
    else if (f.op === 'drainEach' || f.op === 'damageEachOpp') s += f.n * 1.1;
    else if (f.op === 'rampLand') s += 2;
    else if (f.op === 'pumpMine') s += creaturesOf(state, pid).length * 0.6;
    else s += 1.5;
  }
  return s;
}

const myTeamId = (state, pid) => state.players[pid].team;
const isMine = (state, pid, p) => state.players[p.ctrl].team === myTeamId(state, pid);
const remT = (state, p) => stats(state, p).t - p.dmg;

// Wer stirbt im Zweikampf? (Zuerst und Pesthauch berücksichtigt)
function duel(state, a, b, extraA = { p: 0, t: 0 }, extraB = { p: 0, t: 0 }) {
  const sa = stats(state, a), sb = stats(state, b);
  const aP = sa.p + extraA.p, aT = sa.t + extraA.t - a.dmg, bP = sb.p + extraB.p, bT = sb.t + extraB.t - b.dmg;
  let bDies = aP >= bT || (sa.kw.has('pesthauch') && aP > 0);
  let aDies = bP >= aT || (sb.kw.has('pesthauch') && bP > 0);
  const aFirst = sa.kw.has('zuerst') && !sb.kw.has('zuerst');
  const bFirst = sb.kw.has('zuerst') && !sa.kw.has('zuerst');
  if (aFirst && bDies) aDies = false;
  if (bFirst && aDies) bDies = false;
  return { aDies, bDies };
}

// ---------------------------------------------------------------- Hauptfunktion
export function aiAct(state, pid) {
  const acts = getActions(state, pid);
  if (!acts.length) return null;
  if (acts[0].type === 'decision') return decide(state, pid, acts[0].pending);
  return priority(state, pid, acts);
}

// ---------------------------------------------------------------- Entscheidungen
function decide(state, pid, pend) {
  const pl = state.players[pid];
  switch (pend.type) {
    case 'mulligan': {
      const lands = pl.hand.filter(c => def(c).type === 'pfuetze').length;
      return (lands >= 2 && lands <= 5) || pl.mulligans >= 2 ? { type: 'keep' } : { type: 'mulligan' };
    }
    case 'bottom': return { type: 'bottom', iids: pickWorst(state, pid, pend.n) };
    case 'discard': return { type: 'discard', iids: pickWorst(state, pid, Math.min(pend.n, pl.hand.length)) };
    case 'target': return { type: 'target', targets: chooseTargets(state, pid, pend.specs, pend.trig.trig.fx, pend.trig.src.iid) || pend.specs.map(() => null) };
    case 'attackers': return { type: 'attackers', iids: chooseAttackers(state, pid) };
    case 'blockers': return { type: 'blockers', blocks: chooseBlocks(state, pid) };
  }
  throw new Error('KI kennt Entscheidung nicht: ' + pend.type);
}

function pickWorst(state, pid, n) {
  const pl = state.players[pid];
  const landsInPlay = state.bf.filter(p => p.ctrl === pid && def(p.card).type === 'pfuetze').length;
  const handLands = pl.hand.filter(c => def(c).type === 'pfuetze').length;
  const tooManyLands = landsInPlay + handLands > 6;
  const mana = landsInPlay + Math.min(1, handLands);
  const score = (c) => {
    const d = def(c);
    if (d.type === 'pfuetze') return tooManyLands ? -5 : (handLands > 1 ? 1.5 : 6);
    return defValue(d) - Math.max(0, cmc(d.cost) - mana - 1) * 1.5;
  };
  return [...pl.hand].sort((a, b) => score(a) - score(b)).slice(0, n).map(c => c.iid);
}

// ---------------------------------------------------------------- Ziele
const HARM = new Set(['damage', 'destroy', 'exile', 'bounce', 'tap', 'freeze', 'drain', 'discard', 'oppBounceLand', 'counter']);

function chooseTargets(state, pid, specs, fx, srcIid) {
  if (!specs || !specs.length) return [];
  const out = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const opts = legalTargets(state, pid, spec, srcIid).filter(r => !out.some(o => o && o.k === r.k && o.iid === r.iid));
    if (!opts.length) { if (spec.upTo) { out.push(null); continue; } return null; }
    const f = fx.find(x => x.t === i || x.a === i || x.b === i) || fx[0] || {};
    let best = null, bestS = -Infinity;
    for (const r of opts) {
      const s = scoreTarget(state, pid, f, r, out, fx);
      if (s > bestS) { bestS = s; best = r; }
    }
    if (bestS <= 0) { if (spec.upTo) { out.push(null); continue; } return null; }
    out.push(best);
  }
  return out;
}

function scoreTarget(state, pid, f, r, chosen, fx) {
  if (r.k === 'player') {
    const mine = state.players[r.id].team === myTeamId(state, pid);
    if (f.op === 'damage') {
      if (mine) return -10;
      const life = state.teams[state.players[r.id].team].life;
      return f.n >= life ? 100 : 0.8 * f.n;
    }
    return mine ? -10 : 5;
  }
  if (r.k === 'stack') {
    const s = state.stack.find(x => x.sid === r.sid);
    if (!s || state.players[s.ctrl].team === myTeamId(state, pid)) return -10;
    return 2 + cmc(def(s.card).cost);
  }
  const p = perm(state, r.iid);
  if (!p) return -10;
  const mine = isMine(state, pid, p);
  const v = permValue(state, p);
  switch (f.op) {
    case 'damage': {
      if (mine) return -v;
      return f.n >= remT(state, p) ? v + 1 : -1;
    }
    case 'destroy': case 'exile': return mine ? -v : v;
    case 'bounce': return mine ? -1 : v * 0.6 + (p.token ? 3 : 0) + cmc(def(p.card).cost) * 0.3;
    case 'tap': case 'freeze': return mine ? -1 : (p.tapped ? 0.1 : stats(state, p).p + 0.5);
    case 'pump': {
      const p0 = f.p || 0, t0 = f.tt || 0;
      if (p0 < 0 || t0 < 0) {
        if (mine) return -v;
        if (t0 < 0 && -t0 >= remT(state, p)) return v + 1;
        if (p0 < 0 && (p.attacking || p.blocking)) return stats(state, p).p * 0.8;
        return t0 < 0 ? 0.2 : 0.1;
      }
      if (!mine) return -1;
      return pumpBenefit(state, p, p0, t0) + v * 0.05;
    }
    case 'counters': return mine ? v : -1;
    case 'fight': {
      if (chosen.length === 0) return mine ? stats(state, p).p + remT(state, p) * 0.5 : -1;
      const a = chosen[0] && perm(state, chosen[0].iid);
      if (!a || mine) return -1;
      const r2 = duel(state, a, p);
      return (r2.bDies ? v : 0) - (r2.aDies ? permValue(state, a) : 0);
    }
    case 'attach': return mine ? v : -1;
  }
  return mine ? -1 : 1;
}

// Nutzen einer Stärkung für eine Figur im Kampf
function pumpBenefit(state, p, dp, dt) {
  if (!state.combat) return 0;
  const v = permValue(state, p);
  if (p.attacking) {
    const blockers = (state.combat.order[p.iid] || []).map(i => perm(state, i)).filter(Boolean);
    if (!p.blocked) return dp > 0 && state.step === 'blockers' ? dp * 0.7 : 0;
    if (!blockers.length) return 0;
    const b = blockers[0];
    const before = duel(state, p, b), after = duel(state, p, b, { p: dp, t: dt });
    let gain = 0;
    if (before.aDies && !after.aDies) gain += v;
    if (!before.bDies && after.bDies) gain += permValue(state, b);
    return gain;
  }
  if (p.blocking != null) {
    const a = perm(state, p.blocking);
    if (!a) return 0;
    const before = duel(state, a, p), after = duel(state, a, p, { p: 0, t: 0 }, { p: dp, t: dt });
    let gain = 0;
    if (before.bDies && !after.bDies) gain += v;
    if (!before.aDies && after.aDies) gain += permValue(state, a);
    return gain;
  }
  return 0;
}

// ---------------------------------------------------------------- Angriff
function chooseAttackers(state, pid) {
  const mine = attackOptions(state, pid);
  const oppTeam = 1 - myTeamId(state, pid);
  const oppPlayers = state.teams[oppTeam].players;
  const blockers = state.bf.filter(p => oppPlayers.includes(p.ctrl) && isCreature(p) && !p.tapped && !stats(state, p).cantBlock);
  const oppLife = state.teams[oppTeam].life;
  const myLife = teamOf(state, pid).life;

  // Alles rein, wenn es (fast sicher) tödlich ist
  const powers = mine.map(p => stats(state, p).p).sort((a, b) => b - a);
  const total = powers.reduce((a, b) => a + b, 0);
  const blocked = powers.slice(0, blockers.length).reduce((a, b) => a + b, 0);
  if (total - blocked >= oppLife && mine.length > blockers.length) return mine.map(p => p.iid);

  const chosen = [];
  for (const a of mine) {
    const canBeBlocked = blockers.filter(b => canBlock(state, b, a));
    const sa = stats(state, a);
    if (sa.p <= 0) continue;
    if (!canBeBlocked.length) { chosen.push(a); continue; }
    const graess = sa.kw.has('graesslich') && canBeBlocked.length < 2;
    if (graess) { chosen.push(a); continue; }
    const va = permValue(state, a);
    const safe = canBeBlocked.every(b => {
      const r = duel(state, a, b);
      if (!r.aDies) return true;
      return r.bDies && permValue(state, b) >= va * 0.9;
    });
    if (safe) chosen.push(a);
  }
  // Nicht alles schicken, wenn der Gegenangriff tödlich wäre
  const oppAttack = state.bf.filter(p => oppPlayers.includes(p.ctrl) && isCreature(p) && !stats(state, p).kw.has('mauer')).reduce((s, p) => s + Math.max(0, stats(state, p).p), 0);
  if (oppAttack >= myLife) {
    const homeGuard = creaturesOf(state, pid).filter(p => !chosen.includes(p) || stats(state, p).kw.has('wachsam'));
    if (homeGuard.length === 0 && chosen.length) {
      chosen.sort((x, y) => remT(state, y) - remT(state, x));
      chosen.shift();
    }
  }
  return chosen.map(p => p.iid);
}

// ---------------------------------------------------------------- Blocken
function chooseBlocks(state, pid) {
  const attackers = state.combat.attackers.map(i => perm(state, i)).filter(Boolean)
    .sort((x, y) => stats(state, y).p - stats(state, x).p);
  const free = blockOptions(state, pid);
  const used = new Set();
  const blocks = [];
  const life = teamOf(state, pid).life;
  const alreadyBlocked = (a) => (state.combat.order[a.iid] || []).length > 0;

  for (const a of attackers) {
    if (alreadyBlocked(a)) continue;
    if (stats(state, a).kw.has('graesslich')) continue;
    const cands = free.filter(b => !used.has(b.iid) && canBlock(state, b, a));
    if (!cands.length) continue;
    const va = permValue(state, a);
    let best = null, bestS = 0;
    for (const b of cands) {
      const r = duel(state, a, b);
      const vb = permValue(state, b);
      let s = 0;
      if (r.aDies && !r.bDies) s = 10 + va - vb * 0.1;
      else if (!r.bDies) s = 4 + stats(state, a).p * 0.3 - vb * 0.05;
      else if (r.aDies && vb <= va) s = 2 + va - vb;
      if (s > bestS) { bestS = s; best = b; }
    }
    if (best) { used.add(best.iid); blocks.push([best.iid, a.iid]); }
  }
  // Tödlicher Schaden? Dann Spielsteine und Kleinzeug opfern
  const unblocked = () => attackers.filter(a => !alreadyBlocked(a) && !blocks.some(x => x[1] === a.iid));
  const incoming = () => unblocked().reduce((s, a) => s + Math.max(0, stats(state, a).p), 0);
  if (incoming() >= life) {
    for (const a of unblocked().sort((x, y) => stats(state, y).p - stats(state, x).p)) {
      if (incoming() < life) break;
      if (stats(state, a).kw.has('graesslich')) {
        const two = free.filter(b => !used.has(b.iid) && canBlock(state, b, a)).sort((x, y) => permValue(state, x) - permValue(state, y)).slice(0, 2);
        if (two.length === 2) { two.forEach(b => { used.add(b.iid); blocks.push([b.iid, a.iid]); }); }
        continue;
      }
      const c = free.filter(b => !used.has(b.iid) && canBlock(state, b, a)).sort((x, y) => permValue(state, x) - permValue(state, y))[0];
      if (c) { used.add(c.iid); blocks.push([c.iid, a.iid]); }
    }
  }
  return blocks;
}

// ---------------------------------------------------------------- Priorität
function priority(state, pid, acts) {
  const me = state.players[pid];
  const myTurn = isActive(state, pid);
  const main = myTurn && (state.step === 'main1' || state.step === 'main2') && state.stack.length === 0;
  const top = topOfStack(state);
  const oppOnTop = top && state.players[top.ctrl].team !== me.team;

  // Pfütze legen
  if (main) {
    const lands = acts.filter(a => a.type === 'land');
    if (lands.length) return bestLand(state, pid, lands);
  }

  let best = null, bestS = 0.5;
  for (const a of acts) {
    if (a.type === 'pass' || a.type === 'land') continue;
    const r = scoreAction(state, pid, a, { main, myTurn, oppOnTop, top });
    if (r && r.score > bestS) { bestS = r.score; best = r.action; }
  }
  return best || { type: 'pass' };
}

function bestLand(state, pid, lands) {
  const me = state.players[pid];
  const need = {};
  for (const c of me.hand) {
    const d = def(c);
    for (const ch of (d.cost || '').replace(/^[0-9]+/, '')) need[ch] = (need[ch] || 0) + 1;
  }
  const have = {};
  state.bf.filter(p => p.ctrl === pid && def(p.card).type === 'pfuetze').forEach(p => { const c = def(p.card).color; have[c] = (have[c] || 0) + 1; });
  let best = lands[0], bs = -Infinity;
  for (const a of lands) {
    const c = def(me.hand.find(x => x.iid === a.iid)).color;
    const s = (need[c] || 0) - (have[c] || 0) * 0.7;
    if (s > bs) { bs = s; best = a; }
  }
  return best;
}

function scoreAction(state, pid, a, ctx) {
  const me = state.players[pid];
  let d, fx, specs, srcIid;
  if (a.type === 'cast') {
    const c = me.hand.find(x => x.iid === a.iid);
    d = def(c); srcIid = c.iid; specs = spellSpecs(d, a.kicked);
    fx = (a.kicked && d.kfx) || d.fx || [];
  } else if (a.type === 'activate') {
    const p = perm(state, a.iid);
    d = def(p.card); srcIid = p.iid;
    const ab = d.abilities[a.ai];
    specs = ab.target || []; fx = ab.fx || [];
    return scoreAbility(state, pid, a, p, ab, specs, fx, ctx);
  } else if (a.type === 'equip') {
    const p = perm(state, a.iid);
    if (p.attachedTo != null) return null;
    const t = chooseTargets(state, pid, a.specs, [{ op: 'attach', t: 0 }], p.iid);
    if (!t) return null;
    return { score: 2, action: { ...a, targets: t } };
  } else return null;

  const instant = d.type === 'kniff';
  const sorceryWindow = ctx.main;
  const oppEnd = !ctx.myTurn && state.step === 'end' && !state.stack.length;
  const combat = !!state.combat && (state.step === 'blockers' || state.step === 'firstDamage') && !state.stack.length;
  const oppAttackStep = !ctx.myTurn && state.step === 'attackers' && !state.stack.length;

  // Bleibende Karten
  if (d.type === 'figur') {
    if (!sorceryWindow) return null;
    let s = defValue(d) + cmc(d.cost) * 0.4;
    if (d.legend && state.bf.some(p => p.ctrl === pid && p.card.id === d.id)) return null;
    if (d.on?.enter?.target) {
      const t = chooseTargets(state, pid, d.on.enter.target, d.on.enter.fx, srcIid);
      if (t && t.some(Boolean)) s += 1.5;
    }
    if (d.on?.enter?.fx?.some(f => f.op === 'tapAllOpp')) s += 1;
    if (a.kicked) {
      let k = (d.kcounters || 0) * 1.9;
      const kt = d.on?.kicked;
      if (kt?.target) { const t = chooseTargets(state, pid, kt.target, kt.fx, srcIid); k += t && t.some(Boolean) ? 2.5 : -1; }
      else if (kt) k += fxValue(state, pid, kt.fx);
      s += k;
    }
    s += historicBonus(state, pid, d);
    return { score: 3 + s, action: { ...a, targets: [] } };
  }
  if (d.type === 'ramsch') {
    if (!sorceryWindow) return null;
    if (d.legend && state.bf.some(p => p.ctrl === pid && p.card.id === d.id)) return null;
    return { score: 2.5 + cmc(d.cost) * 0.2 + historicBonus(state, pid, d), action: { ...a, targets: [] } };
  }
  if (d.saga) {
    if (!sorceryWindow) return null;
    return { score: 3 + d.saga.reduce((n, ch) => n + (ch.target ? 1.8 : fxValue(state, pid, ch.fx)), 0) * 0.7 + historicBonus(state, pid, d), action: { ...a, targets: [] } };
  }
  if (d.type === 'bann') {
    if (!sorceryWindow) return null;
    if (d.aura) {
      const harmful = d.attach?.cantAttack;
      const t = chooseTargets(state, pid, specs, [{ op: harmful ? 'destroy' : 'counters', t: 0 }], srcIid);
      if (!t) return null;
      const p = perm(state, t[0].iid);
      return { score: 2 + permValue(state, p) * (harmful ? 0.8 : 0.4), action: { ...a, targets: t } };
    }
    const st = d.static;
    let s = 3;
    if (st?.cantAttackPow) {
      const big = state.bf.filter(p => isCreature(p) && stats(state, p).p >= st.cantAttackPow);
      s = big.filter(p => !isMine(state, pid, p)).length * 3 - big.filter(p => isMine(state, pid, p)).length * 3;
    }
    if (st?.mineBuff) s = creaturesOf(state, pid).length * 1.2 + 1;
    return { score: s, action: { ...a, targets: [] } };
  }

  // Einmalige Effekte
  const ops = fx.map(f => f.op);
  let t = [];
  if (specs.length) {
    t = chooseTargets(state, pid, specs, fx, srcIid);
    if (!t) return null;
  }
  let s = 0;
  const tgtPerm = (i) => t[i] && t[i].k === 'perm' ? perm(state, t[i].iid) : null;

  if (ops.includes('counter')) {
    if (!ctx.oppOnTop) return null;
    const c = ctx.top.card ? cmc(def(ctx.top.card).cost) : 0;
    const hitsMe = (ctx.top.targets || []).some(r => r && ((r.k === 'perm' && perm(state, r.iid) && isMine(state, pid, perm(state, r.iid))) || (r.k === 'player' && state.players[r.id].team === me.team)));
    if (ctx.top.kind !== 'spell') return null;
    s = (c >= 3 ? c + 1 : 0) + (hitsMe ? 4 : 0);
    return s > 0 ? { score: s, action: { ...a, targets: [{ k: 'stack', sid: ctx.top.sid }] } } : null;
  }
  // Nicht in eigene Zauber hinein antworten (außer Kampftricks)
  if (state.stack.length && !ops.includes('pump')) {
    // Entfernen als Antwort ist erlaubt, wenn die eigene Figur sonst stirbt – vereinfachend: nein.
    if (!(ctx.oppOnTop && instant && (ops.includes('destroy') || ops.includes('damage')))) return null;
  }
  for (const [i, f] of fx.entries()) {
    switch (f.op) {
      case 'damage': case 'destroy': case 'exile': case 'bounce': {
        const r = t[f.t];
        s += r ? scoreTarget(state, pid, f, r, [], fx) : 0;
        break;
      }
      case 'pump': {
        const p = tgtPerm(f.t);
        if (!p) break;
        if ((f.p || 0) < 0 || (f.tt || 0) < 0) s += scoreTarget(state, pid, f, t[f.t], [], fx);
        else s += pumpBenefit(state, p, f.p || 0, f.tt || 0);
        break;
      }
      case 'pumpMine': {
        if (!state.combat) break;
        for (const p of creaturesOf(state, pid)) s += pumpBenefit(state, p, f.p || 0, f.tt || 0);
        break;
      }
      case 'tap': { const p = tgtPerm(f.t); s += p && !isMine(state, pid, p) && !p.tapped ? 0.3 : 0; break; }
      case 'draw': s += f.n * 1.4; break;
      case 'discardSelf': s -= f.n * 0.8; break;
      case 'gain': s += f.n * (teamOf(state, pid).life < 8 ? 0.8 : 0.25); break;
      case 'drain': s += f.n * 1.1; break;
      case 'discard': s += Math.min(f.n, state.players[t[f.t]?.id ?? pid].hand.length) * 1.2; break;
      case 'token': s += f.n * defValue(CARDS[f.tok]); break;
      case 'destroyAll': case 'bounceAll': {
        let mineV = 0, theirs = 0;
        for (const p of state.bf) if (isCreature(p)) (isMine(state, pid, p) ? (mineV += permValue(state, p)) : (theirs += permValue(state, p)));
        s += (theirs - mineV) * (f.op === 'bounceAll' ? 0.5 : 1) - 4;
        break;
      }
      case 'pumpAll': case 'damageAllCreatures': {
        let diff = 0;
        for (const p of state.bf) {
          if (!isCreature(p)) continue;
          if (f.noFlying && hasKw(state, p, 'flattert')) continue;
          const dies = f.op === 'pumpAll' ? remT(state, p) + (f.tt || 0) <= 0 : f.n >= remT(state, p);
          if (dies) diff += isMine(state, pid, p) ? -permValue(state, p) : permValue(state, p);
        }
        s += diff - 2;
        break;
      }
      case 'fight': {
        const x = tgtPerm(f.a), y = tgtPerm(f.b);
        if (!x || !y) return null;
        const r = duel(state, x, y);
        s += (r.bDies ? permValue(state, y) : 0) - (r.aDies ? permValue(state, x) : 0) - 0.5;
        break;
      }
      case 'loseLife': s -= f.n * (teamOf(state, pid).life < 8 ? 1 : 0.3); break;
      case 'damageEachOpp': s += f.n * 1.1; break;
      case 'exileAllOppPow': case 'bounceAllOpp': case 'damageAllOppCreatures': {
        let v = 0;
        for (const p of state.bf) {
          if (!isCreature(p) || isMine(state, pid, p)) continue;
          if (f.op === 'exileAllOppPow' && stats(state, p).p < f.minPow) continue;
          if (f.op === 'damageAllOppCreatures' && f.n < remT(state, p)) continue;
          v += permValue(state, p) * (f.op === 'bounceAllOpp' ? 0.55 : 1);
        }
        s += v - 2;
        break;
      }
      case 'rampLand': s += state.bf.filter(p => p.ctrl === pid && def(p.card).type === 'pfuetze').length < 7 ? 3 : 0.5; break;
      default: s += 0.5;
    }
  }
  // Zeitpunkt
  const isPump = ops.includes('pump') && fx.every(f => f.op !== 'pump' || (f.p || 0) >= 0 && (f.tt || 0) >= 0) || ops.includes('pumpMine');
  if (isPump) return combat && s > 1 ? { score: s, action: { ...a, targets: t } } : null;
  if (instant) {
    const removal = ops.some(o => ['damage', 'destroy', 'exile', 'bounce'].includes(o)) || fx.some(f => f.op === 'pump' && (f.tt || 0) < 0);
    const shrink = fx.some(f => f.op === 'pump' && (f.p || 0) < 0 && !(f.tt < 0));
    if (shrink) return combat && s > 1 ? { score: s, action: { ...a, targets: t } } : null;
    if (removal) {
      if (sorceryWindow || oppAttackStep || oppEnd || combat || (ctx.oppOnTop)) return s > 1 ? { score: s, action: { ...a, targets: t } } : null;
      return null;
    }
    // Ziehen, Leben usw.: am Ende des gegnerischen Zuges, sonst im zweiten Hauptschritt
    if (oppEnd || (ctx.main && state.step === 'main2')) return s > 0.8 ? { score: s, action: { ...a, targets: t } } : null;
    return null;
  }
  if (!sorceryWindow) return null;
  return s > 0.8 ? { score: s, action: { ...a, targets: t } } : null;
}

// Historic spells trigger my own "whenever you cast a historic spell" cards
function historicBonus(state, pid, d) {
  if (!isHistoric(d)) return 0;
  return state.bf.filter(p => p.ctrl === pid && def(p.card).on?.castHistoric).length * 1.5;
}

function scoreAbility(state, pid, a, p, ab, specs, fx, ctx) {
  const oppEnd = !ctx.myTurn && state.step === 'end' && !state.stack.length;
  const combat = !!state.combat && state.step === 'blockers' && !state.stack.length;
  let t = [];
  if (specs.length) {
    t = chooseTargets(state, pid, specs, fx, p.iid);
    if (!t) return null;
  }
  const f = fx[0] || {};
  if (state.stack.length) return null;
  if (f.op === 'loot' || f.op === 'draw') {
    if (oppEnd || (ctx.main && state.step === 'main2')) return { score: 1.6, action: { ...a, targets: t } };
    return null;
  }
  if (f.op === 'gain') return teamOf(state, pid).life <= 6 ? { score: 3, action: { ...a, targets: t } } : null;
  if (f.op === 'token') {
    if (ctx.main || oppEnd) return { score: 1 + f.n * defValue(CARDS[f.tok]) * 0.6, action: { ...a, targets: t } };
    return null;
  }
  if (f.op === 'damage' || f.op === 'pump') {
    const r = t[0];
    if (!r) return null;
    const s = scoreTarget(state, pid, f, r, [], fx);
    const kills = r.k === 'perm' && s > 1;
    if (kills && (ctx.main || oppEnd || combat)) return { score: s, action: { ...a, targets: t } };
    if (r.k === 'player' && oppEnd && s > 0) return { score: 1, action: { ...a, targets: t } };
    if (f.op === 'pump' && combat && s > 0.5) return { score: s, action: { ...a, targets: t } };
    return null;
  }
  return null;
}
