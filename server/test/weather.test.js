'use strict';
// v2: viento y oleaje. Nunca se llama a Open-Meteo: fetch simulado con el mismo formato JSON
// (current + hourly; con timezone=UTC las horas vienen como "2026-12-18T19:00", sin Z).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { createWeather, parseOmTime, forecastUrl, marineUrl } = require('../src/weather');
const { loadConfig } = require('../src/config');

const T0 = Date.parse('2026-12-18T15:00:00Z'); // 12:00 en Chile (verano, UTC-3)
const HOUR = 3600000;

// Arma respuestas tipo Open-Meteo para 48 h desde 2026-12-18T00:00 UTC.
function fixtures({ wind = () => 6, gust = () => 9, wave = () => 0.8, marine = true } = {}) {
  const start = Date.parse('2026-12-18T00:00:00Z');
  const time = []; const ws = []; const wg = []; const wd = []; const wh = []; const wp = []; const sw = [];
  for (let i = 0; i < 48; i++) {
    const t = start + i * HOUR;
    time.push(new Date(t).toISOString().slice(0, 16));
    ws.push(wind(t)); wg.push(gust(t)); wd.push(200);
    wh.push(wave(t)); wp.push(wave(t) === null ? null : 10); sw.push(wave(t) === null ? null : 0.5);
  }
  const forecast = {
    latitude: -32.775, longitude: -71.525, utc_offset_seconds: 0, timezone: 'GMT',
    current_units: { time: 'iso8601', interval: 'seconds', wind_speed_10m: 'kn', wind_gusts_10m: 'kn', wind_direction_10m: '°' },
    current: { time: '2026-12-18T15:00', interval: 900, wind_speed_10m: wind(T0), wind_gusts_10m: gust(T0), wind_direction_10m: 200 },
    hourly_units: { time: 'iso8601', wind_speed_10m: 'kn', wind_gusts_10m: 'kn', wind_direction_10m: '°' },
    hourly: { time, wind_speed_10m: ws, wind_gusts_10m: wg, wind_direction_10m: wd },
  };
  const marineBody = {
    latitude: -32.775, longitude: -71.525, utc_offset_seconds: 0, timezone: 'GMT',
    current: { time: '2026-12-18T15:00', interval: 3600, wave_height: wave(T0), wave_direction: 230, wave_period: wave(T0) === null ? null : 10, swell_wave_height: wave(T0) === null ? null : 0.5 },
    hourly: { time, wave_height: wh, wave_period: wp, swell_wave_height: sw },
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const isMarine = url.startsWith('https://marine-api.open-meteo.com/');
    if (isMarine && marine === 'fail') return { ok: false, status: 400, json: async () => ({ error: true, reason: 'No data' }) };
    const body = isMarine ? marineBody : forecast;
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  return { fetchImpl, calls };
}

function makeWeather(fx, nowRef = { t: T0 }) {
  const config = loadConfig({});
  return createWeather({ config, now: () => nowRef.t, fetchImpl: fx.fetchImpl });
}

test('horas "sin Z" se interpretan como UTC y las URL son las documentadas', () => {
  assert.equal(parseOmTime('2026-12-18T19:00'), Date.parse('2026-12-18T19:00:00Z'));
  assert.equal(parseOmTime('2026-12-18T19:00Z'), Date.parse('2026-12-18T19:00:00Z'));
  assert.ok(Number.isNaN(parseOmTime(null)));
  const f = forecastUrl(-32.8, -71.55);
  assert.ok(f.startsWith('https://api.open-meteo.com/v1/forecast?latitude=-32.8&longitude=-71.55'));
  assert.ok(f.includes('current=wind_speed_10m,wind_gusts_10m,wind_direction_10m') && f.includes('wind_speed_unit=kn') && f.includes('timezone=UTC') && f.includes('forecast_days=2'));
  const m = marineUrl(-32.8, -71.55);
  assert.ok(m.startsWith('https://marine-api.open-meteo.com/v1/marine?latitude=-32.8&longitude=-71.55'));
  assert.ok(m.includes('current=wave_height,wave_direction,wave_period,swell_wave_height') && m.includes('hourly=wave_height,wave_period,swell_wave_height'));
});

test('riesgo ok con viento suave', async () => {
  const fx = fixtures();
  const w = await makeWeather(fx).get({ lat: -32.779, lon: -71.53, until: '2026-12-18T19:00:00Z' });
  assert.equal(w.source, 'open-meteo');
  assert.equal(w.risk, 'ok');
  assert.deepEqual(w.current, { windKn: 6, gustKn: 9, windDirDeg: 200, waveM: 0.8, wavePeriodS: 10, swellM: 0.5 });
  assert.deepEqual(w.hours.map((x) => x.t), ['2026-12-18T15:00:00.000Z', '2026-12-18T16:00:00.000Z', '2026-12-18T17:00:00.000Z', '2026-12-18T18:00:00.000Z', '2026-12-18T19:00:00.000Z']);
  assert.match(w.reasons[0], /Viento máximo de 6 nudos y olas de hasta 0,8 m hasta las 16:00/);
  assert.equal(w.fetchedAt, new Date(T0).toISOString());
});

test('riesgo precaución por viento de la tarde (peor valor entre ahora y until)', async () => {
  const fx = fixtures({ wind: (t) => (t >= Date.parse('2026-12-18T18:00:00Z') ? 14 : 7), gust: (t) => (t >= Date.parse('2026-12-18T18:00:00Z') ? 17 : 9) });
  const weather = makeWeather(fx);
  const short = await weather.get({ lat: -32.779, lon: -71.53, until: '2026-12-18T17:00:00Z' });
  assert.equal(short.risk, 'ok', 'el viento llega después de until');
  const w = await weather.get({ lat: -32.779, lon: -71.53, until: '2026-12-18T20:00:00Z' });
  assert.equal(w.risk, 'precaucion');
  assert.ok(w.reasons.includes('Viento de 14 nudos a las 15:00'), JSON.stringify(w.reasons));
  assert.equal(w.maxUntil.windKn, 14);
  assert.equal(w.maxUntil.at, '2026-12-18T18:00:00.000Z');
});

test('riesgo no recomendado por ráfagas y olas, con textos en español y hora de Chile', async () => {
  const fx = fixtures({
    wind: (t) => (t === Date.parse('2026-12-18T19:00:00Z') ? 16 : 8),
    gust: (t) => (t === Date.parse('2026-12-18T19:00:00Z') ? 27 : 11),
    wave: (t) => (t === Date.parse('2026-12-18T20:00:00Z') ? 2.6 : 1.0),
  });
  const w = await makeWeather(fx).get({ lat: -32.779, lon: -71.53, until: '2026-12-18T21:00:00Z' });
  assert.equal(w.risk, 'no_recomendado');
  assert.ok(w.reasons.includes('Ráfagas de 27 nudos a las 16:00'), JSON.stringify(w.reasons));
  assert.ok(w.reasons.includes('Viento de 16 nudos a las 16:00'));
  assert.ok(w.reasons.includes('Olas de 2,6 m a las 17:00'));
  assert.deepEqual({ windKn: w.maxUntil.windKn, gustKn: w.maxUntil.gustKn, waveM: w.maxUntil.waveM }, { windKn: 16, gustKn: 27, waveM: 2.6 });
  const h19 = w.hours.find((x) => x.t === '2026-12-18T19:00:00.000Z');
  assert.deepEqual(h19, { t: '2026-12-18T19:00:00.000Z', windKn: 16, gustKn: 27, waveM: 1 });
});

test('oleaje null cerca de la costa: "sin datos de oleaje" y riesgo solo por viento', async () => {
  const fx = fixtures({ wave: () => null, wind: () => 13, gust: () => 16 });
  const w = await makeWeather(fx).get({ lat: -32.779, lon: -71.53, until: '2026-12-18T18:00:00Z' });
  assert.equal(w.risk, 'precaucion');
  assert.equal(w.current.waveM, null);
  assert.equal(w.maxUntil.waveM, null);
  assert.ok(w.hours.every((x) => x.waveM === null));
  assert.ok(w.reasons.some((r) => /sin datos de oleaje para este punto/i.test(r)));

  // API marina con error: igual responde con el viento
  const fx2 = fixtures({ marine: 'fail' });
  const w2 = await makeWeather(fx2).get({ lat: -32.779, lon: -71.53 });
  assert.equal(w2.risk, 'ok');
  assert.ok(w2.reasons.some((r) => /sin datos de oleaje para este punto/i.test(r)));
});

test('caché de 15 min por celda de 0,05°: no vuelve a consultar', async () => {
  const fx = fixtures();
  const clock = { t: T0 };
  const weather = makeWeather(fx, clock);
  await weather.get({ lat: -32.779, lon: -71.53, until: '2026-12-18T18:00:00Z' });
  assert.equal(fx.calls.length, 2, 'una consulta de viento + una de oleaje');
  assert.ok(fx.calls[0].includes('latitude=-32.8&longitude=-71.55'), 'consulta el centro de la celda');
  clock.t += 5 * 60000;
  await weather.get({ lat: -32.781, lon: -71.531, until: '2026-12-18T20:00:00Z' }); // misma celda, otro until
  assert.equal(fx.calls.length, 2, 'cache hit');
  await weather.get({ lat: -33.05, lon: -71.62 }); // otra celda
  assert.equal(fx.calls.length, 4);
  clock.t += 11 * 60000; // 16 min después de la primera consulta
  await weather.get({ lat: -32.779, lon: -71.53 });
  assert.equal(fx.calls.length, 6, 'caché vencida: consulta de nuevo');
});

test('modo mock entrega datos sin internet', async () => {
  const config = loadConfig({ WEATHER_MODE: 'mock' });
  const w = await createWeather({ config, now: () => T0 }).get({ lat: -32.779, lon: -71.53, until: '2026-12-18T22:00:00Z' });
  assert.equal(w.source, 'mock');
  assert.ok(['ok', 'precaucion', 'no_recomendado'].includes(w.risk));
  assert.ok(w.hours.length >= 7);
  assert.ok(typeof w.current.windKn === 'number' && typeof w.current.waveM === 'number');
});

let h; let fx;
before(async () => {
  fx = fixtures({ gust: () => 26 });
  h = await startTestServer({}, { weatherFetch: (...a) => (h.failWeather ? Promise.reject(new Error('sin red')) : fx.fetchImpl(...a)) });
});
after(async () => { await h.close(); });

test('GET /api/weather: auth, validación, respuesta y 502 si Open-Meteo falla', async () => {
  const u = await h.user('Clima');
  assert.equal((await h.api('GET', '/api/weather?lat=-32.78&lon=-71.53')).status, 401);
  assert.equal((await h.api('GET', '/api/weather?lat=abc&lon=-71.53', { token: u.token })).status, 400);
  assert.equal((await h.api('GET', '/api/weather?lat=-32.78&lon=-71.53&until=mañana', { token: u.token })).status, 400);
  const ok = await h.api('GET', `/api/weather?lat=-32.78&lon=-71.53&until=${encodeURIComponent('2026-12-18T18:00:00Z')}`, { token: u.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.risk, 'no_recomendado');
  for (const k of ['source', 'fetchedAt', 'current', 'maxUntil', 'hours', 'risk', 'reasons']) assert.ok(k in ok.body, `falta ${k}`);

  h.failWeather = true;
  const bad = await h.api('GET', '/api/weather?lat=-20.0&lon=-70.2', { token: u.token });
  assert.equal(bad.status, 502);
  assert.match(bad.body.message, /^No se pudo obtener el pronóstico/);
  assert.equal(bad.body.error, bad.body.message);
  h.failWeather = false;
});

test('POST /api/trips guarda weatherAtDeparture y el informe lo muestra (escapado)', async () => {
  const u = await h.user('Zarpa Con Clima');
  const w = (await h.api('GET', '/api/weather?lat=-32.78&lon=-71.53', { token: u.token })).body;
  w.reasons.push('<img src=x onerror=alert(1)>');
  assert.equal((await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(2 * HOUR), weather: 'malo' } })).status, 400);
  assert.equal((await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(2 * HOUR), weather: [1, 2] } })).status, 400);
  assert.equal((await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(2 * HOUR), weather: { big: 'x'.repeat(25000) } } })).status, 400);
  const r = await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(2 * HOUR), lat: -32.78, lon: -71.53, weather: w } });
  assert.equal(r.status, 200);
  assert.equal(r.body.trip.weatherAtDeparture.risk, 'no_recomendado');
  const html = await (await fetch(`${h.base}/report/${r.body.trip.id}?k=${r.body.trip.reportKey}`)).text();
  assert.ok(html.includes('Condiciones al zarpar'));
  assert.ok(html.includes('No recomendado salir'));
  assert.ok(html.includes('Ráfagas de 26 nudos ahora'));
  assert.ok(!html.includes('<img src=x'), 'escapa los textos que manda la app');
});
