# Übergabe: Puddlehold: Maze

Stand: 16. Oktober 2026, nach Commit `264ffd7` (Migration auf Vite, TypeScript und Phaser, Paketversion 11.0.0).

## Worum es geht

Puddlehold: Maze (früher Irrgarten Wacht) ist ein Maze-Tower-Defense-Spiel im Stil der alten Warcraft-3-Mods (Gem TD, Element TD), angesiedelt im Mittelalter à la Stronghold und Siedler 3. Die Türme bilden selbst den Weg der Gegner. Plattform: vor allem Smartphones im Browser (Hochformat, Seitenverhältnis wie 20:9-Handys); Desktop-Browser (1280×720 bis 2560×1440) zusätzlich im Querformat-Layout. Das ganze Spiel entsteht mit Claude.

- **Betrieb:** GitHub Pages unter `puddlehold.com/zaun/` (`/maze/` leitet weiter). Bis Version 10 lief das Spiel als Claude-Artefakt (Single-File, `room`-Capability); dieser Betrieb ist eingestellt.
- **Repo:** Monorepo `ledestru/puddlehold`, Ordner `games/maze` (früher `ledestru/maze` und `irrgarten-wacht`, archiviert). Hauptseite puddlehold.com kommt aus demselben Repo.
- **PWA:** vite-plugin-pwa, offline-fähig. Android-App-Build läuft nur auf manuellen Start.
- **Referenz:** `reference/legacy.html` ist das alte Spiel, unverändert, und Maßstab für Verhaltensgleichheit.
- **Grafik:** HerpDerp-Stil aus Feudal Siege (Cartoon mit dicken Tintenkonturen), für HUD und Spielfeld. Sprites und Zuordnung: `src/render/herpderp/README.md`.

## Stack

| Bereich | Technik |
|---|---|
| Sprache und Build | TypeScript (`tsc --noEmit`), Vite 8 |
| Spiel-Engine | Phaser 4.2.1 (Rendering des Spielfelds) |
| Tests | Vitest (Logik, Netz, UI), Playwright (Python, Ende-zu-Ende) |
| PWA | vite-plugin-pwa (Manifest, Offline-Precache) |
| Mehrspieler | Trystero 0.26.0 (WebRTC, Signalisierung über öffentliche Nostr-Relays, kein eigener Server) |
| Schriften | Jersey 10 und Micro 5 (OFL, Dateien in `src/ui/herpderp/`), nur in ihren Design-Größen (18,667 px bzw. 11 px und Vielfache) |
| Deployment | GitHub Pages über GitHub Actions |

## Dateien und Ordnerstruktur

| Pfad | Inhalt |
|---|---|
| `index.html` | Vite-Einstieg |
| `src/main.ts` | Startpunkt |
| `src/logic/` | Reine Spiellogik ohne Phaser und DOM: Konfig, Karte, Wegfindung, Wellen, Türme, Helden, Shop, Simulation (`sim.ts`), Zustand (`state.ts`), Zufall (`rng.ts`) |
| `src/game/` | `controller.ts` (Fassade für UI und Rendering), `mpSession.ts` (Mehrspieler-Sitzung) |
| `src/render/` | Phaser: `scenes/BootScene.ts`, `scenes/BoardScene.ts`, prozedurale Texturen (`textures.ts`), Palette, Straßen |
| `src/ui/` | Layout, Verdrahtung (`wire.ts`), i18n (DE/EN), Styles (`style.css`), Schriften |
| `src/audio/` | Synthesizer (`synth.ts`) und Musik (`music.ts`) |
| `src/net/` | `transport.ts` (Schnittstelle), `match.ts` (Ablauf), `protocol.ts` (Presence-Format), `adapters/broadcast.ts`, `adapters/trystero.ts` |
| `src/**/*.test.ts` | Vitest-Tests neben dem Code; `sim.legacy.test.ts` prüft gegen das Original |
| `public/` | `manifest.webmanifest`, Icons, Rechtstexte |
| `reference/legacy.html` | Altes Spiel, nur Referenz für Tests, nicht im Build |
| `scripts/make-icons.mjs` | Erzeugt die PWA-Icons |
| `tests/` | Python-Playwright-Skripte, `mock_room.js` (Altstand) |
| `versions/singleplayer-v8.html` | Archiviert, nicht mehr im Betrieb |
| `.github/workflows/deploy.yml` | Test, Build und Deployment |

## Befehle

```bash
npm test            # Vitest
npm run typecheck   # tsc --noEmit
npm run build       # Typecheck + Vite-Build nach dist/
npm run dev         # Entwicklungsserver
npm run preview     # Vorschau auf Port 8765 (Basis /zaun/)
python tests/test_mehrspieler.py   # Playwright-Skripte, Ziel per GAME_URL
```

## Architektur

1. Die Logik (`src/logic`) kennt weder Phaser noch DOM und ist deshalb mit Vitest direkt testbar.
2. Der Controller (`src/game/controller.ts`) ist die einzige Fassade für UI und Rendering; Zustand wird nur über seine Methoden geändert.
3. Die Simulation liefert Ereignisse (`SimEvent`); UI und Ton reagieren darauf, die Simulation kennt sie nicht.
4. Meldungen sind Textschlüssel (`TextRef {key, params}`), die UI löst sie per i18n in DE oder EN auf.
5. Der Mehrspieler-Ablauf (`src/net/match.ts`) ist transportunabhängig und kennt nur das `Room`-Interface.
6. Das Transport-Interface (`src/net/transport.ts`) hat zwei Adapter: `broadcast` (BroadcastChannel, für Tests und Tabs auf demselben Ursprung) und `trystero` (WebRTC).
7. Die Phaser-Szene (`BoardScene.ts`) zeichnet nur den Zustand des Controllers; Figuren, Gebäude, Pflanzen, Boden und Geschosse kommen aus dem HerpDerp-Sprite-Blatt (`scripts/herpderp-sprites.py`), Turmsockel, Palmen, Schilf und Ufer werden im selben Stil gemalt. Alle Texturen liegen in dreifacher Auflösung vor (`SS` = 3); das Brett rendert mit Kamera-Zoom 1, 1,5 (Handys, hohe DPI) oder 2 (ab 1300 Geräte-Pixeln Höhe).
8. Die Zeit läuft in festen Schritten (`STEP` = 1/60 s, Frame-Obergrenze 50 ms), damit Replays und Tests deterministisch bleiben.

## Spielinhalt

- **Feld:** 11 × 15 Felder, Tor oben links (1,0), Burg unten rechts (9,14). Die Gegner suchen per Breitensuche den kürzesten Weg. Es darf nie komplett zugebaut werden.
- **Türme:** Bogen, Katapult (Fläche), Netz (bremst), Gift (Schaden über Zeit). Jeder hat 10 Stufen, der Sockel wird bronzen, silbern und golden.
- **Gebiete:** Wald, Winter, Sand, Wasser und Herbst. Jedes hat eigene Bodenfarben, Bäume, Wetter, eine eigene Musik und eigene Gegnernamen und -farben. Bei jedem Neustart gibt es eine neue Zufallskarte.
- **Gegner:** 30 Wellen. Die Stufen steigen von Bettler über Räuber, Händler, Soldat, Krieger und Ritter bis zum Hauptmann. Jede 5. Welle fliegt, jede 10. Welle bringt einen Boss.
- **Helden** (vor jedem Spiel wählbar, je 10 Stufen, Fähigkeiten Stärke, Tempo, F1, F2 und eine passive Fähigkeit):
  - **Zauberer:** Zauberblitze. F1 Schock (Welle, bremst), F2 Feuerball. Passiv: Türme +10 % Schaden.
  - **Ritter:** Nahkampf. F1 Wirbel, F2 Ansturm (springt hin und betäubt). Passiv: Türme +10 % Schaden.
  - **Amazone:** Speere mit großer Reichweite. F1 Speerhagel, F2 Jagdrausch. Passiv: Türme +6 % Reichweite.
  - **Koch:** Bratpfanne. F1 Pfefferwolke (bremst und brennt), F2 Festmahl (+1 Leben und Gold). Passiv: mehr Gold für Gegner in seiner Nähe.
- **Oberfläche:**
  - Icon-Leiste unter dem Feld: Tempo, Musik, Ton, Neustart (Neustart mit zweitem Tippen).
  - Darunter die Heldenleiste mit den Fähigkeiten-Knöpfen, dann die Wellenanzeige mit Gegner-Vorschau, dann die Turmauswahl und das Info-Feld.

## Varianten, Themen-Gebiete, Tageslabyrinth, Wettrennen (Testversion 06.11.2026)

- **Varianten** (Menü unter „Allein“, „1 gegen 1“, „Wettrennen“; einzeln an/aus, gespeichert unter `maze.variants`; URL `?var=fth`): Logik in `src/logic/variants.ts`.
  - **Nebel:** Licht um Burg (2,6), Held (2,4), Türme (1,5) und Feuerschalen (3,2, 6 Gold, blockiert keinen Weg). Türme und Held treffen nur sichtbare Gegner.
  - **Fallen und Tore:** Erdstoß-Falle (10 Gold, auch auf dem Weg, trifft im Takt 0,8 s von 2 s, Schaden 6 + 2,5 × Welle pro Sekunde). Zwei Fallgitter mit je einer Druckplatte: der Held stellt sich drauf, das Gitter schließt oder öffnet; Schließen nur, wenn ein Weg bleibt.
  - **Jäger:** ab Welle 2 pro Welle ein Wolf, der den Helden um Türme herum jagt; bei Kontakt 3 s betäubt und 3 + Welle Gold weg, der Wolf beginnt am Tor neu. Er verschwindet mit dem letzten Gegner der Welle.
- **Themen-Gebiete** (`THEMES` in `map.ts`, nicht im Zufall): Burgkeller (Geröll, Tempo ×0,45), Sumpf (Schlamm ×0,6), Eishöhle (Eis ×1,5). Gilt für Gegner und Held.
- **Tageslabyrinth** (`src/logic/daily.ts`): Gebiet, Held, Varianten und Karte aus dem UTC-Tag. Bericht mit `extra.daily`, eigene Liste `maze@YYYYMMDD` (Worker: `maze` in `DAILY_GAMES` nötig).
- **Wettrennen** (Modus `race`): gleiche Karte und Varianten des Hosts, kein Creep-Shop, jeder startet Wellen selbst; wer zuerst Welle 30 schafft, gewinnt. Presence-Felder `md`, `vr`.
- Partien mit Varianten oder Themen-Gebiet gehen nicht in die normale Bestenliste (`isCustom`).
- Sprites: Wolf, Feuerschale (brazier), Zaun (Fallgitter), Druckplatte (pad_shop), Säule, Geröll, Erdstoß (fx_slam), Schlamm aus Siege (`scripts/herpderp-sprites.py`). Das Sprite-Blatt ist jetzt 4090 px hoch, nahe an der Grenze von 4096.

## Mehrspieler 1 gegen 1

- Im Startmenü: „Spiel erstellen“ erzeugt einen 4-stelligen Code, der Gegner gibt ihn bei „Beitreten“ ein. Beide spielen auf derselben Karte (der Host gibt Startwert und Gebiet vor).
- **Creep-Shop** in der Bauphase: sieben Stufen von Bettler bis Hauptmann. Preis und Stärke steigen mit der Welle, pro Sorte gibt es ein Limit pro Welle. Gekaufte Creeps laufen in der nächsten Welle beim Gegner mit. Jeder Kauf erhöht das Einkommen am Wellenende um 20 % des Preises.
- **Wellenstart:** Beide drücken „Bereit“, dann startet die Welle bei beiden gleichzeitig.
- **Sieg:** Wessen Burg zuerst fällt, verliert. Überstehen beide alle 30 Wellen, gewinnt, wer mehr Leben hat. Verlässt der Gegner das Spiel für 30 Sekunden (auch Hintergrund-Tabs senden per Timer weiter), gewinnt der andere.
- **Technik:** Transport über Trystero. Der Spielstand läuft als kompakte Presence (`src/net/protocol.ts`, höchstens 4096 Zeichen). Gesendet wird höchstens etwa 5-mal pro Sekunde (`PUSH_MIN_MS` = 200 ms), im Warteraum mindestens jede Sekunde (`LOBBY_PUSH_MS`).

## Bewusste Entscheidungen des Nutzers

- **Abgelehnt:** isometrische 3D-Ansicht. Der Code liegt nicht mehr im Spiel. Ebenso eine Lichtstimmung auf dem Feld und halbtransparente Flecken auf dem Boden („Schleier“).
- Türme haben ein einfaches Stufensystem mit 10 Stufen, keine Upgrade-Pfade.
- Kurze Button-Namen und Icons statt Text für Ton und Tempo.

## Bekannte Einschränkungen

- Trystero ist nicht live verifiziert. Geprüft ist nur der lokale Weg; ein Test zwischen zwei Geräten in verschiedenen Netzen steht aus.
- Die Nostr-Relays sind aus der Entwicklungsumgebung nicht erreichbar.
- Der Verbindungsfehler aus Version 9 („Er sucht das Spiel, joint aber nicht.“) ist nicht geklärt. Ob der neue Transport ihn behebt, ist offen.
- Das Bundle besteht aus App-Chunk (ca. 190 kB) und Phaser-Chunk (ca. 1,4 MB); der Sprite-Atlas ist 2,6 MB.
- Das Spielfeld zeigt kein Wetter.

## Testen

1. **Vitest:** `npm test` prüft Logik, Netzprotokoll, Adapter und UI-Verdrahtung. `sim.legacy.test.ts` vergleicht die Simulation mit dem Originalverhalten. Der Workflow führt `npm test` vor dem Build aus.
2. **Playwright (Python):** Die Skripte in `tests/` sind noch auf den Altstand zugeschnitten (sie fügen einen `window.__dbg`-Zugang in die Single-File-Seite ein und nutzen `mock_room.js`). Sie müssen für die Vite-Version angepasst werden. Das Ziel wird per `GAME_URL` gesetzt.

## Deployment

- Workflow `.github/workflows/deploy.yml`: läuft bei jedem Push auf `main` und manuell. Schritte: `npm ci`, `npm test`, `npm run build`, Upload von `dist/`, Deployment.
- Voraussetzung in GitHub: Unter Settings → Pages muss die Quelle auf **GitHub Actions** stehen.
- Basis-Pfad `/zaun/` (`vite.config.ts`, überschreibbar über die Variable `BASE`).

## Stand der Migration

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Grundgerüst: Vite, TypeScript, Phaser 4, Vitest, Pages-Workflow | erledigt |
| 2 | Logik, Audio, Netz, Simulation (Teilschritte 2A bis 2C) | erledigt |
| 3 | Layout, i18n, Styles, PWA-Grundlage (Commits `22b285e`, `2f6370e`) | erledigt |
| 4 | Phaser-Szene, Texturen, Controller (`ee971b3`) | erledigt |
| 5 | UI-Verdrahtung, spielbarer Einzelspieler (`c78b5b4`) | erledigt |
| 6 | Mehrspieler-Ablauf, transportunabhängig (`264ffd7`) | erledigt |
| 7 | Trystero-Adapter (`942391b`); UI für Mehrspieler | Adapter erledigt, UI in Arbeit |

Offen:
- Deployment live (Pages-Quelle prüfen, ersten Lauf des Workflows abwarten).
- Live-Test von Trystero zwischen echten Geräten.
- Ggf. TURN-Server, falls WebRTC in strengen Netzen scheitert.

## Balance

- `src/logic/balance.bot.test.ts` (nur mit `BOT=1 npx vitest run src/logic/balance.bot.test.ts`, optional `BOT_SEEDS`, `BOT_HERO`): Bot baut eine Serpentine aus vier Turmreihen, baut Bogentürme zuerst, wertet auf und meldet die erreichte Welle.
- Befund: Welle 10 ist für diesen Bot keine Wand; er scheitert meist bei 13 bis 24 (Flugwellen 15/20, Boss 20). Mittelwert 12 Seeds Zauberer: 18,3 vorher, 19,3 nachher (Amazone 18,6 → 19,7).
- Änderung: `waveHp` wächst bis Welle 12 mit 1,21^n (Parität zum Original, von `sim.legacy.test.ts` geprüft), danach mit 1,17^n.
- Änderung 06.11.2026: späte Wellen waren rechnerisch kaum schaffbar (Welle 29: 128.000 HP bei rund 3.650 Gold im ganzen Lauf; jeder neue Gegnertyp und die wachsende Anzahl multiplizierten sich auf `waveHp`). Ab Welle 13 ist die Gesamt-HP einer Welle jetzt `waveHp(n) × 19,2` (Raben ×0,45, Boss ×1,25), unabhängig vom Gegnertyp; Spätwachstum 1,15^n statt 1,17^n. Welle 29 hat damit rund 30.000 HP. Bot (10 Seeds, Zauberer): Mittel 19,5 → 23,2, beste Seeds Welle 27 bis 29 statt 22 bis 23. Wellen 1 bis 12 unverändert. Endgültig nur per Spieltest zu bewerten.

## Ideen und offene Punkte

- Mehrspieler-Verbindung mit echten Geräten prüfen und den Fehler aus Version 9 klären (siehe Einschränkungen).
- Computer-Gegner für den 1-gegen-1-Modus, angeboten, noch nicht gebaut.
- Turmfiguren könnten beim Schießen ihre Angriffsbilder aus dem HerpDerp-Satz abspielen. Angeboten, noch nicht gebaut.
- Balance der vier Helden nach echten Partien nachjustieren.
- Handy-App als PWA (Entscheidung laut CLAUDE.md). Godot gilt nicht mehr; Capacitor ist für die Play-Store-App wieder aktuell (siehe „Android-App“).

## Android-App

- **Ziel:** Google Play, Bezahl-App (Einmalkauf), ohne Werbung, In-App-Käufe und Konten. Capacitor 8.5.3 (Android), targetSdk 36, minSdk 24, Release als AAB.
- **appId:** `de.irrgartenwacht.game` (`capacitor.config.ts`, Konstante `APP_ID`). Nach der Veröffentlichung PERMANENT.
- **Build:** `npm run build:app` (Vite-Modus `app`: Basis `./`, ohne Service Worker), dann `npx cap sync android`; Projekt unter `android/`. Pages-Build unverändert.
- **Version:** `versionName` aus `package.json`, `versionCode` in `android/version.properties` (bei jedem Upload von Hand erhöhen).
- **Signierung:** über `android/keystore.properties` oder `IRRGARTEN_*`-Umgebungsvariablen, keine Geheimnisse im Repo. Anleitung: `docs/android-release.md`.
- **Stand:** Konfiguration, Icons, Splash, Zurück-Taste (`src/app/native.ts`) vorbereitet. **Nicht gebaut**: in der Entwicklungsumgebung fehlt das Android-SDK und `dl.google.com` ist gesperrt. Erster Gradle-Lauf und Gerätetest (inkl. WebRTC) stehen aus.

## Zaunwacht (2026-11-08)

- Maze und die Handy-Zaunwacht sind zu einem Spiel unter `/zaun/` zusammengelegt. Alte Handy-Zaunwacht (`games/survivor/client/zaun`) wird nicht mehr veröffentlicht, `/survivor/zaun/` und `/maze/` leiten nach `/zaun/` (`maze/sw.js` räumt den alten Service Worker ab).
- Neuer Modus `zaun` (Standard im Menü): Zäune (2 Gold, Wand), Wachen Bogen, Mönch, Netz, Gift, Landsknecht, Katapult; Karten nach jeder Welle (`CARDS`), Gegner mit Rüstung, Schaden und Golddiebstahl, Bosse in Welle 5, 10, 15.
- Schlachtfelder: Offenes Feld, Feldweg (feste Route, Wachen auf jedem Feld daneben, `GameState.offroad`), Halboffen (Hecke und Bach mit je zwei Lücken), Nebelnacht (Nebel, Wachen leuchten). URL-Parameter `?field=`.
- Welten: alle 11 Gebiete (`ALLBIOMES`, neu Frühlingswiese, Tundra, Verlies) im Menü wählbar, Zufall aus allen. Klassisches Maze würfelt weiter nur aus `BIOORDER`, das Tageslabyrinth aus der alten festen Liste.
- Kaserne und Burg: v6-Sprites `barracks`/`keep`, größer und auf einem gepflasterten Hof am Wegende (`road.ts`).
- Balance: `BOT=1 BOT_SEEDS=20 npx vitest run src/logic/zaun.bot.test.ts`.
- Mehrspieler nutzt klassische Regeln (im Menü so beschrieben).

### Revision 11.11.2026 (ZAU-01 bis ZAU-51)

- Ältere Browser: Build-Ziel ES2020/Safari 14/Chrome 87, Rückfälle für `roundRect`, `dvh`, `:has()` und `zoom`.
- Lauf wird zwischen Wellen in `sessionStorage` gesichert (`src/logic/save.ts`, `src/app/runSave.ts`); Sprachwechsel und Neuladen kosten nichts mehr, eine laufende Welle fragt vorher.
- Chronik: Zaunwacht (`extra.var = 'zaun'`), Varianten (`custom`) und Tageslabyrinth werden gemeldet; Listen `maze-zaun`, `maze`, `maze@Tag`.
- Balance neu (`ZBUDGET`, `HP_GROWTH_LATE`, Boss 1): Zaunwacht-Bots 31 bis 35 von 40 Siegen je Feld, Klassisch 3 von 10. Der Abgleich mit `reference/legacy.html` gilt nur noch bis Welle 8.
- Ton: Gesamtregler und Pegel in `ph.audio` (master, music, sfx wie in Siege), Master rund +20 dB mit Limiter, Ton aus bei verstecktem Tab.
- Grafik: HUD-Symbole als Pixel-Icons (`scripts/ui-icons.py`), Sonderboden mit hartem Pixelrand, Bögen als verlustfreies WebP, Bewegung zwischen zwei Schritten interpoliert.
- Helden heißen nach ihren Figuren: Bannerträgerin (Jeanne, intern `amazone`), Kräuterfrau (Hildegard, intern `koch`).
- Web-Build mit Content Security Policy (`vite.config.ts`), neue Versionen werden erst im Startmenü geladen.
- Offen: Angriffsbilder für Wachen und Gegner (ChatGPT-Bogen nötig); Startmenü-Reihenfolge und doppelter Startknopf liegen in der gemeinsamen Lobby.
