// Current Frankfurt weather for Gaul-Klau. The worker asks Open-Meteo, so players' browsers never
// contact a third party; one upstream call per isolate every ten minutes, no visitor data sent.
const UPSTREAM =
  'https://api.open-meteo.com/v1/forecast?latitude=50.11&longitude=8.68' +
  '&current=weather_code,temperature_2m,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m,is_day' +
  '&daily=sunrise,sunset&timezone=Europe%2FBerlin&forecast_days=1';
export const WEATHER_TTL_MS = 600_000;
let cache = null;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const hhmm = (s) => (typeof s === 'string' && /T\d\d:\d\d/.test(s) ? s.slice(s.indexOf('T') + 1, s.indexOf('T') + 6) : null);

export function shapeWeather(d) {
  const c = (d && d.current) || {}, day = (d && d.daily) || {};
  return {
    code: num(c.weather_code), temp: num(c.temperature_2m), cloud: num(c.cloud_cover), precip: num(c.precipitation),
    wind: num(c.wind_speed_10m), windDir: num(c.wind_direction_10m), day: c.is_day === 1,
    sunrise: hhmm(day.sunrise && day.sunrise[0]), sunset: hhmm(day.sunset && day.sunset[0]), at: typeof c.time === 'string' ? c.time : null,
  };
}

export async function frankfurtWeather(nowMs = Date.now(), fetcher = fetch) {
  if (cache && nowMs - cache.at < WEATHER_TTL_MS) return cache.data;
  try {
    const r = await fetcher(UPSTREAM);
    if (!r.ok) throw new Error('upstream ' + r.status);
    cache = { at: nowMs, data: shapeWeather(await r.json()) };
  } catch (e) {
    // a stale reading beats none; without one the game falls back to fair weather
    if (!cache) return null;
    cache.at = nowMs - WEATHER_TTL_MS + 60_000; // try upstream again in a minute
  }
  return cache.data;
}

export function resetWeatherCache() { cache = null; }
