# Draws the flat HerpDerp panel 9-slice: plain brown, ink outline, gold corner ornaments only.
# Usage: python3 draw-panel.py out.png [fill] [size] [ornament]
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]; fill = sys.argv[2] if len(sys.argv) > 2 else '#6e3f1c'
S = int(sys.argv[3]) if len(sys.argv) > 3 else 96; orn = (sys.argv[4] if len(sys.argv) > 4 else 'rosette')
INK = '#2b1a0e'; GOLD = '#ffd43a'; GOLD2 = '#e0a21c'; LIGHT = '#8f5a2c'
sc = 4
im = Image.new('RGBA', (S * sc, S * sc), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
R = 14 * sc; B = 3 * sc
d.rounded_rectangle([0, 0, S * sc - 1, S * sc - 1], radius=R, fill=INK)
d.rounded_rectangle([B, B, S * sc - 1 - B, S * sc - 1 - B], radius=R - B, fill=fill)
# soft top highlight line so the panel still reads as a solid slab
d.rounded_rectangle([B, B, S * sc - 1 - B, B + 2 * sc], radius=sc, fill=LIGHT)
def rosette(cx, cy, dx, dy):
    # a gold rosette hugging the corner plus two leaf dots along both edges
    r = 7 * sc
    d.ellipse([cx - r - 2 * sc, cy - r - 2 * sc, cx + r + 2 * sc, cy + r + 2 * sc], fill=INK)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GOLD)
    d.ellipse([cx - r + 2 * sc, cy - r + 2 * sc, cx + r - 2 * sc, cy + r - 2 * sc], fill=GOLD2)
    d.ellipse([cx - 2 * sc, cy - 2 * sc, cx + 2 * sc, cy + 2 * sc], fill=INK)
    for k in (1, 2):
        for (px, py) in ((cx + dx * (r + 2 * sc + k * 6 * sc), cy), (cx, cy + dy * (r + 2 * sc + k * 6 * sc))):
            rr = (3 - k) * sc + sc // 2
            d.ellipse([px - rr - sc, py - rr - sc, px + rr + sc, py + rr + sc], fill=INK)
            d.ellipse([px - rr, py - rr, px + rr, py + rr], fill=GOLD if k == 1 else GOLD2)
o = 12 * sc
rosette(o, o, 1, 1); rosette(S * sc - o, o, -1, 1); rosette(o, S * sc - o, 1, -1); rosette(S * sc - o, S * sc - o, -1, -1)
im = im.resize((S, S), Image.LANCZOS)
im.save(out); print(out, im.size)
