// Word filter for public names (high score nicknames, room codes). Multilingual on purpose:
// players come from everywhere, and the list is public on puddlehold.com.
// Matching runs on folded forms: lower case, accents stripped, separators dropped, digits read as
// letters (leetspeak) or dropped, and repeated letters collapsed, so "F_u-u-u-k" or "H1tl3r" match too.

// Blocked anywhere inside a name. Only words that rarely sit inside harmless words.
const ANYWHERE = [
  // Nazi and hate
  'hitler', 'adolf', 'nazi', 'siegheil', 'heilhitler', 'nsdap', 'auschwitz', 'holocaust', 'gaskammer', 'zyklonb',
  'judensau', 'judenraus', 'whitepower', 'whitepride', 'kukluxklan', 'nigg', 'neger', 'kanake', 'kanack', 'zigeuner',
  'faggot', 'schwuchtel', 'tranny', 'retard', 'spast', 'missgeburt', 'behindert', 'raghead', 'towelhead', 'wetback',
  // English
  'fuck', 'fcuk', 'phuck', 'motherf', 'cunt', 'bitch', 'biatch', 'slut', 'whore', 'rape', 'rapist', 'porn', 'pussy',
  'penis', 'vagina', 'dildo', 'blowjob', 'handjob', 'jizz', 'wanker', 'wanking', 'twat', 'bollock', 'asshole',
  'arsehole', 'dumbass', 'jackass', 'shit', 'bastard', 'douche', 'cumshot', 'titties', 'clitoris', 'orgasm', 'hentai',
  'pedophil', 'paedophil', 'idiot', 'stupid', 'horny',
  // German
  'fick', 'hure', 'nutte', 'arsch', 'fotze', 'wichser', 'wichse', 'wixer', 'schlampe', 'scheiss', 'scheis', 'kacke',
  'pisser', 'pissnelke', 'titten', 'sperma', 'bumsen', 'mistkerl', 'drecksau', 'trottel', 'dummkopf', 'blodmann',
  'bloedmann', 'spacko',
  // French
  'merde', 'putain', 'salope', 'connard', 'connasse', 'encule', 'batard', 'niquetamere', 'tapette', 'couille',
  // Spanish
  'mierda', 'cabron', 'pendejo', 'gilipollas', 'joder', 'follar', 'culero', 'maricon', 'chinga', 'hijoputa',
  // Italian, Portuguese
  'cazzo', 'stronzo', 'fanculo', 'puttana', 'minchia', 'coglion', 'frocio', 'merda', 'caralho', 'buceta', 'arrombad',
  // Dutch, Nordic
  'kanker', 'klootzak', 'godverdomme', 'jaevla',
  // Polish, Czech, Hungarian, Russian and other Slavic (Latin spelling)
  'kurw', 'kurva', 'pierdol', 'jebac', 'jebem', 'jebat', 'yebat', 'pizd', 'blyat', 'blyad', 'bljad', 'mudak', 'pidor',
  'pidar', 'prdel', 'bazdmeg',
  // Turkish
  'orospu', 'siktir', 'sikerim', 'yarrak', 'amcik', 'aminakoy',
  // Arabic, Persian, Hindi/Urdu, Greek (Latin spelling)
  'sharmout', 'sharmut', 'charmout', 'kahba', 'qahba', 'kosomak', 'kusomak', 'koskesh', 'kosekesh', 'madarjende',
  'chutiya', 'chutia', 'madarchod', 'bhenchod', 'behenchod', 'bhosd', 'malaka',
];

// Blocked only as a whole name or a whole part of one ("Ass", "Dick_7", "BigAss"), because they
// also sit inside ordinary words (class, Dickens, Essex, Schwanken, Computadora).
const WHOLE = [
  'heil', 'ss', 'hh', 'kkk', 'wpww',
  'ass', 'dick', 'cock', 'anal', 'anus', 'tits', 'cum', 'sex', 'sexy', 'xxx', 'fag', 'fags', 'dyke', 'hoe',
  'hoes', 'spic', 'gook', 'paki', 'kike', 'chink', 'prick', 'wank', 'fuk', 'fck', 'phuk', 'milf', 'boob', 'boobs',
  'nude', 'nudes', 'clit', 'moron', 'loser', 'piss', 'pedo',
  'schwanz', 'muschi', 'bums', 'depp', 'mongo',
  'pute', 'puta', 'puto', 'ntm', 'polla', 'verga', 'marica', 'zorra', 'troia', 'figa', 'porra', 'viado',
  'kut', 'hoer', 'lul', 'fitta', 'kuk', 'faen', 'geci', 'pula', 'muie', 'debil',
  'suka', 'cyka', 'huy', 'khuy', 'xuy', 'ebat', 'chuj',
  'amk', 'sik', 'ibne', 'yarak',
  'kos', 'kir', 'zebi', 'zebbi', 'ayre', 'ayri', 'jende', 'jendeh', 'gandu',
];

// Hate codes in digits. 88 or 18 alone are too common (birth years, ages), so only with a hate prefix.
const CODES = /1488|(hh|ss|sieg|heil|nazi|wp|ah|kkk)(14|18|88)|(14|18|88)(hh|ss)/;

// Harmless words that contain a blocked one; cut out before matching (folded spelling).
const HARMLESS = [
  'marsch', 'barsch', 'harsch', 'scunthorpe', 'shitake', 'shiitake', 'grape', 'drape', 'trape', 'scrape', 'rapese',
  'therapist', 'schwarzenegger', 'schwarzeneger',
];
// Given names that contain a blocked word; harmless only as a whole part of a name.
const HARMLESS_NAMES = ['nazim', 'nazir', 'nazif', 'nazifa', 'nazira'];

const FOLD = { 'ß': 'ss', 'æ': 'ae', 'ø': 'o', 'œ': 'oe', 'þ': 'th', 'ð': 'd' };
// Digits and look-alike symbols as letters. 1 can be i or l, so both readings are tried.
const LEET_A = { 0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g', '@': 'a', '$': 's', '!': 'i' };
const LEET_B = { ...LEET_A, 1: 'l', 6: 'b', 9: 'q' };

export function fold(s) {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ßæøœþð]/g, (c) => FOLD[c]);
}

const collapse = (s) => s.replace(/(.)\1+/g, '$1');
const leet = (s, map) => s.replace(/[0-9@$!]/g, (c) => map[c]);
const letters = (s) => s.replace(/[^a-z]/g, '');
const cutHarmless = (s) => HARMLESS.reduce((acc, w) => (w ? acc.split(w).join('') : acc), s);

// Readings of one piece of text: digits as letters (two ways) and digits dropped.
function readings(raw) {
  const f = fold(raw);
  return [...new Set([letters(leet(f, LEET_A)), letters(leet(f, LEET_B)), letters(f)])].filter(Boolean);
}

const ANY_C = ANYWHERE.map(collapse);
const WHOLE_SET = new Set(WHOLE);
const WHOLE_C = new Set(WHOLE.map(collapse));

function anywhereHit(s) {
  const c = collapse(s);
  for (let i = 0; i < ANYWHERE.length; i++) {
    if (s.includes(ANYWHERE[i])) return true;
    // Collapsed check only where collapsing keeps the word distinctive ("kkk" would become "k").
    if (ANY_C[i].length >= 4 && c.includes(ANY_C[i])) return true;
  }
  return false;
}

// A stretched word ("Asss", "Seeex") counts as the word itself.
const wholeHit = (s) => WHOLE_SET.has(s) || (collapse(s) !== s && WHOLE_C.has(collapse(s)));

// True when a public name contains an offensive word in any of the covered languages.
export function isOffensive(name) {
  if (typeof name !== 'string') return false;
  const raw = name.normalize('NFKC');
  if (CODES.test(fold(raw).replace(/[^a-z0-9]/g, ''))) return true;
  // Whole name and each part: split on separators, on lower-to-upper case changes and between letters and digits.
  const parts = raw.replace(/([a-zß-ÿ])([A-ZÀ-Þ])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean);
  const pieces = new Set([raw, ...parts]);
  for (const p of parts) for (const q of p.split(/(?<=[0-9])(?=[^0-9])|(?<=[^0-9])(?=[0-9])/)) pieces.add(q);
  for (const p of pieces) if (!/^[0-9]+$/.test(p)) for (const r of readings(p)) if (wholeHit(r)) return true;
  const rest = parts.filter((p) => !HARMLESS_NAMES.includes(letters(fold(p)))).join(' ');
  for (const r of readings(rest)) if (anywhereHit(cutHarmless(r))) return true;
  return false;
}
