// DOM HUD: top bar, hero panel, shop, lobby, scoreboard, feed, minimap, tooltips and end screen.
import { HEROES, ABILITIES, ITEMS, SHOP_ORDER, PLAYER_COLORS, TEAM_COLORS, pickableHeroes } from '../../shared/data.js';
import { FLAG, INV_SLOTS, AB_SLOTS, BOT_DIFF, ULT_LEVELS } from '../../shared/game.js';
import { t, currentLang } from '../i18n.js';
import { readSeconds } from '../../vendor/puddlehold-hud/menu.js';
import { flagHtml, isMuted, reportLine } from '../../vendor/puddlehold-lobby/report.js';
import { loadApi } from '../chronik.js';
import { iconInto } from './icons.js';
import { keycap } from './keycap.js';
import { buildMinimap, miniPos, miniToWorld, MINI_TEAM } from '../render/world.js';
import { getSprite } from '../render/sprites.js';
import { asset, onAssets, onAssetsUpdate, wantAssets, PRIORITY } from '../render/assets.js';
import { blit, toCanvas } from '../render/draw.js';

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

const STAT_KEYS = ['str', 'agi', 'int', 'dmg', 'armor', 'hp', 'hpRegen', 'mpRegen', 'speed', 'atkSpeed', 'lifesteal', 'cdr', 'spellAmp', 'range', 'heal', 'mana', 'stack'];
const AB_KEYS = ['Q', 'W', 'E', 'R'];
const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function itemDesc(key) {
  const it = ITEMS[key];
  const parts = [];
  if (it.kind === 'ward' || it.kind === 'tp' || it.drop) parts.push(t(`itemd.${key}`));
  for (const k of STAT_KEYS) {
    if (!it[k]) continue;
    const v = ['lifesteal', 'atkSpeed', 'cdr', 'spellAmp', 'range', 'heal', 'mana'].includes(k) ? `${Math.round(it[k] * 100)}%` : it[k];
    parts.push(t(`stat.${k}`, { v }));
  }
  if (it.chain) parts.push(t('stat.chain', { c: Math.round(it.chain.chance * 100), d: it.chain.dmg, j: it.chain.jumps }));
  if (it.market) parts.push(t('shop.marketOnly'));
  return parts.join(', ');
}

// Learning rule of the sim, on the snapshot's hero detail.
function learnable(me, slot) {
  if (!me || !(me.sp > 0)) return false;
  const r = me.rk[slot];
  if (slot === 3) return r < 3 && me.lvl >= ULT_LEVELS[r];
  return r < 4 && me.lvl >= r * 2 + 1;
}

export class Hud {
  constructor({ send, onCameraJump, onAbilityClick, onCenter, onAttackMove }) {
    this.send = send;
    this.onCenter = onCenter || (() => {});
    this.onAttackMove = onAttackMove || (() => {});
    // Last pointer was a finger: a first tap shows what a card or item does, the second acts.
    this.touchUi = false;
    this.tipKey = '';
    // Sell mode of the shop: a click or tap on an inventory slot sells it.
    this.selling = false;
    this.chatLog = [];
    this.onAbilityClick = onAbilityClick || (() => {});
    this.onCameraJump = onCameraJump;
    this.lastShopKey = '';
    this.mini = $('minimap');
    this.miniCtx = this.mini.getContext('2d');
    this.miniBase = buildMinimap(this.mini.width, this.mini.height);
    this.heroType = null;
    this.ended = false;
    this.scoreOpen = false;
    this.ac = new AbortController();
    this.build();
    onAssets(() => { this.heroType = null; });
    onAssetsUpdate(() => { this.heroType = null; });
    // Portraits and icons follow their shown size: another layout or zoom draws them anew.
    window.addEventListener('resize', () => {
      this.heroType = null;
      this.lastShopKey = '';
      for (const el of this.invSlots) el.dataset.key = '';
      for (const el of document.querySelectorAll('.tb-hero')) delete el.dataset.drawn;
    }, { signal: this.ac.signal });
  }

  build() {
    const ab = $('hud-abilities');
    ab.innerHTML = '';
    this.abSlots = Array.from({ length: AB_SLOTS }, (_, i) => {
      const d = document.createElement('div');
      d.className = `slot ${i === 3 ? 'ult' : ''}`;
      d.innerHTML = '<div class="cd hidden"></div><div class="pips"></div><button class="learn hidden" title="">+</button>';
      d.prepend(keycap(AB_KEYS[i]));
      d.addEventListener('click', (e) => {
        if (e.target.classList.contains('learn')) { this.send({ t: 'learn', slot: i }); return; }
        // A finger cannot hit the small plus: on touch a tap on an ability not learned yet learns it.
        if (this.touchUi && d.classList.contains('unlearned') && d.classList.contains('can-learn')) { this.send({ t: 'learn', slot: i }); return; }
        // On touch there is no hover: the tap that picks the ability also shows its text.
        if (this.touchUi) this.showAbilityTip(i, { currentTarget: d });
        this.onAbilityClick(i);
      });
      d.addEventListener('mouseenter', (e) => this.showAbilityTip(i, e));
      d.addEventListener('mouseleave', () => this.hideTip());
      d.querySelector('.learn').title = t('hud.learn', { k: AB_KEYS[i] });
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
      d.addEventListener('click', () => {
        const key = this.me?.items[i];
        if (!key) return;
        if (this.selling) { this.sellSlot(i); return; }
        // Gear has nothing to use: a tap shows what it does.
        if (ITEMS[key]?.kind === 'item') { if (this.touchUi) this.toggleTip(`inv${i}`, d, key); return; }
        this.send({ t: 'use', slot: i });
      });
      // Right click is also the move order, so it only sells while the shop is open.
      d.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this.me?.items[i]) return;
        if ($('shop').classList.contains('hidden')) { this.feed(t('shop.sellWhere'), 'err'); return; }
        this.sellSlot(i);
      });
      d.addEventListener('mouseenter', (e) => {
        const key = this.me?.items[i];
        const k = ITEMS[key]?.kind;
        const hint = k && k !== 'item' ? `${t('shop.useHint', { n: i + 1 })}<br>${t('shop.sellHint')}` : t('shop.sellHint');
        if (key) this.showTip(e, t(`item.${key}`), `${itemDesc(key)}<br><span class="muted small">${hint}</span>`);
      });
      d.addEventListener('mouseleave', () => this.hideTip());
      inv.appendChild(d);
      return d;
    });
    $('hud-tps').innerHTML = '';
    $('btn-shop').onclick = () => this.toggleShop();
    $('btn-shop').title = t('hud.shop');
    $('shop-close').onclick = () => this.toggleShop(false);
    $('shop-sell').onclick = () => this.setSelling(!this.selling);
    $('btn-center').onclick = () => this.onCenter();
    $('btn-stop').onclick = () => this.send({ t: 'stop' });
    $('btn-amove').onclick = () => this.onAttackMove();
    // A tap on the own portrait brings the camera back to the hero.
    $('portrait').onclick = () => this.onCenter();
    document.addEventListener('pointerdown', (e) => {
      this.touchUi = e.pointerType !== 'mouse';
      // A tap elsewhere closes a tooltip that a tap opened.
      if (this.touchUi && this.tipKey && !e.target.closest?.('.shop-item, #hud-inv .slot')) this.hideTip();
    }, { signal: this.ac.signal, capture: true });
    $('btn-help').onclick = () => this.toggleHelp();
    $('btn-score').onclick = () => this.showScore(!this.scoreOpen);
    this.mini.addEventListener('mousedown', (e) => this.miniClick(e), { signal: this.ac.signal });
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
  }

  hide() {
    $('hud').classList.add('hidden');
    $('lobby').classList.add('hidden');
    $('scoreboard').classList.add('hidden');
    this.ac.abort();
  }

  miniClick(e) {
    const r = this.mini.getBoundingClientRect();
    const p = miniToWorld((e.clientX - r.left) * (this.mini.width / r.width), (e.clientY - r.top) * (this.mini.height / r.height), this.mini.width, this.mini.height);
    this.onCameraJump(p.x, p.y);
  }

  // Top bar: both teams' heroes as portraits with level, ally health and respawn timers.
  renderTeams(snap) {
    for (const tm of [0, 1]) {
      const box = $(`tb-team${tm}`);
      const hs = snap.h.filter((h) => h.tm === tm).sort((a, b) => a.s - b.s);
      const sig = hs.map((h) => `${h.s}:${h.ty}`).join(',');
      if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.innerHTML = '';
        for (const h of hs) {
          const cell = document.createElement('div');
          cell.className = 'tb-hero';
          cell.style.setProperty('--pc', PLAYER_COLORS[h.s] || '#888');
          cell.innerHTML = '<canvas width="44" height="44"></canvas><i class="lv"></i><i class="rs"></i><span class="hpb"><span></span></span>';
          box.appendChild(cell);
        }
      }
      hs.forEach((h, i) => {
        const cell = box.children[i];
        if (!cell) return;
        const cv = cell.firstChild;
        const photo = asset(`portrait_${h.ty}`);
        if (cell.dataset.drawn !== (photo ? 'photo' : 'sprite')) {
          cell.dataset.drawn = photo ? 'photo' : 'sprite';
          drawPortrait(cv, getSprite(h.ty, PLAYER_COLORS[h.s]), photo);
        }
        cell.title = `${this.heroName(h)} · ${t('hud.lvl')} ${h.l}`;
        cell.classList.toggle('dead', !!h.dead);
        cell.classList.toggle('me', h.s === snap.me?.slot);
        cell.querySelector('.lv').textContent = h.l;
        cell.querySelector('.rs').textContent = h.dead ? h.r : '';
        const hpb = cell.querySelector('.hpb');
        hpb.style.visibility = !h.dead && h.hp >= 0 ? 'visible' : 'hidden';
        hpb.firstChild.style.width = `${Math.max(0, h.hp)}%`;
      });
    }
  }

  heroName(h) {
    return h.n || t(`hero.${h.ty}.name`);
  }

  // ---------- per snapshot ----------

  update(snap) {
    this.snap = snap;
    const me = snap.me;
    this.me = me;
    $('hud-sc0').textContent = snap.sc[0];
    $('hud-sc1').textContent = snap.sc[1];
    $('hud-time').textContent = clock(snap.tm);
    const myTeam = snap.tm0;
    const buff = snap.hb?.[myTeam] || 0;
    $('hud-buff-box').classList.toggle('hidden', !buff);
    $('hud-buff').textContent = `×${buff}`;

    // Boss bar: the troll or chicken while it is in sight and hurt.
    const boss = snap.b.find((b) => b.hp < b.mhp) || null;
    $('bossbar').classList.toggle('hidden', !boss);
    if (boss) {
      $('boss-name').textContent = t(`creep.${boss.ty}`);
      $('boss-fill').style.width = `${(100 * boss.hp) / boss.mhp}%`;
      $('boss-txt').textContent = `${fmt(boss.hp)} / ${fmt(boss.mhp)}`;
    }

    this.renderTeams(snap);
    // Allies on the right, with level, health and respawn timers.
    $('players').innerHTML = snap.h.filter((h) => h.tm === myTeam).map((h) => `<div class="pl t${h.tm} ${h.dead ? 'dead' : ''}"><span class="sw" style="background:${PLAYER_COLORS[h.s]}"></span>${escapeHtml(this.heroName(h))}${h.b ? ` · ${t('lobby.bot')}` : ''} · ${t('hud.lvl')} ${h.l}${h.dead ? ` · ☠ ${h.r}s` : h.hp >= 0 ? ` · ${h.hp}%` : ''}</div>`).join('');

    this.renderLobby(snap);
    if (this.scoreOpen) this.renderScore(snap);

    if (!me) return;
    if (this.heroType !== me.ty) {
      this.heroType = me.ty;
      wantAssets(me.ty, PRIORITY.OWN);
      const slot = me.slot ?? 0;
      const bust = getSprite(me.ty, PLAYER_COLORS[slot]);
      drawPortrait($('portrait'), bust, asset(`portrait_${me.ty}`));
      HEROES[me.ty].abilities.forEach((a, i) => {
        iconInto(this.abSlots[i], a);
        this.abSlots[i].classList.toggle('passive', !!ABILITIES[a].passive);
      });
    }
    $('hud-kda').textContent = `${me.kills}/${me.deaths}/${me.assists}`;
    $('hud-lhdn').textContent = `${me.lh}/${me.dn}`;
    $('hud-lvl').textContent = me.lvl;
    $('hud-name').textContent = t(`hero.${me.ty}.name`);
    $('hud-hp').style.width = `${(100 * me.hp) / me.mhp}%`;
    $('hud-hp-txt').textContent = `${fmt(me.hp)} / ${fmt(me.mhp)}`;
    $('hud-mp').style.width = `${(100 * me.mp) / me.mmp}%`;
    $('hud-mp-txt').textContent = `${fmt(me.mp)} / ${fmt(me.mmp)}`;
    $('hud-xp').style.width = me.xpn ? `${(100 * me.xp) / me.xpn}%` : '100%';
    $('hud-stats').innerHTML = [
      `<span class="str"><i>${t('attr.str')}</i><b>${fmt(me.str)}</b></span>`,
      `<span class="agi"><i>${t('attr.agi')}</i><b>${fmt(me.agi)}</b></span>`,
      `<span class="int"><i>${t('attr.int')}</i><b>${fmt(me.int)}</b></span>`,
      `<span><i>${t('hud.dmg')}</i><b>${fmt(me.dmg)}</b></span>`,
      `<span><i>${t('hud.armor')}</i><b>${fmt(me.arm)}</b></span>`,
      `<span><i>${t('hud.as')}</i><b>${me.as}</b></span>`,
    ].join('');
    HEROES[me.ty].abilities.forEach((a, i) => {
      const slot = this.abSlots[i];
      const cd = slot.querySelector('.cd');
      const ab = ABILITIES[a];
      cd.classList.toggle('hidden', !(me.cd[i] > 0));
      cd.textContent = me.cd[i] > 0 ? Math.ceil(me.cd[i]) : '';
      slot.classList.toggle('nomana', !ab.passive && me.mp < (me.mc?.[i] ?? ab.mana));
      slot.classList.toggle('unlearned', !me.rk[i]);
      slot.querySelector('.learn').classList.toggle('hidden', !learnable(me, i));
      const max = i === 3 ? 3 : 4;
      const pips = Array.from({ length: max }, (_, k) => `<i class="${k < me.rk[i] ? 'on' : ''}"></i>`).join('');
      const pe = slot.querySelector('.pips');
      if (pe.innerHTML !== pips) pe.innerHTML = pips;
      slot.classList.toggle('can-learn', learnable(me, i));
    });
    this.updateSkillPoints(me);
    me.items.forEach((key, i) => {
      const el = this.invSlots[i];
      if (!el) return;
      if (key) { if (el.dataset.key !== key) { iconInto(el, key); el.dataset.key = key; } }
      else { el.querySelector(':scope > canvas')?.remove(); el.dataset.key = ''; }
      el.classList.toggle('empty', !key);
      const ch = el.querySelector('.charges');
      const n = ITEMS[key] && ITEMS[key].kind !== 'item' ? me.ch?.[i] || 0 : 0;
      ch.classList.toggle('hidden', !n);
      ch.textContent = n || '';
    });
    $('hud-gold').textContent = fmt(me.gold);
    // Camp blessing, flask effects and cover side by side, each with its own time.
    const bl = $('hud-bless');
    const chips = [];
    if (me.bl) chips.push(`<span class="bl-chip" data-k="${me.bl[0]}">${t(`bless.${me.bl[0]}.name`)} ${me.bl[1]} s</span>`);
    if (me.rh) chips.push(`<span class="bl-chip" data-k="haste">${t('rune.haste')} ${me.rh} s</span>`);
    if (me.rd) chips.push(`<span class="bl-chip" data-k="double">${t('rune.double')} ${me.rd} s</span>`);
    if (me.hd) chips.push(`<span class="bl-chip" data-k="hidden">${t('hud.hidden')} ${me.hd} s</span>`);
    bl.classList.toggle('hidden', !chips.length);
    const html = chips.join('');
    if (bl.innerHTML !== html) bl.innerHTML = html;
    const resp = $('respawn');
    resp.classList.toggle('hidden', !me.dead || snap.ph !== 'play');
    if (me.dead) resp.textContent = t('hud.respawn', { s: me.resp });
    if (!$('shop').classList.contains('hidden')) this.renderShop();
  }

  // ---------- lobby ----------

  // Before the start: Mumpitz left, chat in the middle, Morast right, every hero below to pick
  // from, then team switch and (host) bots and start. The frame is built once so the chat input
  // keeps its focus and text while seats change; only the parts below are redrawn.
  renderLobby(snap) {
    const el = $('lobby');
    const open = snap.ph === 'lobby';
    el.classList.toggle('hidden', !open);
    if (!open) return;
    const frame = [t('lobby.title'), t('lobby.pick'), t('lobby.chatHint')].join('|');
    if (el.dataset.frame !== frame) {
      el.dataset.frame = frame;
      this.lobbyKey = '';
      el.innerHTML = `<h3>${t('lobby.title')}</h3>`
        + '<div class="lobby-top"><div class="lobby-team t0" id="lobby-t0"></div>'
        + `<div class="lobby-chat"><div class="lobby-chat-log" id="lobby-chat-log"></div><form id="lobby-chat-form" autocomplete="off"><input id="lobby-chat-input" maxlength="140" placeholder="${escapeHtml(t('lobby.chatHint'))}"><button class="btn tiny" type="submit">↵</button></form></div>`
        + '<div class="lobby-team t1" id="lobby-t1"></div></div>'
        + `<p class="muted small lobby-pick">${t('lobby.pick')}</p><div class="lobby-heroes" id="lobby-heroes"></div><div class="lobby-foot" id="lobby-foot"></div>`;
      $('lobby-chat-form').onsubmit = (e) => {
        e.preventDefault();
        const inp = $('lobby-chat-input');
        const text = inp.value.trim();
        if (text) this.send({ t: 'chat', text, all: true });
        inp.value = '';
      };
      // Typing here must not steer the hero or open the in-game chat.
      $('lobby-chat-input').onkeydown = (e) => e.stopPropagation();
      $('lobby-chat-input').onkeyup = (e) => e.stopPropagation();
      this.renderLobbyChat();
    }
    const mine = snap.me?.id;
    const key = JSON.stringify([snap.h.map((h) => [h.id, h.ty, h.n, h.b, h.tm, h.s]), snap.host, snap.bd, mine]);
    if (key === this.lobbyKey) return;
    this.lobbyKey = key;
    const seat = (h) => `<div class="lobby-seat ${h.id === mine ? 'me' : ''}" style="--pc:${PLAYER_COLORS[h.s]}"><canvas width="48" height="48" data-ty="${h.ty}" data-s="${h.s}"></canvas>`
      + `<div class="who"><span class="nm">${h.b ? t('lobby.bot') : escapeHtml(h.n)}</span><span class="hr">${t(`hero.${h.ty}.name`)}</span></div></div>`;
    for (const tm of [0, 1]) $(`lobby-t${tm}`).innerHTML = `<h4>${t(`team.${tm}`)}</h4>${snap.h.filter((h) => h.tm === tm).map(seat).join('')}`;
    const myTy = snap.me?.ty;
    const takenByHuman = new Set(snap.h.filter((h) => !h.b && h.id !== mine).map((h) => h.ty));
    $('lobby-heroes').innerHTML = pickableHeroes().map((k) => `<button class="lobby-hero ${k === myTy ? 'mine' : ''} ${takenByHuman.has(k) ? 'taken' : ''}" data-hero="${k}" title="${escapeHtml(t(`hero.${k}.role`))}"><canvas width="56" height="56" data-ty="${k}" data-s="0"></canvas><span>${t(`hero.${k}.name`)}</span></button>`).join('');
    for (const cv of el.querySelectorAll('canvas[data-ty]')) {
      const ty = cv.dataset.ty;
      drawPortrait(cv, getSprite(ty, PLAYER_COLORS[Number(cv.dataset.s)] || PLAYER_COLORS[0]), asset(`portrait_${ty}`), cv.clientWidth || cv.width);
    }
    for (const b of el.querySelectorAll('[data-hero]')) b.onclick = () => { if (!b.classList.contains('taken')) this.send({ t: 'pick', hero: b.dataset.hero }); };
    const diff = BOT_DIFF.map((d) => `<option value="${d}" ${d === snap.bd ? 'selected' : ''}>${t(`diff.${d}`)}</option>`).join('');
    $('lobby-foot').innerHTML = `<button class="btn" id="lobby-team">${t('lobby.switch')}</button>`
      + (snap.host ? `<label class="field"><span>${t('lobby.bots')}</span><select id="lobby-diff">${diff}</select></label><button class="btn big" id="lobby-start">${t('lobby.start')}</button>` : `<span class="muted">${t('lobby.wait')}</span>`);
    $('lobby-team').onclick = () => this.send({ t: 'team' });
    if (snap.host) {
      $('lobby-start').onclick = () => this.send({ t: 'start' });
      $('lobby-diff').onchange = (e) => this.send({ t: 'botDiff', d: e.target.value });
    }
  }

  renderLobbyChat() {
    const box = $('lobby-chat-log');
    if (!box) return;
    box.innerHTML = this.chatLog.length
      ? this.chatLog.map((l) => `<div>${l.html}</div>`).join('')
      : `<div class="muted">${escapeHtml(t('lobby.chatEmpty'))}</div>`;
    box.scrollTop = box.scrollHeight;
  }

  // ---------- scoreboard ----------

  showScore(open) {
    this.scoreOpen = open;
    $('scoreboard').classList.toggle('hidden', !open);
    if (open && this.snap) this.renderScore(this.snap);
  }

  scoreTable(snap) {
    const mine = snap.me?.id;
    // On a narrow screen the hero moves under the name (css .sb-hero), so all columns fit.
    const rows = [0, 1].map((tm) => snap.h.filter((h) => h.tm === tm).map((h) => `<tr class="t${tm} ${h.id === mine ? 'me' : ''}"><td><span style="color:${PLAYER_COLORS[h.s]}">■</span> ${escapeHtml(h.b ? t('lobby.bot') : h.n)}<span class="sb-hero">${t(`hero.${h.ty}.name`)}</span></td><td class="sb-hcol">${t(`hero.${h.ty}.name`)}</td><td>${h.l}</td><td>${h.k}/${h.d}/${h.a}</td><td>${h.lh}/${h.dn}</td><td>${h.g >= 0 ? fmt(h.g) : '?'}</td><td class="${h.dead ? 'dead' : ''}">${h.dead ? `☠ ${h.r}s` : ''}</td></tr>`).join('')).join('');
    return `<table><tr><th>${t('end.player')}</th><th class="sb-hcol">${t('end.hero')}</th><th>${t('hud.lvl')}</th><th>${t('hud.kda')}</th><th>${t('hud.lhdn')}</th><th>${t('hud.goldShort')}</th><th></th></tr>${rows}</table>`;
  }

  renderScore(snap) {
    $('scoreboard').innerHTML = `<h3><span style="color:#ff7a6a">${t('team.0')} ${snap.sc[0]}</span> : <span style="color:#7aa8ff">${snap.sc[1]} ${t('team.1')}</span> · ${clock(snap.tm)}</h3>${this.scoreTable(snap)}`;
  }

  // ---------- shop ----------

  toggleShop(force) {
    const el = $('shop');
    const show = force ?? el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    this.lastShopKey = '';
    if (show) this.renderShop();
    else { this.hideTip(); this.setSelling(false); }
  }

  setSelling(on) {
    this.selling = !!on;
    $('shop-sell').classList.toggle('on', this.selling);
    $('hud-inv').classList.toggle('selling', this.selling);
    if (this.selling) this.feed(t('shop.sellPick'));
  }

  sellSlot(i) {
    this.hideTip();
    this.send({ t: 'sell', slot: i });
    this.setSelling(false);
  }

  // Touch: the first tap on a card shows its text, a second tap on the same card acts.
  toggleTip(key, el, item) {
    if (this.tipKey === key) { this.hideTip(); return true; }
    this.showTip({ currentTarget: el }, t(`item.${item}`), itemDesc(item));
    this.tipKey = key;
    return false;
  }

  // All items on one page, grouped by section, without tabs or scrolling. Cards show icon,
  // name and price; the description is in the tooltip. Cards are built once and only their
  // state changes afterwards: rebuilding on every gold tick removed the hovered card and
  // with it the tooltip.
  renderShop() {
    const me = this.me;
    if (!me) return;
    $('shop-note').textContent = me.mk ? t('shop.atMarket') : me.shop ? '' : t('shop.tooFar');
    if (!this.shopCards) this.buildShop();
    const key = `${Math.floor(me.gold)}|${me.shop}|${me.mk}|${me.items.join()}`;
    if (key === this.lastShopKey) return;
    this.lastShopKey = key;
    for (const [k, d] of this.shopCards) {
      const it = ITEMS[k];
      const off = it.market ? !me.mk : !(me.shop || me.mk);
      d.classList.toggle('poor', me.gold < it.cost || off);
      iconInto(d, k); // redraws only once sprites have finished loading
    }
  }

  buildShop() {
    this.shopCards = new Map();
    const box = $('shop-items');
    box.innerHTML = '';
    for (const [section, keys] of Object.entries(SHOP_ORDER)) {
      const h = document.createElement('h4');
      h.className = 'shop-sec';
      h.textContent = t(`shop.${section}`);
      box.appendChild(h);
      for (const k of keys) {
        const it = ITEMS[k];
        const d = document.createElement('div');
        d.className = 'shop-item';
        d.innerHTML = `<div><div class="nm">${t(`item.${k}`)}</div><div class="pr">${fmt(it.cost)} ${t('hud.goldShort')}</div></div>`;
        iconInto(d, k);
        d.addEventListener('click', (e) => {
          if (this.touchUi && !this.toggleTip(`shop${k}`, d, k)) return;
          const stacks = it.kind !== 'item';
          const qty = stacks && e.shiftKey ? 5 : 1;
          this.send({ t: 'buy', item: k, qty });
        });
        d.addEventListener('mouseenter', (e) => this.showTip(e, t(`item.${k}`), itemDesc(k)));
        d.addEventListener('mouseleave', () => this.hideTip());
        box.appendChild(d);
        this.shopCards.set(k, d);
      }
    }
  }

  // Unspent skill points: banner over the ability bar, badge on the portrait, one hint per new point.
  updateSkillPoints(me) {
    const sp = me.dead ? 0 : me.sp || 0;
    const keys = AB_KEYS.filter((_, i) => learnable(me, i)).map((k) => k.toUpperCase()).join('/');
    const banner = $('hud-sp');
    const show = sp > 0 && !!keys;
    banner.classList.toggle('hidden', !show);
    if (show) {
      const html = `<b>${t(sp === 1 ? 'hud.skillPt' : 'hud.skillPts', { n: sp })}</b><span>${t('hud.skillHow', { k: keys })}</span>`
        + (me.lt > 0 ? `<i>${t('hud.skillAuto', { s: me.lt })}</i>` : '');
      if (banner.innerHTML !== html) banner.innerHTML = html;
    }
    const badge = $('hud-sp-badge');
    badge.classList.toggle('hidden', !(me.sp > 0));
    badge.textContent = me.sp > 0 ? `+${me.sp}` : '';
    if (this.lastSp !== undefined && me.sp > this.lastSp && me.lvl > 1) this.feed(t('msg.skillPoint', { l: me.lvl }), 'good');
    this.lastSp = me.sp;
  }

  // ---------- feed & tooltips ----------

  addEvents(evs, myPid) {
    const myTeam = this.snap?.tm0 ?? 0;
    for (const e of evs) {
      if (e.k === 'msg') {
        const p = { ...(e.p || {}) };
        if (p.team !== undefined) p.side = t(`team.${p.team}`);
        if (p.name && p.name[0] === '#') p.name = t(`hero.${p.name.slice(1)}.name`);
        this.feed(t(e.key, p), p.team === undefined ? '' : p.team === myTeam ? 'good' : 'bad');
      } else if (e.k === 'kill') {
        const name = (n, ty) => escapeHtml(n ? (n[0] === '#' ? t(`hero.${n.slice(1)}.name`) : n) : t(`creep.${ty}`));
        const side = (s) => (s >= 0 ? (s < 4 ? 0 : 1) : -1);
        const a = e.as >= 0 ? `<b class="t${side(e.as)}">${name(e.a, e.at)}</b>` : `<b>${name('', e.at)}</b>`;
        const b = `<b class="t${side(e.bs)}">${name(e.b, e.bt)}</b>`;
        this.feed(`${a} ⚔ ${b}${e.g ? ` <span class="muted">+${e.g}</span>` : ''}`, 'feed-kill', true);
      } else if (e.k === 'fx' && e.n === 'wish') {
        // Three Wishes: say which one came true, the effect alone does not tell.
        const h = this.snap?.h.find((x) => x.id === e.src);
        if (h) this.feed(t(`msg.wish${e.v | 0}`, { name: this.heroName(h) }), h.tm === myTeam ? 'good' : 'bad');
      } else if (e.k === 'err' && e.pid === myPid) this.feed(t(e.key), 'err');
      else if (e.k === 'learn' && e.pid === myPid) this.lastShopKey = '';
      else if (e.k === 'chat') {
        if (e.from !== myPid && isMuted(e.name)) continue;
        const tag = e.all ? `[${t('hud.chatAll')}] ` : '';
        const html = `${tag}<b style="color:${PLAYER_COLORS[e.slot]}">${escapeHtml(e.name)}:</b> ${escapeHtml(e.text)}`;
        this.feed(html, 'chat', true);
        this.chatLog.push({ html, name: String(e.name), text: String(e.text), mine: e.from === myPid });
        if (this.chatLog.length > 60) this.chatLog.shift();
        if (!$('chat').classList.contains('hidden')) this.renderChatLog();
        if (!$('lobby').classList.contains('hidden')) this.renderLobbyChat();
      }
    }
  }

  // Every line someone else wrote has a ⚑ to report it (shared Puddlehold helper, Digital Services Act).
  renderChatLog() {
    const box = $('chat-log');
    this.chatLog = this.chatLog.filter((l) => l.mine || (!l.reported && !isMuted(l.name)));
    box.innerHTML = this.chatLog.length
      ? this.chatLog.map((l, i) => `<div>${l.html}${l.mine ? '' : flagHtml(`data-report="${i}"`, currentLang())}</div>`).join('')
      : `<div class="muted">${escapeHtml(t('hud.chatEmpty'))}</div>`;
    box.scrollTop = box.scrollHeight;
    if (!box.dataset.report) {
      box.dataset.report = '1';
      // mousedown keeps the focus in the chat field, which closes the chat on blur.
      box.addEventListener('mousedown', (ev) => { if (ev.target.closest('.phr-flag')) ev.preventDefault(); });
      box.addEventListener('click', (ev) => {
        const b = ev.target.closest('.phr-flag');
        const l = b && this.chatLog[+b.dataset.report];
        if (!l) return;
        reportLine({ api: loadApi(), lang: currentLang(), game: 'dotp', name: l.name, text: l.text }).then((a) => {
          if (!a) return;
          l.reported = true;
          if (!$('chat').classList.contains('hidden')) this.renderChatLog();
        });
      });
    }
  }

  feed(text, cls = '', html = false) {
    const box = $('feed');
    const d = document.createElement('div');
    if (cls) d.className = cls;
    if (html) d.innerHTML = text;
    else d.textContent = text;
    box.appendChild(d);
    while (box.children.length > 8) (box.querySelector(':scope > div:not(.chat)') || box.firstChild).remove();
    // System lines stay their reading time (hud/README.md), at least 9 s; the fade scales along.
    const sec = cls === 'chat' ? 11 : readSeconds(d.textContent, 9);
    if (sec !== 11 && sec !== 9) d.style.animationDuration = `${sec}s`;
    setTimeout(() => d.remove(), sec * 1000);
  }

  showAbilityTip(i, e) {
    if (!this.heroType) return;
    const a = HEROES[this.heroType].abilities[i];
    const ab = ABILITIES[a];
    const mana = this.me?.mc?.[i] ?? ab.mana;
    const cd = Math.round(ab.cd * (1 - (this.me?.cdr || 0)) * 10) / 10;
    const rank = this.me?.rk?.[i] || 0;
    const meta = ab.passive ? t('ab.passive') : `${t('ab.mana')}: ${mana} · ${t('ab.cd')}: ${cd}s`;
    const ult = ab.ult ? ` · ${t('ab.ult')}` : '';
    const rk = ` · ${t('ab.rank', { r: rank, m: i === 3 ? 3 : 4 })}`;
    this.showTip(e, `${t(`ability.${a}.name`)} (${AB_KEYS[i]})`, `${t(`ability.${a}.desc`)}<br><span class="muted small">${meta}${ult}${rk}</span>`);
  }

  setArmed(slot) {
    this.abSlots.forEach((d, i) => d.classList.toggle('armed', i === slot));
    if (slot >= 0) this.feed(t(this.touchUi ? 'msg.pickTargetTouch' : 'msg.pickTarget'));
  }

  showTip(e, title, body) {
    const tip = $('tooltip');
    tip.innerHTML = `<h4>${title}</h4>${body}`;
    tip.classList.remove('hidden');
    const z = hudZoom();
    const r = e.currentTarget.getBoundingClientRect();
    const w = tip.getBoundingClientRect().width;
    tip.style.left = `${Math.min(innerWidth - w - 8, r.left) / z}px`;
    tip.style.top = `${(r.top - tip.getBoundingClientRect().height - 8) / z}px`;
  }

  hideTip() {
    $('tooltip').classList.add('hidden');
    this.tipKey = '';
  }

  toggleHelp(force) {
    const el = $('help');
    el.classList.toggle('hidden', !(force ?? el.classList.contains('hidden')));
  }

  renderHelp() {
    const SECTIONS = {
      hero: ['move', 'attack', 'deny', 'amove', 'q', 'cast', 'learn', 'items', 'stop'],
      shop: ['shop', 'buy', 'tp', 'ward'],
      misc: ['camera', 'zoom', 'score', 'chat', 'sound', 'help', 'pause'],
      // Without a keyboard and mouse: taps, drags and the touch buttons.
      touch: ['tap', 'drag', 'pinch', 'abil', 'info', 'buttons', 'sell'],
    };
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (touch) {
      const row = (r) => `<li><span class="sc-keys">${t(`help.touch.${r}.k`)}</span><span class="sc-desc">${t(`help.touch.${r}.d`)}</span></li>`;
      $('help').innerHTML = `<h3>${t('help.title')}</h3><div class="sc-grid"><div class="sc-col"><section class="sc-sec"><h4>${t('help.sec.touch')}</h4><ul>${SECTIONS.touch.map(row).join('')}</ul></section></div></div><p class="sc-goal">${t('help.goal')}</p><p class="muted small">${t('menu.pcBest')}</p><button class="btn" id="help-close">OK</button>`;
      $('help-close').onclick = () => this.toggleHelp(false);
      return;
    }
    const caps = (k) => k.split(' / ').map((alt) => alt.split(/(?<=\S)\+(?=\S)/).map((c) => `<kbd>${c}</kbd>`).join('<i>+</i>')).join('<i>/</i>');
    const sec = (id) => `<section class="sc-sec"><h4>${t(`help.sec.${id}`)}</h4><ul>${SECTIONS[id].map((r) => `<li><span class="sc-keys">${caps(t(`help.${r}.k`))}</span><span class="sc-desc">${t(`help.${r}.d`)}</span></li>`).join('')}</ul></section>`;
    $('help').innerHTML = `<h3>${t('help.title')}</h3><div class="sc-grid"><div class="sc-col">${sec('hero')}</div><div class="sc-col">${sec('shop')}${sec('misc')}</div></div><p class="sc-goal">${t('help.goal')}</p><button class="btn" id="help-close">OK</button>`;
    $('help-close').onclick = () => this.toggleHelp(false);
  }

  // ---------- minimap ----------

  drawMinimap(state, cam) {
    const ctx = this.miniCtx;
    const w = this.mini.width, h = this.mini.height;
    // Symbol sizes follow the canvas so a larger minimap keeps the proportions.
    const u = w / 220;
    const INK = '#120c06';
    ctx.drawImage(this.miniBase, 0, 0);
    const heroes = [];
    const units = [];
    // Buildings first, units on top, heroes last: the most important symbols are never hidden.
    for (const e of state.ents.values()) {
      const p = miniPos(e.x, e.y, w, h);
      const dead = e.flags & FLAG.DEAD;
      const col = e.team === 2 ? '#f3e2a0' : MINI_TEAM[e.side] || '#ccc';
      if (e.type === 'burg' || e.type === 'tower' || e.type === 'barracks') {
        const s = (e.type === 'burg' ? 7.5 : e.type === 'barracks' ? 4.6 : 3.8) * u;
        ctx.lineWidth = 1.6 * u;
        ctx.strokeStyle = INK;
        if (dead) {
          // Rubble: a dim outline with a cross, so a lost tower still shows where it stood.
          ctx.fillStyle = 'rgba(40,36,32,.75)';
          ctx.fillRect(p.x - s * 0.8, p.y - s * 0.8, s * 1.6, s * 1.6);
          ctx.beginPath(); ctx.moveTo(p.x - s * 0.6, p.y - s * 0.6); ctx.lineTo(p.x + s * 0.6, p.y + s * 0.6);
          ctx.moveTo(p.x + s * 0.6, p.y - s * 0.6); ctx.lineTo(p.x - s * 0.6, p.y + s * 0.6);
          ctx.strokeStyle = '#8a8070'; ctx.stroke();
          continue;
        }
        ctx.beginPath();
        if (e.type === 'burg') {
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
        } else if (e.type === 'tower') {
          // Tower: a diamond, unlike the square barracks.
          ctx.moveTo(p.x, p.y - s * 1.25); ctx.lineTo(p.x + s * 1.1, p.y); ctx.lineTo(p.x, p.y + s * 1.25); ctx.lineTo(p.x - s * 1.1, p.y);
          ctx.closePath();
        } else ctx.rect(p.x - s, p.y - s, 2 * s, 2 * s);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2.4 * u;
        ctx.stroke();
        continue;
      }
      if (e.slot >= 0) { heroes.push([p, PLAYER_COLORS[e.slot] || '#fff', col, e.id === state.me?.id, dead]); continue; }
      units.push([p, e, col]);
    }
    for (const [p, e, col] of units) {
      ctx.beginPath();
      if (e.type === 'ward') {
        const s = 2.6 * u;
        ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s, p.y); ctx.closePath();
        ctx.fillStyle = '#ffe680';
      } else {
        const boss = e.flags & FLAG.BOSS;
        ctx.arc(p.x, p.y, (boss ? 5 : 1.9) * u, 0, Math.PI * 2);
        ctx.fillStyle = boss ? '#d070ff' : col;
      }
      ctx.fill();
      ctx.lineWidth = 0.9 * u;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    const rn = state.snap?.rn;
    if (rn) {
      // Rune: a white four-point star.
      const p = miniPos(rn[0], rn[1], w, h), s = 4 * u, k = s * 0.35;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + k, p.y - k); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x + k, p.y + k);
      ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - k, p.y + k); ctx.lineTo(p.x - s, p.y); ctx.lineTo(p.x - k, p.y - k);
      ctx.closePath();
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 0.9 * u; ctx.strokeStyle = INK; ctx.stroke();
    }
    // Own hero last, so it is never covered by an ally.
    heroes.sort((a, b) => a[3] - b[3]);
    for (const [p, color, team, me, dead] of heroes) {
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
      ctx.lineWidth = 1.9 * u; ctx.strokeStyle = team; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const corners = [cam.toWorld(0, 0), cam.toWorld(cam.w, 0), cam.toWorld(cam.w, cam.h), cam.toWorld(0, cam.h)].map((q) => miniPos(q.x, q.y, w, h));
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 2.2 * u;
    ctx.stroke();
    ctx.strokeStyle = '#f4e8cc';
    ctx.lineWidth = 1 * u;
    ctx.stroke();
  }

  // ---------- end ----------

  showEnd(res, snap) {
    if (this.ended) return;
    this.ended = true;
    this.showScore(false);
    $('end').classList.remove('hidden');
    $('end-title').textContent = t(`end.${res}`);
    $('end-text').textContent = t(`end.${res}Text`, { side: t(`team.${snap?.tm0 ?? 0}`), time: clock(snap?.tm || 0) });
    $('end-stats').innerHTML = snap ? this.scoreTable(snap) : '';
    $('end-record').classList.add('hidden');
    $('end-top').classList.add('hidden');
  }

  // Arcade high score: the match beat the list, so offer a nickname field once. submit(nick)
  // resolves { rank, top } or { error }.
  showRecord(d, submit, name = '', error = null) {
    const box = $('end-record'), inp = $('inp-nick'), hint = $('end-record-hint'), form = $('end-record-form');
    $('end-record-title').textContent = t('end.record', { r: d.rank });
    hint.textContent = t(error === 'nick' ? 'end.nickBad' : error ? 'end.nickNetwork' : 'end.nickHint');
    hint.classList.toggle('err', !!error);
    inp.value = name;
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
      this.showTop(r.top, r.rank, nick);
    };
    inp.focus();
  }

  showTop(top, rank, name = null) {
    const rows = (top || []).map((e, i) => `<tr${i + 1 === rank ? ' class="me"' : ''}><td>${i + 1}.</td><td>${escapeHtml(e.nick)}</td><td>${fmt(Number(e.score) || 0)}</td><td>${fmt(Number(e.kills) || 0)} ${t('end.kills')}</td><td>${t(e.result === 'win' ? 'end.win' : 'end.loss')}</td></tr>`).join('');
    const head = name ? t('end.recordSaved', { r: rank, name }) : t('end.top');
    $('end-top').innerHTML = `<h3>${escapeHtml(head)}</h3><table>${rows}</table>`;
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
    // pixels, so the dots stay even; the painted medallions keep their soft scaling.
    if (photo.ss && !photo.smooth) {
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
