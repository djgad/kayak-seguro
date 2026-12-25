// v1.3.4 — "Tu zona": la caleta o ciudad costera más cercana a tu posición (de las 39 del pronóstico semanal),
// la distancia hasta ella y la antigüedad y precisión del GPS. Lógica pura (node --test).
'use strict';

const { CHILE_PLACES } = require('./weekForecastLogic');
const { haversineMeters } = require('./lib/utm');

function nearestPlace(lat, lon, places = CHILE_PLACES) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  let best = null;
  for (const p of places) {
    const d = haversineMeters(lat, lon, p.lat, p.lon);
    if (!best || d < best.distM) best = { place: p, distM: d };
  }
  return best;
}

function kmText(m) {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
}

function ageText(t, now = Date.now()) {
  const ms = now - Date.parse(t || '');
  if (!Number.isFinite(ms) || ms < 0) return 'recién';
  const s = Math.round(ms / 1000);
  if (s < 60) return 'recién';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  return `hace ${h} h`;
}

// { title, detail, coords, stale } para mostrar en la barra "Tu zona"
function zoneSummary(pos, now = Date.now()) {
  if (!pos || typeof pos.lat !== 'number' || typeof pos.lon !== 'number') return null;
  const n = nearestPlace(pos.lat, pos.lon);
  const far = !n || n.distM > 60000;
  const title = far ? 'Tu zona' : n.distM < 3000 ? `En ${n.place.name}` : `Cerca de ${n.place.name}`;
  const detail = far ? 'Lejos de las caletas de la lista' : `${n.place.region} · a ${kmText(n.distM)} de ${n.place.name}`;
  const acc = typeof pos.accuracy === 'number' ? ` · ± ${Math.round(pos.accuracy)} m` : '';
  const age = pos.t ? ` · ${ageText(pos.t, now)}` : '';
  const stale = pos.t ? now - Date.parse(pos.t) > 15 * 60000 : false;
  return {
    title,
    detail,
    coords: `${pos.lat.toFixed(5).replace('.', ',')}, ${pos.lon.toFixed(5).replace('.', ',')}${acc}${age}`,
    stale,
    place: far ? null : n.place,
  };
}

module.exports = { nearestPlace, zoneSummary, kmText, ageText };
