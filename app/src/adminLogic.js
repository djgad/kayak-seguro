// v0.5 — Modo administrador y menú lateral: lógica pura.
'use strict';

const { relativeTimeEs } = require('./chatLogic');

const STATUS_ORDER = { emergency: 0, alarm: 1, returning: 2, active: 3 };
const STATUS_CHIP = {
  emergency: { label: 'EMERGENCIA', bg: '#C1121F', fg: '#FFFFFF' },
  alarm: { label: 'Alarma', bg: '#F4A100', fg: '#0B2545' },
  returning: { label: 'Regresando', bg: '#1D4E89', fg: '#FFFFFF' },
  active: { label: 'En el mar', bg: '#157A3A', fg: '#FFFFFF' },
  arrived: { label: 'Llegó', bg: '#DFF3E6', fg: '#157A3A' },
};

function statusChip(status) {
  return STATUS_CHIP[status] || { label: String(status || '—'), bg: '#E3E9F0', fg: '#3A4B63' };
}

const arr = (v) => (Array.isArray(v) ? v : []);
const n0 = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);

function parseAdminLive(r) {
  const v = Array.isArray(r) ? r[0] : r;
  if (!v || typeof v !== 'object') return null;
  const totals = v.totals || {};
  return {
    at: v.at || null,
    openTrips: arr(v.openTrips),
    online: arr(v.online),
    recentTrips: arr(v.recentTrips),
    totals: { users: n0(totals.users), tripsToday: n0(totals.tripsToday), emergenciesToday: n0(totals.emergenciesToday) },
  };
}

// Emergencias primero, luego alarma, regresando y en el mar; dentro de cada grupo, lo más reciente primero.
function sortOpenTrips(trips) {
  const t = (x) => Date.parse((x && (x.lastSeenAt || (x.lastPosition && x.lastPosition.t) || x.departedAt)) || '') || 0;
  return [...arr(trips)].sort((a, b) => {
    const oa = STATUS_ORDER[a.status] !== undefined ? STATUS_ORDER[a.status] : 9;
    const ob = STATUS_ORDER[b.status] !== undefined ? STATUS_ORDER[b.status] : 9;
    return oa - ob || t(b) - t(a);
  });
}

// Zarpes abiertos -> marcadores para el mapa (mismo formato que kayakistas cercanos)
function openTripsToMarkers(trips) {
  return arr(trips)
    .filter((x) => x && x.lastPosition && typeof x.lastPosition.lat === 'number' && typeof x.lastPosition.lon === 'number')
    .map((x) => ({ userId: `trip-${x.id}`, name: x.userName || 'Kayakista', lat: x.lastPosition.lat, lon: x.lastPosition.lon, status: x.status }));
}

function lastSeenText(trip, now = Date.now()) {
  const iso = (trip && (trip.lastSeenAt || (trip.lastPosition && trip.lastPosition.t))) || null;
  return iso ? relativeTimeEs(iso, now) : 'sin posición';
}

// ---------- Menú lateral ----------
// ctx: { trip, isAdmin, unread }
function drawerItems(ctx = {}) {
  const items = [
    { id: 'inicio', icon: '🏠', label: 'Inicio', section: 'Navegación' },
    { id: 'zarpe', icon: '⛵', label: ctx.trip ? 'Volver al mar' : 'Marcar zarpe', section: 'Navegación' },
    { id: 'mapa', icon: '🗺️', label: 'Mapa', section: 'Navegación' },
    { id: 'chat', icon: '📻', label: 'Chat y walkie-talkie', section: 'Navegación', badge: ctx.unread > 0 ? (ctx.unread > 99 ? '99+' : String(ctx.unread)) : null },
    { id: 'mareas', icon: '🌊', label: 'Mareas y luna', section: 'Navegación' },
    { id: 'pronostico', icon: '🗓️', label: 'Pronóstico semanal', section: 'Navegación' },
    { id: 'pique', icon: '🔥', label: 'Mapa de pique', section: 'Pesca' },
    { id: 'puntos', icon: '⭐', label: 'Mis puntos', section: 'Pesca' },
    { id: 'bitacora', icon: '📒', label: 'Bitácora', section: 'Pesca' },
    { id: 'juego', icon: '🏅', label: 'Juego y medallas', section: 'Pesca' },
    { id: 'ranking', icon: '🏆', label: 'Ranking del pez más grande', section: 'Pesca' },
    { id: 'contactos', icon: '🆘', label: 'Contactos de emergencia', section: 'Seguridad' },
    { id: 'offline', icon: '📥', label: 'Mapas sin conexión', section: 'Seguridad' },
    { id: 'tutorial', icon: '🎓', label: 'Tutorial', section: 'Ayuda' },
    { id: 'config', icon: '⚙️', label: 'Configuración', section: 'Ayuda' },
  ];
  if (ctx.isAdmin) items.push({ id: 'admin', icon: '🛡️', label: 'Modo administrador', section: 'Ayuda' });
  // v1.0: extras bloqueados al terminar la prueba (la seguridad nunca)
  if (Array.isArray(ctx.lockedIds) && ctx.lockedIds.length) {
    for (const it of items) if (ctx.lockedIds.includes(it.id)) it.locked = true;
  }
  items.push({ id: 'logout', icon: '🔑', label: 'Cerrar sesión', section: 'Sesión' });
  items.push({ id: 'salir', icon: '🚪', label: 'Salir de la aplicación', section: 'Sesión', danger: true });
  return items;
}

// Agrupa en secciones manteniendo el orden
function groupBySection(items) {
  const out = [];
  for (const it of items || []) {
    let g = out.find((x) => x.section === it.section);
    if (!g) {
      g = { section: it.section, items: [] };
      out.push(g);
    }
    g.items.push(it);
  }
  return out;
}

// v0.9.3: perfiles. Lo técnico/interno de la app sólo lo ve quien entró como administrador.
// Tarjetas de Configuración: server (dirección y "Probar conexión"), outbox (modo de prueba y registro de WhatsApp),
// y en Mapas sin conexión el aviso técnico de proveedores de mapas (offlineNote).
const ADMIN_ONLY = new Set(['server', 'outbox', 'offlineNote']);
const SETTINGS_CARDS = ['server', 'privacy', 'sms', 'outbox', 'theme', 'sound', 'updates', 'account'];
const LOGGED_IN_ONLY = new Set(['privacy', 'outbox']);
function canSee(id, { isAdmin = false } = {}) {
  return !ADMIN_ONLY.has(id) || isAdmin === true;
}
function settingsCards({ isAdmin = false, loggedIn = false } = {}) {
  return SETTINGS_CARDS.filter((id) => canSee(id, { isAdmin }) && (loggedIn || !LOGGED_IN_ONLY.has(id)));
}

function parseIsAdmin(r) {
  const v = Array.isArray(r) ? r[0] : r;
  if (v === true || v === 'true') return true;
  if (v && typeof v === 'object') return v.kayak_is_admin === true || v.is_admin === true;
  return false;
}

module.exports = {
  canSee,
  settingsCards,
  ADMIN_ONLY,
  STATUS_CHIP,
  statusChip,
  parseAdminLive,
  sortOpenTrips,
  openTripsToMarkers,
  lastSeenText,
  drawerItems,
  groupBySection,
  parseIsAdmin,
};
