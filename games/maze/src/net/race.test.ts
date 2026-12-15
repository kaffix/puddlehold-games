// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createController, type Controller } from '../game/controller';
import { createMpSession, type MpSession } from '../game/mpSession';
import { MAXW } from '../logic/config';
import { createBroadcastTransport } from './adapters/broadcast';
import { LINK_CODE, type MatchLink } from './match';

const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));
let clock = 2_000_000;
const now = () => clock;
const sessions: MpSession[] = [];
afterEach(async () => { await Promise.all(sessions.splice(0).map((s) => s.leave())); });

interface Side { c: Controller; mp: MpSession }
function side(role: 'host' | 'guest', code: string): Side {
  const c = createController({ seed: 1, biome: 'wald', hero: 'koch', waveIntervalSec: 0 });
  const links: MatchLink[] = [{ label: LINK_CODE, transport: createBroadcastTransport('race-') }];
  const mp = createMpSession(c, {
    role, code, links, now, autoTick: false, waveIntervalSec: 0,
    ...(role === 'host' ? { seed: 777, biome: 'sumpf', mode: 'race' as const, variants: { fog: true, traps: false, hunter: true } } : {}),
  });
  sessions.push(mp);
  return { c, mp };
}
async function rounds(h: Side, g: Side, k = 4): Promise<void> {
  for (let i = 0; i < k; i++) { clock += 250; h.mp.tick(); g.mp.tick(); await wait(); }
}

describe('Wettrennen', () => {
  it('Gast übernimmt Modus, Gebiet und Varianten des Hosts', async () => {
    const h = side('host', 'RACE'), g = side('guest', 'RACE');
    await rounds(h, g);
    for (const s of [h, g]) {
      expect(s.mp.match.mode).toBe('race');
      expect(s.c.state).toMatchObject({ seed: 777, biomeKey: 'sumpf', race: true, mp: true, variants: { fog: true, traps: false, hunter: true } });
    }
  });

  it('jeder startet Wellen selbst; wer zuerst alle Wellen schafft, gewinnt', async () => {
    const h = side('host', 'RAC2'), g = side('guest', 'RAC2');
    await rounds(h, g);
    h.c.chooseHero('zauberer'); g.c.chooseHero('ritter');
    // the host starts alone, without the ready handshake
    expect(h.mp.ready()).toBe(true);
    expect(h.c.state.phase).toBe('wave');
    expect(g.c.state.phase).toBe('build');
    // host clears the last wave first
    h.c.run((s) => { s.wave = MAXW; s.phase = 'build'; s.queue = []; s.enemies = []; });
    await rounds(h, g);
    expect(h.mp.match.result).toBe('win');
    expect(g.mp.match.result).toBe('lose');
  });
});
