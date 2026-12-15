// The Chronicle of Puddlehold: totals and high score lists. An easter egg: five quick clicks on
// the puddle open it, and so does #chronik for the score links inside the games.
(function () {
  var GAMES = [['siege', 'Siege Happens'], ['maze', 'Zaunwacht', 'Fence Watch'], ['lords', 'Lords of the Puddle'], ['survivor', 'Survivor'], ['dotp', 'Schlammschlacht'], ['gaul', 'Gaul-Klau'], ['raid', 'Lande unter']];
  // High score lists: worker key, title (de, en). Zaunwacht ranks its 15 waves apart from the
  // classic maze; both share the totals of 'maze' above.
  var SCORED = [['siege', 'Siege Happens'], ['maze-zaun', 'Zaunwacht', 'Fence Watch'], ['maze', 'Zaunwacht Klassisch', 'Fence Watch Classic'], ['lords', 'Lords of the Puddle'], ['survivor', 'Survivor'], ['dotp', 'Schlammschlacht'], ['gaul', 'Gaul-Klau']];
  var api = null, dlg = null, clicks = [];

  function t(de, en) { return '<span class="de">' + de + '</span><span class="en">' + en + '</span>'; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  // Values come from the worker; force numbers so nothing else can reach innerHTML.
  function num(n) { return (Number(n) || 0).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'); }
  function hours(s) {
    s = Number(s) || 0;
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? h + ' h ' + m + ' min' : m + ' min';
  }
  function games(n) { return num(n) + ' ' + (Number(n) === 1 ? t('Partie', 'match') : t('Partien', 'matches')); }

  function config() {
    if (api !== null) return Promise.resolve(api);
    return fetch('chronik.json', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (c) { api = (c && typeof c.api === 'string') ? c.api.replace(/\/$/, '') : ''; return api; })
      .catch(function () { api = ''; return api; });
  }

  function build() {
    dlg = document.createElement('dialog');
    dlg.className = 'chronik panel';
    dlg.innerHTML =
      '<button type="button" class="x" aria-label="Schließen / Close">✕</button>' +
      '<h2>' + t('Chronik von Puddlehold', 'Chronicle of Puddlehold') + '</h2>' +
      '<div class="body"><p class="note">' + t('Die Schreiber blättern …', 'The scribes are turning pages …') + '</p></div>' +
      '<p class="fine"><a href="datenschutz.html#chronik">' + t('Datenschutz', 'Privacy') + '</a></p>';
    document.body.appendChild(dlg);
    dlg.querySelector('.x').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  }

  function render(d) {
    var g = '';
    GAMES.forEach(function (x) {
      var s = d.games[x[0]] || {};
      g += '<div class="g"><h3>' + t(x[1], x[2] || x[1]) + '</h3>' +
        '<p>' + games(s.matches) + '</p>' +
        '<p>' + hours(s.seconds) + '</p>' +
        '<p>' + num(s.kills) + ' Kills</p>' +
        (s.bestWave ? '<p>' + (x[0] === 'survivor' ? t('Meiste Bosse', 'Most bosses') : x[0] === 'dotp' ? t('Meiste Last Hits', 'Most last hits') : t('Rekordwelle', 'Best wave')) + ' ' + num(s.bestWave) + '</p>' : '') + '</div>';
    });
    return '<div class="tot"><div><b>' + num(d.totals.matches) + '</b>' + (d.totals.matches === 1 ? t('Partie', 'match') : t('Partien', 'matches')) + '</div>' +
      '<div><b>' + hours(d.totals.seconds) + '</b>' + t('Spielzeit', 'played') + '</div>' +
      '<div><b>' + num(d.totals.kills) + '</b>Kills</div></div>' +
      '<div class="games3">' + g + '</div>' +
      SCORED.map(function (x) { return '<div class="top" data-game="' + x[0] + '"><h3>' + t('Bestenliste ' + x[1], 'High scores ' + (x[2] || x[1])) + '</h3><div class="list"></div></div>'; }).join('');
  }

  // Arcade list: nickname only, filled in after a match that beats the list.
  function clock(s) { s = Number(s) || 0; return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); }
  function renderTop(game, top) {
    if (!top || !top.length) {
      var empty = {
        survivor: t('Noch kein Eintrag. Überlebe die Nacht und dein Name steht hier.', 'No entry yet. Survive the night and your name goes here.'),
        maze: t('Noch kein Eintrag. Bau dein Labyrinth und halte möglichst viele Wellen.', 'No entry yet. Build your maze and hold as many waves as you can.'),
        'maze-zaun': t('Noch kein Eintrag. Halte alle 15 Wellen am Zaun und trag dich ein.', 'No entry yet. Hold all 15 waves at the fence and sign in.'),
        lords: t('Noch kein Eintrag. Erobere die Pfütze und trag dich ein.', 'No entry yet. Conquer the puddle and sign in.'),
        dotp: t('Noch kein Eintrag. Schleif die feindliche Burg und trag dich ein.', 'No entry yet. Raze the enemy castle and sign in.'),
      }[game] || t('Noch kein Eintrag. Verteidige die Burg und trag dich ein.', 'No entry yet. Hold the castle and sign in.');
      return '<p class="note">' + empty + '</p>';
    }
    var rows = '';
    top.forEach(function (e, i) {
      var mid = game === 'dotp' ? num(e.kills) + ' Kills' : game === 'survivor' ? clock(e.dur) + ' min · ' + num(e.kills) + ' Kills' : game === 'lords' ? clock(e.dur) + ' min' : t('Welle', 'Wave') + ' ' + num(e.wave);
      rows += '<tr><td>' + (i + 1) + '.</td><td>' + esc(e.nick) + '</td><td>' + num(e.score) + '</td><td>' + mid + '</td><td>' + (e.result === 'win' ? t('Sieg', 'Win') : t('Niederlage', 'Loss')) + '</td></tr>';
    });
    return '<table>' + rows + '</table>';
  }

  function load() {
    var body = dlg.querySelector('.body');
    config().then(function (a) {
      if (!a) { body.innerHTML = '<p class="note">' + t('Die Chronik wird gerade erst geschrieben. Schau bald wieder vorbei.', 'The chronicle is still being written. Come back soon.') + '</p>'; return; }
      return fetch(a + '/v1/chronicle').then(function (r) { return r.json(); }).then(function (d) {
        body.innerHTML = render(d);
        return Promise.all(SCORED.map(function (x) {
          var list = body.querySelector('.top[data-game="' + x[0] + '"] .list');
          return fetch(a + '/v1/scores?game=' + x[0]).then(function (r) { return r.json(); })
            .then(function (s) { list.innerHTML = renderTop(x[0], s.top); })
            .catch(function () { list.innerHTML = '<p class="note">' + t('Die Liste ist gerade nicht lesbar.', 'The list cannot be read right now.') + '</p>'; });
        }));
      });
    }).catch(function () { body.innerHTML = '<p class="note">' + t('Die Schreiber machen gerade Pause.', 'The scribes are on a break.') + '</p>'; });
  }

  function open() {
    if (!dlg) build();
    if (!dlg.open) dlg.showModal();
    load();
  }


  document.addEventListener('DOMContentLoaded', function () {
    var p = document.querySelector('.puddle');
    if (p) p.addEventListener('click', function () {
      var now = Date.now();
      clicks = clicks.filter(function (c) { return now - c < 3000; });
      clicks.push(now);
      p.classList.remove('splash'); void p.offsetWidth; p.classList.add('splash');
      if (clicks.length >= 5) { clicks = []; open(); }
    });
    document.querySelectorAll('a[href="#chronik"]').forEach(function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); open(); });
    });
    if (location.hash === '#chronik') open();
  });
})();
