// Pruebas v4: realidad aumentada (vuelta a casa), capas del mapa, especies, usuarios en línea y ruta.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/logic.js');
const A = require('../src/arLogic.js');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} esperado ${b}, obtenido ${a}`);

// ---------- Rumbo y distancia ----------
test('bearingDeg: puntos cardinales', () => {
  near(A.bearingDeg(-33, -71.6, -32.9, -71.6), 0, 0.01, 'norte');
  near(A.bearingDeg(-33, -71.6, -33, -71.5), 90, 0.1, 'este');
  near(A.bearingDeg(-33, -71.6, -33.1, -71.6), 180, 0.01, 'sur');
  near(A.bearingDeg(-33, -71.6, -33, -71.7), 270, 0.1, 'oeste');
  // Noreste aproximado
  const b = A.bearingDeg(-33, -71.6, -32.99, -71.588);
  assert.ok(b > 40 && b < 50, `NE ${b}`);
});

test('distanceM: 0,01° de latitud ≈ 1112 m', () => {
  near(A.distanceM(-33, -71.6, -32.99, -71.6), 1111.9, 2);
  assert.strictEqual(A.distanceM(-33, -71.6, -33, -71.6), 0);
});

test('normalización de ángulos y ángulo relativo', () => {
  assert.strictEqual(A.norm360(-10), 350);
  assert.strictEqual(A.norm360(370), 10);
  assert.strictEqual(A.norm180(190), -170);
  assert.strictEqual(A.norm180(-190), 170);
  assert.strictEqual(A.norm180(180), 180);
  assert.strictEqual(A.relativeBearing(10, 350), 20); // objetivo a la derecha cruzando el norte
  assert.strictEqual(A.relativeBearing(350, 10), -20); // a la izquierda
  assert.strictEqual(A.relativeBearing(90, 90), 0);
  assert.strictEqual(A.relativeBearing(270, 80), -170);
});

test('screenXForAngle: centro, bordes y lineal', () => {
  assert.strictEqual(A.screenXForAngle(0, 400, 60), 200);
  assert.strictEqual(A.screenXForAngle(30, 400, 60), 400);
  assert.strictEqual(A.screenXForAngle(-30, 400, 60), 0);
  assert.strictEqual(A.screenXForAngle(15, 400, 60), 300);
});

test('verticalFov y horizonte', () => {
  near(A.verticalFov(60, 1), 60, 1e-9);
  assert.ok(A.verticalFov(55, 4 / 3) > 55 && A.verticalFov(55, 4 / 3) < 80);
  assert.strictEqual(A.horizonY(0, 800, 70), 400);
  assert.ok(A.horizonY(-20, 800, 70) < 400, 'apuntando abajo el horizonte sube');
  assert.ok(A.horizonY(20, 800, 70) > 400);
});

// ---------- Orientación de la cámara desde DeviceMotion (Android) ----------
// Matriz de rotación (dispositivo -> Este/Norte/Arriba) a partir de un cuaternión
function quatToR(w, x, y, z) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
// Igual que SensorManager.getOrientation + la conversión de expo-sensors (alpha=-azimut, beta=-pitch, gamma=roll)
function expoRotationFromR(R) {
  const azimuth = Math.atan2(R[1], R[4]);
  const pitch = Math.asin(-R[7]);
  const roll = Math.atan2(-R[6], R[8]);
  return { alpha: -azimuth, beta: -pitch, gamma: roll };
}

test('cameraPoseFromRotation coincide con el eje -Z de la matriz (rotaciones al azar)', () => {
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 500; i++) {
    let q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
    const n = Math.hypot(...q);
    q = q.map((v) => v / n);
    const R = quatToR(...q);
    const { alpha, beta, gamma } = expoRotationFromR(R);
    if (Math.abs(R[7]) > 0.999) continue; // singularidad exacta
    const pose = A.cameraPoseFromRotation(alpha, beta, gamma);
    const e = -R[2];
    const nn = -R[5];
    const u = -R[8];
    near(pose.elevationDeg, (Math.asin(u) * 180) / Math.PI, 1e-6, 'elevación');
    if (Math.hypot(e, nn) > 1e-3) {
      const az = A.norm360((Math.atan2(e, nn) * 180) / Math.PI);
      near(Math.abs(A.norm180(pose.azimuthDeg - az)), 0, 1e-5, 'azimut');
    }
  }
});

test('cameraPoseFromRotation: teléfono vertical mirando al norte / este; boca arriba', () => {
  // Vertical (beta = +90°): el azimut de la cámara es -(alpha) - gamma
  const up = A.cameraPoseFromRotation(0, Math.PI / 2, 0);
  near(up.azimuthDeg, 0, 1e-6);
  near(up.elevationDeg, 0, 1e-6);
  const east = A.cameraPoseFromRotation(-Math.PI / 2, Math.PI / 2 - 0.2, 0);
  near(east.azimuthDeg, 90, 1e-6);
  assert.ok(east.elevationDeg < 0, 'inclinado hacia el agua');
  near(east.elevationDeg, -0.2 * (180 / Math.PI), 1e-6);
  // Boca arriba sobre la mesa: la cámara mira al suelo
  near(A.cameraPoseFromRotation(0, 0, 0).elevationDeg, -90, 1e-6);
  assert.strictEqual(A.cameraPoseFromRotation(undefined, 0, 0), null);
});

test('elevationFromGravity, pickHeading, declinación y calibración', () => {
  near(A.elevationFromGravity({ x: 0, y: -9.8, z: 0 }), 0, 1e-9);
  near(A.elevationFromGravity({ x: 0, y: 0, z: -9.8 }), -90, 1e-9);
  assert.strictEqual(A.elevationFromGravity(null), null);
  assert.deepStrictEqual(A.pickHeading({ trueHeading: 10, magHeading: 5 }), { deg: 10, isTrue: true });
  assert.deepStrictEqual(A.pickHeading({ trueHeading: -1, magHeading: 5 }), { deg: 5, isTrue: false });
  assert.strictEqual(A.pickHeading(null), null);
  assert.strictEqual(A.declinationFrom({ trueHeading: 5, magHeading: 359 }), 6);
  assert.strictEqual(A.declinationFrom({ trueHeading: -1, magHeading: 359 }), 0);
  assert.strictEqual(A.needsCalibration(1), true);
  assert.strictEqual(A.needsCalibration(3), false);
  assert.strictEqual(A.needsCalibration(undefined), false);
  near(A.smoothAngle(350, 10, 0.5), 0, 1e-9);
  assert.strictEqual(A.smoothAngle(undefined, 370), 10);
});

test('etaSeconds y formatEta', () => {
  const e = A.etaSeconds(5000, null);
  assert.strictEqual(e.assumed, true);
  near(e.seconds, 3600, 1e-6);
  const f = A.etaSeconds(1000, 2);
  assert.strictEqual(f.assumed, false);
  assert.strictEqual(f.seconds, 500);
  assert.strictEqual(A.etaSeconds(100, 0.1).assumed, true); // quieto: se asume 5 km/h
  assert.strictEqual(A.formatEta(30), '≈ 1 min');
  assert.strictEqual(A.formatEta(25 * 60), '≈ 25 min');
  assert.strictEqual(A.formatEta(3600 + 5 * 60), '≈ 1 h 05 min');
});

test('departurePoint: startPosition o primer punto de la ruta', () => {
  assert.deepStrictEqual(A.departurePoint({ startPosition: { lat: -33, lon: -71 } }, [{ lat: 1, lon: 2 }]), { lat: -33, lon: -71 });
  assert.deepStrictEqual(A.departurePoint({ startPosition: null }, [{ lat: 1, lon: 2 }]), { lat: 1, lon: 2 });
  assert.strictEqual(A.departurePoint({}, []), null);
});

test('computeArGuide: en vista, a los lados y llegada', () => {
  const me = { lat: -33, lon: -71.6 };
  const target = { lat: -32.99, lon: -71.6 }; // 1,1 km al norte
  const g = A.computeArGuide({ me, target, headingDeg: 0, elevationDeg: 0, width: 400, height: 533, hFovDeg: 60 });
  assert.strictEqual(g.cardinal, 'N');
  assert.strictEqual(g.inView, true);
  near(g.x, 200, 1e-6);
  near(g.horizonY, 266.5, 1e-6);
  assert.ok(g.y > g.horizonY && g.y - g.horizonY < 2, 'el objetivo lejano queda justo bajo el horizonte');
  assert.strictEqual(g.distanceText, '1.1 km');
  assert.strictEqual(g.etaAssumed, true);
  const right = A.computeArGuide({ me, target, headingDeg: 300, width: 400, height: 533, hFovDeg: 60 });
  assert.strictEqual(right.inView, false);
  assert.strictEqual(right.side, 'right');
  const left = A.computeArGuide({ me, target, headingDeg: 45, width: 400, height: 533, hFovDeg: 60 });
  assert.strictEqual(left.side, 'left');
  const slight = A.computeArGuide({ me, target, headingDeg: 10, width: 400, height: 533, hFovDeg: 60 });
  assert.strictEqual(slight.inView, true);
  assert.ok(slight.x < 200, 'objetivo un poco a la izquierda');
  const noHeading = A.computeArGuide({ me, target, width: 400, height: 533 });
  assert.strictEqual(noHeading.hasHeading, false);
  assert.strictEqual(A.computeArGuide({ me, target: { lat: -33.00005, lon: -71.6 }, headingDeg: 0, width: 400, height: 533 }).arrived, true);
  assert.strictEqual(A.computeArGuide({ me: null, target, headingDeg: 0 }), null);
});

test('pathSegments: franja que se angosta hacia el objetivo', () => {
  const s = A.pathSegments(200, 600, 200, 300, 10, 60, 10);
  assert.strictEqual(s.length, 10);
  near(s[0].angleDeg, 0, 1e-9);
  near(s[0].length, 30, 1e-9);
  assert.ok(s[0].thickness > s[9].thickness);
  near(s[0].cy, 585, 1e-9);
  const diag = A.pathSegments(200, 600, 500, 300, 4);
  near(diag[0].angleDeg, 45, 1e-9);
  const leftUp = A.pathSegments(200, 600, 0, 400, 4);
  near(leftUp[0].angleDeg, -45, 1e-9);
  assert.deepStrictEqual(A.pathSegments(1, 1, 1, 1), []);
});

// ---------- Capas del mapa ----------
test('layerTileUrl: Esri usa {z}/{y}/{x}; OpenTopoMap con subdominios; OSM', () => {
  assert.strictEqual(
    L.layerTileUrl('satelite', 12, 1234, 2345),
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/2345/1234',
  );
  assert.strictEqual(L.layerTileUrl('calles', 12, 1, 2), 'https://tile.openstreetmap.org/12/1/2.png');
  assert.strictEqual(L.layerTileUrl('calles', 12, 1, 2, { callesUrl: 'https://x.example/{z}/{x}/{y}.png' }), 'https://x.example/12/1/2.png');
  assert.match(L.layerTileUrl('topo', 10, 3, 4), /^https:\/\/[abc]\.tile\.opentopomap\.org\/10\/3\/4\.png$/);
  assert.strictEqual(L.layerTileUrl('topo', 10, 0, 0), 'https://a.tile.opentopomap.org/10/0/0.png');
  assert.strictEqual(L.layerTileUrl('topo', 10, 1, 0), 'https://b.tile.opentopomap.org/10/1/0.png');
  assert.strictEqual(L.layerTileUrl('nautico', 14, 5, 6), 'https://tiles.openseamap.org/seamark/14/5/6.png');
  assert.strictEqual(L.layerTileUrl('desconocida', 1, 2, 3), 'https://tile.openstreetmap.org/1/2/3.png');
});

test('zonas por capa: compatibilidad con teselas antiguas (tiles/{z}/{x}/{y}.png = calles)', () => {
  const old = { id: 'a', ranges: [{ z: 10, xMin: 1, xMax: 2, yMin: 3, yMax: 4 }] };
  const sat = { id: 'b', layer: 'satelite', ranges: [{ z: 11, xMin: 1, xMax: 1, yMin: 1, yMax: 1 }] };
  assert.strictEqual(L.zoneLayer(old), 'calles');
  assert.strictEqual(L.zoneTileDir(old), '');
  assert.strictEqual(L.zoneTileDir(sat), 'satelite/');
  const r = L.rangesOfZonesByLayer([old, sat]);
  assert.deepStrictEqual(r.map((x) => [x.layer, x.dir, x.z]), [['calles', '', 10], ['satelite', 'satelite/', 11]]);
  assert.strictEqual(L.localTilePath('file:///d/tiles/', '', 10, 1, 3), 'file:///d/tiles/10/1/3.png');
  assert.strictEqual(L.localTilePath('file:///d/tiles/', 'satelite/', 11, 1, 1), 'file:///d/tiles/satelite/11/1/1.png');
  assert.deepStrictEqual(L.normalizeMapPrefs({ base: 'topo', overlay: 'nautico' }), { base: 'topo', overlay: 'nautico' });
  assert.deepStrictEqual(L.normalizeMapPrefs({ base: 'x', overlay: 'y' }), { base: 'calles', overlay: null });
  assert.deepStrictEqual(L.normalizeMapPrefs(null), { base: 'calles', overlay: null });
});

// ---------- Especies ----------
test('speciesStyle / speciesLegend / filtro por especie', () => {
  assert.strictEqual(L.speciesKey('Corvina'), 'corvina');
  assert.strictEqual(L.speciesKey(' LENGUADO '), 'lenguado');
  assert.strictEqual(L.speciesKey('blanquillo'), 'otra');
  assert.strictEqual(L.speciesKey(''), 'otra');
  const keys = L.SPECIES.map((s) => L.speciesKey(s));
  assert.ok(!keys.includes('otra'), 'cada especie del formulario tiene su color');
  const colors = new Set(L.SPECIES_KEYS.map((k) => L.SPECIES_STYLE[k].color));
  assert.strictEqual(colors.size, L.SPECIES_KEYS.length, 'colores distintos');
  assert.strictEqual(L.speciesStyle('blanquillo').label, 'blanquillo');
  assert.strictEqual(L.speciesStyle('Jurel').short, 'JU');
  const catches = [
    { species: 'Jurel', lat: 1, lon: 1 },
    { species: 'Corvina', lat: 1, lon: 1 },
    { species: 'Jurel', lat: 1, lon: 1 },
    { species: 'blanquillo', lat: 1, lon: 1 },
    { species: 'Sierra' }, // sin posición: no va al mapa
  ];
  const leg = L.speciesLegend(catches);
  assert.deepStrictEqual(leg.map((l) => [l.key, l.count]), [['corvina', 1], ['jurel', 2], ['otra', 1]]);
  assert.strictEqual(L.filterCatchesBySpecies(catches, 'jurel').length, 2);
  assert.strictEqual(L.filterCatchesBySpecies(catches, null).length, 5);
});

// ---------- Usuarios en línea ----------
test('parseHeartbeat y texto del indicador', () => {
  assert.deepStrictEqual(L.parseHeartbeat({ online: 5, atSea: 2, at: 'x' }), { online: 5, atSea: 2, at: 'x' });
  assert.deepStrictEqual(L.parseHeartbeat([{ online: 1, at_sea: 0 }]), { online: 1, atSea: 0, at: null });
  const prev = { online: 3, atSea: 1, at: null };
  assert.strictEqual(L.parseHeartbeat(null, prev), prev);
  assert.strictEqual(L.parseHeartbeat({ foo: 1 }, prev), prev);
  assert.strictEqual(L.onlineBadgeText({ online: 4, atSea: 1 }), '🟢 4 en línea · 1 en el mar');
  assert.strictEqual(L.onlineBadgeText(null), null);
});

// ---------- Ruta ----------
test('routeSummary: distancia, duración, inicio y fin', () => {
  const track = [
    { lat: -33, lon: -71.6, t: '2026-12-18T10:00:00Z' },
    { lat: -32.99, lon: -71.6, t: '2026-12-18T10:30:00Z' },
    { lat: -33, lon: -71.6, t: '2026-12-18T11:00:00Z' },
  ];
  const r = L.routeSummary({ departedAt: '2026-12-18T10:00:00Z', arrivedAt: '2026-12-18T11:10:00Z' }, track);
  assert.strictEqual(r.points, 3);
  near(r.distanceM, 2223.8, 3);
  assert.strictEqual(r.durationMs, 70 * 60000);
  assert.deepStrictEqual([r.start.lat, r.end.lat], [-33, -33]);
  const r2 = L.routeSummary({}, track);
  assert.strictEqual(r2.durationMs, 60 * 60000);
  assert.strictEqual(L.routeSummary({}, []).points, 0);
});

test('mensaje SOS de WhatsApp incluye Google Maps, UTM e informe', () => {
  const msg = L.buildSosWhatsAppMessage({ name: 'Diego', utm: '19H 260000 6340000', lat: -33.0, lon: -71.6, kind: 'manual', reportUrl: 'https://x/r' });
  assert.match(msg, /Diego activó SOS/);
  assert.match(msg, /UTM: 19H 260000 6340000/);
  assert.match(msg, /https:\/\/maps\.google\.com\/\?q=-33\.000000,-71\.600000/);
  assert.match(msg, /openstreetmap/);
  assert.match(msg, /https:\/\/x\/r/);
});
