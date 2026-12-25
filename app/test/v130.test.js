// v1.3: chat con duración, medición del pez con foto o wincha RA, ranking
const test = require('node:test');
const assert = require('node:assert');
const { pruneExpired, parseChatTtl, ttlText, DEFAULT_CHAT_TTL_HOURS } = require('../src/chatLogic');
const { measureLength, buildMeasure, methodLabel, parseRanking, rankingPeriods, parseWinchaReturn, winchaUrl } = require('../src/measureLogic');
const { catchToRow, rowToCatch, stripMeasureColumns, isMissingColumnError } = require('../src/supabaseLogic');

test('chat: pruneExpired quita los mensajes vencidos y devuelve el mismo arreglo si no cambia', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const msgs = [
    { id: 1, createdAt: '2026-12-23T05:00:00Z' },
    { id: 2, createdAt: '2026-12-23T07:00:00Z' },
    { id: 3, createdAt: '2026-12-23T11:59:00Z' },
  ];
  const out = pruneExpired(msgs, 6, now);
  assert.deepStrictEqual(out.map((m) => m.id), [2, 3]);
  const same = pruneExpired(out, 6, now);
  assert.strictEqual(same, out);
});

test('chat: parseChatTtl acepta número, fila u objeto y vuelve al valor por defecto', () => {
  assert.strictEqual(parseChatTtl(12), 12);
  assert.strictEqual(parseChatTtl([{ chat_ttl_hours: 24 }]), 24);
  assert.strictEqual(parseChatTtl(null), DEFAULT_CHAT_TTL_HOURS);
  assert.strictEqual(parseChatTtl(999), DEFAULT_CHAT_TTL_HOURS);
  assert.strictEqual(ttlText(1), '1 hora');
  assert.strictEqual(ttlText(6), '6 horas');
});

test('medir: la talla sale de la proporción pez / referencia, al medio centímetro', () => {
  const r = measureLength({ ref: [[100, 500], [400, 500]], fish: [[80, 300], [530, 340]], refCm: 30 });
  // pez ≈ 451,8 px; regla 300 px = 30 cm -> 45,2 -> 45
  assert.strictEqual(r.cm, 45);
  assert.ok(measureLength({ ref: [[0, 0], [10, 0]], fish: [[0, 0], [300, 0]], refCm: 30 }).error);
  assert.ok(measureLength({ ref: [[0, 0], [300, 0]], fish: [[0, 0], [300, 0]], refCm: 0 }).error);
  assert.ok(measureLength({ ref: [[0, 0], [300, 0]], fish: [[0, 0]], refCm: 30 }).error);
});

test('medir: buildMeasure guarda los puntos en proporción y el método', () => {
  const m = buildMeasure({ method: 'foto', cm: 45, refCm: 30, refLabel: 'Regla de 30 cm', ref: [[100, 500], [400, 500]], fish: [[80, 300], [530, 340]], width: 1000, height: 800 });
  assert.deepStrictEqual(m.ref, [[0.1, 0.625], [0.4, 0.625]]);
  assert.strictEqual(m.method, 'foto');
  assert.strictEqual(methodLabel(m), 'Medida con foto');
  const ar = buildMeasure({ method: 'ar', cm: 52.5, width: 1000, height: 800 });
  assert.strictEqual(ar.ref, null);
  assert.strictEqual(methodLabel(ar), 'Wincha RA');
});

test('wincha RA: lee la vuelta de la página (talla, no compatible o cancelado)', () => {
  assert.deepStrictEqual(parseWinchaReturn('kayakseguro://wincha?cm=48.3'), { cm: 48.5 });
  assert.deepStrictEqual(parseWinchaReturn('kayakseguro://wincha?unsupported=1'), { unsupported: true });
  assert.deepStrictEqual(parseWinchaReturn('kayakseguro://wincha?cancel=1'), {});
  assert.deepStrictEqual(parseWinchaReturn('kayakseguro://wincha?cm=9000'), {});
  assert.match(winchaUrl('en'), /wincha\.html\?lang=en&return=kayakseguro%3A%2F%2Fwincha$/);
});

test('captura medida: catchToRow lleva size_source y measure; sin columnas se quitan', () => {
  const row = catchToRow('t1', 'u1', { species: 'Corvina', sizeCm: 45, sizeSource: 'foto', measure: { method: 'foto', sizeCm: 45 }, photoPath: 'u1/1.jpg' });
  assert.strictEqual(row.size_source, 'foto');
  assert.strictEqual(row.photo_path, 'u1/1.jpg');
  const manual = catchToRow('t1', 'u1', { species: 'Corvina', sizeCm: 45, sizeSource: 'manual' });
  assert.strictEqual(manual.size_source, undefined);
  const bare = stripMeasureColumns(row);
  assert.strictEqual(bare.measure, undefined);
  assert.strictEqual(bare.species, 'Corvina');
  assert.ok(isMissingColumnError({ data: { code: 'PGRST204' } }));
  assert.ok(!isMissingColumnError({ data: { code: '23514' }, message: 'check' }));
  const c = rowToCatch({ id: 'c', species: 'Corvina', size_source: 'foto', photo_path: 'u1/1.jpg', measure: { method: 'ar' } });
  assert.strictEqual(c.sizeSource, 'foto');
  assert.strictEqual(c.measure.method, 'ar');
});

test('ranking: parseRanking numera y descarta filas sin talla; períodos del mes', () => {
  const list = parseRanking([
    { catch_id: 'a', user_name: 'Ana', size_cm: '62.5', species: 'Corvina', mine: false },
    { catch_id: 'b', user_name: '', size_cm: 50, mine: true },
    { catch_id: 'c', user_name: 'X', size_cm: null },
  ]);
  assert.deepStrictEqual(list.map((x) => [x.rank, x.userName, x.sizeCm, x.mine]), [
    [1, 'Ana', 62.5, false],
    [2, 'Kayakista', 50, true],
  ]);
  const p = rankingPeriods('2027-01-15');
  assert.deepStrictEqual(p[0], { id: 'month', label: 'Este mes', from: '2027-01-01', to: '2027-01-31' });
  assert.deepStrictEqual([p[1].from, p[1].to], ['2026-12-01', '2026-12-31']);
  assert.strictEqual(p[3].from, null);
});

test('bote en el mapa: distancia, dirección, velocidad en nudos y tiempo en el agua', () => {
  const { kayakerInfo, durationText } = require('../src/kayakerInfoLogic');
  const now = Date.parse('2026-12-23T12:00:00Z');
  const me = { lat: -33.0, lon: -71.6 };
  const k = { name: 'Pedro', lat: -33.0, lon: -71.59, t: '2026-12-23T11:59:40Z', status: 'active', speed: 1.5, heading: 90, accuracy: 8.4, departedAt: '2026-12-23T09:45:00Z' };
  const i = kayakerInfo(k, me, now);
  assert.match(i.distanceText, /^933 m$/);
  assert.match(i.bearingText, /^E \(90°\)$/);
  assert.strictEqual(i.speedText, '2,9 nudos (5,4 km/h)');
  assert.strictEqual(i.headingText, 'E (90°)');
  assert.strictEqual(i.accuracyText, '± 8 m');
  assert.strictEqual(i.updatedText, 'hace 20 s');
  assert.strictEqual(i.onWaterText, '2 h 15 min');
  assert.strictEqual(i.stale, false);
  const stopped = kayakerInfo({ ...k, speed: 0.1, t: '2026-12-23T11:50:00Z' }, me, now);
  assert.strictEqual(stopped.speedText, 'Detenido');
  assert.strictEqual(stopped.stale, true);
  const old = kayakerInfo({ name: 'X', lat: -33, lon: -71.5, status: 'emergency' }, null, now);
  assert.strictEqual(old.speedText, 'Sin dato');
  assert.strictEqual(old.statusText, 'EMERGENCIA');
  assert.strictEqual(durationText(125), '2 h 5 min');
  assert.strictEqual(kayakerInfo({ userId: 'z' }, me, now), null);
});

test('tu zona: caleta más cercana, distancia y antigüedad del GPS', () => {
  const { zoneSummary, nearestPlace, ageText } = require('../src/zoneLogic');
  const now = Date.parse('2026-12-25T12:00:00Z');
  const z = zoneSummary({ lat: -33.03, lon: -71.62, accuracy: 9.6, t: '2026-12-25T11:57:00Z' }, now);
  assert.ok(z.title.startsWith('En ') || z.title.startsWith('Cerca de '));
  assert.match(z.coords, /^-33,03000, -71,62000 · ± 10 m · hace 3 min$/);
  assert.strictEqual(z.stale, false);
  const n = nearestPlace(-18.48, -70.31);
  assert.strictEqual(n.place.id, 'arica');
  const far = zoneSummary({ lat: -25, lon: -100 }, now);
  assert.strictEqual(far.title, 'Tu zona');
  assert.strictEqual(far.place, null);
  assert.strictEqual(zoneSummary(null), null);
  assert.strictEqual(ageText('2026-12-25T09:00:00Z', now), 'hace 3 h');
});

test('pronóstico: tipo de cielo para el fondo de la tarjeta', () => {
  const { skyKind } = require('../src/conditionsLogic');
  assert.deepStrictEqual([0, 1, 3, 48, 63, 81, 75, 96, null].map(skyKind), ['clear', 'partly', 'cloudy', 'fog', 'rain', 'rain', 'snow', 'storm', null]);
});
