'use strict';
// Vigilante del servidor: revisa los zarpes cada WATCHDOG_INTERVAL_MS (15 s por defecto).
// Funciona aunque el celular se moje o se apague, porque corre en el servidor.
// Reglas (ver CONTRACT.md):
//  1. 'active' y ahora >= eta - ALARM_MINUTES_BEFORE  -> 'alarm' + evento trip:alarm al usuario
//  2. 'alarm'  y ahora >= eta + ESCALATION_GRACE_MINUTES -> 'emergency' (motivo 'no_confirmo') + emergency:nearby
//     a kayakistas a <= NEARBY_RADIUS_KM + WhatsApp a cada contacto (una sola vez por emergencia)
//  3. v2: 'returning' (confirmó que vuelve) tiene un plazo returnDeadline = eta + RETURN_GRACE_MINUTES:
//     - ahora >= returnCheckAt -> trip:alarm {kind:'arrival_check'} una sola vez ("¿Ya llegaste a tierra?")
//     - ahora >= returnDeadline sin llegada -> 'emergency' con motivo 'no_llego'
//  4. SOS / vuelco (POST /sos) escalan de inmediato con motivo 'sos' / 'vuelco'.
//  5. 'emergency' se mantiene hasta "arrive" (aviso "llegó bien") o "safe" (falsa alarma, el zarpe sigue).
const { formatTime } = require('./util');

const REASON_LOG = {
  no_confirmo: (t) => `no confirmó su regreso (debía llegar a las ${formatTime(t.eta)})`,
  no_llego: (t) => `confirmó que volvía pero no marcó su llegada (plazo ${formatTime(t.returnDeadline)})`,
  sos: () => 'activó SOS',
  vuelco: () => 'posible vuelco detectado',
};

function createWatchdog(ctx, { now } = {}) {
  const { config, store } = ctx;
  const clock = now || ctx.now;
  let timer = null;
  let running = null;
  const say = (...a) => { if (!config.quiet) console.log(...a); };
  const iso = () => new Date(clock()).toISOString();

  function minutesUntil(isoTime) {
    return Math.max(0, Math.ceil((Date.parse(isoTime) - clock()) / 60000));
  }

  function raiseAlarm(trip) {
    trip.status = 'alarm';
    trip.alarmTriggeredAt = iso();
    ctx.trips.log(trip, 'alarma');
    store.putTrip(trip);
    const payload = { trip: ctx.trips.serialize(trip), minutesLeft: minutesUntil(trip.eta), kind: 'confirm' };
    ctx.realtime.emitToUser(trip.userId, 'trip:alarm', payload);
    ctx.realtime.emitTrip(trip);
    say(`[Vigilante] ⏰ Alarma para ${trip.userName}: quedan ${payload.minutesLeft} min para su hora de arribo (${formatTime(trip.eta)}). Esperando confirmación…`);
  }

  // "¿Ya llegaste a tierra?": una sola vez por plazo de llegada.
  function arrivalCheck(trip) {
    if (trip.arrivalCheckAt) return;
    trip.arrivalCheckAt = iso();
    ctx.trips.log(trip, 'aviso ¿ya llegaste?');
    store.putTrip(trip);
    const payload = { trip: ctx.trips.serialize(trip), minutesLeft: minutesUntil(trip.returnDeadline), kind: 'arrival_check' };
    ctx.realtime.emitToUser(trip.userId, 'trip:alarm', payload);
    ctx.realtime.emitTrip(trip);
    say(`[Vigilante] ⏰ ${trip.userName}: ¿ya llegó a tierra? Quedan ${payload.minutesLeft} min para el plazo (${formatTime(trip.returnDeadline)}).`);
  }

  // Declara emergencia y avisa a cercanos + contactos. Idempotente por emergencia
  // (notifications.emergencySentAt se guarda en disco ANTES de mandar nada; solo "safe" lo limpia).
  async function escalate(trip, reason = 'no_confirmo') {
    trip.notifications ||= {};
    if (trip.notifications.emergencySentAt) return false;
    trip.status = 'emergency';
    trip.emergencyReason = reason;
    trip.emergencyAt = iso();
    trip.notifications.emergencySentAt = trip.emergencyAt;
    trip.emergencies ||= [];
    trip.emergencies.push({ reason, at: trip.emergencyAt, resolvedAt: null, resolvedBy: null });
    ctx.trips.log(trip, 'emergencia', { reason });
    store.putTrip(trip);
    store.flush(); // que quede registrado antes de mandar mensajes, para no repetirlos si el servidor cae
    say(`[Vigilante] 🚨 EMERGENCIA: ${trip.userName} ${(REASON_LOG[reason] || REASON_LOG.no_confirmo)(trip)}.`);
    ctx.realtime.emitTrip(trip);
    ctx.realtime.scheduleAllKayakers();

    const reportUrl = ctx.trips.reportUrl(trip);
    const lp = trip.lastPosition || trip.startPosition;

    // Aviso a kayakistas cercanos con zarpe activo
    const recipients = lp
      ? ctx.trips.nearby({ center: { lat: lp.lat, lon: lp.lon }, radiusKm: config.nearbyRadiusKm, excludeUserId: trip.userId })
          .map((k) => ({ userId: k.userId, name: k.name, distanceKm: k.distanceKm, connected: ctx.realtime.isConnected(k.userId) }))
      : [];
    const nearbyText = ctx.notifier.nearbyText(trip, reportUrl);
    const nearbyPayload = {
      tripId: trip.id,
      userName: trip.userName,
      lastPosition: lp ? { lat: lp.lat, lon: lp.lon, t: lp.t || null, utm: lp.utm } : null,
      reportUrl,
      eta: trip.eta,
      reason,
      sos: reason === 'sos' || reason === 'vuelco' ? trip.sos || null : null,
      text: nearbyText,
    };
    for (const r of recipients) {
      ctx.realtime.emitToUser(r.userId, 'emergency:nearby', { ...nearbyPayload, distanceKm: r.distanceKm });
    }
    trip.notifications.nearbyUserIds = [...new Set([...(trip.notifications.nearbyUserIds || []), ...recipients.map((r) => r.userId)])];
    trip.notifications.lastNearbyUserIds = recipients.map((r) => r.userId);
    store.putTrip(trip);
    ctx.notifier.recordNearby(trip, recipients, reportUrl);

    // WhatsApp a contactos de emergencia
    const contacts = store.getContacts(trip.userId);
    if (!contacts.length) {
      say(`[Vigilante] ⚠️ ${trip.userName} no tiene contactos de emergencia registrados: no se envió WhatsApp.`);
    }
    const results = await ctx.notifier.sendEmergency(trip, contacts, reportUrl);
    trip.notifications.emergencyResults = results.map((r) => ({ to: r.to, status: r.status, error: r.error || null }));
    store.putTrip(trip);
    return true;
  }

  // Falsa alarma: "estoy a salvo, sigo en el mar". Avisa a contactos y a los cercanos que recibieron la alerta.
  async function resolveSafe(trip) {
    trip.notifications ||= {};
    const at = iso();
    const ep = (trip.emergencies || []).filter((e) => !e.resolvedAt).pop();
    if (ep) { ep.resolvedAt = at; ep.resolvedBy = 'safe'; }
    const notified = trip.notifications.lastNearbyUserIds || trip.notifications.nearbyUserIds || [];
    // Se limpia para que, si vuelve a haber una emergencia en este zarpe, se avise de nuevo.
    trip.notifications.emergencySentAt = null;
    trip.notifications.lastSafeAt = at;
    store.putTrip(trip);
    store.flush();
    say(`[Vigilante] ✅ ${trip.userName} está a salvo (falsa alarma). Nueva hora de arribo ${formatTime(trip.eta)}.`);
    const payload = { tripId: trip.id, userName: trip.userName, reason: 'safe', eta: trip.eta };
    for (const userId of notified) ctx.realtime.emitToUser(userId, 'emergency:resolved', payload);
    ctx.notifier.recordResolvedNearby(trip, notified, 'safe');
    const results = await ctx.notifier.sendSafe(trip, store.getContacts(trip.userId));
    trip.notifications.safeResults = results.map((r) => ({ to: r.to, status: r.status, error: r.error || null }));
    store.putTrip(trip);
  }

  async function resolveEmergency(trip) {
    trip.notifications ||= {};
    if (trip.notifications.followupSentAt) return;
    trip.notifications.followupSentAt = iso();
    const ep = (trip.emergencies || []).filter((e) => !e.resolvedAt).pop();
    if (ep) { ep.resolvedAt = trip.notifications.followupSentAt; ep.resolvedBy = 'arrived'; }
    store.putTrip(trip);
    store.flush();
    say(`[Vigilante] ✅ ${trip.userName} llegó a tierra después de la alerta. Avisando a sus contactos.`);
    for (const userId of trip.notifications.nearbyUserIds || []) {
      ctx.realtime.emitToUser(userId, 'emergency:resolved', { tripId: trip.id, userName: trip.userName, arrivedAt: trip.arrivedAt, reason: 'arrived' });
    }
    await ctx.notifier.sendFollowup(trip, store.getContacts(trip.userId));
  }

  async function runTick() {
    const t = clock();
    for (const trip of store.allTrips()) {
      try {
        const eta = Date.parse(trip.eta);
        if (trip.status === 'active' && t >= eta - config.alarmMinutesBefore * 60000) raiseAlarm(trip);
        if (trip.status === 'alarm' && t >= eta + config.escalationGraceMinutes * 60000) await escalate(trip, 'no_confirmo');
        if (trip.status === 'returning' && !trip.returnDeadline && trip.eta) {
          // Zarpe confirmado con la versión 1 (sin plazo): se le asigna eta + RETURN_GRACE_MINUTES.
          const dl = eta + config.returnGraceMinutes * 60000;
          trip.returnDeadline = new Date(dl).toISOString();
          trip.returnCheckAt = new Date(dl - config.returnCheckMinutesBefore * 60000).toISOString();
          store.putTrip(trip);
        }
        if (trip.status === 'returning' && trip.returnDeadline) {
          if (!trip.arrivalCheckAt && trip.returnCheckAt && t >= Date.parse(trip.returnCheckAt) && t < Date.parse(trip.returnDeadline)) arrivalCheck(trip);
          if (t >= Date.parse(trip.returnDeadline)) await escalate(trip, 'no_llego');
        }
      } catch (err) {
        console.error(`[Vigilante] Error revisando zarpe ${trip.id}: ${err.stack || err.message}`);
      }
    }
  }

  // Exportado para pruebas: una pasada del vigilante (no se solapan).
  function tick() {
    if (!running) running = runTick().finally(() => { running = null; });
    return running;
  }

  function start() {
    if (timer || !(config.watchdogIntervalMs > 0)) return;
    timer = setInterval(() => { tick(); }, config.watchdogIntervalMs);
    if (timer.unref) timer.unref();
    tick();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    return running || Promise.resolve();
  }

  return { tick, start, stop, escalate, resolveSafe, resolveEmergency };
}

module.exports = { createWatchdog };
