// v1.3.1 — Ficha del bote de otro kayakista en el mapa (al tocarlo): distancia y dirección desde mí, coordenada,
// velocidad, rumbo, precisión del GPS, hace cuánto llegó su última posición y cuánto lleva en el agua.
// Lógica pura (node --test). La velocidad llega en m/s y el rumbo en grados (0 = norte) desde el GPS.
'use strict';

const { bearingDeg } = require('./arLogic');
const { haversineMeters, formatUTM } = require('./lib/utm');
const { cardinal } = require('./conditionsLogic');

const PADDLE_KMH = 5; // velocidad de remada para estimar cuánto tardo en llegar
const STOPPED_MPS = 0.3;

const STATUS = {
  active: { text: 'En el mar', tone: 'ok' },
  returning: { text: 'Volviendo a tierra', tone: 'info' },
  alarm: { text: 'Hora de llegada vencida', tone: 'warn' },
  emergency: { text: 'EMERGENCIA', tone: 'danger' },
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function fmtDec(n, d) {
  return n.toFixed(d).replace('.', ',');
}

function distanceText(m) {
  if (m === null) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${fmtDec(m / 1000, m < 10000 ? 2 : 1)} km (${fmtDec(m / 1852, 2)} mn)`;
}

function durationText(min) {
  if (min === null || !Number.isFinite(min)) return '—';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

function agoText(ms) {
  if (ms === null || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `hace ${s} s`;
  return `hace ${durationText(s / 60)}`;
}

// k: { name, lat, lon, t, status, speed, heading, accuracy, departedAt }; me: { lat, lon } o null
function kayakerInfo(k, me, now = Date.now()) {
  if (!k || num(k.lat) === null || num(k.lon) === null) return null;
  const st = STATUS[k.status] || STATUS.active;
  const hasMe = me && num(me.lat) !== null && num(me.lon) !== null;
  const distM = hasMe ? haversineMeters(me.lat, me.lon, k.lat, k.lon) : num(k.distanceKm) !== null ? k.distanceKm * 1000 : null;
  const brg = hasMe && distM > 5 ? bearingDeg(me.lat, me.lon, k.lat, k.lon) : null;
  const speed = num(k.speed);
  const moving = speed !== null && speed >= STOPPED_MPS;
  const heading = moving ? num(k.heading) : null;
  const tMs = k.t ? Date.parse(k.t) : NaN;
  const depMs = k.departedAt ? Date.parse(k.departedAt) : NaN;
  const acc = num(k.accuracy);
  return {
    name: String(k.name || '').trim() || 'Kayakista',
    statusText: st.text,
    statusTone: st.tone,
    distanceM: distM,
    distanceText: distanceText(distM),
    bearingText: brg === null ? '—' : `${cardinal(brg)} (${Math.round(brg)}°)`,
    reachText: distM === null ? '—' : `≈ ${durationText((distM / 1000 / PADDLE_KMH) * 60)} remando a ${PADDLE_KMH} km/h`,
    latLonText: `${fmtDec(k.lat, 5)}, ${fmtDec(k.lon, 5)}`,
    utmText: formatUTM(k.lat, k.lon),
    speedText: speed === null ? 'Sin dato' : moving ? `${fmtDec(speed * 1.94384, 1)} nudos (${fmtDec(speed * 3.6, 1)} km/h)` : 'Detenido',
    headingText: heading === null ? (moving ? 'Sin dato' : '—') : `${cardinal(heading)} (${Math.round(heading)}°)`,
    accuracyText: acc === null ? 'Sin dato' : `± ${Math.round(acc)} m`,
    updatedText: Number.isFinite(tMs) ? agoText(now - tMs) : '—',
    stale: Number.isFinite(tMs) ? now - tMs > 5 * 60000 : true,
    onWaterText: Number.isFinite(depMs) ? durationText((now - depMs) / 60000) : '—',
    lat: k.lat,
    lon: k.lon,
  };
}

module.exports = { kayakerInfo, distanceText, durationText, agoText, PADDLE_KMH };
