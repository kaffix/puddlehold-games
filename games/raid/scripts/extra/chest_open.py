#!/usr/bin/env python3
"""Draws the opened (looted) treasure chest in HerpDerp style to match the closed `chest` sprite:
iso box with iron bands, gold lock plate and the lid swung back. Output: chest_open.png (2x pixels)
and its entry in manifest.json. Run, then `python3 scripts/build-atlas.py`."""
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageChops

HERE = Path(__file__).resolve().parent
INK = (18, 11, 5, 255)
WOOD_L = (206, 112, 28, 255)
WOOD = (172, 84, 14, 255)
WOOD_D = (126, 58, 8, 255)
WOOD_DD = (84, 36, 4, 255)
INSIDE = (66, 30, 6, 255)
FLOOR = (38, 16, 2, 255)
STEEL_L = (156, 158, 150, 255)
STEEL = (112, 114, 108, 255)
STEEL_D = (64, 64, 62, 255)
GOLD = (255, 210, 64, 255)
GOLD_D = (196, 130, 30, 255)

X, Y, Z = 36, 22, 24          # box size in 2x pixels along the iso axes and height
OPEN = math.radians(18)       # lid tilt back from vertical
W, H = 96, 104
OX, OY = 40, 62               # screen position of the box's back corner on the ground (margin: offset() wraps)


def P(x, y, z):
    return (OX + (x - y), OY + (x + y) / 2 - z)


def quad(d, pts, fill):
    d.polygon([P(*p) for p in pts], fill=fill)


def line(d, a, b, fill, w=2):
    d.line([P(*a), P(*b)], fill=fill, width=w)


def main():
    img = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(img)
    s, c = math.sin(OPEN), math.cos(OPEN)
    L = Y + 2

    def lid(x, t):
        return (x, -t * s, Z + t * c)

    # Lid, inner side towards the viewer.
    d.polygon([P(*lid(0, 0)), P(*lid(X, 0)), P(*lid(X, L)), P(*lid(0, L))], fill=WOOD_D)
    for t in range(6, L, 6):
        line(d, lid(1, t), lid(X - 1, t), WOOD_DD, 1)
    for bx in (5, X - 7):
        d.polygon([P(*lid(bx, 0)), P(*lid(bx + 3, 0)), P(*lid(bx + 3, L)), P(*lid(bx, L))], fill=STEEL_D)
    line(d, lid(0, L), lid(X, L), STEEL, 3)  # rim of the domed lid

    # Opening: rim, inner walls and floor.
    quad(d, [(0, 0, Z), (X, 0, Z), (X, Y, Z), (0, Y, Z)], INSIDE)
    floor = Image.new("L", (W, H))
    ImageDraw.Draw(floor).polygon([P(2, 2, Z - 14), P(X - 2, 2, Z - 14), P(X - 2, Y - 2, Z - 14), P(2, Y - 2, Z - 14)], fill=255)
    hole = Image.new("L", (W, H))
    ImageDraw.Draw(hole).polygon([P(2, 2, Z), P(X - 2, 2, Z), P(X - 2, Y - 2, Z), P(2, Y - 2, Z)], fill=255)
    img.paste(FLOOR, (0, 0), ImageChops.multiply(floor, hole))
    # A few coins left behind.
    for (gx, gy) in ((12, 12), (16, 14), (22, 11), (14, 9)):
        sx, sy = P(gx, gy, Z - 13)
        d.rectangle([sx - 2, sy - 1, sx + 1, sy], fill=GOLD)
        d.point((sx - 2, sy), fill=GOLD_D)

    # Front-left face (long side).
    quad(d, [(0, Y, 0), (X, Y, 0), (X, Y, Z), (0, Y, Z)], WOOD)
    for z in range(6, Z, 6):
        line(d, (1, Y, z), (X - 1, Y, z), WOOD_D, 1)
        line(d, (1, Y, z + 1), (X - 1, Y, z + 1), WOOD_L, 1)
    # Front-right face (short side), in shade.
    quad(d, [(X, Y, 0), (X, 0, 0), (X, 0, Z), (X, Y, Z)], WOOD_D)
    for z in range(6, Z, 6):
        line(d, (X, Y - 1, z), (X, 1, z), WOOD_DD, 1)

    # Iron: corner posts, bands, rim and foot.
    for bx in (5, X - 8):
        quad(d, [(bx, Y, 0), (bx + 3, Y, 0), (bx + 3, Y, Z), (bx, Y, Z)], STEEL)
    quad(d, [(X - 1, Y, 0), (X, Y, 0), (X, Y, Z), (X - 1, Y, Z)], STEEL_L)
    for by in (4,):
        quad(d, [(X, by + 3, 0), (X, by, 0), (X, by, Z), (X, by + 3, Z)], STEEL_D)
    quad(d, [(0, Y, Z - 3), (X, Y, Z - 3), (X, Y, Z), (0, Y, Z)], STEEL)
    quad(d, [(X, Y, Z - 3), (X, 0, Z - 3), (X, 0, Z), (X, Y, Z)], STEEL_D)
    quad(d, [(0, Y, 0), (X, Y, 0), (X, Y, 3), (0, Y, 3)], STEEL_D)
    quad(d, [(X, Y, 0), (X, 0, 0), (X, 0, 3), (X, Y, 3)], STEEL_D)
    line(d, (0, Y, Z), (X, Y, Z), STEEL_L, 1)
    line(d, (X, Y, Z), (X, 0, Z), STEEL_L, 1)

    # Gold lock plate, hasp hanging open.
    cx = X / 2
    quad(d, [(cx - 4, Y, Z - 13), (cx + 4, Y, Z - 13), (cx + 4, Y, Z - 2), (cx - 4, Y, Z - 2)], GOLD)
    quad(d, [(cx - 4, Y, Z - 13), (cx + 4, Y, Z - 13), (cx + 4, Y, Z - 11), (cx - 4, Y, Z - 11)], GOLD_D)
    kx, ky = P(cx, Y, Z - 7)
    d.rectangle([kx - 1, ky - 2, kx, ky + 1], fill=INK)

    # 2 px ink outline around the silhouette, like the closed chest.
    a = img.getchannel("A").point(lambda v: 255 if v > 0 else 0)
    grown = a
    for _ in range(2):
        g = Image.new("L", (W, H))
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, 1), (-1, 1), (1, -1)):
            g = ImageChops.lighter(g, ImageChops.offset(grown, dx, dy))
        grown = g
    out = Image.new("RGBA", (W, H))
    out.paste(INK, (0, 0), grown)
    out.alpha_composite(img)
    # Ink lines along the box edges keep the faces readable.
    e = ImageDraw.Draw(out)
    for a_, b_ in (((0, Y, 0), (0, Y, Z)), ((X, Y, 0), (X, Y, Z)), ((X, 0, 0), (X, 0, Z))):
        line(e, a_, b_, INK, 1)

    bbox = out.getbbox()
    out = out.crop(bbox)
    ax, ay = P(X / 2, Y / 2, 0)
    out.save(HERE / "chest_open.png")
    man = json.loads((HERE / "manifest.json").read_text())
    man["chest_open"] = {"w": out.width, "h": out.height, "ax": round(ax - bbox[0]), "ay": round(ay - bbox[1]), "left": False, "ss": 2}
    (HERE / "manifest.json").write_text(json.dumps(man, indent=2) + "\n")
    print(man["chest_open"])


if __name__ == "__main__":
    main()
