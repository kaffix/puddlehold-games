# Puddlehold: MOBA

Ein 4-gegen-4-MOBA im Mittelalter-Satire-Setting. **Burg Mumpitz** (Südwesten) gegen **Burg Morast** (Nordosten) auf einer Karte mit drei Lanes, Fluss, Wald-Lagern und Schwarzmärkten. Freie Plätze füllen Bots. 20 Helden: 10 aus Puddlehold: Siege und 10 aus dem Sultanat.

Live: https://puddlehold.com/moba/

## Starten

Voraussetzung: Node.js ≥ 18.

```bash
npm install
npm start          # http://localhost:8080
```

- **Einzelspieler:** „Einzelspieler“ → Held wählen; 7 Bots spielen mit und gegen dich. Die Simulation läuft im Browser (gleicher Code wie der Server).
- **Mehrspieler:** Das Menü ist die Lobby: offenes Spiel anklicken oder rechts ein neues eröffnen (Spielname, optional Passwort); Freunde kommen über den Einladungslink aus der Top-Bar. Im Spiel Team und Held wählen, der Gastgeber startet. „Allein spielen“ startet gegen Bots. Port per `PORT=9000 npm start`.

Steuerung: Rechtsklick bewegen/angreifen, A + Linksklick Angriffsbewegung, Klick auf eigenen Creep unter 50 % Leben = Wegschnappen, Q W E R Fähigkeiten (zweiter Druck bricht das Zielen ab), Shift+Q/W/E/R Fähigkeit lernen, 1–6 Gegenstände, X Halten, Tab Punktetafel, B Laden, H Hilfe, Esc Pause.

Am Handy (am besten am PC spielen): Tippen bewegt oder greift an, ein Finger zieht die Kamera, zwei Finger zoomen. Knöpfe am rechten Rand für Laden, Punkte, Hilfe, Kamera zum Helden, Stopp und Angriffsbewegung; Verkaufen über den Knopf im Laden.

### GitHub Pages

Jeder Push auf `main` testet und veröffentlicht das Spiel unter https://puddlehold.com/moba/ (`.github/workflows/pages.yml`). Ohne Server läuft Mehrspieler direkt von Browser zu Browser (`client/js/p2p.js`, WebRTC über PeerJS, MIT-Lizenz, unter `client/vendor/`). Wer ein Spiel eröffnet, ist Gastgeber.

### Render (optional)

`render.yaml` beschreibt einen kostenlosen Render-Webdienst, der Spiel und Mehrspieler-Server gemeinsam ausliefert (render.com → New → Blueprint → Repository wählen).

## Spielablauf

1. Alle 30 s läuft je Team eine Creep-Welle über jede Lane. Wer den letzten Schlag setzt, bekommt das Gold (Last Hit).
2. Türme schützen in Reihenfolge: äußerer Turm, innerer Turm, Kaserne, die zwei Burgwachen, dann die Burg. Gefallene Kasernen machen die gegnerischen Creeps auf dieser Lane stärker.
3. Wald-Lager geben Gold, Erfahrung und einen Segen. Im Fluss: Pfützenflaschen (Runen) alle 2 Minuten, das Hühnerkampf-Huhn (Teamsegen) und der Höhlentroll (Ablassbrief = zweites Leben).
4. Stufe 6 schaltet die Ultimative frei. Nebel des Krieges: Sicht nur durch eigene Einheiten, Gebäude und Vogelscheuchen (Wards).
5. Wer die gegnerische Burg zerstört, gewinnt.

## Ton und Musik

Alle Geräusche und die Musik werden im Browser per Web Audio erzeugt (`client/js/audio.js`, `client/js/audio/`), es gibt keine Audiodateien. Die Musik (Laute, weicher Akkordteppich, Rahmentrommel) wird zwischen ruhig, Kampf und Bossfight dichter oder lockerer, je nachdem was um den Helden passiert. M schaltet den Ton, N die Musik; Lautstärken im Pausenmenü.

## Architektur

| Ordner | Inhalt |
|---|---|
| `shared/` | Autoritative Simulation (`game.js`), Daten (`data.js`), Karte (`map.js`). DOM- und Node-frei, läuft auf Server und im Browser. |
| `server/` | HTTP-Static-Server + WebSocket (`ws`, Ping alle 15 s, stumme Verbindungen werden getrennt), Räume mit 30-Hz-Simulation und 15-Hz-Snapshots. |
| `client/` | Canvas-2D-Isometrie-Renderer mit HerpDerp-Sprites (`client/assets/herpderp`, Atlas aus `npm run atlas`; wenige Figuren und Kleinteile sind noch prozedural, Liste in `scripts/check-sprites.js`), DOM-HUD, i18n (`client/i18n/de.json`, `en.json`). |
| `electron/` | Desktop-Hülle für einen Steam-Build (startet den Server lokal). |
| `test/` | `node:test`-Tests für Simulation (`moba.test.js`), Ton und Server. |
| `scripts/` | Gates (`check-syntax`, `check-i18n`, `check-sprites`), Sprite-Werkzeuge (`hero-sheets.py` schneidet die Helden-Sheets aus `art/sheets/raw`, Prompts in `art/sheets/PROMPTS.md`; `import-lords-creeps.py` holt die Morast-Creeps aus Lords, `neutral-emblems.py` setzt Löwe und Palme aus Lords statt Kreuz und Halbmond auf die Teamgebäude, nach neuer Gebäudegrafik erneut ausführen) `bot-sim.js` (Balance-Probe ohne Browser) und `balance-sim.js` (Siegquoten je Held über viele Bot-Partien: `node scripts/balance-sim.js 150`). |

## Checks

```bash
npm test           # Simulation + Mehrspieler-Server
npm run check      # Syntax aller Module + i18n-Vollständigkeit DE/EN + Sprite-Schlüssel (Waisen nur als Warnung)
npm run sprites:lod  # HerpDerp-Sprites für Zoom 1 rastern (Pillow, numpy, scipy); Pages baut sie bei jedem Deploy neu
npm run atlas      # Sprite-Atlas bauen (Pillow, inkl. Zoom-1-Varianten); Pages baut ihn bei jedem Deploy neu
node scripts/bot-sim.js 40 7   # komplette Bot-Partie (Minuten, Seed)
```

Der Atlas (`client/assets/herpderp/atlas.json` + `atlas-*.webp`) und die Zoom-1-Varianten (`<key>@1.png`, `manifest.lod.json`, `scripts/lod.py`: harte Kanten, kleine Palette, Umriss in der dunkelsten Sprite-Farbe statt Browser-Verkleinerung) sind gitignoriertes Build-Ergebnis. Wer ihn lokal gebaut hat, sieht nach Sprite-Änderungen weiter die alten Bilder, bis er `npm run atlas` erneut ausführt oder `atlas.json` löscht; ohne Atlas lädt der Client die Einzeldateien.

## Desktop / Steam

`npm i -D electron && npm run electron`. Für Steam später `electron-builder` und eine Steamworks-Bridge im Preload ergänzen.

## Rechte

Grafiken: eigene HerpDerp-Sprites unter `client/assets/herpderp`. Schriften Jersey 10 und Micro 5 (SIL OFL, Lizenzen neben den Dateien), PeerJS (MIT) unter `client/vendor/`. Das Menü ist die gemeinsame Puddlehold-Lobby (Entwurf C: Schnell spielen, Modi `team`/`bots`, Räume aller Spiele, Chat) unter `client/vendor/puddlehold-lobby/`, eine Kopie aus `ledestru.github.io/lobby/` per `npm run lobby:import`; dort ändern, nicht hier. Kein Ton von Dateien: Alles wird per Web Audio erzeugt. Keine fremden Namen oder Marken.
