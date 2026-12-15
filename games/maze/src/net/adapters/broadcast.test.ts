// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createBroadcastApi, createBroadcastTransport } from './broadcast';
import type { Room } from '../transport';

const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const rooms: Room[] = [];
afterEach(async () => { await Promise.all(rooms.splice(0).map((r) => r.leave())); });

describe('BroadcastChannel-Adapter', () => {
  it('zwei Instanzen sehen sich und Presence', async () => {
    const tr = createBroadcastTransport();
    const a = await tr.connect('X1'), b = await tr.connect('X1');
    rooms.push(a, b);
    let seen = 0; a.onPeers(() => { seen++; });
    await a.setPresence({ v: 1, role: 'host', code: 'X1' });
    await wait();
    const other = b.peers().filter((p) => !p.isMe);
    expect(other).toHaveLength(1);
    expect(other[0].presence).toMatchObject({ role: 'host', code: 'X1' });
    expect(seen).toBeGreaterThan(0);
    expect(a.connected()).toBe(true);
  });
  it('null loescht Schluessel, Raeume sind getrennt, leave meldet ab', async () => {
    const tr = createBroadcastTransport();
    const a = await tr.connect('R1'), b = await tr.connect('R1'), c = await tr.connect('R2');
    rooms.push(a, b, c);
    await a.setPresence({ k: 1, j: 2 }); await a.setPresence({ k: null });
    await wait();
    expect(b.peers().find((p) => !p.isMe)?.presence).toEqual({ j: 2 });
    expect(c.peers().filter((p) => !p.isMe)).toHaveLength(0);
    await a.leave(); await wait();
    expect(a.connected()).toBe(false);
    expect(b.peers().filter((p) => !p.isMe)).toHaveLength(0);
  });
  it('zu grosse Presence wird abgelehnt', async () => {
    const a = await createBroadcastTransport().connect('BIG'); rooms.push(a);
    await expect(a.setPresence({ x: 'y'.repeat(5000) })).rejects.toMatchObject({ code: 'invalid_argument' });
  });

  describe('Vorraum und benannte Raeume', () => {
    it("Modus 'both': Vorraum und Raum sind getrennte Kanaele", async () => {
      const a = createBroadcastApi('both'), b = createBroadcastApi('both');
      const [ra, rb] = await Promise.all([a.join('irr-abcd'), b.join('irr-abcd')]);
      rooms.push(a.lobby!, b.lobby!, ra, rb);
      await a.lobby!.setPresence({ role: 'host' });
      await ra.setPresence({ role: 'named' });
      await wait();
      expect(b.lobby!.peers().find((p) => !p.isMe)?.presence).toEqual({ role: 'host' });
      expect(rb.peers().find((p) => !p.isMe)?.presence).toEqual({ role: 'named' });
    });
    it("Modus 'lobby': kein benannter Raum (not_permitted)", async () => {
      const a = createBroadcastApi('lobby'), b = createBroadcastApi('lobby');
      rooms.push(a.lobby!, b.lobby!);
      await expect(a.join('irr-abcd')).rejects.toMatchObject({ code: 'not_permitted' });
      await a.lobby!.setPresence({ x: 1 });
      await wait();
      expect(b.lobby!.peers().filter((p) => !p.isMe)).toHaveLength(1);
    });
    it("Modus 'named': kein Vorraum, Raum funktioniert", async () => {
      const a = createBroadcastApi('named'), b = createBroadcastApi('named');
      expect(a.lobby).toBeNull();
      const [ra, rb] = await Promise.all([a.join('irr-wxyz'), b.join('irr-wxyz')]);
      rooms.push(ra, rb);
      await ra.setPresence({ y: 2 });
      await wait();
      expect(rb.peers().find((p) => !p.isMe)?.presence).toEqual({ y: 2 });
    });
  });
});
