// v0.6 — Puntos de pesca favoritos (privados de cada usuario, tabla fishing_spots) y mensaje de
// "Compartir seguimiento" para la familia. Lógica pura (sin React Native) para probarla con node --test.
'use strict';

const { cardinalEs, formatClock, formatDistance } = require('./logic');
const { bearingDeg, distanceM } = require('./arLogic');

const SPOT_NAME_MAX = 60;
const SPOT_NOTE_MAX = 300;

// Valida el formulario. Devuelve { ok, value: { name, note } } o { ok: false, error }.
function validateSpot({ name, note } = {}) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  if (!n) return { ok: false, error: 'Escribe un nombre para el punto (por ejemplo "Roca de las corvinas").' };
  if (n.length > SPOT_NAME_MAX) return { ok: false, error: `El nombre puede tener hasta ${SPOT_NAME_MAX} caracteres.` };
  const t = String(note || '').trim();
  if (t.length > SPOT_NOTE_MAX) return { ok: false, error: `La nota puede tener hasta ${SPOT_NOTE_MAX} caracteres.` };
  return { ok: true, value: { name: n, note: t || null } };
}

function validCoords(lat, lon) {
  return typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

// Fila nueva para insertar (user_id lo pone la base con auth.uid())
function spotToRow({ name, note, lat, lon }) {
  return { name, note: note || null, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
}

function rowToSpot(r) {
  if (!r) return null;
  const lat = Number(r.lat);
  const lon = Number(r.lon);
  if (!validCoords(lat, lon)) return null;
  return { id: r.id, name: r.name || 'Punto', note: r.note || '', lat, lon, createdAt: r.created_at || r.createdAt || null };
}

// Cola sin conexión: { localId, data: { name, note, lat, lon }, at }
function queuedToSpot(item) {
  return { ...item.data, note: item.data.note || '', id: item.localId, createdAt: item.at ? new Date(item.at).toISOString() : null, pending: true };
}

// Une los puntos guardados y los en cola (los en cola primero)
function mergeSpots(saved, queue) {
  const q = (queue || []).map(queuedToSpot);
  const ids = new Set((saved || []).map((s) => s.id));
  return [...q.filter((s) => !ids.has(s.id)), ...(saved || [])];
}

// Distancia y rumbo desde mi posición: "2,4 km · 135° SE"
function spotDistanceInfo(spot, me) {
  if (!spot || !me || !validCoords(me.lat, me.lon) || !validCoords(spot.lat, spot.lon)) return null;
  const d = distanceM(me.lat, me.lon, spot.lat, spot.lon);
  const b = bearingDeg(me.lat, me.lon, spot.lat, spot.lon);
  const dist = formatDistance(d).replace('.', ',');
  return { distanceM: d, bearingDeg: b, cardinal: cardinalEs(b), distanceText: dist, text: d < 15 ? 'Estás aquí' : `${dist} · ${Math.round(b)}° ${cardinalEs(b)}` };
}

// Más cercanos primero (sin posición: más nuevos primero)
function sortSpots(spots, me) {
  const list = [...(spots || [])];
  if (me && validCoords(me.lat, me.lon)) {
    return list.sort((a, b) => distanceM(me.lat, me.lon, a.lat, a.lon) - distanceM(me.lat, me.lon, b.lat, b.lon));
  }
  return list.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
}

// Estrellas para el mapa (sólo los puntos del dueño)
function spotsToStars(spots) {
  return (spots || [])
    .filter((s) => s && validCoords(s.lat, s.lon))
    .map((s) => ({ id: String(s.id), lat: s.lat, lon: s.lon, name: s.name, note: s.note || '', pending: !!s.pending }));
}

// Nombre sugerido: "Punto 18-12 14:30"
function defaultSpotName(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `Punto ${p(now.getDate())}-${p(now.getMonth() + 1)} ${p(now.getHours())}:${p(now.getMinutes())}`;
}

// ---------- Compartir seguimiento ----------
// Hora estimada: la de llegada si ya vienes de regreso (returnDeadline), si no la ETA.
function buildTrackingMessage(trip) {
  if (!trip || !trip.reportUrl) return null;
  const eta = trip.status === 'returning' && trip.returnDeadline ? trip.returnDeadline : trip.eta;
  const etaText = eta ? ` Hora estimada de arribo ${formatClock(eta)}.` : '';
  return `Estoy en el mar con Kayak Seguro. Mira mi posición y ruta aquí: ${trip.reportUrl} (se actualiza al recargar).${etaText}`;
}

module.exports = {
  SPOT_NAME_MAX,
  SPOT_NOTE_MAX,
  validateSpot,
  validCoords,
  spotToRow,
  rowToSpot,
  queuedToSpot,
  mergeSpots,
  spotDistanceInfo,
  sortSpots,
  spotsToStars,
  defaultSpotName,
  buildTrackingMessage,
};
