// Angelpfütze rules without any DOM: the catalog, the puddles, the clock, the stock and the checks of a
// saved game. angeln.js draws and plays; test/angeln.test.js runs these in Node.
// Catalog. at: puddles, time: phases, day: weekdays (0 = Sunday), w: weight, cm: size range,
// s: pull strength 1..3, sh: shadow size. Sprites: own (sprites/) or HerpDerp (hd:).
export const CATALOG = [
  { id: 'stint', k: 'fish', spr: 'fish_stint', at: ['dorf', 'wald', 'graben'], w: 30, cm: [4, 9], s: 1, sh: 's',
    n: ['Pfützenstint', 'Puddle Smelt'], d: ['Klein, grau und beleidigt, dass du ihn störst.', 'Small, grey and offended that you bothered it.'] },
  { id: 'karpfen', k: 'fish', spr: 'fish_karpfen', at: ['dorf', 'wald'], w: 18, cm: [20, 48], s: 2, sh: 'l',
    n: ['Matschkarpfen', 'Mud Carp'], d: ['Schmeckt nach Pfütze. Überraschung.', 'Tastes like puddle. Surprise.'] },
  { id: 'rotflosse', k: 'fish', spr: 'fish_rotflosse', at: ['dorf', 'graben'], time: ['morgen', 'tag'], w: 14, cm: [12, 24], s: 1, sh: 'm',
    n: ['Rotflosse', 'Redfin'], d: ['Trägt Rot, weil es schneller macht. Sagt sie.', 'Wears red because it makes her faster. She says.'] },
  { id: 'schlammbeisser', k: 'fish', spr: 'fish_schlammbeisser', at: ['wald', 'graben'], time: ['abend', 'nacht'], w: 10, cm: [25, 60], s: 2, sh: 'l',
    n: ['Schlammbeißer', 'Mudbiter'], d: ['Beißt in Schlamm, Schnur und Stiefel. Wählerisch ist anders.', 'Bites mud, line and boots. Not a picky eater.'] },
  { id: 'glotzbarsch', k: 'fish', spr: 'fish_glotzbarsch', at: ['wald'], w: 12, cm: [12, 26], s: 2, sh: 'm',
    n: ['Glotzbarsch', 'Goggle Perch'], d: ['Starrt zurück. Länger als du.', 'Stares back. Longer than you.'] },
  { id: 'hecht', k: 'fish', spr: 'fish_hecht', at: ['graben'], time: ['morgen', 'tag'], w: 7, cm: [40, 90], s: 3, sh: 'l',
    n: ['Dorfhecht', 'Village Pike'], d: ['Hält sich für den Bürgermeister der Pfütze.', 'Thinks he is mayor of the puddle.'] },
  { id: 'forelle', k: 'fish', spr: 'fish_forelle', at: ['wald'], time: ['morgen'], w: 9, cm: [20, 40], s: 2, sh: 'm',
    n: ['Morgenforelle', 'Dawn Trout'], d: ['Nur für Frühaufsteher. Also nicht für dich.', 'Only for early risers. So not for you.'] },
  { id: 'mondgruendling', k: 'fish', spr: 'fish_mondgruendling', at: ['dorf', 'wald', 'graben'], time: ['nacht'], w: 8, cm: [8, 16], s: 1, sh: 's',
    n: ['Mondgründling', 'Moon Gudgeon'], d: ['Leuchtet nachts. Tagsüber schämt er sich.', 'Glows at night. Ashamed by day.'] },
  { id: 'wels', k: 'fish', spr: 'fish_wels', at: ['graben'], time: ['nacht'], w: 5, cm: [50, 120], s: 3, sh: 'l',
    n: ['Laternenwels', 'Lantern Catfish'], d: ['Bringt sein eigenes Licht mit. Und seinen Hunger.', 'Brings his own light. And his own appetite.'] },
  { id: 'zehntbarsch', k: 'fish', spr: 'fish_zehntbarsch', at: ['dorf'], day: [1], w: 8, cm: [15, 30], s: 2, sh: 'm',
    n: ['Zehntbarsch', 'Tithe Perch'], d: ['Will zehn Prozent von deinem Fang. Nur montags.', 'Wants ten percent of your catch. Mondays only.'] },
  { id: 'sonntagskarpfen', k: 'fish', spr: 'fish_sonntagskarpfen', at: ['dorf', 'wald', 'graben'], day: [0], w: 6, cm: [30, 55], s: 3, sh: 'l',
    n: ['Sonntagskarpfen', 'Sunday Carp'], d: ['Zieht sich sonntags fein an. Golden, um genau zu sein.', 'Dresses up on Sundays. In gold, to be exact.'] },
  { id: 'koenigin', k: 'fish', spr: 'fish_koenigin', at: ['graben'], time: ['abend'], w: 3, cm: [60, 80], s: 3, sh: 'l', legend: true,
    n: ['Pfützenkönigin', 'Puddle Queen'], d: ['Herrscht über drei Liter Wasser. Mit eiserner Flosse.', 'Rules three litres of water with an iron fin.'] },

  { id: 'frosch', k: 'junk', spr: 'frog', at: ['wald'], time: ['abend', 'nacht'], w: 9, s: 1, sh: 's',
    n: ['Pfützenfrosch', 'Puddle Frog'], d: ['Kein Fisch. Hat er auch nie behauptet.', 'Not a fish. Never claimed to be.'] },
  { id: 'stiefel', k: 'junk', spr: 'boot', at: ['dorf', 'graben'], w: 10, s: 1, sh: 'm',
    n: ['Alter Stiefel', 'Old Boot'], d: ['Der linke. Der rechte ist noch drin.', 'The left one. The right one is still in there.'] },
  { id: 'ente', k: 'junk', spr: 'item_ente', at: ['dorf', 'wald', 'graben'], w: 7, s: 1, sh: 'm',
    n: ['Quietscheente', 'Rubber Duck'], d: ['Schwimmt besser, als du angelst.', 'Swims better than you fish.'] },
  { id: 'socke', k: 'junk', spr: 'item_socke', at: ['dorf', 'wald'], w: 10, s: 1, sh: 's',
    n: ['Nasse Socke', 'Wet Sock'], d: ['Vermisst seit dem letzten Waschtag.', 'Missing since last wash day.'] },
  { id: 'pantoffel', k: 'junk', spr: 'item_pantoffel', at: ['dorf'], w: 6, s: 1, sh: 'm',
    n: ['Fliegender Pantoffel', 'Winged Slipper'], d: ['Ist wohl nicht weit geflogen.', 'Did not fly very far.'] },
  { id: 'kronkorken', k: 'junk', spr: 'item_kronkorken', at: ['dorf', 'graben'], w: 9, s: 1, sh: 's',
    n: ['Kronkorken', 'Bottle Caps'], d: ['Die Währung der Pfütze.', 'The currency of the puddle.'] },
  { id: 'topfdeckel', k: 'junk', spr: 'item_topfdeckel', at: ['graben'], w: 6, s: 1, sh: 'm',
    n: ['Topfdeckel', 'Pot Lid'], d: ['Passt auf keinen Topf im Dorf.', 'Fits no pot in the village.'] },
  { id: 'hufeisen', k: 'junk', spr: 'item_hufeisen', at: ['wald', 'graben'], w: 6, s: 1, sh: 'm',
    n: ['Hufeisen', 'Horseshoe'], d: ['Bringt Glück. Nur gerade nicht.', 'Brings luck. Just not right now.'] },
  { id: 'wurstbrot', k: 'junk', spr: 'item_wurstbrot', at: ['dorf'], time: ['tag'], w: 5, s: 1, sh: 'm',
    n: ['Wurstbrot', 'Sausage Sandwich'], d: ['Noch gut. Fast.', 'Still good. Almost.'] },
  { id: 'flasche', k: 'junk', spr: 'bottle', at: ['graben'], w: 4, s: 1, sh: 's',
    n: ['Flaschenpost', 'Message in a Bottle'], d: ['Darin: »Hilfe, ich stecke in einer Pfütze.«', 'Inside: "Help, I am stuck in a puddle."'] },
  { id: 'kerze', k: 'junk', spr: 'item_kerze', at: ['wald'], time: ['nacht'], w: 5, s: 1, sh: 's',
    n: ['Kerze', 'Candle'], d: ['Brennt nicht mehr. Wundert dich das?', 'Does not burn any more. Surprised?'] },
  { id: 'ablassbrief', k: 'junk', spr: 'item_ablassbrief', at: ['dorf'], day: [0], w: 5, s: 1, sh: 's',
    n: ['Ablassbrief', 'Indulgence'], d: ['Vergibt dir den Matschkarpfen.', 'Forgives you the mud carp.'] },
  { id: 'gral', k: 'junk', spr: 'item_gral', at: ['graben'], time: ['nacht'], day: [5], w: 5, s: 2, sh: 'm', legend: true,
    n: ['Gral', 'Grail'], d: ['Jahrhundertelang gesucht. Lag in der Pfütze.', 'Sought for centuries. Was in the puddle.'] },
];
export const BY_ID = Object.fromEntries(CATALOG.map((c) => [c.id, c]));

// Puddles. need: book entries before it opens.
export const PLACES = [
  { id: 'dorf', need: 0 },
  { id: 'wald', need: 4 },
  { id: 'graben', need: 10 },
];

export const STOCK_MAX = 6;
export const REFILL_MS = 10 * 60_000;
export const TEST_REFILL_MS = 10_000;

// Time of day from the local hour; the weekday and the date are local too (the clock on the wall).
export const PHASES = ['morgen', 'tag', 'abend', 'nacht'];
export const phaseOfHour = (h) => (h >= 5 && h < 10 ? 'morgen' : h >= 10 && h < 17 ? 'tag' : h >= 17 && h < 21 ? 'abend' : 'nacht');
const pad2 = (n) => String(n).padStart(2, '0');
export const localDateKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// What can bite here and now.
export const fits = (c, pid, ph, day) => c.at.includes(pid) && (!c.time || c.time.includes(ph)) && (!c.day || c.day.includes(day));

// Catch of the day (counts triple): picked by the local date among the fish that can be caught today
// (right weekday) in a puddle that is open. openIds: ids of the open puddles.
export function todaysCatch(dateKey, day, openIds) {
  const pool = CATALOG.filter((c) => c.k === 'fish' && !c.legend && (!c.day || c.day.includes(day)) && c.at.some((p) => openIds.includes(p)));
  let h = 0;
  for (const ch of dateKey) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}
export const openPlaceIds = (entries, all = false) => PLACES.filter((p) => all || entries >= p.need).map((p) => p.id);

export function rollCatch(pid, ph, day, tc, rnd = Math.random) {
  const pool = CATALOG.filter((c) => fits(c, pid, ph, day));
  const w = (c) => c.w * (c === tc ? 3 : 1);
  let r = rnd() * pool.reduce((a, c) => a + w(c), 0);
  for (const c of pool) { r -= w(c); if (r <= 0) return c; }
  return pool[0];
}
export function rollSize(c, rnd = Math.random) {
  const [a, b] = c.cm;
  return Math.round(a + (b - a) * rnd() ** 1.6);
}

// Stock of one puddle: refills one bite every refillMs, counted from the last change. Returns the
// stock object (same one when it is passed in) and whether it changed.
export function refillStock(st, now, refillMs = REFILL_MS) {
  if (st.n >= STOCK_MAX) { st.n = STOCK_MAX; st.t = now; return false; }
  const add = Math.floor((now - st.t) / refillMs);
  if (add <= 0) return false;
  st.n = Math.min(STOCK_MAX, st.n + add);
  st.t = st.n >= STOCK_MAX ? now : st.t + add * refillMs;
  return true;
}

// A saved game from the browser storage may be anything: keep what is a valid number in range, start the
// rest fresh. A time stamp in the future (clock set back) counts as now.
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export function cleanSave(raw, now = Date.now()) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const s = { book: {}, stock: {}, total: 0, place: 'dorf' };
  const book = r.book && typeof r.book === 'object' ? r.book : {};
  for (const id of Object.keys(book)) {
    if (!BY_ID[id] || !book[id] || typeof book[id] !== 'object') continue;
    const n = num(book[id].n, 1, 1e9);
    if (n === null) continue;
    const max = num(book[id].max, 0, 1e4);
    s.book[id] = { n: Math.floor(n), max: max === null ? 0 : max };
  }
  const stock = r.stock && typeof r.stock === 'object' ? r.stock : {};
  for (const p of PLACES) {
    const st = stock[p.id];
    if (!st || typeof st !== 'object') continue;
    const n = num(st.n, 0, STOCK_MAX), t = num(st.t, 1, 8.64e15);
    if (n === null || t === null) continue;
    s.stock[p.id] = { n: Math.floor(n), t: Math.min(t, now) };
  }
  const total = num(r.total, 0, 1e9);
  s.total = total === null ? Object.values(s.book).reduce((a, e) => a + e.n, 0) : Math.floor(total);
  s.place = PLACES.some((p) => p.id === r.place) ? r.place : 'dorf';
  return s;
}
