// Ability and item icons from the HerpDerp sheets. Nothing is drawn by code: a key
// without its sprite is reported as missing and its slot stays empty (revision 11.11.2026).
import { blit } from '../render/draw.js';
import { asset, onAssets, reportMissing } from '../render/assets.js';

// Slots drawn before the sheets were in redraw themselves once they are: the version changes.
let version = 0;
onAssets(() => { version++; });

// Abilities that reuse another ability's icon (scripts/check-sprites.js reads this table).
const ICON_ALIAS = { holyAura: 'divineShield', slippers: 'slipper', ablass: 'indulgence' };

export function icon(key) {
  key = ICON_ALIAS[key] || key;
  // Relic and mutator assets are named exactly like their key (relic_gral, mut_pestjahr).
  const named = /^(relic|mut)_/.test(key);
  const a = (named && asset(key)) || asset(`icon_${key}`) || asset(`item_${key}`);
  if (!a) reportMissing(named ? key : `icon_${key}`);
  return a;
}

export function iconInto(el, key) {
  const src = icon(key);
  let c = el.querySelector(':scope > canvas');
  if (!c) {
    c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    el.prepend(c);
  }
  // Drawn at the canvas's shown size in device pixels, which its CSS sets, so the browser does
  // not rescale it: a fixed 48 px canvas went soft on 3x phone screens, and one sized from the
  // whole shop row was five to eight times too big.
  const px = Math.max(16, Math.round((c.clientWidth || 48) * (globalThis.devicePixelRatio || 1)));
  const tag = `${key}|${version}|${px}`;
  if (c.dataset.key === tag) return;
  c.dataset.key = tag;
  if (c.width !== px) { c.width = px; c.height = px; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, px, px);
  if (src) blit(ctx, src, 0, 0, px, px);
}

