// Builds dist/ for static hosting (GitHub Pages): client files plus shared/ beside them,
// matching the URL layout the Node server uses. Sprite sets are packed into atlas sheets
// (scripts/build-atlas.py, needs Python with Pillow) so the browser makes a few dozen requests
// instead of ~1600. Single files of packed or unused sprites are dropped from dist/ (LOR-36).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('client', 'dist', { recursive: true });
fs.cpSync('shared', 'dist/shared', { recursive: true });
fs.writeFileSync('dist/.nojekyll', '');

const { wantedSprites } = await import(pathToFileURL(path.resolve('dist/js/assets.js')));
const keysFile = path.resolve('dist/.atlas-keys.json');
fs.writeFileSync(keysFile, JSON.stringify([...wantedSprites()]));
execFileSync('python3', ['scripts/build-atlas.py', 'dist/assets', '--keys', keysFile], { stdio: 'inherit' });
fs.rmSync(keysFile);

// LOR-36: the atlases carry every sprite the game draws, so the single files of packed or unused
// sprites only made the deploy bigger (about 28 MB). A sprite drawn from its own file (too large
// for a sheet) stays, and so does any file a page, style or script names by its path.
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const refs = new Set();
for (const f of walk('dist').filter((f) => /\.(css|html|m?js)$/.test(f))) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/assets\/([\w/.-]+\.(?:png|webp))/g)) refs.add(m[1]);
}
const wanted = wantedSprites();
let removed = 0, bytes = 0;
for (const set of ['lords', 'factions', 'rts', 'herpderp']) {
  const dir = path.join('dist/assets', set);
  if (!fs.existsSync(path.join(dir, 'atlas.json'))) continue;
  const packed = JSON.parse(fs.readFileSync(path.join(dir, 'atlas.json'), 'utf8')).sprites || {};
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  for (const [key, m] of Object.entries(manifest)) {
    if (wanted.has(key) && !packed[key]) continue;
    const file = m.file || `${key}.png`, p = path.join(dir, file);
    if (refs.has(`${set}/${file}`) || !fs.existsSync(p)) continue;
    bytes += fs.statSync(p).size;
    fs.rmSync(p);
    removed++;
  }
}
console.log(`dropped ${removed} single sprite files (${(bytes / 1e6).toFixed(1)} MB) that the atlases carry or nothing draws`);
console.log('static build written to dist/');
