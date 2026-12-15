#!/usr/bin/env python3
"""Small HerpDerp-style UI icons for Raid (ink outline, light from the top left, 1x art grid,
doubled with nearest neighbour). They replace the emoji the interface used as icons.

    python3 scripts/ui-icons.py        # writes public/assets/ui/ico_<name>.png

Reuses the Art helpers of pixel-sprites.py (same file in every Puddlehold game).
"""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pixel_sprites', os.path.join(HERE, 'pixel-sprites.py'))
ps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ps)
Art = ps.Art

OUT = os.path.join(HERE, '..', 'public', 'assets', 'ui')

PAL = {
    'Y': (232, 178, 50), 'y': (166, 108, 24), 'j': (255, 228, 128),
    'S': (150, 158, 172), 's': (214, 220, 232), 't': (96, 102, 120),
    'B': (150, 98, 48), 'b': (200, 144, 82), 'n': (98, 60, 28),
    'R': (200, 56, 48), 'r': (244, 118, 96), 'q': (130, 32, 34),
    'L': (60, 112, 204), 'l': (124, 176, 244), 'u': (36, 66, 132),
    'G': (72, 152, 62), 'g': (136, 204, 104), 'h': (40, 96, 40),
    'W': (252, 246, 228), 'w': (214, 204, 178), 'K': (58, 46, 58),
    'P': (242, 192, 142), 'p': (200, 140, 100),
    'V': (140, 80, 190), 'v': (192, 144, 242),
}


def grid(rows):
    w = len(rows[0])
    assert all(len(r) == w for r in rows), [len(r) for r in rows]
    a = Art(w, len(rows))
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c != '.':
                a.set(x, y, PAL[c])
    return a


ICONS = {}


def icon(fn):
    ICONS[fn.__name__] = fn
    return fn


@icon
def slot_head():
    return grid([
        "...ssSSSS...",
        "..sssSSSSS..",
        ".sssSSSSSSt.",
        ".ssSSSSSSSt.",
        ".sSSSSSSSSt.",
        ".SSKKKKKKSt.",
        ".SSKKKKKKSt.",
        ".SSSSSSSSSt.",
        ".SSSSSSSSSt.",
        ".SSS....SSt.",
    ])


@icon
def slot_armor():
    return grid([
        ".SSS....SSS.",
        "sSSSS..SSSSt",
        "sSSSSSSSSSSt",
        ".sSSSSSSSSt.",
        ".sSSSjjSSSt.",
        ".SSSjYYjSSt.",
        ".SSSSjjSSSt.",
        ".SSSSSSSSSt.",
        ".SSSSSSSSSt.",
        ".StttttttttS",
    ])


@icon
def slot_hands():
    return grid([
        ".bB.bB.bB...",
        ".BB.BB.BB...",
        ".BbBBbBBbB..",
        ".BbBBBBBBBB.",
        "BBBBBBBBBBB.",
        "BBBBBBBBBBt.",
        ".BBBBBBBBt..",
        "..BBBBBBt...",
        "..jjjjjjj...",
        "..jYYYYYy...",
        "..yyyyyyy...",
    ])


@icon
def slot_melee():
    a = Art(14, 14)
    a.line(12, 1, 4, 9, PAL['s'])
    a.line(13, 2, 5, 10, PAL['S'])
    a.line(11, 1, 3, 9, PAL['s'])
    a.line(12, 2, 4, 10, PAL['S'])
    a.line(1, 7, 6, 12, PAL['Y'])   # crossguard
    a.line(2, 7, 7, 12, PAL['j'])
    a.line(5, 9, 2, 12, PAL['B'])   # grip
    a.line(6, 10, 3, 13, PAL['n'])
    a.set(1, 13, PAL['Y'])
    a.set(0, 13, PAL['y'])
    return a


@icon
def slot_amulet():
    a = Art(14, 14)
    for i in range(6):
        a.set(1 + i, 0 + i, PAL['Y'])
        a.set(12 - i, 0 + i, PAL['y'])
    a.poly([(7, 5.5), (10.5, 9), (7, 13), (3.5, 9)], PAL['R'])
    a.poly([(7, 5.5), (7, 13), (3.5, 9)], PAL['r'])
    a.set(5, 8, PAL['W'])
    return a


@icon
def slot_ring():
    a = Art(12, 12)
    a.ellipse(6, 7, 5, 4.5, PAL['Y'])
    for y in range(12):
        for x in range(12):
            dx, dy = (x + 0.5 - 6) / 2.7, (y + 0.5 - 7.2) / 2.3
            if dx * dx + dy * dy < 1:
                a.px[x, y] = ps.T
    a.rect(2, 4, 4, 5, PAL['j'])
    a.rect(7, 9, 9, 10, PAL['y'])
    a.poly([(6, 0), (9, 2.5), (6, 5), (3, 2.5)], PAL['L'])
    a.poly([(6, 0), (6, 5), (3, 2.5)], PAL['l'])
    a.set(5, 1, PAL['W'])
    return a


@icon
def slot_ranged():
    a = Art(14, 14)
    pts = [(10, 0), (12, 3), (13, 7), (12, 11), (10, 13)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        a.line(x0, y0, x1, y1, PAL['B'])
        a.line(x0 - 1, y0, x1 - 1, y1, PAL['b'])
    a.line(10, 0, 10, 13, PAL['W'])
    a.line(1, 12, 11, 6, PAL['n'])
    a.poly([(0, 11), (3, 11), (2, 14), (0, 14)], PAL['R'])
    a.poly([(10, 4.5), (13, 6.5), (10, 8.5)], PAL['s'])
    return a


@icon
def slot_belt():
    return grid([
        "BBBBBBBBBBBBBB",
        "bbbbbbbbbbbbbb",
        "BBBBjjjjjBBBBB",
        "BBBBjYYYyBBBBB",
        "BBBBjYBBYyBBBB",
        "BBBBjYYYyBBBBB",
        "nnnnyyyyynnnnn",
    ])


@icon
def slot_feet():
    return grid([
        "..BBBB......",
        "..bBBB......",
        "..bBBB......",
        "..BBBB......",
        "..BBBB......",
        ".BBBBBBB....",
        ".bBBBBBBBB..",
        "bBBBBBBBBBt.",
        "nnnnnnnnnnn.",
    ])


@icon
def lock():
    return grid([
        "..SSSS..",
        ".SsSStS.",
        ".St..tS.",
        ".St..tS.",
        "jjjjjjjj",
        "jYYYYYYy",
        "jYYKKYYy",
        "jYYYKYYy",
        "jYYYYYYy",
        "yyyyyyyy",
    ])


SPEAKER = [
    "....SS....",
    "...sSS....",
    "..ssSS....",
    "sssSSS....",
    "sSSSSS....",
    "sSSSSS....",
    "sssSSS....",
    "..ssSS....",
    "...sSS....",
    "....SS....",
]


def speaker():
    a = Art(16, 10)
    a.im.paste(grid(SPEAKER).im, (0, 0))
    return a


@icon
def snd_on():
    b = speaker()
    for x, ys in ((8, (4, 5)), (10, (2, 3, 6, 7)), (12, (1, 2, 7, 8))):
        for y in ys:
            b.set(x, y, PAL['Y'])
    for y, x in ((3, 9), (6, 9), (1, 11), (8, 11)):
        b.set(x, y, PAL['y'])
    return b


@icon
def snd_off():
    b = speaker()
    for i in range(6):
        b.set(8 + i, 2 + i, PAL['R'])
        b.set(8 + i, 7 - i, PAL['R'])
    return b


@icon
def chat():
    return grid([
        "..WWWWWWWWWW..",
        ".WWWWWWWWWWwt.",
        "WWWWWWWWWWWwt.",
        "WWKWWKWWKWWwt.",
        "WWWWWWWWWWWwt.",
        "WWWWWWWWWWwwt.",
        ".WWWwwwwwwwt..",
        "..WWw.........",
        "...Ww.........",
    ])


@icon
def map():
    return grid([
        "wWWWWwWWWWwWWW",
        "WWWWWwWWWWwWWW",
        "WWqWWwWWWWwWWW",
        "WWWqWwWWWWWRWW",
        "WWWWqqWWWWRWRW",
        "WWWWWwqqWWWRWW",
        "WWWWWwWWqqWWWW",
        "WWWWWwWWWWwWWW",
        "wwwwwwwwwwwwww",
    ])


@icon
def bag():
    return grid([
        "...nnnnnn...",
        "...bBBBBB...",
        "..jjjjjjjj..",
        "..bBBBBBBt..",
        ".bBBBBBBBBt.",
        "bBBBBBBBBBBt",
        "bBBBjjjBBBBt",
        "bBBBjYBBBBBt",
        "bBBBBBBBBBBt",
        ".BBBBBBBBBt.",
        "..nnnnnnnn..",
    ])


@icon
def hand():
    return grid([
        "...P.P.P....",
        "...PpPpPP...",
        "..PPpPpPPP..",
        "..PPPPPPPP..",
        "P.PPPPPPPPp.",
        "PPPPPPPPPPp.",
        ".PPPPPPPPpp.",
        "..PPPPPPPp..",
        "...PPPPPp...",
        "....PPPpp...",
    ])


@icon
def skull():
    return grid([
        "..WWWWWWW..",
        ".WWWWWWWWw.",
        "WWWWWWWWWWw",
        "WWKKWWWKKWw",
        "WWKKWWWKKWw",
        "WWWWWKWWWWw",
        ".WWWWWWWWw.",
        "..WKWKWKWw.",
        "..wwwwwww..",
    ])


@icon
def cloud():
    return grid([
        "....WWWW......",
        "...WWWWWW.WW..",
        ".WWWWWWWWWWWW.",
        "WWWWWWWWWWWWWw",
        "WWWWWWWWWWWWWw",
        ".wwwwwwwwwwww.",
    ])


@icon
def people():
    return grid([
        "..PPP....PPP..",
        ".PPPPP..PPPPP.",
        ".PPPPP..PPPPP.",
        "..PPP....PPP..",
        ".LLLLL..GGGGG.",
        "LLLLLLL.GGGGGG",
        "LlLLLLLGgGGGGG",
        "LLLLLLLGGGGGGh",
        "LLLLLLLGGGGGGh",
        "uuu.uuu.hhh.hh",
    ])


@icon
def swords():
    a = Art(14, 14)
    for d in (0, 1):
        a.line(1 + d, 0, 11 + d, 10, PAL['s'])
        a.line(12 - d, 0, 2 - d, 10, PAL['S'])
    a.line(0, 8, 5, 13, PAL['Y'])
    a.line(13, 8, 8, 13, PAL['Y'])
    a.line(1, 8, 6, 13, PAL['j'])
    a.line(12, 8, 7, 13, PAL['y'])
    return a


@icon
def scroll():
    return grid([
        ".wWWWWWWWw.",
        "wWWWWWWWWWw",
        ".wWKKKKKWw.",
        "..WWWWWWW..",
        "..WKKKKWW..",
        "..WWWWWWW..",
        "..WKKKWWW..",
        ".wWWWWWWWw.",
        "wWWWWWWWWWw",
        ".wwwwwwwww.",
    ])


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn in ICONS.items():
        a = fn()
        pad = Art(a.w + 2, a.h + 2)  # room for the outline on the grid edge
        pad.im.paste(a.im, (1, 1))
        a = pad
        a.outline(diag=True)
        big = a.im.resize((a.w * ps.SS, a.h * ps.SS), ps.Image.NEAREST)
        big.save(os.path.join(OUT, f'ico_{name}.png'))
    print(f'{len(ICONS)} icons -> {OUT}')


if __name__ == '__main__':
    main()
