import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomRoomName, cleanRoomName, randomRoomId } from '../client/js/lobbynames.js';
import { announceRoom, fetchRooms } from '../client/js/rooms.js';
import { readJoinLink, cleanJoinUrl, inviteUrl, JOIN_KEY } from '../client/js/joinlink.js';
import { resetApiCache } from '../client/js/chronik.js';

beforeEach(() => resetApiCache());

const loc = { origin: 'https://puddlehold.com', pathname: '/lords/' };
const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const tick = () => new Promise((r) => setTimeout(r, 5));

// Chronik stand-in: /chronik.json, POST /v1/room (status per call), GET /v1/rooms.
function fakeApi({ statuses = [], rooms = [] } = {}) {
  const posts = [];
  const fetchFn = async (url, init) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://api.test' }) };
    if (url.startsWith('https://api.test/v1/rooms')) return { ok: true, json: async () => ({ rooms }) };
    posts.push(JSON.parse(init.body));
    return { status: statuses.shift() ?? 204 };
  };
  const win = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} };
  return { posts, fetchFn, win };
}

test('lobbynames: suggestions are valid names, ids are 8 digits', () => {
  for (const lang of ['de', 'en']) for (let i = 0; i < 50; i++) assert.ok(cleanRoomName(randomRoomName(lang)));
  assert.equal(randomRoomName('en', () => 0), 'Muddy Mill');
  assert.equal(randomRoomName('de', () => 0), 'Matschige Mühle');
  assert.equal(cleanRoomName('  Ritter   der  Kokosnuss '), 'Ritter der Kokosnuss');
  assert.equal(cleanRoomName('<script>'), null);
  assert.equal(cleanRoomName('x'), null);
  assert.equal(cleanRoomName('Пудель'), null);
  assert.equal(cleanRoomName('a'.repeat(30)), 'a'.repeat(24));
  assert.match(randomRoomId(), /^\d{8}$/);
});

test('rooms: announces name and lock for lords, never a password', async () => {
  const api = fakeApi();
  const stop = announceRoom(() => ({ room: '12345678', name: 'Matschige Mühle', n: 2, max: 8, lock: true, run: false }), { loc, fetchFn: api.fetchFn, win: api.win });
  await tick();
  const { key, ...body } = api.posts[0];
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.deepEqual(body, { v: 1, game: 'lords', room: '12345678', n: 2, max: 8, lock: true, run: false, name: 'Matschige Mühle' });
  stop();
  assert.deepEqual(api.posts.at(-1), { v: 1, game: 'lords', key, room: '12345678', off: true });
});

test('rooms: the game mode from the Puddlehold lobby goes along', async () => {
  const api = fakeApi();
  const stop = announceRoom(() => ({ room: '12345678', name: 'Rostige Rübe', n: 1, max: 4, lock: false, run: false, mode: 'battle' }), { loc, fetchFn: api.fetchFn, win: api.win });
  await tick();
  assert.equal(api.posts[0].mode, 'battle');
  assert.equal(api.posts[0].max, 4);
  stop();
});

test('rooms: a refused name (422) is replaced and announced again at once', async () => {
  const api = fakeApi({ statuses: [422] });
  let name = 'Boeses Wort';
  let calls = 0;
  const stop = announceRoom(() => ({ room: '12345678', name, n: 1, max: 8, lock: false, run: false }), {
    loc, fetchFn: api.fetchFn, win: api.win, onNameRejected: () => { calls++; name = 'Rostige Rübe'; },
  });
  await tick();
  assert.equal(calls, 1);
  assert.deepEqual(api.posts.map((p) => p.name), ['Boeses Wort', 'Rostige Rübe']);
  stop();
});

test('rooms: no list away from puddlehold.com; bad entries are dropped', async () => {
  assert.equal(await fetchRooms({ loc: { origin: 'http://localhost:8080' }, fetchFn: fakeApi().fetchFn }), null);
  resetApiCache();
  const api = fakeApi({ rooms: [{ room: '12345678', name: 'A b', n: 1, max: 8 }, { room: '<x>' }, null] });
  assert.deepEqual(await fetchRooms({ loc, fetchFn: api.fetchFn }), [{ room: '12345678', name: 'A b', n: 1, max: 8 }]);
});

test('joinlink: password from the landing page is used once and only when fresh', () => {
  const now = 1_000_000;
  const s = mem({ [JOIN_KEY]: JSON.stringify({ game: 'lords', room: '12345678', pw: 'geheim', t: now - 1000 }) });
  assert.deepEqual(readJoinLink('lords', { search: '?room=12345678&join=1', storage: s, now }), { room: '12345678', pw: 'geheim' });
  assert.equal(s.m.size, 0);
  const old = mem({ [JOIN_KEY]: JSON.stringify({ game: 'lords', room: '12345678', pw: 'geheim', t: now - 200_000 }) });
  assert.deepEqual(readJoinLink('lords', { search: '?room=12345678&join=1', storage: old, now }), { room: '12345678', pw: '' });
  const other = mem({ [JOIN_KEY]: JSON.stringify({ game: 'siege', room: '12345678', pw: 'geheim', t: now }) });
  assert.deepEqual(readJoinLink('lords', { search: '?room=12345678&join=1', storage: other, now }), { room: '12345678', pw: '' });
  assert.equal(readJoinLink('lords', { search: '', storage: mem(), now }), null);
  assert.equal(readJoinLink('lords', { search: '?room=<b>&join=1', storage: mem(), now }), null);
  assert.equal(cleanJoinUrl('https://puddlehold.com/lords/?room=1&join=1&x=2'), 'https://puddlehold.com/lords/?x=2');
  assert.equal(inviteUrl('12345678', loc), 'https://puddlehold.com/lords/?room=12345678&join=1');
});
