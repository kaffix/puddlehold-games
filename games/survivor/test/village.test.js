// Idle village rules: costs, yields, stores, time away, the collector's top level, the new
// village after the castle, the save check and the number format.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../client/village/rules.js';

const st = (lv = {}, extra = {}) => ({ gold: 0, lv: { acker: 1, ...lv }, store: {}, t: 0, intro: true, founded: 0, ...extra });
const B = R.ECON_BY;

test('costs grow by their factor and round up', () => {
  assert.equal(R.costOf(B.acker, 0), 8);
  assert.equal(R.costOf(B.acker, 1), 10); // 9.44
  assert.equal(R.costOf(B.huette, 2), Math.ceil(50 * 1.6 ** 2));
  assert.equal(R.costOf(B.burg, 1), 3e10);
});

test('yield doubles at the milestone levels', () => {
  assert.equal(R.prodAt(B.acker, 24), 12);
  assert.equal(R.prodAt(B.acker, 25), 25);
  assert.equal(R.prodAt(B.acker, 50), 0.5 * 50 * 4);
  assert.equal(R.prodAt(B.acker, 0), 0);
});

test('villagers, castle and founded villages multiply the yield', () => {
  const s = st({ huette: 3, haus: 1 }); // 3 + 2 villagers
  assert.equal(R.folkOf(s), 5);
  assert.ok(Math.abs(R.multOf(s) - 1.1) < 1e-9);
  assert.ok(Math.abs(R.multOf({ ...s, lv: { ...s.lv, burg: 2 } }) - 4.4) < 1e-9);
  assert.ok(Math.abs(R.multOf({ ...s, founded: 2 }) - 1.1 * 1.5) < 1e-9);
  assert.equal(R.foundBonus(st()), 1);
});

test('only gold buildings produce, the total adds them up', () => {
  const s = st({ stand: 2, huette: 1, brunnen: 1 });
  assert.equal(R.prodOf(s, B.huette), 0);
  assert.equal(R.prodOf(s, B.brunnen), 0);
  const m = R.multOf(s);
  assert.ok(Math.abs(R.totalProd(s) - (0.5 + 6) * m) < 1e-9);
});

test('a store holds an hour, a well adds half an hour per level', () => {
  const s = st();
  assert.equal(R.capOf(s, B.acker), 0.5 * 3600);
  s.lv.brunnen = 2;
  assert.equal(R.capOf(s, B.acker), 0.5 * (3600 + 2 * 1800));
});

test('time away fills the stores up to their cap and no further', () => {
  const s = st({ stand: 1 });
  const g = R.catchUp(s, 600);
  assert.equal(s.store.acker, 300);
  assert.equal(s.store.stand, 1800);
  assert.equal(g, 2100);
  R.catchUp(s, 1e9);
  assert.equal(s.store.acker, R.capOf(s, B.acker));
  assert.equal(s.store.hof, undefined, 'unbuilt buildings stay empty');
});

test('settle pays the time once, also when called again at the same moment (ID-02)', () => {
  const s = st({ stand: 1 }, { t: 1000 });
  const a = R.settle(s, 1000 + 1200 * 1000);
  assert.equal(a.sec, 1200);
  assert.ok(a.gained > 0);
  const stored = { ...s.store };
  const b = R.settle(s, 1000 + 1200 * 1000); // the tab becomes visible right after a hidden load
  assert.equal(b.gained, 0);
  assert.deepEqual(s.store, stored);
  assert.equal(s.t, 1000 + 1200 * 1000);
});

test('settle ignores a clock that went backwards', () => {
  const s = st({}, { t: 5000 });
  const r = R.settle(s, 1000);
  assert.equal(r.sec, 0);
  assert.equal(r.gained, 0);
  assert.equal(s.t, 1000);
});

test('the collector tops out at 5 seconds and then cannot be upgraded (ID-04)', () => {
  assert.equal(R.autoEvery(st({ kaserne: 1 })), 40);
  assert.equal(R.autoEvery(st({ kaserne: 7 })), 10);
  assert.equal(R.autoEvery(st({ kaserne: 8 })), 5);
  assert.equal(R.autoEvery(st({ kaserne: 12 })), 5);
  assert.equal(R.maxLevel(B.kaserne), 8);
  assert.equal(R.atMax(st({ kaserne: 7 }), B.kaserne), false);
  assert.equal(R.atMax(st({ kaserne: 8 }), B.kaserne), true);
  assert.equal(R.atMax(st({ kaserne: 9 }), B.kaserne), true);
  assert.equal(R.atMax(st({ acker: 500 }), B.acker), false, 'other buildings have no top level');
});

test('the next two unbuilt buildings show as ghosts', () => {
  assert.deepEqual(R.ghostIds(st()), ['huette', 'stand']);
  assert.deepEqual(R.ghostIds(st({ huette: 1 })), ['stand', 'brunnen']);
});

test('a treasure chest pays a minute of yield, at least 20', () => {
  assert.equal(R.chestGold(st()), 30);
  assert.equal(R.chestGold(st({ stand: 10 })), (0.5 + 30) * 60);
  assert.equal(R.chestGold({ ...st(), lv: { acker: 0 } }), 20);
});

test('founding needs the castle, resets the village and keeps the lasting bonus (ID-07)', () => {
  const s = st({ burg: 1, huette: 4, stand: 9 }, { gold: 1e12, founded: 1, intro: true });
  assert.equal(R.canFound(st()), false);
  assert.equal(R.canFound(s), true);
  const n = R.found(s, 777);
  assert.equal(n.founded, 2);
  assert.deepEqual(n.lv, { acker: 1 });
  assert.equal(n.gold, 50);
  assert.deepEqual(n.store, {});
  assert.equal(n.t, 777);
  assert.equal(n.intro, true);
  assert.equal(s.founded, 1, 'the old state is not touched');
  assert.equal(R.foundBonus(n), 1.5);
  assert.equal(R.canFound(n), false, 'the new village has no castle yet');
});

test('a founded village earns more from the same start', () => {
  const a = st();
  const b = { ...st(), founded: 3 };
  assert.ok(Math.abs(R.totalProd(b) / R.totalProd(a) - 1.75) < 1e-9);
});

test('a good save passes the check and survives a JSON round trip (X-19, rule 11)', () => {
  const s = st({ stand: 5, burg: 1 }, { gold: 123.5, store: { acker: 10.5 }, t: 1000, founded: 2 });
  const back = R.cleanState(JSON.parse(JSON.stringify(s)), 5000);
  assert.deepEqual(back, s);
  assert.deepEqual(R.cleanState(JSON.parse(JSON.stringify(R.freshState(1000))), 2000), R.freshState(1000));
});

test('an old save without the founding count loads with zero', () => {
  const old = { gold: 9, lv: { acker: 2 }, store: { acker: 1 }, t: 10, intro: true };
  assert.equal(R.cleanState(old, 100).founded, 0);
});

test('a damaged save is refused so the page starts fresh', () => {
  const ok = () => ({ gold: 50, lv: { acker: 1 }, store: {}, t: 100, intro: true, founded: 0 });
  const bad = [
    null, 'x', 42, [], {}, { lv: 'abc' }, { ...ok(), lv: [] }, { ...ok(), lv: null },
    { ...ok(), gold: NaN }, { ...ok(), gold: -1 }, { ...ok(), gold: '50' }, { ...ok(), gold: Infinity }, { ...ok(), gold: undefined },
    { ...ok(), t: 'now' }, { ...ok(), t: -5 }, { ...ok(), t: NaN },
    { ...ok(), lv: { acker: 1.5 } }, { ...ok(), lv: { acker: -1 } }, { ...ok(), lv: { acker: 1e9 } }, { ...ok(), lv: { acker: '3' } },
    { ...ok(), lv: { stand: 3 } }, // no turnip field at all
    { ...ok(), store: [] }, { ...ok(), store: { acker: -1 } }, { ...ok(), store: { acker: 'a' } },
    { ...ok(), founded: -1 }, { ...ok(), founded: 1.5 }, { ...ok(), founded: 'many' },
  ];
  for (const b of bad) assert.equal(R.cleanState(b, 1000), null, JSON.stringify(b));
});

test('the check drops unknown buildings, zero levels and a clock in the future', () => {
  const r = R.cleanState({ gold: 1, lv: { acker: 2, ufo: 5, stand: 0 }, store: { acker: 1, ufo: 3 }, t: 9e12, intro: 'yes' }, 1000);
  assert.deepEqual(r.lv, { acker: 2 });
  assert.deepEqual(r.store, { acker: 1 });
  assert.equal(r.t, 1000);
  assert.equal(r.intro, false);
});

test('numbers read short in both languages, also late in the game (ID-05)', () => {
  assert.equal(R.fmtNum(7, 'de'), '7');
  assert.equal(R.fmtNum(0.5, 'de'), '0,5');
  assert.equal(R.fmtNum(0.5, 'en'), '0.5');
  assert.equal(R.fmtNum(9999, 'de'), '9999');
  assert.equal(R.fmtNum(12345, 'de'), '12,3 Tsd');
  assert.equal(R.fmtNum(12345, 'en'), '12.3 K');
  assert.equal(R.fmtNum(876e9, 'de'), '876 Mrd');
  assert.equal(R.fmtNum(7.5e6, 'en'), '7.5 M');
  assert.equal(R.fmtNum(1e12, 'de'), '1,0 Bio');
  assert.equal(R.fmtNum(5e15, 'de'), '5,0 Brd');
  assert.equal(R.fmtNum(2e18, 'de'), '2,0 Trio');
  assert.equal(R.fmtNum(3e15, 'en'), '3.0 Qa');
  assert.equal(R.fmtNum(99996, 'en'), '100 K', 'no 100.0');
  assert.match(R.fmtNum(4e25, 'de'), /^4,0e25$/);
  assert.equal(R.fmtNum(Infinity, 'de'), '∞');
  assert.equal(R.fmtNum(NaN, 'de'), '0');
  assert.ok(R.fmtNum(1e20, 'de').length <= 9, 'fits the status bar');
});

// --- phone sheets (scripts/make-phone-sheets.py): the loading plan of the page ---
const sheetPlan = async (game, keysOf, extra = []) => {
  const fs = await import('node:fs'), path = await import('node:path');
  const dir = path.resolve('client', game, 'img');
  const { SHEETS, SPRITES } = await import(`../client/${game}/img/sheets.js`);
  const pngSize = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const webpSize = (f) => { // lossless WebP: 14 bit width and height right after the VP8L signature
    const b = fs.readFileSync(f), at = b.indexOf('VP8L') + 9, v = b.readUInt32LE(at);
    return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
  };
  const src = fs.readFileSync(path.resolve('client', game, `${game}.js`), 'utf8');
  return { fs, path, dir, SHEETS, SPRITES, pngSize, webpSize, src, keys: keysOf(src, fs, path), extra };
};
const spriteKeys = (src, name) => [...src.match(new RegExp(`const ${name} = \\{(.*?)\\n\\};`, 's'))[1].matchAll(/\b(\w+): \[/g)].map((m) => m[1]);

test('phone sheets: every sprite of the village is packed, in the size of its PNG, inside its sheet', async () => {
  const p = await sheetPlan('village', (src) => spriteKeys(src, 'SPR'));
  assert.ok(p.keys.length > 70);
  for (const k of p.keys) {
    const e = p.SPRITES[k];
    assert.ok(e, `${k} is not in a sheet`);
    const [id, x, y, w, h] = e;
    assert.deepEqual([w, h], p.pngSize(p.path.resolve('client/assets/herpderp', `${k}.png`)), `${k}: size`);
    const [sw, sh] = p.webpSize(p.path.join(p.dir, p.SHEETS[id].file));
    assert.ok(x >= 0 && y >= 0 && x + w <= sw && y + h <= sh, `${k} lies inside ${id}`);
  }
});

test('phone sheets: a fresh village needs only group a, the castle has a sheet of its own', async () => {
  const p = await sheetPlan('village', (src) => spriteKeys(src, 'SPR'));
  const group = (k) => p.SHEETS[p.SPRITES[k][0]].group;
  const spr = (id) => p.src.match(new RegExp(`id: '${id}', spr: '(\\w+)'`))[1];
  const first = ['tex_grass', 'tex_lush', 'tex_cobble', 'tex_dirt', 'tex_water', 'pine', 'oak', 'hen', 'coins', 'peasant_walk1', 'sheep_idle1', 'goose_walk1',
    ...[...R.ghostIds(R.freshState()), 'acker'].map(spr)];
  for (const k of first) assert.equal(group(k), 'a', `${k} is part of the first picture`);
  assert.equal(group('keep'), 'keep');
  const keepSheets = Object.entries(p.SPRITES).filter(([, v]) => p.SHEETS[v[0]].group === 'keep');
  assert.deepEqual(keepSheets.map(([k]) => k), ['keep']);
});

test('phone sheets: the sheets are made from the PNGs as they are now (rerun scripts/make-phone-sheets.py after a redraw)', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { createHash } = await import('node:crypto');
  const { SOURCE } = await import('../client/village/img/sheets.js');
  const keys = spriteKeys(fs.readFileSync('client/village/village.js', 'utf8'), 'SPR').sort();
  const h = createHash('sha1');
  for (const k of keys) h.update(Buffer.concat([Buffer.from(k), fs.readFileSync(path.resolve('client/assets/herpderp', `${k}.png`))]));
  assert.equal(h.digest('hex').slice(0, 16), SOURCE);
});

// --- sheet loader (client/village/sheets.js): what the detail card and the tap test rely on ---
async function withFakeDom(fn) {
  const old = { document: globalThis.document, Image: globalThis.Image };
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }) }) };
  globalThis.Image = class { set src(v) { this._src = v; setTimeout(() => (/fail/.test(v) ? this.onerror?.() : this.onload?.()), 0); } };
  try { return await fn(); } finally { Object.assign(globalThis, old); }
}
const SH = { a0: { group: 'a', file: 'a0.webp' }, b0: { group: 'b', file: 'b0.webp' }, f0: { group: 'f', file: 'fail.webp' } };
const SP = { one: ['a0', 0, 0, 4, 3], two: ['b0', 0, 0, 8, 6], three: ['f0', 0, 0, 2, 2] };

test('sheet loader: onLoad runs for a group that arrives by sprites.want, not only by load()', async () => {
  const { createSprites } = await import('../client/village/sheets.js');
  await withFakeDom(async () => {
    const got = [];
    const s = createSprites(SH, SP, 'img/', (g) => got.push(g));
    s.want('two'); // as setIcon does: nobody awaits the promise
    assert.equal(s.img.two, undefined);
    await s.load('b');
    assert.deepEqual(got, ['b']);
    assert.ok(s.img.two);
  });
});

test('sheet loader: onLoad stays quiet for a failed group, a throwing callback does not fail the load', async () => {
  const { createSprites } = await import('../client/village/sheets.js');
  await withFakeDom(async () => {
    const got = [];
    const s = createSprites(SH, SP, 'img/', (g) => { got.push(g); if (g === 'a') throw new Error('boom'); });
    assert.equal(await s.load('f'), false);
    assert.deepEqual(got, []);
    assert.equal(await s.load('a'), true);
    assert.deepEqual(got, ['a']);
  });
});

test('sheet loader: size() knows a sprite before its sheet is in (the tap box of a loading building)', async () => {
  const { createSprites } = await import('../client/village/sheets.js');
  const s = createSprites(SH, SP);
  assert.deepEqual(s.size('two'), [8, 6]);
  assert.equal(s.size('nope'), null);
});
