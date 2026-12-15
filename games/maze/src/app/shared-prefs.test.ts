import { describe, expect, it } from 'vitest';
import { readPref, writePref, type KV } from './shared-prefs';

const mem = (init: Record<string, string> = {}): KV & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
};

describe('shared Puddlehold prefs', () => {
  it('prefers ph.lang and falls back to the old key once', () => {
    expect(readPref(mem({ 'irrgarten.lang': 'en' }), 'irrgarten.lang')).toBe('en');
    expect(readPref(mem({ 'irrgarten.lang': 'en', 'ph.lang': 'de' }), 'irrgarten.lang')).toBe('de');
  });

  it('maps mute and music to ph.audio and keeps the other games fields', () => {
    const kv = mem({ 'ph.audio': JSON.stringify({ master: 0.8, muted: false, musicOn: true }), 'irrgarten.muted': '1' });
    expect(readPref(kv, 'irrgarten.muted')).toBe('0');
    writePref(kv, 'irrgarten.music', '0');
    expect(JSON.parse(kv.data['ph.audio'])).toEqual({ master: 0.8, muted: false, musicOn: false });
    expect(readPref(kv, 'irrgarten.music')).toBe('0');
  });

  it('shares the three levels through ph.audio and keeps the other fields (QUE-13)', () => {
    const kv = mem({ 'ph.audio': JSON.stringify({ muted: true, master: 0.6 }), 'irrgarten.vol.music': '20' });
    expect(readPref(kv, 'irrgarten.vol.master')).toBe('60');
    expect(readPref(kv, 'irrgarten.vol.music')).toBe('50');
    expect(readPref(kv, 'irrgarten.vol.sound')).toBe('80');
    writePref(kv, 'irrgarten.vol.music', '35');
    expect(JSON.parse(kv.data['ph.audio']!)).toEqual({ muted: true, master: 0.6, music: 0.35 });
    expect(readPref(mem({ 'irrgarten.muted': '1' }), 'irrgarten.muted')).toBe('1');
  });
});
