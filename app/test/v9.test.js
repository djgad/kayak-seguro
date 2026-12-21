// Pruebas v0.9: teléfono girado (horizontal) en la guía con cámara, objetivo "Ir a: <punto>",
// filas de chips desplazables y distribución lado a lado.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/arLogic.js');
const N = require('../src/navLogic.js');
const U = require('../src/uiLogic.js');

const DEG = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => a.map((v) => v * k);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const unit = (a) => scale(a, 1 / Math.hypot(...a));
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Postura del teléfono sostenido con la pantalla hacia ti: cámara con azimut `az` y elevación `el` (grados),
// girado `rot` (0 vertical, 90 borde superior a la izquierda, 270 a la derecha). Devuelve los ejes del teléfono
// en (Este, Norte, Arriba) y lo que medirían los sensores de Android.
function pose(az, el, rot) {
  const c = [Math.sin(az * DEG) * Math.cos(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG)];
  const upW = [0, 0, 1];
  const us = unit(sub(upW, scale(c, dot(upW, c)))); // "arriba" de la pantalla
  const right = cross(c, us);
  const Z = scale(c, -1);
  let X;
  let Y;
  if (rot === 0) [X, Y] = [right, us];
  else if (rot === 90) [X, Y] = [us, scale(right, -1)];
  else [X, Y] = [scale(us, -1), right];
  // comprobación: sistema de mano derecha (X × Y = Z)
  assert.ok(Math.hypot(...sub(cross(X, Y), Z)) < 1e-9);
  const accel = { x: X[2], y: Y[2], z: Z[2] }; // +1 g en el eje que apunta arriba
  const field = [0, 20, -40]; // campo magnético (µT) hacia el norte y abajo (hemisferio sur… da igual aquí)
  const mag = { x: dot(X, field), y: dot(Y, field), z: dot(Z, field) };
  // Matriz de rotación de Android (fila = eje del mundo) y SensorManager.getOrientation
  const R = [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]];
  const azimuth = Math.atan2(R[1], R[4]);
  const pitch = Math.asin(-R[7]);
  const roll = Math.atan2(-R[6], R[8]);
  // expo-sensors DeviceMotion.rotation: alpha = -azimut, beta = -inclinación, gamma = giro
  const rotation = { alpha: -azimuth, beta: -pitch, gamma: roll };
  const topEdgeDeg = (Math.atan2(Y[0], Y[1]) / DEG + 360) % 360; // lo que da la brújula del sistema
  return { accel, mag, rotation, topEdgeDeg };
}

test('rumbo de la cámara igual en vertical y en horizontal (magnetómetro + acelerómetro y DeviceMotion)', () => {
  for (const rot of [0, 90, 270]) {
    for (const az of [0, 45, 135, 250, 359]) {
      const p = pose(az, -10, rot);
      const m = N.cameraHeadingFromAccelMag(p.accel, p.mag);
      assert.ok(angDiff(m.headingDeg, az) < 0.01, `magacc rot ${rot} az ${az}: ${m.headingDeg}`);
      assert.ok(Math.abs(m.elevationDeg + 10) < 0.01);
      const d = A.cameraPoseFromRotation(p.rotation.alpha, p.rotation.beta, p.rotation.gamma);
      assert.ok(angDiff(d.azimuthDeg, az) < 0.01, `motion rot ${rot} az ${az}: ${d.azimuthDeg}`);
      assert.ok(Math.abs(d.elevationDeg + 10) < 0.01);
    }
  }
});

test('screenRotationFromGravity: vertical, horizontal a la izquierda/derecha, cabeza abajo y plano', () => {
  assert.strictEqual(A.screenRotationFromGravity(pose(30, -10, 0).accel), 0);
  assert.strictEqual(A.screenRotationFromGravity(pose(30, -10, 90).accel), 90);
  assert.strictEqual(A.screenRotationFromGravity(pose(30, -10, 270).accel), 270);
  assert.strictEqual(A.screenRotationFromGravity({ x: 0, y: -1, z: 0.1 }), 180);
  assert.strictEqual(A.screenRotationFromGravity({ x: 0.1, y: 0.1, z: 1 }), null);
  assert.strictEqual(A.screenRotationFromGravity(null), null);
});

test('compassToCamera: la brújula (borde superior) se corrige ±90° en horizontal', () => {
  for (const rot of [90, 270]) {
    for (const az of [0, 80, 200, 300]) {
      const p = pose(az, -5, rot);
      const cam = A.compassToCamera(p.topEdgeDeg, A.screenRotationFromGravity(p.accel));
      assert.ok(angDiff(cam, az) < 0.01, `rot ${rot} az ${az}: ${cam}`);
    }
  }
  assert.strictEqual(A.compassToCamera(123, 0), 123);
  assert.strictEqual(A.compassToCamera(123, null), null);
  assert.strictEqual(A.compassToCamera(null, 90), null);
});

test('arViewForLayout: en horizontal la imagen es 4:3 apaisada y el campo de visión horizontal es el lado largo', () => {
  const v = A.arViewForLayout(360, 640);
  assert.deepStrictEqual(v, { landscape: false, hFovDeg: A.AR_HFOV_DEG, imageAspect: 3 / 4 });
  const h = A.arViewForLayout(780, 330);
  assert.strictEqual(h.landscape, true);
  assert.strictEqual(h.imageAspect, 4 / 3);
  assert.ok(h.hFovDeg > 69 && h.hFovDeg < 70);
  // el campo vertical que calcula computeArGuide vuelve a ser el de 55°
  const g = A.computeArGuide({ me: { lat: -33, lon: -71.6 }, target: { lat: -32.99, lon: -71.6 }, headingDeg: 0, width: 400, height: 300, hFovDeg: h.hFovDeg });
  assert.ok(Math.abs(g.vFovDeg - A.AR_HFOV_DEG) < 0.01);
  assert.ok(Math.abs(g.x - 200) < 0.01); // objetivo al norte, cámara al norte: al centro
});

test('arTargetFrom / arTitle: punto de pesca válido (números o texto) y título "Ir a: <nombre>"', () => {
  assert.deepStrictEqual(A.arTargetFrom({ lat: -33.05, lon: -71.62, name: 'Roca del Faro' }), { lat: -33.05, lon: -71.62, name: 'Roca del Faro' });
  assert.deepStrictEqual(A.arTargetFrom({ lat: '-33,05', lon: '-71.62', name: '  ' }), { lat: -33.05, lon: -71.62, name: 'Punto de pesca' });
  assert.strictEqual(A.arTargetFrom({ lat: null, lon: 1 }), null);
  assert.strictEqual(A.arTargetFrom({ lat: 95, lon: 1 }), null);
  assert.strictEqual(A.arTargetFrom(null), null);
  assert.strictEqual(A.arTitle({ name: 'Roca del Faro' }), 'Ir a: Roca del Faro');
  assert.strictEqual(A.arTitle(null), 'Vuelta a casa');
});

test('scrollAffordance / scrollStep: flecha sólo cuando hay más chips fuera de la pantalla', () => {
  assert.deepStrictEqual(U.scrollAffordance({ viewW: 340, contentW: 300, x: 0 }), { left: false, right: false, overflow: false });
  assert.deepStrictEqual(U.scrollAffordance({ viewW: 340, contentW: 700, x: 0 }), { left: false, right: true, overflow: true });
  assert.deepStrictEqual(U.scrollAffordance({ viewW: 340, contentW: 700, x: 360 }), { left: true, right: false, overflow: true });
  assert.deepStrictEqual(U.scrollAffordance({ viewW: 340, contentW: 700, x: 100 }), { left: true, right: true, overflow: true });
  assert.strictEqual(U.scrollStep({ viewW: 340, contentW: 700, x: 0 }, 1), 238);
  assert.strictEqual(U.scrollStep({ viewW: 340, contentW: 700, x: 300 }, 1), 360);
  assert.strictEqual(U.scrollStep({ viewW: 340, contentW: 700, x: 100 }, -1), 0);
  assert.deepStrictEqual(U.scrollAffordance({}), { left: false, right: false, overflow: false });
});

test('chips de 40 dp con área táctil de 48 dp', () => {
  assert.strictEqual(U.CHIP_H + U.CHIP_HIT_SLOP.top + U.CHIP_HIT_SLOP.bottom, 48);
});

test('splitLayout / gridColumns: lado a lado sólo en horizontal', () => {
  assert.deepStrictEqual(U.splitLayout(360, 740), { landscape: false, side: null });
  const l = U.splitLayout(740, 360);
  assert.strictEqual(l.landscape, true);
  assert.ok(l.side >= 300 && l.side <= 420);
  assert.ok(U.splitLayout(520, 400).side <= 312); // nunca más del 60 % del ancho
  assert.strictEqual(U.gridColumns(332), 3);
  assert.strictEqual(U.gridColumns(700), 6);
  assert.strictEqual(U.gridColumns(0), 2);
});

test('tutorial: en horizontal la tarjeta va al costado del recuadro si cabe; en vertical, debajo como antes', () => {
  const T = require('../src/tutorialLogic.js');
  const land = { width: 800, height: 360 };
  const r = T.cardLayout({ x: 20, y: 100, width: 200, height: 60 }, 220, land);
  assert.strictEqual(r.placement, 'right');
  assert.ok(r.left >= 220 && r.left + r.width <= 800);
  assert.ok(r.top >= 0 && r.top + 220 <= 360);
  const l = T.cardLayout({ x: 560, y: 100, width: 220, height: 60 }, 220, land);
  assert.strictEqual(l.placement, 'left');
  assert.ok(l.left + l.width <= 560);
  const wide = T.cardLayout({ x: 10, y: 10, width: 780, height: 60 }, 200, land);
  assert.ok(['below', 'above', 'center'].includes(wide.placement));
  assert.ok(wide.width <= 440);
  const port = T.cardLayout({ x: 20, y: 100, width: 200, height: 60 }, 220, { width: 360, height: 740 });
  assert.deepStrictEqual(port, { left: 14, top: 176, width: 332, placement: 'below' });
});

test('weatherTiles / worstLine: viento y oleaje en fichas cortas con íconos', () => {
  const W = require('../src/weatherTiles.js');
  const t = W.weatherTiles({ current: { windKn: 12.4, windDirDeg: 200, gustKn: 18, waveM: 1.24, wavePeriodS: 9, swellM: 0.8 } });
  assert.deepStrictEqual(t.map((x) => [x.key, x.value, x.unit]), [['wind', '12', 'kn'], ['gust', '18', 'kn'], ['wave', '1,2', 'm'], ['period', '9', 's']]);
  assert.strictEqual(t[0].sub, '23 km/h · del SSO');
  assert.strictEqual(t[0].arrowDeg, 20); // viene del SSO: sopla hacia el NNE
  assert.strictEqual(t[2].sub, 'fondo 0,8 m');
  const empty = W.weatherTiles({ current: {} });
  assert.ok(empty.every((x) => x.value === '—' && x.sub === 'sin dato'));
  assert.deepStrictEqual(W.weatherTiles(null), []);
  assert.strictEqual(W.worstLine({ maxUntil: { windKn: 18.2, waveM: 1.55 } }), 'Peor hasta tu arribo: 💨 18 kn · 🌊 1,6 m');
  assert.strictEqual(W.worstLine({ maxUntil: {} }), null);
  for (const x of t) assert.ok(x.sub.length <= 20, x.sub); // cabe en dos líneas de una ficha de 150 dp
});
