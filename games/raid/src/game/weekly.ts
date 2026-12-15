// The weekly trial: every hero gets the same mission and the same two hardships for a whole week
// (the week number is the seed, so no server is needed). Passing it pays a legendary-or-epic
// chest once per week; the best time of the week shows in the lobby.

import type { ProfileData } from "../save/schema";
import { MISSIONS, type MissionDef } from "./content/missions";
import { missionUnlocked } from "./profile";
import { mulberry32 } from "./rng";

type T = { de: string; en: string };
const t = (de: string, en: string): T => ({ de, en });

export type Hardship = "swift" | "elites" | "glass" | "night" | "fog" | "nopotion" | "tough";

export const HARDSHIPS: Record<Hardship, { name: T; desc: T }> = {
  swift: { name: t("Eilmarsch", "Forced March"), desc: t("Gegner laufen und schlagen 30 % schneller", "Enemies move and strike 30% faster") },
  elites: { name: t("Hauptleute überall", "Captains Everywhere"), desc: t("Viermal so viele verzauberte Elite-Gegner", "Four times as many enchanted elites") },
  glass: { name: t("Glaskanone", "Glass Cannon"), desc: t("Du machst 30 % mehr Schaden und nimmst 50 % mehr", "You deal 30% more damage and take 50% more") },
  night: { name: t("Neumond", "New Moon"), desc: t("Die ganze Mission ist Nacht", "The whole mission is night") },
  fog: { name: t("Nebelschwaden", "Fog Banks"), desc: t("Dichter Nebel über allem", "Thick fog over everything") },
  nopotion: { name: t("Fastenzeit", "Lent"), desc: t("Kein Heiltrank in dieser Mission", "No potion in this mission") },
  tough: { name: t("Gepanzerte Truppen", "Armoured Troops"), desc: t("Gegner haben 40 % mehr Leben", "Enemies have 40% more health") },
};
export const HARDSHIP_LIST = Object.keys(HARDSHIPS) as Hardship[];

/** ISO week of a date, e.g. "2026-W45". */
export function weekKey(now = new Date()): string {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, "0")}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface Trial {
  week: string;
  /** Index into the world's missions; the same for everyone that week. */
  mission: MissionDef;
  hardships: Hardship[];
}

/**
 * This week's trial for this hero. The pick is the same for every player (week seed); a hero
 * who has not opened that mission yet gets the same slot in the furthest world it has opened.
 */
export function weeklyTrial(p: ProfileData, now = new Date()): Trial | null {
  const week = weekKey(now);
  const rng = mulberry32(hash(week));
  const slot = Math.floor(rng() * 10);
  const a = Math.floor(rng() * HARDSHIP_LIST.length);
  let b = Math.floor(rng() * (HARDSHIP_LIST.length - 1));
  if (b >= a) b++;
  const hardships = [HARDSHIP_LIST[a], HARDSHIP_LIST[b]];
  for (const w of [3, 2, 1]) {
    const list = MISSIONS.filter((m) => m.world === w && !m.secret);
    // That slot, or the furthest open mission of the world before it.
    for (let i = slot; i >= 0; i--) {
      if (missionUnlocked(p, list[i].id, 0)) return { week, mission: list[i], hardships };
    }
  }
  return null;
}

export function weeklyState(p: ProfileData, now = new Date()) {
  const week = weekKey(now);
  const w = p.weekly?.week === week ? p.weekly : null;
  return { best: w?.best, done: !!w?.done, passed: p.weekly?.passed ?? 0 };
}

/** Books a passed trial; true the first time this week (pays the chest). */
export function passTrial(p: ProfileData, time: number, now = new Date()): boolean {
  const week = weekKey(now);
  const prev = p.weekly?.week === week ? p.weekly : null;
  const first = !prev?.done;
  p.weekly = {
    week,
    best: Math.round(Math.min(prev?.best ?? Infinity, time)),
    done: true,
    passed: (p.weekly?.passed ?? 0) + (first ? 1 : 0),
  };
  return first;
}
