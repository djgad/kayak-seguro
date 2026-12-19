// Pruebas v0.7: SMS automático de emergencia (texto GSM ≤ 3 partes, posición, destinatarios, no repetir)
// y correo opcional de los contactos.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/smsLogic.js');
const C = require('../src/contactLogic.js');

const NOW = new Date(2026, 11, 18, 14, 12); // hora local
const POS = { lat: -33.0472, lon: -71.6127, t: new Date(2026, 11, 18, 14, 5).toISOString() };

test('toGsm: quita tildes que no existen en GSM, conserva ñ/é/ü y descarta emojis', () => {
  assert.strictEqual(S.toGsm('🆘 activó SOS — señal “ok” en Valparaíso'), ' activo SOS - señal "ok" en Valparaiso');
  assert.strictEqual(S.toGsm('Ñuñoa, José, Müller, Ángela'), 'Ñuñoa, José, Müller, Angela');
  assert.ok(S.isGsm(S.toGsm('ÁÉÍÓÚ áéíóú ¿¡ 😀')));
});

test('smsSegments: GSM 160/153, extensión cuenta doble, UCS-2 70/67', () => {
  assert.deepStrictEqual(S.smsSegments('a'.repeat(160)), { encoding: 'gsm', units: 160, segments: 1 });
  assert.deepStrictEqual(S.smsSegments('a'.repeat(161)), { encoding: 'gsm', units: 161, segments: 2 });
  assert.strictEqual(S.smsSegments('€'.repeat(80)).units, 160);
  assert.deepStrictEqual(S.smsSegments('á'.repeat(71)), { encoding: 'ucs2', units: 71, segments: 2 });
  assert.strictEqual(S.smsSegments('a'.repeat(459)).segments, 3);
});

test('normalizePosition / pickPosition', () => {
  assert.deepStrictEqual(S.normalizePosition({ coords: { latitude: -33, longitude: -71.5 }, timestamp: 0 }), { lat: -33, lon: -71.5, t: new Date(0) });
  assert.strictEqual(S.normalizePosition({ lat: 95, lon: 0 }), null);
  assert.strictEqual(S.normalizePosition({ lat: 0, lon: 0 }), null);
  assert.strictEqual(S.normalizePosition(null), null);
  assert.strictEqual(S.normalizePosition({ lat: '-33.1', lon: '-71.2' }).lat, -33.1);
  const trip = { lastPosition: { lat: -33.1, lon: -71.7, t: POS.t }, startPosition: { lat: -33.2, lon: -71.8 }, sos: { lat: -33.3, lon: -71.9 } };
  assert.strictEqual(S.pickPosition(POS, trip).lat, -33.0472, 'GPS actual primero');
  assert.strictEqual(S.pickPosition(null, trip).lat, -33.1, 'luego la última del zarpe');
  assert.strictEqual(S.pickPosition(null, { ...trip, lastPosition: null }).lat, -33.3, 'luego la del SOS');
  assert.strictEqual(S.pickPosition(null, { startPosition: trip.startPosition }).lat, -33.2, 'luego el zarpe');
  assert.strictEqual(S.pickPosition(null, {}), null);
});

test('buildEmergencySms: SOS con nombre, UTM, lat/lon, Google Maps y hora; GSM y ≤ 3 partes', () => {
  const t = S.buildEmergencySms({ name: 'Ana Rojas', reason: 'sos', position: POS, note: 'se me dio vuelta 🚣', now: NOW });
  assert.strictEqual(
    t,
    [
      'ALERTA KAYAK SEGURO: Ana Rojas activo SOS y necesita ayuda en el mar. Mensaje: "se me dio vuelta".',
      'Posicion 14:05: UTM 19H 256028 E 6340446 N (WGS84/UTM 19S)',
      'Lat -33.04720 Lon -71.61270',
      'https://maps.google.com/?q=-33.047200,-71.612700',
      'Hora: 14:12 del 18-12',
      'Si no responde, llama a la Armada 137.',
    ].join('\n'),
  );
  assert.ok(S.isGsm(t));
  assert.ok(S.smsSegments(t).segments <= 2);
});

test('buildEmergencySms: motivos, sin posición y prueba', () => {
  const eta = new Date(2026, 11, 18, 13, 30);
  assert.match(S.buildEmergencySms({ name: 'Ana', reason: 'no_confirmo', position: POS, eta, now: NOW }), /^ALERTA KAYAK SEGURO: Ana no confirmo su regreso del mar \(debia llegar a las 13:30\)\.\n/);
  assert.match(S.buildEmergencySms({ name: 'Ana', reason: 'no_llego', position: POS, eta, now: NOW }), /^ALERTA KAYAK SEGURO: Ana no ha llegado a tierra \(debia llegar a las 13:30\)\.\n/);
  assert.match(S.buildEmergencySms({ name: 'Ana', reason: 'vuelco', position: POS, now: NOW }), /posible vuelco de Ana\. No respondio a la alerta del teléfono\./);
  const none = S.buildEmergencySms({ name: '', reason: 'sos', position: null, now: NOW });
  assert.match(none, /Kayakista activo SOS[\s\S]*\nSin posicion GPS registrada\.\nHora: 14:12 del 18-12\n/);
  const test1 = S.buildEmergencySms({ name: 'Ana', reason: 'test', now: NOW });
  assert.match(test1, /^PRUEBA KAYAK SEGURO: mensaje de prueba de Ana\. No es una emergencia\.\n/);
  assert.match(test1, /Si recibes esto, el SMS automatico funciona\.$/);
});

test('buildEmergencySms: nombre y nota larguísimos se acortan a ≤ 3 partes', () => {
  const t = S.buildEmergencySms({ name: 'Á'.repeat(300), reason: 'sos', position: POS, note: 'ñ€'.repeat(300), now: NOW });
  assert.ok(S.isGsm(t));
  assert.ok(S.smsSegments(t).segments <= S.MAX_SEGMENTS, `partes: ${S.smsSegments(t).segments}`);
  assert.ok(t.includes('https://maps.google.com/?q=-33.047200,-71.612700'), 'el link de mapa se mantiene');
});

test('smsRecipients: teléfonos válidos y sin repetir', () => {
  const r = S.smsRecipients([
    { name: 'María', phone: '+56912345678' },
    { name: 'Dup', phone: '+56 9 1234 5678' },
    { name: 'Mal', phone: '912345678' },
    { name: '', phone: '+56987654321' },
    null,
  ]);
  assert.deepStrictEqual(r, [
    { name: 'María', phone: '+56912345678' },
    { name: '+56987654321', phone: '+56987654321' },
  ]);
  assert.deepStrictEqual(S.smsRecipients(undefined), []);
});

test('reasonFor: motivo explícito o el del zarpe', () => {
  assert.strictEqual(S.reasonFor('vuelco', {}), 'vuelco');
  assert.strictEqual(S.reasonFor('manual', {}), 'sos');
  assert.strictEqual(S.reasonFor(undefined, { emergencyReason: 'no_llego' }), 'no_llego');
  assert.strictEqual(S.reasonFor(undefined, null), 'no_confirmo');
  assert.strictEqual(S.reasonFor('raro', {}), 'no_confirmo');
});

test('smsDedupDecision: mismo zarpe + motivo una vez; otra emergencia u otro SOS sí; reintento a los que fallaron', () => {
  const t0 = Date.parse('2026-12-18T17:00:00Z');
  const base = { tripId: 'T', reason: 'sos', nowMs: t0 };
  assert.deepStrictEqual(S.smsDedupDecision({}, base), { send: true, key: 'T|sos', exclude: [] });
  // SOS local (sin emergencyAt) y luego llega el zarpe en emergencia => no repite, adopta la hora
  let log = { 'T|sos': { at: t0, emergencyAt: null, ok: true, sentTo: ['+1'], tries: 1 } };
  assert.deepStrictEqual(S.smsDedupDecision(log, { ...base, emergencyAt: 'E1', nowMs: t0 + 5000 }), { send: false, key: 'T|sos', exclude: [], adopt: 'E1' });
  log['T|sos'].emergencyAt = 'E1';
  assert.strictEqual(S.smsDedupDecision(log, { ...base, emergencyAt: 'E1', nowMs: t0 + 60000 }).send, false, 'sondeo cada 15 s: no repite');
  assert.strictEqual(S.smsDedupDecision(log, { ...base, emergencyAt: 'E2' }).send, true, 'otra emergencia del mismo motivo');
  assert.strictEqual(S.smsDedupDecision(log, { ...base, newEvent: true }).send, true, 'otro SOS después de "estoy a salvo"');
  // doble toque de SOS sin conexión: no repite antes de 30 min
  const quick = { 'T|sos': { at: t0, emergencyAt: null, ok: true, sentTo: [], tries: 1 } };
  assert.strictEqual(S.smsDedupDecision(quick, { ...base, newEvent: true, nowMs: t0 + 20000 }).send, false);
  assert.strictEqual(S.smsDedupDecision(quick, { ...base, newEvent: true, nowMs: t0 + 31 * 60000 }).send, true);
  // fallas: reintenta después de 2 min sólo a los que faltan, máximo 3 intentos
  const fail = { 'T|no_confirmo': { at: t0, emergencyAt: 'E', ok: false, sentTo: ['+56911111111'], tries: 1 } };
  const q = { tripId: 'T', reason: 'no_confirmo', emergencyAt: 'E' };
  assert.strictEqual(S.smsDedupDecision(fail, { ...q, nowMs: t0 + 60000 }).send, false, 'todavía no');
  assert.deepStrictEqual(S.smsDedupDecision(fail, { ...q, nowMs: t0 + S.RETRY_AFTER_MS }), { send: true, key: 'T|no_confirmo', exclude: ['+56911111111'], retry: true });
  fail['T|no_confirmo'].tries = 3;
  assert.strictEqual(S.smsDedupDecision(fail, { ...q, nowMs: t0 + 10 * 60000 }).send, false, 'máximo 3 intentos');
});

test('pruneSmsLog: guarda los 30 más recientes', () => {
  const log = {};
  for (let i = 0; i < 40; i++) log[`T${i}|sos`] = { at: i };
  const p = S.pruneSmsLog(log);
  assert.strictEqual(Object.keys(p).length, 30);
  assert.ok(p['T39|sos'] && !p['T0|sos']);
});

test('contactos: correo opcional, normalizado y compatible con Supabase sin la columna email', () => {
  assert.deepStrictEqual(C.normalizeEmail('  Maria.Rojas@Gmail.COM '), { ok: true, email: 'maria.rojas@gmail.com' });
  assert.deepStrictEqual(C.normalizeEmail(''), { ok: true, email: null });
  assert.strictEqual(C.normalizeEmail('maria@').ok, false);
  assert.strictEqual(C.normalizeEmail('a b@c.cl').ok, false);
  assert.deepStrictEqual(C.toContactPayload([{ name: 'A', phone: '+56911111111', email: ' A@X.CL' }, { name: 'B', phone: '+56922222222', email: '' }]), [
    { name: 'A', phone: '+56911111111', email: 'a@x.cl' },
    { name: 'B', phone: '+56922222222' },
  ]);
  // servidor sin columna email: se conserva el que se acaba de guardar / el del teléfono
  const local = [{ name: 'A', phone: '+56911111111', email: 'a@x.cl' }, { name: 'B', phone: '+56922222222' }];
  assert.deepStrictEqual(C.mergeContactEmails([{ name: 'A', phone: '+56911111111' }, { name: 'B', phone: '+56922222222' }], local), local);
  // servidor con correo: manda el del servidor
  assert.deepStrictEqual(C.mergeContactEmails([{ name: 'A', phone: '+56911111111', email: 'nuevo@x.cl' }], local), [{ name: 'A', phone: '+56911111111', email: 'nuevo@x.cl' }]);
  assert.deepStrictEqual(C.mergeContactEmails([{ name: 'C', phone: '+56933333333', email: null }], local), [{ name: 'C', phone: '+56933333333' }]);
  assert.deepStrictEqual(C.mergeContactEmails(null, local), []);
});
