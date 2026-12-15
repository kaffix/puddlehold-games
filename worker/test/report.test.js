import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge, REPORT_HIDE, REPORT_KEEP_S } from '../src/index.js';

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
const next = () => `10.7.${++ip >> 8 & 255}.${ip & 255}`;
const post = (env, path, body, { origin = 'https://puddlehold.com', addr } = {}) =>
  worker.fetch(new Request(`https://x.workers.dev${path}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': addr ?? next() }, body: JSON.stringify(body) }), env);
const read = async (env, q) => (await worker.fetch(new Request(`https://x.workers.dev/v1/chat?${q}`, { headers: { Origin: 'https://puddlehold.com' } }), { DB: env.DB })).json();
const say = (env, text) => post(env, '/v1/chat', { v: 1, ch: 'raid', name: 'Hans', text });

test('a lobby line is copied from the chat table, not from the client', async () => {
  const env = { DB: fakeD1() };
  await say(env, 'Hallo Leute');
  const [l] = (await read(env, 'ch=raid')).lines;
  assert.equal((await post(env, '/v1/chat/report', { v: 1, id: l.id, reason: 'insult', name: 'X', text: 'gefälscht' })).status, 204);
  const r = env.DB.raw.prepare('SELECT * FROM reports').all();
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].game, r[0].ch, r[0].line_id, r[0].name, r[0].text, r[0].reason, r[0].hidden], ['raid', 'raid', l.id, 'Hans', 'Hallo Leute', 'insult', 0]);
  assert.match(r[0].rk, /^[a-f0-9]{32}$/);
  assert.ok(!JSON.stringify(r[0]).includes('10.7.'));
});

test(`${REPORT_HIDE} different reporters take a line down for everyone; one reporter counts once`, async () => {
  const env = { DB: fakeD1() };
  await say(env, 'böse Zeile');
  await say(env, 'harmlos');
  const [bad, ok] = (await read(env, 'ch=raid')).lines;
  const same = next();
  for (let i = 0; i < 5; i++) await post(env, '/v1/chat/report', { v: 1, id: bad.id, reason: 'spam' }, { addr: same });
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 1);
  for (let i = 1; i < REPORT_HIDE; i++) await post(env, '/v1/chat/report', { v: 1, id: bad.id, reason: 'spam' });
  const after = await read(env, 'ch=raid');
  assert.deepEqual(after.lines.map((l) => l.id), [ok.id]);
  assert.deepEqual(after.gone, [bad.id]);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM reports WHERE hidden = 1').get().n, REPORT_HIDE);
});

test('in-game reports keep name and text as written', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await post(env, '/v1/chat/report', { v: 1, game: 'siege', name: ' Troll ', text: 'du \u0007 Idiot', reason: 'insult' })).status, 204);
  const r = env.DB.raw.prepare('SELECT game, ch, line_id, name, text FROM reports').get();
  assert.deepEqual({ ...r }, { game: 'siege', ch: 'game', line_id: null, name: 'Troll', text: 'du Idiot' });
});

test('bad reports are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await post(env, '/v1/chat/report', { v: 1, game: 'siege', name: 'a', text: 'b', reason: 'nope' })).status, 400);
  assert.equal((await post(env, '/v1/chat/report', { v: 1, game: 'evil', name: 'a', text: 'b', reason: 'spam' })).status, 400);
  assert.equal((await post(env, '/v1/chat/report', { v: 1, id: -1, reason: 'spam' })).status, 400);
  assert.equal((await post(env, '/v1/chat/report', { v: 1, game: 'siege', name: 'a', text: 'b', reason: 'spam' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(env, '/v1/chat/report', { v: 1, id: 999, reason: 'spam' })).status, 204);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 0);
});

test('reports go after 30 days', async () => {
  const env = { DB: fakeD1() };
  await post(env, '/v1/chat/report', { v: 1, game: 'lords', name: 'a', text: 'b', reason: 'other' });
  const now = Math.floor(Date.now() / 1000);
  await purge(env, now + REPORT_KEEP_S - 60);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 1);
  await purge(env, now + REPORT_KEEP_S + 60);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 0);
});

test('the daily digest only counts reports and never repeats names or texts', async () => {
  const { digest } = await import('../scripts/report-digest.js');
  assert.equal(digest([]), '');
  const md = digest([
    { ts: 0, game: 'raid', ch: 'raid', line_id: 4, name: 'Geheimname', text: 'geheimer Text', reason: 'threat', hidden: 1 },
    { ts: 3600, game: 'siege', ch: 'game', line_id: null, name: 'Zweiter', text: 'noch was', reason: 'spam', hidden: 0 },
  ]);
  assert.match(md, /2 neue Meldung/);
  assert.match(md, /\| Drohung oder Hetze \| 1 \|/);
  assert.match(md, /siege \(im Spiel\) \| 1/);
  assert.match(md, /Polizei/);
  assert.match(md, /gelöscht: 1 Lobby/);
  for (const secret of ['Geheimname', 'geheimer Text', 'Zweiter', 'noch was']) assert.ok(!md.includes(secret));
});

test('the reporter hash is keyed: a plain SHA-256 of address and line does not match it', async () => {
  const env = { DB: fakeD1() };
  await say(env, 'Zeile');
  const [l] = (await read(env, 'ch=raid')).lines;
  const addr = '10.9.9.9';
  await post(env, '/v1/chat/report', { v: 1, id: l.id, reason: 'spam' }, { addr });
  const { rk } = env.DB.raw.prepare('SELECT rk FROM reports').get();
  const plain = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${addr}|lobby|${l.id}`))).toString('hex').slice(0, 32);
  assert.notEqual(rk, plain);
  const key = env.DB.raw.prepare("SELECT v FROM meta WHERE k = 'report_key'").get();
  assert.match(key.v, /^[a-f0-9]{64}$/);
});
