// Live counter: who is on Puddlehold right now (landing page, game menus, matches) and who plays, per game.
// Also orders the game tiles by the play counter (most played over the last 30 days first).
// This tab beats under a random id that lives only in memory (same contract as the games),
// so the worker can count visitors of the landing page besides the players.
(function () {
  var GAMES = ['siege', 'maze', 'lords', 'survivor', 'dotp', 'raid', 'gaul'];
  var BEAT_MS = 60000;
  var api = null, sid = null, timer = 0, last = null;

  function cfg() {
    if (api !== null) return Promise.resolve(api);
    return fetch('chronik.json', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (c) { api = (c && typeof c.api === 'string' && c.api.indexOf('https://') === 0) ? c.api.replace(/\/$/, '') : ''; return api; })
      .catch(function () { api = ''; return api; });
  }

  function randomSid() {
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  }

  function beat(off) {
    if (!api || !sid) return;
    var body = { v: 1, game: 'home', sid: sid };
    if (off) body.off = true;
    fetch(api + '/v1/presence', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), keepalive: true }).catch(function () {});
  }

  function t(de, en) { return '<span class="de">' + de + '</span><span class="en">' + en + '</span>'; }
  // Values come from the worker; force numbers so nothing else can reach innerHTML.
  function n(v) { v = Math.floor(Number(v) || 0); return v < 0 ? 0 : v; }

  function render(d) {
    var players = n(d.players);
    // The worker caches its count for 30 s, so this tab may not be in it yet.
    var online = Math.max(n(d.online), players, 1);
    var box = document.getElementById('live');
    if (box) {
      box.innerHTML = '<i class="dot" aria-hidden="true"></i>' +
        '<b>' + online + '</b> ' + t('gerade online', 'online now') + ' · ' +
        '<b>' + players + '</b> ' + t(players === 1 ? 'spielt' : 'spielen', 'playing');
      box.hidden = false;
    }
    var games = d.games || {}, menus = d.menus || {};
    GAMES.forEach(function (g) {
      var el = document.querySelector('.now[data-game="' + g + '"]');
      if (!el) return;
      var c = n(games[g]), m = n(menus[g]), parts = [];
      if (c) parts.push(c + ' ' + t(c === 1 ? 'spielt gerade' : 'spielen gerade', 'playing now'));
      if (m) parts.push(m + ' ' + t('im Menü', 'in the menu'));
      el.innerHTML = parts.length ? '<i class="dot" aria-hidden="true"></i>' + parts.join(' · ') : '';
      el.hidden = !parts.length;
    });
    try { document.dispatchEvent(new CustomEvent('puddlehold:presence', { detail: { players: players, online: online, games: games } })); } catch (e) {}
  }

  function poll() {
    if (!api) return;
    fetch(api + '/v1/presence').then(function (r) { return r.json(); }).then(function (d) { last = d; render(d); }).catch(function () {});
  }

  // Order of the tiles (19.11.2026: most played first). Until the counter has enough plays the
  // order written in index.html stands; ties keep that order too, so the list never jumps around.
  var MIN_PLAYS = 200;
  function sortTiles() {
    var box = document.querySelector('.tiles');
    if (!box || !api) return;
    fetch(api + '/v1/plays').then(function (r) { return r.json(); }).then(function (d) {
      var g = (d && d.games) || {};
      if (n(d && d.total) < MIN_PLAYS) return;
      var tiles = Array.prototype.slice.call(box.querySelectorAll(':scope > [data-play]'));
      var ranked = tiles.map(function (el, i) { return { el: el, i: i, c: n(g[el.getAttribute('data-play')]) }; })
        .sort(function (a, b) { return b.c - a.c || a.i - b.i; });
      ranked.forEach(function (t) { box.appendChild(t.el); });
    }).catch(function () {});
  }

  // No empty space after the last tile (owner 08.12.2026): when the last row is not full, the
  // "Many games, one puddle" panel moves into it and takes the free columns; else it stays below.
  function fillGap() {
    var box = document.querySelector('.tiles'), world = document.querySelector('.world');
    if (!box || !world) return;
    var cols = getComputedStyle(box).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    var free = (cols - box.querySelectorAll(':scope > [data-play]').length % cols) % cols;
    if (free) {
      world.style.gridColumn = 'span ' + free;
      world.classList.toggle('one', free === 1);
      if (world.parentNode !== box) box.appendChild(world);
    } else if (world.parentNode === box) {
      world.style.gridColumn = '';
      world.classList.remove('one');
      box.parentNode.parentNode.insertBefore(world, box.parentNode.nextSibling);
    }
  }
  var gapFrame = 0;
  window.addEventListener('resize', function () {
    cancelAnimationFrame(gapFrame);
    gapFrame = requestAnimationFrame(fillGap);
  });

  function tick() { if (!document.hidden) { beat(false); poll(); } }

  // Other scripts (town sign) may ask for the last value after they start.
  window.puddleholdPresence = function () { return last; };

  document.addEventListener('DOMContentLoaded', function () {
    fillGap();
    cfg().then(function (a) {
      if (!a) return;
      sortTiles();
      try { sid = randomSid(); } catch (e) { sid = null; }
      beat(false);
      // Give the own heartbeat a moment before reading the count.
      setTimeout(poll, 1500);
      timer = setInterval(tick, BEAT_MS);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
      window.addEventListener('pagehide', function () { beat(true); });
    });
  });
})();
