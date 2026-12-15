// Downscaled copies of a sprite, made once with the high-quality filter. Drawn well below its size
// per frame, the browser's filter skips pixels or blurs the whole figure (revision 11.11.2026).
// exact(): a copy of the drawn size in device pixels, to draw 1:1 on a snapped position; for
// sizes that stay put. level(): the smallest halving still at least as large as the drawn size,
// for sizes that change every frame, so the per-frame filter never shrinks by more than half and
// no copy is made per frame.
const SIZES = 6;

function resample(im, W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, W, H);
  return c;
}

export function exact(im, wd, hd) {
  const W = Math.round(wd), H = Math.round(hd);
  if (W >= im.width || W < 1 || H < 1) return im;
  const m = (im.exact ??= new Map()), id = W * 8192 + H;
  let c = m.get(id);
  if (!c) {
    if (m.size >= SIZES) m.delete(m.keys().next().value);
    c = resample(im, W, H);
    m.set(id, c);
  }
  return c;
}

export function level(im, wd) {
  const lv = (im.levels ??= []);
  let src = im;
  for (let i = 0; src.width >= 2 && src.width / 2 >= wd; i++) {
    src = lv[i] ??= resample(src, Math.round(src.width / 2), Math.max(1, Math.round(src.height / 2)));
  }
  return src;
}

// Sharp bilinear for a pixel image drawn at a factor between whole steps, from 1 up (sprite audit:
// odd scaling). The image is first enlarged once by the next whole step without smoothing, so no art
// pixel is blurred or skipped; that copy is then shrunk to the wanted size with the high filter.
// Fixed size: returns a copy of exactly wd x hd to draw 1:1 on whole device pixels (cached per size).
// animated (the size changes every frame): returns the whole-step copy for the caller to draw
// smoothed at the exact size, so no copy is made per frame. At or below its own size, or when
// the size is already a whole step, the image comes back as it is.
const STEPS = 4;
function enlarge(im, n) {
  const m = (im.steps ??= new Map());
  let c = m.get(n);
  if (!c) {
    if (m.size >= STEPS) m.delete(m.keys().next().value);
    c = document.createElement('canvas');
    c.width = im.width * n; c.height = im.height * n;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(im, 0, 0, c.width, c.height);
    m.set(n, c);
  }
  return c;
}

export function sharp(im, wd, hd, animated = false) {
  const W = Math.round(wd), H = Math.round(hd);
  if (W <= im.width || H <= im.height) return im;
  const n = Math.ceil(W / im.width - 0.02);
  if (W === im.width * n && H === im.height * n) return im;
  const big = enlarge(im, n);
  if (animated) return big;
  const m = (im.sharps ??= new Map()), id = W * 8192 + H;
  let c = m.get(id);
  if (!c) {
    if (m.size >= SIZES) m.delete(m.keys().next().value);
    c = resample(big, W, H);
    m.set(id, c);
  }
  return c;
}
