// Generates the PWA icons procedurally (no dependencies): gold tower on a dark wood field.
// Usage: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function render(size) {
  const BG = [36, 24, 16], BG2 = [23, 17, 12], GOLD = [217, 164, 65], GOLD_HI = [240, 200, 103], GOLD_LO = [150, 104, 28], DARK = [42, 26, 5];
  const px = Buffer.alloc(size * size * 4);
  const s = size / 512;
  const inRect = (x, y, x0, y0, x1, y1) => x >= x0 * s && x <= x1 * s && y >= y0 * s && y <= y1 * s;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - size / 2, y - size * 0.45) / size;
      let c = mix(BG, BG2, Math.min(1, d * 1.6));
      // keep everything inside the 80% maskable safe zone
      const body = inRect(x, y, 186, 200, 326, 400);
      const top = inRect(x, y, 166, 150, 346, 200);
      const merlon = [166, 218, 270, 314].some((x0) => inRect(x, y, x0, 120, x0 + 32, 150));
      const door = x >= 236 * s && x <= 276 * s && y >= 320 * s && y <= 400 * s && (y > 340 * s || Math.hypot(x - 256 * s, y - 340 * s) <= 20 * s);
      const base = inRect(x, y, 156, 400, 356, 424);
      if (door) c = DARK;
      else if (body || top || merlon || base) c = mix(GOLD_HI, GOLD_LO, (x / size) * 0.9 + (y / size) * 0.2 - 0.2);
      else if (Math.hypot(x - size / 2, y - size / 2) / size > 0.46 && Math.hypot(x - size / 2, y - size / 2) / size < 0.475) c = GOLD;
      px.set([...c, 255], (y * size + x) * 4);
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
for (const size of [192, 512]) writeFileSync(`public/icons/icon-${size}.png`, render(size));
console.log('wrote public/icons/icon-192.png, icon-512.png');
