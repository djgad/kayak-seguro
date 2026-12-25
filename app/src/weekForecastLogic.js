// v1.2 — Pronóstico de la semana (lunes a domingo) para cualquier lugar de Chile: tiempo, viento, oleaje,
// pleamares/bajamares y fase de la luna. Datos de Open-Meteo (gratis, sin clave): forecast, marine y geocoding.
// Lógica pura (se prueba con node --test).
'use strict';

const { skyKind, wmoInfo } = require('./conditionsLogic');
const { findTideExtrema, moonInfo, parseTideSeries } = require('./tideMoonLogic');

const TZ = 'America/Santiago';
const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DAY_MS = 86400000;

// Caletas y ciudades costeras de norte a sur (más Rapa Nui y Juan Fernández)
const CHILE_PLACES = [
  { id: 'arica', name: 'Arica', region: 'Arica y Parinacota', lat: -18.4783, lon: -70.3126 },
  { id: 'iquique', name: 'Iquique', region: 'Tarapacá', lat: -20.2133, lon: -70.1503 },
  { id: 'tocopilla', name: 'Tocopilla', region: 'Antofagasta', lat: -22.092, lon: -70.1979 },
  { id: 'mejillones', name: 'Mejillones', region: 'Antofagasta', lat: -23.0997, lon: -70.4497 },
  { id: 'antofagasta', name: 'Antofagasta', region: 'Antofagasta', lat: -23.6509, lon: -70.3975 },
  { id: 'taltal', name: 'Taltal', region: 'Antofagasta', lat: -25.4048, lon: -70.4849 },
  { id: 'chanaral', name: 'Chañaral', region: 'Atacama', lat: -26.3479, lon: -70.6224 },
  { id: 'caldera', name: 'Caldera', region: 'Atacama', lat: -27.0667, lon: -70.8333 },
  { id: 'huasco', name: 'Huasco', region: 'Atacama', lat: -28.4664, lon: -71.2192 },
  { id: 'coquimbo', name: 'Coquimbo / La Serena', region: 'Coquimbo', lat: -29.9533, lon: -71.3436 },
  { id: 'tongoy', name: 'Tongoy', region: 'Coquimbo', lat: -30.2567, lon: -71.4956 },
  { id: 'losvilos', name: 'Los Vilos', region: 'Coquimbo', lat: -31.9116, lon: -71.5103 },
  { id: 'papudo', name: 'Papudo / Zapallar', region: 'Valparaíso', lat: -32.5072, lon: -71.4489 },
  { id: 'maitencillo', name: 'Maitencillo', region: 'Valparaíso', lat: -32.6471, lon: -71.4357 },
  { id: 'quintero', name: 'Quintero', region: 'Valparaíso', lat: -32.7794, lon: -71.5286 },
  { id: 'concon', name: 'Concón', region: 'Valparaíso', lat: -32.9246, lon: -71.5197 },
  { id: 'valparaiso', name: 'Valparaíso / Viña del Mar', region: 'Valparaíso', lat: -33.0322, lon: -71.6273 },
  { id: 'algarrobo', name: 'Algarrobo', region: 'Valparaíso', lat: -33.3667, lon: -71.6833 },
  { id: 'sanantonio', name: 'San Antonio', region: 'Valparaíso', lat: -33.5933, lon: -71.6217 },
  { id: 'pichilemu', name: 'Pichilemu', region: "O'Higgins", lat: -34.3871, lon: -72.0034 },
  { id: 'iloca', name: 'Iloca', region: 'Maule', lat: -34.9333, lon: -72.1833 },
  { id: 'constitucion', name: 'Constitución', region: 'Maule', lat: -35.3333, lon: -72.4167 },
  { id: 'pelluhue', name: 'Pelluhue / Curanipe', region: 'Maule', lat: -35.8167, lon: -72.6333 },
  { id: 'cobquecura', name: 'Cobquecura', region: 'Ñuble', lat: -36.1333, lon: -72.7833 },
  { id: 'dichato', name: 'Dichato / Tomé', region: 'Biobío', lat: -36.5469, lon: -72.9361 },
  { id: 'talcahuano', name: 'Talcahuano / Concepción', region: 'Biobío', lat: -36.7167, lon: -73.1167 },
  { id: 'lebu', name: 'Lebu', region: 'Biobío', lat: -37.6083, lon: -73.65 },
  { id: 'puertosaavedra', name: 'Puerto Saavedra', region: 'La Araucanía', lat: -38.7833, lon: -73.4 },
  { id: 'niebla', name: 'Niebla / Valdivia', region: 'Los Ríos', lat: -39.8667, lon: -73.4 },
  { id: 'maullin', name: 'Maullín', region: 'Los Lagos', lat: -41.6167, lon: -73.6 },
  { id: 'puertomontt', name: 'Puerto Montt', region: 'Los Lagos', lat: -41.4717, lon: -72.9367 },
  { id: 'ancud', name: 'Ancud', region: 'Los Lagos', lat: -41.8697, lon: -73.8203 },
  { id: 'castro', name: 'Castro', region: 'Los Lagos', lat: -42.4808, lon: -73.7625 },
  { id: 'chaiten', name: 'Chaitén', region: 'Los Lagos', lat: -42.9167, lon: -72.7167 },
  { id: 'puertoaysen', name: 'Puerto Aysén / Chacabuco', region: 'Aysén', lat: -45.4, lon: -72.6833 },
  { id: 'puntaarenas', name: 'Punta Arenas', region: 'Magallanes', lat: -53.1638, lon: -70.9171 },
  { id: 'puertowilliams', name: 'Puerto Williams', region: 'Magallanes', lat: -54.9333, lon: -67.6167 },
  { id: 'juanfernandez', name: 'Juan Fernández', region: 'Valparaíso', lat: -33.6386, lon: -78.8303 },
  { id: 'rapanui', name: 'Rapa Nui (Hanga Roa)', region: 'Valparaíso', lat: -27.1497, lon: -109.4294 },
];

const pad = (n) => String(n).padStart(2, '0');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// 'AAAA-MM-DD' de un instante en hora de Chile
function chileDateKey(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const get = (t) => (parts.find((p) => p.type === t) || {}).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function weekdayIndex(key) {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = lunes
}

// Los 7 días (lunes a domingo) de la semana actual (offset 0) o la siguiente (offset 1), en hora de Chile
function weekDays(now = Date.now(), offset = 0) {
  const today = chileDateKey(now);
  const monday = addDays(today, -weekdayIndex(today) + 7 * (offset || 0));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

function dayLabel(key) {
  const [, m, d] = key.split('-').map(Number);
  return { weekday: WEEKDAYS[weekdayIndex(key)], date: `${d} ${MONTHS[m - 1]}` };
}

const f4 = (v) => Number(v).toFixed(4);

function weekForecastUrl(lat, lon, days) {
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${f4(lat)}&longitude=${f4(lon)}` +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,' +
    'wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,sunrise,sunset' +
    `&wind_speed_unit=kn&timezone=${encodeURIComponent(TZ)}&start_date=${days[0]}&end_date=${days[days.length - 1]}`
  );
}

function weekMarineUrl(lat, lon, days) {
  return (
    `https://marine-api.open-meteo.com/v1/marine?latitude=${f4(lat)}&longitude=${f4(lon)}` +
    '&daily=wave_height_max,wave_period_max&hourly=sea_level_height_msl' +
    `&timezone=${encodeURIComponent(TZ)}&start_date=${days[0]}&end_date=${days[days.length - 1]}`
  );
}

function geocodeUrl(name) {
  return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(String(name || '').trim())}&count=10&language=es&countryCode=CL&format=json`;
}

function parseGeocode(json) {
  const list = (json && Array.isArray(json.results) ? json.results : []).filter((r) => num(r.latitude) !== null && num(r.longitude) !== null);
  return list.map((r) => ({
    id: `geo:${r.id || `${r.latitude},${r.longitude}`}`,
    name: r.name,
    region: [r.admin2, r.admin1].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

function dailyIndex(daily) {
  const idx = {};
  if (daily && Array.isArray(daily.time)) daily.time.forEach((t, i) => (idx[String(t).slice(0, 10)] = i));
  return idx;
}

const pick = (daily, field, i) => (daily && Array.isArray(daily[field]) && i !== undefined ? num(daily[field][i]) : null);

// "2026-12-22T06:12" (hora local) -> "06:12"
const hhmm = (s) => (typeof s === 'string' && /T\d{2}:\d{2}/.test(s) ? s.slice(11, 16) : null);

// Une forecast + marine en 7 días. todayKey marca los días que ya pasaron.
function parseWeek(forecast, marine, days, todayKey) {
  const fd = forecast && forecast.daily;
  const md = marine && marine.daily;
  const fi = dailyIndex(fd);
  const mi = dailyIndex(md);
  const series = marine ? parseTideSeries(marine) : null;
  const extrema = series ? findTideExtrema(series) : [];
  return days.map((key) => {
    const i = fi[key];
    const j = mi[key];
    const code = fd && Array.isArray(fd.weather_code) && i !== undefined ? fd.weather_code[i] : null;
    const sky = wmoInfo(code);
    const [y, m, d] = key.split('-').map(Number);
    const noon = Date.UTC(y, m - 1, d, 15, 0); // ~12:00 en Chile
    const moon = moonInfo(new Date(noon));
    return {
      key,
      ...dayLabel(key),
      past: !!todayKey && key < todayKey,
      today: key === todayKey,
      hasWeather: i !== undefined && code !== null,
      sky: sky.text,
      icon: sky.icon,
      skyKind: skyKind(code),
      tMax: pick(fd, 'temperature_2m_max', i),
      tMin: pick(fd, 'temperature_2m_min', i),
      rainMm: pick(fd, 'precipitation_sum', i),
      rainProb: pick(fd, 'precipitation_probability_max', i),
      windKn: pick(fd, 'wind_speed_10m_max', i),
      gustKn: pick(fd, 'wind_gusts_10m_max', i),
      windFrom: pick(fd, 'wind_direction_10m_dominant', i),
      sunrise: fd && Array.isArray(fd.sunrise) && i !== undefined ? hhmm(fd.sunrise[i]) : null,
      sunset: fd && Array.isArray(fd.sunset) && i !== undefined ? hhmm(fd.sunset[i]) : null,
      waveM: pick(md, 'wave_height_max', j),
      wavePeriod: pick(md, 'wave_period_max', j),
      tides: extrema.filter((e) => chileDateKey(e.t) === key),
      moon: { name: moon.name, emoji: moon.emoji, illuminationPct: moon.illuminationPct },
    };
  });
}

// Riesgo simple para kayak (mismos umbrales que el aviso del zarpe: viento 15 kn / ráfaga 20 kn / olas 1,5 m)
function dayRisk(day) {
  if (!day || !day.hasWeather) return null;
  const w = day.windKn || 0;
  const g = day.gustKn || 0;
  const h = day.waveM || 0;
  if (w >= 15 || g >= 22 || h >= 2) return 'bad';
  if (w >= 10 || g >= 16 || h >= 1.3) return 'warn';
  return 'good';
}

module.exports = {
  TZ,
  CHILE_PLACES,
  WEEKDAYS,
  chileDateKey,
  addDays,
  weekdayIndex,
  weekDays,
  dayLabel,
  weekForecastUrl,
  weekMarineUrl,
  geocodeUrl,
  parseGeocode,
  parseWeek,
  dayRisk,
};
