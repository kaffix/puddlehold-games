// Boot, menus, lobby and the frame loop.
import { loadLang, savedLang, applyDom, t, currentLang, pname } from './i18n.js';
import { loadAssets, thumb, thumbCanvas } from './assets.js';
import { World } from './world.js';
import { Renderer, TW, TH } from './render.js';
import { Hud } from './hud.js';
import { bindPoi, poiEvent } from './poi.js';
import { Input } from './input.js';
import { LocalConnection, OnlineConnection, joinP2P, hostP2P, P2PHost, cleanPw } from './net.js';
import { randomRoomName, cleanRoomName, randomRoomId } from './lobbynames.js';
import { announceRoom } from './rooms.js';
import { readJoinLink, cleanJoinUrl, inviteUrl } from './joinlink.js';
import { loadApi, reportMatch, submitScore, clearLegacy, initPresence, startPresence, startMatch, stopPresence, pendingMatch, resumeMatch } from './chronik.js';
import { uiSound, soundEngine, toggleMute } from './audio.js';
import { mountLobby, readHandover } from '../vendor/puddlehold-lobby/lobby.js';
import { flagButton, isMuted as isNameMuted, reportLine } from '../vendor/puddlehold-lobby/report.js';
import { mountMenu as mountGameMenu, mountSysButtons } from '../vendor/puddlehold-hud/menu.js';
import { COLORS, FACTION_LIST, BUILDINGS, UNITS, AI_LEVELS, MAX_PLAYERS, STAT_KEYS } from '../shared/data.js';

const $ = (id) => document.getElementById(id);
const pref = (k, d) => { try { return localStorage.getItem(`fs.rts.${k}`) ?? d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`fs.rts.${k}`, v); } catch { /* ignore */ } };
// Rejoin ticket of the current online battle ({ room, token, dropped, mid }), kept per tab so a
// reload after a dropped connection can take the base back (Game.rejoin, 2 minutes); mid is the
// Chronik match ticket, carried over so the battle still counts after the rejoin.
const REJOIN_KEY = 'fs.rts.rejoin';
const REJOIN_MS = 115000;
const ticket = {
  get() { try { return JSON.parse(sessionStorage.getItem(REJOIN_KEY)) || null; } catch { return null; } },
  set(v) { try { if (v) sessionStorage.setItem(REJOIN_KEY, JSON.stringify(v)); else sessionStorage.removeItem(REJOIN_KEY); } catch { /* ignore */ } },
};

const app = { conn: null, pid: null, p2p: false, fac: FACTION_LIST.includes(pref('fac')) ? pref('fac') : 'kingdom', lobby: null, local: false };
const ui = { selected: new Set(), mode: null, placing: null, drag: null, buildMenu: false, groups: {}, playing: false, paused: false };
let world, renderer, hud, input;
// LOR-35: the menu shows at once; the game view (world, renderer, HUD, input) is built when the
// sprite sheets are in. connect() waits for this.
let gameReady = null;
let menuUi = null; // the Puddlehold lobby on the menu screen (mountLobby)
let gameMenu = null; // shared pause menu and top-right system buttons (mountGameMenu)
let sysBtns = null;

function show(id) {
  for (const s of ['menu', 'lobby']) $(s).classList.toggle('hidden', s !== id);
  $('hud').classList.toggle('hidden', id !== 'game');
}

function send(msg) {
  app.conn?.send(msg);
}

// ---------- lobby ----------
function bindOpt(sel, value, disabled, onchange) {
  // Leave a dropdown the user is operating alone; the next lobby state carries the result.
  if (document.activeElement !== sel) sel.value = value;
  sel.disabled = disabled;
  sel.onchange = () => onchange(sel.value);
}

// The lobby state arrives several times per second. Rebuilding the player table each time
// destroyed open dropdowns, so it is redrawn only when its content changed and no lobby
// dropdown is in use; a deferred redraw runs once the dropdown loses focus.
function renderLobby(L, force = false) {
  app.lobby = L;
  renderChat(L.chat || []);
  // A refused start comes once with the next lobby state; the hint shows it until the next redraw.
  if (L.err) { app.lobbyNote = L.err; force = true; }
  const sig = JSON.stringify([L.host, L.opts, L.ready, L.starting, L.pl, app.pid, currentLang()]);
  if (!force && sig === app.lobbySig) return;
  const active = document.activeElement;
  if (active?.tagName === 'SELECT' && $('lobby').contains(active)) {
    if (!active.dataset.deferred) {
      active.dataset.deferred = '1';
      const ac = new AbortController();
      const redraw = () => {
        ac.abort();
        delete active.dataset.deferred;
        // Let the select's own change handler run first.
        setTimeout(() => { if (app.lobby && !ui.playing) { active.blur(); renderLobby(app.lobby, true); } });
      };
      active.addEventListener('change', redraw, { signal: ac.signal });
      active.addEventListener('blur', redraw, { signal: ac.signal });
    }
    return;
  }
  app.lobbySig = sig;
  drawLobby(L);
}

function drawLobby(L) {
  const isHost = L.host === app.pid;
  const tbl = $('lobby-players');
  tbl.innerHTML = '';
  for (const p of L.pl) {
    const tr = document.createElement('tr');
    const td = (el) => { const c = document.createElement('td'); if (typeof el === 'string') c.textContent = el; else if (el) c.appendChild(el); tr.appendChild(c); return c; };
    const sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = COLORS[p.slot];
    td(sw);
    const emblem = thumbCanvas(`emblem_${p.fac}`, 28);
    emblem.className = 'emblem';
    emblem.title = t(`fac.${p.fac}.name`);
    td(emblem);
    const me = p.pid === app.pid;
    const nameCell = td(`${pname(p)}${me ? ` (${t('lobby.you')})` : ''}${p.pid === L.host ? ` · ${t('lobby.host')}` : ''}`);
    const ready = p.ai || p.pid === L.host || p.ready;
    if (!p.ai && p.pid !== L.host) {
      const b = document.createElement('b');
      b.className = ready ? 'ready on' : 'ready';
      b.textContent = ready ? ` ✓ ${t('lobby.isReady')}` : ' …';
      nameCell.appendChild(b);
    }
    const canEdit = me || (isHost && p.ai);
    const fac = document.createElement('select');
    for (const f of FACTION_LIST) { const o = document.createElement('option'); o.value = f; o.textContent = t(`fac.${f}.name`); fac.appendChild(o); }
    fac.value = p.fac;
    fac.disabled = !canEdit;
    fac.onchange = () => { send({ t: 'cfg', pid: p.pid, fac: fac.value }); if (me) { app.fac = fac.value; setPref('fac', fac.value); setTheme(fac.value); } };
    td(fac);
    const team = document.createElement('select');
    for (let i = 1; i <= MAX_PLAYERS; i++) { const o = document.createElement('option'); o.value = i; o.textContent = `${t('lobby.team')} ${i}`; team.appendChild(o); }
    team.value = p.team;
    team.disabled = !canEdit;
    team.onchange = () => send({ t: 'cfg', pid: p.pid, team: Number(team.value) });
    td(team);
    if (p.ai) {
      const lv = document.createElement('select');
      for (const l of AI_LEVELS) { const o = document.createElement('option'); o.value = l; o.textContent = t(`ai.${l}`); lv.appendChild(o); }
      lv.value = p.ai;
      lv.disabled = !isHost;
      lv.onchange = () => send({ t: 'cfg', pid: p.pid, level: lv.value });
      td(lv);
      if (isHost) {
        const rm = document.createElement('button');
        rm.className = 'btn small';
        rm.textContent = t('lobby.remove');
        rm.onclick = () => send({ t: 'ai', op: 'del', pid: p.pid });
        td(rm);
      } else td('');
    } else { td(''); td(''); }
    tbl.appendChild(tr);
  }
  const o = L.opts || { map: 'normal', res: 'normal' };
  bindOpt($('sel-map'), o.map, !isHost, (v) => send({ t: 'opt', map: v }));
  bindOpt($('sel-res'), o.res, !isHost, (v) => send({ t: 'opt', res: v }));
  const seats = L.max || MAX_PLAYERS;
  $('btn-add-ai').disabled = !isHost || L.pl.length >= seats;
  $('sel-ai-level').disabled = !isHost;
  $('btn-go').classList.toggle('hidden', !isHost);
  // LOR-24: one team alone would win at once; the host needs at least two teams.
  const teams = new Set(L.pl.map((p) => p.team)).size;
  $('btn-go').disabled = !isHost || L.pl.length < 2 || teams < 2 || !L.ready || L.starting;
  const meRow = L.pl.find((p) => p.pid === app.pid);
  $('btn-ready').classList.toggle('hidden', isHost);
  $('btn-ready').textContent = t(meRow?.ready ? 'lobby.notReady' : 'lobby.ready');
  $('btn-ready').classList.toggle('on', !!meRow?.ready);
  // LOR-26: the reason the start waits comes first; a full room names its own seat count.
  const note = app.lobbyNote;
  app.lobbyNote = null;
  $('lobby-hint').textContent = note ? t(note) : !isHost ? (meRow?.ready ? t('lobby.waitHost') : t('lobby.readyHint'))
    : !L.ready ? t('lobby.waitReady') : L.pl.length >= 2 && teams < 2 ? t('lobby.oneTeam')
    : L.pl.length >= seats ? t('lobby.full', { n: seats }) : t('lobby.hostHint');
  // LOR-23 (E-08): the host's browser runs the battle; say so before it starts.
  $('lobby-hostnote').classList.toggle('hidden', !!app.local);
}

// Lobby chat: the lobby state carries the last lines; only new ones are appended.
function renderChat(lines) {
  const log = $('chat-log');
  for (const c of lines) {
    if (c.id <= (app.chatSeen || 0)) continue;
    app.chatSeen = c.id;
    const line = chatLine(c);
    if (line) log.appendChild(line);
    // Start countdown: one drum tick per number, the faction call when the map opens.
    if (c.sys === 'start') { uiSound('countTick', { n: c.n }); app.countdown = true; }
  }
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}

function chatLine(c) {
  const d = document.createElement('div');
  if (c.sys === 'start') {
    d.className = 'sys';
    d.textContent = t('lobby.startIn', { n: c.n });
    return d;
  }
  const other = !!c.from && c.from !== app.pid;
  if (other && isNameMuted(c.name)) return null;
  const n = document.createElement('b');
  n.style.color = COLORS[c.slot] || '#ccc';
  n.textContent = `${c.team !== undefined ? `[${t('chat.team')}] ` : ''}${c.name}: `;
  d.appendChild(n);
  d.appendChild(document.createTextNode(c.text));
  // Melden (Digital Services Act): a ⚑ on every line someone else wrote.
  if (other) d.appendChild(flagButton(currentLang(), () => {
    reportLine({ api: loadApi(), lang: currentLang(), game: 'lords', name: c.name, text: c.text }).then((a) => { if (a) d.remove(); });
  }));
  return d;
}

// In game: Enter opens chat to all, Shift+Enter to the team.
function openGameChat(team) {
  const f = $('game-chat');
  f.dataset.to = team ? 'team' : 'all';
  $('game-chat-to').textContent = `${t(team ? 'chat.team' : 'chat.all')}:`;
  f.classList.remove('hidden');
  hud.setChatOpen(true);
  $('game-chat-input').focus();
}

function closeGameChat() {
  $('game-chat').classList.add('hidden');
  hud.setChatOpen(false);
  $('game-chat-input').value = '';
  $('game-chat-input').blur();
}

// Faction look for menus and HUD (panel colours, accents).
function setTheme(fac) {
  document.body.dataset.fac = fac;
}

// ---------- menu (Puddlehold lobby) ----------
const ONLINE_POLL_MS = 10_000;
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const facUrls = new Map();
const facImg = (key, size) => {
  if (!facUrls.has(key)) {
    const url = thumb(key, size).toDataURL();
    // Drawn before the sheets arrived it is blank: not kept, initView redraws the menu.
    if (!app.assetsLoaded) return `<img src="${url}" width="${size}" height="${size}" alt="">`;
    facUrls.set(key, url);
  }
  return `<img src="${facUrls.get(key)}" width="${size}" height="${size}" alt="">`;
};

// Faction choice under the game modes; the lobby redraws it with every update().
function factionHtml() {
  return `<div class="facpick"><span>${escHtml(t('menu.faction'))}</span><div class="facs">${FACTION_LIST.map((f) => `
    <button class="fac${f === app.fac ? ' on' : ''}" type="button" data-fac="${f}" aria-pressed="${f === app.fac}" title="${escHtml(t(`fac.${f}.desc`))}">
      ${facImg(BUILDINGS[f].hall.sprite, 96)}<b>${facImg(`emblem_${f}`, 24)}<span>${escHtml(t(`fac.${f}.name`))}</span></b></button>`).join('')}</div></div>`;
}

const menuFoot = () => `<span class="name-hint">${escHtml(t('menu.nameHint'))}</span>`;

// Status line under the lobby (connecting, errors).
function menuMsg(text) {
  $('menu-msg').textContent = text || '';
  $('menu-msg').classList.toggle('hidden', !text);
}

// "N players in Puddlehold right now" in the lobby head, from the Chronik presence count.
async function refreshOnline() {
  try {
    const api = await loadApi();
    if (!api) return;
    const r = await fetch(`${api}/v1/presence`);
    const n = r.ok ? ((await r.json())?.online | 0) : 0;
    menuUi?.setOnline(n >= 1 ? n : null);
  } catch { /* no count shown */ }
}

async function setLang(l) {
  await loadLang(l);
  applyDom();
  menuUi?.update();
  gameMenu?.refresh();
  sysBtns?.refresh();
  updateRoomLabels();
  if (app.lobby) renderLobby(app.lobby, true);
}

// Lobby actions: a room in a multiplayer mode, the skirmish alone, a listed room.
function createRoom({ mode, title, pw, max }) {
  if (mode === 'ai') return connect('local');
  return connect('open', { mode, title, pw, max });
}

function mountMenu() {
  menuUi = mountLobby($('menu-lobby'), {
    game: 'lords',
    lang: currentLang,
    setLang,
    music: { on: () => !!soundEngine.prefs.musicOn, toggle: () => { soundEngine.unlock(); soundEngine.setFlag('musicOn', !soundEngine.prefs.musicOn); } },
    name: { get: () => pref('name', ''), set: (v) => setPref('name', String(v).slice(0, 16)) },
    roomTitle: () => randomRoomName(currentLang()),
    api: loadApi(),
    onCreate: createRoom,
    onJoin: ({ room, pw }) => connect('join', { room, pw }),
    onSolo: () => connect('local'),
    extra: factionHtml,
    foot: menuFoot,
  });
  $('menu-lobby').addEventListener('click', (e) => {
    // Only the faction buttons: setTheme() puts data-fac on <body> too, which every click would match.
    const b = e.target.closest('button[data-fac]');
    if (!b || app.busy) return;
    app.fac = b.dataset.fac;
    setPref('fac', app.fac);
    setTheme(app.fac);
    menuUi.update();
  });
}

function setMenuBusy(busy) {
  app.busy = busy;
  menuUi?.setBusy(busy);
}

// Game name in the lobby title and the top bar; a click on either copies the invite link.
function updateRoomLabels() {
  const lockMark = () => Object.assign(document.createElement('span'), { className: 'lock-mark' });
  // Alone against the AI this is a settings step, not a waiting room: titled like the lobby mode, left with "back".
  $('lobby-title').textContent = app.room ? t('lobby.title') : t('lobby.local');
  $('lobby-room').textContent = app.room ? `· „${app.roomName || app.room}“` : '';
  $('btn-leave').textContent = app.room ? t('lobby.leave') : t('lobby.back');
  // Alone against the AI there is nobody to chat with: the settings get the whole width.
  $('lobby').classList.toggle('local', !app.room);
  if (app.room && app.lock) $('lobby-room').prepend(lockMark());
  $('btn-invite').classList.toggle('hidden', !app.room);
  $('btn-room').classList.toggle('hidden', !app.room);
  $('btn-room').textContent = app.room ? app.roomName || app.room : '';
  if (app.room && app.lock) $('btn-room').prepend(lockMark());
  $('btn-room').title = t('hud.roomTip');
}

async function copyInvite(say) {
  const url = inviteUrl(app.room);
  try { await navigator.clipboard.writeText(url); say(t('lobby.copied', { name: app.roomName || app.room })); } catch { say(url); }
}

// Host only: lists the game on the Chronik while it is open or running.
function startAnnounce(host) {
  app.stopAnnounce = announceRoom(() => host.roomState(), {
    onNameRejected: () => {
      const name = randomRoomName(currentLang());
      host.setName(name);
      note(t('lobby.renamed', { name: host.name }));
    },
  });
}

// Short notice in the lobby chat, or in the message feed during a battle.
function note(text) {
  if (ui.playing) { hud.message(text, 'alert'); return; }
  const d = document.createElement('div');
  d.className = 'note';
  d.textContent = text;
  $('chat-log').appendChild(d);
  $('chat-log').scrollTop = $('chat-log').scrollHeight;
}

// ---------- session ----------
function onMsg(msg) {
  if (msg.t === 'room') { if (msg.name) app.roomName = msg.name; updateRoomLabels(); return; }
  if (msg.t === 'L') { if (!ui.playing) { show('lobby'); renderLobby(msg); } return; }
  if (msg.t !== 's') return;
  const first = !world.ready;
  world.myPid = app.pid;
  world.apply(msg, performance.now());
  if (first && world.ready) startPlaying();
  if (world.result && !app.resultShown) showResult();
}

function startPlaying() {
  ui.playing = true;
  // LOR-25: the list factor follows the weakest computer on an enemy team. Computer allies make a
  // skirmish a custom game: it counts in the chronicle, but on no list.
  if (app.local) {
    const pl = app.lobby?.pl || [], me = pl.find((p) => p.pid === app.pid);
    const foes = pl.filter((p) => p.ai && me && p.team !== me.team).map((p) => AI_LEVELS.indexOf(p.ai)).filter((i) => i >= 0);
    app.diff = foes.length ? AI_LEVELS[Math.min(...foes)] : 'normal';
    app.aiAlly = pl.some((p) => p.ai && me && p.team === me.team);
  }
  startPresence();
  if (app.resumeMid) { resumeMatch(app.resumeMid); app.resumeMid = null; } else startMatch();
  if (app.countdown) uiSound('countGo', { fac: world.myFac });
  setTheme(world.myFac);
  ui.selected = new Set();
  show('game');
  renderer.cam.zoom = 1;
  input.center(world.start.x, world.start.y);
  // Start with the hall selected.
  const hall = [...world.ents.values()].find((e) => e.own && e.kind === 'b');
  if (hall) input.select([hall.id]);
}

function onEvent(ev) {
  if (poiEvent(hud, ev)) return;
  if (ev.e === 'chat') hud.addChat(ev);
  else if (ev.e === 'err') hud.message(t(`err.${ev.k}`, facNames(world.myFac)), 'err');
  else if (ev.e === 'alert') { hud.message(t('msg.attacked'), 'alert'); hud.ping(ev.x, ev.y); }
  else if (ev.e === 'built') hud.message(t('msg.built', { b: t(`bld.${world.myFac}.${ev.type}`) }));
  else if (ev.e === 'trained') hud.message(t('msg.trained', { u: t(`unit.${world.myFac}.${ev.role}`) }));
  else if (ev.e === 'researched') hud.message(t('msg.researched', { r: t(`up.${ev.r}.name`) }));
  else if (ev.e === 'revealed') {
    const p = world.players.get(ev.who);
    hud.message(t(ev.who === app.pid ? 'msg.revealedMe' : 'msg.revealed', { name: p ? pname(p) : '?', hall: t(`bld.${p?.fac || world.myFac}.hall`) }), 'alert');
  } else if (ev.e === 'mineout') {
    // LOR-14: only a mine in sight (own workers digging there), so the fog leaks nothing.
    const m = world.mines.get(ev.id);
    if (m && world.visibleAt(m.x, m.y)) hud.message(t('msg.mineout'));
  } else if (ev.e === 'repaired') {
    if (ev.pid === app.pid) hud.message(t('msg.repaired', { b: t(`bld.${world.myFac}.${ev.type}`) }));
  } else if (ev.e === 'bgone') {
    // a construction site cancelled or removed without a fight: drop it from the selection
    if (ui.selected?.delete(ev.id)) hud.refresh();
  } else if (ev.e === 'defeat') {
    const p = world.players.get(ev.who);
    hud.message(t('msg.defeat', { name: p ? pname(p) : '?' }), 'alert');
    if (ev.who === app.pid) hud.message(t('hud.spectate'));
  }
}

function showResult() {
  app.resultShown = true;
  const me = world.me;
  const draw = !!world.result.draw;
  const win = !draw && me && world.result.team === me.team;
  $('result-rank').hidden = true;
  $('result-record').hidden = true;
  // The high score lists know win, loss and quit; a draw (LOR-20) counts like a loss, by kills.
  reportChronik(win ? 'win' : 'loss', true);
  stopPresence();
  // Without an own player (a watcher) the battle is just over (LOR-41: result.over).
  $('result-title').textContent = draw ? t('result.draw') : !me ? t('result.over') : win ? t('result.win') : t('result.lose');
  const tm = Math.floor(world.result.time || world.time || 0);
  $('result-time').textContent = t('result.time', { t: `${Math.floor(tm / 60)}:${String(tm % 60).padStart(2, '0')}` });
  renderResultStats();
  gameMenu?.close();
  setTimeout(() => { $('result').classList.remove('hidden'); if (!$('result-record').hidden) $('inp-nick').focus(); }, 1500);
}

// Per-player tally: units, buildings, resources, camps. Rows follow STAT_KEYS order from the host.
const RESULT_GROUPS = [['units', ['trained', 'lost', 'unitKills']], ['buildings', ['built', 'bLost', 'bKills']], ['res', ['gold', 'wood']], ['camps', ['camps']]];
function renderResultStats() {
  const tbl = $('result-stats');
  tbl.innerHTML = '';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const head = el('thead');
  const g = el('tr', 'grp');
  g.append(el('th'));
  const sub = el('tr', 'sub');
  sub.append(el('th', 'pl', t('result.player')));
  for (const [grp, keys] of RESULT_GROUPS) {
    const th = el('th', 'gs', t(`result.g.${grp}`));
    th.colSpan = keys.length;
    g.append(th);
    keys.forEach((k, i) => sub.append(el('th', i === 0 ? 'gs' : '', t(`result.k.${k}`))));
  }
  head.append(g, sub);
  tbl.append(head);
  const rows = new Map((world.stats || []).map(([pid, ...v]) => [pid, Object.fromEntries(STAT_KEYS.map((k, i) => [k, v[i] ?? 0]))]));
  const body = el('tbody');
  for (const p of [...world.players.values()].sort((a, b) => a.team - b.team || a.slot - b.slot)) {
    const st = rows.get(p.pid) || {};
    const won = !world.result.draw && p.team === world.result.team;
    const tr = el('tr', [p.pid === app.pid ? 'me' : '', world.result.draw ? '' : won ? 'won' : 'lost'].join(' ').trim());
    const name = el('td', 'pl');
    const sw = el('span', 'sw');
    sw.style.background = COLORS[p.slot];
    name.append(el('span', world.result.draw ? 'mark' : `mark ${won ? 'star' : 'cross'}`), sw, el('span', 'nm', pname(p)));
    name.title = `${t(`fac.${p.fac}.name`)} · ${t('hud.team', { n: p.team })}`;
    tr.append(name);
    for (const [, keys] of RESULT_GROUPS) keys.forEach((k, i) => tr.append(el('td', i === 0 ? 'gs' : '', String(st[k] ?? '–'))));
    body.append(tr);
  }
  tbl.append(body);
}

// Menu name as the server accepts it (3-10 chars), or '' when none is set. An empty field never
// falls back to the localized default name.
function highscoreName() {
  const n = pref('name', '').trim().replace(/\s+/g, ' ').slice(0, 10).trim();
  return n.length < 3 || n === t('menu.defaultName') ? '' : n;
}

// E-04: a top-ten match asks for the name on the result screen (prefilled with the menu name);
// nothing goes on the public list until the player presses "Eintragen".
function nameRecord(d, name) {
  const box = $('result-record'), form = $('result-record-form'), inp = $('inp-nick'), btn = $('btn-nick'), hint = $('result-record-hint');
  $('result-record-title').textContent = t('result.record', { rank: d.rank });
  hint.textContent = t('result.nickHint');
  hint.classList.remove('err');
  inp.value = name;
  form.hidden = false;
  box.hidden = false;
  // The game reads keys on the document; keep typing out of it.
  inp.onkeydown = inp.onkeyup = (e) => e.stopPropagation();
  if (!$('result').classList.contains('hidden')) inp.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const nick = inp.value.trim().replace(/\s+/g, ' ');
    if (nick.length < 3 || btn.disabled) return;
    btn.disabled = true;
    const r = await submitScore(d.token, nick);
    btn.disabled = false;
    if (Number.isInteger(r.rank)) {
      box.hidden = true;
      $('result-rank').textContent = t('result.rank', { rank: r.rank, name: nick });
      $('result-rank').hidden = false;
      return;
    }
    hint.textContent = t(r.error === 'nick' ? 'result.nickBad' : r.error === 'expired' ? 'result.nickExpired' : 'result.nickNetwork');
    hint.classList.add('err');
    if (r.error === 'expired') form.hidden = true;
  };
}

// One Chronik report per real match; dur is server game time, kills are the local player's unit kills.
// Only a finished match shown on the result screen (atResult) may react to a top-ten entry.
function reportChronik(result, atResult = false) {
  if (app.reported || !world?.ready || !world.me) return;
  app.reported = true;
  const name = highscoreName();
  reportMatch({
    mode: app.local ? 'single' : 'multi', dur: world.result?.time ?? world.time, result,
    kills: world.res?.k ?? 0, wave: null, fac: world.myFac, diff: app.local ? app.diff : undefined,
    variant: app.local && app.aiAlly ? 'custom' : undefined,
  }, { onRecord: atResult && result !== 'quit' ? (d) => nameRecord(d, name) : undefined });
}

function leave() {
  // A dropped connection keeps the ticket so the reload can rejoin; leaving on purpose drops it.
  if (!app.dropped) ticket.set(null);
  // A dropped player comes back after the reload; the report follows at the real end.
  // E-08: when the host leaves, a guest's own play still counts (as a loss, never a win).
  if (ui.playing && !app.dropped) reportChronik(world.result ? (world.result.team === world.me?.team ? 'win' : 'loss') : app.hostLeft ? 'loss' : 'quit');
  stopPresence();
  app.stopAnnounce?.();
  app.conn?.stop();
  app.conn = null;
  location.reload();
}

// Pause menu and system buttons of the match (shared Puddlehold menu). Alone it pauses the
// simulation; in a room the match runs on.
// Lords keys for the menu's hints (HUD v2): F9 mutes, music has no key, M is the Move hotkey.
const MENU_HINTS = { mute: 'F9', music: null, chat: 'Enter', menu: 'Esc' };

function mountInGameMenu() {
  const setPaused = (p) => { ui.paused = p; if (app.local) app.conn?.setPaused(p); };
  // LOR-16: a skirmish alone pauses when its tab goes to the background (opens the menu, so the
  // player comes back to a paused game instead of a lost base).
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && app.local && ui.playing && !ui.paused && !world.result && gameMenu && !gameMenu.isOpen()) gameMenu.open();
  });
  gameMenu = mountGameMenu(document.body, {
    lang: currentLang,
    setLang: (l) => setLang(l),
    group: () => !app.local,
    title: () => 'Lords of the Puddle',
    subtitle: () => `${t(`fac.${world.myFac}.name`)}${app.room ? ` · ${app.roomName || app.room}` : ''}`,
    stats: () => [
      [t('menu.s.time'), $('clock').textContent],
      [t('menu.s.kills'), world.res?.k ?? 0],
      [t('menu.s.supply'), `${world.res?.s ?? 0}/${world.res?.sm ?? 0}`],
    ],
    audio: {
      master: { get: () => soundEngine.prefs.master, set: (v) => soundEngine.setVolume('master', v) },
      music: { get: () => soundEngine.prefs.music, set: (v) => soundEngine.setVolume('music', v) },
      sfx: { get: () => soundEngine.prefs.sfx, set: (v) => soundEngine.setVolume('sfx', v) },
      muted: () => soundEngine.muted,
      toggleMute,
    },
    keys: () => ['mouseL:select', 'mouseR:order', 'A:attack', 'M:move', 'S:stop', 'H:hold', 'GB:gatherBuild', 'num:groups', 'F1F2:idleArmy', 'arrows:camera', 'Esc:esc', 'F9:sound']
      .map((e) => { const [k, d] = e.split(':'); return [t(`menu.k.${k}`), t(`menu.k.${d}`)]; }),
    leave: () => (app.local ? { label: t('hud.leaveYes'), hint: t('hud.leaveSolo') } : { label: t('hud.leaveMultiBtn'), hint: t('hud.leaveMulti') }),
    onLeave: leave,
    onOpen: () => setPaused(true),
    onClose: () => setPaused(false),
    hints: MENU_HINTS,
  });
  sysBtns = mountSysButtons($('hud'), {
    lang: currentLang,
    chat: { show: () => !app.local, onClick: () => openGameChat(false) },
    music: { on: () => !!soundEngine.prefs.musicOn, toggle: () => { soundEngine.unlock(); soundEngine.setFlag('musicOn', !soundEngine.prefs.musicOn); } },
    sound: { on: () => !soundEngine.muted, toggle: toggleMute },
    menu: { onClick: () => gameMenu.toggle() },
    hints: MENU_HINTS,
  });
  hud.onToggleMenu = () => gameMenu.toggle();
  hud.onAudioChange = () => sysBtns.refresh();
}

// kind: 'local' (alone vs AI), 'open' (host a new game: { mode, title, pw, max }) or
// 'join' ({ room, roomName, pw }).
async function connect(kind, { room, roomName = '', pw = '', mode, title = '', max } = {}) {
  if (app.busy || app.conn) return;
  const name = (pref('name', '').trim() || t('menu.defaultName')).slice(0, 16);
  const tk = ticket.get();
  const rejoin = kind === 'join' && tk && tk.room === room ? tk.token : undefined;
  setMenuBusy(true);
  try {
    if (!app.assetsLoaded) { menuMsg(t('menu.loading')); await gameReady; }
    menuMsg(kind !== 'local' ? t('menu.connecting') : '');
    let conn, welcome;
    if (kind === 'local') {
      conn = new LocalConnection();
      welcome = await conn.start({ name, fac: app.fac });
      app.local = true;
      app.diff = 'normal';
    } else if (kind === 'open') {
      const gameName = cleanRoomName(title) || randomRoomName(currentLang());
      if (app.p2p) ({ conn, welcome } = await hostP2P({ name, fac: app.fac, gameName, pw: cleanPw(pw), mode, max }));
      else {
        conn = new OnlineConnection(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rts-ws`);
        welcome = { ...(await conn.start({ room: randomRoomId(), name, fac: app.fac })), name: gameName };
      }
    } else if (app.p2p) {
      ({ conn, welcome } = await joinP2P({ room, name, fac: app.fac, rejoin, pw }));
    } else {
      conn = new OnlineConnection(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rts-ws`);
      welcome = await conn.start({ room, name, fac: app.fac, rejoin });
    }
    app.conn = conn;
    app.pid = welcome.pid;
    app.room = welcome.room || null;
    app.roomName = welcome.name || cleanRoomName(roomName) || '';
    app.lock = !!welcome.lock;
    updateRoomLabels();
    ticket.set(app.room && welcome.token ? { room: app.room, token: welcome.token } : null);
    $('chat-log').innerHTML = '';
    app.chatSeen = 0;
    if (conn instanceof P2PHost) startAnnounce(conn);
    app.lobbySig = null;
    conn.onMsg = onMsg;
    conn.onError = (k) => { hud.message(t(k), 'err'); if (k === 'err.hostLeft') { ticket.set(null); app.hostLeft = true; } };
    // lost: the link broke without a word from the host. In a running battle the reload rejoins
    // with the ticket; a failed rejoin then says that the battle is over (err.rejoin).
    conn.onClose = ({ lost = false } = {}) => {
      if (world.result) return;
      const tk2 = ticket.get();
      if (lost && ui.playing && tk2) {
        app.dropped = true;
        ticket.set({ ...tk2, dropped: Date.now() });
        pendingMatch().then((mid) => { const cur = ticket.get(); if (mid && cur?.dropped) ticket.set({ ...cur, mid }); });
        hud.message(t('msg.rejoining'), 'alert');
      } else if (lost) hud.message(t('err.lost'), 'err');
      setTimeout(leave, 2500);
    };
    menuMsg('');
    // The menu is gone until the page reloads (leave()); its polls stop here.
    menuUi?.destroy();
    menuUi = null;
    show('lobby');
    // Skirmish starts with one computer opponent already seated.
    if (kind === 'local') send({ t: 'ai', op: 'add', level: 'normal', fac: FACTION_LIST.filter((f) => f !== app.fac)[Math.floor(Math.random() * (FACTION_LIST.length - 1))] });
  } catch (e) {
    menuMsg(t(e.message?.startsWith('err.') ? e.message : 'err.connect'));
    // A wrong or missing password asks again right in the list.
    if (kind === 'join' && e.message === 'err.password') menuUi?.askPassword(room, cleanRoomName(roomName) || '');
  } finally {
    setMenuBusy(false);
    if (!app.conn) menuUi?.refresh();
  }
}

// Static preview of a real skirmish map behind the menu: fixed seed, no simulation.
const BG_SEED = 20240611;
let bg = null;

function startMenuBackground() {
  const w = new World();
  w.init({ seed: BG_SEED, n: 2, map: 'normal', slot: 0, fac: 'kingdom', start: { x: 0, y: 0 }, preview: true });
  w.vis.fill(1);
  w.explored.fill(1);
  for (const m of w.mines.values()) m.seen = true;
  w.phase = 'play';
  const facs = FACTION_LIST;
  let id = 1;
  const put = (slot, fac, type, tx, ty) => {
    const def = BUILDINGS[fac][type];
    w.ents.set(id, { id: id++, kind: 'b', slot, type, fac, def, tx, ty, size: def.size, x: tx + def.size / 2, y: ty + def.size / 2, rx: tx + def.size / 2, ry: ty + def.size / 2, hp: def.hp, done: true, progress: 1, queue: [], ghost: false, own: false, ally: false });
  };
  const unit = (slot, fac, role, x, y, face) => {
    w.ents.set(id, { id: id++, kind: 'u', slot, role, fac, creep: false, def: UNITS[fac][role], x, y, px: x, py: y, rx: x, ry: y, animStart: 0, anim: 0, face, hp: 1, own: false, ally: false });
  };
  w.map.starts.forEach((s, i) => {
    const fac = facs[i % facs.length];
    const hx = Math.round(s.x) - 2, hy = Math.round(s.y) - 2;
    put(i, fac, 'hall', hx, hy);
    put(i, fac, 'barracks', hx + 6, hy - 1);
    put(i, fac, 'farm', hx - 3, hy + 4);
    put(i, fac, 'farm', hx + 5, hy + 5);
    unit(i, fac, 'worker', hx + 1, hy + 5, 1);
    unit(i, fac, 'footman', hx + 5, hy + 4.5, -1);
    unit(i, fac, 'archer', hx + 7, hy + 3, 1);
  });
  const r = new Renderer($('view'), w);
  r.cam.zoom = 1;
  r.resize();
  // Aim between the first base and the map centre so buildings are in view.
  const s0 = w.map.starts[0];
  bg = { w, r, n: w.size, fx: (s0.x + w.size / 2) / 2, fy: (s0.y + w.size / 2) / 2 };
}

// Pan radius in tiles.
const BG_PAN = 3;

function drawMenuBackground(now) {
  // Nothing is drawn while the tab is hidden; the sprites are loaded before boot continues.
  if (!bg || document.hidden) return;
  const cam = bg.r.cam;
  // Smallest zoom >= 1 that keeps the whole viewport inside the map diamond during the pan,
  // so no black void shows on large screens.
  const need = (cam.w / TW + cam.h / TH) / (bg.n - 2 * BG_PAN * Math.SQRT2);
  cam.zoom = Math.max(1, need);
  // Clamp the focus in iso coordinates (u = x - y, v = x + y) so the viewport stays inside the diamond.
  const D = (cam.w / TW + cam.h / TH) / cam.zoom + 2 * BG_PAN * Math.SQRT2;
  const v = Math.min(2 * bg.n - D, Math.max(D, bg.fx + bg.fy));
  const lim = Math.max(0, Math.min(v - D, 2 * bg.n - D - v));
  const u = Math.min(lim, Math.max(-lim, bg.fx - bg.fy));
  cam.x = (u + v) / 2 + Math.cos(now / 9000) * BG_PAN;
  cam.y = (v - u) / 2 + Math.sin(now / 9000) * BG_PAN;
  bg.r.draw(now, ui);
}

// Slow machine (HerpDerp v6): when most frames over 3 s take longer than 28 ms, lower the
// backing store one step.
const slow = { t: 0, n: 0, bad: 0 };
function watchFrames(dt) {
  slow.t += dt; slow.n++; if (dt > 0.028) slow.bad++;
  if (slow.t >= 3) { if (slow.bad > slow.n * 0.5) renderer.lowerQuality(); slow.t = slow.n = slow.bad = 0; }
}

// Scheduled before drawing: an exception in one frame must never stop the picture for good.
let frameErrAt = -Infinity;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - (frame.last || now)) / 1000);
  frame.last = now;
  try {
    if (ui.playing) {
      if (bg) bg = null;
      input.update(dt);
      world.interpolate(now);
      renderer.draw(now, ui);
      hud.update(now);
      watchFrames(dt);
    } else {
      drawMenuBackground(now);
    }
  } catch (err) {
    if (now - frameErrAt > 10000) { frameErrAt = now; console.error(err); }
  }
}

async function boot() {
  // Counted on puddlehold.com from the menu on, not only during a match.
  initPresence();
  await loadLang(savedLang());
  applyDom();
  // E-05: Lords needs a mouse and keyboard; a touch-only device says so before the first click.
  const touchOnly = window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  $('touch-note').classList.toggle('hidden', !touchOnly);
  gameReady = loadAssets().then(initView);
  gameReady.catch((err) => console.error('[assets]', err));
  window.addEventListener('resize', () => { renderer?.resize(); bg?.r.resize(); });

  // Served by the Node server: multiplayer via WebSocket; static hosting: browser to browser.
  // puddlehold.com is always static, so it skips the probe and its 404 (QUE-24).
  if (/(^|\.)puddlehold\.com$/.test(location.hostname)) app.p2p = true;
  else {
    try {
      const r = await fetch('../api/rts-rooms');
      app.p2p = !r.ok;
    } catch { app.p2p = true; }
  }
  // The open-room list, chat and room passwords come from the Chronik (puddlehold.com). On the
  // Node server the lobby shows no list; invite links still work there.
  mountMenu();
  clearLegacy();
  $('btn-add-ai').onclick = () => { send({ t: 'ai', op: 'add', level: $('sel-ai-level').value, fac: FACTION_LIST[(app.lobby?.pl.length || 0) % FACTION_LIST.length] }); };
  $('btn-go').onclick = () => send({ t: 'start' });
  $('btn-ready').onclick = () => { const me = app.lobby?.pl.find((p) => p.pid === app.pid); send({ t: 'ready', v: !me?.ready }); };
  $('btn-invite').onclick = () => copyInvite((s) => { $('lobby-hint').textContent = s; });
  $('btn-room').onclick = () => copyInvite((s) => hud.message(s));
  $('chat-form').onsubmit = (e) => {
    e.preventDefault();
    const text = $('chat-input').value.trim();
    if (text) send({ t: 'chat', text });
    $('chat-input').value = '';
  };
  $('game-chat').onsubmit = (e) => {
    e.preventDefault();
    const text = $('game-chat-input').value.trim();
    if (text) send({ t: 'chat', text, to: $('game-chat').dataset.to });
    closeGameChat();
  };
  $('game-chat-input').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeGameChat(); } });
  window.addEventListener('keydown', (e) => {
    if (!ui.playing || e.key !== 'Enter' || app.local) return;
    if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    e.preventDefault();
    openGameChat(e.shiftKey);
  });
  setTheme(app.fac);
  refreshOnline();
  const onlineTimer = setInterval(() => { if (app.conn) clearInterval(onlineTimer); else refreshOnline(); }, ONLINE_POLL_MS);
  $('btn-leave').onclick = leave;
  // A finished choice releases the dropdown, so deferred lobby redraws are not held back.
  $('lobby').addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') setTimeout(() => e.target.blur()); });
  $('btn-result-menu').onclick = leave;
  const q = new URLSearchParams(location.search);
  // Join link (?room=ID&join=1, password from the landing page in sessionStorage): join once.
  // From puddlehold.com or another game's lobby: ?new=MODE opens a room, ?play=MODE starts alone.
  const link = readJoinLink('lords');
  const hand = link ? null : readHandover('lords');
  if (link || hand) {
    const u = new URL(cleanJoinUrl(location.href));
    u.searchParams.delete('new'); u.searchParams.delete('play');
    try { history.replaceState(null, '', u.href); } catch { /* ignore */ }
  }
  // Handed over: the menu (hidden in the markup) stays hidden while the room opens, so it does
  // not flash in between; it comes back if that fails.
  const tk = ticket.get();
  const rejoin = tk?.dropped && Date.now() - tk.dropped < REJOIN_MS;
  const direct = !rejoin && !!(link || hand?.kind === 'create' || hand?.kind === 'solo');
  // The loading screen stays only while a direct start waits for the sprites.
  if (!direct) { show('menu'); $('loading').classList.add('hidden'); }
  else gameReady.then(() => $('loading').classList.add('hidden'), () => {});
  // Back after a dropped connection: rejoin the running battle right away.
  if (rejoin) {
    app.resumeMid = tk.mid || null;
    connect('join', { room: tk.room }).then(() => { if (!app.conn) { ticket.set(null); app.resumeMid = null; } });
  } else {
    if (tk?.dropped) ticket.set(null);
    const opening = link ? connect('join', { room: link.room, pw: link.pw })
      : hand?.kind === 'create' ? createRoom(hand)
      : hand?.kind === 'solo' ? connect('local') : null;
    if (direct) Promise.resolve(opening).catch(() => {}).then(() => { if (!app.conn) show('menu'); });
  }
  requestAnimationFrame(frame);
  // Test hook: ?auto=1 starts a skirmish against one AI at once.
  if (q.get('auto')) {
    await connect('local');
    for (let i = 1; i < Number(q.get('auto')); i++) send({ t: 'ai', op: 'add', level: 'normal' });
    send({ t: 'start' });
  }
}

// Game view, HUD and input draw from the sprite sheets, so they are built once those are in.
function initView() {
  app.assetsLoaded = true;
  world = new World();
  renderer = new Renderer($('view'), world);
  hud = new Hud({ world, renderer, ui, send });
  bindPoi(hud, world);
  input = new Input({ canvas: $('view'), renderer, world, ui, send, hud });
  hud.setInput(input);
  world.onEvent = onEvent;
  world.inView = (x, y) => {
    const cam = renderer.cam, s = cam.toScreen(x, y);
    return s.x >= 0 && s.x <= cam.w && s.y >= 0 && s.y <= cam.h - hud.hudH;
  };
  renderer.resize();
  startMenuBackground();
  mountInGameMenu();
  // Faction pictures drawn before the sheets were blank.
  facUrls.clear();
  menuUi?.update();
  window.__rts = { world, renderer, ui, hud, input, app, send };
}

// Faction words for texts that name a worker, farm or hall (LOR-38).
const facNames = (fac) => ({ worker: t(`unit.${fac}.worker`), farm: t(`bld.${fac}.farm`), hall: t(`bld.${fac}.hall`) });

boot();
