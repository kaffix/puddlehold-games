// Sound engine checks without a browser: a small fake AudioContext records the node graph.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, CREEPS } from '../shared/data.js';
import { SOUNDS, ALIASES } from '../client/js/audio/catalog.js';
import { SoundEngine, inZone } from '../client/js/audio/sound-engine.js';
import { playEvents } from '../client/js/audio/events.js';
import { readFileSync } from 'node:fs';

class Param {
  constructor(v = 0) { this.value = v; this.max = 0; this.events = 0; }
  rec(v) { this.events++; if (!Number.isFinite(v)) throw new Error(`non-finite param value ${v}`); this.max = Math.max(this.max, Math.abs(v)); return this; }
  setValueAtTime(v) { return this.rec(v); }
  linearRampToValueAtTime(v) { return this.rec(v); }
  exponentialRampToValueAtTime(v) { if (v <= 0) throw new Error('exp ramp to <= 0'); return this.rec(v); }
  setTargetAtTime(v) { return this.rec(v); }
  cancelScheduledValues() { return this; }
}

class Node {
  constructor(ctx, kind) {
    this.ctx = ctx; this.kind = kind; this.outs = [];
    for (const p of ['gain', 'frequency', 'detune', 'Q', 'pan', 'playbackRate', 'offset', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[p] = new Param(p === 'gain' ? 1 : 0);
    ctx.nodes.push(this);
  }
  connect(n) { this.outs.push(n); return n; }
  disconnect() { this.outs = []; }
  start(t = 0) { this.startT = t; }
  stop(t) { this.stopT = t; this.ctx.lastStop = Math.max(this.ctx.lastStop, t); }
  setPeriodicWave() {}
}

class FakeCtx {
  constructor() { this.sampleRate = 8000; this.currentTime = 0; this.state = 'running'; this.nodes = []; this.lastStop = 0; this.destination = new Node(this, 'dest'); }
  createBuffer(ch, len) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { getChannelData: (i) => d[i] }; }
  createPeriodicWave() { return {}; }
}
for (const k of ['Gain', 'Oscillator', 'BiquadFilter', 'BufferSource', 'StereoPanner', 'DynamicsCompressor', 'Convolver', 'WaveShaper', 'Delay', 'ConstantSource']) {
  FakeCtx.prototype[`create${k}`] = function () { return new Node(this, k); };
}

const engine = () => new SoundEngine({ ctx: new FakeCtx() });

test('every hero ability has its own sound', () => {
  const missing = [];
  for (const h of Object.values(HEROES)) for (const ab of h.abilities) if (!SOUNDS[ab]) missing.push(ab);
  assert.deepEqual(missing, []);
  assert.equal(Object.values(HEROES).flatMap((h) => h.abilities).length, 40);
});

test('boss mechanics and creep deaths are covered', () => {
  const src = readFileSync(new URL('../shared/bosses.js', import.meta.url), 'utf8');
  // Boss fx carry their own ability key; telegraph-only keys are covered by the alarm.
  const keys = [...new Set([...src.matchAll(/k: 'fx'[^}]*ab: '(boss\w+)'/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 8);
  for (const k of keys) assert.ok(SOUNDS[k], `boss sound ${k}`);
  for (const ty of Object.keys(CREEPS)) assert.ok(SOUNDS[`die_${ty}`] || CREEPS[ty].boss, `death ${ty}`);
});

test('aliases point at real sounds', () => {
  for (const [a, k] of Object.entries(ALIASES)) assert.ok(SOUNDS[k], `${a} -> ${k}`);
});

test('every sound builds a valid graph, stays short and quiet enough', () => {
  for (const [name, fn] of Object.entries(SOUNDS)) {
    const se = engine();
    const before = se.G.ctx.nodes.length;
    se.S.end = 0;
    const out = se.G.ctx.createGain();
    fn(se.S, out, 0);
    const made = se.G.ctx.nodes.slice(before);
    assert.ok(made.length > 1, `${name} creates nodes`);
    assert.ok(se.S.end > 0.02 && se.S.end < 3.5, `${name} length ${se.S.end}`);
    // No single envelope peaks above 0.5; the sum is handled by the limiter.
    const peak = Math.max(...made.filter((n) => n.kind === 'Gain').map((n) => n.gain.max));
    assert.ok(peak <= 0.5, `${name} envelope peak ${peak}`);
    for (const n of made) if (n.kind === 'Oscillator' || n.kind === 'BufferSource') assert.ok(n.stopT > 0, `${name} stops its sources`);
  }
});

test('playSound accepts the spec names and refuses unknown ones', () => {
  const se = engine();
  assert.equal(se.playSound('taxEvasionShot'), true);
  assert.equal(se.playSound('redTelegraphAlarm', { at: 1 }), true);
  assert.equal(se.playSound('noSuchSound'), false);
});

test('300 simultaneous effects stay under the voice cap', () => {
  const se = engine();
  let played = 0;
  for (let i = 0; i < 300; i++) if (se.playSound(['die_peasant', 'hit_arrow', 'smash', 'meteor', 'swing_karl'][i % 5], { at: 0, x: i % 10, y: 0, cam: { x: 0, y: 0 }, prio: 0 })) played++;
  assert.ok(played <= 8, `crowd burst ${played}`);
  // Important sounds still get through, stealing crowd voices if needed.
  assert.equal(se.playSound('heroDown', { at: 0, global: true, prio: 3 }), true);
  assert.ok(se.voices.length <= 28);
});

test('mute silences output and is remembered in prefs', () => {
  const se = engine();
  se.setMuted(true);
  assert.equal(se.playSound('uiClick'), false);
  assert.equal(se.prefs.muted, true);
  se.setMuted(false);
  se.setMasterVolume(2);
  assert.equal(se.getMasterVolume(), 1);
});

test('telegraph alarm only near a hostile zone, one at a time, and it gives up', () => {
  const se = engine();
  se.setListener({ x: 20, y: 20 });
  se.addTelegraph({ side: 'enemy', kind: 'danger', shape: 'circle', x: 0, y: 0, r: 3, d: 10 }, 0);
  se.tick(0);
  assert.equal(se.alarm.active, false, 'far away: no alarm');
  se.setListener({ x: 3.5, y: 0 });
  // Two overlapping zones still give a single alarm.
  se.addTelegraph({ side: 'enemy', kind: 'danger', shape: 'circle', x: 1, y: 0, r: 3, d: 10 }, 0);
  for (let t = 0; t <= 1; t += 0.05) se.tick(t);
  assert.equal(se.alarm.active, true);
  assert.ok(se.alarm.pulses >= 4 && se.alarm.pulses <= 6, `4 pulses per second, got ${se.alarm.pulses}`);
  for (let t = 1; t <= 6; t += 0.05) se.tick(t);
  assert.ok(se.alarm.pulses <= 13, `stops after 3 s, got ${se.alarm.pulses}`);
  // Friendly zones never alarm.
  const se2 = engine();
  se2.setListener({ x: 0, y: 0 });
  assert.equal(se2.addTelegraph({ side: 'ally', kind: 'danger', shape: 'circle', x: 0, y: 0, r: 3, d: 2 }, 0), null);
  assert.equal(se2.addTelegraph({ side: 'ally', kind: 'heal', shape: 'circle', x: 0, y: 0, r: 3, d: 2 }, 0), 'heal');
});

test('cone zones respect their angle', () => {
  const z = { x: 0, y: 0, r: 5, shape: 'cone', a: 0, w: 60 };
  assert.equal(inZone(z, { x: 4, y: 0 }), true);
  assert.equal(inZone(z, { x: 0, y: 4 }), false);
  assert.equal(inZone(z, { x: -4, y: 0 }), false);
  const line = { x: 0, y: 0, r: 10, shape: 'line', a: 90, w: 2 };
  assert.equal(inZone(line, { x: 0, y: 8 }), true);
  assert.equal(inZone(line, { x: 3, y: 8 }), false);
  const ring = { x: 0, y: 0, r: 7, r2: 2.5, shape: 'ring' };
  assert.equal(inZone(ring, { x: 1, y: 0 }, 1.2), false);
  assert.equal(inZone(ring, { x: 5, y: 0 }, 1.2), true);
});

test('boss telegraphs have a wind-up and an impact sound', () => {
  const src = readFileSync(new URL('../shared/bosses.js', import.meta.url), 'utf8');
  for (const k of ['bossShockwave', 'bossMortar', 'bossIndulgence', 'bossCharge', 'bossStampede', 'bossCoinRing', 'bossSweep', 'bossHonk']) {
    assert.ok(src.includes(`'${k}'`), `${k} still used by bosses.js`);
    assert.ok(SOUNDS[k] && SOUNDS[`${k}.hit`], `sounds for ${k}`);
  }
});

test('impacts find the boss telegraph they belong to', () => {
  const se = engine();
  se.addPending({ ab: 'bossCharge', shape: 'line', x: 0, y: 0, r: 10, a: 0, w: 2, d: 1.5 }, 0);
  assert.equal(se.takePending(9, 0, 0.5), null, 'too early');
  assert.equal(se.takePending(9, 0, 1.5), 'bossCharge');
  assert.equal(se.takePending(9, 0, 1.6), null, 'used up');
});

test('a crowd of the same death stacks up to three copies', () => {
  const se = engine();
  let n = 0;
  for (let i = 0; i < 5; i++) if (se.playSound('die_peasant', { at: 1, global: true, prio: 0 })) n++;
  assert.equal(n, 3);
  assert.equal(se.playSound('castleBell', { at: 1, global: true }), true);
});

test('a broken event does not stop the others', () => {
  const se = engine();
  const before = se.total;
  playEvents(se, [{ k: 'fx', get n() { throw new Error('boom'); } }, { k: 'chat', name: 'x', text: 'hi' }, { k: 'bark', key: 'bark.blackKnight.legs' }], { x: 0, y: 0 }, 'p1');
  assert.equal(se.total - before, 2);
});

test('a boss telegraph plays its wind-up, the impact its hit', () => {
  const se = engine();
  playEvents(se, [{ k: 'tele', side: 'enemy', src: 9, shape: 'circle', x: 0, y: 0, r: 4.5, d: 1.5, kind: 'danger', ab: 'bossShockwave' }], { x: 0, y: 0 }, 'p1');
  assert.equal(se.voices.at(-1).name, 'bossShockwave');
  se.G.ctx.currentTime = 1.5;
  playEvents(se, [{ k: 'fx', n: 'slam', x: 0, y: 0, r: 4.5 }], { x: 0, y: 0 }, 'p1');
  assert.equal(se.voices.at(-1).name, 'bossShockwave.hit');
});

test('saving audio prefs keeps fields other games store in ph.audio', () => {
  const m = new Map([['ph.audio', JSON.stringify({ sfxOn: false, master: 0.3 })]]);
  const prev = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
  try {
    const e = new SoundEngine();
    assert.equal(e.prefs.master, 0.3);
    e.setMuted(true);
    const saved = JSON.parse(m.get('ph.audio'));
    assert.equal(saved.sfxOn, false);
    assert.equal(saved.muted, true);
    assert.equal(saved.master, 0.3);
  } finally {
    globalThis.localStorage = prev;
  }
});
