# Puddlehold

Landing page and all games of puddlehold.com in one repo. Each game lives unchanged in `games/<name>/` with its full history (imported from its former repo) and is published at `/<name>/`:

- `/siege/` – Puddlehold: Siege Happens (`games/siege`)
- `/zaun/` – Puddlehold: Zaunwacht (`games/maze`; Zaunwacht mode plus classic Maze; `/maze/` redirects here)
- `/lords/` – Puddlehold: Lords of the Puddle (`games/lords`)
- `/survivor/` – Puddlehold: Survivor (`games/survivor`)
- `/moba/` – Puddlehold: MOBA (`games/moba`, früher `dotp`; `/dotp/` leitet weiter)
- `/raid/` – Puddlehold: Raid (`games/raid`)
- `/cards/` – Pfützenfehde (`games/cards`), nicht auf der Startseite verlinkt, `robots.txt` sperrt es für Suchmaschinen

Phone games from `games/survivor/client/<name>/` (`hops`, `stack`, `haufen`, `angeln`, `gulp`, `rumpel`, `sort`, `stall`, `stau`, `village`, `heu`, `hof`, `kegeln`, `brunnen`) are published at `/<name>/`. They share Survivor's sprites, menu and scripts, so their code stays there; `scripts/phone-games.sh` adds the top-level page (with a `<base>` back to `/survivor/<name>/`) at deploy and turns the old `/survivor/<name>/` into a redirect.

## Repo layout and deploy

- Landing page files stay at the root, as before.
- `.github/workflows/pages.yml` publishes everything (Settings → Pages → Source: GitHub Actions). Per game it runs `scripts/build-game.sh <name>`, which repeats the test and build steps of that game's former Pages workflow; a game whose files did not change comes from the cache. The root files are copied as they are, the games' `dist/` go to `/<name>/`.
- Pull requests: `ci-<name>.yml` runs the same script when `games/<name>/` changes.
- The games' own `.github/` folders inside `games/` are kept for reference only; GitHub runs only the root workflows.
- Work on a game inside its folder as before (`cd games/siege && npm ci && npm test`). The import scripts that pointed at `../ledestru.github.io` take the path as an argument: `node scripts/import-hud.js ../..`.
- `scripts/sync-game.sh <name> [repo]` pulls commits that still land in a former repo into `games/<name>/`, history included, until that repo is archived.
- Secret `MUMPITZ_SAVE_SECRET` (Raid saves) must hold the same value as in the former raid repo.


## Game overview (`index.html`)

The landing page lists all games in one list of equal tiles (`.tiles`, `a.panel.tile`), most played first (19.11.2026; the shop window for the newest game is gone). There are no "new" or "beta" flags and no phone or PC marks: every game plays on both (15.11.2026). Each tile carries a short text about the game instead. The game lobby lives in each game; the hub has none (07.11.2026). Only games that are merged and deployed get a card.

Order: every game counts itself once per page load, after 30 s in the foreground (`countPlay` in `hud/menu.js`, POST `/v1/play` with the address folder as id, e.g. `hops`). The Chronik worker keeps one count per game and UTC day, nothing else (`plays` table, `PLAY_GAMES` in `worker/src/index.js`). `live.js` reads `/v1/plays` (last 30 days) and sorts the tiles by it once there are at least 200 plays; until then, and for ties, the order written in `index.html` stands.

New game: add a tile with `data-play="<folder>"`, link, texts (DE and EN spans), genre, short text, players line and alt text, and add the folder to `PLAY_GAMES` in the worker (unknown ids are refused). The picture is a real gameplay capture without HUD, `assets/phone-<name>.webp` (390x520, 3:4; shown as a square crop). A `<div class="now" data-game="<id>">` line only makes sense if the game sends presence beats and `<id>` is in `live.js` `GAMES`. A game that does not mount the shared menu must call the counter itself, and its CSP `connect-src` must allow the Chronik worker.

The landing page itself is static files without a build step. `CNAME` names the custom domain.

Old paths (`/feudal-siege/`, `/irrgarten-wacht/`, `/Feudal-RTS/`) redirect via stub folders and `404.html`.

## Offline spielen (`/sw.js`, seit 20.11.2026)

Jedes Spiel lässt sich auf dem Gerät speichern und startet dann ohne Netz; die Startseite ist als App installierbar (`manifest.webmanifest`, Symbole `assets/icon-192.png`/`icon-512.png`).

- **Speichern:** im Spielmenü (Reiter Spiel) „Für offline speichern · N MB“ (`hud/menu.js`). Das Menü meldet auf puddlehold.com den Service Worker `/sw.js` (Bereich `/`) an; die Startseite tut das in `offline.js` und markiert gespeicherte Spiele mit „Offline bereit“, ohne Netz stehen sie oben und die anderen sind blass („Nur mit Netz“). Ein nicht gespeichertes Spiel zeigt ohne Netz eine kurze Seite mit dem Weg zurück.
- **Dateilisten:** `scripts/offline-manifest.mjs` schreibt beim Deploy `/offline/index.json` (je Spiel Version und Größe) und `/offline/<ordner>.json` (Dateien mit Hash). Ein großes Spiel bekommt seinen ganzen Ordner, Survivor seinen Ordner ohne die Einzelfiguren, die es nicht nennt (es zeichnet aus dem Atlas), ein Handyspiel nur, was sein Code lädt: eigener Ordner, eingebundener Code, Bilder, deren Name im Code steht (auch mit Bildnummer oder nach festem Anfang wie `portrait_${held}`). `/v6/` bleibt draußen, die Spiele nehmen ohne Netz ihre eigene Kopie. Dazu kommt einmal die Startseite (`_core`). Das Kartenspiel und Weiterleitungen stehen nie in den Listen. Prüfen, ob ein Handyspiel alles hat: `SMOKE_URLS=<datei> node scripts/smoke.mjs phone` schreibt jede geladene Adresse mit.
- **Betrieb:** Mit Netz geht jede Anfrage wie bisher ans Netz; nur wenn es fehlt, kommt die Datei aus dem Speicher. Eine Seite, die aus dem Speicher geöffnet wurde (kein Netz oder 4 s keine Antwort), holt auch alle ihre Dateien von dort, damit sich nie zwei Versionen mischen. Mit Netz vergleicht der Worker höchstens alle 10 Minuten die Versionen und lädt geänderte Dateien nach (nur die, deren Hash sich änderte; gemeinsame Dateien von Survivor und den Handyspielen liegen nur einmal da). Solange nichts gespeichert ist, beantwortet der Worker keine Anfrage der Seite.
- **Nachschicken:** Partiesummen (`/v1/match`) und Spielzähler (`/v1/play`), die ohne Netz nicht rausgehen, behält der Worker (höchstens 14 Tage) und schickt sie mit der nächsten Verbindung, mit `ago` (Sekunden seit dem Ende) und einer Zufallsnummer `once`, die der Chronik-Dienst 15 Tage kennt, damit nichts doppelt zählt. Das Spiel bekommt `202 { queued: true }` und hält die Meldung für gesendet. Für die Bestenliste hält der Worker je gespeichertem Spiel zwei Ersatz-Tickets (`POST /v1/match/spare`, 14 Tage gültig) und gibt eins aus, wenn `/v1/match/start` ohne Netz scheitert. Eine nachgemeldete Partie mit passendem Ticket kommt sofort unter dem Namen in die Liste, den sie mitbringt; der Name wird nur für diesen Fall mitgegeben und bei jeder Live-Meldung entfernt. Das tut bisher nur Survivor (Name aus dem Menü, wie online). Siege, Lords, Zaunwacht, Schlammschlacht und Gaul-Klau fragen den Namen nach der Partie mit Einwilligung ab; ihre Offline-Partien zählen in der Chronik, kommen aber nicht in die Bestenliste.
- **Zaunwacht** hatte bis zum 20.11.2026 einen eigenen Worker unter `/zaun/`; `games/maze/public/sw.js` löscht ihn bei Spielern, die ihn noch haben.
- **Lokal testen:** Seite wie im Deploy zusammenstellen, `node scripts/offline-manifest.mjs <site>`, im Browser `localStorage['ph.offline.test'] = '1'` setzen (sonst meldet sich der Worker nur auf puddlehold.com an).

## HerpDerp v6: shared figure sheets (`/v6/`)

Siege, MOBA, Survivor and Lords draw the same HerpDerp figures. Siege packs each figure into sheets named by their content and lists them in `siege/assets/herpderp/v6.json`. The workflow `.github/workflows/v6.yml` (every 3 h and on demand, script `.github/scripts/v6-mirror.mjs`) mirrors them to `v6/sheets/`, writes `v6/figures.json` (read by the games' atlas builders, which mark matching figures `shared`) and `v6/sheets.json` (sheets by number of games using them), and commits the result. The games load shared figures from `/v6/sheets/` and fall back to their own copy, so a direct link works without this page. `v6/preload.js` fetches the most shared sheets (up to 10 MB) into the browser cache while this page is idle; not with data saver or a 2G connection, at most every 6 h.

## Chronik (Spielstatistik)

- `worker/`: Cloudflare Worker + D1, nur anonyme Summen (keine Namen, keine Kennungen) (`npm test` lokal mit node:sqlite). Deploy über `.github/workflows/chronik.yml`, sobald die Secrets `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` gesetzt sind.
- Raid-Spielerkonten (`worker/src/accounts.js`): freiwilliges Konto mit Name + Passwort, ohne E-Mail und ohne Passwort-vergessen (nur Wiederherstellungscode). Das Passwort wird im Browser per PBKDF2 zu einem Schlüssel, der Worker speichert nur dessen Hash. `POST /v1/acct/register|login|recover|logout|delete`, `POST /v1/save/list|get|put` (bis 3 verschlüsselte Spielstände je Konto, Versionsnummer gegen Überschreiben von einem anderen Gerät). Konten ohne Anmeldung seit 2 Jahren löscht der nächtliche Cron.
- `chronik.json`: Adresse des Workers für die Spiele (`api: null` = aus).
- `chronik.js`: Chronik-Ansicht der Startseite (Statistik und Bestenlisten).
- Ortsschild in der Wiese (`scene.js`): zeigt `GET /v1/presence` des Workers, die Zahl der Tabs, die in den letzten 150 s einen Heartbeat aus einer laufenden Partie gesendet haben (`POST /v1/presence`, zufällige Sitzungsnummer nur im Arbeitsspeicher des Tabs).
- Live-Anzeige (`live.js`): die Startseite sendet selbst einen Heartbeat (`game: "home"`, solange sichtbar). Die Spiele beaten ab dem Laden des Tabs: im Menü/in der Lobby mit `st: "menu"`, in einer laufenden Partie ohne. `GET /v1/presence` liefert `players` (in Partie), `menu`, `visitors`, `online` (Summe) sowie `games`/`menus` je Spiel. Oben steht „online / spielen“, auf jeder Spielkarte „N spielen gerade · M im Menü“.
- Chat melden (05.11.2026, Digital Services Act): jede Chatzeile in Lobby und Spielen hat ein Fähnchen ⚑ (`lobby/report.js`). `POST /v1/chat/report` speichert Grund, Name und Text in `reports` (30 Tage, nur ein Hash von IP + Zeile gegen Mehrfachmeldungen). Eine Lobby-Zeile mit 3 Meldungen wird gelöscht. Täglich um 06:30 UTC legt `.github/workflows/chat-reports.yml` ein Issue mit den neuen Meldungen an (GitHub schickt es per Mail). Alles ansehen: Cloudflare-Dashboard → D1 → `puddlehold-chronik` → `SELECT * FROM reports ORDER BY id DESC`.
