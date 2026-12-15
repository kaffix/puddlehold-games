// Minimal i18n: nested JSON dictionaries, {param} interpolation and {param|ns} to
// translate a param value through another namespace (e.g. {boss|creep} -> creep.<boss>).
const dicts = {};
let lang = 'de';

export async function loadLang(l) {
  if (!dicts[l]) {
    const res = await fetch(`i18n/${l}.json`);
    if (!res.ok) throw new Error(`i18n/${l}.json ${res.status}`);
    dicts[l] = await res.json();
  }
  lang = l;
  document.documentElement.lang = l;
  try { localStorage.setItem('ph.lang', l); } catch { /* storage may be unavailable */ }
}

export function savedLang() {
  try {
    // Shared with every Puddlehold game and puddlehold.com (HerpDerp v6); the old key is read once.
    const l = localStorage.getItem('ph.lang') || localStorage.getItem('survivor.lang');
    if (l === 'de' || l === 'en') return l;
  } catch { /* ignore */ }
  return (navigator.language || 'de').startsWith('de') ? 'de' : 'en';
}

export function currentLang() {
  return lang;
}

function lookup(key) {
  let o = dicts[lang];
  for (const part of key.split('.')) {
    if (o == null) return undefined;
    o = o[part];
  }
  return o;
}

export function t(key, params) {
  const v = lookup(key);
  // Objects with a name (e.g. relic.<key>) stand for that name, so {relic|relic} works.
  let s = typeof v === 'string' ? v : typeof v?.name === 'string' ? v.name : key;
  if (params) {
    s = s.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_, name, ns) => {
      const val = params[name];
      if (val === undefined || val === null) return '';
      return ns ? t(`${ns}.${val}`) : String(val);
    });
  }
  return s;
}

export function has(key) {
  return typeof lookup(key) === 'string';
}

export function applyDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-title]')) { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
}
