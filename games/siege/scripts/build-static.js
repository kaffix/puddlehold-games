// Builds dist/ for static hosting (GitHub Pages): client files plus shared/ beside them,
// matching the URL layout the Node server uses.
// A sprite set ships its atlas only (atlas.json, v6.json, the .webp sheets and ui/): the
// single PNGs and manifests are just the atlas' source and made up most of the deploy.
import fs from 'node:fs';
import path from 'node:path';

const ASSETS = path.join('client', 'assets');
const SHIPPED = /^(atlas\.json|v6\.json|.*\.webp)$/;

// True for a file directly inside client/assets/<set>/ that the game never loads.
function sourceOnly(src) {
  const rel = path.relative(ASSETS, src);
  const parts = rel.split(path.sep);
  if (rel.startsWith('..') || parts.length !== 2) return false;
  const setDir = path.join(ASSETS, parts[0]);
  if (!fs.existsSync(path.join(setDir, 'atlas.json'))) return false; // no atlas built: keep the files
  if (fs.statSync(src).isDirectory()) return false;
  return !SHIPPED.test(parts[1]);
}

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('client', 'dist', { recursive: true, filter: (src) => path.basename(src) !== 'shared' || path.dirname(src) !== 'client' ? !sourceOnly(src) : false });
fs.cpSync('shared', 'dist/shared', { recursive: true });
fs.writeFileSync('dist/.nojekyll', '');
console.log('static build written to dist/');
