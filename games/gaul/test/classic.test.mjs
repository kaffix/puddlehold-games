import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../js/sim.js';
import { CLASSIC, newRun, runStep, runScore, runLeft } from '../js/classic.js';
import { buildPayload } from '../js/chronik.js';

test('a classic run counts income and sales, ends after 15 minutes with the bonus', () => {
  const g = createGame(CLASSIC.seed), run = newRun();
  runStep(run, g, 0);
  g.taler += 160; g.events = [{ type: 'sold', price: 160 }];
  runStep(run, g, 1);
  g.taler -= 25; g.events = [];
  runStep(run, g, 1);
  assert.equal(run.earned, 160);
  assert.equal(run.sold, 1);
  run.t = CLASSIC.time - 0.5;
  assert.equal(runStep(run, g, 1), 'win');
  assert.equal(runStep(run, g, 1), null, 'only once');
  assert.equal(runScore(run), 160 + CLASSIC.perHorse + CLASSIC.finish);
  assert.equal(runLeft(run), 0);
});

test('losing all horseshoes ends the run without the bonus', () => {
  const g = createGame(CLASSIC.seed), run = newRun();
  g.lives = 1; g.player.hp = 1;
  runStep(run, g, 0);
  // the watch knocks the thief down: the last life is gone
  g.guards.push({ x: g.player.x, y: g.player.y, heading: 0, phase: 0, chasing: true, tx: 0, ty: 0, wait: 0, knocked: 0, r: 0.3, stuck: 0, hitCool: 0 });
  g.wanted = 1;
  let over = null;
  for (let i = 0; i < 60 && !over; i++) { step(g, {}); over = runStep(run, g, 1 / 30); }
  assert.equal(over, 'loss');
  assert.equal(runScore(run), 0);
});

// the worker scores kills + wave * 25 + 1500 on a win (worker/test/scores.test.js checks that side;
// the gaul CI checks out only the game, so the worker is not imported here)
test('the report carries what the Chronik worker scores', () => {
  const run = { t: 900, earned: 3210, sold: 17, over: 'win' };
  const body = buildPayload({ dur: run.t, result: run.over, earned: run.earned, sold: run.sold });
  assert.equal(body.game, 'gaul');
  assert.equal(body.mode, 'single');
  assert.equal(body.result, 'win');
  assert.equal(body.kills, run.earned);
  assert.equal(body.wave, run.sold);
  assert.equal(body.kills + body.wave * 25 + (body.result === 'win' ? 1500 : 0), runScore(run));
  assert.equal(buildPayload({ dur: 30, result: 'loss', earned: 0, sold: 0 }), null, 'too short to report');
});
