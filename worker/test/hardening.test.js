import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { cachedChronicle, dayFull } from '../src/index.js';

test('POST without a game origin is refused', async () => {
  let writes = 0;
  const env = { DB: { prepare: () => ({ bind: () => ({ run: async () => { writes++; } }) }) } };
  const body = JSON.stringify({ v: 1, game: 'siege', mode: 'single', dur: 600, result: 'win', kills: 1 });
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/match', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }), env);
  assert.equal(r.status, 403);
  const r2 = await worker.fetch(new Request('https://x.workers.dev/v1/match', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://evil.example' }, body }), env);
  assert.equal(r2.status, 403);
  assert.equal(writes, 0);
});

test('chronicle totals are queried at most once a minute', async () => {
  let queries = 0;
  const st = { first: async () => ({ matches: 0, seconds: 0, kills: 0, since: null }), all: async () => ({ results: [] }) };
  const env = { DB: { prepare: () => { queries++; return st; } } };
  await cachedChronicle(env, 1000);
  await cachedChronicle(env, 30_000);
  assert.equal(queries, 2); // one totals + one per-game query
  await cachedChronicle(env, 62_000);
  assert.equal(queries, 4);
});

test('a full day stores nothing more, and the day count is re-read only every few minutes', async () => {
  let reads = 0;
  const env = { DB: { prepare: () => ({ bind: () => ({ first: async () => { reads++; return { n: 2 }; } }) }) } };
  const now = 86400 * 100 + 10;
  assert.equal(await dayFull(env, now, 3), false, '2 stored, third fits');
  assert.equal(await dayFull(env, now + 1, 3), true, 'cap reached');
  assert.equal(reads, 1);
  await dayFull(env, now + 400, 3);
  assert.equal(reads, 2);
});

test('the shared rate limiter can refuse a report', async () => {
  let writes = 0;
  const env = {
    LIMITER: { limit: async () => ({ success: false }) },
    DB: { prepare: () => ({ bind: () => ({ run: async () => { writes++; }, first: async () => ({ n: 0 }) }) }) },
  };
  const body = JSON.stringify({ v: 1, game: 'siege', mode: 'single', dur: 600, result: 'win', kills: 1 });
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/match', { method: 'POST', headers: { Origin: 'https://puddlehold.com', 'CF-Connecting-IP': '1.2.3.4' }, body }), env);
  assert.equal(r.status, 204);
  assert.equal(writes, 0);
});
