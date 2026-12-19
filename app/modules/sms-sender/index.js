// Puente JS del módulo nativo SmsSender (sólo Android). Envía el SMS directamente con SmsManager,
// sin abrir la app de mensajes. Si el módulo no existe (Expo Go, web, iOS) todo devuelve "no disponible".
import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

const Native = Platform.OS === 'android' ? requireOptionalNativeModule('SmsSender') : null;
export const isAvailable = !!Native;

// El teléfono puede enviar SMS (tiene telefonía). false en tablets sin SIM o si falta el módulo.
export function isSupported() {
  try { return Native ? !!Native.isSupported() : false; } catch (e) { return false; }
}

export async function hasPermission() {
  if (!Native) return false;
  try {
    return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS);
  } catch (e) {
    try { return !!Native.hasPermission(); } catch (e2) { return false; }
  }
}

// Pide el permiso (sólo funciona con la app en primer plano). Devuelve true si quedó concedido.
export async function requestPermission() {
  if (!Native) return false;
  try {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.SEND_SMS, {
      title: 'Enviar SMS de emergencia',
      message: 'Kayak Seguro envía un SMS automático con tu posición a tus contactos de emergencia si activas SOS o no confirmas tu regreso.',
      buttonPositive: 'Permitir',
      buttonNegative: 'Ahora no',
    });
    return r === PermissionsAndroid.RESULTS.GRANTED;
  } catch (e) {
    return false;
  }
}

// { ok, error, parts, sentParts, confirmed }. confirmed=false: Android aceptó el envío pero no avisó el resultado en 60 s.
export async function send(phone, text) {
  if (!Native) return { ok: false, error: 'unavailable', parts: 0, sentParts: 0, confirmed: false };
  try {
    return await Native.send(String(phone), String(text));
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e), parts: 0, sentParts: 0, confirmed: false };
  }
}
