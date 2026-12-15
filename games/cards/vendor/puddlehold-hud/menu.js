// Puddlehold game menu (draft B, 05.11.2026): the same ESC / pause menu in every game.
// Tabs "Spiel" (state of the match, Weiter, Verlassen), "Ton" (volume, mute, language) and
// "Steuerung" (keys, or touch gestures on phones). Plus the system buttons that sit top right in
// every HUD (chat, music, sound, menu). Plain ES module, no dependencies.
// Source of truth: ledestru.github.io/hud/; games keep a copy (see README.md).
//
// The module never pauses anything and binds no keys: the game decides what ESC closes first and
// whether its simulation stops (solo yes, group no), and calls menu.toggle().

export const HUD_VERSION = 2;

// How long an in-game message stays (15.11.2026: boss lines vanished before they could be
// read). A moment to look over plus about 13 letters a second while playing, capped at 12 s, never
// below the game's own minimum. Every game sizes its banners and feed lines with this.
export function readSeconds(text, min = 0) {
  const n = String(text ?? '').length;
  return Math.max(min, Math.min(12, 2 + n / 13));
}

// Play counter (19.11.2026: puddlehold.com lists the most played games first). Once per page
// load, after 30 s in the foreground, the tab tells the Chronik worker which game it is: only the
// game, taken from the address folder (/hops/ = 'hops'). No id, nothing stored in the browser; the
// worker keeps one count per game and day. Only on puddlehold.com, so local tests count nothing.
const PLAY_URL = 'https://puddlehold-chronik.puddlehold.workers.dev/v1/play';
const PLAY_AFTER_S = 30;
let playCounted = false;
function countPlay() {
  if (playCounted || typeof location === 'undefined' || typeof fetch !== 'function') return;
  playCounted = true;
  if (!/^(www\.)?puddlehold\.com$/.test(location.hostname)) return;
  const m = /^\/([a-z]{2,12})\//.exec(location.pathname);
  if (!m) return;
  let seen = 0;
  const t = setInterval(() => {
    if (document.hidden || ++seen < PLAY_AFTER_S) return;
    clearInterval(t);
    fetch(PLAY_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game: m[1] }), keepalive: true }).catch(() => {});
  }, 1000);
}

// Offline copy (20.11.2026): "Für offline speichern" in the Spiel tab stores the game on the
// device through the site's service worker (/sw.js, scope /). It then starts without a network;
// results and the play counter wait in the worker's outbox until the device is online again.
// The worker is registered from here on puddlehold.com only (localStorage 'ph.offline.test' = '1'
// allows it on a local copy). The row shows only for games listed in /offline/index.json.
const off = { init: false, id: null, st: null, sizes: null, armed: false, timer: 0, views: new Set() };
const swPost = (msg) => navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage(msg)).catch(() => {});
function offlineInit() {
  if (off.init) return;
  off.init = true;
  try {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker || typeof location === 'undefined') return;
    let test = false;
    try { test = localStorage.getItem('ph.offline.test') === '1'; } catch { /* storage blocked */ }
    if (!/^(www\.)?puddlehold\.com$/.test(location.hostname) && !test) return;
    const m = /^\/([a-z]{2,12})\//.exec(location.pathname);
    if (!m) return;
    off.id = m[1];
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.t === 'status') off.st = d;
      else if (d.t === 'sizes') off.sizes = d.games || null;
      else return;
      for (const v of off.views) v();
    });
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    swPost({ t: 'hello', online: navigator.onLine });
    swPost({ t: 'sizes' });
    const again = () => { swPost({ t: 'hello', online: navigator.onLine }); for (const v of off.views) v(); };
    addEventListener('online', again);
    addEventListener('offline', again);
  } catch { /* no offline copy in this browser */ }
}
const mb = (n) => `${Math.max(1, Math.round(n / 1048576))} MB`;

const ARM_MS = 3000;
// Two plain links, so the privacy policy is one tap away and not hidden behind the imprint.
const IMPRINT_HREF = 'https://puddlehold.com/impressum.html';
const PRIVACY_HREF = 'https://puddlehold.com/datenschutz.html';
const HOME_HREF = 'https://puddlehold.com/';
// Key hints shown when a game passes no `hints` option (the keys most games use).
const DEFAULT_HINTS = { mute: 'M', music: 'N', chat: 'Enter', menu: 'Esc' };

const TX = {
  de: {
    pause: 'Pause', menu: 'Menü', runsOn: 'Das Spiel läuft weiter', game: 'Spiel', sound: 'Ton', keys: 'Steuerung',
    resume: 'Weiter', sure: 'Wirklich? Nochmal tippen', master: 'Gesamt', music: 'Musik', sfx: 'Effekte',
    muteOff: 'Ton aus', muteOn: 'Ton an', vibrate: 'Vibration', vibOn: 'an', vibOff: 'aus', lang: 'Sprache', noKeys: 'Keine Tasten hinterlegt.',
    chat: 'Chat', musicBtn: 'Musik', soundBtn: 'Ton', menuBtn: 'Menü', allGames: 'Alle Spiele',
    touch: [['Daumen', 'Steuern'], ['Tippen', 'Ziel, Knopf'], ['☰', 'Menü']], legal: 'Rechtliches', imprint: 'Impressum', privacy: 'Datenschutz',
    offSave: 'Für offline speichern', offSaving: 'Speichert … {p} %', offSaved: 'Offline gespeichert', offSure: 'Offline-Kopie löschen? Nochmal tippen',
    offHint: 'Dann läuft das Spiel auch ohne Netz.', offHintSaved: 'Läuft ohne Netz. Neue Versionen kommen mit dem nächsten Netz.',
    offNow: 'Kein Netz: Mehrspieler und Bestenlisten gehen erst wieder mit Netz.', offQueued: '{n} Ergebnis(se) warten aufs Netz.',
    offFail: 'Speichern ging nicht. Mit Netz nochmal tippen.', offFull: 'Zu wenig Platz auf dem Gerät.',
  },
  en: {
    pause: 'Paused', menu: 'Menu', runsOn: 'The game keeps running', game: 'Game', sound: 'Sound', keys: 'Controls',
    resume: 'Resume', sure: 'Sure? Tap again', master: 'Master', music: 'Music', sfx: 'Effects',
    muteOff: 'Sound off', muteOn: 'Sound on', vibrate: 'Vibration', vibOn: 'on', vibOff: 'off', lang: 'Language', noKeys: 'No keys listed.',
    chat: 'Chat', musicBtn: 'Music', soundBtn: 'Sound', menuBtn: 'Menu', allGames: 'All games',
    touch: [['Thumb', 'Steer'], ['Tap', 'Target, button'], ['☰', 'Menu']], legal: 'Legal', imprint: 'Imprint', privacy: 'Privacy',
    offSave: 'Save for offline play', offSaving: 'Saving … {p} %', offSaved: 'Saved for offline play', offSure: 'Delete offline copy? Tap again',
    offHint: 'The game then runs without a network too.', offHintSaved: 'Runs without a network. New versions arrive with the next connection.',
    offNow: 'No network: multiplayer and high score lists return with the network.', offQueued: '{n} result(s) waiting for the network.',
    offFail: 'Saving failed. Tap again with a network.', offFull: 'Not enough space on this device.',
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = (f, ...a) => (typeof f === 'function' ? f(...a) : f);
const tx = (lang) => TX[lang] || TX.de;
const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
// "Ton aus" + 'M' -> "Ton aus (M)"; no key (or a touch screen) -> plain label.
const hintOf = (hints, k) => (isTouch() ? null : hints && k in hints ? hints[k] : DEFAULT_HINTS[k]);
const withKey = (label, key) => (key ? `${label} (${key})` : label);
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Mounts the menu into `host` (any element; the menu covers the viewport with position:fixed).
 * opts:
 *   lang()            -> 'de' | 'en'
 *   setLang(l)        optional; shows DE/EN in the Ton tab
 *   group()           -> true in a room with other players: title "Menü" + "Das Spiel läuft weiter"
 *   title()           optional, overrides the game name in the subtitle line
 *   subtitle()        -> short line under the title, e.g. "Nacht 3 · Hexe, Stufe 14"
 *   stats()           -> up to 4 [label, value] pairs shown in the Spiel tab
 *   audio             optional { master, music, sfx: { get() -> 0..1, set(v) } (each optional),
 *                                muted() -> bool, toggleMute(),
 *                                vibrate: { can() -> bool, on() -> bool, toggle() } }
 *                     vibrate is optional: only when it is given and can() is true the Ton tab shows a toggle
 *                     "Vibration: an/aus"; without it, or when can() is false or throws, there is no row.
 *   keys()            -> [[key, what], ...] for keyboard players
 *   touch()           optional -> the same for touch screens (default: generic gestures)
 *   leave()           -> { label, hint } for the red button, e.g. { label: 'Aufgeben', hint: 'Die Nacht endet als Niederlage.' }
 *   onLeave()         called after the second tap on the red button (menu is already closed)
 *   legal             optional: the links "Impressum" and "Datenschutz" at the bottom of the Spiel tab, always shown by default
 *                     (each opens on puddlehold.com in a new tab). { href } shows one link to that target instead,
 *                     { onClick } opens an in-game view instead (app WebView), false hides it.
 *   onOpen(), onClose()  the game pauses / resumes its simulation here (destroy() of an open menu calls onClose too)
 *   hints             optional { mute, music, chat, menu }: the key label shown in brackets after the button / tooltip
 *                     texts ("Ton aus (M)"), a string, or null for no hint. Keys left out keep the default
 *                     (M, N, Enter, Esc); omitting the option keeps today's hints. Touch screens never show hints.
 *   scores            ignored: the high score lists stay an easter egg on the home page, the menu has no link
 *   allGames          optional, true adds a fixed "Alle Spiele" link to puddlehold.com (same tab; for games that
 *                     run on phones and have no other way home)
 * Esc: while the menu is open it closes itself on Esc (also with a slider or button focused) and stops the event.
 * Returns { open, close, toggle, isOpen, refresh, el, destroy }.
 */
export function mountMenu(host, opts = {}) {
  countPlay();
  offlineInit();
  const root = document.createElement('div');
  root.className = 'phm-menu';
  root.hidden = true;
  host.appendChild(root);
  let tab = 'game';
  let armed = false;
  let armTimer = 0;
  let prevFocus = null;

  const L = () => call(opts.lang) || 'de';
  const view = () => { if (tab === 'game') render(); };
  off.views.add(view);

  function slider(key, label, a) {
    if (!a || typeof a.get !== 'function') return '';
    const v = Math.round((Number(a.get()) || 0) * 100);
    return `<label for="phm-${key}">${esc(label)}</label><input id="phm-${key}" type="range" min="0" max="100" step="5" value="${v}" data-vol="${key}"><output data-out="${key}">${v}</output>`;
  }

  // Optional vibration toggle: only when the game passes audio.vibrate and can() says the device can vibrate.
  function vibrateRow(t) {
    const v = opts.audio?.vibrate;
    try {
      if (!v || typeof v.toggle !== 'function' || !call(v.can)) return '';
      return `<button class="phm-btn phm-quiet" type="button" data-act="vibrate" aria-pressed="${!!call(v.on)}">${t.vibrate}: ${call(v.on) ? t.vibOn : t.vibOff}</button>`;
    } catch { return ''; }
  }

  function body(t) {
    if (tab === 'sound') {
      const a = opts.audio || {};
      const sl = slider('master', t.master, a.master) + slider('music', t.music, a.music) + slider('sfx', t.sfx, a.sfx);
      const mute = typeof a.toggleMute === 'function' ? `<button class="phm-btn phm-quiet" type="button" data-act="mute">${withKey(call(a.muted) ? t.muteOn : t.muteOff, hintOf(opts.hints, 'mute'))}</button>` : '<span></span>';
      const vib = vibrateRow(t);
      const lang = typeof opts.setLang === 'function'
        ? `<div class="phm-lang"><span>${t.lang}</span>${['de', 'en'].map((l) => `<button type="button" data-lang="${l}" class="${L() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</div>` : '';
      return `${sl ? `<div class="phm-sliders">${sl}</div>` : ''}<div class="phm-optrow">${mute}${vib}${lang}</div>`;
    }
    if (tab === 'keys') {
      const list = (isTouch() ? call(opts.touch) || t.touch : call(opts.keys)) || [];
      if (!list.length) return `<p class="phm-hint">${t.noKeys}</p>`;
      return `<div class="phm-keys">${list.map(([k, d]) => `<div class="phm-key"><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}</div>`;
    }
    const stats = (call(opts.stats) || []).slice(0, 4);
    const lv = call(opts.leave) || {};
    return `${stats.length ? `<div class="phm-stats" style="--n:${stats.length}">${stats.map(([k, v]) => `<div class="phm-stat"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
      <div class="phm-actions">
        <button class="phm-btn phm-big" type="button" data-act="resume">${t.resume}</button>
        ${lv.label ? `<button class="phm-btn phm-danger${armed ? ' armed' : ''}" type="button" data-act="leave">${armed ? t.sure : esc(lv.label)}</button>
        ${lv.hint ? `<p class="phm-hint">${esc(lv.hint)}</p>` : ''}` : ''}
      </div>${offlineRow(t)}`;
  }

  // "Für offline speichern" / progress / "Offline gespeichert" (a second tap within 3 s deletes the copy).
  function offlineRow(t) {
    const size = off.id && off.sizes?.[off.id]?.bytes;
    if (!size) return '';
    const st = off.st || {};
    const saved = !!st.games?.[off.id];
    const busy = st.busy && st.busy.id === off.id && !st.busy.update ? st.busy : null;
    let label;
    if (busy) label = t.offSaving.replace('{p}', String(busy.total ? Math.floor((busy.done / busy.total) * 100) : 0));
    else if (saved) label = off.armed ? t.offSure : t.offSaved;
    else label = `${t.offSave} · ${mb(size)}`;
    const err = st.error?.id === off.id && !saved ? (st.error.code === 'space' ? t.offFull : t.offFail) : '';
    const hint = !navigator.onLine ? t.offNow : err || (saved ? t.offHintSaved : t.offHint);
    const queued = st.queued ? ` ${t.offQueued.replace('{n}', st.queued)}` : '';
    return `<div class="phm-offline"><button class="phm-btn phm-quiet${off.armed ? ' armed' : ''}" type="button" data-act="offline"${busy ? ' disabled' : ''} aria-pressed="${saved}">${esc(label)}</button>
      <p class="phm-hint">${esc(hint + queued)}</p></div>`;
  }

  // Links row under the Spiel tab. It sits outside the scrolling body, so on a short screen it stays in view.
  function footer(t) {
    const o = opts.legal;
    const a = (href, label, same) => `<a class="phm-legal" href="${href}"${same ? '' : ' target="_blank" rel="noopener"'}>${label}</a>`;
    const links = [];
    if (opts.allGames === true) links.push(a(HOME_HREF, `‹ ${t.allGames}`, true));
    if (o === false) { /* hidden by the game */ }
    else if (o && typeof o.onClick === 'function') links.push(`<button class="phm-legal" type="button" data-act="legal">${t.legal}</button>`);
    else if (o && o.href) links.push(a(esc(o.href), t.legal));
    else links.push(a(IMPRINT_HREF, t.imprint), a(PRIVACY_HREF, t.privacy));
    return links.length ? `<div class="phm-legal-row">${links.join('')}</div>` : '';
  }

  function render() {
    if (root.hidden) return;
    const t = tx(L());
    const group = !!call(opts.group);
    const sub = [call(opts.title), call(opts.subtitle)].filter(Boolean).join(' · ');
    const tabs = [['game', t.game], ['sound', t.sound], ['keys', t.keys]];
    const focusId = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id || document.activeElement.dataset.tab : '';
    root.innerHTML = `<div class="phm-dim" data-act="resume"></div>
      <div class="phm-panel" role="dialog" aria-modal="true" aria-labelledby="phm-title">
        <div class="phm-head"><h2 id="phm-title">${group ? t.menu : t.pause}</h2>${sub ? `<span>${esc(sub)}</span>` : ''}${group ? `<em>${t.runsOn}</em>` : ''}</div>
        <div class="phm-tabs" role="tablist">${tabs.map(([k, n]) => `<button class="phm-tab" role="tab" type="button" data-tab="${k}" aria-selected="${tab === k}">${n}</button>`).join('')}</div>
        <div class="phm-body" role="tabpanel">${body(t)}</div>
        ${tab === 'game' ? footer(t) : ''}
      </div>`;
    if (focusId) (root.querySelector(`#${CSS.escape(focusId)}`) || root.querySelector(`[data-tab="${focusId}"]`))?.focus();
  }

  function disarm() { armed = false; clearTimeout(armTimer); }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act],[data-tab],[data-lang]');
    if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; disarm(); render(); root.querySelector(`[data-tab="${tab}"]`)?.focus(); return; }
    if (b.dataset.lang) { opts.setLang?.(b.dataset.lang); render(); return; }
    const act = b.dataset.act;
    if (act === 'resume') api.close();
    else if (act === 'legal') opts.legal.onClick();
    else if (act === 'offline') {
      const saved = !!off.st?.games?.[off.id];
      clearTimeout(off.timer);
      if (saved && !off.armed) { off.armed = true; off.timer = setTimeout(() => { off.armed = false; render(); }, ARM_MS); render(); return; }
      off.armed = false;
      if (saved) swPost({ t: 'remove', id: off.id });
      else {
        // ask the browser to keep the copy when space runs low (Chrome grants it to installed sites)
        try { navigator.storage?.persist?.().catch(() => {}); } catch { /* not everywhere */ }
        off.st = { ...(off.st || {}), busy: { id: off.id, done: 0, total: 0 }, error: null };
        swPost({ t: 'save', id: off.id });
      }
      render();
    }
    else if (act === 'mute') { opts.audio?.toggleMute?.(); render(); }
    else if (act === 'vibrate') { try { opts.audio?.vibrate?.toggle(); } catch { /* the game's toggle failed: keep the menu usable */ } render(); }
    else if (act === 'leave') {
      if (!armed) { armed = true; render(); armTimer = setTimeout(() => { armed = false; render(); }, ARM_MS); return; }
      disarm(); api.close(); opts.onLeave?.();
    }
  });
  root.addEventListener('input', (e) => {
    const k = e.target.dataset.vol;
    if (!k) return;
    const v = Number(e.target.value);
    opts.audio?.[k]?.set?.(v / 100);
    const o = root.querySelector(`[data-out="${k}"]`);
    if (o) o.textContent = String(v);
  });
  // Keys typed into the menu (arrows on a slider, Tab between tabs) must not steer the hero.
  // Esc is handled here while the menu is open: games ignore keys that come from a focused control,
  // so without this a slider or button with focus would swallow it. The event stops here, so the game's
  // own Esc handler does not reopen the menu on the same key.
  root.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); return; }
    e.stopPropagation();
    if (e.key === 'Tab') trap(e);
  });
  // Tab and Shift+Tab cycle inside the dialog (aria-modal), they never reach the buttons behind it.
  function focusables() { return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]')); }
  function trap(e) {
    const list = focusables();
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1], cur = document.activeElement;
    if (!root.contains(cur)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  }
  // Focus that lands outside (a click on the page, a script) is pulled back while the menu is open.
  const onFocusIn = (e) => { if (!root.hidden && !root.contains(e.target)) (focusables()[0] || root).focus({ preventScroll: true }); };
  function restoreFocus() {
    const p = prevFocus; prevFocus = null;
    if (!p) return;
    // the system buttons redraw themselves on a click, so the opener may be a stale node: find its twin
    const el = p.isConnected ? p : p.dataset?.sys ? document.querySelector(`.phm-sys [data-sys="${p.dataset.sys}"]`) : null;
    if (el && el !== document.body) el.focus({ preventScroll: true });
  }

  const api = {
    el: root,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      prevFocus = document.activeElement;
      document.addEventListener('focusin', onFocusIn);
      tab = 'game'; disarm(); root.hidden = false; render();
      root.querySelector('[data-act="resume"].phm-btn')?.focus({ preventScroll: true });
      opts.onOpen?.();
    },
    close() {
      if (root.hidden) return;
      disarm(); root.hidden = true; root.innerHTML = '';
      document.removeEventListener('focusin', onFocusIn);
      restoreFocus();
      opts.onClose?.();
    },
    toggle() { root.hidden ? api.open() : api.close(); },
    refresh: render,
    destroy() {
      const wasOpen = !root.hidden;
      disarm(); root.hidden = true; root.innerHTML = '';
      document.removeEventListener('focusin', onFocusIn);
      root.remove();
      off.views.delete(view);
      prevFocus = null;
      if (wasOpen) opts.onClose?.();
    },
  };
  return api;
}

/**
 * System buttons for the top right of the HUD, always in this order: chat, music, sound, menu.
 * On phones only chat and menu show (music and sound live in the menu's Ton tab).
 * opts: lang(), chat?: { show() -> bool, onClick }, music?: { on() -> bool, toggle },
 *       sound?: { on() -> bool, toggle }, menu: { onClick },
 *       hints?: same as mountMenu's (key labels in the tooltips; none on touch screens),
 *       touchMusic?: true also shows the music button on touch screens / narrow windows (default false)
 * Returns { el, refresh }. Call refresh() after music/sound/chat state changes elsewhere.
 */
export function mountSysButtons(host, opts = {}) {
  const el = document.createElement('div');
  el.className = `phm-sys${opts.touchMusic === true ? ' phm-tm' : ''}`;
  host.appendChild(el);
  const items = [['chat', opts.chat], ['music', opts.music], ['sound', opts.sound], ['menu', opts.menu]];
  function refresh() {
    const t = tx(call(opts.lang) || 'de');
    const title = { chat: t.chat, music: t.musicBtn, sound: t.soundBtn, menu: t.menuBtn };
    for (const k of Object.keys(title)) title[k] = withKey(title[k], hintOf(opts.hints, k === 'sound' ? 'mute' : k));
    el.innerHTML = items.filter(([k, o]) => o && (k !== 'chat' || call(o.show) !== false)).map(([k, o]) => {
      const off = (k === 'music' || k === 'sound') && typeof o.on === 'function' && !o.on();
      return `<button type="button" class="phm-rb phm-b-${k}${off ? ' off' : ''}" data-sys="${k}" title="${title[k]}" aria-label="${title[k]}"${k === 'music' || k === 'sound' ? ` aria-pressed="${!off}"` : ''}><i class="phm-ic" aria-hidden="true"></i></button>`;
    }).join('');
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sys]');
    if (!b) return;
    const o = opts[b.dataset.sys];
    (o.onClick || o.toggle)?.();
    refresh();
  });
  refresh();
  return { el, refresh };
}
