/* Simulation: ein Zeitschritt, Wellen, Treffer, Gold/Leben (aus reference/legacy.html, "Simulation") */
import { AURA_R, CREEPS, EXIT, H, MAXW, SPAWN, TYPES, W } from './config';
import { nextCell } from './path';
import { creepTitle, drainEvents, emit, fx, msg, sound, txt, type Enemy, type GameState, type Shot, type SimEvent } from './state';
import { makeWave, mixWave, spawnGap, type EnemyDef } from './waves';
import { addXp, hCd, heroAttack, hRange, hSpeed } from './hero';
import { cdOf, dmgOf, rangeOf, slowDur, slowLeft, splashRad, towerAt } from './towers';
import type { Rng } from './map';
import { canSee, computeLight, floorSpeed, hunterOf, HUNTER_FROM, moveHunter, spikeDps, spikesUp, toggleGate } from './variants';
import { repath } from './hero';
import { FIELD_HP, armorCut, foeSpeedMul, goldMul, makeZaunWave, maxWave, offerCards, pathLen, thornDps } from './zaun';

/** Restweg eines Gegners bis zur Burg (Zielwahl der Türme) */
export function remaining(s: GameState, e: Enemy): number {
  if (e.hunt) return 1e6; // towers shoot the hunter only when nothing else is in range
  if (e.fly) return Math.hypot(e.x - EXIT.x, e.y - EXIT.y);
  return s.D[e.ty * W + e.tx]! + Math.hypot(e.x - e.tx, e.y - e.ty);
}

/** Nächste Welle starten; extra = geschickte Creeps des Gegners (oppSends) */
export function startWave(s: GameState, extra: EnemyDef[] = []): boolean {
  if (s.over || s.phase !== 'build' || s.picking || s.zaun?.cards) return false;
  s.wave++;
  const w = s.zaun ? makeZaunWave(s.wave, s.seed, FIELD_HP[s.zaun.field]) : makeWave(s.wave, s.biomeKey);
  if (extra.length) w.list = mixWave(w.list, extra);
  s.queue = w.list;
  s.spawnGap = spawnGap(w.list[0]!);
  s.spawnT = 0;
  s.phase = 'wave';
  sound(s, 'wave_start');
  const title = creepTitle(w.kind, s.biomeKey);
  emit(s, { type: 'banner', title: txt('banner.wave', { n: s.wave }), sub: extra.length ? txt('banner.waveExtra', { title, n: extra.length }) : title });
  if (s.mp) s.ready = 0;
  if (s.variants.hunter && s.wave >= HUNTER_FROM) spawnHunter(s);
  // ravens mixed into a ground wave are announced as well (ZAU-09)
  const fly = w.list.some((e) => e.fly);
  msg(s, txt(fly ? 'msg.waveFly' : 'msg.wave', { n: s.wave, title }));
  emit(s, { type: 'waveStart', wave: s.wave, kind: w.kind, extra: extra.length, ...(fly ? { fly } : {}) });
  return true;
}

/** Hunter variant: one hunter per wave from the gate; it chases the hero and leaves when the wave is over */
export function spawnHunter(s: GameState): Enemy {
  const st = hunterOf(s.wave);
  const e: Enemy = {
    x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, hp: st.hp, maxhp: st.hp, speed: st.speed, fly: false, boss: false,
    kind: 'jaeger', reward: st.reward, ph: 0, slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false,
    hunt: true, route: [], routeT: 0,
  };
  s.enemies.push(e);
  msg(s, txt('msg.hunter'));
  sound(s, 'boss_spawn');
  return e;
}

export function spawn(s: GameState, def: EnemyDef, rng: Rng): Enemy {
  const e: Enemy = {
    x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, hp: def.hp, maxhp: def.hp,
    speed: def.speed, fly: def.fly, boss: def.boss, kind: def.kind, reward: def.reward, ph: rng() * 6.28,
    slowT: 0, slowF: 1, poisonT: 0, poisonDps: 0, stunT: 0, dead: false,
  };
  if (def.sent) e.sent = true;
  if (def.armor) e.armor = def.armor;
  if (def.harm) e.harm = def.harm;
  if (def.steal) e.steal = def.steal;
  s.enemies.push(e);
  emit(s, { type: 'spawn', kind: def.kind, boss: def.boss });
  if (def.boss) sound(s, 'boss_spawn');
  return e;
}

/** Gold für einen besiegten Gegner (inkl. Koch-Passiv "Proviant") */
export function killReward(s: GameState, e: Enemy): number {
  let rw = s.zaun ? Math.max(1, Math.round(e.reward * goldMul(s))) : e.reward;
  const hh = s.hero;
  if (hh.kind === 'koch' && hh.sk.pas > 0 && Math.hypot(e.x - hh.x, e.y - hh.y) <= AURA_R) rw += Math.max(1, Math.round(e.reward * 0.15 * hh.sk.pas));
  return rw;
}
export function kill(s: GameState, e: Enemy, byHero: boolean): void {
  if (e.dead) return;
  e.dead = true;
  const rw = killReward(s, e);
  s.gold += rw;
  addXp(s, e.reward * (byHero ? 2 : 1));
  sound(s, 'die_' + e.kind);
  fx(s, { kind: 'pop', x: e.x, y: e.y, max: 0.3, color: '#e8d9b0' });
  emit(s, { type: 'kill', kind: e.kind, x: e.x, y: e.y, gold: rw, byHero });
}
export function leak(s: GameState, e: Enemy): void {
  if (e.dead || e.hunt) return;
  e.dead = true; s.lives = Math.max(0, s.lives - (e.harm ?? (e.boss ? 5 : 1)));
  if (e.steal) s.gold = Math.max(0, s.gold - e.steal);
  sound(s, 'leak');
  emit(s, { type: 'leak', kind: e.kind, lives: s.lives });
  if (s.lives <= 0) finish(s, false);
}
export function damage(s: GameState, e: Enemy, a: number, byHero: boolean): void {
  if (e.dead) return;
  e.hp -= a;
  if (e.hp <= 0) kill(s, e, byHero);
}
/** A single hit (shot, blow, blast): armor of the Zaunwacht foes takes its share; poison and thorns bypass it */
export function strike(s: GameState, e: Enemy, a: number, byHero: boolean): void { damage(s, e, armorCut(s, e.armor, a), byHero); }
/** Spielende. Mehrspieler: nur die Niederlage beendet hier (mpFinish), der Sieg entscheidet das Netz. */
export function finish(s: GameState, won: boolean): void {
  if (s.mp) {
    if (!won && !s.over) {
      s.over = 'lose';
      sound(s, 'lose');
      emit(s, { type: 'over', result: 'lose', text: txt('end.loseMp', { n: s.wave }) });
    }
    return;
  }
  s.over = won ? 'win' : 'lose';
  const text = won
    ? txt('end.winText', { max: maxWave(s, MAXW), lives: s.lives, hero: txt('hero.' + s.hero.kind), lvl: s.hero.lvl })
    : txt('end.loseText', { n: s.wave });
  sound(s, won ? 'win' : 'lose');
  emit(s, { type: 'over', result: won ? 'win' : 'lose', text });
}

/** Geschoss trifft (hit) */
export function hit(s: GameState, sh: Shot): void {
  const tg = sh.target, alive = !!tg && !tg.dead;
  if (sh.type === 'bolt' || sh.type === 'spear') {
    if (alive) {
      sound(s, sh.type === 'bolt' ? 'hit_bolt' : 'hit_spear');
      strike(s, tg!, sh.dmg, true);
      fx(s, { kind: 'pop', x: sh.tx, y: sh.ty, max: 0.2, color: sh.type === 'bolt' ? '#bfe0ff' : '#e8d9b0' });
    }
    return;
  }
  if (sh.type === 'feuer') {
    sound(s, 'hit_feuer');
    for (const e of s.enemies) { if (!e.dead && Math.hypot(e.x - sh.tx, e.y - sh.ty) <= sh.rad!) strike(s, e, sh.dmg, true); }
    fx(s, { kind: 'ring', x: sh.tx, y: sh.ty, max: 0.4, color: '#ff8a3d', r: sh.rad! });
    fx(s, { kind: 'pop', x: sh.tx, y: sh.ty, max: 0.45, color: '#ffb066' });
    fx(s, { kind: 'pop', x: sh.tx, y: sh.ty, max: 0.3, color: '#fff0a0' });
    return;
  }
  const T = TYPES[sh.type];
  sound(s, 'hit_' + sh.type);
  if (sh.type === 'katapult' || sh.type === 'moench') {
    const rad = splashRad(s, sh.type, sh.lvl!);
    for (const e of s.enemies) {
      if (e.dead || (sh.type === 'moench' && e.fly)) continue;
      if (Math.hypot(e.x - sh.tx, e.y - sh.ty) <= rad) strike(s, e, e === tg ? sh.dmg : sh.dmg * 0.6, false);
    }
    fx(s, { kind: 'ring', x: sh.tx, y: sh.ty, max: 0.28, color: T.color, r: rad });
    fx(s, { kind: 'pop', x: sh.tx, y: sh.ty, max: 0.3, color: '#ffb066' });
    return;
  }
  if (!alive) return;
  strike(s, tg!, sh.dmg, false);
  if (tg!.dead) return;
  const m = s.zaun?.mods;
  if (sh.type === 'netz') {
    const nf = slowLeft(s, sh.lvl!);
    tg!.slowF = tg!.slowT > 0 ? Math.min(tg!.slowF, nf) : nf;
    tg!.slowT = Math.max(tg!.slowT, slowDur(s));
  } else if (sh.type === 'gift') {
    tg!.poisonT = 4; tg!.poisonDps = Math.max(tg!.poisonDps, sh.dmg * T.poison! * (m?.poison ?? 1));
    void m;
  }
}

/**
 * Ein Simulationsschritt (step). rng liefert nur die Laufanimations-Phase neuer Gegner.
 * Gibt alle seit dem letzten Abholen gesammelten Ereignisse zurück (Puffer wird geleert).
 * Wie frame(): nach Spielende passiert nichts mehr.
 */
export function step(s: GameState, dt: number, rng: Rng): SimEvent[] {
  if (s.over) return drainEvents(s);
  s.t += dt;
  if (s.phase === 'wave' && s.queue.length) {
    s.spawnT -= dt;
    if (s.spawnT <= 0) { spawn(s, s.queue.shift()!, rng); s.spawnT = s.queue[0]?.gap ?? s.spawnGap; }
  }
  for (const e of s.enemies) {
    if (e.dead) continue;
    if (e.slowT > 0) { e.slowT -= dt; }
    if (e.poisonT > 0) {
      e.poisonT -= dt; damage(s, e, e.poisonDps * dt, false);
      if (e.poisonT <= 0) e.poisonDps = 0;
      if (e.dead) continue;
    }
    if (e.stunT > 0) { e.stunT -= dt; continue; }
    const sf = e.slowT > 0 ? e.slowF : 1;
    let sp = e.speed * sf * dt * (e.fly ? 1 : floorSpeed(s, e.x, e.y)) * (s.zaun && !e.hunt ? foeSpeedMul(s) : 1);
    e.ph += dt * 8 * sf;
    if (e.hunt) { moveHunter(s, e, sp, dt); continue; }
    if (e.fly) {
      const fx0 = EXIT.x - e.x, fy = EXIT.y - e.y, fd = Math.hypot(fx0, fy);
      if (fd <= sp) { leak(s, e); } else { e.x += fx0 / fd * sp; e.y += fy / fd * sp; }
    } else {
      while (sp > 0 && !e.dead) {
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
        if (d < 1e-4) {
          if (e.tx === EXIT.x && e.ty === EXIT.y) { leak(s, e); break; }
          const n = nextCell(s.D, e.tx, e.ty);
          if (!n) break;
          e.tx = n.x; e.ty = n.y; continue;
        }
        if (d <= sp) { e.x = e.tx; e.y = e.ty; sp -= d; }
        else { e.x += dx / d * sp; e.y += dy / d * sp; sp = 0; }
      }
    }
  }
  /* Held */
  const h = s.hero;
  const stunned = h.stunT > 0;
  if (stunned) h.stunT = Math.max(0, h.stunT - dt);
  let hs = stunned ? 0 : hSpeed(s) * dt * floorSpeed(s, h.x, h.y);
  while (hs > 0) {
    const hx = h.tx - h.x, hy = h.ty - h.y, hd = Math.hypot(hx, hy);
    if (hd < 1e-4) {
      if (h.path.length) { const nx = h.path.shift()!; h.tx = nx.x; h.ty = nx.y; continue; }
      h.goal = null; break;
    }
    if (hd <= hs) { h.x = h.tx; h.y = h.ty; hs -= hd; }
    else { h.x += hx / hd * hs; h.y += hy / hd * hs; hs = 0; }
  }
  h.atkCd -= dt;
  h.cd1 = Math.max(0, h.cd1 - dt);
  // the feast (gold and a life) recharges only while a wave runs, so waiting between waves gives nothing (ZAU-06)
  h.cd2 = Math.max(0, h.cd2 - (s.zaun && h.kind === 'koch' && s.phase !== 'wave' ? 0 : dt));
  h.rageT = Math.max(0, h.rageT - dt);
  /* Varianten: Licht im Nebel, Hebel, Stacheln */
  computeLight(s);
  for (const g of s.gates) {
    const on = !h.goal && Math.round(h.x) === g.lx && Math.round(h.y) === g.ly;
    if (on && g.armed) { g.armed = false; toggleGate(s, g, repath); }
    else if (!on) g.armed = true;
  }
  if (spikesUp(s)) {
    const dps = spikeDps(s.wave) * dt;
    for (const it of s.items) {
      if (it.kind !== 'stachel') continue;
      for (const e of s.enemies) if (!e.dead && !e.fly && Math.round(e.x) === it.x && Math.round(e.y) === it.y) damage(s, e, dps, false);
    }
  }
  const thorns = thornDps(s);
  if (thorns > 0) {
    const fence = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && s.grid[y * W + x] === 1 && towerAt(s, x, y)?.type === 'zaun';
    for (const e of s.enemies) {
      if (e.dead || e.fly) continue;
      const cx = Math.round(e.x), cy = Math.round(e.y);
      if (fence(cx + 1, cy) || fence(cx - 1, cy) || fence(cx, cy + 1) || fence(cx, cy - 1)) damage(s, e, thorns * dt, false);
    }
  }
  if (h.atkCd <= 0 && !stunned) {
    let bt: Enemy | null = null, bd = 1e9;
    for (const e of s.enemies) {
      if (e.dead || !canSee(s, e)) continue;
      const dd = Math.hypot(e.x - h.x, e.y - h.y);
      if (dd <= hRange(s) && dd < bd) { bd = dd; bt = e; }
    }
    if (bt) {
      heroAttack(s, bt, bd);
      h.atkCd = hCd(s);
    }
  }
  /* Türme */
  for (const t of s.towers) {
    const T = TYPES[t.type];
    if (T.wall) continue;
    t.cd -= dt;
    if (t.cd > 0) continue;
    const r = rangeOf(s, t);
    if (T.cleave) {
      // melee guard: strikes the creeps closest to the castle in reach, no projectile, cannot reach fliers
      const near = s.enemies.filter((e) => !e.dead && !e.fly && canSee(s, e) && Math.hypot(e.x - t.x, e.y - t.y) <= r)
        .sort((a, b) => remaining(s, a) - remaining(s, b)).slice(0, T.cleave);
      if (!near.length) continue;
      const d = dmgOf(s, t);
      for (const e of near) { fx(s, { kind: 'slash', x: t.x, y: t.y, tx: e.x, ty: e.y, max: 0.14, color: '#f0c867' }); strike(s, e, d, false); }
      sound(s, 'hit_lands');
      t.cd = cdOf(t, s);
      continue;
    }
    let best: Enemy | null = null, bestRem = 1e9;
    // the monk's bottles burst on the ground and never hurt fliers: he does not throw at them (ZAU-08)
    const ground = t.type === 'moench';
    for (const e of s.enemies) {
      if (e.dead || !canSee(s, e) || (ground && e.fly)) continue;
      if (Math.hypot(e.x - t.x, e.y - t.y) > r) continue;
      const rem = remaining(s, e);
      if (rem < bestRem) { bestRem = rem; best = e; }
    }
    if (best) {
      s.shots.push({ x: t.x, y: t.y, tx: best.x, ty: best.y, target: best, type: t.type, dmg: dmgOf(s, t), lvl: t.lvl, spd: T.spd, d0: Math.max(0.5, Math.hypot(best.x - t.x, best.y - t.y)) });
      sound(s, 'shoot_' + (t.type === 'moench' ? 'gift' : t.type));
      t.cd = cdOf(t, s);
    }
  }
  /* Geschosse (auch die in diesem Durchlauf neu entstandenen, wie im Original) */
  for (let i = 0; i < s.shots.length; i++) {
    const sh = s.shots[i]!;
    if (sh.target && !sh.target.dead) { sh.tx = sh.target.x; sh.ty = sh.target.y; }
    const sx = sh.tx - sh.x, sy = sh.ty - sh.y, sd = Math.hypot(sx, sy), mv = sh.spd * dt;
    if (sd <= mv) { hit(s, sh); sh.done = true; }
    else { sh.x += sx / sd * mv; sh.y += sy / sd * mv; }
  }
  s.shots = s.shots.filter((sh) => !sh.done);
  s.enemies = s.enemies.filter((e) => !e.dead);
  if (s.phase === 'wave' && !s.queue.length && !s.enemies.some((e) => !e.hunt) && !s.over) {
    // the hunter slips away with the last creep
    s.enemies = [];
    s.phase = 'build';
    if (s.wave >= maxWave(s, MAXW)) {
      if (s.mp) { msg(s, txt('wave.allDone')); emit(s, { type: 'allWavesDone' }); }
      else finish(s, true);
    } else {
      const zm = s.zaun?.mods;
      // Zaunwacht: savings card raises rate and cap, detour card pays for the length of the maze
      const rate = 0.05 + (zm?.interest ?? 0), cap = 15 + Math.round((zm?.interest ?? 0) * 200);
      const bonus = 5 + 2 * s.wave + (zm?.detour ? Math.floor(pathLen(s) / 5) * zm.detour : 0);
      const interest = Math.min(cap, Math.floor(s.gold * rate)), inc = s.income || 0;
      s.gold += bonus + interest + inc;
      if (s.zaun) offerCards(s);
      sound(s, 'wave_end');
      msg(s, inc ? txt('msg.waveEndInc', { n: s.wave, bonus, interest, inc }) : txt('msg.waveEnd', { n: s.wave, bonus, interest }));
      emit(s, { type: 'waveEnd', wave: s.wave, bonus, interest, income: inc });
    }
  }
  return drainEvents(s);
}
