// HerpDerp v6: fetches the figure sheets most Puddlehold games share (/v6/sheets.json, most
// shared first, up to CAP_KB) into the browser cache, so a big game opened from the main page
// starts with its figures already here. Games never depend on it: opened by a direct link they
// load the same files themselves. It only starts once someone points at, focuses or touches the
// card of a game that uses the sheets, never on a mobile connection or when the browser asks to
// save data, and at most once every few hours.
(function () {
  var CAP_KB = 10 * 1024;
  var EVERY_MS = 6 * 3600 * 1000;
  var KEY = 'ph.v6.preload';
  var conn = navigator.connection || {};
  if (conn.saveData || conn.type === 'cellular' || /(^|-)[23]g$/.test(conn.effectiveType || '') || !window.fetch) return;
  try {
    var last = Number(localStorage.getItem(KEY)) || 0;
    if (Date.now() - last < EVERY_MS) return;
  } catch (e) { /* storage blocked: preload anyway */ }

  function idle(fn) {
    if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: 8000 });
    else setTimeout(fn, 3000);
  }

  function run() {
    fetch('/v6/sheets.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (idx) {
      if (!idx || !idx.sheets) return;
      var todo = [], kb = 0;
      idx.sheets.forEach(function (s) {
        if (s.games < 2 || kb + s.kb > CAP_KB) return;
        kb += s.kb;
        todo.push(s.f);
      });
      // one at a time, each in idle time, so the page itself never waits on the network
      (function next() {
        var f = todo.shift();
        if (!f) {
          try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* ignore */ }
          return;
        }
        idle(function () {
          fetch('/v6/sheets/' + f, { priority: 'low' }).then(function (r) { return r.arrayBuffer(); })
            .then(next, function () { /* offline or gone: stop quietly */ });
        });
      })();
    }).catch(function () { /* no /v6/ yet */ });
  }

  // Games whose figures come from /v6/ (the small phone games do not use them).
  var V6 = /^\/(survivor|siege|lords|moba|landeunter)\//;
  var EVENTS = ['pointerover', 'focusin', 'touchstart'];
  function wants(e) {
    // The game tiles are the links themselves (a.tile since 15.11.2026).
    var a = e.target && e.target.closest ? e.target.closest('a.tile[href]') : null;
    if (!a || !V6.test(a.getAttribute('href'))) return;
    EVENTS.forEach(function (t) { document.removeEventListener(t, wants, true); });
    idle(run);
  }
  EVENTS.forEach(function (t) { document.addEventListener(t, wants, { capture: true, passive: true }); });
})();
