// Line-of-sight discs on the tile grid. Used by the host (to decide what each team may see)
// and by the client (to draw the fog from its own units).
const discCache = new Map();
function discOffsets(r) {
  const key = Math.round(r * 2);
  let d = discCache.get(key);
  if (d) return d;
  d = [];
  const rr = key / 2;
  for (let dy = -Math.ceil(rr); dy <= Math.ceil(rr); dy++) {
    for (let dx = -Math.ceil(rr); dx <= Math.ceil(rr); dx++) if (dx * dx + dy * dy <= rr * rr + 0.5) d.push(dx, dy);
  }
  discCache.set(key, d);
  return d;
}

// sources: iterable of {x, y, sight}; out: Uint8Array(size*size), set to 1 where visible.
export function computeVision(size, sources, out) {
  out.fill(0);
  for (const s of sources) {
    const cx = Math.floor(s.x), cy = Math.floor(s.y);
    const d = discOffsets(s.sight);
    for (let i = 0; i < d.length; i += 2) {
      const x = cx + d[i], y = cy + d[i + 1];
      if (x >= 0 && y >= 0 && x < size && y < size) out[y * size + x] = 1;
    }
  }
  return out;
}
