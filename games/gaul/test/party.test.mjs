import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, startSeats, addSeat, removeSeat, fire, TICK } from '../js/sim.js';
import { useSeat, playerOf } from '../js/seats.js';
import { startParty, partySnap, applyParty, ranking, dropGoose, PARTY, carrySlow } from '../js/party.js';
import { makeSnap, newIds, applySnap, newMirror } from '../js/snap.js';

function town(mode) {
  const g = createGame(7, 0);
  startSeats(g, 'Host');
  addSeat(g, 1, 'Zwei');
  addSeat(g, 2, 'Drei');
  startParty(g, mode);
  g.guards.length = 0;
  return g;
}
const quiet = (g) => { g.guards.length = 0; g.members.length = 0; };

test('party: free mode is no party, a duel counts only thaler taken in', () => {
  const f = createGame(7, 0);
  startSeats(f, 'Host');
  assert.equal(startParty(f, 'free'), null);
  assert.equal(f.party, null);
  const g = town('duel');
  assert.ok(g.events.some((e) => e.type === 'party' && e.state === 'start' && e.seat === -1));
  step(g, []);
  g.seats[1].taler += 50;
  step(g, []);
  g.seats[1].taler -= 30; // a fine does not lower the score
  step(g, []);
  g.taler += 20;
  step(g, []);
  assert.deepEqual(ranking(g.party), [[1, 50], [0, 20], [2, 0]]);
  // the clock runs out: the best seat wins, the board stays, then the next round starts
  g.party.until = g.t + TICK / 2;
  step(g, []);
  assert.equal(g.party.over, true);
  assert.equal(g.party.best, 1);
  assert.ok(g.events.some((e) => e.type === 'party' && e.state === 'over' && e.name === 'Zwei'));
  g.party.next = g.t + TICK / 2;
  step(g, []);
  assert.equal(g.party.over, false);
  assert.equal(g.party.round, 2);
  assert.deepEqual(ranking(g.party).map((r) => r[1]), [0, 0, 0]);
  // a thief who leaves drops out of the ranking
  removeSeat(g, 2);
  step(g, []);
  assert.deepEqual(ranking(g.party).map((r) => r[0]).sort(), [0, 1]);
});

test('party: the golden goose is grabbed, scores, slows its carrier and is shoved loose', () => {
  const g = town('goose');
  const q = g.party.goose;
  assert.ok(q && q.c === -1);
  // seat 1 walks onto it
  const p1 = g.seats[1].player;
  p1.x = q.x; p1.y = q.y;
  quiet(g); step(g, []);
  assert.equal(q.c, 1);
  assert.ok(g.events.some((e) => e.type === 'party' && e.state === 'grab' && e.who === 1));
  for (let i = 0; i < 60; i++) { quiet(g); step(g, []); }
  const sc = g.party.score[1];
  assert.ok(sc > 1.8 && sc < 2.2, `two seconds carried: ${sc}`);
  useSeat(g, 1);
  assert.equal(carrySlow(g), PARTY.carrySlow);
  useSeat(g, 0);
  assert.equal(carrySlow(g), 1);
  // the host shoves him: the goose drops, and he may not grab it back at once
  const p0 = g.player, pc = playerOf(g, 1);
  p0.x = pc.x - 0.8; p0.y = pc.y; p0.horse = null; p0.ammo = {}; p0.weapon = null; p0.fireCool = 0;
  fire(g, Math.PI / 2);
  assert.equal(q.c, -1, 'shoved loose');
  assert.ok(g.events.some((e) => e.type === 'party' && e.state === 'drop' && e.who === 1 && e.by === 0));
  assert.ok(q.wait[1] > 0);
  pc.x = q.x; pc.y = q.y;
  p0.x = q.x + 30; p0.y = q.y;
  quiet(g); step(g, []);
  assert.equal(q.c, -1, 'the one who dropped it waits');
  for (let i = 0; i < 30 * PARTY.regrab + 5; i++) { quiet(g); pc.x = q.x; pc.y = q.y; step(g, []); }
  assert.equal(q.c, 1, 'and takes it again later');
  // dropped by a catch too, and when the carrier leaves the town it lies there again
  assert.ok(dropGoose(g, -1));
  pc.x = q.x; pc.y = q.y;
  for (let i = 0; i < 30 * PARTY.regrab + 5 && q.c !== 1; i++) { quiet(g); pc.x = q.x; pc.y = q.y; step(g, []); }
  assert.equal(q.c, 1);
  removeSeat(g, 1);
  quiet(g); step(g, []);
  assert.equal(q.c, -1);
});

test('party: guests get the round with every snapshot', () => {
  const g = town('goose');
  g.seats[1].taler = 0;
  g.party.score = { 0: 3.7, 1: 12.2, 2: 0 };
  g.party.goose.c = 1;
  const s = partySnap(g);
  assert.equal(s.m, 'goose');
  assert.deepEqual(s.s[0], [1, 12, 'Zwei']);
  const guest = createGame(7, 0);
  applyParty(guest, s);
  assert.equal(guest.party.goose.c, 1);
  assert.equal(guest.party.rank[0][2], 'Zwei');
  // through the real snapshot
  const sn = JSON.parse(JSON.stringify(makeSnap(g, 1, newIds(), [], true)));
  const g2 = createGame(7, 0);
  applySnap(g2, sn, newMirror());
  assert.equal(g2.party.mode, 'goose');
  assert.equal(g2.party.score[1], 12);
  // no party: nothing sent, nothing kept
  g.party = null;
  const sn2 = makeSnap(g, 1, newIds(), [], false);
  assert.equal(sn2.pt, undefined);
  applySnap(g2, JSON.parse(JSON.stringify(sn2)), newMirror());
  assert.equal(g2.party, null);
});
