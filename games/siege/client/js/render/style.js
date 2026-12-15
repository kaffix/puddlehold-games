// Visual style: HerpDerp v6 is the only one. The second style "Ultra HD" was deleted
// (2026-11-11, E-07); a choice of it saved in fs.style is dropped, so that browser gets
// HerpDerp like everyone else.
export const STYLES = ['herpderp'];
export const DEFAULT_STYLE = 'herpderp';

export function savedStyle(store = (() => { try { return globalThis.localStorage; } catch { return null; } })()) {
  let v = null;
  try { v = store && store.getItem('fs.style'); } catch { /* storage may be unavailable */ }
  if (v && !STYLES.includes(v)) { try { store.removeItem('fs.style'); } catch { /* ignore */ } }
  return STYLES.includes(v) ? v : DEFAULT_STYLE;
}

const id = savedStyle();
const base = { ground: 'tex', detail: 0.2, decor: 0.5, grain: false, shadows: false };
// Lazy: only `world` (ground, buildings, portraits) holds up the menu; the own hero comes
// first, the rest of the figures when the match starts (render/assets.js startPrefetch).
export const STYLE = { ...base, id, sheets: 'herpderp', fallback: null, skin: ['herpderp'], smooth: false, lazy: true };

// Interface skin: marks the document and brings its stylesheets, each scoping its rules
// under its style class so the base css stays untouched.
if (typeof document !== 'undefined' && STYLE.skin) {
  for (const skin of STYLE.skin) {
    document.documentElement.classList.add(`style-${skin}`);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `css/${skin}.css`;
    document.head.appendChild(link);
  }
}
