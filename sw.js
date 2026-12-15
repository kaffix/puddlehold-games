// Puddlehold offline play (20.11.2026). One service worker for the whole site.
//
// - "Für offline speichern" in a game's menu stores that game's files (list: /offline/<id>.json,
//   made at deploy by scripts/offline-manifest.mjs) plus the home page in one cache. Files that
//   several games share (Survivor and the phone games) are stored once.
// - Online nothing changes: every request goes to the network as before. Only when the network
//   fails does a saved file come from the cache. A page that was opened from the cache gets all
//   its files from the cache too, so it never mixes two versions of a game.
// - Whenever the device is online, saved games are compared with /offline/index.json and brought
//   up to date in the background; only files whose hash changed are downloaded again.
// - Outbox: match reports and play counts (Chronik worker) that cannot be sent are kept and sent
//   once the device is online again. Each carries a random `once` id, so the worker counts it once
//   even if an answer got lost. A match that starts offline gets one of the spare tickets this
//   worker keeps for each saved game, so its record can still enter the high score list later,
//   under the name the game put into the report (the name is never sent with a live report).
// Until a game is saved this worker answers no request of the site itself.

const FILES = 'ph-off-files';
const META = 'ph-off-meta';
const STATE_URL = '/__offline/state';
const OUTBOX_URL = '/__offline/outbox';
const CHRONIK = 'https://puddlehold-chronik.puddlehold.workers.dev';
const SEND = ['/v1/match', '/v1/play'];
const CHECK_EVERY_MS = 10 * 60 * 1000;
const NAV_WAIT_MS = 4000;
const PARALLEL = 6;
const SPARES = 2;
const SPARE_MAX_AGE_MS = 10 * 86400 * 1000;
const OUTBOX_MAX = 200;
const OUTBOX_MAX_AGE_MS = 14 * 86400 * 1000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await self.clients.claim();
  await loadState();
})()));

// ---------- state (kept as JSON in the meta cache, so it survives restarts of the worker) ----------

// state: { games: { id: { h, files: [url, ...], bytes } }, spares: { chronikGame: [{ mid, at }] },
//          handed: [mid, ...] (spare tickets given to a match), checked: ms }
let state = null;
let stateLoad = null;
function loadState() {
  stateLoad ||= (async () => {
    try {
      const r = await (await caches.open(META)).match(STATE_URL);
      state = r ? await r.json() : null;
    } catch { state = null; }
    state ||= {};
    state.games ||= {};
    state.spares ||= {};
    state.handed ||= [];
    return state;
  })();
  return stateLoad;
}
async function saveState() {
  await (await caches.open(META)).put(STATE_URL, new Response(JSON.stringify(state), { headers: { 'Content-Type': 'application/json' } }));
}
loadState();
const anySaved = () => !!state && Object.keys(state.games).some((id) => id !== '_core');

// One job at a time (saving, removing, updating), so two of them never edit the cache at once.
let chain = Promise.resolve();
const serial = (job) => (chain = chain.then(job, job));

// ---------- fetch ----------

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin === CHRONIK && req.method === 'POST' && (SEND.includes(url.pathname) || url.pathname === '/v1/match/start')) {
    e.respondWith(chronik(req, url.pathname));
    return;
  }
  if (url.origin !== self.location.origin || req.method !== 'GET' || req.cache === 'only-if-cached') return;
  if (url.pathname.startsWith('/offline/') || url.pathname === '/sw.js') return;
  // Nothing saved yet: stay out of the way entirely.
  if (state && !anySaved()) return;
  e.respondWith(serve(e, req, url));
});

const keyOf = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname.replace(/\/index\.html$/, '/');
};
async function fromCache(req) {
  const c = await caches.open(FILES);
  const hit = await c.match(keyOf(req.url));
  return hit ? withRange(req, hit) : null;
}

// Pages opened from the cache (no network): their files come from the cache first as well.
const offlineClients = new Set();

async function serve(e, req, url) {
  await loadState();
  if (!anySaved()) return fetch(req);
  if (req.mode === 'navigate') {
    const net = fetch(req);
    const cached = await fromCache(req);
    if (!cached) {
      try { const r = await net; poke(); return r; } catch { return offlinePage(url); }
    }
    // a slow or dead line: after a few seconds the saved copy opens
    const timer = new Promise((res) => setTimeout(res, NAV_WAIT_MS, null));
    const r = await Promise.race([net.then((x) => x, () => null), timer]);
    if (r) { poke(); return r; }
    net.catch(() => {});
    if (e.resultingClientId) offlineClients.add(e.resultingClientId);
    return cached;
  }
  if (e.clientId && offlineClients.has(e.clientId)) {
    const cached = await fromCache(req);
    if (cached) return cached;
    return fetch(req);
  }
  try {
    return await fetch(req);
  } catch (err) {
    const cached = await fromCache(req);
    if (cached) return cached;
    throw err;
  }
}

// Audio and video ask for byte ranges; the cache holds the whole file.
async function withRange(req, res) {
  const range = req.headers.get('range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m) return res;
  const buf = await res.arrayBuffer();
  const start = m[1] ? Number(m[1]) : Math.max(0, buf.byteLength - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': res.headers.get('Content-Type') || '', 'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Content-Length': String(end - start + 1) },
  });
}

function offlinePage(url) {
  const en = /^en\b/i.test(self.navigator?.language || '');
  const t = en
    ? ['No connection', 'This game is not saved for offline play.', 'All games']
    : ['Kein Netz', 'Dieses Spiel ist nicht für offline gespeichert.', 'Alle Spiele'];
  const html = `<!doctype html><html lang="${en ? 'en' : 'de'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Puddlehold</title>`
    + '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#2b1a0e;color:#f3e3c3;font:16px/1.5 system-ui,sans-serif;text-align:center}'
    + 'h1{color:#ffd34d;font-weight:700}a{color:#ffd34d;display:inline-block;padding:12px 18px}</style></head>'
    + `<body><main><h1>${t[0]}</h1><p>${t[1]}</p><p><a href="/">‹ ${t[2]}</a></p></main></body></html>`;
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// ---------- saving, removing, updating ----------

async function getJson(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  const j = await r.json();
  // the last game list seen, so the menu still knows its game without a network
  if (path === '/offline/index.json' && j?.games) {
    await (await caches.open(META)).put('/__offline/index', jsonRes(j));
  }
  return j;
}
async function sizes() {
  try { return (await getJson('/offline/index.json')).games; } catch {
    try { const r = await (await caches.open(META)).match('/__offline/index'); return r ? (await r.json()).games : null; } catch { return null; }
  }
}
async function sha16(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Files known to be in the cache, with their hash (from the lists of all saved games).
async function knownHashes() {
  const known = new Map();
  for (const id of Object.keys(state.games)) {
    try {
      const r = await (await caches.open(META)).match(`/__offline/list/${id}`);
      if (r) for (const [u, , h] of (await r.json()).files) known.set(u, h);
    } catch { /* list gone: its files are fetched again */ }
  }
  return known;
}

let busy = null; // { id, done, total } while a game is being saved or updated
let lastError = null; // { id, code }

// Brings one pack (a game or '_core') to the version in its list. Throws on failure; the old
// version stays usable until the new one is complete.
async function syncPack(id, report) {
  const list = await getJson(`/offline/${id}.json`);
  const files = await caches.open(FILES);
  const known = await knownHashes();
  const todo = list.files.filter(([u, , h]) => known.get(u) !== h);
  let done = 0;
  const total = todo.reduce((n, f) => n + f[1], 0);
  report?.(0, total);
  let next = 0, failed = null;
  async function worker() {
    while (!failed && next < todo.length) {
      const [u, , h] = todo[next++];
      try {
        const r = await fetch(u, { cache: 'no-cache' });
        if (!r.ok) throw new Error(`${u} ${r.status}`);
        const buf = await r.arrayBuffer();
        // a deploy in the middle of the download: start over with the new list
        if ((await sha16(buf)) !== h) throw Object.assign(new Error(`${u} changed`), { code: 'changed' });
        await files.put(self.location.origin + u, new Response(buf, { headers: { 'Content-Type': r.headers.get('Content-Type') || '' } }));
        done += buf.byteLength;
        report?.(done, total);
      } catch (e) { failed = e; }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (failed) throw failed;
  await (await caches.open(META)).put(`/__offline/list/${id}`, new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } }));
  const old = state.games[id];
  state.games[id] = { h: list.h, files: list.files.length, bytes: list.files.reduce((n, f) => n + f[1], 0) };
  await saveState();
  if (old) await prune();
  return list;
}

// Deletes cached files that no saved game lists any more.
async function prune() {
  const keep = new Set();
  const meta = await caches.open(META);
  for (const id of Object.keys(state.games)) {
    const r = await meta.match(`/__offline/list/${id}`);
    if (r) for (const [u] of (await r.json()).files) keep.add(self.location.origin + u);
  }
  const files = await caches.open(FILES);
  for (const req of await files.keys()) if (!keep.has(keyOf(req.url))) await files.delete(req);
}

function save(id) {
  return serial(async () => {
    await loadState();
    lastError = null;
    try {
      const index = await getJson('/offline/index.json');
      if (!index.games[id] || id === '_core') throw Object.assign(new Error('unknown game'), { code: 'unknown' });
      const est = await Promise.resolve(self.navigator?.storage?.estimate?.()).catch(() => null);
      const need = index.games[id].bytes + (index.games._core?.bytes || 0);
      if (est && est.quota && est.quota - est.usage < need * 1.1) throw Object.assign(new Error('no space'), { code: 'space' });
      busy = { id, done: 0, total: 0 };
      tell();
      // home page first (small, often there already), then the game; progress counts the game
      let shown = 0;
      const report = (d, t) => {
        busy = { id, done: d, total: t };
        if (Date.now() - shown > 250 || d >= t) { shown = Date.now(); tell(); }
      };
      for (const pack of ['_core', id]) {
        for (let tries = 0; ; tries++) {
          try { await syncPack(pack, pack === id ? report : null); break; } catch (e) { if (e.code !== 'changed' || tries > 1) throw e; }
        }
      }
      await refillSpares(index);
    } catch (e) {
      lastError = { id, code: e.code || (e.name === 'QuotaExceededError' ? 'space' : 'net'), msg: String(e?.message || e).slice(0, 200) };
    } finally {
      busy = null;
      tell();
    }
  });
}

function remove(id) {
  return serial(async () => {
    await loadState();
    delete state.games[id];
    if (!anySaved()) delete state.games._core;
    await (await caches.open(META)).delete(`/__offline/list/${id}`);
    if (!anySaved()) await (await caches.open(META)).delete('/__offline/list/_core');
    await saveState();
    await prune();
    tell();
  });
}

// Online: compare the saved games with the site and update the ones that changed.
let lastCheck = 0;
function check(force = false) {
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return Promise.resolve();
  lastCheck = Date.now();
  return serial(async () => {
    await loadState();
    if (!anySaved()) return;
    let index;
    try { index = await getJson('/offline/index.json'); } catch { lastCheck = 0; return; }
    for (const id of ['_core', ...Object.keys(state.games).filter((x) => x !== '_core')]) {
      if (!index.games[id]) {
        // a game that left the site leaves the device too
        delete state.games[id];
        await saveState();
        await prune();
        continue;
      }
      if (state.games[id]?.h === index.games[id].h) continue;
      try {
        busy = { id, done: 0, total: 0, update: true };
        await syncPack(id, (d, t) => { busy = { id, done: d, total: t, update: true }; tell(); });
      } catch { lastCheck = 0; } finally { busy = null; }
    }
    tell();
    await refillSpares(index);
  });
}

// Something reached the network: a good moment to send the outbox and look for updates.
function poke() {
  flush().catch(() => {});
  check().catch(() => {});
}

// ---------- outbox and spare tickets (Chronik) ----------

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
const jsonRes = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

async function readOutbox() {
  try { const r = await (await caches.open(META)).match(OUTBOX_URL); return r ? await r.json() : []; } catch { return []; }
}
async function writeOutbox(list) {
  await (await caches.open(META)).put(OUTBOX_URL, jsonRes(list.slice(-OUTBOX_MAX)));
}

async function chronik(req, pathname) {
  await loadState();
  const text = await req.clone().text();
  let body;
  try { body = JSON.parse(text); } catch { return fetch(req); }
  if (!body || typeof body !== 'object') return fetch(req);
  if (pathname === '/v1/match/start') {
    try { return await fetch(req); } catch (err) {
      // no connection: a spare ticket of this game, if one is left
      const list = state.spares[body.game] || [];
      const s = list.shift();
      if (!s) throw err;
      state.handed = [...state.handed.slice(-20), s.mid];
      await saveState();
      return jsonRes({ mid: s.mid });
    }
  }
  const nick = typeof body.nick === 'string' ? body.nick : null;
  delete body.nick;
  if (typeof body.once !== 'string') body.once = hex(16);
  // A match that began on a spare ticket is reported as late (with its name), even when the
  // connection came back before it ended: the worker only knows that ticket as a spare one.
  const spare = pathname === '/v1/match' && state.handed.includes(body.mid);
  const live = spare ? { ...body, ago: 0, ...(nick ? { nick } : {}) } : body;
  try {
    const r = await fetch(req.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(live), mode: 'cors', credentials: 'omit', keepalive: true });
    if (spare) await forgetHanded(body.mid);
    poke();
    return r;
  } catch {
    const list = await readOutbox();
    list.push({ path: pathname, body: nick ? { ...body, nick } : body, at: Date.now() });
    await writeOutbox(list);
    try { await self.registration.sync?.register('ph-outbox'); } catch { /* no background sync here */ }
    tell();
    // The game takes this as sent; it goes out with the next connection.
    return jsonRes({ queued: true }, 202);
  }
}

async function forgetHanded(mid) {
  state.handed = state.handed.filter((x) => x !== mid);
  await saveState();
}

let flushing = null;
function flush() {
  flushing ||= (async () => {
    try {
      let list = await readOutbox();
      if (!list.length) return;
      const keep = [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (Date.now() - item.at > OUTBOX_MAX_AGE_MS) continue;
        const body = { ...item.body, ago: Math.max(0, Math.round((Date.now() - item.at) / 1000)) };
        if (item.path === '/v1/match' && !body.mid) delete body.nick;
        let r;
        try {
          r = await fetch(CHRONIK + item.path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), mode: 'cors', credentials: 'omit' });
        } catch {
          keep.push(...list.slice(i));
          break;
        }
        if (r.status >= 500 || r.status === 429) { keep.push(...list.slice(i)); break; }
        if (body.mid) await forgetHanded(body.mid);
        if (r.status === 200 && item.path === '/v1/match') {
          const d = await r.json().catch(() => null);
          if (d && Number.isInteger(d.rank)) tell({ t: 'record', game: body.game, rank: d.rank, score: d.score });
        }
      }
      // reports queued while this ran stay too
      const now = await readOutbox();
      list = [...keep, ...now.slice(list.length)];
      await writeOutbox(list);
    } finally {
      flushing = null;
      tell();
    }
  })();
  return flushing;
}

self.addEventListener('sync', (e) => { if (e.tag === 'ph-outbox') e.waitUntil(flush()); });

async function refillSpares(index) {
  try {
    const want = new Set(Object.keys(state.games).map((id) => index.games[id]?.chronik).filter(Boolean));
    let changed = false;
    for (const game of Object.keys(state.spares)) if (!want.has(game)) { delete state.spares[game]; changed = true; }
    for (const game of want) {
      const list = (state.spares[game] || []).filter((s) => Date.now() - s.at < SPARE_MAX_AGE_MS);
      while (list.length < SPARES) {
        const r = await fetch(`${CHRONIK}/v1/match/spare`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, game }), mode: 'cors', credentials: 'omit' });
        if (r.status !== 200) break;
        const { mid } = await r.json();
        if (typeof mid !== 'string' || !/^[a-f0-9]{32}$/.test(mid)) break;
        list.push({ mid, at: Date.now() });
      }
      state.spares[game] = list;
      changed = true;
    }
    if (changed) await saveState();
  } catch { /* next time */ }
}

// ---------- talking to the pages ----------

async function status() {
  await loadState();
  const out = await readOutbox();
  const games = {};
  for (const [id, g] of Object.entries(state.games)) if (id !== '_core') games[id] = { bytes: g.bytes };
  return { t: 'status', games, busy, error: lastError, queued: out.length };
}
async function tell(extra) {
  const msg = extra || await status();
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage(msg);
}

self.addEventListener('message', (e) => {
  const d = e.data || {};
  const reply = async () => e.source?.postMessage(await status());
  let job;
  if (d.t === 'save' && typeof d.id === 'string') job = save(d.id);
  else if (d.t === 'remove' && typeof d.id === 'string') job = remove(d.id);
  else if (d.t === 'hello') { job = reply(); if (d.online) poke(); }
  else if (d.t === 'check') job = check(true);
  else if (d.t === 'sizes') job = sizes().then((games) => e.source?.postMessage({ t: 'sizes', games }));
  if (job) e.waitUntil(job);
});
