// Enemy types. Base values are at power 0 and scale with the mission's power the same way
// item stats do (statMultiplier), so a hero with gear of the mission's level keeps pace.

export type Behavior = "melee" | "ranged" | "lobber" | "brute" | "charger" | "shield" | "critter" | "siege" | "boss" | "summoner" | "healer" | "thief";

export interface EnemyDef {
  id: string;
  name: { de: string; en: string };
  sprite: string;
  hp: number;
  dmg: number;
  speed: number;
  range: number;
  cd: number;
  radius: number;
  xp: number;
  taler: number;
  behavior: Behavior;
  proj?: string; // projectile sprite base (proj_<x>_0..3)
  projSpeed?: number;
  scale?: number;
  tint?: string;
  /** Sound when it notices a hero and when it dies (see audio.ts, "v_*"). */
  voice?: string;
  boss?: BossDef;
  /** Summoners: what they call; healers heal allies around them. */
  summon?: string;
  /** Hidden until a hero comes close or hits it (assassins, ninjas). */
  stealth?: boolean;
  /** Blinks next to its target before striking (ninjas, foxes). */
  blink?: boolean;
  /** Takes a guard stance now and then: melee hits in it are parried and answered. */
  counter?: boolean;
  /** Gets up once more unless fire finished it (mummies). */
  revive?: boolean;
  /** Its hits poison. */
  poison?: boolean;
  /** Only visible in light: near a lit lantern, a fire or a hero's torch (light-shy prowlers). */
  ghost?: boolean;
}

/** Boss moves. teleport, clones, fly, counter and burrow came with the new worlds. */
export type BossMove = "slam" | "charge" | "volley" | "summon" | "spin" | "rain" | "nova" | "teleport" | "clones" | "fly" | "counter" | "burrow";

export interface BossDef {
  /** Attack cycle; each entry is one of the moves the engine implements. */
  moves: BossMove[];
  /** Own sounds instead of the generic boss ones (an animal does not stomp or shout like a man). */
  sounds?: { step?: string; roar?: string; hurt?: string; die?: string };
  summon?: string;
  /** Most minions one summon calls (default 4); the first bosses of act I call fewer. */
  summonMax?: number;
  phases?: number; // the Black Knight changes sprites at 66 % and 33 % hp
  /** Phase sprites (<sprite>_<frame>_p1 …) exist for this boss's sheet. */
  phaseSprites?: boolean;
  /** Move cycle per phase from phase 1 on (phase 0 uses `moves`). */
  phaseMoves?: BossMove[][];
  /** Shouted when a phase begins (German; English in i18n MSG_EN). */
  phaseLines?: string[];
  relic: string; // guaranteed relic drop on first kill
  /** Lines the boss shouts (German; English lives in i18n MSG_EN). */
  taunts?: { aggro?: string; summon?: string; half?: string; death?: string };
}

const E = (d: EnemyDef) => d;

/**
 * Toughness per behaviour on top of the base values. Elites used to take 10 to 30 seconds to fell
 * with gear of the mission's level, which made fights drag; trash should fall in one or two hits.
 */
export const HP_TUNING: Record<Behavior, number> = {
  melee: 0.75, ranged: 0.75, lobber: 0.75, critter: 0.8, brute: 0.42, charger: 0.55, shield: 0.6, siege: 0.7, boss: 0.8,
  summoner: 0.7, healer: 0.7, thief: 1,
};

/** Enchanted elites: a random normal enemy gets a glowing aura, more health and one trait. */
export type Affix = "swift" | "brutal" | "shielded" | "explosive" | "arsonist" | "leader" | "armored" | "poisoner" | "stubborn" | "frenzied";
export const AFFIXES: Record<Affix, { color: string; name: { de: string; en: string } }> = {
  swift: { color: "#5fe3ff", name: { de: "Flink", en: "Swift" } },
  brutal: { color: "#ff5a3a", name: { de: "Brutal", en: "Brutal" } },
  shielded: { color: "#ffe066", name: { de: "Geschützt", en: "Shielded" } },
  explosive: { color: "#c47bff", name: { de: "Explosiv", en: "Explosive" } },
  // Each trait has a counter the player can see (no enemy may feel unbeatable).
  arsonist: { color: "#ff8a2a", name: { de: "Brandstifter", en: "Arsonist" } }, // drops fire where it stands: keep moving
  leader: { color: "#ffd0f0", name: { de: "Rudelführer", en: "Ringleader" } }, // allies near it hit harder: kill it first
  armored: { color: "#9aa4b0", name: { de: "Gepanzert", en: "Armoured" } }, // front takes 60 % less: hit from behind or with a finisher
  poisoner: { color: "#7ad04a", name: { de: "Giftmischer", en: "Poisoner" } }, // hits poison: drink a potion, keep distance
  stubborn: { color: "#c08040", name: { de: "Stur", en: "Stubborn" } }, // no stun, no knockback: dodge instead of holding it
  frenzied: { color: "#ff3a6a", name: { de: "Rasend", en: "Frenzied" } }, // twice as fast below half health: burst it down
};
export const AFFIX_LIST = Object.keys(AFFIXES) as Affix[];

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries(
  [
    E({ id: "peasant", voice: "v_serf", name: { de: "Fronbauer", en: "Serf" }, sprite: "peasant", hp: 26, dmg: 6, speed: 3.0, range: 1.2, cd: 1.3, radius: 0.42, xp: 8, taler: 2, behavior: "melee" }),
    E({ id: "rat", voice: "v_rat", name: { de: "Pestratte", en: "Plague Rat" }, sprite: "rat", hp: 12, dmg: 4, speed: 4.4, range: 1.0, cd: 0.8, radius: 0.3, xp: 4, taler: 1, behavior: "critter" }),
    E({ id: "landsknecht", voice: "v_man", name: { de: "Landsknecht", en: "Landsknecht" }, sprite: "landsknecht", hp: 60, dmg: 11, speed: 2.8, range: 1.5, cd: 1.4, radius: 0.5, xp: 18, taler: 5, behavior: "melee" }),
    E({ id: "poacher", voice: "v_man", name: { de: "Wilderer", en: "Poacher" }, sprite: "poacher", hp: 36, dmg: 9, speed: 3.0, range: 7, cd: 1.9, radius: 0.45, xp: 16, taler: 4, behavior: "ranged", proj: "arrow", projSpeed: 16 }),
    E({ id: "monk", voice: "v_monk", name: { de: "Saufmönch", en: "Tipsy Monk" }, sprite: "monk", hp: 42, dmg: 10, speed: 2.7, range: 6, cd: 2.6, radius: 0.45, xp: 18, taler: 5, behavior: "lobber", proj: "bottle", projSpeed: 9 }),
    E({ id: "wolf", voice: "v_wolf", name: { de: "Wolf", en: "Wolf" }, sprite: "wolf", hp: 30, dmg: 7, speed: 5.2, range: 1.1, cd: 0.9, radius: 0.45, xp: 12, taler: 0, behavior: "critter" }),
    E({ id: "goose", voice: "v_goose", name: { de: "Wütende Gans", en: "Angry Goose" }, sprite: "goose", scale: 1.2, hp: 22, dmg: 5, speed: 4.6, range: 1.0, cd: 0.8, radius: 0.38, xp: 9, taler: 1, behavior: "critter" }),
    E({ id: "raubritter", voice: "v_knight", name: { de: "Raubritter", en: "Robber Knight" }, sprite: "raubritter", hp: 160, dmg: 20, speed: 3.2, range: 1.7, cd: 1.5, radius: 0.6, xp: 50, taler: 15, behavior: "charger" }),
    E({ id: "troll", voice: "v_troll", name: { de: "Höhlentroll", en: "Cave Troll" }, sprite: "cavetroll", hp: 400, dmg: 32, speed: 2.4, range: 2.0, cd: 2.3, radius: 0.95, xp: 120, taler: 30, behavior: "brute" }),
    E({ id: "guard", voice: "v_knight", name: { de: "Schildwache", en: "Shield Guard" }, sprite: "relicGuard", hp: 200, dmg: 16, speed: 2.2, range: 1.8, cd: 1.6, radius: 0.6, xp: 70, taler: 18, behavior: "shield", scale: 0.8 }),
    E({ id: "catapult", name: { de: "Katapult", en: "Catapult" }, sprite: "catapult", hp: 260, dmg: 26, speed: 0, range: 12, cd: 4.5, radius: 0.9, xp: 80, taler: 25, behavior: "siege", proj: "boulder", projSpeed: 8 }),
    // ----- the Sultanate (figures drawn with ChatGPT in the HerpDerp style, art/chatgpt-raid) -----
    E({ id: "raider", voice: "v_man", name: { de: "Wüstenräuber", en: "Desert Raider" }, sprite: "raider", hp: 44, dmg: 10, speed: 3.4, range: 1.5, cd: 1.2, radius: 0.48, xp: 16, taler: 5, behavior: "melee" }),
    E({ id: "scorpion", voice: "v_rat", name: { de: "Skorpion", en: "Scorpion" }, sprite: "scorpion", scale: 1.35, hp: 20, dmg: 6, speed: 4.6, range: 1.1, cd: 0.9, radius: 0.36, xp: 7, taler: 1, behavior: "critter", poison: true }),
    E({ id: "camel", voice: "v_troll", name: { de: "Kamelreiter", en: "Camel Rider" }, sprite: "camel", hp: 150, dmg: 18, speed: 3.6, range: 1.7, cd: 1.5, radius: 0.65, xp: 46, taler: 14, behavior: "charger" }),
    E({ id: "knifer", voice: "v_man", name: { de: "Messerwerfer", en: "Knife Thrower" }, sprite: "knifer", hp: 34, dmg: 9, speed: 3.2, range: 7, cd: 1.7, radius: 0.45, xp: 16, taler: 4, behavior: "ranged", proj: "taxArrow", projSpeed: 17 }),
    E({ id: "charmer", voice: "v_monk", name: { de: "Schlangenbeschwörer", en: "Snake Charmer" }, sprite: "charmer", hp: 48, dmg: 8, speed: 2.6, range: 7, cd: 6, radius: 0.45, xp: 26, taler: 7, behavior: "summoner", summon: "snake" }),
    E({ id: "snake", voice: "v_rat", name: { de: "Schlange", en: "Snake" }, sprite: "snake", scale: 1.1, hp: 12, dmg: 5, speed: 4.2, range: 1.0, cd: 0.9, radius: 0.3, xp: 3, taler: 0, behavior: "critter", poison: true }),
    E({ id: "mummy", voice: "v_serf", name: { de: "Grabwächter im Ruhestand", en: "Retired Tomb Guard" }, sprite: "tombguard", hp: 52, dmg: 11, speed: 2.2, range: 1.3, cd: 1.5, radius: 0.45, xp: 18, taler: 4, behavior: "melee", revive: true }),
    E({ id: "wraith", voice: "v_man", name: { de: "Teilzeit-Assassine", en: "Part-Time Assassin" }, sprite: "assassin", scale: 0.8, hp: 40, dmg: 12, speed: 3.6, range: 1.4, cd: 1.3, radius: 0.45, xp: 22, taler: 5, behavior: "melee", stealth: true }),
    E({ id: "palaceguard", voice: "v_knight", name: { de: "Palastwache", en: "Palace Guard" }, sprite: "palaceguard", scale: 0.8, hp: 210, dmg: 16, speed: 2.3, range: 1.8, cd: 1.6, radius: 0.6, xp: 72, taler: 18, behavior: "shield" }),
    E({ id: "corsair", voice: "v_man", name: { de: "Korsar", en: "Corsair" }, sprite: "corsair", hp: 64, dmg: 12, speed: 3.0, range: 1.5, cd: 1.3, radius: 0.5, xp: 20, taler: 7, behavior: "melee" }),
    E({ id: "croc", voice: "v_croc", name: { de: "Krokodil", en: "Crocodile" }, sprite: "croc", scale: 1.2, hp: 70, dmg: 13, speed: 3.6, range: 1.3, cd: 1.2, radius: 0.55, xp: 22, taler: 3, behavior: "critter" }),
    E({ id: "dervish", voice: "v_monk", name: { de: "Heiler-Derwisch", en: "Healing Dervish" }, sprite: "dervish", hp: 46, dmg: 6, speed: 2.8, range: 6, cd: 3.5, radius: 0.45, xp: 26, taler: 8, behavior: "healer" }),
    E({ id: "djinnling", voice: "v_monk", name: { de: "Doppelgänger", en: "Body Double" }, sprite: "conjurer", tint: "=#5aa0ff", hp: 1, dmg: 10, speed: 3.0, range: 1.6, cd: 1.4, radius: 0.5, xp: 2, taler: 0, behavior: "melee" }),
    // ----- the Shogunate -----
    E({ id: "ashigaru", voice: "v_man", name: { de: "Ashigaru", en: "Ashigaru" }, sprite: "ashigaru", hp: 50, dmg: 11, speed: 2.9, range: 2.3, cd: 1.4, radius: 0.48, xp: 18, taler: 5, behavior: "melee" }),
    E({ id: "ninja", voice: "v_man", name: { de: "Ninja", en: "Ninja" }, sprite: "ninja", hp: 40, dmg: 13, speed: 4.0, range: 1.3, cd: 1.1, radius: 0.42, xp: 22, taler: 6, behavior: "melee", stealth: true, blink: true }),
    E({ id: "yumi", voice: "v_man", name: { de: "Bogenschütze", en: "Archer" }, sprite: "yumi", hp: 36, dmg: 10, speed: 3.0, range: 8, cd: 1.8, radius: 0.45, xp: 17, taler: 4, behavior: "ranged", proj: "arrow", projSpeed: 18 }),
    E({ id: "samurai", voice: "v_knight", name: { de: "Samurai", en: "Samurai" }, sprite: "samurai", hp: 170, dmg: 20, speed: 3.1, range: 1.8, cd: 1.4, radius: 0.6, xp: 55, taler: 16, behavior: "melee", counter: true }),
    E({ id: "kappa", voice: "v_serf", name: { de: "Steuerverweigerer", en: "Tax Dodger" }, sprite: "ikki", hp: 26, dmg: 7, speed: 4.4, range: 1.0, cd: 0.9, radius: 0.4, xp: 10, taler: 1, behavior: "critter" }),
    E({ id: "kitsune", voice: "v_man", name: { de: "Rauchbomben-Kunoichi", en: "Smoke-Bomb Kunoichi" }, sprite: "kunoichi", hp: 36, dmg: 9, speed: 5.0, range: 1.2, cd: 1.0, radius: 0.45, xp: 16, taler: 2, behavior: "critter", blink: true }),
    E({ id: "tengu", voice: "v_monk", name: { de: "Gebetsrüpel", en: "Prayer Bruiser" }, sprite: "sohei", scale: 1.1, hp: 60, dmg: 14, speed: 4.2, range: 1.4, cd: 1.3, radius: 0.5, xp: 26, taler: 6, behavior: "charger" }),
    E({ id: "oni", voice: "v_troll", name: { de: "Sumoringer auf Diät", en: "Sumo Wrestler on a Diet" }, sprite: "sumo", hp: 420, dmg: 32, speed: 2.5, range: 2.0, cd: 2.2, radius: 0.95, xp: 125, taler: 30, behavior: "brute" }),
    E({ id: "lanternghost", voice: "v_monk", name: { de: "Lichtscheuer Schleicher", en: "Light-Shy Prowler" }, sprite: "nightstalker", hp: 38, dmg: 11, speed: 3.2, range: 1.4, cd: 1.2, radius: 0.45, xp: 20, taler: 5, behavior: "melee", ghost: true }),
    E({ id: "monkhealer", voice: "v_monk", name: { de: "Bergmönch", en: "Mountain Monk" }, sprite: "monkhealer", hp: 46, dmg: 6, speed: 2.8, range: 6, cd: 3.5, radius: 0.45, xp: 26, taler: 8, behavior: "healer" }),
    E({ id: "foximage", voice: "v_man", name: { de: "Trugbild", en: "Decoy" }, sprite: "kunoichi_lady", tint: "=#ffd890", hp: 1, dmg: 12, speed: 4.0, range: 1.5, cd: 1.3, radius: 0.6, xp: 2, taler: 0, behavior: "melee" }),
    // ----- random events -----
    E({ id: "thief", voice: "v_serf", name: { de: "Taschendieb", en: "Pickpocket" }, sprite: "thief", hp: 90, dmg: 0, speed: 4.4, range: 1, cd: 9, radius: 0.42, xp: 40, taler: 60, behavior: "thief" }),
    // bosses
    E({
      id: "boss_reeve", name: { de: "Vogt der Brücke", en: "Reeve of the Bridge" }, sprite: "titheCount", hp: 1400, dmg: 18, speed: 2.8, range: 6, cd: 1.6, radius: 1.0, xp: 600, taler: 250, behavior: "boss", proj: "coin", projSpeed: 13, scale: 1.25,
      boss: { moves: ["volley", "slam", "summon", "volley", "charge"], summon: "peasant", relic: "weapon.sword.vogt",
        taunts: {
          aggro: "Halt! Wer über meine Brücke will, zahlt Zoll!",
          summon: "Bauern! Treibt den Zoll ein!",
          half: "Das kostet euch das Doppelte!",
          death: "Mein schöner Zoll …",
        } },
    }),
    // Lande unter, the mill cellar: a rat fattened on the town's last grain. It is the first boss
    // (the cellar opens at main quest step 2), where a level-2 hero needed some 70 s against
    // ~30 damage a second; the 11.11.2026 revision cut it to about 1020 hp after scaling, less
    // damage and two rats per call instead of four. The pack leader likewise calls two wolves.
    E({
      id: "boss_kornfresser", voice: "v_rat", name: { de: "Der Kornfresser", en: "The Grain Gobbler" }, sprite: "boss_kornfresser", hp: 760, dmg: 12, speed: 3.6, range: 1.6, cd: 1.4, radius: 0.9, xp: 500, taler: 200, behavior: "boss", scale: 1,
      boss: { moves: ["charge", "summon", "slam", "summon", "spin"], summon: "rat", summonMax: 2, relic: "weapon.sword.vogt",
        taunts: { aggro: "Quiek! Mein Korn! Alles meins!", summon: "Kinder! Abendessen!", half: "Ihr verderbt mir den Appetit!", death: "Quiiiek …" } },
    }),
    // Lande unter, the wolves' den: the leader of the pack that harries the Wilderwald.
    E({
      id: "boss_leitwolf", voice: "v_wolf", name: { de: "Graupelz, der Leitwolf", en: "Greycoat, the Pack Leader" }, sprite: "boss_leitwolf", hp: 800, dmg: 13, speed: 5.0, range: 1.5, cd: 1.1, radius: 0.9, xp: 420, taler: 150, behavior: "boss", scale: 1,
      boss: { moves: ["charge", "summon", "spin", "charge", "summon"], summon: "wolf", summonMax: 2, relic: "ranged.bow.puddle",
        taunts: { aggro: "Grrr … mein Revier!", summon: "Auuuuh! Rudel, her zu mir!", half: "Ihr riecht nach Angst!", death: "Auuu … uh …" } },
    }),
    // Lande unter, the troll cave: end of act II.
    E({
      id: "boss_hoehlentroll", voice: "v_troll", name: { de: "Felsbrocken, der Höhlentroll", en: "Boulder, the Cave Troll" }, sprite: "cavetroll", hp: 2600, dmg: 30, speed: 2.4, range: 2.4, cd: 1.8, radius: 1.2, xp: 1100, taler: 420, behavior: "boss", scale: 1.6,
      boss: { moves: ["slam", "charge", "summon", "slam", "nova"], summon: "rat", relic: "weapon.hammer.millstone",
        taunts: { aggro: "Mein Bruch! Meine Steine!", summon: "Ratten! Futter kommt!", half: "Au. Das merk ich mir. Vielleicht.", death: "Stein … auf … Stein …" } },
    }),
    // Lande unter, Castle Mumpitz: the Black Knight, end of act I.
    E({
      id: "boss_schwarzritter", voice: "v_knight", name: { de: "Der Schwarze Ritter", en: "The Black Knight" }, sprite: "blackKnight", hp: 1900, dmg: 22, speed: 3.0, range: 2.4, cd: 1.5, radius: 1.1, xp: 800, taler: 320, behavior: "boss", scale: 1.3,
      boss: { moves: ["slam", "charge", "summon", "spin", "nova"], summon: "guard", relic: "armor.usurper",
        taunts: { aggro: "Die Nordstraße ist zu. Befehl vom Zehntgrafen!", summon: "Wachen! Zu den Zinnen!", half: "Vorsicht! Der Harnisch ist noch nicht bezahlt!", death: "Der Harnisch … war eh … nur geliehen …" } },
    }),
    E({
      id: "boss_barbarossa", name: { de: "Barbarossa der Bartlose", en: "Barbarossa the Beardless" }, sprite: "barbarossa", hp: 2200, dmg: 26, speed: 3.0, range: 2.2, cd: 1.5, radius: 1.0, xp: 900, taler: 350, behavior: "boss", scale: 1.2,
      boss: { moves: ["charge", "spin", "slam", "summon"], summon: "landsknecht", relic: "weapon.hammer.millstone",
        taunts: { aggro: "Wer hat meinen Bart gesehen?!", summon: "Landsknechte, zu mir!", half: "Jetzt werd ich fuchsig!", death: "Mein Bart … war nie da …" } },
    }),
    E({
      id: "boss_gatekeeper", name: { de: "Der Torwächter", en: "The Gatekeeper" }, sprite: "relicGuard", hp: 3200, dmg: 30, speed: 2.4, range: 2.4, cd: 1.6, radius: 1.2, xp: 1200, taler: 450, behavior: "boss", scale: 1.5,
      boss: { moves: ["slam", "charge", "nova", "slam", "summon"], summon: "guard", relic: "ranged.bow.puddle",
        taunts: { aggro: "Hier kommt keiner durch!", summon: "Wachen! Haltet das Tor!", half: "Das Tor hält … noch!", death: "Das Tor … ist offen …" } },
    }),
    E({
      id: "boss_indulgence", name: { de: "Ablasshändler", en: "Indulgence Seller" }, sprite: "ablass", hp: 2600, dmg: 24, speed: 2.6, range: 7, cd: 1.6, radius: 1.0, xp: 1100, taler: 600, behavior: "boss", proj: "scroll", projSpeed: 12, scale: 1.2,
      boss: { moves: ["volley", "rain", "summon", "volley", "nova"], summon: "monk", relic: "ranged.bow.puddle",
        taunts: { aggro: "Wenn das Geld im Kasten klingt …", summon: "Brüder, sammelt die Kollekte!", half: "Eure Sünden werden teurer!", death: "Kein Ablass … für mich …" } },
    }),
    E({
      id: "boss_jailer", name: { de: "Kerkermeister Johann", en: "Jailer Johann" }, sprite: "johann", hp: 4200, dmg: 34, speed: 3.0, range: 2.2, cd: 1.5, radius: 1.0, xp: 1600, taler: 700, behavior: "boss", scale: 1.3,
      boss: { moves: ["charge", "slam", "summon", "spin", "nova"], summon: "rat", relic: "armor.usurper",
        taunts: { aggro: "Zurück in die Zelle mit euch!", summon: "Ratten! Fresst sie!", half: "Ich hab noch freie Zellen!", death: "Die Schlüssel … nehmt sie …" } },
    }),
    E({
      id: "boss_usurper", name: { de: "Der Usurpator", en: "The Usurper" }, sprite: "blackKnight", hp: 9000, dmg: 40, speed: 3.2, range: 2.6, cd: 1.4, radius: 1.2, xp: 4000, taler: 2000, behavior: "boss", scale: 1.4,
      boss: { moves: ["slam", "charge", "rain", "spin", "summon", "nova"], summon: "raubritter", phases: 3, phaseSprites: true, relic: "armor.usurper",
        taunts: { aggro: "Knie nieder vor deinem König!", summon: "Ritter, zu den Waffen!", death: "Die Krone … gehört … mir …" } },
    }),
    // ----- bosses of the Sultanate -----
    E({
      id: "boss_corsair", name: { de: "Korsar Einbein", en: "Peg-Leg the Corsair" }, sprite: "boss_corsair", hp: 5200, dmg: 40, speed: 3.0, range: 6, cd: 1.5, radius: 1.0, xp: 2600, taler: 900, behavior: "boss", proj: "boulder", projSpeed: 12, scale: 1.25,
      boss: { moves: ["volley", "charge", "summon", "slam"], summon: "corsair", relic: "weapon.sword.corsair", phases: 2,
        phaseMoves: [["teleport", "rain", "volley", "summon", "charge"]],
        phaseLines: ["Kanonen! Feuer frei vom Kai!"],
        taunts: { aggro: "Arrr! Mein Hafen, meine Beute!", summon: "Mannschaft, entern!", half: "Ihr versenkt mein Schiff?!", death: "Ich … geh … unter …" } },
    }),
    E({
      id: "boss_croc", name: { de: "Der Krokodilkönig", en: "The Crocodile King" }, sprite: "boss_croc", hp: 6400, dmg: 44, speed: 2.8, range: 2.2, cd: 1.6, radius: 1.1, xp: 3000, taler: 1000, behavior: "boss", scale: 1.3,
      voice: "v_croc",
      boss: { moves: ["burrow", "slam", "summon", "charge", "spin"], summon: "croc", relic: "armor.croc",
        sounds: { step: "croc_step", roar: "v_croc", hurt: "v_croc_hurt", die: "v_croc_die" },
        taunts: { aggro: "Wer stört mein Bad?", summon: "Kinder! Essenszeit!", half: "Ich zieh euch in die Tiefe!", death: "Blubb …" } },
    }),
    E({
      id: "boss_djinn", name: { de: "Gaukler Doppeltgemoppelt", en: "Conjurer Double-Trouble" }, sprite: "conjurer", hp: 6000, dmg: 40, speed: 3.0, range: 7, cd: 1.5, radius: 1.0, xp: 3200, taler: 1100, behavior: "boss", proj: "orb", projSpeed: 12, scale: 1.3,
      boss: { moves: ["clones", "volley", "teleport", "nova", "rain"], summon: "djinnling", relic: "ranged.bow.lamp",
        taunts: { aggro: "Hereinspaziert! Eintritt: euer Leben.", summon: "Welcher bin ich wohl?", half: "Ich bin überall! Rauch und Spiegel, Leute!", death: "Der Trick … war … ich …" } },
    }),
    E({
      id: "boss_vizier", name: { de: "Großwesir Wackelturban", en: "Grand Vizier Wobbleturban" }, sprite: "vizier", hp: 12000, dmg: 48, speed: 3.0, range: 6, cd: 1.4, radius: 1.1, xp: 6000, taler: 3000, behavior: "boss", proj: "orb", projSpeed: 13, scale: 1.35,
      boss: { moves: ["charge", "volley", "rain", "summon"], summon: "palaceguard", relic: "armor.vizier", phases: 3,
        phaseMoves: [["clones", "rain", "teleport", "volley", "summon"], ["slam", "nova", "charge", "rain", "spin"]],
        phaseLines: ["Gaukler, Spiegel her! Verwirrt sie!", "Genug! Seht meinen wahren Turban!"],
        taunts: { aggro: "Der Sultan? Der schläft. Für immer.", summon: "Wachen! Ergreift sie!", death: "Mein … Turban …" } },
    }),
    E({
      id: "boss_lamp", name: { de: "Schatzmeister Pfennigfuchs", en: "Treasurer Penny-Pincher" }, sprite: "treasurer", hp: 9000, dmg: 46, speed: 3.2, range: 7, cd: 1.3, radius: 1.0, xp: 4000, taler: 4000, behavior: "boss", proj: "coin", projSpeed: 14, scale: 1.3,
      boss: { moves: ["volley", "rain", "teleport", "clones", "nova"], summon: "djinnling", relic: "weapon.dagger.lamp",
        taunts: { aggro: "Die Steuer ist fällig! Für euch: alles.", summon: "Doppelte Buchführung!", half: "Noch mehr Gold? Hier, fangt – und zahlt Zinsen!", death: "Das … wird … abgeschrieben …" } },
    }),
    // ----- bosses of the Shogunate -----
    E({
      id: "boss_fireoni", name: { de: "Schmiedemeister Hitzkopf", en: "Smithmaster Hothead" }, sprite: "smithmaster", hp: 9500, dmg: 52, speed: 2.7, range: 2.4, cd: 1.6, radius: 1.2, xp: 4500, taler: 1500, behavior: "boss", scale: 1.45,
      boss: { moves: ["slam", "rain", "charge", "nova", "summon"], summon: "sumo", relic: "weapon.hammer.kanabo",
        taunts: { aggro: "Kundschaft? Wir haben geschlossen. Für immer.", summon: "Gesellen! Heizt ihnen ein!", half: "Ich hau euch platt wie Hufeisen!", death: "Feierabend … endlich …" } },
    }),
    E({
      id: "boss_benkei", name: { de: "General Benkei", en: "General Benkei" }, sprite: "boss_benkei", hp: 10500, dmg: 54, speed: 3.1, range: 2.6, cd: 1.4, radius: 1.1, xp: 5000, taler: 1700, behavior: "boss", scale: 1.6,
      boss: { moves: ["counter", "charge", "spin", "summon", "slam"], summon: "ashigaru", relic: "weapon.spear.benkei",
        taunts: { aggro: "Niemand überquert meine Brücke!", summon: "Ashigaru! Haltet die Linie!", half: "Ihr kämpft mit Ehre …", death: "Ich habe … verloren …" } },
    }),
    E({
      id: "boss_kitsune", name: { de: "Fürstin Tausendmasken", en: "Lady Thousand-Masks" }, sprite: "kunoichi_lady", hp: 11000, dmg: 50, speed: 4.2, range: 7, cd: 1.3, radius: 1.0, xp: 5500, taler: 1800, behavior: "boss", proj: "orb", projSpeed: 13, scale: 1.3,
      boss: { moves: ["clones", "teleport", "volley", "rain", "nova"], summon: "foximage", relic: "armor.kitsune",
        taunts: { aggro: "Tausend Masken, und ihr erkennt keine!", summon: "Welche bin ich?", half: "Ihr haut nur auf Strohpuppen!", death: "Die letzte … Maske …" } },
    }),
    E({
      id: "boss_shogun", name: { de: "Der Schatten-Shogun", en: "The Shadow Shogun" }, sprite: "shogun", hp: 18000, dmg: 58, speed: 3.3, range: 2.6, cd: 1.3, radius: 1.2, xp: 9000, taler: 5000, behavior: "boss", scale: 1.45,
      boss: { moves: ["counter", "charge", "slam", "summon"], summon: "samurai", relic: "armor.shogun", phases: 3,
        phaseMoves: [["clones", "teleport", "rain", "counter", "charge"], ["nova", "slam", "spin", "rain", "charge"]],
        phaseLines: ["Ninjas, aus den Schatten!", "Die Maske war nur Deko. Jetzt wird es ernst!"],
        taunts: { aggro: "Kein Fest, solange ich herrsche!", summon: "Samurai! Zu mir!", death: "Die Maske … zerbricht …" } },
    }),
    E({
      id: "boss_moononi", name: { de: "Yokozuna Mondgesicht", en: "Yokozuna Moonface" }, sprite: "yokozuna", hp: 15000, dmg: 56, speed: 2.9, range: 2.4, cd: 1.4, radius: 1.2, xp: 7000, taler: 6000, behavior: "boss", scale: 1.5,
      boss: { moves: ["teleport", "slam", "nova", "summon", "rain"], summon: "lanternghost", relic: "weapon.sword.moon",
        taunts: { aggro: "Ich habe heute erst sechs Mahlzeiten gehabt!", summon: "Schleicher! Macht das Licht aus!", half: "Ich nehme zu! Und ihr ab!", death: "Der Mond … geht unter …" } },
    }),
  ].map((e) => [e.id, e]),
);

/** Sprite groups a set of enemy ids needs. */
export function enemyGroups(ids: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const d = ENEMIES[id];
    if (d) out.add(d.sprite);
  }
  return [...out];
}
