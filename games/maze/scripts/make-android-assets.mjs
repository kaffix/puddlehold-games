// Derives the Android launcher icons (adaptive + legacy) and splash images from public/icons/icon-512.png.
// No dependencies (own PNG reader/writer). Usage: npm run android:assets
// Run `node scripts/make-icons.mjs` first if icon-512.png is missing (PNGs are not tracked in git).
import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RES = 'android/app/src/main/res';
const BG = [0x24, 0x18, 0x10]; // theme colour #241810

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

/** Reads an 8-bit non-interlaced RGB/RGBA PNG into {w,h,data(RGBA)}. */
function readPng(file) {
  const b = readFileSync(file);
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0 || (ct !== 2 && ct !== 6)) throw new Error('unsupported PNG'); }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1;
      else if (f === 4) { const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      line[i] = v & 255;
    }
    for (let x = 0; x < w; x++) out.set([line[x * bpp], line[x * bpp + 1], line[x * bpp + 2], bpp === 4 ? line[x * bpp + 3] : 255], (y * w + x) * 4);
    prev = line;
  }
  return { w, h, data: out };
}

function writePng(file, w, h, rgba) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

const src = 'public/icons/icon-512.png';
if (!existsSync(src)) throw new Error(`${src} missing: run node scripts/make-icons.mjs`);
const icon = readPng(src);

// Key the dark background out (premultiplied, so box-filter scaling stays clean): glyph = tower + ring only.
const glyph = new Float32Array(icon.w * icon.h * 4);
for (let i = 0; i < icon.w * icon.h; i++) {
  const [r, g, b] = [icon.data[i * 4], icon.data[i * 4 + 1], icon.data[i * 4 + 2]];
  const a = Math.max(r, g, b) < 50 ? 0 : 1;
  glyph.set([r * a, g * a, b * a, a], i * 4);
}

/** Draws the glyph scaled to `box` px into a size x size premultiplied buffer at offset (ox, oy), box filter. */
function drawGlyph(dst, dw, ox, oy, box) {
  const k = icon.w / box;
  for (let y = 0; y < box; y++) for (let x = 0; x < box; x++) {
    const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)), y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
    const s = [0, 0, 0, 0]; let n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const j = (yy * icon.w + xx) * 4; for (let c = 0; c < 4; c++) s[c] += glyph[j + c]; n++; }
    const d = ((oy + y) * dw + ox + x) * 4;
    for (let c = 0; c < 4; c++) dst[d + c] = s[c] / n;
  }
}

/** Premultiplied buffer -> RGBA over an optional solid background. */
function flatten(buf, n, bg) {
  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const a = buf[i * 4 + 3];
    if (bg) out.set([0, 1, 2].map((c) => Math.round(buf[i * 4 + c] + bg[c] * (1 - a))).concat(255), i * 4);
    else out.set(a > 0 ? [0, 1, 2].map((c) => Math.round(buf[i * 4 + c] / a)).concat(Math.round(a * 255)) : [0, 0, 0, 0], i * 4);
  }
  return out;
}

const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, f] of Object.entries(dens)) {
  const dir = `${RES}/mipmap-${name}`;
  // adaptive foreground: 108dp layer, glyph inside the 66dp safe zone
  const fg = Math.round(108 * f), box = Math.round(66 * f), off = Math.floor((fg - box) / 2);
  const layer = new Float32Array(fg * fg * 4);
  drawGlyph(layer, fg, off, off, box);
  writePng(`${dir}/ic_launcher_foreground.png`, fg, fg, flatten(layer, fg * fg, null));
  // legacy launcher icons (pre-API 26): 48dp, glyph on theme colour; round variant masked to a circle
  const lg = Math.round(48 * f), lbox = Math.round(34 * f), loff = Math.floor((lg - lbox) / 2);
  const small = new Float32Array(lg * lg * 4);
  drawGlyph(small, lg, loff, loff, lbox);
  const sq = flatten(small, lg * lg, BG);
  writePng(`${dir}/ic_launcher.png`, lg, lg, sq);
  const rd = Buffer.from(sq);
  for (let y = 0; y < lg; y++) for (let x = 0; x < lg; x++) if (Math.hypot(x + 0.5 - lg / 2, y + 0.5 - lg / 2) > lg / 2) rd.writeUInt8(0, (y * lg + x) * 4 + 3);
  writePng(`${dir}/ic_launcher_round.png`, lg, lg, rd);
}

// splash: theme colour with the tower centred (all existing splash.png files keep their sizes)
function splashFiles(dir) {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? splashFiles(p) : n === 'splash.png' ? [p] : []; });
}
for (const f of splashFiles(RES)) {
  const b = readFileSync(f), w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  const box = Math.round(Math.min(w, h) * 0.3);
  const layer = new Float32Array(w * h * 4);
  drawGlyph(layer, w, Math.floor((w - box) / 2), Math.floor((h - box) / 2), box);
  writePng(f, w, h, flatten(layer, w * h, BG));
}
console.log('Android icons and splash images written under', RES);
