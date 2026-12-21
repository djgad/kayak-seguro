// Lógica pura de "Volver a casa (cámara)": rumbo, distancia, ángulo relativo, posición en pantalla y tiempo estimado.
// Sin imports de React Native para poder probarla con `node --test`.
'use strict';

const { haversine, cardinalEs, formatDistance } = require('./logic');

const DEG = Math.PI / 180;
// Campo de visión horizontal de la cámara trasera en vertical (lado corto de un sensor 4:3, ≈ 50–60°).
// La vista de cámara se muestra en una caja 3:4 (sin recorte) para que este valor sea válido.
const AR_HFOV_DEG = 55;
const CAMERA_ASPECT = 4 / 3; // alto / ancho de la vista de cámara (vertical, 4:3)
const DEFAULT_SPEED_MPS = 5 / 3.6; // 5 km/h si no se conoce la velocidad
const MIN_SPEED_MPS = 0.3; // por debajo de esto el GPS está "quieto" (ruido)
const ARRIVED_M = 15; // a menos de esto: llegaste al punto de zarpe
const EYE_HEIGHT_M = 1.0; // ojos sentado en el kayak, sobre el agua

function norm360(a) {
  const v = a % 360;
  return v < 0 ? v + 360 : v;
}

// Ángulo en (-180, 180]
function norm180(a) {
  let v = norm360(a);
  if (v > 180) v -= 360;
  return v;
}

// Rumbo inicial (gran círculo) desde 1 hacia 2, en grados desde el norte verdadero (0..360).
function bearingDeg(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dl = (lon2 - lon1) * DEG;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return norm360(Math.atan2(y, x) / DEG);
}

function distanceM(lat1, lon1, lat2, lon2) {
  return haversine(lat1, lon1, lat2, lon2);
}

// Cuánto hay que girar desde donde apunta la cámara hasta el objetivo: negativo = izquierda, positivo = derecha.
function relativeBearing(targetBearing, heading) {
  return norm180(targetBearing - heading);
}

// x en pantalla para un ángulo relativo (lineal en el campo de visión): centro = 0°, bordes = ±FOV/2.
function screenXForAngle(relDeg, width, hFovDeg = AR_HFOV_DEG) {
  return width / 2 + (relDeg / hFovDeg) * width;
}

// Campo de visión vertical de una vista rectilínea a partir del horizontal y la proporción alto/ancho.
function verticalFov(hFovDeg = AR_HFOV_DEG, aspectHOverW = CAMERA_ASPECT) {
  return (2 * Math.atan(Math.tan((hFovDeg / 2) * DEG) * aspectHOverW)) / DEG;
}

// y del horizonte: con la cámara horizontal queda al centro; apuntando hacia abajo (elevación < 0) sube.
function horizonY(elevationDeg, height, vFovDeg) {
  return height / 2 + (elevationDeg / vFovDeg) * height;
}

// Orientación de la cámara trasera a partir de DeviceMotion.rotation de expo-sensors en Android
// (radianes: alpha = -azimut, beta = -inclinación, gamma = giro, de SensorManager.getOrientation).
// Devuelve el azimut de la CÁMARA (eje -Z del teléfono) respecto del norte magnético y su elevación sobre el horizonte.
// Es estable con el teléfono en vertical, donde el azimut del borde superior (el de la brújula) no sirve.
function cameraPoseFromRotation(alpha, beta, gamma) {
  if (![alpha, beta, gamma].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const a = -alpha; // azimut del eje Y
  const p = -beta; // inclinación
  const r = gamma; // giro
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const cp = Math.cos(p);
  const sp = Math.sin(p);
  const cr = Math.cos(r);
  const sr = Math.sin(r);
  // Dirección del eje -Z del teléfono en coordenadas (Este, Norte, Arriba)
  const east = -(ca * sr + sa * sp * cr);
  const north = sa * sr - ca * sp * cr;
  const up = -cp * cr;
  const horiz = Math.hypot(east, north);
  return {
    azimuthDeg: horiz < 1e-6 ? null : norm360(Math.atan2(east, north) / DEG),
    elevationDeg: Math.asin(Math.max(-1, Math.min(1, up))) / DEG,
  };
}

// Elevación de la cámara sólo con la gravedad (accelerationIncludingGravity de DeviceMotion: z ≈ -9,8 boca arriba).
function elevationFromGravity(g) {
  if (!g || ![g.x, g.y, g.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const m = Math.hypot(g.x, g.y, g.z);
  if (m < 1e-3) return null;
  return Math.asin(Math.max(-1, Math.min(1, g.z / m))) / DEG;
}

// Rumbo de la brújula de expo-location: trueHeading si es válido (≥ 0), si no magHeading.
function pickHeading(h) {
  if (!h) return null;
  if (typeof h.trueHeading === 'number' && h.trueHeading >= 0) return { deg: norm360(h.trueHeading), isTrue: true };
  if (typeof h.magHeading === 'number' && h.magHeading >= 0) return { deg: norm360(h.magHeading), isTrue: false };
  return null;
}

// Declinación magnética local (true - mag) estimada de la brújula, o 0 si no hay rumbo verdadero.
function declinationFrom(h) {
  if (!h || typeof h.trueHeading !== 'number' || h.trueHeading < 0 || typeof h.magHeading !== 'number') return 0;
  return norm180(h.trueHeading - h.magHeading);
}

// La brújula de Android informa 0–3; con 0–1 conviene calibrar (mover el teléfono en forma de 8).
function needsCalibration(accuracy) {
  return typeof accuracy === 'number' && accuracy <= 1;
}

// Suavizado de un ángulo (filtro paso bajo circular).
function smoothAngle(prev, next, factor = 0.25) {
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return norm360(next);
  return norm360(prev + factor * norm180(next - prev));
}

// Tiempo estimado: a la velocidad actual o, si no se conoce o es muy baja, a 5 km/h.
function etaSeconds(distance, speedMps) {
  const known = typeof speedMps === 'number' && Number.isFinite(speedMps) && speedMps >= MIN_SPEED_MPS;
  const v = known ? speedMps : DEFAULT_SPEED_MPS;
  return { seconds: Math.max(0, distance / v), assumed: !known, speedKmh: v * 3.6 };
}

function formatEta(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—';
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `≈ ${min} min`;
  const h = Math.floor(min / 60);
  return `≈ ${h} h ${String(min % 60).padStart(2, '0')} min`;
}

// Punto de zarpe: trip.startPosition o, si falta, el primer punto de la ruta.
function departurePoint(trip, track) {
  const sp = trip && trip.startPosition;
  if (sp && typeof sp.lat === 'number' && typeof sp.lon === 'number') return { lat: sp.lat, lon: sp.lon };
  const first = (track || []).find((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number');
  return first ? { lat: first.lat, lon: first.lon } : null;
}

// Todo lo que necesita la pantalla de realidad aumentada.
function computeArGuide({ me, target, headingDeg, elevationDeg = 0, width, height, hFovDeg = AR_HFOV_DEG, vFovDeg, speedMps, eyeHeightM = EYE_HEIGHT_M }) {
  if (!me || !target || typeof me.lat !== 'number' || typeof target.lat !== 'number') return null;
  const vFov = vFovDeg || verticalFov(hFovDeg, height && width ? height / width : CAMERA_ASPECT);
  const dist = distanceM(me.lat, me.lon, target.lat, target.lon);
  const brg = bearingDeg(me.lat, me.lon, target.lat, target.lon);
  const eta = etaSeconds(dist, speedMps);
  const base = {
    distanceM: dist,
    distanceText: formatDistance(dist),
    bearingDeg: brg,
    cardinal: cardinalEs(brg),
    etaSeconds: eta.seconds,
    etaText: formatEta(eta.seconds),
    etaAssumed: eta.assumed,
    arrived: dist < ARRIVED_M,
  };
  if (typeof headingDeg !== 'number' || !Number.isFinite(headingDeg)) return { ...base, hasHeading: false };
  const rel = relativeBearing(brg, headingDeg);
  const inView = Math.abs(rel) <= hFovDeg / 2;
  const hy = horizonY(elevationDeg || 0, height, vFov);
  const depression = Math.atan2(eyeHeightM, Math.max(dist, 0.1)) / DEG;
  return {
    ...base,
    hasHeading: true,
    relDeg: rel,
    inView,
    side: rel < 0 ? 'left' : 'right',
    x: screenXForAngle(rel, width, hFovDeg),
    y: hy + (depression / vFov) * height,
    horizonY: hy,
    vFovDeg: vFov,
    // El horizonte quedó fuera de la vista: la cámara apunta muy arriba (cielo) o muy abajo.
    aim: hy > height ? 'up' : hy < -height * 0.6 ? 'down' : 'ok',
  };
}

// Franja verde en perspectiva desde (x0, y0) (abajo al centro) hasta (x1, y1) (el objetivo), en n tramos
// cada vez más angostos. Cada tramo es una View vertical de alto `length` centrada en (cx, cy) y girada `angleDeg`.
function pathSegments(x0, y0, x1, y1, n = 14, widthStart = 64, widthEnd = 8) {
  const out = [];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const total = Math.hypot(dx, dy);
  if (!(total > 1) || n < 1) return out;
  const angleDeg = Math.atan2(dx, -dy) / DEG; // 0 = hacia arriba, positivo = horario
  const segLen = total / n;
  for (let i = 0; i < n; i++) {
    const tm = (i + 0.5) / n;
    out.push({
      cx: x0 + dx * tm,
      cy: y0 + dy * tm,
      length: segLen,
      thickness: widthStart + (widthEnd - widthStart) * tm,
      angleDeg,
      opacity: 0.95 - 0.35 * tm,
    });
  }
  return out;
}

// ---------- v0.9: teléfono girado (horizontal) ----------
// Rotación de la pantalla a partir de la gravedad medida por el acelerómetro (convención de Android: +1 g en el eje
// que apunta hacia arriba). Devuelve cuánto se giró el teléfono en sentido antihorario desde vertical:
// 0 = vertical, 90 = horizontal con el borde superior a la izquierda, 270 = borde superior a la derecha,
// 180 = cabeza abajo; null si está casi plano (no se puede saber).
function screenRotationFromGravity(g) {
  if (!g || ![g.x, g.y, g.z].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const m = Math.hypot(g.x, g.y, g.z);
  if (m < 1e-3) return null;
  const x = g.x / m;
  const y = g.y / m;
  if (Math.hypot(x, y) < 0.5) return null; // plano: la gravedad cae sobre el eje z
  if (Math.abs(y) >= Math.abs(x)) return y > 0 ? 0 : 180;
  return x > 0 ? 90 : 270;
}

// La brújula del sistema (expo-location) da el rumbo del BORDE SUPERIOR del teléfono. Con el teléfono horizontal y
// la pantalla hacia ti, la cámara mira 90° a la derecha del borde superior (borde a la izquierda) o 90° a la
// izquierda (borde a la derecha). En vertical se devuelve tal cual; null si no se conoce la rotación.
function compassToCamera(topEdgeDeg, rotationDeg) {
  if (typeof topEdgeDeg !== 'number' || !Number.isFinite(topEdgeDeg)) return null;
  if (rotationDeg === 0 || rotationDeg === 180) return norm360(topEdgeDeg);
  if (rotationDeg === 90) return norm360(topEdgeDeg + 90);
  if (rotationDeg === 270) return norm360(topEdgeDeg - 90);
  return null;
}

// Campo de visión y proporción de la imagen de la cámara según la orientación de la pantalla. El rumbo de la cámara
// (eje −Z) no cambia al girar el teléfono; lo que cambia es qué lado del sensor 4:3 queda horizontal.
function arViewForLayout(width, height, hFovPortraitDeg = AR_HFOV_DEG) {
  const landscape = typeof width === 'number' && typeof height === 'number' && width > height;
  if (!landscape) return { landscape: false, hFovDeg: hFovPortraitDeg, imageAspect: 1 / CAMERA_ASPECT };
  return { landscape: true, hFovDeg: verticalFov(hFovPortraitDeg, CAMERA_ASPECT), imageAspect: CAMERA_ASPECT };
}

// Objetivo de la guía con cámara a partir de un punto de pesca ({ lat, lon, name }, números o texto).
// null si no tiene coordenadas válidas (entonces la guía va al punto de zarpe).
function arTargetFrom(t) {
  if (!t) return null;
  const lat = typeof t.lat === 'string' ? Number(t.lat.replace(',', '.')) : t.lat;
  const lon = typeof t.lon === 'string' ? Number(t.lon.replace(',', '.')) : t.lon;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const name = typeof t.name === 'string' && t.name.trim() ? t.name.trim() : 'Punto de pesca';
  return { lat, lon, name };
}

// Título de la pantalla de guía con cámara.
function arTitle(spot) {
  return spot ? `Ir a: ${spot.name}` : 'Vuelta a casa';
}

module.exports = {
  AR_HFOV_DEG,
  CAMERA_ASPECT,
  DEFAULT_SPEED_MPS,
  ARRIVED_M,
  norm360,
  norm180,
  bearingDeg,
  distanceM,
  relativeBearing,
  screenXForAngle,
  verticalFov,
  horizonY,
  cameraPoseFromRotation,
  elevationFromGravity,
  pickHeading,
  declinationFrom,
  needsCalibration,
  smoothAngle,
  etaSeconds,
  formatEta,
  departurePoint,
  computeArGuide,
  pathSegments,
  screenRotationFromGravity,
  compassToCamera,
  arViewForLayout,
  arTargetFrom,
  arTitle,
};
