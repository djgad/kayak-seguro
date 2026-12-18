// Pruebas de las funciones v2: `node --test test/`
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/logic.js');
const C = require('../src/capsizeLogic.js');

// ---------- Cuenta regresiva en 'returning' ----------
test('countdownTarget: en returning corre hacia returnDeadline', () => {
  const trip = { status: 'returning', eta: '2026-12-18T15:00:00.000Z', returnDeadline: '2026-12-18T15:30:00.000Z', returnCheckAt: '2026-12-18T15:20:00.000Z' };
  const t = L.countdownTarget(trip);
  assert.strictEqual(t.kind, 'return');
  assert.strictEqual(t.label, 'Tiempo para marcar llegada');
  assert.strictEqual(t.at.toISOString(), '2026-12-18T15:30:00.000Z');
  const a = L.countdownTarget({ status: 'active', eta: '2026-12-18T15:00:00.000Z' });
  assert.strictEqual(a.kind, 'eta');
  assert.strictEqual(a.at.toISOString(), '2026-12-18T15:00:00.000Z');
  // returning sin returnDeadline (servidor v1): sigue hacia la eta
  assert.strictEqual(L.countdownTarget({ status: 'returning', eta: '2026-12-18T15:00:00.000Z' }).kind, 'eta');
});

test('countdownTone y alarmMode en returning / emergency', () => {
  const trip = { status: 'returning', eta: '2026-12-18T15:00:00.000Z', returnDeadline: '2026-12-18T15:30:00.000Z', returnCheckAt: '2026-12-18T15:20:00.000Z' };
  assert.strictEqual(L.countdownTone(trip, new Date('2026-12-18T15:10:00Z')), 'returning');
  assert.strictEqual(L.countdownTone(trip, new Date('2026-12-18T15:21:00Z')), 'arrivalCheck');
  assert.strictEqual(L.countdownTone(trip, new Date('2026-12-18T15:31:00Z')), 'overdue');
  assert.strictEqual(L.alarmMode(trip, new Date('2026-12-18T15:10:00Z')), null);
  assert.strictEqual(L.alarmMode(trip, new Date('2026-12-18T15:20:00Z')), 'arrival_check');
  assert.strictEqual(L.alarmMode({ status: 'active', eta: '2026-12-18T15:00:00.000Z' }, new Date('2026-12-18T14:45:00Z')), 'confirm');
  assert.strictEqual(L.alarmMode({ status: 'emergency', eta: '2026-12-18T15:00:00.000Z' }, new Date('2026-12-18T14:00:00Z')), 'emergency');
  assert.strictEqual(L.countdownTone({ status: 'emergency', eta: '2026-12-18T15:00:00.000Z' }, new Date('2026-12-18T14:00:00Z')), 'overdue');
});

test('motivos de emergencia en español', () => {
  assert.match(L.emergencyReasonText('sos'), /SOS/);
  assert.match(L.emergencyReasonText('no_llego'), /llegada/);
  assert.match(L.emergencyReasonText(undefined), /emergencia/);
  assert.strictEqual(L.emergencyReasonShort('vuelco'), 'posible vuelco');
  assert.strictEqual(L.emergencyReasonShort('sos'), 'activó SOS');
  assert.strictEqual(L.emergencyReasonShort('no_confirmo'), 'no confirmó');
  assert.strictEqual(L.emergencyReasonShort('no_llego'), 'no llegó');
  assert.match(L.nearbyEmergencyTitle('Ana', 'sos'), /Ana activó SOS/);
  assert.match(L.nearbyEmergencyTitle('Ana', 'no_confirmo'), /no ha confirmado/);
  const msg = L.buildSosWhatsAppMessage({ name: 'Ana', utm: '19H 260000 6340000', lat: -33.0, lon: -71.6, kind: 'manual' });
  assert.match(msg, /Ana activó SOS/);
  assert.match(msg, /137/);
  assert.match(L.buildSosWhatsAppMessage({ name: 'Ana', kind: 'vuelco' }), /posible vuelco/);
});

// ---------- Viento y oleaje ----------
test('formato de viento, dirección y riesgo', () => {
  assert.strictEqual(L.formatWind(10), '10 kn (19 km/h)');
  assert.strictEqual(L.formatWind(undefined), '—');
  assert.ok(Math.abs(L.knotsToKmh(18) - 33.336) < 1e-9);
  assert.strictEqual(L.cardinalEs(0), 'N');
  assert.strictEqual(L.cardinalEs(359), 'N');
  assert.strictEqual(L.cardinalEs(225), 'SO');
  assert.strictEqual(L.cardinalEs(270), 'O');
  assert.strictEqual(L.cardinalEs(200), 'SSO');
  assert.strictEqual(L.cardinalEs(-90), 'O');
  assert.strictEqual(L.formatWaves(1.24, 9.6), '1.2 m · período 10 s');
  assert.strictEqual(L.weatherRiskInfo('ok').color, 'verde');
  assert.strictEqual(L.weatherRiskInfo('precaucion').color, 'amarillo');
  assert.strictEqual(L.weatherRiskInfo('no_recomendado').tone, 'danger');
  const lines = L.weatherLines({
    current: { windKn: 12, gustKn: 20, windDirDeg: 210, waveM: 1.6, wavePeriodS: 11, swellM: 1.3 },
    maxUntil: { windKn: 17, gustKn: 26, waveM: 2.1, at: '2026-12-18T18:00:00.000Z' },
  });
  assert.match(lines[0], /12 kn \(22 km\/h\) del SSO/);
  assert.match(lines[2], /1\.6 m · período 11 s · mar de fondo 1\.3 m/);
  assert.match(lines[3], /Máximo hasta tu arribo: viento 17 kn/);
  assert.deepStrictEqual(L.weatherLines(null), []);
});

// ---------- Teselas ----------
test('lat/lon -> tesela (valores conocidos)', () => {
  assert.strictEqual(L.lonToTileX(0, 1), 1);
  assert.strictEqual(L.latToTileY(0.0001, 1), 0);
  assert.strictEqual(L.lonToTileX(-180, 3), 0);
  assert.strictEqual(L.lonToTileX(180, 3), 7); // limitado al rango
  // Valparaíso en zoom 15
  assert.strictEqual(L.lonToTileX(-71.63, 15), 9864);
  const y = L.latToTileY(-33.03, 15);
  const nw = L.tileToLatLon(9864, y, 15);
  const se = L.tileToLatLon(9865, y + 1, 15);
  assert.ok(nw.lat >= -33.03 && se.lat <= -33.03, 'la latitud queda dentro de la tesela');
  assert.ok(nw.lon <= -71.63 && se.lon >= -71.63, 'la longitud queda dentro de la tesela');
});

test('bbox por radio y conteo de teselas', () => {
  const b = L.bboxForRadius(-33, -71.6, 5);
  assert.ok(Math.abs(b.north - b.south - (10 / 111.32)) < 1e-9);
  assert.ok(b.east - b.west > b.north - b.south, 'a -33° la caja es más ancha en grados de longitud');
  const r = L.tileRange(b, 10);
  assert.ok(r.yMin <= r.yMax && r.xMin <= r.xMax);
  assert.strictEqual(L.countTiles(b, 10, 10), L.rangeCount(r));
  assert.strictEqual(L.listTiles(L.tileRanges(b, 10, 12)).length, L.countTiles(b, 10, 12));
  const t = L.listTiles([r])[0];
  assert.ok(L.tileInRanges([r], t.z, t.x, t.y));
  assert.ok(!L.tileInRanges([r], 11, t.x, t.y));
});

test('planTileDownload respeta el tope de ~1500 teselas', () => {
  const p3 = L.planTileDownload({ lat: -33.03, lon: -71.63, radiusKm: 3 });
  const p10 = L.planTileDownload({ lat: -33.03, lon: -71.63, radiusKm: 10 });
  assert.strictEqual(p3.minZ, 10);
  assert.strictEqual(p3.maxZ, 15);
  assert.ok(p3.count < p10.count);
  assert.ok(p10.count <= 1500);
  assert.strictEqual(p10.estimatedBytes, p10.count * L.TILE_AVG_BYTES);
  const tight = L.planTileDownload({ lat: -33.03, lon: -71.63, radiusKm: 10, cap: 200 });
  assert.ok(tight.reducedZoom);
  assert.ok(tight.maxZ < 15);
  assert.ok(tight.count <= 200);
  assert.strictEqual(L.tileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png', 12, 1, 2), 'https://tile.openstreetmap.org/12/1/2.png');
  assert.strictEqual(L.tileUrl('https://{s}.tile.example/{z}/{x}/{y}.png', 3, 4, 5), 'https://a.tile.example/3/4/5.png');
  assert.strictEqual(L.formatBytes(1536 * 1024), '1.5 MB');
});

// ---------- Bitácora ----------
test('parseCatchForm y totales por especie', () => {
  assert.strictEqual(L.parseCatchForm({ species: '', sizeCm: '40' }).ok, false);
  assert.strictEqual(L.parseCatchForm({ species: 'otra', otherSpecies: ' ', sizeCm: '40' }).ok, false);
  assert.strictEqual(L.parseCatchForm({ species: 'Corvina', sizeCm: '' }).ok, false);
  assert.strictEqual(L.parseCatchForm({ species: 'Corvina', sizeCm: '40', weightKg: 'abc' }).ok, false);
  const ok = L.parseCatchForm({ species: 'otra', otherSpecies: 'Blanquillo', sizeCm: '38,5', weightKg: '1,2', released: true, note: ' roca ' });
  assert.deepStrictEqual(ok, { ok: true, value: { species: 'Blanquillo', sizeCm: 38.5, weightKg: 1.2, released: true, note: 'roca' } });
  const tot = L.speciesTotals([
    { species: 'Corvina', sizeCm: 50, released: false },
    { species: 'corvina', sizeCm: 62, released: true },
    { species: 'Jurel', sizeCm: 30 },
  ]);
  assert.deepStrictEqual(tot[0], { species: 'Corvina', count: 2, released: 1, maxSizeCm: 62 });
  assert.strictEqual(tot[1].species, 'Jurel');
});

// ---------- Detección de vuelco (muestras sintéticas a 10 Hz) ----------
function run(det, samples) {
  for (const s of samples) {
    const r = det.push(s);
    if (r) return r;
  }
  return null;
}

// Pseudoaleatorio determinista
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
}

function still(fromMs, toMs, r, vec = { x: 0, y: 0, z: 1 }) {
  const out = [];
  for (let t = fromMs; t < toMs; t += 100) out.push({ x: vec.x + r() * 0.03, y: vec.y + r() * 0.03, z: vec.z + r() * 0.03, t });
  return out;
}

test('vuelco: teléfono quieto no dispara', () => {
  const det = C.createCapsizeDetector({ sensitivity: 'alta' });
  assert.strictEqual(run(det, still(0, 180000, rng(1))), null);
});

test('vuelco: oleaje normal y remada no disparan', () => {
  const r = rng(2);
  for (const sensitivity of ['baja', 'media', 'alta']) {
    const det = C.createCapsizeDetector({ sensitivity });
    const samples = [];
    for (let t = 0; t < 300000; t += 100) {
      const s = t / 1000;
      const roll = ((30 * Math.PI) / 180) * Math.sin(2 * Math.PI * 0.15 * s); // balanceo ±30°
      const pitch = ((15 * Math.PI) / 180) * Math.sin(2 * Math.PI * 0.23 * s + 1);
      const heave = 1 + 0.35 * Math.sin(2 * Math.PI * 0.2 * s) + 0.12 * Math.sin(2 * Math.PI * 1.1 * s); // olas + remada
      const g = { x: Math.sin(roll), y: Math.sin(pitch), z: Math.cos(roll) * Math.cos(pitch) };
      samples.push({ x: g.x * heave + r() * 0.1, y: g.y * heave + r() * 0.1, z: g.z * heave + r() * 0.1, t });
    }
    assert.strictEqual(run(det, samples), null, `sensibilidad ${sensitivity}`);
  }
});

test('vuelco: golpe fuerte dispara "impacto" (y la sensibilidad baja tolera más)', () => {
  const base = still(0, 5000, rng(3));
  const spike = { x: 2.0, y: 1.2, z: 1.0, t: 5000 }; // ≈ 2,5 g... un poco más
  const media = C.createCapsizeDetector({ sensitivity: 'media' });
  const r = run(media, [...base, spike, ...still(5100, 8000, rng(4))]);
  assert.ok(r && r.type === 'impacto', JSON.stringify(r));
  const baja = C.createCapsizeDetector({ sensitivity: 'baja' });
  assert.strictEqual(run(baja, [...base, spike, ...still(5100, 8000, rng(4))]), null);
  const big = { x: 3, y: 2, z: 1.5, t: 5000 };
  assert.strictEqual(run(C.createCapsizeDetector({ sensitivity: 'baja' }), [...base, big]).type, 'impacto');
});

test('vuelco: teléfono dado vuelta más de 2 s dispara; 1 s no', () => {
  const r = rng(5);
  const det = C.createCapsizeDetector({ sensitivity: 'media' });
  const flipped = run(det, [...still(0, 10000, r), ...still(10000, 14000, r, { x: 0, y: 0, z: -1 })]);
  assert.ok(flipped && flipped.type === 'vuelco', JSON.stringify(flipped));
  assert.ok(flipped.t >= 12000 && flipped.t <= 13500, `t=${flipped.t}`);

  const det2 = C.createCapsizeDetector({ sensitivity: 'media' });
  const brief = run(det2, [...still(0, 10000, r), ...still(10000, 11000, r, { x: 0, y: 0, z: -1 }), ...still(11000, 20000, r)]);
  assert.strictEqual(brief, null);
});

test('vuelco: tumbos violentos sostenidos disparan "tumbo"; reset vuelve a vigilar', () => {
  const det = C.createCapsizeDetector({ sensitivity: 'media' });
  const samples = still(0, 5000, rng(6));
  for (let t = 5000; t < 9000; t += 100) {
    const a = (t / 1000) * 2 * Math.PI * 1.2; // gira ~430°/s
    const m = 1 + 0.9 * Math.sin(t / 70); // sacudidas, sin pasar de 1,9 g
    samples.push({ x: Math.sin(a) * m, y: Math.cos(a) * m * 0.7, z: Math.cos(a) * m * 0.7, t });
  }
  const r = run(det, samples);
  assert.ok(r && r.type === 'tumbo', JSON.stringify(r));
  assert.strictEqual(det.push({ x: 0, y: 0, z: 1, t: 9100 }), null, 'tras disparar queda en silencio');
  det.reset();
  assert.strictEqual(run(det, still(0, 30000, rng(7))), null);
});
