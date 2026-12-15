# Copies frames out of a transparent pixel sheet (the cleaned ChatGPT sheets) into an asset
# folder and merges them into its manifest.json.
#
#   python3 scripts/frame-cut.py <sheet.png> <frames.json> <map.json> <dst-dir>
#   python3 scripts/frame-cut.py - - <map.json> <dst-dir>        (ground tiles only)
#
# frames.json lists {name, x, y, w, h[, ax, ay]} in 1x sheet pixels; the sheet may be the 2x
# version (map.json `scale`, default 2), which the game then draws at ss = scale, so zoom 1
# shows every sprite pixel 1:1 and zoom 2 shows the 2x pixels. map.json: `all` true takes every
# frame under its own name, `map` {frame name: asset key} picks or renames (a frame in neither is
# skipped), `anchor` {key: [fx, fy]} overrides the frame's anchor (default: the JSON's ax/ay,
# else bottom centre), `anchor_all` [fx, fy] does so for every frame, `left` [keys], `drop` [type prefixes] removes older assets of those types
# (key == prefix or prefix_*) first, `tiles` {key: 1x file} copies ground textures as they are
# (ss 1, world-anchored patterns), `reuse` {key: {of}}, `ss` {key: n} overrides the scale (1 draws the 2x sheet double size), `fit` {key: px} widens a clipped frame to its connected pixels, `fill_holes` true or [keys] fills enclosed transparent pixels, `trim` true or [keys] drops slivers of neighbouring frames caught by a tight rectangle. Needs Pillow; not part of the runtime.
import sys, json, os
from PIL import Image

# Bounding box of the opaque pixels connected (8-neighbourhood) to the ones inside the original
# rectangle, so a widened frame does not pick up its neighbours on the sheet.
def grow_bbox(img, ox, oy, w, h):
    a = img.getchannel('A').load()
    W, H = img.size
    seen = set()
    stack = [(x, y) for y in range(oy, oy + h) for x in range(ox, ox + w) if a[x, y]]
    seen.update(stack)
    while stack:
        x, y = stack.pop()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and a[nx, ny]:
                    seen.add((nx, ny)); stack.append((nx, ny))
    xs = [p[0] for p in seen]; ys = [p[1] for p in seen]
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1)

# Fills transparent pixels enclosed by the figure (a cleaning step that keyed out white also
# punched holes into white fur or feathers) with the colour of the nearest opaque pixels.
def fill_holes(img):
    px = img.load()
    W, H = img.size
    outside = set()
    stack = [(x, y) for x in range(W) for y in (0, H - 1) if px[x, y][3] == 0] + [(x, y) for y in range(H) for x in (0, W - 1) if px[x, y][3] == 0]
    outside.update(stack)
    while stack:
        x, y = stack.pop()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in outside and px[nx, ny][3] == 0:
                outside.add((nx, ny)); stack.append((nx, ny))
    holes = [(x, y) for y in range(H) for x in range(W) if px[x, y][3] == 0 and (x, y) not in outside]
    holes_set = set(holes)
    for x, y in holes:
        near = []
        for r in (1, 2, 3, 4):
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and px[nx, ny][3] == 255 and (nx, ny) not in holes_set: near.append(px[nx, ny][:3])
            if near: break
        if near:
            near.sort(key=lambda c: c[0] + c[1] + c[2])
            px[x, y] = (*near[len(near) // 2], 255)
    return len(holes)

# Tightly packed sheets: a frame's rectangle also catches slivers of its neighbours. Keeps the
# opaque components connected to the core (a band around the anchor, full height) and those
# lying wholly inside the rectangle; a component touching the edge without reaching the core
# is a neighbour and goes. Returns the kept pixels' bounding box, or None if nothing is left.
def trim_neighbours(img, ax):
    a = img.getchannel('A').load()
    W, H = img.size
    core = (max(0, ax - W // 5), min(W, ax + W // 5))
    seen = set()
    keep = set()
    for sy in range(H):
        for sx in range(W):
            if (sx, sy) in seen or not a[sx, sy]: continue
            comp = [(sx, sy)]; seen.add((sx, sy)); stack = [(sx, sy)]
            edge = False; incore = False
            while stack:
                x, y = stack.pop()
                if x == 0 or y == 0 or x == W - 1 or y == H - 1: edge = True
                if core[0] <= x < core[1]: incore = True
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = x + dx, y + dy
                        if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen and a[nx, ny]:
                            seen.add((nx, ny)); stack.append((nx, ny)); comp.append((nx, ny))
            if incore or not edge: keep.update(comp)
    px = img.load()
    for (x, y) in seen - keep: px[x, y] = (0, 0, 0, 0)
    if not keep: return None
    xs = [q[0] for q in keep]; ys = [q[1] for q in keep]
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1)

# Sheets delivered on a magenta (#FF00FF) key colour instead of transparency: those pixels
# become transparent. Pure white stays, so white plumage and cloth keep their pixels.
def key_out(img):
    px = img.load()
    n = 0
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a and r > 230 and g < 40 and b > 230:
                px[x, y] = (0, 0, 0, 0); n += 1
    return n

src, frames_path, map_path, dst = sys.argv[1:5]
spec = json.load(open(map_path))
k = spec.get('scale', 2)
os.makedirs(dst, exist_ok=True)
man_path = os.path.join(dst, 'manifest.json')
manifest = json.load(open(man_path)) if os.path.exists(man_path) else {}
anchors = spec.get('anchor', {})
# `anchor_all` [fx, fy] anchors every frame of the sheet the same way (effects, projectiles).
anchor_all = spec.get('anchor_all')
lefts = set(spec.get('left', []))

for p in spec.get('drop', []):
    for key in [key for key in manifest if key == p or key.startswith(p + '_')]:
        f = os.path.join(dst, manifest[key].get('file', f'{key}.png'))
        del manifest[key]
        used = any(e.get('file', f'{n}.png') == os.path.basename(f) for n, e in manifest.items())
        if os.path.exists(f) and not used: os.remove(f)
        print('drop', key)

if src != '-':
    frames = json.load(open(frames_path))['frames']
    im = Image.open(src).convert('RGBA')
    names = spec.get('map', {})
    for f in frames:
        key = names.get(f['name'], f['name'] if spec.get('all') else None)
        if not key: continue
        box = [f['x'] * k, f['y'] * k, (f['x'] + f['w']) * k, (f['y'] + f['h']) * k]
        fit = spec.get('fit', {}).get(key)
        if fit:
            # The sheet's rectangle clips this frame: widen it by `fit` 1x pixels, then shrink to
            # the opaque pixels (anchor follows the shift).
            wide = im.crop((box[0] - fit * k, box[1] - fit * k, box[2] + fit * k, box[3] + fit * k))
            bb = grow_bbox(wide, fit * k, fit * k, box[2] - box[0], box[3] - box[1])
            box = [box[0] - fit * k + bb[0], box[1] - fit * k + bb[1], box[0] - fit * k + bb[2], box[1] - fit * k + bb[3]]
            f = {**f, 'ax': f['ax'] + (f['x'] * k - box[0]) // k, 'ay': f['ay'] + (f['y'] * k - box[1]) // k} if 'ax' in f else f
        out = im.crop(tuple(box))
        key_out(out)
        if spec.get('trim') is True or key in spec.get('trim', []):
            ax0 = f['ax'] * k if 'ax' in f else out.width // 2
            bb = trim_neighbours(out, ax0)
            if bb:
                out = out.crop(bb)
                if 'ax' in f: f = {**f, 'ax': (ax0 - bb[0]) // k, 'ay': (f['ay'] * k - bb[1]) // k}
        if spec.get('fill_holes') is True or key in spec.get('fill_holes', []):
            print('filled', fill_holes(out), 'hole pixels in', key)
        out.save(os.path.join(dst, f'{key}.png'), optimize=True)
        if key in anchors or anchor_all:
            fx, fy = anchors.get(key, anchor_all)
            ax, ay = round(out.width * fx), round(out.height * fy)
        elif 'ax' in f:
            ax, ay = f['ax'] * k, f['ay'] * k
        else:
            ax, ay = round(out.width / 2), out.height
        manifest[key] = {'w': out.width, 'h': out.height, 'ax': ax, 'ay': ay, 'left': key in lefts, 'ss': spec.get('ss', {}).get(key, k)}
        print(key, out.size)

base = os.path.dirname(map_path)
for key, path in spec.get('tiles', {}).items():
    out = Image.open(path if os.path.isabs(path) else os.path.join(spec.get('tiles_dir', ''), path)).convert('RGB')
    out.save(os.path.join(dst, f'{key}.png'), optimize=True)
    manifest[key] = {'w': out.width, 'h': out.height, 'ss': 1}
    print(key, out.size)

for name, m in spec.get('reuse', {}).items():
    e = manifest[m['of']]
    manifest[name] = {**e, 'file': f"{m['of']}.png"}
    print(name, '->', m['of'])
json.dump(manifest, open(man_path, 'w'), indent=1)
print(len(manifest), 'assets in', man_path)
