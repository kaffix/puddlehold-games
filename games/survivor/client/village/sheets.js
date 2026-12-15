// Sprite sheets of a phone game (scripts/make-phone-sheets.py), loaded by group and cut into one
// canvas per sprite, so the rest of the game keeps drawing "an image" by key. A group that fails
// to load is retried a few times, later; until then its sprites are simply missing and the game
// shows "Loading ..." where it needs one. Shared by Idle-Dorf and Pfützenschlucker.
const RETRIES = 3, RETRY_MS = 8000;

export const saveData = () => !!navigator.connection?.saveData;

// onLoad(group) runs when a group has arrived, however it was started (want, load, retry).
export function createSprites(SHEETS, SPRITES, base = 'img/', onLoad = null) {
  const img = {};                       // key -> canvas, once its sheet is in
  const groupOf = {};                   // sheet id -> group
  const sheets = {};                    // group -> [sheet ids]
  for (const [id, s] of Object.entries(SHEETS)) { groupOf[id] = s.group; (sheets[s.group] ||= []).push(id); }
  const keyGroup = (key) => (SPRITES[key] ? groupOf[SPRITES[key][0]] : null);
  const groups = {};                    // group -> { p: promise, state, tries, at }

  function cut(id, im) {
    for (const [key, [sid, x, y, w, h]] of Object.entries(SPRITES)) {
      if (sid !== id) continue;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, w, h);
      img[key] = c;
    }
  }
  const fetchSheet = (id) => new Promise((res) => {
    const im = new Image();
    im.onload = () => { try { cut(id, im); res(true); } catch { res(false); } };
    im.onerror = () => res(false);
    im.src = base + SHEETS[id].file;
  });

  // Starts (or returns) the load of a group; resolves true when all its sheets are in.
  function load(group) {
    const g = (groups[group] ||= { p: null, state: 'idle', tries: 0, at: 0 });
    if (g.state === 'loading' || g.state === 'done') return g.p;
    if (g.state === 'failed' && (g.tries > RETRIES || performance.now() - g.at < RETRY_MS)) return g.p;
    g.state = 'loading'; g.tries++;
    g.p = Promise.all((sheets[group] || []).map(fetchSheet)).then((r) => {
      g.state = r.every(Boolean) ? 'done' : 'failed';
      g.at = performance.now();
      if (g.state === 'done') { try { onLoad?.(group); } catch { /* a bad callback must not fail the load */ } }
      return g.state === 'done';
    });
    return g.p;
  }
  // the sprite is needed now: start its group if nobody did (cheap to call every frame)
  const want = (key) => { const g = keyGroup(key); if (g && !img[key]) load(g); };
  return {
    img,
    load,
    want,
    keyGroup,
    // 'done' | 'loading' | 'failed' | 'idle'
    state: (group) => groups[group]?.state || 'idle',
    // true while the sprite is on its way (not failed for good)
    pending: (key) => { const g = keyGroup(key); return !!g && !img[key] && (groups[g]?.state !== 'failed' || groups[g].tries <= RETRIES); },
    size: (key) => (SPRITES[key] ? [SPRITES[key][3], SPRITES[key][4]] : null),
  };
}
