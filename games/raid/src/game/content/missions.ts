// Campaign: three worlds of ten long missions each (Mumpitz, the Sultanate, the Shogunate),
// plus one secret mission in each new world. Completing a mission unlocks the next one.

export type WorldId = 1 | 2 | 3;

export interface MissionDef {
  id: string;
  world: WorldId;
  act: number; // 1 = road to the castle, 2 = castle (per world: first and second half)
  tier: number; // 0..59, drives enemy and loot power
  name: { de: string; en: string };
  goal: { de: string; en: string };
  boss?: boolean;
  /** Hidden mission of a world: opens once three map scraps of that world are found. */
  secret?: boolean;
  flag: string;
  requires: string | null;
  /** What is new in this mission (shown on the map next to the goal). */
  tags?: { de: string; en: string }[];
}

type Row = [string, string, string, string, string, boolean?];

const W1: Row[] = [
  // part 1: the road to the castle
  ["puddle_fields", "Die überfluteten Pfützenfelder", "The Flooded Puddle Fields", "Schleuse öffnen, Vorposten vertreiben", "Open the sluice, drive off the outpost"],
  ["crookbrook", "Krummbach: Mühle und Holzfällerlager", "Crookbrook: Mill and Lumber Camp", "Mühle befreien, das Holzfällerlager stürmen", "Free the mill, storm the lumber camp"],
  ["toll_road", "Die Zollstraße", "The Toll Road", "Zollturm erobern, Straße öffnen", "Take the toll tower, open the road"],
  ["bridge", "Brücke des Vogts", "The Reeve's Bridge", "Den Vogt der Brücke besiegen", "Defeat the Reeve of the Bridge", true],
  ["outworks", "Das Vorwerk am Burggraben", "The Outworks at the Moat", "Barbarossa an der Zugbrücke besiegen", "Defeat Barbarossa at the drawbridge", true],
  // part 2: castle Mumpitz
  ["gatehouse", "Torhaus und Ringmauer", "Gatehouse and Curtain Wall", "Den Torwächter besiegen", "Defeat the Gatekeeper", true],
  ["bailey", "Die Vorburg", "The Outer Bailey", "Ställe, Schmiede und Kaserne säubern", "Clear the stables, smithy and barracks"],
  ["dungeon", "Kerker des Kerkermeisters", "The Jailer's Dungeon", "Gefangene befreien, den Kerkermeister besiegen", "Free the prisoners, defeat the Jailer", true],
  ["chapel", "Kapelle und Bibliothek", "Chapel and Library", "Den Ablasshändler stellen", "Confront the Indulgence Seller", true],
  ["keep", "Der Palas", "The Keep", "Den Usurpator vom Thron stürzen", "Overthrow the Usurper", true],
];

// World 2: the Sultanate of Sandalia. The Grand Vizier sided with the Usurper.
const W2: Row[] = [
  ["oasis", "Oase am Wüstenrand", "Oasis at the Desert's Edge", "Wasser zur Oase umleiten, die Wüstenräuber vertreiben", "Divert the water to the oasis, drive off the raiders"],
  ["caravan", "Die Karawanenstraße", "The Caravan Road", "Die Karawane sicher zum Brunnen bringen", "Bring the caravan safely to the well"],
  ["dunes", "Die singenden Dünen", "The Singing Dunes", "Drei Windsteine wecken, damit sich der Sturm legt", "Wake three wind stones to calm the storm"],
  ["tomb", "Das vergessene Grabmal", "The Forgotten Tomb", "Die Grabkammer öffnen, dann vor dem Einsturz fliehen", "Open the burial chamber, then flee before it caves in"],
  ["harbor", "Der Korsarenhafen", "The Corsair Harbour", "Korsar Einbein besiegen", "Defeat Peg-Leg the Corsair", true],
  ["bazaar", "Der große Basar", "The Grand Bazaar", "Den Marktplatz gegen drei Angriffswellen halten", "Hold the market square against three waves"],
  ["cisterns", "Die Zisternen", "The Cisterns", "Das Wasser ablassen, den Krokodilkönig besiegen", "Drain the water, defeat the Crocodile King", true],
  ["gardens", "Die hängenden Gärten", "The Hanging Gardens", "Den Hofdichter aus seinem Käfig befreien", "Free the court poet from his cage"],
  ["stargazer", "Der Turm des Sterndeuters", "The Stargazer's Tower", "Gaukler Doppeltgemoppelt stellen, der sich vervielfacht", "Confront Conjurer Double-Trouble, who multiplies", true],
  ["palace", "Palast des Großwesirs", "The Grand Vizier's Palace", "Großwesir Wackelturban stürzen", "Overthrow Grand Vizier Wobbleturban", true],
];

// World 3: the Shogunate of Hanami. The Shadow Shogun banned the blossom festival.
const W3: Row[] = [
  ["rice", "Reisterrassen im Regen", "Rice Terraces in the Rain", "Die Bauern befreien, das Schleusentor des Damms öffnen", "Free the farmers, open the dam's sluice"],
  ["bamboo", "Der flüsternde Bambuswald", "The Whispering Bamboo Grove", "Durch den Nebel den Weg zum Schrein finden", "Find the way to the shrine through the fog"],
  ["torii", "Pfad der tausend Tore", "Path of a Thousand Gates", "Die Schreinglocken in der richtigen Reihenfolge läuten", "Ring the shrine bells in the right order"],
  ["forge", "Die Schmiede im Feuerberg", "The Forge in the Fire Mountain", "Die Schmiede zurückerobern, Meister Hitzkopf abkühlen", "Retake the forge, cool down Master Hothead", true],
  ["duel", "Duell an der roten Brücke", "Duel at the Red Bridge", "Drei Ehrenduelle, dann General Benkei", "Three honour duels, then General Benkei", true],
  ["lanterns", "Nacht des Laternenfests", "Night of the Lantern Festival", "Die Laternen anzünden, bis die lichtscheuen Schleicher fliehen", "Light the lanterns until the light-shy prowlers flee"],
  ["kitsune", "Tempel der tausend Masken", "Temple of a Thousand Masks", "Fürstin Tausendmasken finden: nur die echte blutet", "Find Lady Thousand-Masks: only the real one bleeds", true],
  ["mine", "Die Goldmine", "The Gold Mine", "Mit der Lore bis zum Schatz fahren", "Ride the mine cart to the treasure"],
  ["walls", "Die Burgmauern", "The Castle Walls", "Die Mauer stürmen, das Tor aufbrechen", "Storm the wall, break the gate"],
  ["shogun", "Burg Weißreiher", "Castle White Heron", "Den Schatten-Shogun besiegen", "Defeat the Shadow Shogun", true],
];

const SECRETS: { world: WorldId; key: string; name: [string, string]; goal: [string, string] }[] = [
  { world: 2, key: "lamp", name: ["Die Steuerkammer", "The Tax Vault"], goal: ["Die Schatzkammer von Pfennigfuchs plündern, Steuern zurück ans Volk", "Plunder Penny-Pincher's vault, taxes back to the people"] },
  { world: 3, key: "moon", name: ["Der Mondgarten", "The Moon Garden"], goal: ["Yokozuna Mondgesicht aus dem Garten schieben", "Push Yokozuna Moonface out of the garden"] },
];

const T = (de: string, en: string) => ({ de, en });

/** What a mission brings that the others do not (shown on the map). */
const TAGS: Record<string, { de: string; en: string }[]> = {
  oasis: [T("Kanal-Rätsel", "Canal puzzle"), T("Neu: Skorpion, Wüstenräuber", "New: scorpion, raider")],
  caravan: [T("Eskorte: die Karawane schützen", "Escort: protect the caravan"), T("Neu: Kamelreiter", "New: camel rider")],
  dunes: [T("Sandsturm", "Sandstorm"), T("Treibsand", "Quicksand"), T("Neu: Teilzeit-Assassinen (unsichtbar)", "New: part-time assassins (invisible)")],
  tomb: [T("Spiegel lenken das Licht", "Mirrors guide the light"), T("Flucht auf Zeit", "Timed escape"), T("Neu: Grabwächter stellen sich tot", "New: tomb guards play dead")],
  harbor: [T("Boss mit zwei Phasen", "Two-phase boss"), T("Neu: Korsaren", "New: corsairs")],
  bazaar: [T("Verteidigen: drei Wellen", "Defend: three waves"), T("Neu: Schlangenbeschwörer", "New: snake charmer")],
  cisterns: [T("Wasserstand und Dunkelheit", "Water level and darkness"), T("Neu: Krokodil", "New: crocodile")],
  gardens: [T("Gefangene befreien", "Free prisoners"), T("Platten und Kisten", "Plates and crates"), T("Neu: Gartenwächter mit Schild", "New: shield gardener")],
  stargazer: [T("Boss teilt sich", "Boss splits"), T("Neu: Heiler", "New: healer")],
  palace: [T("Endboss mit drei Phasen", "Three-phase final boss")],
  lamp: [T("Geheimmission", "Secret mission"), T("Goldregen", "Gold rain")],
  rice: [T("Gewitter: Blitz schlägt ins Wasser", "Thunderstorm: lightning hits water"), T("Gefangene befreien", "Free prisoners"), T("Neu: Steuerverweigerer, Ashigaru", "New: tax dodgers, ashigaru")],
  bamboo: [T("Dichter Nebel", "Thick fog"), T("Neu: Ninja taucht hinter dir auf", "New: ninjas appear behind you")],
  torii: [T("Glockenrätsel", "Bell puzzle"), T("Neu: Rauchbomben-Kunoichi", "New: smoke-bomb kunoichi")],
  forge: [T("Lava und Feuerfontänen", "Lava and fire jets"), T("Neu: Sumoringer auf Diät", "New: sumo wrestlers on a diet")],
  duel: [T("Ehrenduelle 1 gegen 1", "Honour duels one on one"), T("Neu: Samurai mit Konterhaltung", "New: samurai with counter stance")],
  lanterns: [T("Nacht: Laternen anzünden", "Night: light the lanterns"), T("Neu: lichtscheue Schleicher", "New: light-shy prowlers")],
  kitsune: [T("Trugbilder: die echte finden", "Illusions: find the real one")],
  mine: [T("Lorenfahrt", "Mine cart ride"), T("Neu: Gebetsrüpel im Sturmlauf", "New: charging prayer bruisers")],
  walls: [T("Verteidiger auf den Mauern", "Defenders on the walls"), T("Kanone schieben", "Push the cannon")],
  shogun: [T("Endboss mit drei Phasen", "Three-phase final boss")],
  moon: [T("Geheimmission", "Secret mission")],
};

const GOAL_FALLBACK = { de: "", en: "" };

function build(world: WorldId, rows: Row[], tier0: number): MissionDef[] {
  return rows.map(([key, de, en, gde, gen, boss], i) => ({
    id: `mission.${key}`,
    world,
    act: Math.floor(i / 5) + 1,
    // Ten long missions per world; each world continues the power curve of the one before.
    tier: tier0 + i * 2 + 1,
    name: { de, en },
    goal: gde ? { de: gde, en: gen } : GOAL_FALLBACK,
    boss: !!boss,
    flag: `done.${key}`,
    // The first mission of a new world opens after the last boss of the world before.
    requires: i > 0 ? `mission.${rows[i - 1][0]}` : world === 2 ? "mission.keep" : world === 3 ? "mission.palace" : null,
    tags: TAGS[key],
  }));
}

const SECRET_DEFS: MissionDef[] = SECRETS.map((s) => ({
  id: `mission.${s.key}`,
  world: s.world,
  act: 2,
  tier: s.world * 20 - 1,
  name: { de: s.name[0], en: s.name[1] },
  goal: { de: s.goal[0], en: s.goal[1] },
  boss: true,
  secret: true,
  flag: `done.${s.key}`,
  requires: s.world === 2 ? "mission.oasis" : "mission.rice",
  tags: TAGS[s.key],
}));

export const MISSIONS: MissionDef[] = [...build(1, W1, 0), ...build(2, W2, 20), ...build(3, W3, 40), ...SECRET_DEFS];

/**
 * Areas of the story mode "Lande unter" (maps/story.ts). Played like missions, but joined by
 * gates and never on the map table; their state lives in ProfileData.story.
 */
export const STORY_AREAS: MissionDef[] = ([
  ["akt1", "Rund um Puddlehold", "Around Puddlehold", 2],
  ["rattenkeller", "Der Mühlenkeller", "The Mill Cellar", 4],
  ["wolfsbau", "Der Wolfsbau", "The Wolves' Den", 3],
  ["burg", "Burg Mumpitz", "Castle Mumpitz", 5],
  ["akt2", "Das Klostertal", "The Cloister Valley", 6],
  ["trollhoehle", "Die Trollhöhle", "The Troll Cave", 7],
] as const).map(([key, de, en, tier]) => ({
  // act 1 for every story area: act 2 means a castle mission (siege engine) in the old raid.
  id: `story.${key}`, world: 1 as WorldId, act: 1, tier, name: { de, en }, goal: GOAL_FALLBACK, flag: `story.${key}`, requires: null,
  boss: !key.startsWith("akt"),
}));

export const MISSION_BY_ID: Record<string, MissionDef> = Object.fromEntries([...MISSIONS, ...STORY_AREAS].map((m) => [m.id, m]));

/** Beating it on a difficulty opens the next difficulty (the Usurper on the throne of Mumpitz). */
export const FINAL_MISSION = "mission.keep";

export const WORLDS: { id: WorldId; name: { de: string; en: string } }[] = [
  { id: 1, name: { de: "Mumpitz", en: "Mumpitz" } },
  { id: 2, name: { de: "Sultanat", en: "Sultanate" } },
  { id: 3, name: { de: "Shogunat", en: "Shogunate" } },
];

export const missionsOf = (world: WorldId) => MISSIONS.filter((m) => m.world === world);

/** Side goal a mission books when its hidden map scrap was picked up. */
export const SCRAP_GOAL = "scrap";
export const SCRAPS_NEEDED = 3;

/** The furthest realm the hero's story has set foot in (0 before the story). Takes raw save data. */
export function storyRealm(story: unknown): number {
  if (!story || typeof story !== "object") return 0;
  const s = story as { area?: unknown; areas?: unknown };
  const areas = [s.area, ...(s.areas && typeof s.areas === "object" ? Object.keys(s.areas) : [])];
  let realm = 0;
  for (const a of areas) if (typeof a === "string" && Object.hasOwn(MISSION_BY_ID, `story.${a}`)) realm = Math.max(realm, MISSION_BY_ID[`story.${a}`].world);
  return realm;
}

/**
 * Highest mission tier whose loot a profile can hold: the end of the furthest realm it has
 * reached, in the story or in the old campaign (a new world opened with the last boss of the one before).
 */
export function lootTierCap(missions: Record<string, { completed: boolean } | undefined>, story?: unknown): number {
  const campaign = missions["mission.palace"]?.completed ? 3 : missions[FINAL_MISSION]?.completed ? 2 : 1;
  return [19, 39, 59][Math.min(3, Math.max(campaign, storyRealm(story))) - 1];
}

export const ACTS = [
  { de: "Der Weg zur Burg", en: "The Road to the Castle" },
  { de: "Burg Mumpitz", en: "Castle Mumpitz" },
];

/** Old mission ids (20 short missions) -> the long mission that now contains them. */
export const LEGACY_MISSIONS: Record<string, string> = {
  puddle_fields: "puddle_fields", mill: "crookbrook", lumber_camp: "crookbrook", toll_tower: "toll_road", bridge: "bridge",
  moat: "outworks", sappers: "outworks", ram: "outworks", curtain_wall: "gatehouse", gatehouse: "gatehouse",
  stables: "bailey", barracks: "bailey", dungeon: "dungeon", chapel: "chapel", jailer: "dungeon",
  library: "chapel", bell_tower: "keep", treasury: "keep", wall_walk: "keep", throne: "keep",
};
