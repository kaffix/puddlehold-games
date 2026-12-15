// Puddlehold "Melden" (05.11.2026, Digital Services Act): report a chat line and mute its writer.
// Shared by the lobby chat (lobby.js) and the in-game chats of every game, so all of them look and
// behave the same. ES module without dependencies; brings its own styles.
//
//   flagHtml(attrs, lang)        small flag-icon button for the end of a chat line (HTML string)
//   askReport({ lang, name, text })  dialog: reason + "mute this player"; resolves { reason, mute } or null
//   sendReport(api, body)        POST /v1/chat/report; body { id } (lobby line) or { game, name, text }
//   reportLine({ api, lang, ...body, name, text })  all of the above in one go, returns true when sent
//   isMuted(name), mute(name), unmuteAll()  muted names live in localStorage on this device only
//
// The Chronik keeps reports 30 days for review; a lobby line reported by 3 people is deleted.

export const REASONS = ['insult', 'threat', 'spam', 'other'];
const MUTE_KEY = 'puddlehold.muted';
const MUTE_MAX = 200;

const TX = {
  de: {
    flag: 'Melden', title: 'Nachricht melden', why: 'Was ist das Problem?',
    insult: 'Beleidigung', threat: 'Drohung oder Hetze', spam: 'Spam oder Werbung', other: 'Sonstiges',
    mute: (n) => `${n} stummschalten (nur bei dir)`, send: 'Melden', cancel: 'Abbrechen',
    note: 'Wir prüfen gemeldete Nachrichten. Nach drei Meldungen verschwindet eine Lobby-Nachricht für alle. Ausführlich melden, mit Begründung und Kontakt: per E-Mail an contact@puddlehold.com.', rules: 'Chat-Regeln',
    done: 'Danke, die Nachricht ist gemeldet.', fail: 'Melden ging gerade nicht. Bitte schreib an contact@puddlehold.com.',
  },
  en: {
    flag: 'Report', title: 'Report message', why: 'What is wrong with it?',
    insult: 'Insult', threat: 'Threat or hate', spam: 'Spam or advertising', other: 'Something else',
    mute: (n) => `Mute ${n} (only for you)`, send: 'Report', cancel: 'Cancel',
    note: 'We review reported messages. After three reports a lobby message disappears for everyone. For a detailed report with reasons and a way to reach you, e-mail contact@puddlehold.com.', rules: 'Chat rules',
    done: 'Thanks, the message has been reported.', fail: 'Reporting failed. Please write to contact@puddlehold.com.',
  },
};
export const reportText = (lang) => TX[lang] || TX.de;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (n) => String(n ?? '').trim().toLowerCase();

// ---------- mute list (this device only) ----------
function readMuted() {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(MUTE_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}
export function isMuted(name) { return !!name && readMuted().includes(norm(name)); }
export function mute(name) {
  const n = norm(name);
  if (!n) return;
  const list = readMuted().filter((x) => x !== n);
  list.push(n);
  try { globalThis.localStorage?.setItem(MUTE_KEY, JSON.stringify(list.slice(-MUTE_MAX))); } catch { /* private mode */ }
}
export function unmuteAll() { try { globalThis.localStorage?.removeItem(MUTE_KEY); } catch { /* ignore */ } }

// ---------- styles ----------
const FLAG_ICO = new URL('ico_flag.png', import.meta.url).href; // pixel flag (make-icons.py), keep next to this file
const CSS = `
.phr-flag { all: unset; cursor: pointer; display: inline-block; box-sizing: content-box; width: 11px; height: 11px; margin-left: 6px; padding: 0 3px; background: url(${FLAG_ICO}) center / 11px 11px no-repeat; image-rendering: pixelated; opacity: 0; vertical-align: -1px; }
.phr-flag:focus-visible { opacity: 1; outline: 2px solid currentColor; border-radius: 3px; }
*:hover > .phr-flag { opacity: .85; }
.phr-flag:hover { opacity: 1; filter: brightness(1.25); }
@media (hover: none) { .phr-flag { opacity: .55; padding: 0 6px; } }
@media (pointer: coarse) { .phr-flag { padding: 15px; margin: -15px -9px -15px 0; } }
.phr-back { position: fixed; inset: 0; z-index: 2147483000; background: rgba(10,6,2,.6); display: flex; align-items: center; justify-content: center; padding: 16px; font: inherit; }
.phr-box { background: #3a2614; color: #f4e6c8; border: 3px solid #1e1209; border-radius: 10px; box-shadow: 0 0 0 2px #8a5a2b inset, 0 8px 30px rgba(0,0,0,.6); padding: 14px 16px; width: min(380px, 100%); font: inherit; text-shadow: 1px 1px 0 #1e1209; }
.phr-box h3 { margin: 0 0 6px; color: #f0c860; font-size: 1.3em; font-weight: normal; }
.phr-quote { margin: 0 0 10px; padding: 6px 8px; background: rgba(0,0,0,.3); border-radius: 6px; overflow-wrap: anywhere; max-height: 5.5em; overflow: auto; }
.phr-quote b { color: #f0c860; font-weight: normal; }
.phr-box p { margin: 0 0 6px; }
.phr-opts { display: grid; gap: 4px; margin: 0 0 10px; }
.phr-opts label, .phr-mute { display: flex; gap: 8px; align-items: center; cursor: pointer; }
.phr-mute { margin: 0 0 10px; }
.phr-note { font-size: .85em; color: #cdb48a; }
.phr-note a { color: #f0c860; }
.phr-row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 10px; }
.phr-row button { font: inherit; cursor: pointer; padding: 4px 14px; border-radius: 6px; border: 2px solid #1e1209; background: #6b4423; color: #f4e6c8; text-shadow: 1px 1px 0 #1e1209; }
.phr-row button.phr-go { background: #9a3b22; }
.phr-row button:disabled { opacity: .5; cursor: default; }
.phr-toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483001; background: #3a2614; color: #f4e6c8; border: 2px solid #1e1209; border-radius: 8px; padding: 6px 12px; font: inherit; text-shadow: 1px 1px 0 #1e1209; max-width: calc(100% - 32px); }
`;
function ensureCss() {
  if (typeof document === 'undefined' || document.getElementById('phr-css')) return;
  const s = document.createElement('style');
  s.id = 'phr-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

export function flagHtml(attrs, lang) {
  ensureCss();
  const t = reportText(lang);
  return `<button type="button" class="phr-flag" title="${t.flag}" aria-label="${t.flag}" ${attrs}></button>`;
}

/** A flag button element for chats built with the DOM; onClick gets the click event. */
export function flagButton(lang, onClick) {
  ensureCss();
  const t = reportText(lang);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'phr-flag'; b.title = t.flag; b.setAttribute('aria-label', t.flag);
  // Keeps the focus where it is (a chat field that closes on blur stays open until the click lands).
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(e); });
  // Keys typed while the button has focus must not steer the hero.
  b.addEventListener('keydown', (e) => e.stopPropagation());
  return b;
}

export function reportToast(text) {
  if (typeof document === 'undefined') return;
  ensureCss();
  const el = document.createElement('div');
  el.className = 'phr-toast'; el.setAttribute('role', 'status'); el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

/** Opens the dialog. Resolves { reason, mute } or null when cancelled. */
export function askReport({ lang, name, text } = {}) {
  ensureCss();
  const t = reportText(lang);
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'phr-back';
    back.innerHTML = `<form class="phr-box" role="dialog" aria-modal="true" aria-label="${t.title}">
      <h3>${t.title}</h3>
      <p class="phr-quote"><b>${esc(name)}</b>: ${esc(text)}</p>
      <p>${t.why}</p>
      <div class="phr-opts">${REASONS.map((r) => `<label><input type="radio" name="phr-r" value="${r}"> ${t[r]}</label>`).join('')}</div>
      ${name ? `<label class="phr-mute"><input type="checkbox" name="phr-m" checked> ${esc(t.mute(name))}</label>` : ''}
      <p class="phr-note">${t.note} <a href="https://puddlehold.com/chatregeln.html#kontakt" target="_blank" rel="noopener">${t.rules}</a></p>
      <div class="phr-row"><button type="button" data-x>${t.cancel}</button><button class="phr-go" disabled>${t.send}</button></div>
    </form>`;
    const form = back.querySelector('form'), go = back.querySelector('.phr-go');
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { e.stopPropagation(); if (e.key === 'Escape') done(null); };
    form.addEventListener('change', () => { go.disabled = !form.querySelector('input[name="phr-r"]:checked'); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = form.querySelector('input[name="phr-r"]:checked');
      if (r) done({ reason: r.value, mute: !!form.querySelector('input[name="phr-m"]')?.checked });
    });
    back.querySelector('[data-x]').addEventListener('click', () => done(null));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) done(null); });
    back.addEventListener('keyup', (e) => e.stopPropagation(), true);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    back.querySelector('input')?.focus();
  });
}

/** Sends a report; api is the Chronik base URL (or a promise of it). */
export async function sendReport(api, body) {
  try {
    const base = await api;
    if (!base) return false;
    const r = await fetch(`${base}/v1/chat/report`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, ...body }) });
    return r.ok;
  } catch { return false; }
}

/**
 * Dialog, send, mute and a short thank-you in one call. For a lobby line pass id; for an in-game
 * line pass game (its Chronik key, e.g. 'siege'). name and text are shown in the dialog.
 * Resolves { reason, mute } when the player reported, null when they cancelled.
 */
export async function reportLine({ api, lang, id, game, name, text }) {
  const a = await askReport({ lang, name, text });
  if (!a) return null;
  if (a.mute && name) mute(name);
  const body = id !== undefined ? { id, reason: a.reason } : { game, name: String(name || '?'), text: String(text || ''), reason: a.reason };
  const ok = await sendReport(api, body);
  reportToast(ok ? reportText(lang).done : reportText(lang).fail);
  return a;
}
