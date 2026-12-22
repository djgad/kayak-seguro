// v1.1.2 — Aviso destacado antes de pedir el permiso de ubicación (lo exige Google Play): dice qué se usa,
// para qué, que sigue con la pantalla apagada durante el zarpe y quién ve la posición. Se muestra una vez.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';

const KEY = 'ks.locationDisclosure';

export const DISCLOSURE_TITLE = 'Kayak Seguro usa tu ubicación durante el zarpe';
export const DISCLOSURE_TEXT =
  'Mientras tengas un zarpe abierto, la app registra tu posición GPS, también con la pantalla apagada o usando otras apps, para guardar tu ruta y enviar tu última posición a tus contactos de emergencia si no confirmas tu regreso o activas SOS. Otros kayakistas con zarpe abierto cerca verán tu nombre y posición en el mapa. El registro termina cuando marcas "Llegué a tierra".';

let pending = null;

// true si la persona ya vio el aviso o tocó "Continuar"; false con "Ahora no"
export function ensureLocationDisclosure() {
  if (pending) return pending;
  pending = (async () => {
    try {
      if ((await AsyncStorage.getItem(KEY)) === '1') return true;
    } catch {}
    const ok = await new Promise((resolve) => {
      Alert.alert(
        DISCLOSURE_TITLE,
        DISCLOSURE_TEXT,
        [
          { text: 'Ahora no', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Continuar', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
    if (ok) AsyncStorage.setItem(KEY, '1').catch(() => {});
    return ok;
  })().finally(() => {
    pending = null;
  });
  return pending;
}
