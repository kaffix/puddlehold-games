import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { scoreOf, nickOk, purge, validate, TOP_N } from '../src/index.js';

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
const req = (path, body, ip = `10.1.0.${++ipCounter % 250}`) =>
  new Request(`https://x.workers.dev${path}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://puddlehold.com', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });

// Reports carry a match ticket as old as the match, as the games send them; a test that wants
// to check the ticket itself passes its own `mid` (or `mid: null` for none).
function withTicket(env, path, body) {
  if (path !== '/v1/match' || !body || typeof body !== 'object' || 'mid' in body || !env.DB.raw) return body;
  const mid = Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32);
  const age = (Number.isInteger(body.dur) ? body.dur : 0) + 1;
  env.DB.raw.prepare('INSERT INTO tickets (id, game, ts) VALUES (?, ?, ?)').run(mid, String(body.game), Math.floor(Date.now() / 1000) - age);
  return { ...body, mid };
}
const post = async (env, path, body) => {
  const r = await worker.fetch(req(path, withTicket(env, path, body)), env);
  return { status: r.status, body: r.status === 200 || r.status === 404 || r.status === 422 ? await r.json() : null };
};
const get = async (env, path) => {
  const r = await worker.fetch(new Request(`https://x.workers.dev${path}`, { headers: { Origin: 'https://puddlehold.com' } }), env);
  return { status: r.status, body: await r.json() };
};

test('siege matches outside wave timing or kill rate still count, but get no place', () => {
  const r = { game: 'siege', result: 'win', kills: 100, wave: 10, dur: 600, diff: 'normal' };
  assert.ok(validate({ ...base, wave: 22, kills: 4801 }), 'still a valid chronicle report');
  assert.equal(scoreOf({ ...r, wave: 22 }), null, 'wave 22 needs more than 600 s');
  assert.ok(scoreOf({ ...r, wave: 21 }));
  assert.equal(scoreOf({ ...r, kills: 4801 }), null, 'more than 8 kills a second');
  assert.ok(scoreOf({ ...r, kills: 4800 }));
});

test('score comes from the validated match only', () => {
  const r = { game: 'siege', result: 'win', kills: 100, wave: 10, dur: 1200, diff: 'normal' };
  assert.equal(scoreOf(r), 100 * 5 + 10 * 200 + 30000 + 2400 * 5);
  assert.equal(scoreOf({ ...r, result: 'loss', diff: 'hard' }), Math.round(2500 * 1.5));
  assert.equal(scoreOf({ ...r, diff: 'easy' }), Math.round(44500 * 0.5));
  assert.equal(scoreOf({ ...r, result: 'quit' }), null);
  assert.equal(scoreOf({ ...r, game: 'maze' }), null);
});

test('siege: a win beats any defeat on the same level, the sins multiply (E-12)', () => {
  const loss = { game: 'siege', result: 'loss', kills: 1171, wave: 60, dur: 1811, diff: 'normal' };
  const win = { game: 'siege', result: 'win', kills: 400, wave: 30, dur: 2400, diff: 'normal' };
  // the old formula ranked this defeat (23,710) above this win (15,000)
  assert.ok(scoreOf(win) > scoreOf(loss));
  // sitting out the night: waves beyond 60 and kills beyond 2000 add nothing
  const marathon = { ...loss, kills: 3565, wave: 112, dur: 10000 };
  assert.equal(scoreOf(marathon), 2000 * 5 + 60 * 200);
  assert.ok(scoreOf({ ...win, dur: 3600 }) > scoreOf(marathon));
  assert.equal(scoreOf({ ...win, ab: 180 }), Math.round(scoreOf(win) * 1.8));
  assert.equal(scoreOf({ ...win, ab: null }), scoreOf(win));
  assert.equal(scoreOf({ ...win, dur: 599, wave: 19 }), null, 'Sir Trotzdem does not fall within ten minutes');
});

test('siege: a late joiner counts from the wave it came in at, without the pace bonus', () => {
  const late = { game: 'siege', result: 'loss', kills: 300, wave: 50, w0: 30, dur: 610, diff: 'normal' };
  assert.equal(scoreOf({ ...late, w0: null }), null, 'room waves do not fit the own time');
  assert.equal(scoreOf(late), 300 * 5 + 20 * 200);
  assert.equal(scoreOf({ ...late, result: 'win' }), 300 * 5 + 20 * 200 + 30000);
  assert.equal(scoreOf({ ...late, w0: 99 }), 300 * 5, 'a join wave past the end counts nothing');
  assert.equal(validate({ ...base, extra: { w0: 12, ab: 135 } }).w0, 12);
  assert.equal(validate({ ...base, extra: { w0: -1, ab: 999 } }).ab, null);
});

test('nicknames: 3-10 chars, no edge spaces, offensive words refused', () => {
  assert.ok(nickOk('Bob'));
  assert.ok(nickOk('Ritter_Ö9'));
  assert.ok(nickOk('Max Muster'));
  assert.equal(nickOk('Bo'), false);
  assert.equal(nickOk('Elfzeichen!'), false);
  assert.equal(nickOk(' Bob'), false);
  assert.equal(nickOk('Bob<b>'), false);
  assert.equal(nickOk('H1tler'), false);
  assert.equal(nickOk('Na$i'), false);
  assert.equal(nickOk(42), false);
  // Separators, joined words, other scripts, full-width and symbols do not slip through.
  for (const bad of ['hit-ler', 'hit ler', 'Na zi', 'N-a-z-i', 'n-igger', 'f u c k', 'siegheil', 'SiegHeil88', 'nаzi', 'ｎａｚｉ', '𝓷𝓪𝔃𝓲', 'Аdolf', '卐卐卐', 'Heil_88', 'x1488x', 'KKK_Bob']) {
    assert.equal(nickOk(bad), false, bad);
  }
  for (const bad of ['auschwitz', 'Holocaust1', 'nsdap', 'Wichser', 'schlampe', 'spast_x', 'shithead', 'Zigeuner']) assert.equal(nickOk(bad), false, bad);
  assert.ok(nickOk('Héloïse'));
  assert.ok(nickOk('Müller-7'));
});

test('a qualifying match gets a token; the nickname names it and the list is public', async () => {
  const env = { DB: fakeD1() };
  const m = await post(env, '/v1/match', base);
  assert.equal(m.status, 200);
  assert.equal(m.body.rank, 1);
  assert.match(m.body.token, /^[a-f0-9]{32}$/);
  assert.equal(m.body.score, 120 * 5 + 12 * 200 + 30000 + 3000 * 5);
  // Nothing shows until the player names the entry.
  assert.deepEqual((await get(env, '/v1/scores?game=siege')).body.top, []);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'xx' })).status, 422);
  assert.equal((await post(env, '/v1/score', { v: 1, token: 'f'.repeat(32), nick: 'Robin' })).status, 404);
  const s = await post(env, '/v1/score', { v: 1, token: m.body.token, nick: ' Robin ' });
  assert.equal(s.status, 200);
  assert.equal(s.body.rank, 1);
  assert.equal(s.body.top[0].nick, 'Robin');
  assert.equal(s.body.top[0].score, m.body.score);
  // The token works once.
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Again' })).status, 404);
  assert.equal(env.DB.raw.prepare('SELECT token, exp FROM scores').get().token, null);
  assert.equal((await get(env, '/v1/scores?game=chess')).status, 404);
});

test('only a score that beats the list qualifies', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < TOP_N; i++) {
    const m = await post(env, '/v1/match', { ...base, kills: 1000 + i });
    assert.equal(m.status, 200);
    await post(env, '/v1/score', { v: 1, token: m.body.token, nick: `Spieler${i}` });
  }
  const list = (await get(env, '/v1/scores')).body.top;
  assert.equal(list.length, TOP_N);
  assert.equal(list[0].nick, `Spieler${TOP_N - 1}`);
  // Equal to the last place: not better, no token.
  assert.equal((await post(env, '/v1/match', { ...base, kills: 1000 })).status, 204);
  assert.equal((await post(env, '/v1/match', { ...base, result: 'loss' })).status, 204);
  assert.equal((await post(env, '/v1/match', { ...base, game: 'maze' })).status, 204);
  const better = await post(env, '/v1/match', { ...base, kills: 1001 });
  assert.equal(better.status, 200);
  assert.equal(better.body.rank, TOP_N);
  const s = await post(env, '/v1/score', { v: 1, token: better.body.token, nick: 'Neu' });
  assert.equal(s.body.rank, TOP_N);
  assert.equal(s.body.top[TOP_N - 1].nick, 'Neu');
  assert.equal(s.body.top.length, TOP_N);
});

test('purge drops unnamed rows after expiry and keeps only the best rows', async () => {
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000);
  const m = await post(env, '/v1/match', base);
  await purge(env, now + 60);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 1, 'still pending');
  await purge(env, now + 1000);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores').get().n, 0);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Robin' })).status, 404);
  // 105 names (one name keeps one row since QUE-18, see the test further down)
  for (let i = 0; i < 105; i++) env.DB.raw.prepare("INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (?, 'siege', ?, 1, 60, 'win', ?)").run(i, i, `n${i}`);
  await purge(env, now);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n, MIN(score) AS lo FROM scores').get().lo, 5);
});

test('score endpoint needs a game origin and a sane body', async () => {
  const env = { DB: fakeD1() };
  const r = await worker.fetch(new Request('https://x.workers.dev/v1/score', { method: 'POST', body: '{}' }), env);
  assert.equal(r.status, 403);
  assert.equal((await post(env, '/v1/score', { v: 1, token: 'nope', nick: 'Robin' })).status, 400);
});

test('survivor: score like the game, bosses on their minutes, implausible nights get no place', () => {
  const r = { game: 'survivor', result: 'loss', kills: 900, wave: 2, dur: 700 };
  assert.equal(scoreOf(r), 900 * 5 + 700 * 10 + 2 * 2000);
  assert.equal(scoreOf({ ...r, result: 'win', wave: 4, dur: 1250 }), 900 * 5 + 1200 * 10 + 4 * 2000 + 10000, 'time counts up to minute 20');
  assert.equal(scoreOf({ ...r, wave: 3 }), null, 'the third boss comes at minute 15');
  assert.equal(scoreOf({ ...r, result: 'win', wave: 4, dur: 1100 }), null, 'no dawn before minute 20');
  assert.equal(scoreOf({ ...r, result: 'win', wave: 3, dur: 1250 }), null, 'a win means the last boss fell');
  assert.notEqual(scoreOf({ ...r, kills: 700 * 10 }), null, 'up to 10 kills a second');
  assert.equal(scoreOf({ ...r, kills: 700 * 10 + 1 }), null, 'more than 10 kills a second');
  assert.equal(scoreOf({ ...r, dur: 3601, wave: 4 }), null);
});

test('survivor: fast boss kills earn a tempo bonus, implausible fight times none', () => {
  const r = { game: 'survivor', result: 'win', kills: 900, wave: 4, dur: 1260 };
  const base = scoreOf(r);
  // 3000 * (1 - t / zero) per boss, zero at 120 / 180 / 240 / 360 s
  assert.equal(scoreOf({ ...r, bt: [60, 90, 120, 60] }), base + 1500 + 1500 + 1500 + 2500);
  assert.equal(scoreOf({ ...r, bt: [200, 300, 400, 500] }), base, 'slow fights earn nothing');
  assert.equal(scoreOf({ ...r, bt: [60, 90, 120, 0] }), base, 'beaten bosses must match the count');
  assert.equal(scoreOf({ ...r, bt: [60, 90, 120, 63] }), base, 'the last fight must fit in the night');
  const loss = { game: 'survivor', result: 'loss', kills: 900, wave: 1, dur: 700 };
  assert.equal(scoreOf({ ...loss, bt: [30, 0, 0, 0] }), scoreOf(loss) + 2250);
});

test('a survivor report keeps clean boss times only', () => {
  const m = { v: 1, game: 'survivor', mode: 'single', dur: 700, result: 'loss', kills: 900, wave: 1 };
  assert.deepEqual(validate({ ...m, extra: { bt: [30, 0, 0, 0] } }).bt, [30, 0, 0, 0]);
  assert.equal(validate({ ...m, extra: { bt: [30, 'x'] } }).bt, null);
  assert.equal(validate({ ...m, extra: { bt: [1, 2, 3, 4, 5] } }).bt, null);
  assert.equal(validate(m).bt, null);
});

test('a survivor night that beats the list is named and listed with its length', async () => {
  const env = { DB: fakeD1() };
  const m = await post(env, '/v1/match', { v: 1, game: 'survivor', mode: 'multi', dur: 650, result: 'loss', kills: 800, wave: 2, extra: { hero: 'barde' } });
  assert.equal(m.status, 200);
  assert.equal(m.body.score, 800 * 5 + 650 * 10 + 4000);
  const s = await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Hans' });
  assert.equal(s.status, 200);
  assert.equal(s.body.rank, 1);
  const top = (await get(env, '/v1/scores?game=survivor')).body.top;
  assert.equal(top.length, 1);
  assert.equal(top[0].nick, 'Hans');
  assert.equal(top[0].dur, 650);
  assert.equal(top[0].wave, 2);
});

test('maze: waves count most, a win needs all 30 and counts lives and pace, implausible runs get no place', () => {
  const r = { game: 'maze', mode: 'single', result: 'loss', kills: 300, wave: 18, dur: 900 };
  assert.equal(scoreOf(r), 18 * 1000 + 300 * 10);
  const win = { ...r, result: 'win', wave: 30, dur: 1500, kills: 436 };
  assert.equal(scoreOf(win), 30 * 1000 + 4360 + 10000 + 900 * 5);
  assert.equal(scoreOf({ ...win, lives: 20 }), scoreOf(win) + 20 * 500, 'no more ceiling at 44,360');
  assert.equal(scoreOf({ ...r, result: 'win', wave: 29 }), null, 'a win means all 30 waves');
  assert.equal(scoreOf({ ...r, wave: 18, dur: 80 }), null, 'waves faster than 5 s each');
  assert.equal(scoreOf({ ...r, kills: 9001 }), null);
  assert.equal(scoreOf({ ...r, result: 'quit' }), null);
  assert.equal(scoreOf({ ...r, mode: 'multi' }), null, 'rooms rank nowhere');
});

test('zaunwacht: 15 waves in a list of their own; other variants count in the chronicle only (E-03)', async () => {
  const z = { game: 'maze', mode: 'single', result: 'win', kills: 180, wave: 15, dur: 400, var: 'zaun', lives: 16 };
  assert.equal(scoreOf(z), 15 * 1000 + 1800 + 10000 + 16 * 500 + 500 * 5);
  assert.equal(scoreOf({ ...z, wave: 16 }), null, 'Zaunwacht has 15 waves');
  assert.equal(scoreOf({ ...z, dur: 100, wave: 15 }), null, 'no win within two minutes');
  assert.equal(scoreOf({ ...z, var: 'custom' }), null, 'unranked variant');
  assert.equal(scoreOf({ ...z, var: 'custom', wave: 30, dur: 900 }, true) > 0, true, 'a daily run ranks whatever its variant');
  const env = { DB: fakeD1() };
  const run = { v: 1, game: 'maze', mode: 'single', dur: 400, result: 'win', kills: 180, wave: 15, extra: { hero: 'koch', var: 'zaun', lives: 16 } };
  const m = await post(env, '/v1/match', run);
  assert.equal(m.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Zauni' })).status, 200);
  assert.deepEqual((await get(env, '/v1/scores?game=maze-zaun')).body.top.map((x) => x.nick), ['Zauni']);
  assert.equal((await get(env, '/v1/scores?game=maze')).body.top.length, 0, 'not in the classic list');
  assert.equal((await post(env, '/v1/match', { ...run, extra: { var: 'custom' } })).status, 204);
  assert.equal((await post(env, '/v1/match', { ...run, mode: 'multi' })).status, 204);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM matches WHERE game = 'maze'").get().n, 3, 'all three count in the chronicle');
});

test('the daily maze ranks in a list of its own for today (ZAU-29)', async () => {
  const { utcDay } = await import('../src/index.js');
  const env = { DB: fakeD1() };
  const day = utcDay(Math.floor(Date.now() / 1000) - 901);
  const run = { v: 1, game: 'maze', mode: 'single', dur: 900, result: 'loss', kills: 300, wave: 18, extra: { hero: 'ritter', daily: day, var: 'custom' } };
  const a = await post(env, '/v1/match', run);
  assert.equal(a.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: a.body.token, nick: 'Tagesheld' })).status, 200);
  assert.deepEqual((await get(env, `/v1/scores?game=maze&day=${day}`)).body.top.map((r) => r.nick), ['Tagesheld']);
  assert.equal((await get(env, '/v1/scores?game=maze')).body.top.length, 0, 'not in the all-time list');
  // an old day does not fall back to the classic list with its variants
  assert.equal((await post(env, '/v1/match', { ...run, extra: { daily: '20200101', var: 'custom' } })).status, 204);
});

test('lords: own kills plus a win bonus that grows with speed, times the AI level', () => {
  const r = { game: 'lords', result: 'win', kills: 120, dur: 1200, diff: 'normal' };
  assert.equal(scoreOf(r), 120 * 40 + 10000 + 600 * 3);
  assert.equal(scoreOf({ ...r, diff: 'hard' }), Math.round((4800 + 10000 + 1800) * 1.5));
  assert.equal(scoreOf({ ...r, dur: 3000 }), 4800 + 10000, 'no speed bonus after 30 minutes');
  assert.equal(scoreOf({ ...r, result: 'loss' }), 4800);
  assert.equal(scoreOf({ ...r, kills: 400, dur: 3000, result: 'loss' }), 150 * 40, 'kills count up to 150');
  assert.equal(scoreOf({ ...r, dur: 230, kills: 10 }), null, 'no win within four minutes');
  assert.equal(scoreOf({ ...r, kills: 1201 }), null, 'more than one kill a second');
  // QUE-17: a fast win without fighting was worth 21,060 points
  assert.equal(scoreOf({ ...r, kills: 0, dur: 300 }), 0);
  assert.equal(scoreOf({ ...r, kills: 9, dur: 300 }), 360);
});

test('maze and lords lists are served and named', async () => {
  const env = { DB: fakeD1() };
  const m = await post(env, '/v1/match', { v: 1, game: 'maze', mode: 'single', dur: 900, result: 'loss', kills: 300, wave: 18, extra: { hero: 'zauberer' } });
  assert.equal(m.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Hans' })).status, 200);
  assert.equal((await get(env, '/v1/scores?game=maze')).body.top[0].wave, 18);
  const l = await post(env, '/v1/match', { v: 1, game: 'lords', mode: 'single', dur: 1200, result: 'win', kills: 120, extra: { fac: 'kingdom', diff: 'hard' } });
  assert.equal(l.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: l.body.token, nick: 'Hans' })).status, 200);
  const top = (await get(env, '/v1/scores?game=lords')).body.top;
  assert.equal(top[0].nick, 'Hans');
  assert.equal(top[0].diff, 'hard');
});

test('dotp: hero kills and last hits plus a win bonus that grows with speed, times the bot level', () => {
  const r = { game: 'dotp', result: 'win', kills: 12, wave: 150, dur: 1500, diff: 'normal' };
  assert.equal(scoreOf(r), 12 * 300 + 150 * 30 + 6000 + 300 * 3);
  assert.equal(scoreOf({ ...r, diff: 'hard' }), Math.round((3600 + 4500 + 6000 + 900) * 1.5));
  assert.equal(scoreOf({ ...r, result: 'loss' }), 3600 + 4500);
  assert.equal(scoreOf({ ...r, dur: 3000 }), 3600 + 4500 + 6000, 'no speed bonus after 30 minutes');
  assert.equal(scoreOf({ ...r, dur: 470, kills: 2, wave: 40 }), null, 'no win within eight minutes');
  assert.equal(scoreOf({ ...r, kills: 76 }), null, 'more than three hero kills a minute');
  assert.equal(scoreOf({ ...r, wave: 301 }), null, 'more than twelve last hits a minute');
  assert.equal(scoreOf({ ...r, result: 'quit' }), null);
});

test('dotp: letting the bots win earns nothing, fed kills count up to 1.5 a minute (QUE-17, SCH-39)', () => {
  const r = { game: 'dotp', result: 'win', kills: 0, wave: 0, dur: 600, diff: 'normal' };
  assert.equal(scoreOf(r), 0, 'the old formula gave 18,368 for a win without doing anything');
  assert.equal(scoreOf({ ...r, wave: 30 }), 30 * 30 + 6000 + 1200 * 3, 'thirty last hits are a part in it');
  assert.equal(scoreOf({ ...r, kills: 30, result: 'loss' }), 15 * 300, 'kills beyond 1.5 a minute add nothing');
});

test('dotp list is served and named', async () => {
  const env = { DB: fakeD1() };
  const m = await post(env, '/v1/match', { v: 1, game: 'dotp', mode: 'multi', dur: 1500, result: 'win', kills: 12, wave: 150, extra: { hero: 'jeanne', diff: 'normal' } });
  assert.equal(m.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Hans' })).status, 200);
  const top = (await get(env, '/v1/scores?game=dotp')).body.top;
  assert.equal(top[0].nick, 'Hans');
  assert.equal(top[0].wave, 150);
  assert.equal(top[0].hero, 'jeanne');
});

test('stored offensive nicknames show a stand-in at once and are renamed by the nightly purge', async () => {
  const env = { DB: fakeD1() };
  const ins = env.DB.raw.prepare("INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (1, 'dotp', ?, 1, 60, 'win', ?)");
  ins.run(900, 'Kurwa');
  ins.run(800, 'Robin');
  const { body } = await get(env, '/v1/scores?game=dotp');
  assert.notEqual(body.top[0].nick, 'Kurwa');
  assert.ok(nickOk(body.top[0].nick));
  assert.equal(body.top[1].nick, 'Robin');
  assert.equal(body.top[0].id, undefined, 'row ids stay private');
  await purge(env, 10);
  const nicks = env.DB.raw.prepare("SELECT nick FROM scores WHERE game = 'dotp' ORDER BY score DESC").all().map((r) => r.nick);
  assert.deepEqual(nicks, [body.top[0].nick, 'Robin']);
});

test('survivor daily runs rank in a list of their own for today', async () => {
  const { utcDay } = await import('../src/index.js');
  const env = { DB: fakeD1() };
  // the list is the UTC day the run started (its ticket), here 701 s ago
  const day = utcDay(Math.floor(Date.now() / 1000) - 701);
  const run = { v: 1, game: 'survivor', mode: 'single', dur: 700, result: 'loss', kills: 900, wave: 2, extra: { hero: 'robin', daily: day } };
  const a = await post(env, '/v1/match', run);
  assert.equal(a.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: a.body.token, nick: 'Tagesheld' })).status, 200);
  const daily = await get(env, `/v1/scores?game=survivor&day=${day}`);
  assert.deepEqual(daily.body.top.map((r) => r.nick), ['Tagesheld']);
  assert.equal((await get(env, '/v1/scores?game=survivor')).body.top.length, 0, 'not in the all-time list');
  // an old or made-up day neither ranks nor lists
  const old = await post(env, '/v1/match', { ...run, extra: { daily: '20200101' } });
  assert.equal(old.status, 200, 'an old day falls back to the normal list');
  assert.equal((await get(env, '/v1/scores?game=survivor&day=20200101')).status, 404);
  assert.equal((await get(env, `/v1/scores?game=siege&day=${day}`)).status, 404);
});

test('a place on the list needs a match ticket at least as old as the match', async () => {
  const env = { DB: fakeD1() };
  const win = { ...base, dur: 600 };
  // no ticket: the match counts in the chronicle, but gets no place
  assert.equal((await post(env, '/v1/match', { ...win, mid: null })).status, 204);
  assert.equal((await post(env, '/v1/match', { ...win, mid: 'f'.repeat(32) })).status, 204, 'unknown ticket');
  // a fresh ticket cannot carry a 10-minute match
  const fresh = await post(env, '/v1/match/start', { v: 1, game: 'siege' });
  assert.equal(fresh.status, 200);
  assert.match(fresh.body.mid, /^[a-f0-9]{32}$/);
  assert.equal((await post(env, '/v1/match', { ...win, mid: fresh.body.mid })).status, 204);
  // an aged ticket works once, and only for its own game
  const age = (mid, game, s) => env.DB.raw.prepare('INSERT INTO tickets (id, game, ts) VALUES (?, ?, ?)').run(mid, game, Math.floor(Date.now() / 1000) - s);
  age('a'.repeat(32), 'siege', 601);
  assert.equal((await post(env, '/v1/match', { ...win, mid: 'a'.repeat(32) })).status, 200);
  assert.equal((await post(env, '/v1/match', { ...win, mid: 'a'.repeat(32) })).status, 204, 'used up');
  age('b'.repeat(32), 'lords', 601);
  assert.equal((await post(env, '/v1/match', { ...win, mid: 'b'.repeat(32) })).status, 204, 'other game');
  const rows = env.DB.raw.prepare('SELECT COUNT(*) AS n FROM matches').get().n;
  assert.equal(rows, 6, 'every report still counts in the chronicle');
});

test('match tickets: unknown games are refused, old tickets are purged', async () => {
  const env = { DB: fakeD1() };
  assert.equal((await post(env, '/v1/match/start', { v: 1, game: 'pong' })).status, 400);
  const now = Math.floor(Date.now() / 1000);
  env.DB.raw.prepare('INSERT INTO tickets (id, game, ts) VALUES (?, ?, ?)').run('c'.repeat(32), 'siege', now - 5 * 3600);
  await purge(env, now);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM tickets').get().n, 0);
});

test('a name holds one place with its best entry, whatever the case (QUE-18)', async () => {
  const env = { DB: fakeD1() };
  const name = async (kills, nick) => {
    const m = await post(env, '/v1/match', { ...base, kills });
    assert.equal(m.status, 200);
    return post(env, '/v1/score', { v: 1, token: m.body.token, nick });
  };
  await name(500, 'Anna B');
  await name(400, 'Robin');
  const again = await name(450, 'anna b');
  assert.equal(again.status, 200);
  assert.equal(again.body.rank, 1, 'the place the list shows for that name');
  const top = (await get(env, '/v1/scores?game=siege')).body.top;
  assert.deepEqual(top.map((x) => x.nick), ['Anna B', 'Robin']);
  // the list fills with other names, and a better entry moves the name up
  const better = await name(600, 'Anna B');
  assert.equal(better.body.rank, 1);
  assert.deepEqual(better.body.top.map((x) => [x.nick, x.kills]), [['Anna B', 600], ['Robin', 400]]);
});

test('purge keeps the best rows of every list, the Zaunwacht list included', async () => {
  const env = { DB: fakeD1() };
  for (let i = 0; i < 105; i++) env.DB.raw.prepare("INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (?, 'maze-zaun', ?, 1, 60, 'win', ?)").run(i, i, `n${i}`);
  await purge(env, Math.floor(Date.now() / 1000));
  assert.equal(env.DB.raw.prepare("SELECT MIN(score) AS lo FROM scores WHERE game = 'maze-zaun'").get().lo, 5);
});

test('a level named like a prototype key counts as no level, never as NaN or a server error', async () => {
  const runs = [
    { game: 'siege', result: 'win', kills: 100, wave: 10, dur: 1200 },
    { game: 'lords', result: 'win', kills: 50, dur: 1200 },
    { game: 'dotp', result: 'win', kills: 12, wave: 150, dur: 1500 },
  ];
  for (const r of runs) for (const diff of ['constructor', '__proto__', 'toString', 'valueOf']) {
    const s = scoreOf({ ...r, diff });
    assert.ok(Number.isFinite(s) && s > 0, `${r.game} ${diff}`);
    assert.equal(s, scoreOf({ ...r, diff: null }));
  }
  assert.equal(scoreOf({ game: 'maze', mode: 'single', result: 'loss', kills: 300, wave: 18, dur: 900, var: '__proto__' }), null, 'an unknown variant');
  const env = { DB: fakeD1() };
  const m = await post(env, '/v1/match', { ...base, extra: { hero: 'jeanne', diff: '__proto__' } });
  assert.equal(m.status, 200);
  assert.equal(m.body.score, scoreOf(validate({ ...base, extra: { hero: 'jeanne' } })));
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Proto' })).status, 200);
  assert.equal((await post(env, '/v1/match', { ...base, kills: 99, extra: { diff: 'constructor' } })).status, 200);
});

test('the sins factor is kept from 100 to 180 only', () => {
  const ab = (v) => validate({ ...base, extra: { ab: v } }).ab;
  assert.deepEqual([99, 100, 135, 180, 181, 150.5, '150'].map(ab), [null, 100, 135, 180, null, null, null]);
});

test('siege: the win bonus needs 30 own kills; the best defeat stays below the least win on the same level and sins', () => {
  const win = { game: 'siege', result: 'win', kills: 30, wave: 20, dur: 3600, diff: 'normal' };
  assert.equal(scoreOf(win), 30 * 5 + 20 * 200 + 30000);
  assert.equal(scoreOf({ ...win, kills: 29 }), 29 * 5 + 20 * 200, 'standing idle in a winning room earns no win bonus');
  const best = { game: 'siege', result: 'loss', kills: 5000, wave: 112, dur: 3600, diff: 'normal' };
  assert.equal(scoreOf(best), 2000 * 5 + 60 * 200);
  // the least win: the barracks fell in wave 1, or a late joiner won without a wave of its own
  const least = [{ ...win, wave: 1 }, { ...win, wave: 40, w0: 40, dur: 600 }];
  for (const diff of ['easy', 'normal', 'hard']) for (const ab of [100, 140, 180]) for (const w of least) {
    assert.ok(scoreOf({ ...w, diff, ab }) > scoreOf({ ...best, diff, ab }), `${diff} ${ab} wave ${w.wave}`);
  }
});

test('lords and dotp: the boundaries of a part in the win', () => {
  const l = { game: 'lords', result: 'win', dur: 300, diff: 'normal' };
  assert.equal(scoreOf({ ...l, kills: 10 }), 10 * 40 + 10000 + 1500 * 3, 'ten own kills earn the win bonus');
  assert.ok(scoreOf({ ...l, kills: 10, dur: 3000 }) > scoreOf({ ...l, kills: 3000, dur: 3000, result: 'loss' }), 'the least win beats the best defeat');
  const d = { game: 'dotp', result: 'win', dur: 600, diff: 'normal' };
  assert.equal(scoreOf({ ...d, kills: 1, wave: 20 }), 300 + 20 * 30 + 6000 + 1200 * 3, 'one kill and twenty last hits are a part');
  assert.equal(scoreOf({ ...d, kills: 0, wave: 29 }), 29 * 30, 'twenty-nine last hits are not');
});

test('a match ranks against names, not rows; a tie ranks below the earlier entry', async () => {
  const env = { DB: fakeD1() };
  const ins = env.DB.raw.prepare("INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (?, 'siege', ?, 1, 600, 'win', ?)");
  // rows from before one place per name: one name holds twelve rows above everyone
  for (let i = 0; i < 12; i++) ins.run(i, 90000 + i, i % 2 ? 'Hog' : 'HOG');
  for (let i = 0; i < 8; i++) ins.run(100 + i, 50000 + i, `Name${i}`);
  const m = await post(env, '/v1/match', base);
  assert.equal(m.status, 200);
  assert.equal(m.body.rank, 10, 'nine names ahead, not twenty rows');
  const s = await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Neu' });
  assert.equal(s.body.rank, 10);
  assert.deepEqual(s.body.top.map((x) => x.nick).slice(0, 2), ['Hog', 'Name7']);
  assert.equal((await post(env, '/v1/match', base)).status, 204, 'the same score ranks below Neu: eleventh');
});

test('filing a name keeps its one best row: a worse entry goes, a better one replaces it', async () => {
  const env = { DB: fakeD1() };
  const ins = env.DB.raw.prepare("INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (?, 'siege', ?, 1, 600, 'win', ?)");
  for (let i = 0; i < 9; i++) ins.run(i, 60000 + i, `Vorn${i}`);
  const a = await post(env, '/v1/match', base);
  const b = await post(env, '/v1/match', { ...base, kills: 121 });
  assert.deepEqual([a.body.rank, b.body.rank], [10, 10]);
  ins.run(50, 50000, 'Zehn');
  // the list filled up meanwhile: a new name would be eleventh and the entry expires
  assert.equal((await post(env, '/v1/score', { v: 1, token: a.body.token, nick: 'Neu' })).status, 404);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE token = ?').get(a.body.token).n, 0);
  // the same name does not stand in its own way; its better row stays, the new one goes
  const z = await post(env, '/v1/score', { v: 1, token: b.body.token, nick: 'zehn' });
  assert.equal(z.status, 200);
  assert.equal(z.body.rank, 10);
  const rows = () => env.DB.raw.prepare("SELECT score FROM scores WHERE lower(nick) = 'zehn'").all().map((x) => x.score);
  assert.deepEqual(rows(), [50000]);
  const c = await post(env, '/v1/match', { ...base, kills: 2000, wave: 20, dur: 1800 });
  assert.equal(c.status, 200);
  assert.ok(c.body.score > 50000 && c.body.score < 60000);
  assert.equal((await post(env, '/v1/score', { v: 1, token: c.body.token, nick: 'ZEHN' })).body.rank, 10, 'still behind the nine');
  assert.deepEqual(rows(), [c.body.score]);
});

test('purge keeps one row per name in every list, daily lists included, so one name cannot push others out', async () => {
  const { utcDay } = await import('../src/index.js');
  const env = { DB: fakeD1() };
  const now = Math.floor(Date.now() / 1000);
  const ins = env.DB.raw.prepare('INSERT INTO scores (ts, game, score, kills, dur, result, nick) VALUES (?, ?, ?, 1, 600, ?, ?)');
  for (let i = 0; i < 150; i++) ins.run(now - 10, 'siege', 100000 + i, 'win', i % 3 ? 'Hog' : 'hog');
  for (let i = 0; i < 20; i++) ins.run(now - 10, 'siege', 1000 + i, 'loss', `Name${i}`);
  const today = `survivor@${utcDay(now)}`, yesterday = `maze@${utcDay(now - 86400)}`;
  for (let i = 0; i < 130; i++) ins.run(now - 10, today, 500 + i, 'loss', `Tag${i}`);
  for (let i = 0; i < 5; i++) ins.run(now - 10, today, 9000 + i, 'loss', 'Hog');
  for (let i = 0; i < 4; i++) ins.run(now - 86400, yesterday, 700 + i, 'loss', 'Gestern');
  await purge(env, now);
  const count = (g) => env.DB.raw.prepare('SELECT COUNT(*) AS n FROM scores WHERE game = ?').get(g).n;
  assert.equal(count('siege'), 21, 'one row of that name and all twenty others');
  assert.equal(env.DB.raw.prepare("SELECT score FROM scores WHERE game = 'siege' AND lower(nick) = 'hog'").get().score, 100149, 'its best row');
  assert.equal(count(today), 100, 'a daily list keeps its best hundred rows');
  assert.equal(env.DB.raw.prepare('SELECT score FROM scores WHERE game = ? AND nick = ?').all(today, 'Hog').length, 1);
  assert.equal(count(yesterday), 1);
  const top = (await get(env, '/v1/scores?game=siege')).body.top;
  assert.equal(top.length, TOP_N);
  assert.equal(top.filter((x) => x.nick.toLowerCase() === 'hog').length, 1);
});

test('a Zaunwacht daily run ranks in the daily maze list, scored on 15 waves', async () => {
  const { utcDay } = await import('../src/index.js');
  const env = { DB: fakeD1() };
  const day = utcDay(Math.floor(Date.now() / 1000) - 401);
  const run = { v: 1, game: 'maze', mode: 'single', dur: 400, result: 'win', kills: 180, wave: 15, extra: { hero: 'koch', var: 'zaun', lives: 16, daily: day } };
  const m = await post(env, '/v1/match', run);
  assert.equal(m.status, 200);
  assert.equal(m.body.score, 15 * 1000 + 1800 + 10000 + 16 * 500 + 500 * 5);
  assert.equal((await post(env, '/v1/score', { v: 1, token: m.body.token, nick: 'Zauni' })).status, 200);
  assert.deepEqual((await get(env, `/v1/scores?game=maze&day=${day}`)).body.top.map((x) => x.nick), ['Zauni']);
  assert.equal((await get(env, '/v1/scores?game=maze-zaun')).body.top.length, 0, 'not in the Zaunwacht list');
  assert.equal((await get(env, '/v1/scores?game=maze-zaun&day=' + day)).status, 404, 'one daily list per game');
});

test('gaul classic: thaler earned and horses sold, a full 15 minutes wins (13.11.2026)', () => {
  const r = { game: 'gaul', mode: 'single', result: 'loss', dur: 600, kills: 2400, wave: 14 };
  assert.equal(scoreOf(r), 2400 + 14 * 25);
  assert.equal(scoreOf({ ...r, result: 'win', dur: 900 }), 2400 + 14 * 25 + 1500);
  assert.equal(scoreOf({ ...r, result: 'win', dur: 700 }), null, 'a win lasts the whole run');
  assert.equal(scoreOf({ ...r, kills: 7201 }), null, 'more than 12 thaler a second');
  assert.equal(scoreOf({ ...r, wave: 62 }), null, 'more than a horse every 10 s');
  assert.equal(scoreOf({ ...r, dur: 1000 }), null, 'longer than the classic run');
  assert.equal(scoreOf({ ...r, mode: 'multi' }), null);
  assert.ok(validate({ v: 1, game: 'gaul', mode: 'single', result: 'loss', dur: 600, kills: 2400, wave: 14 }));
});

test('gaul daily raid: 10 minutes, a list of its own, never the classic list (15.11.2026)', async () => {
  const r = { game: 'gaul', mode: 'single', result: 'win', dur: 600, kills: 2000, wave: 12, var: 'daily' };
  assert.equal(scoreOf(r, true), 2000 + 12 * 25 + 1000);
  assert.equal(scoreOf({ ...r, dur: 500 }, true), null, 'a win lasts the whole raid');
  assert.equal(scoreOf({ ...r, dur: 700 }, true), null, 'longer than the raid');
  assert.equal(scoreOf({ ...r, kills: 7600 }, true), null, 'too much thaler');
  assert.equal(scoreOf({ ...r, result: 'loss' }), null, 'a daily run never ranks in the classic list');
  const { utcDay } = await import('../src/index.js');
  const env = { DB: fakeD1() };
  const day = utcDay(Math.floor(Date.now() / 1000) - 601);
  const run = { v: 1, game: 'gaul', mode: 'single', dur: 600, result: 'win', kills: 1800, wave: 10, extra: { daily: day, var: 'daily' } };
  const res = await post(env, '/v1/match', run);
  assert.equal(res.status, 200);
  assert.equal((await post(env, '/v1/score', { v: 1, token: res.body.token, nick: 'Tagesdieb' })).status, 200);
  const list = await get(env, `/v1/scores?game=gaul&day=${day}`);
  assert.deepEqual(list.body.top.map((x) => x.nick), ['Tagesdieb']);
  assert.equal((await get(env, '/v1/scores?game=gaul')).body.top.length, 0, 'not in the classic list');
});
