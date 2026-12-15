import { tr } from '../ui/i18n';
import type { TextRef } from './state';
import { describe, expect, it } from 'vitest';
import { SENDS, sendCost } from './config';
import { createState, type GameState } from './state';
import { buySend, incomeGain, sendTotal, shopHave, shopLimit, shopPrice } from './shop';
import { startWave, step } from './sim';
import { oppSends } from './waves';
import { rngFrom } from './rng';

function mp(gold = 5000): GameState { const s = createState(3, 'sand', 'koch', true); s.gold = gold; s.events = []; return s; }

describe('Creep-Shop', () => {
  it('Preis steigt mit der Welle (+12 % je Welle)', () => {
    const s = mp();
    expect(shopPrice(s, 'bettler')).toBe(4);
    s.wave = 9;
    expect(shopPrice(s, 'bettler')).toBe(Math.round(4 * (1 + 0.12 * 9)));
    expect(shopPrice(s, 'hauptmann')).toBe(sendCost(SENDS[6]!, 10));
  });
  it('Limit pro Welle und Sorte', () => {
    for (const sd of SENDS) {
      const s = mp();
      for (let i = 0; i < sd.limit; i++) expect(buySend(s, sd.k).ok).toBe(true);
      const r = buySend(s, sd.k);
      expect(r).toEqual({ ok: false, err: { key: 'err.shopLimit', params: { n: sd.limit } } });
      expect(tr((r as { err: TextRef }).err)).toBe('Höchstens ' + sd.limit + ' pro Welle.');
      expect(shopHave(s, sd.k)).toBe(sd.limit); expect(shopLimit(sd.k)).toBe(sd.limit);
    }
  });
  it('Einkommen +20 % des Preises (mindestens 1), Gold wird abgezogen', () => {
    const s = mp();
    buySend(s, 'bettler'); buySend(s, 'hauptmann'); buySend(s, 'raeuber');
    expect(s.income).toBe(1 + 9 + 1);
    expect(incomeGain(4)).toBe(1); expect(incomeGain(24)).toBe(5); expect(incomeGain(2)).toBe(1);
    expect(s.gold).toBe(5000 - 4 - 45 - 6);
    expect(s.order).toEqual({ w: 1, c: { bettler: 1, hauptmann: 1, raeuber: 1 } });
    expect(sendTotal(s)).toBe(3);
  });
  it('Ablehnungen: kein Mehrspieler, Welle läuft, bereit, zu wenig Gold', () => {
    const sp = createState(3, 'sand', 'koch'); sp.gold = 999;
    expect(buySend(sp, 'bettler').ok).toBe(false); expect(sp.gold).toBe(999);
    const s = mp(5);
    const r = buySend(s, 'raeuber');
    expect(r).toEqual({ ok: false, err: { key: 'err.noGold' } });
    expect(tr((r as { err: TextRef }).err)).toBe('Zu wenig Gold.');
    expect(buySend(s, 'bettler').ok).toBe(true);
    s.ready = 1;
    expect(buySend(s, 'bettler').ok).toBe(false);
    s.ready = 0; s.gold = 100; s.phase = 'wave';
    expect(buySend(s, 'bettler').ok).toBe(false);
  });
  it('Bestellung gilt für die nächste Welle, danach neue Bestellung', () => {
    const s = mp();
    for (let i = 0; i < 12; i++) buySend(s, 'bettler');
    expect(buySend(s, 'bettler').ok).toBe(false);
    s.wave = 1;
    expect(shopHave(s, 'bettler')).toBe(0);
    expect(buySend(s, 'bettler').ok).toBe(true);
    expect(s.order).toEqual({ w: 2, c: { bettler: 1 } });
  });
  it('Einkommen kommt am Wellenende dazu, gekaufte Creeps laufen beim Gegner mit', () => {
    const me = mp(), opp = mp();
    buySend(me, 'raeuber'); buySend(me, 'raeuber');
    const inc = me.income;
    expect(inc).toBe(2);
    const extra = oppSends(1, me.order);
    expect(extra.length).toBe(2); expect(extra.every((e) => e.sent)).toBe(true);
    expect(startWave(opp, extra)).toBe(true);
    expect(opp.queue.length).toBe(12 + 2);
    expect(opp.queue.filter((e) => e.sent).length).toBe(2);
    // eigene Welle: alle Gegner sofort weg, dann Abrechnung
    startWave(me);
    me.queue = []; const g = me.gold;
    const ev = step(me, 0.01, rngFrom(1));
    expect(me.phase).toBe('build');
    expect(ev).toContainEqual({ type: 'waveEnd', wave: 1, bonus: 7, interest: 15, income: 2 });
    expect(me.gold).toBe(g + 7 + 15 + 2);
  });
});
