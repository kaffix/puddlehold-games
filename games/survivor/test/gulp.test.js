// Pfützenschlucker rules (client/gulp/rules.js): growth, swallowing, comeback size, the host's
// move check, ids after a host change, names, return keys and the round's end.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  R0, EDIBLE, EAT_RATIO, COMEBACK, MAX_ROUND, HURRY_SEC, LATE_SEC, BOT_PREY, botCapArea, botFull, grownArea, canEatThing, thingInside,
  canEatPuddle, botPrey, comebackR, speedOf, moveSlack, clampMove, nextId, uniqueIds, shownName, newKey, tagOf, KEY_RE, TAG_RE,
  carryR, roundEnd, hurry, tickDue,
} from '../client/gulp/rules.js';

const KEEP = 120; // castle footprint radius used in these tests
const puddle = (o) => ({ id: 1, r: R0, bot: false, dead: 0, safe: 0, ...o });

test('gulp: players grow without limit, bots stop below castle size', () => {
  assert.equal(grownArea(100, 50, false, KEEP), 150);
  const cap = botCapArea(KEEP);
  assert.equal(grownArea(cap - 1, 1e6, true, KEEP), cap);
  assert.ok(Math.sqrt(cap) * EDIBLE < KEEP, 'a capped bot cannot swallow the castle');
  assert.equal(grownArea(100, -40, false, KEEP), 100, 'nothing shrinks a puddle by growing');
  assert.ok(botFull(cap, KEEP) && !botFull(cap * 0.5, KEEP));
});

test('gulp: things go down when small enough and covered', () => {
  assert.ok(canEatThing(40, 30) && !canEatThing(40, 31));
  assert.ok(thingInside(40, 10, 36) && !thingInside(40, 10, 37));
});

test('gulp: a puddle swallows a clearly smaller one over its middle', () => {
  const a = puddle({ id: 1, r: 40 }), b = puddle({ id: 2, r: 30 });
  assert.ok(canEatPuddle(a, b, 20));
  assert.ok(!canEatPuddle(a, b, 40 - 30 * 0.4), 'not over the middle yet');
  assert.ok(!canEatPuddle(puddle({ r: 30 * EAT_RATIO - 0.1 }), b, 0), 'not big enough');
  assert.ok(!canEatPuddle(a, { ...b, safe: 1 }, 0), 'protected after a comeback');
  assert.ok(!canEatPuddle(a, { ...b, dead: 1 }, 0) && !canEatPuddle(a, a, 0));
});

test('gulp: bots leave puddles far below their size alone', () => {
  const bot = puddle({ id: 1, r: 60, bot: true });
  const tiny = puddle({ id: 2, r: 60 * BOT_PREY - 1 }), mid = puddle({ id: 3, r: 60 * BOT_PREY + 1 });
  assert.ok(!botPrey(bot, tiny) && !canEatPuddle(bot, tiny, 0));
  assert.ok(botPrey(bot, mid) && canEatPuddle(bot, mid, 0));
  assert.ok(canEatPuddle(puddle({ r: 60 }), tiny, 0), 'players may swallow anything smaller');
});

test('gulp: a swallowed puddle comes back with a share of its size, at least the start size', () => {
  assert.equal(comebackR(R0), R0);
  assert.equal(comebackR(20), R0);
  assert.equal(comebackR(100), 100 * COMEBACK);
  assert.ok(comebackR(100) > R0);
});

test('gulp: the host lets a guest move only as far as the time allows', () => {
  const sp = speedOf(R0);
  // one message after 66 ms: about what the puddle flows plus slack
  const [x1] = clampMove(0, 0, 1000, 0, sp, 0.066);
  assert.ok(Math.abs(x1 - moveSlack(sp, 0.066)) < 1e-9);
  // sixty tiny messages in one second get no more than one message after a second
  let x = 0;
  for (let k = 0; k < 60; k++) [x] = clampMove(x, 0, x + 1000, 0, sp, 1 / 60);
  const [one] = clampMove(0, 0, 1e5, 0, sp, 1);
  assert.ok(Math.abs(x - one) < 1e-6, `${x} vs ${one}`);
  assert.ok(one < sp * 2 + 200, 'about the puddle\'s own speed, not hundreds of units more');
  // a short move goes through as sent
  assert.deepEqual(clampMove(10, 10, 12, 11, sp, 0.1), [12, 11]);
  assert.deepEqual(clampMove(5, 5, 50, 50, sp, 0), [5, 5]);
});

test('gulp: new ids sit above every puddle, duplicates are dropped', () => {
  assert.equal(nextId([]), 1);
  assert.equal(nextId([{ id: 3 }, { id: 9 }, { id: 4 }]), 10);
  assert.equal(nextId([{ id: 3 }], 20), 20);
  const list = [{ id: 1, n: 'a' }, { id: 2, n: 'b' }, { id: 1, n: 'c' }];
  assert.deepEqual(uniqueIds(list).map((p) => p.n), ['a', 'b']);
  assert.deepEqual(uniqueIds([[5, 'x'], [5, 'y'], [6, 'z']], (a) => a[0]).map((a) => a[1]), ['x', 'z']);
});

test('gulp: names pass the lobby name rule or show the default', () => {
  assert.equal(shownName('Anna', 'Pfütze'), 'Anna');
  assert.equal(shownName('  Jörg  ', 'Pfütze'), 'Jörg');
  assert.equal(shownName('<b>x</b>', 'Pfütze'), 'Pfütze', 'markup leaves a slash the rule refuses');
  assert.equal(shownName('a\u0007b{c}', 'Pfütze'), 'Pfütze');
  assert.equal(shownName('', 'Pfütze'), 'Pfütze');
  assert.equal(shownName(null, 'Puddle'), 'Puddle');
  assert.equal(shownName('x', 'Pfütze'), 'Pfütze', 'one letter is too short for the rule');
  assert.ok(shownName('Abcdefghijklmnop', 'P').length <= 12);
});

test('gulp: return keys are random and only their tag goes round', async () => {
  const k1 = newKey(), k2 = newKey();
  assert.match(k1, KEY_RE);
  assert.notEqual(k1, k2);
  const t1 = await tagOf(k1);
  assert.match(t1, TAG_RE);
  assert.equal(await tagOf(k1), t1, 'the same key always gives the same tag');
  assert.notEqual(await tagOf(k2), t1);
  assert.ok(!t1.includes(k1.slice(0, 8)));
  assert.equal(await tagOf('12'), null, 'a guessed number is no key');
  assert.equal(await tagOf(undefined), null);
});

test('gulp: a puddle brought along from a bot round is capped', () => {
  assert.equal(carryR(undefined, KEEP), R0);
  assert.equal(carryR(5, KEEP), R0);
  assert.equal(carryR(40, KEEP), 40);
  assert.equal(carryR(1e6, KEEP), KEEP / EDIBLE * 0.5);
});

test('gulp: a hopeless round gets its last minute after four minutes', () => {
  const need = KEEP / EDIBLE;
  assert.equal(roundEnd(MAX_ROUND, LATE_SEC - 1, 0, KEEP), MAX_ROUND, 'not before four minutes');
  assert.equal(roundEnd(MAX_ROUND, LATE_SEC, need * 0.3, KEEP), LATE_SEC + HURRY_SEC);
  assert.equal(roundEnd(LATE_SEC + HURRY_SEC, LATE_SEC + 10, need * 0.3, KEEP), LATE_SEC + HURRY_SEC, 'the deadline does not move on');
  assert.equal(roundEnd(MAX_ROUND, 400, need * 0.6, KEEP), MAX_ROUND, 'a player close to the castle keeps the full time');
});

test('gulp: the last minute is red and ticks every ten seconds, then every second', () => {
  assert.ok(!hurry(MAX_ROUND - HURRY_SEC - 1) && hurry(MAX_ROUND - HURRY_SEC));
  assert.ok(hurry(250, 300));
  const ticks = [];
  for (let e = 500; e < MAX_ROUND; e += 1 / 30) if (tickDue(e, e + 1 / 30)) ticks.push(Math.round(MAX_ROUND - e - 1 / 30));
  assert.deepEqual(ticks, [60, 50, 40, 30, 20, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.ok(!tickDue(100, 101));
  assert.ok(tickDue(239.99, 240.01, 300), 'with a shorter deadline too');
});

// --- phone sheets (scripts/make-phone-sheets.py): the loading plan of the page ---
test('phone sheets: every sprite of Pfützenschlucker is packed, in the size of its file, inside its sheet', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const { SHEETS, SPRITES } = await import('../client/gulp/img/sheets.js');
  const png = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const webp = (f) => { const b = fs.readFileSync(f), at = b.indexOf('VP8L') + 9, v = b.readUInt32LE(at); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; };
  const src = fs.readFileSync(path.resolve('client/gulp/gulp.js'), 'utf8');
  const stock = [...src.match(/const HD = \{(.*?)\n\};/s)[1].matchAll(/\b(\w+): \[/g)].map((m) => m[1]);
  const own = fs.readdirSync(path.resolve('client/gulp/sprites')).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4));
  assert.ok(stock.length > 60 && own.length > 80);
  const check = (k, file) => {
    const e = SPRITES[k];
    assert.ok(e, `${k} is not in a sheet`);
    const [id, x, y, w, h] = e;
    assert.deepEqual([w, h], png(file), `${k}: size`);
    const [sw, sh] = webp(path.resolve('client/gulp/img', SHEETS[id].file));
    assert.ok(x >= 0 && y >= 0 && x + w <= sw && y + h <= sh, `${k} lies inside ${id}`);
  };
  for (const k of stock) check(k, path.resolve('client/assets/herpderp', `${k}.png`));
  for (const k of own) check(k, path.resolve('client/gulp/sprites', `${k}.png`));
  // everything a thing on the meadow can show is in the list (frames of the animals by their count)
  for (const m of src.matchAll(/\bspr: '(\w+)'/g)) assert.ok(SPRITES[m[1]], `${m[1]} (thing sprite)`);
  for (const m of src.matchAll(/frames: '(\w+)', n: (\d+)/g)) for (let i = 1; i <= +m[2]; i++) assert.ok(SPRITES[`${m[1]}${i}`], `${m[1]}${i}`);
});

test('phone sheets: the first picture has the small things and the puddles, the buildings and the castle come later', async () => {
  const { SHEETS, SPRITES } = await import('../client/gulp/img/sheets.js');
  const group = (k) => SHEETS[SPRITES[k][0]].group;
  for (const k of ['tex_grass', 'hen', 'goose_walk1', 'sheep_walk1', 'peasant_walk1', 'pine', 'oak', 'crate', 'puddle_blue_0', 'arrow_red_3', 'eye', 'mouth_open', 'pond_0', 'splash_0', 'drop_dust_0']) {
    assert.equal(group(k), 'a', k);
  }
  for (const k of ['house_a', 'house_b', 'house_c', 'shop', 'cave', 'barracks', 'stall', 'stonecircle']) assert.equal(group(k), 'b', k);
  assert.equal(group('keep'), 'keep');
});

test('phone sheets: the sheets are made from the PNGs as they are now (rerun scripts/make-phone-sheets.py after a redraw)', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { createHash } = await import('node:crypto');
  const { SOURCE } = await import('../client/gulp/img/sheets.js');
  const src = fs.readFileSync('client/gulp/gulp.js', 'utf8');
  const files = Object.fromEntries([...src.match(/const HD = \{(.*?)\n\};/s)[1].matchAll(/\b(\w+): \[/g)].map((m) => [m[1], path.resolve('client/assets/herpderp', `${m[1]}.png`)]));
  for (const f of fs.readdirSync('client/gulp/sprites')) if (f.endsWith('.png')) files[f.slice(0, -4)] = path.resolve('client/gulp/sprites', f);
  const h = createHash('sha1');
  // plain code-point order, like Python's sorted()
  for (const k of Object.keys(files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) h.update(Buffer.concat([Buffer.from(k), fs.readFileSync(files[k])]));
  assert.equal(h.digest('hex').slice(0, 16), SOURCE);
});
