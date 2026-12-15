#!/usr/bin/env python3
"""Quick ASCII map sanity check while authoring: row widths and BFS reachability
(gates, sluices, ice, crates treated as passable)."""
import sys, re, collections
src = open(sys.argv[1]).read()
for m in re.finditer(r'id: "([^"]+)".*?rows: \[(.*?)\]', src, re.S):
    mid, body = m.group(1), m.group(2)
    rows = re.findall(r'"((?:[^"\\]|\\.)*)"', body)
    rows = [r.replace('\\"', '"').replace("\\\\", "\\") for r in rows]
    w = max(len(r) for r in rows)
    bad = [i for i, r in enumerate(rows) if len(r) != w]
    block = set('#OWH% ~') | set('CbhfxTouvn')
    def passable(x, y):
        if y < 0 or y >= len(rows) or x < 0 or x >= len(rows[y]): return False
        return rows[y][x] not in block
    start = next((x, y) for y, r in enumerate(rows) for x, c in enumerate(r) if c == 'P')
    seen = {start}; q = collections.deque([start])
    while q:
        x, y = q.popleft()
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
            n = (x+dx, y+dy)
            if n not in seen and passable(*n): seen.add(n); q.append(n)
    need = [(c, x, y) for y, r in enumerate(rows) for x, c in enumerate(r) if c in 'E123456789BCL_K']
    unreach = []
    for c, x, y in need:
        if c in 'CL':  # interact from a neighbour
            ok = any((x+dx, y+dy) in seen for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)))
        else:
            ok = (x, y) in seen
        if not ok: unreach.append((c, x, y))
    print(f"{mid}: {w}x{len(rows)} widths-bad={bad} unreachable={unreach}")
