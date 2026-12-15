#!/usr/bin/env python3
"""Pixel icons for the HUD system buttons (chat, music, sound, menu), HerpDerp style like
lobby/ico_*.png: ink outline, light from the top left, 1x art grid doubled with nearest neighbour.
They replace the code-drawn SVGs of menu.js (owner rule: only sprites, nothing drawn by code).

    python3 hud/make-icons.py        # writes hud/ico_<name>.png next to menu.css

Reuses the palette and grid helper of lobby/make-icons.py and the Art class of
games/siege/scripts/pixel-sprites.py (neither is changed here).
"""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('lobby_icons', os.path.join(HERE, '..', 'lobby', 'make-icons.py'))
li = importlib.util.module_from_spec(spec)
spec.loader.exec_module(li)
ps, grid, PAL = li.ps, li.grid, li.PAL
Art = ps.Art

# Light parchment (W/w) reads well on the orange button and on the dimmed brown "off" button.
CHAT = [
    "WWWWWWWWWW",
    "WWWWWWWWWw",
    "WWKWWKWWKw",
    "WWWWWWWWWw",
    "WWWWWWWWWw",
    "wwwwwwwwww",
    "WWw.......",
    "Ww........",
]
MUSIC = [
    "....WWWWWWW",
    "....WWWWWWw",
    "....WwwwwWw",
    "....Ww..Ww.",
    "....Ww..Ww.",
    "..WWWw.WWWw",
    ".WWWWw.WWWw",
    "..WWw...Www",
]
SOUND = [
    "....W......",
    "...WW...W..",
    "WWWWW....W.",
    "WWWWW..W.W.",
    "WWWWW..W.W.",
    "WWWWW....W.",
    "...WW...W..",
    "....w......",
]
# muted: the speaker keeps its shape, the waves turn into a red cross
SOUND_OFF = [
    "....W......",
    "...WW......",
    "WWWWW.R...R",
    "WWWWW..R.R.",
    "WWWWW...R..",
    "WWWWW..R.R.",
    "...WW.R...R",
    "....w......",
]
MENU = [
    "WWWWWWWWWW",
    "wwwwwwwwww",
    "..........",
    "WWWWWWWWWW",
    "wwwwwwwwww",
    "..........",
    "WWWWWWWWWW",
    "wwwwwwwwww",
]


def slash(a):
    """Red stroke from the top right to the bottom left corner (music off)."""
    n = max(a.w, a.h)
    for i in range(n):
        x = round((a.w - 1) * (1 - i / (n - 1)))
        y = round((a.h - 1) * i / (n - 1))
        a.set(x, y, PAL['R'])
        a.set(x - 1, y, PAL['R'])


def with_slash(rows):
    a = grid(rows)
    slash(a)
    return a


ICONS = {
    'chat': grid(CHAT),
    'music': grid(MUSIC),
    'music_off': with_slash(MUSIC),
    'sound': grid(SOUND),
    'sound_off': grid(SOUND_OFF),
    'menu': grid(MENU),
}


def main():
    for name, a in ICONS.items():
        pad = Art(a.w + 2, a.h + 2)  # room for the outline on the grid edge
        pad.im.paste(a.im, (1, 1))
        pad.outline(diag=True)
        big = pad.im.resize((pad.w * ps.SS, pad.h * ps.SS), ps.Image.NEAREST)
        big.save(os.path.join(HERE, f'ico_{name}.png'))
        print(f'ico_{name}.png {pad.w * ps.SS}x{pad.h * ps.SS} px')


if __name__ == '__main__':
    main()
