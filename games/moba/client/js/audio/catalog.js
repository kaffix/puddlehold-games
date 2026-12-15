// Sound catalogue: layered action-game effects with slapstick timing (chip timbres optional). Each entry is
// (S, out, t) => void and is built only from the primitives in synth.js, so there are no
// audio files at all. Names are what SoundEngine.playSound() takes.
import { tone, noise, seq, rnd, semi, midi } from './synth.js';

// ---------- building blocks ----------

const E = (a, d, s, h, r) => ({ a, d, s, h, r });
const PERC = E(0.001, 0.03, 0.4, 0, 0.06);

// Pitch blip: the basic chip "bip".
const blip = (S, o, t, f, f2, len = 0.06, w = 'square', vol = 0.12) =>
  tone(S, o, t, { w, f, f2, vol, env: E(0.001, 0.01, 0.8, Math.max(0, len - 0.03), 0.02) });

// Classic coin pickup: B5 then E6.
const chingChip = (S, o, t, vol = 0.1, up = 0) => {
  blip(S, o, t, semi(988, up), null, 0.05, 'pulse25', vol);
  tone(S, o, t + 0.05, { w: 'pulse25', f: semi(1319, up), vol, env: E(0.001, 0.05, 0.6, 0.08, 0.18) });
};

// Many small coins: random high pulses, slightly arpeggiated.
const jingleChip = (S, o, t, n = 6, vol = 0.07, spread = 0.035) => {
  for (let i = 0; i < n; i++) {
    const f = midi(84 + [0, 4, 7, 12, 16][i % 5]) * rnd(0.99, 1.01);
    tone(S, o, t + i * spread * rnd(0.7, 1.3), { w: 'pulse12', f, vol, env: E(0.001, 0.04, 0.3, 0, 0.09) });
  }
};

// Low thud: triangle drop plus rumbly noise.
// The sine sub and the short click give it weight like a sampled body fall.
const thudChip = (S, o, t, vol = 0.3, f = 140) => {
  tone(S, o, t, { w: 'tri', f, f2: f * 0.3, slide: 0.12, vol, env: E(0.001, 0.08, 0.3, 0, 0.1) });
  tone(S, o, t, { w: 'sine', f: f * 0.6, f2: 32, slide: 0.2, vol: vol * 0.9, env: E(0.001, 0.1, 0.5, 0.02, 0.14) });
  noise(S, o, t, { hold: 16, vol: vol * 0.6, lp: 900, lp2: 150, env: E(0.001, 0.05, 0.3, 0, 0.1) });
  noise(S, o, t, { hold: 2, vol: vol * 0.35, bp: 1800, q: 0.9, env: E(0.001, 0.008, 0.2, 0, 0.012) });
};

// Heavy hit / critical: lowpassed noise burst with a bass punch.
// The bandpassed crack in front is the cartoon "WHAM"; the sub tail makes it land.
const punchChip = (S, o, t, vol = 0.35) => {
  noise(S, o, t, { hold: 2, vol: vol * 0.9, lp: 2400, lp2: 200, env: E(0.001, 0.06, 0.3, 0, 0.12) });
  noise(S, o, t, { hold: 4, vol: vol * 0.7, bp: 1400, bp2: 500, q: 1.2, env: E(0.001, 0.02, 0.4, 0.01, 0.05) });
  tone(S, o, t, { w: 'sine', f: 160, f2: 34, slide: 0.24, vol: vol * 1.3, env: E(0.001, 0.1, 0.55, 0.04, 0.18) });
  tone(S, o, t, { w: 'square', f: 90, f2: 40, slide: 0.08, vol: vol * 0.35, lp: 700, env: E(0.001, 0.05, 0.25, 0, 0.06) });
};

// Retro explosion: noise whose step rate falls, plus a sinking square.
const boomChip = (S, o, t, vol = 0.4, len = 0.9) => {
  noise(S, o, t, { hold: 2, rate: 1, rate2: 0.12, vol, lp: 5000, lp2: 300, env: E(0.002, 0.15, 0.6, len * 0.3, len * 0.6) });
  noise(S, o, t, { hold: 32, vol: vol * 0.8, lp: 400, env: E(0.002, 0.2, 0.5, len * 0.2, len * 0.5) });
  tone(S, o, t, { w: 'square', f: 110, f2: 28, slide: len * 0.7, vol: vol * 0.35, lp: 700, env: E(0.002, 0.2, 0.5, len * 0.2, len * 0.4) });
  tone(S, o, t, { w: 'sine', f: 70, f2: 24, slide: len * 0.8, vol: vol * 0.9, env: E(0.002, 0.15, 0.7, len * 0.3, len * 0.5) });
};

// Swoosh: bandpassed hiss sweeping up; starting an octave lower gives it more body.
const whooshChip = (S, o, t, vol = 0.12, len = 0.18, lo = 600, hi = 4000) =>
  noise(S, o, t, { hold: 1, vol: vol * 1.15, bp: lo * 0.7, bp2: hi, q: 1.3, env: E(len * 0.5, 0.02, 0.8, 0, len * 0.45) });

// Bow release: fast falling sweep and a twang.
const bowChip = (S, o, t, vol = 0.12) => {
  tone(S, o, t, { w: 'pulse25', f: 1800, f2: 300, slide: 0.08, vol, env: E(0.001, 0.03, 0.5, 0.02, 0.04) });
  tone(S, o, t, { w: 'tri', f: 220, f2: 200, vol: vol * 0.8, vib: 60, vibRate: 30, env: E(0.001, 0.05, 0.3, 0.02, 0.1) });
  whoosh(S, o, t + 0.02, vol * 0.6, 0.12, 2000, 6000);
  tone(S, o, t, { w: 'sine', f: 180, f2: 70, slide: 0.06, vol: vol * 1.2, env: E(0.001, 0.03, 0.3, 0, 0.04) });
};

// Squeak: short high sine or pulse with a little bend up and down.
const squeak = (S, o, t, f = 1800, vol = 0.08, len = 0.12) => {
  tone(S, o, t, { w: 'pulse12', f, f2: f * 1.5, slide: len * 0.6, vol, vib: 80, vibRate: 25, env: E(0.005, 0.03, 0.8, len * 0.5, 0.04) });
};

// Comic pop: sine snapping down plus a click.
const pop = (S, o, t, vol = 0.18, f = 900) => {
  tone(S, o, t, { w: 'sine', f, f2: f * 0.2, slide: 0.06, vol, env: E(0.001, 0.03, 0.4, 0, 0.04) });
  noise(S, o, t, { hold: 1, vol: vol * 0.4, hp: 3000, env: E(0.001, 0.008, 0.2, 0, 0.01) });
};

// Clunky metal: short-mode LFSR buzz plus inharmonic squares.
// Two inharmonic tri partials ring on like a struck blade.
const clankChip = (S, o, t, vol = 0.12, f = 600) => {
  noise(S, o, t, { metal: 2, vol, hp: 1200, env: E(0.001, 0.04, 0.3, 0, 0.1) });
  tone(S, o, t, { w: 'square', f, vol: vol * 0.5, env: E(0.001, 0.05, 0.2, 0, 0.12) });
  tone(S, o, t, { w: 'square', f: f * 2.76, vol: vol * 0.3, env: E(0.001, 0.03, 0.2, 0, 0.08) });
  tone(S, o, t, { w: 'tri', f: f * 1.51, vol: vol * 0.55, env: E(0.001, 0.04, 0.45, 0, 0.3) });
  tone(S, o, t, { w: 'tri', f: f * 4.1, vol: vol * 0.3, env: E(0.001, 0.03, 0.35, 0, 0.2) });
};

// Bright chip sparkle: fast upward arpeggio.
const sparkleChip = (S, o, t, root = 84, n = 6, vol = 0.06, step = 0.035) => {
  const iv = [0, 4, 7, 12, 16, 19, 24];
  for (let i = 0; i < n; i++) tone(S, o, t + i * step, { w: 'pulse12', f: midi(root + iv[i % iv.length]), vol, env: E(0.001, 0.03, 0.4, 0.02, 0.1) });
};

// Choir-like pad: two detuned triangles with slow vibrato per note.
const choir = (S, o, t, notes, len = 0.8, vol = 0.05) => {
  for (const n of notes) {
    for (const dt of [-7, 7]) tone(S, o, t, { w: 'tri', f: midi(n), detune: dt, vol, vib: 12, vibRate: 5, env: E(0.12, 0.1, 0.8, len, 0.3) });
  }
};

// Fizz: bright hiss with a slow swell.
const fizz = (S, o, t, vol = 0.06, len = 0.5) => noise(S, o, t, { hold: 1, vol, hp: 5000, env: E(0.03, 0.1, 0.6, len * 0.5, len * 0.4) });

// Bubbles: sine blips with FM and falling pitch.
const bubbles = (S, o, t, n = 5, vol = 0.08) => {
  for (let i = 0; i < n; i++) {
    const f = rnd(500, 1100);
    tone(S, o, t + i * rnd(0.05, 0.09), { w: 'sine', f, f2: f * 0.45, slide: 0.06, fm: [2, f * 0.4], vol, env: E(0.002, 0.03, 0.5, 0, 0.04) });
  }
};

// Two short melody notes, the generic "positive" chime.
const chimeChip = (S, o, t, notes, step = 0.07, vol = 0.07, w = 'tri') =>
  notes.forEach((n, i) => tone(S, o, t + i * step, { w, f: midi(n), vol, env: E(0.002, 0.05, 0.5, 0.05, 0.25) }));

// Paper flutter: a burst of tiny noise flicks.
const flutter = (S, o, t, n = 8, vol = 0.06, len = 0.4) => {
  for (let i = 0; i < n; i++) noise(S, o, t + (i / n) * len, { hold: 1, vol: vol * rnd(0.6, 1), bp: rnd(1500, 3500), q: 2, env: E(0.002, 0.015, 0.3, 0, 0.02) });
};

// Kid's taunt "na-na-na-na-na".
const taunt = (S, o, t, root = 76, vol = 0.08) =>
  seq(S, o, t, [[0, midi(root), 0.12], [0.14, midi(root - 3), 0.12], [0.28, midi(root + 2), 0.08], [0.38, midi(root), 0.12], [0.52, midi(root - 3), 0.18]], { w: 'pulse25', vol });

// Chip fanfare from MIDI notes [[offset, note, len], ...] with a bass under the first note.
const fanfare = (S, o, t, notes, vol = 0.08, w = 'pulse25') => {
  seq(S, o, t, notes.map(([dt, n, l]) => [dt, midi(n), l]), { w, vol });
  seq(S, o, t, notes.map(([dt, n, l]) => [dt, midi(n - 12), l]), { w: 'tri', vol: vol * 1.2 });
};

// Voice-like squawk: pulse with harsh vibrato and a pitch bend (animals).
const squawk = (S, o, t, f = 900, vol = 0.1, len = 0.18) => {
  tone(S, o, t, { w: 'pulse25', f, f2: f * 1.6, slide: len * 0.3, vol, vib: 300, vibRate: 35, lp: 4000, env: E(0.004, 0.04, 0.7, len * 0.5, 0.05) });
  noise(S, o, t, { hold: 1, vol: vol * 0.4, bp: f * 2, q: 3, env: E(0.004, 0.04, 0.5, len * 0.4, 0.05) });
};

const hiss = (S, o, t, vol = 0.12, len = 0.4) => {
  noise(S, o, t, { hold: 1, vol, bp: 4500, q: 1.2, env: E(0.02, 0.05, 0.8, len * 0.6, len * 0.3) });
  tone(S, o, t, { w: 'saw', f: 380, f2: 330, vol: vol * 0.25, vib: 200, vibRate: 22, lp: 2500, env: E(0.02, 0.05, 0.7, len * 0.5, 0.1) });
};

// "Oof": short falling square, the comic hurt sound.
// Chest voice an octave below gives the grunt body.
const oof = (S, o, t, f = 300, vol = 0.07) => {
  tone(S, o, t, { w: 'square', f, f2: f * 0.5, slide: 0.12, vol, lp: 2000, env: E(0.002, 0.04, 0.6, 0.03, 0.06) });
  tone(S, o, t, { w: 'tri', f: f * 0.5, f2: f * 0.25, slide: 0.14, vol: vol * 1.4, env: E(0.002, 0.05, 0.6, 0.03, 0.08) });
};

// ---------- modern action timbres (default, S.chip false) ----------
// Layered like MOBA hit sounds: a sharp transient, a body, a sub drop and a ringing or airy
// tail. Same names and arguments as the chip blocks above, so the catalogue stays unchanged.

// One decaying sine partial, the building brick of bells and blades.
const ring = (S, o, t, f, vol, dec, detune = 0) =>
  tone(S, o, t, { w: 'sine', f, detune, vol, env: E(0.001, dec * 0.25, 0.4, 0, dec * 0.75) });

// Coin: bright metallic bell pair, the "gold earned" ping.
const chingHD = (S, o, t, vol = 0.1, up = 0) => {
  const f = semi(1976, up);
  for (const [r, v, d] of [[1, 1, 0.35], [2.76, 0.35, 0.18], [5.4, 0.15, 0.08]]) ring(S, o, t, f * r, vol * v, d);
  for (const [r, v, d] of [[1, 1, 0.5], [2.76, 0.3, 0.22]]) ring(S, o, t + 0.06, semi(f, 5) * r, vol * v, d);
};

const jingleHD = (S, o, t, n = 6, vol = 0.07, spread = 0.035) => {
  for (let i = 0; i < n; i++) {
    const f = midi(88 + [0, 4, 7, 12, 16][i % 5]) * rnd(0.98, 1.02);
    const at = t + i * spread * rnd(0.7, 1.3);
    ring(S, o, at, f, vol * 0.8, 0.16);
    ring(S, o, at, f * 2.76, vol * 0.25, 0.07);
  }
};

// Body hitting the ground: sub drop, dirt and a short click.
const thudHD = (S, o, t, vol = 0.3, f = 140) => {
  tone(S, o, t, { w: 'sine', f: f * 0.8, f2: 34, slide: 0.18, vol: vol * 1.3, env: E(0.001, 0.08, 0.5, 0.02, 0.14) });
  noise(S, o, t, { vol: vol * 0.8, lp: 700, lp2: 150, env: E(0.001, 0.05, 0.35, 0, 0.12) });
  noise(S, o, t, { vol: vol * 0.3, hp: 2500, env: E(0.001, 0.006, 0.2, 0, 0.01) });
};

// Heavy hit: crack, meaty mid, sub punch.
const punchHD = (S, o, t, vol = 0.35) => {
  noise(S, o, t, { vol: vol * 0.6, hp: 3000, env: E(0.001, 0.008, 0.3, 0, 0.02) });
  noise(S, o, t, { vol: vol * 1.0, bp: 900, bp2: 250, q: 0.9, env: E(0.001, 0.04, 0.4, 0.01, 0.1) });
  tone(S, o, t, { w: 'sine', f: 140, f2: 38, slide: 0.22, vol: vol * 1.4, env: E(0.001, 0.09, 0.55, 0.03, 0.16) });
  tone(S, o, t, { w: 'tri', f: 320, f2: 90, slide: 0.06, vol: vol * 0.4, env: E(0.001, 0.03, 0.3, 0, 0.05) });
};

// Explosion: bright blast, long rumble, sub drop and crackling debris.
const boomHD = (S, o, t, vol = 0.4, len = 0.9) => {
  noise(S, o, t, { vol, lp: 7000, lp2: 250, env: E(0.002, 0.12, 0.5, len * 0.2, len * 0.6) });
  noise(S, o, t, { vol: vol * 0.9, lp: 220, env: E(0.004, 0.2, 0.6, len * 0.3, len * 0.7) });
  tone(S, o, t, { w: 'sine', f: 80, f2: 26, slide: len * 0.8, vol, env: E(0.002, 0.15, 0.7, len * 0.3, len * 0.5) });
  for (let i = 0; i < 5; i++) noise(S, o, t + 0.08 + rnd(0, len * 0.6), { vol: vol * rnd(0.15, 0.3), bp: rnd(1500, 4000), q: 2, env: E(0.001, 0.01, 0.2, 0, 0.02) });
};

// Swing: airy band sweep with a lower body.
const whooshHD = (S, o, t, vol = 0.12, len = 0.18, lo = 600, hi = 4000) => {
  noise(S, o, t, { vol: vol * 1.2, bp: lo * 0.6, bp2: hi * 0.8, q: 0.8, env: E(len * 0.55, 0.02, 0.8, 0, len * 0.5) });
  noise(S, o, t, { vol: vol * 0.7, bp: lo * 0.3, bp2: hi * 0.2, q: 1.2, env: E(len * 0.5, 0.02, 0.8, 0, len * 0.4) });
};

// Bow: string snap, wooden knock and the arrow's hiss.
const bowHD = (S, o, t, vol = 0.12) => {
  tone(S, o, t, { w: 'tri', f: 196, f2: 180, vol: vol * 0.9, vib: 40, vibRate: 28, env: E(0.001, 0.05, 0.3, 0.02, 0.12) });
  noise(S, o, t, { vol: vol * 0.8, bp: 1200, q: 2, env: E(0.001, 0.01, 0.3, 0, 0.03) });
  tone(S, o, t, { w: 'sine', f: 180, f2: 70, slide: 0.06, vol: vol * 1.1, env: E(0.001, 0.03, 0.3, 0, 0.04) });
  whooshHD(S, o, t + 0.02, vol * 0.6, 0.14, 2500, 7000);
};

// Blade on armour: hiss transient plus inharmonic ringing partials ("shing").
const clankHD = (S, o, t, vol = 0.12, f = 600) => {
  const b = f * 1.8;
  noise(S, o, t, { vol: vol * 1.1, hp: 2500, env: E(0.001, 0.015, 0.3, 0, 0.05) });
  for (const [r, v, d] of [[1, 0.6, 0.45], [2.76, 0.5, 0.3], [5.4, 0.35, 0.16]]) ring(S, o, t, b * r, vol * v, d, rnd(-8, 8));
  tone(S, o, t, { w: 'sine', f: 150, f2: 60, slide: 0.06, vol: vol * 0.9, env: E(0.001, 0.03, 0.3, 0, 0.05) });
};

// Magic: rising bell arpeggio over a shimmering air swell.
const sparkleHD = (S, o, t, root = 84, n = 6, vol = 0.06, step = 0.035) => {
  const iv = [0, 4, 7, 12, 16, 19, 24];
  for (let i = 0; i < n; i++) {
    const f = midi(root + iv[i % iv.length]);
    ring(S, o, t + i * step, f, vol, 0.35, 6);
    ring(S, o, t + i * step, f * 2.01, vol * 0.3, 0.2);
  }
  noise(S, o, t, { vol: vol * 0.5, hp: 7000, env: E(n * step * 0.6, 0.05, 0.6, 0, 0.25) });
};

const chimeHD = (S, o, t, notes, step = 0.07, vol = 0.07) =>
  notes.forEach((n, i) => {
    ring(S, o, t + i * step, midi(n), vol * 1.1, 0.5);
    ring(S, o, t + i * step, midi(n) * 3.01, vol * 0.2, 0.2);
  });

const pick = (chip, hd) => (S, ...a) => (S.chip ? chip : hd)(S, ...a);
const ching = pick(chingChip, chingHD);
const jingle = pick(jingleChip, jingleHD);
const thud = pick(thudChip, thudHD);
const punch = pick(punchChip, punchHD);
const boom = pick(boomChip, boomHD);
const whoosh = pick(whooshChip, whooshHD);
const bow = pick(bowChip, bowHD);
const clank = pick(clankChip, clankHD);
const sparkle = pick(sparkleChip, sparkleHD);
const chime = pick(chimeChip, chimeHD);

// ---------- the catalogue ----------

export const SOUNDS = {
  // ----- UI & system -----
  uiHover: (S, o, t) => blip(S, o, t, 1400, 2200, 0.05, 'pulse25', 0.035),
  uiClick: (S, o, t) => { blip(S, o, t, 700, 1400, 0.05, 'square', 0.06); noise(S, o, t, { hold: 1, vol: 0.02, hp: 4000, env: E(0.001, 0.005, 0.2, 0, 0.01) }); },
  // Clunky mechanical cash register: key clack, double bell, drawer, coin bouncing.
  shopPurchase: (S, o, t) => {
    noise(S, o, t, { metal: 24, vol: 0.12, lp: 3000, env: E(0.001, 0.02, 0.2, 0, 0.03) });
    thud(S, o, t + 0.02, 0.12, 220);
    tone(S, o, t + 0.1, { w: 'pulse25', f: 1568, vol: 0.08, env: E(0.001, 0.08, 0.4, 0.05, 0.3) });
    tone(S, o, t + 0.1, { w: 'square', f: 2093, vol: 0.04, env: E(0.001, 0.06, 0.3, 0.05, 0.3) });
    tone(S, o, t + 0.28, { w: 'pulse25', f: 1568, vol: 0.06, env: E(0.001, 0.08, 0.4, 0.02, 0.25) });
    noise(S, o, t + 0.3, { hold: 8, vol: 0.1, lp: 1200, env: E(0.002, 0.04, 0.4, 0.03, 0.06) });
    [0, 0.12, 0.2, 0.25, 0.28].forEach((dt, i) => tone(S, o, t + 0.42 + dt, { w: 'pulse12', f: 2637 - i * 60, vol: 0.06 * (1 - i * 0.15), env: E(0.001, 0.02, 0.3, 0, 0.05) }));
  },
  buyTome: (S, o, t) => { flutter(S, o, t, 6, 0.05, 0.2); chime(S, o, t + 0.15, [79, 84, 88], 0.06, 0.06, 'pulse25'); },
  error: (S, o, t) => { tone(S, o, t, { w: 'square', f: 196, vol: 0.06, lp: 1500, env: E(0.002, 0.02, 0.8, 0.08, 0.03) }); tone(S, o, t + 0.13, { w: 'square', f: 147, vol: 0.06, lp: 1500, env: E(0.002, 0.02, 0.8, 0.12, 0.05) }); },
  goldTick: (S, o, t) => tone(S, o, t, { w: 'pulse12', f: midi(Math.random() < 0.5 ? 96 : 100), vol: 0.07, env: E(0.001, 0.02, 0.3, 0, 0.05) }),
  goldLoss: (S, o, t) => { seq(S, o, t, [[0, 1319, 0.05], [0.06, 988, 0.05], [0.12, 659, 0.12]], { w: 'pulse25', vol: 0.06 }); },
  levelUp: (S, o, t) => fanfare(S, o, t, [[0, 67, 0.07], [0.08, 72, 0.07], [0.16, 76, 0.07], [0.24, 79, 0.07], [0.32, 84, 0.3]], 0.07),
  relicDraft: (S, o, t) => { sparkle(S, o, t, 79, 7, 0.05, 0.05); choir(S, o, t + 0.1, [62, 69, 74], 0.5, 0.03); },
  relicPick: (S, o, t) => { fanfare(S, o, t, [[0, 74, 0.08], [0.09, 78, 0.08], [0.18, 81, 0.25]], 0.07); jingle(S, o, t + 0.2, 4, 0.04); },
  mutatorPick: (S, o, t) => { tone(S, o, t, { w: 'square', f: 110, f2: 82, vol: 0.08, lp: 900, env: E(0.002, 0.05, 0.6, 0.06, 0.12) }); tone(S, o, t + 0.03, { w: 'saw', f: 233, vol: 0.04, lp: 1600, vib: 30, env: E(0.002, 0.05, 0.6, 0.08, 0.15) }); noise(S, o, t, { metal: 24, vol: 0.05, lp: 1500, env: E(0.001, 0.03, 0.2, 0, 0.05) }); },
  mutatorNone: (S, o, t) => blip(S, o, t, 900, 600, 0.06, 'pulse25', 0.05),
  victory: (S, o, t) => fanfare(S, o, t, [[0, 72, 0.12], [0.13, 72, 0.06], [0.2, 72, 0.06], [0.27, 76, 0.2], [0.5, 74, 0.12], [0.63, 77, 0.12], [0.76, 79, 0.12], [0.9, 84, 0.6]], 0.08),
  // Game over: comical descending slide, then a noisy thud.
  defeat: (S, o, t) => {
    tone(S, o, t, { w: 'square', f: 880, f2: 110, slide: 1.1, vol: 0.08, vib: 40, vibRate: 7, lp: 2500, env: E(0.01, 0.1, 0.9, 0.95, 0.05) });
    tone(S, o, t, { w: 'tri', f: 440, f2: 55, slide: 1.1, vol: 0.08, env: E(0.01, 0.1, 0.9, 0.95, 0.05) });
    noise(S, o, t + 1.15, { hold: 4, vol: 0.3, lp: 1500, lp2: 120, env: E(0.001, 0.08, 0.4, 0.05, 0.3) });
    thud(S, o, t + 1.15, 0.35, 120);
  },
  // Own hero down: sad trombone.
  heroDown: (S, o, t) => seq(S, o, t, [[0, midi(67), 0.22], [0.26, midi(66), 0.22], [0.52, midi(65), 0.22], [0.78, midi(64), 0.6]], { w: 'saw', vol: 0.06, lp: 1400, vib: 25, vibRate: 5 }),
  waveStart: (S, o, t) => seq(S, o, t, [[0, midi(62), 0.12], [0.14, midi(62), 0.06], [0.22, midi(69), 0.35]], { w: 'saw', vol: 0.06, lp: 1800 }),
  bossWave: (S, o, t) => { seq(S, o, t, [[0, midi(50), 0.25], [0.3, midi(53), 0.25], [0.6, midi(49), 0.5]], { w: 'saw', vol: 0.07, lp: 1200, vib: 10 }); thud(S, o, t, 0.2, 90); thud(S, o, t + 0.6, 0.2, 80); },
  finalWave: (S, o, t) => { for (let i = 0; i < 3; i++) seq(S, o, t + i * 0.45, [[0, midi(62 + i), 0.15], [0.17, midi(69 + i), 0.22]], { w: 'saw', vol: 0.07, lp: 1800 }); thud(S, o, t + 1.35, 0.25, 90); },
  bossDown: (S, o, t) => { boom(S, o, t, 0.15, 0.5); fanfare(S, o, t + 0.25, [[0, 67, 0.1], [0.11, 71, 0.1], [0.22, 74, 0.1], [0.33, 79, 0.4]], 0.08); },
  guildBoss: (S, o, t) => {
    // Arena gong (metallic noise + inharmonic squares), then a short call to arms.
    noise(S, o, t, { metal: 24, vol: 0.12, lp: 2500, env: E(0.002, 0.2, 0.4, 0.2, 0.8) });
    for (const m of [1, 1.47, 2.09]) tone(S, o, t, { w: 'sine', f: 140 * m, vol: 0.08 / m, vib: 6, env: E(0.002, 0.3, 0.4, 0.2, 0.9) });
    seq(S, o, t + 0.5, [[0, midi(57), 0.1], [0.12, midi(57), 0.1], [0.24, midi(64), 0.3]], { w: 'saw', vol: 0.06, lp: 1800 });
  },
  guildDone: (S, o, t) => { fanfare(S, o, t, [[0, 72, 0.1], [0.11, 76, 0.1], [0.22, 79, 0.1], [0.33, 84, 0.1], [0.44, 79, 0.1], [0.55, 84, 0.5]], 0.08); jingle(S, o, t + 0.6, 10, 0.04); },
  artifact: (S, o, t) => { seq(S, o, t, [[0, midi(79), 0.08], [0.09, midi(80), 0.08], [0.18, midi(81), 0.08], [0.27, midi(82), 0.08], [0.36, midi(83), 0.08], [0.45, midi(84), 0.5]], { w: 'pulse25', vol: 0.07 }); sparkle(S, o, t + 0.45, 84, 6, 0.04); },
  castleUpgrade: (S, o, t) => { for (let i = 0; i < 3; i++) clank(S, o, t + i * 0.16, 0.08, 700 + i * 60); chime(S, o, t + 0.5, [72, 79], 0.08, 0.06); },
  portalOpen: (S, o, t) => { tone(S, o, t, { w: 'pulse25', f: 200, f2: 1600, slide: 0.9, vol: 0.06, vib: 300, vibRate: 12, env: E(0.05, 0.1, 0.8, 0.7, 0.3) }); sparkle(S, o, t + 0.6, 79, 7, 0.04); },
  barracksDown: (S, o, t) => { boom(S, o, t, 0.25, 0.8); for (let i = 0; i < 4; i++) thud(S, o, t + 0.2 + i * 0.12, 0.12, 160 - i * 20); },
  gardenCleared: (S, o, t) => fanfare(S, o, t, [[0, 74, 0.08], [0.09, 78, 0.08], [0.18, 81, 0.08], [0.27, 86, 0.35]], 0.07),
  farmBoss: (S, o, t) => { squawk(S, o, t, 800, 0.08, 0.15); squawk(S, o, t + 0.2, 950, 0.08, 0.25); seq(S, o, t + 0.5, [[0, midi(55), 0.12], [0.14, midi(62), 0.25]], { w: 'saw', vol: 0.05, lp: 1500 }); },
  chatPing: (S, o, t) => { blip(S, o, t, 1047, null, 0.04, 'pulse25', 0.035); blip(S, o, t + 0.06, 1568, null, 0.06, 'pulse25', 0.03); },
  relicOther: (S, o, t) => sparkle(S, o, t, 81, 4, 0.035, 0.05),
  playerJoined: (S, o, t) => chime(S, o, t, [76, 83], 0.07, 0.05, 'pulse25'),
  playerLeft: (S, o, t) => chime(S, o, t, [83, 76], 0.07, 0.05, 'pulse25'),
  bossIntro: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 73, vol: 0.08, lp: 900, vib: 15, env: E(0.05, 0.1, 0.8, 0.4, 0.3) }); tone(S, o, t, { w: 'square', f: 110, vol: 0.05, lp: 1200, env: E(0.05, 0.1, 0.8, 0.4, 0.3) }); thud(S, o, t, 0.25, 80); },

  // ----- UX telegraphs -----
  // One staccato pulse of the danger alarm; the engine repeats it 4x per second.
  // Must-hear: the saw needs more level than the old square to cut through the fight.
  redTelegraphAlarm: (S, o, t) => (S.chip
    ? tone(S, o, t, { w: 'square', f: 880, vol: 0.05, lp: 2600, env: E(0.004, 0.02, 0.8, 0.05, 0.02) })
    : tone(S, o, t, { w: 'saw', f: 880, vol: 0.11, lp: 4000, env: E(0.004, 0.02, 0.8, 0.05, 0.02) })),
  // Friendly heal zone: soft ascending C-E-G-C.
  healZone: (S, o, t) => seq(S, o, t, [[0, midi(72), 0.09], [0.08, midi(76), 0.09], [0.16, midi(79), 0.09], [0.24, midi(84), 0.25]], { w: 'tri', vol: 0.06 }),

  // ----- hero basic attacks -----
  swing_karl: (S, o, t) => { whoosh(S, o, t, 0.09, 0.14, 300, 1800); punch(S, o, t + 0.13, 0.14); },
  swing_jeanne: (S, o, t) => { whoosh(S, o, t, 0.08, 0.12, 900, 5000); clank(S, o, t + 0.11, 0.07, 900); },
  swing_lancelot: (S, o, t) => { squeak(S, o, t, 1500, 0.03, 0.08); whoosh(S, o, t, 0.08, 0.18, 300, 1500); clank(S, o, t + 0.16, 0.09, 520); },
  swing_kuschelbaer: (S, o, t) => { whoosh(S, o, t, 0.08, 0.15, 300, 1200); thud(S, o, t + 0.13, 0.18, 120); },
  shoot_robin: (S, o, t) => bow(S, o, t, 0.08),
  shoot_hildegard: (S, o, t) => { whoosh(S, o, t, 0.05, 0.12, 1500, 5000); blip(S, o, t, 1200, 1600, 0.05, 'tri', 0.05); },
  shoot_nostradamus: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 300, f2: 1400, slide: 0.15, vol: 0.06, vib: 200, vibRate: 25, env: E(0.002, 0.05, 0.6, 0.06, 0.06) }),
  shoot_glyphosat: (S, o, t) => { whoosh(S, o, t, 0.05, 0.12, 800, 3000); bubbles(S, o, t + 0.02, 2, 0.04); },
  shoot_papst: (S, o, t) => { whoosh(S, o, t, 0.04, 0.1, 1200, 4000); ching(S, o, t + 0.02, 0.04, rnd(-1, 1) * 2 | 0); },
  // The bard plays a random (in tune!) pentatonic note per shot.
  shoot_barde: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: midi(72 + [0, 2, 4, 7, 9, 12][(Math.random() * 6) | 0]), vol: 0.06, vib: 20, env: E(0.002, 0.04, 0.6, 0.06, 0.12) }),
  // Sultanate: melee swings and ranged shots in the same families as the kingdom's heroes.
  swing_rostam: (S, o, t) => { whoosh(S, o, t, 0.1, 0.18, 250, 1400); thud(S, o, t + 0.16, 0.2, 100); },
  swing_kaveh: (S, o, t) => { whoosh(S, o, t, 0.09, 0.15, 300, 1600); clank(S, o, t + 0.14, 0.1, 420); },
  swing_sindbad: (S, o, t) => { whoosh(S, o, t, 0.09, 0.16, 300, 2000); clank(S, o, t + 0.15, 0.08, 300); },
  swing_alibaba: (S, o, t) => { whoosh(S, o, t, 0.08, 0.1, 1200, 6000); clank(S, o, t + 0.09, 0.05, 1300); },
  shoot_antara: (S, o, t) => bow(S, o, t, 0.08),
  shoot_ibnsina: (S, o, t) => { whoosh(S, o, t, 0.05, 0.12, 900, 3200); bubbles(S, o, t + 0.02, 2, 0.04); },
  shoot_dschinn: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 420, f2: 1700, slide: 0.12, vol: 0.06, vib: 260, vibRate: 30, env: E(0.002, 0.05, 0.6, 0.06, 0.08) }),
  shoot_dschasari: (S, o, t) => { whoosh(S, o, t, 0.05, 0.1, 1000, 3500); clank(S, o, t + 0.03, 0.04, 1500); },
  shoot_harun: (S, o, t) => { whoosh(S, o, t, 0.04, 0.1, 1200, 4000); ching(S, o, t + 0.02, 0.04, 1); },
  shoot_scheherazade: (S, o, t) => { whoosh(S, o, t, 0.05, 0.12, 1500, 5000); blip(S, o, t, 900, 1350, 0.06, 'tri', 0.05); },
  shoot_bazaarArcher: (S, o, t) => bow(S, o, t, 0.06),
  shoot_castle: (S, o, t) => bow(S, o, t, 0.035),
  shoot_poacher: (S, o, t) => bow(S, o, t, 0.06),
  shoot_monk: (S, o, t) => whoosh(S, o, t, 0.05, 0.14, 700, 2400),
  shoot_ablass: (S, o, t) => { flutter(S, o, t, 4, 0.05, 0.12); whoosh(S, o, t, 0.06, 0.15, 900, 3000); },
  shoot_catapult: (S, o, t) => { thud(S, o, t, 0.18, 180); whoosh(S, o, t + 0.08, 0.08, 0.3, 300, 1500); },
  hit_arrow: (S, o, t) => { noise(S, o, t, { hold: 4, vol: 0.08, bp: 1200, q: 3, env: PERC }); tone(S, o, t, { w: 'sine', f: 220, f2: 60, slide: 0.05, vol: 0.09, env: E(0.001, 0.03, 0.3, 0, 0.04) }); oof(S, o, t, 260, 0.03); },
  hit_herb: (S, o, t) => noise(S, o, t, { hold: 2, vol: 0.15, bp: 2500, q: 1, env: E(0.002, 0.04, 0.3, 0, 0.08) }),
  hit_orb: (S, o, t) => tone(S, o, t, { w: 'square', f: 900, f2: 120, slide: 0.12, vol: 0.05, lp: 3000, env: E(0.001, 0.05, 0.4, 0.02, 0.06) }),
  hit_vial: (S, o, t) => { noise(S, o, t, { metal: 2, vol: 0.05, hp: 3000, env: E(0.001, 0.02, 0.3, 0, 0.05) }); bubbles(S, o, t + 0.03, 2, 0.04); },
  hit_coin: (S, o, t) => tone(S, o, t, { w: 'pulse12', f: 2637, vol: 0.11, env: E(0.001, 0.02, 0.3, 0, 0.06) }),
  hit_note: (S, o, t) => pop(S, o, t, 0.06, 1200),
  hit_bottle: (S, o, t) => {
    if (S.chip) return noise(S, o, t, { metal: 2, vol: 0.05, hp: 2500, env: E(0.001, 0.02, 0.3, 0, 0.06) });
    noise(S, o, t, { vol: 0.06, hp: 3000, env: E(0.001, 0.01, 0.3, 0, 0.03) });
    ring(S, o, t, 2300, 0.06, 0.14);
    return ring(S, o, t, 2300 * 2.76, 0.025, 0.07);
  },
  hit_scroll: (S, o, t) => noise(S, o, t, { hold: 2, vol: 0.18, bp: 1800, q: 1, env: E(0.002, 0.03, 0.3, 0, 0.05) }),
  hit_boulder: (S, o, t) => { punch(S, o, t, 0.25); noise(S, o, t + 0.05, { hold: 8, vol: 0.08, lp: 1500, env: E(0.002, 0.1, 0.3, 0.05, 0.2) }); },

  // ----- abilities: Karl der Kahle -----
  // Bald Reflection: bright pitch flash plus a short white-noise burst.
  baldGleam: (S, o, t) => {
    tone(S, o, t, { w: 'pulse12', f: 1600, f2: 4200, slide: 0.08, vol: 0.08, env: E(0.001, 0.05, 0.5, 0.05, 0.15) });
    noise(S, o, t, { hold: 1, vol: 0.12, hp: 4000, env: E(0.001, 0.03, 0.3, 0, 0.08) });
    sparkle(S, o, t + 0.08, 91, 4, 0.04, 0.03);
  },
  // Imperial Taunt: growly saw "RAAAH" plus a drum hit.
  roar: (S, o, t) => {
    tone(S, o, t, { w: 'saw', f: 160, f2: 90, slide: 0.6, vol: 0.12, vib: 120, vibRate: 18, lp: 1500, env: E(0.02, 0.1, 0.8, 0.35, 0.15) });
    tone(S, o, t, { w: 'square', f: 80, f2: 45, slide: 0.6, vol: 0.06, lp: 800, env: E(0.02, 0.1, 0.8, 0.35, 0.15) });
    thud(S, o, t, 0.2, 110);
  },
  civilService: (S, o, t) => { flutter(S, o, t, 10, 0.06, 0.45); tone(S, o, t, { w: 'tri', f: 1400, f2: 300, slide: 0.5, vol: 0.05, env: E(0.01, 0.05, 0.8, 0.4, 0.05) }); },
  'civilService.slam': (S, o, t) => { thud(S, o, t, 0.3, 120); flutter(S, o, t + 0.03, 8, 0.05, 0.3); noise(S, o, t, { hold: 8, vol: 0.1, lp: 1200, env: E(0.002, 0.08, 0.3, 0.02, 0.15) }); },
  lastShirt: (S, o, t) => { noise(S, o, t, { hold: 1, vol: 0.1, bp: 3000, bp2: 1200, q: 2, env: E(0.002, 0.1, 0.6, 0.05, 0.08) }); fanfare(S, o, t + 0.15, [[0, 60, 0.08], [0.09, 64, 0.08], [0.18, 67, 0.08], [0.27, 72, 0.35]], 0.08, 'saw'); },

  // ----- Hildegard von Bingen -----
  // Spelt Blessing: gentle dual-sine wobble with a soft chime.
  herbHeal: (S, o, t) => {
    tone(S, o, t, { w: 'sine', f: 523, vol: 0.07, vib: 25, vibRate: 5, env: E(0.08, 0.1, 0.8, 0.35, 0.3) });
    tone(S, o, t, { w: 'sine', f: 528, vol: 0.07, vib: 25, vibRate: 4.3, env: E(0.08, 0.1, 0.8, 0.35, 0.3) });
    chime(S, o, t + 0.15, [84, 88, 91], 0.08, 0.04, 'tri');
  },
  chamomileAura: (S, o, t) => { choir(S, o, t, [60, 64, 67], 0.5, 0.035); for (let i = 0; i < 3; i++) squeak(S, o, t + 0.2 + i * 0.15, 2600 + i * 200, 0.025, 0.06); },
  nettleField: (S, o, t) => { for (let i = 0; i < 6; i++) noise(S, o, t + i * 0.05, { metal: 2, vol: 0.05, hp: 2500, env: E(0.001, 0.02, 0.2, 0, 0.03) }); tone(S, o, t, { w: 'tri', f: 150, f2: 300, slide: 0.3, vol: 0.08, env: E(0.01, 0.05, 0.6, 0.2, 0.1) }); },
  revelation: (S, o, t) => { choir(S, o, t, [60, 67, 72, 76], 1.0, 0.035); sparkle(S, o, t + 0.1, 84, 7, 0.04, 0.06); chime(S, o, t + 0.6, [84, 91, 96], 0.1, 0.05); },

  // ----- Robin von Loxley -----
  // Tax Evasion Shot: fast bow sweep, then a high "cha-ching".
  taxShot: (S, o, t) => {
    tone(S, o, t, { w: 'saw', f: 2400, f2: 200, slide: 0.12, vol: 0.08, lp: 5000, env: E(0.001, 0.03, 0.7, 0.06, 0.04) });
    bow(S, o, t, 0.08);
    noise(S, o, t + 0.16, { metal: 24, vol: 0.06, hp: 2000, env: E(0.001, 0.02, 0.2, 0, 0.03) });
    ching(S, o, t + 0.18, 0.1, 5);
  },
  bushCamo: (S, o, t) => { flutter(S, o, t, 8, 0.07, 0.3); tone(S, o, t + 0.1, { w: 'sine', f: 600, f2: 150, slide: 0.2, vol: 0.08, vib: 100, vibRate: 15, env: E(0.002, 0.05, 0.7, 0.15, 0.05) }); },
  smugMockery: (S, o, t) => taunt(S, o, t, 76, 0.07),
  arrowRain: (S, o, t) => { for (let i = 0; i < 3; i++) bow(S, o, t + i * 0.05, 0.05); for (let i = 0; i < 6; i++) noise(S, o, t + 0.25 + rnd(0, 0.3), { hold: 4, vol: 0.05, bp: 1000, q: 3, env: PERC }); },

  // ----- Jeanne d'Arc -----
  // Holy Flame: sharp metallic sawtooth impact plus a short noise burn.
  holyFlame: (S, o, t) => {
    tone(S, o, t, { w: 'saw', f: 1200, f2: 300, slide: 0.1, vol: 0.1, lp: 6000, env: E(0.001, 0.04, 0.5, 0.03, 0.08) });
    clank(S, o, t, 0.08, 1100);
    noise(S, o, t + 0.02, { hold: 2, vol: 0.1, lp: 6000, lp2: 1200, env: E(0.01, 0.1, 0.6, 0.2, 0.25) });
  },
  bannerCharge: (S, o, t) => { seq(S, o, t, [[0, midi(67), 0.06], [0.07, midi(72), 0.14]], { w: 'saw', vol: 0.06, lp: 2200 }); whoosh(S, o, t, 0.1, 0.25, 300, 2500); },
  'bannerCharge.smash': (S, o, t) => { clank(S, o, t, 0.1, 700); punch(S, o, t, 0.22); },
  divineShield: (S, o, t) => { tone(S, o, t, { w: 'pulse25', f: 523, arp: [0, 4, 7, 12], arpStep: 0.04, vol: 0.05, env: E(0.01, 0.1, 0.7, 0.4, 0.2) }); chime(S, o, t, [84, 91], 0.1, 0.05, 'sine'); },
  blazingFaith: (S, o, t) => { boom(S, o, t, 0.3, 0.8); choir(S, o, t + 0.05, [64, 71, 76], 0.6, 0.04); sparkle(S, o, t + 0.3, 88, 5, 0.04); },
  faithPulse: (S, o, t) => tone(S, o, t, { w: 'tri', f: 523, f2: 784, slide: 0.12, vol: 0.025, env: E(0.01, 0.05, 0.4, 0, 0.15) }),

  // ----- Nostradamus -----
  // Predicted Impact: a falling whistle during the 1 s warning, then the meteor.
  doomMeteor: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 2400, f2: 300, slide: 0.95, vol: 0.05, lp: 4000, env: E(0.05, 0.1, 0.9, 0.75, 0.05) }),
  'doomMeteor.meteor': (S, o, t) => boom(S, o, t, 0.35, 0.8),
  plagueProphecy: (S, o, t) => { tone(S, o, t, { w: 'pulse25', f: 147, vol: 0.06, vib: 60, vibRate: 3, lp: 1200, env: E(0.1, 0.1, 0.8, 0.5, 0.3) }); tone(S, o, t, { w: 'pulse25', f: 156, vol: 0.05, vib: 60, vibRate: 2.5, lp: 1200, env: E(0.1, 0.1, 0.8, 0.5, 0.3) }); taunt(S, o, t + 0.3, 62, 0.03); },
  astroShield: (S, o, t) => { tone(S, o, t, { w: 'sine', f: 400, f2: 1600, slide: 0.3, vol: 0.06, vib: 50, vibRate: 10, env: E(0.01, 0.05, 0.8, 0.25, 0.1) }); sparkle(S, o, t + 0.2, 88, 6, 0.035, 0.04); },
  // 1599 Apocalypse: deep LFO rumble sweeping up during the warning ...
  endOfDays: (S, o, t) => {
    tone(S, o, t, { w: 'saw', f: 40, f2: 120, slide: 1.9, vol: 0.12, vib: 400, vibRate: 6, lp: 400, lp2: 1800, env: E(0.3, 0.2, 0.9, 1.3, 0.15) });
    tone(S, o, t, { w: 'square', f: 55, f2: 82, slide: 1.9, vol: 0.05, vib: 200, vibRate: 3, lp: 600, env: E(0.3, 0.2, 0.9, 1.3, 0.15) });
    noise(S, o, t, { hold: 32, vol: 0.15, lp: 300, lp2: 1200, env: E(0.5, 0.2, 0.9, 1.1, 0.15) });
  },
  // ... ending in a big retro explosion.
  'endOfDays.meteor': (S, o, t) => { boom(S, o, t, 0.5, 1.4); punch(S, o, t, 0.3); },

  // ----- Sir Lancelot der Rostige -----
  // Creak & Clatter: squeaky modulated sweep plus clunky metal noise.
  creakClatter: (S, o, t) => {
    tone(S, o, t, { w: 'pulse12', f: 1400, f2: 2600, slide: 0.35, vol: 0.05, vib: 250, vibRate: 14, env: E(0.01, 0.05, 0.8, 0.3, 0.05) });
    tone(S, o, t + 0.1, { w: 'saw', f: 300, f2: 420, slide: 0.3, vol: 0.04, vib: 150, vibRate: 9, lp: 3000, env: E(0.02, 0.05, 0.8, 0.2, 0.05) });
    for (let i = 0; i < 5; i++) clank(S, o, t + 0.12 + i * rnd(0.05, 0.09), 0.06, rnd(400, 900));
  },
  rustKick: (S, o, t) => { tone(S, o, t, { w: 'sine', f: 150, f2: 600, slide: 0.12, vol: 0.12, env: E(0.002, 0.05, 0.6, 0.05, 0.05) }); clank(S, o, t + 0.08, 0.1, 500); noise(S, o, t + 0.1, { hold: 2, vol: 0.05, bp: 3000, q: 2, env: E(0.002, 0.05, 0.3, 0.05, 0.1) }); },
  rustGrease: (S, o, t) => { for (let i = 0; i < 3; i++) tone(S, o, t + i * 0.09, { w: 'sine', f: 300, f2: 900, slide: 0.06, vol: 0.06, fm: [1.5, 200], env: E(0.002, 0.03, 0.5, 0.02, 0.03) }); tone(S, o, t + 0.3, { w: 'tri', f: 400, f2: 1600, slide: 0.3, vol: 0.06, env: E(0.01, 0.05, 0.8, 0.2, 0.05) }); },
  loadingStop: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 600, f2: 60, slide: 0.8, vol: 0.08, lp: 2500, env: E(0.01, 0.1, 0.9, 0.65, 0.05) }); for (let i = 0; i < 6; i++) noise(S, o, t + i * 0.13, { metal: 8, vol: 0.05, lp: 2000, env: E(0.002, 0.04, 0.3, 0, 0.05) }); clank(S, o, t + 0.85, 0.12, 300); thud(S, o, t + 0.85, 0.2, 100); },

  // ----- Alchemist Glyphosat -----
  // Weed Killer: bubbly FM pitch drops plus fizzing white noise.
  weedKiller: (S, o, t) => { bubbles(S, o, t, 6, 0.07); fizz(S, o, t + 0.05, 0.06, 0.6); },
  fertilizerBlast: (S, o, t) => noise(S, o, t, { hold: 1, vol: 0.05, hp: 3000, rate: 0.6, rate2: 1, env: E(0.6, 0.1, 0.9, 0.2, 0.05) }),
  'fertilizerBlast.meteor': (S, o, t) => { boom(S, o, t, 0.3, 0.6); tone(S, o, t + 0.05, { w: 'pulse25', f: 70, f2: 50, vol: 0.06, vib: 300, vibRate: 25, lp: 600, env: E(0.01, 0.05, 0.8, 0.2, 0.1) }); },
  corrosiveFog: (S, o, t) => { fizz(S, o, t, 0.05, 1.0); bubbles(S, o, t + 0.1, 4, 0.04); },
  clearCutting: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 110, f2: 160, slide: 0.4, vol: 0.06, vib: 400, vibRate: 30, lp: 2000, env: E(0.05, 0.05, 0.9, 0.7, 0.2) }); noise(S, o, t, { hold: 2, vol: 0.05, bp: 1500, q: 1, env: E(0.05, 0.05, 0.9, 0.7, 0.2) }); fizz(S, o, t + 0.3, 0.04, 0.6); },

  // ----- Papst Johannes der Gierige -----
  bagThrow: (S, o, t) => { whoosh(S, o, t, 0.05, 0.12, 600, 2400); jingle(S, o, t + 0.1, 3, 0.05); },
  // Indulgence Shield: rapid coin jingle plus choir-like dual triangles.
  indulgenceShield: (S, o, t) => { jingle(S, o, t, 8, 0.06, 0.03); choir(S, o, t + 0.1, [67, 71, 74], 0.4, 0.04); },
  greedAura: (S, o, t) => { jingle(S, o, t, 10, 0.04, 0.05); seq(S, o, t + 0.3, [[0, 220, 0.07], [0.12, 196, 0.07], [0.24, 175, 0.12]], { w: 'square', vol: 0.05, lp: 1500, vib: 40 }); },
  greatAbsolution: (S, o, t) => { choir(S, o, t, [55, 62, 67, 71], 1.0, 0.04); for (let i = 0; i < 3; i++) clank(S, o, t + i * 0.35, 0.05, 1050); ching(S, o, t + 1.1, 0.07, 0); },

  // ----- Barde Falschgesang -----
  // Off-Key C-Minor: dissonant pulse cluster plus a comical pop.
  offKey: (S, o, t) => {
    for (const [f, d] of [[262, 0], [277, 30], [311, -40], [370, 20]]) tone(S, o, t, { w: 'pulse25', f, f2: f * 0.94, slide: 0.4, detune: d, vol: 0.045, vib: 70, vibRate: 7, env: E(0.005, 0.05, 0.8, 0.25, 0.08) });
    pop(S, o, t + 0.42, 0.14, 800);
  },
  snappedString: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 1600, f2: 120, slide: 0.15, vol: 0.07, lp: 5000, env: E(0.001, 0.05, 0.5, 0.05, 0.08) }); tone(S, o, t + 0.05, { w: 'sine', f: 200, f2: 160, vol: 0.08, vib: 300, vibRate: 18, env: E(0.002, 0.05, 0.6, 0.15, 0.1) }); },
  escapeBallad: (S, o, t) => seq(S, o, t, [[0, midi(72), 0.06], [0.06, midi(74), 0.06], [0.12, midi(76), 0.06], [0.18, midi(79), 0.06], [0.24, midi(81), 0.06], [0.3, midi(84), 0.15]], { w: 'pulse25', vol: 0.06 }),
  concert: (S, o, t) => {
    const mel = [60, 63, 59, 66, 61, 58, 64, 57];
    mel.forEach((n, i) => tone(S, o, t + i * 0.16, { w: 'pulse25', f: midi(n) * rnd(0.97, 1.03), vol: 0.06, vib: 80, vibRate: 6, env: E(0.005, 0.04, 0.8, 0.08, 0.05) }));
    mel.forEach((n, i) => tone(S, o, t + i * 0.16, { w: 'square', f: midi(n - 11), vol: 0.035, lp: 1500, env: E(0.005, 0.04, 0.8, 0.08, 0.05) }));
    pop(S, o, t + 1.3, 0.12, 700);
  },

  // ----- Rostam -----
  maceSmash: (S, o, t) => { whoosh(S, o, t, 0.1, 0.2, 200, 1800); thud(S, o, t + 0.15, 0.3, 100); clank(S, o, t + 0.16, 0.06, 400); },
  rakhshKick: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 700, f2: 350, slide: 0.25, vol: 0.07, vib: 60, vibRate: 22, lp: 2500, env: E(0.01, 0.05, 0.7, 0.15, 0.1) }); punch(S, o, t + 0.2, 0.3); thud(S, o, t + 0.22, 0.15, 180); },
  leopardHide: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 220, f2: 140, slide: 0.3, vol: 0.06, lp: 900, vib: 40, vibRate: 30, env: E(0.02, 0.1, 0.6, 0.2, 0.1) }); noise(S, o, t, { hold: 6, vol: 0.06, lp: 1500, env: E(0.01, 0.05, 0.4, 0.1, 0.1) }); },
  tooHardStomp: (S, o, t) => { boom(S, o, t, 0.45, 1.0); for (let i = 0; i < 5; i++) noise(S, o, t + 0.1 + i * 0.06, { hold: 3, vol: 0.05, bp: 900, q: 2, env: PERC }); oof(S, o, t + 0.5, 220, 0.07); },
  // ----- Kaveh -----
  hammerThrow: (S, o, t) => { whoosh(S, o, t, 0.1, 0.3, 300, 2500); clank(S, o, t + 0.3, 0.12, 800); clank(S, o, t + 0.34, 0.06, 1300); },
  apronBanner: (S, o, t) => { flutter(S, o, t, 6, 0.06, 0.3); fanfare(S, o, t + 0.1, [[0, 55, 0.08], [0.1, 62, 0.08], [0.2, 67, 0.25]], 0.07, 'saw'); },
  anvilDrop: (S, o, t) => tone(S, o, t, { w: 'sine', f: 1800, f2: 300, slide: 0.9, vol: 0.05, env: E(0.01, 0.1, 0.8, 0.7, 0.05) }),
  'anvilDrop.slam': (S, o, t) => { clank(S, o, t, 0.16, 500); clank(S, o, t + 0.01, 0.1, 1700); thud(S, o, t, 0.35, 90); },
  uprising: (S, o, t) => { for (let i = 0; i < 5; i++) oof(S, o, t + i * 0.07, rnd(180, 320), 0.05); noise(S, o, t, { hold: 2, vol: 0.06, bp: 1200, q: 1, env: E(0.05, 0.2, 0.6, 0.4, 0.3) }); clank(S, o, t + 0.3, 0.06, 900); },
  // ----- Sindbad -----
  anchorHook: (S, o, t) => { for (let i = 0; i < 5; i++) clank(S, o, t + i * 0.04, 0.05, 1200 + i * 100); thud(S, o, t + 0.25, 0.2, 150); },
  seaLegs: (S, o, t) => { tone(S, o, t, { w: 'sine', f: 300, vol: 0.06, vib: 80, vibRate: 3, env: E(0.05, 0.1, 0.7, 0.4, 0.2) }); squawk(S, o, t + 0.2, 1100, 0.06, 0.15); },
  shipwreck: (S, o, t) => { noise(S, o, t, { hold: 1, vol: 0.14, lp: 2000, lp2: 400, env: E(0.05, 0.15, 0.7, 0.3, 0.4) }); clank(S, o, t + 0.25, 0.05, 300); thud(S, o, t + 0.3, 0.15, 90); },
  rocAttack: (S, o, t) => { squawk(S, o, t, 600, 0.12, 0.45); whoosh(S, o, t + 0.3, 0.12, 0.5, 200, 2000); },
  'rocAttack.meteor': (S, o, t) => { boom(S, o, t, 0.3, 0.6); noise(S, o, t, { hold: 6, vol: 0.08, lp: 1200, env: E(0.002, 0.05, 0.4, 0.05, 0.2) }); },
  // ----- Ali Baba -----
  pickpocket: (S, o, t) => { punch(S, o, t, 0.2); jingle(S, o, t + 0.08, 4, 0.06); },
  oilJar: (S, o, t) => { pop(S, o, t, 0.15, 400); tone(S, o, t + 0.05, { w: 'sine', f: 200, f2: 120, slide: 0.2, vol: 0.08, env: E(0.01, 0.05, 0.5, 0.1, 0.1) }); },
  openSesame: (S, o, t) => { noise(S, o, t, { hold: 12, vol: 0.1, lp: 600, env: E(0.05, 0.2, 0.7, 0.3, 0.2) }); sparkle(S, o, t + 0.3, 86, 4, 0.04); },
  fortyThieves: (S, o, t) => { for (let i = 0; i < 8; i++) noise(S, o, t + i * 0.05, { hold: 4, vol: 0.05, bp: 1500, q: 2, env: PERC }); whoosh(S, o, t + 0.1, 0.1, 0.4, 400, 3000); taunt(S, o, t + 0.3, 72, 0.05); },
  // ----- Antara -----
  mockingVerse: (S, o, t) => { bow(S, o, t, 0.09); seq(S, o, t + 0.05, [[0, midi(72), 0.06], [0.07, midi(76), 0.06], [0.14, midi(79), 0.1]], { w: 'tri', vol: 0.05 }); },
  selfPraise: (S, o, t) => fanfare(S, o, t, [[0, 67, 0.08], [0.09, 71, 0.08], [0.18, 74, 0.08], [0.27, 79, 0.3]], 0.07, 'pulse25'),
  camelLeap: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 200, f2: 120, slide: 0.3, vol: 0.06, vib: 30, vibRate: 12, lp: 1000, env: E(0.01, 0.1, 0.6, 0.15, 0.1) }); whoosh(S, o, t + 0.1, 0.08, 0.2); bow(S, o, t + 0.25, 0.06); },
  victoryOde: (S, o, t) => { choir(S, o, t, [62, 66, 69, 74], 0.6, 0.04); bow(S, o, t + 0.4, 0.12); whoosh(S, o, t + 0.45, 0.1, 0.8, 800, 5000); },
  // ----- Ibn Sina -----
  honeyDraught: (S, o, t) => { bubbles(S, o, t, 4, 0.06); chime(S, o, t + 0.2, [79, 84, 88], 0.07, 0.05, 'sine'); },
  bloodletting: (S, o, t) => { noise(S, o, t, { hold: 1, vol: 0.06, hp: 3000, env: E(0.001, 0.02, 0.3, 0, 0.05) }); tone(S, o, t + 0.05, { w: 'sine', f: 900, f2: 300, slide: 0.3, vol: 0.06, env: E(0.01, 0.05, 0.6, 0.2, 0.1) }); },
  canonThrow: (S, o, t) => { flutter(S, o, t, 5, 0.05, 0.25); thud(S, o, t + 0.3, 0.25, 160); },
  grandRounds: (S, o, t) => { choir(S, o, t, [60, 64, 67, 72], 0.9, 0.035); chime(S, o, t + 0.3, [84, 88, 91, 96], 0.1, 0.04); },
  // ----- Schwafelbart -----
  literalWish: (S, o, t) => { sparkle(S, o, t, 88, 4, 0.04); tone(S, o, t + 0.2, { w: 'saw', f: 500, vol: 0.06, vib: 80, vibRate: 14, lp: 2000, env: E(0.01, 0.05, 0.7, 0.3, 0.1) }); },
  smokeCloud: (S, o, t) => { noise(S, o, t, { hold: 2, vol: 0.1, lp: 1500, lp2: 500, env: E(0.05, 0.2, 0.6, 0.3, 0.3) }); pop(S, o, t, 0.1, 500); },
  backToLamp: (S, o, t) => { whoosh(S, o, t, 0.1, 0.3, 2000, 300); tone(S, o, t, { w: 'sine', f: 400, f2: 1600, slide: 0.3, vol: 0.05, env: E(0.01, 0.05, 0.6, 0.2, 0.1) }); },
  threeWishes: (S, o, t) => { sparkle(S, o, t, 84, 8, 0.05, 0.04); choir(S, o, t + 0.2, [61, 65, 68], 0.6, 0.04); pop(S, o, t + 0.6, 0.15, 800); },
  // ----- Al-Dschasari -----
  waterPump: (S, o, t) => { for (let i = 0; i < 3; i++) clank(S, o, t + i * 0.06, 0.04, 700); noise(S, o, t + 0.15, { hold: 1, vol: 0.12, hp: 800, lp: 5000, env: E(0.01, 0.05, 0.7, 0.3, 0.2) }); },
  automaton: (S, o, t) => { for (let i = 0; i < 6; i++) noise(S, o, t + i * 0.08, { metal: 8, vol: 0.04, hp: 3000, env: PERC }); blip(S, o, t + 0.5, 880, 1320, 0.08, 'square', 0.06); },
  gearTrap: (S, o, t) => { for (let i = 0; i < 4; i++) clank(S, o, t + i * 0.05, 0.04, 1500); },
  'gearTrap.smash': (S, o, t) => { clank(S, o, t, 0.14, 900); punch(S, o, t, 0.2); },
  elephantClock: (S, o, t) => { for (let i = 0; i < 4; i++) noise(S, o, t + i * 0.5, { metal: 6, vol: 0.18, hp: 2500, env: PERC }); },
  'elephantClock.slam': (S, o, t) => { tone(S, o, t, { w: 'sine', f: 196, vol: 0.12, env: E(0.002, 0.2, 0.6, 0.4, 0.8) }); tone(S, o, t, { w: 'sine', f: 392, vol: 0.06, env: E(0.002, 0.2, 0.5, 0.3, 0.6) }); thud(S, o, t, 0.25, 110); },
  // ----- Harun -----
  goldPurse: (S, o, t) => { whoosh(S, o, t, 0.06, 0.2); jingle(S, o, t + 0.2, 6, 0.06); thud(S, o, t + 0.2, 0.12, 200); },
  disguise: (S, o, t) => { flutter(S, o, t, 5, 0.05, 0.25); taunt(S, o, t + 0.2, 64, 0.05); },
  caliphGrace: (S, o, t) => { ching(S, o, t, 0.1, 3); jingle(S, o, t + 0.1, 8, 0.05, 0.03); },
  treasury: (S, o, t) => { fanfare(S, o, t, [[0, 60, 0.1], [0.12, 64, 0.1], [0.24, 67, 0.1], [0.36, 72, 0.4]], 0.08, 'saw'); jingle(S, o, t + 0.3, 12, 0.05, 0.03); },
  // ----- Scheherazade -----
  thrillingTale: (S, o, t) => { chime(S, o, t, [72, 76, 79, 83], 0.12, 0.05, 'sine'); tone(S, o, t + 0.5, { w: 'sine', f: 330, f2: 220, slide: 0.5, vol: 0.05, env: E(0.05, 0.1, 0.6, 0.3, 0.3) }); },
  flyingCarpet: (S, o, t) => { whoosh(S, o, t, 0.1, 0.5, 300, 2500); flutter(S, o, t + 0.1, 6, 0.04, 0.3); },
  cliffhanger: (S, o, t) => { seq(S, o, t, [[0, midi(64), 0.15], [0.2, midi(63), 0.15], [0.4, midi(62), 0.3]], { w: 'tri', vol: 0.05 }); },
  thousandNights: (S, o, t) => { choir(S, o, t, [57, 60, 64, 69], 1.2, 0.035); chime(S, o, t + 0.4, [81, 76, 72, 69], 0.15, 0.04, 'sine'); },

  // ----- Folterknecht Kuschelbär -----
  teddySlap: (S, o, t) => { noise(S, o, t, { hold: 1, vol: 0.14, bp: 2000, q: 0.8, env: E(0.001, 0.02, 0.3, 0, 0.05) }); thud(S, o, t, 0.15, 160); squeak(S, o, t + 0.08, 2200, 0.05, 0.08); },
  // Bear Hug: deep squishy bass thud plus a high squeak.
  bearHug: (S, o, t) => {
    tone(S, o, t, { w: 'sine', f: 110, f2: 45, slide: 0.25, vol: 0.2, fm: [0.5, 40], env: E(0.01, 0.1, 0.6, 0.08, 0.15) });
    noise(S, o, t, { hold: 16, vol: 0.1, lp: 500, env: E(0.01, 0.08, 0.4, 0.05, 0.1) });
    squeak(S, o, t + 0.22, 2400, 0.06, 0.14);
  },
  fluffyArmor: (S, o, t) => { noise(S, o, t, { hold: 4, vol: 0.08, lp: 1200, env: E(0.03, 0.1, 0.4, 0.05, 0.15) }); squeak(S, o, t + 0.12, 1900, 0.04, 0.1); chime(S, o, t + 0.2, [76, 81], 0.07, 0.04, 'sine'); },
  deadlyLove: (S, o, t) => { tone(S, o, t, { w: 'sine', f: 500, f2: 1500, slide: 0.12, vol: 0.06, env: E(0.01, 0.03, 0.8, 0.08, 0.04) }); pop(S, o, t + 0.16, 0.08, 1500); thud(S, o, t + 0.3, 0.12, 90); thud(S, o, t + 0.48, 0.1, 90); },
  'deadlyLove.meteor': (S, o, t) => { pop(S, o, t, 0.15, 600); boom(S, o, t, 0.2, 0.5); sparkle(S, o, t + 0.1, 84, 6, 0.04); },

  // ----- items and generic effects -----
  potHealth: (S, o, t) => { for (let i = 0; i < 3; i++) tone(S, o, t + i * 0.1, { w: 'sine', f: 300 - i * 30, f2: 180, slide: 0.06, vol: 0.08, env: E(0.002, 0.03, 0.5, 0, 0.03) }); chime(S, o, t + 0.32, [76, 79], 0.06, 0.04); },
  potMana: (S, o, t) => { for (let i = 0; i < 3; i++) tone(S, o, t + i * 0.1, { w: 'sine', f: 300 - i * 30, f2: 180, slide: 0.06, vol: 0.08, env: E(0.002, 0.03, 0.5, 0, 0.03) }); chime(S, o, t + 0.32, [83, 88], 0.06, 0.04, 'pulse12'); },
  tome: (S, o, t) => flutter(S, o, t, 5, 0.15, 0.15),
  level: (S, o, t) => SOUNDS.levelUp(S, o, t),
  tp: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 300, arp: [0, 7, 12, 19, 24, 31], arpStep: 0.04, vol: 0.05, env: E(0.002, 0.05, 0.8, 0.15, 0.05) }),
  unbanish: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 1200, arp: [0, -5, -12, -17], arpStep: 0.05, vol: 0.04, env: E(0.002, 0.05, 0.8, 0.1, 0.05) }),
  heal: (S, o, t) => chime(S, o, t, [72, 79], 0.06, 0.035),
  vision: (S, o, t) => sparkle(S, o, t, 79, 4, 0.035, 0.04),
  shield: (S, o, t) => { clank(S, o, t, 0.06, 800); chime(S, o, t + 0.05, [79, 86], 0.06, 0.04, 'pulse25'); },
  chain: (S, o, t) => { tone(S, o, t, { w: 'square', f: 2000, f2: 150, slide: 0.12, vol: 0.06, lp: 6000, env: E(0.001, 0.04, 0.5, 0.05, 0.05) }); noise(S, o, t, { hold: 1, vol: 0.06, hp: 2500, env: E(0.001, 0.05, 0.4, 0.04, 0.06) }); },
  heavyHit: (S, o, t) => punch(S, o, t, 0.35),
  smash: (S, o, t) => punch(S, o, t, 0.25),
  slam: (S, o, t) => { punch(S, o, t, 0.3); noise(S, o, t + 0.04, { hold: 8, vol: 0.1, lp: 1200, env: E(0.002, 0.1, 0.4, 0.05, 0.25) }); },
  meteor: (S, o, t) => boom(S, o, t, 0.3, 0.7),
  // Boss wind-up while its zone is drawn.
  slamWarn: (S, o, t) => tone(S, o, t, { w: 'tri', f: 110, f2: 330, slide: 0.4, vol: 0.06, vib: 30, vibRate: 9, env: E(0.05, 0.05, 0.8, 0.3, 0.08) }),

  // ----- bosses -----
  bossHeavy: (S, o, t) => { punch(S, o, t, 0.35); clank(S, o, t, 0.06, 400); },
  bossPhase: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 80, f2: 320, slide: 0.8, vol: 0.09, vib: 100, vibRate: 12, lp: 1800, env: E(0.05, 0.1, 0.9, 0.6, 0.15) }); thud(S, o, t + 0.85, 0.25, 90); },
  bossSummon: (S, o, t) => seq(S, o, t, [[0, midi(50), 0.15], [0.17, midi(57), 0.3]], { w: 'saw', vol: 0.07, lp: 1400, vib: 12 }),
  bossChains: (S, o, t) => { for (let i = 0; i < 8; i++) noise(S, o, t + i * 0.06, { metal: 2, vol: 0.06, hp: 1500, env: E(0.001, 0.03, 0.3, 0, 0.04) }); thud(S, o, t + 0.5, 0.2, 100); },
  bossRelicShock: (S, o, t) => { tone(S, o, t, { w: 'square', f: 3000, f2: 80, slide: 0.3, vol: 0.07, lp: 6000, env: E(0.001, 0.05, 0.6, 0.2, 0.1) }); noise(S, o, t, { hold: 1, vol: 0.08, hp: 2000, env: E(0.001, 0.05, 0.5, 0.15, 0.1) }); punch(S, o, t + 0.05, 0.3); },
  bossTithe: (S, o, t) => { seq(S, o, t, [[0, 2637, 0.04], [0.05, 2093, 0.04], [0.1, 1568, 0.04], [0.15, 1175, 0.04], [0.2, 880, 0.1]], { w: 'pulse12', vol: 0.06 }); tone(S, o, t + 0.1, { w: 'sine', f: 1200, f2: 200, slide: 0.3, vol: 0.05, env: E(0.01, 0.05, 0.8, 0.2, 0.05) }); },
  bossFeathers: (S, o, t) => { flutter(S, o, t, 12, 0.05, 0.6); squawk(S, o, t, 1000, 0.07, 0.15); },
  bossCackle: (S, o, t) => { for (let i = 0; i < 5; i++) squawk(S, o, t + i * 0.11, 800 + (i % 2) * 150, 0.06, 0.07); squawk(S, o, t + 0.6, 1100, 0.07, 0.3); },
  bossRage: (S, o, t) => { SOUNDS.roar(S, o, t); tone(S, o, t, { w: 'square', f: 440, f2: 880, slide: 0.5, vol: 0.04, vib: 200, vibRate: 20, lp: 2500, env: E(0.05, 0.05, 0.8, 0.4, 0.1) }); },
  // Boss telegraphs: a wind-up while the zone is drawn, ".hit" when it lands.
  bossShockwave: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 55, f2: 220, slide: 1.3, vol: 0.08, vib: 60, vibRate: 8, lp: 500, lp2: 2500, env: E(0.2, 0.1, 0.9, 1.0, 0.1) }); noise(S, o, t, { hold: 32, vol: 0.08, lp: 300, lp2: 1200, env: E(0.3, 0.1, 0.9, 0.9, 0.1) }); },
  'bossShockwave.hit': (S, o, t) => { punch(S, o, t, 0.35); tone(S, o, t, { w: 'square', f: 300, f2: 60, slide: 0.5, vol: 0.06, lp: 1500, env: E(0.002, 0.1, 0.6, 0.3, 0.2) }); noise(S, o, t + 0.05, { hold: 8, vol: 0.1, lp: 1500, lp2: 200, env: E(0.01, 0.2, 0.5, 0.2, 0.4) }); },
  bossMortar: (S, o, t) => tone(S, o, t, { w: 'pulse25', f: 1800, f2: 250, slide: 1.4, vol: 0.045, lp: 3500, env: E(0.05, 0.1, 0.9, 1.2, 0.05) }),
  'bossMortar.hit': (S, o, t) => boom(S, o, t, 0.3, 0.7),
  bossIndulgence: (S, o, t) => { choir(S, o, t, [50, 53, 57], 1.0, 0.035); jingle(S, o, t + 0.8, 4, 0.04, 0.06); },
  'bossIndulgence.hit': (S, o, t) => { boom(S, o, t, 0.25, 0.6); jingle(S, o, t + 0.05, 6, 0.05, 0.03); },
  bossCharge: (S, o, t) => { for (let i = 0; i < 2; i++) noise(S, o, t + i * 0.25, { hold: 2, vol: 0.1, bp: 700, q: 1.5, env: E(0.01, 0.05, 0.5, 0.05, 0.1) }); seq(S, o, t + 0.6, [[0, midi(50), 0.12], [0.14, midi(57), 0.4]], { w: 'saw', vol: 0.07, lp: 1500 }); },
  'bossCharge.hit': (S, o, t) => { punch(S, o, t, 0.35); thud(S, o, t + 0.08, 0.2, 100); },
  bossStampede: (S, o, t) => { for (let i = 0; i < 10; i++) thud(S, o, t + i * 0.13, 0.08 + i * 0.012, 120); },
  'bossStampede.hit': (S, o, t) => { punch(S, o, t, 0.35); for (let i = 0; i < 3; i++) thud(S, o, t + 0.1 + i * 0.1, 0.15, 110); },
  bossCoinRing: (S, o, t) => { tone(S, o, t, { w: 'pulse12', f: 1000, f2: 3000, slide: 1.3, vol: 0.04, vib: 200, vibRate: 16, env: E(0.1, 0.1, 0.9, 1.1, 0.05) }); jingle(S, o, t + 0.2, 10, 0.035, 0.11); },
  'bossCoinRing.hit': (S, o, t) => { punch(S, o, t, 0.25); jingle(S, o, t, 14, 0.05, 0.02); },
  bossSweep: (S, o, t) => { whoosh(S, o, t, 0.06, 1.2, 200, 1200); tone(S, o, t, { w: 'saw', f: 90, f2: 180, slide: 1.2, vol: 0.05, lp: 900, env: E(0.3, 0.1, 0.9, 0.8, 0.1) }); },
  'bossSweep.hit': (S, o, t) => { whoosh(S, o, t, 0.16, 0.25, 300, 4000); clank(S, o, t + 0.15, 0.1, 450); punch(S, o, t + 0.15, 0.25); },
  bossHonk: (S, o, t) => { for (let i = 0; i < 2; i++) tone(S, o, t + i * 0.35, { w: 'pulse25', f: 330, f2: 290, vol: 0.08, vib: 120, vibRate: 30, lp: 2500, env: E(0.01, 0.05, 0.8, 0.18, 0.06) }); },
  'bossHonk.hit': (S, o, t) => { tone(S, o, t, { w: 'saw', f: 360, f2: 250, slide: 0.4, vol: 0.09, vib: 200, vibRate: 35, lp: 3000, env: E(0.005, 0.05, 0.9, 0.3, 0.1) }); punch(S, o, t, 0.25); },
  // Black Knight barks: armour rattle and a smug "ha-ha".
  blackKnightBark: (S, o, t) => { for (let i = 0; i < 3; i++) clank(S, o, t + i * 0.07, 0.05, 500 + i * 70); seq(S, o, t + 0.25, [[0, midi(55), 0.08], [0.12, midi(52), 0.14]], { w: 'square', vol: 0.06, lp: 1500, vib: 30 }); },
  // Animal bosses: high pitch-bent squawk / harsh hiss.
  chickenSquawk: (S, o, t) => { squawk(S, o, t, 900, 0.1, 0.12); squawk(S, o, t + 0.14, 1300, 0.11, 0.3); },
  gooseHiss: (S, o, t) => { hiss(S, o, t, 0.12, 0.5); squawk(S, o, t + 0.45, 420, 0.08, 0.15); },

  // ----- creeps and castle -----
  // Own hero hurt: a dull body blow plus a short low grunt, distinct from the map's impacts.
  heroHurt: (S, o, t) => { punch(S, o, t, 0.22); thud(S, o, t, 0.16, 75); oof(S, o, t + 0.02, rnd(160, 190), 0.045); },
  heroHurtBig: (S, o, t) => { punch(S, o, t, 0.32); thud(S, o, t, 0.24, 60); oof(S, o, t + 0.02, rnd(130, 150), 0.06); },
  castleHit: (S, o, t) => { thud(S, o, t, 0.2, 90); noise(S, o, t + 0.03, { hold: 8, vol: 0.05, lp: 2000, env: E(0.002, 0.08, 0.3, 0.05, 0.15) }); },
  // Castle in trouble: two-tone chip bell.
  castleBell: (S, o, t) => { for (let i = 0; i < 3; i++) { tone(S, o, t + i * 0.5, { w: 'pulse25', f: 784, vol: 0.05, env: E(0.002, 0.1, 0.4, 0.05, 0.3) }); tone(S, o, t + i * 0.5 + 0.25, { w: 'pulse25', f: 622, vol: 0.05, env: E(0.002, 0.1, 0.4, 0.05, 0.3) }); } },
  die_peasant: (S, o, t) => { oof(S, o, t, rnd(320, 380), 0.05); thud(S, o, t + 0.12, 0.08, 150); },
  die_monk: (S, o, t) => { oof(S, o, t, rnd(220, 260), 0.05); noise(S, o, t + 0.1, { metal: 2, vol: 0.04, hp: 3000, env: E(0.001, 0.02, 0.3, 0, 0.05) }); thud(S, o, t + 0.16, 0.08, 140); },
  die_rat: (S, o, t) => squeak(S, o, t, 2600, 0.05, 0.08),
  die_landsknecht: (S, o, t) => { oof(S, o, t, rnd(200, 240), 0.06); clank(S, o, t + 0.12, 0.04, 600); thud(S, o, t + 0.14, 0.1, 130); },
  die_raubritter: (S, o, t) => { oof(S, o, t, 160, 0.07); for (let i = 0; i < 3; i++) clank(S, o, t + 0.15 + i * 0.07, 0.05, 500 + i * 80); thud(S, o, t + 0.2, 0.15, 110); },
  die_poacher: (S, o, t) => { oof(S, o, t, rnd(260, 300), 0.06); thud(S, o, t + 0.14, 0.1, 140); },
  die_wolf: (S, o, t) => { tone(S, o, t, { w: 'pulse25', f: 900, f2: 450, slide: 0.35, vol: 0.05, vib: 40, lp: 3000, env: E(0.02, 0.05, 0.8, 0.25, 0.08) }); thud(S, o, t + 0.35, 0.1, 140); },
  die_cavetroll: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 110, f2: 45, slide: 0.6, vol: 0.09, vib: 100, vibRate: 12, lp: 1200, env: E(0.02, 0.1, 0.8, 0.4, 0.1) }); thud(S, o, t + 0.55, 0.3, 80); },
  die_catapult: (S, o, t) => { for (let i = 0; i < 5; i++) noise(S, o, t + i * 0.06, { hold: 4, vol: 0.08, bp: rnd(600, 1600), q: 2, env: PERC }); thud(S, o, t + 0.3, 0.2, 100); },
  die_oxram: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 140, f2: 90, slide: 0.5, vol: 0.07, lp: 1000, vib: 30, env: E(0.03, 0.1, 0.8, 0.3, 0.1) }); thud(S, o, t + 0.45, 0.25, 90); },
  // Morast's Sultanate creeps share the voices of the figures they replaced.
  die_palaceGuard: (S, o, t) => SOUNDS.die_landsknecht(S, o, t),
  die_bazaarArcher: (S, o, t) => SOUNDS.die_poacher(S, o, t),
  die_camelRam: (S, o, t) => SOUNDS.die_oxram(S, o, t),
  die_chicken: (S, o, t) => { squawk(S, o, t, 1000, 0.06, 0.08); pop(S, o, t + 0.12, 0.08, 1100); flutter(S, o, t + 0.12, 5, 0.03, 0.2); },
  die_goose: (S, o, t) => { squawk(S, o, t, 450, 0.07, 0.15); pop(S, o, t + 0.18, 0.08, 700); },
  die_pig: (S, o, t) => { tone(S, o, t, { w: 'pulse25', f: 700, f2: 1100, slide: 0.15, vol: 0.06, vib: 250, vibRate: 30, lp: 3000, env: E(0.01, 0.05, 0.8, 0.15, 0.05) }); thud(S, o, t + 0.25, 0.15, 120); },
  die_battleChicken: (S, o, t) => { SOUNDS.chickenSquawk(S, o, t); boom(S, o, t + 0.4, 0.2, 0.6); flutter(S, o, t + 0.4, 14, 0.05, 0.8); },
  die_angryGoose: (S, o, t) => { SOUNDS.gooseHiss(S, o, t); boom(S, o, t + 0.5, 0.2, 0.6); flutter(S, o, t + 0.5, 14, 0.05, 0.8); },
  die_boss: (S, o, t) => { tone(S, o, t, { w: 'saw', f: 220, f2: 40, slide: 1.0, vol: 0.09, vib: 80, vibRate: 10, lp: 1500, env: E(0.02, 0.1, 0.9, 0.85, 0.1) }); boom(S, o, t + 0.9, 0.3, 0.9); },
  die_hero: (S, o, t) => { oof(S, o, t, 330, 0.07); tone(S, o, t + 0.12, { w: 'square', f: 440, f2: 110, slide: 0.4, vol: 0.05, lp: 2000, env: E(0.002, 0.05, 0.8, 0.35, 0.05) }); thud(S, o, t + 0.5, 0.15, 120); },
};

// Readable names from the spec map onto the catalogue keys.
export const ALIASES = {
  buttonHover: 'uiHover', buttonClick: 'uiClick', gameOver: 'defeat', critical: 'heavyHit',
  taxEvasionShot: 'taxShot', baldReflection: 'baldGleam', speltBlessing: 'herbHeal',
  apocalypse1599: 'endOfDays', creakAndClatter: 'creakClatter', offKeyCMinor: 'offKey',
  healZoneArpeggio: 'healZone', imperialTaunt: 'roar',
};
