import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetApiCache } from '../client/js/chronik.js';
import { fetchRooms, createRoomAnnouncer, ROOM_BEAT_MS, ROOM_CHANGE_MS } from '../client/js/roomlist.js';

const loc = { origin: 'https://puddlehold.com' };
const API = 'https://chronik.example';
const cryptoObj = { getRandomValues: (b) => b.fill(7) };
const mkFetch = (rooms) => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: API }) };
    if (url.startsWith(`${API}/v1/rooms`)) return { ok: true, json: async () => ({ rooms }) };
    return { ok: true, status: 204 };
  };
  return { fetchFn, calls };
};
const tickle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => resetApiCache());

test('the list keeps only well-formed DOTP rooms', async () => {
  const { fetchFn, calls } = mkFetch([{ room: 'pfuetze-1234', n: 3, max: 8, lock: false, run: true }, { room: '<b>x', n: 1, max: 8 }, { room: 'ok', n: '2', max: 8 }]);
  assert.deepEqual(await fetchRooms({ loc, fetchFn }), [{ room: 'pfuetze-1234', n: 3, max: 8, run: true, lock: false }]);
  assert.equal(calls.at(-1).url, `${API}/v1/rooms?game=dotp`);
});

test('no list off puddlehold.com or when the worker fails', async () => {
  assert.equal(await fetchRooms({ loc: { origin: 'http://localhost' }, fetchFn: mkFetch([]).fetchFn }), null);
  assert.equal(await fetchRooms({ loc, fetchFn: async () => { throw new Error('x'); } }), null);
});

test('the host beats with count and state only, early on change, and says goodbye', async () => {
  const { fetchFn, calls } = mkFetch([]);
  const a = createRoomAnnouncer('pfuetze-1234', { loc, fetchFn, cryptoObj });
  await tickle(); await tickle();
  const posts = () => calls.filter((c) => c.url === `${API}/v1/room`).map((c) => c.body);
  assert.ok(a.tick(0, { n: 1, run: false }));
  assert.deepEqual(posts()[0], { v: 1, game: 'dotp', room: 'pfuetze-1234', key: '07'.repeat(16), n: 1, max: 8, lock: false, run: false });
  assert.ok(!a.tick(ROOM_BEAT_MS - 1, { n: 1, run: false }));
  assert.ok(a.tick(ROOM_BEAT_MS, { n: 1, run: false }));
  assert.ok(!a.tick(ROOM_BEAT_MS + ROOM_CHANGE_MS - 1, { n: 2, run: true }));
  assert.ok(a.tick(ROOM_BEAT_MS + ROOM_CHANGE_MS, { n: 2, run: true }));
  assert.ok(!a.tick(ROOM_BEAT_MS + ROOM_CHANGE_MS + 1, { n: 2, run: true, lock: true }));
  assert.ok(a.tick(ROOM_BEAT_MS + 2 * ROOM_CHANGE_MS, { n: 2, run: true, lock: true }));
  assert.equal(posts().at(-1).lock, true);
  assert.ok(a.tick(ROOM_BEAT_MS * 3, { n: 2, run: true, open: false }));
  assert.deepEqual(posts().at(-1), { v: 1, game: 'dotp', room: 'pfuetze-1234', key: '07'.repeat(16), off: true });
  assert.ok(!a.tick(ROOM_BEAT_MS * 9, { n: 2, run: true }));
  assert.ok(!a.close());
  assert.equal(posts().length, 5);
  assert.ok(posts().every((b) => !('name' in b)));
});

test('names in the list are validated; a bad one falls back to the room id', async () => {
  const { fetchFn } = mkFetch([
    { room: '12345678', name: 'Matschige Mühle', n: 1, max: 8 },
    { room: '23456789', name: '<img src=x onerror=1>', n: 1, max: 8 },
  ]);
  const rows = await fetchRooms({ loc, fetchFn });
  assert.equal(rows[0].name, 'Matschige Mühle');
  assert.ok(!('name' in rows[1]));
});

test('the announcement carries the game name, never a password', async () => {
  const { fetchFn, calls } = mkFetch([]);
  const a = createRoomAnnouncer('12345678', { loc, fetchFn, cryptoObj, name: ' Matschige  Mühle ' });
  await tickle(); await tickle();
  assert.ok(a.tick(0, { n: 1, run: false, lock: true }));
  const body = calls.find((c) => c.url === `${API}/v1/room`).body;
  assert.equal(body.name, 'Matschige Mühle');
  assert.equal(body.lock, true);
  assert.ok(!('pw' in body));
});

test('422 gives a new name, announced at once, and tells the game', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: API }) };
    if (url === `${API}/v1/room`) return { ok: true, status: body.name === 'Boese Burg' ? 422 : 204 };
    return { ok: true, status: 204 };
  };
  const renamed = [];
  const a = createRoomAnnouncer('12345678', { loc, fetchFn, cryptoObj, name: 'Boese Burg', randomName: () => 'Muddy Mill', onRename: (n) => renamed.push(n) });
  await tickle(); await tickle();
  assert.ok(a.tick(0, { n: 1, run: false }));
  await tickle(); await tickle();
  assert.deepEqual(renamed, ['Muddy Mill']);
  assert.equal(a.name, 'Muddy Mill');
  assert.ok(a.tick(1, { n: 1, run: false }));
  const posts = calls.filter((c) => c.url === `${API}/v1/room`).map((c) => c.body.name);
  assert.deepEqual(posts, ['Boese Burg', 'Muddy Mill']);
});

test('a worker that refuses every name cannot cause an endless rename loop', async () => {
  const fetchFn = async (url) => (url === '/chronik.json' ? { ok: true, json: async () => ({ api: API }) } : { ok: true, status: 422 });
  let n = 0;
  const a = createRoomAnnouncer('12345678', { loc, fetchFn, cryptoObj, name: 'Boese Burg', randomName: () => `Name ${++n}`, onRename: () => {} });
  await tickle(); await tickle();
  for (let i = 0; i < 10; i++) { a.tick(i, { n: 1, run: false }); await tickle(); await tickle(); }
  assert.equal(n, 3);
});
