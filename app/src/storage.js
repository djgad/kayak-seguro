// Persistencia local (AsyncStorage): usuario, zarpe en curso y colas sin enviar (puntos, SOS, capturas).
// La sesión de Supabase la guarda supabase-js en su propia clave de AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';

const K = {
  serverUrl: 'ks.serverUrl', // sólo versiones anteriores (servidor en el PC); se borra al cerrar sesión
  token: 'ks.token', // ídem
  user: 'ks.user',
  trip: 'ks.activeTrip', // { id, eta, ... } para la tarea en segundo plano
  queue: 'ks.positionQueue',
  alarmIds: 'ks.alarmNotificationIds',
  // v2
  sosPending: 'ks.sosPending', // { tripId, lat, lon, kind, note, at } — SOS sin enviar
  catchQueue: 'ks.catchQueue', // [{ localId, tripId, data }] — capturas sin enviar
  capsizeEnabled: 'ks.capsizeEnabled',
  capsizeSensitivity: 'ks.capsizeSensitivity',
  tileZones: 'ks.tileZones', // zonas de mapa descargadas
  // v4
  mapPrefs: 'ks.mapPrefs', // { base: 'calles'|'satelite'|'topo', overlay: 'nautico'|null }
  waNoteShown: 'ks.waBusinessNoteShown', // ya se mostró la nota sobre WhatsApp Business
  // v0.5
  conditions: 'ks.conditions', // último "tiempo actual" de la barra superior
  tutorialDone: 'ks.tutorialDone', // el tutorial se mostró una vez
  celebrated: 'ks.celebrated2.', // + uid: ids de medallas/niveles ya celebrados (v1.2: medallas nuevas, se vuelve a marcar en silencio)
  sizeStats: 'ks.sizeStats', // v1.2: promedios de talla por especie (último valor bajado)
  chatRead: 'ks.chatLastRead.', // + uid: último id de chat visto
  walkieAuto: 'ks.walkieAutoplay', // '0' = no reproducir audios automáticamente
  // v0.6
  spotQueue: 'ks.spotQueue', // [{ localId, data: { name, note, lat, lon }, at }] — puntos de pesca sin enviar
  tideCache: 'ks.tideCache', // { [clave de posición]: { at, json } } — mareas (6 h)
  // v0.7: SMS automático de emergencia y contactos guardados en el teléfono (sirven sin señal de datos)
  smsAuto: 'ks.smsAutoEnabled',
  adminSession: 'ks.adminSession', // '0' = no enviar SMS automático (por defecto sí)
  smsLog: 'ks.smsSentLog', // { 'tripId|motivo': { at, emergencyAt, ok, sentTo, tries } } — no repetir SMS
  contactsCache: 'ks.contactsCache', // [{ name, phone, email? }] — última lista de contactos de emergencia
  // v0.8
  themePref: 'ks.themePref', // modo nocturno: 'auto' | 'light' | 'dark' (es del teléfono: se conserva al cerrar sesión)
};

// v4: con un punto cada 5 s, 10 000 puntos son ~14 h sin señal.
const MAX_QUEUE = 10000;

async function getJSON(key, fallback) {
  try {
    const s = await AsyncStorage.getItem(key);
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

async function setJSON(key, value) {
  if (value === null || value === undefined) await AsyncStorage.removeItem(key);
  else await AsyncStorage.setItem(key, JSON.stringify(value));
}

export const getUser = () => getJSON(K.user, null);
export const setUser = (u) => setJSON(K.user, u);
export const getStoredTrip = () => getJSON(K.trip, null);
export const setStoredTrip = (trip) =>
  setJSON(
    K.trip,
    trip
      ? {
          id: trip.id,
          eta: trip.eta,
          alarmAt: trip.alarmAt,
          status: trip.status,
          departedAt: trip.departedAt,
          returnDeadline: trip.returnDeadline,
          returnCheckAt: trip.returnCheckAt,
          emergencyReason: trip.emergencyReason,
          reportUrl: trip.reportUrl,
        }
      : null,
  );
export const getAlarmIds = () => getJSON(K.alarmIds, []);
export const setAlarmIds = (ids) => setJSON(K.alarmIds, ids && ids.length ? ids : null);

// ---- Cola de puntos GPS sin enviar: [{ tripId, point }] ----
// Un candado simple evita que dos escrituras simultáneas se pisen.
let lock = Promise.resolve();
function withLock(fn) {
  const run = lock.then(fn, fn);
  lock = run.catch(() => {});
  return run;
}

export function enqueuePoints(tripId, points) {
  return withLock(async () => {
    const q = await getJSON(K.queue, []);
    for (const point of points) q.push({ tripId, point });
    const trimmed = q.length > MAX_QUEUE ? q.slice(q.length - MAX_QUEUE) : q;
    await setJSON(K.queue, trimmed);
    return trimmed.length;
  });
}

export function peekQueue() {
  return getJSON(K.queue, []);
}

// Quita de la cola los primeros `n` elementos (los que ya se enviaron).
export function dropFromQueue(n) {
  return withLock(async () => {
    const q = await getJSON(K.queue, []);
    const rest = q.slice(n);
    await setJSON(K.queue, rest.length ? rest : null);
    return rest.length;
  });
}

export function clearQueue() {
  return withLock(() => AsyncStorage.removeItem(K.queue));
}

// ---- v2: SOS pendiente, capturas sin enviar, ajustes y zonas de mapa ----
export const getSosPending = () => getJSON(K.sosPending, null);
export const setSosPending = (v) => setJSON(K.sosPending, v);

export function getCatchQueue() {
  return getJSON(K.catchQueue, []);
}
export function updateCatchQueue(fn) {
  return withLock(async () => {
    const q = await getJSON(K.catchQueue, []);
    const next = fn(q) || [];
    await setJSON(K.catchQueue, next.length ? next : null);
    return next;
  });
}

export async function getCapsizeSettings() {
  const enabled = await AsyncStorage.getItem(K.capsizeEnabled);
  const sensitivity = await AsyncStorage.getItem(K.capsizeSensitivity);
  return {
    enabled: enabled === null ? true : enabled === '1',
    sensitivity: ['baja', 'media', 'alta'].includes(sensitivity) ? sensitivity : 'media',
  };
}
export async function setCapsizeSettings({ enabled, sensitivity }) {
  if (typeof enabled === 'boolean') await AsyncStorage.setItem(K.capsizeEnabled, enabled ? '1' : '0');
  if (sensitivity) await AsyncStorage.setItem(K.capsizeSensitivity, sensitivity);
}

export const getTileZones = () => getJSON(K.tileZones, []);
export const setTileZones = (zones) => setJSON(K.tileZones, zones && zones.length ? zones : null);

// ---- v4: capa del mapa elegida y nota de WhatsApp Business ----
export const getMapPrefs = () => getJSON(K.mapPrefs, null);
export const setMapPrefs = (v) => setJSON(K.mapPrefs, v);
export async function getWaNoteShown() {
  return (await AsyncStorage.getItem(K.waNoteShown)) === '1';
}
export async function setWaNoteShown() {
  await AsyncStorage.setItem(K.waNoteShown, '1');
}

// ---- v0.5 ----
export const getConditions = () => getJSON(K.conditions, null);
export const setConditions = (c) => setJSON(K.conditions, c);
export async function getTutorialDone() {
  return (await AsyncStorage.getItem(K.tutorialDone)) === '1';
}
export async function setTutorialDone() {
  await AsyncStorage.setItem(K.tutorialDone, '1');
}
// v0.9.4: aviso de actualización en la cabecera descartado hasta la siguiente versión (guarda el tag descartado)
export const getUpdateDismissed = async () => (await AsyncStorage.getItem('ks.updateDismissed')) || null;
export const setUpdateDismissed = (tag) => AsyncStorage.setItem('ks.updateDismissed', String(tag || ''));
// v0.9.3: el tutorial se recuerda por cuenta (no por teléfono)
export async function getTutorialDoneFor(uid) {
  if (!uid) return false;
  return (await AsyncStorage.getItem(`${K.tutorialDone}.${uid}`)) === '1';
}
export async function setTutorialDoneFor(uid) {
  if (!uid) return;
  await AsyncStorage.setItem(`${K.tutorialDone}.${uid}`, '1');
}
// null = nunca se guardó (primera vez en este teléfono: se marcan en silencio)
export const getCelebrated = (uid) => getJSON(K.celebrated + (uid || 'anon'), null);
export const setCelebrated = (uid, ids) => setJSON(K.celebrated + (uid || 'anon'), ids || []);
export const getSizeStats = () => getJSON(K.sizeStats, null);
export const setSizeStats = (v) => setJSON(K.sizeStats, v || {});
export async function getChatLastRead(uid) {
  const v = Number(await AsyncStorage.getItem(K.chatRead + (uid || 'anon')));
  return Number.isFinite(v) ? v : 0;
}
export async function setChatLastRead(uid, id) {
  await AsyncStorage.setItem(K.chatRead + (uid || 'anon'), String(id || 0));
}
export async function getWalkieAutoplay() {
  return (await AsyncStorage.getItem(K.walkieAuto)) !== '0';
}
export async function setWalkieAutoplay(on) {
  await AsyncStorage.setItem(K.walkieAuto, on ? '1' : '0');
}

// ---- v0.6: puntos de pesca sin enviar y caché de mareas ----
export function getSpotQueue() {
  return getJSON(K.spotQueue, []);
}
export function updateSpotQueue(fn) {
  return withLock(async () => {
    const q = await getJSON(K.spotQueue, []);
    const next = fn(q) || [];
    await setJSON(K.spotQueue, next.length ? next : null);
    return next;
  });
}
export async function getTideCache(key) {
  const all = await getJSON(K.tideCache, {});
  return (all && all[key]) || null;
}
export async function setTideCache(key, entry) {
  const all = (await getJSON(K.tideCache, {})) || {};
  all[key] = entry;
  // se guardan sólo las 4 posiciones más recientes
  const keep = Object.keys(all)
    .sort((a, b) => (all[b].at || 0) - (all[a].at || 0))
    .slice(0, 4);
  const out = {};
  keep.forEach((k) => {
    out[k] = all[k];
  });
  await setJSON(K.tideCache, out);
}

// ---- v0.7: SMS automático y caché de contactos ----
export async function getSmsAutoEnabled() {
  return (await AsyncStorage.getItem(K.smsAuto)) !== '0';
}
export async function setSmsAutoEnabled(on) {
  await AsyncStorage.setItem(K.smsAuto, on ? '1' : '0');
}
export const getSmsLog = () => getJSON(K.smsLog, {});
export const setSmsLog = (log) => setJSON(K.smsLog, log && Object.keys(log).length ? log : null);
// Lee y escribe el registro de SMS con el candado (dos alertas casi simultáneas no se pisan)
export function updateSmsLog(fn) {
  return withLock(async () => {
    const log = (await getJSON(K.smsLog, {})) || {};
    const next = fn(log) || {};
    await setJSON(K.smsLog, Object.keys(next).length ? next : null);
    return next;
  });
}
export const getContactsCache = () => getJSON(K.contactsCache, []);
export const setContactsCache = (list) => setJSON(K.contactsCache, Array.isArray(list) && list.length ? list : null);

// ---- v0.6: modo administrador sólo si se ingresó desde el login como administrador ----
export async function getAdminSession() {
  return (await AsyncStorage.getItem(K.adminSession)) === '1';
}
export async function setAdminSession(on) {
  if (on) await AsyncStorage.setItem(K.adminSession, '1');
  else await AsyncStorage.removeItem(K.adminSession);
}

// ---- v0.8: modo nocturno (Automático / Claro / Oscuro) ----
export async function getThemePref() {
  const v = await AsyncStorage.getItem(K.themePref);
  return v === 'light' || v === 'dark' ? v : 'auto';
}
export async function setThemePref(v) {
  if (v === 'light' || v === 'dark') await AsyncStorage.setItem(K.themePref, v);
  else await AsyncStorage.removeItem(K.themePref);
}

export async function clearSession() {
  // Las zonas de mapa, la capa elegida, los ajustes de vuelco y el interruptor de SMS se conservan (son del teléfono, no de la cuenta).
  await AsyncStorage.multiRemove([K.serverUrl, K.token, K.user, K.trip, K.queue, K.alarmIds, K.sosPending, K.catchQueue, K.spotQueue, K.smsLog, K.contactsCache, K.adminSession]);
}

// v1.3: la página de la wincha RA dijo que este teléfono no tiene ARCore (se oculta el botón)
export const getArUnsupported = async () => (await AsyncStorage.getItem('ks.arUnsupported')) === '1';
export const setArUnsupported = (v) => AsyncStorage.setItem('ks.arUnsupported', v ? '1' : '0');
