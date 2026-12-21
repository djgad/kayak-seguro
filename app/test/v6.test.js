// Pruebas v0.6: mapa de pique (zonas anónimas), mareas y luna, puntos de pesca y link de seguimiento.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/piqueLogic.js');
const TM = require('../src/tideMoonLogic.js');
const S = require('../src/spotsLogic.js');
const T = require('../src/tutorialLogic.js');
const AD = require('../src/adminLogic.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} ≉ ${b} (±${tol})`);

// ---------- Mapa de pique ----------
test('cellBounds: centro ± 0,0025°', () => {
  assert.deepStrictEqual(P.cellBounds(-33.0225, -71.6375), [
    [-33.025, -71.64],
    [-33.02, -71.635],
  ]);
  assert.deepStrictEqual(P.cellBounds('-33.0025', '-71.5025'), [
    [-33.005, -71.505],
    [-33, -71.5],
  ]);
  assert.strictEqual(P.cellBounds(null, 1), null);
});

test('clampBounds: normaliza y recorta a 2° alrededor del centro', () => {
  const q = P.clampBounds({ south: -33.1, west: -71.7, north: -32.9, east: -71.5 });
  assert.deepStrictEqual(q, { minLat: -33.1, minLon: -71.7, maxLat: -32.9, maxLon: -71.5, clamped: false });
  const big = P.clampBounds({ south: -36, west: -74, north: -30, east: -70 });
  assert.ok(big.clamped);
  assert.ok(big.maxLat - big.minLat <= 2 && big.maxLon - big.minLon <= 2);
  near((big.maxLat + big.minLat) / 2, -33, 1e-3);
  near((big.maxLon + big.minLon) / 2, -72, 1e-3);
  // invertido
  const inv = P.clampBounds({ south: -32.9, west: -71.5, north: -33.1, east: -71.7 });
  assert.strictEqual(inv.minLat, -33.1);
  assert.strictEqual(inv.minLon, -71.7);
  assert.strictEqual(P.clampBounds({ south: 'x' }), null);
  assert.strictEqual(P.clampBounds(null), null);
  assert.strictEqual(P.boundsKey(q, 7), '-33.10,-71.70,-32.90,-71.50|7');
});

test('bestHourText y bestHourFromHours', () => {
  assert.strictEqual(P.bestHourText(19), '19:00–20:00');
  assert.strictEqual(P.bestHourText(0), '00:00–01:00');
  assert.strictEqual(P.bestHourText(23), '23:00–00:00');
  assert.strictEqual(P.bestHourText(null), '—');
  assert.strictEqual(P.bestHourText(24), '—');
  const h = new Array(24).fill(0);
  h[6] = 3;
  h[19] = 3;
  h[20] = 1;
  assert.strictEqual(P.bestHourFromHours(h), 6); // empate: la más temprana
  assert.strictEqual(P.bestHourFromHours(new Array(24).fill(0)), null);
});

function hoursWith(map) {
  const h = new Array(24).fill(0);
  Object.entries(map).forEach(([k, v]) => {
    h[Number(k)] = v;
  });
  return h;
}

const ROWS = [
  { cell_lat: -33.0225, cell_lon: -71.6375, species: 'jurel', catches: '6', fishers: 3, hours: hoursWith({ 7: 2, 19: 4 }), best_hour: 19, last_at: '2026-12-17T22:10:00Z' },
  { cell_lat: -33.0225, cell_lon: -71.6375, species: 'corvina', catches: 2, fishers: 2, hours: hoursWith({ 20: 2 }), best_hour: 20, last_at: '2026-12-18T00:30:00Z' },
  { cell_lat: -33.0175, cell_lon: -71.6325, species: 'Blanquillo', catches: 3, fishers: 1, hours: hoursWith({ 10: 3 }), best_hour: 10, last_at: '2026-12-10T15:00:00Z' },
  { cell_lat: null, cell_lon: 1, species: 'x', catches: 9 },
  { cell_lat: -33, cell_lon: -71, species: 'jurel', catches: 0 },
];

test('parseZoneRows: normaliza filas (números, horas, especie y color)', () => {
  const z = P.parseZoneRows(ROWS);
  assert.strictEqual(z.length, 3);
  assert.strictEqual(z[0].key, 'jurel');
  assert.strictEqual(z[0].label, 'Jurel');
  assert.strictEqual(z[0].catches, 6);
  assert.strictEqual(z[0].hours.length, 24);
  assert.strictEqual(z[0].bestHour, 19);
  assert.strictEqual(z[2].key, 'otra');
  assert.strictEqual(z[2].label, 'Blanquillo');
  assert.strictEqual(z[0].cell, z[1].cell);
  assert.deepStrictEqual(P.parseZoneRows(null), []);
});

test('combineZonesByCell: "Todas" suma por celda y colorea por la especie dominante', () => {
  const all = P.combineZonesByCell(P.parseZoneRows(ROWS));
  assert.strictEqual(all.length, 2);
  const c = all[0];
  assert.strictEqual(c.catches, 8);
  assert.strictEqual(c.key, 'jurel');
  assert.strictEqual(c.label, 'Jurel y 1 más');
  assert.strictEqual(c.fishers, 3); // "al menos"
  assert.strictEqual(c.hours[20], 2);
  assert.strictEqual(c.hours[19], 4);
  assert.strictEqual(c.bestHour, 19);
  assert.strictEqual(c.lastAt, '2026-12-18T00:30:00Z');
  assert.deepStrictEqual(c.breakdown.map((b) => [b.key, b.catches]), [['jurel', 6], ['corvina', 2]]);
  assert.ok(c.combined);
});

test('franjas horarias y filtro por franja', () => {
  assert.strictEqual(P.HOUR_BANDS.length, 8);
  assert.strictEqual(P.HOUR_BANDS[0].label, '00–03');
  assert.strictEqual(P.HOUR_BANDS[7].label, '21–24');
  const zones = P.parseZoneRows(ROWS);
  assert.strictEqual(P.bandCatches(zones[0], 6), 4); // 18–21: 19 h
  assert.strictEqual(P.bandCatches(zones[0], 2), 2); // 06–09: 7 h
  assert.strictEqual(P.filterZonesByBand(zones, 3).length, 1); // 09–12: sólo el blanquillo
  assert.strictEqual(P.filterZonesByBand(zones, null).length, 3);
  assert.strictEqual(P.filterZonesByBand(zones, 0).length, 0);
});

test('visibleZones y speciesChips', () => {
  const zones = P.parseZoneRows(ROWS);
  const todas = P.visibleZones(zones, {});
  assert.strictEqual(todas.length, 2);
  const corv = P.visibleZones(zones, { species: 'corvina' });
  assert.strictEqual(corv.length, 1);
  assert.strictEqual(corv[0].shownCatches, 2);
  const nightJurel = P.visibleZones(zones, { species: 'jurel', band: 6 });
  assert.strictEqual(nightJurel[0].shownCatches, 4);
  assert.deepStrictEqual(P.speciesChips(zones).map((c) => [c.key, c.count]), [['corvina', 2], ['jurel', 6], ['otra', 3]]);
});

test('intensidad (log), opacidad y leyenda pocas → muchas', () => {
  assert.strictEqual(P.intensity(0, 10), 0);
  assert.strictEqual(P.intensity(10, 10), 1);
  assert.strictEqual(P.intensity(1, 1), 1);
  near(P.intensity(Math.sqrt(10), 10), 0.5, 1e-9);
  assert.ok(P.intensity(2, 100) < P.intensity(20, 100));
  assert.strictEqual(P.fillOpacity(0), 0.22);
  assert.strictEqual(P.fillOpacity(1), 0.78);
  const leg = P.legendSteps(27, 4);
  assert.strictEqual(leg.length, 4);
  assert.strictEqual(leg[0].catches, 1);
  assert.strictEqual(leg[3].catches, 27);
  assert.ok(leg[0].opacity < leg[3].opacity);
});

test('zonesToRects: rectángulo de la celda, color y selección', () => {
  const v = P.visibleZones(P.parseZoneRows(ROWS), {});
  const r = P.zonesToRects(v, v[1].id);
  assert.deepStrictEqual([r[0].s, r[0].w, r[0].n, r[0].e], [-33.025, -71.64, -33.02, -71.635]);
  // v0.8.3: mapa de calor por cantidad: la zona con más capturas es roja, las demás van hacia amarillo/azul
  assert.strictEqual(r[0].color, '#D62828');
  assert.notStrictEqual(r[1].color, '#D62828');
  assert.strictEqual(r[1].sel, true);
  assert.strictEqual(P.heatColor(0), '#2B6CB0');
  assert.strictEqual(P.heatColor(0.5), '#F2C200');
  assert.strictEqual(P.heatColor(1), '#D62828');
});

test('histogramBars: 24 barras escaladas y franja marcada', () => {
  const h = hoursWith({ 19: 4, 7: 2 });
  const bars = P.histogramBars(h, 240, 60, { gap: 2, band: 6 });
  assert.strictEqual(bars.length, 24);
  assert.strictEqual(bars[19].height, 60);
  assert.strictEqual(bars[19].y, 0);
  assert.strictEqual(bars[7].height, 30);
  assert.strictEqual(bars[0].height, 0);
  assert.strictEqual(bars[0].x, 1);
  assert.strictEqual(bars[0].width, 8);
  assert.strictEqual(bars[19].inBand, true);
  assert.strictEqual(bars[7].inBand, false);
  assert.ok(P.histogramBars(null, 240, 60).every((b) => b.height === 0));
});

test('isNotLiveError: función/tabla/columna sin instalar', () => {
  assert.ok(P.isNotLiveError({ status: 404, message: 'x' }));
  assert.ok(P.isNotLiveError({ status: 400, data: { code: 'PGRST202' } }));
  assert.ok(P.isNotLiveError({ status: 400, data: { code: '42703', message: 'column profiles.share_catches does not exist' } }));
  assert.ok(P.isNotLiveError({ message: 'Could not find the function public.catch_zones' }));
  assert.ok(!P.isNotLiveError({ status: 0, message: 'No se pudo conectar' }));
  assert.ok(!P.isNotLiveError({ status: 401, message: 'Tu sesión expiró.' }));
  assert.ok(!P.isNotLiveError(null));
});

test('zoneDateText', () => {
  const now = new Date(2026, 11, 18, 12, 0);
  assert.strictEqual(P.zoneDateText(new Date(2026, 11, 18, 9, 5).toISOString(), now), 'hoy 09:05');
  assert.strictEqual(P.zoneDateText(new Date(2026, 11, 17, 21, 0).toISOString(), now), 'ayer 21:00');
  assert.strictEqual(P.zoneDateText(new Date(2026, 11, 8, 7, 0).toISOString(), now), '08-12-2026 (hace 10 días)');
  assert.strictEqual(P.zoneDateText(null, now), '—');
});

// ---------- Mareas ----------
// Marea semidiurna sintética: M2 (12,42 h), amplitud 0,6 m, desde 2026-12-18 00:00 UTC
const T0 = Date.UTC(2026, 11, 18, 0, 0);
const PERIOD_H = 12.42;
function synthetic(hours = 72, phaseH = 2) {
  const time = [];
  const h = [];
  for (let i = 0; i < hours; i++) {
    time.push((T0 + i * 3600000) / 1000);
    h.push(Math.round(0.6 * Math.cos((2 * Math.PI * (i - phaseH)) / PERIOD_H) * 1000) / 1000);
  }
  return { utc_offset_seconds: -10800, hourly: { time, sea_level_height_msl: h } };
}

test('tideUrl y caché por zona', () => {
  const u = TM.tideUrl(-33.0249, -71.6301);
  assert.ok(u.startsWith('https://marine-api.open-meteo.com/v1/marine?latitude=-33.0249&longitude=-71.6301'));
  assert.ok(u.includes('hourly=sea_level_height_msl'));
  assert.ok(u.includes('timezone=America%2FSantiago'));
  assert.ok(u.includes('forecast_days=3'));
  assert.strictEqual(TM.tideCacheKey(-33.0249, -71.6301), '-33.00,-71.65');
  assert.strictEqual(TM.tideCacheKey(-33.01, -71.64), TM.tideCacheKey(-33.02, -71.63));
  const now = Date.now();
  assert.ok(TM.isTideCacheFresh({ at: now - 5 * 3600000 }, now));
  assert.ok(!TM.isTideCacheFresh({ at: now - 7 * 3600000 }, now));
  assert.ok(!TM.isTideCacheFresh(null, now));
});

test('parseTideSeries: unixtime, hora local con offset y serie nula', () => {
  const s = TM.parseTideSeries(synthetic(10));
  assert.strictEqual(s.length, 10);
  assert.strictEqual(s[0].t, T0);
  const local = TM.parseTideSeries({ utc_offset_seconds: -10800, hourly: { time: ['2026-12-18T00:00', '2026-12-18T01:00', '2026-12-18T02:00'], sea_level_height_msl: [0.1, 0.2, 0.1] } });
  assert.strictEqual(local[0].t, Date.UTC(2026, 11, 18, 3, 0));
  assert.strictEqual(TM.parseTideSeries({ hourly: { time: [1, 2, 3], sea_level_height_msl: [null, null, null] } }), null);
  assert.strictEqual(TM.parseTideSeries({ error: true }), null);
  assert.strictEqual(TM.parseTideSeries(null), null);
});

test('parabolicVertex y extremos de marea afinados al minuto', () => {
  const v = TM.parabolicVertex(1, 2, 1);
  assert.deepStrictEqual(v, { offset: 0, value: 2 });
  const v2 = TM.parabolicVertex(0, 1, 0.5); // vértice corrido hacia el lado de y2
  assert.ok(v2.offset > 0 && v2.value > 1);
  const ext = TM.findTideExtrema(TM.parseTideSeries(synthetic(72, 2)));
  const highs = ext.filter((e) => e.type === 'high');
  const lows = ext.filter((e) => e.type === 'low');
  assert.ok(highs.length >= 5 && lows.length >= 5);
  // Pleamares reales: 2 h + k·12,42 h
  highs.forEach((e, k) => {
    const expected = T0 + (2 + k * PERIOD_H) * 3600000;
    near(e.t, expected, 6 * 60000, `pleamar ${k}`);
    near(e.h, 0.6, 0.02);
    assert.strictEqual(e.t % 60000, 0);
  });
  lows.forEach((e, k) => near(e.t, T0 + (2 + PERIOD_H / 2 + k * PERIOD_H) * 3600000, 6 * 60000, `bajamar ${k}`));
  // alternan
  for (let i = 1; i < ext.length; i++) assert.notStrictEqual(ext[i].type, ext[i - 1].type);
});

test('findTideExtrema: meseta cuenta una vez', () => {
  const s = [0, 1, 2, 2, 1, 0, -1, -1, 0].map((h, i) => ({ t: T0 + i * 3600000, h }));
  const ext = TM.findTideExtrema(s);
  assert.deepStrictEqual(ext.map((e) => e.type), ['high', 'low']);
  assert.strictEqual(ext[0].t, T0 + 2.5 * 3600000);
  assert.strictEqual(ext[1].t, T0 + 6.5 * 3600000);
});

test('tideSummary: próxima pleamar/bajamar, altura y tendencia', () => {
  const series = TM.parseTideSeries(synthetic(72, 2));
  const now = T0 + 3 * 3600000; // después de la primera pleamar: baja
  const sum = TM.tideSummary(series, now);
  assert.strictEqual(sum.trend, 'baja');
  near(sum.nextLow.t, T0 + (2 + PERIOD_H / 2) * 3600000, 6 * 60000);
  near(sum.nextHigh.t, T0 + (2 + PERIOD_H) * 3600000, 6 * 60000);
  assert.ok(sum.height < 0.6 && sum.height > 0);
  assert.strictEqual(TM.tideHeightAt(series, T0 - 1), null);
  assert.strictEqual(TM.tideSummary(null, now), null);
  assert.strictEqual(TM.tideHeightText(0.456), '+0,46 m');
  assert.strictEqual(TM.tideHeightText(-0.3), '-0,30 m');
  assert.strictEqual(TM.tideHeightText(null), '—');
});

test('tideCurve: 48 h, marcas y escala', () => {
  const series = TM.parseTideSeries(synthetic(72, 2));
  const c = TM.tideCurve(series, { from: T0, hours: 48, width: 480, height: 100, pad: 10 });
  assert.ok(c.path.startsWith('M0 '));
  assert.ok(c.marks.length >= 7);
  assert.strictEqual(c.x(T0), 0);
  assert.strictEqual(c.x(T0 + 24 * 3600000), 240);
  assert.ok(c.y(0.6) <= 11 && c.y(-0.6) >= 89);
  assert.strictEqual(c.ticks[0].t, T0);
  assert.strictEqual(TM.tideCurve(null, { width: 100, height: 100 }), null);
});

// ---------- Luna ----------
test('fase de la luna en fechas conocidas', () => {
  const nueva = TM.moonInfo(new Date(Date.UTC(2024, 0, 11, 12)));
  assert.strictEqual(nueva.name, 'Luna nueva');
  assert.ok(nueva.illuminationPct <= 3, `iluminación ${nueva.illuminationPct}`);
  const llena = TM.moonInfo(new Date(Date.UTC(2024, 0, 25, 18)));
  assert.strictEqual(llena.name, 'Luna llena');
  assert.ok(llena.illuminationPct >= 97);
  // Cuarto creciente 2024-01-18 03:53 UTC, cuarto menguante 2024-02-02 23:18 UTC
  assert.strictEqual(TM.moonInfo(new Date(Date.UTC(2024, 0, 18, 4))).name, 'Cuarto creciente');
  assert.strictEqual(TM.moonInfo(new Date(Date.UTC(2024, 1, 2, 23))).name, 'Cuarto menguante');
  // Época de referencia
  near(TM.moonAgeDays(TM.KNOWN_NEW_MOON_MS), 0, 1e-9);
  near(TM.moonAgeDays(TM.KNOWN_NEW_MOON_MS - 1000), TM.SYNODIC_DAYS, 1e-4);
});

test('días a la próxima luna llena / nueva', () => {
  const m = TM.moonInfo(new Date(Date.UTC(2024, 0, 11, 12)));
  near(m.daysToFull, 14.3, 1.2);
  assert.ok(m.daysToNew > 28 || m.daysToNew < 1);
  const w = TM.moonInfo(new Date(Date.UTC(2024, 0, 20, 12)));
  assert.ok(w.waxing);
  near(w.daysToFull, 5.2, 1);
  assert.strictEqual(TM.daysText(0.3), 'hoy');
  assert.strictEqual(TM.daysText(1.2), 'mañana');
  assert.strictEqual(TM.daysText(6.6), 'en 7 días');
  assert.strictEqual(TM.MOON_PHASES.length, 8);
});

test('moonPath: vacío en luna nueva, círculo en llena, lado iluminado según hemisferio', () => {
  assert.strictEqual(TM.moonPath(0, 50, 50, 40), '');
  assert.ok(TM.moonPath(0.5, 50, 50, 40).includes('A40 40 0 1 1'));
  // Creciente (0,15): en el sur se ilumina a la izquierda (arco exterior sweep 0), en el norte a la derecha (sweep 1)
  assert.ok(TM.moonPath(0.15, 50, 50, 40, { south: true }).startsWith('M50 10 A40 40 0 0 0 50 90'));
  assert.ok(TM.moonPath(0.15, 50, 50, 40, { south: false }).startsWith('M50 10 A40 40 0 0 1 50 90'));
  // Cuarto: terminador recto (rx ≈ 0)
  assert.ok(TM.moonPath(0.25, 50, 50, 40).includes('A0 40'));
});

// ---------- Puntos de pesca ----------
test('validateSpot', () => {
  assert.deepStrictEqual(S.validateSpot({ name: '  Roca   norte ', note: '' }), { ok: true, value: { name: 'Roca norte', note: null } });
  assert.strictEqual(S.validateSpot({ name: '' }).ok, false);
  assert.strictEqual(S.validateSpot({ name: 'x'.repeat(61) }).ok, false);
  assert.strictEqual(S.validateSpot({ name: 'a', note: 'n'.repeat(301) }).ok, false);
  assert.strictEqual(S.validateSpot({ name: 'a', note: 'n'.repeat(300) }).ok, true);
});

test('spotToRow / rowToSpot / cola', () => {
  assert.deepStrictEqual(S.spotToRow({ name: 'A', note: '', lat: -33.12345678, lon: -71.1 }), { name: 'A', note: null, lat: -33.123457, lon: -71.1 });
  const sp = S.rowToSpot({ id: 'u1', name: 'A', lat: '-33.1', lon: -71.6, note: null, created_at: '2026-12-18T10:00:00Z' });
  assert.deepStrictEqual(sp, { id: 'u1', name: 'A', note: '', lat: -33.1, lon: -71.6, createdAt: '2026-12-18T10:00:00Z' });
  assert.strictEqual(S.rowToSpot({ id: 1, lat: 'x', lon: 1 }), null);
  const q = [{ localId: 'local-1', data: { name: 'B', note: null, lat: -33, lon: -71 }, at: Date.UTC(2026, 11, 18) }];
  const merged = S.mergeSpots([sp], q);
  assert.deepStrictEqual(merged.map((m) => [m.id, !!m.pending]), [['local-1', true], ['u1', false]]);
});

test('distancia y rumbo, orden y estrellas', () => {
  const me = { lat: -33.0, lon: -71.6 };
  const north = { id: 'n', name: 'Norte', lat: -32.99, lon: -71.6 };
  const east = { id: 'e', name: 'Este', lat: -33.0, lon: -71.5 };
  const i = S.spotDistanceInfo(north, me);
  near(i.distanceM, 1112, 5);
  near(i.bearingDeg, 0, 0.5);
  assert.strictEqual(i.text, '1,1 km · 0° N');
  const j = S.spotDistanceInfo(east, me);
  assert.strictEqual(j.cardinal, 'E');
  assert.strictEqual(S.spotDistanceInfo({ lat: -33, lon: -71.6 }, me).text, 'Estás aquí');
  assert.strictEqual(S.spotDistanceInfo(north, null), null);
  assert.deepStrictEqual(S.sortSpots([east, north], me).map((s) => s.id), ['n', 'e']);
  assert.deepStrictEqual(S.spotsToStars([north, { id: 2, lat: null }]), [{ id: 'n', lat: -32.99, lon: -71.6, name: 'Norte', note: '', pending: false }]);
  assert.match(S.defaultSpotName(new Date(2026, 11, 18, 7, 5)), /^Punto 18-12 07:05$/);
});

// ---------- Compartir seguimiento ----------
test('buildTrackingMessage', () => {
  const eta = new Date(2026, 11, 18, 18, 30);
  const msg = S.buildTrackingMessage({ reportUrl: 'https://x.supabase.co/functions/v1/report?t=1&k=abc', eta: eta.toISOString(), status: 'active' });
  assert.strictEqual(
    msg,
    'Estoy en el mar con Kayak Seguro. Mira mi posición y ruta aquí: https://x.supabase.co/functions/v1/report?t=1&k=abc (se actualiza al recargar). Hora estimada de arribo 18:30.',
  );
  const ret = S.buildTrackingMessage({ reportUrl: 'u', eta: eta.toISOString(), status: 'returning', returnDeadline: new Date(2026, 11, 18, 19, 15).toISOString() });
  assert.ok(ret.endsWith('Hora estimada de arribo 19:15.'));
  assert.strictEqual(S.buildTrackingMessage({ eta: eta.toISOString() }), null);
  assert.strictEqual(S.buildTrackingMessage(null), null);
});

// ---------- Tutorial y menú ----------
test('tutorial y menú incluyen las funciones v0.6', () => {
  const ids = T.TUTORIAL_STEPS.map((s) => s.id);
  for (const id of ['pique', 'mareas', 'puntos', 'seguimiento']) assert.ok(ids.includes(id), id);
  assert.strictEqual(ids[ids.length - 1], 'fin');
  const seg = T.TUTORIAL_STEPS.find((s) => s.id === 'seguimiento');
  assert.strictEqual(T.resolveStepTarget(seg, ['dash.zarpe']), 'dash.zarpe');
  assert.strictEqual(T.resolveStepTarget(seg, ['trip.shareTrack', 'dash.zarpe']), 'trip.shareTrack');
  const items = AD.drawerItems({});
  for (const id of ['pique', 'puntos', 'mareas']) assert.ok(items.some((i) => i.id === id), id);
  assert.strictEqual(items.find((i) => i.id === 'pique').section, 'Pesca');
});
