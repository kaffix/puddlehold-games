// Builds dist/ for static hosting (GitHub Pages): client files plus shared/ beside them,
// matching the URL layout the Node server uses.
import fs from 'node:fs';

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('client', 'dist', { recursive: true });
fs.cpSync('shared', 'dist/shared', { recursive: true });
fs.writeFileSync('dist/.nojekyll', '');
console.log('static build written to dist/');
