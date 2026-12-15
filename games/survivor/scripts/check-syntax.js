// Gate: every JS module parses (node --check) without running it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules' || e.name.startsWith('.')) return [];
  return e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)];
});
const files = walk('.').filter((f) => /\.(m?js|cjs)$/.test(f));
let bad = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    bad++;
    console.error(`${f}: ${e.stderr.toString().split('\n').slice(0, 4).join('\n')}`);
  }
}
if (bad) process.exit(1);
console.log(`syntax ok: ${files.length} files`);
