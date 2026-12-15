// Pfützenschlucker rules without the DOM (X-19), shared by gulp.js and test/gulp.test.js:
// growth and the bots' cap, swallowing, the size a swallowed puddle comes back with, the host's
// check of a guest's move, puddle ids, names and return keys.
import { cleanName } from '../js/peer.js';
import { cleanRoomName } from '../js/lobbynames.js';

export const R0 = 14; // start radius (half width of the water, world units)
export const EDIBLE = 0.75; // a puddle swallows things up to this share of its radius
export const EAT_RATIO = 1.15; // and other puddles once it is this much bigger
export const PUDDLE_GAIN = 0.5; // share of a swallowed puddle's area the winner gets
// PS-03: a swallowed puddle comes back with this share of its old radius (never below the start),
// so one mistake late in a round does not end it for that player
export const COMEBACK = 0.4;
export const MAX_ROUND = 600; // safety net: after ten minutes the biggest puddle wins
export const HURRY_SEC = 60; // last minute: red clock and a tick (PS-10)
export const AWAY_SEC = 12; // a puddle whose player dropped out waits this long for them

// Bots stop growing just below castle size: they cannot take it, and an endless bot would
// otherwise swallow the whole meadow before any player gets there.
export const botCapArea = (keepSize) => (keepSize / EDIBLE * 0.95) ** 2;
// a bot at its cap gains nothing from hunting, so it stops chasing other puddles (PS-03)
export const botFull = (area, keepSize) => area >= botCapArea(keepSize) * 0.98;
export function grownArea(area, add, bot, keepSize) {
  const a = area + Math.max(0, add);
  return bot ? Math.min(a, botCapArea(keepSize)) : a;
}
export const canEatThing = (r, size) => size <= r * EDIBLE;
// a thing goes down once the puddle covers it
export const thingInside = (r, size, d) => d < r - size * 0.3;
// Bots neither hunt nor swallow puddles under this share of their own radius (PS-03): a player
// who fell back must not be wiped out again by a giant bot rolling over them by chance.
export const BOT_PREY = 0.35;
export const botPrey = (a, b) => !a.bot || b.r > a.r * BOT_PREY;
// a swallows b: both on the meadow, b not protected, a clearly bigger and over b's middle
export const canEatPuddle = (a, b, d) => a !== b && !a.dead && !b.dead && !(b.safe > 0)
  && a.r >= b.r * EAT_RATIO && d < a.r - b.r * 0.4 && botPrey(a, b);
export const comebackR = (r) => Math.max(R0, r * COMEBACK);
export const speedOf = (r, skill = 1) => (60 + r * 1.2) * skill;

// PS-06: how far the host lets a guest's puddle move between two of its messages: what it can
// flow in that time, with some slack for jitter that also grows with the time, so many small
// messages add up to no more than a few big ones.
export const moveSlack = (speed, dt) => (speed * 1.5 + 180) * Math.max(0, dt);
export function clampMove(x, y, tx, ty, speed, dt) {
  const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy), lim = moveSlack(speed, dt);
  const k = d > lim ? lim / d : 1;
  return [x + dx * k, y + dy * k];
}

// Ids: the next free one above every puddle in the list (PS-04: a bot added after a host change
// must never get the id of a puddle that is already there).
export const nextId = (list, floor = 1) => list.reduce((m, p) => Math.max(m, (p.id | 0) + 1), floor);
// keeps the first entry of every id
export function uniqueIds(list, idOf = (p) => p.id) {
  const seen = new Set();
  return list.filter((p) => { const id = idOf(p); if (seen.has(id)) return false; seen.add(id); return true; });
}

// PS-13: other players' names pass the lobby's name rule (js/lobbynames.js) or show a default.
export function shownName(raw, fallback) {
  return cleanRoomName(cleanName(raw)) || fallback;
}

// PS-06/PS-12: a player gets their puddle back with a random key kept in the tab (sessionStorage);
// the roster only carries its hash (tag), so every browser can check a claim after a host change
// and nobody can guess their way into someone else's puddle.
export const KEY_RE = /^[0-9a-f]{32}$/;
export function newKey(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(16);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export async function tagOf(key, cryptoObj = globalThis.crypto) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return null;
  const d = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(`gulp:${key}`));
  return [...new Uint8Array(d)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const TAG_RE = /^[0-9a-f]{24}$/;

// PS-02: a player who started against bots while the connection was still coming up brings
// their puddle along, but never more than half the size the castle needs.
export const carryR = (r, keepSize) => (Number.isFinite(r) ? Math.max(R0, Math.min(r, keepSize / EDIBLE * 0.5)) : R0);

// PS-03: once the bots sit at their cap, a player who is still small rarely gets past them. From
// LATE_SEC on, a round in which no player has reached LATE_SHARE of castle size gets its last
// minute instead of running on for ten.
export const LATE_SEC = 240;
export const LATE_SHARE = 0.5;
export function roundEnd(end, elapsed, bestHumanR, keepSize) {
  if (elapsed >= LATE_SEC && bestHumanR < keepSize / EDIBLE * LATE_SHARE) return Math.min(end, elapsed + HURRY_SEC);
  return end;
}

// PS-10: the warning in the last minute: seconds left at which the tick sounds
export const hurry = (elapsed, end = MAX_ROUND) => end - elapsed <= HURRY_SEC;
export function tickDue(before, after, end = MAX_ROUND) {
  const a = end - before, b = end - after;
  for (let left = Math.floor(a); left > b; left--) if (left > 0 && (left <= 10 || (left <= HURRY_SEC && left % 10 === 0))) return true;
  return false;
}
