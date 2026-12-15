import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// The browser loads ../shared/ from the site root (client/js -> /shared); map it for Node.
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('../shared/') && ctx.parentURL?.includes('/client/js/')) spec = new URL('../' + spec, ctx.parentURL).href;
  return next(spec, ctx);
}`)}`);
const { GuestView } = await import('../client/js/view.js');

const snap = (t, x) => ({
  t, kills: 0, result: null, players: [{ id: 'p1', x: 0, y: 0, s: { speed: 4 }, weapons: [], seq: 0, alive: true }],
  enemies: [{ id: 7, type: 'rat', x, y: 0 }], gems: [], shots: [], hostile: [], lobs: [], zones: [], pickups: [], events: [],
});

// An enemy walking at 2 tiles/s, snapshots every 1/12 s that arrive up to 40 ms late.
function run(jitter) {
  const v = new GuestView('p1');
  const SPEED = 2, GAP = 1 / 12;
  let rnd = 1;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const arrivals = [];
  for (let k = 0; k < 120; k++) arrivals.push({ at: (k * GAP + rand() * jitter) * 1000, t: k * GAP });
  arrivals.sort((a, b) => a.at - b.at);
  let enemy = null, prevX = null;
  const steps = [];
  let ai = 0;
  for (let now = 0; now < 9500; now += 1000 / 60) {
    while (ai < arrivals.length && arrivals[ai].at <= now) { const a = arrivals[ai++]; v.apply(snap(a.t, a.t * SPEED), a.at); }
    if (!v.enemies.length) continue;
    v.advance(1 / 60, { mx: 0, my: 0 }, now);
    enemy = v.enemies[0];
    if (prevX !== null && now > 1500) steps.push(enemy.x - prevX);
    prevX = enemy.x;
  }
  return { steps, view: v, enemy };
}

test('guest view keeps the enemy object across snapshots', () => {
  const v = new GuestView('p1');
  v.apply(snap(0, 0), 0);
  const e = v.enemies[0];
  v.apply(snap(1 / 12, 0.2), 83);
  assert.equal(v.enemies[0], e);
});

test('enemies glide evenly despite late snapshots', () => {
  const { steps } = run(0.04);
  const ideal = 2 / 60;
  const worst = Math.max(...steps.map((s) => Math.abs(s - ideal)));
  // without the buffer a late snapshot froze the figure (step 0) and the next one jumped
  assert.ok(steps.every((s) => s > 0), 'never stops or walks back');
  assert.ok(worst < ideal * 0.6, `frame step off by at most 60 % (was ${(worst / ideal * 100).toFixed(0)} %)`);
});

test('guest draws figures only a little behind the host', () => {
  const { view } = run(0.02);
  assert.ok(view.delay() < 0.2, `delay ${view.delay()}`);
});

test('the own hero is not moved by the buffer', () => {
  const v = new GuestView('p1');
  v.apply(snap(0, 0), 0);
  v.advance(0.5, { mx: 1, my: 0 }, 500);
  assert.equal(v.player('p1').x, 2);
});
