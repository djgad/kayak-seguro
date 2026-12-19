// Pruebas en Node de la lógica de las Edge Functions (supabase/functions/_shared/*.mjs).
// Deno no está instalado aquí: se prueba el código compartido (que es JS puro) y los handlers con
// Request/Response estándar; los index.ts sólo conectan Deno.serve + supabase-js.
// Ejecutar: node --test supabase/tests/functions.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as F from '../functions/_shared/format.mjs';
import * as R from '../functions/_shared/report.mjs';
import * as W from '../functions/_shared/weather.mjs';
import * as WA from '../functions/_shared/whatsapp.mjs';
import * as EM from '../functions/_shared/email.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const serverReport = require(path.join(ROOT, 'server/src/report.js'));
const serverWeather = require(path.join(ROOT, 'server/src/weather.js'));
const serverUtil = require(path.join(ROOT, 'server/src/util.js'));
const sharedUtm = require(path.join(ROOT, 'shared/utm.js'));

const NOW = Date.parse('2026-12-18T18:00:00Z');
const TRIP_ID = '5b1444b1-7457-4c91-b848-0becede8f089';
const KEY = 'a'.repeat(64);

function sampleTrip(overrides = {}) {
  const track = [];
  for (let i = 0; i < 12; i++) {
    track.push({ lat: -33.0472 + i * 0.001, lon: -71.6127 - i * 0.0012, t: new Date(NOW - (60 - i * 5) * 60000).toISOString(), accuracy: 5 + i, speed: 1, heading: 90 });
  }
  const last = track[track.length - 1];
  return {
    id: TRIP_ID, userId: 'u1', userName: 'Ana <script>alert(1)</script> Rojas', status: 'emergency',
    departedAt: new Date(NOW - 60 * 60000).toISOString(), eta: new Date(NOW - 5 * 60000).toISOString(),
    alarmAt: new Date(NOW - 25 * 60000).toISOString(), alarmTriggeredAt: new Date(NOW - 25 * 60000).toISOString(),
    confirmedAt: null, arrivedAt: null, emergencyAt: new Date(NOW - 5 * 60000).toISOString(),
    startPosition: { lat: track[0].lat, lon: track[0].lon, t: track[0].t, utm: serverUtil.utmInfo(track[0].lat, track[0].lon) },
    lastPosition: { ...last, utm: serverUtil.utmInfo(last.lat, last.lon), utmText: sharedUtm.formatUTM(last.lat, last.lon) },
    emergencyReason: 'sos', returnDeadline: null, sos: { at: new Date(NOW - 5 * 60000).toISOString(), lat: last.lat, lon: last.lon, kind: 'manual', note: 'Ayuda <b>ya</b>' },
    safeAt: null, lastSeenAt: new Date(NOW - 20 * 60000).toISOString(),
    weatherAtDeparture: { source: 'open-meteo', fetchedAt: new Date(NOW - 61 * 60000).toISOString(), risk: 'precaucion', current: { windKn: 13, gustKn: 18, waveM: 1.6, wavePeriodS: 11 }, maxUntil: { windKn: 15, gustKn: 21, waveM: 1.8, at: new Date(NOW).toISOString() }, reasons: ['Viento de 15 nudos a las 15:00', '<img src=x>'] },
    track, ...overrides,
  };
}

// ---------- utilidades ----------
test('format: UTM, horas y escapes iguales al servidor', () => {
  for (const [la, lo] of [[-33.0472, -71.6127], [-53.1638, -70.9171], [60.5, 5.3], [10, 10]]) {
    assert.equal(F.formatUTM(la, lo), sharedUtm.formatUTM(la, lo));
    assert.deepEqual(F.utmInfo(la, lo), serverUtil.utmInfo(la, lo));
  }
  assert.equal(F.formatUTM(-33.0472, -71.6127), '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)');
  for (const iso of ['2026-12-18T03:05:00Z', '2026-07-01T04:30:00Z']) {
    assert.equal(F.formatTime(iso), serverUtil.formatTime(iso));
    assert.equal(F.formatDateTime(iso), serverUtil.formatDateTime(iso));
  }
  assert.equal(F.escapeHtml('<a href="x">\'&'), serverUtil.escapeHtml('<a href="x">\'&'));
});

// ---------- informe ----------
test('report: HTML y GPX idénticos al servidor Node', () => {
  const trip = sampleTrip();
  const contacts = [{ name: 'María <i>' }, { name: 'Pedro' }];
  const args = { trip, contacts, nowMs: NOW, gpxUrl: `?trip=${TRIP_ID}&k=${KEY}&format=gpx` };
  assert.equal(R.renderReportHtml(args), serverReport.renderReportHtml(args));
  assert.equal(R.renderGpx(trip), serverReport.renderGpx(trip));
  const html = R.renderReportHtml(args);
  assert.ok(!html.includes('<script>alert(1)'), 'nombre escapado');
  assert.ok(html.includes('&lt;img src=x&gt;'), 'motivos del pronóstico escapados');
});

test('report: versión en texto con los datos clave y sin HTML', () => {
  const trip = sampleTrip();
  const txt = R.renderReportText({ trip, contacts: [{ name: 'María\nFalsa línea' }], nowMs: NOW, gpxUrl: 'https://demo.supabase.co/functions/v1/report?x&format=gpx' });
  assert.match(txt, /^INFORME DE ZARPE – KAYAK SEGURO/);
  assert.match(txt, /ESTADO: EMERGENCIA: activó el botón sos/);
  assert.match(txt, /SIN SEÑAL desde las 14:40/);
  assert.ok(txt.includes(trip.lastPosition.utmText));
  assert.ok(txt.includes('Ver en el mapa: https://www.openstreetmap.org/?mlat='));
  assert.ok(txt.includes('Contactos de emergencia: María Falsa línea'), 'saltos de línea limpiados');
  assert.ok(txt.includes('Mensaje: Ayuda <b>ya</b>'));
  assert.ok(txt.includes('Ruta completa en GPX (Google Earth, GPS): https://demo.supabase.co/functions/v1/report?x&format=gpx'));
  assert.equal(txt.split('\n').filter((l) => /^\s+\d+ {2}\d\d-12-2026/.test(l)).length, 12, 'una fila por punto');
  assert.ok(!/captura|corvina/i.test(txt));
});

test('report: handler (clave, formatos, errores)', async () => {
  const trip = sampleTrip();
  const calls = [];
  const h = R.createReportHandler({
    loadReport: async (id, k) => { calls.push([id, k]); if (k === 'boom') throw new Error('db caída'); return k === KEY ? { trip, contacts: [{ name: 'María' }] } : null; },
    publicBase: 'https://demo.supabase.co/functions/v1/report/',
    now: () => NOW,
  });
  const get = (q) => h(new Request(`http://localhost/report?${q}`));
  let r = await get(`trip=${TRIP_ID}&k=${KEY}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/plain/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = await r.text();
  assert.ok(body.includes(`https://demo.supabase.co/functions/v1/report?trip=${TRIP_ID}&k=${KEY}&format=gpx`));
  r = await get(`trip=${TRIP_ID}&k=${KEY}&format=html`);
  assert.match(r.headers.get('content-type'), /^text\/html/);
  assert.ok((await r.text()).includes(`href="?trip=${TRIP_ID}&amp;k=${KEY}&amp;format=gpx"`));
  r = await get(`trip=${TRIP_ID}&k=${KEY}&format=gpx`);
  assert.match(r.headers.get('content-type'), /^application\/gpx\+xml/);
  assert.match(r.headers.get('content-disposition'), /kayak-seguro-5b1444b1/);
  assert.match(await r.text(), /<trkpt lat="-33.0472000" lon="-71.6127000">/);
  r = await get(`trip=${TRIP_ID}&k=otra`);
  assert.equal(r.status, 404);
  assert.match(await r.text(), /Informe no encontrado/);
  const before = calls.length;
  r = await get(`trip=no-es-uuid&k=${KEY}`);
  assert.equal(r.status, 404);
  assert.equal(calls.length, before, 'id inválido no consulta la base');
  r = await get(`trip=${TRIP_ID}&k=boom`);
  assert.equal(r.status, 503);
  r = await h(new Request(`http://localhost/report?trip=${TRIP_ID}&k=${KEY}`, { method: 'POST' }));
  assert.equal(r.status, 405);
});

// ---------- clima ----------
const CFG = { weatherMode: 'live', weatherWindCautionKn: 12, weatherWindDangerKn: 18, weatherGustDangerKn: 25, weatherWaveCautionM: 1.5, weatherWaveDangerM: 2.5, weatherCacheMinutes: 15 };

test('weather: mismo resultado que el servidor con los mismos datos de Open-Meteo', async () => {
  const now = () => NOW;
  const fetchImpl = serverWeather.mockFetchFactory(now);
  const edge = W.createWeather({ config: CFG, now, fetchImpl });
  const node = serverWeather.createWeather({ config: CFG, now, fetchImpl });
  for (const q of [{ lat: -33.03, lon: -71.63 }, { lat: '-33.03', lon: '-71.63', until: new Date(NOW + 5 * 3600000).toISOString() }]) {
    assert.deepEqual(await edge.get(q), await node.get(q));
  }
  assert.deepEqual(W.weatherConfigFromEnv(() => undefined), CFG);
  assert.equal(W.weatherConfigFromEnv((k) => (k === 'WEATHER_WIND_DANGER_KN' ? '20' : undefined)).weatherWindDangerKn, 20);
});

test('weather: handler exige sesión, valida y devuelve 502 si Open-Meteo falla', async () => {
  const now = () => NOW;
  const ok = W.createWeather({ config: CFG, now, fetchImpl: serverWeather.mockFetchFactory(now) });
  const down = W.createWeather({ config: CFG, now, fetchImpl: async () => { throw new Error('sin red'); } });
  const mk = (weather, user) => W.createWeatherHandler({ weather, authenticate: async () => user });
  const req = (q) => new Request(`http://localhost/weather?${q}`, { headers: { Authorization: 'Bearer x' } });
  let r = await mk(ok, null)(req('lat=-33&lon=-71'));
  assert.equal(r.status, 401);
  assert.match((await r.json()).message, /Sesión inválida/);
  r = await mk(ok, { id: 'u' })(req('lat=abc&lon=-71'));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).message, 'Indica lat y lon válidos para consultar el pronóstico.');
  r = await mk(ok, { id: 'u' })(req('lat=-33&lon=-71'));
  assert.equal(r.status, 200);
  const w = await r.json();
  assert.ok(['ok', 'precaucion', 'no_recomendado'].includes(w.risk));
  assert.ok(Array.isArray(w.reasons) && w.current && w.maxUntil);
  r = await mk(down, { id: 'u' })(req('lat=-33&lon=-71'));
  assert.equal(r.status, 502);
  assert.match((await r.json()).message, /No se pudo obtener el pronóstico/);
});

// ---------- WhatsApp ----------
const ROW = { id: 1, kind: 'emergency', reason: 'no_llego', to_name: 'María', to_phone: '+56912345678', body: 'texto', template_params: ['Ana', '10:00', '12:00', 'utm', 'latlon', 'url'] };

test('whatsapp: plantilla por motivo y texto libre de respaldo', () => {
  const cfg = WA.whatsappConfigFromEnv((k) => ({ WHATSAPP_TEMPLATE: 'alerta', WHATSAPP_NO_LLEGO_TEMPLATE: 'no_llego', WHATSAPP_SAFE_TEMPLATE: 'a_salvo' }[k]));
  assert.equal(cfg.templateLang, 'es');
  assert.equal(cfg.apiVersion, 'v21.0');
  assert.equal(WA.templateNameFor(ROW, cfg), 'no_llego');
  assert.equal(WA.templateNameFor({ ...ROW, reason: 'sos' }, cfg), 'alerta');
  assert.equal(WA.templateNameFor({ ...ROW, kind: 'safe' }, cfg), 'a_salvo');
  const b = WA.buildCloudBody(ROW, cfg);
  assert.equal(b.to, '56912345678');
  assert.equal(b.template.name, 'no_llego');
  assert.deepEqual(b.template.components[0].parameters.map((p) => p.text), ROW.template_params);
  assert.deepEqual(WA.buildCloudBody({ ...ROW, kind: 'followup' }, cfg), { messaging_product: 'whatsapp', to: '56912345678', type: 'text', text: { body: 'texto' } });
});

test('whatsapp: sin secretos marca simulated; con secretos envía y registra errores', async () => {
  const finished = [];
  const finish = async (id, patch) => finished.push([id, patch.status, patch.wa_message_id || patch.error || null]);
  let out = await WA.processOutbox({ claim: async () => [ROW], finish, cfg: WA.whatsappConfigFromEnv(() => undefined), fetchImpl: async () => { throw new Error('no debería llamar'); } });
  assert.deepEqual(out, { processed: 1, sent: 0, failed: 0, simulated: 1 });
  assert.equal(finished[0][1], 'simulated');
  const cfg = WA.whatsappConfigFromEnv((k) => ({ WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_TEMPLATE: 'alerta' }[k]));
  const posted = [];
  const fetchImpl = async (url, init) => {
    posted.push([url, init.headers.Authorization, JSON.parse(init.body)]);
    return posted.length === 1
      ? new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 })
      : new Response(JSON.stringify({ error: { message: 'Template not found' } }), { status: 400 });
  };
  finished.length = 0;
  out = await WA.processOutbox({ claim: async () => [ROW, { ...ROW, id: 2 }], finish, cfg, fetchImpl });
  assert.deepEqual(out, { processed: 2, sent: 1, failed: 1, simulated: 0 });
  assert.equal(posted[0][0], 'https://graph.facebook.com/v21.0/123/messages');
  assert.equal(posted[0][1], 'Bearer tok');
  assert.deepEqual(finished, [[1, 'sent', 'wamid.1'], [2, 'failed', 'Meta respondió 400: Template not found']]);
});

test('whatsapp: handler sólo con el secreto de cron', async () => {
  const h = WA.createSendHandler({ secret: 's3cr3t', run: async () => ({ processed: 0 }) });
  assert.equal((await h(new Request('http://x/send-whatsapp', { method: 'POST' }))).status, 401);
  assert.equal((await h(new Request('http://x/send-whatsapp', { method: 'POST', headers: { 'x-kayak-cron-secret': 'otro' } }))).status, 401);
  assert.equal((await h(new Request('http://x/send-whatsapp', { method: 'GET', headers: { 'x-kayak-cron-secret': 's3cr3t' } }))).status, 405);
  const r = await h(new Request('http://x/send-whatsapp', { method: 'POST', headers: { 'x-kayak-cron-secret': 's3cr3t' } }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { processed: 0 });
  assert.equal((await WA.createSendHandler({ secret: '', run: async () => ({}) })(new Request('http://x', { method: 'POST', headers: { 'x-kayak-cron-secret': '' } }))).status, 401);
});

// ---------- Correo (Resend) ----------
const EROW = { id: 7, trip_id: TRIP_ID, kind: 'emergency', reason: 'sos', to_name: 'María', to_email: 'maria@example.cl', attempts: 1,
  subject: 'ALERTA SOS: Ana pide ayuda en el mar — Kayak Seguro',
  body: 'ALERTA <b>\n\nVer en Google Maps: https://maps.google.com/?q=-33.047200,-71.612700\nInforme: https://x.supabase.co/functions/v1/report?trip=1&k=2.' };

test('email: config, HTML seguro con links y GPX adjunto en base64', () => {
  assert.deepEqual(EM.emailConfigFromEnv(() => undefined), { apiKey: '', from: 'Kayak Seguro <onboarding@resend.dev>', replyTo: '' });
  assert.equal(EM.emailConfigFromEnv((k) => ({ EMAIL_FROM: 'Alertas <alertas@mi.cl>' }[k])).from, 'Alertas <alertas@mi.cl>');
  const html = EM.textToHtml(EROW.body);
  assert.ok(html.includes('ALERTA &lt;b&gt;'), 'escapa HTML');
  assert.ok(html.includes('<a href="https://maps.google.com/?q=-33.047200,-71.612700">'), 'link de mapa');
  assert.ok(html.includes('<a href="https://x.supabase.co/functions/v1/report?trip=1&amp;k=2">https://x.supabase.co/functions/v1/report?trip=1&amp;k=2</a>.'), 'sin el punto final en el link');
  assert.equal(EM.gpxAttachment({ track: [] }), null);
  const trip = sampleTrip();
  const a = EM.gpxAttachment(trip);
  assert.equal(a.filename, `ruta-kayak-${trip.departedAt.slice(0, 10)}.gpx`);
  assert.equal(Buffer.from(a.content, 'base64').toString('utf8'), R.renderGpx(trip), 'GPX idéntico al del informe (UTF-8)');
  const p = EM.buildResendPayload(EROW, { from: 'K <k@x.cl>', replyTo: 'yo@x.cl' }, a);
  assert.deepEqual(p.to, ['maria@example.cl']);
  assert.equal(p.reply_to, 'yo@x.cl');
  assert.ok(p.text.endsWith(`Se adjunta la ruta completa en GPX (${a.filename}).`));
  assert.equal(p.attachments.length, 1);
  assert.equal(EM.buildResendPayload(EROW, { from: 'K <k@x.cl>' }, null).attachments, undefined);
});

test('email: sin RESEND_API_KEY no toma filas; con clave envía, reintenta y marca fallidos', async () => {
  let claimed = false;
  const none = await EM.processEmailOutbox({ claim: async () => { claimed = true; return []; }, finish: async () => {}, cfg: EM.emailConfigFromEnv(() => undefined) });
  assert.deepEqual(none, { configured: false });
  assert.equal(claimed, false);
  const finished = [];
  const finish = async (id, patch) => finished.push([id, patch.status, patch.provider_id || patch.error || null]);
  const posted = [];
  let loads = 0;
  const fetchImpl = async (url, init) => {
    posted.push([url, init.headers.Authorization, JSON.parse(init.body)]);
    if (posted.length === 1) return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
    if (posted.length === 2) return new Response('upstream', { status: 503 });
    if (posted.length === 3) return new Response(JSON.stringify({ message: 'Invalid `to` field' }), { status: 422 });
    return new Response('upstream', { status: 500 });
  };
  const rows = [EROW, { ...EROW, id: 8 }, { ...EROW, id: 9, kind: 'safe' }, { ...EROW, id: 10, kind: 'safe', attempts: 3 }];
  const out = await EM.processEmailOutbox({
    claim: async () => rows, finish, fetchImpl, cfg: EM.emailConfigFromEnv((k) => ({ RESEND_API_KEY: 're_123' }[k])),
    loadTrip: async () => { loads++; return sampleTrip(); },
  });
  assert.deepEqual(out, { configured: true, processed: 4, sent: 1, failed: 2, retry: 1 });
  assert.equal(posted[0][0], 'https://api.resend.com/emails');
  assert.equal(posted[0][1], 'Bearer re_123');
  assert.equal(posted[0][2].attachments[0].content_type, 'application/gpx+xml', 'emergencia con GPX');
  assert.equal(posted[2][2].attachments, undefined, 'falsa alarma sin GPX');
  assert.equal(loads, 1, 'GPX armado una vez por zarpe');
  assert.deepEqual(finished, [
    [7, 'sent', 'em_1'],
    [8, 'pending', 'Resend respondió 503: upstream'],
    [9, 'failed', 'Resend respondió 422: Invalid `to` field'],
    [10, 'failed', 'Resend respondió 500: upstream'],
  ]);
  // si el GPX falla, el correo sale igual
  finished.length = 0;
  await EM.processEmailOutbox({ claim: async () => [EROW], finish, cfg: { apiKey: 'k', from: 'f' },
    loadTrip: async () => { throw new Error('rpc caída'); }, fetchImpl: async () => new Response('{"id":"em_2"}', { status: 200 }) });
  assert.deepEqual(finished, [[7, 'sent', 'em_2']]);
});
