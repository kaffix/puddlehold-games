// Puddlehold: Cards – Erweiterung „Die drei Reiche“.
// Spielideen nach dem Magic-Block Dominaria (2018): Bonus (Kicker), Sagen mit Kapiteln, historische Zauber,
// legendäre Hexereien und Gefolge (stärker mit Legende). Karten, Namen und Bilder sind eigene Puddlehold-Inhalte.
// Reiche: K Königreich Puddlehold, S Sultanat Sandpfuhl, N Shogunat Nassreis.
// Interne Farbschlüssel wie in cards.js: W Weiß, T Blau, J Schwarz, B Rot, M Grün (Anzeige W U B R G).
// Neu gegenüber dem Grundspiel:
//   kicker: Zusatzkosten; kfx ersetzt fx bei Bonus, ktarget ersetzt target, kcounters = +1/+1-Marken, on.kicked = Auslöser
//   saga: [{fx, target?}, …] Kapitel I, II, III; eine Kunde-Marke beim Eintreten und zu Beginn deiner Hauptphase
//   on.castHistoric: wann immer du einen historischen Zauber wirkst (Legende, Artefakt, Sage)
//   whileLegend: {p, tt, kw} solange du eine Legende kontrollierst; static.othersBuff: andere eigene Kreaturen
export const REALMS = {
  K: { name: 'Königreich', long: 'Königreich Puddlehold' },
  S: { name: 'Sultanat', long: 'Sultanat Sandpfuhl' },
  N: { name: 'Shogunat', long: 'Shogunat Nassreis' },
};

const R = (realm, c) => ({ set: 'reiche', realm, ...c });

export const REICHE = [
  // ---------- Weiß ----------
  R('K', { id: 'd_w_knappe', color: 'W', type: 'figur', sub: 'Knappe', name: 'Knappe mit Kerzenhalter', cost: 'W', p: 1, t: 2, art: 'dom_knappe',
    whileLegend: { p: 1, tt: 1, kw: ['wachsam'] }, text: 'Gefolge – Solange du eine Legende kontrollierst, erhält diese Kreatur +1/+1 und Wachsamkeit.', flavor: 'Leuchtet seinem Herrn heim. Gegen Aufpreis.' }),
  R('S', { id: 'd_w_priesterin', color: 'W', type: 'figur', sub: 'Priesterin', name: 'Sonnenpriesterin der Oase', cost: '1W', p: 1, t: 3, art: 'dom_priesterin',
    on: { castHistoric: { fx: [{ op: 'gain', n: 2 }] } }, text: 'Wann immer du einen historischen Zauber wirkst, erhältst du 2 Leben.', flavor: 'Betet zur Sonne. Die Sonne antwortet mit Sonnenbrand.' }),
  R('N', { id: 'd_w_samurai', color: 'W', type: 'figur', sub: 'Samurai', name: 'Samurai der Pfützenwacht', cost: '2W', p: 2, t: 2, kw: ['zuerst'], art: 'dom_samurai',
    kicker: '1W', kcounters: 2, text: 'Bonus {1}{W}. Mit Bonus kommt diese Kreatur mit zwei +1/+1-Marken ins Spiel.', flavor: 'Sein Schwert ist scharf. Seine Socken nicht.' }),
  R('K', { id: 'd_w_ordensritter', color: 'W', type: 'figur', sub: 'Ritter', name: 'Ordensritter vom Heiligen Matsch', cost: '3W', p: 2, t: 2, kw: ['wachsam'], art: 'dom_ordensritter',
    on: { enter: { fx: [{ op: 'token', tok: 'tok_ritter', n: 1 }] } }, text: 'Kommt ins Spiel: Erzeuge einen 2/2 Ritter-Spielstein mit Wachsamkeit.', flavor: 'Der Orden hat zwei Regeln. Beide hat er vergessen.' }),
  R('K', { id: 'd_w_konzil', color: 'W', type: 'bann', saga: [
      { fx: [{ op: 'token', tok: 'tok_moench', n: 1 }] },
      { fx: [{ op: 'token', tok: 'tok_moench', n: 1 }] },
      { fx: [{ op: 'pumpMine', p: 1, tt: 1, kw: ['wachsam'] }] },
    ], name: 'Das Konzil der Dicken', cost: '2W', art: 'dom_saga_konzil',
    text: 'I – Erzeuge einen 1/1 Mönch-Spielstein.\nII – Erzeuge einen 1/1 Mönch-Spielstein.\nIII – Deine Kreaturen erhalten +1/+1 und Wachsamkeit bis zum Ende des Zuges.', flavor: 'Drei Tage Beratung, drei Tage Buffet.' }),
  R('N', { id: 'd_w_kodex', color: 'W', type: 'kniff', name: 'Ehrenkodex', cost: 'W', art: 'icon_divineShield',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: 1, tt: 1, kw: ['zuerst'] }], kicker: '2', kfx: [{ op: 'pump', t: 0, p: 3, tt: 3, kw: ['zuerst'] }],
    text: 'Bonus {2}. Zielkreatur erhält +1/+1 und Erstschlag bis zum Ende des Zuges. Mit Bonus stattdessen +3/+3 und Erstschlag.', flavor: 'Regel 1: Verbeugen. Regel 2: Zuschlagen.' }),
  R('S', { id: 'd_w_sultanin', color: 'W', type: 'figur', sub: 'Sultanin', legend: true, name: 'Sultanin Schlaflos', cost: '2WW', p: 3, t: 3, art: 'dom_sultanin',
    static: { othersBuff: { p: 1, tt: 1 } }, text: 'Andere Kreaturen, die du kontrollierst, erhalten +1/+1.', flavor: 'Erzählt jede Nacht eine Geschichte. Die Wachen sind seit Jahren müde.' }),
  R('K', { id: 'd_w_heilig', color: 'W', type: 'erlass', legend: true, name: 'Heiligsprechung auf Raten', cost: '3WW', art: 'icon_greatAbsolution',
    fx: [{ op: 'exileAllOppPow', minPow: 3 }], text: '(Wirke dies nur, wenn du eine legendäre Kreatur kontrollierst.)\nSchicke alle Kreaturen deiner Gegner mit Stärke 3 oder mehr ins Exil.', flavor: 'Erste Rate: die Seele. Zweite Rate: der Rest.' }),

  // ---------- Blau ----------
  R('K', { id: 'd_t_gutachter', color: 'T', type: 'figur', sub: 'Schreiber', name: 'Gutachter mit Nachschlag', cost: '1T', p: 2, t: 1, art: 'dom_gutachter',
    kicker: '2', on: { kicked: { fx: [{ op: 'draw', n: 2 }] } }, text: 'Bonus {2}. Kommt mit Bonus ins Spiel: Ziehe zwei Karten.', flavor: 'Das zweite Gutachten widerspricht dem ersten. Gratis.' }),
  R('S', { id: 'd_t_sterndeuter', color: 'T', type: 'figur', sub: 'Gelehrter', name: 'Sterndeuter des Sultans', cost: '2T', p: 2, t: 3, art: 'dom_sterndeuter',
    whileLegend: { p: 1, tt: 0, kw: ['flattert'] }, text: 'Gefolge – Solange du eine Legende kontrollierst, erhält diese Kreatur +1/+0 und Fliegend.', flavor: 'Liest die Zukunft aus den Sternen. Heute: bewölkt.' }),
  R('K', { id: 'd_t_antrag', color: 'T', type: 'bann', saga: [
      { fx: [{ op: 'draw', n: 1 }] },
      { target: [{ what: 'creature', ctrl: 'opp' }], fx: [{ op: 'freeze', t: 0 }] },
      { fx: [{ op: 'draw', n: 1 }, { op: 'loot', n: 1 }] },
    ], name: 'Der Antrag, der nie ankam', cost: '1T', art: 'dom_saga_antrag',
    text: 'I – Ziehe eine Karte.\nII – Tappe Zielkreatur eines Gegners. Sie enttappt sich während des nächsten Enttappsegments nicht.\nIII – Ziehe zwei Karten, wirf dann eine Karte ab.', flavor: 'Eingereicht 1347. Bearbeitung läuft.' }),
  R('S', { id: 'd_t_fata', color: 'T', type: 'kniff', name: 'Fata Morgana', cost: '1T', art: 'icon_visionPct',
    target: [{ what: 'creature' }], fx: [{ op: 'bounce', t: 0 }], kicker: '1T', kfx: [{ op: 'bounce', t: 0 }, { op: 'draw', n: 1 }],
    text: 'Bonus {1}{U}. Schicke Zielkreatur auf die Hand ihres Besitzers zurück. Mit Bonus ziehst du zusätzlich eine Karte.', flavor: 'Da war eine Armee. Jetzt ist da Sand.' }),
  R('S', { id: 'd_t_dschinn', color: 'T', type: 'figur', sub: 'Dschinn', name: 'Dschinn aus der Teekanne', cost: '3T', p: 3, t: 3, kw: ['flattert'], art: 'dom_dschinn',
    kicker: '2T', on: { kicked: { target: [{ what: 'creature', ctrl: 'opp' }], fx: [{ op: 'bounce', t: 0 }] } },
    text: 'Bonus {2}{U}. Kommt mit Bonus ins Spiel: Schicke Zielkreatur eines Gegners auf die Hand ihres Besitzers zurück.', flavor: 'Drei Wünsche. Zwei davon Tee.' }),
  R('S', { id: 'd_t_wesir', color: 'T', type: 'figur', sub: 'Wesir', legend: true, name: 'Großwesir Hinterlist', cost: '2TT', p: 2, t: 4, art: 'dom_wesir',
    on: { castHistoric: { fx: [{ op: 'draw', n: 1 }] } }, text: 'Wann immer du einen historischen Zauber wirkst, ziehe eine Karte.', flavor: 'Er will Sultan werden anstelle des Sultans. Seit 40 Jahren.' }),
  R('K', { id: 'd_t_reform', color: 'T', type: 'erlass', legend: true, name: 'Verwaltungsreform', cost: '3TT', art: 'icon_civilService',
    fx: [{ op: 'bounceAllOpp' }], text: '(Wirke dies nur, wenn du eine legendäre Kreatur kontrollierst.)\nSchicke alle Kreaturen deiner Gegner auf die Hand ihrer Besitzer zurück.', flavor: 'Alle Stellen neu ausgeschrieben. Bewerbung in dreifacher Ausfertigung.' }),

  // ---------- Schwarz ----------
  R('N', { id: 'd_j_ninja', color: 'J', type: 'figur', sub: 'Ninja', name: 'Ninja der Reisfelder', cost: '1J', p: 2, t: 1, art: 'dom_ninja',
    on: { combatDamagePlayer: { fx: [{ op: 'draw', n: 1 }] } }, text: 'Wann immer diese Kreatur einem Spieler Kampfschaden zufügt, ziehe eine Karte.', flavor: 'Lautlos, unsichtbar, leicht nass.' }),
  R('K', { id: 'd_j_glied', color: 'J', type: 'figur', sub: 'Ritter', name: 'Ritter vom rückwärtigen Glied', cost: '1J', p: 2, t: 1, art: 'dom_glied',
    kicker: '2J', kcounters: 2, text: 'Bonus {2}{B}. Mit Bonus kommt diese Kreatur mit zwei +1/+1-Marken ins Spiel.', flavor: 'Kämpft am liebsten von hinten. Ganz hinten.' }),
  R('N', { id: 'd_j_kappa', color: 'J', type: 'figur', sub: 'Yokai', name: 'Kappa aus dem Gully', cost: '2J', p: 3, t: 3, art: 'dom_kappa',
    on: { die: { target: [{ what: 'player', ctrl: 'opp' }], fx: [{ op: 'discard', t: 0, n: 1 }] } }, text: 'Stirbt: Zielgegner wirft eine Karte ab.', flavor: 'Nimmt deine Gurke. Und deinen Schuh.' }),
  R('N', { id: 'd_j_fugu', color: 'J', type: 'kniff', name: 'Fugu-Häppchen', cost: '1J', art: 'icon_weedKiller',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: -2, tt: -2 }], kicker: '3', kfx: [{ op: 'pump', t: 0, p: -5, tt: -5 }],
    text: 'Bonus {3}. Zielkreatur erhält −2/−2 bis zum Ende des Zuges. Mit Bonus stattdessen −5/−5.', flavor: 'Der Koch hat probiert. Der Koch fehlt seit Dienstag.' }),
  R('N', { id: 'd_j_yurei', color: 'J', type: 'figur', sub: 'Geist', name: 'Rachegeist aus dem Brunnen', cost: '3J', p: 2, t: 2, art: 'dom_yurei',
    on: { enter: { fx: [{ op: 'returnCreature' }] } }, text: 'Kommt ins Spiel: Nimm die teuerste Kreaturenkarte aus deinem Friedhof auf deine Hand.', flavor: 'Kommt aus dem Brunnen. Bringt Freunde mit.' }),
  R('K', { id: 'd_j_niesen', color: 'J', type: 'bann', saga: [
      { fx: [{ op: 'drainEach', n: 1 }] },
      { target: [{ what: 'creature', ctrl: 'opp' }], fx: [{ op: 'pump', t: 0, p: -2, tt: -2 }] },
      { fx: [{ op: 'drainEach', n: 2 }] },
    ], name: 'Das große Niesen von 1348', cost: '2J', art: 'dom_saga_niesen',
    text: 'I – Jeder Gegner verliert 1 Leben, du erhältst 1 Leben.\nII – Zielkreatur eines Gegners erhält −2/−2 bis zum Ende des Zuges.\nIII – Jeder Gegner verliert 2 Leben, du erhältst 2 Leben.', flavor: 'Gesundheit! Gesundheit! Gesund… oh.' }),
  R('N', { id: 'd_j_shogun', color: 'J', type: 'figur', sub: 'Shogun', legend: true, name: 'Shogun Nebelfaust', cost: '3JJ', p: 4, t: 4, kw: ['graesslich'], art: 'dom_shogun',
    on: { enter: { target: [{ what: 'creature', ctrl: 'opp', maxPow: 2 }], fx: [{ op: 'destroy', t: 0 }] } },
    text: 'Kommt ins Spiel: Zerstöre Zielkreatur eines Gegners mit Stärke 2 oder weniger.', flavor: 'Regiert aus dem Nebel. Findet morgens seine Pantoffeln nicht.' }),
  R('K', { id: 'd_j_testament', color: 'J', type: 'erlass', legend: true, name: 'Der letzte Wille des Raubritters', cost: '3JJ', art: 'mut_wucher',
    target: [{ what: 'creature', ctrl: 'opp' }, { what: 'creature', ctrl: 'opp', upTo: true }], fx: [{ op: 'destroy', t: 0 }, { op: 'destroy', t: 1 }, { op: 'loseLife', n: 2 }],
    text: '(Wirke dies nur, wenn du eine legendäre Kreatur kontrollierst.)\nZerstöre bis zu zwei Zielkreaturen deiner Gegner. Du verlierst 2 Leben.', flavor: 'Alles geht an mich. Ich bin der Notar.' }),

  // ---------- Rot ----------
  R('S', { id: 'd_b_feuerschlucker', color: 'B', type: 'figur', sub: 'Gaukler', name: 'Feuerschlucker vom Basar', cost: '1B', p: 2, t: 1, kw: ['eilig'], art: 'dom_feuerschlucker',
    kicker: '2', on: { kicked: { target: [{ what: 'any' }], fx: [{ op: 'damage', t: 0, n: 2 }] } },
    text: 'Bonus {2}. Kommt mit Bonus ins Spiel: Er fügt einem Ziel deiner Wahl 2 Schaden zu.', flavor: 'Schluckt Feuer. Spuckt Rechnungen.' }),
  R('S', { id: 'd_b_gewuerz', color: 'B', type: 'figur', sub: 'Händler', name: 'Gewürzhändler mit Niesgarantie', cost: '2B', p: 2, t: 2, art: 'dom_gewuerz',
    on: { enter: { target: [{ what: 'any' }], fx: [{ op: 'damage', t: 0, n: 1 }] } }, text: 'Kommt ins Spiel: Er fügt einem Ziel deiner Wahl 1 Schaden zu.', flavor: 'Pfeffer, Zimt, Pfeffer, Pfeffer. Rabatt auf Pfeffer.' }),
  R('S', { id: 'd_b_feuerwerk', color: 'B', type: 'kniff', name: 'Feuerwerk mit Zuschlag', cost: 'B', art: 'icon_fertilizerBlast',
    target: [{ what: 'any' }], fx: [{ op: 'damage', t: 0, n: 2 }], kicker: '3', kfx: [{ op: 'damage', t: 0, n: 4 }],
    text: 'Bonus {3}. Fügt einem Ziel deiner Wahl 2 Schaden zu. Mit Bonus stattdessen 4 Schaden.', flavor: 'Die Lunte war zu kurz. Das Budget zu lang.' }),
  R('K', { id: 'd_b_bierkrieg', color: 'B', type: 'bann', saga: [
      { fx: [{ op: 'token', tok: 'tok_bauer', n: 1 }] },
      { fx: [{ op: 'token', tok: 'tok_bauer', n: 1 }] },
      { fx: [{ op: 'pumpMine', p: 2, tt: 0, kw: ['trampelt'] }] },
    ], name: 'Der Bierkrieg', cost: '2B', art: 'dom_saga_bierkrieg',
    text: 'I – Erzeuge einen 1/1 Bauer-Spielstein mit Eile.\nII – Erzeuge einen 1/1 Bauer-Spielstein mit Eile.\nIII – Deine Kreaturen erhalten +2/+0 und Trampelschaden bis zum Ende des Zuges.', flavor: 'Angefangen wegen eines Kronkorkens. Geendet wegen keines Biers.' }),
  R('S', { id: 'd_b_kamel', color: 'B', type: 'figur', sub: 'Kamelreiter', name: 'Kamelreiter des Sultans', cost: '3B', p: 3, t: 3, kw: ['trampelt'], art: 'dom_kamel',
    whileLegend: { p: 1, tt: 0, kw: ['eilig'] }, text: 'Gefolge – Solange du eine Legende kontrollierst, erhält diese Kreatur +1/+0 und Eile.', flavor: 'Das Kamel ist ein Ochse. Keiner traut sich, es dem Sultan zu sagen.' }),
  R('K', { id: 'd_b_brand', color: 'B', type: 'erlass', name: 'Brandschatzung', cost: '2B', art: 'icon_doomMeteor',
    target: [{ what: 'creature' }], fx: [{ op: 'damage', t: 0, n: 3 }], kicker: '2B', kfx: [{ op: 'damage', t: 0, n: 3 }, { op: 'damageEachOpp', n: 3 }],
    text: 'Bonus {2}{R}. Fügt Zielkreatur 3 Schaden zu. Mit Bonus fügt sie zusätzlich jedem Gegner 3 Schaden zu.', flavor: 'Erst die Scheune, dann der Steuereintreiber.' }),
  R('S', { id: 'd_b_sultan', color: 'B', type: 'figur', sub: 'Sultan', legend: true, name: 'Sultan Schischkebab der Dritte', cost: '2BB', p: 3, t: 3, kw: ['eilig'], art: 'dom_sultan',
    on: { castHistoric: { fx: [{ op: 'damageEachOpp', n: 2 }] } }, text: 'Wann immer du einen historischen Zauber wirkst, fügt er jedem Gegner 2 Schaden zu.', flavor: 'Der Erste aß. Der Zweite aß mehr. Der Dritte isst noch.' }),
  R('S', { id: 'd_b_zorn', color: 'B', type: 'erlass', legend: true, name: 'Der Zorn des Sultans', cost: '3BB', art: 'icon_blazingFaith',
    fx: [{ op: 'damageAllOppCreatures', n: 3 }, { op: 'damageEachOpp', n: 3 }], text: '(Wirke dies nur, wenn du eine legendäre Kreatur kontrollierst.)\nFügt jeder Kreatur deiner Gegner und jedem Gegner 3 Schaden zu.', flavor: 'Jemand hat sein Kebab angefasst.' }),

  // ---------- Grün ----------
  R('N', { id: 'd_m_koi', color: 'M', type: 'figur', sub: 'Fisch', name: 'Glücks-Koi', cost: '2M', p: 1, t: 3, art: 'dom_koi',
    on: { enter: { fx: [{ op: 'rampLand' }] } }, text: 'Kommt ins Spiel: Bringe ein Land aus deiner Bibliothek getappt ins Spiel.', flavor: 'Wer ihn streichelt, hat Glück. Wer ihn isst, hat Ärger.' }),
  R('K', { id: 'd_m_pilz', color: 'M', type: 'figur', sub: 'Bäuerin', name: 'Pilzsammlerin', cost: '2M', p: 2, t: 2, art: 'dom_pilz',
    kicker: '2M', on: { kicked: { fx: [{ op: 'token', tok: 'tok_frosch', n: 3 }] } }, text: 'Bonus {2}{G}. Kommt mit Bonus ins Spiel: Erzeuge drei 1/1 Frosch-Spielsteine.', flavor: 'Sammelt Pilze. Isst Pilze. Sieht Frösche.' }),
  R('N', { id: 'd_m_tanuki', color: 'M', type: 'figur', sub: 'Tanuki', name: 'Tanuki der Verwandlung', cost: '1M', p: 2, t: 2, art: 'dom_tanuki',
    whileLegend: { p: 1, tt: 1, kw: ['trampelt'] }, text: 'Gefolge – Solange du eine Legende kontrollierst, erhält diese Kreatur +1/+1 und Trampelschaden.', flavor: 'Verwandelt sich in einen Teekessel. Meistens aus Versehen.' }),
  R('K', { id: 'd_m_frosch', color: 'M', type: 'bann', saga: [
      { fx: [{ op: 'token', tok: 'tok_frosch', n: 1 }] },
      { fx: [{ op: 'rampLand' }] },
      { fx: [{ op: 'token', tok: 'tok_frosch', n: 2 }] },
    ], name: 'Die Froschwerdung', cost: '1M', art: 'dom_saga_frosch',
    text: 'I – Erzeuge einen 1/1 Frosch-Spielstein.\nII – Bringe ein Land aus deiner Bibliothek getappt ins Spiel.\nIII – Erzeuge zwei 1/1 Frosch-Spielsteine.', flavor: 'Sie fielen in die Moorpfütze. Sie quakten heraus.' }),
  R('N', { id: 'd_m_kirsch', color: 'M', type: 'kniff', name: 'Kirschblütenregen', cost: 'M', art: 'icon_chamomileAura',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: 2, tt: 2 }], kicker: '2M', kfx: [{ op: 'pump', t: 0, p: 4, tt: 4, kw: ['trampelt'] }],
    text: 'Bonus {2}{G}. Zielkreatur erhält +2/+2 bis zum Ende des Zuges. Mit Bonus stattdessen +4/+4 und Trampelschaden.', flavor: 'Wunderschön. Bis man ausrutscht.' }),
  R('N', { id: 'd_m_bambus', color: 'M', type: 'figur', sub: 'Pflanze', name: 'Wandelnder Bambushain', cost: '4M', p: 5, t: 5, kw: ['langerArm'], art: 'dom_bambus',
    kicker: '3', kcounters: 3, text: 'Bonus {3}. Mit Bonus kommt diese Kreatur mit drei +1/+1-Marken ins Spiel.', flavor: 'Wächst zehn Zentimeter am Tag. Auch durch dein Zelt.' }),
  R('N', { id: 'd_m_kami', color: 'M', type: 'figur', sub: 'Geist', legend: true, name: 'Kami des Reisfelds', cost: '3MM', p: 5, t: 5, kw: ['trampelt'], art: 'dom_kami',
    on: { castHistoric: { fx: [{ op: 'counters', t: 'self', n: 1 }] } }, text: 'Wann immer du einen historischen Zauber wirkst, erhält der Kami eine +1/+1-Marke.', flavor: 'Gibt Reis. Nimmt Opfergaben. Bevorzugt Reiswein.' }),
  R('K', { id: 'd_m_pfeil', color: 'M', type: 'erlass', legend: true, name: 'Robins letzter Pfeil', cost: '1MM', art: 'icon_bearHug',
    target: [{ what: 'creature', ctrl: 'mine' }, { what: 'creature', ctrl: 'opp' }], fx: [{ op: 'pump', t: 0, p: 2, tt: 2 }, { op: 'fight', a: 0, b: 1 }],
    text: '(Wirke dies nur, wenn du eine legendäre Kreatur kontrollierst.)\nEine Kreatur, die du kontrollierst, erhält +2/+2 bis zum Ende des Zuges und kämpft dann gegen Zielkreatur eines Gegners.', flavor: 'Er traf. Leider den Hund des Sheriffs.' }),

  // ---------- Artefakte ----------
  R('S', { id: 'd_r_teppich', color: '', type: 'ramsch', name: 'Fliegender Teppich', cost: '2', art: 'dom_teppich',
    equip: { cost: '2', p: 1, tt: 0, kw: ['flattert'] }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +1/+0 und Fliegend. Ausrüsten {2}.', flavor: 'Gebraucht. Riecht nach Kamel.' }),
  R('N', { id: 'd_r_katana', color: '', type: 'ramsch', legend: true, name: 'Muramasa der Stumpfe', cost: '3', art: 'dom_katana',
    equip: { cost: '2', p: 2, tt: 1, kw: ['zuerst'] }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +2/+1 und Erstschlag. Ausrüsten {2}.', flavor: 'Legendär scharf. Früher.' }),
  R('S', { id: 'd_r_lampe', color: '', type: 'ramsch', legend: true, name: 'Die Wunderlampe', cost: '2', art: 'dom_lampe',
    abilities: [{ tap: true, sac: true, cost: '3', fx: [{ op: 'token', tok: 'tok_dschinn', n: 1 }], text: '{3}, {T}, opfere die Wunderlampe: Erzeuge einen 4/4 Dschinn-Spielstein mit Fliegend.' }],
    text: '{3}, {T}, opfere die Wunderlampe: Erzeuge einen 4/4 Dschinn-Spielstein mit Fliegend.', flavor: 'Dreimal reiben. Nicht zu fest.' }),
  R('K', { id: 'd_r_karte', color: '', type: 'ramsch', name: 'Weltkarte der drei Reiche', cost: '1', art: 'dom_weltkarte',
    abilities: [{ tap: true, sac: true, cost: '1', fx: [{ op: 'draw', n: 1 }], text: '{1}, {T}, opfere die Weltkarte: Ziehe eine Karte.' }],
    text: '{1}, {T}, opfere die Weltkarte: Ziehe eine Karte.', flavor: 'Das Sultanat ist links. Oder unten. Kommt drauf an.' }),
  R('N', { id: 'd_r_karakuri', color: '', type: 'figur', artifact: true, sub: 'Puppe', name: 'Karakuri-Teepuppe', cost: '3', p: 2, t: 2, art: 'dom_karakuri',
    on: { enter: { fx: [{ op: 'draw', n: 1 }] } }, text: 'Kommt ins Spiel: Ziehe eine Karte.', flavor: 'Bringt Tee. Verschüttet Tee. Verbeugt sich.' }),

  // ---------- Spielsteine ----------
  R('K', { id: 'tok_ritter', token: true, color: 'W', type: 'figur', sub: 'Ritter', name: 'Ritter', cost: '', p: 2, t: 2, kw: ['wachsam'], art: 'dom_ordensritter' }),
  R('K', { id: 'tok_frosch', token: true, color: 'M', type: 'figur', sub: 'Frosch', name: 'Frosch', cost: '', p: 1, t: 1, art: 'dom_frosch' }),
  R('S', { id: 'tok_dschinn', token: true, color: 'T', type: 'figur', sub: 'Dschinn', name: 'Dschinn', cost: '', p: 4, t: 4, kw: ['flattert'], art: 'dom_dschinn' }),
];

// Stammdecks der Erweiterung: je Farbe 12 Karten
export const CORE_REICHE = {
  W: ['d_w_knappe', 'd_w_knappe', 'd_w_priesterin', 'd_w_samurai', 'd_w_samurai', 'd_w_ordensritter', 'd_w_konzil', 'd_w_kodex', 'd_w_sultanin', 'd_w_heilig', 'd_r_katana', 'd_r_karte'],
  T: ['d_t_gutachter', 'd_t_gutachter', 'd_t_sterndeuter', 'd_t_sterndeuter', 'd_t_antrag', 'd_t_fata', 'd_t_fata', 'd_t_dschinn', 'd_t_wesir', 'd_t_reform', 'd_r_lampe', 'd_r_teppich'],
  J: ['d_j_ninja', 'd_j_ninja', 'd_j_glied', 'd_j_glied', 'd_j_kappa', 'd_j_fugu', 'd_j_fugu', 'd_j_yurei', 'd_j_niesen', 'd_j_shogun', 'd_j_testament', 'd_r_karakuri'],
  B: ['d_b_feuerschlucker', 'd_b_feuerschlucker', 'd_b_gewuerz', 'd_b_feuerwerk', 'd_b_feuerwerk', 'd_b_bierkrieg', 'd_b_kamel', 'd_b_kamel', 'd_b_brand', 'd_b_sultan', 'd_b_zorn', 'd_r_teppich'],
  M: ['d_m_tanuki', 'd_m_tanuki', 'd_m_koi', 'd_m_pilz', 'd_m_pilz', 'd_m_frosch', 'd_m_kirsch', 'd_m_kirsch', 'd_m_bambus', 'd_m_kami', 'd_m_pfeil', 'd_r_karakuri'],
};
