import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomRoomName, cleanRoomName, randomRoomId } from '../client/js/lobbynames.js';

test('suggestions pass the name rule in both languages', () => {
  for (const lang of ['de', 'en']) {
    for (let i = 0; i < 400; i++) { const n = randomRoomName(lang); assert.equal(cleanRoomName(n), n); }
  }
  assert.equal(randomRoomName('de', () => 0), 'Matschige Mühle');
  assert.equal(randomRoomName('en', () => 0), 'Muddy Mill');
});

test('cleanRoomName trims, collapses spaces, cuts at 24 and refuses markup', () => {
  assert.equal(cleanRoomName('  Matschige   Mühle '), 'Matschige Mühle');
  assert.equal(cleanRoomName('a'.repeat(40)), 'a'.repeat(24));
  assert.equal(cleanRoomName('<img src=x>'), null);
  assert.equal(cleanRoomName('x'), null);
  assert.equal(cleanRoomName(''), null);
  assert.equal(cleanRoomName(null), null);
  assert.equal(cleanRoomName('Burg 7!'), 'Burg 7!');
});

test('room ids are eight digits', () => {
  const id = randomRoomId({ getRandomValues: (b) => b.fill(13) });
  assert.equal(id, '33333333');
  assert.match(randomRoomId(), /^\d{8}$/);
});
