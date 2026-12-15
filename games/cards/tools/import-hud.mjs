// Copies the shared Puddlehold game menu (source of truth: ledestru.github.io/hud/) into
// vendor/puddlehold-hud/, so the game also runs offline and on localhost.
// Usage: node tools/import-hud.mjs [path to ledestru.github.io]
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] || '../ledestru.github.io', 'hud');
const dst = path.resolve('vendor/puddlehold-hud');
const FILES = ['menu.js', 'menu.css', 'panel.png', 'README.md'];
if (!fs.existsSync(path.join(src, 'menu.js'))) { console.error(`no hud at ${src}`); process.exit(1); }
fs.mkdirSync(dst, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log(`hud copied from ${src}`);
