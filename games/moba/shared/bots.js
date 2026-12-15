// Computer players. A bot holds a seat until a person takes it: it walks its lane behind the
// creep wave, last-hits, uses its abilities on enemy heroes, retreats and heals when hurt,
// shops at the fountain and pushes towers when its creeps do. It only knows what its team sees.
import { HEROES, ABILITIES, ITEMS, CREEPS } from './data.js';
import { BASES, FOUNTAIN_RADIUS, lanePath, MARKETS } from './map.js';

const THINK = { easy: 0.7, normal: 0.4, hard: 0.22 };
// Bots used to fight to the last sliver and fed kills; they now turn back a little earlier.
const RETREAT_HP = { easy: 0.26, normal: 0.36, hard: 0.4 };
// Chance per decision that a bot uses an ability it could use.
const CAST_CHANCE = { easy: 0.35, normal: 0.7, hard: 0.95 };

// Skill order for the basic abilities (index into Q W E); the ultimate is taken whenever possible.
const BUILDS = {
  karl: [0, 2, 1], hildegard: [0, 2, 1], robin: [0, 2, 1], jeanne: [0, 1, 2], nostradamus: [0, 1, 2],
  lancelot: [0, 1, 2], glyphosat: [0, 1, 2], papst: [0, 1, 2], barde: [1, 0, 2], kuschelbaer: [0, 1, 2],
  // Damage and stuns first; wards, hops and self buffs last.
  rostam: [0, 1, 2], kaveh: [0, 2, 1], sindbad: [0, 2, 1], alibaba: [0, 2, 1], antara: [0, 2, 1],
  ibnsina: [1, 0, 2], dschinn: [0, 1, 2], dschasari: [0, 2, 1], harun: [0, 2, 1], scheherazade: [2, 0, 1],
};
export function botBuild(type) {
  return BUILDS[type] || [0, 1, 2];
}

const ITEM_BUILDS = {
  str: ['boots', 'gauntlets', 'mail', 'amulet', 'guardShield', 'chainSword', 'tyrantCrown', 'greatsword'],
  agi: ['boots', 'slippers', 'dagger', 'chainSword', 'spyglass', 'greatsword', 'tyrantCrown', 'guardShield'],
  int: ['boots', 'cowl', 'amulet', 'pilgrimStaff', 'guardShield', 'tyrantCrown', 'chainSword', 'greatsword'],
};
// Gold left once the list is through goes into a second copy of the core item.
const ITEM_EXTRA = { str: 'guardShield', agi: 'chainSword', int: 'pilgrimStaff' };

// What kind of spell an ability is, for the bot's decisions.
const KIND = {
  herbHeal: 'heal', chamomileAura: 'healPoint', revelation: 'globalHeal',
  astroShield: 'teamShield', indulgenceShield: 'teamShield',
  divineShield: 'defend', fluffyArmor: 'defend', rustGrease: 'escape', escapeBallad: 'escape', bushCamo: 'escape',
  lastShirt: 'selfAoe', loadingStop: 'selfAoe', blazingFaith: 'selfAoe', concert: 'selfAoe', greatAbsolution: 'selfAoe',
  baldGleam: 'selfAoe', roar: 'selfAoe', creakClatter: 'selfAoe', greedAura: 'fightBuff',
  rakhshKick: 'selfAoe', tooHardStomp: 'selfAoe', threeWishes: 'selfAoe', thrillingTale: 'selfAoe', thousandNights: 'selfAoe',
  leopardHide: 'defend', seaLegs: 'defend', oilJar: 'escape', backToLamp: 'fightBuff', disguise: 'escape',
  apronBanner: 'fightBuff', uprising: 'fightBuff', fortyThieves: 'fightBuff', selfPraise: 'fightBuff', caliphGrace: 'fightBuff', treasury: 'fightBuff',
  honeyDraught: 'heal', grandRounds: 'teamShield', flyingCarpet: 'mobility',
  // A clockwork ward: no use in a fight, cast at an enemy it only wasted mana.
  automaton: 'ward',
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// The chosen bot level is a challenge for the players: bots fighting beside players who face
// only bots play at normal strength, else "hard" would make one's own team stronger too.
export function botLevel(g, team) {
  const humans = [0, 0];
  for (const q of g.players.values()) if (!q.bot && (q.team === 0 || q.team === 1)) humans[q.team]++;
  return humans[team] && !humans[1 - team] ? 'normal' : g.botDiff;
}

export function updateBot(g, p, h, dt) {
  const ai = p.ai;
  ai.t -= dt;
  if (ai.t > 0) return;
  const diff = botLevel(g, h.team);
  ai.t = THINK[diff] * (0.8 + g.rng() * 0.4);
  // Lanes as each side sees them (the map is point-mirrored): both put their pair on their
  // own bottom lane, so Mumpitz' pair meets Morast's single bot and the other way round.
  if (ai.lane < 0) { const l = [0, 1, 2, 2][h.slot % 4]; ai.lane = h.team === 1 ? 2 - l : l; }

  if (h.skillPts > 0) g.autoLearn(h);
  // Standing in for a player who just left: their gold waits for them.
  const calm = g.time < (ai.calm || 0);
  if (h.dead) { if (!calm) shop(g, h); return; }
  if (h.stun > 0 || h.tpT > 0) return;

  const base = BASES[h.team];
  const atFountain = Math.hypot(h.x - base.x, h.y - base.y) < FOUNTAIN_RADIUS - 1;
  const hpF = h.hp / h.maxHp;
  const vis = g.visibleSet(h.team);
  const enemies = [];
  const allies = [];
  const enemyCreeps = [];
  const allyCreeps = [];
  g.query(h.x, h.y, 14, (u) => {
    if (u.dead) return;
    if (u.kind === 'hero') {
      if (u === h) return;
      if (u.team === h.team) allies.push(u);
      else if (vis.has(u.id) && g.revealed(u, h.team)) enemies.push(u);
    } else if (u.kind === 'creep' && u.team !== 2) {
      if (u.team === h.team) allyCreeps.push(u); else enemyCreeps.push(u);
    }
  });

  // Hurt: heal up at the fountain before going back out.
  if (ai.mode === 'retreat') {
    if (atFountain) {
      if (!calm) shop(g, h);
      if (hpF > 0.92 && h.mp > h.maxMp * 0.6) ai.mode = 'lane';
      else { g.command(h, { t: 'stop' }); return; }
    } else {
      if (enemies.length) castDefensive(g, h, enemies, diff);
      usePotion(g, h, hpF);
      const tp = h.items.indexOf('tpScroll');
      if (tp >= 0 && !enemies.some((e) => dist(e, h) < 9) && Math.hypot(h.x - base.x, h.y - base.y) > 40) { g.command(h, { t: 'use', slot: tp }); return; }
      g.command(h, { t: 'move', x: base.x + (h.team === 0 ? 4 : -4), y: base.y + (h.team === 0 ? -4 : 4) });
      return;
    }
  }
  if (atFountain && !calm) shop(g, h);
  // Rich enough for black market gear: walk over and buy it.
  if (ai.mode === 'market') {
    const m = MARKETS[h.team];
    const next = nextItem(h);
    if (!next || !ITEMS[next].market || h.gold < ITEMS[next].cost || enemies.some((e) => dist(e, h) < 9)) { ai.mode = 'lane'; }
    else if (Math.hypot(h.x - m.x, h.y - m.y) < 3) {
      if (!h.items.includes(null)) sellCheapest(g, h, ITEMS[next].cost);
      g.command(h, { t: 'buy', item: next });
      ai.mode = 'lane';
      return;
    } else { g.command(h, { t: 'move', x: m.x, y: m.y }); return; }
  } else if (hpF > 0.6 && !enemies.some((e) => dist(e, h) < 9) && !calm) {
    const next = nextItem(h);
    if (next && ITEMS[next].market && h.gold >= ITEMS[next].cost) { ai.mode = 'market'; return; }
  }
  if (hpF < RETREAT_HP[diff] || (h.mp < h.maxMp * 0.1 && hpF < 0.5)) { ai.mode = 'retreat'; return; }
  usePotion(g, h, hpF);

  // Danger from enemy towers: never tank one without creeps in front.
  const tower = enemyTowerNear(g, h);
  if (tower) {
    const shield = allyCreeps.filter((c) => dist(c, tower) < tower.range + tower.r).length;
    if (tower.target === h.id || shield < 2) {
      const lowEnemy = enemies.find((e) => e.hp / e.maxHp < 0.15 && dist(e, h) < h.range + 2);
      if (!lowEnemy || diff === 'easy') {
        const back = stepBack(h, tower, 3);
        g.command(h, { t: 'move', x: back.x, y: back.y });
        return;
      }
    }
  }

  // Fight enemy heroes when it looks good.
  if (supportHeal(g, h, allies, diff)) return;
  const target = pickHeroTarget(g, h, enemies, allies, hpF, diff);
  if (target) {
    if (castOffensive(g, h, target, enemies, allies, diff)) return;
    g.command(h, { t: 'attack', id: target.id });
    return;
  }
  if (enemies.length && g.rng() < CAST_CHANCE[diff] * 0.5) castDefensive(g, h, enemies, diff);

  // Last hits and denies.
  const lh = lastHit(g, h, enemyCreeps, diff);
  if (lh) { g.command(h, { t: 'attack', id: lh.id }); return; }
  if (diff !== 'easy') {
    const deny = allyCreeps.find((c) => c.hp < c.maxHp * 0.5 && c.hp < hitDamage(h, c) && dist(c, h) < h.range + 3);
    if (deny) { g.command(h, { t: 'attack', id: deny.id }); return; }
  }
  // Farm a creep pack with a spell when there is mana to spare.
  // Casters live off their mana: they spend it from half full, others keep more for fights.
  const caster = HEROES[h.type].primary === 'int';
  if (enemyCreeps.length >= 3 && h.mp > h.maxMp * (caster ? 0.5 : 0.75) && g.rng() < CAST_CHANCE[diff] * (caster ? 0.5 : 0.3)) {
    const c = enemyCreeps[0];
    if (castAt(g, h, c, enemyCreeps, true)) return;
  }

  // Push with the wave: stand behind the front creep, hit what comes into reach.
  const front = laneFront(g, h, ai.lane);
  if (front) {
    const nearFoe = enemyCreeps.filter((c) => dist(c, h) < 7);
    const building = buildingInReach(g, h, allyCreeps);
    if (building) { g.command(h, { t: 'attack', id: building.id }); return; }
    if (nearFoe.length && (diff === 'easy' || allyCreeps.length === 0 || h.level >= 8)) {
      const weakest = nearFoe.sort((a, b) => a.hp - b.hp)[0];
      g.command(h, { t: 'attack', id: weakest.id });
      return;
    }
    if (placeWard(g, h, front)) return;
    const spot = stepBack(front, BASES[1 - h.team], -1.8);
    if (dist(h, spot) > 1.5) g.command(h, { t: 'move', x: spot.x, y: spot.y });
    else if (h.order) g.command(h, { t: 'stop' });
    return;
  }
  // No wave: wait behind the outermost own tower of the lane.
  const hold = holdPoint(g, h, ai.lane);
  if (dist(h, hold) > 2) g.command(h, { t: 'move', x: hold.x, y: hold.y });
}

// Damage one auto attack does to u, after armour.
function hitDamage(h, u) {
  const a = u.armor + (u.armorBuff || 0) - (u.armorDebuff || 0);
  const m = a >= 0 ? 1 / (1 + 0.06 * a) : 2 - Math.pow(0.94, -a);
  return h.dmg * m * (u.kind === 'building' ? 0.5 : 1);
}

function lastHit(g, h, creeps, diff) {
  const reach = h.range + (diff === 'hard' ? 4 : 2.5);
  let best = null;
  for (const c of creeps) {
    if (dist(c, h) - c.r > reach) continue;
    const lead = diff === 'hard' ? 1.15 : diff === 'normal' ? 1.0 : 0.8;
    if (c.hp <= hitDamage(h, c) * lead && (!best || c.gold > best.gold)) best = c;
  }
  return best;
}

function enemyTowerNear(g, h) {
  let found = null;
  for (const t of g.towers[1 - h.team]) {
    if (t.dead) continue;
    if (dist(t, h) < t.range + t.r + 1.5) { found = t; break; }
  }
  const burg = g.burgs[1 - h.team];
  if (!found && !burg.dead && dist(burg, h) < burg.range + burg.r + 1.5) found = burg;
  return found;
}

function buildingInReach(g, h, allyCreeps) {
  for (const list of [g.towers[1 - h.team], g.barracks[1 - h.team], [g.burgs[1 - h.team]]]) {
    for (const b of list) {
      if (b.dead || g.invulnerable(b) || dist(b, h) > h.range + b.r + 6) continue;
      // Only with own creeps tanking at the building.
      if (allyCreeps.filter((c) => dist(c, b) < b.r + 9).length >= 2 || (b.type !== 'tower' && b.type !== 'burg')) return b;
    }
  }
  return null;
}

// Point d tiles from a towards b (negative: away from b).
function stepBack(a, b, d) {
  const dx = a.x - b.x, dy = a.y - b.y, len = Math.hypot(dx, dy) || 1;
  return { x: a.x + (dx / len) * d, y: a.y + (dy / len) * d };
}

// The own creep of this lane closest to the enemy Burg.
function laneFront(g, h, lane) {
  const enemyBase = BASES[1 - h.team];
  let best = null, bd = Infinity;
  for (const u of g.units.values()) {
    if (u.kind !== 'creep' || u.team !== h.team || u.dead || u.lane !== lane) continue;
    const d = Math.hypot(u.x - enemyBase.x, u.y - enemyBase.y);
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}

function holdPoint(g, h, lane) {
  const towers = g.towers[h.team].filter((t) => t.lane === lane && !t.dead).sort((a, b) => a.tier - b.tier);
  const t = towers[0] || g.burgs[h.team];
  return stepBack(t, BASES[1 - h.team], -3);
}

function pickHeroTarget(g, h, enemies, allies, hpF, diff) {
  if (!enemies.length) return null;
  let best = null, score = -Infinity;
  for (const e of enemies) {
    const eF = e.hp / e.maxHp;
    // Never chase under a tower that still stands, unless the kill is certain.
    const underTower = g.towers[e.team].some((t) => !t.dead && dist(t, e) < t.range + 1) || (!g.burgs[e.team].dead && dist(g.burgs[e.team], e) < 14);
    if (underTower && eF > 0.12) continue;
    const near = allies.filter((a) => !a.dead && dist(a, e) < 10).length + 1;
    const foes = enemies.filter((o) => dist(o, e) < 10).length;
    const s = (hpF - eF) * 2 + (near - foes) * 0.5 + (h.level - e.level) * 0.15 - dist(h, e) * 0.05;
    const bold = diff === 'hard' ? 0 : diff === 'normal' ? 0.15 : 0.35;
    if ((s > bold || eF < 0.3) && s > score) { score = s; best = e; }
  }
  return best;
}

function learned(h, slot) {
  return h.ranks[slot] > 0 && h.abCd[slot] <= 0 && h.mp >= ABILITIES[HEROES[h.type].abilities[slot]].mana;
}

// Uses an offensive ability on the target hero; true when one was ordered.
function castOffensive(g, h, target, enemies, allies, diff) {
  if (g.rng() > CAST_CHANCE[diff]) return false;
  const abs = HEROES[h.type].abilities;
  // Buffs go first: otherwise a damage spell that is always ready keeps them from ever firing.
  const buff = (s) => KIND[abs[s]] === 'fightBuff' || KIND[abs[s]] === 'teamShield';
  const order = [3, 0, 1, 2].sort((a, b) => buff(b) - buff(a));
  for (const slot of order) {
    if (!learned(h, slot)) continue;
    const key = abs[slot];
    const ab = ABILITIES[key];
    const kind = KIND[key];
    const d = dist(h, target);
    if (kind === 'selfAoe') {
      if (d < (ab.radius || 5) * 0.75) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; }
      continue;
    }
    if (kind === 'fightBuff') { if (d < 8) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; } continue; }
    // Indulgences cost gold: only a bot with gold to spare buys them, or it never affords items.
    if (key === 'indulgenceShield' && h.gold < 200) continue;
    if (kind === 'teamShield') { if (d < 8) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; } continue; }
    // A hop closes in on a hurt target that is just out of reach.
    if (kind === 'mobility') {
      if (target.hp / target.maxHp < 0.5 && d > h.range + 1 && d < (ab.range || 6) + h.range) { g.command(h, { t: 'cast', slot, x: target.x, y: target.y }); return true; }
      continue;
    }
    if (kind) continue;
    if (slot === 3 && target.hp / target.maxHp > 0.7 && enemies.length < 2) continue;
    const range = (ab.range || 6) + 1.5;
    if (d > range) continue;
    if (ab.target === 'unit') g.command(h, { t: 'cast', slot, x: target.x, y: target.y, id: target.id });
    else g.command(h, { t: 'cast', slot, x: target.x, y: target.y });
    return true;
  }
  return false;
}

function castDefensive(g, h, enemies) {
  const abs = HEROES[h.type].abilities;
  const hpF = h.hp / h.maxHp;
  for (let slot = 0; slot < 4; slot++) {
    if (!learned(h, slot)) continue;
    const kind = KIND[abs[slot]];
    if ((kind === 'defend' || kind === 'escape' || kind === 'heal' || kind === 'teamShield') && hpF < 0.5) {
      g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true;
    }
    if (kind === 'mobility' && hpF < 0.35 && enemies.length) {
      // Hop toward the own Burg.
      const home = g.burgs[h.team];
      const d = dist(h, home) || 1, r = ABILITIES[abs[slot]].range || 6;
      g.command(h, { t: 'cast', slot, x: h.x + ((home.x - h.x) / d) * r, y: h.y + ((home.y - h.y) / d) * r });
      return true;
    }
    if (kind === 'healPoint' && hpF < 0.5) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; }
    if (kind === 'globalHeal' && g.heroes(h.team).some((a) => !a.dead && a.hp / a.maxHp < 0.3)) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; }
  }
  return false;
}

// Healers heal hurt friends nearby, not only themselves when low (they used to sit on it).
function supportHeal(g, h, allies, diff) {
  if (g.rng() > CAST_CHANCE[diff]) return false;
  const abs = HEROES[h.type].abilities;
  // The map-wide heal saves a friend in trouble anywhere, not only when the caster is in danger.
  if (learned(h, 3) && KIND[abs[3]] === 'globalHeal' && g.heroes(h.team).some((a) => !a.dead && a.hp / a.maxHp < 0.35)) {
    g.command(h, { t: 'cast', slot: 3, x: h.x, y: h.y });
    return true;
  }
  for (let slot = 0; slot < 3; slot++) {
    if (!learned(h, slot) || KIND[abs[slot]] !== 'heal') continue;
    const r = ABILITIES[abs[slot]].radius || 8;
    const hurt = [h, ...allies].some((a) => !a.dead && a.hp / a.maxHp < 0.6 && dist(a, h) < r);
    if (!hurt) continue;
    g.command(h, { t: 'cast', slot, x: h.x, y: h.y });
    return true;
  }
  return false;
}

// A damaging point or self spell on a creep pack.
function castAt(g, h, c, pack) {
  const abs = HEROES[h.type].abilities;
  for (const slot of [0, 1, 2]) {
    if (!learned(h, slot)) continue;
    const key = abs[slot];
    const ab = ABILITIES[key];
    const kind = KIND[key];
    if (kind && kind !== 'selfAoe') continue;
    if (kind === 'selfAoe') {
      if (pack.filter((u) => dist(u, h) < (ab.radius || 5)).length >= 3) { g.command(h, { t: 'cast', slot, x: h.x, y: h.y }); return true; }
      continue;
    }
    if (ab.target !== 'point' || dist(h, c) > (ab.range || 6)) continue;
    g.command(h, { t: 'cast', slot, x: c.x, y: c.y });
    return true;
  }
  return false;
}

function usePotion(g, h, hpF) {
  if (h.potCd > 0) return;
  const base = BASES[h.team];
  if (Math.hypot(h.x - base.x, h.y - base.y) < FOUNTAIN_RADIUS) return;
  if (hpF < 0.5) {
    const s = h.items.indexOf('potHealth');
    if (s >= 0) g.command(h, { t: 'use', slot: s });
  } else if (h.mp < h.maxMp * 0.25) {
    const s = h.items.indexOf('potMana');
    if (s >= 0) g.command(h, { t: 'use', slot: s });
  }
}

// A clockwork ward goes down at the wave front when none of the team watches there yet.
function placeWard(g, h, front) {
  const slot = HEROES[h.type].abilities.findIndex((k) => KIND[k] === 'ward');
  if (slot < 0 || !learned(h, slot)) return false;
  for (const u of g.units.values()) if (u.kind === 'ward' && u.team === h.team && !u.dead && dist(u, front) < 12) return false;
  const p = stepBack(front, BASES[h.team], 1);
  if (dist(h, p) > (ABILITIES[HEROES[h.type].abilities[slot]].range || 6)) return false;
  g.command(h, { t: 'cast', slot, x: p.x, y: p.y });
  return true;
}

// Build entries still worth buying. With a full bag only what beats the cheapest thing in it:
// a bot that sold its boots for a crown used to try to buy them back forever and sat on its gold.
function wanted(h) {
  const prim = HEROES[h.type].primary;
  let list = ITEM_BUILDS[prim].filter((k) => !h.items.includes(k));
  const floor = h.items.includes(null) ? 0 : Math.min(...h.items.map((k) => {
    const it = k && ITEMS[k];
    return !it || it.drop ? Infinity : it.kind === 'item' ? it.cost : 10;
  }));
  list = list.filter((k) => ITEMS[k].cost > floor);
  const extra = ITEM_EXTRA[prim];
  if (!list.length && h.items.filter((k) => k === extra).length < 2 && ITEMS[extra].cost > floor) list.push(extra);
  return list;
}

function nextItem(h) {
  return wanted(h)[0] || null;
}

function shop(g, h) {
  // Keep two healing potions and a teleport scroll while there is room.
  const potions = h.items.reduce((n, k, i) => n + (k === 'potHealth' ? h.charges[i] : 0), 0);
  for (const key of wanted(h)) {
    const it = ITEMS[key];
    if (it.market && !MARKETS.some((m) => Math.hypot(h.x - m.x, h.y - m.y) < 5)) {
      // Market items are bought on the way when rich; skip to the next one meanwhile.
      continue;
    }
    if (h.gold >= it.cost) {
      if (!h.items.includes(null)) sellCheapest(g, h, it.cost);
      g.command(h, { t: 'buy', item: key });
    }
    break;
  }
  if (potions < 2 && h.gold > 300 && h.items.includes(null)) g.command(h, { t: 'buy', item: 'potHealth', qty: 2 - potions });
  if (!h.items.includes('tpScroll') && h.gold > 400 && h.items.includes(null)) g.command(h, { t: 'buy', item: 'tpScroll' });
}

function sellCheapest(g, h, budget) {
  let worst = -1, wc = Infinity;
  h.items.forEach((k, i) => {
    const it = k && ITEMS[k];
    if (!it || it.drop) return;
    const c = it.kind === 'item' ? it.cost : 10;
    if (c < wc && c < budget) { wc = c; worst = i; }
  });
  if (worst >= 0) g.command(h, { t: 'sell', slot: worst });
}

export { CREEPS, lanePath };
