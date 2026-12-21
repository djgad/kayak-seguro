// v0.7 — SMS automático de emergencia (Android): se envía solo, sin que el kayakista toque nada,
// cuando activa SOS / hay posible vuelco y cuando el zarpe pasa a 'emergency' (no confirmó / no llegó).
// Va a cada contacto de emergencia con teléfono, con nombre, motivo, posición UTM + lat/lon + Google Maps y hora.
// No repite el mismo zarpe + motivo (registro en el teléfono). Usa el saldo/plan de SMS del teléfono.
// v0.8 — Variante Google Play (app.config.js, KS_DIST=play → expo.extra.smsAuto = false): Play no permite SEND_SMS
// a esta app, así que NO hay envío automático. Si la app incluye expo-sms, en un aviso de emergencia con la app abierta
// se abre la app de Mensajes con el texto y los contactos listos (el usuario toca Enviar). Si no lo incluye, no se
// hace nada aquí: quedan WhatsApp, el correo y "Compartir". openEmergencySmsComposer() lo puede llamar un botón.
import Constants from 'expo-constants';
import { AppState, Linking, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as Sms from '../modules/sms-sender';
import {
  getContactsCache,
  getSmsAutoEnabled,
  setSmsAutoEnabled,
  updateSmsLog,
} from './storage';
import { buildEmergencySms, pickPosition, pruneSmsLog, reasonFor, smsDedupDecision, smsRecipients } from './smsLogic';

const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
// false sólo en la compilación para Google Play
export const smsAutoAllowed = extra.smsAuto !== false;
// 'auto' = SMS automático (APK de GitHub) | 'composer' = abre la app de Mensajes (Google Play)
export const smsMode = smsAutoAllowed ? 'auto' : 'composer';
export const smsAvailable = smsAutoAllowed && Sms.isAvailable;

// expo-sms (opcional): se usa su módulo nativo sólo si está incluido en la compilación (sin import estático,
// así Metro no exige el paquete).
const ExpoSms = !smsAutoAllowed && Platform.OS === 'android' ? requireOptionalNativeModule('ExpoSMS') : null;
export const smsComposerAvailable = !!ExpoSms;

// Todas las llamadas pasan en fila: el SOS y la actualización del zarpe que llega segundos después no se cruzan.
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

export async function getSmsStatus() {
  const enabled = await getSmsAutoEnabled();
  if (!smsAutoAllowed) {
    // Google Play: sin envío automático (available=false). composer: se abre la app de Mensajes con el texto.
    return { enabled, available: false, supported: false, permission: false, mode: 'composer', composer: smsComposerAvailable };
  }
  const available = Sms.isAvailable;
  const supported = available && Sms.isSupported();
  const permission = supported ? await Sms.hasPermission() : false;
  return { enabled, available, supported, permission, mode: 'auto' };
}

export async function setSmsEnabled(on) {
  await setSmsAutoEnabled(!!on);
  if (on) return prepareSmsAlerts();
  return getSmsStatus();
}

// Pide el permiso de SMS si el envío automático está activado y falta (llamar con la app en primer plano).
export async function prepareSmsAlerts() {
  const st = await getSmsStatus();
  if (!smsAutoAllowed) return st; // Google Play: no se pide SEND_SMS (no está en el manifiesto)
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
  if (!smsAutoAllowed) return composerFallback({ user, trip, position, reason, contacts, at });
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

// Texto del SMS de emergencia (mismo formato que el automático) y destinatarios válidos
async function composeArgs({ user, trip, position, reason, contacts, at }) {
  const list = Array.isArray(contacts) && contacts.length ? contacts : await getContactsCache();
  const recipients = smsRecipients(list);
  const why = reasonFor(reason, trip);
  const text = buildEmergencySms({
    name: (user && user.name) || trip.userName,
    reason: why,
    position: pickPosition(position, trip),
    eta: trip.eta,
    note: why === 'sos' && trip.sos ? trip.sos.note : null,
    now: at,
  });
  return { recipients, why, text };
}

// Google Play: sin SEND_SMS. Con expo-sms y la app abierta se abre la app de Mensajes UNA vez por zarpe y motivo.
// En SOS / vuelco no se abre (la app ya abre WhatsApp en ese momento y las dos pantallas se taparían).
async function composerFallback({ user, trip, position, reason, contacts, at }) {
  if (!ExpoSms) return { sent: 0, failed: 0, skipped: 'auto_off' };
  if (!(await getSmsAutoEnabled())) return { sent: 0, failed: 0, skipped: 'disabled' };
  if (AppState.currentState !== 'active') return { sent: 0, failed: 0, skipped: 'background' };
  const { recipients, why, text } = await composeArgs({ user, trip, position, reason, contacts, at });
  if (why === 'sos' || why === 'vuelco') return { sent: 0, failed: 0, skipped: 'whatsapp_flow' };
  if (!recipients.length) return { sent: 0, failed: 0, skipped: 'no_contacts' };
  const key = `${trip.id}|${why}|composer`;
  let first = false;
  await updateSmsLog((log) => {
    if (!log[key]) {
      first = true;
      log[key] = { at: at.getTime(), ok: true, composer: true, tries: 1 };
    }
    return pruneSmsLog(log);
  });
  if (!first) return { sent: 0, failed: 0, skipped: 'duplicate' };
  try {
    await ExpoSms.sendSMSAsync(recipients.map((r) => r.phone), text, {});
    return { sent: 0, failed: 0, composer: true, text };
  } catch (e) {
    return { sent: 0, failed: 0, skipped: 'composer_error', error: String((e && e.message) || e) };
  }
}

/**
 * Abre la app de Mensajes con el SMS de emergencia listo (el usuario toca Enviar). Para un botón "Enviar SMS"
 * (p. ej. junto a "Avisar por WhatsApp"). Funciona en ambas variantes y no necesita permisos. Nunca lanza error.
 * Usa expo-sms si está incluido; si no, el enlace sms: de Android (todos los contactos separados por coma).
 * @returns {Promise<{ ok: boolean, error?: string, text?: string }>}
 */
export async function openEmergencySmsComposer({ user, trip, position, reason, contacts, now } = {}) {
  try {
    if (!trip) return { ok: false, error: 'no_trip' };
    const at = now instanceof Date ? now : new Date();
    const { recipients, text } = await composeArgs({ user, trip, position, reason, contacts, at });
    if (!recipients.length) return { ok: false, error: 'no_contacts' };
    const phones = recipients.map((r) => r.phone);
    if (ExpoSms) {
      await ExpoSms.sendSMSAsync(phones, text, {});
      return { ok: true, text };
    }
    await Linking.openURL(`sms:${phones.join(',')}?body=${encodeURIComponent(text)}`);
    return { ok: true, text };
  } catch (e) {
    return { ok: false, error: 'composer_error' };
  }
}

// "Probar SMS": un solo SMS de prueba al número elegido (la pantalla pide confirmación antes). No toca el registro.
export async function sendTestSms({ contact, name, now }) {
  if (!smsAutoAllowed) return { ok: false, error: 'auto_off' };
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
    case 'auto_off':
      return 'En la versión de Google Play el SMS no se envía solo: se abre la app de Mensajes con el texto listo y tú tocas Enviar. Siguen los avisos por WhatsApp y correo.';
    case 'no_contacts':
      return 'Primero agrega un contacto de emergencia con teléfono.';
    case 'composer_error':
      return 'No se pudo abrir la app de Mensajes.';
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
