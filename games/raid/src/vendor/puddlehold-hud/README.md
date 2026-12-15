# Puddlehold-Spielmenü (Entwurf B)

Ein ESC-/Pausenmenü und eine Reihe Systemknöpfe für alle Puddlehold-Spiele, am 05.11.2026 gewählt
(Entwurf B „Reiter“, Aufbau wie die Lobby). Sieht überall gleich aus und verhält sich überall gleich:

- **Öffnen:** ESC oder der Menüknopf oben rechts. ESC schließt zuerst offene Fenster des Spiels (Shop, Hilfe), dann öffnet es das Menü. Das entscheidet das Spiel; das Modul bindet keine Taste zum Öffnen (P und Gamepad sind nicht Teil des Vertrags, in Siege ist P das Portal). **Schließen:** Solange das Menü offen ist, behandelt es ESC selbst (auch wenn ein Regler oder Knopf im Menü den Fokus hat), schließt, ruft `preventDefault` und `stopPropagation`; das Spiel sieht diese Taste nicht und öffnet das Menü nicht gleich wieder.
- **Titel:** allein „Pause“ (das Spiel steht), in der Gruppe „Menü“ mit „Das Spiel läuft weiter“.
- **Reiter Spiel:** bis zu 4 Kennzahlen der Partie, „Weiter“, roter Verlassen-Knopf mit Rückfrage (zweimal tippen) und einem Satz, was dabei passiert.
- **Reiter Ton:** Gesamt, Musik, Effekte (je nach Spiel), Stumm, Sprache DE/EN.
- **Reiter Steuerung:** Tastenliste des Spiels, auf Touch-Geräten die Gesten.
- **Systemknöpfe oben rechts:** Chat (nur Gruppe), Musik, Ton, Menü, als Pixel-Icons (`ico_*.png`, nichts per Code gezeichnet). Auf dem Handy nur Chat und Menü; `touchMusic: true` zeigt dort auch Musik.
- **Links unten im Tab Spiel (fest, scrollt nicht mit):** „Impressum“, „Datenschutz“ (oder „Rechtliches“) und „Bestenlisten“ (`https://puddlehold.com/#chronik`, neuer Tab, damit eine laufende Partie bleibt); optional „‹ Alle Spiele“.

- **Spielzähler (seit 19.11.2026):** `mountMenu` meldet einmal je Seitenaufruf nach 30 s im Vordergrund dem Chronik-Dienst, welches Spiel läuft (Ordner der Adresse, `/hops/` = `hops`), nur auf puddlehold.com. Keine Kennung, nichts im Browser. Danach sortiert die Startseite (meistgespielte zuerst). Die CSP des Spiels muss `connect-src` für den Chronik-Dienst erlauben.

- **Offline speichern (seit 20.11.2026):** `mountMenu` meldet auf puddlehold.com den Service Worker der Seite an (`/sw.js`, Bereich `/`). Im Reiter Spiel steht unter den Knöpfen „Für offline speichern · N MB“, solange das Spiel in `/offline/index.json` steht (Name = Ordner der Adresse); danach Fortschritt, „Offline gespeichert“ (zweimal tippen löscht die Kopie) und eine Zeile, wie viele Ergebnisse aufs Netz warten. Ohne Netz sagt die Zeile, dass Mehrspieler und Bestenlisten erst mit Netz gehen. Lokal: `localStorage['ph.offline.test'] = '1'`. Ablauf und Dateilisten: Abschnitt „Offline spielen“ im README des Repos.

HUD-Raster (jedes Spiel füllt es selbst): oben Mitte die Statusleiste mit 2–4 Zahlen, unten der eigene Held bzw. die Auswahl, links Meldungen und Chat, rechts Listen und Minimap. Oben rechts bleibt frei für die Systemknöpfe.

**Meldungen (seit 15.11.2026):** Wie lange eine Meldung steht, rechnet `readSeconds(text, min)` aus: 2 s plus 13 Zeichen je Sekunde, höchstens 12 s, nie unter dem eigenen Minimum des Spiels. Eine neue Meldung verdrängt eine alte erst, wenn diese ihre Lesezeit hatte. Sprüche von Endgegnern stehen groß unter der Bossleiste, mit Namen.

## Dateien

| Datei | Inhalt |
|---|---|
| `menu.js` | ES-Modul ohne Abhängigkeiten: `mountMenu`, `mountSysButtons`, `readSeconds`, `HUD_VERSION`. |
| `menu.css` | HerpDerp-Optik, alles unter `.phm-*`. Schrift: klare Systemschrift für alle Texte, Jersey 10 nur für den gelben Titel (`--phm-read`, `--phm-title`;, 15.11.2026), in jedem Spiel gleich. |
| `panel.png` | Holzrahmen (gleich wie in der Lobby). |
| `ico_chat.png`, `ico_music.png`, `ico_music_off.png`, `ico_sound.png`, `ico_sound_off.png`, `ico_menu.png` | Pixel-Icons der Systemknöpfe, erzeugt mit `make-icons.py` (Palette und Umriss wie `lobby/ico_*.png`). Immer mitkopieren: `scripts/hud-lobby-import.sh`. |
| `demo.html` | Zum Ausprobieren ohne Spiel. |

**Quelle ist dieser Ordner.** Spiele legen eine Kopie unter `client/vendor/puddlehold-hud/` (bzw. im öffentlichen
Ordner) ab. Änderungen immer hier machen und dann mit `scripts/hud-lobby-import.sh` in alle Spiele kopieren (kopiert auch die Icons; `npm run hud:import` eines Spiels kennt nur eine feste Dateiliste). `HUD_VERSION` erhöhen, wenn sich die Schnittstelle ändert (jetzt 2). Der Workflow `hud-lobby.yml` schlägt fehl, wenn eine Kopie von der Quelle abweicht.

**Maßstab:** Alle Größenregeln in `menu.css` sind `!important` und verdoppelt (`.phm-menu.phm-menu`), damit Regeln eines Spiels wie „jede Schrift `var(--px) !important`“ das Menü nicht verändern. Titel, „Weiter“ und die Kennzahlen stehen in `--phm-px2`, alles andere in `--phm-px`.

## Einbau in ein Spiel

```js
import { mountMenu, mountSysButtons } from './vendor/puddlehold-hud/menu.js';

const menu = mountMenu(document.body, {
  lang: () => i18n.lang, setLang: (l) => i18n.set(l),
  group: () => net.isGroup,                                // true: „Menü“, Spiel läuft weiter
  title: () => 'Survivor',
  subtitle: () => `Nacht ${night} · ${hero.name}, Stufe ${hero.level}`,
  stats: () => [['Zeit', fmt(t)], ['Kills', kills], ['Bosse', bosses]],   // max. 4
  audio: {                                                 // jeder Regler optional
    master: { get: () => audio.master, set: (v) => audio.setMaster(v) },
    music: { get: () => audio.music, set: (v) => audio.setMusic(v) },
    sfx: { get: () => audio.sfx, set: (v) => audio.setSfx(v) },
    muted: () => audio.muted, toggleMute: () => audio.toggleMute(),
    vibrate: { can: () => 'vibrate' in navigator, on: () => haptics.on, toggle: () => haptics.toggle() },   // optional, s. u.
  },
  hints: { mute: 'F9', music: null, chat: 'Enter', menu: 'Esc' },   // optional, s. u.
  allGames: false,                                         // optional: true zeigt „‹ Alle Spiele“ (puddlehold.com, gleicher Tab)
  keys: () => [['WASD', 'Laufen'], ['Esc', 'Pause'], ['M', 'Ton']],
  touch: () => [['Daumen', 'Laufen'], ['☰', 'Menü']],      // optional
  leave: () => solo ? { label: 'Aufgeben', hint: 'Die Nacht endet als Niederlage.' } : { label: 'Raum verlassen', hint: '…' },
  onLeave: () => quit(),
  // legal: Standard ist ein Link „Rechtliches“ auf puddlehold.com/impressum.html (neuer Tab).
  // { onClick } öffnet stattdessen eine Ansicht im Spiel (App-WebView), false blendet ihn aus.
  onOpen: () => { if (solo) sim.pause(); },
  onClose: () => { if (solo) sim.resume(); },
});

const sys = mountSysButtons(document.body, {
  lang: () => i18n.lang,
  chat: { show: () => net.isGroup, onClick: () => chat.open() },
  music: { on: () => audio.musicOn, toggle: () => audio.toggleMusic() },
  sound: { on: () => !audio.muted, toggle: () => audio.toggleMute() },
  menu: { onClick: () => menu.open() },
  hints: { mute: 'F9', music: null, chat: 'Enter', menu: 'Esc' },   // wie bei mountMenu
  touchMusic: false,                                      // true: Musikknopf auch auf Touch-Geräten
});

// ESC-Kette des Spiels: erst eigene Fenster schließen, dann menu.toggle().
// sys.refresh() aufrufen, wenn Musik/Ton per Taste umgeschaltet wurden; menu.refresh() bei Sprachwechsel.
```

Neue Optionen (`HUD_VERSION` 2, alle optional; ohne sie verhält sich alles wie vorher):

| Option | Wirkung |
|---|---|
| `mountMenu({ hints })`, `mountSysButtons({ hints })` | `{ mute, music, chat, menu }`: Tastenhinweis in Klammern hinter Knopftext und Tooltip („Ton aus (F9)“). Wert = Tastenname oder `null` (kein Hinweis). Fehlende Schlüssel behalten den Standard (`M`, `N`, `Enter`, `Esc`); ganz ohne Option gilt der Standard. `mute` gilt für den Tonknopf und den Stumm-Knopf im Tab Ton. Auf Touch-Geräten (`pointer: coarse`) gibt es nie Tastenhinweise. |
| `mountSysButtons({ touchMusic })` | `true`: der Musikknopf erscheint auch auf Touch-Geräten und schmalen Fenstern (Standard `false`: nur Chat und Menü). Der Tonknopf bleibt dort im Menü. |
| `mountMenu({ allGames })` | `true`: feste Verknüpfung „‹ Alle Spiele“ / „‹ All games“ auf `https://puddlehold.com/` im gleichen Tab, links in der Linkzeile. Der rote Verlassen-Knopf bleibt wie er ist; was er sagt, bestimmt das Spiel. |
| `mountMenu({ scores })` | Ohne Wirkung. Das Menü zeigt keinen Link „Bestenlisten“ mehr; die Chronik bleibt ein Easter Egg auf der Startseite (Revision 11.11.2026, W7). |
| `mountMenu({ audio: { vibrate } })` | `{ can(), on(), toggle() }`: nur wenn angegeben und `can()` wahr ist, zeigt der Tab Ton eine Zeile „Vibration: an/aus“ (EN „Vibration: on/off“); Klick ruft `toggle()` und zeichnet den Tab neu. Ohne Option, bei `can() === false` oder wenn `can()` einen Fehler wirft, gibt es weder Zeile noch Fehler. Mit Tab erreichbar wie die anderen Schalter. |

Gemeinsame Regeln:
- „Weiter“ und ESC schließen das Menü; ein Klick auf den abgedunkelten Rand ebenfalls.
- „Rechtliches“ ist in jedem Spiel unten im Tab „Spiel“ erreichbar, auch auf kleinen Handys.
- Verlassen nie ohne Rückfrage. Der Hinweis sagt, was passiert (Niederlage, Bot übernimmt, Beute bleibt …).
- Tasten, die im Menü gedrückt werden (Pfeile am Regler, Tab), erreichen das Spiel nicht. ESC behandelt das Menü selbst, solange es offen ist (s. o.); ein geschlossenes Menü bindet keine Taste.
- Der Fokus bleibt im offenen Menü (Tab und Umschalt+Tab laufen im Kreis, Fokus von außen wird zurückgeholt) und kehrt beim Schließen zum vorherigen Element zurück. `destroy()` ruft `onClose`, wenn das Menü offen war.
- Das Fenster hat feste Größe (560 × 440, am Handy höher) und ist nie höher als das sichtbare Fenster (`100dvh`): auf dem Handy im Querformat (844 × 390) scrollt der Inhalt, die Linkzeile bleibt unten stehen. Es liegt über allem (`--phm-z`, Standard 900).
