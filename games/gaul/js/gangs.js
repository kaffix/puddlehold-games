// Gangs and their quarters (Banden und Reviere, draft section 7). Land I has three gangs, each
// with its quarters, its notice board and its colour; the watch holds the old town, the castle hill
// and the market town. Standing per gang runs from hated to blood brother: a job for one gang
// raises it there and lowers it with the other two. Hostile gangs go for you in their quarters;
// respected ones pay more at their fence and knock over the watch on your heels. Allied with a gang
// you can take a quarter for it: tear down the board there and hold the place until the bell.
// Each gang has a row of six jobs and a boss job that ends with its own fast horse.
import { districtAt } from './world.js';
import { moveBy, blocked, hurt, action, raise, addHorse, finishMission, failMission, SPEED } from './sim.js';
import { walkStride } from './stride.js';
import { LANDS, land } from './lands.js';
import { defendStep, raidLost } from './band.js';

// The gangs of the active land (lands.js); initGangs fills them in for each new town.
export const GANGS = LANDS[0].gangs.slice();
export const WATCH = 255; // owner of the quarters no gang holds
export let BURGBERG = 1; // the quarter that cannot be taken (castle hill, palace)
export const REP = { hated: -60, hostile: -25, respected: 25, blood: 70 };
export const STAGES = ['hated', 'hostile', 'neutral', 'respected', 'blood'];
export const stage = (r) => (r <= REP.hated ? 0 : r <= REP.hostile ? 1 : r < REP.respected ? 2 : r < REP.blood ? 3 : 4);
export const REP_JOB = 18, REP_FOE = -8, REP_HIT = -4, REP_TURF = -20;
export const FENCE_BONUS = 1.2; // a respected gang's fence pays a fifth more
const MEM = { per: 5, near: 16, far: 34, gone: 52, sight: 28, speed: 4.4, help: 5, hit: 1, hitCool: 1.2 };
export const TURF = { hold: 45, radius: 12, away: 6, wave: 7, defenders: 8, helpers: 3, rebuild: 60 };
export const CHAIN = ['deliver', 'sabotage', 'chase', 'distract', 'carry', 'conquer'];
export const GANG_TYPES = new Set([...CHAIN, 'boss', 'turf', 'defend']);
export const BOSS_PRICE = 300; // the boss horse at the fence
export const DOWN = 180; // s a sabotaged board stays down

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const ang = (dx, dy) => Math.atan2(dx, -dy);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function initGangs(g) {
  GANGS.length = 0; GANGS.push(...land().gangs);
  BURGBERG = land().keep;
  g.turf = new Array(8).fill(WATCH);
  GANGS.forEach((k, i) => { for (const d of k.turf) g.turf[d] = i; });
  g.rep = GANGS.map(() => 0);
  g.chain = GANGS.map(() => 0);
  g.bossDone = GANGS.map(() => false);
  g.members = [];
  g.boardDown = new Map(); // board -> game time when it stands again
  g.repT = GANGS.map(() => -9);
}

export const hereDistrict = (g, at = g.player) => districtAt(g.world, at.x, at.y);
export const boardUp = (g, b) => !(g.boardDown.get(b) > g.t);
export const owner = (g, b) => g.turf[b.d];
/** The thief's own band (band.js), when he has founded one: the last gang of the list. */
export const ownGang = () => GANGS.findIndex((k) => k.own);
export const isOwn = (gi) => !!GANGS[gi]?.own;
export function addRep(g, gi, by) {
  if (isOwn(gi)) return; // your own people stand by you whatever happens
  const before = stage(g.rep[gi]);
  g.rep[gi] = clamp(g.rep[gi] + by, -100, 100);
  const now = stage(g.rep[gi]);
  g.events.push({ type: 'rep', gang: gi, by, rep: g.rep[gi], stage: now, changed: now !== before });
}
/** A job for gang gi is done: standing up there, down with the other two (they all feud). */
export function jobDone(g, gi) {
  if (isOwn(gi)) return;
  addRep(g, gi, REP_JOB);
  GANGS.forEach((_, j) => { if (j !== gi && !isOwn(j)) addRep(g, j, REP_FOE); });
}
/** The gang that stands with you most, if it respects you at all, else -1. */
export function ally(g) {
  let best = -1;
  g.rep.forEach((r, i) => { if (!isOwn(i) && r >= REP.respected && (best < 0 || r > g.rep[best])) best = i; });
  return best;
}
/** The fence in a respected gang's quarter pays more. */
export function fenceBonus(g, r) {
  const o = g.turf[districtAt(g.world, r.x + r.w / 2, r.y + r.h / 2)];
  return o !== WATCH && g.rep[o] >= REP.respected ? FENCE_BONUS : 1;
}

// ---------- jobs ----------
function nearestBoard(g, test) {
  let best = null, bd = Infinity;
  for (const b of g.world.boards) { if (!test(b)) continue; const d = dist2(b, g.player); if (d < bd) { bd = d; best = b; } }
  return best;
}
function roadSpot(g, min, max) {
  const spots = (g.world.roadSpots || []).filter((s) => { const d = dist2(s, g.player); return d > min * min && d < max * max; });
  return spots.length ? spots[Math.floor(g.rand() * spots.length)] : null;
}
/** E at a gang's board: the next job of its row, the boss job, or null (the caller falls back
 *  to an ordinary job for the gang). Returns 'refused' when the gang will not deal with you. */
export function gangJob(g, gi, b) {
  if (g.rep[gi] <= REP.hostile) { g.events.push({ type: 'gangRefuse', gang: gi }); return 'refused'; }
  const step = g.chain[gi], p = g.player;
  const base = { gang: gi, board: b, at: { x: b.x, y: b.y } };
  if (step >= CHAIN.length) return !g.bossDone[gi] && g.rep[gi] >= REP.blood ? bossJob(g, gi, base) : null;
  const type = CHAIN[step];
  const foeBoard = nearestBoard(g, (q) => owner(g, q) !== gi && owner(g, q) !== WATCH && boardUp(g, q))
    || nearestBoard(g, (q) => owner(g, q) !== gi && q.d !== BURGBERG && boardUp(g, q));
  let m = null;
  if (type === 'deliver') {
    const coats = ['chestnut', 'dun', 'grey', 'black', 'white'];
    m = { type, coat: coats[Math.floor(g.rand() * coats.length)], reward: 70, until: g.t + 600, target: base.at };
  } else if (type === 'sabotage' && foeBoard) {
    m = { type, foeBoard, reward: 60, until: g.t + 420, target: { x: foeBoard.x, y: foeBoard.y } };
  } else if (type === 'chase') {
    const s = roadSpot(g, 50, 150);
    if (!s) return null;
    const kind = land().carts[0], coach = { kind, x: s.x, y: s.y, route: s.route, i: s.i + 1, dir: 1, heading: 0, speed: 0, phase: 0, coat: kind === 'coach' ? 'grey' : '', r: 0.42, wait: 0, mark: true };
    g.travellers.push(coach);
    m = { type, coach, reward: 120, until: g.t + 480, target: { x: s.x, y: s.y } };
  } else if (type === 'distract') {
    m = { type, need: 25, held: 0, reward: 80, until: g.t + 240 };
  } else if (type === 'carry' && foeBoard) {
    const h = addHorse(g, b.x + 2, b.y + 1.5, false, GANGS[gi].horse);
    h.stolen = true; h.hot = gi;
    m = { type, horse: h, drop: { x: foeBoard.x + 3, y: foeBoard.y + 3 }, reward: 110, until: g.t + 420, target: { x: h.x, y: h.y } };
  } else if (type === 'conquer') {
    m = { type, reward: 150, until: g.t + 900, target: foeBoard ? { x: foeBoard.x, y: foeBoard.y } : null };
  }
  if (!m) return null;
  return Object.assign(m, base, { chain: step });
}
function bossJob(g, gi, base) {
  // the rival boss's horse, from the rival's home quarter, guarded by three of his people
  const rival = [0, 1, 2].filter((j) => j !== gi).sort((a, b) => g.rep[a] - g.rep[b])[0];
  const home = g.world.boards.find((q) => q.d === GANGS[rival].turf[0]) || base.board;
  const h = addHorse(g, home.x + 4, home.y + 3, false, GANGS[rival].horse);
  h.bossOf = rival;
  for (let i = 0; i < 3; i++) spawnMember(g, rival, h.x + Math.sin(i * 2.1) * 3, h.y - Math.cos(i * 2.1) * 3, { guardOf: h });
  return Object.assign({ type: 'boss', horse: h, rival, reward: 250, until: g.t + 900, target: { x: h.x, y: h.y } }, base);
}

/** For whom a torn-down board is fought over: the gang of a conquer job, else the own band, else the ally. */
export function attacker(g) {
  const m = g.mission;
  if (m) return m.type === 'conquer' ? m.gang : -1;
  const own = ownGang();
  return own >= 0 ? own : ally(g);
}

/** A board is hit (shot or shove). Sabotage job: it goes down. Allied with a gang (or out to take
 *  a quarter for it): the fight for the quarter starts. Returns true when something happened. */
export function hitBoard(g, b) {
  if (!boardUp(g, b)) return false;
  const m = g.mission, o = owner(g, b);
  if (m && m.type === 'sabotage' && m.foeBoard === b) {
    g.boardDown.set(b, g.t + DOWN);
    if (o !== WATCH) addRep(g, o, -15); else raise(g, 2, 'sabotage');
    g.events.push({ type: 'boardDown', board: b });
    g.taler += m.reward; finishMission(g);
    return true;
  }
  const att = attacker(g);
  if (att < 0 || o === att || b.d === BURGBERG) return false;
  const chain = m && m.type === 'conquer' ? m : null;
  g.boardDown.set(b, Infinity);
  const fight = {
    type: 'turf', gang: att, board: b, district: b.d, defender: o, left: TURF.hold, away: 0, waveT: 0, sent: 0,
    reward: chain ? chain.reward : 100, chain: chain ? chain.chain : undefined, until: g.t + 600, target: { x: b.x, y: b.y }, at: { x: b.x, y: b.y },
  };
  g.mission = fight;
  if (o === WATCH) raise(g, 3, 'turf'); else addRep(g, o, REP_TURF);
  for (let i = 0; i < TURF.helpers; i++) {
    const a = (i / TURF.helpers) * Math.PI * 2;
    spawnMember(g, att, g.player.x + Math.sin(a) * 2.5, g.player.y - Math.cos(a) * 2.5, { helper: true });
  }
  g.events.push({ type: 'boardDown', board: b }, { type: 'mission', state: 'start', mission: fight });
  return true;
}

/** Per step: the gang jobs' own goals. Returns true while a gang job is running. */
export function gangMissionStep(g, dt) {
  const m = g.mission, p = g.player;
  if (!m || !GANG_TYPES.has(m.type)) return false;
  const h = p.horse;
  const atBoard = h && h.speed < 3 && dist2(p, m.at) < 3.5 * 3.5;
  if (m.type === 'deliver') {
    if (atBoard && h.stolen && (h.kind || 'horse') === 'horse' && (h.coat || '') === m.coat) { takeHorse(g, h); g.taler += m.reward; finishMission(g); }
  } else if (m.type === 'chase') {
    const robbed = h && h.mark;
    if (!robbed && !g.travellers.includes(m.coach)) { failMission(g); return true; }
    m.target = robbed ? m.at : { x: m.coach.x, y: m.coach.y };
    if (robbed && atBoard) { takeHorse(g, h); g.taler += m.reward; finishMission(g); }
  } else if (m.type === 'distract') {
    if (g.wanted >= 3) m.held += dt;
    if (m.held >= m.need) { g.taler += m.reward; finishMission(g); }
  } else if (m.type === 'carry') {
    if (!g.horses.includes(m.horse)) { failMission(g); return true; }
    m.target = h === m.horse ? m.drop : { x: m.horse.x, y: m.horse.y };
    if (h === m.horse && dist2(p, m.drop) < 6 * 6) { takeHorse(g, h); g.taler += m.reward; finishMission(g); }
  } else if (m.type === 'boss') {
    if (!g.horses.includes(m.horse)) { failMission(g); return true; }
    m.target = h === m.horse ? m.at : { x: m.horse.x, y: m.horse.y };
    if (h === m.horse && atBoard) {
      takeHorse(g, h);
      g.taler += m.reward; g.bossDone[m.gang] = true;
      // the gang's own horse is yours: faster and with more breath than any other
      const own = addHorse(g, m.at.x + 2, m.at.y + 2, false, GANGS[m.gang].horse);
      own.stolen = true; own.boss = m.gang; g.myHorse = own;
      g.events.push({ type: 'bossHorse', gang: m.gang });
      finishMission(g);
    }
  } else if (m.type === 'turf') turfStep(g, m, dt);
  else if (m.type === 'defend') defendStep(g, m, dt);
  if (g.mission === m && g.t > m.until) failMission(g);
  return true;
}
function takeHorse(g, h) {
  const p = g.player;
  if (p.horse === h) { action(g); }
  if (g.myHorse === h) g.myHorse = null;
  g.horses.splice(g.horses.indexOf(h), 1);
}
function turfStep(g, m, dt) {
  const p = g.player;
  if (dist2(p, m.board) > TURF.radius * TURF.radius) {
    m.away += dt;
    if (m.away > TURF.away) { lostTurf(g, m); return; }
  } else { m.away = 0; m.left -= dt; }
  // the quarter's gang sends its people in waves
  if (m.defender !== WATCH && m.sent < TURF.defenders && (m.waveT -= dt) <= 0) {
    m.waveT = TURF.wave;
    for (let n = 0; n < 2 && m.sent < TURF.defenders; n++) {
      for (let i = 0; i < 30; i++) {
        const a = g.rand() * Math.PI * 2, r = 14 + g.rand() * 6;
        const x = m.board.x + Math.sin(a) * r, y = m.board.y - Math.cos(a) * r;
        if (blocked(g.world, x, y, 0.4)) continue;
        spawnMember(g, m.defender, x, y, { defender: true }); m.sent++; break;
      }
    }
  }
  if (m.left <= 0) {
    g.turf[m.district] = m.gang;
    g.boardDown.delete(m.board);
    endFight(g);
    g.taler += m.reward;
    g.events.push({ type: 'turf', district: m.district, gang: m.gang, from: m.defender });
    finishMission(g);
  }
}
function lostTurf(g, m) {
  g.boardDown.set(m.board, g.t + TURF.rebuild);
  endFight(g);
  failMission(g);
}
function endFight(g) { for (const q of g.members) { q.defender = false; q.helper = false; } }
/** Caught or failed: a running fight ends, the board stands again later. */
export function gangMissionFailed(g, m) {
  if (m.type === 'turf') { g.boardDown.set(m.board, g.t + TURF.rebuild); endFight(g); }
  if (m.type === 'defend') raidLost(g, m);
  if (m.type === 'chase' && m.coach) m.coach.mark = false;
  if (m.type === 'carry' && m.horse) m.horse.hot = undefined;
}

// ---------- people of the gangs ----------
export function spawnMember(g, gi, x, y, extra = {}) {
  const q = { gang: gi, x, y, home: { x, y }, heading: g.rand() * 6.28, phase: 0, tx: x, ty: y, wait: g.rand() * 2, knocked: 0, r: 0.3, hitCool: 0, swing: 0, ...extra };
  g.members.push(q);
  return q;
}
const special = (q) => q.defender || q.helper || q.guardOf;
/** Keeps a handful of the quarter's gang around the player, as the town's people are kept. */
export function membersAmbient(g, fill) {
  const p = g.player;
  const gone = (q) => (g.seats ? g.seats.every((s, i) => !s || dist2(q, i === g.seatNo ? p : s.player) >= MEM.gone * MEM.gone) : dist2(q, p) >= MEM.gone * MEM.gone);
  g.members = g.members.filter((q) => special(q) || !gone(q));
  const d = hereDistrict(g), o = g.turf[d];
  if (o === WATCH) return;
  const have = g.members.filter((q) => q.gang === o && !special(q) && (!g.seats || dist2(q, p) < MEM.far * MEM.far)).length;
  // the own band shows only as many men as it has
  const per = isOwn(o) ? Math.min(MEM.per, g.band?.men || 0) : MEM.per + (g.rules?.memBonus || 0);
  for (let n = 0, made = have; made < per && n < (fill ? 60 : 3); n++) {
    const a = g.rand() * Math.PI * 2, r = (fill ? 4 : MEM.near) + g.rand() * (MEM.far - (fill ? 4 : MEM.near));
    const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r;
    if (x < 3 || y < 3 || x > g.world.W - 3 || y > g.world.H - 3 || blocked(g.world, x, y, 0.45)) continue;
    if (districtAt(g.world, x, y) !== d) continue;
    spawnMember(g, o, x, y); made++;
  }
}
/** Is gang member q out for the thief right now? */
export function hostile(g, q) {
  const p = g.player;
  if (q.helper) return false;
  if (q.defender) return true;
  if (q.guardOf) return dist2(q, q.guardOf) < 10 * 10 && dist2(p, q.guardOf) < 12 * 12 || (p.horse === q.guardOf);
  if (p.horse && p.horse.hot !== undefined && p.horse.hot !== q.gang) return true;
  return g.rep[q.gang] <= REP.hostile && g.turf[hereDistrict(g)] === q.gang;
}
const helps = (g, q) => q.helper || (g.rep[q.gang] >= REP.respected && g.turf[hereDistrict(g, q)] === q.gang);

export function membersStep(g, dt) {
  const sight = MEM.sight * (g.sightMul || 1);
  for (const q of g.members) {
    // with several thieves in town each of the gang's people judges the nearest one
    g.near?.(q);
    const p = g.player;
    q.hitCool = Math.max(0, q.hitCool - dt);
    q.swing = Math.max(0, q.swing - dt);
    if (q.knocked > 0) { q.knocked = Math.max(0, q.knocked - dt); continue; }
    q.chasing = false;
    if (hostile(g, q) && (q.defender || dist2(q, p) < sight * sight)) { q.chasing = true; chasePlayer(g, q, dt); continue; }
    if (helps(g, q)) {
      // knock over the watch (or the other gang's people) on your heels
      let foe = null, fd = 10 * 10;
      for (const o of g.guards) if (o.chasing && !o.knocked && dist2(o, q) < fd) { fd = dist2(o, q); foe = o; }
      for (const o of g.members) if ((o.defender || (o.raider && !o.counted)) && !o.knocked && dist2(o, q) < fd) { fd = dist2(o, q); foe = o; }
      if (foe) { runAt(g, q, foe, MEM.help, dt); if (fd < 0.8 * 0.8 && q.hitCool <= 0) { foe.knocked = 3; q.hitCool = 2; q.swing = 0.4; g.events.push({ type: 'cover', gang: q.gang }); } continue; }
      if (q.helper) { if (dist2(q, p) > 3 * 3) runAt(g, q, p, MEM.help, dt); else idle(q); continue; }
    }
    wander(g, q, dt);
    // feuding gangs scuffle when they meet
    for (const o of g.members) {
      if (o === q || o.gang === q.gang || o.knocked || q.knocked || dist2(o, q) > 1) continue;
      if (special(o) || special(q)) continue;
      o.knocked = q.knocked = 2; g.events.push({ type: 'brawl' });
    }
  }
}
function idle(q) { q.phase = 0; }
function runAt(g, q, t, speed, dt) {
  const dx = t.x - q.x, dy = t.y - q.y, d = Math.hypot(dx, dy) || 1, s = Math.min(d, speed * dt);
  const x0 = q.x, y0 = q.y;
  moveBy(g.world, q, (dx / d) * s, (dy / d) * s);
  q.heading = ang(dx, dy);
  q.phase = walkStride(q.phase, Math.hypot(q.x - x0, q.y - y0), dt, speed);
}
function chasePlayer(g, q, dt) {
  const p = g.player, f = g.field, w = g.world;
  let tx = p.x, ty = p.y;
  const cx = Math.floor(q.x), cy = Math.floor(q.y), here = f ? f[cy * w.W + cx] : 65535;
  if (f && here !== 65535 && here > 1) {
    let best = here;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const k = (cy + oy) * w.W + cx + ox;
      if (f[k] < best && !(ox && oy && (w.solid[cy * w.W + cx + ox] || w.solid[(cy + oy) * w.W + cx]))) { best = f[k]; tx = cx + ox + 0.5; ty = cy + oy + 0.5; }
    }
  }
  runAt(g, q, { x: tx, y: ty }, MEM.speed, dt);
  if (dist2(q, p) < 0.7 * 0.7 && p.level === 0 && p.air <= 0 && q.hitCool <= 0) {
    q.hitCool = MEM.hitCool; q.swing = 0.4;
    if (p.horse && p.speed >= 4) return;
    // a horse whisperer stays in the saddle (craft, fame.js)
    if (p.horse && !(g.craft?.fluester >= 3)) { const h = p.horse; action(g); h.speed = 0; q.knocked = 0.8; g.events.push({ type: 'pulled', gang: q.gang }); } else hurt(g, MEM.hit, 'gang');
  }
}
function wander(g, q, dt) {
  if (q.wait > 0) { q.wait -= dt; q.phase = 0; return; }
  const dx = q.tx - q.x, dy = q.ty - q.y, d = Math.hypot(dx, dy);
  if (d < 0.2 || (q.stuck || 0) > 1) {
    q.stuck = 0;
    const c = q.guardOf || q.home;
    const a = g.rand() * Math.PI * 2, r = g.rand() * (q.guardOf ? 3 : 8);
    const x = c.x + Math.sin(a) * r, y = c.y - Math.cos(a) * r;
    if (!blocked(g.world, x, y, 0.4)) { q.tx = x; q.ty = y; }
    q.wait = 0.5 + g.rand() * 3;
    return;
  }
  const s = Math.min(d, SPEED.peasant * 1.1 * dt), x0 = q.x, y0 = q.y;
  if (moveBy(g.world, q, (dx / d) * s, (dy / d) * s)) q.stuck = (q.stuck || 0) + dt;
  q.heading = ang(dx, dy);
  q.phase = walkStride(q.phase, Math.hypot(q.x - x0, q.y - y0), dt, SPEED.peasant);
}
/** The thief knocked over one of a gang's people: they remember (at most every two seconds). */
export function memberHit(g, q) {
  if (q.helper || isOwn(q.gang)) return;
  if (g.t - g.repT[q.gang] < 2) return;
  g.repT[q.gang] = g.t;
  addRep(g, q.gang, REP_HIT);
}
