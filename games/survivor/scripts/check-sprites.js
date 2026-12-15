// Gate: every sprite the game draws is in the manifest (figures need idle, walk and dead frames).
import fs from 'node:fs';
import path from 'node:path';

const manifest = JSON.parse(fs.readFileSync('client/assets/herpderp/manifest.json', 'utf8'));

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
const data = await import(path.resolve('shared/data.js'));
const has = (k) => k in manifest;
const missing = [];
const need = (k) => { if (!has(k)) missing.push(k); };
const pose = (type, p) => { if (!has(`${type}_${p}1`) && !has(`${type}_${p}`)) missing.push(`${type}_${p}*`); };

for (const h of data.HERO_LIST) { need(`portrait_${h}`); need(data.HEROES[h].gift.icon); for (const p of ['idle', 'walk', 'dead']) pose(h, p); }
for (const e of Object.keys(data.ENEMIES)) for (const p of ['walk', 'dead']) pose(e, p);
for (const w of Object.values(data.WEAPONS)) {
  need(w.icon);
  if (w.proj) need(`proj_${w.proj}_0`);
  if (w.fx) need(`fx_${w.fx}_0`);
  if (w.pool) need(`fx_${w.pool.fx}_0`);
}
for (const e of Object.values(data.ENEMIES)) if (e.shoot) need(`proj_${e.shoot.proj}_0`);
for (const p of data.PASSIVE_LIST) need(`relic_${p}`);
for (const k of ['gem_1', 'gem_2', 'gem_3', 'gem_4', 'grave', 'pool_poison', 'fx_hostile_0', 'fx_hostileTrail', 'mark_star', 'mark_crown', 'mark_lock', 'mark_cross', 'tex_grass', 'tex_lush', 'tex_dirt', 'chest', 'relic_wurstbrot', 'fx_hit_0', 'fx_levelup_0', 'fx_heal_0', 'fx_slam_0', 'fx_meteorHit_0', 'campfire_0']) need(k);
// props scattered by the renderer
const render = fs.readFileSync('client/js/render.js', 'utf8');
for (const m of render.matchAll(/\['([a-zA-Z0-9_]+)', [\d.]+\]/g)) if (m[1] !== 'campfire') need(m[1]);

const wide = cycleWidthErrors(manifest, 'herpderp');
for (const k of wide) console.error(`frame width: ${k}`);
if (missing.length) { console.error(`missing sprites: ${missing.join(', ')}`); process.exit(1); }
if (wide.length) process.exit(1);
console.log(`sprites ok: ${Object.keys(manifest).length} in the manifest`);
