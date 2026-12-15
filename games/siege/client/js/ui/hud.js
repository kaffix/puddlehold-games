// DOM HUD: top bar, hero panel, shop, feed, minimap, tooltips and end screen.
import { HEROES, ABILITIES, ITEMS, SHOP_ORDER, PLAYER_COLORS, UNLOCK_KILLS, CREEPS } from '../../shared/data.js';
import { FLAG, INV_SLOTS, AB_SLOTS } from '../../shared/game.js';
import { GARDEN_BOSSES } from '../../shared/data.js';
import { readSeconds } from '../../vendor/puddlehold-hud/menu.js';
import { t, currentLang } from '../i18n.js';
import { flagHtml, isMuted, reportLine } from '../../vendor/puddlehold-lobby/report.js';
import { loadApi } from '../chronik.js';
import { blit, toCanvas } from '../render/draw.js';
import { questList, questKey } from '../../shared/quests.js';
import { RELICS, MUTATORS, itemPrice } from '../../shared/relics.js';
import { iconInto, fitIcon } from './icons.js';
import { keycap } from './keycap.js';
import { buildMinimap, miniPos, miniToWorld, miniZone, MINI_TEAM } from '../render/world.js';
import { getSprite } from '../render/sprites.js';
import { STYLE } from '../render/style.js';
import { asset, onAssets, onAssetsUpdate } from '../render/assets.js';

const $ = (id) => document.getElementById(id);
// CSS zoom of the HUD on large screens (style.css media queries).
const hudZoom = () => parseFloat(getComputedStyle($('hud')).zoom) || 1;

export function fmt(n) {
  n = Math.floor(n);
  if (n < 10000) return String(n);
  const units = [['T', 1e12], ['B', 1e9], ['M', 1e6], ['k', 1e3]];
  for (const [u, v] of units) if (n >= v) return `${(n / v).toFixed(n / v < 100 ? 1 : 0)}${u}`;
  return String(n);
}

const STAT_KEYS = ['str', 'agi', 'int', 'dmg', 'armor', 'hp', 'hpRegen', 'mpRegen', 'speed', 'atkSpeed', 'lifesteal', 'cdr', 'range', 'heal', 'mana', 'stack', 'level', 'repair', 'maxHp', 'dmgMult'];
const AB_KEYS = ['Q', 'W', 'E', 'R'];

export function itemDesc(key) {
  const it = ITEMS[key];
  const parts = [];
  for (const k of STAT_KEYS) {
    if (!it[k]) continue;
    const v = ['lifesteal', 'atkSpeed', 'dmgMult', 'cdr', 'range', 'heal', 'mana'].includes(k) ? `${Math.round(it[k] * 100)}%` : it[k];
    parts.push(t(`stat.${k}`, { v }));
  }
  if (it.chain) parts.push(t('stat.chain', { c: Math.round(it.chain.chance * 100), d: it.chain.dmg, j: it.chain.jumps }));
  return parts.join(', ');
}

export function relicText(r) {
  return `<div class="up">▲ ${t(`relic.${r}.up`)}</div><div class="down">▼ ${t(`relic.${r}.down`)}</div>`;
}

export class Hud {
  constructor({ send, onCameraJump, onPauseToggle, onAbilityClick }) {
    this.send = send;
    this.chatLog = [];
    this.onAbilityClick = onAbilityClick || (() => {});
    this.onCameraJump = onCameraJump;
    this.onPauseToggle = onPauseToggle;
    this.shopTab = 'tomes';
    this.lastShopKey = '';
    this.mini = $('minimap');
    this.miniCtx = this.mini.getContext('2d');
    this.miniBase = buildMinimap(this.mini.width, this.mini.height);
    this.heroType = null;
    this.ended = false;
    this.lastBossId = 0;
    this.ac = new AbortController();
    this.build();
    // Redraw the portrait and skin the frames once the sheet assets are available.
    onAssets(() => { this.heroType = null; });
    onAssetsUpdate(() => { this.heroType = null; });
    // Portrait and icons follow their shown size: another layout or zoom draws them anew.
    window.addEventListener('resize', () => { this.heroType = null; this.lastShopKey = ''; this.relicKey = null; }, { signal: this.ac.signal });
  }

  build() {
    // ability slots
    const ab = $('hud-abilities');
    ab.innerHTML = '';
    this.abSlots = Array.from({ length: AB_SLOTS }, (_, i) => {
      const d = document.createElement('div');
      d.className = `slot ${i === 3 ? 'ult' : ''}`;
      d.innerHTML = '<div class="cd hidden"></div>';
      d.prepend(keycap(AB_KEYS[i]));
      d.addEventListener('click', () => this.onAbilityClick(i));
      d.addEventListener('mouseenter', (e) => this.showAbilityTip(i, e));
      d.addEventListener('mouseleave', () => this.hideTip());
      ab.appendChild(d);
      return d;
    });
    const inv = $('hud-inv');
    inv.innerHTML = '';
    this.invSlots = Array.from({ length: INV_SLOTS }, (_, i) => {
      const d = document.createElement('div');
      d.className = 'slot';
      d.innerHTML = '<span class="charges hidden"></span>';
      d.prepend(keycap(String(i + 1), 'sm'));
      // In sell mode (touch: iOS has no context menu) a tap sells the item instead.
      d.addEventListener('click', () => {
        if (this.sellMode && this.me?.items[i]) { this.send({ t: 'sell', slot: i }); this.setSellMode(false); return; }
        this.send({ t: 'use', slot: i });
      });
      d.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.me?.items[i]) { this.hideTip(); this.send({ t: 'sell', slot: i }); } });
      d.addEventListener('mouseenter', (e) => {
        const key = this.me?.items[i];
        const hint = ITEMS[key]?.kind === 'potion' ? `${t('shop.useHint', { n: i + 1 })}<br>${t('shop.sellHint')}` : t('shop.sellHint');
        if (key) this.showTip(e, t(`item.${key}`), `${itemDesc(key)}<br><span class="muted small">${hint}</span>`);
      });
      d.addEventListener('mouseleave', () => this.hideTip());
      inv.appendChild(d);
      return d;
    });
    const tps = $('hud-tps');
    tps.innerHTML = '';
    this.tpButtons = {};
    for (const [dest, key] of [['farm', 'F'], ['duel', 'G'], ['portal', 'P'], ['castle', 'C']]) {
      const b = document.createElement('button');
      b.className = 'btn plaque';
      b.textContent = t(`tp.${dest}`);
      // The key hint is hidden on touch screens (css/style.css), where the button is all there is.
      const hint = document.createElement('span');
      hint.className = 'tp-key';
      hint.textContent = ` (${key})`;
      b.appendChild(hint);
      b.addEventListener('click', () => this.send({ t: 'tp', dest }));
      b.addEventListener('mouseenter', (e) => this.showTip(e, t(`tp.${dest}`), t(`tp.${dest}Desc`, { n: UNLOCK_KILLS[dest] })));
      b.addEventListener('mouseleave', () => this.hideTip());
      tps.appendChild(b);
      this.tpButtons[dest] = b;
    }
    $('btn-shop').onclick = () => this.toggleShop();
    $('shop-close').onclick = () => this.toggleShop(false);
    const tabs = $('shop-tabs');
    tabs.innerHTML = '';
    this.tabButtons = {};
    for (const tab of Object.keys(SHOP_ORDER)) {
      const b = document.createElement('button');
      b.className = 'btn tiny';
      b.textContent = t(`shop.${tab}`);
      b.onclick = () => { this.shopTab = tab; this.lastShopKey = ''; this.renderShop(); };
      tabs.appendChild(b);
      this.tabButtons[tab] = b;
    }
    // Touch has no Shift or right click: quantity buttons and a sell mode stand in for them
    // (shown on coarse pointers only, see style.css).
    this.buyQty = 1;
    this.sellMode = false;
    $('shop').querySelector('.shop-touch')?.remove();
    const tools = document.createElement('div');
    tools.className = 'shop-touch';
    this.qtyButtons = [1, 10, 100].map((q) => {
      const b = document.createElement('button');
      b.className = `btn tiny${q === 1 ? ' active' : ''}`;
      b.textContent = `×${q}`;
      b.onclick = () => { this.buyQty = q; for (const x of this.qtyButtons) x.classList.toggle('active', x === b); };
      tools.appendChild(b);
      return b;
    });
    this.sellButton = document.createElement('button');
    this.sellButton.className = 'btn tiny sell';
    this.sellButton.textContent = t('shop.sellMode');
    this.sellButton.onclick = () => this.setSellMode(!this.sellMode);
    tools.appendChild(this.sellButton);
    $('shop').querySelector('.shop-head').after(tools);
    $('btn-help').onclick = () => this.toggleHelp();
    $('btn-quest').onclick = () => this.toggleQuests();
    // The quest log is open on the very first start only; it is marked as seen right away.
    this.questHtml = '';
    this.questKey = '';
    let seen = false;
    try { seen = localStorage.getItem('fs.questSeen') === '1'; } catch { /* ignore */ }
    // On a small screen the log would cover the field: it starts closed there (button J / quest icon opens it).
    const small = !!window.matchMedia?.('(max-width: 760px), (max-height: 520px)').matches;
    $('questlog').classList.toggle('hidden', seen || small);
    // Folded from the second start on; the hint text is for the first one.
    this.questFold = seen;
    try { const f = localStorage.getItem('fs.questFold'); if (f !== null) this.questFold = f === '1'; } catch { /* ignore */ }
    $('questlog').classList.toggle('fold', this.questFold);
    if (!seen) try { localStorage.setItem('fs.questSeen', '1'); } catch { /* ignore */ }
    this.mini.addEventListener('mousedown', (e) => this.miniClick(e), { signal: this.ac.signal });
    window.addEventListener('resize', () => this.fitQuests(), { signal: this.ac.signal });
    this.mini.addEventListener('mousemove', (e) => { if (e.buttons & 1) this.miniClick(e); }, { signal: this.ac.signal });
    this.mini.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const r = this.mini.getBoundingClientRect();
      const p = miniToWorld((e.clientX - r.left) * (this.mini.width / r.width), (e.clientY - r.top) * (this.mini.height / r.height), this.mini.width, this.mini.height);
      this.send({ t: 'move', x: p.x, y: p.y });
    }, { signal: this.ac.signal });
    this.renderHelp();
    // Phone layout (css/style.css): feed, chat and minimap sit directly above the bottom bar.
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--hud-bottom', `${$('bottom').offsetHeight}px`));
      ro.observe($('bottom'));
      this.ac.signal.addEventListener('abort', () => ro.disconnect());
    }
  }

  show() {
    $('hud').classList.remove('hidden');
    // The skin's tilt-shift bands (css/ultrahd.css) only while the world is on screen.
    if (!this.tiltOff) $('tiltshift')?.classList.add('on');
    this.tiltT = this.tiltN = 0;
  }

  // Frame-rate guard for the tilt-shift bands: their backdrop blur is free on a GPU but
  // costs a software renderer more than the whole scene, so when a two-second window after
  // warm-up averages under 40 fps with the bands on they go off for the rest of the page.
  frameTick(dt) {
    if (this.tiltOff || !$('tiltshift')?.classList.contains('on')) return;
    this.tiltT += dt;
    this.tiltN++;
    if (this.tiltT < 2) return;
    // the first window is the warm-up (sprite caches, first paints) and never counts
    if (this.tiltWarm && this.tiltN / this.tiltT < 40) {
      this.tiltOff = true;
      $('tiltshift').classList.remove('on');
    }
    this.tiltWarm = true;
    this.tiltT = this.tiltN = 0;
  }

  hide() {
    $('hud').classList.add('hidden');
    $('tiltshift')?.classList.remove('on');
    this.ac.abort();
  }

  miniClick(e) {
    const r = this.mini.getBoundingClientRect();
    const p = miniToWorld((e.clientX - r.left) * (this.mini.width / r.width), (e.clientY - r.top) * (this.mini.height / r.height), this.mini.width, this.mini.height);
    this.onCameraJump(p.x, p.y);
  }

  // ---------- per snapshot ----------

  update(snap) {
    this.snap = snap;
    const me = snap.me;
    this.me = me;
    $('hud-wave').textContent = snap.w;
    $('hud-next').textContent = snap.fw === 'none' ? snap.nw : '–';
    const [chp, cmax] = snap.ca;
    $('hud-castle').style.width = `${(100 * chp) / cmax}%`;
    $('hud-castle-txt').textContent = `${fmt(chp)} / ${fmt(cmax)}`;
    // Sünden-Katalog: the Ablass multiplier and the shop's price level.
    this.econ = { inf: snap.inf || 0, cons: (snap.mu || []).includes('wucher') ? MUTATORS.wucher.consumablePrice : 0 };
    $('hud-ablass-box').classList.toggle('hidden', !(snap.ab > 1));
    if (snap.ab > 1) {
      $('hud-ablass').textContent = `×${snap.ab.toFixed(2)}`;
      $('hud-ablass-box').title = (snap.mu || []).map((k) => t(`mut.${k}.name`)).join(', ');
    }
    $('hud-barracks').innerHTML = snap.bk.map((v) => `<i class="${v <= 0 ? 'down' : ''}" title="${Math.round(v / 10)}%"></i>`).join('');
    $('hud-kills').textContent = fmt(snap.tk);
    const m = Math.floor(snap.tm / 60), s = Math.floor(snap.tm % 60);
    $('hud-time').textContent = `${m}:${String(s).padStart(2, '0')}`;

    const banner = $('phase-banner');
    let phase = '';
    if (snap.res) phase = '';
    else if (snap.fw === 'active') phase = t('phase.final');
    else if (snap.po && snap.st < GARDEN_BOSSES.length) phase = t('phase.portal', { zone: GARDEN_BOSSES[snap.st].zone });
    banner.textContent = phase;
    banner.classList.toggle('hidden', !phase);

    // boss bar: closest boss in the player's zone
    const boss = snap.b.find((b) => me && b.z === me.zone) || null;
    $('bossbar').classList.toggle('hidden', !boss);
    if (boss) {
      $('boss-name').textContent = t(`creep.${boss.ty}`);
      $('boss-fill').style.width = `${(100 * boss.hp) / boss.mhp}%`;
      $('boss-txt').textContent = `${fmt(boss.hp)} / ${fmt(boss.mhp)}`;
    }

    $('players').innerHTML = snap.h.map((h) => `<div class="pl ${h.d ? 'dead' : ''}"><span class="sw" style="background:${PLAYER_COLORS[h.s]}"></span>${escapeHtml(h.n)} · ${t(`hero.${h.ty}.name`)} · ${t('hud.lvl')} ${h.l} · ${fmt(h.k)} ${t('hud.killsShort')}${h.d ? ` · ☠ ${h.r}s` : ''}</div>`).join('');

    this.renderQuests(snap);

    if (!me) return;
    if (this.heroType !== me.ty) {
      this.heroType = me.ty;
      const slot = snap.h.find((h) => h.id === me.id)?.s ?? 0;
      const bust = getSprite(me.ty, PLAYER_COLORS[slot]);
      drawPortrait($('portrait'), bust, asset(`portrait_${me.ty}`));
      HEROES[me.ty].abilities.forEach((a, i) => {
        iconInto(this.abSlots[i], a);
        this.abSlots[i].classList.toggle('passive', !!ABILITIES[a].passive);
      });
    }
    $('hud-lvl').textContent = me.lvl;
    $('hud-name').textContent = t(`hero.${me.ty}.name`);
    $('hud-hp').style.width = `${(100 * me.hp) / me.mhp}%`;
    $('hud-hp-txt').textContent = `${fmt(me.hp)} / ${fmt(me.mhp)}`;
    $('hud-mp').style.width = `${(100 * me.mp) / me.mmp}%`;
    $('hud-mp-txt').textContent = `${fmt(me.mp)} / ${fmt(me.mmp)}`;
    $('hud-xp').style.width = `${(100 * me.xp) / me.xpn}%`;
    $('hud-stats').innerHTML = [
      `<span class="str"><i>${t('attr.str')}</i><b>${fmt(me.str)}</b></span>`,
      `<span class="agi"><i>${t('attr.agi')}</i><b>${fmt(me.agi)}</b></span>`,
      `<span class="int"><i>${t('attr.int')}</i><b>${fmt(me.int)}</b></span>`,
      `<span><i>${t('hud.dmg')}</i><b>${fmt(me.dmg)}</b></span>`,
      `<span><i>${t('hud.armor')}</i><b>${fmt(me.arm)}</b></span>`,
      `<span><i>${t('hud.as')}</i><b>${me.as}</b></span>`,
    ].join('');
    HEROES[me.ty].abilities.forEach((a, i) => {
      const cd = this.abSlots[i].querySelector('.cd');
      const ab = ABILITIES[a];
      cd.classList.toggle('hidden', !(me.cd[i] > 0));
      cd.textContent = me.cd[i] > 0 ? Math.ceil(me.cd[i]) : '';
      this.abSlots[i].classList.toggle('nomana', !ab.passive && me.mp < (me.mc?.[i] ?? ab.mana));
    });
    me.items.forEach((key, i) => {
      const el = this.invSlots[i];
      if (!el) return;
      if (key) iconInto(el, key);
      else el.querySelector(':scope > canvas')?.remove();
      el.classList.toggle('empty', !key);
      const ch = el.querySelector('.charges');
      const n = ITEMS[key]?.kind === 'potion' ? me.ch?.[i] || 0 : 0;
      ch.classList.toggle('hidden', !n);
      ch.textContent = n || '';
    });
    $('hud-gold').textContent = fmt(me.gold);
    this.renderRelics(me.rl || []);
    const bl = $('hud-bless');
    bl.classList.toggle('hidden', !me.bl);
    if (me.bl) {
      const [k, sec, v] = me.bl;
      bl.dataset.k = k;
      bl.textContent = `${t(`bless.${k}.name`)} ${sec} s`;
      bl.title = t('hud.bless', { name: t(`bless.${k}.name`), d: t(`bless.${k}.d`, { v }), s: sec });
    }
    this.renderDraft(me.dr || null);
    for (const [dest, b] of Object.entries(this.tpButtons)) {
      const ok = dest === 'castle' ? me.zone !== 'main' : !!me.un[dest];
      b.disabled = !ok || me.tp > 0 || !!me.dead;
      b.classList.toggle('active', ok && dest !== 'castle');
    }
    const resp = $('respawn');
    resp.classList.toggle('hidden', !me.dead);
    if (me.dead) resp.textContent = t('hud.respawn', { s: me.resp });
    if (!$('shop').classList.contains('hidden')) this.renderShop();
  }

  // ---------- relics ----------

  renderRelics(list) {
    const key = list.join();
    if (key === this.relicKey) return;
    this.relicKey = key;
    const box = $('hud-relics');
    box.innerHTML = '';
    for (const r of list) {
      const c = document.createElement('canvas');
      c.addEventListener('mouseenter', (e) => this.showTip(e, t(`relic.${r}.name`), relicText(r)));
      c.addEventListener('mouseleave', () => this.hideTip());
      box.appendChild(c);
      fitIcon(c, `relic_${r}`);
    }
  }

  // After a boss: pick one of three relics. The panel stays until a card is clicked.
  renderDraft(list) {
    const key = list ? list.join() : '';
    if (key === this.draftKey) return;
    this.draftKey = key;
    const el = $('draft');
    el.classList.toggle('hidden', !list);
    if (!list) return;
    const box = $('draft-cards');
    box.innerHTML = '';
    list.forEach((r, i) => {
      const d = document.createElement('button');
      d.className = 'relic-card';
      d.innerHTML = `<div class="nm">${t(`relic.${r}.name`)}</div>${relicText(r)}`;
      const c = document.createElement('canvas');
      d.prepend(c);
      d.addEventListener('click', () => { this.send({ t: 'relic', i }); this.hideTip(); });
      box.appendChild(d);
      fitIcon(c, `relic_${r}`);
    });
  }

  // ---------- shop ----------

  setSellMode(on) {
    this.sellMode = on;
    this.sellButton?.classList.toggle('active', on);
    $('hud-inv').classList.toggle('selling', on);
    if (on) this.feed(t('shop.sellModeHint'));
  }

  toggleShop(force) {
    const el = $('shop');
    const show = force ?? el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (!show && this.sellMode) this.setSellMode(false);
    this.lastShopKey = '';
    if (show) this.renderShop();
  }

  renderShop() {
    const me = this.me;
    if (!me) return;
    for (const [tab, b] of Object.entries(this.tabButtons)) b.classList.toggle('active', tab === this.shopTab);
    $('shop-note').textContent = me.shop ? '' : t('shop.tooFar');
    const price = (it, k) => itemPrice(it, this.econ?.inf || 0, this.econ?.cons || 0, me.tb?.[k] || 0);
    const key = `${this.shopTab}|${Math.floor(me.gold)}|${me.shop}|${me.items.join()}|${this.econ?.inf}|${JSON.stringify(me.tb || 0)}`;
    if (key === this.lastShopKey) return;
    this.lastShopKey = key;
    const box = $('shop-items');
    box.innerHTML = '';
    for (const k of SHOP_ORDER[this.shopTab]) {
      const it = ITEMS[k];
      const d = document.createElement('div');
      d.className = `shop-item ${me.gold < price(it, k) ? 'poor' : ''}`;
      d.innerHTML = `<div><div class="nm">${t(`item.${k}`)}</div><div class="ds">${itemDesc(k)}</div><div class="pr">${fmt(price(it, k))} ${t('hud.goldShort')}</div></div>`;
      if (it.rise) {
        // Tomes get dearer with every copy this hero bought; say so in the tooltip.
        const n = me.tb?.[k] || 0;
        d.addEventListener('mouseenter', (e) => this.showTip(e, t(`item.${k}`), `${itemDesc(k)}<br><span class="muted small">${t('shop.rise', { p: Math.round(it.rise * 1000) / 10, n, next: fmt(price(it, k)) })}</span>`));
        d.addEventListener('mouseleave', () => this.hideTip());
      }
      const ic = document.createElement('canvas');
      d.prepend(ic);
      d.addEventListener('click', (e) => {
        const stacks = it.kind === 'tome' || it.kind === 'potion';
        const mod = e.ctrlKey || e.metaKey || e.shiftKey;
        // Touch quantity (×10 / ×100) when no modifier key is held; a potion stack holds 20.
        const touchQty = !mod && this.buyQty > 1 ? (it.kind === 'potion' ? Math.min(20, this.buyQty) : this.buyQty) : 0;
        const qty = !stacks ? 1 : touchQty || (e.ctrlKey || e.metaKey ? (it.kind === 'potion' ? 20 : 100) : e.shiftKey ? 5 * (it.kind === 'tome' ? 2 : 1) : 1);
        this.send({ t: 'buy', item: k, qty });
      });
      box.appendChild(d);
      fitIcon(ic, k);
    }
  }

  // ---------- feed & tooltips ----------

  addEvents(evs, myPid) {
    for (const e of evs) {
      // Messages with a pid (unlocks) are for that player only.
      if (e.k === 'msg' && (e.pid === undefined || e.pid === myPid)) this.feed(t(e.key, e.p));
      else if (e.k === 'err' && e.pid === myPid) this.feed(t(e.key, e.p), 'err');
      else if (e.k === 'chat') {
        if (e.from !== myPid && isMuted(e.name)) continue;
        const html = `<b style="color:${PLAYER_COLORS[e.slot]}">${escapeHtml(e.name)}:</b> ${escapeHtml(e.text)}`;
        this.feed(html, 'chat', true);
        this.chatLog.push({ html, name: String(e.name), text: String(e.text), mine: e.from === myPid });
        if (this.chatLog.length > 60) this.chatLog.shift();
        if (!$('chat').classList.contains('hidden')) this.renderChatLog();
      }
    }
  }

  // Chat history, shown above the input while the chat is open.
  // Every line someone else wrote has a ⚑ to report it (shared Puddlehold helper, Digital Services Act).
  renderChatLog() {
    const box = $('chat-log');
    this.chatLog = this.chatLog.filter((l) => l.mine || (!l.reported && !isMuted(l.name)));
    box.innerHTML = this.chatLog.length
      ? this.chatLog.map((l, i) => `<div>${l.html}${l.mine ? '' : flagHtml(`data-report="${i}"`, currentLang())}</div>`).join('')
      : `<div class="muted">${escapeHtml(t('hud.chatEmpty'))}</div>`;
    box.scrollTop = box.scrollHeight;
    // The chat box outlives a match, the HUD does not: the handlers are set (not added) so
    // they always talk to this match's chat log, never to the first one of the page.
    // mousedown keeps the focus in the chat field, which closes the chat on blur.
    box.onmousedown = (ev) => { if (ev.target.closest('.phr-flag')) ev.preventDefault(); };
    box.onclick = (ev) => {
      const b = ev.target.closest('.phr-flag');
      const l = b && this.chatLog[+b.dataset.report];
      if (!l) return;
      reportLine({ api: loadApi(), lang: currentLang(), game: 'siege', name: l.name, text: l.text }).then((a) => {
        if (!a) return;
        l.reported = true;
        if (!$('chat').classList.contains('hidden')) this.renderChatLog();
      });
    };
  }

  feed(text, cls = '', html = false) {
    const box = $('feed');
    const d = document.createElement('div');
    if (cls) d.className = cls;
    if (html) d.innerHTML = text;
    else d.textContent = text;
    box.appendChild(d);
    // Too many lines: drop the oldest system line first, chat lines stay their full time.
    while (box.children.length > 7) (box.querySelector(':scope > div:not(.chat)') || box.firstChild).remove();
    // Chat stays fully visible for 10 s, then fades out over one second.
    // System lines stay their reading time (hud/README.md), at least 9 s; the fade scales along.
    const sec = cls === 'chat' ? 11 : readSeconds(d.textContent, 9);
    if (sec !== 11 && sec !== 9) d.style.animationDuration = `${sec}s`;
    setTimeout(() => d.remove(), sec * 1000);
  }

  showAbilityTip(i, e) {
    if (!this.heroType) return;
    const a = HEROES[this.heroType].abilities[i];
    const ab = ABILITIES[a];
    // Effective values: relics change mana cost, cooldown reduction shortens the cooldown.
    const mana = this.me?.mc?.[i] ?? ab.mana;
    const cd = Math.round(ab.cd * (1 - (this.me?.cdr || 0)) * 10) / 10;
    const meta = ab.passive ? t('ab.passive') : `${t('ab.mana')}: ${mana} · ${t('ab.cd')}: ${cd}s`;
    const ult = ab.ult ? ` · ${t('ab.ult')}` : '';
    this.showTip(e, `${t(`ability.${a}.name`)} (${AB_KEYS[i]})`, `${t(`ability.${a}.desc`)}<br><span class="muted small">${meta}${ult}</span>`);
  }

  // Highlights the ability waiting for a map click.
  setArmed(slot) {
    this.abSlots.forEach((d, i) => d.classList.toggle('armed', i === slot));
    if (slot >= 0) this.feed(t('msg.pickTarget'));
  }

  showTip(e, title, body) {
    const tip = $('tooltip');
    tip.innerHTML = `<h4>${title}</h4>${body}`;
    tip.classList.remove('hidden');
    // Rects are screen pixels; left/top inside the zoomed HUD are in its own CSS pixels.
    const z = hudZoom();
    const r = e.currentTarget.getBoundingClientRect();
    const w = tip.getBoundingClientRect().width;
    tip.style.left = `${Math.min(innerWidth - w - 8, r.left) / z}px`;
    tip.style.top = `${(r.top - tip.getBoundingClientRect().height - 8) / z}px`;
  }

  hideTip() {
    $('tooltip').classList.add('hidden');
  }

  // The quest log ends above the bottom bar, whatever its height in the current style and size.
  fitQuests() {
    const el = $('questlog');
    if (el.classList.contains('hidden')) return;
    const top = el.getBoundingClientRect().top;
    // Never reach into the bottom bar (its buttons must stay tappable); scroll inside instead.
    // The corner minimap only limits it on desktop; on a phone it is a small tab above the bar.
    const mini = matchMedia('(max-width: 760px), (max-height: 520px)').matches || !$('mini-corner').offsetWidth ? Infinity : $('mini-corner').getBoundingClientRect().top;
    const bottom = Math.min($('bottom').getBoundingClientRect().top, mini);
    el.style.maxHeight = `${Math.max(48, (bottom - top - 6) / hudZoom())}px`;
  }

  toggleQuests(force) {
    const el = $('questlog');
    const open = force ?? el.classList.contains('hidden');
    el.classList.toggle('hidden', !open);
    if (open) this.fitQuests();
    if (open) $('btn-quest').classList.remove('news');
    else try { localStorage.setItem('fs.questSeen', '1'); } catch { /* ignore */ }
  }

  // Rebuilt only when something in it changed; a finished or newly opened quest makes the
  // button glow while the log is closed.
  renderQuests(snap) {
    this.lastSnap = snap;
    const list = questList(snap);
    const key = questKey(list);
    if (this.questKey && key !== this.questKey && $('questlog').classList.contains('hidden')) $('btn-quest').classList.add('news');
    this.questKey = key;
    // Compact: only the current quest shows its text, other open quests are one line each (text
    // on hover), finished ones fold into a count and only the next locked main quest is listed.
    const mark = { done: '✔', active: '◆', todo: '○' };
    const row = (q) => {
      const prog = q.p && q.p.of ? `<em>${q.p.n}/${q.p.of}</em>` : '';
      const tip = q.state !== 'done' && !q.now ? ` title="${escapeHtml(t(`quest.${q.id}.d`, q.p))}"` : '';
      return `<div class="q ${q.state}${q.now ? ' now' : ''}"${q.now ? ` title="${escapeHtml(t(`quest.${q.id}.d`, q.p))}"` : tip}><span class="mk">${mark[q.state]}</span>`
        + `<span class="tt"${q.now ? ` data-now="${t('quest.now')}"` : ''}>${t(`quest.${q.id}.t`, q.p)}${prog}</span>`
        + (q.now ? `<span class="ds">${t(`quest.${q.id}.d`, q.p)}</span>` : '') + '</div>';
    };
    const done = (qs) => {
      const n = qs.filter((q) => q.state === 'done').length;
      return n ? `<div class="q done q-count"><span class="mk">✔</span><span class="tt">${t('quest.doneCount', { n })}</span></div>` : '';
    };
    const mainOpen = list.main.filter((q) => q.state === 'active');
    const nextTodo = list.main.find((q) => q.state === 'todo');
    const sideOpen = list.side.filter((q) => q.state === 'active');
    const html = `<div class="q-head"><h3>${t('quest.title')}</h3><button class="btn tiny" id="quest-fold" title="${t('quest.fold')}">${this.questFold ? '▸' : '▾'}</button><button class="btn tiny" id="quest-close">×</button></div>`
      + `<h4>${t('quest.main')}</h4>${mainOpen.map(row).join('')}${nextTodo ? row(nextTodo) : ''}${done(list.main)}`
      + `<div class="q-side"><h4>${t('quest.side')}</h4>${sideOpen.map(row).join('')}${done(list.side)}</div>`;
    if (html === this.questHtml) return;
    this.questHtml = html;
    $('questlog').innerHTML = html;
    $('quest-close').onclick = () => this.toggleQuests(false);
    $('quest-fold').onclick = () => this.foldQuests(!this.questFold);
    this.fitQuests();
  }

  // Folded: only the main quests and the current quest's short title, no hint text or side quests.
  foldQuests(fold) {
    this.questFold = fold;
    $('questlog').classList.toggle('fold', fold);
    try { localStorage.setItem('fs.questFold', fold ? '1' : '0'); } catch { /* ignore */ }
    this.questHtml = '';
    if (this.lastSnap) this.renderQuests(this.lastSnap);
    this.fitQuests();
  }

  toggleHelp(force) {
    const el = $('help');
    el.classList.toggle('hidden', !(force ?? el.classList.contains('hidden')));
  }

  // Shortcut overview in the Lords layout: sections in two columns, every key as a gold cap,
  // sized to fit 1280x720 without scrolling.
  renderHelp() {
    const SECTIONS = {
      hero: ['move', 'attack', 'q', 'w', 'e', 'r', 'cast', 'potion', 'stop'],
      shop: ['shop', 'buy', 'tp', 'relic'],
      misc: ['camera', 'zoom', 'chat', 'sound', 'quest', 'help', 'pause'],
    };
    // "A / B" are alternatives, "Shift+Click" is a combination; anything else is one cap.
    const caps = (k) => k.split(' / ').map((alt) => alt.split(/(?<=\S)\+(?=\S)/).map((c) => `<kbd>${c}</kbd>`).join('<i>+</i>')).join('<i>/</i>');
    const sec = (id) => `<section class="sc-sec"><h4>${t(`help.sec.${id}`)}</h4><ul>${SECTIONS[id].map((r) => `<li><span class="sc-keys">${caps(t(`help.${r}.k`))}</span><span class="sc-desc">${t(`help.${r}.d`)}</span></li>`).join('')}</ul></section>`;
    // Touch screens get the gestures instead of keys and mouse buttons.
    const touch = !!window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(pointer: fine)').matches;
    const TOUCH = ['tap', 'ability', 'potion', 'shop', 'zoom', 'camera', 'tp', 'menu'];
    const body = touch
      ? `<section class="sc-sec"><ul>${TOUCH.map((r) => `<li><span class="sc-keys"><kbd>${t(`help.touch.${r}.k`)}</kbd></span><span class="sc-desc">${t(`help.touch.${r}.d`)}</span></li>`).join('')}</ul></section>`
      : `<div class="sc-grid"><div class="sc-col">${sec('hero')}</div><div class="sc-col">${sec('shop')}${sec('misc')}</div></div>`;
    $('help').innerHTML = `<button class="btn tiny help-x" id="help-x" aria-label="${escapeHtml(t('help.close'))}">×</button><h3>${t('help.title')}</h3>${body}<p class="sc-goal">${t('help.goal')}</p><button class="btn" id="help-close">OK</button>`;
    $('help-close').onclick = $('help-x').onclick = () => this.toggleHelp(false);
  }

  // ---------- minimap ----------

  drawMinimap(state, cam) {
    const ctx = this.miniCtx;
    const w = this.mini.width, h = this.mini.height;
    // Symbol sizes follow the canvas so a larger minimap keeps the proportions.
    const u = w / 250;
    const INK = '#120c06';
    ctx.drawImage(this.miniBase, 0, 0);
    const heroes = [];
    const units = [];
    const me = state.myHero?.();
    // Buildings first, units on top, heroes last: the most important symbols are never hidden.
    for (const e of state.ents.values()) {
      if (e.flags & FLAG.BANISH) continue;
      const p = miniPos(e.x, e.y, w, h);
      const dead = e.flags & FLAG.DEAD;
      if (e.type === 'castle' || e.type === 'barracks') {
        const castle = e.type === 'castle';
        const s = (castle ? 7.5 : 4.6) * u;
        if (dead) {
          // Rubble: a dim square with a cross, so a fallen barracks still shows where it stood.
          ctx.fillStyle = 'rgba(40,36,32,.75)';
          ctx.fillRect(p.x - s * 0.8, p.y - s * 0.8, s * 1.6, s * 1.6);
          ctx.beginPath(); ctx.moveTo(p.x - s * 0.6, p.y - s * 0.6); ctx.lineTo(p.x + s * 0.6, p.y + s * 0.6);
          ctx.moveTo(p.x + s * 0.6, p.y - s * 0.6); ctx.lineTo(p.x - s * 0.6, p.y + s * 0.6);
          ctx.lineWidth = 1.6 * u; ctx.strokeStyle = '#8a8070'; ctx.stroke();
          continue;
        }
        ctx.beginPath();
        if (castle) {
          // Castle: body with three merlons on top.
          const m = s / 2.5;
          ctx.moveTo(p.x - s, p.y + s);
          ctx.lineTo(p.x - s, p.y - s);
          for (let i = 0; i < 5; i++) {
            const x0 = p.x - s + i * m;
            ctx.lineTo(x0, i % 2 ? p.y - s * 0.55 : p.y - s);
            ctx.lineTo(x0 + m, i % 2 ? p.y - s * 0.55 : p.y - s);
          }
          ctx.lineTo(p.x + s, p.y + s);
          ctx.closePath();
        } else ctx.rect(p.x - s, p.y - s, 2 * s, 2 * s);
        ctx.fillStyle = castle ? MINI_TEAM.own : MINI_TEAM.enemy;
        ctx.fill();
        ctx.lineWidth = 2.4 * u;
        ctx.strokeStyle = INK;
        ctx.stroke();
        continue;
      }
      if (e.team === 0) { heroes.push([p, PLAYER_COLORS[e.slot] || '#fff', e.id === me?.id, dead]); continue; }
      if (!dead) units.push([p, e]);
    }
    for (const [p, e] of units) {
      const boss = e.flags & FLAG.BOSS;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (boss ? 5 : 1.9) * u, 0, Math.PI * 2);
      ctx.fillStyle = boss ? '#d070ff' : CREEPS[e.type]?.neutral ? MINI_TEAM.neutral : MINI_TEAM.enemy;
      ctx.fill();
      ctx.lineWidth = 0.9 * u;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    // Own hero last, so it is never covered by an ally; a white ring marks it.
    heroes.sort((a, b) => a[2] - b[2]);
    for (const [p, color, me, dead] of heroes) {
      ctx.globalAlpha = dead ? 0.45 : 1;
      const r = (me ? 6.2 : 5.4) * u;
      if (me) {
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 2.6 * u, 0, Math.PI * 2);
        ctx.lineWidth = 1.4 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 3.4 * u; ctx.strokeStyle = INK; ctx.stroke();
      ctx.lineWidth = 1.9 * u; ctx.strokeStyle = MINI_TEAM.own; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // The view outline follows the zone under the screen centre, clipped to that zone's area.
    const mid = cam.toWorld(cam.w / 2, cam.h / 2);
    const zone = miniZone(mid.x, mid.y);
    const corners = [cam.toWorld(0, 0), cam.toWorld(cam.w, 0), cam.toWorld(cam.w, cam.h), cam.toWorld(0, cam.h)].map((q) => miniPos(q.x, q.y, w, h, zone));
    ctx.save();
    ctx.beginPath();
    const a = miniPos(0, 0, w, h, -1);
    if (zone < 0) { const e = miniPos(130, 130, w, h, -1); ctx.rect(a.x, a.y, e.x, e.y); } else ctx.rect(miniPos(131.5, 0, w, h, -1).x, 0, w, h);
    ctx.clip();
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 2.2 * u;
    ctx.stroke();
    ctx.strokeStyle = '#f4e8cc';
    ctx.lineWidth = 1 * u;
    ctx.stroke();
    ctx.restore();
  }

  // ---------- end ----------

  showEnd(res, snap) {
    if (this.ended) return;
    this.ended = true;
    $('end').classList.remove('hidden');
    $('end-title').textContent = t(`end.${res}`);
    $('end-text').textContent = t(`end.${res}Text`);
    const rows = (snap?.h || []).map((h) => `<tr><td style="color:${PLAYER_COLORS[h.s]}">${escapeHtml(h.n)}</td><td>${t(`hero.${h.ty}.name`)}</td><td>${h.l}</td><td>${fmt(h.k)}</td></tr>`).join('');
    $('end-stats').innerHTML = `<p>${t('end.summary', { w: snap?.w ?? 0, k: fmt(snap?.tk ?? 0) })}</p><table><tr><th>${t('end.player')}</th><th>${t('end.hero')}</th><th>${t('hud.lvl')}</th><th>${t('hud.kills')}</th></tr>${rows}</table>`;
    $('end-record').classList.add('hidden');
    $('end-top').classList.add('hidden');
  }

  // Arcade high score: the match beat the list, so offer a nickname field once. submit(nick)
  // resolves { rank, top } or { error }.
  showRecord(d, submit) {
    const box = $('end-record'), inp = $('inp-nick'), hint = $('end-record-hint'), form = $('end-record-form');
    $('end-record-title').textContent = t('end.record', { r: d.rank });
    hint.textContent = t('end.nickHint');
    hint.classList.remove('err');
    inp.value = '';
    form.classList.remove('hidden');
    box.classList.remove('hidden');
    // The game reads keys on the document; keep typing out of it.
    inp.onkeydown = inp.onkeyup = (e) => e.stopPropagation();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const nick = inp.value.trim();
      if (nick.length < 3) return;
      $('btn-nick').disabled = true;
      const r = await submit(nick);
      $('btn-nick').disabled = false;
      if (r?.error) {
        hint.textContent = t(r.error === 'nick' ? 'end.nickBad' : r.error === 'expired' ? 'end.nickExpired' : 'end.nickNetwork');
        hint.classList.add('err');
        if (r.error === 'expired') form.classList.add('hidden');
        return;
      }
      box.classList.add('hidden');
      this.showTop(r.top, r.rank);
    };
    inp.focus();
  }

  showTop(top, rank) {
    const rows = (top || []).map((e, i) => `<tr${i + 1 === rank ? ' class="me"' : ''}><td>${i + 1}.</td><td>${escapeHtml(e.nick)}</td><td>${fmt(Number(e.score) || 0)}</td><td>${t('end.wave')} ${fmt(Number(e.wave) || 0)}</td><td>${t(e.result === 'win' ? 'end.win' : 'end.loss')}</td></tr>`).join('');
    $('end-top').innerHTML = `<h3>${t('end.top')}</h3><table>${rows}</table>`;
    $('end-top').classList.remove('hidden');
  }
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// HUD frames from the sheet, applied as 9-slice border images over the CSS-drawn ones.
// Manifest entries carry `slice` (inset in asset px, "y x" for two values) and `ss` (asset
// px per CSS px). `fill` frames replace the element's background; edge frames keep it.
// Bust portrait: painted backdrop, the hero sprite cropped to head and torso, vignette.
const bboxCache = new WeakMap();
function opaqueBox(img) {
  let b = bboxCache.get(img);
  if (b) return b;
  const d = toCanvas(img).getContext('2d').getImageData(0, 0, img.width, img.height).data;
  let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (d[(y * img.width + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  // Centre on the head: mean x of opaque pixels in the top quarter of the figure.
  let sx = 0, n = 0;
  const yh = y0 + (y1 - y0) * 0.25;
  for (let y = y0; y <= yh; y++) {
    for (let x = x0; x <= x1; x++) {
      if (d[(y * img.width + x) * 4 + 3] > 40) { sx += x; n++; }
    }
  }
  b = { x0, y0, x1, y1, hx: n ? sx / n : (x0 + x1) / 2 };
  bboxCache.set(img, b);
  return b;
}

export function drawPortrait(cv, img, photo, css) {
  // A pixel-art portrait gets a backing store of its shown size in device pixels (css, or the
  // canvas's content box), so the art lands on an integer multiple of its pixels (2x at 100 %,
  // 3x at 150 %) and the browser does not rescale it. Not laid out yet, it keeps its size.
  if (photo && photo.ss) {
    const w = css || cv.clientWidth, h = css || cv.clientHeight, dpr = window.devicePixelRatio || 1;
    if (w && h && (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr))) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
  }
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  if (photo) {
    // Painted medallion over dark leather; its own metal rim is the frame.
    ctx.fillStyle = '#2a1a10';
    ctx.fillRect(0, 0, W, H);
    const v = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.72);
    v.addColorStop(0, 'rgba(90,60,30,.5)');
    v.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    // A pixel-art portrait (sheet `ss`) fills the frame at an integer multiple of its
    // pixels, so the dots stay even; the painted medallions and a smooth style's own
    // portraits keep their soft scaling.
    if (photo.ss && !photo.smooth && !(STYLE.smooth && photo.set === STYLE.sheets)) {
      // A sheet a pixel or two taller than the square (130 for 128) still fills it: the
      // scale comes from the width and the overhang is clipped by the canvas.
      const k = Math.max(1, Math.floor(W / photo.width * photo.ss)) / photo.ss;
      const w = Math.round(photo.width * k), h = Math.round(photo.height * k);
      ctx.imageSmoothingEnabled = false;
      blit(ctx, photo, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h);
      return;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const pad = photo.smooth ? 0 : W * 0.02;
    blit(ctx, photo, pad, pad, W - pad * 2, H - pad * 2);
    return;
  }
  // No painted portrait: the bust is cut from the hero's own sheet figure, on the same leather
  // (no backdrop drawn by code); without the figure the frame stays plain.
  ctx.fillStyle = '#2a1a10';
  ctx.fillRect(0, 0, W, H);
  if (!img) return;
  // Bust: head and shoulders fill the frame, feet cropped away.
  const b = opaqueBox(img);
  const bh = b.y1 - b.y0 + 1;
  const sc = (H * 0.95) / (bh * 0.58);
  const cx = b.hx;
  ctx.imageSmoothingEnabled = false;
  blit(ctx, img, W / 2 - cx * sc, H * 0.08 - b.y0 * sc, img.width * sc, img.height * sc);
  const v = ctx.createRadialGradient(W / 2, H * 0.42, W * 0.25, W / 2, H / 2, W * 0.72);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(10,6,2,.7)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}
