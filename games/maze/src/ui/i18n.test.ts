import { describe, expect, it } from 'vitest';
import { titleOf } from '../logic/waves';
import { detectLang, dictionaries, getLang, setLang, t, tr, type TextKey } from './i18n';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

describe('i18n', () => {
  it('has identical keys in both languages with no empty texts', () => {
    expect(Object.keys(dictionaries.en).sort()).toEqual(Object.keys(dictionaries.de).sort());
    for (const lang of ['de', 'en'] as const)
      for (const [k, v] of Object.entries(dictionaries[lang])) expect(v, `${lang}:${k}`).not.toBe('');
  });

  it('uses the same placeholders in both languages', () => {
    for (const k of Object.keys(dictionaries.de) as TextKey[])
      expect(placeholders(dictionaries.en[k]), k).toBe(placeholders(dictionaries.de[k]));
  });

  it('defaults to German and interpolates params', () => {
    expect(getLang()).toBe('de');
    expect(t('wave.go', { n: 3 })).toBe('Welle 3');
    setLang('en');
    expect(t('wave.go', { n: 3 })).toBe('Wave 3');
    setLang('de');
  });

  it('detects language from navigator.language', () => {
    expect(detectLang({ language: 'en-GB' })).toBe('en');
    expect(detectLang({ language: 'de-AT' })).toBe('de');
    expect(detectLang({ language: 'fr' })).toBe('de');
  });
});

describe('creep names and message mapping', () => {
  it('has an English name for every area and kind, German uses game data', async () => {
    const { BIOMES } = await import('../logic/map');
    const { CREEP_BIOMES_I18N, CREEP_KINDS_I18N, EN_CREEP_NAMES, creepName } = await import('./i18n');
    expect([...CREEP_BIOMES_I18N].sort()).toEqual(Object.keys(BIOMES).sort());
    for (const b of CREEP_BIOMES_I18N) expect(EN_CREEP_NAMES[b]!.length).toBe(CREEP_KINDS_I18N.length);
    expect(creepName('wald', 'bettler', 'Bettler')).toBe('Bettler');
    setLang('en');
    expect(creepName('winter', 'rabe', 'x')).toBe('Snowy owl');
    expect(tr({ key: 'err.noGold' })).toBe('Not enough gold.');
    expect(tr({ key: 'unbekannt' })).toBe('unbekannt');
    expect(tr({ key: 'msg.levelUp', params: { hero: { key: 'hero.koch' }, n: 3 } })).toBe('Herbalist reaches Lv 3. New skill point.');
    expect(tr({ key: 'creep.title', params: { kind: 'rabe', biome: 'winter' } })).toBe('Snowy owl');
    setLang('de');
    expect(tr({ key: 'err.noGold' })).toBe('Zu wenig Gold.');
    expect(tr({ key: 'creep.title', params: { kind: 'bettler', biome: 'wald' } })).toBe('Hungrige Bettler');
    expect(tr({ key: 'msg.waveFly', params: { n: 5, title: { key: 'creep.title', params: { kind: 'rabe', biome: 'wald' } } } }))
      .toBe('Welle 5: ' + titleOf('rabe', 'wald') + ' (fliegen über alles hinweg).');
  });
});
