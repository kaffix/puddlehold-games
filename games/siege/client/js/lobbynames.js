// Funny default names for new multiplayer games. The name is public (game menus and
// puddlehold.com), so players get a harmless suggestion; free text is filtered by the worker.
const DE_ADJ = ['Matschige', 'Lauwarme', 'Wackelige', 'Ranzige', 'Muffige', 'Schiefe', 'Feuchte', 'Klapprige',
  'Verbeulte', 'Quietschende', 'Rostige', 'Schlammige', 'Neblige', 'Löchrige', 'Wilde', 'Brummige', 'Heilige',
  'Vergessene', 'Krumme', 'Fröhliche'];
const DE_NOUN = ['Mühle', 'Pfütze', 'Zugbrücke', 'Taverne', 'Kapelle', 'Burg', 'Scheune', 'Schänke', 'Festung',
  'Kutsche', 'Hütte', 'Wiese', 'Gans', 'Kuh', 'Mauer', 'Zinne', 'Bastion', 'Suppe', 'Trutzburg', 'Rübe'];
const EN_ADJ = ['Muddy', 'Lukewarm', 'Wobbly', 'Rancid', 'Musty', 'Crooked', 'Soggy', 'Rickety', 'Dented',
  'Squeaky', 'Rusty', 'Sloppy', 'Foggy', 'Leaky', 'Wild', 'Grumpy', 'Holy', 'Forgotten', 'Bent', 'Jolly'];
const EN_NOUN = ['Mill', 'Puddle', 'Drawbridge', 'Tavern', 'Chapel', 'Castle', 'Barn', 'Alehouse', 'Fortress',
  'Cart', 'Hut', 'Meadow', 'Goose', 'Cow', 'Wall', 'Turnip', 'Bastion', 'Soup', 'Keep', 'Moat'];

const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];

// lang: 'de' | 'en'. rnd: () => [0, 1), injectable for tests.
export function randomRoomName(lang = 'de', rnd = Math.random) {
  return lang === 'en' ? `${pick(EN_ADJ, rnd)} ${pick(EN_NOUN, rnd)}` : `${pick(DE_ADJ, rnd)} ${pick(DE_NOUN, rnd)}`;
}

// Same rule as the worker (Latin letters, digits, space and ' ! ? . , & -; 2-24 chars). The word
// filter itself runs on the worker; this only keeps obviously invalid input out of the request.
const NAME_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ '!?.,&-]{1,23}$/;
export function cleanRoomName(s) {
  const v = String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 24).trim();
  return NAME_RE.test(v) ? v : null;
}

// Hidden technical room id (PeerJS id part, join links). Digits only, so it can never spell a word.
export function randomRoomId(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(8);
  cryptoObj.getRandomValues(b);
  return [...b].map((x) => String(x % 10)).join('');
}
