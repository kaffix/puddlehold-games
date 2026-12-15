// Story state on the profile and the rules for conditions and effects. No DOM: runs in tests.

import type { ProfileData } from "../save/schema";
import { addCurrency, addItem, addXp, attrsOf, makeItem, type XpResult } from "../game/profile";
import { ITEMS } from "../game/content/items";
import { missionPower, RARITY_POWER_BONUS } from "../game/progression";
import { FOLLOWER_BY_ID } from "../game/follower";
import { FACTIONS, TACTICS, type AreaMemory, type Cond, type Effect, type QuestGoal, type StoryState, type T } from "./types";
import { BERUFUNG_BY_ID, COMPANION_BY_ID, QUESTS, START_AREA, STAMPS } from "./act1";

export const REP_MIN = -100;
export const REP_MAX = 100;
export const LOYALTY_MAX = 100;

export function newStory(): StoryState {
  return { v: 1, area: START_AREA, flags: { "q.weg": 1 }, rep: { bauern: 0, kirche: 0, krone: 0, basar: 0 }, stamps: [], areas: {} };
}

/** The profile's story state, created on first use. */
export function storyOf(p: ProfileData): StoryState {
  return (p.story ??= newStory());
}

export function flag(s: StoryState, k: string): number {
  return s.flags[k] ?? 0;
}

export function areaMemory(s: StoryState, area: string): AreaMemory {
  return (s.areas[area] ??= { solved: [], looted: [], defeated: [] });
}

export function check(c: Cond | undefined, p: ProfileData): boolean {
  if (!c) return true;
  const s = storyOf(p);
  if ("flag" in c) {
    const v = flag(s, c.flag);
    return v >= (c.min ?? 1) && (c.max === undefined || v <= c.max);
  }
  if ("attr" in c) return attrsOf(p)[c.attr] >= c.min;
  if ("rep" in c) {
    const v = s.rep[c.rep];
    return v >= (c.min ?? REP_MIN) && v <= (c.max ?? REP_MAX);
  }
  if ("berufung" in c) return (s.berufung ?? null) === c.berufung;
  if ("companion" in c) return (s.companion?.id ?? null) === c.companion;
  if ("taler" in c) return p.currency.taler >= c.taler;
  if ("not" in c) return !check(c.not, p);
  if ("all" in c) return c.all.every((x) => check(x, p));
  return c.any.some((x) => check(x, p));
}

/** Something the player should hear about after an effect (shown as a toast). */
export interface Outcome {
  kind: "good" | "info" | "warn";
  text: T;
}

export interface Applied {
  outcomes: Outcome[];
  xp: XpResult | null;
  /** Water level changes the running world has to show (area, level). */
  pegel: [string, number][];
  recruited: boolean;
  heal: boolean;
  /** Village service to open once the talk ends. */
  open?: "shop" | "smith" | "stash";
}

const tt = (de: string, en: string): T => ({ de, en });

/** Applies effects to the profile. `tier` sets the power of items handed out. */
export function apply(effects: Effect[] | undefined, p: ProfileData, tier: number): Applied {
  const s = storyOf(p);
  const r: Applied = { outcomes: [], xp: null, pegel: [], recruited: false, heal: false };
  for (const e of effects ?? []) {
    if ("set" in e) s.flags[e.set] = e.v ?? 1;
    else if ("add" in e) s.flags[e.add] = flag(s, e.add) + e.v;
    else if ("rep" in e) {
      s.rep[e.rep] = Math.max(REP_MIN, Math.min(REP_MAX, s.rep[e.rep] + e.v));
      r.outcomes.push({ kind: e.v > 0 ? "good" : "warn", text: repText(e.rep, e.v) });
    } else if ("taler" in e) {
      addCurrency(p, e.taler);
      r.outcomes.push({ kind: e.taler > 0 ? "good" : "info", text: e.taler > 0 ? tt(`+${e.taler} Taler`, `+${e.taler} thalers`) : tt(`${e.taler} Taler`, `${e.taler} thalers`) });
    } else if ("xp" in e) {
      r.xp = addXp(p, e.xp);
      r.outcomes.push({ kind: "good", text: tt(`+${e.xp} Erfahrung`, `+${e.xp} experience`) });
    } else if ("item" in e) {
      const def = ITEMS[e.item];
      if (!def) continue;
      const power = Math.max(1, missionPower(tier, 0) + RARITY_POWER_BONUS[e.rarity]);
      addItem(p, makeItem(p, e.item, e.rarity, power, []));
      r.outcomes.push({ kind: "good", text: tt(`Erhalten: ${def.name.de}`, `Received: ${def.name.en}`) });
    } else if ("berufung" in e) {
      const b = BERUFUNG_BY_ID[e.berufung];
      if (!b || s.berufung) continue;
      s.berufung = b.id;
      for (const id of b.items) {
        if (!ITEMS[id]) continue;
        addItem(p, makeItem(p, id, "rare", Math.max(1, missionPower(tier, 0) + RARITY_POWER_BONUS.rare), []));
      }
      r.outcomes.push({ kind: "good", text: tt(`Berufung: ${b.name.de}`, `Calling: ${b.name.en}`) });
    } else if ("recruit" in e) {
      const c = COMPANION_BY_ID[e.recruit];
      if (!c || !FOLLOWER_BY_ID[c.id]) continue;
      s.companion = { id: c.id, loyalty: 50, tactic: "balanced" };
      // Joins as this hero's retainer; a hired one goes home.
      p.follower = { id: c.id };
      r.recruited = true;
      r.outcomes.push({ kind: "good", text: tt(`${c.name.de} begleitet dich`, `${c.name.en} travels with you`) });
    } else if ("loyalty" in e) {
      if (s.companion) s.companion.loyalty = Math.max(0, Math.min(LOYALTY_MAX, s.companion.loyalty + e.loyalty));
    } else if ("stamp" in e) {
      if (!s.stamps.includes(e.stamp) && STAMPS[e.stamp]) {
        s.stamps.push(e.stamp);
        r.outcomes.push({ kind: "good", text: tt(`Stempel im Wanderbuch: ${STAMPS[e.stamp].de}`, `Stamp in the journeyman's book: ${STAMPS[e.stamp].en}`) });
      }
    } else if ("pegel" in e) {
      s.flags[`pegel.${e.pegel}`] = e.v;
      r.pegel.push([e.pegel, e.v]);
    } else if ("heal" in e) r.heal = true;
    else if ("open" in e) r.open = e.open;
  }
  // A companion reacts to decisions it cares about.
  for (const e of effects ?? []) {
    if (!("set" in e) || !s.companion) continue;
    const like = COMPANION_BY_ID[s.companion.id]?.likes[e.set]?.[e.v ?? 1];
    if (!like) continue;
    s.companion.loyalty = Math.max(0, Math.min(LOYALTY_MAX, s.companion.loyalty + like));
    const n = COMPANION_BY_ID[s.companion.id].name;
    r.outcomes.push({ kind: like > 0 ? "good" : "warn", text: like > 0 ? tt(`${n.de} gefällt das`, `${n.en} approves`) : tt(`${n.de} gefällt das nicht`, `${n.en} disapproves`) });
  }
  advanceQuests(p);
  return r;
}

/** Moves quests on whose next step follows from flags alone. True when one moved. */
export function advanceQuests(p: ProfileData): boolean {
  const s = storyOf(p);
  let moved = false;
  for (const q of QUESTS) {
    for (const a of q.auto ?? []) {
      if (flag(s, `q.${q.id}`) === a.from && check(a.if, p)) {
        s.flags[`q.${q.id}`] = a.to;
        moved = true;
      }
    }
  }
  return moved;
}

const FACTION_NAME: Record<string, T> = {
  bauern: tt("Bauern", "Farmers"),
  kirche: tt("Kirche", "Church"),
  krone: tt("Krone", "Crown"),
  basar: tt("Basar", "Bazaar"),
};

export function factionName(f: string): T {
  return FACTION_NAME[f];
}

function repText(f: string, v: number): T {
  const n = FACTION_NAME[f];
  return v > 0 ? tt(`Ruf bei den ${n.de} steigt`, `${n.en} think better of you`) : tt(`Ruf bei den ${n.de} sinkt`, `${n.en} think less of you`);
}

export interface QuestEntry {
  id: string;
  name: T;
  main: boolean;
  text: T;
  done: boolean;
  /** Steps of the current stage that apply now, ticked or open. */
  goals: (QuestGoal & { ok: boolean })[];
}

/** Open and finished quests in the order of the quest book. */
export function questLog(p: ProfileData): QuestEntry[] {
  const s = storyOf(p);
  const out: QuestEntry[] = [];
  for (const q of QUESTS) {
    const v = flag(s, `q.${q.id}`);
    if (v <= 0) continue;
    const stage = [...q.stages].reverse().find((x) => x.v <= v) ?? q.stages[0];
    const done = v >= q.done;
    const goals = done ? [] : (stage.goals ?? []).filter((g) => check(g.if, p)).map((g) => ({ ...g, ok: !!g.done && check(g.done, p) }));
    out.push({ id: q.id, name: q.name, main: q.main, text: stage.text, done, goals });
  }
  return out.sort((a, b) => Number(a.done) - Number(b.done) || Number(b.main) - Number(a.main));
}

/** The line the HUD shows as the current goal. */
export function currentGoal(p: ProfileData): T | null {
  const open = questLog(p).filter((q) => !q.done);
  return open.find((q) => q.main)?.text ?? open[0]?.text ?? null;
}

const FLAG_RE = /^[a-z0-9_.]{1,40}$/;

/** Shape check for a loaded profile's story (save/validate.ts). */
/**
 * Forgets a calling, companion or stamps the game no longer has (renamed or taken out), so the
 * save still loads. Runs on raw save data before the check below.
 */
export function tidyStory(raw: unknown) {
  if (!raw || typeof raw !== "object") return;
  const s = raw as Record<string, unknown>;
  const known = (table: object, id: unknown) => typeof id === "string" && Object.hasOwn(table, id);
  if (s.berufung !== undefined && !known(BERUFUNG_BY_ID, s.berufung)) delete s.berufung;
  const c = s.companion as { id?: unknown } | undefined;
  if (c !== undefined && !(c && typeof c === "object" && known(COMPANION_BY_ID, c.id))) delete s.companion;
  if (Array.isArray(s.stamps)) s.stamps = s.stamps.filter((x) => known(STAMPS, x));
}

export function validStory(raw: unknown): boolean {
  if (raw === undefined) return true;
  if (!raw || typeof raw !== "object") return false;
  const s = raw as StoryState;
  if (s.v !== 1 || typeof s.area !== "string" || s.area.length > 40) return false;
  if (!s.flags || typeof s.flags !== "object" || Object.keys(s.flags).length > 300) return false;
  for (const [k, v] of Object.entries(s.flags)) if (!FLAG_RE.test(k) || !Number.isInteger(v) || Math.abs(v) > 100000) return false;
  if (!s.rep || !FACTIONS.every((f) => Number.isInteger(s.rep[f]) && s.rep[f] >= REP_MIN && s.rep[f] <= REP_MAX)) return false;
  if (s.berufung !== undefined && !BERUFUNG_BY_ID[s.berufung]) return false;
  if (s.companion !== undefined) {
    const c = s.companion;
    if (!c || !COMPANION_BY_ID[c.id] || !Number.isInteger(c.loyalty) || c.loyalty < 0 || c.loyalty > LOYALTY_MAX || !TACTICS.includes(c.tactic)) return false;
  }
  if (!Array.isArray(s.stamps) || s.stamps.length > 20 || !s.stamps.every((x) => STAMPS[x])) return false;
  if (!s.areas || typeof s.areas !== "object" || Object.keys(s.areas).length > 60) return false;
  for (const m of Object.values(s.areas)) {
    for (const k of ["solved", "looted", "defeated"] as const) {
      if (!Array.isArray(m?.[k]) || m[k].length > 400 || !m[k].every((x) => typeof x === "string" && x.length <= 40)) return false;
    }
  }
  return true;
}
