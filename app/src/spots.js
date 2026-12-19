// v0.6 — Puntos de pesca favoritos (privados): guardar con cola sin conexión (como las capturas), editar y borrar.
import { api } from './data';
import { getSpotQueue, updateSpotQueue } from './storage';
import { isNotLiveError } from './piqueLogic';

const listeners = new Set();
let flushing = false;

function notify(q) {
  listeners.forEach((fn) => fn(q));
}

// fn(queue) — puntos pendientes de envío [{ localId, data, at }]
export function addSpotQueueListener(fn) {
  listeners.add(fn);
  getSpotQueue().then(fn);
  return () => listeners.delete(fn);
}

// Sin conexión, error del servidor o tabla aún no instalada (migración 0005): se guarda en el teléfono.
function isRetryable(e) {
  return !e || !e.status || e.status >= 500 || e.status === 401 || e.status === 429 || isNotLiveError(e);
}

// Devuelve { saved } o { queued }
export async function addSpot(data) {
  try {
    return { saved: await api.addSpot(data) };
  } catch (e) {
    if (!isRetryable(e)) throw e;
    const item = { localId: `local-${Date.now()}-${Math.round(Math.random() * 1e6)}`, data, at: Date.now(), notLive: isNotLiveError(e) };
    const q = await updateSpotQueue((cur) => [...cur, item]);
    notify(q);
    return { queued: item, notLive: isNotLiveError(e) };
  }
}

// Envía los pendientes. Devuelve [{ localId, saved }]
export async function flushSpots() {
  if (flushing) return [];
  flushing = true;
  const done = [];
  try {
    const q = await getSpotQueue();
    for (const item of q) {
      try {
        done.push({ localId: item.localId, saved: await api.addSpot(item.data) });
      } catch (e) {
        if (isRetryable(e)) break;
        done.push({ localId: item.localId, saved: null }); // rechazado (datos inválidos): se descarta
      }
    }
    if (done.length) {
      const ids = new Set(done.map((d) => d.localId));
      notify(await updateSpotQueue((cur) => cur.filter((i) => !ids.has(i.localId))));
    }
    return done;
  } finally {
    flushing = false;
  }
}

export async function updateQueuedSpot(localId, patch) {
  notify(await updateSpotQueue((cur) => cur.map((i) => (i.localId === localId ? { ...i, data: { ...i.data, ...patch } } : i))));
}

export async function removeQueuedSpot(localId) {
  notify(await updateSpotQueue((cur) => cur.filter((i) => i.localId !== localId)));
}
