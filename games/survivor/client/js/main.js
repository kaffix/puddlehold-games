// Entry point: menu, hero choice, group lobby, the night loop and the end screen.
// Three ways to play one night:
// - solo: the simulation runs in this tab and steps every frame (can pause);
// - host: the simulation runs in this tab from a worker ticker, guests get snapshots;
// - guest: this tab draws the host's snapshots and sends stick input and picks.
import { Game, DT } from '../shared/game.js';
import { HEROES, HERO_LIST, isHero, WEAPONS, MAX_PLAYERS, PLAYER_COLORS, scoreParts } from '../shared/data.js';
import { loadLang, savedLang, applyDom, t, currentLang } from './i18n.js';
import { daily, cleanDaily } from '../shared/daily.js';
import { loadAssets, iconCanvas, markIcon, wantAssets, PRIORITY, prepareNight, startPrefetch, worldPending, worldReady, pendingAssets, onAssets } from './assets.js';
import { Renderer } from './render.js';
import { HurtEdge } from './hurt.js';
import { Input } from './input.js';
import { Hud, fmtTime, cardName } from './hud.js';
import { GuestView, afterRoomClosed } from './view.js';
import { joinRoom, normalizeRoom, cleanName } from './net.js';
import { announceRoom } from './rooms.js';
import { readJoinLink, cleanJoinUrl } from './joinlink.js';
import { randomRoomName, cleanRoomName, randomRoomId } from './lobbynames.js';
import * as audio from './audio.js';
import { mountLobby, readHandover } from '../vendor/puddlehold-lobby/lobby.js';
import { flagButton, isMuted, reportLine } from '../vendor/puddlehold-lobby/report.js';
import { mountMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { testHooks } from './phone.js';
import { reportMatch, submitScore, dailyTop, initPresence, startPresence, startMatch, stopPresence, loadApi } from './chronik.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(`survivor.${k}`); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(`survivor.${k}`, v); } catch { /* storage blocked */ } },
};

const canvas = $('game');
const renderer = new Renderer(canvas);
const input = new Input(canvas, $('stick'), $('stick-knob'));
const hud = new Hud({ onChoose: (i) => choose(i) });

let hero = isHero(store.get('hero')) ? store.get('hero') : HERO_LIST[0];
let mode = null; // 'solo' | 'host' | 'guest' while a night runs
let net = null; // Host or Guest while in a room
let lobby = null; // last lobby message
let world = null; // Game (solo, host) or GuestView (guest)
let myId = 'me';
let hudReady = false;
let paused = false;
let dailyRun = null; // the daily challenge being played, else null
let nightNo = 0; // guards a late high score answer against a newer night
let acc = 0;
let lastT = 0;
let endTimer = 0;
let endSummary = null;
let joining = false;
let chatFadeT = 0;
let reported = false; // this night's Chronik report went out
let quitting = false;
let cutShort = false; // the host vanished mid-night: the end screen shows what was reached (SV-14)
// Multiplayer plan for the hero screen: { as: 'host' | 'guest', room, title, pw }, null = alone.
let intent = null;
let menuUi = null; // the Puddlehold lobby on the menu screen (mountLobby)
let gameMenu = null; // the shared pause menu (mountMenu)
let sysBtns = null; // chat, music, sound and menu buttons, top right

addEventListener('resize', () => renderer.resize());
// Browsers allow sound only after a gesture; the first tap anywhere starts the menu music.
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => audio.unlock(), { once: true });

// ---- menu ----

function show(id, on) { $(id).classList.toggle('hidden', !on); }
function screen(id) {
  for (const s of ['menu', 'heroes', 'lobby', 'hud', 'end']) show(s, s === id);
  if (sysBtns) sysBtns.el.style.display = id === 'hud' ? '' : 'none';
}

function heroGrid(box, onPick) {
  box.textContent = '';
  for (const h of HERO_LIST) {
    const card = document.createElement('div');
    card.className = `hero-card${h === hero ? ' on' : ''}`;
    card.title = t(`hero.${h}.name`);
    card.append(iconCanvas(`portrait_${h}`, 144));
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.textContent = t(`hero.${h}.name`);
    card.append(nm);
    card.addEventListener('click', () => { hero = h; wantAssets(h, PRIORITY.OWN); store.set('hero', h); audio.unlock(); audio.play('click'); onPick(h); });
    box.append(card);
  }
}

// What the picked hero brings: start weapon, perk and upgradable gift (menu and lobby).
function heroDetail(d) {
  const w = HEROES[hero].weapon;
  d.textContent = '';
  const line = (label, text) => {
    const p = document.createElement('div');
    if (label) { const b = document.createElement('b'); b.textContent = `${label} `; p.append(b); }
    p.append(text);
    d.append(p);
  };
  line(t(`hero.${hero}.name`), `· ${t(`hero.${hero}.role`)}`);
  line(`${t(`weapon.${w}.name`)}:`, t(`weapon.${w}.desc`));
  // The perk text is "Name: effect"; its name gets the same label style as the other lines.
  const perk = t(`hero.${hero}.perk`), cut = perk.indexOf(': ');
  if (cut > 0) line(perk.slice(0, cut + 1), perk.slice(cut + 2)); else line('', perk);
  line(`${t(`gift.${hero}.name`)}:`, `${t(`gift.${hero}.desc`)} ${t('menu.giftHint')}`);
}

function renderMenu() {
  heroGrid($('hero-grid'), renderMenu);
  heroDetail($('hero-detail'));
  $('btn-start').disabled = joining;
  $('btn-start').textContent = t(joining ? 'menu.connecting' : 'menu.start');
  menuUi?.setBusy(joining);
}

// Under the daily modes: today's hero and handicap, and who leads today.
let dailyList = null;
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function dailyHtml(modeId) {
  if (modeId !== 'daily' && modeId !== 'dailyg') return '';
  const d = daily();
  const top = dailyList?.day === d.day ? dailyList.top.slice(0, 3) : [];
  const line = t('daily.line', { hero: t(`hero.${d.hero}.name`), mod: t(`daily.mod.${d.mod}.name`) });
  return `<div class="menu-daily"><p class="daily-line">${escHtml(line)}</p><p class="lobby-hint">${escHtml(t(`daily.mod.${d.mod}.desc`))}</p>`
    + (top.length ? `<ol class="daily-top">${top.map((r) => `<li>${escHtml(r.nick)}<span>${escHtml(Number(r.score).toLocaleString(currentLang()))}</span></li>`).join('')}</ol>` : '')
    + '</div>';
}
function menuFoot() {
  const best = Number(store.get('best') || 0);
  return `${best ? `<span>${escHtml(t('menu.best', { score: best.toLocaleString(currentLang()) }))}</span> ` : ''}<span class="small">${escHtml(t('menu.nameHint'))}</span>`;
}
function loadDailyTop() {
  const { day } = daily();
  dailyTop(day).then((top) => { if (top) { dailyList = { day, top }; menuUi?.update(); } });
}

// One banner above every screen, so a network note is seen wherever the player is (SV-13).
// A tap dismisses it.
function netMsg(text) {
  $('net-msg').textContent = text || '';
  show('net-msg', !!text);
}
$('net-msg').addEventListener('click', () => netMsg(''));

// The hero choice before a solo night (a room has its own choice in the waiting room).
function toHeroes(next) {
  intent = next;
  netMsg('');
  prepareNight(hero);
  renderMenu();
  screen('heroes');
}

async function setLang(l) {
  await loadLang(l);
  applyDom();
  renderMenu();
  gameMenu?.refresh();
  sysBtns?.refresh();
  menuUi?.update();
  refreshOnline();
  if (lobby) renderLobby();
}

$('btn-start').addEventListener('click', () => (intent ? joinGroup() : startSolo()));
$('lobby-daily-on').addEventListener('change', (e) => { if (net?.isHost) net.setDaily(e.target.checked); });
$('btn-heroes-back').addEventListener('click', () => { netMsg(''); screen('menu'); menuUi?.refresh(); });

// The lobby's actions: a mode alone, a new room (daily group = the daily switched on), a listed room.
function playSolo(modeId) {
  if (modeId === 'daily') startSolo(daily());
  else toHeroes(null);
}
function createRoom({ mode: modeId, title, pw, max }) {
  title = cleanRoomName(title) || randomRoomName(currentLang());
  toRoom({ as: 'host', room: randomRoomId(), title, pw: String(pw || '').slice(0, 24), daily: modeId === 'dailyg', max });
}
function enterRoom({ room, pw, name }) {
  toRoom({ as: 'guest', room, title: name || room, pw: String(pw || '').slice(0, 24) });
}
// A room goes straight from the lobby to its waiting room; the hero is picked there.
function toRoom(next) {
  intent = next;
  netMsg('');
  joinGroup();
}
$('btn-again').addEventListener('click', () => (net ? backToLobby() : startSolo(dailyRun ? daily() : null)));
$('btn-menu').addEventListener('click', () => { leaveRoom(); toMenu(); });
$('btn-go').addEventListener('click', async () => {
  if (!net?.isHost) return;
  audio.play('click');
  const host = net;
  if (await nightAssets(hero) && net === host) host.start();
});
$('btn-leave').addEventListener('click', () => { leaveRoom(); toMenu(); });
$('btn-copy').addEventListener('click', async () => {
  const el = $('lobby-link');
  try { await navigator.clipboard.writeText(el.value); } catch { el.select(); document.execCommand?.('copy'); }
  $('btn-copy').textContent = t('lobby.copied');
  setTimeout(() => { $('btn-copy').textContent = t('lobby.copy'); }, 1500);
});

function syncSound() {
  sysBtns?.refresh();
  menuUi?.update();
}

// Shared Puddlehold menu and system buttons. The night pauses only when playing alone; in a
// group it goes on and the hero just stands still while the menu is open (as before).
const GM_KEYS = ['move', 'card', 'pause', 'sound', 'music', 'chat'];
function mountGameMenu() {
  const me = () => world?.player(myId);
  const clock = () => fmtTime(world?.t || 0);
  const vol = (kind) => ({ get: () => audio.getVolume(kind), set: (v) => audio.setVolume(kind, v) });
  gameMenu = mountMenu(document.body, {
    lang: currentLang,
    allGames: true,
    setLang,
    group: () => !!net,
    title: () => t('gm.title'),
    subtitle: () => {
      const p = me();
      return p ? t('gm.sub', { hero: t(`hero.${p.hero}.name`), lvl: p.level }) : '';
    },
    stats: () => {
      const p = me();
      return world ? [[t('gm.time'), clock()], [t('hud.kills'), world.kills], [t('hud.level'), p?.level ?? 1]] : [];
    },
    audio: { master: vol('master'), music: vol('music'), sfx: vol('sfx'), muted: audio.isMuted, toggleMute: () => { audio.setMuted(!audio.isMuted()); syncSound(); } },
    keys: () => GM_KEYS.filter((k) => k !== 'chat' || net).map((k) => [t(`gm.keys.${k}.k`), t(`gm.keys.${k}.d`)]),
    touch: () => [[t('gm.touch.drag.k'), t('gm.touch.drag.d')], [t('gm.touch.tap.k'), t('gm.touch.tap.d')], ['☰', t('gm.keys.pause.d')]],
    leave: () => (net ? { label: t('pause.leave'), hint: t('gm.groupHint') } : { label: t('pause.quit'), hint: t('gm.soloHint') }),
    onLeave: () => {
      if (net) { reportNight('quit'); leaveRoom(); toMenu(); } else if (world && !world.result) { quitting = true; world.end('loss'); }
    },
    onOpen: () => { paused = true; input.reset(); },
    onClose: () => { paused = false; },
  });
  sysBtns = mountSysButtons(document.body, {
    lang: currentLang,
    touchMusic: true,
    chat: { show: () => !!net && !!world, onClick: () => ($('chat-form').classList.contains('hidden') ? openChat() : closeChat()) },
    music: { on: () => !audio.isMusicOff(), toggle: () => { audio.setMusicOff(!audio.isMusicOff()); menuUi?.update(); } },
    sound: { on: () => !audio.isMuted(), toggle: () => { audio.setMuted(!audio.isMuted()); menuUi?.update(); } },
    menu: { onClick: () => { if (!world?.result) gameMenu.toggle(); } },
  });
  sysBtns.el.style.display = 'none';
}
mountGameMenu();
syncSound();

function toMenu() {
  if (world && !world.result) reportNight('quit');
  stopPresence();
  world = null; mode = null;
  input.reset();
  renderMenu();
  screen('menu');
  menuUi?.refresh();
  loadDailyTop();
}

// ---- room ----

function roomLink(room) {
  const u = new URL(location.href);
  u.search = '';
  // the test broker switch only travels on a local test server (see peer.js)
  if (testHooks()) for (const k of ['peerhost', 'peerport', 'peerpath', 'peersecure']) {
    const v = new URLSearchParams(location.search).get(k);
    if (v) u.searchParams.set(k, v);
  }
  u.searchParams.set('room', room);
  u.hash = '';
  return u.href;
}

async function joinGroup() {
  if (joining || net || !intent) return;
  audio.unlock();
  const room = normalizeRoom(intent.room);
  if (!room) { netMsg(t('err.room')); return; }
  const name = cleanName(store.get('name') || '');
  joining = true;
  renderMenu();
  netMsg(t('menu.connecting'));
  const handlers = {
    onLobby: (msg) => {
      // Only a change of a name we already knew is news (an invite starts with the bare id).
      const clean = cleanRoomName(msg.title);
      const known = cleanRoomName(lobby?.title);
      const renamed = !net?.isHost && clean && known && clean !== known;
      lobby = msg;
      if (renamed) addChat({ id: 'sys', name: '', c: 0, text: t('games.renamed', { room: clean }) });
      if (!$('lobby').classList.contains('hidden')) renderLobby();
    },
    onChat: addChat,
    onStart: beginGroupNight,
    onSnapshot: (s) => { if (mode === 'guest' && world instanceof GuestView) world.apply(s); },
    onEnd: (summary) => { endSummary = summary; if (mode === 'guest' && endTimer <= 0) endTimer = 1.6; },
    onClose: (key) => {
      const act = afterRoomClosed(key, mode === 'guest' && world instanceof GuestView ? world : null, endSummary);
      net = null; lobby = null; stopAnnounce?.(); stopAnnounce = null;
      if (act === 'end' || act === 'cut') { hostGone(key, act === 'cut'); return; }
      // the night goes on in the other tab: nothing reported from here
      if (act === 'silent') reported = true;
      toMenu(); netMsg(t(key));
    },
  };
  try {
    const opts = { room, name, hero, pw: intent.pw, title: intent.title, as: intent.as, daily: !!intent.daily, max: intent.max };
    try {
      net = await joinRoom(opts, handlers);
    } catch (e) {
      // A clash of random room ids: try once more under a fresh one.
      if (e.message !== 'taken' || intent.as !== 'host') throw e;
      opts.room = intent.room = randomRoomId();
      net = await joinRoom(opts, handlers);
    }
    if (net.isHost) {
      net.readInput = () => (paused ? { mx: 0, my: 0 } : input.read());
      const host = net;
      stopAnnounce = announceRoom(() => (net === host ? host.roomState() : null), {
        // The list refused the name (word filter): the game goes on under a harmless one.
        onRefused: () => {
          const title = randomRoomName(currentLang());
          host.setTitle(title);
          addChat({ id: 'sys', name: '', c: 0, text: t('games.nameRefused', { room: title }) });
        },
      });
    }
    history.replaceState(null, '', roomLink(net.room));
    netMsg('');
    prepareNight(hero);
    myId = net.pid;
    lobby ??= { room: net.room, title: intent.title === net.room ? '' : intent.title, players: [], running: false };
    renderLobby();
    screen('lobby');
    // Joined a running night: its start may have come before `net` was set.
    if (!net.isHost && net.inNight && mode !== 'guest') beginGroupNight();
  } catch (e) {
    net = null;
    const key = e.message?.startsWith('err.') ? e.message : 'err.connect';
    // A wrong password or a vanished game sends the guest back to the lobby with the note; a
    // locked game (also one reached by an invite link) gets its password field there.
    if (intent.as === 'guest' && (key === 'err.password' || key === 'err.gameGone')) {
      screen('menu');
      joining = false;
      netMsg(t(key));
      if (key === 'err.password') menuUi?.askPassword(intent.room, intent.title === intent.room ? '' : intent.title);
    } else {
      screen('menu');
      netMsg(t(key));
    }
  } finally {
    joining = false;
    show('loading', false);
    renderMenu();
  }
}

// ---- open rooms (menu) ----

let stopAnnounce = null;

// "N players in Puddlehold right now" above the lobby, from the Chronik presence count.
async function refreshOnline() {
  try {
    const api = await loadApi();
    if (!api) return;
    const r = await fetch(`${api}/v1/presence`);
    const n = r.ok ? ((await r.json())?.online | 0) : 0;
    menuUi?.setOnline(n >= 1 ? n : null);
  } catch { /* no count shown */ }
}

function leaveRoom() {
  stopAnnounce?.();
  stopAnnounce = null;
  if (net) net.close();
  net = null;
  lobby = null;
  chatLines = [];
  renderChat();
  const u = new URL(location.href);
  u.searchParams.delete('room');
  history.replaceState(null, '', u.href);
}

function renderLobby() {
  if (!net || !lobby) return;
  const title = cleanRoomName(lobby.title) || intent?.title || net.room;
  $('lobby-title').textContent = t('lobby.title', { room: title }) + (lobby.lock ? ' · ' : '');
  if (lobby.lock) $('lobby-title').append(markIcon('mark_lock'), ` ${t('lobby.locked')}`);
  $('lobby-chat-input').placeholder = t('chat.ph');
  $('lobby-link').value = roomLink(net.room);
  const list = $('lobby-list');
  list.textContent = '';
  const players = Array.isArray(lobby.players) ? lobby.players : [];
  players.forEach((m, i) => {
    const row = document.createElement('div');
    row.className = 'lobby-entry';
    row.append(iconCanvas(`portrait_${isHero(m.hero) ? m.hero : 'karl'}`, 64));
    const txt = document.createElement('div');
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.style.color = PLAYER_COLORS[i] || '#2b1a0e';
    nm.style.textShadow = 'var(--ink-outline)';
    nm.textContent = m.name || '?';
    if (m.id === 'host') nm.append(' ', markIcon('mark_crown'));
    if (m.id === myId) nm.append(` (${t('lobby.you')})`);
    const hr = document.createElement('div');
    hr.className = 'hr';
    hr.textContent = isHero(m.hero) ? t(`hero.${m.hero}.name`) : '';
    txt.append(nm, hr);
    row.append(txt);
    list.append(row);
  });
  const seats = Number.isInteger(lobby.max) && lobby.max >= 2 && lobby.max <= MAX_PLAYERS ? lobby.max : MAX_PLAYERS;
  for (let i = players.length; i < seats; i++) {
    const row = document.createElement('div');
    row.className = 'lobby-entry empty';
    list.append(row);
  }
  heroGrid($('lobby-heroes'), (h) => { net?.setHero(h); renderLobby(); });
  heroDetail($('lobby-hero-detail'));
  const dl = lobby.daily;
  $('lobby-daily-on').checked = !!dl;
  $('lobby-daily-on').disabled = !net.isHost || lobby.running;
  const dd = daily();
  $('lobby-daily-text').textContent = t('daily.group', { mod: t(`daily.mod.${(dl || dd).mod}.name`), desc: t(`daily.mod.${(dl || dd).mod}.desc`) });
  show('lobby-daily-row', net.isHost || !!dl);
  show('btn-go', net.isHost);
  $('btn-go').disabled = !net.isHost || lobby.running;
  $('lobby-wait').textContent = net.isHost ? t('lobby.hostHint') : lobby.running ? t('lobby.running') : t('lobby.wait');
}

function backToLobby() {
  if (!net) return;
  if (net.isHost) net.toLobby();
  world = null; mode = null;
  input.reset();
  renderLobby();
  screen('lobby');
}

// ---- the night ----

function resetNight() {
  renderer.fx = []; renderer.corpses = []; renderer.numbers = []; renderer.cones = [];
  input.reset();
  hudReady = false;
  gameMenu.close();
  paused = false;
  acc = 0;
  endTimer = 0;
  endSummary = null;
  reported = false;
  quitting = false;
  cutShort = false;
  netMsg('');
  startPresence();
  startMatch();
  $('btn-again').textContent = t(net ? 'end.lobby' : 'end.again');
  show('chat', !!net);
  closeChat();
  renderChat();
  screen('hud');
  syncSound();
}

// ---- chat (group only) ----

const CHAT_SHOW_S = 30; // in a night, lines fade out after this long
let chatLines = [];

function addChat(m) {
  if (!m.text) return;
  if (m.id !== 'sys' && m.id !== myId && isMuted(m.name)) return;
  chatLines.push({ ...m, at: performance.now() });
  if (chatLines.length > 40) chatLines.shift();
  audio.play('click');
  renderChat();
}

function renderChat() {
  for (const [id, n] of [['lobby-chat-log', 40], ['chat-log', 6]]) {
    const box = $(id);
    box.textContent = '';
    for (const m of chatLines.slice(-n)) {
      const line = document.createElement('div');
      line.className = 'chat-line';
      line.dataset.at = m.at;
      const b = document.createElement('b');
      b.style.color = PLAYER_COLORS[m.c] || '#fff';
      // Notes from the game itself (renames) come without a speaker.
      if (m.id === 'sys') line.classList.add('sys');
      else b.textContent = `${m.name || '?'}: `;
      line.append(b, m.text);
      // Melden (Digital Services Act): a ⚑ on every line someone else wrote.
      if (m.id !== 'sys' && m.id !== myId) {
        line.append(flagButton(currentLang(), () => {
          reportLine({ api: loadApi(), lang: currentLang(), game: 'survivor', name: m.name || '?', text: m.text }).then((a) => {
            if (!a) return;
            chatLines = chatLines.filter((x) => x !== m && (x.id === 'sys' || x.id === myId || !isMuted(x.name)));
            renderChat();
          });
        }));
      }
      box.append(line);
    }
    box.scrollTop = box.scrollHeight;
  }
  fadeChat();
}

function fadeChat() {
  const open = !$('chat-form').classList.contains('hidden');
  const now = performance.now();
  for (const el of $('chat-log').children) el.classList.toggle('old', !open && now - Number(el.dataset.at) > CHAT_SHOW_S * 1000);
}

function sendChat(input) {
  const text = input.value.trim();
  if (text && net) net.chat(text);
  input.value = '';
}

function openChat() {
  if (!net || !world) return;
  input.reset();
  show('chat-form', true);
  $('chat-input').placeholder = t('chat.ph');
  for (const b of document.querySelectorAll('[data-quick]')) b.textContent = t(`chat.quick.${b.dataset.quick}`);
  fadeChat();
  $('chat-input').focus();
}

function closeChat() {
  show('chat-form', false);
  $('chat-input').blur();
  fadeChat();
}

$('chat-send').addEventListener('click', () => { sendChat($('chat-input')); closeChat(); });
$('chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { sendChat($('chat-input')); closeChat(); e.preventDefault(); }
  else if (e.key === 'Escape') closeChat();
});
for (const b of document.querySelectorAll('[data-quick]')) {
  b.addEventListener('click', () => { if (net) net.chat(t(`chat.quick.${b.dataset.quick}`)); closeChat(); });
}
$('lobby-chat-send').addEventListener('click', () => sendChat($('lobby-chat-input')));
$('lobby-chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat($('lobby-chat-input')); });
// the chat form sits on the canvas: its touches are not the movement stick
for (const ev of ['touchstart', 'mousedown', 'pointerdown']) $('chat').addEventListener(ev, (e) => e.stopPropagation(), { passive: true });

// The host left (or crashed) during a night: instead of the menu the guest sees the end screen
// with what the group reached until then, and the banner says why (SV-14). Nothing goes on a
// list for such a night (reported as given up).
function hostGone(key, cut) {
  const u = new URL(location.href);
  u.searchParams.delete('room');
  history.replaceState(null, '', u.href);
  chatLines = [];
  renderChat();
  show('chat', false);
  netMsg(t(key));
  $('btn-again').textContent = t('end.again');
  // a night already decided (the end message got lost) keeps its outcome
  if (!endSummary) endSummary = world.summary();
  if (cut) {
    cutShort = true;
    quitting = true;
    world.result = 'cut';
  }
  if ($('end').classList.contains('hidden') && endTimer <= 0) showEnd();
}

// The world sheets the menu did not need (and the own hero) are in before a night starts; the
// other figures follow in the background (SV-26). A slow line shows the loading cover meanwhile.
let nightWait = null;
async function nightAssets(heroKey) {
  prepareNight(heroKey);
  startPrefetch();
  if (!worldPending()) return true;
  if (nightWait) return false; // a second tap while waiting
  $('loading').textContent = t('menu.loading');
  show('loading', true);
  nightWait = Promise.race([worldReady(), new Promise((r) => setTimeout(r, 20000))]);
  try { await nightWait; } finally { nightWait = null; show('loading', false); }
  return true;
}

// `d` set: the daily challenge with its fixed seed, hero and handicap.
async function startSolo(d = null) {
  audio.unlock();
  audio.play('click');
  leaveRoom();
  if (!(await nightAssets(d ? d.hero : hero))) return;
  mode = 'solo';
  myId = 'me';
  dailyRun = d;
  world = new Game({ seed: d ? d.seed : (Math.random() * 2 ** 31) >>> 0, mod: d?.mod });
  world.addPlayer({ id: myId, hero: d ? d.hero : hero });
  resetNight();
}

function beginGroupNight(msg) {
  if (!net) return;
  // never waits: the host's night already runs; missing sheets show up when they arrive
  prepareNight(hero);
  startPrefetch();
  dailyRun = cleanDaily(msg?.daily);
  mode = net.isHost ? 'host' : 'guest';
  myId = net.pid;
  world = net.isHost ? net.game : new GuestView(myId);
  resetNight();
}

function choose(i) {
  if (!world || (paused && mode === 'solo')) return;
  if (mode === 'solo') { if (world.choose(myId, i)) audio.play('click'); return; }
  const me = world.player(myId);
  if (me && Array.isArray(me.offer) && me.offer[i]) { net?.pick(i, me.offer[i]); audio.play('click'); }
}

// Solo pauses the night; in a group the night goes on and the menu only offers to leave.
function setPaused(on) {
  if (!world || world.result) return;
  if (on) gameMenu.open(); else gameMenu.close();
}

addEventListener('keydown', (e) => {
  // Esc must close the menu even while one of its sliders has the focus.
  if (world && gameMenu.isOpen() && e.code === 'Escape') { gameMenu.close(); return; }
  if (!world || e.target instanceof HTMLInputElement) return;
  if ((e.code === 'Enter' || e.code === 'NumpadEnter') && net && !world.result) { openChat(); e.preventDefault(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!world.result) gameMenu.toggle(); } // not over the end screen
  else if (e.code === 'KeyM') { audio.setMuted(!audio.isMuted()); syncSound(); }
  else if (e.code === 'KeyN') { audio.setMusicOff(!audio.isMusicOff()); syncSound(); }
  else if (/^Digit[1-4]$/.test(e.code) || /^Numpad[1-4]$/.test(e.code)) choose(Number(e.code.at(-1)) - 1);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'solo' && world && !world.result) setPaused(true); });
// pagehide already closed the peer; a room restored from the back-forward cache is dead, so start fresh.
addEventListener('pageshow', (e) => { if (e.persisted && net) location.reload(); });

function drainEvents() {
  if (mode === 'host') return net ? net.localEvents.splice(0) : [];
  return world.events.splice(0);
}

function playerName(id) {
  const p = world.player(id);
  return p ? p.name || '?' : '?';
}

// Position of a world event for the sound engine (distance and pan against the camera).
const at = (ev) => ({ x: ev.x, y: ev.y, cam: { x: renderer.camX, y: renderer.camY } });

function handleEvents() {
  for (const ev of drainEvents()) {
    renderer.onEvent(ev, world);
    const mine = ev.id === myId;
    switch (ev.t) {
      case 'dmg': audio.play('hit', { ...at(ev), w: ev.w }); break;
      case 'death': audio.play('kill', at(ev)); break;
      case 'gem': audio.play('gem'); break;
      case 'hurt': if (mine) audio.play('hurt'); break;
      case 'level': if (mine) audio.play('level'); break;
      case 'boss': audio.play('boss'); hud.banner(t('msg.boss', { type: ev.type }), 4); break;
      case 'event': audio.play('warn'); hud.banner(t(`msg.${ev.kind}`, { type: ev.type }), 3); break;
      case 'evolve': if (mine) { audio.play('chest'); hud.banner(t('msg.evolve', { name: t(`evolve.${ev.key}.name`) }), 4); } break;
      case 'phase': audio.play('boss'); hud.banner(t(`msg.knight${ev.n}`), 4); break;
      case 'fx': if (ev.k === 'slam') audio.play('slam', at(ev)); else if (ev.k === 'meteor') audio.play('boom', at(ev)); break;
      case 'chest':
        if (mine && Array.isArray(ev.cards)) { audio.play('chest'); hud.banner(t('msg.chest', { list: ev.cards.map(cardName).join(', ') }), 6); }
        break;
      case 'heal': if (mine) { audio.play('heal'); hud.banner(t('msg.heal'), 2); } break;
      case 'fall':
        if (mode === 'solo') break;
        if (mine) hud.banner(t('msg.ghost'), 8); else hud.banner(t('msg.fallen', { name: playerName(ev.id) }), 3);
        audio.play('hurt');
        break;
      case 'revive':
        audio.play('heal');
        hud.banner(mine ? t('msg.revived') : t('msg.revivedOther', { name: playerName(ev.id) }), 2.5);
        break;
      case 'end': audio.endTune(ev.result === 'win'); endTimer = 1.6; break;
      default:
    }
  }
}

function cell(tr, text, cls) {
  const td = document.createElement('td');
  td.textContent = text;
  if (cls) td.className = cls;
  tr.append(td);
}

// Anonymous totals for the Chronik on puddlehold.com, once per night and player: own kills,
// own hero, the night's length and outcome. Nothing is sent below a minute.
function reportNight(result, s = null) {
  if (reported || !world) return;
  reported = true;
  stopPresence();
  const me = world.player(myId);
  const mine = s ? (s.players || []).find((p) => p.id === myId) : null;
  const night = ++nightNo;
  reportMatch({
    mode: mode === 'solo' ? 'single' : 'multi', dur: s ? s.seconds : world.t, result,
    kills: mine ? mine.kills : me ? me.kills : 0, hero: me?.hero, wave: s ? s.bosses : undefined,
    daily: dailyRun?.day, bossT: s?.bossT,
  }, {
    onRecord: result === 'quit' ? undefined : (d) => nameRecord(d, night),
    onFail: () => { if (night === nightNo) show('end-sync', true); },
    // for a night played without a network: the record is entered under this name later
    nick: result === 'quit' ? null : cleanName(store.get('name')) || null,
    ...chronikTest,
  });
}

// Local test switch: ?chronik=fail makes every report fail (testHooks() only, never live).
const chronikTest = testHooks() && new URLSearchParams(location.search).get('chronik') === 'fail'
  ? { loc: { origin: 'https://puddlehold.com' }, fetchFn: () => Promise.reject(new Error('test')), retryMs: 300 }
  : {};

// A top-ten night is entered under the player name from the menu, without asking again.
async function nameRecord(d, night) {
  const name = cleanName(store.get('name'));
  const say = (key, vars) => { if (dailyRun) key = key.replace('end.rank', 'end.dailyRank'); if (night === nightNo) { $('end-rank').textContent = t(key, vars); show('end-rank', true); } };
  if (!name) { say('end.rankNoName', { rank: d.rank }); return; }
  const r = await submitScore(d.token, name);
  if (Number.isInteger(r.rank)) say('end.rank', { rank: r.rank, name });
  else if (r.error === 'nick') say('end.rankBadName', { rank: d.rank });
}

function showEnd() {
  const s = mode === 'guest' ? endSummary : world.summary();
  if (!s) { endTimer = 0.3; return; } // the summary is still on its way
  reportNight(quitting ? 'quit' : s.win ? 'win' : 'loss', s);
  const mine = (s.players || []).find((p) => p.id === myId) || {};
  const solo = mode === 'solo';
  gameMenu.close();
  show('hud', false);
  sysBtns.el.style.display = 'none';
  paused = false;
  const timeUp = !s.win && !!s.timeUp; // the finale ran out of time while heroes still stood
  $('end-title').textContent = t(cutShort ? 'end.cut' : s.win ? 'end.win' : timeUp ? 'end.timeUp' : 'end.loss');
  $('end-text').textContent = t(cutShort ? 'end.cutText' : s.win ? 'end.winText' : timeUp ? 'end.timeUpText' : solo ? 'end.lossText' : 'end.lossGroup');
  const lang = currentLang();
  // null: a number this guest does not know (the host vanished, SV-14)
  const num = (v) => (v === null ? '–' : Number(v || 0).toLocaleString(lang));
  const plus = (v) => `+${num(v)}`;
  // How the score came about (03.11.2026): each part with its points, then the own night.
  const parts = s.parts || scoreParts(s);
  const bossT = Array.isArray(s.bossT) ? s.bossT : [];
  const tempo = bossT.filter((v) => v > 0).map(fmtTime).join(' · ') || '–';
  const rows = [
    [t('end.kills'), num(s.kills), plus(parts.kills)],
    [t('end.time'), fmtTime(s.seconds), plus(parts.time)],
    [t('end.bosses'), String(s.bosses), plus(parts.bosses)],
    [t('end.tempo'), tempo, plus(parts.tempo)],
    [t('end.winBonus'), s.win ? '✓' : '–', plus(parts.win)],
    [t(solo ? 'end.score' : 'end.groupScore'), '', num(s.score), 'total'],
    [t('end.level'), String(mine.level ?? '–'), ''],
    [t('end.dmgDone'), num(mine.dmg), ''],
    [t('end.taken'), num(mine.taken), ''],
    [t('end.evos'), String(mine.evo ?? 0), ''],
  ];
  const tbl = $('end-stats');
  tbl.textContent = '';
  for (const [a, b, c, cls] of rows) {
    const tr = document.createElement('tr');
    if (cls) tr.className = cls;
    cell(tr, a); cell(tr, b); cell(tr, c);
    tbl.append(tr);
  }
  $('end-hint').textContent = t('end.scoreHint');
  const pt = $('end-players');
  pt.textContent = '';
  if (!solo) {
    const head = document.createElement('tr');
    for (const k of ['end.player', 'end.level', 'end.kills', 'end.dmg', 'end.takenShort']) cell(head, t(k));
    pt.append(head);
    for (const p of [...s.players].sort((a, b) => (b.kills ?? -1) - (a.kills ?? -1))) {
      const tr = document.createElement('tr');
      cell(tr, `${p.name || '?'}${p.gone ? ` (${t('hud.left')})` : ''}`);
      tr.firstChild.style.color = PLAYER_COLORS[p.slot] || '#fff';
      cell(tr, String(p.level), 'num'); cell(tr, num(p.kills), 'num'); cell(tr, num(p.dmg), 'num'); cell(tr, num(p.taken), 'num');
      pt.append(tr);
    }
  }
  show('end-players', !solo);
  let isBest = false;
  if (solo && !dailyRun) {
    const best = Number(store.get('best') || 0);
    isBest = s.score > best;
    if (isBest) store.set('best', String(s.score));
  }
  show('end-best', isBest);
  show('end-rank', false);
  $('end-sync').textContent = t('end.syncFail');
  show('end-sync', false);
  show('end', true);
}

// Frame watch: when most frames of a running night take longer than ~35 fps allows, the
// renderer drops to a coarser backing store (once per window, never back up in this session).
const fw = { t: 0, n: 0, slow: 0 };
function watchFrames(dt) {
  if (dt <= 0 || dt > 0.2) return; // tab switches and stalls say nothing about the frame rate
  fw.t += dt; fw.n++;
  if (dt > 0.028) fw.slow++;
  if (fw.t < 3) return;
  if (fw.slow > fw.n * 0.5) renderer.lowerQuality();
  fw.t = 0; fw.n = 0; fw.slow = 0;
}

const hurtEdge = new HurtEdge();

// Sheets that came after the night began: slot, card and team icons are drawn again.
onAssets(() => { const me = world?.player(myId); if (me && hudReady) hud.redrawIcons(me); });

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - (lastT || now)) / 1000);
  lastT = now;
  if (!world) { hurtEdge.update(null, 0); audio.musicTick(false, 0, true); return; }
  let alpha = 1;
  // Solo holds the night while a card is open (27.10.2026); a group keeps the timer and shield.
  const hold = mode === 'solo' && !!world.player(myId)?.offer;
  if (mode === 'solo') {
    if (hold) acc = 0;
    else if (!paused && !world.result) {
      acc += dt;
      while (acc >= DT && !world.player(myId)?.offer) {
        acc -= DT;
        for (const p of world.players) { p.px = p.x; p.py = p.y; }
        for (const e of world.enemies) { e.px = e.x; e.py = e.y; }
        world.setInput(myId, input.read());
        world.step();
      }
    }
    alpha = paused || hold || world.result ? 1 : acc / DT;
  } else if (mode === 'host') {
    // The sim ticks from a worker, out of step with the screen: add the time since its last tick.
    alpha = world.result || !net?.last ? 1 : Math.min(1, (net.acc + Math.max(0, now - net.last) / 1000) / DT);
  } else {
    const inp = paused ? { mx: 0, my: 0 } : input.read();
    world.advance(dt, inp);
    if (world.local && !world.result) net?.sendInput(inp, world.local, world.seq);
    alpha = world.alpha();
  }
  handleEvents();
  if (!world) return; // an event or a closed room may have ended the night
  const me = world.player(myId);
  if (me && !hudReady) {
    hud.reset(me); hudReady = true;
    if (dailyRun) hud.banner(t('daily.banner', { mod: t(`daily.mod.${dailyRun.mod}.name`), desc: t(`daily.mod.${dailyRun.mod}.desc`) }), 5);
  }
  hud.hold = renderer.hold = mode === 'solo' && !!me?.offer; // fresh: a card may have opened this frame
  renderer.draw(world, myId, alpha, mode === 'solo' && (paused || hold) ? 0 : dt);
  if (!paused && !hold && !world.result) watchFrames(dt);
  if (me) hud.update(world, me, dt);
  hurtEdge.update(me && me.alive && !me.ghost ? me.hp / me.maxHp : null, paused || hold ? 0 : dt);
  audio.musicTick(!world.result, world.enemies.some((e) => e.boss) ? 2 : world.t > 90 ? 1 : 0);
  if (net && (chatFadeT -= dt) <= 0) { chatFadeT = 0.5; fadeChat(); }
  if (endTimer > 0) { endTimer -= dt; if (endTimer <= 0) showEnd(); }
}

// ---- boot ----

async function boot() {
  // Counted on puddlehold.com from the menu on, not only during a night.
  initPresence();
  await loadLang(savedLang());
  applyDom();
  menuUi = mountLobby($('menu-lobby'), {
    game: 'survivor',
    lang: currentLang,
    setLang,
    music: { on: () => !audio.isMusicOff(), toggle: () => { audio.setMusicOff(!audio.isMusicOff()); syncSound(); } },
    name: { get: () => store.get('name') || '', set: (v) => store.set('name', cleanName(v)) },
    roomTitle: () => randomRoomName(currentLang()),
    api: loadApi(),
    onCreate: createRoom,
    onJoin: enterRoom,
    onSolo: playSolo,
    // The daily trial brings its own hero; the other solo night asks for one next.
    next: (mode) => (mode === 'daily' ? '' : 'hero'),
    extra: dailyHtml,
    foot: menuFoot,
  });
  // Opened from puddlehold.com or another game's lobby: open a room or start a mode right away.
  // A join (?room=..&join=1) stays with readJoinLink below, which also takes the password.
  const handover = new URLSearchParams(location.search).get('join') === '1' ? null : readHandover('survivor');
  if (handover && handover.kind !== 'join') {
    const u = new URL(location.href);
    u.searchParams.delete('new'); u.searchParams.delete('play');
    try { history.replaceState(null, '', u.href); } catch { /* ignore */ }
  }
  // An invite (?room=ID from a lobby's copied link) leads to the hero choice for that game; a
  // join link from the landing page (?room=ID&join=1) enters it once the assets are in.
  const q = normalizeRoom(new URLSearchParams(location.search).get('room'));
  const link = readJoinLink('survivor');
  if (link) {
    try { history.replaceState(null, '', cleanJoinUrl(location.href)); } catch { /* ignore */ }
  }
  // Only what the menu shows; the night's sheets come with the hero choice or a room (SV-26).
  await loadAssets((f) => { $('loading').textContent = `${t('menu.loading')} ${Math.round(f * 100)} %`; });
  // Straight into a room: the loading cover stays up while connecting, so the menu never flashes.
  const direct = !!(link && normalizeRoom(link.room)) || !!q || handover?.kind === 'create';
  if (direct) $('loading').textContent = t('menu.connecting');
  else show('loading', false);
  renderMenu();
  refreshOnline();
  setInterval(() => { if (!document.hidden && !net) refreshOnline(); }, 60_000);
  screen('menu');
  if (link && normalizeRoom(link.room)) {
    toRoom({ as: 'guest', room: link.room, title: link.room, pw: link.pw });
  } else if (q) {
    toRoom({ as: 'guest', room: q, title: q, pw: '' });
  } else if (handover?.kind === 'create') {
    createRoom(handover);
  } else if (handover?.kind === 'solo') {
    playSolo(handover.mode);
  }
  loadDailyTop();
  requestAnimationFrame(frame);
}

// A file that fails to load while the loading cover is up ends in the "Loading failed" page of
// js/boot.js (text built in there, since the language file may be what is missing).
boot().catch((e) => {
  if ($('loading').classList.contains('hidden') || !globalThis.survivorBootFail) throw e;
  globalThis.survivorBootFail(e);
});

// For the browser tests on a local server only: the online lists must not be fed from the console (X-20).
if (testHooks()) globalThis.survivor = { get game() { return world; }, get mode() { return mode; }, get net() { return net; }, renderer, WEAPONS, audio, hud, pendingAssets };
