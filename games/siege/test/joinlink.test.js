import test from 'node:test';
import assert from 'node:assert/strict';
import { readJoinLink, cleanJoinUrl, JOIN_KEY, JOIN_MAX_AGE_MS } from '../client/js/joinlink.js';

function store(v) {
  const m = new Map(v === undefined ? [] : [[JOIN_KEY, JSON.stringify(v)]]);
  return { getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k), has: (k) => m.has(k) };
}

test('join link without password', () => {
  assert.deepEqual(readJoinLink('siege', { search: '?room=matschloch&join=1', storage: store(), now: 1 }), { room: 'matschloch', pw: '' });
});

test('password handed over once for the same game and room', () => {
  const s = store({ game: 'siege', room: 'pfuetze-1234', pw: 'matsch', t: 1000 });
  assert.deepEqual(readJoinLink('siege', { search: '?room=pfuetze-1234&join=1', storage: s, now: 2000 }), { room: 'pfuetze-1234', pw: 'matsch' });
  assert.equal(s.has(JOIN_KEY), false);
});

test('stale, foreign or mismatched handoffs give no password', () => {
  const q = { search: '?room=pfuetze-1234&join=1' };
  assert.equal(readJoinLink('siege', { ...q, storage: store({ game: 'siege', room: 'pfuetze-1234', pw: 'x', t: 0 }), now: JOIN_MAX_AGE_MS + 1 }).pw, '');
  assert.equal(readJoinLink('siege', { ...q, storage: store({ game: 'dotp', room: 'pfuetze-1234', pw: 'x', t: 0 }), now: 1 }).pw, '');
  assert.equal(readJoinLink('siege', { ...q, storage: store({ game: 'siege', room: 'andere', pw: 'x', t: 0 }), now: 1 }).pw, '');
});

test('no auto-join without join=1 or with a bad code', () => {
  assert.equal(readJoinLink('siege', { search: '?room=matschloch', storage: store(), now: 1 }), null);
  assert.equal(readJoinLink('siege', { search: '?room=<b>&join=1', storage: store(), now: 1 }), null);
  assert.equal(readJoinLink('siege', { search: '', storage: null, now: 1 }), null);
});

test('clean url drops room and join only', () => {
  assert.equal(cleanJoinUrl('https://puddlehold.com/siege/?room=a&join=1&peerhost=x'), 'https://puddlehold.com/siege/?peerhost=x');
});
