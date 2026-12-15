"""Builds the Google Play store graphics from the real game (Playwright, Chromium).
Usage: npm run build && npm run preview   (port 8765), then: python scripts/make-store-assets.py [shots|feature|all]
Output: store/screenshots/{de,en}/NN-name.png (1080x1920), store/feature-graphic.png (1024x500, no alpha).
Optional: GAME_URL (default http://127.0.0.1:8765/maze/), STORE_OUT (default <repo>/store)."""
import sys, os, pathlib, base64, tempfile
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tests'))
from playwright.sync_api import sync_playwright
import common

OUT = pathlib.Path(os.environ.get('STORE_OUT', ROOT / 'store'))
SEED = 7
# serpentine tower walls (y, x0, x1) leave a gap on alternating sides, so the path winds through the board
WALLS = [[3, 0, 9], [6, 1, 10], [9, 0, 9], [12, 1, 10]]
BUILD_JS = """([walls,wave,gold])=>{const c=window.__irr.ctrl;c.run(s=>{s.gold=5000});
 const kinds=['bogen','katapult','netz','gift','bogen','bogen','katapult'];
 for(const [y,x0,x1] of walls)for(let x=x0;x<=x1;x++){c.setBuildKind(kinds[(x+y)%kinds.length]);
  if(c.build(x,y).ok){const up=(x*3+y)%4;for(let i=0;i<up;i++)c.upgrade(c.state.towers.find(t=>t.x===x&&t.y===y));}}
 c.run(s=>{s.gold=gold;s.wave=wave});}"""

def ctx_for(b, lang):
    ctx = b.new_context(viewport={'width': 360, 'height': 640}, device_scale_factor=3, has_touch=True,
                        locale='de-DE' if lang == 'de' else 'en-US')
    ctx.add_init_script(f"try{{localStorage.setItem('irrgarten.lang','{lang}');localStorage.setItem('irrgarten.muted','1');localStorage.setItem('irrgarten.music','0')}}catch(e){{}}")
    return ctx

def page(ctx, errs, **params):
    pg = ctx.new_page(); common.watch_errors(pg, errs)
    common.open_game(pg, **params)
    pg.wait_for_timeout(900)
    return pg

def hide_banner(pg):  # transient wave banner and toast would cover the board
    pg.evaluate("()=>{for(const i of ['banner','msg']){const b=document.getElementById(i);if(b){b.hidden=true;b.style.display='none'}}}")

def shot(pg, lang, name):
    d = OUT / 'screenshots' / lang; d.mkdir(parents=True, exist_ok=True)
    pg.screenshot(path=str(d / name))
    flatten(d / name, d / name)

def play(pg, hero_wave, sim=6):
    pg.evaluate(BUILD_JS, [WALLS, hero_wave, 140])
    pg.evaluate("window.__irr.ctrl.startWave()")
    pg.evaluate(f"window.__irr.ctrl.fastForward({sim})")

def screenshots(b):
    for lang in ('de', 'en'):
        errs = []
        ctx = ctx_for(b, lang)
        # 01 menu, 02 hero pick
        pg = page(ctx, errs, seed=SEED, biome='wald')
        shot(pg, lang, '01-menu.png')
        common.click(pg, '[data-m=single]'); pg.wait_for_timeout(700)
        shot(pg, lang, '02-hero.png'); pg.close()
        # 03 forest, towers + enemies on the path
        pg = page(ctx, errs, seed=SEED, biome='wald', hero='zauberer')
        play(pg, 9, 15); pg.wait_for_timeout(300); hide_banner(pg)
        shot(pg, lang, '03-game.png'); pg.close()
        # 04 hero ability active
        pg = page(ctx, errs, seed=SEED, biome='wald', hero='zauberer')
        pg.evaluate(BUILD_JS, [WALLS, 9, 140])
        pg.evaluate("()=>{const c=window.__irr.ctrl;c.run(s=>{s.hero.sp=3});c.skillUp('a1');c.skillUp('a1');c.skillUp('a2');c.startWave();c.fastForward(14);c.run(s=>{const h=s.hero;h.x=h.tx=7;h.y=h.ty=4;h.path=[];h.goal=null})}")
        pg.evaluate("window.__irr.ctrl.ability('a1')"); pg.evaluate("window.__irr.ctrl.fastForward(0.07)")
        hide_banner(pg); shot(pg, lang, '04-hero-ability.png'); pg.close()
        # 05 winter and water biomes
        for nm, biome, hero in (('05-winter.png', 'winter', 'ritter'), ('06-water.png', 'wasser', 'amazone')):
            pg = page(ctx, errs, seed=SEED, biome=biome, hero=hero)
            play(pg, 9, 15); pg.wait_for_timeout(300); hide_banner(pg)
            shot(pg, lang, nm); pg.close()
        # 07 multiplayer with creep shop drawer
        ctx2 = ctx_for(b, lang)
        A = page(ctx2, errs, net='mock'); B = page(ctx2, errs, net='mock')
        common.click(A, '[data-m=multi]'); common.click(A, '[data-m=host]')
        A.wait_for_function("document.getElementById('codeShown').textContent.length===4")
        code = A.evaluate("document.getElementById('codeShown').textContent")
        common.click(B, '[data-m=multi]'); B.fill('#codeIn', code.lower()); common.click(B, '[data-m=join]')
        for pg in (A, B): pg.wait_for_function("!document.getElementById('pick').hidden", timeout=15000)
        common.click(A, '.hc[data-h=koch]'); common.click(B, '.hc[data-h=ritter]')
        A.wait_for_function("document.getElementById('oppHero').textContent.length>3")
        A.evaluate(BUILD_JS, [[[4, 0, 8], [8, 2, 10]], 0, 55])
        common.click(A, '#shopBtn'); A.wait_for_timeout(900)
        for k in ('bettler', 'bettler', 'raeuber'): common.click(A, f'[data-s={k}]')
        A.wait_for_timeout(900)
        shot(A, lang, '07-multiplayer.png')
        ctx2.close(); ctx.close()
        print(lang, 'console errors:', errs)

def feature(b):
    """1024x500 feature graphic: real game board (screenshot) as backdrop + title in the game font; the left part is solid dark so the title stands free of the towers."""
    tmp = pathlib.Path(tempfile.mkdtemp())
    ctx = b.new_context(viewport={'width': 360, 'height': 640}, device_scale_factor=3, has_touch=True, locale='de-DE')
    ctx.add_init_script("try{localStorage.setItem('irrgarten.lang','de')}catch(e){}")
    pg = ctx.new_page(); common.open_game(pg, seed=SEED, biome='wald', hero='zauberer'); pg.wait_for_timeout(900)
    play(pg, 9, 18); pg.wait_for_timeout(300); hide_banner(pg)
    (tmp / 'board.png').write_bytes(pg.locator('#stage').screenshot())
    ctx.close()
    font = ROOT / 'node_modules/@fontsource/grenze-gotisch/files/grenze-gotisch-latin-700-normal.woff2'
    f64 = base64.b64encode(font.read_bytes()).decode()
    b64 = base64.b64encode((tmp / 'board.png').read_bytes()).decode()
    html = f"""<!doctype html><meta charset=utf-8><style>
@font-face{{font-family:G;font-weight:700;src:url(data:font/woff2;base64,{f64})}}
html,body{{margin:0;width:1024px;height:500px;overflow:hidden;background:#1b1712}}
.bg{{position:absolute;inset:0;background:url(data:image/png;base64,{b64}) center -260px/1024px auto no-repeat;filter:saturate(.9)}}
.sh{{position:absolute;inset:0;background:linear-gradient(90deg,#1b1712 0%,#1b1712 42%,rgba(27,23,18,.9) 50%,rgba(27,23,18,0) 68%)}}
h1{{position:absolute;left:56px;top:170px;margin:0;font:700 96px/0.95 G,serif;color:#f1d27a;text-shadow:0 4px 0 #3a2a14,0 8px 24px rgba(0,0,0,.6)}}
</style><div class=bg></div><div class=sh></div><h1>Irrgarten<br>Wacht</h1>"""
    (tmp / 'f.html').write_text(html)
    c2 = b.new_context(viewport={'width': 1024, 'height': 500}, device_scale_factor=1)
    p2 = c2.new_page(); p2.goto((tmp / 'f.html').as_uri()); p2.evaluate("document.fonts.ready"); p2.wait_for_timeout(500)
    raw = tmp / 'raw.png'; p2.screenshot(path=str(raw)); c2.close()
    OUT.mkdir(parents=True, exist_ok=True)
    flatten(raw, OUT / 'feature-graphic.png')

def flatten(src, dst):
    """Drops alpha (Play wants a 24-bit feature graphic) and optimizes with Pillow if present."""
    try:
        from PIL import Image
        Image.open(src).convert('RGB').save(dst, optimize=True)
    except ImportError:
        pathlib.Path(dst).write_bytes(pathlib.Path(src).read_bytes())

if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else 'all'
    with sync_playwright() as p:
        b = p.chromium.launch(args=common.LAUNCH_ARGS)
        if what in ('shots', 'all'): screenshots(b)
        if what in ('feature', 'all'): feature(b)
        b.close()
