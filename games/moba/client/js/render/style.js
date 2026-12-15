// Visual style. HerpDerp (v5 sheets) is the only style (2026-10-18 and again
// 2026-10-22: no style menu, only these sprites are loaded); it is fixed for the page
// lifetime because sprite caches are baked once. `lazy`: only the world group holds up the menu,
// each figure group is fetched on demand (render/assets.js). Anything its sprite set lacks falls back to
// the procedural art (see scripts/check-sprites.js for the list of keys that still do).
export const STYLE = {
  id: 'herpderp', sheets: 'herpderp', fallback: null, ground: 'tex', detail: 0.2, decor: 0.5, grain: false, shadows: false, skin: 'herpderp', lazy: true,
};

// Interface skin: marks the document and brings its own stylesheet, which scopes every rule
// under the style class so the base css stays untouched.
if (typeof document !== 'undefined' && STYLE.skin) {
  document.documentElement.classList.add(`style-${STYLE.id}`);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `css/${STYLE.skin}.css`;
  document.head.appendChild(link);
}
