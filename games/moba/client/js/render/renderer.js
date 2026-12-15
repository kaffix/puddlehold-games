// Frame renderer: ground, depth-sorted sprites, effects and overlays.
import { HEROES, CREEPS, BUILDINGS, PLAYER_COLORS, ENEMY_COLOR, TEAM_COLORS } from '../../shared/data.js';
import { FLAG } from '../../shared/game.js';
import { SHOPS, MARKETS, CAMPS, BASES, VISION } from '../../shared/map.js';
import { Camera, TW, TH } from './iso.js';
import { Ground, buildDecor, terrainAt, VOID_BG } from './world.js';
import { Ambient } from './ambient.js';
import { Atmosphere } from './ambientLight.js';
import { shadowSprite } from './shadow.js';
import { getSprite, spriteTop, POSE, poseKeys, poseLen, hasDirSet } from './sprites.js';
import { headingDir, viewFor } from './facing.js';
import { asset, onAssets, setPixelScale, assetPending, wantAssets, reportMissing } from './assets.js';
import { blit, makeCanvas } from './draw.js';
import { spriteHit } from './spritepick.js';
import { STYLE } from './style.js';
import { drawTelegraph } from './telegraph.js';

import { t } from '../i18n.js';

const RADIUS = Object.fromEntries([
  ...Object.entries(HEROES).map(([k, v]) => [k, v.radius]),
  ...Object.entries(CREEPS).map(([k, v]) => [k, v.radius]),
  ...Object.entries(BUILDINGS).map(([k, v]) => [k, v.radius]),
]);

// Unit flag set while Jeanne's Blazing Faith runs (shared/game.js on the gameplay branch).
const FAITH = FLAG.FAITH || 2048;
// Status flags of the ten-heroes round (shared/game.js on the gameplay branch); each gets
// a readable overlay on the unit (drawStatus).
const ST = {
  SLOW: FLAG.SLOW || 4096, POISON: FLAG.POISON || 8192, CURSE: FLAG.CURSE || 16384, HIDDEN: FLAG.HIDDEN || 32768,
  ABSORB: FLAG.ABSORB || 65536, FEAR: FLAG.FEAR || 131072, BUFF: FLAG.BUFF || 262144, RAGE: FLAG.RAGE || 524288, DISARM: FLAG.DISARM || 1048576,
};
const ST_ANY = Object.values(ST).reduce((a, b) => a | b, 0);
// Colours by effect owner: gold for the player's own hero, turquoise for allies, red for enemies.
const ORIGIN = {
  own: { c: '#ffd24a', fill: 'rgba(255,210,74,.16)' },
  ally: { c: '#3ee0d0', fill: 'rgba(62,224,208,.16)' },
  enemy: { c: '#ff3a2a', fill: 'rgba(255,50,30,.18)' },
};

const PROJ_STYLE = {
  arrow: { arc: 0.6, color: '#d8c8a0' }, taxArrow: { arc: 0.6, color: '#f0c24a' },
  boulder: { arc: 3.5, color: '#8a8a80' }, bottle: { arc: 2, color: '#3f8a3a' },
  herb: { arc: 1, color: '#6cd04a' }, orb: { arc: 0.4, color: '#b061ff' },
  coin: { arc: 2, color: '#f0c24a' }, scroll: { arc: 1.5, color: '#efe3c0' },
  vial: { arc: 1.8, color: '#7adc3a' }, note: { arc: 0.5, color: '#d8a0ff' },
};

// Number of `<key>_0..N-1` frames on the sheet, 0 without any; cached, cleared when sheets load.
const fxCount = new Map();
onAssets(() => fxCount.clear());
function fxFrames(key) {
  let n = fxCount.get(key);
  if (n === undefined) {
    n = 0;
    while (asset(`${key}_${n}`)) n++;
    fxCount.set(key, n);
  }
  return n;
}
// Frame index at progress p (0..1) of an n-frame sequence, holding the last one.
const seqAt = (p, n) => Math.min(n - 1, Math.max(0, Math.floor(p * n)));
// First attack frame that no longer holds the missile, as a share of the attack animation
// (index / frame count), per shooter and missile kind.
// The shop building stands this far (world units, north-west) behind its pad: far enough that
// the pad's whole diamond lies in front of the building's ground line (pad is 74 px tall at
// zoom 1, one unit back is 32 px up).
const SHOP_BACK = 2.5;

const PROJ_RELEASE = {
  'monk:bottle': 4 / 6, 'catapult:boulder': 3 / 4, 'poacher:arrow': 4 / 6, 'bazaarArcher:arrow': 4 / 6, 'robin:arrow': 4 / 6,
  'glyphosat:vial': 3 / 7, 'papst:coin': 4 / 7, 'hildegard:herb': 3 / 6, 'barde:note': 2 / 6, 'ablass:scroll': 3 / 5, 'titheCount:coin': 4 / 6,
};
// Throwers whose sheet shows the missile loaded again on idle: they hold the release frame
// while their own missile is still in the air, so the stone is never in the cup and in flight.
const HOLD_RELEASE = new Set(['catapult']);

// Sheet animation played once at the point of an effect event, named after the ability
// (`fx_<ability>_<n>`) or, for the generic events, after the event itself. Events whose
// drawing already comes from a sheet (projectiles, meteor fall, teleport beam) are not listed.
const EVENT_FX = {
  roar: 'roar', smash: 'smash', heal: 'heal', vision: 'visionPct', arrowRain: 'arrowRain', meteor: 'meteorHit',
  shield: 'shield', banish: 'banish', unbanish: 'banish', level: 'levelup', tome: 'tome', chain: 'chainHit', slam: 'slam',
};
const EVENT_FX_D = { level: 1.2, heal: 0.8, vision: 0.7, arrowRain: 0.8 };
const AB_FX = { bossHeavy: 'heavy', bossRelicShock: 'holyAura' };
// Sultanate abilities show a painted prop from the hero's extra sheet (`fx_<hero>_<name>`).
const AB_PROP = {
  rakhshKick: 'rostam_rakhsh', tooHardStomp: 'rostam_crack', maceSmash: 'rostam_crack',
  hammerThrow: 'kaveh_hammer', anvilDrop: 'kaveh_anvil', apronBanner: 'kaveh_banner',
  anchorHook: 'sindbad_anchor', shipwreck: 'sindbad_wave', rocAttack: 'sindbad_roc',
  oilJar: 'alibaba_jar', openSesame: 'alibaba_door',
  mockingVerse: 'antara_arrow', camelLeap: 'antara_camel',
  honeyDraught: 'ibnsina_honey', canonThrow: 'ibnsina_book', bloodletting: 'ibnsina_leech',
  literalWish: 'dschinn_goat', backToLamp: 'dschinn_lamp', smokeCloud: 'dschinn_smoke',
  waterPump: 'dschasari_pump', automaton: 'dschasari_servant', gearTrap: 'dschasari_trap', elephantClock: 'dschasari_clock',
  goldPurse: 'harun_purse', treasury: 'harun_chest',
  thrillingTale: 'scheherazade_book', flyingCarpet: 'scheherazade_carpet', thousandNights: 'scheherazade_sleep',
};
// Props of a poachers' camp (kind 'campfire') relative to its fire: the tent stands behind it
// to the north-west, the woodpile to the east.
const CAMP_PROPS = [['tent', -2.4, -2.1], ['wood', 1.8, 0.5]];
// Buildings: draw scale of the sheet art and the height of the health bar above the ground.
const BUILD = {
  tower: { scale: 0.78, top: 200 },
  barracks: { scale: 0.85, top: 150 },
  burg: { scale: 0.82, top: 330 },
  ward: { scale: 1, top: 46 },
};
const isBuilding = (type) => !!BUILD[type];
// Rune colours by kind.
const RUNE_COLOR = { haste: '#ff5a3a', double: '#4a8cff', invis: '#c8d0ff', regen: '#5aff6a' };
// Vision radius of a unit for the fog overlay.
function visionOf(type) {
  if (HEROES[type]) return VISION.hero;
  if (CREEPS[type]) return VISION.creep;
  return VISION[type] || 0;
}

// Single-colour copy of a sprite for hero outlines, cached per image and colour.
const silhouettes = new WeakMap();
function silhouette(img, color) {
  let byColor = silhouettes.get(img);
  if (!byColor) silhouettes.set(img, (byColor = new Map()));
  let c = byColor.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  blit(g, img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  for (const k of ['ss', 'ax', 'ay', 'faceLeft']) c[k] = img[k];
  byColor.set(color, c);
  return c;
}

// Hero highlight relative to the viewer: own hero gold, allies green, enemies red.
const REL = { own: '#ffd23a', ally: '#4ee04a', enemy: '#ff3a2a' };

const PIXEL_BUDGET = 8.4e6;

// Decor drawn well below its size (no zoom-step variant at pixel scale 0.5): a copy shrunk once per
// device size with the high filter, drawn 1:1, instead of the per-frame 'low' filter that drops
// pixels and softens the edges (as Siege, revision 11.11.2026). `ps` is the pixel scale the copy is for.
function shrunkDecor(img, k, ps) {
  const W = Math.round(img.width * k), H = Math.round(img.height * k);
  if (W < 1 || H < 1) return img;
  const m = (img.shrunk ??= new Map()), id = W * 8192 + H;
  let c = m.get(id);
  if (!c) {
    if (m.size > 3) m.clear();
    c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    blit(g, img, 0, 0, W, H);
    Object.assign(c, { ax: (img.ax * W) / img.width, ay: (img.ay * H) / img.height, ss: ps, faceLeft: img.faceLeft });
    m.set(id, c);
  }
  return c;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cam = new Camera();
    // Last movement direction per unit id, for figures with a directional sheet.
    this.headings = new Map();
    // Canvas text follows the skin: a skin may set --canvas-font and --canvas-px (a pixel font
    // is sharp only at its design size), otherwise the base serif at the sizes the call sites ask.
    this.fontFamily = 'serif'; this.fontPx = 0; this.fontChecked = 0;
    this.ground = new Ground();
    this.decor = buildDecor();
    this.ambient = new Ambient(this.decor);
    this.atmo = new Atmosphere(canvas);
    this.fx = [];
    this.parts = [];
    this.texts = [];
    // Red screen edge after the own hero is hurt, 0..1, fades out.
    this.hurtFlash = 0;
    this.hurtText = null;
    this.barks = new Map();
    this.marker = null;
    this.time = 0;
    this.hover = null;
    this.resize();
  }

  resize() {
    // The backing store matches the CSS size times the device pixel ratio, so the browser never
    // rescales the canvas. Very dense screens render at a whole-number fraction of their ratio
    // (3 -> 1.5, scaled 2x by the browser), which keeps the pixel grid regular and the cost low.
    // HerpDerp v6: the whole store also stays under the pixel budget of one 4K screen, and
    // `level` steps coarser when the frame rate shows the device cannot keep up (lowerQuality).
    const real = window.devicePixelRatio || 1;
    let k = Math.ceil(real / 2) + (this.level || 0);
    while (real / (k + 1) >= 0.5 && innerWidth * innerHeight * (real / k) ** 2 > PIXEL_BUDGET) k++;
    const dpr = Math.max(real / k, Math.min(real, 0.5));
    this.dpr = dpr;
    this.cam.setDpr(dpr);
    this.canvas.width = Math.round(innerWidth * dpr);
    this.canvas.height = Math.round(innerHeight * dpr);
    this.cam.w = innerWidth;
    this.cam.h = innerHeight;
  }

  // One step coarser backing store; false when already at the floor.
  lowerQuality() {
    const before = this.dpr;
    this.level = (this.level || 0) + 1;
    this.resize();
    if (this.dpr < before) return true;
    this.level--;
    this.resize();
    return false;
  }

  // ---------- events -> effects ----------

  addEvents(evs, state) {
    for (const e of evs) {
      if ((e.k === 'fx' || e.k === 'tele') && AB_PROP[e.ab]) this.prop(e);
      switch (e.k) {
        case 'proj': {
          // The sim launches the missile with the attack; the sheet still shows it in the hand for
          // the first frames, so drawing starts at the release frame and the flight is shortened
          // by the same amount, which keeps the landing in sync with the hit.
          const rel = (PROJ_RELEASE[`${e.src}:${e.p}`] || 0) * 0.33;
          this.fx.push({ kind: 'proj', p: e.p, src: e.src, x: e.x, y: e.y, tx: e.tx, ty: e.ty, t: -rel, d: Math.max(0.08, e.d - rel), tid: e.tid });
          break;
        }
        case 'death':
          this.puff(e.x, e.y, '#8a7a60', 8);
          if (!isBuilding(e.ty)) this.fx.push({ kind: 'corpse', ty: e.ty, x: e.x, y: e.y, t: 0, d: poseKeys(e.ty, POSE.DEAD).length > 1 ? 1.8 : 1.2 });
          else this.puff(e.x, e.y, '#3a3a3a', 40, 3);
          break;
        case 'gold':
          if (state.me && e.pid !== undefined) this.texts.push({ x: e.x, y: e.y, text: `+${e.v}`, color: e.tax ? '#ffe680' : '#f0c24a', t: 0, d: 1.2, big: !!e.tax });
          break;
        case 'hurt':
          this.hurt(e, state);
          break;
        case 'bark':
          this.barks.set(e.id, { text: t(e.key), t: 0, d: 5 });
          break;
        case 'fx':
          this.effect(e, this.originOf(e, state));
          this.poseFor(e, state);
          break;
        case 'tele':
          this.telegraph(e, state);
          break;
        case 'kill':
          break;
      }
    }
  }

  // Own hero hurt: flash the screen edge and float the damage. Hits that land within a short
  // window add up in one number, so damage over time does not flood the screen.
  hurt(e, state) {
    const me = state.myHero();
    if (!me || e.v < 1) return;
    this.hurtFlash = Math.min(1, Math.max(this.hurtFlash, 0.5 + e.f * 5));
    const big = e.f >= 0.08 || !!e.tw;
    const color = e.m ? '#d87aff' : '#ff4a3a';
    const cur = this.hurtText;
    if (cur && cur.t < 0.25 && this.texts.includes(cur)) {
      cur.v += e.v;
      cur.text = `-${cur.v}`;
      cur.big = cur.big || big;
      if (e.m) cur.color = color;
      return;
    }
    this.hurtText = { x: me.x + (Math.random() - 0.5) * 1.2, y: me.y + (Math.random() - 0.5) * 1.2, z: spriteTop(me.type) + 24, v: e.v, text: `-${e.v}`, color, t: 0, d: 1.1, big };
    this.texts.push(this.hurtText);
  }

  // Screen edge in red: a flash after each hit, a slow pulse while health is low.
  drawHurtVignette(ctx, dt, state) {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.6);
    const me = state.me;
    const low = me && !me.dead && me.mhp > 0 && me.hp / me.mhp < 0.3 ? 0.45 + 0.15 * Math.sin(this.time * 5) : 0;
    const a = Math.min(0.85, Math.max(this.hurtFlash * 0.8, low));
    if (a <= 0.01) return;
    const { w, h } = this.cam;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const r = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(w / 2, h / 2, r * 0.35, w / 2, h / 2, r);
    g.addColorStop(0, 'rgba(200,20,10,0)');
    g.addColorStop(0.5, `rgba(200,20,10,${(a * 0.45).toFixed(3)})`);
    g.addColorStop(1, `rgba(200,20,10,${a.toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Enemy towers aiming at the own hero: a red beam from the tower and a warning sign above the hero.
  drawTowerAggro(ctx, state) {
    const ids = state.me?.ag;
    const me = state.myHero();
    if (!ids?.length || !me || state.me.dead) return;
    const zf = this.cam.zoom;
    const pulse = 0.8 + 0.2 * Math.sin(this.time * 10);
    const hs = this.cam.toScreen(me.x, me.y, spriteTop(me.type) * 0.5);
    ctx.save();
    ctx.lineCap = 'round';
    // Target ring at the hero's feet, so the warning reads even when the beam is short.
    const feet = this.cam.toScreen(me.x, me.y, 0);
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#ff3a2a';
    ctx.lineWidth = 3 * zf;
    ctx.beginPath();
    ctx.ellipse(feet.x, feet.y, (26 + 4 * Math.sin(this.time * 10)) * zf, (13 + 2 * Math.sin(this.time * 10)) * zf, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const id of ids) {
      const b = state.ents.get(id);
      if (!b) continue;
      const bs = this.cam.toScreen(b.x, b.y, (BUILD[b.type]?.top || 80) * 0.75);
      ctx.globalAlpha = pulse;
      ctx.setLineDash([10 * zf, 7 * zf]);
      ctx.lineDashOffset = -this.time * 40 * zf;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.lineWidth = 6 * zf;
      ctx.beginPath(); ctx.moveTo(bs.x, bs.y); ctx.lineTo(hs.x, hs.y); ctx.stroke();
      ctx.strokeStyle = '#ff3a2a';
      ctx.lineWidth = 3.5 * zf;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.75 + 0.25 * Math.sin(this.time * 10);
    // Beside the hero, clear of the name tag and the rising damage numbers.
    const sx = hs.x - 38 * zf, sy = hs.y + 8 * zf;
    this.uiIcon(ctx, 'st_bang2', sx, sy - 8 * zf, 22 * zf);
    ctx.restore();
  }

  // True when another player plays the same hero type; all of them then wear their player
  // colour (so each matches their name tag), a hero taken once keeps the painted colours.
  dupHero(state, e) {
    const hs = state.snap?.h;
    if (!hs) return false;
    for (const h of hs) if (h.ty === e.type && h.id !== e.id) return true;
    return false;
  }

  // Marks the caster (or the boss winding up a slam) so it shows its cast / special pose.
  poseFor(e, state) {
    if (e.src !== undefined && e.n !== 'meteor') {
      const u = state.ents.get(e.src);
      if (!u) return;
      u.castT = 0.5;
      if (e.ab === 'blazingFaith') u.ultT = 1.5;
      return;
    }
    if (e.n === 'slamWarn') {
      let best = null, bd = (e.r || 2) + 2;
      for (const u of state.ents.values()) {
        if (!(u.flags & FLAG.BOSS)) continue;
        const d = Math.hypot(u.x - e.x, u.y - e.y);
        if (d < bd) { bd = d; best = u; }
      }
      if (best) best.specialT = e.d || 1.2;
    }
  }

  // Who an effect belongs to: 'own' (the player's hero), 'ally' (another hero) or 'enemy'
  // (creeps and bosses, whose events carry no source); null for neutral ones like teleports.
  originOf(e, state) {
    if (e.n === 'tp' || e.n === 'level' || e.n === 'tome') return null;
    if (e.src === undefined) return 'enemy';
    if (state.me && e.src === state.me.id) return 'own';
    const u = state.ents.get(e.src);
    return u && u.team !== 0 ? 'enemy' : 'ally';
  }

  // Sheet animation name for an event: the ability's own, else the event's; null without frames.
  fxName(e) {
    // The warning marks the target, the falling rock (kind 'meteor') is the animation; the
    // impact of a meteor plays the generic hit, not the ability's falling frames again.
    if (e.n === 'meteorWarn') return null;
    // Boss patterns borrow the general sheets (the heavy blow plays fx_heavy).
    const ab = e.n === 'meteor' && /Meteor|endOfDays/.test(e.ab || '') ? null : AB_FX[e.ab] || e.ab;
    if (ab && fxFrames(`fx_${ab}`)) return ab;
    if (e.n === 'tp' && e.ab) return null;
    const n = EVENT_FX[e.n];
    return n && fxFrames(`fx_${n}`) ? n : null;
  }

  // Telegraph event from gameplay: { shape, x, y, r, r2, a, w, d, side, kind, follow, src, ab }.
  // Enemy zones are red (danger), gas green or flame orange; hero zones take the owner's
  // colour (gold own, turquoise ally) or the emerald / yellow / blue of heal, buff and shield.
  telegraph(e, state) {
    const mine = state.snap ? state.snap.tm0 : 0;
    const origin = e.team !== mine ? 'enemy' : state.me && e.src === state.me.id ? 'own' : 'ally';
    const O = ORIGIN[origin];
    const kind = e.kind === 'danger' ? 'warn' : e.kind || 'warn';
    const f = { kind: 'tele', type: kind, shape: e.shape || 'circle', x: e.x, y: e.y, r: e.r || 1, r2: e.r2, a: e.a, w: e.w, t: 0, d: e.d || 1.5, origin, follow: e.follow, seed: (this.fx.length * 7919 + Math.floor(this.time * 97)) & 0xffff };
    if (kind === 'warn') { f.color = O.c; f.fill = O.fill; f.charge = !e.follow && e.d <= 3; }
    else if (kind === 'poison' || kind === 'fire') { f.edge = O.c; f.hold = true; }
    else { f.hold = e.d > 1.2; f.grow = !f.hold; }
    if (f.follow) { const u = state.ents.get(f.follow); if (u) { f.x = u.x; f.y = u.y; } }
    // The gameplay telegraph carries the real shape: it replaces the one the paired fx made.
    const dup = this.sameTele(f.x, f.y, false);
    if (dup >= 0) this.fx.splice(dup, 1);
    f.game = true;
    this.fx.push(f);
  }

  // Gameplay announces an area twice, as a `tele` (shape, duration) and as the `fx` that
  // carries animation and particles. Index of a fresh telegraph at the same spot from the
  // other source, or -1, so each area shows one ground mark.
  sameTele(x, y, game) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      if (f.kind !== 'tele') continue;
      if (f.t > 0.2) break;
      if (!!f.game === game && Math.abs(f.x - x) < 0.6 && Math.abs(f.y - y) < 0.6) return i;
    }
    return -1;
  }

  // One painted prop per cast: the first event of an ability places it, later ones of the
  // same cast (pulses, chained hits) are skipped.
  prop(e) {
    const key = `fx_${AB_PROP[e.ab]}`;
    if (!asset(key)) return;
    if (this.fx.some((f) => f.kind === 'prop' && f.key === key && f.src === e.src && f.t < 0.4)) return;
    this.fx.push({ kind: 'prop', key, src: e.src, x: e.x, y: e.y, t: 0, d: 1.1 });
  }

  effect(e, origin = null) {
    const ring = (color, r, d, opts = {}) => this.fx.push({ kind: 'ring', x: e.x, y: e.y, r, color, t: 0, d, origin, ...opts });
    // Ground telegraph (telegraph.js): hostile grids in the owner's colour, friendly glow rings.
    const tele = (type, r, d, opts = {}) => {
      if (this.sameTele(e.x, e.y, true) >= 0) return;
      this.fx.push({ kind: 'tele', type, x: e.x, y: e.y, r, t: 0, d, origin, seed: (this.fx.length * 7919 + Math.floor(this.time * 97)) & 0xffff, ...opts });
    };
    // With a sheet animation for the event the particle bursts stay off; the rings remain,
    // they carry the owner colour and the area.
    const an = this.fxName(e);
    // Timed areas (fields, warnings) loop their frames for the duration, the rest play once.
    if (an && e.pts) for (const [x, y] of e.pts) this.fx.push({ kind: 'anim', name: an, x, y, t: 0, d: 0.5 });
    else if (an) this.fx.push({ kind: 'anim', name: an, x: e.x, y: e.y, t: 0, d: e.d || EVENT_FX_D[e.n] || 0.6, loop: !!e.d });
    const burst = !an;
    // Warning areas take the owner's colour, so a player can tell whose hit is coming.
    const O = ORIGIN[origin] || ORIGIN.enemy;
    switch (e.n) {
      case 'roar':
        // Jeanne's faith pulse is the same ring in gold.
        if (e.ab === 'faithPulse') { ring('#ffd24a', e.r, 0.6, { grow: true, width: 5 }); burst && this.rise(e.x, e.y, e.r, '#fff0a0', 16); }
        else { ring('#ff9a3a', e.r, 0.6, { grow: true, width: 5 }); burst && this.puff(e.x, e.y, '#ffcf8a', 14, 2); }
        break;
      case 'smash': ring('#f0c24a', 1.6, 0.4, { grow: true, width: 4 }); burst && this.spark(e.x, e.y, '#fff2a0', 14); break;
      case 'heal': tele('heal', e.r, e.d || 0.8, { hold: !!e.d }); burst && this.rise(e.x, e.y, e.r, '#9cff7a', 30); break;
      case 'vision':
        // A hostile "vision" is a debuff on the player (mockery, feathers): a warning, not a shield.
        if (origin === 'enemy') tele('warn', e.r, e.d || 0.7, { color: O.c, fill: O.fill });
        else tele('shield', e.r, e.d || 0.7, { hold: !!e.d });
        if (!an) ring('rgba(0,0,0,0)', e.r, 0.7, { width: 0.1, eye: true });
        burst && this.rise(e.x, e.y, e.r, '#bfe0ff', 20);
        break;
      case 'arrowRain':
        ring('#d8c8a0', e.r, 0.6, { dashed: true });
        for (let i = 0; i < (burst ? 28 : 0); i++) {
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * e.r;
          this.fx.push({ kind: 'fall', x: e.x + Math.cos(a) * rr, y: e.y + Math.sin(a) * rr, t: -Math.random() * 0.3, d: 0.35, color: '#d8c8a0' });
        }
        break;
      case 'meteorWarn':
        tele('warn', e.r, e.d, { color: O.c, fill: O.fill });
        this.fx.push({ kind: 'meteor', x: e.x, y: e.y, t: 0, d: e.d, ab: e.ab });
        break;
      case 'meteor':
        if (e.ab === 'blazingFaith') {
          ring('#ffd24a', e.r, 0.6, { grow: true, width: 6, fill: 'rgba(255,210,74,.2)' });
          burst && this.spark(e.x, e.y, '#fff0a0', 30);
          burst && this.rise(e.x, e.y, e.r, '#ffe680', 40);
        } else {
          ring('#ff8a2a', e.r, 0.5, { grow: true, width: 6 });
          burst && this.puff(e.x, e.y, '#ff7a2a', 40, 4);
          burst && this.puff(e.x, e.y, '#3a2a20', 20, 3);
        }
        this.shake = 0.25;
        break;
      case 'shield': tele('shield', e.r || 1.4, e.d || 0.5, { grow: !e.d, hold: !!e.d }); break;
      case 'banish': ring('#b061ff', 1.4, 0.6, { grow: true }); burst && this.spark(e.x, e.y, '#d6a8ff', 16); break;
      case 'unbanish': ring('#b061ff', 2, 0.4, { grow: true, width: 4 }); break;
      case 'deny':
        this.texts.push({ x: e.x, y: e.y, text: '!', color: '#e8e8e8', t: 0, d: 1, big: true });
        break;
      case 'tpWarn': ring('#8ad0ff', 1.3, e.d || 3, { pulse: true, width: 3 }); break;
      case 'tp': if (!an) this.fx.push({ kind: 'beam', x: e.x, y: e.y, t: 0, d: 0.7, color: '#8ad0ff' }); break;
      case 'level':
        ring('#f0c24a', 2, 0.9, { grow: true, width: 4 });
        this.texts.push({ x: e.x, y: e.y, text: t('fx.level'), color: '#ffe680', t: 0, d: 1.6, big: true });
        burst && this.rise(e.x, e.y, 1.2, '#ffe680', 16);
        break;
      case 'tome': burst && this.rise(e.x, e.y, 0.8, '#d6a8ff', 10); break;
      // Chain hits arrive with the struck points (`pts`) or, per target, with x/y only.
      case 'chain':
        if (e.pts) this.fx.push({ kind: 'chain', pts: e.pts, t: 0, d: 0.3 });
        else { ring('#e8d8ff', 0.7, 0.35, { grow: true, width: 3 }); burst && this.spark(e.x, e.y, '#d6c0ff', 10); }
        break;
      case 'slamWarn': tele('warn', e.r, e.d, { color: O.c, fill: O.fill }); break;
      // Generic area telegraph from gameplay: { n: 'area', kind: 'warn'|'poison'|'fire'|'heal'|'buff'|'shield', x, y, r, d, src? }.
      // Hostile kinds hold their full area for the duration; `warn` charges up when `charge` is set.
      case 'area': {
        const kind = e.kind || 'warn';
        if (kind === 'warn') tele('warn', e.r, e.d || 1.5, { color: O.c, fill: O.fill, charge: e.charge !== false });
        else if (kind === 'poison' || kind === 'fire') tele(kind, e.r, e.d || 3, { hold: true });
        else tele(kind, e.r, e.d || 2, { hold: true });
        break;
      }
      case 'slam': ring('#a07040', e.r, 0.5, { grow: true, width: 7 }); burst && this.puff(e.x, e.y, '#a08060', 30, e.r * 0.8); this.shake = 0.3; break;
    }
  }

  puff(x, y, color, n, spread = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * 2 * spread;
      this.parts.push({ x, y, z: 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 20 + Math.random() * 40, t: 0, d: 0.5 + Math.random() * 0.5, color, size: 2 + Math.random() * 3 });
    }
  }

  spark(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
      this.parts.push({ x, y, z: 20, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 30 + Math.random() * 60, t: 0, d: 0.4, color, size: 1.8 });
    }
  }

  rise(x, y, r, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * r;
      this.parts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr, z: 0, vx: 0, vy: 0, vz: 40 + Math.random() * 40, t: -Math.random() * 0.3, d: 0.9, color, size: 2, nograv: true });
    }
  }

  setMarker(x, y, attack) {
    this.marker = { x, y, t: 0, attack };
  }

  // ---------- picking ----------

  pick(state, px, py) {
    let best = null, bestDepth = -Infinity, bestHero = null, heroDist = Infinity;
    for (const e of state.ents.values()) {
      if (isBuilding(e.type) && e.type !== 'ward') {
        if (e.flags & FLAG.DEAD) continue;
        const s = this.cam.toScreen(e.x, e.y);
        const img = this.buildingImage(e);
        let hit;
        if (img) hit = spriteHit(img, s.x, s.y, this.cam.zoom, BUILD[e.type].scale, px, py);
        else {
          const rr = RADIUS[e.type] * TW * 0.5 * this.cam.zoom;
          const top = BUILD[e.type].top * this.cam.zoom;
          hit = Math.abs(px - s.x) < rr && py < s.y + rr * 0.3 && py > s.y - top;
        }
        if (hit) {
          if (e.x + e.y > bestDepth) { best = e; bestDepth = e.x + e.y; }
        }
        continue;
      }
      if (e.flags & FLAG.BANISH) continue;
      const s = this.cam.toScreen(e.x, e.y);
      const hero = e.slot >= 0 && !(state.me && e.id === state.me.id);
      // Heroes get a wider box down to their ring and win over creeps and buildings in front of
      // them, so a hero standing in its creep wave can still be clicked.
      const pad = hero ? 1.3 : 1;
      const top = spriteTop(e.type) * this.cam.zoom * (hero ? 1.1 : 1);
      const half = Math.max(12, RADIUS[e.type] * 26) * this.cam.zoom * pad;
      if (px > s.x - half && px < s.x + half && py < s.y + (hero ? 12 : 6) * this.cam.zoom && py > s.y - top) {
        if (hero) {
          // Nearest hero to the cursor, measured at mid-body.
          const d = Math.hypot(px - s.x, py - (s.y - top / 2));
          if (d < heroDist) { bestHero = e; heroDist = d; }
        } else if (e.x + e.y > bestDepth) { best = e; bestDepth = e.x + e.y; }
      }
    }
    return bestHero || best;
  }

  // ---------- frame ----------

  frame(dt, state, opts) {
    if (!this.fontPx && (this.fontChecked++ & 31) === 0) this.readFont();
    this.time += dt;
    const { ctx, cam } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Sets with zoom-step variants hand out the one rasterised for this scale, blitted 1:1.
    setPixelScale(cam.zoom * this.dpr);
    // A sheet pixel covers zoom * dpr / 2 device pixels: at 1:1 or larger draw it hard-edged,
    // when shrinking let the browser average the pixels (a nearest pick would drop rows).
    // At pixel scale 1 the figures come as exact @1 variants, so smoothing would only blur them.
    const pixel = (cam.zoom * this.dpr) / 2;
    ctx.imageSmoothingEnabled = pixel < 1 && Math.abs(pixel - 0.5) > 1e-6;
    // 'high' resampling costs two thirds more per frame in software rendering; the 2:1 box
    // filter of 'low' is exact at zoom 1 anyway.
    ctx.imageSmoothingQuality = 'low';
    let shx = 0, shy = 0;
    if (this.shake > 0) {
      this.shake -= dt;
      shx = this.snap((Math.random() - 0.5) * 8);
      shy = this.snap((Math.random() - 0.5) * 6);
    }
    ctx.translate(shx, shy);
    ctx.fillStyle = VOID_BG;
    ctx.fillRect(-10, -10, cam.w + 20, cam.h + 20);
    this.ground.draw(ctx, cam, this.dpr);
    this.waterSparkles(ctx);

    this.drawGroundFx(ctx, dt, state, opts);

    const b = cam.visibleBounds(10);
    const items = [];
    for (const d of this.decor) {
      if (d.x < b.x0 || d.x > b.x1 || d.y < b.y0 || d.y > b.y1) continue;
      items.push({ depth: d.x + d.y, decor: d });
    }
    for (const p of SHOPS) {
      items.push({ depth: p.x + p.y - 1, pad: 'shop', x: p.x, y: p.y });
      items.push({ depth: p.x + p.y - 2 * SHOP_BACK, shop: true, x: p.x - SHOP_BACK, y: p.y - SHOP_BACK });
    }
    for (const m of MARKETS) items.push({ depth: m.x + m.y, market: true, x: m.x, y: m.y });
    const rn = state.snap?.rn;
    if (rn) items.push({ depth: rn[0] + rn[1], rune: rn });
    // Neutral camps: the stone circle or cave lies behind everything inside it, the fire sits
    // at the centre like a unit.
    CAMPS.forEach((c, i) => {
      if (c.x < b.x0 - 8 || c.x > b.x1 + 8 || c.y < b.y0 - 8 || c.y > b.y1 + 8) return;
      if (c.kind !== 'campfire') items.push({ depth: c.x + c.y - c.r, camp: c, part: 'site' });
      else {
        // A poachers' camp is a tent behind the fire and a woodpile beside it (small camps keep
        // the woodpile only); both sort like props at their own spot.
        for (const [part, dx, dy] of CAMP_PROPS) {
          if (c.small && part === 'tent') continue;
          items.push({ depth: c.x + dx + c.y + dy, camp: c, part, x: c.x + dx, y: c.y + dy });
        }
      }
      items.push({ depth: c.x + c.y, camp: c, part: 'fire', lit: !state.snap?.cp || state.snap.cp[i] !== 0 });
    });
    this.ambient.update(dt);
    for (const it of this.ambient.items(b)) items.push(it);
    for (const e of state.ents.values()) {
      if (e.x < b.x0 - 6 || e.x > b.x1 + 6 || e.y < b.y0 - 6 || e.y > b.y1 + 6) continue;
      items.push({ depth: e.x + e.y, ent: e });
    }
    for (const f of this.fx) if (f.kind === 'corpse' && f.x >= b.x0 && f.x <= b.x1 && f.y >= b.y0 && f.y <= b.y1) items.push({ depth: f.x + f.y - 0.3, corpse: f });
    items.sort((a, c) => a.depth - c.depth);
    for (const it of items) {
      if (it.decor) this.drawDecor(ctx, it.decor);
      else if (it.amb) this.drawAmbient(ctx, it.amb);
      else if (it.pad) this.drawPad(ctx, it.pad, it.x, it.y, state, opts);
      else if (it.shop) this.drawShop(ctx, it.x, it.y);
      else if (it.market) this.drawMarket(ctx, it.x, it.y);
      else if (it.rune) this.drawRune(ctx, it.rune);
      else if (it.camp) this.drawCamp(ctx, it);
      else if (it.corpse) this.drawCorpse(ctx, it.corpse);
      else this.drawEnt(ctx, it.ent, state, opts);
    }

    // X-ray outline for the own hero when a Burg hides it.
    const me = state.myHero();
    if (me && BASES.some((c) => Math.hypot(me.x - c.x, me.y - c.y) < 10 && me.x + me.y < c.x + c.y)) {
      ctx.globalAlpha = 0.4;
      this.drawEnt(ctx, me, state, opts, true);
      ctx.globalAlpha = 1;
    }

    this.drawAirFx(ctx, dt);
    if (opts.fog !== false && state.snap?.ph === 'play') this.drawFog(ctx, state);
    this.drawTowerAggro(ctx, state);
    this.drawOverlays(ctx, dt, state, opts);
    this.drawHurtVignette(ctx, dt, state);
    setPixelScale(0);
  }

  drawAmbient(ctx, a) {
    if (a.shadow) this.softShadow(ctx, a.x, a.y, (a.r || 0.3) * 0.8);
    this.drawSprite(ctx, this.fitted(a.img), a.x, a.y, a.left, a.z, 1, a.walk !== undefined ? this.motion(a.moving ? POSE.WALK : POSE.IDLE, a.walk, 0, a.left, a.walk, a.lean) : null);
  }

  // Body motion on top of the sheet frames, so figures stop gliding like stickers: a walk
  // lands twice per cycle (bob, a lean into the step, a squash on the landing), an attack
  // lunges forward, and a standing figure breathes. Amounts are in fractions of the sprite.
  // True while a missile this unit launched (same type, launched from where it stands) flies.
  missileInFlight(e) {
    return this.fx.some((x) => x.kind === 'proj' && x.src === e.type && x.t < x.d && Math.abs(x.x - e.x) < 1 && Math.abs(x.y - e.y) < 1);
  }

  motion(pose, walkT, atkT, left, t, lean = 1) {
    const dir = (left ? -1 : 1) * lean;
    if (pose === POSE.WALK) {
      const ph = (walkT || 0) * 4 * Math.PI; // two steps per half-second cycle
      const land = Math.max(0, -Math.sin(ph)); // 1 at the landing of each step
      return { rot: dir * (0.05 + 0.03 * Math.sin(ph)), sx: 1 + 0.04 * land, sy: 1 - 0.05 * land + 0.03 * Math.max(0, Math.sin(ph)) };
    }
    if (pose === POSE.ATK) {
      const k = Math.min(1, Math.max(0, (atkT || 0) / 0.33));
      const lunge = Math.sin(k * Math.PI);
      return { rot: dir * 0.08 * lunge, sx: 1 + 0.05 * lunge, sy: 1 - 0.03 * lunge };
    }
    if (pose === POSE.IDLE) {
      const br = Math.sin(t * 2.2);
      return { sx: 1 + 0.008 * br, sy: 1 + 0.015 * br };
    }
    return null;
  }

  // Soft shadow, stretched to the lower left (sun from the upper right).
  softShadow(ctx, x, y, size) {
    if (STYLE.shadows === false) return;
    const img = shadowSprite();
    const s = this.cam.toScreen(x, y);
    const w = img.width * size * this.cam.zoom * 1.25, h = img.height * size * this.cam.zoom;
    blit(ctx, img, this.snap(s.x - w / 2 - w * 0.16), this.snap(s.y - h / 2 + h * 0.1), w, h);
  }

  waterSparkles(ctx) {
    const b = this.cam.visibleBounds(0);
    ctx.fillStyle = 'rgba(220,240,255,.5)';
    for (let i = 0; i < 60; i++) {
      const ph = (this.time * 0.4 + i * 0.137) % 1;
      const seed = Math.floor(this.time * 0.4 + i * 0.137);
      const x = b.x0 + ((i * 7919 + seed * 104729) % 1000) / 1000 * (b.x1 - b.x0);
      const y = b.y0 + ((i * 6271 + seed * 7727) % 1000) / 1000 * (b.y1 - b.y0);
      const tt = terrainAt(Math.floor(x), Math.floor(y));
      if (tt !== 'puddle') continue;
      const s = this.cam.toScreen(x, y);
      ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.6;
      ctx.fillRect(s.x - 3 * this.cam.zoom, s.y, 6 * this.cam.zoom, 1.2);
    }
    ctx.globalAlpha = 1;
  }

  // Ground ellipse with a saw-tooth edge (enemy effects).
  isoJagged(ctx, x, y, r, teeth = 32, amp = 0.09) {
    const s = this.cam.toScreen(x, y);
    const rx = r * (TW / 2) * Math.SQRT2 * this.cam.zoom, ry = r * (TH / 2) * Math.SQRT2 * this.cam.zoom;
    ctx.beginPath();
    for (let i = 0; i <= teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2;
      const k = i % 2 ? 1 + amp : 1 - amp;
      const px = s.x + Math.cos(a) * rx * k, py = s.y + Math.sin(a) * ry * k;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  isoEllipse(ctx, x, y, r, z = 0) {
    const s = this.cam.toScreen(x, y, z);
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, Math.max(0.1, r * (TW / 2) * Math.SQRT2 * this.cam.zoom), Math.max(0.1, r * (TH / 2) * Math.SQRT2 * this.cam.zoom), 0, 0, Math.PI * 2);
  }

  drawGroundFx(ctx, dt, state, opts) {
    // range ring under own hero
    const me = state.myHero();
    if (me) {
      this.isoEllipse(ctx, me.x, me.y, 0.9);
      ctx.strokeStyle = PLAYER_COLORS[me.slot] || '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (opts.aim) {
      const a = opts.aim;
      this.isoEllipse(ctx, a.x, a.y, a.r);
      ctx.fillStyle = 'rgba(240,194,74,.15)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,194,74,.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    // Blazing Faith: a flickering golden flame ring travels with Jeanne while the flag is set.
    for (const e of state.ents.values()) {
      if (!(e.flags & FAITH) || (e.flags & FLAG.DEAD)) continue;
      const fl = 0.8 + 0.2 * Math.sin(this.time * 23) + 0.1 * Math.sin(this.time * 41);
      this.isoEllipse(ctx, e.x, e.y, 6 * (0.98 + 0.03 * Math.sin(this.time * 17)));
      ctx.fillStyle = `rgba(255,200,60,${0.08 * fl})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255,170,40,${0.9 * fl})`;
      ctx.lineWidth = 5 * this.cam.zoom;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,240,160,${0.8 * fl})`;
      ctx.lineWidth = 2 * this.cam.zoom;
      ctx.stroke();
      // Little tongues of flame along the ring: the brazier's flame sprite, small and flickering.
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + this.time * 0.6;
        const s = this.cam.toScreen(e.x + Math.cos(a) * 6, e.y + Math.sin(a) * 6);
        const k = 0.4 + 0.2 * Math.abs(Math.sin(this.time * 9 + i * 1.7));
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.scale(0.45, k);
        this.drawFx(ctx, `fx_flame_${Math.floor(this.time * 10 + i) % 4}`, { x: 0, y: 0 });
        ctx.restore();
      }
    }
    if (this.hover && state.ents.has(this.hover.id)) {
      const h = this.hover;
      this.isoEllipse(ctx, h.x, h.y, (RADIUS[h.type] || 0.5) + 0.3);
      // Foe red, neutral camp and boss yellow, own side green.
      ctx.strokeStyle = h.team === 1 ? 'rgba(255,80,60,.9)' : h.team === 2 ? 'rgba(255,214,70,.9)' : 'rgba(120,255,120,.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (this.marker) {
      const m = this.marker;
      m.t += dt;
      if (m.t > 0.6) this.marker = null;
      else {
        this.isoEllipse(ctx, m.x, m.y, 0.8 * (1 - m.t / 0.6) + 0.2);
        ctx.strokeStyle = m.attack ? '#ff5040' : '#7aff6a';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }
    for (const f of this.fx) {
      if (f.kind === 'tele') {
        if (f.follow) { const u = state.ents.get(f.follow); if (u) { f.x = u.x; f.y = u.y; } }
        if (f.t >= 0) drawTelegraph(ctx, this.cam, f, this.time);
        continue;
      }
      if (f.kind !== 'ring') continue;
      const p = Math.max(0, f.t / f.d);
      let r = f.r;
      if (f.grow) r = f.r * (f.warn ? p : 0.3 + 0.7 * p);
      // Enemy effects have a jagged edge, friendly ones a smooth one, so the owner is readable
      // without colour; the player's own get a second, inner line.
      const jag = f.origin === 'enemy';
      if (jag) this.isoJagged(ctx, f.x, f.y, r); else this.isoEllipse(ctx, f.x, f.y, r);
      ctx.globalAlpha = f.warn ? 0.9 : f.pulse ? 0.6 + 0.4 * Math.sin(this.time * 18) : 1 - p;
      if (f.fill) { ctx.fillStyle = f.fill; ctx.fill(); }
      ctx.strokeStyle = f.color;
      ctx.lineWidth = f.width || 2.5;
      if (f.dashed) ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (f.origin === 'own' && r > 0.8) { this.isoEllipse(ctx, f.x, f.y, r * 0.9); ctx.strokeStyle = ORIGIN.own.c; ctx.lineWidth = 1.2; ctx.stroke(); }
      if (f.warn) {
        if (jag) this.isoJagged(ctx, f.x, f.y, f.r); else this.isoEllipse(ctx, f.x, f.y, f.r);
        ctx.strokeStyle = (ORIGIN[f.origin] || ORIGIN.enemy).c;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (f.fx) this.drawFxAnim(ctx, `fx_${f.fx}`, p, this.cam.toScreen(f.x, f.y), { alpha: 1 - p * p });
      if (f.eye) this.drawFxAnim(ctx, 'fx_visionPct', p, this.cam.toScreen(f.x, f.y, 30));
      ctx.globalAlpha = 1;
    }
  }

  // Screen positions are snapped to the device pixel grid so cached sprites never shimmer
  // or show seams while the camera scrolls. Sprites baked at a supersample factor (img.ss)
  // are drawn at their logical size.
  snap(v) {
    return Math.round(v * this.dpr) / this.dpr;
  }

  drawSprite(ctx, img, x, y, mirror = false, z = 0, scale = 1, motion = null, outline = null) {
    if (outline) {
      // Silhouette in the outline colour, drawn shifted around the figure before the figure itself.
      const sil = silhouette(img, outline.c);
      const o = outline.w;
      for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, -o], [-o, o], [o, o]]) {
        ctx.save();
        ctx.translate(dx, dy);
        this.drawSprite(ctx, sil, x, y, mirror, z, scale, motion);
        ctx.restore();
      }
    }
    const s = this.cam.toScreen(x, y, z);
    const zf = (this.cam.zoom * scale) / (img.ss || 1);
    const w = img.width * zf, h = img.height * zf;
    // The drawn rectangle's corner lands on a device pixel, not the anchor.
    const top = this.snap(s.y - img.ay * zf);
    if (img.faceLeft) mirror = !mirror;
    // A sheet figure stays on the device pixel grid at every zoom step (HerpDerp v6, as Siege):
    // lean and squash would resample every pixel and blur it, and its sheet animates the walk anyway.
    if (motion && img.faceLeft !== undefined) motion = null;
    if (motion) {
      // Lean and squash act on the anchor (the feet), so the figure tilts and bounces on its
      // ground point instead of around the image centre.
      const ax = this.snap(s.x), ay = this.snap(s.y);
      ctx.save();
      ctx.translate(ax, ay);
      if (motion.rot) ctx.rotate(motion.rot);
      ctx.scale((motion.sx || 1) * (mirror ? -1 : 1), motion.sy || 1);
      blit(ctx, img, -img.ax * zf, -img.ay * zf, w, h);
      ctx.restore();
      return;
    }
    if (mirror) {
      const right = this.snap(s.x + img.ax * zf);
      ctx.save();
      ctx.translate(right, top);
      ctx.scale(-1, 1);
      blit(ctx, img, 0, 0, w, h);
      ctx.restore();
    } else {
      blit(ctx, img, this.snap(s.x - img.ax * zf), top, w, h);
    }
  }

  // Raised banner over a hero (Jeanne's ult): the sheet's `banner` asset when there is one,
  // else the waving pixel banner (scripts/pixel-sprites.py, anchored at the pole foot).
  drawBanner(ctx, x, y, zf) {
    if (asset('banner')) { this.drawFx(ctx, 'banner', { x, y }); return; }
    this.drawFx(ctx, `banner_${Math.floor(this.time * 8) % 4}`, { x, y });
  }

  // Effect or projectile sprite from the sheet at a screen point: scaled like drawSprite,
  // optionally rotated (radians), stretched to a width in screen px, or faded.
  // Sprite icon centred on a screen point at a given height (replaces glyph markers).
  uiIcon(ctx, key, x, y, h) {
    const img = asset(key);
    if (!img) return;
    const w = (img.width / img.height) * h;
    blit(ctx, img, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
  }

  drawFx(ctx, key, s, { rot = 0, alpha = 1, width = 0 } = {}) {
    const img = typeof key === 'string' ? asset(key) : key;
    if (!img) return false;
    const zf = this.cam.zoom / (img.ss || 1);
    const w = width ? width : img.width * zf, h = img.height * zf;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y);
    if (rot) ctx.rotate(rot);
    blit(ctx, img, -img.ax * (w / img.width), -img.ay * zf, w, h);
    ctx.restore();
    return true;
  }

  // Frame of a `<key>_0..N-1` sheet sequence at progress p; false without such frames.
  // Copy of a neutral pixel sprite tinted with a colour (multiply, ink kept); cached per colour.
  tinted(key, col) {
    const s = asset(key);
    if (!s) return null;
    s.tints ||= new Map();
    let c = s.tints.get(col);
    if (!c) {
      c = document.createElement('canvas');
      c.width = s.width; c.height = s.height;
      const x = c.getContext('2d');
      blit(x, s, 0, 0);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = col; x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'destination-in';
      blit(x, s, 0, 0);
      Object.assign(c, { ss: s.ss, ax: s.ax, ay: s.ay });
      s.tints.set(col, c);
    }
    return c;
  }

  drawFxAnim(ctx, key, p, s, opts) {
    const n = fxFrames(key);
    return n ? this.drawFx(ctx, `${key}_${seqAt(p, n)}`, s, opts) : false;
  }

  // Sheet art without a zoom-step variant, drawn far below its size (decor, camps, pads,
  // animals): the copy shrunk once per device size, drawn 1:1 (see shrunkDecor).
  fitted(img) {
    const ps = this.cam.zoom * this.dpr, k = ps / (img.ss || 1);
    return k < 0.75 ? shrunkDecor(img, k, ps) : img;
  }

  drawDecor(ctx, d) {
    let img;
    switch (d.kind) {
      case 'pine': img = asset('pine'); break;
      case 'oak': img = (d.v % 3 === 2 && asset('oak2')) || asset('oak'); break;
      case 'bush': img = (d.v % 2 && asset('bush2')) || asset('bush'); break;
      case 'boulder': img = asset('boulder'); break;
      case 'crate': img = asset(['crate', 'barrels', 'crate2', 'sacks', 'crate', 'barrels'][d.v % 6]); break;
      case 'cart': img = asset(d.v % 2 ? 'cart_hay' : 'cart_empty'); break;
      case 'woodpile': img = asset('woodpile'); break;
      case 'coin': img = (d.v % 2 && asset('coins2')) || asset('coins'); break;
      case 'rock': img = asset('rock'); break;
      case 'house': img = asset(`house_${'abc'[d.v % 3]}`); break;
      case 'hay': img = asset('hay'); break;
      case 'well': img = asset('well'); break;
      case 'chest': img = asset('chest'); break;
      case 'fence': img = asset('fence'); break;
      case 'pillar': img = asset('pillar'); break;
      case 'hedge': img = asset('hedge'); break;
      case 'statue': img = asset('statue'); break;
      case 'brazier': img = asset('brazier'); break;
    }
    if (!img) { reportMissing(`decor ${d.kind}`); return; }
    // Sheet assets carry their own cast shadow.
    this.drawSprite(ctx, this.fitted(img), d.x, d.y);
    if (d.kind === 'coin') {
      // Occasional glint.
      const ph = (this.time * 0.7 + d.x * 0.37) % 2;
      if (ph < 0.25) {
        const s = this.cam.toScreen(d.x, d.y, 6);
        this.drawFx(ctx, `fx_glint_${Math.min(3, Math.floor((ph / 0.25) * 4))}`, s);
      }
    }
    if (d.kind === 'brazier') this.fire(ctx, d.x, d.y, 30);
  }

  fire(ctx, x, y, z) {
    const s = this.cam.toScreen(x, y, z);
    this.drawFx(ctx, `fx_flame_${Math.floor(this.time * 10 + x * 3) % 4}`, { x: s.x, y: s.y + 3 * this.cam.zoom });
  }

  // Camp site (stone circle or cave mouth) and its fire; a cleared camp's fire is down to embers.
  drawCamp(ctx, it) {
    const c = it.camp;
    if (it.part === 'site') {
      const img = asset(c.kind);
      if (img) this.drawSprite(ctx, this.fitted(img), c.x, c.y);
      return;
    }
    if (it.part === 'tent' || it.part === 'wood') {
      const img = asset(it.part === 'tent' ? 'camp_tent' : 'camp_woodpile');
      if (img) this.drawSprite(ctx, this.fitted(img), it.x, it.y);
      return;
    }
    const lit = it.lit;
    const img = asset(lit ? `campfire_${Math.floor(this.time * 8) % (fxFrames('campfire') || 4)}` : 'campfire_0');
    if (!img) return;
    // Embers: the fire drawn dim, without a canvas filter (filters fall back to slow paths).
    if (!lit) ctx.globalAlpha = 0.35;
    this.drawSprite(ctx, this.fitted(img), c.x, c.y);
    if (!lit) ctx.globalAlpha = 1;
  }

  drawShop(ctx, x, y) {
    const sh = asset('shop') || asset('stall');
    if (sh) this.drawSprite(ctx, this.fitted(sh), x, y); else reportMissing('shop');
  }

  drawPad(ctx, kind, x, y, state, opts) {
    if (kind === 'shop') {
      // Only the pad (a coin on flagstones) marks the spot in front of the door; the building
      // is drawn as its own item, see drawShop.
      const pad = asset('pad_shop');
      if (pad) this.drawSprite(ctx, this.fitted(pad), x, y);
      return;
    }
    const un = state.me?.un || {};
    const open = kind === 'portal' ? !!state.snap?.po : !!un[kind];
    const pad = asset(`pad_${kind}`);
    if (pad) this.drawSprite(ctx, this.fitted(pad), x, y); else reportMissing(`pad_${kind}`);
    if (open) {
      const s = this.cam.toScreen(x, y, kind === 'portal' ? 40 : 4);
      if (kind === 'portal') this.drawFx(ctx, `fx_portal_${Math.floor(this.time * 10) % 6}`, s);
      else this.drawFx(ctx, `fx_padGlow_${kind}`, s, { alpha: 0.6 + 0.4 * Math.sin(this.time * 4) });
    }
    const s = this.cam.toScreen(x, y, kind === 'portal' ? 100 : 30);
    ctx.font = this.font(12, false, this.cam.zoom);
    ctx.textAlign = 'center';
    ctx.fillStyle = open ? '#fff' : '#aaa';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    const label = t(`pad.${kind}`);
    ctx.strokeText(label, s.x, s.y);
    ctx.fillText(label, s.x, s.y);
  }

  // Direction code a directional figure faces: updated from its position while it moves (the
  // sim only sends a left/right flag), kept while it stands. Starts from that flag.
  heading(e, f) {
    let h = this.headings.get(e.id);
    if (!h) { h = { x: e.x, y: e.y, dir: f & FLAG.LEFT ? 'w' : 'e', t: 0 }; this.headings.set(e.id, h); }
    const dx = e.x - h.x, dy = e.y - h.y;
    if (f & FLAG.MOVE) {
      // Snapshot positions step by 0.1, so wait for a step long enough to give a direction.
      if (Math.hypot(dx, dy) >= 0.15) { h.dir = headingDir(dx, dy) || h.dir; h.x = e.x; h.y = e.y; }
    } else {
      h.x = e.x; h.y = e.y;
      // Attacks only exist as the side view, and the sim faces the target: turn to it, so the
      // figure keeps looking at its target between swings instead of snapping back.
      if (f & FLAG.ATTACK) h.dir = f & FLAG.LEFT ? 'w' : 'e';
    }
    h.t = this.time;
    if (this.headings.size > 400) for (const [id, o] of this.headings) if (this.time - o.t > 5) this.headings.delete(id);
    return h.dir;
  }

  drawEnt(ctx, e, state, opts, xray = false) {
    if (isBuilding(e.type)) { this.drawBuilding(ctx, e, state); return; }
    const f = e.flags;
    const banished = f & FLAG.BANISH;
    const r = RADIUS[e.type] || 0.5;
    const phase = f & FLAG.PHASE2 ? 2 : f & FLAG.PHASE1 ? 1 : 0;
    // Pose and frame: one-shot poses run through their frames over the timer's length, the
    // walk cycle takes half a second whatever its frame count, long poses loop.
    // Figures with a directional sheet face the way they last moved; everyone else flips
    // left/right on the sim's facing flag. A pose the directional sheet lacks falls back to
    // the side view with that flag.
    let view = null, mirror = !!(f & FLAG.LEFT);
    if (hasDirSet(e.type, phase)) { const v = viewFor(this.heading(e, f)); view = v.view; mirror = v.mirror; }
    const dp = (p) => (view && view !== 'e' && poseKeys(e.type, `${view}_${p}`, phase).length ? `${view}_${p}` : p);
    const n = (p) => poseLen(e.type, dp(p), phase);
    // Standing figures with idle frames on the sheet cycle them at 4 fps, offset per unit.
    let pose = POSE.IDLE, k = Math.floor(this.time * 4 + (e.id || 0)) % Math.max(1, n(POSE.IDLE));
    if (e.hitT > 0) { pose = POSE.HIT; k = seqAt(1 - e.hitT / 0.25, n(pose)); }
    else if (e.ultT > 0) { pose = POSE.ULT; k = Math.floor((1.5 - e.ultT) * 6) % n(pose); }
    else if (e.specialT > 0) { pose = POSE.SPECIAL; k = Math.floor(this.time * 6) % n(pose); }
    else if (e.castT > 0) { pose = POSE.CAST; k = seqAt(1 - e.castT / 0.5, n(pose)); }
    else if (f & FLAG.ATTACK) { pose = POSE.ATK; k = seqAt(e.atkT / 0.33, n(pose)); }
    else if (f & FLAG.MOVE) { pose = POSE.WALK; const nw = n(pose); k = Math.floor((e.walkP ?? (e.walkT * 2) % 1) * nw) % nw; }
    else if (f & FAITH) { pose = POSE.ULT; k = Math.floor(this.time * 6) % n(pose); }
    if (pose === POSE.IDLE && HOLD_RELEASE.has(e.type) && this.missileInFlight(e)) { pose = POSE.ATK; k = n(pose) - 1; }
    const color = e.slot >= 0 ? PLAYER_COLORS[e.slot] || '#ccc' : ENEMY_COLOR;
    // Heroes stand on a filled ring in friend-or-foe colour, so they stand out from the creeps.
    const rel = e.slot >= 0 ? (state.me && e.id === state.me.id ? 'own' : e.team === 0 ? 'ally' : 'enemy') : null;
    if (rel && !xray) {
      this.isoEllipse(ctx, e.x, e.y, r + 0.35);
      ctx.fillStyle = REL[rel] + '33';
      ctx.fill();
      ctx.strokeStyle = REL[rel];
      ctx.lineWidth = 3 * this.cam.zoom;
      ctx.stroke();
    }
    const tint = null;
    const dpose = dp(pose);
    if (view && view !== 'e' && dpose === pose) mirror = !!(f & FLAG.LEFT);
    // A figure whose sheet is still on its way shows its shadow only.
    if (assetPending(e.type)) { wantAssets(e.type); if (!xray) this.softShadow(ctx, e.x, e.y, r * 0.8); return; }
    const img = getSprite(e.type, color, dpose, k, phase, tint);
    if (!img) return;
    // Sheet figures carry a painted ground shadow; they only get the soft penumbra.
    if (!xray) this.softShadow(ctx, e.x, e.y, r * 0.8);
    // The legless torso hops: a 4-frame hop sheet (duck, jump, air, land) gets the jump height
    // added for the airborne frames, a full 8-frame walk sheet already paints the hop, and the
    // procedural torso bounces on a sine.
    let hop = 0;
    if (phase === 2) {
      const nw = poseKeys(e.type, POSE.WALK, 2).length;
      if (nw >= 4 && asset(`${e.type}_walk3_p2`)) {
        if (pose === POSE.WALK && nw === 4) hop = [0, 6, 10, 0][k];
      } else hop = Math.abs(Math.sin(this.time * 6)) * 10;
    }
    if (banished) ctx.globalAlpha = 0.3;
    // A hidden unit (Robin's bush) is a shadow of itself; raging ones glow red from below.
    if (f & ST.HIDDEN) ctx.globalAlpha = 0.5;
    if (f & ST.RAGE && !xray) {
      this.isoEllipse(ctx, e.x, e.y, r * (1.1 + 0.15 * Math.sin(this.time * 14)));
      ctx.fillStyle = `rgba(255,60,30,${0.25 + 0.15 * Math.sin(this.time * 14)})`; ctx.fill();
      ctx.strokeStyle = '#ff3a2a'; ctx.lineWidth = 2.5 * this.cam.zoom; ctx.stroke();
    }
    const left = mirror;
    // A figure seen from the front or the back has no side to lean to.
    const lean = view === 's' || view === 'n' ? 0 : 1;
    const hovered = this.hover && this.hover.id === e.id;
    let outline = null;
    if (rel && !xray && (rel === 'enemy' || hovered)) outline = { c: hovered ? '#fff' : REL[rel], w: Math.max(1.5, 1.5 * this.cam.zoom) };
    this.drawSprite(ctx, img, e.x, e.y, left, hop, 1, this.motion(pose, e.walkT, e.atkT, left, this.time + (e.id || 0), lean), outline);
    if (banished || f & ST.HIDDEN) ctx.globalAlpha = 1;
    if (xray) return;
    if (e.hitT > 0) this.drawFxAnim(ctx, 'fx_hit', 1 - e.hitT / 0.25, this.cam.toScreen(e.x, e.y, spriteTop(e.type) * 0.5));
    if (f & FLAG.SHIELD) {
      const s = this.cam.toScreen(e.x, e.y, spriteTop(e.type) * 0.45);
      this.drawFx(ctx, 'st_shield', s, { alpha: 0.8 + 0.2 * Math.sin(this.time * 8) });
    }
    if (f & FLAG.STUN) {
      const s = this.cam.toScreen(e.x, e.y, spriteTop(e.type) + 4);
      for (let i = 0; i < 3; i++) {
        const a = this.time * 5 + (i * Math.PI * 2) / 3;
        this.drawFx(ctx, 'mark_star', { x: s.x + Math.cos(a) * 10 * this.cam.zoom, y: s.y + Math.sin(a) * 4 * this.cam.zoom - 4 * this.cam.zoom });
      }
    }
    if (e.team !== 0 && f & FLAG.TAUNT) {
      this.drawFx(ctx, 'st_bang', this.cam.toScreen(e.x, e.y, spriteTop(e.type) + 8));
    }
    if (f & ST_ANY) this.drawStatus(ctx, e, f, r);
  }

  // Sheet art of a building as drawBuilding shows it; null when the sheet lacks it.
  buildingImage(e) {
    const dead = !!(e.flags & FLAG.DEAD);
    const side = e.side === 1 ? 1 : 0;
    const key = dead ? `${e.type}_ruin_${side}` : `${e.type}_${side}`;
    return asset(key) || (e.type === 'burg' ? asset(dead ? 'keep_ruin' : 'keep') : e.type === 'barracks' ? asset(dead ? 'barracks_ruin' : 'barracks') : null);
  }

  // Towers, barracks and Burgs use the art of the side they belong to (Mumpitz kingdom,
  // Morast sultanate) and turn to rubble when they fall; wards are scarecrows.
  drawBuilding(ctx, e, state) {
    const dead = !!(e.flags & FLAG.DEAD);
    if (e.type === 'ward') { this.drawScarecrow(ctx, e); return; }
    const img = this.buildingImage(e);
    if (img) {
      // The sheet art is drawn below its size (BUILD scale): shrunk once per device size and
      // drawn 1:1 like the decor, not filtered every frame.
      const ps = this.cam.zoom * this.dpr, k = (ps * BUILD[e.type].scale) / (img.ss || 1);
      if (k < 1) this.drawSprite(ctx, shrunkDecor(img, k, ps), e.x, e.y);
      else this.drawSprite(ctx, img, e.x, e.y, false, 0, BUILD[e.type].scale);
    } else reportMissing(`${e.type}_${e.side === 1 ? 1 : 0}`);
    if (dead && e.type !== 'tower') {
      for (let i = 0; i < 2; i++) {
        const ph = (this.time * 0.5 + i * 0.5) % 1;
        const s = this.cam.toScreen(e.x, e.y, 20 + ph * 80);
        this.drawFx(ctx, `fx_puff_${Math.min(3, Math.floor(ph * 4))}`, { x: s.x + Math.sin(ph * 6 + i) * 8, y: s.y }, { alpha: 0.9 * (1 - ph) });
      }
    }
  }

  drawScarecrow(ctx, e) {
    const s = this.cam.toScreen(e.x, e.y);
    const at = { x: this.snap(s.x), y: this.snap(s.y) }, rot = Math.sin(this.time * 1.7 + e.id) * 0.05;
    this.drawFx(ctx, 'scarecrow', at, { rot });
    const shirt = this.tinted('scarecrowShirt', TEAM_COLORS[e.side] || '#888888');
    if (shirt) this.drawFx(ctx, shirt, at, { rot });
  }

  drawMarket(ctx, x, y) {
    const img = asset('stall');
    if (img) this.drawSprite(ctx, this.fitted(img), x, y); else reportMissing('stall');
    const s = this.cam.toScreen(x, y, 70);
    ctx.font = this.font(12, true, this.cam.zoom);
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    const label = t('map.market');
    ctx.strokeText(label, s.x, s.y);
    ctx.fillStyle = '#e8c870';
    ctx.fillText(label, s.x, s.y);
  }

  // A Pfützenflasche: a glowing bottle bobbing over the river.
  drawRune(ctx, rn) {
    const [x, y, k] = rn;
    const bob = Math.sin(this.time * 3) * 4;
    const glow = this.tinted('rune_glow', RUNE_COLOR[k] || '#ffffff');
    // the glow covers the old 0.9-tile ground ellipse
    if (glow) this.drawFx(ctx, glow, this.cam.toScreen(x, y), { alpha: 0.7 + 0.3 * Math.sin(this.time * 5), width: 0.9 * TW * this.cam.zoom });
    this.drawFx(ctx, `rune_${k}`, this.cam.toScreen(x, y, 22 + bob));
  }

  // Fog of war: everything outside the vision of the own team is dimmed. The sim already
  // leaves hidden units out of the snapshot; this shows where that edge is.
  drawFog(ctx, state) {
    const cam = this.cam;
    const k = 0.25;
    const w = Math.ceil(cam.w * k), h = Math.ceil(cam.h * k);
    if (!this.fogCv || this.fogCv.width !== w || this.fogCv.height !== h) {
      this.fogCv = document.createElement('canvas');
      this.fogCv.width = w; this.fogCv.height = h;
    }
    const fc = this.fogCv.getContext('2d');
    fc.globalCompositeOperation = 'source-over';
    fc.clearRect(0, 0, w, h);
    fc.fillStyle = 'rgba(8,12,24,.5)';
    fc.fillRect(0, 0, w, h);
    fc.globalCompositeOperation = 'destination-out';
    const sx = (TW / 2) * Math.SQRT2 * cam.zoom * k, sy = (TH / 2) * Math.SQRT2 * cam.zoom * k;
    const hole = (x, y, r) => {
      const p = cam.toScreen(x, y);
      const px = p.x * k, py = p.y * k;
      if (px < -r * sx || py < -r * sy || px > w + r * sx || py > h + r * sy) return;
      fc.save();
      fc.translate(px, py);
      fc.scale(1, sy / sx);
      const g = fc.createRadialGradient(0, 0, r * sx * 0.75, 0, 0, r * sx);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      fc.fillStyle = g;
      fc.beginPath();
      fc.arc(0, 0, r * sx, 0, Math.PI * 2);
      fc.fill();
      fc.restore();
    };
    for (const e of state.ents.values()) {
      if (e.team !== 0 || e.flags & FLAG.DEAD) continue;
      const r = visionOf(e.type);
      if (r) hole(e.x, e.y, r);
    }
    // Lasting spells of the own team stay clear until they run out; the sim reveals them too.
    for (const [x, y, r] of state.snap.vz || []) hole(x, y, r + 1);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCv, 0, 0, cam.w, cam.h);
    ctx.restore();
  }

  // Font string for canvas labels. `size` is the base design size, `scale` the zoom factor;
  // with a skin font every label uses the skin's design size (times `mult` for big ones).
  font(size, bold, scale = 1, mult = 1) {
    if (this.fontPx) return `${this.fontPx * scale * mult}px ${this.fontFamily}`;
    return `${bold ? 'bold ' : ''}${Math.round(size * scale * mult)}px ${this.fontFamily}`;
  }
  readFont() {
    const cs = getComputedStyle(document.documentElement);
    const fam = cs.getPropertyValue('--canvas-font').trim();
    if (!fam) return;
    this.fontFamily = fam; this.fontPx = parseFloat(cs.getPropertyValue('--canvas-px')) || 0;
    if (document.fonts?.load) document.fonts.load(`${this.fontPx || 16}px ${fam}`).catch(() => {});
  }

  // Status overlays: one readable sign per flag, drawn around the figure. Outlined so they
  // stay legible on any ground; icons sit above the head, drips and bubbles on the body.
  drawStatus(ctx, e, f, r) {
    const z = this.cam.zoom, top = spriteTop(e.type), T = this.time;
    const head = this.cam.toScreen(e.x, e.y, top + 6);
    const ph = (e.id * 0.37) % 1;
    // Pixel signs (scripts/pixel-sprites.py); the code only moves and fades them.
    const at = (key, x, y, alpha = 1, rot = 0) => this.drawFx(ctx, key, { x, y }, { alpha, rot });
    const sign = (key, dy = 0, dx = 0) => at(key, head.x + dx, head.y + dy);
    if (f & ST.ABSORB) {
      const s = this.cam.toScreen(e.x, e.y, top * 0.45);
      at('st_absorb', s.x, s.y, 0.85 + 0.15 * Math.sin(T * 6 + ph));
    }
    if (f & ST.SLOW) {
      // Blue drips crawling down the legs: three drops that sink and restart.
      for (let i = 0; i < 3; i++) {
        const life = (T * 0.7 + i / 3 + ph) % 1;
        const s = this.cam.toScreen(e.x, e.y, top * 0.5 * (1 - life));
        at('st_drop', s.x + (i - 1) * 10 * z, s.y, 1 - life * 0.6);
      }
    }
    if (f & ST.POISON) {
      for (let i = 0; i < 4; i++) {
        const life = (T * 0.8 + i / 4 + ph) % 1;
        const s = this.cam.toScreen(e.x, e.y, top * (0.3 + 0.8 * life));
        at('st_bubble', s.x + Math.sin(T * 3 + i) * 8 * z, s.y, 1 - life);
      }
    }
    if (f & ST.CURSE) {
      sign('st_skull', -8 * z + Math.sin(T * 3 + ph) * 2 * z);
      for (let i = 0; i < 3; i++) { const life = (T * 0.6 + i / 3 + ph) % 1; const s = this.cam.toScreen(e.x, e.y, top * (1.1 - 0.9 * life)); at('st_spark', s.x + (i - 1) * 10 * z, s.y, 1 - life); }
    }
    if (f & ST.HIDDEN) {
      for (let i = 0; i < 3; i++) {
        const s = this.cam.toScreen(e.x, e.y, top * (0.25 + 0.3 * i));
        at('st_leaf', s.x + (i - 1) * 12 * z, s.y + Math.sin(T * 2 + i) * 2 * z, 1, (i - 1) * 0.6);
      }
    }
    if (f & ST.FEAR) {
      sign('st_bang2', -4 * z, Math.sin(T * 40) * 2 * z);
      for (let i = 0; i < 2; i++) { const life = (T * 1.2 + i / 2 + ph) % 1; const s = this.cam.toScreen(e.x, e.y, top * 0.9 - life * 14); at('st_sweat', s.x + (i ? 12 : -12) * z, s.y); }
    }
    if (f & ST.BUFF) {
      for (let i = 0; i < 3; i++) {
        const life = (T * 0.9 + i / 3 + ph) % 1;
        const s = this.cam.toScreen(e.x, e.y, top * (0.2 + 0.9 * life));
        at('st_up', s.x + (i - 1) * 11 * z, s.y, 1 - life);
      }
    }
    if (f & ST.RAGE) {
      // Anger mark and steam above the head.
      const m = this.cam.toScreen(e.x, e.y, top + 10);
      at('st_anger', m.x, m.y);
      for (let i = 0; i < 2; i++) { const life = (T * 1.1 + i / 2 + ph) % 1; const s = this.cam.toScreen(e.x, e.y, top + 6 + life * 22); at('st_steam', s.x + (i ? 10 : -10) * z, s.y, 0.7 * (1 - life)); }
    }
    if (f & ST.DISARM) sign('st_disarm', -6 * z);
  }

  // A corpse lies on the ground and sorts with the figures (HerpDerp v6, as in Raid and Lords):
  // the living in front of it stay in front. A painted death pose from the sheet lies flat as
  // is (a sequence plays its fall over the first 0.4 s and holds the last frame); others topple.
  drawCorpse(ctx, f) {
    if (f.t < 0 || assetPending(f.ty)) return;
    const p = Math.min(1, f.t / f.d);
    const keys = poseKeys(f.ty, POSE.DEAD);
    const dead = keys.length ? asset(keys[seqAt(f.t / 0.4, keys.length)]) : null;
    const img = dead || getSprite(f.ty, ENEMY_COLOR);
    if (!img) return;
    const s = this.cam.toScreen(f.x, f.y);
    const sf = this.cam.zoom / (img.ss || 1);
    ctx.save();
    ctx.globalAlpha = keys.length > 1 ? Math.min(1, (1 - p) * 2) : 1 - p;
    ctx.translate(s.x, s.y);
    if (!dead) ctx.rotate(Math.min(1, p * 4) * 1.4);
    blit(ctx, img, -img.ax * sf, -img.ay * sf, img.width * sf, img.height * sf);
    ctx.restore();
  }

  drawAirFx(ctx, dt) {
    const zf = this.cam.zoom;
    for (const f of this.fx) {
      f.t += dt;
      if (f.t < 0) continue;
      const p = Math.min(1, f.t / f.d);
      if (f.kind === 'proj') {
        const st = PROJ_STYLE[f.p] || PROJ_STYLE.arrow;
        const x = f.x + (f.tx - f.x) * p, y = f.y + (f.ty - f.y) * p;
        const z = 24 + Math.sin(p * Math.PI) * st.arc * 20;
        const s = this.cam.toScreen(x, y, z);
        const spin = f.p === 'boulder' ? p * 3 : f.p === 'bottle' || f.p === 'scroll' || f.p === 'vial' ? p * 9 : f.p === 'note' ? Math.sin(f.t * 12) * 0.4 : 0;
        // A shooter's own missile from its sheet (`<type>_<kind>_fly`) wins over the shared one.
        const own = f.src && `${f.src}_${f.p}_fly`;
        const np = fxFrames(`proj_${f.p}`);
        const pk = own && asset(own) ? own : np ? `proj_${f.p}_${Math.floor(f.t * 12) % np}` : f.p === 'orb' && fxFrames('fx_orb') ? `fx_orb_${seqAt(p, fxFrames('fx_orb'))}` : `proj_${f.p}`;
        if (asset(pk)) {
          const rot = (f.p === 'arrow' || f.p === 'taxArrow') ? Math.atan2(f.ty - f.y + (f.tx - f.x), (f.tx - f.x - (f.ty - f.y)) * 2) : spin;
          this.drawFx(ctx, pk, s, { rot });
        } else if (f.p === 'arrow' || f.p === 'taxArrow') {
          const s2 = this.cam.toScreen(f.x + (f.tx - f.x) * Math.max(0, p - 0.08), f.y + (f.ty - f.y) * Math.max(0, p - 0.08), 24 + Math.sin(Math.max(0, p - 0.08) * Math.PI) * st.arc * 20);
          ctx.beginPath();
          ctx.moveTo(s2.x, s2.y);
          ctx.lineTo(s.x, s.y);
          ctx.strokeStyle = st.color;
          ctx.lineWidth = (f.p === 'taxArrow' ? 3 : 2) * zf;
          ctx.stroke();
        } else {
          const rad = (f.p === 'boulder' ? 6 : f.p === 'orb' ? 5 : 4) * zf;
          if (f.p === 'orb') {
            ctx.beginPath();
            ctx.arc(s.x, s.y, rad * 2, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(176,97,255,.3)';
            ctx.fill();
          }
          ctx.beginPath();
          ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
          ctx.fillStyle = st.color;
          ctx.fill();
          ctx.strokeStyle = '#1a120b';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      } else if (f.kind === 'fall') {
        const s = this.cam.toScreen(f.x, f.y, 140 * (1 - p));
        const img = this.tinted('fx_fall', f.color);
        if (img) this.drawFx(ctx, img, s, { rot: -0.2 });
      } else if (f.kind === 'meteor') {
        const s = this.cam.toScreen(f.x - 6 * (1 - p), f.y - 6 * (1 - p), 400 * (1 - p));
        // The ability's own sheet draws the rock falling in its first three frames.
        const own = f.ab && fxFrames(`fx_${f.ab}`) >= 5 ? `fx_${f.ab}_${seqAt(p, 3)}` : null;
        if (own ? this.drawFx(ctx, own, s) : this.drawFxAnim(ctx, 'fx_meteor', p, s, { rot: 0.5 })) continue;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 16 * zf, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,120,30,.45)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(s.x, s.y, 9 * zf, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd060';
        ctx.fill();
      } else if (f.kind === 'beam') {
        const s = this.cam.toScreen(f.x, f.y);
        if (this.drawFxAnim(ctx, 'fx_teleport', p, s, { alpha: 1 - p * p })) continue;
        const g = ctx.createLinearGradient(0, s.y - 160 * zf, 0, s.y);
        g.addColorStop(0, 'rgba(140,210,255,0)');
        g.addColorStop(1, `rgba(140,210,255,${0.7 * (1 - p)})`);
        ctx.fillStyle = g;
        ctx.fillRect(s.x - 16 * zf, s.y - 160 * zf, 32 * zf, 160 * zf);
      } else if (f.kind === 'chain') {
        const nc = fxFrames('fx_chain');
        if (nc) {
          const ck = `fx_chain_${seqAt(p, nc)}`;
          // One bolt per segment, stretched between the two struck points.
          for (let i = 1; i < f.pts.length; i++) {
            const a = this.cam.toScreen(f.pts[i - 1][0], f.pts[i - 1][1], 22), b = this.cam.toScreen(f.pts[i][0], f.pts[i][1], 22);
            const dx = b.x - a.x, dy = b.y - a.y;
            this.drawFx(ctx, ck, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { rot: Math.atan2(dy, dx), width: Math.hypot(dx, dy), alpha: 1 - p });
          }
          continue;
        }
        ctx.beginPath();
        f.pts.forEach(([x, y], i) => {
          const s = this.cam.toScreen(x, y, 22);
          const jx = i ? (Math.random() - 0.5) * 8 : 0;
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x + jx, s.y + jx);
        });
        ctx.strokeStyle = `rgba(160,220,255,${1 - p})`;
        ctx.lineWidth = 3 * zf;
        ctx.stroke();
      } else if (f.kind === 'prop') {
        // Pops up, hangs a moment, fades.
        const s = this.cam.toScreen(f.x, f.y, 30 + Math.min(1, p * 5) * 20);
        this.drawFx(ctx, f.key, s, { alpha: p < 0.7 ? 1 : (1 - p) / 0.3 });
      } else if (f.kind === 'anim') {
        const key = `fx_${f.name}`, n = fxFrames(key);
        const fi = f.loop ? Math.floor(f.t * 8) % n : seqAt(p, n);
        this.drawFx(ctx, `${key}_${fi}`, this.cam.toScreen(f.x, f.y), { alpha: f.loop ? Math.min(1, (1 - p) * 4) : 1 });
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.d);

    for (const q of this.parts) {
      q.t += dt;
      if (q.t < 0) continue;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      if (!q.nograv) q.vz -= 120 * dt;
      if (q.z < 0) { q.z = 0; q.vx *= 0.5; q.vy *= 0.5; }
      const s = this.cam.toScreen(q.x, q.y, q.z);
      ctx.globalAlpha = Math.max(0, 1 - q.t / q.d);
      const chunk = this.tinted('pt_chunk', q.color);
      // the chunk sprite is 4 art px inside its outline: scale it to the particle's size
      if (chunk) blit(ctx, chunk, s.x - q.size * zf * 0.75, s.y - q.size * zf * 0.75, q.size * zf * 1.5, q.size * zf * 1.5);
    }
    ctx.globalAlpha = 1;
    this.parts = this.parts.filter((q) => q.t < q.d);
    if (this.parts.length > 1500) this.parts.splice(0, this.parts.length - 1500);
  }

  drawOverlays(ctx, dt, state, opts) {
    const zf = this.cam.zoom;
    const names = new Map((state.snap?.h || []).map((h) => [h.id, h]));
    ctx.textAlign = 'center';
    for (const e of state.ents.values()) {
      if (e.flags & FLAG.DEAD) continue;
      const isHero = names.has(e.id);
      const isBoss = e.flags & FLAG.BOSS;
      const bld = BUILD[e.type];
      const top = bld ? bld.top : spriteTop(e.type) + 6;
      if (!isHero && !isBoss && !bld && e.hp >= 0.999) continue;
      const s = this.cam.toScreen(e.x, e.y, top);
      if (s.x < -50 || s.y < -50 || s.x > this.cam.w + 50 || s.y > this.cam.h + 50) continue;
      const big = isHero;
      const w = (isBoss ? 70 : big ? 64 : isHero ? 44 : e.type === 'burg' ? 110 : e.type === 'ward' ? 20 : bld ? 70 : 28) * zf;
      const h = Math.max(3, (big ? 8 : isBoss || isHero || bld ? 5 : 3.5) * zf);
      ctx.fillStyle = 'rgba(0,0,0,.75)';
      ctx.fillRect(s.x - w / 2 - 1, s.y - 1, w + 2, h + 2);
      const own = state.me && e.id === state.me.id;
      ctx.fillStyle = e.team === 0 ? (own ? '#5ad04a' : isHero || bld ? '#3fae3a' : '#4aa0e0') : e.team === 2 ? (isBoss ? '#c04ae2' : '#e0b040') : '#d8402a';
      // Buildings that cannot be hurt yet show a grey bar.
      if (e.flags & FLAG.INVULN) ctx.fillStyle = '#8a8a8a';
      ctx.fillRect(s.x - w / 2, s.y, w * Math.max(0, e.hp), h);
      if (e.flags & FLAG.INVULN && e.team !== 0) {
        this.uiIcon(ctx, 'mark_lock', s.x + w / 2 + 9 * zf, s.y + h / 2, 14 * zf);
      }
      if (isHero) {
        const hh = names.get(e.id);
        if (e.flags & FAITH) this.drawBanner(ctx, s.x, s.y - 10 * zf, zf);
        if (e.flags & FLAG.AEGIS) this.uiIcon(ctx, 'item_indulgence', s.x - w / 2 - 9 * zf, s.y + h / 2, 16 * zf);
        if (big) {
          // Level in a badge left of the bar, the name tinted by friend or foe.
          const rel = own ? 'own' : e.team === 0 ? 'ally' : 'enemy';
          const bs = h + 6 * zf;
          ctx.fillStyle = 'rgba(0,0,0,.85)';
          ctx.fillRect(s.x - w / 2 - bs - 2, s.y + h / 2 - bs / 2, bs, bs);
          ctx.strokeStyle = REL[rel]; ctx.lineWidth = 1.5;
          ctx.strokeRect(s.x - w / 2 - bs - 2, s.y + h / 2 - bs / 2, bs, bs);
          ctx.font = this.font(Math.max(10 / zf, 11), true, zf);
          ctx.fillStyle = '#fff';
          ctx.fillText(String(hh.l), s.x - w / 2 - bs / 2 - 2, s.y + h / 2 + 4 * zf);
          ctx.font = this.font(Math.max(10 / zf, 12), false, zf);
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#000';
          const label = hh.n || t(`hero.${hh.ty}`);
          ctx.strokeText(label, s.x, s.y - 4);
          ctx.fillStyle = REL[rel];
          ctx.fillText(label, s.x, s.y - 4);
          continue;
        }
        ctx.font = this.font(Math.max(10 / zf, 12), false, zf);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#000';
        const label = `${hh.n || t(`hero.${hh.ty}`)} (${hh.l})`;
        ctx.strokeText(label, s.x, s.y - 4);
        ctx.fillStyle = PLAYER_COLORS[hh.s] || '#fff';
        ctx.fillText(label, s.x, s.y - 4);
      }
    }

    for (const [id, b] of this.barks) {
      b.t += dt;
      const e = state.ents.get(id);
      if (!e || b.t > b.d) { this.barks.delete(id); continue; }
      const s = this.cam.toScreen(e.x, e.y, spriteTop(e.type) + 30);
      ctx.font = this.font(14, false);
      const w = Math.min(320, ctx.measureText(b.text).width + 16);
      ctx.fillStyle = 'rgba(250,244,225,.95)';
      ctx.strokeStyle = '#1a120b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(s.x - w / 2, s.y - 26, w, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2a1c0f';
      ctx.fillText(b.text, s.x, s.y - 9, w - 10);
    }

    for (const tx of this.texts) {
      tx.t += dt;
      const s = this.cam.toScreen(tx.x, tx.y, (tx.z ?? 50) + tx.t * 40);
      ctx.globalAlpha = Math.max(0, 1 - tx.t / tx.d);
      ctx.font = this.font(tx.big ? 17 : 13, true, 1, tx.big ? 2 : 1);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      ctx.strokeText(tx.text, s.x, s.y);
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, s.x, s.y);
    }
    ctx.globalAlpha = 1;
    this.texts = this.texts.filter((tx) => tx.t < tx.d);
    if (this.texts.length > 80) this.texts.splice(0, this.texts.length - 80);
  }
}

