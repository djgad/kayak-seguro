'use strict';
// v2: "confirmó que volvía y no llega" (returnDeadline / arrival_check / emergencia no_llego).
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

const outbox = async () => (await h.api('GET', '/dev/outbox')).body.messages;

test('returning -> aviso arrival_check una vez -> emergencia no_llego con un WhatsApp por contacto', async () => {
  const t0 = h.clock.now();
  const k = await h.user('Luis Vuelve');
  await h.api('PUT', '/api/me/contacts', { token: k.token, body: { contacts: [{ name: 'Esposa', phone: '912345678' }, { name: 'Hermano', phone: '987654321' }] } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: k.token, body: { eta: new Date(t0 + 60 * MIN).toISOString(), ...CENTER } });
  const n = await h.user('Nina Cerca');
  await h.api('POST', '/api/trips', { token: n.token, body: { eta: new Date(t0 + 6 * 60 * MIN).toISOString(), ...NEAR } });
  const f = await h.user('Fede Lejos');
  await h.api('POST', '/api/trips', { token: f.token, body: { eta: new Date(t0 + 6 * 60 * MIN).toISOString(), ...FAR } });
  const sk = await h.connect(k.token);
  const sn = await h.connect(n.token);
  const sf = await h.connect(f.token);

  // Alarma normal y confirma a los 45 min ("voy de regreso")
  h.clock.set(t0 + 40 * MIN);
  await h.ctx.watchdog.tick();
  const a1 = await waitFor(() => sk.events.find((e) => e.ev === 'trip:alarm'));
  assert.equal(a1.payload.kind, 'confirm');
  h.clock.set(t0 + 45 * MIN);
  const c = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: k.token, body: {} });
  assert.equal(c.status, 200);
  assert.equal(c.body.trip.status, 'returning');
  assert.equal(Date.parse(c.body.trip.returnDeadline), t0 + 90 * MIN, 'eta + 30');
  assert.equal(Date.parse(c.body.trip.returnCheckAt), t0 + 80 * MIN, 'plazo - 10');

  // Hora de arribo (eta): sigue en returning, sin mensajes
  h.clock.set(t0 + 60 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'returning');
  h.clock.set(t0 + 79 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(sk.events.filter((e) => e.ev === 'trip:alarm').length, 1);

  // returnCheckAt: "¿Ya llegaste a tierra?" una sola vez
  h.clock.set(t0 + 80 * MIN);
  await h.ctx.watchdog.tick();
  const chk = await waitFor(() => sk.events.find((e) => e.ev === 'trip:alarm' && e.payload.kind === 'arrival_check'));
  assert.equal(chk.payload.minutesLeft, 10);
  assert.equal(chk.payload.trip.status, 'returning');
  h.clock.set(t0 + 85 * MIN);
  await h.ctx.watchdog.tick();
  await h.ctx.watchdog.tick();
  await sleep(100);
  assert.equal(sk.events.filter((e) => e.ev === 'trip:alarm' && e.payload.kind === 'arrival_check').length, 1, 'arrival_check una sola vez');
  assert.equal((await outbox()).filter((m) => m.tripId === trip.id).length, 0, 'aún no se avisa a nadie');

  // Plazo vencido: emergencia no_llego
  h.clock.set(t0 + 90 * MIN);
  await h.ctx.watchdog.tick();
  const st = h.ctx.store.getTrip(trip.id);
  assert.equal(st.status, 'emergency');
  assert.equal(st.emergencyReason, 'no_llego');
  await h.ctx.watchdog.tick();
  h.clock.advance(5 * MIN);
  await h.ctx.watchdog.tick();
  const msgs = (await outbox()).filter((m) => m.type === 'emergency' && m.tripId === trip.id);
  assert.equal(msgs.length, 2, 'exactamente un WhatsApp por contacto');
  assert.deepEqual(msgs.map((m) => m.to).sort(), ['+56912345678', '+56987654321']);
  for (const m of msgs) {
    assert.equal(m.reason, 'no_llego');
    assert.match(m.text, /Luis Vuelve confirmó a las 12:45 que volvía, debía llegar a las 13:00/);
    assert.match(m.text, /no ha marcado su llegada a tierra/);
    assert.ok(m.text.includes(st.lastPosition.utm.text));
    assert.ok(m.text.includes(h.ctx.trips.reportUrl(st)));
    assert.ok(m.text.includes('137'));
  }
  const near = await waitFor(() => sn.events.find((e) => e.ev === 'emergency:nearby'));
  assert.equal(near.payload.reason, 'no_llego');
  assert.equal(near.payload.userName, 'Luis Vuelve');
  assert.match(near.payload.text, /no ha llegado a tierra/);
  await sleep(100);
  assert.equal(sf.events.filter((e) => e.ev === 'emergency:nearby').length, 0);

  // El informe explica el motivo y el plazo
  const html = await (await fetch(`${h.base}/report/${trip.id}?k=${trip.reportKey}`)).text();
  assert.ok(html.includes('Confirmó que volvía, pero no marcó su llegada a tierra dentro del plazo'));
  assert.ok(html.includes('Plazo de llegada'));
});

test('confirm con newEta durante returning extiende el plazo y rearma el aviso', async () => {
  const t0 = h.clock.now();
  const u = await h.user('Extiende');
  await h.api('PUT', '/api/me/contacts', { token: u.token, body: { contacts: [{ name: 'Papá', phone: '933333333' }] } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: new Date(t0 + 60 * MIN).toISOString() } });
  const s = await h.connect(u.token);
  await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: u.token, body: {} });
  h.clock.set(t0 + 80 * MIN);
  await h.ctx.watchdog.tick();
  await waitFor(() => s.events.find((e) => e.ev === 'trip:alarm' && e.payload.kind === 'arrival_check'));

  // Antes del plazo (t0+90) pide 1 hora más
  h.clock.set(t0 + 85 * MIN);
  const newEta = new Date(t0 + 150 * MIN).toISOString();
  const c = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: u.token, body: { newEta } });
  assert.equal(c.status, 200);
  assert.equal(c.body.trip.status, 'returning');
  assert.equal(c.body.trip.eta, newEta);
  assert.equal(Date.parse(c.body.trip.returnDeadline), t0 + 180 * MIN);
  assert.equal(c.body.trip.arrivalCheckAt, null);

  h.clock.set(t0 + 95 * MIN); // pasó el plazo antiguo
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'returning');
  h.clock.set(t0 + 170 * MIN);
  await h.ctx.watchdog.tick();
  await waitFor(() => s.events.filter((e) => e.ev === 'trip:alarm' && e.payload.kind === 'arrival_check').length === 2);
  // Llega a tiempo: nunca hubo emergencia ni mensajes
  const a = await h.api('POST', `/api/trips/${trip.id}/arrive`, { token: u.token });
  assert.equal(a.body.trip.status, 'arrived');
  h.clock.set(t0 + 200 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal((await outbox()).filter((m) => m.tripId === trip.id).length, 0);
});

test('confirmar antes de la alarma también pasa a returning', async () => {
  const t0 = h.clock.now();
  const u = await h.user('Temprano');
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: new Date(t0 + 120 * MIN).toISOString() } });
  const c = await h.api('POST', `/api/trips/${trip.id}/confirm`, { token: u.token, body: {} });
  assert.equal(c.body.trip.status, 'returning');
  h.clock.set(t0 + 105 * MIN); // eta - 15: no hay alarma de confirmación en returning
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(trip.id).status, 'returning');
  await h.api('POST', `/api/trips/${trip.id}/arrive`, { token: u.token });
});
