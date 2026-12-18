'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, waitFor } = require('./helpers');

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

test('validación al iniciar zarpe: eta obligatorio, futuro, máx 24 h y 409 si ya hay uno', async () => {
  const { token } = await h.user('Pedro');
  const missing = await h.api('POST', '/api/trips', { token, body: { lat: -32.78, lon: -71.53 } });
  assert.equal(missing.status, 400);
  assert.match(missing.body.error, /hora estimada de arribo/);

  const past = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(-60000), lat: -32.78, lon: -71.53 } });
  assert.equal(past.status, 400);
  assert.match(past.body.error, /futuro/);

  const tooFar = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(25 * 3600000) } });
  assert.equal(tooFar.status, 400);
  assert.match(tooFar.body.error, /24 horas/);

  const invalid = await h.api('POST', '/api/trips', { token, body: { eta: 'mañana' } });
  assert.equal(invalid.status, 400);

  const badCoords = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(3600000), lat: 200, lon: 0 } });
  assert.equal(badCoords.status, 400);

  const ok = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(2 * 3600000), lat: -32.78, lon: -71.53 } });
  assert.equal(ok.status, 200);
  const trip = ok.body.trip;
  assert.equal(trip.status, 'active');
  assert.equal(Date.parse(trip.alarmAt), Date.parse(trip.eta) - 20 * 60000);
  assert.ok(trip.reportKey);
  assert.match(trip.reportUrl, new RegExp(`/report/${trip.id}\\?k=${trip.reportKey}$`));
  assert.equal(trip.track.length, 1);
  assert.equal(trip.lastPosition.utm.zone, 19);

  const dup = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(3600000) } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.trip.id, trip.id);

  const active = await h.api('GET', '/api/trips/active', { token });
  assert.equal(active.body.trip.id, trip.id);

  const other = await h.user('Intruso');
  const foreign = await h.api('GET', `/api/trips/${trip.id}`, { token: other.token });
  assert.equal(foreign.status, 404);
});

test('lote de posiciones: dedupe por t, ordenado y lastPosition con UTM', async () => {
  const { token } = await h.user('Lote');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(3 * 3600000) } });
  assert.equal(trip.track.length, 0);
  assert.equal(trip.lastPosition, null);
  const t0 = h.clock.now();
  const pts = [
    { lat: -33.0470, lon: -71.6125, accuracy: 6, speed: 1.2, heading: 90, t: new Date(t0 - 30000).toISOString() },
    { lat: -33.0472, lon: -71.6127, accuracy: 5, speed: 1.1, heading: 95, t: new Date(t0 - 10000).toISOString() },
    { lat: -33.0471, lon: -71.6126, accuracy: 7, speed: 1.0, heading: 92, t: new Date(t0 - 20000).toISOString() },
    { lat: -33.0471, lon: -71.6126, accuracy: 7, t: new Date(t0 - 20000).toISOString() }, // duplicado
    { lat: 'x', lon: -71.6 }, // inválido
  ];
  const r = await h.api('POST', `/api/trips/${trip.id}/positions`, { token, body: { points: pts } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.accepted, 3);
  assert.equal(r.body.rejected, 1);
  // reenvío del mismo lote (cola offline) no duplica
  await h.api('POST', `/api/trips/${trip.id}/positions`, { token, body: { points: pts } });

  const full = await h.api('GET', `/api/trips/${trip.id}`, { token });
  const track = full.body.trip.track;
  assert.equal(track.length, 3);
  assert.deepEqual(track.map((p) => Date.parse(p.t)), [t0 - 30000, t0 - 20000, t0 - 10000]);
  const lp = full.body.trip.lastPosition;
  assert.equal(lp.lat, -33.0472);
  assert.equal(lp.lon, -71.6127);
  assert.equal(lp.utm.text, '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)');
  assert.equal(lp.utm.easting, 256027.96);
  assert.equal(lp.utm.northing, 6340445.72);
  assert.equal(lp.accuracy, 5);

  // punto más antiguo llegado tarde no cambia lastPosition
  await h.api('POST', `/api/trips/${trip.id}/positions`, { token, body: { points: [{ lat: -33.05, lon: -71.62, t: new Date(t0 - 60000).toISOString() }] } });
  const again = await h.api('GET', `/api/trips/${trip.id}`, { token });
  assert.equal(again.body.trip.track.length, 4);
  assert.equal(again.body.trip.lastPosition.lat, -33.0472);
});

test('posición por socket se agrega al track y responde ack', async () => {
  const { token } = await h.user('Socket');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(3600000), lat: -32.78, lon: -71.53 } });
  const s = await h.connect(token);
  h.clock.advance(3000);
  const ack = await s.timeout(2000).emitWithAck('position', { tripId: trip.id, lat: -32.781, lon: -71.531, accuracy: 4, speed: 0.8, heading: 10, t: h.clock.iso() });
  assert.equal(ack.ok, true);
  const full = await h.api('GET', `/api/trips/${trip.id}`, { token });
  assert.equal(full.body.trip.track.length, 2);
  assert.equal(full.body.trip.lastPosition.lat, -32.781);
  await waitFor(() => s.events.find((e) => e.ev === 'trip:update'));
});

test('confirm sin newEta -> returning; con newEta sigue returning con nueva eta (v2); arrive cierra', async () => {
  const { token } = await h.user('Confirma');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(3600000) } });
  const c1 = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token, body: {} });
  assert.equal(c1.body.trip.status, 'returning');
  assert.ok(c1.body.trip.confirmedAt);
  assert.equal(Date.parse(c1.body.trip.returnDeadline), Date.parse(trip.eta) + 30 * 60000);
  assert.equal(Date.parse(c1.body.trip.returnCheckAt), Date.parse(trip.eta) + 20 * 60000);
  const newEta = h.clock.iso(2 * 3600000);
  const c2 = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token, body: { newEta } });
  assert.equal(c2.body.trip.status, 'returning', 'v2: confirmar nunca vuelve a active');
  assert.equal(c2.body.trip.eta, newEta);
  assert.equal(Date.parse(c2.body.trip.returnDeadline), Date.parse(newEta) + 30 * 60000);
  const badEta = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token, body: { newEta: h.clock.iso(-1000) } });
  assert.equal(badEta.status, 400);
  const a = await h.api('POST', `/api/trips/${trip.id}/arrive`, { token });
  assert.equal(a.body.trip.status, 'arrived');
  assert.ok(a.body.trip.arrivedAt);
  const active = await h.api('GET', '/api/trips/active', { token });
  assert.equal(active.body.trip, null);
  const again = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token, body: {} });
  assert.equal(again.status, 409);
});
