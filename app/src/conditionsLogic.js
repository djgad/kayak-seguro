// v0.5 — Barra superior: hora en vivo (America/Santiago) y "condiciones actuales" (temperatura, viento,
// ráfagas, oleaje e ícono del tiempo según el código WMO de Open-Meteo). Lógica pura, probada con node --test.
'use strict';

const KN_TO_KMH = 1.852;
const TZ = 'America/Santiago';
const CONDITIONS_MAX_AGE_MS = 10 * 60000; // se refresca cada 10 min
const CONDITIONS_STALE_MS = 3 * 3600000; // más de 3 h: se muestra como "antiguo"

// ---------- Códigos WMO (weather_code) -> texto en español + ícono ----------
const WMO = [
  [[0], 'Despejado', '☀️'],
  [[1], 'Mayormente despejado', '🌤️'],
  [[2], 'Parcialmente nublado', '⛅'],
  [[3], 'Nublado', '☁️'],
  [[45, 48], 'Niebla', '🌫️'],
  [[51], 'Llovizna débil', '🌦️'],
  [[53], 'Llovizna', '🌦️'],
  [[55], 'Llovizna intensa', '🌧️'],
  [[56, 57], 'Llovizna helada', '🌧️'],
  [[61], 'Lluvia débil', '🌦️'],
  [[63], 'Lluvia', '🌧️'],
  [[65], 'Lluvia intensa', '🌧️'],
  [[66, 67], 'Lluvia helada', '🌧️'],
  [[71], 'Nieve débil', '🌨️'],
  [[73], 'Nieve', '🌨️'],
  [[75], 'Nieve intensa', '❄️'],
  [[77], 'Granos de nieve', '🌨️'],
  [[80], 'Chubascos débiles', '🌦️'],
  [[81], 'Chubascos', '🌧️'],
  [[82], 'Chubascos violentos', '⛈️'],
  [[85, 86], 'Chubascos de nieve', '🌨️'],
  [[95], 'Tormenta eléctrica', '⛈️'],
  [[96, 99], 'Tormenta con granizo', '⛈️'],
];

function wmoInfo(code) {
  const c = typeof code === 'string' && /^\d+$/.test(code) ? Number(code) : code;
  if (typeof c !== 'number' || !Number.isFinite(c)) return { text: 'Sin datos', icon: '🌡️', code: null };
  const row = WMO.find((r) => r[0].includes(c));
  if (!row) return { text: 'Tiempo variable', icon: '🌡️', code: c };
  return { text: row[1], icon: row[2], code: c };
}

// v1.3.5: tipo de cielo para el fondo de las tarjetas del pronóstico semanal
function skyKind(code) {
  const c = typeof code === 'string' && /^\d+$/.test(code) ? Number(code) : code;
  if (typeof c !== 'number' || !Number.isFinite(c)) return null;
  if (c === 0) return 'clear';
  if (c === 1 || c === 2) return 'partly';
  if (c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 95) return 'storm';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
  return 'cloudy';
}

// ---------- Viento ----------
const CARDINALS_ES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
function cardinal(deg) {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return '—';
  const d = ((deg % 360) + 360) % 360;
  return CARDINALS_ES[Math.round(d / 22.5) % 16];
}

function kmh(kn) {
  return typeof kn === 'number' && Number.isFinite(kn) ? kn * KN_TO_KMH : null;
}

// El viento se informa "desde donde viene"; la flecha apunta hacia donde sopla (giro en grados, 0 = ↑ norte).
function windArrowRotation(fromDeg) {
  if (typeof fromDeg !== 'number' || !Number.isFinite(fromDeg)) return 0;
  return (((fromDeg + 180) % 360) + 360) % 360;
}

// ---------- URLs de Open-Meteo ----------
function round3(v) {
  return Math.round(v * 1000) / 1000;
}
function currentUrl(lat, lon) {
  return (
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${round3(lat)}&longitude=${round3(lon)}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m' +
    '&wind_speed_unit=kn&timezone=auto'
  );
}
function marineCurrentUrl(lat, lon) {
  return `https://marine-api.open-meteo.com/v1/marine?latitude=${round3(lat)}&longitude=${round3(lon)}&current=wave_height&timezone=auto`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// forecast: cuerpo JSON de /v1/forecast; marine: cuerpo de /v1/marine o null. Devuelve null si no hay datos de viento ni temperatura.
function parseCurrent(forecast, marine, now = Date.now(), pos = null) {
  const c = forecast && forecast.current;
  if (!c || typeof c !== 'object') return null;
  const tempC = num(c.temperature_2m);
  const windKn = num(c.wind_speed_10m);
  if (tempC === null && windKn === null) return null;
  const gustKn = num(c.wind_gusts_10m);
  const dirDeg = num(c.wind_direction_10m);
  const wave = marine && marine.current ? num(marine.current.wave_height) : null;
  const w = wmoInfo(c.weather_code);
  return {
    at: typeof now === 'number' ? now : new Date(now).getTime(),
    tempC,
    code: w.code,
    text: w.text,
    icon: w.icon,
    windKn,
    windKmh: kmh(windKn),
    gustKn,
    gustKmh: kmh(gustKn),
    dirDeg,
    dirText: cardinal(dirDeg),
    arrowDeg: windArrowRotation(dirDeg),
    waveM: wave,
    lat: pos && typeof pos.lat === 'number' ? pos.lat : null,
    lon: pos && typeof pos.lon === 'number' ? pos.lon : null,
  };
}

const dec1 = (v) => v.toFixed(1).replace('.', ',');

// Textos cortos para la barra superior.
function conditionsTexts(c) {
  if (!c) return { temp: 'sin datos', wind: null, gust: null, wave: null, sky: null };
  return {
    temp: c.tempC === null ? '—' : `${Math.round(c.tempC)}°C`,
    wind: c.windKn === null ? null : `${Math.round(c.windKn)} kn · ${Math.round(c.windKmh)} km/h ${c.dirText !== '—' ? c.dirText : ''}`.trim(),
    gust: c.gustKn === null ? null : `ráf. ${Math.round(c.gustKn)} kn`,
    wave: c.waveM === null ? null : `olas ${dec1(c.waveM)} m`,
    sky: c.text,
  };
}

// ¿Hay que volver a consultar? (sin datos, más de 10 min, o se movió más de ~5 km)
function needsRefresh(c, now = Date.now(), pos = null) {
  if (!c || typeof c.at !== 'number') return true;
  if (now - c.at >= CONDITIONS_MAX_AGE_MS) return true;
  if (pos && typeof pos.lat === 'number' && typeof c.lat === 'number') {
    if (Math.abs(pos.lat - c.lat) > 0.05 || Math.abs(pos.lon - c.lon) > 0.05) return true;
  }
  return false;
}

function isStale(c, now = Date.now()) {
  return !c || typeof c.at !== 'number' || now - c.at > CONDITIONS_STALE_MS;
}

// ---------- Reloj HH:MM:SS en America/Santiago ----------
const pad = (n) => String(n).padStart(2, '0');
let fmtCache = null;
function partsInZone(date, tz) {
  try {
    if (!fmtCache || fmtCache.tz !== tz) {
      fmtCache = {
        tz,
        f: new Intl.DateTimeFormat('es-CL', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
      };
    }
    const parts = fmtCache.f.formatToParts(date);
    const get = (t) => {
      const p = parts.find((x) => x.type === t);
      return p ? Number(p.value) : NaN;
    };
    const h = get('hour') % 24;
    const m = get('minute');
    const s = get('second');
    if ([h, m, s].some((v) => !Number.isFinite(v))) return null;
    return { h, m, s };
  } catch {
    return null;
  }
}

// "14:05:09". Si el motor JS no sabe de zonas horarias, usa la hora del teléfono.
function formatClockSeconds(date = new Date(), tz = TZ) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '--:--:--';
  const p = partsInZone(d, tz) || { h: d.getHours(), m: d.getMinutes(), s: d.getSeconds() };
  return `${pad(p.h)}:${pad(p.m)}:${pad(p.s)}`;
}

const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// "vie 18 dic" en America/Santiago
function formatDayShort(date = new Date(), tz = TZ) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'numeric' });
    const parts = f.formatToParts(d);
    const wd = (parts.find((p) => p.type === 'weekday') || {}).value;
    const day = Number((parts.find((p) => p.type === 'day') || {}).value);
    const mon = Number((parts.find((p) => p.type === 'month') || {}).value);
    const idx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd);
    if (idx >= 0 && day && mon) return `${DAYS[idx]} ${day} ${MONTHS[mon - 1]}`;
  } catch {}
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

module.exports = {
  skyKind,
  TZ,
  CONDITIONS_MAX_AGE_MS,
  CONDITIONS_STALE_MS,
  wmoInfo,
  cardinal,
  kmh,
  windArrowRotation,
  currentUrl,
  marineCurrentUrl,
  parseCurrent,
  conditionsTexts,
  needsRefresh,
  isStale,
  formatClockSeconds,
  formatDayShort,
};
