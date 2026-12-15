// Sound catalogue. Each entry is (G, out, t, params) => length in seconds and is built only
// from the primitives in audio-engine.js, so there are no audio files. META tunes throttling:
// gap = min seconds between plays of a group, stack = copies allowed inside the gap,
// same = copies sounding at once, prio 0 crowd .. 3 must-hear.
// Style: layered action-game hits (transient + body + sub drop + ringing or airy tail),
// sine/triangle/filtered-saw timbres only, no square waves.
import { osc, noise, pluck, voice, rnd } from './audio-engine.js';

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const cap = (v) => Math.min(v, 0.5);

export const SOUNDS = {};
export const META = {};
const def = (name, meta, fn) => { SOUNDS[name] = fn; META[name] = meta; };

// ---------- building blocks ----------

// One decaying sine partial, the brick of bells and blades.
const ring = (G, o, t, f, vol, dec, detune = 0) => osc(G, o, t, { type: 'sine', f, dec, vol: cap(vol), a: 0.001, detune });
const click = (G, o, t, vol = 0.1, f = 4500) => noise(G, o, t, { a: 0.001, dec: 0.012, vol: cap(vol), filter: 'highpass', f });

// Body hitting the ground: sub drop, dirt and a short click.
const thud = (G, o, t, { f = 140, vol = 0.3, dec = 0.2, lp = 700 } = {}) => {
  osc(G, o, t, { f: f * 0.8, f2: 34, dec: dec * 0.9, vol: cap(vol * 1.3) });
  noise(G, o, t, { a: 0.001, dec: dec * 0.55, vol: cap(vol * 0.8), filter: 'lowpass', f: lp, f2: 150 });
  click(G, o, t, vol * 0.3, 2500);
};

// Heavy hit: crack, meaty mid, sub punch.
const punch = (G, o, t, vol = 0.3, f = 140) => {
  click(G, o, t, vol * 0.6, 3000);
  noise(G, o, t, { a: 0.001, dec: 0.1, vol: cap(vol), filter: 'bandpass', f: 900, f2: 250, q: 0.9 });
  osc(G, o, t, { f, f2: 38, dec: 0.16, vol: cap(vol * 1.4) });
  osc(G, o, t, { type: 'triangle', f: f * 2.3, f2: 90, dec: 0.05, vol: cap(vol * 0.4) });
};

// Explosion: bright blast, long rumble, sub drop and crackling debris.
const boom = (G, o, t, vol = 0.4, len = 0.9) => {
  noise(G, o, t, { a: 0.002, dec: len * 0.8, vol: cap(vol), filter: 'lowpass', f: 7000, f2: 250 });
  noise(G, o, t, { a: 0.004, dec: len * 0.95, vol: cap(vol * 0.9), brown: true, filter: 'lowpass', f: 220 });
  osc(G, o, t, { f: 80, f2: 26, dec: len * 0.9, vol: cap(vol) });
  for (let i = 0; i < 5; i++) noise(G, o, t + 0.08 + rnd(0, len * 0.6), { a: 0.001, dec: 0.02, vol: cap(vol * rnd(0.15, 0.3)), filter: 'bandpass', f: rnd(1500, 4000), q: 2 });
};

// Swing: airy band sweep with a lower body.
const whoosh = (G, o, t, vol = 0.12, len = 0.18, lo = 600, hi = 4000) => {
  noise(G, o, t, { a: len * 0.5, dec: len * 0.5, vol: vol * 1.2, filter: 'bandpass', f: lo * 0.6, f2: hi * 0.8, q: 0.8 });
  noise(G, o, t, { a: len * 0.45, dec: len * 0.4, vol: vol * 0.7, filter: 'bandpass', f: lo * 0.3, f2: hi * 0.2, q: 1.2 });
};

// Blade on armour: hiss transient plus inharmonic ringing partials ("shing").
const clank = (G, o, t, vol = 0.12, f = 600) => {
  const b = f * 1.8;
  noise(G, o, t, { a: 0.001, dec: 0.05, vol: cap(vol * 1.1), filter: 'highpass', f: 2500 });
  [[1, 0.6, 0.45], [2.76, 0.45, 0.3], [5.4, 0.3, 0.18], [8.93, 0.18, 0.1]].forEach(([r, v, d]) => ring(G, o, t, Math.min(b * r, 9000), vol * v, d, rnd(-8, 8)));
  osc(G, o, t, { f: 150, f2: 60, dec: 0.05, vol: cap(vol * 0.9) });
};

// Coin: bright bell pair, a fourth above the second.
const ching = (G, o, t, vol = 0.1, up = 0) => {
  const f = 1976 * 2 ** (up / 12);
  [[1, 1, 0.35], [2.76, 0.35, 0.18], [5.4, 0.15, 0.08]].forEach(([r, v, d]) => ring(G, o, t, f * r, vol * v, d));
  [[1, 1, 0.5], [2.76, 0.3, 0.22]].forEach(([r, v, d]) => ring(G, o, t + 0.06, f * 1.3348 * r, vol * v, d));
};

// Rising bell arpeggio over a shimmering air swell.
const sparkle = (G, o, t, root = 84, n = 6, vol = 0.06, step = 0.035) => {
  const iv = [0, 4, 7, 12, 16, 19, 24];
  for (let i = 0; i < n; i++) {
    const f = midi(root + iv[i % iv.length]);
    ring(G, o, t + i * step, f, vol, 0.35, 6);
    ring(G, o, t + i * step, f * 2.01, vol * 0.3, 0.2);
  }
  noise(G, o, t, { a: n * step * 0.6, dec: 0.25, vol: vol * 0.5, filter: 'highpass', f: 7000 });
};

const chime = (G, o, t, notes, step = 0.07, vol = 0.07) => notes.forEach((n, i) => {
  ring(G, o, t + i * step, midi(n), vol * 1.1, 0.5);
  ring(G, o, t + i * step, midi(n) * 3.01, vol * 0.2, 0.2);
});

// ---------- UI ----------

// about 10 dB above its first level, which was barely audible next to uiClick
def('uiHover', { gap: 0.05, same: 1, prio: 3 }, (G, o, t) => {
  osc(G, o, t, { type: 'sine', f: 1500, f2: 1800, dec: 0.04, vol: 0.16 });
  return 0.08;
});
def('uiClick', { gap: 0.04, same: 2, prio: 3 }, (G, o, t) => {
  osc(G, o, t, { type: 'triangle', f: 760, f2: 520, dec: 0.07, vol: 0.16 });
  osc(G, o, t, { f: 180, f2: 90, dec: 0.05, vol: 0.12 });
  click(G, o, t, 0.06, 3000);
  return 0.12;
});
def('uiToggle', { gap: 0.05, same: 1, prio: 3 }, (G, o, t) => {
  ring(G, o, t, 600, 0.14, 0.08);
  ring(G, o, t + 0.06, 900, 0.14, 0.1);
  ring(G, o, t + 0.06, 2480, 0.02, 0.05);
  return 0.2;
});
// Incoming chat line: two soft bell notes.
def('chatPing', { gap: 0.15, same: 1, prio: 2 }, (G, o, t) => {
  ring(G, o, t, 1047, 0.06, 0.12);
  ring(G, o, t, 2890, 0.012, 0.05);
  ring(G, o, t + 0.07, 1568, 0.055, 0.16);
  ring(G, o, t + 0.07, 4330, 0.01, 0.06);
  return 0.25;
});
// p.kind: gold | wood | supply | anything else (generic buzz).
def('error', { gap: 0.25, same: 1, prio: 3 }, (G, o, t, p) => {
  const k = p.kind;
  if (k === 'gold') {
    [[1, 1, 0.16], [2.76, 0.4, 0.08]].forEach(([r, v, d]) => ring(G, o, t, 1700 * r, 0.09 * v, d));
    osc(G, o, t + 0.09, { type: 'triangle', f: 330, f2: 220, dec: 0.16, vol: 0.18 });
  } else if (k === 'wood') {
    thud(G, o, t, { f: 200, vol: 0.18, dec: 0.1 });
    thud(G, o, t + 0.09, { f: 150, vol: 0.18, dec: 0.14 });
  } else if (k === 'supply') {
    [392, 330, 262].forEach((f, i) => osc(G, o, t + i * 0.08, { type: 'triangle', f, dec: 0.1, vol: 0.12, filter: 'lowpass', ff: 1400 }));
  } else {
    osc(G, o, t, { type: 'sawtooth', f: 200, f2: 150, dec: 0.18, vol: 0.1, filter: 'lowpass', ff: 900 });
    osc(G, o, t, { f: 100, f2: 60, dec: 0.15, vol: 0.12 });
  }
  return 0.3;
});

// ---------- voice barks: cartoony gibberish per faction and role ----------

const FAC = {
  kingdom: { pitch: 1.0, vows: ['o', 'a', 'e', 'u'], dur: 0.17, gap: 0.07, rough: 0.08, breath: 0.22, bend: -1 },
  sultanate: { pitch: 1.12, vows: ['a', 'i', 'e', 'u'], dur: 0.13, gap: 0.045, rough: 0, breath: 0.15, bend: 1 },
  shogunate: { pitch: 0.94, vows: ['a', 'e', 'o'], dur: 0.095, gap: 0.075, rough: 0.28, breath: 0.35, bend: 0 },
};
const ROLE = {
  worker: { f: 250, rough: 0 }, footman: { f: 165, rough: 0 }, archer: { f: 205, rough: 0 },
  healer: { f: 275, rough: 0 }, knight: { f: 112, rough: 0.15 }, siege: { f: 86, rough: 0.45, slow: 1.4 },
};

function bark(G, o, t, p, kind) {
  const F = FAC[p.fac] || FAC.kingdom;
  const R = ROLE[p.role] || ROLE.footman;
  const base = R.f * F.pitch * rnd(0.94, 1.06);
  const slow = R.slow || 1;
  const v = () => pick(F.vows);
  const plans = {
    // Rising, curious "huh?" on selection.
    sel: () => {
      const n = Math.random() < 0.5 ? 1 : 2;
      return Array.from({ length: n }, (_, i) => {
        const f = base * (1 + 0.18 * i);
        return { f, f2: f * (F.bend > 0 ? 1.3 : F.bend < 0 ? 0.85 : 1.05), d: F.dur * (i ? 0.9 : 1.1), v1: v(), v2: v(), vol: 0.17, rough: 0 };
      });
    },
    // Falling, agreeable "yes, sir".
    move: () => [
      { f: base * 1.1, f2: base, d: F.dur, v1: v(), v2: v(), vol: 0.17, rough: 0 },
      { f: base * 0.9, f2: base * 0.7, d: F.dur * 1.3, v1: pick(['o', 'a']), v2: 'o', vol: 0.16, rough: 0 },
    ],
    // Short rough battle cry.
    attack: () => Array.from({ length: Math.random() < 0.5 ? 2 : 3 }, (_, i) => ({
      f: base * (1.25 - i * 0.07), f2: base * 1.05, d: F.dur * 0.85, v1: pick(['a', 'o']), v2: pick(['a', 'e']), vol: 0.19, rough: 0.35,
    })),
    // Quick "ok-ay" for chores.
    work: () => [
      { f: base * 1.05, f2: base * 1.1, d: F.dur * 0.8, v1: 'o', v2: 'o', vol: 0.16, rough: 0 },
      { f: base * 1.25, f2: base * 0.95, d: F.dur * 1.1, v1: 'e', v2: 'i', vol: 0.16, rough: 0 },
    ],
  };
  let at = t;
  for (const s of plans[kind]()) {
    const d = s.d * slow;
    voice(G, o, at, { f: s.f, f2: s.f2, vowel: s.v1, vowel2: s.v2, dur: d, vol: s.vol, breath: F.breath, rough: Math.min(0.6, F.rough + R.rough + s.rough), a: Math.min(0.03, d * 0.25) });
    at += d + F.gap * slow;
  }
  return at - t + 0.15;
}

// Selection and order barks have separate rate limits; an order cuts a selection bark still sounding.
const BARK_SEL = { gap: 0.35, same: 1, prio: 2, group: 'barkSel' };
const BARK_ACK = { gap: 0.3, same: 1, prio: 2, group: 'barkAck', cut: 'barkSel' };
def('sel', BARK_SEL, (G, o, t, p) => bark(G, o, t, p, 'sel'));
def('ackMove', BARK_ACK, (G, o, t, p) => bark(G, o, t, p, 'move'));
def('ackAttack', BARK_ACK, (G, o, t, p) => bark(G, o, t, p, 'attack'));
def('ackWork', BARK_ACK, (G, o, t, p) => bark(G, o, t, p, 'work'));


def('selBuilding', { gap: 0.12, same: 1, prio: 2 }, (G, o, t, p) => {
  thud(G, o, t, { f: p.big ? 150 : 200, vol: 0.16, dec: 0.12 });
  click(G, o, t, 0.05, 2500);
  return 0.2;
});

// ---------- combat ----------

def('sword', { gap: 0.06, stack: 2, same: 3, prio: 1 }, (G, o, t, p) => {
  const j = rnd(0.85, 1.2);
  whoosh(G, o, t, 0.05, 0.08, 1200, 5000);
  clank(G, o, t + 0.04, 0.12, (p.fac === 'shogunate' ? 1100 : 800) * j);
  return 0.5;
});
def('whack', { gap: 0.06, stack: 2, same: 3, prio: 0 }, (G, o, t) => {
  punch(G, o, t, 0.2, 260 * rnd(0.9, 1.1));
  return 0.2;
});
def('bow', { gap: 0.05, stack: 2, same: 3, prio: 1 }, (G, o, t, p) => {
  pluck(G, o, t, { f: (p.fac === 'shogunate' ? 200 : 260) * rnd(0.95, 1.1), dec: 0.22, vol: 0.2, bright: 4500, damp: 0.99 });
  noise(G, o, t, { a: 0.001, dec: 0.03, vol: 0.1, filter: 'bandpass', f: 1200, q: 2 });
  osc(G, o, t, { f: 180, f2: 70, dec: 0.05, vol: 0.14 });
  whoosh(G, o, t + 0.02, 0.07, 0.14, 2500, 7000);
  return 0.4;
});
def('arrowHit', { gap: 0.05, stack: 2, same: 3, prio: 1 }, (G, o, t) => {
  click(G, o, t, 0.1, 3500);
  noise(G, o, t, { a: 0.001, dec: 0.05, vol: 0.14, filter: 'bandpass', f: 1800, q: 1 });
  osc(G, o, t, { f: 420 * rnd(0.9, 1.1), f2: 130, dec: 0.07, vol: 0.2 });
  osc(G, o, t + 0.005, { f: 1400 * rnd(0.95, 1.05), dec: 0.1, vol: 0.02 });
  return 0.15;
});
// Catapult: creak, release thwack and a whoosh.
def('catapult', { gap: 0.2, same: 2, prio: 2 }, (G, o, t) => {
  noise(G, o, t, { a: 0.1, dec: 0.2, vol: 0.07, filter: 'bandpass', f: 300, f2: 700, q: 6 });
  thud(G, o, t + 0.25, { f: 160, vol: 0.28, dec: 0.2 });
  whoosh(G, o, t + 0.26, 0.1, 0.35, 500, 3000);
  return 0.8;
});
def('cannon', { gap: 0.2, same: 2, prio: 2 }, (G, o, t) => {
  boom(G, o, t, 0.42, 0.7);
  click(G, o, t, 0.2, 3000);
  return 0.9;
});
// Boulder impact (rock crash) and cannon shell blast.
def('boomRock', { gap: 0.1, stack: 2, same: 3, prio: 2 }, (G, o, t) => {
  thud(G, o, t, { f: 110, vol: 0.4, dec: 0.5, lp: 900 });
  noise(G, o, t, { a: 0.003, dec: 0.4, vol: 0.2, brown: true, filter: 'lowpass', f: 300 });
  for (let i = 0; i < 4; i++) {
    const at = t + 0.05 + i * rnd(0.05, 0.1);
    noise(G, o, at, { a: 0.001, dec: 0.06, vol: 0.12, filter: 'bandpass', f: rnd(500, 1800), q: 2 });
    ring(G, o, at, rnd(300, 700), 0.03, 0.08);
  }
  return 1.0;
});
def('boomBlast', { gap: 0.1, stack: 2, same: 3, prio: 2 }, (G, o, t) => {
  boom(G, o, t, 0.42, 1.0);
  return 1.0;
});
def('ram', { gap: 0.15, same: 2, prio: 2 }, (G, o, t) => {
  thud(G, o, t, { f: 100, vol: 0.4, dec: 0.4, lp: 500 });
  noise(G, o, t + 0.02, { a: 0.02, dec: 0.2, vol: 0.12, filter: 'bandpass', f: 220, f2: 120, q: 4 });
  click(G, o, t, 0.1, 1800);
  return 0.6;
});
def('heal', { gap: 0.15, same: 2, prio: 1 }, (G, o, t) => {
  chime(G, o, t, [88, 91, 95], 0.07, 0.07);
  noise(G, o, t, { a: 0.15, dec: 0.4, vol: 0.02, filter: 'highpass', f: 7000 });
  return 0.8;
});

// Unit death: a comical falling cry per role; machines splinter instead.
def('die', { gap: 0.07, stack: 3, same: 4, prio: 1 }, (G, o, t, p) => {
  const F = FAC[p.fac] || FAC.kingdom;
  const role = p.role;
  if (role === 'siege') {
    noise(G, o, t, { a: 0.003, dec: 0.35, vol: 0.2, filter: 'bandpass', f: 900, f2: 200, q: 1.5 });
    thud(G, o, t, { f: 120, vol: 0.28, dec: 0.3 });
    for (let i = 0; i < 3; i++) noise(G, o, t + 0.1 + i * 0.08, { a: 0.001, dec: 0.04, vol: 0.12, filter: 'bandpass', f: rnd(700, 2000), q: 3 });
    return 0.7;
  }
  const R = ROLE[role] || ROLE.footman;
  const f = R.f * F.pitch * rnd(0.95, 1.05) * 1.5;
  voice(G, o, t, { f, f2: f * 0.45, vowel: role === 'worker' || role === 'healer' ? 'i' : 'a', vowel2: 'o', dur: 0.4, vol: 0.19, breath: 0.2, rough: 0.2 + R.rough });
  thud(G, o, t + 0.28, { f: 150, vol: 0.2, dec: 0.15 });
  if (role === 'knight') [[1, 1, 0.4], [1.7, 0.6, 0.25], [2.9, 0.4, 0.15], [4.2, 0.25, 0.1]].forEach(([r, v, d]) => ring(G, o, t + 0.3, 700 * r, 0.1 * v, d, rnd(-6, 6)));
  return 0.65;
});
def('bdie', { gap: 0.4, same: 2, prio: 2 }, (G, o, t, p) => {
  const s = Math.min(1.4, 0.6 + (p.size || 3) * 0.2);
  boom(G, o, t, 0.45, 1.4 * s);
  for (let i = 0; i < 6; i++) noise(G, o, t + 0.05 + i * rnd(0.05, 0.14), { a: 0.001, dec: 0.07, vol: 0.14, filter: 'bandpass', f: rnd(400, 2400), q: 3 });
  for (let i = 0; i < 4; i++) osc(G, o, t + 0.5 + i * rnd(0.08, 0.2), { type: 'triangle', f: rnd(160, 320), f2: 90, dec: 0.1, vol: 0.06 });
  return 1.9 * s;
});

// ---------- economy and base ----------

def('chop', { gap: 0.05, stack: 2, same: 3, prio: 0 }, (G, o, t) => {
  const f = rnd(190, 260);
  click(G, o, t, 0.08, 3000);
  noise(G, o, t, { a: 0.001, dec: 0.06, vol: 0.13, filter: 'bandpass', f: rnd(800, 1200), q: 1.5 });
  osc(G, o, t, { f, f2: f * 0.45, dec: 0.1, vol: 0.22 });
  osc(G, o, t, { f: 90, f2: 45, dec: 0.1, vol: 0.12 });
  return 0.2;
});
def('mine', { gap: 0.06, stack: 2, same: 3, prio: 0 }, (G, o, t) => {
  const f = rnd(1900, 2900);
  click(G, o, t, 0.08, 4000);
  [[1, 1, 0.2], [2.76, 0.5, 0.12], [5.4, 0.25, 0.07]].forEach(([r, v, d]) => ring(G, o, t, f * r, 0.08 * v, d, rnd(-8, 8)));
  thud(G, o, t, { f: 170, vol: 0.12, dec: 0.08 });
  return 0.35;
});
def('hammer', { gap: 0.07, stack: 2, same: 3, prio: 0 }, (G, o, t) => {
  const f = rnd(850, 1150);
  click(G, o, t, 0.08, 3500);
  [[1, 1, 0.12], [2.1, 0.5, 0.08], [3.3, 0.3, 0.05]].forEach(([r, v, d]) => ring(G, o, t, f * r, 0.09 * v, d, rnd(-8, 8)));
  thud(G, o, t, { f: 260, vol: 0.14, dec: 0.08 });
  return 0.25;
});
def('dropGold', { gap: 0.08, same: 2, prio: 1 }, (G, o, t) => {
  ching(G, o, t, 0.07, rnd(-0.3, 0.3));
  ring(G, o, t + 0.04, 2637 * rnd(0.99, 1.01), 0.04, 0.2);
  click(G, o, t, 0.03, 6000);
  return 0.45;
});
def('dropWood', { gap: 0.08, same: 2, prio: 1 }, (G, o, t) => {
  thud(G, o, t, { f: 190, vol: 0.2, dec: 0.12, lp: 600 });
  thud(G, o, t + 0.06, { f: 230, vol: 0.15, dec: 0.1, lp: 600 });
  return 0.3;
});
def('place', { gap: 0.1, same: 2, prio: 2 }, (G, o, t) => {
  thud(G, o, t, { f: 150, vol: 0.38, dec: 0.3, lp: 800 });
  noise(G, o, t + 0.02, { a: 0.01, dec: 0.15, vol: 0.08, filter: 'bandpass', f: 1000, f2: 400, q: 1 });
  [[1, 1, 0.2], [2.1, 0.5, 0.12]].forEach(([r, v, d]) => ring(G, o, t + 0.08, 1000 * r, 0.07 * v, d));
  return 0.5;
});

// A short flourish in each faction's scale. Shared by built / trained / victory.
const FLOURISH = {
  kingdom: { notes: [62, 66, 69, 74], horn: true },
  sultanate: { notes: [62, 63, 66, 67, 69, 74], horn: false },
  shogunate: { notes: [62, 64, 69, 71, 74], horn: false },
};
function flourish(G, o, t, fac, { step = 0.11, vol = 0.12, tail = 0.9 } = {}) {
  const F = FLOURISH[fac] || FLOURISH.kingdom;
  F.notes.forEach((n, i) => {
    const at = t + i * step;
    const last = i === F.notes.length - 1;
    if (F.horn) {
      osc(G, o, at, { type: 'sawtooth', f: midi(n), dec: last ? tail : 0.14, vol: vol * 0.7, a: 0.02, filter: 'lowpass', ff: 1800, q: 0.5 });
      osc(G, o, at, { type: 'triangle', f: midi(n) * 2, dec: last ? tail * 0.6 : 0.1, vol: vol * 0.2, a: 0.02 });
    } else if (fac === 'sultanate') {
      pluck(G, o, at, { f: midi(n - 12), dec: last ? tail : 0.3, vol: vol * 1.6, bright: 4500 });
      if (last) osc(G, o, at, { f: midi(n), dec: tail, vol: vol * 0.4, vib: 12, a: 0.03 });
    } else {
      pluck(G, o, at, { f: midi(n - 12), dec: last ? tail : 0.4, vol: vol * 1.6, bright: 5200, damp: 0.997 });
    }
    if (last) ring(G, o, at, midi(n + 12), vol * 0.25, tail * 0.5);
  });
  return F.notes.length * step + tail;
}
def('built', { gap: 0.5, same: 1, prio: 3 }, (G, o, t, p) => {
  const len = flourish(G, o, t, p.fac, { step: 0.1, vol: 0.13, tail: 0.8 });
  thud(G, o, t, { f: 130, vol: 0.2, dec: 0.2 });
  return len;
});
def('trained', { gap: 0.3, same: 2, prio: 2 }, (G, o, t, p) => {
  const n = p.fac === 'sultanate' ? [74, 77] : p.fac === 'shogunate' ? [74, 81] : [72, 79];
  n.forEach((m, i) => {
    osc(G, o, t + i * 0.09, { type: 'triangle', f: midi(m), dec: 0.22, vol: 0.14 });
    ring(G, o, t + i * 0.09, midi(m) * 2.76, 0.02, 0.1);
  });
  return 0.5;
});
def('researched', { gap: 0.5, same: 1, prio: 3 }, (G, o, t) => {
  sparkle(G, o, t, 84, 4, 0.07, 0.08);
  [84, 88, 91, 96].forEach((n, i) => ring(G, o, t + i * 0.08, midi(n) * 2.76, 0.02, 0.12));
  return 1.0;
});

// Treasure: creaking lid, then a cascade of coins.
def('treasure', { gap: 0.5, same: 1, prio: 3 }, (G, o, t) => {
  thud(G, o, t, { f: 160, vol: 0.18, dec: 0.14 });
  [0, 0.06, 0.11, 0.17, 0.22, 0.3].forEach((d, i) => {
    const f = [1568, 2093, 1760, 2637, 2349, 3136][i] * rnd(0.98, 1.02);
    ring(G, o, t + 0.12 + d, f, 0.06, 0.25);
    ring(G, o, t + 0.12 + d, f * 2.76, 0.015, 0.1);
  });
  return 0.9;
});
// Camp captured: short rising fanfare; lost: falling minor line.
def('campWon', { gap: 1, same: 1, prio: 3 }, (G, o, t) => {
  [67, 72, 76, 79].forEach((n, i) => {
    osc(G, o, t + i * 0.11, { type: 'triangle', f: midi(n), dec: i === 3 ? 0.8 : 0.25, vol: 0.09, a: 0.01 });
    ring(G, o, t + i * 0.11, midi(n) * 2, 0.02, i === 3 ? 0.6 : 0.15);
  });
  thud(G, o, t, { f: 120, vol: 0.14, dec: 0.2 });
  return 1.2;
});
def('campLost', { gap: 1, same: 1, prio: 3 }, (G, o, t) => {
  [72, 70, 67, 63].forEach((n, i) => osc(G, o, t + i * 0.14, { type: 'triangle', f: midi(n), dec: i === 3 ? 0.9 : 0.3, vol: 0.08, a: 0.01 }));
  osc(G, o, t + 0.42, { f: 90, f2: 40, dec: 0.6, vol: 0.2 });
  return 1.3;
});

// ---------- alerts and endings ----------

def('alert', { gap: 5, same: 1, prio: 3 }, (G, o, t) => {
  [0, 0.4].forEach((d) => {
    osc(G, o, t + d, { type: 'sawtooth', f: 330, f2: 300, dec: 0.3, vol: 0.14, a: 0.03, hold: 0.05, filter: 'lowpass', ff: 1300 });
    osc(G, o, t + d, { type: 'sawtooth', f: 495, f2: 450, dec: 0.3, vol: 0.07, a: 0.03, hold: 0.05, filter: 'lowpass', ff: 1300 });
    osc(G, o, t + d, { f: 110, f2: 70, dec: 0.35, vol: 0.2 });
  });
  return 1.1;
});
// Battle start countdown: a war drum with a bell that rises from 3 to 1, then the faction call.
def('countTick', { gap: 0.5, same: 1, prio: 3 }, (G, o, t, p) => {
  const n = Math.max(1, Math.min(3, p.n || 3));
  thud(G, o, t, { f: 130, vol: 0.4, dec: 0.35, lp: 600 });
  const f = midi([79, 74, 72][n - 1]);
  [[1, 1, 0.5], [2.4, 0.4, 0.3], [3.9, 0.2, 0.15]].forEach(([r, v, d]) => ring(G, o, t + 0.01, f * r, 0.08 * v, d));
  return 0.6;
});
def('countGo', { gap: 1, same: 1, prio: 3 }, (G, o, t, p) => {
  thud(G, o, t, { f: 110, vol: 0.42, dec: 0.5, lp: 700 });
  thud(G, o, t + 0.14, { f: 140, vol: 0.32, dec: 0.4, lp: 600 });
  const len = flourish(G, o, t + 0.05, p.fac, { step: 0.08, vol: 0.15, tail: 1.0 });
  noise(G, o, t + 0.02, { a: 0.2, dec: 0.2, vol: 0.06, filter: 'bandpass', f: 600, f2: 2400, q: 1.2 });
  return len + 0.1;
});
def('victory', { gap: 1, same: 1, prio: 3 }, (G, o, t, p) => {
  const len = flourish(G, o, t, p.fac, { step: 0.16, vol: 0.16, tail: 1.8 });
  flourish(G, o, t + 0.9, p.fac, { step: 0.12, vol: 0.12, tail: 2.2 });
  thud(G, o, t, { f: 110, vol: 0.38, dec: 0.5 });
  return len + 1.8;
});
def('defeat', { gap: 1, same: 1, prio: 3 }, (G, o, t, p) => {
  const notes = p.fac === 'sultanate' ? [69, 67, 66, 62] : p.fac === 'shogunate' ? [69, 65, 62, 57] : [69, 65, 62, 57];
  notes.forEach((n, i) => {
    const at = t + i * 0.45;
    if (p.fac === 'kingdom') osc(G, o, at, { type: 'sawtooth', f: midi(n - 12), dec: i === 3 ? 1.8 : 0.5, vol: 0.12, a: 0.05, filter: 'lowpass', ff: 700 });
    else pluck(G, o, at, { f: midi(n - 12), dec: i === 3 ? 2 : 0.7, vol: 0.28, bright: 2500 });
  });
  thud(G, o, t + 1.35, { f: 90, vol: 0.4, dec: 1.0, lp: 400 });
  return 3.4;
});
