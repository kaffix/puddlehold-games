// Offline play on the home page (20.11.2026): registers the site's service worker (/sw.js) and
// marks the tiles of games saved on this device ("Offline"). Without a network the other tiles
// fade and say they need one. Saving happens in each game's menu ("Für offline speichern").
(function () {
  'use strict';
  var sw = navigator.serviceWorker;
  if (!sw) return;
  var test = false;
  try { test = localStorage.getItem('ph.offline.test') === '1'; } catch (e) { /* storage blocked */ }
  if (!/^(www\.)?puddlehold\.com$/.test(location.hostname) && !test) return;
  var saved = {};
  function badge(tile, on, cls, de, en) {
    var b = tile.querySelector('.' + cls);
    if (!on) { if (b) b.remove(); return; }
    if (b) return;
    b = document.createElement('span');
    b.className = 'off-badge ' + cls;
    b.innerHTML = '<span class="de">' + de + '</span><span class="en">' + en + '</span>';
    tile.appendChild(b);
  }
  function paint() {
    var offline = !navigator.onLine;
    document.documentElement.classList.toggle('is-offline', offline);
    var tiles = document.querySelectorAll('.tile[data-play]');
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i], on = !!saved[t.getAttribute('data-play')];
      t.classList.toggle('off-saved', on);
      badge(t, on, 'off-yes', 'Offline bereit', 'Offline ready');
      badge(t, offline && !on, 'off-no', 'Nur mit Netz', 'Needs a network');
    }
  }
  sw.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.t !== 'status') return;
    saved = d.games || {};
    paint();
  });
  sw.register('/sw.js', { scope: '/' }).catch(function () {});
  sw.ready.then(function (reg) { if (reg.active) reg.active.postMessage({ t: 'hello', online: navigator.onLine }); }).catch(function () {});
  addEventListener('online', function () { paint(); sw.ready.then(function (reg) { if (reg.active) reg.active.postMessage({ t: 'hello', online: true }); }); });
  addEventListener('offline', paint);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint); else paint();
})();
