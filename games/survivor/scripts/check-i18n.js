// Gate: every language file has the same keys and placeholders as de.json, every key used in
// code exists, and every hero, weapon, relic and enemy has its texts.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('client/i18n');
const flatten = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? `${p}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = String(v);
  }
  return out;
};
const ph = (s) => [...s.matchAll(/\{(\w+)(?:\|\w+)?\}/g)].map((m) => m[0]).sort().join(',');
const base = flatten(JSON.parse(fs.readFileSync(path.join(dir, 'de.json'), 'utf8')));
let errors = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'de.json')) {
  const other = flatten(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  for (const k of Object.keys(base)) {
    if (!(k in other)) { console.error(`${f}: missing ${k}`); errors++; }
    else if (ph(base[k]) !== ph(other[k])) { console.error(`${f}: placeholder mismatch in ${k}`); errors++; }
  }
  for (const k of Object.keys(other)) if (!(k in base)) { console.error(`${f}: extra ${k}`); errors++; }
}

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const code = walk('client/js').filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(f, 'utf8')).join('\n')
  + fs.readFileSync('client/index.html', 'utf8');
const refs = new Set([
  ...[...code.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)].map((m) => m[1]),
  ...[...code.matchAll(/data-i18n="([a-zA-Z0-9_.]+)"/g)].map((m) => m[1]),
]);
for (const k of refs) if (!(k in base)) { console.error(`de.json: missing referenced key ${k}`); errors++; }

const data = await import(path.resolve('shared/data.js'));
const need = [
  ...data.HERO_LIST.flatMap((h) => [`hero.${h}.name`, `hero.${h}.role`, `hero.${h}.perk`, `gift.${h}.name`, `gift.${h}.desc`]),
  ...data.WEAPON_LIST.flatMap((w) => [`weapon.${w}.name`, `weapon.${w}.desc`]),
  ...Object.values(data.WEAPONS).flatMap((w) => Object.keys(w.lv).map((k) => `card.stat.${k}`)),
  ...data.PASSIVE_LIST.flatMap((p) => [`passive.${p}.name`, `passive.${p}.desc`]),
  ...Object.keys(data.ENEMIES).map((e) => `creep.${e}`),
];
for (const k of need) if (!(k in base)) { console.error(`de.json: missing ${k}`); errors++; }

if (errors) { console.error(`i18n check failed: ${errors} problem(s)`); process.exit(1); }
console.log(`i18n ok: ${Object.keys(base).length} keys, ${refs.size} static refs`);
