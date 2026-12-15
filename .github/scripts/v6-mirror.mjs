// HerpDerp v6: mirrors the shared figure sheets that Siege publishes (v6.json beside its atlas)
// to /v6/sheets/, writes their index /v6/figures.json (read by the games' atlas builders) and
// /v6/sheets.json (what the main page preloads, most shared first). The game repos are private,
// so everything comes from the live sites. Sheets no game and no index names any more are
// removed; a sheet's name is its content hash, so a download that does not match is refused.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SITE = process.env.V6_SITE || 'https://puddlehold.com';
const SRC = `${SITE}/siege/assets/herpderp/`;
// each game's atlas index, whose `shared` entries name the sheets it loads from /v6/
const GAMES = {
  siege: 'siege/assets/herpderp/atlas.json',
  moba: 'moba/assets/herpderp/atlas.json',
  survivor: 'survivor/assets/herpderp/atlas.json',
  lords: 'lords/assets/herpderp/atlas.json',
  landeunter: 'landeunter/assets/atlas/atlas.json',
};
const OUT = 'v6';
const SHEETS = path.join(OUT, 'sheets');
const NAME = /^v6-[0-9a-f]{16}\.webp$/;

async function get(url, as = 'json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
}

function writeIfChanged(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.writeFileSync(file, text);
  return true;
}

let index;
try {
  index = await get(`${SRC}v6.json`);
} catch (e) {
  console.log(`::notice::Siege publishes no v6.json yet (${e.message}); nothing mirrored`);
  process.exit(0);
}
fs.mkdirSync(SHEETS, { recursive: true });

// sheets of the index, in a stable order
const wanted = [...new Set(Object.keys(index.groups).sort().flatMap((g) => index.groups[g].files))];
for (const f of wanted) {
  if (!NAME.test(f)) throw new Error(`unexpected sheet name ${f}`);
  const file = path.join(SHEETS, f);
  if (fs.existsSync(file)) continue;
  const data = await get(SRC + f, 'bin');
  const sum = createHash('sha1').update(data).digest('hex').slice(0, 16);
  if (`v6-${sum}.webp` !== f) throw new Error(`${f}: content does not match its name`);
  fs.writeFileSync(file, data);
  console.log(`+ ${f} (${Math.round(data.length / 1024)} KB)`);
}

// how many games load each sheet from /v6/ (their live atlas.json, `shared`)
const games = new Map();
for (const [g, file] of Object.entries(GAMES)) {
  try {
    const atlas = await get(`${SITE}/${file}`);
    const files = new Set(Object.values(atlas.shared || {}).flatMap((s) => s.files));
    for (const f of files) {
      const name = f.replace(/^\/v6\/sheets\//, '');
      if (NAME.test(name)) games.set(name, (games.get(name) || 0) + 1);
    }
  } catch (e) {
    console.log(`${g}: no atlas (${e.message})`);
  }
}

// a sheet a game still names stays, even when the index has moved on
const keep = new Set([...wanted, ...games.keys()]);
for (const f of fs.readdirSync(SHEETS)) {
  if (NAME.test(f) && !keep.has(f)) {
    fs.rmSync(path.join(SHEETS, f));
    console.log(`- ${f}`);
  }
}

const list = [...keep].filter((f) => fs.existsSync(path.join(SHEETS, f))).map((f) => ({
  f, kb: Math.round(fs.statSync(path.join(SHEETS, f)).size / 1024), games: games.get(f) || 0,
})).sort((a, b) => b.games - a.games || a.kb - b.kb || (a.f < b.f ? -1 : 1));

const changed = [
  writeIfChanged(path.join(OUT, 'figures.json'), JSON.stringify(index)),
  writeIfChanged(path.join(OUT, 'sheets.json'), JSON.stringify({ sheets: list })),
];
console.log(`${wanted.length} sheets in the index, ${list.length} kept, ${list.filter((s) => s.games > 1).length} used by 2+ games${changed.some(Boolean) ? '' : ', index unchanged'}`);
