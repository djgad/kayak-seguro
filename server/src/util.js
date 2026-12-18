'use strict';
const crypto = require('node:crypto');
const utm = require('../../shared/utm.js');

const TZ = 'America/Santiago';

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

function randomKey() {
  return crypto.randomBytes(18).toString('base64url');
}

// Normaliza teléfono a E.164. Chile: 9 dígitos (912345678 o 322123456) -> +56XXXXXXXXX
function normalizePhone(input) {
  if (input === undefined || input === null) return null;
  let s = String(input).trim().replace(/[\s\-().]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('+')) {
    const digits = s.slice(1);
    if (!/^\d{8,15}$/.test(digits) || digits.startsWith('0')) return null;
    if (digits.startsWith('56') && digits.length !== 11) return null; // Chile: +56 + 9 dígitos
    return `+${digits}`;
  }
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 9) return `+56${s}`;
  if (s.length === 11 && s.startsWith('56')) return `+${s}`;
  if (s.length === 8) return null; // formato antiguo ambiguo; pedir número completo
  return null;
}

function formatTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

function formatDateTime(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(iso));
}

function utmInfo(lat, lon) {
  const u = utm.toUTM(lat, lon);
  return {
    zone: u.zone, band: u.band, hemisphere: u.hemisphere,
    easting: Math.round(u.easting * 100) / 100,
    northing: Math.round(u.northing * 100) / 100,
    text: utm.formatUTM(lat, lon),
  };
}

function distanceKm(a, b) {
  return utm.haversineMeters(a.lat, a.lon, b.lat, b.lon) / 1000;
}

function trackLengthMeters(track) {
  let m = 0;
  for (let i = 1; i < track.length; i++) {
    m += utm.haversineMeters(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon);
  }
  return m;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escapeXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

function parseLatLon(lat, lon) {
  const la = typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : lat;
  const lo = typeof lon === 'string' && lon.trim() !== '' ? Number(lon) : lon;
  if (!isNum(la) || !isNum(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) return null;
  return { lat: la, lon: lo };
}

module.exports = {
  TZ, HttpError, newId, randomKey, normalizePhone, formatTime, formatDateTime,
  utmInfo, distanceKm, trackLengthMeters, escapeHtml, escapeXml, isNum, parseLatLon, utm,
};
