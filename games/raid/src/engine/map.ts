// Mission maps are drawn as text. One character per tile; objects stand on the ground of
// the theme. Puzzle wiring refers to objects by character and order of appearance
// (row by row, left to right): "L0" is the first lever, "D1" the second gate.

export type Theme = "meadow" | "forest" | "castle" | "dungeon" | "desert" | "palace" | "tomb" | "japan" | "jcastle" | "volcano";

export type Ground = "grass" | "lush" | "dirt" | "mud" | "cobble" | "darkstone" | "sand" | "hay" | "water" | "planks" | "void" | "quicksand" | "lava" | "rail";

export const WALKABLE_GROUND = new Set<Ground>(["grass", "lush", "dirt", "mud", "cobble", "darkstone", "sand", "hay", "planks", "quicksand", "rail"]);

export type WallKind = "stone" | "rock" | "palisade" | "cracked" | "hedge" | "sandstone" | "bamboo" | "plaster";

export interface Wire {
  triggers: string[]; // "L0", "_1" …
  targets: string[]; // "D0", "S" (all sluice water), "F0" (fire jet off) …
  mode?: "toggle" | "all" | "seq"; // levers toggle; plates need all pressed; bells ring in order
}

export interface MapDef {
  id: string;
  theme: Theme;
  rows: string[];
  wires?: Wire[];
  /** Weather and light of the whole mission (see engine/mechanics.ts). */
  mods?: Mod[];
  /** Defend banners ("V0" …): enemy waves that start when a hero comes close; then the banner's wires fire. */
  waves?: Record<string, { waves: string[]; duel?: boolean }>;
  /** Seconds to reach the exit once a wire target "ESC" fired (timed escape). */
  escape?: number;
  /** Per-map character overrides, e.g. a different boss. */
  boss?: string;
  enemies?: Record<string, string>;
  dark?: boolean;
  goal?: "exit" | "boss" | "escort";
  /** Sprite keys of the landmarks ("&") in order of appearance, e.g. "keep" or "bld_jp_hall@0.7" (scaled). */
  landmarks?: string[];
  /** Open land (prototype): co-op leash, castle gate only together, occupied posts. */
  land?: boolean;
  /** Occupied posts of the open land: freed when no enemy is left within r tiles; their lowered flags go up. */
  posts?: { x: number; y: number; r: number; name: { de: string; en: string } }[];
  /** Wall of "#" instead of the theme's own (map table: a plaster castle in a green Shogunate). */
  wall?: WallKind;
  /** Story area (Lande unter): its "E" cells are gates to other areas, in this order. */
  story?: boolean;
  gates?: { x: number; y: number; to: string }[];
  /** Where people stand (story/act1.ts says who they are). */
  npcs?: { id: string; x: number; y: number }[];
  /** Named parts of a big area (shown on the HUD while a hero is inside). */
  regions?: { x0: number; y0: number; x1: number; y1: number; name: { de: string; en: string } }[];
  /** A town: no enemies, no ringleader. */
  safe?: boolean;
}

/** Mission-wide mechanics: sandstorm gusts, thunderstorm, fog, night. */
export type Mod = "sandstorm" | "thunder" | "fog" | "night";

export interface Placed {
  ch: string;
  key: string; // e.g. "L0"
  x: number;
  y: number;
}

export interface ParsedMap {
  def: MapDef;
  w: number;
  h: number;
  ground: Ground[];
  wall: (WallKind | null)[];
  objects: Placed[];
  start: { x: number; y: number };
}

const THEME_GROUND: Record<Theme, [Ground, Ground]> = {
  meadow: ["grass", "dirt"],
  forest: ["lush", "dirt"],
  castle: ["cobble", "dirt"],
  dungeon: ["darkstone", "mud"],
  desert: ["sand", "dirt"],
  palace: ["cobble", "sand"],
  tomb: ["darkstone", "sand"],
  japan: ["grass", "dirt"],
  jcastle: ["cobble", "dirt"],
  volcano: ["darkstone", "mud"],
};

const THEME_WALL: Record<Theme, WallKind> = {
  meadow: "palisade",
  forest: "rock",
  castle: "stone",
  dungeon: "stone",
  desert: "sandstone",
  palace: "sandstone",
  tomb: "sandstone",
  japan: "bamboo",
  jcastle: "plaster",
  volcano: "rock",
};

export const ENEMY_CHARS: Record<string, string> = {
  p: "peasant",
  r: "rat",
  l: "landsknecht",
  a: "poacher",
  m: "monk",
  w: "wolf",
  q: "goose",
  k: "raubritter",
  R: "troll",
  s: "guard",
  Y: "catapult",
};

/** Characters that stand on the theme's main ground. */
const OBJECT_CHARS = new Set([
  "P", "E", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "C", "c", "b", "h", "f", "x", "K", "I", "^", "*", "A", "L", "D", "_", "T", "t", "o", "B", "$", "u", "v", "n",
  // new worlds: light source, mirror, crystal, bell, wake stone/lantern, cage, defend banner,
  // escort start, mine cart, map scrap, market stall, ornament
  "G", "J", "Z", "N", "Q", "X", "V", "F", "U", "M", "i", "y",
  // landmark sprite (see MapDef.landmarks)
  "&",
  ...Object.keys(ENEMY_CHARS),
]);

export function parseMap(def: MapDef): ParsedMap {
  const h = def.rows.length;
  const w = Math.max(...def.rows.map((r) => r.length));
  const ground: Ground[] = new Array(w * h).fill("void");
  const wall: (WallKind | null)[] = new Array(w * h).fill(null);
  const objects: Placed[] = [];
  const counts: Record<string, number> = {};
  const [main, alt] = THEME_GROUND[def.theme];
  let start = { x: 1, y: 1 };

  for (let y = 0; y < h; y++) {
    const row = def.rows[y].padEnd(w, " ");
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      const i = y * w + x;
      switch (ch) {
        case " ":
          break;
        case ".":
          ground[i] = main;
          break;
        case ",":
          ground[i] = alt;
          break;
        case ":":
          ground[i] = "cobble";
          break;
        case ";":
          ground[i] = "mud";
          break;
        case "`": // forest ground in any theme (the Wilderwald in a meadow area)
          ground[i] = "lush";
          break;
        case '"':
          ground[i] = "hay";
          break;
        case "'":
          ground[i] = "sand";
          break;
        case "~":
          ground[i] = "water";
          break;
        case "S": // sluice water: drains when its wire fires
          ground[i] = "water";
          objects.push({ ch, key: "S", x, y });
          break;
        case "=":
          ground[i] = "planks";
          break;
        case "-":
          ground[i] = "quicksand";
          break;
        case "+":
          ground[i] = "lava";
          break;
        case "|":
          ground[i] = "rail";
          break;
        case "#":
          ground[i] = main;
          wall[i] = def.wall ?? THEME_WALL[def.theme];
          break;
        case "O":
          ground[i] = main;
          wall[i] = "rock";
          break;
        case "W":
          ground[i] = main;
          wall[i] = "palisade";
          break;
        case "H":
          ground[i] = main;
          wall[i] = "hedge";
          break;
        case "%": // stone wall in any theme
          ground[i] = main;
          wall[i] = "stone";
          break;
        default:
          if (!OBJECT_CHARS.has(ch)) throw new Error(`${def.id}: unknown map character '${ch}' at ${x},${y}`);
          ground[i] = ch === "D" || ch === "$" ? main : main;
          if (ch === "$") wall[i] = "cracked";
          if (ch === "P") start = { x: x + 0.5, y: y + 0.5 };
          else {
            const n = counts[ch] ?? 0;
            counts[ch] = n + 1;
            objects.push({ ch, key: `${ch}${n}`, x, y });
          }
      }
    }
  }
  return { def, w, h, ground, wall, objects, start };
}

/** Breadth-first distances over walkable tiles; `open` decides gates and sluices. */
export function bfs(
  m: ParsedMap,
  from: { x: number; y: number },
  passable: (x: number, y: number) => boolean,
): Int32Array {
  const dist = new Int32Array(m.w * m.h).fill(-1);
  const sx = Math.floor(from.x);
  const sy = Math.floor(from.y);
  if (!passable(sx, sy)) return dist;
  const q = [sy * m.w + sx];
  dist[q[0]] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    const x = i % m.w;
    const y = (i - x) / m.w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
      const j = ny * m.w + nx;
      if (dist[j] >= 0 || !passable(nx, ny)) continue;
      dist[j] = dist[i] + 1;
      q.push(j);
    }
  }
  return dist;
}

/** Static passability (no gates, sluices or ice considered). */
export function baseWalkable(m: ParsedMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
  const i = y * m.w + x;
  return WALKABLE_GROUND.has(m.ground[i]) && !m.wall[i];
}

/** Objects that block movement while they stand. */
export const BLOCKING = new Set(["&", "C", "b", "h", "f", "x", "K", "I", "D", "T", "o", "A", "u", "v", "n", "G", "J", "Z", "N", "Q", "X", "i", "y"]);
