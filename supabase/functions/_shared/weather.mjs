// Port de server/src/weather.js para la Edge Function "weather" (misma lógica, umbrales y textos).
// Viento y oleaje desde Open-Meteo (sin clave). La función consulta y cachea 15 min por celda de 0,05°.
//  - viento: api.open-meteo.com/v1/forecast        (current + hourly, nudos, timezone=UTC)
//  - oleaje: marine-api.open-meteo.com/v1/marine   (current + hourly, metros; puede venir null cerca de la costa)
// Con timezone=UTC las horas vienen como "2026-12-18T19:00" sin Z: se interpretan como UTC.
// WEATHER_MODE=mock usa datos fijos generados aquí (mismo formato JSON de Open-Meteo) para demos sin internet.
import { HttpError, parseLatLon, formatTime, jsonResponse, CORS } from './format.mjs';

const CELL_DEG = 0.05;
const HOUR_MS = 3600000;
const MAX_HOURS = 24;
const DEFAULT_LOOKAHEAD_MS = 6 * HOUR_MS;
const MAX_CACHE_ENTRIES = 500;
const FETCH_TIMEOUT_MS = 10000;
const ATTRIBUTION = 'Datos meteorológicos: Open-Meteo.com (CC BY 4.0)';
export const NO_WAVE_TEXT = 'Sin datos de oleaje para este punto (el riesgo se calculó solo con el viento)';

const RISK_ORDER = ['ok', 'precaucion', 'no_recomendado'];

export function cellOf(lat, lon) {
  const i = Math.round(lat / CELL_DEG);
  const j = Math.round(lon / CELL_DEG);
  return { key: `${i}:${j}`, lat: Number((i * CELL_DEG).toFixed(2)), lon: Number((j * CELL_DEG).toFixed(2)) };
}

export function forecastUrl(lat, lon) {
  return 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${lat}&longitude=${lon}`
    + '&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m'
    + '&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m'
    + '&wind_speed_unit=kn&timezone=UTC&forecast_days=2';
}

export function marineUrl(lat, lon) {
  return 'https://marine-api.open-meteo.com/v1/marine'
    + `?latitude=${lat}&longitude=${lon}`
    + '&current=wave_height,wave_direction,wave_period,swell_wave_height'
    + '&hourly=wave_height,wave_period,swell_wave_height'
    + '&timezone=UTC&forecast_days=2';
}

// "2026-12-18T19:00" (UTC sin Z) -> ms. Acepta también con Z u offset.
export function parseOmTime(s) {
  if (typeof s !== 'string' || !s) return NaN;
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  return Date.parse(hasZone ? s : `${s}${s.length === 16 ? ':00' : ''}Z`);
}

function numOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
const fmtDec = (v, d = 1) => v.toFixed(d).replace('.', ',');

// Datos simulados con el mismo formato que Open-Meteo (para WEATHER_MODE=mock).
export function mockFetchFactory(nowFn) {
  return async (url) => {
    const start = Math.floor(nowFn() / HOUR_MS) * HOUR_MS - 2 * HOUR_MS;
    const times = []; const wind = []; const gust = []; const dir = []; const wave = []; const period = []; const swell = [];
    for (let i = 0; i < 48; i++) {
      const t = new Date(start + i * HOUR_MS).toISOString().slice(0, 16);
      times.push(t);
      const hourUtc = new Date(start + i * HOUR_MS).getUTCHours();
      // Viento de la tarde que sube (típico de la costa central): 6 kn de madrugada, ~16 kn a las 20 UTC (17 h Chile)
      const w = 6 + 10 * Math.max(0, Math.sin(((hourUtc - 14) / 12) * Math.PI));
      wind.push(r1(w)); gust.push(r1(w * 1.45)); dir.push(220);
      wave.push(r2(0.8 + w / 20)); period.push(11); swell.push(r2(0.6 + w / 30));
    }
    const nowKey = new Date(Math.floor(nowFn() / 900000) * 900000).toISOString().slice(0, 16);
    const idx = 2;
    const marine = url.includes('marine');
    const body = marine
      ? { current: { time: nowKey, wave_height: wave[idx], wave_direction: 230, wave_period: period[idx], swell_wave_height: swell[idx] }, hourly: { time: times, wave_height: wave, wave_period: period, swell_wave_height: swell } }
      : { current: { time: nowKey, wind_speed_10m: wind[idx], wind_gusts_10m: gust[idx], wind_direction_10m: dir[idx] }, hourly: { time: times, wind_speed_10m: wind, wind_gusts_10m: gust, wind_direction_10m: dir } };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
}

export function createWeather({ config, now, fetchImpl, log = () => {} }) {
  const nowFn = now || (() => Date.now());
  const mode = config.weatherMode === 'mock' ? 'mock' : 'live';
  const doFetch = fetchImpl || (mode === 'mock' ? mockFetchFactory(nowFn) : ((...a) => globalThis.fetch(...a)));
  const cacheMs = (config.weatherCacheMinutes || 15) * 60000;
  const cache = new Map(); // celda -> { at, wind, marine }
  const inflight = new Map();
  const stats = { upstreamCalls: 0 };

  async function getJson(url) {
    stats.upstreamCalls++;
    const res = await doFetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res || !res.ok) throw new Error(`Open-Meteo respondió ${res ? res.status : 'sin respuesta'}`);
    const body = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
    if (!body || typeof body !== 'object' || body.error) throw new Error(`Open-Meteo devolvió un error: ${(body && body.reason) || 'respuesta inválida'}`);
    return body;
  }

  async function fetchCell(cell) {
    const [windR, marineR] = await Promise.allSettled([getJson(forecastUrl(cell.lat, cell.lon)), getJson(marineUrl(cell.lat, cell.lon))]);
    if (windR.status !== 'fulfilled') throw windR.reason;
    if (!windR.value.hourly || !Array.isArray(windR.value.hourly.time)) throw new Error('Open-Meteo: respuesta de viento sin datos horarios');
    if (marineR.status !== 'fulfilled') log(`[Clima] Sin oleaje para ${cell.lat},${cell.lon}: ${marineR.reason && marineR.reason.message}`);
    return { at: nowFn(), wind: windR.value, marine: marineR.status === 'fulfilled' ? marineR.value : null };
  }

  async function raw(cell) {
    const hit = cache.get(cell.key);
    if (hit && nowFn() - hit.at < cacheMs) return hit;
    if (inflight.has(cell.key)) return inflight.get(cell.key);
    const p = fetchCell(cell).then((data) => {
      cache.set(cell.key, data);
      if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
      return data;
    }).finally(() => inflight.delete(cell.key));
    inflight.set(cell.key, p);
    return p;
  }

  function levelFor(sample) {
    let lvl = 0;
    if (sample.windKn !== null) {
      if (sample.windKn >= config.weatherWindDangerKn) lvl = Math.max(lvl, 2);
      else if (sample.windKn >= config.weatherWindCautionKn) lvl = Math.max(lvl, 1);
    }
    if (sample.gustKn !== null) {
      if (sample.gustKn >= config.weatherGustDangerKn) lvl = Math.max(lvl, 2);
      else if (sample.gustKn >= config.weatherWindDangerKn) lvl = Math.max(lvl, 1);
    }
    if (sample.waveM !== null) {
      if (sample.waveM >= config.weatherWaveDangerM) lvl = Math.max(lvl, 2);
      else if (sample.waveM >= config.weatherWaveCautionM) lvl = Math.max(lvl, 1);
    }
    return lvl;
  }

  function build(data, { lat, lon, nowMs, untilMs }) {
    const wc = data.wind.current || {};
    const wh = data.wind.hourly || {};
    const mc = (data.marine && data.marine.current) || {};
    const mh = (data.marine && data.marine.hourly) || {};

    // Oleaje por hora (indexado por tiempo, por si las dos API devuelven horas distintas)
    const waveAt = new Map();
    if (Array.isArray(mh.time)) {
      mh.time.forEach((s, i) => {
        const t = parseOmTime(s);
        if (Number.isFinite(t)) waveAt.set(t, { waveM: numOrNull(mh.wave_height && mh.wave_height[i]), periodS: numOrNull(mh.wave_period && mh.wave_period[i]), swellM: numOrNull(mh.swell_wave_height && mh.swell_wave_height[i]) });
      });
    }

    const current = {
      windKn: r1(numOrNull(wc.wind_speed_10m)),
      gustKn: r1(numOrNull(wc.wind_gusts_10m)),
      windDirDeg: numOrNull(wc.wind_direction_10m),
      waveM: r2(numOrNull(mc.wave_height)),
      wavePeriodS: r1(numOrNull(mc.wave_period)),
      swellM: r2(numOrNull(mc.swell_wave_height)),
    };

    const fromHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
    const hours = [];
    (wh.time || []).forEach((s, i) => {
      const t = parseOmTime(s);
      if (!Number.isFinite(t) || t < fromHour || t > untilMs || hours.length >= MAX_HOURS) return;
      const w = waveAt.get(t) || {};
      hours.push({
        t: new Date(t).toISOString(),
        windKn: r1(numOrNull(wh.wind_speed_10m && wh.wind_speed_10m[i])),
        gustKn: r1(numOrNull(wh.wind_gusts_10m && wh.wind_gusts_10m[i])),
        waveM: r2(w.waveM === undefined ? null : w.waveM),
      });
    });

    // Muestras para el riesgo: ahora + cada hora hasta until
    const samples = [{ t: null, label: 'ahora', windKn: current.windKn, gustKn: current.gustKn, waveM: current.waveM }]
      .concat(hours.map((h) => ({ ...h, label: `a las ${formatTime(h.t)}` })));
    const hasWave = samples.some((x) => x.waveM !== null);

    let worst = null;
    const maxOf = (field) => samples.reduce((best, x) => (x[field] !== null && (!best || x[field] > best[field]) ? x : best), null);
    for (const x of samples) {
      x.level = levelFor(x);
      if (!worst || x.level > worst.level || (x.level === worst.level && (x.gustKn ?? -1) > (worst.gustKn ?? -1))) worst = x;
    }
    const mWind = maxOf('windKn'); const mGust = maxOf('gustKn'); const mWave = maxOf('waveM');
    const maxUntil = {
      windKn: mWind ? mWind.windKn : null,
      gustKn: mGust ? mGust.gustKn : null,
      waveM: mWave ? mWave.waveM : null,
      at: worst && worst.t ? worst.t : new Date(nowMs).toISOString(),
    };
    const level = worst ? worst.level : 0;

    const reasons = [];
    if (mGust && mGust.gustKn >= config.weatherGustDangerKn) reasons.push(`Ráfagas de ${Math.round(mGust.gustKn)} nudos ${mGust.label}`);
    if (mWind && mWind.windKn >= config.weatherWindDangerKn) reasons.push(`Viento fuerte de ${Math.round(mWind.windKn)} nudos ${mWind.label}`);
    else if (mWind && mWind.windKn >= config.weatherWindCautionKn) reasons.push(`Viento de ${Math.round(mWind.windKn)} nudos ${mWind.label}`);
    if (mGust && mGust.gustKn < config.weatherGustDangerKn && mGust.gustKn >= config.weatherWindDangerKn) reasons.push(`Ráfagas de ${Math.round(mGust.gustKn)} nudos ${mGust.label}`);
    if (mWave && mWave.waveM >= config.weatherWaveDangerM) reasons.push(`Olas de ${fmtDec(mWave.waveM)} m ${mWave.label}`);
    else if (mWave && mWave.waveM >= config.weatherWaveCautionM) reasons.push(`Olas de ${fmtDec(mWave.waveM)} m ${mWave.label}`);
    if (!hasWave) reasons.push(NO_WAVE_TEXT);
    if (level === 0 && mWind) {
      const until = formatTime(new Date(untilMs).toISOString());
      reasons.unshift(`Viento máximo de ${Math.round(mWind.windKn)} nudos${mWave ? ` y olas de hasta ${fmtDec(mWave.waveM)} m` : ''} hasta las ${until}`);
    }

    return {
      source: mode === 'mock' ? 'mock' : 'open-meteo',
      fetchedAt: new Date(data.at).toISOString(),
      lat, lon,
      until: new Date(untilMs).toISOString(),
      current,
      maxUntil,
      hours,
      risk: RISK_ORDER[level],
      reasons,
      attribution: ATTRIBUTION,
    };
  }

  // GET /api/weather?lat&lon&until
  async function get(query = {}) {
    const ll = parseLatLon(query.lat, query.lon);
    if (!ll) throw new HttpError(400, 'Indica lat y lon válidos para consultar el pronóstico.');
    const nowMs = nowFn();
    let untilMs = nowMs + DEFAULT_LOOKAHEAD_MS;
    if (query.until !== undefined && query.until !== '') {
      const u = Date.parse(String(query.until));
      if (!Number.isFinite(u)) throw new HttpError(400, 'until no es una fecha válida. Usa formato ISO, ej. 2026-12-18T19:30:00Z.');
      untilMs = Math.min(Math.max(u, nowMs), nowMs + MAX_HOURS * HOUR_MS);
    }
    const cell = cellOf(ll.lat, ll.lon);
    let data;
    try {
      data = await raw(cell);
    } catch (err) {
      log(`[Clima] Error consultando Open-Meteo: ${err.message}`);
      throw new HttpError(502, 'No se pudo obtener el pronóstico de viento y oleaje en este momento (Open-Meteo no respondió). Puedes zarpar igual, pero revisa las condiciones por otro medio.');
    }
    return build(data, { lat: ll.lat, lon: ll.lon, nowMs, untilMs });
  }

  return { get, stats, cellOf, mode, clearCache: () => cache.clear() };
}


// Umbrales desde variables de entorno (mismos nombres y valores por defecto que el servidor)
export function weatherConfigFromEnv(get) {
  const num = (k, d) => {
    const v = get(k);
    if (v === undefined || v === null || String(v).trim() === '') return d;
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    weatherMode: String(get('WEATHER_MODE') || 'live').trim().toLowerCase() === 'mock' ? 'mock' : 'live',
    weatherWindCautionKn: num('WEATHER_WIND_CAUTION_KN', 12),
    weatherWindDangerKn: num('WEATHER_WIND_DANGER_KN', 18),
    weatherGustDangerKn: num('WEATHER_GUST_DANGER_KN', 25),
    weatherWaveCautionM: num('WEATHER_WAVE_CAUTION_M', 1.5),
    weatherWaveDangerM: num('WEATHER_WAVE_DANGER_M', 2.5),
    weatherCacheMinutes: 15,
  };
}

// GET ?lat&lon&until con un JWT de usuario válido (authenticate(req) => user | null)
export function createWeatherHandler({ weather, authenticate, log = () => {} }) {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'GET') return jsonResponse(405, { error: 'Método no permitido.', message: 'Método no permitido.' });
    let user = null;
    try { user = await authenticate(req); } catch (err) { log(`[Clima] Error validando sesión: ${err && err.message}`); }
    if (!user) return jsonResponse(401, { error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.', message: 'Sesión inválida o expirada. Vuelve a iniciar sesión.' });
    const url = new URL(req.url);
    const query = Object.fromEntries(url.searchParams.entries());
    try {
      return jsonResponse(200, await weather.get(query), { 'Cache-Control': 'no-store' });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'Error interno al consultar el pronóstico.';
      if (status >= 500 && !(err instanceof HttpError)) log(`[Clima] ${err && err.stack}`);
      return jsonResponse(status, { error: message, message });
    }
  };
}
