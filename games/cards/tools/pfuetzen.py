# Zeichnet die fünf Pfützen-Bilder im HerpDerp-Stil (dicke Tintenkontur, flache Farben, Glanzlicht).
# python3 tools/pfuetzen.py  ->  assets/art/pfuetze_<Farbe>.png
import math, os
from PIL import Image, ImageDraw

INK = (43, 26, 14, 255)
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'art')
W, H = 168, 112
S = 4  # Überabtastung, danach verkleinern

def blob(cx, cy, rx, ry, seed, n=48):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + 0.09 * math.sin(3 * a + seed) + 0.06 * math.sin(5 * a + seed * 2) + 0.04 * math.cos(7 * a + seed)
        pts.append(((cx + math.cos(a) * rx * r) * S, (cy + math.sin(a) * ry * r) * S))
    return pts

def puddle(name, fill, light, dark, deco, seed):
    im = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Matschrand
    d.polygon(blob(84, 64, 76, 40, seed), fill=INK)
    d.polygon(blob(84, 64, 72, 36, seed), fill=(122, 84, 46, 255))
    d.polygon(blob(84, 62, 64, 30, seed + 1), fill=INK)
    d.polygon(blob(84, 62, 60, 27, seed + 1), fill=fill)
    d.polygon(blob(84, 70, 52, 16, seed + 2), fill=dark)
    # Glanzlichter
    d.ellipse([(52 * S, 48 * S), (84 * S, 56 * S)], fill=light)
    d.ellipse([(94 * S, 52 * S), (106 * S, 56 * S)], fill=light)
    deco(d)
    im = im.resize((W, H), Image.LANCZOS)
    a = im.getchannel('A').point(lambda v: 255 if v > 110 else 0)
    im.putalpha(a)
    # a generated land (art/raw, tools/import_raw.py) wins over the drawn one
    if os.path.exists(os.path.join(os.path.dirname(__file__), '..', 'art', 'raw', f'pfuetze_{name}.png')):
        return
    im.save(os.path.join(OUT, f'pfuetze_{name}.png'))

def line(d, pts, w=4, col=INK):
    d.line([(x * S, y * S) for x, y in pts], fill=col, width=w * S, joint='curve')

def circ(d, x, y, r, fill, out=INK, ow=3):
    d.ellipse([((x - r - ow) * S, (y - r - ow) * S), ((x + r + ow) * S, (y + r + ow) * S)], fill=out)
    d.ellipse([((x - r) * S, (y - r) * S), ((x + r) * S, (y + r) * S)], fill=fill)

def deco_W(d):  # goldenes Kreuz im Wasser
    for w, c in ((14, INK), (8, (255, 212, 58, 255))):
        line(d, [(84, 22), (84, 64)], w // 2, c)
        line(d, [(72, 34), (96, 34)], w // 2, c)
    circ(d, 118, 70, 4, (255, 255, 255, 255))

def deco_T(d):  # Federkiel
    line(d, [(70, 66), (112, 14)], 4)
    d.polygon([(x * S, y * S) for x, y in [(112, 12), (124, 18), (100, 46), (92, 44)]], fill=INK)
    d.polygon([(x * S, y * S) for x, y in [(111, 17), (119, 20), (100, 41), (96, 40)]], fill=(255, 246, 220, 255))

def deco_J(d):  # Blasen und Schädel
    for x, y, r in ((62, 58, 5), (104, 64, 4), (116, 54, 3)):
        circ(d, x, y, r, (150, 190, 70, 255), ow=2)
    circ(d, 84, 46, 10, (240, 232, 210, 255))
    d.ellipse([(79 * S, 43 * S), (83 * S, 48 * S)], fill=INK)
    d.ellipse([(86 * S, 43 * S), (90 * S, 48 * S)], fill=INK)

def deco_B(d):  # Schaumkrone und Krug
    for x, y, r in ((50, 52, 7), (62, 46, 8), (76, 50, 7), (110, 50, 6), (98, 46, 7)):
        circ(d, x, y, r, (255, 250, 236, 255), ow=2)
    d.rectangle([(78 * S, 18 * S), (96 * S, 44 * S)], fill=INK)
    d.rectangle([(81 * S, 21 * S), (93 * S, 41 * S)], fill=(240, 170, 40, 255))
    d.rectangle([(78 * S, 14 * S), (96 * S, 22 * S)], fill=INK)
    d.rectangle([(81 * S, 16 * S), (93 * S, 21 * S)], fill=(255, 250, 236, 255))
    line(d, [(96, 24), (104, 26), (104, 36), (96, 38)], 3)

def deco_M(d):  # Schilf und Seerose
    for x, h in ((40, 30), (48, 40), (124, 34)):
        line(d, [(x, 64), (x + 2, 64 - h)], 5)
        line(d, [(x, 64), (x + 2, 64 - h)], 2, (90, 150, 60, 255))
        circ(d, x + 2, 64 - h, 3, (122, 74, 34, 255), ow=2)
    circ(d, 92, 62, 9, (120, 190, 80, 255))
    circ(d, 92, 60, 3, (255, 140, 180, 255), ow=2)

puddle('W', (150, 210, 255, 255), (230, 248, 255, 255), (110, 175, 235, 255), deco_W, 1.0)
puddle('T', (40, 52, 120, 255), (120, 140, 230, 255), (24, 30, 80, 255), deco_T, 2.0)
puddle('J', (92, 96, 40, 255), (150, 160, 70, 255), (62, 60, 26, 255), deco_J, 3.0)
puddle('B', (226, 150, 34, 255), (255, 214, 110, 255), (176, 100, 18, 255), deco_B, 4.0)
puddle('M', (60, 110, 60, 255), (130, 180, 110, 255), (36, 76, 40, 255), deco_M, 5.0)
print('ok')
