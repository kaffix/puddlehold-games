// Weapon movesets: every weapon type has its own combo chain with distinct reach, timing and
// feedback. The item keeps its base numbers (damage, speed, range, arc, knockback); a strike
// scales them. Weapon type comes from the item id ("weapon.<kind>.<name>").

export type WeaponKind = "sword" | "axe" | "hammer" | "dagger" | "spear" | "scythe" | "fist";
export type RangedKind = "bow" | "shortbow" | "crossbow" | "sling";

/**
 * arc: sweep in front of the hero. thrust: narrow line that hits everything along it.
 * slam: circle on the ground in front. spin: full circle around the hero.
 */
export type StrikeShape = "arc" | "thrust" | "slam" | "spin";

export interface Strike {
  shape: StrikeShape;
  /** Damage multiplier. */
  dmg: number;
  /** Arc in degrees (arc shape); undefined keeps the weapon's arc. */
  arc?: number;
  /** Reach multiplier on the weapon range. */
  reach: number;
  /** Slam: radius of the impact circle in tiles. */
  radius?: number;
  /** Seconds before the blow lands (heavy weapons wind up). */
  windup: number;
  /** Cooldown until the next strike, as a factor of 1 / attack speed. */
  recover: number;
  /** Forward step in tiles when striking. */
  lunge: number;
  /** Knockback multiplier; negative pulls enemies in. */
  knock: number;
  /** Short stun that interrupts normal enemies (bosses take a third). */
  stagger: number;
  /** Screen shake on hit. */
  shake: number;
  /** Sweep direction of the trail: 1 left to right, -1 back. */
  side: 1 | -1;
  sound: string;
  /** Extra crit chance on this strike. */
  crit?: number;
}

export interface Moveset {
  name: { de: string; en: string };
  /** Short description for the item card. */
  desc: { de: string; en: string };
  /** Movement speed while a strike plays (attacks plant the hero briefly). */
  moveMul: number;
  /** Animation speed of the hero sprite. */
  animRate: number;
  strikes: Strike[];
}

const s = (o: Partial<Strike> & Pick<Strike, "shape">): Strike => ({
  dmg: 1, reach: 1, windup: 0, recover: 1, lunge: 0.2, knock: 1, stagger: 0, shake: 0, side: 1, sound: "swing",
  ...o,
});

export const MOVESETS: Record<WeaponKind, Moveset> = {
  sword: {
    name: { de: "Schwert", en: "Sword" },
    desc: { de: "3er-Kombo: Hieb, Rückhand, Ausfallstoß", en: "3-hit combo: slash, backhand, lunge" },
    moveMul: 0.6,
    animRate: 1.1,
    strikes: [
      s({ shape: "arc", recover: 0.8, lunge: 0.3, side: 1 }),
      s({ shape: "arc", recover: 0.8, lunge: 0.3, side: -1 }),
      s({ shape: "thrust", dmg: 1.8, reach: 1.3, recover: 1.45, lunge: 1.1, knock: 2.4, stagger: 0.2, shake: 3, sound: "thrust" }),
    ],
  },
  axe: {
    name: { de: "Axt", en: "Axe" },
    desc: { de: "Wuchtige Hiebe, Finisher spaltet den Boden", en: "Heavy chops, finisher cleaves the ground" },
    moveMul: 0.5,
    animRate: 0.95,
    strikes: [
      s({ shape: "arc", dmg: 1.1, recover: 0.9, lunge: 0.25, shake: 1.5, stagger: 0.1, side: 1, sound: "swing_heavy" }),
      s({ shape: "arc", dmg: 1.1, recover: 0.9, lunge: 0.25, shake: 1.5, stagger: 0.1, side: -1, sound: "swing_heavy" }),
      s({ shape: "slam", dmg: 2.1, reach: 0.75, radius: 1.5, windup: 0.16, recover: 1.55, lunge: 0.5, knock: 2, stagger: 0.35, shake: 6, sound: "slam" }),
    ],
  },
  hammer: {
    name: { de: "Hammer", en: "Hammer" },
    desc: { de: "Langsame Bodenschläge mit Flächenschaden, betäubt", en: "Slow ground slams with area damage, stuns" },
    moveMul: 0.35,
    animRate: 0.75,
    strikes: [
      s({ shape: "slam", dmg: 1, reach: 0.6, radius: 1.7, windup: 0.2, recover: 0.95, lunge: 0.2, knock: 1, stagger: 0.3, shake: 5, sound: "slam" }),
      s({ shape: "slam", dmg: 1.7, reach: 0.65, radius: 2.3, windup: 0.3, recover: 1.35, lunge: 0.35, knock: 1.5, stagger: 0.65, shake: 9, sound: "slam" }),
    ],
  },
  dagger: {
    name: { de: "Dolche", en: "Daggers" },
    desc: { de: "Schneller Stichhagel, Finisher-Wirbel trifft öfter kritisch", en: "Rapid stabs, finishing twirl crits more often" },
    moveMul: 0.85,
    animRate: 1.6,
    strikes: [
      s({ shape: "thrust", reach: 1, recover: 0.9, lunge: 0.15, side: 1 }),
      s({ shape: "thrust", reach: 1, recover: 0.9, lunge: 0.15, side: -1 }),
      s({ shape: "thrust", reach: 1, recover: 0.9, lunge: 0.15, side: 1 }),
      s({ shape: "spin", dmg: 1.7, reach: 1.1, recover: 1.6, lunge: 0.4, knock: 1.2, shake: 1, crit: 0.15, sound: "spin" }),
    ],
  },
  spear: {
    name: { de: "Speer", en: "Spear" },
    desc: { de: "Weite Stöße durchbohren ganze Reihen, Finisher fegt", en: "Long thrusts pierce whole rows, finisher sweeps" },
    moveMul: 0.65,
    animRate: 1,
    strikes: [
      s({ shape: "thrust", recover: 0.85, lunge: 0.35, sound: "thrust" }),
      s({ shape: "thrust", dmg: 1.1, recover: 0.85, lunge: 0.35, sound: "thrust" }),
      s({ shape: "arc", dmg: 1.4, arc: 170, reach: 0.85, recover: 1.4, lunge: 0.1, knock: 2.2, stagger: 0.15, shake: 2, side: -1, sound: "swing_heavy" }),
    ],
  },
  scythe: {
    name: { de: "Sense", en: "Scythe" },
    desc: { de: "Breite Schwünge, Finisher-Kreisel zieht Gegner heran", en: "Wide sweeps, finishing spin pulls enemies in" },
    moveMul: 0.55,
    animRate: 0.95,
    strikes: [
      s({ shape: "arc", recover: 0.9, lunge: 0.15, side: 1 }),
      s({ shape: "arc", recover: 0.9, lunge: 0.15, side: -1 }),
      s({ shape: "spin", dmg: 1.5, reach: 1.05, windup: 0.08, recover: 1.45, lunge: 0, knock: -1.4, stagger: 0.2, shake: 2.5, sound: "spin" }),
    ],
  },
  fist: {
    name: { de: "Fäuste", en: "Fists" },
    desc: { de: "Gerade, Gerade, Aufwärtshaken", en: "Jab, jab, uppercut" },
    moveMul: 0.8,
    animRate: 1.4,
    strikes: [
      s({ shape: "thrust", recover: 0.8, lunge: 0.15 }),
      s({ shape: "thrust", recover: 0.8, lunge: 0.15, side: -1 }),
      s({ shape: "arc", dmg: 1.8, arc: 70, recover: 1.4, lunge: 0.4, knock: 3, stagger: 0.25, shake: 2, sound: "swing_heavy" }),
    ],
  },
};

const KIND_OF: Record<string, WeaponKind> = {
  sword: "sword", axe: "axe", hammer: "hammer", dagger: "dagger", spear: "spear", scythe: "scythe",
};

export function weaponKind(defId: string | undefined): WeaponKind {
  const k = defId?.split(".")[1];
  return (k && KIND_OF[k]) || "fist";
}

export function movesetOf(defId: string | undefined): Moveset {
  return MOVESETS[weaponKind(defId)];
}

/** All ranged weapons fire while held; the kind sets the feel of the shot. */
export function rangedKind(defId: string | undefined): RangedKind {
  if (!defId || defId === "sling") return "sling";
  if (defId.includes(".crossbow.")) return "crossbow";
  if (defId === "ranged.bow.short") return "shortbow";
  return "bow";
}

export const RANGED_DESC: Record<RangedKind, { de: string; en: string }> = {
  bow: { de: "Schießt bei gedrückter Taste, Tempo nach Bogen und Angriffstempo", en: "Fires while held, pace set by the bow and attack speed" },
  shortbow: { de: "Schnellfeuer bei gedrückter Taste", en: "Rapid fire while held" },
  crossbow: { de: "Schwerer Bolzen mit Rückstoß, wirft Gegner zurück", en: "Heavy bolt with recoil, knocks enemies back" },
  sling: { de: "Einfacher Stein", en: "A simple stone" },
};
