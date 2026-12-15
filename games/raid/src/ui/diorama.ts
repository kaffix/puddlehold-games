// Map table as a diorama: each world is a small island drawn by the game's own renderer
// (HerpDerp tiles and sprites, pixel crisp), with flags as mission stations. The hero walks
// the road to the chosen mission, and after a win on to the next unlocked one.

import { MISSIONS, missionsOf, type MissionDef, type WorldId } from "../game/content/missions";
import { OVERWORLDS } from "../maps/overworld";
import { Renderer } from "../engine/render";
import { World, dirOf } from "../engine/world";
import type { WorldEvents } from "../engine/world";
import { bfs, baseWalkable } from "../engine/map";
import { drawSprite, hasGroup, loadGroups, sprite } from "../engine/assets";
import { worldArt } from "../engine/worldart";
import { pixelArt } from "../engine/pixelart";
import { missionDone, missionUnlocked, newProfile } from "../game/profile";
import type { ProfileData } from "../save/schema";
import { h } from "./dom";
import { tr } from "../i18n";

export type Pick = (m: MissionDef) => void;

interface Dio {
  world: WorldId;
  look: string;
  profileId: string;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  r: Renderer;
  w: World;
  missions: MissionDef[];
  stations: [number, number][];
  p: ProfileData;
  diff: number;
  selected: string;
  onPick: Pick;
  /** Tiles still to walk, centre of tile. */
  path: { x: number; y: number }[];
  speed: number;
  /** Camera: free point while the player pans, otherwise on the hero. */
  cam: { x: number; y: number };
  panned: boolean;
  zoom: number;
  hover: number;
  running: boolean;
  last: number;
}

const cache = new Map<WorldId, Dio>();

function nullEvents(): WorldEvents {
  const noop = () => undefined;
  return { loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop, heroDied: noop, bossKilled: noop, message: noop, sound: noop, secret: noop };
}

/** The diorama of a world, kept between calls so the hero can walk from where he stood. */
export function dioramaMap(p: ProfileData, world: WorldId, selected: string, onPick: Pick, diff: number): HTMLElement {
  let d = cache.get(world);
  if (d && (d.look !== p.look || d.profileId !== p.profileId)) d = undefined;
  if (!d) d = create(p, world, selected, onPick, diff);
  d.p = p;
  d.diff = diff;
  d.onPick = onPick;
  if (d.selected !== selected) {
    d.selected = selected;
    walkTo(d, selected);
  }
  if (!d.running) start(d);
  return d.el;
}

function create(p: ProfileData, world: WorldId, selected: string, onPick: Pick, diff: number): Dio {
  const ow = OVERWORLDS[world];
  // buildings of the Sultanate and the Shogunate (from Lords) load with the first map that needs them
  if (!hasGroup("bld")) void loadGroups(["bld"]).catch(() => undefined);
  const dummy = newProfile("map", p.look);
  dummy.look = p.look;
  const w = new World(ow.map, MISSIONS[0], 0, dummy, nullEvents(), null, 1);
  // only the hero and the map's own props: no random events or escorts on the map table
  w.actors.splice(0, w.actors.length, w.hero);
  w.objects.splice(0, w.objects.length, ...w.objects.filter((o) => o.ch.length === 1));
  const all = missionsOf(world);
  const missions = [...all.filter((m) => !m.secret), ...all.filter((m) => m.secret)];
  const canvas = h("canvas", { class: "diorama-canvas" }) as HTMLCanvasElement;
  const el = h("div", { class: "worldmap diorama" }, canvas);
  const r = new Renderer(canvas);
  r.bg = "#120c08";
  r.fadeFront = false;
  const i = Math.max(0, missions.findIndex((m) => m.id === selected));
  const [sx, sy] = ow.stations[i] ?? ow.stations[0];
  w.hero.x = sx + 0.5;
  w.hero.y = sy + 0.5;
  w.hero.dir = "se";
  const d: Dio = {
    world, look: p.look, profileId: p.profileId, el, canvas, r, w, missions, stations: ow.stations, p, diff, selected, onPick,
    path: [], speed: 6, cam: { x: w.hero.x, y: w.hero.y }, panned: false, zoom: 0, hover: -1, running: false, last: 0,
  };
  d.cam = center(d);
  hookInput(d);
  cache.set(world, d);
  return d;
}

/** Shortest walk along open tiles from the hero to the chosen station. */
function walkTo(d: Dio, id: string) {
  const i = d.missions.findIndex((m) => m.id === id);
  if (i < 0) return;
  const [tx, ty] = d.stations[i];
  const m = d.w.map;
  const solid = (x: number, y: number) => d.w.objects.some((o) => o.x === x && o.y === y && o.ch !== "P" && "&TtoCcbhfxuvn".includes(o.ch));
  const pass = (x: number, y: number) => baseWalkable(m, x, y) && !solid(x, y);
  const dist = bfs(m, { x: tx, y: ty }, pass);
  let x = Math.floor(d.w.hero.x), y = Math.floor(d.w.hero.y);
  if (dist[y * m.w + x] < 0) {
    d.w.hero.x = tx + 0.5;
    d.w.hero.y = ty + 0.5;
    d.path = [];
    return;
  }
  const path: { x: number; y: number }[] = [];
  while (dist[y * m.w + x] > 0) {
    const here = dist[y * m.w + x];
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
      if (dist[ny * m.w + nx] === here - 1) {
        x = nx; y = ny; moved = true;
        break;
      }
    }
    if (!moved) break;
    path.push({ x: x + 0.5, y: y + 0.5 });
  }
  d.path = smooth(path);
  // Long walks go faster so they never take more than about two and a half seconds.
  d.speed = Math.max(5, d.path.length / 2.5);
  d.panned = false;
}

/** Drop the inner corners of staircase steps so the hero walks diagonals. */
function smooth(path: { x: number; y: number }[]) {
  if (path.length < 3) return path;
  const out = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const a = out[out.length - 1], c = path[i + 1];
    if (Math.abs(a.x - c.x) === 1 && Math.abs(a.y - c.y) === 1) continue;
    out.push(path[i]);
  }
  out.push(path[path.length - 1]);
  return out;
}

function start(d: Dio) {
  d.running = true;
  d.last = performance.now();
  const frame = (now: number) => {
    if (!d.el.isConnected) {
      d.running = false;
      return;
    }
    const dt = Math.min(0.05, (now - d.last) / 1000);
    d.last = now;
    step(d, dt);
    draw(d, dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function step(d: Dio, dt: number) {
  const a = d.w.hero;
  let left = d.speed * dt;
  let moving = false;
  while (left > 0 && d.path.length) {
    const t = d.path[0];
    const dx = t.x - a.x, dy = t.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.001) a.dir = dirOf(dx, dy, a.dir);
    if (len <= left) {
      a.x = t.x; a.y = t.y;
      left -= len;
      d.path.shift();
    } else {
      a.x += (dx / len) * left;
      a.y += (dy / len) * left;
      left = 0;
    }
    moving = true;
  }
  const anim = moving ? "walk" : "idle";
  if (a.anim !== anim) {
    a.anim = anim;
    a.animT = 0;
    if (!moving) a.dir = "se";
  }
  a.animT += dt;
  // camera eases after the hero unless the player panned away
  if (!d.panned || moving) {
    const k = Math.min(1, dt * 6);
    // whole island in view: hold it centred; zoomed in: stay with the hero
    const target = d.zoom > fitZoom(d) * 1.05 ? { x: a.x, y: a.y } : center(d);
    d.cam.x += (target.x - d.cam.x) * k;
    d.cam.y += (target.y - d.cam.y) * k;
  }
}

function center(d: Dio) {
  const b = bounds(d);
  // iso px back to tiles; a little lower so the wall tops at the back fit
  const a = (b.u0 + b.u1) / 2 / 32, c = ((b.v0 + b.v1) / 2 - 20) / 16;
  return { x: (a + c) / 2, y: (c - a) / 2 };
}

/** Zoom steps where the art stays pixel crisp (whole device pixels per sheet pixel). */
function zoomSteps(d: Dio): number[] {
  const dpr = d.r.cam.dpr;
  return [0.5, 0.75, 1, 1.5].map((z) => Math.round(z * dpr * 4) / 4 / dpr);
}

/** Zoom that shows the whole island. */
function fitZoom(d: Dio) {
  const cam = d.r.cam;
  const b = bounds(d);
  return Math.min(cam.w / (b.u1 - b.u0 + 64), cam.h / (b.v1 - b.v0 + 120));
}

/** Screen box of all land tiles at zoom 1 (iso px). */
function bounds(d: Dio) {
  const m = d.w.map;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (m.ground[y * m.w + x] === "void") continue;
    u0 = Math.min(u0, (x - y - 1) * 32); u1 = Math.max(u1, (x - y + 1) * 32);
    v0 = Math.min(v0, (x + y) * 16); v1 = Math.max(v1, (x + y + 2) * 16);
  }
  return { u0, u1, v0, v1 };
}

function draw(d: Dio, dt: number) {
  const r = d.r;
  const cw = d.canvas.clientWidth, ch = d.canvas.clientHeight;
  if (cw && (cw !== r.cam.w || ch !== r.cam.h)) {
    r.resize();
    d.zoom = 0;
  }
  if (!d.zoom) {
    const steps = zoomSteps(d);
    d.zoom = Math.max(steps[0], fitZoom(d));
  }
  r.cam.zoom = d.zoom;
  r.follow = d.cam;
  r.draw(d.w, dt);
  markers(d);
}

function stateOf(d: Dio, m: MissionDef) {
  return { done: missionDone(d.p, m.id, d.diff), open: missionUnlocked(d.p, m.id, d.diff), sel: m.id === d.selected };
}

/** Flags at the stations: green when won, red when open, grey and fogged when locked. */
function markers(d: Dio) {
  const ctx = d.r.ctx, cam = d.r.cam;
  ctx.save();
  ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
  const z = cam.zoom;
  const t = performance.now() / 1000;
  d.missions.forEach((m, i) => {
    const [x, y] = d.stations[i];
    const st = stateOf(d, m);
    const sx = Math.round(cam.sx(x + 0.5, y + 0.5)), sy = Math.round(cam.sy(x + 0.5, y + 0.5));
    // glow ring on the ground under the chosen and the next open station
    if (st.sel || (st.open && !st.done)) {
      const g = pixelArt(`stationglow_${st.sel ? "sel" : "open"}`);
      ctx.globalAlpha = st.sel ? 0.55 + Math.sin(t * 4) * 0.2 : 0.35;
      if (g) drawSprite(ctx, g, sx, sy, z);
      ctx.globalAlpha = 1;
    }
    const fl = sprite(st.done ? "flag_up" : "flag_down");
    if (fl) {
      if (!st.open) ctx.filter = "grayscale(1) brightness(.7)";
      drawSprite(ctx, fl, sx + 30 * z, sy - 4 * z, z * 1.3);
      ctx.filter = "none";
    }
    plaque(ctx, sx + 54 * z, sy - 76 * z, m.secret ? "?" : m.boss ? "skull" : String(i + 1), st, z);
    if (st.sel || d.hover === i) nameTag(ctx, sx, sy + 26 * z, tr(m.name), cam.w, !st.open);
  });
  ctx.restore();
}

/** Number plate in HerpDerp wood (pixel sprite per state), sans digits or the boss skull. */
function plaque(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, st: { done: boolean; open: boolean; sel: boolean }, z: number) {
  const s = Math.max(18, Math.round(22 * z));
  const bx = Math.round(x - s / 2), by = Math.round(y - s / 2);
  const plate = worldArt(`plaque_${!st.open ? "locked" : st.done ? "done" : st.sel ? "sel" : "open"}`);
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false; // pixel art stays crisp when scaled
  // the plate sprite is 26 art px with a 1 px ink rim around a 24 px face
  if (plate) ctx.drawImage(plate.sheet, plate.sx, plate.sy, plate.w, plate.h, bx - 2, by - 2, s + 4, s + 4);
  const skull = label === "skull" ? worldArt("st_skull") : null;
  if (skull) {
    const k = (s * 0.8) / skull.h;
    ctx.drawImage(skull.sheet, skull.sx, skull.sy, skull.w, skull.h, Math.round(bx + (s - skull.w * k) / 2), Math.round(by + (s - skull.h * k) / 2), skull.w * k, skull.h * k);
  }
  ctx.imageSmoothingEnabled = smooth;
  if (skull) return;
  ctx.font = `700 ${Math.round((Math.round(s * 0.95)) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = st.sel && st.open && !st.done ? "#140c06" : "#f6e7bf";
  ctx.fillText(label === "skull" ? "" : label, bx + s / 2, by + s / 2 + 1);
}

function nameTag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, maxW: number, locked = false) {
  ctx.font = `700 16px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  const lock = locked ? worldArt("mark_lock") : null;
  const lw = lock ? 18 : 0;
  const w = Math.ceil(ctx.measureText(text).width) + 20 + lw;
  const bx = Math.round(Math.max(4, Math.min(maxW - w - 4, x - w / 2))), by = Math.round(y);
  // Board sprite (nametag of world-sprites.py): two 6 px caps and a 4 px middle stretched to fit.
  const tag = pixelArt("nametag");
  if (tag) {
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    const sc = tag.ss;
    const cap = 6 * sc;
    const mid = tag.w - 2 * cap;
    const x0 = bx - 2;
    const wt = w + 4;
    ctx.drawImage(tag.sheet, 0, 0, cap, tag.h, x0, by - 2, 6, 28);
    ctx.drawImage(tag.sheet, cap, 0, mid, tag.h, x0 + 6, by - 2, wt - 12, 28);
    ctx.drawImage(tag.sheet, tag.w - cap, 0, cap, tag.h, x0 + wt - 6, by - 2, 6, 28);
    ctx.imageSmoothingEnabled = smooth;
  }
  if (lock) ctx.drawImage(lock.sheet, lock.sx, lock.sy, lock.w, lock.h, bx + 8, by + 4, 13, 17);
  ctx.fillStyle = "#f6e7bf";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + 10 + lw, by + 13);
}

function stationAt(d: Dio, px: number, py: number): number {
  const cam = d.r.cam;
  let best = -1, bd = 40 * Math.max(0.6, cam.zoom);
  d.stations.forEach(([x, y], i) => {
    const sx = cam.sx(x + 0.5, y + 0.5), sy = cam.sy(x + 0.5, y + 0.5) - 24 * cam.zoom;
    const dd = Math.hypot(px - sx, py - sy);
    if (dd < bd) { bd = dd; best = i; }
  });
  return best;
}

function hookInput(d: Dio) {
  const c = d.canvas;
  const pos = (e: MouseEvent) => {
    const r = c.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  let drag: { x: number; y: number; cx: number; cy: number; moved: number } | null = null;
  c.addEventListener("pointerdown", (e) => {
    const q = pos(e);
    drag = { x: q.x, y: q.y, cx: d.cam.x, cy: d.cam.y, moved: 0 };
  });
  c.addEventListener("pointermove", (e) => {
    const q = pos(e);
    if (drag && e.buttons) {
      drag.moved = Math.max(drag.moved, Math.hypot(q.x - drag.x, q.y - drag.y));
      if (drag.moved > 5) {
        // screen offset back to world units (iso 64x32 per tile)
        const z = d.r.cam.zoom;
        const a = -(q.x - drag.x) / z / 32, b = -(q.y - drag.y) / z / 16;
        d.cam.x = drag.cx + (a + b) / 2;
        d.cam.y = drag.cy + (b - a) / 2;
        d.panned = true;
      }
    }
    d.hover = stationAt(d, q.x, q.y);
    const m = d.missions[d.hover];
    c.style.cursor = m && missionUnlocked(d.p, m.id, d.diff) ? "pointer" : drag ? "grabbing" : "grab";
  });
  c.addEventListener("pointerleave", () => { d.hover = -1; });
  c.addEventListener("pointerup", (e) => {
    const q = pos(e);
    const wasDrag = drag && drag.moved > 5;
    drag = null;
    if (wasDrag) return;
    const i = stationAt(d, q.x, q.y);
    const m = d.missions[i];
    if (m && missionUnlocked(d.p, m.id, d.diff)) d.onPick(m);
  });
  c.addEventListener("wheel", (e) => {
    e.preventDefault();
    const steps = zoomSteps(d);
    const lo = Math.min(steps[0], fitZoom(d));
    const all = [...new Set([lo, ...steps.filter((s) => s > lo)])].sort((a, b) => a - b);
    let i = all.findIndex((s) => s >= d.zoom - 1e-6);
    if (i < 0) i = all.length - 1;
    i = Math.max(0, Math.min(all.length - 1, i + (e.deltaY > 0 ? -1 : 1)));
    d.zoom = all[i];
  }, { passive: false });
}
