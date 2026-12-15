// Save data model. Content (items, spells, missions) is referenced by stable text ids only.

export const CURRENT_SCHEMA = 5;

export type Rarity = "common" | "rare" | "epic" | "relic";

export interface Enchant {
  id: string;
  level: number; // 1..3
}

export interface ItemInstance {
  uid: string;
  def: string; // e.g. "weapon.sword.short"
  rarity: Rarity;
  power: number; // item power
  enchants: Enchant[];
  /** How often the smith reforged it to a newer mission's power (+1, +2 …). Missing = 0. */
  forge?: number;
}

export interface MissionProgress {
  completed: boolean;
  bestDifficulty: number; // 0 = squire … 3 = nightmare
  sideGoals: string[];
}

export interface MissionState {
  missionId: string;
  difficulty: number;
  checkpoint: number;
  solved: string[]; // solved puzzles, opened gates
  looted: string[]; // opened chests
  defeated: string[]; // bosses/elites with a fixed id
  hp: number;
  lives: number;
  arrows: number;
  /** Explored parts of the mission map, base64 bits (World.fogString). */
  fog?: string;
}

export interface ProfileData {
  profileId: string;
  name: string;
  look: string; // hero figure (HerpDerp sprite group)
  createdAt: number;
  playtimeSec: number;
  level: number;
  xp: number;
  skillPoints: number; // unspent
  skills: Record<string, number>; // spell id -> rank 1..5
  /** Chosen rank-5 variant per spell (0 or 1), see spellmods.ts. */
  spellMods?: Record<string, number>;
  /** Daily bounties finished today (indexes into dailyBounties of that day). */
  bounties?: { day: string; done: number[] };
  loadout: (string | null)[]; // SPELL_SLOTS active slots (4 and 5 open with the level)
  currency: { taler: number; splitter: number };
  inventory: ItemInstance[];
  /** Worn items by place (ten places since schema 5). */
  equipped: Equipped;
  /** Attribute points spent per attribute (5 per level, see attributes.ts). */
  attrs?: Attrs;
  /** This hero's own compartment of the treasure chest in the camp. */
  stash?: ItemInstance[];
  /** Copy of the chest compartment all heroes share; the highest version wins on load. */
  shared?: SharedStash;
  missions: Record<string, MissionProgress>;
  campaignFlags: string[];
  maxDifficulty: number;
  missionState: MissionState | null;
  stats: { kills: number; deaths: number; chests: number; secrets: number };
  shopSeed: number;
  itemCounter: number;
  /** Merchant supplies bought for the next mission (used up when a mission is won). */
  supplies?: string[];
  /** Paid smith reforge: three enchantment offers waiting for the player's pick. */
  enchantChoice?: { uid: string; index: number; options: Enchant[] } | null;
  /** Enemy book: kills per enemy kind (chronicle.ts). */
  chronicle?: Record<string, number>;
  /** Honorary title the hero carries, and titles already announced. */
  title?: string;
  titlesSeen?: string[];
  /** Coat of arms: field tincture index and heraldic beast. */
  crest?: { field: number; charge: string };
  /** Festival keepsakes collected, e.g. "martini-2026". */
  feasts?: string[];
  /** Weekly trial: the week of the last attempt, best time that week, trials passed in total. */
  weekly?: { week: string; best?: number; done?: boolean; passed: number };
  /** Hired retainer (follower.ts) and the items it carries (uids from the bag). */
  follower?: { id: string; weapon?: string; armor?: string };
  /** Left over from one-life heroes (removed); cleared when the hero is opened. */
  hardcore?: boolean;
  fallen?: number;
  /** Enemy troops put to flight (morale). */
  routs?: number;
  /** Story mode "Lande unter" (story/state.ts). */
  story?: import("../story/types").StoryState;
}

export interface Equipped {
  melee: string | null;
  ranged: string | null;
  armor: string | null;
  head: string | null;
  hands: string | null;
  belt: string | null;
  feet: string | null;
  amulet: string | null;
  ring1: string | null;
  ring2: string | null;
}

export interface Attrs {
  str: number;
  dex: number;
  vit: number;
  spi: number;
}

export interface SharedStash {
  v: number;
  items: ItemInstance[];
}

export interface SaveMeta {
  name: string;
  look?: string;
  level: number;
  playtimeSec: number;
  savedAt: number;
  location: string;
  /** Chosen title id. */
  title?: string;
}
