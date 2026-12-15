// The hero's chronicle: an enemy book (kills per kind, small lasting bonuses against a kind),
// honorary titles earned by deeds, and a coat of arms (field colour + charge) that the lobby,
// the battle report and the banners show.

import type { ProfileData } from "../save/schema";
import { ENEMIES } from "./content/enemies";
import { MISSIONS, MISSION_BY_ID } from "./content/missions";
import { AREA_RULES } from "../story/areas";

type T = { de: string; en: string };
const t = (de: string, en: string): T => ({ de, en });

// ---------- enemy book ----------

/** Kills of one kind that open the next page: +2 / +4 / +6 % damage against it. */
export const CHRONICLE_TIERS = [25, 100, 500];
/** Bosses fall rarely, so their pages fill sooner. */
export const BOSS_TIERS = [1, 3, 10];
export const TIER_BONUS = [0.02, 0.04, 0.06];

/** Enemy kinds of the book in world order (mirror images and the like left out). */
export const CHRONICLE_ENEMIES: string[] = Object.keys(ENEMIES).filter((id) => !["djinnling", "foximage"].includes(id));

/** Which world a kind belongs to (for the book's chapters). */
export function enemyWorld(id: string): 1 | 2 | 3 {
  const i = Object.keys(ENEMIES).indexOf(id);
  const sultan = Object.keys(ENEMIES).indexOf("raider");
  const shogun = Object.keys(ENEMIES).indexOf("ashigaru");
  if (id === "thief") return 1;
  if (id.startsWith("boss_")) {
    if (["boss_corsair", "boss_croc", "boss_djinn", "boss_vizier", "boss_lamp"].includes(id)) return 2;
    if (["boss_fireoni", "boss_benkei", "boss_kitsune", "boss_shogun", "boss_moononi"].includes(id)) return 3;
    return 1;
  }
  return i >= shogun ? 3 : i >= sultan ? 2 : 1;
}

export function tiersOf(id: string): number[] {
  return id.startsWith("boss_") ? BOSS_TIERS : CHRONICLE_TIERS;
}

export function kills(p: ProfileData, id: string): number {
  return p.chronicle?.[id] ?? 0;
}

/** Pages reached for a kind: 0 = seen only, 1..3 = bonus tiers. */
export function chronicleTier(p: ProfileData, id: string): number {
  const n = kills(p, id);
  return tiersOf(id).filter((x) => n >= x).length;
}

/** Extra damage this hero deals to that kind, from the book. */
export function chronicleBonus(p: ProfileData, id: string): number {
  const tier = chronicleTier(p, id);
  return tier ? TIER_BONUS[tier - 1] : 0;
}

/** Books a kill; returns the new tier when this kill opened one (for a message). */
export function recordKill(p: ProfileData, id: string): number {
  if (!ENEMIES[id] || !CHRONICLE_ENEMIES.includes(id)) return 0;
  p.chronicle ??= {};
  const before = chronicleTier(p, id);
  p.chronicle[id] = Math.min(999_999, (p.chronicle[id] ?? 0) + 1);
  const after = chronicleTier(p, id);
  return after > before ? after : 0;
}

export function chronicleSeen(p: ProfileData): number {
  return CHRONICLE_ENEMIES.filter((id) => kills(p, id) > 0).length;
}

// ---------- titles ----------

export interface TitleDef {
  id: string;
  name: T;
  how: T;
  earned: (p: ProfileData) => boolean;
  /** From the old raid campaign, whose missions are gone: listed only once earned. */
  legacy?: boolean;
}

const done = (p: ProfileData, key: string) => !!p.missions[`mission.${key}`]?.completed;
const worldDone = (p: ProfileData, w: number) => MISSIONS.filter((m) => m.world === w && !m.secret).every((m) => p.missions[m.id]?.completed);
const doneCount = (p: ProfileData) => Object.values(p.missions).filter((m) => m.completed).length;
const tierCount = (p: ProfileData, tier: number) => CHRONICLE_ENEMIES.filter((id) => chronicleTier(p, id) >= tier).length;
const story = (p: ProfileData, flag: string) => (p.story?.flags[flag] ?? 0) > 0;
/** Flags a freed camp sets (story/areas.ts), one per camp. */
const CAMP_FLAGS = [...new Set(Object.values(AREA_RULES).flatMap((r) => Object.values(r.posts ?? {}).flat()).flatMap((e) => ("set" in e ? [e.set] : [])))];

export const TITLES: TitleDef[] = [
  { id: "kornretter", name: t("Kornretter", "Saviour of the Grain"), how: t("Den Kornfresser im Mühlenkeller besiegen", "Defeat the Grain Gobbler in the mill cellar"), earned: (p) => story(p, "rats") },
  { id: "wolfsbann", name: t("Wolfsbann", "Wolfsbane"), how: t("Graupelz, den Leitwolf, besiegen", "Defeat Greycoat, the Pack Leader"), earned: (p) => story(p, "wolves") },
  { id: "liberator", name: t("Befreier von Mumpitz", "Liberator of Mumpitz"), how: t("Den Schwarzen Ritter auf Burg Mumpitz besiegen", "Defeat the Black Knight at Castle Mumpitz"), earned: (p) => story(p, "ritter") || done(p, "keep") },
  { id: "trollbane", name: t("Trollbezwinger", "Troll-Slayer"), how: t("Felsbrocken, den Höhlentroll, besiegen", "Defeat Boulder, the Cave Troll"), earned: (p) => story(p, "troll") },
  { id: "toll", name: t("Schrecken der Raubritter", "Bane of the Robber Knights"), how: t("Das Raubritterlager befreien", "Free the robber knights' camp"), earned: (p) => story(p, "raub") || done(p, "toll_road") },
  { id: "bridge", name: t("Zehntfrei", "Tithe-Free"), how: t("Das Lager der Zehnteintreiber befreien", "Free the tithe collectors' camp"), earned: (p) => story(p, "zehnt") || done(p, "bridge") },
  { id: "camps", name: t("Lagerbrecher", "Camp-Breaker"), how: t("5 Lager befreien", "Free 5 camps"), earned: (p) => CAMP_FLAGS.filter((k) => story(p, k)).length >= 5 },
  { id: "journeyman", name: t("Geselle", "Journeyman"), how: t("3 Stempel im Wanderbuch sammeln", "Collect 3 stamps in your book"), earned: (p) => (p.story?.stamps.length ?? 0) >= 3 },
  { id: "unfallen", name: t("Der nie Gefallene", "The Never Fallen"), how: t("Den Schwarzen Ritter besiegen, ohne je zu fallen", "Defeat the Black Knight without ever falling"), earned: (p) => (story(p, "ritter") || doneCount(p) >= 10) && p.stats.deaths === 0 },
  { id: "ratcatcher", name: t("Rattenfänger", "Rat-Catcher"), how: t("250 Pestratten besiegen", "Defeat 250 plague rats"), earned: (p) => kills(p, "rat") >= 250 },
  { id: "goose", name: t("Gänsebändiger", "Goose Tamer"), how: t("100 wütende Gänse besiegen", "Defeat 100 angry geese"), earned: (p) => kills(p, "goose") >= 100 },
  { id: "thousand", name: t("Tausendschlag", "Thousand-Blows"), how: t("1000 Gegner besiegen", "Defeat 1000 enemies"), earned: (p) => p.stats.kills >= 1000 },
  { id: "chronist", name: t("Chronist", "Chronicler"), how: t("12 Seiten der Gegner-Chronik füllen", "Fill 12 pages of the enemy book"), earned: (p) => chronicleSeen(p) >= 12 },
  { id: "scholar", name: t("Kenner der Feinde", "Scholar of Foes"), how: t("Bei 10 Gegnerarten die zweite Stufe erreichen", "Reach the second tier for 10 kinds"), earned: (p) => tierCount(p, 2) >= 10 },
  { id: "treasure", name: t("Schatzjäger", "Treasure Hunter"), how: t("30 Truhen öffnen", "Open 30 chests"), earned: (p) => p.stats.chests >= 30 },
  { id: "secrets", name: t("Spürnase", "Sharp Nose"), how: t("5 Geheimgänge finden", "Find 5 secret passages"), earned: (p) => p.stats.secrets >= 5 },
  { id: "routs", name: t("Schlachtenlenker", "Battle-Breaker"), how: t("50 Trupps in die Flucht schlagen", "Rout 50 troops"), earned: (p) => (p.routs ?? 0) >= 50 },
  { id: "captain", name: t("Hauptmann", "Captain"), how: t("Einen Gefolgsmann anheuern", "Hire a retainer"), earned: (p) => !!p.follower },
  { id: "reveller", name: t("Festgänger", "Reveller"), how: t("Ein Fest-Andenken sammeln", "Collect a festival keepsake"), earned: (p) => (p.feasts?.length ?? 0) >= 1 },
  { id: "carouser", name: t("Zechbruder", "Carouser"), how: t("Fünf Fest-Andenken sammeln", "Collect five festival keepsakes"), earned: (p) => (p.feasts?.length ?? 0) >= 5 },
  { id: "sandals", name: t("Freund des Sultans", "Friend of the Sultan"), how: t("Den Großwesir stürzen", "Overthrow the Grand Vizier"), earned: (p) => done(p, "palace"), legacy: true },
  { id: "blossom", name: t("Hüter der Kirschblüte", "Keeper of the Blossom"), how: t("Den Schatten-Shogun besiegen", "Defeat the Shadow Shogun"), earned: (p) => done(p, "shogun"), legacy: true },
  { id: "three", name: t("Herr dreier Reiche", "Lord of Three Realms"), how: t("Alle drei Welten befreien", "Free all three realms"), earned: (p) => worldDone(p, 1) && worldDone(p, 2) && worldDone(p, 3), legacy: true },
  { id: "knight", name: t("Ritter", "Knight"), how: t("Den Feldzug „Ritter“ freischalten", "Unlock the Knight campaign"), earned: (p) => p.maxDifficulty >= 1, legacy: true },
  { id: "hero", name: t("Held", "Hero"), how: t("Den Feldzug „Held“ freischalten", "Unlock the Hero campaign"), earned: (p) => p.maxDifficulty >= 2, legacy: true },
  { id: "nightmare", name: t("Albtraum von Mumpitz", "Nightmare of Mumpitz"), how: t("Den Mumpitz-Albtraum freischalten", "Unlock the Mumpitz Nightmare"), earned: (p) => p.maxDifficulty >= 3, legacy: true },
  { id: "trial", name: t("Wochenprüfling", "Weekly Trialist"), how: t("Eine wöchentliche Prüfung bestehen", "Pass a weekly trial"), earned: (p) => (p.weekly?.passed ?? 0) >= 1, legacy: true },
  { id: "trials", name: t("Meister der Prüfungen", "Master of Trials"), how: t("Zehn wöchentliche Prüfungen bestehen", "Pass ten weekly trials"), earned: (p) => (p.weekly?.passed ?? 0) >= 10, legacy: true },
];

export const TITLE_BY_ID: Record<string, TitleDef> = Object.fromEntries(TITLES.map((x) => [x.id, x]));

export function earnedTitles(p: ProfileData): TitleDef[] {
  return TITLES.filter((x) => x.earned(p));
}

/** Titles the chronicle lists: every title the story offers, old campaign ones only once earned. */
export function shownTitles(p: ProfileData): TitleDef[] {
  return TITLES.filter((x) => !x.legacy || x.earned(p));
}

/** The title the hero carries (the chosen one if still earned, else none). */
export function heroTitle(p: ProfileData): TitleDef | null {
  const x = p.title ? TITLE_BY_ID[p.title] : undefined;
  return x && x.earned(p) ? x : null;
}

/** Titles earned that the hero had not seen yet (new ones are announced once). */
export function newTitles(p: ProfileData): TitleDef[] {
  const seen = new Set(p.titlesSeen ?? []);
  const fresh = earnedTitles(p).filter((x) => !seen.has(x.id));
  if (fresh.length) p.titlesSeen = [...seen, ...fresh.map((x) => x.id)];
  return fresh;
}

// ---------- coat of arms ----------

/** Field colours of heraldry (tinctures): gold, silver, red, blue, green, black, purple. */
export const TINCTURES: { col: string; name: T }[] = [
  { col: "#d8a623", name: t("Gold", "Or") },
  { col: "#e8e6df", name: t("Silber", "Argent") },
  { col: "#c4282c", name: t("Rot", "Gules") },
  { col: "#2a5cc8", name: t("Blau", "Azure") },
  { col: "#2f8a3e", name: t("Grün", "Vert") },
  { col: "#2a2523", name: t("Schwarz", "Sable") },
  { col: "#7a3a9a", name: t("Purpur", "Purpure") },
];

/** Heraldic beasts: HerpDerp figures of real animals (sprite group + idle frame). */
export const CHARGES: { id: string; group: string; frame: string; name: T; world: number }[] = [
  { id: "wolf", group: "wolf", frame: "wolf_idle1", name: t("Wolf", "Wolf"), world: 1 },
  { id: "goose", group: "goose", frame: "goose_idle1", name: t("Gans", "Goose"), world: 1 },
  { id: "rat", group: "rat", frame: "rat_idle1", name: t("Ratte", "Rat"), world: 1 },
  { id: "pig", group: "pig", frame: "pig_idle1", name: t("Eber", "Boar"), world: 1 },
  { id: "sheep", group: "sheep", frame: "sheep_idle1", name: t("Widder", "Ram"), world: 1 },
  { id: "camel", group: "camel", frame: "camel_idle1", name: t("Kamel", "Camel"), world: 2 },
  { id: "scorpion", group: "scorpion", frame: "scorpion_idle1", name: t("Skorpion", "Scorpion"), world: 2 },
  { id: "croc", group: "croc", frame: "croc_idle1", name: t("Krokodil", "Crocodile"), world: 2 },
  { id: "snake", group: "snake", frame: "snake_idle1", name: t("Schlange", "Serpent"), world: 2 },
];

export interface Crest {
  field: number;
  charge: string;
}

export const DEFAULT_CREST: Crest = { field: 3, charge: "wolf" };

export function crestOf(p: ProfileData): Crest {
  const c = p.crest;
  if (!c || !TINCTURES[c.field] || !CHARGES.some((x) => x.id === c.charge)) return DEFAULT_CREST;
  return c;
}

/** Serialised for the lobby: "field.charge". */
export function crestCode(c: Crest): string {
  return `${c.field}.${c.charge}`;
}

export function parseCrest(s: unknown): Crest | null {
  if (typeof s !== "string") return null;
  const m = s.match(/^(\d)\.([a-z]+)$/);
  if (!m || !TINCTURES[+m[1]] || !CHARGES.some((x) => x.id === m[2])) return null;
  return { field: +m[1], charge: m[2] };
}

export function missionWorld(id: string): number {
  return MISSION_BY_ID[id]?.world ?? 1;
}
