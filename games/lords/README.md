# Puddlehold: Lords of the Puddle

Klassische Echtzeit-Strategie im Puddlehold-Universum, gezeichnet mit den HerpDerp-Sprites aus Puddlehold: Siege Happens (`games/siege/`). Läuft im Desktop-Browser (1280×720 bis 2560×1440), Mehrspieler für bis zu 8 Spieler, Electron-Hülle als Grundlage für Steam.

Spielen: <https://puddlehold.com/lords/> · Alle Spiele: <https://puddlehold.com/> · Repo: `ledestru/puddlehold`, Ordner `games/lords/`

## Starten

```sh
npm install
npm start          # http://localhost:8080/
```

- **Menü = Puddlehold-Lobby (Entwurf C):** dieselbe Lobby wie auf puddlehold.com und in allen Spielen (`client/vendor/puddlehold-lobby/`, Quelle `lobby/` im Monorepo, aktualisieren mit `npm run lobby:import`). Reiter „Spielen“ (Schnell spielen, Modus „Gefecht“ oder „Gegen KI“, Fraktion, eigenes Spiel mit Name, Passwort und Plätzen), „Räume“ (alle offenen Räume, 🔒 fragt nach dem Passwort) und Chat (Lords-Kanal und Taverne). Übergaben: `?room=<id>&join=1`, `?new=battle`, `?play=ai`. Raumliste und Chat gibt es nur auf puddlehold.com; jedes Spiel bekommt eine zufällige 8-stellige ID.
- **Mehrspieler mit Node-Server:** die Simulation läuft autoritativ auf dem Server (`/rts-ws`), der Nebel des Krieges wird serverseitig gefiltert. `render.yaml` beschreibt einen kostenlosen Render-Dienst dafür.
- **Mehrspieler ohne Server (GitHub Pages):** Wer ein Spiel eröffnet, ist Gastgeber und meldet es (Name, Spielerzahl, Schloss ja/nein, nie das Passwort) bei der Puddlehold-Chronik (`client/js/rooms.js`); das Passwort prüft der Gastgeber. Sein Browser rechnet, die anderen verbinden sich per WebRTC (PeerJS, `client/vendor/`, MIT-Lizenz). Eigener Vermittler zum Testen: `?peerhost=127.0.0.1&peerport=9000`.
- **Desktop/Steam:** `npm i -D electron && npm run electron`.

## Inhalt

- **Fraktionen:** Königreich (Bauer, Landsknecht, Wilderer, Mönch, Raubritter, Katapult; Burg, Bauernhof, Kaserne, Werkstatt, Wachturm) und Sultanat (Lastenträger, Palastwache, Basarschütze, Wunderheiler, Emir, Kamelramme; Palast, Gehöft, Ribat, Basar-Werkstatt, Wehrturm). Gleiche Befehlsleiste, unterschiedliche Werte; das Sultanat belagert mit dem Rammbock statt mit dem Katapult. Dazu das Shogunat (Reisbauer, Ashigaru, Langbogen-Schütze, Teemeister, Samurai-General, Ōzutsu-Kanone; Tenshu-Burg, Reisbauernhof, Dōjō, Schmiede, Yagura-Turm): harte Treffer, dünne Rüstung, Kanone mit großer Reichweite.
- **Mechaniken:** Gold und Holz abbauen, Versorgung über Bauernhöfe, Basisbau mit mehreren Arbeitern, Produktions-Warteschlangen (12 Aufträge je Gebäude) mit Sammelpunkt, Waffen- und Rüstungs-Upgrades, Türme, Heiler, Flächenschaden, Nebel des Krieges mit erkundeten Gebieten und gemerkten Gebäuden, Minimap, Kontrollgruppen, Angriff-Bewegen, Befehlsketten mit Shift, Position halten, untätige Arbeiter (F1/.), Rasterkürzel auf der Befehlsleiste.
- **Lobby:** Spielname im Titel und in der Top-Leiste (Klick kopiert den Einladungslink), Chat, Bereit-Status, Teams, KI-Plätze, Kartengröße und Startvorrat; im Spiel Chat mit Enter (Shift+Enter: nur Verbündete).
- **Ton:** prozedurale WebAudio-Klänge ohne Audiodateien (`client/js/audio*.js`): Kampf, Abbau, Bau, Meldungen, Einheiten-Rufe je Fraktion, Musik je Fraktion mit ruhigem und Kampf-Teil; F9 schaltet den Ton.
- **Stile:** Menü, Lobby und HUD tragen die Farben der eigenen Fraktion (`npm run ui-themes` erzeugt die Rahmen).
- **Sprachen:** Deutsch und Englisch (`client/i18n/`).
- **Menü:** Stil wie puddlehold.com, Button „← Alle Spiele“, eigenes Favicon, Datenschutzhinweis im Hauptmenü.

| Ordner | Inhalt |
|---|---|
| `shared/` | Simulation (`game.js`), Daten (`data.js`), Kartengenerator (`map.js`), Wegfindung (`path.js` A*, `nav.js` Flussfelder für Gruppen), Sicht (`vision.js`), KI (`ai.js`). DOM- und Node-frei. |
| `server/` | HTTP-Server, Lobby und Räume (`/rts-ws`, `/api/rts-rooms`). |
| `client/` | Canvas-Isometrie-Renderer, HUD, Minimap, Eingabe, Netz (lokal/Server/P2P). |
| `client/assets/herpderp/` | Benötigte Sprites, Schriften und Rahmen aus Siege (Auszug, gleiches Manifest-Format). Burg, Kaserne, Häuser, Kisten, Fässer und Heuwagen zeichnet das Spiel nicht, sie sind Quellen der Sprite-Skripte (Liste `RESERVE` in `scripts/check-sprites.js`). |
| `client/assets/rts/` | Alte Königreich-Werkstatt und alter Wachturm; erzeugt aus den HerpDerp-Sprites mit `npm run sprites` (Pillow, numpy). Gezeichnet werden die Fassungen aus `factions/`, diese beiden dienen `npm run sprites:factions` als Größenmaß. |
| `client/assets/factions/` | Sultanat- und Shogunat-Einheiten (alle Animationen und Blickrichtungen) und -Gebäude im HerpDerp-Stil; zugeschnitten aus den ChatGPT-Sheets in `art/sheets/raw/` (Prompts: `art/sheets/PROMPTS.md`) mit `npm run sprites:factions` (Pillow, numpy, scipy). |
| `client/assets/lords/` | Selbst gezeichnete Sprites im HerpDerp-Stil: Goldmine (voll und eingestürzt), Baumstumpf, Bauphasen je Fraktion und Gebäude (Grund, Fundament, Mauern, Dach), Fraktionswappen, Befehlssymbole, Kanonenkugel und Mündungsrauch des Shogunats; dazu Maus-Cursor in `client/assets/ui/`. Erzeugt mit `npm run sprites:lords`. |
| `electron/` | Desktop-Hülle. |

## Prüfen

```sh
npm run check      # Syntax und Sprachdateien
npm test           # Karten, Lobby, Abbau, Bau/Versorgung, Nebel, KI-Partie, Server-Lobby
```

GitHub Pages: `.github/workflows/pages.yml` baut bei Pushes auf `main` über `scripts/build-game.sh lords` (Prüfungen, Tests, `npm run build:static`, Versionsstempel) und veröffentlicht `dist/` unter <https://puddlehold.com/lords/>. Der Build packt die Sprite-Sets verlustfrei in wenige WebP-Atlanten (`scripts/build-atlas.py`, braucht Python mit Pillow und NumPy); der lokale Server und Electron laden weiter die Einzeldateien. Alle Pfade im Client sind relativ, ein BASE-Pfad ist nicht nötig. Pull Requests laufen durch `.github/workflows/ci-lords.yml`.

Schriften: Jersey 10 und Micro 5 unter der SIL Open Font License (Lizenztexte in `client/assets/herpderp/ui/fonts/`).
