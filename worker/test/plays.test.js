import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { plays, purge, PLAY_GAMES, PLAY_DAY_CAP, PLAY_WINDOW_DAYS } from '../src/index.js';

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

let ipCounter = 0;
const play = (env, body, { ip = `10.2.0.${++ipCounter % 250}`, origin = 'https://puddlehold.com' } = {}) =>
  worker.fetch(new Request('https://x.workers.dev/v1/play', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), env);
const today = () => Math.floor(Date.now() / 86400000);

test('a play adds one to the day count of its game and stores nothing else', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await play(env, { v: 1, game: 'hops' })).status, 204);
  assert.equal((await play(env, { v: 1, game: 'hops' })).status, 204);
  assert.equal((await play(env, { v: 1, game: 'siege' })).status, 204);
  const rows = env.DB.raw.prepare('SELECT * FROM plays ORDER BY game').all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { day: today(), game: 'hops', n: 2 },
    { day: today(), game: 'siege', n: 1 },
  ]);
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/plays', { headers: { Origin: 'https://puddlehold.com' } }), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://puddlehold.com');
  const d = await r.json();
  assert.equal(d.days, PLAY_WINDOW_DAYS);
  assert.equal(d.total, 3);
  assert.equal(d.games.hops, 2);
  assert.equal(d.games.siege, 1);
  assert.equal(d.games.gaul, 0);
  assert.deepEqual(Object.keys(d.games), PLAY_GAMES);
});

test('unknown games, bad bodies and foreign origins are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await play(env, { v: 1, game: 'cards' })).status, 400);
  assert.equal((await play(env, { v: 2, game: 'hops' })).status, 400);
  assert.equal((await play(env, { game: 'hops' })).status, 400);
  assert.equal((await play(env, { v: 1, game: 'hops' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM plays').get().n, 0);
});

test('one address counts at most 60 plays an hour', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < 70; i++) await play(env, { v: 1, game: 'heu' }, { ip: '10.9.9.9' });
  assert.equal(env.DB.raw.prepare("SELECT n FROM plays WHERE game = 'heu'").get().n, 60);
});

test('a game counts at most PLAY_DAY_CAP plays a day', async () => {
  const env = { DB: fakeD1() };
  env.DB.raw.prepare('INSERT INTO plays (day, game, n) VALUES (?, ?, ?)').run(today(), 'stau', PLAY_DAY_CAP);
  await play(env, { v: 1, game: 'stau' });
  assert.equal(env.DB.raw.prepare("SELECT n FROM plays WHERE game = 'stau'").get().n, PLAY_DAY_CAP);
});

test('the list sums the last 30 days and purge drops old days', async () => {
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000), d = Math.floor(now / 86400);
  const ins = env.DB.raw.prepare('INSERT INTO plays (day, game, n) VALUES (?, ?, ?)');
  ins.run(d, 'gulp', 1);
  ins.run(d - PLAY_WINDOW_DAYS + 1, 'gulp', 2);
  ins.run(d - PLAY_WINDOW_DAYS, 'gulp', 50);
  ins.run(d - 500, 'gulp', 7);
  const p = await plays(env, now);
  assert.equal(p.games.gulp, 3);
  assert.equal(p.total, 3);
  await purge(env, now);
  assert.deepEqual(env.DB.raw.prepare('SELECT day FROM plays ORDER BY day').all().map((r) => r.day), [d - PLAY_WINDOW_DAYS, d - PLAY_WINDOW_DAYS + 1, d]);
});
