# Puddlehold: Raid – Sturm auf Burg Mumpitz

Klassenloses Hack-and-Slay-Action-RPG im Browser, im HerpDerp-Stil von Puddlehold: Siege. Der Spieler kämpft sich durchs besetzte Vorland, bricht die Mauern und befreit Burg Mumpitz Mission für Mission von innen.

Konzept: https://claude.ai/artifact/Qis7p9DtmbqTyzNAKo3faQ

## Entwicklung

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # Vitest: Speicherformat, Backups, Migration, Plausibilität
npm run build      # Typecheck + Produktions-Build nach dist/
```

Sprites: `python3 scripts/build-atlas.py` packt die HerpDerp-Grafiken aus Siege (`scripts/sprites.json`) in `public/assets/atlas/`.
Karten: `python3 tools/genmaps.py` erzeugt `src/maps/campaign.ts` (10 große Karten: 5 auf dem Weg zur Burg, 5 in der Burg) und prüft dabei, dass alles erreichbar ist und der Ausgang erst nach den Rätseln offen ist. Legende in `src/engine/map.ts`. Nicht `campaign.ts` von Hand ändern, sondern den Generator.

## Spielstände

- Gespeichert wird im Browser (IndexedDB) mit automatischen Sicherungen; zusätzlich Export als `.sav`-Datei, als Speichercode oder als automatisch mitgeschriebene Datei (Chrome/Edge).
- `.sav` ist mit AES-256-GCM verschlüsselt und signiert. Der Schlüssel kommt beim Build aus dem Actions-Secret `MUMPITZ_SAVE_SECRET` und steht nie im Repo. Das Secret nicht mehr ändern, sonst sind bestehende Spielstände unlesbar.
- Lokal ohne Secret wird ein Entwicklungsschlüssel benutzt; solche Spielstände laufen nicht in der veröffentlichten Version.

## Koop (bis zu 4 Spieler)

- Startbildschirm = gemeinsame Puddlehold-Lobby (Entwurf C, Quelle `ledestru.github.io/lobby/`, Kopie in `src/vendor/puddlehold-lobby/`, aktualisieren mit `npm run lobby:import`): Schnell spielen, Modi „Koop“ (`coop`, 2–4 Plätze, optional Passwort) und „Kampagne“ (`solo`), offene Räume aller Spiele, Chat. Jede Wahl braucht einen Helden; mit nur einem Helden geht es sofort weiter.
- Übergaben von puddlehold.com und anderen Spielen: `?room=CODE&join=1`, `?new=coop`, `?play=solo`.
- Im Lager unter „Lobby“ eröffnet ein Spieler ebenfalls ein Spiel und bekommt einen 8-stelligen Code und einen Einladungslink (`?room=CODE&join=1`). Die anderen treten mit dem Code (und ggf. Passwort) bei; der Gastgeber wählt die Mission, alle kommen mit. Späteres Beitreten in eine laufende Mission geht auch.
- Kein eigener Server: wie bei Schlammschlacht laufen die Verbindungen direkt zwischen den Browsern (WebRTC über PeerJS, der kostenlose öffentliche PeerJS-Broker vermittelt nur den Verbindungsaufbau). PeerJS wird erst beim ersten Koop-Spiel geladen.
- Der Browser des Gastgebers rechnet die Mission (`src/engine/world.ts`, ein `HeroSlot` pro Held); die Gäste schicken ihre Eingaben und bekommen etwa 20-mal pro Sekunde ein Bild ihrer Umgebung (`src/net/snapshot.ts`). Gegner werden pro zusätzlichem Helden zäher, das Team bekommt pro Held ein Leben mehr.
- Jeder Spieler behält seinen eigenen Spielstand: XP, Taler und aufgehobene Beute gehen an den, der sie bekommt (`src/net/coop.ts`). Gegenstände von stärkeren Gastgebern werden auf die Stärke begrenzt, die der eigene Spielstand haben darf, und eine Mission zählt für einen Gast nur, wenn er sie selbst freigeschaltet hat. So bleibt jeder Spielstand gültig.
- Melden: Jede fremde Chatzeile (Lobby-Kanal, Missions-Chat, gemeinsame Lobby) hat ein Fähnchen ⚑ (`src/ui/report.ts` mit `src/vendor/puddlehold-lobby/report.js`). Die Meldung geht mit Name, Text und Grund an die Chronik (`POST /v1/chat/report`), die Zeile verschwindet sofort, auf Wunsch wird der Name auf diesem Gerät stummgeschaltet.
- Offene Spiele erscheinen auf puddlehold.com, wenn der Chronik-Worker `raid` in `ROOM_GAMES` führt.
- Lokal testen ohne öffentlichen Broker: einen PeerJS-Server starten (`npx peerjs --port 9000`) und `?peerhost=127.0.0.1&peerport=9000` an die Adresse hängen.

## Deploy

`.github/workflows/pages.yml` testet jeden PR und veröffentlicht `main` auf GitHub Pages (puddlehold.com/raid/).
