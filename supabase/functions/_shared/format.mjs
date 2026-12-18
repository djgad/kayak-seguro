// Utilidades compartidas por las Edge Functions (JS puro, sin dependencias: corre en Deno y en Node para pruebas).
// UTM: copia de shared/utm.js (Snyder, USGS PP 1395). Horas en America/Santiago como el servidor Node.
export const TZ = 'America/Santiago';

const a = 6378137.0;
const f = 1 / 298.257223563;
const k0 = 0.9996;
const e2 = f * (2 - f);
const ep2 = e2 / (1 - e2);

export function zoneFor(lat, lon) {
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31;
    else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35;
    else if (lon >= 33 && lon < 42) zone = 37;
  }
  return zone;
}

function bandLetter(lat) {
  const letters = 'CDEFGHJKLMNPQRSTUVWXX';
  if (lat < -80 || lat > 84) return 'Z';
  return letters[Math.floor((lat + 80) / 8)];
}

export function toUTM(lat, lon, forceZone) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || isNaN(lat) || isNaN(lon)) throw new Error('lat/lon inválidos');
  const zone = forceZone || zoneFor(lat, lon);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
  const phi = lat * Math.PI / 180;
  const lam = lon * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (lam - lon0);
  const M = a * (
    (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi)
  );
  const easting = k0 * N * (A + (1 - T + C) * A ** 3 / 6
    + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  let northing = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2
    + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24
    + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720));
  const hemisphere = lat < 0 ? 'S' : 'N';
  if (lat < 0) northing += 10000000;
  return { zone, band: bandLetter(lat), hemisphere, easting, northing };
}

export function formatUTM(lat, lon) {
  const u = toUTM(lat, lon);
  return `${u.zone}${u.band} ${u.easting.toFixed(2)} E ${u.northing.toFixed(2)} N (WGS84 / UTM ${u.zone}${u.hemisphere})`;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function utmInfo(lat, lon) {
  const u = toUTM(lat, lon);
  return {
    zone: u.zone, band: u.band, hemisphere: u.hemisphere,
    easting: Math.round(u.easting * 100) / 100,
    northing: Math.round(u.northing * 100) / 100,
    text: formatUTM(lat, lon),
  };
}

export function trackLengthMeters(track) {
  let m = 0;
  for (let i = 1; i < track.length; i++) m += haversineMeters(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon);
  return m;
}

export function formatTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(iso));
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function escapeXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

export function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

export function parseLatLon(lat, lon) {
  const la = typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : lat;
  const lo = typeof lon === 'string' && lon.trim() !== '' ? Number(lon) : lon;
  if (!isNum(la) || !isNum(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) return null;
  return { lat: la, lon: lo };
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export function jsonResponse(status, body, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra } });
}
