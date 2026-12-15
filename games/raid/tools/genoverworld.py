#!/usr/bin/env python3
"""Builds the map table diorama of each world: one small isometric island in the game's own
tiles, with a road through all missions. Writes src/maps/overworld.ts (never edit by hand).

Coordinates: u = x - y runs left to right on screen, v = x + y top to bottom.
"""
import json
import math
import random
from collections import deque
from pathlib import Path

N = 40

# Station of each mission in (u, v), left to right; the last one is the boss.
# Missions 6-10 inside the castle: spaced so their flags never touch, the hall stands behind.
CASTLE_STATIONS = [(6, 44), (10, 50), (13, 42), (17, 48), (20, 40)]
# Worlds 2 and 3 add their secret mission last, off the road on a side path.
STATIONS = {
    1: [(-21, 44), (-16, 33), (-10, 45), (-3, 36), (1, 47)] + CASTLE_STATIONS,
    2: [(-21, 40), (-15, 48), (-11, 36), (-2, 45), (2, 35)] + CASTLE_STATIONS + [(-17, 30)],
    3: [(-21, 46), (-16, 36), (-11, 44), (-3, 34), (1, 43)] + CASTLE_STATIONS + [(-9, 54)],
}
# Station the secret path leaves from.
SECRET_FROM = {2: 2, 3: 2}
# Castle yard (x0, x1, y0, y1) inside its wall ring and moat.
CASTLE = {1: (18, 32, 6, 17), 2: (18, 32, 6, 17), 3: (18, 32, 6, 17)}
# Theme, castle wall character, wall kind override for "#", tree density.
STYLE = {
    1: ("meadow", "%", None, 1.0),
    2: ("desert", "#", None, 0.45),
    3: ("japan", "#", "plaster", 0.8),
}


ATLAS = json.loads(Path("public/assets/atlas/atlas.json").read_text())["sprites"]
# Same as DRAW_SCALE in src/engine/render.ts.
DRAW_SCALE = {"oak": 0.85, "pine": 0.85, "bush": 0.9, "bush2": 0.9, "rock": 0.9, "boulder": 0.9, "chest": 1, "crate": 0.95,
              "barrels": 0.8, "hay": 0.8, "fence": 1, "brazier": 1.5, "well": 0.9, "camp_tent": 0.8, "statue": 0.8}


# Base size in tiles where the sprite's width misleads (the keep's foot sits mid-sprite).
BASE = {"keep": 4, "cave": 2}


def xy(u, v):
    return (u + v) // 2, (v - u) // 2


def generate(world, seed):
    rnd = random.Random(seed)
    g = [["." for _ in range(N)] for _ in range(N)]
    land = [[False] * N for _ in range(N)]

    def edge_val(x, y):
        u, v = x - y, x + y
        n = 0.06 * math.sin(x * 0.9 + seed) + 0.06 * math.cos(y * 1.1 + seed * 2)
        return (u / 25.5) ** 2 + ((v - 39) / 20) ** 2 + n

    for y in range(N):
        for x in range(N):
            e = edge_val(x, y)
            if e > 1.0:
                g[y][x] = " "
            elif e > 0.84 or (e > 0.74 and x + y < 40):
                g[y][x] = "O"
            else:
                land[y][x] = True

    stations = [xy(u, v) for u, v in STATIONS[world]]
    keep_out = set()  # tiles that must stay free (road, stations)

    # the Krummbach: a wiggling band around u = -8
    river = set()
    for y in range(N):
        for x in range(N):
            if not land[y][x]:
                continue
            u, v = x - y, x + y
            c = -7 + 2.0 * math.sin(v * 0.22)
            if abs(u - c) <= 1.2:
                river.add((x, y))
    for x, y in river:
        g[y][x] = "~"
    # river runs into the rocks at both ends
    for y in range(N):
        for x in range(N):
            if g[y][x] == "O":
                u, v = x - y, x + y
                c = -7 + 2.0 * math.sin(v * 0.22)
                if abs(u - c) <= 1.2 and edge_val(x, y) <= 0.93:
                    g[y][x] = "~"

    # castle: an axis-aligned wall ring with a moat, on the right of the screen
    cx0, cx1, cy0, cy1 = CASTLE[world]
    for y in range(cy0 - 2, cy1 + 3):
        for x in range(cx0 - 2, cx1 + 3):
            if not (0 <= x < N and 0 <= y < N) or g[y][x] == " ":
                continue
            ring = x in (cx0 - 1, cx1 + 1) or y in (cy0 - 1, cy1 + 1)
            inside = cx0 <= x <= cx1 and cy0 <= y <= cy1
            if inside:
                g[y][x] = ":"
                land[y][x] = True
            elif ring and cx0 - 1 <= x <= cx1 + 1 and cy0 - 1 <= y <= cy1 + 1:
                g[y][x] = STYLE[world][1]
                land[y][x] = False
            elif (x in (cx0 - 2, cx1 + 2) or y in (cy0 - 2, cy1 + 2)) and g[y][x] != "O":
                g[y][x] = "~"
                land[y][x] = False

    # the road: L-shaped runs along the tile axes, which read as straight iso diagonals
    road = []
    segs = list(zip(stations[:10], stations[1:10]))
    if len(stations) > 10:
        segs.append((stations[SECRET_FROM[world]], stations[10]))
    for k, ((ax, ay), (bx, by)) in enumerate(segs):
        # pick the corner that stays on open land
        def bad(cx, cy):
            return g[cy][cx] in " O%#" or (cx, cy) in river
        corner = (bx, ay) if not bad(bx, ay) or bad(ax, by) else (ax, by)
        x, y = ax, ay
        road.append((x, y))
        for tx, ty in (corner, (bx, by)):
            while (x, y) != (tx, ty):
                x += (tx > x) - (tx < x)
                y += (ty > y) - (ty < y)
                road.append((x, y))
    for x, y in road:
        if g[y][x] in "~":
            g[y][x] = "="
        else:
            g[y][x] = ","
        land[y][x] = True
        for nx in range(x - 1, x + 2):
            for ny in range(y - 1, y + 2):
                keep_out.add((nx, ny))
    for sx, sy in stations:
        for nx in range(sx - 2, sx + 3):
            for ny in range(sy - 2, sy + 3):
                keep_out.add((nx, ny))
                if 0 <= nx < N and 0 <= ny < N and g[ny][nx] == "O":
                    g[ny][nx] = "."

    placed = {}
    rects = []  # screen boxes (iso px at zoom 1) of everything that must not overlap

    def tile_px(x, y):
        return (x - y) * 32, (x + y + 1) * 16

    # station markers: the hero on the tile, the flag and number plate up right (see diorama.ts)
    for sx_, sy_ in stations:
        px, py = tile_px(sx_, sy_)
        rects.append((px - 24, py - 92, px + 70, py + 6))

    def sprite_box(key, x, y):
        """Screen box of a landmark sprite, trimmed a little for its transparent corners."""
        name, _, sc = key.partition("@")
        e = ATLAS.get(name)
        px, py = tile_px(x, y)
        if not e:
            return (px - 22, py - 70, px + 22, py + 4), 1
        k = (float(sc) if sc else 1.0) * DRAW_SCALE.get(name, 1.0) / e["ss"]
        l, t = px - e["ax"] * k, py - e["ay"] * k
        w, h = e["w"] * k, e["h"] * k
        trim = 0.12
        box = (l + w * trim, t + h * trim, l + w * (1 - trim), t + h - h * trim * 0.3)
        # base of the building in tiles behind its foot (front corner of the diamond)
        n = BASE.get(name) or max(1, int(w * 0.85 / 64))
        return box, n

    def hits(a, b):
        return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

    def put(x, y, ch, key=None):
        if not (0 <= x < N and 0 <= y < N) or (x, y) in keep_out or g[y][x] not in ".:,":
            return False
        box, n = sprite_box(key or ch, x, y)
        base = [(x - i, y - j) for i in range(n) for j in range(n)]
        # the whole base on open ground of one kind (yard or field), clear of road, walls and stations
        kind = g[y][x]
        if any(not (0 <= bx < N and 0 <= by < N) or (bx, by) in keep_out or g[by][bx] != kind for bx, by in base):
            return False
        if any(hits(box, r) for r in rects):
            return False
        # big buildings keep a tile of room in front to walls, water and the island's edge
        if n >= 2:
            for bx in range(x - n + 1, x + 2):
                for by in range(y - n + 1, y + 2):
                    if not (0 <= bx < N and 0 <= by < N) or g[by][bx] in "%#~O= ":
                        return False
        g[y][x] = ch
        if key:
            placed[(x, y)] = key
        for t in base:
            keep_out.add(t)
        rects.append(box)
        return True

    def lm(i, dx, dy, key):
        """Landmark near station i, offset in tiles; takes the closest free spot around it."""
        bx, by = stations[i] if i >= 0 else (0, 0)
        bx, by = bx + dx, by + dy
        for r in range(0, 8):
            for ox in range(-r, r + 1):
                for oy in range(-r, r + 1):
                    ch, k = (key, None) if len(key) == 1 else ("&", key)
                    if max(abs(ox), abs(oy)) == r and put(bx + ox, by + oy, ch, k):
                        return
        print(f"world {world}: landmark {key} near station {i + 1} has no room")

    cx0, cx1, cy0, cy1 = CASTLE[world]
    if world == 1:
        lm(-1, 21, 9, "keep")
        lm(0, -3, 0, "house_a"); lm(0, 0, -3, "house_c"); lm(0, 0, 3, "well"); lm(0, 3, 0, "hay")
        lm(1, -3, 0, "camp_tent"); lm(1, 0, -3, "camp_tent"); lm(1, 3, 0, "woodpile")
        lm(2, -3, 0, "stall"); lm(2, 0, 3, "barrels"); lm(2, 3, 0, "sacks")
        lm(3, 0, -3, "camp_tent"); lm(3, 3, 0, "fence")
        lm(4, 0, 3, "hay"); lm(4, -3, 0, "house_a")
        lm(5, 0, 3, "cart_empty")
        lm(6, 3, 0, "barracks")
        lm(7, -3, 0, "cave")
        lm(8, 3, 0, "house_c"); lm(8, 0, 3, "statue")
        lm(9, 3, 0, "camp_tent")
    else:
        # Lords building sprites: hall (palace / castle keep), barracks, workshop, farm, tower
        f = "or" if world == 2 else "jp"
        lm(-1, 21, 9, f"bld_{f}_hall@0.6")
        lm(6, 3, 0, f"bld_{f}_barracks@0.8")
        lm(8, 3, 0, f"bld_{f}_tower@0.8")
        lm(0, 0, -3, f"bld_{f}_farm")
        lm(2, 0, -3, f"bld_{f}_workshop@0.8")
        # "y" is an obelisk in the Sultanate and a stone lantern in the Shogunate
        lm(9, -2, 0, "y"); lm(9, 2, 0, "y"); lm(5, 0, -3, "y"); lm(5, 3, 0, "y")
        if world == 2:
            lm(0, -3, 0, "camp_tent"); lm(0, 0, 3, "well"); lm(0, 3, 0, "camp_tent")
            lm(1, -3, 0, "camp_tent"); lm(1, 3, 0, "sacks"); lm(1, 0, 3, "cart_empty")
            lm(2, -3, 0, "stall"); lm(2, 3, 0, "stall"); lm(2, 0, -3, "sacks")
            lm(3, 0, -3, "y"); lm(3, 3, 0, "camp_tent")
            lm(4, -3, 0, "stall"); lm(4, 0, 3, "barrels")
            lm(6, 3, 0, "stall"); lm(7, -3, 0, "cave"); lm(8, 3, 0, "gold_pile")
            lm(10, 0, -3, "y"); lm(10, 3, 0, "gold_pile")
        else:
            lm(0, -3, 0, "y"); lm(0, 0, 3, "well"); lm(0, 3, 0, "hay")
            lm(1, -3, 0, "y"); lm(1, 3, 0, "sacks")
            lm(2, -3, 0, "stall"); lm(2, 0, 3, "y")
            lm(3, 0, -3, "N"); lm(3, 3, 0, "y")
            lm(4, -3, 0, "cave"); lm(4, 0, 3, "sacks")
            lm(6, 3, 0, "y"); lm(7, -3, 0, "N"); lm(8, 3, 0, "y")
            lm(10, 0, -3, "y"); lm(10, 3, 0, "y")

    # woods: a few dense clusters, sparse trees elsewhere
    clusters = [(rnd.uniform(-26, 26), rnd.uniform(24, 58)) for _ in range(9)]
    for y in range(N):
        for x in range(N):
            if g[y][x] != "." or (x, y) in keep_out:
                continue
            u, v = x - y, x + y
            d = min(math.hypot(u - cu, (v - cv) * 1.3) for cu, cv in clusters)
            p = (0.75 if d < 3 else 0.35 if d < 5 else 0.05) * STYLE[world][3]
            r = rnd.random()
            if r < p:
                g[y][x] = "T"
            elif r < p + 0.04:
                g[y][x] = "t"
            elif r < p + 0.055:
                g[y][x] = "o"
    # a little life in the castle yard

    # the hero starts at mission 1
    x, y = stations[0]
    g[y][x] = "P"

    # every station must be reachable from the first
    walk = set(".,:;\"'=P")
    q = deque([stations[0]])
    seen = {stations[0]}
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < N and 0 <= ny < N and (nx, ny) not in seen and g[ny][nx] in walk:
                seen.add((nx, ny))
                q.append((nx, ny))
    for i, s in enumerate(stations):
        assert s in seen, f"world {world}: station {i + 1} unreachable"

    rows = ["".join(r).rstrip() for r in g]
    lm_order = [placed[(x, y)] for y in range(N) for x in range(N) if (x, y) in placed and g[y][x] == "&"]
    return rows, lm_order, stations


def main():
    out = [
        "// Map table dioramas: one small island per world in the game's own tiles.",
        "// Generated by tools/genoverworld.py, do not edit by hand.",
        "",
        'import type { MapDef } from "../engine/map";',
        "",
        "export interface Overworld {",
        "  map: MapDef;",
        "  /** Tile of each mission\'s station: the ten in order, then the secret one. */",
        "  stations: [number, number][];",
        "}",
        "",
        "export const OVERWORLDS: Record<number, Overworld> = {",
    ]
    for world in STATIONS:
        rows, lms, st = generate(world, 7 + world)
        theme, _, wall, _ = STYLE[world]
        extra = f', wall: "{wall}"' if wall else ""
        out.append(f"  {world}: {{")
        out.append(f'    map: {{ id: "overworld{world}", theme: "{theme}"{extra}, landmarks: {json.dumps(lms)}, rows: [')
        for r in rows:
            out.append(f"      {json.dumps(r)},")
        out.append("    ] },")
        out.append(f"    stations: {[list(s) for s in st]},")
        out.append("  },")
    out.append("};")
    out.append("")
    Path("src/maps/overworld.ts").write_text("\n".join(out))


if __name__ == "__main__":
    main()
