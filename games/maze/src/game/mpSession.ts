/* Binds a multiplayer Match (src/net/match.ts) to a Controller. Single player never creates one,
 * so its flow stays untouched. The UI uses ready()/buySend() instead of startWave()/buySend().
 * Link labels are neutral ids (LINK_LOBBY / LINK_CODE); the UI translates them. */
import { emit, sound, txt } from '../logic/state';
import type { ActionResult } from '../logic/towers';
import { createMatch, type Match, type MatchGame, type MatchOptions } from '../net/match';
import type { Controller } from './controller';

/* Automatic wave start (waveIntervalSec, default 30, 0 = off): the host counts down and signals via
 * presence (cd), the guest follows; the normal ready handshake then starts both waves. */
export interface MpSessionOptions extends Omit<MatchOptions, 'game'> {
  /** Run match.tick() after every controller change (default true; tests tick by hand) */
  autoTick?: boolean;
}
export interface MpSession {
  readonly match: Match;
  /** "Bereit" button (mpReady) */
  ready(): boolean;
  /** Creep shop purchase; sent to the opponent right away */
  buySend(k: string): ActionResult;
  /** Whole seconds until the automatic wave start, null if none runs (Match.waveCountdown) */
  waveCountdown(): number | null;
  tick(): void;
  leave(): Promise<void>;
}

/** Timer tick for the match while the render loop may be paused */
export const BG_TICK_MS = 500;

export function createMpSession(ctrl: Controller, o: MpSessionOptions): MpSession {
  const game: MatchGame = {
    state: () => ctrl.state,
    start(seed, biome, cfg) {
      ctrl.newGame({ seed, biome, hero: null, mp: true, race: cfg?.race, variants: cfg?.variants });
      ctrl.run((s) => emit(s, { type: 'banner', title: txt('banner.mp'), sub: txt('banner.mpSub', { code: match.code, biome: txt('biome.' + biome) }) }));
    },
    startWave(extra) { ctrl.startWave(extra); },
    finish(result, text) {
      ctrl.run((s) => {
        if (s.over) return; // own castle fell: the sim already ended the game
        // as in mpFinish: a draw also ends with over = 'lose'
        s.over = result === 'win' ? 'win' : 'lose';
        sound(s, result === 'lose' ? 'lose' : 'win');
        emit(s, { type: 'over', result, text });
      });
    },
  };
  const match = createMatch({ ...o, game });
  const unsubs = [
    ctrl.onEvents((ev) => { if (ev.some((e) => e.type === 'allWavesDone')) match.push(true); }),
    ...(o.autoTick === false ? [] : [ctrl.onChange(() => { match.tick(); })]),
  ];
  if (o.autoTick !== false && typeof document !== 'undefined') {
    // rAF stops in a hidden tab, so presence and the leave check also run from a timer (browsers keep ~1/s)
    const timer = setInterval(() => { match.tick(); }, BG_TICK_MS);
    const onVis = (): void => { if (!document.hidden) { match.push(true); match.tick(); } };
    document.addEventListener('visibilitychange', onVis);
    unsubs.push(() => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); });
  }

  return {
    match,
    ready() {
      // race: everybody starts the next wave on their own
      if (match.mode === 'race') return ctrl.startWave();
      const ok = match.setReady();
      if (ok) ctrl.run((s) => sound(s, 'click'));
      return ok;
    },
    buySend(k) {
      const r = ctrl.buySend(k);
      if (r.ok) match.push(true);
      return r;
    },
    waveCountdown() { return match.mode === 'race' ? ctrl.waveCountdown() : match.waveCountdown(); },
    tick() { match.tick(); },
    leave() { unsubs.splice(0).forEach((u) => u()); return match.leave(); },
  };
}
