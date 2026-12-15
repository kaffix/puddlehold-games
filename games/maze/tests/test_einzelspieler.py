"""Einzelspieler auf der neuen Seite (Vite-Build): Gebiete, Ablauf, Bedienung, Sprache, PWA.
Karten-Zufallstests (800 Karten) liegen in Vitest. Aufruf: python tests/test_einzelspieler.py
(vorher: npm run build && npm run preview; Ziel per GAME_URL)."""
import sys, os, json, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
import common
from common import click

check = common.Checks()
BIOMES = ['wald', 'winter', 'sand', 'wasser', 'herbst']
EV = lambda pg, js, *a: pg.evaluate(js, *a)

with sync_playwright() as p:
    b = p.chromium.launch(args=common.LAUNCH_ARGS)
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, locale='de-DE')
    pg = ctx.new_page(); errs = []; common.watch_errors(pg, errs)

    # 1) alle Gebiete laden, Phaser zeichnet
    for bk in BIOMES:
        common.open_game(pg, seed=3, biome=bk, hero='zauberer'); pg.wait_for_timeout(700)
        r = EV(pg, "()=>{const c=document.querySelector('#stage canvas');return {biome:window.__irr.ctrl.state.biomeKey,w:c&&c.width,h:c&&c.height,menu:document.getElementById('menu').hidden}}")
        check(f'Gebiet {bk}: laedt, Canvas da, Menue uebersprungen', r['biome'] == bk and r['w'] > 0 and r['h'] > 0 and r['menu'], r)
        pg.screenshot(path=common.screenshot_path(f'e_{bk}.png'))
    check('Gebiete ohne Konsolen-/Seitenfehler', not errs, errs[:3])

    # 2) Heldenauswahl ueber die UI
    common.open_game(pg, seed=5, biome='sand'); pg.wait_for_timeout(300)
    check('Startmenue sichtbar', EV(pg, "!document.getElementById('menu').hidden"))
    click(pg, '[data-act=solo]')
    check('Heldenauswahl offen, Welle gesperrt', EV(pg, "!document.getElementById('pick').hidden&&document.getElementById('go').disabled"))
    pg.screenshot(path=common.screenshot_path('e_pick.png'), full_page=True)
    click(pg, '.hc[data-h=ritter]')
    check('Ritter gewaehlt, Auswahl zu', EV(pg, "window.__irr.ctrl.state.hero.kind")=='ritter' and EV(pg, "document.getElementById('pick').hidden"))

    # 3) alle 8 Faehigkeiten (UI-Knoepfe) + Normalangriffe (Spiellogik per fastForward)
    def setup(kind):
        pg.evaluate("""k=>{const c=window.__irr.ctrl;c.newGame({seed:4,biome:'wald',hero:k});
          c.run(s=>{const h=s.hero;h.sk.a2=2;h.lvl=5;h.x=h.tx=5;h.y=h.ty=7;
            for(let i=0;i<6;i++)s.enemies.push({x:4+i%3,y:i<3?6:8,tx:4+i%3,ty:i<3?6:8,hp:200,maxhp:200,speed:0,fly:false,boss:false,kind:'soldat',reward:3,ph:0,slowT:0,slowF:1,poisonT:0,poisonDps:0,stunT:0,dead:false});})}""", kind)
    SNAP = "()=>{const S=window.__irr.ctrl.state;return {hp:S.enemies.reduce((a,e)=>a+e.hp,0),cd1:S.hero.cd1,cd2:S.hero.cd2,stun:S.enemies.some(e=>e.stunT>0),slow:S.enemies.some(e=>e.slowT>0),poison:S.enemies.some(e=>e.poisonT>0),rage:S.hero.rageT,lives:S.lives,gold:S.gold}}"
    for kind in ['zauberer', 'ritter', 'amazone', 'koch']:
        setup(kind)
        s0 = EV(pg, SNAP)
        pg.evaluate("document.querySelector('#shock').click()"); pg.evaluate("window.__irr.ctrl.fastForward(0.3)")
        s1 = EV(pg, SNAP)
        pg.evaluate("document.querySelector('#fire').click()"); pg.evaluate("window.__irr.ctrl.fastForward(0.3)")
        s2 = EV(pg, SNAP)
        pg.evaluate("window.__irr.ctrl.fastForward(1.5)"); s3 = EV(pg, SNAP)
        e1 = e2 = True
        if kind == 'zauberer': e1 = s1['slow'] and s1['hp'] < s0['hp']; e2 = s3['hp'] < s1['hp']
        if kind == 'ritter': e1 = s1['hp'] < s0['hp']; e2 = s2['stun'] and s3['hp'] < s1['hp']
        if kind == 'amazone': e1 = s3['hp'] < s0['hp']; e2 = s2['rage'] > 0
        if kind == 'koch': e1 = s1['slow'] and s1['poison']; e2 = s2['lives'] == s0['lives'] + 1 and s2['gold'] > s0['gold']
        check(f'{kind}: F1 wirkt', s1['cd1'] > 0 and e1, s1); check(f'{kind}: F2 wirkt', s2['cd2'] > 0 and e2, s2)
        pg.screenshot(path=common.screenshot_path(f'e_hero_{kind}.png'))
    for kind in ['zauberer', 'ritter', 'amazone', 'koch']:
        pg.evaluate("""k=>{const c=window.__irr.ctrl;c.newGame({seed:4,biome:'sand',hero:k});
          c.run(s=>{s.hero.x=s.hero.tx=5;s.hero.y=s.hero.ty=7;s.enemies.push({x:5,y:6,tx:5,ty:6,hp:30,maxhp:30,speed:0,fly:false,boss:false,kind:'bettler',reward:3,ph:0,slowT:0,slowF:1,poisonT:0,poisonDps:0,stunT:0,dead:false})});c.fastForward(3)}""", kind)
        check(f'{kind}: Normalangriff toetet', EV(pg, "window.__irr.ctrl.state.enemies.filter(e=>!e.dead).length")==0)
    # Koch-Gold (Passiv Proviant)
    gold = pg.evaluate("""()=>{const c=window.__irr.ctrl;c.newGame({seed:4,biome:'sand',hero:'koch'});
      c.run(s=>{s.hero.sk.pas=3;s.gold=0;s.hero.x=s.hero.tx=5;s.hero.y=s.hero.ty=7;s.enemies.push({x:5,y:6,tx:5,ty:6,hp:1,maxhp:1,speed:0,fly:false,boss:false,kind:'bettler',reward:10,ph:0,slowT:0,slowF:1,poisonT:0,poisonDps:0,stunT:0,dead:false})});
      c.fastForward(2);return c.state.gold}""")
    check('Koch-Gold: Proviant gibt Zusatzgold', gold > 10, gold)

    # 4) 12 Wellen mit Tempo 3 (echte Zeit, Klicks ueber UI)
    common.open_game(pg, seed=5, biome='sand', hero='koch'); pg.wait_for_timeout(300)
    pg.evaluate("window.__irr.ctrl.run(s=>{s.gold=5000;s.lives=9999})")
    click(pg, '#speed'); click(pg, '#speed')
    check('Tempo 3 per Knopf', EV(pg, "window.__irr.ctrl.speed")==3)
    built = 0
    for (x, y) in [(2,2),(4,2),(6,2),(3,5),(7,5),(5,9),(8,9),(3,11)]:
        built += 1 if pg.evaluate("([x,y])=>window.__irr.ctrl.build(x,y,'bogen').ok", [x, y]) else 0
    check('Tuerme gebaut', built >= 5, built)
    stuck = 0
    for w in range(12):
        click(pg, '#go')
        for _ in range(240):
            if pg.evaluate("window.__irr.ctrl.state.phase==='build'||!!window.__irr.ctrl.state.over"): break
            pg.wait_for_timeout(250)
        else: stuck += 1
    st = pg.evaluate("({w:window.__irr.ctrl.state.wave,l:window.__irr.ctrl.state.lives,over:window.__irr.ctrl.state.over,lvl:window.__irr.ctrl.state.hero.lvl})")
    check('12 Wellen bis Ende ohne Haenger', st['w'] >= 12 and stuck == 0, st)
    pg.screenshot(path=common.screenshot_path('e_wave12.png'))
    check('12 Wellen ohne Seiten-/Konsolenfehler', not errs, errs[:3])

    # 5) Ton/Musik, Neustart mit zweitem Tippen
    ls = lambda k: pg.evaluate("k=>localStorage.getItem(k)", k)
    pr = lambda s: pg.evaluate("s=>document.querySelector(s).getAttribute('aria-pressed')", s)
    click(pg, '.phm-b-music'); check('Musik aus: gespeichert, aria-pressed=false', ls('irrgarten.music')=='0' and pr('.phm-b-music')=='false')
    click(pg, '.phm-b-music'); check('Musik an', ls('irrgarten.music')=='1' and pr('.phm-b-music')=='true')
    click(pg, '.phm-b-sound'); check('Ton aus: gespeichert', ls('irrgarten.muted')=='1' and pr('.phm-b-sound')=='false' and EV(pg, "window.__irr.audio.synth.isMuted()"))
    click(pg, '.phm-b-sound'); check('Ton an', ls('irrgarten.muted')=='0' and pr('.phm-b-sound')=='true')
    pg.mouse.click(200, 60); pg.wait_for_timeout(300)
    check('Audio-Kontext laeuft nach Geste', EV(pg, "(window.__irr.audio.synth.ctx()||{}).state")=='running')
    w0 = EV(pg, "window.__irr.ctrl.state.wave")
    # DOM clicks: the confirm window is 3 s, a Playwright click on a slow runner can take about as long
    tap_reset = lambda: pg.evaluate("document.getElementById('reset').click()")
    tap_reset()
    check('Erstes Tippen: nur gewarnt', EV(pg, "window.__irr.ctrl.state.wave")==w0 and EV(pg, "document.getElementById('reset').classList.contains('armed')"))
    tap_reset(); pg.wait_for_timeout(200)
    check('Zweites Tippen: Neustart mit Heldenauswahl', EV(pg, "window.__irr.ctrl.state.wave")==0 and EV(pg, "window.__irr.ctrl.state.picking"))

    # 6) Sprache DE/EN
    pg.evaluate("localStorage.clear()")
    common.open_game(pg); pg.wait_for_timeout(300)
    check('Sprache DE (Locale de-DE)', EV(pg, "document.documentElement.lang")=='de')
    click(pg, '[data-lang=en]'); pg.wait_for_function("window.__irr&&window.__irr.ui&&document.documentElement.lang==='en'")
    check('Wechsel auf EN, gespeichert', ls('irrgarten.lang')=='en' and 'Start alone' in EV(pg, "document.querySelector('[data-act=solo]').textContent"), EV(pg, "document.querySelector('[data-act=solo]').textContent"))
    click(pg, '[data-lang=de]'); pg.wait_for_function("window.__irr&&window.__irr.ui&&document.documentElement.lang==='de'")
    check('Zurueck auf DE', ls('irrgarten.lang')=='de')
    check('Sprachwechsel ohne Fehler', not errs, errs[:3])

    # 7) PWA: Manifest, Service Worker, Offline
    with urllib.request.urlopen(common.origin() + common.url().split(common.origin())[1].split('?')[0] + 'manifest.webmanifest', timeout=10) as r:
        mf = json.loads(r.read().decode()); ct = r.headers.get('content-type', '')
    check('manifest.webmanifest erreichbar, gueltig', r.status == 200 and mf.get('name') and len(mf.get('icons', [])) >= 2, ct)
    ok = pg.evaluate("navigator.serviceWorker.ready.then(r=>!!r.active)")
    check('Service Worker registriert und aktiv', ok)
    pg.reload(); pg.wait_for_function("window.__irr&&window.__irr.ui"); pg.wait_for_timeout(1500)
    check('Seite steht unter SW-Kontrolle', EV(pg, "!!navigator.serviceWorker.controller"))
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_function("window.__irr&&window.__irr.ui", timeout=15000); pg.wait_for_timeout(500)
    check('Offline: Seite laedt', EV(pg, "!!document.querySelector('#stage canvas')&&!document.getElementById('menu').hidden"))
    pg.goto(common.url(seed=2, biome='winter', hero='koch')); pg.wait_for_function("window.__irr&&window.__irr.ui", timeout=15000)
    check('Offline: Parameter-Seite laedt (Navigation-Fallback)', EV(pg, "window.__irr.ctrl.state.biomeKey")=='winter')
    ctx.set_offline(False)
    check('Offline/PWA ohne Fehler', not [e for e in errs if 'Failed to load' not in e and 'net::' not in e], errs[-3:])
    b.close()
print('FEHLER', check.fails)
sys.exit(1 if check.fails else 0)
