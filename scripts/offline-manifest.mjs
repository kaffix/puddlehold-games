#!/usr/bin/env node
// Writes the file lists for offline play (20.11.2026) into a built site: <site>/offline/index.json
// (one line per game: version and size) and <site>/offline/<id>.json (its files with their hashes).
// The service worker (/sw.js) downloads a game's list when the player taps "Für offline speichern"
// and compares the versions whenever the device is online, so a saved game follows every deploy.
//
// A pack is the game's own folder plus what its pages load from elsewhere (fonts in /assets/,
// /chronik.json). The phone games live inside /survivor/, which also holds 3500 single figures
// (28 MB); a phone game only gets the files its code names: its own folder, the shared code it
// imports and the pictures whose names appear in that code (literally, with a frame number, or
// after a fixed start such as `portrait_${hero}`). Survivor itself draws from its atlas and gets the
// single figures only where its code names them. /v6/ sheets are left out: the games fall back to
// their own copy of each figure when /v6/ cannot be reached.
// The card game and the redirect pages are never listed.
//
// usage: node scripts/offline-manifest.mjs <site dir> [--check]
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(site, 'index.html'))) {
  console.error('usage: node scripts/offline-manifest.mjs <site dir with index.html>');
  process.exit(1);
}

// the phone games, from the one list that publishes them
const PHONE = /games="([^"]+)"/.exec(fs.readFileSync(path.join(here, 'phone-games.sh'), 'utf8'))[1].trim().split(/\s+/);
// big games: their whole folder
const FOLDERS = ['siege', 'lords', 'moba', 'zaun', 'gaul', 'landeunter'];
// Spare tickets (sw.js) only for games whose offline records can enter the list: Survivor names a
// record with the player name from the menu; the others ask for consent after the match.
const CHRONIK = { survivor: 'survivor' };

const CODE = /\.(html|m?js|css|json|webmanifest)$/;
const MEDIA = /\.(png|webp|jpe?g|gif|svg|mp3|ogg|wav|m4a|woff2?|ttf|json|txt)$/;
// never offline: source maps, service worker scripts (the browser fetches those itself), docs
const SKIP = /(^offline\/|\.map$|(^|\/)sw\.js$|(^|\/)workbox-[^/]*\.js$|(^|\/)registerSW\.js$|\.md$|(^|\/)\.)/;

const files = []; // site-relative paths with forward slashes
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile()) files.push(path.relative(site, p).split(path.sep).join('/'));
  }
})(site);
const exists = new Set(files);
const read = (f) => fs.readFileSync(path.join(site, f), 'utf8');
const size = (f) => fs.statSync(path.join(site, f)).size;
// a page that only forwards to another address (phone-games.sh, lande-unter.sh, old paths)
const isRedirect = (f) => f.endsWith('.html') && size(f) < 4096 && /http-equiv="refresh"/i.test(read(f));
const ok = (f) => exists.has(f) && !SKIP.test(f) && !isRedirect(f);

// Resolves a reference found in `from` (served at `fromUrl`) to a site path, or null.
function resolve(ref, fromUrl) {
  if (!ref || /^(data:|blob:|#|mailto:|javascript:)/i.test(ref)) return null;
  let u;
  try { u = new URL(ref, `https://puddlehold.com${fromUrl}`); } catch { return null; }
  if (u.origin !== 'https://puddlehold.com') return null;
  let p = decodeURIComponent(u.pathname).replace(/^\//, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  return p;
}

// Code reachable from one page: scripts, style sheets, imports, url(...) and fixed paths in code.
// pageUrl: where the page is served (a phone game's page sits at /<g>/ with <base> /survivor/<g>/).
function closure(pageFile, pageUrl, baseUrl = pageUrl) {
  const seen = new Map(); // file -> url it is served at
  const queue = [[pageFile, baseUrl]];
  while (queue.length) {
    const [f, url] = queue.pop();
    if (seen.has(f) || !exists.has(f)) continue;
    seen.set(f, url);
    if (!CODE.test(f)) continue;
    const src = read(f);
    const refs = [];
    if (f.endsWith('.html')) {
      for (const m of src.matchAll(/<(?:script|link|img|source|audio)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi)) refs.push(m[1]);
    }
    for (const m of src.matchAll(/\b(?:import|from)\s*\(?\s*["']([^"']+)["']/g)) refs.push(m[1]);
    for (const m of src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.push(m[1]);
    // fixed file paths in code ('../assets/ui/panel.png', '/chronik.json')
    for (const m of src.matchAll(/["'`]((?:\.{0,2}\/)?[A-Za-z0-9_./-]+\.(?:m?js|css|json|png|webp|jpe?g|svg|mp3|ogg|wav|woff2?|ttf))["'`]/g)) refs.push(m[1]);
    for (const r of refs) {
      const p = resolve(r.split(/[?#]/)[0], url);
      if (p && exists.has(p) && !seen.has(p)) queue.push([p, '/' + p]);
    }
  }
  seen.delete(pageFile);
  return [...seen.keys()];
}

// Names a code base mentions: words, plus fixed starts of built names (`portrait_${x}`, 'chick_' + n).
function namesIn(codeFiles) {
  const words = new Set(), starts = new Set();
  for (const f of codeFiles) {
    if (!CODE.test(f)) continue;
    const src = read(f);
    for (const w of src.match(/[A-Za-z0-9_-]+/g) || []) words.add(w);
    for (const m of src.matchAll(/([A-Za-z0-9_-]{3,})\$\{/g)) starts.add(m[1]);
    for (const m of src.matchAll(/["']([A-Za-z0-9_-]{3,})["']\s*\+/g)) starts.add(m[1]);
  }
  return { words, starts };
}
// A picture is named when its base name is a word, a word plus a frame number, or a fixed start plus anything.
function named(f, { words, starts }) {
  const b = path.basename(f).replace(/\.[^.]+$/, '');
  if (words.has(b) || words.has(b.replace(/[_-]?\d+$/, ''))) return true;
  for (const s of starts) if (b.startsWith(s)) return true;
  return false;
}

const packs = {};
const add = (id, list) => { packs[id] = [...new Set(list)].filter(ok).sort(); };
const under = (dir) => files.filter((f) => f.startsWith(dir));

// Home page and the pages it links in its footer, so the installed app opens without a network.
// The og:image pictures for link previews stay out.
{
  const root = files.filter((f) => !f.includes('/') && /\.(html|css|js|json|webmanifest|png)$/.test(f) && f !== '404.html');
  const assets = under('assets/').filter((f) => !/^assets\/(og\.|card-|phone-)/.test(f));
  add('_core', [...root, ...assets, ...root.filter((f) => f.endsWith('.html')).flatMap((f) => closure(f, '/' + f))]);
}

// Big games: the whole folder and whatever its pages pull in from outside it.
for (const id of FOLDERS) {
  if (!exists.has(`${id}/index.html`)) continue;
  const own = under(`${id}/`);
  const outside = own.filter((f) => f.endsWith('.html')).flatMap((f) => closure(f, '/' + f)).filter((f) => !f.startsWith(`${id}/`) && !f.startsWith('v6/'));
  add(id, [...own, ...outside]);
}

// Survivor and the phone games share /survivor/.
if (exists.has('survivor/index.html')) {
  const phoneDirs = PHONE.map((g) => `survivor/${g}/`);
  const single = (f) => /^survivor\/assets\/herpderp\/[^/]+\.png$/.test(f);
  const code = closure('survivor/index.html', '/survivor/');
  const names = namesIn(['survivor/index.html', ...code]);
  add('survivor', [
    ...under('survivor/').filter((f) => !phoneDirs.some((d) => f.startsWith(d)) && (!single(f) || named(f, names))),
    ...code.filter((f) => !f.startsWith('v6/')),
  ]);
  for (const g of PHONE) {
    if (!exists.has(`${g}/index.html`)) continue;
    const page = closure(`${g}/index.html`, `/${g}/`, `/survivor/${g}/`);
    const own = under(`survivor/${g}/`);
    const names = namesIn([`${g}/index.html`, ...page, ...own]);
    // pictures of the other phone games and single figures, only where this game names them
    const pool = files.filter((f) => f.startsWith('survivor/') && MEDIA.test(f) && !/\.(m?js|css|html)$/.test(f) && (single(f) || phoneDirs.some((d) => f.startsWith(d))));
    add(g, [`${g}/index.html`, ...page, ...own, ...pool.filter((f) => named(f, names))].filter((f) => !f.startsWith('v6/')));
  }
}

// Served address of a file: a folder's index.html is fetched as the folder.
const urlOf = (f) => '/' + f.replace(/(^|\/)index\.html$/, '$1');
const hashOf = (f) => createHash('sha256').update(fs.readFileSync(path.join(site, f))).digest('hex').slice(0, 16);
const hashes = new Map();
const out = path.join(site, 'offline');
fs.mkdirSync(out, { recursive: true });
const index = { v: 1, games: {} };
let sum = 0;
for (const [id, list] of Object.entries(packs)) {
  const rows = list.map((f) => {
    if (!hashes.has(f)) hashes.set(f, hashOf(f));
    return [urlOf(f), size(f), hashes.get(f)];
  });
  const h = createHash('sha256').update(rows.map((r) => r.join(' ')).join('\n')).digest('hex').slice(0, 12);
  const bytes = rows.reduce((n, r) => n + r[1], 0);
  fs.writeFileSync(path.join(out, `${id}.json`), JSON.stringify({ v: 1, id, h, files: rows }));
  index.games[id] = { h, bytes, n: rows.length, ...(CHRONIK[id] ? { chronik: CHRONIK[id] } : {}) };
  sum += bytes;
  console.log(`offline ${id}: ${rows.length} files, ${(bytes / 1048576).toFixed(1)} MB`);
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
console.log(`offline: ${Object.keys(packs).length} packs, ${(sum / 1048576).toFixed(1)} MB listed`);
