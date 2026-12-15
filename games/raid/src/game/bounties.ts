// Daily bounties (like Diablo 3, kept small): three orders on the map table each day, picked
// from the missions the player can already play. The day is the seed, so no server is needed.
// Each finished bounty pays out a chest with an epic item.

import type { ProfileData } from "../save/schema";
import { MISSIONS, MISSION_BY_ID, type MissionDef } from "./content/missions";
import { rivalOf } from "./content/rivals";
import { missionUnlocked } from "./profile";
import { mulberry32 } from "./rng";

export type BountyTask = "clear" | "rival" | "no_death";
export interface Bounty {
  mission: MissionDef;
  difficulty: number;
  task: BountyTask;
}

export const BOUNTIES_PER_DAY = 3;

/** Local calendar day, e.g. "2026-11-02". */
export function dayKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Today's three bounties for this hero (fewer while the campaign has only just begun). */
export function dailyBounties(p: ProfileData, day = dayKey()): Bounty[] {
  const pool: { m: MissionDef; d: number }[] = [];
  for (const m of MISSIONS) {
    let best = -1;
    for (let d = p.maxDifficulty; d >= 0; d--) if (missionUnlocked(p, m.id, d)) { best = d; break; }
    if (best >= 0) pool.push({ m, d: best });
  }
  const rng = mulberry32(hash(`${day}:${p.profileId}`));
  const out: Bounty[] = [];
  const tasks: BountyTask[] = ["clear", "rival", "no_death"];
  while (out.length < BOUNTIES_PER_DAY && pool.length) {
    const { m, d } = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    out.push({ mission: m, difficulty: d, task: tasks[out.length] });
  }
  return out;
}

export function bountyText(b: Bounty, lang: "de" | "en"): string {
  const name = b.mission.name[lang];
  switch (b.task) {
    case "rival":
      return lang === "de" ? `${rivalOf(b.mission).name} in „${name}“ erledigen` : `Defeat ${rivalOf(b.mission).name} in "${name}"`;
    case "no_death":
      return lang === "de" ? `„${name}“ ohne Niederlage schaffen` : `Clear "${name}" without a defeat`;
    default:
      return lang === "de" ? `„${name}“ abschließen` : `Clear "${name}"`;
  }
}

/** Which of today's bounties are done. */
export function bountiesDone(p: ProfileData, day = dayKey()): number[] {
  return p.bounties?.day === day ? p.bounties.done : [];
}

/** Books the bounties a won mission fulfils; returns their indexes (each pays a chest). */
export function completeBounties(p: ProfileData, missionId: string, difficulty: number, sideGoals: string[], day = dayKey()): number[] {
  if (!MISSION_BY_ID[missionId]) return [];
  if (p.bounties?.day !== day) p.bounties = { day, done: [] };
  const got: number[] = [];
  dailyBounties(p, day).forEach((b, i) => {
    if (p.bounties!.done.includes(i) || b.mission.id !== missionId || difficulty < b.difficulty) return;
    if (b.task === "rival" && !sideGoals.includes("rival")) return;
    if (b.task === "no_death" && !sideGoals.includes("no_death")) return;
    p.bounties!.done.push(i);
    got.push(i);
  });
  return got;
}
