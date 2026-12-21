// Lógica pura del SMS automático de emergencia (sin React Native, se prueba con `node --test`).
// El texto va en el alfabeto GSM (sin emojis ni tildes que no existan en GSM) para que quepa en ≤ 3 SMS.
'use strict';
const { toUTM } = require('./lib/utm');

const MAX_SEGMENTS = 3;
const RETRY_AFTER_MS = 2 * 60 * 1000; // reintento a los contactos que fallaron, si se vuelve a llamar
const MAX_TRIES = 3;
const LOG_KEEP = 30;

// ---------- Alfabeto GSM 03.38 ----------
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
const BASIC = new Set(GSM_BASIC);
const EXT = new Set(GSM_EXT);
const REPLACE = { '“': '"', '”': '"', '«': '"', '»': '"', '‘': "'", '’': "'", '´': "'", '–': '-', '—': '-', '…': '...', '\t': ' ', '·': '-', '°': 'o', 'º': 'o', 'ª': 'a' };

// Deja el texto en GSM: conserva lo que existe (ñ, é, ü…), quita tildes del resto (á→a, ó→o) y descarta emojis.
function toGsm(text) {
  let out = '';
  for (const ch of String(text == null ? '' : text)) {
    if (BASIC.has(ch) || EXT.has(ch)) { out += ch; continue; }
    if (REPLACE[ch] !== undefined) { out += REPLACE[ch]; continue; }
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base && [...base].every((c) => BASIC.has(c))) out += base;
    // otro carácter (emoji, símbolo): se omite
  }
  return out.replace(/ {2,}/g, ' ');
}

const isGsm = (text) => [...String(text)].every((c) => BASIC.has(c) || EXT.has(c));

// { encoding: 'gsm'|'ucs2', units, segments }
function smsSegments(text) {
  const s = String(text == null ? '' : text);
  if (isGsm(s)) {
    let units = 0;
    for (const c of s) units += EXT.has(c) ? 2 : 1;
    return { encoding: 'gsm', units, segments: units <= 160 ? 1 : Math.ceil(units / 153) };
  }
  const units = s.length; // UTF-16
  return { encoding: 'ucs2', units, segments: units <= 70 ? 1 : Math.ceil(units / 67) };
}

// ---------- Posición ----------
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

// Acepta {lat, lon, t}, {latitude, longitude}, {coords:{latitude, longitude}, timestamp}. null si no es válida.
function normalizePosition(p) {
  if (!p || typeof p !== 'object') return null;
  const c = p.coords && typeof p.coords === 'object' ? p.coords : p;
  const lat = num(c.lat !== undefined ? c.lat : c.latitude);
  const lon = num(c.lon !== undefined ? c.lon : c.longitude !== undefined ? c.longitude : c.lng);
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180 || (lat === 0 && lon === 0)) return null;
  const tRaw = p.t !== undefined ? p.t : p.timestamp !== undefined ? p.timestamp : p.time !== undefined ? p.time : p.at;
  const t = tRaw === undefined || tRaw === null ? null : new Date(tRaw);
  return { lat, lon, t: t && !isNaN(t.getTime()) ? t : null };
}

// La posición más útil: la que pasa la app (GPS actual) > última del zarpe > la del SOS > el punto de zarpe
function pickPosition(position, trip) {
  const t = trip || {};
  return (
    normalizePosition(position) ||
    normalizePosition(t.lastPosition) ||
    (t.sos ? normalizePosition({ lat: t.sos.lat, lon: t.sos.lon, t: t.sos.at }) : null) ||
    normalizePosition(t.startPosition) ||
    null
  );
}

// ---------- Texto ----------
const pad = (n) => String(n).padStart(2, '0');
function clock(d) {
  const x = d instanceof Date ? d : new Date(d);
  return isNaN(x.getTime()) ? null : `${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
function clockDay(d) {
  const x = d instanceof Date ? d : new Date(d);
  return isNaN(x.getTime()) ? '--:--' : `${pad(x.getHours())}:${pad(x.getMinutes())} del ${pad(x.getDate())}-${pad(x.getMonth() + 1)}`;
}
const clip = (s, n) => {
  const t = toGsm(String(s || '')).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trim()}.` : t;
};

function headline(reason, name, eta, note) {
  const at = clock(eta);
  switch (reason) {
    case 'test':
      return `PRUEBA KAYAK SEGURO: mensaje de prueba de ${name}. No es una emergencia.`;
    case 'sos':
      return `ALERTA KAYAK SEGURO: ${name} activó SOS y necesita ayuda en el mar.${note ? ` Mensaje: "${note}".` : ''}`;
    case 'vuelco':
      return `ALERTA KAYAK SEGURO: posible vuelco de ${name}. No respondió a la alerta del teléfono.`;
    case 'no_llego':
      return `ALERTA KAYAK SEGURO: ${name} no ha llegado a tierra${at ? ` (debía llegar a las ${at})` : ''}.`;
    default:
      return `ALERTA KAYAK SEGURO: ${name} no confirmó su regreso del mar${at ? ` (debía llegar a las ${at})` : ''}.`;
  }
}

function positionLines(pos, withLatLon) {
  if (!pos) return ['Sin posición GPS registrada.'];
  const u = toUTM(pos.lat, pos.lon);
  const when = pos.t ? ` ${clock(pos.t)}` : '';
  const lines = [`Posición${when}: UTM ${u.zone}${u.band} ${Math.round(u.easting)} E ${Math.round(u.northing)} N (WGS84/UTM ${u.zone}${u.hemisphere})`];
  if (withLatLon) lines.push(`Lat ${pos.lat.toFixed(5)} Lon ${pos.lon.toFixed(5)}`);
  lines.push(`https://maps.google.com/?q=${pos.lat.toFixed(6)},${pos.lon.toFixed(6)}`);
  return lines;
}

// Texto del SMS (GSM, ≤ 3 partes). reason: 'sos' | 'vuelco' | 'no_confirmo' | 'no_llego' | 'test'
function buildEmergencySms({ name, reason, position, eta, note, now = new Date() } = {}) {
  const who = clip(name, 40) || 'Kayakista';
  const pos = normalizePosition(position);
  const closing = reason === 'test' ? 'Si recibes esto, el SMS automático funciona.' : 'Si no responde, llama a la Armada 137.';
  const build = (n, nt, latlon) =>
    toGsm([headline(reason, n, eta, nt), ...positionLines(pos, latlon), `Hora: ${clockDay(now)}`, closing].join('\n'));
  const candidates = [
    build(who, clip(note, 120), true),
    build(who, clip(note, 40), true),
    build(who, '', true),
    build(clip(who, 20), '', true),
    build(clip(who, 20), '', false),
  ];
  for (const c of candidates) if (smsSegments(c).segments <= MAX_SEGMENTS) return c;
  return candidates[candidates.length - 1].slice(0, 153 * MAX_SEGMENTS);
}

// ---------- Destinatarios ----------
// Contactos con teléfono válido (+ y 8 a 15 dígitos), sin repetir
function smsRecipients(contacts) {
  const seen = new Set();
  const out = [];
  for (const c of Array.isArray(contacts) ? contacts : []) {
    if (!c || typeof c.phone !== 'string') continue;
    const phone = c.phone.replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone) || seen.has(phone)) continue;
    seen.add(phone);
    out.push({ name: String(c.name || '').trim() || phone, phone });
  }
  return out;
}

function reasonFor(reason, trip) {
  const r = reason || (trip && trip.emergencyReason) || 'no_confirmo';
  return ['sos', 'vuelco', 'no_confirmo', 'no_llego'].includes(r) ? r : r === 'manual' ? 'sos' : 'no_confirmo';
}

// ---------- No repetir (mismo zarpe + mismo motivo) ----------
// log: { [key]: { at, emergencyAt, ok, sentTo: [phones], tries } }
// newEvent: SOS/vuelco pedido en un zarpe que NO está en emergencia (p. ej. otro SOS después de "estoy a salvo").
// Devuelve { send, key, exclude: [phones ya avisados], adopt?: emergencyAt para guardar sin enviar }
const NEW_EVENT_GAP_MS = 30 * 60 * 1000;
function smsDedupDecision(log, { tripId, reason, emergencyAt, nowMs = Date.now(), newEvent = false }) {
  const key = `${tripId}|${reason}`;
  const prev = log && log[key];
  if (!prev) return { send: true, key, exclude: [] };
  if (emergencyAt && prev.emergencyAt && prev.emergencyAt !== emergencyAt) return { send: true, key, exclude: [], fresh: true }; // otra emergencia
  // otro SOS después de que la emergencia anterior quedó registrada (o hace más de 30 min): se avisa de nuevo
  if (newEvent && (prev.emergencyAt || nowMs - (prev.at || 0) >= NEW_EVENT_GAP_MS)) return { send: true, key, exclude: [], fresh: true };
  if (!prev.ok && (prev.tries || 1) < MAX_TRIES && nowMs - (prev.at || 0) >= RETRY_AFTER_MS) {
    return { send: true, key, exclude: Array.isArray(prev.sentTo) ? prev.sentTo : [], retry: true };
  }
  return { send: false, key, exclude: [], adopt: emergencyAt && !prev.emergencyAt ? emergencyAt : undefined };
}

// Deja sólo los LOG_KEEP registros más recientes
function pruneSmsLog(log) {
  const entries = Object.entries(log || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, LOG_KEEP);
  return Object.fromEntries(entries);
}

// v0.9.4 — Temporizador LOCAL (en el teléfono, sin internet ni servidor): lo revisa la tarea de ubicación en segundo
// plano (servicio en primer plano, corre cada ~5 s aunque la pantalla esté apagada). Mismas reglas que el vigilante:
// sin confirmar a la hora de arribo -> 'no_confirmo'; confirmó que vuelve y no llegó al plazo -> 'no_llego'.
// Devuelve el motivo o null.
const LOCAL_RETURN_GRACE_MS = 30 * 60 * 1000;
function localEmergencyDue(trip, nowMs = Date.now()) {
  if (!trip || !trip.id) return null;
  const t = (v) => {
    const n = v ? new Date(v).getTime() : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const eta = t(trip.eta);
  if (trip.status === 'active' || trip.status === 'alarm') {
    return eta !== null && nowMs >= eta ? 'no_confirmo' : null;
  }
  if (trip.status === 'returning') {
    const dl = t(trip.returnDeadline) ?? (eta !== null ? eta + LOCAL_RETURN_GRACE_MS : null);
    return dl !== null && nowMs >= dl ? 'no_llego' : null;
  }
  return null;
}

module.exports = {
  localEmergencyDue,
  MAX_SEGMENTS,
  RETRY_AFTER_MS,
  MAX_TRIES,
  toGsm,
  isGsm,
  smsSegments,
  normalizePosition,
  pickPosition,
  buildEmergencySms,
  smsRecipients,
  reasonFor,
  smsDedupDecision,
  pruneSmsLog,
};
