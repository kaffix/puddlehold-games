import test from 'node:test';
import assert from 'node:assert/strict';
import { announceRoom, fetchRooms, BEAT_MS } from '../client/js/rooms.js';
import { resetApiCache } from '../client/js/chronik.js';

const site = { origin: 'https://puddlehold.com' };
function fakeNet() {
  const posts = [];
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    if (url.endsWith('/v1/room')) { posts.push(JSON.parse(opts.body)); return { status: 204 }; }
    if (url.includes('/v1/rooms?game=survivor')) return { ok: true, json: async () => ({ rooms: [{ room: 'burg', n: 2, max: 8, lock: true, run: false }, { bad: 1 }, { room: '12345678', name: '<b>x</b>', n: 1, max: 8 }, { room: '87654321', name: 'Matschige Mühle', n: 1, max: 8 }] }) };
    return { ok: false, status: 404 };
  };
  let iv = null;
  const win = { setInterval: (f) => { iv = f; return 1; }, clearInterval: () => { iv = null; }, addEventListener() {}, removeEventListener() {} };
  return { posts, fetchFn, win, tick: () => iv?.() };
}
const flush = () => new Promise((r) => setTimeout(r, 5));

test('a host announces its room without names or password, on change and as heartbeat', async () => {
  resetApiCache();
  const f = fakeNet();
  let t = 0, state = { room: 'burg', n: 1, max: 8, lock: true, run: false };
  const stop = announceRoom(() => state, { loc: site, fetchFn: f.fetchFn, win: f.win, now: () => t });
  await flush();
  assert.equal(f.posts.length, 1);
  const p = f.posts[0];
  assert.deepEqual(Object.keys(p).sort(), ['game', 'key', 'lock', 'max', 'n', 'room', 'run', 'v']);
  assert.match(p.key, /^[a-f0-9]{32}$/);
  assert.equal(p.lock, true);
  t += 1000; f.tick();
  assert.equal(f.posts.length, 1, 'nothing new, no heartbeat yet');
  state = { ...state, n: 2 }; t += 1000; f.tick();
  assert.equal(f.posts.length, 1, 'changes wait for the minimum gap');
  t += 3000; f.tick();
  assert.equal(f.posts.at(-1).n, 2);
  t += BEAT_MS; f.tick();
  assert.equal(f.posts.length, 3);
  stop();
  await flush();
  assert.deepEqual(f.posts.at(-1), { v: 1, game: 'survivor', key: p.key, room: 'burg', off: true });
  assert.equal(new Set(f.posts.map((x) => x.key)).size, 1);
});

test('no announcing and no list away from puddlehold.com', async () => {
  resetApiCache();
  const f = fakeNet();
  const stop = announceRoom(() => ({ room: 'burg', n: 1, max: 8, lock: false, run: false }), { loc: { origin: 'http://localhost:8790' }, fetchFn: f.fetchFn, win: f.win });
  await flush();
  stop();
  assert.equal(f.posts.length, 0);
  assert.equal(await fetchRooms({ loc: { origin: 'http://localhost:8790' }, fetchFn: f.fetchFn }), null);
});

test('the room list keeps only well-formed entries', async () => {
  resetApiCache();
  const f = fakeNet();
  assert.deepEqual(await fetchRooms({ loc: site, fetchFn: f.fetchFn }), [
    { room: 'burg', name: '', n: 2, max: 8, lock: true, run: false },
    { room: '12345678', name: '', n: 1, max: 8, lock: false, run: false },
    { room: '87654321', name: 'Matschige Mühle', n: 1, max: 8, lock: false, run: false },
  ]);
});

test('a finished game takes its room off the list', async () => {
  resetApiCache();
  const f = fakeNet();
  let state = { room: 'burg', n: 2, max: 8, lock: false, run: true };
  announceRoom(() => state, { loc: site, fetchFn: f.fetchFn, win: f.win, now: () => 0 });
  await flush();
  assert.equal(f.posts.length, 1);
  state = null; f.tick();
  await flush();
  assert.equal(f.posts.at(-1).off, true);
  f.tick();
  assert.equal(f.posts.length, 2, 'the goodbye goes out once');
});

test('the game name goes along, and a refused name asks the host for another one', async () => {
  resetApiCache();
  const posts = [];
  let refuse = true;
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    posts.push(JSON.parse(opts.body));
    return { status: refuse ? 422 : 204 };
  };
  let iv = null;
  const win = { setInterval: (f) => { iv = f; return 1; }, clearInterval() {}, addEventListener() {}, removeEventListener() {} };
  let state = { room: '12345678', name: '  Böse   Burg ', n: 1, max: 8, lock: false, run: false };
  let refused = 0;
  announceRoom(() => state, { loc: site, fetchFn, win, now: () => 0, onRefused: () => { refused++; refuse = false; state = { ...state, name: 'Matschige Mühle' }; } });
  await flush();
  assert.equal(posts[0].name, 'Böse Burg');
  assert.equal(refused, 1);
  iv();
  await flush();
  assert.equal(posts.at(-1).name, 'Matschige Mühle', 'the new name goes out at once');
  assert.equal(refused, 1);
});

test('a refused entry without a name, or refused again and again, stops asking for new names', async () => {
  resetApiCache();
  const fetchFn = async (url) => (url === '/chronik.json' ? { ok: true, json: async () => ({ api: 'https://chronik.example' }) } : { status: 422 });
  let iv = null;
  const win = { setInterval: (f) => { iv = f; return 1; }, clearInterval() {}, addEventListener() {}, removeEventListener() {} };
  let refused = 0, n = 0;
  announceRoom(() => ({ room: '12345678', name: `Burg ${n}`, n: 1, max: 8, lock: false, run: false }), { loc: site, fetchFn, win, now: () => 0, onRefused: () => { refused++; n++; } });
  await flush();
  for (let i = 0; i < 20; i++) { iv(); await flush(); }
  assert.equal(refused, 5);
  resetApiCache();
  let refused2 = 0;
  announceRoom(() => ({ room: '12345678', n: 1, max: 8, lock: false, run: false }), { loc: site, fetchFn, win, now: () => 0, onRefused: () => { refused2++; } });
  await flush();
  assert.equal(refused2, 0);
});
