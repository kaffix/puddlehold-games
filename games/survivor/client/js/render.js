// Canvas 2D isometric renderer: grass, scattered props, figures from the HerpDerp sheets,
// projectiles, warnings and effects. Reads the simulation directly; the main loop stores each
// figure's previous position (px, py) so movement is drawn smoothly between steps.
import { asset, frames, fxFrames, blit, toCanvas, assetPending } from './assets.js';
import { HEROES, WEAPONS, EVOLVED, PLAYER_COLORS, REVIVE_TIME, REVIVE_RANGE, OFFER_INVULN } from '../shared/data.js';
import { pickDpr } from './dpr.js';
import { walkStride } from './stride.js';
import { DT } from '../shared/game.js';

// The values a weapon fights with: an evolved one has its own (count, radius), and what is drawn
// must match what hits.
export const weaponDef = (w) => (w.evo ? EVOLVED[w.key] : WEAPONS[w.key]);

const TW = 32, TH = 16; // half a tile in screen px at zoom 1

// Eight screen directions; the sheets carry S, SE, E, NE, N and mirror the rest.
const VIEWS = { s: 's', se: 'se', e: 'e', ne: 'ne', n: 'n', sw: 'se', w: 'e', nw: 'ne' };
const MIRRORED = new Set(['sw', 'w', 'nw']);
const SECTORS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
function headingDir(dx, dy) {
  const sx = dx - dy, sy = (dx + dy) / 2;
  if (Math.hypot(sx, sy) < 1e-6) return null;
  return SECTORS[((Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) % 8) + 8) % 8];
}

// Props on the meadow, by weight. Trees are rarer than bushes and stones.
const PROPS = [
  ['bush', 6], ['bush2', 5], ['rock', 3], ['boulder', 4], ['hay', 2], ['pine', 3], ['oak', 2], ['oak2', 2],
  ['fence', 2], ['woodpile', 1], ['cart_hay', 0.6], ['barrels', 0.8], ['crate', 0.8], ['hedge', 2], ['statue', 0.3],
  ['well', 0.2], ['pillar', 0.4], ['campfire', 0.4], ['sacks', 0.6],
];
const PROP_SUM = PROPS.reduce((s, p) => s + p[1], 0);
const TALL = new Set(['pine', 'oak', 'oak2', 'statue', 'well', 'pillar']);
const DECOR_CELL = 3;

function hash(i, j, s = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// XP gem sprite by value: gem_1 blue .. gem_4 gold (scripts/pixel-sprites.py).
const GEM_TIERS = [1, 3, 8, Infinity];
const gemKey = (v) => `gem_${GEM_TIERS.findIndex((lim) => v <= lim) + 1}`;
// Props that fall from the sky onto their target (keyed by the weapon's fx): sprite, turns while
// falling, angle it lands at, seconds of the fall shown, impact effect, seconds it lies there.
const DROPS = {
  dschinn_goat: { img: 'drop_goat', turns: 1, land: 0, fall: 0.55, impact: 'drop_dust', stay: 0.35 },
  kaveh_hammer: { img: 'drop_hammer', turns: 1, land: 2.3, fall: 0.3, impact: 'drop_dust', stay: 0.25 },
  ibnsina_honey: { img: 'drop_honeypot', turns: 0, land: 0, impact: 'drop_honey', stay: 0 },
  catapult_rock: { img: 'drop_rock', turns: 0.5, land: 0, fall: 0.7, impact: 'drop_dust', stay: 0.4 },
};
// Effect sprites never grow past this, however wide the hit area gets (24.10.2026: on high
// levels the gas clouds hid the whole game). The ring on the ground still shows the real area.
// Death as in every HerpDerp v6 game: fall in 0.4 s, lie still, gone at 1.8 s (heroes stay down).
const DIE_FALL = 0.4;
const HIT_POSE = 0.25;
const HIT_LOCK = 0.8;
const DIE_GONE = 1.8;
const corpseAlpha = (t) => Math.max(0, Math.min(1, 2 * (1 - t / DIE_GONE)));
const FX_MAX = 1.1;
// The three strokes of a melee swing: share of the reach, line width, alpha.
const SWING = [[0.95, 3, 0.9], [0.75, 2, 0.6], [0.55, 2, 0.35]];
const DROP_HEIGHT = 230;
// The Black Knight's look by remaining life (works on guests too): whole, no arms, no legs.
const knightLook = (e) => { const r = e.hp / e.maxHp; return r > 0.67 ? '' : r > 0.34 ? '_p1' : '_p2'; }; // screen px at zoom 1 where a falling prop appears

// Pixel-exact zoom steps for a backing-store ratio (Siege's iso.js), and the one to use: about the
// meadow a 1150 x 680 window shows, never below ~0.6 so figures stay readable on phones.
export const zoomSteps = (dpr) => [0.5, 1, 2].map((p) => p / dpr);
// A raw-quality sprite drawn well below its size: the browser's per-frame filter skips pixels
// and the figure turns grainy, so it is resampled once per device size with the high filter.
function shrunk(img, w, h) {
  const W = Math.round(w), H = Math.round(h);
  if (W >= img.width * 0.75 || W < 1 || H < 1) return img;
  img.shrunk ??= new Map();
  const id = W * 4096 + H;
  let c = img.shrunk.get(id);
  if (!c) {
    if (img.shrunk.size > 6) img.shrunk.clear();
    c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    blit(g, img, 0, 0, W, H);
    img.shrunk.set(id, c);
  }
  return c;
}

export function pickZoom(w, h, dpr) {
  const want = Math.max(0.6, Math.min(1, Math.min(w / 1150, h / 680)));
  let best = zoomSteps(dpr)[0];
  for (const z of zoomSteps(dpr)) if (Math.abs(z - want) < Math.abs(best - want)) best = z;
  return best;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.time = 0;
    this.lag = 0; // solo/host: how far the drawn figures trail the simulation, in seconds
    this.walk = new WeakMap(); // figure -> { p: walk phase, x, y } (HerpDerp v6 stride)
    this.fx = []; // { frames, x, y, t, dur, scale } sprite effects
    this.fellAt = new Map(); // player id -> renderer time the hero fell
    this.landed = []; // fallen props lying a moment before they fade
    this.cones = []; // { x, y, dir, range, arc, t }
    this.rings = []; // expanding sound rings { x, y, r, t }
    this.corpses = [];
    this.numbers = [];
    this.showNumbers = true;
    this.camX = 0; this.camY = 0;
    this.level = 0;
    this.resize();
  }

  // As in Siege: the backing store uses the device pixel ratio, very dense screens a whole-number
  // fraction of it (3 -> 1.5, scaled 2x by the browser), and the zoom sits on a step where one
  // sheet pixel covers exactly half, one or two device pixels. Anything in between draws the
  // pixel art blurry and with uneven pixel columns.
  resize() {
    const real = window.devicePixelRatio || 1;
    this.w = window.innerWidth; this.h = window.innerHeight;
    const dpr = pickDpr(real, this.w, this.h, this.level);
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.zoom = pickZoom(this.w, this.h, dpr);
    this.grass = null;
  }

  // One step coarser backing store; false when already at the floor.
  lowerQuality() {
    const before = this.dpr;
    this.level++;
    this.resize();
    if (this.dpr < before) return true;
    this.level--;
    this.resize();
    return false;
  }

  toScreen(x, y, z = 0) {
    const zm = this.zoom;
    return {
      x: (x - y - (this.camX - this.camY)) * TW * zm + this.w / 2,
      y: (x + y - (this.camX + this.camY)) * TH * zm - z * zm + this.h / 2,
    };
  }

  toWorld(px, py) {
    const a = (px - this.w / 2) / (TW * this.zoom) + (this.camX - this.camY);
    const b = (py - this.h / 2) / (TH * this.zoom) + (this.camX + this.camY);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  // ---- events from the simulation ----

  onEvent(ev, game) {
    switch (ev.t) {
      case 'fx':
        if (ev.k === 'cone') {
          this.cones.push({ x: ev.x, y: ev.y, dir: ev.dir, range: ev.range, arc: ev.arc, t: 0 });
          this.addFx(`fx_${ev.fx}`, ev.x + Math.cos(ev.dir) * ev.range * 0.5, ev.y + Math.sin(ev.dir) * ev.range * 0.5, 0.3, 0.8);
        } else if (DROPS[ev.fx] && (ev.k === 'burst' || ev.k === 'meteor' || ev.k === 'slam')) this.land(DROPS[ev.fx], ev.x, ev.y, ev.r);
        else if (ev.k === 'burst') this.addFx(`fx_${ev.fx}`, ev.x, ev.y, 0.4, 0.5 + ev.r * 0.3);
        else if (ev.k === 'meteor') this.addFx(ev.fx ? `fx_${ev.fx}` : 'fx_meteorHit', ev.x, ev.y, 0.45, 0.6 + ev.r * 0.35);
        else if (ev.k === 'ring') {
          this.rings.push({ x: ev.x, y: ev.y, r: ev.r, t: 0 });
          this.addFx(`fx_${ev.fx}`, ev.x, ev.y, 0.4, 0.8);
        } else if (ev.k === 'slam') this.addFx('fx_slam', ev.x, ev.y, 0.4, 0.7 + ev.r * 0.3);
        break;
      case 'death':
        if (this.corpses.length > 90) this.corpses.shift();
        this.corpses.push({ type: ev.type, x: ev.x, y: ev.y, dir: headingDir(ev.vx, ev.vy) || 'e', t: 0 });
        break;
      case 'dmg':
        if (this.showNumbers && this.numbers.length < 60) this.numbers.push({ x: ev.x, y: ev.y, v: ev.v, t: 0, boss: ev.boss });
        break;
      case 'level': {
        const p = game.player(ev.id);
        if (p) this.addFx('fx_levelup', p.x, p.y, 0.6, 0.9);
        break;
      }
      case 'heal': case 'chest': case 'revive': {
        const p = game.player(ev.id);
        if (p) this.addFx('fx_heal', p.x, p.y, 0.5, 0.9);
        break;
      }
      default:
    }
  }

  land(d, x, y, r) {
    this.addFx(d.impact, x, y, 0.45, 0.55 + r * 0.25);
    if (d.stay && this.landed.length < 40) this.landed.push({ img: asset(d.img), x, y, ang: d.land, t: 0, dur: d.stay });
  }

  addFx(name, x, y, dur, scale = 1) {
    scale = Math.min(scale, FX_MAX);
    const f = fxFrames(name);
    if (f.length && this.fx.length < 120) this.fx.push({ frames: f, x, y, t: 0, dur, scale });
  }

  // ---- frame ----

  draw(game, localId, alpha, dt) {
    this.time += dt;
    this.dt = dt;
    // Figures are drawn between their last two sim positions; projectiles trail the same way.
    // A guest view moves its projectiles every frame instead (view.js).
    this.lag = game.step ? (1 - alpha) * DT : 0;
    const ctx = this.ctx;
    const lerp = (e) => (e.px === undefined ? e : { x: e.px + (e.x - e.px) * alpha, y: e.py + (e.y - e.py) * alpha });
    const me = game.player(localId);
    if (me) { const m = lerp(me); this.camX = m.x; this.camY = m.y; }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.drawGround();
    const view = this.viewBounds();

    // flat things on the ground
    for (const z of game.zones) this.drawZone(z);
    for (const p of game.players) if (p.alive) this.drawAuras(p, lerp(p));
    for (const g of game.gems) this.drawGem(g);
    for (const k of game.pickups) this.drawSprite(asset(k.kind === 'chest' ? 'chest' : 'relic_wurstbrot'), k.x, k.y, false, k.kind === 'chest' ? 1 : 1.2, 1, Math.abs(Math.sin(this.time * 3)) * 6);
    this.drawCones(dt);

    // figures and props, back to front
    const list = [];
    this.collectDecor(view, list, me);
    for (const p of game.players) if (p.ghost && p.grave) list.push({ d: p.grave.x + p.grave.y, f: () => this.drawGrave(p, p.id === localId) });
    for (const c of this.corpses) list.push({ d: c.x + c.y - 0.01, f: () => this.drawCorpse(c, dt) });
    for (const e of game.enemies) {
      if (e.x < view.x0 || e.x > view.x1 || e.y < view.y0 || e.y > view.y1) continue;
      const pos = lerp(e);
      list.push({ d: pos.x + pos.y, f: () => this.drawEnemy(e, pos) });
    }
    for (const p of game.players) {
      if (p.id === localId || p.gone) continue;
      const pos = lerp(p);
      list.push({ d: pos.x + pos.y, f: () => this.drawPlayer(p, pos, false) });
    }
    list.sort((a, b) => a.d - b.d);
    for (const it of list) it.f();
    // the own hero is never lost in the crowd
    if (me && !me.gone) this.drawPlayer(me, lerp(me), true);

    // things in the air
    for (const p of game.players) if (p.alive) this.drawOrbits(p, lerp(p));
    for (const s of game.shots) this.drawProj(s.proj, s.x - s.vx * this.lag, s.y - s.vy * this.lag, Math.atan2(s.vy, s.vx), 18);
    for (const h of game.hostile) this.drawHostile(h);
    for (const z of game.zones) {
      const d = DROPS[z.fx];
      if (d) this.drawDrop(d, z.x, z.y, 1 - z.t / Math.min(d.fall, z.dur));
    }
    for (const l of game.lobs) {
      const k = Math.max(0, l.t - this.lag) / l.dur;
      if (DROPS[l.fx]) { this.drawDrop(DROPS[l.fx], l.x, l.y, k); continue; }
      this.drawProj(l.proj, l.x0 + (l.x - l.x0) * k, l.y0 + (l.y - l.y0) * k, this.time * 10, 18 + Math.sin(k * Math.PI) * 60);
    }
    this.drawFx(dt);
    this.drawNight(game, me ? lerp(me) : null);
    this.drawNumbers(dt);
    for (const e of game.enemies) if (e.boss) this.drawBossPointer(e);
    this.drawAllyPointers(game, localId);
  }

  viewBounds(pad = 4) {
    const pts = [this.toWorld(0, 0), this.toWorld(this.w, 0), this.toWorld(0, this.h), this.toWorld(this.w, this.h)];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, y0: Math.min(...ys) - pad, y1: Math.max(...ys) + pad };
  }

  // Ground texture pattern for the current camera.
  pattern(key) {
    this.patterns ||= {};
    let p = this.patterns[key];
    if (p === undefined) {
      const img = asset(key);
      p = img ? this.ctx.createPattern(toCanvas(img), 'repeat') : null;
      this.patterns[key] = p;
    }
    if (p) {
      const z = this.zoom, o = this.toScreen(0, 0);
      // Screen-aligned like Siege's ground (one texture pixel per world pixel at zoom 1),
      // anchored to the world origin so it scrolls with the camera.
      p.setTransform(new DOMMatrix([z, 0, 0, z, o.x, o.y]));
    }
    return p;
  }

  drawGround() {
    const ctx = this.ctx;
    const grass = this.pattern('tex_grass');
    ctx.fillStyle = grass || '#4a6b2a';
    ctx.fillRect(0, 0, this.w, this.h);
    // patches of lush grass and bare earth
    const v = this.viewBounds(6);
    const C = 6;
    for (let i = Math.floor(v.x0 / C); i <= Math.ceil(v.x1 / C); i++) {
      for (let j = Math.floor(v.y0 / C); j <= Math.ceil(v.y1 / C); j++) {
        const h = hash(i, j, 7);
        if (h > 0.35) continue;
        const key = h < 0.12 ? 'tex_dirt' : 'tex_lush';
        const pat = this.pattern(key);
        if (!pat) continue;
        const cx = i * C + hash(i, j, 1) * C, cy = j * C + hash(i, j, 2) * C, r = 1.5 + hash(i, j, 3) * 2.5;
        const s = this.toScreen(cx, cy);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = pat;
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, r * TW * this.zoom * 1.2, r * TH * this.zoom * 1.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  collectDecor(v, list, me) {
    const C = DECOR_CELL;
    for (let i = Math.floor(v.x0 / C); i <= Math.ceil(v.x1 / C); i++) {
      for (let j = Math.floor(v.y0 / C); j <= Math.ceil(v.y1 / C); j++) {
        // keep the start clear
        if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue;
        const h = hash(i, j);
        if (h > 0.16) continue;
        let r = hash(i, j, 5) * PROP_SUM, key = PROPS[0][0];
        for (const [k, w] of PROPS) { r -= w; if (r < 0) { key = k; break; } }
        const x = i * C + hash(i, j, 3) * C, y = j * C + hash(i, j, 4) * C;
        const mirror = hash(i, j, 6) < 0.5;
        list.push({ d: x + y, f: () => {
          // a tree in front of the own hero turns see-through
          let a = 1;
          if (TALL.has(key) && me && x + y > me.x + me.y && Math.hypot(me.x - x, me.y - y) < 3.5) a = 0.45;
          const img = key === 'campfire' ? asset(`campfire_${Math.floor(this.time * 8) % 5}`) : asset(key);
          this.drawSprite(img, x, y, mirror, 1, a);
        } });
      }
    }
  }

  // Corners land on device pixels, so sprites do not shimmer while the camera moves.
  snap(v) { return Math.round(v * this.dpr) / this.dpr; }

  drawSprite(img, x, y, mirror = false, scale = 1, alpha = 1, z = 0) {
    if (!img) return;
    const ctx = this.ctx, s = this.toScreen(x, y, z);
    const k = (this.zoom * scale) / img.ss;
    let w = img.width * k, h = img.height * k;
    const top = this.snap(s.y - img.ay * k), ax = img.ax;
    if (img.hq) {
      const c = shrunk(img, w * this.dpr, h * this.dpr);
      // the shrunk copy goes on 1:1; a size off by a rounding would filter it a second time
      if (c !== img) { img = c; w = c.width / this.dpr; h = c.height / this.dpr; }
    }
    if (alpha !== 1) ctx.globalAlpha = alpha;
    if (mirror) {
      const right = this.snap(s.x + ax * k);
      ctx.setTransform(-this.dpr, 0, 0, this.dpr, right * this.dpr, top * this.dpr);
      blit(ctx, img, 0, 0, w, h);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    } else {
      blit(ctx, img, this.snap(s.x - ax * k), top, w, h);
    }
    if (alpha !== 1) ctx.globalAlpha = 1;
  }

  // Stands in for a figure whose sheet is still on its way (never a placeholder figure).
  softShadow(x, y) {
    const ctx = this.ctx, s = this.toScreen(x, y);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, 0.4 * TW * this.zoom, 0.4 * TH * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Picks the pose frame and mirror flag for a figure heading (dx, dy).
  figure(type, pose, dx, dy, k, phase = '', frac = false) {
    const dir = headingDir(dx, dy) || 'se';
    const view = VIEWS[dir];
    const f = frames(type, pose, view, phase);
    if (!f.length) return null;
    // a walk phase (0..1) spans the whole loop, whatever the frame count of this view
    const img = f[(frac ? Math.floor(k * f.length) : Math.floor(k)) % f.length];
    return { img, mirror: MIRRORED.has(dir) !== img.faceLeft };
  }

  // Walk phase from the ground covered since the last frame (HerpDerp v6): slowed or blocked
  // figures step slower instead of sliding their feet. ref = normal speed in tiles per second.
  stride(e, pos, ref) {
    let w = this.walk.get(e);
    if (!w) { w = { p: (e.id * 0.618) % 1, x: pos.x, y: pos.y }; this.walk.set(e, w); }
    w.p = walkStride(w.p, Math.hypot(pos.x - w.x, pos.y - w.y), Math.min(0.1, this.dt || 0), ref);
    w.x = pos.x; w.y = pos.y;
    return w.p;
  }

  drawEnemy(e, pos) {
    const k = this.stride(e, pos, e.speed || 1);
    // Hit pose as in Siege (HerpDerp v6): 0.25 s, at most once per 0.8 s, so steady damage
    // still lets the figure walk.
    const w = this.walk.get(e);
    if (e.hitT > 0 && !(this.time - (w.hitAt ?? -9) < HIT_LOCK)) w.hitAt = this.time;
    const hitK = (this.time - (w.hitAt ?? -9)) / HIT_POSE;
    const pose = hitK < 1 ? 'hit' : 'walk';
    const phase = e.type === 'blackKnight' ? knightLook(e) : '';
    // some event creatures have no hit pose
    const fr = this.figure(e.type, pose, e.vx || 0.01, e.vy, pose === 'hit' ? hitK : k, phase, true) || this.figure(e.type, 'walk', e.vx || 0.01, e.vy, k, phase, true);
    if (fr) this.drawSprite(fr.img, pos.x, pos.y, fr.mirror);
    else if (assetPending(e.type)) this.softShadow(pos.x, pos.y);
  }

  drawCorpse(c, dt) {
    c.t += dt;
    const f = frames(c.type, 'dead', VIEWS[c.dir]);
    if (!f.length) return;
    const k = Math.min(f.length - 1, Math.floor((c.t / DIE_FALL) * f.length));
    const a = corpseAlpha(c.t);
    if (a <= 0) { c.gone = true; return; }
    this.drawSprite(f[k], c.x, c.y, MIRRORED.has(c.dir) !== f[k].faceLeft, 1, a);
  }

  drawPlayer(p, pos, local) {
    const ctx = this.ctx;
    const color = PLAYER_COLORS[p.slot] || '#fff';
    if (p.ghost) { this.drawGhost(p, pos, local, color); return; }
    if (!p.alive) {
      // falls over in its own facing like the creeps, then lies there
      const t0 = this.fellAt.get(p.id) ?? this.fellAt.set(p.id, this.time).get(p.id);
      const dir = headingDir(p.fx, p.fy) || 'se';
      const f = frames(p.hero, 'dead', VIEWS[dir]);
      const i = Math.min(f.length - 1, Math.floor(((this.time - t0) / DIE_FALL) * f.length));
      if (f.length) this.drawSprite(f[i], pos.x, pos.y, MIRRORED.has(dir) !== f[i].faceLeft);
      return;
    }
    this.fellAt.delete(p.id);
    // ring in the player colour, brighter for the own hero
    const s = this.toScreen(pos.x, pos.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = local ? 3 : 2;
    ctx.globalAlpha = local ? 0.95 : 0.7;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, 0.62 * TW * this.zoom, 0.62 * TH * this.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const pose = p.moving ? 'walk' : 'idle';
    const ref = HEROES[p.hero]?.speed || 4.5;
    const fr = p.moving ? this.figure(p.hero, pose, p.fx, p.fy, this.stride(p, pos, ref), '', true) : this.figure(p.hero, pose, p.fx, p.fy, this.time * 4);
    const blink = (p.hitT > 0 && Math.floor(this.time * 30) % 2) || (p.offer && !this.hold && p.offerT < OFFER_INVULN && Math.floor(this.time * 8) % 2);
    if (fr) this.drawSprite(fr.img, pos.x, pos.y, fr.mirror, 1, blink ? 0.55 : 1);
    else if (assetPending(p.hero)) this.softShadow(pos.x, pos.y);
    // small health bar under the feet
    const w = 44 * this.zoom, y = s.y + 12 * this.zoom;
    ctx.fillStyle = '#2b1a0e';
    ctx.fillRect(s.x - w / 2 - 1, y - 1, w + 2, 6);
    ctx.fillStyle = p.hp / p.maxHp > 0.3 ? '#e2452f' : '#ff9a2a';
    ctx.fillRect(s.x - w / 2, y, w * Math.max(0, p.hp / p.maxHp), 4);
    if (!local && p.name) {
      ctx.font = "700 15px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = '#2b1a0e'; ctx.fillStyle = color;
      ctx.strokeText(p.name, s.x, y + 20); ctx.fillText(p.name, s.x, y + 20);
    }
  }

  // A fallen hero in a group: floats see-through, the ring fills while an ally stands close.
  drawGhost(p, pos, local, color) {
    const ctx = this.ctx, s = this.toScreen(pos.x, pos.y);
    const fr = this.figure(p.hero, p.moving ? 'walk' : 'idle', p.fx, p.fy, this.time * 6);
    if (fr) this.drawSprite(fr.img, pos.x, pos.y, fr.mirror, 1, local ? 0.55 : 0.4, 10 + Math.sin(this.time * 3) * 4);
    ctx.font = "700 15px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#2b1a0e'; ctx.fillStyle = color;
    // name (others only) followed by the cross mark
    const y = s.y + 30 * this.zoom, cross = asset('mark_cross'), cw = cross ? 9 : 0;
    const tw = local ? 0 : ctx.measureText(p.name).width + 4;
    if (!local) { ctx.strokeText(p.name, s.x - cw / 2, y); ctx.fillText(p.name, s.x - cw / 2, y); }
    if (cross) blit(ctx, cross, s.x + tw / 2 - cw / 2, y - 12, cw, 12);
  }

  // Small tombstone in screen space, standing on (x, y); k = zoom-like scale.
  tombstone(x, y, k) {
    const img = asset('grave');
    if (!img) return;
    const sc = (k * 1.5) / img.ss;
    blit(this.ctx, img, x - img.ax * sc, y - img.ay * sc, img.width * sc, img.height * sc);
  }

  // Where a fallen ally rises: a pulsing circle around the grave that fills while someone stands in it.
  drawGrave(p, local) {
    const ctx = this.ctx, g = p.grave, s = this.toScreen(g.x, g.y);
    const rx = REVIVE_RANGE * TW * this.zoom, ry = REVIVE_RANGE * TH * this.zoom;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
    ctx.fillStyle = `rgba(156,204,101,${0.12 + 0.1 * pulse})`;
    ctx.strokeStyle = 'rgba(156,204,101,.8)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.setLineDash([]);
    const k = Math.min(1, p.reviveT / REVIVE_TIME);
    if (k > 0) {
      ctx.strokeStyle = '#d4ff9a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
    }
    this.tombstone(s.x, s.y, this.zoom * 1.3);
    ctx.font = "700 15px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#2b1a0e'; ctx.fillStyle = PLAYER_COLORS[p.slot] || '#fff';
    const y = s.y - 44 * this.zoom;
    if (p.name) { ctx.strokeText(p.name, s.x, y); ctx.fillText(p.name, s.x, y); }
  }

  // Allies (and graves of the fallen) outside the view: their portrait at the screen edge,
  // with a small arrow pointing their way.
  drawAllyPointers(game, localId) {
    const ctx = this.ctx, m = 34, R = 20;
    for (const p of game.players) {
      if (p.gone || (p.id === localId && !p.ghost)) continue;
      const tx = p.ghost && p.grave ? p.grave.x : p.x, ty = p.ghost && p.grave ? p.grave.y : p.y;
      if (!p.ghost && !p.alive) continue;
      const s = this.toScreen(tx, ty, 20);
      if (s.x > m && s.x < this.w - m && s.y > m + 60 && s.y < this.h - m) continue;
      const cx = this.w / 2, cy = this.h / 2;
      const ang = Math.atan2(s.y - cy, s.x - cx);
      const k = Math.min((this.w / 2 - m) / Math.abs(Math.cos(ang) || 1e-6), (this.h / 2 - m) / Math.abs(Math.sin(ang) || 1e-6));
      const x = cx + Math.cos(ang) * k, y = cy + Math.sin(ang) * k;
      const color = p.ghost ? (Math.sin(this.time * 6) > 0 ? '#9ccc65' : '#d4ff9a') : PLAYER_COLORS[p.slot] || '#fff';
      // arrow sprite in the player's colour, tip pointing at the ally
      this.pointerSprite(`pointer_${p.slot}`, x + Math.cos(ang) * (R + 9), y + Math.sin(ang) * (R + 9), ang);
      // badge
      ctx.fillStyle = '#ead6a4';
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
      if (p.ghost) {
        this.tombstone(x, y + 11, 0.85);
      } else {
        const img = asset(`portrait_${p.hero}`);
        if (img) {
          ctx.save();
          ctx.beginPath(); ctx.arc(x, y, R - 2, 0, Math.PI * 2); ctx.clip();
          const sz = (R - 2) * 2, sc = sz / Math.max(img.width, img.height);
          blit(ctx, img, x - (img.width * sc) / 2, y - (img.height * sc) / 2, img.width * sc, img.height * sc);
          ctx.restore();
        }
      }
      ctx.strokeStyle = color; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#2b1a0e'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, R + 2, 0, Math.PI * 2); ctx.stroke();
      // health under the badge for the living
      if (p.alive) {
        ctx.fillStyle = '#2b1a0e'; ctx.fillRect(x - R, y + R + 3, R * 2, 6);
        ctx.fillStyle = '#e2452f'; ctx.fillRect(x - R + 1, y + R + 4, (R * 2 - 2) * Math.max(0, p.hp / p.maxHp), 4);
      }
    }
  }

  drawAuras(p, pos) {
    const ctx = this.ctx;
    const gift = HEROES[p.hero]?.gift;
    if (gift?.auraR) {
      // healing circle: a soft green disc that breathes, chamomile blossoms drifting on its rim
      const s = this.toScreen(pos.x, pos.y), r = gift.auraR;
      ctx.fillStyle = `rgba(170,240,120,${0.16 + 0.05 * Math.sin(this.time * 2)})`;
      ctx.strokeStyle = 'rgba(235,255,170,.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -this.time * 12;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, r * TW * this.zoom, r * TH * this.zoom, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      const f = fxFrames('fx_chamomileAura');
      if (f.length) for (let i = 0; i < 5; i++) {
        const a = -this.time * 0.6 + (i * Math.PI * 2) / 5;
        this.drawSprite(f[Math.floor(this.time * 8 + i) % f.length], pos.x + Math.cos(a) * r * 0.9, pos.y + Math.sin(a) * r * 0.9, false, 0.55, 0.9);
      }
    }
    for (const w of p.weapons) {
      const def = weaponDef(w);
      if (def.kind !== 'aura') continue;
      const r = def.lv.radius[w.lv - 1] * p.s.area;
      const s = this.toScreen(pos.x, pos.y);
      const flick = 0.12 + 0.05 * Math.sin(this.time * 9);
      ctx.fillStyle = `rgba(255,150,40,${flick})`;
      ctx.strokeStyle = 'rgba(255,200,80,.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, r * TW * this.zoom, r * TH * this.zoom, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      const f = fxFrames(`fx_${def.fx || 'holyFlame'}`);
      if (f.length) {
        for (let i = 0; i < 4; i++) {
          const a = this.time * 1.5 + (i * Math.PI) / 2;
          this.drawSprite(f[Math.floor(this.time * 10 + i) % f.length], pos.x + Math.cos(a) * r * 0.85, pos.y + Math.sin(a) * r * 0.85, false, 0.45, 0.8);
        }
      }
    }
  }

  drawOrbits(p, pos) {
    for (const w of p.weapons) {
      const def = weaponDef(w);
      if (def.kind !== 'orbit') continue;
      const n = def.lv.count[w.lv - 1], rad = def.lv.radius[w.lv - 1] * p.s.area;
      for (let i = 0; i < n; i++) {
        const a = w.ang - (def.spin || 0) * this.lag + (i / n) * Math.PI * 2;
        this.drawProj(def.proj, pos.x + Math.cos(a) * rad, pos.y + Math.sin(a) * rad, 0, 22);
      }
    }
  }

  // Enemy shots stand out so they can be dodged (26.10.2026): a red mark on the ground
  // where the shot is, a trail showing where it comes from, a glow and a bigger sprite.
  drawHostile(h) {
    const ctx = this.ctx, z = 18, zm = this.zoom;
    h = { x: h.x - h.vx * this.lag, y: h.y - h.vy * this.lag, vx: h.vx, vy: h.vy, proj: h.proj };
    const g = this.toScreen(h.x, h.y);
    ctx.fillStyle = 'rgba(230,30,20,.5)';
    ctx.beginPath(); ctx.ellipse(g.x, g.y, 9 * zm, 4.5 * zm, 0, 0, Math.PI * 2); ctx.fill();
    const ang = Math.atan2(h.vy, h.vx);
    // trail: the streak sprite ends at the shot and points back along its path (0.22 s)
    const trail = asset('fx_hostileTrail');
    if (trail) {
      const s = this.toScreen(h.x, h.y, z), t = this.toScreen(h.x - h.vx * 0.22, h.y - h.vy * 0.22, z);
      const len = Math.hypot(s.x - t.x, s.y - t.y), k = (5 * zm * 2) / trail.height;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, s.x * this.dpr, s.y * this.dpr);
      ctx.rotate(Math.atan2(s.y - t.y, s.x - t.x));
      blit(ctx, trail, -len, (-trail.height / 2) * k, len, trail.height * k);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    const halo = fxFrames('fx_hostile');
    if (halo.length) {
      const img = halo[Math.floor(this.time * 10) % halo.length], s = this.toScreen(h.x, h.y, z);
      const sc = (28 * zm) / (img.width * 0.9); // the ring fills ~90 % of the frame
      blit(ctx, img, s.x - (img.width * sc) / 2, s.y - (img.height * sc) / 2, img.width * sc, img.height * sc);
    }
    this.drawProj(h.proj, h.x, h.y, ang, z, 1.35);
  }

  drawProj(name, x, y, ang, z, scale = 1) {
    const img = asset(`proj_${name}_${Math.floor(this.time * 12) % 4}`) || asset(`proj_${name}_0`);
    if (!img) return;
    const ctx = this.ctx, s = this.toScreen(x, y, z);
    // world angle to screen angle
    const sa = Math.atan2((Math.cos(ang) + Math.sin(ang)) * TH, (Math.cos(ang) - Math.sin(ang)) * TW);
    const k = (this.zoom * scale) / img.ss;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, s.x * this.dpr, s.y * this.dpr);
    ctx.rotate(sa);
    blit(ctx, img, (-img.width / 2) * k, (-img.height / 2) * k, img.width * k, img.height * k);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  drawGem(g) {
    const ctx = this.ctx, s = this.toScreen(g.x, g.y, 6 + Math.sin(this.time * 4 + g.id) * 2);
    const img = asset(gemKey(g.v));
    if (!img) return;
    const sc = (1.4 * this.zoom) / img.ss; // about the size of the old drawn diamonds
    blit(ctx, img, s.x - (img.width * sc) / 2, s.y - (img.height * sc) / 2, img.width * sc, img.height * sc);
  }

  drawZone(z) {
    const ctx = this.ctx, s = this.toScreen(z.x, z.y);
    if (z.kind === 'pool') {
      // poison puddle: fades out over its last half second
      const a = Math.min(1, z.t / 0.5), rx = z.r * TW * this.zoom, ry = z.r * TH * this.zoom;
      const puddle = asset('pool_poison');
      if (puddle) {
        ctx.globalAlpha = 0.75 * a;
        blit(ctx, puddle, s.x - rx, s.y - ry, rx * 2, ry * 2);
        ctx.globalAlpha = 1;
      }
      const f = fxFrames('fx_corrosiveFog');
      if (f.length) {
        for (let i = 0; i < 3; i++) {
          const ang = this.time * 0.8 + (i * Math.PI * 2) / 3;
          this.drawSprite(f[Math.floor(this.time * 8 + i) % f.length], z.x + Math.cos(ang) * z.r * 0.5, z.y + Math.sin(ang) * z.r * 0.5, false, Math.min(0.5 * z.r, 0.8), a * 0.55);
        }
      }
      return;
    }
    const k = 1 - z.t / z.dur;
    const rx = z.r * TW * this.zoom, ry = z.r * TH * this.zoom;
    const col = z.hostile ? '230,40,30' : '255,170,40';
    ctx.strokeStyle = `rgba(${col},.9)`;
    ctx.lineWidth = 2;
    ctx.fillStyle = `rgba(${col},.18)`;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `rgba(${col},.35)`;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, rx * k, ry * k, 0, 0, Math.PI * 2); ctx.fill();
  }

  drawCones(dt) {
    const ctx = this.ctx;
    // A swing is three arc strokes that sweep across the cone and fade: lines are allowed as an
    // effect, a filled area is not (HerpDerp v6, nothing drawn by code).
    ctx.lineCap = 'round';
    for (const c of this.cones) {
      c.t += dt;
      const fade = Math.max(0, 1 - c.t / 0.2);
      if (!fade) continue;
      const a0 = c.dir - c.arc / 2, a1 = a0 + c.arc * Math.min(1, c.t / 0.1);
      for (const [rr, w, al] of SWING) {
        ctx.strokeStyle = `rgba(255,245,190,${al * fade})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) {
          const ang = a0 + ((a1 - a0) * i) / 12;
          const p = this.toScreen(c.x + Math.cos(ang) * c.range * rr, c.y + Math.sin(ang) * c.range * rr);
          if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        }
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
    this.cones = this.cones.filter((c) => c.t < 0.2);
    for (const r of this.rings) {
      r.t += dt;
      const k = Math.min(1, r.t / 0.3), s = this.toScreen(r.x, r.y);
      ctx.strokeStyle = `rgba(210,220,235,${0.8 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, r.r * k * TW * this.zoom, r.r * k * TH * this.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.rings = this.rings.filter((r) => r.t < 0.3);
  }

  // A prop falling onto (x, y); k runs 0..1 over the visible fall, below 0 it is not in sight yet.
  drawDrop(d, x, y, k) {
    const img = asset(d.img);
    if (!img || k < 0) return;
    k = Math.min(1, k);
    const ctx = this.ctx, g = this.toScreen(x, y);
    // the shadow grows and darkens as it comes down
    ctx.fillStyle = `rgba(0,0,0,${0.12 + 0.22 * k})`;
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, (6 + 10 * k) * this.zoom, (3 + 5 * k) * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    const wobble = d.turns ? 0 : Math.sin(k * 14) * 0.25 * (1 - k);
    const ang = d.land - (1 - k) * d.turns * Math.PI * 2 + wobble;
    this.drawSpun(img, x, y, DROP_HEIGHT * (1 - k * k) + img.ay / img.ss, ang, 1);
  }

  // Sprite turned around its anchor, which is lifted z screen px above the ground point.
  drawSpun(img, x, y, z, ang, alpha) {
    const ctx = this.ctx, s = this.toScreen(x, y, z), k = this.zoom / img.ss;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y);
    ctx.rotate(ang);
    blit(ctx, img, -img.ax * k, -img.ay * k, img.width * k, img.height * k);
    ctx.restore();
  }

  drawLanded(dt) {
    for (const l of this.landed) {
      l.t += dt;
      if (l.img) this.drawSpun(l.img, l.x, l.y, l.img.ay / l.img.ss, l.ang, Math.max(0, 1 - (l.t / l.dur) ** 2));
    }
    this.landed = this.landed.filter((l) => l.t < l.dur);
  }

  drawFx(dt) {
    this.drawLanded(dt);
    for (const f of this.fx) {
      f.t += dt;
      const i = Math.min(f.frames.length - 1, Math.floor((f.t / f.dur) * f.frames.length));
      // one-frame props fade out instead of playing an animation
      this.drawSprite(f.frames[i], f.x, f.y, false, f.scale, f.frames.length > 1 ? 1 : Math.max(0, 1 - (f.t / f.dur) ** 2));
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
    this.corpses = this.corpses.filter((c) => !c.gone);
  }

  drawNumbers(dt) {
    const ctx = this.ctx;
    ctx.font = "700 15px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#2b1a0e';
    for (const n of this.numbers) {
      n.t += dt;
      const s = this.toScreen(n.x, n.y, 40 + n.t * 60);
      ctx.globalAlpha = Math.max(0, 1 - n.t / 0.6);
      ctx.fillStyle = n.boss ? '#ffd43a' : '#fff6dc';
      ctx.strokeText(n.v, s.x, s.y); ctx.fillText(n.v, s.x, s.y);
    }
    ctx.globalAlpha = 1;
    this.numbers = this.numbers.filter((n) => n.t < 0.6);
  }

  // Day until nightfall (27.10.2026): from minute 15 it grows dark, the Black Knight comes at
  // night; dark blue veil with a light pool around the own hero.
  drawNight(game, me) {
    const d = 0.62 * Math.min(1, Math.max(0, (game.t - 900) / 300));
    if (d <= 0.01) return;
    const ctx = this.ctx;
    const c = me ? this.toScreen(me.x, me.y, 30) : { x: this.w / 2, y: this.h / 2 };
    const r = Math.max(this.w, this.h);
    const g = ctx.createRadialGradient(c.x, c.y, 120 * this.zoom, c.x, c.y, r * 0.55);
    g.addColorStop(0, `rgba(12,18,52,${d * 0.15})`);
    g.addColorStop(1, `rgba(12,18,52,${d})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  // Arrow at the screen edge pointing to a boss outside the view.
  drawBossPointer(e) {
    const s = this.toScreen(e.x, e.y, 40);
    const m = 30;
    if (s.x > m && s.x < this.w - m && s.y > m && s.y < this.h - m) return;
    const cx = this.w / 2, cy = this.h / 2;
    const ang = Math.atan2(s.y - cy, s.x - cx);
    const k = Math.min((this.w / 2 - m) / Math.abs(Math.cos(ang) || 1e-6), (this.h / 2 - m) / Math.abs(Math.sin(ang) || 1e-6));
    const x = cx + Math.cos(ang) * k, y = cy + Math.sin(ang) * k;
    this.pointerSprite('pointer_boss', x, y, ang);
  }

  // Pointer sprite (pointing right in the file) rotated to ang, centred on (x, y); an unknown slot
  // falls back to the white pointer_7.
  pointerSprite(key, x, y, ang) {
    const img = asset(key || 'pointer_7') || asset('pointer_7');
    if (!img) return;
    const ctx = this.ctx, sc = 2 / img.ss;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, x * this.dpr, y * this.dpr);
    ctx.rotate(ang);
    blit(ctx, img, -img.ax * sc, -img.ay * sc, img.width * sc, img.height * sc);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
}
