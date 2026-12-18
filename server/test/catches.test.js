'use strict';
// v2: bitácora de pesca (privada) e historial de zarpes.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, waitFor, sleep } = require('./helpers');

const MIN = 60000;
const POS = { lat: -32.7790, lon: -71.5300 };
const NEAR = { lat: -32.7700, lon: -71.5300 };

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

test('capturas: crear, validar, listar, borrar, dueño y catchCount', async () => {
  const u = await h.user('Pescador');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 60 * MIN), ...POS } });
  const url = `/api/trips/${trip.id}/catches`;

  // Validación
  assert.equal((await h.api('POST', url, { token: u.token, body: { sizeCm: 40 } })).status, 400, 'species obligatorio');
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: '   ' } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'x'.repeat(61) } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', sizeCm: -1 } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', weightKg: 'mucho' } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', released: 'si' } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', note: 'n'.repeat(501) } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', lat: 100, lon: 0 } })).status, 400);
  assert.equal((await h.api('POST', url, { token: u.token, body: { species: 'Corvina', t: 'ayer' } })).status, 400);
  const bad = await h.api('POST', url, { token: u.token, body: { species: 'Corvina', sizeCm: -1 } });
  assert.match(bad.body.message, /negativo/);

  const c1 = await h.api('POST', url, { token: u.token, body: { species: 'Corvina', sizeCm: 52.5, weightKg: 1.8, released: false, note: 'En la roca grande', lat: -33.0472, lon: -71.6127, t: h.clock.iso(-10 * MIN) } });
  assert.equal(c1.status, 200);
  const c = c1.body.catch;
  for (const k of ['id', 'tripId', 'userId', 'species', 'sizeCm', 'weightKg', 'released', 'note', 'lat', 'lon', 't', 'utmText']) assert.ok(k in c, `falta ${k}`);
  assert.equal(c.tripId, trip.id);
  assert.equal(c.species, 'Corvina');
  assert.equal(c.utmText, '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)');
  // sin lat/lon usa la última posición del zarpe; sizeCm/weightKg 0 permitidos
  const c2 = await h.api('POST', url, { token: u.token, body: { species: 'Pejerrey', sizeCm: 0, released: true } });
  assert.equal(c2.status, 200);
  assert.equal(c2.body.catch.lat, POS.lat);
  assert.equal(c2.body.catch.released, true);
  assert.equal(c2.body.catch.weightKg, null);

  const list = await h.api('GET', url, { token: u.token });
  assert.deepEqual(list.body.catches.map((x) => x.species), ['Corvina', 'Pejerrey'], 'ordenadas por hora');
  const t = await h.api('GET', `/api/trips/${trip.id}`, { token: u.token });
  assert.equal(t.body.trip.catchCount, 2);

  // Otros usuarios no ven ni borran
  const other = await h.user('Curioso');
  assert.equal((await h.api('GET', url, { token: other.token })).status, 404);
  assert.equal((await h.api('POST', url, { token: other.token, body: { species: 'Jurel' } })).status, 404);
  assert.equal((await h.api('DELETE', `/api/catches/${c.id}`, { token: other.token })).status, 403);
  assert.deepEqual((await h.api('GET', '/api/catches', { token: other.token })).body.catches, []);
  assert.equal((await h.api('GET', url)).status, 401);

  // Todas las propias, más nuevas primero
  const all = await h.api('GET', '/api/catches?limit=10', { token: u.token });
  assert.deepEqual(all.body.catches.map((x) => x.species), ['Pejerrey', 'Corvina']);
  assert.equal((await h.api('GET', '/api/catches?limit=0', { token: u.token })).status, 400);

  // Borrar
  assert.deepEqual((await h.api('DELETE', `/api/catches/${c.id}`, { token: u.token })).body, { ok: true });
  assert.equal((await h.api('DELETE', `/api/catches/${c.id}`, { token: u.token })).status, 404);
  assert.equal((await h.api('GET', `/api/trips/${trip.id}`, { token: u.token })).body.trip.catchCount, 1);
});

test('las capturas no salen en kayakers:update, nearby, emergency:nearby, informe ni WhatsApp', async () => {
  const u = await h.user('Secreto');
  await h.api('PUT', '/api/me/contacts', { token: u.token, body: { contacts: [{ name: 'Mamá', phone: '912345678' }] } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 60 * MIN), ...POS } });
  await h.api('POST', `/api/trips/${trip.id}/catches`, { token: u.token, body: { species: 'Lenguado Secreto', note: 'Mi punto ZZZ', lat: -32.79, lon: -71.54 } });

  const v = await h.user('Vecino');
  await h.api('POST', '/api/trips', { token: v.token, body: { eta: h.clock.iso(3 * 60 * MIN), ...NEAR } });
  const sv = await h.connect(v.token);
  await waitFor(() => sv.events.find((e) => e.ev === 'kayakers:update'));
  const nb = await h.api('GET', `/api/nearby?lat=${NEAR.lat}&lon=${NEAR.lon}`, { token: v.token });
  assert.ok(nb.body.kayakers.some((k) => k.userId === u.user.id));

  await h.api('POST', `/api/trips/${trip.id}/sos`, { token: u.token, body: { kind: 'manual' } });
  await waitFor(() => sv.events.find((e) => e.ev === 'emergency:nearby'));
  await sleep(100);

  const leak = (x) => /Lenguado Secreto|Mi punto ZZZ/i.test(JSON.stringify(x));
  for (const e of sv.events) assert.ok(!leak(e.payload), `filtrado en evento ${e.ev}`);
  const nearbyEv = sv.events.find((e) => e.ev === 'emergency:nearby');
  assert.ok(!/catch/i.test(JSON.stringify(nearbyEv.payload)), 'ni siquiera el conteo de capturas');
  for (const e of sv.events.filter((x) => x.ev === 'kayakers:update')) assert.ok(!/catch/i.test(JSON.stringify(e.payload)));
  assert.ok(!leak(nb.body) && !/catch/i.test(JSON.stringify(nb.body)));
  const html = await (await fetch(`${h.base}/report/${trip.id}?k=${trip.reportKey}`)).text();
  assert.ok(!/Lenguado Secreto|Mi punto ZZZ|captura/i.test(html), 'el informe no muestra capturas');
  const gpx = await (await fetch(`${h.base}/report/${trip.id}.gpx?k=${trip.reportKey}`)).text();
  assert.ok(!/Lenguado Secreto/.test(gpx));
  const out = (await h.api('GET', '/dev/outbox')).body.messages.filter((m) => m.tripId === trip.id);
  assert.ok(out.length >= 2);
  for (const m of out) assert.ok(!/Lenguado Secreto|Mi punto ZZZ/.test(m.text));
});

test('historial de zarpes propios: más nuevos primero con distancia, duración y capturas', async () => {
  const u = await h.user('Historia');
  const t1 = (await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 60 * MIN), lat: -33.0, lon: -71.6 } })).body.trip;
  h.clock.advance(30 * MIN);
  await h.api('POST', `/api/trips/${t1.id}/positions`, { token: u.token, body: { points: [{ lat: -33.009, lon: -71.6, t: h.clock.iso() }] } });
  await h.api('POST', `/api/trips/${t1.id}/catches`, { token: u.token, body: { species: 'Cabrilla' } });
  await h.api('POST', `/api/trips/${t1.id}/arrive`, { token: u.token });
  h.clock.advance(60 * MIN);
  const t2 = (await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 60 * MIN) } })).body.trip;
  h.clock.advance(15 * MIN);

  const r = await h.api('GET', '/api/trips?limit=20', { token: u.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.trips.map((t) => t.id), [t2.id, t1.id]);
  const [a, b] = r.body.trips;
  assert.deepEqual(Object.keys(b).sort(), ['arrivedAt', 'catchCount', 'departedAt', 'distanceKm', 'durationMin', 'emergencyReason', 'id', 'status'].sort());
  assert.equal(b.status, 'arrived');
  assert.equal(b.durationMin, 30);
  assert.ok(b.distanceKm > 0.9 && b.distanceKm < 1.1, `distancia ${b.distanceKm}`);
  assert.equal(b.catchCount, 1);
  assert.equal(b.emergencyReason, null);
  assert.equal(a.status, 'active');
  assert.equal(a.arrivedAt, null);
  assert.equal(a.durationMin, 15);
  assert.equal((await h.api('GET', '/api/trips?limit=1', { token: u.token })).body.trips.length, 1);
  assert.equal((await h.api('GET', '/api/trips?limit=abc', { token: u.token })).status, 400);
  const other = await h.user('Otro');
  assert.deepEqual((await h.api('GET', '/api/trips', { token: other.token })).body.trips, []);
});
