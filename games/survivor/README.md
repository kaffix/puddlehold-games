# Puddlehold: Survivor

Horde-Überleben im Puddlehold-Universum, gezeichnet mit den HerpDerp-Sprites aus [Puddlehold: Siege Happens](https://github.com/ledestru/siege). Burg Mumpitz ist gefallen; die Helden müssen 20 Minuten bis zum Morgengrauen durchhalten. Die Waffen feuern von selbst, man läuft nur und weicht aus. Läuft im Browser auf PC und Handy.

Spielen: <https://puddlehold.com/survivor/> · Alle Spiele: <https://puddlehold.com/>

## Starten

```sh
npm run atlas      # einmal vorher und nach neuen Sprites: Sprite-Atlas bauen (Python 3 mit Pillow)
npm start          # http://localhost:8080/
```

Ohne Atlas zeigt das Spiel „Laden fehlgeschlagen“. Sonst keine Abhängigkeiten außer Node.js ≥ 18. Steuerung: WASD oder Pfeiltasten, am Handy mit dem Daumen ziehen (schwebender Stick). 1–4 wählt eine Karte, Esc pausiert, M schaltet die Geräusche, N die Musik (auch per Knopf oben im HUD).

## Stand: Etappe 3 (Mehrspieler bis 8, Bestenliste)

- **Helden (20):** Karl, Robin, Hildegard, Jeanne, Nostradamus, Lancelot, Paracelsus, Papst, Barde, Kuschelbaer, Rostam, Kaveh, Sindbad, Ali Baba, Antara, Ibn Sina, Schwafelbart der Dschinn, Al-Dschasari, Harun und Scheherazade, jeweils mit eigener Startwaffe, Eigenschaft und Heldengabe: einem Bonus nur für diesen Helden, den Stufenkarten aufrüsten (eigenes Feld unter dem Porträt, belegt keinen Relikt-Platz).
- **Waffen (20, je bis Stufe 10):** Glatzenspiegel, Steuerflucht-Schuss, Dinkelsegen, Heilige Flamme, Klingelbeutel-Wurf, Vorhergesagter Einschlag, Quietschen und Scheppern, Unkrautvernichter, Schiefes c-Moll, Teddy-Klaps, Keulenhieb, Hammerwurf, Ankerwurf, Griff in die Tasche, Spottvers, Honigtrank, Falsch verstanden, Wasserpumpe, Goldbeutel, Spannende Geschichte. Ab Stufe 6 wirkt jede Stufe halb so stark. Höchstens 6 Waffen.
- **Relikte (8, je bis Stufe 10):** Wurstbrot, Pantoffel, Zahnstocher, Quietsche-Ente, Opferkerze, Hufeisen, Topfdeckel, Weihwasser. Höchstens 6.
- **Entwicklungen (20):** Jede Waffe auf Stufe 10 entwickelt sich mit ihrem passenden Relikt zu einer stärkeren Form (`EVOLVE`, `EVOLVED` in `shared/data.js`).
- **Stufenaufstieg:** 3 Karten zur Wahl, auf den Stufen 10, 20, 30 … zusätzlich „Alles neu wählen“; das Spiel läuft weiter, während der Wahl ist der Held bis zu 5 s unverwundbar. Erfahrung wird geteilt.
- **Gegner:** Pest-Ratte, Wütender Bauer, Betrunkener Mönch (wirft Flaschen), Räudiger Wolf, Wütende Gans, Landsknecht, Wilddieb (schießt), Raubritter, Wildgewordene Sau, Ochsenkarren, Verirrtes Schaf. Bis zu 400 gleichzeitig.
- **Bosse:** Barbarossa (5:00), Höhlentroll (7:30), König Johann (10:00), Riesenhuhn (13:00), Ablasskrämer (15:00), Zehntgraf (17:30), Schwarzer Ritter (20:00, Sieg bei seinem Fall; nach 10 Minuten Endkampf endet die Nacht). Rote Warnkreise vor jedem Stampfer; Truhe mit 3 Upgrades.
- **Ereignisse:** Schafherden, Rattenring, Stampeden (Sau, Ochsenkarren), Mobs von einer Seite und Katapultbeschuss (6:00, 14:00, 19:10). Die Nacht wird zum Morgen hin heller.
- **Mehrspieler bis 8 (Etappe 2):** Name und Raumcode eingeben, „Raum betreten“, Link teilen. Wer zuerst im Raum ist, ist Gastgeber: Die Nacht läuft in seinem Browser, die anderen verbinden sich direkt per WebRTC (PeerJS, wie Siege). Lobby mit Heldenwahl, Start durch den Gastgeber. Wer später kommt, steigt in die laufende Nacht ein: neben einem lebenden Helden, auf deren Durchschnittsstufe, die fehlenden Stufen als Kartenwahl, 3 s Schutz. Gefallene hinterlassen ein grün markiertes Grab und schweben als Geist weiter; ein Mitstreiter belebt sie, wenn er 3 s am Grab steht (50 % Leben). Chat in Lobby und Nacht (Enter, am Handy ✉ mit Schnellnachrichten), Team-Leiste mit Helden und Leben, Randsymbole zeigen Mitspieler und Gräber außerhalb des Bildes. „Seite an Seite“: +10 % Schaden, solange ein Mitstreiter höchstens 4 Felder entfernt ist. Mehr Spieler = mehr Gegner, Bosse mit mehr Leben. Im Mehrspieler gibt es keine Pause. Für 8 Spieler sollte ein PC Gastgeber sein.
- **Punkte:** Kills × 5 + Sekunden × 10 (bis 20:00) + Bosse × 2000 + Sieg × 10000 + Boss-Tempo (je Boss bis 3000, fällt linear auf 0 bei 120/180/240/360 s Kampfdauer; `shared/data.js`). Das Endbild schlüsselt die Punkte auf. Die eigene Bestleistung bleibt im Browser. Anonyme Partiesummen und „spielt gerade“ gehen an die Puddlehold-Chronik (`client/js/chronik.js`, nur auf puddlehold.com). Bestenliste (Etappe 3): Schafft eine Nacht die Top 10, trägt das Spiel sie automatisch mit dem Spielernamen aus dem Menü ein (ohne Namen kein Eintrag). Der Worker rechnet die Punkte selbst aus Kills, Dauer, Bossen (`wave`), Kampfdauer je Boss (`extra.bt`) und Sieg; im Mehrspieler zählt jeder Spieler mit seinen eigenen Kills. Die Liste steht in der Chronik auf puddlehold.com.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `shared/` | Simulation (`game.js`, fester 30-Hz-Schritt, Zufall mit Seed), Daten (`data.js`), Bot (`bot.js`), Snapshots für Gäste (`snapshot.js`, JSON-Kopf plus Binärlisten, je Gast nur die Umgebung). DOM- und Node-frei. |
| `client/js/net.js`, `view.js` | Gastgeber und Gast (PeerJS, Raum-Präfix `puddlehold-survivor-v1-`), Gast-Ansicht mit Interpolation; der eigene Held läuft beim Gast sofort, der Gastgeber folgt mit begrenztem Tempo. `?peerhost=127.0.0.1&peerport=9000` nutzt einen lokalen PeerServer. |
| `client/` | Canvas-2D-Isometrie-Renderer (`render.js`), HUD und Karten (`hud.js`), Eingabe mit Touch-Stick (`input.js`), Web-Audio-Klänge und Polka-Musik ohne Dateien (`audio.js`, `music.js`; Bosse: Moll und mehr Trommel), DE/EN (`i18n/`). |
| `client/vendor/puddlehold-lobby/` | Gemeinsame Puddlehold-Lobby (Entwurf C: Schnell spielen, Modi, Räume aller Spiele, Chat), Kopie aus `lobby/` im Monorepo per `npm run lobby:import`. Nicht hier ändern. |
| `client/assets/herpderp/` | Benötigte Sprites aus Siege (Auszug, gleiches Manifest-Format), kopiert mit `npm run sprites:import` (erwartet Siege unter `../siege`). |
| `server/` | Statischer Server für die lokale Entwicklung. |
| `scripts/` | Gates (`check-syntax`, `check-i18n`, `check-sprites`), Atlas-Bau, statischer Build, Balance-Probe `bot-sim.js`. |

## Prüfen

```sh
npm run check            # Syntax, Sprachdateien DE/EN, Sprite-Schlüssel
npm test                 # Simulation, Eingabe, Server
npm run sim -- 1 3       # Bots spielen 3 Nächte je Held (Balance-Probe)
```

GitHub Pages: `.github/workflows/pages.yml` testet bei jedem Push auf `main`, baut den Sprite-Atlas (`npm run atlas`, Python mit Pillow) und veröffentlicht `dist/` unter <https://puddlehold.com/survivor/>. Pull Requests laufen durch `.github/workflows/ci.yml`.

## Plan

1. Einzelspieler-Kern
2. Mehrspieler bis 8 (Raum-Code, PeerJS wie in Siege, Geister und Wiederbeleben) ← hier
3. ~~Bestenliste über die Puddlehold-Chronik~~ (erledigt: eine Liste, Spielername automatisch)
4. Mehr Waffen und Relikte, Entwicklungen, Sünden, Erfolge

## Rechte

Grafiken: eigene HerpDerp-Sprites aus Siege. PeerJS 1.5.5 (MIT, `client/vendor/peerjs.LICENSE`). Schrift Jersey 10 (SIL OFL, Lizenz neben der Datei). Kein Ton aus Dateien: alles per Web Audio.
