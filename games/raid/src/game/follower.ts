// Retainers (like Diablo 2's hirelings): one hired companion per hero, picked from the realms the
// hero has reached. It walks with the hero, fights, gets back up at the next banner, levels with
// the hero, and carries one weapon and one chest piece from the bag.

import type { ItemInstance, ProfileData } from "../save/schema";
import { ITEMS, type ArmorDef, type MeleeDef, type RangedDef } from "./content/items";
import { statMultiplier } from "./progression";
import { missionUnlocked } from "./profile";
import { storyRealm } from "./content/missions";

type T = { de: string; en: string };
const t = (de: string, en: string): T => ({ de, en });

export interface FollowerDef {
  id: string;
  world: 1 | 2 | 3;
  name: T;
  /** Who they are, one line. */
  about: T;
  /** HerpDerp figure (sprite group of the same name). */
  sprite: string;
  ranged: boolean;
  hp: number;
  dmg: number;
  speed: number;
  /** Hire price in thalers (per hero level). */
  price: number;
  /** Mission the realm opens with (the hero must have reached it). */
  needs: string;
  /** Story companion (Lande unter): joins through a conversation, never for hire. */
  story?: boolean;
  /** Heals its hero for this much (times the level factor) instead of attacking when the hero is hurt. */
  heals?: number;
}

export const FOLLOWERS: FollowerDef[] = [
  {
    id: "landsknecht", world: 1, name: t("Landsknecht Kunz", "Landsknecht Kunz"), sprite: "landsknecht", ranged: false,
    about: t("Zweihänder, Pluderhose, kein Heimweh. Hält vorne die Stellung.", "Two-hander, puffed breeches, no homesickness. Holds the front."),
    hp: 120, dmg: 9, speed: 4.6, price: 40, needs: "mission.puddle_fields",
  },
  {
    id: "poacher", world: 1, name: t("Wilderer Hans", "Hans the Poacher"), sprite: "poacher", ranged: true,
    about: t("Trifft jeden Hirsch und jeden Vogt. Bleibt lieber hinten.", "Hits every stag and every reeve. Prefers to stay back."),
    hp: 80, dmg: 7, speed: 4.6, price: 40, needs: "mission.puddle_fields",
  },
  {
    id: "janissary", world: 2, name: t("Janitschar Murad", "Murad the Janissary"), sprite: "palaceguard", ranged: false,
    about: t("Ehemals Leibwache des Sultans. Jetzt deine, gegen Sold und Kaffee.", "Once the Sultan's guard. Now yours, for pay and coffee."),
    hp: 150, dmg: 10, speed: 4.4, price: 60, needs: "mission.oasis",
  },
  {
    id: "knifer", world: 2, name: t("Messerwerfer Selim", "Selim the Knife Thrower"), sprite: "knifer", ranged: true,
    about: t("Hat auf dem Basar geübt. Die Äpfel waren weniger flink.", "Practised at the bazaar. The apples were slower."),
    hp: 90, dmg: 8, speed: 4.8, price: 60, needs: "mission.oasis",
  },
  {
    id: "ronin", world: 3, name: t("Rōnin Jūbei", "Jūbei the Rōnin"), sprite: "samurai", ranged: false,
    about: t("Ein Samurai ohne Herrn. Jetzt hat er einen: dich.", "A samurai without a lord. Now he has one: you."),
    hp: 160, dmg: 12, speed: 4.6, price: 80, needs: "mission.rice",
  },
  {
    id: "yumi", world: 3, name: t("Bogenschützin Tomoe", "Tomoe the Archer"), sprite: "yumi", ranged: true,
    about: t("Ihr Bogen ist länger als sie. Ihr Gedächtnis für Beleidigungen auch.", "Her bow is longer than she is. So is her memory for insults."),
    hp: 95, dmg: 9, speed: 4.8, price: 80, needs: "mission.rice",
  },
  {
    id: "hildegard", world: 1, name: t("Hildegard", "Hildegard"), sprite: "hildegard", ranged: false, story: true, heals: 14,
    about: t("Kräuterfrau aus dem Wilderwald. Bleibt hinten, flickt dich und hat zu allem eine Meinung.", "Herbalist from the Wilderwald. Stays back, patches you up and has an opinion on everything."),
    hp: 90, dmg: 6, speed: 4.6, price: 0, needs: "mission.puddle_fields",
  },
];

export const FOLLOWER_BY_ID: Record<string, FollowerDef> = Object.fromEntries(FOLLOWERS.map((f) => [f.id, f]));

/** Whether a hero may hire this retainer: its realm reached, in the story or the old campaign. */
export function canHire(p: ProfileData, f: FollowerDef): boolean {
  if (f.story) return p.story?.companion?.id === f.id;
  return f.world <= storyRealm(p.story) || missionUnlocked(p, f.needs, 0);
}

export function hirePrice(p: ProfileData, f: FollowerDef): number {
  return f.story ? 0 : f.price * p.level;
}

export function followerItems(p: ProfileData): { weapon?: ItemInstance; armor?: ItemInstance } {
  const f = p.follower;
  if (!f) return {};
  const find = (uid?: string) => (uid ? p.inventory.find((i) => i.uid === uid) ?? p.stash?.find((i) => i.uid === uid) : undefined);
  const weapon = find(f.weapon);
  const armor = find(f.armor);
  const def = FOLLOWER_BY_ID[f.id];
  return {
    weapon: weapon && def && ITEMS[weapon.def]?.slot === (def.ranged ? "ranged" : "melee") ? weapon : undefined,
    armor: armor && ITEMS[armor.def]?.slot === "armor" ? armor : undefined,
  };
}

/** Uids the retainer carries (the hero cannot wear or sell them meanwhile). */
export function followerUids(p: ProfileData): Set<string> {
  const it = followerItems(p);
  return new Set([it.weapon?.uid, it.armor?.uid].filter((x): x is string => !!x));
}

export interface FollowerStats {
  hp: number;
  dmg: number;
  /** Damage reduction from the chest piece. */
  reduction: number;
}

/** Strength of the retainer: grows with the hero's level and the items it carries. */
export function followerStats(p: ProfileData): FollowerStats | null {
  const def = p.follower && FOLLOWER_BY_ID[p.follower.id];
  if (!def) return null;
  const lvl = 1 + (p.level - 1) * 0.06;
  const { weapon, armor } = followerItems(p);
  let dmg = def.dmg * lvl;
  if (weapon) {
    const w = ITEMS[weapon.def] as MeleeDef | RangedDef;
    dmg = Math.max(dmg, w.damage * statMultiplier(weapon.power) * 0.9);
  }
  let hp = def.hp * lvl;
  let reduction = 0.05;
  if (armor) {
    const a = ITEMS[armor.def] as ArmorDef;
    hp += a.health * statMultiplier(armor.power);
    reduction = Math.min(0.5, a.reduction + 0.05);
  }
  return { hp: Math.round(hp), dmg, reduction };
}

/** Seconds until a fallen retainer gets back up (or at the next banner, whichever comes first). */
export const FOLLOWER_REVIVE = 25;
