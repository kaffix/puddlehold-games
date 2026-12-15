// Gate: RTS language files (client/i18n) have the same keys and placeholders as de.json,
// and every key the RTS code or its game data needs exists.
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

const code = fs.readdirSync('client/js', { recursive: true }).filter((f) => f.endsWith('.js'))
  .map((f) => fs.readFileSync(path.join('client/js', f), 'utf8')).join('\n')
  + fs.readFileSync('client/index.html', 'utf8');
const refs = new Set([
  ...[...code.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)].map((m) => m[1]),
  ...[...code.matchAll(/data-i18n="([a-zA-Z0-9_.]+)"/g)].map((m) => m[1]),
]);
const data = await import(path.resolve('shared/data.js'));
const { shortcutKeys } = await import(path.resolve('client/js/shortcuts.js'));
const game = fs.readFileSync('shared/game.js', 'utf8');
const need = [
  ...data.FACTION_LIST.flatMap((f) => [`fac.${f}.name`, `fac.${f}.desc`,
    ...data.ROLES.map((r) => `unit.${f}.${r}`), ...data.BUILDING_LIST.map((b) => `bld.${f}.${b}`)]),
  ...data.ROLES.map((r) => `unit.desc.${r}`),
  ...data.BUILDING_LIST.map((b) => `bld.desc.${b}`),
  ...Object.keys(data.UPGRADES).flatMap((u) => [`up.${u}.name`, `up.${u}.desc`]),
  ...data.AI_LEVELS.map((l) => `ai.${l}`),
  ...shortcutKeys(),
  ...[...game.matchAll(/this\.err\(p, '([a-z]+)'\)/g)].map((m) => `err.${m[1]}`),
  'err.gold', 'err.wood', 'err.connect', 'err.room', 'err.roomFull', 'err.running', 'err.crash', 'err.hostLeft', 'err.closed',
];
for (const k of [...refs, ...need]) if (!(k in base)) { console.error(`de.json: missing ${k}`); errors++; }

if (errors) { console.error(`i18n check failed: ${errors} problem(s)`); process.exit(1); }
console.log(`i18n ok: ${Object.keys(base).length} keys, ${refs.size} static refs`);
