import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, FUHRHOF, START, HEHLERS, VILLAGES, flowField } from '../js/world.js';
import { createGame, step, action, KINDS } from '../js/sim.js';
import { GANGS, BURGBERG } from '../js/gangs.js';
import { LANDS, landNo } from '../js/lands.js';
import { newProgress, loadProgress, earn, coupReady, coupDone, startCoup, atFuhrhof, convoyKind } from '../js/coup.js';

const g1 = createGame(7, 1);

test('Land II: its own map, quarters, gangs, mounts and carts', () => {
  const w = g1.world;
  assert.equal(landNo(), 1);
  assert.equal(w.land, 1);
  assert.deepEqual(GANGS.map((x) => x.id), ['carpet', 'spice', 'camel']);
  assert.equal(BURGBERG, 1);
  assert.equal(VILLAGES[0].name, 'Basar');
  assert.deepEqual([...new Set(w.boards.map((b) => b.d))].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const o of w.props) assert.ok(FOOT[o.key], 'no footprint for ' + o.key);
  assert.ok(g1.horses.some((h) => h.kind === 'camel'));
  assert.ok(g1.horses.some((h) => h.kind === 'dhow'), 'boats on the river');
  assert.ok(!g1.horses.some((h) => ['pony', 'draft', 'raft'].includes(h.kind)), 'no Land I mounts');
  assert.ok(g1.travellers.some((t) => t.kind === 'camcart' || t.kind === 'elephant'));
  assert.equal(HEHLERS.length, 3);
  // the Fuhrhof and every board can be reached from the market
  const reach = flowField(w, START.x, START.y, 65534);
  assert.ok(FUHRHOF.x > 0 && reach[Math.floor(FUHRHOF.y) * w.W + Math.floor(FUHRHOF.x)] !== 65535);
});

test('Land III: the shogunate with its castle, paddies, carts and boats', () => {
  const g3 = createGame(7, 2);
  const w = g3.world;
  assert.equal(landNo(), 2);
  assert.equal(w.land, 2);
  assert.deepEqual(GANGS.map((x) => x.id), ['rice', 'fish', 'ronin']);
  assert.equal(VILLAGES[1].name, 'Burg');
  assert.deepEqual([...new Set(w.boards.map((b) => b.d))].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  for (const o of w.props) assert.ok(FOOT[o.key], 'no footprint for ' + o.key);
  assert.equal(w.props.filter((o) => o.key === 'j_castle').length, 1);
  assert.ok(g3.horses.some((h) => h.kind === 'sampan'), 'boats on the water');
  assert.ok(!g3.horses.some((h) => ['camel', 'dhow', 'raft'].includes(h.kind)), 'no mounts of the other lands');
  assert.ok(g3.travellers.some((t) => t.kind === 'rickshaw' || t.kind === 'gissha'));
  assert.equal(convoyKind(), 'gissha');
  assert.equal(HEHLERS.length, 3);
  const reach = flowField(w, START.x, START.y, 65534);
  const at = (x, y) => reach[Math.floor(y) * w.W + Math.floor(x)] !== 65535;
  assert.ok(FUHRHOF.x > 0 && at(FUHRHOF.x, FUHRHOF.y), 'Fuhrhof reachable');
  for (const h of HEHLERS) assert.ok(at(h.x + h.w / 2, h.y + h.h / 2), 'Hehler reachable');
  for (const b of w.boards) assert.ok(at(b.x, b.y + 1) || at(b.x, b.y - 1) || at(b.x + 2, b.y), 'board reachable ' + b.d);
});

test('progress: the goal opens the coup, the coup the next land', () => {
  const p = newProgress();
  assert.equal(coupReady(p, 0), false);
  assert.equal(earn(p, 0, LANDS[0].goal - 1), false);
  assert.equal(earn(p, 0, 5), true, 'goal reached just now');
  assert.equal(earn(p, 0, 5), false);
  assert.equal(coupReady(p, 0), true);
  coupDone(p, 0);
  assert.equal(p.open, 1);
  assert.equal(coupReady(p, 0), false);
  const back = loadProgress(JSON.stringify(p));
  assert.deepEqual(back, p);
  // nonsense in the store: a fresh start, nothing opened that was not earned
  assert.deepEqual(loadProgress('{"open":9,"at":-3,"earned":["x"]}').open, LANDS.length - 1);
  assert.deepEqual(loadProgress('not json'), newProgress());
  assert.equal(loadProgress({ open: 0, at: 1 }).at, 0);
});

test('coup: rob the convoy, shake off the escort, bring it to a Hehler', () => {
  const g = createGame(11, 0);
  assert.equal(convoyKind(), 'vogt');
  assert.ok(startCoup(g));
  const m = g.mission;
  assert.equal(m.type, 'coup');
  const t = m.coach;
  assert.equal(t.kind, 'vogt');
  assert.ok(t.mark);
  // rob it
  g.player.x = t.x + 1; g.player.y = t.y;
  assert.equal(action(g), 'rob');
  step(g, {});
  assert.ok(m.robbed);
  assert.ok(g.wanted >= 3);
  assert.ok(g.guards.filter((q) => q.chasing).length >= 4, 'the escort');
  // a Hehler will not take it with the watch on your heels
  const r = HEHLERS[0], h = g.player.horse;
  h.x = g.player.x = r.x + r.w / 2; h.y = g.player.y = r.y + r.h / 2; h.speed = 0;
  step(g, {});
  assert.equal(g.mission, m);
  assert.ok(g.horses.includes(h), 'not sold off as an ordinary coach');
  // watch shaken off: the coup is done
  g.wanted = 0; g.guards.length = 0; g.events.length = 0;
  const taler = g.taler;
  step(g, {});
  assert.equal(g.mission, null);
  assert.ok(g.taler >= taler + m.reward);
  assert.ok(g.events.some((e) => e.type === 'coup' && e.land === 0));
});

test('Fuhrhof: stands by the market in Land I', () => {
  createGame(7, 0);
  assert.ok(FUHRHOF.x > 0);
  assert.ok(Math.hypot(FUHRHOF.x - START.x, FUHRHOF.y - START.y) < 60);
  assert.ok(atFuhrhof({ x: FUHRHOF.x, y: FUHRHOF.y }));
  assert.ok(!atFuhrhof({ x: START.x, y: START.y }));
  assert.ok(KINDS.camel && KINDS.elephant.disguise && KINDS.dhow.water);
});
