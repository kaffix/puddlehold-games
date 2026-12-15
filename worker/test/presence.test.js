import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge, cachedPresence, presence, PRESENCE_TTL_S, PRESENCE_CAP } from '../src/index.js';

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

const sid = (n) => n.toString(16).padStart(32, '0');
let ipCounter = 0;
const beat = (env, body, ip = `10.1.0.${++ipCounter % 250}`, origin = 'https://puddlehold.com') =>
  worker.fetch(new Request('https://x.workers.dev/v1/presence', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), env);
const count = async (env) => {
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/presence', { headers: { Origin: 'https://puddlehold.com' } }), env);
  return { status: r.status, body: await r.json(), headers: r.headers };
};
const rows = (env) => env.DB.raw.prepare('SELECT sid, game, ts FROM presence ORDER BY sid').all();

test('heartbeats count once per id and per game', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await beat(env, { v: 1, game: 'lords', sid: sid(1) })).status, 204);
  assert.equal((await beat(env, { v: 1, game: 'lords', sid: sid(1) })).status, 204);
  assert.equal((await beat(env, { v: 1, game: 'siege', sid: sid(2) })).status, 204);
  const c = await count(env);
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('Access-Control-Allow-Origin'), 'https://puddlehold.com');
  const zero = { siege: 0, maze: 0, lords: 0, survivor: 0, dotp: 0, gaul: 0, raid: 0 };
  assert.deepEqual(c.body, { players: 2, menu: 0, visitors: 0, online: 2, games: { ...zero, siege: 1, lords: 1 }, menus: zero, ttl: PRESENCE_TTL_S });
  assert.deepEqual(rows(env).map((r) => Object.keys(r)), [['sid', 'game', 'ts'], ['sid', 'game', 'ts']]);
});

test('landing page visitors count apart from players', async () => {
  const env = { DB: fakeD1() };
  await beat(env, { v: 1, game: 'home', sid: sid(7) });
  await beat(env, { v: 1, game: 'home', sid: sid(8) });
  await beat(env, { v: 1, game: 'dotp', sid: sid(9) });
  const c = await count(env);
  assert.equal(c.body.players, 1);
  assert.equal(c.body.visitors, 2);
  assert.equal(c.body.online, 3);
  assert.equal(c.body.games.dotp, 1);
  assert.equal(c.body.games.home, undefined);
});

test('game tabs in the menu count online but not as playing, and switch over with the same id', async () => {
  const env = { DB: fakeD1() };
  await beat(env, { v: 1, game: 'survivor', sid: sid(10), st: 'menu' });
  await beat(env, { v: 1, game: 'survivor', sid: sid(11), st: 'menu' });
  await beat(env, { v: 1, game: 'home', sid: sid(12) });
  let c = (await count(env)).body;
  assert.equal(c.players, 0);
  assert.equal(c.menu, 2);
  assert.equal(c.menus.survivor, 2);
  assert.equal(c.online, 3);
  // The tab starts a match: same id, now playing.
  await beat(env, { v: 1, game: 'survivor', sid: sid(10) });
  c = await presence(env, Math.floor(Date.now() / 1000));
  assert.equal(c.players, 1);
  assert.equal(c.games.survivor, 1);
  assert.equal(c.menu, 1);
  assert.equal(c.online, 3);
  assert.equal(rows(env).length, 3);
  // The landing page cannot claim a menu state.
  await beat(env, { v: 1, game: 'home', sid: sid(13), st: 'menu' });
  assert.equal((await presence(env, Math.floor(Date.now() / 1000))).visitors, 2);
});

test('an off heartbeat removes the id at once', async () => {
  const env = { DB: fakeD1() };
  await beat(env, { v: 1, game: 'maze', sid: sid(3) });
  assert.equal((await beat(env, { v: 1, game: 'maze', sid: sid(3), off: true })).status, 204);
  assert.equal(rows(env).length, 0);
});

test('bad ids, games and origins are refused without a write', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await beat(env, { v: 1, game: 'lords', sid: 'short' })).status, 400);
  assert.equal((await beat(env, { v: 1, game: 'tetris', sid: sid(4) })).status, 400);
  assert.equal((await beat(env, { v: 2, game: 'lords', sid: sid(4) })).status, 400);
  assert.equal((await beat(env, { v: 1, game: 'lords', sid: sid(4) }, '10.9.9.9', 'https://evil.example')).status, 403);
  assert.equal(rows(env).length, 0);
});

test('stale ids stop counting and are purged', async () => {
  const env = { DB: fakeD1() };
  await beat(env, { v: 1, game: 'lords', sid: sid(5) });
  const now = Math.floor(Date.now() / 1000);
  env.DB.raw.prepare('UPDATE presence SET ts = ?').run(now - PRESENCE_TTL_S - 1);
  assert.equal((await cachedPresence(env, now, 1)).players, 0);
  await purge(env, now + 601);
  assert.equal(rows(env).length, 0);
});

test('one address may not keep more than a few hundred ids alive per hour', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < 310; i++) await beat(env, { v: 1, game: 'lords', sid: sid(1000 + i) }, '10.7.7.7');
  assert.equal(rows(env).length, 300);
});

test('a full table refreshes known ids but takes no new ones', async () => {
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000);
  const ins = env.DB.raw.prepare('INSERT INTO presence (sid, game, ts) VALUES (?, ?, ?)');
  for (let i = 0; i < PRESENCE_CAP; i++) ins.run(sid(5000 + i), 'siege', now);
  await beat(env, { v: 1, game: 'lords', sid: sid(9) });
  assert.equal(rows(env).length, PRESENCE_CAP);
  await beat(env, { v: 1, game: 'lords', sid: sid(5000) });
  assert.equal(env.DB.raw.prepare('SELECT game FROM presence WHERE sid = ?').get(sid(5000)).game, 'lords');
});

test('the presence count is queried at most every 30 s', async () => {
  let queries = 0;
  const env = { DB: { prepare: () => { queries++; return { bind: () => ({ all: async () => ({ results: [] }) }) }; } } };
  await cachedPresence(env, 100, 1000);
  await cachedPresence(env, 100, 20_000);
  assert.equal(queries, 1);
  await cachedPresence(env, 100, 40_000);
  assert.equal(queries, 2);
});
