// Copies the HerpDerp sprites Survivor uses from a Siege checkout, with their manifest entries.
// Usage: node scripts/import-sprites.js ../siege [../dotp]
// Siege is the source of the art; this repo keeps only the subset it draws. The ten Sultanate
// heroes come from a Puddlehold DOTP checkout (second argument, default ../dotp): their figures,
// portraits and a few ability props, which are stored as one-frame effects `fx_<name>_0`.
// Both sources are always imported together because the manifest is rewritten as a whole.
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] || '../siege', 'client/assets/herpderp');
const srcDotp = path.resolve(process.argv[3] || '../dotp', 'client/assets/herpderp');
const dst = path.resolve('client/assets/herpderp');

// Animated figures: every frame of these types (boss phase variants excluded).
const FIGURES = [
  'karl', 'hildegard', 'robin', 'jeanne', 'nostradamus', 'lancelot', 'glyphosat', 'papst', 'barde', 'kuschelbaer',
  'peasant', 'rat', 'monk', 'landsknecht', 'raubritter', 'wolf', 'goose', 'poacher',
  'barbarossa', 'johann', 'ablass', 'blackKnight',
  'pig', 'battleChicken', 'sheep', 'cavetroll', 'oxram', 'titheCount',
];
const FIGURE_RE = new RegExp(`^(${FIGURES.join('|')})_(?!.*_p\\d$)`);
// The Black Knight's limb phases (_p1 without arms, _p2 without legs) are drawn too.
const PHASE_RE = /^blackKnight_.*_p[12]$/;
// Single sprites and effect families by prefix.
const SINGLES = [
  /^portrait_/, /^relic_/, /^tex_(grass|lush|dirt|mud)$/,
  /^(pine|oak|oak2|bush|bush2|hedge|rock|boulder|woodpile|fence|pillar|statue|brazier|cart_empty|cart_hay|hay|barrels|crate|sacks|chest|coins|well|stonecircle)$/,
  /^campfire_\d$/, /^proj_(arrow|bottle|coin|herb|vial|orb|scroll|note)_\d$/, /^monk_bottle_fly$/,
  /^fx_(hit|heal|levelup|baldGleam|holyFlame|meteorHit|doomMeteor|herbHeal|chamomileAura|slam|smash|teleport|chainHit|tele_danger|tele_fire|creakClatter|weedKiller|corrosiveFog|offKey|teddySlap)_\d$/,
  /^icon_[a-zA-Z]+$/,
  // Idle village (client/village/): buildings, villagers and a few props.
  /^(barracks|keep|house_[abc]|shop|stall|camp_tent|cave|vill[1-6]|hen|silver|coins2|pad_farm|tex_cobble|tex_water)$/,
  // Stall-Merge (client/stall/): the farm animals Survivor has no figure for, and the hay floor.
  /^(hen_idle[12]|angryGoose_idle[1-4]|tex_hay)$/,
];

// Sultanate heroes (DOTP) and the ability props used as weapon effects (DOTP key -> Survivor fx name).
const SULTAN = ['rostam', 'kaveh', 'sindbad', 'alibaba', 'antara', 'ibnsina', 'dschinn', 'dschasari', 'harun', 'scheherazade'];
const SULTAN_RE = new RegExp(`^(${SULTAN.join('|')})_(?!.*_p\\d$)|^portrait_(${SULTAN.join('|')})$`);
const SULTAN_FX = {
  fx_rostam_crack: 'fx_rostam_crack_0', fx_kaveh_hammer: 'fx_kaveh_hammer_0', fx_sindbad_anchor: 'fx_sindbad_anchor_0',
  fx_ibnsina_honey: 'fx_ibnsina_honey_0', fx_dschinn_goat: 'fx_dschinn_goat_0', fx_harun_purse: 'fx_harun_purse_0',
  fx_scheherazade_book: 'fx_scheherazade_book_0',
};

const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const out = {};
for (const [key, m] of Object.entries(manifest)) {
  if (!FIGURE_RE.test(key) && !PHASE_RE.test(key) && !SINGLES.some((re) => re.test(key))) continue;
  const file = m.file || `${key}.png`;
  fs.mkdirSync(path.dirname(path.join(dst, file)), { recursive: true });
  fs.copyFileSync(path.join(src, file), path.join(dst, file));
  out[key] = m;
}
const dotp = JSON.parse(fs.readFileSync(path.join(srcDotp, 'manifest.json'), 'utf8'));
for (const [key, m] of Object.entries(dotp)) {
  const asFx = SULTAN_FX[key];
  if (!asFx && !SULTAN_RE.test(key)) continue;
  const name = asFx || key;
  const file = asFx ? `${asFx}.png` : (m.file || `${key}.png`);
  fs.mkdirSync(path.dirname(path.join(dst, file)), { recursive: true });
  fs.copyFileSync(path.join(srcDotp, m.file || `${key}.png`), path.join(dst, file));
  out[name] = asFx ? { ...m, file } : m;
}
// Sprites drawn for Survivor itself (scripts/make-drops.py) are not in either source: keep them.
const prev = fs.existsSync(path.join(dst, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(dst, 'manifest.json'), 'utf8')) : {};
for (const [key, m] of Object.entries(prev)) if (m.own) out[key] = m;
fs.writeFileSync(path.join(dst, 'manifest.json'), JSON.stringify(out, null, 1) + '\n');
fs.cpSync(path.join(src, 'ui'), path.join(dst, 'ui'), { recursive: true });
console.log(`${Object.keys(out).length} sprites copied to ${dst}`);
