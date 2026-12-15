import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, DT } from '../shared/game.js';
import { REVIVE_TIME, REVIVE_HP, BUDDY_RANGE, BUDDY_DMG, WEAPONS, MOVE_MAX } from '../shared/data.js';
import { encodeSnapshot, decodeSnapshot, eventsFor, VIEW_R } from '../shared/snapshot.js';
import { botInput, botChoice } from '../shared/bot.js';

const quiet = (g) => { g.spawn = () => {}; return g; };
const steps = (g, secs, each = () => {}) => { for (let i = 0; i < Math.round(secs / DT); i++) { each(); g.step(); } };

function group(n = 2) {
  const g = quiet(new Game({ seed: 3 }));
  for (let i = 0; i < n; i++) g.addPlayer({ id: `p${i}`, name: `P${i}`, hero: 'karl' });
  return g;
}

test('a fallen hero in a group becomes a ghost, not the end of the night', () => {
  const g = group(2);
  const [a, b] = g.players;
  b.x = 10; b.y = 0;
  g.hurtPlayer(a, 10000);
  assert.equal(a.alive, false);
  assert.equal(a.ghost, true);
  g.step();
  assert.equal(g.result, null);
  // ghosts walk
  g.setInput('p0', { mx: 1, my: 0 });
  const x0 = a.x;
  g.step();
  assert.ok(a.x > x0);
});

test('alone there are no ghosts: falling ends the night', () => {
  const g = quiet(new Game({ seed: 1 }));
  const p = g.addPlayer({ id: 'me', hero: 'robin' });
  g.hurtPlayer(p, 10000);
  assert.equal(p.ghost, false);
  g.step();
  assert.equal(g.result, 'loss');
});

test('allies revive the fallen at their grave, walking away resets', () => {
  const g = group(2);
  const [a, b] = g.players;
  a.x = 0; a.y = 0;
  g.hurtPlayer(a, 10000);
  assert.deepEqual(a.grave, { x: 0, y: 0 });
  // the ghost roams off; only the grave counts
  a.x = 20; a.y = 20;
  b.x = 1; b.y = 0;
  steps(g, REVIVE_TIME * 0.5);
  assert.ok(a.ghost && a.reviveT > 0);
  b.x = 6;
  steps(g, REVIVE_TIME);
  assert.equal(a.reviveT, 0);
  b.x = a.x + 1; b.y = a.y; // next to the ghost, far from the grave
  steps(g, REVIVE_TIME + 0.5);
  assert.equal(a.ghost, true);
  b.x = 1; b.y = 0;
  g.events.length = 0;
  const seq = a.seq;
  steps(g, REVIVE_TIME + 0.1);
  assert.equal(a.alive, true);
  assert.equal(a.ghost, false);
  assert.equal(a.grave, null);
  assert.deepEqual([a.x, a.y], [0, 0]); // rises at the grave
  assert.equal(a.seq, seq + 1);
  assert.equal(a.hp, Math.round(a.maxHp * REVIVE_HP));
  assert.ok(a.invulnT > 0);
  assert.ok(g.events.some((e) => e.t === 'revive' && e.id === 'p0'));
  // a claim from before the revive does not drag the hero back to where the ghost was
  g.setInput('p0', { mx: 0, my: 0, x: 20, y: 20, sq: seq });
  g.step();
  assert.ok(Math.hypot(a.x, a.y) < 0.01);
});

test('the night is lost when every hero is down', () => {
  const g = group(3);
  for (const p of g.players) g.hurtPlayer(p, 10000);
  g.step();
  assert.equal(g.result, 'loss');
});

test('side by side: an ally close by adds damage', () => {
  const g = group(2);
  const [a, b] = g.players;
  b.x = BUDDY_RANGE - 0.5; b.y = 0; a.x = 0; a.y = 0;
  g.step();
  assert.equal(a.buddy, true);
  b.x = BUDDY_RANGE + 2;
  g.step();
  assert.equal(a.buddy, false);
  // a hit with the buddy flag deals BUDDY_DMG times as much
  const hit = (buddy) => {
    const h = quiet(new Game({ seed: 5 }));
    const p = h.addPlayer({ id: 'x', hero: 'jeanne' });
    h.addPlayer({ id: 'y', hero: 'karl' }).x = buddy ? 1 : 50;
    h.step();
    const e = h.addEnemy('landsknecht', 0.5, 0);
    const hp = e.hp;
    h.rebuildGrid();
    p.weapons[0].tickT = 0;
    h.fire(p, p.weapons[0], DT);
    return hp - e.hp;
  };
  const base = WEAPONS.flamme.lv.dmg[0];
  assert.ok(Math.abs(hit(true) / hit(false) - BUDDY_DMG) < 0.15, `${hit(true)} vs ${hit(false)} (base ${base})`);
});

test('a guest position claim is followed at a capped speed', () => {
  const g = group(2);
  const b = g.players[1];
  b.x = 0; b.y = 0;
  g.setInput('p1', { mx: 1, my: 0, x: 0.1, y: 0 });
  g.step();
  assert.ok(Math.abs(b.x - 0.1) < 1e-9);
  g.setInput('p1', { mx: 1, my: 0, x: 100, y: 0 }); // teleport attempt
  g.step();
  assert.ok(b.x < 0.1 + b.s.speed * MOVE_MAX * 1.15 * DT + 1e-9);
});

test('a guest who leaves is out of the night but stays in the summary', () => {
  const g = group(2);
  g.removePlayer('p1');
  const p = g.player('p1');
  assert.equal(p.gone, true);
  assert.equal(p.alive, false);
  g.step();
  assert.equal(g.result, null);
  assert.equal(g.summary().players.length, 2);
  assert.equal(g.summary().players[1].gone, true);
});

test('snapshot round trip keeps what the guest draws', () => {
  const g = new Game({ seed: 11 });
  const a = g.addPlayer({ id: 'host', name: 'Anna', hero: 'jeanne' });
  const b = g.addPlayer({ id: 'p1', name: 'Bert', hero: 'robin' });
  steps(g, 90, () => {
    g.setInput('host', botInput(g, a)); g.setInput('p1', botInput(g, b));
    if (a.offer) g.choose('host', botChoice(a.offer));
    g.events.length = 0;
  });
  const buf = encodeSnapshot(g, 'p1', []);
  const s = decodeSnapshot(buf);
  assert.equal(s.players.length, 2);
  const me = s.players.find((p) => p.id === 'p1');
  assert.equal(me.name, 'Bert');
  assert.ok(Math.abs(me.x - b.x) < 0.011);
  assert.ok(Array.isArray(me.weapons) && me.weapons[0].key === 'pfeil');
  assert.equal(me.xpNext, b.xpNext);
  assert.ok(me.s.speed > 0);
  const other = s.players.find((p) => p.id === 'host');
  assert.equal(other.xpNext, 1); // only the own hero carries the details
  const near = g.enemies.filter((e) => e.boss || (e.x - b.x) ** 2 + (e.y - b.y) ** 2 <= VIEW_R ** 2);
  assert.equal(s.enemies.length, near.length);
  for (let i = 0; i < near.length; i++) {
    assert.equal(s.enemies[i].type, near[i].type);
    assert.equal(s.enemies[i].id, near[i].id & 0xffff);
    assert.ok(Math.abs(s.enemies[i].x - near[i].x) < 0.02);
    assert.ok(Math.abs(s.enemies[i].y - near[i].y) < 0.02);
  }
  assert.ok(s.enemies.length > 10, 'some horde to compare');
  assert.equal(s.t.toFixed(1), g.t.toFixed(1));
  assert.equal(s.kills, g.kills);
});

test('a full horde snapshot stays small', () => {
  const g = new Game({ seed: 2 });
  for (let i = 0; i < 8; i++) g.addPlayer({ id: `p${i}`, name: `Spieler${i}`, hero: 'karl' });
  for (let i = 0; i < 400; i++) g.addEnemy('peasant', (i % 20) - 10, Math.floor(i / 20) - 10);
  for (let i = 0; i < 300; i++) g.gems.push({ id: 10000 + i, x: (i % 17) - 8, y: (i % 13) - 6, v: 1 });
  const bytes = encodeSnapshot(g, 'p3', []).byteLength;
  assert.ok(bytes < 9000, `${bytes} bytes`);
});

test('guests get nearby numbers and all hero events', () => {
  const ev = [
    ...Array.from({ length: 100 }, (_, i) => ({ t: 'dmg', x: i % 5, y: 0, v: 3 })),
    { t: 'dmg', x: 100, y: 100, v: 9 },
    { t: 'death', type: 'rat', x: 200, y: 0, vx: 1, vy: 0 },
    { t: 'gem' }, { t: 'gem' },
    { t: 'level', id: 'p1', level: 3 },
    { t: 'fall', id: 'p2', x: 300, y: 300 },
  ];
  const out = eventsFor(ev, 0, 0);
  assert.ok(out.filter((e) => e.t === 'dmg').length <= 25);
  assert.ok(!out.some((e) => e.t === 'dmg' && e.v === 9));
  assert.ok(!out.some((e) => e.t === 'death'));
  assert.equal(out.filter((e) => e.t === 'gem').length, 1);
  assert.ok(out.some((e) => e.t === 'level'));
  assert.ok(out.some((e) => e.t === 'fall'));
});

test('a group of bots plays a whole night without errors', () => {
  const g = new Game({ seed: 9 });
  for (let i = 0; i < 4; i++) g.addPlayer({ id: `b${i}`, name: `B${i}`, hero: ['karl', 'robin', 'hildegard', 'jeanne'][i] });
  for (let i = 0; i < Math.round(600 / DT) && !g.result; i++) {
    for (const p of g.players) {
      g.setInput(p.id, p.ghost ? { mx: 0, my: 0 } : botInput(g, p));
      if (p.offer) g.choose(p.id, botChoice(p.offer));
    }
    g.step();
    g.events.length = 0;
    if (i % 90 === 0) decodeSnapshot(encodeSnapshot(g, 'b1', []));
  }
  assert.ok(g.t > 60);
});

test('a snack break heals every living hero', () => {
  const g = quiet(new Game({ seed: 8 }));
  const a = g.addPlayer({ id: 'a', hero: 'karl' });
  const b = g.addPlayer({ id: 'b', hero: 'karl' });
  b.x = a.x + 20;
  a.hp = a.maxHp / 2; b.hp = b.maxHp / 2;
  g.pickups.push({ id: 999, kind: 'heal', x: a.x, y: a.y });
  g.step();
  assert.ok(a.hp > a.maxHp * 0.75 && b.hp > b.maxHp * 0.75);
  assert.equal(g.pickups.length, 0);
});

test("Hildegard's chamomile aura heals allies close to her, not those far away", () => {
  const g = quiet(new Game({ seed: 9 }));
  const h = g.addPlayer({ id: 'h', hero: 'hildegard' });
  const near = g.addPlayer({ id: 'n', hero: 'karl' });
  const far = g.addPlayer({ id: 'f', hero: 'karl' });
  near.x = h.x + 5; near.y = h.y; far.x = h.x + 20; far.y = h.y;
  near.hp = 50; far.hp = 50;
  steps(g, 2);
  assert.ok(near.hp > 50.9 && near.hp < 51.1, `base regen heals within 6 tiles: ${near.hp}`);
  g.apply(h, { kind: 'gift', key: 'hildegard', lv: 1 });
  near.hp = 50;
  steps(g, 2);
  assert.ok(near.hp > 52.5 && near.hp < 52.7, `gift regen heals too: ${near.hp}`);
  assert.equal(far.hp, 50);
});

test('a late joiner arrives next to a living hero at their average level, picks pending', () => {
  const g = group(2);
  const [a, b] = g.players;
  a.x = 40; a.y = 12; a.level = 9;
  b.level = 6;
  steps(g, 1);
  const c = g.addPlayer({ id: 'late', hero: 'robin' });
  assert.equal(c.level, 7);
  assert.equal(c.pending, 6);
  assert.ok(Math.hypot(c.x - a.x, c.y - a.y) < 2);
  assert.ok(c.invulnT > 0);
  assert.equal(c.slot, 2);
});

test('a slot of a player who left is free for the next one, the summary keeps both', () => {
  const g = group(8);
  steps(g, 1);
  g.removePlayer('p3');
  const c = g.addPlayer({ id: 'late', hero: 'karl' });
  assert.equal(c.slot, 3);
  assert.equal(g.summary().players.length, 9);
  assert.throws(() => g.addPlayer({ id: 'too-many', hero: 'karl' }));
});

test('before the night starts nobody counts as a late joiner', () => {
  const g = group(2);
  g.players[0].level = 5;
  const c = g.addPlayer({ id: 'c', hero: 'karl' });
  assert.equal(c.level, 1);
  assert.equal(c.pending, 0);
});
