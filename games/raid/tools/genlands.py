#!/usr/bin/env python3
"""Builds the open lands (src/maps/lands.ts): one large connected region per realm, as drafted
in the "Freies Land" concept. Only a prototype of Mumpitz for now, played in place of the first
mission when the page is opened with ?land=1.

    python3 tools/genlands.py

Uses the shapes and checks of tools/genmaps.py. Occupied posts (MapDef.posts) are freed once no
enemy is left inside their ring: the lowered flag in them goes up.
"""
import json
import os

import genmaps as G
from genmaps import Map, checkpoint, chests

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'maps', 'lands.ts')


class Land(Map):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.lm = {}  # (x, y) -> landmark sprite key
        self.posts = []  # (x, y, r, de, en)

    def land(self, x, y, key):
        """Landmark sprite ("&") with a free ring so decoration never hides it."""
        x, y = self.snap(x, y, 5)
        self.put(x, y, '&')
        self.lm[(x, y)] = key
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                self.locked.add((x + dx, y + dy))

    def post(self, x, y, r, de, en):
        self.posts.append((x, y, r, de, en))

    def ts(self, const):
        t = super().ts(const)
        order = [self.lm[(x, y)] for y in range(self.h) for x in range(self.w) if self.g[y][x] == '&']
        extra = f'  land: true,\n  landmarks: {json.dumps(order)},\n'
        if self.posts:
            extra += '  posts: [\n' + ''.join(
                f'    {{ x: {x}, y: {y}, r: {r}, name: {{ de: {json.dumps(de, ensure_ascii=False)}, en: {json.dumps(en)} }} }},\n'
                for (x, y, r, de, en) in self.posts) + '  ],\n'
        return t.replace('  goal:', extra + '  goal:', 1)


def mumpitz():
    m = Land('land_mumpitz', 220, 170, 'meadow', seed=7)
    # Open land of many overlapping clearings.
    for (x, y, rx, ry) in [(30, 30, 18, 14), (52, 58, 20, 14), (30, 80, 14, 12), (70, 36, 16, 10), (96, 46, 14, 12), (60, 100, 16, 12),
                           (88, 126, 14, 12), (124, 40, 14, 12), (150, 62, 18, 14), (132, 96, 18, 14), (168, 26, 12, 10), (172, 100, 16, 14),
                           (190, 138, 20, 18), (120, 140, 16, 12), (60, 140, 14, 10), (196, 60, 12, 12)]:
        m.blob(x, y, rx, ry)
    for (x, y) in [(46, 52), (58, 64), (40, 66)]:  # fields by the village
        m.blob(x, y, 5, 3, '"', 0.1)
    m.river([(116, 2), (110, 28), (104, 62), (110, 88), (102, 118), (108, 168)], 5)
    # The toll road from the village to the castle, and side roads (bridges over the brook).
    m.road([(24, 30), (50, 32), (72, 36), (96, 44), (124, 42), (150, 60), (170, 84), (178, 104), (186, 128), (190, 136)], 3)
    m.road([(30, 36), (30, 62), (52, 58), (60, 96), (88, 124), (120, 138), (160, 140), (186, 138)], 2)
    m.road([(124, 42), (140, 30), (166, 26)], 2)
    m.road([(150, 60), (132, 90), (120, 138)], 2)
    m.road([(150, 60), (194, 60)], 2)
    m.road([(30, 62), (30, 80)], 2)
    m.road([(60, 100), (60, 138)], 2)
    # Village Pfuetzing: market square, start and first shrine.
    m.rect(22, 24, 36, 34, ':')
    for (x, y, k) in [(24, 22, 'house_a'), (34, 22, 'house_c'), (40, 28, 'house_b'), (20, 30, 'house_b'), (38, 36, 'shop'), (26, 37, 'house_a'),
                      (29, 28, 'well'), (33, 31, 'stall'), (25, 32, 'stall'), (44, 24, 'hay'), (17, 26, 'cart_hay')]:
        m.land(x, y, k)
    m.put(28, 32, 'P')
    checkpoint(m, 34, 33, 1)
    # Occupied toll station: palisade, barracks, lowered flag.
    m.rect(64, 30, 80, 42, '.', 'W', enclose=True)
    for x in (71, 72, 73):
        m.set(x, 30, ',')
        m.set(x, 42, ',')
    m.land(68, 34, 'barracks')
    m.land(77, 38, 'flag_down')
    m.land(76, 33, 'camp_tent')
    m.pack(72, 36, 'l4 a2 k1', 5)
    m.post(72, 36, 9, 'Zollstation', 'Toll station')
    # Hamlet at the mill brook.
    for (x, y, k) in [(146, 56, 'house_c'), (156, 54, 'house_b'), (152, 68, 'house_a'), (160, 64, 'well'), (142, 64, 'hay')]:
        m.land(x, y, k)
    checkpoint(m, 150, 61, 2)
    # Robber knights' camp.
    for (x, y, k) in [(56, 96, 'camp_tent'), (64, 94, 'camp_tent'), (66, 104, 'camp_tent'), (54, 104, 'cart_empty'), (62, 99, 'flag_down')]:
        m.land(x, y, k)
    m.pack(60, 100, 'k2 l3 a2', 7)
    m.post(60, 100, 10, 'Raubritterlager', "Robber knights' camp")
    # Ruined barracks with a troll, cave, stone circle, statue.
    m.land(134, 98, 'barracks_ruin')
    m.land(138, 101, 'flag_down')
    m.pack(132, 94, 'R1 p3', 5)
    m.post(134, 97, 9, 'Kasernenruine', 'Ruined barracks')
    m.land(88, 130, 'cave')
    m.land(170, 24, 'stonecircle')
    m.land(62, 142, 'statue')
    # Castle Mumpitz behind a stone ring; its gate leads on (later: into the castle missions).
    m.rect(184, 128, 212, 160, ':', '%', enclose=True)
    for y in (135, 136, 137):
        m.set(184, y, ',')
    m.land(200, 146, 'keep')
    m.pack(196, 136, 's4 Y1', 6)
    checkpoint(m, *m.snap(181, 116), 3)
    m.put(188, 140, 'E')
    chests(m, [(170, 22), (92, 128), (130, 100), (200, 58), (118, 142), (20, 82)])
    for (x, y, s) in [(52, 58, 'q4'), (96, 46, 'p3 r2'), (124, 40, 'l2 a2'), (150, 62, 'p2'), (30, 80, 'w3'), (88, 126, 'w2 r3'),
                      (172, 100, 'l3 a2'), (120, 140, 'p3 l2'), (196, 60, 'w3'), (168, 28, 'm2')]:
        m.pack(x, y, s, 5)
    for (x, y, r, n) in [(52, 58, 16, 22), (96, 46, 12, 14), (124, 40, 12, 14), (150, 62, 14, 14), (132, 96, 14, 18), (172, 100, 14, 16),
                         (60, 140, 10, 10), (120, 140, 12, 12), (30, 80, 10, 10), (88, 126, 10, 10), (168, 26, 8, 6)]:
        m.decor(x, y, r, 'TtTob', n)
    m.populate('ppqrla', 9, (3, 5), 18)
    m.forest_edges('TTt', 0.45)
    return m


LANDS = [('LAND_MUMPITZ', mumpitz)]


def main():
    parts = ['// Generated by tools/genlands.py. Edit the specs there, not this file.',
             '// Legend: see engine/map.ts.',
             'import type { MapDef } from "../engine/map";', '']
    for const, fn in LANDS:
        m = fn()
        m.clear_exit()
        m.free_levers()
        m.check()
        parts.append(m.ts(const))
        parts.append('')
        n_en = sum(c in G.ENEMY for row in m.g for c in row)
        walk = sum(c in G.WALKABLE for row in m.g for c in row)
        print(f'{m.id:14s} {m.w}x{m.h} walkable={walk} enemies={n_en} posts={len(m.posts)}')
    with open(OUT, 'w') as f:
        f.write('\n'.join(parts) + '\n')


if __name__ == '__main__':
    main()
