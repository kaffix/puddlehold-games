# Ende-zu-Ende-Tests (Playwright, Python)

Voraussetzung: Playwright-Python mit Chromium; die Seite muss laufen.

    npm run build && npm run preview          # Port 8765, Basis /maze/
    python tests/test_einzelspieler.py        # Gebiete, Helden, 12 Wellen, Ton, Neustart, Sprache, PWA/Offline
    python tests/test_mehrspieler.py          # zwei Seiten, ?net=mock (BroadcastChannel)
    python tests/test_layout.py               # Handy 412x915, 393x873, 360x800, 390x844, 360x740: Scroll, Touch-Ziele, Textpassung (kein Ueberlauf/Ueberlappung in Knoepfen unter dem Brett, DE+EN, Extremtexte), Brettbreite, Symbole, Tempo, Countdown
    python tests/test_browserhoehe.py         # Handy-Browser mit Adressleiste: Hoehen 540-940 px (360/390/412 breit, DE+EN), Menues, Heldenauswahl, Spiel und Karten ohne Scrollen
    GAME_URL=https://host/pfad/ python tests/test_layout.py   # anderes Ziel (Default: http://127.0.0.1:8765/zaun/)

Alle Seiten werden mit `?wave=0` geoeffnet (`common.url`), damit der 30-s-Autostart nichts verfaelscht; `test_layout.py` prueft den Countdown mit `wave=30`.

Screenshots landen in `SHOT_DIR` (Default: Temp-Verzeichnis). 800 Zufallskarten: nur Vitest (`npm test`).
