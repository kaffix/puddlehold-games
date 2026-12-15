// Item catalogue for Rucksack-Rumpel. Pure data, shared by the page and the Node tests.
// shape: cells at rotation 0; img: sprite key (rumpel/sprites/ or assets/herpderp/).

const ITEM_LIST = [
  // weapons
  { id: 'stein', img: 'drop_rock', shape: [[0, 0]], cost: 2, tier: 1, cd: 1.8, dmg: 3 },
  { id: 'spiess', img: 'item_zahnstocher', shape: [[1, 0], [0, 1]], cost: 4, tier: 1, cd: 1.6, dmg: 5 },
  { id: 'pantoffel', img: 'item_pantoffel', shape: [[0, 0]], cost: 5, tier: 2, cd: 0.9, dmg: 2 },
  { id: 'hammer', img: 'drop_hammer', shape: [[0, 0], [1, 0]], cost: 7, tier: 2, cd: 3.0, dmg: 8, stun: 0.3 },
  // poison
  { id: 'socke', img: 'item_socke', shape: [[0, 0]], cost: 4, tier: 1, cd: 2.2, poison: 1 },
  { id: 'kessel', img: 'item_kochtopf', shape: [[0, 0], [1, 0], [0, 1], [1, 1]], cost: 9, tier: 3, cd: 3.2, poison: 3, dmg: 4 },
  // defence
  { id: 'deckel', img: 'item_topfdeckel', shape: [[0, 0], [1, 0], [0, 1], [1, 1]], cost: 5, tier: 1, cd: 3.0, block: 10 },
  { id: 'bart', img: 'item_bart', shape: [[0, 0], [0, 1]], cost: 4, tier: 1, maxHp: 20 },
  { id: 'ente', img: 'item_ente', shape: [[0, 0]], cost: 6, tier: 3, dodge: 0.2 },
  { id: 'ablass', img: 'item_ablassbrief', shape: [[0, 0], [0, 1]], cost: 6, tier: 3, revive: 25 },
  // healing
  { id: 'wurstbrot', img: 'item_wurstbrot', shape: [[0, 0], [1, 0]], cost: 4, tier: 1, cd: 4.0, heal: 9 },
  { id: 'honig', img: 'drop_honeypot', shape: [[0, 0]], cost: 5, tier: 2, cd: 2.0, heal: 4 },
  { id: 'weihwasser', img: 'item_weihwasser', shape: [[0, 0]], cost: 4, tier: 2, cd: 3.0, cleanse: 2, heal: 3 },
  { id: 'gral', img: 'item_gral', shape: [[0, 0], [0, 1]], cost: 7, tier: 3, lowHeal: 0.35 },
  // neighbours
  { id: 'kerze', img: 'item_kerze', shape: [[0, 0]], cost: 5, tier: 2, adjSpeed: 0.25 },
  { id: 'hufeisen', img: 'item_hufeisen', shape: [[0, 0]], cost: 4, tier: 1, adjDmg: 2 },
  { id: 'klammer', img: 'item_klammer', shape: [[0, 0]], cost: 3, tier: 1, adjMul: 0.5 },
  // economy
  { id: 'kronkorken', img: 'item_kronkorken', shape: [[0, 0]], cost: 3, tier: 1, gold: 1 },
];

export const ITEMS = Object.fromEntries(ITEM_LIST.map((it, i) => [it.id, { ...it, idx: i }]));
export const ITEM_IDS = ITEM_LIST.map((it) => it.id);
export const MAX_LVL = 3;
const LVL_MUL = [1, 1.6, 2.4];

// Stats of one item at a level. Cooldowns stay, amounts grow.
export function statsOf(id, lvl = 1) {
  const d = ITEMS[id];
  const m = LVL_MUL[lvl - 1] || 1;
  const s = { ...d };
  for (const k of ['dmg', 'block', 'heal', 'poison', 'maxHp', 'adjDmg', 'revive', 'cleanse']) {
    if (d[k]) s[k] = Math.max(d[k] + lvl - 1, Math.round(d[k] * m)); // every level is at least +1 (a 1-point poison stayed 2 at level 3)
  }
  if (d.stun) s.stun = +(d.stun + 0.2 * (lvl - 1)).toFixed(2);
  if (d.dodge) s.dodge = +(d.dodge + 0.05 * (lvl - 1)).toFixed(2);
  if (d.adjSpeed) s.adjSpeed = +(d.adjSpeed + 0.1 * (lvl - 1)).toFixed(2);
  if (d.adjMul) s.adjMul = +(d.adjMul + 0.2 * (lvl - 1)).toFixed(2);
  if (d.lowHeal) s.lowHeal = +(d.lowHeal + 0.1 * (lvl - 1)).toFixed(2);
  if (d.gold) s.gold = d.gold * lvl;
  s.sell = Math.max(1, Math.floor((d.cost * (lvl === 1 ? 1 : lvl === 2 ? 2 : 4)) / 2));
  return s;
}

// Cells of a shape after rot quarter turns clockwise, moved back to 0,0.
export function shapeCells(id, rot = 0) {
  let cells = ITEMS[id].shape.map(([x, y]) => [x, y]);
  for (let r = 0; r < (rot & 3); r++) {
    const h = Math.max(...cells.map((c) => c[1])) + 1;
    cells = cells.map(([x, y]) => [h - 1 - y, x]);
  }
  return cells;
}

export function shapeSize(id, rot = 0) {
  const c = shapeCells(id, rot);
  return { w: Math.max(...c.map((p) => p[0])) + 1, h: Math.max(...c.map((p) => p[1])) + 1 };
}

export const TEXT = {
  de: {
    stein: ['Kieselstein', 'Fliegt, trifft, tut weh.'],
    spiess: ['Zahnstocherspieß', 'Liegt nur schräg. Sticht schnell.'],
    pantoffel: ['Flügelpantoffel', 'Sehr schnell, wenig Schaden.'],
    hammer: ['Hammer', 'Langsam und schwer. Betäubt kurz.'],
    socke: ['Stinkesocke', 'Vergiftet den Gegner.'],
    kessel: ['Hexenkessel', 'Viel Gift und etwas Schaden.'],
    deckel: ['Topfdeckel', 'Gibt Block gegen Treffer.'],
    bart: ['Falscher Bart', 'Mehr Leben.'],
    ente: ['Quietscheente', 'Chance, Treffern auszuweichen.'],
    ablass: ['Ablassbrief', 'Einmal pro Kampf: Tod vergeben, ein Fünftel Leben und Block. Mehrere zählen nicht doppelt.'],
    wurstbrot: ['Wurstbrot', 'Heilt langsam, aber kräftig.'],
    honig: ['Honigtopf', 'Heilt oft ein bisschen.'],
    weihwasser: ['Weihwasser', 'Wäscht Gift ab und heilt etwas.'],
    gral: ['Gral (vermutlich echt)', 'Unter halbem Leben einmal große Heilung. Mehrere zählen nicht doppelt.'],
    kerze: ['Kerze', 'Nachbarn werden schneller.'],
    hufeisen: ['Hufeisen', 'Nachbar-Waffen treffen härter.'],
    klammer: ['Büroklammer', 'Nachbarn blocken und heilen stärker.'],
    kronkorken: ['Kronkorken', 'Jede Runde Gold extra, im Kampf nutzlos.'],
  },
  en: {
    stein: ['Pebble', 'Flies, hits, hurts.'],
    spiess: ['Toothpick Spear', 'Only fits diagonally. Stabs fast.'],
    pantoffel: ['Winged Slipper', 'Very fast, little damage.'],
    hammer: ['Hammer', 'Slow and heavy. Stuns briefly.'],
    socke: ['Stinky Sock', 'Poisons the enemy.'],
    kessel: ['Witch Cauldron', 'Lots of poison and some damage.'],
    deckel: ['Pot Lid', 'Gives block against hits.'],
    bart: ['Fake Beard', 'More health.'],
    ente: ['Rubber Duck', 'Chance to dodge hits.'],
    ablass: ['Indulgence', 'Once per fight: death forgiven, a fifth of health and block. More than one do not stack.'],
    wurstbrot: ['Sausage Bread', 'Heals slowly but a lot.'],
    honig: ['Honey Pot', 'Heals a little, often.'],
    weihwasser: ['Holy Water', 'Washes off poison and heals a bit.'],
    gral: ['Grail (probably real)', 'Below half health, one big heal. More than one do not stack.'],
    kerze: ['Candle', 'Neighbours get faster.'],
    hufeisen: ['Horseshoe', 'Neighbouring weapons hit harder.'],
    klammer: ['Paper Clip', 'Neighbours block and heal more.'],
    kronkorken: ['Bottle Caps', 'Extra gold every round, useless in a fight.'],
  },
};
