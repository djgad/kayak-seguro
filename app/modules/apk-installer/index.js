// Puente JS del instalador de APK (sólo Android, versión GitHub). Si no existe devuelve false.
import { requireOptionalNativeModule } from 'expo-modules-core';
const Native = requireOptionalNativeModule('ApkInstaller');
export const isAvailable = !!Native;
export function canInstall() { try { return Native ? Native.canRequestInstalls() : false; } catch (e) { return false; } }
export function openInstallSettings() { try { return Native ? Native.openInstallSettings() : false; } catch (e) { return false; } }
export function install(contentUri) { try { return Native ? Native.install(contentUri) : false; } catch (e) { return false; } }
