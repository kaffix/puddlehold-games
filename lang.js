// Shows the .de or .en spans; choice kept per browser, default from browser language.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('ph.lang'); } catch (e) {}
  var lang = saved || ((navigator.language || 'de').toLowerCase().indexOf('de') === 0 ? 'de' : 'en');
  function apply(l) {
    lang = l;
    root.setAttribute('data-lang', l);
    root.setAttribute('lang', l);
    var bs = document.querySelectorAll('.lang button');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].getAttribute('data-l') === l ? 'true' : 'false');
    var t = document.querySelector('meta[name="title-' + l + '"]');
    if (t) document.title = t.getAttribute('content');
  }
  apply(lang);
  document.addEventListener('DOMContentLoaded', function () {
    apply(lang);
    // The English privacy section has its own anchor; follow #chronik links there too.
    var en = lang === 'en' && location.hash === '#chronik' && document.getElementById('chronicle');
    if (en) en.scrollIntoView();
    var bs = document.querySelectorAll('.lang button');
    for (var i = 0; i < bs.length; i++) bs[i].addEventListener('click', function (ev) {
      var l = ev.currentTarget.getAttribute('data-l');
      try { localStorage.setItem('ph.lang', l); } catch (e) {}
      apply(l);
    });
  });
})();
