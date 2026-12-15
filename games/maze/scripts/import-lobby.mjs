// Copies the shared Puddlehold lobby (source of truth: ledestru.github.io/lobby/) into
// src/vendor/puddlehold-lobby/, so Vite bundles it and the game also runs offline and in the app.
// Usage: node scripts/import-lobby.mjs [path to ledestru.github.io]
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] || '../ledestru.github.io', 'lobby');
const dst = path.resolve('src/vendor/puddlehold-lobby');
const FILES = ['lobby.js', 'report.js', 'lobby.css', 'panel.png', 'ico_dice.png', 'ico_user.png', 'ico_lock.png', 'ico_note.png', 'ico_flag.png', 'README.md'];
if (!fs.existsSync(path.join(src, 'lobby.js'))) { console.error(`no lobby at ${src}`); process.exit(1); }
fs.mkdirSync(dst, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(src, f), path.join(dst, f));
console.log(`lobby copied from ${src}`);
