// Host-to-guest snapshot of the night as one ArrayBuffer: a JSON head for the few rich things
// (heroes, zones, events) and packed binary lists for the many small ones (enemies, gems,
// projectiles). Each guest gets what lies around their own hero, so eight players stay within a
// few kilobytes per snapshot.
import { ENEMIES, WEAPONS, REVIVE_TIME } from './data.js';

export const ENEMY_LIST = Object.keys(ENEMIES);
const ENEMY_IDX = Object.fromEntries(ENEMY_LIST.map((k, i) => [k, i]));
// Projectile sprite names and their flight speed (for drawing between snapshots).
const PROJ_SPEED = {};
for (const w of Object.values(WEAPONS)) if (w.proj && w.speed) PROJ_SPEED[w.proj] = w.speed;
for (const e of Object.values(ENEMIES)) if (e.shoot) PROJ_SPEED[e.shoot.proj] ??= e.shoot.speed;
for (const w of Object.values(WEAPONS)) if (w.proj) PROJ_SPEED[w.proj] ??= 0;
export const PROJ_LIST = Object.keys(PROJ_SPEED).sort();
const PROJ_IDX = Object.fromEntries(PROJ_LIST.map((k, i) => [k, i]));

export const VIEW_R = 26; // tiles around the guest; a portrait phone sees about this far
const NUM_R = 15; // damage numbers only close by
const MAX_NUMS = 25;
const MAX_DEATHS = 80;
const Q = 64; // position steps per tile
const E_SIZE = 8, G_SIZE = 6, P_SIZE = 6;

const r2 = (v) => Math.round(v * 100) / 100;
const q16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v * Q)));
const angByte = (vx, vy) => ((Math.round((Math.atan2(vy, vx) / (Math.PI * 2)) * 64) % 64) + 64) % 64;

function playerHead(p, own) {
  const o = {
    id: p.id, slot: p.slot, hero: p.hero, name: p.name, alive: p.alive, ghost: p.ghost, gone: p.gone,
    x: r2(p.x), y: r2(p.y), fx: r2(p.fx), fy: r2(p.fy), mv: p.moving ? 1 : 0,
    hp: Math.ceil(p.hp), maxHp: p.maxHp, hit: p.hitT > 0 ? 1 : 0, lv: p.level, area: r2(p.s.area),
    w: p.weapons.map((w) => [w.key, w.lv, r2(w.ang), w.evo ? 1 : 0]), rv: r2(p.reviveT / REVIVE_TIME), bd: p.buddy ? 1 : 0,
    of: p.offer ? r2(p.offerT) : -1, gf: p.gift, gr: p.grave ? [r2(p.grave.x), r2(p.grave.y)] : null, sq: p.seq,
  };
  if (own) {
    Object.assign(o, {
      xp: p.xp, xpNext: p.xpNext, pending: p.pending, redo: p.redo, passives: p.passives, offer: p.offer,
      sp: r2(p.s.speed), kills: p.kills,
    });
  }
  return o;
}

// Events a guest needs: everything about heroes, effects and numbers only near them.
export function eventsFor(events, ox, oy) {
  const out = [];
  let nums = 0, deaths = 0, gem = false;
  const near = (e, r) => (e.x - ox) ** 2 + (e.y - oy) ** 2 <= r * r;
  for (const e of events) {
    switch (e.t) {
      case 'dmg':
        if (nums < MAX_NUMS && near(e, NUM_R)) { nums++; out.push({ t: 'dmg', x: r2(e.x), y: r2(e.y), v: e.v, boss: e.boss, w: e.w }); }
        break;
      case 'death':
        if (deaths < MAX_DEATHS && near(e, VIEW_R)) { deaths++; out.push({ t: 'death', type: e.type, x: r2(e.x), y: r2(e.y), vx: r2(e.vx), vy: r2(e.vy) }); }
        break;
      case 'fx':
        if (near(e, VIEW_R)) out.push(e);
        break;
      case 'gem': gem = true; break;
      case 'slam': break;
      default: out.push(e);
    }
  }
  if (gem) out.push({ t: 'gem' });
  return out;
}

export function encodeSnapshot(game, pid, events = []) {
  const me = game.player(pid);
  const ox = me ? me.x : 0, oy = me ? me.y : 0;
  const inR = (o) => (o.x - ox) ** 2 + (o.y - oy) ** 2 <= VIEW_R * VIEW_R;
  const enemies = game.enemies.filter((e) => !e.dead && (e.boss || inR(e)));
  const gems = game.gems.filter((g) => g.v > 0 && inR(g));
  const shots = game.shots.filter((s) => s.life > 0 && inR(s));
  const hostile = game.hostile.filter((h) => h.life > 0 && inR(h));
  const head = {
    t: r2(game.t), k: game.kills, res: game.result, ox: r2(ox), oy: r2(oy),
    // bosses beaten and their fight seconds: a guest can total the night if the host vanishes (SV-14)
    nb: game.bosses, bt: game.bossT,
    pl: game.players.map((p) => playerHead(p, p.id === pid)),
    lobs: game.lobs.filter((l) => inR(l)).map((l) => [l.proj, r2(l.x0), r2(l.y0), r2(l.x), r2(l.y), r2(l.t), l.dur, l.fx || 0]),
    zn: game.zones.filter((z) => inR(z)).map((z) => [r2(z.x), r2(z.y), r2(z.r), r2(z.t), z.dur, z.hostile ? 1 : z.kind === 'pool' ? 2 : 0, z.fx || 0]),
    pk: game.pickups.filter((k) => !k.taken && inR(k)).map((k) => [k.kind, r2(k.x), r2(k.y)]),
    bs: game.enemies.filter((e) => e.boss && !e.dead).map((e) => [e.id & 0xffff, Math.ceil(e.hp), Math.ceil(e.maxHp)]),
    ev: eventsFor(events, ox, oy),
  };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const size = 4 + json.length + 8 + enemies.length * E_SIZE + gems.length * G_SIZE + (shots.length + hostile.length) * P_SIZE;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  dv.setUint32(0, json.length);
  new Uint8Array(buf, 4, json.length).set(json);
  let o = 4 + json.length;
  dv.setUint16(o, enemies.length); o += 2;
  for (const e of enemies) {
    const still = !e.vx && !e.vy;
    dv.setUint16(o, e.id & 0xffff);
    dv.setUint8(o + 2, ENEMY_IDX[e.type]);
    dv.setInt16(o + 3, q16(e.x - ox));
    dv.setInt16(o + 5, q16(e.y - oy));
    dv.setUint8(o + 7, (still ? 0 : angByte(e.vx, e.vy)) | (still ? 64 : 0) | (e.hitT > 0.08 ? 128 : 0));
    o += E_SIZE;
  }
  dv.setUint16(o, gems.length); o += 2;
  for (const g of gems) {
    dv.setInt16(o, q16(g.x - ox));
    dv.setInt16(o + 2, q16(g.y - oy));
    dv.setUint16(o + 4, Math.min(65535, g.v));
    o += G_SIZE;
  }
  for (const list of [shots, hostile]) {
    dv.setUint16(o, list.length); o += 2;
    for (const s of list) {
      dv.setInt16(o, q16(s.x - ox));
      dv.setInt16(o + 2, q16(s.y - oy));
      dv.setUint8(o + 4, angByte(s.vx, s.vy));
      dv.setUint8(o + 5, PROJ_IDX[s.proj] ?? 0);
      o += P_SIZE;
    }
  }
  return buf;
}

// Turns a snapshot back into the shape the renderer and HUD read from a Game.
export function decodeSnapshot(buf) {
  const dv = new DataView(buf);
  const jl = dv.getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, jl)));
  const ox = Number(head.ox) || 0, oy = Number(head.oy) || 0;
  let o = 4 + jl;
  const bossHp = new Map((head.bs || []).map(([id, hp, maxHp]) => [id, { hp, maxHp }]));
  const enemies = [];
  const nE = dv.getUint16(o); o += 2;
  for (let i = 0; i < nE; i++) {
    const type = ENEMY_LIST[dv.getUint8(o + 2)] || ENEMY_LIST[0];
    const def = ENEMIES[type];
    const f = dv.getUint8(o + 7);
    const a = ((f & 63) / 64) * Math.PI * 2;
    const still = f & 64;
    const id = dv.getUint16(o);
    const e = {
      id, type, x: ox + dv.getInt16(o + 3) / Q, y: oy + dv.getInt16(o + 5) / Q,
      vx: still ? 0 : Math.cos(a) * def.speed, vy: still ? 0 : Math.sin(a) * def.speed,
      hitT: f & 128 ? 0.15 : 0, r: def.radius, speed: def.speed, boss: !!def.boss, hp: 1, maxHp: 1,
    };
    if (e.boss && bossHp.has(id)) Object.assign(e, bossHp.get(id));
    enemies.push(e);
    o += E_SIZE;
  }
  const gems = [];
  const nG = dv.getUint16(o); o += 2;
  for (let i = 0; i < nG; i++) {
    gems.push({ id: i, x: ox + dv.getInt16(o) / Q, y: oy + dv.getInt16(o + 2) / Q, v: dv.getUint16(o + 4) });
    o += G_SIZE;
  }
  const projs = () => {
    const out = [];
    const n = dv.getUint16(o); o += 2;
    for (let i = 0; i < n; i++) {
      const a = (dv.getUint8(o + 4) / 64) * Math.PI * 2;
      const proj = PROJ_LIST[dv.getUint8(o + 5)] || PROJ_LIST[0];
      const sp = PROJ_SPEED[proj] || 0;
      out.push({ x: ox + dv.getInt16(o) / Q, y: oy + dv.getInt16(o + 2) / Q, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, proj, life: 1 });
      o += P_SIZE;
    }
    return out;
  };
  const shots = projs();
  const hostile = projs();
  const players = (head.pl || []).map((p) => ({
    id: String(p.id), slot: p.slot | 0, hero: String(p.hero), name: String(p.name ?? ''),
    alive: !!p.alive, ghost: !!p.ghost, gone: !!p.gone, x: +p.x, y: +p.y, fx: +p.fx, fy: +p.fy, moving: !!p.mv,
    hp: +p.hp, maxHp: +p.maxHp || 1, hitT: p.hit ? 0.1 : 0, level: p.lv | 0, s: { area: +p.area || 1, speed: +p.sp || 0 },
    weapons: (p.w || []).map(([key, lv, ang, evo]) => ({ key, lv, ang, evo: !!evo })), reviveT: (+p.rv || 0) * REVIVE_TIME, buddy: !!p.bd,
    offer: p.offer || (p.of >= 0 ? true : null), offerT: p.of >= 0 ? p.of : 0,
    grave: Array.isArray(p.gr) ? { x: +p.gr[0], y: +p.gr[1] } : null, seq: p.sq | 0,
    gift: p.gf | 0, xp: +p.xp || 0, xpNext: +p.xpNext || 1, pending: p.pending | 0, redo: p.redo | 0, passives: p.passives || {}, kills: p.kills | 0,
  }));
  return {
    t: +head.t || 0, kills: head.k | 0, result: head.res || null, ox, oy, players, enemies, gems, shots, hostile,
    bosses: head.nb | 0, bossT: Array.isArray(head.bt) ? head.bt.slice(0, 8).map((v) => Math.max(0, +v || 0)) : [],
    lobs: (head.lobs || []).map(([proj, x0, y0, x, y, t, dur, fx]) => ({ proj, x0, y0, x, y, t, dur, fx: fx || undefined })),
    zones: (head.zn || []).map(([x, y, r, t, dur, h, fx]) => ({ x, y, r, t, dur, hostile: h === 1, kind: h === 2 ? 'pool' : undefined, fx: fx || undefined })),
    pickups: (head.pk || []).map(([kind, x, y]) => ({ kind, x, y })),
    events: Array.isArray(head.ev) ? head.ev : [],
  };
}
