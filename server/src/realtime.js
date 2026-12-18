'use strict';
// Socket.io: autenticación por token, salas por usuario, posiciones en vivo y "kayakers:update" con throttle.
const { Server } = require('socket.io');
const { HttpError } = require('./util');

function createRealtime(ctx) {
  const { config } = ctx;
  let io = null;
  const connected = new Map(); // userId -> nº de sockets
  const throttle = new Map(); // userId -> { last, timer, lastJson }

  const room = (userId) => `user:${userId}`;

  function attach(httpServer) {
    io = new Server(httpServer, { cors: { origin: '*' } });
    io.use((socket, next) => {
      const token = (socket.handshake.auth && socket.handshake.auth.token) || (socket.handshake.query && socket.handshake.query.token);
      const user = ctx.auth.userFromToken(token);
      if (!user) return next(new Error('Sesión inválida o expirada. Vuelve a iniciar sesión.'));
      socket.data.userId = user.id;
      next();
    });
    io.on('connection', (socket) => {
      const userId = socket.data.userId;
      socket.join(room(userId));
      connected.set(userId, (connected.get(userId) || 0) + 1);
      const trip = ctx.store.activeTripOf(userId);
      if (trip) socket.emit('trip:update', { trip: ctx.trips.serialize(trip) });
      socket.emit('kayakers:update', { kayakers: kayakersFor(userId) });

      socket.on('position', (payload, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          const user = ctx.store.getUser(userId);
          const p = payload || {};
          const trip = p.tripId ? ctx.trips.ownTrip(user, p.tripId) : ctx.store.activeTripOf(userId);
          if (!trip) throw new HttpError(404, 'No tienes un zarpe activo.');
          const r = ctx.trips.addPoints(trip, [p]);
          reply({ ok: r.accepted > 0 || r.rejected === 0, ...r });
        } catch (err) {
          reply({ ok: false, error: err.message });
        }
      });

      socket.on('disconnect', () => {
        const n = (connected.get(userId) || 1) - 1;
        if (n <= 0) {
          connected.delete(userId);
          const st = throttle.get(userId);
          if (st && st.timer) clearTimeout(st.timer);
          throttle.delete(userId);
        } else connected.set(userId, n);
      });
    });
    return io;
  }

  function kayakersFor(userId) {
    const center = ctx.trips.userPosition(userId);
    return ctx.trips.nearby({ center, radiusKm: config.nearbyRadiusKm, excludeUserId: userId });
  }

  function sendKayakers(userId) {
    const st = throttle.get(userId) || { last: 0, timer: null, lastJson: null };
    throttle.set(userId, st);
    st.timer = null;
    st.last = Date.now();
    const kayakers = kayakersFor(userId);
    const json = JSON.stringify(kayakers);
    if (json === st.lastJson) return;
    st.lastJson = json;
    emitToUser(userId, 'kayakers:update', { kayakers });
  }

  function scheduleKayakers(userId) {
    if (!connected.has(userId)) return;
    const st = throttle.get(userId) || { last: 0, timer: null, lastJson: null };
    throttle.set(userId, st);
    if (st.timer) return;
    const wait = st.last + config.kayakersThrottleMs - Date.now();
    if (wait <= 0) return sendKayakers(userId);
    st.timer = setTimeout(() => sendKayakers(userId), wait);
    if (st.timer.unref) st.timer.unref();
  }

  function scheduleAllKayakers() {
    for (const userId of connected.keys()) scheduleKayakers(userId);
  }

  function emitToUser(userId, event, payload) {
    if (io) io.to(room(userId)).emit(event, payload);
  }

  function emitTrip(trip) {
    emitToUser(trip.userId, 'trip:update', { trip: ctx.trips.serialize(trip) });
  }

  function close() {
    for (const st of throttle.values()) if (st.timer) clearTimeout(st.timer);
    throttle.clear();
    return new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));
  }

  return {
    attach, emitToUser, emitTrip, scheduleAllKayakers, kayakersFor, close,
    isConnected: (userId) => connected.has(userId),
    get io() { return io; },
  };
}

module.exports = { createRealtime };
