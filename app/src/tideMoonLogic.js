// v0.6 — Mareas y luna. Lógica pura (sin React Native) para probarla con node --test.
// Mareas: serie horaria sea_level_height_msl de la API marina de Open-Meteo (modelo, referencial). Pleamares y
// bajamares = máximos y mínimos locales, afinados al minuto con interpolación parabólica.
// Luna: fase calculada en el teléfono (mes sinódico medio de 29,530588853 días desde la luna nueva del
// 6-ene-2000 18:14 UTC). Error típico < 1 día: suficiente para planificar una salida de pesca.
'use strict';

const TIDE_CACHE_MS = 6 * 3600000;
const TIDE_NOTE = 'Pronóstico de marea modelado (Open-Meteo), referencial; para navegación usa las tablas del SHOA.';
const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);
const DAY_MS = 86400000;

const num = (v) => {
  const n = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---------- Mareas ----------
// timeformat=unixtime: los instantes llegan en segundos UTC (sin líos con el cambio de hora de Chile).
function tideUrl(lat, lon, days = 3) {
  const f = (v) => Number(v).toFixed(4);
  return (
    `https://marine-api.open-meteo.com/v1/marine?latitude=${f(lat)}&longitude=${f(lon)}` +
    `&hourly=sea_level_height_msl&timezone=America%2FSantiago&forecast_days=${days}&timeformat=unixtime`
  );
}

// Clave de caché: posición redondeada a 0,05° (~5 km)
function tideCacheKey(lat, lon) {
  const r = (v) => (Math.round(Number(v) * 20) / 20).toFixed(2);
  return `${r(lat)},${r(lon)}`;
}

function isTideCacheFresh(entry, now = Date.now(), maxAge = TIDE_CACHE_MS) {
  return !!(entry && typeof entry.at === 'number' && now - entry.at >= 0 && now - entry.at < maxAge);
}

// "2026-12-18T14:00" en hora local con utc_offset_seconds -> ms UTC
function localIsoToMs(s, offsetSec) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - (Number(offsetSec) || 0) * 1000;
}

// Respuesta de Open-Meteo -> [{ t (ms), h (m) }] ordenada, o null si no hay datos en ese punto.
function parseTideSeries(json) {
  const hourly = json && json.hourly;
  if (!hourly || !Array.isArray(hourly.time) || !Array.isArray(hourly.sea_level_height_msl)) return null;
  const out = [];
  hourly.time.forEach((t, i) => {
    const h = num(hourly.sea_level_height_msl[i]);
    if (h === null) return;
    const ms = typeof t === 'number' ? t * 1000 : localIsoToMs(t, json.utc_offset_seconds);
    if (ms === null) return;
    out.push({ t: ms, h });
  });
  out.sort((a, b) => a.t - b.t);
  return out.length >= 3 ? out : null;
}

// Vértice de la parábola por (−1, y0), (0, y1), (1, y2): desplazamiento (en pasos) y altura.
function parabolicVertex(y0, y1, y2) {
  const den = y0 - 2 * y1 + y2;
  if (!den) return { offset: 0, value: y1 };
  let offset = (0.5 * (y0 - y2)) / den;
  offset = Math.max(-1, Math.min(1, offset));
  return { offset: offset || 0, value: y1 - 0.25 * (y0 - y2) * offset };
}

const roundToMinute = (ms) => Math.round(ms / 60000) * 60000;

// Pleamares (high) y bajamares (low). Las mesetas (valores iguales) cuentan una sola vez.
function findTideExtrema(series) {
  const s = series || [];
  const out = [];
  for (let i = 1; i < s.length - 1; i++) {
    const a = s[i - 1].h;
    const b = s[i].h;
    // siguiente valor distinto (por si hay meseta)
    let j = i + 1;
    while (j < s.length && s[j].h === b) j++;
    if (j >= s.length) break;
    const c = s[j].h;
    let type = null;
    if (b > a && b > c) type = 'high';
    else if (b < a && b < c) type = 'low';
    if (type) {
      const step = s[i + 1].t - s[i].t;
      let t;
      let h;
      if (j === i + 1) {
        const v = parabolicVertex(a, b, c);
        t = s[i].t + v.offset * step;
        h = v.value;
      } else {
        t = (s[i].t + s[j - 1].t) / 2; // centro de la meseta
        h = b;
      }
      out.push({ type, t: roundToMinute(t), h: Math.round(h * 1000) / 1000 });
    }
    i = j - 1;
  }
  return out;
}

// Altura interpolada en un instante (null fuera de la serie)
function tideHeightAt(series, ms) {
  const s = series || [];
  if (!s.length || ms < s[0].t || ms > s[s.length - 1].t) return null;
  for (let i = 1; i < s.length; i++) {
    if (ms <= s[i].t) {
      const p = s[i - 1];
      const q = s[i];
      const f = q.t === p.t ? 0 : (ms - p.t) / (q.t - p.t);
      return p.h + f * (q.h - p.h);
    }
  }
  return s[s.length - 1].h;
}

// Próxima pleamar y bajamar, y si la marea sube o baja ahora
function tideSummary(series, now = Date.now()) {
  if (!series || !series.length) return null;
  const ext = findTideExtrema(series);
  const next = ext.filter((e) => e.t > now);
  const nextHigh = next.find((e) => e.type === 'high') || null;
  const nextLow = next.find((e) => e.type === 'low') || null;
  const first = next[0] || null;
  const height = tideHeightAt(series, now);
  let trend = null;
  if (first) trend = first.type === 'high' ? 'sube' : 'baja';
  return { nextHigh, nextLow, next: first, height, trend, extrema: ext };
}

// Curva de 48 h para react-native-svg: puntos en píxeles, marcas de pleamar/bajamar y línea "ahora".
function tideCurve(series, { from, hours = 48, width, height, pad = 8 } = {}) {
  const s = series || [];
  if (!s.length || !(width > 0) || !(height > 0)) return null;
  const t0 = typeof from === 'number' ? from : s[0].t;
  const t1 = t0 + hours * 3600000;
  const pts = s.filter((p) => p.t >= t0 - 3600000 && p.t <= t1 + 3600000);
  if (pts.length < 2) return null;
  const inWin = pts.filter((p) => p.t >= t0 && p.t <= t1);
  const hs = (inWin.length ? inWin : pts).map((p) => p.h);
  let min = Math.min(...hs);
  let max = Math.max(...hs);
  if (max - min < 0.1) {
    const c = (max + min) / 2;
    min = c - 0.05;
    max = c + 0.05;
  }
  const x = (t) => Math.round(((t - t0) / (t1 - t0)) * width * 10) / 10;
  const y = (h) => Math.round((pad + (1 - (h - min) / (max - min)) * (height - 2 * pad)) * 10) / 10;
  const clipped = pts.map((p) => ({ x: x(p.t), y: y(p.h) }));
  const path = clipped.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const marks = findTideExtrema(s)
    .filter((e) => e.t >= t0 && e.t <= t1)
    .map((e) => ({ ...e, x: x(e.t), y: y(e.h) }));
  const ticks = [];
  const firstTick = Math.ceil(t0 / (6 * 3600000)) * 6 * 3600000;
  for (let t = firstTick; t <= t1; t += 6 * 3600000) ticks.push({ t, x: x(t) });
  return { path, marks, ticks, min, max, x, y, t0, t1 };
}

function tideHeightText(h) {
  const n = num(h);
  if (n === null) return '—';
  const v = Math.round(n * 100) / 100;
  return `${v > 0 ? '+' : ''}${String(v.toFixed(2)).replace('.', ',')} m`;
}

// ---------- Luna ----------
const MOON_PHASES = ['Luna nueva', 'Creciente', 'Cuarto creciente', 'Gibosa creciente', 'Luna llena', 'Gibosa menguante', 'Cuarto menguante', 'Menguante'];
const MOON_EMOJI = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];

// Edad de la luna (días desde la última luna nueva) y fracción del ciclo 0..1
function moonAgeDays(date) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  const d = (ms - KNOWN_NEW_MOON_MS) / DAY_MS;
  return ((d % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS;
}

function moonInfo(date = new Date()) {
  const age = moonAgeDays(date);
  const f = age / SYNODIC_DAYS;
  const index = Math.floor(f * 8 + 0.5) % 8;
  const illumination = (1 - Math.cos(2 * Math.PI * f)) / 2;
  const toFull = f < 0.5 ? (0.5 - f) * SYNODIC_DAYS : (1.5 - f) * SYNODIC_DAYS;
  const toNew = (1 - f) * SYNODIC_DAYS;
  return {
    age: Math.round(age * 10) / 10,
    fraction: f,
    index,
    name: MOON_PHASES[index],
    emoji: MOON_EMOJI[index],
    illumination,
    illuminationPct: Math.round(illumination * 100),
    waxing: f < 0.5,
    daysToFull: Math.round(toFull * 10) / 10,
    daysToNew: Math.round(toNew * 10) / 10,
  };
}

// "en 3 días" / "mañana" / "hoy"
function daysText(d) {
  const n = num(d);
  if (n === null) return '—';
  if (n < 0.75) return 'hoy';
  if (n < 1.5) return 'mañana';
  return `en ${Math.round(n)} días`;
}

// Parte iluminada de la luna para un ícono SVG (círculo de radio r centrado en cx, cy).
// En el hemisferio sur (Chile) la luna creciente se ve iluminada a la IZQUIERDA.
function moonPath(fraction, cx, cy, r, { south = true } = {}) {
  const f = ((Number(fraction) % 1) + 1) % 1;
  const illum = (1 - Math.cos(2 * Math.PI * f)) / 2;
  if (illum < 0.01) return '';
  if (illum > 0.99) return `M${cx} ${cy - r} A${r} ${r} 0 1 1 ${cx} ${cy + r} A${r} ${r} 0 1 1 ${cx} ${cy - r} Z`;
  const waxing = f < 0.5;
  const litRight = waxing !== south; // norte: creciente a la derecha; sur: al revés
  const crescent = illum < 0.5;
  const rx = Math.round(Math.abs(Math.cos(2 * Math.PI * f)) * r * 100) / 100;
  const outer = litRight ? 1 : 0;
  const term = litRight === crescent ? 0 : 1;
  return `M${cx} ${cy - r} A${r} ${r} 0 0 ${outer} ${cx} ${cy + r} A${rx} ${r} 0 0 ${term} ${cx} ${cy - r} Z`;
}

module.exports = {
  TIDE_CACHE_MS,
  TIDE_NOTE,
  SYNODIC_DAYS,
  KNOWN_NEW_MOON_MS,
  MOON_PHASES,
  tideUrl,
  tideCacheKey,
  isTideCacheFresh,
  localIsoToMs,
  parseTideSeries,
  parabolicVertex,
  findTideExtrema,
  tideHeightAt,
  tideSummary,
  tideCurve,
  tideHeightText,
  moonAgeDays,
  moonInfo,
  daysText,
  moonPath,
};
