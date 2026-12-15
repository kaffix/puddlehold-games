import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, flowField, START, HEHLER, PADDOCK, W } from '../js/world.js';
import { createGame, step, action, jump, fire, hurt, whistle, takeMission, TICK, PRICE, MAX_HP, START_LIVES, START_ARROWS, WEAPONS } from '../js/sim.js';

test('every horse, the paddock and the Hehler can be reached from the start', () => {
  const w = buildWorld(7);
  const d = flowField(w, START.x, START.y, 99999);
  const at = (x, y) => d[Math.floor(y) * W + Math.floor(x)];
  assert.notEqual(at(HEHLER.x + 7, HEHLER.y + 10), 65535);
  assert.notEqual(at(PADDOCK.x + 5, PADDOCK.y + 5), 65535);
  for (const h of w.horseSpots) assert.notEqual(at(h.x, h.y), 65535, `horse at ${h.x},${h.y}`);
});

test('stealing in front of people raises the wanted level, riding moves the horse', () => {
  const g = createGame(7);
  const h = g.horses.find((x) => x.ownerSpot);
  g.player.x = h.x + 0.6; g.player.y = h.y;
  step(g, {}); // the owner turns up next to the horse
  assert.equal(action(g), 'steal');
  assert.ok(g.wanted >= 1);
  const x0 = h.x, y0 = h.y;
  for (let i = 0; i < 60; i++) step(g, { x: 0, y: 1, run: true });
  assert.ok(Math.hypot(h.x - x0, h.y - y0) > 1, 'horse moved');
  assert.equal(g.player.x, h.x);
});

test('guards turn out with the wanted level and the level drops when nobody sees you', () => {
  const g = createGame(3);
  g.wanted = 2;
  for (let i = 0; i < 30 * 2; i++) step(g, {}); // before the first one reaches the idle thief
  assert.ok(g.guards.some((q) => q.chasing), 'chasers spawned');
  // far away from every guard: the level cools down
  g.guards.length = 0;
  for (let i = 0; i < 30 * 11; i++) { g.guards.length = 0; step(g, {}); }
  assert.ok(g.wanted < 2);
});

test('the Hehler buys a stolen horse only without the watch on your heels', () => {
  const g = createGame(5);
  const h = g.horses.find((x) => x.kind === 'horse');
  h.coat = '';
  g.player.x = h.x; g.player.y = h.y;
  action(g);
  h.x = HEHLER.x + 7; h.y = HEHLER.y + 10; h.speed = 0;
  g.wanted = 1;
  step(g, {});
  assert.equal(g.sold, 0);
  g.wanted = 0; g.guards = g.guards.filter((q) => !q.chasing);
  step(g, {});
  assert.equal(g.sold, 1);
  assert.equal(g.taler, PRICE);
  assert.equal(g.player.horse, null);
});

test('the pitchfork costs hearts, the vest first; no hearts left = caught, a life gone', () => {
  const g = createGame(9);
  g.taler = 100; g.wanted = 1;
  const p = g.player;
  p.armour = 2;
  g.guards.push({ x: p.x + 0.3, y: p.y, heading: 0, phase: 0, chasing: true, tx: 0, ty: 0, wait: 0, knocked: 0, r: 0.3, stuck: 0 });
  step(g, {}, TICK);
  assert.equal(p.armour, 0);
  assert.equal(p.hp, MAX_HP);
  let caughtEv = null;
  for (let i = 0; i < 30 * 8 && !caughtEv; i++) { step(g, {}); caughtEv = g.events.find((e) => e.type === 'caught'); }
  assert.ok(caughtEv, 'caught');
  assert.equal(g.taler, 50);
  assert.equal(g.lives, START_LIVES - 1);
  assert.equal(g.wanted, 0);
  assert.equal(g.player.hp, MAX_HP);
});

test('last life gone: game over, a fresh start', () => {
  const g = createGame(9);
  g.lives = 1; g.taler = 40;
  hurt(g, MAX_HP, 'test');
  assert.equal(g.lives, START_LIVES);
  assert.equal(g.taler, 0);
});

// The oblique view (13.11.2026) has no walkable roofs; the map follows his sketch.
test('the map after the sketch: every district reached over the bridges, gate towers at the bridgeheads', async () => {
  const { VILLAGES, ALT, MUEHL } = await import('../js/world.js');
  const w = buildWorld(7);
  const d = flowField(w, START.x, START.y, 65534);
  for (const v of VILLAGES) {
    let ok = false;
    for (let j = -6; j <= 6 && !ok; j++) for (let i = -6; i <= 6 && !ok; i++) ok = d[Math.floor(v.y + j) * W + Math.floor(v.x + i)] !== 65535;
    assert.ok(ok, `${v.name} reachable`);
  }
  // the Altstadt and the mills each lie in a loop of the river: water west of the one, east of the other
  const wet = (x, y) => w.ground[y * W + x] === 3;
  let west = false, east = false;
  for (let x = ALT.x - 80; x < ALT.x && !west; x++) west = wet(x, ALT.cy);
  for (let x = MUEHL.x + MUEHL.w; x < MUEHL.x + MUEHL.w + 80 && !east; x++) east = wet(x, MUEHL.cy);
  assert.ok(west && east, 'river loops');
  assert.ok(w.props.filter((o) => o.key === 'bridge_gate').length >= 2, 'gate towers over the bridges');
  assert.ok(w.props.some((o) => o.key === 'castle') && w.props.some((o) => o.key === 'grandstand') && w.props.some((o) => o.key === 'windmill') && w.props.some((o) => o.key === 'pier'));
  assert.equal(w.roof.reduce((a, b) => a + b, 0), 0, 'no roofs to walk on');
});

test('a farmer rides along the road; pull him off and the horse is yours, the town hears of it', async () => {
  const { nearestTraveller } = await import('../js/sim.js');
  const g = createGame(7);
  assert.ok(g.travellers.some((t) => t.kind === 'rider') && g.travellers.some((t) => t.kind === 'coach'), 'riders and coaches about');
  const t = g.travellers.find((x) => x.kind === 'rider');
  t.wait = 0;
  step(g, {});
  // stand off to the side, out of his way
  g.player.x = t.x + Math.cos(t.heading) * 8; g.player.y = t.y + Math.sin(t.heading) * 8;
  const x0 = t.x, y0 = t.y;
  for (let i = 0; i < 30; i++) step(g, {});
  assert.ok(Math.hypot(t.x - x0, t.y - y0) > 1, 'he rides on');
  const k = Math.floor(t.y) * W + Math.floor(t.x);
  assert.equal(g.world.road[k] || g.world.bridge[k], 1, 'on the road');
  g.player.x = t.x + 1; g.player.y = t.y;
  assert.equal(nearestTraveller(g), t);
  const peasants = g.peasants.length;
  assert.equal(action(g), 'rob');
  assert.ok(g.player.horse && g.player.horse.stolen && !g.player.horse.coach);
  assert.equal(g.player.horse.coat, t.coat);
  assert.ok(!g.travellers.includes(t));
  assert.equal(g.peasants.length, peasants + 1);
  assert.ok(g.peasants[g.peasants.length - 1].knocked > 0, 'the farmer lands on his back');
  assert.ok(g.wanted >= 1);
});

test('a stolen coach is slower than a saddle horse and fetches the best price', async () => {
  const { COACH_PRICE } = await import('../js/sim.js');
  const g = createGame(5);
  // carts on the road come in several kinds; take one and make it the coach
  const t = g.travellers.find((x) => x.kind !== 'rider');
  t.kind = 'coach'; t.coat = 'grey';
  g.player.x = t.x + 1; g.player.y = t.y;
  action(g);
  const c = g.player.horse;
  assert.ok(c.coach);
  g.wanted = 0; g.guards.length = 0;
  c.heading = 0;
  for (let i = 0; i < 90; i++) { step(g, { x: 0, y: -1, run: true }); g.wanted = 0; }
  assert.ok(c.speed <= 11 * 0.75 + 0.01, 'a coach does not gallop like a horse');
  c.x = g.player.x = HEHLER.x + 7; c.y = g.player.y = HEHLER.y + 10; c.speed = 0;
  const t0 = g.taler;
  step(g, {});
  assert.equal(g.taler - t0, COACH_PRICE);
});

test('jumping clears a barrel that blocks walking', () => {
  const g = createGame(7);
  const w = g.world;
  const b = w.props.find((o) => o.key === 'barrel' && !w.solid[o.y * w.W + o.x - 1] && !w.solid[o.y * w.W + o.x + 1] && !w.solid[o.y * w.W + o.x - 2] && !w.solid[o.y * w.W + o.x + 2]);
  const p = g.player;
  p.x = b.x - 1.0; p.y = b.y + 0.5;
  for (let i = 0; i < 30; i++) step(g, { x: 1, y: 0 });
  assert.ok(p.x < b.x, 'walking stops at the barrel');
  p.heading = Math.PI / 2; p.speed = 5;
  jump(g);
  for (let i = 0; i < 20; i++) step(g, { x: 1, y: 0 });
  assert.ok(p.x > b.x + 1, 'over it');
});

test('a find gives ammo; a stone knocks a guard over and the town notices', () => {
  const g = createGame(7);
  const p = g.player;
  const q = g.pickups.find((x) => x.kind === 'sling' && x.level === 0);
  p.x = q.x; p.y = q.y;
  step(g, {});
  assert.equal(p.weapon, 'sling');
  assert.equal(p.ammo.sling, WEAPONS.sling.find);
  g.guards.length = 0; g.peasants.length = 0; // nobody else in the line of fire
  g.peasants.push({ x: p.x + 4, y: p.y, home: { x: p.x + 4, y: p.y }, heading: 0, phase: 0, tx: p.x + 4, ty: p.y, wait: 9, horse: null, knocked: 0, r: 0.28 });
  const gd = { x: p.x, y: p.y - 3, heading: 0, phase: 0, chasing: false, tx: p.x, ty: p.y - 3, wait: 9, knocked: 0, r: 0.3, stuck: 0, home: { x: p.x, y: p.y - 3 } };
  g.guards.push(gd);
  assert.ok(fire(g, 0));
  for (let i = 0; i < 15; i++) step(g, {});
  assert.ok(gd.knocked > 0, 'knocked over');
  assert.ok(g.wanted >= 1);
  assert.equal(p.ammo.sling, WEAPONS.sling.find - 1);
});

test('the painter gives a stolen horse a new coat and the watch loses the scent', async () => {
  const { PAINTERS } = await import('../js/world.js');
  const { PAINT_COST } = await import('../js/sim.js');
  const g = createGame(5);
  const h = g.horses.find((x) => x.kind === 'horse');
  h.stolen = true; h.rider = true; g.player.horse = h;
  const r = PAINTERS[0];
  h.x = g.player.x = r.x + r.w / 2; h.y = g.player.y = r.y + r.h / 2;
  g.wanted = 2; g.taler = PAINT_COST + 5;
  const old = h.coat || '';
  step(g, {});
  assert.notEqual(h.coat || '', old);
  assert.equal(g.wanted, 0);
  assert.equal(g.taler, 5);
  assert.ok(g.events.some((e) => e.type === 'painted'));
});

test('a notice board hands out a job; an order pays extra at the right Hehler', async () => {
  const { takeMission } = await import('../js/sim.js');
  const { HEHLERS } = await import('../js/world.js');
  const g = createGame(5);
  const b = g.world.boards[0];
  g.player.x = b.x + 1; g.player.y = b.y;
  g.done = 0; g.rand = () => 0; // first type: order
  const m = takeMission(g);
  assert.equal(m.type, 'order');
  assert.equal(takeMission(g), null, 'one job at a time');
  const h = g.horses.find((x) => x.kind === 'horse');
  h.stolen = true; h.rider = true; h.coat = m.coat; h.speed = 0; g.player.horse = h;
  const r = HEHLERS[m.at];
  h.x = g.player.x = r.x + r.w / 2; h.y = g.player.y = r.y + r.h / 2;
  g.wanted = 0; g.guards.length = 0;
  const t0 = g.taler;
  step(g, {});
  assert.equal(g.mission, null);
  assert.ok(g.taler - t0 >= m.reward + 60);
  assert.ok(g.events.some((e) => e.type === 'sold' && e.bonus === m.reward));
});

test('a job runs out of time and fails', async () => {
  const { takeMission } = await import('../js/sim.js');
  const g = createGame(5);
  const b = g.world.boards[0];
  g.player.x = b.x + 1; g.player.y = b.y;
  const m = takeMission(g);
  assert.ok(m);
  g.t = m.until + 1;
  step(g, {});
  assert.equal(g.mission, null);
  assert.ok(g.events.some((e) => e.type === 'mission' && e.state === 'failed'));
});

test('a golden horseshoe pays once and never comes back', () => {
  const g = createGame(5);
  const q = g.pickups.find((x) => x.kind === 'gold' && x.level === 0);
  g.player.x = q.x; g.player.y = q.y;
  const t0 = g.taler;
  step(g, {});
  assert.equal(g.gold, 1);
  assert.equal(g.taler - t0, 25);
  step(g, {}); step(g, {});
  assert.equal(g.gold, 1);
});

test('the whistle calls the last ridden horse to the player', () => {
  const g = createGame(5);
  const h = g.horses.find((x) => x.kind === 'horse');
  g.myHorse = h;
  g.player.x = h.x + 12; g.player.y = h.y;
  g.guards.length = 0;
  const d0 = Math.hypot(h.x - g.player.x, h.y - g.player.y);
  assert.ok(whistle(g));
  for (let i = 0; i < 30 * 4; i++) step(g, {});
  assert.ok(Math.hypot(h.x - g.player.x, h.y - g.player.y) < d0 - 3, 'the horse came closer');
});

test('people live only around the player, also far out in the country', async () => {
  const { VILLAGES } = await import('../js/world.js');
  const g = createGame(5);
  const v = VILLAGES[3];
  g.player.x = v.x; g.player.y = v.y + 3;
  for (let i = 0; i < 30 * 3; i++) step(g, {});
  const near = g.peasants.filter((q) => Math.hypot(q.x - g.player.x, q.y - g.player.y) < 45);
  assert.ok(near.length > 0, 'villagers around');
  assert.ok(g.peasants.every((q) => Math.hypot(q.x - g.player.x, q.y - g.player.y) < 70), 'nobody far away');
});

test("the Hehler's stable can be ridden into: no wall, no roof to climb, hay inside", () => {
  const w = buildWorld(7);
  const st = w.props.filter((o) => o.open);
  assert.equal(st.length, 3);
  for (const o of st) {
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) {
      const k = y * W + x;
      assert.equal(w.solid[k], 0, `stable tile ${x},${y} is free`);
      assert.equal(w.roof[k], 0);
    }
  }
  const d = flowField(w, START.x, START.y, 99999);
  const o = st[0];
  assert.notEqual(d[(o.y + 2) * W + o.x + 3], 65535, 'stable reachable');
});

test('a ridden horse leaps a barrel instead of stopping at it', () => {
  const g = createGame(7);
  const w = g.world;
  // a barrel with free road west and east of it
  const b = w.props.find((o) => o.key === 'barrel' && [-3, -2, -1, 1, 2, 3].every((d) => !w.solid[o.y * W + o.x + d] && !w.solid[(o.y + 1) * W + o.x + d] && !w.solid[(o.y - 1) * W + o.x + d]));
  assert.ok(b, 'a free-standing barrel');
  const h = g.horses.find((x) => x.kind === 'horse');
  g.player.x = h.x + 0.6; g.player.y = h.y;
  g.peasants.length = 0; g.guards.length = 0;
  assert.equal(action(g), 'steal');
  h.x = b.x - 2.5; h.y = b.y + 0.5; h.heading = Math.PI / 2; h.speed = 6;
  for (let i = 0; i < 40; i++) step(g, { x: 1, y: 0 });
  assert.ok(h.x > b.x + 1.5, `horse got past the barrel (x ${h.x.toFixed(2)} vs ${b.x})`);
});

test('Robin starts with his bow; out of arrows he shoves a man over', () => {
  const g = createGame(7);
  const p = g.player;
  assert.equal(p.weapon, 'bow');
  assert.equal(p.ammo.bow, START_ARROWS);
  p.ammo.bow = 0; p.weapon = null;
  g.guards.length = 0; g.peasants.length = 0;
  const q = { x: p.x + 0.9, y: p.y, home: { x: p.x + 0.9, y: p.y }, heading: 0, phase: 0, tx: p.x + 0.9, ty: p.y, wait: 9, horse: null, knocked: 0, r: 0.28 };
  g.peasants.push(q);
  assert.ok(fire(g, Math.PI / 2));
  assert.ok(q.knocked > 0, 'shoved over');
  assert.equal(fire(g, Math.PI / 2), false, 'cool-down');
});

test('a fetch job wants one marked horse at one Hehler and pays extra for it', async () => {
  const { HEHLERS } = await import('../js/world.js');
  const g = createGame(5);
  const b = g.world.boards[0];
  g.player.x = b.x + 1; g.player.y = b.y;
  g.done = 2; g.rand = () => 0; // third type: fetch
  const m = takeMission(g);
  assert.equal(m.type, 'fetch');
  assert.ok(g.horses.includes(m.horse));
  step(g, {});
  assert.deepEqual(m.target, { x: m.horse.x, y: m.horse.y }, 'pointer to the horse first');
  const h = m.horse;
  h.stolen = true; h.rider = true; h.speed = 0; g.player.horse = h;
  const r = HEHLERS[m.at];
  h.x = g.player.x = r.x + r.w / 2; h.y = g.player.y = r.y + r.h / 2;
  g.wanted = 0; g.guards.length = 0;
  step(g, {});
  assert.equal(g.mission, null);
  assert.ok(g.events.some((e) => e.type === 'sold' && e.bonus === m.reward));
});

test('a manhunt sets the watch on you and pays once you shake it off', () => {
  const g = createGame(5);
  const b = g.world.boards[0];
  g.player.x = b.x + 1; g.player.y = b.y;
  g.done = 4; g.rand = () => 0; // fifth type: escape
  const m = takeMission(g);
  assert.equal(m.type, 'escape');
  assert.equal(g.wanted, 3);
  const t0 = g.taler;
  g.wanted = 0;
  step(g, {});
  assert.equal(g.mission, null);
  assert.equal(g.taler - t0, m.reward);
});
