/*
 * Language, mute and music switch are shared with every Puddlehold game (HerpDerp v6):
 * ph.lang ('de' | 'en') and the ph.audio object ({ muted, musicOn, ... }). The old
 * irrgarten.* keys are still read once while the shared value is missing.
 * Since the loudness match (QUE-13) the three levels are shared too: ph.audio.master, .music and .sfx (0..1,
 * defaults as in Siege). The old per-game sliders (irrgarten.vol.*, 20 %) belonged to the quiet old mix and are not read.
 */

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const AUDIO_FIELD: Record<string, 'muted' | 'musicOn'> = { 'irrgarten.muted': 'muted', 'irrgarten.music': 'musicOn' };

const LEVEL_FIELD: Record<string, 'master' | 'music' | 'sfx'> = { 'irrgarten.vol.master': 'master', 'irrgarten.vol.music': 'music', 'irrgarten.vol.sound': 'sfx' };
/** Shared default levels of every Puddlehold game */
export const LEVEL_DEFAULT = { master: 0.8, music: 0.5, sfx: 0.8 } as const;
const pct = (v: number): string => String(Math.round(Math.min(1, Math.max(0, v)) * 100));

function audioPrefs(kv: KV): Record<string, unknown> {
  try {
    const o = JSON.parse(kv.getItem('ph.audio') || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

/** Reads a setting, preferring the shared Puddlehold value. */
export function readPref(kv: KV, k: string): string | null {
  if (k === 'irrgarten.lang') {
    const l = kv.getItem('ph.lang');
    return l === 'de' || l === 'en' ? l : kv.getItem(k);
  }
  const l = LEVEL_FIELD[k];
  if (l) {
    const v = audioPrefs(kv)[l];
    return pct(typeof v === 'number' && Number.isFinite(v) ? v : LEVEL_DEFAULT[l]);
  }
  const f = AUDIO_FIELD[k];
  if (f) {
    const v = audioPrefs(kv)[f];
    return typeof v === 'boolean' ? (v ? '1' : '0') : kv.getItem(k);
  }
  return kv.getItem(k);
}

/** Writes a setting; shared ones go to the Puddlehold keys. */
export function writePref(kv: KV, k: string, v: string): void {
  if (k === 'irrgarten.lang') { kv.setItem('ph.lang', v); return; }
  const l = LEVEL_FIELD[k];
  if (l) { const n = Number(v); if (Number.isFinite(n)) kv.setItem('ph.audio', JSON.stringify({ ...audioPrefs(kv), [l]: Math.min(1, Math.max(0, n / 100)) })); return; }
  const f = AUDIO_FIELD[k];
  if (f) { kv.setItem('ph.audio', JSON.stringify({ ...audioPrefs(kv), [f]: v === '1' })); return; }
  kv.setItem(k, v);
}
