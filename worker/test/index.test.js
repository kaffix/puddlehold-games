import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { validate, purge } from '../src/index.js';

// Minimal D1 stand-in backed by real SQLite, so the SQL itself is tested.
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

const base = { v: 1, game: 'siege', mode: 'single', dur: 600, result: 'win', kills: 120, wave: 12, extra: { hero: 'jeanne', diff: 'normal' } };
let ipCounter = 0;

// Reports carry a match ticket as old as the match, as the games send them; a test that wants
// to check the ticket itself passes its own `mid` (or `mid: null` for none).
function withTicket(env, path, body) {
  if (path !== '/v1/match' || !body || typeof body !== 'object' || 'mid' in body || !env.DB.raw) return body;
  const mid = Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32);
  const age = (Number.isInteger(body.dur) ? body.dur : 0) + 1;
  env.DB.raw.prepare('INSERT INTO tickets (id, game, ts) VALUES (?, ?, ?)').run(mid, String(body.game), Math.floor(Date.now() / 1000) - age);
  return { ...body, mid };
}
const post = (env, path, body, ip = `10.0.0.${++ipCounter % 250}`) =>
  worker.fetch(new Request(`https://x.workers.dev${path}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://puddlehold.com', 'CF-Connecting-IP': ip }, body: typeof body === 'string' ? body : JSON.stringify(withTicket(env, path, body)) }), env);
const get = async (env, path) => {
  const r = await worker.fetch(new Request(`https://x.workers.dev${path}`, { headers: { Origin: 'https://puddlehold.com' } }), env);
  return { status: r.status, body: await r.json(), headers: r.headers };
};

test('validate rejects implausible reports', () => {
  assert.ok(validate(base));
  assert.equal(validate({ ...base, dur: 59 }), null);
  assert.equal(validate({ ...base, dur: 10801 }), null);
  assert.equal(validate({ ...base, kills: 600 * 20 + 1 }), null);
  assert.equal(validate({ ...base, game: 'tetris' }), null);
  assert.equal(validate({ ...base, game: 'maze', wave: 31 }), null);
  assert.equal(validate({ ...base, v: 2 }), null);
  assert.equal(validate({ ...base, kills: 1.5 }), null);
});

test('malformed and oversized bodies are rejected', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await post(env, '/v1/match', 'not json')).status, 400);
  assert.equal((await post(env, '/v1/match', JSON.stringify({ ...base, pad: 'x'.repeat(3000) }))).status, 400);
  assert.equal((await get(env, '/v1/chronicle')).body.totals.matches, 0);
});

test('anonymous reports are limited per IP', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < 70; i++) await post(env, '/v1/match', base, '192.168.9.9');
  assert.equal((await get(env, '/v1/chronicle')).body.totals.matches, 60);
});

test('unknown origins get no CORS header', async () => {
  const env = { DB: fakeD1() };
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/chronicle', { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
});

test('purge drops matches older than 24 months', async () => {
  const env = { DB: fakeD1() };
  await post(env, '/v1/match', base);
  const now = Math.floor(Date.now() / 1000);
  await purge(env, now + 731 * 86400);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 0);
});

test('matches add up per game; names and keys are never stored', async () => {
  const env = { DB: fakeD1() };
  // Both wins qualify for their empty high score lists, so they answer 200 with a token.
  assert.equal((await post(env, '/v1/match', { ...base, key: 'a'.repeat(32), name: 'Robin' })).status, 200);
  assert.equal((await post(env, '/v1/match', { ...base, game: 'maze', wave: 30 })).status, 200);
  const c = await get(env, '/v1/chronicle');
  assert.equal(c.status, 200);
  assert.equal(c.headers.get('Access-Control-Allow-Origin'), 'https://puddlehold.com');
  assert.equal(c.body.totals.matches, 2);
  assert.equal(c.body.totals.seconds, 1200);
  assert.equal(c.body.games.maze.bestWave, 30);
  assert.equal(c.body.games.lords.matches, 0);
  assert.equal(c.body.top, undefined);
  const rows = env.DB.raw.prepare('SELECT key_h, name FROM matches').all();
  assert.ok(rows.every((r) => r.key_h === null && r.name === null));
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM names').get().n, 0);
  assert.equal((await get(env, '/v1/player?name=Robin')).status, 404);
  assert.equal((await post(env, '/v1/forget', { key: 'a'.repeat(32) })).status, 404);
});

test('schema anonymises rows stored before the switch', () => {
  const db = new DatabaseSync(':memory:');
  const sql = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  db.exec(sql);
  db.exec("INSERT INTO names VALUES ('robin','Robin','h',1); INSERT INTO matches (ts, game, mode, dur, result, kills, key_h, name) VALUES (1,'siege','single',90,'win',3,'h','robin')");
  db.exec(sql);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM names').get().n, 0);
  assert.deepEqual({ ...db.prepare('SELECT key_h, name, kills FROM matches').get() }, { key_h: null, name: null, kills: 3 });
});

test('Lande unter (raid) counts its trips in the chronicle but gets no high score place', async () => {
  const env = { DB: fakeD1() };
  const trip = { v: 1, game: 'raid', mode: 'single', dur: 900, result: 'win', kills: 40 };
  // 204: stored, but no top-ten answer, as raid has no list.
  assert.equal((await post(env, '/v1/match', trip)).status, 204);
  assert.equal((await post(env, '/v1/match', { ...trip, mode: 'multi', result: 'quit', kills: 3 })).status, 204);
  const c = await get(env, '/v1/chronicle');
  assert.deepEqual(c.body.games.raid, { matches: 2, seconds: 1800, kills: 43, bestWave: null, wins: 1 });
  assert.equal((await get(env, '/v1/top?game=raid')).status, 404);
});
