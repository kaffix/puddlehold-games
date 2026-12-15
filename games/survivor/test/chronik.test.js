import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, reportMatch, submitScore, resetApiCache, initPresence, startPresence, stopPresence, closePresence, HEARTBEAT_MS } from '../client/js/chronik.js';

test('chronik payload: survivor totals, nothing below a minute, no name', () => {
  assert.equal(buildPayload({ dur: 59, result: 'loss', kills: 3 }), null);
  const b = buildPayload({ mode: 'multi', dur: 125.7, result: 'win', kills: 40.2, hero: 'robin', name: 'Anna' });
  assert.deepEqual(b, { v: 1, game: 'survivor', mode: 'multi', dur: 125, result: 'win', kills: 40, wave: null, extra: { hero: 'robin' } });
});

test('chronik reports only on puddlehold.com', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push([url, opts]); return { ok: true, json: async () => ({ api: 'https://chronik.example' }) }; };
  assert.equal(await reportMatch({ dur: 100, result: 'loss', kills: 1 }, { loc: { origin: 'http://localhost:8080' }, fetchFn }), false);
  assert.equal(calls.length, 0);
  assert.equal(await reportMatch({ dur: 100, result: 'loss', kills: 1 }, { loc: { origin: 'https://puddlehold.com' }, fetchFn }), true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.at(-1)[0], 'https://chronik.example/v1/match');
  assert.equal(JSON.parse(calls.at(-1)[1].body).game, 'survivor');
});

test('the player name rides along only for the site\'s service worker (offline outbox)', async () => {
  const bodies = [];
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    bodies.push(JSON.parse(opts.body));
    return { ok: true, status: 204 };
  };
  const loc = { origin: 'https://puddlehold.com' };
  const night = { dur: 100, result: 'loss', kills: 1 };
  resetApiCache();
  await reportMatch(night, { loc, fetchFn, nick: 'Hans', sw: { controller: {} } });
  await reportMatch(night, { loc, fetchFn, nick: 'Hans', sw: { controller: null } });
  await reportMatch(night, { loc, fetchFn, nick: 'Hans', sw: undefined });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(bodies.map((b) => b.nick), ['Hans', undefined, undefined]);
});

test('a top-ten night hands its token on, and is named with the given name', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push([url, opts && JSON.parse(opts.body || 'null')]);
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    if (url.endsWith('/v1/match')) return { status: 200, json: async () => ({ score: 9000, rank: 3, token: 'a'.repeat(32) }) };
    if (url.endsWith('/v1/score')) return opts && JSON.parse(opts.body).nick === 'Hans' ? { status: 200, json: async () => ({ rank: 3, top: [] }) } : { status: 422 };
    return { status: 404 };
  };
  const loc = { origin: 'https://puddlehold.com' };
  let got = null;
  await reportMatch({ dur: 700, result: 'loss', kills: 500, wave: 2 }, { loc, fetchFn, onRecord: (d) => { got = d; } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.find((c) => c[0].endsWith('/v1/match'))[1].wave, 2, 'bosses beaten travel as wave');
  assert.equal(got.rank, 3);
  assert.deepEqual(await submitScore(got.token, 'Hans', { loc, fetchFn }), { rank: 3, top: [] });
  assert.deepEqual(await submitScore(got.token, 'x', { loc, fetchFn }), { error: 'nick' });
  assert.deepEqual(calls.at(-1)[1], { v: 1, token: 'a'.repeat(32), nick: 'x' });
});

const mkFetch = (api) => {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push([url, opts]);
    return url === '/chronik.json' ? { ok: true, json: async () => ({ api }) } : { ok: true };
  };
  return { fn, calls };
};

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
  assert.deepEqual(e.beats()[0], { v: 1, game: 'survivor', sid, st: 'menu' });
  assert.equal(e.timers[0].ms, HEARTBEAT_MS);
  assert.equal(startPresence(e.opts), true);
  assert.equal(startPresence(e.opts), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'survivor', sid }, 'a match beats at once, without the menu mark');
  e.timers[0].fn();
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'survivor', sid });
  e.doc.hidden = true; e.timers[0].fn();
  assert.equal(e.beats().length, 3, 'a hidden tab sends nothing');
  e.doc.hidden = false;
  assert.equal(stopPresence(), true);
  assert.equal(stopPresence(), false);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'survivor', sid, st: 'menu' }, 'after the match the tab is back in the menu');
  assert.equal(e.timers.length, 1, 'one interval for the whole tab');
  assert.equal(closePresence(), true);
  assert.equal(closePresence(), false);
  assert.equal(e.timers[0].cleared, true);
  assert.deepEqual(e.beats().at(-1), { v: 1, game: 'survivor', sid, off: true });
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
  assert.deepEqual(sent[0][1], { v: 1, game: 'survivor' });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await report({ dur: 300, result: 'loss', kills: 5, wave: 1 }, { loc, fetchFn });
  await new Promise((r) => setTimeout(r, 10));
  const reports = sent.filter(([u]) => u.endsWith('/v1/match')).map(([, b]) => b.mid);
  assert.deepEqual(reports, ['c'.repeat(32), undefined]);
  reset();
});

// SV-31: a report that fails is sent once more, then the player is told.
const liveEnv = (matchAnswers) => {
  const sent = [];
  const answers = [...matchAnswers];
  const fetchFn = async (url, opts) => {
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: 'https://chronik.example' }) };
    sent.push([url, opts && JSON.parse(opts.body || 'null')]);
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a;
  };
  return { sent, fetchFn, loc: { origin: 'https://puddlehold.com' } };
};
const night = { dur: 300, result: 'loss', kills: 5, wave: 1 };
const settle = () => new Promise((r) => setTimeout(r, 30));

test('a failed report is retried once and then succeeds without a note', async () => {
  resetApiCache();
  const e = liveEnv([new Error('offline'), { status: 200, ok: true, json: async () => ({}) }]);
  const waits = [];
  let failed = 0;
  assert.equal(await reportMatch(night, { ...e, onFail: () => { failed++; }, retryMs: 1234, wait: async (ms) => { waits.push(ms); } }), true);
  await settle();
  assert.deepEqual(waits, [1234]);
  assert.equal(e.sent.filter(([u]) => u.endsWith('/v1/match')).length, 2);
  assert.equal(failed, 0);
  resetApiCache();
});

test('a report that fails twice calls onFail once and stops', async () => {
  resetApiCache();
  const e = liveEnv([{ status: 503 }, { status: 500 }, { status: 200 }]);
  let failed = 0;
  await reportMatch(night, { ...e, onFail: () => { failed++; }, retryMs: 1, wait: async () => {} });
  await settle();
  assert.equal(e.sent.length, 2, 'exactly one retry');
  assert.equal(failed, 1);
  resetApiCache();
});

test('a retry keeps the match ticket and a high score answer of the retry still arrives', async () => {
  resetApiCache();
  const { startMatch } = await import('../client/js/chronik.js');
  const mid = 'd'.repeat(32);
  const e = liveEnv([{ status: 200, json: async () => ({ mid }) }, { status: 502 }, { status: 200, json: async () => ({ score: 5, rank: 2, token: 'b'.repeat(32) }) }]);
  await startMatch(e);
  let got = null;
  await reportMatch(night, { ...e, onRecord: (d) => { got = d; }, retryMs: 1, wait: async () => {} });
  await settle();
  const reports = e.sent.filter(([u]) => u.endsWith('/v1/match')).map(([, b]) => b.mid);
  assert.deepEqual(reports, [mid, mid]);
  assert.equal(got?.rank, 2);
  resetApiCache();
});

test('an unreachable Chronik address on puddlehold.com counts as a failed report', async () => {
  resetApiCache();
  let failed = 0;
  const fetchFn = async () => { throw new Error('offline'); };
  await reportMatch(night, { loc: { origin: 'https://puddlehold.com' }, fetchFn, onFail: () => { failed++; }, retryMs: 1, wait: async () => {} });
  await settle();
  assert.equal(failed, 1);
  resetApiCache();
});

test('off puddlehold.com and below a minute nothing is retried and nobody is told', async () => {
  resetApiCache();
  let failed = 0;
  const fetchFn = async () => { throw new Error('offline'); };
  const opts = { fetchFn, onFail: () => { failed++; }, retryMs: 1, wait: async () => {} };
  assert.equal(await reportMatch(night, { ...opts, loc: { origin: 'http://localhost:8080' } }), false);
  assert.equal(await reportMatch({ ...night, dur: 30 }, { ...opts, loc: { origin: 'https://puddlehold.com' } }), false);
  await settle();
  assert.equal(failed, 0);
  resetApiCache();
});
