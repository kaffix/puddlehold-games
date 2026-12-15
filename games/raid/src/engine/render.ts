// Canvas renderer: baked ground, depth-sorted walls, props and figures, effects, numbers.

import { Camera, isoX, isoY } from "./iso";
import { pickDpr } from "./dpr";
import { withFx, type Fx } from "./tint";
import { drawCrisp } from "./crisp";
import { layoutProps, type LayoutItem, type Placement } from "./layout";
import { enemyUnder, spriteBox, type HitBox } from "./hitbox";
import { drawSprite, frames, hasSprite, sprite, type Sprite } from "./assets";
import type { Ground, WallKind } from "./map";
import type { AttackFx, HeroSlot, Swing, World } from "./world";
import { drawFxFrame, drawUpFx, fxStrip, type UpFx } from "./strikefx";
import { combatPose, hasCombatPoses, poseForAngle } from "./combatpose";
import { FIST_COLOR, drawFist, drawWeapon, rangedArtOf, rangedSprite, weaponSprite, type RangedSprite } from "./weapons";
import type { Actor, MapObj } from "./entities";
import { GEAR_FISTS } from "./gearfists";
import { weaponKind, type WeaponKind } from "../game/content/movesets";
import { newMotion, showsWalk, stepMotion, type Motion } from "./motion";
import { blank, wallHeight, stoneTile, texWallTile, hdRockTile, hdCrate, palisadeTile, texQuad, wall2Tile, w2Half, NB_BACK, NB_RIGHT, NB_FRONT, NB_LEFT } from "./props";
import { ITEMS, RARITY_COLORS } from "../game/content/items";
import { ITEM_ICONS, type WeaponLook } from "../game/stats";
import { itemIconImage } from "./icons";
import { msg, tr } from "../i18n";
import { AFFIXES } from "../game/content/enemies";
import { DECOR_THEMES, decorProp } from "./decor";
import { pixelArt } from "./pixelart";
import { crestSprite } from "./crest";
import { crestOf } from "../game/chronicle";
import { ENGINE_CD } from "./extras";
import { VILLAGE_SHRINE } from "./story";
import { blockTile, exitArt, gateArt, gateBlockTile, hasThemeArt, texArt, themeArt, themeRocks, towerTex, turretArt, wall2Facade, wall2Tex, wallTex, worldArt } from "./worldart";
import { THUNDER_FX, hasMod, stormAt, traceBeams } from "./mechanics";
import { drawScorch, drawStrike, flashAt, pixelSize, strikeSeed } from "./thunderfx";

// Gatehouse towers beside desert gates rise this far above the wall line (world px).
const TOWER_RISE = 22;
type BigGate = { gates: World["objects"][number][]; axis: "x" | "y" };
const TEX: Record<Ground, string | null> = {
  grass: "tex_grass",
  lush: "tex_lush",
  dirt: "tex_dirt",
  mud: "tex_mud",
  cobble: "tex_cobble",
  darkstone: "tex_darkstone",
  sand: "tex_sand",
  hay: "tex_hay",
  water: "tex_water",
  planks: null,
  void: null,
  quicksand: "tex_sand",
  lava: null,
  rail: "tex_dirt",
};

// Higher wins at a border: it bleeds over its neighbour.
const GROUND_TEX = ["planks", "lava", "quicksand", "rail_straight", "rail_curve", "rail_cross"];

/**
 * Which painted rail piece a rail tile takes and how many quarter turns clockwise: the straight
 * piece runs along x, the curve joins -x and +y, the crossing covers three or four ways.
 */
function railPiece(x: number, y: number, rail: (x: number, y: number) => boolean): { key: string; turns: number } {
  const has = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => rail(x + dx, y + dy)); // E S W N, clockwise
  const n = has.filter(Boolean).length;
  if (n >= 3) return { key: "rail_cross", turns: 0 };
  if (n === 2 && has[0] !== has[2]) {
    // Curve: the base piece joins W (2) and S (1); turn it until it matches.
    for (let k = 0; k < 4; k++) if (has[(2 + k) % 4] && has[(1 + k) % 4]) return { key: "rail_curve", turns: k };
  }
  return { key: "rail_straight", turns: has[1] || has[3] ? (has[0] || has[2] ? 0 : 1) : 0 };
}

const PRIORITY: Record<Ground, number> = { void: 0, water: 0, darkstone: 1, cobble: 2, sand: 3, dirt: 4, mud: 5, hay: 6, planks: 0, grass: 7, lush: 8, quicksand: 0, lava: 0, rail: 4 };

/** Death (HerpDerp v6, as in Siege): fall over in DIE_FALL s, lie, fade out from 0.9 s to 1.8 s. */
export const DIE_FALL = 0.4;
/** Length of the hit pose in seconds. */
export const HIT_POSE = 0.25;
export const DIE_GONE = 1.8;
export const corpseAlpha = (deadT: number) => Math.max(0, Math.min(1, 2 * (1 - deadT / DIE_GONE)));

// Draw scale per prop sprite (as in drawObject) and the prop of each map object, for the layout check.
/** Travel catapult timing (s): arm swing, hero leaves at release, flight off screen, drop in. */
const CATA_SHOT = 0.5;
const CATA_ARM = 0.3;
const CATA_FLY = 0.6;
const CATA_DROP = 0.5;
/** Time from the shot until the heroes are out of sight and the trip may happen. */
export const CATA_TRAVEL = CATA_ARM + CATA_FLY;

const DRAW_SCALE: Record<string, number> = {
  oak: 0.85, pine: 0.85, bush: 0.9, bush2: 0.9, rock: 0.9, boulder: 0.9, chest: 1.35, crate: 0.95, barrels: 0.8, hay: 0.8,
  fence: 1, brazier: 1.5, well: 0.9, camp_tent: 0.8, statue: 0.8, lever_off: 1.6, flag_up: 1.9,
  stall: 0.85, sacks: 0.8, woodpile: 0.85,
};
/** Height in iso px at which a carried crate sits above the hero's head. */
const CARRY_Z = 57;
const PROP_OF: Record<string, string> = { C: "chest", c: "crate", b: "barrels", h: "hay", f: "fence", x: "brazier", u: "well", v: "camp_tent", n: "statue", L: "lever_off" };

const VIEW: Record<string, { view: string; mirror: boolean }> = {
  s: { view: "s", mirror: false },
  se: { view: "se", mirror: false },
  e: { view: "", mirror: false },
  ne: { view: "ne", mirror: false },
  n: { view: "n", mirror: false },
  sw: { view: "se", mirror: true },
  w: { view: "", mirror: true },
  nw: { view: "ne", mirror: true },
};

interface GroundChunk {
  c: HTMLCanvasElement | null;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Frame the piece was last on or near the screen. */
  used: number;
}

/** Ground larger than this (pixels, about 100 MB) streams instead of baking at once. */
export const STREAM_PIXELS = 24_000_000;
const STREAM_CHUNK = 1024;
/** Painted pieces kept while streaming: 24 x 4 MB. */
export const STREAM_KEEP = 24;

export class Renderer {
  readonly cam = new Camera();
  readonly ctx: CanvasRenderingContext2D;
  private ground: GroundChunk[] | null = null;
  /** Big maps paint their ground piece by piece around the camera and forget far pieces. */
  private groundStream = false;
  private groundMap: World["map"] | null = null;
  private groundFrame = 0;
  private groundWaits = false;
  private groundOx = 0;
  private groundOy = 0;
  private groundFor: World | null = null;
  private groundStamp = -1;
  private light: HTMLCanvasElement | null = null;
  time = 0;
  bg = "#1b1410";
  /** Camera target instead of the hero (map table: free panning). */
  follow: { x: number; y: number } | null = null;
  /** Fade walls and trees in front of the hero (off on the map table). */
  fadeFront = true;
  /** Per-figure frame timing (see motion.ts), kept here so the simulation stays untouched. */
  private motion = new WeakMap<Actor, Motion>();
  /** Enemy figures drawn last frame, for picking targets with the mouse. */
  private enemyBoxes: HitBox[] = [];
  /** Hit pose timers per figure (renderer only, like motion). */
  private hits = new WeakMap<Actor, { hp: number; t: number; cd: number }>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = pickDpr(window.devicePixelRatio || 1, w, h);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.cam.dpr = dpr;
    this.cam.w = w;
    this.cam.h = h;
    // Aim for about 22 tiles across, clamped so phones still see enough, then take the nearest
    // zoom step where a world px covers 1 or 2 whole device px (HerpDerp v6, revision 11.11.2026):
    // the ground and the sheets (2 px per world px) then land on the device grid, no odd scales.
    const want = Math.max(0.7, Math.min(2, w / (22 * 64)));
    const steps = this.cam.steps().filter((z) => z * dpr > 0.99);
    this.cam.zoom = steps.reduce((a, b) => (Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a));
  }

  // ---------- ground ----------

  private bakeGround(w: World) {
    const m = w.map;
    const pad = 64;
    const cw = (m.w + m.h) * 32 + pad * 2;
    const ch = (m.w + m.h) * 16 + pad * 2;
    this.groundOx = m.h * 32 + pad;
    this.groundOy = pad;
    this.groundMap = m;
    // Mission maps bake all at once (about 60 MB). Larger ones (the open land) would need
    // hundreds of MB, so they paint smaller pieces only where the camera looks.
    this.groundStream = cw * ch > STREAM_PIXELS;
    // Big maps are baked in chunks: browsers refuse or drop very large canvases.
    const CH = this.groundStream ? STREAM_CHUNK : 2048;
    const chunks: GroundChunk[] = [];
    for (let cy = 0; cy < ch; cy += CH) {
      for (let cx = 0; cx < cw; cx += CH) {
        const g: GroundChunk = { c: null, x: cx, y: cy, w: Math.min(CH, cw - cx), h: Math.min(CH, ch - cy), used: 0 };
        if (!this.groundStream) this.paintChunk(g);
        chunks.push(g);
      }
    }
    this.ground = chunks;
  }

  /** Ground pieces painted so far (tests, measurements). */
  groundPaints = 0;

  private paintChunk(g: GroundChunk) {
    this.groundPaints++;
    const m = this.groundMap!;
    const c = document.createElement("canvas");
    c.width = g.w;
    c.height = g.h;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(0.5, 0.25, -0.5, 0.25, this.groundOx - g.x, this.groundOy - g.y);
    this.paintGround(ctx, m, g.x, g.y, c.width, c.height);
    g.c = c;
  }

  /** Lets the browser take back the pieces that were not needed for the longest time. */
  private forgetGround() {
    const painted = this.ground!.filter((g) => g.c);
    if (painted.length <= STREAM_KEEP) return;
    painted.sort((a, b) => a.used - b.used);
    for (const g of painted.slice(0, painted.length - STREAM_KEEP)) {
      if (g.used === this.groundFrame) break;
      g.c!.width = g.c!.height = 0;
      g.c = null;
    }
  }

  /** Number of ground pieces currently painted (tests, memory checks). */
  get groundPainted(): number {
    return this.ground?.filter((g) => g.c).length ?? 0;
  }

  private paintGround(ctx: CanvasRenderingContext2D, m: World["map"], cx: number, cy: number, cw: number, ch: number) {
    // Only tiles whose diamond touches this chunk.
    const ox = this.groundOx - cx;
    const oy = this.groundOy - cy;
    const vis = (x: number, y: number) => {
      const sx = (x - y) * 32 + ox;
      const sy = (x + y) * 16 + oy;
      return sx > -96 && sx < cw + 96 && sy > -64 && sy < ch + 64;
    };
    const patterns = new Map<string, CanvasPattern | null>();
    const pat = (key: string) => {
      if (!patterns.has(key)) {
        const s = sprite(key);
        let p: CanvasPattern | null = null;
        if (s) {
          const t = document.createElement("canvas");
          t.width = s.w;
          t.height = s.h;
          t.getContext("2d")!.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, 0, 0, s.w, s.h);
          p = ctx.createPattern(t, "repeat");
        }
        patterns.set(key, p);
      }
      return patterns.get(key)!;
    };
    const g = (x: number, y: number): Ground => (x < 0 || y < 0 || x >= m.w || y >= m.h ? "void" : m.ground[y * m.w + x]);

    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        if (!vis(x, y)) continue;
        const gr = g(x, y);
        if (gr === "void") continue;
        if (gr === "planks" || gr === "lava" || gr === "quicksand" || gr === "rail") {
          // Painted ground tiles (art/gpt-raid/decor).
          const img = texArt(gr === "rail" ? railPiece(x, y, (xx, yy) => g(xx, yy) === "rail").key : gr);
          if (img) {
            if (gr === "rail") {
              const k = railPiece(x, y, (xx, yy) => g(xx, yy) === "rail").turns;
              ctx.save();
              ctx.translate(x * 64 + 32, y * 64 + 32);
              ctx.rotate((k * Math.PI) / 2);
              ctx.drawImage(img, -32.5, -32.5, 65, 65);
              ctx.restore();
            } else ctx.drawImage(img, x * 64 - 0.5, y * 64 - 0.5, 65, 65);
            continue;
          }
          this.groundWaits = true;
        }
        // Painted ground that has not loaded yet stays empty; the ground is baked again once it has.
        if (gr === "planks" || gr === "lava" || gr === "quicksand" || gr === "rail") continue;
        const tex = TEX[gr];
        ctx.fillStyle = (tex && pat(tex)) || "#555";
        ctx.fillRect(x * 64 - 0.5, y * 64 - 0.5, 65, 65);
      }
    }
    // Soft borders: the higher-priority neighbour bleeds over in fading strips.
    const DIRS: [number, number, string][] = [[0, -1, "n"], [1, 0, "e"], [0, 1, "s"], [-1, 0, "w"]];
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        if (!vis(x, y)) continue;
        const gr = g(x, y);
        if (gr === "void" || gr === "planks" || gr === "lava" || gr === "quicksand" || gr === "rail") continue;
        if (gr === "water") {
          for (const [dx, dy, d] of DIRS) {
            const n = g(x + dx, y + dy);
            if (n !== "water" && n !== "void" && n !== "planks") {
              const s = sprite(`tex_edge_water_${d}`);
              if (s) ctx.drawImage(s.sheet, s.sx, s.sy, s.w, s.h, x * 64, y * 64, 64, 64);
              break;
            }
          }
          continue;
        }
        for (const [dx, dy] of DIRS) {
          const n = g(x + dx, y + dy);
          if (n === "void" || n === "water" || n === "planks" || n === "lava" || n === "quicksand" || n === "rail" || PRIORITY[n] <= PRIORITY[gr]) continue;
          const tex = TEX[n];
          const p = tex && pat(tex);
          if (!p) continue;
          ctx.fillStyle = p;
          const steps = [0.55, 0.35, 0.2, 0.08];
          steps.forEach((a, i) => {
            ctx.globalAlpha = a;
            const t = 6;
            const wob = ((x * 7 + y * 13 + i * 5) % 5) - 2;
            if (dx === 1) ctx.fillRect(x * 64 + 64 - (i + 1) * t + wob, y * 64, t, 64);
            if (dx === -1) ctx.fillRect(x * 64 + i * t + wob, y * 64, t, 64);
            if (dy === 1) ctx.fillRect(x * 64, y * 64 + 64 - (i + 1) * t + wob, 64, t);
            if (dy === -1) ctx.fillRect(x * 64, y * 64 + i * t + wob, 64, t);
          });
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // ---------- frame ----------

  draw(w: World, dt: number) {
    this.time += dt;
    this.enemyBoxes = [];
    const cam = this.cam;
    const ctx = this.ctx;
    for (const a of [...w.actors, ...(w.story?.npcs ?? [])]) {
      let m = this.motion.get(a);
      if (!m) this.motion.set(a, (m = newMotion(a)));
      stepMotion(m, a, dt, frames(`${a.sprite}_walk`));
      // Hit pose (HerpDerp v6, as in Siege): a drop in health plays the sheet's hit frames for
      // 0.25 s, at most once per 0.8 s so a swarmed figure keeps moving. Read from health, so it
      // works the same for co-op guests.
      let hr = this.hits.get(a);
      if (!hr) this.hits.set(a, (hr = { hp: a.hp, t: 0, cd: 0 }));
      hr.t = Math.max(0, hr.t - dt);
      hr.cd = Math.max(0, hr.cd - dt);
      if (!a.dead && a.hp < hr.hp - 0.5 && hr.cd <= 0) {
        hr.t = HIT_POSE;
        hr.cd = 0.8;
      }
      hr.hp = a.hp;
    }
    // A number, not a string: this runs every frame.
    const stamp = w.wallVer * 2 + (w.drained ? 1 : 0);
    // Bake again once the painted ground textures (planks, lava, quicksand, rails) have loaded.
    if (this.groundWaits && GROUND_TEX.every((k) => texArt(k))) {
      this.groundWaits = false;
      this.groundFor = null;
    }
    if (this.groundFor !== w || this.groundStamp !== stamp) {
      this.bakeGround(w);
      this.groundFor = w;
      this.groundStamp = stamp;
    }
    // Camera stays locked on the hero; a lead towards the mouse made the view drift.
    const h = this.follow ?? w.hero;
    cam.x = h.x;
    cam.y = h.y;
    if (w.shakeAmount > 0) {
      cam.shake = Math.max(cam.shake, w.shakeAmount);
      w.shakeAmount = 0;
    }
    cam.update(dt);
    // Dodge roll: leave fading after-images of the hero.
    for (const g of this.ghosts) g.life -= dt;
    for (const b of this.bowSnaps) b.t -= dt;
    this.bowSnaps = this.bowSnaps.filter((b) => b.t > 0);
    this.ghosts = this.ghosts.filter((g) => g.life > 0);
    for (const sl of w.slots) {
      if (sl.dodgeT > 0 && !sl.actor.dead && (this.ghostAcc += dt) > 0.035) {
        this.ghostAcc = 0;
        const { key, mirror } = this.frameKey(sl.actor);
        this.ghosts.push({ x: sl.actor.x, y: sl.actor.y, key, mirror, scale: sl.actor.scale * 0.92, life: 0.22 });
      }
    }

    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    // At 2 device px per world px the ground doubles and the sheets land 1:1: hard pixels. At 1
    // the sheets shrink 2:1 and want the averaging filter (figures go through crisp.ts anyway).
    ctx.imageSmoothingEnabled = cam.zoom * cam.dpr < 1.5;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, cam.w, cam.h);

    // Ground.
    if (this.ground) {
      const gx = cam.sx(0, 0) - this.groundOx * cam.zoom;
      const gy = cam.sy(0, 0) - this.groundOy * cam.zoom;
      const frame = ++this.groundFrame;
      // Streaming: pieces just outside the screen are painted ahead, one per frame.
      const ahead = STREAM_CHUNK * cam.zoom * 0.75;
      let prefetched = false;
      for (const g of this.ground) {
        const x = gx + g.x * cam.zoom;
        const y = gy + g.y * cam.zoom;
        const gw = g.w * cam.zoom;
        const gh = g.h * cam.zoom;
        if (x > cam.w || y > cam.h || x + gw < 0 || y + gh < 0) {
          if (this.groundStream && !g.c && !prefetched && x < cam.w + ahead && y < cam.h + ahead && x + gw > -ahead && y + gh > -ahead) {
            this.paintChunk(g);
            g.used = frame;
            prefetched = true;
          } else if (g.c && this.groundStream && x < cam.w + ahead && y < cam.h + ahead && x + gw > -ahead && y + gh > -ahead) g.used = frame;
          continue;
        }
        if (!g.c) this.paintChunk(g);
        g.used = frame;
        const gc = g.c!;
        // Crop to the viewport: software canvases pay for the whole source otherwise.
        const z = cam.zoom;
        const sx = Math.max(0, Math.floor(-x / z));
        const sy = Math.max(0, Math.floor(-y / z));
        const sw = Math.min(gc.width, Math.ceil((cam.w - x) / z) + 1) - sx;
        const sh = Math.min(gc.height, Math.ceil((cam.h - y) / z) + 1) - sy;
        if (sw <= 0 || sh <= 0) continue;
        ctx.drawImage(gc, sx, sy, sw, sh, x + sx * z, y + sy * z, sw * z, sh * z);
      }
      if (this.groundStream) this.forgetGround();
    }

    const vis = cam.visible(5);
    const inView = (x: number, y: number) => x >= vis.x0 && x <= vis.x1 && y >= vis.y0 && y <= vis.y1;
    this.waterSparkles(w);

    // Flat things on the ground.
    for (const z of w.zones) this.drawZone(z.x, z.y, z.r, z.el, z.t < z.delay ? 0.25 : 0.4);
    for (const t of w.telegraphs) this.drawTelegraph(t);
    for (const o of w.objects) {
      if (!inView(o.x, o.y)) continue;
      if (o.ch === "_") this.tileArt(o.state === 1 ? "plate_down" : "plate_up", o.x, o.y);
      if ((o.ch === "^" || o.ch === "*") && o.state !== 9) this.tileArt(`${o.ch === "^" ? "spikes" : "fire"}_${o.hp === 2 ? "on" : "off"}`, o.x, o.y);
    }
    for (const tr of w.traps) this.spriteAt("fx_nettleField_2", tr.x, tr.y, 0.6, 0.7);
    this.drawBeams(w);
    for (const f of w.fx) {
      if (f.ground) this.drawFx(f);
      else if (f.key === THUNDER_FX && inView(f.x, f.y)) drawScorch(this.ctx, this.cam.sx(f.x, f.y), this.cam.sy(f.x, f.y), pixelSize(this.cam.zoom), f.t, strikeSeed(f.x, f.y));
    }

    // Depth-sorted scene.
    const items: { d: number; fn: () => void }[] = [];
    const m = w.map;
    const x0 = Math.max(0, Math.floor(vis.x0));
    const x1 = Math.min(m.w - 1, Math.ceil(vis.x1));
    const y0 = Math.max(0, Math.floor(vis.y0));
    const y1 = Math.min(m.h - 1, Math.ceil(vis.y1));
    const heroD = h.x + h.y;
    const hsx = cam.sx(h.x, h.y);
    const dark = w.map.def.theme === "dungeon";
    const exits = this.exitsOf(w);
    const keepers = this.keepersOf(w);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const kind = m.wall[y * m.w + x];
        if (!kind) {
          // An open gateway over a passage in a wall row (see wall2Spans).
          const e = this.wall2Spans(w).get(y * m.w + x);
          if (e && !w.objAt(x, y)) items.push({ d: x + y + 1, fn: () => this.wall2Gate(w, x, y) });
          continue;
        }
        // A breakable wall is drawn by its object (cracked rock sprite) once the atlas has it.
        if (kind === "cracked" && hasSprite("rock_cracked")) continue;
        const d = x + y + 1;
        const big = this.bigGateAt(w, x, y);
        if (big === "rear") continue;
        if (big) {
          items.push({ d, fn: () => this.drawBigGate(w, big) });
          continue;
        }
        // Cut away walls in front of the hero so the hero stays visible.
        const near = this.fadeFront && d > heroD && d < heroD + 4 && Math.abs(cam.sx(x + 0.5, y + 0.5) - hsx) < 90 * cam.zoom;
        const maybeExit = coversExit(keepers, x, y, 5);
        items.push({
          d,
          fn: () => {
            const b = this.wallTile(m, kind, x, y, dark, w.map.def.theme, w);
            // Fade a wall only where its drawn pixels really overlap the portal arch, a lever
            // or another thing the player has to find.
            const exit = maybeExit && keepers.some((e) => this.propOverKeeper(b, x, y, e));
            this.blitProp(b, x, y, near || exit ? 0.35 : 1);
            this.wall2Slice(w, x, y, near || exit ? 0.35 : 1);
            if ((kind === "sandstone" || kind === "plaster" || kind === "stone") && !this.paintedWall(kind, w) && this.gateFlank(w, x, y)) this.raiseTower(w, kind, x, y, near || exit ? 0.35 : 1);
          },
        });
      }
    }
    for (const o of w.objects) {
      if (!inView(o.x, o.y) || o.ch === "_" || o.ch === "^" || o.ch === "*" || o.ch === "S") continue;
      if ((o.ch === "c" || o.ch === "b" || o.ch === "I" || o.ch === "$" || o.ch === "M" || o.ch === "o") && o.state === 9) continue;
      if (o.ch === "F") continue;
      if (o.ch === "K" && o.state === 1) {
        // Carried crate: above the carrier's head, drawn just after the hero.
        const a = w.actors.find((x) => x.id === o.hp);
        if (a && !a.dead) items.push({ d: a.x + a.y + 0.06, fn: () => this.drawCarried(a) });
        continue;
      }
      const fade = o.ch !== "E" && coversExit(exits, o.x, o.y, 3);
      items.push({
        d: o.x + o.y + (o.ch === "D" || o.ch === "A" ? 1 : 0.6),
        fn: fade
          ? () => {
              this.ctx.globalAlpha = 0.4;
              this.drawObject(w, o, heroD);
              this.ctx.globalAlpha = 1;
            }
          : () => this.drawObject(w, o, heroD),
      });
    }
    const wl = w.mech?.well;
    if (wl && inView(wl.x, wl.y)) items.push({ d: wl.x + wl.y + 0.6, fn: () => this.drawWell(w, wl) });
    // Festival props (painted decor or atlas props, HerpDerp only).
    for (const dc of w.extra?.deco ?? []) if (inView(dc.x, dc.y)) items.push({ d: dc.x + dc.y + 0.6, fn: () => this.drawDeco(dc) });
    for (const t of w.totems) items.push({ d: t.x + t.y, fn: () => (t.kind === "turret" ? this.drawTurret(t, w.map.def.theme) : this.spriteAt(t.kind === "heal" ? "well" : t.kind === "taunt" ? "statue" : "pillar", t.x, t.y, 0.7)) });
    for (const p of w.pickups) if (inView(p.x, p.y)) items.push({ d: p.x + p.y, fn: () => this.drawPickup(p) });
    for (const a of w.actors) if (inView(a.x, a.y)) items.push({ d: a.x + a.y + (a.dead ? -0.3 : 0), fn: () => this.drawActor(w, a) });
    for (const a of w.story?.npcs ?? []) if (inView(a.x, a.y)) items.push({ d: a.x + a.y, fn: () => this.drawActor(w, a) });
    for (const p of w.projectiles) if (inView(p.x, p.y)) items.push({ d: p.x + p.y + 0.2, fn: () => this.drawProjectile(p) });
    for (const f of w.fx) if (!f.ground && f.key !== THUNDER_FX) items.push({ d: f.x + f.y + 0.5, fn: () => this.drawFx(f) });
    for (const sl of w.slots) {
      const a = sl.actor;
      const fx = sl.attackFx;
      if (fx && !a.dead) items.push({ d: a.x + a.y + 0.4, fn: () => this.drawSwoosh(fx, a) });
      // Bow: drawn while charging, and a short string snap after the release.
      const prev = this.lastCharge.get(sl) ?? 0;
      this.lastCharge.set(sl, sl.charge);
      if (prev > 0 && sl.charge === 0 && !a.dead) this.bowSnaps.push({ slot: sl, t: 0.22, aim: { ...sl.lastAim }, charge: prev });
      // Short bows and crossbows fire on hold: show the bow for each shot.
      const prevCd = this.lastShootCd.get(sl) ?? 0;
      this.lastShootCd.set(sl, sl.shootCd);
      if (sl.shootCd > prevCd + 0.05 && prev === 0 && !a.dead) this.bowSnaps.push({ slot: sl, t: 0.22, aim: { ...sl.lastAim }, charge: 0.7 });
      if (sl.charge > 0 && !a.dead) {
        const aim = sl.lastAim;
        // In front of the hero when aiming towards the camera, behind when aiming away.
        const front = aim.x + aim.y > -0.2;
        items.push({ d: a.x + a.y - 0.05, fn: () => this.drawChargeGround(a, sl.charge, aim) });
        items.push({ d: a.x + a.y + (front ? 0.05 : -0.04), fn: () => this.drawBow(a, sl.charge, aim, bowColor(sl.stats.ranged.def), 0, 0, sl.stats.rangedLook, sl.stats.ranged.def) });
      }
    }
    for (const b of this.bowSnaps) {
      const a = b.slot.actor;
      // The next draw has started: the drawing bow replaces the snap.
      if (a.dead || b.slot.charge > 0) continue;
      const front = b.aim.x + b.aim.y > -0.2;
      items.push({ d: a.x + a.y + (front ? 0.05 : -0.04), fn: () => this.drawBow(a, 0, b.aim, bowColor(b.slot.stats.ranged.def), b.t / 0.22, b.charge, b.slot.stats.rangedLook, b.slot.stats.ranged.def) });
    }
    for (const g of this.ghosts) items.push({ d: g.x + g.y - 0.02, fn: () => this.drawGhost(g) });
    items.sort((a, b) => a.d - b.d);
    for (const it of items) it.fn();

    if (dark || w.map.def.dark || hasMod(w, "night")) this.drawDarkness(w);
    this.drawWeather(w);

    // Names of the people in a story area, over their heads.
    for (const a of w.story?.npcs ?? []) if (inView(a.x, a.y) && a.title) this.drawNpcName(a);
    this.drawCatapultLabels(w, inView);
    this.drawLandings();
    // Health bars and numbers on top.
    for (const a of w.actors) {
      if (a.dead || a.kind === "player" || a.def?.behavior === "boss" || !inView(a.x, a.y)) continue;
      if (a.hp < a.maxHp || a.aura) this.drawHpBar(a);
      if (a.aura) this.drawEliteName(a);
    }
    this.drawTexts(w);
  }

  /** Device pixel scale for cached procedural art. */
  /** Rock and castle walls join with their neighbours; other walls stay single blocks. */
  private gateCells: { objs: unknown; set: Set<number> } | null = null;

  private wallTile(m: World["map"], kind: WallKind, x: number, y: number, dark: boolean, theme: string, w: World, solo = false, texOver: ReturnType<typeof towerTex> = null) {
    const v = (x * 31 + y * 17) % 6;
    const same = (xx: number, yy: number) => !solo && xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && m.wall[yy * m.w + xx] === kind;
    const nb = (same(x, y - 1) ? NB_BACK : 0) | (same(x + 1, y) ? NB_RIGHT : 0) | (same(x, y + 1) ? NB_FRONT : 0) | (same(x - 1, y) ? NB_LEFT : 0);
    // Concept 2 walls (ChatGPT, owner's pick): painted wall fronts; gates sit in the wall.
    if (!solo && !texOver && W2_KINDS.has(kind)) {
      const t = wall2Tex(kind, theme);
      if (t) {
        // The wall runs on over its gates (lintel), so a gate leaves no end faces.
        const g = (xx: number, yy: number) => this.wall2GateAt(w, xx, yy);
        const nb2 = nb | (g(x, y - 1) ? NB_BACK : 0) | (g(x + 1, y) ? NB_RIGHT : 0) | (g(x, y + 1) ? NB_FRONT : 0) | (g(x - 1, y) ? NB_LEFT : 0);
        return wall2Tile(nb2, x & 1, y & 1, this.ps(), t, dark, this.wall2Spans(w).get(y * m.w + x)?.hide ?? 0);
      }
    }
    // Painted isometric wall blocks (HerpDerp, ChatGPT); a tower stands beside every gate.
    if (!solo && !texOver) {
      const b = this.besideGate(w, x, y) ? blockTile(kind, theme, "tower", this.ps(), dark) : null;
      if (b) return b;
    }
    if (kind === "palisade") {
      // Stakes also join gates, other walls and diagonal neighbours, so a fence never looks open.
      if (!this.gateCells || this.gateCells.objs !== w.objects) {
        this.gateCells = { objs: w.objects, set: new Set(w.objects.filter((o) => o.ch === "D").map((o) => o.y * m.w + o.x)) };
      }
      const gates = this.gateCells.set;
      const solid = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && (!!m.wall[yy * m.w + xx] || gates.has(yy * m.w + xx));
      const pb = (solid(x, y - 1) ? NB_BACK : 0) | (solid(x + 1, y) ? NB_RIGHT : 0) | (solid(x, y + 1) ? NB_FRONT : 0) | (solid(x - 1, y) ? NB_LEFT : 0);
      const diag = (dx: number, dy: number) => solid(x + dx, y + dy) && !solid(x + dx, y) && !solid(x, y + dy);
      const db = (diag(1, -1) ? 1 : 0) | (diag(1, 1) ? 2 : 0) | (diag(-1, 1) ? 4 : 0) | (diag(-1, -1) ? 8 : 0);
      return palisadeTile(pb, db, v, this.ps(), false, texArt("fence_palisade"));
    }
    if (kind === "bamboo") {
      const solid = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && (!!m.wall[yy * m.w + xx] || w.objAt(xx, yy)?.ch === "D");
      const pb = (solid(x, y - 1) ? NB_BACK : 0) | (solid(x + 1, y) ? NB_RIGHT : 0) | (solid(x, y + 1) ? NB_FRONT : 0) | (solid(x - 1, y) ? NB_LEFT : 0);
      return palisadeTile(pb, 0, v, this.ps(), true, texArt("fence_bamboo"));
    }
    if (kind === "sandstone") {
      const tex = texOver ?? wallTex(kind, theme);
      return stoneTile(nb, v % 4, this.ps(), theme === "tomb" && !tex, theme === "palace" || theme === "desert", "sand", tex);
    }
    if (kind === "plaster") return stoneTile(nb, v % 4, this.ps(), false, theme === "palace" || theme === "desert", "plaster", wallTex(kind, theme));
    if (kind === "hedge") {
      const tex = wallTex(kind, theme);
      if (tex) return texWallTile(kind, nb, v % 4, this.ps(), tex);
    }
    if (kind !== "rock" && kind !== "stone") return blank(this.ps());
    if (kind === "stone") return stoneTile(nb, v % 4, this.ps(), dark, theme !== "dungeon", "grey", wallTex(kind, theme));
    // Corner heights from world corners, shared with the neighbours.
    // Smooth value noise (4-tile cells) splits the border into rock, mixed and woodland patches.
    const cell = (cx: number, cy: number) => (((cx * 92837111) ^ (cy * 689287499)) >>> 0) % 1000 / 1000;
    const fx = x / 4, fy = y / 4, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const n = (cell(ix, iy) * (1 - tx) + cell(ix + 1, iy) * tx) * (1 - ty) + (cell(ix, iy + 1) * (1 - tx) + cell(ix + 1, iy + 1) * tx) * ty;
    const bare = theme === "dungeon" || theme === "desert" || theme === "tomb" || theme === "palace" || theme === "volcano";
    const mode = bare ? 0 : n < 0.38 ? 0 : n > 0.6 ? 1 : 2;
    const hd = hdRockTile(nb, v, this.ps(), mode, theme === "desert" || theme === "palace" || theme === "tomb", themeRocks(theme));
    if (hd) return hd;
    return blank(this.ps());
  }

  private ps() {
    return Math.round(this.cam.zoom * this.cam.dpr * 4) / 4;
  }

  /** A crate held above a hero's head, bobbing a little with each step. */
  private drawCarried(a: Actor) {
    const ps = this.ps();
    const bob = a.anim === "walk" ? Math.abs(Math.sin(a.animT * 9)) * 2 : 0;
    const crate = hdCrate(ps);
    if (crate) this.blitProp(crate, a.x - 0.5, a.y - 0.5, 1, CARRY_Z + bob);
  }

  /**
   * A desert gate between two sandstone wall tiles becomes one gatehouse three tiles long and
   * higher than the wall, painted with the Ottoman portal. Returns its gate and axis when
   * (x, y) is the front tile (drawn last, so nothing behind covers it) and "rear" for the back one.
   */
  private bigGateAt(w: World, x: number, y: number): BigGate | "rear" | null {
    const t = w.map.def.theme;
    if (this.paintedWall("sandstone", w)) return null;
    if (t !== "desert" && t !== "palace") return null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const g = w.objAt(x + dx, y + dy);
      if (g?.ch !== "D") continue;
      const run = this.bigGateOf(w, g);
      if (!run) continue;
      return dx + dy < 0 ? run : "rear";
    }
    return null;
  }

  /** The row of gates g belongs to, when it sits between two sandstone wall tiles in the desert. */
  private bigGateOf(w: World, g: World["objects"][number]): BigGate | null {
    const m = w.map;
    const t = m.def.theme;
    if (this.paintedWall("sandstone", w)) return null;
    if (t !== "desert" && t !== "palace") return null;
    if (!texArt("gate_ott") || !texArt("tower_ott") || !texArt("top_ott") || !texArt("wall_ott")) return null;
    const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h ? m.wall[yy * m.w + xx] : undefined);
    const gate = (xx: number, yy: number) => w.objAt(xx, yy)?.ch === "D";
    for (const [dx, dy, axis] of [[1, 0, "x"], [0, 1, "y"]] as [number, number, "x" | "y"][]) {
      let sx = g.x, sy = g.y, n = 1;
      while (gate(sx - dx, sy - dy)) (sx -= dx), (sy -= dy);
      while (gate(sx + n * dx, sy + n * dy)) n++;
      if (at(sx - dx, sy - dy) === "sandstone" && at(sx + n * dx, sy + n * dy) === "sandstone") {
        const gates = Array.from({ length: n }, (_, i) => w.objAt(sx + i * dx, sy + i * dy)!);
        return { gates, axis };
      }
    }
    return null;
  }

  /**
   * Desert gates between sandstone walls become one Ottoman gatehouse: the gate tiles plus a
   * tower tile on each side, higher than the wall, a painted portal over each gate. Drawn with
   * the front tower tile so nothing behind covers it.
   */
  private drawBigGate(w: World, big: BigGate) {
    const { gates, axis } = big;
    const n = gates.length;
    const g = gates[0];
    const portal = texArt("gate_ott")!;
    const tower = texArt("tower_ott")!;
    const top = texArt("top_ott")!;
    const grille = worldArt("gate_or_grille");
    const merlon = worldArt("merlon_ott");
    const cam = this.cam;
    const z = cam.zoom;
    const ox = cam.sx(g.x, g.y);
    const oy = cam.sy(g.x, g.y);
    const ctx = this.ctx;
    const hero = w.hero;
    const near = gates.some((q) => Math.abs(hero.x - (q.x + 0.5)) + Math.abs(hero.y - (q.y + 0.5)) < 2.2);
    const fade = near ? 0.45 : 1;
    const H = 68;
    const L = n + 2; // tiles along the wall
    // Frame of the first gate tile, mirrored for walls along y. The front face runs from W of the
    // rear tower tile to S of the front one; the box is one tile deep.
    const P = (px: number, py: number, h = 0): [number, number] => [ox + (axis === "y" ? -px : px) * z, oy + (py - h) * z];
    const along = (u: number, h = 0) => P(-64 + u * 32 * L, u * 16 * L, h);
    const back = (u: number) => P(-64 + u * 32 * L + 32, u * 16 * L - 16, H);
    const ink = "#2b1a10";
    const outline = (pts: [number, number][], wdt = 2.8) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const q of pts.slice(1)) ctx.lineTo(q[0], q[1]);
      ctx.closePath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = wdt * z;
      ctx.stroke();
    };
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineJoin = "round";
    // End face of the front tower, in shade.
    const s1 = along(1);
    const e1 = P(-64 + 32 * L + 32, 16 * L - 16);
    texQuad(ctx, tower, along(1, H), [e1[0], e1[1] - H * z], s1, 0.22);
    outline([s1, e1, [e1[0], e1[1] - H * z], along(1, H)]);
    // Front: tower | portal per gate | tower; each arch looks onto its passage and grille.
    const T = 0.81 / L; // tower share of the face
    const pw = (1 - 2 * T) / n;
    for (let i = 0; i < n; i++) {
      const a = T + i * pw, b = a + pw;
      const hole = [along(a), along(b), along(b, H), along(a, H)];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(hole[0][0], hole[0][1]);
      for (const q of hole.slice(1)) ctx.lineTo(q[0], q[1]);
      ctx.closePath();
      ctx.fillStyle = "#3a2414";
      ctx.fill();
      ctx.clip();
      if (grille) {
        const open = Math.max(0, Math.min(1, gates[i].t));
        const [gx, gy] = along((a + b) / 2, -1 + open * 56);
        drawSprite(ctx, grille, gx, gy, (30 / (grille.w / grille.ss)) * z, axis === "y");
      }
      ctx.restore();
      texQuad(ctx, portal, along(a, H), along(b, H), along(a));
    }
    texQuad(ctx, tower, along(0, H), along(T, H), along(0));
    texQuad(ctx, tower, along(1 - T, H), along(1, H), along(1 - T));
    outline([along(0), along(1), along(1, H), along(0, H)]);
    ctx.lineWidth = 2 * z;
    for (let i = 0; i <= n; i++) {
      const u = T + i * pw;
      ctx.beginPath();
      ctx.moveTo(...along(u));
      ctx.lineTo(...along(u, H));
      ctx.stroke();
    }
    // Roof one tile deep behind the front edge, Ottoman merlons along the front.
    texQuad(ctx, top, along(0, H), along(1, H), back(0));
    outline([along(0, H), along(1, H), back(1), back(0)]);
    if (merlon) {
      const ms = (21 / (merlon.w / merlon.ss)) * z;
      const [bx, by] = [(axis === "y" ? -3 : 3) * z, -2.5 * z];
      const k = Math.round(L * 1.33);
      for (let i = 0; i < k; i++) {
        const [mx, my] = along((i + 0.5) / k, H);
        drawSprite(ctx, merlon, mx + bx, my + by, ms, axis === "y");
      }
    }
    ctx.restore();
  }

  /** White plaster walls outside the desert: the Japanese castle, painted once its sheet loaded. */
  private jpCastle(w: World, x: number, y: number) {
    const m = w.map;
    const kinds = [m.wall[y * m.w + x], m.wall[y * m.w + x - 1], m.wall[y * m.w + x + 1], m.wall[(y - 1) * m.w + x], m.wall[(y + 1) * m.w + x]];
    return !["desert", "palace", "tomb"].includes(m.def.theme) && kinds.includes("plaster") && !!texArt("gate_jp") && !!texArt("tower_jp");
  }

  private w2spans: { objs: unknown; map: Map<number, W2Span> } | null = null;

  /**
   * Concept 2 gates by tile: every wall or gate tile that a gate piece covers, with the piece's
   * origin (bottom middle of the opening on the wall's front edge). Each tile draws its own
   * slice of the piece, so walls and heroes keep their depth order around it.
   */
  private wall2Spans(w: World) {
    if (this.w2spans?.objs === w.objects) return this.w2spans.map;
    const map = new Map<number, W2Span>();
    const m = w.map;
    const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h ? m.wall[yy * m.w + xx] : undefined);
    const isGate = (xx: number, yy: number) => w.objAt(xx, yy)?.ch === "D";
    // A one-tile opening in a straight wall row gets an open gateway, so it reads as a way
    // through and not as a hole in the wall.
    const passages: MapObj[] = [];
    for (let y = 1; y < m.h - 1; y++) {
      for (let x = 1; x < m.w - 1; x++) {
        if (at(x, y) || w.objAt(x, y)) continue;
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const k = at(x - dx, y - dy);
          if (!k || !W2_KINDS.has(k) || at(x + dx, y + dy) !== k || at(x + dy, y + dx) || at(x - dy, y - dx)) continue;
          // Only through a single row: a thicker wall would get one arch per row.
          if ([-1, 1].some((s) => at(x - dx + dy * s, y - dy + dx * s) || at(x + dx + dy * s, y + dy + dx * s))) continue;
          passages.push({ ch: "D", x, y, t: 1, state: 1 } as MapObj);
        }
      }
    }
    for (const o of [...w.objects, ...passages]) {
      if (o.ch !== "D") continue;
      const axis = at(o.x - 1, o.y) || at(o.x + 1, o.y) || isGate(o.x - 1, o.y) || isGate(o.x + 1, o.y) ? "x" : "y";
      const [dx, dy] = axis === "x" ? [1, 0] : [0, 1];
      // A row of gate tiles is a row of arches, one piece per tile.
      let n = 1;
      while (isGate(o.x - dx * n, o.y - dy * n)) n++;
      let kind = at(o.x - dx * n, o.y - dy * n);
      for (let i = 1; !kind && i < 6 && (i === 1 || isGate(o.x + dx * (i - 1), o.y + dy * (i - 1))); i++) kind = at(o.x + dx * i, o.y + dy * i);
      if (!kind || !W2_KINDS.has(kind)) continue;
      // The facade stands on the wall's front edge; set up once per row, from its first tile.
      const off = 1;
      if (n > 1) continue;
      let len = 1;
      while (isGate(o.x + dx * len, o.y + dy * len)) len++;
      // One gateway facade over the row and a wall tile on each side.
      const wide = len > 1;
      const tiles = len + 2;
      for (let i = 0; i < tiles; i++) {
        const tx = o.x + dx * (i - 1);
        const ty = o.y + dy * (i - 1);
        if (at(tx, ty) !== kind && !isGate(tx, ty) && (tx !== o.x || ty !== o.y)) continue;
        // Slices count from the screen's left: along x that is the row start, along y its end.
        const slice = axis === "x" ? i : tiles - 1 - i;
        map.set(ty * m.w + tx, { door: o, kind, axis, off, wide, tiles, slice, tx, ty, hide: axis === "x" ? NB_FRONT : NB_RIGHT });
      }
      // Behind a gate in a thicker wall the passage runs on under the wall's top, like a tunnel.
      for (let i = 0; i < len; i++) {
        for (let b = 1; b < 4; b++) {
          const tx = o.x + dx * i - dy * b;
          const ty = o.y + dy * i - dx * b;
          const left = i > 0 || at(tx - dx, ty - dy) === kind;
          const right = i < len - 1 || at(tx + dx, ty + dy) === kind;
          if (at(tx, ty) || w.objAt(tx, ty) || !left || !right) break;
          map.set(ty * m.w + tx, { door: o, kind, axis, off, wide, tiles, slice: -1, tx, ty, hide: 0 });
        }
      }
    }
    this.w2spans = { objs: w.objects, map };
    return map;
  }

  /** A gate or passage tile inside a concept 2 wall row. */
  private wall2GateAt(w: World, x: number, y: number) {
    const m = w.map;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.wall[y * m.w + x]) return false;
    return this.wall2Spans(w).has(y * m.w + x);
  }

  /**
   * Gate or passage tile in a concept 2 wall: the wall's top runs on over it as a lintel and its
   * facade slice stands in front, so the gate has the wall's height and depth. Faded while the
   * hero is under it. False if there is none or it is loading.
   */
  private wall2Gate(w: World, x: number, y: number) {
    const m = w.map;
    const e = this.wall2Spans(w).get(y * m.w + x);
    const t = e && wall2Tex(e.kind, m.def.theme);
    if (!e || !t || !wall2Facade(e.kind, m.def.theme, e.wide, 0)) return false;
    const on = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && (m.wall[yy * m.w + xx] === e.kind || this.wall2GateAt(w, xx, yy));
    const nb = (on(x, y - 1) ? NB_BACK : 0) | (on(x + 1, y) ? NB_RIGHT : 0) | (on(x, y + 1) ? NB_FRONT : 0) | (on(x - 1, y) ? NB_LEFT : 0);
    const h = w.hero;
    const alpha = Math.abs(h.x - (x + 0.5)) + Math.abs(h.y - (y + 0.5)) < 1.4 ? 0.45 : 1;
    this.blitProp(wall2Tile(nb, x & 1, y & 1, this.ps(), t, m.def.theme === "dungeon", e.hide), x, y, alpha);
    return this.wall2Slice(w, x, y, alpha) || e.slice < 0;
  }

  /** This tile's slice of a concept 2 gate facade; false if it has none or it is loading. */
  private wall2Slice(w: World, x: number, y: number, alpha: number) {
    const e = this.wall2Spans(w).get(y * w.map.w + x);
    if (!e || e.slice < 0) return false;
    const theme = w.map.def.theme;
    const f = wall2Facade(e.kind, theme, e.wide, Math.max(0, Math.min(1, e.door.t)));
    if (!f) return false;
    const cam = this.cam;
    // This tile's stretch of the wall line, left to right on screen.
    const [a, b]: [number, number][] = e.axis === "x" ? [[x, y + e.off], [x + 1, y + e.off]] : [[x + e.off, y + 1], [x + e.off, y]];
    const pt = (p: [number, number], z: number): [number, number] => [cam.sx(p[0], p[1]), cam.sy(p[0], p[1], z)];
    const sw = f.c.width / e.tiles;
    const ctx = this.ctx;
    if (alpha < 1) ctx.globalAlpha = alpha;
    const dark = theme === "dungeon";
    const shade = (dark ? 0.45 : 0) + (e.axis === "y" ? 0.14 : 0);
    const bleed = e.slice > 0 && e.slice < e.tiles - 1 ? 0.8 : 0;
    const t = wall2Tex(e.kind, theme);
    if (t && !t.flat) {
      // The facade ends at the wall's top; above it the wall's own merlons run on, so the gate
      // keeps the wall's height and crest.
      const fh = (f.c.height * t.h) / f.ht;
      texQuad(ctx, f.c, pt(a, t.h), pt(b, t.h), pt(a, 0), shade, e.slice * sw, sw, f.c.height - fh, fh, bleed);
      const img = e.axis === "x" ? t.l : t.r;
      const mh = (img.height * (t.ht - t.h)) / t.ht;
      texQuad(ctx, img, pt(a, t.ht), pt(b, t.ht), pt(a, t.h), shade, ...w2Half(img, e.axis === "x" ? x & 1 : y & 1), 0, mh, 0.8);
    } else texQuad(ctx, f.c, pt(a, f.ht), pt(b, f.ht), pt(a, 0), shade, e.slice * sw, sw, 0, f.c.height, bleed);
    if (alpha < 1) ctx.globalAlpha = 1;
    return true;
  }

  /** Has this wall kind a painted block set here, loaded and ready? */
  private paintedWall(kind: string, w: World) {
    return !!blockTile(kind, w.map.def.theme, "wall", this.ps());
  }

  /** Beside a single gate tile (a wider gate row is big enough without towers). */
  private besideGate(w: World, x: number, y: number) {
    const g = (xx: number, yy: number) => w.objAt(xx, yy)?.ch === "D";
    const single = (xx: number, yy: number) => g(xx, yy) && !g(xx - 1, yy) && !g(xx + 1, yy) && !g(xx, yy - 1) && !g(xx, yy + 1);
    return single(x - 1, y) || single(x + 1, y) || single(x, y - 1) || single(x, y + 1);
  }

  /** Gate in a painted wall: the painted gate block with its grille (see gateBlockTile). */
  private paintedGate(w: World, x: number, y: number, axis: "x" | "y", open: number) {
    const m = w.map;
    const theme = m.def.theme;
    const [dx, dy] = axis === "x" ? [1, 0] : [0, 1];
    const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h ? m.wall[yy * m.w + xx] : undefined);
    // A row of gates takes the wall at either end of the row.
    let kind: WallKind | null | undefined;
    for (let i = 1; i < 6 && !kind; i++) {
      kind = at(x - dx * i, y - dy * i) ?? at(x + dx * i, y + dy * i);
      if (w.objAt(x - dx * i, y - dy * i)?.ch !== "D" && w.objAt(x + dx * i, y + dy * i)?.ch !== "D") break;
    }
    if (!kind) return false;
    // A row of gate tiles gets one wider gate, drawn with the front tile of the row.
    const isGate = (xx: number, yy: number) => w.objAt(xx, yy)?.ch === "D";
    let s0 = 0;
    while (isGate(x - dx * (s0 + 1), y - dy * (s0 + 1))) s0++;
    let ahead = 0;
    while (isGate(x + dx * (ahead + 1), y + dy * (ahead + 1))) ahead++;
    const n = s0 + ahead + 1;
    // Not the front tile: the gate is drawn with the front one.
    if (ahead > 0 && this.paintedGateReady(kind, theme)) return true;
    const k = n > 1 ? Math.min(2.4, n + 0.5) : undefined;
    // The opening must face the passage: the lower-left face for walls along x.
    const b = gateBlockTile(kind, theme, open, this.ps(), theme === "dungeon", axis === "y", k);
    if (!b) return false;
    const h = w.hero;
    const cx = x - dx * (s0 - (n - 1) / 2);
    const cy = y - dy * (s0 - (n - 1) / 2);
    const near = Array.from({ length: n }, (_, i) => [x - dx * (s0 - i), y - dy * (s0 - i)]).some(([gx, gy]) => Math.abs(h.x - (gx + 0.5)) + Math.abs(h.y - (gy + 0.5)) < 1.6);
    this.blitProp(b, cx, cy, near ? 0.45 : 1);
    return true;
  }

  private paintedGateReady(kind: string, theme: string) {
    return !!gateBlockTile(kind, theme, 0, this.ps(), theme === "dungeon", false);
  }

  /** Desert wall tiles beside a gate: the two towers of the gatehouse. */
  private gateFlank(w: World, x: number, y: number) {
    const t = w.map.def.theme;
    if (t !== "desert" && t !== "palace" && t !== "tomb" && !this.jpCastle(w, x, y)) return false;
    const g = (xx: number, yy: number) => w.objAt(xx, yy)?.ch === "D";
    return g(x - 1, y) || g(x + 1, y) || g(x, y - 1) || g(x, y + 1);
  }

  /** The block again as a free-standing tower, shown only above the wall line it rises from. */
  private raiseTower(w: World, kind: WallKind, x: number, y: number, alpha: number) {
    const m = w.map;
    const tower = this.wallTile(m, kind, x, y, false, m.def.theme, w, true, towerTex(m.def.theme, kind));
    const cam = this.cam;
    const z = cam.zoom;
    const ox = cam.sx(x, y);
    const oy = cam.sy(x, y);
    const cut = 40;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ox - 40 * z, oy - 260 * z);
    ctx.lineTo(ox + 40 * z, oy - 260 * z);
    ctx.lineTo(ox + 40 * z, oy + (16 - cut) * z);
    ctx.lineTo(ox + 32 * z, oy + (16 - cut) * z);
    ctx.lineTo(ox, oy + (32 - cut) * z);
    ctx.lineTo(ox - 32 * z, oy + (16 - cut) * z);
    ctx.lineTo(ox - 40 * z, oy + (16 - cut) * z);
    ctx.closePath();
    ctx.clip();
    this.blitProp(tower, x, y, alpha, TOWER_RISE);
    ctx.restore();
  }

  /**
   * Desert gate: the wall block itself at full height with a pointed arch cut into its front face
   * and the painted grille inside, so the gate is as tall as and made of the wall around it.
   */
  private gatehouse(w: World, x: number, y: number, axis: "x" | "y", open: number) {
    const m = w.map;
    const theme = m.def.theme;
    const [dx, dy] = axis === "x" ? [1, 0] : [0, 1];
    const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h ? m.wall[yy * m.w + xx] : undefined);
    const kind = at(x - dx, y - dy) ?? at(x + dx, y + dy);
    const jp = kind === "plaster" && this.jpCastle(w, x, y);
    if (theme !== "desert" && theme !== "palace" && theme !== "tomb" && !jp) return false;
    if (kind !== "sandstone" && kind !== "plaster" && kind !== "stone") return false;
    const grille = worldArt(jp ? "gate_jp_grille" : "gate_or_grille");
    if (!grille) return false;
    const b = this.wallTile(m, kind, x, y, false, theme, w);
    const cam = this.cam;
    const z = cam.zoom;
    const ox = cam.sx(x, y);
    const oy = cam.sy(x, y);
    // Front face of the block along the wall: W->S corner for walls along x, S->E along y.
    const [p0, p1] = axis === "x" ? [[-32, 16], [0, 32]] : [[0, 32], [32, 16]];
    const pt = (u: number, h: number): [number, number] => [ox + (p0[0] + u * (p1[0] - p0[0])) * z, oy + (p0[1] + u * (p1[1] - p0[1]) - h) * z];
    const archPts = (a: number, b: number, spring: number, apex: number) => {
      const r: [number, number][] = [pt(a, 0)];
      for (let i = 0; i <= 20; i++) {
        const u = a + ((b - a) * i) / 20;
        const d = Math.abs(u - 0.5) / (0.5 - a);
        // Pointed (Ottoman) arch: two arcs meeting at the apex.
        r.push(pt(u, spring + (apex - spring) * Math.pow(1 - d, 0.55)));
      }
      r.push(pt(b, 0));
      return r;
    };
    const trace = (pts: [number, number][]) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [px, py] of pts.slice(1)) ctx.lineTo(px, py);
      ctx.closePath();
    };
    const ctx = this.ctx;
    const h = w.hero;
    const fade = Math.abs(h.x - (x + 0.5)) + Math.abs(h.y - (y + 0.5)) < 1.6 ? 0.45 : 1;
    const ink = "#2b1a10";
    const tomb = theme === "tomb";
    this.blitProp(b, x, y, fade);
    const portal = jp ? texArt("gate_jp") : kind === "sandstone" ? texArt("gate_ott") : null;
    if (portal) {
      // Painted Ottoman portal on the front face; its arch is see-through onto passage and grille.
      const H = 44;
      const top0 = pt(0, H);
      const top1 = pt(1, H);
      const bot0 = pt(0, 0);
      const bot1 = pt(1, 0);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.moveTo(top0[0], top0[1]);
      ctx.lineTo(top1[0], top1[1]);
      ctx.lineTo(bot1[0], bot1[1]);
      ctx.lineTo(bot0[0], bot0[1]);
      ctx.closePath();
      ctx.fillStyle = "#3a2414";
      ctx.fill();
      ctx.clip();
      const [gx, gy] = pt(0.5, -1 + open * 36);
      const gs = (19 / (grille.w / grille.ss)) * z;
      drawSprite(ctx, grille, gx, gy, gs, axis === "y");
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = fade;
      texQuad(ctx, portal, top0, top1, bot0, axis === "y" ? 0.22 : 0);
      ctx.beginPath();
      ctx.moveTo(top0[0], top0[1]);
      ctx.lineTo(top1[0], top1[1]);
      ctx.lineTo(bot1[0], bot1[1]);
      ctx.lineTo(bot0[0], bot0[1]);
      ctx.closePath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.8 * z;
      ctx.stroke();
      ctx.restore();
      return true;
    }
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineJoin = "round";
    // Dressed-stone surround, then the opening with the passage and the grille.
    const outer = archPts(0.06, 0.94, 25, 41);
    const inner = archPts(0.16, 0.84, 22, 35);
    trace(outer);
    ctx.fillStyle = tomb ? "#8a5f45" : "#f2c27a";
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6 * z;
    ctx.stroke();
    ctx.save();
    trace(inner);
    ctx.clip();
    ctx.fillStyle = tomb ? "#1c120d" : "#3a2414";
    ctx.fill();
    const [gx, gy] = pt(0.5, -1 + open * 34);
    const gs = (((0.84 - 0.16) * 36) / (grille.w / grille.ss)) * z * 1.1;
    drawSprite(ctx, grille, gx, gy, gs, axis === "y");
    ctx.restore();
    trace(inner);
    ctx.lineWidth = 1.8 * z;
    ctx.stroke();
    // Keystone.
    const ks = [pt(0.45, 41.5), pt(0.55, 41.5), pt(0.53, 34), pt(0.47, 34)];
    trace(ks);
    ctx.fillStyle = tomb ? "#a4775a" : "#ffd896";
    ctx.fill();
    ctx.lineWidth = 1.2 * z;
    ctx.stroke();
    ctx.restore();
    return true;
  }

  /** The neighbouring wall carried on over a painted gate, so the gate sits in the wall, not in a gap. */
  private gateLintel(w: World, x: number, y: number, axis: "x" | "y") {
    const m = w.map;
    const [dx, dy] = axis === "x" ? [1, 0] : [0, 1];
    const at = (xx: number, yy: number) => (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h ? m.wall[yy * m.w + xx] : undefined);
    const kind = at(x - dx, y - dy) ?? at(x + dx, y + dy);
    if (kind !== "sandstone" && kind !== "stone" && kind !== "plaster") return;
    const b = this.wallTile(m, kind, x, y, false, m.def.theme, w);
    const cam = this.cam;
    const z = cam.zoom;
    const sx = cam.sx(x, y);
    const sy = cam.sy(x, y);
    // Keep the block from L world px above its base up, cut along its own faces.
    const L = 30;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sx - 40 * z, sy - 200 * z);
    ctx.lineTo(sx + 40 * z, sy - 200 * z);
    ctx.lineTo(sx + 40 * z, sy + (16 - L) * z);
    ctx.lineTo(sx, sy + (32 - L) * z);
    ctx.lineTo(sx - 40 * z, sy + (16 - L) * z);
    ctx.closePath();
    ctx.clip();
    this.blitProp(b, x, y);
    ctx.restore();
  }

  private blitProp(p: { c: HTMLCanvasElement; ox: number; oy: number }, x: number, y: number, alpha = 1, z = 0) {
    const cam = this.cam;
    const s = this.ps();
    const sx = cam.sx(x, y);
    const sy = cam.sy(x, y, z);
    const f = cam.zoom / s;
    if (alpha < 1) this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(p.c, sx - p.ox * f, sy - p.oy * f, p.c.width * f, p.c.height * f);
    if (alpha < 1) this.ctx.globalAlpha = 1;
  }

  private drawDeco(dc: { x: number; y: number; key: string; mirror: boolean }) {
    const art = worldArt(dc.key);
    if (art) {
      drawSprite(this.ctx, art, this.cam.sx(dc.x, dc.y), this.cam.sy(dc.x, dc.y), this.cam.zoom * (DRAW_SCALE[dc.key] ?? 1), dc.mirror);
      return;
    }
    this.spriteAt(dc.key, dc.x, dc.y, DRAW_SCALE[dc.key] ?? 1, 1, dc.mirror);
  }

  /** A painted one-tile piece (trap, ice block, slit block) centred on tile (x, y); false while it loads. */
  private tileArt(key: string, x: number, y: number) {
    const s = worldArt(key);
    if (!s) {
      // Until the painted picture has loaded the pixel piece of the same name stands there.
      const px = pixelArt(`fb_${key}`);
      if (!px) return false;
      drawSprite(this.ctx, px, this.cam.sx(x + 0.5, y + 0.5), this.cam.sy(x + 0.5, y + 0.5), this.cam.zoom);
      return true;
    }
    const cam = this.cam;
    // Base diamond centre: a quarter of the width above the bottom corner.
    drawSprite(this.ctx, { ...s, ay: s.h - s.w / 4 }, cam.sx(x + 0.5, y + 0.5), cam.sy(x + 0.5, y + 0.5), cam.zoom);
    return true;
  }

  /** Turret spell: the watch tower of the world's faction (Lords sheets) pops up out of the
   * ground and sinks away at the end; the fire bowl only while the picture loads. */
  private drawTurret(t: { x: number; y: number; t: number; dur: number }, theme: string) {
    const s = turretArt(theme);
    if (!s) {
      this.spriteAt("brazier", t.x, t.y, 0.7);
      return;
    }
    const rise = Math.min(1, t.t / 0.3);
    const fall = Math.min(1, Math.max(0, (t.dur - t.t) / 0.3));
    const k = Math.min(rise, fall);
    const pop = 1 + Math.sin(rise * Math.PI) * 0.08; // small overshoot as it lands
    const cam = this.cam;
    const sc = cam.zoom * 1.1;
    const x = cam.sx(t.x, t.y);
    const y = cam.sy(t.x, t.y);
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.5);
    ctx.translate(x, y);
    ctx.scale(pop, k * pop);
    drawSprite(ctx, s, 0, 0, sc);
    ctx.restore();
  }

  private spriteAt(key: string, x: number, y: number, scale = 1, alpha = 1, mirror = false, z = 0): Sprite | null {
    const s = sprite(key);
    if (!s) return null;
    const cam = this.cam;
    if (alpha < 1) this.ctx.globalAlpha = alpha;
    drawSprite(this.ctx, s, cam.sx(x, y), cam.sy(x, y, z), cam.zoom * scale, mirror);
    if (alpha < 1) this.ctx.globalAlpha = 1;
    return s;
  }

  /** The town well at the end of the caravan road, with a gold ring until the caravan is there. */
  private drawWell(w: World, wl: { x: number; y: number }) {
    const cx = wl.x + 0.5;
    const cy = wl.y + 0.5;
    if (!w.mech.escort || !w.mech.exitReady()) {
      const cam = this.cam;
      const ctx = this.ctx;
      const p = 0.5 + 0.5 * Math.sin(this.time * 3);
      const rx = (40 + 8 * p) * cam.zoom;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.3 * p;
      ctx.strokeStyle = "#ffd43a";
      ctx.lineWidth = 3 * cam.zoom;
      ctx.beginPath();
      ctx.ellipse(cam.sx(cx, cy), cam.sy(cx, cy), rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    this.spriteAt("well", cx, cy, 1.3);
  }

  private exitCache: { w: World | null; list: MapObj[]; keep: MapObj[] } = { w: null, list: [], keep: [] };
  private exitsOf(w: World): MapObj[] {
    if (this.exitCache.w !== w) {
      this.exitCache = { w, list: w.objects.filter((o) => o.ch === "E"), keep: w.objects.filter((o) => KEEP_VISIBLE.has(o.ch)) };
    }
    return this.exitCache.list;
  }
  /** Exit, levers, plates and puzzle pieces: walls in front of them are faded. */
  private keepersOf(w: World): MapObj[] {
    this.exitsOf(w);
    return this.exitCache.keep;
  }

  /** Opaque bounds of cached prop canvases, in canvas px. */
  private opaque = new WeakMap<HTMLCanvasElement, { x0: number; y0: number; x1: number; y1: number } | null>();
  private opaqueBox(c: HTMLCanvasElement) {
    if (this.opaque.has(c)) return this.opaque.get(c)!;
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    try {
      const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (data[(y * c.width + x) * 4 + 3] < 40) continue;
          if (!box) box = { x0: x, y0: y, x1: x, y1: y };
          else {
            if (x < box.x0) box.x0 = x;
            if (x > box.x1) box.x1 = x;
            if (y < box.y0) box.y0 = y;
            if (y > box.y1) box.y1 = y;
          }
        }
      }
    } catch {
      box = { x0: 0, y0: 0, x1: c.width, y1: c.height };
    }
    this.opaque.set(c, box);
    return box;
  }

  /** Does a prop canvas drawn at tile (x, y) overlap the arch of the exit portal `e`? World px. */
  private propOverKeeper(p: { c: HTMLCanvasElement; ox: number; oy: number }, x: number, y: number, e: MapObj): boolean {
    const box = this.opaqueBox(p.c);
    if (!box) return false;
    const s = this.ps();
    const left = (x - y) * 32 + (box.x0 - p.ox) / s;
    const right = (x - y) * 32 + (box.x1 - p.ox) / s;
    const top = (x + y) * 16 + (box.y0 - p.oy) / s;
    const bottom = (x + y) * 16 + (box.y1 - p.oy) / s;
    const px = (e.x - e.y) * 32;
    const py = (e.x + e.y + 1) * 16;
    const [hw, y0, y1] = KEEP_BOX[e.ch] ?? KEEP_BOX.default;
    return right > px - hw && left < px + hw && bottom > py - y0 && top < py - y1;
  }

  private layoutWorld: World | null = null;
  private layout = new Map<MapObj, Placement>();
  /** Screen layout of the props: nothing overlaps a building or another prop (see layout.ts). */
  private layoutFor(w: World): Map<MapObj, Placement> {
    if (this.layoutWorld === w) return this.layout;
    const size = (key: string) => {
      const s = sprite(key);
      const k = DRAW_SCALE[key] ?? 1;
      return s ? ([(s.w / s.ss) * k, (s.h / s.ss) * k] as const) : null;
    };
    const items: LayoutItem[] = [];
    const objs: MapObj[] = [];
    const theme = w.map.def.theme;
    let waiting = false;
    for (const o of w.objects) {
      let key = PROP_OF[o.ch] ?? (/[1-9]/.test(o.ch) ? "flag_up" : null);
      if (o.ch === "T") key = o.variant % 2 ? "oak" : "pine";
      if (o.ch === "t") key = o.variant % 2 ? "bush" : "bush2";
      if (o.ch === "o") key = o.variant % 2 ? "boulder" : "rock";
      // Painted world props (palms, shrubs, sandstone...) lay out by their own size.
      const art = themeArt(theme, o.ch, o.variant);
      if (art) key = art.key;
      else if (hasThemeArt(theme, o.ch, o.variant)) waiting = true;
      if (o.ch === "&") key = (landmarkOf(w, o) ?? "").split("@")[0];
      if (!key) continue;
      const sz = size(key);
      if (!sz) continue;
      const soft = o.ch === "T" || o.ch === "t" || o.ch === "o";
      const alts: [string, number, number][] = [];
      if (o.ch === "T" && !art) for (const a of key === "oak" ? ["pine", "bush"] : ["bush"]) {
        const z = size(a);
        if (z) alts.push([a, z[0], z[1]]);
      }
      items.push({ id: objs.length, sx: (o.x - o.y) * 32, sy: (o.x + o.y + 1) * 16, w: sz[0], h: sz[1], soft, group: o.ch === "f" ? "fence" : undefined, alts });
      objs.push(o);
    }
    const { place, left } = layoutProps(items);
    if (import.meta.env.DEV && left.length) console.warn(`[layout] ${left.length} props still overlap`);
    const layout = new Map(objs.map((o, i) => [o, place.get(i)!]));
    // Lay out again once the painted props have loaded (their size differs).
    if (waiting) return layout;
    this.layoutWorld = w;
    this.layout = layout;
    return this.layout;
  }

  private drawObject(w: World, o: MapObj, heroD: number) {
    const ps = this.ps();
    // Layout nudge (no overlaps): a few px on screen, back to world units.
    const lp = this.layoutFor(w).get(o);
    const k = lp?.scale ?? 1;
    const cx = o.x + 0.5 + (lp ? (lp.dx / 32 + lp.dy / 16) / 2 : 0);
    const cy = o.y + 0.5 + (lp ? (lp.dy / 16 - lp.dx / 32) / 2 : 0);
    const theme = w.map.def.theme;
    const art = "Tty".includes(o.ch) || o.ch === "o" ? themeArt(theme, o.ch, o.variant) : null;
    if (art) {
      const front = o.ch === "T" && this.fadeFront && o.x + o.y > heroD && o.x + o.y < heroD + 4;
      // Mirror every other one so rows of palms and shrubs do not look stamped.
      const mirror = o.ch !== "y" && ((o.variant >> 1) & 1) === 1;
      this.spriteAt(art.key, cx, cy, k * (DRAW_SCALE[art.key] ?? 1), front ? 0.5 : 1, mirror);
      return;
    }
    if (DECOR_THEMES.has(theme) && (o.ch === "T" || o.ch === "y")) {
      const front = this.fadeFront && o.x + o.y > heroD && o.x + o.y < heroD + 4;
      this.blitProp(decorProp(o.ch, theme, o.variant, 0, ps), o.x, o.y, o.ch === "T" && front ? 0.5 : 1);
      return;
    }
    if ("GJZNQXVM".includes(o.ch) || o.ch === "shrine" || o.ch === "cursed" || o.ch === "y") {
      const state = o.ch === "N" && o.t > 0 ? 2 : o.state;
      // Bells swing while they ring.
      const sw = o.ch === "N" && o.t > 0 ? Math.sin(this.time * 18) * o.t * 0.06 : 0;
      this.blitProp(decorProp(o.ch, theme, o.variant, state, ps, this.time), o.x + sw, o.y - sw);
      return;
    }
    switch (o.ch) {
      case "&": {
        const [key, sc] = (landmarkOf(w, o) ?? "").split("@");
        if (key === "wegkreuz") this.drawTravelCatapult(cx, cy, k);
        else if (key) this.spriteAt(key, cx, cy, k * (DRAW_SCALE[key] ?? 1) * (sc ? +sc : 1));
        break;
      }
      case "i":
        this.spriteAt(o.variant % 2 ? "stall" : "sacks", cx, cy, k * (o.variant % 2 ? 0.9 : 0.8));
        break;
      case "U": {
        // Mine cart: rattles while it rolls.
        const j = o.state === 1 ? Math.sin(this.time * 40) * 0.03 : 0;
        this.spriteAt("cart_empty", cx + j, cy, k * 0.8);
        break;
      }
      case "T": {
        const key = lp?.key ?? (o.variant % 2 ? "oak" : "pine");
        this.spriteAt(key, cx, cy, k * (DRAW_SCALE[key] ?? 0.85), this.fadeFront && o.x + o.y > heroD && o.x + o.y < heroD + 4 ? 0.5 : 1);
        break;
      }
      case "t":
        this.spriteAt(o.variant % 2 ? "bush" : "bush2", cx, cy, k * 0.9);
        break;
      case "o":
        this.spriteAt(o.variant % 2 ? "boulder" : "rock", cx, cy, k * 0.9);
        break;
      case "C": {
        const lift = o.state === 1 ? Math.min(1, o.t * 3) : 0;
        this.spriteAt(o.state === 1 ? "chest_open" : "chest", cx, cy, k * DRAW_SCALE.chest);
        if (o.state === 0) {
          const pulse = 0.5 + Math.sin(this.time * 3) * 0.2;
          this.ctx.globalAlpha = pulse;
          this.spriteAt("fx_greedAura_1", cx, cy, 0.8, pulse);
          this.ctx.globalAlpha = 1;
        } else if (lift < 1) {
          this.spriteAt("coins", cx, cy, 0.8, 1 - lift, false, 20 * lift);
        }
        break;
      }
      case "c": {
        const shake = o.t > 0 ? Math.sin(this.time * 60) * 0.04 : 0;
        this.spriteAt("crate", cx + shake, cy, k * 0.95);
        break;
      }
      case "b":
        this.spriteAt("barrels", cx, cy, k * 0.8);
        break;
      case "h":
        this.spriteAt("hay", cx, cy, k * 0.8);
        break;
      case "f":
        this.spriteAt("fence", cx, cy, k);
        break;
      case "x": {
        // Fire bowl about chest high next to a figure; the flame sits in the bowl.
        const b = DRAW_SCALE.brazier;
        this.spriteAt("brazier", cx, cy, k * b);
        const f = Math.floor(this.time * 8) % 5;
        this.spriteAt(`campfire_${f}`, cx, cy, 0.4 * b, 1, false, 18 * b);
        break;
      }
      case "u":
        this.spriteAt("well", cx, cy, k * 0.9);
        break;
      case "v":
        this.spriteAt("camp_tent", cx, cy, k * 0.8);
        break;
      case "n":
        this.spriteAt("statue", cx, cy, k * 0.8);
        break;
      case "K":
        {
          const crate = hdCrate(ps);
          if (crate) this.blitProp(crate, o.x, o.y);
        }
        break;
      case "I":
        this.tileArt("ice", o.x, o.y);
        break;
      case "L":
        this.spriteAt(o.state === 1 ? "lever_on" : "lever_off", cx, cy, k * 1.6);
        break;
      case "A":
        // Painted block: slit on the left face (shoots along +y) or the right face (+x).
        this.tileArt((o.dir ?? [0, 1])[0] !== 0 ? "slit_1" : "slit_0", o.x, o.y);
        break;
      case "$": {
        const kind = w.map.wall[o.y * w.map.w + o.x];
        if (kind) this.spriteAt("rock_cracked", cx, cy, 1.5);
        break;
      }
      case "D": {
        const m = w.map;
        const wallAt = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && (!!m.wall[y * m.w + x] || w.objAt(x, y)?.ch === "D");
        const axis = wallAt(o.x - 1, o.y) || wallAt(o.x + 1, o.y) ? "x" : "y";
        const target = o.state === 1 ? 1 : 0;
        o.t += (target - o.t) * 0.15;
        const open = Math.max(0, Math.min(1, o.t));
        if (this.wall2Gate(w, o.x, o.y)) break;
        // A three-tile Ottoman gatehouse is drawn with its front tower (see drawBigGate).
        if (this.paintedGate(w, o.x, o.y, axis, open) || this.bigGateOf(w, o) || this.gatehouse(w, o.x, o.y, axis, open)) break;
        const [gx, gy] = axis === "x" ? [1, 0] : [0, 1];
        const side = m.wall[(o.y - gy) * m.w + o.x - gx] ?? m.wall[(o.y + gy) * m.w + o.x + gx];
        const art = gateArt(w.map.def.theme, axis, open, ps, side === "palisade" || side === "bamboo");
        if (art) {
          this.gateLintel(w, o.x, o.y, axis);
          this.blitProp(art, o.x, o.y);
        }
        break;
      }
      case "E": {
        // Gates between story areas are always open.
        // A cave is its own entrance: no door in front of it.
        if (w.story?.caveMouth(o.x, o.y)) break;
        const done = !!w.map.def.story || w.bossId === null || !w.actors.some((a) => a.id === w.bossId && !a.dead);
        // The realm's gate: portcullis down while the boss lives, then it rises onto daylight.
        o.t += ((done ? 1 : 0) - o.t) * 0.06;
        const open = Math.max(0, Math.min(1, o.t));
        const m = w.map;
        const shut = (x: number, y: number) => x < 0 || y < 0 || x >= m.w || y >= m.h || !!m.wall[y * m.w + x];
        const axis = shut(o.x - 1, o.y) || shut(o.x + 1, o.y) || !(shut(o.x, o.y - 1) || shut(o.x, o.y + 1)) ? "x" : "y";
        const art = exitArt(m.def.theme, axis, open, this.ps());
        if (!art) {
          this.spriteAt("pad_portal", cx, cy, 0.55, done ? 1 : 0.45);
          break;
        }
        if (open > 0.02) this.blitProp(art.light, o.x, o.y, open * (0.8 + 0.2 * Math.sin(this.time * 2.4)));
        this.blitProp(art.gate, o.x, o.y);
        break;
      }
      case "%": {
        // Siege engine the heroes can work: the catapult throws while o.state is 1.
        const n = o.state === 1 ? 4 : 0;
        const f = n ? Math.min(4, 1 + Math.floor((ENGINE_CD - o.t) * 7)) : 1 + (Math.floor(this.time * 2) % 4);
        this.spriteAt(n ? `catapult_attack${f}` : `catapult_idle${f}`, cx, cy, k * 1.05);
        if (o.t > 0) this.drawReload(cx, cy, 1 - o.t / ENGINE_CD);
        break;
      }
      default:
        if (/[1-9]/.test(o.ch)) this.spriteAt(o.state === 1 ? "flag_up" : "flag_down", cx - 0.1, cy - 0.1, k * 1.3);
        // The hero's own coat of arms flies beside every banner raised.
        if (/[1-9]/.test(o.ch) && o.state === 1) {
          const cs = crestSprite(crestOf(w.local.profile));
          if (cs) drawSprite(this.ctx, cs, this.cam.sx(cx + 0.55, cy - 0.35), this.cam.sy(cx + 0.55, cy - 0.35), this.cam.zoom * 0.85);
        }
    }
  }

  /** Reload ring under the siege engine while it is being spanned. */
  private drawReload(x: number, y: number, p: number) {
    const cam = this.cam;
    const ctx = this.ctx;
    const sx = cam.sx(x, y);
    const sy = cam.sy(x, y) + 8 * cam.zoom;
    ctx.save();
    ctx.lineWidth = 4 * cam.zoom;
    ctx.strokeStyle = "rgba(43,26,14,.8)";
    ctx.beginPath();
    ctx.ellipse(sx, sy, 34 * cam.zoom, 17 * cam.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#ffd43a";
    ctx.beginPath();
    ctx.ellipse(sx, sy, 34 * cam.zoom, 17 * cam.zoom, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * `gear`: the hero's empty-fist frames (<hero>_gear_*), side view only, so the equipped weapon
   * can be drawn into the fist. Strikes and spells show the standing frame there.
   */
  private frameKey(a: Actor, gear = false): { key: string; mirror: boolean } {
    const base = gear ? `${a.sprite}_gear` : a.sprite;
    const suffix = a.def?.boss?.phaseSprites && a.phase > 0 ? `_p${a.phase}` : "";
    const m = this.motion.get(a);
    // Walk and idle use the smoothed facing; action poses face where the simulation says.
    const calm = m && (a.anim === "walk" || a.anim === "idle");
    const dir = calm ? m.dir : a.dir;
    const v = VIEW[dir] ?? VIEW.s;
    // A view without empty-fist frames falls back to the hero's own directional frames
    // (all eight directions stay), without the drawn weapon.
    if (gear && v.view && !frames(`${base}_${v.view}_idle`)) return this.frameKey(a, false);
    const sideMirror = a.dir === "w" || a.dir === "sw" || a.dir === "nw";
    const pick = (anim: string, fps: number, loop: boolean, side: boolean, at?: (n: number) => number) => {
      const prefix = side ? `${base}_${anim}` : `${base}_${v.view}_${anim}`;
      let n = frames(prefix);
      let p = prefix;
      if (!n && !side) {
        p = `${base}_${anim}`;
        n = frames(p);
      }
      if (!n) return null;
      let f = at ? at(n) : Math.floor(a.animT * fps * (a.animRate ?? 1));
      f = loop ? ((f % n) + n) % n : Math.min(n - 1, f);
      return `${p}${f + 1}${suffix}`;
    };
    let key: string | null = null;
    let mirror = v.mirror;
    const walkAt = m ? (n: number) => Math.floor(m.phase * n) : undefined;
    // Idle rate: heroes 5 frames/s, enemies 4 as in Siege (HerpDerp v6).
    const idleFps = a.kind === "player" ? 5 : 4;
    const idleAt = m ? () => Math.floor(a.animT * idleFps + m.idleOff) : undefined;
    const hr = this.hits.get(a);
    const hurt = !!hr && hr.t > 0 && (a.anim === "idle" || a.anim === "walk" || a.anim === "hit");
    let anim: string = hurt ? "hurt" : m && showsWalk(m, a) ? "walk" : a.anim;
    if (gear && (anim === "attack" || anim === "cast")) anim = "idle";
    switch (anim) {
      case "hurt": {
        // Figures with hit frames for this view (direction sheets) flinch facing the way they stand.
        const own = !!v.view && !!frames(`${base}_${v.view}_hit`);
        key = pick("hit", 0, false, !own, (n) => Math.floor((1 - hr!.t / HIT_POSE) * n));
        mirror = own ? v.mirror : sideMirror;
        if (key && sprite(key)) break;
        // No hit frames on this sheet: keep walking or standing.
        mirror = v.mirror;
        if (m && showsWalk(m, a)) key = v.view ? pick("walk", 12, true, false, walkAt) : pick("walk", 12, true, true, walkAt);
        else key = v.view ? pick("idle", idleFps, true, false, idleAt) : pick("idle", idleFps, true, true, idleAt);
        break;
      }
      case "attack":
        key = pick("attack", 16, false, true);
        mirror = sideMirror;
        break;
      case "cast":
        key = pick("cast", 16, false, true) ?? pick("special", 12, false, true) ?? pick("attack", 16, false, true);
        mirror = sideMirror;
        break;
      case "hit": {
        const own = !!v.view && !!frames(`${base}_${v.view}_hit`);
        key = pick("hit", 10, false, !own);
        mirror = own ? v.mirror : sideMirror;
        break;
      }
      case "dead":
        // HerpDerp v6 (as in Siege): the figure falls over in 0.4 s, then lies still. Timed by
        // deadT, which runs for every corpse (animT stops with the AI) and reaches co-op guests.
        key = pick("dead", 8, false, true, (n) => Math.floor(Math.min(1, a.deadT / DIE_FALL) * n));
        mirror = sideMirror;
        break;
      case "walk":
        key = v.view ? pick("walk", 12, true, false, walkAt) : pick("walk", 12, true, true, walkAt);
        break;
      default:
        key = v.view ? pick("idle", idleFps, true, false, idleAt) : pick("idle", idleFps, true, true, idleAt);
    }
    if (!key || !sprite(key)) key = `${base}_idle1${suffix}`;
    if (!sprite(key)) key = `${base}_idle${suffix}`;
    if (!sprite(key)) key = `${base}_idle1`;
    return { key, mirror };
  }

  private drawActor(w: World, a: Actor) {
    const cam = this.cam;
    const ctx = this.ctx;
    // A hero mid-strike: neutral body frame, its own pose, and the equipped weapon drawn on top.
    const swing = a.kind === "player" && !a.dead ? w.slotOf(a)?.swing : undefined;
    const pose = swing ? this.swingPose(swing, a) : null;
    // Heroes with combat poses show their empty fist instead of their own prop.
    // Shooting: the ready pose, so the hero's own prop does not double up with the bow.
    const shooting = !pose && a.kind === "player" && !a.dead && (((w.slotOf(a)?.charge ?? 0) > 0) || this.bowSnaps.some((b) => b.slot.actor === a));
    const cp = (pose || shooting) && hasCombatPoses(a.sprite) ? combatPose(a.sprite, pose ? poseForAngle(pose.ang) : 0) : null;
    // Otherwise heroes with empty-fist frames hold their equipped weapon (as in Diablo 2).
    const held = !pose && !cp && a.kind === "player" && sprite(`${a.sprite}_gear_idle1`) ? this.heldWeapon(w, a) : null;
    const { key, mirror: baseMirror } = this.frameKey(pose || (cp && shooting) ? ({ ...a, anim: "idle" } as Actor) : a, !!held);
    const mirror = pose?.faceLeft ?? baseMirror;
    const s = cp ? cp.sprite : sprite(key);
    if (!s) return; // the sheet is not there yet: no stand-in drawn
    let scale = a.scale * 0.92;
    if (a.st.frogT > 0) scale *= 0.55;
    const flip = s.faceLeft ? !mirror : mirror;
    // Thrown by the travel catapult: the arc leans the way the arm throws.
    const lift = this.flightLift(a);
    const sx = cam.sx(a.x, a.y) + (pose?.bx ?? 0) + (this.flights.get(a)?.up ? lift * 0.35 * cam.zoom : 0);
    let sy = cam.sy(a.x, a.y) + (pose?.by ?? 0) - lift * cam.zoom;
    if (a.sprite === "oxram" && a.anim === "walk") {
      // The cart rocks over the ruts, twice per step of the ox.
      const ph = this.motion.get(a)?.phase ?? 0;
      sy -= Math.abs(Math.sin(ph * Math.PI * 2)) * 1.5 * cam.zoom;
    }
    let alpha = a.alpha ?? 1;
    if (a === w.hero && (w.hasBuff("stealth") || (a.invulnT > 0 && !this.flights.has(a) && !a.dead && Math.floor(this.time * 20) % 2 === 0 && w.respawnT <= 0 && a.invulnT > 0.4))) alpha *= 0.5;
    if (a.dead) alpha *= corpseAlpha(a.deadT);
    if (a.aura && !a.dead) {
      // Enchanted elite: a pulsing ring of light under its feet.
      const p = 0.5 + 0.5 * Math.sin(this.time * 5 + a.id);
      const rx = (30 + 6 * p) * cam.zoom * a.scale;
      ctx.save();
      ctx.globalAlpha = 0.3 + 0.2 * p;
      ctx.fillStyle = a.aura;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = a.aura;
      ctx.lineWidth = 2.5 * cam.zoom;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = alpha;
    // Colour effects come baked per sprite frame (tint.ts) instead of a canvas filter.
    const fx: Fx[] = [];
    // The caravan's ox cart (the untinted Siege ram cart) carries a water cask instead of a ram.
    if (a.sprite === "oxram" && a.kind === "summon" && !a.tint) fx.push("cask");
    if (a.tint) fx.push(`tint:${a.tint}`);
    if (a.st.frogT > 0) fx.push("frog");
    if (a.st.slowT > 0 && a.st.slowV > 0.3) fx.push("slow");
    if (a.st.burnT > 0) fx.push("burn");
    if (a.hitFlash > 0) fx.push("flash");
    if (a === w.hero && w.hasBuff("invuln")) fx.push("glow:#ffe680");
    else if (a.aura && !a.dead) fx.push(`glow:${a.aura}`);
    else if (a.tint && !a.tint.startsWith("=")) fx.push(`glow:${a.tint}`);
    const fs = withFx(s, fx);
    if (pose && cp) {
      // The weapon sits in the pose's fist.
      const k = cam.zoom * scale;
      pose.gx = sx + (flip ? -cp.fx : cp.fx) * k;
      pose.gy = sy + cp.fy * k;
    }
    if (pose && swing && !pose.front) this.drawHeld(swing, pose, a, !!cp);
    if (held && !a.dead) this.drawGear(held, key, fs, sx, sy, cam.zoom * scale, flip, a, true);
    if (pose && (pose.sqx !== 1 || pose.sqy !== 1)) {
      // Squash on a heavy landing: scale around the feet.
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(pose.sqx, pose.sqy);
      drawSprite(ctx, fs, 0, 0, cam.zoom * scale, flip);
      ctx.restore();
    } else if (!drawCrisp(ctx, fs, sx, sy, cam.zoom * scale, flip, cam.dpr)) drawSprite(ctx, fs, sx, sy, cam.zoom * scale, flip);
    if (held && !a.dead) this.drawGear(held, key, fs, sx, sy, cam.zoom * scale, flip, a, false);
    if (pose && swing && pose.front) {
      this.drawHeld(swing, pose, a, !!cp);
      if (cp) {
        // Fingers over the handle: redraw the fist on top of the weapon.
        const r = cp.fr * cam.zoom * scale;
        ctx.save();
        ctx.beginPath();
        ctx.arc(pose.gx, pose.gy, r, 0, Math.PI * 2);
        ctx.clip();
        drawSprite(ctx, fs, sx, sy, cam.zoom * scale, flip);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    const top = sy - (s.ay / s.ss) * cam.zoom * scale;
    // Status markers above the head.
    if (!a.dead) {
      if (a.st.stunT > 0) this.spriteAt(`fx_loadingStop_${Math.floor(this.time * 10) % 5}`, a.x, a.y, 0.35, 1, false, (sy - top) / cam.zoom + 6);
      if (a.st.confuseT > 0) this.spriteAt(`fx_offKey_${Math.floor(this.time * 10) % 5}`, a.x, a.y, 0.35, 1, false, (sy - top) / cam.zoom + 6);
      if (a.shield > 0) this.spriteAt(`fx_shield_${Math.floor(this.time * 8) % 5}`, a.x, a.y, 0.7 * a.scale, 0.6);
      if (a.windup > 0 && a.kind === "enemy") {
        const warn = worldArt("st_warn"); // pixel "!" (scripts/pixel-sprites.py)
        if (warn) drawSprite(ctx, warn, sx, top - 4 * cam.zoom, 1.2 * cam.zoom);
      }
    }
    (a as Actor & { _top?: number })._top = top;
    if (a.team === 1 && !a.dead) {
      const k = cam.zoom * scale;
      this.enemyBoxes.push(spriteBox(a, sx, sy, (s.w / s.ss) * k, (s.h / s.ss) * k, (s.ax / s.ss) * k, (s.ay / s.ss) * k, flip));
    }
  }

  /**
   * Weapon motion per strike shape, in screen space: a sweeping arc around the shoulder, a thrust
   * that pulls back and stabs, an overhead slam with a hop and a squash on landing, or a full spin.
   */
  private swingPose(sw: Swing, a: Actor): SwingPose {
    const z = this.cam.zoom;
    const cam = this.cam;
    let ax = cam.sx(a.x + Math.cos(sw.dir), a.y + Math.sin(sw.dir)) - cam.sx(a.x, a.y);
    let ay = cam.sy(a.x + Math.cos(sw.dir), a.y + Math.sin(sw.dir)) - cam.sy(a.x, a.y);
    const al = Math.hypot(ax, ay) || 1;
    ax /= al;
    ay /= al;
    const A = Math.atan2(ay, ax);
    const pre = sw.windup > 0 ? clamp01(sw.t / sw.windup) : 1;
    const act = clamp01((sw.t - sw.windup) / sw.dur);
    const after = sw.t - sw.windup - sw.dur;
    const out = 1 - Math.pow(1 - act, 3);
    const right = ax >= 0;
    let ang = A;
    let ext = 0; // grip pushed out along the aim (thrusts)
    let rad = 9; // grip distance from the shoulder
    let bx = 0;
    let by = 0;
    let sqx = 1;
    let sqy = 1;
    let faceLeft: boolean | undefined = !right;
    // Mirror the sweep for a hero facing left, so the first slash always comes down from above.
    const side = right ? sw.side : -sw.side;
    switch (sw.shape) {
      case "arc": {
        const half = { sword: 1.15, axe: 1.2, scythe: 1.65, spear: 1.4, fist: 0.7, dagger: 0.9, hammer: 1.1 }[sw.kind];
        const a0 = A - side * half;
        const a1 = A + side * half;
        ang = act > 0 ? a0 + (a1 - a0) * out : a0 - side * 0.35 * pre * (sw.windup > 0 ? 1 : 0);
        rad = sw.kind === "scythe" ? 12 : 9;
        bx = ax * 4 * z * Math.sin(act * Math.PI);
        by = ay * 2 * z * Math.sin(act * Math.PI);
        break;
      }
      case "thrust": {
        ang = A + sw.hand * 0.06;
        const back = -0.5;
        ext = act <= 0 ? back * pre : act < 0.35 ? back + (1 - back) * (act / 0.35) : 1 - 0.8 * ((act - 0.35) / 0.65);
        const reach = sw.kind === "spear" ? 18 : sw.kind === "fist" ? 9 : 11;
        ext *= reach;
        rad = 4;
        bx = ax * Math.max(0, ext) * 0.35 * z;
        by = ay * Math.max(0, ext) * 0.2 * z;
        break;
      }
      case "slam": {
        const raised = -Math.PI / 2 - (right ? 0.5 : -0.5);
        const impact = Math.atan2(Math.max(0.35, ay * 0.5 + 0.55), ax);
        if (act <= 0) {
          ang = lerpAngle(A, raised, 1 - Math.pow(1 - pre, 2));
          by = -14 * z * pre;
        } else {
          const e = Math.min(1, Math.pow(act / 0.4, 2));
          ang = lerpAngle(raised, impact, e);
          by = -14 * z * (1 - e);
          if (act > 0.4) {
            const k = 1 - (act - 0.4) / 0.6;
            sqx = 1 + 0.14 * k;
            sqy = 1 - 0.16 * k;
          }
        }
        rad = 8;
        break;
      }
      case "spin": {
        ang = act > 0 ? A + side * Math.PI * 2 * out : A - side * 0.4 * pre;
        rad = 12;
        faceLeft = Math.cos(ang) < 0;
        by = -4 * z * Math.sin(act * Math.PI);
        break;
      }
    }
    if (after > 0) {
      // Settle back after the blow.
      ext *= Math.max(0, 1 - after / 0.12);
    }
    // Shoulder at chest height; daggers and fists alternate hands.
    const perpX = -Math.sin(A);
    const perpY = Math.cos(A);
    const hand = sw.kind === "dagger" || sw.kind === "fist" ? sw.hand * 5 : 0;
    const shx = cam.sx(a.x, a.y) + bx + perpX * hand * z;
    const shy = cam.sy(a.x, a.y, 19) + by + perpY * hand * z * 0.5;
    const gx = shx + (Math.cos(ang) * rad + Math.cos(A) * ext) * z;
    const gy = shy + (Math.sin(ang) * rad * 0.7 + Math.sin(A) * ext * 0.7) * z;
    const alpha = after > 0 ? Math.max(0, 1 - after / 0.12) : 1;
    return { ang, gx, gy, bx, by, sqx, sqy, faceLeft, front: Math.sin(ang) > -0.35, alpha };
  }

  /** The weapon a hero carries between strikes: the equipped melee weapon (fists draw nothing). */
  private heldWeapon(w: World, a: Actor): HeldWeapon | null {
    const st = w.slotOf(a)?.stats;
    if (!st) return null;
    return { kind: weaponKind(st.melee.def), color: st.melee.color, rarity: st.meleeLook.rarity, def: st.melee.def };
  }

  /** Draws the held weapon into the fist of an empty-fist frame, then the fingers over the grip. */
  /**
   * Draws the held weapon into the fist of an empty-fist frame. Seen from behind (ne, n) the
   * weapon is held in front of the hero, so it goes behind the body (`behind` pass); otherwise
   * it is drawn over the body and the fingers are drawn again over the grip.
   */
  private drawGear(h: HeldWeapon, key: string, body: Sprite, sx: number, sy: number, k: number, flip: boolean, a: Actor, behind: boolean) {
    const fist = GEAR_FISTS[key];
    if (!fist || h.kind === "fist") return;
    const view = /_gear_(s|se|ne|n)_/.exec(key)?.[1] ?? "";
    if ((view === "ne" || view === "n") !== behind) return;
    const ws = weaponSprite(h.kind, h.color, h.rarity, h.def);
    if (!ws) return;
    const ctx = this.ctx;
    const gx = sx + (flip ? -fist[0] : fist[0]) * k;
    const gy = sy + fist[1] * k;
    // Side view facing right, angle from the horizontal: blades rest low and forward, clear of
    // the big head; spears lean forward and up past it. Other views turn that; a bob while
    // walking and a jolt up when hit.
    const n = Number(/(\d+)$/.exec(key)?.[1] ?? 1);
    let ang = ({ sword: 0.4, axe: 0.6, hammer: 0.55, spear: -0.5, scythe: 0.3, dagger: 0.3, fist: 0 } as Record<WeaponKind, number>)[h.kind];
    if (view === "s") ang = Math.PI - ang - (ang < 0 ? 0.9 : 0.3); // fist on the image's left: outward to the left
    else if (view === "se") ang += 0.2;
    else if (view === "ne") ang -= 0.7;
    else if (view === "n") ang = -Math.PI / 2 + 0.35;
    if (key.includes("_walk")) ang += Math.sin((n / 8) * Math.PI * 2) * 0.1;
    else if (key.includes("_hit")) ang -= 0.45;
    else if (a.anim === "cast") ang -= 0.4;
    if (flip) ang = Math.PI - ang;
    drawWeapon(ctx, ws, gx, gy, ang, this.cam.zoom, Math.cos(ang) < 0);
    if (behind) return;
    const r = (body.h / body.ss) * 0.075 * k;
    ctx.save();
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.clip();
    drawSprite(ctx, body, sx, sy, k, flip);
    ctx.restore();
  }

  private drawHeld(sw: Swing, p: SwingPose, a: Actor, ownFist = false) {
    const ws = weaponSprite(sw.kind, sw.color, sw.rarity, sw.def);
    if (!ws || p.alpha <= 0) return;
    const ctx = this.ctx;
    const z = this.cam.zoom;
    const fist = FIST_COLOR[a.sprite] ?? "#e9b38b";
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * p.alpha;
    // Daggers and fists: the off hand follows a step behind.
    if (!ownFist && (sw.kind === "dagger" || sw.kind === "fist")) {
      const back = p.ang + 0.6 * (Math.cos(p.ang) < 0 ? -1 : 1);
      const ox = p.gx - Math.cos(p.ang) * 6 * z;
      const oy = p.gy + 3 * z;
      if (sw.kind === "dagger") drawWeapon(ctx, ws, ox, oy, back, z, Math.cos(back) < 0);
      drawFist(ctx, ox, oy, z * (sw.kind === "fist" ? 1.25 : 1), fist);
    }
    if (sw.kind !== "fist") drawWeapon(ctx, ws, p.gx, p.gy, p.ang, z, Math.cos(p.ang) < 0);
    if (!ownFist) drawFist(ctx, p.gx, p.gy, z * (sw.kind === "fist" ? 1.25 : 1), fist);
    ctx.globalAlpha = prev;
  }

  /** Elite trait name above the bar, so the player knows the counter (e.g. "Gepanzert"). */
  private drawNpcName(a: Actor) {
    const cam = this.cam;
    const ctx = this.ctx;
    const top = (a as Actor & { _top?: number })._top ?? cam.sy(a.x, a.y) - 60 * cam.zoom;
    ctx.font = `700 ${Math.round((Math.max(12, Math.round(13 * cam.zoom))) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2b1a0e";
    const x = cam.sx(a.x, a.y);
    const y = top - 6 * cam.zoom;
    ctx.strokeText(a.title!, x, y);
    ctx.fillStyle = "#ffe9a8";
    ctx.fillText(a.title!, x, y);
  }

  private drawEliteName(a: Actor) {
    const affix = Object.values(AFFIXES).find((x) => x.color === a.aura);
    if (!affix && !a.title) return;
    const cam = this.cam;
    const ctx = this.ctx;
    const top = (a as Actor & { _top?: number })._top ?? cam.sy(a.x, a.y) - 60 * cam.zoom;
    const fs = Math.max(12, Math.round(13 * cam.zoom));
    ctx.font = `700 ${Math.round((fs) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2b1a0e";
    const label = a.title ? (affix ? `${a.title} · ${tr(affix.name)}` : a.title) : tr(affix!.name);
    const x = cam.sx(a.x, a.y);
    const y = top - 12 * cam.zoom;
    ctx.strokeText(label, x, y);
    ctx.fillStyle = a.aura!;
    ctx.fillText(label, x, y);
  }

  private drawHpBar(a: Actor) {
    const cam = this.cam;
    const ctx = this.ctx;
    const top = (a as Actor & { _top?: number })._top ?? cam.sy(a.x, a.y) - 60 * cam.zoom;
    const wdt = Math.max(28, 36 * a.scale) * cam.zoom;
    const x = cam.sx(a.x, a.y) - wdt / 2;
    const y = top - 8 * cam.zoom;
    const hh = Math.max(4, 5 * cam.zoom);
    ctx.fillStyle = "#2b1a0e";
    ctx.fillRect(x - 1, y - 1, wdt + 2, hh + 2);
    ctx.fillStyle = "#5a1a14";
    ctx.fillRect(x, y, wdt, hh);
    ctx.fillStyle = a.team === 0 ? "#5fd06a" : "#e04a3a";
    ctx.fillRect(x, y, (wdt * Math.max(0, a.hp)) / a.maxHp, hh);
  }

  /** Short glints drifting over open water (as in Siege). */
  private waterSparkles(w: World) {
    const ctx = this.ctx;
    const cam = this.cam;
    const b = cam.visible(0);
    const m = w.map;
    ctx.fillStyle = "rgba(220,240,255,.5)";
    for (let i = 0; i < 60; i++) {
      const ph = (this.time * 0.4 + i * 0.137) % 1;
      const seed = Math.floor(this.time * 0.4 + i * 0.137);
      const x = b.x0 + (((i * 7919 + seed * 104729) % 1000) / 1000) * (b.x1 - b.x0);
      const y = b.y0 + (((i * 6271 + seed * 7727) % 1000) / 1000) * (b.y1 - b.y0);
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h || m.ground[ty * m.w + tx] !== "water") continue;
      ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.6;
      ctx.fillRect(cam.sx(x, y) - 3 * cam.zoom, cam.sy(x, y), 6 * cam.zoom, 1.2);
    }
    ctx.globalAlpha = 1;
  }

  private drawPickup(p: { x: number; y: number; kind: string; item?: { def: string; rarity: string }; z: number; t: number }) {
    const ctx = this.ctx;
    const cam = this.cam;
    const bob = Math.sin(this.time * 4 + p.x) * 3 + p.z * 8;
    switch (p.kind) {
      case "taler":
        // a small pile of coins on the ground, bobbing gently
        if (!this.spriteAt("gold_pile", p.x, p.y, 1.54, 1, false, 2 + bob * 0.5)) this.spriteAt("coins2", p.x, p.y, 1.3, 1, false, 2 + bob * 0.5);
        break;
      case "splitter":
        this.spriteAt("relic_kronkorken", p.x, p.y, 0.9, 1, false, 8 + bob);
        break;
      case "arrows":
        this.spriteAt("proj_arrow_0", p.x, p.y, 2.1, 1, false, 8 + bob);
        this.spriteAt("proj_arrow_0", p.x + 0.12, p.y - 0.12, 2.1, 1, false, 16 + bob);
        break;
      case "food":
        this.spriteAt("relic_wurstbrot", p.x, p.y, 1.1, 1, false, 8 + bob);
        break;
      case "item": {
        const rar = p.item?.rarity ?? "common";
        const sx = cam.sx(p.x, p.y);
        const sy = cam.sy(p.x, p.y);
        const beam = rar !== "common" ? pixelArt(`lootbeam_${rar}`) : null;
        if (beam) {
          // Loot beam in rarity colour (pixel sprite).
          ctx.globalAlpha = 0.75 + Math.sin(this.time * 3) * 0.2;
          drawSprite(ctx, beam, sx, sy, cam.zoom);
          ctx.globalAlpha = 1;
        }
        const pool = pixelArt(`lootglow_${rar}`);
        if (pool) drawSprite(ctx, pool, sx, sy, cam.zoom);
        const painted = p.item ? itemIconImage(p.item.def, p.item.rarity) : null;
        if (painted && (!(painted instanceof HTMLImageElement) || (painted.complete && painted.naturalWidth))) {
          // Painted icon floating upright and bobbing above its rarity glow, like a card.
          const s = 52 * cam.zoom;
          ctx.drawImage(painted, sx - s / 2, cam.sy(p.x, p.y, 10 + bob) - s / 2, s, s);
        } else {
          const icon = (p.item && ITEM_ICONS[p.item.def]) || "item_chainSword";
          this.spriteAt(icon, p.x, p.y, 1.1, 1, false, 10 + bob);
        }
        break;
      }
    }
  }

  private drawProjectile(p: { x: number; y: number; vx: number; vy: number; sprite: string; lob?: { t: number; dur: number }; el: string; tint?: string }) {
    const cam = this.cam;
    const ctx = this.ctx;
    const f = Math.floor(this.time * 12) % 4;
    let key = `${p.sprite}_${f}`;
    if (!sprite(key)) key = `${p.sprite}_0`;
    const s = sprite(key);
    let z = 22;
    if (p.lob) {
      const t = Math.min(1, p.lob.t / p.lob.dur);
      z = 22 + Math.sin(t * Math.PI) * 90;
    }
    const sx = cam.sx(p.x, p.y);
    const sy = cam.sy(p.x, p.y, z);
    if (!s) return;
    const ang = p.lob ? this.time * 8 : Math.atan2((p.vx + p.vy) / 2, p.vx - p.vy);
    if (p.tint) {
      // Upgraded hero arrow: a short trail in its rarity or element colour.
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const bx = cam.sx(p.x - (p.vx / sp) * 2.4, p.y - (p.vy / sp) * 2.4);
      const by = cam.sy(p.x - (p.vx / sp) * 2.4, p.y - (p.vy / sp) * 2.4, z);
      ctx.save();
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.85;
      const tr = pixelArt(`trail_${p.tint.replace("#", "").toLowerCase()}`) ?? pixelArt("trail_ffffff");
      if (tr) {
        // Pixel trail: the sprite's 40 art px are stretched to the length of the trail.
        const len = Math.hypot(sx - bx, sy - by) || 1;
        ctx.translate(sx, sy);
        ctx.rotate(Math.atan2(sy - by, sx - bx));
        ctx.scale(len / 40, cam.zoom);
        drawSprite(ctx, tr, 0, 0, 1);
      }
      ctx.restore();
    }
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    const halo = p.el !== "phys" && !p.sprite.includes("arrow");
    if (p.tint) ctx.filter = `drop-shadow(0 0 ${5 * cam.zoom}px ${p.tint})`;
    drawSprite(ctx, halo ? withFx(s, [`glow:${glow(p.el, 0.8)}`]) : s, 0, 0, cam.zoom * 0.9);
    ctx.restore();
  }

  private drawFx(f: { x: number; y: number; z: number; key: string; t: number; dur: number; scale: number; ground?: boolean }) {
    const n = Math.min(4, Math.floor((f.t / f.dur) * 5));
    const alpha = f.t > f.dur * 0.7 ? 1 - (f.t - f.dur * 0.7) / (f.dur * 0.3) : 1;
    if (f.ground) {
      const cam = this.cam;
      const s = sprite(`${f.key}_${n}`);
      if (!s) return;
      this.ctx.save();
      this.ctx.globalAlpha = alpha * 0.9;
      this.ctx.translate(cam.sx(f.x, f.y), cam.sy(f.x, f.y));
      this.ctx.scale(1, 0.55);
      drawSprite(this.ctx, { ...s, ay: s.h / 2, ax: s.w / 2 }, 0, 0, cam.zoom * f.scale);
      this.ctx.restore();
      return;
    }
    this.spriteAt(`${f.key}_${n}`, f.x, f.y, f.scale, alpha, false, f.z);
  }

  private drawZone(x: number, y: number, r: number, el: string, alpha: number) {
    const cam = this.cam;
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.ellipse(cam.sx(x, y), cam.sy(x, y), r * 32 * cam.zoom * 1.41, r * 16 * cam.zoom * 1.41, 0, 0, Math.PI * 2);
    ctx.fillStyle = glow(el, alpha);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = glow(el, Math.min(1, alpha + 0.3));
    ctx.stroke();
  }

  private drawTelegraph(t: { x: number; y: number; r: number; t: number; dur: number; kind: string; dx?: number; dy?: number; len?: number; color?: string }) {
    const cam = this.cam;
    const ctx = this.ctx;
    const f = Math.min(1, t.t / t.dur);
    ctx.save();
    if (t.kind === "circle") {
      const rx = t.r * 32 * cam.zoom * 1.41;
      const ry = t.r * 16 * cam.zoom * 1.41;
      const sx = cam.sx(t.x, t.y);
      const sy = cam.sy(t.x, t.y);
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = t.color ?? "rgba(224,60,40,.18)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = t.color ? t.color.replace(/[\d.]+\)$/, "0.9)") : "rgba(255,90,60,.85)";
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx * f, ry * f, 0, 0, Math.PI * 2);
      ctx.fillStyle = t.color ?? "rgba(255,80,50,.3)";
      ctx.fill();
    } else {
      const len = t.len ?? 6;
      const ex = t.x + (t.dx ?? 0) * len;
      const ey = t.y + (t.dy ?? 0) * len;
      ctx.lineCap = "round";
      ctx.lineWidth = t.r * 2 * 22 * cam.zoom;
      ctx.strokeStyle = "rgba(224,60,40,.22)";
      ctx.beginPath();
      ctx.moveTo(cam.sx(t.x, t.y), cam.sy(t.x, t.y));
      ctx.lineTo(cam.sx(ex, ey), cam.sy(ex, ey));
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,80,50,.4)";
      ctx.beginPath();
      ctx.moveTo(cam.sx(t.x, t.y), cam.sy(t.x, t.y));
      ctx.lineTo(cam.sx(t.x + (ex - t.x) * f, t.y + (ey - t.y) * f), cam.sy(t.x + (ex - t.x) * f, t.y + (ey - t.y) * f));
      ctx.stroke();
    }
    ctx.restore();
  }

  private ghosts: { x: number; y: number; key: string; mirror: boolean; scale: number; life: number }[] = [];

  // ---------- travel catapult (fast travel in Lande unter, render only) ----------

  /** Catapult shots (world position, start time) and heroes flying up or dropping in. */
  private shots: { x: number; y: number; t0: number }[] = [];
  private flights = new WeakMap<Actor, { t0: number; up: boolean }>();
  private landings: { x: number; y: number; t0: number }[] = [];

  /** The catapult at (x, y) throws; the given heroes fly up off screen after the arm swings. */
  launch(x: number, y: number, heroes: Actor[]) {
    this.shots.push({ x, y, t0: this.time });
    for (const h of heroes) this.flights.set(h, { t0: this.time + CATA_ARM, up: true });
  }

  /** Heroes drop in from the sky (onto the hay by the catapult they were thrown to). */
  dropIn(heroes: Actor[]) {
    for (const h of heroes) {
      this.flights.set(h, { t0: this.time, up: false });
      this.landings.push({ x: h.x, y: h.y, t0: this.time + CATA_DROP });
    }
  }

  /** Height above ground in screen px (unzoomed) of a hero in flight, 0 when on the ground. */
  private flightLift(a: Actor): number {
    const f = this.flights.get(a);
    if (!f) return 0;
    const t = this.time - f.t0;
    if (f.up) {
      if (t > 3) this.flights.delete(a);
      return t <= 0 ? 0 : Math.min(900, 900 * (t / CATA_FLY) ** 1.6);
    }
    if (t >= CATA_DROP) {
      this.flights.delete(a);
      return 0;
    }
    return 700 * (1 - t / CATA_DROP) ** 2;
  }

  /** The travel catapult: crew idles; on a shot the arm swings (attack frames). Hay to land in beside it. */
  private drawTravelCatapult(x: number, y: number, k: number) {
    this.spriteAt("hay", x + 1, y - 1, k * 0.8);
    const shot = this.shots.find((s) => Math.abs(s.x - x) < 1.5 && Math.abs(s.y - y) < 1.5 && this.time - s.t0 < CATA_SHOT);
    const f = shot ? Math.min(4, 1 + Math.floor(((this.time - shot.t0) / CATA_SHOT) * 4)) : 1 + (Math.floor(this.time * 2) % 4);
    if (!this.spriteAt(shot ? `catapult_attack${f}` : `catapult_idle${f}`, x, y, k * 1.25)) this.spriteAt("wegkreuz", x, y, k);
  }

  /** Name over each travel catapult, so one knows what it is for. */
  private drawCatapultLabels(w: World, inView: (x: number, y: number) => boolean) {
    const cam = this.cam;
    const ctx = this.ctx;
    ctx.font = `700 ${Math.round((Math.max(14, Math.round(16 * cam.zoom))) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2b1a0e";
    ctx.fillStyle = "#ffe9a8";
    for (const s of w.story?.shrines ?? []) {
      if (!inView(s.x, s.y)) continue;
      const text = s.id === VILLAGE_SHRINE ? tr({ de: "Reisekatapult", en: "Travel catapult" }) : tr({ de: "Reisekatapult · zum Dorf", en: "Travel catapult · to the village" });
      const lx = cam.sx(s.x, s.y);
      const ly = cam.sy(s.x, s.y) - 84 * cam.zoom;
      ctx.strokeText(text, lx, ly);
      ctx.fillText(text, lx, ly);
    }
  }

  /** A puff of straw dust where a hero lands. */
  private drawLandings() {
    const puff = pixelArt("airpuff");
    this.landings = this.landings.filter((l) => this.time - l.t0 < 0.45);
    if (!puff) return;
    for (const l of this.landings) {
      const t = this.time - l.t0;
      if (t < 0) continue;
      const p = t / 0.45;
      this.ctx.globalAlpha = 1 - p;
      drawSprite(this.ctx, puff, this.cam.sx(l.x, l.y), this.cam.sy(l.x, l.y), this.cam.zoom * (1 + p * 1.6));
    }
    this.ctx.globalAlpha = 1;
    this.shots = this.shots.filter((s) => this.time - s.t0 < CATA_SHOT);
  }
  private ghostAcc = 0;

  private drawGhost(g: { x: number; y: number; key: string; mirror: boolean; scale: number; life: number }) {
    const s = sprite(g.key);
    if (!s) return;
    const ctx = this.ctx;
    const cam = this.cam;
    ctx.save();
    ctx.globalAlpha = (g.life / 0.22) * 0.45;
    drawSprite(ctx, withFx(s, ["ghost"]), cam.sx(g.x, g.y), cam.sy(g.x, g.y), cam.zoom * g.scale, s.faceLeft ? !g.mirror : g.mirror);
    ctx.restore();
  }

  private lastCharge = new WeakMap<object, number>();
  private lastShootCd = new WeakMap<object, number>();
  private bowSnaps: { slot: HeroSlot; t: number; aim: { x: number; y: number }; charge: number }[] = [];

  /** Bow draw on the ground: a ring filling up and an aim cone that closes as the bow is drawn. */
  private drawChargeGround(a: Actor, charge: number, aim: { x: number; y: number }) {
    const cam = this.cam;
    const ctx = this.ctx;
    const full = charge >= 1;
    const pulse = full ? 0.5 + 0.5 * Math.sin(this.time * 14) : 0;
    const col = full ? "#ffd43a" : "#fff6dc";
    const P = (x: number, y: number): [number, number] => [cam.sx(x, y), cam.sy(x, y)];
    const line = (pts: [number, number][], outer: number, inner: number, c: string) => {
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.strokeStyle = "#2b1a0e";
      ctx.lineWidth = outer * cam.zoom;
      ctx.stroke();
      ctx.strokeStyle = c;
      ctx.lineWidth = inner * cam.zoom;
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Ring under the feet, filling clockwise from the aim side.
    const r = 0.62 + pulse * 0.06;
    const base = Math.atan2(aim.y, aim.x);
    const steps = 36;
    const n = Math.max(1, Math.round(steps * charge));
    const ring: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const ang = base + Math.PI + (i / steps) * Math.PI * 2;
      ring.push(P(a.x + Math.cos(ang) * r, a.y + Math.sin(ang) * r));
    }
    ctx.globalAlpha = 0.9;
    line(ring, 6, 3 + pulse * 1.5, col);
    // Aim cone: wide and faint when tapped, a single bright line when fully drawn.
    const spread = (1 - charge) * 0.26;
    const len = 2.2 + charge * 4.3;
    const ox = a.x + aim.x * 0.9;
    const oy = a.y + aim.y * 0.9;
    for (const side of spread > 0.01 ? [-1, 1] : [0]) {
      const ang = base + side * spread;
      const ex = a.x + Math.cos(ang) * len;
      const ey = a.y + Math.sin(ang) * len;
      ctx.globalAlpha = 0.3 + charge * 0.5;
      line([P(ox, oy), P(ex, ey)], full ? 6 : 4, full ? 3 : 1.6, col);
    }
    if (full) {
      // Arrowhead chevron at the end of the line.
      const ex = a.x + aim.x * len;
      const ey = a.y + aim.y * len;
      const bx = -aim.x * 0.45;
      const by = -aim.y * 0.45;
      const px = -aim.y * 0.3;
      const py = aim.x * 0.3;
      ctx.globalAlpha = 0.85;
      line([P(ex + bx + px, ey + by + py), P(ex, ey), P(ex + bx - px, ey + by - py)], 7, 3.5, col);
    }
    ctx.restore();
  }

  /**
   * The bow in the hero's hands, drawn in the HerpDerp way (dark outline, bright fill): limbs bend
   * and the string pulls back with the draw, the nocked arrow follows. snap > 0 is the moment
   * after the release: the string twangs and the bow springs back.
   */
  private drawBow(a: Actor, charge: number, aim: { x: number; y: number }, _wood: string, snap: number, snapCharge = 0, look?: WeaponLook, def?: string) {
    const rim = rimColor(look?.rarity);
    const glint = look && look.elLevel > 0 ? ELEMENT_TRAIL[look.el] ?? rim : rim;
    const cam = this.cam;
    const ctx = this.ctx;
    const z = cam.zoom;
    const full = charge >= 1;
    // Screen-space aim direction and its normal.
    let dx = cam.sx(a.x + aim.x, a.y + aim.y) - cam.sx(a.x, a.y);
    let dy = cam.sy(a.x + aim.x, a.y + aim.y) - cam.sy(a.x, a.y);
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    const nx = -dy;
    const ny = dx;
    const jitter = full ? Math.sin(this.time * 70) * 0.8 * z : 0;
    // Grip: in front of the chest, pushed out along the aim.
    const gx = cam.sx(a.x, a.y) + dx * 24 * z + nx * jitter;
    const gy = cam.sy(a.x, a.y, 20) + dy * 24 * z + ny * jitter;
    const half = 26 * z;
    const draw = snap > 0 ? 0 : Math.min(1, charge);
    // Limb tips bend back as the bow is drawn (and overshoot forward on the snap).
    const bend = (5 + draw * 7 - (snap > 0 ? snap * snapCharge * 6 : 0)) * z;
    const tip = (s: number): [number, number] => [gx + nx * half * s - dx * bend, gy + ny * half * s - dy * bend];
    const t1 = tip(1);
    const t2 = tip(-1);
    // Nock: pulled back with the draw; vibrates after the release.
    const pull = (4 + draw * 20) * z;
    const twang = snap > 0 ? Math.sin(snap * 60) * snap * 7 * z : 0;
    const nk: [number, number] = [gx - dx * pull + nx * twang, gy - dy * pull + ny * twang];
    const art = rangedArtOf(def);
    const rs = rangedSprite(art);
    if (rs && (art === "crossbow" || art === "sling")) {
      this.drawRangedArt(art, rs, a, dx, dy, charge, snap, glint ?? undefined);
      return;
    }
    // Painted bow: two halves bent back around the grip, the string runs between their tips.
    const bowArt = rs
      ? (() => {
          const k = z / rs.res;
          const beta = Math.atan2((draw * 7 - (snap > 0 ? snap * snapCharge * 6 : 0)) * z, half);
          const place = (p: [number, number], rot: number): [number, number] => {
            const u = p[0] - rs.grip[0];
            const v = p[1] - rs.grip[1];
            const ru = u * Math.cos(rot) - v * Math.sin(rot);
            const rv = u * Math.sin(rot) + v * Math.cos(rot);
            return [gx + (dx * ru + nx * rv) * k, gy + (dy * ru + ny * rv) * k];
          };
          return { k, beta, top: place(rs.tipTop, -beta), bot: place(rs.tipBot, beta) };
        })()
      : null;
    if (bowArt) {
      t1[0] = bowArt.top[0];
      t1[1] = bowArt.top[1];
      t2[0] = bowArt.bot[0];
      t2[1] = bowArt.bot[1];
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = snap > 0 ? Math.min(1, snap * 2.5) : 1;
    // String.
    ctx.beginPath();
    ctx.moveTo(t1[0], t1[1]);
    ctx.lineTo(nk[0], nk[1]);
    ctx.lineTo(t2[0], t2[1]);
    ctx.strokeStyle = "#2b1a0e";
    ctx.lineWidth = 3.2 * z;
    ctx.stroke();
    ctx.strokeStyle = full ? "#fff1a0" : rim ?? "#f3ead2";
    ctx.lineWidth = (rim ? 1.9 : 1.4) * z;
    ctx.stroke();
    // Nocked arrow, tail on the string.
    if (snap <= 0) {
      const s = sprite("proj_arrow_0");
      const ang = Math.atan2(dy, dx);
      const len = 38 * z;
      const ax = nk[0] + dx * len * 0.5;
      const ay = nk[1] + dy * len * 0.5;
      if (s) {
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        if (full) ctx.filter = `drop-shadow(0 0 ${4 * z}px ${glint ?? "#ffd43a"})`;
        // Upgraded bows: the arrow tip glows more the further the string is drawn.
        else if (glint && draw > 0.05) ctx.filter = `drop-shadow(0 0 ${(1 + draw * 4) * z}px ${glint})`;
        drawSprite(ctx, s, 0, 0, z * 1.25);
        ctx.restore();
      }
    }
    if (bowArt && rs) {
      for (const [rot, top] of [[-bowArt.beta, true], [bowArt.beta, false]] as const) {
        ctx.save();
        ctx.translate(gx, gy);
        ctx.transform(dx, dy, nx, ny, 0, 0);
        ctx.rotate(rot);
        ctx.scale(bowArt.k, bowArt.k);
        ctx.beginPath();
        ctx.rect(-rs.grip[0] - 2, top ? -rs.grip[1] - 2 : 0, rs.img.width + 4, rs.grip[1] + 2 + (top ? 0 : rs.img.height));
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(rs.img, -rs.grip[0], -rs.grip[1]);
        ctx.restore();
      }
    }
    // Fully drawn: a twinkle at the arrow tip.
    if (full && snap <= 0) {
      const tx = nk[0] + dx * 38 * z;
      const ty = nk[1] + dy * 38 * z;
      const tw = pixelArt(`twinkle_${Math.floor(this.time * 16) % 4}`);
      if (tw) drawSprite(ctx, tw, tx, ty, z);
    }
    // Release: a puff of air leaving the bow.
    if (snap > 0) {
      const f = 1 - snap;
      ctx.globalAlpha = snap * 0.8;
      const puff = pixelArt("airpuff");
      if (puff) {
        ctx.translate(gx + dx * (8 + f * 20) * z, gy + dy * (8 + f * 20) * z);
        ctx.rotate(Math.atan2(dy, dx));
        drawSprite(ctx, puff, 0, 0, z * (0.7 + f * 0.6));
      }
    }
    ctx.restore();
  }

  /**
   * Painted crossbow and sling. The crossbow points along the aim (kept upright), a bolt lies on
   * the rail until it fires and it kicks back on the shot. The sling whirls while held and
   * flicks forward on the throw.
   */
  private drawRangedArt(art: "crossbow" | "sling", rs: RangedSprite, a: Actor, dx: number, dy: number, charge: number, snap: number, glint: string | undefined) {
    const cam = this.cam;
    const ctx = this.ctx;
    const z = cam.zoom;
    const k = z / rs.res;
    const up = dx < 0 ? -1 : 1;
    const nx = -dy * up;
    const ny = dx * up;
    ctx.save();
    ctx.globalAlpha = snap > 0 ? Math.min(1, snap * 2.5) : 1;
    ctx.imageSmoothingEnabled = true;
    if (art === "crossbow") {
      const kick = snap > 0 ? snap * 6 * z : 0;
      const gx = cam.sx(a.x, a.y) + dx * (16 * z - kick);
      const gy = cam.sy(a.x, a.y, 18) + dy * (16 * z - kick);
      const hx = rs.img.width * 0.3;
      const hy = rs.img.height * 0.5;
      ctx.translate(gx, gy);
      ctx.transform(dx, dy, nx, ny, 0, 0);
      ctx.scale(k, k);
      ctx.drawImage(rs.img, -hx, -hy);
      const bolt = sprite("proj_arrow_0");
      if (bolt && snap <= 0) {
        ctx.scale(1 / k, 1 / k);
        if (glint && charge > 0.05) ctx.filter = `drop-shadow(0 0 ${(1 + charge * 3) * z}px ${glint})`;
        drawSprite(ctx, bolt, rs.img.width * 0.42 * k, -rs.img.height * 0.06 * k, z);
      }
    } else {
      // Sling: hangs from the hand at its loop (top centre of the picture).
      const hx = cam.sx(a.x, a.y) + dx * 12 * z;
      const hy = cam.sy(a.x, a.y, 22) + dy * 12 * z;
      const whirl = snap > 0 ? Math.atan2(dy, dx) - Math.PI / 2 : this.time * (charge > 0 ? 18 : 3) ;
      ctx.translate(hx, hy);
      ctx.rotate(snap > 0 ? whirl : Math.sin(whirl) * (charge > 0 ? Math.PI : 0.25));
      ctx.scale(k, k);
      ctx.drawImage(rs.img, -rs.img.width / 2, -2);
    }
    ctx.restore();
  }

  /** Melee trail, shaped by the strike: sweeping arc, thrust streak, ground ring or full spin. */
  private drawSwoosh(fx: AttackFx, h: Actor) {
    const cam = this.cam;
    const ctx = this.ctx;
    const dur = fx.dur || 0.22;
    const p = Math.min(1, Math.max(0, 1 - fx.t / dur)); // 0 at the start, 1 at the end
    const fade = Math.max(0, fx.t / dur);
    const z = 22;
    const P = (x: number, y: number, zz = z): [number, number] => [cam.sx(x, y), cam.sy(x, y, zz)];
    // Upgrades show in the trail: a rim in the rarity colour, an element core that gets
    // stronger with the enchantment level, a wider trail from +3 reforges on, sparks for epic
    // and legendary, and a running glint for legendary.
    const rim = rimColor(fx.rarity);
    const elCore = fx.elLv && fx.el && ELEMENT_TRAIL[fx.el] ? tintTowards(ELEMENT_TRAIL[fx.el], 0.75 - fx.elLv * 0.25) : null;
    const wide = (fx.forge ?? 0) >= 3 ? 1.25 : 1;
    const sparky = fx.rarity === "epic" || fx.rarity === "relic";
    const stroke = (pts: [number, number][], outer: number, inner: number, core = "#fff6dc") => {
      if (pts.length < 2) return;
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.strokeStyle = "#2b1a0e";
      ctx.lineWidth = (outer * wide + (rim ? 5 : 0)) * cam.zoom;
      ctx.stroke();
      if (rim) {
        ctx.strokeStyle = rim;
        ctx.lineWidth = (inner * wide + 5) * cam.zoom;
        ctx.stroke();
      }
      ctx.strokeStyle = elCore ?? core;
      ctx.lineWidth = inner * wide * cam.zoom;
      ctx.stroke();
      if (fx.rarity === "relic") {
        // Legendary glint: a short bright run along the newest part of the trail.
        const n = pts.length;
        const from = Math.max(0, n - 4);
        ctx.beginPath();
        for (let i = from; i < n; i++) (i === from ? ctx.moveTo : ctx.lineTo).call(ctx, pts[i][0], pts[i][1]);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1.5, inner * 0.35) * cam.zoom;
        ctx.stroke();
      }
    };
    const sparks = (x: number, y: number) => {
      // Painted effects at the head of the strike: the element of the enchantment (stronger
      // per level), sparks in the rarity colour for epic, and the glint for legendary.
      const elFx: UpFx | null = fx.elLv && fx.el ? ({ fire: "fire", ice: "ice", lightning: "bolt" } as Record<string, UpFx>)[fx.el] ?? null : null;
      if (elFx) drawUpFx(ctx, elFx, p, x, y, (26 + fx.elLv! * 8) * cam.zoom, null, 0.55 + fx.elLv! * 0.15);
      if (!sparky) return;
      const col = rim ?? "#fff6b0";
      drawUpFx(ctx, "spark", p, x, y, 40 * cam.zoom, col);
      if (fx.rarity === "relic") drawUpFx(ctx, "glint", Math.min(1, p * 1.3), x, y - 8 * cam.zoom, 46 * cam.zoom);
    };
    const strip = fxStrip(fx.shape);
    if (strip) {
      // Painted effect frames: oriented along the aim, sized to the strike's reach.
      const [hx, hy] = P(h.x, h.y);
      const [ex, ey] = P(h.x + Math.cos(fx.dir) * fx.range, h.y + Math.sin(fx.dir) * fx.range);
      const len = Math.hypot(ex - hx, ey - hy) || 1;
      const A = Math.atan2(ey - hy, ex - hx);
      const left = Math.cos(A) < 0;
      const opt = { tint: elCore, glow: rim };
      const f = 1 - fade;
      switch (fx.shape) {
        case "thrust": {
          const k = cam.zoom * Math.min(2.2, Math.max(1.3, len / cam.zoom / strip.w)) * wide;
          drawFxFrame(ctx, "thrust", strip, f, hx + Math.cos(A) * 6 * cam.zoom, hy + Math.sin(A) * 6 * cam.zoom, A, k, left, { ...opt, anchorX: 0 });
          sparks(ex, ey);
          break;
        }
        case "slam": {
          const [gx, gy] = P(h.x + Math.cos(fx.dir) * fx.range, h.y + Math.sin(fx.dir) * fx.range, 0);
          const k = cam.zoom * 1.8 * Math.min(1.4, Math.max(0.8, fx.radius / 1.7)) * wide;
          drawFxFrame(ctx, "slam", strip, f, gx, gy - (strip.h * k) / 2 + 3 * k, 0, k, false, opt);
          sparks(gx - 20 * cam.zoom, gy);
          sparks(gx + 20 * cam.zoom, gy);
          break;
        }
        case "spin": {
          const k = cam.zoom * 1.7 * wide;
          drawFxFrame(ctx, "spin", strip, f, hx, hy + 2 * cam.zoom, 0, k, fx.side < 0, opt);
          break;
        }
        default: {
          const k = cam.zoom * 1.6 * wide;
          const d = Math.min(len * 0.55, strip.w * k * 0.45);
          // Side view: the swoosh lies across the aim; a backhand runs the other way.
          drawFxFrame(ctx, "arc", strip, f, hx + Math.cos(A) * d, hy + Math.sin(A) * d - 4 * cam.zoom, A, k, left !== fx.side < 0, opt);
          sparks(ex, ey);
        }
      }
      return;
    }
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    switch (fx.shape) {
      case "thrust": {
        // A streak shooting out along the aim, then thinning away.
        const cx = Math.cos(fx.dir);
        const cy = Math.sin(fx.dir);
        const reach = fx.range * Math.min(1, 0.4 + p * 1.8);
        const tail = fx.range * Math.max(0.15, p * 0.7);
        ctx.globalAlpha = 0.9 * Math.min(1, fade * 1.6);
        stroke([P(h.x + cx * tail, h.y + cy * tail), P(h.x + cx * reach, h.y + cy * reach)], 10 * fade + 4, 6 * fade + 2);
        // Spark at the tip.
        const [tx, ty] = P(h.x + cx * reach, h.y + cy * reach);
        const ball = pixelArt("lightball");
        if (ball) drawSprite(ctx, ball, tx, ty, ((3 + 5 * fade) / 5) * cam.zoom);
        sparks(tx, ty);
        break;
      }
      case "slam": {
        // Expanding shock ring on the ground plus a downward streak.
        const cx = h.x + Math.cos(fx.dir) * fx.range;
        const cy = h.y + Math.sin(fx.dir) * fx.range;
        const r = fx.radius * (0.35 + 0.65 * Math.sqrt(p));
        const pts: [number, number][] = [];
        for (let i = 0; i <= 28; i++) {
          const a = (i / 28) * Math.PI * 2;
          pts.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0));
        }
        ctx.globalAlpha = 0.85 * fade;
        stroke(pts, 9 * fade + 3, 5 * fade + 1.5, "#ffe9b0");
        sparks(...pts[7]);
        sparks(...pts[21]);
        if (p < 0.4) {
          ctx.globalAlpha = 1 - p / 0.4;
          stroke([P(cx, cy, 70), P(cx, cy, 4)], 12, 7);
        }
        break;
      }
      default: {
        // Arc or spin: the blade sweeps across, the trail fades from its start.
        const total = (fx.arc * Math.PI) / 180;
        const start = fx.shape === "spin" ? fx.dir : fx.dir - (fx.side * total) / 2;
        const head = Math.min(1, p * 1.7);
        const tailF = Math.max(0, p * 1.7 - 0.6);
        const steps = fx.shape === "spin" ? 30 : 16;
        const pts: [number, number][] = [];
        for (let i = 0; i <= steps; i++) {
          const f = tailF + ((head - tailF) * i) / steps;
          const a = start + fx.side * total * f;
          const r = fx.range * (0.8 + 0.2 * Math.sin(f * Math.PI));
          pts.push(P(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r));
        }
        ctx.globalAlpha = Math.min(1, fade * 1.4) * 0.9;
        stroke(pts, 11, 6, fx.color && fx.color !== "#fff" ? mix(fx.color) : "#fff6dc");
        sparks(...pts[pts.length - 1]);
      }
    }
    ctx.restore();
  }

  private drawDarkness(w: World) {
    const cam = this.cam;
    if (!this.light) this.light = document.createElement("canvas");
    const l = this.light;
    const lw = Math.ceil(cam.w / 2);
    const lh = Math.ceil(cam.h / 2);
    if (l.width !== lw || l.height !== lh) {
      l.width = lw;
      l.height = lh;
    }
    const c = l.getContext("2d")!;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, lw, lh);
    c.fillStyle = "rgba(12,8,24,.78)";
    c.fillRect(0, 0, lw, lh);
    c.globalCompositeOperation = "destination-out";
    const hole = (x: number, y: number, r: number, a = 1) => {
      const sx = cam.sx(x, y) / 2;
      const sy = cam.sy(x, y) / 2;
      const rr = r * 32 * cam.zoom;
      const g = c.createRadialGradient(sx, sy, 0, sx, sy, rr);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(0.6, `rgba(0,0,0,${a * 0.7})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
    };
    hole(w.hero.x, w.hero.y, 7.5);
    for (const s of w.slots) if (s !== w.local && !s.actor.dead) hole(s.actor.x, s.actor.y, 6);
    for (const o of w.objects) if (o.ch === "x" || (o.ch === "*" && o.hp === 2) || (/[1-9]/.test(o.ch) && o.state === 1) || o.ch === "E" || o.ch === "G" || ((o.ch === "Q" || o.ch === "Z") && o.state === 1)) hole(o.x + 0.5, o.y + 0.5, 4.5, 0.85);
    // Lava glows through the dark.
    const vis = cam.visible(3);
    const m = w.map;
    for (let y = Math.max(0, Math.floor(vis.y0)); y <= Math.min(m.h - 1, vis.y1); y += 2)
      for (let x = Math.max(0, Math.floor(vis.x0)); x <= Math.min(m.w - 1, vis.x1); x += 2)
        if (m.ground[y * m.w + x] === "lava") hole(x + 0.5, y + 0.5, 2.2, 0.55);
    for (const p of w.projectiles) if (p.el !== "phys") hole(p.x, p.y, 2, 0.7);
    for (const f of w.fx) {
      if (f.key !== THUNDER_FX) hole(f.x, f.y, 2.5 * f.scale, 0.6);
      else if (flashAt(f.t) > 0) hole(f.x, f.y, 6, 0.7 * flashAt(f.t)); // a strike lights up the night
    }
    for (const p of w.pickups) if (p.kind === "item") hole(p.x, p.y, 1.6, 0.6);
    this.ctx.drawImage(l, 0, 0, cam.w, cam.h);
  }

  /** Light beams from the sun discs over the mirrors (traced here too, so co-op guests see them). */
  private drawBeams(w: World) {
    if (!w.objects.some((o) => o.ch === "G")) return;
    const cam = this.cam;
    const ctx = this.ctx;
    const z = cam.zoom;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const b of traceBeams(w)) {
      const pts = b.pts.map((p) => [cam.sx(p.x, p.y), cam.sy(p.x, p.y, 14)] as const);
      const path = () => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      };
      const flick = 0.85 + 0.15 * Math.sin(this.time * 9);
      ctx.globalCompositeOperation = "lighter";
      for (const [wd, col] of [[14, "rgba(255,200,60,.16)"], [7, "rgba(255,220,110,.4)"], [2.5, "rgba(255,250,220,.95)"]] as const) {
        ctx.lineWidth = wd * z * flick;
        ctx.strokeStyle = col;
        path();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Sandstorm haze, fog banks and lightning flashes over the scene. */
  private drawWeather(w: World) {
    const cam = this.cam;
    const ctx = this.ctx;
    if (hasMod(w, "sandstorm")) {
      const s = stormAt(w.time);
      if (s > 0) {
        ctx.save();
        ctx.fillStyle = `rgba(214,170,100,${0.42 * s})`;
        ctx.fillRect(0, 0, cam.w, cam.h);
        // Streaks blowing downwind.
        ctx.strokeStyle = `rgba(255,236,190,${0.5 * s})`;
        ctx.lineWidth = 2;
        const n = 70;
        for (let i = 0; i < n; i++) {
          const seed = (i * 9301 + 49297) % 233280;
          const y = ((seed / 233280) * cam.h + i * 13) % cam.h;
          const x = ((this.time * (600 + (i % 7) * 90) + seed) % (cam.w + 200)) - 100;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 40 + (i % 5) * 12, y + 6);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    if (hasMod(w, "fog")) {
      // Thick fog everywhere except a clear ring around the hero.
      const h = w.hero;
      const x = cam.sx(h.x, h.y);
      const y = cam.sy(h.x, h.y);
      const r = 7 * 32 * cam.zoom;
      const g = ctx.createRadialGradient(x, y, r * 0.35, x, y, r);
      const drift = 0.04 * Math.sin(this.time * 0.6);
      g.addColorStop(0, "rgba(226,232,240,0)");
      g.addColorStop(0.6, `rgba(226,232,240,${0.45 + drift})`);
      g.addColorStop(1, `rgba(226,232,240,${0.82 + drift})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cam.w, cam.h);
    }
    // Lightning strikes: bolt from the sky, sparks and a white flash over the whole screen.
    let flash = 0;
    for (const f of w.fx) {
      if (f.key !== THUNDER_FX) continue;
      drawStrike(ctx, cam.sx(f.x, f.y), cam.sy(f.x, f.y), pixelSize(cam.zoom), f.t, strikeSeed(f.x, f.y));
      flash = Math.max(flash, flashAt(f.t));
    }
    if (flash > 0) {
      ctx.fillStyle = `rgba(240,246,255,${0.28 * flash})`;
      ctx.fillRect(0, 0, cam.w, cam.h);
    }
    if (hasMod(w, "thunder")) {
      // Rain.
      ctx.save();
      ctx.strokeStyle = "rgba(190,210,255,.35)";
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 90; i++) {
        const seed = (i * 7919) % 1000;
        const x = (seed / 1000) * cam.w + ((this.time * 120) % 40);
        const y = ((this.time * 900 + seed * 7) % (cam.h + 40)) - 20;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 6, y + 18);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawTexts(w: World) {
    const cam = this.cam;
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    for (const t of w.texts) {
      const a = 1 - Math.max(0, t.t - 0.6) / 0.5;
      const size = Math.round((t.big ? 26 : 19) * Math.max(0.8, cam.zoom));
      ctx.font = `700 ${Math.round((size) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
      ctx.globalAlpha = Math.max(0, a);
      const x = cam.sx(t.x, t.y);
      const y = cam.sy(t.x, t.y, t.z + t.t * 40);
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#2b1a0e";
      const text = msg(t.text);
      ctx.strokeText(text, x, y);
      ctx.fillStyle = t.color;
      ctx.fillText(text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  /** Screen point to world (for mouse aiming). */
  toWorld(px: number, py: number) {
    return this.cam.toWorld(px, py);
  }

  /**
   * Like toWorld, but a point on an enemy's drawn figure gives that enemy's feet. The game
   * picks targets on the ground, while the figure stands up to a few tiles tall above it:
   * without this, a click on an enemy's body or head missed it.
   */
  toWorldAim(px: number, py: number) {
    const e = enemyUnder(this.enemyBoxes, px, py);
    return e ? { x: e.x, y: e.y } : this.cam.toWorld(px, py);
  }
}

function landmarkOf(w: World, o: MapObj): string | null {
  const k = w.map.def.landmarks?.[+o.key.slice(1)] ?? null;
  // A freed post of the open land raises its flag.
  return k === "flag_down" && o.state === 1 ? "flag_up" : k;
}

function glow(el: string, a = 0.35): string {
  const c: Record<string, string> = {
    phys: `rgba(255,240,210,${a})`,
    fire: `rgba(255,120,30,${a})`,
    ice: `rgba(120,200,255,${a})`,
    lightning: `rgba(255,240,90,${a})`,
    holy: `rgba(255,230,140,${a})`,
    arcane: `rgba(190,110,255,${a})`,
    poison: `rgba(140,220,70,${a})`,
  };
  return c[el] ?? c.phys;
}

export { isoX, isoY, wallHeight };

interface HeldWeapon {
  kind: WeaponKind;
  color: string;
  rarity?: string;
  def?: string;
}

interface SwingPose {
  ang: number;
  gx: number;
  gy: number;
  bx: number;
  by: number;
  sqx: number;
  sqy: number;
  faceLeft?: boolean;
  front: boolean;
  alpha: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Angle between a and b along the shorter way round. */
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** A four-pointed sparkle centred on the current origin. */
/** Wood colour of the equipped bow. */
function bowColor(def: string): string {
  const d = ITEMS[def];
  return d && d.slot === "ranged" ? d.color : "#8a5a2b";
}

/** Core colour of an enchanted trail or arrow per element. */
const ELEMENT_TRAIL: Record<string, string> = { fire: "#ff7a1e", ice: "#78c8ff", lightning: "#fff05a" };

/** Rim of an upgraded weapon's trail: the rarity colour from rare on. */
function rimColor(rarity: string | undefined): string | null {
  return rarity === "rare" || rarity === "epic" || rarity === "relic" ? RARITY_COLORS[rarity] : null;
}

/** Mixes a #rrggbb colour towards white by `w` (0 = unchanged, 1 = white). */
function tintTowards(col: string, w: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(col);
  if (!m) return col;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(v + (255 - v) * Math.max(0, Math.min(1, w)));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Light tint of a weapon colour for its trail core. */
function mix(col: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(col);
  if (!m) return "#fff6dc";
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(v + (255 - v) * 0.75);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Wall kinds drawn with the concept 2 wall pieces. */
const W2_KINDS = new Set<string>(["stone", "sandstone", "plaster", "hedge"]);
type W2Span = { door: MapObj; kind: WallKind; axis: "x" | "y"; off: number; wide: boolean; tiles: number; slice: number; tx: number; ty: number; hide: number };

/** Things the player must see; a wall drawn over them is faded. */
const KEEP_VISIBLE = new Set(["E", "L", "Q", "N", "Z", "G", "J", "X", "V", "shrine"]);
/** Part of each that must show, around its foot (world px): half width, top, bottom above the foot. */
const KEEP_BOX: Record<string, [number, number, number]> = {
  // The exit gate (exitArt at 1.25): about 58 px wide, its top about 78 px above the foot.
  E: [29, 78, 4],
  default: [14, 36, 4],
};

/**
 * True when a wall or prop at (x, y) may be drawn over an exit portal: it sorts after the
 * portal (larger x + y), at most `depth` rows in front, within a couple of screen columns.
 * Those are faded so the way out always shows.
 */
export function coversExit(exits: readonly { x: number; y: number }[], x: number, y: number, depth: number): boolean {
  for (const e of exits) {
    const d = x + y - (e.x + e.y);
    const s = x - y - (e.x - e.y);
    if (d >= 0 && d <= depth && Math.abs(s) <= 2 && (d > 0 || s !== 0)) return true;
  }
  return false;
}
