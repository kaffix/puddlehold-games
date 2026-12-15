"""Mehrspieler 1 gegen 1 auf der neuen Seite (Vite-Build). Zwei Seiten im selben Browserkontext,
Verbindung ueber den BroadcastChannel-Adapter (?net=mock). Screenshots: Handy 390x844, Ordner SHOT_DIR.
Aufruf: python tests/test_mehrspieler.py   (vorher: npm run build && npm run preview)"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
import common

fails = 0
def check(n, ok, x=''):
    global fails
    print(('OK   ' if ok else 'FEHL ') + n + (' | ' + str(x) if x != '' else ''))
    if not ok: fails += 1

def click(pg, sel):
    """Normaler Klick, bei Haenger (Overlay, Animation) per DOM-Klick."""
    try: pg.click(sel, timeout=2500)
    except Exception: pg.evaluate("s=>document.querySelector(s).click()", sel)

def text(pg, sel): return pg.evaluate("s=>document.querySelector(s).textContent", sel)
def total(pg): return pg.evaluate("()=>{const s=window.__irr.ctrl.state;return s.queue.length+s.enemies.length}")

def new_pair(b):
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, locale='de-DE')
    errs = []
    pages = []
    for _ in range(2):
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(common.url(net="mock"))
        pg.wait_for_function("window.__irr&&window.__irr.ui")
        pages.append(pg)
    return ctx, pages[0], pages[1], errs

def connect(host, guest, shot=None):
    click(host, '[data-mode=duel]'); click(host, 'form[data-form=create] button.phl-big')
    host.wait_for_function("document.getElementById('codeShown').textContent.length===4")
    code = text(host, '#codeShown')
    if shot: host.screenshot(path=common.screenshot_path(shot))
    click(guest, '[data-mode=duel]'); guest.fill('#mjoinCode', code.lower()); click(guest, 'form[data-form=code] button')
    return code

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])

    # 1) Menue: Verbindung startet erst beim Tippen
    ctx, A, B, errs = new_pair(b)
    A.screenshot(path=common.screenshot_path('mp_menu.png'))
    check('1-gegen-1-Modus in der Lobby', A.evaluate("!!document.querySelector('[data-mode=duel]')"))
    check('keine Sitzung vor dem Tippen', A.evaluate("window.__irr.ui.session()===null"))
    click(A, '[data-mode=duel]'); A.screenshot(path=common.screenshot_path('mp_join.png'))
    check('keine Sitzung im Lobby 1 gegen 1', A.evaluate("window.__irr.ui.session()===null"))
    click(A, 'form[data-form=code] button')
    check('kurzer Code abgelehnt', 'Zeichen' in text(A, '#phl-toast') and A.evaluate("window.__irr.ui.session()===null"), text(A, '#phl-toast'))
    A.fill('#mjoinCode', 'ZZZZ'); click(A, 'form[data-form=code] button')
    A.wait_for_function("document.getElementById('diag').textContent.includes('verbunden')")
    d = text(A, '#diag')
    check('Diagnose-Zeile im Warte-Bildschirm', 'Coderaum verbunden' in d and 'andere Spieler sichtbar: 0' in d, d)
    A.screenshot(path=common.screenshot_path('mp_wait_guest.png'))
    t0 = time.time()
    A.wait_for_function("document.getElementById('diag').textContent.includes('Noch niemand')", timeout=40000)
    # t0 starts a few seconds after the wait screen opened (connect), so the hint shows up 25-31 s after t0
    check('Timeout-Hinweis nach 30 s', 24 <= time.time() - t0 and 'Noch niemand' in text(A, '#diag'), round(time.time() - t0))
    A.screenshot(path=common.screenshot_path('mp_wait_timeout.png'))
    click(A, '[data-m=leave]')
    check('Abbrechen: zurueck ins Menue', A.evaluate("window.__irr.ui.session()===null&&!document.getElementById('menuHome').hidden"))
    check('Seite ohne Fehler', not errs, errs[:2]); ctx.close()

    # 2) Partie
    ctx, A, B, errs = new_pair(b)
    code = connect(A, B, 'mp_wait_host.png')
    check('Code hat 4 Zeichen', len(code) == 4, code)
    for pg in (A, B): pg.wait_for_function("!document.getElementById('pick').hidden", timeout=15000)
    check('beide: Menue zu, Heldenauswahl offen', A.evaluate("document.getElementById('menu').hidden") and B.evaluate("document.getElementById('menu').hidden"))
    check('gleiche Karte', A.evaluate("window.__irr.ctrl.state.seed") == B.evaluate("window.__irr.ctrl.state.seed"))
    B.screenshot(path=common.screenshot_path('mp_pick.png'))
    click(A, '.hc[data-h=koch]'); click(B, '.hc[data-h=ritter]')
    A.wait_for_function("document.getElementById('oppHero').textContent.startsWith('Ritter')")
    B.wait_for_function("document.getElementById('oppHero').textContent.startsWith('Koch')")
    check('Gegner-Held sichtbar', True, text(A, '#oppHero') + ' / ' + text(B, '#oppHero'))
    check('Shop sichtbar, sieben Stufen', A.evaluate("!document.getElementById('shop').hidden&&document.querySelectorAll('#shop [data-s]').length")==7)
    check('Bereit-Knopf statt Wellenstart', 'Bereit' in text(A, '#go'), text(A, '#go'))
    # Kauf kommt beim Gegner an
    click(B, '#shopBtn')  # shop is a drawer in the build phase
    check('Shop-Auszug offen', B.evaluate("document.getElementById('shop').classList.contains('open')"))
    click(B, '[data-s=bettler]'); click(B, '[data-s=bettler]'); click(B, '[data-s=raeuber]')
    check('Kauf: Gold, Zaehler', B.evaluate("window.__irr.ctrl.state.gold")==50-4-4-6 and text(B,'[data-s=bettler] .sl')=='2/12', text(B,'[data-s=bettler] .sl'))
    A.wait_for_function("document.getElementById('oppSend').textContent.includes('3 Creeps')")
    check('Kauf kommt beim Gegner an', True, text(A, '#oppSend'))
    A.screenshot(path=common.screenshot_path('mp_game_a.png'), full_page=True)
    click(B, '[data-s=hauptmann]')
    click(B, '#shopClose')
    check('zu wenig Gold: Meldung', 'Gold' in text(B, '#msg'), text(B, '#msg'))
    # Bereit: Welle startet erst, wenn beide bereit sind
    click(A, '#go')
    A.wait_for_function("document.getElementById('go').disabled")
    B.wait_for_function("document.getElementById('oppSt').textContent.includes('bereit')")
    A.wait_for_timeout(600)
    check('einer bereit: Welle laeuft nicht', A.evaluate("window.__irr.ctrl.state.phase")=='build' and B.evaluate("window.__irr.ctrl.state.phase")=='build')
    check('Warte-Text und gesperrter Shop', 'Warte' in text(A, '#go') and A.evaluate("document.querySelector('[data-s=bettler]').disabled"), text(A, '#go'))
    B.screenshot(path=common.screenshot_path('mp_game_opp_ready.png'), full_page=True)
    click(B, '#go')
    for pg in (A, B): pg.wait_for_function("window.__irr.ctrl.state.phase==='wave'", timeout=10000)
    check('Welle laeuft bei beiden', True)
    A.wait_for_timeout(1500)
    na, nb = total(A), total(B)
    check('Gekaufte Creeps kommen bei A an', na >= nb or na > 0, (na, nb))
    n_a = A.evaluate("window.__irr.ctrl.state.queue.filter(e=>e.sent).length+window.__irr.ctrl.state.enemies.filter(e=>e.sent).length")
    check('A hat 3 geschickte Creeps', n_a == 3, n_a)
    A.screenshot(path=common.screenshot_path('mp_wave_a.png'), full_page=True)
    check('Gegner kaempft-Status', 'kämpft' in text(B, '#oppSt'), text(B, '#oppSt'))
    # Ende: B faellt
    B.evaluate("window.__irr.ctrl.run(s=>{s.lives=0;s.over='lose'})")
    A.wait_for_function("document.getElementById('ovTitle').textContent==='Sieg!'", timeout=10000)
    B.wait_for_function("document.getElementById('ovTitle').textContent==='Niederlage'", timeout=10000)
    check('Ende-Titel Sieg!/Niederlage', True, text(A, '#ovText'))
    A.screenshot(path=common.screenshot_path('mp_end_win.png')); B.screenshot(path=common.screenshot_path('mp_end_lose.png'))
    A.evaluate("document.getElementById('ovBtn').click()")  # exactly one tap, also on a slow machine
    try: A.wait_for_function("window.__irr.ui.session()===null&&!document.getElementById('menu').hidden", timeout=8000)
    except Exception: pass
    check('Zum Menue', A.evaluate("window.__irr.ui.session()===null&&!document.getElementById('menu').hidden&&!window.__irr.ctrl.state.mp"))
    check('Seiten ohne Fehler', not errs, errs[:2]); ctx.close()

    # 3) Gegner verschwindet: Hinweis, nach LEAVE_MS (30 s, src/net/match.ts) Sieg
    ctx, A, B, errs = new_pair(b)
    connect(A, B)
    for pg in (A, B): pg.wait_for_function("!document.getElementById('pick').hidden", timeout=15000)
    click(A, '.hc[data-h=amazone]'); click(B, '.hc[data-h=koch]')
    B.evaluate("window.__irr.ui.session().leave()")  # Gegner verlaesst die Partie (Tab-Schliessen sendet beim Mock kein Abmelden)
    A.wait_for_function("document.getElementById('oppSt').textContent.includes('weg')", timeout=10000)
    check('Abbruch-Hinweis', True, text(A, '#oppSt'))
    A.screenshot(path=common.screenshot_path('mp_gone.png'), full_page=True)
    A.wait_for_function("document.getElementById('ovTitle').textContent==='Sieg!'", timeout=40000)
    check('Gegner weg: Sieg nach 30 s', 'verlassen' in text(A, '#ovText'), text(A, '#ovText'))
    check('Seite ohne Fehler', not errs, errs[:2]); ctx.close()
    b.close()
print('FEHLER', fails)
sys.exit(1 if fails else 0)
