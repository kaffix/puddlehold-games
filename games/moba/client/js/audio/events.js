// Game events -> sounds. Pure mapping on top of a SoundEngine, so it runs in tests too.
import { SOUNDS } from './catalog.js';

const IMPACT = { arrow: 'hit_arrow', taxArrow: 'hit_arrow', herb: 'hit_herb', orb: 'hit_orb', boulder: 'hit_boulder', vial: 'hit_vial', coin: 'hit_coin', note: 'hit_note', bottle: 'hit_bottle', scroll: 'hit_scroll' };
const MSG = {
  'msg.start': 'waveStart', 'msg.towerDown': 'barracksDown', 'msg.barracksDown': 'finalWave', 'msg.firstBlood': 'bossDown',
  'msg.streak3': 'artifact', 'msg.streak4': 'artifact', 'msg.streak5': 'artifact', 'msg.streak6': 'artifact', 'msg.streak7': 'artifact', 'msg.streak8': 'artifact',
  'msg.streakEnded': 'gardenCleared', 'msg.aegis': 'artifact', 'msg.aegisUsed': 'portalOpen', 'msg.trollGold': 'bossDown', 'msg.chickenDown': 'bossDown',
  'msg.trollAwake': 'bossWave', 'msg.chickenAwake': 'bossWave', 'msg.rune': 'castleUpgrade', 'msg.blessed': 'castleUpgrade',
  'msg.joined': 'playerJoined', 'msg.left': 'playerLeft',
};
const ANIMAL = { battleChicken: 'chickenSquawk', angryGoose: 'gooseHiss' };
// Hero types for the death sound; audio.js hands over the full list from the game data, so a
// new hero never falls back to the peasant's death.
const HERO_TYPES = new Set(['karl', 'hildegard', 'robin', 'jeanne', 'nostradamus', 'lancelot', 'glyphosat', 'papst', 'barde', 'kuschelbaer']);
export function setHeroTypes(types) {
  for (const t of types) HERO_TYPES.add(t);
}
export function deathSound(type, isBoss = () => false) {
  if (SOUNDS[`die_${type}`]) return `die_${type}`;
  if (isBoss(type)) return 'die_boss';
  if (HERO_TYPES.has(type)) return 'die_hero';
  return 'die_peasant';
}

// An fx event's sound: phase-specific "ability.fx" first (e.g. the meteor after its warning),
// then the ability itself, then the generic effect.
export function fxSound(e) {
  if (e.ab && SOUNDS[`${e.ab}.${e.n}`]) return `${e.ab}.${e.n}`;
  if (e.ab && SOUNDS[e.ab]) return e.ab;
  return SOUNDS[e.n] ? e.n : null;
}

// Turns simulation events into sounds on SoundEngine `se`; `me` is the local player id.
// opts: isBoss(type), onEnd() when the run is over, ownRelicPick() true right after our click.
export function playEvents(se, events, cam, me, opts = {}) {
  const { isBoss = () => false, onEnd = () => {}, ownRelicPick = () => false } = opts;
  if (!se.running || se.muted || !Array.isArray(events)) return;
  const heroId = se.hero?.id;
  const typeOf = (id) => (se.resolve && id !== undefined ? se.resolve(id)?.type : undefined);
  // Abilities that also sent an fx this tick already have their cast sound.
  const withFx = new Set();
  for (const e of events) if (e.k === 'fx' && e.ab) withFx.add(`${e.src}|${e.ab}`);
  const at = (e, extra) => ({ x: e.x, y: e.y, cam, ...extra });
  const mine = (e) => e.pid === undefined || e.pid === me;

  for (const e of events) {
    // One broken sound must never stop the snapshot handler.
    try {
      playEvent(se, e, { cam, me, heroId, typeOf, withFx, at, mine, isBoss, onEnd, ownRelicPick });
    } catch (err) {
      if (!playEvents.warned) { playEvents.warned = true; console.warn('audio event failed', e.k, err); }
    }
  }
}

function playEvent(se, e, { cam, me, heroId, typeOf, withFx, at, mine, isBoss, onEnd, ownRelicPick }) {
  switch (e.k) {
    case 'swing': se.playSound(`swing_${e.src}`, at(e)); break;
    case 'proj': {
      let name = `shoot_${e.src}`;
      if (e.p === 'taxArrow') name = 'taxShot';
      else if (e.p === 'coin' && e.src === 'papst' && e.d === 0.2) name = 'bagThrow';
      se.playSound(name, at(e, { prio: name === 'taxShot' || name === 'bagThrow' ? 2 : 1, vol: e.src === 'castle' ? 0.7 : 1 }));
      // The impact lands where and when the projectile arrives.
      if (IMPACT[e.p] && e.src !== 'castle') se.playSound(IMPACT[e.p], { x: e.tx, y: e.ty, cam, delay: e.d || 0, vol: 0.8, prio: 0 });
      break;
    }
    case 'fx': {
      const x = e.x ?? e.pts?.[0]?.[0], y = e.y ?? e.pts?.[0]?.[1];
      // A boss impact without its own key takes the sound of the telegraph it ends.
      const boss = !e.ab && (e.n === 'slam' || e.n === 'meteor') ? se.takePending(x, y) : null;
      const name = boss && SOUNDS[`${boss}.hit`] ? `${boss}.hit` : fxSound(e);
      const ty = typeOf(e.src);
      const prio = e.src === heroId || isBoss(ty) ? 2 : 1;
      if (name) se.playSound(name, { x, y, cam, prio, vol: e.src === heroId ? 1 : 0.85 });
      if (ANIMAL[ty] && e.ab?.startsWith('boss')) se.playSound(ANIMAL[ty], { x, y, cam, prio: 2 });
      break;
    }
    case 'tele': {
      const kind = se.addTelegraph(e);
      if (String(e.ab).startsWith('boss') && SOUNDS[e.ab] && !withFx.has(`${e.src}|${e.ab}`)) {
        se.playSound(e.ab, at(e, { prio: 2 }));
        if (SOUNDS[`${e.ab}.hit`]) se.addPending(e);
        break;
      }
      // Abilities that only draw a zone (no fx) get their cast sound here.
      if (!kind && e.ab && SOUNDS[e.ab] && !withFx.has(`${e.src}|${e.ab}`)) se.playSound(e.ab, at(e, { prio: e.src === heroId ? 2 : 1 }));
      break;
    }
    case 'death':
      // Castle and barracks have their own end and message sounds.
      if (e.ty === 'burg' || e.ty === 'barracks' || e.ty === 'tower' || e.ty === 'ward') break;
      if (heroId !== undefined && e.id === heroId) se.playSound('heroDown', { global: true, prio: 3 });
      else se.playSound(deathSound(e.ty, isBoss), at(e, { prio: isBoss(e.ty) ? 2 : 0, vol: isBoss(e.ty) ? 1 : 0.8 }));
      break;
    case 'buy':
      if (mine(e)) se.playSound(String(e.item).startsWith('tome') ? 'buyTome' : 'shopPurchase', { global: true, prio: 3 });
      break;
    case 'gold':
      if (e.pid === me) se.playSound(e.v < 0 ? 'goldLoss' : 'goldTick', { global: true, prio: e.v < 0 ? 2 : 1 });
      break;
    case 'err':
      if (e.pid === me) se.playSound('error', { global: true, prio: 3 });
      break;
    case 'draft':
      if (e.pid === me) se.playSound('relicDraft', { global: true, prio: 3 });
      break;
    case 'msg':
      // Our own relic pick already sounded on the card click.
      if (e.key === 'msg.relic' && ownRelicPick()) break;
      if (MSG[e.key]) se.playSound(MSG[e.key], { global: true, prio: 2, vol: 0.8 });
      break;
    case 'bark': {
      const [, ty, what] = String(e.key).split('.');
      if (ty === 'blackKnight') se.playSound('blackKnightBark', { global: true, prio: 2, vol: 0.8 });
      if (what === 'intro') se.playSound(ANIMAL[ty] || 'bossIntro', { global: true, prio: 2, vol: 0.8 });
      break;
    }
    case 'chat':
      se.playSound('chatPing', { global: true, prio: 2, vol: 0.8 });
      break;
    case 'hurt': {
      // Own hero hurt: at most every 0.35 s so steady fire does not drone; big blows always ring.
      if (e.pid !== me) break;
      const big = e.f >= 0.08 || e.tw;
      const now = se.G?.ctx.currentTime ?? Date.now() / 1000;
      if (!big && now - (se.hurtAt || -1) < 0.35) break;
      se.hurtAt = now;
      se.playSound(big ? 'heroHurtBig' : 'heroHurt', { global: true, prio: 2, vol: big ? 0.9 : 0.6 });
      break;
    }
    case 'castleHit':
      // Heard from anywhere, louder when the walls are crumbling; the bell rings when it gets serious.
      se.playSound('castleHit', { global: true, vol: 0.35 + (1 - e.hp) * 0.5, prio: 1 });
      if (e.hp < 0.5) se.playSound('castleBell', { global: true, vol: 0.6, prio: 2 });
      break;
    case 'end':
      onEnd();
      se.playSound(e.res === 'victory' ? 'victory' : 'defeat', { global: true, prio: 3 });
      break;
  }
}
