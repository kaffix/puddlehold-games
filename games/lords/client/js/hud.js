// HUD in the Siege Happens look (floating top bar, parchment messages, ornate bottom panel) with
// the RTS layout: selection info, 4x3 command card and minimap. Buttons carry hotkeys; input.js
// routes key presses here.
import { t, currentLang, pname } from './i18n.js';
import { flagButton, isMuted as isNameMuted, reportLine } from '../vendor/puddlehold-lobby/report.js';
import { loadApi } from './chronik.js';
import { isMuted, getPrefs, uiSound } from './audio.js';
import { MouseLock } from './mouselock.js';
import { renderShortcuts } from './shortcuts.js';
import { thumbCanvas } from './assets.js';
import { siteKey, GLYPH, groupIndex } from './render.js';
import * as DATA from '../shared/data.js';
import { UNITS, BUILDINGS, UPGRADES, upgradeCost, BUILDING_LIST, ANIM_INSIDE, queueMax, REPAIR_COST, REBUILD_COST } from '../shared/data.js';
import { T } from '../shared/map.js';

const $ = (id) => document.getElementById(id);
// Per-frame values: writing the same text still dirties layout, which slows the hit tests.
const setText = (id, v) => { const el = $(id); const s = String(v); if (el.textContent !== s) el.textContent = s; };
const MM = 190;
const keyCache = new Map();
function keycap(label) {
  if (keyCache.has(label)) return keyCache.get(label);
  const chars = label === 'Esc' ? ['E', 's', 'c'] : [...label];
  const S = 2, cv = document.createElement('canvas');
  cv.width = (chars.length * 6 - 1) * S; cv.height = 7 * S;
  const g = cv.getContext('2d');
  g.fillStyle = '#18100e';
  chars.forEach((ch, i) => {
    const bits = GLYPH[ch] || GLYPH[ch.toUpperCase()];
    if (!bits) return;
    for (let p = 0; p < 35; p++) if (bits[p] === '1') g.fillRect((i * 6 + p % 5) * S, Math.floor(p / 5) * S, S, S);
  });
  keyCache.set(label, cv);
  return cv;
}
const TIPS = ['chest', 'camp', 'gather', 'repair', 'groups', 'minimap', 'shift', 'upgrade', 'rally', 'idle', 'alert', 'heal'];
const FEED_MAX = 7, CHAT_MS = 11000, SYS_MS = 9000;
const PING_MS = 6000; // attack ping lifetime on the minimap
const store = {
  get(k, d) { try { const v = localStorage.getItem(`fs.rts.${k}`); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`fs.rts.${k}`, v); } catch { /* storage may be unavailable */ } },
};
const MAT_COL = { [T.GRASS]: [86, 122, 48], [T.LUSH]: [70, 120, 52], [T.DIRT]: [134, 108, 76], [T.SAND]: [190, 164, 112], [T.WATER]: [36, 78, 108] };

export class Hud {
  constructor({ world, renderer, ui, send }) {
    Object.assign(this, { world, renderer, ui, send });
    this.buttons = [];
    this.lastRefresh = 0;
    this.hudH = 236;
    this.lastMini = 0;
    this.msgs = $('msgs');
    this.mm = $('minimap');
    this.mm.width = MM;
    this.mm.height = MM;
    this.mctx = this.mm.getContext('2d');
    this.pings = [];
    this.bindMinimap();
    this.tip = $('tooltip');
    // Extension points for other entity kinds: describers[kind](e) returns an info model (see
    // describe()); sources holds extra Map-likes (id -> entity) that selections may refer to.
    this.describers = {};
    this.sources = [];
    this.lastLang = '';
    this.lastPlayers = '';
    this.muted = null;
    this.musicOn = null;
    this.chatLog = [];
    this.tipIdx = 0;
    this.tipAt = 0;
    this.tipKey = '';
    this.infoSig = '';
    this.cardSig = '';
    this.pressed = false;
    this.bindTopbar();
    this.bindChat();
    this.bindTips();
    this.bindPress();
    this.bindIdle();
  }

  // A click needs the same element under mousedown and mouseup. Rebuilding the panel in
  // between (the periodic refresh) swallowed clicks, so the DOM stays put while a button is held.
  bindPress() {
    const bottom = $('bottom');
    const release = () => {
      if (!this.pressed) return;
      // After the click event of this press has run.
      setTimeout(() => { this.pressed = false; this.refresh(); }, 0);
    };
    window.addEventListener('mousedown', (e) => { if (bottom.contains(e.target)) this.pressed = true; }, true);
    window.addEventListener('mouseup', release, true);
    window.addEventListener('blur', release);
  }

  idleWorkers() {
    return [...this.world.ents.values()].filter((e) => e.own && e.kind === 'u' && e.def.worker && !e.order);
  }

  // Idle worker button: only the count and visibility change, the element itself stays.
  bindIdle() {
    const b = $('idle-btn');
    this.idleN = -1;
    this.idleFac = '';
    this.lastIdle = 0;
    const tip = () => ({ label: t('hud.idleWorkers'), key: '. / F1', desc: t('hud.idleWorkersDesc') });
    b.onclick = (ev) => { this.input?.idleWorker(ev.shiftKey); this.showTip(tip(), true); };
    b.onmouseenter = () => this.showTip(tip(), true);
    b.onmouseleave = () => this.tip.classList.add('hidden');
  }

  updateIdle(now) {
    if (now - this.lastIdle < 250) return;
    this.lastIdle = now;
    const b = $('idle-btn');
    const fac = this.world.myFac;
    if (fac && fac !== this.idleFac) {
      this.idleFac = fac;
      b.querySelector('canvas')?.remove();
      b.prepend(thumbCanvas(`${UNITS[fac].worker.sprite}_idle`, 64));
      if (!b.querySelector('.hk')) { const k = document.createElement('span'); k.className = 'hk'; k.appendChild(this.copy(keycap('F1'))); b.appendChild(k); }
    }
    const n = this.idleWorkers().length;
    if (n === this.idleN) return;
    this.idleN = n;
    setText('idle-n', n);
    b.classList.toggle('hidden', n === 0);
    if (n === 0 && b.matches(':hover')) this.tip.classList.add('hidden');
  }

  bindTopbar() {
    // Pointer lock confines the cursor to the window; a drawn cursor replaces the real one.
    this.lock = new MouseLock({
      onChange: (locked, failed) => {
        $('btn-lock').classList.toggle('on', locked);
        $('btn-lock').title = t(locked ? 'hud.lockOff' : 'hud.lockOn');
        if (!failed) store.set('lock', locked ? '1' : '0');
        this.notice(t(failed ? 'hud.mouseLockFailed' : locked ? 'hud.mouseLocked' : 'hud.mouseFree'));
      },
    });
    $('btn-lock').onclick = () => this.lock.toggle();
    // A lock needs a user gesture, so a remembered "on" is re-applied on the first click.
    if (store.get('lock', '0') === '1' && this.lock.supported()) {
      const once = () => { window.removeEventListener('pointerdown', once, true); this.lock.lock(); };
      window.addEventListener('pointerdown', once, true);
    }
    const help = $('help');
    // Rendered on every open: building and unit names depend on the player's faction.
    const openHelp = (on) => {
      if (on) renderShortcuts($('help-body'), this.world.myFac, DATA);
      help.classList.toggle('hidden', !on);
    };
    $('btn-help').onclick = () => openHelp(help.classList.contains('hidden'));
    $('help-close').onclick = () => openHelp(false);
    help.onclick = (e) => { if (e.target === help) openHelp(false); };
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !help.classList.contains('hidden')) { e.stopImmediatePropagation(); e.preventDefault(); openHelp(false); }
    }, true);
    const pl = $('players');
    // LOR-29: closed by default on short screens (landscape phone), where the corner is needed for the field.
    const short = window.matchMedia?.('(max-height: 520px)').matches;
    let open = !short;
    try { const v = localStorage.getItem('fs.rts.players'); if (v !== null) open = v !== '0'; } catch { /* storage may be unavailable */ }
    const setOpen = (v) => {
      open = v;
      pl.classList.toggle('closed', !v);
      $('players-head').setAttribute('aria-expanded', String(v));
      try { localStorage.setItem('fs.rts.players', v ? '1' : '0'); } catch { /* ignore */ }
    };
    setOpen(open);
    $('players-head').onclick = () => setOpen(!open);
  }

  // Titles are not covered by data-i18n, so they are refreshed when the language changes.
  applyTitles() {
    $('btn-help').title = t('hud.help');
    $('btn-lock').title = t(this.lock?.locked ? 'hud.lockOff' : 'hud.lockOn');
    $('res-gold').title = t('hud.gold');
    $('res-wood').title = t('hud.wood');
    $('res-supply').title = t('hud.supply');
    this.muted = null;
  }

  renderPlayers() {
    const w = this.world;
    const list = [...w.players.values()].sort((a, b) => a.slot - b.slot);
    const sig = JSON.stringify(list.map((p) => [p.pid, p.name, p.fac, p.team, p.alive])) + w.myPid + currentLang();
    if (sig === this.lastPlayers) return;
    this.lastPlayers = sig;
    const el = $('players-list');
    el.innerHTML = '';
    for (const p of list) {
      const row = document.createElement('div');
      row.className = `pl${p.alive ? '' : ' dead'}${p.pid === w.myPid ? ' me' : ''}`;
      const sw = document.createElement('i');
      sw.className = 'sw';
      sw.style.background = w.colorOf(p.slot);
      sw.appendChild(thumbCanvas(`emblem_${p.fac}`, 24));
      sw.title = t(`fac.${p.fac}.name`);
      const txt = document.createElement('div');
      txt.className = 'pt';
      const nm = document.createElement('b');
      nm.textContent = p.ai && p.name ? `${p.name} (${t('hud.ai')})` : pname(p);
      const sub = document.createElement('small');
      sub.textContent = `${t(`fac.${p.fac}.name`)} · ${t('hud.team', { n: p.team })}`;
      txt.append(nm, sub);
      const st = document.createElement('span');
      st.className = 'st';
      st.textContent = p.alive ? '●' : '✝';
      st.title = t(p.alive ? 'hud.alive' : 'hud.defeated');
      row.append(sw, txt, st);
      el.appendChild(row);
    }
  }

  setInput(input) { this.input = input; }

  // ---------- minimap ----------
  mmToWorld(mx, my) {
    const n = this.world.size;
    const a = ((mx - MM / 2) / (MM / 2)) * n, b = (my / (MM / 2)) * n;
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  mmTransform(ctx) {
    const n = this.world.size;
    ctx.setTransform(MM / 2 / n, MM / 2 / n, -MM / 2 / n, MM / 2 / n, MM / 2, 0);
  }

  bindMinimap() {
    let down = false;
    const pos = (e) => {
      const r = this.mm.getBoundingClientRect();
      return this.mmToWorld(((e.clientX - r.left) / r.width) * MM, ((e.clientY - r.top) / r.height) * MM);
    };
    this.mm.addEventListener('contextmenu', (e) => e.preventDefault());
    this.mm.addEventListener('mousedown', (e) => {
      if (!this.ui.playing) return;
      const p = pos(e);
      if (e.button === 2) {
        const units = this.input.ownSelected();
        if (units.length) this.send({ t: 'cmd', c: this.ui.mode === 'attack' ? 'amove' : 'smart', ids: units.map((u) => u.id), x: p.x, y: p.y, q: e.shiftKey });
        else { const b = this.input.ownSelected('b'); if (b.length) this.send({ t: 'rally', ids: b.map((x) => x.id), x: p.x, y: p.y }); }
        this.renderer.mark(p.x, p.y, '#59d24a');
        return;
      }
      if (this.ui.mode && e.button === 0) {
        const units = this.input.ownSelected();
        if (units.length) this.send({ t: 'cmd', c: this.ui.mode === 'attack' ? 'amove' : 'move', ids: units.map((u) => u.id), x: p.x, y: p.y, q: e.shiftKey });
        this.ui.mode = null;
        this.refresh();
        return;
      }
      down = true;
      this.input.center(p.x, p.y);
    });
    window.addEventListener('mousemove', (e) => { if (down) { const p = pos(e); this.input.center(p.x, p.y); } });
    window.addEventListener('mouseup', () => { down = false; });
  }

  buildMinimapBase() {
    const w = this.world, n = w.size;
    this.mmBase = document.createElement('canvas');
    this.mmBase.width = n;
    this.mmBase.height = n;
    this.mmBaseCtx = this.mmBase.getContext('2d');
    this.mmImg = this.mmBaseCtx.createImageData(n, n);
    this.mmTrees = -1;
  }

  drawMinimap(now) {
    const w = this.world, n = w.size, ctx = this.mctx;
    if (!this.mmBase) this.buildMinimapBase();
    // Terrain and trees (trees only change when cut).
    const cut = w.treeAlive.reduce((s, v) => s + v, 0);
    if (cut !== this.mmTrees) {
      const d = this.mmImg.data;
      for (let i = 0; i < n * n; i++) {
        let c = MAT_COL[w.map.terrain[i]];
        const ti = w.treeAt[i];
        if (ti >= 0 && w.treeAlive[ti]) c = [34, 74, 30];
        d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
      }
      this.mmBaseCtx.putImageData(this.mmImg, 0, 0);
      this.mmTrees = cut;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0d0a06';
    ctx.fillRect(0, 0, MM, MM);
    this.mmTransform(ctx);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mmBase, 0, 0);
    for (const m of w.mines.values()) {
      if (!m.seen) continue;
      ctx.fillStyle = m.empty ? '#777' : '#ffd43a';
      ctx.fillRect(m.tx, m.ty, m.size, m.size);
    }
    for (const c of w.camps.values()) {
      if (!c.seen) continue;
      ctx.fillStyle = '#1a0f06';
      ctx.fillRect(c.tx - 1, c.ty - 1, c.size + 2, c.size + 2);
      ctx.fillStyle = c.slot >= 0 ? w.colorOf(c.slot) : '#f2e6c4';
      ctx.fillRect(c.tx - 0.5, c.ty - 0.5, c.size + 1, c.size + 1);
    }
    ctx.fillStyle = '#ffe98a';
    for (const tr of w.treasures.values()) if (!tr.taken && w.exploredAt(tr.x, tr.y)) ctx.fillRect(tr.x - 1, tr.y - 1, 2, 2);
    for (const e of w.ents.values()) {
      ctx.fillStyle = w.colorOf(e.slot);
      if (e.kind === 'b') ctx.fillRect(e.tx, e.ty, e.size, e.size);
      else if (e.anim !== ANIM_INSIDE) ctx.fillRect(e.rx - 0.9, e.ry - 0.9, 1.8, 1.8);
    }
    if (this.renderer.fogCanvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.renderer.fogCanvas, -1, -1);
    }
    // Camera view.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cam = this.renderer.cam;
    const bottom = cam.h - this.hudH;
    const corners = [[0, 0], [cam.w, 0], [cam.w, bottom], [0, bottom]].map(([x, y]) => cam.toWorld(x, y));
    const toMM = (p) => ({ x: ((p.x - p.y) / n) * (MM / 2) + MM / 2, y: ((p.x + p.y) / n) * (MM / 2) });
    ctx.strokeStyle = '#fff1c2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    corners.map(toMM).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    // Attack pings: a red dot with rings pulsing outwards for PING_MS, fading over the last second.
    this.pings = this.pings.filter((p) => now - p.t < PING_MS);
    for (const p of this.pings) {
      const m = toMM(p);
      const age = now - p.t, fade = Math.min(1, (PING_MS - age) / 1000);
      for (const off of [0, 400]) {
        const k = ((age + off) % 800) / 800;
        ctx.strokeStyle = `rgba(255,70,40,${(1 - k) * fade})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(m.x, m.y, 3 + k * 14, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = `rgba(255,70,40,${fade})`;
      ctx.beginPath(); ctx.arc(m.x, m.y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  ping(x, y) { this.pings.push({ x, y, t: performance.now() }); }

  // ---------- messages ----------
  message(text, cls = '') {
    const d = document.createElement('div');
    d.textContent = text;
    d.className = cls;
    this.msgs.appendChild(d);
    while (this.msgs.children.length > FEED_MAX) this.msgs.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; }, SYS_MS - 600);
    setTimeout(() => d.remove(), SYS_MS);
  }

  // Hook for game notices; kind: found | campwon | camplost | err | alert (anything else is plain).
  notice(text, kind = '') {
    this.message(text, kind);
  }

  // ---------- chat ----------
  bindChat() {
    this.chatFeed = $('chat-feed');
  }

  // Incoming chat line c = {slot, name, text, team?}: feed, history and a ping for others' lines.
  addChat(c) {
    const other = !!c.from && c.from !== this.world.myPid;
    if (other && isNameMuted(c.name)) return;
    const mk = () => {
      const d = document.createElement('div');
      const n = document.createElement('b');
      n.style.color = this.world.colorOf(c.slot) || '#ccc';
      n.textContent = `${c.team !== undefined ? `[${t('chat.team')}] ` : ''}${c.name}: `;
      d.append(n, document.createTextNode(c.text));
      return d;
    };
    const d = mk();
    this.chatFeed.appendChild(d);
    // Too many lines: drop the oldest one; each stays visible for its full time otherwise.
    while (this.chatFeed.children.length > FEED_MAX) this.chatFeed.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; }, CHAT_MS - 600);
    setTimeout(() => d.remove(), CHAT_MS);
    this.chatLog.push({ c, other, mk });
    if (this.chatLog.length > 60) this.chatLog.shift();
    if (!$('game-chat').classList.contains('hidden')) this.renderChatLog();
    if (c.slot !== this.world.me?.slot) uiSound('chatPing');
  }

  // History above the input while the chat is open; it replaces the fading feed.
  renderChatLog() {
    const box = $('chat-hist');
    box.innerHTML = '';
    if (!this.chatLog.length) { const e = this.line(t('hud.chatEmpty')); e.className = 'empty'; box.appendChild(e); }
    this.chatLog = this.chatLog.filter((l) => !l.other || (!l.reported && !isNameMuted(l.c.name)));
    for (const l of this.chatLog) {
      const d = l.mk();
      // Melden (Digital Services Act): a ⚑ on every line someone else wrote.
      if (l.other) d.appendChild(flagButton(currentLang(), () => {
        reportLine({ api: loadApi(), lang: currentLang(), game: 'lords', name: l.c.name, text: l.c.text }).then((a) => {
          if (!a) return;
          l.reported = true;
          if (!$('game-chat').classList.contains('hidden')) this.renderChatLog();
        });
      }));
      box.appendChild(d);
    }
    box.scrollTop = box.scrollHeight;
  }

  setChatOpen(open) {
    this.chatFeed.classList.toggle('hidden', open);
    if (open) this.renderChatLog();
  }

  // ---------- tips ----------
  bindTips() {
    const el = $('tips');
    // Collapsed by default on small screens, where the corner is needed for the field.
    const small = window.matchMedia?.('(max-width: 760px), (max-height: 520px)').matches;
    let open = store.get('tips', small ? '0' : '1') !== '0';
    const setOpen = (v) => { open = v; el.classList.toggle('closed', !v); $('tips-head').setAttribute('aria-expanded', String(v)); store.set('tips', v ? '1' : '0'); };
    setOpen(open);
    $('tips-head').onclick = () => setOpen(!open);
    $('tip-next').onclick = () => { this.tipIdx = (this.tipIdx + 1) % TIPS.length; this.tipAt = performance.now(); this.tipKey = ''; this.renderTip(true); };
  }

  // A contextual tip wins over the rotation while its condition holds.
  contextTip() {
    const w = this.world, r = w.res;
    if (!r) return null;
    if (r.sm && r.s >= r.sm) return 'supply';
    if (this.idleWorkers().length) return 'idleworker';
    return null;
  }

  updateTips(now) {
    if (now - this.tipAt > 20000) { this.tipAt = now; this.tipIdx = (this.tipIdx + 1) % TIPS.length; this.tipKey = ''; }
    this.renderTip();
  }

  renderTip(force = false) {
    const ctx = this.contextTip();
    const key = ctx || TIPS[this.tipIdx];
    const sig = `${key}|${ctx ? 1 : 0}|${currentLang()}`;
    if (sig === this.tipKey && !force) return;
    this.tipKey = sig;
    const el = $('tip-now');
    el.textContent = t(`hud.tip.${key}`, { farm: t(`bld.${this.world.myFac}.farm`) });
    el.classList.toggle('now', !!ctx);
    if (ctx) el.dataset.now = t('hud.tipNow'); else delete el.dataset.now;
    $('tip-n').textContent = ctx ? '' : `${this.tipIdx + 1} / ${TIPS.length}`;
  }

  // ---------- per-frame ----------
  update(now) {
    const w = this.world;
    if (!w.ready) return;
    if (currentLang() !== this.lastLang) { this.lastLang = currentLang(); this.applyTitles(); this.lastPlayers = ''; }
    // Mute and music can change by key, slider or button: keep the system buttons in step.
    const mo = getPrefs().musicOn;
    if (isMuted() !== this.muted || mo !== this.musicOn) {
      this.muted = isMuted();
      this.musicOn = mo;
      this.onAudioChange?.();
    }
    this.renderPlayers();
    this.updateTips(now);
    this.updateIdle(now);
    const r = w.res || { g: 0, w: 0, s: 0, sm: 0 };
    setText('r-gold', r.g);
    setText('r-wood', r.w);
    setText('r-supply', `${r.s}/${r.sm}`);
    const low = r.s >= r.sm;
    if ($('r-supply').classList.contains('low') !== low) $('r-supply').classList.toggle('low', low);
    const tm = Math.floor(w.time || 0);
    setText('clock', `${Math.floor(tm / 60)}:${String(tm % 60).padStart(2, '0')}`);
    if (now - this.lastMini > 100) { this.lastMini = now; this.drawMinimap(now); }
    if (now - this.lastRefresh > 200) this.refresh();
  }

  // Drops dead or vanished entities from the selection, then redraws info and card.
  refresh() {
    this.lastRefresh = performance.now();
    // On-screen height of the bottom panel (CSS scales the HUD on large screens).
    this.hudH = $('bottom').getBoundingClientRect().height || this.hudH;
    const w = this.world;
    for (const id of [...this.ui.selected]) if (!this.lookup(id)) this.ui.selected.delete(id);
    // Hotkeys and the card's click handlers read this.buttons, so it is always current.
    this.buttons = this.cardButtons();
    if (this.pressed) return;
    this.renderInfo();
    this.renderCard();
  }

  selection() {
    const w = this.world;
    return [...this.ui.selected].map((id) => this.lookup(id)).filter(Boolean);
  }

  lookup(id) {
    const w = this.world;
    let e = w.ents.get(id) || w.mines.get(id);
    for (let i = 0; !e && i < this.sources.length; i++) e = this.sources[i].get(id);
    return e;
  }

  name(e) {
    const d = this.describers[e.kind]?.(e);
    if (d) return d.title;
    if (e.kind === 'u') return e.creep ? t(`creep.${e.role}`) : t(`unit.${e.fac}.${e.role}`);
    if (e.kind === 'b') return t(`bld.${e.fac}.${e.type}`);
    return t('hud.mine');
  }

  spriteKey(e) {
    const d = this.describers[e.kind]?.(e);
    if (d) return d.sprite;
    if (e.kind === 'u') return `${e.def.sprite}_idle`;
    if (e.kind === 'b') return e.done ? e.def.sprite : siteKey(e);
    return e.empty ? 'goldmine_empty' : 'goldmine';
  }

  ownerName(e) {
    for (const p of this.world.players.values()) if (p.slot === e.slot) return pname(p);
    return '';
  }

  // Info model: { title, sub?, sprite, lines?: [text], bars?: [{k, label, prog?}], stats?: [[label, value, wide?]],
  // slots?: [{sprite, p?, onclick, title?}], slotsMax? }. Any entity kind can be shown this way.
  describe(e) {
    const custom = this.describers[e.kind]?.(e);
    if (custom) return custom;
    const m = { title: this.name(e), sprite: this.spriteKey(e), lines: [], bars: [], stats: [] };
    if (e.kind === 'm') {
      m.lines.push(e.empty ? '—' : `${t('hud.gold')}: ${e.gold}`);
      return m;
    }
    m.sub = e.creep ? t('hud.neutral') : `${this.ownerName(e)}${e.own ? '' : ` · ${e.ally ? t('hud.ally') : t('hud.enemy')}`}`;
    m.bars.push({ k: e.hp / e.def.hp, label: `${e.hp} / ${e.def.hp}` });
    const up = this.world.res?.up || { weapons: 0, armor: 0 };
    if (e.kind === 'u') {
      const mil = e.role !== 'worker' && e.role !== 'healer';
      const ownUp = e.own && mil;
      const cb = (ownUp && this.world.bonus) || { dmg: 0, armor: 0, speed: 0 };
      if (e.def.healer) m.stats.push([t('hud.heal'), e.def.heal]);
      else {
        const w = ownUp ? up.weapons : 0;
        // Mirrors game.js strike(): siege gains 10 % per level, everyone else +2.
        m.stats.push([t('hud.dmg'), Math.round(e.role === 'siege' ? e.def.dmg * (1 + w * 0.1) : e.def.dmg + w * 2) + cb.dmg]);
      }
      m.stats.push([t('hud.armor'), e.def.armor + (ownUp ? up.armor : 0) + cb.armor], [t('hud.range'), e.def.range], [t('hud.speed'), Math.round(e.def.speed * (1 + cb.speed) * 10) / 10]);
      if (e.carry) { const res = e.carry === 1 ? 'gold' : 'wood'; m.stats.push([t('hud.carry', { n: DATA.CARRY[res], res }), '', true]); }
    } else {
      m.stats.push([t('hud.armor'), e.def.armor]);
      if (e.def.supply) m.stats.push([t('hud.provides', { n: e.def.supply }), '', true]);
      if (e.def.dmg) m.stats.push([t('hud.dmg'), e.def.dmg], [t('hud.range'), e.def.range]);
    }
    const g = e.own ? groupIndex(this.ui.groups).get(e.id) : undefined;
    if (g != null) m.lines.push(t('hud.inGroup', { n: g }));
    if (e.kind === 'b' && !e.done) {
      m.lines.push(t('hud.building'));
      m.bars.push({ k: e.progress, label: `${Math.floor(e.progress * 100)} %`, prog: true });
    } else if (e.kind === 'b' && e.own && e.queue.length) {
      m.slotsMax = queueMax(e.def);
      m.slotsTitle = t('hud.queue');
      m.slots = e.queue.map(([k, p], i) => ({
        sprite: UNITS[e.fac][k] ? `${UNITS[e.fac][k].sprite}_idle` : 'coins', p: i === 0 ? p : null,
        title: UNITS[e.fac][k] ? t(`unit.${e.fac}.${k}`) : '', onclick: () => this.send({ t: 'cancel', id: e.id, i }),
      }));
    } else if (e.kind === 'b' && e.own && e.def.trains.length) {
      m.lines.push(t('hud.rally'));
    }
    return m;
  }

  // Several selected entities: one summary plus a grid of framed slots.
  describeMany(sel) {
    const counts = new Map();
    for (const e of sel) counts.set(this.name(e), (counts.get(this.name(e)) || 0) + 1);
    const hp = sel.reduce((a, e) => a + (e.hp || 0), 0), max = sel.reduce((a, e) => a + (e.def?.hp || 0), 0);
    const m = {
      title: t('hud.unitCount', { n: sel.length }), sprite: this.spriteKey(sel[0]), lines: [], bars: [], stats: [], many: true,
      sub: [...counts].map(([n, c]) => `${n} ×${c}`).join(', '),
      slots: sel.slice(0, 48).map((e) => ({
        sprite: this.spriteKey(e), hp: e.def ? e.hp / e.def.hp : null, title: this.name(e),
        onclick: (ev) => { if (ev.shiftKey) { this.ui.selected.delete(e.id); this.refresh(); } else this.input.select([e.id]); },
      })),
    };
    if (max) m.bars.push({ k: hp / max, label: `${hp} / ${max}` });
    const gi = groupIndex(this.ui.groups);
    const gs = [...new Set(sel.filter((e) => e.own).map((e) => gi.get(e.id)).filter((n) => n != null))].sort((a, b) => (a || 10) - (b || 10));
    if (gs.length) m.lines.push(t('hud.inGroup', { n: gs.join(', ') }));
    return m;
  }

  // Rebuilds the panel only when its layout changes; health and progress update in place.
  renderInfo() {
    const el = $('info');
    const sel = this.selection();
    const m = sel.length ? (sel.length > 1 ? this.describeMany(sel) : this.describe(sel[0])) : null;
    const sig = m ? JSON.stringify([
      m.title, m.sub, m.sprite, m.lines, m.stats, m.many, m.slotsTitle, m.slotsMax,
      (m.bars || []).map((b) => !!b.prog), (m.slots || []).map((s) => [s.sprite, s.title, s.hp != null, s.p != null]),
    ]) : '';
    this.infoModel = m;
    if (sig === this.infoSig) {
      if (m) this.patchInfo(m);
      return;
    }
    this.infoSig = sig;
    this.infoBars = [];
    this.infoMinis = [];
    el.innerHTML = '';
    el.classList.toggle('empty', !m);
    if (!m) return;
    el.classList.toggle('many', !!m.many);
    const por = document.createElement('div');
    por.className = 'portrait';
    por.appendChild(thumbCanvas(m.sprite, 100));
    el.appendChild(por);
    const det = document.createElement('div');
    det.className = 'details';
    const h = document.createElement('h3');
    h.textContent = m.title;
    det.appendChild(h);
    if (m.sub) { const sub = this.line(m.sub); sub.className = 'sub'; det.appendChild(sub); }
    for (const l of m.lines || []) det.appendChild(this.line(l));
    for (const b of m.bars || []) { const bar = this.bar(b.k, b.label, b.prog); this.infoBars.push(bar); det.appendChild(bar); }
    if (m.stats?.length) {
      const st = document.createElement('div');
      st.className = 'stats';
      for (const [label, value, wide] of m.stats) st.append(this.chip(label, value, wide));
      det.appendChild(st);
    }
    el.appendChild(det);
    if (m.slots) {
      const g = document.createElement('div');
      g.className = m.many ? 'slots multi' : m.slotsMax > 10 ? 'slots long' : 'slots';
      if (m.slotsTitle) g.title = m.slotsTitle;
      const n = Math.max(m.slots.length, m.slotsMax || 0);
      for (let i = 0; i < n; i++) {
        const s = m.slots[i];
        const it = document.createElement('div');
        it.className = `slot${s ? '' : ' blank'}`;
        if (s) {
          it.appendChild(thumbCanvas(s.sprite, 40));
          const mins = [];
          if (s.hp != null) { const b = this.mini(s.hp); mins.push(b); it.appendChild(b); }
          if (s.p != null) { const b = this.mini(s.p, true); mins.push(b); it.appendChild(b); }
          this.infoMinis[i] = mins;
          if (s.title) it.title = s.title;
          // Looked up at click time: the model is refreshed while the element stays.
          it.onclick = (ev) => this.infoModel?.slots?.[i]?.onclick(ev);
        }
        g.appendChild(it);
      }
      el.appendChild(g);
    }
  }

  patchInfo(m) {
    (m.bars || []).forEach((b, i) => { const el = this.infoBars[i]; if (el) Hud.setBar(el, b.k, b.prog, b.label); });
    (m.slots || []).forEach((s, i) => {
      const [a, b] = this.infoMinis[i] || [];
      if (s.hp != null && a) Hud.setBar(a, s.hp, false);
      if (s.p != null) { const el = s.hp != null ? b : a; if (el) Hud.setBar(el, s.p, true); }
    });
  }

  static setBar(el, k, prog, label) {
    const i = el.firstChild;
    const wd = `${Math.max(0, Math.min(1, k)) * 100}%`;
    if (i.style.width !== wd) i.style.width = wd;
    if (!prog) { const tone = Hud.tone(k); if (i.className !== tone) i.className = tone; }
    const sp = el.querySelector('span');
    if (sp && label != null && sp.textContent !== label) sp.textContent = label;
  }

  copy(c) {
    const d = document.createElement('canvas');
    d.width = c.width;
    d.height = c.height;
    d.getContext('2d').drawImage(c, 0, 0);
    return d;
  }

  span(text) { const s = document.createElement('span'); s.textContent = text; return s; }

  line(text) { const s = document.createElement('div'); s.textContent = text; return s; }

  chip(label, value, wide = false) {
    const s = document.createElement('span');
    if (wide) s.className = 'wide';
    const i = document.createElement('i');
    i.textContent = label;
    s.appendChild(i);
    if (value !== '') { const b = document.createElement('b'); b.textContent = value; s.appendChild(b); }
    return s;
  }

  static tone(k) { return k > 0.6 ? 'hi' : k > 0.3 ? 'mid' : 'lo'; }

  bar(k, label, prog = false) {
    const b = document.createElement('div');
    b.className = `bar${prog ? ' prog' : ''}`;
    const i = document.createElement('i');
    i.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
    if (!prog) i.className = Hud.tone(k);
    b.appendChild(i);
    if (label) { const s = document.createElement('span'); s.textContent = label; b.appendChild(s); }
    return b;
  }

  // Thin bar inside a slot (unit health or production progress).
  mini(k, prog = false) {
    const b = document.createElement('div');
    b.className = `mini${prog ? ' prog' : ''}`;
    const i = document.createElement('i');
    i.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
    if (!prog) i.className = Hud.tone(k);
    b.appendChild(i);
    return b;
  }

  // ---------- command card ----------
  renderCard() {
    const el = $('card');
    const sig = JSON.stringify(this.buttons.map((b) => [b.pos, b.key, b.icon, b.sym, b.label, b.lvl, !!b.off, !!b.on]));
    if (sig === this.cardSig) return;
    this.cardSig = sig;
    el.innerHTML = '';
    const slots = new Array(12).fill(null);
    for (const b of this.buttons) slots[b.pos] = b;
    const at = (pos) => this.buttons.find((x) => x.pos === pos);
    for (const b of slots) {
      const d = document.createElement('button');
      d.className = 'cbtn slot';
      if (!b) { d.classList.add('blank'); d.disabled = true; el.appendChild(d); continue; }
      if (b.off) d.classList.add('off');
      if (b.on) d.classList.add('on');
      if (b.icon) d.appendChild(thumbCanvas(b.icon, 64));
      else { const s = document.createElement('span'); s.className = 'sym'; s.textContent = b.sym; d.appendChild(s); }
      if (b.key) { const k = document.createElement('span'); k.className = 'hk'; const lab = b.key === 'Escape' ? 'Esc' : b.key.toUpperCase(); k.title = lab; k.appendChild(this.copy(keycap(lab))); d.appendChild(k); }
      if (b.lvl) { const k = document.createElement('span'); k.className = 'lvl'; k.textContent = b.lvl; d.appendChild(k); }
      // Handlers use the current button at this slot, not the one this element was built for.
      const pos = b.pos;
      d.onclick = (ev) => at(pos)?.run(ev.shiftKey);
      d.onmouseenter = () => { const c = at(pos); if (c) this.showTip(c); };
      d.onmouseleave = () => this.tip.classList.add('hidden');
      el.appendChild(d);
    }
  }

  showTip(b, left = false) {
    const tip = this.tip;
    tip.classList.toggle('left', left);
    tip.innerHTML = '';
    const h = document.createElement('b');
    h.textContent = b.key ? `${b.label} [${b.key}]` : b.label;
    tip.appendChild(h);
    if (b.cost) {
      const r = this.world.res || { g: 0, w: 0 };
      const c = document.createElement('div');
      c.className = 'cost';
      const g = this.span(`${t('hud.gold')} ${b.cost.gold}`);
      if (r.g < b.cost.gold) g.className = 'no';
      const w = this.span(`${t('hud.wood')} ${b.cost.wood}`);
      if (r.w < b.cost.wood) w.className = 'no';
      c.append(g, w);
      if (b.supply) c.append(this.span(`${t('hud.supply')} ${b.supply}`));
      if (b.time) c.append(this.span(`${t('hud.time')} ${b.time}s`));
      tip.appendChild(c);
    }
    if (b.desc) { const p = document.createElement('p'); p.textContent = b.desc; tip.appendChild(p); }
    if (b.groupHint) { const p = document.createElement('p'); p.textContent = t('hud.groupHint'); tip.appendChild(p); }
    tip.classList.remove('hidden');
  }

  cardButtons() {
    const w = this.world, ui = this.ui;
    const sel = this.selection().filter((e) => e.own);
    const out = [];
    if (!sel.length || !w.res) return out;
    const res = w.res;
    const afford = (c) => res.g >= c.gold && res.w >= c.wood;
    const units = sel.filter((e) => e.kind === 'u');
    const fac = sel[0].fac;
    const hasDone = (type) => [...w.ents.values()].some((b) => b.own && b.kind === 'b' && b.type === type && b.done);
    const ids = () => units.map((u) => u.id);
    if (units.length) {
      const workers = units.filter((u) => u.def.worker);
      if (ui.buildMenu && workers.length) {
        BUILDING_LIST.forEach((type, i) => {
          const def = BUILDINGS[fac][type];
          const reqOk = !def.req || hasDone(def.req);
          out.push({
            pos: i, key: def.key, icon: def.sprite, label: t(`bld.${fac}.${type}`), cost: def.cost, time: def.time,
            desc: `${t(`bld.desc.${type}`)}${reqOk ? '' : ` ${t('hud.requires', { b: t(`bld.${fac}.${def.req}`) })}`}`,
            off: !reqOk || !afford(def.cost),
            run: () => { if (!reqOk) { this.message(t('err.req'), 'err'); return; } ui.placing = { type, fac, tx: 0, ty: 0 }; ui.mode = null; this.input.updatePlacing(); this.refresh(); },
          });
        });
        out.push({ pos: 11, key: 'Escape', icon: 'icon_back', label: t('cmd.back'), run: () => { ui.buildMenu = false; ui.placing = null; this.refresh(); } });
        return out;
      }
      out.push({ pos: 0, key: 'M', icon: 'icon_move', label: t('cmd.move'), on: ui.mode === 'move', run: () => { ui.mode = 'move'; this.refresh(); } });
      out.push({ pos: 1, key: 'S', icon: 'icon_stop', label: t('cmd.stop'), run: () => this.send({ t: 'cmd', c: 'stop', ids: ids() }) });
      out.push({ pos: 2, key: 'H', icon: 'icon_hold', label: t('cmd.hold'), run: (q) => this.send({ t: 'cmd', c: 'hold', ids: ids(), q }) });
      if (units.some((u) => u.def.dmg > 0 || u.def.healer)) out.push({ pos: 3, key: 'A', icon: 'icon_attack', label: t('cmd.attack'), on: ui.mode === 'attack', run: () => { ui.mode = 'attack'; this.refresh(); } });
      for (const b of out) b.groupHint = true;
      if (workers.length) {
        out.push({ pos: 4, key: 'G', icon: 'icon_gather', label: t('cmd.gather'), on: ui.mode === 'gather', run: () => { ui.mode = 'gather'; this.refresh(); } });
        out.push({ pos: 5, key: 'B', icon: 'icon_build', label: t('cmd.build'), run: () => { ui.buildMenu = true; ui.mode = null; this.refresh(); } });
        out.push({ pos: 6, key: 'R', icon: 'icon_repair', label: t('cmd.repair'), desc: t('cmd.repairDesc', { pct: Math.round(REPAIR_COST * 100), rpct: Math.round(REBUILD_COST * 100) }), on: ui.mode === 'repair', run: () => { ui.mode = 'repair'; this.refresh(); } });
      }
      return out;
    }
    // A single own building (or several of one type: commands go to the first that has room).
    const b = sel[0];
    if (b.kind !== 'b') return out;
    if (!b.done) {
      out.push({ pos: 11, key: 'Escape', icon: 'icon_cancel', label: t('cmd.cancelBuild'), run: () => this.send({ t: 'cancel', id: b.id }) });
      return out;
    }
    const blds = sel.filter((x) => x.kind === 'b' && x.type === b.type && x.done);
    // LOR-16: the snapshot still shows the old queues while one click sends several orders, so the
    // orders of this click are counted too and spread over the selected buildings.
    const pickB = (sent) => blds.reduce((a, x) => ((x.queue?.length || 0) + (sent.get(x.id) || 0) < (a.queue?.length || 0) + (sent.get(a.id) || 0) ? x : a), blds[0]);
    b.def.trains.forEach((role, i) => {
      const def = UNITS[fac][role];
      out.push({
        pos: i, key: def.key, icon: `${def.sprite}_idle`, label: t(`unit.${fac}.${role}`), cost: def.cost, time: def.time, supply: def.supply,
        desc: t(`unit.desc.${role}`), off: !afford(def.cost) || res.s + def.supply > res.sm,
        run: (q) => {
          const sent = new Map();
          for (let k = 0; k < (q ? 5 : 1); k++) { const to = pickB(sent); sent.set(to.id, (sent.get(to.id) || 0) + 1); this.send({ t: 'train', id: to.id, u: role }); }
        },
      });
    });
    (b.def.research || []).forEach((r, i) => {
      const lvl = res.up?.[r] || 0;
      const max = lvl >= UPGRADES[r].levels;
      const cost = upgradeCost(r, lvl);
      out.push({
        pos: 4 + i, key: UPGRADES[r].key, icon: `icon_${r}`, label: t(`up.${r}.name`), lvl: `${lvl}/${UPGRADES[r].levels}`,
        cost: max ? null : cost, time: UPGRADES[r].time, desc: max ? t('hud.maxed') : t(`up.${r}.desc`), off: max || !afford(cost),
        run: () => { if (!max) this.send({ t: 'research', id: b.id, r }); },
      });
    });
    if (b.queue?.length) out.push({ pos: 11, key: 'Escape', icon: 'icon_cancel', label: t('cmd.cancel'), run: () => this.send({ t: 'cancel', id: b.id }) });
    return out;
  }

  // The pause menu lives in main.js (shared Puddlehold menu); ESC and the system button end up here.
  togglePause() { this.onToggleMenu?.(); }
}
