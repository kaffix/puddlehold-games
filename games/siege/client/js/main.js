// Entry point: menu flow, game session lifecycle and the render loop.
import { HEROES, PLAYER_COLORS } from '../shared/data.js';
import { loadLang, savedLang, applyDom, t, currentLang } from './i18n.js';
import { OnlineConnection, LocalConnection } from './net.js';
import { joinP2P } from './p2p.js';
import { unlockAudio, playEvents, isMuted, startMusic, stopMusic, setMusicIntensity, toggleMusic, toggleMute, getVolumes, setVolume, updateListener, hookUiSounds, setBackgroundAudio } from './audio.js';
import { FLAG, MAX_PLAYERS } from '../shared/game.js';
import { MUTATORS, MUTATOR_CATS, validateMutators, ablassOf } from '../shared/relics.js';
import { iconInto } from './ui/icons.js';
import { ClientState } from './state.js';
import { Renderer } from './render/renderer.js';
import { HurtEdge } from './render/hurt.js';
import { Hud, escapeHtml, drawPortrait } from './ui/hud.js';
import { Input } from './input.js';
import { MouseLock } from './mouselock.js';
import { getSprite } from './render/sprites.js';
import { loadAssets, onAssets, assetsReady, assetsReadyAt, assetBytes, asset, pendingAssets, wantAssets, startPrefetch, whenLoaded, PRIORITY } from './render/assets.js';
import { blit } from './render/draw.js';
import { STYLE } from './render/style.js';
import { reportMatch, clearLegacy, submitScore, initPresence, startPresence, startMatch, stopPresence, loadApi } from './chronik.js';
import { announceRoom } from './rooms.js';
import { readJoinLink, cleanJoinUrl } from './joinlink.js';
import { randomRoomName, cleanRoomName, randomRoomId } from './lobbynames.js';
import { mountLobby, readHandover } from '../vendor/puddlehold-lobby/lobby.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'heroes', 'end'];
const ROOMS_POLL_MS = 10_000;

const app = {
  mode: 'single',
  hero: null,
  // Sünden-Katalog: picked mutators, at most one per category.
  mutators: [],
  session: null,
  // True on static hosting: multiplayer runs browser to browser instead of via the server.
  p2p: false,
  // Multiplayer plan for the hero screen: { as: 'host' | 'guest', room, title, pw }.
  intent: null,
  // Rooms of the local Node server (npm start, Electron); null when it has no list.
  rooms: null,
  // Difficulty picked under the lobby's modes (applies to a new room and to playing alone).
  diff: 'normal',
  // The Puddlehold lobby on the menu screen (mountLobby).
  menuUi: null,
};

function showScreen(id) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
}

function savePref(k, v) {
  try { localStorage.setItem(`fs.${k}`, v); } catch { /* ignore */ }
}

function loadPref(k, d) {
  try { return localStorage.getItem(`fs.${k}`) ?? d; } catch { return d; }
}

async function setLang(l) {
  await loadLang(l);
  applyDom();
  $('btn-lock').title = t(app.mouseLock?.locked ? 'hud.lockOff' : 'hud.lockOn');
  renderHeroGrid();
  renderSins();
  app.menuUi?.update();
  app.menu?.refresh();
  app.sys?.refresh();
  refreshOnline();
}

// Background renderer animates the world behind the menu.
let bgRenderer = null;

// Compact grid: every hero fits on one screen. The card shows portrait, name and role;
// attributes and abilities of the hovered (or else the selected) hero sit in the side panel.
function heroPortrait(key, size) {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  cv.style.width = cv.style.height = `${size}px`;
  // The card shows the same painted portrait as the HUD, so the hero looks alike everywhere; the
  // sheet figure only without one (none while its sheet is on its way).
  const photo = asset(`portrait_${key}`);
  if (photo) { drawPortrait(cv, null, photo, size); return cv; }
  const img = getSprite(key, PLAYER_COLORS[0]);
  if (!img) return cv;
  const sc = (1.55 / (img.ss || 1)) * (size / 120);
  blit(cv.getContext('2d'), img, size / 2 - img.ax * sc, size * 0.93 - img.ay * sc, img.width * sc, img.height * sc);
  return cv;
}

function renderHeroDetail(key) {
  const box = $('hero-detail');
  if (!key || !HEROES[key]) {
    box.innerHTML = `<p class="muted">${t('select.pick')}</p>`;
    return;
  }
  const h = HEROES[key];
  box.innerHTML = `
    <h3>${t(`hero.${key}.name`)}</h3>
    <div class="role">${t(`hero.${key}.role`)}</div>
    <div class="attr">${t(`attr.${h.primary}Long`)} · ${t('attr.str')} ${h.str} / ${t('attr.agi')} ${h.agi} / ${t('attr.int')} ${h.int}</div>
    ${h.party ? `<div class="party-tag">${t('hero.partyTag')}</div>` : ''}
    ${h.abilities.map((a, i) => `<div class="ab"><b>${'QWER'[i]} · ${t(`ability.${a}.name`)}</b>: ${t(`ability.${a}.desc`)}</div>`).join('')}
  `;
}

function renderHeroGrid() {
  const grid = $('hero-grid');
  grid.innerHTML = '';
  for (const key of Object.keys(HEROES)) {
    const card = document.createElement('div');
    card.className = `hero-card ${app.hero === key ? 'selected' : ''}`;
    card.appendChild(heroPortrait(key, 128));
    card.insertAdjacentHTML('beforeend', `
      <h3>${t(`hero.${key}.name`)}</h3>
      <div class="role">${t(`hero.${key}.role`)}</div>
      ${HEROES[key].party ? `<div class="party-mark" title="${escAttr(t('hero.partyTag'))}">${escapeHtml(t('hero.partyShort'))}</div>` : ''}
    `);
    // Hover preview only for a real mouse: on touch the tap selects, and a preview fired by the
    // tap must not change the panel under the finger before the click lands.
    card.onpointerenter = (e) => { if (e.pointerType === 'mouse') renderHeroDetail(key); };
    card.onpointerleave = (e) => { if (e.pointerType === 'mouse') renderHeroDetail(app.hero); };
    card.onclick = () => {
      app.hero = key;
      wantAssets(key, PRIORITY.OWN);
      savePref('hero', key);
      $('btn-start').disabled = false;
      renderHeroGrid();
    };
    grid.appendChild(card);
  }
  renderHeroDetail(app.hero);
  $('btn-start').disabled = !app.hero;
}

function loadMutators() {
  let list = [];
  try { list = JSON.parse(loadPref('mutators', '[]')); } catch { /* ignore */ }
  return validateMutators(list);
}

// One radio group per category, so the 1-1-1 rule holds by construction.
// Sünden-Katalog: one column per category (so the 1-1-1 rule holds by construction), short
// buttons, and the text of the hovered or last picked sin in a fixed-size box below.
function sinDetail(k) {
  const box = $('sins-detail');
  if (!k) { box.innerHTML = `<span class="muted">${escapeHtml(t('sins.intro'))}</span>`; return; }
  box.innerHTML = `<b>${escapeHtml(t(`mut.${k}.name`))}</b> · <span class="ab">${escapeHtml(t('sins.ablass', { v: Math.round(MUTATORS[k].ablass * 100) }))}</span><br>${escapeHtml(t(`mut.${k}.d`))}`;
  iconInto(box, `mut_${k}`);
}

function renderSins(shown = null) {
  const box = $('sins-cats');
  box.innerHTML = '';
  for (const cat of MUTATOR_CATS) {
    const sec = document.createElement('div');
    sec.className = 'sins-cat';
    box.appendChild(sec);
    const h = document.createElement('h4');
    h.textContent = t(`sins.cat.${cat}`);
    sec.appendChild(h);
    const cur = app.mutators.find((k) => MUTATORS[k].cat === cat) || null;
    const keys = [null, ...Object.keys(MUTATORS).filter((k) => MUTATORS[k].cat === cat)];
    for (const k of keys) {
      const b = document.createElement('button');
      b.className = `btn sin${k === cur ? ' active' : ''}`;
      b.dataset.mut = k || '';
      b.innerHTML = k
        ? `<span class="nm">${escapeHtml(t(`mut.${k}.name`))}</span><span class="ab">+${Math.round(MUTATORS[k].ablass * 100)} %</span>`
        : `<span class="nm">${escapeHtml(t('sins.none'))}</span>`;
      b.onclick = () => pickMutator(cat, k);
      // Preview on mouse hover only; a tap picks the sin and shows its text.
      b.onpointerenter = (e) => { if (e.pointerType === 'mouse') sinDetail(k); };
      b.onpointerleave = (e) => { if (e.pointerType === 'mouse') sinDetail(app.sinShown); };
      sec.appendChild(b);
      // Drawn once in the page, where the icon's shown size can be measured.
      if (k) iconInto(b, `mut_${k}`);
    }
  }
  app.sinShown = shown;
  sinDetail(shown);
  const mult = ablassOf(app.mutators);
  app.menuUi?.update();
  $('sins-total').textContent = `×${mult.toFixed(2).replace(/0$/, '')}`;
}

function pickMutator(cat, key) {
  const rest = app.mutators.filter((k) => MUTATORS[k].cat !== cat);
  app.mutators = validateMutators(key ? [...rest, key] : rest);
  savePref('mutators', JSON.stringify(app.mutators));
  renderSins(key);
}

// The menu is the Puddlehold lobby (client/vendor/puddlehold-lobby): modes, open rooms of every
// game from the Chronik, and the chat. The local Node server (npm start, Electron) has no Chronik,
// so its own rooms are listed under the lobby instead. Running games take new players.
async function refreshRooms() {
  if (app.p2p) return;
  try {
    const res = await fetch('api/rooms');
    app.rooms = (await res.json()).map((r) => ({ room: r.code, n: r.players, max: MAX_PLAYERS, run: !r.over }));
  } catch {
    app.rooms = null;
  }
  app.menuUi?.update();
}

const escAttr = (s) => escapeHtml(String(s)).replace(/"/g, '&quot;');
const multText = () => { const m = ablassOf(app.mutators); return m > 1 ? ` ×${m.toFixed(2).replace(/0$/, '')}` : ''; };

// Under the lobby's modes: difficulty and the Sünden-Katalog, as before in the "new game" box.
function menuExtra() {
  const opts = ['easy', 'normal', 'hard'].map((k) => `<option value="${k}"${k === app.diff ? ' selected' : ''}>${escapeHtml(t(`diff.${k}`))}</option>`).join('');
  return `<div class="menu-opts"><label class="menu-opt"><span>${escapeHtml(t('menu.difficulty'))}</span><select id="sel-diff">${opts}</select></label>`
    + `<button type="button" class="phl-btn menu-sins" data-menu="sins">${escapeHtml(t('sins.button'))}<b>${multText()}</b></button></div>`;
}

const touchOnly = () => !!window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(pointer: fine)').matches;

// Under the lobby: on a phone the note that the game is made for the PC, then the local
// server's own games (only there).
function menuFoot() {
  const pc = touchOnly() ? `<p class="muted small menu-pc">${escapeHtml(t('menu.pcHint'))}</p>` : '';
  if (app.p2p || !Array.isArray(app.rooms)) return pc;
  const rows = app.rooms.filter((r) => r.n < r.max).map((r) => `<button type="button" class="phl-btn" data-menu="srv" data-room="${escAttr(r.room)}">${escapeHtml(r.room)} · ${r.n}/${r.max}</button>`).join(' ');
  return `${pc}<div class="menu-server"><b>${escapeHtml(t('lobby.server'))}</b> ${rows || `<span class="muted">${escapeHtml(t('lobby.none'))}</span>`}</div>`;
}

// The lobby's actions: a room of this game, a new room, a mode alone.
function enterRoom({ room, pw }) {
  joinRoom({ room, name: '' }, pw);
}

function createRoom({ title, pw, max }) {
  title = cleanRoomName(title) || randomRoomName(currentLang());
  app.mode = 'multi';
  app.intent = { as: 'host', room: randomRoomId(), title, pw: String(pw || '').slice(0, 24), max };
  toHeroes();
}

function playSolo() {
  app.mode = 'single';
  app.intent = null;
  toHeroes();
}

function joinRoom(r, pw) {
  app.mode = 'multi';
  app.intent = { as: 'guest', room: r.room, title: r.name || r.room, pw: String(pw || '').slice(0, 24) };
  toHeroes();
}

// "N players in Puddlehold right now" above the lobby, from the Chronik presence count.
async function refreshOnline() {
  try {
    const api = await loadApi();
    if (!api) return;
    const r = await fetch(`${api}/v1/presence`);
    const n = r.ok ? ((await r.json())?.online | 0) : 0;
    app.menuUi?.setOnline(n >= 1 ? n : null);
  } catch { /* no count shown */ }
}

function wireMenu() {
  app.diff = ['easy', 'normal', 'hard'].includes(loadPref('diff', 'normal')) ? loadPref('diff', 'normal') : 'normal';
  // The sprite set and skin are baked at load: a new choice is saved and the page reloaded.
  app.hero = loadPref('hero', null);
  if (app.hero && !HEROES[app.hero]) app.hero = null;
  // A hero is always picked (menu draft A): the main button never sits there disabled.
  if (!app.hero) app.hero = Object.keys(HEROES)[0];
  // The player's own hero is the first figure group a lazy style fetches.
  if (app.hero) wantAssets(app.hero, PRIORITY.OWN);
  app.mutators = loadMutators();
  renderSins();
  $('sins-close').onclick = $('sins-done').onclick = () => $('sins').classList.add('hidden');
  $('sins').onclick = (e) => { if (e.target === $('sins')) $('sins').classList.add('hidden'); };
  // Controls the game adds to the lobby (menuExtra, menuFoot); the lobby redraws them itself.
  const root = $('menu-lobby');
  root.addEventListener('change', (e) => {
    if (e.target.id !== 'sel-diff') return;
    app.diff = ['easy', 'normal', 'hard'].includes(e.target.value) ? e.target.value : 'normal';
    savePref('diff', app.diff);
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]');
    if (!b) return;
    if (b.dataset.menu === 'sins') { $('sins').classList.remove('hidden'); renderSins(); }
    if (b.dataset.menu === 'srv') joinRoom({ room: b.dataset.room, name: '' }, '');
  });
  clearLegacy();
  $('btn-back').onclick = () => { showScreen('menu'); app.menuUi?.refresh(); };
  $('btn-start').onclick = () => startGame();
  $('btn-again').onclick = () => { endSession(); showScreen('menu'); };
}

function toHeroes() {
  alertMenu('');
  $('connect-error').textContent = '';
  renderHeroGrid();
  showScreen('heroes');
}

// Stable id of this browser. The host keeps the hero of a player who left under it, so
// joining the same room again (even after closing the tab) brings the hero back.
function playerKey() {
  let k = loadPref('playerKey', '');
  if (!/^[a-z0-9-]{8,40}$/.test(k)) {
    k = (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).toLowerCase();
    savePref('playerKey', k);
  }
  // Per-tab id: survives a reload of this tab, differs between two tabs of one browser.
  let tab = '';
  try {
    tab = sessionStorage.getItem('fs.tab') || '';
    if (!/^[a-z0-9]{6,12}$/.test(tab)) {
      tab = Math.random().toString(36).slice(2, 10).padEnd(6, '0');
      sessionStorage.setItem('fs.tab', tab);
    }
  } catch { /* storage blocked: key without tab part */ }
  return tab ? `${k}.${tab}` : k;
}

async function startGame() {
  const name = loadPref('name', '').trim() || t('menu.defaultName');
  const difficulty = app.diff;
  const it = app.intent || {};
  const opts = { room: it.room, as: it.as, pw: it.pw, title: it.title, max: it.max, name, hero: app.hero, difficulty, mutators: [...app.mutators], key: playerKey() };
  $('btn-start').disabled = true;
  // The match starts once the world and the own hero are drawn from sprites, with the share
  // loaded on the start button meanwhile (a slow line showed an empty field before).
  const label = $('btn-start').textContent;
  await whenLoaded([app.hero], { onProgress: (p) => { if (p < 1) $('btn-start').textContent = t('select.loading', { p: Math.round(p * 100) }); } });
  $('btn-start').textContent = label;
  $('connect-error').textContent = app.mode === 'multi' && app.p2p ? t('menu.p2pConnecting') : '';
  try {
    if (app.mode === 'multi' && app.p2p) {
      let res;
      try {
        res = await joinP2P(opts);
      } catch (e) {
        // A clash of random room ids: try once more under a fresh one.
        if (e.message !== 'taken' || opts.as !== 'host') throw e;
        opts.room = app.intent.room = randomRoomId();
        res = await joinP2P(opts);
      }
      const { conn, welcome } = res;
      $('connect-error').textContent = '';
      beginSession(conn, welcome);
      return;
    }
    const conn = app.mode === 'single'
      ? new LocalConnection()
      : new OnlineConnection(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    const welcome = await conn.start(opts);
    beginSession(conn, welcome);
  } catch (err) {
    const key = String(err.message || '').startsWith('err.') ? err.message : 'err.connect';
    $('btn-start').disabled = false;
    // A wrong password, a vanished game or another version sends the guest back to the lobby
    // with the note; a locked game (also one reached by an invite link) gets its password field there.
    if (it.as === 'guest' && (key === 'err.password' || key === 'err.gameGone' || key === 'err.version')) {
      showScreen('menu');
      alertMenu(t(key));
      if (key === 'err.password') app.menuUi?.askPassword(it.room, it.title === it.room ? '' : it.title);
      return;
    }
    $('connect-error').textContent = t(key);
  }
}

function beginSession(conn, welcome) {
  if (bgRenderer) bgRenderer = null;
  showScreen(null);
  const state = new ClientState();
  const renderer = new Renderer($('game'));
  const send = (msg) => conn.send(msg);
  const hud = new Hud({
    send,
    onCameraJump: (x, y) => { renderer.cam.follow = false; renderer.cam.x = x; renderer.cam.y = y; },
    onAbilityClick: (i) => input.armAbility(i),
  });
  const input = new Input({
    canvas: $('game'), renderer, state, send, hud,
    onPause: () => togglePause(),
    isChatOpen: () => document.activeElement === $('chat-input'),
    openChat: () => openChat(),
  });
  // A guest plays at the room's difficulty, not at the one picked in their own menu.
  const session = { conn, state, renderer, hud, input, welcome, running: true, lastSnap: 0, paused: false, diff: welcome.difficulty || app.diff };
  // A guest's reload lands in the menu: remember the room so it can offer the way back in.
  if (!conn.local && !welcome.host) saveLastRoom({ room: welcome.room, title: cleanRoomName(welcome.title) || welcome.room });
  app.session = session;
  // Now the remaining figures may stream in (the menu only loads the world and the own hero).
  startPrefetch();
  startPresence();
  startMatch();
  // A browser host lists its game as open while it runs and has room (see rooms.js).
  session.title = cleanRoomName(welcome.title) || cleanRoomName(app.intent?.title) || welcome.room;
  if (welcome.host && conn.game) {
    const lock = !!app.intent?.pw;
    session.stopAnnounce = announceRoom(() => (app.session === session && !conn.game.result
      ? { room: welcome.room, name: session.title, n: conn.game.players.size, max: conn.max || MAX_PLAYERS, lock, run: true, mode: 'coop' }
      : null), {
      // The list refused the name (word filter): the game goes on under a harmless one.
      onRefused: () => {
        session.title = randomRoomName(currentLang());
        conn.setTitle?.(session.title);
        showRoomTitle(session.title, welcome.room);
        hud.feed(t('msg.nameRefused', { room: session.title }));
      },
    });
  }
  conn.onTitle = (title) => {
    const clean = cleanRoomName(title);
    if (!clean || clean === session.title) return;
    session.title = clean;
    showRoomTitle(clean, welcome.room);
    hud.feed(t('msg.renamed', { room: clean }));
  };
  hud.show();
  app.sys.el.style.display = '';
  app.sys.refresh();
  showRoomTitle(conn.local ? null : session.title, welcome.room);
  syncMusicButton();
  hud.feed(t(conn.local ? 'msg.welcomeSingle' : 'msg.welcomeMulti', { room: session.title }));
  if (welcome.host) hud.feed(t('msg.p2pHost', { room: session.title }));
  // Touch screens get hints without keys (there is no M, N, J or H to press).
  const touch = touchOnly();
  hud.feed(t(touch ? 'msg.helpHintTouch' : 'msg.helpHint'));
  hud.feed(t(touch ? 'msg.questHintTouch' : 'msg.questHint'));
  hud.feed(t(isMuted() ? (touch ? 'msg.soundOffTouch' : 'msg.soundOff') : touch ? 'msg.soundHintTouch' : 'msg.soundHint'));
  // A tap on the portrait brings the camera back to the hero (touch has no space bar).
  $('portrait').onclick = () => { renderer.cam.follow = true; };
  startMusic();
  setMusicIntensity(0);

  conn.onSnapshot = (snap) => {
    // Game time when this player joined: their report counts from there (late joiners).
    if (session.t0 === undefined) {
      session.t0 = snap.tm || 0;
      // Wave at join: the high score list counts only the waves a late guest played.
      session.w0 = !conn.local && !session.welcome.host ? snap.w || 0 : 0;
    }
    state.apply(snap);
    renderer.addEvents(snap.ev || [], state);
    hud.addEvents(snap.ev || [], conn.pid);
    playEvents(snap.ev || [], renderer.cam, conn.pid);
    session.pendingHud = snap;
    if (snap.res) {
      hud.showEnd(snap.res, snap);
      reportChronik(session, snap.res === 'victory' ? 'win' : 'loss');
      stopPresence();
      saveLastRoom(null);
    }
  };
  // Guests: a host that went quiet gets a notice after 3 s instead of a silently frozen picture.
  conn.onStall = (on) => $('net-stall').classList.toggle('hidden', !on);
  // A lost connection returns to the menu with a note instead of freezing the game.
  let lastError = 'err.disconnected';
  conn.onError = (key) => { lastError = key; };
  conn.onClose = () => {
    if (app.session !== session || session.ended) return;
    // The host left: the guest's game still counts in the Chronik, as an abandoned match.
    if (lastError === 'err.hostLeft') { reportChronik(session, 'quit'); saveLastRoom(null); }
    endSession();
    showScreen('menu');
    alertMenu(t(lastError));
  };

  let last = performance.now();
  let hudAcc = 0;
  let musicAcc = 0;
  const perf = perfMeter();
  const hurtEdge = new HurtEdge();
  const slow = { t: 0, n: 0, bad: 0 };
  const loop = (now) => {
    if (!session.running) { hurtEdge.update(null, 0); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    input.update(dt);
    state.update(dt);
    const me = state.myHero();
    updateListener(me, (id) => state.ents.get(id));
    // A teleport moves the hero far in one step; the camera jumps with it, even if it was panned away.
    if (me && me.jumped) { me.jumped = false; renderer.cam.follow = true; renderer.cam.x = me.x; renderer.cam.y = me.y; }
    if (me && renderer.cam.follow) {
      if (Math.hypot(me.x - renderer.cam.x, me.y - renderer.cam.y) > 12) { renderer.cam.x = me.x; renderer.cam.y = me.y; }
      const k = 1 - Math.exp(-dt * 6);
      renderer.cam.x += (me.x - renderer.cam.x) * k;
      renderer.cam.y += (me.y - renderer.cam.y) * k;
    }
    const t0 = perf ? performance.now() : 0;
    renderer.frame(dt, state, { aim: input.aimPreview() });
    hurtEdge.update(me, dt);
    // Slow machine: a coarser backing store instead of a stuttering game (HerpDerp v6).
    slow.t += dt; slow.n++; if (dt > 0.028) slow.bad++;
    if (slow.t >= 3) { if (slow.bad > slow.n * 0.5) renderer.lowerQuality(); slow.t = slow.n = slow.bad = 0; }
    if (perf) perf.tick(now, performance.now() - t0, state);
    hud.frameTick(dt);
    hudAcc += dt;
    musicAcc += dt;
    if (musicAcc > 0.5) {
      musicAcc = 0;
      setMusicIntensity(battleIntensity(state, me, renderer.cam));
    }
    if (session.pendingHud && hudAcc > 0.1) {
      hudAcc = 0;
      hud.update(session.pendingHud);
      // Guests play with the host's sins: say so once if they differ from the guest's own pick.
      if (!session.sinsNoted && !conn.local && !session.welcome.host) {
        session.sinsNoted = true;
        const mu = session.pendingHud.mu || [];
        if (mu.join() !== app.mutators.join()) {
          hud.feed(mu.length ? t('sins.hostRules', { list: mu.map((k) => t(`mut.${k}.name`)).join(', ') }) : t('sins.hostNone'));
        }
      }
      hud.drawMinimap(state, renderer.cam);
      session.pendingHud = null;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  session.onResize = () => renderer.resize();
  window.addEventListener('resize', session.onResize);
}

// Frame-time readout for reports from real machines (?perf=1): frames per second, the frame
// interval the slowest 5 % exceed, the frames longer than 33 ms in the last 5 s, the renderer's
// own JS time per frame, the figures on screen, decoded sprite memory and groups still to come.
function perfMeter() {
  if (!/[?&]perf=1/.test(location.search)) return null;
  const el = document.createElement('div');
  el.id = 'perf';
  el.style.cssText = 'position:fixed;left:8px;top:46px;z-index:50;font:12px/1.4 monospace;color:#fff;background:rgba(0,0,0,.65);padding:4px 6px;border-radius:4px;pointer-events:none;white-space:pre';
  document.body.appendChild(el);
  let frames = [], js = 0, lastNow = 0, shown = 0;
  return {
    tick(now, jsMs, state) {
      if (lastNow) frames.push(now - lastNow);
      lastNow = now;
      js += jsMs;
      if (now - shown < 1000) return;
      shown = now;
      const d = frames.slice(-300).sort((a, b) => a - b);
      if (!d.length) return;
      const fps = 1000 / (d.reduce((a, b) => a + b, 0) / d.length);
      const p95 = d[Math.floor(d.length * 0.95)];
      const slow = frames.filter((x) => x > 33).length;
      el.textContent = `${fps.toFixed(0)} fps  p95 ${p95.toFixed(0)} ms  >33ms ${slow}/${frames.length}  js ${(js / frames.length).toFixed(1)} ms\n${STYLE.id}  ents ${state.ents.size}  sprites ${Math.round(assetBytes() / 1048576)} MB  pending ${pendingAssets().length}  ${window.devicePixelRatio}x`;
      frames = frames.slice(-300); js = 0;
    },
  };
}

// Music follows the action around the player: boss nearby, a fight, or calm.
function battleIntensity(state, me, cam) {
  const cx = me ? me.x : cam.x, cy = me ? me.y : cam.y;
  let near = 0, all = 0;
  for (const e of state.ents.values()) {
    if (e.team !== 1 || (e.flags & FLAG.DEAD) || e.type === 'barracks') continue;
    const d = Math.hypot(e.x - cx, e.y - cy);
    if ((e.flags & FLAG.BOSS) && d < 30) return 2;
    all++;
    if (d < 18) near++;
  }
  // A fight nearby, or a big wave marching on the castle anywhere.
  return near >= 2 || all >= 10 ? 1 : 0;
}

// Multiplayer games show their name in the top bar for the whole game; a click copies the
// invite link that joins this game directly. A singleplayer game shows "solo" there instead.
function inviteLink(room) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', room);
  u.searchParams.set('join', '1');
  return u.href;
}

function showRoomTitle(title, room) {
  const box = $('hud-room-box');
  box.classList.remove('hidden');
  if (!title) {
    $('hud-room').textContent = t('hud.roomSolo');
    box.title = '';
    box.onclick = null;
    return;
  }
  $('hud-room').textContent = title;
  box.title = t('hud.roomCopy');
  box.onclick = () => {
    navigator.clipboard?.writeText(inviteLink(room)).then(() => app.session?.hud.feed(t('msg.roomCopied', { room: title })), () => {});
  };
}

const syncMusicButton = () => app.sys?.refresh();

const GM_KEYS = ['click', 'abil', 'item', 'stop', 'shop', 'tp', 'cam', 'zoom', 'hq', 'chat', 'snd', 'esc'];

// Shared Puddlehold menu: pauses the simulation only when playing alone.
function mountGameMenu() {
  const sess = () => app.session;
  const solo = () => !!sess()?.conn.local;
  const vol = (kind) => ({ get: () => getVolumes()[kind], set: (v) => setVolume(kind, v) });
  app.menu = mountMenu(document.body, {
    lang: currentLang,
    setLang,
    group: () => !solo(),
    title: () => t('gm.title'),
    subtitle: () => {
      const me = sess()?.hud.me;
      return me ? t('gm.sub', { hero: t(`hero.${me.ty}.name`), lvl: me.lvl }) : '';
    },
    stats: () => {
      const snap = sess()?.hud.snap;
      if (!snap) return [];
      const m = Math.floor(snap.tm / 60), s = Math.floor(snap.tm % 60);
      const [chp, cmax] = snap.ca;
      return [[t('gm.wave'), snap.w], [t('gm.time'), `${m}:${String(s).padStart(2, '0')}`], [t('gm.kills'), snap.tk], [t('gm.castle'), `${Math.round((100 * chp) / cmax)} %`]];
    },
    audio: {
      master: vol('master'), music: vol('music'), sfx: vol('sfx'),
      muted: isMuted, toggleMute: () => { toggleMute(); app.sys?.refresh(); },
    },
    keys: () => GM_KEYS.map((k) => [t(`gm.keys.${k}.k`), t(`gm.keys.${k}.d`)]),
    touch: () => [[t('gm.touch.tap.k'), t('gm.touch.tap.d')], [t('gm.touch.pinch.k'), t('gm.touch.pinch.d')], [t('gm.touch.portrait.k'), t('gm.touch.portrait.d')], ['☰', t('gm.keys.esc.d')]],
    leave: () => {
      const kind = solo() ? 'solo' : sess()?.welcome.host ? 'host' : 'guest';
      return { label: t(`gm.${kind}Leave`), hint: t(`gm.${kind}Hint`) };
    },
    onLeave: () => { endSession(true); showScreen('menu'); },
    onOpen: () => { if (solo()) sess().conn.setPaused(true); },
    onClose: () => { if (solo()) sess()?.conn.setPaused(false); },
  });
  app.sys = mountSysButtons(document.body, {
    lang: currentLang,
    chat: { show: () => !!sess() && !solo(), onClick: () => openChat() },
    music: { on: () => getVolumes().musicOn, toggle: () => { unlockAudio(); app.session?.hud.feed(t(toggleMusic() ? 'msg.musicOn' : 'msg.musicOff')); } },
    sound: { on: () => !isMuted(), toggle: () => { unlockAudio(); toggleMute(); } },
    menu: { onClick: () => togglePause() },
  });
  // The buttons only belong to a running match.
  app.sys.el.style.display = 'none';
}

// Notes for the menu (host left, room full, wrong password …) show as a banner at the top of the
// screen: further down they ended up below the fold on small windows. A tap closes it.
function alertMenu(text, action = null) {
  const el = $('menu-error');
  el.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn tiny';
    b.textContent = action.label;
    b.onclick = (e) => { e.stopPropagation(); alertMenu(''); action.run(); };
    el.append(' ', b);
  }
  el.onclick = () => alertMenu('');
  el.classList.toggle('hidden', !text);
}

// Last multiplayer room of this tab, for "Join again" after a reload (sessionStorage: per tab,
// gone with the tab; the password is not kept, a locked room asks for it again).
function saveLastRoom(r) {
  try {
    if (r) sessionStorage.setItem('fs.lastRoom', JSON.stringify({ room: r.room, title: r.title }));
    else sessionStorage.removeItem('fs.lastRoom');
  } catch { /* storage blocked */ }
}

function loadLastRoom() {
  try {
    const r = JSON.parse(sessionStorage.getItem('fs.lastRoom') || 'null');
    return r && typeof r.room === 'string' && /^[a-z0-9-]{1,24}$/.test(r.room) ? r : null;
  } catch { return null; }
}

function offerRejoin() {
  const r = loadLastRoom();
  if (!r) return;
  const title = cleanRoomName(r.title) || r.room;
  alertMenu(t('menu.rejoinNote', { room: title }), {
    label: t('menu.rejoin'),
    run: () => {
      app.mode = 'multi';
      app.intent = { as: 'guest', room: r.room, title, pw: '' };
      toHeroes();
      if (app.hero && HEROES[app.hero]) startGame();
    },
  });
}

function togglePause(force) {
  const s = app.session;
  if (!s) return;
  if (!app.menu.isOpen()) {
    if (!$('shop').classList.contains('hidden')) { s.hud.toggleShop(false); return; }
    if (!$('help').classList.contains('hidden')) { s.hud.toggleHelp(false); return; }
  }
  app.menu.toggle();
}

function openChat() {
  const s = app.session;
  if (!s || s.conn.local) return;
  const box = $('chat');
  const inp = $('chat-input');
  box.classList.remove('hidden');
  document.body.classList.add('chatting');
  s.hud.renderChatLog();
  inp.value = '';
  inp.focus();
  // Closing always hands the keyboard back to the game, however the chat is left.
  const close = () => {
    box.classList.add('hidden');
    document.body.classList.remove('chatting');
    inp.onblur = null;
    inp.blur();
  };
  inp.onblur = close;
  inp.onkeydown = (e) => {
    // While typing, no game shortcut may fire.
    e.stopPropagation();
    if (e.key === 'Enter') {
      const text = inp.value.trim();
      if (text) s.conn.send({ t: 'chat', text });
      close();
      e.preventDefault();
    } else if (e.key === 'Escape') {
      close();
      e.preventDefault();
    }
  };
  inp.onkeyup = (e) => e.stopPropagation();
}

// One Chronik report per real match. dur is game time (pauses excluded), kills are the
// player's own hero kills (me.kills), wave is the highest wave reached (snapshot w).
function reportChronik(s, result) {
  if (s.reported) return;
  s.reported = true;
  const snap = s.state.snap;
  if (!snap) return;
  reportMatch({
    mode: s.conn.local ? 'single' : 'multi', dur: snap.tm - (s.t0 || 0), result,
    kills: snap.me?.kills ?? 0, wave: snap.w, hero: snap.me?.ty || app.hero, diff: s.diff,
    ab: snap.ab, w0: s.w0 || 0,
  }, {
    // Only a finished match on its end screen may claim a place in the high score list.
    onRecord: (d) => { if (result !== 'quit' && app.session === s && s.hud.ended) s.hud.showRecord(d, (nick) => submitScore(d.token, nick)); },
  });
}

function endSession(quit = false) {
  const s = app.session;
  if (!s) return;
  if (quit) { reportChronik(s, 'quit'); saveLastRoom(null); }
  $('net-stall').classList.add('hidden');
  stopPresence();
  s.stopAnnounce?.();
  s.running = false;
  app.mouseLock?.release();
  stopMusic();
  s.conn.stop();
  s.input.dispose();
  s.hud.hide();
  window.removeEventListener('resize', s.onResize);
  app.menu.close();
  app.sys.el.style.display = 'none';
  $('end').classList.add('hidden');
  $('shop').classList.add('hidden');
  $('chat').classList.add('hidden');
  document.body.classList.remove('chatting');
  app.session = null;
  startMenuBackground();
}

function startMenuBackground() {
  const renderer = new Renderer($('game'));
  bgRenderer = renderer;
  const state = new ClientState();
  // Static castle and barracks so the menu backdrop shows the real map.
  const fake = [['castle', 64, 64], ['barracks', 64, 7], ['barracks', 121, 64], ['barracks', 64, 121], ['barracks', 7, 64]];
  fake.forEach(([type, x, y], i) => state.ents.set(-1 - i, { id: -1 - i, type, x, y, tx: x, ty: y, team: type === 'castle' ? 0 : 1, hp: 1, flags: 0, slot: -1, walkT: 0, atkT: 0 }));
  renderer.cam.zoom = 0.8;
  let last = performance.now();
  const loop = (now) => {
    if (bgRenderer !== renderer) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Nothing is drawn until the sprites are in: the backdrop must not show procedural
    // stand-ins that the real sprites would then replace.
    if (STYLE.sheets && !assetsReady()) { requestAnimationFrame(loop); return; }
    renderer.cam.x = 64 + Math.cos(now / 9000) * 10;
    renderer.cam.y = 64 + Math.sin(now / 9000) * 10;
    renderer.frame(dt, state, {});
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.onresize = () => renderer.resize();
}

// puddlehold.com and GitHub Pages are static: no game server, so api/rooms is not even asked.
// Anywhere else (npm start, Electron, a self-hosted server) it may answer.
function staticHost() {
  return /(^|\.)puddlehold\.com$|\.github\.io$/.test(location.hostname);
}

async function boot() {
  // Handed over from puddlehold.com or a lobby: the menu (hidden in the markup) stays hidden
  // until the hero choice opens, so it does not flash in between.
  const handedOver = /[?&](new|play|join)=/.test(location.search);
  // Counted on puddlehold.com from the menu on, not only during a match.
  initPresence();
  wireMenu();
  mountGameMenu();
  window.addEventListener('fs-music', syncMusicButton);
  // iOS Safari ignores touch-action for pinch zoom: its own gesture event is stopped here, so a
  // two-finger pinch zooms the game, never the whole page with the HUD.
  document.addEventListener('gesturestart', (e) => { if (app.session) e.preventDefault(); });
  // A hidden tab silences the sound everywhere (throttled timers made the music stutter) and
  // pauses a solo game (the castle is not attacked while nobody watches); multiplayer keeps
  // running for the others.
  document.addEventListener('visibilitychange', () => {
    setBackgroundAudio(document.hidden);
    const s = app.session;
    if (!s?.conn.local) return;
    s.conn.setHidden?.(document.hidden);
  });
  // Closing or reloading the tab by accident asks first while a game is running.
  window.addEventListener('beforeunload', (e) => {
    if (app.session?.running && !app.session.ended) { e.preventDefault(); e.returnValue = ''; }
  });
  app.mouseLock = new MouseLock({
    onChange: (locked, failed) => {
      $('btn-lock').classList.toggle('on', locked);
      $('btn-lock').title = t(locked ? 'hud.lockOff' : 'hud.lockOn');
      app.session?.hud.feed(t(failed ? 'msg.mouseLockFailed' : locked ? 'msg.mouseLocked' : 'msg.mouseFree'));
    },
  });
  $('btn-lock').onclick = () => app.mouseLock.toggle();
  // The canvas stays hidden behind the loading note until the sprite set is published.
  if (STYLE.sheets) document.documentElement.classList.add('assets-loading');
  loadAssets();
  onAssets(() => { document.documentElement.classList.remove('assets-loading'); renderHeroGrid(); });
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, unlockAudio, { passive: true });
  app.menuUi = mountLobby($('menu-lobby'), {
    game: 'siege',
    lang: currentLang,
    setLang,
    music: { on: () => getVolumes().musicOn, toggle: () => { unlockAudio(); toggleMusic(); syncMusicButton(); } },
    // The lobby chat takes names of 2 to 12 characters.
    name: { get: () => loadPref('name', ''), set: (v) => savePref('name', String(v).trim()) },
    nameMax: 12,
    roomTitle: () => randomRoomName(currentLang()),
    api: loadApi(),
    onCreate: createRoom,
    onJoin: enterRoom,
    onSolo: playSolo,
    next: () => 'hero',
    extra: menuExtra,
    foot: menuFoot,
  });
  await setLang(savedLang());
  hookUiSounds(document);
  if (!handedOver) showScreen('menu');
  // Static hosting (e.g. GitHub Pages) has no game server: multiplayer goes browser to browser.
  // Only the local Node server (npm start, Electron) answers api/rooms, so only there it is asked.
  app.p2p = staticHost();
  if (!app.p2p) {
    try {
      const res = await fetch('api/rooms');
      if (!res.ok) throw new Error('no server');
      await res.json();
    } catch {
      app.p2p = true;
    }
  }
  // The local dev server (npm start) does not check passwords, so it offers none.
  $('menu-lobby').classList.toggle('no-pw', !app.p2p);
  app.menuUi?.update();
  refreshRooms();
  refreshOnline();
  // The local server's list refreshes while the menu shows and the tab is visible.
  setInterval(() => {
    if (!document.hidden && !app.session && !$('menu').classList.contains('hidden')) refreshRooms();
  }, ROOMS_POLL_MS);
  setInterval(() => { if (!document.hidden && !app.session) refreshOnline(); }, 60_000);
  // Opened from puddlehold.com or another game's lobby: ?new=MODE opens a room, ?play=MODE plays
  // alone. A join (?room=ID&join=1) stays with readJoinLink, which also takes the password.
  const handover = new URLSearchParams(location.search).get('join') === '1' ? null : readHandover('siege');
  if (handover && handover.kind !== 'join') {
    const u = new URL(location.href);
    u.searchParams.delete('new'); u.searchParams.delete('play');
    try { history.replaceState(null, '', u.href); } catch { /* ignore */ }
  }
  // Join link (puddlehold.com list or a friend's invite, ?room=ID&join=1): straight into that
  // game with the last hero, or to the hero choice when none was picked yet.
  const link = readJoinLink('siege');
  if (link) {
    try { history.replaceState(null, '', cleanJoinUrl(location.href)); } catch { /* ignore */ }
    app.mode = 'multi';
    app.intent = { as: 'guest', room: link.room, title: link.room, pw: link.pw };
    toHeroes();
    if (app.hero && HEROES[app.hero]) startGame();
  } else if (handover?.kind === 'create' && handover.mode === 'coop') {
    createRoom(handover);
  } else if (handover?.kind === 'solo' && handover.mode === 'solo') {
    playSolo();
  } else if (handedOver) {
    showScreen('menu');
  } else {
    offerRejoin();
  }
  startMenuBackground();
  // Expose for automated smoke tests and debugging.
  window.__fs = { app, currentLang, assetsReadyAt, assetBytes, pendingAssets };
}

boot();
