// Regression tests for the audit of 11.11.2026 (LOR-xx ids). Each one fails on the code before the fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, COUNTDOWN } from '../shared/game.js';
import { BUILDINGS, UNITS } from '../shared/data.js';
import { Nav } from '../shared/nav.js';
import { mulberry32 } from '../shared/rng.js';

const run = (g, sec) => { for (let i = 0; i < sec * 20; i++) g.step(); };
const own = (g, pid, pred = () => true) => [...g.ents.values()].filter((e) => e.owner === pid && !e.dead && pred(e));
const workers = (g, pid) => own(g, pid, (e) => e.kind === 'u' && e.def.worker);

// Two human players that never act, so nothing but the test moves.
function twoHumans(facA = 'kingdom', facB = 'sultanate', seed = 7) {
  const g = new Game({ seed });
  g.addPlayer('a', 'Ann', { fac: facA });
  g.addPlayer('b', 'Bob', { fac: facB });
  g.start();
  g.players.get('a').gold = g.players.get('a').wood = 9000;
  g.players.get('b').gold = g.players.get('b').wood = 9000;
  return g;
}
// One human against one computer player.
function vsAi(level = 'normal', seed = 7, facAi = 'kingdom') {
  const g = new Game({ seed });
  g.addPlayer('a', 'Ann', { fac: 'kingdom' });
  g.handle('a', { t: 'ai', op: 'add', level, fac: facAi });
  g.start();
  const ai = [...g.players.values()].find((p) => p.ai);
  return { g, a: g.players.get('a'), ai };
}
// First free spot for a building of `type` around (cx, cy) that passes `ok`.
function findSpot(g, p, type, cx, cy, ok = () => true, maxR = 14) {
  for (let r = 1; r < maxR; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = Math.floor(cx) + dx, y = Math.floor(cy) + dy;
    if (g.canPlace(p, type, x, y) && ok(x, y)) return { x, y };
  }
  return null;
}
const errs = (g) => g.drainEvents().filter((e) => e.e === 'err').map((e) => e.k);
// Tiles reachable from the ring around a mine on the live grid (own flood fill, capped).
function openAroundMine(g, m, cap = 600) {
  const S = g.size;
  const seen = new Set();
  const q = [];
  const free = (x, y) => x >= 0 && y >= 0 && x < S && y < S && g.grid[y * S + x] === 0;
  for (let y = m.ty - 1; y <= m.ty + m.size; y++) for (let x = m.tx - 1; x <= m.tx + m.size; x++) if (free(x, y)) { seen.add(y * S + x); q.push([x, y]); }
  for (let h = 0; h < q.length && q.length < cap; h++) {
    const [x, y] = q[h];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!free(nx, ny) || seen.has(ny * S + nx)) continue;
      if (dx && dy && (!free(nx, y) || !free(x, ny))) continue;
      seen.add(ny * S + nx);
      q.push([nx, ny]);
    }
  }
  return q.length;
}

test('LOR-05: sites only go up on explored ground and not under foreign units', () => {
  const g = twoHumans();
  const a = g.players.get('a'), b = g.players.get('b');
  const w = workers(g, 'a')[0];
  // Ground around the enemy base: free, but never seen by a.
  const ex = g.explored.get(a.team);
  let far = null;
  for (let dy = 8; dy < 20 && !far; dy++) for (let dx = -20; dx < 20 && !far; dx++) {
    const x = Math.floor(b.start.x) + dx, y = Math.floor(b.start.y) + dy;
    if (g.rectFree(x, y, 2) && !ex[y * g.size + x] && !ex[(y + 1) * g.size + x + 1]) far = { x, y };
  }
  assert.ok(far, 'found unexplored free ground');
  const before = own(g, 'a', (e) => e.kind === 'b').length;
  g.handle('a', { t: 'place', ids: [w.id], b: 'farm', tx: far.x, ty: far.y });
  assert.equal(own(g, 'a', (e) => e.kind === 'b').length, before, 'no site on unexplored ground');
  assert.ok(errs(g).includes('place'));
  // Explored ground near the own hall works, unless a foreign unit stands on it.
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const spot = findSpot(g, a, 'farm', hall.x, hall.y);
  assert.ok(spot);
  const intruder = g.spawnUnit(b, 'footman', spot.x + 1, spot.y + 1);
  assert.equal(g.canPlace(a, 'farm', spot.x, spot.y), false, 'foreign unit on the footprint');
  intruder.x += 6;
  assert.equal(g.canPlace(a, 'farm', spot.x, spot.y), true);
  // An own unit on the spot does not matter.
  const mine = g.spawnUnit(a, 'footman', spot.x + 1, spot.y + 1);
  assert.equal(g.canPlace(a, 'farm', spot.x, spot.y), true);
  mine.dead = true;
  g.handle('a', { t: 'place', ids: [w.id], b: 'farm', tx: spot.x, ty: spot.y });
  assert.equal(own(g, 'a', (e) => e.kind === 'b').length, before + 1);
});

test('LOR-05: an unstarted site sees nothing, a started one does', () => {
  const g = twoHumans();
  const a = g.players.get('a'), b = g.players.get('b');
  // A site far from everything, placed directly (the rule would refuse it).
  const x = Math.floor(b.start.x) + 14, y = Math.floor(b.start.y) + 14;
  const ex = g.explored.get(a.team);
  const site = g.placeBuilding(a, 'farm', x, y, false);
  g.updateVision();
  assert.equal(ex[(y + 1) * g.size + x + 1], 0, 'unstarted site gives no vision');
  assert.equal(g.visibleTo(a.team, x + 1, y + 1), false);
  site.progress = 0.05;
  g.updateVision();
  assert.equal(ex[(y + 1) * g.size + x + 1], 1, 'a started site sees');
});

test('LOR-05: a mine keeps a free ring and can never be walled in', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const mine = g.findMine(a.start.x, a.start.y, 20);
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  // Directly next to the mine: refused. One free tile between: allowed when the ground is free.
  for (let dy = -2; dy < mine.size; dy++) {
    assert.equal(g.canPlace(a, 'farm', mine.tx - 2, mine.ty + dy), false, 'touching the ring');
  }
  // Fill every spot around the mine with farms, as a griefer would.
  a.gold = a.wood = 99999;
  const open0 = openAroundMine(g, mine);
  for (let r = 0; r < 2; r++) {
    for (let y = mine.ty - 9; y < mine.ty + mine.size + 9; y++) for (let x = mine.tx - 9; x < mine.tx + mine.size + 9; x++) {
      if (g.canPlace(a, 'farm', x, y)) g.placeBuilding(a, 'farm', x, y, true);
    }
  }
  const open1 = openAroundMine(g, mine);
  assert.ok(open0 >= 300);
  assert.ok(open1 >= 300, `ground around the mine stays open (${open1})`);
  // The ring itself is empty.
  for (let y = mine.ty - 1; y <= mine.ty + mine.size; y++) for (let x = mine.tx - 1; x <= mine.tx + mine.size; x++) {
    const e = [...g.ents.values()].find((q) => q.kind === 'b' && x >= q.tx && x < q.tx + q.size && y >= q.ty && y < q.ty + q.size);
    assert.equal(e, undefined);
  }
  void hall;
});

test('LOR-05: the AI tears down enemy buildings next to its mine', () => {
  const { g, a, ai } = vsAi('normal');
  const aiHall = own(g, ai.pid, (e) => e.kind === 'b')[0];
  const mine = g.findMine(aiHall.x, aiHall.y, 20);
  // A legacy site two tiles from the mine, within the AI's sight (its miners stand there).
  let spot = null;
  for (let y = mine.ty - 6; y < mine.ty + 9 && !spot; y++) for (let x = mine.tx - 6; x < mine.tx + 9 && !spot; x++) {
    const gap = Math.max(x - (mine.tx + mine.size), mine.tx - (x + 2), y - (mine.ty + mine.size), mine.ty - (y + 2));
    if (gap >= 2 && gap <= 3 && g.rectFree(x, y, 2)) spot = { x, y };
  }
  assert.ok(spot);
  const site = g.placeBuilding(a, 'farm', spot.x, spot.y, false);
  site.progress = 0.1;
  // Idle soldiers of the AI far away from it.
  const f = [0, 1, 2, 3].map((i) => g.spawnUnit(ai, 'footman', aiHall.x - 8 + i, aiHall.y + 9));
  g.updateVision();
  for (let i = 0; i < 80 && !f.some((u) => u.order?.target === site.id); i++) g.step();
  assert.ok(f.some((u) => u.order?.target === site.id), 'soldiers sent against the site');
});

test('LOR-06: a move onto ground that cannot be entered ends instead of repeating forever', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const u = g.spawnUnit(a, 'footman', hall.x + 5, hall.y + 5);
  // The middle of the own hall: the nearest free tile is more than a step away.
  g.handle('a', { t: 'cmd', c: 'move', ids: [u.id], x: hall.x, y: hall.y });
  assert.equal(u.order.type, 'move');
  run(g, 12);
  assert.equal(u.order, null, 'order ended');
});

test('LOR-07: cancelling a rebuilt site refunds only what was paid', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const spot = findSpot(g, a, 'barracks', hall.x, hall.y);
  const old = g.placeBuilding(a, 'barracks', spot.x, spot.y, true);
  g.destroy(old, false);
  const ruin = g.ruins[0];
  const w = workers(g, 'a')[0];
  a.gold = 1000; a.wood = 1000;
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w.id], target: ruin.id, x: ruin.x, y: ruin.y });
  const site = own(g, 'a', (e) => e.kind === 'b' && !e.done)[0];
  assert.ok(site);
  assert.ok(a.gold < 1000);
  g.handle('a', { t: 'cancel', id: site.id });
  assert.equal(a.gold, 1000, 'untouched rebuild refunds exactly what it cost');
  assert.equal(a.wood, 1000);
  // A started site returns 75 % of the paid price.
  const spot2 = findSpot(g, a, 'barracks', hall.x, hall.y);
  g.handle('a', { t: 'place', ids: [w.id], b: 'barracks', tx: spot2.x, ty: spot2.y });
  const s2 = own(g, 'a', (e) => e.kind === 'b' && !e.done)[0];
  const paid = BUILDINGS.kingdom.barracks.cost;
  assert.equal(1000 - a.gold, paid.gold);
  s2.progress = 0.3;
  g.handle('a', { t: 'cancel', id: s2.id });
  assert.equal(1000 - a.gold, paid.gold - Math.floor(paid.gold * 0.75));
});

test('LOR-09: one worker in front of the AI base does not pull its whole army home', () => {
  const { g, a, ai } = vsAi('normal');
  const aiHall = own(g, ai.pid, (e) => e.kind === 'b')[0];
  const army = [];
  for (let i = 0; i < 10; i++) army.push(g.spawnUnit(ai, 'footman', aiHall.x + (i % 5), aiHall.y + 6 + Math.floor(i / 5)));
  const scout = g.spawnUnit(a, 'worker', aiHall.x, aiHall.y - 9);
  g.updateVision();
  run(g, 1.5);
  const sent = army.filter((u) => u.order && (u.order.type === 'amove' || u.order.type === 'attack'));
  assert.ok(sent.length >= 1, 'someone deals with the scout');
  assert.ok(sent.length <= 3, `only a few defenders (${sent.length})`);
  void scout;
});

test('LOR-10: kills by towers and by shooters that died first are credited', () => {
  const g = twoHumans();
  const a = g.players.get('a'), b = g.players.get('b');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const spot = findSpot(g, a, 'tower', hall.x, hall.y);
  g.placeBuilding(a, 'tower', spot.x, spot.y, true);
  const victim = g.spawnUnit(b, 'worker', spot.x + 3, spot.y + 1);
  victim.hp = 1;
  g.updateVision();
  run(g, 4);
  assert.ok(victim.dead, 'tower killed it');
  assert.equal(a.stats.unitKills, 1);
  // A projectile whose shooter is gone still scores for its owner.
  const v2 = g.spawnUnit(b, 'worker', hall.x - 6, hall.y + 6);
  v2.hp = 1;
  g.projs.push({ k: 'arrow', x0: v2.x, y0: v2.y, tx: v2.x, ty: v2.y, target: v2.id, t: 0, dur: 0.1, dmg: 50, splash: 0, bldMult: 1, owner: 'a', src: 987654 });
  run(g, 1);
  assert.equal(a.stats.unitKills, 2);
});

test('LOR-11: shift-queued sites are only paid while the worker can still take them', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const w = workers(g, 'a')[0];
  g.handle('a', { t: 'cmd', c: 'move', ids: [w.id], x: hall.x + 3, y: hall.y + 3 });
  const gold0 = a.gold;
  let placed = 0;
  for (let n = 0; n < 40; n++) {
    const s = findSpot(g, a, 'farm', hall.x, hall.y, (x, y) => g.rectFree(x - 1, y - 1, 4), 16);
    if (!s) break;
    const before = own(g, 'a', (e) => e.kind === 'b').length;
    g.handle('a', { t: 'place', ids: [w.id], b: 'farm', tx: s.x, ty: s.y, q: true });
    if (own(g, 'a', (e) => e.kind === 'b').length > before) placed++;
  }
  assert.ok(placed >= 10 && placed <= 17, `placed ${placed}`);
  const sites = own(g, 'a', (e) => e.kind === 'b' && !e.done);
  const covered = new Set([w.order, ...w.queue].filter(Boolean).map((o) => o.target));
  assert.equal(sites.length, placed);
  assert.ok(sites.every((s) => covered.has(s.id)), 'every paid site has a builder lined up');
  assert.equal(gold0 - a.gold, placed * BUILDINGS.kingdom.farm.cost.gold);
  assert.ok(g.drainEvents().some((e) => e.e === 'err' && e.k === 'queue'));
});

test('LOR-12: an attack order on a unit sends a ram to that spot', () => {
  const g = twoHumans('sultanate', 'kingdom');
  const a = g.players.get('a'), b = g.players.get('b');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const ram = g.spawnUnit(a, 'siege', hall.x + 6, hall.y + 6);
  const target = g.spawnUnit(b, 'footman', hall.x + 6, hall.y + 14);
  const d0 = Math.hypot(ram.x - target.x, ram.y - target.y);
  g.handle('a', { t: 'cmd', c: 'attack', ids: [ram.id], target: target.id, x: target.x, y: target.y });
  assert.ok(ram.order, 'the ram keeps an order');
  assert.equal(ram.order.type, 'move');
  run(g, 2);
  assert.ok(Math.hypot(ram.x - target.x, ram.y - target.y) < d0 - 1, 'the ram walks towards it');
});

test('LOR-13: a healer on hold follows the idle healing rules', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const h = g.spawnUnit(a, 'healer', hall.x + 6, hall.y + 6);
  h.hp = 100;
  g.handle('a', { t: 'cmd', c: 'hold', ids: [h.id] });
  run(g, 6);
  assert.equal(h.hp, 100, 'does not heal itself');
  const g2 = twoHumans('sultanate', 'kingdom');
  const a2 = g2.players.get('a');
  const hall2 = own(g2, 'a', (e) => e.kind === 'b')[0];
  const h2 = g2.spawnUnit(a2, 'healer', hall2.x + 6, hall2.y + 6);
  const ram = g2.spawnUnit(a2, 'siege', hall2.x + 7, hall2.y + 6);
  ram.hp = 100;
  g2.handle('a', { t: 'cmd', c: 'hold', ids: [h2.id] });
  run(g2, 6);
  assert.equal(ram.hp, 100, 'does not heal rams');
  const f = g2.spawnUnit(a2, 'footman', hall2.x + 7, hall2.y + 7);
  f.hp = 100;
  run(g2, 4);
  assert.ok(f.hp > 100, 'still heals a wounded fighter in reach');
});

test('LOR-15: fogged mines, felled trees and taken chests do not leak into the snapshot', () => {
  const g = twoHumans();
  const a = g.players.get('a'), b = g.players.get('b');
  const far = g.mineList.find((m) => Math.hypot(m.x - a.start.x, m.y - a.start.y) > 30 && !g.rectVisibleTo(a.team, m));
  assert.ok(far);
  far.gold = 1234;
  const seen = () => g.snapshot('a').m.find((r) => r[0] === far.id);
  assert.equal(seen()[3], 9000, 'a mine never seen shows its full amount');
  // Felled tree out of sight.
  const ti = g.map.trees.findIndex(([x, y]) => !g.visibleTo(a.team, x + 0.5, y + 0.5));
  g.treeWood[ti] = 1;
  g.removeTree(ti);
  assert.ok(!(g.snapshot('a').tg || []).includes(ti), 'unseen felled tree is not sent');
  // A chest taken out of sight.
  const ci = g.treasures.findIndex((t) => !g.visibleTo(a.team, t.x, t.y));
  g.treasures[ci].taken = true;
  g.lootLog.push(ci);
  assert.ok(!(g.snapshot('a').tr || []).includes(ci), 'unseen taken chest is not sent');
  // Once a unit looks there, the news arrives.
  const [tx, ty] = g.map.trees[ti];
  const scout = g.spawnUnit(a, 'footman', tx + 0.5, ty + 0.5);
  g.updateVision();
  const snap = g.snapshot('a');
  assert.ok((snap.tg || []).includes(ti), 'sent when it comes into sight');
  const scout2 = g.spawnUnit(a, 'footman', g.treasures[ci].x, g.treasures[ci].y);
  g.updateVision();
  assert.ok((g.snapshot('a').tr || []).includes(ci));
  // A mine in sight reports its real amount.
  const sc3 = g.spawnUnit(a, 'footman', far.x, far.y + 4);
  g.updateVision();
  assert.equal(seen()[3], 1234);
  void b; void scout; void scout2; void sc3;
});

test('LOR-16: the woodcutter retry counter starts over after every successful walk', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const w = workers(g, 'a')[0];
  const ti = g.findTree(a.start.x, a.start.y, 16);
  assert.ok(ti >= 0);
  w.order = { type: 'gather', res: 'wood', tree: ti, phase: 'go', failN: 3 };
  run(g, 20);
  assert.ok(w.order, 'still gathering');
  assert.equal(w.order.failN || 0, 0);
});

test('LOR-20: an endless match without fighting ends as a draw after minute 30', () => {
  const g = twoHumans();
  g.time = 1000;
  run(g, 30);
  assert.equal(g.phase, 'play', 'not before minute 30');
  g.time = 1790;
  g.lastClash = 1790 - 200;
  run(g, 15);
  assert.equal(g.phase, 'play', 'fighting 200 s ago is recent enough');
  g.lastClash = 1700;
  g.time = 2100;
  run(g, 2);
  assert.equal(g.phase, 'over');
  assert.equal(g.result.team, null);
  assert.equal(g.result.draw, true);
  assert.ok(g.result.time >= 2100);
  assert.ok(g.drainEvents().some((e) => e.e === 'over' && e.team === null && e.draw === true));
  assert.equal(g.snapshot('a').result.draw, true);
});

test('LOR-20: damage between teams restarts the stalemate clock, a normal win is unchanged', () => {
  const g = twoHumans();
  const a = g.players.get('a'), b = g.players.get('b');
  g.time = 2000;
  g.lastClash = 0;
  const x = g.spawnUnit(a, 'footman', 40, 40), y = g.spawnUnit(b, 'footman', 40.5, 40);
  g.damage(y, 5, x);
  assert.equal(g.lastClash, g.time);
  run(g, 3);
  assert.equal(g.phase, 'play');
  // Last building of one team falls: ordinary victory without the draw flag.
  for (const e of own(g, 'b', (q) => q.kind === 'b')) g.destroy(e, false);
  run(g, 2);
  assert.equal(g.phase, 'over');
  assert.equal(g.result.team, a.team);
  assert.equal(g.result.draw, undefined);
});

test('LOR-24: the host cannot start while everyone is in one team', () => {
  const g = new Game({ seed: 3 });
  g.addPlayer('a', 'Ann');
  g.addPlayer('b', 'Bob');
  g.handle('b', { t: 'ready', v: true });
  g.handle('b', { t: 'cfg', team: 1 });
  g.handle('a', { t: 'cfg', team: 1 });
  g.handle('b', { t: 'ready', v: true });
  g.handle('a', { t: 'start' });
  assert.equal(g.starting, 0, 'no countdown');
  assert.equal(g.snapshot('a').err, 'err.oneTeam');
  assert.equal(g.snapshot('a').err, undefined, 'the message comes once');
  assert.equal(g.snapshot('b').err, undefined, 'only the starter hears it');
  for (let i = 0; i < COUNTDOWN * 4 + 1; i++) g.advance(0.25);
  assert.equal(g.phase, 'lobby');
  g.handle('b', { t: 'cfg', team: 2 });
  g.handle('b', { t: 'ready', v: true });
  g.handle('a', { t: 'start' });
  assert.ok(g.starting > 0, 'two teams start');
});

test('LOR-37: blocking tiles patches flow fields instead of rebuilding them', () => {
  const g = twoHumans();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const tx = Math.floor(g.size / 2), ty = Math.floor(g.size / 2);
  const goal = g.pointGoal(tx, ty);
  g.nav.beginTick();
  const f1 = g.nav.get('p:test', goal);
  const spot = findSpot(g, a, 'farm', hall.x, hall.y);
  g.placeBuilding(a, 'farm', spot.x, spot.y, true);
  g.nav.beginTick();
  const f2 = g.nav.get('p:test', goal);
  assert.equal(f2, f1, 'the same field object is reused');
  const fresh = g.nav.build(goal);
  for (let i = 0; i < fresh.dist.length; i++) {
    const p = f2.dist[i], q = fresh.dist[i];
    assert.ok(p === q || Math.abs(p - q) < 1e-3, `tile ${i}: ${p} vs ${q}`);
  }
});

test('LOR-37: a patched field equals a rebuilt one over many random blocks', () => {
  const S = 48;
  const rnd = mulberry32(99);
  const grid = new Uint8Array(S * S);
  for (let i = 0; i < grid.length; i++) if (rnd() < 0.12) grid[i] = 2;
  const nav = new Nav(grid, S);
  const goal = [20 * S + 20];
  grid[goal[0]] = 0;
  nav.beginTick();
  const f = nav.get('k', goal);
  for (let n = 0; n < 40; n++) {
    const s = 2 + Math.floor(rnd() * 3);
    const tx = 1 + Math.floor(rnd() * (S - s - 2)), ty = 1 + Math.floor(rnd() * (S - s - 2));
    if (tx <= 20 && 20 < tx + s && ty <= 20 && 20 < ty + s) continue;
    for (let y = ty; y < ty + s; y++) for (let x = tx; x < tx + s; x++) grid[y * S + x] = 3;
    nav.block(tx, ty, s);
    nav.beginTick();
    const g2 = nav.get('k', goal);
    assert.equal(g2, f);
    const fresh = nav.build(goal);
    for (let i = 0; i < grid.length; i++) {
      const p = g2.dist[i], q = fresh.dist[i];
      assert.ok(p === q || Math.abs(p - q) < 1e-3, `block ${n}, tile ${i}: ${p} vs ${q}`);
    }
  }
});

test('same seed, same match', () => {
  const play = () => {
    const { g } = vsAi('normal', 21, 'sultanate');
    run(g, 150);
    return JSON.stringify([g.snapshot('a'), [...g.players.values()].map((p) => [p.gold, p.wood, p.stats])]);
  };
  assert.equal(play(), play());
});

test('unit table sanity: every faction keeps all six roles', () => {
  for (const f of Object.keys(UNITS)) assert.equal(Object.keys(UNITS[f]).length, 6);
});
