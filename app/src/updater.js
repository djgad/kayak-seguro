// v0.8 — Buscar e instalar actualizaciones desde la app (sólo la versión APK de GitHub; en Play Store
// las actualizaciones las hace la tienda). Descarga el APK al caché y abre el instalador de Android.
import { Alert, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as FS from 'expo-file-system/legacy';
import * as Installer from '../modules/apk-installer';
import { formatMB, isNewer, pickRelease } from './updateLogic';

const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
export const REPO = extra.updateRepo || 'djgad/kayak-seguro';
export const selfUpdateEnabled = Platform.OS === 'android' && extra.selfUpdate !== false && extra.distribution !== 'play';

export function currentVersion() {
  return (Constants.expoConfig && Constants.expoConfig.version) || '0.0.0';
}
function currentBuild() {
  const c = Constants.expoConfig && Constants.expoConfig.android && Constants.expoConfig.android.versionCode;
  return typeof c === 'number' ? c : null;
}

// Devuelve { available, release, current } o lanza un Error con texto para el usuario.
export async function checkForUpdate() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new Error('Sin conexión a internet.');
  } finally {
    clearTimeout(t);
  }
  if (!res.ok) throw new Error(`No se pudo revisar (${res.status}).`);
  const release = pickRelease(await res.json(), REPO);
  if (!release) throw new Error('No se encontró una versión publicada.');
  return { available: isNewer(release, currentVersion(), currentBuild()), release, current: currentVersion() };
}

// Descarga e instala. onProgress(0..1). Devuelve 'installer' | 'browser'.
export async function downloadAndInstall(release, onProgress) {
  if (!Installer.isAvailable) {
    await Linking.openURL(release.url);
    return 'browser';
  }
  if (!Installer.canInstall()) {
    await new Promise((resolve) =>
      Alert.alert(
        'Permitir instalar actualizaciones',
        'Android pide que permitas a Kayak Seguro instalar apps. Activa "Permitir de esta fuente" y vuelve a la app.',
        [
          { text: 'Cancelar', style: 'cancel', onPress: () => resolve() },
          { text: 'Abrir ajustes', onPress: () => { Installer.openInstallSettings(); resolve(); } },
        ],
      ),
    );
    if (!Installer.canInstall()) throw new Error('Falta el permiso para instalar. Actívalo y vuelve a tocar "Actualizar".');
  }
  const dest = `${FS.cacheDirectory}KayakSeguro-${release.version}.apk`;
  await FS.deleteAsync(dest, { idempotent: true }).catch(() => {});
  const dl = FS.createDownloadResumable(release.url, dest, {}, (p) => {
    if (onProgress && p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
  });
  const r = await dl.downloadAsync();
  if (!r || r.status < 200 || r.status >= 300) throw new Error('La descarga falló. Revisa tu conexión e intenta de nuevo.');
  const info = await FS.getInfoAsync(dest);
  if (!info.exists || (release.size && info.size && Math.abs(info.size - release.size) > 1024)) throw new Error('El archivo descargado está incompleto. Intenta de nuevo.');
  const uri = await FS.getContentUriAsync(dest);
  if (!Installer.install(uri)) {
    await Linking.openURL(release.url);
    return 'browser';
  }
  return 'installer';
}

export function updateQuestion(release) {
  const size = formatMB(release.size);
  return `Hay una versión nueva de Kayak Seguro (${release.version}${size ? `, ${size}` : ''}). Tus datos se mantienen.`;
}
