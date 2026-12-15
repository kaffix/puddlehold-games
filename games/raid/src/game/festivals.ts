// Festivals by the real calendar: for a few days a world celebrates. Its missions get festive
// props (painted HerpDerp sprites only), more coins, and the first win there brings a keepsake
// charm that only exists during that festival. The browser's date decides; no server needed.

import type { ProfileData } from "../save/schema";

type T = { de: string; en: string };
const t = (de: string, en: string): T => ({ de, en });

export interface Festival {
  id: string;
  world: 1 | 2 | 3;
  name: T;
  /** One line on the camp map while it runs. */
  text: T;
  /** First and last day [month, day] in a given year. */
  range: (year: number) => [[number, number], [number, number]];
  /** Props set up along the way: painted decor keys (worldart) or atlas keys. */
  deco: string[];
  /** Keepsake charm item id. */
  keepsake: string;
  /** Enemies that join in (Martinmas geese). */
  guests?: string;
}

/** Easter Sunday (Gregorian, anonymous algorithm) as [month, day]. */
export function easter(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

function shift(y: number, md: [number, number], days: number): [number, number] {
  const d = new Date(y, md[0] - 1, md[1] + days);
  return [d.getMonth() + 1, d.getDate()];
}

const fixed = (a: [number, number], b: [number, number]) => () => [a, b] as [[number, number], [number, number]];

export const FESTIVALS: Festival[] = [
  {
    id: "fastnacht", world: 1, name: t("Fastnacht", "Shrovetide"),
    text: t("Fastnacht in Mumpitz: die letzten Tage vor der Fastenzeit, mehr Taler in jeder Truhe", "Shrovetide in Mumpitz: the last days before Lent, more thalers in every chest"),
    range: (y) => [shift(y, easter(y), -52), shift(y, easter(y), -46)],
    deco: ["barrels", "stall", "brazier"], keepsake: "charm.fest.fastnacht",
  },
  {
    id: "johannis", world: 1, name: t("Johannisfeuer", "Midsummer Fires"),
    text: t("Johannisfeuer: zur Sommersonnwende brennen Feuer auf jedem Hügel", "Midsummer: fires burn on every hill at the solstice"),
    range: fixed([6, 20], [6, 26]), deco: ["fire_on", "woodpile", "fire_on"], keepsake: "charm.fest.johannis",
  },
  {
    id: "martini", world: 1, name: t("Martinstag", "Martinmas"),
    text: t("Martinstag: Zinstag der Bauern, Laternen und die Martinsgans. Die Gänse wissen es und sind gereizt", "Martinmas: rent day, lanterns and the Martinmas goose. The geese know it and are cross"),
    range: fixed([11, 8], [11, 14]), deco: ["lantern_on", "hay", "brazier"], keepsake: "charm.fest.martini", guests: "goose",
  },
  {
    id: "advent", world: 1, name: t("Christkindlmarkt", "Christmas Market"),
    text: t("Christkindlmarkt: Buden, Kerzen und Glühwein wie in Dresden seit 1434", "Christmas market: stalls, candles and mulled wine as in Dresden since 1434"),
    range: fixed([12, 1], [12, 24]), deco: ["stall", "lantern_on", "sacks"], keepsake: "charm.fest.advent",
  },
  {
    id: "nevruz", world: 2, name: t("Nevruz", "Nowruz"),
    text: t("Nevruz: das Frühlingsfest am Sultanshof, man springt über kleine Feuer", "Nowruz: the spring festival at the Sultan's court, people leap over small fires"),
    range: fixed([3, 18], [3, 24]), deco: ["brazier", "palm_0", "brazier"], keepsake: "charm.fest.nevruz",
  },
  {
    id: "lale", world: 2, name: t("Tulpenfest", "Tulip Festival"),
    text: t("Tulpenfest im Palastgarten wie zur Tulpenzeit unter Ahmed III.", "Tulip festival in the palace gardens, as in the Tulip Era under Ahmed III"),
    range: fixed([4, 13], [4, 20]), deco: ["shrub_1", "banner", "stall"], keepsake: "charm.fest.lale",
  },
  {
    id: "hidirellez", world: 2, name: t("Hıdırellez", "Hıdırellez"),
    text: t("Hıdırellez: Wünsche hängen an Rosenbüschen, der Sommer beginnt", "Hıdırellez: wishes hang on rose bushes, summer begins"),
    range: fixed([5, 4], [5, 8]), deco: ["shrub_0", "brazier", "shrub_2"], keepsake: "charm.fest.hidirellez",
  },
  {
    id: "hanami", world: 3, name: t("Hanami", "Hanami"),
    text: t("Hanami: Kirschblüte, Picknick unter den Bäumen, der Shogun hat es verboten und alle feiern trotzdem", "Hanami: cherry blossom picnics; the shogun banned it and everyone celebrates anyway"),
    range: fixed([3, 26], [4, 12]), deco: ["cherry_0", "cherry_1", "plantern_on"], keepsake: "charm.fest.hanami",
  },
  {
    id: "tanabata", world: 3, name: t("Tanabata", "Tanabata"),
    text: t("Tanabata: Wunschzettel hängen an Bambus, das Sternenfest im Juli", "Tanabata: wish slips hang on bamboo, the star festival in July"),
    range: fixed([7, 4], [7, 9]), deco: ["bamboo", "banner", "plantern_on"], keepsake: "charm.fest.tanabata",
  },
  {
    id: "obon", world: 3, name: t("Obon", "Obon"),
    text: t("Obon: Laternen leiten die Ahnen heim, abends wird getanzt", "Obon: lanterns guide the ancestors home, and in the evening there is dancing"),
    range: fixed([8, 12], [8, 17]), deco: ["plantern_on", "lantern_on", "plantern_on"], keepsake: "charm.fest.obon",
  },
];

export const FESTIVAL_BY_ID: Record<string, Festival> = Object.fromEntries(FESTIVALS.map((f) => [f.id, f]));

/** Forced festival for testing (?fest=martini). */
function forced(): string | null {
  try {
    return typeof location !== "undefined" ? new URLSearchParams(location.search).get("fest") : null;
  } catch {
    return null;
  }
}

const md = (m: number, d: number) => m * 100 + d;

/** Festivals running on that day (at most one per world). */
export function activeFestivals(now = new Date()): Festival[] {
  const f = forced();
  if (f && FESTIVAL_BY_ID[f]) return [FESTIVAL_BY_ID[f]];
  const y = now.getFullYear();
  const today = md(now.getMonth() + 1, now.getDate());
  return FESTIVALS.filter((x) => {
    const [a, b] = x.range(y);
    return today >= md(a[0], a[1]) && today <= md(b[0], b[1]);
  });
}

export function festivalIn(world: number, now = new Date()): Festival | null {
  return activeFestivals(now).find((f) => f.world === world) ?? null;
}

/** Next festival from that day on (for the camp: "next up"). */
export function nextFestival(now = new Date()): { f: Festival; start: Date } {
  const y = now.getFullYear();
  let best: { f: Festival; start: Date } | null = null;
  for (const f of FESTIVALS) {
    for (const yy of [y, y + 1]) {
      const [a] = f.range(yy);
      const start = new Date(yy, a[0] - 1, a[1]);
      if (start.getTime() <= now.getTime()) continue;
      if (!best || start < best.start) best = { f, start };
      break;
    }
  }
  return best!;
}

/** Key of one festival in one year: a keepsake can be won once per festival and year. */
export function feastKey(f: Festival, now = new Date()): string {
  return `${f.id}-${now.getFullYear()}`;
}

export function hasKeepsake(p: ProfileData, f: Festival, now = new Date()): boolean {
  return (p.feasts ?? []).includes(feastKey(f, now));
}

/** Books this year's keepsake; false if the hero already has it. */
export function takeKeepsake(p: ProfileData, f: Festival, now = new Date()): boolean {
  if (hasKeepsake(p, f, now)) return false;
  p.feasts = [...(p.feasts ?? []), feastKey(f, now)].slice(-200);
  return true;
}

/** Last day of a running festival as "14.11." / "11/14". */
export function festivalEnd(f: Festival, lang: "de" | "en", now = new Date()): string {
  const [, b] = f.range(now.getFullYear());
  return lang === "de" ? `${b[1]}.${b[0]}.` : `${b[0]}/${b[1]}`;
}

/** Coins found during a festival in its world. */
export const FEAST_TALER = 1.25;
