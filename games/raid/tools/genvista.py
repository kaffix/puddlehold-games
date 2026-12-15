#!/usr/bin/env python3
"""Vistas of the three realms of "Lande unter" for the campaign page: one square of land per
realm in the game's own tiles, with the five places of its acts (scripts/campaign-art.cjs
renders the whole square and a picture of each place). Not a playable map.

    python3 tools/genvista.py   ->  scripts/campaign-vistas.json

Places sit on screen like a five on a die: top left, top right, middle, bottom left,
bottom right (acts 1-5 of the realm in that order).
"""
import json
import math
import os

from genlands import Land

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'scripts', 'campaign-vistas.json')
N = 64
C = N // 2


def spot(u, v):
    """Tile of a screen offset: u runs left to right, v top to bottom (in tiles)."""
    return (round(C + (u + v) / 2), round(C + (v - u) / 2))


SPOTS = [spot(-10, -20), spot(10, -20), spot(0, 0), spot(-10, 20), spot(10, 20)]


def vista(vid, theme, seed, wall=None):
    m = Land(vid, N, N, theme, seed=seed, fill='.')
    m.wall_kind = wall
    return m


def lms(m, items):
    for (x, y, k) in items:
        if len(k) == 1:  # map object: obelisk / stone lantern 'y', temple bell 'N'
            x, y = m.snap(x, y, 4)
            m.put(x, y, k)
        else:
            m.land(x, y, k)


def roads(m, width=3):
    a, b, c, d, e = SPOTS
    m.road([a, c, e], width)
    m.road([b, c, d], width)


def trees(m, chars, n, keep):
    """Trees and shrubs everywhere except the places (radius `keep`)."""
    cells = m.near(C, C, N, m.open_spot)
    for (x, y) in cells[:n]:
        if any(math.hypot(x - sx, y - sy) < keep for (sx, sy) in SPOTS) or m.get(x, y) == ',':
            continue
        m.set(x, y, m.r.choice(chars))


def mumpitz():
    m = vista('vista.mumpitz', 'meadow', 11)
    (a, b, c, d, e) = SPOTS
    m.river([(0, 52), (20, 44), (34, 40), (44, 46), (64, 44)], 4)
    roads(m)
    # 1 Puddlehold: market, houses, well
    x, y = a
    m.rect(x - 3, y - 3, x + 3, y + 3, ':')
    lms(m, [(x, y, 'well'), (x - 5, y - 2, 'house_a'), (x + 1, y - 5, 'house_c'), (x + 5, y + 1, 'house_b'),
            (x - 2, y + 5, 'stall'), (x + 3, y + 4, 'shop'), (x - 6, y + 3, 'hay')])
    # 2 the abbey: walled yard with garden
    x, y = b
    m.rect(x - 6, y - 5, x + 6, y + 5, ':', '%', enclose=True)
    for (dx, dy) in [(0, 5), (-1, 5), (1, 5), (-6, 0), (-6, 1)]:
        m.put(x + dx, y + dy, ':')
    m.rect(x - 4, y - 3, x - 1, y, '"')
    lms(m, [(x + 3, y - 2, 'house_a'), (x + 2, y + 2, 'well'), (x - 3, y + 3, 'barrels')])
    # 3 the robber knights' pass: rock ridges, a palisade camp in the gap
    x, y = c
    for (rx, ry) in [(-6, -4), (6, 4)]:
        m.blob(x + rx - 4, y + ry + 4, 4, 3, 'O', 0.3)
    m.rect(x - 3, y - 3, x + 3, y + 3, ';', 'W', enclose=True)
    for (dx, dy) in [(0, -3), (0, 3), (-1, -3), (-1, 3), (-3, 0), (3, 0)]:
        m.put(x + dx, y + dy, ';')
    lms(m, [(x - 1, y - 1, 'camp_tent'), (x + 1, y + 1, 'flag_down'), (x + 6, y - 3, 'cart_empty'), (x - 6, y + 2, 'boulder')])
    # 4 the moor: mud, pools, reeds and a hut
    x, y = d
    m.blob(x, y, 7, 6, ';', 0.3)
    for (px, py) in [(-3, -2), (3, 2), (-1, 4)]:
        m.blob(x + px, y + py, 1.6, 1.2, '~', 0.2)
    lms(m, [(x + 4, y - 3, 'house_c'), (x - 4, y + 2, 'woodpile')])
    m.decor(x, y, 7, 'tto', 10)
    # 5 the Great Sluice: stone dam over the river, the Tithe Count's keep
    x, y = e
    m.river([(x - 8, y + 2), (x + 8, y + 2)], 5)
    m.rect(x - 1, y - 4, x + 1, y + 8, ':', '%')
    for dy in range(-3, 8):
        m.put(x, y + dy, ':')
    lms(m, [(x + 5, y - 4, 'keep'), (x - 4, y - 4, 'barracks')])
    trees(m, 'TTTTtto', 1400, 8)
    return m


def sultanat():
    m = vista('vista.sultanat', 'desert', 12)
    (a, b, c, d, e) = SPOTS
    roads(m)
    # 1 the harbour: sea in the top corner, a pier, market
    x, y = a
    m.blob(x - 10, y - 10, 12, 12, '~', 0.15)
    m.road([(x - 2, y - 2), (x - 8, y - 8)], 2, '=')
    lms(m, [(x + 2, y - 3, 'stall'), (x - 3, y + 3, 'stall'), (x + 3, y + 2, 'barrels'), (x, y + 5, 'sacks'),
            (x + 5, y - 1, 'cart_empty')])
    # 2 the oasis: pool, green ring, palms, tents
    x, y = b
    m.blob(x, y, 3, 2.5, '~', 0.2)
    lms(m, [(x - 5, y + 3, 'camp_tent'), (x + 5, y - 2, 'camp_tent'), (x + 2, y + 5, 'well')])
    m.decor(x, y, 7, 'TTt', 12)
    # 3 the tomb: sandstone ruins and obelisks
    x, y = c
    m.rect(x - 5, y - 5, x + 5, y + 5, ',', '#', enclose=True)
    for (dx, dy) in [(0, 5), (1, 5), (-1, 5), (5, 0), (5, 1), (-5, -2), (2, -5)]:
        m.put(x + dx, y + dy, ',')
    lms(m, [(x, y - 1, 'cave'), (x - 3, y + 3, 'y'), (x + 3, y + 3, 'y'), (x - 7, y - 1, 'y'), (x + 7, y + 1, 'y')])
    # 4 the cisterns: paved square with pools
    x, y = d
    m.rect(x - 5, y - 5, x + 5, y + 5, ':')
    for (px, py) in [(-3, -3), (3, -3), (-3, 3), (3, 3)]:
        m.rect(x + px - 1, y + py - 1, x + px + 1, y + py + 1, '~')
    lms(m, [(x, y, 'well'), (x + 7, y - 2, 'bld_or_workshop@0.8')])
    # 5 the palace: walled court with the great hall
    x, y = e
    m.rect(x - 8, y - 8, x + 8, y + 8, ':', '#', enclose=True)
    for dx in (-1, 0, 1):
        m.put(x + dx, y + 8, ':')
    lms(m, [(x, y - 2, 'bld_or_hall@0.6'), (x - 5, y + 5, 'y'), (x + 5, y + 5, 'y'), (x + 4, y + 2, 'gold_pile')])
    trees(m, 'TtoTo', 700, 8)
    return m


def shogunat():
    m = vista('vista.shogunat', 'japan', 13, 'plaster')
    (a, b, c, d, e) = SPOTS
    m.river([(64, 18), (44, 26), (30, 30), (14, 26), (0, 30)], 4)
    roads(m)
    # 1 the rice fields: flooded paddies between dikes, a farm
    x, y = a
    for (px, py) in [(-4, -4), (0, -4), (-4, 0), (0, 0), (4, 0), (0, 4), (4, 4)]:
        m.rect(x + px - 1, y + py - 1, x + px + 1, y + py + 1, '~')
    lms(m, [(x + 6, y - 5, 'bld_jp_farm'), (x - 6, y + 4, 'hay')])
    # 2 the bamboo forest: dense grove with stone lanterns along the path
    x, y = b
    lms(m, [(x - 2, y + 2, 'y'), (x + 2, y - 2, 'y')])
    m.decor(x, y, 9, 'TTTTt', 70)
    # 3 the mountain pass: rock, a bridge over the river, the temple bell
    x, y = c
    for (rx, ry) in [(-7, -6), (7, 6)]:
        m.blob(x + rx, y + ry, 4, 3, 'O', 0.3)
    lms(m, [(x + 3, y - 3, 'N'), (x - 4, y + 4, 'bld_jp_tower@0.8')])
    # 4 the moon lake: round water, lanterns around, a pier
    x, y = d
    m.blob(x, y, 6, 5, '~', 0.12)
    m.road([(x + 6, y), (x + 2, y)], 2, '=')
    lms(m, [(x - 7, y - 2, 'y'), (x + 7, y + 3, 'y'), (x - 2, y + 7, 'y'), (x + 1, y - 7, 'y')])
    # 5 the shogun's castle: plaster walls round the great hall
    x, y = e
    m.rect(x - 8, y - 8, x + 8, y + 8, ':', '#', enclose=True)
    for dx in (-1, 0, 1):
        m.put(x + dx, y + 8, ':')
    lms(m, [(x, y - 2, 'bld_jp_hall@0.6'), (x + 5, y + 4, 'bld_jp_barracks@0.8'), (x - 5, y + 5, 'y')])
    trees(m, 'TTTtto', 1200, 8)
    return m


def export(m):
    order = [m.lm[(x, y)] for y in range(m.h) for x in range(m.w) if m.g[y][x] == '&']
    d = {'id': m.id, 'theme': m.theme, 'goal': 'exit', 'landmarks': order, 'rows': [''.join(r) for r in m.g]}
    if m.wall_kind:
        d['wall'] = m.wall_kind
    return d


def main():
    out = {'spots': SPOTS, 'mumpitz': export(mumpitz()), 'sultanat': export(sultanat()), 'shogunat': export(shogunat())}
    with open(OUT, 'w') as f:
        json.dump(out, f)
    print('ok', SPOTS)


if __name__ == '__main__':
    main()
