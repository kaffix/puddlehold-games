#!/usr/bin/env python3
"""Builds HerpDerp sprites that Siege lacks from Siege's own art, so the style matches exactly:
- rock_cracked: the rock sprite with inked cracks, for walls that can be broken.
Usage: python3 scripts/extra/hd_extras.py <siege herpderp dir>, then scripts/build-atlas.py."""
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
SRC = Path(sys.argv[1])
INK = (18, 11, 5, 255)


def save(name, img, ax, ay):
    img.save(HERE / f'{name}.png')
    man = json.loads((HERE / 'manifest.json').read_text())
    man[name] = {'w': img.width, 'h': img.height, 'ax': ax, 'ay': ay, 'left': False, 'ss': 2}
    (HERE / 'manifest.json').write_text(json.dumps(man, indent=2) + '\n')


def cracked():
    rock = Image.open(SRC / 'rock.png').convert('RGBA')
    w, h = rock.size
    img = rock.copy()
    d = ImageDraw.Draw(img)
    cracks = [
        [(0.33, 0.30), (0.37, 0.38), (0.33, 0.46), (0.38, 0.55), (0.35, 0.64)],
        [(0.37, 0.38), (0.44, 0.41)],
        [(0.63, 0.24), (0.60, 0.33), (0.65, 0.42), (0.61, 0.52), (0.66, 0.62), (0.63, 0.72)],
        [(0.65, 0.42), (0.73, 0.44)],
    ]
    mask = rock.split()[3]
    for c in cracks:
        pts = [(x * w, y * h) for x, y in c]
        d.line([(x + 1.5, y + 1) for x, y in pts], fill=(232, 224, 200, 255), width=2, joint='curve')
        d.line(pts, fill=INK, width=3, joint='curve')
    img.putalpha(mask)
    save('rock_cracked', img, w // 2, int(h * 0.9))


cracked()
