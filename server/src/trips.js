'use strict';
// Lógica de zarpes: inicio, posiciones, confirmación, llegada, kayakistas cercanos.
const { HttpError, newId, randomKey, utmInfo, distanceKm, parseLatLon, isNum, trackLengthMeters } = require('./util');

const AT_SEA = new Set(['active', 'alarm', 'returning', 'emergency']);
const MAX_ETA_MS = 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;
const MAX_WEATHER_BYTES = 20000;
const SOS_KINDS = new Set(['manual', 'vuelco']);

function createTrips(ctx) {
  const { config, store } = ctx;
  const nowMs = () => ctx.now();
  const nowIso = () => new Date(nowMs()).toISOString();

  function reportUrl(trip) {
    return `${ctx.baseUrl()}/report/${encodeURIComponent(trip.id)}?k=${encodeURIComponent(trip.reportKey)}`;
  }

  function serialize(trip, { includeTrack = true } = {}) {
    if (!trip) return null;
    const out = {
      id: trip.id,
      userId: trip.userId,
      userName: trip.userName,
      status: trip.status,
      departedAt: trip.departedAt,
      eta: trip.eta,
      alarmAt: trip.alarmAt,
      alarmTriggeredAt: trip.alarmTriggeredAt || null,
      confirmedAt: trip.confirmedAt || null,
      arrivedAt: trip.arrivedAt || null,
      emergencyAt: trip.emergencyAt || null,
      startPosition: trip.startPosition || null,
      lastPosition: trip.lastPosition || null,
      pointCount: trip.track.length,
      reportKey: trip.reportKey,
      reportUrl: reportUrl(trip),
      alarmMinutesBefore: config.alarmMinutesBefore,
      // v2
      emergencyReason: trip.emergencyReason || null,
      returnDeadline: trip.returnDeadline || null,
      returnCheckAt: trip.returnCheckAt || null,
      arrivalCheckAt: trip.arrivalCheckAt || null,
      sos: trip.sos || null,
      safeAt: trip.safeAt || null,
      lastSeenAt: trip.lastSeenAt || null,
      weatherAtDeparture: trip.weatherAtDeparture || null,
      catchCount: store.countCatches(trip.id),
    };
    if (includeTrack) out.track = trip.track;
    return out;
  }

  function parseEta(value, field = 'eta') {
    if (value === undefined || value === null || value === '') {
      throw new HttpError(400, 'Debes indicar la hora estimada de arribo a tierra (eta).');
    }
    const ms = typeof value === 'number' ? value : Date.parse(String(value));
    if (!Number.isFinite(ms)) throw new HttpError(400, `La hora estimada de arribo (${field}) no es una fecha válida. Usa formato ISO, ej. 2026-12-18T19:30:00Z.`);
    if (ms <= nowMs()) throw new HttpError(400, 'La hora estimada de arribo debe ser en el futuro.');
    if (ms - nowMs() > MAX_ETA_MS) throw new HttpError(400, 'La hora estimada de arribo no puede ser más de 24 horas desde ahora.');
    return ms;
  }

  function setEta(trip, etaMs) {
    trip.eta = new Date(etaMs).toISOString();
    trip.alarmAt = new Date(etaMs - config.alarmMinutesBefore * 60000).toISOString();
  }

  // Plazo de llegada cuando confirmó que vuelve: (newEta || eta) + RETURN_GRACE_MINUTES.
  // Si confirma cuando la eta ya pasó (solo posible con ESCALATION_GRACE_MINUTES > 0), se cuenta desde ahora.
  function setReturnDeadline(trip, baseMs) {
    const deadline = Math.max(baseMs, nowMs()) + config.returnGraceMinutes * 60000;
    trip.returnDeadline = new Date(deadline).toISOString();
    trip.returnCheckAt = new Date(deadline - config.returnCheckMinutesBefore * 60000).toISOString();
    trip.arrivalCheckAt = null; // el aviso "¿ya llegaste?" puede volver a sonar con el nuevo plazo
  }

  function parseWeather(w) {
    if (w === undefined || w === null) return null;
    if (typeof w !== 'object' || Array.isArray(w)) throw new HttpError(400, 'El pronóstico (weather) debe ser un objeto, tal como lo entrega /api/weather.');
    let json;
    try { json = JSON.stringify(w); } catch { throw new HttpError(400, 'El pronóstico (weather) no es válido.'); }
    if (Buffer.byteLength(json, 'utf8') > MAX_WEATHER_BYTES) throw new HttpError(400, 'El pronóstico (weather) es demasiado grande (máximo 20 KB).');
    return JSON.parse(json);
  }

  function log(trip, event, extra) {
    trip.history ||= [];
    trip.history.push({ t: nowIso(), event, ...(extra || {}) });
  }

  function normalizePoint(p) {
    if (!p || typeof p !== 'object') return null;
    const ll = parseLatLon(p.lat, p.lon);
    if (!ll) return null;
    let tMs;
    if (p.t === undefined || p.t === null || p.t === '') tMs = nowMs();
    else tMs = typeof p.t === 'number' ? p.t : Date.parse(String(p.t));
    if (!Number.isFinite(tMs)) return null;
    if (tMs > nowMs() + MAX_FUTURE_SKEW_MS) return null;
    const opt = (v) => (isNum(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null));
    return {
      lat: ll.lat, lon: ll.lon, t: new Date(tMs).toISOString(),
      accuracy: opt(p.accuracy), speed: opt(p.speed), heading: opt(p.heading),
    };
  }

  function makeLastPosition(pt) {
    const u = utmInfo(pt.lat, pt.lon);
    return { lat: pt.lat, lon: pt.lon, t: pt.t, accuracy: pt.accuracy, speed: pt.speed, heading: pt.heading, utm: u, utmText: u.text };
  }

  // Agrega puntos al track (dedupe por t, ordenado). Devuelve cuántos se aceptaron.
  function addPoints(trip, rawPoints) {
    if (!Array.isArray(rawPoints)) throw new HttpError(400, 'Envía los puntos como {points:[{lat, lon, accuracy, speed, heading, t}]}.');
    if (rawPoints.length > 10000) throw new HttpError(400, 'Demasiados puntos en un solo envío (máximo 10000).');
    const byT = new Map(trip.track.map((p) => [Date.parse(p.t), p]));
    let accepted = 0; let rejected = 0;
    for (const raw of rawPoints) {
      const p = normalizePoint(raw);
      if (!p) { rejected++; continue; }
      const k = Date.parse(p.t);
      if (!byT.has(k)) accepted++;
      byT.set(k, p);
    }
    if (accepted) {
      trip.track = [...byT.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      const last = trip.track[trip.track.length - 1];
      trip.lastSeenAt = last.t;
      if (!trip.lastPosition || Date.parse(last.t) >= Date.parse(trip.lastPosition.t)) {
        trip.lastPosition = makeLastPosition(last);
        const user = store.getUser(trip.userId);
        if (user) { user.lastKnownPosition = { lat: last.lat, lon: last.lon, t: last.t }; store.putUser(user); }
      }
      store.putTrip(trip);
      if (AT_SEA.has(trip.status)) ctx.realtime.scheduleAllKayakers();
    }
    return { accepted, rejected };
  }

  function ownTrip(user, tripId) {
    const trip = store.getTrip(tripId);
    if (!trip || trip.userId !== user.id) throw new HttpError(404, 'Zarpe no encontrado.');
    return trip;
  }

  function startTrip(user, body = {}) {
    const existing = store.activeTripOf(user.id);
    if (existing) throw new HttpError(409, 'Ya tienes un zarpe activo. Marca tu llegada a tierra antes de iniciar otro.', { trip: serialize(existing) });
    const etaMs = parseEta(body.eta);
    const weatherAtDeparture = parseWeather(body.weather);
    let start = null;
    if (body.lat !== undefined || body.lon !== undefined) {
      start = parseLatLon(body.lat, body.lon);
      if (!start) throw new HttpError(400, 'Las coordenadas de zarpe (lat, lon) no son válidas.');
    }
    const trip = {
      id: newId('trp'), userId: user.id, userName: user.name, status: 'active',
      departedAt: nowIso(), eta: null, alarmAt: null, confirmedAt: null, arrivedAt: null, emergencyAt: null,
      alarmTriggeredAt: null, startPosition: null, lastPosition: null, track: [], reportKey: randomKey(),
      notifications: {}, history: [],
      emergencyReason: null, returnDeadline: null, returnCheckAt: null, arrivalCheckAt: null,
      sos: null, safeAt: null, lastSeenAt: null, weatherAtDeparture, emergencies: [],
    };
    setEta(trip, etaMs);
    log(trip, 'zarpe');
    store.putTrip(trip);
    if (start) {
      const p = normalizePoint({ ...start, accuracy: body.accuracy, t: nowMs() });
      trip.startPosition = { lat: p.lat, lon: p.lon, t: p.t, utm: utmInfo(p.lat, p.lon) };
      addPoints(trip, [p]);
    }
    ctx.realtime.emitTrip(trip);
    ctx.realtime.scheduleAllKayakers();
    return trip;
  }

  // "Estoy bien, voy de regreso". v2: siempre queda en 'returning' (nunca vuelve a 'active').
  function confirm(trip, body = {}) {
    if (trip.status === 'arrived') throw new HttpError(409, 'Este zarpe ya está cerrado (llegaste a tierra).');
    if (trip.status === 'emergency') {
      throw new HttpError(409, 'La alerta de emergencia ya se envió a tus contactos. Si estás a salvo y sigues en el mar usa "Estoy a salvo"; cuando estés en tierra marca "Llegué a tierra".');
    }
    const hasNewEta = body.newEta !== undefined && body.newEta !== null && body.newEta !== '';
    const newEtaMs = hasNewEta ? parseEta(body.newEta, 'newEta') : null;
    const wasReturning = trip.status === 'returning';
    if (!wasReturning) trip.confirmedAt = nowIso();
    if (hasNewEta) setEta(trip, newEtaMs);
    if (!wasReturning || hasNewEta) setReturnDeadline(trip, hasNewEta ? newEtaMs : Date.parse(trip.eta));
    trip.status = 'returning';
    if (wasReturning && hasNewEta) log(trip, 'extendió plazo de llegada', { eta: trip.eta, returnDeadline: trip.returnDeadline });
    else if (wasReturning) log(trip, 'confirmó de nuevo');
    else log(trip, hasNewEta ? 'confirmó regreso con nueva hora' : 'confirmó regreso', { eta: trip.eta, returnDeadline: trip.returnDeadline });
    store.putTrip(trip);
    ctx.realtime.emitTrip(trip);
    ctx.realtime.scheduleAllKayakers();
    return trip;
  }

  // SOS manual o vuelco detectado por la app: emergencia inmediata.
  async function sos(trip, body = {}) {
    if (trip.status === 'arrived') throw new HttpError(409, 'Este zarpe ya está cerrado (llegaste a tierra). Si tienes una emergencia llama a la Armada al 137.');
    const kind = body.kind === undefined || body.kind === null || body.kind === '' ? 'manual' : String(body.kind);
    if (!SOS_KINDS.has(kind)) throw new HttpError(400, "kind debe ser 'manual' o 'vuelco'.");
    let note = body.note === undefined || body.note === null ? null : String(body.note).trim();
    if (note && note.length > 300) throw new HttpError(400, 'La nota del SOS es demasiado larga (máximo 300 caracteres).');
    if (!note) note = null;
    let pos = null;
    if (body.lat !== undefined || body.lon !== undefined) {
      pos = parseLatLon(body.lat, body.lon);
      if (!pos) throw new HttpError(400, 'Las coordenadas del SOS (lat, lon) no son válidas.');
      addPoints(trip, [{ ...pos, accuracy: body.accuracy, t: nowMs() }]);
    }
    if (trip.status === 'emergency') {
      // Ya se avisó: no se repiten los envíos. Se guarda el SOS si la emergencia vino por otro motivo.
      if (!trip.sos) {
        const lp = pos || trip.lastPosition;
        trip.sos = { at: nowIso(), lat: lp ? lp.lat : null, lon: lp ? lp.lon : null, kind, note };
        log(trip, 'sos durante emergencia', { kind });
        store.putTrip(trip);
        ctx.realtime.emitTrip(trip);
      }
      return trip;
    }
    const lp = pos || trip.lastPosition;
    trip.sos = { at: nowIso(), lat: lp ? lp.lat : null, lon: lp ? lp.lon : null, kind, note };
    log(trip, kind === 'vuelco' ? 'posible vuelco' : 'sos', { lat: trip.sos.lat, lon: trip.sos.lon });
    store.putTrip(trip);
    await ctx.watchdog.escalate(trip, kind === 'vuelco' ? 'vuelco' : 'sos');
    return trip;
  }

  // "Estoy a salvo, sigo en el mar" (falsa alarma): solo desde 'emergency', con nueva eta obligatoria.
  async function safe(trip, body = {}) {
    if (trip.status !== 'emergency') throw new HttpError(409, 'Solo puedes marcar "Estoy a salvo" cuando hay una emergencia activa.');
    const etaMs = parseEta(body.eta);
    setEta(trip, etaMs);
    trip.alarmTriggeredAt = null;
    if (trip.confirmedAt) {
      trip.status = 'returning';
      setReturnDeadline(trip, etaMs);
    } else {
      trip.status = 'active';
    }
    trip.safeAt = nowIso();
    log(trip, 'a salvo (falsa alarma)', { eta: trip.eta });
    store.putTrip(trip);
    await ctx.watchdog.resolveSafe(trip);
    ctx.realtime.emitTrip(trip);
    ctx.realtime.scheduleAllKayakers();
    return trip;
  }

  async function arrive(trip) {
    if (trip.status === 'arrived') return trip;
    const wasEmergency = trip.status === 'emergency' || !!trip.emergencyAt;
    trip.status = 'arrived';
    trip.arrivedAt = nowIso();
    log(trip, 'llegó a tierra');
    store.putTrip(trip);
    ctx.realtime.emitTrip(trip);
    ctx.realtime.scheduleAllKayakers();
    if (wasEmergency) await ctx.watchdog.resolveEmergency(trip);
    return trip;
  }

  function activeKayakers() {
    return store.allTrips()
      .filter((t) => AT_SEA.has(t.status) && t.lastPosition)
      .map((t) => ({
        userId: t.userId, name: t.userName, tripId: t.id,
        lat: t.lastPosition.lat, lon: t.lastPosition.lon, t: t.lastPosition.t,
        accuracy: t.lastPosition.accuracy, status: t.status,
      }));
  }

  function userPosition(userId) {
    const trip = store.activeTripOf(userId);
    if (trip && trip.lastPosition) return { lat: trip.lastPosition.lat, lon: trip.lastPosition.lon };
    const u = store.getUser(userId);
    return u && u.lastKnownPosition ? { lat: u.lastKnownPosition.lat, lon: u.lastKnownPosition.lon } : null;
  }

  // Kayakistas en el mar dentro del radio del centro (sin centro: todos). Excluye al propio usuario.
  function nearby({ center, radiusKm = config.nearbyRadiusKm, excludeUserId } = {}) {
    return activeKayakers()
      .filter((k) => k.userId !== excludeUserId)
      .map((k) => (center ? { ...k, distanceKm: Math.round(distanceKm(center, k) * 1000) / 1000 } : k))
      .filter((k) => !center || k.distanceKm <= radiusKm)
      .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  }

  // Historial propio (más nuevos primero)
  function history(user, limitRaw) {
    let limit = 20;
    if (limitRaw !== undefined) {
      limit = Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, 'limit debe ser un número entero entre 1 y 200.');
    }
    return store.tripsOf(user.id)
      .sort((a, b) => Date.parse(b.departedAt) - Date.parse(a.departedAt))
      .slice(0, limit)
      .map((t) => {
        const endMs = t.arrivedAt ? Date.parse(t.arrivedAt) : nowMs();
        return {
          id: t.id, departedAt: t.departedAt, arrivedAt: t.arrivedAt || null, status: t.status,
          distanceKm: Math.round(trackLengthMeters(t.track || []) / 10) / 100,
          durationMin: Math.max(0, Math.round((endMs - Date.parse(t.departedAt)) / 60000)),
          catchCount: store.countCatches(t.id),
          emergencyReason: t.emergencyReason || null,
        };
      });
  }

  return { serialize, reportUrl, startTrip, addPoints, confirm, sos, safe, arrive, ownTrip, nearby, userPosition, activeKayakers, history, AT_SEA, log, parseEta };
}

module.exports = { createTrips, AT_SEA };
