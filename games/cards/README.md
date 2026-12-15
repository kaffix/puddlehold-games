# Puddlehold: Cards

Sammelkartenspiel im Puddlehold-Setting, HerpDerp-Stil. Spielt im Browser unter https://puddlehold.com/cards/, ohne Build-Schritt und ohne Server: 1 gegen 1 oder 2 gegen 2 gegen die KI.

Die Regeln folgen dem Kern des großen Vorbilds (Länder, farbiges Mana, Kreaturen, Spontanzauber, Stapel mit Priorität, Angreifen/Blocken, Schlüsselwörter, Zwei-Köpfe-Format für 2 gegen 2). Karten, Namen, Bilder und Begriffe sind eigene Puddlehold-Inhalte.

## Begriffe

Die Begriffe folgen Magic: Land, Mana (**W** Weiß, **U** Blau, **B** Schwarz, **R** Rot, **G** Grün), Kreatur, Spontanzauber, Hexerei, Verzauberung/Aura, Artefakt/Ausrüstung, Friedhof, Bibliothek, Exil, tappen, +1/+1-Marke. Schlüsselwörter: Fliegend, Reichweite, Trampelschaden, Erstschlag, Todesberührung, Lebensverknüpfung, Wachsamkeit, Eile, Verteidiger, Bedrohlich.

## Fraktionen

| Farbe | Fraktion | Spielweise | Kreaturen (Sprites aus Siege) |
|---|---|---|---|
| Weiß | Heilige Kurie | Leben, Mönch-Spielsteine, Verbannung | Mönch, Hildegard, Papst, Lancelot, Reliquienwächter, Ablasskrämer |
| Blau | Hofkanzlei | Karten ziehen, Formfehler (Gegenzauber), Zurückschicken | Nostradamus, Karl der Kahle, Johann Ohneland, Barde |
| Schwarz | Pestgilde | Todesberührung, −X/−X, Leben stehlen | Pest-Ratte, Raubritter, Kuschelbaer, Paracelsus, Schwarzer Ritter |
| Rot | Bauernaufstand | Eile, Direktschaden, Bauern-Spielsteine | Wütender Bauer, Landsknecht, Jeanne, Barbarossa, Katapult |
| Grün | Wildwald | Große Tiere, Trampeln, mehr Länder | Wolf, Schwein, Robin, Höhlentroll, Legehenne |

81 Karten plus 5 Standardländer und 3 Spielsteine. Stammdecks: zwei Farben × 12 Karten + 16 Länder = 40 Karten. „Wilde Mischung“ zieht pro Partie zufällige Karten der zwei Farben.

## Erweiterung „Die drei Reiche“

44 Karten plus 3 Spielsteine nach dem Vorbild des Magic-Blocks Dominaria (2018), angesiedelt im Königreich Puddlehold, im Sultanat Sandpfuhl und im Shogunat Nassreis. Im Menü wählbar unter „Edition“ (Grundspiel, Die drei Reiche, Beides).

| Mechanik | Vorbild | Umsetzung |
|---|---|---|
| Bonus | Kicker | `kicker` (Zusatzkosten), `kfx` ersetzt `fx`, `kcounters`, Auslöser `on.kicked`; das Spiel fragt „mit oder ohne Bonus“ |
| Sage | Saga | `saga: [Kapitel I, II, III]`; Kunde-Marke beim Eintreten und zu Beginn der eigenen Hauptphase, danach Friedhof |
| Historisch | Historic | Legenden, Artefakte, Sagen; Auslöser `on.castHistoric` |
| Legendäre Hexerei | Legendary sorcery | nur mit eigener legendärer Kreatur wirkbar |
| Gefolge | „Solange du eine Legende kontrollierst“ | `whileLegend: {p, tt, kw}` |

Karten in `js/cards-reiche.js`, Tests in `test/reiche.test.mjs`, Balancing mit `node test/balance.mjs 2000 reiche basis` (Stammdecks der Erweiterung gegen das Grundspiel: 49 % zu 51 %). Neue Figuren zeichnet `python3 tools/reiche_sprites.py` (Siege-Sprites umgefärbt und eingekleidet, dazu Koi, Frosch, Bambus, Gegenstände und Kulissen), die Szenen baut `python3 tools/cardart_reiche.py`.

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/cards.js` | Kartendatenbank, Stammdecks, Zufallsdecks |
| `js/engine.js` | Regel-Engine, DOM-frei: Zugablauf, Stapel und Priorität, Kampf, Auslöser, Zustandsprüfungen, 1v1/2v2 |
| `js/ai.js` | KI: Landwahl, Zauber nach Punktwert, sichere Angriffe, vorteilhafte Blocks, Notblocks |
| `js/builder.js` | Deckbau: Kartenpool mit Filtern, Standard-Regeln (mindestens 60 Karten, höchstens 4 gleiche, Standardländer beliebig) |
| `js/decks.js` | Eigene Decks in `ph.cards.decks`, Abgleich mit dem Konto (neuester Stand je Deck gewinnt, Löschungen bleiben 90 Tage als Grabstein) |
| `js/account.js` | Das Raid-Konto (gleiche Schlüsselableitung und Sitzung `raid.account`): Name + Passwort (PBKDF2 im Browser), Wiederherstellungscode, Decks im Extra-Speicherplatz 9 des Puddlehold-Workers (`ledestru.github.io/worker`) |
| `js/ui.js` | Menü, Spieltisch, Zielwahl, Angriff/Blocken, Vorschau, Chronik, Web-Audio-Töne |
| `css/karten.css` | HerpDerp-Skin nach `siege/client/css/herpderp.css` |
| `assets/cards/` | Kartenbilder (Szenen): `python3 tools/cardart.py` setzt Hintergrund je Farbe, Figuren und Effekte aus dem Siege-HerpDerp-Set zusammen (braucht `../siege`) |
| `assets/art/` | Einzelsprites für Länder auf dem Tisch und als Quelle: HerpDerp-Sprites aus `siege/client/assets/herpderp` und die fünf Länder aus `tools/pfuetzen.py` |
| `assets/ui/`, `assets/fonts/` | Panel, Pergament, Texturen, Jersey 10 / Micro 5 (OFL) aus Siege |

Neue Karte: Eintrag in `C` in `js/cards.js`. Effekte sind kleine Bausteine (`op: 'damage' | 'destroy' | 'pump' | 'token' | 'draw' | …`, Liste in `runFx` in `js/engine.js`); Auslöser unter `on` (`enter`, `die`, `attack`, `upkeep`, `otherEnterMine`, `otherDies`, `combatDamagePlayer`).

Einstellungen im Browser: `ph.karten` (Spielart, Farben, Deckart), Ton über das gemeinsame `ph.audio`.

## Prüfen

Jeder Push auf `main` führt die Regeltests aus und veröffentlicht das Spiel über GitHub Pages (`.github/workflows/pages.yml`).

```bash
node --test test/engine.test.mjs   # Regeltests + KI-gegen-KI-Partien
node --test test/decks.test.mjs    # Deckregeln, Abgleich, Speicherformat
node test/sim.mjs 100              # 200 KI-Partien: Abstürze, Ø Zuglänge, Siege je Deck
python3 -m http.server                    # dann http://localhost:8000/
```

## Vereinfachungen gegenüber dem Vorbild

- Manapool wie bei Magic (Land anklicken), fehlendes Mana tappt das Spiel automatisch. Mana „beliebiger Farbe“ von Hand erzeugt landet als ✶ (Joker) im Pool statt mit Farbwahl.
- Schadensverteilung auf mehrere Blocker automatisch (schwächster zuerst).
- Kein Beginn-des-Kampfes-Schritt, kein Doppelschlag, keine Planeswalker, nur ein Landtyp je Farbe.
- 2 gegen 2 nur mit KI-Knappe; Mehrspieler über das Netz fehlt noch.
- Nur Deutsch.
