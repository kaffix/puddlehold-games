/* Helden: Werte, Erfahrung, Fähigkeiten F1/F2/Passiv, Bewegung (aus reference/legacy.html) */
import { AURA_R, HEROES, HMAX, LIVES_MAX, SKMAX, W, type HeroDef, type HeroKind } from './config';
import { heroPathTo } from './path';
import { emit, err, fx, msg, sound, txt, type Enemy, type GameState, type SkillKey } from './state';
import { strike } from './sim';

export function HD(s: GameState): HeroDef { return HEROES[s.hero.kind]; }
export function xpNeed(l: number): number { return Math.round(22 * Math.pow(1.5, l - 1)); }
export function hBase(s: GameState): number { return 8 + 4 * (s.hero.lvl - 1); }
export function hDmg(s: GameState): number { const h = s.hero; return hBase(s) * HD(s).dmg * (1 + 0.3 * h.sk.str) * (h.rageT > 0 ? 1.3 : 1) * (1 + (s.zaun?.mods.heroDmg ?? 0)); }
export function hSpeed(s: GameState): number { return HD(s).speed * (1 + 0.12 * s.hero.sk.spd); }
export function hCd(s: GameState): number { const h = s.hero; return HD(s).cd / (1 + 0.12 * h.sk.spd) / (h.rageT > 0 ? 2 : 1); }
export function hRange(s: GameState): number { return HD(s).range; }

export type AbilitySlot = 'a1' | 'a2';
export interface AbilityStats {
  cd: number; dmg?: number; rad?: number; reach?: number; stun?: number; count?: number; dur?: number; dps?: number; gold?: number;
}
/** Werte der beiden Fähigkeiten, je nach Held und Stufe (AB) */
export function AB(s: GameState, slot: AbilitySlot): AbilityStats {
  const h = s.hero, n = Math.max(1, h.sk[slot]), b = hBase(s), k = h.kind;
  if (k === 'zauberer') {
    if (slot === 'a1') return { dmg: b * (1.5 + 0.6 * n), rad: 1.8 + 0.25 * n, cd: 16 - 1.6 * n };
    return { dmg: b * (2.5 + 0.8 * n), rad: 1.3 + 0.2 * n, cd: 14 - 1.2 * n, reach: 5 };
  }
  if (k === 'ritter') {
    if (slot === 'a1') return { dmg: b * (2.4 + 0.8 * n), rad: 1.5 + 0.15 * n, cd: 12 - 1.2 * n };
    return { dmg: b * (2 + 0.7 * n), rad: 1.3, stun: 1 + 0.25 * n, cd: 18 - 1.5 * n, reach: 5 };
  }
  if (k === 'amazone') {
    if (slot === 'a1') return { dmg: b * (1.3 + 0.4 * n), count: 2 + n, cd: 12 - 1.2 * n, reach: 4 };
    return { dur: 3 + n, cd: 20 - 1.6 * n };
  }
  if (slot === 'a1') return { dps: b * (0.5 + 0.25 * n), rad: 1.8 + 0.25 * n, cd: 14 - 1.3 * n };
  return { gold: 10 + 6 * n, cd: 45 - 4 * n };
}

export function nearHero(s: GameState, x: number, y: number): boolean { const h = s.hero; return Math.hypot(x - h.x, y - h.y) <= AURA_R; }
export function strongestIn(s: GameState, r: number): Enemy | null {
  const h = s.hero;
  let best: Enemy | null = null, bh = -1;
  for (const e of s.enemies) {
    if (e.dead || Math.hypot(e.x - h.x, e.y - h.y) > r) continue;
    if (e.hp > bh) { bh = e.hp; best = e; }
  }
  return best;
}

/** Held wählen (choose) */
export function choose(s: GameState, k: HeroKind): void {
  s.hero.kind = k; s.picking = false;
  sound(s, 'levelup');
  emit(s, { type: 'banner', title: txt('banner.heroGo', { hero: txt('hero.' + k) }), sub: txt('biome.' + s.biomeKey) });
  msg(s, txt('info.build'));
}

export function addXp(s: GameState, n: number): void {
  const h = s.hero;
  if (h.lvl >= HMAX) return;
  h.xp += n;
  while (h.lvl < HMAX && h.xp >= xpNeed(h.lvl)) {
    h.xp -= xpNeed(h.lvl); h.lvl++; h.sp++;
    msg(s, txt('msg.levelUp', { hero: txt('hero.' + h.kind), n: h.lvl }));
    sound(s, 'levelup');
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.5, color: '#f2c14e', r: 1.3 });
    emit(s, { type: 'levelUp', lvl: h.lvl });
  }
  if (h.lvl >= HMAX) h.xp = 0;
}

export function skillUp(s: GameState, k: SkillKey): boolean {
  const h = s.hero;
  if (h.sp < 1 || h.sk[k] >= SKMAX) return false;
  h.sp--; h.sk[k]++;
  sound(s, 'upgrade');
  return true;
}

/** Ziel für den Helden setzen (setGoal) */
export function setGoal(s: GameState, x: number, y: number): boolean {
  const h = s.hero, p = heroPathTo(s.grid, h.tx, h.ty, x, y);
  if (!p) { err(s, txt('err.noPath')); return false; }
  h.path = p; h.goal = { x, y };
  sound(s, 'click');
  return true;
}
export function repath(s: GameState): void {
  const h = s.hero;
  if (!h.goal) return;
  const p = heroPathTo(s.grid, h.tx, h.ty, h.goal.x, h.goal.y);
  if (p) h.path = p; else { h.path = []; h.goal = null; }
}

/** F1 (a1) / F2 (a2) auslösen (useAbility); false = nicht ausgelöst */
export function useAbility(s: GameState, slot: AbilitySlot): boolean {
  const h = s.hero, k = h.kind, cdKey = slot === 'a1' ? 'cd1' : 'cd2';
  if (s.over || s.picking || s.zaun?.cards || h[cdKey] > 0 || h.sk[slot] < 1) return false;
  const a = AB(s, slot);
  if (k === 'zauberer' && slot === 'a1') {
    sound(s, 'hero_shock');
    for (const e of s.enemies) {
      if (e.dead || Math.hypot(e.x - h.x, e.y - h.y) > a.rad!) continue;
      strike(s, e, a.dmg!, true);
      if (!e.dead) { e.slowF = e.slowT > 0 ? Math.min(e.slowF, 0.5) : 0.5; e.slowT = Math.max(e.slowT, 2); }
    }
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.45, color: '#8ec5ff', r: a.rad! });
  } else if (k === 'zauberer') {
    const best = strongestIn(s, a.reach!);
    if (!best) { err(s, txt('err.noEnemy')); return false; }
    s.shots.push({ x: h.x, y: h.y, tx: best.x, ty: best.y, target: best, type: 'feuer', dmg: a.dmg!, rad: a.rad!, spd: 6.5, hero: true, d0: Math.max(0.5, Math.hypot(best.x - h.x, best.y - h.y)) });
    sound(s, 'hero_fire');
  } else if (k === 'ritter' && slot === 'a1') {
    sound(s, 'wirbel');
    for (const e of s.enemies) {
      if (!e.dead && Math.hypot(e.x - h.x, e.y - h.y) <= a.rad!) strike(s, e, a.dmg!, true);
    }
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.35, color: '#ffffff', r: a.rad! });
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.5, color: '#c9d1d9', r: a.rad! * 0.6 });
  } else if (k === 'ritter') {
    let best: Enemy | null = null, bh = -1;
    for (const e of s.enemies) {
      if (e.dead || e.fly || Math.hypot(e.x - h.x, e.y - h.y) > a.reach!) continue;
      const cx = Math.round(e.x), cy = Math.round(e.y);
      if (s.grid[cy * W + cx]) continue;
      if (e.hp > bh) { bh = e.hp; best = e; }
    }
    if (!best) { err(s, txt('err.noGround')); return false; }
    fx(s, { kind: 'slash', x: h.x, y: h.y, tx: best.x, ty: best.y, max: 0.25, color: '#f0c867' });
    h.x = h.tx = Math.round(best.x); h.y = h.ty = Math.round(best.y); h.path = []; h.goal = null;
    sound(s, 'ansturm');
    for (const e of s.enemies) {
      if (e.dead || e.fly || Math.hypot(e.x - h.x, e.y - h.y) > a.rad!) continue;
      strike(s, e, a.dmg!, true);
      if (!e.dead) e.stunT = Math.max(e.stunT || 0, a.stun!);
    }
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.4, color: '#f0c867', r: a.rad! });
  } else if (k === 'amazone' && slot === 'a1') {
    const list: Array<{ e: Enemy; d: number }> = [];
    for (const e of s.enemies) {
      const dd = Math.hypot(e.x - h.x, e.y - h.y);
      if (!e.dead && dd <= a.reach!) list.push({ e, d: dd });
    }
    if (!list.length) { err(s, txt('err.noEnemy')); return false; }
    list.sort((p, q) => q.e.hp - p.e.hp);
    for (let i = 0; i < a.count!; i++) {
      const it = list[i % list.length]!, tg = it.e;
      s.shots.push({ x: h.x, y: h.y - 0.1 * i, tx: tg.x, ty: tg.y, target: tg, type: 'spear', dmg: a.dmg!, spd: 10 + i, hero: true, d0: Math.max(0.5, it.d) });
    }
    sound(s, 'hagel');
  } else if (k === 'amazone') {
    h.rageT = a.dur!;
    sound(s, 'rausch');
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.5, color: '#d1453b', r: 1.2 });
  } else if (k === 'koch' && slot === 'a1') {
    sound(s, 'pfeffer');
    for (const e of s.enemies) {
      if (e.dead || Math.hypot(e.x - h.x, e.y - h.y) > a.rad!) continue;
      e.slowF = e.slowT > 0 ? Math.min(e.slowF, 0.55) : 0.55; e.slowT = Math.max(e.slowT, 3);
      e.poisonT = 4; e.poisonDps = Math.max(e.poisonDps, a.dps!);
    }
    fx(s, { kind: 'cloud', x: h.x, y: h.y, max: 1.2, color: '#d1453b', r: a.rad! });
  } else {
    // Zaunwacht caps the lives (ZAU-06); classic Maze keeps the old feast
    s.lives = s.zaun ? Math.min(LIVES_MAX, s.lives + 1) : s.lives + 1; s.gold += a.gold!;
    sound(s, 'festmahl');
    fx(s, { kind: 'ring', x: h.x, y: h.y, max: 0.6, color: '#f0c867', r: 1.4 });
    msg(s, txt('msg.feast', { gold: a.gold! }));
  }
  h[cdKey] = a.cd * (1 - (s.zaun?.mods.heroCd ?? 0));
  return true;
}

/** Normalangriff (heroAttack): Nahkampf trifft sofort, sonst Geschoss */
export function heroAttack(s: GameState, bt: Enemy, bd: number): void {
  const h = s.hero, H0 = HD(s);
  if (H0.atk === 'melee') {
    fx(s, { kind: 'slash', x: h.x, y: h.y, tx: bt.x, ty: bt.y, max: 0.14, color: H0.fx! });
    strike(s, bt, hDmg(s), true);
  } else {
    s.shots.push({ x: h.x, y: h.y, tx: bt.x, ty: bt.y, target: bt, type: H0.atk as 'bolt' | 'spear', dmg: hDmg(s), spd: H0.atk === 'spear' ? 11 : 9, hero: true, d0: Math.max(0.5, bd) });
  }
  sound(s, H0.snd);
}
