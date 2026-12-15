#!/usr/bin/env node
// Browser smoke test for one built game: serves its dist like puddlehold.com would, opens the
// game in headless Chrome, starts a solo match, does one action and checks that nothing broke.
// Usage: node scripts/smoke.mjs <game> [distDir]
//        node scripts/smoke.mjs phone [survivorDist] [name ...]   (the phone games, all by default)
// Needs playwright-core (CI installs it in a temp dir; locally playwright works too) and a
// Chrome/Chromium: CHROME_PATH, default /usr/bin/google-chrome.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Runners are 1.2 to 4 times slower than a dev machine (Lords: 11.6 s to its view on the first CI run).
const READY_MS = 40_000; // menu / match must show within this
const RUN_MS = 3_000; // how long the match keeps running before the frame check
const MIN_FRAMES = 15; // rAF callbacks needed in RUN_MS (a 60 fps page makes ~180)

// Per game: public path (as on puddlehold.com), handover query that starts a solo match, a ready
// check for the menu and one for the running match (functions run in the page, self-contained
// because the pages' CSP forbids string evaluation) and one action.
// A game without a stable global is checked through its DOM, so a hook change does not break the test.
const press = async (page, key, ms = 600) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
const clickCanvas = async (page, sel = 'canvas') => {
  const b = await page.locator(sel).first().boundingBox();
  if (b) await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
};
// ?play=solo of Siege and Schlammschlacht stops at the hero choice: pick the first hero, press start.
const pickHero = async (page) => {
  await page.locator('#heroes:not(.hidden) .hero-card').first().click({ timeout: READY_MS });
  await page.locator('#btn-start:not([disabled])').click({ timeout: READY_MS });
};
const GAMES = {
  siege: {
    base: '/siege/', query: '?play=solo', start: pickHero,
    menu: () => { const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }; return v('menu') || !!window.__fs; },
    match: () => { const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }; return window.__fs?.app?.session != null && !v('menu'); },
    action: async (page) => { await press(page, 'd'); await clickCanvas(page); },
  },
  lords: {
    base: '/lords/', query: '?auto=1',
    menu: () => !!window.__rts,
    match: () => window.__rts?.ui?.playing === true && window.__rts.world.ents.size > 0,
    // The two Lords blockers were a freeze when placing a building: place one with a worker.
    action: async (page) => {
      const res = await page.evaluate(() => {
        const { world: w, ui, input } = window.__rts;
        const all = [...w.ents.values()];
        const worker = all.find((e) => e.own && e.kind === 'u' && e.def.worker);
        const hall = all.find((e) => e.own && e.kind === 'b' && e.type === 'hall');
        if (!worker || !hall) return 'no worker or hall';
        ui.selected = new Set([worker.id]);
        let spot = null;
        for (let r = 4; r < 14 && !spot; r++) {
          for (let a = 0; a < 24 && !spot; a++) {
            const tx = Math.round(hall.x + Math.cos((a / 24) * 6.283) * r - 1.5), ty = Math.round(hall.y + Math.sin((a / 24) * 6.283) * r - 1.5);
            if (w.buildable('barracks', tx, ty, 3)) spot = { tx, ty };
          }
        }
        if (!spot) return 'no free building spot';
        ui.placing = { type: 'barracks', tx: spot.tx, ty: spot.ty, fac: w.myFac };
        input.place(false);
        return ui.placing === null ? 'sent' : 'rejected';
      });
      if (res !== 'sent') throw new Error(`building placement not possible: ${res}`);
      // the order goes to the local server; the new site must show up in the world
      await page.waitForFunction(() => [...window.__rts.world.ents.values()].some((e) => e.own && e.kind === 'b' && !e.done), null, { timeout: 5000 }).catch(() => { throw new Error('placed building never appeared in the world'); });
    },
  },
  moba: {
    base: '/moba/', query: '?play=bots', start: pickHero,
    menu: () => { const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }; return v('menu') || !!window.__fs; },
    match: () => { const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }; return window.__fs?.app != null && !v('menu'); },
    action: async (page) => { await press(page, 'd'); await clickCanvas(page); },
  },
  maze: {
    // ?play=zaun ends at the hero choice: pick the first hero.
    base: '/zaun/', query: '?play=zaun',
    start: async (page) => { await page.locator('button.hc').first().click({ timeout: READY_MS }); },
    menu: () => !!document.querySelector('canvas'),
    match: () => { const e = document.getElementById('heroSel'); return !!e && !!e.offsetParent && ![...document.querySelectorAll('button.hc')].some((b) => b.offsetParent); },
    action: async (page) => { await clickCanvas(page); },
  },
  survivor: {
    base: '/survivor/', query: '?play=daily',
    menu: () => !!document.getElementById('menu'),
    match: () => { const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }; return v('hud'); },
    action: async (page) => { await press(page, 'd'); await clickCanvas(page, '#game'); },
  },
  gaul: {
    // ?play skips the title card: ride the market horse a bit
    base: '/gaul/', query: '?play=1',
    menu: () => !!window.__gaul,
    match: () => !!window.__gaul && !document.getElementById('hud').classList.contains('hidden'),
    action: async (page) => { await press(page, 'd'); },
  },
  raid: {
    // ?play=solo ends at the hero slots on a fresh profile: create a hero, start the first act.
    base: '/landeunter/', query: '?play=solo',
    start: async (page) => {
      await page.locator('.slot-card:not(.filled) button.btn:not(.small)').first().click({ timeout: READY_MS });
      await page.locator('.looks').waitFor({ timeout: READY_MS });
      await page.locator('.panel input[type=text]').fill('Smoke');
      await page.locator('.panel .row button.btn:not(.small)').first().click();
      await page.locator('.act-card.act-now').click({ timeout: READY_MS });
    },
    menu: () => !!document.querySelector('canvas'),
    match: () => !!document.querySelector('canvas') && !document.querySelector('.camp-body, .title-screen, .looks'),
    action: async (page) => { await press(page, 'd'); },
  },
};

// Phone games: code in games/survivor/client/<name>/, public at /<name>/ with a <base> back to
// /survivor/<name>/ (scripts/phone-games.sh). Checked upright at phone size with touch: tap the
// start button, wait until it is gone, tap the middle of the game.
// The list is the one phone-games.sh publishes, so a new phone game is checked as well.
const PHONE_GAMES = (fs.readFileSync(path.join(root, 'scripts', 'phone-games.sh'), 'utf8').match(/^games="([^"]*)"/m)?.[1] || '').split(/\s+/).filter(Boolean);
const PHONE_VIEW = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
// Start buttons, the first visible one counts: a game's own (gulp: offline, not the online button;
// rumpel and stau until they use the shared window), then the shared start window (css/phone.css).
const PHONE_START = { gulp: ['#btnSolo'], rumpel: ['.btn.big'], stau: ['#modalOk'] };
const SHARED_START = '.hpanel .hbtns .phm-big';
const tapMiddle = async (page) => {
  const c = page.locator('canvas:visible').first();
  const b = (await c.count()) ? await c.boundingBox() : null;
  const v = page.viewportSize();
  await page.touchscreen.tap(b ? b.x + b.width / 2 : v.width / 2, b ? b.y + b.height / 2 : v.height / 2);
};
const phoneGame = (name) => {
  const starts = [...(PHONE_START[name] || []), SHARED_START];
  return {
    base: `/${name}/`, query: '', view: PHONE_VIEW, runMs: 2000,
    menu: [(sels) => {
      const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      return sels.some((s) => [...document.querySelectorAll(s)].some(vis));
    }, starts],
    start: async (page) => {
      await page.evaluate((sels) => {
        const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
        for (const s of sels) { const e = [...document.querySelectorAll(s)].find(vis); if (e) { e.setAttribute('data-smoke-start', ''); return; } }
      }, starts);
      await page.locator('[data-smoke-start]').first().tap({ timeout: READY_MS });
    },
    // the start button is gone (hidden, or the window was rebuilt without it)
    match: () => { const b = document.querySelector('[data-smoke-start]'); return !b || b.getClientRects().length === 0; },
    // rumpel opens its shop first; the fight runs the game's animation loop
    action: name === 'rumpel'
      ? async (page) => { const f = page.locator('#fight:visible'); if (await f.count()) await f.first().tap(); else await tapMiddle(page); }
      : tapMiddle,
  };
};

// Console errors that are expected on a static localhost copy (matched on the message text).
const CONSOLE_ALLOW = [
  // optional server probes: the room list, online count and Chronik only exist on the real server
  /Failed to load resource.*(404|405|501)/,
  // P2P broker (PeerJS / trystero relays) is not reachable or not wanted in CI
  /WebSocket connection to 'wss?:\/\/(?!127\.0\.0\.1|localhost)/,
  /(peerjs|trystero)/i,
];
// Same-origin requests that may answer >= 400 (optional server probes, see above).
const REQUEST_ALLOW = [/\/api\//, /^\/chronik\.json$/, /^\/favicon\.ico$/];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.wasm': 'application/wasm',
};

// mounts: [url prefix, directory]; pages: exact path -> HTML (a phone game's public index)
function serve(mounts, pages = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    const html = pages[p] ?? pages[p.replace(/index\.html$/, '')];
    if (html !== undefined) {
      const buf = Buffer.from(html);
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store', 'content-length': buf.length });
      res.end(buf);
      return;
    }
    for (const [prefix, dir] of mounts) {
      if (!p.startsWith(prefix)) continue;
      let f = path.join(dir, p.slice(prefix.length));
      if (!f.startsWith(dir)) break;
      try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch { /* 404 below */ }
      fs.readFile(f, (err, buf) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'content-length': buf.length });
        res.end(buf);
      });
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function loadChromium() {
  const req = createRequire(import.meta.url);
  for (const name of ['playwright-core', 'playwright']) {
    try { return req(name).chromium; } catch { /* try next */ }
  }
  // CI installs playwright-core beside the script in a temp dir (NODE_PATH or cwd)
  for (const base of [process.cwd(), process.env.SMOKE_MODULES].filter(Boolean)) {
    try { return createRequire(path.join(base, 'x.js'))('playwright-core').chromium; } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (npm i --no-save playwright-core@<version>)');
}

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} did not answer within ${ms} ms (page frozen?)`)), ms))]);

// One game in its own browser context: problems found, timings, OK or FAIL line.
async function checkGame(browser, origin, game, cfg) {
  const problems = [];
  const fail = (m) => { if (!problems.includes(m)) problems.push(m); };
  let requests = 0, bytes = 0;
  const t0 = Date.now();
  let tMenu = 0, tMatch = 0;

  const ctx = await browser.newContext({ ...(cfg.view || { viewport: { width: 1280, height: 720 } }), locale: 'en-US' });
  try {
    const page = await ctx.newPage();
    // count animation frames the game really runs (its own rAF callbacks)
    await page.addInitScript(() => {
      window.__smokeFrames = 0;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((t) => { window.__smokeFrames++; cb(t); });
    });
    // the test stays hermetic: nothing leaves the machine
    await page.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname), (r) => r.abort());
    page.on('pageerror', (e) => fail(`uncaught page error: ${(e && e.stack) || e}`.split('\n').slice(0, 4).join(' | ')));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      const loc = m.location()?.url || '';
      if (loc && !loc.startsWith(origin)) return; // blocked outside request (the route above)
      if (CONSOLE_ALLOW.some((re) => re.test(text))) return;
      fail(`console.error: ${text.slice(0, 300)}`);
    });
    page.on('response', (r) => {
      requests++;
      const u = new URL(r.url());
      if (u.origin !== origin) return;
      const h = r.headers();
      bytes += Number(h['content-length'] || 0);
      // SMOKE_URLS=<file>: list every same-origin path the game loaded (offline file lists)
      if (process.env.SMOKE_URLS) fs.appendFileSync(process.env.SMOKE_URLS, `${game}\t${u.pathname}\n`);
      if (r.status() >= 400 && !REQUEST_ALLOW.some((re) => re.test(u.pathname))) fail(`HTTP ${r.status()} for ${u.pathname}`);
    });
    page.on('requestfailed', (r) => {
      const u = new URL(r.url());
      if (u.origin === origin) fail(`request failed: ${u.pathname} (${r.failure()?.errorText})`);
    });
    page.on('crash', () => fail('page crashed'));

    // check: a page function, or [function, argument]
    const wait = async (check, what) => {
      const [fn, arg] = Array.isArray(check) ? check : [check, null];
      try { await page.waitForFunction(fn, arg, { timeout: READY_MS, polling: 100 }); }
      catch (e) { fail(`${what} not ready within ${READY_MS / 1000} s${/Timeout/.test(e.message) ? '' : ` (${e.message.split('\n')[0]})`}`); return false; }
      return true;
    };

    await page.goto(`${origin}${cfg.base}${cfg.query}`, { waitUntil: 'domcontentloaded' });
    let ok = await wait(cfg.menu, 'menu');
    tMenu = Date.now() - t0;
    if (ok && cfg.start) {
      try { await withTimeout(cfg.start(page), READY_MS, 'game start'); }
      catch (e) { fail(`start failed: ${e.message.split('\n')[0]}`); ok = false; }
    }
    if (ok) ok = await wait(cfg.match, 'match');
    tMatch = Date.now() - t0;
    if (ok) {
      try { await withTimeout(cfg.action(page), 15_000, 'game action'); }
      catch (e) { fail(`action failed: ${e.message}`); }
      try {
        const runMs = cfg.runMs || RUN_MS;
        const f0 = await withTimeout(page.evaluate(() => window.__smokeFrames), 5000, 'page');
        await page.waitForTimeout(runMs);
        const f1 = await withTimeout(page.evaluate(() => window.__smokeFrames), 5000, 'page');
        if (f1 - f0 < MIN_FRAMES) fail(`only ${f1 - f0} frames in ${runMs / 1000} s, the game loop is stuck`);
      } catch (e) { fail(e.message); }
    }
    await page.waitForTimeout(300); // let late errors surface
    if (process.env.SMOKE_SHOT) await page.screenshot({ path: process.env.SMOKE_SHOT.replace(/(\.\w+)$/, `-${game}$1`) }).catch(() => {});
  } finally {
    // a frozen page can keep its context from closing; the browser goes at the end anyway
    await withTimeout(ctx.close(), 10_000, 'browser context').catch(() => {});
  }

  const s = (ms) => (ms / 1000).toFixed(1);
  const line = `smoke ${game}: menu ${s(tMenu)} s, match ${s(tMatch)} s, ${requests} requests, ${(bytes / 1048576).toFixed(1)} MB`;
  if (problems.length) {
    console.error(`${line}\nFAIL ${game}:`);
    for (const p of problems) console.error(`  - ${p}`);
    return false;
  }
  console.log(`${line}, OK`);
  return true;
}

async function main() {
  const [game, distArg, ...names] = process.argv.slice(2);
  // /v6/ and /assets/ (shared fonts and images) sit in the site root on puddlehold.com
  const shared = [['/v6/', path.join(root, 'v6')], ['/assets/', path.join(root, 'assets')]];
  let list, mounts;
  const pages = {};
  if (game === 'phone') {
    const dist = path.resolve(distArg || path.join(root, 'games', 'survivor', 'dist'));
    if (!PHONE_GAMES.length) { console.error('smoke phone: no games="..." list in scripts/phone-games.sh'); process.exit(2); }
    const pick = names.length ? names : PHONE_GAMES;
    for (const n of pick) {
      if (!PHONE_GAMES.includes(n)) { console.error(`smoke phone: unknown game ${n} (${PHONE_GAMES.join(', ')})`); process.exit(2); }
      const f = path.join(dist, n, 'index.html');
      if (!fs.existsSync(f)) { console.error(`smoke ${n}: no ${f}`); process.exit(2); }
      // the public page: the game's index with a <base> back to its folder, as phone-games.sh writes it
      const html = fs.readFileSync(f, 'utf8');
      if (!html.includes('<head>')) { console.error(`smoke ${n}: ${f} has no <head> for the <base> (phone-games.sh would fail too)`); process.exit(1); }
      pages[`/${n}/`] = html.replace('<head>', `<head>\n  <base href="/survivor/${n}/">`);
    }
    mounts = [...shared, ['/survivor/', dist]];
    list = pick.map((n) => [n, phoneGame(n)]);
  } else {
    const cfg = GAMES[game];
    if (!cfg) { console.error(`usage: smoke.mjs <${Object.keys(GAMES).join('|')}|phone> [distDir]`); process.exit(2); }
    const dist = path.resolve(distArg || path.join(root, 'games', game, 'dist'));
    if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error(`smoke ${game}: no ${dist}/index.html`); process.exit(2); }
    mounts = [...shared, [cfg.base, dist]];
    list = [[game, cfg]];
  }
  // last resort: a frozen page can make the browser shut down hang
  const limit = 60 + list.length * 120;
  setTimeout(() => { console.error(`smoke: overall timeout (${limit} s)`); process.exit(1); }, limit * 1000).unref();

  const server = await serve(mounts, pages);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const chromium = await loadChromium();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  let failed = 0;
  try {
    for (const [name, cfg] of list) if (!(await checkGame(browser, origin, name, cfg))) failed++;
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  if (list.length > 1) console.log(`smoke ${game}: ${list.length - failed} of ${list.length} OK`);
  process.exit(failed ? 1 : 0); // an open keep-alive socket or helper process must not keep CI waiting
}

main().catch((e) => { console.error(`smoke: ${e.stack || e}`); process.exit(1); });
