// Regeltests: node --test test/engine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, getActions, debugPut, debugHand, stats, perm, findPayment } from '../js/engine.js';
import { runGame } from './sim.mjs';

const lands = (c, n = 40) => Array(n).fill('p_' + c);
function setup(mode = '1v1') {
  const n = mode === '2v2' ? 4 : 2;
  const s = createGame({ mode, seed: 7, startTeam: 0, players: Array.from({ length: n }, (_, i) => ({ name: 'P' + i, deck: lands('W'), ctrl: 'human' })) });
  while (s.pending.length) act(s, s.pending[0].pid, { type: 'keep' });
  // bis Hauptschritt von Spieler 0
  while (s.step !== 'main1') act(s, s.priority, { type: 'pass' });
  for (const p of s.players) p.hand = [];
  return s;
}
const passUntil = (s, pred, max = 200) => { for (let i = 0; i < max && !pred(); i++) act(s, s.pending[0]?.pid ?? s.priority, s.pending[0] ? decideEmpty(s) : { type: 'pass' }); };
const decideEmpty = (s) => ({ attackers: { type: 'attackers', iids: [] }, blockers: { type: 'blockers', blocks: [] }, discard: { type: 'discard', iids: s.players[s.pending[0].pid].hand.slice(0, s.pending[0].n).map(c => c.iid) } })[s.pending[0].type];

test('Startspieler zieht im ersten Zug nicht', () => {
  const s = createGame({ mode: '1v1', seed: 1, startTeam: 0, players: [{ name: 'A', deck: lands('W') , ctrl: 'human'}, { name: 'B', deck: lands('W'), ctrl: 'human' }] });
  while (s.pending.length) act(s, s.pending[0].pid, { type: 'keep' });
  while (s.step !== 'main1') act(s, s.priority, { type: 'pass' });
  assert.equal(s.players[0].hand.length, 7);
});

test('Tropfen: farbige Kosten brauchen passende Pfützen', () => {
  const s = setup();
  debugPut(s, 'p_W', 0); debugPut(s, 'p_B', 0);
  assert.ok(findPayment(s, 0, '1W'));
  assert.equal(findPayment(s, 0, 'WW'), null);
  assert.equal(findPayment(s, 0, '3'), null);
});

test('Figur wirken, abhandeln, Kommt-ins-Spiel-Auslöser', () => {
  const s = setup();
  debugPut(s, 'p_W', 0);
  const c = debugHand(s, 'w_moench', 0);
  act(s, 0, { type: 'cast', iid: c.iid, targets: [] });
  assert.equal(s.stack.length, 1);
  act(s, 0, { type: 'pass' }); act(s, 1, { type: 'pass' }); // Zauber abhandeln
  act(s, 0, { type: 'pass' }); act(s, 1, { type: 'pass' }); // Auslöser abhandeln
  assert.ok(s.bf.some(p => p.card.id === 'w_moench'));
  assert.equal(s.teams[0].life, 22);
});

test('Reisekrank: neue Figur kann nicht angreifen, Eilig schon', () => {
  const s = setup();
  const a = debugPut(s, 'w_magd', 0, { sick: true });
  const b = debugPut(s, 'b_erntehelfer', 0, { sick: true });
  passUntil(s, () => s.pending[0]?.type === 'attackers');
  assert.throws(() => act(s, 0, { type: 'attackers', iids: [a.iid] }));
  act(s, 0, { type: 'attackers', iids: [b.iid] });
  assert.ok(perm(s, b.iid).attacking);
});

function combat(s, attackers, blocks) {
  passUntil(s, () => s.pending[0]?.type === 'attackers');
  act(s, 0, { type: 'attackers', iids: attackers.map(p => p.iid) });
  passUntil(s, () => s.pending[0]?.type === 'blockers' || s.step === 'main2');
  if (s.pending[0]?.type === 'blockers') act(s, 1, { type: 'blockers', blocks: blocks.map(([b, a]) => [b.iid, a.iid]) });
  passUntil(s, () => s.step === 'main2');
}

test('Flattert kann nur von Flattert/Langer Arm geblockt werden', () => {
  const s = setup();
  const g = debugPut(s, 'b_gans', 0);
  const w = debugPut(s, 'w_magd', 1);
  passUntil(s, () => s.pending[0]?.type === 'attackers');
  act(s, 0, { type: 'attackers', iids: [g.iid] });
  passUntil(s, () => s.pending[0]?.type === 'blockers' || s.step === 'main2');
  assert.notEqual(s.pending[0]?.type, 'blockers');
  passUntil(s, () => s.step === 'main2');
  assert.equal(s.teams[1].life, 18);
});

test('Zuerst tötet, bevor zurückgeschlagen wird', () => {
  const s = setup();
  const l = debugPut(s, 'w_lancelot', 0); // 3/4 Zuerst
  const r = debugPut(s, 'j_raubritter', 1); // 3/2
  combat(s, [l], [[r, l]]);
  assert.ok(!perm(s, r.iid));
  assert.equal(perm(s, l.iid).dmg, 0);
});

test('Pesthauch tötet jede Figur, Trampelt schiebt Rest durch', () => {
  const s = setup();
  const t = debugPut(s, 'm_troll', 0); // 6/6 Trampelt
  const rat = debugPut(s, 'j_ratte', 1); // 1/1 Pesthauch
  combat(s, [t], [[rat, t]]);
  assert.ok(!perm(s, t.iid), 'Troll stirbt an Pesthauch');
  assert.ok(!perm(s, rat.iid));
  assert.equal(s.teams[1].life, 15); // 6 - 1 tödlicher Schaden = 5 durch
});

test('Zehnt bringt Leben, Grässlich braucht zwei Blocker', () => {
  const s = setup();
  const z = debugPut(s, 'w_zehnt', 0); // 3/3 Zehnt
  const r = debugPut(s, 'j_raubritter', 0); // Grässlich
  const b = debugPut(s, 'w_magd', 1);
  combat(s, [z, r], [[b, r]]);
  assert.equal(s.teams[0].life, 23);
  assert.equal(s.teams[1].life, 14);
});

test('Formfehler neutralisiert einen Zauber', () => {
  const s = setup();
  debugPut(s, 'p_B', 0);
  for (let i = 0; i < 3; i++) debugPut(s, 'p_T', 1);
  const bolt = debugHand(s, 'b_duenger', 0);
  const cnt = debugHand(s, 't_formfehler', 1);
  act(s, 0, { type: 'cast', iid: bolt.iid, targets: [{ k: 'player', id: 1 }] });
  act(s, 0, { type: 'pass' });
  act(s, 1, { type: 'cast', iid: cnt.iid, targets: [{ k: 'stack', sid: s.stack[0].sid }] });
  act(s, 1, { type: 'pass' }); act(s, 0, { type: 'pass' });
  act(s, 0, { type: 'pass' }); act(s, 1, { type: 'pass' });
  assert.equal(s.teams[1].life, 20);
  assert.equal(s.stack.length, 0);
});

test('Erlass nur im eigenen Hauptschritt bei leerem Stapel', () => {
  const s = setup();
  debugPut(s, 'p_T', 1); debugPut(s, 'p_T', 1); debugPut(s, 'p_T', 1);
  const c = debugHand(s, 't_studium', 1);
  act(s, 0, { type: 'pass' });
  assert.ok(!getActions(s, 1).some(a => a.type === 'cast' && a.iid === c.iid));
});

test('Legendenregel und Speckmarken', () => {
  const s = setup();
  const k = debugPut(s, 'j_kuschelbaer', 0);
  debugPut(s, 'm_wolf', 1);
  const k2 = debugPut(s, 'j_kuschelbaer', 0);
  act(s, 0, { type: 'pass' }); act(s, 1, { type: 'pass' });
  assert.ok(!perm(s, k.iid) || !perm(s, k2.iid));
});

test('2 gegen 2: geteiltes Leben (30), beide Teamspieler handeln im selben Zug', () => {
  const s = setup('2v2');
  assert.equal(s.teams[0].life, 30);
  const a = debugPut(s, 'w_magd', 0);
  const b = debugPut(s, 'm_wolf', 1);
  passUntil(s, () => s.pending[0]?.type === 'attackers');
  act(s, 0, { type: 'attackers', iids: [a.iid] });
  assert.equal(s.pending[0].type, 'attackers'); assert.equal(s.pending[0].pid, 1);
  act(s, 1, { type: 'attackers', iids: [b.iid] });
  passUntil(s, () => s.step === 'main2');
  assert.equal(s.teams[1].life, 26);
});

test('Handlimit: Aufräumen verlangt Abwerfen', () => {
  const s = setup();
  for (let i = 0; i < 9; i++) debugHand(s, 'w_moench', 0);
  passUntil(s, () => s.pending[0]?.type === 'discard');
  assert.equal(s.pending[0].n, 2);
});

test('KI gegen KI endet ohne Fehler (1v1 und 2v2)', () => {
  for (let i = 1; i <= 15; i++) {
    for (const m of ['1v1', '2v2']) {
      const { s } = runGame(i * 31, m, i % 2 === 0);
      assert.ok(s.over, `Spiel ${i} ${m} endet`);
    }
  }
});

test('Manapool: Land von Hand tappen, Mana bezahlt Zauber, Pool leert sich nach dem Schritt', () => {
  const s = setup();
  const l1 = debugPut(s, 'p_W', 0), l2 = debugPut(s, 'p_W', 0);
  act(s, 0, { type: 'mana', iid: l1.iid });
  assert.equal(s.players[0].pool.W, 1);
  assert.equal(s.priority, 0); // mana abilities keep priority
  const c = debugHand(s, 'w_moench', 0);
  act(s, 0, { type: 'cast', iid: c.iid, targets: [] });
  assert.equal(s.players[0].pool.W, 0);
  assert.equal(perm(s, l2.iid).tapped, false); // pool paid, second land untouched
  act(s, 0, { type: 'mana', iid: l2.iid });
  assert.equal(s.players[0].pool.W, 1);
  passUntil(s, () => s.step !== 'main1');
  assert.equal(s.players[0].pool.W, 0);
});

test('Kampfbeginn und Kampfende geben Priorität', () => {
  const s = setup();
  debugPut(s, 'w_magd', 0);
  const seen = new Set();
  passUntil(s, () => { if (s.priority != null) seen.add(s.step); return s.step === 'main2'; });
  assert.ok(seen.has('combatBegin'));
  assert.ok(seen.has('combatEnd'));
});
