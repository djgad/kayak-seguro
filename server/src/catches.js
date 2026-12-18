'use strict';
// Bitácora de pesca: privada del usuario. Nunca se comparte con otros kayakistas,
// ni va en kayakers:update, emergency:nearby, el informe para la Gobernación ni los WhatsApp.
const { HttpError, newId, parseLatLon, utmInfo, isNum } = require('./util');

const MAX_PER_TRIP = 500;
const MAX_SPECIES = 60;
const MAX_NOTE = 500;
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;

function createCatches(ctx) {
  const { store } = ctx;

  function optNumber(v, label, max) {
    if (v === undefined || v === null || v === '') return null;
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
    if (!isNum(n)) throw new HttpError(400, `${label} debe ser un número.`);
    if (n < 0) throw new HttpError(400, `${label} no puede ser negativo.`);
    if (n > max) throw new HttpError(400, `${label} es demasiado grande (máximo ${max}).`);
    return n;
  }

  function serialize(c) {
    return {
      id: c.id, tripId: c.tripId, userId: c.userId, species: c.species, sizeCm: c.sizeCm, weightKg: c.weightKg,
      released: c.released, note: c.note, lat: c.lat, lon: c.lon, t: c.t, utmText: c.utmText, createdAt: c.createdAt,
    };
  }

  function add(user, trip, body = {}) {
    const species = String(body.species ?? '').trim();
    if (!species) throw new HttpError(400, 'Indica la especie (species).');
    if (species.length > MAX_SPECIES) throw new HttpError(400, `El nombre de la especie es demasiado largo (máximo ${MAX_SPECIES} caracteres).`);
    const sizeCm = optNumber(body.sizeCm, 'El largo (sizeCm)', 1000);
    const weightKg = optNumber(body.weightKg, 'El peso (weightKg)', 1000);
    if (body.released !== undefined && body.released !== null && typeof body.released !== 'boolean') throw new HttpError(400, 'released debe ser true o false.');
    let note = body.note === undefined || body.note === null ? null : String(body.note).trim();
    if (note && note.length > MAX_NOTE) throw new HttpError(400, `La nota es demasiado larga (máximo ${MAX_NOTE} caracteres).`);
    if (!note) note = null;

    let pos = null;
    if (body.lat !== undefined || body.lon !== undefined) {
      pos = parseLatLon(body.lat, body.lon);
      if (!pos) throw new HttpError(400, 'Las coordenadas de la captura (lat, lon) no son válidas.');
    } else if (trip.lastPosition) {
      pos = { lat: trip.lastPosition.lat, lon: trip.lastPosition.lon };
    }

    let tMs = ctx.now();
    if (body.t !== undefined && body.t !== null && body.t !== '') {
      tMs = typeof body.t === 'number' ? body.t : Date.parse(String(body.t));
      if (!Number.isFinite(tMs)) throw new HttpError(400, 'La hora de la captura (t) no es válida. Usa formato ISO.');
      if (tMs > ctx.now() + MAX_FUTURE_SKEW_MS) throw new HttpError(400, 'La hora de la captura no puede estar en el futuro.');
    }
    if (store.countCatches(trip.id) >= MAX_PER_TRIP) throw new HttpError(400, `Máximo ${MAX_PER_TRIP} capturas por zarpe.`);

    const c = {
      id: newId('cap'), tripId: trip.id, userId: user.id, species, sizeCm, weightKg,
      released: body.released === true, note,
      lat: pos ? pos.lat : null, lon: pos ? pos.lon : null, t: new Date(tMs).toISOString(),
      utmText: pos ? utmInfo(pos.lat, pos.lon).text : null,
      createdAt: new Date(ctx.now()).toISOString(),
    };
    store.putCatch(c);
    ctx.realtime.emitTrip(trip); // catchCount cambió (solo lo recibe el dueño)
    return c;
  }

  function ofTrip(trip) {
    return store.catchesOfTrip(trip.id).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  }

  function ofUser(user, limitRaw) {
    let limit = 200;
    if (limitRaw !== undefined) {
      limit = Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, 'limit debe ser un número entero entre 1 y 1000.');
    }
    return store.catchesOfUser(user.id).sort((a, b) => Date.parse(b.t) - Date.parse(a.t)).slice(0, limit);
  }

  function remove(user, catchId) {
    const c = store.getCatch(catchId);
    if (!c) throw new HttpError(404, 'Captura no encontrada.');
    if (c.userId !== user.id) throw new HttpError(403, 'Esta captura no es tuya.');
    store.deleteCatch(c.id);
    const trip = store.getTrip(c.tripId);
    if (trip) ctx.realtime.emitTrip(trip);
  }

  return { add, ofTrip, ofUser, remove, serialize };
}

module.exports = { createCatches };
