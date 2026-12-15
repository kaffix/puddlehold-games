// Smoother figure motion without new art: picks the same HerpDerp frames, only the timing differs.
// - Walk frames follow the ground covered (idea from Classic Raid), so slowed figures take slower
//   steps instead of sliding their feet.
// - The step is kept as a fraction of the cycle, so turning into a view with a different frame
//   count does not jump to another foot.
// - Enemies and summons hold the walk pose briefly and turn with a little hysteresis, so a figure
//   jostled in a crowd does not flicker between walk/stand or between two views.
// - Every figure starts at its own point of the loop, so a group does not move in lockstep.
// Purely visual: the simulation (and co-op snapshots) is untouched; the renderer keeps this state.

import type { Actor, Dir } from "./entities";

const DIR8: Dir[] = ["e", "se", "s", "sw", "w", "nw", "n", "ne"];
const SECTOR = Math.PI / 4;

/** Leg rate at a figure's normal speed, in frames per second (fixed 12 before). */
export const WALK_FPS = 15;
/** Seconds per walk cycle of enemies and summons at normal speed, as in Siege (HerpDerp v6). */
export const CYCLE_S = 0.5;
/** Upper bound for the leg rate (dodge roll, knockback), as a multiple of WALK_FPS. */
const MAX_RATE = 2;
/** Against a wall the legs keep going slowly instead of freezing. */
const MIN_RATE = 0.35;
/** Seconds a non-hero keeps the walk pose after it stopped moving. */
const HOLD = 0.16;
/** Extra angle past the sector edge before a non-hero changes view. */
const TURN_MARGIN = 0.14;
/** How fast a non-hero's facing follows its movement (1/s). */
const TURN_RATE = 9;

export interface Motion {
  x: number;
  y: number;
  /** Walk cycle position, 0..1. */
  phase: number;
  /** Seconds left of the walk pose after the simulation stopped walking. */
  hold: number;
  /** Smoothed facing in screen angle (unit vector). */
  fx: number;
  fy: number;
  dir: Dir;
  /** Idle frame offset, so a group does not breathe in lockstep. */
  idleOff: number;
}

function angleOf(d: Dir) {
  return DIR8.indexOf(d) * SECTOR;
}

function hash01(id: number) {
  const s = Math.sin(id * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export function newMotion(a: Actor): Motion {
  const ang = angleOf(a.dir);
  return { x: a.x, y: a.y, phase: hash01(a.id), hold: 0, fx: Math.cos(ang), fy: Math.sin(ang), dir: a.dir, idleOff: hash01(a.id + 7.3) * 4 };
}

/** Typical speed for the stride length; co-op guests do not receive `speed`. */
function strideSpeed(a: Actor) {
  if (a.speed > 0) return a.speed;
  if (a.def?.speed) return a.def.speed;
  return a.kind === "player" ? 5.2 : 3.5;
}

/**
 * Advances one figure's motion state by a frame.
 * @param walkFrames frame count of the side walk, which sets the stride length.
 */
export function stepMotion(m: Motion, a: Actor, dt: number, walkFrames: number) {
  const dx = a.x - m.x;
  const dy = a.y - m.y;
  m.x = a.x;
  m.y = a.y;
  let dist = Math.hypot(dx, dy);
  if (dist > 2) dist = 0; // teleport, respawn or a snapshot jump
  const hero = a.kind === "player";
  const walking = a.anim === "walk";
  const n = Math.max(1, walkFrames);
  // Cycle seconds at normal speed: heroes keep WALK_FPS (approved for Raid), others match Siege.
  const cycleS = hero ? n / WALK_FPS : CYCLE_S;
  const cycle = strideSpeed(a) * cycleS; // tiles per full cycle at normal speed
  if (dt > 0) {
    let adv = dist / cycle;
    if (walking) adv = Math.max(adv, (dt * MIN_RATE) / cycleS);
    adv = Math.min(adv, (dt * MAX_RATE) / cycleS);
    m.phase = (m.phase + adv) % 1;
  }
  if (walking) m.hold = hero ? 0 : HOLD;
  else m.hold = Math.max(0, m.hold - dt);

  // Facing. Heroes and every action pose turn at once; walking enemies and summons are smoothed.
  const ang = angleOf(a.dir);
  if (hero || (a.anim !== "walk" && a.anim !== "idle") || a.dead) {
    m.fx = Math.cos(ang);
    m.fy = Math.sin(ang);
    m.dir = a.dir;
    return;
  }
  const k = Math.min(1, dt * TURN_RATE);
  m.fx += (Math.cos(ang) - m.fx) * k;
  m.fy += (Math.sin(ang) - m.fy) * k;
  if (Math.hypot(m.fx, m.fy) < 1e-3) return;
  const cur = Math.atan2(m.fy, m.fx);
  const off = Math.abs(((cur - angleOf(m.dir) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  if (off > SECTOR / 2 + TURN_MARGIN) m.dir = DIR8[((Math.round(cur / SECTOR) % 8) + 8) % 8];
}

/** Whether the figure is drawn walking (the simulation's walk plus the short hold). */
export function showsWalk(m: Motion, a: Actor) {
  return a.anim === "walk" || (a.anim === "idle" && m.hold > 0 && !a.dead);
}
