// The map (Tab or the map button): the mission's land drawn small from straight above, one
// square per tile, like the minimaps of Siege and Schlammschlacht. It starts black and opens up where the heroes have been (World.fog), like the
// explored map of Diablo or Minecraft Dungeons. Landmarks, posts, shrines and the exit show
// their own HerpDerp sprites once seen.

import { sprite } from "../engine/assets";
import type { Ground } from "../engine/map";
import type { World } from "../engine/world";
import { FOG_CELL } from "../engine/world";
import { t } from "../i18n";
import { h } from "./dom";

const GROUND: Partial<Record<Ground, string>> = {
  grass: "#5f9e3c", lush: "#4d8c32", dirt: "#a07446", mud: "#6e4c2c", cobble: "#9a958a", darkstone: "#4c4a52",
  sand: "#dcbc72", hay: "#d9b545", water: "#3c7cc4", planks: "#8c5c2c", quicksand: "#c8a062", lava: "#e0561c", rail: "#7c5c3c",
};
const WALL: Record<string, string> = {
  rock: "#35562b", stone: "#6c6458", palisade: "#7a5230", cracked: "#6c6458", hedge: "#2f5e26",
  sandstone: "#b08a52", bamboo: "#4c7a30", plaster: "#d8d0bc",
};
const TREE = "#2f6a25";
const FOG = "#1b1410";
/** Rock of the desert and volcano reads as stone, not forest. */
const BARE_ROCK = new Set(["desert", "palace", "tomb", "volcano", "dungeon", "castle", "jcastle"]);

export class FogMap {
  readonly el: HTMLElement;
  private canvas = h("canvas", { class: "fogmap-canvas" });
  private base: HTMLCanvasElement | null = null;
  private baseFor: World | null = null;
  private baseVer = -1;
  private frame = 0;
  open = false;
  /** Quest goals to mark (story areas), in tiles. */
  marks: { x: number; y: number }[] = [];

  constructor() {
    this.el = h("div", { class: "fogmap", hidden: true },
      h("div", { class: "fogmap-panel panel" },
        h("div", { class: "fogmap-title" }, t("map_title")),
        this.canvas,
        h("div", { class: "fogmap-hint" }, h("span", { class: "key-only" }, t("fogmap_hint")), h("span", { class: "touch-only" }, t("fogmap_hint_touch")))));
    this.el.addEventListener("click", () => this.toggle(false));
  }

  toggle(on = !this.open) {
    this.open = on;
    this.el.hidden = !on;
  }

  /** Uncovers the map around every hero; draws it while open. Runs every frame. */
  update(w: World) {
    if (++this.frame % 6 === 0) for (const a of w.actors) if (a.kind === "player" && !a.dead) w.reveal(a.x, a.y);
    if (this.open) this.draw(w);
  }

  /** Scale (screen px per tile edge) so the whole map fits the window. */
  private layout(w: World) {
    const m = w.map;
    const maxW = Math.min(window.innerWidth * 0.86, 1400);
    const maxH = window.innerHeight * 0.72;
    const s = Math.max(1, Math.min(maxW / m.w, maxH / m.h));
    return { s, cw: Math.ceil(m.w * s), ch: Math.ceil(m.h * s), ox: 0 };
  }

  /** Terrain colours, painted once per map (again when walls or water change). */
  private terrain(w: World, s: number, cw: number, ch: number, ox: number): HTMLCanvasElement {
    const ver = w.wallVer * 2 + (w.drained ? 1 : 0);
    if (this.base && this.baseFor === w && this.baseVer === ver && this.base.width === cw) return this.base;
    const m = w.map;
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(s, 0, 0, s, ox, 0);
    const bare = BARE_ROCK.has(m.def.theme);
    const trees = new Set<number>();
    for (const o of w.objects) if (o.ch === "T" || o.ch === "t") trees.add(o.y * m.w + o.x);
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        const i = y * m.w + x;
        const wall = m.wall[i];
        let col: string | undefined;
        if (wall) col = wall === "rock" && bare ? "#8a6c44" : WALL[wall];
        else if (trees.has(i)) col = TREE;
        else col = GROUND[m.ground[i]];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    this.base = c;
    this.baseFor = w;
    this.baseVer = ver;
    return c;
  }

  private draw(w: World) {
    const { s, cw, ch, ox } = this.layout(w);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = this.canvas;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr);
      cv.height = Math.round(ch * dpr);
      cv.style.width = `${cw}px`;
      cv.style.height = `${ch}px`;
    }
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(this.terrain(w, s, cw, ch, ox), 0, 0);

    // Fog over everything not yet seen.
    ctx.save();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, 0);
    ctx.fillStyle = FOG;
    // One path for all dark cells, so no seams show between neighbours.
    ctx.beginPath();
    for (let cy = 0; cy < w.fogH; cy++) {
      for (let cx = 0; cx < w.fogW; cx++) {
        if (!w.fog[cy * w.fogW + cx]) ctx.rect(cx * FOG_CELL, cy * FOG_CELL, FOG_CELL, FOG_CELL);
      }
    }
    ctx.fill("nonzero");
    ctx.restore();

    const px = (x: number, _y: number) => x * s + ox;
    const py = (_x: number, y: number) => y * s;
    const icon = (key: string, x: number, y: number, height: number) => {
      const sp = sprite(key);
      if (!sp) return;
      const k = height / sp.h;
      ctx.drawImage(sp.sheet, sp.sx, sp.sy, sp.w, sp.h, px(x, y) - sp.ax * k, py(x, y) - sp.ay * k, sp.w * k, sp.h * k);
    };
    const big = Math.max(14, s * 5);
    const small = Math.max(10, s * 3.2);
    for (const o of w.objects) {
      if (!w.seen(o.x, o.y)) continue;
      const cx = o.x + 0.5;
      const cy = o.y + 0.5;
      if (o.ch === "&") {
        const raw = w.map.def.landmarks?.[+o.key.slice(1)] ?? "";
        const key = raw.split("@")[0] === "flag_down" && o.state === 1 ? "flag_up" : raw.split("@")[0];
        const tall = key === "keep" || key.startsWith("bld_") || key.startsWith("house") || key === "barracks" || key === "barracks_ruin" || key === "shop";
        icon(key, cx, cy, tall ? big : key.startsWith("flag") ? big * 0.8 : small);
      } else if (/[1-9]/.test(o.ch)) {
        icon("flag_up", cx, cy, small);
      } else if (o.ch === "E") {
        icon("pad_portal", cx, cy, small);
      } else if (o.ch === "C" && o.state === 0) {
        icon("chest", cx, cy, small * 0.8);
      }
    }
    // Quest goals: a bobbing marker, also where the land is still dark.
    const bob = Math.sin(performance.now() / 220) * 2;
    for (const m of this.marks) icon("quest_mark", m.x, m.y - bob / Math.max(1, s), big);
    // Heroes: a blinking gold ring, the own hero larger.
    const blink = 0.6 + 0.4 * Math.sin(performance.now() / 180);
    for (const a of w.actors) {
      if (a.kind !== "player" || a.dead) continue;
      const own = a === w.hero;
      const r = Math.min(own ? 9 : 7, Math.max(4, s * (own ? 2.2 : 1.6)));
      ctx.beginPath();
      ctx.arc(px(a.x, a.y), py(a.x, a.y), r, 0, Math.PI * 2);
      ctx.fillStyle = own ? `rgba(255,214,90,${blink})` : "rgba(140,200,255,.9)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#2b1a0e";
      ctx.stroke();
    }
  }
}
