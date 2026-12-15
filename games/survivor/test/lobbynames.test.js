import test from 'node:test';
import assert from 'node:assert/strict';
import { randomRoomName, cleanRoomName, randomRoomId } from '../client/js/lobbynames.js';

test('suggested game names are valid names in both languages', () => {
  for (let i = 0; i < 50; i++) {
    const r = () => (i * 0.137) % 1;
    for (const lang of ['de', 'en']) assert.equal(cleanRoomName(randomRoomName(lang, r)), randomRoomName(lang, r));
  }
  assert.equal(randomRoomName('de', () => 0), 'Matschige Mühle');
  assert.equal(randomRoomName('en', () => 0.999), 'Jolly Moat');
});

test('free game names are trimmed and limited to plain Latin text', () => {
  assert.equal(cleanRoomName('  Ritter   der Kokosnuss '), 'Ritter der Kokosnuss');
  assert.equal(cleanRoomName('x'), null);
  assert.equal(cleanRoomName('<b>x</b>'), null);
  assert.equal(cleanRoomName('Мама Burg'), null);
  assert.equal(cleanRoomName('a'.repeat(30)), 'a'.repeat(24));
});

test('room ids are eight digits', () => {
  for (let i = 0; i < 20; i++) assert.match(randomRoomId(), /^\d{8}$/);
});
