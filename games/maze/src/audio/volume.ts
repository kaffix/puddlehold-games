/* Stored volume levels for music and effects (0..100 in localStorage, 0..1 in the audio code). */

export const VOL_MUSIC_KEY = 'irrgarten.vol.music';
export const VOL_SOUND_KEY = 'irrgarten.vol.sound';
export const VOL_MASTER_KEY = 'irrgarten.vol.master';
/** Default for players who never moved a slider; full level was too loud ("Autsch meine Ohren"). */
export const DEFAULT_VOL_PCT = 20;

/** Stored percent string -> 0..1; missing or invalid values fall back to the default. */
export function storedVolume(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === '') return DEFAULT_VOL_PCT / 100;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_VOL_PCT / 100;
  return Math.min(100, Math.max(0, Math.round(n))) / 100;
}

/** 0..1 -> whole percent for the slider and storage. */
export const volPct = (v: number): number => Math.min(100, Math.max(0, Math.round(v * 100)));
