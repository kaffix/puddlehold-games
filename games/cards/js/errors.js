// Shows uncaught errors on the page, so a broken start is visible on phones without a console.
(() => {
  const show = (msg) => {
    let el = document.getElementById('err-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'err-banner';
      el.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;padding:8px 12px;background:#7a1f1f;color:#fff;font:13px/1.4 system-ui,sans-serif;border-radius:6px;white-space:pre-wrap';
      document.body.appendChild(el);
    }
    el.textContent = 'Fehler: ' + msg + '\nBitte Seite neu laden. Wenn es bleibt, diese Meldung weitergeben.';
  };
  // A failed module graph only names the entry file; probe each module to find the one that failed.
  const MODS = ['js/ui.js', 'js/cards.js', 'js/cards-reiche.js', 'js/engine.js', 'js/ai.js', 'js/account.js', 'js/decks.js', 'js/builder.js', 'vendor/puddlehold-hud/menu.js'];
  const probe = async (src) => {
    show('Datei nicht geladen: ' + src + '\nPrüfe Dateien …');
    const out = await Promise.all(MODS.map((m) => fetch(m, { cache: 'no-store' })
      .then((r) => m + ': ' + r.status + ' ' + (r.headers.get('content-type') || ''))
      .catch((x) => m + ': FEHLER ' + x.message)));
    show('Datei nicht geladen: ' + src + '\n' + out.join('\n') + '\n' + navigator.userAgent);
  };
  addEventListener('error', (e) => {
    if (e.target && e.target.tagName === 'SCRIPT') probe(e.target.src);
    else if (e.message) show(e.message + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
  }, true);
  addEventListener('unhandledrejection', (e) => show(String(e.reason && e.reason.message || e.reason)));
})();
