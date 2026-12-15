// Quest log: what a player should do next, read straight from the snapshot. Pure data, so it
// runs in tests without a DOM. state: 'done' | 'active' | 'todo'.
import { UNLOCK_KILLS, GARDEN_BOSSES, ARTIFACTS } from './data.js';
import { CAMPS } from './map.js';

const GARDENS = GARDEN_BOSSES.length - 1; // the last stage is the Black Knight's hall
// A fresh hero needs about ten minutes for one barracks; until then holding the castle and
// shopping is the better advice, so the barracks only become "now" from here on.
export const BARRACKS_READY = { level: 10, wave: 8 };

export function questList(snap) {
  const me = snap.me || {};
  // Kill credit for the unlocks: kills the hero took part in (falls back to own kills).
  const kills = Math.max(me.pk || 0, me.kills || 0);
  const items = me.items || [];
  const bk = snap.bk || [];
  const down = bk.filter((v) => v <= 0).length;
  const won = snap.res === 'victory';
  const gc = snap.gc || [0, 10];
  const stage = snap.st || 0;
  const barracksDone = bk.length > 0 && down === bk.length;
  const finalDone = snap.fw === 'done';
  const gardensDone = stage >= GARDENS;

  const main = [
    {
      id: 'defend', state: won ? 'done' : 'active',
      p: { hp: snap.ca ? Math.round((snap.ca[0] / snap.ca[1]) * 100) : 100 },
    },
    { id: 'barracks', state: barracksDone ? 'done' : 'active', p: { n: down, of: bk.length || 4 } },
    { id: 'final', state: finalDone ? 'done' : barracksDone ? 'active' : 'todo' },
    { id: 'gardens', state: gardensDone ? 'done' : snap.po ? 'active' : 'todo', p: { n: Math.min(stage, GARDENS), of: GARDENS } },
    { id: 'knight', state: won ? 'done' : gardensDone ? 'active' : 'todo' },
  ];
  // The first open main quest is the one to work on now (defending runs alongside all of them).
  // Early on that is the castle itself: the barracks wait until the hero is strong enough.
  const ready = (me.lvl || 1) >= BARRACKS_READY.level || (snap.w || 0) >= BARRACKS_READY.wave || down > 0;
  const next = main.find((q) => q.id !== 'defend' && q.state === 'active');
  if (next && (next.id !== 'barracks' || ready)) next.now = true;
  else if (!won) main[0].now = true;

  const lit = (snap.cp || CAMPS.map(() => 1)).filter(Boolean).length;
  const side = [
    { id: 'shop', state: items.some(Boolean) || (me.tomes || 0) > 0 ? 'done' : 'active' },
    { id: 'castle', state: (snap.cu || 0) > 0 ? 'done' : 'active' },
    { id: 'camps', state: snap.cc ? 'done' : 'active', p: { n: lit, total: CAMPS.length } },
    { id: 'farm', state: kills >= UNLOCK_KILLS.farm ? 'done' : 'active', p: { n: Math.min(kills, UNLOCK_KILLS.farm), of: UNLOCK_KILLS.farm } },
    { id: 'duel', state: kills >= UNLOCK_KILLS.duel ? 'done' : 'active', p: { n: Math.min(kills, UNLOCK_KILLS.duel), of: UNLOCK_KILLS.duel } },
    // The first artifact boss is the chain's first round, so the artifact comes before the chain.
    // It counts for the whole party and stays done after selling it.
    { id: 'artifact', state: snap.af || items.some((k) => ARTIFACTS.includes(k)) ? 'done' : kills >= UNLOCK_KILLS.duel ? 'active' : 'todo' },
    { id: 'guild', state: gc[0] >= gc[1] ? 'done' : kills >= UNLOCK_KILLS.duel ? 'active' : 'todo', p: { n: gc[0], of: gc[1] } },
  ];
  return { main, side };
}

// Changes whenever a quest is finished or opens up, so the button can flag news.
export function questKey(list) {
  return [...list.main, ...list.side].map((q) => q.state[0]).join('');
}
