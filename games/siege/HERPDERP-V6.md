# HerpDerp v6

Vorlage für Aussehen und Spielgefühl aller Puddlehold-Spiele im HerpDerp-Stil (Siege, Schlammschlacht, Survivor, Lords, Raid). Jedes neue Spiel und jeder neue Spielteil richtet sich danach. Abweichungen nur mit Begründung (z. B. Genre) und kurz im Code vermerkt. Vergleich und Herleitung: https://claude.ai/artifact/CU58EwP5H9YujH8jPWrSvY

Siege ist die Referenz: Was hier steht, ist in Siege umgesetzt; die anderen Spiele übernehmen die Dateien möglichst unverändert.

## Grafik

- **Sprites:** HerpDerp-Set aus `siege/client/assets/herpderp` (Manifest mit `ss`, `ax`/`ay`, `left`, `hq`). Keine eigenen Kopien neu zeichnen; fehlende Bilder kommen nach Siege.
- **Zoomstufen pixelgenau:** Kamera-Zoom nur in Stufen, bei denen ein Sprite-Pixel auf ganze Gerätepixel fällt; für Stufe 1 gibt es `@1`-Varianten (`scripts/lod.py`), die 1:1 gezeichnet werden.
- **Pixel-Budget:** `pickDpr` wählt ganzzahlige Bruchteile der echten Pixeldichte, höchstens `PIXEL_BUDGET = 8.4e6` Pixel. `lowerQuality()` stuft eine Stufe herunter, wenn über 3 s mehr als die Hälfte der Bilder länger als 28 ms dauert.
- **Trefferrand:** roter radialer Rand per CSS (`#fs-hurt` / `#hurt-edge`), Aufblitzen bei Schaden, Pulsieren unter 30 % Leben. Wo das Spiel schon eine eigene Vignette hat (Schlammschlacht), keine zweite.
- **Atmosphäre:** CSS-Ebene `#atmosphere` über dem Canvas.
- **Kartenrand:** schwarz, wie in Raid.
- **Scharf am Handy:** Wer mit einem Bruchteil der Pixeldichte rechnet, setzt `image-rendering: pixelated` auf den Canvas, sonst zeichnet der Browser das Hochskalieren weich. Sprites ganzzahlig und ohne Glättung zeichnen (`imageSmoothingEnabled = false`), kleinere Größen als vorab verkleinerte Bilder (`@1`), nicht per Glättung im Spiel.
- **Nichts per Code gezeichnet (Revision 11.11.2026):** Gegenstände, Figuren, Icons, Schilder, Flammen und Augen sind immer Sprites. Per Code erlaubt sind nur Linien und Punkte als Effekt (Ringe, Glitzerpunkte, Bogensehne, Hiebspuren, Lichtstrahlen, Wetter) sowie Balken, Schrift, Minikarte, Nebel, Warnflächen und Schatten.

## Bewegung und Animation

- **Fester Simulationstakt:** 30 Hz (`TICK = 1 / 30`), Zeichnen interpoliert.
- **Laufbilder nach Strecke:** `walkStride(phase, moved, dt, ref)` (`client/js/stride.js`): ein Zyklus `CYCLE_S = 0.5` s bei Referenztempo, Rate 0,35 bis 2, ein Sprung über 2 Kacheln zählt nicht als Schritt.
- **Sterben:** Fall in 0,4 s, weg nach 1,8 s, `corpseAlpha = clamp(2 * (1 - t / 1.8))`. Ausnahme Lords (RTS): Leichen 8 s plus 4 s Ausblenden.
- Animationen werden Bild für Bild geprüft (Sterben, Treffer, Angriff, Stehen, Laufen, Effekte, Gegnerverhalten), nicht nur im Code.
- **Blickrichtungen:** Stehen und Laufen gibt es in fünf Richtungen (gespiegelt acht), Angriff, Treffer, Tod und Zauber nur in der Seitenansicht. Eine Figur, die nach oben läuft, dreht beim Zuschlagen in die Seitenansicht. Das ist eine bekannte Grenze von v6; Aktionsbilder je Richtung wären ein eigener Zeichenauftrag.
- **Gleiche Bildzahl je Richtung:** Neue Figuren bekommen in jeder Blickrichtung gleich viele Lauf- und Stehbilder. Ältere Figuren haben je Richtung 8 bis 10 Laufbilder; das fällt kaum auf, weil die Laufphase über die Strecke läuft.
- **Breitenprüfung:** `check-sprites` (Lande unter: `tools/size-check.py`) meldet ein Steh- oder Laufbild, das mehr als 1,5-mal so breit oder weniger als 0,6-mal so breit ist wie der Median seines Zyklus. So fielen zwei Bilder mit zwei Figuren auf (`raubritter_walk8`, `jp_footman_se_walk5`).

## Ton und Einstellungen

- **Positionston:** Lautstärke und Panorama nach Abstand zur Kamera (`audio/sound-engine.js`).
- **Gemeinsame Einstellungen** (alle Spiele laufen auf puddlehold.com, gleicher Ursprung): `ph.lang` (`de`/`en`) und `ph.audio` als JSON `{muted, musicOn, master, music, sfx}`. Jedes Spiel liest seinen alten Schlüssel einmal als Rückfall.
- **Gemeinsamer Zielpegel (Revision 11.11.2026):** Maß sind Siege, Schlammschlacht und Lords bei Standard-Reglern: im Mittel rund −28 dBFS, solange etwas klingt, Spitzen nicht über −5 dBFS. Neue Spiele werden einmal eingemessen; ein Limiter vor dem Ausgang (wie `audio/engine.js`) fängt Spitzen ab. Häufige Töne (Treffer, Münzen) dürfen nicht 20 dB unter den Signaltönen liegen.
- **Ton fortsetzen:** Bei jeder Eingabe `resume()`, wenn der Kontext `suspended` oder `interrupted` ist (iOS nach Anruf, Siri oder App-Wechsel). Bei verdecktem Tab Musik stumm schalten (`visibilitychange`), wie in Lande unter.
- **Musik:** die gemeinsamen Stücke aus `/music/tunes.js` (Kopien per `scripts/music-import.sh`). Im Menü die Stimmung `menu`, im Spiel `calm`, bei Druck lebhafter.
- **HUD-Zoom:** 1,25 bzw. 1,5 auf großen Bildschirmen.

## Sprites laden

- **Atlas pro Figur:** `scripts/atlas.py` packt jede Figur auf eigene Blätter (Zoomstufen-Varianten `@1` als eigene Gruppe), alles andere in `world`. Blätter werden auf die genutzte Fläche zugeschnitten.
- **Ein Bild pro Blatt:** Der Client hält jedes Blatt einmal dekodiert (ImageBitmap) und zeichnet Fenster daraus (`blit`, `toCanvas` in `render/draw.js`). Kein Canvas pro Einzelbild. Ergebnis beim Umbau: Schlammschlacht 1520 → 930 MB, Survivor 1030 → 635 MB, Lords 812 → 631 MB Browser-Speicher.
- **Gemeinsame Figurenblätter unter puddlehold.com/v6/:** Siege benennt Figurenblätter nach ihrem Inhalt (`v6-<hash>.webp`) und listet sie in `v6.json`. Die Hauptseite (`ledestru.github.io`, Workflow `v6.yml`) spiegelt sie nach `/v6/sheets/` und schreibt `/v6/figures.json`. Die Atlas-Skripte der Spiele vergleichen jede Figur Bild für Bild (Datei und Metadaten, `scripts/v6.py`) und markieren gleiche als `shared`; der Client lädt sie von `/v6/sheets/` und fällt sonst auf die eigenen Blätter zurück. Ein Direktlink ohne Hauptseite lädt also immer alles.
- `scripts/v6.py` ist in allen Spielen dieselbe Datei. Änderungen dort immer in alle Repos kopieren, sonst passen die Prüfsummen nicht mehr.
- Die Hauptseite lädt im Leerlauf die Blätter vor, die mindestens zwei Spiele nutzen (bis 10 MB, nicht bei Datensparen oder 2G).

## Neues Spiel oder neuer Spielteil

1. Sprites aus Siege übernehmen, Atlas mit `scripts/atlas.py` und `scripts/v6.py` bauen.
2. `stride.js`, `dpr.js`/Pixel-Budget, Trefferrand, `#atmosphere`, Sterbe-Timing, `ph.lang`/`ph.audio` übernehmen.
3. Vorher/Nachher-Bilder machen, bevor etwas Sichtbares live geht.
