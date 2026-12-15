// KI gegen KI: findet Abstürze und Endlosschleifen. node test/sim.mjs [Spiele]
import { createGame, act, getActions } from '../js/engine.js';
import { aiAct } from '../js/ai.js';
import { coreDeck, randomDeck } from '../js/cards.js';

const COLS = ['W', 'T', 'J', 'B', 'M'];
export function runGame(seed, mode = '1v1', random = false) {
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  const pick = () => { const a = COLS[Math.floor(rnd() * 5)]; let b; do b = COLS[Math.floor(rnd() * 5)]; while (b === a); return [a, b]; };
  const n = mode === '2v2' ? 4 : 2;
  const players = Array.from({ length: n }, (_, i) => { const [a, b] = pick(); return { name: 'KI' + i, deck: random ? randomDeck(a, b, rnd) : coreDeck(a, b), ctrl: 'ai', deckName: a + b }; });
  const s = createGame({ mode, players, seed });
  let steps = 0;
  while (!s.over && steps < 20000) {
    const pid = s.pending[0]?.pid ?? s.priority;
    if (pid == null) throw new Error('Niemand am Zug ' + s.step);
    const a = aiAct(s, pid);
    act(s, pid, a);
    steps++;
  }
  return { s, steps, players };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const N = +process.argv[2] || 50;
  const wins = {}; let turns = 0, unfinished = 0;
  for (let i = 1; i <= N; i++) {
    for (const mode of ['1v1', '2v2']) {
      try {
        const { s, players } = runGame(i * 7919, mode, i % 2 === 0);
        if (!s.over) { unfinished++; console.log('unfertig', i, mode, s.turn); continue; }
        turns += s.turn;
        if (mode === '1v1' && s.winner != null) { const k = players[s.winner].deckName; wins[k] = (wins[k] || 0) + 1; }
      } catch (e) { console.log('FEHLER', i, mode, e.stack); process.exitCode = 1; }
    }
  }
  console.log('Spiele', N * 2, 'Ø Züge', (turns / (N * 2)).toFixed(1), 'unfertig', unfinished);
  console.log('Siege 1v1 nach Deck', JSON.stringify(wins));
}
