import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, deed } from '../js/sim.js';
import { newsItems, say, station, balladStep, BOUNTY } from '../js/news.js';
import { T } from '../js/i18n.js';

test('the crier calls out the wanted poster first, then the deeds and the quarters', () => {
  const g = createGame(7);
  step(g, {});
  g.wanted = 3;
  deed(g, 'sold', { coat: 'black' });
  const items = newsItems(g, 'Regen');
  assert.deepEqual(items[0], ['nWanted', 3, 3 * BOUNTY]);
  const lines = items.map((i) => say(T, i));
  assert.ok(lines.some((l) => l.includes('Rappe')), 'the sold black horse');
  assert.ok(lines.some((l) => /Müllerzunft|Schlammbauern|Flößer/.test(l) && l.includes('Viertel')), 'who holds a quarter');
  assert.ok(lines.some((l) => l.includes('Regen')), 'the weather');
  for (const l of lines) assert.ok(typeof l === 'string' && l.length > 10 && !l.startsWith('n'), l);
});

test('each mount has its ballad station; a line comes now and then in the saddle', () => {
  assert.equal(station({ kind: 'oxcart' }), 'farm');
  assert.equal(station({ kind: 'vogt' }), 'court');
  assert.equal(station({ kind: 'raft' }), 'shanty');
  assert.equal(station({ kind: 'horse' }), 'race');
  assert.equal(station({ kind: 'horse', boss: 1 }), 'gang');
  for (const st of ['farm', 'court', 'race', 'shanty']) assert.ok(T('song_' + st).length >= 3, st);
  const g = createGame(7), s = {};
  assert.equal(balladStep(s, g, 0.1), null, 'on foot no singer');
  g.player.horse = g.horses[0];
  const lines = [];
  for (let i = 0; i < 30 * 70; i++) { const b = balladStep(s, g, 1 / 30); if (b) lines.push(b); }
  assert.ok(lines.length >= 3 && lines.some((b) => b.who === 'crier') && lines.some((b) => b.who === 'ballad'));
  // the crier's turn names which news item to call (it was undefined and threw in say)
  const items = newsItems(g, null);
  for (const b of lines.filter((q) => q.who === 'crier')) assert.equal(typeof say((k) => k, items[b.verse % items.length]), 'string');
});
