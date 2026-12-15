// Puddlehold: Cards – Kartendatenbank.
// Farben (interne Schlüssel → Anzeige): W Weiß (Heilige Kurie), T Blau (Hofkanzlei), J Schwarz (Pestgilde),
// B Rot (Bauernaufstand), M Grün (Wildwald); angezeigt als W U B R G. Kosten als Text: Ziffern = beliebige Tropfen,
// Buchstaben = Tropfen dieser Farbe ("2WW").
// Typen: pfuetze (Land), figur (Kreatur), kniff (jederzeit), erlass (nur im eigenen Hauptschritt),
// bann (bleibt liegen; mit aura: hängt an einer Figur), ramsch (Gegenstand; mit equip: Ausrüstung).
// Bilder: Dateiname ohne .png in assets/art (HerpDerp-Sprites aus Siege).

import { REICHE, CORE_REICHE, REALMS } from './cards-reiche.js';
export { REALMS };

export const COLORS = {
  W: { name: 'Weiß', sym: 'W', faction: 'Heilige Kurie', land: 'p_W' },
  T: { name: 'Blau', sym: 'U', faction: 'Hofkanzlei', land: 'p_T' },
  J: { name: 'Schwarz', sym: 'B', faction: 'Pestgilde', land: 'p_J' },
  B: { name: 'Rot', sym: 'R', faction: 'Bauernaufstand', land: 'p_B' },
  M: { name: 'Grün', sym: 'G', faction: 'Wildwald', land: 'p_M' },
};

export const KEYWORDS = {
  flattert: ['Fliegend', 'Kann nur von Kreaturen mit Fliegend oder Reichweite geblockt werden.'],
  langerArm: ['Reichweite', 'Kann Kreaturen mit Fliegend blocken.'],
  trampelt: ['Trampelschaden', 'Überzähliger Kampfschaden geht an den verteidigenden Spieler.'],
  zuerst: ['Erstschlag', 'Teilt Kampfschaden vor Kreaturen ohne Erstschlag aus.'],
  pesthauch: ['Todesberührung', 'Jeder Schaden dieser Kreatur an einer Kreatur ist tödlich.'],
  zehnt: ['Lebensverknüpfung', 'Schaden dieser Kreatur bringt dir genauso viel Leben.'],
  wachsam: ['Wachsamkeit', 'Wird beim Angreifen nicht getappt.'],
  eilig: ['Eile', 'Kann sofort angreifen und getappt werden.'],
  mauer: ['Verteidiger', 'Kann nicht angreifen.'],
  graesslich: ['Bedrohlich', 'Kann nur von zwei oder mehr Kreaturen geblockt werden.'],
};

const L = (id, color, name, flavor) => ({ id, type: 'pfuetze', color, name, cost: '', art: 'pfuetze_' + color, text: `{T}: Erzeuge ein ${COLORS[color].name.toLowerCase()}es Mana.`, flavor, basic: true });

const C = [
  // ---------- Pfützen ----------
  L('p_W', 'W', 'Weihwasser-Pfütze', 'Vom Bischof gesegnet. Vom Esel benutzt.'),
  L('p_T', 'T', 'Tintenpfütze', 'Hier ertrank ein ganzer Erlass.'),
  L('p_J', 'J', 'Jauchepfütze', 'Riecht nach Fortschritt.'),
  L('p_B', 'B', 'Bierpfütze', 'Klebt. Schäumt. Ruft.'),
  L('p_M', 'M', 'Moorpfütze', 'Was hineinfällt, kommt als Frosch zurück.'),

  // ---------- Weihwasser – Heilige Kurie ----------
  { id: 'w_moench', color: 'W', type: 'figur', sub: 'Mönch', name: 'Betrunkener Mönch', cost: 'W', p: 1, t: 2, art: 'monk_idle',
    on: { enter: { fx: [{ op: 'gain', n: 2 }] } }, text: 'Kommt ins Spiel: Du erhältst 2 Leben.', flavor: 'Der Messwein muss ja irgendwohin.' },
  { id: 'w_magd', color: 'W', type: 'figur', sub: 'Bäuerin', name: 'Klostermagd', cost: '1W', p: 2, t: 2, kw: ['wachsam'], art: 'vill2',
    flavor: 'Fegt den Kreuzgang. Und dich.' },
  { id: 'w_bruder', color: 'W', type: 'figur', sub: 'Mönch', name: 'Alter Klosterbruder', cost: '2W', p: 1, t: 3, art: 'vill3',
    on: { enter: { fx: [{ op: 'token', tok: 'tok_moench', n: 1 }] } }, text: 'Kommt ins Spiel: Erzeuge einen 1/1 Mönch-Spielstein.', flavor: 'Kommt nie allein. Nicht einmal aufs Klo.' },
  { id: 'w_ablass', color: 'W', type: 'figur', sub: 'Händler', name: 'Der Ablasskrämer', cost: '2W', p: 2, t: 2, art: 'ablass_idle',
    on: { enter: { fx: [{ op: 'gain', n: 4 }] } }, text: 'Kommt ins Spiel: Du erhältst 4 Leben.', flavor: 'Sünden ab drei Silberlingen. Mengenrabatt verhandelbar.' },
  { id: 'w_hildegard', color: 'W', type: 'figur', sub: 'Äbtissin', legend: true, name: 'Hildegard von Bingen', cost: '1WW', p: 2, t: 3, art: 'hildegard_idle',
    on: { otherEnterMine: { fx: [{ op: 'gain', n: 2 }] } }, text: 'Wann immer eine andere Kreatur unter deiner Kontrolle ins Spiel kommt, erhältst du 2 Leben.', flavor: 'Dinkel heilt alles. Außer Dinkelallergie.' },
  { id: 'w_waechter', color: 'W', type: 'figur', sub: 'Ritter', name: 'Reliquienwächter', cost: '3W', p: 3, t: 4, kw: ['wachsam'], art: 'relicGuard_idle',
    flavor: 'Bewacht einen Zehennagel. Angeblich heilig.' },
  { id: 'w_zehnt', color: 'W', type: 'figur', sub: 'Adliger', name: 'Graf vom Zehnten', cost: '3W', p: 3, t: 3, kw: ['zehnt', 'wachsam'], art: 'titheCount_idle',
    flavor: 'Ein Zehntel für Gott, neun Zehntel für Verwaltungskosten.' },
  { id: 'w_lancelot', color: 'W', type: 'figur', sub: 'Ritter', legend: true, name: 'Sir Lancelot der Rostige', cost: '2WW', p: 3, t: 4, kw: ['zuerst', 'wachsam'], art: 'lancelot_idle',
    flavor: 'Man hört ihn drei Täler weit kommen. Quietsch. Quietsch.' },
  { id: 'w_papst', color: 'W', type: 'figur', sub: 'Kirchenfürst', legend: true, name: 'Papst Johannes der Gierige', cost: '3WW', p: 3, t: 5, kw: ['zehnt'], art: 'papst_idle',
    on: { upkeep: { fx: [{ op: 'token', tok: 'tok_moench', n: 1 }] } }, text: 'Zu Beginn deines Versorgungssegments: Erzeuge einen 1/1 Mönch-Spielstein.', flavor: 'Selig sind die Zahlenden.' },
  { id: 'w_glaube', color: 'W', type: 'kniff', name: 'Eiserner Glaube', cost: 'W', art: 'icon_divineShield',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: 2, tt: 2 }], text: 'Zielkreatur erhält +2/+2 bis zum Ende des Zuges.', flavor: 'Glaube versetzt Berge. Rost nicht.' },
  { id: 'w_schild', color: 'W', type: 'kniff', name: 'Ablass-Schild', cost: '1W', art: 'icon_indulgenceShield',
    fx: [{ op: 'pumpMine', p: 1, tt: 1 }], text: 'Deine Kreaturen erhalten +1/+1 bis zum Ende des Zuges.', flavor: 'Gültig bis Zugende. Keine Rückerstattung.' },
  { id: 'w_dinkel', color: 'W', type: 'kniff', name: 'Dinkelsegen', cost: '2W', art: 'icon_herbHeal',
    fx: [{ op: 'gain', n: 4 }, { op: 'draw', n: 1 }], text: 'Du erhältst 4 Leben und ziehst eine Karte.', flavor: 'Schmeckt wie Buße.' },
  { id: 'w_exkom', color: 'W', type: 'erlass', name: 'Exkommunikation', cost: '2W', art: 'mut_bussgang',
    target: [{ what: 'creature', minPow: 3 }], fx: [{ op: 'exile', t: 0 }], text: 'Schicke Zielkreatur mit Stärke 3 oder mehr ins Exil.', flavor: 'Raus. Und nimm deine Seele mit.' },
  { id: 'w_prozession', color: 'W', type: 'erlass', name: 'Prozession der Durstigen', cost: '3W', art: 'icon_revelation',
    fx: [{ op: 'token', tok: 'tok_moench', n: 3 }], text: 'Erzeuge drei 1/1 Mönch-Spielsteine.', flavor: 'Sie folgen dem Kreuz. Und dem Weinfass dahinter.' },
  { id: 'w_absolution', color: 'W', type: 'erlass', name: 'Die große Absolution', cost: '3WW', art: 'icon_greatAbsolution',
    fx: [{ op: 'destroyAll' }], text: 'Zerstöre alle Kreaturen.', flavor: 'Alle Sünden vergeben. Alle Sünder auch.' },
  { id: 'w_fastenzeit', color: 'W', type: 'bann', name: 'Fastenzeit', cost: '2W', art: 'mut_fastenzeit',
    static: { cantAttackPow: 4 }, text: 'Kreaturen mit Stärke 4 oder mehr können nicht angreifen.', flavor: 'Wer hungert, kämpft nicht. Wer kämpft, hungert trotzdem.' },

  // ---------- Tinte – Hofkanzlei ----------
  { id: 't_laufbursche', color: 'T', type: 'figur', sub: 'Bote', name: 'Laufbursche der Kanzlei', cost: '1T', p: 1, t: 1, art: 'vill4',
    on: { enter: { fx: [{ op: 'draw', n: 1 }] } }, text: 'Kommt ins Spiel: Ziehe eine Karte.', flavor: 'Bringt Antrag 7b zu Amt 7c. Seit 1347.' },
  { id: 't_gans', color: 'T', type: 'figur', sub: 'Vogel', name: 'Gänsekiel-Gans', cost: '1T', p: 2, t: 1, kw: ['flattert'], art: 'goose_idle',
    flavor: 'Liefert Federn für die Kanzlei. Unfreiwillig.' },
  { id: 't_barde', color: 'T', type: 'figur', sub: 'Spielmann', name: 'Barde Falschgesang', cost: '2T', p: 2, t: 2, art: 'barde_idle',
    on: { enter: { target: [{ what: 'creature', ctrl: 'opp' }], fx: [{ op: 'freeze', t: 0 }] } },
    text: 'Kommt ins Spiel: Tappe Zielkreatur eines Gegners. Sie enttappt sich während des nächsten Enttappsegments nicht.', flavor: 'Ein schiefes c-Moll legt jede Armee lahm.' },
  { id: 't_nostradamus', color: 'T', type: 'figur', sub: 'Gelehrter', legend: true, name: 'Nostradamus', cost: '2TT', p: 2, t: 4, art: 'nostradamus_idle',
    abilities: [{ tap: true, cost: '', fx: [{ op: 'loot', n: 1 }], text: '{T}: Ziehe eine Karte, wirf dann eine Karte ab.' }],
    text: '{T}: Ziehe eine Karte, wirf dann eine Karte ab.', flavor: '„Ich sehe … ein Pergament. Und Hunger.“' },
  { id: 't_johann', color: 'T', type: 'figur', sub: 'König', legend: true, name: 'König Johann Ohneland', cost: '2TT', p: 3, t: 3, art: 'johann_idle',
    on: { enter: { target: [{ what: 'player', ctrl: 'opp' }], fx: [{ op: 'oppBounceLand', t: 0 }] } },
    text: 'Kommt ins Spiel: Zielgegner nimmt eines seiner Länder auf die Hand zurück.', flavor: 'Wenn ich kein Land habe, hast du auch keins.' },
  { id: 't_karl', color: 'T', type: 'figur', sub: 'Kaiser', legend: true, name: 'Kaiser Karl der Kahle', cost: '3TT', p: 4, t: 5, art: 'karl_idle',
    on: { enter: { fx: [{ op: 'tapAllOpp' }] } }, text: 'Glatzenspiegel – Kommt ins Spiel: Tappe alle Kreaturen deiner Gegner.', flavor: 'Die Sonne steht hoch. Die Glatze steht höher.' },
  { id: 't_amtsschimmel', color: 'T', type: 'kniff', name: 'Schwerer Amtsschimmel', cost: '1T', art: 'icon_civilService',
    target: [{ what: 'creature' }], fx: [{ op: 'tap', t: 0 }, { op: 'draw', n: 1 }], text: 'Tappe Zielkreatur. Ziehe eine Karte.', flavor: 'Bitte füllen Sie Formular 12 in dreifacher Ausfertigung aus.' },
  { id: 't_formfehler', color: 'T', type: 'kniff', name: 'Formfehler', cost: '1TT', art: 'relic_klammer',
    target: [{ what: 'spell' }], fx: [{ op: 'counter', t: 0 }], text: 'Neutralisiere Zielzauber.', flavor: 'Abgelehnt. Falsche Büroklammer.' },
  { id: 't_ausland', color: 'T', type: 'kniff', name: 'Versetzung ins Ausland', cost: '1T', art: 'item_indulgence',
    target: [{ what: 'creature' }], fx: [{ op: 'bounce', t: 0 }], text: 'Schicke Zielkreatur auf die Hand ihres Besitzers zurück.', flavor: 'Beförderung! Nach Burgund.' },
  { id: 't_fernrohr', color: 'T', type: 'kniff', name: 'Blick durchs Fernrohr', cost: '1T', art: 'item_spyglass',
    fx: [{ op: 'draw', n: 2 }, { op: 'discardSelf', n: 1 }], text: 'Ziehe zwei Karten, wirf dann eine Karte ab.', flavor: 'Der Hofastronom sieht weit. Meistens in Nachbars Fenster.' },
  { id: 't_studium', color: 'T', type: 'erlass', name: 'Nächtliches Studium', cost: '2T', art: 'item_tomeInt',
    fx: [{ op: 'draw', n: 2 }], text: 'Ziehe zwei Karten.', flavor: 'Kerze, Pergament, Schlaflosigkeit.' },
  { id: 't_moll', color: 'T', type: 'kniff', name: 'Schiefes c-Moll', cost: 'T', art: 'icon_offKey',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: -3, tt: 0 }], text: 'Zielkreatur erhält −3/−0 bis zum Ende des Zuges.', flavor: 'Selbst der Henker hielt sich die Ohren zu.' },
  { id: 't_fluch', color: 'T', type: 'bann', aura: true, name: 'Fluch des Unglücks', cost: '2T', art: 'icon_plagueProphecy',
    target: [{ what: 'creature' }], attach: { cantAttack: true, cantBlock: true }, text: 'Aura. Die verzauberte Kreatur kann weder angreifen noch blocken.', flavor: 'Vorhergesagt für Dienstag. Kam am Montag.' },
  { id: 't_apokalypse', color: 'T', type: 'erlass', name: 'Apokalypse 1599', cost: '4TT', art: 'icon_endOfDays',
    fx: [{ op: 'bounceAll' }], text: 'Schicke alle Kreaturen auf die Hand ihrer Besitzer zurück.', flavor: 'Ist nicht eingetreten. Aber alle sind vorsichtshalber heimgegangen.' },

  // ---------- Jauche – Pestgilde ----------
  { id: 'j_ratte', color: 'J', type: 'figur', sub: 'Ratte', name: 'Pest-Ratte', cost: 'J', p: 1, t: 1, kw: ['pesthauch'], art: 'rat_idle',
    flavor: 'Klein, grau, ansteckend begeistert.' },
  { id: 'j_raubritter', color: 'J', type: 'figur', sub: 'Ritter', name: 'Raubritter', cost: '2J', p: 3, t: 2, kw: ['graesslich'], art: 'raubritter_idle',
    flavor: 'Wegezoll, Brückenzoll, Atemzoll.' },
  { id: 'j_paracelsus', color: 'J', type: 'figur', sub: 'Alchemist', legend: true, name: 'Alchemist Paracelsus', cost: '1JJ', p: 2, t: 2, art: 'glyphosat_idle',
    abilities: [{ tap: true, cost: '', target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: -1, tt: -1 }], text: '{T}: Zielkreatur erhält −1/−1 bis zum Ende des Zuges.' }],
    text: '{T}: Zielkreatur erhält −1/−1 bis zum Ende des Zuges.', flavor: '„Die Dosis macht das Gift. Ich mache die Dosis.“' },
  { id: 'j_totengraeber', color: 'J', type: 'figur', sub: 'Bauer', name: 'Totengräber', cost: '3J', p: 2, t: 2, art: 'vill5',
    on: { enter: { fx: [{ op: 'returnCreature' }] } }, text: 'Kommt ins Spiel: Nimm die stärkste Kreaturenkarte aus deinem Friedhof auf die Hand.', flavor: 'Was er vergräbt, bleibt nicht lange unten.' },
  { id: 'j_kuschelbaer', color: 'J', type: 'figur', sub: 'Folterknecht', legend: true, name: 'Folterknecht Kuschelbaer', cost: '2JJ', p: 3, t: 3, art: 'kuschelbaer_idle',
    on: { otherDies: { fx: [{ op: 'counters', t: 'self', n: 1 }] } }, text: 'Wann immer eine andere Kreatur stirbt, lege eine +1/+1-Marke auf Kuschelbaer.', flavor: 'Er umarmt gern. Einmal.' },
  { id: 'j_ritter', color: 'J', type: 'figur', sub: 'Ritter', legend: true, name: 'Der Schwarze Ritter', cost: '4JJ', p: 5, t: 5, kw: ['graesslich'], art: 'blackKnight_idle',
    on: { die: { fx: [{ op: 'selfToHand' }] } }, text: 'Wenn der Schwarze Ritter stirbt, nimm ihn aus dem Friedhof auf die Hand zurück.', flavor: '„Ist doch nur ein Kratzer!“' },
  { id: 'j_unkraut', color: 'J', type: 'kniff', name: 'Unkrautvernichter', cost: '1J', art: 'icon_weedKiller',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: -2, tt: -2 }], text: 'Zielkreatur erhält −2/−2 bis zum Ende des Zuges.', flavor: 'Wirkt gegen Unkraut, Ungeziefer und Untertanen.' },
  { id: 'j_liebe', color: 'J', type: 'kniff', name: 'Tödliche Liebe', cost: '2J', art: 'icon_deadlyLove',
    target: [{ what: 'creature', combat: true }], fx: [{ op: 'destroy', t: 0 }], text: 'Zerstöre Zielkreatur, die angreift oder blockt.', flavor: 'Sie hat ihn zum Fressen gern.' },
  { id: 'j_pestjahr', color: 'J', type: 'erlass', name: 'Pestjahr', cost: '1JJ', art: 'mut_pestjahr',
    target: [{ what: 'creature' }], fx: [{ op: 'destroy', t: 0 }], text: 'Zerstöre Zielkreatur.', flavor: 'Gutes Jahr für Ratten. Schlechtes für alle anderen.' },
  { id: 'j_wucher', color: 'J', type: 'erlass', name: 'Wucherzins', cost: '2J', art: 'mut_wucher',
    target: [{ what: 'player', ctrl: 'opp' }], fx: [{ op: 'drain', t: 0, n: 3 }], text: 'Zielgegner verliert 3 Leben, du erhältst 3 Leben.', flavor: 'Zinsen auf Zinsen auf deine Großmutter.' },
  { id: 'j_zehnte', color: 'J', type: 'erlass', name: 'Der Zehnte', cost: '1J', art: 'mut_zehnt',
    target: [{ what: 'player', ctrl: 'opp' }], fx: [{ op: 'discard', t: 0, n: 2 }], text: 'Zielgegner wirft zwei Karten ab.', flavor: 'Wir nehmen auch Karten.' },
  { id: 'j_nebel', color: 'J', type: 'bann', name: 'Ätzender Nebel', cost: '2J', art: 'icon_corrosiveFog',
    on: { upkeep: { fx: [{ op: 'drainEach', n: 1 }] } }, text: 'Zu Beginn deines Versorgungssegments verliert jeder Gegner 1 Leben, und du erhältst 1 Leben.', flavor: 'Kommt aus dem Sumpf. Geht in die Lunge.' },
  { id: 'j_kahlschlag', color: 'J', type: 'erlass', name: 'Kahlschlag 2.0', cost: '3JJ', art: 'icon_clearCutting',
    fx: [{ op: 'pumpAll', p: -2, tt: -2 }], text: 'Alle Kreaturen erhalten −2/−2 bis zum Ende des Zuges.', flavor: 'Version 1.0 hatte noch Bäume übrig gelassen.' },

  // ---------- Bier – Bauernaufstand ----------
  { id: 'b_bauer', color: 'B', type: 'figur', sub: 'Bauer', name: 'Wütender Bauer', cost: 'B', p: 2, t: 1, art: 'peasant_idle',
    flavor: 'Heugabel geschärft. Geduld nicht.' },
  { id: 'b_erntehelfer', color: 'B', type: 'figur', sub: 'Bauer', name: 'Aufgebrachter Erntehelfer', cost: '1B', p: 2, t: 1, kw: ['eilig'], art: 'vill1',
    flavor: 'Die Ernte kann warten. Der Vogt nicht.' },
  { id: 'b_gans', color: 'B', type: 'figur', sub: 'Vogel', name: 'Wütende Gans', cost: '1B', p: 2, t: 2, kw: ['flattert'], art: 'angryGoose_idle',
    flavor: 'Kein Ritter fürchtet den Tod. Jeder Ritter fürchtet die Gans.' },
  { id: 'b_landsknecht', color: 'B', type: 'figur', sub: 'Söldner', name: 'Ungewaschener Landsknecht', cost: '2B', p: 3, t: 2, kw: ['eilig'], art: 'landsknecht_idle',
    flavor: 'Man riecht ihn, bevor man ihn sieht. Dann ist es zu spät.' },
  { id: 'b_ochse', color: 'B', type: 'figur', sub: 'Belagerung', name: 'Ochsen-Rammbock', cost: '3B', p: 4, t: 3, kw: ['trampelt'], art: 'oxram_idle',
    flavor: 'Der Ochse weiß nicht, dass er eine Waffe ist. Das macht ihn so gefährlich.' },
  { id: 'b_katapult', color: 'B', type: 'figur', sub: 'Belagerung', name: 'Schweres Katapult', cost: '3B', p: 0, t: 4, kw: ['mauer'], art: 'catapult_idle',
    abilities: [{ tap: true, cost: '', target: [{ what: 'any' }], fx: [{ op: 'damage', t: 0, n: 1 }], text: '{T}: Das Katapult fügt einem beliebigen Ziel 1 Schaden zu.' }],
    text: '{T}: Das Katapult fügt einem beliebigen Ziel 1 Schaden zu.', flavor: 'Munition: Steine, Kohlköpfe, Schwiegermütter.' },
  { id: 'b_jeanne', color: 'B', type: 'figur', sub: 'Heldin', legend: true, name: "Jeanne d'Arc", cost: '2BB', p: 3, t: 3, kw: ['eilig'], art: 'jeanne_idle',
    on: { attack: { fx: [{ op: 'pumpOtherAttackers', p: 1 }] } }, text: 'Wann immer Jeanne angreift, erhalten andere angreifende Kreaturen +1/+0 bis zum Ende des Zuges.', flavor: '„Mir nach! Das Banner ist schwerer, als es aussieht!“' },
  { id: 'b_barbarossa', color: 'B', type: 'figur', sub: 'Kaiser', legend: true, name: 'Barbarossa der Bartlose', cost: '3BB', p: 5, t: 4, art: 'barbarossa_idle',
    on: { enter: { fx: [{ op: 'damageEachOpp', n: 2 }] } }, text: 'Kommt ins Spiel: Barbarossa fügt jedem Gegner 2 Schaden zu.', flavor: 'Rasiert. Gereizt. Gefährlich.' },
  { id: 'b_kampfhuhn', color: 'B', type: 'figur', sub: 'Vogel', name: 'Riesen-Kampfhuhn', cost: '4B', p: 5, t: 4, kw: ['trampelt'], art: 'battleChicken_idle',
    flavor: 'Was zuerst da war? Das Huhn. Und dann war nichts mehr da.' },
  { id: 'b_duenger', color: 'B', type: 'kniff', name: 'Düngerexplosion', cost: 'B', art: 'icon_fertilizerBlast',
    target: [{ what: 'any' }], fx: [{ op: 'damage', t: 0, n: 2 }], text: 'Düngerexplosion fügt einem beliebigen Ziel 2 Schaden zu.', flavor: 'Bio. Regional. Explosiv.' },
  { id: 'b_banner', color: 'B', type: 'kniff', name: 'Banner des Mutes', cost: '1B', art: 'icon_bannerCharge',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: 3, tt: 0, kw: ['zuerst'] }], text: 'Zielkreatur erhält +3/+0 und Erstschlag bis zum Ende des Zuges.', flavor: 'Mut ist, wenn man trotzdem vorne steht.' },
  { id: 'b_einschlag', color: 'B', type: 'erlass', name: 'Vorhergesagter Einschlag', cost: '2B', art: 'icon_doomMeteor',
    target: [{ what: 'creature' }], fx: [{ op: 'damage', t: 0, n: 4 }], text: 'Fügt Zielkreatur 4 Schaden zu.', flavor: 'Nostradamus hatte es angekündigt. Leider auf Latein.' },
  { id: 'b_hetz', color: 'B', type: 'erlass', name: 'Hetzpredigt', cost: '2B', art: 'mut_hetzpredigt',
    fx: [{ op: 'token', tok: 'tok_bauer', n: 2 }], text: 'Erzeuge zwei 1/1 Bauer-Spielsteine mit Eile.', flavor: '„Und wer ist schuld? Der da drüben!“' },
  { id: 'b_orleans', color: 'B', type: 'erlass', name: 'Säuberung von Orléans', cost: '2BB', art: 'icon_blazingFaith',
    fx: [{ op: 'damageAllCreatures', n: 2, noFlying: true }], text: 'Fügt jeder Kreatur ohne Fliegend 2 Schaden zu.', flavor: 'Gründlich. Sehr gründlich.' },
  { id: 'b_bierfest', color: 'B', type: 'bann', name: 'Bierfest', cost: '2B', art: 'relic_kronkorken',
    static: { mineBuff: { p: 1, tt: 0, kw: ['eilig'] } }, text: 'Deine Kreaturen erhalten +1/+0 und Eile.', flavor: 'O’zapft is. Und dann zapft es zurück.' },

  // ---------- Moor – Wildwald ----------
  { id: 'm_huhn', color: 'M', type: 'figur', sub: 'Vogel', name: 'Gackerndes Huhn', cost: 'M', p: 1, t: 1, kw: ['flattert'], art: 'chicken_idle',
    flavor: 'Fliegt zwei Meter. Erzählt von zwanzig.' },
  { id: 'm_henne', color: 'M', type: 'figur', sub: 'Vogel', name: 'Legehenne', cost: '1M', p: 0, t: 2, art: 'hen_idle1',
    abilities: [{ tap: true, cost: '', mana: 'any', text: '{T}: Erzeuge ein Mana einer beliebigen Farbe.' }],
    text: '{T}: Erzeuge ein Mana einer beliebigen Farbe.', flavor: 'Jeden Morgen ein Ei. Jeden Abend Eier.' },
  { id: 'm_schaf', color: 'M', type: 'figur', sub: 'Schaf', name: 'Wolliges Schaf', cost: '1M', p: 1, t: 3, art: 'sheep_idle1',
    flavor: 'Weich wie ein Kissen. Stur wie eine Mauer.' },
  { id: 'm_wolf', color: 'M', type: 'figur', sub: 'Wolf', name: 'Räudiger Wolf', cost: '1M', p: 2, t: 2, art: 'wolf_idle',
    flavor: 'Hat Flöhe, Hunger und keine Manieren.' },
  { id: 'm_schwein', color: 'M', type: 'figur', sub: 'Schwein', name: 'Preisgekröntes Schwein', cost: '2M', p: 2, t: 2, art: 'pig_idle',
    on: { enter: { fx: [{ op: 'counters', t: 'self', n: 1 }] } }, text: 'Kommt mit einer +1/+1-Marke ins Spiel.', flavor: 'Erster Platz, Kategorie „Rund“.' },
  { id: 'm_wilddieb', color: 'M', type: 'figur', sub: 'Jäger', name: 'Wilddieb', cost: '2M', p: 2, t: 3, kw: ['langerArm'], art: 'poacher_idle',
    on: { enter: { target: [{ what: 'creature', flying: true, upTo: true }], fx: [{ op: 'damage', t: 0, n: 2 }] } },
    text: 'Kommt ins Spiel: Der Wilddieb fügt bis zu einer Zielkreatur mit Fliegend 2 Schaden zu.', flavor: 'Der Fasan gehört dem Grafen. Jetzt nicht mehr.' },
  { id: 'm_kraeuterweib', color: 'M', type: 'figur', sub: 'Kräuterweib', name: 'Kräuterweib', cost: '2M', p: 1, t: 2, art: 'vill6',
    on: { enter: { fx: [{ op: 'rampLand' }] } }, text: 'Kommt ins Spiel: Durchsuche deine Bibliothek nach einem Land und bringe es getappt ins Spiel.', flavor: 'Kennt jede Pfütze im Wald beim Vornamen.' },
  { id: 'm_robin', color: 'M', type: 'figur', sub: 'Gesetzloser', legend: true, name: 'Robin von Loxley', cost: '1MM', p: 2, t: 3, kw: ['langerArm'], art: 'robin_idle',
    on: { combatDamagePlayer: { fx: [{ op: 'draw', n: 1 }] } }, text: 'Wann immer Robin einem Gegner Kampfschaden zufügt, ziehst du eine Karte.', flavor: 'Nimmt den Reichen. Behält erstmal alles.' },
  { id: 'm_troll', color: 'M', type: 'figur', sub: 'Troll', name: 'Höhlentroll', cost: '4MM', p: 6, t: 6, kw: ['trampelt'], art: 'cavetroll_idle',
    flavor: 'Er wollte nur fragen, ob ihr Zucker habt.' },
  { id: 'm_busch', color: 'M', type: 'kniff', name: 'Busch-Tarnung', cost: 'M', art: 'icon_bushCamo',
    target: [{ what: 'creature' }], fx: [{ op: 'pump', t: 0, p: 3, tt: 3 }], text: 'Zielkreatur erhält +3/+3 bis zum Ende des Zuges.', flavor: 'Der Busch hat Muskeln. Seltsamer Busch.' },
  { id: 'm_bitterwurz', color: 'M', type: 'kniff', name: 'Bitterwurz', cost: '1M', art: 'icon_nettleField',
    target: [{ what: 'artbann' }], fx: [{ op: 'destroy', t: 0 }], text: 'Zerstöre ein Zielartefakt oder eine Zielverzauberung.', flavor: 'Die Wurzeln wachsen durch Stein. Und durch Papier.' },
  { id: 'm_kamille', color: 'M', type: 'erlass', name: 'Kamillenfeld', cost: '1M', art: 'icon_chamomileAura',
    fx: [{ op: 'rampLand' }], text: 'Durchsuche deine Bibliothek nach einem Land und bringe es getappt ins Spiel.', flavor: 'Beruhigt den Magen. Und den Boden.' },
  { id: 'm_umarmung', color: 'M', type: 'erlass', name: 'Bärenumarmung', cost: '1M', art: 'icon_bearHug',
    target: [{ what: 'creature', ctrl: 'mine' }, { what: 'creature', ctrl: 'opp' }], fx: [{ op: 'fight', a: 0, b: 1 }],
    text: 'Zielkreatur unter deiner Kontrolle kämpft gegen Zielkreatur eines Gegners (beide fügen einander Schaden in Höhe ihrer Stärke zu).', flavor: 'Gut gemeint ist auch gequetscht.' },
  { id: 'm_rudel', color: 'M', type: 'erlass', name: 'Rudelsegen', cost: '3M', art: 'icon_roar',
    fx: [{ op: 'token', tok: 'tok_wolf', n: 2 }], text: 'Erzeuge zwei 2/2 Wolf-Spielsteine.', flavor: 'Wo ein Wolf ist, ist ein Rudel. Wo ein Rudel ist, ist kein Schaf mehr.' },
  { id: 'm_wurstbrot', color: 'M', type: 'bann', aura: true, name: 'Wurstbrot der Völlerei', cost: '1M', art: 'relic_wurstbrot',
    target: [{ what: 'creature' }], attach: { p: 2, tt: 2, kw: ['trampelt'] }, text: 'Aura. Die verzauberte Kreatur erhält +2/+2 und Trampelschaden.', flavor: 'Mit extra Senf. Und extra Wut.' },

  // ---------- Ramsch – farblos ----------
  { id: 'r_gral', color: '', type: 'ramsch', name: 'Heiliger Gral aus Plastik', cost: '2', art: 'relic_gral',
    abilities: [{ tap: true, cost: '', mana: 'any', text: '{T}: Erzeuge ein Mana einer beliebigen Farbe.' }], text: '{T}: Erzeuge ein Mana einer beliebigen Farbe.', flavor: 'Made in Burgund.' },
  { id: 'r_ente', color: '', type: 'ramsch', name: 'Quietsche-Ente der Gelassenheit', cost: '2', art: 'relic_ente',
    abilities: [{ tap: true, cost: '2', fx: [{ op: 'draw', n: 1 }], text: '{2}, {T}: Ziehe eine Karte.' }], text: '{2}, {T}: Ziehe eine Karte.', flavor: 'Quietsch. Atmen. Quietsch.' },
  { id: 'r_trank', color: '', type: 'ramsch', name: 'Heiltrank', cost: '1', art: 'item_potHealth',
    abilities: [{ tap: true, sac: true, cost: '1', fx: [{ op: 'gain', n: 4 }], text: '{1}, {T}, opfere den Heiltrank: Du erhältst 4 Leben.' }],
    text: '{1}, {T}, opfere den Heiltrank: Du erhältst 4 Leben.', flavor: 'Schmeckt nach Kräutern und Reue.' },
  { id: 'r_zweihaender', color: '', type: 'ramsch', name: 'Zweihänder des Zweifels', cost: '2', art: 'item_greatsword',
    equip: { cost: '2', p: 2, tt: 1 }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +2/+1. Ausrüsten {2}.', flavor: 'Zwei Hände, null Plan.' },
  { id: 'r_stiefel', color: '', type: 'ramsch', name: 'Bauernstiefel', cost: '1', art: 'item_boots',
    equip: { cost: '1', p: 1, tt: 0, kw: ['eilig'] }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +1/+0 und Eile. Ausrüsten {1}.', flavor: 'Gebraucht. Sehr gebraucht.' },
  { id: 'r_kettenhemd', color: '', type: 'ramsch', name: 'Kettenhemd aus zweiter Hand', cost: '2', art: 'item_mail',
    equip: { cost: '2', p: 1, tt: 2 }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +1/+2. Ausrüsten {2}.', flavor: 'Nur ein Loch. Na gut, drei.' },
  { id: 'r_dolch', color: '', type: 'ramsch', name: 'Blutzehnt-Dolch', cost: '2', art: 'item_dagger',
    equip: { cost: '2', p: 1, tt: 0, kw: ['zehnt'] }, text: 'Ausrüstung. Die ausgerüstete Kreatur erhält +1/+0 und Lebensverknüpfung. Ausrüsten {2}.', flavor: 'Nimmt ein Zehntel. Vom Blut.' },
  { id: 'r_mauer', color: '', type: 'figur', artifact: true, sub: 'Artefakt', name: 'Burgmauer-Stück', cost: '3', p: 0, t: 5, kw: ['mauer'], art: 'item_castleWalls',
    flavor: 'Rest von Burg Mumpitz. Steht immer noch besser als die Burg.' },

  // ---------- Spielsteine ----------
  { id: 'tok_moench', token: true, color: 'W', type: 'figur', sub: 'Mönch', name: 'Mönch', cost: '', p: 1, t: 1, art: 'monk_idle' },
  { id: 'tok_bauer', token: true, color: 'B', type: 'figur', sub: 'Bauer', name: 'Bauer', cost: '', p: 1, t: 1, kw: ['eilig'], art: 'peasant_idle' },
  { id: 'tok_wolf', token: true, color: 'M', type: 'figur', sub: 'Wolf', name: 'Wolf', cost: '', p: 2, t: 2, art: 'wolf_idle' },
];

// Erweiterung „Die drei Reiche“ (js/cards-reiche.js)
C.push(...REICHE);

export const CARDS = Object.fromEntries(C.map(c => [c.id, { kw: [], set: 'basis', ...c }]));

// Editionen: basis = Grundspiel, reiche = Die drei Reiche, alle = beides gemischt
export const EDITIONS = { basis: 'Grundspiel', reiche: 'Die drei Reiche', alle: 'Beides' };
const inEdition = (c, ed) => ed === 'alle' || (c.set || 'basis') === ed;

// Stammdecks: je Farbe 12 Karten; ein Deck aus zwei Farben = 24 Karten + 16 Pfützen = 40.
export const CORE = {
  W: ['w_moench', 'w_moench', 'w_magd', 'w_magd', 'w_bruder', 'w_ablass', 'w_hildegard', 'w_waechter', 'w_lancelot', 'w_papst', 'w_exkom', 'w_glaube'],
  T: ['t_laufbursche', 't_laufbursche', 't_gans', 't_gans', 't_barde', 't_nostradamus', 't_johann', 't_karl', 't_amtsschimmel', 't_formfehler', 't_ausland', 't_studium'],
  J: ['j_ratte', 'j_ratte', 'j_raubritter', 'j_raubritter', 'j_paracelsus', 'j_totengraeber', 'j_kuschelbaer', 'j_ritter', 'j_unkraut', 'j_pestjahr', 'j_wucher', 'j_liebe'],
  B: ['b_bauer', 'b_bauer', 'b_erntehelfer', 'b_gans', 'b_landsknecht', 'b_landsknecht', 'b_ochse', 'b_jeanne', 'b_barbarossa', 'b_duenger', 'b_duenger', 'b_einschlag'],
  M: ['m_huhn', 'm_henne', 'm_wolf', 'm_wolf', 'm_schwein', 'm_wilddieb', 'm_robin', 'm_kraeuterweib', 'm_troll', 'm_busch', 'm_umarmung', 'm_wurstbrot'],
};

export const cmc = (cost) => {
  let n = 0;
  for (const ch of cost || '') n += /[0-9]/.test(ch) ? 0 : 1;
  const d = (cost || '').match(/^[0-9]+/);
  return n + (d ? +d[0] : 0);
};

const isLegalDeckCard = (c) => c && !c.token && !c.basic;

// Stammdeck aus zwei Farben.
export function coreDeck(a, b, edition = 'basis') {
  const pick = (col) => edition === 'reiche' ? CORE_REICHE[col]
    : edition === 'alle' ? [...CORE[col].filter((_, i) => i % 2 === 0), ...CORE_REICHE[col].filter((_, i) => i % 2 === 1)]
      : CORE[col];
  const list = [...pick(a), ...pick(b)];
  for (let i = 0; i < 8; i++) list.push(COLORS[a].land, COLORS[b].land);
  return list;
}

// Wilde Mischung: 12 zufällige Karten je Farbe (höchstens 2 Exemplare, Legenden 1),
// ab und zu ein Ramsch statt einer Farbkarte.
export function randomDeck(a, b, rnd = Math.random, edition = 'basis') {
  const list = [];
  for (const col of [a, b]) {
    const pool = C.filter(c => c.color === col && isLegalDeckCard(c) && inEdition(c, edition));
    const picks = [];
    let guard = 0;
    while (picks.length < 12 && guard++ < 500) {
      const c = pool[Math.floor(rnd() * pool.length)];
      const have = picks.filter(x => x === c.id).length;
      if (have >= (c.legend ? 1 : 2)) continue;
      if (cmc(c.cost) >= 5 && picks.filter(x => cmc(CARDS[x].cost) >= 5).length >= 2) continue;
      picks.push(c.id);
    }
    list.push(...picks);
  }
  const art = C.filter(c => c.color === '' && isLegalDeckCard(c) && inEdition(c, edition));
  if (rnd() < 0.7) list[Math.floor(rnd() * list.length)] = art[Math.floor(rnd() * art.length)].id;
  for (let i = 0; i < 8; i++) list.push(COLORS[a].land, COLORS[b].land);
  return list;
}

// Eigenes Deck nach Standard-Regeln: mindestens 60 Karten, höchstens 4 gleiche
// (Standardländer unbegrenzt). Spielsteine sind keine Deckkarten.
export const DECK_MIN = 60;
export function checkDeck(list, min = DECK_MIN) {
  const count = {};
  for (const id of list) count[id] = (count[id] || 0) + 1;
  const errs = [];
  if (list.length < min) errs.push(`Nur ${list.length} von mindestens ${min} Karten.`);
  for (const id of Object.keys(count)) if (CARDS[id]?.token) errs.push(`${CARDS[id].name} ist ein Spielstein, keine Deckkarte.`);
  for (const [id, n] of Object.entries(count)) {
    const c = CARDS[id];
    if (!c) errs.push(`Unbekannte Karte ${id}.`);
    else if (!c.basic && n > 4) errs.push(`${c.name}: höchstens 4 Exemplare.`);
  }
  return errs;
}

export const DECK_CARDS = C.filter(isLegalDeckCard).map(c => c.id);
