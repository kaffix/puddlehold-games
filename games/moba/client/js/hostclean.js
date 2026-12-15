// A host runs its own copy of the game, so a modified host could send markup in any string and
// the HUD builds parts of its HTML from snapshots. Free text is kept only where players type it
// (player names, chat, game name), keyed by the field and its parent; those are escaped or set as text
// where shown. Every other string must look like a key or id.
const FREE_TEXT = {
  '': new Set(['room', 'name']), // welcome and game rename
  h: new Set(['n']), // snapshot heroes
  ev: new Set(['name', 'text', 'a', 'b']), // chat and kill events
  p: new Set(['name', 'a', 'b']), // feed message params
};
const PLAIN = /^[\w.\-]{0,64}$/;
export function cleanFromHost(v, key = '', parent = null, depth = 0) {
  if (typeof v === 'string') return FREE_TEXT[parent]?.has(key) ? v.slice(0, 140) : PLAIN.test(v) ? v : '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || typeof v !== 'object') return typeof v === 'boolean' ? v : null;
  if (depth > 8) return null;
  if (Array.isArray(v)) return v.map((x) => cleanFromHost(x, key, parent, depth + 1));
  const out = {};
  for (const k of Object.keys(v)) if (k !== '__proto__') out[k] = cleanFromHost(v[k], k, key, depth + 1);
  return out;
}
