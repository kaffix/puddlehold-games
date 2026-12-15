"""Handy-Browser im Hochformat: Adress- und Navigationsleiste kosten 100-200 px Hoehe. Prueft fuer Hoehen 540-940 px
(Breite 360/390/412, DE und EN), dass Startmenue (Start, Mehrspieler, Warteraum), Heldenauswahl, Spiel, Helden- und Turm-Karte
ohne Scrollen auf einen Bildschirm passen und die Turm-Symbole mindestens 28 px gross bleiben.
Aufruf: python tests/test_browserhoehe.py   (vorher: npm run build && npm run preview)"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
import common
from common import click

check = common.Checks()
WIDTHS = [360, 390, 412]
HEIGHTS = range(540, 960, 40)
# Page, panels and hero cards must not scroll (vertically or horizontally).
OVER = """()=>{const o=[],de=document.documentElement;if(de.scrollHeight>innerHeight)o.push('page+'+(de.scrollHeight-innerHeight));
 if(de.scrollWidth>de.clientWidth)o.push('page x+'+(de.scrollWidth-de.clientWidth));
 for(const s of ['#menu','#pick','#info']){const e=document.querySelector(s);if(!e||e.hidden||!e.getBoundingClientRect().height)continue;
  if(e.scrollHeight>e.clientHeight+1)o.push(s+'+'+(e.scrollHeight-e.clientHeight));if(e.scrollWidth>e.clientWidth+1)o.push(s+' x+'+(e.scrollWidth-e.clientWidth))}
 for(const e of document.querySelectorAll('.hc')){if(!e.getBoundingClientRect().height)continue;
  if(e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1)o.push('hero card '+e.dataset.h)}
 return o}"""
TOWER = "Math.min(...[...document.querySelectorAll('.tbtn canvas')].map(c=>c.getBoundingClientRect().width))"

def sweep(pg, w, name, extra=None):
    bad = []
    for h in HEIGHTS:
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(100)
        o = pg.evaluate(OVER)
        if extra: o += extra(pg)
        if o: bad.append(f'{h}: {", ".join(o)}')
    check(f'{name}: passt ohne Scrollen ({HEIGHTS.start}-{HEIGHTS.stop - HEIGHTS.step} px)', not bad, bad[:4])

def tower_icons(pg):
    v = pg.evaluate(TOWER)
    return [] if v >= 27.5 else [f'Turm-Symbol {v:.0f} px']

with sync_playwright() as p:
    b = p.chromium.launch(args=common.LAUNCH_ARGS)
    errs = []
    for loc in ('de-DE', 'en-US'):
        for w in WIDTHS:
            tag = f'{loc[:2]} {w}'
            ctx = b.new_context(viewport={'width': w, 'height': 915}, has_touch=True, locale=loc)
            pg = ctx.new_page(); common.watch_errors(pg, errs)
            common.open_game(pg, seed=5, biome='sand', net='mock'); pg.wait_for_timeout(300)
            sweep(pg, w, f'{tag} Startmenue')
            click(pg, '[data-mode=duel]'); pg.wait_for_timeout(200)
            sweep(pg, w, f'{tag} Lobby 1 gegen 1')
            click(pg, 'form[data-form=create] button.phl-big'); pg.wait_for_function("document.getElementById('codeShown').textContent.length===4")
            sweep(pg, w, f'{tag} Warteraum')
            common.open_game(pg, seed=5, biome='sand'); pg.wait_for_timeout(300)
            click(pg, '[data-act=solo]'); pg.wait_for_timeout(300)
            sweep(pg, w, f'{tag} Heldenauswahl')
            click(pg, '.hc[data-h=koch]'); pg.wait_for_timeout(300)
            sweep(pg, w, f'{tag} Spiel', tower_icons)
            pg.evaluate("window.__irr.ctrl.run(s=>{s.gold=500})"); pg.evaluate("window.__irr.ctrl.select({kind:'hero'})")
            sweep(pg, w, f'{tag} Helden-Karte')
            pg.evaluate("window.__irr.ctrl.select(null)"); pg.evaluate("window.__irr.ctrl.setBuildKind('bogen')")
            pg.evaluate("window.__irr.ctrl.tap(3,3)"); pg.evaluate("window.__irr.ctrl.tap(3,3)")
            sweep(pg, w, f'{tag} Turm-Karte')
            ctx.close()
    check('ohne Seiten-/Konsolenfehler', not errs, errs[:3])
    b.close()

print(f'FEHLER {check.fails}')
sys.exit(1 if check.fails else 0)
