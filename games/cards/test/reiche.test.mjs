// Regeltests der Erweiterung „Die drei Reiche“: node --test test/reiche.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, getActions, debugPut, debugHand, stats, perm } from '../js/engine.js';
import { coreDeck, randomDeck, CARDS } from '../js/cards.js';
import { aiAct } from '../js/ai.js';

const lands = (c, n = 40) => Array(n).fill('p_' + c);
function setup() {
  const s = createGame({ mode: '1v1', seed: 7, startTeam: 0, players: [0, 1].map(i => ({ name: 'P' + i, deck: lands('W'), ctrl: 'human' })) });
  while (s.pending.length) act(s, s.pending[0].pid, { type: 'keep' });
  while (s.step !== 'main1') act(s, s.priority, { type: 'pass' });
  for (const p of s.players) p.hand = [];
  return s;
}
const both = (s) => { act(s, s.priority, { type: 'pass' }); act(s, s.priority, { type: 'pass' }); };
const resolveAll = (s) => { for (let i = 0; i < 20 && s.stack.length && !s.pending.length; i++) both(s); };
const put = (s, land, n, pid = 0) => { for (let i = 0; i < n; i++) debugPut(s, land, pid); };

test('Bonus: Karte hat zwei Wirk-Aktionen, mit Bonus kommen Marken', () => {
  const s = setup();
  put(s, 'p_W', 5);
  const c = debugHand(s, 'd_w_samurai', 0);
  const casts = getActions(s, 0).filter(a => a.type === 'cast' && a.iid === c.iid);
  assert.equal(casts.length, 2);
  act(s, 0, { type: 'cast', iid: c.iid, kicked: true, targets: [] });
  resolveAll(s);
  const p = s.bf.find(x => x.card.id === 'd_w_samurai');
  assert.equal(stats(s, p).p, 4);
  assert.equal(s.bf.filter(x => x.tapped).length, 5);
});

test('Bonus ohne genug Mana nicht möglich', () => {
  const s = setup();
  put(s, 'p_W', 3);
  const c = debugHand(s, 'd_w_samurai', 0);
  assert.equal(getActions(s, 0).filter(a => a.type === 'cast' && a.iid === c.iid).length, 1);
  assert.throws(() => act(s, 0, { type: 'cast', iid: c.iid, kicked: true, targets: [] }));
});

test('Bonus-Spontanzauber nutzt die stärkere Variante', () => {
  const s = setup();
  put(s, 'p_B', 4);
  const c = debugHand(s, 'd_b_feuerwerk', 0);
  act(s, 0, { type: 'cast', iid: c.iid, kicked: true, targets: [{ k: 'player', id: 1 }] });
  resolveAll(s);
  assert.equal(s.teams[1].life, 16);
});

test('Sage: Kapitel I sofort, II und III in den nächsten Hauptphasen, dann Friedhof', () => {
  const s = setup();
  put(s, 'p_W', 3);
  const c = debugHand(s, 'd_w_konzil', 0);
  act(s, 0, { type: 'cast', iid: c.iid, targets: [] });
  resolveAll(s);
  const monks = () => s.bf.filter(p => p.card.id === 'tok_moench' && p.ctrl === 0).length;
  assert.equal(monks(), 1);
  const saga = s.bf.find(p => p.card.id === 'd_w_konzil');
  assert.equal(saga.lore, 1);
  // weiter bis zur nächsten eigenen Hauptphase
  const toMyMain = () => {
    const t = s.turn;
    for (let i = 0; i < 400; i++) {
      if (s.turn >= t + 2 && s.step === 'main1' && s.active === 0) return;
      const pend = s.pending[0];
      if (pend) act(s, pend.pid, pend.type === 'attackers' ? { type: 'attackers', iids: [] } : pend.type === 'blockers' ? { type: 'blockers', blocks: [] } : { type: 'discard', iids: s.players[pend.pid].hand.slice(0, pend.n).map(x => x.iid) });
      else act(s, s.priority, { type: 'pass' });
    }
  };
  toMyMain(); resolveAll(s);
  assert.equal(monks(), 2);
  toMyMain(); resolveAll(s);
  assert.ok(!s.bf.some(p => p.card.id === 'd_w_konzil'), 'Sage ist auf dem Friedhof');
  assert.ok(s.players[0].graveyard.some(c2 => c2.id === 'd_w_konzil'));
});

test('Legendäre Hexerei nur mit legendärer Kreatur', () => {
  const s = setup();
  put(s, 'p_T', 5);
  const c = debugHand(s, 'd_t_reform', 0);
  debugPut(s, 'w_magd', 1);
  assert.ok(!getActions(s, 0).some(a => a.iid === c.iid));
  debugPut(s, 't_nostradamus', 0);
  assert.ok(getActions(s, 0).some(a => a.iid === c.iid));
  act(s, 0, { type: 'cast', iid: c.iid, targets: [] });
  resolveAll(s);
  assert.ok(!s.bf.some(p => p.card.id === 'w_magd'));
  assert.ok(s.players[1].hand.some(x => x.id === 'w_magd'));
});

test('Historisch: Legende wirken löst Großwesir aus', () => {
  const s = setup();
  debugPut(s, 'd_t_wesir', 0);
  put(s, 'p_W', 2);
  const c = debugHand(s, 'd_r_karte', 0);
  act(s, 0, { type: 'cast', iid: c.iid, targets: [] });
  assert.equal(s.stack.length, 2, 'Auslöser liegt über dem Zauber');
  resolveAll(s);
  assert.equal(s.players[0].hand.length, 1);
});

test('Gefolge und Sultanin: Boni mit Legende', () => {
  const s = setup();
  const k = debugPut(s, 'd_w_knappe', 0);
  assert.equal(stats(s, k).p, 1);
  debugPut(s, 'd_w_sultanin', 0);
  assert.equal(stats(s, k).p, 3); // +1 Gefolge, +1 Sultanin
  assert.ok(stats(s, k).kw.has('wachsam'));
});

test('Wunderlampe erzeugt einen Dschinn', () => {
  const s = setup();
  const l = debugPut(s, 'd_r_lampe', 0);
  put(s, 'p_W', 3);
  const a = getActions(s, 0).find(x => x.type === 'activate' && x.iid === l.iid);
  act(s, 0, { ...a, targets: [] });
  resolveAll(s);
  assert.ok(s.bf.some(p => p.card.id === 'tok_dschinn'));
  assert.ok(!perm(s, l.iid));
});

test('Alle Karten der Erweiterung haben Bild, Text und gültige Felder', () => {
  for (const c of Object.values(CARDS).filter(c => c.set === 'reiche')) {
    assert.ok(c.name && c.art, c.id);
    if (!c.token) assert.ok(c.text || c.kw.length, c.id);
    if (c.kicker) assert.ok(c.kfx || c.kcounters || c.on?.kicked, c.id);
  }
});

test('KI gegen KI mit der Erweiterung läuft fehlerfrei', () => {
  for (let i = 0; i < 40; i++) {
    const cols = ['W', 'T', 'J', 'B', 'M'];
    const a = cols[i % 5], b = cols[(i + 1 + (i >> 2) % 4) % 5];
    const ed = ['reiche', 'alle'][i % 2];
    const decks = [coreDeck(a, b, ed), randomDeck(b, a, Math.random, ed)];
    const s = createGame({ mode: i % 3 ? '1v1' : '2v2', seed: i + 1, players: (i % 3 ? [0, 1] : [0, 1, 2, 3]).map(k => ({ name: 'K' + k, deck: decks[k % 2], ctrl: 'ai' })) });
    let n = 0;
    while (!s.over && n++ < 20000) { const pid = s.pending[0]?.pid ?? s.priority; act(s, pid, aiAct(s, pid)); }
    assert.ok(s.over, 'Partie endet');
  }
});
