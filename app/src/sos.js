// SOS con cola sin conexión: si no se puede enviar, se guarda y se reintenta cada 10 s
// hasta que Supabase lo reciba (o el usuario lo cancele). El mismo mecanismo usa la detección de vuelco.
import { api } from './data';
import { getSosPending, setSosPending } from './storage';

const RETRY_MS = 10000;
const listeners = new Set();
let timer = null;
let sending = false;
let pending = null; // copia en memoria
let onSentCb = null;

function emit() {
  listeners.forEach((fn) => fn(pending));
}

// fn(pending | null). Devuelve la función para quitar el oyente.
export function addSosListener(fn) {
  listeners.add(fn);
  fn(pending);
  return () => listeners.delete(fn);
}

// Se llama cuando un SOS en cola por fin llegó al servidor: (trip) => void
export function setSosSentHandler(fn) {
  onSentCb = fn;
}

function isRetryable(e) {
  return !e || !e.status || e.status >= 500 || e.status === 408 || e.status === 429;
}

async function attempt() {
  if (sending || !pending) return null;
  sending = true;
  try {
    const p = pending;
    const r = await api.sos(p.tripId, { lat: p.lat, lon: p.lon, kind: p.kind, note: p.note });
    pending = null;
    await setSosPending(null);
    stopTimer();
    emit();
    if (onSentCb && r && r.trip) onSentCb(r.trip);
    return { ok: true, trip: r && r.trip };
  } catch (e) {
    if (!isRetryable(e)) {
      // Supabase lo rechazó (por ejemplo el zarpe ya está cerrado): no sirve reintentar.
      const p = pending;
      pending = null;
      await setSosPending(null);
      stopTimer();
      emit();
      return { ok: false, error: e, dropped: p };
    }
    return { ok: false, error: e, queued: true };
  } finally {
    sending = false;
  }
}

function startTimer() {
  if (timer) return;
  timer = setInterval(() => {
    attempt().catch(() => {});
  }, RETRY_MS);
}

function stopTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}

// Envía un SOS. Devuelve { ok:true, trip } | { ok:false, queued:true } | { ok:false, error }.
export async function sendSos({ tripId, lat, lon, kind = 'manual', note }) {
  pending = { tripId, lat, lon, kind, note, at: new Date().toISOString() };
  await setSosPending(pending);
  emit();
  const r = await attempt();
  if (r && r.queued) startTimer();
  return r || { ok: false, queued: true };
}

// Al abrir la app: si quedó un SOS sin enviar, se vuelve a intentar.
export async function resumeSos() {
  const stored = await getSosPending();
  if (stored && !pending) {
    pending = stored;
    emit();
    const r = await attempt();
    if (r && r.queued) startTimer();
  }
}

export function retrySosNow() {
  return attempt();
}

// Cancela un SOS que todavía no llegó al servidor (falsa alarma antes de enviarse).
export async function cancelPendingSos() {
  pending = null;
  stopTimer();
  await setSosPending(null);
  emit();
}

export function getPendingSos() {
  return pending;
}
