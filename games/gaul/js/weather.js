// Time of day and weather follow Frankfurt right now (13.11.): the clock in Europe/Berlin,
// the weather from the Chronik worker (/v1/weather, Open-Meteo behind it). Without a reading the
// sky stays fair. ?weather=rain|drizzle|snow|fog|storm|cloudy|clear and ?hour=22.5 override for tests.

// main.js hangs the thunder sound here
export const wxHooks = { bolt: null };
export const sky = {
  kind: 'clear', cloud: 0.1, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0, windDir: 270, temp: null,
  sunrise: 7.5, sunset: 16.75, live: false,
};
const qs = new URLSearchParams(location.search);
const FORCE = qs.get('weather'), FORCE_HOUR = qs.has('hour') ? Number(qs.get('hour')) : null;
const REFRESH_MS = 10 * 60 * 1000;

// WMO weather codes -> what we draw
function classify(code, cloud) {
  const s = { kind: 'clear', cloud: Math.max(0, Math.min(1, (cloud ?? 10) / 100)), rain: 0, snow: 0, fog: 0, storm: 0 };
  if (code == null) return s;
  if (code <= 1) s.kind = 'clear';
  else if (code <= 3) s.kind = 'cloudy';
  else if (code === 45 || code === 48) { s.kind = 'fog'; s.fog = 1; }
  else if (code >= 51 && code <= 57) { s.kind = 'drizzle'; s.rain = 0.25 + (code - 51) * 0.05; }
  else if (code >= 61 && code <= 67) { s.kind = 'rain'; s.rain = [0.45, 0.45, 0.7, 0.7, 1, 1, 0.7][code - 61] ?? 0.6; }
  else if (code >= 71 && code <= 77) { s.kind = 'snow'; s.snow = code === 77 ? 0.3 : [0.4, 0.4, 0.7, 0.7, 1][code - 71] ?? 0.6; }
  else if (code >= 80 && code <= 82) { s.kind = 'rain'; s.rain = [0.5, 0.75, 1][code - 80]; }
  else if (code === 85 || code === 86) { s.kind = 'snow'; s.snow = code === 85 ? 0.5 : 0.9; }
  else if (code >= 95) { s.kind = 'storm'; s.rain = 1; s.storm = 1; }
  if (s.rain || s.snow || s.storm) s.cloud = Math.max(s.cloud, 0.8);
  return s;
}

const FORCED = { rain: 63, drizzle: 53, snow: 73, fog: 45, storm: 95, cloudy: 3, clear: 0 };
const hm = (s) => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? +m[1] + +m[2] / 60 : null; };

async function apiBase() {
  try {
    const c = await fetch('/chronik.json', { cache: 'no-store' }).then((r) => r.json());
    return typeof c.api === 'string' && c.api.startsWith('https://') ? c.api.replace(/\/$/, '') : '';
  } catch { return ''; }
}

export async function loadWeather() {
  if (FORCE) { Object.assign(sky, classify(FORCED[FORCE] ?? 0, 90), { wind: 18, live: true }); return; }
  const api = await apiBase();
  if (!api) return;
  const pull = async () => {
    try {
      const d = await fetch(api + '/v1/weather').then((r) => (r.ok ? r.json() : null));
      if (!d) return;
      Object.assign(sky, classify(d.code, d.cloud), {
        wind: d.wind ?? 0, windDir: d.windDir ?? 270, temp: d.temp,
        sunrise: hm(d.sunrise) ?? sky.sunrise, sunset: hm(d.sunset) ?? sky.sunset, live: true,
      });
    } catch { /* keep the last sky */ }
  };
  await pull();
  setInterval(pull, REFRESH_MS);
}

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// hours since midnight in Frankfurt
export function berlinHours(d = new Date()) {
  if (FORCE_HOUR != null && Number.isFinite(FORCE_HOUR)) return FORCE_HOUR;
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return +p.hour + +p.minute / 60;
}
export function clockText(h = berlinHours()) {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// 1 = full day, 0 = deep night; dusk and dawn take about 50 minutes either side of sunrise/sunset
export function daylight(h = berlinHours()) {
  const tw = 0.85;
  const up = (h - (sky.sunrise - tw / 2)) / tw, down = ((sky.sunset + tw / 2) - h) / tw;
  return Math.max(0, Math.min(1, up, down));
}
// how far a guard sees, relative to a clear day
export function sightFactor(h = berlinHours()) {
  const night = 1 - daylight(h);
  return Math.max(0.5, 1 - 0.3 * night - 0.4 * sky.fog - 0.15 * sky.rain - 0.1 * sky.snow);
}

// ---------- drawing: effects only (tint, light, rain, snow, fog), no sprites are painted here ----------
let shade = null, sctx = null;
const hash = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
let flash = 0, nextBolt = 4;

// lights: [{x, y, r}] in canvas px; scroll: world offset in canvas px (drops stay put on the ground)
export function drawWeather(ctx, cw, ch, k, t, dt, lights, scroll) {
  const day = daylight();
  const night = 1 - day;
  // dusk glows orange around sunrise and sunset, night is a deep blue
  const dusk = Math.max(0, 1 - Math.abs(day - 0.5) * 2) * 0.8;
  const cloudDim = sky.cloud * 0.12 + sky.rain * 0.08 + sky.storm * 0.08;
  let tone = mix([255, 255, 255], [70, 84, 150], night * 0.86);
  tone = mix(tone, [255, 196, 150], dusk * 0.35);
  tone = mix(tone, [150, 156, 170], cloudDim);
  if (tone.some((v) => v < 252)) {
    const sw = Math.ceil(cw / 4), sh = Math.ceil(ch / 4);
    if (!shade) { shade = document.createElement('canvas'); sctx = shade.getContext('2d'); }
    if (shade.width !== sw || shade.height !== sh) { shade.width = sw; shade.height = sh; }
    sctx.globalCompositeOperation = 'source-over';
    sctx.fillStyle = `rgb(${tone})`;
    sctx.fillRect(0, 0, sw, sh);
    if (night > 0.15) for (const l of lights) {
      const r = (l.r * night) / 4, x = l.x / 4, y = l.y / 4;
      const g = sctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,236,200,${0.95 * night})`);
      g.addColorStop(0.45, `rgba(255,214,160,${0.55 * night})`);
      g.addColorStop(1, 'rgba(255,214,160,0)');
      sctx.fillStyle = g;
      sctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(shade, 0, 0, sw, sh, 0, 0, sw * 4, sh * 4);
    ctx.restore();
  }
  // drifting cloud shadows on fair days with some cloud
  if (sky.cloud > 0.2 && sky.cloud < 0.95 && !sky.rain && !sky.snow) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const R = 520 * k, span = cw + 2 * R, drift = t * (8 + sky.wind) * k * 2;
    for (let i = 0; i < 4; i++) {
      const x = ((hash(i, 1) * span + drift - scroll.x * 0.9) % span + span) % span - R;
      const y = ((hash(i, 2) * (ch + 2 * R) - scroll.y * 0.9) % (ch + 2 * R) + (ch + 2 * R)) % (ch + 2 * R) - R;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(170,180,200,${0.35 * sky.cloud})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - R, y - R, R * 2, R * 2);
    }
    ctx.restore();
  }
  // rain: slanted streaks with the wind, little rings where they land
  const lean = Math.max(-0.6, Math.min(0.6, (Math.sin((sky.windDir * Math.PI) / 180) * sky.wind) / 40));
  if (sky.rain > 0) {
    const n = Math.min(900, Math.round((sky.rain * cw * ch) / (9000 * k * k)));
    const len = 22 * k, sp = 900 * k;
    ctx.save();
    ctx.strokeStyle = `rgba(206,220,240,${0.35 + 0.25 * sky.rain})`;
    ctx.lineWidth = Math.max(1, 1.5 * k);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const fy = ((hash(i, 3) * ch + t * sp * (0.85 + hash(i, 4) * 0.3) - scroll.y) % ch + ch) % ch;
      const fx = ((hash(i, 5) * cw + fy * lean - scroll.x) % cw + cw) % cw;
      ctx.moveTo(fx, fy); ctx.lineTo(fx - lean * len, fy - len);
    }
    ctx.stroke();
    ctx.strokeStyle = `rgba(220,232,248,${0.3 + 0.2 * sky.rain})`;
    ctx.lineWidth = Math.max(1, k);
    ctx.beginPath();
    for (let i = 0; i < n / 3; i++) {
      const ph = (t * 2.2 + hash(i, 6)) % 1, cyc = Math.floor(t * 2.2 + hash(i, 6));
      const x = ((hash(i + cyc * 977, 7) * cw - scroll.x) % cw + cw) % cw, y = ((hash(i + cyc * 977, 8) * ch - scroll.y) % ch + ch) % ch;
      const r = (2 + ph * 6) * k;
      ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, r * 0.45, 0, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (sky.snow > 0) {
    // a light dusting over everything
    ctx.fillStyle = `rgba(240,244,250,${0.14 * sky.snow})`;
    ctx.fillRect(0, 0, cw, ch);
    const n = Math.min(700, Math.round((sky.snow * cw * ch) / (7000 * k * k)));
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < n; i++) {
      const s = (1.5 + hash(i, 9) * 2.5) * k;
      const fy = ((hash(i, 10) * ch + t * (60 + hash(i, 11) * 50) * k - scroll.y) % ch + ch) % ch;
      const fx = ((hash(i, 12) * cw + Math.sin(t * 1.3 + i) * 14 * k + fy * lean - scroll.x) % cw + cw) % cw;
      ctx.fillRect(Math.round(fx), Math.round(fy), Math.ceil(s), Math.ceil(s));
    }
    ctx.restore();
  }
  if (sky.fog > 0) {
    ctx.save();
    const g = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.15, cw / 2, ch / 2, Math.max(cw, ch) * 0.6);
    const fc = mix([226, 230, 234], [90, 100, 130], night * 0.8);
    g.addColorStop(0, `rgba(${fc},${0.18 * sky.fog})`);
    g.addColorStop(1, `rgba(${fc},${0.7 * sky.fog})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }
  // thunderstorm: now and then the sky flashes white
  if (sky.storm > 0) {
    nextBolt -= dt;
    if (nextBolt <= 0) { flash = 1; nextBolt = 5 + Math.random() * 12; wxHooks.bolt?.(); }
    if (flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.55 * flash})`;
      ctx.fillRect(0, 0, cw, ch);
      flash = Math.max(0, flash - dt * 4);
    }
  }
}
