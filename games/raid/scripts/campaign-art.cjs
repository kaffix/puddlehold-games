// Campaign page pictures (Lande unter): renders each realm's vista (tools/genvista.py) and one
// picture per act (its place in the vista, or its real story map) with the game's own renderer,
// no actors, no HUD.
// Run against the dev server (npx vite --port 5173):
//   node scripts/campaign-art.cjs scripts/campaign-art.json /tmp/campaign
// then scale to 2/3 and save as webp q78 into public/assets/campaign/ (act<n>.webp, realm_<id>.webp).
const { chromium } = require('playwright');
const fs = require('fs');
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// Realm vistas (tools/genvista.py): jobs name them with "vista".
const vistas = JSON.parse(fs.readFileSync(__dirname + '/campaign-vistas.json', 'utf8'));
for (const j of jobs) if (j.vista) { j.def = vistas[j.vista]; if (j.spot !== undefined) [j.x, j.y] = vistas.spots[j.spot].map((n) => n + 0.5); }
const out = process.argv[3];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 200)); });
  await p.goto('http://localhost:5173/');
  await p.waitForTimeout(3000);
  for (const j of jobs) {
    const url = await p.evaluate(async (j) => {
      const R = await import('/src/engine/render.ts');
      const W = await import('/src/engine/world.ts');
      const M = await import('/src/maps/index.ts');
      const MI = await import('/src/game/content/missions.ts');
      const O = await import('/src/maps/overworld.ts');
      const A = await import('/src/engine/assets.ts');
      const P = await import('/src/game/profile.ts');
      await A.loadGroups(['bld']).catch(() => 0);
      const def = j.def ?? (j.ow ? O.OVERWORLDS[j.ow].map : M.MAPS[j.map]);
      const mis = MI.MISSION_BY_ID[j.map] ?? MI.MISSIONS[0];
      const noop = () => undefined;
      const ev = { loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop, heroDied: noop, bossKilled: noop, message: noop, sound: noop, secret: noop };
      const prof = P.newProfile('x', 'knight');
      const w = new W.World(def, mis, 0, prof, ev, null, 1);
      w.actors.splice(0, w.actors.length, w.hero);
      w.hero.alpha = 0;
      let c = document.getElementById('bgc');
      if (c) c.remove();
      c = document.createElement('canvas');
      c.id = 'bgc';
      c.style.cssText = `position:fixed;left:0;top:0;width:${j.w}px;height:${j.h}px;z-index:99999`;
      document.body.appendChild(c);
      const r = new R.Renderer(c);
      r.fadeFront = false;
      r.drawCatapultLabels = () => undefined;
      if ('bg' in r) r.bg = '#1b120a';
      if (j.auto) {
        // Busiest spot away from the edges: landmarks, houses and props count, so the picture shows the place.
        const m = w.map;
        const wt = (o) => (o.ch === '&' ? 4 : 'TtoP'.includes(o.ch) ? 0.4 : 1.5);
        let best = -1;
        const my = Math.min(12, Math.floor(m.h / 2) - 1);
        for (let y = my; y < m.h - my; y += 2) for (let x = 12; x < m.w - 12; x += 2) {
          let sc = 0;
          for (const o of w.objects) if (Math.abs(o.x - x) < 8 && Math.abs(o.y - y) < 6) sc += wt(o);
          let walk = 0;
          for (let dy = -5; dy <= 5; dy += 2) for (let dx = -7; dx <= 7; dx += 2) if (!m.wall[(y + dy) * m.w + x + dx]) walk++;
          sc += walk * 0.3;
          if (sc > best) { best = sc; j.x = x; j.y = y; }
        }
      }
      if (j.st !== undefined) { const [sx, sy] = O.OVERWORLDS[j.ow].stations[j.st]; j.x = sx + 0.5 + (j.dx ?? 0); j.y = sy + 0.5 + (j.dy ?? 0); }
      else if (j.ow) {
        const m = w.map; let n = 0, sx = 0, sy = 0;
        for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.ground && m.ground[y * m.w + x] !== undefined && (def.rows[y] ?? '')[x] && def.rows[y][x] !== ' ') { n++; sx += x; sy += y; }
        j.x = sx / n + 0.5; j.y = sy / n + 0.5;
      }
      for (let i = 0; i < 40; i++) {
        r.cam.zoom = j.z;
        r.cam.x = j.x; r.cam.y = j.y;
        w.hero.x = j.x; w.hero.y = j.y;
        r.draw(w, 1 / 30);
        await new Promise((res) => setTimeout(res, 80));
      }
      return [c.toDataURL('image/png'), j.x, j.y];
    }, j);
    fs.writeFileSync(`${out}/${j.name}.png`, Buffer.from(url[0].split(',')[1], 'base64'));
    console.log('ok', j.name, url[1], url[2]);
  }
  await b.close();
})();
