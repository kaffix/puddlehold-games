#!/usr/bin/env python3
"""Builds the large mission maps (src/maps/campaign.ts) from layout specs.

    python3 tools/genmaps.py

Each map is a chain of wide areas joined by roads, in the spirit of Minecraft Dungeons and
Diablo II: open fields with side paths, loot pockets, a secret and one or two puzzles that
gate the way on. Generation is seeded, so the output only changes when a spec changes.
The result is checked: every checkpoint, chest, lever and the exit must be reachable with
all gates open, and the exit must NOT be reachable while the puzzle gates are shut.
"""
import collections
import json
import math
import os
import random

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'maps', 'campaign.ts')

WALKABLE = set('.,:;"\'=S-|')
BLOCK = set('#OWH%~$+') | set('CbhfxTouvnKID') | set('GJZNQXiy')
# Objects of the new worlds a hero walks over (defend banner, escort start, map scrap, mine cart).
WALK_OBJ = set('VFMU')
# Objects a hero uses from a neighbouring tile.
USE_OBJ = set('CLKQNXJGZ')
ENEMY = set('prlamwqkRsY')


class Map:
    def __init__(self, mid, w, h, theme, goal='exit', seed=1, boss=None, dark=False, fill='O', mods=(), enemies=None, escape=None):
        self.id, self.w, self.h, self.theme, self.goal = mid, w, h, theme, goal
        self.boss, self.dark = boss, dark
        self.fill, self.mods, self.enemies, self.escape = fill, list(mods), enemies or {}, escape
        self.waves = {}  # banner handle -> (waves, duel)
        self.g = [[fill] * w for _ in range(h)]
        self.r = random.Random(seed)
        self.wires = []  # (trigger handles, target handles, mode, comment)
        self.handles = {}  # handle -> (x, y)
        self.locked = set()  # cells decoration must not touch
        self.gates = []  # handles of gates that block progress

    # ---------- cells ----------
    def inb(self, x, y):
        return 0 < x < self.w - 1 and 0 < y < self.h - 1

    def get(self, x, y):
        return self.g[y][x] if 0 <= x < self.w and 0 <= y < self.h else 'O'

    def set(self, x, y, c, force=False):
        if not self.inb(x, y):
            return
        if (x, y) in self.locked and not force:
            return
        self.g[y][x] = c

    def put(self, x, y, c, handle=None):
        self.set(x, y, c, force=True)
        self.locked.add((x, y))
        if handle:
            self.handles[handle] = (x, y)
        return handle

    # ---------- shapes ----------
    def blob(self, cx, cy, rx, ry, ground='.', rough=0.18):
        """Rounded area with a wobbly edge."""
        k = [self.r.uniform(0, math.tau) for _ in range(3)]
        for y in range(int(cy - ry - 3), int(cy + ry + 4)):
            for x in range(int(cx - rx - 3), int(cx + rx + 4)):
                a = math.atan2(y - cy, x - cx)
                wob = 1 + rough * (math.sin(3 * a + k[0]) * 0.5 + math.sin(5 * a + k[1]) * 0.3 + math.sin(8 * a + k[2]) * 0.2)
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= wob * wob:
                    if self.get(x, y) in BLOCK - set('~') or self.get(x, y) in '.,':
                        self.set(x, y, ground)

    def rect(self, x0, y0, x1, y1, ground='.', wall=None, enclose=False):
        """Filled room. With enclose=True the wall replaces whatever was there (a sealed compound)."""
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                edge = x in (x0, x1) or y in (y0, y1)
                if wall and edge:
                    if enclose or self.get(x, y) not in WALKABLE:
                        self.set(x, y, wall)
                else:
                    self.set(x, y, ground)

    def line_cells(self, pts, width):
        cells = set()
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
            for i in range(n + 1):
                t = i / n
                x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                r = width / 2
                for yy in range(int(y - r - 1), int(y + r + 2)):
                    for xx in range(int(x - r - 1), int(x + r + 2)):
                        if (xx + 0.5 - x - 0.5) ** 2 + (yy + 0.5 - y - 0.5) ** 2 <= r * r:
                            cells.add((xx, yy))
        return cells

    def road(self, pts, width=3, ground=',', edge='.'):
        """Walkable road; over water it becomes a plank bridge."""
        inner = self.line_cells(pts, width)
        outer = self.line_cells(pts, width + 2)
        # Roads never cut built walls (palisade, hedge, stone): those need a gate.
        built = 'D$WH%' + ('' if self.fill == '#' else '#')
        for (x, y) in outer - inner:
            if self.get(x, y) in ('O#Ttob' if self.fill == '#' else 'OTtob'):
                self.set(x, y, edge)
        for (x, y) in inner:
            c = self.get(x, y)
            if c in '~S+':
                if c in '~+':
                    self.set(x, y, '=')
            elif c not in built:
                self.set(x, y, ground)

    def river(self, pts, width=4):
        for (x, y) in self.line_cells(pts, width):
            if self.inb(x, y) and (x, y) not in self.locked:
                self.set(x, y, '~')

    def wall_line(self, pts, c='W'):
        for (x, y) in self.line_cells(pts, 1.2):
            if self.inb(x, y) and self.get(x, y) in WALKABLE | set('~T t o') and (x, y) not in self.locked:
                self.set(x, y, c)

    # ---------- content ----------
    def free(self, x, y):
        return self.inb(x, y) and self.get(x, y) in '.,:;"\'' and (x, y) not in self.locked

    def open_spot(self, x, y):
        """Free cell whose 8 neighbours are walkable: a prop there never closes a passage."""
        if not self.free(x, y):
            return False
        if any(self.get(x + dx, y + dy) == '$' for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
            return False
        return all(self.get(x + dx, y + dy) in WALKABLE for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy)

    def snap(self, x, y, r=6):
        """Nearest open cell to (x, y), so hand-placed things never end up inside rock."""
        if self.open_spot(x, y) or (self.free(x, y) and self.get(x, y) not in 'O#%'):
            return (x, y)
        best = None
        for yy in range(y - r, y + r + 1):
            for xx in range(x - r, x + r + 1):
                if self.open_spot(xx, yy):
                    d = (xx - x) ** 2 + (yy - y) ** 2
                    if best is None or d < best[0]:
                        best = (d, (xx, yy))
        assert best, f'{self.id}: nothing open near {x},{y}'
        return best[1]

    def near(self, cx, cy, r, pred):
        cells = [(x, y) for y in range(int(cy - r), int(cy + r) + 1) for x in range(int(cx - r), int(cx + r) + 1)
                 if (x - cx) ** 2 + (y - cy) ** 2 <= r * r and pred(x, y)]
        self.r.shuffle(cells)
        return cells

    def pack(self, cx, cy, spec, r=4, reach=None):
        """Enemy group, e.g. 'p4 a2'."""
        cells = self.near(cx, cy, r, lambda x, y: self.open_spot(x, y) and (reach is None or (x, y) in reach))
        for part in spec.split():
            ch, n = part[0], int(part[1:] or 1)
            for _ in range(n):
                if cells:
                    x, y = cells.pop()
                    self.put(x, y, ch)

    def decor(self, cx, cy, r, chars, n):
        cells = self.near(cx, cy, r, self.open_spot)
        for _ in range(n):
            if not cells:
                return
            x, y = cells.pop()
            if self.get(x, y) == ',':
                continue  # keep roads clear
            self.set(x, y, self.r.choice(chars))

    def forest_edges(self, chars='TTt', density=0.35):
        """Trees along the rims of open ground so areas read as clearings."""
        for y in range(1, self.h - 1):
            for x in range(1, self.w - 1):
                if self.g[y][x] != '.' or (x, y) in self.locked:
                    continue
                rim = sum(self.get(x + dx, y + dy) == 'O' for dx in (-1, 0, 1) for dy in (-1, 0, 1))
                if rim >= 2 and self.r.random() < density and self.open_ring(x, y) and not any(self.get(x + dx, y + dy) == '$' for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                    self.g[y][x] = self.r.choice(chars)

    def open_ring(self, x, y):
        # A rim prop may only touch rock on one side, never split two walkable cells.
        ring = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
        vals = [self.get(x + dx, y + dy) in WALKABLE for dx, dy in ring]
        changes = sum(vals[i] != vals[(i + 1) % 8] for i in range(8))
        return changes <= 2

    def populate(self, mix, spacing=8, size=(3, 5), safe=14):
        """Extra enemy groups spread over all open ground, so areas never feel empty."""
        start = next((x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == 'P')
        taken = [(x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] in ENEMY]
        reach = self.reach(True)
        cells = [(x, y) for y in range(2, self.h - 2, 3) for x in range(2, self.w - 2, 3) if self.open_spot(x, y) and (x, y) in reach]
        self.r.shuffle(cells)
        for (x, y) in cells:
            if (x - start[0]) ** 2 + (y - start[1]) ** 2 < safe * safe:
                continue
            if any((x - a) ** 2 + (y - b) ** 2 < spacing * spacing for a, b in taken):
                continue
            room = sum(self.open_spot(x + dx, y + dy) for dx in range(-3, 4) for dy in range(-3, 4))
            if room < 20:
                continue
            n = self.r.randint(*size)
            spec = ' '.join(f'{self.r.choice(mix)}1' for _ in range(n))
            self.pack(x, y, spec, 3, reach)
            taken.append((x, y))

    def furnish(self, x0, y0, x1, y1, every=6):
        """Braziers along the walls and a few barrels and crates in the corners of a hall."""
        for x in range(x0 + 2, x1 - 1, every):
            for y in (y0 + 1, y1 - 1):
                wy = y0 if y == y0 + 1 else y1
                if any(self.get(x + d, wy) != '%' for d in (-1, 0, 1)):
                    continue  # never in front of a door
                if self.open_spot(x, y + (1 if y == y0 + 1 else -1)) and self.free(x, y):
                    self.set(x, y, 'x')
        for (cx, cy) in ((x0 + 1, y0 + 1), (x1 - 1, y0 + 1), (x0 + 1, y1 - 1), (x1 - 1, y1 - 1)):
            if self.r.random() < 0.6:
                for (x, y) in [(cx, cy), (cx + (1 if cx == x0 + 1 else -1), cy)]:
                    if self.free(x, y) and all(self.get(x + dx, y + dy) in WALKABLE | set('%#bcx') for dx in (-1, 0, 1) for dy in (-1, 0, 1)) \
                            and not any(self.get(x + dx, y + dy) in ':;=' and (x + dx, y + dy) != (x, y) and self.get(x + 2 * dx, y + 2 * dy) in '%#' for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy):
                        self.set(x, y, self.r.choice('bcb'))

    def wire(self, triggers, targets, mode=None, note='', blocks=True):
        self.wires.append((triggers, targets, mode, note))
        if blocks:
            self.gates += [t for t in targets if t.startswith('gate')]

    # ---------- checks ----------
    def reach(self, gates_open=True, extra_block=()):
        start = next((x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == 'P')
        closed = set() if gates_open else {self.handles[h] for h in self.gates}

        def ok(x, y):
            if (x, y) in closed or (x, y) in extra_block:
                return False
            c = self.get(x, y)
            return c in WALKABLE or c in ENEMY or c in WALK_OBJ or c in 'P123456789E_LB^*AD' or (c == 'I')
        seen = {start}
        q = collections.deque([start])
        while q:
            x, y = q.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (x + dx, y + dy)
                if n not in seen and ok(*n):
                    seen.add(n)
                    q.append(n)
        return seen

    def clear_exit(self):
        """Clear trees, rocks and forest in front of the exit portal so it is never hidden.

        On screen, cells with a larger x + y are drawn over the portal; the ones within a few
        columns of it (x - y) would cover it. Castle walls stay; the renderer fades those.
        """
        ex, ey = next((x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == 'E')
        around = [self.get(ex + dx, ey + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))]
        ground = next((c for c in '.:;,' if c in around), '.')
        def clearable(x, y):
            return self.inb(x, y) and (x, y) not in self.locked and self.g[y][x] in 'OTtoy'
        for y in range(ey - 4, ey + 5):
            for x in range(ex - 4, ex + 5):
                if (x - ex) + (y - ey) >= 0 and (x - ex) ** 2 + (y - ey) ** 2 <= 10.5 and clearable(x, y):
                    self.g[y][x] = ground
        # No lone rock or tree left sticking into the clearing.
        for y in range(ey - 5, ey + 6):
            for x in range(ex - 5, ex + 6):
                if clearable(x, y) and sum(self.get(x + dx, y + dy) in 'OTtoy' for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))) <= 1:
                    self.g[y][x] = ground

    def free_levers(self):
        """Move a lever or cage that stands right behind a wall, where the wall would hide it.

        A wall one or two cells further down the screen (larger x + y) covers the lever, so it is
        moved to the nearest open cell reachable without passing a gate or a wall.
        """
        def hidden(x, y):
            return any(self.get(x + dx, y + dy) in '#%OWH' for dx, dy in ((1, 0), (0, 1), (1, 1), (2, 0), (0, 2)))

        for h, (lx, ly) in list(self.handles.items()):
            c = self.g[ly][lx]
            if c not in 'LX' or not hidden(lx, ly):
                continue
            gates = {self.handles[g] for g in self.gates}
            seen, q, best = {(lx, ly)}, collections.deque([(lx, ly, 0)]), None
            while q:
                x, y, d = q.popleft()
                if d and self.open_spot(x, y) and not hidden(x, y):
                    best = (x, y)
                    break
                if d >= 6:
                    continue
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    n = (x + dx, y + dy)
                    if n not in seen and n not in gates and self.get(*n) in WALKABLE:
                        seen.add(n)
                        q.append((n[0], n[1], d + 1))
            if not best:
                continue
            self.locked.discard((lx, ly))
            self.g[ly][lx] = next((c for c in (self.get(lx - 1, ly), self.get(lx, ly - 1)) if c in '.,:;'), '.')
            self.put(best[0], best[1], c, h)

    def check(self):
        seen = self.reach(True)
        bad = []
        for y in range(self.h):
            for x in range(self.w):
                c = self.g[y][x]
                if c in 'E123456789_B' or c in ENEMY or c in WALK_OBJ:
                    if (x, y) not in seen:
                        bad.append((c, x, y))
                elif c in USE_OBJ:
                    if not any((x + dx, y + dy) in seen for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                        bad.append((c, x, y))
        # Chests behind secrets are allowed to be unreachable without breaking the wall.
        secret = {(x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == '$'}
        if bad and secret:
            seen2 = self.reach(True)
            for (sx, sy) in secret:
                self.g[sy][sx] = '.'
            seen2 = self.reach(True)
            for (sx, sy) in secret:
                self.g[sy][sx] = '$'
            bad = [b for b in bad if not ((b[1], b[2]) in seen2 or any((b[1] + dx, b[2] + dy) in seen2 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))))]
        assert not bad, f'{self.id}: unreachable {bad[:12]}'
        if self.gates:
            shut = self.reach(False)
            ex = next((x, y) for y in range(self.h) for x in range(self.w) if self.g[y][x] == 'E')
            assert ex not in shut, f'{self.id}: exit reachable with gates shut'

    # ---------- output ----------
    def keyed(self):
        """Handles -> map keys like D0, L1 (order of appearance, row by row)."""
        count = collections.Counter()
        key_at = {}
        for y in range(self.h):
            for x in range(self.w):
                c = self.g[y][x]
                if c in 'LD_*^AKQNZVXGJMU':
                    key_at[(x, y)] = f'{c}{count[c]}'
                    count[c] += 1
        def k(h):
            if h in ('S', 'ESC'):
                return h
            return key_at[self.handles[h]]
        return k

    def ts(self, const):
        k = self.keyed()
        lines = [f'export const {const}: MapDef = {{', f'  id: "mission.{self.id}",', f'  theme: "{self.theme}",', f'  goal: "{self.goal}",']
        if self.boss:
            lines.append(f'  boss: "{self.boss}",')
        if self.dark:
            lines.append('  dark: true,')
        if self.mods:
            lines.append(f'  mods: {json.dumps(self.mods)},')
        if self.escape:
            lines.append(f'  escape: {self.escape},')
        if self.enemies:
            lines.append('  enemies: { ' + ', '.join(f'{c}: "{e}"' for c, e in self.enemies.items()) + ' },')
        if self.waves:
            lines.append('  waves: {')
            for h, (waves, duel) in self.waves.items():
                d = ', duel: true' if duel else ''
                lines.append(f'    {k(h)}: {{ waves: {json.dumps(waves)}{d} }},')
            lines.append('  },')
        lines.append('  wires: [')
        for trig, targ, mode, note in self.wires:
            t = ', '.join(f'"{k(h)}"' for h in trig)
            g = ', '.join(f'"{k(h)}"' for h in targ)
            m = f', mode: "{mode}"' if mode else ''
            lines.append(f'    {{ triggers: [{t}], targets: [{g}]{m} }}, // {note}')
        lines.append('  ],')
        lines.append('  rows: [')
        for row in self.g:
            lines.append('    ' + json.dumps(''.join(row)) + ',')
        lines.append('  ],')
        lines.append('};')
        return '\n'.join(lines)


# ---------- set pieces ----------

def lever_gate(m, gates, lever_xy, name, note):
    """Gate cells (already in a wall) opened by a lever."""
    hs = []
    for i, (x, y) in enumerate(gates):
        hs.append(m.put(x, y, 'D', f'gate.{name}.{i}'))
    lv = m.put(*m.snap(*lever_xy), 'L', f'lever.{name}')
    m.wire([lv], hs, note=note)


def barrier(m, a, b, gate_at, n, name, lever_xy, note, c='W'):
    """Wall line from a to b with n gate cells closest to gate_at, opened by a lever."""
    cells = sorted(m.line_cells([a, b], 1.2))
    for (x, y) in cells:
        if m.inb(x, y) and (x, y) not in m.locked and m.get(x, y) not in '#O%~':
            m.set(x, y, c)
    on = [(x, y) for (x, y) in cells if m.get(x, y) == c]
    on.sort(key=lambda p: (p[0] - gate_at[0]) ** 2 + (p[1] - gate_at[1]) ** 2)
    lever_gate(m, on[:n], lever_xy, name, note)


def plate_gate(m, gates, plates, crates, name, note):
    hs = [m.put(x, y, 'D', f'gate.{name}.{i}') for i, (x, y) in enumerate(gates)]
    ps = [m.put(x, y, '_', f'plate.{name}.{i}') for i, (x, y) in enumerate(plates)]
    for i, (x, y) in enumerate(crates):
        m.put(x, y, 'K', f'crate.{name}.{i}')
        # keep the push lanes free
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            m.locked.add((x + dx, y + dy))
    m.wire(ps, hs, 'all' if len(ps) > 1 else None, note)


def secret(m, _hint, room_center, r=2.2, chests=1, ground='.'):
    """Treasure pocket behind a cracked wall: sealed all round, one '$' door, tunnelled to open ground."""
    cx, cy = room_center
    outside = [(x, y) for y in range(m.h) for x in range(m.w)
               if m.g[y][x] in WALKABLE and (x - cx) ** 2 + (y - cy) ** 2 > (r + 2) ** 2]
    tx, ty = min(outside, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)
    d2 = lambda x, y: (x - cx) ** 2 + (y - cy) ** 2
    ring = [(x, y) for (x, y) in m.near(cx, cy, r + 1.5, lambda x, y: True) if d2(x, y) > r * r and m.inb(x, y)]
    seal = collections.Counter(m.get(x, y) for (x, y) in ring if m.get(x, y) in '#O%').most_common(1)
    seal = seal[0][0] if seal else 'O'
    m.blob(cx, cy, r, r * 0.8, ground, rough=0.1)
    core = {(x, y) for (x, y) in m.near(cx, cy, r + 0.5, lambda x, y: True) if m.get(x, y) in WALKABLE}
    # Pick the treasure spots before the pocket is locked, otherwise no cell counts as free.
    cells = m.near(cx, cy, max(r - 0.8, 1.3), m.free)
    for _ in range(chests):
        if cells:
            m.put(*cells.pop(), 'C')
    # Tunnel with 4-connected steps: a diagonal-only step would leave the pocket sealed.
    line = []
    x, y = int(round(cx)), int(round(cy))
    while (x, y) != (tx, ty):
        if abs(tx - x) >= abs(ty - y):
            x += 1 if tx > x else -1
        else:
            y += 1 if ty > y else -1
        if m.inb(x, y):
            line.append((x, y))
    door = next(((x, y) for (x, y) in line if (x, y) not in core), None)
    tunnel = []
    if door:
        for (x, y) in line[line.index(door) + 1:]:
            if m.get(x, y) in WALKABLE and (x, y) not in m.locked:
                break
            tunnel.append((x, y))
    # Seal every other opening so the only way in is through the cracked wall.
    for (x, y) in ring:
        if (x, y) == door or (x, y) in tunnel or (x, y) in core:
            continue
        if any((x + dx, y + dy) in core for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            m.put(x, y, seal)
    for (x, y) in tunnel:
        m.put(x, y, ground)
    for (x, y) in m.near(cx, cy, r + 1, lambda x, y: True):
        m.locked.add((x, y))
    if door:
        m.put(*door, '$')


def traps(m, cells, ch, lever_xy=None, name='traps', note=''):
    hs = [m.put(x, y, ch, f'trap.{name}.{i}') for i, (x, y) in enumerate(cells)]
    if lever_xy:
        lv = m.put(*lever_xy, 'L', f'lever.{name}')
        m.wire([lv], hs, note=note, blocks=False)


def checkpoint(m, x, y, n):
    m.put(x, y, str(n))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            m.locked.add((x + dx, y + dy))


def chests(m, spots):
    for x, y in spots:
        m.put(*m.snap(x, y), 'C')


# ---------- the road to the castle ----------

def puddle_fields():
    m = Map('puddle_fields', 96, 72, 'meadow', seed=11)
    # Areas: start meadow (NW) -> flooded fields (centre, sluice) -> farmstead (S) -> outpost (E) -> exit road (SE)
    m.blob(12, 12, 10, 8)
    m.blob(30, 16, 12, 9)
    m.blob(52, 14, 14, 9)
    m.blob(44, 36, 16, 12)
    m.blob(20, 44, 12, 10)
    m.blob(72, 36, 12, 12)
    m.blob(78, 58, 14, 10)
    m.blob(52, 60, 12, 8)
    m.blob(84, 14, 8, 6)  # side meadow with chest
    # flooded band across the middle with a drainable ford
    m.river([(4, 26), (24, 28), (40, 25), (60, 27), (70, 22), (92, 22)], 5)
    for y in range(22, 31):
        for x in range(40, 46):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    m.road([(6, 10), (20, 14), (34, 16), (42, 20), (43, 32), (44, 40), (60, 38), (72, 36), (78, 50), (82, 60), (88, 64)], 3)
    m.road([(43, 32), (30, 40), (20, 44)], 2, ':')
    m.road([(52, 14), (70, 12), (84, 14)], 2)
    m.road([(78, 58), (60, 62), (52, 60)], 2)
    # sluice lever on the north bank
    lv = m.put(36, 20, 'L', 'lever.sluice')
    m.wire([lv], ['S'], note='the sluice lever drains the ford', blocks=False)
    # outpost palisade around the east area with a two-wing gate, opened from the farmstead
    for y in range(26, 49):
        m.set(62, y, 'W', force=False)
    for x in range(62, 86):
        m.set(x, 26, 'W')
        m.set(x, 48, 'W')
    for y in range(26, 49):
        m.set(85, y, 'W')
    # inner of outpost back to grass
    m.rect(63, 27, 84, 47, '.')
    m.road([(62, 38), (72, 36), (73, 47)], 3)
    lever_gate(m, [(62, 37), (62, 38)], (16, 48), 'outpost', 'outpost gate, lever in the farmstead')
    lever_gate(m, [(73, 48), (74, 48)], (82, 30), 'outpost_back', 'outpost back gate')
    m.set(72, 48, 'W', force=True); m.set(75, 48, 'W', force=True)
    m.road([(73, 48), (78, 56)], 3)
    # start, checkpoints, exit
    m.put(8, 9, 'P')
    checkpoint(m, 34, 15, 1)
    checkpoint(m, 42, 36, 2)
    checkpoint(m, 70, 40, 3)
    m.put(90, 64, 'E')
    # loot
    chests(m, [(86, 13), (14, 50), (66, 30), (54, 63)])
    secret(m, (24, 34), (20, 34), 2.4, 1)
    # enemies
    for (x, y, s) in [(26, 12, 'p3 q2'), (50, 12, 'p4 r3'), (58, 18, 'p3 a1'), (46, 40, 'p4 q3'), (20, 42, 'p3 a2 r2'),
                      (36, 40, 'w2'), (68, 32, 'l2 a2'), (78, 40, 'l3 p3'), (72, 44, 'k1 l1'), (80, 56, 'l2 a2 p2'),
                      (56, 60, 'w3'), (86, 16, 'q3'), (12, 16, 'r3')]:
        m.pack(x, y, s)
    # decor
    for (x, y, r, n) in [(12, 12, 9, 10), (30, 16, 10, 10), (52, 14, 12, 14), (44, 36, 14, 16), (20, 44, 10, 10), (78, 58, 12, 14), (52, 60, 10, 8)]:
        m.decor(x, y, r, 'TtTo', n)
    m.decor(72, 36, 10, 'vhbx', 10)
    m.decor(20, 44, 9, 'hhfb', 8)
    m.populate('ppqrla', 7, (3, 5))
    m.forest_edges()
    return m


def crookbrook():
    m = Map('crookbrook', 100, 74, 'forest', seed=23)
    # Brook valley with the mill (W) -> forest trail (N) -> lumber camp (E) -> saw lane -> exit
    m.blob(10, 60, 9, 8)
    m.blob(24, 50, 13, 10)
    m.blob(22, 28, 12, 10)
    m.blob(42, 14, 14, 9)
    m.blob(64, 18, 12, 10)
    m.blob(80, 32, 14, 12)
    m.blob(64, 50, 14, 11)
    m.blob(86, 62, 10, 8)
    m.blob(44, 40, 8, 7)
    m.river([(30, 2), (34, 20), (36, 38), (32, 56), (36, 72)], 4)
    m.road([(8, 62), (22, 52), (24, 40), (22, 28), (34, 18), (44, 14), (64, 18), (78, 28), (80, 40), (66, 50), (80, 60), (90, 64)], 3)
    m.road([(24, 40), (29, 40)], 2, ':')
    m.road([(44, 40), (56, 48)], 2)
    # mill building: stone walls with a door, crate puzzle opens the mill race storeroom
    m.rect(14, 22, 26, 32, '"', '%')
    m.set(20, 32, '"', force=True)
    plate_gate(m, [(26, 27)], [(22, 25), (17, 30)], [(19, 27)], 'mill', 'mill storeroom: crate on one plate, hero on the other')
    m.rect(27, 24, 30, 30, '.', None)
    chests(m, [(29, 27)])
    # the brook crossing near the mill is a sluice ford; the lever sits in the mill
    # lumber camp: palisade across the trail, lever up on the forest trail
    barrier(m, (60, 40), (86, 6), (72, 24), 3, 'camp', (48, 10), 'lumber camp gate, lever up on the forest trail')
    # saw lane: fire jets with a lever to shut them off
    m.rect(60, 46, 74, 54, ',')
    traps(m, [(62, 48), (64, 52), (66, 48), (68, 52), (70, 48), (72, 52)], '*', (58, 44), 'saw', 'shuts off the saw fires')
    m.put(12, 58, 'P')
    checkpoint(m, 24, 44, 1)
    checkpoint(m, 46, 14, 2)
    checkpoint(m, 80, 36, 3)
    checkpoint(m, 76, 58, 4)
    m.put(92, 66, 'E')
    chests(m, [(42, 42), (90, 34), (62, 12), (86, 58)])
    secret(m, (8, 50), (6, 46), 2.2, 1)
    for (x, y, s) in [(24, 52, 'p3 w2'), (22, 32, 'p3 a2'), (40, 14, 'w4'), (64, 18, 'a3 p2'), (80, 32, 'l3 a2'),
                      (86, 38, 'l2 p3'), (66, 50, 'l2 a2'), (84, 62, 'k1 l2'), (44, 40, 'w3'), (60, 14, 'w2 r3')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(24, 50, 11, 12), (42, 14, 12, 14), (64, 18, 10, 12), (64, 50, 12, 10), (10, 60, 7, 6)]:
        m.decor(x, y, r, 'TTto', n)
    m.decor(80, 32, 12, 'hhbvx', 14)
    m.populate('pwalw', 7, (3, 5))
    m.forest_edges('TTTt', 0.45)
    return m


def toll_road():
    m = Map('toll_road', 104, 70, 'meadow', seed=37)
    # Long road east past two farms, a ravine with spikes, the toll tower compound
    m.blob(10, 34, 9, 10)
    m.blob(28, 30, 13, 12)
    m.blob(30, 54, 11, 9)
    m.blob(50, 22, 13, 10)
    m.blob(52, 46, 12, 10)
    m.blob(72, 34, 15, 14)
    m.blob(92, 34, 10, 12)
    m.blob(70, 10, 9, 6)
    m.road([(4, 34), (28, 30), (50, 22), (52, 34), (60, 34), (72, 34), (92, 34), (100, 34)], 3)
    m.road([(28, 30), (30, 52)], 2)
    m.road([(52, 34), (52, 46)], 2)
    m.road([(50, 22), (68, 10)], 2)
    # tower compound: stone ring with door, tower inside with slits
    m.rect(62, 22, 84, 46, '.', '%', enclose=True)
    m.rect(68, 28, 76, 36, ':', '%', enclose=True)
    lever_gate(m, [(62, 33), (62, 34), (62, 35)], (30, 56), 'compound', 'compound gate, winch at the south farm')
    plate_gate(m, [(72, 36)], [(66, 42), (80, 26)], [(66, 39)], 'tower', 'tower door: crate on one plate, hero on the other')
    lever_gate(m, [(84, 33), (84, 34), (84, 35)], (72, 30), 'toll', 'toll gate, opened from inside the tower')
    traps(m, [(68, 27), (76, 27), (67, 32), (77, 32)], 'A', (52, 48), 'slits', 'cuts the archers supply: silences the slits')
    # ravine strip with spikes on the main road
    traps(m, [(40, 26), (41, 27), (43, 25), (44, 27), (46, 26)], '^')
    m.put(6, 34, 'P')
    checkpoint(m, 28, 34, 1)
    checkpoint(m, 52, 30, 2)
    checkpoint(m, 64, 30, 3)
    checkpoint(m, 90, 30, 4)
    m.put(100, 36, 'E')
    chests(m, [(72, 8), (34, 58), (72, 32), (96, 26), (56, 50)])
    secret(m, (20, 22), (18, 18), 2.4, 2)
    for (x, y, s) in [(28, 28, 'p4 q2'), (30, 54, 'p3 a2 r2'), (50, 22, 'a3 l2'), (52, 46, 'l2 m2'), (68, 40, 'l3 a2'),
                      (78, 42, 's1 l2'), (72, 32, 'a2'), (92, 34, 'k1 l3 a2'), (70, 10, 'w3'), (12, 36, 'r3')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(10, 34, 8, 6), (28, 30, 12, 14), (30, 54, 10, 10), (50, 22, 11, 12), (92, 34, 9, 8)]:
        m.decor(x, y, r, 'TtTo', n)
    m.decor(30, 54, 8, 'hhfv', 8)
    m.populate('plaqmr', 7, (3, 5))
    m.forest_edges()
    return m


def bridge():
    m = Map('bridge', 100, 72, 'meadow', 'boss', seed=41, boss='boss_reeve')
    # West bank villages -> riverside path -> barrier on the great bridge -> arena on the east bank
    m.blob(12, 14, 10, 8)
    m.blob(26, 30, 14, 12)
    m.blob(14, 52, 11, 10)
    m.blob(40, 54, 12, 9)
    m.blob(46, 30, 9, 14)
    m.blob(82, 34, 14, 18)
    m.blob(82, 62, 10, 6)
    m.river([(60, 0), (62, 20), (64, 36), (60, 52), (66, 72)], 10)
    m.river([(40, 70), (48, 64), (58, 60)], 4)
    m.road([(8, 12), (24, 26), (46, 30), (52, 34), (74, 34), (82, 34)], 4)
    m.road([(24, 30), (14, 50), (40, 54)], 2)
    # bridge barrier gates on the planks, lever down in the south hamlet
    lever_gate(m, [(66, 32), (66, 33), (66, 34), (66, 35)], (42, 58), 'barrier', 'bridge barrier, lever in the south hamlet')
    for x in range(55, 70):
        for y in (31, 36):
            if m.get(x, y) == '~':
                pass
    traps(m, [(58, 33), (60, 35), (62, 33), (64, 35)], '*')
    # arena hedges
    for x in range(72, 96):
        m.set(x, 18, 'H')
        m.set(x, 52, 'H')
    m.put(10, 12, 'P')
    checkpoint(m, 26, 30, 1)
    checkpoint(m, 40, 52, 2)
    checkpoint(m, 50, 34, 3)
    checkpoint(m, 74, 30, 4)
    m.put(86, 34, 'B')
    m.put(92, 34, 'E')
    chests(m, [(12, 56), (30, 22), (48, 22), (90, 22), (90, 48)])
    secret(m, (4, 40), (4, 36), 2.0, 1)
    for (x, y, s) in [(26, 30, 'p4 a2'), (14, 52, 'p3 l2'), (40, 54, 'l2 a2 q2'), (46, 24, 'a3 l2'), (48, 40, 'k1 l2'),
                      (20, 14, 'r4'), (80, 24, 'l2'), (80, 46, 'l2')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(12, 14, 9, 8), (26, 30, 12, 14), (14, 52, 10, 10), (40, 54, 10, 10)]:
        m.decor(x, y, r, 'TtTo', n)
    m.decor(14, 52, 8, 'vhbu', 8)
    m.decor(82, 34, 13, 'x', 6)
    m.populate('plalkq', 7, (3, 5))
    m.forest_edges()
    return m


def outworks():
    m = Map('outworks', 100, 74, 'meadow', 'boss', seed=53, boss='boss_barbarossa')
    # Occupiers' forward camp before the moat: trenches, sappers' tunnel, siege engines, Barbarossa at the drawbridge
    m.blob(12, 62, 10, 8)
    m.blob(30, 56, 14, 11)
    m.blob(54, 58, 14, 10)
    m.blob(78, 56, 13, 11)
    m.blob(30, 32, 13, 10)
    m.blob(56, 34, 16, 11)
    m.blob(82, 30, 12, 10)
    m.blob(50, 12, 26, 7)
    # moat with a sluice section, castle wall on top
    m.river([(4, 20), (30, 22), (50, 22), (70, 22), (96, 20)], 4)
    for y in range(18, 26):
        for x in range(46, 54):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    for x in range(1, 99):
        for y in range(1, 6):
            m.set(x, y, '%')
    m.road([(8, 64), (30, 56), (54, 58), (78, 56), (82, 40), (82, 30), (56, 34), (50, 26)], 3)
    m.road([(30, 56), (30, 32), (56, 34)], 2)
    m.road([(50, 18), (50, 8)], 3, ':')
    # sluice winch in the far west trench, gated by a crate puzzle
    lv = m.put(18, 30, 'L', 'lever.moat')
    m.wire([lv], ['S'], note='the winch drains the moat section', blocks=False)
    # boss arena on the north bank below the wall; the exit is the drawbridge behind the boss
    for x in range(30, 72):
        m.set(x, 6, '%')
    m.put(50, 6, 'E')
    # trench palisade lines with gates opened by plates (crate + hero)
    for x in range(14, 92):
        m.set(x, 44, 'W')
    plate_gate(m, [(30, 44), (31, 44)], [(26, 50), (36, 50)], [(28, 53)], 'trench', 'trench gate: crate on one plate, hero on the other')
    lever_gate(m, [(82, 44), (83, 44)], (60, 62), 'trench2', 'east trench gate')
    m.put(10, 64, 'P')
    checkpoint(m, 30, 58, 1)
    checkpoint(m, 32, 38, 2)
    checkpoint(m, 56, 30, 3)
    checkpoint(m, 50, 16, 4)
    m.put(50, 10, 'B')
    chests(m, [(20, 66), (66, 62), (90, 58), (82, 24), (40, 30)])
    secret(m, (92, 62), (95, 66), 2.0, 1)
    for (x, y, s) in [(30, 56, 'l3 p3'), (54, 58, 'l2 a2 m2'), (78, 56, 'l3 a2'), (30, 32, 'l2 s1 a2'), (56, 34, 'Y1 l3 a2'),
                      (82, 30, 'Y1 s1 l2'), (70, 34, 'k1 l2'), (12, 62, 'r3')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(30, 56, 12, 10), (54, 58, 12, 10), (78, 56, 11, 8)]:
        m.decor(x, y, r, 'vhbxf', n)
    m.decor(56, 34, 14, 'vbx', 10)
    m.populate('llamsp', 7, (3, 5))
    m.forest_edges('Tto', 0.25)
    return m


# ---------- castle Mumpitz ----------

HALLS = []


def castle_hall(m, x0, y0, x1, y1, ground=':'):
    m.rect(x0, y0, x1, y1, ground, '%')
    HALLS.append((m, x0, y0, x1, y1))


def finish_castle(m, mix):
    for (mm, x0, y0, x1, y1) in HALLS:
        if mm is m and m.get((x0 + x1) // 2, (y0 + y1) // 2) != '=':
            m.furnish(x0, y0, x1, y1)
    m.populate(mix, 9, (3, 4), 12)


def door(m, x, y, c=':'):
    m.set(x, y, c, force=True)


def link(m, a, b, c=':', width=3):
    """Doors in two hall walls and a corridor between them."""
    door(m, *a, c)
    door(m, *b, c)
    m.road([a, b], width, c, c)


def gatehouse():
    m = Map('gatehouse', 96, 70, 'castle', 'boss', seed=61, boss='boss_gatekeeper', fill='#')
    # Barbican yard -> gate passage with murder holes -> curtain wall walk -> inner ward with the Gatekeeper
    castle_hall(m, 4, 50, 40, 66, '.')
    castle_hall(m, 40, 54, 56, 62)
    castle_hall(m, 56, 46, 92, 66, '.')
    castle_hall(m, 70, 26, 90, 46)
    castle_hall(m, 40, 26, 70, 40, '=')
    castle_hall(m, 10, 20, 40, 44, '.')
    castle_hall(m, 26, 4, 70, 20, '.')
    for (x, y) in [(40, 58), (56, 56), (80, 46), (70, 33), (40, 33)]:
        door(m, x, y)
    for x in (39, 40, 41):
        m.set(x, 57, ':', force=True); m.set(x, 59, ':', force=True)
    lever_gate(m, [(40, 58)], (8, 54), 'portcullis', 'outer portcullis, winch in the barbican corner')
    m.set(40, 57, '%', force=True); m.set(40, 59, '%', force=True)
    traps(m, [(44, 56), (46, 58), (48, 60), (50, 56), (52, 58)], '*', (60, 64), 'holes', 'douses the murder holes')
    plate_gate(m, [(30, 20), (31, 20)], [(16, 26), (34, 38)], [(20, 34)], 'inner', 'inner ward gate: crate on one plate, hero on the other')
    lever_gate(m, [(70, 33)], (86, 30), 'walk', 'door onto the wall walk')
    m.put(8, 62, 'P')
    checkpoint(m, 30, 58, 1)
    checkpoint(m, 74, 56, 2)
    checkpoint(m, 56, 33, 3)
    checkpoint(m, 26, 24, 4)
    m.put(48, 10, 'B')
    m.put(48, 5, 'E')
    chests(m, [(36, 52), (90, 64), (88, 28), (12, 42), (66, 6)])
    secret(m, (92, 50), (94, 52), 1.6, 1)
    for (x, y, s) in [(22, 58, 'l3 s1'), (70, 56, 'l3 a2 s1'), (84, 60, 'l2 m2'), (80, 36, 'a3 l1'), (54, 33, 'a3'),
                      (22, 30, 'l3 s2'), (30, 40, 'm2 a1'), (36, 12, 's1 l2'), (60, 12, 's1 l2')]:
        m.pack(x, y, s, 3)
    m.decor(22, 58, 14, 'xbc', 10)
    m.decor(74, 56, 14, 'xbch', 10)
    m.decor(24, 32, 10, 'xn', 6)
    finish_castle(m, 'llsamk')
    return m


def bailey():
    m = Map('bailey', 100, 72, 'castle', 'exit', seed=67, fill='#')
    # Outer bailey: stables, smithy, barracks and the drill yard around a big cobbled court
    castle_hall(m, 30, 22, 70, 50, '.')
    m.road([(34, 36), (66, 36)], 4, ':')
    m.road([(50, 24), (50, 48)], 4, ':')
    castle_hall(m, 4, 54, 30, 68, '"')     # stables
    castle_hall(m, 4, 24, 26, 46)          # smithy
    castle_hall(m, 34, 4, 66, 18)          # barracks
    castle_hall(m, 74, 4, 96, 30)          # armoury
    castle_hall(m, 74, 36, 96, 68, '.')    # drill yard
    castle_hall(m, 34, 54, 66, 68)         # kitchens
    for a, b in [((50, 22), (50, 18)), ((70, 26), (74, 26)), ((70, 44), (74, 44)), ((50, 50), (50, 54)),
                 ((30, 36), (26, 36)), ((16, 46), (16, 54)), ((30, 60), (34, 60))]:
        link(m, a, b, ':', 1)
    traps(m, [(10, 30), (14, 32), (18, 30), (22, 32), (10, 38), (14, 40), (18, 38)], '*', (6, 44), 'forge', 'puts out the forge fires')
    lever_gate(m, [(74, 44)], (40, 6), 'yard', 'drill yard gate, lever in the barracks')
    plate_gate(m, [(50, 18)], [(38, 30), (62, 46)], [(40, 34)], 'barracks', 'barracks door: crate on one plate, hero on the other')
    lever_gate(m, [(74, 26)], (60, 64), 'armoury', 'armoury door, lever in the kitchens')
    m.put(8, 64, 'P')
    checkpoint(m, 20, 60, 1)
    checkpoint(m, 46, 32, 2)
    checkpoint(m, 50, 12, 3)
    checkpoint(m, 80, 40, 4)
    m.put(92, 64, 'E')
    chests(m, [(26, 66), (6, 26), (64, 6), (94, 6), (36, 66)])
    for (x, y, s) in [(16, 60, 'p3 l2'), (14, 34, 'l2 s1'), (40, 30, 'l3 a2'), (60, 44, 'l2 s1 m1'), (44, 10, 'l3 s1'),
                      (58, 10, 'l2 a2'), (84, 14, 's2 l2'), (84, 50, 'k1 l3 s1'), (88, 62, 'l2 a2'), (50, 62, 'm2 p3')]:
        m.pack(x, y, s, 3)
    m.decor(16, 60, 10, 'hhb', 8)
    m.decor(14, 34, 8, 'xb', 4)
    m.decor(50, 36, 16, 'xbcu', 10)
    m.decor(84, 52, 10, 'xb', 6)
    finish_castle(m, 'llspamk')
    return m


def dungeon():
    m = Map('dungeon', 92, 70, 'dungeon', 'boss', seed=71, boss='boss_jailer', dark=True, fill='#')
    # Cell blocks, flooded cellar, torture hall, the Jailer's round chamber
    castle_hall(m, 4, 4, 30, 20, ';')
    castle_hall(m, 30, 8, 62, 16, ':')
    castle_hall(m, 62, 4, 88, 24, ';')
    castle_hall(m, 66, 24, 86, 44, ':')
    castle_hall(m, 34, 30, 66, 46, ';')
    castle_hall(m, 6, 28, 34, 46, ':')
    castle_hall(m, 6, 46, 40, 66, ';')
    castle_hall(m, 44, 50, 86, 66, ':')
    for (x, y) in [(30, 12), (62, 12), (76, 24), (66, 38), (34, 38), (20, 46)]:
        door(m, x, y, ';')
    link(m, (40, 58), (44, 58), ';', 1)
    # cells along the corridor
    for i, cx in enumerate(range(34, 60, 6)):
        m.rect(cx, 16, cx + 4, 22, ';', '%')
        m.put(cx + 2, 16, 'D', f'gate.cell.{i}')
        m.put(cx + 2, 21, 'C') if i % 2 == 0 else m.pack(cx + 2, 20, 'r2', 1.5)
    lv = m.put(64, 8, 'L', 'lever.cells')
    m.wire([lv], [f'gate.cell.{i}' for i in range(5)], note='opens the cells', blocks=False)
    # flooded cellar with a drain lever
    m.river([(36, 34), (64, 42)], 5)
    for y in range(30, 47):
        for x in range(46, 52):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    lv = m.put(80, 42, 'L', 'lever.drain')
    m.wire([lv], ['S'], note='drains the cellar', blocks=False)
    m.road([(66, 38), (34, 38)], 2, ';')
    plate_gate(m, [(40, 58)], [(12, 52), (30, 60)], [(16, 56)], 'hall', 'into the jailer hall: crate on one plate, hero on the other')
    traps(m, [(48, 54), (52, 56), (56, 54), (60, 56), (64, 54)], '^', (84, 52), 'spikes', 'retracts the spikes')
    m.put(8, 8, 'P')
    checkpoint(m, 46, 12, 1)
    checkpoint(m, 76, 30, 2)
    checkpoint(m, 20, 36, 3)
    checkpoint(m, 46, 60, 4)
    m.put(76, 58, 'B')
    m.put(84, 62, 'E')
    chests(m, [(28, 6), (86, 6), (8, 44), (8, 64), (84, 28)])
    secret(m, (31, 30), (32, 26), 1.6, 1)
    for (x, y, s) in [(16, 12, 'r4 m1'), (44, 12, 'r2 l2'), (74, 12, 'm2 l2'), (76, 34, 'l3 s1'), (20, 36, 'm2 r3'),
                      (24, 56, 'l2 m2 r2'), (60, 60, 'l2 s1'), (40, 42, 'r3')]:
        m.pack(x, y, s, 3)
    m.decor(16, 12, 10, 'xb', 6)
    m.decor(76, 34, 8, 'x', 4)
    m.decor(20, 36, 10, 'xbn', 6)
    m.decor(66, 58, 12, 'x', 6)
    finish_castle(m, 'rrmlls')
    return m


def chapel():
    m = Map('chapel', 96, 70, 'castle', 'boss', seed=79, boss='boss_indulgence', fill='#')
    # Cloister garden -> library with crate puzzle -> scriptorium -> nave with the indulgence seller
    castle_hall(m, 4, 44, 36, 66, '.')
    castle_hall(m, 36, 50, 62, 64, ':')
    castle_hall(m, 4, 14, 36, 44)
    castle_hall(m, 36, 24, 60, 44, '\'')
    castle_hall(m, 60, 30, 92, 66, ':')
    castle_hall(m, 60, 4, 92, 30, ':')
    castle_hall(m, 18, 2, 60, 14, ':')
    for (x, y) in [(20, 44), (36, 56), (36, 34), (60, 40), (62, 56), (76, 30), (24, 14)]:
        door(m, x, y)
    m.blob(20, 55, 8, 6, '.', 0.1)
    for (x, y) in [(14, 50), (26, 50), (14, 60), (26, 60)]:
        m.put(x, y, 'T')
    m.put(20, 55, 'u')
    # library: bookshelf rows (fences) and plates
    for y in range(18, 42, 4):
        for x in range(8, 33):
            if x % 8 != 0:
                m.set(x, y, 'f')
    plate_gate(m, [(60, 40)], [(10, 20), (30, 40)], [(14, 28)], 'library', 'scriptorium door: crate on one plate, hero on the other')
    lever_gate(m, [(76, 30)], (40, 28), 'nave', 'nave door, lever in the scriptorium')
    traps(m, [(66, 34), (70, 36), (74, 34), (78, 36), (82, 34), (86, 36)], '^', (88, 62), 'pews', 'lowers the spikes')
    for y in range(36, 62, 4):
        for x in (66, 68, 70, 82, 84, 86):
            m.set(x, y, 'f')
    m.put(8, 62, 'P')
    checkpoint(m, 20, 48, 1)
    checkpoint(m, 46, 56, 2)
    checkpoint(m, 46, 30, 3)
    checkpoint(m, 76, 50, 4)
    m.put(76, 14, 'B')
    m.put(76, 6, 'E')
    for (x, y) in [(66, 8), (86, 8), (66, 24), (86, 24)]:
        m.put(x, y, 'n')
    chests(m, [(32, 64), (58, 62), (6, 16), (90, 64), (22, 4)])
    for (x, y, s) in [(20, 52, 'm3 p2'), (48, 56, 'm2 l2'), (20, 26, 'm2 a2'), (20, 38, 'l2 s1'), (48, 32, 'm3'),
                      (76, 44, 'm2 l2 s1'), (76, 58, 'l2 a2'), (40, 8, 's1 m2')]:
        m.pack(x, y, s, 3)
    m.decor(48, 34, 8, 'x', 4)
    m.decor(76, 16, 10, 'x', 6)
    finish_castle(m, 'mmlsa')
    return m


def keep():
    m = Map('keep', 100, 74, 'castle', 'boss', seed=89, boss='boss_usurper', fill='#')
    # Bell tower -> treasury with the crest lock -> storm-swept wall walk -> great hall -> throne room
    castle_hall(m, 4, 52, 30, 70, ':')
    castle_hall(m, 30, 56, 62, 66, '=')
    castle_hall(m, 62, 48, 96, 70, ':')
    castle_hall(m, 66, 26, 96, 48)
    castle_hall(m, 30, 28, 66, 46, '=')
    castle_hall(m, 4, 22, 30, 52, '.')
    castle_hall(m, 20, 2, 80, 22, ':')
    for (x, y) in [(30, 60), (62, 60), (80, 48), (66, 36), (30, 36), (24, 22)]:
        door(m, x, y)
    m.set(29, 60, ':', force=True); m.set(31, 60, '=', force=True)
    lever_gate(m, [(62, 60)], (8, 56), 'bell', 'bell tower door, rope in the tower base')
    traps(m, [(36, 58), (40, 64), (44, 58), (48, 64), (52, 58), (56, 64)], 'A')
    plate_gate(m, [(66, 36)], [(70, 30), (92, 44), (70, 44)], [(76, 32), (86, 40)], 'treasury', 'crest lock: two crates and the hero')
    traps(m, [(36, 32), (42, 40), (48, 32), (54, 40), (60, 32)], '*', (92, 30), 'walk', 'damps the braziers on the wall walk')
    lever_gate(m, [(24, 22)], (8, 26), 'hall', 'great hall door')
    for y in range(6, 20, 4):
        for x in (32, 68):
            m.put(x, y, 'o')
    m.put(8, 66, 'P')
    checkpoint(m, 20, 60, 1)
    checkpoint(m, 76, 58, 2)
    checkpoint(m, 46, 36, 3)
    checkpoint(m, 16, 32, 4)
    m.put(50, 8, 'B')
    m.put(50, 3, 'E')
    for (x, y) in [(40, 4), (60, 4)]:
        m.put(x, y, 'n')
    chests(m, [(6, 68), (94, 68), (94, 28), (68, 28), (6, 24)])
    for (x, y, s) in [(18, 62, 's1 l2 a1'), (76, 60, 'l3 s1 a2'), (82, 36, 's2 l2'), (46, 36, 'a3 l2'), (16, 40, 'k1 l2 s1'),
                      (28, 12, 's1 l2'), (72, 12, 's1 l2'), (16, 30, 'm2 a2')]:
        m.pack(x, y, s, 3)
    m.decor(76, 60, 12, 'xbc', 8)
    m.decor(16, 38, 10, 'xn', 6)
    finish_castle(m, 'llssakm')
    return m



# ---------- the Sultanate of Sandalia and the Shogunate of Hanami ----------

DES = dict(p='raider', r='scorpion', a='knifer', m='charmer', k='camel', w='snake', s='palaceguard', q='dervish')
TOMB = dict(p='mummy', r='scorpion', a='knifer', m='wraith', w='snake', s='palaceguard', q='dervish', l='raider')
PAL = dict(p='raider', a='knifer', s='palaceguard', m='charmer', q='dervish', l='corsair', r='snake', k='camel')
HAR = dict(p='corsair', l='corsair', a='knifer', r='croc', m='charmer', s='palaceguard', q='dervish', w='scorpion')
CIS = dict(p='mummy', r='croc', a='knifer', m='wraith', w='snake', s='palaceguard', l='corsair')
JAP = dict(p='ashigaru', r='kappa', a='yumi', m='monkhealer', w='kitsune', k='tengu', s='samurai', R='oni', l='ninja', q='lanternghost')
VOL = dict(p='ashigaru', R='oni', k='tengu', a='yumi', s='samurai', l='ninja', m='monkhealer', r='kappa')
NIGHT = dict(JAP, p='lanternghost', q='lanternghost')


def hall(m, x0, y0, x1, y1, ground='.', wall='#'):
    """Room in the world's own wall (sandstone, plaster); furnished at the end like castle halls."""
    m.rect(x0, y0, x1, y1, ground, wall)
    HALLS.append((m, x0, y0, x1, y1))


def wall_gate(m, a, b, gate_at, n, name, c='#'):
    """Wall line from a to b with n gate cells closest to gate_at (opened by some other trigger)."""
    cells = sorted(m.line_cells([a, b], 1.2))
    for (x, y) in cells:
        if m.inb(x, y) and (x, y) not in m.locked and m.get(x, y) not in '#O%~':
            m.set(x, y, c)
    on = [(x, y) for (x, y) in cells if m.get(x, y) == c]
    on.sort(key=lambda p: (p[0] - gate_at[0]) ** 2 + (p[1] - gate_at[1]) ** 2)
    return [m.put(x, y, 'D', f'gate.{name}.{i}') for i, (x, y) in enumerate(on[:n])]


def lava(m, pts, width=3):
    for (x, y) in m.line_cells(pts, width):
        if m.inb(x, y) and (x, y) not in m.locked and m.get(x, y) not in '%#D':
            m.set(x, y, '+')


def sand_pit(m, cx, cy, rx, ry):
    """Quicksand field: walkable, but it slows and pulls."""
    for (x, y) in m.near(cx, cy, max(rx, ry), lambda x, y: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1):
        if m.get(x, y) in '.,' and (x, y) not in m.locked:
            m.set(x, y, '-')


def rails(m, pts):
    for (a, b) in zip(pts, pts[1:]):
        (x0, y0), (x1, y1) = a, b
        for x in range(min(x0, x1), max(x0, x1) + 1):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                m.put(x, y, '|')


def finish(m, mix, edge='TTt', density=0.3, spacing=8):
    for (mm, x0, y0, x1, y1) in HALLS:
        if mm is m:
            m.furnish(x0, y0, x1, y1)
    m.populate(mix, spacing, (3, 5), 12)
    if edge:
        m.forest_edges(edge, density)


def oasis():
    m = Map('oasis', 96, 70, 'desert', seed=101, enemies=DES)
    # Raider camp (W) -> dry canal with the dam (centre) -> dunes (N) -> palm oasis (E)
    for (cx, cy, rx, ry) in [(12, 52, 10, 9), (30, 44, 13, 10), (28, 20, 12, 9), (50, 30, 12, 12), (52, 56, 13, 8), (72, 22, 12, 10), (80, 48, 13, 12)]:
        m.blob(cx, cy, rx, ry)
    m.river([(40, 2), (44, 20), (46, 36), (44, 52), (48, 68)], 4)
    for y in range(36, 50):
        for x in range(40, 52):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    m.road([(8, 54), (30, 44), (38, 42), (46, 42), (58, 40), (70, 30), (80, 40), (86, 52)], 3)
    m.road([(30, 44), (28, 22), (40, 18)], 2)
    m.road([(46, 42), (52, 56)], 2)
    lv = m.put(*m.snap(30, 16), 'L', 'lever.dam')
    m.wire([lv], ['S'], note='the dam lever sends the water on to the oasis and dries the ford', blocks=False)
    # oasis pond and palms
    m.blob(82, 46, 5, 4, '~', 0.1)
    barrier(m, (62, 2), (62, 68), (62, 40), 2, 'oasis', (54, 60), 'oasis wall gate, lever by the south well', c='#')
    m.put(8, 56, 'P')
    checkpoint(m, 28, 46, 1)
    checkpoint(m, 36, 18, 2)
    checkpoint(m, 56, 42, 3)
    checkpoint(m, 72, 30, 4)
    m.put(90, 54, 'E')
    chests(m, [(20, 58), (22, 14), (56, 60), (78, 12), (90, 38)])
    secret(m, None, (6, 36), 2.2, 1)
    for (x, y, s) in [(30, 44, 'p3 r2'), (28, 20, 'p3 a2'), (50, 28, 'r3 m1'), (52, 56, 'p2 a2 w2'), (72, 22, 'p3 k1'), (80, 50, 'a2 p3 q1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(12, 52, 9, 6), (30, 44, 11, 8), (52, 56, 10, 6), (80, 46, 11, 14), (72, 22, 10, 8)]:
        m.decor(x, y, r, 'Tto', n)
    m.decor(12, 52, 8, 'vvbx', 6)
    m.decor(52, 56, 9, 'uvb', 4)
    m.decor(30, 44, 8, 'u', 1)
    finish(m, 'pparwk', 'Tto', 0.25)
    return m


def caravan():
    m = Map('caravan', 104, 64, 'desert', 'escort', seed=107, enemies=DES)
    # The caravan road: well camp (W) -> canyon -> ruined caravanserai -> salt flats -> town well (E)
    for (cx, cy, rx, ry) in [(10, 34, 9, 9), (28, 30, 12, 10), (46, 24, 10, 9), (60, 36, 12, 10), (78, 28, 12, 10), (94, 36, 9, 10), (40, 50, 12, 8), (70, 54, 10, 6)]:
        m.blob(cx, cy, rx, ry)
    m.road([(6, 34), (28, 30), (46, 26), (60, 36), (78, 30), (96, 36)], 4)
    m.road([(28, 30), (40, 50), (70, 54), (78, 30)], 2)
    m.rect(54, 30, 66, 42, ',', '#')
    for (x, y) in [(54, 36), (66, 36)]:
        m.set(x, y, ',', force=True)
    barrier(m, (67, 1), (67, 63), (67, 32), 2, 'serai', (40, 52), 'canyon gate east of the caravanserai, lever down at the dry well', c='#')
    m.put(6, 32, 'P')
    m.put(8, 36, 'F')
    checkpoint(m, 26, 26, 1)
    checkpoint(m, 46, 22, 2)
    checkpoint(m, 58, 32, 3)
    checkpoint(m, 80, 26, 4)
    m.put(98, 36, 'E')
    chests(m, [(14, 26), (42, 54), (74, 56), (90, 26), (62, 40)])
    secret(m, None, (48, 10), 2.0, 1)
    for (x, y, s) in [(30, 32, 'p3 a1'), (46, 22, 'p2 k1 r2'), (60, 34, 'p3 a2'), (40, 50, 'r3 w2'), (78, 28, 'k1 p3'), (72, 54, 'a2 p2'), (92, 34, 'p3 m1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(10, 34, 8, 6), (28, 30, 10, 6), (78, 28, 10, 6), (94, 36, 8, 8)]:
        m.decor(x, y, r, 'Ttov', n)
    m.decor(10, 34, 8, 'u', 1)
    m.decor(60, 36, 5, 'u', 1)
    m.decor(94, 36, 8, 'uii', 3)
    finish(m, 'ppakr', 'oTo', 0.2, 9)
    return m


def dunes():
    m = Map('dunes', 100, 72, 'desert', seed=113, mods=['sandstorm'], enemies=dict(DES, m='wraith'))
    # Singing dunes: three wind stones around quicksand basins; once awake the storm gate opens
    for (cx, cy, rx, ry) in [(12, 60, 10, 8), (32, 50, 14, 12), (22, 24, 12, 11), (50, 16, 14, 9), (60, 44, 16, 14), (82, 22, 12, 12), (84, 56, 12, 10)]:
        m.blob(cx, cy, rx, ry)
    m.road([(8, 62), (32, 50), (24, 26), (50, 16), (66, 30), (60, 44), (84, 56)], 3)
    m.road([(66, 30), (82, 22)], 2)
    sand_pit(m, 36, 48, 6, 4)
    sand_pit(m, 58, 46, 7, 5)
    sand_pit(m, 20, 20, 5, 4)
    sand_pit(m, 80, 26, 5, 4)
    stones = [m.put(*m.snap(12, 22), 'Q', 'stone.0'), m.put(*m.snap(54, 8), 'Q', 'stone.1'), m.put(*m.snap(90, 16), 'Q', 'stone.2')]
    m.wall_line([(74, 44), (98, 44)], '#')
    gs = wall_gate(m, (74, 36), (74, 68), (74, 51), 2, 'storm')
    m.wire(stones, gs, 'all', 'the three wind stones calm the storm gate')
    m.put(8, 64, 'P')
    checkpoint(m, 30, 52, 1)
    checkpoint(m, 26, 30, 2)
    checkpoint(m, 52, 20, 3)
    checkpoint(m, 72, 34, 4)
    m.put(88, 62, 'E')
    chests(m, [(4, 58), (36, 60), (64, 58), (92, 30), (40, 14)])
    secret(m, None, (8, 10), 2.0, 1)
    for (x, y, s) in [(32, 50, 'p3 m1'), (22, 26, 'm2 r2'), (50, 16, 'p2 a2'), (60, 44, 'm2 p2 k1'), (82, 22, 'm2 a2'), (84, 58, 'p3 s1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(12, 60, 8, 4), (50, 16, 10, 6), (84, 56, 10, 6)]:
        m.decor(x, y, r, 'oTy', n)
    finish(m, 'pmark', 'oo', 0.2, 9)
    return m


def tomb():
    m = Map('tomb', 96, 72, 'tomb', seed=127, dark=True, escape=75, enemies=TOMB, fill='#')
    # Entrance hall -> pillared galleries -> mirror hall (light to the crystal) -> burial chamber; then run
    hall(m, 4, 52, 28, 66)
    hall(m, 28, 54, 56, 64, ',')
    hall(m, 56, 44, 92, 66)
    hall(m, 60, 22, 92, 44, ',')
    hall(m, 30, 22, 60, 44)
    hall(m, 6, 20, 30, 50, ',')
    hall(m, 20, 4, 76, 20)
    for (x, y) in [(28, 60), (56, 58), (76, 44), (60, 32), (30, 34), (18, 50), (18, 51), (18, 52)]:
        door(m, x, y, ',')
    # mirror hall: sun disc in the west, two mirrors to turn, crystal in the east
    m.put(33, 26, 'G', 'sun')
    m.put(44, 26, 'J', 'mirror.0')
    m.put(44, 38, 'J', 'mirror.1')
    m.put(52, 30, 'J', 'mirror.2')
    z = m.put(56, 38, 'Z', 'crystal')
    for y in range(24, 43):
        for x in range(32, 59):
            if (x, y) not in m.locked and m.get(x, y) in '.,':
                m.locked.add((x, y)) if (y in (26, 38) and 33 <= x <= 56) or (x == 44 and 26 <= y <= 38) else None
    door(m, 48, 21, ',')
    door(m, 48, 22, ',')
    g = m.put(48, 20, 'D', 'gate.chamber')
    m.wire([z], [g], 'all', 'the lit crystal opens the burial chamber')
    # the burial chamber lever starts the collapse and opens the old exit in the entrance hall
    m.rect(10, 66, 20, 70, ',', '#', enclose=True)
    ex_gate = m.put(15, 66, 'D', 'gate.exit')
    lv = m.put(*m.snap(66, 8), 'L', 'lever.sarcophagus')
    m.wire([lv], [ex_gate, 'ESC'], note='lifting the lid: the way out opens and the tomb caves in')
    m.put(15, 68, 'E')
    m.put(8, 62, 'P')
    checkpoint(m, 36, 60, 1)
    checkpoint(m, 72, 56, 2)
    checkpoint(m, 76, 32, 3)
    checkpoint(m, 40, 32, 4)
    checkpoint(m, 48, 12, 5)
    chests(m, [(26, 64), (90, 64), (90, 24), (8, 22), (72, 6), (24, 6)])
    for (x, y, s) in [(16, 58, 'p3'), (42, 58, 'p2 r2'), (74, 54, 'p3 m1'), (76, 32, 'm2 a2'), (18, 34, 'p3 w2'), (36, 10, 'p2 m2'), (66, 12, 'p3 s1')]:
        m.pack(x, y, s, 3)
    m.decor(74, 56, 12, 'xy', 6)
    m.decor(18, 34, 8, 'xb', 4)
    finish(m, 'ppmrw', '', 0, 9)
    return m


def harbor():
    m = Map('harbor', 100, 70, 'desert', 'boss', seed=131, boss='boss_corsair', enemies=HAR)
    # Fishing quarter -> warehouses -> quay with sluice-lock -> pier and Peg-Leg's flagship berth
    for (cx, cy, rx, ry) in [(12, 58, 10, 8), (30, 50, 13, 10), (26, 24, 12, 10), (50, 40, 14, 12), (72, 52, 12, 10), (76, 22, 12, 10)]:
        m.blob(cx, cy, rx, ry)
    for y in range(1, 69):
        for x in range(86, 99):
            m.set(x, y, '~')
    m.river([(4, 4), (40, 8), (60, 12), (86, 14)], 6)
    m.road([(8, 60), (30, 50), (50, 40), (72, 52), (76, 34), (76, 22)], 3)
    m.road([(30, 50), (26, 26), (50, 40)], 2)
    m.rect(40, 28, 60, 36, ':', '#')
    door(m, 50, 36, ':')
    door(m, 50, 28, ':')
    m.road([(76, 22), (92, 22)], 5, '=', '=')
    for y in range(14, 31):
        for x in range(86, 98):
            if m.get(x, y) == '~' and abs(y - 22) <= 6:
                m.set(x, y, '=')
    barrier(m, (58, 31), (86, 31), (76, 31), 2, 'quay', (14, 62), 'quay chain across the pier road, winch in the fishing quarter', c='#')
    m.put(8, 62, 'P')
    checkpoint(m, 30, 46, 1)
    checkpoint(m, 26, 28, 2)
    checkpoint(m, 50, 44, 3)
    checkpoint(m, 72, 46, 4)
    m.put(90, 22, 'B')
    m.put(96, 22, 'E')
    chests(m, [(4, 50), (20, 16), (58, 30), (80, 60), (72, 14)])
    secret(m, None, (8, 34), 2.0, 1)
    for (x, y, s) in [(30, 50, 'p3 a1'), (26, 24, 'p3 r2'), (50, 32, 'l2 a2'), (50, 46, 'p3 m1'), (72, 52, 'p2 s1 a1'), (76, 26, 'l3')]:
        m.pack(x, y, s)
    m.decor(30, 50, 10, 'bbcv', 8)
    m.decor(50, 40, 12, 'bcb', 8)
    m.decor(72, 52, 10, 'bcx', 6)
    finish(m, 'plaar', 'o', 0.15)
    return m


def bazaar():
    m = Map('bazaar', 96, 70, 'desert', seed=137, enemies=PAL)
    # Old town lanes -> spice row -> the great market square (hold the banner) -> palace road
    for (cx, cy, rx, ry) in [(12, 58, 9, 8), (28, 52, 12, 9), (22, 28, 11, 10), (48, 38, 15, 13), (74, 52, 12, 10), (76, 22, 12, 10)]:
        m.blob(cx, cy, rx, ry, ',')
    m.road([(8, 60), (28, 52), (40, 44), (48, 38), (60, 30), (76, 22), (90, 16)], 3, ':', ',')
    m.road([(28, 52), (22, 30), (40, 34)], 2, ':', ',')
    m.road([(56, 44), (74, 52)], 2, ':', ',')
    v = m.put(48, 38, 'V', 'banner')
    m.waves[v] = (['raider*4 knifer*2', 'raider*3 charmer*2 camel*1', 'palaceguard*2 raider*4 knifer*2'], False)
    gs = wall_gate(m, (64, 2), (64, 44), (64, 28), 2, 'palace')
    m.wire([v], gs, note='holding the market square opens the palace road')
    m.put(8, 62, 'P')
    checkpoint(m, 28, 56, 1)
    checkpoint(m, 24, 32, 2)
    checkpoint(m, 42, 44, 3)
    checkpoint(m, 76, 26, 4)
    m.put(88, 14, 'E')
    chests(m, [(4, 52), (14, 22), (74, 60), (84, 30), (34, 62)])
    secret(m, None, (90, 62), 2.0, 1)
    for (x, y, s) in [(28, 52, 'p3 a1'), (22, 28, 'p2 m1 a1'), (74, 52, 'p3 k1'), (78, 22, 's1 p2')]:
        m.pack(x, y, s)
    for (cx, cy) in [(48, 38), (28, 52), (22, 28), (74, 52)]:
        m.decor(cx, cy, 10, 'iiib', 12)
    m.decor(48, 38, 13, 'Tu', 4)
    finish(m, 'ppam', 'T', 0.12, 10)
    return m


def cisterns():
    m = Map('cisterns', 92, 70, 'tomb', 'boss', seed=139, boss='boss_croc', dark=True, enemies=CIS, fill='#')
    # Pump house -> vaulted cisterns (drain them) -> overflow tunnels -> the Crocodile King's pool
    hall(m, 4, 4, 28, 22)
    hall(m, 28, 6, 64, 30, ',')
    hall(m, 64, 4, 88, 26)
    hall(m, 60, 26, 88, 46, ',')
    hall(m, 26, 30, 60, 50)
    hall(m, 4, 26, 26, 50, ',')
    hall(m, 20, 50, 80, 66)
    for (x, y) in [(28, 14), (64, 14), (76, 26), (60, 38), (26, 38), (14, 50)]:
        door(m, x, y, ',')
    for y in range(7, 30):
        for x in range(42, 49):
            if m.get(x, y) in '.,':
                m.set(x, y, 'S')
    lv = m.put(*m.snap(10, 18), 'L', 'lever.pump')
    m.wire([lv], ['S'], note='the pumps drain the great cistern', blocks=False)
    m.blob(50, 58, 8, 4, '~', 0.1)
    lever_gate(m, [(23, 50)], (8, 30), 'pool', 'grate to the royal pool')
    m.put(8, 8, 'P')
    checkpoint(m, 22, 14, 1)
    checkpoint(m, 72, 14, 2)
    checkpoint(m, 74, 38, 3)
    checkpoint(m, 40, 40, 4)
    checkpoint(m, 16, 44, 5)
    m.put(38, 58, 'B')
    m.put(74, 60, 'E')
    chests(m, [(26, 6), (86, 6), (86, 44), (6, 28), (58, 48)])
    for (x, y, s) in [(16, 14, 'p3'), (72, 12, 'm2 a1'), (74, 36, 'r2 p2'), (40, 40, 'p3 m1'), (14, 36, 'w3 r1'), (64, 58, 'r2')]:
        m.pack(x, y, s, 3)
    finish(m, 'pmrw', '', 0, 9)
    return m


def gardens():
    m = Map('gardens', 96, 70, 'palace', seed=149, enemies=dict(PAL, p='palaceguard', s='palaceguard', l='raider'), fill='#')
    # Terrace gardens with cages: plates open the upper terrace, the poet sits in the top pavilion
    hall(m, 4, 46, 40, 66, ',')
    hall(m, 40, 50, 70, 64)
    hall(m, 60, 26, 92, 50, ',')
    hall(m, 30, 22, 60, 46, ',')
    hall(m, 4, 18, 30, 46)
    hall(m, 30, 4, 80, 22, ',')
    for (x, y) in [(40, 56), (66, 50), (60, 36), (30, 32)]:
        door(m, x, y)
    for (cx, cy) in [(22, 56), (76, 38), (44, 34)]:
        m.blob(cx, cy, 5, 3, '~', 0.1)
    plate_gate(m, [(60, 36)], [(64, 30), (88, 46)], [(70, 34)], 'terrace', 'upper terrace: crate on one plate, hero on the other')
    lever_gate(m, [(30, 20)], (36, 26), 'pavilion', 'pavilion stair')
    for (i, (x, y)) in enumerate([(10, 62), (56, 52), (88, 28), (8, 22), (56, 8)]):
        m.put(*m.snap(x, y), 'X', f'cage.{i}')
    m.put(8, 50, 'P')
    checkpoint(m, 34, 60, 1)
    checkpoint(m, 66, 56, 2)
    checkpoint(m, 74, 44, 3)
    checkpoint(m, 34, 28, 4)
    checkpoint(m, 22, 26, 5)
    m.put(74, 10, 'E')
    chests(m, [(36, 48), (68, 52), (90, 48), (6, 44), (34, 6)])
    secret(m, None, (90, 64), 1.6, 1)
    for (x, y, s) in [(22, 52, 'p2 a1'), (54, 58, 'a2 p1 r2'), (76, 36, 'p2 q1 a1'), (44, 30, 'm1 p2'), (16, 30, 'p2 a2'), (54, 12, 'p3 a1')]:
        m.pack(x, y, s, 3)
    for (cx, cy) in [(22, 56), (76, 38), (44, 34)]:
        m.decor(cx, cy, 8, 'TTty', 8)
    finish(m, 'pal', '', 0, 9)
    return m


def stargazer():
    m = Map('stargazer', 92, 70, 'palace', 'boss', seed=151, boss='boss_djinn', enemies=dict(PAL, m='dervish'), fill='#')
    # Observatory courts climbing to the dome where the Djinn waits
    hall(m, 4, 50, 34, 66, ',')
    hall(m, 34, 52, 60, 64)
    hall(m, 60, 40, 88, 66, ',')
    hall(m, 60, 22, 88, 40)
    hall(m, 30, 22, 60, 46, ',')
    hall(m, 4, 20, 30, 50)
    hall(m, 24, 2, 70, 20, ',')
    for (x, y) in [(34, 58), (60, 56), (74, 40), (60, 30), (30, 34)]:
        door(m, x, y)
    lever_gate(m, [(60, 30)], (84, 62), 'court', 'court gate, lever by the astrolabe')
    traps(m, [(36, 26), (40, 30), (44, 26), (48, 30), (52, 26), (56, 30)], '*', (34, 44), 'braziers', 'damps the star fires')
    plate_gate(m, [(27, 20)], [(8, 26), (26, 46)], [(12, 34)], 'dome', 'dome stair: crate on one plate, hero on the other')
    m.put(8, 62, 'P')
    checkpoint(m, 30, 58, 1)
    checkpoint(m, 66, 58, 2)
    checkpoint(m, 74, 28, 3)
    checkpoint(m, 36, 40, 4)
    checkpoint(m, 18, 26, 5)
    m.put(46, 10, 'B')
    m.put(46, 4, 'E')
    chests(m, [(32, 64), (86, 64), (86, 20), (6, 22), (66, 4)])
    secret(m, None, (48, 68), 1.4, 1)
    for (x, y, s) in [(18, 58, 'p3 m1'), (48, 58, 'a2 p2'), (74, 54, 's1 p2 m1'), (74, 28, 'a2 p2'), (44, 36, 'm1 p2 a1'), (16, 36, 's1 p2')]:
        m.pack(x, y, s, 3)
    m.decor(46, 12, 12, 'yx', 6)
    finish(m, 'pams', '', 0, 9)
    return m


def palace():
    m = Map('palace', 100, 74, 'palace', 'boss', seed=157, boss='boss_vizier', enemies=dict(PAL, l='palaceguard'), fill='#')
    # Gate court -> harem gardens -> hall of a thousand pillars -> treasury -> throne hall of the Vizier
    hall(m, 4, 54, 34, 70, ',')
    hall(m, 34, 56, 66, 68)
    hall(m, 66, 46, 96, 70, ',')
    hall(m, 66, 22, 96, 46)
    hall(m, 30, 26, 66, 50, ',')
    hall(m, 4, 22, 30, 54)
    hall(m, 18, 2, 82, 22, ',')
    for (x, y) in [(34, 62), (66, 62), (80, 46), (66, 36), (30, 38), (20, 22)]:
        door(m, x, y)
    for y in range(30, 48, 4):
        for x in range(34, 64, 5):
            m.put(x, y, 'y')
    traps(m, [(38, 58), (42, 66), (46, 58), (50, 66), (54, 58), (58, 66)], 'A')
    lever_gate(m, [(66, 62)], (8, 58), 'harem', 'harem gate, lever in the gate court')
    plate_gate(m, [(66, 36)], [(70, 28), (90, 42)], [(76, 32)], 'pillars', 'pillar hall door: crate on one plate, hero on the other')
    traps(m, [(10, 28), (16, 32), (22, 28), (10, 40), (16, 44), (22, 40)], '*', (26, 50), 'treasury', 'damps the treasury fires')
    lever_gate(m, [(20, 22)], (8, 50), 'throne', 'throne hall door')
    m.put(8, 66, 'P')
    checkpoint(m, 28, 62, 1)
    checkpoint(m, 72, 60, 2)
    checkpoint(m, 80, 30, 3)
    checkpoint(m, 46, 30, 4)
    checkpoint(m, 16, 48, 5)
    m.put(50, 8, 'B')
    m.put(50, 3, 'E')
    chests(m, [(6, 68), (94, 68), (94, 24), (6, 24), (80, 4), (20, 4)])
    for (x, y, s) in [(20, 62, 'p3 a1'), (78, 60, 'l1 p2 m1'), (80, 34, 'a2 l1 q1'), (48, 38, 'p2 q1 a2'), (14, 36, 'l2 p1'), (30, 12, 'l1 a2'), (70, 12, 'l1 a2')]:
        m.pack(x, y, s, 3)
    m.decor(50, 12, 14, 'xy', 6)
    finish(m, 'plaqm', '', 0, 9)
    return m


def lamp():
    m = Map('lamp', 84, 64, 'tomb', 'boss', seed=163, boss='boss_lamp', dark=True, enemies=dict(TOMB, p='raider', m='wraith'), fill='#')
    # The wonder lamp's vault: gold halls full of chests, the lamp spirit in the round treasury
    hall(m, 4, 44, 30, 60, ',')
    hall(m, 30, 46, 56, 58)
    hall(m, 56, 36, 80, 60, ',')
    hall(m, 54, 14, 80, 36)
    hall(m, 26, 18, 54, 42, ',')
    hall(m, 4, 4, 40, 18)
    for (x, y) in [(30, 52), (56, 50), (68, 36), (54, 26), (32, 18)]:
        door(m, x, y, ',')
    lever_gate(m, [(54, 26)], (76, 56), 'vault', 'vault door, lever in the coin hall')
    m.put(8, 56, 'P')
    checkpoint(m, 28, 48, 1)
    checkpoint(m, 62, 54, 2)
    checkpoint(m, 66, 24, 3)
    checkpoint(m, 34, 30, 4)
    m.put(20, 10, 'B')
    m.put(6, 8, 'E')
    chests(m, [(6, 46), (28, 58), (40, 56), (78, 58), (78, 38), (78, 16), (56, 16), (28, 20), (52, 40), (38, 6)])
    for (x, y, s) in [(18, 52, 'p3'), (44, 52, 'm2 a1'), (68, 48, 'p2 m1 a1'), (66, 24, 's1 p2'), (40, 30, 'm2 p2')]:
        m.pack(x, y, s, 3)
    finish(m, 'pma', '', 0, 9)
    return m


def rice():
    m = Map('rice', 100, 72, 'japan', seed=171, mods=['thunder'], enemies=JAP)
    # Flooded rice terraces in a thunderstorm; free the farmers, open the dam's sluice
    for (cx, cy, rx, ry) in [(12, 60, 10, 9), (30, 52, 14, 10), (24, 28, 12, 10), (48, 16, 14, 9), (56, 40, 14, 12), (78, 24, 12, 10), (82, 54, 13, 11)]:
        m.blob(cx, cy, rx, ry)
    for (cx, cy) in [(36, 56), (52, 44), (30, 24), (80, 50)]:
        m.blob(cx, cy, 5, 3, '~', 0.05)
    m.river([(66, 2), (68, 20), (66, 40), (70, 70)], 4)
    for y in range(28, 46):
        for x in range(60, 74):
            if m.get(x, y) == '~':
                m.set(x, y, 'S')
    m.road([(8, 62), (30, 52), (44, 46), (56, 40), (66, 36), (80, 40), (82, 54), (90, 62)], 3)
    m.road([(30, 52), (24, 30), (48, 16), (60, 24)], 2)
    m.road([(66, 36), (78, 24)], 2)
    lv = m.put(*m.snap(50, 10), 'L', 'lever.dam')
    m.wire([lv], ['S'], note='the dam sluice drains the flooded ford', blocks=False)
    for (i, (x, y)) in enumerate([(18, 66), (16, 24), (44, 52), (84, 18)]):
        m.put(*m.snap(x, y), 'X', f'cage.{i}')
    m.put(8, 64, 'P')
    checkpoint(m, 28, 56, 1)
    checkpoint(m, 26, 32, 2)
    checkpoint(m, 46, 20, 3)
    checkpoint(m, 56, 36, 4)
    checkpoint(m, 80, 44, 5)
    m.put(92, 62, 'E')
    chests(m, [(4, 52), (20, 18), (62, 14), (90, 26), (88, 66)])
    secret(m, None, (40, 4), 2.0, 1)
    for (x, y, s) in [(30, 50, 'p3 r2'), (24, 26, 'p2 a2'), (48, 16, 'p3 r1'), (56, 42, 'p2 a1 m1'), (78, 24, 'r3 p2'), (84, 56, 'p3 a2')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(12, 60, 8, 6), (24, 28, 10, 8), (48, 16, 10, 8), (78, 24, 10, 8), (82, 54, 10, 8)]:
        m.decor(x, y, r, 'Tty', n)
    finish(m, 'pprra', 'TTt', 0.3)
    return m


def bamboo():
    m = Map('bamboo', 96, 72, 'japan', seed=173, mods=['fog'], enemies=dict(JAP, l='ninja', p='ninja'))
    # A maze of bamboo in thick fog; little shrines mark the way to the mountain shrine
    for (cx, cy, rx, ry) in [(10, 62, 8, 7), (26, 54, 10, 8), (16, 34, 9, 9), (36, 22, 11, 9), (56, 34, 12, 11), (48, 58, 11, 8), (74, 54, 11, 10), (78, 24, 12, 11), (88, 8, 7, 5)]:
        m.blob(cx, cy, rx, ry)
    m.road([(8, 64), (26, 54), (16, 36), (36, 22), (56, 34), (48, 58), (74, 54), (78, 26), (88, 8)], 2)
    m.road([(56, 34), (78, 26)], 2)
    m.road([(26, 54), (48, 58)], 2)
    # bamboo screens split the clearings into lanes
    for (a, b) in [((20, 44), (40, 44)), ((44, 14), (44, 28)), ((62, 46), (86, 46)), ((66, 14), (66, 30))]:
        m.wall_line([a, b], '#')
    barrier(m, (74, 13), (96, 13), (85, 13), 2, 'shrine', (44, 58), 'shrine gate, lever by the pond', c='#')
    m.blob(52, 62, 4, 2, '~', 0.05)
    m.put(8, 66, 'P')
    checkpoint(m, 24, 56, 1)
    checkpoint(m, 16, 38, 2)
    checkpoint(m, 36, 26, 3)
    checkpoint(m, 56, 30, 4)
    checkpoint(m, 76, 50, 5)
    m.put(90, 8, 'E')
    chests(m, [(4, 56), (30, 14), (60, 44), (88, 30), (40, 66)])
    secret(m, None, (90, 60), 2.0, 1)
    for (x, y, s) in [(26, 52, 'l2 p1'), (16, 34, 'l2 a1'), (36, 22, 'l3'), (56, 36, 'l2 w2'), (48, 58, 'l2 r2'), (74, 54, 'l3 a1'), (78, 24, 'l2 s1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(26, 54, 9, 6), (36, 22, 10, 6), (56, 34, 11, 8), (78, 24, 10, 8)]:
        m.decor(x, y, r, 'Tty', n)
    finish(m, 'llwa', 'TTT', 0.45)
    return m


def torii():
    m = Map('torii', 100, 70, 'japan', seed=179, enemies=dict(JAP, w='kitsune', m='foximage'))
    # Mountain path through a thousand gates; three bells in the right order open the inner shrine
    for (cx, cy, rx, ry) in [(10, 60, 8, 7), (26, 50, 11, 9), (42, 40, 10, 8), (58, 30, 12, 10), (36, 16, 12, 8), (78, 20, 12, 10), (80, 48, 12, 10)]:
        m.blob(cx, cy, rx, ry)
    path = [(8, 62), (26, 50), (42, 40), (58, 30), (78, 22), (80, 46), (90, 58)]
    m.road(path, 3)
    m.road([(42, 40), (36, 18)], 2)
    for (a, b) in zip(path, path[1:]):
        for i in range(1, 4):
            t = i / 4
            x, y = int(a[0] + (b[0] - a[0]) * t), int(a[1] + (b[1] - a[1]) * t)
            for side in (-2, 2):
                if m.free(x + side, y):
                    m.set(x + side, y, 'y')
    bells = [m.put(*m.snap(30, 14), 'N', 'bell.0'), m.put(*m.snap(42, 18), 'N', 'bell.1'), m.put(*m.snap(36, 10), 'N', 'bell.2')]
    gs = wall_gate(m, (64, 36), (98, 36), (80, 36), 2, 'inner')
    m.wire(bells, gs, 'seq', 'the three shrine bells, rung in the order of the inscription')
    m.put(8, 64, 'P')
    checkpoint(m, 24, 54, 1)
    checkpoint(m, 42, 44, 2)
    checkpoint(m, 38, 22, 3)
    checkpoint(m, 74, 26, 4)
    m.put(92, 60, 'E')
    chests(m, [(4, 52), (20, 44), (52, 22), (90, 14), (70, 56)])
    secret(m, None, (60, 4), 2.0, 1)
    for (x, y, s) in [(26, 50, 'p3 w1'), (42, 40, 'w2 a1'), (58, 30, 'p2 w2'), (36, 16, 'm2 p1'), (78, 20, 'p3 a1'), (80, 50, 'w2 s1 p1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(26, 50, 9, 6), (58, 30, 10, 6), (78, 20, 10, 8), (80, 48, 10, 6)]:
        m.decor(x, y, r, 'TTt', n)
    finish(m, 'pwwa', 'TTt', 0.3)
    return m


def forge():
    m = Map('forge', 96, 70, 'volcano', 'boss', seed=181, boss='boss_fireoni', dark=True, enemies=VOL)
    # Into the fire mountain: lava fields, the old foundry with fire jets, the Fire Oni at the great anvil
    for (cx, cy, rx, ry) in [(10, 60, 8, 7), (28, 52, 12, 10), (24, 26, 12, 10), (48, 16, 12, 8), (52, 42, 14, 12), (76, 24, 12, 11), (78, 54, 13, 11)]:
        m.blob(cx, cy, rx, ry)
    lava(m, [(40, 70), (40, 50), (36, 34), (40, 4)], 4)
    lava(m, [(64, 70), (64, 44), (62, 4)], 3)
    m.road([(8, 62), (28, 52), (52, 42), (76, 26), (78, 54)], 3)
    m.road([(28, 52), (24, 28), (48, 16), (76, 26)], 2)
    m.rect(44, 34, 60, 50, ',', '#', enclose=True)
    door(m, 44, 44, ',')
    door(m, 44, 45, ',')
    traps(m, [(47, 37), (50, 40), (53, 37), (56, 40), (47, 46), (50, 44), (53, 47), (56, 44)], '*', (20, 22), 'foundry', 'shuts the foundry fire jets')
    barrier(m, (64, 40), (95, 40), (77, 40), 2, 'anvil', (44, 12), 'anvil hall gate, lever on the upper ledge', c='#')
    m.put(8, 64, 'P')
    checkpoint(m, 26, 56, 1)
    checkpoint(m, 26, 30, 2)
    checkpoint(m, 50, 20, 3)
    checkpoint(m, 72, 22, 4)
    m.put(80, 56, 'B')
    m.put(84, 60, 'E')
    chests(m, [(4, 54), (16, 20), (56, 12), (88, 18), (58, 48)])
    secret(m, None, (88, 6), 1.8, 1)
    for (x, y, s) in [(28, 50, 'p3 a1'), (24, 26, 'p2 k1'), (48, 16, 'R1 p2'), (52, 38, 'p2 a1'), (76, 24, 'R1 a2'), (72, 52, 'p2 k1')]:
        m.pack(x, y, s)
    m.decor(52, 42, 10, 'xb', 4)
    m.decor(78, 54, 10, 'x', 4)
    finish(m, 'ppak', 'o', 0.15)
    return m


def duel():
    m = Map('duel', 100, 64, 'japan', 'boss', seed=191, boss='boss_benkei', enemies=JAP)
    # Three honour duels on the way to the red bridge, where General Benkei bars the crossing
    for (cx, cy, rx, ry) in [(10, 32, 8, 8), (26, 28, 10, 9), (42, 40, 10, 9), (58, 26, 10, 9), (90, 32, 9, 12)]:
        m.blob(cx, cy, rx, ry)
    m.river([(72, 0), (74, 20), (72, 40), (76, 64)], 8)
    m.road([(6, 32), (26, 28), (42, 40), (58, 26), (70, 32), (86, 32)], 3)
    duels = []
    for (i, (x, y, foe)) in enumerate([(26, 28, 'samurai*1'), (42, 40, 'samurai*1 ashigaru*2'), (58, 26, 'samurai*2')]):
        v = m.put(x, y, 'V', f'duel.{i}')
        m.waves[v] = ([foe], True)
        duels.append(v)
    gs = wall_gate(m, (66, 1), (66, 63), (66, 32), 2, 'bridge')
    m.wire(duels, gs, 'all', 'three duels won: the bridge guard steps aside')
    m.put(6, 30, 'P')
    checkpoint(m, 20, 30, 1)
    checkpoint(m, 36, 38, 2)
    checkpoint(m, 52, 28, 3)
    checkpoint(m, 62, 32, 4)
    m.put(88, 32, 'B')
    m.put(94, 32, 'E')
    chests(m, [(8, 24), (30, 20), (46, 48), (60, 18), (94, 22)])
    secret(m, None, (40, 6), 2.0, 1)
    for (x, y, s) in [(10, 36, 'r3'), (34, 46, 'p2 a1'), (50, 34, 'a2 p1'), (60, 16, 'p2 a1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(10, 32, 7, 4), (26, 28, 9, 6), (42, 40, 9, 6), (58, 26, 9, 6), (90, 32, 8, 6)]:
        m.decor(x, y, r, 'Tty', n)
    finish(m, 'pra', 'TTt', 0.3, 10)
    return m


def lanterns():
    m = Map('lanterns', 96, 70, 'japan', seed=193, mods=['night'], enemies=NIGHT)
    # The festival street at night: light five lanterns so the ghosts flee and the shrine opens
    for (cx, cy, rx, ry) in [(12, 58, 9, 8), (30, 50, 12, 9), (22, 26, 11, 10), (46, 34, 13, 11), (52, 12, 12, 7), (74, 26, 12, 11), (78, 54, 12, 10)]:
        m.blob(cx, cy, rx, ry)
    m.road([(8, 60), (30, 50), (46, 36), (74, 28), (78, 52), (88, 62)], 3)
    m.road([(30, 50), (22, 28), (52, 12), (74, 28)], 2)
    lamps = [m.put(*m.snap(x, y), 'Q', f'lantern.{i}') for (i, (x, y)) in enumerate([(32, 46), (18, 22), (48, 30), (56, 10), (72, 22)])]
    gs = wall_gate(m, (58, 44), (96, 44), (78, 44), 2, 'shrine')
    m.wire(lamps, gs, 'all', 'all five lanterns lit: the festival shrine opens')
    m.put(8, 62, 'P')
    checkpoint(m, 28, 54, 1)
    checkpoint(m, 26, 30, 2)
    checkpoint(m, 44, 38, 3)
    checkpoint(m, 70, 30, 4)
    m.put(88, 62, 'E')
    chests(m, [(4, 52), (12, 18), (60, 6), (86, 18), (64, 58)])
    secret(m, None, (40, 64), 2.0, 1)
    for (x, y, s) in [(30, 50, 'p3'), (22, 26, 'p2 l1'), (46, 34, 'p3 a1'), (52, 12, 'p2 w1'), (74, 26, 'p3 l1'), (78, 56, 'p3 s1')]:
        m.pack(x, y, s)
    for (cx, cy) in [(30, 50), (46, 34), (78, 54)]:
        m.decor(cx, cy, 10, 'iiy', 8)
    for (x, y, r, n) in [(22, 26, 10, 6), (74, 26, 10, 6)]:
        m.decor(x, y, r, 'TTt', n)
    finish(m, 'ppla', 'TTt', 0.25)
    return m


def kitsune():
    m = Map('kitsune', 92, 70, 'jcastle', 'boss', seed=197, boss='boss_kitsune', enemies=dict(JAP, w='kitsune', m='foximage'), fill='#')
    # Temple of the nine tails: courtyards of fox statues, the queen among her illusions
    hall(m, 4, 50, 32, 66, '.')
    hall(m, 32, 52, 58, 64, ',')
    hall(m, 58, 40, 88, 66, '.')
    hall(m, 58, 22, 88, 40, ',')
    hall(m, 28, 22, 58, 46, '.')
    hall(m, 4, 20, 28, 50, ',')
    hall(m, 24, 2, 70, 20, '.')
    for (x, y) in [(32, 58), (58, 56), (74, 40), (58, 30), (28, 34)]:
        door(m, x, y)
    lever_gate(m, [(58, 30)], (84, 62), 'hall', 'temple hall gate')
    plate_gate(m, [(26, 20)], [(8, 26), (24, 46)], [(12, 34)], 'sanctum', 'sanctum stair: crate on one plate, hero on the other')
    m.put(8, 62, 'P')
    checkpoint(m, 28, 58, 1)
    checkpoint(m, 66, 58, 2)
    checkpoint(m, 74, 28, 3)
    checkpoint(m, 34, 40, 4)
    checkpoint(m, 18, 26, 5)
    m.put(46, 10, 'B')
    m.put(46, 4, 'E')
    chests(m, [(30, 64), (86, 64), (86, 20), (6, 22), (66, 4)])
    for (x, y, s) in [(16, 58, 'w3 p1'), (44, 58, 'w2 a1'), (72, 52, 'p2 w2'), (74, 28, 'a2 w2'), (42, 32, 's1 w2'), (16, 36, 'p2 w1')]:
        m.pack(x, y, s, 3)
    for (cx, cy) in [(16, 58), (72, 52), (42, 32)]:
        m.decor(cx, cy, 10, 'ynT', 6)
    finish(m, 'pwa', '', 0, 9)
    return m


def mine():
    m = Map('mine', 96, 70, 'volcano', seed=199, dark=True, enemies=dict(VOL, k='tengu'))
    # The gold mine: shafts and galleries, a cart line that smashes the sealed treasure gallery
    for (cx, cy, rx, ry) in [(10, 60, 8, 7), (28, 54, 11, 8), (22, 30, 11, 10), (44, 16, 13, 8), (56, 40, 12, 11), (78, 22, 11, 10), (80, 52, 11, 10)]:
        m.blob(cx, cy, rx, ry)
    m.road([(8, 62), (28, 54), (22, 32), (44, 16), (56, 38), (78, 24), (80, 50)], 3)
    m.road([(28, 54), (56, 40)], 2)
    # treasure gallery behind a cracked seam; the cart line ends right in front of it
    m.rect(84, 58, 94, 68, ',', 'O', enclose=True)
    m.put(88, 58, '$')
    rails(m, [(62, 40), (70, 40), (70, 50), (80, 50), (88, 50), (88, 57)])
    m.put(62, 40, 'U', 'cart')
    lever_gate(m, [(70, 32), (71, 32)], (16, 26), 'shaft', 'shaft gate, lever in the west gallery')
    for x in range(66, 76):
        if m.get(x, 32) not in 'D|':
            m.set(x, 32, 'O')
    m.put(8, 64, 'P')
    checkpoint(m, 26, 56, 1)
    checkpoint(m, 24, 34, 2)
    checkpoint(m, 46, 20, 3)
    checkpoint(m, 54, 44, 4)
    checkpoint(m, 78, 26, 5)
    m.put(90, 64, 'E')
    chests(m, [(86, 66), (92, 62), (4, 54), (14, 22), (56, 10)])
    for (x, y, s) in [(28, 52, 'p3'), (22, 28, 'p2 a1'), (44, 16, 'k2 p1'), (56, 42, 'R1 p2'), (78, 22, 'k2 a1'), (80, 54, 'p2 s1')]:
        m.pack(x, y, s)
    m.decor(28, 54, 9, 'xbc', 6)
    m.decor(56, 40, 10, 'xbc', 6)
    finish(m, 'pak', 'o', 0.2)
    return m


def walls():
    m = Map('walls', 100, 70, 'jcastle', seed=211, enemies=dict(JAP, l='yumi'), fill='#')
    # Storm the outer wall: archers in the slits, a ram cart on rails breaks the gate, the inner ward beyond
    hall(m, 4, 46, 96, 66, '.')
    hall(m, 4, 4, 96, 34, ',')
    for x in range(5, 96):
        m.set(x, 40, '#', force=True)
        m.set(x, 34, '#', force=True)
        m.set(x, 46, '#', force=True)
    for x in range(5, 96):
        for y in (35, 36, 37, 38, 39, 41, 42, 43, 44, 45):
            m.set(x, y, '#', force=True)
    rails(m, [(30, 60), (50, 60), (50, 48), (50, 47)])
    m.put(30, 60, 'U', 'ram')
    m.put(50, 46, '$')
    for y in range(34, 46):
        m.put(50, y, '.')
    traps(m, [(20, 47), (34, 47), (66, 47), (80, 47)], 'A')
    lever_gate(m, [(90, 34)], (88, 62), 'sally', 'sally port in the east tower')
    for y in range(35, 47):
        if (90, y) not in m.locked:
            m.put(90, y, '.')
    m.put(8, 62, 'P')
    checkpoint(m, 22, 60, 1)
    checkpoint(m, 62, 56, 2)
    checkpoint(m, 50, 30, 3)
    checkpoint(m, 76, 18, 4)
    m.put(92, 8, 'E')
    chests(m, [(6, 48), (94, 64), (8, 6), (60, 6), (94, 30)])
    for (x, y, s) in [(20, 56, 'p3 a1'), (40, 54, 'p3 s1'), (70, 56, 'p2 a2'), (86, 56, 'p3'), (30, 20, 'p3 l2'), (56, 14, 's1 p2'), (80, 22, 'p2 l2 R1')]:
        m.pack(x, y, s, 3)
    m.decor(50, 56, 30, 'bcx', 12)
    m.decor(50, 18, 30, 'ybx', 12)
    finish(m, 'ppals', '', 0, 9)
    return m


def shogun():
    m = Map('shogun', 100, 74, 'jcastle', 'boss', seed=223, boss='boss_shogun', enemies=dict(JAP, l='ninja'), fill='#')
    # Castle White Heron: the keep's floors, a lantern-lit tea garden, the Shadow Shogun in the top hall
    hall(m, 4, 54, 34, 70, ',')
    hall(m, 34, 56, 66, 68)
    hall(m, 66, 46, 96, 70, ',')
    hall(m, 66, 22, 96, 46)
    hall(m, 30, 26, 66, 50, '.')
    hall(m, 4, 22, 30, 54)
    hall(m, 18, 2, 82, 22, ',')
    for (x, y) in [(34, 62), (66, 62), (80, 46), (66, 36), (30, 38), (20, 22)]:
        door(m, x, y)
    m.blob(48, 38, 7, 4, '~', 0.1)
    traps(m, [(38, 58), (42, 66), (46, 58), (50, 66), (54, 58), (58, 66)], 'A')
    lever_gate(m, [(66, 62)], (8, 58), 'gate', 'keep gate')
    plate_gate(m, [(66, 36)], [(70, 28), (90, 42)], [(76, 32)], 'garden', 'garden door: crate on one plate, hero on the other')
    traps(m, [(10, 28), (16, 32), (22, 28), (10, 40), (16, 44), (22, 40)], '*', (26, 50), 'armoury', 'damps the armoury braziers')
    lever_gate(m, [(20, 22)], (8, 50), 'top', 'stair to the top hall')
    m.put(8, 66, 'P')
    checkpoint(m, 28, 62, 1)
    checkpoint(m, 72, 60, 2)
    checkpoint(m, 80, 30, 3)
    checkpoint(m, 36, 30, 4)
    checkpoint(m, 16, 48, 5)
    m.put(50, 8, 'B')
    m.put(50, 3, 'E')
    chests(m, [(6, 68), (94, 68), (94, 24), (6, 24), (80, 4), (20, 4)])
    for (x, y, s) in [(20, 62, 'p3 a1'), (78, 60, 'l2 p2'), (80, 34, 's1 a2'), (40, 30, 'l2 p2'), (14, 36, 's1 l1 p1'), (30, 12, 'l2 a1'), (70, 12, 's1 a2')]:
        m.pack(x, y, s, 3)
    m.decor(48, 38, 10, 'yTt', 8)
    m.decor(50, 12, 14, 'yx', 6)
    finish(m, 'plsa', '', 0, 9)
    return m


def moon():
    m = Map('moon', 84, 64, 'japan', 'boss', seed=227, boss='boss_moononi', mods=['night'], enemies=NIGHT)
    # The moon garden: a silver pond, stone lanterns to light, the Moon Oni on the island
    for (cx, cy, rx, ry) in [(10, 54, 8, 7), (26, 46, 11, 9), (20, 22, 11, 9), (44, 30, 14, 12), (66, 20, 11, 10), (68, 48, 11, 10)]:
        m.blob(cx, cy, rx, ry)
    m.blob(44, 30, 7, 5, '~', 0.08)
    m.road([(8, 56), (26, 46), (20, 24), (44, 18), (66, 22), (68, 46)], 3)
    m.road([(26, 46), (44, 40), (68, 46)], 2)
    for (i, (x, y)) in enumerate([(24, 42), (16, 18), (60, 16), (64, 52)]):
        m.put(*m.snap(x, y), 'Q', f'lantern.{i}')
    lever_gate(m, [(56, 42), (56, 43)], (14, 26), 'island', 'garden gate to the island')
    for y in range(36, 60):
        if m.get(56, y) not in 'D':
            m.set(56, y, '#')
    m.wall_line([(57, 36), (82, 36)], '#')
    m.put(8, 58, 'P')
    checkpoint(m, 24, 50, 1)
    checkpoint(m, 20, 26, 2)
    checkpoint(m, 46, 18, 3)
    checkpoint(m, 64, 26, 4)
    m.put(70, 50, 'B')
    m.put(76, 56, 'E')
    chests(m, [(4, 46), (12, 14), (74, 12), (80, 40), (36, 44)])
    for (x, y, s) in [(26, 46, 'p3'), (20, 22, 'p2 a1'), (44, 18, 'p3'), (66, 20, 'p2 s1')]:
        m.pack(x, y, s)
    for (x, y, r, n) in [(26, 46, 9, 6), (20, 22, 9, 6), (66, 20, 9, 6), (44, 30, 12, 8)]:
        m.decor(x, y, r, 'TTy', n)
    finish(m, 'ppa', 'TTt', 0.25)
    return m


MAPS = [
    ('PUDDLE_FIELDS', puddle_fields), ('CROOKBROOK', crookbrook), ('TOLL_ROAD', toll_road),
    ('BRIDGE', bridge), ('OUTWORKS', outworks), ('GATEHOUSE', gatehouse), ('BAILEY', bailey),
    ('DUNGEON', dungeon), ('CHAPEL', chapel), ('KEEP', keep),
    ('OASIS', oasis), ('CARAVAN', caravan), ('DUNES', dunes), ('TOMB', tomb), ('HARBOR', harbor),
    ('BAZAAR', bazaar), ('CISTERNS', cisterns), ('GARDENS', gardens), ('STARGAZER', stargazer), ('PALACE', palace),
    ('LAMP', lamp),
    ('RICE', rice), ('BAMBOO', bamboo), ('TORII', torii), ('FORGE', forge), ('DUEL', duel),
    ('LANTERNS', lanterns), ('KITSUNE', kitsune), ('MINE', mine), ('WALLS', walls), ('SHOGUN', shogun),
    ('MOON', moon),
]


def main():
    parts = ['// Generated by tools/genmaps.py. Edit the specs there, not this file.',
             '// Legend: see engine/map.ts.',
             'import type { MapDef } from "../engine/map";', '']
    for const, fn in MAPS:
        m = fn()
        m.clear_exit()
        m.free_levers()
        m.check()
        parts.append(m.ts(const))
        parts.append('')
        n_en = sum(c in ENEMY for row in m.g for c in row)
        print(f'{m.id:14s} {m.w}x{m.h} enemies={n_en} wires={len(m.wires)}')
    parts.append(f'export const CAMPAIGN_MAPS: MapDef[] = [{", ".join(c for c, _ in MAPS)}];')
    with open(OUT, 'w') as f:
        f.write('\n'.join(parts) + '\n')


if __name__ == '__main__':
    main()
