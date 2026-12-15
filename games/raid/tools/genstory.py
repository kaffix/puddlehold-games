#!/usr/bin/env python3
"""Builds the story areas of "Lande unter" (src/maps/story.ts): act I as one open land around the
village of Puddlehold (Mudmeadows, Wilderwald, Bare Heights, crossroads), and the mill cellar.

    python3 tools/genstory.py

Areas are joined by gates ("E" cells, listed in order of appearance under `gates`). People stand
on `npcs` cells; story/areas.ts says when they are there and what a gate needs. Uses the shapes
and checks of tools/genmaps.py: every gate, person, chest and enemy must be reachable.
"""
import json
import os

import genmaps as G
from genmaps import barrier, castle_hall, checkpoint, chests, door, link, plate_gate, secret
from genlands import Land

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'maps', 'story.ts')


class Area(Land):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.gate_to = {}  # (x, y) -> area id
        self.people = []  # (id, x, y)
        self.regions = []  # (x0, y0, x1, y1, de, en, lush): named parts of a big area

    def populate(self, mix, spacing=8, size=(3, 5), safe=14, where=None):
        """populate() limited to cells where `where(x, y)`: each part of a big area gets its own foes."""
        if not where:
            return super().populate(mix, spacing, size, safe)
        keep = self.open_spot
        self.open_spot = lambda x, y: where(x, y) and keep(x, y)
        try:
            super().populate(mix, spacing, size, safe)
        finally:
            self.open_spot = keep

    def lush(self):
        """Forest ground ('`') in the named regions, after all checks ran on plain ground."""
        for (x0, y0, x1, y1, _de, _en, lush) in self.regions:
            if not lush:
                continue
            for y in range(y0, min(y1, self.h)):
                for x in range(x0, min(x1, self.w)):
                    if self.g[y][x] == '.':
                        self.g[y][x] = '`'

    def check(self):
        # The exit-gate test of the raid maps does not fit: story exits lie next to the start.
        # sealed() checks the boss instead.
        gates, self.gates = self.gates, []
        try:
            super().check()
        finally:
            self.gates = gates

    def gate(self, x, y, to):
        self.put(x, y, 'E')
        self.gate_to[(x, y)] = to
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                self.locked.add((x + dx, y + dy))

    def npc(self, nid, x, y):
        """A person on a free cell with a free ring, so nobody ever stands in rock or a tree."""
        x, y = self.snap(x, y, 5)
        self.people.append((nid, x, y))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                self.locked.add((x + dx, y + dy))
        return (x, y)

    def move_person(self, nid, x, y):
        """Moves a person once everything random is placed, so nothing else shifts."""
        i = next(i for i, (n, _x, _y) in enumerate(self.people) if n == nid)
        self.people[i] = (nid, x, y)

    def kreuz(self, nid, x, y):
        """A wayside shrine: a landmark the hero talks to (fast travel, story/act1.ts SHRINES)."""
        x, y = self.snap(x, y, 6)
        self.put(x, y, '&')
        self.lm[(x, y)] = 'wegkreuz@2'
        self.people.append((nid, x, y))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                self.locked.add((x + dx, y + dy))
        return (x, y)

    def clear_gates(self):
        """Like clear_exit, for every gate: nothing tall in front of the portcullis."""
        for (ex, ey) in self.gate_to:
            for y in range(ey - 4, ey + 5):
                for x in range(ex - 4, ex + 5):
                    if (x - ex) + (y - ey) >= 0 and (x - ex) ** 2 + (y - ey) ** 2 <= 10.5 and self.inb(x, y) \
                            and (x, y) not in self.locked and self.g[y][x] in 'OTtoy':
                        self.g[y][x] = '.'

    def clear_people(self):
        """Nothing tall in front of a person: on screen a tree up to 8 rows nearer the viewer
        (bushes and boulders up to 4) and within two columns would hide them."""
        for (nid, px, py) in self.people:
            if nid.startswith('kreuz_'):
                continue
            for y in range(py - 2, py + 9):
                for x in range(px - 2, px + 9):
                    near, side = (x - px) + (y - py), abs((x - px) - (y - py))
                    if not (0 < near <= 8 and side <= 2 and self.inb(x, y)) or (x, y) in self.locked:
                        continue
                    if self.g[y][x] == 'T' or (near <= 4 and self.g[y][x] in 'to'):
                        self.g[y][x] = '.'

    def spread_decor(self, chars):
        """Decor never stands right in front of or behind another prop on screen (same column,
        up to four rows apart): the render layout can only nudge props by half a tile, so the
        pair would still overlap. The decor goes, never a chest, banner or gate."""
        props = set('CcbhfxuvnLE&123456789')
        kept = [(x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] in props - set(chars)]
        for y in range(self.h):
            for x in range(self.w):
                if self.g[y][x] not in chars:
                    continue
                if not any(abs((x - y) - (a - b)) <= 1 and abs((x + y) - (a + b)) <= 4 for (a, b) in kept):
                    kept.append((x, y))
                    continue
                around = [self.get(x + dx, y + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]
                floor = [c for c in around if c in G.WALKABLE]
                self.g[y][x] = max(sorted(set(floor)), key=floor.count) if floor else '.'

    def clear_landings(self, r=14):
        """Travel catapults are safe landings: no plain foe within r tiles. Camp foes stay (a
        freed camp stays empty, engine/world.ts), and so do foes with saved keys."""
        spots = [(x, y) for (nid, x, y) in self.people if nid.startswith('kreuz_')]
        def camp(x, y):
            return any((x - px) ** 2 + (y - py) ** 2 <= pr * pr for (px, py, pr, _de, _en) in self.posts)
        for y in range(self.h):
            for x in range(self.w):
                if self.g[y][x] in G.ENEMY - set('kR') and not camp(x, y) \
                        and any((x - a) ** 2 + (y - b) ** 2 <= r * r for (a, b) in spots):
                    self.g[y][x] = '.'

    def check_people(self):
        seen = self.reach(True)
        for (nid, x, y) in self.people:
            if nid.startswith('kreuz_'):  # a landmark: one must reach a cell beside it
                assert any((x + dx, y + dy) in seen for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))), f'{self.id}: {nid} unreachable'
                continue
            assert self.g[y][x] in G.WALKABLE, f'{self.id}: {nid} not on open ground'
            assert (x, y) in seen, f'{self.id}: {nid} unreachable'

    def ts(self, const):
        t = super().ts(const)
        order = [(x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == 'E']
        gates = ''.join(f'    {{ x: {x}, y: {y}, to: "{self.gate_to[(x, y)]}" }},\n' for (x, y) in order)
        people = ''.join(f'    {{ id: "{nid}", x: {x}, y: {y} }},\n' for (nid, x, y) in self.people)
        extra = f'  story: true,\n  gates: [\n{gates}  ],\n  npcs: [\n{people}  ],\n'
        if self.regions:
            extra += '  regions: [\n' + ''.join(
                f'    {{ x0: {x0}, y0: {y0}, x1: {x1}, y1: {y1}, name: {{ de: {json.dumps(de, ensure_ascii=False)}, en: {json.dumps(en)} }} }},\n'
                for (x0, y0, x1, y1, de, en, _lush) in self.regions) + '  ],\n'
        if not any(c in G.ENEMY for row in self.g for c in row):
            extra += '  safe: true,\n'
        t = t.replace(f'id: "mission.{self.id}"', f'id: "story.{self.id}"', 1)
        return t.replace('  goal:', extra + '  goal:', 1)


class At:
    """An area part drawn in its own coordinates: every call is moved by (ox, oy)."""

    class _Locked:
        def __init__(self, s, ox, oy):
            self.s, self.ox, self.oy = s, ox, oy

        def add(self, p):
            self.s.add((p[0] + self.ox, p[1] + self.oy))

    def __init__(self, m, ox, oy):
        self.m, self.ox, self.oy = m, ox, oy
        self.locked = At._Locked(m.locked, ox, oy)

    def _p(self, x, y):
        return x + self.ox, y + self.oy

    def get(self, x, y):
        return self.m.get(*self._p(x, y))

    def set(self, x, y, c, force=False):
        return self.m.set(*self._p(x, y), c, force)

    def put(self, x, y, c, handle=None):
        return self.m.put(*self._p(x, y), c, handle)

    def snap(self, x, y, r=6):
        X, Y = self.m.snap(*self._p(x, y), r)
        return X - self.ox, Y - self.oy

    def blob(self, x, y, *a, **k):
        return self.m.blob(*self._p(x, y), *a, **k)

    def rect(self, x0, y0, x1, y1, *a, **k):
        return self.m.rect(*self._p(x0, y0), *self._p(x1, y1), *a, **k)

    def road(self, pts, *a, **k):
        return self.m.road([self._p(*q) for q in pts], *a, **k)

    def river(self, pts, *a, **k):
        return self.m.river([self._p(*q) for q in pts], *a, **k)

    def land(self, x, y, key):
        return self.m.land(*self._p(x, y), key)

    def gate(self, x, y, to):
        return self.m.gate(*self._p(x, y), to)

    def npc(self, nid, x, y):
        return self.m.npc(nid, *self._p(x, y))

    def post(self, x, y, *a):
        return self.m.post(*self._p(x, y), *a)

    def pack(self, x, y, *a, **k):
        return self.m.pack(*self._p(x, y), *a, **k)

    def decor(self, x, y, *a):
        return self.m.decor(*self._p(x, y), *a)

    def __getattr__(self, name):
        return getattr(self.m, name)


# ---------- act I: one open land around the village ----------
# Village in the middle; the Mudmeadows west of it and the Wilderwald beyond the brook; the
# Bare Heights in the north; the highway with the crossroads in the south. Only the mill
# cellar is a map of its own (trapdoor in the village).

W, H = 290, 170
VILLAGE = (196, 70, 266, 121)  # no enemies are spread in here
WILD_X = 92


def village(m):
    """Puddlehold (64x48 in its own coordinates): the start and the meeting place."""
    m.blob(32, 24, 26, 18, '.', 0.12)
    m.rect(22, 17, 42, 31, ':')  # market square
    m.road([(-6, 24), (22, 24)], 3, ':')  # west: the Mudmeadows
    m.road([(42, 24), (54, 24)], 3, ':')  # east: the mill
    m.road([(32, 31), (32, 46)], 2, ':')  # south: the highway
    m.road([(32, 17), (32, -4)], 3, ':')  # north: the Bare Heights
    m.blob(52, 31, 6, 4, '"', 0.1)  # the mill's yard, dusty with hay
    for (x, y, k) in [(24, 13, 'shop'), (38, 11, 'house_a'), (41, 15, 'house_c'), (18, 19, 'house_b'), (18, 30, 'house_a'),
                      (46, 15, 'house_b'), (45, 33, 'house_c'), (32, 24, 'well'), (27, 28, 'stall'), (37, 28, 'stall'),
                      (52, 19, 'house_b'), (56, 27, 'sacks'), (55, 21, 'hay'), (49, 29, 'cart_hay'),
                      (36, 42, 'statue'), (26, 40, 'house_c'), (40, 38, 'woodpile'), (14, 22, 'barrels')]:
        m.land(x, y, k)
    m.put(30, 26, 'P')
    m.gate(53, 33, 'rattenkeller')  # trapdoor in the mill yard
    m.npc('karl', 26, 17)
    m.npc('kaspar', 28, 38)
    m.npc('mahlzahn', 52, 24)
    m.decor(32, 24, 22, 'Tt', 18)


def crossroads(m):
    """The highway south of the village (80x44 in its own coordinates)."""
    for (x, y, rx, ry) in [(14, 22, 11, 9), (36, 20, 13, 10), (58, 24, 13, 10), (70, 14, 8, 6)]:
        m.blob(x, y, rx, ry)
    m.blob(40, 32, 6, 3, '"', 0.1)  # a stubble field
    m.road([(5, 22), (24, 22), (40, 20), (58, 24), (70, 14), (62, 2), (62, -4)], 3)
    m.road([(40, 20), (40, 32)], 2)
    for (x, y, k) in [(36, 14, 'statue'), (30, 26, 'cart_empty'), (46, 28, 'hay'), (62, 30, 'woodpile')]:
        m.land(x, y, k)
    m.npc('fuhrmann', 33, 22)
    checkpoint(m, 24, 22, 3)
    for (x, y, s) in [(48, 18, 'q3'), (60, 26, 'r3'), (40, 32, 'q2 r1'), (14, 22, 'r3 q1')]:
        m.pack(x, y, s, 4)
    for (x, y, r, n) in [(14, 22, 9, 6), (36, 20, 10, 8), (58, 24, 10, 8)]:
        m.decor(x, y, r, 'TtTo', n)
    return [(56, 32), (10, 28)]


def wilderwald(m):
    """Hildegard's garden and the wolves' den (96x80 in its own coordinates)."""
    for (x, y, rx, ry) in [(84, 24, 10, 9), (66, 34, 12, 10), (46, 40, 12, 10), (24, 22, 12, 10), (26, 52, 12, 10),
                           (54, 62, 14, 9), (78, 56, 10, 9)]:
        m.blob(x, y, rx, ry)
    m.road([(96, 24), (80, 26), (66, 34), (46, 40), (32, 30), (24, 22)], 3)
    m.road([(46, 40), (26, 52), (54, 62), (78, 56), (66, 34)], 2)
    m.river([(0, 66), (20, 68), (40, 79)], 4)
    for (x, y, k) in [(44, 35, 'house_c'), (50, 37, 'woodpile'), (40, 42, 'hay'), (51, 44, 'well')]:
        m.land(x, y, k)
    m.npc('hildegard', 46, 41)
    m.land(20, 16, 'cave')
    m.land(28, 18, 'boulder')
    m.post(24, 22, 9, 'Wolfslager', "Wolves' camp")  # post 0: story/areas.ts; the den itself is the cave
    m.pack(24, 22, 'w7', 6)
    checkpoint(m, 62, 34, 2)
    for (x, y, s) in [(66, 34, 'w3'), (26, 52, 'a3 w2'), (54, 62, 'r4 a2'), (78, 56, 'w4')]:
        m.pack(x, y, s, 5)
    for (x, y, r, n) in [(84, 24, 8, 8), (66, 34, 10, 12), (24, 22, 9, 6), (26, 52, 10, 12), (54, 62, 11, 12), (78, 56, 8, 8)]:
        m.decor(x, y, r, 'TtTtob', n)
    return [(54, 66), (80, 60), (14, 24), (28, 56)]


def matschauen(m):
    """Fields, the weir and the ford (112x80 in its own coordinates, west of the village)."""
    for (x, y, rx, ry) in [(96, 40, 14, 12), (76, 34, 14, 12), (74, 56, 12, 10), (36, 38, 18, 14), (18, 22, 12, 10),
                           (22, 58, 14, 10), (46, 62, 10, 8), (52, 18, 12, 8), (84, 16, 10, 7)]:
        m.blob(x, y, rx, ry)
    for (x, y) in [(70, 54), (80, 58), (30, 34), (40, 44)]:  # turnip and wheat fields
        m.blob(x, y, 5, 3, '"', 0.1)
    # The brook runs north to south; the weir holds it, the ford drains once the water is settled.
    m.river([(60, 0), (58, 24), (60, 40), (57, 56), (60, 79)], 6)
    for y in range(34, 46):
        for x in range(52, 66):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    m.road([(110, 40), (90, 40), (70, 40), (48, 40), (30, 34), (18, 24), (8, 24)], 3)
    m.road([(70, 40), (74, 56)], 2)
    m.road([(36, 38), (22, 58), (46, 62)], 2)
    m.road([(90, 40), (84, 18), (84, 0)], 2)  # north: up to the Bare Heights
    m.road([(36, 38), (52, 18)], 2)
    m.wire([], ['S'], note='the weir: drains the ford (Pegel 1)', blocks=False)
    for (x, y, k) in [(70, 30, 'house_c'), (66, 34, 'barrels'), (76, 50, 'house_a'), (82, 54, 'hay'), (100, 34, 'fence')]:
        m.land(x, y, k)
    m.npc('zinsgrimm', 68, 37)
    m.npc('krautkopf', 74, 46)
    checkpoint(m, 46, 40, 1)
    for (x, y, k) in [(16, 54, 'camp_tent'), (26, 52, 'camp_tent'), (20, 62, 'cart_empty'), (24, 57, 'flag_down')]:
        m.land(x, y, k)
    m.post(22, 57, 10, 'Lager der Zehnteintreiber', "Tithe collectors' camp")  # post 1
    m.pack(22, 57, 'l3 a2 k1', 6)
    for (x, y, s) in [(84, 16, 'q4'), (76, 58, 'r3 q2'), (36, 34, 'p4'), (52, 18, 'p3 a1'), (18, 22, 'w3'), (44, 62, 'p3 r2')]:
        m.pack(x, y, s, 5)
    for (x, y, r, n) in [(96, 40, 12, 10), (76, 34, 10, 8), (36, 38, 14, 14), (18, 22, 10, 10), (22, 58, 10, 8), (52, 22, 9, 8)]:
        m.decor(x, y, r, 'TtTo', n)
    return [(86, 14), (50, 16), (46, 64), (14, 18)]


def heights(m):
    """The Bare Heights north of the village (in map coordinates): robber knights and goats' pasture."""
    for (x, y, rx, ry) in [(172, 32, 16, 12), (202, 26, 18, 12), (236, 34, 16, 12), (266, 24, 14, 10), (250, 52, 12, 8)]:
        m.blob(x, y, rx, ry)
    m.road([(228, 66), (232, 46), (236, 34), (202, 26), (172, 32), (172, 56)], 3)
    m.road([(236, 34), (266, 24)], 2)
    m.road([(236, 34), (250, 52)], 2)
    for (x, y, k) in [(258, 18, 'camp_tent'), (272, 22, 'camp_tent'), (266, 30, 'flag_down'), (198, 30, 'boulder'),
                      (240, 28, 'statue'), (176, 26, 'woodpile')]:
        m.land(x, y, k)
    m.post(266, 24, 10, 'Raubritterlager', "Robber knights' camp")  # post 2
    m.pack(266, 24, 'k2 l3', 6)
    for (x, y, s) in [(202, 26, 'l3 a2'), (172, 32, 'p3 q2'), (250, 52, 'a3 l1')]:
        m.pack(x, y, s, 5)
    for (x, y, r, n) in [(172, 32, 12, 10), (202, 26, 12, 10), (236, 34, 10, 8), (266, 24, 9, 6)]:
        m.decor(x, y, r, 'TtoOo', n)
    return [(204, 18), (252, 58), (162, 38)]


def akt1():
    m = Area('akt1', W, H, 'meadow', seed=113)
    # Named parts, first match wins; the Wilderwald gets forest ground.
    m.regions = [(*VILLAGE, 'Puddlehold', 'Puddlehold', False),
                 (166, 121, W, H, 'An der Landstraße', 'On the Highway', False),
                 (130, 0, W, 64, 'Die Kahle Höhe', 'The Bare Heights', False),
                 (VILLAGE[0], 64, VILLAGE[2], VILLAGE[1], 'Die Kahle Höhe', 'The Bare Heights', False),  # the road up from the village
                 (0, 0, WILD_X, H, 'Der Wilderwald', 'The Wilderwald', True),
                 (WILD_X, 0, W, H, 'Die Matschauen', 'The Mudmeadows', False)]
    found = []
    found += [(x, y + 52) for (x, y) in wilderwald(At(m, 0, 52))]
    found += [(x + 88, y + 52) for (x, y) in matschauen(At(m, 88, 52))]
    village(At(m, 200, 68))
    found += [(x + 170, y + 120) for (x, y) in crossroads(At(m, 170, 120))]
    found += heights(m)
    checkpoint(m, 232, 50, 4)
    chests(m, found)

    def foes(x0, x1, y0, y1):
        vx0, vy0, vx1, vy1 = VILLAGE
        return lambda x, y: x0 <= x < x1 and y0 <= y < y1 and not (vx0 - 6 <= x < vx1 + 6 and vy0 - 6 <= y < vy1 + 6)

    m.populate('wwar', 9, (3, 4), 14, where=foes(0, WILD_X, 0, H))
    m.populate('ppqr', 9, (3, 4), 16, where=foes(WILD_X, 196, 0, H))
    m.populate('lapq', 10, (3, 4), 16, where=foes(130, W, 0, 64))
    m.populate('qrp', 12, (2, 3), 16, where=foes(166, W, 121, H))
    m.forest_edges('TTt', 0.5)
    # Placed last so the random parts above stay as they were (saved chests and foes keep their keys).
    m.npc('hoeker', 221, 84)  # by the store
    m.npc('schmied', 243, 104)  # by the woodpile
    m.kreuz('kreuz_dorf', 236, 88)
    m.kreuz('kreuz_strasse', 214, 138)
    m.kreuz('kreuz_wolf', 34, 80)
    m.kreuz('kreuz_zehnt', 120, 104)
    m.kreuz('kreuz_raub', 252, 32)
    # Way into the wolves' den and up to Castle Mumpitz (the end of act I). Added after
    # everything else; keep() asserts no chest, foe or landmark placed before moved.
    before = objects(m)
    wx, wy = cave_mouth(m, (20, 68))
    m.gate(wx, wy, 'wolfsbau')
    m.blob(190, 10, 9, 6)
    m.road([(202, 26), (194, 16), (190, 12)], 2)
    m.land(190, 7, 'keep')
    bx, by = m.snap(190, 12, 3)
    m.gate(bx, by, 'burg')
    m.blob(244, 8, 8, 5)
    m.road([(236, 34), (242, 18), (244, 8)], 2)
    kx, ky = m.snap(244, 5, 3)
    m.gate(kx, ky, 'akt2')
    keep(before, m)
    m.clear_landings()  # last: only plain foes go, they carry no saved keys
    m.move_person('krautkopf', 160, 101)  # out of the wood, by his field and the road
    return m


def objects(m):
    """Chests, foes and landmarks by cell: their order decides the keys saved games use."""
    return {(x, y): c for y in range(m.h) for x in range(m.w) for c in [m.g[y][x]] if c in G.ENEMY or c in 'C&'}


def keep(before, m):
    after = objects(m)
    lost = [p for p, c in before.items() if after.get(p) != c]
    assert not lost, f'{m.id}: late additions moved {lost[:5]}'


# ---------- the mill cellar: rats and the Grain Gobbler ----------

def rattenkeller():
    m = Area('rattenkeller', 64, 48, 'dungeon', boss='boss_kornfresser', fill='#')
    castle_hall(m, 4, 4, 22, 16, ';')
    castle_hall(m, 22, 6, 42, 14, ':')
    castle_hall(m, 42, 4, 60, 20, ';')
    castle_hall(m, 40, 20, 60, 30, ':')
    castle_hall(m, 4, 22, 30, 34, ';')
    castle_hall(m, 14, 34, 58, 44, ':')
    for (x, y) in [(22, 10), (42, 10), (50, 20), (40, 25), (20, 34)]:
        door(m, x, y, ';')
    link(m, (30, 28), (40, 28), ';', 2)
    m.put(8, 8, 'P')
    m.gate(6, 6, 'akt1')
    checkpoint(m, 50, 12, 1)
    checkpoint(m, 18, 28, 2)
    m.put(40, 39, 'B')
    chests(m, [(20, 6), (58, 6), (6, 32), (56, 42)])
    for (x, y, s) in [(16, 12, 'r5'), (32, 10, 'r3'), (52, 12, 'r6'), (50, 26, 'r4 R1'), (14, 28, 'r6'), (26, 40, 'r5')]:
        m.pack(x, y, s, 3)
    for (x0, y0, x1, y1) in [(4, 4, 22, 16), (42, 4, 60, 20), (4, 22, 30, 34), (14, 34, 58, 44)]:
        m.decor((x0 + x1) // 2, (y0 + y1) // 2, 6, 'bxh', 4)
    m.spread_decor('bxh')
    return m


# ---------- the wolves' den: the pack and its leader ----------

def wolfsbau():
    m = Area('wolfsbau', 60, 44, 'dungeon', seed=211, boss='boss_leitwolf', fill='O')
    for (x, y, rx, ry) in [(9, 8, 6, 5), (22, 12, 8, 6), (36, 8, 7, 5), (48, 14, 8, 7), (40, 26, 9, 6), (24, 30, 10, 7),
                           (10, 34, 6, 5), (46, 37, 8, 5)]:
        m.blob(x, y, rx, ry, '.', 0.25)
    m.road([(9, 8), (22, 12), (36, 8), (48, 14), (40, 26), (24, 30), (10, 34)], 2, ';', ';')
    m.road([(40, 26), (46, 37)], 2, ';', ';')
    m.put(9, 10, 'P')
    m.gate(7, 7, 'akt1')
    checkpoint(m, 36, 9, 1)
    checkpoint(m, 24, 31, 2)
    m.put(46, 37, 'B')
    chests(m, [(13, 34), (52, 12), (30, 30)])
    for (x, y, s) in [(22, 12, 'w4'), (37, 7, 'w3'), (48, 15, 'w5'), (40, 26, 'w4'), (24, 30, 'w5'), (11, 34, 'w3'), (44, 36, 'w3')]:
        m.pack(x, y, s, 4)
    for (x, y, r) in [(22, 12, 6), (48, 14, 6), (24, 30, 7), (40, 26, 6)]:
        m.decor(x, y, r, 'bxo', 4)
    # Puzzle: poachers fenced off the back of the den; the lever sits in the west cave.
    barrier(m, (33, 33), (57, 33), (44, 33), 3, 'den', (22, 33), 'Ein Hebel öffnet das Gatter der Wilderer')
    secret(m, None, (16, 41), 2.2)
    sealed(m)
    return m


def sealed(m):
    """Closed gates must actually keep the boss out, and every trigger must be reachable."""
    shut = m.reach(False)
    bx, by = next((x, y) for y in range(m.h) for x in range(m.w) if m.g[y][x] == 'B')
    assert (bx, by) not in shut, f'{m.id}: boss reachable with gates closed'
    for h, (x, y) in m.handles.items():
        if h.startswith(('lever', 'plate', 'crate')):
            assert any((x + dx, y + dy) in shut for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))), f'{m.id}: {h} unreachable'


# ---------- Castle Mumpitz: the Black Knight (end of act I) ----------

def burg():
    m = Area('burg', 72, 56, 'castle', seed=223, boss='boss_schwarzritter', fill='#')
    castle_hall(m, 4, 42, 24, 52, ':')     # gatehouse yard
    castle_hall(m, 26, 40, 46, 52, ';')    # lower hall
    castle_hall(m, 48, 36, 68, 52, ':')    # barracks
    castle_hall(m, 48, 18, 68, 34, ';')    # armoury
    castle_hall(m, 24, 18, 46, 34, ':')    # great hall
    castle_hall(m, 4, 4, 30, 16, ';')      # keep, the knight's hall
    castle_hall(m, 6, 26, 22, 36, ':')     # stable
    for (a, b) in [((24, 47), (26, 47)), ((46, 46), (48, 46)), ((58, 34), (58, 36)), ((48, 26), (46, 26)),
                   ((24, 30), (22, 30)), ((14, 36), (14, 42)), ((14, 16), (14, 26))]:
        link(m, a, b, ';', 3)
    m.put(8, 48, 'P')
    m.gate(6, 50, 'akt1')
    checkpoint(m, 36, 46, 1)
    checkpoint(m, 58, 26, 2)
    checkpoint(m, 14, 30, 3)
    m.put(17, 9, 'B')
    chests(m, [(66, 50), (66, 20), (26, 20), (6, 6)])
    for (x, y, s) in [(16, 46, 's3'), (36, 46, 'l3 s2'), (58, 44, 'l4 a2'), (58, 26, 'k2 s3'), (36, 26, 'k3 l3'), (14, 31, 's2 a2'),
                      (22, 10, 's3 k1')]:
        m.pack(x, y, s, 4)
    for (x0, y0, x1, y1) in [(26, 40, 46, 52), (48, 36, 68, 52), (48, 18, 68, 34), (24, 18, 46, 34)]:
        m.decor((x0 + x1) // 2, (y0 + y1) // 2, 6, 'bxh', 4)
    # Puzzle: the stair to the keep opens when both plates in the stable carry a crate.
    plate_gate(m, [(x, 21) for x in range(12, 17)], [(9, 29), (19, 29)], [(9, 32), (19, 32)], 'stair',
               'Zwei Druckplatten öffnen die Treppe')
    secret(m, None, (38, 10), 2.2)
    sealed(m)
    return m


# ---------- act II: the cloister valley ----------
# The monastery of Sankt Gumpert in the middle (the hub of act II); the Mönchswald west beyond
# the river; the vineyards east; the quarry north, where a cave troll took the stone pit.

W2, H2 = 240, 150
KLOSTER = (96, 76, 144, 110)  # no enemies are spread in here


def plate_barrier(m, a, b, gate_at, n, name, plates, crates, note):
    """Fence line from a to b whose n cells nearest gate_at open when every plate carries a crate."""
    cells = sorted(m.line_cells([a, b], 1.2))
    for (x, y) in cells:
        if m.inb(x, y) and (x, y) not in m.locked and m.get(x, y) not in '#O%~':
            m.set(x, y, 'W')
    on = [(x, y) for (x, y) in cells if m.get(x, y) == 'W']
    on.sort(key=lambda p: (p[0] - gate_at[0]) ** 2 + (p[1] - gate_at[1]) ** 2)
    plate_gate(m, on[:n], plates, crates, name, note)
    # Keep trees and rocks out of the gate's view, so the fence reads as the way on.
    for (gx, gy) in on[:n]:
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                m.locked.add((gx + dx, gy + dy))


def cave_mouth(m, near):
    """Tile right in front of the cave landmark nearest `near` (one step down on screen): the
    cave's gate goes there, so the hero walks in through the opening and no door is drawn."""
    (x, y) = min((k for k, v in m.lm.items() if v.split('@')[0] == 'cave'),
                 key=lambda k: (k[0] - near[0]) ** 2 + (k[1] - near[1]) ** 2)
    assert m.get(x + 1, y + 1) not in 'O#%TtoW~', f'{m.id}: cave mouth at {x + 1},{y + 1} is blocked'
    return (x + 1, y + 1)


def move_gate(m, old, new):
    """Moves a gate placed earlier (so the random parts of the area stay as they were)."""
    m.gate_to[new] = m.gate_to.pop(old)
    m.put(*old, m.get(*new))
    m.put(*new, 'E')


def shut_off(m, x, y):
    """With every puzzle gate closed, (x, y) must be out of reach (the puzzle is not optional)."""
    assert (x, y) not in m.reach(False), f'{m.id}: {(x, y)} reachable with gates closed'


def akt2():
    m = Area('akt2', W2, H2, 'meadow', seed=331)
    m.regions = [(*KLOSTER, 'Kloster Sankt Gumpert', 'St Gumpert\'s Abbey', False),
                 (80, 0, 186, 62, 'Der Steinbruch', 'The Quarry', False),
                 (0, 0, 74, H2, 'Der Mönchswald', 'The Monks\' Wood', True),
                 (166, 0, W2, H2, 'Die Weinberge', 'The Vineyards', False),
                 (0, 0, W2, H2, 'Das Klostertal', 'The Cloister Valley', False)]
    # Open valley floor around the abbey, with side meadows.
    for (x, y, rx, ry) in [(120, 96, 36, 26), (120, 132, 14, 12), (150, 120, 16, 10), (90, 124, 14, 9)]:
        m.blob(x, y, rx, ry)
    # Mönchswald (west, beyond the river).
    for (x, y, rx, ry) in [(50, 92, 16, 12), (28, 70, 14, 12), (30, 112, 14, 10), (16, 40, 11, 9), (44, 30, 10, 8), (52, 132, 12, 8)]:
        m.blob(x, y, rx, ry)
    # Vineyards (east).
    for (x, y, rx, ry) in [(188, 96, 18, 13), (214, 68, 15, 11), (208, 122, 15, 10), (226, 98, 10, 9), (186, 50, 10, 8)]:
        m.blob(x, y, rx, ry)
    for (x, y) in [(180, 90), (194, 104), (204, 116), (216, 126), (208, 62), (222, 74)]:
        m.blob(x, y, 4, 2, '"', 0.05)  # vine rows
    # Quarry (north): open pit, the troll's corner beyond a fence.
    for (x, y, rx, ry) in [(120, 42, 22, 13), (98, 20, 14, 10), (124, 16, 12, 8), (110, 30, 8, 5)]:
        m.blob(x, y, rx, ry, ',')  # bare stone dust, no grass
    m.blob(160, 18, 11, 8, ',')  # the troll's corner
    m.river([(78, 0), (72, 50), (80, 96), (74, 150)], 5)
    # Roads: abbey doors out in four directions.
    m.road([(120, 149), (120, 108)], 3)
    m.road([(120, 78), (120, 42), (96, 20)], 3)
    m.road([(120, 42), (122, 16)], 2)
    m.road([(136, 34), (150, 24), (160, 18)], 3)
    m.road([(98, 93), (50, 92), (28, 70), (16, 40), (44, 30)], 3)
    m.road([(50, 92), (30, 112), (52, 132)], 2)
    m.road([(142, 93), (188, 96), (214, 68), (186, 50)], 3)
    m.road([(188, 96), (226, 98)], 2)
    m.road([(188, 96), (208, 122), (150, 120)], 2)
    m.road([(120, 132), (90, 124)], 2)
    # The abbey: a walled yard with four gates.
    m.rect(98, 78, 142, 108, ':', '%', enclose=True)
    for (x, y) in [(120, 108), (119, 108), (121, 108), (120, 78), (119, 78), (121, 78), (98, 93), (98, 92), (98, 94),
                   (142, 93), (142, 92), (142, 94)]:
        door(m, x, y, ':')
    # Cloister garden and the herb beds: green squares in the paved yard.
    m.rect(104, 88, 114, 98, '`')
    m.rect(126, 86, 136, 92, '"')
    for (x, y, k) in [(120, 93, 'well'), (106, 84, 'house_a'), (134, 84, 'house_b'), (106, 102, 'house_c'),
                      (136, 102, 'barrels'), (112, 98, 'stall'), (128, 98, 'stall'), (132, 88, 'sacks')]:
        m.land(x, y, k)
    m.put(120, 140, 'P')
    m.gate(120, 146, 'akt1')
    m.npc('abt', 116, 88)
    m.npc('hopfen', 130, 102)
    m.npc('traudl', 182, 92)
    m.npc('quaderbart', 112, 46)
    # Camps to free (posts 0 and 1: story/areas.ts) and the quarry landmarks.
    for (x, y, k) in [(208, 64, 'camp_tent'), (220, 64, 'camp_tent'), (214, 74, 'flag_down'), (206, 72, 'cart_empty')]:
        m.land(x, y, k)
    m.post(214, 68, 10, 'Söldnerlager', 'Mercenary camp')
    m.pack(214, 68, 'l4 a2', 6)
    for (x, y, k) in [(24, 108, 'camp_tent'), (36, 108, 'camp_tent'), (30, 118, 'flag_down')]:
        m.land(x, y, k)
    m.post(30, 112, 9, 'Wildererlager', "Poachers' camp")
    m.pack(30, 112, 'a4 w2', 6)
    for (x, y, k) in [(104, 36, 'boulder'), (134, 48, 'boulder'), (92, 16, 'cart_empty'), (126, 40, 'woodpile')]:
        m.land(x, y, k)
    m.land(160, 11, 'cave')
    gx, gy = m.snap(161, 15, 3)  # moved into the cave mouth at the end (keeps the random parts)
    m.gate(gx, gy, 'trollhoehle')
    checkpoint(m, 120, 60, 1)
    checkpoint(m, 50, 90, 2)
    checkpoint(m, 188, 100, 3)
    checkpoint(m, 134, 32, 4)
    # Puzzle: the quarry fence opens when two crates of rubble stand on the plates.
    plate_barrier(m, (146, 4), (146, 40), (146, 28), 3, 'quarry', [(98, 15), (124, 12)], [(98, 19), (124, 16)],
                  'Zwei Kisten auf den Platten öffnen den Zaun')
    shut_off(m, gx, gy)
    # Hidden pockets: behind the waterfall rocks in the wood and in the vineyard wall.
    secret(m, None, (6, 86), 2.2)
    secret(m, None, (236, 120), 2.2)
    chests(m, [(16, 40), (44, 30), (52, 134), (226, 98), (186, 50), (90, 124), (96, 18), (168, 22)])
    for (x, y, s) in [(160, 18, 'R1 l3'), (122, 16, 'l3 a1'), (96, 20, 'l3'), (28, 70, 'w4'), (16, 40, 'w3 a1'),
                      (52, 132, 'a3'), (226, 98, 'q4'), (208, 122, 'l3 q1'), (186, 50, 'l2 a2'), (150, 120, 'p4 q2')]:
        m.pack(x, y, s, 5)

    def foes(x0, x1, y0, y1):
        kx0, ky0, kx1, ky1 = KLOSTER
        return lambda x, y: x0 <= x < x1 and y0 <= y < y1 and not (kx0 - 8 <= x < kx1 + 8 and ky0 - 8 <= y < ky1 + 8) \
            and not (106 <= x < 134 and y >= 126)

    m.populate('wwaa', 10, (3, 4), 14, where=foes(0, 74, 0, H2))
    m.populate('llpq', 10, (3, 4), 14, where=foes(166, W2, 0, H2))
    m.populate('llm', 11, (2, 3), 14, where=foes(80, 146, 0, 62))
    m.populate('mpq', 12, (2, 3), 16, where=foes(74, 166, 62, H2))
    for (x, y, r, n) in [(50, 92, 12, 12), (28, 70, 10, 10), (30, 112, 10, 8), (16, 40, 8, 6), (52, 132, 9, 8)]:
        m.decor(x, y, r, 'TtTtob', n)
    for (x, y, r, n) in [(188, 96, 12, 10), (214, 68, 10, 6), (208, 122, 10, 8)]:
        m.decor(x, y, r, 'tTo', n)
    for (x, y, r, n) in [(120, 42, 14, 10), (96, 20, 8, 6)]:
        m.decor(x, y, r, 'ob', n)
    m.forest_edges('TTt', 0.5)
    m.kreuz('kreuz_kloster', 112, 112)
    m.kreuz('kreuz_soeldner', 200, 80)
    m.kreuz('kreuz_wilderer', 44, 104)
    mouth = cave_mouth(m, (160, 11))
    move_gate(m, (gx, gy), mouth)
    shut_off(m, *mouth)
    m.clear_landings()
    return m


# ---------- the troll cave: end of act II ----------

def trollhoehle():
    m = Area('trollhoehle', 64, 50, 'dungeon', seed=347, boss='boss_hoehlentroll', fill='O')
    for (x, y, rx, ry) in [(8, 42, 6, 5), (20, 34, 9, 6), (38, 40, 9, 6), (54, 30, 7, 8), (40, 18, 10, 7), (20, 14, 9, 7),
                           (8, 24, 5, 5), (50, 8, 8, 5)]:
        m.blob(x, y, rx, ry, '.', 0.25)
    m.road([(8, 42), (20, 34), (38, 40), (54, 30), (40, 18), (20, 14), (8, 24)], 2, ';', ';')
    m.road([(40, 18), (50, 8)], 2, ';', ';')
    m.put(9, 44, 'P')
    m.gate(6, 45, 'akt2')
    checkpoint(m, 38, 41, 1)
    checkpoint(m, 40, 19, 2)
    m.put(51, 7, 'B')
    chests(m, [(8, 24), (56, 36), (22, 10)])
    for (x, y, s) in [(20, 34, 'r4'), (38, 40, 'r3 a2'), (54, 30, 'R1 r2'), (40, 18, 'a3 r3'), (20, 14, 'R1 a1'), (8, 24, 'r4'),
                      (48, 9, 'r3')]:
        m.pack(x, y, s, 4)
    for (x, y, r) in [(20, 34, 6), (38, 40, 6), (40, 18, 7), (20, 14, 6)]:
        m.decor(x, y, r, 'bxo', 4)
    # Puzzle: the troll walled his lair in with a fence; the winch lever lies in the west cave.
    barrier(m, (28, 12), (63, 12), (46, 12), 3, 'lair', (10, 22), 'Ein Hebel öffnet das Gatter vor dem Trollnest')
    secret(m, None, (60, 46), 2.2)
    sealed(m)
    return m


AREAS = [('STORY_AKT1', akt1), ('STORY_RATTENKELLER', rattenkeller), ('STORY_WOLFSBAU', wolfsbau), ('STORY_BURG', burg),
         ('STORY_AKT2', akt2), ('STORY_TROLLHOEHLE', trollhoehle)]


def main():
    parts = ['// Generated by tools/genstory.py. Edit the specs there, not this file.',
             '// Legend: see engine/map.ts. Gates are the "E" cells in order of appearance.',
             'import type { MapDef } from "../engine/map";', '']
    for const, fn in AREAS:
        m = fn()
        m.clear_gates()
        m.clear_people()
        m.free_levers()
        m.check()
        m.check_people()
        m.lush()
        parts.append(m.ts(const))
        parts.append('')
        n_en = sum(c in G.ENEMY for row in m.g for c in row)
        print(f'{m.id:14s} {m.w}x{m.h} enemies={n_en} gates={len(m.gate_to)} people={len(m.people)}')
    parts.append('export const STORY_MAPS: MapDef[] = [' + ', '.join(c for c, _ in AREAS) + '];')
    with open(OUT, 'w') as f:
        f.write('\n'.join(parts) + '\n')


if __name__ == '__main__':
    main()
