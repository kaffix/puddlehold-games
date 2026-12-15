// Sprite check: every sprite the game may draw (assets.js wantedSprites) exists in one of the
// sprite sets. Animation frames past the first and directional views are optional (the
// renderer counts frames and falls back to the side view); a few keys have a painted fallback.
// Files that nothing draws or names and that are not kept on purpose (RESERVE) are listed as a
// warning.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SETS = ['herpderp', 'factions', 'lords', 'rts', 'ui'];
// Key -> fallback the renderer uses instead.
const FALLBACK = {};

// assets.js imports ../shared/, so load it from a copy with the served layout.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lords-sprites-'));
fs.cpSync('client/js', path.join(tmp, 'js'), { recursive: true });
fs.cpSync('shared', path.join(tmp, 'shared'), { recursive: true });
const { wantedSprites } = await import(pathToFileURL(path.join(tmp, 'js/assets.js')));
fs.rmSync(tmp, { recursive: true, force: true });

const have = new Set();
for (const s of SETS) {
  const dir = path.join('client/assets', s);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) if (/\.(png|webp)$/.test(f)) have.add(f.replace(/\.(png|webp)$/, ''));
}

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
const wide = SETS.flatMap((s) => {
  const p = path.join('client/assets', s, 'manifest.json');
  return fs.existsSync(p) ? cycleWidthErrors(JSON.parse(fs.readFileSync(p, 'utf8')), s) : [];
});
const optional = (k) => /_(idle|walk|attack|dead|hit|chop|mine|build)([2-9]|1[0-2])$/.test(k) || /_(s|se|ne|n)_(idle|walk)\d+$/.test(k) || /_(hit|chop|mine|build)1$/.test(k);
const wanted = wantedSprites();
const missing = [];
for (const k of wanted) {
  if (have.has(k) || optional(k)) continue;
  if (FALLBACK[k] && have.has(FALLBACK[k])) continue;
  missing.push(k);
}
// A file a page, style or script names by its path is used too: UI art and cursors come from the
// CSS (the rule build-static.js keeps single files by).
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const named = new Set();
for (const f of walk('client').filter((f) => /\.(css|html|m?js)$/.test(f))) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/assets\/([\w/.-]+)\.(?:png|webp)/g)) named.add(path.basename(m[1]));
}
// Kept on purpose although the game draws none of them (revision 11.11.2026). Sources of the
// sprite scripts: rts-sprites.py builds the old kingdom workshop and tower from these HerpDerp
// props, sheet-import.py sizes the faction buildings after keep, house_c, barracks and those two,
// lords-sprites.py repaints the keep and barracks banners. Members of sets a script writes the
// same in every game: mark_crown (pixel-sprites.py) and the quest-log icon of the toolbar set
// (lords-sprites.py; the quest log is Siege's). build-static.js leaves the unused files of the
// sheet sets out of the deploy.
const RESERVE = ['keep', 'barracks', 'house_b', 'house_c', 'cart_hay', 'crate', 'crate2', 'barrels', 'eu_tower', 'eu_workshop', 'mark_crown', 'tb_quest'];
const unused = [...have].filter((k) => !wanted.has(k) && !named.has(k) && !Object.values(FALLBACK).includes(k));
const reserve = unused.filter((k) => RESERVE.includes(k));
const orphans = unused.filter((k) => !RESERVE.includes(k));
if (orphans.length) console.warn(`sprites: ${orphans.length} files not used by the game, e.g. ${orphans.slice(0, 8).join(', ')}`);
const stale = RESERVE.filter((k) => !reserve.includes(k));
if (stale.length) console.warn(`sprites: reserve entries gone or in use now: ${stale.join(', ')}`);
for (const k of wide) console.error(`frame width: ${k}`);
if (missing.length) {
  console.error(`sprites missing (${missing.length}): ${missing.join(', ')}`);
  process.exit(1);
}
if (wide.length) process.exit(1);
console.log(`sprites ok: ${wanted.size} keys checked, ${reserve.length} files kept as script sources and set members, ${orphans.length} unused`);
