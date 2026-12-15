// Copies the shared Puddlehold game menu (HUD module) (source of truth: hud/ at the monorepo root) into
// client/vendor/puddlehold-hud/, so the game also runs offline and on localhost.
// Usage: node scripts/import-hud.js [path to the monorepo root, default ../..]
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] || '../..', 'hud');
const dst = path.resolve('client/vendor/puddlehold-hud');
// the button icons (ico_*.png) are listed from the source, so a new icon needs no edit here
const FILES = ['menu.js', 'menu.css', 'panel.png', 'README.md',
  ...(fs.existsSync(src) ? fs.readdirSync(src).filter((f) => /^ico_.*\.png$/.test(f)) : [])];
if (!fs.existsSync(path.join(src, 'menu.js'))) { console.error(`no hud at ${src}`); process.exit(1); }
fs.mkdirSync(dst, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log(`hud copied from ${src}`);
