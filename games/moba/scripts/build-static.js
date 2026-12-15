// Builds dist/ for static hosting (GitHub Pages): client files plus shared/ beside them,
// matching the URL layout the Node server uses.
import fs from 'node:fs';
import path from 'node:path';

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('client', 'dist', { recursive: true });
fs.cpSync('shared', 'dist/shared', { recursive: true });
fs.writeFileSync('dist/.nojekyll', '');

// With an atlas built, the client loads its sheets and never the single sprite files they were
// packed from (8,000 files, 69 MB): leave those out of the deploy. Without an atlas they stay,
// since the client then loads them one by one.
for (const set of fs.readdirSync('dist/assets')) {
  const dir = path.join('dist/assets', set);
  const atlasFile = path.join(dir, 'atlas.json');
  if (!fs.existsSync(atlasFile)) continue;
  const packed = new Set(Object.keys(JSON.parse(fs.readFileSync(atlasFile, 'utf8')).sprites));
  let removed = 0, bytes = 0;
  for (const name of ['manifest.json', 'manifest.lod.json']) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    for (const [key, m] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
      if (!packed.has(key)) continue;
      const png = path.join(dir, m.file || `${key}.png`);
      if (!fs.existsSync(png)) continue;
      bytes += fs.statSync(png).size;
      fs.rmSync(png);
      removed++;
    }
  }
  console.log(`${set}: ${removed} packed single files left out (${(bytes / 1e6).toFixed(1)} MB)`);
}
console.log('static build written to dist/');
