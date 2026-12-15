// Balance check for Hofgeschichte: a greedy bot plays the real rules (client/hof/logic.js) until
// the farm is rebuilt and reports taps, waiting time and progress per chapter.
// Usage: node scripts/hof-sim.js [runs]
import * as L from '../client/hof/logic.js';

const SEC_TAP = 1.2, SEC_MERGE = 1.5, SEC_DELIVER = 2; // rough time of a player action

function wanted(s) {
  const w = new Map();
  for (const o of s.orders) for (const it of o.items) w.set(`${it.c}${it.lv}`, (w.get(`${it.c}${it.lv}`) || 0) + 1);
  return w;
}
// Which chain to tap next: the cheapest open order's chain, measured in level-1 items still missing.
function needChain(s) {
  let best = null, bc = Infinity;
  for (const o of s.orders) {
    const have = L.orderHave(s, o);
    o.items.forEach((it, k) => {
      if (have[k]) return;
      const cost = 2 ** (it.lv - 1);
      if (cost < bc) { bc = cost; best = it.c; }
    });
  }
  return best;
}

function play(seed) {
  const t0 = 0;
  let now = t0, active = 0, waited = 0, bought = 0;
  const s = L.newGame(seed, now);
  const chapters = [];
  let guard = 0;
  while (s.done < L.TASKS.length && guard++ < 200000) {
    L.regen(s, now);
    // 1. deliver
    let acted = false;
    for (let k = 0; k < s.orders.length; k++) if (L.orderCells(s, s.orders[k])) { L.deliver(s, k); active += SEC_DELIVER; acted = true; }
    if (acted) continue;
    // 2. build
    const r = L.build(s);
    if (!r.err) { if (s.done % L.CHAPTER_SIZE === 0) chapters.push({ done: s.done, h: (now - t0) / 3.6e6, activeMin: active / 60 }); continue; }
    // 3. merge the lowest pair that no order is waiting for at that level
    const w = wanted(s);
    const groups = new Map();
    s.board.forEach((it, i) => { if (it?.t === 'item' && it.lv < L.MAXLV) { const k = `${it.c}${it.lv}`; (groups.get(k) || groups.set(k, []).get(k)).push(i); } });
    let pair = null, pl = 99;
    for (const [k, cells] of groups) {
      const keep = w.get(k) || 0;
      if (cells.length - keep >= 2) { const lv = s.board[cells[0]].lv; if (lv < pl) { pl = lv; pair = cells.slice(keep, keep + 2); } }
    }
    // merge a needed item too when two more than needed are not there but the order wants a higher level of the chain
    if (pair) { L.move(s, pair[0], pair[1]); active += SEC_MERGE; continue; }
    // 4. produce
    const c = needChain(s) || 'egg';
    const g = s.board.findIndex((it) => it?.t === 'gen' && it.c === c);
    const p = L.produce(s, g, now);
    if (!p.err) { active += SEC_TAP; continue; }
    if (p.err === 'full') {
      // sell the lowest item nobody wants, else clear a bramble
      let si = -1, sl = 99;
      s.board.forEach((it, i) => { if (it?.t === 'item' && !(w.get(`${it.c}${it.lv}`)) && it.lv < sl) { sl = it.lv; si = i; } });
      if (si >= 0) { L.sell(s, si); active += 1; continue; }
      const b = s.board.findIndex((it) => it?.t === 'bush');
      if (b >= 0 && !L.clearBush(s, b).err) continue;
      // stuck: drop the hardest order by selling something anyway
      const any = s.board.findIndex((it) => it?.t === 'item');
      L.sell(s, any); continue;
    }
    if (p.err === 'power') {
      if (s.coins >= L.BUY_PRICE + 20) { L.buyPower(s, now); bought++; continue; }
      const dt = L.nextPowerIn(s, now) || L.REGEN_MS;
      now += dt; waited += dt;
    }
  }
  return { done: s.done, hours: (now - t0) / 3.6e6, activeMin: active / 60, waitedH: waited / 3.6e6, taps: s.stats.taps, orders: s.stats.orders, bought, chapters, coins: s.coins };
}

const runs = Number(process.argv[2] || 20);
const res = [];
for (let i = 0; i < runs; i++) res.push(play(1000 + i));
const med = (f) => { const v = res.map(f).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
console.log(`runs ${runs}, all finished: ${res.every((r) => r.done === L.TASKS.length)}`);
console.log(`median: total ${med((r) => r.hours).toFixed(1)} h, active ${med((r) => r.activeMin).toFixed(0)} min, taps ${med((r) => r.taps)}, orders ${med((r) => r.orders)}, power bought ${med((r) => r.bought)}x, coins left ${med((r) => r.coins)}`);
for (let c = 0; c < 3; c++) console.log(`  chapter ${c + 1} done after ${med((r) => r.chapters[c]?.h ?? 99).toFixed(1)} h, active ${med((r) => r.chapters[c]?.activeMin ?? 999).toFixed(0)} min`);
