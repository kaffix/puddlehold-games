// Map table: world tabs and the world's diorama (see diorama.ts).

import { MISSIONS, WORLDS, type WorldId } from "../game/content/missions";
import { dioramaMap, type Pick } from "./diorama";
import { missionUnlocked } from "../game/profile";
import type { ProfileData } from "../save/schema";
import { h } from "./dom";
import { t, tr } from "../i18n";
import { ico } from "./icons";

/** `diff` picks the campaign run shown: done and open markers count wins on that difficulty. */
export function worldMap(p: ProfileData, world: WorldId, selected: string, onPick: Pick, diff = 0): HTMLElement {
  return dioramaMap(p, world, selected, onPick, diff);
}

/** World tabs (Mumpitz, Sultanate, Shogunate) and the map hint. A world not open yet stays locked. */
export function partTabs(p: ProfileData, world: WorldId, onWorld: (n: WorldId) => void): HTMLElement {
  const tabs = WORLDS.map((w) => {
    const open = worldIsOpen(p, w.id);
    return h("button", { class: `btn small ${w.id === world ? "active" : ""}`, disabled: !open, onclick: () => onWorld(w.id) }, open ? tr(w.name) : [ico("lock"), ` ${tr(w.name)}`]);
  });
  return h("div", { class: "row world-tabs" }, ...tabs, h("span", { class: "muted grow", style: "text-align:right" }, t("map_hint")));
}

function worldIsOpen(p: ProfileData, w: WorldId): boolean {
  if (w === 1) return true;
  const first = MISSIONS.find((m) => m.world === w)!;
  for (let d = 0; d <= p.maxDifficulty; d++) if (missionUnlocked(p, first.id, d)) return true;
  return false;
}
