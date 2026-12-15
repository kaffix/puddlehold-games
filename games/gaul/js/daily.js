// The daily raid (Tagesraubzug, draft 10.5, 15.11.2026): on each UTC day everyone gets the
// same Land I town, the same quarter to start in, the same mount and the same task, and is ranked
// in a list of that day in the Chronik (worker: list gaul@YYYYMMDD). Ten minutes, three horseshoes,
// no stud, no craft, no band. The task pays a bonus in thaler; the score is the classic one.
import { COATS } from './sim.js';

export const DAILY = { time: 600, finish: 1000, bonus: 300 };
// task kinds: sell horses of one coat, sell carts of one kind, knock over the watch
const TASKS = ['coat', 'cart', 'watch'];
const MOUNTS = ['horse', 'pony', 'draft', 'donkey', 'post', 'hay'];
const CARTS = ['coach', 'oxcart', 'hay', 'post'];
const DISTRICTS = [0, 2, 3, 4, 5, 6, 7]; // not the castle hill
const NEED = { coat: 3, cart: 2, watch: 12 };

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');
// FNV-1a, so the day's draw does not follow the date in an obvious pattern (as in Survivor)
function hash(s) {
  let h = 0x811c9dc5;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** The day's raid: seed, start quarter, mount, task. */
export function dailyOf(d = new Date()) {
  const day = typeof d === 'string' ? d : dayKey(d), h = hash(`gaul-${day}`);
  const task = TASKS[(h >>> 4) % TASKS.length];
  const coats = COATS.filter(Boolean);
  return {
    day, seed: 1000 + (h % 90000), district: DISTRICTS[(h >>> 8) % DISTRICTS.length], mount: MOUNTS[(h >>> 12) % MOUNTS.length],
    task, coat: task === 'coat' ? coats[(h >>> 16) % coats.length] : null, cart: task === 'cart' ? CARTS[(h >>> 16) % CARTS.length] : null,
    need: NEED[task],
  };
}

/** Counts the task from this tick's events; pays the bonus once it is done. */
export function dailyStep(run, g) {
  const d = run.daily;
  if (!d || run.taskDone) return;
  for (const e of g.events) {
    if (d.task === 'coat' && e.type === 'sold' && e.kind === 'horse' && e.coat === d.coat) run.task++;
    else if (d.task === 'cart' && e.type === 'sold' && e.kind === d.cart) run.task++;
    else if (d.task === 'watch' && e.type === 'knock' && e.who === 'guard') run.task++;
  }
  if (run.task >= d.need) {
    run.taskDone = true;
    g.taler += DAILY.bonus;
    g.events.push({ type: 'daily', state: 'done', bonus: DAILY.bonus });
  }
}
