// Puente JS del módulo nativo GnssStatus (sólo Android). Si el módulo no existe (Expo Go, web, iOS) devuelve null.
import { requireOptionalNativeModule } from 'expo-modules-core';
const Native = requireOptionalNativeModule('GnssStatus');
export const isAvailable = !!Native;
export function start() { try { return Native ? Native.start() : false; } catch (e) { return false; } }
export function stop() { try { if (Native) Native.stop(); } catch (e) {} }
export function getLast() { try { return Native ? Native.getLast() : null; } catch (e) { return null; } }
