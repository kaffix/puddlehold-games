// Puddlehold lobby: the same menu lobby in every game. Draft A "two doors" (07.12.2026, replaces
// draft C of 04.11.2026): the first screen asks only "alone or with others"; each further step asks
// one thing (mode and its options; quick join or a room; your own room), the way back sits bottom
// left and the one main button bottom right. The chat sits beside it on wide screens and is a
// button in the head on phones. Plain ES module, no dependencies. Source of truth: lobby/ in
// ledestru/puddlehold; games keep a copy (see README.md here) so they also run offline and on localhost.
//
// What happens inside a room (hero choice, seats, start) stays with each game.
// Every chat line has a flag "Melden" button (report.js, 05.11.2026); muted names stay hidden.

import { flagHtml, isMuted, reportLine } from './report.js';

export const LOBBY_VERSION = 4;

const POLL_ROOMS_MS = 8000;
const POLL_CHAT_MS = 4000;
const BUSY_MS = 1500;
const JOIN_KEY = 'puddlehold.join';
const CREATE_KEY = 'puddlehold.create';
const ROOM_RE = /^[a-z0-9-]{1,24}$/;
const NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ '!?.,&-]{1,23}$/;

// Every Puddlehold game the lobby knows: path on puddlehold.com, display name, tagline, whether
// a guest may join a running match, and its modes (id = what the game sends as the room's mode;
// mp = played in a room; max = seats). One list for all, so puddlehold.com and every game label
// rooms the same way. A game changes its own entry here, in the source of truth.
const M = (id, de, en, dde, den, players, mp, max, tag) => ({ id, name: { de, en }, desc: { de: dde, en: den }, players, mp, max, ...(tag ? { tag } : {}) });
const TODAY = { de: 'Heute', en: 'Today' };
export const GAMES = {
  survivor: { name: { de: 'Survivor', en: 'Survivor' }, tagline: { de: 'Überlebe die Nacht', en: 'Survive the night' }, path: '/survivor/', joinRunning: true, modes: [
    M('coop', 'Gemeinsam', 'Together', 'Bis 8 Spieler überleben die Nacht.', 'Up to 8 players survive the night.', '1–8', true, 8),
    M('solo', 'Allein', 'Alone', 'Pausiert bei der Kartenwahl.', 'Pauses while you pick a card.', '1', false, 1),
    M('daily', 'Tagesprüfung', 'Daily trial', 'Gleicher Held, gleiche Nacht für alle.', 'Same hero, same night for everyone.', '1', false, 1, TODAY),
    M('dailyg', 'Tagesprüfung Gruppe', 'Daily trial group', 'Die Tagesprüfung zusammen.', 'The daily trial together.', '2–8', true, 8, TODAY),
  ] },
  siege: { name: { de: 'Siege Happens', en: 'Siege Happens' }, tagline: { de: 'Halte die Burg', en: 'Hold the castle' }, path: '/siege/', joinRunning: true, modes: [
    M('coop', 'Gemeinsam', 'Together', 'Bis 8 Helden halten die Burg, Einstieg auch mitten im Spiel.', 'Up to 8 heroes hold the castle, join even mid-game.', '1–8', true, 8),
    M('solo', 'Allein', 'Alone', 'Eine Burg, ein Held, Pause jederzeit.', 'One castle, one hero, pause any time.', '1', false, 1),
  ] },
  lords: { name: { de: 'Lords of the Puddle', en: 'Lords of the Puddle' }, tagline: { de: 'Erobere das Land', en: 'Conquer the land' }, path: '/lords/', joinRunning: false, modes: [
    M('battle', 'Gefecht', 'Battle', 'Bis 8 Spieler, Teams und KI-Plätze legt ihr im Raum fest.', 'Up to 8 players; set teams and AI seats in the room.', '2–8', true, 8),
    M('ai', 'Gegen KI', 'Against AI', 'Allein gegen eine KI, mehr KIs und Stufe im Raum.', 'Alone against an AI; more AIs and level in the room.', '1', false, 1),
  ] },
  dotp: { name: { de: 'Schlammschlacht', en: 'Schlammschlacht' }, tagline: { de: 'Zwei Teams, ein Tümpel', en: 'Two teams, one pond' }, path: '/moba/', joinRunning: true, modes: [
    M('team', 'Teamkampf', 'Team fight', 'Vier gegen vier, Bots füllen freie Plätze.', 'Four against four, bots fill free seats.', '1–8', true, 8),
    M('bots', 'Gegen Bots', 'Against bots', 'Du und 3 Bots gegen 4 Bots.', 'You and 3 bots against 4 bots.', '1', false, 1),
  ] },
  raid: { name: { de: 'Lande unter', en: 'Lande unter' }, tagline: { de: 'Zieh als Geselle durchs Land', en: 'Roam the land as a journeyman' }, path: '/landeunter/', joinRunning: true, modes: [
    M('coop', 'Koop', 'Co-op', 'Bis 4 Helden, jeder behält seinen Spielstand.', 'Up to 4 heroes, each keeps their own save.', '2–4', true, 4),
    M('solo', 'Kampagne', 'Campaign', 'Allein durch die Akte, in deinem Tempo.', 'Through the acts on your own, at your pace.', '1', false, 1),
  ] },
  // Zaunwacht grew out of Maze and keeps its game id (Chronik, rooms); /maze/ forwards to /zaun/
  maze: { name: { de: 'Zaunwacht', en: 'Zaunwacht' }, tagline: { de: 'Zäune bauen, Wachen aufstellen', en: 'Build fences, post guards' }, path: '/zaun/', joinRunning: false, modes: [
    M('zaun', 'Zaunwacht', 'Zaunwacht', '15 Wellen, nach jeder Welle eine Karte.', '15 waves, a card after every wave.', '1', false, 1),
    M('solo', 'Klassisch', 'Classic', '30 Wellen wie im alten Maze.', '30 waves as in the old Maze.', '1', false, 1),
    M('daily', 'Tageslabyrinth', 'Daily maze', 'Gleiche Karte für alle, eigene Bestenliste.', 'Same map for everyone, own high scores.', '1', false, 1, TODAY),
    M('duel', '1 gegen 1', '1 vs 1', 'Gleiche Karte, schick dem Gegner Creeps.', 'Same map, send creeps to your rival.', '2', true, 2),
    M('race', 'Wettrennen', 'Race', 'Gleiche Karte, jeder in seinem Tempo: wer zuerst 30 Wellen schafft.', 'Same map, own pace: first to clear 30 waves wins.', '2', true, 2),
  ] },
  // Gaul-Klau's rooms are 8-digit codes without name or password; a free-world room sends no mode
  gaul: { name: { de: 'Gaul-Klau', en: 'Gaul-Klau' }, tagline: { de: 'Klau Gäule, häng die Wache ab', en: 'Steal horses, shake off the watch' }, path: '/gaul/', joinRunning: true, modes: [
    M('solo', 'Freies Spiel', 'Free play', 'Ganz Mumpitz, ohne Uhr, dein Gestüt bleibt.', 'All of Mumpitz, no clock, your stud stays.', '1', false, 1),
    M('classic', 'Klassik', 'Classic', '15 Minuten, drei Hufeisen, Bestenliste.', '15 minutes, three horseshoes, high scores.', '1', false, 1),
    M('daily', 'Tagesraubzug', 'Daily raid', 'Gleicher Auftrag für alle, heute.', 'Same job for everyone, today.', '1', false, 1, TODAY),
    M('free', 'Freie Welt', 'Free world', 'Bis 8 Diebe, jeder klaut für sich, ohne Uhr.', 'Up to 8 thieves, each for himself, no clock.', '1–8', true, 8),
    M('duel', 'Klau-Duell', 'Theft duel', 'Zehn Minuten: die meisten Taler gewinnen.', 'Ten minutes: most thaler wins.', '2–8', true, 8),
    M('goose', 'Goldene Gans', 'Golden goose', 'Acht Minuten: wer die Gans trägt, punktet.', 'Eight minutes: whoever carries the goose scores.', '2–8', true, 8),
  ] },
};

const TX = {
  de: {
    online: (n) => `${n} online`, home: '‹ Alle Spiele', allGames: 'Alle Spiele', chat: 'Chat', back: '‹ Zurück',
    start: 'Start', solo: 'Allein', mp: 'Mit anderen', own: 'Eigener Raum',
    soloDoor: 'Allein spielen', soloDoorHint: 'Sofort los, in deinem Tempo.',
    mpDoor: 'Mit anderen', mpDoorOpen: (n) => `${n} ${n === 1 ? 'Raum' : 'Räume'} offen · Freunde per Link einladen`, mpDoorNone: 'Raum öffnen und Freunde per Link einladen',
    today: 'Heute', todayGo: 'Mitmachen',
    howSolo: 'Wie willst du spielen?', go: 'Los geht’s', next: { hero: 'Weiter: Held wählen', faction: 'Weiter: Fraktion wählen' },
    name: 'Dein Name', nameSeen: 'sehen die anderen',
    quick: 'Schnell beitreten', quickHint: 'Nimmt den vollsten offenen Raum. Ist keiner offen, öffnet es einen.',
    openRooms: 'Offene Räume', open: (n) => `${n} offen`, search: 'Suchen…',
    ownOpen: 'Eigenen Raum öffnen', create: 'Raum öffnen', title: 'Raumname', newTitle: 'Neuer Name',
    withPw: 'Nur mit Passwort', pwPh: 'Passwort', slots: 'Plätze',
    none: 'Gerade ist kein Raum offen. Öffne einen, er erscheint hier für alle.', noneApi: 'Die Raumliste gibt es nur auf puddlehold.com.',
    join: 'Beitreten', full: 'voll', running: 'läuft', roomPw: 'Passwort', go2: 'Los',
    tavern: 'Taverne (alle)', msg: 'Nachricht…', send: 'Senden',
    quickMsgs: ['Hallo!', 'Wer spielt mit?', 'Gleich geht’s los', 'gg'],
    needName: 'Bitte zuerst einen Namen eingeben.', refused: 'Diese Nachricht ist nicht erlaubt.', slow: 'Etwas langsamer bitte.',
    offline: 'Chat gerade nicht erreichbar.', chatEmpty: 'Noch ist es still hier. Schreib die erste Nachricht.', noChat: 'Den Chat gibt es nur auf puddlehold.com.',
    chatNote: 'Ab 16. Keine persönlichen Daten, Nachrichten sehen alle (24 Stunden).', rules: 'Chat-Regeln', players: 'Spieler',
  },
  en: {
    online: (n) => `${n} online`, home: '‹ All games', allGames: 'All games', chat: 'Chat', back: '‹ Back',
    start: 'Start', solo: 'Alone', mp: 'With others', own: 'Your own room',
    soloDoor: 'Play alone', soloDoorHint: 'Start right away, at your own pace.',
    mpDoor: 'With others', mpDoorOpen: (n) => `${n} open ${n === 1 ? 'room' : 'rooms'} · invite friends by link`, mpDoorNone: 'Open a room and invite friends by link',
    today: 'Today', todayGo: 'Join in',
    howSolo: 'How do you want to play?', go: 'Let’s go', next: { hero: 'Next: choose a hero', faction: 'Next: choose a faction' },
    name: 'Your name', nameSeen: 'others see it',
    quick: 'Quick join', quickHint: 'Takes the fullest open room. If none is open, it opens one.',
    openRooms: 'Open rooms', open: (n) => `${n} open`, search: 'Search…',
    ownOpen: 'Open your own room', create: 'Open room', title: 'Room name', newTitle: 'New name',
    withPw: 'Password only', pwPh: 'Password', slots: 'Seats',
    none: 'No room is open right now. Open one and everybody sees it here.', noneApi: 'The room list only works on puddlehold.com.',
    join: 'Join', full: 'full', running: 'running', roomPw: 'Password', go2: 'Go',
    tavern: 'Tavern (all)', msg: 'Message…', send: 'Send',
    quickMsgs: ['Hello!', 'Who joins?', 'Starting soon', 'gg'],
    needName: 'Please enter a name first.', refused: 'This message is not allowed.', slow: 'A little slower, please.',
    offline: 'Chat is not reachable right now.', chatEmpty: 'Quiet so far. Write the first message.', noChat: 'The chat only works on puddlehold.com.',
    chatNote: 'Ages 16+. No personal data, everybody sees messages (24 hours).', rules: 'Chat rules', players: 'players',
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = (v, lang) => (v && typeof v === 'object' ? v[lang] ?? v.de ?? '' : v ?? '');
const int = (v) => { v = Math.floor(Number(v) || 0); return v < 0 ? 0 : v; };

// Resolves the Chronik base URL from puddlehold.com's chronik.json, or null elsewhere.
export async function chronikApi(loc = globalThis.location, fetchFn = globalThis.fetch) {
  try {
    if (!/(^|\.)puddlehold\.com$|^ledestru\.github\.io$/.test(loc.hostname) && !/[?&]chronik=1\b/.test(loc.search)) return null;
    const r = await fetchFn(`${loc.origin}/chronik.json`, { cache: 'no-store' });
    const c = await r.json();
    return c && typeof c.api === 'string' && c.api.startsWith('https://') ? c.api.replace(/\/$/, '') : null;
  } catch { return null; }
}

// Hand-over between pages: puddlehold.com (or another game's lobby) opens a game with
// ?room=CODE&join=1 (password via sessionStorage), ?new=MODE (room settings via sessionStorage)
// or ?play=MODE (solo). A game calls this once at start and acts on the answer.
export function readHandover(game, loc = globalThis.location, store = globalThis.sessionStorage) {
  const q = new URLSearchParams(loc.search);
  const take = (key) => {
    try {
      const v = JSON.parse(store.getItem(key) || 'null');
      store.removeItem(key);
      return v && v.game === game && Date.now() - v.t < 120000 ? v : null;
    } catch { return null; }
  };
  const room = q.get('room');
  if (room && ROOM_RE.test(room) && q.get('join') === '1') { const j = take(JOIN_KEY); return { kind: 'join', room, pw: j && j.room === room ? String(j.pw || '') : '' }; }
  const nw = q.get('new');
  if (nw && /^[a-z0-9]{1,12}$/.test(nw)) { const c = take(CREATE_KEY) || {}; return { kind: 'create', mode: nw, title: String(c.title || '').slice(0, 24), pw: String(c.pw || '').slice(0, 24), max: int(c.max) || 0 }; }
  const play = q.get('play');
  if (play && /^[a-z0-9]{1,12}$/.test(play)) return { kind: 'solo', mode: play };
  return null;
}

// Opens another game (or this one from puddlehold.com) and hands the action over.
export function goTo(game, action, loc = globalThis.location, store = globalThis.sessionStorage) {
  const g = GAMES[game];
  if (!g) return;
  const t = Date.now();
  try {
    if (action.kind === 'join' && action.pw) store.setItem(JOIN_KEY, JSON.stringify({ game, room: action.room, pw: String(action.pw).slice(0, 24), t }));
    if (action.kind === 'create') store.setItem(CREATE_KEY, JSON.stringify({ game, title: action.title, pw: action.pw, max: action.max, t }));
  } catch { /* private mode: the game asks again */ }
  const q = action.kind === 'join' ? `?room=${encodeURIComponent(action.room)}&join=1` : action.kind === 'create' ? `?new=${encodeURIComponent(action.mode)}`
    : action.kind === 'lobby' ? `?mode=${encodeURIComponent(action.mode)}` : `?play=${encodeURIComponent(action.mode)}`;
  loc.href = g.path + q;
}

// opts:
//  game        key in GAMES ('survivor', 'siege', ...)
//  modes       optional override of GAMES[game].modes (e.g. while a mode is being built)
//  lang()      current language; setLang(l) switches it (the lobby redraws via update())
//  music       optional { on(), toggle() }
//  name        { get(), set(v) }; nameMax (default 10)
//  roomTitle() a fresh random room name
//  onCreate({ mode, title, pw, max }), onJoin({ room, pw, mode }), onSolo(mode)
//  api         Chronik base URL or a promise of it (default: chronikApi())
//  extra(mode) optional HTML under the modes of a step (options of that mode: difficulty, faction, ...)
//  mpExtra()   optional HTML in the "with others" step under the room list (e.g. join by code)
//  next(mode)  optional 'hero' | 'faction' when the game asks that after "start": the button says so
//  foot()      optional HTML under the panel (best score, privacy hint)
//
// Draft A "two doors" (07.12.2026): the first screen only asks "alone or with others"; every
// further step asks one thing, the way back is always bottom left, the main button bottom right.
export function mountLobby(root, opts) {
  const S = {
    step: 'start', prev: 'start', mode: null, title: opts.roomTitle ? opts.roomTitle() : '', pw: '', pwOn: false, slots: 0,
    filter: '', allGames: false, rooms: null, pwOpen: null, chan: opts.game, lines: { [opts.game]: [], all: [] }, lastId: 0,
    online: null, chatErr: '', busy: false,
  };
  let api = null, roomTimer = 0, chatTimer = 0, toastTimer = 0, busyTimer = 0, destroyed = false;
  const L = () => (opts.lang?.() === 'en' ? 'en' : 'de');
  const T = () => TX[L()];
  const modes = () => opts.modes || GAMES[opts.game]?.modes || [];
  const soloModes = () => modes().filter((m) => !m.mp);
  const mpModes = () => modes().filter((m) => m.mp);
  // The highlighted mode of the step on screen (solo step: solo modes, room step: room modes).
  const mode = () => { const ms = S.step === 'solo' ? soloModes() : mpModes(); return ms.find((m) => m.id === S.mode) || ms[0]; };
  const gameName = (g) => pick(GAMES[g]?.name, L()) || g;
  const modeName = (g, id) => { const m = (g === opts.game ? modes() : GAMES[g]?.modes || []).find((x) => x.id === id); return m ? pick(m.name, L()) : ''; };
  const extraOf = (m) => (opts.extra && m ? String(opts.extra(m.id) || '') : '');
  // A game that remounts the lobby (back from its hero pick) can open a step with a mode already marked.
  if (opts.step === 'solo' || opts.step === 'mp') S.step = opts.step;
  if (opts.mode && modes().some((m) => m.id === opts.mode)) S.mode = opts.mode;
  // ?mode=ID (a mode clicked on puddlehold.com) opens the step of that mode; the address is cleaned.
  try {
    const u = new URL(globalThis.location.href), want = u.searchParams.get('mode');
    if (want) {
      const m = modes().find((x) => x.id === want);
      if (m) { S.mode = m.id; S.step = m.mp ? 'create' : 'solo'; }
      u.searchParams.delete('mode');
      globalThis.history?.replaceState(null, '', u.href);
    }
  } catch { /* no location (tests) */ }

  root.classList.add('phl');
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.phl-tr[data-room]')) e.target.click(); });

  // ---------- pieces ----------
  function head() {
    const t = T();
    return `<div class="phl-head">
      <a class="phl-home" href="/">${t.home}</a>
      <div class="phl-logo"><h2>${esc(gameName(opts.game))}</h2><small>${esc(pick(GAMES[opts.game]?.tagline, L()))}</small></div>
      ${S.online != null ? `<span class="phl-pill">${t.online(S.online)}</span>` : ''}
      <button type="button" class="phl-btn phl-two phl-chatbtn" data-go="chat">${t.chat}</button>
      ${opts.setLang || opts.music ? `<div class="phl-lang">${opts.music ? `<button type="button" data-act="music" class="${opts.music.on() ? '' : 'off'}" aria-label="Musik / Music"><i class="phl-ico phl-ico-note" aria-hidden="true"></i></button>` : ''}${opts.setLang ? `<button type="button" data-lang="de" class="${L() === 'de' ? 'on' : ''}">DE</button><button type="button" data-lang="en" class="${L() === 'en' ? 'on' : ''}">EN</button>` : ''}</div>` : ''}
    </div>`;
  }

  function crumbs() {
    const t = T();
    const path = { start: [t.start], solo: [t.start, t.solo], mp: [t.start, t.mp], create: [t.start, t.mp, t.own], chat: [t.start, t.chat] }[S.step] || [t.start];
    return `<div class="phl-crumbs" aria-label="${t.start}">${path.map((p, i) => `<span${i === path.length - 1 ? ' class="on"' : ''}>${esc(p)}</span>`).join('<span aria-hidden="true">›</span>')}</div>`;
  }

  // Rooms a guest can enter right now (running ones too where the game allows it).
  function joinable(r) { return r.n < r.max && (!r.run || GAMES[r.game]?.joinRunning); }
  function myOpen() { return (S.rooms || []).filter((r) => r.game === opts.game && joinable(r)).length; }

  function doors() {
    const t = T(), so = soloModes(), mp = mpModes();
    const n = myOpen();
    // the mode of the day (tag "Heute"), offered under the doors
    const today = modes().find((m) => m.tag && m.tag.de === TODAY.de);
    const names = (ms) => ms.map((m) => esc(pick(m.name, L()))).join(' · ');
    return `<div class="phl-doors">
      ${so.length ? `<button type="button" class="phl-door" data-go="solo"><span class="phl-dt">${t.soloDoor}</span><span class="phl-dd">${t.soloDoorHint}</span><span class="phl-dm">${names(so)}</span></button>` : ''}
      ${mp.length ? `<button type="button" class="phl-door" data-go="mp"><span class="phl-dt">${t.mpDoor}</span><span class="phl-dd">${n ? t.mpDoorOpen(n) : t.mpDoorNone}</span><span class="phl-dm">${names(mp)}</span></button>` : ''}
    </div>
    ${today ? `<div class="phl-box phl-today"><span class="phl-tag">${esc(pick(today.tag, L()))}</span><span class="phl-tl"><b>${esc(pick(today.name, L()))}</b>: ${esc(pick(today.desc, L()))}</span><button type="button" class="phl-btn phl-two" data-today="${esc(today.id)}">${t.todayGo}</button></div>` : ''}`;
  }

  function modeList(ms) {
    const cur = mode();
    return `<div class="phl-modes" role="radiogroup">${ms.map((m) => `
      <button type="button" class="phl-mode" role="radio" data-mode="${esc(m.id)}" aria-pressed="${m.id === cur?.id}" aria-checked="${m.id === cur?.id}">
        <span class="phl-mn">${esc(pick(m.name, L()))}${m.tag ? `<span class="phl-tag">${esc(pick(m.tag, L()))}</span>` : ''}</span>
        <span class="phl-mp">${esc(m.players || '')} <i class="phl-ico phl-ico-user" aria-hidden="true"></i></span>
        <span class="phl-md">${esc(pick(m.desc, L()))}</span>
      </button>`).join('')}</div>`;
  }

  function nameField() {
    const t = T();
    return `<label class="phl-namefld"><span>${t.name}</span><input class="phl-name" id="phl-name" maxlength="${opts.nameMax || 10}" autocomplete="nickname" spellcheck="false" value="${esc(opts.name?.get() || '')}"><small>${t.nameSeen}</small></label>`;
  }

  function createForm() {
    const t = T(), m = mode();
    // roomForm: false = the game's rooms have no name, seats or password to set
    if (!m || opts.roomForm === false) return '';
    const max = m.max || 8;
    if (!S.slots || S.slots > max) S.slots = max;
    const seats = [];
    for (let n = Math.min(2, max); n <= max; n++) seats.push(n);
    return `<form class="phl-form" data-form="create" id="phl-create">
      <label class="phl-field"><span>${t.title}</span><span class="phl-with"><input id="phl-title" maxlength="24" autocomplete="off" spellcheck="false" value="${esc(S.title)}">${opts.roomTitle ? `<button type="button" class="phl-btn" data-act="reroll" aria-label="${t.newTitle}"><i class="phl-ico phl-ico-dice" aria-hidden="true"></i></button>` : ''}</span></label>
      ${seats.length > 1 ? `<div class="phl-field phl-slotsrow"><span>${t.slots}</span><div class="phl-slots">${seats.map((n) => `<button type="button" data-slots="${n}" aria-pressed="${n === S.slots}">${n}</button>`).join('')}</div></div>` : ''}
      <div class="phl-field phl-pwfld"><label class="phl-check"><input type="checkbox" id="phl-pwon" ${S.pwOn ? 'checked' : ''}><span>${t.withPw}</span></label>${S.pwOn ? `<input id="phl-pw" type="password" maxlength="24" autocomplete="new-password" placeholder="${t.pwPh}" value="${esc(S.pw)}">` : ''}</div>
    </form>`;
  }

  // A room this tab must ask a password for, even when the list does not show it (invite link).
  let asked = null;
  function allRooms() {
    const list = S.rooms || [];
    return asked && !list.some((r) => r.game === asked.game && r.room === asked.room) ? [asked, ...list] : list;
  }
  function visibleRooms() {
    let list = allRooms().filter((r) => S.allGames || r.game === opts.game);
    if (S.filter) { const f = S.filter.toLowerCase(); list = list.filter((r) => (r.name || r.room).toLowerCase().includes(f)); }
    return list;
  }

  function roomRows() {
    const t = T();
    if (S.rooms === null && !asked) return `<p class="phl-none">${api === false ? t.noneApi : '…'}</p>`;
    const list = visibleRooms();
    if (!list.length) return `<p class="phl-none">${t.none}</p>`;
    return list.map((r) => {
      const key = `${r.game}:${r.room}`, ok = joinable(r);
      const st = ok ? (r.lock ? `<i class="phl-ico phl-ico-lock" aria-hidden="true"></i> ${t.join}` : t.join) : r.n >= r.max ? t.full : t.running;
      const mn = r.mode ? modeName(r.game, r.mode) : '';
      const meta = [S.allGames || r.game !== opts.game ? `<span class="phl-gm">${esc(gameName(r.game))}</span>` : '', esc(mn), r.run && ok ? t.running : ''].filter(Boolean).join(' · ');
      return `<div class="phl-tr${ok ? '' : ' phl-off'}${S.pwOpen === key ? ' phl-open' : ''}" ${ok ? `role="button" tabindex="0" data-room="${esc(key)}"` : ''}>
        <span class="phl-nm">${esc(r.name || r.room)}</span>
        <span class="phl-cnt">${r.n}/${r.max} <i class="phl-ico phl-ico-user" aria-hidden="true"></i></span>
        <span class="phl-st${ok ? ' phl-join' : ''}">${st}</span>
        ${meta ? `<span class="phl-meta">${meta}</span>` : ''}
        ${S.pwOpen === key ? `<form class="phl-pwrow" data-form="pw" data-room="${esc(key)}"><input id="phl-roompw" type="password" maxlength="24" autocomplete="off" placeholder="${t.roomPw}"><button class="phl-btn">${t.go2}</button></form>` : ''}
      </div>`;
    }).join('');
  }

  function roomsBox() {
    const t = T();
    const n = visibleRooms().filter(joinable).length;
    return `<div class="phl-box"><h3>${t.openRooms} <span class="phl-sub" id="phl-opencount">${t.open(n)}</span></h3>
      <div class="phl-tools"><input id="phl-filter" placeholder="${t.search}" value="${esc(S.filter)}" autocomplete="off">
        <span class="phl-seg"><button type="button" data-all="0" aria-pressed="${!S.allGames}">${esc(gameName(opts.game))}</button><button type="button" data-all="1" aria-pressed="${S.allGames}">${t.allGames}</button></span></div>
      <div class="phl-rooms" id="phl-room-list">${roomRows()}</div></div>`;
  }

  function chatLog() {
    const t = T(), lines = S.lines[S.chan] || [];
    if (api === false) return `<p class="phl-line phl-sys">${t.noChat}</p>`;
    const shown = lines.filter((l) => !isMuted(l.name));
    if (!shown.length) return `<p class="phl-line phl-sys">${S.chatErr || t.chatEmpty}</p>`;
    return shown.map((l) => `<div class="phl-line"><b>${esc(l.name)}</b>${S.chan === 'all' && l.src ? ` <span class="phl-src">[${esc(gameName(l.src))}]</span>` : ''}: ${esc(l.text)}${flagHtml(`data-report="${l.id}"`, L())}</div>`).join('')
      + (S.chatErr ? `<p class="phl-line phl-sys">${esc(S.chatErr)}</p>` : '');
  }

  function chat() {
    const t = T();
    return `<div class="phl-chat">
      <div class="phl-chans"><button type="button" data-chan="${opts.game}" aria-pressed="${S.chan === opts.game}">${esc(gameName(opts.game))}</button><button type="button" data-chan="all" aria-pressed="${S.chan === 'all'}">${t.tavern}</button></div>
      <div class="phl-log" id="phl-log" aria-live="polite">${chatLog()}</div>
      <div class="phl-quick">${t.quickMsgs.map((q) => `<button type="button" data-quick="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <label class="phl-cname"><span>${t.name}</span><input class="phl-name" maxlength="${opts.nameMax || 10}" autocomplete="nickname" spellcheck="false" value="${esc(opts.name?.get() || '')}"></label>
      <form class="phl-say" data-form="chat"><input id="phl-chat" maxlength="120" placeholder="${t.msg}" autocomplete="off" enterkeyhint="send"><button class="phl-btn">${t.send}</button></form>
      <p class="phl-note">${t.chatNote} <a href="https://puddlehold.com/chatregeln.html" target="_blank" rel="noopener">${t.rules}</a></p>
    </div>`;
  }

  function body() {
    const t = T();
    if (S.step === 'chat') return `<div class="phl-box">${chat()}</div>`;
    if (S.step === 'solo') return `<h3 class="phl-q">${t.howSolo}</h3>${modeList(soloModes())}${extraOf(mode())}`;
    if (S.step === 'mp') {
      return `${nameField()}
        <div class="phl-box"><div class="phl-quickplay"><button type="button" class="phl-btn phl-big" data-act="quick" ${S.busy ? 'disabled' : ''}>${t.quick}</button><p>${t.quickHint}</p></div></div>
        ${roomsBox()}${opts.mpExtra ? opts.mpExtra() || '' : ''}`;
    }
    if (S.step === 'create') { const f = createForm(); return `<h3 class="phl-q">${t.own}</h3>${modeList(mpModes())}${extraOf(mode())}${f ? `<div class="phl-box">${f}</div>` : ''}`; }
    return doors();
  }

  // Back bottom left, the one main action bottom right; the start screen has none.
  function actionBar() {
    const t = T(), m = mode();
    if (S.step === 'start') return '';
    const dis = S.busy ? 'disabled' : '';
    const back = `<button type="button" class="phl-btn phl-two" data-act="back">${t.back}</button>`;
    let main = '';
    if (S.step === 'solo' && m) main = `<button type="button" class="phl-btn phl-big phl-go" data-act="solo" ${dis}>${(opts.next && t.next[opts.next(m.id)]) || t.go}</button>`;
    else if (S.step === 'mp') main = `<button type="button" class="phl-btn phl-big phl-go" data-go="create">${t.ownOpen}</button>`;
    else if (S.step === 'create' && m) main = `<button class="phl-btn phl-big phl-go" type="submit" form="phl-create" ${dis}>${t.create}</button>`;
    return `<div class="phl-act">${back}<span class="phl-gap"></span>${main}</div>`;
  }

  function render() {
    if (destroyed) return;
    const t = T();
    const focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : null;
    const keep = root.querySelector('.phl-scroll')?.scrollTop || 0;
    const dock = S.step !== 'chat';
    root.innerHTML = `<div class="phl-panel phl-s-${S.step}">${head()}${crumbs()}
      <div class="phl-grid${dock ? '' : ' phl-nodock'}"><div class="phl-main"><div class="phl-scroll">${body()}</div>${actionBar()}</div>
        ${dock ? `<div class="phl-box phl-dock"><h3>${t.chat}</h3>${chat()}</div>` : ''}</div>
      ${opts.foot ? `<div class="phl-foot">${opts.foot() || ''}</div>` : ''}
      <div class="phl-toast" id="phl-toast" role="status" hidden></div></div>`;
    root.querySelectorAll('#phl-log').forEach((el) => { el.scrollTop = el.scrollHeight; });
    const sc = root.querySelector('.phl-scroll');
    if (sc && keep) sc.scrollTop = keep;
    enhance();
    fit();
    if (focus) {
      const f = root.querySelector(`#${focus}`);
      if (f) { f.focus(); if (f.setSelectionRange && f.type === 'text') { const k = f.value.length; f.setSelectionRange(k, k); } }
    }
  }

  // A game's extra() may bring a <select>. Short ones become a row of buttons like the rest of the
  // lobby (one control style in every game); the select stays in the page and still gets its change event.
  function enhance() {
    root.querySelectorAll('.phl-scroll select').forEach((sel) => {
      const os = [...sel.options];
      if (os.length < 2 || os.length > 6) return;
      const own = sel.labels?.[0]?.cloneNode(true);
      own?.querySelectorAll('select, .phl-selseg').forEach((n) => n.remove());
      const lab = sel.getAttribute('aria-label') || own?.textContent.replace(/\s+/g, ' ').trim() || '';
      sel.classList.add('phl-sel-hid');
      sel.insertAdjacentHTML('afterend', `<span class="phl-seg phl-selseg" role="group"${lab ? ` aria-label="${esc(lab)}"` : ''}>${os.map((o, i) => `<button type="button" data-selopt="${i}" aria-pressed="${i === sel.selectedIndex}">${esc(o.textContent)}</button>`).join('')}</span>`);
    });
  }

  // The panel is capped to the window height. A game's menu may add its own padding (room for a
  // legal bar), which would make that menu scroll by a few pixels: measure it and shorten the panel by it.
  // A game may also zoom its whole UI (CSS zoom on an ancestor); the lobby cancels that so it keeps one size everywhere.
  function fit() {
    root.style.zoom = '';
    root.style.removeProperty('--phl-cut');
    let z = 1;
    for (let el = root.parentElement; el; el = el.parentElement) { const v = parseFloat(getComputedStyle(el).zoom); if (v > 0) z *= v; }
    if (Math.abs(z - 1) > 0.01) root.style.zoom = String(1 / z);
    let sc = root.parentElement;
    while (sc && sc !== document.body && !/auto|scroll/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
    if (!sc || sc === document.body) return;
    const over = (sc.scrollHeight - sc.clientHeight) * z;
    if (over > 0 && over <= 160) root.style.setProperty('--phl-cut', `${over}px`);
  }

  // Lighter redraws for polls, so typing in a form is never interrupted.
  function renderRooms() {
    if (destroyed) return;
    const a = document.activeElement;
    if (a && a.id === 'phl-roompw') return;
    if (S.step === 'start' && !(a && root.contains(a) && a.tagName === 'INPUT')) { render(); return; }
    const list = root.querySelector('#phl-room-list');
    if (list) list.innerHTML = roomRows();
    const sub = root.querySelector('#phl-opencount');
    if (sub) sub.textContent = T().open(visibleRooms().filter(joinable).length);
  }
  function renderChat() {
    root.querySelectorAll('#phl-log').forEach((el) => {
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
      el.innerHTML = chatLog();
      if (atEnd) el.scrollTop = el.scrollHeight;
    });
  }

  function toast(text) {
    const el = root.querySelector('#phl-toast');
    if (!el) return;
    el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2500);
  }

  // ---------- data ----------
  async function pollRooms() {
    if (!api || document.hidden) return;
    try {
      const r = await fetch(`${api}/v1/rooms?game=all`);
      const j = r.ok ? await r.json() : null;
      if (!j || !Array.isArray(j.rooms)) return;
      S.rooms = j.rooms.filter((x) => x && GAMES[x.game] && typeof x.room === 'string' && ROOM_RE.test(x.room))
        .map((x) => ({ game: x.game, room: x.room, name: typeof x.name === 'string' && NAME_RE.test(x.name) ? x.name : '', n: int(x.n), max: Math.max(1, int(x.max)), lock: x.lock === true, run: x.run === true, mode: typeof x.mode === 'string' ? x.mode : '' }))
        .sort((a, b) => (joinable(b) - joinable(a)) || (a.run - b.run) || (b.n - a.n) || (a.room < b.room ? -1 : 1));
      renderRooms();
    } catch { /* keep the last list */ }
  }

  async function pollChat() {
    if (!api || document.hidden) return;
    try {
      const r = await fetch(`${api}/v1/chat?ch=${opts.game},all&after=${S.lastId}`);
      const j = r.ok ? await r.json() : null;
      if (!j || !Array.isArray(j.lines)) throw new Error('chat');
      let changed = !!S.chatErr;
      S.chatErr = '';
      for (const l of j.lines) {
        if (!l || !Number.isInteger(l.id) || l.id <= S.lastId || !S.lines[l.ch]) continue;
        S.lines[l.ch].push({ id: l.id, name: String(l.name), text: String(l.text), src: typeof l.src === 'string' ? l.src : '' });
        if (S.lines[l.ch].length > 60) S.lines[l.ch].shift();
        S.lastId = l.id; changed = true;
      }
      // Lines reported by several players were taken down: drop them here too.
      if (Array.isArray(j.gone) && j.gone.length) {
        const gone = new Set(j.gone);
        for (const ch of Object.keys(S.lines)) {
          const n = S.lines[ch].length;
          S.lines[ch] = S.lines[ch].filter((l) => !gone.has(l.id));
          if (S.lines[ch].length !== n) changed = true;
        }
      }
      if (changed) renderChat();
    } catch {
      if (!S.chatErr) { S.chatErr = T().offline; renderChat(); }
    }
  }

  async function say(text) {
    const t = T(), name = (opts.name?.get() || '').trim();
    text = String(text || '').trim();
    if (!text) return;
    if (!api) { toast(t.noChat); return; }
    if (name.length < 2) { toast(t.needName); root.querySelector('.phl-cname input')?.focus(); return; }
    try {
      const r = await fetch(`${api}/v1/chat`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ v: 1, ch: S.chan, name, text, src: opts.game }) });
      if (r.status === 422) { toast(t.refused); return false; }
      if (r.status === 429) { toast(t.slow); return false; }
      if (!r.ok) { toast(t.offline); return false; }
      pollChat();
      return true;
    } catch { toast(t.offline); return false; }
  }

  // Melden: the line disappears here right away; the Chronik takes it down for all after 3 reports.
  async function report(id) {
    const ch = Object.keys(S.lines).find((c) => S.lines[c].some((l) => l.id === id));
    const l = ch && S.lines[ch].find((x) => x.id === id);
    if (!l || !api) return;
    const a = await reportLine({ api, lang: L(), id, name: l.name, text: l.text });
    if (!a || destroyed) return;
    S.lines[ch] = S.lines[ch].filter((x) => x.id !== id);
    renderChat();
  }

  // ---------- actions ----------
  // Locks quick join, join, create and start against double clicks. The game's own setBusy(false) lifts it
  // early; otherwise it lifts itself, so a game that never calls setBusy is protected too.
  function guard() {
    if (S.busy) return false;
    S.busy = true;
    clearTimeout(busyTimer);
    busyTimer = setTimeout(() => { S.busy = false; render(); }, BUSY_MS);
    render();
    return true;
  }

  function join(key, pw, held) {
    const [game, room] = key.split(':');
    const r = allRooms().find((x) => x.game === game && x.room === room);
    if (!r || (!held && !guard())) return;
    if (asked && asked.room === room) asked = null;
    if (game === opts.game) opts.onJoin({ room, pw: pw || '', mode: r.mode });
    else goTo(game, { kind: 'join', room, pw });
  }

  function create(held) {
    const m = mode();
    if (!m || !m.mp || (!held && !guard())) return;
    opts.onCreate({ mode: m.id, title: S.title.trim(), pw: S.pwOn ? S.pw : '', max: S.slots || m.max || 8 });
  }

  function solo(m) {
    if (!m || !guard()) return;
    opts.onSolo(m.id);
  }

  function quick() {
    if (!guard()) return;
    const ids = new Set(mpModes().map((m) => m.id));
    // Running rooms count too where the game lets guests in (joinable checks that).
    const best = (S.rooms || []).filter((r) => r.game === opts.game && joinable(r) && !r.lock && (!r.mode || ids.has(r.mode)))
      .sort((a, b) => (b.n - a.n) || (a.run - b.run))[0];
    if (best) { join(`${best.game}:${best.room}`, '', true); return; }
    S.step = 'create';
    S.mode = mpModes()[0]?.id || null;
    create(true);
  }

  function goStep(step) {
    if (step === 'chat') { S.prev = S.step === 'chat' ? S.prev : S.step; S.step = 'chat'; render(); return; }
    if (step === 'solo') {
      // Nothing to choose (one solo mode, no options): the door starts right away.
      const so = soloModes();
      if (so.length === 1 && !extraOf(so[0]).trim()) { solo(so[0]); return; }
      if (!so.some((m) => m.id === S.mode)) S.mode = so[0]?.id || null;
    }
    if (step === 'create' && !mpModes().some((m) => m.id === S.mode)) { S.mode = mpModes()[0]?.id || null; S.slots = 0; }
    S.step = step;
    S.pwOpen = null;
    render();
    root.querySelector('.phl-scroll')?.scrollTo?.(0, 0);
  }

  function back() {
    if (S.step === 'chat') { S.step = S.prev || 'start'; render(); return; }
    goStep({ solo: 'start', mp: 'start', create: 'mp' }[S.step] || 'start');
  }

  function onClick(e) {
    const b = e.target.closest('button, [data-room]');
    if (!b || !root.contains(b)) return;
    const d = b.dataset;
    if (d.selopt !== undefined) {
      const sel = b.parentElement.previousElementSibling;
      if (!sel || sel.tagName !== 'SELECT') return;
      sel.selectedIndex = +d.selopt;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      return;
    }
    if (d.lang) { opts.setLang?.(d.lang); render(); return; }
    if (d.act === 'music') { opts.music?.toggle(); render(); return; }
    if (d.go) { goStep(d.go); return; }
    if (d.act === 'back') { back(); return; }
    if (d.today) { const m = modes().find((x) => x.id === d.today); if (m) { S.mode = m.id; S.slots = 0; S.step = m.mp ? 'create' : 'solo'; render(); } return; }
    if (d.mode) { S.mode = d.mode; S.slots = 0; render(); return; }
    if (d.slots) { S.slots = +d.slots; render(); return; }
    if (d.all) { S.allGames = d.all === '1'; render(); return; }
    if (d.chan) { S.chan = d.chan; render(); return; }
    if (d.quick) { say(d.quick); return; }
    if (d.report) { report(+d.report); return; }
    if (d.act === 'reroll') { S.title = opts.roomTitle(); render(); return; }
    if (d.act === 'solo') { solo(mode()); return; }
    if (d.act === 'quick') { quick(); return; }
    if (d.room && b.matches('.phl-tr') && !e.target.closest('.phl-pwrow')) {
      const r = allRooms().find((x) => `${x.game}:${x.room}` === d.room);
      if (!r || !joinable(r)) return;
      if (r.lock) { S.pwOpen = S.pwOpen === d.room ? null : d.room; renderRooms(); root.querySelector('#phl-roompw')?.focus(); return; }
      join(d.room, '');
    }
  }

  function onInput(e) {
    const el = e.target, id = el.id;
    if (el.classList.contains('phl-name')) {
      opts.name?.set(el.value);
      root.querySelectorAll('.phl-name').forEach((x) => { if (x !== el) x.value = el.value; });
    } else if (id === 'phl-title') S.title = el.value;
    else if (id === 'phl-pw') S.pw = el.value;
    else if (id === 'phl-filter') { S.filter = el.value; renderRooms(); }
  }

  function onChange(e) {
    if (e.target.id !== 'phl-pwon') return;
    S.pwOn = e.target.checked;
    render();
    if (S.pwOn) root.querySelector('#phl-pw')?.focus();
  }

  async function onSubmit(e) {
    e.preventDefault();
    const f = e.target.dataset.form;
    if (f === 'create') create();
    else if (f === 'pw') { const v = root.querySelector('#phl-roompw')?.value || ''; if (v) join(e.target.dataset.room, v); }
    else if (f === 'chat') {
      const i = e.target.querySelector('#phl-chat');
      if (await say(i.value)) { i.value = ''; }
      i.focus();
    }
  }

  const onVisible = () => { if (!document.hidden) { pollRooms(); pollChat(); } };
  Promise.resolve(opts.api !== undefined ? opts.api : chronikApi()).then((a) => {
    if (destroyed) return;
    api = a || false;
    if (!api) { S.rooms = null; render(); return; }
    pollRooms(); pollChat();
    roomTimer = setInterval(pollRooms, POLL_ROOMS_MS);
    chatTimer = setInterval(pollChat, POLL_CHAT_MS);
    document.addEventListener('visibilitychange', onVisible);
  });
  render();
  addEventListener('resize', fit);

  return {
    update: render,
    setOnline(n) { S.online = Number.isFinite(n) ? n : null; render(); },
    setBusy(v) { clearTimeout(busyTimer); S.busy = !!v; render(); },
    // Fresh room name, e.g. after the Chronik refused the old one.
    setTitle(v) { S.title = String(v || ''); render(); },
    toast,
    // Back to the first screen (a game that returns to its menu after a match or a failed connect).
    home() { S.step = 'start'; S.pwOpen = null; render(); },
    // Opens the password row of a room of this game (wrong password, locked invite link).
    askPassword(room, name = '') {
      if (!ROOM_RE.test(room)) return;
      asked = { game: opts.game, room, name: NAME_RE.test(name) ? name : '', n: 0, max: 8, lock: true, run: false, mode: '' };
      S.step = 'mp'; S.pwOpen = `${opts.game}:${room}`; S.allGames = false;
      render();
      root.querySelector('#phl-roompw')?.focus();
    },
    refresh() { pollRooms(); pollChat(); },
    destroy() {
      destroyed = true;
      removeEventListener('resize', fit);
      clearInterval(roomTimer); clearInterval(chatTimer); clearTimeout(busyTimer);
      document.removeEventListener('visibilitychange', onVisible);
      root.innerHTML = '';
    },
  };
}
