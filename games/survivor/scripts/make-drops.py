"""Small falling props and their impact effects (24.10.2026: goat, honey pot and hammer
fall from the sky and were far too big; catapult stones for the barrage event).

Usage: python3 scripts/make-drops.py
Reduces the DOTP ability props to half their pixel-art size and draws the impact frames
(honey splat, dust puff). Writes client/assets/herpderp/drop_*.png, sheep_dead*.png and their manifest entries
(marked "own", so scripts/import-sprites.js keeps them on re-import).
"""
import json
import math
import os
import random
from collections import Counter

from PIL import Image, ImageDraw

DST = 'client/assets/herpderp'
SS = 2  # file pixels per art pixel, like every HerpDerp sprite
OUTLINE = (40, 24, 16, 255)


def art(img):
    """File pixels -> art pixels (the sheets are drawn 2x)."""
    return img.resize((img.width // SS, img.height // SS), Image.NEAREST)


def reduce_half(img):
    """Halve pixel art: each 2x2 block takes its darkest opaque colour if it is an outline,
    else the most common one, so outlines survive and colours stay from the palette."""
    w, h = (img.width + 1) // 2, (img.height + 1) // 2
    src, out = img.load(), Image.new('RGBA', (w, h))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            block = [src[min(img.width - 1, 2 * x + i), min(img.height - 1, 2 * y + j)] for i in (0, 1) for j in (0, 1)]
            solid = [c for c in block if c[3] > 128]
            if len(solid) < 2:
                continue
            dark = min(solid, key=lambda c: c[0] + c[1] + c[2])
            if sum(dark[:3]) < 160 and len(solid) < 4:
                dst[x, y] = dark  # silhouette edge
            else:
                dst[x, y] = Counter(solid).most_common(1)[0][0]
    return outline(out)


def outline(img):
    """Close the silhouette with a 1 px dark rim."""
    src, out = img.load(), img.copy()
    dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            if any(0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3]
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                dst[x, y] = OUTLINE
    return out


def pad(img, n=1):
    out = Image.new('RGBA', (img.width + 2 * n, img.height + 2 * n))
    out.paste(img, (n, n))
    return out


def save(manifest, key, img, ax, ay):
    """img in art pixels; anchors in art pixels."""
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'))
    manifest[key] = {'w': big.width, 'h': big.height, 'ax': ax * SS, 'ay': ay * SS, 'left': False,
                     'ss': SS, 'ss0': SS, 'file': f'{key}.png', 'own': True}


def prop(manifest, key, src):
    img = pad(reduce_half(art(Image.open(os.path.join(DST, src)).convert('RGBA'))))
    bbox = img.getbbox()
    img = img.crop(bbox)
    # anchor at the centre: the renderer spins these around their middle while they fall
    save(manifest, key, img, img.width // 2, img.height // 2)


def honey_splat(manifest):
    """Honey bursting on the ground: 4 frames, an iso blob that spreads, with flying drops."""
    rnd = random.Random(7)
    lobes = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.55, 0.9)) for _ in range(7)]
    drops = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.8, 1.25)) for _ in range(6)]
    W, H = 44, 26
    for f, grow in enumerate((0.45, 0.75, 0.95, 1.0)):
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        cx, cy, rx, ry = W / 2, H / 2 + 1, 15 * grow, 7.5 * grow
        dark, base, light = (176, 98, 12, 255), (238, 168, 28, 255), (255, 226, 120, 255)
        for col, k in ((dark, 1.0), (base, 0.82)):
            d.ellipse([cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k], fill=col)
            for a, r in lobes:
                lx, ly = cx + math.cos(a) * rx * r, cy + math.sin(a) * ry * r
                s = 3.6 * grow * k
                d.ellipse([lx - s, ly - s * 0.6, lx + s, ly + s * 0.6], fill=col)
        d.ellipse([cx - rx * 0.45, cy - ry * 0.55, cx - rx * 0.05, cy - ry * 0.2], fill=light)
        if f < 3:  # drops still in the air
            for a, r in drops:
                dx = cx + math.cos(a) * rx * (r + 0.35 * f)
                dy = cy + math.sin(a) * ry * (r + 0.35 * f) - (6 - 2 * f)
                d.rectangle([dx - 1, dy - 1, dx, dy], fill=base)
        save(manifest, f'drop_honey_{f}', outline(img), W // 2, int(cy))


def dust(manifest):
    """Dust puff where a heavy thing lands: 5 frames of clouds rolling outwards and thinning."""
    rnd = random.Random(3)
    puffs = [(a + rnd.uniform(-0.2, 0.2), rnd.uniform(2.6, 4.2)) for a in [i * math.pi / 4 for i in range(8)]]
    W, H = 52, 30
    for f in range(5):
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        k = 0.45 + f * 0.17
        cx, cy = W / 2, H / 2 + 3
        for i, (a, s) in enumerate(puffs):
            if f >= 3 and i % 2:
                continue  # clouds thin out
            r = s * (1.15 - f * 0.12)
            px, py = cx + math.cos(a) * 19 * k, cy + math.sin(a) * 9.5 * k - f * 0.8
            d.ellipse([px - r, py - r * 0.8, px + r, py + r * 0.8], fill=(150, 124, 92, 255))
            d.ellipse([px - r * 0.7, py - r * 0.75, px + r * 0.5, py + r * 0.25], fill=(214, 196, 160, 255))
        save(manifest, f'drop_dust_{f}', outline(img), W // 2, int(cy))


def sheep_dead(manifest):
    """Siege's sheep has no death pose: it tips over onto its back, legs up."""
    src = art(Image.open(os.path.join(DST, 'sheep_walk1.png')).convert('RGBA'))
    for f, ang in enumerate((40, 110, 180)):
        img = src.rotate(-ang, expand=True, resample=Image.NEAREST)
        img = img.crop(img.getbbox())
        save(manifest, f'sheep_dead{f + 1}', img, img.width // 2, img.height - 2)


def main():
    path = os.path.join(DST, 'manifest.json')
    manifest = json.load(open(path))
    for key in [k for k, m in manifest.items() if m.get('own') is True]:  # 'pixel' = scripts/pixel-sprites.py
        del manifest[key]
    prop(manifest, 'drop_goat', 'fx_dschinn_goat_0.png')
    prop(manifest, 'drop_honeypot', 'fx_ibnsina_honey_0.png')
    prop(manifest, 'drop_hammer', 'fx_kaveh_hammer_0.png')
    prop(manifest, 'drop_rock', 'rock.png')
    honey_splat(manifest)
    dust(manifest)
    sheep_dead(manifest)
    with open(path, 'w') as fh:
        fh.write(json.dumps(manifest, indent=1) + '\n')
    print('drop sprites written')


if __name__ == '__main__':
    main()
