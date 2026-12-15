// Balancing: KI gegen KI über Editionen. node test/balance.mjs [Spiele] [ed1] [ed2] [deckart]
// Zählt Siege je Edition, je Farbe und wie oft neue Mechaniken vorkommen.
import { createGame, act } from '../js/engine.js';
import { aiAct } from '../js/ai.js';
import { coreDeck, randomDeck, CARDS } from '../js/cards.js';

const COLS = ['W', 'T', 'J', 'B', 'M'];
const N = +process.argv[2] || 100;
const ed = [process.argv[3] || 'reiche', process.argv[4] || 'basis'];
const kind = process.argv[5] || 'core';
let r = 12345;
const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
const pair = () => { const a = COLS[Math.floor(rnd() * 5)]; let b; do b = COLS[Math.floor(rnd() * 5)]; while (b === a); return [a, b]; };

const wins = [0, 0], colorW = {}, colorG = {}, cardW = {}, cardG = {};
let turns = 0, done = 0, kicks = 0, sagas = 0, legSorc = 0, hist = 0;
for (let i = 0; i < N; i++) {
  const sides = [0, 1].map(k => { const p = pair(); return { p, deck: kind === 'random' ? randomDeck(p[0], p[1], rnd, ed[k]) : coreDeck(p[0], p[1], ed[k]) }; });
  const s = createGame({ mode: '1v1', seed: 1000 + i, players: sides.map((x, k) => ({ name: 'KI' + k, deck: x.deck, ctrl: 'ai' })) });
  let steps = 0;
  while (!s.over && steps++ < 20000) { const pid = s.pending[0]?.pid ?? s.priority; act(s, pid, aiAct(s, pid)); }
  if (!s.over) continue;
  done++; turns += s.turn;
  for (const l of s.log) {
    if (l.includes(' mit Bonus')) kicks++;
    if (l.includes('zu Ende erzählt')) sagas++;
  }
  sides.forEach((x, k) => {
    const won = s.winner === k;
    if (won) wins[k]++;
    for (const c of x.p) { const key = ed[k] + ':' + c; colorG[key] = (colorG[key] || 0) + 1; if (won) colorW[key] = (colorW[key] || 0) + 1; }
    for (const id of new Set(x.deck)) { if (CARDS[id].basic) continue; cardG[id] = (cardG[id] || 0) + 1; if (won) cardW[id] = (cardW[id] || 0) + 1; }
  });
}
const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + '%';
console.log(`${done}/${N} Partien, Ø ${(turns / done).toFixed(1)} Züge, ${ed[0]} ${pct(wins[0], done)} gegen ${ed[1]} ${pct(wins[1], done)}`);
console.log(`Bonus gewirkt: ${kicks}, Sagen beendet: ${sagas}`);
console.log('Farben:', Object.keys(colorG).sort().map(k => `${k} ${pct(colorW[k] || 0, colorG[k])}`).join('  '));
const rows = Object.keys(cardG).filter(id => CARDS[id].set === 'reiche' && cardG[id] >= 8).map(id => [id, (cardW[id] || 0) / cardG[id], cardG[id]]).sort((a, b) => b[1] - a[1]);
console.log('Karten der Erweiterung nach Siegquote (Deck enthält Karte):');
for (const [id, q, g] of rows) console.log(`  ${(q * 100).toFixed(0).padStart(3)}%  ${String(g).padStart(4)}  ${CARDS[id].name}`);
