// Detección de vuelco con el acelerómetro (expo-sensors), sólo con la app abierta en primer plano.
// La lógica de detección es pura y está en ./capsizeLogic.js (con pruebas).
import { Accelerometer } from 'expo-sensors';
import { createCapsizeDetector } from './capsizeLogic';

const INTERVAL_MS = 100; // ~10 muestras por segundo

// Empieza a vigilar. onDetect({ type, t, ... }) se llama una vez por detección.
// Devuelve una función para detener la vigilancia (o null si el sensor no está disponible).
export async function startCapsizeMonitor({ sensitivity = 'media', onDetect }) {
  let available = false;
  try {
    available = await Accelerometer.isAvailableAsync();
  } catch {
    available = false;
  }
  if (!available) return null;
  const detector = createCapsizeDetector({ sensitivity });
  Accelerometer.setUpdateInterval(INTERVAL_MS);
  // expo-sensors entrega la aceleración en g (incluye la gravedad).
  const sub = Accelerometer.addListener((m) => {
    const r = detector.push({ x: m.x, y: m.y, z: m.z, t: Date.now() });
    if (r && onDetect) onDetect(r);
  });
  return () => {
    try {
      sub.remove();
    } catch {}
  };
}
