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
  celebrated: 'ks.celebrated.', // + uid: ids de medallas/niveles ya celebrados
  chatRead: 'ks.chatLastRead.', // + uid: último id de chat visto
  walkieAuto: 'ks.walkieAutoplay', // '0' = no reproducir audios automáticamente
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
// null = nunca se guardó (primera vez en este teléfono: se marcan en silencio)
export const getCelebrated = (uid) => getJSON(K.celebrated + (uid || 'anon'), null);
export const setCelebrated = (uid, ids) => setJSON(K.celebrated + (uid || 'anon'), ids || []);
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

export async function clearSession() {
  // Las zonas de mapa, la capa elegida y los ajustes de vuelco se conservan (son del teléfono, no de la cuenta).
  await AsyncStorage.multiRemove([K.serverUrl, K.token, K.user, K.trip, K.queue, K.alarmIds, K.sosPending, K.catchQueue]);
}
