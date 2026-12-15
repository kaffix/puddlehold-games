import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, clearLegacy, reportMatch, resetApiCache, submitScore, startPresence, stopPresence, HEARTBEAT_MS, initPresence, closePresence } from '../client/js/chronik.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const match = { mode: 'single', dur: 300, result: 'win', kills: 12, wave: 7, hero: 'karl', diff: 'normal', name: 'Ritter Bob' };

beforeEach(() => resetApiCache());

test('reports are anonymous: no key and no name', () => {
  const p = buildPayload(match);
  assert.deepEqual(p, { v: 1, game: 'siege', mode: 'single', dur: 300, result: 'win', kills: 12, wave: 7, extra: { hero: 'karl', diff: 'normal' } });
});

test('sends the room Ablass factor and the wave at join for the score check', () => {
  assert.deepEqual(buildPayload({ ...match, ab: 1.35, w0: 4 }).extra, { hero: 'karl', diff: 'normal', ab: 135, w0: 4 });
  assert.equal(buildPayload({ ...match, ab: 9, w0: -2 }).extra.ab, 180);
  assert.equal(buildPayload({ ...match, ab: 0.5, w0: -2 }).extra.w0, 0);
  assert.equal(buildPayload({ ...match, ab: 0.5 }).extra.ab, 100);
});

test('old opt-in data is removed from the browser', () => {
  const s = mem({ 'puddlehold.chronik.consent': '1', 'puddlehold.chronik.key': 'k', 'puddlehold.chronik.name': 'Bob', other: 'x' });
  clearLegacy(s);
  assert.deepEqual([...s.m.keys()], ['other']);
  clearLegacy(null);
});

test('matches under 60 s are not sent', () => {
  assert.equal(buildPayload({ ...match, dur: 59.9 }), null);
  assert.ok(buildPayload({ ...match, dur: 60 }));
});

const mkFetch = (api) => {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push([url, opts]);
    return url === '/chronik.json' ? { ok: true, json: async () => ({ api }) } : { ok: true };
  };
  return { fn, calls };
};

test('nothing is sent when not on puddlehold.com or api is null', async () => {
  let f = mkFetch('https://w.example.workers.dev');
  assert.equal(await reportMatch(match, { loc: { origin: 'http://localhost:8080' }, fetchFn: f.fn }), false);
  assert.equal(f.calls.length, 0);
  resetApiCache();
  f = mkFetch(null);
  assert.equal(await reportMatch(match, { loc: { origin: 'https://puddlehold.com' }, fetchFn: f.fn }), false);
  assert.equal(f.calls.length, 1);
});

test('posts text/plain keepalive to the configured api', async () => {
  const f = mkFetch('https://w.example.workers.dev/');
  assert.equal(await reportMatch(match, { loc: { origin: 'https://puddlehold.com' }, fetchFn: f.fn }), true);
  const [url, opts] = f.calls[1];
  assert.equal(url, 'https://w.example.workers.dev/v1/match');
  assert.equal(opts.headers['Content-Type'], 'text/plain');
  assert.equal(opts.keepalive, true);
  assert.equal(JSON.parse(opts.body).game, 'siege');
});

test('fetch failures are swallowed', async () => {
  const fn = async () => { throw new Error('offline'); };
  assert.equal(await reportMatch(match, { loc: { origin: 'https://puddlehold.com' }, fetchFn: fn }), false);
});

const LOC = { loc: { origin: 'https://puddlehold.com' } };
const apiFetch = (handler) => async (url, opts) => (url === '/chronik.json' ? { ok: true, json: async () => ({ api: 'https://w.example.workers.dev' }) } : handler(url, opts));

test('a record answer reaches onRecord, anything else does not', async () => {
  let got = null;
  const fn = apiFetch(async () => ({ status: 200, json: async () => ({ score: 7000, rank: 3, token: 'a'.repeat(32) }) }));
  await reportMatch(match, { ...LOC, fetchFn: fn, onRecord: (d) => { got = d; } });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(got, { score: 7000, rank: 3, token: 'a'.repeat(32) });
  resetApiCache();
  got = null;
  await reportMatch(match, { ...LOC, fetchFn: apiFetch(async () => ({ status: 204 })), onRecord: (d) => { got = d; } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(got, null);
  resetApiCache();
  await reportMatch(match, { ...LOC, fetchFn: apiFetch(async () => ({ status: 200, json: async () => ({ rank: 'x' }) })), onRecord: (d) => { got = d; } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(got, null);
});

test('submitScore posts token and nickname and maps the answer', async () => {
  const calls = [];
  const reply = { status: 200, json: async () => ({ rank: 1, top: [{ nick: 'Bob', score: 1 }] }) };
  let fn = apiFetch(async (url, opts) => { calls.push([url, opts]); return reply; });
  const r = await submitScore('b'.repeat(32), 'Bob', { ...LOC, fetchFn: fn });
  assert.equal(r.rank, 1);
  assert.equal(calls[0][0], 'https://w.example.workers.dev/v1/score');
  assert.deepEqual(JSON.parse(calls[0][1].body), { v: 1, token: 'b'.repeat(32), nick: 'Bob' });
  resetApiCache();
  assert.deepEqual(await submitScore('t', 'Bob', { ...LOC, fetchFn: apiFetch(async () => ({ status: 422 })) }), { error: 'nick' });
  resetApiCache();
  assert.deepEqual(await submitScore('t', 'Bob', { ...LOC, fetchFn: apiFetch(async () => ({ status: 404 })) }), { error: 'expired' });
  resetApiCache();
  assert.deepEqual(await submitScore('t', 'Bob', { ...LOC, fetchFn: async () => { throw new Error('x'); } }), { error: 'network' });
  resetApiCache();
  assert.deepEqual(await submitScore('t', 'Bob', { loc: { origin: 'http://localhost' }, fetchFn: fn }), { error: 'network' });
});

// Presence heartbeat: fake timers, document and window so no real interval runs.
function presenceEnv(api = 'https://w.example.workers.dev') {
  const f = mkFetch(api);
  const timers = [];
  const win = {
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearInterval: (id) => { timers[id - 1].cleared = true; },
    addEventListener: () => {}, removeEventListener: () => {},
  };
  const doc = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
  const cryptoObj = { getRandomValues: (b) => { for (let i = 0; i < b.length; i++) b[i] = i * 7 + 1; } };
  const opts = { loc: { origin: 'https://puddlehold.com' }, fetchFn: f.fn, doc, cryptoObj, win };
  const beats = () => f.calls.filter(([u]) => u.endsWith('/v1/presence')).map(([, o]) => JSON.parse(o.body));
  return { f, timers, doc, opts, beats };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('presence beats from the menu on, switches to playing and back, says goodbye', async () => {
  resetApiCache();
  const e = presenceEnv();
  assert.equal(initPresence(e.opts), true);
  assert.equal(initPresence(e.opts), false);
  await tick(); await tick();
  assert.equal(e.beats().length, 1);
  const sid = e.beats()[0].sid;
  assert.match(sid, /^[a-f0-9]{32}$/);
  assert.deepEqual(e.beats()[0], { v: 1, game: 'siege', sid, st: 'menu' });
  assert.equal(e.timers[0].ms, HEARTBEAT_MS);
  assert.equal(startPresence(e.opts), true);
  assert.equal(startPresence(e.opts), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'siege', sid }, 'a match beats at once, without the menu mark');
  e.timers[0].fn();
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'siege', sid });
  e.doc.hidden = true; e.timers[0].fn();
  assert.equal(e.beats().length, 3, 'a hidden tab sends nothing');
  e.doc.hidden = false;
  assert.equal(stopPresence(), true);
  assert.equal(stopPresence(), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'siege', sid, st: 'menu' }, 'after the match the tab is back in the menu');
  assert.equal(e.timers.length, 1, 'one interval for the whole tab');
  assert.equal(closePresence(), true);
  assert.equal(closePresence(), false);
  assert.equal(e.timers[0].cleared, true);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'siege', sid, off: true });
  assert.equal(e.f.calls.at(-1)[1].keepalive, true);
});

test('presence is silent without an api and off puddlehold.com', async () => {
  resetApiCache();
  const e = presenceEnv(null);
  startPresence(e.opts);
  await tick(); await tick();
  stopPresence();
  closePresence();
  assert.equal(e.beats().length, 0);
  resetApiCache();
  const e2 = presenceEnv();
  initPresence({ ...e2.opts, loc: { origin: 'http://localhost:8080' } });
  await tick(); await tick();
  closePresence();
  assert.equal(e2.f.calls.length, 0);
});

test('a match ticket from the start goes out with the report, once', async () => {
  const { startMatch, reportMatch: report, resetApiCache: reset } = await import('../client/js/chronik.js');
  reset();
  const sent = [];
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    sent.push([url, opts && JSON.parse(opts.body || 'null')]);
    if (url.endsWith('/v1/match/start')) return { status: 200, json: async () => ({ mid: 'c'.repeat(32) }) };
    return { status: 204 };
  };
  const loc = { origin: 'https://puddlehold.com' };
  assert.equal(await startMatch({ loc, fetchFn }), 'c'.repeat(32));
  assert.deepEqual(sent[0][1], { v: 1, game: 'siege' });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await new Promise((r) => setTimeout(r, 10));
  const reports = sent.filter(([u]) => u.endsWith('/v1/match')).map(([, b]) => b.mid);
  assert.deepEqual(reports, ['c'.repeat(32), undefined]);
  reset();
});
