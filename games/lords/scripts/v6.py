"""HerpDerp v6 shared figure sheets (puddlehold.com/v6/).

Siege packs every figure into sheets of its own and publishes them with v6.json; the main site
(ledestru.github.io, workflow v6.yml) mirrors them to puddlehold.com/v6/sheets/ with an index,
figures.json. A game's atlas builder then marks each of its figure groups whose sprites are all
in that index, byte for byte with the same metadata, as `shared`: the client loads those sheets
from /v6/sheets/ (one browser cache for every game) and falls back to its own copy.

This file is the same in siege, dotp, survivor and lords: keep the copies identical, or the
hashes stop matching and nothing is shared any more.
"""
import hashlib, json, os, urllib.request

V6_URL = 'https://puddlehold.com/v6/figures.json'
SHEETS = '/v6/sheets/'
# metadata that changes how a sprite is drawn; part of its hash
META = ('w', 'h', 'ax', 'ay', 'ss', 'ss0', 'left', 'smooth')


def _norm(v):
    # 2.0 and 2 are the same scale, whichever tool wrote the manifest
    return int(v) if isinstance(v, float) and v.is_integer() else v


def sprite_hash(path, m):
    """Hash of a sprite's file bytes and drawing metadata."""
    h = hashlib.sha1()
    with open(path, 'rb') as f:
        h.update(f.read())
    h.update(json.dumps({k: _norm(m.get(k)) for k in META}, sort_keys=True).encode())
    return h.hexdigest()[:16]


def figure_group(key, keys):
    """The figure a key belongs to, or None (ground, buildings, props, fx). A figure is a first
    segment whose `_idle`, `_idle1` or `_s_idle1` is in the set; its zoom-step variants
    (`<key>@<ss>`, scripts/lod.py) form a group of their own, `<figure>@<ss>`, so a game without
    them never loads them."""
    base, _, step = key.partition('@')
    seg = base.split('_', 1)[0]
    if seg == base or not any(f'{seg}{s}' in keys for s in ('_idle', '_idle1', '_s_idle1')):
        return None
    return f'{seg}@{step}' if step else seg


def sheet_name(data):
    """File name of a shared sheet: its content, so equal sheets get equal names everywhere."""
    return f'v6-{hashlib.sha1(data).hexdigest()[:16]}.webp'


def fetch_figures(url=None, timeout=20):
    """The index of /v6/, or None when it cannot be reached (offline builds share nothing).
    V6_URL overrides the address; V6_URL=off turns sharing off."""
    url = url or os.environ.get('V6_URL') or V6_URL
    if url == 'off':
        return None
    try:
        if os.path.exists(url):
            with open(url) as f:
                return json.load(f)
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001 - any failure just means no sharing
        print(f'v6: {url} unavailable ({e}), no shared sheets')
        return None


def shared_groups(groups, figures):
    """groups: {group: {key: hash}} of this game's figures. Returns {group: {files, sprites}} for
    every group whose keys are all in the index with the same hash: files are the /v6/ sheets it
    needs, sprites the place of each key on them (a = index into files, x, y)."""
    if not figures:
        return {}
    where = {}
    for g, entry in figures.get('groups', {}).items():
        for key, s in entry['sprites'].items():
            where[key] = (g, s)
    out = {}
    for group, keys in groups.items():
        found = [(k, where.get(k)) for k in keys]
        if not keys or any(w is None or w[1]['h'] != keys[k] for k, w in found):
            continue
        files, offset, sprites = [], {}, {}
        for k, (g, s) in sorted(found):
            if g not in offset:
                offset[g] = len(files)
                files += [SHEETS + f for f in figures['groups'][g]['files']]
            sprites[k] = {'a': offset[g] + s['a'], 'x': s['x'], 'y': s['y']}
        out[group] = {'files': files, 'sprites': sprites}
    return out
