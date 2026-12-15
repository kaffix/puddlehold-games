// Where a quest goal lies from the hero: a spot on the current map (or the gate towards it),
// an arrow as seen on the isometric screen and a compass word as on the map (Tab), where north
// is up, the same way the quest texts give directions.

import type { MapDef } from "../engine/map";
import { STORY_MAPS } from "../maps/story";
import type { QuestTarget, T } from "./types";
import { START_AREA } from "./act1";

/** `via`: the spot is only the gate towards that area; the goal lies beyond it. */
export type Spot = { x: number; y: number; via?: string };

const areaOf = (def: MapDef) => def.id.slice(6);
const BY_AREA: Record<string, MapDef> = Object.fromEntries(STORY_MAPS.map((d) => [areaOf(d), d]));

/** First area on the way from `from` to `to` through the gates (breadth first), or null. */
export function nextArea(from: string, to: string): string | null {
  if (from === to) return null;
  const back: Record<string, string> = { [from]: "" };
  const queue = [from];
  while (queue.length) {
    const a = queue.shift()!;
    for (const g of BY_AREA[a]?.gates ?? []) {
      if (g.to in back) continue;
      back[g.to] = a;
      if (g.to === to) {
        let step = to;
        while (back[step] !== from) step = back[step];
        return step;
      }
      queue.push(g.to);
    }
  }
  return null;
}

/** The area whose map holds person `npc` (START_AREA when none does). */
function npcArea(npc: string): string {
  const d = STORY_MAPS.find((m) => m.npcs?.some((n) => n.id === npc));
  return d ? areaOf(d) : START_AREA;
}

/** The goal's spot on this map; "here" for a goal that is this whole area; else the gate that leads on. */
export function goalSpot(def: MapDef, area: string, at: QuestTarget): Spot | "here" | null {
  const whole = !("post" in at) && "area" in at;
  const target = "post" in at ? (at.area ?? START_AREA) : "area" in at ? at.area : "gate" in at ? area : npcArea(at.npc);
  if (target !== area) {
    const next = nextArea(area, target);
    const g = next ? def.gates?.find((x) => x.to === next) : null;
    // A goal that is a whole area is reached at its own gate; anything else lies beyond it.
    return g && next ? { x: g.x + 0.5, y: g.y + 0.5, ...(whole && next === target ? {} : { via: next }) } : null;
  }
  if (whole) return "here";
  if ("gate" in at) {
    const g = def.gates?.find((x) => x.to === at.gate);
    return g ? { x: g.x + 0.5, y: g.y + 0.5 } : null;
  }
  if ("post" in at) {
    const p = def.posts?.[at.post];
    return p ? { x: p.x + 0.5, y: p.y + 0.5 } : null;
  }
  const n = def.npcs?.find((x) => x.id === at.npc);
  return n ? { x: n.x + 0.5, y: n.y + 0.5 } : null;
}

const ARROWS = ["→", "↗", "↑", "↖", "←", "↙", "↓", "↘"];
const WORDS: T[] = [
  { de: "Osten", en: "east" },
  { de: "Nordosten", en: "northeast" },
  { de: "Norden", en: "north" },
  { de: "Nordwesten", en: "northwest" },
  { de: "Westen", en: "west" },
  { de: "Südwesten", en: "southwest" },
  { de: "Süden", en: "south" },
  { de: "Südosten", en: "southeast" },
];

/** Eighth of the circle, counter-clockwise from east. */
const octant = (a: number) => ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;

/** Steps from (x, y) to the spot: the arrow points the way on screen, the word names it as on the map. */
export function heading(from: Spot, to: Spot): { arrow: string; dir: T; steps: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const screen = Math.atan2(-(dx + dy) / 2, dx - dy);
  const map = Math.atan2(-dy, dx);
  return { arrow: ARROWS[octant(screen)], dir: WORDS[octant(map)], steps: Math.round(Math.hypot(dx, dy)) };
}
