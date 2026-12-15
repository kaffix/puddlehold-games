# Store-Grafiken (Google Play)

| Datei | Format | Inhalt |
|---|---|---|
| `store/feature-graphic.png` | 1024x500, RGB ohne Alpha | Spielszene (Wald, Türme, Gegner) rechts, links dunkle Fläche mit freistehendem Titel in Grenze Gotisch |
| `store/screenshots/de/01-menu.png` ... `07-multiplayer.png` | 1080x1920 (9:16) | Deutsch |
| `store/screenshots/en/01-menu.png` ... `07-multiplayer.png` | 1080x1920 (9:16) | Englisch |
| `public/icons/icon-512.png` | 512x512, RGBA vollständig deckend, 14 KB | App-Icon (nicht kopiert; Play erwartet 512x512, max. 1 MB) |

Motive: 01 Startmenü, 02 Heldenauswahl, 03 Wald mit Türmen und Gegnern, 04 Heldenfähigkeit (Schock), 05 Winter, 06 Wasser, 07 Mehrspieler mit Creep-Shop.

## Regeneration

    npm run build && npm run preview        # Port 8765
    python scripts/make-store-assets.py     # all | shots | feature

Das Skript startet Chromium per Playwright (Viewport 360x640, Faktor 3), baut die Szenen über `window.__irr.ctrl` auf (fester Seed 7, `?wave=0`, `?net=mock` für Mehrspieler) und blendet nur das kurze Wellenbanner und die Meldungsleiste aus. Pillow (falls vorhanden) entfernt Alpha und optimiert die PNGs. `GAME_URL` und `STORE_OUT` überschreiben Ziel und Ausgabeordner.
