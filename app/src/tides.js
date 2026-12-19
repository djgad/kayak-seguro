// v0.6 — Mareas desde la API marina de Open-Meteo (sin clave), con caché de 6 h por posición (~5 km) en el teléfono.
import { getTideCache, setTideCache } from './storage';
import { isTideCacheFresh, parseTideSeries, tideCacheKey, tideUrl } from './tideMoonLogic';

async function getJson(url, ms = 15000) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: c.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((body && body.reason) || `Open-Meteo respondió ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

// Devuelve { series (o null si el modelo no tiene datos en ese punto), at, cached, stale, lat, lon }
export async function loadTides(lat, lon, { force = false } = {}) {
  const key = tideCacheKey(lat, lon);
  const cached = await getTideCache(key).catch(() => null);
  if (!force && isTideCacheFresh(cached)) return { series: parseTideSeries(cached.json), at: cached.at, cached: true, lat, lon };
  try {
    const json = await getJson(tideUrl(lat, lon));
    const at = Date.now();
    setTideCache(key, { at, json }).catch(() => {});
    return { series: parseTideSeries(json), at, cached: false, lat, lon };
  } catch (e) {
    // 400: Open-Meteo no tiene datos para ese punto (p. ej. tierra adentro)
    if (e && e.status === 400) return { series: null, at: Date.now(), cached: false, lat, lon, reason: e.message };
    // Sin internet: se usa lo último guardado para esta zona aunque tenga más de 6 h
    if (cached && cached.json) return { series: parseTideSeries(cached.json), at: cached.at, cached: true, stale: true, lat, lon };
    throw e;
  }
}
