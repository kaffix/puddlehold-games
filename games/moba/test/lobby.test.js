// Puddlehold lobby (draft C): room announcements carry the mode, the host keeps the chosen seats,
// and ?new= / ?play= from puddlehold.com reach the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if ((spec === '../shared/game.js' || spec === '../shared/save.js') && ctx.parentURL?.endsWith('/client/js/p2p.js')) spec = new URL('../../shared/' + spec.slice(10), ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);

const { resetApiCache } = await import('../client/js/chronik.js');
const { createRoomAnnouncer } = await import('../client/js/roomlist.js');
const { humanSeats } = await import('../client/js/p2p.js');
const { readHandover, GAMES } = await import('../client/vendor/puddlehold-lobby/lobby.js');

const loc = { origin: 'https://puddlehold.com' };
const API = 'https://chronik.example';
const cryptoObj = { getRandomValues: (b) => b.fill(7) };
const tickle = () => new Promise((r) => setTimeout(r, 0));

function mkFetch() {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (url === '/chronik.json') return { ok: true, json: async () => ({ api: API }) };
    return { ok: true, status: 204 };
  };
  return { fetchFn, posts: () => calls.filter((c) => c.url === `${API}/v1/room`).map((c) => c.body) };
}

test('the room announcement carries the lobby mode and the chosen seats', async () => {
  resetApiCache();
  const { fetchFn, posts } = mkFetch();
  const a = createRoomAnnouncer('pfuetze-1234', { loc, fetchFn, cryptoObj, max: 4, mode: 'team' });
  await tickle(); await tickle();
  assert.ok(a.tick(0, { n: 6, run: false }));
  assert.equal(posts()[0].mode, 'team');
  assert.equal(posts()[0].max, 4);
  assert.equal(posts()[0].n, 4);
});

test('a malformed mode is left out instead of being refused by the worker', async () => {
  resetApiCache();
  const { fetchFn, posts } = mkFetch();
  const a = createRoomAnnouncer('pfuetze-1234', { loc, fetchFn, cryptoObj, mode: '<Team>' });
  await tickle(); await tickle();
  a.tick(0, { n: 1, run: false });
  assert.ok(!('mode' in posts()[0]));
});

test('human seats: 2..8 as chosen, everything else means all eight', () => {
  assert.equal(humanSeats(2), 2);
  assert.equal(humanSeats(6), 6);
  assert.equal(humanSeats(8), 8);
  for (const bad of [0, 1, 9, 3.5, '4', undefined, null]) assert.equal(humanSeats(bad), 8);
});

test('the shared lobby knows the Schlammschlacht modes the game handles', () => {
  const modes = GAMES.dotp.modes;
  const team = modes.find((m) => m.id === 'team');
  const bots = modes.find((m) => m.id === 'bots');
  assert.ok(team && team.mp && team.max === 8);
  assert.ok(bots && !bots.mp);
  assert.equal(GAMES.dotp.path, '/moba/');
});

test('?new=team and ?play=bots hand over to the game', () => {
  const store = new Map();
  const ss = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  ss.setItem('puddlehold.create', JSON.stringify({ game: 'dotp', title: 'Matschburg', pw: 'x', max: 4, t: Date.now() }));
  assert.deepEqual(readHandover('dotp', { search: '?new=team' }, ss), { kind: 'create', mode: 'team', title: 'Matschburg', pw: 'x', max: 4 });
  assert.deepEqual(readHandover('dotp', { search: '?play=bots' }, ss), { kind: 'solo', mode: 'bots' });
  assert.equal(readHandover('dotp', { search: '' }, ss), null);
});
