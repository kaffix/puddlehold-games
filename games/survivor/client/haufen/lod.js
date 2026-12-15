// 1x images from the 2x ones (HerpDerp v6 zoom steps), built while loading instead of loaded as
// 162 more files. Same rule as scripts/lod.py gave before: pixel art that was doubled -> every second
// pixel (exact); everything else -> premultiplied Lanczos halving with hard alpha. Pure functions on
// { data, width, height } (RGBA bytes), no DOM, so Node can test them.
const LOBES = 3;

function lanczos(x) {
  if (x === 0) return 1;
  if (x <= -LOBES || x >= LOBES) return 0;
  const p = Math.PI * x;
  return LOBES * Math.sin(p) * Math.sin(p / LOBES) / (p * p);
}

// Python's round(): halves go to the even number, so the sizes match what the files had.
export function halfSize(n) {
  const h = n / 2, f = Math.floor(h);
  const r = h - f === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(h);
  return Math.max(1, r);
}

// Filter taps per output pixel (same windows and weights as Pillow's resize).
function taps(inSize, outSize) {
  const scale = inSize / outSize, fscale = Math.max(scale, 1), support = LOBES * fscale;
  const lo = new Int32Array(outSize), w = [];
  for (let i = 0; i < outSize; i++) {
    const c = (i + 0.5) * scale;
    const x0 = Math.max(Math.trunc(c - support + 0.5), 0), x1 = Math.min(Math.trunc(c + support + 0.5), inSize);
    const k = new Float64Array(Math.max(0, x1 - x0));
    let sum = 0;
    for (let x = x0; x < x1; x++) { k[x - x0] = lanczos((x - c + 0.5) / fscale); sum += k[x - x0]; }
    if (sum) for (let j = 0; j < k.length; j++) k[j] /= sum;
    lo[i] = x0; w.push(k);
  }
  return { lo, w };
}

// Doubled pixel art: every 2x2 block is one colour, and nothing sits in an odd last row or column.
function doubled(src) {
  const { data, width: w, height: h } = src;
  const w2 = w >> 1 << 1, h2 = h >> 1 << 1;
  if (!w2 || !h2) return false;
  const px = new Uint32Array(data.buffer, data.byteOffset, w * h);
  for (let y = 0; y < h2; y += 2) {
    for (let x = 0; x < w2; x += 2) {
      const v = px[y * w + x];
      if (px[y * w + x + 1] !== v || px[(y + 1) * w + x] !== v || px[(y + 1) * w + x + 1] !== v) return false;
    }
  }
  if (h > h2) for (let x = 0; x < w; x++) if (data[((h - 1) * w + x) * 4 + 3]) return false;
  if (w > w2) for (let y = 0; y < h; y++) if (data[(y * w + w - 1) * 4 + 3]) return false;
  return true;
}

// Generator so a big image (the castle) can be done in slices between frames: it yields every few
// rows and returns the result. drain() runs it in one go.
export function* halveSteps(src) {
  const { data, width: w, height: h } = src;
  if (doubled(src)) {
    const W = w >> 1, H = h >> 1, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const s = (y * 2 * w + x * 2) * 4, d = (y * W + x) * 4;
        out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
      }
    }
    return { data: out, width: W, height: H };
  }
  const W = halfSize(w), H = halfSize(h);
  // premultiplied colour planes plus alpha, as floats
  const planes = [0, 1, 2, 3].map(() => new Float32Array(w * h));
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3], al = a / 255;
    planes[0][i] = data[i * 4] * al; planes[1][i] = data[i * 4 + 1] * al; planes[2][i] = data[i * 4 + 2] * al; planes[3][i] = a;
  }
  const tx = taps(w, W), ty = taps(h, H);
  const mid = [0, 1, 2, 3].map(() => new Float32Array(W * h));
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 4; c++) {
      const src2 = planes[c], dst = mid[c];
      for (let x = 0; x < W; x++) {
        const k = tx.w[x], x0 = tx.lo[x];
        let s = 0;
        for (let j = 0; j < k.length; j++) s += k[j] * src2[y * w + x0 + j];
        dst[y * W + x] = s;
      }
    }
    if ((y & 31) === 31) yield;
  }
  const res = [0, 1, 2, 3].map(() => new Float32Array(W * H));
  for (let y = 0; y < H; y++) {
    const k = ty.w[y], y0 = ty.lo[y];
    for (let c = 0; c < 4; c++) {
      const src2 = mid[c], dst = res[c];
      for (let x = 0; x < W; x++) {
        let s = 0;
        for (let j = 0; j < k.length; j++) s += k[j] * src2[(y0 + j) * W + x];
        dst[y * W + x] = s;
      }
    }
    if ((y & 31) === 31) yield;
  }
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a = Math.min(255, Math.max(0, res[3][i])) / 255;
    if (a <= 0.5) continue; // hard alpha: half-covered pixels vanish, the rest are fully opaque
    const d = Math.max(a, 1e-3);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.trunc(Math.min(255, Math.max(0, res[c][i] / d)));
    out[i * 4 + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

export function drain(gen) {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

export const halve = (src) => drain(halveSteps(src));
