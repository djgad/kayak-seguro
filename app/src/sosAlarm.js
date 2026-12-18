// Alarma sonora del SOS (expo-audio): sonido fuerte en bucle + vibración, hasta que el usuario toque
// "Detener alarma" o "✕ Cerrar". Suena aunque el teléfono esté en silencio (playsInSilentMode) y sigue
// unos minutos si la app pasa a segundo plano (por ejemplo al abrir WhatsApp).
import { Vibration } from 'react-native';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

const SOUND = require('../assets/sounds/sos_alarm.wav');
const PATTERN = [0, 700, 300, 700, 300, 700, 900];

let player = null;
let playing = false;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn(playing));
}

// fn(playing: boolean). Devuelve la función para quitar el oyente.
export function addSosAlarmListener(fn) {
  listeners.add(fn);
  fn(playing);
  return () => listeners.delete(fn);
}

export function isSosAlarmPlaying() {
  return playing;
}

export async function startSosAlarm() {
  if (playing) return;
  playing = true;
  emit();
  Vibration.vibrate(PATTERN, true);
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      shouldRouteThroughEarpiece: false,
    });
  } catch {}
  try {
    if (!player) player = createAudioPlayer(SOUND);
    player.loop = true;
    player.volume = 1.0;
    await player.seekTo(0).catch(() => {});
    if (playing) player.play();
  } catch {
    // Sin audio (por ejemplo, el módulo nativo no está disponible): queda la vibración.
  }
}

export function stopSosAlarm() {
  const was = playing;
  playing = false;
  Vibration.cancel();
  try {
    if (player) player.pause();
  } catch {}
  if (was) emit();
}
