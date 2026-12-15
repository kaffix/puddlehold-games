#!/usr/bin/env node
// Loudness of every effect sound (revision 11.11.2026, "Klang"): renders each name once through
// the game's own audio graph in an OfflineAudioContext and prints the loudest 400 ms (K-weighted,
// dB) and the peak (dBFS). Needs a running dev server (npx vite) and Playwright.
//
//   node tools/sfx-loudness.cjs [http://localhost:5173/] > loudness.json
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const url = process.argv[2] || 'http://localhost:5173/';
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'engine', 'audio.ts'), 'utf8');
const names = [...new Set([...src.matchAll(/case "([a-z_0-9]+)"/g)].map((m) => m[1]))].sort();
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.addInitScript(() => {
    const SR = 44100;
    window.AudioContext = class extends OfflineAudioContext { constructor() { super(2, SR * 3, SR); window.__ctxs = (window.__ctxs || []); window.__ctxs.push(this); } resume() { return Promise.resolve(); } };
  });
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1500);
  const res = {};
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    res[n] = await p.evaluate(async ([n, i]) => {
      const m = await import('/src/engine/audio.ts?m=' + i);
      m.initAudio();
      const ctx = window.__ctxs[window.__ctxs.length - 1];
      await new Promise((r) => setTimeout(r, 700)); // samples load
      m.play(n, 1, 0);
      const buf = await ctx.startRendering();
      // K-weighting offline: mix to mono then apply filters in a second context
      const k = new OfflineAudioContext(1, buf.length, buf.sampleRate);
      const src = k.createBufferSource(); src.buffer = buf;
      const hs = k.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 1500; hs.gain.value = 4;
      const hp = k.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = 0.5;
      src.connect(hs).connect(hp).connect(k.destination); src.start();
      const kb = await k.startRendering(); const d = kb.getChannelData(0);
      const raw = [buf.getChannelData(0), buf.getChannelData(1)];
      let pk = 0; for (const c of raw) for (const x of c) pk = Math.max(pk, Math.abs(x));
      if (pk < 1e-4) return null;
      const W = Math.floor(0.4 * buf.sampleRate), H = Math.floor(0.1 * buf.sampleRate);
      let best = 0;
      for (let s = 0; s + W <= d.length; s += H) { let e = 0; for (let j = s; j < s + W; j++) e += d[j] * d[j]; best = Math.max(best, e / W); }
      let end = d.length - 1; while (end > 0 && Math.abs(d[end]) < 1e-3) end--;
      return [+(10 * Math.log10(best)).toFixed(1), +(20 * Math.log10(pk)).toFixed(1), +(end / buf.sampleRate).toFixed(2)];
    }, [n, i]);
  }
  process.stdout.write(JSON.stringify(res, null, 1) + '\n');
  await b.close();
})();
