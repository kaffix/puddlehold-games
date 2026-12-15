import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { purge, chatText, chatName, CHAT_KEEP_S, CHAT_LIST_N } from '../src/index.js';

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
const say = (env, body, { origin = 'https://puddlehold.com', addr } = {}) =>
  worker.fetch(new Request('https://x.workers.dev/v1/chat', { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin, 'CF-Connecting-IP': addr ?? `10.9.${++ip >> 8 & 255}.${ip & 255}` }, body: JSON.stringify(body) }), env);
// Fresh env object per read so the per-isolate cache does not hide new lines.
const read = async (env, q) => {
  const r = await worker.fetch(new Request(`https://x.workers.dev/v1/chat?${q}`, { headers: { Origin: 'https://puddlehold.com' } }), { DB: env.DB });
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
};
const line = (over = {}) => ({ v: 1, ch: 'survivor', name: 'Hans', text: 'Wer spielt mit?', ...over });

test('a chat line is stored with channel, name and text only', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await say(env, line())).status, 204);
  assert.equal((await say(env, line({ ch: 'all', name: 'Lea', text: 'Hallo  Taverne ' }))).status, 204);
  const r = await read(env, 'ch=survivor,all');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.lines.map((l) => [l.ch, l.name, l.text]), [['survivor', 'Hans', 'Wer spielt mit?'], ['all', 'Lea', 'Hallo Taverne']]);
  const cols = env.DB.raw.prepare('SELECT * FROM chat LIMIT 1').get();
  assert.deepEqual(Object.keys(cols).sort(), ['ch', 'id', 'name', 'src', 'text', 'ts']);
});

test('Taverne lines may name the game they came from', async () => {
  const env = { DB: fakeD1() };
  await say(env, line({ ch: 'all', src: 'lords' }));
  await say(env, line({ ch: 'all', src: 'evil', text: 'ohne Herkunft' }));
  const r = await read(env, 'ch=all');
  assert.deepEqual(r.body.lines.map((l) => l.src), ['lords', undefined]);
});

test('after= returns only newer lines; other channels stay out', async () => {
  const env = { DB: fakeD1() };
  await say(env, line({ text: 'eins' }));
  await say(env, line({ ch: 'lords', text: 'anderes Spiel' }));
  const first = await read(env, 'ch=survivor');
  assert.deepEqual(first.body.lines.map((l) => l.text), ['eins']);
  await say(env, line({ text: 'zwei' }));
  const next = await read(env, `ch=survivor&after=${first.body.lines[0].id}`);
  assert.deepEqual(next.body.lines.map((l) => l.text), ['zwei']);
});

test('only the newest lines of a channel are listed', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < CHAT_LIST_N + 5; i++) await say(env, line({ text: `Zeile ${i}` }));
  const r = await read(env, 'ch=survivor');
  assert.equal(r.body.lines.length, CHAT_LIST_N);
  assert.equal(r.body.lines.at(-1).text, `Zeile ${CHAT_LIST_N + 4}`);
});

test('unknown channels, bad origins and bad names are refused', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await say(env, line({ ch: 'nope' }))).status, 400);
  assert.equal((await say(env, line(), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await say(env, line({ name: 'x' }))).status, 422);
  assert.equal((await say(env, line({ name: '<b>Hans</b>' }))).status, 422);
  assert.equal((await say(env, line({ text: '' }))).status, 422);
  assert.equal((await say(env, line({ text: 'a'.repeat(121) }))).status, 422);
  assert.equal((await read(env, 'ch=nope')).status, 404);
  assert.equal((await read(env, 'ch=all,home,survivor,lords')).status, 404);
});

test('offensive words are refused, also inside a sentence', async () => {
  assert.equal(chatText('gg, gut gespielt'), 'gg, gut gespielt');
  assert.equal(chatText('du bist ein Nazi'), null);
  assert.equal(chatText('Zeile\u0000mit‮Steuerzeichen'), 'Zeile mit Steuerzeichen');
  assert.equal(chatName('Hitler'), null);
  assert.equal(chatName('Lea'), 'Lea');
});

test('one line every two seconds per address', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await say(env, line(), { addr: '10.99.0.1' })).status, 204);
  assert.equal((await say(env, line({ text: 'gleich nochmal' }), { addr: '10.99.0.1' })).status, 429);
});

test('purge drops lines older than a day', async () => {
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000);
  env.DB.raw.prepare('INSERT INTO chat (ch, ts, name, text) VALUES (?, ?, ?, ?)').run('all', now - CHAT_KEEP_S - 10, 'Alt', 'gestern');
  env.DB.raw.prepare('INSERT INTO chat (ch, ts, name, text) VALUES (?, ?, ?, ?)').run('all', now, 'Neu', 'heute');
  await purge(env, now);
  assert.deepEqual(env.DB.raw.prepare('SELECT name FROM chat').all().map((r) => r.name), ['Neu']);
});
