'use strict';
// v2: SOS manual, vuelco y "estoy a salvo" (falsa alarma).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, waitFor, sleep } = require('./helpers');

const MIN = 60000;
const CENTER = { lat: -32.7790, lon: -71.5300 };
const NEAR = { lat: -32.7700, lon: -71.5300 }; // ~1 km
const FAR = { lat: -32.5990, lon: -71.5300 }; // ~20 km

let h; let near; let far; let sNear; let sFar;
before(async () => {
  h = await startTestServer();
  near = await h.user('Nico Cerca');
  await h.api('POST', '/api/trips', { token: near.token, body: { eta: h.clock.iso(10 * 60 * MIN), ...NEAR } });
  far = await h.user('Pablo Lejos');
  await h.api('POST', '/api/trips', { token: far.token, body: { eta: h.clock.iso(10 * 60 * MIN), ...FAR } });
  sNear = await h.connect(near.token);
  sFar = await h.connect(far.token);
});
after(async () => { await h.close(); });

const outbox = async () => (await h.api('GET', '/dev/outbox')).body.messages;

async function kayaker(name, contacts = [{ name: 'Mamá', phone: '912345678' }, { name: 'Amigo', phone: '987654321' }]) {
  const u = await h.user(name);
  await h.api('PUT', '/api/me/contacts', { token: u.token, body: { contacts } });
  const { body: { trip } } = await h.api('POST', '/api/trips', { token: u.token, body: { eta: h.clock.iso(3 * 60 * MIN), ...CENTER } });
  return { ...u, trip };
}

test('SOS manual: emergencia inmediata, posición del SOS en el track, avisos con motivo y sin repetir', async () => {
  const k = await kayaker('Sofía SOS');
  sNear.events.length = 0; sFar.events.length = 0;
  h.clock.advance(MIN);
  const sosPos = { lat: -32.7810, lon: -71.5320 };
  const r = await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { ...sosPos, kind: 'manual', note: 'Se me cortó el remo' } });
  assert.equal(r.status, 200);
  const t = r.body.trip;
  assert.equal(t.status, 'emergency');
  assert.equal(t.emergencyReason, 'sos');
  assert.equal(t.sos.kind, 'manual');
  assert.equal(t.sos.lat, sosPos.lat);
  assert.equal(t.sos.note, 'Se me cortó el remo');
  assert.equal(t.lastPosition.lat, sosPos.lat, 'el punto del SOS es la última posición');
  assert.equal(t.track[t.track.length - 1].lon, sosPos.lon);
  assert.equal(t.lastSeenAt, t.sos.at);

  const msgs = (await outbox()).filter((m) => m.type === 'emergency' && m.tripId === k.trip.id);
  assert.equal(msgs.length, 2);
  for (const m of msgs) {
    assert.equal(m.reason, 'sos');
    assert.match(m.text, /🆘 ALERTA KAYAK SEGURO: Sofía SOS activó SOS a las \d\d:\d\d/);
    assert.ok(m.text.includes('Se me cortó el remo'));
    assert.ok(m.text.includes(t.lastPosition.utm.text), 'UTM de la posición del SOS');
    assert.ok(m.text.includes('lat -32.78100, lon -71.53200'));
    assert.ok(m.text.includes(t.reportUrl));
    assert.ok(m.text.includes('Armada (emergencias marítimas 137)'));
  }
  const ev = await waitFor(() => sNear.events.find((e) => e.ev === 'emergency:nearby' && e.payload.tripId === k.trip.id));
  assert.equal(ev.payload.reason, 'sos');
  assert.equal(ev.payload.lastPosition.lat, sosPos.lat);
  assert.match(ev.payload.text, /activó SOS/);
  await sleep(100);
  assert.equal(sFar.events.filter((e) => e.ev === 'emergency:nearby').length, 0, 'el de 20 km no recibe aviso');

  // Segundo SOS (o vuelco) no reenvía
  const again = await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { kind: 'vuelco' } });
  assert.equal(again.status, 200);
  assert.equal(again.body.trip.status, 'emergency');
  assert.equal(again.body.trip.emergencyReason, 'sos');
  await h.ctx.watchdog.tick();
  await sleep(100);
  assert.equal((await outbox()).filter((m) => m.type === 'emergency' && m.tripId === k.trip.id).length, 2);
  assert.equal(sNear.events.filter((e) => e.ev === 'emergency:nearby' && e.payload.tripId === k.trip.id).length, 1);

  // Informe: motivo, hora y posición del SOS
  const html = await (await fetch(`${h.base}/report/${k.trip.id}?k=${k.trip.reportKey}`)).text();
  assert.ok(html.includes('Activó el botón SOS'));
  assert.ok(html.includes('SOS activado'));
  assert.ok(html.includes(t.lastPosition.utm.text));
});

test('vuelco: motivo y texto propio; sin lat/lon usa la última posición', async () => {
  const k = await kayaker('Víctor Vuelco', [{ name: 'Pareja', phone: '911111111' }]);
  sNear.events.length = 0;
  const r = await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { kind: 'vuelco' } });
  assert.equal(r.body.trip.emergencyReason, 'vuelco');
  assert.equal(r.body.trip.sos.lat, CENTER.lat);
  const [m] = (await outbox()).filter((x) => x.type === 'emergency' && x.tripId === k.trip.id);
  assert.match(m.text, /posible vuelco detectado de Víctor Vuelco/);
  const ev = await waitFor(() => sNear.events.find((e) => e.ev === 'emergency:nearby' && e.payload.tripId === k.trip.id));
  assert.equal(ev.payload.reason, 'vuelco');
});

test('SOS: validación y zarpe cerrado', async () => {
  const k = await kayaker('Valida', []);
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { kind: 'otro' } })).status, 400);
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { lat: 999, lon: 0 } })).status, 400);
  const other = await h.user('Ajeno');
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: other.token, body: {} })).status, 404);
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/safe`, { token: k.token, body: { eta: h.clock.iso(MIN * 60) } })).status, 409, 'safe solo en emergencia');
  await h.api('POST', `/api/trips/${k.trip.id}/arrive`, { token: k.token });
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: {} })).status, 409);
});

test('safe: exige eta futura, avisa "a salvo", emite emergency:resolved y el zarpe puede volver a escalar', async () => {
  const k = await kayaker('Sara Salva');
  sNear.events.length = 0;
  const sk = await h.connect(k.token);
  await h.api('POST', `/api/trips/${k.trip.id}/sos`, { token: k.token, body: { kind: 'vuelco' } });
  await waitFor(() => sNear.events.find((e) => e.ev === 'emergency:nearby' && e.payload.tripId === k.trip.id));

  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/safe`, { token: k.token, body: {} })).status, 400);
  assert.equal((await h.api('POST', `/api/trips/${k.trip.id}/safe`, { token: k.token, body: { eta: h.clock.iso(-MIN) } })).status, 400);

  const t0 = h.clock.now();
  const eta = new Date(t0 + 60 * MIN).toISOString();
  const r = await h.api('POST', `/api/trips/${k.trip.id}/safe`, { token: k.token, body: { eta } });
  assert.equal(r.status, 200);
  assert.equal(r.body.trip.status, 'active', 'no había confirmado: vuelve a active');
  assert.equal(r.body.trip.eta, eta);
  assert.ok(r.body.trip.safeAt);

  const safeMsgs = (await outbox()).filter((m) => m.type === 'safe' && m.tripId === k.trip.id);
  assert.equal(safeMsgs.length, 2);
  assert.match(safeMsgs[0].text, /✅ KAYAK SEGURO: Sara Salva está a salvo \(falsa alarma\)/);
  const resolved = await waitFor(() => sNear.events.find((e) => e.ev === 'emergency:resolved' && e.payload.tripId === k.trip.id));
  assert.deepEqual({ ...resolved.payload, eta: undefined }, { tripId: k.trip.id, userName: 'Sara Salva', reason: 'safe', eta: undefined });
  await waitFor(() => sk.events.find((e) => e.ev === 'trip:update' && e.payload.trip.status === 'active'));

  // Vuelve el ciclo normal: alarma a eta-20 y emergencia (no_confirmo) a la eta, con nuevos mensajes
  h.clock.set(t0 + 40 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(k.trip.id).status, 'alarm');
  h.clock.set(t0 + 60 * MIN);
  await h.ctx.watchdog.tick();
  await h.ctx.watchdog.tick();
  const st = h.ctx.store.getTrip(k.trip.id);
  assert.equal(st.status, 'emergency');
  assert.equal(st.emergencyReason, 'no_confirmo');
  const emerg = (await outbox()).filter((m) => m.type === 'emergency' && m.tripId === k.trip.id);
  assert.equal(emerg.length, 4, '2 por el vuelco + 2 por la nueva emergencia');
  assert.equal(emerg.filter((m) => m.reason === 'no_confirmo').length, 2);
  assert.equal(st.emergencies.length, 2);
  assert.equal(st.emergencies[0].resolvedBy, 'safe');

  // Llega a tierra: aviso "llegó bien"
  await h.api('POST', `/api/trips/${k.trip.id}/arrive`, { token: k.token });
  assert.equal((await outbox()).filter((m) => m.type === 'followup' && m.tripId === k.trip.id).length, 2);
  const arrivedEv = await waitFor(() => sNear.events.find((e) => e.ev === 'emergency:resolved' && e.payload.tripId === k.trip.id && e.payload.reason === 'arrived'));
  assert.ok(arrivedEv.payload.arrivedAt);
});

test('safe tras no_llego vuelve a returning con nuevo plazo', async () => {
  const k = await kayaker('Rodrigo Regresa', []);
  const t0 = h.clock.now();
  await h.api('POST', `/api/trips/${k.trip.id}/confirm`, { token: k.token, body: { newEta: new Date(t0 + 10 * MIN).toISOString() } });
  h.clock.set(t0 + 40 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(k.trip.id).emergencyReason, 'no_llego');
  const eta = new Date(t0 + 100 * MIN).toISOString();
  const r = await h.api('POST', `/api/trips/${k.trip.id}/safe`, { token: k.token, body: { eta } });
  assert.equal(r.body.trip.status, 'returning');
  assert.equal(Date.parse(r.body.trip.returnDeadline), t0 + 130 * MIN);
  h.clock.set(t0 + 130 * MIN);
  await h.ctx.watchdog.tick();
  assert.equal(h.ctx.store.getTrip(k.trip.id).status, 'emergency');
});

test('informe: "sin señal desde" cuando el último punto tiene más de 10 minutos', async () => {
  const k = await kayaker('Sin Señal', []);
  let html = await (await fetch(`${h.base}/report/${k.trip.id}?k=${k.trip.reportKey}`)).text();
  assert.ok(!html.includes('Sin señal desde'));
  h.clock.advance(11 * MIN);
  html = await (await fetch(`${h.base}/report/${k.trip.id}?k=${k.trip.reportKey}`)).text();
  assert.match(html, /Sin señal desde las \d\d:\d\d/);
  assert.ok(html.includes('La app no registró pronóstico'));
});
