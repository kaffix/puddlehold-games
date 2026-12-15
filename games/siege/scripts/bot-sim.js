// Headless balance probe: bots fight near the castle, buy tomes, push barracks late.
import { Game, TICK } from '../shared/game.js';
import { HEROES, ABILITIES } from '../shared/data.js';
import { CASTLE, LANES } from '../shared/map.js';

const players = Number(process.argv[2] || 1);
const minutes = Number(process.argv[3] || 20);
const difficulty = process.argv[4] || 'normal';
const heroes = (process.argv[5] ? process.argv[5].split(',') : Object.keys(HEROES));
const offset = Number(process.argv[6] || 0);
const mutators = process.argv[7] ? process.argv[7].split(',') : [];
const quiet = process.env.QUIET === '1';
const farmCamps = process.env.CAMPS === '1';
const g = new Game({ seed: Number(process.env.SEED || 42), difficulty, mutators });
for (let i = 0; i < players; i++) g.addPlayer(`b${i}`, `Bot${i}`, heroes[(i + offset) % heroes.length]);

let lastLog = 0;
const stats = {};
const t0 = Date.now();
for (let t = 0; t < minutes * 60 && !g.result; t += TICK) {
  g.step(TICK);
  for (const e of g.drainEvents()) if (e.k === 'msg') stats[e.key] = (stats[e.key] || 0) + 1;
  if (Math.round(t * 30) % 15 !== 0) continue;
  for (const [pid] of g.players) {
    const h = g.heroOf(pid);
    if (h.dead) continue;
    const s = g.heroDetail(h);
    if (h.draft) g.handle(pid, { t: 'relic', i: 0 });
    if (s.shop && h.gold > 300) {
      const prim = { str: 'tomeStr', agi: 'tomeAgi', int: 'tomeInt' }[HEROES[h.type].primary] || 'tomeStr';
      if (h.items.indexOf(null) === 0) g.handle(pid, { t: 'buy', item: 'dagger' });
      if (!h.items.includes('potHealth')) g.handle(pid, { t: 'buy', item: 'potHealth', qty: 5 });
      if (g.castle.hp < g.castle.maxHp * 0.5 && h.gold > 250) g.handle(pid, { t: 'buy', item: 'castleRepair' });
      if (g.wave >= 6 && g.castleDmgMult < 1 + g.wave / 10 && h.gold > 600) g.handle(pid, { t: 'buy', item: 'castleArchers' });
      if (h.gold > 3000) g.handle(pid, { t: 'buy', item: 'tomeAll', qty: Math.floor(h.gold / 1000) });
      else g.handle(pid, { t: 'buy', item: prim, qty: 100 });
    }
    const pot = h.items.indexOf('potHealth');
    if (pot >= 0 && h.hp < h.maxHp * 0.4) g.handle(pid, { t: 'use', slot: pot });
    const near = g.nearestEnemy(h, 9, { buildings: false });
    if (near) {
      for (const slot of [3, 2, 1, 0]) if (h.abCd[slot] <= 0 && h.mp >= ABILITIES[HEROES[h.type].abilities[slot]].mana && h.gold >= (ABILITIES[HEROES[h.type].abilities[slot]].gold || 0)) { g.handle(pid, { t: 'cast', slot, x: near.x, y: near.y, id: near.id }); break; }
    }
    if (g.portalOpen) {
      if (h.zone === 'main') g.handle(pid, { t: 'tp', dest: 'portal' });
      continue;
    }
    // Hunt the creep closest to the hero among those threatening the castle; push barracks when strong.
    const strong = h.tStr + h.tAgi + h.tInt > 3000;
    let best = null, bd = Infinity;
    for (const u of g.units.values()) {
      if (u.kind !== 'creep' || u.dead || u.zone !== 'main') continue;
      if (Math.hypot(u.x - CASTLE.x, u.y - CASTLE.y) > (strong ? 70 : 32) && g.finalWave === 'none') continue;
      const d = Math.hypot(u.x - h.x, u.y - h.y) - (u.siege ? 8 : 0);
      if (d < bd) { bd = d; best = u; }
    }
    if (best) {
      if (!h.order || h.order.id !== best.id) g.handle(pid, { t: 'attack', id: best.id });
    } else if (strong && g.finalWave === 'none') {
      const b = g.barracks.find((x) => !x.dead);
      if (b && (!h.order || h.order.id !== b.id)) {
        if (Math.hypot(b.x - h.x, b.y - h.y) < 9) g.handle(pid, { t: 'attack', id: b.id });
        else g.handle(pid, { t: 'move', x: b.x + (b.x === 64 ? 0 : b.x < 64 ? 5 : -5), y: b.y + (b.y === 64 ? 0 : b.y < 64 ? 5 : -5) });
      }
    } else if (farmCamps && (!h.order || !g.units.get(h.order.id)?.camp)) {
      // CAMPS=1: with nothing threatening the castle, clear the closest occupied camp.
      let pick = null, pd = Infinity;
      for (const c of g.camps) {
        for (const id of c.ids) {
          const u = g.units.get(id);
          const d = u && !u.dead ? Math.hypot(u.x - h.x, u.y - h.y) : Infinity;
          if (d < pd) { pd = d; pick = u; }
        }
      }
      if (pick) g.handle(pid, { t: 'attack', id: pick.id });
      else if (!h.order) g.handle(pid, { t: 'move', x: CASTLE.x + 7, y: CASTLE.y });
    } else if (!h.order) {
      g.handle(pid, { t: 'move', x: CASTLE.x + 7, y: CASTLE.y });
    }
  }
  if (!quiet && t - lastLog >= 60) {
    lastLog = t;
    const hs = [...g.players.keys()].map((pid) => { const d = g.heroDetail(g.heroOf(pid)); return `${d.ty}:L${d.lvl} s${d.str}/a${d.agi}/i${d.int} k${d.kills} g${d.gold} dmg${d.dmg}`; });
    const creeps = [...g.units.values()].filter((u) => u.kind === 'creep').length;
    console.log(`t=${Math.round(t)}s wave=${g.wave} castle=${Math.round(g.castle.hp)}/${g.castle.maxHp} creeps=${creeps} bk=${g.barracks.map((b) => Math.round(b.hp)).join(',')} | ${hs.join(' | ')}`);
  }
}
console.log('stage', g.stage, 'bosses', [...g.units.values()].filter(u=>u.boss).map(u=>u.type+':'+Math.round(u.hp)).join(','));
console.log('events', JSON.stringify(stats));
console.log('result', g.result, 'wave', g.wave, 'final', g.finalWave, 'kills', g.totalKills, `sim ${(Date.now() - t0) / 1000}s`);
for (const pid of g.players.keys()) {
  const h = g.heroOf(pid);
  console.log(`hero ${h.type} L${h.level} kills ${h.kills} deaths ${h.deaths} dealt ${Math.round(h.dealt)} relics ${h.relics.join('+') || '-'}`);
}
