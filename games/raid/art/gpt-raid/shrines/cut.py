#!/usr/bin/env python3
"""Cuts the ChatGPT shrine sheets (raw/) into one PNG per shrine and state.

    python3 art/gpt-raid/shrines/cut.py

hd/ keeps the full-resolution cut-outs; the game copies in src/assets/shrines/ are scaled
down (Lanczos, never up) to 4 image px per world px, 76 world px tall like a tall prop.
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.join(HERE, '..', '..', '..', 'src', 'assets', 'shrines')
NAMES = ['wayside', 'sebil', 'hokora']
HEIGHT = 76 * 4


def cut(sheet):
    im = Image.open(sheet).convert('RGBA')
    a = im.getchannel('A')
    cols = [any(a.getpixel((x, y)) > 40 for y in range(0, im.height, 2)) for x in range(im.width)]
    spans, start = [], None
    for x, on in enumerate(cols + [False]):
        if on and start is None:
            start = x
        elif not on and start is not None:
            if x - start > 40:
                spans.append((start, x))
            start = None
    assert len(spans) == 3, spans
    out = []
    for x0, x1 in spans:
        part = im.crop((x0, 0, x1, im.height))
        out.append(part.crop(part.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()))
    return out


def main():
    os.makedirs(os.path.join(HERE, 'hd'), exist_ok=True)
    os.makedirs(GAME, exist_ok=True)
    tops = {}
    for state, sheet in (('on', 'schreine_aktiv.png'), ('off', 'schreine_benutzt.png')):
        for name, img in zip(NAMES, cut(os.path.join(HERE, 'raw', sheet))):
            img.save(os.path.join(HERE, 'hd', f'{name}_{state}.png'))
            tops.setdefault(name, img.height)
    for name in NAMES:
        # Same scale for both states so the used shrine does not jump.
        k = HEIGHT / tops[name]
        for state in ('on', 'off'):
            img = Image.open(os.path.join(HERE, 'hd', f'{name}_{state}.png'))
            w, h = max(1, round(img.width * k)), max(1, round(img.height * k))
            img.resize((w, h), Image.LANCZOS).save(os.path.join(GAME, f'{name}_{state}.png'), optimize=True)
            print(name, state, img.size, '->', (w, h))


if __name__ == '__main__':
    main()
