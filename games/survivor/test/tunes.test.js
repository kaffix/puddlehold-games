// The shared Puddlehold music (vendor/puddlehold-music/tunes.js) against a fake audio context:
// every mood, flavor and jingle schedules valid notes. Copies are checked by .github/workflows/music.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Tunes, MOODS, FLAVORS, JINGLES, moodOf } from '../client/vendor/puddlehold-music/tunes.js';

function fakeCtx() {
  const bad = [];
  let nodes = 0;
  const param = (v = 0) => ({
    value: v,
    setValueAtTime(x, t) { if (!Number.isFinite(x) || !Number.isFinite(t)) bad.push(['set', x, t]); },
    linearRampToValueAtTime(x, t) { if (!Number.isFinite(x) || !Number.isFinite(t)) bad.push(['lin', x, t]); },
    exponentialRampToValueAtTime(x, t) { if (!(x > 0) || !Number.isFinite(t)) bad.push(['exp', x, t]); },
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => { nodes++; return { connect: (n) => n, disconnect() {}, start() {}, stop() {}, ...extra }; };
  const ctx = {
    currentTime: 0, sampleRate: 8000,
    createGain: () => node({ gain: param(1) }),
    createOscillator: () => node({ frequency: param(440), detune: param(0), type: 'sine' }),
    createBiquadFilter: () => node({ frequency: param(350), Q: param(1), type: 'lowpass' }),
    createBufferSource: () => node({ buffer: null, loop: false }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
  };
  return { ctx, bad, count: () => nodes };
}

test('every mood and flavor schedules valid notes and keeps time', () => {
  for (const flavor of FLAVORS) for (const mood of MOODS) {
    const f = fakeCtx();
    const tn = new Tunes(f.ctx, f.ctx.createGain(), { flavor, mood });
    tn.start(0);
    tn.schedule(60);
    assert.deepEqual(f.bad, [], `${flavor}/${mood}`);
    assert.ok(f.count() > 200, `${flavor}/${mood} plays notes`);
    assert.ok(tn.next >= 60 && tn.next < 60.5, `${flavor}/${mood} clock`);
    assert.equal(tn.mood, mood);
  }
});

test('mood changes wait for the next bar, jingles return their length', () => {
  const f = fakeCtx();
  const tn = new Tunes(f.ctx, f.ctx.createGain(), { mood: 'calm' });
  tn.start(0);
  tn.schedule(1);
  tn.setMood('boss');
  assert.equal(tn.mood, 'calm');
  tn.schedule(5);
  assert.equal(tn.mood, 'boss');
  for (const j of JINGLES) assert.ok(tn.jingle(j) > 1, j);
  assert.deepEqual(f.bad, []);
  assert.equal(moodOf(0), 'calm');
  assert.equal(moodOf(2), 'boss');
});
