#!/usr/bin/env python3
"""Small HerpDerp-style UI icons for the lobby (ink outline, light from the top left, 1x art grid,
doubled with nearest neighbour). They replace the emoji the lobby used as icons.

    python3 lobby/make-icons.py        # writes lobby/ico_<name>.png next to panel.png

Reuses the Art helpers of games/siege/scripts/pixel-sprites.py (same file in every game; not changed here).
"""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'games', 'siege', 'scripts', 'pixel-sprites.py')
spec = importlib.util.spec_from_file_location('pixel_sprites', SRC)
ps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ps)
Art = ps.Art

PAL = {
    'W': (252, 246, 228), 'w': (206, 194, 168), 'K': (58, 46, 58),
    'R': (200, 56, 48), 'r': (244, 118, 96), 'q': (140, 34, 34),
    'Y': (232, 178, 50), 'y': (166, 108, 24), 'j': (255, 228, 128),
    'S': (150, 158, 172), 's': (214, 220, 232), 't': (96, 102, 120),
    'P': (242, 192, 142), 'p': (200, 140, 100),
    'B': (96, 146, 214), 'b': (52, 92, 160),
    'N': (120, 78, 40), 'n': (84, 52, 24),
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


ICONS = {
    # reroll the room name
    'dice': grid([
        "WWWWWWWWW",
        "WKKWWWKKw",
        "WKKWWWKKw",
        "WWWWKWWWw",
        "WWWKKKWWw",
        "WWWWKWWWw",
        "WKKWWWKKw",
        "WKKWWWKKw",
        "wwwwwwwww",
    ]),
    # players per mode
    'user': grid([
        "...PPPP...",
        "..PPPPPp..",
        "..PKPPKp..",
        "..PPPPPp..",
        "...PPPp...",
        "..BBBBBb..",
        ".BBBBBBBb.",
        ".BBBBBBBb.",
        ".bbbbbbbb.",
    ]),
    # password-protected room
    'lock': grid([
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
    ]),
    # report a chat line
    'flag': grid([
        "NRRRRRr",
        "NRrRRRr",
        "NRRRRRq",
        "NRRRRq.",
        "NRRRq..",
        "N......",
        "N......",
        "N......",
        "n......",
    ]),
    # music toggle (a beamed pair of eighth notes)
    'note': grid([
        "....jjjjjjj",
        "....YYYYYYy",
        "....YyyyyYy",
        "....Yy..Yy.",
        "....Yy..Yy.",
        "..YYYy.YYYy",
        ".YYYYy.YYYy",
        "..YYy...Yyy",
    ]),
}


def main():
    for name, a in ICONS.items():
        pad = Art(a.w + 2, a.h + 2)  # room for the outline on the grid edge
        pad.im.paste(a.im, (1, 1))
        pad.outline(diag=True)
        big = pad.im.resize((pad.w * ps.SS, pad.h * ps.SS), ps.Image.NEAREST)
        big.save(os.path.join(HERE, f'ico_{name}.png'))
        print(f'ico_{name}.png {pad.w}x{pad.h} (css px)')


if __name__ == '__main__':
    main()
