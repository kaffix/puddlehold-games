// Release gate: lists every open placeholder in src/legal/config.ts and exits 1 if any remain. Not part of CI; run before the release.
import { LEGAL, openPlaceholders } from '../src/legal/config.ts';

const open = openPlaceholders(LEGAL);
if (open.length) {
  console.error(`check:legal - ${open.length} offene Angaben in src/legal/config.ts:`);
  for (const o of open) console.error('  - ' + o);
  console.error('Danach: npm run gen:legal');
  process.exit(1);
}
console.log('check:legal - alle Angaben vollstaendig.');
