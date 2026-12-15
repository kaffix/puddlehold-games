import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge, ROOM_TTL_S, ROOM_CAP, roomOk } from '../src/index.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  return {
    raw: db,
    prepare(sql) {
      let args = [];
      const st = db.prepare(sql);
      const api = {
        bind(...a) { args = a; return api; },
        async first() { return st.get(...args) ?? null; },
        async all() { return { results: st.all(...args) }; },
        async run() { st.run(...args); return { success: true }; },
      };
      return api;
    },
  };
}

const key = (n) => n.toString(16).padStart(32, '0');
let ipCounter = 0;
const announce = (env, body, origin = 'https://puddlehold.com') =>
  worker.fetch(new Request('https://x.workers.dev/v1/room', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': `10.2.0.${++ipCounter % 250}` }, body: JSON.stringify(body) }), env);
// Fresh env per list call so the per-isolate cache does not hide changes.
const list = async (env, game = 'survivor') => {
  const r = await worker.fetch(new Request(`https://x.workers.dev/v1/rooms?game=${game}`, { headers: { Origin: 'https://puddlehold.com' } }), { DB: env.DB });
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
};
const room = (over = {}) => ({ v: 1, game: 'survivor', room: 'burg', key: key(1), n: 2, max: 8, lock: false, run: false, ...over });

test('a hosted room shows up with count, lock and state only', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room())).status, 204);
  assert.equal((await announce(env, room({ room: 'geheim', key: key(2), n: 1, lock: true }))).status, 204);
  assert.equal((await announce(env, room({ room: 'nacht', key: key(3), n: 4, run: true }))).status, 204);
  const l = await list(env);
  assert.equal(l.status, 200);
  assert.deepEqual(l.body.rooms, [
    { room: 'burg', n: 2, max: 8, lock: false, run: false },
    { room: 'geheim', n: 1, max: 8, lock: true, run: false },
    { room: 'nacht', n: 4, max: 8, lock: false, run: true },
  ]);
});

test('only the tab holding the key can change or close a live room', async () => {
  const env = { DB: fakeD1() };
  await announce(env, room());
  assert.equal((await announce(env, room({ key: key(9), n: 5 }))).status, 409);
  await announce(env, room({ key: key(9), off: true }));
  assert.equal((await list(env)).body.rooms[0].n, 2);
  await announce(env, room({ n: 3 }));
  assert.equal((await list(env)).body.rooms[0].n, 3);
  await announce(env, room({ off: true }));
  assert.deepEqual((await list(env)).body.rooms, []);
});

test('silent rooms expire and can be taken over', async () => {
  const env = { DB: fakeD1() };
  await announce(env, room());
  env.DB.raw.prepare('UPDATE rooms SET ts = ts - ?').run(ROOM_TTL_S + 1);
  assert.deepEqual((await list(env)).body.rooms, []);
  assert.equal((await announce(env, room({ key: key(5) }))).status, 204);
  assert.equal((await list(env)).body.rooms.length, 1);
  env.DB.raw.prepare('UPDATE rooms SET ts = ts - ?').run(ROOM_TTL_S + 1);
  await purge(env, Math.floor(Date.now() / 1000));
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 0);
});

test('bad reports are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room(), 'https://evil.example')).status, 403);
  for (const bad of [{ game: 'tetris' }, { room: 'Burg!' }, { key: 'abc' }, { n: 9 }, { n: 0 }, { max: 12 }, { v: 2 }]) {
    assert.equal((await announce(env, room(bad))).status, 400, JSON.stringify(bad));
  }
  assert.equal((await announce(env, room({ room: 'n4zi-raum' }))).status, 422);
  assert.equal((await list(env, 'tetris')).status, 404);
  assert.deepEqual((await list(env)).body.rooms, []);
  assert.ok(roomOk('burg-7') && !roomOk('fuck') && !roomOk(''));
});

test('the table is capped for new rooms', async () => {
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000);
  const ins = env.DB.raw.prepare('INSERT INTO rooms (game, room, key, n, max, lock, run, ts) VALUES (?, ?, ?, 1, 8, 0, 0, ?)');
  for (let i = 0; i < ROOM_CAP; i++) ins.run('survivor', `r${i}`, key(i + 100), now);
  assert.equal((await announce(env, room({ room: 'neu' }))).status, 429);
  assert.equal((await announce(env, room({ room: 'r0', key: key(100), n: 3 }))).status, 204);
});

test('each game sees only its own rooms', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room())).status, 204);
  assert.equal((await announce(env, room({ game: 'dotp', room: 'pfuetze-1234', key: key(7), n: 3, run: true }))).status, 204);
  assert.deepEqual((await list(env, 'dotp')).body.rooms, [{ room: 'pfuetze-1234', n: 3, max: 8, lock: false, run: true }]);
  assert.deepEqual((await list(env)).body.rooms.map((r) => r.room), ['burg']);
  assert.equal((await announce(env, room({ game: 'siege', room: 'mumpitz-4711', key: key(8), n: 2, run: true }))).status, 204);
  assert.deepEqual((await list(env, 'siege')).body.rooms, [{ room: 'mumpitz-4711', n: 2, max: 8, lock: false, run: true }]);
});

test('a room may carry a clean display name; bad names are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room({ name: '  Matschige   Mühle ' }))).status, 204);
  assert.equal((await announce(env, room({ room: 'b2', key: key(2), name: 'Scheiss Burg' }))).status, 422);
  assert.equal((await announce(env, room({ room: 'b3', key: key(3), name: 'Мама' }))).status, 422);
  assert.equal((await announce(env, room({ room: 'b4', key: key(4), name: 'x'.repeat(25) }))).status, 422);
  assert.equal((await announce(env, room({ room: 'b5', key: key(5), game: 'lords' }))).status, 204);
  const l = await list(env);
  assert.deepEqual(l.body.rooms, [{ room: 'burg', n: 2, max: 8, lock: false, run: false, name: 'Matschige Mühle' }]);
  assert.equal((await list(env, 'lords')).body.rooms.length, 1);
});

test('maze lists its 1v1 rooms under their lower-case join code', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room({ game: 'maze', room: 'k7qd', key: key(8), n: 1, max: 2, mode: 'duel', name: 'Turmwacht 12' }))).status, 204);
  assert.deepEqual((await list(env, 'maze')).body.rooms, [{ room: 'k7qd', n: 1, max: 2, lock: false, run: false, name: 'Turmwacht 12', mode: 'duel' }]);
});

test('random digit ids are never refused by the word filter', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room({ room: '21488000', name: 'Matschige Mühle' }))).status, 204);
});

test('rooms carry an optional mode, and game=all lists every game with its id', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await announce(env, room({ mode: 'dailyg' }))).status, 204);
  assert.equal((await announce(env, room({ game: 'lords', room: 'grenz', key: key(7), mode: 'Bad Mode!' }))).status, 204);
  const one = await list(env, 'survivor');
  assert.equal(one.body.rooms[0].mode, 'dailyg');
  assert.equal(one.body.rooms[0].game, undefined);
  const all = await list(env, 'all');
  assert.deepEqual(all.body.rooms.map((r) => [r.game, r.room, r.mode]).sort(), [['lords', 'grenz', undefined], ['survivor', 'burg', 'dailyg']]);
});
