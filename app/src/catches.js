// Bitácora de pesca: registro de capturas con cola sin conexión (como los puntos GPS).
// La bitácora es PRIVADA: sólo se muestra en el mapa y en la lista del dueño.
import { api } from './data';
import { getCatchQueue, updateCatchQueue } from './storage';

const listeners = new Set();
let flushing = false;

function notify(q) {
  listeners.forEach((fn) => fn(q));
}

// fn(queue) — capturas pendientes de envío [{ localId, tripId, data }]
export function addCatchQueueListener(fn) {
  listeners.add(fn);
  getCatchQueue().then(fn);
  return () => listeners.delete(fn);
}

function isRetryable(e) {
  return !e || !e.status || e.status >= 500 || e.status === 401 || e.status === 429;
}

// Registra una captura. Devuelve { saved: catch } o { queued: localItem }.
export async function addCatch(tripId, data) {
  try {
    const r = await api.addCatch(tripId, data);
    return { saved: r && r.catch };
  } catch (e) {
    if (!isRetryable(e)) throw e;
    const item = { localId: `local-${Date.now()}-${Math.round(Math.random() * 1e6)}`, tripId, data };
    const q = await updateCatchQueue((cur) => [...cur, item]);
    notify(q);
    return { queued: item };
  }
}

// Envía las capturas pendientes. Devuelve las que se guardaron [{ localId, saved }].
export async function flushCatches() {
  if (flushing) return [];
  flushing = true;
  const done = [];
  try {
    const q = await getCatchQueue();
    for (const item of q) {
      try {
        const r = await api.addCatch(item.tripId, item.data);
        done.push({ localId: item.localId, saved: r && r.catch });
      } catch (e) {
        if (isRetryable(e)) break;
        done.push({ localId: item.localId, saved: null }); // rechazada (zarpe inexistente): se descarta
      }
    }
    if (done.length) {
      const ids = new Set(done.map((d) => d.localId));
      const rest = await updateCatchQueue((cur) => cur.filter((i) => !ids.has(i.localId)));
      notify(rest);
    }
    return done;
  } finally {
    flushing = false;
  }
}

export async function removeQueuedCatch(localId) {
  const rest = await updateCatchQueue((cur) => cur.filter((i) => i.localId !== localId));
  notify(rest);
}

// Para mostrar una captura en cola igual que una guardada.
export function queuedToCatch(item) {
  return { ...item.data, id: item.localId, tripId: item.tripId, pending: true };
}
