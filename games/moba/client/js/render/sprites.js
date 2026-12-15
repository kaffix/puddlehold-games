// Unit sprites from the HerpDerp sheets: pose frames per type, boss phases, directional views,
// villager cycles and player-colour variants. Nothing is drawn by code: a type without its
// sheet is reported as a missing sprite and not drawn (revision 11.11.2026).
import { makeCanvas, blit, toCanvas } from './draw.js';

import { asset, onAssets, onAssetsUpdate, wantAssets, pixelScaleOf, reportMissing } from './assets.js';

// Height (px) above the feet where health bars sit.
export function spriteTop(type) {
  const a = asset(`${type}_idle`);
  return a ? (a.height / a.ss) * 0.95 : 60;
}

const cache = new Map();
// A sheet without frames for a pose moves its idle frame instead: each frame of the pose
// (PAINTED) is a leg swing (walk) and a lunge (atk) applied to the anchor (see assetFrame).
const FRAMES = [
  { walk: 0, atk: -1 },
  { walk: 0.8, atk: -1 }, { walk: 0, atk: -1 }, { walk: -0.8, atk: -1 }, { walk: 0, atk: -1 },
  { walk: 0, atk: 0.1 }, { walk: 0, atk: 0.9 }, { walk: 0, atk: 0.5 },
  { walk: 0, atk: 0.3 }, { walk: 0, atk: 0.9 },
  { walk: 0, atk: -1 }, { walk: 0, atk: 0.2 }, { walk: 0, atk: 0.9 },
];
const FRAME_WALK = [1, 2, 3, 4];
const PAINTED = {
  idle: [0], walk: [1, 2, 3, 4], attack: [5, 6, 7], cast: [8, 9], hit: [10], ultimate: [11], special: [12], dead: [0],
};

// Poses a unit can show; the renderer picks a pose and a frame index, the sheet decides how
// many frames the pose has (see poseLen).
export const POSE = { IDLE: 'idle', WALK: 'walk', ATK: 'attack', CAST: 'cast', HIT: 'hit', ULT: 'ultimate', SPECIAL: 'special', DEAD: 'dead' };

// Any type is drawn from the pre-rendered sheet once `<type>_idle` exists there, with
// `<type>_attack` (and `_attack2`) for the attack frames and `_p1` / `_p2` suffixes for boss
// phases, all optional.
function typeAsset(type, pose, phase = 0) {
  wantAssets(type);
  const base = `${type}_${pose}`;
  for (const k of phase ? [`${base}_p${phase}`, base] : [base]) {
    if (asset(k)) return k;
  }
  return null;
}
const clearCaches = () => { cache.clear(); hueCache.clear(); poseCache.clear(); dirCache.clear(); };
onAssets(clearCaches);
onAssetsUpdate(clearCaches);

// Types with a directional sheet (a south idle frame): their poses are looked up as
// `<view>_<pose>` first, see facing.js. Cached until sheets reload.
const dirCache = new Map();
export function hasDirSet(type, phase = 0) {
  const ck = `${type}|${phase}`;
  let v = dirCache.get(ck);
  if (v === undefined) {
    // A boss phase needs its own directional frames: the base phase's would show the wrong body.
    const suffix = phase ? `_p${phase}` : '';
    const s = asset(`${type}_s_idle1${suffix}`) || asset(`${type}_s_idle${suffix}`);
    // The views must come from the set that draws the side view: a style whose directional
    // sheets are still missing shows its own side figure, not the fallback's other views.
    const side = asset(`${type}_idle1${suffix}`) || asset(`${type}_idle${suffix}`);
    v = !!s && (!side || s.set === side.set);
    dirCache.set(ck, v);
  }
  return v;
}

// Sheet frames of a pose: `<type>_<pose>1..N`, or the bare `<type>_<pose>`, each with an
// optional `_p<phase>` variant. Cached per type, pose and phase; cleared when sheets load.
const poseCache = new Map();
function seq(type, base, phase) {
  const out = [];
  for (let i = 1; ; i++) {
    const k = typeAsset(type, `${base}${i}`, phase);
    if (!k) break;
    out.push(k);
  }
  if (!out.length) {
    const k = typeAsset(type, base, phase);
    if (k) out.push(k);
  }
  // A figure never mixes two styles: its poses come from the set that draws its idle, so a
  // pose the overlay set lacks falls back to the painted motion on its own idle (or, for
  // cast, its own attack) instead of flashing the other style's frames.
  const own = typeAsset(type, 'idle1', phase) || typeAsset(type, 'idle', phase);
  const ownSet = own ? asset(own).set : null;
  if (out.length && ownSet && asset(out[0]).set !== ownSet) return [];
  // A half-finished set stops where its own frames end; the fallback's extra frames (a sixth
  // attack frame of the other style) would otherwise slip into the cycle.
  // The same holds for a boss phase: its shorter set must not continue with base-phase frames.
  const set = out.length ? asset(out[0]).set : null;
  const suffix = phase ? `_p${phase}` : '';
  const ownPhase = out.length ? out[0].endsWith(suffix) : false;
  const cut = out.findIndex((k) => asset(k).set !== set || (ownPhase && !k.endsWith(suffix)));
  return cut > 0 ? out.slice(0, cut) : out;
}
export function poseKeys(type, pose, phase = 0) {
  const ck = `${type}|${pose}|${phase}`;
  let keys = poseCache.get(ck);
  if (keys) return keys;
  keys = seq(type, pose, phase);
  const idle = typeAsset(type, 'idle', phase);
  const own = typeAsset(type, 'idle1', phase) || idle;
  // a single frame of the figure's own set (see seq: no other style's frames)
  const ownFrame = (p) => { const k = typeAsset(type, p, phase); return k && own && asset(k).set === asset(own).set ? k : null; };
  if (pose === 'walk' && keys.length && keys.length < 3) {
    // Two-frame cycle of the early sheets: idle, walk1, idle, walk2.
    keys = [idle, keys[0], idle, keys[1] || keys[0]];
  } else if (pose === 'attack' && keys.length === 1) {
    const two = ownFrame('attack2');
    if (two) keys = [keys[0], two, keys[0]];
  } else if (pose === 'cast' && !keys.length) {
    keys = poseKeys(type, 'attack', phase);
  } else if (pose === 'ultimate' && !keys.length) {
    const c2 = ownFrame('cast2');
    if (c2) keys = [c2];
  } else if (pose === 'special' && !keys.length) {
    const atk = poseKeys(type, 'attack', phase);
    if (atk.length) keys = [atk[atk.length - 1]];
  }
  poseCache.set(ck, keys);
  return keys;
}
// Frames the renderer can step through for a pose: the sheet's, or the painted motion's.
export function poseLen(type, pose, phase = 0) {
  const idle = typeAsset(type, 'idle', phase);
  if (idle) {
    const n = poseKeys(type, pose, phase).length;
    if (n) return n;
  }
  return PAINTED[pose].length;
}

// Animates one pre-rendered pose. A painted figure must not tilt as a whole (it reads as a
// cardboard cut-out rocking), so walking is a two-pixel bob and attacking a short step forward.
function assetFrame(cacheKey, key, frame, atk, bob = true, tint = null) {
  const src = asset(key);
  const f = FRAMES[frame];
  // offsets are in 2x sheet pixels; a zoom-step variant scales them to its own grid
  const k = (src.ss || 2) / 2;
  const dx = atk ? Math.round(f.atk * 5 * k) : 0, dy = bob ? Math.round(Math.abs(f.walk) * 2.5 * k) : 0;
  let c;
  if (tint) {
    // the recoloured clothes need pixels of their own
    const pad = Math.ceil(14 * k);
    c = makeCanvas(src.width + pad * 2, src.height + pad * 2);
    const ctx = c.getContext('2d');
    ctx.translate(pad + dx, pad - dy);
    blit(ctx, src, 0, 0);
    recolour(c, key.split('_')[0], tint);
    c.ss = src.ss;
    c.ax = pad + src.ax;
    c.ay = pad + src.ay;
    c.faceLeft = src.faceLeft;
    c.set = src.set;
  } else {
    // the lunge and the bob only move the anchor: the sheet's frame is drawn as it is, no
    // copy per frame and pose
    c = { ...src, ax: src.ax - dx, ay: src.ay + dy };
  }
  cache.set(cacheKey, c);
  return c;
}

// ---- colour variants: when two players pick the same hero, the second one's clothes take
// the player colour. The figure's dominant saturated hue (its cloth) is shifted to the tint's
// hue; skin, metal and outlines keep their colour because they are unsaturated or far off.
const hueCache = new Map();
function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, mx ? d / mx : 0, mx / 255];
}
function hsv2rgb(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
function hexHue(hex) {
  const n = parseInt(hex.slice(1), 16);
  return rgb2hsv((n >> 16) & 255, (n >> 8) & 255, n & 255)[0];
}
// Dominant hue of a type, from its idle frame, in 15-degree bins weighted by saturation.
function dominantHue(type) {
  if (hueCache.has(type)) return hueCache.get(type);
  const src = asset(`${type}_idle`);
  const d = toCanvas(src).getContext('2d').getImageData(0, 0, src.width, src.height).data;
  const bins = new Array(24).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const [h, s, v] = rgb2hsv(d[i], d[i + 1], d[i + 2]);
    if (s < 0.4 || v < 0.3) continue;
    bins[Math.floor(h / 15) % 24] += s;
  }
  let best = 0;
  for (let i = 1; i < 24; i++) if (bins[i] > bins[best]) best = i;
  const hue = best * 15 + 7.5;
  hueCache.set(type, hue);
  return hue;
}
function recolour(c, type, tint) {
  const from = dominantHue(type), to = hexHue(tint);
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const [h, s, v] = rgb2hsv(d[i], d[i + 1], d[i + 2]);
    if (s < 0.3 || v < 0.2) continue;
    let dh = h - from;
    if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
    if (Math.abs(dh) > 28) continue;
    const [r, g, b] = hsv2rgb(((to + dh) % 360 + 360) % 360, s, v);
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

export function getSprite(type, color, pose = 'idle', k = 0, phase = 0, tint = null) {
  // sheet frames are cached per zoom step: the set may hold a variant for each
  const key = `${type}|${color}|${pose}|${k}|${phase}|${tint || ''}|${pixelScaleOf()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const idle = typeAsset(type, 'idle', phase);
  if (!idle) { reportMissing(`${type}_idle`, type); return null; }
  const keys = poseKeys(type, pose, phase);
  if (keys.length) return assetFrame(key, keys[k % keys.length], 0, false, false, tint);
  // A sheet without the pose falls back to the painted lunge (attacks) or bob (walking).
  const painted = PAINTED[pose] || PAINTED.idle;
  const fi = painted[k % painted.length];
  return assetFrame(key, idle, fi, FRAMES[fi].atk >= 0, pose === 'walk', tint);
}

// `view` (s, se, ne, n) picks that view's frames of a directional villager sheet; null when the
// sheet has no such frames, so the caller falls back to the side view.
export function villagerSprite(v, t, moving = true, view = null) {
  const n = (v % 6) + 1;
  wantAssets(`vill${n}`);
  if (!asset(`vill${n}`)) { reportMissing(`vill${n}`, `vill${n}`); return null; }
  // Sheet villagers step through every walk frame on the sheet in a half-second cycle and
  // through their idle frames at 4 fps; a sheet without idle frames stands on its base pose.
  const pre = view && view !== 'e' ? `${view}_` : '';
  const ck = `vill${n}|poses|${pre}`;
  let poses = poseCache.get(ck);
  if (!poses) {
    // only frames of the set that draws the villager's side idle (no style mix, see seq)
    const own = asset(`vill${n}_idle1`) || asset(`vill${n}`);
    const ownKey = (k) => asset(k) && asset(k).set === own.set;
    const walk = [], idle = [];
    for (let i = 1; ownKey(`vill${n}_${pre}walk${i}`); i++) walk.push(`vill${n}_${pre}walk${i}`);
    for (let i = 1; ownKey(`vill${n}_${pre}idle${i}`); i++) idle.push(`vill${n}_${pre}idle${i}`);
    if (pre) poses = { walk, idle };
    else poses = { walk: walk.length >= 3 ? walk : walk.length ? [`vill${n}`, walk[0], `vill${n}`, walk[1] || walk[0]] : [], idle: idle.length ? idle : [`vill${n}`] };
    poseCache.set(ck, poses);
  }
  if (pre && !(moving ? poses.walk : poses.idle).length) return null;
  const list = moving && poses.walk.length ? poses.walk : poses.idle;
  const i = Math.floor(Math.max(0, t) * (moving ? list.length * 2 : 4)) % list.length;
  const k = list[i];
  const key = `vill|${k}|${moving && !poses.walk.length ? Math.floor(t * 7) % 4 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  return assetFrame(key, k, FRAME_WALK[moving ? Math.floor(t * 7) % 4 : 0], false, moving && !poses.walk.length);
}
