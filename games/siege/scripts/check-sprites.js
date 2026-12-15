// Gate: every sprite key the client may request exists in client/assets/herpderp, or is on the
// documented fallback list below (another sprite stands in). Nothing is drawn by code in place of
// a missing sprite, so a gap here is a gap in the game. Orphan files only warn.
import fs from 'node:fs';
import path from 'node:path';
import { HEROES, ABILITIES, CREEPS, ITEMS } from '../shared/data.js';
import { PADS, CAMPS } from '../shared/map.js';
import { RELICS, MUTATORS } from '../shared/relics.js';

const DIR = 'client/assets/herpderp';
const manifest = JSON.parse(fs.readFileSync(`${DIR}/manifest.json`, 'utf8'));
// Atlas sheets and zoom-step variants (`<key>@<ss>.png`, scripts/lod.py) are build output.
const files = new Set(fs.readdirSync(DIR).filter((f) => f.endsWith('.png') && !f.startsWith('atlas-') && !f.includes('@')).map((f) => f.slice(0, -4)));

// A frame of an idle or walk cycle far wider or narrower than the rest of its cycle held two
// touching figures once (raubritter_walk8, jp_footman_se_walk5): the sheet cutter merged them.
function cycleWidthErrors(man, set) {
  const cycles = new Map();
  for (const [k, m] of Object.entries(man)) {
    const r = k.match(/^(.*_(?:idle|walk))(\d+)$/);
    if (r) cycles.set(r[1], [...(cycles.get(r[1]) || []), [k, m.w]]);
  }
  const out = [];
  for (const frames of cycles.values()) {
    if (frames.length < 3) continue;
    const ws = frames.map((f) => f[1]).sort((a, b) => a - b);
    const med = ws[ws.length >> 1];
    for (const [k, w] of frames) if (w > med * 1.5 || w < med * 0.6) out.push(`${set}/${k} is ${w} px wide, its cycle ${med} px`);
  }
  return out;
}

// Keys the code asks for first but can do without, because another sprite stands in (nothing
// is drawn by code any more). Keep this list honest; a stale entry (the sprite now exists) is
// reported as a warning.
const FALLBACK = {
  banner: 'Jeanne ult banner: pixel frames banner_0..3 (scripts/pixel-sprites.py)',
};

const required = new Map(); // key -> where it comes from
const need = (key, from) => { if (!required.has(key)) required.set(key, from); };

// Literal keys in client code: asset('x') and asset(['a', 'b'][i]).
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk('client/js').filter((x) => x.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\basset\('([\w]+)'\)/g)) need(m[1], f);
  for (const m of src.matchAll(/\basset\(\[([^\]]*)\]/g)) for (const k of m[1].matchAll(/'([\w]+)'/g)) need(k[1], f);
}
// Keys derived from game data.
for (const h of Object.keys(HEROES)) { need(`${h}_idle`, 'HEROES'); need(`portrait_${h}`, 'HEROES'); }
for (const c of Object.keys(CREEPS)) need(`${c}_idle`, 'CREEPS');
const iconAlias = Object.fromEntries([...fs.readFileSync('client/js/ui/icons.js', 'utf8').matchAll(/ICON_ALIAS = \{([^}]*)\}/g)]
  .flatMap((m) => [...m[1].matchAll(/(\w+): '(\w+)'/g)].map((p) => [p[1], p[2]])));
for (const a of Object.keys(ABILITIES)) need(`icon_${iconAlias[a] || a}`, 'ABILITIES');
for (const i of Object.keys(ITEMS)) need(`item_${i}`, 'ITEMS');
for (const k of ['buff', 'danger', 'fire', 'heal', 'poison']) need(`fx_tele_${k}_1`, 'telegraph');
// Keys the client builds at run time (template names), so the scan above does not see them.
for (const c of CAMPS) if (c.kind !== 'campfire') need(c.kind, 'CAMPS');
for (const v of 'abc') need(`house_${v}`, 'decor');
for (let n = 1; n <= 6; n++) need(`vill${n}`, 'ambient');
for (const k of ['hen', 'sheep', 'campfire_0']) need(k, 'ambient');
for (const k of Object.keys(PADS)) need(`pad_${k}`, 'PADS');
for (const r of Object.keys(RELICS)) need(`relic_${r}`, 'RELICS');
for (const m of Object.keys(MUTATORS)) need(`mut_${m}`, 'MUTATORS');

const has = (k) => k in manifest && files.has(k);
const missing = [], stale = [];
for (const [k, from] of required) {
  if (has(k)) { if (FALLBACK[k]) stale.push(k); } else if (!FALLBACK[k]) missing.push(`${k} (${from})`);
}
const broken = Object.keys(manifest).filter((k) => !files.has(k));
const wide = cycleWidthErrors(manifest, 'herpderp');

// Orphans: files outside the manifest, and manifest families whose name (the part before the
// first underscore) appears nowhere in client or shared code. A heuristic, hence only a warning.
const code = [...walk('client/js'), ...walk('shared')].filter((x) => x.endsWith('.js')).map((x) => fs.readFileSync(x, 'utf8')).join('\n');
const orphans = [...files].filter((k) => !(k in manifest)).map((k) => `${k}.png is not in manifest.json`);
for (const fam of new Set(Object.keys(manifest).map((k) => k.split('_')[0]))) {
  if (!code.includes(fam.replace(/\d+$/, ''))) orphans.push(`sprite family ${fam}_* is never referenced`);
}

// Overlay sets (client/assets/<set>, loaded over HerpDerp by render/style.js): every key must
// be a HerpDerp key, so the renderer finds it under the name it already asks for, and have its file.
// There is none since Ultra HD was deleted; the check stays for a future one.
const overlay = [];
for (const set of []) {
  const dir = `client/assets/${set}`;
  if (!fs.existsSync(`${dir}/manifest.json`)) continue;
  const m = JSON.parse(fs.readFileSync(`${dir}/manifest.json`, 'utf8'));
  for (const k of Object.keys(m)) {
    // a longer cycle (walk10, walk11) stays a HerpDerp pose: frame 1 of it must exist there
    const base = k.match(/^(.*?[a-z])(\d+)$/);
    const known = k in manifest || (base && +base[2] > 1 && `${base[1]}1` in manifest);
    if (!known) overlay.push(`${set}/${k} is not a HerpDerp key`);
    else if (!fs.existsSync(`${dir}/${m[k].file || `${k}.png`}`)) overlay.push(`${set}/${k} has no file`);
  }
}

for (const k of stale) console.warn(`warn: ${k} now has a sprite, drop it from FALLBACK`);
for (const k of orphans) console.warn(`warn: orphan: ${k}`);
for (const k of missing) console.error(`missing sprite: ${k}`);
for (const k of broken) console.error(`manifest entry without file: ${k}`);
for (const k of wide) console.error(`frame width: ${k}`);
for (const k of overlay) console.error(`overlay set: ${k}`);
if (missing.length || broken.length || overlay.length || wide.length) process.exit(1);
console.log(`sprites ok: ${required.size} required keys, ${Object.keys(FALLBACK).length} documented fallbacks, ${orphans.length} orphan warnings`);
