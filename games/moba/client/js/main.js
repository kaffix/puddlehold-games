// Entry point: menu flow, game session lifecycle and the render loop.
import { HEROES, PLAYER_COLORS, pickableHeroes } from '../shared/data.js';

// ?vorschau in the address shows heroes whose sprite sheets are not in yet (single player only).
const PREVIEW = new URLSearchParams(location.search).has('vorschau');
import { loadLang, savedLang, applyDom, t, currentLang } from './i18n.js';
import { OnlineConnection, LocalConnection } from './net.js';
import { joinP2P, normalizeRoom } from './p2p.js';
import { randomRoomName, cleanRoomName, randomRoomId } from './lobbynames.js';
import { readJoinLink, cleanJoinUrl } from './joinlink.js';
import { unlockAudio, playEvents, isMuted, startMusic, stopMusic, setMusicIntensity, toggleMusic, toggleMute, getVolumes, setVolume, updateListener, hookUiSounds } from './audio.js';
import { FLAG } from '../shared/game.js';
import { TOWERS, BARRACKS, BASES } from '../shared/map.js';
import { ClientState } from './state.js';
import { Renderer } from './render/renderer.js';
import { Hud, escapeHtml, drawPortrait } from './ui/hud.js';
import { Input } from './input.js';
import { MouseLock } from './mouselock.js';
import { getSprite } from './render/sprites.js';
import { blit } from './render/draw.js';
import { loadAssets, onAssets, assetsReady, assetsReadyAt, assetBytes, asset, wantAssets, prefetchAssets, assetsFor, assetPending, PRIORITY } from './render/assets.js';
import { STYLE } from './render/style.js';
import { reportMatch, submitScore, initPresence, startPresence, startMatch, stopPresence, loadApi } from './chronik.js';
import { mountLobby, readHandover } from '../vendor/puddlehold-lobby/lobby.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'heroes', 'end'];

const app = {
  mode: 'single',
  hero: null,
  session: null,
  // True on static hosting: multiplayer runs browser to browser instead of via the server.
  p2p: false,
  // Technical room id (hidden from the UI), public game name and password of the game being joined or opened.
  room: '',
  roomName: '',
  pw: '',
  // Human seats the host chose in the lobby (2..8); bots hold the rest.
  max: 0,
  // 'host' opens a new game, 'guest' only joins an existing one (P2P).
  as: 'guest',
  lastError: '',
  // A join or create is under way; the lobby greys its buttons meanwhile.
  busy: false,
};
// The Puddlehold lobby on the menu screen (mountLobby).
let menuUi = null;
// startGame() locks its button while connecting; from the menu the lobby stands in for it.
const menuBusy = {
  get disabled() { return app.busy; },
  set disabled(v) { app.busy = !!v; menuUi?.setBusy(app.busy); },
};

function showScreen(id) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
  if (id === 'menu') { menuUi?.refresh(); refreshOnline(); }
}

// Menu choices live under dotp.*; Siege on the same origin still writes fs.*, which used to be
// shared by both games. An old fs.* value is taken over once (ph.* is shared on purpose).
function savePref(k, v) {
  try { localStorage.setItem(`dotp.${k}`, v); } catch { /* ignore */ }
}

function loadPref(k, d) {
  try {
    const v = localStorage.getItem(`dotp.${k}`);
    if (v !== null) return v;
    const old = localStorage.getItem(`fs.${k}`);
    if (old !== null) { localStorage.setItem(`dotp.${k}`, old); return old; }
    return d;
  } catch { return d; }
}

async function setLang(l) {
  await loadLang(l);
  applyDom();
  $('btn-lock').title = t(app.mouseLock?.locked ? 'hud.lockOff' : 'hud.lockOn');
  menuUi?.update();
  renderHeroGrid();
  app.menu?.refresh();
  app.sys?.refresh();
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
  const img = getSprite(key, PLAYER_COLORS[0]);
  // The card shows the same painted portrait as the HUD, so the hero looks alike everywhere.
  const photo = asset(`portrait_${key}`);
  if (photo) { drawPortrait(cv, img, photo, size); return cv; }
  if (!img) return cv;
  const sc = (1.55 / (img.ss || 1)) * (size / 120);
  blit(cv.getContext('2d'), img, size / 2 - img.ax * sc, size * 0.93 - img.ay * sc, img.width * sc, img.height * sc);
  return cv;
}

// Redraws the card portraits at their shown size in device pixels: a 128 px canvas squeezed
// to the card by the browser would turn soft.
function sharpenHeroGrid() {
  for (const cv of $('hero-grid').querySelectorAll('canvas[data-hero]')) {
    const css = cv.clientWidth;
    const photo = asset(`portrait_${cv.dataset.hero}`);
    if (css && photo) drawPortrait(cv, getSprite(cv.dataset.hero, PLAYER_COLORS[0]), photo, css);
  }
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
    ${h.abilities.map((a, i) => `<div class="ab"><b>${'QWER'[i]} · ${t(`ability.${a}.name`)}</b>: ${t(`ability.${a}.desc`)}</div>`).join('')}
  `;
}

function renderHeroGrid() {
  const grid = $('hero-grid');
  grid.innerHTML = '';
  for (const key of pickableHeroes(PREVIEW && app.mode === 'single')) {
    const card = document.createElement('div');
    card.className = `hero-card ${app.hero === key ? 'selected' : ''}`;
    const cv = card.appendChild(heroPortrait(key, 128));
    // the card size comes from the stylesheet (--pz), so all heroes fit one screen
    cv.style.width = cv.style.height = '';
    cv.dataset.hero = key;
    // the attribute stands in the side panel; the card keeps only the role so it fits one line
    const role = t(`hero.${key}.role`).split(' · ');
    card.insertAdjacentHTML('beforeend', `
      <h3>${t(`hero.${key}.name`)}</h3>
      <div class="role">${role[role.length - 1]}</div>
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
  requestAnimationFrame(sharpenHeroGrid);
  renderHeroDetail(app.hero);
  $('btn-start').disabled = !app.hero;
}

// "N players in Puddlehold right now" from the Chronik presence count, shown in the lobby head.
async function refreshOnline() {
  try {
    const api = await loadApi();
    if (!api) return;
    const r = await fetch(`${api}/v1/presence`);
    const n = r.ok ? ((await r.json())?.online | 0) : 0;
    menuUi?.setOnline(n >= 1 ? n : null);
  } catch { /* no count shown */ }
}

// A room from the lobby's list or a join link. A wrong password opens the lobby's password row.
async function joinRoom(room, pw) {
  app.mode = 'multi';
  app.roomName = '';
  app.as = 'guest';
  app.max = 0;
  app.lastError = '';
  $('join-error').textContent = '';
  await chooseRoom(room, pw);
  if (app.lastError === 'err.wrongPassword') menuUi?.askPassword(normalizeRoom(room));
}

// Joins (or opens) the room right away: in multiplayer the hero is picked in the room's lobby.
function chooseRoom(room, pw, { error = $('join-error') } = {}) {
  const code = normalizeRoom(room);
  if (!code) { error.textContent = t('err.room'); return; }
  app.room = code;
  app.pw = String(pw || '').slice(0, 24);
  return startGame({ error, button: menuBusy });
}

// Every new game is a multiplayer game under a fresh hidden room id (lobby mode "team").
function createGame({ title = '', pw = '', max = 0 } = {}) {
  app.mode = 'multi';
  // Free text that the worker would refuse anyway is replaced by a suggestion instead of an error.
  app.roomName = cleanRoomName(title) || randomRoomName(currentLang());
  app.as = 'host';
  app.max = Number.isInteger(max) && max >= 2 && max <= 8 ? max : 0;
  $('join-error').textContent = '';
  return chooseRoom(randomRoomId(), app.p2p ? pw : '');
}

// Lobby modes without a room ("bots"): hero choice, then a local match against bots.
function playSolo() {
  app.mode = 'single';
  toHeroes();
}

// Side and bot level sit under the mode list; they are stored like the other menu choices.
const TEAMS = ['-1', '0', '1'];
const DIFFS = ['easy', 'normal', 'hard'];
function menuOpts() {
  const team = loadPref('team', '-1'), diff = loadPref('diff', 'normal');
  // On a touch screen the game runs, but mouse and keyboard play it best.
  const pc = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? `<p class="menu-pc">${escapeHtml(t('menu.pcBest'))}</p>` : '';
  const seg = (attr, vals, cur, label) => `<span class="phl-seg">${vals.map(([v, l]) => `<button type="button" data-${attr}="${v}" aria-pressed="${v === cur}">${escapeHtml(l)}</button>`).join('')}</span>`;
  return `<div class="menu-opts">
    <div class="phl-field"><span>${escapeHtml(t('menu.team'))}</span>${seg('fs-team', TEAMS.map((v) => [v, t(v === '-1' ? 'menu.teamAny' : `team.${v}`)]), team)}</div>
    <div class="phl-field"><span>${escapeHtml(t('menu.difficulty'))}</span>${seg('fs-diff', DIFFS.map((v) => [v, t(`diff.${v}`)]), diff)}</div>
  </div>${pc}`;
}
function onMenuOpt(e) {
  const b = e.target.closest('[data-fs-team], [data-fs-diff]');
  if (!b) return;
  if (TEAMS.includes(b.dataset.fsTeam)) savePref('team', b.dataset.fsTeam);
  if (DIFFS.includes(b.dataset.fsDiff)) savePref('diff', b.dataset.fsDiff);
  menuUi?.update();
}

function wireMenu() {
  app.hero = loadPref('hero', null);
  if (app.hero && !pickableHeroes(PREVIEW).includes(app.hero)) app.hero = null;
  // A hero is always picked (menu draft A): the main button never sits there disabled.
  if (!app.hero) app.hero = pickableHeroes(PREVIEW)[0];
  // The player's own hero is the first figure group a lazy style fetches.
  if (app.hero) wantAssets(app.hero, PRIORITY.OWN);
  $('btn-back').onclick = () => showScreen('menu');
  $('btn-start').onclick = () => startGame();
  $('btn-again').onclick = () => { endSession(); showScreen('menu'); };
}

function toHeroes() {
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
    tab = sessionStorage.getItem('dotp.tab') || sessionStorage.getItem('fs.tab') || '';
    if (!/^[a-z0-9]{6,12}$/.test(tab)) tab = Math.random().toString(36).slice(2, 10).padEnd(6, '0');
    sessionStorage.setItem('dotp.tab', tab);
  } catch { /* storage blocked: key without tab part */ }
  return tab ? `${k}.${tab}` : k;
}

async function startGame({ error = $('connect-error'), button = $('btn-start') } = {}) {
  const name = loadPref('name', '').trim() || t('menu.defaultName');
  const difficulty = loadPref('diff', 'normal');
  app.diff = difficulty;
  const team = Number(loadPref('team', '-1'));
  const opts = { room: app.room, as: app.as, roomName: app.roomName, pw: app.mode === 'multi' ? app.pw || '' : '', max: app.as === 'host' ? app.max : 0, name, hero: app.hero, difficulty, team, key: playerKey(), allHeroes: PREVIEW && app.mode === 'single' };
  if (button.disabled) return;
  button.disabled = true;
  // The match starts once the world and the own hero are drawn, not on a black field.
  if (STYLE.sheets && (!assetsReady() || assetPending(app.hero))) {
    error.textContent = t('menu.loading');
    await assetsFor(app.hero);
  }
  error.textContent = app.mode === 'multi' && app.p2p ? t('menu.p2pConnecting') : '';
  try {
    if (app.mode === 'multi' && app.p2p) {
      const { conn, welcome } = await joinP2P(opts);
      error.textContent = '';
      button.disabled = false;
      beginSession(conn, welcome);
      return;
    }
    const conn = app.mode === 'single'
      ? new LocalConnection()
      : new OnlineConnection(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    const welcome = await conn.start(opts);
    button.disabled = false;
    beginSession(conn, welcome);
  } catch (err) {
    // Only known error keys reach the screen, never raw codes such as "taken".
    app.lastError = /^err\./.test(err.message) ? err.message : 'err.connect';
    error.textContent = t(app.lastError);
    button.disabled = false;
  }
}

function beginSession(conn, welcome) {
  if (bgRenderer) bgRenderer = null;
  // The menu backdrop's resize handler would still size the old renderer.
  window.onresize = null;
  showScreen(null);
  const state = new ClientState();
  const renderer = new Renderer($('game'));
  const send = (msg) => conn.send(msg);
  const hud = new Hud({
    send,
    onCameraJump: (x, y) => { renderer.cam.follow = false; renderer.cam.x = x; renderer.cam.y = y; },
    onAbilityClick: (i) => input.armAbility(i),
    onCenter: () => input.center(),
    onAttackMove: () => input.armAttackMove(),
  });
  const input = new Input({
    canvas: $('game'), renderer, state, send, hud,
    onPause: () => togglePause(),
    isChatOpen: () => document.activeElement === $('chat-input'),
    openChat: () => openChat(),
  });
  const session = { conn, state, renderer, hud, input, welcome, running: true, lastSnap: 0, paused: false, diff: app.diff };
  app.session = session;
  startPresence();
  startMatch();
  hud.show();
  app.sys.el.style.display = '';
  app.sys.refresh();
  // Players see the game name; the room id only lives in the invite link. Without a name (game server) the id stands in.
  const gameName = cleanRoomName(conn.roomName || welcome.name) || welcome.room;
  showRoomName(conn.local ? null : gameName, welcome.room);
  syncMusicButton();
  hud.feed(t(conn.local ? 'msg.welcomeSingle' : 'msg.welcomeMulti', { room: gameName }));
  if (welcome.host) hud.feed(t('msg.p2pHost', { room: gameName }));
  hud.feed(t('msg.helpHint'));
  hud.feed(t(isMuted() ? 'msg.soundOff' : 'msg.soundHint'));
  startMusic();
  setMusicIntensity(0);

  conn.onSnapshot = (snap) => {
    // The end event names the winning side; the sound wants this player's view of it.
    for (const e of snap.ev || []) if (e.k === 'end') e.res = e.win === snap.tm0 ? 'victory' : 'defeat';
    state.apply(snap);
    // Background loading follows the line-up: creeps and animals, and the heroes in this match.
    const line = (snap.h || []).map((x) => x.ty).sort().join();
    if (line && line !== session.lineUp) {
      session.lineUp = line;
      const inMatch = new Set(line.split(','));
      prefetchAssets((type) => !HEROES[type] || inMatch.has(type));
    }
    renderer.addEvents(snap.ev || [], state);
    hud.addEvents(snap.ev || [], conn.pid);
    playEvents(snap.ev || [], renderer.cam, conn.pid);
    session.pendingHud = snap;
    if (snap.res && !session.ended) {
      // Decided: from here on a closed connection (the host going back to the menu) must not
      // take the end screen away, and leaving the page needs no warning.
      session.ended = true;
      hud.showEnd(snap.res, snap);
      reportChronik(session, snap.res === 'victory' ? 'win' : 'loss');
      stopPresence();
      // Nothing more to exchange: close quietly once the last events are through.
      if (!conn.local) setTimeout(() => { if (app.session === session) conn.stop(); }, 3000);
    }
  };
  // A lost connection returns to the menu with a note instead of freezing the game.
  let lastError = 'err.disconnected';
  conn.onError = (key) => { lastError = key; };
  // Host migration progress in multiplayer (see P2PSession).
  // The worker refused the host's game name (host) or the host renamed the game (guests).
  conn.onRoomName = (name) => {
    if (app.session !== session) return;
    showRoomName(name, welcome.room);
    hud.feed(t(conn.host ? 'msg.nameRefused' : 'msg.nameChanged', { room: name, name }));
  };
  conn.onNotice = (key) => {
    $('migrating').classList.toggle('hidden', key !== 'msg.hostMigrating');
    if (key !== 'msg.hostMigrating') hud.feed(t(key));
  };
  conn.onClose = () => {
    if (app.session !== session || session.ended) return;
    endSession();
    showScreen('menu');
    alertMenu(t(lastError));
  };

  let last = performance.now();
  let hudAcc = 0;
  let musicAcc = 0;
  const slow = { t: 0, n: 0, bad: 0 };
  const loop = (now) => {
    if (!session.running) return;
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
    renderer.frame(dt, state, { aim: input.aimPreview() });
    // Slow machine: a coarser backing store instead of a stuttering game (HerpDerp v6).
    slow.t += dt; slow.n++; if (dt > 0.028) slow.bad++;
    if (slow.t >= 3) { if (slow.bad > slow.n * 0.5) renderer.lowerQuality(); slow.t = slow.n = slow.bad = 0; }
    hudAcc += dt;
    musicAcc += dt;
    if (musicAcc > 0.5) {
      musicAcc = 0;
      setMusicIntensity(battleIntensity(state, me, renderer.cam));
    }
    if (session.pendingHud && hudAcc > 0.1) {
      hudAcc = 0;
      hud.update(session.pendingHud);
      hud.drawMinimap(state, renderer.cam);
      session.pendingHud = null;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  session.onResize = () => renderer.resize();
  window.addEventListener('resize', session.onResize);
}

// Music follows the action around the player: boss nearby, a fight, or calm.
function battleIntensity(state, me, cam) {
  const cx = me ? me.x : cam.x, cy = me ? me.y : cam.y;
  let near = 0, all = 0;
  for (const e of state.ents.values()) {
    if (e.team !== 1 || (e.flags & FLAG.DEAD) || e.type === 'barracks' || e.type === 'tower' || e.type === 'burg') continue;
    const d = Math.hypot(e.x - cx, e.y - cy);
    if ((e.flags & FLAG.BOSS) && d < 30) return 2;
    all++;
    if (d < 18) near++;
  }
  return near >= 3 ? 1 : 0;
}

// The top bar shows the game name for the whole match (singleplayer: "solo"). A click copies the
// invite link, which carries the hidden room id. A password never goes into the link or the UI;
// the host passes it on to friends himself.
function inviteLink(id) {
  const u = new URL(location.href);
  u.pathname = u.pathname.replace(/index\.html$/, '');
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', id);
  u.searchParams.set('join', '1');
  return u.href;
}

function showRoomName(name, id) {
  const box = $('hud-room-box');
  box.classList.remove('hidden');
  if (!name) {
    $('hud-room').textContent = t('hud.roomSolo');
    box.title = '';
    box.onclick = null;
    return;
  }
  $('hud-room').textContent = name;
  box.title = t('hud.roomCopy');
  box.onclick = () => {
    navigator.clipboard?.writeText(inviteLink(id)).then(() => app.session?.hud.feed(t('msg.roomCopied', { room: name })), () => {});
  };
}

const syncMusicButton = () => app.sys?.refresh();

const GM_KEYS = ['click', 'amove', 'abil', 'item', 'stop', 'shop', 'cam', 'score', 'chat', 'help', 'snd', 'esc'];

// Shared Puddlehold menu: pauses the simulation only when playing alone.
function mountGameMenu() {
  const sess = () => app.session;
  const solo = () => !!sess()?.conn.local;
  const vol = (kind) => ({ get: () => getVolumes()[kind], set: (v) => setVolume(kind, v) });
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  app.menu = mountMenu(document.body, {
    lang: currentLang,
    setLang,
    group: () => !solo(),
    title: () => t('gm.title'),
    subtitle: () => {
      const s = sess();
      const me = s?.hud.me;
      return me ? t('gm.sub', { hero: t(`hero.${me.ty}.name`), lvl: me.lvl, team: t(`team.${s.hud.snap.tm0}`) }) : '';
    },
    stats: () => {
      const snap = sess()?.hud.snap;
      const me = snap?.me;
      if (!snap || !me) return [];
      return [[t('gm.time'), clock(snap.tm)], [t('gm.score'), `${snap.sc[0]} : ${snap.sc[1]}`], [t('hud.kda'), `${me.kills}/${me.deaths}/${me.assists}`], [t('hud.lhdn'), `${me.lh}/${me.dn}`]];
    },
    audio: {
      master: vol('master'), music: vol('music'), sfx: vol('sfx'),
      muted: isMuted, toggleMute: () => { toggleMute(); app.sys?.refresh(); },
    },
    keys: () => GM_KEYS.map((k) => [t(`gm.keys.${k}.k`), t(`gm.keys.${k}.d`)]),
    touch: () => [[t('gm.touch.tap.k'), t('gm.touch.tap.d')], ...['drag', 'pinch', 'buttons'].map((k) => [t(`help.touch.${k}.k`), t(`help.touch.${k}.d`)]), ['☰', t('gm.keys.esc.d')]],
    leave: () => (solo() ? { label: t('gm.soloLeave'), hint: t('gm.soloHint') } : { label: t('gm.groupLeave'), hint: t('gm.groupHint') }),
    onLeave: () => { endSession(true); showScreen('menu'); },
    onOpen: () => { if (solo()) sess().conn.setPaused(true); },
    onClose: () => { if (solo()) sess()?.conn.setPaused(false); },
  });
  app.sys = mountSysButtons(document.body, {
    lang: currentLang,
    chat: { show: () => !!sess() && !solo(), onClick: () => openChat() },
    music: { on: () => getVolumes().musicOn, toggle: () => { unlockAudio(); sess()?.hud.feed(t(toggleMusic() ? 'msg.musicOn' : 'msg.musicOff')); } },
    sound: { on: () => !isMuted(), toggle: () => { unlockAudio(); toggleMute(); } },
    menu: { onClick: () => togglePause() },
  });
  // The buttons only belong to a running match.
  app.sys.el.style.display = 'none';
}

function alertMenu(text) {
  $('join-error').textContent = text;
}

function togglePause(force) {
  const s = app.session;
  // After the result the end screen stays on top: no pause menu over it.
  if (!s || s.ended) return;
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
      // Team chat by default, Shift+Enter (or a leading "/all ") goes to everyone.
      const all = e.shiftKey || /^\/all\s/i.test(text);
      if (text) s.conn.send({ t: 'chat', text: text.replace(/^\/all\s+/i, ''), all });
      close();
      e.preventDefault();
    } else if (e.key === 'Escape') {
      close();
      e.preventDefault();
    }
  };
  inp.onkeyup = (e) => e.stopPropagation();
}

// One Chronik report per real match. dur is game time, kills are the player's hero kills,
// `wave` carries the last hits (the worker's field for a second count), diff the bot level.
// The worker takes 3-10 characters; a longer menu name is cut rather than dropped.
function recordName() {
  return loadPref('name', '').trim().slice(0, 10).trim();
}

function reportChronik(s, result) {
  if (s.reported) return;
  s.reported = true;
  const snap = s.state.snap;
  if (!snap?.me) return;
  reportMatch({
    mode: s.conn.local ? 'single' : 'multi', dur: snap.tm, result,
    kills: snap.me.kills ?? 0, wave: Math.min(999, snap.me.lh ?? 0), hero: snap.me.ty || app.hero, diff: snap.bd || s.diff,
  }, {
    // Only a finished match on its end screen may claim a place in the high score list.
    // The entry is the player's own choice: the form comes up filled with the menu name.
    onRecord: (d) => { if (result !== 'quit' && app.session === s && s.hud.ended) s.hud.showRecord(d, (nick) => submitScore(d.token, nick), recordName()); },
  });
}

function endSession(quit = false) {
  const s = app.session;
  if (!s) return;
  if (quit) reportChronik(s, 'quit');
  stopPresence();
  s.running = false;
  app.mouseLock?.release();
  stopMusic();
  s.conn.stop();
  s.input.dispose();
  s.hud.hide();
  window.removeEventListener('resize', s.onResize);
  app.menu.close();
  app.sys.el.style.display = 'none';
  $('migrating').classList.add('hidden');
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
  // The real buildings stand in the menu backdrop, which drifts over the river.
  const fake = [];
  for (let side = 0; side < 2; side++) {
    for (const tw of TOWERS[side]) fake.push(['tower', tw.x, tw.y, side]);
    for (const b of BARRACKS[side]) fake.push(['barracks', b.x, b.y, side]);
    fake.push(['burg', BASES[side].x, BASES[side].y, side]);
  }
  fake.forEach(([type, x, y, side], i) => state.ents.set(-1 - i, { id: -1 - i, type, x, y, tx: x, ty: y, team: side, side, hp: 1, flags: 0, slot: -1, walkT: 0, atkT: 0 }));
  renderer.cam.zoom = 0.8;
  let last = performance.now();
  const loop = (now) => {
    if (bgRenderer !== renderer) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Nothing is drawn until the sprites are in: the backdrop must not show procedural
    // stand-ins that the real sprites would then replace.
    if (STYLE.sheets && !assetsReady()) { requestAnimationFrame(loop); return; }
    const k = (Math.sin(now / 14000) + 1) / 2;
    renderer.cam.x = 22 + k * 116 + 8;
    renderer.cam.y = 138 - k * 116 - 8;
    renderer.frame(dt, state, {});
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.onresize = () => renderer.resize();
}

async function boot() {
  window.addEventListener('resize', () => requestAnimationFrame(sharpenHeroGrid));
  // Counted on puddlehold.com from the menu on, not only during a match.
  initPresence();
  wireMenu();
  mountGameMenu();
  window.addEventListener('fs-music', syncMusicButton);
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
  await setLang(savedLang());
  menuUi = mountLobby($('menu-lobby'), {
    game: 'dotp',
    lang: currentLang,
    setLang,
    music: { on: () => getVolumes().musicOn, toggle: () => { unlockAudio(); toggleMusic(); syncMusicButton(); } },
    // The worker's chat takes names of 2-12 characters.
    nameMax: 12,
    name: { get: () => loadPref('name', ''), set: (v) => savePref('name', String(v).trim()) },
    roomTitle: () => randomRoomName(currentLang()),
    api: loadApi(),
    onCreate: createGame,
    onJoin: ({ room, pw }) => joinRoom(room, pw),
    onSolo: playSolo,
    next: () => 'hero',
    extra: menuOpts,
    // A top-ten match asks after the result whether it goes on the public list (privacy policy, section 6).
    foot: () => `<span class="name-hint">${t('menu.nameHint').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</span>`,
  });
  $('menu-lobby').addEventListener('click', onMenuOpt);
  hookUiSounds(document);
  // Handed over from puddlehold.com or a lobby: the menu (hidden in the markup) stays hidden
  // until the next screen opens, so it does not flash in between.
  const handedOver = /[?&](new|play|join)=/.test(location.search);
  if (!handedOver) showScreen('menu');
  // Static hosting (e.g. GitHub Pages) has no game server: multiplayer goes browser to browser.
  // Only a local `npm start` serves api/rooms, so the published site does not even ask.
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) app.p2p = true;
  else {
    try {
      const res = await fetch('api/rooms');
      if (!res.ok) throw new Error('no server');
      await res.json();
    } catch {
      app.p2p = true;
    }
  }
  refreshOnline();
  startMenuBackground();
  // Opened from puddlehold.com or another game's lobby: open a room or start a mode right away.
  // A join (?room=..&join=1) stays with readJoinLink below, which also takes the password.
  const handover = new URLSearchParams(location.search).get('join') === '1' ? null : readHandover('dotp');
  if (handover) {
    const u = new URL(location.href);
    u.searchParams.delete('new');
    u.searchParams.delete('play');
    try { history.replaceState(null, '', u.href); } catch { /* ignore */ }
  }
  // A join link from the landing page opens the room at once (browser to browser only).
  const link = readJoinLink('dotp');
  if (link) {
    try { history.replaceState(null, '', cleanJoinUrl(location.href)); } catch { /* ignore */ }
    // The password only arrives via the landing page's sessionStorage handoff (if at all): a locked
    // game without it opens the lobby's password row instead of failing silently.
    await joinRoom(link.room, link.pw);
  } else if (handover?.kind === 'create') {
    await createGame(handover);
  } else if (handover?.kind === 'solo') {
    playSolo();
  }
  // Nothing opened (no match running, no other screen): back to the menu, with any error.
  if (!app.session && screens.every((s) => $(s).classList.contains('hidden'))) showScreen('menu');
  // Expose for automated smoke tests and debugging.
  window.__fs = { app, currentLang, assetsReadyAt, assetBytes };
}

boot();
