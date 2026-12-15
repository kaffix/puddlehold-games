// Boss fights: every boss mixes three patterns.
// 1. heavy: a crushing single-target blow on its current target every few seconds.
// 2. aoe: a telegraphed area attack; the warning zone is sent 1.5 s before the damage lands.
// 3. special: crowd control or a summon, different for every boss.
// Cooldowns shrink with the party (Game.party.bossCd).
import { clampToZone, zoneCenter } from './map.js';
import { CREEPS } from './data.js';
import { relicFlag, mutatorValue } from './relics.js';

export const BOSS_WARN = 1.5;

export const BOSS_PATTERNS = {
  barbarossa: { aoe: 'shockwave', special: 'guards' },
  johann: { aoe: 'mortar', special: 'chains' },
  ablass: { aoe: 'indulgence', special: 'monks' },
  relicGuard: { aoe: 'charge', special: 'relicShock' },
  titheCount: { aoe: 'coinRing', special: 'tithe' },
  blackKnight: { aoe: 'sweep', special: 'limbRage' },
  battleChicken: { aoe: 'stampede', special: 'featherStorm' },
  angryGoose: { aoe: 'honk', special: 'cackle' },
};

const CD = { heavy: 7, aoe: 8, special: 15 };

// Warning time before a telegraphed hit lands. The Büroklammer relic of any hero near the
// boss adds its delay once (it does not stack).
function warn(g, b) {
  let extra = 0;
  for (const p of g.players.values()) {
    const h = g.units.get(p.heroId);
    if (h && !h.dead && h.zone === b.zone && h.relics?.length) extra = Math.max(extra, relicFlag(h.relics, 'teleDelay'));
  }
  return BOSS_WARN + extra;
}

// Size of hostile danger zones; the "Verstimmte Instrumente" mutator makes them bigger.
function big(g, r) {
  return r * (1 + mutatorValue(g.mutators || [], 'teleRadius'));
}
const MAX_SUMMONS = 8;
const r1 = (v) => Math.round(v * 10) / 10;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function bossMechanics(g, b, dt) {
  const pat = BOSS_PATTERNS[b.type];
  // Lane bosses in the main map fight like big creeps: no patterns near towers and castle.
  if (!pat || b.zone === 'main') return;
  if (b.type === 'blackKnight') limbLoss(g, b);
  if (b.heavyT === undefined) { b.heavyT = 3; b.aoeT = 5; b.specialT = 10; }
  const cd = g.party.bossCd;
  // Timers only run while the boss is fighting, so nothing piles up before the first aggro.
  const t = g.validTarget(b, b.target);
  if (!t || b.stun > 0) return;
  b.heavyT -= dt; b.aoeT -= dt; b.specialT -= dt;

  if (b.heavyT <= 0 && dist(b, t) - b.r - t.r <= b.range + 1.5) {
    b.heavyT = CD.heavy * cd;
    b.atkAnim = 0.35;
    g.damage(b, t, b.dmg * 3, 'phys');
    g.emit({ k: 'fx', n: 'smash', x: r1(t.x), y: r1(t.y), src: b.id, ab: 'bossHeavy' });
  }
  if (b.aoeT <= 0) {
    b.aoeT = (b.type === 'blackKnight' ? 6 : CD.aoe) * cd;
    AOE[pat.aoe](g, b, t);
  }
  // Phase 2 below half health: the special comes faster and hits harder (more adds, longer
  // crowd control). The Black Knight has his own limb phases on top.
  if (!b.phase2 && b.hp < b.maxHp * 0.5) {
    b.phase2 = true;
    b.specialT = Math.min(b.specialT, 1);
    g.emit({ k: 'fx', n: 'roar', x: r1(b.x), y: r1(b.y), r: 4, src: b.id, ab: 'bossPhase' });
    g.emit({ k: 'msg', key: 'msg.bossPhase', p: { boss: b.type } });
  }
  if (b.specialT <= 0 && SPECIAL[pat.special]) {
    b.specialT = CD.special * cd * (b.phase2 ? 0.7 : 1);
    SPECIAL[pat.special](g, b, t, b.phase2 ? 1.5 : 1);
  }
}

// Heroes standing in a zone once the warning runs out take the hit.
function heroesIn(g, b, test, r, x = b.x, y = b.y) {
  return g.enemiesAround(b, x, y, r).filter((e) => e.kind === 'hero' && test(e));
}

function warnCircle(g, b, x, y, r, ab, onHit, fxName = 'slam') {
  const w = warn(g, b);
  r = big(g, r);
  g.tele(b, { shape: 'circle', x, y, r, d: w, kind: 'danger', ab });
  g.emit({ k: 'fx', n: 'slamWarn', x: r1(x), y: r1(y), r, d: w });
  g.after(w, () => {
    if (b.dead) return;
    g.emit({ k: 'fx', n: fxName, x: r1(x), y: r1(y), r });
    for (const e of heroesIn(g, b, () => true, r, x, y)) onHit(e);
  });
}

// A dash along a line: the boss runs through and tramples everyone in the lane.
function lineAttack(g, b, t, ab) {
  const a = Math.atan2(t.y - b.y, t.x - b.x);
  const len = Math.min(12, dist(b, t) + 3), w = big(g, 2.2);
  const x0 = b.x, y0 = b.y;
  g.tele(b, { shape: 'line', x: x0, y: y0, r: len, a: Math.round((a * 180) / Math.PI), w, d: warn(g, b), kind: 'danger', ab });
  g.after(warn(g, b), () => {
    if (b.dead) return;
    // A stunned boss cannot charge: the dash fizzles.
    if (b.stun > 0) return;
    const end = clampToZone(b.zone, { x: x0 + Math.cos(a) * len, y: y0 + Math.sin(a) * len });
    for (const e of heroesIn(g, b, (h) => inLine(h, x0, y0, a, len, w / 2 + h.r), len + 2, x0, y0)) {
      g.damage(b, e, b.dmg * 3, 'phys');
      if (!e.dead) g.knockback(e, b.x, b.y, 2);
    }
    b.x = end.x; b.y = end.y;
    g.emit({ k: 'fx', n: 'slam', x: r1(end.x), y: r1(end.y), r: 2.5 });
  });
}

export function inLine(u, x, y, a, len, halfW) {
  const dx = u.x - x, dy = u.y - y;
  const along = dx * Math.cos(a) + dy * Math.sin(a);
  const side = -dx * Math.sin(a) + dy * Math.cos(a);
  return along >= -0.5 && along <= len && Math.abs(side) <= halfW;
}

const AOE = {
  shockwave(g, b) {
    warnCircle(g, b, b.x, b.y, 4.5, 'bossShockwave', (e) => g.damage(b, e, b.dmg * 3, 'magic'));
  },
  mortar(g, b) {
    const targets = heroesIn(g, b, () => true, 12).slice(0, 3);
    for (const h of targets) warnCircle(g, b, h.x, h.y, 2.5, 'bossMortar', (e) => g.damage(b, e, b.dmg * 2.5, 'magic'), 'meteor');
  },
  indulgence(g, b) {
    for (const h of heroesIn(g, b, () => true, 10)) warnCircle(g, b, h.x, h.y, 2.2, 'bossIndulgence', (e) => g.damage(b, e, b.dmg * 2, 'magic'), 'meteor');
  },
  charge(g, b, t) { lineAttack(g, b, t, 'bossCharge'); },
  stampede(g, b, t) { lineAttack(g, b, t, 'bossStampede'); },
  coinRing(g, b) {
    // The coins fly outward: standing right next to the count is the safe spot.
    const x = b.x, y = b.y, r = big(g, 7), r2 = 2.5;
    g.tele(b, { shape: 'ring', x, y, r, r2, d: warn(g, b), kind: 'danger', ab: 'bossCoinRing' });
    g.after(warn(g, b), () => {
      if (b.dead) return;
      g.emit({ k: 'fx', n: 'slam', x: r1(x), y: r1(y), r });
      for (const e of heroesIn(g, b, (h) => Math.hypot(h.x - x, h.y - y) >= r2, r, x, y)) g.damage(b, e, b.dmg * 2.5, 'magic');
    });
  },
  sweep(g, b, t) {
    // The Black Knight alternates a wide sword sweep with his ground slam.
    b.sweepFlip = !b.sweepFlip;
    if (!b.sweepFlip) { warnCircle(g, b, b.x, b.y, 4.5, 'bossShockwave', (e) => g.damage(b, e, b.dmg * 3, 'magic')); return; }
    const a = Math.atan2(t.y - b.y, t.x - b.x), half = (50 * Math.PI) / 180, r = big(g, 5);
    const x = b.x, y = b.y;
    g.tele(b, { shape: 'cone', x, y, r, a: Math.round((a * 180) / Math.PI), w: 100, d: warn(g, b), kind: 'danger', ab: 'bossSweep' });
    g.after(warn(g, b), () => {
      if (b.dead) return;
      g.emit({ k: 'fx', n: 'slam', x: r1(x + Math.cos(a) * 2.5), y: r1(y + Math.sin(a) * 2.5), r: 2.5 });
      for (const e of heroesIn(g, b, (h) => coneHit(h, x, y, a, half), r, x, y)) g.damage(b, e, b.dmg * 3, 'phys');
    });
  },
  honk(g, b, t) {
    warnCircle(g, b, t.x, t.y, 3.5, 'bossHonk', (e) => {
      g.damage(b, e, b.dmg * 2.5, 'magic');
      if (!e.dead) e.stun = Math.max(e.stun, 0.5);
    });
  },
};

function coneHit(u, x, y, a, half) {
  const d = Math.atan2(u.y - y, u.x - x) - a;
  return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= half || Math.hypot(u.x - x, u.y - y) < 1.2;
}

function summon(g, b, type, n) {
  b.summons = (b.summons || []).filter((id) => { const u = g.units.get(id); return u && !u.dead; });
  const room = Math.min(n, MAX_SUMMONS - b.summons.length);
  const scale = g.creepScale(Math.max(g.wave, 8) + 4);
  for (let i = 0; i < room; i++) {
    const a = (i / room) * Math.PI * 2;
    const p = clampToZone(b.zone, { x: b.x + Math.cos(a) * 2.5, y: b.y + Math.sin(a) * 2.5 });
    const u = g.spawnCreep(type, p.x, p.y, b.zone, scale);
    u.target = b.target;
    b.summons.push(u.id);
  }
  if (room > 0) g.emit({ k: 'fx', n: 'roar', x: r1(b.x), y: r1(b.y), r: 3, src: b.id, ab: `bossSummon` });
}

const SPECIAL = {
  guards(g, b, t, p) { summon(g, b, 'landsknecht', p > 1 ? 6 : 4); },
  monks(g, b, t, p) { summon(g, b, 'monk', p > 1 ? 6 : 4); },
  chains(g, b, t, p) {
    for (const e of heroesIn(g, b, () => true, 8)) {
      g.slow(e, 0.4, 2 * p);
      g.damage(b, e, b.dmg, 'magic');
    }
    g.emit({ k: 'fx', n: 'roar', x: r1(b.x), y: r1(b.y), r: 8, src: b.id, ab: 'bossChains' });
  },
  relicShock(g, b, t, p) {
    for (const e of heroesIn(g, b, () => true, 5)) {
      g.knockback(e, b.x, b.y, 4);
      e.stun = Math.max(e.stun, 1.2 * p);
    }
    g.emit({ k: 'fx', n: 'slam', x: r1(b.x), y: r1(b.y), r: 5, src: b.id, ab: 'bossRelicShock' });
  },
  tithe(g, b, t, p) {
    // The count collects his tenth from every hero nearby and feels much better for it;
    // whoever he collects from is held in place by the bailiff for a moment.
    for (const e of heroesIn(g, b, () => true, 8)) {
      e.rootT = Math.max(e.rootT || 0, 1.5 * p);
      const take = Math.floor(e.gold * 0.1);
      if (take <= 0) continue;
      e.gold -= take;
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.02);
      g.emit({ k: 'gold', pid: e.pid, x: r1(e.x), y: r1(e.y), v: -take });
    }
    g.emit({ k: 'fx', n: 'chain', x: r1(b.x), y: r1(b.y), src: b.id, ab: 'bossTithe' });
  },
  featherStorm(g, b, t, p) {
    const r = big(g, 6);
    for (const e of heroesIn(g, b, () => true, r)) {
      e.missT = 3 * p; e.missP = 0.5;
      g.slow(e, 0.7, 3 * p);
      g.damage(b, e, b.dmg * 0.5, 'magic');
    }
    g.tele(b, { shape: 'circle', x: b.x, y: b.y, r, d: 3, kind: 'danger', ab: 'bossFeathers', follow: b.id });
    g.emit({ k: 'fx', n: 'vision', x: r1(b.x), y: r1(b.y), r, src: b.id, ab: 'bossFeathers' });
  },
  cackle(g, b, t, p) {
    for (const e of heroesIn(g, b, () => true, 5)) { e.fearT = 1.5 * p; e.fearX = b.x; e.fearY = b.y; }
    g.emit({ k: 'fx', n: 'roar', x: r1(b.x), y: r1(b.y), r: 5, src: b.id, ab: 'bossCackle' });
  },
};

// The Black Knight loses limbs as he takes damage, and every loss sends him into a rage.
function limbLoss(g, b) {
  const f = b.hp / b.maxHp;
  let changed = false;
  if (b.phase === 0 && f < 0.66) {
    b.phase = 1;
    b.range = 1.4; b.atkCd = 1.1;
    g.emit({ k: 'bark', id: b.id, key: 'bark.blackKnight.arms' });
    changed = true;
  } else if (b.phase === 1 && f < 0.33) {
    b.phase = 2;
    b.speed = 1.5; b.dmg *= 1.3;
    g.emit({ k: 'bark', id: b.id, key: 'bark.blackKnight.legs' });
    changed = true;
  }
  if (!changed) return;
  b.bossRageT = 6;
  for (const e of heroesIn(g, b, () => true, 5)) g.knockback(e, b.x, b.y, 3);
  g.emit({ k: 'fx', n: 'roar', x: r1(b.x), y: r1(b.y), r: 5, src: b.id, ab: 'bossRage' });
}

// Farm arena: a giant battle chicken or an angry goose turns up while heroes farm there.
export const FARM_BOSS_DELAY = 45;
export const FARM_BOSS_EVERY = 90;

export function updateFarmBoss(g, dt) {
  const alive = g.farmBossId && g.units.get(g.farmBossId);
  if (alive && !alive.dead) return;
  g.farmBossId = 0;
  g.farmBossT -= dt;
  if (g.farmBossT > 0) return;
  g.farmBossT = FARM_BOSS_EVERY;
  const type = g.farmBossNext === 'angryGoose' ? 'angryGoose' : 'battleChicken';
  g.farmBossNext = type === 'battleChicken' ? 'angryGoose' : 'battleChicken';
  const c = zoneCenter('farm');
  const w = Math.max(1, g.wave);
  const b = g.spawnCreep(type, c.x, c.y, 'farm', { hpMult: (1 + 0.12 * w) * g.diff.hp, dmgMult: (1 + 0.06 * w) * g.diff.dmg, goldMult: 1 + 0.05 * w, xpMult: 1 + 0.08 * w });
  g.farmBossId = b.id;
  g.emit({ k: 'msg', key: 'msg.farmBoss', p: { boss: type } });
  return b;
}


// ---------- guild arena boss chain ----------
// Bosses come one after another: the next one appears GUILD_NEXT_DELAY seconds after the
// previous one falls, up to GUILD_CHAIN.length. Each round is stronger than the last; the
// artifact bosses (relicGuard, titheCount) still drop artifacts. After the last round the
// chain rests for GUILD_RESTART seconds and starts over at round 1.
export const GUILD_CHAIN = [
  'relicGuard', 'battleChicken', 'barbarossa', 'angryGoose', 'titheCount',
  'johann', 'ablass', 'relicGuard', 'angryGoose', 'titheCount',
];
export const GUILD_FIRST_DELAY = 3;
export const GUILD_NEXT_DELAY = 4;
export const GUILD_RESTART = 180;
export const GUILD_REPEAT_GOLD = 0.5;
const GUILD_BASE = { hp: 120000, dmg: 900, gold: 9000, xp: 8000 };

// Target stats for round n (1-based) before difficulty and party scaling.
export function guildRoundStats(n) {
  const k = n - 1;
  return {
    hp: GUILD_BASE.hp * (1 + 0.3 * k),
    dmg: GUILD_BASE.dmg * (1 + 0.12 * k),
    gold: GUILD_BASE.gold * (1 + 0.2 * k),
    xp: GUILD_BASE.xp * (1 + 0.2 * k),
  };
}

export function updateGuildChain(g, dt) {
  if (g.guildBossId) {
    const b = g.units.get(g.guildBossId);
    if (b && !b.dead) return null;
    g.guildBossId = 0;
  }
  g.guildT -= dt;
  if (g.guildT > 0) return null;
  if (g.guildRound >= GUILD_CHAIN.length) g.guildRound = 0; // rest is over: start again
  const n = g.guildRound + 1;
  const type = GUILD_CHAIN[g.guildRound];
  const d = CREEPS[type];
  const s = guildRoundStats(n);
  // From the second full chain on the bounty halves: one chain already pays about 171,000 gold.
  const repeat = g.guildDone > 0 ? GUILD_REPEAT_GOLD : 1;
  const c = zoneCenter('duel');
  const b = g.spawnCreep(type, c.x, c.y, 'duel', {
    hpMult: (s.hp / d.hp) * g.diff.hp,
    dmgMult: (s.dmg / d.dmg) * g.diff.dmg,
    goldMult: d.gold ? (s.gold / d.gold) * repeat : 1,
    xpMult: d.xp ? s.xp / d.xp : 1,
  });
  b.guildRound = n;
  g.guildBossId = b.id;
  g.emit({ k: 'tele', side: 'enemy', src: b.id, shape: 'circle', x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10, r: 3, d: 1, kind: 'danger', ab: 'guildBoss' });
  g.emit({ k: 'msg', key: 'msg.guildBoss', p: { boss: type, n, of: GUILD_CHAIN.length } });
  return b;
}

// Called from Game.onBossKilled for the current chain boss.
export function onGuildBossKilled(g) {
  g.guildBossId = 0;
  g.guildRound++;
  if (g.guildRound >= GUILD_CHAIN.length) {
    g.guildT = GUILD_RESTART;
    g.guildDone++;
    g.emit({ k: 'msg', key: 'msg.guildDone', p: { of: GUILD_CHAIN.length, min: Math.round(GUILD_RESTART / 60) } });
  } else {
    g.guildT = GUILD_NEXT_DELAY;
  }
}
