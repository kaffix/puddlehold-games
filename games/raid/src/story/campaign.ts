// Lande unter campaign overview: three realms one after the other, five acts each, every act
// ends with a boss. Acts with an `area` are built; the rest are announced on the campaign page.

import type { ProfileData } from "../save/schema";
import { AREA_RULES } from "./areas";
import { check, flag, storyOf } from "./state";
import type { T } from "./types";

const t = (de: string, en: string): T => ({ de, en });

export interface CampaignAct {
  /** 1..15 across all realms. */
  n: number;
  name: T;
  boss: T;
  /** Enemy sprite for the boss portrait (built acts only). */
  bossSprite?: string;
  /** Story area the act starts in; missing while the act is not built yet. */
  area?: string;
  /** Story flag set when the act's boss falls. */
  done?: string;
}

export interface CampaignRealm {
  id: "mumpitz" | "sultanat" | "shogunat";
  name: T;
  text: T;
  acts: CampaignAct[];
}

export const CAMPAIGN: CampaignRealm[] = [
  {
    id: "mumpitz", name: t("Mumpitz", "Mumpitz"),
    text: t("Das nasse Königreich: Matsch, Mönche und Raubritter. Der Zehntgraf sitzt auf der Großen Schleuse.", "The wet kingdom: mud, monks and robber knights. The Tithe Count sits on the Great Sluice."),
    acts: [
      { n: 1, name: t("Rund um Puddlehold", "Around Puddlehold"), boss: t("Der Schwarze Ritter", "The Black Knight"), bossSprite: "blackKnight", area: "akt1", done: "ritter" },
      { n: 2, name: t("Das Klostertal", "The Cloister Valley"), boss: t("Felsbrocken, der Höhlentroll", "Boulder, the Cave Troll"), bossSprite: "cavetroll", area: "akt2", done: "troll" },
      { n: 3, name: t("Der Raubritterpass", "The Robber Knights' Pass"), boss: t("Barbarossa", "Barbarossa") },
      { n: 4, name: t("Das Moor", "The Moor"), boss: t("Der Ablasshändler", "The Indulgence Seller") },
      { n: 5, name: t("Die Große Schleuse", "The Great Sluice"), boss: t("Der Zehntgraf", "The Tithe Count") },
    ],
  },
  {
    id: "sultanat", name: t("Sultanat", "Sultanate"),
    text: t("Wüste, Hafen und Paläste: wer das Wasser hat, hat die Macht.", "Desert, harbour and palaces: whoever holds the water holds the power."),
    acts: [
      { n: 6, name: t("Der Hafen", "The Harbour"), boss: t("Der Korsar", "The Corsair") },
      { n: 7, name: t("Die Oase", "The Oasis"), boss: t("Das Krokodil", "The Crocodile") },
      { n: 8, name: t("Das Grabmal", "The Tomb"), boss: t("Der Dschinn", "The Djinn") },
      { n: 9, name: t("Die Zisternen", "The Cisterns"), boss: t("Der Lampengeist", "The Lamp Spirit") },
      { n: 10, name: t("Der Palast", "The Palace"), boss: t("Der Großwesir", "The Grand Vizier") },
    ],
  },
  {
    id: "shogunat", name: t("Shogunat", "Shogunate"),
    text: t("Reisfelder, Bambus und Bergburgen am Ende der Welt.", "Rice fields, bamboo and mountain castles at the end of the world."),
    acts: [
      { n: 11, name: t("Die Reisfelder", "The Rice Fields"), boss: t("Der Feuer-Oni", "The Fire Oni") },
      { n: 12, name: t("Der Bambuswald", "The Bamboo Forest"), boss: t("Die Kitsune", "The Kitsune") },
      { n: 13, name: t("Der Bergpass", "The Mountain Pass"), boss: t("Benkei", "Benkei") },
      { n: 14, name: t("Der Mondsee", "The Moon Lake"), boss: t("Der Mond-Oni", "The Moon Oni") },
      { n: 15, name: t("Die Burg des Shoguns", "The Shogun's Castle"), boss: t("Der Schatten-Shogun", "The Shadow Shogun") },
    ],
  },
];

export const CAMPAIGN_ACTS: CampaignAct[] = CAMPAIGN.flatMap((r) => r.acts);

export type ActState = "done" | "now" | "locked" | "soon";

/** done: boss beaten; now: open and not beaten; locked: the way in is still shut; soon: not built yet. */
export function actState(p: ProfileData, a: CampaignAct): ActState {
  const s = storyOf(p);
  if (a.done && flag(s, a.done) > 0) return "done";
  if (!a.area) return "soon";
  const prev = CAMPAIGN_ACTS[a.n - 2];
  // Same rule as the gate into the act (act II: the pass opens once Karl has heard of the Black Knight).
  const way = prev?.area ? AREA_RULES[prev.area]?.gates?.[a.area] : undefined;
  const open = !prev || (!!prev.done && flag(s, prev.done) > 0 && check(way?.if, p));
  return open ? "now" : "locked";
}

/** Realm the hero is in now: the one holding the first act not beaten yet. */
export function currentRealm(p: ProfileData): CampaignRealm {
  const a = CAMPAIGN_ACTS.find((x) => actState(p, x) !== "done") ?? CAMPAIGN_ACTS[CAMPAIGN_ACTS.length - 1];
  return CAMPAIGN.find((r) => r.acts.includes(a))!;
}

export const roman = (n: number) => ["I", "II", "III", "IV", "V"][(n - 1) % 5];
