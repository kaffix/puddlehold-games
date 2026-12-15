// Act I of "Lande unter", first playable slice: Puddlehold, the Matschauen, the Wilderwald and
// the mill cellar. Every text DE first, EN second. Flags: see the comment above each quest.

import type { BerufungDef, CompanionDef, NpcDef, QuestDef, T } from "./types";
import { ACT2_NPCS, ACT2_QUESTS, ACT2_SHRINES, ACT2_STAMPS } from "./act2";

const t = (de: string, en: string): T => ({ de, en });

/** Everyone starts in the village of Puddlehold, the middle of act I; parties meet there too. */
export const START_AREA = "akt1";
export const MEETING_AREA = "akt1";

// ---------- callings ----------

export const BERUFUNGEN: BerufungDef[] = [
  { id: "landsknecht", name: t("Landsknecht", "Pikeman"), tree: "warrior", items: ["weapon.spear.long", "armor.chain"],
    about: t("Steht vorne, hält aus, teilt mit langen Waffen aus.", "Stands in front, takes blows, hits back with long weapons.") },
  { id: "wilderer", name: t("Wilderer", "Poacher"), tree: "hunter", items: ["ranged.bow.hunting", "armor.cloak"],
    about: t("Trifft aus der Ferne und legt Fallen.", "Strikes from afar and lays traps.") },
  { id: "sterndeuter", name: t("Sterndeuter", "Stargazer"), tree: "mage", items: ["armor.robe", "weapon.dagger.twin"],
    about: t("Ruft Feuer, Eis und Blitz über ganze Gruppen.", "Calls fire, ice and lightning down on whole groups.") },
  { id: "rattenfaenger", name: t("Rattenfänger", "Rat Catcher"), tree: "summoner", items: ["armor.robe", "weapon.sword.short"],
    about: t("Lässt andere kämpfen: Ratten, Gänse, Geister.", "Lets others fight: rats, geese, spirits.") },
  { id: "bader", name: t("Bader", "Barber-Surgeon"), tree: "healer", items: ["armor.leather", "weapon.axe.hand"],
    about: t("Heilt die Gruppe und schwächt Gegner mit Kräutern.", "Heals the party and weakens foes with herbs.") },
];
export const BERUFUNG_BY_ID: Record<string, BerufungDef> = Object.fromEntries(BERUFUNGEN.map((b) => [b.id, b]));

// ---------- companions ----------

export const COMPANIONS: CompanionDef[] = [
  // Likes sharing the water and the farmers' side; dislikes bribes and threats.
  { id: "hildegard", name: t("Hildegard", "Hildegard"), likes: { water: { 1: -10, 2: 10, 3: 15 }, vogt: { 1: -5, 2: 5, 3: -5 } } },
];
export const COMPANION_BY_ID: Record<string, CompanionDef> = Object.fromEntries(COMPANIONS.map((c) => [c.id, c]));

// ---------- stamps in the journeyman's book ----------

export const STAMPS: Record<string, T> = {
  mueller: t("Müllerzunft", "Millers' Guild"),
  mumpitz: t("Freibrief von Mumpitz", "Charter of Mumpitz"),
  ...ACT2_STAMPS,
};

// ---------- quests ----------
// q.weg: 1 just arrived in the village, 2 Karl gave a calling.
// q.main: 1 talk to the miller, 2 water and rats, 3 back to the miller, 4 done.
//   water: 1 to the mill, 2 to the fields, 3 shared. vogt: 1 bribed, 2 talked round, 3 threatened.
//   rats: 1 once the Grain Gobbler is dead.
// q.hildegard: 1 wolves at her garden, 2 wolves gone, 3 she travels along.
//   wolves: 1 once the pack leader in the wolves' den is dead.
// q.ritter: 1 storm Castle Mumpitz, 2 back to Karl, 3 done (end of act I). ritter: 1 the Black Knight fell.
// Side quests of the village, each 1 asked, 2 task done, 3 rewarded:
//   q.felle (Hökerhans, wolves), q.harnisch (smith, ritter), q.jost (carter, raub = robber camp freed),
//   q.glocke (Kaspar, zehnt = tithe camp freed).

export const QUESTS: QuestDef[] = [
  {
    id: "weg", main: true, done: 2,
    name: t("Auf der Walz", "On the Road"),
    stages: [
      { v: 1, text: t("Melde dich bei Herbergsvater Karl in der Gesellenherberge von Puddlehold.", "Report to Innkeeper Karl at the journeymen's hostel of Puddlehold."),
        goals: [{ text: t("Sprich mit Herbergsvater Karl", "Talk to Innkeeper Karl"), at: { npc: "karl" },
          where: t("Mitten in Puddlehold vor der Gesellenherberge, gleich neben Krämer Hökerhans.", "In the middle of Puddlehold outside the journeymen's hostel, next to Hawker Hans.") }] },
      { v: 2, text: t("Karl hat dich in Puddlehold aufgenommen.", "Karl took you in at Puddlehold.") },
    ],
    auto: [{ from: 1, if: { flag: "q.main" }, to: 2 }],
  },
  {
    id: "main", main: true, done: 4,
    name: t("Der erste Stempel", "The First Stamp"),
    stages: [
      { v: 1, text: t("Karl schickt dich zur Mühle. Sprich mit Müller Mahlzahn.", "Karl sends you to the mill. Talk to Miller Grindtooth."),
        goals: [{ text: t("Sprich mit Müller Mahlzahn", "Talk to Miller Grindtooth"), at: { npc: "mahlzahn" },
          where: t("An der Mühle am Ostrand von Puddlehold, hinter der Schmiede.", "At the mill on the east edge of Puddlehold, past the smithy.") }] },
      { v: 2, text: t("Die Mühle steht still: Der Mühlbach ist trocken, und im Keller fressen Ratten das Korn. Schaff Wasser heran und räum den Keller.",
          "The mill stands still: the millstream is dry and rats eat the grain in the cellar. Get the water flowing and clear the cellar."),
        goals: [
          { text: t("Bring Schleusenvogt Zinsgrimm dazu, das Wehr zu öffnen (zahlen, überreden oder drohen)", "Get Sluice Reeve Grimtax to open the weir (pay, persuade or threaten)"),
            at: { npc: "zinsgrimm" }, done: { flag: "vogt" },
            where: t("Am Wehr in den Matschauen: aus Puddlehold nach Westen, bis vor die Furt.", "At the weir in the Mudmeadows: west out of Puddlehold, up to the ford.") },
          { text: t("Entscheide mit Bauer Krautkopf, wohin das Wasser fließt", "Decide with Farmer Cabbagehead where the water goes"),
            at: { npc: "krautkopf" }, if: { flag: "vogt" }, done: { flag: "water" },
            where: t("Auf den Feldern gleich neben dem Wehr in den Matschauen.", "On the fields right beside the weir in the Mudmeadows.") },
          { text: t("Erschlag den Kornfresser im Mühlenkeller", "Slay the Grain Gobbler in the mill cellar"),
            at: { area: "rattenkeller" }, done: { flag: "rats" },
            where: t("Die Falltür hinter der Mühle führt hinab. Der Kornfresser haust ganz hinten im Keller.", "The trapdoor behind the mill leads down. The Grain Gobbler lurks at the far end of the cellar.") },
        ] },
      { v: 3, text: t("Wasser und Ratten sind erledigt. Hol dir bei Müller Mahlzahn den Stempel.", "Water and rats are seen to. Collect your stamp from Miller Grindtooth."),
        goals: [{ text: t("Kehre zu Müller Mahlzahn zurück", "Return to Miller Grindtooth"), at: { npc: "mahlzahn" },
          where: t("An der Mühle am Ostrand von Puddlehold.", "At the mill on the east edge of Puddlehold.") }] },
      { v: 4, text: t("Der Stempel der Müllerzunft ist im Wanderbuch.", "The Millers' Guild stamp is in your book.") },
    ],
    auto: [{ from: 2, if: { all: [{ flag: "water" }, { flag: "rats" }] }, to: 3 }],
  },
  {
    id: "hildegard", main: false, done: 3,
    name: t("Kräuter und Wölfe", "Herbs and Wolves"),
    stages: [
      { v: 1, text: t("Wölfe bedrohen Hildegards Kräutergarten. Vertreibe sie aus ihrem Bau.", "Wolves threaten Hildegard's herb garden. Drive them from their den."),
        goals: [{ text: t("Erschlag den Leitwolf im Wolfsbau", "Slay the pack leader in the wolves' den"), at: { area: "wolfsbau" }, done: { flag: "wolves" },
          where: t("Die Höhle ganz im Westen im Wilderwald, nordwestlich von Hildegards Garten. Der Leitwolf wartet hinter dem Gatter der Wilderer, ein Hebel öffnet es.",
            "The cave far west in the Wilderwald, northwest of Hildegard's garden. The pack leader waits behind the poachers' fence; a lever opens it.") }] },
      { v: 2, text: t("Die Wölfe sind fort. Sprich mit Hildegard.", "The wolves are gone. Talk to Hildegard."),
        goals: [{ text: t("Sprich mit Hildegard", "Talk to Hildegard"), at: { npc: "hildegard" },
          where: t("An ihrem Kräutergarten im Wilderwald, ganz im Westen.", "At her herb garden in the Wilderwald, far to the west.") }] },
      { v: 3, text: t("Hildegard begleitet dich.", "Hildegard travels with you.") },
    ],
    auto: [{ from: 1, if: { flag: "wolves" }, to: 2 }],
  },
  {
    id: "ritter", main: true, done: 3,
    name: t("Der Schwarze Ritter", "The Black Knight"),
    stages: [
      { v: 1, text: t("Der Schwarze Ritter hält Burg Mumpitz und sperrt die Straße nach Norden. Brich seine Wacht.",
          "The Black Knight holds Castle Mumpitz and bars the road north. Break his watch."),
        goals: [{ text: t("Besiege den Schwarzen Ritter in Burg Mumpitz", "Defeat the Black Knight in Castle Mumpitz"), at: { area: "burg" }, done: { flag: "ritter" },
          where: t("Nordwestlich vom Dorf hinter der Kahlen Höhe, am Ende der Burgstraße. Zur Turmtreppe führen zwei Druckplatten im Stall.",
            "Northwest of the village beyond the Bare Heights, at the end of the castle road. Two pressure plates in the stable open the stair to the keep.") }] },
      { v: 2, text: t("Der Schwarze Ritter ist gefallen. Erzähl es Karl.", "The Black Knight has fallen. Tell Karl."),
        goals: [{ text: t("Kehre zu Herbergsvater Karl zurück", "Return to Innkeeper Karl"), at: { npc: "karl" },
          where: t("Mitten in Puddlehold vor der Gesellenherberge.", "In the middle of Puddlehold outside the hostel.") }] },
      { v: 3, text: t("Akt I ist geschafft. Der Freibrief von Mumpitz steht im Wanderbuch.", "Act I is done. The Charter of Mumpitz is in your book.") },
    ],
    auto: [{ from: 0, if: { flag: "q.main", min: 4 }, to: 1 }, { from: 1, if: { flag: "ritter" }, to: 2 }],
  },
  {
    id: "felle", main: false, done: 3,
    name: t("Ein Fell für Hökerhans", "A Pelt for Hans"),
    stages: [
      { v: 1, text: t("Hökerhans will das graue Fell des Leitwolfs.", "Hawker Hans wants the pack leader's grey pelt."),
        goals: [{ text: t("Erschlag den Leitwolf im Wolfsbau", "Slay the pack leader in the wolves' den"), at: { area: "wolfsbau" }, done: { flag: "wolves" },
          where: t("Die Höhle ganz im Westen im Wilderwald.", "The cave far west in the Wilderwald.") }] },
      { v: 2, text: t("Bring Hökerhans das Fell.", "Bring Hans the pelt."),
        goals: [{ text: t("Sprich mit Krämer Hökerhans", "Talk to Hawker Hans"), at: { npc: "hoeker" },
          where: t("Mitten in Puddlehold neben der Herberge.", "In the middle of Puddlehold beside the hostel.") }] },
      { v: 3, text: t("Hökerhans hat sein Fell.", "Hans has his pelt.") },
    ],
    auto: [{ from: 1, if: { flag: "wolves" }, to: 2 }],
  },
  {
    id: "harnisch", main: false, done: 3,
    name: t("Der gestohlene Harnisch", "The Stolen Breastplate"),
    stages: [
      { v: 1, text: t("Der Schwarze Ritter trägt einen Harnisch, den er nie bezahlt hat. Ambosszahn will ihn zurück.",
          "The Black Knight wears a breastplate he never paid for. Anviltooth wants it back."),
        goals: [{ text: t("Besiege den Schwarzen Ritter in Burg Mumpitz", "Defeat the Black Knight in Castle Mumpitz"), at: { area: "burg" }, done: { flag: "ritter" },
          where: t("Nordwestlich vom Dorf hinter der Kahlen Höhe.", "Northwest of the village beyond the Bare Heights.") }] },
      { v: 2, text: t("Bring Ambosszahn den Harnisch.", "Bring Anviltooth the breastplate."),
        goals: [{ text: t("Sprich mit Schmied Ambosszahn", "Talk to Smith Anviltooth"), at: { npc: "schmied" },
          where: t("In der Schmiede von Puddlehold.", "At the smithy of Puddlehold.") }] },
      { v: 3, text: t("Ambosszahn hat seinen Harnisch wieder.", "Anviltooth has his breastplate back.") },
    ],
    auto: [{ from: 1, if: { flag: "ritter" }, to: 2 }],
  },
  {
    id: "jost", main: false, done: 3,
    name: t("Josts Ladung", "Jost's Load"),
    stages: [
      { v: 1, text: t("Raubritter haben Fuhrmann Jost die Ladung abgenommen. Befreie ihr Lager.", "Robber knights took Carter Jost's load. Free their camp."),
        goals: [{ text: t("Befreie das Raubritterlager", "Free the robber knights' camp"), at: { post: 2 }, done: { flag: "raub" },
          where: t("Beim Reisekatapult am Raubritterlager.", "At the robber camp travel catapult.") }] },
      { v: 2, text: t("Das Lager ist frei. Sag es Jost.", "The camp is free. Tell Jost."),
        goals: [{ text: t("Sprich mit Fuhrmann Jost", "Talk to Carter Jost"), at: { npc: "fuhrmann" },
          where: t("An der Landstraße südlich von Puddlehold, beim Reisekatapult.", "On the highway south of Puddlehold, by the travel catapult.") }] },
      { v: 3, text: t("Jost hat seine Ladung zurück.", "Jost has his load back.") },
    ],
    auto: [{ from: 1, if: { flag: "raub" }, to: 2 }],
  },
  {
    id: "glocke", main: false, done: 3,
    name: t("Die Kapellenglocke", "The Chapel Bell"),
    stages: [
      { v: 1, text: t("Die Zehnteintreiber haben Kaspars Kapellenglocke als Zehnt mitgenommen. Befreie das Zehntlager.",
          "The tithe collectors took Kaspar's chapel bell as tithe. Free the tithe camp."),
        goals: [{ text: t("Befreie das Zehntlager", "Free the tithe camp"), at: { post: 1 }, done: { flag: "zehnt" },
          where: t("Beim Reisekatapult am Zehntlager in den Matschauen, hinter der Furt.", "At the tithe camp travel catapult in the Mudmeadows, beyond the ford.") }] },
      { v: 2, text: t("Die Glocke liegt im Lager. Sag Kaspar Bescheid.", "The bell lies in the camp. Tell Kaspar."),
        goals: [{ text: t("Sprich mit Bruder Kaspar", "Talk to Brother Kaspar"), at: { npc: "kaspar" },
          where: t("An der Kapelle in Puddlehold.", "At the chapel in Puddlehold.") }] },
      { v: 3, text: t("Die Glocke läutet wieder.", "The bell rings again.") },
    ],
    auto: [{ from: 1, if: { flag: "zehnt" }, to: 2 }],
  },
  ...ACT2_QUESTS,
];
export const QUEST_BY_ID = Object.fromEntries(QUESTS.map((q) => [q.id, q]));

// ---------- people ----------

export const NPCS: NpcDef[] = [
  {
    id: "fuhrmann", name: t("Fuhrmann Jost", "Carter Jost"), sprite: "vill4", role: t("An der Landstraße", "On the Highway"),
    dialogue: {
      starts: [
        { if: { flag: "q.jost", min: 3 }, node: "jost_done" },
        { if: { flag: "q.jost", min: 2 }, node: "jost_back" },
        { if: { flag: "q.jost", min: 1 }, node: "jost_wait" },
        { if: { flag: "q.main" }, node: "again" },
        { node: "hello" },
      ],
      nodes: {
        hello: { who: "fuhrmann",
          text: t("Na, Geselle? Puddlehold liegt gleich nördlich. Karl in der Herberge nimmt jeden auf, der ein Wanderbuch hat.",
            "Well, journeyman? Puddlehold is just to the north. Karl at the hostel takes in anyone with a journeyman's book."),
          choices: [
            { text: t("Warum ist die Straße so trocken?", "Why is the road so dry?"), next: "dry" },
            { text: t("Danke, ich gehe.", "Thanks, I'm off."), next: null },
          ] },
        dry: { who: "fuhrmann", next: null,
          text: t("Seit der Zehntgraf die Große Schleuse gekauft hat, regnet es nur noch, wo gezahlt wird. Jetzt streiten sich Gänse und Ratten um die letzten Pfützen.",
            "Since the Tithe Count bought the Great Sluice, it only rains where money flows. Now geese and rats fight over the last puddles.") },
        again: { who: "fuhrmann",
          text: t("Karl hat dich genommen? Gut. Ich würde ja weiterfahren, aber mein Wagen ist leer. Raubritter.",
            "Karl took you in? Good. I'd move on, but my cart is empty. Robber knights."),
          choices: [
            { text: t("Ich hole dir die Ladung zurück.", "I'll get your load back."), effects: [{ set: "q.jost", v: 1 }], next: "jost_ask" },
            { text: t("Pech gehabt.", "Tough luck."), next: null },
          ] },
        jost_ask: { who: "fuhrmann", next: null,
          text: t("Ihr Lager ist oben auf der Kahlen Höhe, nordöstlich vom Dorf. Wenn du sie verjagst, liegt meine Ladung noch da. Hoffentlich auch das Bier.",
            "Their camp is up on the Bare Heights, northeast of the village. Chase them off and my load will still be there. Hopefully the beer too.") },
        jost_wait: { who: "fuhrmann", next: null, text: t("Die Raubritter sitzen noch auf meinen Fässern.", "The robber knights still sit on my barrels.") },
        jost_back: { who: "fuhrmann", next: null,
          effects: [{ set: "q.jost", v: 3 }, { taler: 90 }, { xp: 220 }, { item: "feet.boots", rarity: "rare" }],
          text: t("Alles da, sogar das Bier! Hier, die Stiefel hatte ich für den Markt. Du läufst mehr als ich.",
            "All there, even the beer! Here, I had these boots for the market. You walk more than I do.") },
        jost_done: { who: "fuhrmann", next: null, text: t("Die Achse hält, die Fässer auch. Gute Walz!", "The axle holds, the barrels too. Good travels!") },
      },
    },
  },
  {
    id: "karl", name: t("Herbergsvater Karl", "Innkeeper Karl"), sprite: "karl", role: t("Gesellenherberge", "Journeymen's Hostel"),
    dialogue: {
      starts: [
        { if: { berufung: null }, node: "hello" },
        // A guild but no errand (the talk was closed right after the choice in older builds).
        { if: { flag: "q.main", min: 0, max: 0 }, node: "task" },
        { if: { flag: "q.ritter", min: 3 }, node: "act_done" },
        { if: { flag: "q.ritter", min: 2 }, node: "knight_down" },
        { if: { flag: "q.main", min: 4 }, node: "after" },
        { node: "again" },
      ],
      nodes: {
        hello: { who: "karl", next: "hello2",
          text: t("Noch ein Geselle auf der Walz! Willkommen in Puddlehold, wo es nur noch regnet, wenn der Zehntgraf kassiert hat.",
            "Another journeyman on the road! Welcome to Puddlehold, where it only rains once the Tithe Count has been paid.") },
        hello2: { who: "karl",
          text: t("Zeig mir dein Wanderbuch. Leer? Na gut. Bei welcher Zunft hast du gelernt?", "Show me your book. Empty? Fine. Which guild trained you?"),
          choices: [
            { text: t("Landsknechte: Spieß und Kettenhemd.", "The pikemen: spear and chain mail."), effects: [{ berufung: "landsknecht" }, { set: "q.main", v: 1 }], next: "chosen" },
            { text: t("Wilderer: Bogen und leise Sohlen.", "The poachers: bow and soft soles."), effects: [{ berufung: "wilderer" }, { set: "q.main", v: 1 }], next: "chosen" },
            { text: t("Sterndeuter: Himmelskarten und Funken.", "The stargazers: sky charts and sparks."), effects: [{ berufung: "sterndeuter" }, { set: "q.main", v: 1 }], next: "chosen" },
            { text: t("Rattenfänger: Flöte und Gefolge.", "The rat catchers: flute and followers."), effects: [{ berufung: "rattenfaenger" }, { set: "q.main", v: 1 }], next: "chosen" },
            { text: t("Bader: Kräuter, Verband und Aderlass.", "The barber-surgeons: herbs, bandages and bloodletting."), effects: [{ berufung: "bader" }, { set: "q.main", v: 1 }], next: "chosen" },
          ] },
        chosen: { who: "karl", next: "task",
          text: t("Dachte ich mir. Hier, Werkzeug für die Walz. Ein Stempel pro Zunft, und das Buch gilt als Freibrief.",
            "Thought so. Here, tools for the road. One stamp per guild, and the book counts as a free pass.") },
        task: { who: "karl", effects: [{ set: "q.main", v: 1 }],
          text: t("Den ersten Stempel holst du dir bei Müller Mahlzahn. Seine Mühle steht still. Er wird froh sein über jede Hand.",
            "Get your first stamp from Miller Grindtooth. His mill stands still. He'll be glad of any hand."),
          choices: [
            { text: t("Was ist mit dem Regen los?", "What's wrong with the rain?"), next: "rain" },
            { text: t("Ich gehe zur Mühle.", "I'm off to the mill."), next: null },
          ] },
        rain: { who: "karl", next: null,
          text: t("Der Zehntgraf hat die Große Schleuse gekauft. Seitdem fließt das Wasser dahin, wo gezahlt wird. Die Pfützen wandern nachts. Frag nicht.",
            "The Tithe Count bought the Great Sluice. Since then water flows where money flows. The puddles wander at night. Don't ask.") },
        again: { who: "karl",
          text: t("Na, Geselle? Die Herberge steht dir offen.", "Well, journeyman? The hostel is open to you."),
          choices: [
            { text: t("Ich brauche meine Truhe.", "I need my chest."), effects: [{ open: "stash" }], next: null },
            { text: t("Was ist mit dem Regen los?", "What's wrong with the rain?"), next: "rain" },
            { text: t("Bis später.", "See you later."), next: null },
          ] },
        after: { who: "karl",
          text: t("Der erste Stempel! Aber die Straße nach Norden sperrt der Schwarze Ritter auf Burg Mumpitz. Solange er dort sitzt, kommt keine Walz weiter.",
            "Your first stamp! But the Black Knight of Castle Mumpitz bars the road north. As long as he sits there, no journeyman gets further."),
          choices: [
            { text: t("Ich gehe zur Burg.", "I'm off to the castle."), next: null },
            { text: t("Ich brauche meine Truhe.", "I need my chest."), effects: [{ open: "stash" }], next: null },
          ] },
        knight_down: { who: "karl", next: null,
          effects: [{ stamp: "mumpitz" }, { set: "q.ritter", v: 3 }, { taler: 300 }, { xp: 900 }, { item: "armor.plate", rarity: "epic" }],
          text: t("Der Schwarze Ritter, gefallen? Dann bekommst du den Freibrief von Mumpitz. Das Klostertal im Norden wartet, Geselle.",
            "The Black Knight, fallen? Then you get the Charter of Mumpitz. The cloister valley awaits, journeyman.") },
        act_done: { who: "karl",
          text: t("Ganz Puddlehold redet von dir. Der Weg ins Klostertal ist frei: über die Kahle Höhe nach Norden, an der Burg vorbei.",
            "All of Puddlehold talks of you. The way to the cloister valley is open: north over the Bare Heights, past the castle."),
          choices: [
            { text: t("Ich brauche meine Truhe.", "I need my chest."), effects: [{ open: "stash" }], next: null },
            { text: t("Bis später.", "See you later."), next: null },
          ] },
      },
    },
  },
  {
    id: "kaspar", name: t("Bruder Kaspar", "Brother Kaspar"), sprite: "vill3", role: t("Kapelle", "Chapel"),
    dialogue: {
      starts: [
        { if: { flag: "q.glocke", min: 2, max: 2 }, node: "bell_back" },
        { node: "hi" },
      ],
      nodes: {
        bell_back: { who: "kaspar", next: null,
          effects: [{ set: "q.glocke", v: 3 }, { taler: 80 }, { xp: 220 }, { item: "amulet.pilgrim", rarity: "rare" }, { heal: true }],
          text: t("Die Glocke! Ich höre sie schon läuten. Nimm das Pilgerzeichen, es hat mir oft den Weg gezeigt.",
            "The bell! I can hear it ringing already. Take the pilgrim's token; it has often shown me the way.") },
        bell: { who: "kaspar", next: null, effects: [{ set: "q.glocke", v: 1 }],
          text: t("Die Zehnteintreiber haben unsere Glocke als Zehnt genommen. Sie liegt in ihrem Lager in den Matschauen.",
            "The tithe collectors took our bell as tithe. It lies in their camp in the Mudmeadows.") },
        hi: { who: "kaspar",
          text: t("Der Herr segne dich. Für Wunden ist die Kapelle da, für Ablass der Händler nebenan. Ich empfehle die Kapelle.",
            "Bless you. The chapel is for wounds, the trader next door for indulgences. I recommend the chapel."),
          choices: [
            { text: t("Heil mich, Bruder.", "Heal me, Brother."), effects: [{ heal: true }], next: "healed" },
            { text: t("Was weißt du über die Matschauen?", "What do you know about the Mudmeadows?"), next: "rumour" },
            // The tithe camp lies beyond the ford, which drains once the water is decided.
            { if: { all: [{ flag: "q.glocke", min: 0, max: 0 }, { flag: "water" }] }, text: t("Warum läutet hier nichts?", "Why does nothing ring here?"), next: "bell" },
            { text: t("Gehab dich wohl.", "Farewell."), next: null },
          ] },
        healed: { who: "kaspar", next: null, text: t("Geh mit Gott, und geh nicht in die Pfützen.", "Go with God, and stay out of the puddles.") },
        rumour: { who: "kaspar", next: null,
          text: t("Der Schleusenvogt Zinsgrimm sitzt am Wehr und lässt nur durch, wer zahlt. Manche sagen, er hört auch auf Vernunft. Ich habe es nie erlebt.",
            "Sluice reeve Grimtax sits at the weir and lets through only those who pay. Some say he listens to reason. I've never seen it.") },
      },
    },
  },
  {
    id: "mahlzahn", name: t("Müller Mahlzahn", "Miller Grindtooth"), sprite: "vill5", role: t("Mühle", "Mill"),
    dialogue: {
      starts: [
        { if: { flag: "q.main", min: 4 }, node: "thanks" },
        { if: { flag: "q.main", min: 3 }, node: "reward" },
        { if: { flag: "q.main", min: 2 }, node: "waiting" },
        { if: { flag: "q.main", min: 1 }, node: "hello" },
        { node: "stranger" },
      ],
      nodes: {
        stranger: { who: "mahlzahn", next: null, text: t("Die Mühle steht. Komm wieder, wenn du was kannst.", "The mill is idle. Come back when you're good for something.") },
        hello: { who: "mahlzahn", next: "hello2",
          text: t("Karl schickt dich? Gut. Zwei Sorgen hab ich: Der Mühlbach ist trocken, und im Keller fressen die Ratten das letzte Korn.",
            "Karl sent you? Good. I've got two worries: the mill race is dry, and in the cellar the rats eat the last grain.") },
        hello2: { who: "mahlzahn", effects: [{ set: "q.main", v: 2 }],
          text: t("Das Wasser hält der Schleusenvogt in den Matschauen zurück, westlich vom Dorf. Und der Keller ist gleich hier, die Falltür hinter der Mühle.",
            "The sluice reeve holds back the water in the Mudmeadows, west of the village. And the cellar is right here, the trapdoor behind the mill."),
          choices: [
            { text: t("Ich kümmere mich darum.", "I'll see to it."), next: null },
            { text: t("Was springt für mich raus?", "What's in it for me?"), next: "pay" },
          ] },
        pay: { who: "mahlzahn", next: null, text: t("Der Stempel der Müllerzunft und ein Sack Taler. Und Brot, wenn die Mühle wieder läuft.", "The Millers' Guild stamp and a bag of thalers. And bread, once the mill turns again.") },
        waiting: { who: "mahlzahn", next: null,
          text: t("Wasser aus den Matschauen und die Ratten im Keller. Vorher gibt's keinen Stempel.", "Water from the Mudmeadows and the rats in the cellar. No stamp before that.") },
        reward: { who: "mahlzahn",
          text: t("Die Ratten sind weg, und das Wasser ist entschieden. Ob mir alles gefällt, ist eine andere Frage.", "The rats are gone and the water is settled. Whether I like all of it is another matter."),
          next: "reward2" },
        reward2: { who: "mahlzahn", next: null,
          effects: [{ stamp: "mueller" }, { set: "q.main", v: 4 }, { taler: 150 }, { xp: 400 }, { item: "weapon.hammer.war", rarity: "rare" }],
          text: t("Hier, der Stempel. Halt das Buch trocken, Geselle.", "Here's the stamp. Keep the book dry, journeyman.") },
        thanks: { who: "mahlzahn", next: null, text: t("Die Mühle läuft. Mehr oder weniger.", "The mill turns. More or less.") },
      },
    },
  },
  {
    id: "zinsgrimm", name: t("Schleusenvogt Zinsgrimm", "Sluice Reeve Grimtax"), sprite: "titheCount", role: t("Wehr der Matschauen", "Mudmeadow Weir"),
    dialogue: {
      starts: [
        { if: { flag: "vogt" }, node: "done" },
        { if: { flag: "q.main", min: 2 }, node: "hello" },
        { node: "away" },
      ],
      nodes: {
        away: { who: "zinsgrimm", next: null, text: t("Das Wehr gehört dem Zehntgrafen. Weitergehen.", "The weir belongs to the Tithe Count. Move along.") },
        hello: { who: "zinsgrimm",
          text: t("Wasser für die Mühle? Wasser kostet. Sechzig Taler, und ich schaue weg, während du das Rad drehst.",
            "Water for the mill? Water costs. Sixty thalers and I look away while you turn the wheel."),
          choices: [
            { text: t("Hier sind sechzig Taler.", "Here are sixty thalers."), check: { taler: 60 }, effects: [{ taler: -60 }, { set: "vogt", v: 1 }, { rep: "krone", v: 5 }], next: "paid" },
            { text: t("[Geist 15] Der Zehntgraf zahlt dich nach Pegel. Ohne Wasser kein Pegel, ohne Pegel kein Lohn.", "[Spirit 15] The Count pays you by water level. No water, no level, no wages."),
              check: { attr: "spi", min: 15 }, effects: [{ set: "vogt", v: 2 }, { xp: 150 }], next: "talked" },
            { text: t("[Kraft 15] Du kannst laufen oder schwimmen. Such es dir aus.", "[Strength 15] You can walk or swim. Your choice."),
              check: { attr: "str", min: 15 }, effects: [{ set: "vogt", v: 3 }, { rep: "krone", v: -10 }, { rep: "bauern", v: 5 }], next: "scared" },
            { text: t("Ich komme wieder.", "I'll be back."), next: null },
          ] },
        paid: { who: "zinsgrimm", next: null, text: t("Ein Vergnügen. Das Rad ist dort drüben. Wem du das Wasser gibst, ist mir gleich.", "A pleasure. The wheel is over there. Who you give the water to is no concern of mine.") },
        talked: { who: "zinsgrimm", next: null, text: t("Hm. Hm! Das ergibt Sinn. Mach auf, aber sag keinem, dass ich nachgedacht habe.", "Hm. Hm! That makes sense. Open it, but tell no one I thought about it.") },
        scared: { who: "zinsgrimm", next: null, text: t("Schon gut, schon gut! Ich hab nie hier gestanden.", "All right, all right! I was never here.") },
        done: { who: "zinsgrimm", next: null, text: t("Das Wehr ist frei. Lass mich in Ruhe.", "The weir is free. Leave me be.") },
      },
    },
  },
  {
    id: "krautkopf", name: t("Bauer Krautkopf", "Farmer Cabbagehead"), sprite: "vill1", role: t("Felder am Wehr", "Fields by the Weir"),
    dialogue: {
      starts: [
        { if: { flag: "water" }, node: "after" },
        { if: { flag: "vogt" }, node: "plea" },
        { node: "hello" },
      ],
      nodes: {
        hello: { who: "krautkopf", next: null,
          text: t("Der Vogt sitzt auf dem Wasser wie eine Henne auf dem Ei. Meine Rüben verdorren, und der Müller jammert auch.",
            "The reeve sits on the water like a hen on an egg. My turnips are drying out, and the miller moans too.") },
        plea: { who: "krautkopf",
          text: t("Du hast das Wehr frei? Dann hör zu: Wenn das Wasser zur Mühle geht, verdorrt mein Feld. Ein Winter ohne Rüben ist lang.",
            "You freed the weir? Then listen: if the water goes to the mill, my field dries up. A winter without turnips is long."),
          choices: [
            { text: t("Das Wasser geht zur Mühle. Ohne Mehl kein Brot.", "The water goes to the mill. No flour, no bread."),
              effects: [{ set: "water", v: 1 }, { rep: "bauern", v: -10 }, { pegel: "akt1", v: 1 }], next: "mill" },
            { text: t("Das Wasser geht auf die Felder.", "The water goes to the fields."),
              effects: [{ set: "water", v: 2 }, { rep: "bauern", v: 15 }, { pegel: "akt1", v: 1 }], next: "fields" },
            { text: t("[Geist 12] Wir stellen das Wehr halb: Die Mühle mahlt nachts, die Felder trinken am Tag.", "[Spirit 12] We set the weir halfway: the mill grinds at night, the fields drink by day."),
              check: { any: [{ attr: "spi", min: 12 }, { berufung: "sterndeuter" }] },
              effects: [{ set: "water", v: 3 }, { rep: "bauern", v: 10 }, { xp: 200 }, { pegel: "akt1", v: 1 }], next: "shared" },
          ] },
        mill: { who: "krautkopf", next: null, text: t("So ist das also. Dann esse ich eben Brot. Wenn ich es mir leisten kann.", "So that's how it is. Then I'll eat bread. If I can afford it.") },
        fields: { who: "krautkopf", next: null, effects: [{ item: "armor.leather", rarity: "rare" }],
          text: t("Gott vergelt's! Hier, das Wams meines Großvaters. Er hätte es dir auch gegeben.", "God bless you! Here, my grandfather's jerkin. He'd have given it to you too.") },
        shared: { who: "krautkopf", next: null, text: t("Halb und halb. Darauf wäre ich nie gekommen. Der Müller wird murren, aber er wird mahlen.", "Half and half. I'd never have thought of it. The miller will grumble, but he'll grind.") },
        after: { who: "krautkopf", next: null, text: t("Das Wasser fließt. Hinter der Furt geht's in den Wilderwald, falls du Kräuter suchst. Oder Wölfe.", "The water flows. Past the ford lies the Wilderwald, if you're after herbs. Or wolves.") },
      },
    },
  },
  {
    id: "hildegard", name: t("Hildegard", "Hildegard"), sprite: "hildegard", role: t("Kräuterfrau im Wilderwald", "Herbalist of the Wilderwald"),
    dialogue: {
      starts: [
        { if: { companion: "hildegard" }, node: "along" },
        { if: { flag: "q.hildegard", min: 2 }, node: "join" },
        { if: { flag: "q.hildegard", min: 1 }, node: "wait" },
        { node: "hello" },
      ],
      nodes: {
        hello: { who: "hildegard", next: "hello2",
          text: t("Leise! Hörst du sie? Wölfe. Sie haben sich im Bau neben meinem Kräutergarten eingenistet, seit der Bach trocken ist.",
            "Quiet! Hear them? Wolves. They've moved into the den beside my herb garden since the brook ran dry.") },
        hello2: { who: "hildegard", effects: [{ set: "q.hildegard", v: 1 }],
          text: t("Vertreib sie, und ich zeige dir, was man mit Schafgarbe alles flicken kann.", "Drive them off and I'll show you what yarrow can patch up."),
          choices: [
            { text: t("Ich kümmere mich um die Wölfe.", "I'll deal with the wolves."), next: null },
            { text: t("Warum ist der Bach trocken?", "Why is the brook dry?"), next: "brook" },
          ] },
        brook: { who: "hildegard", next: null,
          text: t("Weil oben am Wehr jemand entscheidet, wer Wasser verdient. Wasser verdient man nicht. Es fällt vom Himmel. Fiel.",
            "Because someone up at the weir decides who deserves water. You don't deserve water. It falls from the sky. It used to.") },
        wait: { who: "hildegard", next: null, text: t("Der Bau ist die Höhle im Nordwesten. Pass auf Graupelz auf, den Leitwolf.", "The den is the cave to the northwest. Mind Greycoat, the pack leader.") },
        join: { who: "hildegard",
          text: t("Der Garten ist frei. Du hast das Herz am rechten Fleck, auch wenn deine Verbände schief sitzen. Ich komme mit, ein Stück.",
            "The garden is free. Your heart's in the right place, even if your bandages sit crooked. I'll come along, for a while."),
          choices: [
            { text: t("Gern. Zu zweit wandert es sich besser.", "Gladly. Two walk better than one."), effects: [{ recruit: "hildegard" }, { set: "q.hildegard", v: 3 }, { xp: 250 }], next: "joined" },
            { text: t("Noch nicht. Ich gehe lieber allein.", "Not yet. I'd rather walk alone."), next: null },
          ] },
        joined: { who: "hildegard", next: null,
          text: t("Ich bleibe hinten und flicke dich. Über die Befehle (Taste T) sagst du mir, was ich tun soll.", "I'll stay back and patch you up. Use the orders (T key) to tell me what to do.") },
        along: { who: "hildegard", next: null, text: t("Ich bin da. Wohin geht's?", "I'm here. Where to?") },
      },
    },
  },
  {
    id: "hoeker", name: t("Krämer Hökerhans", "Hawker Hans"), sprite: "treasurer", role: t("Kramladen", "General store"),
    dialogue: {
      starts: [{ node: "hi" }],
      nodes: {
        hi: { who: "hoeker",
          text: t("Nägel, Salben, Schwerter mit nur einer Scharte! Alles ehrlich erworben, fast alles.",
            "Nails, salves, swords with only one notch! All honestly come by, nearly all."),
          choices: [
            { text: t("Zeig mir deine Ware.", "Show me your wares."), effects: [{ open: "shop" }], next: null },
            // The wolves' den lies beyond the ford as well.
            { if: { all: [{ flag: "q.felle", min: 0, max: 0 }, { flag: "water" }] }, text: t("Suchst du etwas Bestimmtes?", "Looking for anything special?"), next: "pelt" },
            { if: { flag: "q.felle", min: 2, max: 2 }, text: t("Hier ist das Fell des Leitwolfs.", "Here's the pack leader's pelt."), next: "pelt_paid" },
            { text: t("Ein andermal.", "Another time."), next: null },
          ] },
        pelt: { who: "hoeker", next: null, effects: [{ set: "q.felle", v: 1 }],
          text: t("Das Fell vom Leitwolf im Wolfsbau! Grau wie ein Wintermorgen. Die Damen im Klostertal zahlen jeden Preis dafür.",
            "The pelt of the pack leader in the wolves' den! Grey as a winter morning. The ladies of the cloister valley pay any price for it.") },
        pelt_paid: { who: "hoeker", next: null,
          effects: [{ set: "q.felle", v: 3 }, { taler: 140 }, { xp: 200 }, { item: "hands.rider", rarity: "rare" }],
          text: t("Prächtig! Hier, Taler und Handschuhe. Die Handschuhe sind fast neu.", "Splendid! Here, thalers and gloves. The gloves are nearly new.") },
      },
    },
  },
  {
    id: "schmied", name: t("Schmied Ambosszahn", "Smith Anviltooth"), sprite: "smithmaster", role: t("Schmiede", "Smithy"),
    dialogue: {
      starts: [{ node: "hi" }],
      nodes: {
        hi: { who: "schmied",
          text: t("Wenn es klappert, ist es kaputt. Wenn es nicht klappert, schlag ich so lange drauf, bis es passt.",
            "If it rattles, it's broken. If it doesn't, I hit it until it fits."),
          choices: [
            { text: t("Bessere meine Ausrüstung aus.", "Mend and improve my gear."), effects: [{ open: "smith" }], next: null },
            { if: { flag: "q.harnisch", min: 0, max: 0 }, text: t("Du siehst verärgert aus.", "You look annoyed."), next: "plate" },
            { if: { flag: "q.harnisch", min: 2, max: 2 }, text: t("Ich bringe den Harnisch des Schwarzen Ritters.", "I bring the Black Knight's breastplate."), next: "plate_back" },
            { text: t("Ein andermal.", "Another time."), next: null },
          ] },
        plate: { who: "schmied", next: null, effects: [{ set: "q.harnisch", v: 1 }],
          text: t("Der Schwarze Ritter! Hat meinen besten Harnisch bestellt, angezogen und nie bezahlt. Hol ihn mir aus Burg Mumpitz.",
            "The Black Knight! Ordered my best breastplate, put it on and never paid. Fetch it from Castle Mumpitz."),
          },
        plate_back: { who: "schmied", next: null,
          effects: [{ set: "q.harnisch", v: 3 }, { xp: 300 }, { item: "weapon.sword.short", rarity: "epic" }],
          text: t("Verbeult, aber meiner. Dafür schmiede ich dir eine Klinge, die nicht klappert.", "Dented, but mine. For that I'll forge you a blade that doesn't rattle.") },
      },
    },
  },
  {
    id: "kreuz_dorf", name: t("Reisekatapult von Puddlehold", "Puddlehold travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_dorf", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_strasse", name: t("Reisekatapult an der Landstraße", "Highway travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_strasse", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_wolf", name: t("Reisekatapult am Wolfslager", "Wolves' camp travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_wolf", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_zehnt", name: t("Reisekatapult am Zehntlager", "Tithe camp travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_zehnt", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_raub", name: t("Reisekatapult am Raubritterlager", "Robber camp travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_raub", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  ...ACT2_NPCS,
];
/** Signposts (fast travel; ids keep the old shrine prefix): `post` is the camp (MapDef.posts index) that must be freed first. */
export const SHRINES: { id: string; area: string; post: number | null }[] = [
  { id: "kreuz_dorf", area: "akt1", post: null },
  { id: "kreuz_strasse", area: "akt1", post: null },
  { id: "kreuz_wolf", area: "akt1", post: 0 },
  { id: "kreuz_zehnt", area: "akt1", post: 1 },
  { id: "kreuz_raub", area: "akt1", post: 2 },
  ...ACT2_SHRINES,
];

/** Shrines stand in the map as landmarks; they are never drawn or hidden as people. */
export const isShrine = (id: string) => id.startsWith("kreuz_");

export const NPC_BY_ID: Record<string, NpcDef> = Object.fromEntries(NPCS.map((n) => [n.id, n]));
