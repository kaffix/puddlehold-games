// Deckbau-Regeln und Abgleich: node --test test/decks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, checkDeck, DECK_CARDS } from '../js/cards.js';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { merge } = await import('../js/decks.js');
const { packDecks, unpackDecks, nameOk, authKey, recKey } = await import('../js/account.js');
import { pbkdf2Sync, createHash } from 'node:crypto';

test('deck rules: 60 cards minimum, at most 4 copies, basics unlimited', () => {
  const spell = DECK_CARDS.find((id) => !CARDS[id].basic);
  assert.equal(checkDeck(Array(60).fill('p_W')).length, 0);
  assert.match(checkDeck(Array(59).fill('p_W')).join(), /59 von mindestens 60/);
  assert.equal(checkDeck([...Array(4).fill(spell), ...Array(56).fill('p_W')]).length, 0);
  assert.match(checkDeck([...Array(5).fill(spell), ...Array(55).fill('p_W')]).join(), /höchstens 4/);
});

test('merge keeps the newest copy per deck and lets deletes win', () => {
  const a = [{ id: 'x', name: 'alt', ts: 1 }, { id: 'y', name: 'y', ts: 5 }];
  const b = [{ id: 'x', name: 'neu', ts: 2 }, { id: 'y', del: true, ts: Date.now() }];
  const m = merge(a, b);
  assert.equal(m.find((d) => d.id === 'x').name, 'neu');
  assert.ok(m.find((d) => d.id === 'y').del);
  assert.equal(merge([{ id: 'z', del: true, ts: 1 }], []).length, 0); // old tombstones are dropped
});

test('deck blob survives umlauts and names are checked', () => {
  const d = { v: 1, decks: [{ id: 'a', name: 'Grüße ✓', cards: { p_W: 60 }, ts: 1 }] };
  assert.deepEqual(unpackDecks(packDecks(d)), d);
  assert.ok(nameOk('Hans_99') && nameOk('Jürgen') && !nameOk('ab') && !nameOk('a b c'));
});

test('sign-in key matches Raid, so one account works in both games', async () => {
  // Same derivation as raid src/net/account.ts: NFKC password, salt puddlehold-raid|<lowercase name>, 250000 rounds.
  const want = pbkdf2Sync('geheim', 'puddlehold-raid|strubbi', 250000, 32, 'sha256').toString('hex');
  assert.equal(await authKey('Strubbi', 'geheim'), want);
  assert.equal(await recKey('abcd-efgh-jkmn-pqrs'), createHash('sha256').update('puddlehold-raid-rec|ABCDEFGHJKMNPQRS').digest('hex'));
});
