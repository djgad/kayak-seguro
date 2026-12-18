'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, waitFor, sleep } = require('./helpers');

const MIN = 60000;
const CENTER = { lat: -32.7790, lon: -71.5300 };
const NEAR = { lat: -32.7700, lon: -71.5300 }; // ~1 km
const FAR = { lat: -32.5990, lon: -71.5300 }; // ~20 km

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

async function outbox() {
  const r = await h.api('GET', '/dev/outbox');
  assert.equal(r.status, 200);
  return r.body.messages;
}

test('flujo completo del vigilante con reloj falso', async () => {
  const t0 = h.clock.now();
  // Kayakista que no confirmará
  const k = await h.user('Juan Desaparecido');
  await h.api('PUT', '/api/me/contacts', { token: k.token, body: { contacts: [{ name: 'Mamá', phone: '912345678' }, { name: 'Socio', phone: '+56987654321' }] } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: k.token, body: { eta: new Date(t0 + 60 * MIN).toISOString(), lat: CENTER.lat, lon: CENTER.lon } });
  h.clock.advance(5 * MIN);
  await h.api('POST', `/api/trips/${trip.id}/positions`, { token: k.token, body: { points: [{ lat: -32.7800, lon: -71.5310, accuracy: 8, t: h.clock.iso() }] } });

  // Kayakista que confirmará
  const r = await h.user('Rosa Confirma');
  await h.api('PUT', '/api/me/contacts', { token: r.token, body: { contacts: [{ name: 'Pareja', phone: '911111111' }] } });
  const { body: { trip: rTrip } } = await h.api('POST', '/api/trips', { token: r.token, body: { eta: new Date(t0 + 60 * MIN).toISOString(), lat: -32.70, lon: -71.60 } });

  // Kayakistas cerca (1 km) y lejos (20 km) conectados
  const n = await h.user('Nora Cerca');
  await h.api('POST', '/api/trips', { token: n.token, body: { eta: new Date(t0 + 4 * 60 * MIN).toISOString(), ...NEAR } });
  const f = await h.user('Felipe Lejos');
  await h.api('POST', '/api/trips', { token: f.token, body: { eta: new Date(t0 + 4 * 60 * MIN).toISOString(), ...FAR } });
  const sk = await h.connect(k.token);
  const sr = await h.connect(r.token);
  const sn = await h.connect(n.token);
  const sf = await h.connect(f.token);

  // Antes de eta-20: nada
  h.clock.set(t0 + 39 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'active');

  // eta-20: alarma
  h.clock.set(t0 + 40 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'alarm');
  assert.equal(h.ctx.store.getTrip(rTrip.id).status, 'alarm');
  const alarm = await waitFor(() => sk.events.find((e) => e.ev === 'trip:alarm'));
  assert.equal(alarm.payload.minutesLeft, 20);
  assert.equal(alarm.payload.trip.id, trip.id);
  assert.equal(alarm.payload.trip.status, 'alarm');
  await waitFor(() => sr.events.find((e) => e.ev === 'trip:alarm'));

  // Rosa confirma "estoy bien, voy de regreso"
  const conf = await h.api('POST', `/api/trips/${rTrip.id}/confirm`, { token: r.token, body: {} });
  assert.equal(conf.body.trip.status, 'returning');

  // Hora de arribo: Juan escala a emergencia, Rosa no
  h.clock.set(t0 + 60 * MIN);
  await h.ctx.watchdog.tick();
  const kt = h.ctx.store.getTrip(trip.id);
  assert.equal(kt.status, 'emergency');
  assert.equal(kt.emergencyReason, 'no_confirmo');
  assert.ok(kt.emergencyAt);
  assert.equal(h.ctx.store.getTrip(rTrip.id).status, 'returning');

  let msgs = await outbox();
  const emerg = msgs.filter((m) => m.type === 'emergency' && m.tripId === trip.id);
  assert.equal(emerg.length, 2, 'un WhatsApp por contacto');
  assert.deepEqual(emerg.map((m) => m.to).sort(), ['+56912345678', '+56987654321']);
  const reportUrl = h.ctx.trips.reportUrl(kt);
  for (const m of emerg) {
    assert.equal(m.status, 'simulado');
    assert.ok(m.text.includes(kt.lastPosition.utm.text), 'incluye UTM');
    assert.ok(m.text.includes('19H'), 'incluye zona UTM');
    assert.ok(m.text.includes(reportUrl), 'incluye link al informe');
    assert.ok(m.text.includes('Juan Desaparecido'));
    assert.ok(m.text.includes('lat -32.78000, lon -71.53100'));
    assert.ok(m.text.includes('137'));
  }
  assert.equal(msgs.filter((m) => m.tripId === rTrip.id).length, 0, 'Rosa confirmó: sin mensajes');

  // Aviso a cercanos: Nora (1 km) sí, Felipe (20 km) no
  const near = await waitFor(() => sn.events.find((e) => e.ev === 'emergency:nearby'));
  assert.equal(near.payload.userName, 'Juan Desaparecido');
  assert.equal(near.payload.reason, 'no_confirmo');
  assert.equal(near.payload.reportUrl, reportUrl);
  assert.equal(near.payload.eta, kt.eta);
  assert.equal(near.payload.lastPosition.lat, -32.78);
  assert.equal(near.payload.lastPosition.utm.text, kt.lastPosition.utm.text);
  await sleep(150);
  assert.equal(sf.events.filter((e) => e.ev === 'emergency:nearby').length, 0, 'el de 20 km no recibe aviso');
  assert.equal(sk.events.filter((e) => e.ev === 'emergency:nearby').length, 0, 'el propio no recibe aviso de cercanos');
  const nearbyOut = msgs.filter((m) => m.type === 'nearby' && m.tripId === trip.id);
  assert.deepEqual(nearbyOut.map((m) => m.toName), ['Nora Cerca']);

  // Idempotente: más pasadas no reenvían
  h.clock.advance(5 * MIN);
  await h.ctx.watchdog.tick();
  await h.ctx.watchdog.tick();
  msgs = await outbox();
  assert.equal(msgs.filter((m) => m.type === 'emergency' && m.tripId === trip.id).length, 2);

  // Confirmar en emergencia no está permitido (debe marcar llegada)
  const confE = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: k.token, body: {} });
  assert.equal(confE.status, 409);

  // Llega a tierra: aviso de "llegó bien" a cada contacto, una sola vez
  const arr = await h.api('POST', `/api/trips/${trip.id}/arrive`, { token: k.token });
  assert.equal(arr.body.trip.status, 'arrived');
  await h.api('POST', `/api/trips/${trip.id}/arrive`, { token: k.token });
  msgs = await outbox();
  const follow = msgs.filter((m) => m.type === 'followup' && m.tripId === trip.id);
  assert.equal(follow.length, 2);
  assert.match(follow[0].text, /llegada a tierra/);
  await waitFor(() => sn.events.find((e) => e.ev === 'emergency:resolved'));

  // Rosa llega: sin seguimiento porque nunca hubo emergencia
  await h.api('POST', `/api/trips/${rTrip.id}/arrive`, { token: r.token });
  msgs = await outbox();
  assert.equal(msgs.filter((m) => m.tripId === rTrip.id).length, 0);
});

test('v2: confirmar con newEta queda en returning con plazo newEta + 30 y escala como no_llego', async () => {
  const t0 = h.clock.now();
  const u = await h.user('Ciclo');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: new Date(t0 + 30 * MIN).toISOString() } });
  h.clock.set(t0 + 10 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'alarm');
  const newEta = new Date(t0 + 90 * MIN).toISOString();
  const c = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: u.token, body: { newEta } });
  assert.equal(c.body.trip.status, 'returning');
  assert.equal(c.body.trip.eta, newEta);
  assert.equal(Date.parse(c.body.trip.returnDeadline), t0 + 120 * MIN);
  h.clock.set(t0 + 100 * MIN); // pasó la nueva eta pero no el plazo
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'returning');
  h.clock.set(t0 + 120 * MIN);
  await h.ctx.watchdog.tick();
  const st = h.ctx.store.getTrip(trip.id);
  assert.equal(st.status, 'emergency');
  assert.equal(st.emergencyReason, 'no_llego');
  // sin contactos: no hay WhatsApp, pero queda en emergencia
  const msgs = (await outbox()).filter((m) => m.type === 'emergency' && m.tripId === trip.id);
  assert.equal(msgs.length, 0);
});

test('el WhatsApp de emergencia nunca se repite aunque el servidor se reinicie', async () => {
  const t0 = h.clock.now();
  const u = await h.user('Reinicio');
  await h.api('PUT', '/api/me/contacts', { token: u.token, body: { contacts: [{ name: 'Tío', phone: '922222222' }] } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: new Date(t0 + 5 * MIN).toISOString() } });
  h.clock.set(t0 + 6 * MIN);
  await Promise.all([h.ctx.watchdog.tick(), h.ctx.watchdog.tick()]);
  await h.ctx.watchdog.tick();
  // simula estado "alarm" con emergencia ya registrada (p.ej. datos recargados)
  const stored = h.ctx.store.getTrip(trip.id);
  stored.status = 'alarm';
  await h.ctx.watchdog.tick();
  const msgs = (await outbox()).filter((m) => m.type === 'emergency' && m.tripId === trip.id);
  assert.equal(msgs.length, 1);
});
