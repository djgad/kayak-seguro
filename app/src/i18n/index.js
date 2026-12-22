// v1.1 — Idioma de la app (español por defecto, inglés). Guarda la elección en el teléfono, traduce también
// los avisos emergentes (Alert.alert) y avisa a Root.js para volver a dibujar la app en el idioma nuevo.
// Los mensajes que reciben los contactos de emergencia (SMS, Telegram, correo) se mantienen en español.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { LANGS, tr, getLang, setLangRaw, subscribe, setDictionary } from './core';
import { EN, EN_FRAGMENTS } from './en';

const KEY = 'ks.lang';
setDictionary(EN, EN_FRAGMENTS);

let loaded = null;
export function loadLang() {
  if (!loaded) {
    loaded = AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v) setLangRaw(v);
        return getLang();
      })
      .catch(() => getLang());
  }
  return loaded;
}

export async function setLang(l) {
  setLangRaw(l);
  try {
    await AsyncStorage.setItem(KEY, getLang());
  } catch {}
  return getLang();
}

// Alert.alert(título, mensaje, botones): se traducen el título, el mensaje y el texto de cada botón
const origAlert = Alert.alert.bind(Alert);
Alert.alert = (title, message, buttons, options) =>
  origAlert(
    tr(title),
    tr(message),
    Array.isArray(buttons) ? buttons.map((b) => (b && typeof b.text === 'string' ? { ...b, text: tr(b.text) } : b)) : buttons,
    options,
  );

export const LANG_OPTIONS = [
  { id: 'es', label: 'Español' },
  { id: 'en', label: 'English' },
];

export { LANGS, tr, getLang, subscribe };
