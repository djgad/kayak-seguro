// Versión para desplegar de report.mjs: sólo informe en texto y GPX (en *.supabase.co el HTML se ve como texto).
// Supabase reescribe text/html a text/plain en GET sobre *.supabase.co; por eso esta versión entrega sólo texto y GPX.
import { escapeXml, formatDateTime, formatTime, utmInfo, trackLengthMeters, TZ, CORS } from './format.mjs';

const STATUS_ES = {
  active: 'En el mar (activo)',
  alarm: 'Alarma: sin confirmar regreso',
  returning: 'Confirmó que viene de regreso',
  emergency: 'EMERGENCIA',
  arrived: 'Llegó a tierra',
};

const REASON_ES = {
  no_confirmo: 'No confirmó su regreso antes de la hora estimada de arribo',
  no_llego: 'Confirmó que volvía, pero no marcó su llegada a tierra dentro del plazo',
  sos: 'Activó el botón SOS',
  vuelco: 'Posible vuelco detectado por el teléfono (SOS automático)',
};

const RISK_ES = { ok: 'Condiciones aceptables', precaucion: 'Precaución', no_recomendado: 'No recomendado salir' };
const NO_SIGNAL_MS = 10 * 60000;

export function statusLabel(trip) {
  if (trip.status === 'emergency') return `EMERGENCIA: ${(REASON_ES[trip.emergencyReason] || REASON_ES.no_confirmo).toLowerCase()}`;
  return STATUS_ES[trip.status] || trip.status;
}

export function thin(track, max = 300) {
  if (track.length <= max) return track.map((p, i) => ({ p, i }));
  const out = [];
  const step = (track.length - 1) / (max - 1);
  let prev = -1;
  for (let k = 0; k < max; k++) {
    const i = k === max - 1 ? track.length - 1 : Math.round(k * step);
    if (i !== prev) out.push({ p: track[i], i });
    prev = i;
  }
  return out;
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const min = Math.round(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

function fmtNum(n, d) { return n === null || n === undefined || !Number.isFinite(Number(n)) ? '—' : Number(n).toFixed(d); }

export function renderGpx(trip) {
  const pts = (trip.track || []).map((p) => `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><time>${escapeXml(p.t)}</time></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Kayak Seguro" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${escapeXml(`Zarpe de ${trip.userName}`)}</name>
    <desc>${escapeXml(`Kayak Seguro – zarpe ${formatTime(trip.departedAt)}, arribo estimado ${formatTime(trip.eta)} (hora de Chile). Estado: ${statusLabel(trip)}`)}</desc>
    <time>${escapeXml(trip.departedAt)}</time>
  </metadata>
  <trk>
    <name>${escapeXml(`Kayak Seguro – ${trip.userName}`)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

// ---------- Versión en texto (se ve bien en cualquier navegador y en WhatsApp) ----------
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
const pad = (s, n) => String(s).padStart(n);

export function renderReportText({ trip, contacts, nowMs, gpxUrl }) {
  const track = trip.track || [];
  const lp = trip.lastPosition;
  const start = trip.startPosition || (track[0] ? { lat: track[0].lat, lon: track[0].lon, t: track[0].t } : null);
  const endMs = trip.arrivedAt ? Date.parse(trip.arrivedAt) : nowMs;
  const lastSeenMs = trip.lastSeenAt ? Date.parse(trip.lastSeenAt) : (lp ? Date.parse(lp.t) : NaN);
  const noSignal = trip.status !== 'arrived' && Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > NO_SIGNAL_MS;
  const sos = trip.sos && typeof trip.sos === 'object' ? trip.sos : null;
  const sosUtm = sos && typeof sos.lat === 'number' && typeof sos.lon === 'number' ? utmInfo(sos.lat, sos.lon) : null;
  const w = trip.weatherAtDeparture && typeof trip.weatherAtDeparture === 'object' ? trip.weatherAtDeparture : null;
  const n = (v, d, unit) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d).replace('.', ',')} ${unit}` : 'sin dato');
  const L = [];
  L.push('INFORME DE ZARPE – KAYAK SEGURO');
  L.push('Antecedentes para la Gobernación Marítima / Armada de Chile · Emergencias marítimas: 137');
  L.push(`Generado el ${formatDateTime(new Date(nowMs).toISOString())} (hora de Chile)`);
  L.push('');
  L.push(`ESTADO: ${clean(statusLabel(trip))}`);
  if (noSignal) L.push(`SIN SEÑAL desde las ${formatTime(new Date(lastSeenMs).toISOString())} (hora de Chile) · ${formatDateTime(new Date(lastSeenMs).toISOString())}`);
  if (trip.emergencyReason) {
    L.push(`Motivo de la alerta: ${clean(REASON_ES[trip.emergencyReason] || trip.emergencyReason)}${trip.safeAt && trip.status !== 'emergency' ? ` · Marcó "estoy a salvo" a las ${formatTime(trip.safeAt)} (falsa alarma)` : ''}`);
  }
  L.push('');
  L.push('KAYAKISTA');
  L.push(`  Nombre: ${clean(trip.userName, 80)}`);
  L.push(`  Contactos de emergencia: ${contacts.length ? contacts.map((c) => clean(c.name, 80)).join(', ') : 'Sin contactos registrados'}`);
  L.push(`  ID de zarpe: ${clean(trip.id, 60)}`);
  L.push('');
  L.push('HORARIOS (hora de Chile)');
  L.push(`  Zarpe: ${formatDateTime(trip.departedAt)}`);
  L.push(`  Arribo estimado: ${formatDateTime(trip.eta)}`);
  L.push(`  Alarma: ${trip.alarmTriggeredAt ? formatDateTime(trip.alarmTriggeredAt) : `programada ${formatDateTime(trip.alarmAt)}`}`);
  L.push(`  Confirmó regreso: ${trip.confirmedAt ? formatDateTime(trip.confirmedAt) : 'No'}`);
  if (trip.returnDeadline) L.push(`  Plazo de llegada: ${formatDateTime(trip.returnDeadline)}`);
  if (sos) L.push(`  ${sos.kind === 'vuelco' ? 'Posible vuelco' : 'SOS'}: ${formatDateTime(sos.at)}`);
  L.push(`  Emergencia: ${trip.emergencyAt ? formatDateTime(trip.emergencyAt) : 'No'}`);
  L.push(`  Llegada a tierra: ${trip.arrivedAt ? formatDateTime(trip.arrivedAt) : 'No registrada'}`);
  L.push('');
  L.push('ÚLTIMA POSICIÓN CONOCIDA');
  if (lp) {
    L.push(`  UTM: ${lp.utm.text}`);
    L.push(`  Este (E): ${Number(lp.utm.easting).toFixed(2)} m`);
    L.push(`  Norte (N): ${Number(lp.utm.northing).toFixed(2)} m`);
    L.push(`  Lat / Lon: ${lp.lat.toFixed(6)}, ${lp.lon.toFixed(6)}`);
    L.push(`  Hora: ${formatDateTime(lp.t)}`);
    L.push(`  Precisión GPS: ${lp.accuracy !== null && lp.accuracy !== undefined ? `± ${fmtNum(lp.accuracy, 0)} m` : 'sin dato'}`);
    L.push(`  Ver en el mapa: https://www.openstreetmap.org/?mlat=${lp.lat.toFixed(6)}&mlon=${lp.lon.toFixed(6)}#map=15/${lp.lat.toFixed(6)}/${lp.lon.toFixed(6)}`);
  } else {
    L.push('  No se recibieron posiciones GPS de este zarpe.');
  }
  if (sos) {
    L.push('');
    L.push(sos.kind === 'vuelco' ? 'POSIBLE VUELCO DETECTADO' : 'SOS ACTIVADO');
    L.push(`  Hora: ${formatDateTime(sos.at)}`);
    L.push(`  UTM: ${sosUtm ? sosUtm.text : 'sin posición'}`);
    if (sosUtm) L.push(`  Lat / Lon: ${sos.lat.toFixed(6)}, ${sos.lon.toFixed(6)}`);
    if (sos.note) L.push(`  Mensaje: ${clean(sos.note, 300)}`);
  }
  L.push('');
  L.push('TRAYECTO');
  L.push(`  Distancia recorrida: ${(trackLengthMeters(track) / 1000).toFixed(2)} km`);
  L.push(`  Duración: ${fmtDuration(endMs - Date.parse(trip.departedAt))}${trip.arrivedAt ? '' : ' (hasta ahora)'}`);
  L.push(`  Puntos GPS: ${track.length}`);
  L.push(`  Punto de zarpe: ${start ? utmInfo(start.lat, start.lon).text : '—'}`);
  L.push(`  Último dato recibido: ${Number.isFinite(lastSeenMs) ? formatDateTime(new Date(lastSeenMs).toISOString()) : '—'}`);
  L.push('');
  L.push('CONDICIONES AL ZARPAR');
  if (!w) {
    L.push('  La app no registró pronóstico de viento y oleaje al zarpar.');
  } else {
    const cur = w.current && typeof w.current === 'object' ? w.current : {};
    const max = w.maxUntil && typeof w.maxUntil === 'object' ? w.maxUntil : {};
    L.push(`  Evaluación: ${typeof w.risk === 'string' ? clean(RISK_ES[w.risk] || w.risk, 40) : 'sin dato'}`);
    L.push(`  Viento: ${n(cur.windKn, 0, 'nudos')}, ráfagas ${n(cur.gustKn, 0, 'nudos')}`);
    L.push(`  Oleaje: ${n(cur.waveM, 1, 'm')}${typeof cur.wavePeriodS === 'number' ? `, período ${n(cur.wavePeriodS, 0, 's')}` : ''}`);
    L.push(`  Máximo previsto: viento ${n(max.windKn, 0, 'nudos')}, ráfagas ${n(max.gustKn, 0, 'nudos')}, olas ${n(max.waveM, 1, 'm')}`);
    if (Array.isArray(w.reasons)) w.reasons.filter((r) => typeof r === 'string').slice(0, 8).forEach((r) => L.push(`  - ${clean(r)}`));
  }
  L.push('');
  L.push(`Ruta completa en GPX (Google Earth, GPS): ${gpxUrl}`);
  L.push('');
  L.push('PUNTOS DEL TRAYECTO (WGS84 / UTM)');
  if (track.length > 300) L.push(`Se muestran 300 de ${track.length} puntos (incluye el primero y el último). El archivo GPX contiene todos.`);
  L.push('   #  Hora (Chile)            UTM E        UTM N      Zona   Lat         Lon          Prec.(m)');
  const rows = thin(track);
  if (!rows.length) L.push('  Sin puntos');
  for (const { p, i } of rows) {
    const u = utmInfo(p.lat, p.lon);
    L.push(`${pad(i + 1, 4)}  ${formatDateTime(p.t).padEnd(22)}  ${pad(u.easting.toFixed(2), 10)}  ${pad(u.northing.toFixed(2), 11)}  ${`${u.zone}${u.band}`.padEnd(4)}  ${pad(p.lat.toFixed(6), 10)}  ${pad(p.lon.toFixed(6), 11)}  ${pad(fmtNum(p.accuracy, 0), 6)}`);
  }
  L.push('');
  L.push(`Coordenadas WGS84. UTM calculado con la zona de cada punto (huso ${lp ? `${lp.utm.zone}${lp.utm.hemisphere}` : '19S'} en la zona central de Chile). Horas en zona horaria ${TZ}. Las posiciones provienen del GPS del teléfono del kayakista y su precisión depende del equipo y la cobertura.`);
  return `${L.join('\n')}\n`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND_TEXT = 'Informe no encontrado.\nEl enlace no es válido o está incompleto.\n';

// loadReport(tripId, key) => { trip (con track), contacts:[{name}] } | null
// publicBase: URL absoluta de esta función (para el link GPX del informe en texto)
export function createReportHandler({ loadReport, publicBase, defaultFormat = 'text', now = () => Date.now(), log = () => {} }) {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Método no permitido.\n', { status: 405, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });
    const url = new URL(req.url);
    const tripId = url.searchParams.get('trip') || '';
    const k = url.searchParams.get('k') || '';
    let format = (url.searchParams.get('format') || defaultFormat || 'text').toLowerCase();
    if (format !== 'gpx') format = 'text';
    const base = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...CORS };
    const notFound = () => new Response(NOT_FOUND_TEXT, { status: 404, headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' } });
    if (!UUID_RE.test(tripId) || !k || k.length > 200) return notFound();
    let data;
    try {
      data = await loadReport(tripId, k);
    } catch (err) {
      log(`[Informe] Error leyendo el zarpe ${tripId}: ${err && err.message}`);
      return new Response('No se pudo generar el informe en este momento. Intenta de nuevo en unos segundos.\n', { status: 503, headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    if (!data || !data.trip) return notFound();
    const trip = data.trip;
    const contacts = Array.isArray(data.contacts) ? data.contacts : [];
    const q = `trip=${encodeURIComponent(trip.id)}&k=${encodeURIComponent(k)}`;
    if (format === 'gpx') {
      return new Response(renderGpx(trip), { headers: { ...base, 'Content-Type': 'application/gpx+xml; charset=utf-8', 'Content-Disposition': `attachment; filename="kayak-seguro-${trip.id}.gpx"` } });
    }
    const gpxUrl = `${String(publicBase || '').replace(/\/+$/, '')}?${q}&format=gpx`;
    return new Response(renderReportText({ trip, contacts, nowMs: now(), gpxUrl }), { headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' } });
  };
}
