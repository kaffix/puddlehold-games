import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { Game, COUNTDOWN } from '../shared/game.js';
import { STAT_KEYS, BUILDINGS, REBUILD_COST } from '../shared/data.js';
import { generateMap, T, MINE_SIZE } from '../shared/map.js';
import { findPath } from '../shared/path.js';
import { createServer } from '../server/index.js';

function newGame(n = 2, seed = 7) {
  const g = new Game({ seed });
  g.addPlayer('a', 'Ann', { fac: 'kingdom' });
  for (let i = 1; i < n; i++) g.handle('a', { t: 'ai', op: 'add', level: 'normal', fac: 'sultanate' });
  return g;
}

// Lets the lobby start countdown run out.
const countdown = (g) => { for (let i = 0; i < COUNTDOWN * 4 + 1; i++) g.advance(0.25); };
const run = (g, sec) => { for (let i = 0; i < sec * 20; i++) g.step(); };
const own = (g, pid, pred = () => true) => [...g.ents.values()].filter((e) => e.owner === pid && !e.dead && pred(e));

test('maps are deterministic and every base can reach every other', () => {
  for (const n of [2, 3, 4, 6, 8]) {
    const a = generateMap(1234 + n, n), b = generateMap(1234 + n, n);
    assert.deepEqual(a.trees, b.trees);
    assert.deepEqual(a.starts, b.starts);
    const grid = new Uint8Array(a.size * a.size);
    for (let i = 0; i < grid.length; i++) if (a.terrain[i] === T.WATER) grid[i] = 1;
    for (const [x, y] of a.trees) grid[y * a.size + x] = 1;
    for (const m of a.mines) for (let y = m.y; y < m.y + MINE_SIZE; y++) for (let x = m.x; x < m.x + MINE_SIZE; x++) grid[y * a.size + x] = 1;
    for (let i = 1; i < n; i++) {
      const s0 = a.starts[0], s1 = a.starts[i];
      const p = findPath(grid, a.size, s0.x + 0.5, s0.y + 0.5, s1.x + 0.5, s1.y + 0.5, 100000);
      const last = p.at(-1);
      assert.ok(Math.hypot(last.x - s1.x - 0.5, last.y - s1.y - 0.5) < 1.5, `start ${i} reachable on ${n}-player map`);
    }
  }
});

test('lobby: only the host adds computer players and starts', () => {
  const g = newGame(1);
  g.addPlayer('b', 'Bob');
  g.handle('b', { t: 'ai', op: 'add' });
  g.handle('b', { t: 'start' });
  assert.equal(g.players.size, 2);
  assert.equal(g.phase, 'lobby');
  g.handle('a', { t: 'start' });
  assert.equal(g.phase, 'lobby', 'Bob is not ready');
  g.handle('b', { t: 'ready', v: true });
  g.handle('a', { t: 'start' });
  countdown(g);
  assert.equal(g.phase, 'play');
  assert.equal(g.addPlayer('c', 'Late'), null, 'no joining a running battle');
});

test('lobby: the seats chosen in the menu cap humans and computer players', () => {
  const g = new Game({ seed: 1, maxPlayers: 3 });
  g.addPlayer('a', 'Ann');
  g.addPlayer('b', 'Bob');
  g.handle('a', { t: 'ai', op: 'add' });
  g.handle('a', { t: 'ai', op: 'add' });
  assert.equal(g.players.size, 3);
  assert.equal(g.addPlayer('c', 'Cid'), null);
  assert.equal(g.lobbyState().max, 3);
  assert.equal(new Game({ maxPlayers: 99 }).maxPlayers, 8);
  assert.equal(new Game({ maxPlayers: 1 }).maxPlayers, 8);
});

test('workers gather gold and wood into the hall', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  const workers = own(g, 'a', (e) => e.kind === 'u');
  assert.equal(workers.length, 5);
  const mine = g.findMine(a.start.x, a.start.y, 20);
  const tree = g.findTree(a.start.x, a.start.y, 16);
  g.handle('a', { t: 'cmd', c: 'smart', ids: workers.slice(0, 3).map((u) => u.id), target: mine.id, x: mine.x, y: mine.y });
  g.handle('a', { t: 'cmd', c: 'smart', ids: workers.slice(3).map((u) => u.id), tree, x: 0, y: 0 });
  const g0 = a.gold, w0 = a.wood;
  run(g, 60);
  assert.ok(a.gold > g0 + 60, `gold rose (${a.gold})`);
  assert.ok(a.wood > w0 + 20, `wood rose (${a.wood})`);
});

test('gold miners disappear inside the mine and come back out', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  const [w] = own(g, 'a', (e) => e.kind === 'u');
  const mine = g.findMine(a.start.x, a.start.y, 20);
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w.id], target: mine.id, x: mine.x, y: mine.y });
  let n = 0;
  while (!w.inside && n++ < 20 * 30) g.step();
  assert.ok(w.inside, 'worker went into the mine');
  const row = g.snapshot('a').u.find((r) => r[0] === w.id);
  assert.equal(row[6], 4, 'own client still gets the worker, flagged as inside');
  // An enemy right next to it neither sees nor picks it.
  const enemy = [...g.players.values()].find((p) => p.pid !== 'a');
  const [foe] = own(g, enemy.pid, (e) => e.kind === 'u' && e.def.dmg > 0).concat(own(g, enemy.pid, (e) => e.kind === 'u'));
  foe.x = w.x + 0.5; foe.y = w.y;
  g.rebuildHash();
  assert.equal(g.entVisibleTo(enemy.team, w), false);
  assert.notEqual(g.findEnemy(foe, 3), w);
  n = 0;
  while (w.inside && n++ < 20 * 5) g.step();
  assert.ok(!w.inside, 'worker came back out');
  assert.equal(w.carry.type, 'gold');
});

test('construction, supply cap and training', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  a.gold = 5000;
  a.wood = 5000;
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  for (let i = 0; i < 5; i++) g.handle('a', { t: 'train', id: hall.id, u: 'worker' });
  assert.equal(hall.queue.length, 5, 'queued up to supply 10');
  g.handle('a', { t: 'train', id: hall.id, u: 'worker' });
  assert.equal(hall.queue.length, 5, 'queue and supply limits hold');
  const w = own(g, 'a', (e) => e.kind === 'u')[0];
  // Find a free spot for a barracks next to the hall.
  let spot = null;
  for (let r = 4; r < 12 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
    if (g.canPlace(a, 'barracks', hall.tx + dx, hall.ty + dy) && g.rectFree(hall.tx + dx - 1, hall.ty + dy - 1, 5)) spot = { x: hall.tx + dx, y: hall.ty + dy };
  }
  assert.ok(spot);
  g.handle('a', { t: 'place', ids: [w.id], b: 'workshop', tx: spot.x, ty: spot.y });
  run(g, 1);
  assert.equal(own(g, 'a', (e) => e.kind === 'b' && e.type === 'workshop').length, 0, 'workshop needs barracks');
  g.handle('a', { t: 'place', ids: [w.id], b: 'barracks', tx: spot.x, ty: spot.y });
  run(g, 60);
  const bar = own(g, 'a', (e) => e.kind === 'b' && e.type === 'barracks')[0];
  assert.ok(bar && bar.done, 'barracks finished');
  g.handle('a', { t: 'train', id: bar.id, u: 'archer' });
  assert.equal(bar.queue.length, 0, 'supply is full (10/10)');
  assert.ok(g.drainEvents().some((e) => e.e === 'err' && e.k === 'supply'));
  g.killUnit(own(g, 'a', (e) => e.kind === 'u' && e.id !== w.id)[0]);
  run(g, 0.1);
  g.handle('a', { t: 'train', id: bar.id, u: 'archer' });
  run(g, 18);
  assert.equal(own(g, 'a', (e) => e.kind === 'u' && e.role === 'archer').length, 1);
});

test('placing a building creates the site at once and more workers can join', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  a.gold = 5000;
  a.wood = 5000;
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const [w1, w2] = own(g, 'a', (e) => e.kind === 'u');
  let spot = null;
  for (let r = 4; r < 12 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
    if (g.canPlace(a, 'farm', hall.tx + dx, hall.ty + dy) && g.rectFree(hall.tx + dx - 1, hall.ty + dy - 1, 4)) spot = { x: hall.tx + dx, y: hall.ty + dy };
  }
  assert.ok(spot);
  const g0 = a.gold, wd0 = a.wood;
  g.handle('a', { t: 'place', ids: [w1.id], b: 'farm', tx: spot.x, ty: spot.y });
  const site = own(g, 'a', (e) => e.kind === 'b' && e.type === 'farm')[0];
  assert.ok(site && !site.done && site.progress === 0, 'site exists before any worker arrives');
  assert.ok(a.gold < g0 || a.wood < wd0, 'cost paid on placement');
  assert.equal(w1.order.type, 'construct');
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w2.id], target: site.id, x: site.x, y: site.y });
  assert.equal(w2.order.type, 'construct', 'a second worker can be sent to the site');
  // An untouched site refunds fully.
  g.handle('a', { t: 'place', ids: [w2.id], b: 'farm', tx: spot.x, ty: spot.y, q: true });
  const g1 = a.gold, wd1 = a.wood;
  const s2 = [...g.ents.values()].find((e) => e.kind === 'b' && e.type === 'farm' && e.id !== site.id);
  assert.equal(s2, undefined, 'occupied footprint is rejected');
  run(g, 40);
  assert.ok(site.done, 'site finished by its builders');
  const spot2 = (() => {
    for (let r = 4; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (g.canPlace(a, 'farm', hall.tx + dx, hall.ty + dy)) return { x: hall.tx + dx, y: hall.ty + dy };
    }
    return null;
  })();
  g.handle('a', { t: 'place', ids: [w1.id], b: 'farm', tx: spot2.x, ty: spot2.y });
  const s3 = own(g, 'a', (e) => e.kind === 'b' && e.type === 'farm' && !e.done)[0];
  g.handle('a', { t: 'cancel', id: s3.id });
  assert.equal(a.gold, g1);
  assert.equal(a.wood, wd1);
});

test('shift-queued sites take a gathering worker from site to site, then back to work', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  a.gold = 5000;
  a.wood = 5000;
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  const w = own(g, 'a', (e) => e.kind === 'u')[0];
  const mine = g.findMine(a.start.x, a.start.y, 20);
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w.id], target: mine.id, x: mine.x, y: mine.y });
  run(g, 15);
  const spots = [];
  for (let r = 4; r < 14 && spots.length < 2; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = hall.tx + dx, y = hall.ty + dy;
    if (spots.length < 2 && g.canPlace(a, 'farm', x, y) && g.rectFree(x - 1, y - 1, 4) && spots.every((s) => Math.abs(s.x - x) > 3 || Math.abs(s.y - y) > 3)) spots.push({ x, y });
  }
  assert.equal(spots.length, 2);
  for (const s of spots) g.handle('a', { t: 'place', ids: [w.id], b: 'farm', tx: s.x, ty: s.y, q: true });
  run(g, 70);
  const farms = own(g, 'a', (e) => e.kind === 'b' && e.type === 'farm');
  assert.equal(farms.length, 2);
  assert.ok(farms.every((f) => f.done), 'both sites finished by the one worker');
  assert.equal(w.order?.type, 'gather', 'worker returns to the mine');
});

test('fog of war hides distant enemies and foreign commands are ignored', () => {
  const g = newGame();
  g.start();
  const snap = g.snapshot('a');
  assert.ok(snap.init && snap.init.seed === g.seed);
  const slots = new Set(snap.u.map((r) => r[1]));
  assert.deepEqual([...slots], [g.players.get('a').slot], 'only own units visible at start');
  const enemy = [...g.players.values()].find((p) => p.pid !== 'a');
  const theirs = own(g, enemy.pid, (e) => e.kind === 'u');
  const before = theirs.map((u) => [u.x, u.y]);
  g.handle('a', { t: 'cmd', c: 'move', ids: theirs.map((u) => u.id), x: 1, y: 1 });
  assert.equal(theirs[0].order, null);
  assert.deepEqual(theirs.map((u) => [u.x, u.y]), before);
});

test('two computer players fight a battle to the end', () => {
  const g = new Game({ seed: 99 });
  g.addPlayer('h', 'Host');
  g.handle('h', { t: 'ai', op: 'add', level: 'hard' });
  g.handle('h', { t: 'ai', op: 'add', level: 'easy' });
  g.players.delete('h');
  g.hostPid = null;
  g.start();
  for (let i = 0; i < 30 * 60 * 20 && g.phase === 'play'; i++) g.step();
  assert.equal(g.phase, 'over');
  assert.ok(g.result.team);
  // The final snapshot carries everyone's tally in STAT_KEYS order.
  const st = g.snapshot([...g.players.keys()][0]).st;
  assert.equal(st.length, 2);
  const rows = st.map(([, ...v]) => Object.fromEntries(STAT_KEYS.map((k, i) => [k, v[i]])));
  for (const r of rows) assert.ok(r.trained > 0 && r.built > 0 && r.gold > 0 && r.wood > 0, JSON.stringify(r));
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  assert.ok(sum('bKills') > 0);
  assert.equal(sum('bKills'), sum('bLost'), 'every razed building was lost by someone');
});

test('server: two players meet in an RTS lobby and start a battle', async () => {
  const srv = await createServer({ port: 0, log: () => {} });
  const client = () => new Promise((r) => {
    const ws = new WebSocket(`ws://localhost:${srv.port}/rts-ws`);
    const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    ws.on('open', () => r({ ws, msgs }));
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const socks = [];
  try {
    const a = await client();
    const b = await client();
    socks.push(a.ws, b.ws);
    a.ws.send(JSON.stringify({ t: 'join', room: 'test', name: 'Ann', fac: 'kingdom' }));
    await wait(100);
    b.ws.send(JSON.stringify({ t: 'join', room: 'test', name: 'Bob', fac: 'sultanate' }));
    await wait(800);
    const lobby = b.msgs.filter((m) => m.t === 'L').at(-1);
    assert.equal(lobby.pl.length, 2);
    b.ws.send(JSON.stringify({ t: 'start' }));
    await wait(300);
    assert.ok(!b.msgs.some((m) => m.t === 's'), 'guest cannot start');
    a.ws.send(JSON.stringify({ t: 'start' }));
    await wait(300);
    assert.ok(!a.msgs.some((m) => m.t === 's'), 'host waits until every guest is ready');
    b.ws.send(JSON.stringify({ t: 'ready', v: true }));
    await wait(700);
    a.ws.send(JSON.stringify({ t: 'start' }));
    await wait(COUNTDOWN * 1000 + 600);
    const sa = a.msgs.find((m) => m.t === 's'), sb = b.msgs.find((m) => m.t === 's');
    assert.ok(sa.init && sb.init);
    assert.equal(sa.init.seed, sb.init.seed);
    assert.notEqual(sa.init.slot, sb.init.slot);
  } finally {
    for (const ws of socks) ws.terminate();
    await srv.close();
  }
});

test('lobby: ready check, options, chat with team filter', () => {
  const g = new Game({ seed: 5 });
  g.addPlayer('a', 'Ann');
  g.addPlayer('b', 'Bob');
  g.addPlayer('c', 'Cid');
  g.handle('b', { t: 'opt', map: 'huge' });
  assert.equal(g.opts.map, 'normal', 'only the host sets options');
  g.handle('a', { t: 'opt', map: 'large', res: 'high' });
  g.handle('a', { t: 'opt', map: 'toString', res: 'constructor' });
  assert.deepEqual(g.opts, { map: 'large', res: 'high' });
  g.handle('a', { t: 'start' });
  assert.equal(g.phase, 'lobby', 'guests are not ready yet');
  g.handle('b', { t: 'ready', v: true });
  g.handle('c', { t: 'ready', v: true });
  g.handle('c', { t: 'cfg', fac: 'shogunate' });
  assert.equal(g.lobbyState().ready, false, 'changing faction withdraws ready');
  g.handle('c', { t: 'ready', v: true });
  g.handle('b', { t: 'chat', text: '  hallo\u0007 ' });
  assert.deepEqual(g.lobbyState().chat.map((c) => c.text), ['hallo']);
  g.handle('a', { t: 'cfg', team: 2 });
  g.handle('b', { t: 'cfg', team: 2 });
  g.handle('b', { t: 'ready', v: true });
  g.handle('a', { t: 'start' });
  countdown(g);
  assert.equal(g.phase, 'play');
  assert.equal(g.size, 96 + 32, 'large map for 3 players');
  assert.equal(g.players.get('c').gold, 1000, 'plenty of starting gold');
  assert.equal(g.players.get('c').fac, 'shogunate');
  g.drainEvents();
  g.handle('a', { t: 'chat', text: 'flank left', to: 'team' });
  const ev = g.drainEvents();
  assert.equal(g.eventsFor('b', ev).filter((e) => e.e === 'chat').length, 1, 'ally gets team chat');
  assert.equal(g.eventsFor('c', ev).filter((e) => e.e === 'chat').length, 0, 'enemy does not');
});

test('map: start mine keeps its distance, camps and chests are symmetric and reachable', () => {
  for (const n of [2, 3, 4, 8]) {
    const m = generateMap(4242 + n, n);
    for (let i = 0; i < n; i++) {
      const s = m.starts[i], mi = m.mines[i];
      const d = Math.hypot(mi.x + MINE_SIZE / 2 - s.x, mi.y + MINE_SIZE / 2 - s.y);
      assert.ok(d >= 8.5 && d <= 12, `mine ${i} at ${d.toFixed(1)} tiles on ${n}-player map`);
    }
    assert.equal(m.camps.length, n);
    assert.equal(m.treasures.length, n * 2);
    const c = m.size / 2;
    const r = m.camps.map((cp) => Math.hypot(cp.x + 1 - c, cp.y + 1 - c));
    assert.ok(Math.max(...r) - Math.min(...r) < 2, 'camps equally far from the centre');
    const grid = new Uint8Array(m.size * m.size);
    for (let i = 0; i < grid.length; i++) if (m.terrain[i] === T.WATER) grid[i] = 1;
    for (const [x, y] of m.trees) grid[y * m.size + x] = 1;
    for (const mi of m.mines) for (let y = mi.y; y < mi.y + MINE_SIZE; y++) for (let x = mi.x; x < mi.x + MINE_SIZE; x++) grid[y * m.size + x] = 1;
    for (const cp of m.camps) for (let y = cp.y; y < cp.y + 2; y++) for (let x = cp.x; x < cp.x + 2; x++) grid[y * m.size + x] = 1;
    const s0 = m.starts[0];
    for (const t of [...m.treasures, ...m.camps.map((cp) => ({ x: cp.x + 1.5, y: cp.y + 2.5 }))]) {
      const p = findPath(grid, m.size, s0.x + 0.5, s0.y + 0.5, t.x, t.y, 100000);
      const last = p.at(-1);
      assert.ok(Math.hypot(last.x - t.x, last.y - t.y) < 1.6, `point ${t.x},${t.y} reachable on ${n}-player map`);
    }
  }
});

test('treasure chest gives its resources once', () => {
  const g = newGame(2);
  g.start();
  const p = g.players.get('a');
  const t = g.treasures[0];
  const w = own(g, 'a', (e) => e.role === 'worker')[0];
  const gold = p.gold, wood = p.wood;
  w.x = t.x; w.y = t.y; w.order = null;
  run(g, 0.5);
  assert.ok(t.taken);
  assert.equal(p[t.k] - (t.k === 'gold' ? gold : wood), t.amt);
  const ev = g.eventsFor('a', g.drainEvents());
  assert.ok(ev.some((e) => e.e === 'found' && e.amt === t.amt));
  const before = p[t.k];
  run(g, 0.5);
  assert.equal(p[t.k], before, 'no second pickup');
  assert.deepEqual(g.snapshot('a').tr, [t.id]);
});

test('camps: guards defend, capture after the guards fall, bonus applies and can be lost', () => {
  const g = newGame(2);
  g.start();
  const a = g.players.get('a');
  const camp = g.camps[0];
  const guards = camp.guards.map((id) => g.ents.get(id));
  assert.equal(guards.length, 3);
  assert.ok(g.enemies('a', guards[0].owner) && !g.enemies(guards[0].owner, guards[1].owner));
  // A footman walks in: the whole camp attacks it.
  const fm = g.spawnUnit(a, 'footman', camp.x + 2.5, camp.y);
  run(g, 1.5);
  assert.ok(guards.every((u) => u.order?.type === 'attack' && u.order.target === fm.id), 'camp aggro');
  // Guards beaten (removed) -> standing in the circle captures the camp.
  fm.hp = fm.maxHp;
  for (const u of guards) g.killUnit(u);
  run(g, 4);
  assert.equal(camp.owner, null, 'not yet');
  run(g, 5);
  assert.equal(camp.owner, 'a');
  const bonus = a.bonus[camp.bonus];
  assert.ok(bonus > 0, `bonus ${camp.bonus}`);
  const snap = g.snapshot('a');
  assert.equal(snap.me.b[camp.bonus], bonus);
  assert.ok(snap.c.some((c) => c[0] === camp.id && c[1] === a.slot));
  // Bonus reaches combat: +damage or +armor or +speed visible in the helpers.
  assert.deepEqual(g.bonusOf(fm), a.bonus);
  assert.equal(g.bonusOf(own(g, 'a', (e) => e.role === 'worker')[0]).dmg, 0, 'workers get no bonus');
  // An enemy alone in the circle takes it over.
  fm.dead = true;
  const ai = [...g.players.values()].find((p) => p.ai);
  const k = g.spawnUnit(ai, 'knight', camp.x + 2, camp.y + 0.5);
  k.order = { type: 'hold' };
  run(g, 9);
  assert.equal(camp.owner, ai.pid);
  assert.equal(a.bonus[camp.bonus], 0);
});

test('guards return home after a long chase', () => {
  const g = newGame(2);
  g.start();
  const camp = g.camps[0];
  const gu = g.ents.get(camp.guards[0]);
  const a = g.players.get('a');
  const bait = g.spawnUnit(a, 'knight', gu.x + 2, gu.y);
  run(g, 0.5);
  bait.order = { type: 'move', x: g.map.starts[0].x, y: g.map.starts[0].y };
  run(g, 25);
  assert.ok(Math.hypot(gu.x - gu.home.x, gu.y - gu.home.y) < 2.5, 'guard back at the camp');
});

test('woodcutters move on to the next tree, the stump is walkable, a gather click near trees works', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  const [w1, w2] = own(g, 'a', (e) => e.kind === 'u');
  const tree = g.findTree(a.start.x, a.start.y, 16);
  g.treeWood[tree] = 3;
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w1.id], tree, x: 0, y: 0 });
  run(g, 30);
  const [tx, ty] = g.map.trees[tree];
  assert.equal(g.treeWood[tree], 0, 'first tree felled');
  assert.equal(g.grid[ty * g.size + tx], 0, 'stump tile is free to walk');
  assert.equal(w1.order?.type, 'gather', 'still gathering');
  assert.notEqual(w1.order.tree, tree, 'picked another tree');
  const [nx, ny] = g.map.trees[w1.order.tree];
  assert.ok(Math.hypot(nx - tx, ny - ty) <= 10, 'next tree is close by');
  // Gather mode click on the ground beside a tree.
  const t2 = g.findTree(a.start.x, a.start.y, 16);
  const [x2, y2] = g.map.trees[t2];
  g.handle('a', { t: 'cmd', c: 'gather', ids: [w2.id], x: x2 + 0.5, y: y2 + 1.6 });
  assert.equal(w2.order?.res, 'wood');
});

test('AI levels: easy banks no early army, harder levels attack sooner', () => {
  const probe = (level) => {
    const g = new Game({ seed: 11 });
    g.addPlayer('a', 'Ann', { fac: 'kingdom' });
    g.handle('a', { t: 'ai', op: 'add', level, fac: 'kingdom' });
    g.start();
    const ai = [...g.players.values()].find((p) => p.ai);
    const a = g.players.get('a');
    let arrive = null, army5 = null;
    for (let t = 0; t < 600 && arrive === null; t += 5) {
      run(g, 5);
      if (army5 === null && g.time >= 300) army5 = own(g, ai.pid, (e) => e.kind === 'u' && !e.def.worker).length;
      if (own(g, ai.pid, (e) => e.kind === 'u' && !e.def.worker).some((u) => Math.hypot(u.x - a.start.x, u.y - a.start.y) < 14)) arrive = g.time;
    }
    return { arrive: arrive ?? Infinity, army: army5 };
  };
  const easy = probe('easy'), normal = probe('normal'), hard = probe('hard');
  assert.ok(easy.arrive > 390, `easy first attack after minute 6.5 (${easy.arrive})`);
  assert.ok(normal.arrive < easy.arrive && hard.arrive < normal.arrive, 'attacks come sooner per level');
  assert.ok(easy.army <= 14 && easy.army <= normal.army + 3, `easy keeps no bigger army than normal before its first attack (${easy.army} vs ${normal.army})`);
});

test('hall, barracks and workshop queue 12 units for every faction', () => {
  for (const fac of ['kingdom', 'sultanate', 'shogunate']) {
    const g = new Game({ seed: 7 });
    g.addPlayer('a', 'Ann', { fac });
    g.handle('a', { t: 'ai', op: 'add', level: 'normal', fac: 'kingdom' });
    g.start();
    const a = g.players.get('a');
    a.gold = 50000;
    a.wood = 50000;
    a.supplyMax = 200;
    const hall = own(g, 'a', (e) => e.kind === 'b')[0];
    let spot = null;
    for (let r = 4; r < 12 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
      if (g.canPlace(a, 'barracks', hall.tx + dx, hall.ty + dy)) spot = { x: hall.tx + dx, y: hall.ty + dy };
    }
    const bar = g.placeBuilding(a, 'barracks', spot.x, spot.y, true) || own(g, 'a', (e) => e.type === 'barracks')[0];
    for (let i = 0; i < 13; i++) g.handle('a', { t: 'train', id: bar.id, u: 'footman' });
    assert.equal(bar.queue.length, 12, `${fac}: barracks queue holds 12`);
    for (let i = 0; i < 13; i++) g.handle('a', { t: 'train', id: hall.id, u: 'worker' });
    assert.equal(hall.queue.length, 12, `${fac}: hall queue holds 12`);
    let ws = null;
    for (let r = 4; r < 16 && !ws; r++) for (let dy = -r; dy <= r && !ws; dy++) for (let dx = -r; dx <= r && !ws; dx++) {
      if (g.canPlace(a, 'workshop', hall.tx + dx, hall.ty + dy)) ws = g.placeBuilding(a, 'workshop', hall.tx + dx, hall.ty + dy, true);
    }
    for (let i = 0; i < 13; i++) g.handle('a', { t: 'train', id: ws.id, u: 'knight' });
    assert.equal(ws.queue.length, 12, `${fac}: workshop queue holds 12`);
  }
});

test('workers repair damaged own buildings for part of the price', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  a.gold = 1000;
  a.wood = 1000;
  const hall = own(g, 'a', (e) => e.kind === 'b' && e.type === 'hall')[0];
  const [w1, w2] = own(g, 'a', (e) => e.kind === 'u');
  w1.carry = { type: null, amt: 0 };
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w1.id], target: hall.id, x: hall.x, y: hall.y });
  assert.notEqual(w1.order?.type, 'repair', 'an undamaged building is no repair target');
  hall.hp = hall.maxHp - 600;
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w1.id], target: hall.id, x: hall.x, y: hall.y });
  assert.equal(w1.order.type, 'repair');
  g.handle('a', { t: 'cmd', c: 'repair', ids: [w2.id], target: hall.id });
  assert.equal(w2.order.type, 'repair', 'the repair command works too');
  run(g, 60);
  assert.equal(hall.hp, hall.maxHp, 'fully repaired');
  assert.notEqual(w1.order?.type, 'repair', 'repairers stop when done');
  const paidG = 1000 - a.gold, paidW = 1000 - a.wood;
  assert.ok(Math.abs(paidG - 400 * 0.5 * 600 / 2400) < 1, `gold paid ${paidG}`);
  assert.ok(Math.abs(paidW - 200 * 0.5 * 600 / 2400) < 1, `wood paid ${paidW}`);
  assert.ok(g.drainEvents().some((e) => e.e === 'repaired'));
  // Out of gold: the repair stops with an error instead of going into debt.
  hall.hp = hall.maxHp - 600;
  a.gold = 0;
  g.handle('a', { t: 'cmd', c: 'repair', ids: [w1.id], target: hall.id });
  run(g, 20);
  assert.equal(a.gold >= 0, true);
  assert.notEqual(w1.order?.type, 'repair');
  assert.ok(hall.hp < hall.maxHp);
  assert.ok(g.drainEvents().some((e) => e.e === 'err' && e.k === 'gold'));
});

test('the AI repairs its damaged buildings', () => {
  const g = newGame();
  g.start();
  const ai = [...g.players.values()].find((p) => p.ai);
  ai.gold = 2000;
  ai.wood = 2000;
  run(g, 5);
  const hall = own(g, ai.pid, (e) => e.kind === 'b' && e.type === 'hall')[0];
  hall.hp = Math.round(hall.maxHp * 0.4);
  run(g, 4);
  assert.ok(own(g, ai.pid, (e) => e.kind === 'u' && e.order?.type === 'repair' && e.order.target === hall.id).length > 0, 'workers sent to repair');
  run(g, 120);
  assert.ok(hall.hp > hall.maxHp * 0.9, `hall repaired (${hall.hp})`);
});

// Open ground between the own start and the map centre, enemy AI frozen.
function healerField() {
  const g = newGame(2);
  g.start();
  const a = g.players.get('a');
  const ai = [...g.players.values()].find((p) => p.ai);
  ai.aiCtl = null;
  const s = g.map.starts[a.slot];
  const dx = Math.sign(g.size / 2 - s.x), dy = Math.sign(g.size / 2 - s.y);
  return { g, a, ai, dx, dy, cx: s.x + dx * 8, cy: s.y + dy * 8 };
}

test('healers stay behind the fighters on an attack-move and out of enemy reach', () => {
  const { g, a, ai, dx, dy, cx, cy } = healerField();
  const fs = [0, 1, 2, 3].map((i) => g.spawnUnit(a, 'footman', cx + i * 0.8, cy));
  const h = g.spawnUnit(a, 'healer', cx + dx * 2, cy + dy * 2);
  const ex = cx + dx * 12, ey = cy + dy * 12;
  const en = [0, 1, 2].map((i) => g.spawnUnit(ai, 'footman', ex, ey + i));
  for (const e of en) e.order = { type: 'hold' };
  const gx = ex + dx * 3, gy = ey + dy * 3;
  g.handle('a', { t: 'cmd', c: 'amove', ids: [...fs, h].map((u) => u.id), x: gx, y: gy });
  let ahead = 0, minE = Infinity;
  for (let i = 0; i < 20 * 20; i++) {
    g.step();
    const lead = Math.min(...fs.filter((f) => !f.dead).map((f) => Math.hypot(f.x - gx, f.y - gy)));
    if (i > 40 && Math.hypot(h.x - gx, h.y - gy) < lead - 0.5) ahead++;
    for (const e of en) if (!e.dead) minE = Math.min(minE, Math.hypot(e.x - h.x, e.y - h.y));
  }
  assert.equal(ahead, 0, 'healer never leads the group');
  assert.ok(minE > 2.5, `healer kept its distance (${minE.toFixed(2)})`);
  assert.ok(fs.some((f) => f.hp < f.maxHp || f.dead) && en.some((e) => e.hp < e.maxHp), 'there was a fight');
});

test('an idle healer steps away from an approaching enemy; a mixed group move puts healers at the rear', () => {
  const { g, a, ai, dx, dy, cx, cy } = healerField();
  const h = g.spawnUnit(a, 'healer', cx, cy);
  const e = g.spawnUnit(ai, 'footman', cx + dx * 1.5, cy + dy * 1.5);
  e.order = { type: 'hold' };
  run(g, 2);
  assert.ok(Math.hypot(e.x - h.x, e.y - h.y) > 3, 'healer backed off');
  g.killUnit(e);
  const fs = [0, 1, 2].map((i) => g.spawnUnit(a, 'footman', cx + i, cy));
  const gx = cx + dx * 10, gy = cy + dy * 10;
  g.handle('a', { t: 'cmd', c: 'move', ids: [h, ...fs].map((u) => u.id), x: gx, y: gy });
  run(g, 10);
  const hd = Math.hypot(h.x - gx, h.y - gy);
  assert.ok(fs.every((f) => Math.hypot(f.x - gx, f.y - gy) < hd), 'healer ends behind every fighter');
});

test('attack alerts: one per front, a second front still reports', () => {
  const g = newGame(2);
  g.start();
  const p = g.players.get('a');
  const us = own(g, 'a', (e) => e.kind === 'u');
  g.drainEvents();
  const alerts = () => g.eventsFor('a', g.drainEvents()).filter((e) => e.e === 'alert');
  g.damage(us[0], 1, null);
  g.damage(us[1], 1, null);
  assert.equal(alerts().length, 1, 'same front reports once');
  // A hit far away from the first one is a new front.
  g.alertAt(p, us[0].x + 30, us[0].y);
  assert.equal(alerts().length, 1, 'second front reports');
  run(g, 6.5);
  g.drainEvents();
  g.damage(us[0], 1, null);
  assert.equal(alerts().length, 1, 'front reports again after the quiet time');
});

test('host start runs a 3-2-1 countdown in the lobby chat, then the battle starts at once', () => {
  const g = newGame(2);
  g.handle('a', { t: 'start' });
  assert.equal(g.phase, 'lobby');
  const sys = () => g.lobbyState().chat.filter((c) => c.sys === 'start').map((c) => c.n);
  assert.deepEqual(sys(), [3]);
  assert.equal(g.lobbyState().starting, true);
  g.handle('a', { t: 'opt', map: 'large' });
  assert.equal(g.opts.map, 'normal', 'setup is locked during the countdown');
  assert.equal(g.addPlayer('late', 'Late'), null, 'no joining during the countdown');
  g.handle('a', { t: 'chat', text: 'gl hf' });
  assert.ok(g.lobbyState().chat.some((c) => c.text === 'gl hf'), 'chat stays open');
  for (let i = 0; i < 4; i++) g.advance(0.25);
  assert.deepEqual(sys(), [3, 2]);
  for (let i = 0; i < 4; i++) g.advance(0.25);
  assert.deepEqual(sys(), [3, 2, 1]);
  assert.equal(g.phase, 'lobby');
  for (let i = 0; i < 4; i++) g.advance(0.25);
  assert.equal(g.phase, 'play');
  const w = own(g, 'a', (e) => e.kind === 'u')[0];
  g.handle('a', { t: 'cmd', c: 'move', ids: [w.id], x: w.x + 6, y: w.y });
  assert.ok(w.order, 'orders work right away');
});

test('a destroyed building refunds its paid production queue', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  a.gold = 5000;
  a.wood = 5000;
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  for (let i = 0; i < 3; i++) g.handle('a', { t: 'train', id: hall.id, u: 'worker' });
  assert.equal(hall.queue.length, 3);
  const paid = a.gold;
  g.damage(hall, 1e6, null);
  assert.ok(hall.dead);
  assert.equal(a.gold, paid + 150, 'three queued workers are paid back');
});

test('a dropped player rejoins with the token within the window, not later', () => {
  const mk = () => {
    const g = new Game({ seed: 3 });
    g.addPlayer('a', 'Ann', { fac: 'kingdom' });
    g.addPlayer('b', 'Bob', { fac: 'shogunate' }).token = 'b'.repeat(32);
    g.start();
    g.removePlayer('b');
    return g;
  };
  let g = mk();
  const b = g.players.get('b');
  assert.equal(b.ai, 'normal', 'the computer takes over at once');
  run(g, 5);
  assert.equal(g.rejoin('x'.repeat(32)), null, 'wrong token');
  assert.equal(g.rejoin('b'.repeat(32)), b);
  assert.equal(b.ai, null);
  assert.equal(b.aiCtl, null);
  assert.ok(g.snapshot('b').init, 'the returning client gets the map again');
  g = mk();
  run(g, 125);
  assert.equal(g.rejoin('b'.repeat(32)), null, 'too late');
});

test('a player without a hall is revealed to everyone after a minute', () => {
  const g = newGame();
  g.start();
  const hall = own(g, 'a', (e) => e.type === 'hall')[0];
  const a = g.players.get('a');
  const farm = g.placeBuilding(a, 'farm', 2, 2, true);
  g.damage(hall, 1e6, null);
  run(g, 30);
  assert.ok(!a.revealed);
  run(g, 35);
  assert.ok(a.revealed);
  const ai = [...g.players.values()].find((p) => p.ai);
  assert.ok(g.snapshot(ai.pid).b.some((row) => row[0] === farm.id), 'the farm shows up for the enemy');
});

test('two-player maps are point-symmetric, so neither start is favoured', () => {
  for (const seed of [1, 42, 7919]) {
    const m = generateMap(seed, 2);
    const N = m.size;
    const trees = new Set(m.trees.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of m.trees) assert.ok(trees.has(`${N - 1 - x},${N - 1 - y}`), `tree at ${x},${y} mirrored`);
    for (let i = 0; i < N * N; i++) assert.equal(m.terrain[i], m.terrain[N * N - 1 - i]);
    assert.deepEqual(m.starts[1], { x: N - m.starts[0].x, y: N - m.starts[0].y });
    assert.deepEqual(m.mines[1], { x: N - MINE_SIZE - m.mines[0].x, y: N - MINE_SIZE - m.mines[0].y });
  }
});

test('a destroyed building leaves a ruin that stays until something is built over it', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  let spot = null;
  for (let r = 4; r < 12 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
    if (g.canPlace(a, 'farm', hall.tx + dx, hall.ty + dy)) spot = { x: hall.tx + dx, y: hall.ty + dy };
  }
  const farm = g.placeBuilding(a, 'farm', spot.x, spot.y, true);
  g.snapshot('a');
  g.destroy(farm);
  const snap = g.snapshot('a');
  assert.deepEqual(snap.ru, [[g.ruins[0].id, farm.tx, farm.ty, farm.size, 'farm', 'kingdom', a.slot]]);
  assert.equal(g.snapshot('a').ru, undefined, 'a ruin is sent once');
  assert.equal(g.ruins.length, 1);
  // Rejoining players get the ruin again.
  a.token = 'x'.repeat(20);
  g.removePlayer('a');
  assert.ok(g.rejoin(a.token));
  assert.equal(g.snapshot('a').ru?.length, 1);
  // The enemy cannot see the ruin from across the map.
  const enemy = [...g.players.values()].find((p) => p.pid !== 'a');
  assert.equal(g.snapshot(enemy.pid).ru, undefined);
  // Building on the plot clears it.
  g.placeBuilding(a, 'farm', farm.tx, farm.ty, true);
  assert.equal(g.ruins.length, 0);
});

test('a worker sent to an own ruin rebuilds the building for part of the price', () => {
  const g = newGame();
  g.start();
  const a = g.players.get('a');
  const hall = own(g, 'a', (e) => e.kind === 'b')[0];
  let spot = null;
  for (let r = 4; r < 12 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
    if (g.canPlace(a, 'barracks', hall.tx + dx, hall.ty + dy)) spot = { x: hall.tx + dx, y: hall.ty + dy };
  }
  const old = g.placeBuilding(a, 'barracks', spot.x, spot.y, true);
  g.destroy(old);
  const ruin = g.ruins[0];
  const [w1, w2] = own(g, 'a', (e) => e.kind === 'u');
  const cost = BUILDINGS.kingdom.barracks.cost;
  // Too poor: nothing happens but an error.
  a.gold = 0; a.wood = 0;
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w1.id], target: ruin.id, x: ruin.x, y: ruin.y });
  assert.equal(g.ruins.length, 1);
  assert.ok(g.drainEvents().some((e) => e.e === 'err' && e.k === 'gold'));
  // The enemy cannot rebuild someone else's ruin.
  const enemy = [...g.players.values()].find((p) => p.pid !== 'a');
  enemy.gold = 1000; enemy.wood = 1000;
  const eu = own(g, enemy.pid, (e) => e.kind === 'u' && e.def.worker)[0];
  g.handle(enemy.pid, { t: 'cmd', c: 'repair', ids: [eu.id], target: ruin.id });
  assert.equal(g.ruins.length, 1);
  // Right click with workers: the ruin becomes a site of the same type, paid at half price.
  a.gold = 1000; a.wood = 1000;
  g.handle('a', { t: 'cmd', c: 'smart', ids: [w1.id, w2.id], target: ruin.id, x: ruin.x, y: ruin.y });
  assert.equal(g.ruins.length, 0);
  const site = own(g, 'a', (e) => e.kind === 'b' && e.type === 'barracks')[0];
  assert.ok(site && !site.done);
  assert.equal(site.tx, old.tx); assert.equal(site.ty, old.ty);
  assert.equal(1000 - a.gold, Math.floor(cost.gold * REBUILD_COST));
  assert.equal(1000 - a.wood, Math.floor(cost.wood * REBUILD_COST));
  assert.equal(w1.order.type, 'construct'); assert.equal(w1.order.target, site.id);
  assert.equal(w2.order.type, 'construct');
  run(g, 120);
  assert.ok(site.done, 'the rebuilt barracks is finished');
});
