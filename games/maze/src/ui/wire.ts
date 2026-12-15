/* Wires the DOM scaffold (layout.ts) to the controller: menu, hero pick, icon bar, hero bar,
   wave preview, tower pick, info field, messages, banner and end screen.
   Render is state-driven and diffed (onChange fires every tick); sim texts come as events and are localized here.
   Multiplayer: the UI only talks to the MpSession (ready(), buySend()); controller.startWave is never called there. */
import { NICK_RE, submitScore as sendScore, type RecordInfo, type ScoreResult } from '../app/chronik';
import type { Controller } from '../game/controller';
import type { MpSession } from '../game/mpSession';
import { CREEPS, figOf, H, HEROES, HMAX, MAXW as CLASSIC_WAVES, ORDER, SKMAX, TMAX, TYPES, W, ZORDER, type HeroKind, type TowerKind } from '../logic/config';
import { canBuildKind, CARDS, FIELD_HP, FIELDS, makeZaunWave, maxWave, type FieldKind } from '../logic/zaun';
import { AB, hDmg, hRange, hSpeed, xpNeed } from '../logic/hero';
import type { SimEvent, SkillKey, Tower } from '../logic/state';
import { incomeGain, shopHave, shopLimit, shopPrice } from '../logic/shop';
import { cdOf, dmgOf, poisonDps, rangeOf, sellValue, slowDur, slowLeft, splashRad, upCost } from '../logic/towers';
import { makeWave, nameOf, titleOf } from '../logic/waves';
import { LEAVE_MS, newCode, normalizeCode, STALL_MS, type MatchDiag, type Role } from '../net/match';
import { decEnemies, decTowers } from '../net/protocol';
import { DEFAULT_VOL_PCT, storedVolume, volPct, VOL_MASTER_KEY, VOL_MUSIC_KEY, VOL_SOUND_KEY } from '../audio/volume';
import { creepName, getLang, t, tr } from './i18n';
import { applySnapshot, type RunSnapshot } from '../logic/save';
import { createLegalView } from './legalView';
import { HERO_KINDS, ITEM_KINDS, paintSpeed, SEND_KINDS, TOWER_KINDS, type UIRefs } from './layout';
import { ALLBIOMES } from '../logic/map';
import { dailyOf, utcDay } from '../logic/daily';
import { NO_VARIANTS, VARIANT_KEYS, type Variants } from '../logic/variants';
import { buildCost, itemOn } from '../logic/towers';
import type { GameOptions } from '../game/controller';
import type { MatchMode } from '../net/match';
import type { LobbyMode } from '../vendor/puddlehold-lobby/lobby.js';
import { GAMES, mountLobby, type Handover, type Lobby } from '../vendor/puddlehold-lobby/lobby.js';
import '../vendor/puddlehold-lobby/lobby.css';
import { mountMenu, mountSysButtons, readSeconds } from '../vendor/puddlehold-hud/menu.js';
import '../vendor/puddlehold-hud/menu.css';

/** After this long without an opponent the waiting screen adds a hint */
export const NAME_KEY = 'irrgarten.name';
export const WAIT_HINT_MS = 30000;
const TOWER_COLORS = ['#8ec5ff', '#ff8a3d', '#6fe3f5', '#a4e35f'];

export interface WireDeps {
  synth: { isMuted(): boolean; setMuted(m: boolean): void; unlock(): void; play?(name: string): void; volume?(): number; setVolume?(v: number): void; masterVolume?(): number; setMasterVolume?(v: number): void };
  music: { isEnabled(): boolean; setEnabled(on: boolean): void; volume?(): number; setVolume?(v: number): void };
  /** Small key/value store for sound/music/language; failures are swallowed. */
  store?: { get(k: string): string | null; set(k: string, v: string): void };
  /** Paints a sprite frame into a canvas; false = textures not ready yet (retried on the next render). */
  sprite?: (cv: HTMLCanvasElement, atlas: 'main' | 'biome', frame: string) => boolean;
  /** Language switch (start menu only): store and reload. */
  switchLang?: () => void;
  /** Start without the menu (URL hero parameter, tests). */
  skipMenu?: boolean;
  /** Creates a multiplayer session (starts connecting at once); without it the lobby offers single player only.
   * A room password becomes part of the transport room, so only players who know it meet. */
  createSession?: (role: Role, code: string, pw?: string, cfg?: { mode: MatchMode; variants: Variants; biome?: string }) => MpSession;
  /** Lists the waiting host's room on the Chronik (src/app/rooms.ts); returns stop(). */
  announce?: (get: () => { room: string; name?: string; lock: boolean; mode: string } | null) => () => void;
  /** Chronik base URL for the lobby's chat and room list (null = not on puddlehold.com). */
  lobbyApi?: Promise<string | null> | null;
  /** What puddlehold.com or another game's lobby handed over (?play=, ?new=, ?room=&join=1). */
  handover?: Handover | null;
  /** Board demo behind the start menu (src/game/attract.ts). */
  attract?: { sync(want: boolean): void };
  /** Names a high score entry; defaults to the Chronik client. */
  submitScore?: (token: string, nick: string) => Promise<ScoreResult>;
}
export interface Wired {
  render(): void; showMenu(): void; session(): MpSession | null; destroy(): void;
  /** Offers the high score entry in the end overlay of the current game (ignored if that game is no longer shown as over). */
  offerRecord(d: RecordInfo): void;
  /** Continues a game saved before a reload (src/logic/save.ts); false if it no longer fits this version. */
  resume(snap: RunSnapshot): boolean;
  /** Start menu open and no match: a reload here costs nothing */
  inMenu(): boolean;
}

/** Text of the connection diagnostics line (#diag), e.g. "Vorraum verbunden · Coderaum verbunden · andere Spieler sichtbar: 1" */
export function diagText(d: MatchDiag): string {
  const name = (id: string): string => (id === 'lobby' ? t('diag.lobby') : id === 'code' ? t('diag.code') : id);
  const st = { connecting: t('diag.connecting'), connected: t('diag.connected'), disconnected: t('diag.disconnected'), failed: t('diag.failed') };
  const parts = d.links.map((l) => `${name(l.label)} ${st[l.state]}`);
  if (!parts.length) parts.push(t('diag.connecting'));
  parts.push(t('diag.visible', { n: d.visible }) + (d.withGame ? ` (${t('diag.withGame', { n: d.withGame })})` : ''));
  if (d.error) parts.push(`${name(d.error.label)}: ${d.error.code}`);
  return parts.join(' · ');
}

const SKILL_ORDER: SkillKey[] = ['str', 'spd', 'a1', 'a2', 'pas'];
/** Menu choices for variants (stored per browser) */
export const VARIANTS_KEY = 'maze.variants';
interface VarPref extends Variants { biome: string; field: string }
const parsePref = (raw: string): VarPref => {
  try {
    const j = JSON.parse(raw) as Partial<VarPref>;
    return {
      fog: j.fog === true, traps: j.traps === true, hunter: j.hunter === true, biome: typeof j.biome === 'string' && ALLBIOMES.includes(j.biome) ? j.biome : '',
      field: typeof j.field === 'string' && (FIELDS as string[]).includes(j.field) ? j.field : '',
    };
  } catch { return { ...NO_VARIANTS, biome: '', field: '' }; }
};
const M = (id: string, de: string, en: string, dde: string, den: string, players: string, mp: boolean, max: number, tag?: { de: string; en: string }): LobbyMode =>
  ({ id, name: { de, en }, desc: { de: dde, en: den }, players, mp, max, ...(tag ? { tag } : {}) });
/** Maze modes; the shared lobby list (GAMES.maze) knows only solo and duel so far */
export const MAZE_MODES: LobbyMode[] = [
  M('zaun', 'Zaunwacht', 'Zaunwacht', '15 Wellen, Zäune und Wachen, nach jeder Welle eine Karte.', '15 waves, fences and guards, a card after every wave.', '1', false, 1),
  M('solo', 'Klassisch', 'Classic', '30 Wellen nach den alten Regeln. Varianten unten.', '30 waves by the old rules. Variants below.', '1', false, 1),
  M('daily', 'Tageslabyrinth', 'Daily maze', 'Gleiche Karte für alle, eigene Bestenliste.', 'Same map for everyone, own high scores.', '1', false, 1, { de: 'Heute', en: 'Today' }),
  M('duel', '1 gegen 1', '1 vs 1', 'Klassische Regeln: gleiche Karte, 30 Wellen, schick dem Gegner Creeps.', 'Classic rules: same map, 30 waves, send creeps to your rival.', '2', true, 2),
  M('race', 'Wettrennen', 'Race', 'Klassische Regeln: gleiche Karte, jeder in seinem Tempo, wer zuerst 30 Wellen schafft.', 'Classic rules: same map, own pace, first to clear 30 waves wins.', '2', true, 2),
];
const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Rounded number with the decimal mark of the language (comma in German) */
const fmt = (n: number, d = 1): string => { const v = (Math.round(n * 10 ** d) / 10 ** d).toString(); return getLang() === 'de' ? v.replace('.', ',') : v; };

export function wireUI(ctrl: Controller, refs: UIRefs, deps: WireDeps): Wired {
  const { synth, music } = deps;
  // waves of the game on the board: 15 in Zaunwacht, 30 in classic Maze
  let MAXW = CLASSIC_WAVES;
  const subs: Array<() => void> = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const on = <E extends Event>(el: EventTarget, ev: string, fn: (e: E) => void): void => {
    el.addEventListener(ev, fn as EventListener);
    subs.push(() => el.removeEventListener(ev, fn as EventListener));
  };

  /* ---- diffed DOM writes ---- */
  const txtCache = new WeakMap<Element, string>();
  const setText = (el: Element, v: string): void => { if (txtCache.get(el) !== v) { txtCache.set(el, v); el.textContent = v; } };
  const flag = (el: Element, cls: string, v: boolean): void => { if (el.classList.contains(cls) !== v) el.classList.toggle(cls, v); };
  const attr = (el: Element, k: string, v: string): void => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
  const show = (el: HTMLElement, v: boolean): void => { if (el.hidden === v) el.hidden = !v; };

  let menuOpen = !deps.skipMenu;
  let screen: 'home' | 'wait' = 'home';
  /** Last solo mode started, and whether the next lobby mount opens its step (back from the hero pick). */
  let soloMode = '';
  let backToSolo = false;
  let noteErr = '';
  let session: MpSession | null = null;
  let unsubMatch: (() => void) | null = null;
  let waitSince = 0;
  let resetArmed = false;
  /** Phones and tablets: key hints such as F1 mean nothing there */
  const touchOnly = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
  let shopOpen = false;
  let msgTimer: ReturnType<typeof setTimeout> | null = null;
  const sig = { info: '', heroKind: '', nextKind: '', waves: '', pick: false, oppHero: '', oppMap: '', shop: '', towers: '', cards: '' };
  const waveCache = new Map<string, ReturnType<typeof makeWave>>();

  const legal = createLegalView(refs);
  subs.push(() => { legal.destroy(); });
  on(refs.about, 'click', () => { legal.open(); });

  /* ---- UI sounds: a soft tick on mouse hover over any button, a click in the menus (game buttons have their own) ---- */
  let hovered: Element | null = null;
  on<PointerEvent>(refs.root, 'pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = (e.target as Element).closest('button, a.phchip');
    if (el === hovered) return;
    hovered = el;
    if (el && !(el as HTMLButtonElement).disabled) synth.play?.('hover');
  });
  on<MouseEvent>(refs.root, 'click', (e) => {
    const el = (e.target as Element).closest('.menu button, .menu a.phchip, .pick button, .legal button');
    if (el && !(el as HTMLButtonElement).disabled) synth.play?.('click');
  });

  /* ---- menu: the shared Puddlehold lobby; a 1v1 match then waits on its own screen ---- */
  /** Language switch reloads the page: between waves the run is saved and resumes, a running wave would be lost */
  const langSwitch = (l: string): void => {
    if (l === getLang() || !deps.switchLang) return;
    const s = ctrl.state;
    if (!menuOpen && !s.over && (s.phase === 'wave' || s.mp) && !window.confirm(t(s.mp ? 'lang.mpLost' : 'lang.waveLost'))) return;
    deps.switchLang();
  };
  const save = (k: string, v: string): void => { try { deps.store?.set(k, v); } catch { /* storage may be blocked */ } };
  const get = (k: string): string => { try { return deps.store?.get(k) ?? ''; } catch { return ''; } };
  void GAMES;
  const modes = MAZE_MODES.filter((m) => !m.mp || !!deps.createSession);
  let pref = parsePref(get(VARIANTS_KEY));
  /** Options of the game on the board, repeated by "again" */
  let cur: GameOptions = { hero: null };
  const variantsOf = (p: VarPref): Variants => ({ fog: p.fog, traps: p.traps, hunter: p.hunter });
  const today = (): ReturnType<typeof dailyOf> => dailyOf(utcDay());
  let dailyTop: { day: string; rows: Array<{ nick: string; score: number }> } | null = null;
  function loadDailyTop(): void {
    const day = utcDay();
    if (dailyTop?.day === day || !deps.lobbyApi) return;
    dailyTop = { day, rows: [] };
    void Promise.resolve(deps.lobbyApi).then((api) => (api ? fetch(`${api}/v1/scores?game=maze&day=${day}`) : null))
      .then((r) => (r && r.ok ? r.json() : null))
      .then((j: { top?: Array<{ nick?: unknown; score?: unknown }> } | null) => {
        if (!j || !Array.isArray(j.top)) return;
        dailyTop = { day, rows: j.top.slice(0, 5).map((x) => ({ nick: String(x.nick ?? ''), score: Number(x.score) || 0 })) };
        lobby?.update();
      })
      .catch(() => undefined);
  }
  const varLabel = (v: Variants): string => {
    const on = VARIANT_KEYS.filter((k) => v[k]).map((k) => t(`var.${k}` as 'var.fog'));
    return on.length ? on.join(', ') : t('daily.none');
  };
  /** Only the chosen field is explained, so world and field stay close to the start buttons (ZAU-38) */
  const fieldDesc = (k: string): string => ((FIELDS as readonly string[]).includes(k) ? esc(t(`field.${k}Desc` as 'field.wieseDesc')) : esc(t('zaun.randomDesc')));
  function variantForm(mode: string): string {
    if (mode === 'zaun') {
      const opt = (k: string, label: string): string => `<option value="${k}"${pref.field === k ? ' selected' : ''}>${esc(label)}</option>`;
      const wopt = (k: string, label: string): string => `<option value="${k}"${pref.biome === k ? ' selected' : ''}>${esc(label)}</option>`;
      return `<div class="mvar"><p class="mvar-h">${esc(t('zaun.world'))}</p>`
        + `<label class="mvar-b"><select data-v="biome">${wopt('', t('zaun.random'))}${ALLBIOMES.map((k) => wopt(k, t(`biome.${k}` as 'biome.wald'))).join('')}</select></label>`
        + `<p class="mvar-h">${esc(t('zaun.field'))}</p>`
        + `<label class="mvar-b"><select data-v="field">${opt('', t('zaun.random'))}${FIELDS.map((k) => opt(k, t(`field.${k}` as 'field.wiese'))).join('')}</select></label>`
        + `<p class="mvar-n" data-fdesc>${fieldDesc(pref.field)}</p>`
        + '</div>';
    }
    if (mode === 'daily') {
      const d = today(), date = `${d.day.slice(6, 8)}.${d.day.slice(4, 6)}.`;
      loadDailyTop();
      const rows = dailyTop?.rows.length
        ? `<p class="mvar-h">${esc(t('daily.top'))}</p><ol class="mvar-top">${dailyTop.rows.map((r) => `<li>${esc(r.nick)} <b>${r.score}</b></li>`).join('')}</ol>` : '';
      return `<div class="mvar"><p class="mvar-h">${esc(t('daily.today', { date }))}</p>`
        + `<p>${esc(t(`biome.${d.biome}` as 'biome.wald'))} · ${esc(t(`hero.${d.hero}` as 'hero.ritter'))} · ${esc(varLabel(d.variants))}</p>`
        + `<p class="mvar-n">${esc(t('daily.list'))}</p>${rows}</div>`;
    }
    const opt = (k: string, label: string): string => `<option value="${k}"${pref.biome === k ? ' selected' : ''}>${esc(label)}</option>`;
    const box = (k: (typeof VARIANT_KEYS)[number]): string => `<label class="mvar-c"><input type="checkbox" data-v="${k}"${pref[k] ? ' checked' : ''}>`
      + `<span><b>${esc(t(`var.${k}` as 'var.fog'))}</b> ${esc(t(`var.${k}Desc` as 'var.fogDesc'))}</span></label>`;
    return `<div class="mvar"><p class="mvar-h">${esc(t('var.title'))}</p>`
      + `<label class="mvar-b">${esc(t('var.biome'))} <select data-v="biome">${opt('', t('var.random'))}${ALLBIOMES.map((k) => opt(k, t(`biome.${k}` as 'biome.wald'))).join('')}</select></label>`
      + VARIANT_KEYS.map(box).join('')
      + `<p class="mvar-n">${esc(t('var.themes'))}</p>`
      + (mode === 'race' ? `<p class="mvar-n">${esc(t('race.note'))}</p>` : mode === 'solo' ? `<p class="mvar-n">${esc(t('var.noList'))}</p>` : '')
      + '</div>';
  }
  on<Event>(refs.menuHome, 'change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset?.v;
    if (!k) return;
    if (k === 'biome') pref = { ...pref, biome: el.value };
    else if (k === 'field') {
      pref = { ...pref, field: el.value };
      const d = refs.menuHome.querySelector('[data-fdesc]');
      if (d) d.textContent = (FIELDS as readonly string[]).includes(el.value) ? t(`field.${el.value}Desc` as 'field.wieseDesc') : t('zaun.randomDesc');
    }
    else if ((VARIANT_KEYS as readonly string[]).includes(k)) pref = { ...pref, [k]: (el as HTMLInputElement).checked };
    save(VARIANTS_KEY, JSON.stringify(pref));
  });
  /** Starts a single player game: plain/variants (solo) or today's daily maze */
  function startSolo(mode: string): void {
    soloMode = mode;
    if (mode === 'daily') {
      const d = today();
      cur = { seed: d.seed, biome: d.biome, hero: d.hero, variants: d.variants, daily: d.day };
    } else if (mode === 'zaun') {
      cur = { hero: null, ...(pref.biome ? { biome: pref.biome } : {}), zaun: { field: (pref.field as FieldKind) || 'random' } };
    } else {
      cur = { hero: null, ...(pref.biome ? { biome: pref.biome } : {}), variants: variantsOf(pref) };
    }
    menuOpen = false;
    deps.attract?.sync(false);
    ctrl.newGame(cur);
    if (mode === 'daily') showBanner(t('daily.today', { date: `${cur.daily!.slice(6, 8)}.${cur.daily!.slice(4, 6)}.` }), `${t(`biome.${cur.biome}` as 'biome.wald')} · ${varLabel(cur.variants!)}`);
  }
  let lobby: Lobby | null = null, lobbyEl: HTMLElement | null = null, codeDraft = '';
  let stopAnnounce: (() => void) | null = null;
  const roomTitle = (): string => {
    const names = t('menu.roomNames').split(',');
    return `${names[Math.floor(Math.random() * names.length)]} ${10 + Math.floor(Math.random() * 90)}`;
  };
  const codeForm = (): string => `<form class="mjoin" data-form="code"><label for="mjoinCode">${esc(t('menu.codeJoin'))}</label>`
    + `<span><input id="mjoinCode" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(t('menu.codePlaceholder'))}" value="${esc(codeDraft)}">`
    + `<button class="phl-btn" type="submit">${esc(t('menu.join'))}</button></span></form>`;
  /** A fresh element per mount: mountLobby binds its listeners to the root and destroy() does not remove them. */
  function syncLobby(): void {
    const want = menuOpen && screen === 'home';
    if (want && !lobby) {
      lobbyEl = document.createElement('div');
      refs.menuHome.append(lobbyEl);
      lobby = mountLobby(lobbyEl, {
        game: 'maze', modes,
        lang: getLang,
        ...(deps.switchLang ? { setLang: langSwitch } : {}),
        music: { on: () => music.isEnabled(), toggle: toggleMusic },
        name: { get: () => get(NAME_KEY), set: (v) => { save(NAME_KEY, v.trim()); } },
        nameMax: 10,
        roomTitle,
        api: deps.lobbyApi ?? null,
        onSolo: (mode) => { startSolo(mode); },
        onCreate: ({ mode, title, pw }) => { beginMatch('host', newCode(), pw, title, mode === 'race' ? 'race' : 'duel'); },
        onJoin: ({ room, pw }) => { const code = normalizeCode(room); if (code) beginMatch('guest', code, pw); },
        // the daily maze brings its own hero; the other solo modes ask for one next
        next: (mode) => (mode === 'daily' ? '' : 'hero'),
        extra: (mode) => variantForm(mode),
        // joining by code belongs to the "with others" step, beside the room list
        mpExtra: () => (deps.createSession ? codeForm() : ''),
        foot: () => `<button class="phchip" data-m="legal" type="button">${esc(t('legal.menu'))}</button>`,
        ...(backToSolo ? { step: 'solo' as const, mode: soloMode } : {}),
      });
      backToSolo = false;
    } else if (!want && lobby) {
      lobby.destroy();
      lobbyEl?.remove();
      lobby = null; lobbyEl = null;
    }
  }
  subs.push(() => { lobby?.destroy(); stopAnnounce?.(); });
  // the game keys (Phaser listens on window) must not see typing in the lobby
  for (const ev of ['keydown', 'keyup', 'keypress']) on(refs.menuHome, ev, (e) => { e.stopPropagation(); });
  on<InputEvent>(refs.menuHome, 'input', (e) => { const el = e.target as HTMLInputElement; if (el.id === 'mjoinCode') codeDraft = el.value; });
  on<SubmitEvent>(refs.menuHome, 'submit', (e) => {
    if ((e.target as HTMLElement).dataset.form !== 'code') return;
    e.preventDefault();
    const code = normalizeCode(codeDraft);
    if (!code) { lobby?.toast(t('menu.codeLength')); return; }
    beginMatch('guest', code);
  });
  on<MouseEvent>(refs.menu, 'click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-m]');
    if (!b) return;
    const m = b.dataset.m;
    if (m === 'legal') legal.open();
    else if (m === 'leave') { dropSession(false); screen = 'home'; render(); }
  });
  /** The connection starts only here, on the tap of "create" / "join" */
  function beginMatch(role: Role, code: string, pw = '', title = '', mode: MatchMode = 'duel'): void {
    if (!deps.createSession) return;
    dropSession(false);
    noteErr = '';
    waitSince = Date.now();
    screen = 'wait';
    codeDraft = '';
    const s = deps.createSession(role, code, pw || undefined, { mode, variants: variantsOf(pref), ...(pref.biome ? { biome: pref.biome } : {}) });
    session = s;
    unsubMatch = s.match.onUpdate(() => { render(); });
    // only a waiting host is listed; the entry goes once the rival is there
    if (role === 'host' && deps.announce) {
      stopAnnounce = deps.announce(() => (session === s && !s.match.started && !s.match.opp
        ? { room: code.toLowerCase(), ...(title.trim() ? { name: title.trim() } : {}), lock: !!pw, mode } : null));
    }
    render();
  }
  /** Leaves the match; resets the board only if the multiplayer game was already running */
  function dropSession(resetGame: boolean): void {
    stopAnnounce?.(); stopAnnounce = null;
    const s = session;
    if (!s) return;
    session = null;
    unsubMatch?.(); unsubMatch = null;
    void s.leave();
    if (resetGame && s.match.started) ctrl.newGame({ hero: null });
  }

  /* ---- hero pick ---- */
  for (const k of HERO_KINDS) {
    on(refs.heroButtons[k], 'click', () => {
      if (!ctrl.state.picking) return;
      ctrl.chooseHero(k);
      showBanner(t('banner.heroGo', { hero: t(`hero.${k}`) }), t(`biome.${ctrl.state.biomeKey}` as 'biome.wald'));
    });
  }

  // back to the solo step of the menu, where the mode was chosen
  on(refs.pickBack, 'click', () => {
    if (!ctrl.state.picking || session) return;
    backToSolo = true;
    toMenu();
  });

  /* ---- icon bar ---- */
  on(refs.speed, 'click', () => { ctrl.cycleSpeed(); });
  let sys: { el: HTMLElement; refresh(): void } | null = null;
  let sysSig = '';
  const paintToggles = (): void => {
    // render() repaints this often: rebuild the system buttons only when something they show changed
    const sg = `${synth.isMuted()}|${music.isEnabled()}|${getLang()}`;
    if (sg !== sysSig) { sysSig = sg; sys?.refresh(); }
  };
  function toggleMusic(): void { music.setEnabled(!music.isEnabled()); save('irrgarten.music', music.isEnabled() ? '1' : '0'); paintToggles(); }
  /* volume: separate levels for music and sound (default 20 %, see audio/volume.ts); set from the shared menu, raising one turns its channel on */
  /** Sets a channel level from a percent value, stores it and switches the channel on when it is raised. */
  const applyVol = (ch: { volume?(): number; setVolume?(v: number): void }, key: string, raw: string, turnOn: () => void): void => {
    const v = storedVolume(raw);
    ch.setVolume?.(v);
    if (v > 0) turnOn();
    save(key, String(volPct(v)));
  };
  const musicOn = (): void => { if (!music.isEnabled()) { music.setEnabled(true); save('irrgarten.music', '1'); paintToggles(); } };
  const soundOn = (): void => { if (synth.isMuted()) { synth.setMuted(false); save('irrgarten.muted', '0'); paintToggles(); } };
  const disarm = (): void => {
    resetArmed = false;
    refs.reset.classList.remove('armed');
    attr(refs.reset, 'aria-label', t('tools.reset'));
    refs.reset.title = t('tools.reset');
  };
  on(refs.reset, 'click', () => {
    if (!resetArmed) {
      resetArmed = true;
      refs.reset.classList.add('armed');
      attr(refs.reset, 'aria-label', t('tools.resetConfirm'));
      refs.reset.title = t('tools.resetConfirm');
      showMsg(t('tools.resetConfirm'), false);
      later(disarm, 3000);
      return;
    }
    disarm();
    restart();
  });
  /* ---- main menu: reached from the shared menu's leave button, which asks for a second tap itself ---- */
  function toMenu(): void {
    cur = { hero: null };
    if (session) dropSession(true);
    else ctrl.newGame({ hero: null });
    menuOpen = true; screen = 'home'; noteErr = '';
    render();
  }
  function restart(): void {
    if (session) { dropSession(true); menuOpen = true; screen = 'home'; noteErr = ''; render(); return; }
    menuOpen = false;
    // the same kind of game again: same options, a new map (the daily maze keeps its map)
    ctrl.newGame(cur.daily ? cur : { ...cur, seed: undefined });
  }
  on(refs.overlayButton, 'click', restart);

  /* ---- shared Puddlehold menu (ESC, system buttons): alone it pauses the simulation, in a duel the match runs on ---- */
  const gameMenu = mountMenu(document.body, {
    lang: getLang,
    ...(deps.switchLang ? { setLang: langSwitch } : {}),
    group: () => !!session,
    // one game name everywhere; the classic rules are a mode of Zaunwacht (ZAU-51)
    title: () => 'Zaunwacht',
    subtitle: () => {
      const s = ctrl.state;
      const area = (s.zaun ? '' : t('mode.classic') + ' · ') + t(`biome.${s.biomeKey}` as 'biome.wald');
      return s.picking ? area : `${area} · ${t(`hero.${s.hero.kind}` as 'hero.ritter')}`;
    },
    stats: () => [[t('hud.wave'), `${ctrl.state.wave}/${MAXW}`], [t('hud.lives'), ctrl.state.lives], [t('hud.gold'), Math.floor(ctrl.state.gold)]],
    audio: {
      master: { get: () => (synth.masterVolume ? synth.masterVolume() : 1), set: (v) => { synth.setMasterVolume?.(v); save(VOL_MASTER_KEY, String(volPct(v))); if (v > 0) soundOn(); } },
      music: { get: () => (music.volume ? music.volume() : DEFAULT_VOL_PCT / 100), set: (v) => { applyVol(music, VOL_MUSIC_KEY, String(Math.round(v * 100)), musicOn); } },
      sfx: { get: () => (synth.volume ? synth.volume() : DEFAULT_VOL_PCT / 100), set: (v) => { applyVol(synth, VOL_SOUND_KEY, String(Math.round(v * 100)), soundOn); } },
      muted: () => synth.isMuted(),
      toggleMute: () => { synth.setMuted(!synth.isMuted()); save('irrgarten.muted', synth.isMuted() ? '1' : '0'); paintToggles(); },
    },
    // HUD v2: key hints per game; Zaunwacht has no M or N key (QUE-09); v1 ignores the option
    ...({ hints: { mute: null, music: null } } as object),
    keys: () => [['B', t('pm.kBuild')], [`1-${buildList().length}`, t(ctrl.state.zaun ? 'pm.kGuard' : 'pm.kTower')], ['F1, F2', t('pm.kAbility')],
      [t('pm.keySpace'), t('pm.kWave')], ['T', t('pm.kSpeed')], ['Esc', t('pm.kEsc')], [t('pm.keyClick'), t('pm.kClick')]],
    touch: () => [[t('pm.keyTap'), t('pm.tTap')], [t('pm.keyBar'), t(ctrl.state.zaun ? 'pm.tGuardBar' : 'pm.tBar')], [t('pm.keyAbility'), t('pm.tAbility')],
      [t('pm.keyWave'), t('pm.kWave')], [t('pm.keySpeed'), t('pm.tSpeed')], ['☰', t('pm.tMenu')]],
    leave: () => (session ? { label: t('pm.leaveDuel'), hint: t('pm.leaveDuelHint') } : { label: t('pm.leave'), hint: t('pm.leaveHint') }),
    onLeave: () => { toMenu(); },
    // In-game legal view (a link would leave the app WebView); it lies above the menu, Esc closes it first.
    legal: { onClick: () => { legal.open(); } },
    onOpen: () => { if (!session) ctrl.setPaused(true); },
    onClose: () => { ctrl.setPaused(false); },
  });
  sys = mountSysButtons(document.body, {
    lang: getLang,
    music: { on: () => music.isEnabled(), toggle: toggleMusic },
    sound: { on: () => !synth.isMuted(), toggle: () => { synth.setMuted(!synth.isMuted()); save('irrgarten.muted', synth.isMuted() ? '1' : '0'); paintToggles(); } },
    menu: { onClick: () => { if (!menuOpen) gameMenu.toggle(); } },
  });
  subs.push(() => { gameMenu.destroy(); sys?.el.remove(); ctrl.setPaused(false); });

  /* ---- high score entry inside the end overlay ---- */
  let rec: { d: RecordInfo; game: unknown; msg: string; done: boolean; busy: boolean } | null = null;
  // the game keys (Phaser listens on window) must not see typing
  for (const ev of ['keydown', 'keyup', 'keypress']) on(refs.recordInput, ev, (e) => { e.stopPropagation(); });
  on(refs.recordBox, 'submit', (e) => {
    e.preventDefault();
    const r = rec;
    if (!r || r.done || r.busy) return;
    const name = refs.recordInput.value.trim();
    if (!NICK_RE.test(name)) { r.msg = t('hs.errNick'); render(); return; }
    try { deps.store?.set(NAME_KEY, name); } catch { /* blocked storage */ }
    r.busy = true; r.msg = ''; render();
    void (deps.submitScore ?? sendScore)(r.d.token, name).then((res) => {
      r.busy = false;
      if (rec !== r) return;
      if ('rank' in res) { r.done = true; r.d = { ...r.d, rank: res.rank }; r.msg = t('hs.done', { name, rank: res.rank }); }
      else r.msg = t(res.error === 'nick' ? 'hs.errNick' : res.error === 'expired' ? 'hs.errExpired' : 'hs.errNet');
      render();
    });
  });
  function paintRecord(): void {
    const r = rec;
    if (r && (ctrl.state !== r.game || refs.overlay.hidden)) rec = null;
    if (!rec) { show(refs.recordBox, false); return; }
    if (refs.recordBox.hidden) {
      let saved: string | null = null;
      try { saved = deps.store?.get(NAME_KEY) ?? null; } catch { /* blocked storage */ }
      refs.recordInput.value = (saved ?? '').slice(0, 10);
    }
    show(refs.recordBox, true);
    setText(refs.recordText, rec.done ? rec.msg : [t('hs.rank', { rank: rec.d.rank }), rec.msg].filter(Boolean).join('\n'));
    show(refs.recordRow, !rec.done);
    refs.recordButton.disabled = rec.busy;
    setText(refs.recordButton, t('hs.enter'));
    attr(refs.recordInput, 'placeholder', t('hs.name'));
  }
  // iOS/Chrome only start audio after a gesture; DOM buttons count as well as the canvas
  on(refs.root, 'pointerup', () => synth.unlock());

  /* ---- hero bar ---- */
  on(refs.heroSel, 'click', () => {
    const sel = ctrl.selection;
    ctrl.select(sel && sel.kind === 'hero' ? null : { kind: 'hero' });
  });
  on(refs.shock, 'click', () => { ctrl.ability('a1'); });
  on(refs.fire, 'click', () => { ctrl.ability('a2'); });
  const cdBar = (b: HTMLElement): HTMLElement => {
    let i = b.querySelector<HTMLElement>('i.cd');
    if (!i) { i = document.createElement('i'); i.className = 'cd'; b.append(i); }
    return i;
  };

  /* ---- wave + build ---- */
  on(refs.go, 'click', () => {
    if (!ctrl.state.mp) ctrl.startWave();
    else session?.ready();
  });
  const setShop = (v: boolean): void => { if (shopOpen !== v) { shopOpen = v; render(); } };
  on(refs.shopToggle, 'click', () => { setShop(!shopOpen); });
  on(refs.shopClose, 'click', () => { setShop(false); });
  on(refs.shopScrim, 'click', () => { setShop(false); });
  on<KeyboardEvent>(document, 'keydown', (e) => {
    if (e.key === 'Escape') {
      if (legal.isOpen() || e.defaultPrevented) return; // the legal view handles its own Esc
      // chain: menu, then shop, then build mode, then the pause menu
      if (gameMenu.isOpen()) gameMenu.close();
      else if (shopOpen) setShop(false);
      else if (ctrl.buildMode) ctrl.setBuildMode(false);
      else if (!menuOpen) gameMenu.toggle();
      return;
    }
    // build shortcuts (desktop): B toggles build mode, 1-4 pick a tower; never while typing or in the menu
    const tg = e.target;
    if (menuOpen || e.ctrlKey || e.metaKey || e.altKey || (tg instanceof Element && tg.closest('input, textarea, select, [contenteditable]'))) return;
    const s = ctrl.state;
    if (s.over || s.picking) return;
    // F1/F2 would open the browser help or search; the ability buttons promise them (ZAU-39)
    if (e.key === 'F1' || e.key === 'F2') { e.preventDefault(); if (!e.repeat) ctrl.ability(e.key === 'F1' ? 'a1' : 'a2'); return; }
    if (e.key === ' ' && !e.repeat) { e.preventDefault(); if (!refs.go.disabled && !refs.go.hidden) refs.go.click(); return; }
    if ((e.key === 't' || e.key === 'T') && !e.repeat) { refs.speed.click(); return; }
    if (e.key === 'b' || e.key === 'B') ctrl.setBuildMode(!ctrl.buildMode);
    else {
      const k = buildList()[Number(e.key) - 1];
      if (k && /^[1-9]$/.test(e.key)) pickTower(k);
    }
  });
  on<MouseEvent>(refs.shop, 'click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-s]');
    if (b && !b.disabled) session?.buySend(b.dataset.s!);
  });
  /** Tower order of the build bar: classic Maze keeps its old order (and number keys), Zaunwacht starts with the fence */
  const barOrder = (s: { zaun: unknown }): TowerKind[] => (s.zaun ? ZORDER : ORDER);
  /** Build kinds of the game on the board, in bar order (number keys) */
  function buildList(): Array<(typeof TOWER_KINDS)[number] | (typeof ITEM_KINDS)[number]> {
    const s = ctrl.state;
    return [...barOrder(s).filter((k) => canBuildKind(s, k)), ...ITEM_KINDS.filter((x) => itemOn(s, x))];
  }
  /* ---- Zaunwacht cards ---- */
  on<MouseEvent>(refs.cardsGrid, 'click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-card]');
    if (b) ctrl.pickCard(b.dataset.card!);
  });
  on(refs.cardsReroll, 'click', () => { ctrl.rerollCards(); });
  function renderCards(): void {
    const s = ctrl.state, z = s.zaun, offer = !!z?.cards && !s.over && !menuOpen;
    show(refs.cards, offer);
    if (!offer) { sig.cards = ''; return; }
    const key = `${z!.cards!.join()}|${s.wave}|${getLang()}`;
    setText(refs.cardsTitle, t('cards.title', { n: s.wave }));
    setText(refs.cardsReroll, t('cards.reroll', { n: z!.rerolls }));
    refs.cardsReroll.disabled = z!.rerolls < 1;
    if (sig.cards === key + '|ok') return;
    if (!sig.cards.startsWith(key)) {
      refs.cardsGrid.replaceChildren(...z!.cards!.map((id) => {
        const c = CARDS[id]!, n = c.val ? c.val(s) : 0;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'kc' + (c.rare === 2 ? ' rare' : ''); b.dataset.card = id;
        const cv = document.createElement('canvas'); cv.width = 96; cv.height = 96; cv.setAttribute('aria-hidden', 'true');
        const nm = document.createElement('b'); nm.textContent = t(`card.${id}` as 'card.sharp');
        const ds = document.createElement('span'); ds.className = 'y'; ds.textContent = t(`card.${id}Desc` as 'card.sharpDesc', { n });
        b.append(cv, nm, ds);
        if (c.rare === 2) { const r = document.createElement('span'); r.className = 'z'; r.textContent = t('cards.rare'); b.append(r); }
        return b;
      }));
    }
    let ok = true;
    if (deps.sprite) for (const b of refs.cardsGrid.querySelectorAll<HTMLButtonElement>('[data-card]')) {
      ok = deps.sprite(b.querySelector('canvas')!, 'main', 'ic_' + CARDS[b.dataset.card!]!.icon.slice(5)) && ok;
    }
    sig.cards = ok ? key + '|ok' : key;
  }
  /** Tower button: picks the kind and enters build mode; the active kind again leaves it */
  const pickTower = (k: (typeof TOWER_KINDS)[number] | (typeof ITEM_KINDS)[number]): void => {
    if (ctrl.buildMode && ctrl.state.build === k && !ctrl.selection) ctrl.setBuildMode(false);
    else ctrl.setBuildKind(k);
  };
  for (const k of TOWER_KINDS) on(refs.towerButtons[k], 'click', () => { pickTower(k); });
  for (const k of ITEM_KINDS) on(refs.itemButtons[k], 'click', () => { pickTower(k); });

  /* ---- info field (delegated actions) ---- */
  on<MouseEvent>(refs.info, 'click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'up') ctrl.upgrade();
    else if (a === 'sell') ctrl.sell();
    else if (a === 'skill') ctrl.skillUp(b.dataset.k as SkillKey);
    else if (a === 'close') ctrl.select(null);
  });

  /* ---- messages and banner ---- */
  function showMsg(text: string, error: boolean): void {
    setText(refs.msg, text);
    flag(refs.msg, 'err', error);
    if (msgTimer) clearTimeout(msgTimer);
    msgTimer = later(() => { setText(refs.msg, ''); flag(refs.msg, 'err', false); }, readSeconds(text, error ? 5 : 4) * 1000); // reading time, hud/README.md
  }
  function showBanner(title: string, sub: string): void {
    setText(refs.bannerTitle, title);
    setText(refs.bannerText, sub);
    refs.banner.hidden = true;
    void refs.banner.offsetWidth; // restart the CSS animation
    refs.banner.hidden = false;
    later(() => { refs.banner.hidden = true; }, 2700);
  }
  const waveOf = (n: number) => {
    const s = ctrl.state, key = n + ':' + s.biomeKey + ':' + (s.zaun ? s.seed + s.zaun.field : '');
    let w = waveCache.get(key);
    if (!w) { w = s.zaun ? makeZaunWave(n, s.seed, FIELD_HP[s.zaun.field]) : makeWave(n, s.biomeKey); waveCache.set(key, w); if (waveCache.size > 12) waveCache.delete(waveCache.keys().next().value!); }
    return w;
  };
  const kindName = (kind: string): string => creepName(ctrl.state.biomeKey, kind, nameOf(kind, ctrl.state.biomeKey));
  const kindTitle = (kind: string): string => (getLang() === 'de' ? titleOf(kind, ctrl.state.biomeKey) : kindName(kind));

  function onEvents(ev: SimEvent[]): void {
    for (const e of ev) {
      if (e.type === 'banner') {
        if (e.title.key === 'banner.mp') showBanner(tr(e.title), tr(e.sub)); // other banners are shown from their own events
      } else if (e.type === 'msg') {
        if (e.text.key === 'info.build') continue; // the info field already shows it
        showMsg(tr(e.text), !!e.error);
      } else if (e.type === 'waveStart') {
        const title = kindTitle(e.kind);
        showBanner(t('banner.wave', { n: e.wave }), title + (e.extra ? ' +' + e.extra : '') + (e.fly && !CREEPS[e.kind]?.fly ? ' · ' + t('wave.fly') : ''));
        showMsg(t('msg.waveStart', { n: e.wave, title }) + (e.fly ? ' (' + t('wave.flying') + ')' : ''), false);
      } else if (e.type === 'waveEnd') {
        showMsg(t('msg.waveEnd', { n: e.wave, bonus: e.bonus, interest: e.interest }), false);
      } else if (e.type === 'levelUp') {
        showMsg(t('msg.levelUp', { hero: t(`hero.${ctrl.state.hero.kind}`), n: e.lvl }), false);
      }
    }
  }
  subs.push(ctrl.onEvents(onEvents));

  /* ---- info field content ---- */
  const towerName = (k: TowerKind): string => t(`tower.${k}`);
  function towerInfo(tw: Tower): { key: string; build: () => Node[] } {
    const s = ctrl.state, up = upCost(tw, s), wall = !!TYPES[tw.type].wall, max = tw.lvl >= TMAX || wall, can = !max && s.gold >= up;
    const key = `t|${tw.type}|${tw.lvl}|${tw.x},${tw.y}|${can}|${fmt(dmgOf(s, tw))}|${fmt(rangeOf(s, tw))}|${s.zaun?.picked.length ?? 0}`;
    return {
      key,
      build: () => {
        const T = TYPES[tw.type];
        const stats = [
          `${t('info.damage')} ${fmt(dmgOf(s, tw))}`, `${t('info.range')} ${fmt(rangeOf(s, tw))}`, `${t('info.rate')} ${fmt(cdOf(tw, s), 2)} s`,
          ...(T.splash ? [t('info.towerSplash', { n: fmt(splashRad(s, tw.type, tw.lvl), 2) })] : []),
          ...(T.slow ? [t('info.towerSlow', { n: Math.round((1 - slowLeft(s, tw.lvl)) * 100), s: fmt(slowDur(s)) })] : []),
          ...(T.poison ? [t('info.towerPoison', { n: fmt(poisonDps(s, tw)) })] : []),
        ].join(' · ');
        const upB = btn('up', `${t('info.upgrade')} · ${max ? t('info.maxLevel') : up}`, !can);
        const sellB = btn('sell', `${t('info.sell')} · +${sellValue(tw)}`, false);
        if (wall) return [head(towerName(tw.type)), h('span', 's d', t('tower.zaunDesc')), row(sellB)];
        return [head(`${towerName(tw.type)} · ${t('info.level', { n: tw.lvl, max: TMAX })}`), h('span', 's d', t(`tower.${tw.type}Desc`)), h('span', 's', stats), row(upB, sellB)];
      },
    };
  }
  function heroInfo(): { key: string; build: () => Node[] } {
    const s = ctrl.state, hr = s.hero, hd = HEROES[hr.kind];
    const key = `h|${hr.kind}|${hr.lvl}|${hr.sp}|${SKILL_ORDER.map((k) => hr.sk[k]).join('')}`;
    return {
      key,
      build: () => {
        const stats = `${t('info.damage')} ${fmt(hDmg(s))} · ${t('info.range')} ${fmt(hRange(s))} · ${t('info.speed')} ${fmt(hSpeed(s))}`;
        const grid = document.createElement('div');
        grid.className = 'grid2';
        for (const k of SKILL_ORDER) {
          const lv = hr.sk[k], name = k === 'str' ? t('skill.str') : k === 'spd' ? t('skill.spd') : t(`skill.${hr.kind}.${k}`);
          const desc = k === 'str' ? t('skill.strDesc') : k === 'spd' ? t('skill.spdDesc') : t(`skill.${hr.kind}.${k}Desc`);
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'up'; b.dataset.act = 'skill'; b.dataset.k = k;
          b.title = desc; b.setAttribute('aria-label', `${name}: ${desc} (${lv}/${SKMAX})`);
          b.disabled = hr.sp < 1 || lv >= SKMAX;
          b.append(h('span', 'ur', '', [h('span', 'un', name), h('span', 'uc', `${lv}/${SKMAX}`)]), h('span', 'ud', desc));
          grid.append(b);
        }
        void hd;
        return [head(`${t(`hero.${hr.kind}`)} · ${t('hero.level', { n: hr.lvl })}${hr.sp ? ' · ' + t('hero.points', { n: hr.sp }) : ''}`), h('span', 's', stats), grid];
      },
    };
  }
  function renderInfo(): void {
    const s = ctrl.state, sel = ctrl.selection;
    let it: { key: string; build: () => Node[] } | null = null;
    if (sel && sel.kind === 'tower') it = towerInfo(sel.tower);
    else if (sel && sel.kind === 'hero') it = heroInfo();
    void s;
    show(refs.info, !!it);
    flag(refs.root, 'infoon', !!it);
    flag(refs.info, 'full', !!sel && sel.kind === 'hero'); // the hero card also covers the hero row
    setText(refs.hint, t(ctrl.state.zaun ? 'info.buildGuard' : 'info.build'));
    const key = it ? it.key + '|' + getLang() : 'none';
    if (sig.info !== key) { sig.info = key; refs.info.replaceChildren(...(it ? it.build() : [])); }
  }

  /** Desktop wave preview: the current/next wave plus the following ones. Cheap: only repaints when the key changes. */
  function renderWaves(first: number, finished: boolean): void {
    const bk = ctrl.state.biomeKey;
    const key = finished ? 'end' : `${first}|${bk}|${ctrl.state.seed}|${getLang()}`;
    const rows = refs.waveRows;
    if (sig.waves === key + '|ok') return;
    let ok = true;
    rows.forEach((r, i) => {
      const n = first + i;
      const vis = !finished && n <= MAXW;
      show(r.row, vis);
      if (!vis) return;
      const w = waveOf(n);
      setText(r.name, `${n} · ${kindTitle(w.kind)}${w.list.some((e) => e.boss) ? ' · ' + t('wave.boss') : ''}`);
      setText(r.count, `${w.list.length}×${w.list.some((e) => e.fly) ? ' · ' + t('wave.fly') : ''}`);
      r.row.classList.toggle('boss', w.list.some((e) => e.boss));
      if (deps.sprite) ok = deps.sprite(r.canvas, 'biome', `c_${figOf(w.kind)}_0`) && ok;
    });
    sig.waves = ok ? key + '|ok' : key;
  }

  /* ---- main render ---- */
  function render(): void {
    const s = ctrl.state, hr = s.hero, hd = HEROES[hr.kind], sel = ctrl.selection;
    MAXW = maxWave(s, CLASSIC_WAVES);
    setText(refs.lives, String(s.lives));
    setText(refs.gold, String(Math.floor(s.gold)));
    setText(refs.wave, `${s.wave}/${MAXW}`);
    setText(refs.bio, t(`biome.${s.biomeKey}` as 'biome.wald'));

    // multiplayer: the menu closes as soon as the game started (hero pick follows)
    const mm = session ? session.match : null;
    const mpOn = !!mm && mm.started;
    if (mpOn && menuOpen) menuOpen = false;
    renderMenu();

    // overlays
    show(refs.menu, menuOpen);
    if (sys) show(sys.el, !menuOpen);
    if (menuOpen && gameMenu.isOpen()) gameMenu.close();
    const picking = s.picking && !menuOpen;
    show(refs.pick, picking);
    // a duel cannot go back to the menu from here, the opponent is already waiting
    refs.pickBack.hidden = !!session;
    if (picking && !sig.pick && deps.sprite) {
      let ok = true;
      for (const k of HERO_KINDS) { const cv = refs.heroButtons[k].querySelector('canvas'); if (cv) ok = deps.sprite(cv, 'main', `h_${k}_0`) && ok; }
      sig.pick = ok;
    } else if (!picking) sig.pick = false;
    const over = s.over;
    show(refs.overlay, !!over);
    if (over && mpOn && !mm!.result) show(refs.overlay, false); // own castle fell: the verdict follows from the match
    if (over && mpOn && mm!.result) {
      const r = mm!.result;
      setText(refs.overlayTitle, t(r === 'win' ? 'end.mpWin' : r === 'lose' ? 'end.mpLose' : 'end.draw'));
      setText(refs.overlayText, mm!.resultText ? tr(mm!.resultText) : '');
      setText(refs.overlayButton, t('end.menu'));
    } else if (over) {
      setText(refs.overlayButton, t('end.again'));
      setText(refs.overlayTitle, t(over === 'win' ? 'end.win' : 'end.lose'));
      setText(refs.overlayText, over === 'win'
        ? t('end.winText', { max: MAXW, lives: s.lives, hero: t(`hero.${hr.kind}`), lvl: hr.lvl })
        : t('end.loseText', { n: s.wave }));
    }

    paintRecord();
    renderCards();

    // icon bar
    const sp = ctrl.speed;
    if (refs.speed.dataset.speed !== String(sp)) paintSpeed(refs.speed, sp);
    attr(refs.speed, 'aria-label', t('tools.speed', { n: sp }));
    refs.speed.title = t('tools.speed', { n: sp });
    paintToggles();

    // hero bar
    setText(refs.heroName, t(`hero.${hr.kind}`));
    setText(refs.heroLevel, hr.lvl >= HMAX ? t('hero.levelMax', { n: hr.lvl, max: HMAX }) : t('hero.level', { n: hr.lvl }));
    show(refs.heroPoints, hr.sp > 0);
    setText(refs.heroPoints, '+' + hr.sp);
    const xp = hr.lvl >= HMAX ? 100 : Math.min(100, (hr.xp / xpNeed(hr.lvl)) * 100);
    const xpW = xp.toFixed(0) + '%';
    if (refs.xpFill.style.width !== xpW) refs.xpFill.style.width = xpW;
    flag(refs.heroSel, 'sel', !!sel && sel.kind === 'hero');
    refs.heroSel.disabled = s.picking;
    if (deps.sprite && sig.heroKind !== hr.kind) sig.heroKind = deps.sprite(refs.heroCanvas, 'main', `h_${hr.kind}_0`) ? hr.kind : '';
    for (const [b, slot, cd, ic] of [[refs.shock, 'a1', hr.cd1, 'bolt'], [refs.fire, 'a2', hr.cd2, 'fire']] as const) {
      const lvl = hr.sk[slot], total = AB(s, slot).cd, def = hd[slot]!;
      const name = t(`skill.${hr.kind}.${slot}`);
      setText(b.querySelector('.an')!, name);
      attr(b, 'aria-label', `${name}: ${t(`skill.${hr.kind}.${slot}Desc`)}`);
      b.title = t(`skill.${hr.kind}.${slot}Desc`);
      setText(b.querySelector('.as')!, lvl < 1 ? '—' : cd > 0 ? Math.ceil(cd) + ' s' : (touchOnly ? '' : `F${slot === 'a1' ? 1 : 2}`));
      b.disabled = lvl < 1 || s.picking || !!s.over;
      flag(b, 'ready', lvl >= 1 && cd <= 0 && !s.picking);
      const w = lvl < 1 ? '0%' : (cd > 0 ? (1 - cd / total) * 100 : 100).toFixed(0) + '%';
      const bar = cdBar(b);
      if (bar.style.width !== w) bar.style.width = w;
      void def; void ic;
    }

    // wave preview + start button
    const n = s.wave + 1, running = s.phase === 'wave';
    const nextKind = running ? s.wave : n;
    const finished = !!over || nextKind > MAXW;
    flag(refs.next, 'live', running);
    if (finished) {
      setText(refs.nextLabel, t('wave.over'));
      setText(refs.nextTitle, '');
      setText(refs.nextCount, '');
      setText(refs.nextSub, '');
    } else {
      const w = waveOf(nextKind);
      const left = s.enemies.filter((e) => !e.dead).length + s.queue.length;
      setText(refs.nextLabel, running ? t('banner.wave', { n: s.wave }) : `${t('wave.next')} ${n}`);
      setText(refs.nextTitle, kindTitle(w.kind));
      setText(refs.nextCount, running ? `${left}×` : `${w.list.length}×`);
      setText(refs.nextSub, running
        ? t('wave.enemiesLeft', { n: left })
        : `${t('wave.count', { n: w.list.length })}${w.list.some((e) => e.fly) ? ' · ' + t('wave.fly') : ''}`);
      const key = w.kind + ':' + s.biomeKey;
      if (deps.sprite && sig.nextKind !== key) sig.nextKind = deps.sprite(refs.nextCanvas, 'biome', `c_${figOf(w.kind)}_0`) ? key : '';
    }
    renderWaves(nextKind, finished);
    const race = s.race;
    const iReady = s.mp && !race && s.ready === n;
    const cardWait = !!s.zaun?.cards;
    refs.go.disabled = running || !!over || s.picking || n > MAXW || iReady || cardWait;
    const goLabel = cardWait ? t('cards.wait') : !s.mp || race ? t('wave.go', { n: running ? s.wave : Math.min(n, MAXW) })
      : running ? t('wave.running', { n: s.wave })
      : n > MAXW ? t('wave.waitEnd')
      : iReady ? t('wave.waitEnemy')
      : t('wave.ready', { n });
    const left = !over && !running && !s.picking && n <= MAXW ? (s.mp ? session?.waveCountdown() : ctrl.waveCountdown()) ?? null : null;
    const goCount = left === null ? '' : t('wave.in', { n: left });
    setText(refs.goLabel, goLabel);
    setText(refs.goCount, goCount);
    flag(refs.go, 'timed', left !== null);
    attr(refs.go, 'aria-label', goCount ? `${goLabel}, ${goCount}` : goLabel);

    // tower pick; the number in the tooltip is the key that really picks it (ZAU-40)
    let shown = 0;
    const keyOf = buildList();
    const tip = (b: HTMLElement, name: string, k: string): void => {
      const i = keyOf.indexOf(k as TowerKind), v = i >= 0 && i < 9 ? `${name} (${i + 1})` : name;
      if (b.title !== v) b.title = v;
    };
    for (const k of TOWER_KINDS) {
      const b = refs.towerButtons[k], cost = buildCost(k, s), vis = canBuildKind(s, k);
      show(b, vis);
      tip(b, t(`tower.${k}` as 'tower.bogen'), k);
      const ord = String(barOrder(s).indexOf(k));
      if (b.style.order !== ord) b.style.order = ord;
      if (vis) shown++;
      setText(b.querySelector('.c')!.lastChild as Text as unknown as Element, String(cost));
      flag(b, 'poor', s.gold < cost);
      const on = ctrl.buildMode && s.build === k;
      flag(b, 'sel', on && !sel);
      attr(b, 'aria-pressed', String(on));
    }
    for (const k of ITEM_KINDS) {
      const b = refs.itemButtons[k], vis = itemOn(s, k), cost = buildCost(k);
      show(b, vis);
      tip(b, t(`item.${k}` as 'item.fackel'), k);
      if (vis) shown++;
      setText(b.querySelector('.c span')!, String(cost));
      flag(b, 'poor', s.gold < cost);
      const on = ctrl.buildMode && s.build === k;
      flag(b, 'sel', on && !sel);
      attr(b, 'aria-pressed', String(on));
    }
    flag(refs.picks, 'x5', shown === 5);
    flag(refs.picks, 'x6', shown === 6);
    flag(refs.picks, 'x7', shown === 7);
    flag(refs.picks, 'x8', shown >= 8);
    if (deps.sprite && sig.towers !== 'ok') {
      let ok = true;
      for (const k of TOWER_KINDS) { const cv = refs.towerButtons[k].querySelector('canvas'); if (cv) ok = deps.sprite(cv, 'main', `tw_${k}_0`) && ok; }
      for (const k of ITEM_KINDS) { const cv = refs.itemButtons[k].querySelector('canvas'); if (cv) ok = deps.sprite(cv, 'main', k === 'fackel' ? 'torch' : 'slam1') && ok; }
      sig.towers = ok ? 'ok' : '';
    }

    renderInfo();
    renderMp(mpOn ? mm : null);
    // last on purpose: starting or stopping the demo replaces the state and re-renders
    deps.attract?.sync(menuOpen && !session);
  }

  /* ---- start menu screens ---- */
  function renderMenu(): void {
    show(refs.menuHome, screen === 'home');
    show(refs.menuWait, screen === 'wait' && !!session);
    flag(refs.menu, 'lobbyon', screen === 'home');
    syncLobby();
    setText(refs.menuNote, noteErr);
    flag(refs.menuNote, 'err', !!noteErr);
    if (screen !== 'wait' || !session) return;
    const m = session.match;
    setText(refs.waitTitle, t(m.role === 'host' ? 'menu.yourCode' : 'menu.joinTitle'));
    setText(refs.codeShown, m.code);
    setText(refs.waitText, m.full ? t('menu.full') : t(m.role === 'host' ? 'menu.waitHost' : 'menu.waitGuest'));
    const hint = !m.started && Date.now() - waitSince > WAIT_HINT_MS ? '\n' + t('diag.timeout') : '';
    setText(refs.diag, diagText(m.diag()) + hint);
  }

  /* ---- multiplayer panels: opponent, creep shop ---- */
  function renderMp(m: MpSession['match'] | null): void {
    const s = ctrl.state;
    show(refs.opp, !!m);
    const canShop = !!m && !s.race && s.phase === 'build' && !s.over && !s.picking;
    show(refs.shop, canShop);
    show(refs.shopToggle, canShop);
    if (!canShop) shopOpen = false;
    flag(refs.shop, 'open', shopOpen);
    show(refs.shopScrim, shopOpen);
    attr(refs.shopToggle, 'aria-expanded', String(shopOpen));
    if (refs.root.classList.contains('mp') !== !!m) {
      refs.root.classList.toggle('mp', !!m);
      document.documentElement.classList.toggle('mp', !!m);
      // the stage size depends on the opponent strip; make the scaled canvas refit now
      later(() => { window.dispatchEvent(new Event('resize')); }, 0);
    }
    if (!m) return;
    const o = m.opp, gone = m.oppGoneMs;
    setText(refs.oppCode, t('opp.code', { code: m.code }));
    const paused = m.oppPausedMs;
    const st = gone !== null && !m.result ? t('opp.gone', { n: Math.max(0, Math.ceil((LEAVE_MS - gone) / 1000)) })
      : paused !== null && !m.result ? t('opp.paused', { n: Math.max(0, Math.ceil((STALL_MS - paused) / 1000)) })
      : !o ? t('opp.waiting')
      : o.lost ? t('opp.fell')
      : s.race && o.hero ? `${t('hud.wave')} ${o.wave ?? 0}/${MAXW}`
      : o.ph === 'wave' ? t('opp.fights', { n: o.wave ?? 0 })
      : (o.ready ?? 0) >= s.wave + 1 && s.phase === 'build' ? t('opp.ready', { n: s.wave + 1 })
      : !o.hero ? t('opp.picking')
      : t('opp.building');
    setText(refs.oppStatus, st);
    flag(refs.oppStatus, 'warn', (gone !== null || paused !== null) && !m.result);
    setText(refs.oppLives, o && typeof o.lives === 'number' ? String(o.lives) : '–');
    const hk = o?.hero && (HERO_KINDS as readonly string[]).includes(o.hero) ? (o.hero as HeroKind) : null;
    setText(refs.oppHero, hk ? t('opp.heroLv', { hero: t(`hero.${hk}`), n: o?.hl || 1 }) : t('opp.hero'));
    if (deps.sprite && hk && sig.oppHero !== hk) sig.oppHero = deps.sprite(refs.oppHeroCanvas, 'main', `h_${hk}_0`) ? hk : '';
    // what the opponent ordered for me (next wave): short list instead of a bare sum
    const ord = o?.order && o.order.w === s.wave + 1 ? o.order.c : {};
    const items = Object.keys(ord).filter((k) => (ord[k] | 0) > 0).map((k) => `${ord[k]}× ${kindName(k)}`);
    const total = Object.keys(ord).reduce((a, k) => a + (ord[k]! | 0), 0);
    setText(refs.oppSend, s.race ? t('race.banner') : s.phase === 'build' ? (total ? `${t('opp.bought', { n: total })}: ${items.join(', ')}` : t('opp.none')) : '');
    drawOppMap(o);

    // shop
    const w = s.wave + 1;
    setText(refs.shopSub, t('shop.sub', { n: w, inc: s.income || 0 }));
    const sprKey = s.biomeKey;
    let sprOk = true;
    for (const k of SEND_KINDS) {
      const b = refs.sendButtons[k], cost = shopPrice(s, k), have = shopHave(s, k), lim = shopLimit(k);
      setText(b.querySelector('.p')!, String(cost));
      setText(b.querySelector('.sl')!, `${have}/${lim}`);
      setText(b.querySelector('.sn')!, softHyphen(kindName(k)));
      flag(b, 'poor', s.gold < cost); flag(b, 'has', have > 0); flag(b, 'full', have >= lim);
      b.disabled = s.ready === w;
      const tip = t('shop.item', { name: kindName(k), cost, have, max: lim, inc: incomeGain(cost) });
      attr(b, 'aria-label', tip); attr(b, 'title', tip);
      if (deps.sprite && sig.shop !== sprKey) sprOk = deps.sprite(b.querySelector('canvas')!, 'biome', `c_${k}_0`) && sprOk;
    }
    if (deps.sprite && sig.shop !== sprKey) sig.shop = sprOk ? sprKey : '';
  }

  /** Mini map of the opponent's field (towers, creeps, as in the original) */
  function drawOppMap(o: MpSession['match']['opp']): void {
    const s = ctrl.state;
    const key = `${s.seed}|${o?.tw ?? ''}|${o?.en ?? ''}`;
    if (sig.oppMap === key) return;
    sig.oppMap = key;
    const c = refs.oppCanvas.getContext('2d');
    if (!c) return;
    const cw = refs.oppCanvas.width / 2, u = cw / W, G = s.biome.ground;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = `rgb(${G[0]},${G[1]},${G[2]})`; c.fillRect(0, 0, cw, u * H);
    c.fillStyle = 'rgba(0,0,0,.25)';
    for (const ob of s.obstList) c.fillRect(ob.x * u, ob.y * u, u, u);
    for (const tw of decTowers(o?.tw)) { c.fillStyle = TOWER_COLORS[tw.type] ?? '#ccc'; c.fillRect(tw.x * u + 0.5, tw.y * u + 0.5, u - 1, u - 1); }
    for (const e of decEnemies(o?.en)) {
      c.fillStyle = e.kind === 'b' ? '#ffd166' : e.kind === 'f' ? '#222' : '#d1453b';
      c.beginPath(); c.arc((e.x + 0.5) * u, (e.y + 0.5) * u, e.kind === 'b' ? 2.6 : 1.6, 0, Math.PI * 2); c.fill();
    }
  }

  // the cost label is a bare text node: keep it diffable
  for (const b of [...TOWER_KINDS.map((k) => refs.towerButtons[k]), ...ITEM_KINDS.map((k) => refs.itemButtons[k])]) {
    const c = b.querySelector('.c')!;
    const last = c.lastChild!;
    if (last.nodeType === 3) { const sp = document.createElement('span'); last.replaceWith(sp); sp.textContent = String(buildCost((b.dataset.t ?? b.dataset.i) as TowerKind)); }
  }

  paintToggles();
  subs.push(ctrl.onChange(render));
  // hand-over from puddlehold.com or another game's lobby: start solo, open a room or join one
  const ho = deps.skipMenu ? null : deps.handover;
  if (ho?.kind === 'solo') startSolo(ho.mode);
  else if (ho?.kind === 'create' && deps.createSession) beginMatch('host', newCode(), ho.pw, ho.title || roomTitle(), ho.mode === 'race' ? 'race' : 'duel');
  else if (ho?.kind === 'join') { const code = normalizeCode(ho.room); if (code) beginMatch('guest', code, ho.pw); }
  render();

  return {
    render,
    // also the target of the Android back button: an open legal overlay takes it first (one level per press)
    showMenu() { if (legal.back()) return; menuOpen = true; screen = 'home'; render(); },
    session: () => session,
    inMenu: () => menuOpen && !session,
    resume(snap) {
      const o = snap.opts;
      const opts: GameOptions = { seed: o.seed, biome: o.biome, hero: o.hero, variants: o.variants, daily: o.daily, zaun: o.zaun };
      menuOpen = false; screen = 'home';
      deps.attract?.sync(false);
      ctrl.newGame(opts);
      const ok = ctrl.run((s) => { const r = applySnapshot(s, snap); if (r) s.resume = { dur: snap.dur, kills: snap.kills }; return r; });
      if (!ok) { ctrl.newGame({ hero: null }); menuOpen = true; render(); return false; }
      // "again" starts the same kind of game with a new map, as from the menu
      cur = { ...opts, hero: null, ...(o.daily ? { hero: o.hero } : {}) };
      showMsg(t('msg.resumed', { n: snap.wave }), false);
      render();
      return true;
    },
    offerRecord(d) {
      if (!ctrl.state.over || refs.overlay.hidden) return;
      rec = { d, game: ctrl.state, msg: '', done: false, busy: false };
      render();
    },
    destroy() {
      dropSession(false);
      for (const f of subs) f();
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
  };
}

/** Long German compounds get one hyphenation point so shop tiles can wrap them in two lines instead of cutting. */
const SHY_STEMS = /^(Land|Schiff|Karawanen|Wein|Fisch|Säbel|Vogel|Kürbis|Wege|Pelz|Wüsten|Ernte|Hafen|Salz|Meeres|Zehnt)(?=.{4})/;
export function softHyphen(name: string): string {
  return name.length > 9 && !/[\s-]/.test(name) ? name.replace(SHY_STEMS, '$1\u00AD') : name;
}

/* ---- tiny DOM helpers for the info field ---- */
function h(tag: string, cls: string, text = '', kids: Node[] = []): HTMLElement {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  el.append(...kids);
  return el;
}
function head(text: string): HTMLElement {
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'ix'; x.dataset.act = 'close'; x.textContent = '×'; x.setAttribute('aria-label', t('info.close'));
  return h('div', 'ih', '', [h('span', 'h', text), x]);
}
function btn(act: string, label: string, disabled: boolean): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.act = act; b.textContent = label; b.disabled = disabled;
  return b;
}
function row(...kids: Node[]): HTMLElement { return h('div', 'row', '', kids); }
