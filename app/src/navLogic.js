// Lógica pura de navegación para "Volver a casa": nudos, velocidad y rumbo sobre el fondo a partir de fixes GPS,
// instrucción de giro, tiempo estimado, rumbo de la cámara con magnetómetro + acelerómetro y encaje de la imagen.
// Sin imports de React Native para poder probarla con `node --test`.
'use strict';

const { haversine } = require('./logic');
const { bearingDeg, norm180, norm360 } = require('./arLogic');

const DEG = Math.PI / 180;
const MS_TO_KN = 3600 / 1852; // 1 nudo = 1852 m/h
const MIN_ETA_KN = 0.5; // por debajo de esto no se muestra el tiempo estimado
const ALIGNED_DEG = 10; // ±10° = "en línea"
const BEHIND_DEG = 150; // más de esto = el objetivo está detrás

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function msToKnots(ms) {
  return isNum(ms) ? ms * MS_TO_KN : null;
}

function msToKmh(ms) {
  return isNum(ms) ? ms * 3.6 : null;
}

// Ángulo relativo (−180..180]: cuánto girar desde el rumbo actual hasta el objetivo. Negativo = izquierda.
function relativeAngle(targetBearing, heading) {
  if (!isNum(targetBearing) || !isNum(heading)) return null;
  return norm180(targetBearing - heading);
}

// Puntos cardinales de 8 rumbos (compactos para el panel): N, NE, E, SE, S, SO, O, NO.
const CARDINALS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
function cardinal8(deg) {
  if (!isNum(deg)) return '—';
  return CARDINALS_8[Math.round(norm360(deg) / 45) % 8];
}

// Instrucción de giro a partir del ángulo relativo.
function turnInstruction(relDeg, alignedDeg = ALIGNED_DEG) {
  if (!isNum(relDeg)) return { state: 'unknown', text: 'Buscando rumbo…' };
  const a = Math.abs(relDeg);
  if (a <= alignedDeg) return { state: 'aligned', text: 'En línea ✓' };
  if (a >= BEHIND_DEG) return { state: 'behind', text: relDeg < 0 ? 'Date vuelta (por la izquierda)' : 'Date vuelta (por la derecha)' };
  const side = relDeg < 0 ? 'izquierda' : 'derecha';
  return { state: relDeg < 0 ? 'left' : 'right', text: `Gira a la ${side} ${Math.round(a)}°` };
}

function timeMs(p) {
  if (!p) return null;
  if (isNum(p.t)) return p.t;
  if (typeof p.t === 'string') {
    const v = Date.parse(p.t);
    return Number.isFinite(v) ? v : null;
  }
  if (isNum(p.timestamp)) return p.timestamp;
  return null;
}

// Velocidad (m/s) y rumbo sobre el fondo (°) entre dos fixes. null si no se puede calcular de forma fiable.
function motionFromFixes(prev, cur) {
  if (!prev || !cur || !isNum(prev.lat) || !isNum(prev.lon) || !isNum(cur.lat) || !isNum(cur.lon)) return null;
  const t0 = timeMs(prev);
  const t1 = timeMs(cur);
  if (!isNum(t0) || !isNum(t1)) return null;
  const dt = (t1 - t0) / 1000;
  if (!(dt >= 0.5) || dt > 120) return null;
  const d = haversine(prev.lat, prev.lon, cur.lat, cur.lon);
  const speed = d / dt;
  if (speed > 30) return null; // > 58 kn: salto de GPS, no un kayak
  // El rumbo sólo es fiable si el desplazamiento supera el ruido del GPS
  const noise = Math.max(3, Math.min(isNum(cur.accuracy) ? cur.accuracy : 5, 25) * 0.5);
  return { speedMps: speed, courseDeg: d >= noise ? bearingDeg(prev.lat, prev.lon, cur.lat, cur.lon) : null, distM: d, dt };
}

// Filtro paso bajo simple para la velocidad.
function smoothValue(prev, next, factor = 0.35) {
  if (!isNum(next)) return isNum(prev) ? prev : null;
  if (!isNum(prev)) return next;
  return prev + factor * (next - prev);
}

// Suavizado circular de un ángulo (maneja 359 → 0). factor 0..1.
function smoothHeading(prev, next, factor = 0.3) {
  if (!isNum(next)) return isNum(prev) ? norm360(prev) : null;
  if (!isNum(prev)) return norm360(next);
  return norm360(prev + factor * norm180(next - prev));
}

// Seguimiento de velocidad y rumbo sobre el fondo. Usa coords.speed / coords.heading del GPS si vienen
// (≥ 0); si no, los calcula de fixes sucesivos. Devuelve un estado nuevo (inmutable) para guardarlo en un ref.
function updateMotion(state, point) {
  const s = state || { last: null, anchor: null, speedMps: null, courseDeg: null };
  if (!point || !isNum(point.lat) || !isNum(point.lon)) return s;
  const lt = timeMs(s.last);
  const pt = timeMs(point);
  if (s.last && isNum(lt) && isNum(pt) && pt <= lt) return s; // mismo fix o más viejo
  const m = motionFromFixes(s.last, point);
  const gpsSpeed = isNum(point.speed) && point.speed >= 0 ? point.speed : null;
  const rawSpeed = gpsSpeed !== null ? gpsSpeed : m ? m.speedMps : null;
  const speedMps = smoothValue(s.speedMps, rawSpeed, 0.4);
  const moving = isNum(speedMps) && speedMps * MS_TO_KN >= MIN_ETA_KN;
  // Rumbo calculado desde un "ancla": a 1 fix/s un kayak avanza menos que el ruido del GPS entre fixes seguidos,
  // así que se mide desde el último punto en que el avance ya superó el ruido.
  let anchor = s.anchor;
  const fromAnchor = motionFromFixes(anchor, point);
  const at = timeMs(anchor);
  let fixCourse = null;
  if (!anchor || !isNum(at) || !isNum(pt) || pt - at > 120000) anchor = point;
  else if (fromAnchor && fromAnchor.courseDeg !== null) {
    fixCourse = fromAnchor.courseDeg;
    anchor = point;
  }
  const gpsCourse = isNum(point.heading) && point.heading >= 0 && moving ? point.heading : null;
  const rawCourse = gpsCourse !== null ? gpsCourse : fixCourse;
  const courseDeg = moving ? smoothHeading(s.courseDeg, rawCourse, 0.5) : s.courseDeg;
  return {
    last: point,
    anchor,
    speedMps: isNum(speedMps) ? Math.max(0, speedMps) : null,
    courseDeg: isNum(courseDeg) ? courseDeg : null,
  };
}

function formatKnots(ms) {
  const kn = msToKnots(ms);
  if (!isNum(kn)) return '—';
  return kn < 10 ? kn.toFixed(1) : String(Math.round(kn));
}

// Tiempo estimado a la velocidad actual; null cuando vas a menos de 0,5 nudos (no tiene sentido).
function etaAtSpeed(distanceM, speedMps) {
  if (!isNum(distanceM) || !isNum(speedMps) || speedMps * MS_TO_KN < MIN_ETA_KN) return null;
  return distanceM / speedMps;
}

function formatDuration(seconds) {
  if (!isNum(seconds) || seconds < 0) return '—';
  if (seconds < 60) return '< 1 min';
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h >= 48) return `${Math.round(h / 24)} días`;
  return `${h} h ${String(min % 60).padStart(2, '0')} min`;
}

// Distancia compacta: "850 m", "1,2 km", "15 km".
function formatDist(m) {
  if (!isNum(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
}

function formatAccuracy(acc) {
  return isNum(acc) && acc >= 0 ? `±${Math.round(acc)} m` : '—';
}

// Rumbo de la CÁMARA trasera (eje −Z del teléfono) con acelerómetro + magnetómetro, en cualquier postura
// (también con el teléfono vertical, donde la brújula "de borde superior" no sirve). Mismo cálculo que
// SensorManager.getRotationMatrix de Android: H = M × A (este), N = A × H (norte), A (arriba).
// accel: gravedad en el sistema del teléfono (Android: +1 g en z boca arriba). mag: campo magnético (µT).
function cameraHeadingFromAccelMag(accel, mag) {
  if (!accel || !mag) return null;
  const ax = accel.x;
  const ay = accel.y;
  const az = accel.z;
  const ex = mag.x;
  const ey = mag.y;
  const ez = mag.z;
  if (![ax, ay, az, ex, ey, ez].every(isNum)) return null;
  const aNorm = Math.hypot(ax, ay, az);
  const field = Math.hypot(ex, ey, ez);
  if (aNorm < 0.05 || field < 1e-3) return null;
  let hx = ey * az - ez * ay;
  let hy = ez * ax - ex * az;
  let hz = ex * ay - ey * ax;
  const hNorm = Math.hypot(hx, hy, hz);
  if (hNorm < 1e-6 * field * aNorm) return null; // campo paralelo a la gravedad
  hx /= hNorm;
  hy /= hNorm;
  hz /= hNorm;
  const Ax = ax / aNorm;
  const Ay = ay / aNorm;
  const Az = az / aNorm;
  const mz = Ax * hy - Ay * hx; // componente z del eje norte (N = A × H)
  // Eje −Z del teléfono en (Este, Norte, Arriba)
  const east = -hz;
  const north = -mz;
  const up = -Az;
  const horiz = Math.hypot(east, north);
  return {
    headingDeg: horiz < 1e-3 ? null : norm360(Math.atan2(east, north) / DEG),
    elevationDeg: Math.asin(Math.max(-1, Math.min(1, up))) / DEG,
    fieldUT: field,
  };
}

// El campo magnético de la Tierra mide ≈ 25–65 µT; fuera de eso hay interferencia o falta calibrar.
function magneticInterference(fieldUT) {
  return isNum(fieldUT) && (fieldUT < 20 || fieldUT > 75);
}

// Rectángulo que ocupa una imagen de proporción ancho/alto `aspectWOverH` encajada (sin recorte) en un contenedor.
function fitRect(containerW, containerH, aspectWOverH) {
  if (!(containerW > 0) || !(containerH > 0) || !(aspectWOverH > 0)) return null;
  let w = containerW;
  let h = w / aspectWOverH;
  if (h > containerH) {
    h = containerH;
    w = h * aspectWOverH;
  }
  return { x: (containerW - w) / 2, y: (containerH - h) / 2, w, h };
}

// Elige el rumbo a usar: el de la cámara (sensores) si hay; si no, el rumbo sobre el fondo del GPS cuando te mueves.
function chooseHeading({ sensorDeg, sensorSource, courseDeg, speedMps }) {
  if (isNum(sensorDeg)) return { deg: norm360(sensorDeg), source: sensorSource || 'brujula' };
  if (isNum(courseDeg) && isNum(speedMps) && speedMps * MS_TO_KN >= 1) return { deg: norm360(courseDeg), source: 'gps' };
  return { deg: null, source: null };
}

// Franja en perspectiva (polígono de 4 puntos) desde (x0, y0) con ancho w0 hasta (x1, y1) con ancho w1,
// como cadena "x,y x,y …" para <Polygon points>. '' si los puntos coinciden o hay valores no numéricos.
function pathPolygon(x0, y0, x1, y1, w0 = 70, w1 = 10) {
  if (![x0, y0, x1, y1, w0, w1].every(isNum)) return '';
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';
  const nx = -dy / len;
  const ny = dx / len;
  const pts = [
    [x0 + (nx * w0) / 2, y0 + (ny * w0) / 2],
    [x1 + (nx * w1) / 2, y1 + (ny * w1) / 2],
    [x1 - (nx * w1) / 2, y1 - (ny * w1) / 2],
    [x0 - (nx * w0) / 2, y0 - (ny * w0) / 2],
  ];
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

module.exports = {
  pathPolygon,
  MS_TO_KN,
  MIN_ETA_KN,
  ALIGNED_DEG,
  msToKnots,
  msToKmh,
  relativeAngle,
  cardinal8,
  turnInstruction,
  motionFromFixes,
  smoothValue,
  smoothHeading,
  updateMotion,
  formatKnots,
  etaAtSpeed,
  formatDuration,
  formatDist,
  formatAccuracy,
  cameraHeadingFromAccelMag,
  magneticInterference,
  fitRect,
  chooseHeading,
};
