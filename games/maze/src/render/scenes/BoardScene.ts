/* Board: 11x15 field. Terrain is cached once per game in a RenderTexture; towers, figures,
   projectiles, effects and weather are synced from the GameState every frame.
   All textures are SS times the world scale and shown at 1/SS; the camera zoom (registry
   'zoom') renders the board at a higher resolution on dense phone screens. */
import Phaser from 'phaser';
import { AURA_R, EXIT, figOf, H, SPAWN, TYPES, W } from '../../logic/config';
import type { Enemy, Fx, GameState, Item, Shot, SimEvent, Tower } from '../../logic/state';
import { canSee, LIGHT, spikesUp, SPIKE_CYCLE, SPIKE_UP, towerLight, type Gate } from '../../logic/variants';
import { isItem } from '../../logic/towers';
import { frozen } from '../../logic/map';
import { auraOn, plinthTier, rangeOf } from '../../logic/towers';
import { hRange } from '../../logic/hero';
import type { Controller } from '../../game/controller';
import type { Synth } from '../../audio/synth';
import type { Music } from '../../audio/music';
import {
  biomeKey, creepAtlas, CREEP_FRAMES, creepUnit, CS, DEAD_FRAMES, ensureBiome, FX, GROUND_VARIANTS, HERO_FRAMES, HERO_UNIT, INK, kindScale, MAIN,
  FEET_Y, originOf, roadTile, yardTile, shade, SS, dirOf, viewFrames, type Dir,
} from '../textures';
import { drawRoad } from '../road';

export interface AudioBridge { synth: Synth; music: Music }

const BOARD_W = W * CS, BOARD_H = H * CS;
const D_ROAD = 1, D_WATER = 2, D_FLAT = 3, D_UNDER = 5, D_OBJ = 10, D_FOG = 840, D_OVER = 850, D_FX = 870, D_WEATHER = 950;
/** Pair colours of gates and their pressure plates */
const GATE_COL = [0xffd43a, 0x6fc3ff, 0xe2554a];
/** y-sorted depth for anything standing on the board */
const depthAt = (y: number, bias = 0): number => D_OBJ + y * 10 + bias;
const cc = (v: number): number => (v + 0.5) * CS;
const num = (hex: string): number => parseInt(hex.slice(1), 16);
const K = 1 / SS;
// readable sans face for level numbers (15.11.2026)
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const hash = (a: number, b: number, c: number): number => { const h = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return h - Math.floor(h); };

interface TowerView { img: Phaser.GameObjects.Image; txt: Phaser.GameObjects.Text; tier: number; lvl: number }
interface FigView { img: Phaser.GameObjects.Image; sh: Phaser.GameObjects.Image; px: number; py: number; dir: Dir }
interface Dying { img: Phaser.GameObjects.Image; kind: string; t: number }
interface ShotView { img: Phaser.GameObjects.Image; sh: Phaser.GameObjects.Image | null }
interface FxLive { f: Fx; t: number; img?: Phaser.GameObjects.Image }
interface Particle { img: Phaser.GameObjects.Image; x: number; y: number; s: number; ph: number }

/** Bosses are drawn a third larger than their atlas frame: the frame is capped at the cell width, so they read as big (ZAU-32) */
const BOSS_DRAW = 1.3;

export class BoardScene extends Phaser.Scene {
  private ctrl!: Controller;
  private audio: AudioBridge | null = null;
  private gt = 0;
  private built: GameState | null = null;
  private boardObjs: Phaser.GameObjects.GameObject[] = [];
  private roadTex!: Phaser.Textures.CanvasTexture;
  private lastD: Int16Array | null = null;
  private ponds: Array<[number, number]> = [];
  private towers = new Map<Tower, TowerView>();
  private creeps = new Map<Enemy, FigView>();
  private shots = new Map<Shot, ShotView>();
  private fx: FxLive[] = [];
  private parts: Particle[] = [];
  private hero!: FigView;
  private dying: Dying[] = [];
  private castle: Phaser.GameObjects.Image | null = null;
  private livesMax = 1;
  private heroLvl!: Phaser.GameObjects.Text;
  private ghost!: Phaser.GameObjects.Image;
  private waterG!: Phaser.GameObjects.Graphics;
  private underG!: Phaser.GameObjects.Graphics;
  private overG!: Phaser.GameObjects.Graphics;
  private fogRT!: Phaser.GameObjects.RenderTexture;
  private brush!: Phaser.GameObjects.Image;
  private items = new Map<Item, Phaser.GameObjects.Image>();
  private gateViews = new Map<Gate, { fence: Phaser.GameObjects.Image; plate: Phaser.GameObjects.Image }>();
  private unlocked = false;
  /** Pooled marker sprites (status stars, poison bubbles, badges), reused every frame */
  private marks: Phaser.GameObjects.Image[] = [];
  private markN = 0;

  constructor() { super('board'); }

  create(): void {
    this.ctrl = this.registry.get('ctrl') as Controller;
    this.marks = []; this.markN = 0;
    this.audio = (this.registry.get('audio') as AudioBridge | undefined) ?? null;
    const zoom = (this.registry.get('zoom') as number | undefined) ?? 1;
    this.cameras.main.setZoom(zoom).centerOn(BOARD_W / 2, BOARD_H / 2);
    this.roadTex = this.textures.exists('road') ? (this.textures.get('road') as Phaser.Textures.CanvasTexture) : this.textures.createCanvas('road', BOARD_W * SS, BOARD_H * SS)!;
    this.add.image(0, 0, 'road').setOrigin(0, 0).setScale(K).setDepth(D_ROAD);
    this.waterG = this.add.graphics().setDepth(D_WATER);
    this.underG = this.add.graphics().setDepth(D_UNDER);
    this.overG = this.add.graphics().setDepth(D_OVER);
    // fog: a dark layer with soft holes erased around every light source
    if (!this.textures.exists('fogLight')) {
      const cv = this.textures.createCanvas('fogLight', 128, 128)!, c = cv.context, gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.fillRect(0, 0, 128, 128); cv.refresh();
    }
    this.fogRT = this.add.renderTexture(0, 0, BOARD_W, BOARD_H).setOrigin(0, 0).setDepth(D_FOG).setVisible(false);
    this.brush = new Phaser.GameObjects.Image(this, 0, 0, 'fogLight');
    this.ghost = this.add.image(0, 0, MAIN, 'tw_bogen_0').setScale(K).setAlpha(0.55).setVisible(false);
    // HerpDerp figures stand without ground shadows
    this.hero = { img: this.add.image(0, 0, MAIN, 'h_zauberer_0').setScale(K), sh: this.add.image(0, 0, MAIN, 'shadow').setVisible(false), px: 0, py: 0, dir: 'e' as Dir };
    this.heroLvl = this.add.text(0, 0, '1', { fontFamily: FONT, fontStyle: 'bold', fontSize: '15px', color: INK }).setResolution(zoom * SS).setOrigin(0.5, 0.5).setDepth(D_OVER + 1);
    this.setupInput();
    const off = this.ctrl.onEvents((ev) => this.onEvents(ev));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
  }

  /* ---------- input ---------- */
  private cellOf(p: Phaser.Input.Pointer): { x: number; y: number } | null {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    const x = Math.floor(w.x / CS), y = Math.floor(w.y / CS);
    return x < 0 || y < 0 || x >= W || y >= H ? null : { x, y };
  }
  private unlock(): void {
    if (!this.audio) return;
    // keep calling resume until the context is running (iOS needs a gesture)
    this.audio.synth.unlock();
    if (!this.unlocked && this.audio.synth.ctx()) { this.unlocked = true; this.audio.music.setSong(this.ctrl.state.biomeKey); }
  }
  private setupInput(): void {
    this.input.on('pointerdown', () => this.unlock());
    // desktop: right click leaves build mode instead of opening the browser menu
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      this.unlock();
      if (p.rightButtonReleased()) { this.ctrl.setBuildMode(false); return; }
      const c = this.cellOf(p);
      if (c) this.ctrl.tap(c.x, c.y);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => { if (!p.wasTouch) this.ctrl.setHover(this.cellOf(p)); });
    this.input.on('gameout', () => this.ctrl.setHover(null));
    this.input.keyboard?.on('keydown', () => this.unlock());
  }

  /* ---------- events from the simulation ---------- */
  private onEvents(ev: SimEvent[]): void {
    for (const e of ev) {
      if (e.type === 'fx') this.fx.push({ f: e.fx, t: 0 });
      else if (e.type === 'sound') this.audio?.synth.play(e.name);
    }
  }

  /* ---------- static board (once per game) ---------- */
  private buildBoard(): void {
    const s = this.ctrl.state, bk = s.biomeKey, key = biomeKey(bk);
    for (const o of this.boardObjs) o.destroy();
    this.boardObjs = [];
    for (const v of this.towers.values()) { v.img.destroy(); v.txt.destroy(); }
    for (const v of this.creeps.values()) { v.img.destroy(); v.sh.destroy(); }
    for (const d of this.dying) d.img.destroy();
    this.dying = [];
    for (const v of this.shots.values()) { v.img.destroy(); v.sh?.destroy(); }
    this.towers.clear(); this.creeps.clear(); this.shots.clear();
    for (const it of this.fx) it.img?.destroy();
    this.fx = [];
    for (const p of this.parts) p.img.destroy();
    this.parts = [];
    for (const v of this.items.values()) v.destroy();
    this.items.clear();
    for (const v of this.gateViews.values()) { v.fence.destroy(); v.plate.destroy(); }
    this.gateViews.clear();
    // after the old board is gone: switching worlds frees the previous world atlas
    ensureBiome(this.textures, bk);

    const rt = this.add.renderTexture(0, 0, BOARD_W * SS, BOARD_H * SS).setOrigin(0, 0).setScale(K).setDepth(0);
    const U = CS * SS;
    this.ponds = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = Math.floor(hash(x, y, 1) * GROUND_VARIANTS);
      rt.stamp(key, 'g' + v, x * U, y * U, { originX: 0, originY: 0 });
    }
    const isPond = (x: number, y: number): boolean => s.obstMap[y * W + x] === 'pond';
    for (const o of s.obstList) {
      if (o.t !== 'pond') continue;
      this.ponds.push([o.x, o.y]);
      rt.stamp(key, 'pond', o.x * U, o.y * U, { originX: 0, originY: 0 });
    }
    for (const [x, y] of this.ponds) {
      // 0 = north, 1 = south, 2 = west, 3 = east
      if (!isPond(x, y - 1)) rt.stamp(key, 'shore0', x * U, y * U, { originX: 0, originY: 0 });
      if (!isPond(x, y + 1)) rt.stamp(key, 'shore1', x * U, y * U, { originX: 0, originY: 0 });
      if (x === 0 || !isPond(x - 1, y)) rt.stamp(key, 'shore2', x * U, y * U, { originX: 0, originY: 0 });
      if (x === W - 1 || !isPond(x + 1, y)) rt.stamp(key, 'shore3', x * U, y * U, { originX: 0, originY: 0 });
    }
    // theme maps: special ground (mud, ice, rubble) from the biome atlas
    const isFloor = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && !!s.floor[y * W + x];
    for (let i = 0; i < W * H; i++) {
      if (!s.floor[i]) continue;
      const x = i % W, y = Math.floor(i / W);
      // hard pixel rim on every edge that borders normal ground
      const m = (isFloor(x, y - 1) ? 0 : 1) | (isFloor(x, y + 1) ? 0 : 2) | (isFloor(x - 1, y) ? 0 : 4) | (isFloor(x + 1, y) ? 0 : 8);
      rt.stamp(key, 'floor' + m, x * U, y * U, { originX: 0, originY: 0 });
    }
    rt.render();
    this.boardObjs.push(rt);
    s.gates.forEach((g, n) => {
      const plate = this.add.image(cc(g.lx), cc(g.ly), MAIN, 'lever').setScale(K).setDepth(D_FLAT);
      const [fx0, fy0] = originOf(MAIN, 'fence');
      const fence = this.add.image(cc(g.x), cc(g.y), MAIN, 'fence').setOrigin(fx0, fy0).setScale(K).setDepth(depthAt(g.y, 3));
      void n;
      this.gateViews.set(g, { fence, plate });
    });

    for (const o of s.obstList) {
      if (o.t === 'pond') continue;
      const fr = o.t === 'hedge' ? 'h0' : (o.t === 'tree' ? 't' : 'r') + (hash(o.x, o.y, 50) > 0.5 ? 1 : 0);
      const [ox, oy] = originOf(key, fr);
      const img = this.add.image(cc(o.x), cc(o.y), key, fr).setOrigin(ox, oy).setScale(K).setDepth(depthAt(o.y, 3));
      if (hash(o.x, o.y, 51) > 0.5) img.setFlipX(true);
      this.boardObjs.push(img);
    }
    const [gox, goy] = originOf(MAIN, 'gate');
    const gate = this.add.image(cc(SPAWN.x), cc(SPAWN.y), MAIN, 'gate').setOrigin(gox, goy).setScale(K).setDepth(depthAt(SPAWN.y, 3));
    const [cox, coy] = originOf(MAIN, 'castle0');
    this.castle = this.add.image(cc(EXIT.x), cc(EXIT.y), MAIN, 'castle0').setOrigin(cox, coy).setScale(K).setDepth(depthAt(EXIT.y, 3));
    this.livesMax = Math.max(1, s.lives);
    this.boardObjs.push(gate, this.castle);

    this.initWeather();
    this.lastD = null;
    this.built = s;
    if (this.unlocked) this.audio?.music.setSong(bk);
  }

  /* ---------- weather ---------- */
  private initWeather(): void {
    const k = this.ctrl.state.biome.weather;
    const n = ({ snow: 48, leaves: 14, dust: 10, rain: 34, fall: 26, petals: 20 } as Record<string, number>)[k] ?? 0;
    for (let i = 0; i < n; i++) {
      const s = 0.5 + Math.random();
      const fr = k === 'snow' ? 'w_snow' : k === 'rain' ? 'w_rain' : k === 'dust' ? 'w_dust'
        : 'w_leafhd';
      const img = this.add.image(0, 0, MAIN, fr).setDepth(D_WEATHER);
      if (fr === 'w_leafhd') img.setTint(k === 'petals' ? (s > 1 ? 0xf6c4d4 : 0xfff6f8) : k === 'leaves' ? (s > 1 ? 0xe2c25a : 0x9cc04a) : (s > 1 ? 0xe07a20 : 0xc9541f));
      if (k === 'snow') img.setScale(K * (0.45 + s * 0.35)).setAlpha(0.55 + s * 0.25);
      else if (k === 'rain') img.setScale(K, K * (0.6 + s * 0.5)).setRotation(-0.13).setAlpha(0.7);
      else if (k === 'dust') img.setScale(K * (0.6 + s * 0.6), K).setAlpha(0.7);
      else img.setScale(K * (0.35 + s * 0.2));
      this.parts.push({ img, x: Math.random(), y: Math.random(), s, ph: Math.random() * 6.28 });
    }
  }
  private stepWeather(dt: number): void {
    const k = this.ctrl.state.biome.weather, gt = this.gt;
    for (const p of this.parts) {
      if (k === 'snow') { p.y += dt * 0.05 * p.s; p.x += Math.sin(gt * 1.2 + p.ph) * dt * 0.03; }
      else if (k === 'leaves' || k === 'fall' || k === 'petals') { p.y += dt * (k === 'fall' ? 0.05 : 0.035) * p.s; p.x += dt * 0.02 + Math.sin(gt * 2 + p.ph) * dt * 0.04; p.img.setRotation(gt * 2 + p.ph); }
      else if (k === 'dust') { p.x += dt * 0.35 * p.s; p.y += Math.sin(gt * 3 + p.ph) * dt * 0.01; }
      else { p.y += dt * 0.9 * p.s; p.x += dt * 0.12; }
      if (p.y > 1.02) { p.y = -0.02; p.x = Math.random(); }
      if (p.x > 1.02) p.x = -0.02;
      if (p.x < -0.02) p.x = 1.02;
      p.img.setPosition(p.x * BOARD_W, p.y * BOARD_H);
    }
  }

  /* ---------- per frame ---------- */
  update(_t: number, dms: number): void {
    const dt = Math.min(0.1, dms / 1000);
    this.gt += dt;
    if (this.ctrl.state !== this.built) this.buildBoard();
    this.ctrl.tick(dms / 1000);
    if (this.ctrl.state !== this.built) this.buildBoard();
    try { this.draw(dt); } catch (e) {
      // keep the loop alive whatever one frame trips over (old browsers lack canvas features); report once
      if (!this.drawErr) { this.drawErr = true; console.error('board draw', e); }
    }
  }

  private drawErr = false;
  private draw(dt: number): void {
    const s = this.ctrl.state;
    this.game.canvas.classList.toggle('aim', this.ctrl.buildMode);
    if (s.D !== this.lastD) {
      this.lastD = s.D;
      // a drawing error (old browser) must never stop the frame loop: the board would stay black (ZAU-01)
      try { drawRoad(this.roadTex.context, s.D, roadTile(this.textures, s.biomeKey), yardTile(this.textures, s.biomeKey)); this.roadTex.refresh(); } catch (e) { console.warn('road', e); }
    }
    // the keep burns down with the lives
    this.castle?.setFrame(s.lives <= 0 ? 'castle2' : s.lives <= this.livesMax / 2 ? 'castle1' : 'castle0');
    this.underG.clear(); this.overG.clear(); this.waterG.clear();
    this.markN = 0;
    this.drawWater();
    this.syncTowers(s);
    this.syncItems(s);
    this.syncGates(s);
    this.syncCreeps(s);
    this.stepDying(dt);
    this.syncHero(s);
    this.syncShots(s);
    this.drawIndicators(s);
    this.drawFog(s);
    this.drawFx(dt);
    this.stepWeather(dt);
    for (let i = this.markN; i < this.marks.length; i++) this.marks[i]!.setVisible(false);
  }

  /** Shows one pooled marker sprite for this frame (frame names mk_* of the main atlas) */
  private mark(frame: string, x: number, y: number, tint = 0xffffff, scale = 1, alpha = 1, depth = D_OVER): void {
    const img = (this.marks[this.markN] ??= this.add.image(0, 0, MAIN, frame));
    this.markN++;
    img.setFrame(frame).setPosition(x, y).setTint(tint).setScale(K * scale).setAlpha(alpha).setDepth(depth).setVisible(true);
  }

  private drawWater(): void {
    const s = this.ctrl.state, b = s.biome, gt = this.gt;
    if (frozen(s.biomeKey)) {
      for (const [x, y] of this.ponds) {
        const g = Math.sin(gt * 1.3 + x * 2 + y) * 0.5 + 0.5;
        this.waterG.fillStyle(0xffffff, 0.3 + 0.5 * g).fillCircle((x + 0.3 + 0.4 * hash(x, y, 3)) * CS, (y + 0.3 + 0.4 * hash(x, y, 4)) * CS, CS * 0.04);
      }
      return;
    }
    this.waterG.lineStyle(2, num(shade(b.water, 0.4)), 0.75);
    for (const [x, y] of this.ponds) {
      const ph = gt * 1.6 + x + y * 2, px = x * CS, py = y * CS;
      const y1 = py + CS * (0.34 + Math.sin(ph) * 0.06), y2 = py + CS * (0.68 + Math.sin(ph + 2) * 0.06);
      this.waterG.lineBetween(px + CS * 0.2, y1, px + CS * 0.45, y1);
      this.waterG.lineBetween(px + CS * 0.52, y2, px + CS * 0.8, y2);
    }
  }

  private syncTowers(s: GameState): void {
    const seen = new Set<Tower>();
    for (const t of s.towers) {
      seen.add(t);
      let v = this.towers.get(t);
      const tier = plinthTier(t.lvl);
      if (!v) {
        const [ox, oy] = originOf(MAIN, 'tw_' + t.type + '_0');
        const img = this.add.image(cc(t.x), cc(t.y), MAIN, 'tw_' + t.type + '_' + tier).setOrigin(ox, oy).setScale(K).setDepth(depthAt(t.y, 3));
        const txt = this.add.text((t.x + 1) * CS - CS * 0.1, (t.y + 1) * CS - CS * 0.02, '', {
          fontFamily: FONT, fontStyle: 'bold', fontSize: '22px', color: '#fff6dc', stroke: INK, strokeThickness: 6,
        }).setResolution(this.cameras.main.zoom * SS).setOrigin(1, 1).setDepth(depthAt(t.y, 3.05));
        v = { img, txt, tier, lvl: -1 };
        this.towers.set(t, v);
        this.tweens.add({ targets: img, scaleY: { from: 0.85 * K, to: K }, duration: 160, ease: 'Back.Out' });
      }
      if (v.tier !== tier) { v.img.setFrame('tw_' + t.type + '_' + tier); v.tier = tier; }
      if (v.lvl !== t.lvl) { v.txt.setText(t.lvl > 1 ? String(t.lvl) : ''); v.lvl = t.lvl; }
      if (s.hero.sk.pas > 0 && auraOn(s, t)) {
        const ax = t.x * CS + CS * 0.17, ay = t.y * CS + CS * 0.2;
        this.mark('mk_diamond', ax, ay, 0xffd43a);
      }
    }
    for (const [t, v] of this.towers) if (!seen.has(t)) { v.img.destroy(); v.txt.destroy(); this.towers.delete(t); }
  }

  private syncCreeps(s: GameState): void {
    const seen = new Set<Enemy>(), gt = this.gt;
    for (const e of s.enemies) {
      seen.add(e);
      const key = creepAtlas(e.kind, s.biomeKey);
      const k = creepUnit(kindScale(e.kind));
      let v = this.creeps.get(e);
      if (!v) {
        const [ox, oy] = originOf(key, 'c_' + figOf(e.kind) + '_0');
        v = { img: this.add.image(0, 0, key, 'c_' + figOf(e.kind) + '_0').setOrigin(ox, oy).setScale(e.boss ? K * BOSS_DRAW : K), sh: this.add.image(0, 0, MAIN, 'shadow').setVisible(false), px: e.x, py: e.y, dir: 'e' };
        this.creeps.set(e, v);
      }
      const ep = this.ctrl.drawPos(e), X = cc(ep.x), Y = cc(ep.y);
      // face the way the creep walks (eight directions; side view mirrored while walking left)
      const d = dirOf(e.x - v.px, e.y - v.py);
      if (d) { v.dir = d; v.px = e.x; v.py = e.y; }
      const [pre, flip] = viewFrames('c_' + figOf(e.kind), v.dir);
      const bob = e.fly ? Math.sin(gt * 6 + e.ph) * CS * 0.05 - CS * 0.12 : -Math.abs(Math.sin(e.ph)) * k * 0.08;
      const ph = e.fly ? gt * 14 + e.ph : e.ph;
      const f = Math.floor((((ph % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * CREEP_FRAMES) % CREEP_FRAMES;
      const [fox, foy] = originOf(key, pre + '_' + f);
      v.img.setFrame(pre + '_' + f).setOrigin(fox, foy).setFlipX(flip).setPosition(X, Y + bob).setDepth(depthAt(e.y, e.fly ? 40 : 5));
      // fog: unseen creeps stay hidden (and cannot be shot)
      const seenNow = canSee(s, e);
      v.img.setVisible(seenNow);
      if (!seenNow) continue;
      // feet and head of the sprite: markers and the health tube follow the real figure size
      const fy = Y + FEET_Y, top = Y + bob - v.img.displayHeight * v.img.originY, fw = Math.min(CS * 0.8, v.img.displayWidth * 0.8);
      v.sh.setPosition(X, fy);
      if (e.slowT > 0) this.underG.lineStyle(3, 0x6fe3f5, 0.95).strokeEllipse(X, fy, fw, CS * 0.2);
      if (e.stunT > 0) for (let i = 0; i < 3; i++) { const a = gt * 5 + i * 2.1; this.mark('mk_star', X + Math.cos(a) * fw * 0.45, top + CS * 0.04 + Math.sin(a) * CS * 0.05, 0xffffff, 0.8); }
      if (e.poisonT > 0) for (let j = 0; j < 3; j++) this.mark('mk_bubble', X + (j - 1) * CS * 0.12, top + CS * 0.12 - ((gt * 1.5 + j * 0.33) % 1) * CS * 0.15, 0xffffff, 1, 0.9);
      // HerpDerp health tube: ink rim, glossy fill
      const bw = CS * (e.boss ? 0.8 : 0.56), by = Math.max(2, top - CS * 0.09), fr = Math.max(0, e.hp / e.maxhp);
      this.overG.fillStyle(0x2b1a0e, 0.95).fillRoundedRect(X - bw / 2 - 2, by - 2, bw + 4, 9, 4);
      this.overG.fillStyle(0x2a1708, 1).fillRoundedRect(X - bw / 2, by, bw, 5, 2.5);
      if (fr > 0.02) this.overG.fillStyle(fr > 0.35 ? 0x7bd453 : 0xe2554a, 1).fillRoundedRect(X - bw / 2, by, Math.max(5, bw * fr), 5, 2.5);
    }
    for (const [e, v] of this.creeps) {
      if (seen.has(e)) continue;
      // killed creeps fall over (dead frames), leaked ones just vanish into the keep
      const key = creepAtlas(e.kind, s.biomeKey);
      if (e.hp <= 0) this.dying.push({ img: v.img.setFrame('c_' + figOf(e.kind) + '_d0').setOrigin(...originOf(key, 'c_' + figOf(e.kind) + '_d0')).setPosition(cc(e.x), cc(e.y)).setDepth(depthAt(e.y, 2)), kind: e.kind, t: 0 });
      else v.img.destroy();
      v.sh.destroy(); this.creeps.delete(e);
    }
  }

  private stepDying(dt: number): void {
    const STEP = 0.09, HOLD = 0.35, FADE = 0.3;
    for (const d of this.dying) {
      d.t += dt * Math.max(1, this.ctrl.speed);
      const f = Math.min(DEAD_FRAMES - 1, Math.floor(d.t / STEP));
      d.img.setFrame('c_' + figOf(d.kind) + '_d' + f);
      const tEnd = DEAD_FRAMES * STEP + HOLD;
      d.img.setAlpha(d.t < tEnd ? 1 : Math.max(0, 1 - (d.t - tEnd) / FADE));
    }
    this.dying = this.dying.filter((d) => {
      if (d.t < DEAD_FRAMES * STEP + HOLD + FADE) return true;
      d.img.destroy();
      return false;
    });
  }

  private syncHero(s: GameState): void {
    const h = s.hero, k = HERO_UNIT, moving = !!h.goal, gt = this.gt, sel = this.ctrl.selection?.kind === 'hero';
    const hidden = s.picking;
    this.hero.img.setVisible(!hidden); this.heroLvl.setVisible(!hidden);
    if (hidden) return;
    const hp = this.ctrl.drawPos(h), X = cc(hp.x), Y = cc(hp.y), ph = gt * 9, walk = HERO_FRAMES - 1;
    const d = dirOf(h.x - this.hero.px, h.y - this.hero.py);
    if (d) { this.hero.dir = d; this.hero.px = h.x; this.hero.py = h.y; }
    const [pre, flip] = viewFrames('h_' + h.kind, this.hero.dir);
    const bob = moving ? -Math.abs(Math.sin(ph)) * k * 0.06 : Math.sin(gt * 2) * k * 0.03;
    const f = moving ? 1 + (Math.floor(ph / (Math.PI / 3)) % walk) : 0;
    const fr = pre + '_' + f, [ox, oy] = originOf(MAIN, fr);
    this.hero.img.setFrame(fr).setOrigin(ox, oy).setFlipX(flip).setPosition(X, Y + bob).setDepth(depthAt(h.y, 6));
    const fy = Y + FEET_Y;
    if (h.rageT > 0) this.underG.lineStyle(3, 0xe2554a, 0.9).strokeEllipse(X, fy, CS * 0.8, CS * 0.28);
    if (h.stunT > 0) {
      const top = Y + bob - this.hero.img.displayHeight * this.hero.img.originY;
      for (let i = 0; i < 3; i++) { const a = gt * 5 + i * 2.1; this.mark('mk_star', X + Math.cos(a) * CS * 0.25, top + CS * 0.04 + Math.sin(a) * CS * 0.05); }
    }
    this.underG.lineStyle(5, 0x2b1a0e, 0.85).strokeEllipse(X, fy, CS * 0.68, CS * 0.22);
    this.underG.lineStyle(3, sel ? 0xffffff : 0xffd43a, 1).strokeEllipse(X, fy, CS * 0.68, CS * 0.22);
    // level badge in the cell's lower right corner, inside the cell
    const bx = X + CS * 0.32, by = Y + CS * 0.3;
    this.mark('mk_badge', bx, by);
    this.heroLvl.setText(String(h.lvl)).setPosition(bx, by + 1);
  }

  private syncShots(s: GameState): void {
    const seen = new Set<Shot>();
    for (const sh of s.shots) {
      seen.add(sh);
      let v = this.shots.get(sh);
      const arc = sh.type === 'katapult' || sh.type === 'gift' || sh.type === 'feuer';
      if (!v) {
        v = { img: this.add.image(0, 0, MAIN, 'p_' + sh.type).setScale(K).setDepth(D_FX - 1), sh: arc ? this.add.image(0, 0, MAIN, 'shadow').setDisplaySize(CS * 0.2, CS * 0.08).setDepth(D_UNDER) : null };
        this.shots.set(sh, v);
      }
      const sp = this.ctrl.drawPos(sh), X = cc(sp.x), Y = cc(sp.y);
      if (arc) {
        const dist = Math.hypot(sh.tx - sh.x, sh.ty - sh.y), prog = Math.min(1, Math.max(0, 1 - dist / sh.d0));
        const lift = Math.sin(prog * Math.PI) * CS * (sh.type === 'feuer' ? 0.6 : 0.55);
        v.img.setPosition(X, Y - lift); v.sh!.setPosition(X, Y);
      } else if (sh.type === 'netz') {
        // the bard's notes wobble instead of spinning
        v.img.setPosition(X, Y + Math.sin(this.gt * 14) * CS * 0.04).setRotation(Math.sin(this.gt * 9) * 0.35);
      } else {
        v.img.setPosition(X, Y).setRotation(Math.atan2(sh.ty - sh.y, sh.tx - sh.x));
      }
    }
    for (const [sh, v] of this.shots) if (!seen.has(sh)) { v.img.destroy(); v.sh?.destroy(); this.shots.delete(sh); }
  }

  /** Range circles, build preview, hero route: outlines only (no translucent ground fills) */
  private drawIndicators(s: GameState): void {
    const sel = this.ctrl.selection, hov = this.ctrl.hover, h = s.hero, g = this.overG;
    this.ghost.setVisible(false);
    if (sel && sel.kind === 'tower') {
      const t = sel.tower;
      g.lineStyle(2, 0xfff3d6, 0.8).strokeCircle(cc(t.x), cc(t.y), rangeOf(s, t) * CS);
      g.lineStyle(3, 0xfff3d6, 0.9).strokeRect(t.x * CS + 3, t.y * CS + 3, CS - 6, CS - 6);
    } else if (!sel && hov && this.ctrl.buildMode && !s.over && !s.picking) {
      const i = hov.y * W + hov.x;
      const free = (!s.grid[i] || (s.offroad[i] === 1 && !s.towers.some((t) => t.x === hov.x && t.y === hov.y))) && !(hov.x === SPAWN.x && hov.y === SPAWN.y) && !(hov.x === EXIT.x && hov.y === EXIT.y);
      if (free && isItem(s.build)) {
        if (s.build === 'fackel') g.lineStyle(2, 0xffd43a, 0.55).strokeCircle(cc(hov.x), cc(hov.y), (LIGHT.torch - 1) * CS);
        const fr = s.build === 'fackel' ? 'torch' : 'slam4', [ox, oy] = originOf(MAIN, fr);
        this.ghost.setFrame(fr).setOrigin(ox, oy).setPosition(cc(hov.x), cc(hov.y)).setDepth(depthAt(hov.y, 3)).setVisible(true);
      } else if (free && !isItem(s.build)) {
        g.lineStyle(2, 0xfff3d6, 0.55).strokeCircle(cc(hov.x), cc(hov.y), TYPES[s.build].range * CS);
        const fr = 'tw_' + s.build + '_0', [ox, oy] = originOf(MAIN, fr);
        this.ghost.setFrame(fr).setOrigin(ox, oy).setPosition(cc(hov.x), cc(hov.y)).setDepth(depthAt(hov.y, 3)).setVisible(true);
      }
    }
    if (h.goal) {
      const pts = [{ x: h.x, y: h.y }, { x: h.tx, y: h.ty }, ...h.path];
      g.lineStyle(3, 0xf2c14e, 0.7);
      for (let i = 1; i < pts.length; i++) this.dashed(g, cc(pts[i - 1]!.x), cc(pts[i - 1]!.y), cc(pts[i]!.x), cc(pts[i]!.y), CS * 0.14, CS * 0.2);
      g.strokeCircle(cc(h.goal.x), cc(h.goal.y), CS * 0.22);
    }
    if (sel && sel.kind === 'hero') {
      g.lineStyle(2, 0xf2c14e, 0.75).strokeCircle(cc(h.x), cc(h.y), hRange(s) * CS);
      if (h.sk.pas > 0) {
        g.lineStyle(2, 0xf2c14e, 0.5);
        const r = AURA_R * CS, n = 48;
        for (let i = 0; i < n; i += 2) { const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2; g.beginPath(); g.arc(cc(h.x), cc(h.y), r, a0, a1); g.strokePath(); }
      }
    }
  }
  private dashed(g: Phaser.GameObjects.Graphics, x0: number, y0: number, x1: number, y1: number, on: number, off: number): void {
    const L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 1e-3) return;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    for (let d = 0; d < L; d += on + off) { const e = Math.min(L, d + on); g.lineBetween(x0 + ux * d, y0 + uy * d, x0 + ux * e, y0 + uy * e); }
  }

  /** Torches flicker; slam traps lie flat and burst while they are up */
  private syncItems(s: GameState): void {
    const seen = new Set<Item>(), up = spikesUp(s);
    for (const it of s.items) {
      seen.add(it);
      let img = this.items.get(it);
      if (!img) {
        const fr = it.kind === 'fackel' ? 'torch' : 'slam4', [ox, oy] = originOf(MAIN, fr);
        img = this.add.image(cc(it.x), cc(it.y), MAIN, fr).setOrigin(ox, oy).setScale(K).setDepth(it.kind === 'fackel' ? depthAt(it.y, 2) : D_FLAT);
        this.items.set(it, img);
      }
      if (it.kind === 'fackel') img.setScale(K * (1 + Math.sin(this.gt * 11 + it.x * 3 + it.y) * 0.03), K);
      else {
        const ph = (s.t % SPIKE_CYCLE) / SPIKE_UP;
        img.setFrame(up ? 'slam' + Math.min(3, Math.floor(ph * 4)) : 'slam4').setAlpha(up ? 1 : 0.75);
      }
    }
    for (const [it, img] of this.items) if (!seen.has(it)) { img.destroy(); this.items.delete(it); }
  }

  /** Portcullis: solid while closed, faint while open; plate and gate share a colour mark */
  private syncGates(s: GameState): void {
    let n = 0;
    for (const g of s.gates) {
      const v = this.gateViews.get(g);
      if (!v) continue;
      v.fence.setAlpha(g.open ? 0.3 : 1);
      const col = GATE_COL[n++ % GATE_COL.length]!;
      for (const [x, y] of [[g.x, g.y], [g.lx, g.ly]] as const) {
        const mx = x * CS + CS * 0.17, my = y * CS + CS * 0.2;
        this.mark('mk_diamond', mx, my, col);
      }
    }
  }

  /** Fog: dark everywhere except soft circles around the castle, the hero, towers and braziers (radii as in the sim) */
  private drawFog(s: GameState): void {
    const rt = this.fogRT;
    rt.setVisible(s.variants.fog);
    if (!s.variants.fog) return;
    rt.clear().fill(0x0d0a12, 0.88);
    const hole = (x: number, y: number, r: number): void => {
      this.brush.setDisplaySize(r * 2 * CS, r * 2 * CS);
      rt.erase(this.brush, cc(x), cc(y));
    };
    hole(EXIT.x, EXIT.y, LIGHT.castle);
    hole(s.hero.x, s.hero.y, LIGHT.hero);
    for (const t of s.towers) { const r = towerLight(s, t); if (r > 0) hole(t.x, t.y, r); }
    for (const it of s.items) if (it.kind === 'fackel') hole(it.x, it.y, LIGHT.torch * (1 + Math.sin(this.gt * 9 + it.x) * 0.02));
    rt.render();
  }

  private drawFx(dt: number): void {
    for (const it of this.fx) it.t += dt * this.ctrl.speed;
    this.fx = this.fx.filter((it) => {
      if (it.t < it.f.max) return true;
      it.img?.destroy();
      return false;
    });
    for (const it of this.fx) {
      const { f, t } = it, k = t / f.max;
      // HerpDerp fx sheets: ring = level-up burst, cloud = poison fog, slash/pop = smash at the hit point
      const base = f.kind === 'ring' ? 'fx_ring' : f.kind === 'cloud' ? 'fx_fog' : 'fx_smash';
      const fr = base + Math.min(4, Math.floor(k * 5));
      const x = f.kind === 'slash' ? f.tx! : f.x, y = f.kind === 'slash' ? f.ty! : f.y;
      if (!it.img) it.img = this.add.image(cc(x), cc(y), FX, fr).setDepth(D_FX).setTint(num(f.color));
      const img = it.img.setFrame(fr).setPosition(cc(x), cc(y));
      const d = f.kind === 'ring' ? f.r! * CS * 2 * (0.4 + 0.6 * k)
        : f.kind === 'cloud' ? f.r! * CS * 2 * (0.7 + 0.3 * k)
        : CS * (f.kind === 'slash' ? 0.9 : 0.6) * (0.6 + 0.4 * k);
      img.setScale(d / Math.max(1, img.frame.width)).setAlpha(f.kind === 'cloud' ? 0.75 * (1 - k * k) : 1 - k * 0.8);
    }
  }
}
