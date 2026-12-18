'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, waitFor } = require('./helpers');

const CENTER = { lat: -32.7790, lon: -71.5300 }; // bahía de Quintero
const NEAR = { lat: -32.7610, lon: -71.5300 }; // ~2 km al norte
const FAR = { lat: -32.5990, lon: -71.5300 }; // ~20 km al norte

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

async function kayaker(name, pos) {
  const u = await h.user(name);
  const r = await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 3600000), ...pos } });
  assert.equal(r.status, 200);
  return { ...u, trip: r.body.trip };
}

test('filtra kayakistas por radio (REST y kayakers:update por socket)', async () => {
  const a = await kayaker('Centro', CENTER);
  const b = await kayaker('Cerca', NEAR);
  const c = await kayaker('Lejos', FAR);

  const r = await h.api('GET', `/api/nearby?lat=${CENTER.lat}&lon=${CENTER.lon}&radiusKm=5`, { token: a.token });
  assert.equal(r.status, 200);
  const names = r.body.kayakers.map((k) => k.name);
  assert.deepEqual(names, ['Cerca'], 'excluye al propio usuario y al de 20 km');
  const k = r.body.kayakers[0];
  for (const f of ['userId', 'name', 'lat', 'lon', 't', 'status']) assert.ok(k[f] !== undefined, `falta ${f}`);
  assert.ok(k.distanceKm > 1.5 && k.distanceKm < 2.5);

  const wide = await h.api('GET', `/api/nearby?lat=${CENTER.lat}&lon=${CENTER.lon}&radiusKm=30`, { token: a.token });
  assert.deepEqual(wide.body.kayakers.map((x) => x.name).sort(), ['Cerca', 'Lejos']);

  // Sin lat/lon usa la última posición del usuario
  const own = await h.api('GET', '/api/nearby', { token: c.token });
  assert.deepEqual(own.body.kayakers.map((x) => x.name), []);

  // Socket: al conectar recibe la lista según su propia posición
  const sa = await h.connect(a.token);
  const first = await waitFor(() => sa.events.find((e) => e.ev === 'kayakers:update'));
  assert.deepEqual(first.payload.kayakers.map((x) => x.name), ['Cerca']);

  // Usuario nuevo sin posición ve a todos los activos
  const fresh = await h.user('Nuevo');
  const sf = await h.connect(fresh.token);
  const fl = await waitFor(() => sf.events.find((e) => e.ev === 'kayakers:update'));
  assert.deepEqual(fl.payload.kayakers.map((x) => x.name).sort(), ['Centro', 'Cerca', 'Lejos']);

  // El de 20 km se acerca: A recibe actualización que lo incluye
  sa.events.length = 0;
  h.clock.advance(5000);
  await h.api('POST', `/api/trips/${c.trip.id}/positions`, { token: c.token, body: { points: [{ lat: -32.7700, lon: -71.5300, t: h.clock.iso() }] } });
  const upd = await waitFor(() => sa.events.find((e) => e.ev === 'kayakers:update' && e.payload.kayakers.length === 2));
  assert.deepEqual(upd.payload.kayakers.map((x) => x.name).sort(), ['Cerca', 'Lejos']);
  void b;
});
