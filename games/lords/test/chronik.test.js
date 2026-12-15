import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../shared/game.js';
import { buildPayload, clearLegacy, reportMatch, resetApiCache, startPresence, stopPresence, HEARTBEAT_MS, initPresence, closePresence } from '../client/js/chronik.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const match = { mode: 'single', dur: 300, result: 'win', kills: 12, wave: null, fac: 'kingdom', diff: 'normal', name: 'Ritter Bob' };

beforeEach(() => resetApiCache());

test('reports are anonymous: no key and no name', () => {
  const p = buildPayload(match);
  assert.deepEqual(p, { v: 1, game: 'lords', mode: 'single', dur: 300, result: 'win', kills: 12, wave: null, extra: { fac: 'kingdom', diff: 'normal' } });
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
  assert.equal(JSON.parse(opts.body).game, 'lords');
});

test('fetch failures are swallowed', async () => {
  const fn = async () => { throw new Error('offline'); };
  assert.equal(await reportMatch(match, { loc: { origin: 'https://puddlehold.com' }, fetchFn: fn }), false);
});

test('snapshot exposes unit kills of the player, not building kills', () => {
  const g = new Game({ seed: 7 });
  g.addPlayer('a', 'Ann', { fac: 'kingdom' });
  g.handle('a', { t: 'ai', op: 'add', level: 'normal', fac: 'sultanate' });
  g.handle('a', { t: 'start' });
  for (let i = 0; i < 13; i++) g.advance(0.25);
  const mine = [...g.ents.values()].find((e) => e.owner === 'a' && e.kind === 'u');
  const foes = [...g.ents.values()].filter((e) => e.owner !== 'a' && e.kind === 'u' && !e.dead);
  assert.equal(g.snapshot('a').me.k, 0);
  g.damage(foes[0], 1e6, mine);
  const foeB = [...g.ents.values()].find((e) => e.owner !== 'a' && e.kind === 'b');
  g.damage(foeB, 1e6, mine);
  g.damage(mine, 1e6, foes[1]);
  assert.equal(g.snapshot('a').me.k, 1);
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
  assert.deepEqual(e.beats()[0], { v: 1, game: 'lords', sid, st: 'menu' });
  assert.equal(e.timers[0].ms, HEARTBEAT_MS);
  assert.equal(startPresence(e.opts), true);
  assert.equal(startPresence(e.opts), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'lords', sid }, 'a match beats at once, without the menu mark');
  e.timers[0].fn();
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'lords', sid });
  e.doc.hidden = true; e.timers[0].fn();
  assert.equal(e.beats().length, 3, 'a hidden tab sends nothing');
  e.doc.hidden = false;
  assert.equal(stopPresence(), true);
  assert.equal(stopPresence(), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'lords', sid, st: 'menu' }, 'after the match the tab is back in the menu');
  assert.equal(e.timers.length, 1, 'one interval for the whole tab');
  assert.equal(closePresence(), true);
  assert.equal(closePresence(), false);
  assert.equal(e.timers[0].cleared, true);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'lords', sid, off: true });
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

test('onRecord fires only for a 200 answer with token and rank', async () => {
  const loc = { origin: 'https://puddlehold.com' };
  const run = async (matchRes) => {
    resetApiCache();
    const fetchFn = async (url) => (url === '/chronik.json' ? { ok: true, json: async () => ({ api: 'https://chronik.example' }) } : matchRes);
    const got = [];
    await reportMatch({ ...match, dur: 700 }, { loc, fetchFn, onRecord: (d) => got.push(d) });
    await new Promise((r) => setTimeout(r, 10));
    return got;
  };
  const tok = 'a'.repeat(32);
  assert.deepEqual(await run({ status: 200, json: async () => ({ score: 5, rank: 3, token: tok }) }), [{ score: 5, rank: 3, token: tok }]);
  assert.deepEqual(await run({ status: 204 }), []);
  assert.deepEqual(await run({ status: 200, json: async () => { throw new Error('bad json'); } }), []);
  assert.deepEqual(await run({ status: 200, json: async () => ({ rank: 3 }) }), []);
  assert.deepEqual(await run({ status: 200, json: async () => ({ token: tok, rank: 'x' }) }), []);
  assert.equal(await reportMatch({ ...match, dur: 700 }, { loc, fetchFn: async (u) => (u === '/chronik.json' ? { ok: true, json: async () => ({ api: 'https://chronik.example' }) } : { status: 204 }) }), true);
});

test('submitScore maps worker status to result', async () => {
  const { submitScore } = await import('../client/js/chronik.js');
  const loc = { origin: 'https://puddlehold.com' };
  const sent = [];
  const mk = (res) => async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    sent.push([url, JSON.parse(opts.body)]);
    if (res instanceof Error) throw res;
    return res;
  };
  const go = async (res) => { resetApiCache(); return submitScore('t'.repeat(32), 'Hans', { loc, fetchFn: mk(res) }); };
  assert.deepEqual(await go({ status: 200, json: async () => ({ rank: 2, top: [] }) }), { rank: 2, top: [] });
  assert.deepEqual(sent[0], ['https://chronik.example/v1/score', { v: 1, token: 't'.repeat(32), nick: 'Hans' }]);
  assert.deepEqual(await go({ status: 422 }), { error: 'nick' });
  assert.deepEqual(await go({ status: 404 }), { error: 'expired' });
  assert.deepEqual(await go({ status: 500 }), { error: 'network' });
  assert.deepEqual(await go(new Error('offline')), { error: 'network' });
  assert.deepEqual(await go({ status: 200, json: async () => { throw new Error('x'); } }), { error: 'network' });
  assert.deepEqual(await submitScore('t', 'Hans', { loc: { origin: 'http://localhost' }, fetchFn: mk({ status: 200 }) }), { error: 'network' });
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
  assert.deepEqual(sent[0][1], { v: 1, game: 'lords' });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await new Promise((r) => setTimeout(r, 10));
  const reports = sent.filter(([u]) => u.endsWith('/v1/match')).map(([, b]) => b.mid);
  assert.deepEqual(reports, ['c'.repeat(32), undefined]);
  reset();
});

test('a rejoin carries the match ticket over to the final report; junk ids are dropped', async () => {
  const { startMatch, pendingMatch, resumeMatch, reportMatch: report, resetApiCache: reset } = await import('../client/js/chronik.js');
  reset();
  const sent = [];
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    sent.push([url, opts && JSON.parse(opts.body || 'null')]);
    if (url.endsWith('/v1/match/start')) return { status: 200, json: async () => ({ mid: 'd'.repeat(32) }) };
    return { status: 204 };
  };
  const loc = { origin: 'https://puddlehold.com' };
  startMatch({ loc, fetchFn });
  // before the reload: the id goes into the rejoin ticket
  const mid = await pendingMatch();
  assert.equal(mid, 'd'.repeat(32));
  // after the reload the module starts empty; the rejoin restores the id instead of a new ticket
  resumeMatch(mid);
  await report({ dur: 300, result: 'win', kills: 5, wave: null }, { loc, fetchFn });
  resumeMatch('not-a-ticket');
  assert.equal(await pendingMatch(), null);
  await report({ dur: 300, result: 'win', kills: 5, wave: null }, { loc, fetchFn });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent.filter(([u]) => u.endsWith('/v1/match/start')).length, 1);
  assert.deepEqual(sent.filter(([u]) => u.endsWith('/v1/match')).map(([, b]) => b.mid), ['d'.repeat(32), undefined]);
  reset();
});
