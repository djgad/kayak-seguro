'use strict';
// Informe de zarpe para la Gobernación Marítima (HTML autocontenido) y GPX del trayecto.
const { escapeHtml, escapeXml, formatDateTime, formatTime, utmInfo, trackLengthMeters, TZ } = require('./util');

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

function statusLabel(trip) {
  if (trip.status === 'emergency') return `EMERGENCIA: ${(REASON_ES[trip.emergencyReason] || REASON_ES.no_confirmo).toLowerCase()}`;
  return STATUS_ES[trip.status] || trip.status;
}

// Bloque "Condiciones al zarpar" a partir del objeto de /api/weather que mandó la app (dato no confiable: todo se escapa).
function weatherCard(w) {
  if (!w || typeof w !== 'object') {
    return '<section class="card"><h2>Condiciones al zarpar</h2><p>La app no registró pronóstico de viento y oleaje al zarpar.</p></section>';
  }
  const n = (v, d, unit) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d).replace('.', ',')} ${unit}` : 'sin dato');
  const cur = w.current && typeof w.current === 'object' ? w.current : {};
  const max = w.maxUntil && typeof w.maxUntil === 'object' ? w.maxUntil : {};
  const reasons = Array.isArray(w.reasons) ? w.reasons.filter((r) => typeof r === 'string').slice(0, 8).map((r) => `<li>${escapeHtml(r.slice(0, 200))}</li>`).join('') : '';
  const risk = typeof w.risk === 'string' ? (RISK_ES[w.risk] || w.risk.slice(0, 40)) : 'sin dato';
  const fetched = typeof w.fetchedAt === 'string' && Number.isFinite(Date.parse(w.fetchedAt)) ? formatDateTime(w.fetchedAt) : '—';
  const maxAt = typeof max.at === 'string' && Number.isFinite(Date.parse(max.at)) ? ` (peor momento ${formatTime(max.at)})` : '';
  const src = typeof w.source === 'string' ? w.source.slice(0, 40) : '—';
  return `<section class="card">
      <h2>Condiciones al zarpar</h2>
      <dl>
        <dt>Evaluación</dt><dd>${escapeHtml(risk)}</dd>
        <dt>Viento</dt><dd>${escapeHtml(n(cur.windKn, 0, 'nudos'))}, ráfagas ${escapeHtml(n(cur.gustKn, 0, 'nudos'))}</dd>
        <dt>Oleaje</dt><dd>${escapeHtml(n(cur.waveM, 1, 'm'))}${typeof cur.wavePeriodS === 'number' ? `, período ${escapeHtml(n(cur.wavePeriodS, 0, 's'))}` : ''}</dd>
        <dt>Máximo previsto</dt><dd>viento ${escapeHtml(n(max.windKn, 0, 'nudos'))}, ráfagas ${escapeHtml(n(max.gustKn, 0, 'nudos'))}, olas ${escapeHtml(n(max.waveM, 1, 'm'))}${escapeHtml(maxAt)}</dd>
        <dt>Consultado</dt><dd>${escapeHtml(fetched)} · fuente ${escapeHtml(src)}</dd>
      </dl>
      ${reasons ? `<ul class="motivos">${reasons}</ul>` : ''}
    </section>`;
}

function thin(track, max = 300) {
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

function safeJson(v) {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function renderReportHtml({ trip, contacts, nowMs, gpxUrl }) {
  const track = trip.track || [];
  const lp = trip.lastPosition;
  const start = trip.startPosition || (track[0] ? { lat: track[0].lat, lon: track[0].lon, t: track[0].t } : null);
  const distM = trackLengthMeters(track);
  const endMs = trip.arrivedAt ? Date.parse(trip.arrivedAt) : nowMs;
  const durationMs = endMs - Date.parse(trip.departedAt);
  const rows = thin(track).map(({ p, i }) => {
    const u = utmInfo(p.lat, p.lon);
    return `<tr><td>${i + 1}</td><td>${escapeHtml(formatDateTime(p.t))}</td><td>${u.easting.toFixed(2)}</td><td>${u.northing.toFixed(2)}</td><td>${u.zone}${u.band}</td><td>${p.lat.toFixed(6)}</td><td>${p.lon.toFixed(6)}</td><td>${fmtNum(p.accuracy, 0)}</td></tr>`;
  }).join('\n');
  const lastSeenMs = trip.lastSeenAt ? Date.parse(trip.lastSeenAt) : (lp ? Date.parse(lp.t) : NaN);
  const noSignal = trip.status !== 'arrived' && Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > NO_SIGNAL_MS;
  const sos = trip.sos && typeof trip.sos === 'object' ? trip.sos : null;
  const sosUtm = sos && typeof sos.lat === 'number' && typeof sos.lon === 'number' ? utmInfo(sos.lat, sos.lon) : null;
  const mapData = {
    track: track.map((p) => [p.lat, p.lon]),
    start: start ? [start.lat, start.lon] : null,
    last: lp ? [lp.lat, lp.lon] : null,
    name: trip.userName,
    sos: sosUtm ? [trip.sos.lat, trip.sos.lon] : null,
  };
  const statusClass = trip.status === 'emergency' || trip.status === 'alarm' ? 'alerta' : (trip.status === 'arrived' ? 'ok' : 'activo');
  const contactNames = contacts.length ? contacts.map((c) => escapeHtml(c.name)).join(', ') : 'Sin contactos registrados';
  const generated = formatDateTime(new Date(nowMs).toISOString());

  return `<!DOCTYPE html>
<html lang="es-CL">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Informe de zarpe – Kayak Seguro</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; margin: 0; color: #1b2733; background: #f4f7fa; }
  header { background: #0b4f7c; color: #fff; padding: 16px 20px; }
  header h1 { margin: 0 0 4px; font-size: 22px; }
  header p { margin: 0; opacity: .9; font-size: 14px; }
  main { max-width: 1100px; margin: 0 auto; padding: 16px 20px 40px; }
  .estado { display: inline-block; padding: 6px 12px; border-radius: 6px; font-weight: 700; margin: 8px 0 12px; }
  .estado.alerta { background: #c62828; color: #fff; }
  .estado.ok { background: #2e7d32; color: #fff; }
  .estado.activo { background: #f9a825; color: #1b2733; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .card { background: #fff; border: 1px solid #d6dee6; border-radius: 8px; padding: 12px 14px; }
  .card h2 { font-size: 15px; margin: 0 0 8px; color: #0b4f7c; text-transform: uppercase; letter-spacing: .03em; }
  dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 4px 10px; font-size: 14px; }
  dt { color: #5a6b7b; } dd { margin: 0; font-weight: 600; }
  .utm { font-family: ui-monospace, Consolas, monospace; font-size: 15px; }
  #mapa { height: 460px; border-radius: 8px; border: 1px solid #d6dee6; margin: 16px 0; background: #dfe9f1; }
  .sinmapa { padding: 20px; text-align: center; color: #5a6b7b; }
  table { border-collapse: collapse; width: 100%; background: #fff; font-size: 12.5px; }
  th, td { border: 1px solid #d6dee6; padding: 4px 6px; text-align: right; }
  th { background: #e8eef4; position: sticky; top: 0; }
  td:nth-child(2), th:nth-child(2) { text-align: left; }
  .acciones a { display: inline-block; margin: 8px 8px 0 0; padding: 8px 12px; background: #0b4f7c; color: #fff; border-radius: 6px; text-decoration: none; font-size: 14px; }
  .nota { font-size: 12.5px; color: #5a6b7b; margin-top: 16px; }
  .motivo { font-size: 15px; margin: 0 0 12px; }
  .motivos { margin: 8px 0 0; padding-left: 18px; font-size: 13.5px; }
  @media print {
    body { background: #fff; }
    header { background: #fff; color: #000; border-bottom: 2px solid #000; padding: 0 0 8px; }
    main { padding: 8px 0; max-width: none; }
    .acciones { display: none; }
    .card { break-inside: avoid; border-color: #999; }
    #mapa { height: 380px; break-inside: avoid; }
    table { font-size: 10px; }
    th { position: static; }
    tr { break-inside: avoid; }
  }
</style>
</head>
<body>
<header>
  <h1>Informe de zarpe – Kayak Seguro</h1>
  <p>Antecedentes para la Gobernación Marítima / Armada de Chile · Emergencias marítimas: 137 · Generado el ${escapeHtml(generated)} (hora de Chile)</p>
</header>
<main>
  <div class="estado ${statusClass}">Estado: ${escapeHtml(statusLabel(trip))}</div>
  ${noSignal ? `<div class="estado alerta">Sin señal desde las ${escapeHtml(formatTime(new Date(lastSeenMs).toISOString()))} (hora de Chile) · ${escapeHtml(formatDateTime(new Date(lastSeenMs).toISOString()))}</div>` : ''}
  ${trip.emergencyReason ? `<p class="motivo"><strong>Motivo de la alerta:</strong> ${escapeHtml(REASON_ES[trip.emergencyReason] || trip.emergencyReason)}${trip.safeAt && trip.status !== 'emergency' ? ` · Marcó "estoy a salvo" a las ${escapeHtml(formatTime(trip.safeAt))} (falsa alarma)` : ''}</p>` : ''}
  <div class="grid">
    <section class="card">
      <h2>Kayakista</h2>
      <dl>
        <dt>Nombre</dt><dd>${escapeHtml(trip.userName)}</dd>
        <dt>Contactos de emergencia</dt><dd>${contactNames}</dd>
        <dt>ID de zarpe</dt><dd>${escapeHtml(trip.id)}</dd>
      </dl>
    </section>
    <section class="card">
      <h2>Horarios (hora de Chile)</h2>
      <dl>
        <dt>Zarpe</dt><dd>${escapeHtml(formatDateTime(trip.departedAt))}</dd>
        <dt>Arribo estimado</dt><dd>${escapeHtml(formatDateTime(trip.eta))}</dd>
        <dt>Alarma</dt><dd>${escapeHtml(trip.alarmTriggeredAt ? formatDateTime(trip.alarmTriggeredAt) : `programada ${formatDateTime(trip.alarmAt)}`)}</dd>
        <dt>Confirmó regreso</dt><dd>${escapeHtml(trip.confirmedAt ? formatDateTime(trip.confirmedAt) : 'No')}</dd>
        ${trip.returnDeadline ? `<dt>Plazo de llegada</dt><dd>${escapeHtml(formatDateTime(trip.returnDeadline))}</dd>` : ''}
        ${sos ? `<dt>${sos.kind === 'vuelco' ? 'Posible vuelco' : 'SOS'}</dt><dd>${escapeHtml(formatDateTime(sos.at))}</dd>` : ''}
        <dt>Emergencia</dt><dd>${escapeHtml(trip.emergencyAt ? formatDateTime(trip.emergencyAt) : 'No')}</dd>
        <dt>Llegada a tierra</dt><dd>${escapeHtml(trip.arrivedAt ? formatDateTime(trip.arrivedAt) : 'No registrada')}</dd>
      </dl>
    </section>
    <section class="card">
      <h2>Última posición conocida</h2>
      ${lp ? `<dl>
        <dt>UTM</dt><dd class="utm">${escapeHtml(lp.utm.text)}</dd>
        <dt>Este (E)</dt><dd class="utm">${lp.utm.easting.toFixed(2)} m</dd>
        <dt>Norte (N)</dt><dd class="utm">${lp.utm.northing.toFixed(2)} m</dd>
        <dt>Lat / Lon</dt><dd class="utm">${lp.lat.toFixed(6)}, ${lp.lon.toFixed(6)}</dd>
        <dt>Hora</dt><dd>${escapeHtml(formatDateTime(lp.t))}</dd>
        <dt>Precisión GPS</dt><dd>${lp.accuracy !== null && lp.accuracy !== undefined ? `± ${fmtNum(lp.accuracy, 0)} m` : 'sin dato'}</dd>
      </dl>` : '<p>No se recibieron posiciones GPS de este zarpe.</p>'}
    </section>
    ${sos ? `<section class="card">
      <h2>${sos.kind === 'vuelco' ? 'Posible vuelco detectado' : 'SOS activado'}</h2>
      <dl>
        <dt>Hora</dt><dd>${escapeHtml(formatDateTime(sos.at))}</dd>
        <dt>UTM</dt><dd class="utm">${sosUtm ? escapeHtml(sosUtm.text) : 'sin posición'}</dd>
        <dt>Lat / Lon</dt><dd class="utm">${sosUtm ? `${sos.lat.toFixed(6)}, ${sos.lon.toFixed(6)}` : '—'}</dd>
        ${sos.note ? `<dt>Mensaje</dt><dd>${escapeHtml(String(sos.note).slice(0, 300))}</dd>` : ''}
      </dl>
    </section>` : ''}
    <section class="card">
      <h2>Trayecto</h2>
      <dl>
        <dt>Distancia recorrida</dt><dd>${(distM / 1000).toFixed(2)} km</dd>
        <dt>Duración</dt><dd>${escapeHtml(fmtDuration(durationMs))}${trip.arrivedAt ? '' : ' (hasta ahora)'}</dd>
        <dt>Puntos GPS</dt><dd>${track.length}</dd>
        <dt>Punto de zarpe</dt><dd class="utm">${start ? escapeHtml(utmInfo(start.lat, start.lon).text) : '—'}</dd>
        <dt>Último dato recibido</dt><dd>${Number.isFinite(lastSeenMs) ? escapeHtml(formatDateTime(new Date(lastSeenMs).toISOString())) : '—'}</dd>
      </dl>
    </section>
    ${weatherCard(trip.weatherAtDeparture)}
  </div>

  <div class="acciones">
    <a href="${escapeHtml(gpxUrl)}">Descargar ruta GPX</a>
    <a href="#" onclick="window.print();return false;">Imprimir / guardar PDF</a>
  </div>

  <div id="mapa">${track.length || start ? '' : '<div class="sinmapa">Sin posiciones registradas para dibujar el mapa.</div>'}</div>

  <h2>Puntos del trayecto (WGS84 / UTM)</h2>
  ${track.length > 300 ? `<p class="nota">Se muestran 300 de ${track.length} puntos (incluye el primero y el último). El archivo GPX contiene todos.</p>` : ''}
  <table>
    <thead><tr><th>#</th><th>Hora (Chile)</th><th>UTM E</th><th>UTM N</th><th>Zona</th><th>Lat</th><th>Lon</th><th>Precisión (m)</th></tr></thead>
    <tbody>
${rows || '<tr><td colspan="8" style="text-align:center">Sin puntos</td></tr>'}
    </tbody>
  </table>
  <p class="nota">Coordenadas WGS84. UTM calculado con la zona de cada punto (huso ${lp ? `${lp.utm.zone}${lp.utm.hemisphere}` : '19S'} en la zona central de Chile). Horas en zona horaria ${TZ}. Las posiciones provienen del GPS del teléfono del kayakista y su precisión depende del equipo y la cobertura.</p>
</main>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>
(function () {
  var d = ${safeJson(mapData)};
  if (typeof L === 'undefined') { var m = document.getElementById('mapa'); if (m) m.innerHTML = '<div class="sinmapa">No se pudo cargar el mapa (sin conexión a internet). Las coordenadas están en la tabla.</div>'; return; }
  if (!d.track.length && !d.start) return;
  var map = L.map('mapa');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; colaboradores de OpenStreetMap' }).addTo(map);
  var pts = d.track.length ? d.track : [d.start];
  var line = L.polyline(pts, { color: '#d32f2f', weight: 3 }).addTo(map);
  if (d.start) L.circleMarker(d.start, { radius: 8, color: '#2e7d32', fillColor: '#43a047', fillOpacity: 1 }).addTo(map).bindPopup('Zarpe');
  if (d.sos) L.circleMarker(d.sos, { radius: 10, color: '#b71c1c', fillColor: '#e53935', fillOpacity: 0.9 }).addTo(map).bindPopup('SOS');
  if (d.last) L.marker(d.last).addTo(map).bindPopup('Última posición de ' + d.name).openPopup();
  if (pts.length > 1) map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 16 }); else map.setView(pts[0], 15);
})();
</script>
</body>
</html>`;
}

function renderGpx(trip) {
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

function registerReportRoutes(app, ctx) {
  // Una sola ruta para "/report/:tripId" y "/report/:tripId.gpx"
  app.get('/report/:file', (req, res) => {
    const file = String(req.params.file);
    const isGpx = file.toLowerCase().endsWith('.gpx');
    const tripId = isGpx ? file.slice(0, -4) : file;
    const trip = ctx.store.getTrip(tripId);
    const k = String(req.query.k || '');
    if (!trip || !k || k !== trip.reportKey) {
      res.status(404).type('html').send('<!DOCTYPE html><html lang="es-CL"><meta charset="utf-8"><title>Informe no encontrado</title><body style="font-family:sans-serif;padding:24px"><h1>Informe no encontrado</h1><p>El enlace no es válido o está incompleto.</p></body></html>');
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    if (isGpx) {
      res.type('application/gpx+xml');
      res.set('Content-Disposition', `attachment; filename="kayak-seguro-${trip.id}.gpx"`);
      res.send(renderGpx(trip));
      return;
    }
    const gpxUrl = `/report/${encodeURIComponent(trip.id)}.gpx?k=${encodeURIComponent(trip.reportKey)}`;
    res.type('html').send(renderReportHtml({ trip, contacts: ctx.store.getContacts(trip.userId), nowMs: ctx.now(), gpxUrl }));
  });
}

module.exports = { registerReportRoutes, renderReportHtml, renderGpx, thin };
