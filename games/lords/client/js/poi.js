// Camps and treasure chests in the HUD: info panel, selection lookup and notices.
import { t } from './i18n.js';
import { CAMP_BONUS_VALUE } from '../shared/data.js';

const pct = (v) => `${Math.round(v * 100)} %`;

function bonusText(b) {
  const v = CAMP_BONUS_VALUE[b];
  return t(`camp.bonus.${b}`, { n: b === 'speed' ? pct(v) : v });
}

export function bindPoi(hud, world) {
  // The world builds these maps per battle, so look them up on every call.
  const byId = (key) => ({ get: (id) => { for (const e of world[key]?.values() || []) if (e.id === id) return e; return undefined; } });
  hud.sources.push(byId('camps'), byId('treasures'));
  hud.describers.c = (c) => {
    const owner = [...world.players.values()].find((p) => p.slot === c.slot);
    const m = { title: t('camp.name'), sprite: 'camp_tent', sub: owner ? owner.name : t('hud.neutral'), lines: [bonusText(c.bonus)], bars: [], stats: [] };
    if (c.guards > 0) m.lines.push(t('camp.guarded', { n: c.guards }));
    else if (c.prog > 0) m.bars.push({ k: c.prog, label: t('camp.capturing', { p: pct(c.prog) }), prog: true });
    else m.lines.push(t(owner ? 'camp.held' : 'camp.free'));
    return m;
  };
  hud.describers.t = (tr) => ({
    title: t('chest.name'), sprite: 'chest', sub: t('hud.neutral'),
    lines: [t('chest.desc', { n: tr.amt, res: t(`hud.${tr.k}`) })], bars: [], stats: [],
  });
}

// Game notices for treasure and camp events; returns true when handled.
export function poiEvent(hud, ev) {
  if (ev.e === 'found') { hud.notice(t('msg.found', { n: ev.amt, res: t(`hud.${ev.k}`) }), 'found'); return true; }
  if (ev.e === 'campwon') { hud.notice(t('msg.campWon', { b: bonusText(ev.b) }), 'campwon'); return true; }
  if (ev.e === 'camplost') { hud.notice(t('msg.campLost', { b: bonusText(ev.b) }), 'camplost'); return true; }
  return false;
}
