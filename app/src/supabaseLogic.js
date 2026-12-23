// Lógica pura de la conexión con Supabase (sin imports de React Native) para probarla con `node --test`.
// Convierte errores de Supabase a mensajes en español, filas de la base al formato que usan las pantallas
// (el mismo de CONTRACT.md) y avisos (tabla alerts) a los eventos que antes llegaban por Socket.io.
'use strict';

const { formatUTM, toUTM } = require('./lib/utm');

const OPEN_STATUSES = ['active', 'alarm', 'returning', 'emergency'];
const ALERT_MAX_AGE_MS = 6 * 3600000; // avisos más viejos que esto se marcan vistos sin mostrarlos

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status; // 0 = sin conexión / tiempo agotado
    this.data = data;
  }
}

function readConfig(extra) {
  const e = extra || {};
  const url = String(e.supabaseUrl || '').trim().replace(/\/+$/, '');
  const anonKey = String(e.supabaseAnonKey || '').trim();
  const valid = /^https?:\/\/[^\s/]+/i.test(url) && anonKey.length > 20;
  return { url, anonKey, configured: valid };
}

const NETWORK_RE = /network request failed|failed to fetch|fetch failed|load failed|aborted|aborterror|timeout|timed out|networkerror|typeerror/i;

// Error de PostgREST / supabase-js -> ApiError con mensaje en español y status HTTP
function toApiError(error, status) {
  if (error instanceof ApiError) return error;
  const e = error || {};
  const code = String(e.code || '');
  const raw = String(e.message || e.error_description || e.msg || '');
  if (/^PT\d{3}$/.test(code)) return new ApiError(raw || 'Solicitud rechazada.', Number(code.slice(2)), e);
  if (code === 'PGRST301' || code === 'PGRST303' || code === 'PGRST302' || status === 401) {
    return new ApiError('Tu sesión expiró. Vuelve a ingresar.', 401, e);
  }
  if (code === 'PGRST202' || code === '42883' || code === 'PGRST205' || code === '42P01') {
    return new ApiError('Falta instalar una actualización de la base de datos de Kayak Seguro en Supabase. Avísale al administrador.', 404, e);
  }
  if (code === '42501' || status === 403) return new ApiError('No tienes permiso para esta acción.', 403, e);
  if (!status && (NETWORK_RE.test(raw) || !code)) {
    return new ApiError('No se pudo conectar con Supabase. Revisa tu señal de internet.', 0, e);
  }
  if (status >= 500) return new ApiError('Error en el servidor de Supabase. Intenta de nuevo.', status, e);
  return new ApiError(raw || `Supabase respondió con error ${status}.`, status || 400, e);
}

const AUTH_MESSAGES = {
  invalid_credentials: 'Correo o contraseña incorrectos.',
  email_not_confirmed: 'Tu correo aún no está confirmado. Abre el link que te enviamos y vuelve a ingresar.',
  user_already_exists: 'Ya existe una cuenta con ese correo. Inicia sesión.',
  email_exists: 'Ya existe una cuenta con ese correo. Inicia sesión.',
  weak_password: 'La contraseña es muy débil: usa al menos 6 caracteres.',
  email_address_invalid: 'Ingresa un correo electrónico válido.',
  validation_failed: 'Revisa el correo y la contraseña.',
  signup_disabled: 'La creación de cuentas está desactivada en este proyecto.',
  over_email_send_rate_limit: 'Se enviaron demasiados correos. Espera unos minutos e intenta de nuevo.',
  over_request_rate_limit: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
  provider_disabled: 'El ingreso con Google no está activado en Supabase.',
  bad_jwt: 'Tu sesión expiró. Vuelve a ingresar.',
  session_not_found: 'Tu sesión expiró. Vuelve a ingresar.',
};

function authError(error) {
  const e = error || {};
  const code = String(e.code || '');
  const msg = String(e.message || '');
  if (AUTH_MESSAGES[code]) return new ApiError(AUTH_MESSAGES[code], e.status || 400, e);
  if (/invalid login credentials/i.test(msg)) return new ApiError(AUTH_MESSAGES.invalid_credentials, 400, e);
  if (/email not confirmed/i.test(msg)) return new ApiError(AUTH_MESSAGES.email_not_confirmed, 400, e);
  if (/already registered|already exists/i.test(msg)) return new ApiError(AUTH_MESSAGES.user_already_exists, 422, e);
  if (/password/i.test(msg) && /(6|characters|weak)/i.test(msg)) return new ApiError(AUTH_MESSAGES.weak_password, 422, e);
  if (/nonce/i.test(msg)) return new ApiError('Google: el inicio de sesión no se pudo verificar (nonce). Intenta de nuevo.', 400, e);
  if (!e.status || NETWORK_RE.test(msg)) return new ApiError('No se pudo conectar con Supabase. Revisa tu señal de internet.', 0, e);
  return new ApiError(msg || 'No se pudo completar el ingreso.', e.status || 400, e);
}

function reportUrlFor(baseUrl, tripId, key) {
  if (!tripId || !key) return null;
  return `${String(baseUrl || '').replace(/\/+$/, '')}/functions/v1/report?trip=${encodeURIComponent(tripId)}&k=${encodeURIComponent(key)}`;
}

// Un link relativo ("/functions/v1/report?...", cuando settings.public_url está vacío) se completa con la URL del proyecto.
function absolutizeUrl(url, baseUrl) {
  if (!url || typeof url !== 'string') return url || null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${String(baseUrl || '').replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
}

function fixTrip(trip, baseUrl) {
  if (!trip || typeof trip !== 'object') return trip || null;
  return { ...trip, reportUrl: absolutizeUrl(trip.reportUrl, baseUrl) || reportUrlFor(baseUrl, trip.id, trip.reportKey) };
}

const iso = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

function utmObj(lat, lon) {
  const u = toUTM(lat, lon);
  return {
    zone: u.zone, band: u.band, hemisphere: u.hemisphere,
    easting: Math.round(u.easting * 100) / 100, northing: Math.round(u.northing * 100) / 100,
    text: formatUTM(lat, lon),
  };
}

// Fila de public.trips (Realtime) -> objeto trip de CONTRACT.md (sin track, pointCount ni catchCount)
function rowToTrip(row, { baseUrl, alarmMinutesBefore = 20 } = {}) {
  if (!row || !row.id) return null;
  const has = (a, b) => typeof a === 'number' && typeof b === 'number';
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    status: row.status,
    departedAt: iso(row.departed_at),
    eta: iso(row.eta),
    alarmAt: iso(row.alarm_at),
    alarmTriggeredAt: iso(row.alarm_triggered_at),
    confirmedAt: iso(row.confirmed_at),
    arrivedAt: iso(row.arrived_at),
    emergencyAt: iso(row.emergency_at),
    startPosition: has(row.start_lat, row.start_lon)
      ? { lat: row.start_lat, lon: row.start_lon, t: iso(row.start_t), utm: utmObj(row.start_lat, row.start_lon) }
      : null,
    lastPosition: has(row.last_lat, row.last_lon)
      ? {
          lat: row.last_lat, lon: row.last_lon, t: iso(row.last_t), accuracy: row.last_accuracy ?? null,
          speed: row.last_speed ?? null, heading: row.last_heading ?? null,
          utm: utmObj(row.last_lat, row.last_lon), utmText: formatUTM(row.last_lat, row.last_lon),
        }
      : null,
    reportKey: row.report_key,
    reportUrl: reportUrlFor(baseUrl, row.id, row.report_key),
    alarmMinutesBefore,
    emergencyReason: row.emergency_reason || null,
    returnDeadline: iso(row.return_deadline),
    returnCheckAt: iso(row.return_check_at),
    arrivalCheckAt: iso(row.arrival_check_at),
    sos: row.sos || null,
    safeAt: iso(row.safe_at),
    lastSeenAt: iso(row.last_seen_at),
    weatherAtDeparture: row.weather_at_departure || null,
  };
}

function rowToCatch(r) {
  if (!r) return null;
  return {
    id: r.id, tripId: r.trip_id, userId: r.user_id, species: r.species,
    sizeCm: r.size_cm ?? null, weightKg: r.weight_kg ?? null, released: !!r.released, note: r.note ?? null,
    lat: r.lat ?? null, lon: r.lon ?? null, t: iso(r.t), utmText: r.utm_text ?? null, createdAt: iso(r.created_at),
    // v1.3: talla medida con foto o con la wincha RA (cuenta para el ranking)
    sizeSource: r.size_source === 'foto' ? 'foto' : 'manual', photoPath: r.photo_path ?? null,
    measure: r.measure && typeof r.measure === 'object' ? r.measure : null, rankingHidden: r.ranking_hidden === true,
  };
}

// Igual que optNumber de server/src/catches.js (acepta "12,5")
function optNumber(v, label, max) {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ApiError(`${label} debe ser un número.`, 400);
  if (n < 0) throw new ApiError(`${label} no puede ser negativo.`, 400);
  if (n > max) throw new ApiError(`${label} es demasiado grande (máximo ${max}).`, 400);
  return n;
}

// Datos del formulario de captura -> fila para insertar en public.catches (el trigger valida el resto)
function catchToRow(tripId, userId, data) {
  const d = data || {};
  const species = String(d.species ?? '').trim();
  if (!species) throw new ApiError('Indica la especie (species).', 400);
  if (d.released !== undefined && d.released !== null && typeof d.released !== 'boolean') throw new ApiError('released debe ser true o false.', 400);
  const row = {
    trip_id: tripId,
    user_id: userId,
    species,
    size_cm: optNumber(d.sizeCm, 'El largo (sizeCm)', 1000),
    weight_kg: optNumber(d.weightKg, 'El peso (weightKg)', 1000),
    released: d.released === true,
    note: d.note === undefined || d.note === null ? null : String(d.note).trim() || null,
  };
  if (typeof d.lat === 'number' && typeof d.lon === 'number') {
    row.lat = d.lat;
    row.lon = d.lon;
  }
  if (d.t) row.t = iso(d.t);
  // v1.3: medida con foto/wincha. photo_path lo pone data.addCatch después de subir la foto.
  if (d.sizeSource === 'foto' && d.measure && typeof d.measure === 'object') {
    row.size_source = 'foto';
    row.measure = d.measure;
    if (d.photoPath) row.photo_path = String(d.photoPath);
  }
  return row;
}

// v1.3: si la base aún no tiene las columnas nuevas, se guarda la captura sin ellas
function stripMeasureColumns(row) {
  const { size_source, photo_path, measure, ...rest } = row; // eslint-disable-line no-unused-vars
  return rest;
}

function isMissingColumnError(e) {
  const code = e && (e.code || (e.data && e.data.code) || (e.cause && e.cause.code));
  const msg = String((e && e.message) || '');
  return code === 'PGRST204' || code === '42703' || /column .* (does not exist|not find)|schema cache/i.test(msg);
}

// Fila de nearby_kayakers -> kayakista para el mapa. userId es un identificador opaco del zarpe (no el usuario).
function mapKayaker(r) {
  return {
    userId: r.marker_id, name: r.name, lat: r.lat, lon: r.lon, t: iso(r.t), status: r.status, distanceKm: r.distance_km,
    // v1.3.1: para la ficha del bote (null si la base aún no los entrega)
    speed: r.speed ?? null, heading: r.heading ?? null, accuracy: r.accuracy ?? null, departedAt: r.departed_at ? iso(r.departed_at) : null,
  };
}

function isAlertFresh(row, nowMs = Date.now()) {
  const t = Date.parse(row && row.created_at);
  return Number.isFinite(t) && nowMs - t <= ALERT_MAX_AGE_MS;
}

// Fila de public.alerts -> evento equivalente a los de Socket.io (CONTRACT.md)
function alertToEvent(row, baseUrl) {
  if (!row || !row.kind) return null;
  const p = row.payload || {};
  switch (row.kind) {
    case 'trip_alarm':
    case 'arrival_check':
      return { type: 'trip:alarm', trip: fixTrip(p.trip, baseUrl), minutesLeft: p.minutesLeft, kind: p.kind || (row.kind === 'arrival_check' ? 'arrival_check' : 'confirm') };
    case 'emergency_nearby':
      return { type: 'emergency:nearby', payload: { ...p, reportUrl: absolutizeUrl(p.reportUrl, baseUrl) } };
    case 'emergency_resolved':
      return { type: 'emergency:resolved', payload: p };
    default:
      return null;
  }
}

const OUTBOX_STATUS_ES = { simulated: 'Simulado (no enviado)', pending: 'Por enviar', sending: 'Enviando', sent: 'Enviado', failed: 'Error al enviar' };
const OUTBOX_KIND_ES = { emergency: 'Alerta', safe: 'A salvo', followup: 'Llegó bien' };

module.exports = {
  ApiError,
  OPEN_STATUSES,
  ALERT_MAX_AGE_MS,
  readConfig,
  toApiError,
  authError,
  reportUrlFor,
  absolutizeUrl,
  fixTrip,
  rowToTrip,
  rowToCatch,
  catchToRow,
  stripMeasureColumns,
  isMissingColumnError,
  optNumber,
  mapKayaker,
  isAlertFresh,
  alertToEvent,
  OUTBOX_STATUS_ES,
  OUTBOX_KIND_ES,
};
