// v1.0 — Prueba gratis de 15 días y suscripción ($5.000 CLP/mes). Lógica pura para probarla con node --test.
// La seguridad NUNCA se bloquea: zarpe, pantalla del zarpe (con su mapa), SOS, contactos, alertas automáticas,
// volver a casa, mapas sin conexión, configuración y tutorial. Se bloquean los extras.
'use strict';

const LOCKED_SCREENS = ['map', 'chat', 'logbook', 'pique', 'spots', 'tides', 'game', 'ranking'];
const LOCKED_MENU = ['mapa', 'chat', 'bitacora', 'pique', 'puntos', 'mareas', 'juego', 'ranking'];

function parseAccess(r) {
  const v = Array.isArray(r) ? r[0] : r;
  const o = v && typeof v === 'object' ? v.kayak_access || v : null;
  if (!o || typeof o !== 'object') return null;
  return {
    admin: o.admin === true,
    premium: o.premium !== false,
    subscribed: o.subscribed === true,
    trialDays: Number.isFinite(o.trialDays) ? o.trialDays : 15,
    trialDaysLeft: Number.isFinite(o.trialDaysLeft) ? Math.max(0, o.trialDaysLeft) : null,
    trialEndsAt: o.trialEndsAt || null,
    subscriptionUntil: o.subscriptionUntil || null,
    priceClp: Number.isFinite(o.priceClp) ? o.priceClp : 5000,
  };
}

// Sin datos (sin internet, recién abierta) no se bloquea nada: mejor de más que dejar a alguien sin la app.
function isScreenLocked(name, access) {
  return !!access && access.premium === false && LOCKED_SCREENS.includes(name);
}
function isMenuLocked(id, access) {
  return !!access && access.premium === false && LOCKED_MENU.includes(id);
}

function formatClp(n) {
  return `$${String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

// Texto corto durante los últimos días de la prueba (null si no corresponde)
function trialNotice(access) {
  if (!access || access.admin || access.subscribed || access.premium === false) return null;
  const d = access.trialDaysLeft;
  if (d === null || d > 5) return null;
  return d <= 1 ? 'Tu prueba gratis termina hoy.' : `Te quedan ${d} días de prueba gratis.`;
}

// v1.1.2 — En la versión de Google Play el cobro sólo puede hacerse con Google Play Billing. Mientras no esté
// conectado (expo.extra.billing !== true), esa versión no bloquea nada ni muestra la pantalla de suscripción.
function subscriptionsEnabled(extra) {
  const e = extra || {};
  return e.distribution !== 'play' || e.billing === true;
}

module.exports = { subscriptionsEnabled, LOCKED_SCREENS, LOCKED_MENU, parseAccess, isScreenLocked, isMenuLocked, formatClp, trialNotice };
