import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frankfurtWeather, resetWeatherCache, shapeWeather, WEATHER_TTL_MS } from '../src/weather.js';

const sample = {
  current: { time: '2026-11-13T16:15', weather_code: 61, temperature_2m: 7.4, cloud_cover: 96, precipitation: 0.6, wind_speed_10m: 14.2, wind_direction_10m: 240, is_day: 0 },
  daily: { sunrise: ['2026-11-13T07:41'], sunset: ['2026-11-13T16:44'] },
};
const ok = (body) => async () => ({ ok: true, json: async () => body });

test('shapes the Open-Meteo answer to the fields the game uses', () => {
  assert.deepEqual(shapeWeather(sample), { code: 61, temp: 7.4, cloud: 96, precip: 0.6, wind: 14.2, windDir: 240, day: false, sunrise: '07:41', sunset: '16:44', at: '2026-11-13T16:15' });
  assert.equal(shapeWeather({}).code, null);
});

test('asks upstream once per ten minutes and keeps a stale reading on errors', async () => {
  resetWeatherCache();
  let calls = 0;
  const f = async (...a) => { calls++; return ok(sample)(...a); };
  assert.equal((await frankfurtWeather(1000, f)).code, 61);
  await frankfurtWeather(2000, f);
  assert.equal(calls, 1);
  const down = async () => { calls++; return { ok: false, status: 502 }; };
  assert.equal((await frankfurtWeather(1000 + WEATHER_TTL_MS + 1, down)).code, 61);
  assert.equal(calls, 2);
  resetWeatherCache();
  assert.equal(await frankfurtWeather(5000, down), null);
});
