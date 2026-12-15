#!/usr/bin/env python3
"""Neutral emblems on the team buildings (revision 11.11.2026, owner's go after LOR-40).

Burg, barracks and tower carried a cross (Kingdom) or a crescent (Sultanate) on their flags and
banners. Lords swapped the same marks for its neutral faction emblems, lion and palm; this runs
that swap (games/lords/scripts/neutral-emblems.py: finding the marks, painting the cloth over,
setting the emblem in the old colour) on the Schlammschlacht buildings, so both games show the
same emblems.

    python3 scripts/neutral-emblems.py

Run it again after importing new building art. Without marks left it changes nothing. The @1
copies and the atlas are build output and follow on the next build.
"""
import importlib.util
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.join(HERE, '..', 'client', 'assets', 'herpderp')
LORDS = os.path.join(HERE, '..', '..', 'lords', 'scripts', 'neutral-emblems.py')

spec = importlib.util.spec_from_file_location('lords_emblems', LORDS)
ne = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ne)

# Side 0 is the Kingdom, side 1 the Sultanate (shared/map.js).
FILES = {f'{b}_{side}': fac for side, fac in ((0, 'kingdom'), (1, 'sultanate'))
         for b in ('burg', 'burg_ruin', 'barracks', 'barracks_ruin', 'tower', 'tower_ruin')}
# Crosses on the small corner flags of the Burg are squatter than the shape test allows for the
# Kingdom (box 36 x 44). Boxes as (x0, y0, x1, y1).
EXTRA = {'burg_0': [(149, 311, 186, 356), (925, 311, 963, 356)]}


def extra(a, fac, name):
    m = ne.classes(a, ne.FACTIONS[fac]['mark'])
    found = []
    for x0, y0, x1, y1 in EXTRA.get(name, ()):
        sign = np.zeros_like(m)
        sign[y0:y1, x0:x1] = m[y0:y1, x0:x1]
        if sign.sum() >= 12 and not ne.is_emblem(a, sign, fac):
            found.append((sign, sign, np.median(a[sign][:, :3], 0)))
    return found


def main():
    total = 0
    for name, fac in FILES.items():
        path = os.path.join(ART, name + '.png')
        src = Image.open(path)
        a = np.array(src.convert('RGBA'))
        found = ne.marks(a, fac) + extra(a, fac, name)
        for sign, whole, col in found:
            a, paintable = ne.paint_over(a, whole, fac, 3)
            a = ne.place(a, ne.figure(fac), sign, col, paintable, False)
        if found:
            Image.fromarray(a, 'RGBA').save(path, optimize=True)
            print(f'{name}: {len(found)} sign(s)')
        total += len(found)
    print('done,', total, 'signs')


if __name__ == '__main__':
    main()
