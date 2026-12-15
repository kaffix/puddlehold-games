// Ability, item, relic and sin icons from the HerpDerp sheets. Nothing is drawn by code: a key
// without its sprite is reported as missing and its slot stays empty (revision 11.11.2026).
import { blit } from '../render/draw.js';
import { asset, onAssets, reportMissing } from '../render/assets.js';

// Slots drawn before the sheets were in redraw themselves once they are: the version changes.
let version = 0;
onAssets(() => { version++; });

// Abilities that reuse another ability's icon (scripts/check-sprites.js reads this table).
const ICON_ALIAS = { holyAura: 'divineShield' };

export function icon(key) {
  key = ICON_ALIAS[key] || key;
  // Relic and mutator assets are named exactly like their key (relic_gral, mut_pestjahr).
  const named = /^(relic|mut)_/.test(key);
  const a = (named && asset(key)) || asset(`icon_${key}`) || asset(`item_${key}`);
  if (!a) reportMissing(named ? key : `icon_${key}`);
  return a;
}

// Draws an icon at the canvas's shown size in device pixels, which its CSS sets (slots 46 px on
// a PC and 38 on a phone, shop 36, relics 20, sins 22 and 40), so the browser never rescales a
// 48 px canvas and blurs it. A canvas not laid out yet keeps 48 px until the next call.
export function fitIcon(c, key) {
  const src = icon(key);
  const shown = c.clientWidth;
  const px = shown ? Math.max(16, Math.min(256, Math.round(shown * (globalThis.devicePixelRatio || 1)))) : 48;
  const tag = `${key}|${version}|${px}`;
  if (c.dataset.key === tag) return;
  c.dataset.key = tag;
  c.width = c.height = px;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, px, px);
  if (src) blit(ctx, src, 0, 0, px, px);
}

export function iconInto(el, key) {
  let c = el.querySelector(':scope > canvas');
  if (!c) {
    c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    el.prepend(c);
  }
  fitIcon(c, key);
}

