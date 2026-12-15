// Puddlehold music: cheerful procedural tunes shared by every game, made in the browser
// (no audio files). Source of truth is /music/ in the puddlehold repo; games keep a copy in
// vendor/puddlehold-music/. One engine, one sound for all games.
//
//   const tunes = new Tunes(ctx, musicBus, { flavor: 'kingdom' });
//   tunes.setMood('menu');  // menu | calm | sneak | action | boss
//   tunes.start();          // then call tunes.update() every frame, or tunes.schedule(until)
//   tunes.jingle('victory');// victory | defeat | levelup, plays even while the loop is off
//
// Mood changes wait for the next bar so the music never stumbles. Flavors keep the tunes and
// swap scale, lead instruments and drums: kingdom (folk), sultan (Hijaz, oud, darbuka),
// shogun (pentatonic, koto, taiko).

export const MUSIC_VERSION = 2;
export const MOODS = ['menu', 'calm', 'sneak', 'action', 'boss', 'abbey', 'cave'];
export const FLAVORS = ['kingdom', 'sultan', 'shogun'];
export const JINGLES = ['victory', 'defeat', 'levelup'];

const hz = (n) => 440 * 2 ** ((n - 69) / 12);

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  // harmonic minor: the major V gives villains and sneaks their cartoon cadence
  minor: [0, 2, 3, 5, 7, 8, 11],
  hijaz: [0, 1, 4, 5, 7, 8, 10],
  // pentatonic folded onto seven degrees so the same melodies still rise and fall
  penta: [0, 2, 4, 4, 7, 9, 12],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

const FLAVOR = {
  kingdom: { major: 'major', minor: 'minor', wind: null, pluck: null, kit: 'folk' },
  sultan: { major: 'hijaz', minor: 'hijaz', wind: 'reed', pluck: 'oud', kit: 'darbuka' },
  shogun: { major: 'penta', minor: 'aeolian', wind: 'shaku', pluck: 'koto', kit: 'taiko' },
};
const PLUCKED = new Set(['pizz', 'marimba', 'oud', 'koto', 'glock']);

// Melody: one token per eighth note. Number = scale degree above the key (7 = octave),
// '-' holds, '.' rests, "4,5" splits the eighth into two sixteenths. Bars split by '|'.
// prog = chord root degree per bar. All tunes are original.
const SONGS = {
  // Jugglers' fair: bouncy marimba over offbeat plucks (a little ska), walking tuba.
  menu: {
    bpm: 124, steps: 16, swing: 0.1, key: 62, scale: 'major', lead: 'marimba', alt: 'whistle', vol: 0.75,
    prog: [0, 3, 4, 0, 5, 3, 1, 4, 3, 0, 3, 4, 3, 0, 4, 0],
    mel: '0 2 4 . 4 . 2 4|5 . 5 3 5 . 7 .|4 . 6 4 1 . 4 .|2 - 0 - . . 4,5 6|7 . 5 . 2 . 5 7|8 - 7 5 3 . . .|1 3 5 3 1 . 8 .|6 . 4 . 1 2 3 4|' +
      '7 . 7 . 5 7 10 .|9 - 7 . 4 . 2 .|7 . 7 . 5 7 10 12|11 - . . 8 - 6 .|10 . 9 . 7 . 5 .|4 . 7 . 9 . 11 .|8 9 8 6 4 . 6 .|7 - - . 0 . . .',
    bass: 'walk', comp: 'stab', compInst: 'pizz', stabs: [2, 6, 10, 14],
    drums: { kick: 'x.......x.......', wood: '....x.......x...', shaker: '..x...x...x...x.' },
  },
  // Sunday stroll: a shuffling whistle tune over a walking bass and soft accordion backbeats.
  calm: {
    bpm: 108, steps: 16, swing: 0.33, key: 65, scale: 'major', lead: 'whistle', alt: 'ocarina', vol: 0.75,
    prog: [0, 3, 0, 0, 3, 3, 0, 4, 5, 1, 4, 0, 5, 1, 4, 0],
    mel: '4 - 2 4 7 - 4 .|5 - 3 5 7 - 5 .|4 2 0 2 4 - - .|. . 0 2 4 5 6 .|7 - 5 3 0 - 3 .|5 - 7 5 3 - . .|4 - 2 0 2 4 7 -|6 - 4 - 1 - . .|' +
      '9 - 7 9 12 - 9 .|8 - 5 8 10 - 8 .|8 - 6 4 6 - 8 .|7 - - 4 7 - . .|9 7 5 7 9 - 12 .|10 8 5 8 10 - 8 7|6 - 8 6 4 - 1 .|0 - - - . . 2 3',
    bass: 'walk', comp: 'stab', compInst: 'accordion', stabs: [4, 12],
    drums: { kick: 'x.......x.......', wood: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.' },
  },
  // Sneaky cat: stop-and-go clarinet over a tiptoeing bassoon, frozen pauses in between.
  sneak: {
    bpm: 112, steps: 16, swing: 0.2, key: 57, scale: 'minor', lead: 'clarinet', alt: 'marimba', vol: 1.7,
    prog: [0, 0, 3, 3, 0, 0, 4, 4, 5, 5, 3, 3, 0, 3, 4, 0],
    mel: '4 . 4 . 5 . 4 .|2 . . . 0 . . .|3 . 3 . 5 . 3 .|7 . . . 5 . . .|4 . 4 . 5 . 6 .|7 . 6 . 7 . 9 .|8 . 6 . 4 . 1 .|6 5 4 3 2 1 -1 .|' +
      '5 . 7 . 9 . 7 .|12 . . . 9 . . .|10 . 7 . 5 . 3 .|5 . . . 3 . . .|7 . 4 . 2 . 4 .|5 . 3 . 7 . 5 .|6 . 8 . 11 . 8 .|7 . . . 0 . . .',
    bass: 'tiptoe', comp: 'none',
    drums: { wood: 'x...x...x...x...', shaker: '..............x.' },
  },
  // Hoppla galop: a fast trumpet galop, oom-pah accordion, tuba, snare and tambourine.
  action: {
    bpm: 164, steps: 16, swing: 0, key: 67, scale: 'major', lead: 'brass', alt: 'clarinet', vol: 1.05,
    prog: [0, 4, 0, 4, 0, 3, 4, 0, 5, 5, 1, 4, 5, 5, 1, 4],
    mel: '7 . 4 . 2 . 4 .|6 . 4 . 1 . 4 .|7 8 9 7 4 . 7 .|8 - 6 - 4 . . .|7 . 4 . 2 . 4 .|7 . 5 . 3 . 5 .|4 5 6 8 11 - 8 .|7 . 7 . 7 . . .|' +
      '9 9 9 7 5 . 7 .|9 10 9 7 5 . . .|8 8 8 5 3 . 5 .|6 - 8 - 11 - . .|12 . 9 . 7 . 9 .|12 . 14 . 12 . 9 .|10 . 8 . 5 . 3 .|4 . 6 . 8 . 11 .',
    bass: 'oompah', comp: 'stab', compInst: 'accordion', stabs: [4, 12], leadOct: -1,
    drums: { kick: 'x.......x.......', snare: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.', tamb: '....x.......x...' },
  },
  // Rowdy king's tango: a strutting villain, trumpet over habanera bass and accordion stabs.
  boss: {
    bpm: 116, steps: 16, swing: 0, key: 57, scale: 'minor', lead: 'brass', alt: 'clarinet', vol: 0.95,
    prog: [0, 0, 4, 4, 0, 0, 3, 4, 5, 3, 4, 0, 5, 3, 4, 4],
    mel: '7 - - 6 7 . 4 .|2 - - 1 2 . 0 .|6 - - 5 6 . 4 .|1 - 2 - 4 - 6 -|7 - - 6 7 . 9 .|11 - 10 9 7 . 4 .|10 - 9 - 8 - 7 -|6 . 6 . 4,5 6 8 .|' +
      '12 - - 11 12 . 9 .|10 - - 9 10 . 7 .|11 - - 10 11 . 8 .|7 - 9 - 11 - 14 -|12 11 12 . 9 . 7 .|10 9 10 . 7 . 5 .|11 10 8 6 4 . 6 .|11 . 8 . 6 . 4 .',
    bass: 'habanera', comp: 'stab', compInst: 'accordion', stabs: [0, 4, 8, 12], leadOct: -1,
    drums: { kick: 'x.....x.x.......', snare: '............x...', timp: 'x.......x.......', shaker: 'x.x.x.x.x.x.x.x.' },
  },
};

// Place tunes (Lande unter, 14.11.2026). They roam like calm/sneak and give way to the galop
// when enemies close in.
Object.assign(SONGS, {
  // Abbey bells: a lilting 6/8 pastoral for the monastery valley, ocarina over a lute
  // arpeggio, bass on one and four, a soft woodblock.
  abbey: {
    bpm: 76, steps: 12, swing: 0, key: 65, scale: 'major', lead: 'ocarina', alt: 'whistle', vol: 0.79,
    prog: [0, 0, 3, 4, 0, 5, 1, 4, 3, 0, 1, 4, 5, 3, 4, 0],
    mel: '4 - 2 0 2 4|7 - - 4 - .|5 - 3 5 - 7|6 - 4 1 - .|2 - 4 7 - 4|5 - 7 9 - 7|8 - 6 3 - 1|4 - - . . .|' +
      '10 - 9 7 - 5|4 - 7 9 - 7|8 - 6 5 - 3|6 - 4 . 4,5 6|7 - 5 9 - 7|10 - 8 7 - 5|6 - 8 11 - 8|7 - - 0 - .',
    bass: 'jig', comp: 'arp', compInst: 'pizz',
    drums: { kick: 'x...........', wood: '......x.....', shaker: '...x.....x..' },
  },
  // Troll stomp: a heavy-footed minor tune for the troll cave, bassoon over a tuba ostinato,
  // timpani on the stomps.
  cave: {
    bpm: 96, steps: 16, swing: 0.1, key: 45, scale: 'minor', lead: 'bassoon', alt: 'clarinet', vol: 0.9,
    prog: [0, 0, 5, 4, 0, 0, 3, 4, 5, 5, 3, 4, 0, 3, 4, 0],
    mel: '0 . 0 . 2 . 4 .|7 . . 6 7 . 4 .|5 . 5 . 7 . 5 .|4 . . . 6 . . .|0 . 0 . 2 . 4 .|7 . 9 . 7 . 4 .|3 . 5 . 7 . 5 .|6 5 4 . . . . .|' +
      '9 . 7 . 5 . 7 .|9 . 10 . 12 . . .|10 . 8 . 7 . 5 .|6 . . . 4 . . .|7 . 4 . 2 . 0 .|3 . 5 . 7 . 10 .|8 . 6 . 4 . 6 .|7 . . . 0 . . .',
    bass: 'ostinato', comp: 'none',
    drums: { kick: 'x.......x.......', timp: '....x.......x...', wood: '..............x.' },
  },
});

// Short one-shots: [beat, degree, beats, instrument] in C major, or semitones with chromatic.
const JINGLE = {
  // ta-ta-ta-taaa with a glockenspiel sparkle
  victory: { bpm: 160, key: 60, notes: [[0, 4, 0.3, 'brass'], [0.33, 4, 0.3, 'brass'], [0.67, 4, 0.3, 'brass'], [1, 7, 2.5, 'brass'], [1, 9, 2.5, 'brass'], [1, 11, 2.5, 'brass'], [1, 14, 0.5, 'glock'], [1.25, 16, 0.5, 'glock'], [1.5, 18, 0.5, 'glock'], [1.75, 21, 1.5, 'glock']], crash: 1, roll: [0, 1] },
  // a slide whistle falls, then the tuba goes bwomp bwomp
  defeat: { bpm: 100, key: 72, notes: [[0, 7, 1.4, 'slide'], [1.75, -17, 0.6, 'tuba'], [2.5, -24, 1.2, 'tuba']], chromatic: true, vel: 1.4 },
  levelup: { bpm: 240, key: 72, notes: [[0, 0, 0.5, 'marimba'], [0.5, 2, 0.5, 'marimba'], [1, 4, 0.5, 'marimba'], [1.5, 5, 0.5, 'marimba'], [2, 7, 1.5, 'marimba'], [2, 7, 1.5, 'glock'], [2.5, 11, 1.5, 'glock']], vel: 1.6 },
};

const parseMel = (src) => {
  const tok = 2; // sixteenth steps per eighth, in 4/4 and 6/8 alike
  const bars = src.split('|').map((b) => b.trim().split(/\s+/));
  const out = bars.map(() => []);
  let last = null;
  bars.forEach((bar, bi) => {
    let s = 0;
    for (const t of bar) {
      const parts = t.split(',');
      const sub = tok / parts.length;
      for (const p of parts) {
        if (p === '-') { if (last) last.len += sub; } else if (p === '.') last = null;
        else { last = { s, len: sub, deg: +p }; out[bi].push(last); }
        s += sub;
      }
    }
  });
  return out;
};
const PARSED = {};
for (const [k, s] of Object.entries(SONGS)) PARSED[k] = parseMel(s.mel);
const pat = (p) => (p || '').replace(/\s/g, '');

export class Tunes {
  // timer: true drives the scheduler itself (a 50 ms interval), for games without a frame hook.
  constructor(ctx, out, { flavor = 'kingdom', level = 1, mood = 'calm', timer = false } = {}) {
    this.ctx = ctx;
    this.timer = timer;
    this.out = out;
    this.flavor = FLAVOR[flavor] ? flavor : 'kingdom';
    this.level = level;
    this.want = MOODS.includes(mood) ? mood : 'calm';
    this.mood = null;
    this.on = false;
    this.bus = null;
  }

  setMood(m) { if (MOODS.includes(m)) this.want = m; }
  setFlavor(f) { if (FLAVOR[f]) this.flavor = f; }

  start(t = this.ctx.currentTime + 0.05) {
    if (this.on) return;
    const c = this.ctx;
    this.bus = c.createGain();
    this.duck = c.createGain();
    this.bus.connect(this.duck).connect(this.out);
    this.bus.gain.setValueAtTime(0.0001, t);
    this.bus.gain.exponentialRampToValueAtTime(this.level, t + 1.2);
    this.on = true;
    this.next = t + 0.05;
    this.mood = null;
    this.s = 0;
    this.bar = 0;
    if (this.timer && !this.iv) this.iv = setInterval(() => this.update(0.35), 50);
  }

  stop(t = this.ctx.currentTime, fade = 1.2) {
    if (!this.on) return;
    this.on = false;
    if (this.iv) { clearInterval(this.iv); this.iv = null; }
    const bus = this.bus;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setValueAtTime(Math.max(bus.gain.value, 0.0001), t);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    if (typeof setTimeout === 'function' && !(typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext)) {
      setTimeout(() => { try { bus.disconnect(); } catch { /* already gone */ } }, (fade + 0.5) * 1000);
    }
  }

  // Queue every step up to `ahead` seconds from now; call once per frame.
  update(ahead = 0.3) {
    if (!this.on) return;
    // after a stalled tab, skip ahead instead of firing a burst of old notes
    if (this.next < this.ctx.currentTime - 0.2) this.next = this.ctx.currentTime + 0.05;
    this.schedule(this.ctx.currentTime + ahead);
  }

  // Queue every step that starts before `until` (seconds on the audio clock).
  schedule(until) {
    while (this.on && this.next < until) {
      const len = this.playStep(this.next);
      this.next += len;
    }
  }

  playStep(t) {
    if (this.s === 0 && (this.mood !== this.want || !this.song)) this.switchSong(t);
    const song = this.song, F = FLAVOR[this.flavor], s = this.s;
    const stepLen = 60 / song.bpm / (song.steps === 12 ? 6 : 4);
    const pos = this.bar % song.prog.length, loop = Math.floor(this.bar / song.prog.length);
    const scale = SCALES[F[song.scale]];
    const deg = (d) => song.key + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
    const root = song.prog[pos], chord = [root, root + 2, root + 4];
    const sw = s % 4 === 2 ? song.swing * stepLen : 0, ts = t + sw;
    const v = song.vol;

    this.bassStep(song, s, ts, deg, root, stepLen, v);
    this.compStep(song, s, ts, deg, chord, stepLen, v);
    this.drumStep(song, s, ts, pos, v);

    // lead: every second loop a different instrument and an octave of sparkle on top
    const lead = this.inst(loop % 2 ? song.alt : song.lead);
    const oct = 12 * (1 + (song.leadOct || 0));
    for (const n of PARSED[this.mood][pos]) {
      if (n.s !== s) continue;
      const f = hz(deg(n.deg) + oct);
      this.play(lead, ts, f, n.len * stepLen, v);
      if (loop % 2 && s % 8 === 0 && this.mood !== 'boss') this.play('glock', ts, hz(deg(n.deg) + oct + 12), 0.3, v * 0.35);
    }
    if (loop % 2 === 1 && s === 0 && pos % 4 === 3) this.play('glock', ts, hz(deg(chord[2]) + 36), 0.4, v * 0.3);

    if (++this.s >= song.steps) { this.s = 0; this.bar++; }
    return stepLen;
  }

  switchSong(t) {
    const from = this.mood;
    this.mood = this.want;
    this.song = SONGS[this.mood];
    this.bar = 0;
    if (from && (this.mood === 'boss' || this.mood === 'action')) this.cymbal(t, 0.6);
  }

  inst(name) {
    const F = FLAVOR[this.flavor];
    if (name === 'glock') return name;
    if (PLUCKED.has(name)) return F.pluck || name;
    return F.wind && name !== 'bassoon' && name !== 'tuba' ? F.wind : name;
  }

  bassStep(song, s, t, deg, root, stepLen, v) {
    const lo = (d) => hz(deg(d) - 24);
    const b = song.bass, short = stepLen * 1.6;
    if (b === 'walk' && s % 4 === 0) this.play('tuba', t, lo(root + [0, 2, 4, 5][s / 4]), stepLen * 3, v * 0.9);
    else if (b === 'oompah' && (s === 0 || s === 8)) this.play('tuba', t, lo(root + (s ? 4 : 0)), short * 1.4, v);
    else if (b === 'jig' && (s === 0 || s === 6)) this.play('tuba', t, lo(root + (s ? 4 : 0)), stepLen * 3, v * 0.9);
    else if (b === 'tiptoe' && s % 4 === 0) this.play('bassoon', t, hz(deg(root + [0, 4, 2, 4][s / 4]) - 12), stepLen * 1.2, v * 0.8);
    else if (b === 'habanera' && [0, 6, 8, 12].includes(s)) this.play('tuba', t, lo(root + (s === 6 || s === 12 ? 4 : 0)), s === 0 ? stepLen * 5 : short, v * (s === 0 ? 1 : 0.8));
    else if (b === 'ostinato' && s % 2 === 0) this.play('tuba', t, lo(root + [0, 0, 4, 0, 7, 0, 4, 2][s / 2]), short, v * (s % 8 === 0 ? 1 : 0.75));
  }

  compStep(song, s, t, deg, chord, stepLen, v) {
    if (song.comp === 'stab' && song.stabs.includes(s)) {
      const inst = song.compInst === 'accordion' && this.flavor !== 'kingdom' ? this.inst('pizz') : song.compInst;
      for (const d of chord) this.play(inst, t, hz(deg(d)), stepLen * 1.5, v * 0.55);
    } else if (song.comp === 'arp' && s % 2 === 0) {
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      const d = chord[order[(s / 2) % order.length]] + (s % 8 === 4 ? 7 : 0);
      this.play(this.inst(song.compInst), t, hz(deg(d)), stepLen * 2, v * 0.45);
    }
  }

  drumStep(song, s, t, pos, v) {
    const kit = FLAVOR[this.flavor].kit, d = song.drums;
    const hit = (k) => pat(d[k])[s] === 'x';
    if (hit('kick')) this.drum(kit === 'taiko' ? 'taiko' : kit === 'darbuka' ? 'doum' : 'kick', t, v);
    if (hit('timp')) this.drum(kit === 'taiko' ? 'taiko' : 'timp', t, v * 0.8);
    if (hit('snare')) this.drum(kit === 'darbuka' ? 'tek' : kit === 'taiko' ? 'clack' : 'snare', t, v * 0.8);
    if (hit('wood')) this.drum(kit === 'darbuka' ? 'tek' : 'wood', t, v * 0.7);
    if (hit('shaker')) this.drum('shaker', t, v * (s % 4 === 0 ? 0.5 : 0.35));
    if (hit('tamb')) this.drum(kit === 'taiko' ? 'clack' : 'tamb', t, v * 0.5);
    // drum fill into the loop restart
    const last = pos === song.prog.length - 1;
    if (last && song.drums.snare && s >= song.steps - 4) this.drum(kit === 'taiko' ? 'taiko' : 'snare', t, v * (0.4 + 0.15 * (s - song.steps + 4)));
  }

  // One-shot tunes; they duck the loop while they play.
  jingle(name, t = this.ctx.currentTime + 0.03) {
    const J = JINGLE[name];
    if (!J) return 0;
    const beat = 60 / J.bpm;
    const scale = SCALES.major;
    const deg = (d) => J.chromatic ? J.key + d : J.key + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
    const out = this.ctx.createGain();
    out.gain.value = this.level;
    out.connect(this.out);
    let end = 0;
    for (const [b, d, len, inst, wobble] of J.notes) {
      this.play(inst, t + b * beat, hz(deg(d)), len * beat, J.vel || 1, out, wobble);
      end = Math.max(end, (b + len) * beat);
    }
    if (J.crash != null) this.cymbal(t + J.crash * beat, 0.7, out);
    if (J.roll) for (let x = J.roll[0]; x < J.roll[1]; x += 0.125) this.drum('snare', t + x * beat, 0.25 + x * 0.2, out);
    if (name === 'defeat') this.drum('timp', t + 2.5 * beat, 1, out);
    if (this.on && this.duck) {
      const g = this.duck.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(1, t);
      g.linearRampToValueAtTime(0.25, t + 0.1);
      g.setValueAtTime(0.25, t + end);
      g.linearRampToValueAtTime(1, t + end + 1);
    }
    return end + 0.6;
  }

  // ---------- sound making ----------

  noise() {
    const c = this.ctx;
    if (!c.__phNoise) {
      const b = c.createBuffer(1, Math.floor(c.sampleRate * 0.5), c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      c.__phNoise = b;
    }
    return c.__phNoise;
  }

  // An oscillator with envelope, optional filter (with sweep) and vibrato.
  tone(t, dest, { type = 'sine', f, f0, dur, a = 0.005, r = 0.08, vol, lp, lp0, bp, q = 0.7, vib = 0, vibAt = 0.12, detune = 0, sag, glide = 0.05 }) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0 || f, t);
    if (f0) o.frequency.exponentialRampToValueAtTime(f, t + glide);
    if (sag) o.frequency.exponentialRampToValueAtTime(f * sag, t + dur);
    if (detune) o.detune.value = detune;
    let node = o;
    if (lp || bp) {
      const fl = c.createBiquadFilter();
      fl.type = lp ? 'lowpass' : 'bandpass';
      fl.Q.value = q;
      if (lp0) { fl.frequency.setValueAtTime(lp0, t); fl.frequency.exponentialRampToValueAtTime(lp, t + Math.min(0.12, dur)); } else fl.frequency.value = lp || bp;
      node = node.connect(fl);
    }
    if (vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = 5.5;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(vib, t + vibAt + 0.15);
      l.connect(lg).connect(o.detune);
      l.start(t); l.stop(t + dur + r + 0.05);
    }
    const hold = Math.max(a, dur - r);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, t + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + hold + r);
    node.connect(g).connect(dest);
    o.start(t); o.stop(t + hold + r + 0.05);
  }

  // A percussive tone: instant attack, exponential decay.
  ping(t, dest, { type = 'sine', f, dec, vol, lp }) {
    this.tone(t, dest, { type, f, dur: 0.004, a: 0.003, r: dec, vol, lp });
  }

  play(name, t, f, dur, v = 1, dest = this.bus, wobble = 0) {
    const d = dest;
    switch (name) {
      case 'ocarina':
        this.tone(t, d, { f, dur, a: 0.03, r: 0.09, vol: 0.075 * v, vib: dur > 0.3 ? 12 : 0 });
        this.tone(t, d, { type: 'triangle', f: f * 2, dur, a: 0.03, r: 0.06, vol: 0.008 * v });
        break;
      case 'whistle':
        this.tone(t, d, { f, f0: f * 0.97, dur, a: 0.02, r: 0.07, vol: 0.06 * v, vib: dur > 0.3 ? 18 : 0 });
        this.tone(t, d, { type: 'triangle', f, dur, a: 0.02, r: 0.05, vol: 0.012 * v });
        break;
      case 'clarinet':
        this.tone(t, d, { type: 'square', f, dur: Math.min(dur, 0.6), a: 0.015, r: 0.06, vol: 0.04 * v, lp: 2200, lp0: 900, vib: dur > 0.4 ? 10 : 0 });
        break;
      case 'bassoon':
        this.tone(t, d, { type: 'sawtooth', f, dur: Math.min(dur, 0.5), a: 0.012, r: 0.06, vol: 0.06 * v, lp: 1100, lp0: 400 });
        break;
      case 'brass':
        this.tone(t, d, { type: 'sawtooth', f, dur, a: 0.02, r: 0.1, vol: 0.045 * v, lp: 2600, lp0: 500, vib: dur > 0.5 ? 8 : 0 });
        this.tone(t, d, { type: 'sawtooth', f, dur, a: 0.02, r: 0.1, vol: 0.03 * v, lp: 2600, lp0: 500, detune: 8 });
        break;
      case 'trombone': {
        // the sad "wah": filter opens and closes, the long last note wobbles and sags
        this.tone(t, d, { type: 'sawtooth', f, dur, a: 0.05, r: 0.15, vol: 0.07 * v, lp: 900, lp0: 300, vib: wobble ? 40 : 6, vibAt: 0.2, sag: wobble ? 0.94 : undefined });
        break;
      }
      case 'slide':
        // slide whistle falling an octave and a half
        this.tone(t, d, { f: f / 2.8, f0: f, dur, a: 0.02, r: 0.12, vol: 0.07 * v, glide: dur * 0.9, vib: 25, vibAt: 0 });
        break;
      case 'tuba':
        this.tone(t, d, { type: 'triangle', f, dur, a: 0.01, r: 0.08, vol: 0.13 * v, lp: 700 });
        this.tone(t, d, { type: 'square', f, dur, a: 0.01, r: 0.06, vol: 0.015 * v, lp: 500 });
        break;
      case 'accordion':
        for (const dt of [-9, 9]) this.tone(t, d, { type: 'sawtooth', f, dur, a: 0.01, r: 0.05, vol: 0.018 * v, bp: 1500, q: 0.6, detune: dt });
        break;
      case 'pizz':
        this.ping(t, d, { type: 'triangle', f, dec: 0.28, vol: 0.09 * v, lp: 2600 });
        this.ping(t, d, { f: f * 2, dec: 0.08, vol: 0.02 * v });
        break;
      case 'marimba':
        this.ping(t, d, { f, dec: 0.35, vol: 0.1 * v });
        this.ping(t, d, { f: f * 4, dec: 0.05, vol: 0.025 * v });
        break;
      case 'glock':
        // bar partials 1 : 2.7; the overtone stops at 12 kHz, above that it was shrill on small
        // speakers or past the Nyquist limit (console warnings)
        this.ping(t, d, { f, dec: 0.9, vol: 0.05 * v });
        if (f * 2.7 < 12000) this.ping(t, d, { f: f * 2.7, dec: 0.25, vol: 0.012 * v });
        break;
      case 'oud':
        this.ping(t, d, { type: 'sawtooth', f, dec: 0.4, vol: 0.05 * v, lp: 1800 });
        this.ping(t, d, { type: 'triangle', f: f * 2, dec: 0.1, vol: 0.02 * v });
        break;
      case 'koto':
        this.ping(t, d, { type: 'sawtooth', f, dec: 0.55, vol: 0.04 * v, lp: 3200 });
        this.ping(t, d, { f: f * 3, dec: 0.12, vol: 0.015 * v });
        break;
      case 'reed':
        this.tone(t, d, { type: 'square', f, dur: Math.min(dur, 0.6), a: 0.02, r: 0.06, vol: 0.035 * v, bp: 1400, q: 1.2, vib: dur > 0.3 ? 20 : 0 });
        this.tone(t, d, { f, dur, a: 0.02, r: 0.06, vol: 0.03 * v });
        break;
      case 'shaku':
        this.tone(t, d, { f, f0: f * 0.96, dur, a: 0.04, r: 0.1, vol: 0.07 * v, vib: dur > 0.3 ? 16 : 0 });
        this.drum('breath', t, v * 0.4, d, f);
        break;
      default:
        this.ping(t, d, { f, dec: 0.3, vol: 0.06 * v });
    }
  }

  noiseHit(t, dest, { dec, vol, type = 'bandpass', f, q = 0.8, a = 0.001 }) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise();
    s.loop = true;
    fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
    s.connect(fl).connect(g).connect(dest);
    s.start(t, Math.random() * 0.4);
    s.stop(t + a + dec + 0.05);
  }

  drum(name, t, v = 1, dest = this.bus, f = 0) {
    const d = dest;
    switch (name) {
      case 'kick': this.tone(t, d, { f: 50, f0: 120, dur: 0.01, a: 0.002, r: 0.16, vol: 0.28 * v }); break;
      case 'snare':
        this.noiseHit(t, d, { dec: 0.11, vol: 0.1 * v, f: 2200, q: 0.6 });
        this.ping(t, d, { type: 'triangle', f: 190, dec: 0.06, vol: 0.06 * v });
        break;
      case 'wood': this.ping(t, d, { f: 950, dec: 0.05, vol: 0.09 * v }); this.ping(t, d, { f: 1530, dec: 0.03, vol: 0.03 * v }); break;
      case 'shaker': this.noiseHit(t, d, { dec: 0.035, vol: 0.05 * v, type: 'highpass', f: 6500, a: 0.008 }); break;
      case 'tamb':
        this.noiseHit(t, d, { dec: 0.13, vol: 0.06 * v, type: 'highpass', f: 7500 });
        this.ping(t, d, { f: 5200, dec: 0.06, vol: 0.008 * v });
        break;
      case 'timp': this.tone(t, d, { f: 58, f0: 92, dur: 0.01, a: 0.003, r: 0.45, vol: 0.25 * v }); this.noiseHit(t, d, { dec: 0.08, vol: 0.06 * v, type: 'lowpass', f: 400 }); break;
      case 'doum': this.tone(t, d, { f: 85, f0: 130, dur: 0.01, a: 0.002, r: 0.25, vol: 0.26 * v }); break;
      case 'tek': this.noiseHit(t, d, { dec: 0.04, vol: 0.09 * v, f: 3200, q: 1.5 }); this.ping(t, d, { f: 720, dec: 0.03, vol: 0.04 * v }); break;
      case 'taiko': this.tone(t, d, { f: 48, f0: 95, dur: 0.01, a: 0.003, r: 0.35, vol: 0.3 * v }); this.noiseHit(t, d, { dec: 0.07, vol: 0.06 * v, type: 'lowpass', f: 600 }); break;
      case 'clack': this.ping(t, d, { f: 1250, dec: 0.035, vol: 0.09 * v }); this.noiseHit(t, d, { dec: 0.02, vol: 0.04 * v, f: 4000 }); break;
      case 'breath': this.noiseHit(t, d, { dec: 0.15, vol: 0.02 * v, f: f * 2 || 1500, q: 2, a: 0.03 }); break;
    }
  }

  cymbal(t, v = 1, dest = this.bus) {
    this.noiseHit(t, dest, { dec: 1.1, vol: 0.06 * v, type: 'highpass', f: 5000 });
  }
}

// Helper for the old intensity scale (0 calm, 1 busy, 2 boss) most games already use.
export const moodOf = (level) => ['calm', 'action', 'boss'][Math.max(0, Math.min(2, level | 0))];
