/* Keeps the running single player game in sessionStorage between waves, so a reload or the language switch resumes it
 * (ZAU-07, ZAU-11). sessionStorage: the save lives only in this tab and ends with it. */
import type { Controller } from '../game/controller';
import { canSave, parseSnapshot, snapshot, type RunSnapshot } from '../logic/save';

export const RUN_KEY = 'zaun.run';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface RunSave { load(): RunSnapshot | null; clear(): void; destroy(): void }

export function createRunSave(ctrl: Pick<Controller, 'state' | 'onChange' | 'onEvents'>, o: {
  store: Store | null; isDemo: () => boolean; now?: () => number;
}): RunSave {
  const now = o.now ?? (() => performance.now());
  let cur = ctrl.state, dur = 0, kills = 0, last = now(), sig = '', saved = false;
  const write = (v: string | null): void => {
    try { if (v === null) o.store?.removeItem(RUN_KEY); else o.store?.setItem(RUN_KEY, v); } catch { /* blocked or full storage */ }
  };
  const offEv = ctrl.onEvents((ev) => { for (const e of ev) if (e.type === 'kill') kills++; });
  const offCh = ctrl.onChange(() => {
    const s = ctrl.state, t = now(), dt = Math.min(t - last, 1000);
    last = t;
    if (s !== cur) {
      cur = s; sig = '';
      // a restored game carries what was played before the reload
      dur = s.resume?.dur ?? 0; kills = s.resume?.kills ?? 0;
    }
    if (s.wave >= 1 && !s.over && s.phase === 'wave') dur += dt / 1000;
    if (o.isDemo() || !canSave(s)) {
      // wave running, game over or a new game: no snapshot to come back to
      if (saved && (s.phase === 'wave' || s.over || s.picking || s.mp)) { write(null); saved = false; }
      return;
    }
    const z = s.zaun;
    const key = `${s.seed}|${s.wave}|${s.gold}|${s.lives}|${s.towers.map((x) => x.x + x.y * 11 + x.lvl * 1000).join(',')}|${s.items.length}|${s.hero.lvl}|${s.hero.sp}|${z?.cards?.join() ?? ''}|${z?.picked.length ?? 0}|${Math.round(s.hero.x)},${Math.round(s.hero.y)}`;
    if (key === sig) return;
    sig = key;
    write(JSON.stringify(snapshot(s, { dur, kills })));
    saved = true;
  });
  return {
    load() { try { return parseSnapshot(o.store?.getItem(RUN_KEY) ?? null); } catch { return null; } },
    clear() { write(null); saved = false; },
    destroy() { offEv(); offCh(); },
  };
}
