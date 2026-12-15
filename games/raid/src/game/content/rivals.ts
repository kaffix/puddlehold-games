// Named ringleaders: the side quest of every mission. Humans only (house rule), with names
// in the sarcastic feudal tone of the game. One per mission, picked by its place in the world.

import type { Affix } from "./enemies";
import { MISSIONS, type MissionDef } from "./missions";

/** Kept in the mission's solved list once the ringleader is down (survives a checkpoint resume). */
export const RIVAL_KEY = "rival";

const NAMES: Record<number, string[]> = {
  1: [
    "Steuereintreiber Gierschlund", "Hauptmann Großmaul", "Vogtneffe Faulpelz", "Zöllner Habenichts", "Raubritter Rostbart",
    "Torwächter Schlüsselklau", "Stallmeister Mistgabel", "Kerkerknecht Ohnegnade", "Bruder Ablassgier", "Rittmeister Hosenflattern",
  ],
  2: [
    "Steuerpächter Goldzahn", "Karawanenschreck Sandbart", "Windmacher Großtuer", "Grabräuber Zittrighand", "Hafenzöllner Schiefnase",
    "Basarschreier Feilschnix", "Zisternenvogt Trockenfuß", "Gartenvogt Dornbusch", "Sterndeuterlehrling Wolkenschau", "Palastkoch Versalzen",
    "Schatzwächter Kleingeld",
  ],
  3: [
    "Reisvogt Leerschale", "Ronin Ohnelohn", "Glockenwart Taubohr", "Schmiedegeselle Lauwarm", "Samurai Schnarchnase",
    "Laternenwart Funzel", "Maskenschnitzer Doppelgesicht", "Minenvogt Goldgier", "Mauerhauptmann Bröckelstein", "Daimyoneffe Nichtsnutz",
    "Sumolehrling Hungerhaken",
  ],
};

const AFFIX_CYCLE: Affix[] = ["brutal", "armored", "leader", "frenzied", "shielded", "stubborn", "poisoner", "swift", "arsonist", "armored", "leader"];

export function rivalOf(m: MissionDef): { name: string; affix: Affix } {
  const inWorld = MISSIONS.filter((x) => x.world === m.world);
  const i = Math.max(0, inWorld.indexOf(m));
  const names = NAMES[m.world] ?? NAMES[1];
  return { name: names[i % names.length], affix: AFFIX_CYCLE[i % AFFIX_CYCLE.length] };
}
