# Puddlehold-Lobby (Entwurf A „Zwei Türen“)

Eine Lobby für alle Puddlehold-Spiele mit Lobby (Survivor, Siege, Lords, Schlammschlacht, Zaunwacht, Lande unter).
Seit 07.12.2026 Entwurf A „Zwei Türen“ (vorher Entwurf C mit Reitern vom 04.11.2026). Jeder Schritt stellt eine Frage:

- **Start:** zwei Türen, „Allein spielen“ und „Mit anderen“. Unter jeder Tür stehen die Modi, bei „Mit anderen“ die Zahl
  offener Räume. Hat das Spiel einen Modus des Tages (Zettel „Heute“), steht er darunter mit „Mitmachen“.
  Gibt es allein nur einen Modus ohne Einstellungen (Lande unter), startet die Tür sofort.
- **Allein:** Modus wählen, darunter seine Einstellungen aus `extra(mode)`. Hauptknopf „Los geht’s“ oder, wenn das Spiel danach
  einen Helden fragt (`next(mode)` = `'hero'`), „Weiter: Held wählen“.
- **Mit anderen:** Name (sehen die anderen), „Schnell beitreten“ (vollster beitretbarer Raum ohne Passwort, laufende Räume
  eingeschlossen, soweit das Spiel Einstieg erlaubt; sonst neuer Raum), offene Räume dieses Spiels oder aller Spiele
  (Beitreten, Passwort direkt in der Zeile), darunter `mpExtra()` (z. B. Code eingeben). Hauptknopf „Eigenen Raum öffnen“.
- **Eigener Raum:** Raummodus, seine Einstellungen aus `extra(mode)`, Raumname mit Würfel, Plätze, „Nur mit Passwort“
  (Feld erscheint erst nach dem Haken). Hauptknopf „Raum öffnen“.
- **Überall gleich:** „‹ Zurück“ unten links, der eine Hauptknopf unten rechts, darüber eine Pfadzeile (Start › Mit anderen › …).
- **Chat:** Kanal des Spiels und die „Taverne“ für alle Spiele, mit eigenem Namensfeld. Am PC rechts daneben, am Handy und in
  niedrigen Fenstern über den Knopf „Chat“ im Kopf.

Was im Raum passiert (Heldenwahl, Plätze, Start), bleibt Sache des jeweiligen Spiels.

**Größe und Maßstab (überall gleich):** Spielname und Türtitel in `--phl-px2` (37,3 px), alles andere in `--phl-px`
(18,7 px). Die Größenregeln in `lobby.css` sind `!important` und verdoppelt (`.phl.phl`), damit eine Regel des Spiels wie
„jede Schrift `var(--px) !important`“ (Siege, Schlammschlacht) die Lobby nicht verkleinert. Das Panel ist höchstens so hoch wie das
Fenster (`100dvh`), der Inhalt scrollt darin; hat das Menü des Spiels eigenen Rand (Leiste für Rechtliches), kürzt `lobby.js` das Panel um
diesen Überstand (`--phl-cut`). Zoomt ein Spiel seine ganze Oberfläche per CSS `zoom` (Zaunwacht ab 1800 × 1000), hebt die Lobby das auf.
Auswahlfelder (`<select>`) mit 2 bis 6 Einträgen aus `extra()` zeigt die Lobby als Knopfreihe (`.phl-seg`); das Feld bleibt im
Dokument und bekommt weiter sein `change`-Ereignis. Längere Listen bleiben ein Auswahlfeld im Stil der Eingabefelder.
Schnell beitreten, Beitreten, Eröffnen und Allein-Start sperren sich nach einem Klick selbst (1,5 s oder bis das Spiel `setBusy(false)` ruft).

## Dateien

| Datei | Inhalt |
|---|---|
| `lobby.js` | ES-Modul ohne Abhängigkeiten: `mountLobby`, `GAMES` (Namen, Pfade, Spielmodi aller Spiele), `readHandover`, `goTo`, `chronikApi`. |
| `lobby.css` | HerpDerp-Optik, alles unter `.phl`. Schrift: klare Systemschrift für alle Texte, Jersey 10 nur für die gelben Titel (Spielname, Startseiten-Link, Kastenköpfe; `--phl-read`, `--phl-title`;, 15.11.2026). |
| `panel.png` | Holzrahmen (aus den HerpDerp-UI-Sprites). |
| `ico_dice.png`, `ico_user.png`, `ico_lock.png`, `ico_note.png`, `ico_flag.png` | Pixel-Icons (Würfel, Spieler, Schloss, Musik, Melden; `report.js` lädt `ico_flag.png` neben sich), erzeugt mit `make-icons.py`; ersetzen Emoji. Immer mitkopieren. |
| `report.js` | „Melden“ (Flaggen-Icon) für jeden Chat: `flagHtml`/`flagButton`, `reportLine` (Dialog mit Grund + Stummschalten, sendet an die Chronik), `isMuted`. Wird von `lobby.js` importiert und von den Spiel-Chats genutzt; immer mitkopieren. |

**Quelle ist dieser Ordner.** Spiele legen eine Kopie unter `client/vendor/puddlehold-lobby/` (bzw. im
öffentlichen Ordner) ab, damit sie auch lokal und offline laufen. Änderungen immer hier machen und dann in
die Spiele kopieren (`LOBBY_VERSION` erhöhen, wenn sich die Schnittstelle ändert).

## Einbau in ein Spiel

```js
import { mountLobby, readHandover } from './vendor/puddlehold-lobby/lobby.js';

const lobby = mountLobby(document.getElementById('menu-lobby'), {
  game: 'survivor',                          // Schlüssel in GAMES und Chat-Kanal
  lang: () => i18n.lang, setLang: (l) => i18n.set(l),
  music: { on: () => audio.musicOn, toggle: () => audio.toggleMusic() },   // optional
  name: { get: () => playerName, set: (v) => savePlayerName(v) },
  roomTitle: () => randomRoomName(),
  api: loadChronikApi(),                     // optional, sonst chronik.json der Startseite
  onCreate: ({ mode, title, pw, max }) => openRoom(...),
  onJoin: ({ room, pw, mode }) => joinRoom(...),
  onSolo: (mode) => startSolo(mode),
  next: (mode) => 'hero',                    // optional: 'hero' | 'faction', wenn danach eine Wahl folgt
  extra: (mode) => '',                       // optional: Einstellungen unter den Modi (z. B. Schwierigkeit, Tagesliste)
  mpExtra: () => '',                         // optional: HTML im Schritt „Mit anderen“ (z. B. Code eingeben)
  step: 'solo', mode: 'zaun',                // optional: beim Neuaufbau gleich diesen Schritt mit Modus zeigen (Zurück aus der Heldenwahl)
  roomForm: false,                           // optional: Räume ohne Name, Plätze und Passwort (Gaul-Klau)
  foot: () => '',                            // optional: HTML unter der Lobby (Bestleistung, Hinweise)
});
```

Beim Start einmal `readHandover('survivor')` aufrufen. Die Startseite und andere Spiele übergeben so:

| Adresse | Bedeutung |
|---|---|
| `?room=CODE&join=1` | Raum betreten; ein Passwort liegt kurz in `sessionStorage['puddlehold.join']`. |
| `?new=MODUS` | Raum eröffnen; Name, Passwort, Plätze in `sessionStorage['puddlehold.create']`. |
| `?play=MODUS` | Einzelmodus starten. |
| `?mode=MODUS` | Lobby im Schritt dieses Modus öffnen, Modus vorgewählt (erledigt `mountLobby` selbst). |

Die Raumanmeldung an die Chronik (`POST /v1/room`) bekommt zusätzlich `mode` (die Modus-ID aus `GAMES`),
damit die Raumliste überall den Modus zeigt.

## Chronik (Worker)

- `GET /v1/rooms?game=all`: Räume aller Spiele, jeder Eintrag mit `game` und optional `mode`.
- `GET /v1/chat?ch=survivor,all&after=ID`: neueste Zeilen (höchstens 40 je Kanal) nach `ID`.
- `POST /v1/chat` `{ v: 1, ch, name, text, src }`: eine Zeile; Name 2–12 Zeichen, Text bis 120 Zeichen,
  beide durch den Wortfilter (jedes Wort einzeln). Höchstens eine Zeile alle 2 s und 12 je Minute pro IP.
  Zeilen bleiben 24 Stunden, je Kanal höchstens 200. Gespeichert: Kanal, Zeit, Name, Text, Herkunftsspiel.
- `POST /v1/chat/report` `{ v: 1, reason, id }` (Lobby-Zeile) oder `{ v: 1, reason, game, name, text }` (Chat im Spiel,
  läuft P2P und erreicht den Worker sonst nie). Gründe: `insult`, `threat`, `spam`, `other`. Eine Lobby-Zeile mit 3 Meldungen
  verschiedener Absender wird gelöscht; `GET /v1/chat` liefert solche Zeilen-IDs in `gone`. Meldungen bleiben 30 Tage
  (Tabelle `reports`), der Workflow `chat-reports.yml` legt täglich ein Issue mit den neuen an.

## Melden in einem Spiel-Chat

```js
import { flagButton, isMuted, reportLine } from './vendor/puddlehold-lobby/report.js';
// beim Anzeigen einer Zeile:
if (isMuted(line.name)) return;           // stummgeschaltete Namen gar nicht zeigen
row.append(flagButton(lang, () => reportLine({ api: chronikApiPromise, lang, game: 'siege', name: line.name, text: line.text })
  .then((a) => { if (a) row.remove(); })));
```

