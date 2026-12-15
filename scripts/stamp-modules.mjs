#!/usr/bin/env node
// Stamps one build id on every module, script and style sheet URL of a built game (QUE-22).
// GitHub Pages serves each file with a 10-minute cache, so right after a deploy a browser could
// mix old and new modules, and a host and a guest could run different rules without noticing.
// With the id in every URL a page loads either the old set or the new one, never a mix.
// The id also goes into <meta name="ph-build">, so a game can compare it in its join handshake.
//
// usage: node scripts/stamp-modules.mjs <dist dir with index.html>
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dist = process.argv[2];
if (!dist || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('usage: node scripts/stamp-modules.mjs <dist dir with index.html>');
  process.exit(1);
}

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(m?js|css|html)$/.test(e.name)) files.push(p);
  }
})(dist);
files.sort();

// the id changes whenever any code, style or page changes
const hash = createHash('sha256');
for (const f of files) hash.update(path.relative(dist, f)).update('\0').update(fs.readFileSync(f)).update('\0');
const build = hash.digest('hex').slice(0, 12);

// Relative specifiers of static imports and re-exports. The games use no dynamic import(), and
// new URL(x, import.meta.url) resolves without the query, so asset paths stay as they are.
const SPEC = /(\b(?:from|import)\s*)(['"])(\.\.?\/[^'"\s?#]+\.m?js)\2/g;
// Relative src/href of scripts and style sheets in a page; absolute and external URLs stay.
const TAG = /(<(?:script|link)\b[^>]*?\b(?:src|href)=)(["'])(?![a-z][a-z0-9+.-]*:|\/|#)([^"'?#]+\.(?:m?js|css))\2/gi;

let specs = 0, tags = 0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  let out = src;
  if (/\.m?js$/.test(f) && !/\.min\.js$/.test(f)) {
    out = src.replace(SPEC, (_, kw, q, spec) => (specs++, `${kw}${q}${spec}?v=${build}${q}`));
  } else if (f.endsWith('.html')) {
    out = src.replace(TAG, (_, head, q, url) => (tags++, `${head}${q}${url}?v=${build}${q}`));
    if (!/<meta name="ph-build"/.test(out)) out = out.replace(/<head>/i, `<head>\n  <meta name="ph-build" content="${build}">`);
  }
  if (out !== src) fs.writeFileSync(f, out);
}
console.log(`stamped build ${build}: ${specs} imports, ${tags} page tags in ${dist}`);
