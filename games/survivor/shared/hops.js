// Pfützenhüpfer rules: puddle layout, hop physics and scoring. Pure and deterministic, so the
// client, the tests and the balancing sim (scripts/hops-sim.js) run the same code.

export const HOPS = {
  TICK: 1 / 30,     // fixed simulation step (HerpDerp v6)
  ROUND: 45,        // seconds per round
  MAX_TIME: 60,     // bullseyes cannot push the clock above this
  BONUS_TIME: 0.5,  // seconds per bullseye
  SWEEP: 1.0,       // seconds for the power bar to go 0 -> 1 (then it falls back)
  MIN_HOP: 20,      // world units at zero power
  MAX_HOP: 240,     // world units at full power
  STUCK: 1.0,       // seconds stuck in the mud
  BULLSEYE: 0.25,   // inner share of a puddle's half width that counts as bullseye
  MIN_W: 12,        // puddle half widths in steps of 2 (one sprite each: puddle_12 .. puddle_48)
  MAX_W: 48,
  RAMP: 30,         // puddles until the hardest layout
};

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Power bar: rises for SWEEP seconds, falls back, rises again.
export function chargeOf(held) {
  const u = (Math.max(0, held) / HOPS.SWEEP) % 2;
  return u <= 1 ? u : 2 - u;
}
export const hopDistance = (charge) => HOPS.MIN_HOP + charge * (HOPS.MAX_HOP - HOPS.MIN_HOP);
export const chargeFor = (dist) => Math.min(1, Math.max(0, (dist - HOPS.MIN_HOP) / (HOPS.MAX_HOP - HOPS.MIN_HOP)));

// Difficulty grows with the puddle index: narrower puddles, wider and more varied gaps.
export function nextPuddle(r, last, index) {
  const k = Math.min(1, index / HOPS.RAMP);
  const half = (34 - 18 * k) + (r() - 0.5) * 10;
  const w = Math.max(HOPS.MIN_W, Math.min(HOPS.MAX_W, 2 * Math.round(half / 2)));
  const gap = 50 + r() * (60 + 70 * k);
  // the centre distance never exceeds what a full-power hop reaches
  const x = Math.min(last.x + HOPS.MAX_HOP - 10, last.x + last.w + gap + w);
  return { x, w };
}

export function createRun(seed) {
  const g = {
    r: rng(seed),
    puddles: [{ x: 0, w: 44 }],
    x: 0, y: 0, mode: 'stand', t: 0, from: 0, to: 0, h: 0, dur: 0, on: 0,
    charging: false,
    timeLeft: HOPS.ROUND, score: 0, streak: 0, hops: 0, misses: 0, bulls: 0,
    over: false, events: [],
  };
  fill(g);
  return g;
}

function fill(g) {
  while (g.puddles.length - g.on < 7) {
    const last = g.puddles[g.puddles.length - 1];
    g.puddles.push(nextPuddle(g.r, last, g.puddles.length));
  }
}

export function press(g) {
  if (g.over || g.mode !== 'stand') return false;
  g.charging = true;
  return true;
}

// held = seconds the finger was down, measured by the caller at full timer precision.
export function release(g, held) {
  if (g.over || !g.charging) return;
  g.charging = false;
  const c = chargeOf(held);
  g.mode = 'air'; g.t = 0;
  g.from = g.x; g.to = g.x + hopDistance(c);
  g.dur = 0.36 + c * 0.28; g.h = 26 + c * 60;
  g.hops++;
  g.events.push({ type: 'hop', x: g.x, charge: c });
}

export function puddleAt(g, x) {
  return g.puddles.findIndex((p) => Math.abs(p.x - x) <= p.w);
}

function land(g) {
  const x = g.to;
  g.x = x; g.y = 0; g.t = 0;
  const idx = puddleAt(g, x);
  if (idx < 0) {
    g.mode = 'stuck'; g.streak = 0; g.misses++;
    g.events.push({ type: 'mud', x });
    return;
  }
  g.mode = 'stand';
  const p = g.puddles[idx];
  if (idx <= g.on) { g.events.push({ type: 'splash', x, gain: 0 }); return; } // same puddle again
  const jumped = idx - g.on;
  const bull = Math.abs(p.x - x) <= Math.max(4, p.w * HOPS.BULLSEYE);
  let gain = jumped;
  if (bull) {
    gain += 1; g.streak++; g.bulls++;
    g.timeLeft = Math.min(HOPS.MAX_TIME, g.timeLeft + HOPS.BONUS_TIME);
  } else g.streak = 0;
  g.score += gain; g.on = idx;
  g.events.push({ type: bull ? 'bull' : 'splash', x, gain, jumped });
  fill(g);
}

export function step(g, dt = HOPS.TICK) {
  if (g.over) return;
  g.timeLeft -= dt;
  if (g.timeLeft <= 0) {
    g.timeLeft = 0; g.over = true; g.charging = false;
    g.events.push({ type: 'over', score: g.score });
    return;
  }
  g.t += dt;
  if (g.mode === 'air') {
    const k = Math.min(1, g.t / g.dur);
    g.x = g.from + (g.to - g.from) * k;
    g.y = -4 * g.h * k * (1 - k);
    if (k >= 1) land(g);
  } else if (g.mode === 'stuck' && g.t >= HOPS.STUCK) {
    g.mode = 'stand'; g.t = 0;
    // continue from the mud: the last puddle behind counts as the one stood on
    let behind = g.on;
    g.puddles.forEach((p, i) => { if (p.x < g.x) behind = Math.max(behind, i); });
    g.on = behind;
    fill(g);
  }
}
