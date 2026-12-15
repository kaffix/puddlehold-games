// Starts the game and shows a "Loading failed" page when a file is missing (SV-25). A plain script
// without imports, so it runs even when a module of the game or the language file cannot be fetched.
// The texts are fixed here (saved or browser language) because the language file may be what is missing.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('ph.lang'); } catch (e) { /* storage blocked */ }
  var de = saved ? saved === 'de' : /^de/i.test(navigator.language || '');
  var T = de
    ? { title: 'Laden fehlgeschlagen', text: 'Eine Datei des Spiels konnte nicht geladen werden. Prüfe die Verbindung und versuche es noch einmal.', retry: 'Neu versuchen' }
    : { title: 'Loading failed', text: 'A file of the game could not be loaded. Check your connection and try again.', retry: 'Try again' };

  function fail(err) {
    if (document.getElementById('boot-fail')) return;
    try { console.error(err); } catch (e) { /* ignore */ }
    var box = document.createElement('div');
    box.id = 'boot-fail';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:20px;text-align:center;background:#1d2a12;color:#fff6dc;font:18.667px "Jersey 10","Trebuchet MS","Segoe UI",sans-serif;';
    var h = document.createElement('h1');
    h.textContent = T.title;
    h.style.cssText = 'margin:0;font:inherit;font-family:"Jersey 10",sans-serif;font-weight:400;font-size:37.333px;color:#ffd43a;';
    var p = document.createElement('p');
    p.textContent = T.text;
    p.style.cssText = 'margin:0;max-width:28em;';
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = T.retry;
    b.style.cssText = 'min-height:44px;padding:6px 28px;font:inherit;color:#2b1a0e;background:linear-gradient(#ffb64a,#ec8c22);border:3px solid #2b1a0e;border-radius:12px;box-shadow:0 4px 0 #2b1a0e;cursor:pointer;';
    b.addEventListener('click', function () { location.reload(); });
    box.append(h, p, b);
    document.body.append(box);
    b.focus();
  }

  window.survivorBootFail = fail;
  import('./main.js').catch(fail);
})();
