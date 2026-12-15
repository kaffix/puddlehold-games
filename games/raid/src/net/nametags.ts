// Names above the other players' heroes in co-op, drawn over the finished frame.

import type { Camera } from "../engine/iso";
import type { Actor } from "../engine/entities";
import type { World } from "../engine/world";

export function drawNameTags(canvas: HTMLCanvasElement, cam: Camera, w: World, names: Map<number, string>) {
  if (!names.size) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
  ctx.font = `700 ${Math.round((Math.round(18 * Math.max(0.8, cam.zoom))) * 0.8)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#2b1a0e";
  for (const a of w.actors) {
    const name = names.get(a.id);
    if (!name || a.kind !== "player") continue;
    const x = cam.sx(a.x, a.y);
    // The renderer leaves the sprite's top edge on the actor.
    const top = (a as Actor & { _top?: number })._top ?? cam.sy(a.x, a.y) - 60 * cam.zoom;
    const y = top - 6 * cam.zoom;
    if (x < -50 || y < -20 || x > cam.w + 50 || y > cam.h + 20) continue;
    ctx.globalAlpha = a.dead ? 0.5 : 1;
    ctx.fillStyle = a.dead ? "#c8c0b0" : "#9fe0ff";
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
    // Small health bar under the name.
    const bw = 34 * cam.zoom;
    const f = Math.max(0, Math.min(1, a.hp / Math.max(1, a.maxHp)));
    ctx.fillStyle = "#2b1a0e";
    ctx.fillRect(x - bw / 2 - 1, y + 3 * cam.zoom, bw + 2, 5 * cam.zoom);
    ctx.fillStyle = "#5ad05a";
    ctx.fillRect(x - bw / 2, y + 3 * cam.zoom + 1, bw * f, 5 * cam.zoom - 2);
  }
  ctx.restore();
}
