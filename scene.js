// Puddle scene: a small iso meadow in the look of Siege Happens (HerpDerp art).
// One Canvas 2D layer, no dependencies. Sprites are pre-halved atlases (game draws them at 1/ss),
// drawn 1:1 on whole pixels so the scene stays crisp (canvas is image-rendering: pixelated).
(function () {
  'use strict';
  var H = 200, ZONE_Y0 = 128, ZONE_Y1 = 192;
  // Atlas frame = [x, y, w, h, anchorX, anchorY]; figures list walk frames per view (e = side view).
  var META = {"figs":{"robin":{"views":{"e":{"walk":[[0,0,52,65,29,63],[52,0,57,68,31,65],[109,0,55,67,29,64],[164,0,55,69,28,66]],"idle":[219,0,51,66,29,63]},"s":{"walk":[[270,0,55,71,30,68],[325,0,54,71,29,68],[379,0,54,71,29,68],[433,0,54,70,29,67],[0,71,54,71,29,68]],"idle":[54,71,53,66,29,64]},"se":{"walk":[[107,71,55,72,30,69],[162,71,55,72,30,70],[217,71,55,71,30,68],[272,71,55,71,29,68],[327,71,55,71,30,69]],"idle":[382,71,54,68,29,65]},"ne":{"walk":[[436,71,52,68,25,66],[0,143,51,68,25,66],[51,143,51,67,24,64],[102,143,51,68,26,65],[153,143,51,67,24,65]],"idle":[204,143,50,65,25,62]},"n":{"walk":[[254,143,56,68,25,65],[310,143,52,67,23,64],[362,143,53,69,24,66],[415,143,54,70,24,67],[0,213,54,70,24,68]],"idle":[54,213,56,64,24,61]}}},"jeanne":{"views":{"e":{"walk":[[0,0,61,72,25,70],[61,0,61,72,27,69],[122,0,63,71,27,68],[185,0,65,71,27,68]],"idle":[250,0,58,73,24,71]},"s":{"walk":[[308,0,72,78,29,76],[380,0,74,76,29,74],[0,78,75,78,30,76],[75,78,76,78,31,76]],"idle":[151,78,65,73,27,71]},"se":{"walk":[[216,78,82,77,34,74],[298,78,81,77,36,75],[379,78,82,77,34,74],[0,156,82,77,35,75],[82,156,82,76,35,74]],"idle":[164,156,71,78,30,76]},"ne":{"walk":[[235,156,70,76,36,73],[305,156,70,76,36,74],[375,156,70,78,35,76],[445,156,66,79,33,76],[0,235,71,78,36,76]],"idle":[71,235,66,74,35,71]},"n":{"walk":[[137,235,64,79,37,77],[201,235,64,79,37,77],[265,235,64,80,37,78],[329,235,63,82,36,79],[392,235,63,80,37,78]],"idle":[0,317,66,75,40,72]}}},"peasant":{"views":{"e":{"walk":[[0,0,57,60,26,57],[57,0,57,59,26,57],[114,0,58,60,27,57],[172,0,58,59,26,56]],"idle":[230,0,57,58,26,56]},"s":{"walk":[[287,0,59,61,27,58],[346,0,60,61,27,58],[406,0,59,61,27,58],[0,61,60,62,26,59]],"idle":[60,61,57,58,26,55]},"se":{"walk":[[117,61,63,61,27,58],[180,61,63,62,28,59],[243,61,64,62,27,59],[307,61,65,64,28,61]],"idle":[372,61,63,60,28,57]},"ne":{"walk":[[435,61,59,59,26,57],[0,125,59,59,26,56],[59,125,59,59,28,56],[118,125,59,59,27,56]],"idle":[177,125,58,58,27,56]},"n":{"walk":[[235,125,55,60,24,57],[290,125,56,60,24,57],[346,125,56,61,25,58],[402,125,56,62,25,60]],"idle":[458,125,54,56,24,53]}}},"pig":{"views":{"e":{"walk":[[0,0,65,46,34,43],[65,0,63,45,31,42],[128,0,65,45,32,43],[193,0,60,45,29,43],[253,0,60,45,29,43]],"idle":[313,0,58,45,28,42]},"s":{"walk":[[371,0,40,45,19,42],[411,0,40,44,20,41],[451,0,41,44,21,41],[0,46,42,45,20,43],[42,46,41,46,21,43]],"idle":[83,46,44,43,22,41]},"se":{"walk":[[127,46,57,46,29,43],[184,46,59,47,29,44],[243,46,62,46,30,44],[305,46,58,47,30,44],[363,46,56,46,28,44]],"idle":[419,46,60,47,30,45]},"ne":{"walk":[[0,93,52,49,23,46],[52,93,52,49,23,46],[104,93,51,48,23,45],[155,93,53,50,24,48],[208,93,53,51,23,49]],"idle":[261,93,50,48,23,45]},"n":{"walk":[[311,93,38,47,19,44],[349,93,38,48,19,46],[387,93,38,47,18,44],[425,93,39,50,20,47],[464,93,38,47,19,44]],"idle":[0,144,37,46,18,43]}}},"wolf":{"views":{"e":{"walk":[[0,0,65,42,31,40],[65,0,68,42,33,40],[133,0,68,41,33,38],[201,0,69,42,33,40]],"idle":[270,0,64,41,32,39]},"s":{"walk":[[334,0,37,43,21,40],[371,0,38,43,21,40],[409,0,38,43,21,40],[447,0,38,43,21,41],[0,43,38,43,21,40]],"idle":[38,43,37,41,20,38]},"se":{"walk":[[75,43,60,43,28,40],[135,43,59,43,27,41],[194,43,56,43,25,40],[250,43,58,43,27,40],[308,43,61,42,29,39]],"idle":[369,43,59,41,27,38]},"ne":{"walk":[[428,43,53,42,24,39],[0,86,55,41,27,38],[55,86,58,41,25,39],[113,86,56,41,27,38],[169,86,56,42,26,39]],"idle":[225,86,50,41,23,38]},"n":{"walk":[[275,86,30,46,15,43],[305,86,29,46,14,43],[334,86,29,46,15,43],[363,86,30,45,15,42],[393,86,29,45,14,42]],"idle":[422,86,30,40,14,38]}}},"sheep":{"views":{"e":{"walk":[[0,0,49,35,24,33],[49,0,49,36,24,34],[98,0,49,36,24,34],[147,0,49,36,23,34],[196,0,49,36,23,34],[245,0,50,36,24,34]],"idle":[295,0,50,36,25,34]}}}},"props":{"pine":[0,0,82,120,41,119],"oak":[82,0,98,109,49,108],"bush":[180,0,54,53,27,52],"bush2":[234,0,54,46,27,45],"rock":[288,0,64,49,32,48],"boulder":[352,0,32,22,16,21],"chest":[384,0,33,33,17,32],"hay":[417,0,41,39,21,38],"fence":[458,0,34,29,17,28],"well":[0,120,57,68,29,67]},"tex":{"tex_grass":[0,0,64,64,32,64],"tex_lush":[64,0,64,64,32,64],"tex_water":[128,0,64,64,32,64],"tex_mud":[192,0,64,64,32,64],"tex_dirt":[256,0,64,64,32,64]}};
  var BASE = 'assets/scene/';
  var SECTORS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
  // Five sheet views; SW, W and NW are the mirrored SE, E and NE (as in the game's facing.js).
  var VIEWS = { e: 'e', se: 'se', s: 's', sw: 'se', w: 'e', nw: 'ne', n: 'n', ne: 'ne' };
  var MIRROR = { sw: 1, w: 1, nw: 1 };
  var CAST = [
    { n: 'robin', speed: 46, sh: [13, 5] }, { n: 'pig', speed: 34, sh: [16, 6] },
    { n: 'jeanne', speed: 44, sh: [13, 5] }, { n: 'wolf', speed: 62, sh: [15, 5] },
    { n: 'peasant', speed: 40, sh: [13, 5] }, { n: 'sheep', speed: 26, sh: [14, 5] }
  ];

  var meadow = document.querySelector('.meadow');
  var canvas = document.createElement('canvas');
  if (!meadow || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var puddleEl = meadow.querySelector('.puddle'), chestEl = meadow.querySelector('.chest'), signEl = meadow.querySelector('.sign');
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  var W = 0, imgs = {}, pats = {}, bg = null, agents = [], solids = [], sprites = [];
  var puddle = { x: 0, y: 0, rx: 84, ry: 34 }, chest = { x: 0, y: 0 };
  // Town sign: players in a running match right now (all games), from the Chronik worker.
  var sign = { x: 0, y: 0, n: null, fontOk: false };
  var raf = 0, last = 0, time = 0, inView = true, ripples = [], fx = null;

  // Small seeded generator: the same width always gives the same meadow.
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function load(done) {
    var names = ['tex', 'props', 'sign'].concat(CAST.map(function (c) { return c.n; })), left = names.length, bad = false;
    names.forEach(function (n) {
      var im = new Image();
      im.onload = function () { imgs[n] = im; if (!--left && !bad) done(); };
      im.onerror = function () { bad = true; };
      im.src = BASE + n + '.png';
    });
  }

  function cut(img, f) {
    var c = document.createElement('canvas');
    c.width = f[2]; c.height = f[3];
    c.getContext('2d').drawImage(img, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
    return c;
  }

  function wobble(a, seed) {
    return 1 + 0.07 * Math.sin(3 * a + seed) + 0.05 * Math.sin(5 * a + seed * 2.3) + 0.03 * Math.sin(9 * a + seed * 4.1);
  }
  function blob(c, x, y, rx, ry, seed) {
    c.beginPath();
    for (var i = 0; i <= 48; i++) {
      var a = i / 48 * Math.PI * 2, k = wobble(a, seed);
      c[i ? 'lineTo' : 'moveTo'](Math.round(x + Math.cos(a) * rx * k), Math.round(y + Math.sin(a) * ry * k));
    }
    c.closePath();
  }

  function layout() {
    var r = rng(W * 7 + 3), list = [];
    // On narrow screens move the puddle left so the chest beside it stays on screen.
    puddle.x = Math.round(Math.min(W * 0.38 + 110, W - puddle.rx - 70)); puddle.y = 138;
    chest.x = puddle.x + puddle.rx + 40; chest.y = puddle.y + 26;
    sign.x = Math.max(90, puddle.x - puddle.rx - 140); sign.y = 176;
    solids = [
      { x: puddle.x, y: puddle.y, rx: puddle.rx + 14, ry: puddle.ry + 8 },
      { x: chest.x, y: chest.y, rx: 24, ry: 12 },
      { x: sign.x, y: sign.y - 2, rx: 48, ry: 9 }
    ];
    // Back row: trees and a well behind the walking zone.
    var x = 30 + r() * 60;
    while (x < W - 20) {
      list.push({ k: r() < 0.5 ? 'pine' : 'oak', x: Math.round(x), y: Math.round(86 + r() * 26) });
      x += 120 + r() * 110;
    }
    list.push({ k: 'well', x: Math.round(W * 0.84), y: 122, solid: [20, 10] });
    list.push({ k: 'fence', x: Math.round(W * 0.84) + 56, y: 118 }, { k: 'fence', x: Math.round(W * 0.84) + 86, y: 118 });
    // Front clutter: small solid props the figures walk around.
    var kinds = ['bush', 'bush2', 'rock', 'boulder', 'hay', 'bush'], n = Math.floor(W / 240);
    for (var i = 0; i < n; i++) {
      var px = 50 + (i + r() * 0.8) * (W - 100) / n, py = 150 + r() * 38, k = kinds[Math.floor(r() * kinds.length)];
      if (Math.abs(px - puddle.x) < puddle.rx + 50 && py < puddle.y + 70) continue;
      if (Math.abs(px - chest.x) < 50) continue;
      if (Math.abs(px - sign.x) < 90) continue;
      var rr = { bush: 16, bush2: 16, rock: 18, boulder: 10, hay: 16 }[k];
      list.push({ k: k, x: Math.round(px), y: Math.round(py), solid: [rr, rr / 2] });
    }
    list.forEach(function (d) { if (d.solid) solids.push({ x: d.x, y: d.y, rx: d.solid[0], ry: d.solid[1] }); });
    sprites = list;
  }

  function inside(x, y, s, pad) {
    var a = (x - s.x) / (s.rx + (pad || 0)), b = (y - s.y) / (s.ry + (pad || 0) / 2);
    return a * a + b * b < 1;
  }

  function paintBackground() {
    var c = bg.getContext('2d'), tex = imgs.tex, T = META.tex;
    var grass = c.createPattern(cut(tex, T.tex_grass), 'repeat'), lush = c.createPattern(cut(tex, T.tex_lush), 'repeat');
    var mud = c.createPattern(cut(tex, T.tex_mud), 'repeat'), dirt = c.createPattern(cut(tex, T.tex_dirt), 'repeat');
    c.fillStyle = grass; c.fillRect(0, 0, W, H);
    // Lush meadow patches (ground tiles are anchored to the world, so patches may be ragged).
    var r = rng(W + 11);
    c.fillStyle = lush;
    for (var x = -40; x < W; x += 190) { blob(c, x + r() * 150, 40 + r() * 140, 70 + r() * 60, 26 + r() * 22, r() * 6); c.fill(); }
    c.fillStyle = dirt; blob(c, chest.x, chest.y + 2, 34, 15, 2); c.fill();
    // Mud rim around the water.
    c.fillStyle = mud; blob(c, puddle.x, puddle.y + 2, puddle.rx + 12, puddle.ry + 7, 1.7); c.fill();
  }

  function drawFrame(img, f, x, y, mirror, lift) {
    x = Math.round(x); y = Math.round(y - (lift || 0));
    if (mirror) {
      ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1);
      ctx.drawImage(img, f[0], f[1], f[2], f[3], -f[4], -f[5], f[2], f[3]);
      ctx.restore();
    } else ctx.drawImage(img, f[0], f[1], f[2], f[3], x - f[4], y - f[5], f[2], f[3]);
  }

  // Two stacked flat ellipses read as a soft pixel shadow.
  function shadow(x, y, rx, ry) {
    ctx.fillStyle = 'rgba(20,35,10,.16)';
    ctx.beginPath(); ctx.ellipse(Math.round(x), Math.round(y), rx, ry, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(Math.round(x), Math.round(y), rx * 0.66, ry * 0.66, 0, 0, 7); ctx.fill();
  }

  function drawWater() {
    var tex = imgs.tex, f = META.tex.tex_water;
    if (!pats.water) pats.water = ctx.createPattern(cut(tex, f), 'repeat');
    ctx.save();
    blob(ctx, puddle.x, puddle.y, puddle.rx, puddle.ry, 1.7); ctx.clip();
    ctx.translate(reduce.matches ? 0 : Math.floor(time * 7) % 64, 0);
    ctx.fillStyle = pats.water; ctx.fillRect(puddle.x - puddle.rx - 80, puddle.y - 60, puddle.rx * 2 + 160, 120);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Dark far bank and a pale highlight on the near lip.
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(16,50,96,.55)';
    blob(ctx, puddle.x, puddle.y, puddle.rx, puddle.ry, 1.7); ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(24,40,70,.9)';
    blob(ctx, puddle.x, puddle.y, puddle.rx, puddle.ry, 1.7); ctx.stroke();
    ripples.forEach(function (rp) {
      var p = (time - rp.t) / 0.7;
      if (p < 0 || p > 1) return;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.9 * (1 - p)).toFixed(2) + ')'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(Math.round(puddle.x), Math.round(puddle.y), 10 + p * 56, 5 + p * 26, 0, 0, 7); ctx.stroke();
    });
    ripples = ripples.filter(function (rp) { return time - rp.t < 0.8; });
  }

  // --- figures -------------------------------------------------------------
  function blocked(x, y, cx, cy) {
    if (x < 18 || x > W - 18 || y < ZONE_Y0 || y > ZONE_Y1) return true;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (inside(x, y, s, 4) && !inside(cx, cy, s, 4)) return true;
    }
    return false;
  }
  function spot(near, rand) {
    for (var i = 0; i < 30; i++) {
      var x = near === null ? 24 + rand() * (W - 48) : near.x + (rand() * 2 - 1) * 420, y = ZONE_Y0 + 4 + rand() * (ZONE_Y1 - ZONE_Y0 - 6);
      var ok = x > 24 && x < W - 24 && solids.every(function (s) { return !inside(x, y, s, 10); });
      if (ok && (!near || Math.hypot(x - near.x, (y - near.y) * 2) > 60)) return { x: x, y: y };
    }
    return near ? { x: near.x, y: near.y } : { x: 40, y: ZONE_Y1 };
  }
  var arand = rng(Date.now() & 0xffff);

  function spawn() {
    agents = CAST.map(function (c, i) {
      var p = spot(null, arand);
      // Spread the cast along the width so the strip never starts bunched up.
      for (var k = 0; k < 20 && Math.abs(p.x - (i + 0.5) * W / CAST.length) > W / CAST.length; k++) p = spot(null, arand);
      return { c: c, m: META.figs[c.n], x: p.x, y: p.y, tx: p.x, ty: p.y, wait: arand() * 2, dir: ['se', 's', 'sw', 'e'][i % 4], t: arand() * 3, stuck: 0, side: 1, life: 0 };
    });
  }

  function view(a) {
    var v = VIEWS[a.dir], m = a.m.views;
    return { v: m[v] || m.e, mirror: !m[v] ? (a.dir.indexOf('w') >= 0 || a.dir === 'sw' || a.dir === 'nw') : !!MIRROR[a.dir] };
  }

  function step(dt) {
    agents.forEach(function (a) {
      if (a.wait > 0) { a.wait -= dt; if (a.wait <= 0) { var p = spot(a, arand); a.tx = p.x; a.ty = p.y; a.life = 0; } return; }
      var dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy * 2);
      a.life += dt;
      if (d < 4 || a.life > 14 || a.stuck > 0.8) { a.wait = 1 + arand() * 3.5; a.stuck = 0; return; }
      var base = Math.atan2(dy * 2, dx), len = a.c.speed * dt, moved = false;
      var offs = [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9];
      for (var i = 0; i < offs.length && !moved; i++) {
        var ang = base + offs[i] * a.side, nx = a.x + Math.cos(ang) * len, ny = a.y + Math.sin(ang) * len / 2;
        // Probe a little further ahead so figures turn before they touch an obstacle.
        var px = a.x + Math.cos(ang) * 10, py = a.y + Math.sin(ang) * 5;
        if (!blocked(nx, ny, a.x, a.y) && !blocked(px, py, a.x, a.y)) {
          a.x = nx; a.y = ny; moved = true;
          a.dir = SECTORS[((Math.round(Math.atan2(Math.sin(ang) / 2, Math.cos(ang)) / (Math.PI / 4)) % 8) + 8) % 8];
        }
      }
      if (moved) { a.stuck = 0; a.t += dt; } else { a.stuck += dt; a.side = -a.side; }
    });
  }

  function figureDraw(a) {
    var vw = view(a), moving = a.wait <= 0 && !reduce.matches, f;
    if (moving) {
      var n = vw.v.walk.length;
      f = vw.v.walk[Math.floor(a.t * (n / 0.6)) % n];
    } else f = vw.v.idle;
    shadow(a.x, a.y, a.c.sh[0], a.c.sh[1]);
    drawFrame(imgs[a.c.n], f, a.x, a.y, vw.mirror);
  }

  // --- chest ---------------------------------------------------------------
  function chestDraw() {
    var lift = 0;
    if (fx) {
      var p = (time - fx.t) / 0.9;
      if (p >= 1) fx = null;
      else lift = Math.abs(Math.sin(p * Math.PI * 3)) * 9 * (1 - p);
    }
    shadow(chest.x, chest.y, 14, 5);
    drawFrame(imgs.props, META.props.chest, chest.x, chest.y, false, lift);
    if (fx) {
      var q = (time - fx.t) / 0.9;
      for (var i = 0; i < 9; i++) {
        var ang = i / 9 * Math.PI * 2 + 0.4, rr = 6 + q * 30 * (0.6 + (i % 3) * 0.25);
        var sx = Math.round(chest.x + Math.cos(ang) * rr), sy = Math.round(chest.y - 20 - Math.abs(Math.sin(ang)) * rr * 0.9 - q * 12);
        ctx.fillStyle = 'rgba(255,' + (212 + (i % 2) * 30) + ',' + (58 + (i % 3) * 50) + ',' + (1 - q).toFixed(2) + ')';
        var s = q < 0.5 ? 3 : 1;
        ctx.fillRect(sx - 1, sy - s, 2, s * 2 + 1); ctx.fillRect(sx - s, sy - 1, s * 2 + 1, 2);
      }
    }
  }

  // --- town sign -----------------------------------------------------------
  // Parchment board on two posts (sprite from scripts/scene-sign.py, foot at 66/114); the text
  // on it uses the page's pixel font.
  var SIGN = [0, 0, 132, 114, 66, 114];
  function signDraw() {
    var x = Math.round(sign.x), y = Math.round(sign.y), top = y - 112;
    shadow(x, y, 30, 7);
    drawFrame(imgs.sign, SIGN, x, y, false);
    var en = document.documentElement.getAttribute('lang') === 'en';
    var font = sign.fontOk ? '"Jersey 10"' : 'monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#2b1a0e';
    // Jersey 10 is sharp only at 56/3 px and twice that, so the sign uses exactly those sizes.
    ctx.font = '18.667px ' + font; ctx.fillText('PUDDLEHOLD', x, top + 18);
    ctx.font = '37.333px ' + font;
    var n = sign.n === null ? '?' : String(sign.n);
    ctx.fillStyle = '#8a1c12'; ctx.fillText(n, x, top + 52);
    ctx.font = '18.667px ' + font; ctx.fillStyle = '#2b1a0e';
    ctx.fillText(en ? 'playing now' : (sign.n === 1 ? 'spielt gerade' : 'spielen gerade'), x, top + 68);
  }

  // Fed by live.js, which owns the heartbeat and the poll.
  function presenceSet(d) {
    if (!d) return;
    sign.n = Number(d.players) || 0;
    if (signEl) signEl.setAttribute('title', (document.documentElement.getAttribute('lang') === 'en' ? 'Playing right now in Siege, Maze, Lords, Survivor and MOBA: ' : 'Spielen gerade in Siege, Maze, Lords, Survivor und MOBA: ') + sign.n);
    if (!raf) draw();
  }
  function presenceStart() {
    document.addEventListener('puddlehold:presence', function (e) { presenceSet(e.detail); });
    if (window.puddleholdPresence) presenceSet(window.puddleholdPresence());
  }

  // --- frame ---------------------------------------------------------------
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bg, 0, 0);
    drawWater();
    var list = [];
    sprites.forEach(function (d) { list.push({ y: d.y, f: function () {
      var f = META.props[d.k];
      if (d.k === 'pine' || d.k === 'oak') shadow(d.x, d.y, 24, 8);
      else if (d.solid) shadow(d.x, d.y, d.solid[0] * 0.9, d.solid[1] * 0.8);
      drawFrame(imgs.props, f, d.x, d.y, false);
    } }); });
    list.push({ y: chest.y, f: chestDraw });
    list.push({ y: sign.y, f: signDraw });
    agents.forEach(function (a) { list.push({ y: a.y, f: function () { figureDraw(a); } }); });
    list.sort(function (p, q) { return p.y - q.y; });
    list.forEach(function (o) { o.f(); });
  }

  function frame(now) {
    raf = 0;
    var dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now; time += dt;
    if (!reduce.matches) step(dt);
    draw();
    wake();
  }
  // The loop runs only while the tab is visible and the strip is on screen; with reduced
  // motion it runs just for a click effect.
  function wake() {
    var need = !document.hidden && inView && (!reduce.matches || fx || ripples.length);
    if (need && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!need && raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  function resize() {
    var w = Math.floor(meadow.clientWidth);
    if (!w || w === W) return;
    W = w; canvas.width = W; canvas.height = H;
    bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    layout(); paintBackground();
    if (!agents.length) spawn();
    agents.forEach(function (a) { a.x = Math.min(W - 24, Math.max(24, a.x)); a.tx = a.x; a.ty = a.y; a.wait = Math.max(a.wait, 0.3); });
    place(puddleEl, puddle.x - puddle.rx, puddle.y - puddle.ry, puddle.rx * 2, puddle.ry * 2);
    place(chestEl, chest.x - 18, chest.y - 34, 36, 36);
    place(signEl, sign.x - 66, sign.y - 114, 132, 78);
    draw(); wake();
  }
  function place(el, x, y, w, h) {
    if (!el) return;
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px';
  }

  load(function () {
    canvas.className = 'scene';
    meadow.insertBefore(canvas, meadow.firstChild);
    meadow.classList.add('live');
    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(meadow); else window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', wake);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { inView = e[0].isIntersecting; wake(); }).observe(meadow);
    if (reduce.addEventListener) reduce.addEventListener('change', function () { draw(); wake(); });
    if (puddleEl) puddleEl.addEventListener('click', function () { ripples.push({ t: time }); wake(); });
    presenceStart();
    if (document.fonts && document.fonts.load) document.fonts.load('13px "Jersey 10"').then(function () { sign.fontOk = true; draw(); }, function () {});
    new MutationObserver(function () { draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    // The chest is scenery for now; the puddle (five quick clicks) is the only easter egg.
  });
})();
