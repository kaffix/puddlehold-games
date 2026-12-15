import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, TICK } from '../shared/game.js';
import { partyScale, PARTY_SCALING } from '../shared/scaling.js';
import { CREEPS } from '../shared/data.js';
import { bossMechanics } from '../shared/bosses.js';

const run = (g, sec) => { for (let t = 0; t < sec; t += TICK) g.step(TICK); };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('party scale follows the formulas for 1 to 4 heroes', () => {
  for (let n = 1; n <= 4; n++) {
    const s = partyScale(n);
    close(s.hp, 1 + PARTY_SCALING.hp * (n - 1));
    close(s.dmg, 1 + PARTY_SCALING.dmg * (n - 1));
    close(s.spawn, 1 + PARTY_SCALING.spawn * (n - 1));
    close(s.reward, 1 + PARTY_SCALING.reward * (n - 1));
    assert.equal(s.bossCd, n >= 3 ? 0.85 : 1);
  }
  assert.deepEqual(partyScale(0), partyScale(1));
  assert.equal(PARTY_SCALING.bossCdFrom, 3);
});

const party = (n) => {
  const g = new Game({ seed: 5, firstWaveDelay: 1e9 });
  for (let i = 0; i < n; i++) g.addPlayer(`p${i}`, `P${i}`, 'karl');
  return g;
};

test('spawned enemies get party HP, damage and gold', () => {
  for (const n of [1, 2, 4]) {
    const g = party(n);
    const u = g.spawnCreep('peasant', 60, 60, 'main');
    const s = partyScale(n);
    assert.equal(u.maxHp, Math.round(CREEPS.peasant.hp * s.hp));
    close(u.dmg, CREEPS.peasant.dmg * s.dmg);
    assert.equal(u.gold, Math.round(CREEPS.peasant.gold * s.reward));
  }
});

test('waves grow with the party', () => {
  const size = (n) => { const g = party(n); let k = 0; for (let w = 1; w <= 30; w++) k += g.waveComposition(w).length; return k; };
  assert.ok(size(2) > size(1));
  assert.ok(size(4) > size(2));
  const ratio = size(4) / size(1);
  const want = 1 + 3 * PARTY_SCALING.spawn;
  assert.ok(ratio > want - 0.1 && ratio < want + 0.1, `ratio ${ratio}`);
});

test('a join or leave rescales living enemies and keeps their health percent', () => {
  const g = party(1);
  const u = g.spawnCreep('landsknecht', 60, 60, 'main');
  u.hp = u.maxHp / 2;
  const base = u.maxHp, dmg = u.dmg;
  g.addPlayer('p1', 'P1', 'robin');
  close(u.maxHp, base * (1 + PARTY_SCALING.hp));
  close(u.hp / u.maxHp, 0.5);
  close(u.dmg, dmg * (1 + PARTY_SCALING.dmg));
  g.removePlayer('p1');
  close(u.maxHp, base);
  close(u.dmg, dmg);
});

test('bosses use their patterns 15 % sooner from three heroes on', () => {
  const aoeCd = (n) => {
    const g = party(n);
    const h = g.heroOf('p0');
    const b = g.spawnCreep('barbarossa', 60, 60, 'garden1');
    h.zone = 'garden1'; h.x = 61; h.y = 60;
    b.target = h.id; b.heavyT = 99; b.aoeT = 0; b.specialT = 99;
    bossMechanics(g, b, TICK);
    return b.aoeT;
  };
  close(aoeCd(2), 8);
  close(aoeCd(3), 8 * 0.85);
  close(aoeCd(4), 8 * 0.85);
});
