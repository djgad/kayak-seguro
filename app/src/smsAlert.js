// v0.7 — SMS automático de emergencia (Android): se envía solo, sin que el kayakista toque nada,
// cuando activa SOS / hay posible vuelco y cuando el zarpe pasa a 'emergency' (no confirmó / no llegó).
// Va a cada contacto de emergencia con teléfono, con nombre, motivo, posición UTM + lat/lon + Google Maps y hora.
// No repite el mismo zarpe + motivo (registro en el teléfono). Usa el saldo/plan de SMS del teléfono.
import * as Sms from '../modules/sms-sender';
import {
  getContactsCache,
  getSmsAutoEnabled,
  setSmsAutoEnabled,
  updateSmsLog,
} from './storage';
import { buildEmergencySms, pickPosition, pruneSmsLog, reasonFor, smsDedupDecision, smsRecipients } from './smsLogic';

export const smsAvailable = Sms.isAvailable;

// Todas las llamadas pasan en fila: el SOS y la actualización del zarpe que llega segundos después no se cruzan.
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

export async function getSmsStatus() {
  const enabled = await getSmsAutoEnabled();
  const available = Sms.isAvailable;
  const supported = available && Sms.isSupported();
  const permission = supported ? await Sms.hasPermission() : false;
  return { enabled, available, supported, permission };
}

export async function setSmsEnabled(on) {
  await setSmsAutoEnabled(!!on);
  if (on) return prepareSmsAlerts();
  return getSmsStatus();
}

// Pide el permiso de SMS si el envío automático está activado y falta (llamar con la app en primer plano).
export async function prepareSmsAlerts() {
  const st = await getSmsStatus();
  if (st.enabled && st.supported && !st.permission) st.permission = await Sms.requestPermission();
  return st;
}

/**
 * Envía el SMS de emergencia a todos los contactos. Nunca lanza error.
 * @param {{ user?: {name?: string}, trip: object, position?: object, reason?: string, contacts?: Array<{name, phone}>, now?: Date }} args
 *   reason: 'sos' | 'vuelco' | 'no_confirmo' | 'no_llego' (por defecto trip.emergencyReason).
 *   contacts: si no se pasan, se usan los guardados en el teléfono (sirve sin conexión de datos).
 * @returns {Promise<{ sent: number, failed: number, skipped?: string, results?: Array }>}
 */
export function sendEmergencySms(args) {
  return serial(() => doSend(args || {})).catch((e) => ({ sent: 0, failed: 0, skipped: 'error', error: String((e && e.message) || e) }));
}

async function doSend({ user, trip, position, reason, contacts, now }) {
  const at = now instanceof Date ? now : new Date();
  if (!trip || !trip.id) return { sent: 0, failed: 0, skipped: 'no_trip' };
  if (!Sms.isAvailable) return { sent: 0, failed: 0, skipped: 'unavailable' };
  if (!(await getSmsAutoEnabled())) return { sent: 0, failed: 0, skipped: 'disabled' };
  const list = Array.isArray(contacts) && contacts.length ? contacts : await getContactsCache();
  const recipients = smsRecipients(list);
  if (!recipients.length) return { sent: 0, failed: 0, skipped: 'no_contacts' };
  if (!Sms.isSupported()) return { sent: 0, failed: 0, skipped: 'no_telephony' };
  // En segundo plano no se puede pedir el permiso: si falta, no se envía (se pide al guardar contactos o en Configuración)
  if (!(await Sms.hasPermission())) return { sent: 0, failed: 0, skipped: 'permission' };

  const why = reasonFor(reason, trip);
  const emergencyAt = trip.status === 'emergency' && trip.emergencyAt ? String(trip.emergencyAt) : null;
  let decision = null;
  let tries = 1;
  // Se marca ANTES de enviar: otra llamada (realtime, sondeo) ve el registro y no repite.
  await updateSmsLog((log) => {
    const newEvent = (why === 'sos' || why === 'vuelco') && trip.status !== 'emergency';
    decision = smsDedupDecision(log, { tripId: trip.id, reason: why, emergencyAt, nowMs: at.getTime(), newEvent });
    const prev = log[decision.key];
    if (!decision.send) {
      if (decision.adopt && prev) log[decision.key] = { ...prev, emergencyAt: decision.adopt };
      return log;
    }
    tries = decision.retry && prev ? (prev.tries || 1) + 1 : 1;
    log[decision.key] = { at: at.getTime(), emergencyAt, ok: false, sentTo: decision.exclude, tries };
    return pruneSmsLog(log);
  });
  if (!decision || !decision.send) return { sent: 0, failed: 0, skipped: 'duplicate' };

  const text = buildEmergencySms({
    name: (user && user.name) || trip.userName,
    reason: why,
    position: pickPosition(position, trip),
    eta: trip.eta,
    note: why === 'sos' && trip.sos ? trip.sos.note : null,
    now: at,
  });
  const targets = recipients.filter((r) => !decision.exclude.includes(r.phone));
  const results = [];
  for (const r of targets) {
    const res = await Sms.send(r.phone, text);
    results.push({ name: r.name, phone: r.phone, ok: !!(res && res.ok), error: res && res.error, confirmed: !!(res && res.confirmed) });
  }
  const okPhones = results.filter((r) => r.ok).map((r) => r.phone);
  const sentTo = [...new Set([...decision.exclude, ...okPhones])];
  await updateSmsLog((log) => {
    log[decision.key] = { ...(log[decision.key] || {}), sentTo, ok: recipients.every((r) => sentTo.includes(r.phone)), tries };
    return log;
  });
  return { sent: okPhones.length, failed: results.length - okPhones.length, results, text };
}

// "Probar SMS": un solo SMS de prueba al número elegido (la pantalla pide confirmación antes). No toca el registro.
export async function sendTestSms({ contact, name, now }) {
  if (!Sms.isAvailable) return { ok: false, error: 'unavailable' };
  const [r] = smsRecipients([contact]);
  if (!r) return { ok: false, error: 'phone' };
  if (!Sms.isSupported()) return { ok: false, error: 'no_telephony' };
  if (!(await Sms.hasPermission()) && !(await Sms.requestPermission())) return { ok: false, error: 'permission' };
  const text = buildEmergencySms({ name, reason: 'test', position: null, now: now instanceof Date ? now : new Date() });
  const res = await Sms.send(r.phone, text);
  return { ...(res || { ok: false }), text };
}

// Texto para el usuario según el error del módulo nativo
export function smsErrorText(code) {
  switch (code) {
    case 'permission':
      return 'Falta el permiso para enviar SMS. Actívalo en Ajustes de Android → Apps → Kayak Seguro → Permisos → SMS.';
    case 'unavailable':
      return 'El envío de SMS automático necesita la versión instalada (APK) de Kayak Seguro.';
    case 'no_telephony':
      return 'Este equipo no puede enviar SMS (no tiene SIM o telefonía).';
    case 'radio_off':
      return 'El teléfono está en modo avión o sin señal móvil.';
    case 'no_service':
      return 'Sin señal móvil en este momento.';
    case 'phone':
      return 'El número del contacto no es válido.';
    default:
      return code ? `No se pudo enviar el SMS (${code}).` : 'No se pudo enviar el SMS.';
  }
}
