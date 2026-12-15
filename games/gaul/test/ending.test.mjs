import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, raise, MAX_WANTED } from '../js/sim.js';
import { GANGS, BURGBERG } from '../js/gangs.js';
import { LANDS } from '../js/lands.js';
import { newProgress, loadProgress, coupReady, coupDone, endOpen, chooseEnd, raiseGrade, MAX_GRADE } from '../js/coup.js';
import { applyRules, endStep, fameMul, TOLL } from '../js/ending.js';
import { newRun, runStep, runScore } from '../js/classic.js';
import { DAILY, dailyOf, dailyStep, dayKey } from '../js/daily.js';
import { buildPayload } from '../js/chronik.js';

const LAST = LANDS.length - 1;
function finished() {
  const pr = newProgress();
  pr.open = LAST; pr.at = LAST;
  pr.earned = LANDS.map((L) => L.goal);
  for (let i = 0; i <= LAST; i++) coupDone(pr, i);
  return pr;
}

test('the Great Coup asks for an end; a new coup lets you choose again', () => {
  const pr = finished();
  assert.ok(endOpen(pr));
  assert.equal(chooseEnd(pr, 'nonsense'), false);
  assert.ok(chooseEnd(pr, 'sold', 2));
  assert.equal(pr.endGang, 2);
  assert.equal(endOpen(pr), false);
  assert.equal(coupReady(pr, LAST), false, 'not again before the goal is earned once more');
  pr.earned[LAST] += LANDS[LAST].goal;
  assert.ok(coupReady(pr, LAST));
  coupDone(pr, LAST);
  assert.ok(endOpen(pr));
  assert.equal(coupReady(pr, LAST), false);
  assert.ok(chooseEnd(pr, 'free'));
  // stored and loaded
  const back = loadProgress(JSON.stringify(pr));
  assert.equal(back.end, 'free');
  assert.equal(loadProgress({ ...pr, end: 'evil', grade: 99 }).end, null);
  assert.equal(loadProgress({ ...pr, grade: 99 }).grade, MAX_GRADE);
});

test('the ends change the world', () => {
  const pr = finished();
  chooseEnd(pr, 'free');
  const free = createGame(7, 0);
  applyRules(free, pr);
  assert.equal(free.rules.end, 'free');
  assert.ok(free.rules.patrol < 1 && free.rules.folkQuiet);
  chooseEnd(pr, 'sold', 1);
  const sold = createGame(7, 0);
  applyRules(sold, pr);
  for (let d = 0; d < 8; d++) if (d !== BURGBERG) assert.equal(sold.turf[d], 1);
  assert.ok(sold.rep[1] > 0 && sold.rep[0] < 0 && sold.rep[2] < 0);
  chooseEnd(pr, 'lord');
  const lord = createGame(7, 0);
  applyRules(lord, pr);
  const t0 = lord.taler;
  lord.events = [];
  endStep(lord, TOLL.every + 1);
  assert.equal(lord.taler - t0, TOLL.pay);
  // no end chosen: nothing changes
  const plain = createGame(7, 0);
  applyRules(plain, newProgress());
  assert.equal(plain.rules.end, null);
  assert.equal(plain.rules.patrol, 1);
});

test('wanted-poster grades: lands from the start, seven forks, fewer horses, more fame', () => {
  const pr = finished();
  assert.equal(raiseGrade(pr), false, 'only after an end');
  chooseEnd(pr, 'free');
  assert.ok(raiseGrade(pr));
  assert.equal(pr.grade, 1);
  assert.equal(pr.open, 0);
  assert.deepEqual(pr.coup, LANDS.map(() => false));
  assert.equal(pr.end, null);
  assert.ok(fameMul(pr) > 1);
  const base = createGame(7, 0), hard = createGame(7, 0);
  applyRules(base, newProgress());
  applyRules(hard, { ...pr, grade: 5 });
  assert.equal(hard.rules.maxWanted, MAX_WANTED + 1);
  assert.ok(hard.horses.length < base.horses.length);
  for (let i = 0; i < 10; i++) raise(hard, 1, 'test');
  assert.equal(hard.wanted, 7);
  for (let i = 0; i < 10; i++) raise(base, 1, 'test');
  assert.equal(base.wanted, MAX_WANTED);
  for (let i = 0; i < 30; i++) step(hard, {});
});

test('daily raid: the same draw for everyone on a day, the task pays once', () => {
  const a = dailyOf('20261115'), b = dailyOf('20261115'), c = dailyOf('20261116');
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(dayKey(new Date('2026-11-15T23:30:00Z')), '20261115');
  for (let i = 0; i < 40; i++) {
    const d = dailyOf(`2026${String(1 + (i % 12)).padStart(2, '0')}${String(1 + i % 28).padStart(2, '0')}`);
    assert.notEqual(d.district, BURGBERG);
    assert.ok(d.need > 0);
  }
  const g = createGame(a.seed, 0);
  const run = Object.assign(newRun(DAILY.time, DAILY.finish), { daily: { ...a, task: 'watch', need: 2 }, task: 0 });
  runStep(run, g, 0);
  g.events = [{ type: 'knock', who: 'guard' }, { type: 'knock', who: 'peasant' }];
  dailyStep(run, g);
  assert.equal(run.task, 1);
  const t0 = g.taler;
  g.events = [{ type: 'knock', who: 'guard' }];
  dailyStep(run, g);
  assert.ok(run.taskDone);
  assert.equal(g.taler - t0, DAILY.bonus);
  dailyStep(run, g);
  assert.equal(g.taler - t0, DAILY.bonus, 'once');
  runStep(run, g, 1);
  run.t = DAILY.time;
  assert.equal(runStep(run, g, 0.1), 'win');
  assert.equal(runScore(run), DAILY.bonus + DAILY.finish);
  // the report names the day and keeps the raid out of the classic list
  const body = buildPayload({ dur: 600, result: 'win', earned: 900, sold: 3, daily: a.day });
  assert.deepEqual(body.extra, { daily: a.day, var: 'daily' });
  assert.deepEqual(buildPayload({ dur: 600, result: 'win', earned: 900, sold: 3 }).extra, {});
});
