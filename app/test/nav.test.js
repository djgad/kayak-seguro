// Pruebas de src/navLogic.js (navegación de "Volver a casa").
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../src/navLogic.js');
const A = require('../src/arLogic.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);
const D = Math.PI / 180;

test('nudos y km/h', () => {
  near(N.msToKnots(1852 / 3600), 1);
  near(N.msToKnots(1), 1.943844, 1e-5);
  near(N.msToKmh(10), 36);
  assert.strictEqual(N.msToKnots(null), null);
  assert.strictEqual(N.formatKnots(1), '1.9');
  assert.strictEqual(N.formatKnots(10), '19');
  assert.strictEqual(N.formatKnots(undefined), '—');
});

test('ángulo relativo normalizado a −180..180', () => {
  assert.strictEqual(N.relativeAngle(10, 350), 20);
  assert.strictEqual(N.relativeAngle(350, 10), -20);
  assert.strictEqual(N.relativeAngle(180, 0), 180);
  assert.strictEqual(N.relativeAngle(90, 270), 180);
  assert.strictEqual(N.relativeAngle(0, 90), -90);
  assert.strictEqual(N.relativeAngle(720 + 45, -315), 0);
  assert.strictEqual(N.relativeAngle(null, 10), null);
  assert.strictEqual(N.relativeAngle(10, NaN), null);
});

test('rumbo (bearing) a los 4 puntos cardinales', () => {
  near(A.bearingDeg(-33, -71.6, -32.9, -71.6), 0, 1e-6);
  near(A.bearingDeg(-33, -71.6, -33.1, -71.6), 180, 1e-6);
  near(A.bearingDeg(-33, -71.6, -33, -71.5), 90, 0.05);
  near(A.bearingDeg(-33, -71.6, -33, -71.7), 270, 0.05);
});

test('puntos cardinales de 8 rumbos', () => {
  assert.strictEqual(N.cardinal8(0), 'N');
  assert.strictEqual(N.cardinal8(359), 'N');
  assert.strictEqual(N.cardinal8(44), 'NE');
  assert.strictEqual(N.cardinal8(-90), 'O');
  assert.strictEqual(N.cardinal8(225), 'SO');
  assert.strictEqual(N.cardinal8(315), 'NO');
  assert.strictEqual(N.cardinal8(null), '—');
});

test('instrucción de giro: en línea ±10°, izquierda, derecha, detrás', () => {
  assert.strictEqual(N.turnInstruction(0).state, 'aligned');
  assert.strictEqual(N.turnInstruction(-10).state, 'aligned');
  assert.strictEqual(N.turnInstruction(10).text, 'En línea ✓');
  const l = N.turnInstruction(-35);
  assert.strictEqual(l.state, 'left');
  assert.strictEqual(l.text, 'Gira a la izquierda 35°');
  assert.strictEqual(N.turnInstruction(60).state, 'right');
  assert.strictEqual(N.turnInstruction(170).state, 'behind');
  assert.strictEqual(N.turnInstruction(null).state, 'unknown');
});

test('suavizado del rumbo cruza 359 → 0 por el camino corto', () => {
  near(N.smoothHeading(359, 1, 0.5), 0, 1e-9);
  near(N.smoothHeading(1, 359, 0.5), 0, 1e-9);
  near(N.smoothHeading(350, 10, 0.25), 355, 1e-9);
  near(N.smoothHeading(10, 350, 0.25), 5, 1e-9);
  assert.strictEqual(N.smoothHeading(null, 370), 10);
  assert.strictEqual(N.smoothHeading(42, null), 42);
  assert.strictEqual(N.smoothHeading(null, null), null);
  let h = 300;
  for (let i = 0; i < 60; i++) h = N.smoothHeading(h, 20, 0.3);
  near(h, 20, 1e-6);
});

test('velocidad y rumbo sobre el fondo a partir de fixes', () => {
  const t0 = Date.parse('2026-12-18T10:00:00Z');
  const p0 = { lat: -33, lon: -71.6, t: new Date(t0).toISOString(), accuracy: 5 };
  // 0,001° de latitud ≈ 111 m hacia el norte en 60 s ≈ 1,85 m/s ≈ 3,6 kn
  const p1 = { lat: -32.999, lon: -71.6, t: new Date(t0 + 60000).toISOString(), accuracy: 5 };
  const m = N.motionFromFixes(p0, p1);
  near(m.speedMps, 111.19 / 60, 0.01);
  near(m.courseDeg, 0, 1e-6);
  assert.strictEqual(N.motionFromFixes(p0, p0), null, 'mismo instante');
  assert.strictEqual(N.motionFromFixes(p0, { ...p1, t: new Date(t0 + 3600 * 1000).toISOString() }), null, 'demasiado separados');
  assert.strictEqual(N.motionFromFixes(p0, { lat: -32.9, lon: -71.6, t: new Date(t0 + 2000).toISOString() }), null, 'salto de GPS');
  // desplazamiento menor que el ruido: velocidad sí, rumbo no
  const tiny = N.motionFromFixes(p0, { lat: -33.00001, lon: -71.6, t: new Date(t0 + 2000).toISOString(), accuracy: 10 });
  assert.ok(tiny.speedMps > 0 && tiny.courseDeg === null);
});

test('updateMotion: usa la velocidad del GPS o la calcula, y la suaviza', () => {
  const t0 = Date.parse('2026-12-18T10:00:00Z');
  let s = N.updateMotion(null, { lat: -33, lon: -71.6, t: t0, speed: null });
  assert.strictEqual(s.speedMps, null);
  // sin coords.speed: se calcula de los fixes (hacia el este)
  for (let i = 1; i <= 20; i++) s = N.updateMotion(s, { lat: -33, lon: -71.6 + i * 0.00002, t: t0 + i * 1000, speed: null, accuracy: 4 });
  near(s.speedMps, 1.866, 0.02); // 0,00002° de longitud a 33° S ≈ 1,866 m
  near(s.courseDeg, 90, 0.5);
  // con coords.speed del GPS
  let g = null;
  for (let i = 0; i < 15; i++) g = N.updateMotion(g, { lat: -33, lon: -71.6, t: t0 + i * 1000, speed: 2, heading: 45 });
  near(g.speedMps, 2, 0.01);
  near(g.courseDeg, 45, 0.5);
  // fix repetido o más viejo: no cambia
  assert.strictEqual(N.updateMotion(g, { lat: -33, lon: -71.6, t: t0, speed: 9 }), g);
  // valores negativos del GPS = sin dato
  const n = N.updateMotion(null, { lat: -33, lon: -71.6, t: t0, speed: -1, heading: -1 });
  assert.strictEqual(n.speedMps, null);
  assert.strictEqual(n.courseDeg, null);
});

test('tiempo estimado: se oculta bajo 0,5 nudos', () => {
  assert.strictEqual(N.etaAtSpeed(1000, 0.2), null);
  assert.strictEqual(N.etaAtSpeed(1000, null), null);
  near(N.etaAtSpeed(1000, 2), 500);
  assert.strictEqual(N.formatDuration(30), '< 1 min');
  assert.strictEqual(N.formatDuration(500), '8 min');
  assert.strictEqual(N.formatDuration(3600 + 5 * 60), '1 h 05 min');
  assert.strictEqual(N.formatDuration(NaN), '—');
});

test('distancia y precisión compactas', () => {
  assert.strictEqual(N.formatDist(850.4), '850 m');
  assert.strictEqual(N.formatDist(1234), '1,2 km');
  assert.strictEqual(N.formatDist(15400), '15 km');
  assert.strictEqual(N.formatDist(undefined), '—');
  assert.strictEqual(N.formatAccuracy(4.6), '±5 m');
  assert.strictEqual(N.formatAccuracy(null), '—');
});

// Ejes del teléfono en coordenadas (Este, Norte, Arriba) con la cámara apuntando a rumbo H, elevación E y giro R.
function phoneAxes(H, E, Rl) {
  const f = [Math.sin(H * D) * Math.cos(E * D), Math.cos(H * D) * Math.cos(E * D), Math.sin(E * D)];
  const r = [Math.cos(H * D), -Math.sin(H * D), 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const c = Math.cos(Rl * D);
  const s = Math.sin(Rl * D);
  return { X: r.map((v, i) => c * v + s * u[i]), Y: u.map((v, i) => -s * r[i] + c * v), Z: f.map((v) => -v) };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test('rumbo de la cámara con magnetómetro + acelerómetro (teléfono vertical, inclinado, en Chile)', () => {
  const incl = -30; // en Chile central el campo apunta hacia arriba
  const B = [0, 23 * Math.cos(incl * D), -23 * Math.sin(incl * D)];
  for (const [H, E, Rl] of [[0, 0, 0], [30, 2, 0], [200, -10, 0], [90, 5, 3], [300, -30, -5], [359, -60, 10]]) {
    const { X, Y, Z } = phoneAxes(H, E, Rl);
    const up = [0, 0, 1];
    const o = N.cameraHeadingFromAccelMag({ x: dot(X, up), y: dot(Y, up), z: dot(Z, up) }, { x: dot(X, B), y: dot(Y, B), z: dot(Z, B) });
    near(A.norm180(o.headingDeg - H), 0, 1e-6);
    near(o.elevationDeg, E, 1e-6);
    near(o.fieldUT, 23, 1e-9);
  }
  assert.strictEqual(N.cameraHeadingFromAccelMag(null, { x: 1, y: 2, z: 3 }), null);
  assert.strictEqual(N.cameraHeadingFromAccelMag({ x: 0, y: 1, z: 0 }, { x: NaN, y: 0, z: 0 }), null);
  assert.strictEqual(N.magneticInterference(45), false);
  assert.strictEqual(N.magneticInterference(120), true);
  assert.strictEqual(N.magneticInterference(5), true);
});

test('DeviceMotion de Android (getOrientation) da el mismo rumbo de cámara', () => {
  for (const [H, E, Rl] of [[30, 1, 0], [200, -10, 0], [300, -30, -5]]) {
    const { X, Y, Z } = phoneAxes(H, E, Rl);
    const R = [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]];
    const az = Math.atan2(R[1], R[4]);
    const pitch = Math.asin(-R[7]);
    const roll = Math.atan2(-R[6], R[8]);
    const p = A.cameraPoseFromRotation(-az, -pitch, roll);
    near(A.norm180(p.azimuthDeg - H), 0, 1e-6);
    near(p.elevationDeg, E, 1e-6);
  }
});

test('encaje de la imagen 3:4 y franja verde', () => {
  assert.deepStrictEqual(N.fitRect(400, 800, 3 / 4), { x: 0, y: (800 - 533.3333333333334) / 2, w: 400, h: 533.3333333333334 });
  const r = N.fitRect(600, 400, 3 / 4);
  near(r.h, 400);
  near(r.w, 300);
  near(r.x, 150);
  assert.strictEqual(N.fitRect(0, 100, 1), null);
  const poly = N.pathPolygon(200, 600, 200, 300, 60, 10);
  assert.strictEqual(poly, '230.0,600.0 205.0,300.0 195.0,300.0 170.0,600.0');
  assert.strictEqual(N.pathPolygon(1, 1, 1, 1), '');
  assert.strictEqual(N.pathPolygon(NaN, 1, 2, 3), '');
});

test('elección de rumbo: sensores, si no GPS en movimiento', () => {
  assert.deepStrictEqual(N.chooseHeading({ sensorDeg: 370, sensorSource: 'sensores' }), { deg: 10, source: 'sensores' });
  assert.deepStrictEqual(N.chooseHeading({ sensorDeg: null, courseDeg: 120, speedMps: 1 }), { deg: 120, source: 'gps' });
  assert.deepStrictEqual(N.chooseHeading({ sensorDeg: null, courseDeg: 120, speedMps: 0.2 }), { deg: null, source: null });
});
