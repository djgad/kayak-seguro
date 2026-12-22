// GPS: fuera de Expo Go (APK), un servicio en primer plano de Android (expo-task-manager +
// startLocationUpdatesAsync) entrega un punto cada 5 s / 5 m también con la pantalla apagada; en Expo Go
// (o si el servicio no parte) se usa watchPositionAsync con la app abierta.
// Los puntos se guardan en una cola en el teléfono y se envían a Supabase (RPC add_positions) en lotes
// cada ~10 s; sin señal quedan en la cola y se reenvían al volver la conexión.
//
// IMPORTANTE: este módulo se importa desde index.js para que TaskManager.defineTask quede registrado
// al arrancar la app (también cuando Android la despierta sólo para entregar ubicaciones).
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { api } from './data';
import { enqueuePoints, peekQueue, dropFromQueue, getStoredTrip, getUser } from './storage';
import { sendEmergencySms } from './smsAlert';
import { localEmergencyDue } from './smsLogic';
import { locationToPoint, chunk } from './logic';
import { colors } from './theme';
import { tr } from './i18n'; // v1.1: avisos en el idioma elegido
import { ensureLocationDisclosure } from './locationDisclosure';

export const BACKGROUND_TASK = 'kayak-seguro-ubicacion';

export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const askBackground = ((Constants.expoConfig && Constants.expoConfig.extra) || {}).backgroundLocation !== false;

// v4: un punto cada 5 s o cada 5 m (lo que ocurra primero según el sistema) para grabar toda la trayectoria.
const TIME_INTERVAL_MS = 5000;
const DISTANCE_INTERVAL_M = 5;
const TASK_OPTIONS = {
  accuracy: Location.Accuracy.High,
  timeInterval: TIME_INTERVAL_MS,
  distanceInterval: DISTANCE_INTERVAL_M,
  deferredUpdatesInterval: 0,
  deferredUpdatesDistance: 0,
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.OtherNavigation,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: tr('Kayak Seguro está registrando tu ruta'),
    notificationBody: tr('Zarpe activo: tu posición se comparte para tu seguridad.'),
    notificationColor: colors.orange,
    killServiceOnDestroy: false,
  },
};

const pointListeners = new Set();
const queueListeners = new Set();
let watcher = null;
let backgroundActive = false;
let currentTripId = null;

export function addPointListener(fn) {
  pointListeners.add(fn);
  return () => pointListeners.delete(fn);
}

// Avisa cuántos puntos quedan pendientes en la cola.
export function addQueueListener(fn) {
  queueListeners.add(fn);
  return () => queueListeners.delete(fn);
}

function notifyQueue(n) {
  queueListeners.forEach((fn) => fn(n));
}

// ---- Tarea de segundo plano (nivel superior del módulo, obligatorio) ----
TaskManager.defineTask(BACKGROUND_TASK, async ({ data, error }) => {
  if (error || !data || !data.locations) return;
  try {
    await handleLocations(data.locations);
  } catch (e) {
    // No hay UI en segundo plano: los puntos que fallen quedan en la cola.
  }
});

async function handleLocations(locations) {
  let tripId = currentTripId;
  if (!tripId) {
    const stored = await getStoredTrip();
    tripId = stored && stored.id;
  }
  const points = locations.map(locationToPoint).filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number');
  if (!points.length) return;
  // v0.9.4: temporizador local. Si venció la hora sin confirmar, el teléfono envía solo el SMS de emergencia
  // (sin internet ni servidor). El registro de SMS evita repetirlo cuando después llega el aviso del servidor.
  checkLocalDeadline(points[points.length - 1]).catch(() => {});
  points.forEach((p) => pointListeners.forEach((fn) => fn(p)));
  if (!tripId) return;
  const n = await enqueuePoints(tripId, points);
  // El contador "pendientes" sólo se muestra si el último envío falló (normalmente la cola se vacía sola)
  if (lastFlushFailed) notifyQueue(n);
  flushQueueThrottled();
}

let lastDeadlineCheck = 0;
async function checkLocalDeadline(point) {
  if (Date.now() - lastDeadlineCheck < 15000) return;
  lastDeadlineCheck = Date.now();
  const trip = await getStoredTrip();
  const reason = localEmergencyDue(trip, Date.now());
  if (!reason) return;
  const user = await getUser().catch(() => null);
  await sendEmergencySms({ user, trip, position: point, reason });
}

// ---- Cola offline ----
let flushing = false;
let lastFlushAttempt = 0;
let lastFlushFailed = false;
const FLUSH_EVERY_MS = 10000;

function flushQueueThrottled() {
  if (Date.now() - lastFlushAttempt < FLUSH_EVERY_MS) return;
  flushQueue();
}

// Envía la cola a Supabase (add_positions) en lotes de 100. Devuelve los puntos que quedan.
export async function flushQueue() {
  if (flushing) return null;
  flushing = true;
  lastFlushAttempt = Date.now();
  try {
    for (;;) {
      const q = await peekQueue();
      if (!q.length) {
        lastFlushFailed = false;
        notifyQueue(0);
        return 0;
      }
      const batch = q.slice(0, 100);
      const byTrip = new Map();
      batch.forEach(({ tripId, point }) => {
        if (!byTrip.has(tripId)) byTrip.set(tripId, []);
        byTrip.get(tripId).push(point);
      });
      for (const [tripId, pts] of byTrip) {
        for (const part of chunk(pts, 100)) {
          try {
            await api.sendPositions(tripId, part);
          } catch (e) {
            // Sin red o error del servidor: se reintenta más tarde.
            // Un 4xx (zarpe cerrado o inexistente) no se va a arreglar reintentando: se descarta.
            if (!e.status || e.status >= 500 || e.status === 401) {
              lastFlushFailed = true;
              notifyQueue(q.length);
              return q.length;
            }
          }
        }
      }
      const left = await dropFromQueue(batch.length);
      notifyQueue(left);
    }
  } finally {
    flushing = false;
  }
}

// ---- Permisos y posición actual ----
export async function ensureForegroundPermission() {
  const cur = await Location.getForegroundPermissionsAsync();
  if (cur.granted) return true;
  if (cur.canAskAgain !== false && !(await ensureLocationDisclosure())) return false;
  const res = await Location.requestForegroundPermissionsAsync();
  return res.granted;
}

export async function getCurrentPosition() {
  const ok = await ensureForegroundPermission();
  if (!ok) {
    const err = new Error('Kayak Seguro necesita permiso de ubicación para registrar tu zarpe.');
    err.code = 'permission';
    throw err;
  }
  const enabled = await Location.hasServicesEnabledAsync();
  if (!enabled) {
    const err = new Error('El GPS del teléfono está apagado. Actívalo en Ajustes > Ubicación.');
    err.code = 'services';
    throw err;
  }
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 20000));
  const loc = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), timeout]);
  if (loc) return loc;
  const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60000 });
  if (last) return last;
  throw new Error('No se pudo obtener tu posición GPS. Sal a cielo abierto e intenta de nuevo.');
}

export async function getLastKnownPoint() {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 });
    return last ? locationToPoint(last) : null;
  } catch {
    return null;
  }
}

// ---- Inicio / término del seguimiento ----
// Devuelve { background: boolean, note: string|null }
export async function startTracking(tripId) {
  currentTripId = tripId;
  await stopWatcher();
  const fg = await ensureForegroundPermission();
  if (!fg) throw new Error('Sin permiso de ubicación no se puede registrar la ruta.');

  let note = null;
  backgroundActive = false;
  if (isExpoGo) {
    note = 'En Expo Go la ruta se registra con la app abierta.';
  } else {
    // v4: el servicio en primer plano de Android ("Kayak Seguro está registrando tu ruta") sigue recibiendo
    // posiciones con la pantalla apagada. Iniciado con la app abierta funciona incluso con el permiso
    // "Sólo mientras se usa la app"; "Permitir todo el tiempo" lo hace más robusto (Android no lo corta).
    // v0.8: en la versión de Google Play (app.config.js → extra.backgroundLocation = false) no existe el permiso
    // "Permitir todo el tiempo": basta el servicio en primer plano iniciado con la app abierta.
    let bgGranted = !askBackground;
    if (askBackground) {
      try {
        const bg = await Location.requestBackgroundPermissionsAsync();
        bgGranted = !!bg.granted;
      } catch {}
    }
    try {
      const already = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_TASK).catch(() => false);
      if (!already) await Location.startLocationUpdatesAsync(BACKGROUND_TASK, TASK_OPTIONS);
      backgroundActive = true;
      if (!bgGranted) note = 'Consejo: en Ajustes > Apps > Kayak Seguro > Ubicación elige "Permitir todo el tiempo" para que Android no corte el registro de la ruta.';
    } catch (e) {
      note = 'No se pudo activar el registro con la pantalla apagada: la ruta se registra con la app abierta.';
    }
  }

  // Si la tarea de segundo plano está activa, ella entrega los puntos también en primer plano
  // (así no se duplican). Si no, usamos watchPositionAsync.
  if (!backgroundActive) {
    watcher = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: TIME_INTERVAL_MS, distanceInterval: DISTANCE_INTERVAL_M },
      (loc) => {
        handleLocations([loc]).catch(() => {});
      },
    );
  }
  return { background: backgroundActive, note };
}

async function stopWatcher() {
  if (watcher) {
    try {
      watcher.remove();
    } catch {}
    watcher = null;
  }
}

export async function stopTracking() {
  currentTripId = null;
  await stopWatcher();
  if (!isExpoGo) {
    try {
      if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_TASK)) {
        await Location.stopLocationUpdatesAsync(BACKGROUND_TASK);
      }
    } catch {}
  }
  backgroundActive = false;
}
