'use strict';
// Construye la app (Express + Socket.io + vigilante). Usado por index.js y por las pruebas.
const http = require('node:http');
const express = require('express');
const cors = require('cors');
const { loadConfig, lanAddresses } = require('./config');
const { createStore } = require('./store');
const { createAuth } = require('./auth');
const { createTrips } = require('./trips');
const { createRealtime } = require('./realtime');
const { createWatchdog } = require('./watchdog');
const { createNotifier } = require('./notify/whatsapp');
const { registerReportRoutes } = require('./report');
const { createWeather } = require('./weather');
const { createCatches } = require('./catches');
const { HttpError, normalizePhone, parseLatLon } = require('./util');

function createApp({ config: cfgIn, now, env, log, weatherFetch } = {}) {
  const config = cfgIn || loadConfig(env || process.env);
  const ctx = { config, now: now || (() => Date.now()) };
  let listeningPort = config.port;
  ctx.baseUrl = () => {
    if (config.publicBaseUrl) return config.publicBaseUrl;
    const ip = (lanAddresses()[0] || {}).address || 'localhost';
    return `http://${ip}:${listeningPort}`;
  };
  ctx.store = createStore(config.dataFile, config.saveDebounceMs);
  ctx.notifier = createNotifier({ config, log: log || (config.quiet ? () => {} : console.log) });
  ctx.auth = createAuth(ctx);
  ctx.trips = createTrips(ctx);
  ctx.realtime = createRealtime(ctx);
  ctx.watchdog = createWatchdog(ctx);
  ctx.catches = createCatches(ctx);
  ctx.weather = createWeather({ config, now: ctx.now, fetchImpl: weatherFetch, log: log || (config.quiet ? () => {} : console.log) });

  const { auth, trips, store } = ctx;
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/', (req, res) => {
    res.type('html').send('<!DOCTYPE html><html lang="es-CL"><meta charset="utf-8"><title>Kayak Seguro</title><body style="font-family:sans-serif;padding:24px"><h1>Servidor Kayak Seguro funcionando ✅</h1><p>Usa esta dirección en la app.</p></body></html>');
  });
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, name: 'kayak-seguro', time: new Date(ctx.now()).toISOString(), whatsappMode: config.whatsappMode, googleLogin: config.googleClientIds.length > 0, alarmMinutesBefore: config.alarmMinutesBefore, nearbyRadiusKm: config.nearbyRadiusKm, returnGraceMinutes: config.returnGraceMinutes, returnCheckMinutesBefore: config.returnCheckMinutesBefore, weatherMode: config.weatherMode });
  });

  // --- Autenticación ---
  app.post('/api/auth/register', async (req, res) => res.json(await auth.register(req.body)));
  app.post('/api/auth/login', async (req, res) => res.json(await auth.login(req.body)));
  app.post('/api/auth/google', async (req, res) => res.json(await auth.google(req.body)));

  // --- Usuario ---
  app.get('/api/me', auth.requireAuth, (req, res) => {
    res.json({ user: auth.publicUser(req.user), contacts: store.getContacts(req.user.id), activeTrip: trips.serialize(store.activeTripOf(req.user.id)) });
  });

  app.put('/api/me/contacts', auth.requireAuth, (req, res) => {
    const list = req.body && req.body.contacts;
    if (!Array.isArray(list)) throw new HttpError(400, 'Envía los contactos como {contacts:[{name, phone}]}.');
    if (list.length > 10) throw new HttpError(400, 'Máximo 10 contactos de emergencia.');
    const out = []; const seen = new Set();
    list.forEach((c, i) => {
      const name = String((c && c.name) || '').trim();
      if (!name) throw new HttpError(400, `Falta el nombre del contacto ${i + 1}.`);
      if (name.length > 80) throw new HttpError(400, `El nombre del contacto ${i + 1} es demasiado largo.`);
      const phone = normalizePhone(c && c.phone);
      if (!phone) throw new HttpError(400, `El teléfono de ${name} no es válido. Usa formato internacional, ej. +56912345678 (o 912345678 para celulares de Chile).`);
      if (seen.has(phone)) return;
      seen.add(phone);
      out.push({ name, phone });
    });
    res.json({ contacts: store.setContacts(req.user.id, out) });
  });

  // --- Zarpes ---
  app.post('/api/trips', auth.requireAuth, (req, res) => res.json({ trip: trips.serialize(trips.startTrip(req.user, req.body || {})) }));
  app.get('/api/trips', auth.requireAuth, (req, res) => res.json({ trips: trips.history(req.user, req.query.limit) }));
  app.get('/api/trips/active', auth.requireAuth, (req, res) => res.json({ trip: trips.serialize(store.activeTripOf(req.user.id)) }));
  app.get('/api/trips/:id', auth.requireAuth, (req, res) => res.json({ trip: trips.serialize(trips.ownTrip(req.user, req.params.id)) }));
  app.post('/api/trips/:id/positions', auth.requireAuth, (req, res) => {
    const trip = trips.ownTrip(req.user, req.params.id);
    const r = trips.addPoints(trip, req.body && req.body.points);
    res.json({ ok: true, ...r, lastPosition: trip.lastPosition });
  });
  app.post('/api/trips/:id/confirm', auth.requireAuth, (req, res) => {
    res.json({ trip: trips.serialize(trips.confirm(trips.ownTrip(req.user, req.params.id), req.body || {})) });
  });
  app.post('/api/trips/:id/arrive', auth.requireAuth, async (req, res) => {
    res.json({ trip: trips.serialize(await trips.arrive(trips.ownTrip(req.user, req.params.id))) });
  });
  app.post('/api/trips/:id/sos', auth.requireAuth, async (req, res) => {
    res.json({ trip: trips.serialize(await trips.sos(trips.ownTrip(req.user, req.params.id), req.body || {})) });
  });
  app.post('/api/trips/:id/safe', auth.requireAuth, async (req, res) => {
    res.json({ trip: trips.serialize(await trips.safe(trips.ownTrip(req.user, req.params.id), req.body || {})) });
  });

  // --- Bitácora de pesca (privada) ---
  app.post('/api/trips/:id/catches', auth.requireAuth, (req, res) => {
    const trip = trips.ownTrip(req.user, req.params.id);
    res.json({ catch: ctx.catches.serialize(ctx.catches.add(req.user, trip, req.body || {})) });
  });
  app.get('/api/trips/:id/catches', auth.requireAuth, (req, res) => {
    res.json({ catches: ctx.catches.ofTrip(trips.ownTrip(req.user, req.params.id)).map(ctx.catches.serialize) });
  });
  app.get('/api/catches', auth.requireAuth, (req, res) => res.json({ catches: ctx.catches.ofUser(req.user, req.query.limit).map(ctx.catches.serialize) }));
  app.delete('/api/catches/:catchId', auth.requireAuth, (req, res) => {
    ctx.catches.remove(req.user, req.params.catchId);
    res.json({ ok: true });
  });

  // --- Viento y oleaje ---
  app.get('/api/weather', auth.requireAuth, async (req, res) => res.json(await ctx.weather.get(req.query)));

  app.get('/api/nearby', auth.requireAuth, (req, res) => {
    let center = null;
    if (req.query.lat !== undefined || req.query.lon !== undefined) {
      center = parseLatLon(req.query.lat, req.query.lon);
      if (!center) throw new HttpError(400, 'lat/lon no son válidos.');
    } else center = trips.userPosition(req.user.id);
    let radiusKm = config.nearbyRadiusKm;
    if (req.query.radiusKm !== undefined) {
      radiusKm = Number(req.query.radiusKm);
      if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 200) throw new HttpError(400, 'radiusKm debe ser un número entre 0 y 200.');
    }
    res.json({ kayakers: trips.nearby({ center, radiusKm, excludeUserId: req.user.id }) });
  });

  // --- Informe y desarrollo ---
  registerReportRoutes(app, ctx);
  app.get('/dev/outbox', (req, res) => {
    if (config.whatsappMode !== 'simulate') throw new HttpError(404, 'El outbox de desarrollo solo existe en modo simulado.');
    const messages = ctx.notifier.getOutbox();
    res.json({ mode: config.whatsappMode, count: messages.length, messages });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.', message: 'Ruta no encontrada.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') err = new HttpError(400, 'El cuerpo de la solicitud no es JSON válido.');
    if (err && err.type === 'entity.too.large') err = new HttpError(413, 'La solicitud es demasiado grande.');
    const known = err instanceof HttpError;
    const status = known ? err.status : ((err && err.status >= 400 && err.status < 500) ? err.status : 500);
    if (!known && status >= 500) console.error('[Error]', err);
    const msg = known || status < 500 ? err.message : 'Error interno del servidor.';
    res.status(status).json({ error: msg, message: msg, ...((err && err.extra) || {}) });
  });

  const server = http.createServer(app);
  ctx.realtime.attach(server);

  function listen(port = config.port, host = config.host) {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        listeningPort = server.address().port;
        ctx.watchdog.start();
        resolve(listeningPort);
      });
    });
  }

  async function close() {
    await ctx.watchdog.stop();
    await ctx.realtime.close(); // cierra también el servidor HTTP
    store.flush();
    ctx.notifier.flush();
  }

  return { app, server, ctx, config, listen, close, get port() { return listeningPort; } };
}

module.exports = { createApp };
