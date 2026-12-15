# Puddlehold: Siege

Kooperatives Browser-Hero-Siege im Mittelalter-Satire-Setting mit 10 Helden. Bis zu 8 Spieler verteidigen **Burg Mumpitz** gegen Wellen aus wütenden Bauern, betrunkenen Mönchen, Pest-Ratten, Landsknechten, Raubrittern, Katapulten und Ochsen-Rammböcken.

## Starten

Voraussetzung: Node.js ≥ 18.

```bash
npm install
npm start          # http://localhost:8080
```

- **Einzelspieler:** Seite öffnen → „Einzelspieler“ → Held wählen. Die Simulation läuft im Browser (gleicher Code wie der Server).
- **Mehrspieler:** Alle öffnen `http://<host>:8080`, wählen „Mehrspieler“, gleichen Raum-Code (Standard `mumpitz`). Port per `PORT=9000 npm start`.

Steuerung: Rechts-/Linksklick bewegen/angreifen, Q W E R Fähigkeiten (R ist die Ultimative; Flächenzauber: halten zum Zielen, loslassen; oder Symbol anklicken und Ziel anklicken), 1–9 Gegenstände/Tränke benutzen, B Laden, F/G/P/C Teleports, N Musik an/aus, H Hilfe, Esc Pause.

### Im Browser ohne Installation (GitHub Pages)

Jeder Push auf `main` testet und veröffentlicht das Spiel über GitHub Pages: https://puddlehold.com/siege/ (`.github/workflows/pages.yml`: Tests, `npm run atlas`, `npm run build:static` → `dist/`).

Ohne Server läuft Mehrspieler direkt von Browser zu Browser (`client/js/p2p.js`, WebRTC über PeerJS, eingebunden unter `client/vendor/`, MIT-Lizenz). Wer einen Raum-Code zuerst betritt, ist Gastgeber; das Spiel rechnet in seinem Browser, die anderen verbinden sich direkt mit ihm. Den Verbindungsaufbau vermittelt der kostenlose öffentliche PeerJS-Dienst. Schließt der Gastgeber den Tab, endet die Runde für alle. Laufende Räume meldet der Gastgeber an die Puddlehold-Chronik (`client/js/rooms.js`); sie stehen im Mehrspieler-Menü und unter „Offene Spiele“ auf puddlehold.com. Beitreten geht jederzeit: Nachzügler starten auf Durchschnittsstufe und -gold der Mitspieler. Direkt-Link `/siege/?room=CODE&join=1` (`client/js/joinlink.js`). Zum lokalen Testen mit eigenem Vermittler: `?peerhost=127.0.0.1&peerport=9000` an die Adresse hängen.

### Online mit Mehrspieler (Render)

`render.yaml` beschreibt einen kostenlosen Render-Webdienst (Region Frankfurt), der Spiel und Mehrspieler-Server gemeinsam ausliefert. Einrichtung: bei render.com mit GitHub anmelden → **New → Blueprint** → dieses Repository wählen → **Apply**. Danach läuft das Spiel unter `https://feudal-siege.onrender.com` (bzw. der von Render vergebenen Adresse), jeder Push auf `main` aktualisiert es. Im kostenlosen Tarif schläft der Dienst nach etwa 15 Minuten ohne Besucher; der erste Aufruf danach dauert rund eine Minute.

## Spielablauf

1. Alle 30 s eine Welle über 4 Lanes; alle 10 Wellen ein Lane-Boss (Barbarossa der Bartlose, König Johann Ohneland).
2. Gold → Pergamente (unbegrenzt stapelbar, aber je gekauftem Exemplar und Held etwas teurer; der Preis steht im Tooltip), Ausrüstung (Lebensraub-Dolch, Kettenblitz-Schwert …), Burg-Upgrades.
3. Ab 150 Kills: Bauernhof-Farm-Arena. Ab 500 Kills: Gilden-Duell-Arena (PvP per Shift+Klick) mit Artefakt-Bossen.
4. Alle vier Kasernen zerstört → Finale Welle → Portal → 3 Boss-Gärten → Endboss-Saal mit Sir Trotzdem, dem Sturen Ritter.

## Ton und Musik

Alle Geräusche und die Musik werden im Browser per Web Audio erzeugt (`client/js/audio.js`, `client/js/audio/`), es gibt keine Audiodateien. Die Musik (Laute, weicher Akkordteppich, Rahmentrommel) wird zwischen ruhig, Kampf und Bossfight dichter oder lockerer, je nachdem was um den Helden passiert. M schaltet den Ton, N die Musik; Lautstärken im Pausenmenü.

## Architektur

| Ordner | Inhalt |
|---|---|
| `shared/` | Autoritative Simulation (`game.js`), Daten (`data.js`), Karte (`map.js`). DOM- und Node-frei, läuft auf Server und im Browser. |
| `server/` | HTTP-Static-Server + WebSocket (`ws`, Ping alle 15 s, stumme Verbindungen werden getrennt), Räume mit 30-Hz-Simulation und 15-Hz-Snapshots. |
| `client/` | Canvas-2D-Isometrie-Renderer mit HerpDerp-Sprites (`client/assets/herpderp`, Atlas aus `npm run atlas`; wenige Figuren und Kleinteile sind noch prozedural, Liste in `scripts/check-sprites.js`), DOM-HUD, i18n (`client/i18n/de.json`, `en.json`). |
| `electron/` | Desktop-Hülle für einen Steam-Build (startet den Server lokal). |
| `test/` | `node:test`-Tests für Simulation und Server. |
| `scripts/` | Gates (`check-syntax`, `check-i18n`, `check-sprites`), Sprite-Werkzeuge und `bot-sim.js` (Balance-Probe ohne Browser). |

## Checks

```bash
npm test           # Simulation + Mehrspieler-Server
npm run check      # Syntax aller Module + i18n-Vollständigkeit DE/EN + Sprite-Schlüssel (Waisen nur als Warnung)
npm run sprites:lod  # HerpDerp-Sprites für Zoom 1 rastern (Pillow, numpy, scipy); Pages baut sie bei jedem Deploy neu
npm run atlas      # Sprite-Atlas bauen (Pillow, inkl. Zoom-1-Varianten); Pages baut ihn bei jedem Deploy neu
node scripts/bot-sim.js 4 60   # 4 Bots, 60 Minuten Simulation
```

Der Atlas (`client/assets/herpderp/atlas.json` + `atlas-*.webp`) und die Zoom-1-Varianten (`<key>@1.png`, `manifest.lod.json`, `scripts/lod.py`: harte Kanten, kleine Palette, Umriss in der dunkelsten Sprite-Farbe statt Browser-Verkleinerung) sind gitignoriertes Build-Ergebnis. Wer ihn lokal gebaut hat, sieht nach Sprite-Änderungen weiter die alten Bilder, bis er `npm run atlas` erneut ausführt oder `atlas.json` löscht; ohne Atlas lädt der Client die Einzeldateien.

## Desktop / Steam

`npm i -D electron && npm run electron`. Für Steam später `electron-builder` und eine Steamworks-Bridge im Preload ergänzen.

## Rechte

Grafiken: eigene HerpDerp-Sprites unter `client/assets/herpderp`. Schriften Jersey 10 und Micro 5 (SIL OFL, Lizenzen neben den Dateien), PeerJS (MIT) unter `client/vendor/`. Kein Ton von Dateien: Alles wird per Web Audio erzeugt. Keine fremden Namen oder Marken.
