// Pruebas de la capa Supabase (lógica pura): `node --test test/`
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/supabaseLogic.js');
const { formatUTM } = require('../src/lib/utm.js');

test('readConfig: vacío => no configurado; URL + clave => configurado', () => {
  assert.strictEqual(S.readConfig({ supabaseUrl: '', supabaseAnonKey: '' }).configured, false);
  assert.strictEqual(S.readConfig({}).configured, false);
  assert.strictEqual(S.readConfig({ supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: 'corta' }).configured, false);
  const c = S.readConfig({ supabaseUrl: ' https://abc.supabase.co/ ', supabaseAnonKey: 'sb_publishable_0123456789abcdefghij' });
  assert.deepStrictEqual(c, { url: 'https://abc.supabase.co', anonKey: 'sb_publishable_0123456789abcdefghij', configured: true });
});

test('toApiError: PTnnn => status HTTP y mensaje en español del servidor', () => {
  const e = S.toApiError({ code: 'PT409', message: 'Ya tienes un zarpe activo. Marca tu llegada a tierra antes de iniciar otro.' }, 409);
  assert.ok(e instanceof S.ApiError);
  assert.strictEqual(e.status, 409);
  assert.match(e.message, /Ya tienes un zarpe activo/);
  assert.strictEqual(S.toApiError({ code: 'PT404', message: 'Zarpe no encontrado.' }, 404).status, 404);
  assert.strictEqual(S.toApiError({ code: 'PT400', message: 'x' }, 400).status, 400);
});

test('toApiError: sin red => status 0 (reintentar); sesión vencida => 401; sin migración => 404', () => {
  for (const m of ['TypeError: Network request failed', 'AbortError: Aborted', 'FetchError: fetch failed']) {
    const e = S.toApiError({ message: m, code: '' }, 0);
    assert.strictEqual(e.status, 0);
    assert.match(e.message, /No se pudo conectar con Supabase/);
  }
  assert.strictEqual(S.toApiError({ code: 'PGRST301', message: 'JWT expired' }, 401).status, 401);
  assert.strictEqual(S.toApiError({ code: '', message: 'x' }, 401).status, 401);
  assert.match(S.toApiError({ code: 'PGRST202', message: 'Could not find the function' }, 404).message, /actualización de la base de datos/);
  assert.strictEqual(S.toApiError({ code: '42501', message: 'permission denied' }, 403).status, 403);
  assert.strictEqual(S.toApiError({ code: 'XX000', message: 'boom' }, 500).status, 500);
});

test('authError: mensajes de Supabase Auth en español', () => {
  assert.strictEqual(S.authError({ code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 }).message, 'Correo o contraseña incorrectos.');
  assert.strictEqual(S.authError({ message: 'Invalid login credentials', status: 400 }).message, 'Correo o contraseña incorrectos.');
  assert.match(S.authError({ code: 'user_already_exists', message: 'User already registered', status: 422 }).message, /Ya existe una cuenta/);
  assert.match(S.authError({ message: 'Email not confirmed', status: 400 }).message, /no está confirmado/);
  assert.match(S.authError({ message: 'Password should be at least 6 characters.', status: 422 }).message, /6 caracteres/);
  assert.strictEqual(S.authError({ message: 'Network request failed' }).status, 0);
});

test('report URL: relativa se completa con la URL del proyecto', () => {
  assert.strictEqual(S.absolutizeUrl('/functions/v1/report?trip=1&k=2', 'https://abc.supabase.co/'), 'https://abc.supabase.co/functions/v1/report?trip=1&k=2');
  assert.strictEqual(S.absolutizeUrl('https://x.cl/r?trip=1', 'https://abc.supabase.co'), 'https://x.cl/r?trip=1');
  assert.strictEqual(S.reportUrlFor('https://abc.supabase.co', 't-1', 'k&1'), 'https://abc.supabase.co/functions/v1/report?trip=t-1&k=k%261');
  assert.strictEqual(S.fixTrip({ id: 'a', reportKey: 'k', reportUrl: '/functions/v1/report?trip=a&k=k' }, 'https://abc.supabase.co').reportUrl, 'https://abc.supabase.co/functions/v1/report?trip=a&k=k');
  assert.strictEqual(S.fixTrip(null, 'x'), null);
});

test('rowToTrip: fila de Realtime => trip con el formato de CONTRACT.md', () => {
  const row = {
    id: 'trp1', user_id: 'u1', user_name: 'Ana', status: 'returning', departed_at: '2026-12-18T15:00:00.123456+00:00',
    eta: '2026-12-18T17:00:00+00:00', alarm_at: '2026-12-18T16:40:00+00:00', alarm_triggered_at: null, confirmed_at: '2026-12-18T16:41:00+00:00',
    return_deadline: '2026-12-18T17:30:00+00:00', return_check_at: '2026-12-18T17:20:00+00:00', arrival_check_at: null, arrived_at: null,
    emergency_at: null, emergency_reason: null, sos: null, safe_at: null, start_lat: -33.0472, start_lon: -71.6127, start_t: '2026-12-18T15:00:00+00:00',
    last_lat: -33.05, last_lon: -71.62, last_t: '2026-12-18T16:50:00+00:00', last_accuracy: 6, last_speed: null, last_heading: null,
    last_seen_at: '2026-12-18T16:50:00+00:00', weather_at_departure: { risk: 'ok' }, report_key: 'abc', emergency_notified_at: null, nearby_notified: [],
  };
  const t = S.rowToTrip(row, { baseUrl: 'https://abc.supabase.co' });
  assert.strictEqual(t.departedAt, '2026-12-18T15:00:00.123Z');
  assert.strictEqual(t.returnDeadline, '2026-12-18T17:30:00.000Z');
  assert.strictEqual(t.lastPosition.utmText, formatUTM(-33.05, -71.62));
  assert.strictEqual(t.lastPosition.utm.text, formatUTM(-33.05, -71.62));
  assert.strictEqual(t.startPosition.utm.zone, 19);
  assert.strictEqual(t.reportUrl, 'https://abc.supabase.co/functions/v1/report?trip=trp1&k=abc');
  assert.deepStrictEqual(t.weatherAtDeparture, { risk: 'ok' });
  assert.strictEqual('nearby_notified' in t || 'nearbyNotified' in t, false, 'no expone campos internos');
  assert.strictEqual(S.rowToTrip({ ...row, last_lat: null, last_lon: null }, {}).lastPosition, null);
});

test('catchToRow: valida como el servidor (acepta "52,5") y rowToCatch vuelve al formato de la app', () => {
  const row = S.catchToRow('trp1', 'u1', { species: ' corvina ', sizeCm: '52,5', weightKg: '', released: true, note: '  ', lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00Z' });
  assert.deepStrictEqual(row, { trip_id: 'trp1', user_id: 'u1', species: 'corvina', size_cm: 52.5, weight_kg: null, released: true, note: null, lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00.000Z' });
  assert.throws(() => S.catchToRow('t', 'u', { species: '' }), /Indica la especie/);
  assert.throws(() => S.catchToRow('t', 'u', { species: 'x', sizeCm: 'abc' }), /debe ser un número/);
  assert.throws(() => S.catchToRow('t', 'u', { species: 'x', sizeCm: -1 }), /no puede ser negativo/);
  assert.throws(() => S.catchToRow('t', 'u', { species: 'x', weightKg: 2000 }), /máximo 1000/);
  assert.throws(() => S.catchToRow('t', 'u', { species: 'x', released: 'si' }), /true o false/);
  const c = S.rowToCatch({ id: 'c1', trip_id: 'trp1', user_id: 'u1', species: 'corvina', size_cm: 52.5, weight_kg: null, released: true, note: null, lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00+00:00', utm_text: 'x', created_at: '2026-12-18T16:00:01+00:00' });
  assert.deepStrictEqual(c, { id: 'c1', tripId: 'trp1', userId: 'u1', species: 'corvina', sizeCm: 52.5, weightKg: null, released: true, note: null, lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00.000Z', utmText: 'x', createdAt: '2026-12-18T16:00:01.000Z', sizeSource: 'manual', photoPath: null, measure: null, rankingHidden: false });
});

test('mapKayaker: sólo datos públicos, con id opaco para el mapa', () => {
  const k = S.mapKayaker({ marker_id: 'abc123', name: 'Beto', lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00+00:00', status: 'active', distance_km: 0.8 });
  assert.deepStrictEqual(k, { userId: 'abc123', name: 'Beto', lat: -33.05, lon: -71.62, t: '2026-12-18T16:00:00.000Z', status: 'active', distanceKm: 0.8, speed: null, heading: null, accuracy: null, departedAt: null });
});

test('alertToEvent: avisos de la tabla alerts => eventos de antes (Socket.io)', () => {
  const base = 'https://abc.supabase.co';
  const alarm = S.alertToEvent({ kind: 'trip_alarm', payload: { trip: { id: 't1', reportKey: 'k', reportUrl: '/functions/v1/report?trip=t1&k=k' }, minutesLeft: 20, kind: 'confirm' } }, base);
  assert.deepStrictEqual({ type: alarm.type, minutesLeft: alarm.minutesLeft, kind: alarm.kind, url: alarm.trip.reportUrl }, { type: 'trip:alarm', minutesLeft: 20, kind: 'confirm', url: `${base}/functions/v1/report?trip=t1&k=k` });
  assert.strictEqual(S.alertToEvent({ kind: 'arrival_check', payload: { trip: { id: 't1' }, minutesLeft: 10 } }, base).kind, 'arrival_check');
  const near = S.alertToEvent({ kind: 'emergency_nearby', payload: { tripId: 't2', userName: 'Ana', reason: 'sos', reportUrl: '/functions/v1/report?trip=t2&k=z', distanceKm: 0.7 } }, base);
  assert.strictEqual(near.type, 'emergency:nearby');
  assert.strictEqual(near.payload.reportUrl, `${base}/functions/v1/report?trip=t2&k=z`);
  assert.strictEqual(near.payload.distanceKm, 0.7);
  assert.deepStrictEqual(S.alertToEvent({ kind: 'emergency_resolved', payload: { tripId: 't2', reason: 'safe' } }, base), { type: 'emergency:resolved', payload: { tripId: 't2', reason: 'safe' } });
  assert.strictEqual(S.alertToEvent({ kind: 'otro', payload: {} }, base), null);
});

test('isAlertFresh: avisos de más de 6 h no se muestran', () => {
  const now = Date.parse('2026-12-18T20:00:00Z');
  assert.strictEqual(S.isAlertFresh({ created_at: '2026-12-18T19:00:00Z' }, now), true);
  assert.strictEqual(S.isAlertFresh({ created_at: '2026-12-18T13:00:00Z' }, now), false);
  assert.strictEqual(S.isAlertFresh({}, now), false);
});

test('weatherLogic (respaldo directo a Open-Meteo) = lógica del servidor', async () => {
  const prevTz = process.env.TZ;
  process.env.TZ = 'America/Santiago'; // la app usa la hora del teléfono; el servidor la de Chile
  try {
    const W = require('../src/weatherLogic.js');
    const serverW = require('../../server/src/weather.js');
    const cfg = { weatherMode: 'live', weatherWindCautionKn: 12, weatherWindDangerKn: 18, weatherGustDangerKn: 25, weatherWaveCautionM: 1.5, weatherWaveDangerM: 2.5, weatherCacheMinutes: 15 };
    const now = () => Date.parse('2026-12-18T15:00:00Z');
    const fetchImpl = serverW.mockFetchFactory(now);
    const a = await W.createWeather({ config: cfg, now, fetchImpl }).get({ lat: -33.03, lon: -71.63, until: '2026-12-18T22:00:00Z' });
    const b = await serverW.createWeather({ config: cfg, now, fetchImpl }).get({ lat: -33.03, lon: -71.63, until: '2026-12-18T22:00:00Z' });
    assert.deepStrictEqual(a, b);
    await assert.rejects(W.createWeather({ config: cfg, now, fetchImpl: async () => { throw new Error('sin red'); } }).get({ lat: -33, lon: -71 }), (e) => e.status === 502 && /No se pudo obtener el pronóstico/.test(e.message));
    await assert.rejects(W.createWeather({ config: cfg, now, fetchImpl }).get({ lat: 'x', lon: -71 }), (e) => e.status === 400);
  } finally {
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
  }
});
