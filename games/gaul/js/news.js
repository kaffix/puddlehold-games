// The town crier and the ballad singer (Ausrufer, Bänkelsänger, 13.11.2026). News is built
// from the world as it is: the player's wanted poster, who holds which quarter, the mail coach or
// the bailiff on the road, the latest deeds and the weather. In the saddle a ballad singer rides
// along; every kind of mount has its own station and the crier's news comes in between.
import { VILLAGES } from './world.js';
import { GANGS, WATCH } from './gangs.js';
import { RANKS } from './fame.js';
import { moritaten } from './legend.js';
import { landNo, land } from './lands.js';

export const STATION = { horse: 'race', pony: 'farm', donkey: 'farm', draft: 'farm', oxcart: 'farm', hay: 'farm', coach: 'court', post: 'court', vogt: 'court', raft: 'shanty', camel: 'race', camcart: 'farm', elephant: 'court', dhow: 'shanty', rickshaw: 'farm', gissha: 'court', sampan: 'shanty' };
export const BOUNTY = 25; // taler per fork on the wanted poster
export const DEED_KEEP = 240; // s a deed stays news
const BALLAD_EVERY = 22; // s between two lines in the saddle
const CRIER_EVERY = 9; // s between two calls of a crier you stand by

/** The station of the mount: boss horses sing their gang's song. */
export function station(h) {
  if (h.boss !== undefined || h.bossOf !== undefined) return 'gang';
  return STATION[h.kind || 'horse'] || 'race';
}

/** Everything worth calling out right now, as [text key, ...args], most urgent first. */
export function newsItems(g, weather) {
  const out = [];
  if (g.wanted > 0) out.push(['nWanted', g.wanted, g.wanted * BOUNTY]);
  if (g.riot) out.push(['nRiot', VILLAGES[g.riot.d].name]);
  for (const d of (g.deeds || []).slice().reverse()) {
    if (g.t - d.t > DEED_KEEP) break;
    if (d.type === 'sold') out.push(['nSold', ['coat_' + (d.coat || '')]]);
    else if (d.type === 'rob') out.push(['nRob', ['k_' + d.kind]]);
    else if (d.type === 'perk') out.push(['nPerk']);
    else if (d.type === 'riotWon') out.push(['nRiotWon', VILLAGES[d.d].name]);
    else if (d.type === 'legend') out.push(['nLegend', ['mt_' + d.key]]);
    else if (d.type === 'rank') out.push(['nRank', ['rank_' + RANKS[d.rank]]]);
    else if (d.type === 'band') out.push(['nBand']);
    else if (d.type === 'end') out.push(['nEnd_' + d.end]);
  }
  const owned = (g.turf || []).map((o, d) => [d, o]).filter(([, o]) => o !== WATCH);
  if (owned.length) {
    const [d, o] = owned[Math.floor(g.t / 30) % owned.length];
    out.push(['nTurf', VILLAGES[d].name, ['gang_' + GANGS[o].id]]);
  }
  if (g.travellers.some((t) => t.kind === 'post')) out.push(['nPost']);
  if (g.travellers.some((t) => t.kind === 'vogt')) out.push(['nVogt']);
  if (g.travellers.some((t) => t.kind === 'elephant')) out.push(['nElephant']);
  if (g.travellers.some((t) => t.kind === 'gissha')) out.push(['nGissha']);
  if (weather) out.push(['nWeather', weather]);
  out.push([landNo() ? 'nRumour_' + land().id : 'nRumour', Math.floor(g.t / 7)]);
  return out;
}

/** Resolves one item with T: arguments given as [key] are translated first. */
export function say(T, item) {
  const [key, ...args] = item;
  if (key.startsWith('nRumour')) { const list = T(key); return list[args[0] % list.length]; }
  return T(key, ...args.map((a) => (Array.isArray(a) ? T(a[0]) : a)));
}

/** The ballad singer: a line every so often while riding, its station's song or the news. */
export function balladStep(state, g, dt) {
  const h = g.player.horse;
  if (!h) { state.ballad = 0; return null; }
  if (state.ballad > 0) { state.ballad -= dt; return null; }
  state.ballad = BALLAD_EVERY;
  state.verse = (state.verse || 0) + 1;
  const st = station(h);
  // every third line is news
  if (state.verse % 3 === 0) return { who: 'crier', station: st, verse: state.verse };
  // every fourth a Moritat about the thief himself, once there is one to sing
  const mor = moritaten(g.legend);
  if (state.verse % 4 === 0 && mor.length) return { who: 'ballad', station: st, verse: state.verse, mor: mor[(state.verse / 4) % mor.length] };
  return { who: 'ballad', station: st, verse: state.verse, gang: h.boss ?? h.bossOf };
}

/** A crier calls when you stand close; the next call comes a little later. */
export function crierStep(state, g, criers, dt) {
  const p = g.player;
  const c = criers.find((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < 12 * 12);
  state.crier = Math.max(0, (state.crier || 0) - dt);
  if (!c || state.crier > 0) return null;
  state.crier = CRIER_EVERY;
  state.call = (state.call || 0) + 1;
  return c;
}
