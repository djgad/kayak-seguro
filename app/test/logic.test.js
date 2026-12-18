// Pruebas de la lógica pura: `node --test test/`
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/logic.js');
const { formatUTM } = require('../src/lib/utm.js');

test('resolvePickedTime: hora futura de hoy se mantiene', () => {
  const now = new Date(2026, 11, 18, 10, 0);
  const eta = L.resolvePickedTime(new Date(2000, 0, 1, 13, 30), now);
  assert.strictEqual(eta.getDate(), 18);
  assert.strictEqual(eta.getHours(), 13);
  assert.strictEqual(eta.getMinutes(), 30);
});

test('resolvePickedTime: hora anterior a ahora pasa al día siguiente', () => {
  const now = new Date(2026, 11, 18, 22, 0);
  const eta = L.resolvePickedTime(new Date(2000, 0, 1, 1, 15), now);
  assert.strictEqual(eta.getDate(), 19);
  assert.strictEqual(eta.getHours(), 1);
});

test('validateEta: rechaza menos de 30 min y más de 24 h', () => {
  const now = new Date(2026, 11, 18, 10, 0);
  assert.strictEqual(L.validateEta(new Date(2026, 11, 18, 10, 20), now).ok, false);
  assert.strictEqual(L.validateEta(new Date(2026, 11, 18, 10, 30), now).ok, true);
  assert.strictEqual(L.validateEta(new Date(2026, 11, 19, 10, 1), now).ok, false);
  assert.match(L.validateEta(new Date(2026, 11, 18, 10, 5), now).error, /30 minutos/);
});

test('defaultEta: ahora + 3 h redondeado a 5 min', () => {
  const d = L.defaultEta(new Date(2026, 11, 18, 10, 2, 30));
  assert.strictEqual(d.getHours(), 13);
  assert.strictEqual(d.getMinutes(), 5);
});

test('formatCountdown', () => {
  assert.deepStrictEqual(L.formatCountdown(3 * 3600e3 + 61e3), { text: '03:01:01', overdue: false });
  assert.deepStrictEqual(L.formatCountdown(-125e3), { text: '+00:02:05', overdue: true });
});

test('countdownTone y shouldShowAlarm', () => {
  const eta = new Date(2026, 11, 18, 12, 0);
  const trip = { status: 'active', eta: eta.toISOString() };
  assert.strictEqual(L.countdownTone(trip, new Date(2026, 11, 18, 11, 30)), 'normal');
  assert.strictEqual(L.countdownTone(trip, new Date(2026, 11, 18, 11, 45)), 'alarm');
  assert.strictEqual(L.countdownTone(trip, new Date(2026, 11, 18, 12, 1)), 'overdue');
  assert.strictEqual(L.countdownTone({ ...trip, status: 'returning' }, new Date(2026, 11, 18, 11, 50)), 'returning');
  assert.strictEqual(L.shouldShowAlarm(trip, new Date(2026, 11, 18, 11, 30)), false);
  assert.strictEqual(L.shouldShowAlarm(trip, new Date(2026, 11, 18, 11, 41)), true);
  assert.strictEqual(L.shouldShowAlarm({ ...trip, status: 'returning' }, new Date(2026, 11, 18, 11, 50)), false);
  assert.strictEqual(L.shouldShowAlarm({ ...trip, status: 'alarm' }, new Date(2026, 11, 18, 9, 0)), true);
});

test('normalizePhone: formatos chilenos e internacionales', () => {
  assert.deepStrictEqual(L.normalizePhone('9 1234 5678'), { ok: true, phone: '+56912345678' });
  assert.deepStrictEqual(L.normalizePhone('+56 9 1234-5678'), { ok: true, phone: '+56912345678' });
  assert.deepStrictEqual(L.normalizePhone('56912345678'), { ok: true, phone: '+56912345678' });
  assert.deepStrictEqual(L.normalizePhone('+54 9 11 2345 6789'), { ok: true, phone: '+5491123456789' });
  assert.strictEqual(L.normalizePhone('123').ok, false);
  assert.strictEqual(L.normalizePhone('').ok, false);
  assert.strictEqual(L.formatPhone('+56912345678'), '+56 9 1234 5678');
});

test('whatsappUrl y mensaje', () => {
  const msg = L.buildWhatsAppMessage({
    name: 'Juan',
    utm: formatUTM(-33.0472, -71.6127),
    lat: -33.0472,
    lon: -71.6127,
    reportUrl: 'http://192.168.1.100:4000/report/abc?k=xyz',
  });
  assert.match(msg, /Juan/);
  assert.match(msg, /19H/);
  assert.match(msg, /-33\.047200, -71\.612700/);
  assert.match(msg, /report\/abc/);
  const url = L.whatsappUrl('+56912345678', msg);
  assert.ok(url.startsWith('https://wa.me/56912345678?text='));
  assert.ok(!url.includes(' '));
});

test('utilidades varias', () => {
  assert.deepStrictEqual(L.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.strictEqual(L.formatDistance(850), '850 m');
  assert.strictEqual(L.formatDistance(2345), '2.3 km');
  assert.strictEqual(L.joinUrl('http://a:4000/', '/api/me'), 'http://a:4000/api/me');
  assert.strictEqual(L.normalizeServerUrl(' 192.168.1.5:4000/ '), 'http://192.168.1.5:4000');
  const p = L.locationToPoint({ coords: { latitude: -33, longitude: -71, accuracy: 5, speed: -1, heading: null }, timestamp: 0 });
  assert.deepStrictEqual(p, { lat: -33, lon: -71, accuracy: 5, speed: null, heading: null, t: '1970-01-01T00:00:00.000Z' });
});
