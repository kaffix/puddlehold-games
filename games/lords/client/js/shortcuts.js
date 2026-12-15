// Shortcut overview behind the "?" button in the top bar. The list is built from the same data
// the input layer uses (unit, building and upgrade hotkeys from shared/data.js), so it cannot
// drift from what the keys actually do. Key tokens starting with "$" are translated
// (key.<token>), everything else is shown literally.
import { t } from './i18n.js';

const combo = (...keys) => keys;

// Static part; each entry: [combos, description key under keys.<section>.<entry>].
const STATIC = {
  select: [
    [[combo('$lmb'), combo('$drag')], 'pick'],
    [[combo('$shift', '$lmb')], 'add'],
    [[combo('$dbl'), combo('$ctrl', '$lmb')], 'type'],
    [[combo('F2')], 'army'],
    [[combo('.'), combo('F1')], 'idle'],
    [[combo('$shift', '$idleBtn')], 'idleAll'],
    [[combo('$shift', '$portrait')], 'portrait'],
  ],
  orders: [
    [[combo('$rmb')], 'smart'],
    [[combo('$shift', '$rmb')], 'queue'],
    [[combo('A')], 'attack'],
    [[combo('M')], 'move'],
    [[combo('S')], 'stop'],
    [[combo('H')], 'hold'],
    [[combo('G')], 'gather'],
    [[combo('B')], 'build'],
    [[combo('R')], 'repair'],
    [[combo('$shift', '$lmb')], 'placeMore'],
    [[combo('$esc')], 'cancel'],
  ],
  groups: [
    [[combo('$ctrl', '0–9')], 'save'],
    [[combo('0–9')], 'select'],
    [[combo('0–9')], 'center'],
    [[combo('$shift', '0–9')], 'add'],
  ],
  camera: [
    [[combo('$arrows'), combo('$edge')], 'scroll'],
    [[combo('$wheel')], 'zoom'],
    [[combo('$mmb', '$drag')], 'pan'],
    [[combo('$space')], 'alert'],
    [[combo('$home'), combo('$backspace')], 'hall'],
    [[combo('$minimap', '$lmb')], 'minimapLook'],
    [[combo('$minimap', '$rmb')], 'minimapOrder'],
  ],
  misc: [
    [[combo('$enter')], 'chat'],
    [[combo('$shift', '$enter')], 'chatTeam'],
    [[combo('F9')], 'mute'],
    [[combo('$esc')], 'menu'],
    [[combo('$lockBtn')], 'lock'],
  ],
};

const SECTIONS = ['select', 'orders', 'build', 'train', 'groups', 'camera', 'misc'];

const label = (tok) => (tok.startsWith('$') ? t(`key.${tok.slice(1)}`) : tok);

function keysEl(combos) {
  const wrap = document.createElement('span');
  wrap.className = 'sc-keys';
  combos.forEach((keys, i) => {
    if (i) { const or = document.createElement('i'); or.textContent = t('key.or'); wrap.appendChild(or); }
    keys.forEach((k, j) => {
      if (j) { const plus = document.createElement('i'); plus.textContent = '+'; wrap.appendChild(plus); }
      const kbd = document.createElement('kbd');
      kbd.textContent = label(k);
      wrap.appendChild(kbd);
    });
  });
  return wrap;
}

function row(combos, text) {
  const li = document.createElement('li');
  li.appendChild(keysEl(combos));
  const d = document.createElement('span');
  d.className = 'sc-desc';
  d.textContent = text;
  li.appendChild(d);
  return li;
}

// Rows that depend on the player's faction: building, unit and research hotkeys. data is the
// shared/data.js module (passed in so this file stays importable by the i18n gate under Node).
function dynamicRows(section, fac, { UNITS, BUILDINGS, UPGRADES, BUILDING_LIST, ROLES }) {
  const out = [];
  if (section === 'build') {
    out.push(row([combo('B')], t('keys.build.open')));
    for (const type of BUILDING_LIST) {
      const def = BUILDINGS[fac][type];
      out.push(row([combo(def.key)], t(`bld.${fac}.${type}`) + (def.req ? ` (${t('hud.requires', { b: t(`bld.${fac}.${def.req}`) })})` : '')));
    }
    out.push(row([combo('$esc')], t('keys.build.back')));
  }
  if (section === 'train') {
    for (const role of ROLES) {
      const def = UNITS[fac][role];
      out.push(row([combo(def.key)], t('keys.train.unit', { u: t(`unit.${fac}.${role}`), b: t(`bld.${fac}.${def.from}`) })));
    }
    for (const [r, up] of Object.entries(UPGRADES)) out.push(row([combo(up.key)], t('keys.train.research', { r: t(`up.${r}.name`), b: t(`bld.${fac}.workshop`) })));
    out.push(row([combo('$shift', '$lmb'), combo('$shift', '$key')], t('keys.train.five')));
    out.push(row([combo('$esc')], t('keys.train.cancel')));
  }
  return out;
}

// Fills root with the grouped shortcut list for the given faction (defaults to the Kingdom).
export function renderShortcuts(root, fac, data) {
  if (!data.UNITS[fac]) fac = 'kingdom';
  root.innerHTML = '';
  for (const s of SECTIONS) {
    const sec = document.createElement('section');
    sec.className = 'sc-sec';
    const h = document.createElement('h3');
    h.textContent = t(`keys.${s}.title`);
    sec.appendChild(h);
    const ul = document.createElement('ul');
    for (const [combos, k] of STATIC[s] || []) ul.appendChild(row(combos, t(`keys.${s}.${k}`)));
    for (const li of dynamicRows(s, fac, data)) ul.appendChild(li);
    sec.appendChild(ul);
    root.appendChild(sec);
  }
}

// Every i18n key the static table needs; the i18n gate imports this list.
export function shortcutKeys() {
  const out = [];
  for (const s of SECTIONS) {
    out.push(`keys.${s}.title`);
    for (const [combos, k] of STATIC[s] || []) {
      out.push(`keys.${s}.${k}`);
      for (const c of combos) for (const tok of c) if (tok.startsWith('$')) out.push(`key.${tok.slice(1)}`);
    }
  }
  out.push('key.or', 'key.esc', 'key.shift', 'key.lmb', 'key.key', 'keys.build.open', 'keys.build.back', 'keys.train.unit', 'keys.train.research', 'keys.train.five', 'keys.train.cancel');
  return [...new Set(out)];
}
