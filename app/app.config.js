// Configuración dinámica de Expo: se aplica ENCIMA de app.json (Expo la llama con { config } = app.json → expo).
// No repite lo que ya está en app.json (nombre, ícono, orientación, plugins...): sólo ajusta por variante.
//
// Variantes (variable de entorno KS_DIST):
//   KS_DIST=github (por defecto) → APK para instalar directo desde GitHub (sideload). Igual que antes:
//                                  SMS automático de emergencia con SEND_SMS y ubicación "todo el tiempo".
//   KS_DIST=play                 → paquete .aab para Google Play. Sin SEND_SMS (política de SMS/Registro de
//                                  llamadas de Play) ni ACCESS_BACKGROUND_LOCATION (el registro de la ruta usa el
//                                  servicio en primer plano "ubicación", que no lo necesita). El SMS de emergencia
//                                  abre la app de Mensajes con el texto listo (el usuario toca Enviar).
//                                  Ver docs/play-store/permissions.md.
//
// Opcional: KS_VERSION_CODE=<entero> fija android.versionCode (Play exige uno mayor en cada subida).
'use strict';

const DIST = String(process.env.KS_DIST || 'github').trim().toLowerCase();
const VARIANTS = ['github', 'play'];

// Permisos que Play revisa como "de alto riesgo" o que esta app no usa. Se quitan del manifiesto final
// (tools:node="remove"), aunque una librería los declare.
const PLAY_BLOCKED = [
  'android.permission.SEND_SMS',
  'android.permission.READ_SMS',
  'android.permission.RECEIVE_SMS',
  'android.permission.RECEIVE_MMS',
  'android.permission.RECEIVE_WAP_PUSH',
  'android.permission.READ_CALL_LOG',
  'android.permission.WRITE_CALL_LOG',
  'android.permission.PROCESS_OUTGOING_CALLS',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.REQUEST_INSTALL_PACKAGES',
];
// Ninguna variante los necesita: plantilla de Expo (ventana flotante, almacenamiento externo ≤ Android 12)
// y expo-sensors (podómetro; la app sólo usa acelerómetro/brújula, que no piden permiso).
const ALWAYS_BLOCKED = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.ACTIVITY_RECOGNITION',
];

const bare = (p) => String(p).replace(/^android\.permission\./, '');

function pluginName(p) {
  return Array.isArray(p) ? p[0] : p;
}

// Cambia (o agrega) las opciones de un plugin sin perder las que ya trae app.json
function withPluginOptions(plugins, name, patch) {
  const list = Array.isArray(plugins) ? plugins.slice() : [];
  const i = list.findIndex((p) => pluginName(p) === name);
  if (i === -1) return [...list, [name, patch({})]];
  const cur = list[i];
  const opts = Array.isArray(cur) && cur[1] && typeof cur[1] === 'object' ? cur[1] : {};
  list[i] = [name, patch({ ...opts })];
  return list;
}

module.exports = ({ config }) => {
  if (!VARIANTS.includes(DIST)) {
    throw new Error(`KS_DIST="${process.env.KS_DIST}" no es válido. Usa "github" (APK) o "play" (Google Play).`);
  }
  const isPlay = DIST === 'play';
  const android = { ...(config.android || {}) };

  const blocked = new Set([...(android.blockedPermissions || []), ...ALWAYS_BLOCKED, ...(isPlay ? PLAY_BLOCKED : [])]);
  const blockedBare = new Set([...blocked].map(bare));
  android.permissions = (android.permissions || []).filter((p) => !blockedBare.has(bare(p)));
  android.blockedPermissions = [...blocked];
  // v0.8: la versión APK puede instalar sus propias actualizaciones (Play no lo permite: la tienda actualiza)
  if (!isPlay && !android.permissions.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    android.permissions = [...android.permissions, 'android.permission.REQUEST_INSTALL_PACKAGES'];
  }

  // Sin copia de seguridad en la nube de Android: la sesión de Supabase y los contactos de emergencia
  // quedan sólo en este teléfono.
  android.allowBackup = false;

  const code = Number(process.env.KS_VERSION_CODE);
  if (Number.isInteger(code) && code > 0) android.versionCode = code;

  let plugins = config.plugins || [];
  // Sólo HTTPS (ningún servicio de la app usa http://)
  plugins = withPluginOptions(plugins, 'expo-build-properties', (o) => ({
    ...o,
    android: { ...(o.android || {}), usesCleartextTraffic: false },
  }));
  if (isPlay) {
    plugins = withPluginOptions(plugins, 'expo-location', (o) => ({
      ...o,
      isAndroidBackgroundLocationEnabled: false,
      isAndroidForegroundServiceEnabled: true,
    }));
  }

  return {
    ...config,
    android,
    plugins,
    extra: {
      ...(config.extra || {}),
      distribution: DIST,
      // SMS automático (SmsManager, sin tocar nada). En Play: false → se abre la app de Mensajes con el texto.
      smsAuto: !isPlay,
      // Permiso "Permitir todo el tiempo". En Play: false → sólo el servicio en primer plano.
      backgroundLocation: !isPlay,
      // v0.8: botón "Buscar actualización" (descarga el APK de GitHub). En Play la tienda actualiza sola.
      selfUpdate: !isPlay,
      // v1.1.2: cobro en Play sólo con Google Play Billing; mientras no esté conectado, todo gratis en Play.
      billing: false,
      updateRepo: 'djgad/kayak-seguro',
    },
  };
};
