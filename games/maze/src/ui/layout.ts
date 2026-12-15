// Static DOM scaffold for the HUD, menus and panels. No game logic, no game imports.
import { t, type TextKey } from './i18n';
// HerpDerp pixel icons (scripts/ui-icons.py), shown at whole multiples with pixelated scaling (ZAU-31)
import icBolt from './herpderp/icons/bolt.png';
import icCoin from './herpderp/icons/coin.png';
import icFire from './herpderp/icons/fire.png';
import icFlag from './herpderp/icons/flag.png';
import icHeart from './herpderp/icons/heart.png';
import icInfo from './herpderp/icons/info.png';
import icPlay from './herpderp/icons/play.png';
import icReset from './herpderp/icons/reset.png';
import icSpeed1 from './herpderp/icons/speed1.png';
import icSpeed2 from './herpderp/icons/speed2.png';
import icSpeed3 from './herpderp/icons/speed3.png';

export const HERO_KINDS = ['zauberer', 'ritter', 'amazone', 'koch'] as const;
/** Build bar order; a game shows only the kinds it allows (classic: the four towers, Zaunwacht: fence and unlocked guards) */
export const TOWER_KINDS = ['zaun', 'bogen', 'moench', 'netz', 'gift', 'lands', 'katapult'] as const;
/** Variant items in the build bar (shown only when their variant is on) */
export const ITEM_KINDS = ['fackel', 'stachel'] as const;
/** Seven shop tiers, same order as SENDS in logic/config.ts */
export const SEND_KINDS = ['bettler', 'raeuber', 'rabe', 'haendler', 'krieger', 'ritter', 'hauptmann'] as const;

export interface UIRefs {
  root: HTMLElement;
  lives: HTMLElement;
  gold: HTMLElement;
  wave: HTMLElement;
  /** Mount point for the game canvas (Phaser parent). */
  stage: HTMLElement;
  banner: HTMLElement;
  bannerTitle: HTMLElement;
  bannerText: HTMLElement;
  bio: HTMLElement;
  /** Area name + info icon in the icon bar: opens the legal overlay (works during a running game). */
  about: HTMLButtonElement;
  /** Legal overlay (imprint, privacy, licences), a fixed layer above the whole app. */
  legal: HTMLElement;
  legalBack: HTMLButtonElement;
  legalTitle: HTMLElement;
  legalBody: HTMLElement;
  speed: HTMLButtonElement;
  reset: HTMLButtonElement;
  tools: HTMLElement;
  menu: HTMLElement;
  /** Mount point of the Puddlehold lobby (start screen). */
  menuHome: HTMLElement;
  menuWait: HTMLElement;
  menuNote: HTMLElement;
  codeShown: HTMLElement;
  waitTitle: HTMLElement;
  waitText: HTMLElement;
  /** Connection diagnostics line (#diag), lives on the waiting screen. */
  diag: HTMLElement;
  pick: HTMLElement;
  /** Zaunwacht card picker after a wave: title, three card buttons (filled by wire.ts), redraw button */
  cards: HTMLElement;
  cardsTitle: HTMLElement;
  cardsGrid: HTMLElement;
  cardsReroll: HTMLButtonElement;
  /** Back from the hero pick to the menu (solo only; hidden in a duel) */
  pickBack: HTMLButtonElement;
  pickGrid: HTMLElement;
  heroButtons: Record<(typeof HERO_KINDS)[number], HTMLButtonElement>;
  overlay: HTMLElement;
  overlayTitle: HTMLElement;
  overlayText: HTMLElement;
  overlayButton: HTMLButtonElement;
  /** High score entry inside the end overlay (hidden unless a record arrived). */
  recordBox: HTMLFormElement;
  recordText: HTMLElement;
  recordRow: HTMLElement;
  recordInput: HTMLInputElement;
  recordButton: HTMLButtonElement;
  heroSel: HTMLButtonElement;
  heroCanvas: HTMLCanvasElement;
  heroName: HTMLElement;
  heroLevel: HTMLElement;
  heroPoints: HTMLElement;
  xpFill: HTMLElement;
  shock: HTMLButtonElement;
  fire: HTMLButtonElement;
  opp: HTMLElement;
  oppCanvas: HTMLCanvasElement;
  oppHeroCanvas: HTMLCanvasElement;
  oppCode: HTMLElement;
  oppHero: HTMLElement;
  oppLives: HTMLElement;
  oppStatus: HTMLElement;
  oppSend: HTMLElement;
  shop: HTMLElement;
  shopTitle: HTMLElement;
  /** Build-phase toggle next to #go (multiplayer only) and the drawer's close button / backdrop. */
  shopToggle: HTMLButtonElement;
  shopClose: HTMLButtonElement;
  shopScrim: HTMLElement;
  shopSub: HTMLElement;
  shopHint: HTMLElement;
  sendButtons: Record<(typeof SEND_KINDS)[number], HTMLButtonElement>;
  next: HTMLElement;
  nextCanvas: HTMLCanvasElement;
  nextLabel: HTMLElement;
  nextTitle: HTMLElement;
  /** Enemy count badge next to the enemy name (always visible; the long sub line only on tall phones). */
  nextCount: HTMLElement;
  nextSub: HTMLElement;
  msg: HTMLElement;
  go: HTMLButtonElement;
  build: HTMLElement;
  towerButtons: Record<(typeof TOWER_KINDS)[number], HTMLButtonElement>;
  itemButtons: Record<(typeof ITEM_KINDS)[number], HTMLButtonElement>;
  picks: HTMLElement;
  /** Selection sheet (tower / hero), hidden while nothing is selected. */
  info: HTMLElement;
  /** Idle hint line at the bottom (shown only if there is room). */
  hint: HTMLElement;
  goLabel: HTMLElement;
  goCount: HTMLElement;
  /** Upcoming waves list (desktop layout only, hidden by CSS on phones). */
  waves: HTMLElement;
  wavesTitle: HTMLElement;
  waveRows: Array<{ row: HTMLElement; canvas: HTMLCanvasElement; name: HTMLElement; count: HTMLElement }>;
}

/** Rows in the desktop wave preview */
export const WAVE_ROWS = 5;

type Attrs = Record<string, string>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const span = (cls: string, text = '', extra: Attrs = {}) => h('span', { class: cls, ...extra }, text ? [text] : []);

/** Pixel icon; decorative, the button or chip carries the label */
function icon(src: string, cls = 'pxi'): HTMLImageElement {
  const im = document.createElement('img');
  im.src = src; im.alt = ''; im.className = cls; im.draggable = false;
  im.setAttribute('aria-hidden', 'true');
  return im;
}

const SPEED_ICONS = [icSpeed1, icSpeed2, icSpeed3];
/** Speed icon: one, two or three chevrons for speed 1, 2, 3. */
export function speedIcon(n: number): string { return SPEED_ICONS[Math.max(1, Math.min(3, Math.round(n))) - 1]!; }
/** Swaps the chevrons of the speed button. */
export function paintSpeed(btn: HTMLElement, n: number): void {
  const im = btn.querySelector('img');
  if (im) im.src = speedIcon(n);
  btn.dataset.speed = String(n);
}

const ICON = { speed: icSpeed1, info: icInfo, reset: icReset, play: icPlay, bolt: icBolt, fire: icFire };

const hudChip = (title: string, id: string, value: string, src: string): HTMLElement =>
  h('div', { class: id === 'wave' ? 'st wv' : 'st', title }, [icon(src, 'ic'), h('b', { id }, [value])]);

export function buildLayout(root: HTMLElement): UIRefs {
  root.replaceChildren();

  // Header with values
  const header = h('header', { class: 'hud' }, [
    h('h1', {}, [t('app.title')]),
    h('div', { class: 'chips' }, [
      hudChip(
        t('hud.lives'), 'lives', '20',
        icHeart,
      ),
      hudChip(
        t('hud.gold'), 'gold', '50',
        icCoin,
      ),
      hudChip(
        t('hud.wave'), 'wave', '0/30',
        icFlag,
      ),
    ]),
  ]);

  // Board: stage + tools + overlays
  const stage = h('div', { id: 'stage', 'aria-label': t('board') });
  const banner = h('div', { class: 'banner', id: 'banner', hidden: '' }, [h('b', { id: 'bnT' }), h('span', { id: 'bnS' })]);

  const iconBtn = (id: string, label: TextKey, src: string) => {
    const b = h('button', { class: 'ib', id, type: 'button', 'aria-label': t(label), title: t(label) }, [icon(src)]);
    return b;
  };
  const speed = iconBtn('speed', 'tools.speed', ICON.speed);
  speed.setAttribute('aria-label', t('tools.speed', { n: 1 }));
  speed.title = t('tools.speed', { n: 1 });
  speed.dataset.speed = '1';
  const reset = iconBtn('reset', 'tools.reset', ICON.reset);
  const bio = span('bio', '', { id: 'bio' });
  const about = h('button', { class: 'about', id: 'about', type: 'button', 'aria-label': t('legal.menu'), title: t('legal.menu') }, [bio, icon(ICON.info)]);
  const tools = h('div', { class: 'tools' }, [about, speed, reset]);

  // Start menu: the shared Puddlehold lobby (mounted by wire.ts) and the waiting screen of a 1v1 match.
  // The Android app has no hub, so its lobby hides the link back to puddlehold.com (style.css).
  const menuHome = h('div', { class: 'mscreen', id: 'menuHome' });
  const codeShown = h('div', { class: 'bigcode', id: 'codeShown' });
  const waitText = h('div', { class: 'wait', id: 'waitText' });
  const diag = h('div', { class: 'diag', id: 'diag' }, [t('diag.connecting')]);
  const waitTitle = h('h2', {}, [t('menu.yourCode')]);
  const menuWait = h('div', { class: 'mscreen', id: 'menuWait', hidden: '' }, [
    waitTitle,
    codeShown, waitText, diag,
    h('button', { class: 'mlink', 'data-m': 'leave', type: 'button' }, [t('menu.cancel')]),
  ]);
  const menuNote = h('div', { id: 'menuNote', role: 'status' });
  const menu = h('div', { class: import.meta.env.MODE === 'app' ? 'menu native' : 'menu', id: 'menu', role: 'dialog', 'aria-label': t('menu.home') }, [
    h('div', { id: 'menuBody' }, [menuHome, menuWait]),
    menuNote,
  ]);

  // Hero pick
  const heroButtons = {} as UIRefs['heroButtons'];
  const pickGrid = h('div', { class: 'pg', id: 'pickGrid' });
  for (const k of HERO_KINDS) {
    const b = h('button', { class: 'hc', 'data-h': k, type: 'button', 'aria-label': t(`hero.${k}`) }, [
      h('canvas', { width: '160', height: '160', 'aria-hidden': 'true' }),
      h('b', {}, [t(`hero.${k}`)]),
      span('y', t(`hero.${k}.style`)),
      span('z', `${t(`skill.${k}.a1`)} · ${t(`skill.${k}.a2`)}`),
    ]);
    heroButtons[k] = b;
    pickGrid.append(b);
  }
  // back sits bottom left like in the shared lobby; a hero tap starts the game, so there is no main button
  const pickBack = h('button', { class: 'pickback', id: 'pickBack', type: 'button' }, [t('pick.back')]);
  const pick = h('div', { class: 'pick', id: 'pick', hidden: '' }, [h('h2', {}, [t('pick.title')]), pickGrid, h('div', { class: 'pickact' }, [pickBack])]);

  const cardsTitle = h('h2', { id: 'cardsT' });
  const cardsGrid = h('div', { class: 'kg', id: 'cardsGrid' });
  const cardsReroll = h('button', { class: 'mlink', id: 'cardsRe', type: 'button' }, [t('cards.reroll', { n: 1 })]);
  const cards = h('div', { class: 'pick cards', id: 'cards', role: 'dialog', 'aria-labelledby': 'cardsT', hidden: '' }, [cardsTitle, cardsGrid, cardsReroll]);

  const msg = h('div', { class: 'msg', id: 'msg', role: 'status', 'aria-live': 'polite' });

  // Result overlay
  const overlayTitle = h('h2', { id: 'ovTitle' });
  const overlayText = h('p', { id: 'ovText' });
  const overlayButton = h('button', { class: 'primary', id: 'ovBtn', type: 'button' }, [t('end.again')]);
  const recordText = h('p', { id: 'hsText', role: 'status' });
  const recordInput = h('input', { id: 'hsName', type: 'text', maxlength: '10', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': t('hs.name'), placeholder: t('hs.name') });
  const recordButton = h('button', { type: 'submit', id: 'hsBtn' }, [t('hs.enter')]);
  const recordRow = h('div', { class: 'hsrow' }, [recordInput, recordButton]);
  const recordBox = h('form', { class: 'hs', id: 'hs', hidden: '', novalidate: '' }, [recordText, recordRow]);
  const overlay = h('div', { class: 'overlay', id: 'overlay', hidden: '', role: 'alertdialog' }, [overlayTitle, overlayText, recordBox, overlayButton]);

  const wrap = h('div', { class: 'boardwrap', id: 'wrap' }, [stage, banner, msg, tools, menu, pick, cards, overlay]);

  // Hero bar
  const heroCanvas = h('canvas', { id: 'heroCv', width: '112', height: '112', 'aria-hidden': 'true' });
  const heroName = span('n', t('hero.name'), { id: 'hName' });
  const heroLevel = span('c', t('hero.level', { n: 1 }), { id: 'hLvl' });
  const heroPoints = span('chip', '+1', { id: 'hSp', hidden: '' });
  const xpFill = h('i', { id: 'xpFill' });
  const heroSel = h('button', { class: 'hb', id: 'heroSel', type: 'button', 'aria-label': t('hero.select') }, [
    heroCanvas, h('span', { class: 't' }, [heroName, h('span', { class: 'lc' }, [heroLevel, heroPoints])]),
    h('span', { class: 'xp' }, [xpFill]),
  ]);
  // Default labels (first hero); the game overwrites them per hero.
  const shock = h('button', { class: 'ab', id: 'shock', type: 'button', 'aria-label': t('skill.zauberer.a1') }, [icon(ICON.bolt), span('an', t('skill.zauberer.a1')), span('as')]);
  const fire = h('button', { class: 'ab', id: 'fire', type: 'button', 'aria-label': t('skill.zauberer.a2') }, [icon(ICON.fire), span('an', t('skill.zauberer.a2')), span('as')]);
  const herobar = h('div', { class: 'herobar' }, [heroSel, shock, fire]);

  // Opponent panel (multiplayer only)
  const oppCanvas = h('canvas', { class: 'mm', id: 'oppCv', width: '132', height: '180', 'aria-hidden': 'true' });
  const oppHeroCanvas = h('canvas', { id: 'oppHeroCv', width: '80', height: '80', 'aria-hidden': 'true' });
  const oppCode = span('', '', { id: 'oppCode' });
  const oppHero = span('', t('opp.hero'), { id: 'oppHero' });
  const oppLives = span('', '20', { id: 'oppLives' });
  const oppStatus = span('os', '', { id: 'oppSt' });
  const oppSend = span('oz', '', { id: 'oppSend' });
  // One slim row above the board: hero icon, name, lives, status, code, one-line order
  const opp = h('div', { class: 'opp', id: 'opp', hidden: '' }, [
    oppCanvas,
    oppHeroCanvas,
    h('div', { class: 'od' }, [
      h('span', { class: 'oh' }, [oppHero, h('span', { class: 'ol' }, ['♥ ', oppLives]), oppStatus]),
      oppSend,
    ]),
    h('span', { class: 'ok', 'aria-label': t('opp.title') }, [oppCode]),
  ]);

  // Creep shop (multiplayer only)
  const shopTitle = h('b', {}, [t('shop.title')]);
  const shopSub = h('span', {}, [t('shop.sub', { n: 1, inc: 0 })]);
  const sendButtons = {} as UIRefs['sendButtons'];
  const shg = h('div', { class: 'shg' });
  for (const k of SEND_KINDS) {
    const b = h('button', { class: 'sb', 'data-s': k, type: 'button', 'aria-label': t(`creep.${k}`) }, [
      h('canvas', { width: '112', height: '112', 'data-k': k, 'aria-hidden': 'true' }),
      span('sn', t(`creep.${k}`)),
      h('span', { class: 'sc' }, [h('i'), span('p', '0')]),
      span('sl', '0'),
    ]);
    sendButtons[k] = b;
    shg.append(b);
  }
  const shopHint = span('shint', t('shop.hint'));
  const shopClose = h('button', { class: 'shx', id: 'shopClose', type: 'button' }, [t('shop.close')]);
  const shop = h('section', { class: 'shop', id: 'shop', hidden: '', 'aria-label': t('shop.title') }, [
    h('div', { class: 'shh' }, [h('div', { class: 'sht' }, [shopTitle, shopSub]), shopClose]), shg, shopHint,
  ]);
  const shopScrim = h('div', { class: 'shscrim', id: 'shopScrim', hidden: '' });
  const shopToggle = h('button', {
    class: 'shopbtn', id: 'shopBtn', type: 'button', hidden: '', 'aria-expanded': 'false', 'aria-controls': 'shop',
  }, [t('shop.open')]);

  // Wave preview
  const nextCanvas = h('canvas', { id: 'nextCv', width: '120', height: '120', 'aria-hidden': 'true' });
  const nextLabel = span('k', t('wave.next'), { id: 'nextK' });
  const nextTitle = span('nm', '', { id: 'nextT' });
  const nextCount = span('cn', '', { id: 'nextN' });
  const nextSub = span('s', '', { id: 'nextS' });
  const goLabel = span('gl', t('wave.go', { n: 1 }));
  const goCount = span('gc', '');
  const go = h('button', { class: 'primary', id: 'go', type: 'button' }, [icon(ICON.play), h('span', { class: 'gt' }, [goLabel, goCount])]);
  const next = h('div', { class: 'next', id: 'next' }, [nextCanvas, h('div', { class: 'nt', role: 'status' }, [nextLabel, h('div', { class: 'nl' }, [nextTitle, nextCount]), nextSub]), shopToggle, go]);

  // Tower selection + info
  const towerButtons = {} as UIRefs['towerButtons'];
  const build = h('span', { id: 'build' });
  TOWER_KINDS.forEach((k, i) => {
    const b = h('button', { class: 'pk tbtn', 'data-t': k, type: 'button', title: `${t(`tower.${k}`)} (${i + 1})`, 'aria-label': `${t(`tower.${k}`)}: ${t(`tower.${k}Desc`)}` }, [
      h('canvas', { width: '96', height: '96', 'data-k': k, 'aria-hidden': 'true' }),
      span('n', t(`tower.${k}Short`)),
      h('span', { class: 'c' }, [h('i'), '0']),
    ]);
    towerButtons[k] = b;
    build.append(b);
  });
  const itemButtons = {} as UIRefs['itemButtons'];
  ITEM_KINDS.forEach((k, i) => {
    const b = h('button', { class: 'pk tbtn item', 'data-i': k, type: 'button', hidden: '', title: `${t(`item.${k}`)} (${TOWER_KINDS.length + i + 1})`, 'aria-label': `${t(`item.${k}`)}: ${t(`item.${k}Desc`)}` }, [
      h('canvas', { width: '96', height: '96', 'data-k': k, 'aria-hidden': 'true' }),
      span('n', t(`item.${k}Short`)),
      h('span', { class: 'c' }, [h('i'), '0']),
    ]);
    itemButtons[k] = b;
    build.append(b);
  });
  const picks = h('section', { class: 'picks', 'aria-label': t('picks') }, [build]);
  const info = h('section', { class: 'info', id: 'info', 'aria-live': 'polite', hidden: '' });
  const hint = span('hint', t('info.build'), { id: 'hint' });
  // Desktop only: preview of the next waves (the phone layout has no room, CSS hides it)
  const wavesTitle = h('div', { class: 'wt' }, [t('wave.upcoming')]);
  const waveRows = Array.from({ length: WAVE_ROWS }, () => {
    const canvas = h('canvas', { width: '96', height: '96', 'aria-hidden': 'true' });
    const name = span('wn'), count = span('wc');
    return { row: h('div', { class: 'wr' }, [canvas, name, count]), canvas, name, count };
  });
  const waves = h('section', { class: 'waves', 'aria-label': t('wave.upcoming') }, [wavesTitle, ...waveRows.map((r) => r.row)]);

  // Order: board (+ selection sheet over the rows below it), tower pick, hero bar, wave row at the thumb.
  // Portrait phones: the icon bar moves into the header row (frees a whole row for the board); landscape keeps it under the board
  const portrait = typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;
  const placeTools = () => {
    if (portrait?.matches) { if (tools.parentElement !== header) header.append(tools); }
    else if (tools.parentElement !== wrap) wrap.insertBefore(tools, menu);
  };
  placeTools();
  portrait?.addEventListener('change', placeTools);

  const zone = h('div', { class: 'zone' }, [wrap, info]);
  root.append(h('main', { class: 'app' }, [header, opp, zone, picks, herobar, next, hint, waves, shopScrim, shop]));

  // Legal overlay: content is filled by ui/legalView.ts
  const legalBack = h('button', { class: 'lg-back', id: 'legalBack', type: 'button' }, [t('legal.back')]);
  const legalTitle = h('h2', { id: 'legalTitle' }, [t('legal.menu')]);
  const legalBody = h('div', { class: 'lg-body', id: 'legalBody', tabindex: '-1' });
  const legal = h('div', { class: 'legal', id: 'legal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'legalTitle', hidden: '' }, [
    h('div', { class: 'lg-in' }, [h('div', { class: 'lg-bar' }, [legalBack, legalTitle]), legalBody]),
  ]);
  root.append(legal);
  // landscape phones get a small board (ZAU-37): a tap-to-close hint; CSS shows it only there
  const turn = h('button', { class: 'turn', id: 'turn', type: 'button' }, [t('hint.portrait')]);
  turn.addEventListener('click', () => { turn.remove(); });
  root.append(turn);

  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel) as T;
  return {
    root, lives: q('#lives'), gold: q('#gold'), wave: q('#wave'), stage, banner,
    bannerTitle: q('#bnT'), bannerText: q('#bnS'), bio, about, legal, legalBack, legalTitle, legalBody, speed, reset, tools,
    menu, menuHome, menuWait, menuNote, codeShown, waitTitle, waitText, diag,
    pick, pickGrid, pickBack, heroButtons, cards, cardsTitle, cardsGrid, cardsReroll, overlay, overlayTitle, overlayText, overlayButton, recordBox, recordText, recordRow, recordInput, recordButton,
    heroSel, heroCanvas, heroName, heroLevel, heroPoints, xpFill, shock, fire,
    opp, oppCanvas, oppHeroCanvas, oppCode, oppHero, oppLives, oppStatus, oppSend,
    shop, shopTitle, shopToggle, shopClose, shopScrim, shopSub, shopHint, sendButtons,
    next, nextCanvas, nextLabel, nextTitle, nextCount, nextSub, msg, go, build, towerButtons, itemButtons, picks, info, hint, goLabel, goCount, waves, wavesTitle, waveRows,
  };
}
