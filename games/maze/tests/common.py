"""Gemeinsame Helfer der Playwright-Tests (Aufruf: python tests/test_*.py, Ziel per GAME_URL)."""
import os, tempfile, pathlib
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

# Neue Seite (npm run build && npm run preview); Query-Parameter: seed, biome, hero, net=mock, wave (Sekunden bis Autostart; hier Default 0 = aus)
GAME_URL = os.environ.get('GAME_URL', 'http://127.0.0.1:8765/zaun/')
SHOTS = pathlib.Path(os.environ.get('SHOT_DIR', tempfile.gettempdir()))
LAUNCH_ARGS = ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"]

def url(**params):
    """GAME_URL mit zusaetzlichen Query-Parametern (z. B. url(net='mock', hero='koch')); wave=0 ist Default, damit nichts automatisch startet."""
    u = urlsplit(GAME_URL)
    q = dict(parse_qsl(u.query)); q.setdefault('wave', '0'); q.update({k: str(v) for k, v in params.items()})
    return urlunsplit((u.scheme, u.netloc, u.path, urlencode(q), ''))

def origin():
    u = urlsplit(GAME_URL)
    return f'{u.scheme}://{u.netloc}'

def screenshot_path(name):
    SHOTS.mkdir(parents=True, exist_ok=True)
    return str(SHOTS / name)

class Checks:
    """Zaehlt Fehlschlaege; Ausgabe 'OK'/'FEHL' je Pruefung."""
    def __init__(self): self.fails = 0
    def __call__(self, name, ok, info=''):
        print(('OK   ' if ok else 'FEHL ') + name + (' | ' + str(info) if info != '' else ''))
        if not ok: self.fails += 1
        return ok

def click(pg, sel):
    """Normaler Klick, bei Haenger (Overlay, Animation) per DOM-Klick. """
    try: pg.click(sel, timeout=8000)
    except Exception: pg.evaluate("s=>document.querySelector(s).click()", sel)

def watch_errors(pg, errs):
    """Sammelt Seitenfehler und Konsolenfehler (console.error)."""
    pg.on('pageerror', lambda e: errs.append('PAGEERR ' + str(e)))
    pg.on('console', lambda m: errs.append('CONSOLE ' + m.text) if m.type == 'error' else None)

def open_game(pg, **params):
    pg.goto(url(**params))
    pg.wait_for_function("window.__irr&&window.__irr.ui")
