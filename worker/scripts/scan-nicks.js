// Dry run: reads `wrangler d1 execute --json` output of the scores table from stdin and lists
// the nicknames the current word filter refuses, with the stand-in each one would get. Writes nothing.
import { readFileSync, appendFileSync } from 'node:fs';
import { nickOk, standInNick } from '../src/index.js';

const out = JSON.parse(readFileSync(0, 'utf8'));
const rows = (Array.isArray(out) ? out : [out]).flatMap((r) => r.results || []);
const bad = rows.filter((r) => !nickOk(r.nick));
const lines = [`Checked ${rows.length} named entries, ${bad.length} refused by the word filter.`, ''];
if (bad.length) {
  lines.push('| game | id | score | nickname | stand-in |', '|---|---|---|---|---|');
  for (const r of bad) lines.push(`| ${r.game} | ${r.id} | ${r.score} | \`${r.nick}\` | ${standInNick(r.id)} |`);
}
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Nickname scan\n\n${lines.join('\n')}\n`);
