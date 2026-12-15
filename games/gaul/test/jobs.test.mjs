import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, addHorse, roadSpots, MAX_HP } from '../js/sim.js';
import { SIDE, declineSide } from '../js/jobs.js';

/** Puts the player into a fresh vehicle of `kind` at `at` (a road spot unless given). */
function board(g, kind, at) {
  const s = at || roadSpots(g.world)[400];
  const h = addHorse(g, s.x, s.y, false, '', kind);
  h.stolen = true; h.rider = true;
  g.player.horse = h; g.player.x = h.x; g.player.y = h.y;
  return h;
}
const goTo = (g, h, q) => { h.x = g.player.x = q.x; h.y = g.player.y = q.y; h.speed = 0; };
const run = (g, n = 1) => { for (let i = 0; i < n; i++) step(g, {}); };

/** One full run: offer, drive to the pickup, drive to the goal. */
function oneRun(g, h) {
  run(g);
  const m = g.mission;
  assert.ok(m && m.side && m.offer, 'offered');
  goTo(g, h, m.target); run(g);
  assert.ok(g.mission === m && !m.offer, 'started');
  goTo(g, h, m.target); run(g);
  assert.equal(g.mission, null, 'done');
  g.sideWait = 0;
}

test('the mail coach drives passengers; six runs make every cart faster', () => {
  const g = createGame(7);
  const h = board(g, 'post');
  for (let i = 0; i < SIDE.post.runs; i++) {
    const t0 = g.taler;
    oneRun(g, h);
    assert.ok(g.taler > t0, 'fare paid');
    g.wanted = 0;
  }
  assert.equal(g.side.fare, SIDE.post.runs);
  assert.ok(g.perks.cartSpeed);
});

test('a bumpy ride costs tip, but a fare always pays something', () => {
  const g = createGame(7);
  const h = board(g, 'post');
  run(g); goTo(g, h, g.mission.target); run(g);
  const m = g.mission, full = m.reward;
  m.bumps = 100;
  const t0 = g.taler;
  goTo(g, h, m.target); run(g);
  assert.ok(g.taler - t0 < full && g.taler - t0 > 0);
});

test('the ferryman punts folk along the river', () => {
  const g = createGame(7);
  const r = g.horses.find((x) => x.kind === 'raft');
  r.rider = true; g.player.horse = r; g.player.x = r.x; g.player.y = r.y;
  const t0 = g.taler;
  oneRun(g, r);
  assert.ok(g.taler > t0);
  assert.equal(g.side.ferry, 1);
});

test('the ox cart takes the hurt to the Bader; five runs give a heart more', () => {
  const g = createGame(7);
  const h = board(g, 'oxcart');
  for (let i = 0; i < SIDE.oxcart.runs; i++) {
    // people turn up around the cart; the job waits until someone lies hurt
    for (let n = 0; n < 400 && !g.mission; n++) { g.sideWait = 0; run(g); }
    const m = g.mission;
    assert.ok(m && m.who && m.who.injured, 'someone lies hurt');
    goTo(g, h, m.who); run(g);
    assert.ok(!g.peasants.includes(m.who) || !m.offer, 'loaded');
    goTo(g, h, m.target); run(g);
    assert.equal(g.mission, null);
    g.sideWait = 0; g.wanted = 0;
  }
  assert.equal(g.player.maxHp, MAX_HP + 2);
  assert.equal(g.player.hp, MAX_HP + 2);
});

test('in the bailiff coach you run down a horse thief', () => {
  const g = createGame(7);
  const h = board(g, 'vogt');
  run(g); goTo(g, h, g.mission.target); run(g);
  const m = g.mission;
  assert.ok(m.thief && g.travellers.includes(m.thief) && m.thief.mark);
  run(g, 30);
  const t0 = g.taler;
  goTo(g, h, m.thief); run(g);
  assert.ok(!g.travellers.includes(m.thief), 'thief taken');
  assert.equal(g.taler - t0, m.reward);
});

test('no offer with the watch on you; getting off or J drops the offer', () => {
  const g = createGame(7);
  const h = board(g, 'post');
  g.wanted = 2; run(g);
  assert.equal(g.mission, null);
  g.wanted = 0; g.guards.length = 0; run(g);
  assert.ok(g.mission && g.mission.offer);
  assert.ok(declineSide(g));
  run(g, 5);
  assert.equal(g.mission, null, 'declined for this coach');
  const h2 = board(g, 'post');
  run(g);
  assert.ok(g.mission && g.mission.vehicle === h2);
  g.player.horse = null; h2.rider = false;
  run(g);
  assert.equal(g.mission, null);
  assert.ok(h);
});
