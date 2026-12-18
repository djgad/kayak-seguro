'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, checkWellFormedXml } = require('./helpers');

let h; let trip; let token;
const N = 350;
before(async () => {
  h = await startTestServer();
  const u = await h.user('Ana <script>alert(1)</script> & "Cía"');
  token = u.token;
  await h.api('PUT', '/api/me/contacts', { token, body: { contacts: [{ name: 'Mamá <b>', phone: '912345678' }] } });
  trip = (await h.api('POST', '/api/trips', { token, body: { eta: h.clock.iso(4 * 3600000) } })).body.trip;
  const t0 = h.clock.now();
  const points = [];
  for (let i = 0; i < N; i++) {
    points.push({ lat: -32.779 + i * 0.0001, lon: -71.53 + i * 0.00005, accuracy: 5, t: new Date(t0 - (N - i) * 5000).toISOString() });
  }
  const r = await h.api('POST', `/api/trips/${trip.id}/positions`, { token, body: { points } });
  assert.equal(r.body.accepted, N);
});
after(async () => { await h.close(); });

test('informe HTML con clave correcta', async () => {
  const r = await fetch(`${h.base}/report/${trip.id}?k=${trip.reportKey}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const html = await r.text();
  assert.ok(html.includes('<title>Informe de zarpe – Kayak Seguro</title>'));
  assert.ok(!html.includes('<script>alert(1)</script>'), 'escapa el nombre');
  assert.ok(html.includes('Ana &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Cía&quot;'));
  assert.ok(html.includes('Mamá &lt;b&gt;'));
  assert.ok(!html.includes('912345678'), 'no expone teléfonos de contactos');
  assert.ok(html.includes('leaflet@1.9.4'));
  assert.ok(html.includes('19H'));
  assert.ok(html.includes(`/report/${trip.id}.gpx?k=${trip.reportKey}`));
  const rows = html.match(/<tr><td>\d+<\/td>/g);
  assert.ok(rows.length <= 300 && rows.length >= 290, `filas: ${rows.length}`);
  assert.ok(html.includes('<tr><td>1</td>'), 'incluye el primer punto');
  assert.ok(html.includes(`<tr><td>${N}</td>`), 'incluye el último punto');
  assert.match(html, /Distancia recorrida<\/dt><dd>[\d.]+ km/);
});

test('informe responde 404 con clave incorrecta o ausente', async () => {
  assert.equal((await fetch(`${h.base}/report/${trip.id}?k=mala`)).status, 404);
  assert.equal((await fetch(`${h.base}/report/${trip.id}`)).status, 404);
  assert.equal((await fetch(`${h.base}/report/noexiste?k=${trip.reportKey}`)).status, 404);
  assert.equal((await fetch(`${h.base}/report/${trip.id}.gpx?k=mala`)).status, 404);
});

test('GPX 1.1 bien formado con todos los trkpt', async () => {
  const r = await fetch(`${h.base}/report/${trip.id}.gpx?k=${trip.reportKey}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/gpx\+xml/);
  const xml = await r.text();
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<gpx version="1.1"[^>]*xmlns="http:\/\/www.topografix.com\/GPX\/1\/1"/);
  const counts = checkWellFormedXml(xml);
  assert.equal(counts.gpx, 1);
  assert.equal(counts.trk, 1);
  assert.equal(counts.trkpt, N);
  assert.equal(counts.time, N + 1);
  assert.ok(xml.includes('Ana &lt;script&gt;'));
});
