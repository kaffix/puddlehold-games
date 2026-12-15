"""Layout-Pruefung Handy (20:9-Geraete 412x915, 393x873, 360x800 plus 390x844, 360x740):
Seitenhoehe, horizontales Scrollen, Touch-Ziele >= 44 px, Brett fuellt die Containerbreite (keine seitlichen Balken),
Symbole (Turm, Creep-Shop, Tempo 1/2/3 Pfeile), Welle-Countdown, Auswahl-Karte,
Textpassung aller Elemente unterhalb des Bretts (Icon-Leiste, Turm-, Heldenleiste, Wellenzeile, Auswahl-Karten, Shop, Gegnerzeile):
kein Textueberlauf (scrollWidth/Height <= client), nichts ragt ueber den Button-Rand, Texte ueberlappen sich nicht.
Einzelspieler (Bauphase) und Mehrspieler (Shop + Gegnerfeld). Screenshots nach SHOT_DIR (l_<name>_<WxH>.png).
Aufruf: python tests/test_layout.py   (vorher: npm run build && npm run preview)
Optional: VP=360x740,412x915 (Auswahl), DSF=2 (scharfe Screenshots; Default 1 ist schneller)"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright
import common
from common import click

check = common.Checks()
VIEWPORTS = [(412, 915), (393, 873), (360, 800), (390, 844), (360, 740)]
if os.environ.get('VP'):  # z. B. VP=360x740 fuer einen einzelnen Viewport
    VIEWPORTS = [v for v in VIEWPORTS if f'{v[0]}x{v[1]}' in os.environ['VP'].split(',')]
# Icon bar sweep also covers the narrowest phone (360x640); the other checks keep VIEWPORTS
BAR_VIEWPORTS = [(412, 915), (393, 873), (360, 800), (390, 844), (360, 740), (360, 640)]
if os.environ.get('VP'):
    BAR_VIEWPORTS = [v for v in BAR_VIEWPORTS if f'{v[0]}x{v[1]}' in os.environ['VP'].split(',')]
BIOMES = ['wald', 'winter', 'sand', 'herbst', 'wasser']
# Icon bar: boxes of all siblings (label+info button, tempo, music, sound, reset) must not overlap; the area label's glyphs
# must stay inside the label box and clear of the info symbol; the info button stays a >= 44 px touch target.
BAR = """()=>{const bar=document.querySelector('.tools.open .more')||document.querySelector('.tools'),out=[],items=[...bar.children].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0});
 const R=e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom}};
 const ov=(a,b)=>Math.min(a.r,b.r)-Math.max(a.l,b.l)>0.5&&Math.min(a.b,b.b)-Math.max(a.t,b.t)>0.5;
 const nm=e=>e.id||e.className;
 for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++)if(ov(R(items[i]),R(items[j])))out.push('box '+nm(items[i])+' x '+nm(items[j]));
 const br=R(bar);for(const e of items){const r=R(e);if(r.l<br.l-0.5||r.r>br.r+0.5)out.push('outside bar '+nm(e))}
 const ab=document.getElementById('about'),bio=document.getElementById('bio'),ic=ab.querySelector('svg'),a=ab.getBoundingClientRect();
 const rg=document.createRange();rg.selectNodeContents(bio);const g=rg.getBoundingClientRect(),ir=R(ic),bo=R(bio);
 const cs=getComputedStyle(bio),clip=cs.textOverflow==='ellipsis'&&cs.overflow==='hidden'; // long names may end in an ellipsis, never run out of the box
 if(g.right>bo.r+0.5&&!clip)out.push('glyphs outside label box');
 if(g.right>bo.r+0.5&&bio.scrollWidth<=bio.clientWidth+0.5)out.push('label not clipped');
 if(Math.min(g.right,bo.r)>ir.l+0.5&&g.left<ir.r)out.push('label glyphs x info symbol');
 if(ov(bo,ir))out.push('label box x info symbol');
 return {out,about:{w:Math.round(a.width),h:Math.round(a.height)},label:bio.textContent,clipped:g.right>bo.r+0.5,glyphW:Math.round(g.width),boxW:Math.round(bo.r-bo.l)}}"""
MEASURE = """()=>{const de=document.documentElement,vw=innerWidth,vh=innerHeight;
 const small=[];for(const e of document.querySelectorAll('button,input,[role=button]')){const r=e.getBoundingClientRect();
  if(r.width===0||r.height===0||e.closest('[hidden]'))continue;const cs=getComputedStyle(e);if(cs.visibility==='hidden'||cs.display==='none')continue;
  if(r.width<43.5||r.height<43.5)small.push((e.id||e.dataset.m||e.dataset.s||e.dataset.t||e.dataset.h||e.className||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height));}
 return {vh,pageH:Math.max(de.scrollHeight,document.body.scrollHeight),xover:de.scrollWidth-de.clientWidth,small}}"""
# Board: the frame is as wide as the container, the canvas fills the stage (no side bars); canvas shows the whole 11x15 map
BOARD = """()=>{const a=document.querySelector('.app').getBoundingClientRect(),w=document.getElementById('wrap'),wr=w.getBoundingClientRect(),
 s=document.getElementById('stage').getBoundingClientRect(),c=document.querySelector('#stage canvas').getBoundingClientRect(),bw=parseFloat(getComputedStyle(w).borderLeftWidth);
 return {app:a.width,wrap:wr.width,stage:s.width,stageH:s.height,canvas:c.width,canvasH:c.height,cx:c.left-s.left,cy:c.top-s.top,ratio:s.width/s.height,bw}}"""
ICONS = """()=>{const ink=(cv)=>{if(!cv)return 0;const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>40)n++;return n};
 const vis=(e)=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
 const tw=[...document.querySelectorAll('.tbtn canvas')].map(c=>({k:c.dataset.k,ink:ink(c),w:c.getBoundingClientRect().width}));
 const sh=[...document.querySelectorAll('.sb canvas')].filter(vis).map(c=>({k:c.dataset.k,ink:ink(c),w:c.getBoundingClientRect().width}));
 return {tw,sh}}"""

# Text fit: every element inside the rows under the board (and the opponent strip). Whitelist: '.nm' (enemy name in the wave row) and '.oz' (free-length order list in the opponent strip) may shorten to '...'.
FIT = """()=>{const sels=['.tools','.picks','.herobar','.next','#info','#shop','.opp'],bad=[];
 const vis=e=>{const r=e.getBoundingClientRect(),cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&!e.closest('[hidden]')};
 const nm=e=>{const c=e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className;return (e.id?'#'+e.id:'')+(c?'.'+String(c).trim().split(/\\s+/).join('.'):'')||e.tagName};
 const own=e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());
 const trect=e=>{let u=null;for(const n of e.childNodes){if(n.nodeType!==3||!n.textContent.trim())continue;const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();u=u?{left:Math.min(u.left,b.left),right:Math.max(u.right,b.right),top:Math.min(u.top,b.top),bottom:Math.max(u.bottom,b.bottom)}:{left:b.left,right:b.right,top:b.top,bottom:b.bottom}}return u};
 const inside=(a,b,t)=>a.left>=b.left-t&&a.right<=b.right+t&&a.top>=b.top-3&&a.bottom<=b.bottom+3; // vertical: glyph boxes exceed the line box by a few px
 for(const sel of sels){const root=document.querySelector(sel);if(!root||!vis(root))continue;
  const all=[root,...root.querySelectorAll('*')].filter(vis);
  for(const e of all){
   if(e.matches('.nm,.oz')||e.closest('svg')&&e.tagName!=='svg')continue;
   const cv=e.clientWidth>0&&e.clientHeight>0;
   const cs=getComputedStyle(e);
   if(cv&&(e.scrollWidth>e.clientWidth+0.5||(cs.overflowY!=='visible'&&e.scrollHeight>e.clientHeight+0.5)))bad.push('scroll '+nm(e)+' '+e.scrollWidth+'x'+e.scrollHeight+' > '+e.clientWidth+'x'+e.clientHeight);
   const box=e.closest('button')||e.closest('.opp,.nt,.tools,#info,#shop');
   if(box&&box!==e){const br=box.getBoundingClientRect(),er=own(e)?trect(e):e.getBoundingClientRect();
    if(!inside(er,br,1.5))bad.push('out '+nm(e)+' ('+Math.round(er.left-br.left)+','+Math.round(er.top-br.top)+','+Math.round(br.right-er.right)+','+Math.round(br.bottom-er.bottom)+') in '+nm(box));}
  }
  // text pieces of one button / panel must not overlap each other
  for(const box of [...root.querySelectorAll('button,.nt,.od')].filter(vis)){
   const tx=[...box.querySelectorAll('*')].filter(e=>vis(e)&&own(e)&&!e.matches('.nm')).map(e=>[nm(e),trect(e)]);
   for(let i=0;i<tx.length;i++)for(let j=i+1;j<tx.length;j++){const a=tx[i][1],b=tx[j][1];
    if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.35*Math.min(a.bottom-a.top,b.bottom-b.top))bad.push('overlap '+tx[i][0]+' / '+tx[j][0]+' in '+nm(box));}}
 }
 return [...new Set(bad)]}"""

# Rechtliches: sichtbare Texte duerfen nicht ueber den Rand ragen, Zusammenfassungen (Lizenzen) >= 44 px hoch
LEGAL_FIT = """()=>{const L=document.getElementById('legal'),r=L.getBoundingClientRect(),bad=[];
 for(const e of L.querySelectorAll('*')){const b=e.getBoundingClientRect();if(!b.width||!b.height)continue;
  if(b.right>innerWidth+0.5||b.left<-0.5)bad.push('x '+(e.className||e.tagName)+' '+Math.round(b.left)+'..'+Math.round(b.right));}
 const sums=[...L.querySelectorAll('summary')].filter(e=>e.getBoundingClientRect().height>0).map(e=>e.getBoundingClientRect().height).filter(h=>h<43.5);
 const body=document.getElementById('legalBody');
 return {bad:bad.slice(0,6),sums:sums.length,full:r.width===innerWidth&&r.height===innerHeight,bodyScroll:body.scrollHeight>body.clientHeight,xover:document.documentElement.scrollWidth-document.documentElement.clientWidth,pageH:document.documentElement.scrollHeight,vh:innerHeight}}"""

def legal_flow(tag, pg, via, shots):
    """Rechtliches oeffnen (via 'menu' oder 'game'), alle Seiten durchgehen, zurueck."""
    click(pg, '[data-m=legal]' if via == 'menu' else '#about'); pg.wait_for_timeout(250)
    check(f'{tag} Rechtliches ({via}): Overlay offen, Index mit 4 Eintraegen', pg.evaluate("!document.getElementById('legal').hidden&&document.querySelectorAll('#legalBody [data-l]').length===4"))
    report(f'{tag} Rechtliches ({via}) Index', pg.evaluate(MEASURE))
    d = pg.evaluate(LEGAL_FIT); check(f'{tag} Rechtliches ({via}) Index: Vollbild, nichts ueber dem Rand', d['full'] and not d['bad'], d)
    check(f'{tag} Rechtliches ({via}): Version sichtbar', pg.evaluate("/\\d+\\.\\d+\\.\\d+/.test(document.querySelector('.lg-version').textContent)"))
    if shots: pg.screenshot(path=common.screenshot_path(f'l_legal_index_{via}_{tag}.png'))
    for page in ('imprint', 'privacy', 'terms', 'licenses'):
        click(pg, f'#legalBody [data-l={page}]'); pg.wait_for_timeout(250 if page != 'licenses' else 600)
        report(f'{tag} Rechtliches {page}', pg.evaluate(MEASURE))
        d = pg.evaluate(LEGAL_FIT)
        check(f'{tag} Rechtliches {page}: kein Querscroll, nichts ueber dem Rand, Seite nicht gescrollt', not d['bad'] and d['xover'] == 0 and d['pageH'] <= d['vh'], d)
        if page == 'privacy': check(f'{tag} Datenschutz: Overlay scrollt (langer Text)', d['bodyScroll'], d)
        if page == 'licenses':
            check(f'{tag} Lizenzen: Eintraege vorhanden, Zusammenfassungen >= 44 px', pg.evaluate("document.querySelectorAll('.lg-lic').length>=10") and d['sums'] == 0, d)
            pg.evaluate("document.querySelector('.lg-lic summary').click()"); pg.wait_for_timeout(150)
            d = pg.evaluate(LEGAL_FIT); check(f'{tag} Lizenzen offen: nichts ueber dem Rand', not d['bad'] and d['xover'] == 0, d)
        if shots and page in ('imprint', 'privacy', 'licenses'): pg.screenshot(path=common.screenshot_path(f'l_legal_{page}_{tag}.png'))
        click(pg, '#legalBack'); pg.wait_for_timeout(150)
        check(f'{tag} Rechtliches {page}: Zurueck fuehrt zum Index', pg.evaluate("document.getElementById('legalTitle').textContent")  in ('Rechtliches', 'Legal'))
    click(pg, '#legalBack'); pg.wait_for_timeout(200)
    check(f'{tag} Rechtliches ({via}): Zurueck vom Index schliesst', pg.evaluate("document.getElementById('legal').hidden"))

def fit(name, pg):
    bad = pg.evaluate(FIT)
    check(f'{name}: Texte passen in ihre Knoepfe/Felder (kein Ueberlauf, keine Ueberlappung)', not bad, bad[:6])

def report(name, m):
    scrolls = m['pageH'] - m['vh']
    check(f'{name}: Seite hoechstens Viewporthoehe (kein vertikales Scrollen)', scrolls <= 0, scrolls)
    print(f"INFO {name}: Seitenhoehe {m['pageH']} / Viewport {m['vh']} (Scroll {scrolls} px), horizontal {m['xover']}, Ziele <44: {len(m['small'])} {m['small'][:12]}")
    check(f'{name}: kein horizontales Scrollen', m['xover'] == 0, m['xover'])
    check(f'{name}: Touch-Ziele >= 44 px', not m['small'], m['small'][:12])

def board(name, pg):
    pg.wait_for_timeout(500)  # canvas follows the stage size asynchronously
    d = pg.evaluate(BOARD)
    print('INFO', name, d)
    check(f'{name}: Brettrahmen so breit wie der Container (keine seitlichen Balken)', abs(d['wrap'] - d['app']) <= 1.5, f"{d['wrap']:.1f} / {d['app']:.1f}")
    check(f'{name}: Canvas fuellt die Brettbreite', abs(d['canvas'] - d['stage']) <= 1.5 and abs(d['cx']) <= 1.5, f"{d['canvas']:.1f} / {d['stage']:.1f}, Versatz {d['cx']:.1f}")
    check(f'{name}: ganze 11x15-Karte, nichts angeschnitten', abs(d['canvasH'] - d['stageH']) <= 1.5 and abs(d['cy']) <= 1.5 and abs(d['ratio'] - 11 / 15) < 0.01, f"{d['canvasH']:.1f} / {d['stageH']:.1f}")

def tap_speed(pg):
    """DOM-Klick: genau ein Tempo-Schritt, auch wenn der Rechner lahmt (kein Klick-Retry)."""
    pg.evaluate("document.getElementById('speed').click()"); pg.wait_for_timeout(80)

def shop_open(pg): return pg.evaluate("document.getElementById('shop').classList.contains('open')")

def set_shop(pg, want):
    """Shop-Auszug per DOM-Klick auf den Knopf oeffnen/schliessen (robust gegen langsame Rechner)."""
    for _ in range(5):
        if shop_open(pg) == want: break
        pg.evaluate("document.getElementById('shopBtn').click()"); pg.wait_for_timeout(250)
    pg.wait_for_timeout(250)

def chevrons(pg): return pg.evaluate("document.querySelectorAll('#speed svg .chev').length")

with sync_playwright() as p:
    b = p.chromium.launch(args=common.LAUNCH_ARGS)
    for (w, h) in ([] if os.environ.get('BAR_ONLY') else VIEWPORTS):  # BAR_ONLY=1: icon bar sweep only
        tag = f'{w}x{h}'
        ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=float(os.environ.get('DSF', '1')), has_touch=True, locale='de-DE')
        pg = ctx.new_page(); errs = []; common.watch_errors(pg, errs)
        common.open_game(pg, seed=5, biome='sand', wave=0); pg.wait_for_timeout(400)
        report(f'{tag} Menue', pg.evaluate(MEASURE))
        pg.screenshot(path=common.screenshot_path(f'l_menu_{tag}.png'))
        legal_flow(tag, pg, 'menu', True)
        check(f'{tag}: nach Rechtliches wieder das Startmenue', pg.evaluate("!document.getElementById('menu').hidden"))
        click(pg, '[data-act=solo]'); pg.wait_for_timeout(300)
        report(f'{tag} Heldenauswahl', pg.evaluate(MEASURE))
        pg.screenshot(path=common.screenshot_path(f'l_pick1_{tag}.png'))
        click(pg, '.hc[data-h=koch]'); pg.wait_for_timeout(400)
        report(f'{tag} Einzelspieler', pg.evaluate(MEASURE))
        fit(f'{tag} Einzelspieler', pg)
        ab = pg.evaluate("(()=>{const r=document.getElementById('about').getBoundingClientRect();return {w:r.width,h:r.height}})()")
        check(f'{tag}: Info-Knopf in der Icon-Leiste >= 44 px hoch', ab['h'] >= 43.5 and ab['w'] >= 43.5, ab)
        legal_flow(tag, pg, 'game', False)
        pg.screenshot(path=common.screenshot_path(f'l_single_{tag}.png'), full_page=True)
        # worst-case texts: longest hero/skill names, max level, points and cooldown, 2-digit cost, 2-digit wave with countdown and flyers
        pg.evaluate("""()=>{const set=(s,v)=>{const e=document.querySelector(s);if(e)e.textContent=v};
          set('#hName','Zauberer');set('#hLvl','Lv 10/10');const sp=document.getElementById('hSp');sp.hidden=false;sp.textContent='+9';
          set('#shock .an','Pfefferwolke');set('#shock .as','12 s');set('#fire .an','Speerhagel');set('#fire .as','F2');
          document.querySelectorAll('.tbtn .c span').forEach(e=>e.textContent='99');
          set('#nextK','Nächste Welle 30');set('#nextT','Meereskönig Salzbart');set('#nextN','30×');set('#nextS','30 Gegner · fliegt');
          set('#go .gl','Welle 30');set('#go .gc','in 30 s');set('.bio','Wassergebiet')}""")
        fit(f'{tag} Einzelspieler Extremtexte', pg)
        pg.evaluate("window.__irr.ctrl.run(s=>{s.gold=500})"); pg.evaluate("window.__irr.ctrl.select({kind:'hero'})"); pg.wait_for_timeout(300)
        report(f'{tag} Helden-Karte', pg.evaluate(MEASURE)); fit(f'{tag} Helden-Karte', pg)
        pg.screenshot(path=common.screenshot_path(f'l_hero_{tag}.png'))
        pg.evaluate("window.__irr.ctrl.select(null)")
        board(f'{tag} Einzelspieler', pg)
        ic = pg.evaluate(ICONS)
        check(f'{tag}: Turmknoepfe zeigen je ein Symbol (>= 28 px)', len(ic['tw']) == 4 and all(x['ink'] > 200 and x['w'] >= 28 for x in ic['tw']), ic['tw'])
        # speed: one, two, three arrows
        seen = [chevrons(pg)]
        for _ in range(3): tap_speed(pg); seen.append(chevrons(pg))
        check(f'{tag}: Tempo-Knopf zeigt 1/2/3 Pfeile und wieder 1', seen == [1, 2, 3, 1], seen)
        tap_speed(pg)
        check(f'{tag}: Tempo-Aria-Label folgt dem Zustand', pg.evaluate("document.getElementById('speed').getAttribute('aria-label')") == 'Tempo 2x', pg.evaluate("document.getElementById('speed').getAttribute('aria-label')"))
        tap_speed(pg); tap_speed(pg)
        # selection sheet: covers rows under the board, leaves the wave button free
        pg.evaluate("window.__irr.ctrl.run(s=>{s.gold=500})")
        pg.evaluate("window.__irr.ctrl.setBuildKind('bogen')"); pg.evaluate("window.__irr.ctrl.tap(3,3)"); pg.evaluate("window.__irr.ctrl.tap(3,3)"); pg.wait_for_timeout(300)
        d = pg.evaluate("()=>{const i=document.getElementById('info'),g=document.getElementById('go').getBoundingClientRect(),r=i.getBoundingClientRect(),b=document.getElementById('wrap').getBoundingClientRect();return {vis:!i.hidden,top:r.top,bottom:r.bottom,goTop:g.top,boardBottom:b.bottom,left:r.left,right:r.right,vw:innerWidth}}")
        # the sheet replaces the icon bar (<= 56 px above the board edge) and ends above the wave row
        check(f'{tag}: Auswahl-Karte unter dem Brett, Wellenknopf frei', d['vis'] and d['top'] >= d['boardBottom'] - 70 and d['bottom'] <= d['goTop'] + 1 and d['left'] >= 0 and d['right'] <= d['vw'], d)
        report(f'{tag} Auswahl-Karte', pg.evaluate(MEASURE)); fit(f'{tag} Auswahl-Karte', pg)
        pg.screenshot(path=common.screenshot_path(f'l_sel_{tag}.png'))
        pg.evaluate("window.__irr.ctrl.select(null)")
        # countdown (page without ?wave=0): button shows "in N s", Welle-Knopf bleibt
        pc = ctx.new_page(); common.watch_errors(pc, errs)
        common.open_game(pc, seed=5, biome='sand', hero='koch', wave=30); pc.wait_for_timeout(1300)
        gc = pc.evaluate("document.querySelector('#go .gc').textContent")
        check(f'{tag}: Countdown "in N s" auf dem Wellenknopf', re.fullmatch(r'in \d+ s', gc) is not None and not pc.evaluate("document.getElementById('go').disabled"), gc)
        report(f'{tag} Countdown', pc.evaluate(MEASURE)); fit(f'{tag} Countdown', pc)
        pc.screenshot(path=common.screenshot_path(f'l_count_{tag}.png'))
        pc.close()
        # Mehrspieler: zwei Seiten
        pg2 = ctx.new_page(); common.watch_errors(pg2, errs); common.open_game(pg2, net='mock', wave=0)
        common.open_game(pg, net='mock', wave=0)
        click(pg, '[data-mode=duel]'); click(pg, 'form[data-form=create] button.phl-big')
        pg.wait_for_function("document.getElementById('codeShown').textContent.length===4")
        report(f'{tag} Warteraum', pg.evaluate(MEASURE))
        code = pg.evaluate("document.getElementById('codeShown').textContent")
        click(pg2, '[data-mode=duel]'); pg2.fill('#mjoinCode', code); click(pg2, 'form[data-form=code] button')
        for q in (pg, pg2): q.wait_for_function("!document.getElementById('pick').hidden", timeout=15000)
        pg.wait_for_timeout(800)
        report(f'{tag} Mehrspieler Heldenauswahl', pg.evaluate(MEASURE)); pg.screenshot(path=common.screenshot_path(f'l_pick_{tag}.png'), full_page=True)
        click(pg, '.hc[data-h=koch]'); click(pg2, '.hc[data-h=ritter]')
        pg.wait_for_function("!document.getElementById('shop').hidden"); pg.wait_for_timeout(500)
        report(f'{tag} Mehrspieler', pg.evaluate(MEASURE)); fit(f'{tag} Mehrspieler', pg)
        board(f'{tag} Mehrspieler', pg)
        pg.screenshot(path=common.screenshot_path(f'l_multi_{tag}.png'), full_page=True)
        check(f'{tag}: Shop zu, Auszug-Knopf sichtbar', pg.evaluate("!document.getElementById('shop').classList.contains('open')&&getComputedStyle(document.getElementById('shop')).display==='none'&&!document.getElementById('shopBtn').hidden"))
        set_shop(pg, True)
        d = pg.evaluate("()=>{const r=document.getElementById('shop').getBoundingClientRect();return {top:r.top,bottom:r.bottom,vh:innerHeight,page:document.documentElement.scrollHeight}}")
        check(f'{tag}: Shop-Auszug ueber unterer Haelfte, Seite unveraendert', d['bottom'] <= d['vh'] + 1 and d['top'] >= d['vh'] * 0.35 and d['page'] <= d['vh'], d)
        ic = pg.evaluate(ICONS)
        check(f'{tag}: Creep-Symbole im Shop >= 44 px', len(ic['sh']) == 7 and all(x['ink'] > 200 and x['w'] >= 44 for x in ic['sh']), ic['sh'])
        smalltxt = pg.evaluate("()=>[...document.querySelectorAll('.sb .sn,.sb .sc,.sb .sl')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<12).length")
        check(f'{tag}: Shop-Beschriftung >= 12 px', smalltxt == 0, smalltxt)
        report(f'{tag} Shop-Auszug', pg.evaluate(MEASURE)); fit(f'{tag} Shop-Auszug', pg)
        pg.screenshot(path=common.screenshot_path(f'l_shop_{tag}.png'))
        pg.mouse.click(w // 2, 40)
        try: pg.wait_for_function("!document.getElementById('shop').classList.contains('open')", timeout=8000)
        except Exception: pass
        check(f'{tag}: Tippen ausserhalb schliesst', not shop_open(pg))
        set_shop(pg, True); pg.evaluate("document.getElementById('shopClose').click()"); pg.wait_for_timeout(800)
        check(f'{tag}: Schliessen-Knopf', not shop_open(pg))
        # opponent strip and ready button with worst-case texts, then the real "ready" state
        pg.evaluate("""()=>{const set=(s,v)=>{document.querySelector(s).textContent=v};
          set('#oppHero','Amazone Lv 12');set('#oppSt','wählt Held');set('#oppLives','20');set('#oppCode','Code ABCD');set('#oppSend','2 Creeps gekauft: 2× Schiffbrüchiger');
          set('#go .gl','Welle 30');set('#go .gc','in 30 s');set('#nextT','Meereskönig Salzbart');set('#nextN','30×')}""")
        fit(f'{tag} Mehrspieler Extremtexte', pg)
        pg.evaluate("document.getElementById('go').click()"); pg.wait_for_timeout(600)
        fit(f'{tag} Mehrspieler wartet', pg)
        pg.screenshot(path=common.screenshot_path(f'l_wait_{tag}.png'))
        check(f'{tag}: ohne Seiten-/Konsolenfehler', not errs, errs[:3])
        ctx.close()
        # English texts (longest skill/hero/enemy names), single player incl. countdown
        ce = b.new_context(viewport={'width': w, 'height': h}, has_touch=True, locale='en-US')
        pe = ce.new_page(); common.watch_errors(pe, errs); common.open_game(pe, seed=5, biome='wasser', hero='koch', wave=30); pe.wait_for_timeout(1300)
        check(f'{tag}: EN Oberflaeche', pe.evaluate("document.documentElement.lang") == 'en')
        report(f'{tag} EN Einzelspieler', pe.evaluate(MEASURE)); fit(f'{tag} EN Einzelspieler', pe)
        pe.evaluate("""()=>{const set=(s,v)=>{document.querySelector(s).textContent=v};
          set('#hName','Wizard');set('#hLvl','Lv 10/10');const sp=document.getElementById('hSp');sp.hidden=false;sp.textContent='+9';
          set('#shock .an','Spear volley');set('#shock .as','12 s');set('#fire .an','Hunt frenzy');set('#fire .as','F2');
          set('#nextK','Next wave 30');set('#nextT','Ice King Coldheart');set('#nextN','30×');set('#nextS','30 enemies · flies');
          set('#go .gl','Wave 30');set('#go .gc','in 30 s');set('.bio','Autumn')}""")
        fit(f'{tag} EN Extremtexte', pe)
        legal_flow(tag + ' EN', pe, 'game', w == 360 and h == 740)
        pe.screenshot(path=common.screenshot_path(f'l_en_{tag}.png'))
        ce.close()
    # Icon bar: no overlap between siblings, all five areas, DE and EN, narrowest viewports included
    for (w, h) in BAR_VIEWPORTS:
        for lang, loc in (('de', 'de-DE'), ('en', 'en-US')):
            cb = b.new_context(viewport={'width': w, 'height': h}, has_touch=True, locale=loc)
            for biome in BIOMES:
                pb = cb.new_page(); common.open_game(pb, seed=5, biome=biome, hero='koch', wave=0); pb.wait_for_timeout(350)
                d = pb.evaluate(BAR)
                check(f'{w}x{h} {lang} {biome}: Icon-Leiste ohne Ueberlappung, Info >= 44 px', not d['out'] and d['about']['w'] >= 43.5 and d['about']['h'] >= 43.5, d)
                pb.close()
            cb.close()
    b.close()
print('FEHLER', check.fails)
sys.exit(1 if check.fails else 0)
