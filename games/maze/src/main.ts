/* Entry: controller + audio + DOM UI + Phaser board. URL parameters (tests, sharing a map):
   ?seed=<n>&biome=<wald|winter|sand|wasser|herbst|keller|sumpf|eis>&hero=<zauberer|ritter|amazone|koch> (hero skips menu and pick)
   ?var=<f|t|h letters> switches variants on for that start (fog, traps, hunter).
   ?field=<wiese|feldweg|halboffen|nebel|random> starts a Zaunwacht game on that battlefield (with hero: no menu).
   ?wave=<sec> sets the automatic wave start interval (default 30, 0 = off; tests use 0).
   ?net=mock uses the BroadcastChannel adapter (two tabs of one browser, tests); default is Trystero (WebRTC, no TURN). */
import Phaser from 'phaser';
import './ui/fonts';
import './ui/style.css';
import { createController } from './game/controller';
import { createMpSession } from './game/mpSession';
import { createAttract } from './game/attract';
import { LINK_CODE, type MatchLink } from './net/match';
import { createBroadcastTransport } from './net/adapters/broadcast';
import { createSynth } from './audio/synth';
import { createMusic } from './audio/music';
import { storedVolume, VOL_MASTER_KEY, VOL_MUSIC_KEY, VOL_SOUND_KEY } from './audio/volume';
import { ALLBIOMES } from './logic/map';
import { decVariants } from './logic/variants';
import { FIELDS, type FieldKind } from './logic/zaun';
import { HORDER, H, W, type HeroKind } from './logic/config';
import { BootScene } from './render/scenes/BootScene';
import { BoardScene, type AudioBridge } from './render/scenes/BoardScene';
import { biomeKey, CFOES, CS, ensureBiome, MAIN, ZFOES } from './render/textures';
import { buildLayout } from './ui/layout';
import { detectLang, setLang } from './ui/i18n';
import { wireUI } from './ui/wire';
import { chronikApi, createTracker, removeLegacyKeys } from './app/chronik';
import { announceRoom, roomKey } from './app/rooms';
import { readHandover } from './vendor/puddlehold-lobby/lobby.js';
import { readPref, writePref } from './app/shared-prefs';
import { createRunSave } from './app/runSave';

function stored(k: string): string | null { try { return readPref(localStorage, k); } catch { return null; } }
function store(k: string, v: string): void { try { writePref(localStorage, k, v); } catch { /* blocked storage */ } }

const lang = stored('irrgarten.lang');
setLang(lang === 'en' || lang === 'de' ? lang : detectLang());

const q = new URLSearchParams(location.search);
const seedQ = Number(q.get('seed'));
const biomeQ = q.get('biome'), heroQ = q.get('hero') as HeroKind | null;
const waveQ = Number(q.get('wave'));
const waveIntervalSec = q.has('wave') && Number.isFinite(waveQ) && waveQ >= 0 ? waveQ : undefined;
const heroFixed = !!heroQ && HORDER.includes(heroQ);
const fieldRaw = q.get('field');
const fieldQ = fieldRaw === 'random' || (FIELDS as string[]).includes(fieldRaw ?? '') ? (fieldRaw as FieldKind | 'random') : null;
export const ctrl = createController({
  seed: Number.isFinite(seedQ) && q.has('seed') ? seedQ : undefined,
  biome: biomeQ && ALLBIOMES.includes(biomeQ) ? biomeQ : undefined,
  variants: decVariants(q.get('var')),
  hero: heroFixed ? heroQ : null,
  waveIntervalSec,
  zaun: fieldQ ? { field: fieldQ } : null,
});
const attract = createAttract(ctrl);
// the layout switch needs the board refitted to its new parent
attract.onToggle = (on) => { document.documentElement.classList.toggle('demo', on); game.scale.refresh(); };
const synth = createSynth({ muted: stored('irrgarten.muted') === '1', volume: storedVolume(stored(VOL_SOUND_KEY)), master: storedVolume(stored(VOL_MASTER_KEY)) });
const music = createMusic(synth, { enabled: stored('irrgarten.music') !== '0', volume: storedVolume(stored(VOL_MUSIC_KEY)), isLive: () => !attract.active && ctrl.state.phase === 'wave', isBoss: () => !attract.active && ctrl.state.enemies.some((e) => e.boss), isDemo: () => attract.active, biome: () => ctrl.state.biomeKey });
synth.onInit(() => music.start());
export const audio: AudioBridge = { synth, music };

const refs = buildLayout(document.getElementById('game')!);

/** Board render scale: dense screens and tall desktop windows (board taller than its 1200 px base) draw at 1.5x (2x from 1300 device px height) so the sprites stay sharp */
const DEVICE_H = window.innerHeight * (window.devicePixelRatio || 1);
const ZOOM = DEVICE_H >= 1300 ? 2 : (window.devicePixelRatio || 1) >= 1.5 || DEVICE_H > 1100 ? 1.5 : 1;

export const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: refs.stage,
  width: W * CS * ZOOM,
  height: H * CS * ZOOM,
  backgroundColor: '#1b1712',
  antialias: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // all sound runs through our own synth; Phaser would open a second AudioContext
  audio: { noAudio: true },
  callbacks: { preBoot: (g) => { g.registry.set('ctrl', ctrl); g.registry.set('audio', audio); g.registry.set('zoom', ZOOM); } },
  scene: [BootScene, BoardScene],
});

// Phaser measures its parent only on window resize; the stage also changes size when the menu demo layout ends,
// so refit whenever the stage box changes (otherwise the canvas stays too tall and clips the gate and the castle)
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { game.scale.refresh(); }).observe(refs.stage);

/** Bounding box of the visible pixels of an atlas frame (frames carry transparent padding), cached per frame. */
const bounds = new Map<string, { x: number; y: number; w: number; h: number }>();
function visibleBox(key: string, f: Phaser.Textures.Frame): { x: number; y: number; w: number; h: number } {
  const id = key + '|' + f.name;
  const hit = bounds.get(id);
  if (hit) return hit;
  let box = { x: 0, y: 0, w: f.cutWidth, h: f.cutHeight };
  try {
    const tmp = document.createElement('canvas');
    tmp.width = f.cutWidth; tmp.height = f.cutHeight;
    const c = tmp.getContext('2d', { willReadFrequently: true });
    if (c) {
      c.drawImage(f.source.image as CanvasImageSource, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, f.cutWidth, f.cutHeight);
      const d = c.getImageData(0, 0, tmp.width, tmp.height).data;
      let x0 = tmp.width, y0 = tmp.height, x1 = -1, y1 = -1;
      for (let y = 0; y < tmp.height; y++) for (let x = 0; x < tmp.width; x++) {
        if (d[(y * tmp.width + x) * 4 + 3]! > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 >= x0 && y1 >= y0) box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }
  } catch { /* unreadable canvas: use the whole frame */ }
  bounds.set(id, box);
  return box;
}

/** Copies the visible part of one atlas frame into a DOM canvas (portraits, wave preview, icons); false while textures are still loading. */
function sprite(cv: HTMLCanvasElement, atlas: 'main' | 'biome', frame: string): boolean {
  const tm = game.textures;
  if (!tm.exists(MAIN)) return false;
  if (atlas === 'biome') ensureBiome(tm, ctrl.state.biomeKey);
  let key = atlas === 'main' ? MAIN : biomeKey(ctrl.state.biomeKey);
  // Zaunwacht foes live in their own atlas
  if (atlas === 'biome' && tm.exists(ZFOES) && tm.get(ZFOES).has(frame)) key = ZFOES;
  else if (atlas === 'biome' && tm.exists(CFOES) && tm.get(CFOES).has(frame)) key = CFOES;
  if (!tm.exists(key)) return false;
  const f = tm.get(key).get(frame);
  const g = cv.getContext('2d');
  if (!f || !g) return false;
  g.clearRect(0, 0, cv.width, cv.height);
  g.imageSmoothingEnabled = true;
  const b = visibleBox(key, f);
  const k = Math.min(cv.width / b.w, cv.height / b.h) * 0.94;
  const w = b.w * k, h = b.h * k;
  g.drawImage(f.source.image as CanvasImageSource, f.cutX + b.x, f.cutY + b.y, b.w, b.h, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
  return true;
}

/** One link to the code room. Trystero is imported only when a match is started (keeps WebRTC out of the first load). */
function links(pw?: string): MatchLink[] {
  if (q.get('net') === 'mock') {
    const bc = createBroadcastTransport();
    return [{ label: LINK_CODE, transport: { connect: (code) => bc.connect(roomKey(code, pw)) } }];
  }
  return [{
    label: LINK_CODE,
    transport: {
      connect: async (code) => (await import('./net/adapters/trystero')).createTrysteroTransport({ waitTimeoutMs: 30000 }).connect(roomKey(code, pw)),
    },
  }];
}

// Hand-over from puddlehold.com or another game's lobby; the query goes so a reload does not repeat it.
const handover = import.meta.env.MODE === 'app' ? null : readHandover('maze');
if (handover) {
  for (const k of ['play', 'new', 'room', 'join']) q.delete(k);
  const rest = q.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
}

let reloading = false;
export const ui = wireUI(ctrl, refs, {
  synth, music, sprite, skipMenu: heroFixed, attract,
  createSession: (role, code, pw, cfg) => createMpSession(ctrl, { role, code, links: links(pw), waveIntervalSec, ...(cfg ? { mode: cfg.mode, variants: cfg.variants, ...(cfg.biome ? { biome: cfg.biome } : {}) } : {}) }),
  announce: (get) => announceRoom(get),
  lobbyApi: chronikApi(),
  handover,
  store: { get: stored, set: store },
  switchLang: () => { reloading = true; store('irrgarten.lang', document.documentElement.lang === 'de' ? 'en' : 'de'); location.reload(); },
});

// Between waves the run is kept for this tab: a reload, pull-to-refresh or the language switch resume it (ZAU-07, ZAU-11)
const runSave = createRunSave(ctrl, { store: (() => { try { return sessionStorage; } catch { return null; } })(), isDemo: () => attract.active });
{
  const snap = heroFixed || handover ? null : runSave.load();
  if (snap && !ui.resume(snap)) runSave.clear();
}
// a running wave cannot be saved: ask before the page goes
addEventListener('beforeunload', (e) => {
  const s = ctrl.state;
  if (reloading || attract.active || s.over || (s.phase !== 'wave' && !s.mp)) return;
  e.preventDefault();
  e.returnValue = '';
});

// Puddlehold Chronik: one anonymous report per real match (never for the menu demo)
if (import.meta.env.MODE !== 'app') {
  removeLegacyKeys();
  const tracker = createTracker(ctrl, { isDemo: () => attract.active, onRecord: (d) => ui.offerRecord(d) });
  addEventListener('pagehide', () => { tracker.flush(); });
}

// closing the tab leaves the match at once (the opponent wins after the leave timeout)
addEventListener('pagehide', () => { void ui.session()?.leave(); });

if (import.meta.env.MODE === 'app') {
  void import('./app/native').then((m) => m.setupNative(ui, refs.menu, refs.menuHome));
}

// handle for Playwright smoke tests and the browser console
(window as unknown as { __irr: unknown }).__irr = { ctrl, audio, game, ui };
