// Combat poses of the heroes without their own prop (made with ChatGPT from the raw HerpDerp
// sheets, art/gpt-raid/heroes): ready, wind-up and strike, each with an empty fist. While a hero
// swings, the pose that fits the weapon angle is shown and the weapon sits in its fist.
// Sheets are scaled down from the full-size originals to 4 px per world px.

import type { Sprite } from "./assets";

const RES = 4;
// ChatGPT drew Jeanne's poses bigger than her own frames: her sheet holds more px per world px,
// so she keeps her height when she strikes (checked by tools/size-check.py).
const RES_OF: Record<string, number> = { jeanne: 5.5 };
/** Per hero and pose: x, w, h in the sheet; feet anchor ax, ay; fist fx, fy relative to the feet (sheet px). */
const POSES: Record<string, [number, number, number, number, number, number, number][]> = {
  lancelot: [[0, 219, 261, 103.0, 257, -5.0, -82.0], [223, 239, 277, 121.0, 273, -51.0, -208.0], [466, 221, 254, 84.8, 250, 30.2, -42.0]],
  jeanne: [[0, 234, 289, 127.2, 284, 82.7, -124.6], [238, 238, 315, 134.2, 310, 61.8, -285.2], [480, 235, 272, 110.6, 267, 89.4, -66.3]],
  robin: [[0, 190, 258, 106.1, 253, 28.9, -93.0], [194, 188, 267, 117.1, 262, 40.9, -241.2], [386, 194, 247, 83.4, 242, 67.1, -73.3]],
  hildegard: [[0, 203, 261, 105.0, 255, 76.8, -99.5], [207, 190, 301, 104.5, 295, 50.0, -271.1], [401, 184, 252, 94.7, 246, 65.6, -58.8]],
  karl: [[0, 201, 261, 99.6, 256, -4.6, -91.0], [205, 218, 287, 101.6, 282, 69.9, -259.9], [427, 217, 256, 112.0, 251, 83.9, -62.5]],
  barde: [[0, 260, 260, 140.5, 255, 98.2, -103.5], [264, 260, 268, 140.1, 263, 86.4, -242.2], [528, 266, 255, 127.9, 250, 117.1, -42.0]],
  nostradamus: [[0, 185, 269, 81.6, 264, 82.4, -91.0], [189, 165, 269, 88.3, 265, -68.3, -244.0], [358, 194, 254, 84.6, 250, 88.3, -42.0]],
  papst: [[0, 178, 256, 82.9, 252, 74.9, -85.5], [182, 186, 256, 103.2, 252, -68.2, -167.0], [372, 189, 244, 77.5, 240, 92.1, -40.5]],
  glyphosat: [[0, 204, 255, 95.3, 251, 88.6, -90.5], [208, 202, 255, 113.7, 251, -85.7, -186.0], [414, 204, 237, 77.6, 233, 107.5, -42.5]],
  kuschelbaer: [[0, 214, 263, 104.1, 259, 89.3, -99.5], [218, 222, 263, 124.5, 259, -84.5, -219.0], [444, 224, 262, 88.7, 258, 114.7, -58.0]],
};

export interface CombatPose {
  sprite: Sprite;
  /** Fist relative to the feet, in world px at scale 1 (facing right). */
  fx: number;
  fy: number;
  /** Radius of the fist in world px. */
  fr: number;
}

const sheets = new Map<string, HTMLImageElement | "loading">();

export function hasCombatPoses(look: string): boolean {
  return look in POSES;
}

/** Pose 0 ready, 1 wind-up, 2 strike; null until the hero's sheet has loaded. */
export function combatPose(look: string, i: number): CombatPose | null {
  const p = POSES[look]?.[i];
  if (!p || typeof Image === "undefined") return null;
  let img = sheets.get(look);
  if (!img) {
    const el = new Image();
    sheets.set(look, "loading");
    el.onload = () => sheets.set(look, el);
    el.src = new URL(`../assets/heroes/${look}_combat.png`, import.meta.url).href;
    return null;
  }
  if (img === "loading") return null;
  const [x, w, h, ax, ay, fx, fy] = p;
  const res = RES_OF[look] ?? RES;
  return {
    sprite: { sheet: img, sx: x, sy: 0, w, h, ax, ay, ss: res, faceLeft: false },
    fx: fx / res,
    fy: fy / res,
    fr: (h / res) * 0.075,
  };
}

/** Which pose fits a weapon angle on screen: raised overhead, swung down, or held forward. */
export function poseForAngle(ang: number): number {
  const s = Math.sin(ang);
  return s < -0.55 ? 1 : s > 0.45 ? 2 : 0;
}
