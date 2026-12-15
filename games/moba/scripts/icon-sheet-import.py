#!/usr/bin/env python3
"""Cut ability icons out of a ChatGPT sheet on magenta and add them to a HerpDerp assets dir.

usage: icon-sheet-import.py <sheet.png> <assets dir> <key1,key2,...>
Icons are found as non-magenta blobs, sorted row by row, and saved as icon_<key>.png at the
size of the existing Siege icons (100 px wide, ss 2), with a manifest entry.
"""
import json
import sys
from pathlib import Path

from PIL import Image

WIDTH = 100  # the painted Siege icons are 99-100 px wide at ss 2


def is_key(p):
    r, g, b = p[:3]
    return r > 170 and b > 170 and g < 110 and abs(r - b) < 90


def blobs(img):
    w, h = img.size
    px = img.load()
    fg = [[not is_key(px[x, y]) for x in range(w)] for y in range(h)]
    # Column/row projections are enough: icons sit on a grid with clear magenta gaps.
    def runs(flags, min_len):
        out, start = [], None
        for i, f in enumerate(flags + [False]):
            if f and start is None:
                start = i
            elif not f and start is not None:
                if i - start >= min_len:
                    out.append((start, i))
                start = None
        return out

    rows = runs([sum(fg[y]) > w * 0.02 for y in range(h)], h // 20)
    boxes = []
    for y0, y1 in rows:
        cols = runs([any(fg[y][x] for y in range(y0, y1)) for x in range(w)], w // 30)
        for x0, x1 in cols:
            # trim to the icon itself inside this cell
            ys = [y for y in range(y0, y1) if any(fg[y][x] for x in range(x0, x1))]
            boxes.append((x0, ys[0], x1, ys[-1] + 1))
    return boxes


def main():
    sheet, out, keys = sys.argv[1], Path(sys.argv[2]), sys.argv[3].split(',')
    img = Image.open(sheet).convert('RGBA')
    boxes = blobs(img)
    if len(boxes) != len(keys):
        sys.exit(f'found {len(boxes)} icons, expected {len(keys)}: {boxes}')
    man_path = out / 'manifest.json'
    man = json.loads(man_path.read_text())
    for key, box in zip(keys, boxes):
        ico = img.crop(box)
        px = ico.load()
        for y in range(ico.height):
            for x in range(ico.width):
                if is_key(px[x, y]):
                    px[x, y] = (0, 0, 0, 0)
        h = round(ico.height * WIDTH / ico.width)
        ico = ico.resize((WIDTH, h), Image.LANCZOS)
        name = f'icon_{key}'
        ico.save(out / f'{name}.png')
        man[name] = {'w': WIDTH, 'h': h, 'ax': WIDTH // 2, 'ay': h - 4, 'left': False,
                     'ss': 2, 'ss0': 2, 'hq': True, 'own': 'chatgpt'}
        print(name, box, (WIDTH, h))
    man_path.write_text(json.dumps(man, indent=1) + '\n')


if __name__ == '__main__':
    main()
