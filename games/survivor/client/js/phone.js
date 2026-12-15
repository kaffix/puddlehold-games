// Small helpers shared by the Puddlehold phone games (revision 11.11.2026). Styles in css/phone.css.
import { PIXEL_BUDGET } from './dpr.js';

// Canvas backing store (X-11): the device's full ratio, or a whole fraction of it once the canvas
// would pass the HerpDerp v6 budget (8.4 MP), so the browser scales it up evenly. level > 0 steps
// further down for devices that cannot keep up.
export function phoneDpr(real, w, h, level = 0) {
  let k = 1 + level;
  while (w * h * (real / k) ** 2 > PIXEL_BUDGET && real / (k + 1) >= 0.5) k++;
  return real / k;
}

// HerpDerp v6 zoom steps (X-10, 11.11.2026): from 2 device pixels per art pixel up only whole
// steps; below 2 also 1.5, so a small or dpr-2 phone does not drop to half size; below 1 the art
// is shrunk to fit. fit = device pixels per art pixel that would just fit.
export function snapZoom(fit) {
  if (fit >= 2) return Math.floor(fit);
  if (fit >= 1.5) return 1.5;
  if (fit >= 1) return 1;
  return fit;
}

// One hint for games that only work upright (X-09): shown on phones held sideways, never in a PC
// window. onChange(true) when it covers the game (pause there), onChange(false) when it is gone.
const ROTATE = { de: 'Bitte halte dein Handy hochkant.\nQuer ist dieses Spiel zu klein.', en: 'Please hold your phone upright.\nSideways this game is too small.' };
export function rotateHint({ lang = () => 'de', onChange = () => {} } = {}) {
  const mq = typeof matchMedia === 'function' ? matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)') : null;
  const el = document.createElement('div');
  el.className = 'pw-rotate';
  el.hidden = true;
  el.setAttribute('role', 'alert');
  const card = document.createElement('p');
  el.append(card);
  document.body.append(el);
  const refresh = () => {
    card.textContent = ROTATE[lang()] || ROTATE.en;
    const on = !!(mq && mq.matches);
    if (el.hidden !== on) return;
    el.hidden = !on;
    onChange(on);
  };
  mq?.addEventListener?.('change', refresh);
  refresh();
  return { refresh, get on() { return !el.hidden; } };
}

// Test hooks (window.__game) only on a local copy, never on puddlehold.com (X-20).
export const testHooks = () => {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname); } catch { return false; }
};

// Vibration (X-12): one switch for every game, kept in ph.audio as vib (default on). Games call
// buzz() instead of navigator.vibrate and hand `vibration` to the menu's sound tab.
const prefs = () => { try { return JSON.parse(localStorage.getItem('ph.audio') || '{}') || {}; } catch { return {}; } };
export const vibration = {
  can: () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  on: () => prefs().vib !== false,
  set: (on) => { try { localStorage.setItem('ph.audio', JSON.stringify({ ...prefs(), vib: !!on })); } catch { /* storage blocked */ } },
  toggle: () => vibration.set(!vibration.on()),
};
export function buzz(pattern) {
  if (!vibration.can() || !vibration.on()) return;
  try { navigator.vibrate(pattern); } catch { /* not allowed before a tap */ }
}

// Lists kept in the browser only (X-14): said under every such list until the Chronik knows the game.
export const DEVICE_ONLY = { de: 'nur auf diesem Gerät', en: 'on this device only' };
