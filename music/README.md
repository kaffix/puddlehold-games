# Puddlehold-Musik

Gemeinsame, fröhliche Hintergrundmusik für alle Puddlehold-Spiele, im Browser erzeugt (keine Audiodateien).
Version 2 (alle Stücke neu, 07.11.2026 abends). Ersetzt seit November 2026 die ruhigen Orchester-Schleifen in Moll, die der Auftraggeber „trist und öde“ fand.

## Stimmungen

| Stimmung | Stück | Wann |
|---|---|---|
| `menu` | Gauklerfest: hüpfende Marimba über Zupf-Nachschlägen, laufende Tuba | Menü, Lobby, Lager, Idle-Spiele |
| `calm` | Sonntagsbummel: Pfeifmelodie im Shuffle, Akkordeon auf 2 und 4 | ruhiges Spiel, Bauphase |
| `sneak` | Schleichkatze: Klarinette mit Stopp-und-weiter, Fagott auf Zehenspitzen | Keller, Gruft, Mine |
| `action` | Hoppla-Galopp: schneller Trompeten-Galopp, Umpa-Akkordeon, Tamburin | Kampf, Welle |
| `boss` | Rüpelkönig-Tango: stolzierender Schurke, Trompete über Habanera-Bass | Boss |
| `abbey` | Klosterglocken: wiegender 6/8-Takt, Okarina über Lautenzupfen | Lande unter: Klostertal (Akt II) |
| `cave` | Trollgetrampel: stampfendes Fagott über Tuba-Ostinato, Pauken | Lande unter: Trollhöhle |

Einmalige Stücke (`jingle`): `victory` (Trompete „ta-ta-ta-taaa“), `defeat` (fallende Lotusflöte und Tuba „bwomp bwomp“), `levelup` (Marimba-Lauf).

Jedes zweite Durchspielen wechselt die Melodiestimme und ein Glockenspiel kommt dazu, damit es nicht eintönig wird.
Stimmungswechsel warten auf den nächsten Takt.

**Färbungen** (`flavor`): `kingdom` (Volksmusik, Standard), `sultan` (Hijaz-Tonleiter, Oud, Darbuka),
`shogun` (Pentatonik, Koto, Taiko). Die Melodien bleiben gleich.

## Einbau

```js
import { Tunes, moodOf } from './vendor/puddlehold-music/tunes.js';

const tunes = new Tunes(ctx, musicBus, { flavor: 'kingdom', mood: 'menu', level: 1, timer: true });
tunes.start();
tunes.setMood(moodOf(intensity)); // 0 calm, 1 action, 2 boss
tunes.jingle('victory');
tunes.stop();
```

Ohne `timer: true` treibt das Spiel den Ablauf selbst (`update()` pro Frame oder `schedule(bis)`).

## Dateien

| Datei | Inhalt |
|---|---|
| `tunes.js` | ES-Modul ohne Abhängigkeiten, läuft auch in `OfflineAudioContext`. |
| `tunes.d.ts` | Typen für Raid und Maze (TypeScript). |
| `demo.html` | Hörprobe aller Stimmungen, Färbungen und Jingles. |

**Quelle ist dieser Ordner.** Nach Änderungen `scripts/music-import.sh` ausführen; der Workflow
`.github/workflows/music.yml` schlägt fehl, wenn eine Kopie veraltet ist.

Eingebaut in: Survivor (mit Pfützenschlucker, Bauernhaufen, Stall, Idle-Dorf), Siege, Moba, Lords, Raid, Maze, Karten, Gaul-Klau.
