// v0.5 — "Tiempo actual" para la barra superior: Open-Meteo directo (sin clave), caché en el teléfono.
// Temperatura, código del tiempo y viento desde /v1/forecast; oleaje desde la API marina (puede no haber cerca
// de la costa). Sin internet se muestra el último valor guardado o "sin datos".
import * as Location from 'expo-location';
import { getConditions, setConditions } from './storage';
import { currentUrl, marineCurrentUrl, parseCurrent } from './conditionsLogic';
import { locationToPoint } from './logic';
import { ensureLocationDisclosure } from './locationDisclosure';

async function getJson(url, ms = 12000) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: c.signal });
    if (!res.ok) throw new Error(`Open-Meteo respondió ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchConditions(lat, lon) {
  const [f, m] = await Promise.allSettled([getJson(currentUrl(lat, lon)), getJson(marineCurrentUrl(lat, lon))]);
  if (f.status !== 'fulfilled') throw f.reason;
  const c = parseCurrent(f.value, m.status === 'fulfilled' ? m.value : null, Date.now(), { lat, lon });
  if (!c) throw new Error('Open-Meteo no entregó datos actuales.');
  setConditions(c).catch(() => {});
  return c;
}

export const cachedConditions = () => getConditions();

// Posición rápida para el tiempo y el chat. ask=false: nunca pide permiso (sólo usa el que ya existe).
export async function quickPoint({ ask = false } = {}) {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && ask && perm.canAskAgain !== false && (await ensureLocationDisclosure())) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 });
    if (last) return locationToPoint(last);
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 15000));
    const loc = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout]);
    return loc ? locationToPoint(loc) : null;
  } catch {
    return null;
  }
}

// v1.3.4: posición NUEVA para el botón "Obtener mi posición" (pide permiso si falta). Si el GPS no responde en
// 20 s, usa la última conocida de menos de 2 min. Devuelve null si no hay permiso ni posición.
export async function freshPoint() {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && perm.canAskAgain !== false && (await ensureLocationDisclosure())) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 20000));
    const loc = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), timeout]);
    if (loc) return locationToPoint(loc);
    const last = await Location.getLastKnownPositionAsync({ maxAge: 2 * 60000 });
    return last ? locationToPoint(last) : null;
  } catch {
    return null;
  }
}
