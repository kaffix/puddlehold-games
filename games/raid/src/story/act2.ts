// Act II of "Lande unter": the cloister valley around St Gumpert's Abbey, the Monks' Wood, the
// vineyards and the quarry with the troll cave. Every text DE first, EN second.
//
// q.kloster: 1 travel to the abbot, 2 the troll in the quarry, 3 back to the abbot, 4 done (end of act II).
//   troll: 1 once the cave troll is dead.
// Side quests, each 1 asked, 2 task done, 3 rewarded:
//   q.hopfen (Brother Hops, wilderer = poachers' camp freed), q.reben (Vintner Traudl, soeldner =
//   mercenary camp freed), q.zahn (Master Blockbeard, troll).

import type { NpcDef, QuestDef, T } from "./types";

const t = (de: string, en: string): T => ({ de, en });

export const ACT2_STAMPS: Record<string, T> = {
  steinmetz: t("Steinmetzzunft", "Stonemasons' Guild"),
};

export const ACT2_QUESTS: QuestDef[] = [
  {
    id: "kloster", main: true, done: 4,
    name: t("Steine für Sankt Gumpert", "Stones for St Gumpert"),
    stages: [
      { v: 1, text: t("Hinter der Kahlen Höhe liegt das Klostertal. Melde dich bei Abt Wanst in Sankt Gumpert.",
          "Beyond the Bare Heights lies the cloister valley. Report to Abbot Paunch at St Gumpert's."),
        goals: [{ text: t("Sprich mit Abt Wanst", "Talk to Abbot Paunch"), at: { npc: "abt" },
          where: t("Im Klosterhof von Sankt Gumpert, mitten im Klostertal. Aus Puddlehold nach Norden über die Kahle Höhe.",
            "In the yard of St Gumpert's, in the middle of the cloister valley. North from Puddlehold over the Bare Heights.") }] },
      { v: 2, text: t("Ein Höhlentroll hat den Steinbruch besetzt. Ohne Steine verfällt die Klostermauer. Erschlag den Troll.",
          "A cave troll took the quarry. Without stone the abbey wall crumbles. Slay the troll."),
        goals: [{ text: t("Erschlag den Höhlentroll in seiner Höhle", "Slay the cave troll in his cave"), at: { area: "trollhoehle" }, done: { flag: "troll" },
          where: t("Ganz oben im Steinbruch, nordöstlich des Klosters. Der Zaun vor der Trollhöhle öffnet sich, wenn auf beiden Druckplatten eine Kiste Bruchsteine steht.",
            "At the top of the quarry, northeast of the abbey. The fence before the troll cave opens once a crate of rubble stands on both pressure plates.") }] },
      { v: 3, text: t("Der Troll ist tot. Berichte Abt Wanst.", "The troll is dead. Report to Abbot Paunch."),
        goals: [{ text: t("Kehre zu Abt Wanst zurück", "Return to Abbot Paunch"), at: { npc: "abt" },
          where: t("Im Klosterhof von Sankt Gumpert.", "In the yard of St Gumpert's.") }] },
      { v: 4, text: t("Akt II ist geschafft. Der Stempel der Steinmetzzunft steht im Wanderbuch.", "Act II is done. The Stonemasons' Guild stamp is in your book.") },
    ],
    auto: [{ from: 0, if: { flag: "q.ritter", min: 3 }, to: 1 }, { from: 2, if: { flag: "troll" }, to: 3 }],
  },
  {
    id: "hopfen", main: false, done: 3,
    name: t("Bruder Hopfens Hopfen", "Brother Hops' Hops"),
    stages: [
      { v: 1, text: t("Wilderer haben die Hopfensäcke des Klosters gestohlen. Befreie ihr Lager im Mönchswald.",
          "Poachers stole the abbey's sacks of hops. Free their camp in the Monks' Wood."),
        goals: [{ text: t("Befreie das Wildererlager", "Free the poachers' camp"), at: { post: 1, area: "akt2" }, done: { flag: "wilderer" },
          where: t("Im Mönchswald westlich des Klosters, über den Fluss und dann nach Süden.", "In the Monks' Wood west of the abbey, over the river and then south.") }] },
      { v: 2, text: t("Der Hopfen ist zurück. Sag Bruder Hopfen Bescheid.", "The hops are back. Tell Brother Hops."),
        goals: [{ text: t("Sprich mit Bruder Hopfen", "Talk to Brother Hops"), at: { npc: "hopfen" },
          where: t("Bei den Fässern im Klosterhof.", "By the barrels in the abbey yard.") }] },
      { v: 3, text: t("Im Kloster wird wieder gebraut.", "The abbey brews again.") },
    ],
    auto: [{ from: 1, if: { flag: "wilderer" }, to: 2 }],
  },
  {
    id: "reben", main: false, done: 3,
    name: t("Traudls Weinberg", "Traudl's Vineyard"),
    stages: [
      { v: 1, text: t("Söldner lagern im Weinberg und trinken die Ernte. Vertreib sie.", "Mercenaries camp in the vineyard and drink the harvest. Drive them off."),
        goals: [{ text: t("Befreie das Söldnerlager", "Free the mercenary camp"), at: { post: 0, area: "akt2" }, done: { flag: "soeldner" },
          where: t("In den Weinbergen östlich des Klosters, oben am Hang.", "In the vineyards east of the abbey, up the slope.") }] },
      { v: 2, text: t("Die Söldner sind fort. Sag es Traudl.", "The mercenaries are gone. Tell Traudl."),
        goals: [{ text: t("Sprich mit Winzerin Traudl", "Talk to Vintner Traudl"), at: { npc: "traudl" },
          where: t("Unten in den Weinbergen, östlich des Klosters.", "Down in the vineyards, east of the abbey.") }] },
      { v: 3, text: t("Traudl hat ihren Weinberg wieder.", "Traudl has her vineyard back.") },
    ],
    auto: [{ from: 1, if: { flag: "soeldner" }, to: 2 }],
  },
  {
    id: "zahn", main: false, done: 3,
    name: t("Ein Trollzahn für Quaderbart", "A Troll's Tooth for Blockbeard"),
    stages: [
      { v: 1, text: t("Meister Quaderbart will einen Zahn des Höhlentrolls. Härter als jeder Meißel, sagt er.", "Master Blockbeard wants a tooth of the cave troll. Harder than any chisel, he says."),
        goals: [{ text: t("Erschlag den Höhlentroll", "Slay the cave troll"), at: { area: "trollhoehle" }, done: { flag: "troll" },
          where: t("Hinter dem Zaun im Steinbruch.", "Behind the fence in the quarry.") }] },
      { v: 2, text: t("Bring Quaderbart den Zahn.", "Bring Blockbeard the tooth."),
        goals: [{ text: t("Sprich mit Meister Quaderbart", "Talk to Master Blockbeard"), at: { npc: "quaderbart" },
          where: t("Am Rand des Steinbruchs, nördlich des Klosters.", "At the edge of the quarry, north of the abbey.") }] },
      { v: 3, text: t("Quaderbart meißelt mit Trollzahn.", "Blockbeard carves with a troll's tooth.") },
    ],
    auto: [{ from: 1, if: { flag: "troll" }, to: 2 }],
  },
];

export const ACT2_NPCS: NpcDef[] = [
  {
    id: "abt", name: t("Abt Wanst", "Abbot Paunch"), sprite: "abbot", role: t("Kloster Sankt Gumpert", "St Gumpert's Abbey"),
    dialogue: {
      starts: [
        { if: { flag: "q.kloster", min: 4 }, node: "after" },
        { if: { flag: "q.kloster", min: 3 }, node: "reward" },
        { if: { flag: "q.kloster", min: 2 }, node: "waiting" },
        { if: { flag: "q.kloster", min: 1 }, node: "hello" },
        { node: "early" },
      ],
      nodes: {
        early: { who: "abt", next: null, text: t("Ein Wanderer? Setz dich, iss, und dann geh. Wir haben eigene Sorgen.", "A traveller? Sit, eat, and then go. We have worries of our own.") },
        hello: { who: "abt", next: "hello2",
          text: t("Der Bezwinger des Schwarzen Ritters! Willkommen in Sankt Gumpert. Du kommst wie gerufen.",
            "The one who beat the Black Knight! Welcome to St Gumpert's. You come as if called.") },
        hello2: { who: "abt", effects: [{ set: "q.kloster", v: 2 }],
          text: t("Im Steinbruch haust ein Höhlentroll. Seitdem bricht keiner mehr Stein, und unsere Mauer bröckelt. Quaderbart weiß, wie man in den Bruch kommt.",
            "A cave troll lives in the quarry. Since then nobody cuts stone, and our wall crumbles. Blockbeard knows how to get into the pit."),
          choices: [
            { text: t("Ich kümmere mich um den Troll.", "I'll deal with the troll."), next: null },
            { text: t("Warum baut ihr keinen Zaun?", "Why not build a fence?"), next: "fence" },
          ] },
        fence: { who: "abt", next: null,
          text: t("Haben wir. Der Troll hat ihn umgedreht und sperrt jetzt uns aus. Er ist dümmer als ein Stein, aber stärker als zwanzig Mönche.",
            "We did. The troll turned it round and now locks us out. He's dumber than a rock but stronger than twenty monks.") },
        waiting: { who: "abt", next: null, text: t("Der Troll sitzt noch im Bruch. Die Mauer wartet nicht.", "The troll still sits in the pit. The wall won't wait.") },
        reward: { who: "abt", next: null,
          effects: [{ stamp: "steinmetz" }, { set: "q.kloster", v: 4 }, { taler: 400 }, { xp: 1400 }, { item: "head.pot", rarity: "epic" }],
          text: t("Der Troll ist tot? Dann klingen bald wieder die Meißel. Hier, der Stempel der Steinmetzzunft und ein Helm aus unserer Rüstkammer.",
            "The troll is dead? Then the chisels ring again soon. Here, the Stonemasons' Guild stamp and a helmet from our armoury.") },
        after: { who: "abt", next: null,
          text: t("Die Mauer steht wieder. Hinter dem Tal führt der Pass zu den Raubrittern. Aber das ist eine andere Geschichte.",
            "The wall stands again. Beyond the valley the pass leads to the robber knights. But that's another story.") },
      },
    },
  },
  {
    id: "hopfen", name: t("Bruder Hopfen", "Brother Hops"), sprite: "vill3", role: t("Klosterbrauerei", "Abbey brewery"),
    dialogue: {
      starts: [
        { if: { flag: "q.hopfen", min: 3 }, node: "done" },
        { if: { flag: "q.hopfen", min: 2 }, node: "back" },
        { if: { flag: "q.hopfen", min: 1 }, node: "wait" },
        { node: "hi" },
      ],
      nodes: {
        hi: { who: "hopfen",
          text: t("Ein Kloster ohne Bier ist wie ein Brunnen ohne Wasser. Und beides haben wir gerade.", "An abbey without beer is like a well without water. And we have both right now."),
          choices: [
            { text: t("Was ist passiert?", "What happened?"), effects: [{ set: "q.hopfen", v: 1 }], next: "ask" },
            { text: t("Prost trotzdem.", "Cheers anyway."), next: null },
          ] },
        ask: { who: "hopfen", next: null,
          text: t("Wilderer im Mönchswald haben unsere Hopfensäcke geklaut. Sie lagern westlich hinter dem Fluss.", "Poachers in the Monks' Wood stole our sacks of hops. They camp west beyond the river.") },
        wait: { who: "hopfen", next: null, text: t("Ohne Hopfen kein Bier. Ohne Bier keine Andacht. Fast.", "No hops, no beer. No beer, no prayers. Nearly.") },
        back: { who: "hopfen", next: null,
          effects: [{ set: "q.hopfen", v: 3 }, { taler: 120 }, { xp: 400 }, { item: "belt.leather", rarity: "rare" }],
          text: t("Mein Hopfen! Nimm den Gürtel, er hat schon drei Fastenzeiten überlebt.", "My hops! Take the belt, it has survived three Lents.") },
        done: { who: "hopfen", next: null, text: t("Das erste Fass gehört dir. Das zweite auch, wenn du nicht hinsiehst.", "The first barrel is yours. The second too, if you don't look.") },
      },
    },
  },
  {
    id: "traudl", name: t("Winzerin Traudl", "Vintner Traudl"), sprite: "vill6", role: t("Weinberge", "Vineyards"),
    dialogue: {
      starts: [
        { if: { flag: "q.reben", min: 3 }, node: "done" },
        { if: { flag: "q.reben", min: 2 }, node: "back" },
        { if: { flag: "q.reben", min: 1 }, node: "wait" },
        { node: "hi" },
      ],
      nodes: {
        hi: { who: "traudl",
          text: t("Siehst du die Zelte oben am Hang? Söldner. Sie trinken meine Ernte, bevor sie Wein werden kann.", "See the tents up the slope? Mercenaries. They drink my harvest before it can become wine."),
          choices: [
            { text: t("Ich vertreibe sie.", "I'll drive them off."), effects: [{ set: "q.reben", v: 1 }], next: "thanks" },
            { text: t("Nicht mein Krieg.", "Not my war."), next: null },
          ] },
        thanks: { who: "traudl", next: null, text: t("Pass auf ihre Armbrüste auf. Und auf ihren Atem.", "Mind their crossbows. And their breath.") },
        wait: { who: "traudl", next: null, text: t("Sie sind noch da. Ich höre sie singen. Schlecht.", "They're still there. I can hear them sing. Badly.") },
        back: { who: "traudl", next: null,
          effects: [{ set: "q.reben", v: 3 }, { taler: 150 }, { xp: 400 }, { item: "ring.carnelian", rarity: "rare" }],
          text: t("Endlich Ruhe am Hang! Der Ring war meiner Mutter. Sie hätte gewollt, dass er jemandem Glück bringt.", "Peace on the slope at last! The ring was my mother's. She'd have wanted it to bring someone luck.") },
        done: { who: "traudl", next: null, text: t("Dieses Jahr wird ein guter Jahrgang. Komm zur Lese!", "This year will be a good vintage. Come to the harvest!") },
      },
    },
  },
  {
    id: "quaderbart", name: t("Meister Quaderbart", "Master Blockbeard"), sprite: "vill5", role: t("Steinbruch", "Quarry"),
    dialogue: {
      starts: [
        { if: { flag: "q.zahn", min: 3 }, node: "done" },
        { if: { flag: "q.zahn", min: 2 }, node: "back" },
        { node: "hi" },
      ],
      nodes: {
        hi: { who: "quaderbart",
          text: t("Der Troll hat unseren Zaun vor seine Höhle gestellt. Das Tor geht nur auf, wenn auf beiden Platten eine Kiste Bruchsteine steht. Hat der Abt so gebaut. Der Abt baut komisch.",
            "The troll put our fence in front of his cave. The gate only opens when a crate of rubble stands on both plates. The abbot built it like that. The abbot builds oddly."),
          choices: [
            { text: t("Wie bekomme ich die Kisten auf die Platten?", "How do I get the crates onto the plates?"), next: "push" },
            { if: { flag: "q.zahn", min: 0, max: 0 }, text: t("Brauchst du sonst etwas?", "Need anything else?"), next: "tooth" },
            { text: t("Danke.", "Thanks."), next: null },
          ] },
        push: { who: "quaderbart", next: null,
          text: t("Heb eine Kiste auf, trag sie auf die Platte und stell sie dort ab. Mehr Kunst ist da nicht.",
            "Lift a crate, carry it onto the plate and set it down there. There's no more art to it.") },
        tooth: { who: "quaderbart", next: null, effects: [{ set: "q.zahn", v: 1 }],
          text: t("Bring mir einen Trollzahn. Damit meißle ich dir Wasserspeier, dass die Mönche beten.", "Bring me a troll's tooth. With it I'll carve gargoyles that make the monks pray.") },
        back: { who: "quaderbart", next: null,
          effects: [{ set: "q.zahn", v: 3 }, { xp: 450 }, { item: "weapon.hammer.war", rarity: "epic" }],
          text: t("Was für ein Zahn! Hier, mein alter Hammer. Er hat mehr Steine gespalten als du Wölfe.", "What a tooth! Here, my old hammer. It has split more stones than you have wolves.") },
        done: { who: "quaderbart", next: null, text: t("Die Mauer wächst. Stein für Stein.", "The wall grows. Stone by stone.") },
      },
    },
  },
  {
    id: "kreuz_kloster", name: t("Reisekatapult von Sankt Gumpert", "St Gumpert's travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_kloster", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_soeldner", name: t("Reisekatapult an den Weinbergen", "Vineyard travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_soeldner", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
  {
    id: "kreuz_wilderer", name: t("Reisekatapult im Mönchswald", "Monks' Wood travel catapult"), sprite: "wegkreuz", role: t("Reisekatapult", "Travel catapult"),
    dialogue: { starts: [{ node: "pray" }], nodes: { pray: { who: "kreuz_wilderer", next: null, text: t("Der Wurfarm ist gespannt, das Heu liegt bereit.", "The throwing arm is spanned, the hay is ready.") } } },
  },
];

export const ACT2_SHRINES: { id: string; area: string; post: number | null }[] = [
  { id: "kreuz_kloster", area: "akt2", post: null },
  { id: "kreuz_soeldner", area: "akt2", post: 0 },
  { id: "kreuz_wilderer", area: "akt2", post: 1 },
];
