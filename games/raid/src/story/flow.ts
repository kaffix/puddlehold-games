// Glue between the story state and a running area: who stands there, what the world starts
// with, and what to remember when the party leaves. No DOM.

import type { MissionState, ProfileData } from "../save/schema";
import type { World } from "../engine/world";
import { tr } from "../i18n";
import { MEETING_AREA, NPC_BY_ID, START_AREA, isShrine } from "./act1";
import { AREA_RULES } from "./areas";
import { areaMemory, check, flag, storyOf } from "./state";
import type { Effect } from "./types";

/** Lives of a hero in a story area: never runs out, a fallen hero gets up at the last banner. */
export const STORY_LIVES = 9;

/**
 * Where the story goes on from the camp: where the hero left off, else the village (the start
 * and the meeting place). Areas of older builds fall back to the village too.
 */
export function entryArea(p: ProfileData, known: (area: string) => boolean): string {
  const area = p.story?.area ?? START_AREA;
  return known(area) ? area : MEETING_AREA;
}

/** People standing in an area for this profile. */
export function presentNpcs(p: ProfileData, area: string, ids: string[]): { id: string; sprite: string; name: string }[] {
  const rules = AREA_RULES[area]?.npcs ?? {};
  return ids
    .filter((id) => NPC_BY_ID[id] && !isShrine(id) && check(rules[id], p))
    .map((id) => ({ id, sprite: NPC_BY_ID[id].sprite, name: tr(NPC_BY_ID[id].name) }));
}

/** Wires that are on at the area's current water level. */
export function pegelWires(p: ProfileData, area: string): number[] {
  const levels = AREA_RULES[area]?.pegel;
  if (!levels) return [];
  return levels[flag(storyOf(p), `pegel.${area}`)] ?? [];
}

/** Wires the water level switches; the story flag decides them, not what the area remembers. */
function pegelControlled(area: string): Set<number> {
  return new Set(Object.values(AREA_RULES[area]?.pegel ?? {}).flat());
}

/** What the area's world starts with: chests opened, bosses beaten, posts freed, water level. */
export function storyResume(p: ProfileData, area: string, missionId: string, hp: number, arrows: number): MissionState {
  const mem = areaMemory(storyOf(p), area);
  // Gates opened by levers and pressure plates stay open; a closed gate behind a pulled lever
  // or in front of the way back from a cave would lock the hero out (or in) for good.
  const pegel = pegelControlled(area);
  const solved = mem.solved.filter((k) => !(k.startsWith("wire:") && pegel.has(+k.slice(5))));
  for (const i of pegelWires(p, area)) solved.push(`wire:${i}`);
  return { missionId, difficulty: 0, checkpoint: 0, solved, looted: [...mem.looted], defeated: [...mem.defeated], hp: Math.round(hp), lives: STORY_LIVES, arrows: Math.max(0, Math.min(999, Math.round(arrows))) };
}

/** What freeing camp `i` of an area brings a hero, or null once they have it. */
export function postEffects(p: ProfileData, area: string, i: number): Effect[] | null {
  const e = AREA_RULES[area]?.posts?.[i];
  if (!e || e.every((x) => "set" in x && flag(storyOf(p), x.set) > 0)) return null;
  return e;
}

/**
 * Co-op guest: the host took an answer that changes the land (who gets the water). The guest's
 * hero was there, so their story takes the same turn: flags, standing and water level, not the
 * rewards. The answer is looked up in this game's own dialogues, so a host can only send what
 * exists. Null when there is nothing to take over or the hero already decided it in their own game.
 */
export function sharedDecision(p: ProfileData, npcId: string, nodeId: string, i: number): Effect[] | null {
  // Names come from the network: own keys only, so "__proto__" and friends find nothing.
  const npc = Object.hasOwn(NPC_BY_ID, npcId) ? NPC_BY_ID[npcId] : undefined;
  const node = npc && Object.hasOwn(npc.dialogue.nodes, nodeId) ? npc.dialogue.nodes[nodeId] : undefined;
  const c = Number.isInteger(i) ? node?.choices?.[i] : undefined;
  if (!c?.effects?.some((e) => "pegel" in e)) return null;
  const s = storyOf(p);
  if (c.effects.some((e) => "set" in e && flag(s, e.set) > 0)) return null;
  return c.effects.filter((e) => "set" in e || "rep" in e || "pegel" in e);
}

/** Keeps what happened in the area (host or solo only). */
export function rememberArea(p: ProfileData, area: string, w: World) {
  const mem = areaMemory(storyOf(p), area);
  const cap = (xs: Iterable<string>) => [...xs].filter((x) => x.length <= 40).slice(-400);
  mem.solved = cap(w.solved);
  mem.looted = cap(w.looted);
  mem.defeated = cap(w.defeated);
}
