# Store-Listing: Bedienungsanleitung

Texte: `de.md` (Standard-Sprache) und `en.md`. Jede Datei enthält Titel, Kurzbeschreibung, Langbeschreibung, "Was ist neu", Kategorie und Screenshot-Plan. Die Zeichenzahlen stehen in den Überschriften.

Alle Play-Console-Angaben unten sind **laut Vorwissen, in der Play Console prüfen** (Menüs und Limits ändern sich).

## Wo eintragen

Play Console > App auswählen > **Wachsen > Store-Präsenz > Haupt-Store-Eintrag** (englische Bezeichnung: Grow > Store presence > Main store listing). Standardsprache der App auf Deutsch setzen, dann unter **Übersetzungen verwalten** Englisch (en-US oder en-GB) hinzufügen und `en.md` einfügen.

| Feld in der Console | Quelle | Limit (laut Vorwissen) |
|---|---|---|
| App-Name | Titel | 30 Zeichen |
| Kurzbeschreibung | Kurzbeschreibung | 80 Zeichen |
| Ausführliche Beschreibung | Langbeschreibung | 4000 Zeichen |
| Was ist neu | wird je Release unter **Release > Produktion > Release-Details** eingetragen | 500 Zeichen |

Den Inhalt jeweils nur aus dem Codeblock kopieren (ohne die Zeilen mit drei Backticks).

## Nötige Grafiken (laut Vorwissen, in der Play Console prüfen)

| Grafik | Format | Hinweis |
|---|---|---|
| App-Icon | 512 x 512 px, PNG | Kein Text mit Preis, Bewertung oder Superlativ |
| Feature-Grafik | 1024 x 500 px, PNG oder JPG | Pflicht für den Eintrag |
| Screenshots Smartphone | mind. 2, höchstens 8 | Seitenverhältnis und Mindestgröße in der Console prüfen; Empfehlung 5-6 im Hochformat |

Die Grafiken liegen unter `store/` (vom Grafik-Agent erzeugt). Reihenfolge der Screenshots und Bildunterschriften: Abschnitt "Screenshots" in `de.md` bzw. `en.md`. Tablet-Screenshots sind optional.

## Weitere Pflichtangaben im Eintrag

- Kategorie: Spiel > Strategie.
- Kontakt-E-Mail (öffentlich), Datenschutz-URL: `https://puddlehold.com/maze/legal/privacy.html`.
- Altersfreigabe, Datensicherheit, Zielgruppe, Händlerstatus: Vorschläge in `docs/legal-todo.md`, Abschnitt 3. Hier nichts duplizieren.
- Preis 2,99 EUR (Bezahl-App): unter **Monetarisieren > Produkte > App-Preise**; eine kostenpflichtige App lässt sich später nicht auf kostenlos umstellen.

## Vor dem Einfügen prüfen

1. Zeichenzahlen in der Console (sie zählt ggf. anders, z. B. bei Umlauten oder Zeilenumbrüchen).
2. Offen aus dem Spiel selbst, noch gegen den Stand der App abgleichen:
   - Der Satz "spätestens nach 30 Sekunden automatisch" gilt laut Code (`src/net/match.ts`, Standard 30 s) für den Mehrspielermodus. Im Einzelspieler-Text ist er nicht enthalten.
   - "Offline spielbar" stimmt nur, wenn der Android-Build eingebettet läuft (Capacitor, Basis `./`). Gerätetest steht laut `handover.md` aus.
   - Mehrspieler ist laut `handover.md` nicht live zwischen echten Geräten getestet. Der Text macht deshalb keine Aussage zur Verbindungsqualität. Bei Bedarf Satz zum Mehrspieler erst nach dem Live-Test ergänzen.
   - Der Datenschutz-Hinweis in der Langbeschreibung kann entfallen, wenn die rechtliche Prüfung das anders bewertet.
3. Titel, Kurzbeschreibung und Grafiken: keine Markennamen anderer Spiele, keine Superlative, Preis- oder Bewertungsangaben.
