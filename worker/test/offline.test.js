import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge, SPARE_TTL_S } from '../src/index.js';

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
const send = (env, path, body) => worker.fetch(new Request(`https://x.workers.dev${path}`, {
  method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://puddlehold.com', 'CF-Connecting-IP': `10.7.0.${++ipCounter % 250}` }, body: JSON.stringify(body),
}), env);
const nowS = () => Math.floor(Date.now() / 1000);
const count = (env, table) => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const once = (c) => c.repeat(32);
// a survivor night with two bosses, well inside its limits
const night = { v: 1, game: 'survivor', mode: 'single', dur: 700, result: 'loss', kills: 900, wave: 2, extra: { hero: 'jeanne' } };

async function spare(env, game = 'survivor', age = 0) {
  const r = await send(env, '/v1/match/spare', { v: 1, game });
  assert.equal(r.status, 200);
  const { mid } = await r.json();
  if (age) env.DB.raw.prepare('UPDATE spares SET ts = ts - ? WHERE id = ?').run(age, mid);
  return mid;
}

test('spare tickets: only for games with a list, refused from foreign origins', async () => {
  const env = { DB: fakeD1() };
  const mid = await spare(env);
  assert.match(mid, /^[a-f0-9]{32}$/);
  assert.equal((await send(env, '/v1/match/spare', { v: 1, game: 'raid' })).status, 400);
  assert.equal((await send(env, '/v1/match/spare', { v: 1, game: 'hops' })).status, 400);
  const foreign = await worker.fetch(new Request('https://x.workers.dev/v1/match/spare', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: JSON.stringify({ v: 1, game: 'survivor' }) }), env);
  assert.equal(foreign.status, 403);
  assert.equal(count(env, 'spares'), 1);
});

test('a late report with a spare ticket and a name goes straight onto the list', async () => {
  const env = { DB: fakeD1() };
  // fetched two days ago, played yesterday, sent now
  const mid = await spare(env, 'survivor', 2 * 86400);
  const r = await send(env, '/v1/match', { ...night, mid, ago: 86400, nick: 'Offline', once: once('a') });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.rank, 1);
  assert.equal(d.late, true);
  assert.equal(d.token, undefined, 'no token: nobody is there to name it');
  const row = env.DB.raw.prepare('SELECT nick, token, ts FROM scores').get();
  assert.equal(row.nick, 'Offline');
  assert.equal(row.token, null);
  assert.ok(Math.abs(row.ts - (nowS() - 86400)) <= 2, 'filed at the time the match ended');
  assert.equal(count(env, 'spares'), 0, 'one use');
  const m = env.DB.raw.prepare('SELECT ts FROM matches').get();
  assert.ok(Math.abs(m.ts - (nowS() - 86400)) <= 2);
});

test('the same report sent twice counts once', async () => {
  const env = { DB: fakeD1() };
  const mid = await spare(env, 'survivor', 3600);
  const body = { ...night, mid, ago: 60, nick: 'Offline', once: once('b') };
  assert.equal((await send(env, '/v1/match', body)).status, 200);
  assert.equal((await send(env, '/v1/match', body)).status, 204);
  assert.equal(count(env, 'matches'), 1);
  assert.equal(count(env, 'scores'), 1);
  // a live report without once is not affected
  assert.equal((await send(env, '/v1/match', { ...night, result: 'quit' })).status, 204);
  assert.equal(count(env, 'matches'), 2);
});

test('late reports: no place without a fitting ticket or without a valid name', async () => {
  const env = { DB: fakeD1() };
  // the match cannot have lasted 700 s after a ticket fetched 100 s before it ended
  const young = await spare(env, 'survivor', 160);
  assert.equal((await send(env, '/v1/match', { ...night, mid: young, ago: 60, nick: 'Offline' })).status, 204);
  // a ticket of another game
  const other = await spare(env, 'siege', 5000);
  assert.equal((await send(env, '/v1/match', { ...night, mid: other, ago: 60, nick: 'Offline' })).status, 204);
  // no name, or one the filter refuses
  const a = await spare(env, 'survivor', 5000);
  assert.equal((await send(env, '/v1/match', { ...night, mid: a, ago: 60 })).status, 204);
  const b = await spare(env, 'survivor', 5000);
  assert.equal((await send(env, '/v1/match', { ...night, mid: b, ago: 60, nick: 'x' })).status, 204);
  assert.equal(count(env, 'scores'), 0);
  assert.equal(count(env, 'matches'), 4, 'all of them still count in the chronicle');
  // ago out of range makes it a live report: the spare ticket is not a live ticket
  const c = await spare(env, 'survivor', 5000);
  assert.equal((await send(env, '/v1/match', { ...night, mid: c, ago: SPARE_TTL_S + 1, nick: 'Offline' })).status, 204);
  assert.equal(count(env, 'scores'), 0);
});

test('a live ticket also carries a late report (connection lost during the match)', async () => {
  const env = { DB: fakeD1() };
  const r = await send(env, '/v1/match/start', { v: 1, game: 'survivor' });
  const { mid } = await r.json();
  env.DB.raw.prepare('UPDATE tickets SET ts = ts - 900 WHERE id = ?').run(mid);
  const res = await send(env, '/v1/match', { ...night, mid, ago: 30, nick: 'Unterwegs' });
  assert.equal(res.status, 200);
  assert.equal(count(env, 'tickets'), 0);
});

test('a late daily run counts for the day it was played', async () => {
  const env = { DB: fakeD1() };
  const end = nowS() - 2 * 86400;
  const day = new Date((end - 700) * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const mid = await spare(env, 'survivor', 3 * 86400);
  const res = await send(env, '/v1/match', { ...night, extra: { ...night.extra, daily: day }, mid, ago: 2 * 86400, nick: 'Taeglich' });
  assert.equal(res.status, 200);
  assert.equal(env.DB.raw.prepare('SELECT game FROM scores').get().game, `survivor@${day}`);
});

test('a late play counts on its own day, at most a week back, and once', async () => {
  const env = { DB: fakeD1() };
  const today = Math.floor(Date.now() / 86400000);
  assert.equal((await send(env, '/v1/play', { v: 1, game: 'hops', ago: 86400 + 60, once: once('c') })).status, 204);
  assert.equal((await send(env, '/v1/play', { v: 1, game: 'hops', ago: 86400 + 60, once: once('c') })).status, 204);
  assert.equal((await send(env, '/v1/play', { v: 1, game: 'hops', ago: 30 * 86400 })).status, 204);
  const rows = env.DB.raw.prepare('SELECT day, n FROM plays ORDER BY day').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ day: today - 7, n: 1 }, { day: today - 1, n: 1 }]);
});

test('purge drops old spare tickets and once ids', async () => {
  const env = { DB: fakeD1() };
  await spare(env, 'survivor', SPARE_TTL_S + 10);
  await spare(env, 'survivor', 10);
  env.DB.raw.prepare('INSERT INTO once (id, ts) VALUES (?, ?), (?, ?)').run(once('d'), nowS() - 16 * 86400, once('e'), nowS());
  await purge(env, nowS());
  assert.equal(count(env, 'spares'), 1);
  assert.equal(count(env, 'once'), 1);
});
