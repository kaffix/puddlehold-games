// DOM interface during a night: experience bar, clock, health, weapon and relic slots, boss bar,
// banners and the level-up cards.
import { t, currentLang } from './i18n.js';
import { iconCanvas, markIcon } from './assets.js';
import { play } from './audio.js';
import { readSeconds } from '../vendor/puddlehold-hud/menu.js';
import { WEAPONS, EVOLVE, HEROES, RUN_SECONDS, FINALE_LIMIT, PLAYER_COLORS, OFFER_INVULN } from '../shared/data.js';

const $ = (id) => document.getElementById(id);

const BANNER_MIN = 5;
const LIMIT_WARN = 120; // the last seconds of the finale that are shown in red

export const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (v) => new Intl.NumberFormat(currentLang() === 'de' ? 'de-DE' : 'en-GB', { maximumFractionDigits: 2 }).format(v);

const ICON = { weapon: (k) => WEAPONS[k].icon, evolve: (k) => WEAPONS[k].icon, passive: (k) => `relic_${k}`, gift: (k) => HEROES[k].gift.icon };
export const cardIcon = (c) => (ICON[c.kind] ? ICON[c.kind](c.key) : c.kind === 'respec' ? 'icon_revelation' : 'relic_wurstbrot');
export const cardName = (c) => (c.kind === 'heal' ? t('card.heal') : c.kind === 'respec' ? t(c.lv ? 'card.respecFrom' : 'card.respec', { lv: c.lv }) : t(`${c.kind}.${c.key}.name`));

// Effect texts of relics and weapons carry no full stop of their own; one is added so the evolution
// hint that follows reads as a sentence of its own (SV-17).
const sentence = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);

// Phones, upright and sideways (the same query as css/style.css): fewer messages, compact cards.
const PHONE = '(max-width: 640px), (max-height: 520px)';
const isPhone = () => { try { return matchMedia(PHONE).matches; } catch { return false; } };

// What a card does: the description for something new, the changed values for an upgrade.
// With the hero (p) it also says how the card leads to an evolution.
export function cardText(c, p = null) {
  if (c.kind === 'heal') return t('card.healDesc');
  if (c.kind === 'respec') return t(c.lv ? 'card.respecFromDesc' : 'card.respecDesc', { lv: c.lv });
  if (c.kind === 'passive') return sentence(t(`passive.${c.key}.desc`)) + (c.lv > 5 ? ` ${t('card.half')}` : '') + relicHint(c.key, p);
  if (c.kind === 'gift') return sentence(t(`gift.${c.key}.desc`)) + (c.lv > 5 ? ` ${t('card.half')}` : '');
  if (c.kind === 'evolve') return t(`evolve.${c.key}.desc`);
  if (c.lv === 1) return sentence(t(`weapon.${c.key}.desc`)) + evoHint(c.key, p);
  const lv = WEAPONS[c.key].lv;
  const parts = [];
  for (const [k, vals] of Object.entries(lv)) {
    const a = vals[c.lv - 2], b = vals[c.lv - 1];
    if (a === b) continue;
    if (k === 'back') { parts.push(t('card.stat.back')); continue; }
    parts.push(`${t(`card.stat.${k}`)} ${num(a)} → ${num(b)}`);
  }
  return parts.join(', ') + '.' + evoHint(c.key, p);
}

// Names the partner relic on every weapon card, so a player can plan the evolution
// (03.11.2026: the hint on the first and last card alone went unseen).
const evoHint = (key, p) => {
  const e = EVOLVE[key];
  if (!e || p?.weapons?.some((w) => w.key === key && w.evo)) return '';
  const relic = t(`passive.${e.passive}.name`);
  return ` ${t(p?.passives?.[e.passive] ? 'card.evoHave' : 'card.evoHint', { relic })}`;
};

// A relic card names the carried weapons it would evolve.
const relicHint = (key, p) => {
  const ws = (p?.weapons || []).filter((w) => !w.evo && EVOLVE[w.key]?.passive === key).map((w) => t(`weapon.${w.key}.name`));
  return ws.length ? ` ${t('card.evoRelic', { weapon: ws.join(', ') })}` : '';
};

// Evolution state of a carried weapon: '' | 'pair' (partner relic held) | 'ready' (card comes next).
export function evoState(w, p) {
  const e = EVOLVE[w.key];
  if (!e || w.evo || !p.passives?.[e.passive]) return '';
  return w.lv >= WEAPONS[w.key].lv.dmg.length ? 'ready' : 'pair';
}

export class Hud {
  constructor({ onChoose }) {
    this.onChoose = onChoose;
    this.slotSig = '';
    this.offer = null;
    this.shieldN = -1;
    this.limitWarned = false;
    this.banners = []; // { el, t, text }
    this.cache = {};
    for (const b of document.querySelectorAll('#cards-row')) b.addEventListener('pointerdown', (e) => e.stopPropagation());
    // The key hints [1]..[4] on the cards show once a key is pressed outside a text field (SV-18),
    // so a phone with only touch never sees them.
    addEventListener('keydown', (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
      document.documentElement.classList.add('kbd');
    }, { capture: true });
  }

  set(id, prop, v) {
    const k = `${id}.${prop}`;
    if (this.cache[k] === v) return;
    this.cache[k] = v;
    if (prop === 'text') $(id).textContent = v; else if (prop === 'urgent') $(id).classList.toggle('urgent', v); else $(id).style[prop] = v;
  }

  reset(p) {
    this.slotSig = '';
    this.teamSig = null;
    this.offer = null;
    this.shieldN = -1;
    this.limitWarned = false;
    $('cards-count').classList.add('hidden');
    this.cache = {};
    $('cards').classList.add('hidden');
    $('bossbar').classList.add('hidden');
    $('hud').classList.remove('boss');
    this.banners = [];
    $('banner').textContent = '';
    $('banner').classList.add('hidden');
    this.drawPortrait(p);
  }

  // Sheets that arrive during the night (SV-26): draw the icons again, banners and bars stay.
  redrawIcons(p) {
    this.drawPortrait(p);
    this.slotSig = '';
    this.teamSig = null;
    // An open card choice keeps its elements: rebuilding them under a finger loses the tap.
    const els = $('cards-row').children;
    if (this.offer && Array.isArray(p.offer) && els.length === p.offer.length) {
      p.offer.forEach((c, i) => els[i].firstElementChild?.replaceWith(iconCanvas(cardIcon(c), 80)));
    } else {
      this.offer = null;
    }
  }

  drawPortrait(p) {
    const port = $('portrait');
    port.textContent = '';
    port.append(iconCanvas(`portrait_${p.hero}`, 96));
    const gift = document.createElement('div');
    gift.id = 'gift-slot';
    gift.className = 'slot g';
    gift.title = t(`gift.${p.hero}.name`);
    gift.append(iconCanvas(HEROES[p.hero].gift.icon, 60), document.createElement('i'));
    port.append(gift);
    this.slotSig = '';
  }

  // Messages stay their reading time (hud/README.md), at least BANNER_MIN seconds; up to three
  // stack, two on a phone.
  banner(text, sec = BANNER_MIN) {
    const t = readSeconds(text, Math.max(BANNER_MIN, sec));
    const same = this.banners.find((b) => b.text === text);
    if (same) { same.t = t; return; }
    const el = document.createElement('div');
    el.textContent = text;
    $('banner').append(el);
    $('banner').classList.remove('hidden');
    this.banners.push({ el, t, text });
    while (this.banners.length > (isPhone() ? 2 : 3)) this.banners.shift().el.remove();
  }

  update(game, p, dt) {
    if (this.banners.length) {
      for (const b of this.banners) { b.t -= dt; if (b.t <= 0) b.el.remove(); }
      this.banners = this.banners.filter((b) => b.t > 0);
      if (!this.banners.length) $('banner').classList.add('hidden');
    }
    this.set('clock', 'text', fmtTime(game.t));
    this.set('kills', 'text', String(game.kills));
    this.set('xp-fill', 'width', `${Math.min(100, (p.xp / p.xpNext) * 100).toFixed(1)}%`);
    this.set('xp-text', 'text', `${t('hud.level')} ${p.level}`);
    this.set('hp-fill', 'width', `${Math.max(0, (p.hp / p.maxHp) * 100).toFixed(1)}%`);
    this.set('hp-text', 'text', `${Math.ceil(p.hp)} / ${p.maxHp}`);
    this.updateDawn(game);
    this.updateSlots(p);
    this.updateBoss(game);
    this.updateCards(p);
    this.updateTeam(game, p);
    $('buddy').classList.toggle('hidden', !p.buddy);
  }

  // Before the Black Knight: time to nightfall. From his arrival: the time left until the night is
  // lost, red for the last two minutes, with a banner once.
  updateDawn(game) {
    if (game.t < RUN_SECONDS) {
      this.set('dawn', 'text', t('hud.dawn', { t: fmtTime(RUN_SECONDS - game.t) }));
      this.set('dawn', 'urgent', false);
      return;
    }
    const left = Math.max(0, RUN_SECONDS + FINALE_LIMIT - game.t);
    const urgent = left <= LIMIT_WARN;
    this.set('dawn', 'text', t('hud.limit', { t: fmtTime(Math.ceil(left)) }));
    this.set('dawn', 'urgent', urgent);
    if (urgent && !this.limitWarned) { this.limitWarned = true; this.banner(t('msg.limit2'), 6); }
  }

  // Allies in a group night: name in their colour, health, ghost or gone.
  updateTeam(game, me) {
    const others = game.players.filter((q) => q.id !== me.id);
    const sig = others.map((q) => `${q.id}:${q.alive ? 1 : q.ghost ? 2 : 0}:${Math.round((q.hp / q.maxHp) * 20)}`).join();
    if (sig === this.teamSig) return;
    this.teamSig = sig;
    const box = $('team');
    box.textContent = '';
    for (const q of others) {
      const row = document.createElement('div');
      row.className = `team-entry${q.alive ? '' : ' ghost'}`;
      const icon = iconCanvas(`portrait_${q.hero}`, 64);
      icon.className = 'team-icon';
      icon.style.borderColor = PLAYER_COLORS[q.slot] || '#fff';
      const col = document.createElement('div');
      col.className = 'team-col';
      const nm = document.createElement('span');
      nm.style.color = PLAYER_COLORS[q.slot] || '#fff';
      nm.textContent = q.gone ? `${q.name} (${t('hud.left')})` : q.name;
      if (q.ghost && !q.gone) nm.append(' ', markIcon('mark_cross'));
      const bar = document.createElement('div'); bar.className = 'bar';
      const fill = document.createElement('div'); fill.className = 'fill hp';
      fill.style.width = `${q.alive ? Math.max(0, (q.hp / q.maxHp) * 100) : 0}%`;
      bar.append(fill);
      col.append(nm, bar);
      row.append(icon, col);
      box.append(row);
    }
  }

  updateSlots(p) {
    const sig = p.gift + '|' + p.weapons.map((w) => w.key + w.lv + (w.evo ? '*' : '')).join() + '|' + Object.entries(p.passives).map(([k, v]) => k + v).join();
    if (sig === this.slotSig) return;
    this.slotSig = sig;
    const gi = document.querySelector('#gift-slot i');
    if (gi) { gi.textContent = p.gift || ''; gi.parentElement.classList.toggle('off', !p.gift); }
    const box = $('slots');
    box.textContent = '';
    const add = (icon, lv, cls, evo, title) => {
      const d = document.createElement('div');
      d.className = `slot ${cls}${evo ? ` ${evo}` : ''}`;
      if (title) d.title = title;
      if (icon) {
        d.append(iconCanvas(icon, 60));
        const i = document.createElement('i');
        if (evo === 'evo') i.append(markIcon('mark_star')); else i.textContent = lv;
        d.append(i);
      }
      box.append(d);
    };
    for (let i = 0; i < 6; i++) {
      const w = p.weapons[i];
      const st = w ? (w.evo ? 'evo' : evoState(w, p)) : '';
      const tip = st === 'pair' || st === 'ready' ? t(`hud.evo.${st}`, { weapon: t(`weapon.${w.key}.name`) }) : '';
      add(w && WEAPONS[w.key].icon, w?.lv, 'w', st, tip);
    }
    const ps = Object.entries(p.passives);
    for (let i = 0; i < 6; i++) { const e = ps[i]; add(e && `relic_${e[0]}`, e?.[1], 'p'); }
  }

  updateBoss(game) {
    const boss = game.enemies.find((e) => e.boss);
    const bar = $('bossbar');
    $('hud').classList.toggle('boss', !!boss); // the team list moves below the bar on narrow screens
    if (!boss) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    // the Black Knight's duel shows its phase (a third of his life each)
    const r = boss.hp / boss.maxHp, phase = boss.type === 'blackKnight' ? (r > 0.67 ? 1 : r > 0.34 ? 2 : 3) : 0;
    this.set('boss-name', 'text', phase ? `${t(`creep.${boss.type}`)} · ${t('hud.phase', { n: phase })}` : t(`creep.${boss.type}`));
    this.set('boss-fill', 'width', `${Math.max(0, (boss.hp / boss.maxHp) * 100).toFixed(1)}%`);
  }

  // Counts the safe seconds of a card pick down (5 .. 1, then "Go on!") with the Lords start drums.
  updateShield(p) {
    const el = $('cards-count');
    const open = !this.hold && p.alive && Array.isArray(p.offer);
    const left = open ? OFFER_INVULN - (p.offerT || 0) : -9;
    const n = left > 0 ? Math.ceil(left) : left > -1 ? 0 : -1;
    if (n === this.shieldN) return;
    const prev = this.shieldN;
    this.shieldN = n;
    if (n < 0) { el.classList.add('hidden'); return; }
    el.textContent = n > 0 ? String(n) : t('card.go');
    el.classList.toggle('go', n === 0);
    el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
    // Only a running count sounds the call at zero, not a card box that opens late.
    if (n > 0) play('countTick', { n });
    else if (prev > 0) play('countGo');
  }

  updateCards(p) {
    this.updateShield(p);
    const box = $('cards');
    if (!p.alive || !Array.isArray(p.offer)) {
      if (this.offer) { box.classList.add('hidden'); this.offer = null; }
      return;
    }
    // guests get a fresh copy with every snapshot, so compare by content
    const sig = `${p.level}|${p.pending}|${JSON.stringify(p.offer)}`;
    if (this.offer === sig) return;
    this.offer = sig;
    $('cards-hint').textContent = t(this.hold ? 'card.held' : 'card.safe');
    $('cards-title').textContent = p.redo > 0 ? t('card.redo', { n: p.redo }) : t('card.title', { level: p.level - p.pending + 1 });
    const row = $('cards-row');
    row.textContent = '';
    row.dataset.n = String(p.offer.length);
    p.offer.forEach((c, i) => {
      const el = document.createElement('div');
      el.className = c.kind === 'evolve' ? 'card evo' : 'card';
      el.append(iconCanvas(cardIcon(c), 80));
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = `${cardName(c)}`;
      const tag = document.createElement('div'); tag.className = 'tag';
      tag.innerHTML = '';
      tag.textContent = c.kind === 'heal' || c.kind === 'respec' ? '' : c.kind === 'gift' ? t('card.gift', { lv: c.lv }) : c.kind === 'evolve' ? t('card.evolve') : c.lv === 1 ? t('card.new') : t('card.lv', { lv: c.lv });
      const key = document.createElement('span'); key.className = 'key'; key.textContent = `  [${i + 1}]`;
      tag.append(key);
      const ds = document.createElement('div'); ds.className = 'ds'; ds.textContent = cardText(c, p);
      el.append(nm, tag, ds);
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onChoose(i); });
      el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
      el.addEventListener('mousedown', (e) => e.stopPropagation());
      row.append(el);
    });
    box.classList.remove('hidden');
  }
}
