// Chronicle texts: one true historical line and one cheeky line per enemy, the origin of every
// item (where such a thing was really made) and a short tale for each legendary.
// German first, English second, as everywhere.

type T = { de: string; en: string };
const t = (de: string, en: string): T => ({ de, en });

export interface EnemyLore {
  /** A short, true historical note. */
  fact: T;
  /** A cheeky line in the game's feudal humour. */
  quip: T;
}

export const ENEMY_LORE: Record<string, EnemyLore> = {
  peasant: {
    fact: t("Fronbauern schuldeten dem Grundherrn Arbeitstage auf seinen Feldern, oft drei pro Woche.", "Serfs owed their lord days of labour on his fields, often three a week."),
    quip: t("„Drei Tage für den Herrn, drei für mich, und sonntags kämpf ich für ihn. Toll.“", "\"Three days for the lord, three for me, and on Sundays I fight for him. Great.\""),
  },
  rat: {
    fact: t("Die Pest von 1347 bis 1351 tötete etwa ein Drittel der Menschen in Europa. Flöhe auf Ratten trugen sie.", "The plague of 1347 to 1351 killed about a third of Europe. Fleas on rats carried it."),
    quip: t("Zahlt keine Steuern, frisst trotzdem das Korn des Königs.", "Pays no taxes, still eats the king's grain."),
  },
  landsknecht: {
    fact: t("Landsknechte waren deutsche Söldner um 1500. Ihre geschlitzte, bunte Kleidung war vom Kleiderverbot befreit.", "Landsknechte were German mercenaries around 1500. Their slashed, colourful clothes were exempt from dress laws."),
    quip: t("Kämpft für jeden, der zahlt. Heute zahlt der Usurpator. Morgen vielleicht du.", "Fights for whoever pays. Today the Usurper pays. Tomorrow maybe you."),
  },
  poacher: {
    fact: t("Wild im Herrenwald gehörte dem Adel. Auf Wilderei stand oft Blenden oder der Galgen.", "Game in the lord's forest belonged to the nobles. Poaching could cost an eye or the gallows."),
    quip: t("„Der Hirsch ist mir vor den Pfeil gelaufen, ehrlich.“", "\"The stag ran into my arrow, honestly.\""),
  },
  monk: {
    fact: t("Klöster brauten Bier, auch weil es als Fastenspeise erlaubt war. Mancher Mönch trank fünf Liter am Tag.", "Monasteries brewed beer, partly because it was allowed while fasting. Some monks drank five litres a day."),
    quip: t("Wirft Flaschen. Volle. Das ist fast das Schlimmste daran.", "Throws bottles. Full ones. That is almost the worst part."),
  },
  wolf: {
    fact: t("In Mitteleuropa gab es bis ins 19. Jahrhundert Wolfsjäger, die pro Fell eine Prämie bekamen.", "Central Europe had wolf hunters into the 19th century, paid a bounty per pelt."),
    quip: t("Steht im Dienst niemandes. Nur seines Magens.", "Serves nobody. Only its stomach."),
  },
  goose: {
    fact: t("Gänse bewachten Höfe besser als Hunde. Schon die Gänse des Kapitols sollen Rom 390 v. Chr. gewarnt haben.", "Geese guarded farms better than dogs. The Capitoline geese supposedly warned Rome in 390 BC."),
    quip: t("Kein Rang, kein Sold, keine Gnade.", "No rank, no pay, no mercy."),
  },
  raubritter: {
    fact: t("Raubritter verlangten im 14. und 15. Jahrhundert Wegzoll mit dem Schwert. Der Kaiser ließ viele Burgen schleifen.", "Robber knights took tolls by the sword in the 14th and 15th centuries. The emperor razed many of their castles."),
    quip: t("Nennt es nicht Raub. Er nennt es „Wegpflege“.", "Don't call it robbery. He calls it \"road maintenance\"."),
  },
  troll: {
    fact: t("Köhler lebten wochenlang im Wald bei ihren Meilern und galten in den Dörfern als wilde, riesige Leute.", "Charcoal burners lived for weeks in the woods by their kilns and were thought of as wild, huge folk."),
    quip: t("Wäscht sich einmal im Jahr. Ob er will oder nicht.", "Washes once a year. Whether he likes it or not."),
  },
  guard: {
    fact: t("Torwachen trugen große Setzschilde. Hinter einer Pavese konnte ein ganzer Mann stehen.", "Gate guards carried big standing shields. A whole man could stand behind a pavise."),
    quip: t("Sein Schild ist größer als seine Meinung. Beides ist schwer zu bewegen.", "His shield is bigger than his opinion. Both are hard to move."),
  },
  catapult: {
    fact: t("Die Blide, ein Gegengewichtskatapult, warf Steine von über 100 kg mehr als 200 m weit.", "The trebuchet, a counterweight engine, threw stones over 100 kg more than 200 m."),
    quip: t("Die einzige Belagerungswaffe, die nie nach Sold fragt.", "The only siege engine that never asks for pay."),
  },
  raider: {
    fact: t("Karawanen zahlten Beduinenstämmen Schutzgeld, damit genau diese sie nicht überfielen.", "Caravans paid desert tribes for protection, so that exactly those tribes would not raid them."),
    quip: t("„Schutzgeld ist kein Überfall. Es ist eine Versicherung.“", "\"Protection money isn't a raid. It's insurance.\""),
  },
  scorpion: {
    fact: t("Der Gelbe Mittelmeerskorpion lebt bis heute in Nordafrika und dem Nahen Osten. Sein Stich ist gefährlich.", "The deathstalker scorpion still lives in North Africa and the Middle East. Its sting is dangerous."),
    quip: t("Klein, gelb, beleidigt.", "Small, yellow, offended."),
  },
  camel: {
    fact: t("Kamelreiter dienten im Osmanischen Reich als Boten und Kundschafter. Ein Kamel schafft 40 km am Tag.", "Camel riders served the Ottomans as couriers and scouts. A camel covers 40 km a day."),
    quip: t("Das Kamel spuckt. Der Reiter auch, wenn er verliert.", "The camel spits. So does the rider when he loses."),
  },
  knifer: {
    fact: t("Gaukler auf den Basaren zeigten Messerwerfen schon im Mittelalter, oft mit einem Gehilfen als Zielscheibe.", "Bazaar entertainers threw knives in the Middle Ages, often at an assistant."),
    quip: t("Sein letzter Gehilfe hat gekündigt. Mit einem Loch im Turban.", "His last assistant quit. With a hole in his turban."),
  },
  charmer: {
    fact: t("Schlangenbeschwörer spielen die Pungi-Flöte. Die Schlange folgt dabei der Bewegung, nicht dem Ton: sie ist taub.", "Snake charmers play the pungi. The snake follows the movement, not the tune: it is deaf."),
    quip: t("Die Schlange hört ihn nicht. Er tut trotzdem so.", "The snake can't hear him. He pretends anyway."),
  },
  snake: {
    fact: t("Die Hornviper lebt in Wüsten Nordafrikas und gräbt sich bis zu den Augen in den Sand ein.", "The horned viper lives in North African deserts and buries itself in sand up to the eyes."),
    quip: t("Hat keine Beine und trotzdem einen Vorsprung.", "Has no legs and still a head start."),
  },
  mummy: {
    fact: t("Grabwächter bewachten Mausoleen und Grabstiftungen, bezahlt aus den Einnahmen eines frommen Stiftungsguts.", "Tomb keepers guarded mausoleums, paid from the income of a pious endowment."),
    quip: t("Seit vierzig Jahren im Dienst. Seit dreißig im Ruhestand. Merkt keiner.", "Forty years on duty. Thirty of them retired. Nobody noticed."),
  },
  wraith: {
    fact: t("Die Nizariten auf Burg Alamut waren im 12. Jahrhundert für gezielte Anschläge gefürchtet.", "The Nizaris of Alamut castle were feared for targeted killings in the 12th century."),
    quip: t("Halbe Stelle, voller Dolch.", "Half a job, a whole dagger."),
  },
  palaceguard: {
    fact: t("Die Janitscharen waren die Leibtruppe des Sultans, mit eigener Militärkapelle, der Mehter.", "The Janissaries were the Sultan's household troops, with their own military band, the mehter."),
    quip: t("Steht seit Stunden still. Atmet aber, versprochen.", "Has stood still for hours. Is breathing though, promise."),
  },
  corsair: {
    fact: t("Korsaren aus Algier und Tunis kaperten Schiffe im ganzen Mittelmeer, oft mit einem Freibrief des Sultans.", "Corsairs from Algiers and Tunis seized ships across the Mediterranean, often with a licence from the Sultan."),
    quip: t("Hat ein Holzbein, eine Augenklappe und Schulden in vier Häfen.", "Has a peg leg, an eye patch and debts in four harbours."),
  },
  croc: {
    fact: t("Nilkrokodile lebten bis ins Mittelalter im ganzen Niltal, sogar bis zum Delta.", "Nile crocodiles lived along the whole Nile into the Middle Ages, even down to the delta."),
    quip: t("Lächelt immer. Ist nie freundlich gemeint.", "Always smiling. Never meant kindly."),
  },
  dervish: {
    fact: t("Sufi-Derwische des Mevlevi-Ordens drehen sich im Tanz um sich selbst, um Gott nahe zu kommen.", "Sufi dervishes of the Mevlevi order whirl in their dance to come close to God."),
    quip: t("Heilt seine Freunde und dreht sich dabei. Dir wird schon vom Zusehen schwindlig.", "Heals his friends while spinning. You get dizzy just watching."),
  },
  djinnling: {
    fact: t("Herrscher hatten Doppelgänger: Saladin soll Attentätern so mehr als einmal entgangen sein.", "Rulers used body doubles: Saladin is said to have escaped assassins this way more than once."),
    quip: t("Sieht aus wie der Chef, kämpft wie der Praktikant.", "Looks like the boss, fights like the intern."),
  },
  ashigaru: {
    fact: t("Ashigaru waren leichte Fußsoldaten. Ab 1543 trugen viele von ihnen Luntenschlossgewehre.", "Ashigaru were light foot soldiers. From 1543 many of them carried matchlock guns."),
    quip: t("Kämpft für eine Schale Reis. Mittags ist er unschlagbar.", "Fights for a bowl of rice. Around lunchtime he is unbeatable."),
  },
  ninja: {
    fact: t("Shinobi aus Iga und Kōga dienten als Kundschafter und Brandstifter, selten als die schwarzen Gestalten der Legenden.", "Shinobi from Iga and Kōga served as scouts and arsonists, rarely as the black-clad figures of legend."),
    quip: t("Hat sich so gut versteckt, dass ihn sein Sold nie gefunden hat.", "Hid so well that his wages never found him."),
  },
  yumi: {
    fact: t("Der japanische Yumi ist über zwei Meter lang und wird unterhalb der Mitte gegriffen.", "The Japanese yumi is over two metres long and gripped below its middle."),
    quip: t("Sein Bogen ist größer als er. Er erzählt es jedem.", "His bow is taller than he is. He tells everyone."),
  },
  samurai: {
    fact: t("Samurai lebten nach Pflichten gegenüber ihrem Herrn. Bushidō als festen Kodex schrieb man erst später auf.", "Samurai lived by duty to their lord. Bushidō as a fixed code was only written down later."),
    quip: t("Pariert alles außer einer guten Ausrede.", "Parries everything except a good excuse."),
  },
  kappa: {
    fact: t("Ikki waren Bauernaufstände. 1488 vertrieben Bauern in Kaga ihren Fürsten und regierten sich fast 100 Jahre selbst.", "Ikki were peasant leagues. In 1488 the farmers of Kaga drove out their lord and ruled themselves for almost 100 years."),
    quip: t("„Steuern? Nie gehört. Ich bin nur zum Reisernten hier.“", "\"Taxes? Never heard of them. I'm only here for the rice.\""),
  },
  kitsune: {
    fact: t("Kunoichi heißt weiblicher Shinobi. Frauen kamen als Wanderpriesterinnen oder Händlerinnen an jeden Hof.", "Kunoichi means female shinobi. Women got into any court as wandering priestesses or merchants."),
    quip: t("Puff, weg. Puff, da. Puff, deine Geldbörse ist weg.", "Puff, gone. Puff, back. Puff, your purse is gone."),
  },
  tengu: {
    fact: t("Sōhei waren Kriegermönche großer Tempel wie des Enryaku-ji, die mit der Naginata in die Hauptstadt zogen.", "Sōhei were warrior monks of great temples like Enryaku-ji, who marched on the capital with naginata."),
    quip: t("Betet vor dem Kampf. Für dich.", "Prays before the fight. For you."),
  },
  oni: {
    fact: t("Sumō war schon im 8. Jahrhundert Teil der Erntefeste am Kaiserhof.", "Sumo was part of the harvest festivals at the imperial court as early as the 8th century."),
    quip: t("Auf Diät seit Dienstag. Heute ist Dienstag.", "On a diet since Tuesday. Today is Tuesday."),
  },
  lanternghost: {
    fact: t("In Edo patrouillierten Nachtwächter mit Laternen und Klappern. Licht war die beste Wache gegen Diebe.", "In Edo night watchmen patrolled with lanterns and clappers. Light was the best guard against thieves."),
    quip: t("Hat Angst vor dem Licht. Und vor Rechnungen.", "Afraid of the light. And of bills."),
  },
  monkhealer: {
    fact: t("Yamabushi waren Bergasketen, die als Heiler und Kräuterkundige durch die Dörfer zogen.", "Yamabushi were mountain ascetics who wandered the villages as healers and herbalists."),
    quip: t("Heilt alles, nur nicht seine Laune.", "Heals everything except his mood."),
  },
  foximage: {
    fact: t("Strohpuppen in Rüstung sollten auf Burgmauern mehr Verteidiger vortäuschen.", "Straw dummies in armour were set on castle walls to fake more defenders."),
    quip: t("Ein Schlag, und es ist nur noch Stroh. War es vorher auch.", "One hit and it's just straw. It was before, too."),
  },
  thief: {
    fact: t("Auf Jahrmärkten arbeiteten Taschendiebe oft zu dritt: einer lenkt ab, einer greift, einer rennt.", "At fairs pickpockets often worked in threes: one distracts, one grabs, one runs."),
    quip: t("Lacht beim Weglaufen. Nicht mehr lange.", "Laughs while running. Not for long."),
  },
  boss_reeve: {
    fact: t("Vögte verwalteten Burgen und Brücken für ihren Herrn und trieben Zoll und Steuern ein.", "Reeves ran castles and bridges for their lord and collected tolls and taxes."),
    quip: t("Nimmt Brückenzoll. Auch von Fischen, die drunter durchschwimmen.", "Charges bridge toll. Even from fish swimming underneath."),
  },
  boss_barbarossa: {
    fact: t("Kaiser Friedrich I. hieß „Barbarossa“ wegen seines roten Bartes. Er ertrank 1190 auf dem Kreuzzug.", "Emperor Frederick I was called \"Barbarossa\" for his red beard. He drowned on crusade in 1190."),
    quip: t("Hat den Namen geerbt. Den Bart leider nicht.", "Inherited the name. Sadly not the beard."),
  },
  boss_gatekeeper: {
    fact: t("Das Torhaus war der stärkste Teil einer Burg: Fallgitter, Mordlöcher und zwei Tore hintereinander.", "The gatehouse was a castle's strongest part: portcullis, murder holes and two gates in a row."),
    quip: t("Lässt niemanden rein. Auch sich selbst nicht, wenn er den Schlüssel vergisst.", "Lets nobody in. Not even himself when he forgets the key."),
  },
  boss_indulgence: {
    fact: t("Johann Tetzel verkaufte 1517 Ablassbriefe. Das brachte Luther dazu, seine 95 Thesen zu schreiben.", "Johann Tetzel sold indulgences in 1517. That pushed Luther to write his 95 theses."),
    quip: t("Vergibt dir alles. Gegen Vorkasse.", "Forgives you everything. Payment in advance."),
  },
  boss_kornfresser: {
    fact: t("Ratten fraßen im Mittelalter oft ein Fünftel der Ernte. Darum hielten Müller Katzen.", "In the Middle Ages rats often ate a fifth of the harvest. That is why millers kept cats."),
    quip: t("Mahlt nichts, frisst alles. Der Müller zahlt doppelt.", "Grinds nothing, eats everything. The miller pays twice."),
  },
  boss_leitwolf: {
    fact: t("Ein Wolfsrudel ist meist eine Familie: die Eltern führen, die Jungen lernen von ihnen jagen.", "A wolf pack is usually a family: the parents lead, the young learn to hunt from them."),
    quip: t("Heult laut, beißt lauter.", "Howls loudly, bites louder."),
  },
  boss_schwarzritter: {
    fact: t("Ein Plattenharnisch wog um 1450 etwa 25 Kilo, verteilt auf den ganzen Körper. Ritter konnten darin rennen und aufs Pferd springen.", "Around 1450 a suit of plate weighed about 25 kilos, spread over the whole body. Knights could run and mount a horse in it."),
    quip: t("Hält jede Wunde für einen Kratzer. Auch die eigenen.", "Calls every wound a scratch. His own included."),
  },
  boss_hoehlentroll: {
    fact: t("Im Mittelalter brachen Klöster ihren Baustein oft in eigenen Steinbrüchen. Ein Steinmetz markierte jeden Block mit seinem Zeichen.", "Medieval abbeys often cut their building stone in their own quarries. A stonemason marked every block with his sign."),
    quip: t("Dümmer als ein Stein. Aber er hat viele.", "Dumber than a rock. But he has plenty."),
  },
  boss_jailer: {
    fact: t("Burgverliese waren oft nur durch ein Loch in der Decke erreichbar: das Angstloch.", "Castle dungeons were often reached only through a hole in the ceiling: the oubliette."),
    quip: t("Hat für jeden eine Zelle. Für sich einen Schlüsselbund, der klingelt.", "Has a cell for everyone. And a key ring that jingles for himself."),
  },
  boss_usurper: {
    fact: t("Usurpatoren rissen die Krone an sich und suchten danach eine Kirche, die sie trotzdem salbte.", "Usurpers seized the crown and then looked for a church to anoint them anyway."),
    quip: t("Die Krone sitzt schief. Wie alles an ihm.", "The crown sits crooked. Like everything about him."),
  },
  boss_corsair: {
    fact: t("Hayreddin Barbarossa war Korsar und wurde 1533 Großadmiral der osmanischen Flotte.", "Hayreddin Barbarossa was a corsair and became grand admiral of the Ottoman fleet in 1533."),
    quip: t("Ein Bein aus Holz, ein Herz aus Gold. Gestohlenem Gold.", "One leg of wood, a heart of gold. Stolen gold."),
  },
  boss_croc: {
    fact: t("Die Zisternen von Konstantinopel fassten 80.000 Kubikmeter Wasser auf 336 Säulen.", "The Basilica Cistern of Constantinople held 80,000 cubic metres of water on 336 columns."),
    quip: t("Nennt sich König. Das Wasser ist sein Thron. Und sein Klo.", "Calls himself king. The water is his throne. And his toilet."),
  },
  boss_djinn: {
    fact: t("Gaukler und Taschenspieler unterhielten den osmanischen Hof bei großen Festen, die wochenlang dauerten.", "Jugglers and conjurers entertained the Ottoman court at great festivals that lasted for weeks."),
    quip: t("Der Trick mit den Doppelgängern ist gut. Der Trick mit den Steuern noch besser.", "The body double trick is good. The tax trick is even better."),
  },
  boss_vizier: {
    fact: t("Der Großwesir führte für den Sultan die Regierung. Viele verloren dabei ihren Kopf, wortwörtlich.", "The Grand Vizier ran the government for the Sultan. Many lost their heads doing it, literally."),
    quip: t("Sein Turban ist so hoch wie sein Ehrgeiz. Beides wackelt.", "His turban is as tall as his ambition. Both wobble."),
  },
  boss_lamp: {
    fact: t("Die osmanische Schatzkammer im Topkapı-Palast wurde nur mit vier Siegeln geöffnet.", "The Ottoman treasury in Topkapı Palace was only opened with four seals."),
    quip: t("Zählt jeden Akçe zweimal. Deinen dreimal.", "Counts every akçe twice. Yours three times."),
  },
  boss_fireoni: {
    fact: t("Japanische Schmiede falteten Tamahagane-Stahl viele Male, um Schlacke herauszuschlagen.", "Japanese smiths folded tamahagane steel many times to beat out the slag."),
    quip: t("Hat ein heißes Temperament und eine heißere Esse.", "Has a hot temper and an even hotter forge."),
  },
  boss_benkei: {
    fact: t("Der Kriegermönch Benkei soll an der Gojō-Brücke 999 Schwerter erbeutet haben, bevor er Yoshitsune traf.", "The warrior monk Benkei is said to have taken 999 swords at the Gojō bridge before he met Yoshitsune."),
    quip: t("Sammelt Schwerter wie andere Leute Briefmarken.", "Collects swords the way others collect stamps."),
  },
  boss_kitsune: {
    fact: t("Mochizuki Chiyome soll im 16. Jahrhundert ein ganzes Netz von Kundschafterinnen geführt haben.", "Mochizuki Chiyome is said to have run a whole network of female spies in the 16th century."),
    quip: t("Tausend Masken, und keine passt zu ihren Schuhen.", "A thousand masks and none match her shoes."),
  },
  boss_shogun: {
    fact: t("Der Shogun war Heerführer und eigentlicher Herrscher Japans. Der Kaiser blieb nur Zeremonie.", "The shogun was general and real ruler of Japan. The emperor was left with ceremony."),
    quip: t("Hat das Kirschblütenfest verboten. Selbst die Bäume sind sauer.", "Banned the blossom festival. Even the trees are cross."),
  },
  boss_moononi: {
    fact: t("Yokozuna ist der höchste Rang im Sumō. Seit 1789 gab es nur gut 70 davon.", "Yokozuna is the highest rank in sumo. Since 1789 there have been only about 70."),
    quip: t("Isst sechs Mahlzeiten am Tag. Die siebte bist du.", "Eats six meals a day. You are the seventh."),
  },
};

/** Where each item kind really came from (one line on the item card). */
export const ITEM_ORIGIN: Record<string, T> = {
  "weapon.sword.short": t("Geschmiedet in Passau, die Klingen trugen den Wolf als Marke", "Forged in Passau, the blades carried the wolf mark"),
  "weapon.axe.hand": t("Bauernaxt aus dem Schwarzwald, gut für Holz und Ärger", "Peasant axe from the Black Forest, good for wood and trouble"),
  "weapon.hammer.war": t("Nürnberger Kriegshammer, gemacht gegen Plattenrüstung", "Nuremberg war hammer, made against plate armour"),
  "weapon.dagger.twin": t("Basilard aus Basel, der Dolch der Bürger", "Baselard from Basel, the dagger of townsfolk"),
  "weapon.spear.long": t("Spieß der Schweizer Gewalthaufen, über fünf Meter lang", "Pike of the Swiss squares, over five metres long"),
  "weapon.scythe.field": t("Gerade gerichtete Sense, wie im Bauernkrieg 1525", "A scythe straightened for war, as in the Peasants' War of 1525"),
  "weapon.sword.vogt": t("Aus Zehntmünzen geschmiedet", "Forged from tithe coins"),
  "weapon.hammer.millstone": t("Ein Mühlstein aus dem Steinbruch von Sankt Gumpert an einem Eichenstiel", "A millstone from the St Gumpert quarry on an oak haft"),
  "weapon.sword.scimitar": t("Kilic aus Damaszener Stahl, erkennbar am Wellenmuster", "Kilij of Damascus steel, known by its watered pattern"),
  "weapon.dagger.jambiya": t("Jambiya vom Basar in Sanaa", "Jambiya from the bazaar of Sana'a"),
  "weapon.sword.corsair": t("Entermesser von einer Galeere aus Algier", "Cutlass from a galley out of Algiers"),
  "weapon.dagger.lamp": t("Brieföffner der osmanischen Schatzkammer", "Letter openers from the Ottoman treasury"),
  "weapon.sword.katana": t("Tamahagane-Klinge aus Bizen, oft gefaltet", "Tamahagane blade from Bizen, folded many times"),
  "weapon.spear.naginata": t("Naginata, wie sie Kriegermönche und Samurai-Frauen trugen", "Naginata, as carried by warrior monks and samurai women"),
  "weapon.hammer.kanabo": t("Aus der Esse im Feuerberg, noch warm", "From the forge in the fire mountain, still warm"),
  "weapon.spear.benkei": t("Die tausendste Waffe, die Benkei nie bekam", "The thousandth weapon Benkei never got"),
  "weapon.sword.moon": t("Geschmiedet in einer Vollmondnacht in Seki", "Forged on a full-moon night in Seki"),
  "ranged.bow.hunting": t("Eibenbogen aus dem Spessart", "Yew bow from the Spessart woods"),
  "ranged.bow.short": t("Kurzbogen der Wilderer, leicht zu verstecken", "Poacher's short bow, easy to hide"),
  "ranged.crossbow.heavy": t("Genueser Armbrust mit Winde, gespannt in acht Sekunden", "Genoese crossbow with a windlass, spanned in eight seconds"),
  "ranged.bow.puddle": t("Aus einer Weide am größten Tümpel von Puddlehold", "From a willow by the biggest pond in Puddlehold"),
  "ranged.bow.composite": t("Türkischer Reflexbogen aus Horn, Holz und Sehne", "Turkish recurve bow of horn, wood and sinew"),
  "ranged.bow.lamp": t("Ein Requisit aus dem Gauklerzelt, leider echt", "A prop from the conjurer's tent, sadly real"),
  "ranged.bow.yumi": t("Bambus-Yumi aus Kyōto, über zwei Meter lang", "Bamboo yumi from Kyoto, over two metres long"),
  "armor.leather": t("Gerbt der Sattler in jeder Stadt", "Tanned by the saddler in any town"),
  "armor.chain": t("Kettenhemd aus 30.000 einzeln vernieteten Ringen", "Mail shirt of 30,000 riveted rings"),
  "armor.plate": t("Augsburger Plattner, mit Beschauzeichen der Stadt", "Augsburg armourer, with the city's quality mark"),
  "armor.robe": t("Gelehrtenrobe der Universität Prag", "Scholar's robe of the University of Prague"),
  "armor.cloak": t("Lodenmantel aus Tiroler Schafwolle", "Loden cloak of Tyrolean wool"),
  "armor.usurper": t("Schwarz gefärbt, damit man das Blut nicht sieht", "Dyed black so the blood won't show"),
  "armor.turban": t("Leinen aus Ägypten, hält Sand und Hitze ab", "Egyptian linen, keeps out sand and heat"),
  "armor.croc": t("Aus der Haut eines sehr alten Königs", "From the hide of a very old king"),
  "armor.vizier": t("Seidenkaftan aus Bursa, der Seidenstadt", "Silk kaftan from Bursa, the silk city"),
  "armor.samurai": t("Ō-yoroi aus lackierten, verschnürten Lamellen", "O-yoroi of lacquered, laced plates"),
  "armor.kitsune": t("Kimono aus Nishijin-Brokat", "Kimono of Nishijin brocade"),
  "armor.shogun": t("Rüstung des Shogun, jede Lamelle mit Wappen", "The shogun's armour, every plate crested"),
  "head.coif": t("Kettenhaube unter jedem Helm", "Mail coif worn under any helm"),
  "head.pot": t("Topfhelm der Kreuzritter, mit Sehschlitz", "Crusader great helm, with an eye slit"),
  "head.turban": t("Turban, gewickelt aus sieben Ellen Stoff", "Turban wound from seven ells of cloth"),
  "head.spike": t("Osmanischer Spitzhelm mit Nasal", "Ottoman spiked helm with a nasal"),
  "head.kabuto": t("Kabuto mit Nackenschutz aus Lamellen", "Kabuto with a laced neck guard"),
  "head.jingasa": t("Jingasa, der Hut der Ashigaru", "Jingasa, the ashigaru's hat"),
  "hands.leather": t("Fechthandschuhe aus Hirschleder", "Fencing gloves of deerskin"),
  "hands.gauntlet": t("Mailänder Panzerhandschuhe", "Milanese gauntlets"),
  "hands.rider": t("Reiterhandschuhe der Sipahi", "Gloves of the sipahi cavalry"),
  "hands.kote": t("Kote, gepanzerte Ärmel der Samurai", "Kote, the samurai's armoured sleeves"),
  "belt.leather": t("Gürtel mit Tasche für Kräuter", "Belt with a pouch for herbs"),
  "belt.sash": t("Seidenschärpe vom Basar in Damaskus", "Silk sash from the bazaar of Damascus"),
  "belt.obi": t("Obi, zweimal um den Bauch gebunden", "Obi, tied twice around the waist"),
  "feet.bundschuh": t("Bundschuh, später Zeichen der Bauernaufstände", "Laced shoe, later the badge of peasant revolts"),
  "feet.boots": t("Reitstiefel aus Cordoba-Leder", "Riding boots of Cordovan leather"),
  "feet.slippers": t("Pantoffeln aus dem Palast, sehr leise", "Palace slippers, very quiet"),
  "feet.tabi": t("Tabi mit getrenntem großen Zeh", "Tabi with a split big toe"),
  "amulet.pilgrim": t("Pilgerzeichen aus Santiago de Compostela", "Pilgrim's badge from Santiago de Compostela"),
  "amulet.sultan": t("Medaillon mit der Tughra, dem Siegel des Sultans", "Medallion with the tughra, the Sultan's seal"),
  "amulet.magatama": t("Magatama aus Jade, so alt wie die ersten Kaiser", "Jade magatama, as old as the first emperors"),
  "ring.signet": t("Siegelring für das Wachs auf Urkunden", "Signet ring for the wax on charters"),
  "ring.carnelian": t("Karneol aus Yemen, gegen Neid", "Carnelian from Yemen, against envy"),
  "ring.netsuke": t("Netsuke aus Elfenbein, hält den Beutel am Obi", "Ivory netsuke, holds the pouch at the obi"),
  "charm.horseshoe": t("Vom Schmied in Mumpitz, die Öffnung nach oben", "From the smith of Mumpitz, open side up"),
  "charm.nazar": t("Glasperle gegen den bösen Blick", "Glass bead against the evil eye"),
  "charm.omamori": t("Omamori aus dem Schrein am Pfad der tausend Tore", "Omamori from the shrine on the path of a thousand gates"),
};

/** Two lines of tale per legendary, with a wink. */
export const RELIC_LORE: Record<string, T> = {
  "weapon.sword.vogt": t("Ein Zehnteintreiber verlor sie im Mühlenkeller, der Kornfresser hütete sie wie sein Korn. Bei jedem Treffer nimmt sie ihren Anteil.", "A tithe collector lost it in the mill cellar, and the Grain Gobbler guarded it like his grain. It takes its cut with every hit."),
  "weapon.hammer.millstone": t("Felsbrocken brach den Stein im Steinbruch und gab ihn nie wieder her. Die Mühle mahlt seitdem mit einem kleineren.", "Boulder broke the stone in the quarry and never gave it back. The mill has ground with a smaller one ever since."),
  "ranged.bow.puddle": t("Wer damit schießt, trifft immer etwas. Meistens eine Pfütze.", "Whoever shoots with it always hits something. Usually a puddle."),
  "armor.usurper": t("Der Schwarze Ritter trug sie über dem Harnisch, den er nie bezahlt hat. Die Kronen hat er sich selbst aufgemalt.", "The Black Knight wore it over the breastplate he never paid for. He painted the crowns on himself."),
  "weapon.sword.corsair": t("Einbein schwor, er habe sie ehrlich erworben. Kein Hafen glaubt ihm.", "Peg-Leg swore he came by it honestly. No harbour believes him."),
  "weapon.dagger.lamp": t("Pfennigfuchs öffnete damit Steuerbescheide. Nur eingehende, nie ausgehende.", "Penny-Pincher opened tax letters with them. Only incoming ones, never outgoing."),
  "ranged.bow.lamp": t("Jeder Pfeil kommt zweimal an. Der Gaukler nannte es Zauberei, die Schützen nannten es Abprall.", "Every arrow arrives twice. The conjurer called it magic, archers call it a ricochet."),
  "armor.croc": t("Der Krokodilkönig häutete sich im Bad. Du hast es gefunden, bevor er zurückkam.", "The Crocodile King shed it in his bath. You found it before he came back."),
  "armor.vizier": t("Jede Naht ist ein Geheimnis des Hofes. Zusammen halten sie das Gewand.", "Each seam is a court secret. Together they hold the robe together."),
  "weapon.hammer.kanabo": t("Hitzkopf schmiedete damit Hufeisen für Kriegspferde. Und Beulen.", "Hothead forged war horseshoes with it. And dents."),
  "weapon.spear.benkei": t("Benkei stand damit bis zuletzt auf der Brücke, im Stehen gefallen.", "Benkei stood on the bridge with it to the end, and fell standing."),
  "armor.kitsune": t("Tausend Masken haben darin gesteckt. Jetzt steckst du drin.", "A thousand masks have worn it. Now you do."),
  "armor.shogun": t("Der Shogun ließ sie nie putzen. Die Diener hatten zu viel Angst.", "The shogun never had it polished. The servants were too scared."),
  "weapon.sword.moon": t("Sie leuchtet nur nachts. Am Tag tut sie nur weh.", "It glows only at night. By day it only hurts."),
};
