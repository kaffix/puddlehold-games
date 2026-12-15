/* Musik: die gemeinsamen fröhlichen Puddlehold-Melodien (vendor/puddlehold-music, Quelle /music/ im
   puddlehold-Repo). Bauphase: Sonntagsbummel, Welle: Galopp, Boss auf dem Feld: Schurken-Tango, Demo: Gauklerfest.
   Sand klingt nach Oud und Darbuka. Kein globaler Zustand. */
import { clamp01, type Synth } from './synth';
import { Tunes, type Flavor, type Mood } from '../vendor/puddlehold-music/tunes.js';

// Loudness match against the effects: with the shared defaults (music 0.5, effects 0.8) the old balance stays.
const MUSIC_TRIM = 0.4;
const FLAVOR: Record<string, Flavor> = { sand: 'sultan' };

export interface Song { k: string; flavor: Flavor }

export interface MusicOpts {
  enabled?: boolean;
  /** Music volume 0..1 */
  volume?: number;
  /** true waehrend einer Welle (Galopp statt Bummel) */
  isLive?: () => boolean;
  /** true solange ein Boss auf dem Feld ist */
  isBoss?: () => boolean;
  /** true in der Demo (Attract-Modus) */
  isDemo?: () => boolean;
  /** Gebiet fuer das Startlied, wenn noch keins gesetzt ist */
  biome?: () => string;
}
export interface Music {
  setSong(k: string): void;
  start(): void;
  stop(): void;
  tick(): void;
  setEnabled(on: boolean): void;
  isEnabled(): boolean;
  volume(): number;
  setVolume(v: number): void;
  song(): Song | null;
}

export function createMusic(synth: Synth, opts: MusicOpts = {}): Music {
  let musicOn = opts.enabled !== false;
  let vol = clamp01(opts.volume ?? 1);
  let mGain: GainNode | null = null, mSend: GainNode | null = null, tunes: Tunes | null = null;
  let mTimer: ReturnType<typeof setInterval> | null = null;
  let SONG: Song | null = null;

  function mood(): Mood {
    if (opts.isDemo && opts.isDemo()) return 'menu';
    if (opts.isBoss && opts.isBoss()) return 'boss';
    return opts.isLive && opts.isLive() ? 'action' : 'calm';
  }
  function setSong(k: string): void {
    SONG = { k, flavor: FLAVOR[k] || 'kingdom' };
    tunes?.setFlavor(SONG.flavor);
  }
  function tick(): void {
    const AC = synth.ctx();
    if (!AC || !tunes) return;
    const play = !synth.isMuted() && musicOn && AC.state === 'running';
    if (!play) { if (tunes.on) tunes.stop(); return; }
    tunes.setMood(mood());
    if (!tunes.on) tunes.start();
    tunes.update(0.3);
  }
  function start(): void {
    const AC = synth.ctx(), master = synth.master();
    if (!AC || !master || mTimer) return;
    mGain = AC.createGain(); mGain.gain.value = MUSIC_TRIM * vol; mGain.connect(master);
    const rv = synth.reverbIn();
    if (rv) { mSend = AC.createGain(); mSend.gain.value = 0.25; mGain.connect(mSend); mSend.connect(rv); }
    if (!SONG) setSong(opts.biome ? opts.biome() : 'wald');
    tunes = new Tunes(AC, mGain, { flavor: SONG!.flavor, mood: mood() });
    mTimer = setInterval(tick, 80);
  }
  function stop(): void {
    if (mTimer) { clearInterval(mTimer); mTimer = null; }
    tunes?.stop(); tunes = null;
    if (mGain) { try { mGain.disconnect(); } catch { /* egal */ } mGain = null; }
    if (mSend) { try { mSend.disconnect(); } catch { /* egal */ } mSend = null; }
  }
  return {
    setSong, start, stop, tick,
    setEnabled: (on) => { musicOn = on; },
    isEnabled: () => musicOn,
    volume: () => vol,
    setVolume: (v) => { vol = clamp01(v); if (mGain) mGain.gain.value = MUSIC_TRIM * vol; },
    song: () => SONG,
  };
}
