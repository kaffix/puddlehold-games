// Prop layout check (house rule from Classic Raid, Testwelt v10; HerpDerp v6): buildings and props never overlap on screen.
// Each object gets a screen box at zoom 1: x ± w/2, y − 0.93h … y + 0.07h around its foot.
// Hard objects (props) keep at least GAP px apart; soft ones (trees, bushes, rocks) may overlap
// each other but never a hard box. Objects stay on their tile for gameplay, so a hard object only
// shifts a little and then shrinks; a tree shrinks, turns into a slimmer kind, or into a bush.

export interface LayoutItem {
  id: number;
  /** Foot position on screen at zoom 1. */
  sx: number;
  sy: number;
  w: number;
  h: number;
  soft: boolean;
  /** Same group ids form one structure (a fence line) and may touch. */
  group?: string;
  /** Slimmer replacements for a soft object, tried in order: [key, width, height]. */
  alts?: [string, number, number][];
}

export interface Placement {
  dx: number;
  dy: number;
  scale: number;
  key?: string;
}

export const GAP = 12;
// A prop may leave its tile centre by about half a tile on screen (64 x 32), no more.
const MAX_DX = 28;
const MAX_DY = 14;
const MIN_HARD_SCALE = 0.6;
const MIN_SOFT_SCALE = 0.55;

interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

function box(it: LayoutItem, p: Placement, w = it.w, h = it.h): Box {
  const x = it.sx + p.dx, y = it.sy + p.dy, ww = w * p.scale, hh = h * p.scale;
  return { l: x - ww / 2, r: x + ww / 2, t: y - 0.93 * hh, b: y + 0.07 * hh };
}

function hit(a: Box, b: Box, gap: number) {
  return a.l < b.r + gap && b.l < a.r + gap && a.t < b.b + gap && b.t < a.b + gap;
}

/** Resolves overlaps; returns a placement per item id and the conflicts left over. */
export function layoutProps(items: LayoutItem[]): { place: Map<number, Placement>; left: [number, number][] } {
  const place = new Map<number, Placement>(items.map((it) => [it.id, { dx: 0, dy: 0, scale: 1 }]));
  const hard = items.filter((i) => !i.soft);
  const soft = items.filter((i) => i.soft);
  const near = (a: LayoutItem, b: LayoutItem) => Math.abs(a.sx - b.sx) < (a.w + b.w) / 2 + GAP && Math.abs(a.sy - b.sy) < a.h + b.h + GAP;
  const pairs: [LayoutItem, LayoutItem][] = [];
  for (let i = 0; i < hard.length; i++)
    for (let j = i + 1; j < hard.length; j++) {
      const a = hard[i], b = hard[j];
      if (a.group && a.group === b.group) continue;
      if (near(a, b)) pairs.push([a, b]);
    }
  // Hard vs hard: push the smaller (or later) one along the cheaper axis, a little at a time.
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (const [a, b] of pairs) {
      const pa = place.get(a.id)!, pb = place.get(b.id)!;
      const A = box(a, pa), B = box(b, pb);
      if (!hit(A, B, GAP)) continue;
      // The smaller (or later) one moves first; when it is out of room, the other one gives way.
      const order: [LayoutItem, LayoutItem][] = a.w * a.h < b.w * b.h ? [[a, b], [b, a]] : [[b, a], [a, b]];
      let ok = false;
      for (const [mover, other] of order) {
        const pm = place.get(mover.id)!;
        const M = box(mover, pm), O = box(other, place.get(other.id)!);
        const pushX = M.l + M.r < O.l + O.r ? O.l - GAP - M.r : O.r + GAP - M.l;
        const pushY = M.t + M.b < O.t + O.b ? O.t - GAP - M.b : O.b + GAP - M.t;
        const canX = Math.abs(pm.dx + pushX) <= MAX_DX, canY = Math.abs(pm.dy + pushY) <= MAX_DY;
        if (canX && (!canY || Math.abs(pushX) <= Math.abs(pushY))) pm.dx += pushX;
        else if (canY) pm.dy += pushY;
        else continue;
        ok = true;
        break;
      }
      if (!ok) {
        // No room to move: both shrink a little until they fit.
        let shrunk = false;
        for (const it of [a, b]) {
          const p = place.get(it.id)!;
          if (p.scale > MIN_HARD_SCALE) {
            p.scale = Math.max(MIN_HARD_SCALE, p.scale - 0.04);
            shrunk = true;
          }
        }
        if (!shrunk) continue;
      }
      moved = true;
    }
    if (!moved) break;
  }
  const left: [number, number][] = [];
  for (const [a, b] of pairs) if (hit(box(a, place.get(a.id)!), box(b, place.get(b.id)!), GAP)) left.push([a.id, b.id]);
  // Soft vs hard: a tree never covers a building. Try slimmer kinds, then shrink, then a bush.
  const hardBoxes = hard.map((h) => box(h, place.get(h.id)!));
  for (const s of soft) {
    const close = hardBoxes.filter((hb) => hb.r > s.sx - s.w && hb.l < s.sx + s.w && hb.b > s.sy - s.h && hb.t < s.sy + s.h);
    if (!close.length) continue;
    const p = place.get(s.id)!;
    const free = (w: number, h: number) => close.every((hb) => !hit(box(s, p, w, h), hb, 0));
    const kinds: [string | undefined, number, number][] = [[undefined, s.w, s.h], ...(s.alts ?? [])];
    let done = false;
    for (const [key, w, h] of kinds) {
      for (p.scale = 1; p.scale >= MIN_SOFT_SCALE - 1e-9; p.scale -= 0.05) {
        if (free(w, h)) {
          p.key = key;
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) {
      // Even the smallest replacement touches a building: keep the smallest one.
      const last = kinds[kinds.length - 1];
      p.key = last[0];
      p.scale = MIN_SOFT_SCALE;
    }
  }
  return { place, left };
}
