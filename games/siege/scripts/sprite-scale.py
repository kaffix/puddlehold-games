# Normalises figure sizes in a sheet set's manifest (client/assets/<set>/manifest.json) by
# adjusting the supersample factor `ss` the renderer divides by: 1) whole types are scaled so
# the animals, villagers, creeps, heroes and bosses are to scale with each other (a hen is
# smaller than a villager, a rat smaller than a hen), 2) within a type every walk, eat,
# attack, cast, special and hit frame is brought to the body mass of the idle frame, so a
# figure keeps its size while it moves. Mass is the count of opaque pixels, which is far more
# stable across poses than the bounding box. Usage: python3 scripts/sprite-scale.py <set>
import json, re, sys
from PIL import Image

# Drawn size relative to the sheet, per type (1 = as drawn). Bosses stay as they are. Chicken
# and goose come from scripts/sheet-import.py already at their final size.
TYPE_SCALE = {
    'rat': 0.7, 'pig': 0.9, 'sheep': 1.45, 'hen': 0.95,
}
# Poses that must keep the idle size, with the tolerance before a frame is corrected.
CYCLIC = {'walk': 0.10, 'eat': 0.10}
ACTION = {'attack': 0.15, 'cast': 0.15, 'special': 0.15, 'hit': 0.15, 'ultimate': 0.15}

def mass(path):
    im = Image.open(path).convert('RGBA')
    return sum(1 for a in im.getdata() if a[3] > 40)

def main(set_):
    base = f'client/assets/{set_}'
    m = json.load(open(f'{base}/manifest.json'))
    changed = 0
    # Each entry starts from the sheet's own factor (ss is 2 for figures, 1 for tiles); the
    # original is kept under `ss0` so the script can be re-run.
    for k, v in m.items():
        if 'ss0' not in v: v['ss0'] = v.get('ss', 2)
    frames = {}
    for k in m:
        mm = re.match(r'^([A-Za-z0-9]+)_(idle|walk|eat|attack|cast|special|hit|ultimate|dead)(\d*)(_p\d)?$', k)
        if mm: frames.setdefault((mm.group(1), mm.group(4) or ''), []).append((k, mm.group(2)))
    for (t, ph), fs in frames.items():
        idle = f'{t}_idle{ph}'
        if idle not in m: continue
        mi = mass(f'{base}/{idle}.png')
        ts = TYPE_SCALE.get(t, 1)
        for k, pose in fs:
            ss0 = m[k]['ss0']
            s = 1.0
            tol = CYCLIC.get(pose) or ACTION.get(pose)
            if tol and k != idle:
                mf = mass(f'{base}/{k}.png')
                r = (mi / mf) ** 0.5 if mf else 1
                if abs(r - 1) > tol: s = r
            ss = round(ss0 / (s * ts), 3)
            if ss != m[k].get('ss'): changed += 1
            m[k]['ss'] = ss
    # Ambient animals without an idle key (hen, sheep: bare key plus walk/eat).
    for t in ('hen', 'sheep'):
        if t not in m: continue
        mi = mass(f'{base}/{t}.png'); ts = TYPE_SCALE.get(t, 1)
        for k in m:
            if k == t or re.match(rf'^{t}_(walk|eat)\d+$', k):
                s = 1.0
                if k != t:
                    mf = mass(f'{base}/{k}.png'); r = (mi / mf) ** 0.5 if mf else 1
                    if abs(r - 1) > 0.1: s = r
                ss = round(m[k]['ss0'] / (s * ts), 3)
                if ss != m[k].get('ss'): changed += 1
                m[k]['ss'] = ss
    json.dump(m, open(f'{base}/manifest.json', 'w'), indent=1)
    print(f'{set_}: {changed} entries rescaled')

if __name__ == '__main__':
    main(sys.argv[1])
