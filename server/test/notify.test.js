'use strict';
// Modo cloud con fetch simulado: verifica el cuerpo que se enviaría a Meta, sin llamar nunca a internet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { createNotifier } = require('../src/notify/whatsapp');
const { utmInfo } = require('../src/util');

test('modo cloud arma un mensaje de plantilla con los 6 parámetros', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kayak-seguro-notify-'));
  const config = loadConfig({
    WHATSAPP_MODE: 'cloud', WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_TEMPLATE: 'alerta_kayak', WHATSAPP_TEMPLATE_LANG: 'es',
    DATA_FILE: path.join(dir, 'db.json'),
  }, { saveDebounceMs: 5 });
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, text: async () => JSON.stringify({ messages: [{ id: 'wamid.X' }] }) };
  };
  const n = createNotifier({ config, log: () => {}, fetchImpl: fakeFetch });
  const trip = {
    id: 'trp_1', userName: 'Juan', departedAt: '2026-12-18T12:00:00Z', eta: '2026-12-18T15:00:00Z',
    lastPosition: { lat: -33.0472, lon: -71.6127, t: '2026-12-18T14:30:00Z', utm: utmInfo(-33.0472, -71.6127) },
  };
  const res = await n.sendEmergency(trip, [{ name: 'Mamá', phone: '+56912345678' }], 'http://x/report/trp_1?k=abc');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/123/messages');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok');
  const b = calls[0].body;
  assert.equal(b.messaging_product, 'whatsapp');
  assert.equal(b.to, '56912345678');
  assert.equal(b.type, 'template');
  assert.equal(b.template.name, 'alerta_kayak');
  assert.equal(b.template.language.code, 'es');
  const params = b.template.components[0].parameters.map((p) => p.text);
  assert.deepEqual(params, ['Juan', '09:00', '12:00', '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)', 'lat -33.04720, lon -71.61270 a las 11:30', 'http://x/report/trp_1?k=abc']);
  assert.equal(res[0].status, 'enviado');
  assert.equal(res[0].waMessageId, 'wamid.X');
  n.flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('error de Meta queda registrado sin botar el servidor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kayak-seguro-notify-'));
  const config = loadConfig({ WHATSAPP_MODE: 'cloud', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_TEMPLATE: 'x', DATA_FILE: path.join(dir, 'db.json') }, { saveDebounceMs: 5 });
  const n = createNotifier({ config, log: () => {}, fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"error":{"message":"token inválido"}}' }) });
  const trip = { id: 't', userName: 'A', departedAt: '2026-12-18T12:00:00Z', eta: '2026-12-18T15:00:00Z', lastPosition: null };
  const [r] = await n.sendEmergency(trip, [{ name: 'B', phone: '+56911111111' }], 'http://x');
  assert.equal(r.status, 'error');
  assert.match(r.error, /401.*token inválido/);
  n.flush();
  fs.rmSync(dir, { recursive: true, force: true });
});
