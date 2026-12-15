import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge } from '../src/index.js';
import { MAX_FAILS, ACCOUNT_IDLE_S, saveOk, sha256, DECK_SLOT } from '../src/accounts.js';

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

let ip = 0;
const call = async (env, path, body, origin = 'https://puddlehold.com') => {
  const r = await worker.fetch(new Request(`https://x.workers.dev${path}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': `10.3.${++ip % 250}.1` }, body: JSON.stringify(body) }), env);
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const key = async (s) => sha256(`key:${s}`);

// A minimal valid save blob: "MUMP" header with the payload length at byte 50.
function blob(n = 40) {
  const b = new Uint8Array(54 + n);
  b.set([0x4d, 0x55, 0x4d, 0x50]);
  new DataView(b.buffer).setUint32(50, n, true);
  for (let i = 54; i < b.length; i++) b[i] = i & 255;
  return Buffer.from(b).toString('base64');
}

async function signUp(env, name = 'Hans', pw = 'geheim') {
  return call(env, '/v1/acct/register', { v: 1, game: 'raid', name, auth: await key(pw), rec: await key(`rec-${pw}`) });
}

test('sign up, sign in and the password is never stored as sent', async () => {
  const env = { DB: fakeD1() };
  const r = await signUp(env);
  assert.equal(r.status, 201);
  assert.match(r.body.token, /^[a-f0-9]{64}$/);
  const row = env.DB.raw.prepare('SELECT * FROM accounts').get();
  assert.notEqual(row.auth, await key('geheim'));
  assert.equal(row.norm, 'hans');
  const l = await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'HANS', auth: await key('geheim') });
  assert.equal(l.status, 200);
  assert.equal(l.body.name, 'Hans');
  assert.equal((await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Hans', auth: await key('falsch') })).status, 401);
  assert.equal((await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Niemand', auth: await key('geheim') })).status, 401);
});

test('names are unique regardless of case and must fit the pattern', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await signUp(env, 'Ritter_1')).status, 201);
  assert.equal((await signUp(env, 'ritter_1', 'anders')).status, 409);
  assert.equal((await signUp(env, 'ab')).status, 422);
  assert.equal((await signUp(env, 'mit leerzeichen')).status, 422);
  assert.equal((await signUp(env, 'x'.repeat(17))).status, 422);
});

test('requests from other sites are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await call(env, '/v1/acct/register', { v: 1, game: 'raid', name: 'Hans', auth: await key('a'), rec: await key('b') }, 'https://evil.example')).status, 403);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 0);
});

test('too many wrong passwords lock the account for a while', async () => {
  const env = { DB: fakeD1() };
  await signUp(env);
  for (let i = 0; i < MAX_FAILS; i++) await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Hans', auth: await key(`x${i}`) });
  const r = await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Hans', auth: await key('geheim') });
  assert.equal(r.status, 423);
  assert.ok(r.body.wait > 0);
});

test('saves: put, list, get, conflict between two devices, clear', async () => {
  const env = { DB: fakeD1() };
  const a = (await signUp(env)).body.token;
  const b = (await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'hans', auth: await key('geheim') })).body.token;
  const meta = { name: 'Held', level: 3, playtimeSec: 600, savedAt: 1, location: 'Feldlager' };
  const p1 = await call(env, '/v1/save/put', { v: 1, token: a, slot: 0, prev: null, data: blob(), meta });
  assert.equal(p1.status, 200);
  const list = await call(env, '/v1/save/list', { v: 1, token: b });
  assert.deepEqual(list.body.slots.map((s) => [s.slot, s.ts, s.meta.level]), [[0, p1.body.ts, 3]]);
  const g = await call(env, '/v1/save/get', { v: 1, token: b, slot: 0 });
  assert.equal(g.body.data, blob());
  // Device B saves on top of what it saw; device A still holds the old version and is refused.
  const p2 = await call(env, '/v1/save/put', { v: 1, token: b, slot: 0, prev: p1.body.ts, data: blob(50), meta });
  assert.equal(p2.status, 200);
  assert.ok(p2.body.ts > p1.body.ts);
  const c = await call(env, '/v1/save/put', { v: 1, token: a, slot: 0, prev: p1.body.ts, data: blob(60), meta });
  assert.equal(c.status, 409);
  assert.equal(c.body.ts, p2.body.ts);
  assert.equal((await call(env, '/v1/save/put', { v: 1, token: a, slot: 0, prev: p1.body.ts, data: blob(60), meta, force: true })).status, 200);
  assert.equal((await call(env, '/v1/save/put', { v: 1, token: a, slot: 0, force: true, data: null })).status, 200);
  assert.equal((await call(env, '/v1/save/get', { v: 1, token: a, slot: 0 })).status, 404);
});

test('saves are refused without a session, outside the slots or when not a save', async () => {
  const env = { DB: fakeD1() };
  const t = (await signUp(env)).body.token;
  const meta = { level: 1 };
  assert.equal((await call(env, '/v1/save/put', { v: 1, token: '0'.repeat(64), slot: 0, data: blob(), meta })).status, 401);
  assert.equal((await call(env, '/v1/save/put', { v: 1, token: t, slot: 3, data: blob(), meta })).status, 400);
  assert.equal((await call(env, '/v1/save/put', { v: 1, token: t, slot: 0, data: Buffer.from('hallo welt, kein spielstand '.repeat(5)).toString('base64'), meta })).status, 422);
  assert.equal(saveOk(blob()), true);
  assert.equal(saveOk(blob().slice(0, -8)), false);
});

test('another account cannot read my saves', async () => {
  const env = { DB: fakeD1() };
  const mine = (await signUp(env, 'Hans')).body.token;
  const other = (await signUp(env, 'Fremder', 'pw2')).body.token;
  await call(env, '/v1/save/put', { v: 1, token: mine, slot: 1, data: blob(), meta: { level: 9 } });
  assert.deepEqual((await call(env, '/v1/save/list', { v: 1, token: other })).body.slots, []);
  assert.equal((await call(env, '/v1/save/get', { v: 1, token: other, slot: 1 })).status, 404);
});

test('the recovery code sets a new password and ends old sessions', async () => {
  const env = { DB: fakeD1() };
  const old = (await signUp(env)).body.token;
  const bad = await call(env, '/v1/acct/recover', { v: 1, game: 'raid', name: 'Hans', rec: await key('rec-falsch'), auth: await key('neu'), rec2: await key('rec-neu') });
  assert.equal(bad.status, 401);
  const ok = await call(env, '/v1/acct/recover', { v: 1, game: 'raid', name: 'Hans', rec: await key('rec-geheim'), auth: await key('neu'), rec2: await key('rec-neu') });
  assert.equal(ok.status, 200);
  assert.equal((await call(env, '/v1/save/list', { v: 1, token: old })).status, 401);
  assert.equal((await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Hans', auth: await key('geheim') })).status, 401);
  assert.equal((await call(env, '/v1/acct/login', { v: 1, game: 'raid', name: 'Hans', auth: await key('neu') })).status, 200);
  // The old recovery code is used up.
  assert.equal((await call(env, '/v1/acct/recover', { v: 1, game: 'raid', name: 'Hans', rec: await key('rec-geheim'), auth: await key('x'), rec2: await key('y') })).status, 401);
});

test('deleting the account needs the password and removes all saves', async () => {
  const env = { DB: fakeD1() };
  const t = (await signUp(env)).body.token;
  await call(env, '/v1/save/put', { v: 1, token: t, slot: 0, data: blob(), meta: { level: 1 } });
  assert.equal((await call(env, '/v1/acct/delete', { v: 1, token: t, auth: await key('falsch') })).status, 401);
  assert.equal((await call(env, '/v1/acct/delete', { v: 1, token: t, auth: await key('geheim') })).status, 204);
  for (const tb of ['accounts', 'sessions', 'cloud_saves']) assert.equal(env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${tb}`).get().n, 0, tb);
  assert.equal((await signUp(env)).status, 201, 'the name is free again');
});

test('logout ends the session', async () => {
  const env = { DB: fakeD1() };
  const t = (await signUp(env)).body.token;
  assert.equal((await call(env, '/v1/acct/logout', { v: 1, token: t })).status, 204);
  assert.equal((await call(env, '/v1/save/list', { v: 1, token: t })).status, 401);
});

test('the nightly purge removes idle accounts and expired sessions', async () => {
  const env = { DB: fakeD1() };
  await signUp(env, 'Alt');
  await signUp(env, 'Neu', 'pw');
  const now = Math.floor(Date.now() / 1000);
  env.DB.raw.prepare("UPDATE accounts SET seen = ? WHERE norm = 'alt'").run(now - ACCOUNT_IDLE_S - 10);
  env.DB.raw.prepare('INSERT INTO sessions (token_h, acct, exp) VALUES (?, ?, ?)').run('x', 999, now - 5);
  await purge(env, now);
  assert.deepEqual(env.DB.raw.prepare('SELECT norm FROM accounts').all().map((r) => r.norm), ['neu']);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_h = 'x'").get().n, 0);
});

test('card game accounts are separate from Raid and store deck blobs', async () => {
  const env = { DB: fakeD1() };
  const decks = (o) => Buffer.from('PFD1' + JSON.stringify(o), 'utf8').toString('base64');
  const r = await call(env, '/v1/acct/register', { v: 1, game: 'cards', name: 'Hans', auth: await key('pw'), rec: await key('rec') });
  assert.equal(r.status, 201);
  // same name is still free for Raid
  assert.equal((await signUp(env, 'Hans')).status, 201);
  const token = r.body.token;
  assert.equal((await call(env, '/v1/save/put', { token, slot: 0, prev: null, meta: { n: 1 }, data: decks({ v: 1, decks: [{ name: 'Rot-Grün', cards: { b_bauer: 4 } }] }) })).status, 200);
  assert.equal((await call(env, '/v1/save/put', { token, slot: 0, force: true, meta: {}, data: blob() })).status, 422);
  assert.equal(saveOk(decks({ a: 1 }), 'cards'), true);
  assert.equal(saveOk(Buffer.from('PFD1[1,2]').toString('base64'), 'cards'), false);
  const g = await call(env, '/v1/save/get', { token, slot: 0 });
  assert.equal(JSON.parse(Buffer.from(g.body.data, 'base64').toString('utf8').slice(4)).decks[0].name, 'Rot-Grün');
});

test('a Raid account keeps card decks in their own slot that Raid does not list', async () => {
  const env = { DB: fakeD1() };
  const decks = Buffer.from('PFD1' + JSON.stringify({ v: 1, decks: [] }), 'utf8').toString('base64');
  const token = (await signUp(env, 'Strubbi')).body.token;
  assert.equal((await call(env, '/v1/save/put', { token, slot: 0, prev: null, meta: { profileId: 'p' }, data: blob() })).status, 200);
  assert.equal((await call(env, '/v1/save/put', { token, slot: DECK_SLOT, prev: null, meta: { n: 0 }, data: decks })).status, 200);
  // each slot only takes its own format
  assert.equal((await call(env, '/v1/save/put', { token, slot: DECK_SLOT, force: true, meta: {}, data: blob() })).status, 422);
  assert.equal((await call(env, '/v1/save/put', { token, slot: 1, prev: null, meta: {}, data: decks })).status, 422);
  assert.equal((await call(env, '/v1/save/put', { token, slot: 8, prev: null, meta: {}, data: decks })).status, 400);
  assert.equal((await call(env, '/v1/save/get', { token, slot: DECK_SLOT })).body.data, decks);
  assert.deepEqual((await call(env, '/v1/save/list', { token })).body.slots.map((x) => x.slot), [0]);
});
