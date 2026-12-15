// Writes src/legal/licenses.json: name, version, license id, copyright line and full license text of the
// runtime dependencies (bundled code, fonts, Capacitor), read from node_modules. Run after changing dependencies: node scripts/gen-licenses.mjs
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
// Direct runtime dependencies (package.json "dependencies") plus what they pull into the bundle.
const PACKAGES = [
  'phaser', 'eventemitter3',
  'trystero', '@trystero-p2p/nostr', '@trystero-p2p/core', '@noble/secp256k1',
  '@capacitor/core', '@capacitor/app', '@capacitor/android', 'tslib',
  // the offline service worker of the web build (vite-plugin-pwa bundles these into workbox-*.js)
  'workbox-core', 'workbox-precaching', 'workbox-routing', 'workbox-strategies',
];
// Fonts shipped as files in src/ui/herpderp (HerpDerp skin, taken from Feudal Siege)
const LOCAL_FONTS = [
  { name: 'Jersey 10', version: '1.0', file: 'src/ui/herpderp/OFL-Jersey10.txt' },
  { name: 'Micro 5', version: '1.0', file: 'src/ui/herpderp/OFL-Micro5.txt' },
];

const pkgJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const direct = Object.keys(pkgJson.dependencies);
const missing = direct.filter((d) => !PACKAGES.includes(d));
if (missing.length) { console.error('Direct dependencies missing from PACKAGES:', missing.join(', ')); process.exit(1); }

const out = [];
for (const name of PACKAGES) {
  const dir = join(root, 'node_modules', name);
  if (!existsSync(dir)) { console.error('Not installed:', name); process.exit(1); }
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  if (!file) { console.error('No license file in', name); process.exit(1); }
  // font license files start with one huge line listing the same copyright per .ttf file; keep the first entry only
  const text = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim().replace(/\s+\S+\.ttf:[^\n]*/, '');
  // First line that names a copyright holder; font license files append a long per-file list, cut it
  const line = text.split('\n').find((l) => /copyright/i.test(l)) ?? '';
  const copyright = line.replace(/\s+\S+\.ttf:.*$/, '').trim();
  out.push({ name, version: p.version, license: typeof p.license === 'string' ? p.license : p.license?.type ?? 'UNKNOWN', copyright, text, direct: direct.includes(name) });
}
for (const f of LOCAL_FONTS) {
  const text = readFileSync(join(root, f.file), 'utf8').replace(/\r\n/g, '\n').trim();
  out.push({ name: f.name, version: f.version, license: 'OFL-1.1', copyright: text.split('\n')[0], text, direct: true });
}
writeFileSync(join(root, 'src/legal/licenses.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`licenses.json: ${out.length} packages`);
