import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CATALOG, BY_ID, PLACES, STOCK_MAX, REFILL_MS, PHASES, phaseOfHour, localDateKey, fits, openPlaceIds,
  todaysCatch, rollCatch, rollSize, refillStock, cleanSave,
} from '../client/angeln/rules.js';

const sprites = JSON.parse(fs.readFileSync('client/angeln/sprites/sprites.json', 'utf8'));
// a deterministic random source: values from a fixed list, then cycling
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('every catalog entry has a sprite, a name pair and a place', () => {
  for (const c of CATALOG) {
    assert.ok(sprites[c.spr], `sprite ${c.spr}`);
    assert.equal(c.n.length, 2); assert.equal(c.d.length, 2);
    assert.ok(c.at.length && c.at.every((p) => PLACES.some((q) => q.id === p)), c.id);
    assert.ok(c.k === 'fish' ? Array.isArray(c.cm) : true, c.id);
  }
  assert.equal(Object.keys(BY_ID).length, CATALOG.length);
});

test('every puddle has something to catch at every time of day and weekday', () => {
  for (const p of PLACES) for (const ph of PHASES) for (let day = 0; day < 7; day++) {
    assert.ok(CATALOG.some((c) => fits(c, p.id, ph, day)), `${p.id} ${ph} ${day}`);
  }
});

test('the time of day follows the local hour', () => {
  assert.deepEqual([4, 5, 9, 10, 16, 17, 20, 21, 0].map(phaseOfHour), ['nacht', 'morgen', 'morgen', 'tag', 'tag', 'abend', 'abend', 'nacht', 'nacht']);
});

test('the date key is the local date, not the UTC one', () => {
  // 00:30 local on 11 November: in a zone east of UTC the UTC date still reads the 10th
  assert.equal(localDateKey(new Date(2026, 10, 11, 0, 30)), '2026-11-11');
  assert.equal(localDateKey(new Date(2026, 10, 10, 23, 30)), '2026-11-10');
  assert.equal(localDateKey(new Date(2026, 0, 5, 0, 15)), '2026-01-05');
});

test('the catch of the day is a fish that can be caught today in an open puddle', () => {
  for (let d = 1; d <= 28; d++) {
    const key = `2026-11-${String(d).padStart(2, '0')}`;
    const day = new Date(2026, 10, d).getDay();
    for (const entries of [0, 4, 10]) {
      const open = openPlaceIds(entries);
      const tc = todaysCatch(key, day, open);
      assert.equal(tc.k, 'fish'); assert.ok(!tc.legend);
      assert.ok(!tc.day || tc.day.includes(day), `${tc.id} on weekday ${day}`);
      assert.ok(tc.at.some((p) => open.includes(p)), `${tc.id} with ${entries} entries`);
    }
  }
});

test('the catch of the day stays the same all day', () => {
  const a = todaysCatch('2026-11-11', 3, ['dorf']);
  assert.equal(todaysCatch('2026-11-11', 3, ['dorf']), a);
});

test('a fish bound to a weekday is not offered on other days', () => {
  for (let d = 0; d < 7; d++) for (const ph of PHASES) for (const p of PLACES) {
    const c = rollCatch(p.id, ph, d, null, seq(0.5));
    assert.ok(fits(c, p.id, ph, d));
  }
  assert.ok(!CATALOG.filter((c) => fits(c, 'dorf', 'tag', 2)).some((c) => c.id === 'zehntbarsch'));
  assert.ok(CATALOG.filter((c) => fits(c, 'dorf', 'tag', 1)).some((c) => c.id === 'zehntbarsch'));
});

test('the catch of the day is three times as likely', () => {
  const pool = CATALOG.filter((c) => fits(c, 'dorf', 'tag', 2));
  const tc = pool.find((c) => c.id === 'karpfen');
  const count = (target) => { let n = 0; for (let i = 0; i < 2000; i++) if (rollCatch('dorf', 'tag', 2, target, seq((i + 0.5) / 2000)) === tc) n++; return n; };
  const plain = count(null), boosted = count(tc);
  assert.ok(boosted > plain * 2, `${plain} vs ${boosted}`);
});

test('a size stays inside the range of the fish', () => {
  for (const c of CATALOG.filter((x) => x.cm)) for (const r of [0, 0.3, 0.999999]) {
    const cm = rollSize(c, () => r);
    assert.ok(cm >= c.cm[0] && cm <= c.cm[1], `${c.id} ${cm}`);
  }
});

test('the stock refills one bite per interval and not past the maximum', () => {
  const t0 = 1_000_000;
  const st = { n: 2, t: t0 };
  assert.equal(refillStock(st, t0 + REFILL_MS - 1), false);
  assert.deepEqual(st, { n: 2, t: t0 });
  assert.equal(refillStock(st, t0 + 2.5 * REFILL_MS), true);
  assert.deepEqual(st, { n: 4, t: t0 + 2 * REFILL_MS });
  refillStock(st, t0 + 100 * REFILL_MS);
  assert.equal(st.n, STOCK_MAX);
  // a full stock restarts its clock, so the first bite taken is refilled one interval later
  assert.equal(st.t, t0 + 100 * REFILL_MS);
});

test('a saved game with the wrong shape starts fresh', () => {
  const fresh = { book: {}, stock: {}, total: 0, place: 'dorf' };
  for (const raw of [null, undefined, 5, 'abc', [], true]) assert.deepEqual(cleanSave(raw, 1e12), fresh);
});

test('a broken stock and broken counts are dropped, the good parts stay', () => {
  const now = 1_700_000_000_000;
  const s = cleanSave({
    book: { karpfen: { n: 3, max: 41 }, stiefel: { n: 'x', max: 1 }, unbekannt: { n: 1 }, hecht: null, frosch: { n: 2 } },
    stock: { dorf: { n: 'abc', t: now }, wald: { n: 3, t: now + 5e9 }, graben: { n: 9, t: now }, nowhere: { n: 1, t: 1 } },
    total: -4, place: 'mond',
  }, now);
  assert.deepEqual(s.book, { karpfen: { n: 3, max: 41 }, frosch: { n: 2, max: 0 } });
  assert.deepEqual(s.stock, { wald: { n: 3, t: now } }); // future time stamp counts as now
  assert.equal(s.total, 5); // not a valid count: the sum of the book
  assert.equal(s.place, 'dorf');
});

test('a clean saved game passes unchanged', () => {
  const raw = { book: { karpfen: { n: 3, max: 41 } }, stock: { dorf: { n: 4, t: 1_600_000_000_000 } }, total: 7, place: 'wald' };
  assert.deepEqual(cleanSave(raw, 1_700_000_000_000), raw);
});

test('the refill clock never shows NaN for any saved stock', () => {
  const now = 1_700_000_000_000;
  for (const bad of ['abc', null, NaN, Infinity, {}, [], -3]) {
    const s = cleanSave({ stock: { dorf: { n: bad, t: bad } } }, now);
    assert.equal(s.stock.dorf, undefined);
  }
});
