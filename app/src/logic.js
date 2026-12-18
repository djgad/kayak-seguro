// Lógica pura de Kayak Seguro (sin imports de React Native) para poder probarla con `node --test`.
'use strict';

const ALARM_MINUTES_BEFORE = 20;
const MIN_ETA_MINUTES = 30;
const MAX_ETA_HOURS = 24;

const pad = (n) => String(n).padStart(2, '0');

// Hora local "HH:MM" (zona horaria del teléfono; en Chile America/Santiago).
function formatClock(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '--:--';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "hoy 14:30" / "mañana 02:15" / "18-12 14:30"
function formatClockDay(date, now = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '--:--';
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(d, now)) return `hoy ${formatClock(d)}`;
  if (sameDay(d, tomorrow)) return `mañana ${formatClock(d)}`;
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)} ${formatClock(d)}`;
}

// Hora sugerida por defecto: ahora + 3 h, redondeada a 5 minutos.
function defaultEta(now = new Date()) {
  const d = new Date(now.getTime() + 3 * 3600 * 1000);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
  return d;
}

// El selector entrega sólo hora y minutos. Se aplican sobre la fecha de hoy;
// si esa hora ya pasó, se asume que es mañana.
function resolvePickedTime(picked, now = new Date()) {
  const p = picked instanceof Date ? picked : new Date(picked);
  const eta = new Date(now.getFullYear(), now.getMonth(), now.getDate(), p.getHours(), p.getMinutes(), 0, 0);
  if (eta.getTime() <= now.getTime()) eta.setDate(eta.getDate() + 1);
  return eta;
}

// Valida la hora estimada de arribo. Devuelve { ok, eta, error }.
function validateEta(eta, now = new Date()) {
  const d = eta instanceof Date ? eta : new Date(eta);
  if (isNaN(d.getTime())) return { ok: false, error: 'Elige una hora estimada de arribo válida.' };
  const diffMin = (d.getTime() - now.getTime()) / 60000;
  if (diffMin < MIN_ETA_MINUTES) {
    return {
      ok: false,
      error: `La hora estimada de arribo debe ser al menos ${MIN_ETA_MINUTES} minutos desde ahora (la alarma suena ${ALARM_MINUTES_BEFORE} minutos antes).`,
    };
  }
  if (diffMin > MAX_ETA_HOURS * 60) {
    return { ok: false, error: `La hora estimada de arribo no puede estar a más de ${MAX_ETA_HOURS} horas.` };
  }
  return { ok: true, eta: d };
}

// Duración como "Xh YYmin" (para resúmenes).
function formatDuration(ms) {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h} h ${pad(m)} min` : `${m} min`;
}

// Cuenta regresiva HH:MM:SS. Si ya pasó, overdue = true y el texto lleva "+".
function formatCountdown(ms) {
  const overdue = ms < 0;
  let s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return { text: `${overdue ? '+' : ''}${pad(h)}:${pad(m)}:${pad(s)}`, overdue };
}

function tripAlarmAt(trip) {
  if (!trip) return null;
  if (trip.alarmAt) return new Date(trip.alarmAt);
  if (!trip.eta) return null;
  return new Date(new Date(trip.eta).getTime() - ALARM_MINUTES_BEFORE * 60000);
}

// 'normal' | 'alarm' (ventana de 20 min) | 'overdue' (pasó la hora de arribo) | 'returning' (ya confirmó)
// | 'arrivalCheck' (v2: confirmó, quedan ≤ 10 min para marcar la llegada)
function countdownTone(trip, now = new Date()) {
  if (!trip || !trip.eta) return 'normal';
  if (trip.status === 'emergency') return 'overdue';
  if (trip.status === 'returning') {
    if (!trip.returnDeadline) return 'returning';
    const t = now.getTime();
    if (t >= new Date(trip.returnDeadline).getTime()) return 'overdue';
    if (trip.returnCheckAt && t >= new Date(trip.returnCheckAt).getTime()) return 'arrivalCheck';
    return 'returning';
  }
  const eta = new Date(trip.eta).getTime();
  const alarmAt = tripAlarmAt(trip).getTime();
  const t = now.getTime();
  if (t >= eta || trip.status === 'emergency') return 'overdue';
  if (t >= alarmAt || trip.status === 'alarm') return 'alarm';
  return 'normal';
}

// ¿Debe mostrarse el modal de alarma? (estado del servidor o reloj local)
function shouldShowAlarm(trip, now = new Date()) {
  if (!trip) return false;
  if (trip.status === 'alarm' || trip.status === 'emergency') return true;
  if (trip.status === 'active') {
    const alarmAt = tripAlarmAt(trip);
    return !!alarmAt && now.getTime() >= alarmAt.getTime();
  }
  return false;
}

// v2: hacia qué hora corre la cuenta regresiva de la pantalla del zarpe.
// En 'returning' (confirmó que vuelve) corre hacia returnDeadline: "Tiempo para marcar llegada".
function countdownTarget(trip) {
  if (!trip) return null;
  if (trip.status === 'returning' && trip.returnDeadline) {
    return { kind: 'return', at: new Date(trip.returnDeadline), label: 'Tiempo para marcar llegada' };
  }
  return { kind: 'eta', at: new Date(trip.eta), label: 'Tiempo para tu hora de arribo' };
}

// ¿Toca preguntar "¿Ya llegaste a tierra?"? (confirmó y se acerca el plazo para marcar llegada)
function shouldShowArrivalCheck(trip, now = new Date()) {
  if (!trip || trip.status !== 'returning' || !trip.returnCheckAt) return false;
  return now.getTime() >= new Date(trip.returnCheckAt).getTime();
}

// Qué muestra el modal de alarma propio: 'emergency' | 'confirm' | 'arrival_check' | null
function alarmMode(trip, now = new Date()) {
  if (!trip) return null;
  if (trip.status === 'emergency') return 'emergency';
  if (shouldShowAlarm(trip, now)) return 'confirm';
  if (shouldShowArrivalCheck(trip, now)) return 'arrival_check';
  return null;
}

// Motivo de la emergencia, para el propio kayakista.
const EMERGENCY_REASON_OWN = {
  no_confirmo: 'No confirmaste antes de tu hora estimada de arribo.',
  no_llego: 'Confirmaste que volvías, pero no marcaste tu llegada a tierra a tiempo.',
  sos: 'Activaste SOS.',
  vuelco: 'Se detectó un posible vuelco y no respondiste.',
};
function emergencyReasonText(reason) {
  return EMERGENCY_REASON_OWN[reason] || 'Se activó la alerta de emergencia.';
}

// Motivo corto (avisos de otros kayakistas): "activó SOS", "posible vuelco", "no confirmó", "no llegó".
const EMERGENCY_REASON_SHORT = { sos: 'activó SOS', vuelco: 'posible vuelco', no_confirmo: 'no confirmó', no_llego: 'no llegó' };
function emergencyReasonShort(reason) {
  return EMERGENCY_REASON_SHORT[reason] || 'no confirmó';
}

// Título del aviso de un kayakista cercano en emergencia.
function nearbyEmergencyTitle(name, reason) {
  const n = name || 'Un kayakista';
  if (reason === 'sos') return `🆘 ${n} activó SOS`;
  if (reason === 'vuelco') return `Posible vuelco: ${n}`;
  if (reason === 'no_llego') return `${n} no llegó a tierra`;
  return `${n} no ha confirmado su regreso`;
}

const STATUS = {
  none: { label: 'Sin zarpe', tone: 'muted', description: 'Estás en tierra.' },
  active: { label: 'En el mar', tone: 'ok', description: 'Zarpe activo. Te estamos acompañando.' },
  returning: { label: 'De regreso', tone: 'ok', description: 'Confirmaste que vienes de regreso.' },
  alarm: { label: 'Alarma', tone: 'warn', description: 'Confirma que estás bien.' },
  emergency: { label: 'Emergencia', tone: 'danger', description: 'Se avisó a tus contactos y a los kayakistas cercanos.' },
  arrived: { label: 'En tierra', tone: 'muted', description: 'Llegaste a tierra.' },
};

function statusInfo(status) {
  return STATUS[status] || STATUS.none;
}

// Normaliza un número de WhatsApp. Acepta móviles chilenos "9 1234 5678",
// "+56 9 1234 5678", "56912345678" o cualquier número internacional con "+".
function normalizePhone(input) {
  const raw = String(input || '').trim();
  if (!raw) return { ok: false, error: 'Ingresa un número de teléfono.' };
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  let phone = null;
  if (hasPlus) {
    if (digits.length >= 8 && digits.length <= 15) phone = `+${digits}`;
  } else if (/^9\d{8}$/.test(digits)) {
    phone = `+56${digits}`;
  } else if (/^569\d{8}$/.test(digits)) {
    phone = `+${digits}`;
  } else if (/^\d{8}$/.test(digits)) {
    // Formato antiguo sin el 9 inicial
    phone = `+569${digits}`;
  } else if (/^00\d{8,15}$/.test(digits)) {
    phone = `+${digits.slice(2)}`;
  }
  if (!phone) {
    return { ok: false, error: 'Número no válido. Para móviles chilenos usa 9 1234 5678, o el formato internacional con +.' };
  }
  return { ok: true, phone };
}

// "+56 9 1234 5678" para mostrar
function formatPhone(phone) {
  const p = String(phone || '');
  const m = p.match(/^\+569(\d{4})(\d{4})$/);
  if (m) return `+56 9 ${m[1]} ${m[2]}`;
  return p;
}

function whatsappUrl(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function formatLatLon(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return '—';
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

function formatDistance(m) {
  if (typeof m !== 'number' || isNaN(m)) return '';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

// Mensaje de respaldo manual por WhatsApp.
function buildWhatsAppMessage({ name, utm, lat, lon, positionTime, departedAt, eta, reportUrl, now = new Date() }) {
  const lines = [];
  lines.push(`⚠️ KAYAK SEGURO — ${name || 'Kayakista'} está en el mar y necesita que estés atento.`);
  if (departedAt) lines.push(`Zarpe: ${formatClockDay(departedAt, now)}`);
  if (eta) lines.push(`Hora estimada de arribo: ${formatClockDay(eta, now)}`);
  if (utm) lines.push(`Última posición UTM: ${utm}`);
  if (typeof lat === 'number' && typeof lon === 'number') {
    lines.push(`Lat/Lon: ${formatLatLon(lat, lon)}`);
    lines.push(`Mapa: https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=15/${lat.toFixed(6)}/${lon.toFixed(6)}`);
  }
  if (positionTime) lines.push(`Hora de la posición: ${formatClockDay(positionTime, now)}`);
  if (reportUrl) lines.push(`Ruta completa e informe: ${reportUrl}`);
  lines.push('Si no tienes noticias, llama al 137 (Emergencias Marítimas, Armada de Chile).');
  return lines.join('\n');
}

// Mensaje de WhatsApp del SOS (se abre WhatsApp con este texto listo; el usuario sólo presiona Enviar).
function buildSosWhatsAppMessage({ name, utm, lat, lon, kind, reportUrl, now = new Date() }) {
  const lines = [];
  const n = name || 'Kayakista';
  lines.push(kind === 'vuelco' ? `🆘 KAYAK SEGURO — posible vuelco de ${n}. No respondió a la alerta.` : `🆘 KAYAK SEGURO — ${n} activó SOS y necesita ayuda en el mar.`);
  lines.push(`Hora: ${formatClockDay(now, now)}`);
  if (utm) lines.push(`Posición UTM: ${utm}`);
  if (typeof lat === 'number' && typeof lon === 'number') {
    lines.push(`Lat/Lon: ${formatLatLon(lat, lon)}`);
    lines.push(`Google Maps: https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`);
    lines.push(`Mapa: https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=15/${lat.toFixed(6)}/${lon.toFixed(6)}`);
  }
  if (reportUrl) lines.push(`Ruta completa e informe: ${reportUrl}`);
  lines.push('Llama de inmediato al 137 (Emergencias Marítimas, Armada de Chile) con esta posición.');
  return lines.join('\n');
}

// ---------- Viento y oleaje (v2) ----------
const KN_TO_KMH = 1.852;
function knotsToKmh(kn) {
  return typeof kn === 'number' && !isNaN(kn) ? kn * KN_TO_KMH : null;
}

// "12 kn (22 km/h)"
function formatWind(kn) {
  if (typeof kn !== 'number' || isNaN(kn)) return '—';
  return `${Math.round(kn)} kn (${Math.round(kn * KN_TO_KMH)} km/h)`;
}

const CARDINALS_ES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
// Grados (de dónde viene) -> punto cardinal en español (O = oeste).
function cardinalEs(deg) {
  if (typeof deg !== 'number' || isNaN(deg)) return '—';
  const d = ((deg % 360) + 360) % 360;
  return CARDINALS_ES[Math.round(d / 22.5) % 16];
}

function formatWaves(m, periodS) {
  if (typeof m !== 'number' || isNaN(m)) return '—';
  const base = `${m.toFixed(1)} m`;
  return typeof periodS === 'number' && !isNaN(periodS) ? `${base} · período ${Math.round(periodS)} s` : base;
}

const RISK = {
  ok: { tone: 'ok', color: 'verde', label: 'Verde: condiciones favorables' },
  precaucion: { tone: 'warn', color: 'amarillo', label: 'Amarillo: navega con precaución' },
  no_recomendado: { tone: 'danger', color: 'rojo', label: 'Rojo: no se recomienda zarpar' },
};
function weatherRiskInfo(risk) {
  return RISK[risk] || { tone: 'muted', color: 'gris', label: 'Sin evaluación de riesgo' };
}

// Líneas de texto listas para mostrar en la tarjeta de pronóstico.
function weatherLines(w) {
  if (!w || !w.current) return [];
  const c = w.current;
  const lines = [];
  lines.push(`Viento ahora: ${formatWind(c.windKn)} del ${cardinalEs(c.windDirDeg)}`);
  lines.push(`Ráfagas: ${formatWind(c.gustKn)}`);
  let waves = `Oleaje: ${formatWaves(c.waveM, c.wavePeriodS)}`;
  if (typeof c.swellM === 'number') waves += ` · mar de fondo ${c.swellM.toFixed(1)} m`;
  lines.push(waves);
  const m = w.maxUntil;
  if (m && (typeof m.windKn === 'number' || typeof m.waveM === 'number')) {
    const parts = [];
    if (typeof m.windKn === 'number') parts.push(`viento ${formatWind(m.windKn)}`);
    if (typeof m.gustKn === 'number') parts.push(`ráfagas ${formatWind(m.gustKn)}`);
    if (typeof m.waveM === 'number') parts.push(`olas ${m.waveM.toFixed(1)} m`);
    lines.push(`Máximo hasta tu arribo: ${parts.join(', ')}${m.at ? ` (peor hora ${formatClock(m.at)})` : ''}`);
  }
  return lines;
}

// ---------- Teselas del mapa (v2, mapa sin conexión) ----------
const TILE_CAP = 1500;
const TILE_AVG_BYTES = 20 * 1024; // estimación: el mar pesa poco, la costa con calles más

function lonToTileX(lon, z) {
  const n = 2 ** z;
  return Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
}

function latToTileY(lat, z) {
  const n = 2 ** z;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const r = (clamped * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return Math.min(n - 1, Math.max(0, y));
}

// Esquina noroeste de la tesela -> lat/lon
function tileToLatLon(x, y, z) {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lon };
}

// Caja (sur, norte, oeste, este) que contiene el círculo de radio radiusKm.
function bboxForRadius(lat, lon, radiusKm) {
  const dLat = radiusKm / 111.32;
  const cos = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  const dLon = radiusKm / (111.32 * cos);
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
}

function tileRange(bbox, z) {
  return {
    z,
    xMin: lonToTileX(bbox.west, z),
    xMax: lonToTileX(bbox.east, z),
    yMin: latToTileY(bbox.north, z), // el norte tiene y menor
    yMax: latToTileY(bbox.south, z),
  };
}

function rangeCount(r) {
  return (r.xMax - r.xMin + 1) * (r.yMax - r.yMin + 1);
}

function tileRanges(bbox, minZ, maxZ) {
  const out = [];
  for (let z = minZ; z <= maxZ; z++) out.push(tileRange(bbox, z));
  return out;
}

function countTiles(bbox, minZ, maxZ) {
  return tileRanges(bbox, minZ, maxZ).reduce((a, r) => a + rangeCount(r), 0);
}

// Lista de teselas {z, x, y} de unos rangos.
function listTiles(ranges) {
  const out = [];
  for (const r of ranges) for (let x = r.xMin; x <= r.xMax; x++) for (let y = r.yMin; y <= r.yMax; y++) out.push({ z: r.z, x, y });
  return out;
}

function tileInRanges(ranges, z, x, y) {
  return (ranges || []).some((r) => r.z === z && x >= r.xMin && x <= r.xMax && y >= r.yMin && y <= r.yMax);
}

// Plan de descarga: si pasa del tope, baja el zoom máximo hasta caber.
function planTileDownload({ lat, lon, radiusKm, minZ = 10, maxZ = 15, cap = TILE_CAP }) {
  const bbox = bboxForRadius(lat, lon, radiusKm);
  let top = maxZ;
  let count = countTiles(bbox, minZ, top);
  while (count > cap && top > minZ) {
    top -= 1;
    count = countTiles(bbox, minZ, top);
  }
  return {
    lat,
    lon,
    radiusKm,
    bbox,
    minZ,
    maxZ: top,
    requestedMaxZ: maxZ,
    reducedZoom: top < maxZ,
    count,
    tooBig: count > cap,
    estimatedBytes: count * TILE_AVG_BYTES,
    ranges: tileRanges(bbox, minZ, top),
  };
}

function tileUrl(template, z, x, y, sub = 'a') {
  return String(template).replace('{s}', sub).replace('{z}', z).replace('{x}', x).replace('{y}', y).replace('{r}', '');
}

// ---------- Capas del mapa (v4) ----------
// Plantillas con nombres {z}/{x}/{y}: Esri usa el orden {z}/{y}/{x} (fila antes que columna).
const MAP_LAYERS = [
  {
    id: 'calles',
    label: 'Calles',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap',
    subdomains: '',
    maxNativeZoom: 19,
  },
  {
    id: 'satelite',
    label: 'Satélite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics',
    subdomains: '',
    maxNativeZoom: 19,
  },
  {
    id: 'topo',
    label: 'Topográfico',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '© OpenTopoMap (CC-BY-SA)',
    subdomains: 'abc',
    maxNativeZoom: 17,
  },
];
const MAP_OVERLAYS = [
  {
    id: 'nautico',
    label: 'Cartas náuticas',
    url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
    attribution: 'Marcas náuticas © OpenSeaMap',
    subdomains: '',
    maxNativeZoom: 18,
  },
];
const DEFAULT_LAYER = 'calles';

function layerById(id) {
  return MAP_LAYERS.find((l) => l.id === id) || MAP_LAYERS[0];
}

function isLayerId(id) {
  return MAP_LAYERS.some((l) => l.id === id);
}

// URL de una tesela de una capa. `callesUrl` permite reemplazar la plantilla de "Calles" (app.json → extra.tileUrl).
function layerTileUrl(layerId, z, x, y, { callesUrl } = {}) {
  const layer = MAP_OVERLAYS.find((l) => l.id === layerId) || layerById(layerId);
  const template = layer.id === 'calles' && callesUrl ? callesUrl : layer.url;
  const subs = layer.subdomains || 'abc';
  const sub = subs[Math.abs(x + y) % subs.length];
  return tileUrl(template, z, x, y, sub);
}

// Carpeta (relativa a tiles/) donde se guardan las teselas de una zona descargada.
// Zonas antiguas (sin capa) quedaron en tiles/{z}/{x}/{y}.png y se tratan como "calles".
function zoneLayer(zone) {
  return zone && isLayerId(zone.layer) ? zone.layer : DEFAULT_LAYER;
}
function zoneTileDir(zone) {
  return zone && isLayerId(zone.layer) ? `${zone.layer}/` : '';
}
function localTilePath(tileDir, dir, z, x, y) {
  return `${tileDir}${dir || ''}${z}/${x}/${y}.png`;
}

// Rangos de teselas locales de todas las zonas, cada uno con su capa y carpeta.
function rangesOfZonesByLayer(zones) {
  const out = [];
  (zones || []).forEach((zn) => {
    const layer = zoneLayer(zn);
    const dir = zoneTileDir(zn);
    (zn.ranges || []).forEach((r) => out.push({ ...r, layer, dir }));
  });
  return out;
}

// Preferencias guardadas del mapa -> { base, overlay } válidas.
function normalizeMapPrefs(p) {
  const v = p && typeof p === 'object' ? p : {};
  return { base: isLayerId(v.base) ? v.base : DEFAULT_LAYER, overlay: v.overlay === 'nautico' ? 'nautico' : null };
}

function formatBytes(b) {
  if (typeof b !== 'number' || isNaN(b)) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- Bitácora de pesca (v2) ----------
const SPECIES = ['Corvina', 'Lenguado', 'Cabinza', 'Rollizo', 'Jurel', 'Pejerrey', 'Sierra', 'Vieja', 'Congrio'];

// Valida y normaliza el formulario de captura. Devuelve { ok, value } o { ok:false, error }.
function parseCatchForm({ species, otherSpecies, sizeCm, weightKg, released, note }) {
  const sp = species === 'otra' ? String(otherSpecies || '').trim() : String(species || '').trim();
  if (!sp) return { ok: false, error: species === 'otra' ? 'Escribe la especie.' : 'Elige la especie.' };
  const num = (v) => {
    const s = String(v == null ? '' : v).trim().replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  };
  const size = num(sizeCm);
  const weight = num(weightKg);
  if (size === null || isNaN(size) || size <= 0 || size > 400) return { ok: false, error: 'Ingresa la talla en cm (por ejemplo 45).' };
  if (weight !== null && (isNaN(weight) || weight <= 0 || weight > 300)) return { ok: false, error: 'El peso debe ser un número en kg (por ejemplo 1,8) o dejarse vacío.' };
  const n = String(note || '').trim();
  return { ok: true, value: { species: sp.slice(0, 60), sizeCm: size, weightKg: weight, released: !!released, note: n ? n.slice(0, 300) : undefined } };
}

// Totales por especie: [{ species, count, released, maxSizeCm }] ordenado por cantidad.
function speciesTotals(catches) {
  const map = new Map();
  for (const c of catches || []) {
    const key = String(c.species || 'Sin especie').trim();
    const k = key.toLowerCase();
    if (!map.has(k)) map.set(k, { species: key, count: 0, released: 0, maxSizeCm: 0 });
    const e = map.get(k);
    e.count += 1;
    if (c.released) e.released += 1;
    if (typeof c.sizeCm === 'number' && c.sizeCm > e.maxSizeCm) e.maxSizeCm = c.sizeCm;
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.species.localeCompare(b.species));
}

// ---------- Capturas en el mapa por especie (v4) ----------
const SPECIES_STYLE = {
  corvina: { color: '#C0392B', short: 'CO', emoji: '🐟' },
  lenguado: { color: '#8E5A2B', short: 'LE', emoji: '🐠' },
  cabinza: { color: '#1F7A8C', short: 'CA', emoji: '🐟' },
  rollizo: { color: '#6C3483', short: 'RO', emoji: '🐟' },
  jurel: { color: '#1D4E89', short: 'JU', emoji: '🐟' },
  pejerrey: { color: '#17A589', short: 'PE', emoji: '🐟' },
  sierra: { color: '#566573', short: 'SI', emoji: '🐡' },
  vieja: { color: '#D35400', short: 'VI', emoji: '🐠' },
  congrio: { color: '#B7950B', short: 'CG', emoji: '🐍' },
  otra: { color: '#7F8C8D', short: '?', emoji: '🎣' },
};
const SPECIES_KEYS = ['corvina', 'lenguado', 'cabinza', 'rollizo', 'jurel', 'pejerrey', 'sierra', 'vieja', 'congrio', 'otra'];

function speciesKey(name) {
  const k = String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return SPECIES_STYLE[k] && k !== 'otra' ? k : 'otra';
}

function speciesStyle(name) {
  const key = speciesKey(name);
  const st = SPECIES_STYLE[key];
  const label = key === 'otra' ? (String(name || '').trim() && String(name).trim().toLowerCase() !== 'otra' ? String(name).trim() : 'Otra') : key[0].toUpperCase() + key.slice(1);
  return { key, label, color: st.color, short: st.short, emoji: st.emoji };
}

// Leyenda del mapa: especies presentes (en el orden de la paleta) con su cantidad. "Otra" agrupa el resto.
function speciesLegend(catches) {
  const counts = new Map();
  for (const c of catches || []) {
    if (!c || typeof c.lat !== 'number') continue;
    const k = speciesKey(c.species);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return SPECIES_KEYS.filter((k) => counts.has(k)).map((k) => ({
    key: k,
    label: k === 'otra' ? 'Otra' : k[0].toUpperCase() + k.slice(1),
    color: SPECIES_STYLE[k].color,
    short: SPECIES_STYLE[k].short,
    emoji: SPECIES_STYLE[k].emoji,
    count: counts.get(k),
  }));
}

// Filtro de capturas por especie (null/'' = todas).
function filterCatchesBySpecies(catches, key) {
  if (!key) return catches || [];
  return (catches || []).filter((c) => speciesKey(c && c.species) === key);
}

// ---------- Usuarios en línea (v4) ----------
function parseHeartbeat(r, prev) {
  const p = prev || null;
  const v = Array.isArray(r) ? r[0] : r;
  if (!v || typeof v !== 'object') return p;
  const n = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x) : typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : null);
  const online = n(v.online);
  const atSea = n(v.atSea != null ? v.atSea : v.at_sea);
  if (online === null && atSea === null) return p;
  return { online: online === null ? (p ? p.online : 0) : online, atSea: atSea === null ? (p ? p.atSea : 0) : atSea, at: v.at || null };
}

function onlineBadgeText(h) {
  if (!h) return null;
  return `🟢 ${h.online} en línea · ${h.atSea} en el mar`;
}

// ---------- Ruta del zarpe (v4) ----------
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(lat2 - lat1);
  const dLon = toR(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Distancia total de una ruta [{lat, lon}] en metros.
function trackDistanceM(track) {
  let d = 0;
  const pts = (track || []).filter((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number');
  for (let i = 1; i < pts.length; i++) d += haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
  return d;
}

// Resumen de una ruta para el visor: { points, distanceM, durationMs, start, end }
function routeSummary(trip, track) {
  const pts = (track || []).filter((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number');
  const t0 = trip && trip.departedAt ? Date.parse(trip.departedAt) : pts.length && pts[0].t ? Date.parse(pts[0].t) : NaN;
  const endIso = (trip && trip.arrivedAt) || (pts.length && pts[pts.length - 1].t) || null;
  const t1 = endIso ? Date.parse(endIso) : NaN;
  return {
    points: pts.length,
    distanceM: trackDistanceM(pts),
    durationMs: Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0 ? t1 - t0 : null,
    start: pts[0] || (trip && trip.startPosition) || null,
    end: pts.length ? pts[pts.length - 1] : (trip && trip.lastPosition) || null,
  };
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Convierte un objeto de expo-location en un punto del contrato.
function locationToPoint(loc) {
  const c = (loc && loc.coords) || {};
  const num = (v) => (typeof v === 'number' && !isNaN(v) && v >= 0 ? v : null);
  return {
    lat: c.latitude,
    lon: c.longitude,
    accuracy: num(c.accuracy),
    speed: num(c.speed),
    heading: num(c.heading),
    t: new Date(loc && typeof loc.timestamp === 'number' ? loc.timestamp : Date.now()).toISOString(),
  };
}

// Une la URL del servidor con una ruta, sin barras duplicadas.
function joinUrl(base, path) {
  const b = String(base || '').trim().replace(/\/+$/, '');
  return `${b}${path.startsWith('/') ? '' : '/'}${path}`;
}

function normalizeServerUrl(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, '');
}

module.exports = {
  ALARM_MINUTES_BEFORE,
  MIN_ETA_MINUTES,
  MAX_ETA_HOURS,
  formatClock,
  formatClockDay,
  defaultEta,
  resolvePickedTime,
  validateEta,
  formatDuration,
  formatCountdown,
  tripAlarmAt,
  countdownTone,
  shouldShowAlarm,
  statusInfo,
  normalizePhone,
  formatPhone,
  whatsappUrl,
  formatLatLon,
  formatDistance,
  buildWhatsAppMessage,
  chunk,
  locationToPoint,
  joinUrl,
  normalizeServerUrl,
  // v2
  countdownTarget,
  shouldShowArrivalCheck,
  alarmMode,
  emergencyReasonText,
  emergencyReasonShort,
  nearbyEmergencyTitle,
  buildSosWhatsAppMessage,
  knotsToKmh,
  formatWind,
  cardinalEs,
  formatWaves,
  weatherRiskInfo,
  weatherLines,
  TILE_CAP,
  TILE_AVG_BYTES,
  lonToTileX,
  latToTileY,
  tileToLatLon,
  bboxForRadius,
  tileRange,
  rangeCount,
  tileRanges,
  countTiles,
  listTiles,
  tileInRanges,
  planTileDownload,
  tileUrl,
  formatBytes,
  // v4
  MAP_LAYERS,
  MAP_OVERLAYS,
  DEFAULT_LAYER,
  layerById,
  isLayerId,
  layerTileUrl,
  zoneLayer,
  zoneTileDir,
  localTilePath,
  rangesOfZonesByLayer,
  normalizeMapPrefs,
  SPECIES_STYLE,
  SPECIES_KEYS,
  speciesKey,
  speciesStyle,
  speciesLegend,
  filterCatchesBySpecies,
  parseHeartbeat,
  onlineBadgeText,
  haversine,
  trackDistanceM,
  routeSummary,
  SPECIES,
  parseCatchForm,
  speciesTotals,
};
