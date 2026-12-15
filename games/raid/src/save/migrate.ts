// Schema migrations. Each step turns version n into n+1 and runs in order on load.
// Unknown fields are kept, so a save written by a newer build loses nothing when an
// older build opens it before it was updated.

import { CURRENT_SCHEMA } from "./schema";
import { LEGACY_MISSIONS, MISSIONS } from "../game/content/missions";
import { totalSkillPoints } from "../game/progression";

export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] upgrades schema n to n+1. Add a step here whenever CURRENT_SCHEMA grows. */
export const MIGRATIONS: Record<number, Migration> = {
  // 1 -> 2: twenty short missions became ten long ones.
  1: (d) => {
    type Prog = { completed: boolean; bestDifficulty: number; sideGoals: string[] };
    const old = (d.missions ?? {}) as Record<string, Prog>;
    const merged: Record<string, Prog> = {};
    // A long mission counts as done once its last old part was done; order stays intact.
    for (const [oldKey, newKey] of Object.entries(LEGACY_MISSIONS)) {
      const m = old[`mission.${oldKey}`];
      const id = `mission.${newKey}`;
      if (m?.completed) merged[id] = { completed: true, bestDifficulty: m.bestDifficulty, sideGoals: m.sideGoals ?? [] };
      else delete merged[id];
    }
    // Unlocks run in a chain, so keep only the unbroken run from the first mission.
    let gap = false;
    for (const m of MISSIONS.filter((x) => x.world === 1)) {
      if (gap) delete merged[m.id];
      else if (!merged[m.id]) gap = true;
    }
    const flags = ((d.campaignFlags ?? []) as string[]).filter((f) => !f.startsWith("done."));
    for (const id of Object.keys(merged)) flags.push(`done.${id.slice("mission.".length)}`);
    // Checkpoints of the old maps mean nothing on the new ones.
    return { ...d, missions: merged, campaignFlags: flags, missionState: null };
  },
  // 2 -> 3: three spell slots became five.
  2: (d) => {
    const lo = Array.isArray(d.loadout) ? (d.loadout as unknown[]) : [];
    return { ...d, loadout: [0, 1, 2, 3, 4].map((i) => (typeof lo[i] === "string" ? lo[i] : null)) };
  },
  // 3 -> 4: 144 spells became five class trees. Every hero gets all points back once and the
  // camp shows a note about it (flag "notice:spellbook").
  3: (d) => {
    const level = typeof d.level === "number" && Number.isInteger(d.level) && d.level >= 1 ? d.level : 1;
    const flags = Array.isArray(d.campaignFlags) ? (d.campaignFlags as unknown[]).filter((f) => f !== SPELLBOOK_NOTICE) : [];
    return { ...d, skills: {}, spellMods: {}, skillPoints: totalSkillPoints(level), loadout: [null, null, null, null, null], campaignFlags: [...flags, SPELLBOOK_NOTICE] };
  },
  // 4 -> 5: ten equipment places, attribute points, the hero's chest compartment.
  4: (d) => {
    const eq = (d.equipped ?? {}) as Record<string, unknown>;
    const id = (v: unknown) => (typeof v === "string" ? v : null);
    const flags = Array.isArray(d.campaignFlags) ? (d.campaignFlags as unknown[]).filter((f) => f !== ATTR_NOTICE) : [];
    return {
      ...d,
      equipped: { melee: id(eq.melee), ranged: id(eq.ranged), armor: id(eq.armor), head: null, hands: null, belt: null, feet: null, amulet: null, ring1: null, ring2: null },
      attrs: { str: 0, dex: 0, vit: 0, spi: 0 },
      stash: [],
      campaignFlags: [...flags, ATTR_NOTICE],
    };
  },
};

/** Campaign flag: show once that attribute points and the new inventory arrived. */
export const ATTR_NOTICE = "notice:attrs";

/** Campaign flag: show once that the spellbook was rebound into class trees. */
export const SPELLBOOK_NOTICE = "notice:spellbook";

export class MigrationError extends Error {}

export function migrate(
  data: unknown,
  fromVersion: number,
  steps: Record<number, Migration> = MIGRATIONS,
  target = CURRENT_SCHEMA,
): Record<string, unknown> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new MigrationError("save payload is not an object");
  }
  if (fromVersion > target) {
    throw new MigrationError(`save schema ${fromVersion} is newer than this build (${target})`);
  }
  let cur = structuredClone(data) as Record<string, unknown>;
  for (let v = fromVersion; v < target; v++) {
    const step = steps[v];
    if (!step) throw new MigrationError(`no migration from schema ${v}`);
    cur = step(cur);
  }
  return cur;
}
