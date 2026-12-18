#!/usr/bin/env node
'use strict';
// Simulación de kayakistas de demostración: se conectan por la API REST + Socket.io (igual que la app)
// y se mueven cada 3 s cerca de un punto central para que veas a "otros" en el mapa en vivo.
//
// Uso:  npm run simulate                       (bahía de Quintero)
//       npm run simulate -- --lat -33.03 --lon -71.64
//       npm run simulate -- --emergency         (Demo Pedro no confirma y dispara la alerta)
//       npm run simulate -- --sos               (Demo Carla activa SOS a los ~20 s)
//       npm run simulate -- --no-llego          (Demo Juan confirma que vuelve y nunca llega)
//         Para que "no llegó" salte rápido, arranca el servidor con:
//         RETURN_GRACE_MINUTES=1 RETURN_CHECK_MINUTES_BEFORE=0.5 WATCHDOG_INTERVAL_MS=5000
// Opciones: --url http://localhost:4000  --emergency-minutes 1  --sos-seconds 20  --no-llego-minutes 1
//           --keep (no cerrar zarpes al salir). Las opciones se pueden combinar.
// Variables de entorno equivalentes: SIM_URL, SIM_LAT, SIM_LON
const { io } = require('socket.io-client');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

const port = process.env.PORT || 4000;
const BASE = String(arg('url', process.env.SIM_URL || `http://localhost:${port}`)).replace(/\/+$/, '');
const CENTER = {
  lat: Number(arg('lat', process.env.SIM_LAT || -32.7790)),
  lon: Number(arg('lon', process.env.SIM_LON || -71.5300)),
};
const EMERGENCY = !!arg('emergency', false);
const EMERGENCY_MIN = Number(arg('emergency-minutes', 1));
const SOS = !!arg('sos', false);
const SOS_SECONDS = Number(arg('sos-seconds', 20));
const NO_LLEGO = !!arg('no-llego', false);
const NO_LLEGO_MIN = Number(arg('no-llego-minutes', 1));
const KEEP = !!arg('keep', false);
const STEP_MS = 3000;
const MAX_RADIUS_M = 2500;

if (!Number.isFinite(CENTER.lat) || !Number.isFinite(CENTER.lon)) {
  console.error('❌ --lat / --lon no son números válidos.');
  process.exit(1);
}

const DEMOS = [
  { name: 'Demo Juan', email: 'demo.juan@kayakseguro.demo', noLlego: true },
  { name: 'Demo Carla', email: 'demo.carla@kayakseguro.demo', sos: true },
  { name: 'Demo Pedro', email: 'demo.pedro@kayakseguro.demo', emergency: true },
];
const PASSWORD = 'demo1234';

async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* sin JSON */ }
  return { status: res.status, body: json };
}

const hhmm = (iso) => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

// Desplaza un punto `dist` metros con rumbo `bearing` (grados)
function move(p, dist, bearing) {
  const R = 6371008.8;
  const b = bearing * Math.PI / 180;
  const dLat = (dist * Math.cos(b)) / R;
  const dLon = (dist * Math.sin(b)) / (R * Math.cos(p.lat * Math.PI / 180));
  return { lat: p.lat + dLat * 180 / Math.PI, lon: p.lon + dLon * 180 / Math.PI };
}
function distM(a, b) {
  const R = 6371008.8; const r = (d) => d * Math.PI / 180;
  const s = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function bearingTo(a, b) {
  const r = (d) => d * Math.PI / 180;
  const y = Math.sin(r(b.lon - a.lon)) * Math.cos(r(b.lat));
  const x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lon - a.lon));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

async function login(demo) {
  let r = await api('POST', '/api/auth/register', { body: { name: demo.name, email: demo.email, password: PASSWORD } });
  if (r.status === 409) r = await api('POST', '/api/auth/login', { body: { email: demo.email, password: PASSWORD } });
  if (r.status !== 200) throw new Error(`${demo.name}: no se pudo iniciar sesión (${r.status}) ${r.body && r.body.error}`);
  return r.body.token;
}

async function main() {
  let health;
  try {
    health = await api('GET', '/api/health');
  } catch (err) {
    console.error(`❌ No se pudo conectar al servidor en ${BASE}. ¿Está corriendo "npm start"? (${err.message})`);
    process.exit(1);
  }
  if (health.status !== 200) { console.error(`❌ ${BASE} no responde como servidor Kayak Seguro.`); process.exit(1); }
  if ((EMERGENCY || SOS || NO_LLEGO) && health.body.whatsappMode !== 'simulate') {
    console.error('❌ El servidor está en WHATSAPP_MODE=cloud: no se permiten --emergency, --sos ni --no-llego para no enviar mensajes reales. Usa WHATSAPP_MODE=simulate.');
    process.exit(1);
  }

  console.log(`🛶 Simulación Kayak Seguro → ${BASE}`);
  console.log(`   Centro: ${CENTER.lat.toFixed(5)}, ${CENTER.lon.toFixed(5)} · movimiento cada ${STEP_MS / 1000} s · Ctrl+C para terminar`);

  const kayakers = [];
  for (const demo of DEMOS) {
    const token = await login(demo);
    await api('PUT', '/api/me/contacts', { token, body: { contacts: [{ name: `Contacto de prueba de ${demo.name}`, phone: '+56900000000' }] } });
    const act = await api('GET', '/api/trips/active', { token });
    if (act.body && act.body.trip) await api('POST', `/api/trips/${act.body.trip.id}/arrive`, { token });

    const isEmergency = EMERGENCY && demo.emergency;
    const isSos = SOS && demo.sos;
    const isNoLlego = NO_LLEGO && demo.noLlego;
    const etaMs = Date.now() + (isEmergency ? EMERGENCY_MIN * 60000 : 3 * 3600000);
    const pos = move(CENTER, 300 + Math.random() * 1200, Math.random() * 360);
    const r = await api('POST', '/api/trips', { token, body: { eta: new Date(etaMs).toISOString(), lat: pos.lat, lon: pos.lon, accuracy: 5 } });
    if (r.status !== 200) throw new Error(`${demo.name}: no se pudo iniciar el zarpe: ${r.body && r.body.error}`);
    let trip = r.body.trip;
    console.log(`   ✔ ${demo.name} zarpó, arribo estimado ${hhmm(trip.eta)}${isEmergency ? '  ← NO confirmará (prueba de emergencia)' : ''}${isSos ? `  ← activará SOS en ~${SOS_SECONDS} s` : ''}`);
    if (isNoLlego) {
      const c = await api('POST', `/api/trips/${trip.id}/confirm`, { token, body: { newEta: new Date(Date.now() + NO_LLEGO_MIN * 60000).toISOString() } });
      if (c.status !== 200) throw new Error(`${demo.name}: no se pudo confirmar el regreso: ${c.body && c.body.error}`);
      trip = c.body.trip;
      console.log(`     ${demo.name} confirmó "voy de regreso" con llegada ${hhmm(trip.eta)} y NUNCA llegará: aviso "¿ya llegaste?" a las ${hhmm(trip.returnCheckAt)}, emergencia "no llegó" a las ${hhmm(trip.returnDeadline)}`);
    }
    if (isEmergency || isSos || isNoLlego) console.log(`     Informe: ${trip.reportUrl}`);

    const socket = io(BASE, { auth: { token }, transports: ['websocket'] });
    const k = { demo, token, trip, socket, pos, heading: Math.random() * 360, speed: 1 + Math.random() * 1.5, isEmergency, isSos, isNoLlego };
    socket.on('connect_error', (e) => console.log(`   ⚠️ ${demo.name}: error de conexión en tiempo real (${e.message})`));
    socket.on('trip:alarm', ({ trip: t, minutesLeft, kind }) => {
      if (kind === 'arrival_check') {
        console.log(`⏰ [${demo.name}] "¿Ya llegaste a tierra?": quedan ${minutesLeft} min para el plazo (${hhmm(t.returnDeadline)}).${isNoLlego ? ' No responde: al vencer el plazo se dispara la emergencia "no llegó".' : ' Extiende automáticamente.'}`);
      } else {
        console.log(`⏰ [${demo.name}] Alarma: quedan ${minutesLeft} min para el arribo (${hhmm(t.eta)}).${isEmergency ? ' No confirma: en la hora de arribo se dispara la emergencia.' : ' Confirma automáticamente.'}`);
      }
      if (!isEmergency && !isNoLlego && t.status !== 'emergency') api('POST', `/api/trips/${t.id}/confirm`, { token, body: { newEta: new Date(Date.now() + 3 * 3600000).toISOString() } });
    });
    socket.on('trip:update', ({ trip: t }) => {
      if (t.status !== k.trip.status) console.log(`   [${demo.name}] estado: ${k.trip.status} → ${t.status}`);
      k.trip = t;
    });
    const REASON = { no_confirmo: 'no confirmó su regreso', no_llego: 'confirmó que volvía y no llegó', sos: 'activó SOS', vuelco: 'posible vuelco' };
    socket.on('emergency:nearby', (p) => {
      console.log(`🚨 [${demo.name}] recibió aviso: ${p.userName} ${REASON[p.reason] || REASON.no_confirmo}. Última posición ${p.lastPosition ? p.lastPosition.utm.text : '—'} (a ${p.distanceKm ?? '?'} km). Informe: ${p.reportUrl}`);
    });
    socket.on('emergency:resolved', (p) => console.log(`✅ [${demo.name}] ${p.userName} ${p.reason === 'safe' ? 'está a salvo (falsa alarma)' : 'llegó a tierra'}.`));
    kayakers.push(k);
    if (isSos) {
      const tm = setTimeout(async () => {
        const sr = await api('POST', `/api/trips/${k.trip.id}/sos`, { token, body: { lat: k.pos.lat, lon: k.pos.lon, kind: 'manual', note: 'SOS de demostración' } }).catch((e) => ({ status: 0, body: { error: e.message } }));
        if (sr.status === 200) console.log(`🆘 [${demo.name}] activó SOS. Avisos a cercanos y WhatsApp simulado en ${BASE}/dev/outbox · Informe: ${sr.body.trip.reportUrl}`);
        else console.log(`   ⚠️ [${demo.name}] no se pudo activar el SOS (${sr.status}) ${sr.body && sr.body.error}`);
      }, SOS_SECONDS * 1000);
      if (tm.unref) tm.unref();
    }
  }
  if (NO_LLEGO && Number(health.body.returnGraceMinutes) > 5) {
    console.log(`\n   ⚠️ El servidor tiene RETURN_GRACE_MINUTES=${health.body.returnGraceMinutes}: la emergencia "no llegó" tardará ~${NO_LLEGO_MIN + Number(health.body.returnGraceMinutes)} min.`);
    console.log('      Para verla en ~2 min arranca el servidor con RETURN_GRACE_MINUTES=1 RETURN_CHECK_MINUTES_BEFORE=0.5 WATCHDOG_INTERVAL_MS=5000');
  }
  if (EMERGENCY) {
    console.log(`\n   Prueba de emergencia: la alarma de Demo Pedro salta en la próxima pasada del vigilante (la hora de arribo ya está dentro de los ${health.body.alarmMinutesBefore} min de aviso)`);
    console.log(`   y la emergencia ~${EMERGENCY_MIN} min después (hora de arribo + ESCALATION_GRACE_MINUTES). Mensajes en ${BASE}/dev/outbox\n`);
  }

  const timer = setInterval(() => {
    for (const k of kayakers) {
      if (k.trip.status === 'arrived') continue;
      k.heading += (Math.random() - 0.5) * 50;
      if (distM(CENTER, k.pos) > MAX_RADIUS_M) k.heading = bearingTo(k.pos, CENTER) + (Math.random() - 0.5) * 40;
      k.pos = move(k.pos, k.speed * STEP_MS / 1000 * 3, k.heading); // x3 para que se note en el mapa
      const point = { tripId: k.trip.id, lat: k.pos.lat, lon: k.pos.lon, accuracy: 4 + Math.random() * 6, speed: k.speed, heading: ((k.heading % 360) + 360) % 360, t: new Date().toISOString() };
      if (k.socket.connected) k.socket.emit('position', point);
      else api('POST', `/api/trips/${k.trip.id}/positions`, { token: k.token, body: { points: [point] } }).catch(() => {});
    }
  }, STEP_MS);

  let stopping = false;
  process.on('SIGINT', async () => {
    if (stopping) process.exit(0);
    stopping = true;
    clearInterval(timer);
    if (!KEEP) {
      console.log('\nCerrando zarpes de demostración (marcando llegada a tierra)…');
      for (const k of kayakers) {
        try { await api('POST', `/api/trips/${k.trip.id}/arrive`, { token: k.token }); } catch { /* nada */ }
      }
    }
    for (const k of kayakers) k.socket.disconnect();
    console.log('Simulación terminada.');
    process.exit(0);
  });
}

main().catch((err) => { console.error('❌', err.message); process.exit(1); });
